# Billing & Usage

Shared account credits, limits, usage warnings, and payment recovery.

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [Public Model](#public-model) | - | L26-L39 |
| [Transparent Fees](#transparent-fees) | - | L41-L53 |
| [Checking Status](#checking-status) | - | L55-L80 |
| [Function runs are funded before they start](#function-runs-are-funded-before-they-start) | - | L82-L89 |
| [Sponsored on-chain writes](#sponsored-on-chain-writes) | - | L91-L98 |
| [Credit alerts](#credit-alerts) | - | L100-L117 |
| [Usage Alerts](#usage-alerts) | - | L119-L140 |
| [Preview Budgets](#preview-budgets) | - | L142-L148 |
| [Project Creation Limits](#project-creation-limits) | - | L150-L191 |
| [Handling Limit Errors](#handling-limit-errors) | - | L193-L225 |
| [App Payments](#app-payments) | - | L227-L239 |
| [Related](#related) | - | L241-L247 |
<!-- toc:end -->

## Public Model

Bounded has no plans: use is paid from one shared credit balance for each payer, at $0.05 a credit.
Ordinary apps billed to an account share that account's credits for AI builds, runtime AI, infrastructure, and managed services.
An independently funded project uses its own payer balance.
Optional app spending caps are a separate restriction; buying credits does not raise them.

An account gets 5 free credits once in its life, the first time its empty balance is about to stop something, within a monthly budget shared by all accounts.
They pay for hosting and managed services, never AI or an x402 payment, and do not expire.
Purchased credits do not expire; card processing fees reduce the amount added.
The checkout sells only credits (`kind: "credits_topup"`), 20 to 10,000 at a time.

A positive balance does not override a quantity, concurrency, or spending limit.
Usage collection and enforcement differ by capability; do not promise that every credit debit is synchronous or that every runtime operation immediately stops when a balance is exhausted.

## Transparent Fees

Use these exact public rules:

- Bounded-managed third-party service proxies are itemized at provider cost plus
  our markup, which varies by service. When the managed platform distinguishes
  standard and pro tool calls, Bounded uses the applicable upstream tier first,
  then applies the markup.
- Users can opt out of Bounded-managed third-party proxies by integrating the
  provider directly with their own API keys. In that path, they pay the provider
  directly and Bounded's proxy markup does not apply.

Do not speculate beyond published pricing or present unpublished cost details.

## Checking Status

Use the public surfaces:

```bash
bounded billing status
bounded billing topup --credits 100          # buy account credits; review checkout terms
bounded billing portal
```

The top-up waits for the payment to be applied and says whether it landed; a completed Stripe checkout is not yet added credit.

`bounded billing status` shows the authoritative account credit pool when available.
In JSON, use `.credits.pool.available` for available account credits and `.credits.pool.reserved` for held credits.
A healthy new account can have zero credits even before a ledger row exists.
“Billing temporarily unavailable.” means the balance could not be read; it does not mean zero credit or that the user is signed out.
Retry the status read later, and do not initiate another payment to recover one that has already been paid.
Checkout refuses a known ledger outage, but a failure after the payment page opens can still delay settlement.
Use the original checkout's settlement check and wait for applied credit before retrying paid work.

`bounded billing status` reports the account's daily project-create limit.
In JSON, read `.limits.maxProjectCreatesPerDay`; `-1` means no daily limit.
A platform-issued limit grant is reflected in that effective value, but
the raw operator override record and operator metadata are never returned.

The hosted dashboard's Billing tab shows, per app, the metered usage at posted prices and what it actually charged the pool, the app's closed months, and the account's spend grouped by app.

## Function runs are funded before they start

Every Bounded Function run (public HTTP, `/invoke`, scheduled, queued, webhook, browser, live) checks that its payer has credits before any code loads; nothing is held, and what the run used is charged afterwards like all other app usage.
A payer with no available credits gets no run: the caller receives `402 insufficient_funds` with a `retry` block, nothing executes, nothing is charged, and runs start again after credits arrive with no reset or redeploy.
When billing itself cannot answer, the caller receives `503` with `services_billing_unavailable`, `app_billing_unavailable` or `admission_protocol_unavailable`; that is an outage, not a balance, and the run is safe to retry.
Per-app usage caps refuse with `429 usage_cap_exceeded`.
A refused run is not a failed run: it is reported separately in analytics (`function_refused`) and never appears in `bounded functions logs` as an execution.
The exact caller-facing codes are listed in [public functions](../../bounded-backend/docs/public-functions.md#refusals---nothing-ran-nothing-was-charged).

## Sponsored on-chain writes

An app on a Solana network can have Bounded's sponsor pay the network fee and rent of its users' writes.
The app's credits are charged the sponsor's actual on-chain debit at cost plus our markup, held at the quote before the sponsor signs and settled when the transaction lands; a transaction that never lands is released.
The setting is per app, for its owner or an admin collaborator: `PUT /app/<appId>/gas-sponsorship` with `{ "mode": "never" | "always" | "function", "function"?: "<name>", "receipt"?: "<name>" }`.
In `function` mode the app's own function decides per write, and an optional receipt function receives every settled write; both contracts are in [functions.md](../../bounded-backend/docs/functions.md#gas-sponsorship-functions).
Writes the sponsor cannot fund are refused with `402 sponsorship_refused` (nothing is signed, nothing is charged) or `503 sponsorship_unavailable` (retry).
The hosted dashboard's Billing tab lists each settled sponsored write with its signature, fee and rent.

## Credit alerts

An app with its own agent has its own credit pool, and emails its owner and co-creators from its own mailbox:

- once when the pool holds less than three days of the app's spending, with no reminder, and not while its agent on Automatic refills it;
- once when its agent stops for lack of credits.

When usage data is available, explain it in user terms:

- request operations,
- datastore reads/writes,
- file reads/writes,
- storage,
- resident compute,
- AI and managed-service usage,
- infrastructure usage,
- shared account credits,
- app-level spend cap.

## Usage Alerts

When helping build, deploy, or debug a Bounded app, mention any non-empty `alerts[]` if usage data is available.

Re-check usage after meaningful load-producing work:

- bulk imports,
- large `setMany` writes,
- file uploads,
- live-room tests,
- function or AI loops, or
- any operation that returns a limit or usage error.

Treat alert levels as user-facing severity:

| Level | Meaning |
|---|---|
| `warn` | approaching a limit |
| `critical` | reduce volume or adjust the cap now |
| `exceeded` | blocked until usage drops or the cap changes |

Do not invent thresholds. Use the values returned in the usage snapshot.

## Preview Budgets

A preview app (a disposable testbed copy) is born with a budget that is also its spend caps, and it sends no usage-alert mail.
When it is spent, its backend refuses writes, functions and new connections with `429 preview_budget_exhausted`, and `bounded cap set` on it answers `409 preview_budget_immutable`.
Both carry the only way forward: the parent's owner, or the co-creator who made the preview, adds 1 to 20 credits with `bounded preview topup <credits> --preview <preview-app-id> --app-id <parent-app-id>`.
Those credits come from the app's own ledger (for an OpenApps app, the one that pays its agent), so stop and ask the owner before running it on their behalf; the server also refuses a top-up that would leave that ledger below one day of the agent's limit, or push one preview past 100 credits of top-ups.
A `409 preview_payer_changed` means the app changed hands and the preview still bills its previous owner: it cannot be topped up, so make a new preview instead.

## Project Creation Limits

Project creation is account-scoped and rate-limited, not capped in total.
An account can hold any number of projects but can create at most 20 per rolling 24 hours.
Only user-owned project creations count: managed OpenApps child apps and
preview apps are exempt, and bringing an existing app into OpenApps is not a
creation.
Deleting apps never frees the window; a creation counts from its birth time
until it leaves the 24-hour window.

When project creation returns `429 project_daily_limit_exceeded` (every
creation lane, including `bounded create`, `bounded deploy --create`, and
`ctx.apps.create`, refuses with this same code):

1. Do not retry the create operation before the window reopens.
2. Read the response: `limit` is the account's creations per window, `usage`
   is how many it created inside the current window, `windowMs` is the window
   length, and `resetsAtMs` is the millisecond timestamp at which the oldest
   counted creation leaves the window and one more create fits.
   The same fields are mirrored under `details`.
   The `Retry-After` header carries the same wait in seconds.
   A `resetsAtMs` of `null` (and no `Retry-After`) means nothing counted will
   free capacity: the account's limit is `0`, so waiting will not help and only
   an operator change can.
3. Tell the user when the next create fits, using `resetsAtMs`.
   The server's `message` already says this in plain words.
4. If the user does not want to wait, run `bounded apps list --json` to
   inspect every app the active account owns or collaborates on.
   Its safe fields are `appId`, `name`, `environment`, `protocol`, and
   `sitePrivate`.
   Before reusing an app, run `bounded access --app-id <id> --json` and
   confirm both ownership or deploy rights and protocol compatibility.
   Reuse only the exact app the user approves, and run `bounded deploy`
   without `--create`.
5. Never delete or repurpose a project to work around the limit: deleting
   does not free the window, and a repurposed app is a lost app.
6. If the response says the key is unlinked, recommend `bounded link --email
   <their email>` first so the CLI key and web account share one account
   window.

A function that creates user-owned apps can ask `ctx.apps.canCreate({
ownership: "invoking-user" })` before provisioning anything.

## Handling Limit Errors

When an operation returns `402` or a usage error with `dimension`, `usage`,
`limit`, or `projectedUsage`:

1. Do not retry blindly.
2. Name the exact exhausted axis.
3. Explain whether the user should reduce volume, delete/export
   data, add credits, or adjust the app cap.
4. If a batch write failed, suggest splitting only when the smaller batch would
   fit the remaining quota.

Common axes:

| Axis | What to tell the user |
|---|---|
| request operations | reduce request volume or batch safely |
| datastore writes | reduce writes, or split only if the smaller batch fits |
| datastore reads | reduce scans/queries, or add filters/pagination |
| file writes/reads | reduce file traffic, or delete/export old data |
| storage | delete/export data; reads may still work while new writes are blocked |
| resident compute | reduce live/runtime duration |
| account credits | add credits or reduce usage |
| AI-eligible credits | the free credits exclude AI; purchased credits can fund it |
| app spending cap | reduce usage or adjust the app cap; purchasing credits alone does not raise it |

A `429` is separate from funded usage. It can mean a short operational
burst/shared-capacity guard, an app-authored daily, monthly, or participant
policy window, or the account's daily project-create limit
(`project_daily_limit_exceeded`; see
[Project Creation Limits](#project-creation-limits)). Preserve the idempotency
key and saved input, name the exact server reason, honor `resetsAtMs` and
`Retry-After`, and retry after that delay.

## App Payments

If an app built on Bounded needs to charge its own end-users, it can take card
payments or monthly and yearly card subscriptions through Bounded (paid to the
owner's own Stripe account, with a 1% platform fee), accept direct USDC, or use the app's own payment provider
integrated through functions and secrets.
Card payments are in early access: Bounded switches them on for each app, and a
function uses them through `service:card`; see [card-payments.md](../../bounded-backend/docs/card-payments.md).

When using your own provider, verify payment server-side, write an idempotent
claim record, and grant goods or credits through the app's policy-protected data
model. Never trust a client-submitted purchase record without re-verifying it
against the provider.

## Related

- [card-payments.md](../../bounded-backend/docs/card-payments.md) - card payments through Bounded
- [accept-crypto.md](../../bounded-onchain/docs/accept-crypto.md) - direct USDC settlement
- [functions.md](../../bounded-backend/docs/functions.md) - provider calls from backend code
- [secrets.md](../../bounded-backend/docs/secrets.md) - using your own provider API keys
- [cli-reference.md](../../bounded-deploy/docs/cli-reference.md) - billing commands
