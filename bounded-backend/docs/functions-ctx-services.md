# ctx.services - managed API discovery and invoke

**What's in here:** one capability of the function `ctx` API, split out of
[functions.md](functions.md) so a function that does not use it never loads it.
Declaring, writing, invoking and deploying a function are in [functions.md](functions.md).

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [Readiness: live, callable, requestable, disabled](#readiness-live-callable-requestable-disabled) | - | L48-L79 |
| [Requesting a capability Bounded does not have](#requesting-a-capability-bounded-does-not-have) | - | L81-L95 |
| [Direct invocations](#direct-invocations) | - | L97-L113 |
| [Async actions: `ctx.services.getJob`](#async-actions-ctxservicesgetjob) | - | L115-L185 |
| [Chain data toolkits: helius, alchemy - read-only, metered like every managed service](#chain-data-toolkits-helius-alchemy--read-only-metered-like-every-managed-service) | - | L187-L223 |
| [Card payments: the CARD toolkit](#card-payments-the-card-toolkit) | - | L225-L234 |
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

### Readiness: live, callable, requestable, disabled

Every catalog item carries a `readiness`, and it decides what you can do today:

| readiness | Meaning | What to write |
|---|---|---|
| `live` | A managed action on Bounded. | `ctx.services.invoke("<slug>", args, { idempotencyKey })` |
| `callable` | An API that prices itself with x402 on Solana. Bounded pays it per call from the platform relay wallet; no approval, no key. | `ctx.services.invoke("X402_FETCH", { url, method, body, maxUsd }, { idempotencyKey })` using the item's `invocation.endpointUrl` |
| `requestable` | Known to the catalog but not on Bounded yet. | File it once: `bounded services request "<what you need>"`, then build without it |
| `disabled` | Bounded RUNS it, but it is switched off here: a steward turned the action off, or the platform holds no credential for the provider. `unavailableReason` says which. | Do not design around it and do not file a request - it already exists. Tell the operator what `unavailableReason` names, and build the path that does not need it |

A `disabled` item is deliberately still LISTED. An unconfigured provider used to
advertise itself as `live` and then answer `provider_key_not_configured` at
invoke; now the catalog says so up front.

`describe` of an unknown target answers `capability_not_supported` with a Hub
link. That is a real answer, not an outage: request it, do not fake it with a
personal key.

`X402_FETCH` is not oApp-only. Any app whose function egress carries the
`service:x402` grant may call an x402-priced API through it; the relay wallet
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

### Requesting a capability Bounded does not have

```sh
bounded services request "current weather for a lat/lng pair, refreshed hourly" \
  --title "Current weather by coordinates" --desired-action "Read current weather"
bounded services status                 # every request filed under this account
bounded services status cap_<id>        # one request
```

A request is filed under the signed-in account with the Capability Hub; a
steward reviews it, the platform activates it, and the Hub emails the
requester when it is live. Then the app uses it the only way anything gets
used: by code that calls the new slug. Requests replay on
`--idempotency-key`, scoped to your account, so a retried script files
nothing new.

### Direct invocations

A direct browser/server invocation that calls `ctx.services.invoke` must supply an outer HTTP `Idempotency-Key`; without it, the runtime refuses the managed call before billing or provider contact.
Create the request id once per logical action and retain it, the arguments, and the header across retries; create a new id for a fresh read or other new action.

```ts
import { functions } from "@bounded-sh/client";

// Browser caller; use vault.invoke(...) on a server wallet client.
const requestId = crypto.randomUUID(); // retain for retries of this action
await functions.invoke("chainSnapshot", { requestId, address, wallet }, {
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
  `503 service_invoke_in_flight`. Provider/charge/result-persistence ambiguity
  becomes permanent `503 service_invoke_outcome_unknown` and never calls the
  provider again.
  The provider billing entity is resolved server-side from the paying account and cannot be selected through an `entityId` option.
  Give each logical operation its own key - `weather:${args.id}:now:v1`, not
  `weather` - so one unit of work is one charge.
- **A funding refusal is RETRYABLE with the same key.** A refusal that moved no
  money (`services_credit_exhausted`, `managed_app_credit_exhausted`,
  `free_services_exhausted`, `subscription_inactive`,
  `billing_attention_required`) is not stored as the
  answer for that key: once the payer is funded, the same operation charges for
  real. A funding refusal's error carries `detail` - the ledger's own refusal
  code behind the folded `services_credit_exhausted`, which is how you tell "no
  credit" from "no allocation" - plus `remainingMicroUsd` and
  `attemptedMicroUsd`.
- **CLI discovery:** during build, agents can run
  `bounded services search "<query>" --json` and
  `bounded services describe <toolkit-or-tool-slug> --json` to inspect the same
  managed catalog before writing function or agent code; both print each
  item's readiness, and `bounded services request` files what is missing.
- **Two use cases:** search/describe are for build-time and agent planning;
  invoke is the runtime tool call. An agent loop can expose a small wrapper around
  `ctx.services.invoke` as one of its tools.
- **Billing:** search/describe are catalog reads. Invoke is cost-bearing and
  bills the app owner's credit pool at the underlying service call cost plus
  5%; for an oApp the payer is the app's own project pool. The same
  fail-closed pool/cap rules as `ctx.ai` apply.
- **Refunds:** tool/auth/admission failures happen before charge. After charge,
  confirmed non-OK transport/provider failures refund through their own
  idempotent operation. A lost refund confirmation is queued for retry; caller
  retries never invoke or refund twice. A successful provider result that cannot be durably persisted
  is outcome-unknown, not permission to replay paid work.
  `X402_FETCH` is the exception: when a charged call fails, `refunded` in the thrown error's `body` says whether the charge was returned; a return that fails is not retried, and once the payment could have been sent the charge is final.
- **Provider key UX:** if Bounded has not configured an upstream provider key for
  a selected provider, discovery still works but `invoke` throws
  `provider_key_not_configured` with a hint. Choose an enabled managed provider,
  ask Bounded to enable that provider, or integrate the provider directly with
  `fetch` and your own key in `ctx.secrets`.
- **Opt-out:** if you integrate a provider directly, you pay that provider
  directly and Bounded's managed proxy markup does not apply.

### Chain data toolkits: helius, alchemy — read-only, metered like every managed service

Onchain data lives in the same catalog. Two Bounded-local toolkits — `helius`
(Solana: JSON-RPC reads, DAS asset lookups and search, parsed transaction
history) and `alchemy` (EVM: JSON-RPC reads, token balances/metadata, transfer
history) — resolve through the same `search`/`describe`/`invoke` calls:

For these caller-scoped examples, `args.requestId` is the stable logical read id from the caller; use a new id for a fresh snapshot and retain it on retries.

```ts
const operationKey = `chain:${ctx.user.id}:${args.requestId}`;
const acct = await ctx.services.invoke("HELIUS_RPC_CALL", {
  method: "getAccountInfo",       // read-only allowlist — writes are rejected
  params: [address, { encoding: "base64" }]
}, { idempotencyKey: `${operationKey}:account:v1` });
const bal = await ctx.services.invoke("ALCHEMY_TOKEN_BALANCES", {
  network: "base-mainnet",        // validated against Bounded's EVM network registry
  address: wallet
}, { idempotencyKey: `${operationKey}:balances:v1` });
```

- **Read-only, enforced:** the RPC passthrough tools accept only an explicit
  allowlist of read methods (`getAccountInfo`, `getProgramAccounts` with
  filters, `eth_call`, `eth_getLogs` with a bounded block range, …).
  `eth_sendRawTransaction`, `sendTransaction`, and every signing or
  state-changing method is rejected fail-closed — unknown methods too. Sending
  transactions is a different plane (onchain collections), never this proxy.
- **Metered like every managed service:** each tool has a published provider
  cost (Helius credits / Alchemy compute units) billed to the app owner's
  credit pool at cost plus our markup, charged before the call and
  refunded if the provider errors. Same fail-closed 402
  (`services_credit_exhausted`) as the rest of `ctx.services`.
- **Rate-isolated per app:** bursty apps get a 429 `chain_data_rate_limited`
  instead of exhausting the shared provider plan.
- `describe("helius")` / `describe("alchemy")` list every tool with its input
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

