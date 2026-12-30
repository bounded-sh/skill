# Functions — the imperative escape hatch

**What's in here / when to read this:** the full Functions reference — declare in
policy, write the `ctx` API, invoke (CLI + TS), deploy, secrets, scheduling, and
what policy still enforces. The larger `ctx` capabilities (`ctx.ai`, `ctx.services`, `ctx.browser`,
`ctx.enqueue`, `ctx.build`) each have their own page, linked from the capabilities table. **First decide you even need one:**
[functions-when-to-use.md](functions-when-to-use.md).

Declarative policy can't express *"fetch third-party data, then update
accordingly"*: call Stripe / an LLM / any external API, transform the result,
then write. **Functions** close that gap — without breaking the policy boundary.

> **The honest line.** Functions are your imperative escape hatch. Bounded **does
> not govern their logic** — but **they can't break your declared invariants**, and **only
> authorized callers can invoke them**.

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [Why functions are still safe (the policy boundary)](#why-functions-are-still-safe-the-policy-boundary) | - | L41-L74 |
| [When to reach for a function - read this first](#when-to-reach-for-a-function--read-this-first) | - | L76-L92 |
| [Declare a function (policy)](#declare-a-function-policy) | - | L94-L188 |
| [Write a function (the `ctx` API)](#write-a-function-the-ctx-api) | ctx.email - the app's mailbox | L190-L274 |
| [Capabilities of `ctx` (one page each)](#capabilities-of-ctx-one-page-each) | - | L276-L296 |
| [Invoke a function](#invoke-a-function) | From TypeScript | L298-L371 |
| [Deploy a function](#deploy-a-function) | - | L373-L464 |
| [Worked example - sync a Stripe subscription, then write](#worked-example--sync-a-stripe-subscription-then-write) | - | L466-L527 |
| [Scheduled functions (run a function on a cadence)](#scheduled-functions-run-a-function-on-a-cadence) | - | L529-L606 |
| [Invoked by a live game tick (the `call` path)](#invoked-by-a-live-game-tick-the-call-path) | - | L608-L657 |
| [Gas sponsorship functions](#gas-sponsorship-functions) | - | L659-L738 |
| [Secrets](#secrets) | - | L740-L759 |
| [Limits](#limits) | - | L761-L773 |
| [What's enforced vs not](#whats-enforced-vs-not) | - | L775-L787 |
| [Related](#related) | - | L789-L803 |
<!-- toc:end -->

## Why functions are still safe (the policy boundary)

Two guarantees hold no matter what a function's code does:

1. **Every write goes back through the policy boundary.** A function writes via
   `ctx.bounded` (the data plane), so authorization rules are enforced and
   declared invariants are re-checked. A function **cannot break a declared
   invariant** — a violating write comes back as a `409` and throws inside the
   function.
2. **Invocation is policy-gated.** *Who* may call a function is the `auth`
   expression — a policy rule, evaluated by the **same engine** as your
   read/create rules, **before** the function runs. Authorization stays
   declarative and analyzable; it does not live in the function body.

What is **not** governed: the function's own logic (the third-party call, the
transform). That's the deliberate trade — imperative power in exchange for
"Bounded enforces declared invariants and authorization rules, and does not
govern the function body."

**Caller-scoped vs service identity.** A normal function writes as the verified
caller, so `auth: "true"` means any logged-in caller may invoke it and
`ctx.bounded` still cannot exceed that caller's data-plane authority. A function
that declares `actAs` writes as a backend/service identity and is therefore
privileged: its `auth` rule must imply the app's admin predicate, and nothing
checks that for you. Two runtime-valid gates satisfy it. The control-plane roster - the app owner and
every `bounded share --role admin` collaborator, which the runtime exposes as the
reserved `__owners__`/`__admins__` sets - needs no collection at all:
`@user.id != null && (get(/__owners__/@user.id) != null || get(/__admins__/@user.id) != null)`.
An app-data `admins/$userId` collection works too, gated as
`get(/admins/@user.id).active == true` (`.active == true` implies the row exists
while giving you a real off-switch - see
[admin-and-ownership.md](admin-and-ownership.md)); declare and bootstrap that
scope before deploying the function. Reach for the collection only when the
people who may run the service identity are end-users rather than your team.

## When to reach for a function — read this first

A Function's **imperative body is not governed by the policy**.
Default to enforced rules and declared invariants, then hooks; reach
for a function **only when the logic must leave the boundary** (external API,
secrets, complex imperative work). The full
decision guide — the hierarchy, the agent-facing rule, and concrete
function-vs-not examples — is its own doc:

> **[functions-when-to-use.md](functions-when-to-use.md) — when to use a function (and when NOT).**
> Read it before adding a function.

One-line rule of thumb: if the logic must *pull from / push to* the outside
world and *then* write, it's a function. If it only *reacts* to a write, it's a
hook (in-boundary) or a webhook (notify-out). Heavy/long compute or
native-binding npm is **not** Bounded — use your own server as a `@bounded-sh/server`
client.

## Declare a function (policy)

Functions live in a top-level `functions` block — a sibling of your collection
paths and `links`, declared once at the root of the policy:

```json
{
  "constants": {
    "FOUNDER": "<founder-user-id>",
    "SUBS_SYNC_ACTOR": "AK5RcyBCHnMmiS9KN1RMPktVKpjeEZKMhV6oe6r7m9Hm"
  },
  "subs/$userId": {
    "rules": {
      "read": "@user.id != null && @user.id == $userId",
      "create": "@user.id != null && @user.id == @const.SUBS_SYNC_ACTOR",
      "update": "@user.id != null && @user.id == @const.SUBS_SYNC_ACTOR",
      "delete": "false"
    },
    "fields": { "active": "Bool", "renewsAt": "UInt" }
  },
  "stripeCustomer/$customerId": {
    "rules": {
      "read": "@user.id != null && get(/admins/@user.id) != null",
      "create": "@user.id != null && @user.id == @const.SUBS_SYNC_ACTOR",
      "update": "@user.id != null && @user.id == @const.SUBS_SYNC_ACTOR",
      "delete": "false"
    },
    "fields": { "user": "String" }
  },
  "admins/$adminId": {
    "rules": {
      "read": "true",
      "create": "@user.id != null && (get(/admins/@user.id).active == true || @user.id == @const.FOUNDER)",
      "update": "@user.id != null && get(/admins/@user.id).active == true",
      "delete": "@user.id != null && get(/admins/@user.id).active == true"
    },
    "fields": { "active": "Bool" }
  },
  "functions": {
    "syncStripe": {
      "auth": "@user.id != null && get(/admins/@user.id).active == true",
      "entry": "functions/syncStripe.ts",
      "actAs": "AK5RcyBCHnMmiS9KN1RMPktVKpjeEZKMhV6oe6r7m9Hm",
      "timeout": 30,
      "secrets": ["STRIPE_KEY"]
    }
  }
}
```

Seed `admins/<FOUNDER>` once as the founder after deploy, with `{ "active": true }`.
`bounded data set` does not bypass rules; the founder disjunct is what makes the
first write possible. After that, active admins may create later admin rows. See
[admin-and-ownership.md](admin-and-ownership.md#bootstrapping-the-first-admin--the-genesis-flow).
The gate is a **real off-switch**: every privileged rule and the `syncStripe`
`auth` read `get(/admins/@user.id).active == true`, so setting a compromised
admin's row to `{ "active": false }` immediately blocks them from invoking this
`STRIPE_KEY`-signing Function. An active admin performs that deactivating write;
`update` also requires `.active == true`, so a deactivated admin cannot reactivate
themselves. Because this `admins` registry declares `active`, do not gate on
`get(/admins/@user.id) != null` alone - existence never consults `active`, leaving
this money-adjacent Function with no working revocation. (A registry that declares
**no** `active` field may gate on bare existence and revoke by deleting the row;
this example ships `active`, so its gate must read it.)
Replace the sample sync address with one dedicated to your app, using the same
public address for both `SUBS_SYNC_ACTOR` and `syncStripe.actAs`. Admins may
invoke the Function, but only that service identity may create or update
subscription rows; an admin cannot bypass the Function with a direct client
write. That same identity owns the `stripeCustomer/$customerId -> user` mapping,
which a verified Stripe webhook writes on Checkout completion; `syncStripe` reads
the credited account from that mapping instead of trusting a caller-supplied id.
For offchain data writes, the owner-declared `actAs` identity does not
need a private key; cryptographic/onchain signing does.

*(This exact snippet validates clean against the real policy validator.)*

| Key | Meaning |
|---|---|
| `auth` | **Required.** The invocation rule — a policy expression (same language as `rules`). `@user` is the verified caller — `{ id, address, email }` where `@user.id` is the universal stable identity (always present), `@user.address` is a real onchain wallet (present by default for supported email/social logins too, and null for phone-only sessions, `auth.wallets: false` apps, and the legacy lazy `authMode: "bounded"` path), and `@user.email` is the verified email (null for wallet logins). `"true"` = any logged-in caller; `get(/admins/@user.id).active == true` = only active admins (a real off-switch). Gate identity/membership on `@user.id`. Evaluated before the function runs; deny → `403`. |
| `entry` | **Required.** Relative path to the function's source file (e.g. `functions/syncStripe.ts`). No absolute paths, no `..`. |
| `timeout` | Optional. Per-invocation wall-clock seconds, `1`–`900`, or `1`–`840` for a scheduled function (default `30`). |
| `secrets` | Optional. UPPER_SNAKE_CASE names exposed to the function as `ctx.env.*`. Only declared names are surfaced. Allowed under top-level `oapp: true`: the owner of an Owned app sets the values with `bounded secret put`, and an APO is refused while any person-set key remains (only keys the app's own agent donated pass). `actAs` is not a secret. |
| `sandbox` | Optional. `true` or `{ "enabled": true }` opts this function into app-scoped `ctx.sandbox` container operations. Omitted/`false` keeps `ctx.sandbox` unavailable. Use only for trusted backend jobs that need isolated command/file execution. **Concurrency-bounded:** a sandbox container is a real shared resource, so an app (and an account, across its apps) may only hold a limited number of live containers at once - each distinct `scope` you pass is a distinct container that counts toward the limit, and a container stays counted for a short idle window after your call returns (it is kept warm, not destroyed). Exceeding the limit is a fail-closed `429` `sandbox_concurrency_limit` (with `retryAfterMs`); reuse the **same** `scope` for sequential steps that share a workspace so they share one container instead of each consuming a slot. Sandbox is a paid capability - a plan (or account) with no sandbox allowance is refused with `403` `sandbox_capability_plan_gated`. |
| `build` | Optional. Grants app-build origination via `ctx.build` (the unified Build system). `{ profile, create?, edit?, fork?, view?, cancel? }` - the capability *is* the authority (invariant 4). **Cannot** be combined with `webhook`, `browser`, or `public`: a build capability on an unauthenticated Internet surface would let anonymous callers spend the owner's build funds, so the validator rejects both combinations. Promotion and gate-decision authority are never grantable. See [§ctx.build](functions-ctx-build.md). |
| `public` | Optional. `true` serves the function on the app's public HTTP surface (`https://<slug>-api.bounded.page/<name>/...` and `https://functions.bounded.sh/apps/<appId>/<name>/...`) with **no Bounded session required**: the function receives a standard `Request` and may return a `Response`. Requires the literal `auth: "true"` - which on its own never makes a function public - and cannot be combined with `actAs`, `build`, `apps`, `email`, `queueCallable`, `webhook`, or `browser`. A valid Bounded bearer runs it as that user; every other caller runs it as the function-scoped public principal, so it must authorize its own actions. See [public functions](public-functions.md). |
| `email` | Optional. The app's mailbox, as `ctx.email`: `{ "read"?: bool, "send"?: bool, "outreach"?: bool }` with at least one of `read` or `send`. `outreach: true` needs `send: true` and allows `ctx.email.send({ outreach: true })` (see [ctx.email](#ctxemail--the-apps-mailbox)). Never issued to `public`, `browser` or `webhook` functions, and cannot be combined with them. |
| `methods` | Optional, `public` only. The verbs the route answers, from `GET`, `POST`, `PUT`, `PATCH`, `DELETE`. Omitted means `POST`; `HEAD` follows `GET`; `OPTIONS` follows `cors`. |
| `cors` | Optional, `public` only. `"app"`: the platform answers preflight and reflects only the app's configured origins (slug host, custom domains, added extras). `"passthrough"`: `OPTIONS` and your own `Access-Control-*` headers reach the caller. Omitted: no CORS. |
| `site` | Optional, `public` only. `true` also serves the function at `/<name>/...` on every address that serves the app's site (slug host and custom domains), ahead of any site file or route under that path. Not allowed on a function named `health`. See [public functions](public-functions.md#on-the-apps-own-address). |
| `publicQueueCallable` | Optional. `true` lets a background job that descends from a public route (`public`, `browser`, or `webhook`) replay here **as that route's reserved principal** (never as system); this function's `auth` rule is then evaluated for that identity, so gate it on `@const.BOUNDED_PUBLIC_PRINCIPAL_<FN>`. May sit beside `queueCallable`; never with `actAs`, `build`, `apps`, `email`, or a public surface. See [ctx.enqueue](functions-ctx-enqueue.md#public-origin-jobs). |
| `environments` | Optional, **CLI-only**. A non-empty array of names from the policy's top-level `environments` block: this function deploys to those environments and to no others, and the key is stripped before the policy is sent. Every other environment drops the function entirely, so a test-venue function cannot reach a real app — and once any function carries this key, `deploy`/`functions deploy --all` refuse to run without `--environment`. See [environments.md](../../bounded-deploy/docs/environments.md#environment-scoped-functions). |

**Auth-by-policy is the point.** Because the invocation rule is evaluated by the
same engine as your data rules, "who can call this when" is declarative,
consistent, and analyzable — not buried in imperative code.

## Write a function (the `ctx` API)

A function is a default-exported async function. It receives the caller-supplied
`args` and an injected `ctx`:

```ts
export default async function (args, ctx) {
  // ctx.user   — the verified caller, or the service identity when actAs is set
  //              (the invocation auth gate still evaluated the original caller first)
  // ctx.bounded — pre-authed @bounded-sh/client client; writes go THROUGH invariants
  // ctx.env    — the resolved secrets (declared names): app-store + deploy-time
  // ctx.secrets — await ctx.secrets.get("NAME"); the documented secret accessor
  // ctx.ai     — built-in AI router, no provider key in app code
  // ctx.services — managed third-party API discovery/invoke
  // fetch      — standard outbound HTTP
  return { ok: true };
}
```

| `ctx` member | What it is |
|---|---|
| `ctx.user` | `{ id, address, email, claims, system? }` — the verified caller for a normal function. `ctx.user.id` is the **universal stable identity** (always present; equals `@user.id` in policy) — use it for ownership/membership. `ctx.user.address` is a **real onchain wallet** (equals `@user.address`; present by default for supported email/social logins, null for phone-only sessions, `auth.wallets: false` apps, and the legacy lazy `authMode: "bounded"` path) — use it only for onchain/wallet semantics. For an `actAs` function, Bounded first evaluates `auth` against the original caller and then sets `ctx.user.id == ctx.user.address == actAs`; `ctx.bounded` uses that same service identity. The function body does not receive the original caller as `ctx.user`. |
| `ctx.auth` | `{ enforced, rule, system }` — **authorization the platform ALREADY did for you.** `rule` is the exact policy `auth` expression that passed before your code ran (null for system/scheduled runs). Read this instead of re-implementing authz: if you declared an `auth` gate, it has already passed. |
| `ctx.bounded` | A pre-authed data client: `ctx.bounded.get(path)`, `.getMany(paths)`, `.set(path, doc)`, `.setMany([{ path, document }, ...])`, `.delete(path)`, and `ctx.bounded.runQuery(path, queryName, args?)`. **Writes are re-checked by enforced rules and invariants** - a `409` throws. `setMany` is one atomic batch of at most 100 writes, so use it for transfers/settlement. Each call is its own network request, so read several documents with one `getMany` (up to 200 paths, answered in order) or with `Promise.all`, never one `await` after another. A read the acting identity's read rule denies does not throw: `get` returns `null` and a list leaves the row out, exactly as if it did not exist, so never treat `null` as "no limit reached" or "not blocked". A field value of `{ operation: "increment", value: n }` adds `n` atomically on the server (rules see the result in `@newData`); use it for counters and balances in place of read, add, write back. `runQuery` runs one of your policy-declared, deploy-validated queries under the acting identity's read authority, so you **reuse policy logic for authz/data instead of re-implementing it** (e.g. an `isTeamMember` query). See [staging file saves](files-and-search.md#saving-a-file-from-a-function) for storing bytes the function holds and [staging file reads](files-and-search.md#reading-a-file-from-a-function) for fetching a stored file. |
| `ctx.env` | The resolved secrets, narrowed to the names in `functions.<name>.secrets`. Values come from the app secret store (`bounded secret put`); bare `--secret NAME` declares exposure on a standalone deploy, while legacy `--secret NAME=VALUE` overrides the store for that function version. Nothing undeclared leaks in. |
| `ctx.secrets` | The documented secret accessor: `await ctx.secrets.get("NAME")` returns the value (or null). Reads the **same** resolved map as `ctx.env`, so `bounded secret put OPENAI_KEY …` → `ctx.secrets.get("OPENAI_KEY")` works. See [secrets.md](secrets.md). |
| `ctx.ai` | **The built-in AI router - chat (`run`), images (`generateImage`), speech (`generateSpeech`), music (`generateMusic`), video (`generateVideo`/`getJob`). No API key.** Routes any model through the Bounded AI Gateway, billed to the app owner's credit pool, capped fail-closed. This is how you add an LLM - or native image, speech or video generation - to your app; see [§ctx.ai](functions-ctx-ai.md) and [§media](functions-ctx-ai.md#ctxai-media-generation---images-speech-and-music-sync-video-async-jobs) below. See [staging transcription](functions-ctx-ai.md#speech-to-text-with-ctxaitranscribe) for short recordings. |
| `ctx.services` | **Managed third-party API discovery and proxy invoke — `search`, `describe`, `invoke`.** Search/describe help agents find the right API shape. Invoke runs through Bounded's managed provider proxy, billed to the app owner's credit pool at the applicable upstream service cost plus our markup, capped fail-closed. See [§ctx.services](functions-ctx-services.md). |
| `ctx.enqueue` | **Background jobs — `ctx.enqueue(functionName, payload?, opts?)` → `{ jobId }`.** Schedule another deployed function (or this one) to run *later*, server-side, without blocking. The queued run is never deputized as the enqueuer: a job from a trusted caller executes as the **null system principal** (`ctx.user.id == null`, `ctx.user.system == true`) and the target must opt in with `queueCallable: true`, while a job that descends from a public route replays as **that route's reserved principal** and the target must opt in with `publicQueueCallable: true` instead. Either way it receives `payload` as its `args` and meters compute usage exactly like an HTTP invocation. See [§ctx.enqueue](functions-ctx-enqueue.md). |
| `ctx.build` | **Governed app builds — `create` / `edit` / `fork` / `get` / `cancel`.** Present only when the function's policy declares a `build` capability; otherwise every method returns `{ ok: false, reason: "build_capability_missing" }` with no network call. Originates AI app builds through the unified Build control plane, funded and governed by the named build profile. See [§ctx.build](functions-ctx-build.md). |
| `ctx.email` | **The app's own mailbox** (`<slug>_xxxx@mail.openapps.xyz`). Present only when the function declares `email`; otherwise `{ ok: false, error: "email_unavailable" }`. Details below. |
| `fetch` | The standard global — call any third-party API (a broker, a data feed, Stripe…). **For LLM/AI inference use `ctx.ai`, not `fetch` + your own key.** For Bounded-managed service proxies use `ctx.services`; for providers you integrate directly, keep keys in `ctx.secrets`. |
| `ctx.appId` | The app this function belongs to. |

### ctx.email — the app's mailbox

Declared per function with `"email": { "read": true, "send": true, "outreach": true }`. Every method returns `{ ok: true, ... }` or `{ ok: false, error, hint? }`.

| Method | Needs | Does |
|---|---|---|
| `address()` | read | The mailbox address. |
| `status()` | read | `{ inboundCount, unreadCount, sentCount, outreach: { sentLast24h, dailyLimit, paused, pauseReason } }`. |
| `list({ limit, cursor, unreadOnly })` / `get(id)` | read | Message summaries (newest first, `nextCursor`) / one message with body. |
| `markRead(id)` / `markAllRead()` | read | Mark inbound mail read. |
| `send({ idempotencyKey, to, cc?, bcc?, subject, text?, html?, outreach? })` | send | Send mail (up to 50 addresses, a small per-message charge). The same `idempotencyKey` never sends twice. |
| `suppress(address)` | send | Never send outreach to this address again, or to a `+tag` variant of it. Takes a plain address such as `name@example.com`. |
| `suppressions({ limit, after })` | read or send | The suppression list, paged by address: `{ suppressions: [{ address, reason, createdAtMs }], next }`. |

**Outreach** (`send({ ..., outreach: true })`, needs the `outreach` grant) is for individually addressed business email to people who have not written to you; the Acceptable Use Policy governs who may be mailed. The platform enforces: exactly one `to`, a plain address such as `name@example.com` (no display name, quotes or brackets), and no `cc`/`bcc`; plain `text` only (no `html`); an added footer with the app name, postal address and unsubscribe link; RFC 8058 `List-Unsubscribe` headers; a per-app suppression list that unsubscribes and bounces feed, which also covers `+tag` variants of an address; at most 30 sends per rolling 24 hours, counting sends the provider rejected; and an automatic pause when complaints or hard bounces run high (it lifts as they age out). Ordinary mail gets none of these.

`outreach` is `true` or `false`; any other value is refused with `email_outreach_invalid` rather than sent as ordinary mail.
Until the platform enables the outreach class, `send({ outreach: true })` answers `email_outreach_unavailable`; ordinary mail works as usual.

Outreach errors: `email_outreach_not_granted`, `email_outreach_unavailable`, `email_outreach_invalid`, `email_outreach_text_only`, `mailbox_outreach_single_recipient`, `mailbox_outreach_address_invalid`, `email_recipient_suppressed`, `email_outreach_daily_limit`, `email_outreach_paused`. An outreach send the provider definitely rejects is refunded and answers `email_provider_rejected`; use a new `idempotencyKey` to retry. Ordinary mail answers an uncertain provider failure with `email_delivery_unconfirmed` and keeps its charge: do not resend it under a new key, because it may have been delivered.

```ts
export default async function (args, ctx) {
  // gate awareness — the platform already enforced your `auth` rule; don't redo it
  // ctx.auth -> { enforced: true, rule: "@user.id != null", system: false }

  // reuse a policy-declared named query instead of re-implementing the logic
  const total = await ctx.bounded.runQuery(`polls/${args.pollId}`, "total", {});
  return { total };
}
```

```ts
// one atomic settlement batch; nothing partial commits
export default async function settleTrade(args, ctx) {
  const buyer = ctx.user.id;
  const good = await ctx.bounded.get(`goods/${args.goodId}`);
  if (!good) return { ok: false, error: "not_found" }; // missing or hidden both read as null

  // increment is applied on the server, so two trades at once cannot lose an update;
  // the wallet rules and the conserve invariant decide whether the buyer can pay
  await ctx.bounded.setMany([
    { path: `goods/${args.goodId}`, document: { ...good, holder: buyer } },
    { path: `wallets/${good.holder}`, document: { ink: { operation: "increment", value: good.price } } },
    { path: `wallets/${buyer}`, document: { ink: { operation: "increment", value: -good.price } } },
  ]);
  return { ok: true };
}
```

You only write the function body; Bounded handles the wrapper around it.

## Capabilities of `ctx` (one page each)

Everything below is a facet of the same `ctx` object; each has its own page so a
function that does not use it never loads it.

| You need | Read |
|---|---|
| `ctx.ai.run`, `ctx.ai.generateImage`, `ctx.ai.generateSpeech`, `ctx.ai.generateVideo`, `getJob`, AI budgets | [functions-ctx-ai.md](functions-ctx-ai.md) |
| `ctx.ai.transcribe` (staging) | [Transcription](functions-ctx-ai.md#speech-to-text-with-ctxaitranscribe) |
| `ctx.services`, managed third-party APIs, `bounded services` | [functions-ctx-services.md](functions-ctx-services.md) |
| `ctx.browser`, headless browser, smoke tests, egress-fenced browsing | [functions-ctx-browser.md](functions-ctx-browser.md) |
| `ctx.enqueue`, background jobs, queues, `queueCallable`, `publicQueueCallable`, replay identity | [functions-ctx-enqueue.md](functions-ctx-enqueue.md) |
| `ctx.build`, functions that originate app builds, promotion profiles | [functions-ctx-build.md](functions-ctx-build.md) |

A scheduled run, and a queued run from a trusted enqueuer, executes as the null
system principal: `ctx.user` is `{ id: null, address: null, email: null, system: true }`,
so gate on `ctx.user.id == null`, never on `ctx.user` itself (which is always an
object). The one exception is a queued job that descends from a public route: it
replays as **that route's reserved principal**, so `ctx.user.id` is non-null there
and the target opts in with `publicQueueCallable` instead. See
[functions-ctx-enqueue.md](functions-ctx-enqueue.md).

## Invoke a function

A function declared `public: true` answers plain HTTP at the app's API host with no session; see [public functions](public-functions.md).
For authenticated functions, use the CLI or the appropriate SDK client below.
The CLI attaches the same session token as `bounded data`, so Bounded verifies your identity and evaluates the function's `auth` rule before running it:

```sh
bounded functions invoke syncStripe --app-id <id> --data '{"customerId":"cus_123"}'
```

It prints the function's JSON result, or fails with a public error such as
`401` not logged in, `403` the `auth` rule denied you, `404` unknown function,
or the error the function threw.

### From TypeScript

In browser/React Native code, use `functions.invoke(name, args)` from `@bounded-sh/client`.
It attaches the current user's session token automatically, just like the data plane:

```ts
import { functions } from "@bounded-sh/client";

const res = await functions.invoke("syncStripe", { customerId });
// → the function's JSON return value.
```

The browser client also exports `invokeFunction(name, args)` as the same call.
Both accept an optional third argument `{ timeoutMs, headers }`.
On a server, initialize `@bounded-sh/server` and use the wallet client's own method; the function's `auth` rule and `ctx.user` see that wallet.
Top-level server auth operations are unavailable, even with `BOUNDED_PRIVATE_KEY` set:

```ts
import { init, createWalletClient } from "@bounded-sh/server";

await init({ appId: "<appId>" });
const vault = await createWalletClient({ keypair: process.env.VAULT_KEY! });
const res = await vault.invoke("syncStripe", { customerId });
```

Direct invocations that perform cost-bearing `ctx.ai` or `ctx.services` work also require a stable `Idempotency-Key` in `headers`; see [managed-service replay](functions-ctx-services.md#direct-invocations).

The platform gates the call on the function's `auth` rule using the verified
caller, so the identity the function sees is exactly the one your data rules
would see. On failure it throws `FunctionInvokeError` with the public status
code and message.

Every run is funded before it starts: the app's payer must hold credits for the
worst case of the run (its declared timeout, one worker load, an allowance of
datastore work), settled at the measured cost when it ends. A payer at zero gets
`402` with `code: "insufficient_funds"` and `retry: { condition: "funding_available" }`
(an app spending allocation at its limit gets an `allocation_*` code); a per-app
cap gets `429 usage_cap_exceeded`; and billing that cannot answer gets `503`
with `services_billing_unavailable` (or `courtesy_renewal_unavailable`,
`ledger_capacity_exhausted`, `admission_protocol_unavailable`) and a
`Retry-After`. In every one of those cases the function did not run and nothing
was charged; the same `Idempotency-Key` is safe to send again once the condition
clears. A run that ended (2xx, or a terminal 4xx it returned) is remembered for
seven days: a second `/invoke` with the same `Idempotency-Key` and the same
arguments is refused with `409 invocation_replayed` and `canonicalStatus`
instead of running twice; a different payload under the same key is
`409 idempotency_conflict`; a duplicate that arrives while the first is still
running is `409 invocation_in_progress` with `Retry-After`. Public HTTP routes
replay the original response instead; see
[public functions](public-functions.md#what-the-caller-gets-and-what-the-platform-records).
The rules that decide what your function's return value means to the platform
(which statuses are terminal, which retry, why a redirect is a `502` you must
fix) are in the same section; they apply to every lane.

What this means for retries on the signed-in lane:

- **A 2xx answer is final for its key, and the answer is not kept.** A repeat gets `409 invocation_replayed` with no result. So a function must not answer `200 { retry: true }` and expect the caller to resend the same key: that resend can never run.
- **To try a declined action again, send a new `Idempotency-Key` and keep the same request id in the arguments.** The request id is what your own record dedupes on; a new request id on a retry turns a lost answer into a second payment.
- **A run that threw or timed out is not final, so the same key runs again.** Make the body safe to re-run: write your own create-once record (`requests/<userId>/<requestId>`) in the same `setMany` as the effect, and on a repeat read that record and return its outcome.
- **Decide "conflict, try again" from `e.status` / `e.code`, never from the error text.** A rule denial reads "Access denied by policy." and carries no "conflict" or "version" word.

## Deploy a function

```sh
bounded functions deploy syncStripe \
  --entry functions/syncStripe.ts \
  --app-id <id> \
  --auth 'get(/admins/@user.id).active == true' \
  --secret STRIPE_KEY \
  --timeout 30

printf '%s' "$STRIPE_KEY" | bounded secret put STRIPE_KEY --value-stdin --app-id <id>
bounded functions list   --app-id <id>
bounded functions logs   syncStripe --app-id <id>
```

The `--entry` may be **TypeScript or JavaScript**. Type annotations are fine.
Bare `--secret STRIPE_KEY` declares the name without putting its value in argv;
`secret put` supplies the app-stored value separately.

**A function may be split across files.** Import siblings with ordinary relative
specifiers and deploy the entry as usual - the CLI uploads the entry plus the
source files in its directory, and the platform bundles them:

```
functions/
  syncStripe.ts        ← --entry, imports "./stripe/charges"
  stripe/
    charges.ts
```

Keep a function's modules inside the entry's own directory: that directory is
what gets uploaded, so an import reaching outside it will not resolve. Only
source extensions travel (`.ts`, `.tsx`, `.js`, `.mjs`, `.json`, …) - a README or
a fixture in that folder is ignored - and `node_modules` is never uploaded.
Limits are 100 files, 512 KB per file
and 2 MB total; an oversize tree is refused locally with those same numbers.

**A function may import npm packages** listed in the `package-lock.json` (npm 7
or newer) nearest the entry, at or above its folder within the project. The
platform installs the exact locked versions from the public npm registry,
checked against the lockfile's integrity hashes and without install scripts,
and bundles them. Private registry, git, file and workspace packages are
refused, as are packages that open raw sockets (`net`, `tls`,
`cloudflare:sockets`) or load a module chosen at runtime. Run `npm install
<pkg>` and deploy; a package the lockfile does not list is refused by name.
Older CLI versions upload only the entry and refuse a relative import at deploy
time with `Relative import ... cannot be resolved`, so if you see that, update.

**Never import a credential file into a function.** A bundle is a stored
artifact, so importing a key file hardcodes a secret into it. The CLI refuses to
package a file in the closure whose bytes look like credential material - a PEM
private key, a GCP/Firebase `service_account` JSON, a Bounded credentials file,
or a raw Solana keypair array - and redirects you to the supported path:

```
refusing to package infra/service-account.json (imported by function entry syncStripe.ts):
it looks like a service-account key. A function must not bundle a credential file -
store the value with `bounded secret put <NAME>` and read it from ctx.env at invoke time.
```

The supported path is [secrets](secrets.md): `bounded secret put NAME` stores the
value per app, you declare `NAME` under `functions.<name>.secrets`, and the
function reads it from `ctx.env.NAME` / `ctx.secrets.get("NAME")` - resolved at
invoke time, never baked into the artifact. If a file genuinely is not a secret
and trips the check (e.g. a 32/64-integer hash-vector fixture the function
imports), clear it locally with `BOUNDED_PACKAGING_ALLOW=<relative/path>` - an
environment override, deliberately not a committed file a repository contributor
could edit in the same change that plants the key.

Two deploy-ordering notes worth knowing:
- **A policy deploy preserves deployed functions.** When your `policy.json` omits
  the `functions` block, the server carries the already-deployed functions (and
  their pinned code versions) forward, so a plain `bounded deploy` no longer drops
  them — no need to re-run `bounded functions deploy` afterward. To remove a
  function, use `bounded functions delete <name>` (a policy that explicitly
  declares `functions` is still honored verbatim). *(Older behavior wiped the
  functions on any policy deploy; fixed in the dev-api 2026-07-09.)*
- **Pins take ~20–30s to propagate.** A 404 right after a successful
  `functions deploy` usually just needs a short wait, not a redeploy.

A function's `console.*` output is **captured** and viewable; **who** may view it
is the per-function `logsAuth` policy rule (defaults to app managers; declared
secret values are redacted). Set a fixed backend identity with `actAs`. In a
policy file these are `logsAuth` and `actAs`; on standalone function deploys,
explicit flags replace those fields and omitted optional metadata is preserved
by the deploy service. See [identity-and-logs.md](identity-and-logs.md) and
[service-keys.md](service-keys.md).

Remove or replace a function with the Bounded CLI when you no longer want it
exposed. Deploy validates the function declaration and updates the app's
registered backend code. Only the app owner or an authorized collaborator may
deploy.

## Worked example — sync a Stripe subscription, then write

`functions/syncStripe.ts`:

```ts
export default async function (args, ctx) {
  // Only admins reach here — `auth` gated the original caller before actAs.
  const { customerId } = args;
  if (!customerId) throw new Error("customerId is required");

  // Derive the credited account from a SERVER-HELD mapping, never from a caller
  // argument. `stripeCustomer/$customerId` is written only by the sync service
  // identity from a verified Stripe webhook / Checkout completion, so it is the
  // trusted link between a paying customer and an app account. Any userId in
  // `args` is untrusted and is deliberately ignored — trusting it would let an
  // admin credit their own account using a stranger's customerId.
  const mapping = await ctx.bounded.get(`stripeCustomer/${customerId}`);
  const userId = mapping?.user;
  if (!userId) throw new Error("no verified mapping for this Stripe customer");

  // 1. Pull from a third-party API using a declared secret.
  const resp = await fetch(
    `https://api.stripe.com/v1/customers/${customerId}/subscriptions`,
    { headers: { Authorization: `Bearer ${ctx.env.STRIPE_KEY}` } }
  );
  if (!resp.ok) throw new Error(`Stripe error ${resp.status}`);
  const data = await resp.json();
  const sub = data.data?.[0];

  // 2. Transform.
  const active = sub?.status === "active";
  const renewsAt = sub?.current_period_end ?? 0;

  // 3. Write THROUGH the boundary. If your policy has, say, an invariant on
  //    `subs`, this write is still checked — the function can't bypass it.
  //    ctx.user and the data client act as SUBS_SYNC_ACTOR, the only identity the
  //    collection allows to create/update rows. The original admin is not ctx.user.
  await ctx.bounded.set(`subs/${userId}`, { active, renewsAt });

  return { ok: true, active, renewsAt };
}
```

Invoke it from your admin dashboard with
`bounded functions invoke syncStripe --app-id <id> --data '{"customerId":"cus_123"}'`
(or the TypeScript fetch shown above).

Flow: logged-in admin → invoke (attaches token) → Bounded auth gate (verify token →
resolve `@user` → evaluate `get(/admins/@user.id).active == true` → allow) → the
function (fetch Stripe → transform → `ctx.bounded.set`, re-checked by your rules +
invariants as the declared sync service identity) → returns JSON.

> **Caller-supplied ids are untrusted.** The `auth` boundary proves *who may
> invoke* the Function - not *that the Stripe customer belongs to the account being
> credited*. If the Function trusted a caller-supplied `userId`, an admin (or any
> admin-reachable path: a support tool, an automation, a compromised session) could
> pass a stranger's paying `customerId` with their own `userId` and grant
> themselves a subscription paid for by someone else - or point at an unpaid
> customer to mark a real subscriber unpaid. Derive the credited account from the
> server-held `stripeCustomer/$customerId -> user` mapping that only a verified
> Stripe webhook / Checkout completion (running as the sync service identity) may
> write, and ignore any `userId` in the invocation args.

## Scheduled functions (run a function on a cadence)

> **Available now.** A collection's `schedule { every, run }` whose `run` names a
> top-level `functions.<name>` **fires on the cadence**. It can do
> everything a function can — `ctx.fetch` egress, `ctx.ai.run`, and `ctx.bounded`
> writes through your rules + invariants. Use `actAs` on the function to run it as
> a real identity (so its writes satisfy owner/controller rules) — see below.
>
> **One deploy-ordering rule:** deploy the function before, or together with, the
> policy that schedules it. If you deploy the schedule first, deploy or re-deploy
> the function afterwards so Bounded can attach the schedule to the target.

A function is *meant* to be invokable **on a schedule**, not just on demand: a
collection's `schedule { every, run }` whose `run` names a
**function** (instead of a `hooks.scheduled.<run>` bytecode hook) runs that
function on the cadence as the **system principal**.

```json
{
  "constants": { "FOUNDER": "<founder-user-id>" },
  "rollups/$day": {
    "rules": { "read": "true", "create": "false", "update": "false", "delete": "false" },
    "fields": { "total": "UInt" },
    "schedule": { "every": "1d", "run": "rollupDaily" }
  },
  "admins/$adminId": {
    "rules": {
      "read": "true",
      "create": "@user.id != null && (get(/admins/@user.id).active == true || @user.id == @const.FOUNDER)",
      "update": "@user.id != null && get(/admins/@user.id).active == true",
      "delete": "@user.id != null && get(/admins/@user.id).active == true"
    },
    "fields": { "active": "Bool" }
  },
  "functions": {
    "rollupDaily": {
      "auth": "@user.id != null && get(/admins/@user.id).active == true",
      "entry": "functions/rollupDaily.ts",
      "timeout": 120
    }
  }
}
```

*(Validates clean and **fires** — `schedule.run` can name either a scheduled hook
or a top-level function. The `admins` registry gates every privileged path on
`.active == true` (a real off-switch: `active: false` revokes a user-invoker, and
`update` itself requires `.active == true`, so no self-reactivation); seed
`admins/<FOUNDER>` `{ "active": true }` once as the founder. Add
`"actAs": "<address>"` to the function block to run it as that identity so its
`ctx.bounded` writes satisfy owner/controller rules; without `actAs` it runs as
the all-null system principal, which cannot bill `ctx.ai` or satisfy
`owner == @user.id`.)*

> **`dueRows.run` takes a hook, not a function.** A `dueRows { run }` that names a
> function is rejected at deploy, because a function is not told which row is due.
> For per-row cadence use a scheduled **hook** (which gets the row); use
> `schedule.run` → function for a recurring sweep and do row fan-out inside it.

**Three principal contexts, one function.** The same function can run under three
different callers — see [principals-and-origins.md](principals-and-origins.md) for
the canonical explainer:

1. **User invocation** (`bounded functions invoke`) — gated by the function's
   `auth` rule. `@user` / `ctx.user` is the verified caller.
2. **System / scheduled run** (the schedule, below) — authorized by the
   owner-deployed `schedule` itself: it lives in your signed policy, so Bounded
   runs the function as the **system principal** (`@user` all-null), skipping the
   user-facing `auth` rule.
3. **Live game `call`** (a deterministic tick invokes the function) — gated by
   BOTH the game's `session.live.calls` whitelist AND the function's own `auth`
   rule (with `@user` = the live principal and `@origin` populated). Covered next.

Either way every write still goes **through** your rules + invariants via
`ctx.bounded`. `every` accepts `<n>s|m|h|d` (1s–366d); schedules are offchain-only
and never run on a preview app.
Hook form + the full `run` unification:
[hooks-scheduled-webhooks.md](hooks-scheduled-webhooks.md).

## Invoked by a live game tick (the `call` path)

A deterministic live tick can reach the outside world by returning a **call** —
`return { state, call: { fn, args, as } }` — which the runtime drains and routes to
function invocation. The tick `call`ing a function is THE primitive behind AI
NPCs, in-game settlement, and a player action that needs external data
([live-runtime.md](live-runtime.md), [ai-npcs.md](ai-npcs.md)). Two gates apply,
and they are **orthogonal** — both must pass:

1. **The game's `session.live.calls` whitelist** — the owner-declared list of
   function names the tick is allowed to invoke at all. A function not on the list
   is unreachable from a tick.
2. **The function's own `auth` rule** — now **evaluated for live calls too**
   (with `@user` = the live principal and `@origin` populated). This is the change:
   the live path no longer skips per-function auth. Gate the function on
   `@origin` so it accepts *only* its own game's tick.

There is no human caller, so `@user` is the **live acting principal**: the
anonymous system principal (`{ id: null, address: null, email: null, system: true }`)
by default, or the identity declared via `session.live.runAs` / the function's
`actAs` (see [principals-and-origins.md](principals-and-origins.md)). The `as`
field on a `call` names which player the tick acts for.

**`@origin` tells the auth rule where the call came from.** For a live tick it is
platform-set and unforgeable — `@origin.kind == 'live'`, with `@origin.module` /
`@origin.room` / `@origin.tick` identifying the source. So a function gates live
callers by combining the whitelist with an `@origin` check in its `auth` rule:

```json
{
  "session": {
    "live": {
      "module": "live/arena.ts",
      "calls": ["npcBrain", "settleRound"]
    }
  },
  "functions": {
    "npcBrain": {
      "auth": "@origin.kind == 'live' && @origin.module == 'arena'",
      "entry": "functions/npcBrain.ts"
    }
  }
}
```

`@origin.kind` is always set; gate on `@origin.module` *and* `@origin.kind == 'live'`
(`module` is null for a non-live `kind:'user'` call). `@origin.*` is offchain-only —
forbidden in `onchain:true` rules, like `@user.id`. Inside the function body the
same data is available as `ctx.origin` (`{ kind, path, module, room, tick }` or
null).

## Gas sponsorship functions

An app on a Solana network decides who pays the network fee and rent of each
user write through its **gas sponsorship setting** (owner-only,
`PUT /app/<appId>/gas-sponsorship` on the platform API with the CLI session's
bearer; the body is exactly `{ mode, function?, receipt?, allowUnauthenticated? }`):

| `mode` | Who pays |
|---|---|
| `never` | the signer, from their own wallet (the default) |
| `always` | Bounded's sponsor, charged to the app's credits at cost plus our markup (authenticated-only) |
| `function` | the app decides per write: the platform asks the function named in `function`; optional `allowUnauthenticated: true` admits sign-in-free / ephemeral-signer writes (such as 0-rent `isPassthrough: true` Privacy Rings writes) under per-app and per-IP hold caps |

In `function` mode the platform invokes that function **after the write's trial
simulation and before transaction bytes are released**, with `@origin.kind == 'sponsorship'`,
`@origin.path` set to the written path, and these `args`:

```ts
{
  writes: [{ path: string, op: 'set' | 'delete' }],   // the whole batch
  signer: string,                                      // the signing wallet
  authenticated: boolean,                              // false when admitted via allowUnauthenticated: true
  quote: { feeLamportsMax, rentLamportsMax, microUsdMax, solPriceMicroUsd },
  recent: {                                            // this app's own sponsorship journal
    signer: { day: number, outstanding: number },      // this signer: held or settled in 24h, held now
    prefix: { key: string, day: number, signerDay: number } // the write's first two path segments
  }
}
```

`recent` counts a sponsored write from the moment it is prepared, so it bounds sponsorship where the app's own data cannot: a write that fails onchain leaves no record, and prepares requested in parallel land none before the first is asked about.

Answer exactly `{ sponsor: true, attribution: '<id>' }` to sponsor it, or `{ sponsor: false }` to let the signer pay.
A thrown error, timeout, missing or malformed answer, or invalid attribution instead refuses the write with `503 sponsorship_unavailable`; retry after the sponsorship function is available.
`attribution` is a free string the app chooses (for example a tenant or
sub-app id) and comes back on the receipt; the charge itself always lands on
this app's credits.
Give both functions `"auth": "false"`: the setting that names them is their
authorization (the lane runs them as the system principal and never consults
the rule, like a `queueCallable` job), so no caller can invoke them. Inside,
`ctx.user` is null and `ctx.origin` is `{ kind: 'sponsorship', path }`.
The decision costs no function run credits.

When `receipt` names a second function, every settled sponsored write is
delivered to it once (same origin kind and path) with:

```ts
{ signature, attribution, path, signer, feeLamports, rentLamports, microUsd, solPriceMicroUsd, at }
```

`microUsd` is what the app's credits were charged. Treat the delivery as a
best-effort notification: it happens once and is not retried, so if your
function fails or times out, that receipt never reaches it. The charge itself
does not depend on the receipt; it is settled on your credits ledger either way,
and that ledger is the record. Do not build money-moving bookkeeping on the
receipt alone. (An app-facing way to list and acknowledge receipts, so a
function can reconcile what it missed, is a planned follow-up; it is not
available yet.) Keep whatever handling you do idempotent on `signature`.

Both functions run while this app's backend waits on them, for the write's prepare or the receipt's delivery.
Reading or writing this app's own data inside them (`ctx.bounded`) calls back into that waiting backend, and when sponsored writes overlap the call can be refused: a decision that fails on it refuses the write with `503 sponsorship_unavailable`, and a receipt that fails on it is not delivered again.
So decide from `args` and [`ctx.constants`](constants-and-defs.md), and queue any bookkeeping as a job ([`ctx.enqueue`](functions-ctx-enqueue.md)): the queue admits a job before the call returns and one it refuses fails the call, so queue from the decision only what it needs.

A write the sponsor could not fund is refused before transaction bytes are released to the client: `402 sponsorship_refused` when its credit reservation is refused, or `503 sponsorship_unavailable` when sponsorship is unavailable or its function cannot provide a valid decision.
No transaction is returned for the client to sign or submit on those refusals.
Only the function's explicit `{ sponsor: false }` decision selects a transaction funded by the signing wallet.

The function's `auth` rule uses the same policy expression language as data
rules and is **enforced before the function body runs**; `@origin` is a
first-class special variable in it. An auth expression is not a guarantee of
product intent.

To ship a **funded** AI NPC, set `session.live.runAs` to a service wallet the owner
funds with credits — then `ctx.ai` in the called function Just Works (capped at
the app account). Per-function `actAs` is the per-call override and wins for that
one function. The anonymous system principal still **cannot** bill AI (`ctx.ai.run`
→ `402`, no account). Precedence: function `actAs` > session `runAs` > anonymous
system. See [service-keys.md](service-keys.md) and [ai-npcs.md](ai-npcs.md) for the
NPC recipe, and [principals-and-origins.md](principals-and-origins.md) for the full
principal matrix.

## Secrets

Declare secret **names** in the policy `functions.<name>.secrets` or with a bare,
repeatable `bounded functions deploy --secret NAME`; supply their
**values** with `bounded secret put NAME --value-stdin --app-id <id>` (the per-app secret
store — set once, read by every function/agent in the app). The function reads
them as `ctx.env.K` **or** `await ctx.secrets.get("K")`. Only declared names are
exposed — an undeclared key never reaches the function. Secret values are never written into
the policy and never returned by `functions list` / `secret list`.

Standalone function redeploy preserves omitted secret grants, while an explicit
bare `--secret NAME` updates the declared names. A legacy `--secret NAME=VALUE` deploy-time
override exists and takes precedence over the app-store value for that one
function version. Prefer bare `--secret NAME` plus `secret put --value-stdin` so
values do not appear in argv, process listings, or shell history.

Secret **values** are stored by Bounded and are never written into policy files.
At invocation, the function receives only the names it declared. Use
`ctx.env.STRIPE_KEY` or `ctx.secrets.get("STRIPE_KEY")`; never pass secret values
through client requests.

## Limits

- **Runtime:** hosted JavaScript/TypeScript backend code. Good for API calls,
  transforms, and SDK writes.
- **Timeout:** `1`–`300` s wall-clock per invocation (`timeout`, default `30`).
  **This 300s wall is Functions-only.** For long-running work, use backend
  runtime and split work into scheduled, resumable steps.
- **Not for:** multi-minute jobs or native-binding npm. For **long-running /
  batch / background** work, use a **backend-runtime project** and decompose it
  into scheduled, resumable steps —
  [backend-runtime.md](backend-runtime.md);
  for native-binding npm, use your own server as a `@bounded-sh/server` client.
- **Memory / subrequests:** bounded by the hosted function runtime.

## What's enforced vs not

The policy boundary (recap of "Why functions are still safe", above):
**enforced** — collection authorization rules on every `ctx.bounded` write, your
declared invariants on every write, and the function's invocation `auth` gate
before code runs; **not governed** — the function's own logic (the fetch, the
transform) or whether an authorization rule matches unstated product intent.
Keep anything that must be a state guarantee in a declared invariant, not in
function code.

Use a policy rule for authorization and a supported declared invariant for a
state guarantee. Treat function code as useful imperative logic, not as a policy
boundary.

## Related

- [functions-when-to-use.md](functions-when-to-use.md) — **when to use a function (and when NOT)** — read first
- [principals-and-origins.md](principals-and-origins.md) — **who `@user` is** across user / system / live-call invocation (the canonical principal explainer)
- [ai-npcs.md](ai-npcs.md) — a live tick `call`s a function = an NPC; the `actAs`-funded LLM pattern
- [backend-runtime.md](backend-runtime.md) — long-running / batch work
- [public-functions.md](public-functions.md) - HTTP routes without a Bounded session: `public`, `methods`, `cors`, public JWKS, machine callers
- [live-runtime.md](live-runtime.md) — the deterministic tick and the `call` primitive that reaches functions
- [../guides/capabilities-and-limits.md](../../bounded/guides/capabilities-and-limits.md) — where functions fit (now supported)
- [hooks-scheduled-webhooks.md](hooks-scheduled-webhooks.md) — in-boundary hooks vs notify-out webhooks
- [invariants.md](invariants.md) — the postconditions a function's writes still answer to
- [policy-reference.md](policy-reference.md) — the rule expression language used by `auth`
- [identity-and-logs.md](identity-and-logs.md) — `logsAuth` (who views logs) + the `__managers__` identity sets
- [service-keys.md](service-keys.md) — `actAs`: a function transacting as its own backend identity
- [sdk-reference.md](../../bounded-frontend/docs/sdk-reference.md) — invoking a function from TypeScript today
