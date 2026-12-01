# Card payments - sell with a card, paid to your own Stripe account

**What's in here:** how an app takes one-time card payments through Stripe Connect direct charges - how it is switched on, the function pattern, refunds and disputes, the refusal codes, and the limits.
Part of the **bounded-backend** skill.
The crypto equivalent is [accept-crypto.md](../../bounded-onchain/docs/accept-crypto.md); the managed-service call used here is [ctx.services](functions-ctx-services.md).

## What it is

An app owner can take card payments in their app.
The buyer pays on a Stripe Checkout page.
The money lands in the owner's own Stripe account, and Stripe pays it out to their bank.
The owner is the merchant: they pay Stripe's fees and handle refunds, receipts, disputes and sales tax in their own Stripe dashboard.
Bounded keeps 1% of each sale as an application fee and never holds the money.

It is for an app that has an owner.
An app with no owner (on sale in an Autonomous Public Offering, or past it) cannot sell by card.

## Setup

Card payments are in early access, and Bounded switches them on one app at a time.
To use them, ask Bounded support to switch them on for your app, with its app id.
The app's owner completes Stripe's hosted setup once, entering the business, bank and identity details Stripe asks for; Bounded provides the link.
When Stripe can take cards for the owner, Bounded switches the app on.

The merchant is always the app's owner, the Bounded account that owns the app.
A collaborator or co-creator can write the app's code, but the money goes to the owner's Stripe account.
One Stripe setup covers every app the same account owns, and Bounded switches each further app on separately.

You can write and deploy the code below before then: until the app is switched on, every checkout is refused and nothing is charged.
`card_seller_missing` means the owner has not completed Stripe's setup, `card_seller_not_ready` means Stripe needs more details or is still reviewing them, and `card_app_not_enabled` means this app is not switched on yet.

## The app pattern

Declare the grant in `boundaries.egress`, then use two functions: one that starts a checkout, one that claims the purchase.
Both rules below keep the price on the server, so the buyer cannot change it.

```json
{
  "boundaries": {
    "egress": [
      { "id": "card", "allow": ["service:card", "host.bounded.sh"], "mode": "locked" }
    ]
  },
  "orders/$orderId": {
    "rules": {
      "read": "@user.id != null && @user.id == @data.buyer",
      "create": "@user.id != null && @user.id == @newData.buyer",
      "update": "false",
      "delete": "false"
    },
    "fields": { "buyer": "String", "productId": "String", "amountUsdCents": "UInt" }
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
`host.bounded.sh` is declared because the claim function reads the payment from the Bounded host; use `host-staging.bounded.sh` on staging.
The `claims` create rule requires `@origin.kind == 'function' && @origin.module == 'claim'`, so only a write made from inside the `claim` function is accepted and the buyer cannot forge a purchase from the client (see [principals-and-origins.md](principals-and-origins.md)).
The `claim` function has no `actAs`: it runs as the signed-in buyer, so it reads the buyer's own order and writes the claim under the buyer's own identity (`userId` must equal `@user.id`).
It does not act as a service identity, because a user-invoked `actAs` function needs an admin-gated `auth` rule (see [service-keys.md](service-keys.md)).
The function body still holds the payment checks below; the rule only decides which code may write the row.
On an oApp, a function that declares its own `egress` must repeat every `service:` entry exactly.

### 1. Start a checkout

The function records its own order, then asks for a Stripe Checkout session.
The price comes from the function, never from `args`.

```ts
// functions/buy.ts
const PRODUCTS = {
  pro: { name: "Pro upgrade", amountUsdCents: 900 },
};

export default async function buy(args, ctx) {
  if (!Object.hasOwn(PRODUCTS, args.productId)) throw new Error("unknown product");
  const product = PRODUCTS[args.productId];

  const orderId = crypto.randomUUID();
  await ctx.bounded.set(`orders/${orderId}`, {
    buyer: ctx.user.id,
    productId: args.productId,
    amountUsdCents: product.amountUsdCents,
  });

  // returnUrl must be a page this app serves; the host refuses any other origin.
  const cancelUrl = new URL(args.returnUrl);
  cancelUrl.searchParams.set("checkout", "cancelled");

  // A refusal throws; its `code` is one of the refusal codes below.
  const checkout = await ctx.services.invoke(
    "CARD_CHECKOUT",
    {
      amountUsdCents: product.amountUsdCents,
      productName: product.name,
      reference: orderId,
      successUrl: args.returnUrl,
      cancelUrl: cancelUrl.toString(),
    },
    { idempotencyKey: orderId },
  );

  return { orderId, paymentId: checkout.paymentId, url: checkout.url };
}
```

The browser then goes to `url`.
The top of the Checkout page shows the app's own name.
The host adds `card_payment=<paymentId>` to `successUrl`, so the buyer comes back to `returnUrl?card_payment=<paymentId>`.
Keep the `orderId` in the browser (or in the order) so the return page can send it with the payment id.
Use a fresh, random order id for every purchase, as `crypto.randomUUID()` is in the example; the order id is the checkout's idempotency key.
The payment id is random, and anyone who has it can read the payment, so do not publish it beyond the buyer and your own functions.

### 2. Claim the purchase

On return, a function reads the payment from the host and grants the item once.
The payment read is public: the unguessable `paymentId` is the capability, and it holds no buyer identity, so the app binds the buyer through its own order.

```ts
// functions/claim.ts
const HOST = "https://host.bounded.sh"; // https://host-staging.bounded.sh on staging
const PRICES = { pro: 900 };            // the same prices as buy.ts

export default async function claim(args, ctx) {
  const { orderId, paymentId } = args;

  const existing = await ctx.bounded.get(`claims/${paymentId}`);
  if (existing) return { ok: true, alreadyClaimed: true };

  const order = await ctx.bounded.get(`orders/${orderId}`);
  if (!order || order.buyer !== ctx.user.id) throw new Error("unknown order");
  if (!Object.hasOwn(PRICES, order.productId)) throw new Error("unknown product");

  const res = await fetch(`${HOST}/payments/card/payments/${encodeURIComponent(paymentId)}`);
  if (!res.ok) throw new Error("payment not found");
  const payment = await res.json();

  if (payment.appId !== ctx.appId) throw new Error("payment is for another app");
  if (payment.status !== "paid") throw new Error(`payment is ${payment.status}`);
  if (payment.reference !== orderId) throw new Error("payment is for another order");
  if (payment.amountUsdCents !== PRICES[order.productId]) throw new Error("wrong amount");
  if (payment.disputed) throw new Error("payment is disputed");

  try {
    // update is false, so a second claim for the same paymentId is refused.
    await ctx.bounded.set(`claims/${paymentId}`, {
      userId: order.buyer,
      orderId,
      productId: order.productId,
      amountUsdCents: payment.amountUsdCents,
    });
  } catch (err) {
    const raced = await ctx.bounded.get(`claims/${paymentId}`);
    if (raced) return { ok: true, alreadyClaimed: true };
    throw err;
  }
  return { ok: true };
}
```

Check the amount against the app's own price, not the order, because the order is written under the buyer's authority.
Grant the item from the `claims` row (for example, the app reads `claims` where `userId` is the signed-in user), so one `paymentId` can never grant twice.
The claim function runs as the buyer, so it only ever grants to the signed-in buyer whose order it is.

## Refunds and disputes

The owner refunds and answers disputes in their Stripe dashboard.
The public read shows what happened:

- `status` is `pending`, `paid`, `refunded` (fully refunded) or `expired`.
- `amountRefundedUsdCents` is the amount refunded so far; a partial refund leaves `status` at `paid`.
- `disputed` is `true` once a chargeback has been opened on the payment; its outcome is in the owner's Stripe dashboard.

An app may act on these - for example, revoke access when `status` is `refunded` or `disputed` is `true`.
Read the payment again at the moment you decide.
Bounded does not refund for you, and the 1% fee is not returned on refunds or disputes.

## CARD_CHECKOUT arguments and refusals

Arguments: `amountUsdCents` (an integer, 50 to 1,000,000), `productName` (1 to 120 characters), `reference` (1 to 200 characters, your order id), `successUrl` and `cancelUrl` (https).
A success returns `{ paymentId, url, expiresAtMs }`.
The session is payable for up to 35 minutes.
The same `idempotencyKey` replays the same answer, including its `url` and `expiresAtMs`, even after the session has expired; a replayed answer also carries `replayed: true`.
If `expiresAtMs` is in the past, do not send the buyer to `url`: start a new order with a new order id.

A refusal throws an error whose `code` is one of the codes below.
No refusal charges anything.
A `CARD_CHECKOUT` refusal can be retried with the same order once the cause is fixed.
Refusals the platform makes before the card checkout runs (for example a billing-authority failure) are stored and replayed for the same idempotency key, and calling again with the same key but different arguments is refused.
If a refusal keeps coming back, start a new order with a new order id.

| Code | Meaning |
|---|---|
| `card_payments_unavailable` | Card payments are not switched on in this environment. |
| `invalid_amount` | The amount is not an integer between 50 and 1,000,000 cents. |
| `invalid_product_name` | The product name is empty or longer than 120 characters. |
| `invalid_reference` | The reference is empty or longer than 200 characters. |
| `invalid_return_url` | `successUrl` or `cancelUrl` is not a valid https URL. |
| `card_return_url_not_app_origin` | A return URL is not on an address that serves this app. |
| `card_no_owner` | The app has no owner (it is on sale, or past its APO). |
| `card_seller_missing` | The app's owner has not completed Stripe's setup. |
| `card_app_not_enabled` | Card payments are not switched on for this app yet. |
| `card_seller_not_ready` | Stripe cannot take cards for the owner yet: it needs more details or is still reviewing them. |
| `card_checkout_rate_limited` | This app created too many checkouts today. |
| `card_stripe_error` | Stripe refused or failed the request; retry later. |
| `card_platform_unavailable` | Bounded could not resolve the app's owner; retry later. |
| `card_store_unavailable` | Bounded could not record the payment; retry later. |

## Limits

- One-time payments only, in US dollars, card only (Apple Pay and Google Pay appear as card wallets). No subscriptions.
- From 50 cents to $10,000 per sale.
- The Checkout page shows the app's registered name, and the card statement shows the app name as a suffix.
  The suffix needs Latin letters in the app's name; without them the statement carries no suffix.
- Receipts and refunds follow the owner's Stripe account settings.

## One company, many named apps

One owner account can own many apps and sell from all of them through one Stripe account.
Each checkout shows that app's own name and statement suffix, while receipts and legal terms carry the company.
Bounded switches each app on separately.
Apps owned by a different Bounded account, such as a teammate's own login, are paid to that account's own Stripe setup.

## Store builds

Do not show card checkout for digital goods inside an iOS or Android store build.
Apple and Google require their in-app purchase systems for those.
Physical goods and services are fine, and the web version of the app is not affected.

## OpenApps

Card sales are allowed while an app is Owned.
They need no person-held key, because the checkout goes through Bounded.
They stop when the APO starts: the app has no owner after that, so new checkouts are refused with `card_no_owner`.
A session created just before the sale stays payable for up to 35 minutes and pays the person who was the owner when the buyer started.
The opening preflight lists an advisory `oapp_opening_card_payments` finding when the app declares `service:card`.
A person's own Stripe keys remain a forbidden dependency for an APO; see the [capability ladder](../../openapps/docs/capability-ladder.md) and the [launch gate](../../openapps/docs/launch-gate.md).
