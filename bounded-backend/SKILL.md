---
name: bounded-backend
description: >-
  Author a Bounded backend: policy.json rules and invariants
  (rollingSum/windowSum/flowBound/conserve/tenantTag/tenantEdge/bound), functions (ctx.user/ctx.bounded/ctx.ai/
  ctx.services/ctx.secrets), the actor and identity model (@user, runAs/actAs,
  @origin, service keys, reserved identity sets), data and queries, realtime/live
  rooms, and policy tests. Use
  when writing or changing server-side Bounded logic, policies, or the rules that
  govern who can do what. Part of the Bounded skill family; see the bounded skill
  to route across frontend, deploy, onchain, and teams.
---

# Bounded backend

Server side of a Bounded app: `policy.json` rules and runtime-enforced invariants, trusted functions, data/queries/realtime, and the actor model (`@user`, `runAs`/`actAs`, `@origin`).
`bounded deploy` validates, compiles, and pushes; verify behavior with `bounded tests run` and deploy (do not generalize coverage beyond documented surfaces).
For CLI/deploy see **bounded-deploy**; for client SDK/auth UI see **bounded-frontend**; to route across the family see **bounded**.

Large docs start with a line-numbered `## Contents` table: read lines 1-45 first, then read only the exact line range you need.

## Reference Router

Building one of the five most common app shapes? Take the [quick path](docs/quick-path.md) instead of scanning below. Otherwise read only the matching row.

### Policy Authoring & Invariants

| Task or term | Read |
|---|---|
| One-screen syntax & policy design checklist: field types, tiers, variables, operators, top-level blocks, `isPassthrough`, where logic goes | [policy cheat sheet](docs/policy-cheat-sheet.md) |
| Generate or repair a policy from an app description | [policy generation](docs/policy-generation-guide.md) |
| Complete policy examples by intent (marketplace, escrow, vaults, staking, tokens) | [examples index](docs/examples.md) |
| Worked multi-collection policies (team SaaS, marketplace, realtime game) | [examples](docs/policy-examples.md) |
| Rule recipes: owner-only, admin-or-owner, membership, time windows, validation, immutable fields, atomic batches | [access patterns](docs/access-patterns.md) |
| Rules, fields, expressions, `@user`, `@data`, `@newData`, `@time`, `get()`, `getAfter()`, ownership | [policy reference](docs/policy-reference.md) |
| Caps, balances, supply, tenant isolation, bounds; `rollingSum`, `windowSum`, `flowBound`, `conserve`, `tenantTag`, `tenantEdge`, `bound` | [invariants](docs/invariants.md) |
| Constants, reusable rules, `@const`, `@def` | [constants and defs](docs/constants-and-defs.md) |
| Trending feeds, leaderboards, ranked `windowSum` reads | [trending feeds](docs/trending-feeds.md) |
| Browser CSP / restrict what app pages may reach | [browser boundary](docs/browser-boundary.md) |
| Verified X account in rules, `get(/__connections__/@user.id).xHandle`, testing linked-X rules | [connected accounts](../bounded-frontend/docs/connected-accounts.md) |

### Functions, AI, Services & Payments

| Task or term | Read |
|---|---|
| Choose rule vs invariant vs hook vs function | [when to use functions](docs/functions-when-to-use.md) |
| Functions: declare, `auth`, `entry`, `secrets`, `actAs`, `ctx.user`, `ctx.bounded`, `ctx.env`, `ctx.secrets`, gas sponsorship, invoke, deploy | [functions](docs/functions.md) |
| Public functions: unauthenticated HTTP at `<slug>-api.bounded.page` or app domain (`"site": true`), `public`, `methods`, `cors`, JWKS, webhooks | [public functions](docs/public-functions.md) |
| `ctx.ai.run`, `evaluate`, `generateImage`, `generateSpeech`, `generateVideo`, `getJob`, AI without API keys | [ctx.ai](docs/functions-ctx-ai.md) |
| `ctx.ai.transcribe`, short audio transcription on staging | [Transcription](docs/functions-ctx-ai.md#speech-to-text-with-ctxaitranscribe) |
| `ctx.services`, managed third-party APIs, `bounded services` | [ctx.services](docs/functions-ctx-services.md) |
| Card payments, `service:card`, `CARD_CHECKOUT`, `CARD_MANAGE`, Stripe Connect, subscriptions, refunds, disputes | [card payments](docs/card-payments.md) |
| `ctx.browser`, headless browser from a function, `@const.AGENT` | [ctx.browser](docs/functions-ctx-browser.md) |
| `ctx.enqueue`, background jobs, queues, replay identity | [ctx.enqueue](docs/functions-ctx-enqueue.md) |
| `ctx.build`, governed app/image/video builds, `mediaSlots` | [ctx.build](docs/functions-ctx-build.md) |
| Start simple and graduate to functions | [function graduation](docs/functions-graduation.md) |
| User-owned provider API keys | [secrets](docs/secrets.md) |
| Schedules, `dueRows`, hooks, webhooks, `verifyWebhook` | [scheduled hooks and webhooks](docs/hooks-scheduled-webhooks.md) |
| Recurring fleet sweeps without full scans | [scheduled sweeps](docs/scheduled-sweeps.md) |
| Anti-cheat proof limits | [hooks and anti-cheat](docs/hooks-and-anti-cheat.md) |
| Long-running backend runtime or managed services | [backend runtime](docs/backend-runtime.md) |
| Agent-facing or backend-only app | [building for agents](docs/building-for-agents.md) · [building a backend](docs/building-a-backend.md) |

### Data Plane, Queries, Realtime & Games

| Task or term | Read |
|---|---|
| Atomic writes, subset attacks, `requiresInBatch`, `incomplete_batch` | [data plane](docs/data-plane.md) |
| Keeping deleted records readable, `keepRecordOnDelete`, `_deletedAt`, `delete` rent reclaim, `isPassthrough` | [data plane](docs/data-plane.md#keep-deleted-records-with-keeprecordondelete) · [passthrough & rent](../bounded-onchain/docs/onchain.md#passthrough-collections-ispassthrough-true-vs-stored-docs-and-rent) |
| Queries, pagination, `queryAggregate`, `count`, filters, missing vs `null`, `$exists`, sort, cursor | [queries](docs/queries.md) |
| Files, `setFile`, storage, full-text search | [files and search](docs/files-and-search.md) |
| Realtime rooms; `session.tick`, `settleTo`, `settleFrom`, fog-of-war views | [realtime and games](docs/realtime-and-games.md) |
| Native live modules; `session.live`, `tick`, `views`, `@effect`, `live.intent` | [live runtime](docs/live-runtime.md) |
| Input cadence, interpolation, prediction | [realtime netcode](docs/realtime-netcode.md) |
| AI NPCs / AI players | [AI NPCs](docs/ai-npcs.md) |

### Auth, Principals, Roles & Testing

| Task or term | Read |
|---|---|
| Owners, collaborators, scoped admins | [admin and ownership](docs/admin-and-ownership.md) |
| Top-level `roles`, `members`, `read:"*"`, read/write scopes | [roles](docs/roles.md) |
| `access`, custom/external roles, `__owners__`, `__admins__`, `__developers__`, `__viewers__` | [access control](docs/access-control.md) · [identity and logs](docs/identity-and-logs.md) |
| Service keys, payout bots, backend identities, `runAs`, `actAs`, `@origin`, `ctx.origin` | [service keys](docs/service-keys.md) · [principals and origins](docs/principals-and-origins.md) |
| Concrete allow/deny tests; `policy-tests/*.json`, `bounded tests run/push/list/pull` | [policy tests](docs/policy-tests.md) |
| End-to-end tests for authenticated apps | [testing authed apps](docs/testing-authed-apps.md) |
| Completion review | [quality checklist](docs/quality-checklist.md) |

## Error Router

| Error/status | Meaning |
|---|---|
| `403` | Write or function invoke failed a rule. Check auth, ownership, roles, or function `auth`. Denied reads return empty `200`, not `403`. |
| `500 rule_evaluation_failed` | Rule could not be evaluated - nothing read/written; not a denial or retryable conflict. Inspect `bounded decisions` (`decision: error`). |
| `409` + invariant name | Transaction would violate an invariant. Fix state or policy. |
| `403 incomplete_batch` | Missing companion paths declared in `requiresInBatch`. Submit the complete `setMany`. |
| Deploy validation error | Policy rejected before changes; fix syntax, types, tier/invariant pairing, constants, or expressions as named. |

## Rules Of Thumb

- Use `@user.id` for ownership/membership; `@user.address` only for wallet/onchain semantics.
- Denied reads return empty `200`. `get()` inside policy-test `expect` skips read rules, so prove denied reads with a second real session; use `shouldFail` for writes/deletes.
- Use `conserve` for fixed totals, `rollingSum` for windowed caps, `flowBound` for cumulative outflow <= inflow, atomic `set-many` for multi-write correctness, and `requiresInBatch` to block partial-subset writes.
- Know the acting principal before writing a rule (`runAs`/`actAs` and `@origin` decide `@user`). Put provider API keys in Bounded secrets, never frontend code.
- For authenticated actions, use SDK `functions.invoke` + function `auth` + `ctx.user` (never pass session tokens in args or verify JWTs in a public HTTP function). Keep public data in a separate public function without user-state access.
- Test private flows as a non-owner (and guest if supported) across reload/resume; owner CLI calls mask read denials, which look like missing data, so investigate authorization before recreating state or weakening rules.
