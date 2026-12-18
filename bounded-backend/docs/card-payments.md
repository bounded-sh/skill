# Card payments - sell with a card, paid to your own Stripe account

**What's in here:** how an app takes card payments through Stripe Connect direct charges, once or as a monthly or yearly subscription - how it is switched on, the function pattern, the buyer's cancel page, refunds and disputes, the refusal codes, and the limits.
Part of the **bounded-backend** skill.
The crypto equivalent is [accept-crypto.md](../../bounded-onchain/docs/accept-crypto.md); the managed-service call used here is [ctx.services](functions-ctx-services.md).

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [What it is](#what-it-is) | - | L27-L35 |
| [Setup](#setup) | - | L37-L49 |
| [The app pattern](#the-app-pattern) | 1. Start a checkout, 2. Claim the purchase | L51-L216 |
| [Subscriptions](#subscriptions) | 1. Start it with the same `buy`, 2. Check it whenever you serve it, 3. Let the buyer cancel, Renewals | L218-L382 |
| [Refunds and disputes](#refunds-and-disputes) | - | L384-L395 |
| [CARD_CHECKOUT arguments and refusals](#card_checkout-arguments-and-refusals) | - | L397-L428 |
| [CARD_MANAGE arguments and refusals](#card_manage-arguments-and-refusals) | - | L430-L449 |
| [Limits](#limits) | - | L451-L461 |
| [One company, many named apps](#one-company-many-named-apps) | - | L463-L468 |
| [Store builds](#store-builds) | - | L470-L474 |
| [OpenApps](#openapps) | - | L476-L485 |
<!-- toc:end -->

## What it is

An app owner can take card payments in their app, either once or every month or year until the buyer cancels.
The buyer pays on a Stripe Checkout page.
The money lands in the owner's own Stripe account, and Stripe pays it out to their bank.
The owner is the merchant: they pay Stripe's fees and handle refunds, receipts, disputes and sales tax in their own Stripe dashboard.
Bounded keeps 1% of each sale as an application fee and never holds the owner's money.

An app with no owner (an OpenApps app on sale in an Autonomous Public Offering, or past it) sells through a Stripe account OpenApps holds for that app alone instead, once OpenApps has set it up; see [OpenApps](#openapps).

## Setup

Card payments are in early access, and Bounded switches them on one app at a time.
To use them, ask Bounded support to switch them on for your app, with its app id.
The app's owner completes Stripe's hosted setup once, entering the business, bank and identity details Stripe asks for; Bounded provides the link.
When Stripe can take cards for the owner, Bounded switches the app on.

The merchant is the app's owner, the Bounded account that owns the app.
A collaborator or co-creator can write the app's code, but the money goes to the owner's Stripe account.
One Stripe setup covers every app the same account owns, and Bounded switches each further app on separately.

You can write and deploy the code below before then: until the app is switched on, every checkout is refused and nothing is charged.
`card_seller_missing` means Stripe setup has not been started for the owner, `card_app_not_enabled` means this app is not switched on yet, and `card_seller_not_ready` means Stripe cannot take cards for the owner yet.

## The app pattern

Use two functions: `buy` starts a checkout and records the order, and `claim` checks the payment and grants the item once.
Add the `service:card` grant to the app's `boundaries.egress`, beside any entries it already has, then add the two collections and functions:

```json
{
  "boundaries": {
    "egress": [
      { "id": "card", "allow": ["service:card"], "mode": "locked" }
    ]
  },
  "orders/$orderId": {
    "rules": {
      "read": "@user.id != null && @user.id == @data.buyer",
      "create": "@origin.kind == 'function' && @origin.module == 'buy' && @user.id != null && @user.id == @newData.buyer",
      "update": "false",
      "delete": "false"
    },
    "fields": { "buyer": "String", "productId": "String", "amountUsdCents": "UInt", "paymentId": "String" }
  },
  "claims/$paymentId": {
    "rules": {
      "read": "@user.id != null && @user.id == @data.userId",
      "create": "@origin.kind == 'function' && @origin.module == 'claim' && @user.id != null && @user.id == @newData.userId",
      "update": "false",
      "delete": "false"
    },
    "fields": { "userId": "String", "orderId": "String", "productId": "String", "amountUsdCents": "UInt" }
  },
  "functions": {
    "buy": { "auth": "@user.id != null", "entry": "functions/buy.ts" },
    "claim": { "auth": "@user.id != null", "entry": "functions/claim.ts" }
  }
}
```

`service:card` is the grant for the `CARD` toolkit.
No host entry is needed: the Bounded host, which `claim` reads, is always reachable from a function, and on an ordinary app a `service:` grant alone does not limit which hosts its functions reach.
On an oApp, keep the `service:cap` and `service:x402` grants it already declares.
A function that declares its own `egress` reaches only what it lists, so it must list `service:card` too.

Only the `buy` function can write an order and only the `claim` function can write a claim (`@origin.kind == 'function'` with `@origin.module`), so the buyer cannot set a price or forge a purchase from the client (see [principals-and-origins.md](principals-and-origins.md)).
Neither function has `actAs`: each runs as the signed-in buyer and writes under the buyer's own identity (`buyer` and `userId` must equal `@user.id`).
They do not act as a service identity, because a user-invoked `actAs` function needs an admin-gated `auth` rule (see [service-keys.md](service-keys.md)).
The rules only decide which code may write a row; the checks are in the function bodies below.

### 1. Start a checkout

`buy` takes the price from its own table, never from `args`, asks for a Stripe Checkout session, and records the order with the session's payment id before the buyer sees the page.

```ts
// functions/buy.ts
const PRODUCTS = {
  pro: { name: "Pro upgrade", amountUsdCents: 900 },
};

export default async function buy(args, ctx) {
  if (!Object.hasOwn(PRODUCTS, args.productId)) throw new Error("unknown product");
  const product = PRODUCTS[args.productId];
  const orderId = crypto.randomUUID();

  // returnUrl must be a page this app serves; the host refuses any other origin.
  const successUrl = new URL(args.returnUrl);
  successUrl.searchParams.set("order", orderId);
  const cancelUrl = new URL(args.returnUrl);
  cancelUrl.searchParams.set("checkout", "cancelled");

  // A refusal throws; its `code` is one of the refusal codes below.
  const checkout = await ctx.services.invoke(
    "CARD_CHECKOUT",
    {
      amountUsdCents: product.amountUsdCents,
      productName: product.name,
      reference: orderId,
      successUrl: successUrl.toString(),
      cancelUrl: cancelUrl.toString(),
    },
    { idempotencyKey: orderId },
  );

  // Written before the buyer gets the url, so every checkout they can pay has an order.
  await ctx.bounded.set(`orders/${orderId}`, {
    buyer: ctx.user.id,
    productId: args.productId,
    amountUsdCents: product.amountUsdCents,
    paymentId: checkout.paymentId,
  });

  return { orderId, url: checkout.url };
}
```

The browser calls `buy` with an `Idempotency-Key` header, because a direct call that reaches `ctx.services.invoke` needs one ([ctx.services](functions-ctx-services.md#direct-invocations)).
Without it, `ctx.services.invoke` throws `services_invocation_replay_unsafe` and the call fails.
Use a new key for each purchase, and reuse it only to retry that same call.
If the retry answers `409 invocation_replayed`, the first call finished but its answer was lost: start a new purchase with a new key, and the unpaid order expires on its own.

```ts
import { functions } from "@bounded-sh/client";

const requestId = crypto.randomUUID(); // one per purchase
const { url } = await functions.invoke(
  "buy",
  { productId: "pro", returnUrl: `${location.origin}/purchase` },
  { headers: { "Idempotency-Key": requestId } },
);
location.assign(url);
```

The top of the Checkout page shows the app's own name.
After paying, the buyer comes back to `returnUrl?order=<orderId>&card_payment=<paymentId>`: the host adds `card_payment` to `successUrl` and keeps its other parameters.
The payment id is random, and anyone who has it can read the payment, so do not publish it beyond the buyer and your own functions.

### 2. Claim the purchase

On return, the page calls `claim` with the `order` parameter.
`claim` reads the payment from the host and grants the item once.
The payment read is public: the unguessable `paymentId` is the capability, and it holds no buyer identity, so the app binds the buyer through its own order.

```ts
// functions/claim.ts
const HOST = "https://host.bounded.sh"; // https://host-staging.bounded.sh on staging

export default async function claim(args, ctx) {
  const order = await ctx.bounded.get(`orders/${args.orderId}`);
  if (!order || order.buyer !== ctx.user.id) throw new Error("unknown order");

  const existing = await ctx.bounded.get(`claims/${order.paymentId}`);
  if (existing) return { ok: true, alreadyClaimed: true };

  const res = await fetch(`${HOST}/payments/card/payments/${encodeURIComponent(order.paymentId)}`);
  if (!res.ok) throw new Error("payment not found");
  const payment = await res.json();

  if (payment.appId !== ctx.appId) throw new Error("payment is for another app");
  if (payment.reference !== args.orderId) throw new Error("payment is for another order");
  // A subscription is never claimed: it is checked each time it is used (Subscriptions, below).
  if (payment.interval) return { ok: false, status: "subscription" };
  // pending: ask again in a few seconds; expired or refunded: nothing to grant.
  if (payment.status !== "paid") return { ok: false, status: payment.status };
  if (payment.disputed) return { ok: false, status: "disputed" };
  if (payment.amountUsdCents !== order.amountUsdCents) throw new Error("wrong amount");

  try {
    // update is false, so a second claim for the same paymentId is refused.
    await ctx.bounded.set(`claims/${order.paymentId}`, {
      userId: order.buyer,
      orderId: args.orderId,
      productId: order.productId,
      amountUsdCents: payment.amountUsdCents,
    });
  } catch (err) {
    const raced = await ctx.bounded.get(`claims/${order.paymentId}`);
    if (raced) return { ok: true, alreadyClaimed: true };
    throw err;
  }
  return { ok: true };
}
```

A payment usually stops being `pending` within seconds of the buyer coming back, so while `claim` answers `status: "pending"` the page can call it again after a short wait.
Grant the item from the `claims` row (for example, the app reads `claims` where `userId` is the signed-in user), so one `paymentId` can never grant twice.
A buyer who paid but closed the page before coming back still has the order: offer a "restore purchases" action that calls `claim` for each of the buyer's orders that has no claim yet.
Every cancelled or abandoned checkout also leaves an order, which ends `expired`, so handle each order on its own and skip the ones that answer `ok: false`.
The claim function runs as the buyer, so it only ever grants to the signed-in buyer whose order it is.

## Subscriptions

With `interval` set to `"month"` or `"year"`, `CARD_CHECKOUT` starts a subscription: Stripe charges the buyer `amountUsdCents` now and again every month or year until the subscription is canceled.
Bounded keeps 1% of every charge, renewals included.
Use it for a plan the buyer keeps paying for; use a one-time payment for anything they buy once.

### 1. Start it with the same `buy`

Give the product its interval in `buy`'s table, beside its price, refuse a buyer who already has a live subscription, and pass the interval on (`hasLiveSubscription` is in the module in step 2):

```ts
// functions/buy.ts
import { hasLiveSubscription } from "./read-subscription";

const PRODUCTS = {
  pro: { name: "Pro upgrade", amountUsdCents: 900 },
  plus: { name: "Plus", amountUsdCents: 500, interval: "month" },
};

// ...in buy, after picking the product:
  const subscriptions = Object.keys(PRODUCTS).filter((id) => PRODUCTS[id].interval);
  if (product.interval && (await hasLiveSubscription(ctx, subscriptions))) throw new Error("already subscribed");

// ...and in the CARD_CHECKOUT arguments, after cancelUrl:
      ...(product.interval ? { interval: product.interval } : {}),
```

The rest of `buy` is unchanged: the order records the buyer, the price and the payment id, and the buyer goes to Checkout and comes back to `returnUrl?order=<orderId>&card_payment=<paymentId>`.

### 2. Check it whenever you serve it

A subscription is not claimed: a claim grants for good, and a subscription is paid only for as long as its payment read says `status: "paid"`, so `claim` answers `ok: false` for one.
Read the payment each time you serve the paid feature, from one shared module.
It sits beside the function entries, so a relative import reaches it ([functions.md](functions.md)):

```ts
// functions/read-subscription.ts - a module, not a function
const HOST = "https://host.bounded.sh"; // https://host-staging.bounded.sh on staging

export async function readSubscription(ctx, orderId) {
  const order = await ctx.bounded.get(`orders/${orderId}`);
  if (!order || order.buyer !== ctx.user.id) throw new Error("unknown order");

  const res = await fetch(`${HOST}/payments/card/payments/${encodeURIComponent(order.paymentId)}`);
  if (!res.ok) throw new Error("payment not found");
  const payment = await res.json();

  if (payment.appId !== ctx.appId) throw new Error("payment is for another app");
  if (payment.reference !== orderId) throw new Error("payment is for another order");
  if (!payment.interval) throw new Error("not a subscription");
  if (payment.amountUsdCents !== order.amountUsdCents) throw new Error("wrong amount");
  return { order, payment };
}

// Each finished Checkout is its own subscription, so buy refuses a second live one.
// productIds are the subscription products, so one-time purchases are never read.
export async function hasLiveSubscription(ctx, productIds) {
  let cursor = null;
  do {
    const page = await ctx.bounded.get("orders", {
      filter: { buyer: ctx.user.id, productId: { $in: productIds } },
      limit: 20,
      cursor,
    });
    const payments = await Promise.all(
      page.data.filter((order) => order.paymentId).map(async (order) => {
        const res = await fetch(`${HOST}/payments/card/payments/${encodeURIComponent(order.paymentId)}`);
        if (!res.ok) throw new Error("payment not found");
        return res.json();
      }),
    );
    if (payments.some((p) => p.interval && (p.status === "paid" || p.status === "past_due"))) return true;
    cursor = page.nextCursor;
  } while (cursor);
  return false;
}
```

```ts
// functions/subscription.ts - what the page shows
import { readSubscription } from "./read-subscription";

export default async function subscription(args, ctx) {
  const { payment } = await readSubscription(ctx, args.orderId);
  return {
    active: payment.status === "paid",
    status: payment.status,
    paidUntilMs: payment.paidUntilMs,
    cancelAtPeriodEnd: payment.cancelAtPeriodEnd,
  };
}
```

A function that does the paid work starts with the same check, and also checks the plan, so an order for a cheaper plan cannot open a dearer one:

```ts
const { order, payment } = await readSubscription(ctx, args.orderId);
if (order.productId !== "plus" || payment.status !== "paid") throw new Error("Plus is not active");
```

The page knows the buyer's orders, because the `orders` rule lets a buyer read their own.
Every checkout leaves an order, so a buyer who started Checkout twice has two: use the one whose subscription reads `paid`, and skip the ones that read `expired`.
While the buyer has a subscription that reads `paid` or `past_due`, show the cancel button below instead of the subscribe button; a `past_due` buyer also needs it to change their card.
`buy` refuses a second one anyway, but two Checkout pages opened before either was paid can both finish: the buyer then has two subscriptions, and the owner refunds and cancels one in Stripe.
`buy` checks only the subscription products in its table, so keep a retired plan's id in that list while its subscriptions can still renew.
The read is cheap: Bounded answers it from its own record, which Stripe's events keep current within seconds.

The read's subscription fields:

- `status` is `pending` (Checkout not finished), `paid` (the buyer has it), `past_due` (a renewal charge failed), `canceled` (ended for good) or `expired` (Checkout never finished).
- `paid` covers the time while a renewal is being charged, and stays `paid` after the buyer cancels, until the paid period ends.
- `past_due` goes back to `paid` if one of Stripe's retries succeeds; the retry schedule, and whether Stripe then cancels, are the owner's Stripe settings.
  Granting only `paid` is the simple rule.
- `interval` is `"month"` or `"year"` (`null` for a one-time payment), and `paidAtMs` is when the subscription started.
- `paidUntilMs` is the end of the latest period the buyer has paid for.
  Stripe charges each renewal about an hour after the period ends, so `paidUntilMs` can sit in the past for that hour while `status` is still `paid`: grant by `status`, and use `paidUntilMs` to show the renewal or end date.
- `cancelAtPeriodEnd` is `true` when the subscription is set to end instead of renewing: at `paidUntilMs` when the buyer cancels, or on the date the owner sets in Stripe.

Add `subscription` and `manage` (below) to the policy's functions; the module needs no entry:

```json
{
  "functions": {
    "buy": { "auth": "@user.id != null", "entry": "functions/buy.ts" },
    "claim": { "auth": "@user.id != null", "entry": "functions/claim.ts" },
    "subscription": { "auth": "@user.id != null", "entry": "functions/subscription.ts" },
    "manage": { "auth": "@user.id != null", "entry": "functions/manage.ts" }
  }
}
```

### 3. Let the buyer cancel

Every app that sells a subscription gives the buyer a way to cancel it.
`CARD_MANAGE` opens a Stripe page for that subscription where the buyer cancels it (at the end of the paid period), changes the card, and sees past invoices:

```ts
// functions/manage.ts
export default async function manage(args, ctx) {
  const order = await ctx.bounded.get(`orders/${args.orderId}`);
  if (!order || order.buyer !== ctx.user.id) throw new Error("unknown order");

  // A new key each time: the same key replays the first page, which lasts only minutes.
  const page = await ctx.services.invoke(
    "CARD_MANAGE",
    { paymentId: order.paymentId, returnUrl: args.returnUrl },
    { idempotencyKey: crypto.randomUUID() },
  );
  return { url: page.url };
}
```

The button calls `manage` when the buyer clicks it, with a new `Idempotency-Key` header like `buy` (it reaches `ctx.services.invoke` too), and sends the browser straight to `url`; Stripe's page links back to `returnUrl`.
`CARD_MANAGE` keeps working after the app is switched off or its APO starts, so a buyer can always cancel.

### Renewals

Before Stripe charges a renewal, Bounded checks that the app still sells by card through the same Stripe account: the app is switched on, and the subscription belongs to the account that sells for the app now.
If not, Bounded cancels the subscription, the buyer is not charged again, and the read says `canceled`.
So switching an app off or changing its owner stops new checkouts at once and ends each subscription at its next renewal; starting its APO does the same on the owner's Stripe account ([OpenApps](#openapps)).
The check runs when Stripe prepares the renewal at the end of the period, and Stripe charges about an hour later: a change in that hour lets that one renewal through, and the subscription ends at the renewal after.

Subscription charges show the owner's own statement descriptor, without the app's suffix.
`amountRefundedUsdCents` and `disputed` track one-time payments only.
A subscription's refunds and disputes are in the owner's Stripe dashboard; to end a buyer's access at once, the owner cancels the subscription there immediately, and the read then says `canceled`.

## Refunds and disputes

The owner refunds and answers disputes in their Stripe dashboard.
For a one-time payment, the public read shows what happened:

- `status` is `pending`, `paid`, `refunded` (fully refunded) or `expired`.
- `amountRefundedUsdCents` is the amount refunded so far; a partial refund leaves `status` at `paid`.
- `disputed` is `true` once a chargeback has been opened on the payment; its outcome is in the owner's Stripe dashboard.

An app may act on these - for example, revoke access when `status` is `refunded` or `disputed` is `true`.
Read the payment again at the moment you decide.
Bounded does not refund for you, and the 1% fee is not returned on refunds or disputes.

## CARD_CHECKOUT arguments and refusals

Arguments: `amountUsdCents` (an integer, 50 to 1,000,000), `productName` (1 to 120 characters), `reference` (1 to 200 characters, your order id), `successUrl` and `cancelUrl` (https), and optionally `interval` (`"month"` or `"year"`, for a subscription).
A success returns `{ paymentId, url, expiresAtMs }`.
The session is payable for up to 35 minutes.
The same `idempotencyKey` replays the same answer, including its `url` and `expiresAtMs`, even after the session has expired; a replayed answer also carries `replayed: true`.
If `expiresAtMs` is in the past, do not send the buyer to `url`: start a new order with a new order id.

A card refusal throws an error whose `code` is one of the codes below.
No refusal charges anything.
In the pattern above every `buy` call makes a new order id, so after a refusal the buyer simply tries again.
If you reuse an idempotency key instead, send exactly the same arguments: the same key with different arguments is refused with `service_invoke_operation_conflict`, so fixing an argument needs a new key.
Refusals the platform makes before the card checkout runs (for example a billing-authority failure) are stored and replayed for the same key.
Two errors come from the services lane rather than from card checkout: `service_not_declared` (the `service:card` grant is missing) and `services_invocation_replay_unsafe` (the call had no `Idempotency-Key`).

| Code | Meaning |
|---|---|
| `card_payments_unavailable` | Card payments are not switched on in this environment. |
| `invalid_amount` | The amount is not an integer between 50 and 1,000,000 cents. |
| `invalid_product_name` | The product name is empty or longer than 120 characters. |
| `invalid_reference` | The reference is empty or longer than 200 characters. |
| `invalid_interval` | `interval` is set to something other than `"month"` or `"year"`. |
| `invalid_return_url` | `successUrl` or `cancelUrl` is not a valid https URL. |
| `card_return_url_not_app_origin` | A return URL is not on an address that serves this app. |
| `card_no_owner` | The app has no account to sell through right now. |
| `card_seller_missing` | Stripe setup has not been started for the account that sells for the app: its owner's, or OpenApps' for an app with no owner. |
| `card_app_not_enabled` | Card payments are not switched on for this app yet. |
| `card_seller_not_ready` | Stripe cannot take cards for that account yet: setup is unfinished, or Stripe needs more details or is still reviewing them. |
| `card_checkout_rate_limited` | This app made 2,000 checkout attempts in the past 24 hours; retry later. |
| `card_stripe_error` | Stripe refused or failed the request; retry later. |
| `card_platform_unavailable` | Bounded could not resolve the app's owner; retry later. |
| `card_store_unavailable` | Bounded could not record the payment; retry later. |

## CARD_MANAGE arguments and refusals

Arguments: `paymentId` (the subscription's, from `CARD_CHECKOUT`) and `returnUrl` (https, on an address that serves this app).
A success returns `{ url }`, a Stripe page that lasts a few minutes.
Only the app that started the subscription can open its page.
A refusal throws like `CARD_CHECKOUT`'s, with one of these codes:

| Code | Meaning |
|---|---|
| `card_payments_unavailable` | Card payments are not available in this environment. |
| `invalid_payment_id` | `paymentId` is not a payment id. |
| `invalid_return_url` | `returnUrl` is not a valid https URL. |
| `card_payment_not_found` | No payment with this id was started by this app. |
| `card_not_a_subscription` | The payment is a one-time payment. |
| `card_subscription_not_started` | The buyer has not finished Checkout, so there is no subscription yet. |
| `card_return_url_not_app_origin` | `returnUrl` is not on an address that serves this app. |
| `card_manage_rate_limited` | This app opened 2,000 of these pages in the past 24 hours; retry later. |
| `card_stripe_error` | Stripe refused or failed the request; retry later. |
| `card_platform_unavailable` | Bounded could not check the app's addresses; retry later. |
| `card_store_unavailable` | Bounded could not read the payment; retry later. |

## Limits

- In US dollars, card only (Apple Pay and Google Pay appear as card wallets).
- A subscription charges the same amount every month or year: no free trials, discounts, quantities, plan changes or usage-based prices.
  A buyer moves to another plan by canceling and subscribing again once the canceled one's paid period ends.
- From 50 cents to $10,000 per sale or per period.
- Checkout adds no tax: `amountUsdCents` is the total the buyer pays.
- The Checkout page shows the app's registered name.
- A one-time payment's card statement carries a suffix made from the app's name: its letters A to Z, digits and spaces, in capitals and at most 10 characters.
  Other characters are dropped (Café becomes CAF), and a name with no letter A to Z left gets no suffix.
- Receipts and refunds follow the owner's Stripe account settings.

## One company, many named apps

One owner account can own many apps and sell from all of them through one Stripe account.
Each checkout shows that app's own name, and each one-time payment carries that app's statement suffix, while receipts and legal terms carry the company.
Bounded switches each app on separately.
Apps owned by a different Bounded account, such as a teammate's own login, are paid to that account's own Stripe setup.

## Store builds

Do not show card checkout for digital goods inside an iOS or Android store build.
Apple and Google require their in-app purchase systems for those.
Physical goods and services are fine, and the web version of the app is not affected.

## OpenApps

Card sales are allowed while an app is Owned.
They need no person-held key, because the checkout goes through Bounded.
When the APO starts, the owner's Stripe account stops selling for the app: each subscription made on it is canceled at its next renewal (or the one after, if the sale starts in the hour before a renewal is charged).
From then on the app sells through a Stripe account OpenApps holds for that app alone, with OpenApps as the merchant, and new checkouts are refused until OpenApps has set that account up and switched the app on there.
If the sale fails or expires, the app is Owned again and its card sales go back to the owner's account without being switched on again; subscriptions canceled in the meantime stay canceled.
A session created just before the sale stays payable for up to 35 minutes and pays the person who was the owner when the buyer started.
The opening preflight lists an advisory `oapp_opening_card_payments` finding when the app declares `service:card`.
A person's own Stripe keys remain a forbidden dependency for an APO; see the [capability ladder](../../openapps/docs/capability-ladder.md) and the [launch gate](../../openapps/docs/launch-gate.md).
