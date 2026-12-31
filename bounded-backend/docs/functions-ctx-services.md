# ctx.services - managed API discovery and invoke

**What's in here:** one capability of the function `ctx` API, split out of
[functions.md](functions.md) so a function that does not use it never loads it.
Declaring, writing, invoking and deploying a function are in [functions.md](functions.md).

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [Readiness: live, callable, disabled](#readiness-live-callable-disabled) | - | L47-L72 |
| [Direct invocations](#direct-invocations) | - | L74-L90 |
| [Async actions: `ctx.services.getJob`](#async-actions-ctxservicesgetjob) | - | L92-L159 |
| [Chain data toolkit: helius - read-only, metered like every managed service](#chain-data-toolkit-helius---read-only-metered-like-every-managed-service) | - | L161-L191 |
| [Card payments: the CARD toolkit](#card-payments-the-card-toolkit) | - | L193-L202 |
<!-- toc:end -->

Use `ctx.services` when a function or agent needs a third-party API that Bounded
can proxy for the app. This is the managed path for "find the right API, inspect
its schema, then call it" without putting provider credentials in app code.

```ts
export default async function weather(args, ctx) {
  const catalog = await ctx.services.search("current weather", { limit: 5 });
  const docs = await ctx.services.describe("CAP_WEATHER_NOW");

  const now = await ctx.services.invoke("CAP_WEATHER_NOW", {
    lat: args.lat,
    lng: args.lng
  }, { idempotencyKey: `weather:${args.id}:now:v1` });

  await ctx.bounded.set(`weatherSnapshots/${args.id}`, {
    at: Date.now(),
    conditions: now.result
  });
  return { ok: true, catalog, docs };
}
```

Slugs are what `bounded services search --json` returns; the ones above are
illustrative. Never invent a slug: search first, then describe the exact slug
you will call.

### Readiness: live, callable, disabled

Every catalog item carries a `readiness`, and it decides what you can do today:

| readiness | Meaning | What to write |
|---|---|---|
| `live` | A managed action on Bounded. | `ctx.services.invoke("<slug>", args, { idempotencyKey })` |
| `callable` | An API that prices itself with x402 on Solana. Bounded pays it per call from the platform relay wallet; no approval, no key. | `ctx.services.invoke("X402_FETCH", { url, method, body, maxUsd }, { idempotencyKey })` using the item's `invocation.endpointUrl` |
| `disabled` | Bounded RUNS it, but it is switched off here: an operator turned the action off, or the platform holds no credential for the provider. `unavailableReason` says which. | Nothing to call: build the path that does not need it |

`describe` of an unknown target answers `capability_not_supported`.
That is a real answer, not an outage.

Any app whose function egress carries the
`service:x402` grant may call an x402-priced API through `X402_FETCH`; the relay wallet
pays, the app's credit pool is debited (price, our markup,
and the flat transaction-fee surcharge), and the app itself holds no key. The
relay is live on staging and production; only a local stack ships with it off
(fail-closed), and `ctx.services.describe("X402_FETCH")` tells you which you
are on.

A callable item's price is an estimate: the service quotes the real price when it is called, and the app pays that quote plus our markup and fee.
A quote above the call's `maxUsd` is refused before anything is paid, so set `maxUsd` to the most the call may cost, not to the listed price.
Some job services charge for every status check: a describe result's backend with `async.poll.cost` `per-poll` says so, and each check is then its own paid `X402_FETCH` call, fee included, so space the checks out.
A paid `X402_FETCH` call is final once its payment could have been sent: if the service then fails, times out or answers an error, the app stays charged, gets no result, and nothing refunds or re-checks it later.
Repeating the call with the same `idempotencyKey` is never charged or paid twice; a new key is a new call, charged again and paid again if the service asks.

### Direct invocations

A direct browser/server invocation that calls `ctx.services.invoke` must supply an outer HTTP `Idempotency-Key`; without it, the runtime refuses the managed call before billing or provider contact.
Create the request id once per logical action and retain it, the arguments, and the header across retries; create a new id for a fresh read or other new action.

```ts
import { functions } from "@bounded-sh/client";

// Browser caller; use vault.invoke(...) on a server wallet client.
const requestId = crypto.randomUUID(); // retain for retries of this action
await functions.invoke("chainSnapshot", { requestId, address }, {
  headers: { "Idempotency-Key": requestId }
});
```

This outer key does not replace each service call's required `idempotencyKey` below.
Scheduled/system invocations already carry stable outer provenance.

### Async actions: `ctx.services.getJob`

Some actions are asynchronous (a video generation, a long report). `invoke`
returns a job instead of a result; poll it:

```ts
const started = await ctx.services.invoke("CAP_VIDEO_GENERATE", { prompt }, { idempotencyKey: `video:${args.id}` });
const job = await ctx.services.getJob(started.jobId);
// job.status: "pending" or "running" while it works; then "succeeded" (job.result),
// "failed" (job.error) or "attention" (job.error; the outcome could not be read).
// Keep reading until it is one of the last three.
```

`getJob` is a read on the app's own job, billed as the action's contract says,
and never re-runs the provider: a lost poll re-reads the same job.

- **Contract:** `ctx.services.search(query, { limit? })`,
  `ctx.services.describe(toolkitOrToolSlug, { limit? })`, and
  `ctx.services.invoke(toolSlug, args, { idempotencyKey: string })`.
  The required key is a 1–256-byte UTF-8 string. `args` must be an immutable
  plain finite JSON object when provided (the whole argument may be omitted): no
  `undefined` inside it, non-finite numbers, `BigInt`, sparse
  arrays, accessors, cycles, class instances, `Date`, `Map`, or `Set`.
- **Replay/conflict:** service operation keys are app-global AND PERMANENT. The
  operation id is derived from the app id and your `idempotencyKey` alone, so a
  hard-coded key names ONE charge for the life of the app.
  A repeat of a finished call (same key, normalized tool, effective entity, account, and exact snapshotted args) does not run and is not charged: `invoke` throws `409 invocation_replayed` with `replayed: true`, `canonicalStatus` (the first call's status), and `chargedMicroUsd` or `jobId`.
  The first answer is given once and is not kept, so write what you need from it to a document before you return.
  A key is therefore not a cache: a time-bucket key such as `price:${fiveSecondBucket}` throws on its second use; read the value you stored instead.
  Changed tool/args/entity returns `409
  service_invoke_operation_conflict`; an in-flight duplicate returns retryable
  `503 service_invoke_in_flight`. An unknown provider or charge outcome
  becomes permanent `503 service_invoke_outcome_unknown` and never calls the
  provider again.
  The provider billing entity is resolved server-side from the paying account and cannot be selected through an `entityId` option.
  Give each logical operation its own key - `weather:${args.id}:now:v1`, not
  `weather` - so one unit of work is one charge.
- **A funding refusal is RETRYABLE with the same key.** A refusal that moved no
  money (`services_credit_exhausted`, `managed_app_credit_exhausted`)
  is not stored as the
  answer for that key: once the payer is funded, the same operation charges for
  real. A funding refusal's error carries `detail` - the ledger's own refusal
  code behind the folded `services_credit_exhausted`, which is how you tell "no
  credit" from "no allocation" - plus `remainingMicroUsd` and
  `attemptedMicroUsd`.
- **CLI discovery:** during build, agents can run
  `bounded services search "<query>" --json` and
  `bounded services describe <toolkit-or-tool-slug> --json` to inspect the same
  managed catalog before writing function or agent code; both print each
  item's readiness.
- **Two use cases:** search/describe are for build-time and agent planning;
  invoke is the runtime tool call. An agent loop can expose a small wrapper around
  `ctx.services.invoke` as one of its tools.
- **Billing:** search/describe are catalog reads. Invoke is cost-bearing and
  bills the app owner's credit pool at the underlying service call cost plus
  5%; for an oApp the payer is the app's own project pool. The same
  fail-closed pool/cap rules as `ctx.ai` apply.
- **Refunds:** tool/auth/admission failures happen before charge. After charge,
  a provider failure keeps the charge unless the failure is known to cost
  nothing, such as a rate limit.
  For `X402_FETCH`, when a charged call fails, `refunded` in the thrown error's `body` says whether the charge was returned; a return that fails is not retried, and once the payment could have been sent the charge is final.
- **Provider key UX:** if Bounded has not configured an upstream provider key for
  a selected provider, discovery still works but `invoke` throws
  `provider_key_not_configured` with a hint. Choose an enabled managed provider,
  ask Bounded to enable that provider, or integrate the provider directly with
  `fetch` and your own key in `ctx.secrets`.
- **Opt-out:** if you integrate a provider directly, you pay that provider
  directly and Bounded's managed proxy markup does not apply.

### Chain data toolkit: helius - read-only, metered like every managed service

Solana data lives in the same catalog. The `helius` toolkit (JSON-RPC reads, DAS
asset lookups and search, parsed transaction history) resolves through the same
`search`/`describe`/`invoke` calls.

In this caller-scoped example, `args.requestId` is the stable logical read id from the caller; use a new id for a fresh snapshot and retain it on retries.

```ts
const operationKey = `chain:${ctx.user.id}:${args.requestId}`;
const acct = await ctx.services.invoke("HELIUS_RPC_CALL", {
  method: "getAccountInfo",       // read-only allowlist - writes are rejected
  params: [address, { encoding: "base64" }]
}, { idempotencyKey: `${operationKey}:account:v1` });
```

- **Read-only, enforced:** `HELIUS_RPC_CALL` accepts only `getAccountInfo`,
  `getMultipleAccounts`, `getBalance`, `getTokenAccountsByOwner`,
  `getSignaturesForAddress`, `getTransaction`, `getProgramAccounts` with filters,
  and `simulateTransaction`. Every other method is rejected. Sending
  transactions is a different plane (onchain collections), never this proxy.
- **Metered like every managed service:** each tool has a published provider
  cost (Helius credits) billed to the app owner's
  credit pool at cost plus our markup, charged before the call. A Helius failure
  stays charged, except a rate limit (429). Same fail-closed 402
  (`services_credit_exhausted`) as the rest of `ctx.services`.
- **Rate-isolated per app:** bursty apps get a 429 `chain_data_rate_limited`
  instead of exhausting the shared provider plan.
- `describe("helius")` lists every tool with its input
  schema and per-call cost. For when to use these versus onchain collections
  and chain views, see the bounded-onchain skill's `chain-data.md`.

### Card payments: the CARD toolkit

Once Bounded has switched card payments on for an app, a function whose egress carries the `service:card` grant can start a Stripe Checkout with `ctx.services.invoke("CARD_CHECKOUT", args, { idempotencyKey })`, for a one-time payment or, with `interval`, a monthly or yearly subscription.
`CARD_MANAGE` opens the Stripe page where a subscription's buyer cancels it or changes the card.
The money goes to the app owner's own Stripe account, not to the services ledger, so the call is free and Bounded keeps 1% of the sale.
The arguments, the claim and subscription patterns and every refusal code are in [card-payments.md](card-payments.md).

For transactional email, SMS, or WhatsApp, use a real provider integration and
keep provider keys in secrets. Do not expose a shared provider key or treat
Bounded Auth OTP as recipient consent for app-originated messages.

