# Policy Generation Guide

**What's in here / when to read this:** the method for turning a plain-English
app description into a correct `policy.json` that deploys clean and does what
the description asked. Read it before
writing any policy.

The product is the policy. A backend that "works" but lets an agent overspend, or
lets one tenant read another's data, is broken-but-compiling. A good policy makes
those failures *impossible by construction*.

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [The method (eight steps)](#the-method-eight-steps) | Step 1 - Collections & path keys, Step 2 - Field types, Step 3 - Auth rules, Step 4 - Identify the boundaries, Step 5 - Express boundaries as invariants, Step 6 - Choose tiers, Step 7 - Add the extras the description needs, Step 8 - Test, fix, deploy | L25-L326 |
| [Worked examples](#worked-examples) | - | L328-L332 |
| [Common mistakes](#common-mistakes) | - | L334-L348 |
| [Related](#related) | - | L350-L357 |
<!-- toc:end -->

## The method (eight steps)

Work in this order. Each step narrows the next.

1. **Collections & path keys** — what objects exist, and how ownership nests.
2. **Field types** — the shape of each document; mark `!` readonly and `?` optional.
3. **Auth rules** — who may read/create/update/delete each collection.
4. **Identify the boundaries** — the properties that must hold *forever, across
   every write*, or money/tenancy/quotas break. This is the step everyone skips.
5. **Express boundaries as invariants** - `conserve` / `rollingSum` / `windowSum` /
   `flowBound` / `tenantTag` / `tenantEdge` / `bound`.
6. **Choose tiers** — `durable` for anything an invariant protects; `ephemeral` /
   `checkpointed` only when justified.
7. **Add the extras the description needs** — hooks, scheduled jobs, webhooks,
   search, files. Nothing the description didn't ask for.
8. **Test → fix → deploy.**

---

### Step 1 — Collections & path keys

A collection is a **path template**: a top-level key in `policy.json`. Segments
alternate between a collection name and a `$variable` (the document id), so a path
always has an even number of segments.

```
orgs/$orgId                      # a collection of orgs
orgs/$orgId/members/$memberId    # members nested under an org
orgs/$orgId/docs/$docId          # docs nested under an org
```

Nesting encodes **ownership and scope**. A write to `orgs/o1/docs/d9` binds
`$orgId = "o1"` for every rule and invariant on that template — you get the
tenant for free in the path. Reach for nesting whenever a child belongs to a
parent (members of an org, orders of a buyer, messages in a room).

Map nouns in the description to collections. "Orgs have members and documents" →
three templates above. "Each buyer places orders" → `buyers/$buyerId/orders/$orderId`.

There are **no array or object fields**. Model a list as a sub-collection, not a
field: members are `orgs/$orgId/members/$memberId`, never a `members` array.

### Step 2 — Field types

`fields` maps names to types. Base types: `String`, `Int`, `UInt`, `Bool`,
`Address`, `Float`, `Bytes` (raw binary/proofs; runtime v13 onchain). Suffixes compose: `?` optional, `!` readonly-after-create,
`!?` both.

| Decision | Rule |
|---|---|
| Will an invariant sum this field over time? | Use `UInt` (rollingSum **requires** UInt). |
| Will an invariant conserve this total? | Use `Int` or `UInt`. |
| Is it a tenant tag the policy will bind? | Use `String` (tenantTag/tenantEdge require String). |
| A timestamp? | `UInt` Unix seconds. There is no Timestamp type. |
| Raw binary bytes or cryptographic proofs? | `Bytes` (runtime v13 onchain; [policy primitives](../../bounded-onchain/docs/policy-primitives.md#instruction-introspection-bytes-fields-and-relayer-funder)). |
| Set once and never changed (owner, author)? | Mark `!`; the runtime rejects any later write that changes it (onchain updates must omit `!` fields or Anchor rejects `FieldReadOnly`). |
| Genuinely optional? | Mark `?` - but then **null-guard it in rules** (see step 8). |
| An onchain collection? | No `Float` (use Int/UInt). |

Prefer `!` aggressively: the runtime enforces it on every update (a create sets
the field once; a later update that changes it is rejected, and an update that
omits it leaves it unchanged). An `update: "false"` rule forbids updates
entirely, which covers it too.

Done right, an `owner: "String!"` field (holding `@user.id`, the universal
identity) means no payload can ever reassign ownership. Use `Address` only for
fields that hold a real onchain wallet address.

### Step 3 — Auth rules

`rules` gates the four actions with boolean expressions. **An omitted action
defaults to deny.** Give every collection an explicit, deliberate rule for each of
`read`, `create`, `update`, `delete` — even if the answer is `"false"`.

> A literal `"false"` rule is the **intentional always-deny idiom** for
> append-only / immutable / server-authoritative collections, and `bounded
> deploy` **accepts** it.

The expression language (full reference in
[policy-reference.md](policy-reference.md)):

- `@user` — the authenticated caller, or `null` if unauthenticated. It has three
  fields: `@user.id` — the **universal stable identity**, always present for an
  authenticated user (for wallet logins it equals the wallet address; for
  email/social logins it is the account identity); `@user.address` — a **real
  onchain wallet address**, present for wallet logins and, by default, for
  supported email/social logins too (an eagerly provisioned embedded Turnkey
  wallet), but `null` for phone-only sessions, `auth.wallets: false` apps, and the
  legacy lazy `authMode: "bounded"` path; `@user.email` — the verified, lowercased email (email logins only;
  `null` for wallet). **Use `@user.id` for ownership / membership / identity /
  auth guards.** Use `@user.address` only for onchain / wallet semantics
  (and in `onchain: true` collections it is the *only* user field allowed —
  `@user.id`, `@user.email`, and `@user.isAnonymous` are forbidden there). Use `@user.email` for
  email-gating.
- `@data.field` — the existing document (not in `create`).
- `@newData.field` — the incoming document (not in `delete`).
- `@time.now` — server time, **Unix seconds** (NOT milliseconds — see the trap below).
- `$pathVariable` — any variable from the path.
- `get(/path).field` — read another document's pre-transaction state.

> **⏱ TIME UNITS — seconds (policy) vs milliseconds (client). A silent timestamp
> bug.** The policy layer is **Unix SECONDS**: `@time.now`, `rollingSum`
> `windowSeconds`, `scheduledAt`, and any timestamp *field you compare against
> `@time.now`* must be seconds. But the SDK/client side is **MILLISECONDS**: JS
> `Date.now()`, and the auto-stamped system fields `_createdAt` / `_updatedAt`, are
> ms. **Never compare across units** — a seconds value vs `Date.now()` is 1000×
> off, so a freshness/TTL check sees every row as ancient (or far-future) and
> silently drops it (looks like "the data isn't arriving" when it is).
>
> **Use the SDK helpers instead of hand-rolling — they keep you in seconds:**
> - **Writing a timestamp a policy reads → `serverTimestamp()`** (from
>   `@bounded-sh/client`/`server`): the *server* stamps it in seconds, so it matches
>   `@time.now` **and can't be forged by the client** — the right choice for TTLs,
>   rate windows, anti-cheat. `set("posts/p1", { createdAt: serverTimestamp() })`.
>   This is a MUST when a rule compares the field to `@time.now`, not a nicety:
>   the rule clock can trail wall time by ~1s, so a client-stamped "now" from an
>   ACCURATE clock reads as the future and `field <= @time.now` DENIES it —
>   intermittent first-write declines that retries then mask.
> - **Comparing in client/render code → `now()`** (seconds), not `Date.now()` (ms);
>   and **`toSeconds(x)`** to convert any ms value (`Date.now()`, or a doc's
>   `_createdAt`/`_updatedAt`) first. **`toMillis(s)`** goes back to ms for
>   `new Date(...)`. e.g. `if (now() - toSeconds(doc._updatedAt) > 15) …`.
>
> Pick ONE unit per field (seconds, to match the policy) and convert only at the
> JS edge. To use a ms system field inside a *rule* against `@time.now`, divide by
> 1000.
- `getAfter(/path).field` — read staged (in-batch) state.
- Operators: `&&` `||` `==` `!=` `<` `<=` `>` `>=` `+` `-` `*` `//` `**`.
  **`//` is integer division; plain `/` is reserved for paths and is rejected.**
- **No ternary.** Branch with `(cond && A) || (!cond && B)`.

Top-level `constants` are read as **`@const.X`** (never plural `@constants.X`, which the validator rejects), reusable rule predicates live in top-level `defs` (`@def.x`; [constants-and-defs.md](constants-and-defs.md)), and built-in role membership is declared with top-level `roles` (scoped data-plane grants; [roles.md](roles.md)) and `access` (control-plane roles; [access-control.md](access-control.md)). You can also gate per-collection rules on a `get()`-read member/admin document when roles are data-driven.

The single most important rule pattern — **always lead a write rule with an auth
guard**:

```json
"create": "@user.id != null && @newData.owner == @user.id"
```

Without the `@user.id != null &&`, an unauthenticated caller writing
`owner: null` satisfies `null == null` and the rule passes. Write the guard up
front. (Ownership keys off
`@user.id`, the universal identity — not `@user.address`, which is `null` for
email-only logins. Reserve `@user.address` for onchain/wallet semantics.)

Cross-collection authorization uses `get()`:

```json
"update": "@user.id != null && get(/orgs/$orgId/members/@user.id).role == \"admin\""
```

#### Who is the admin? (do this while writing rules)

There is **no implicit creator god-mode** — Bounded has no service-role bypass,
and invariants bind the owner too. So ask explicitly: **who is the owner/admin,
and what admin actions does this app genuinely need?** (moderation, config,
refunds). Declare an `admins/$userId` collection and gate each privileged action
on membership — never a bypass:

```json
"update": "@user.id != null && get(/admins/@user.id) != null"
```

Only an admin can mint an admin (no self-promotion); seed the creator's `@user.id`
at bootstrap; default end-users to least privilege; admins stay bound by every
invariant. This bare-existence gate is fine when the registry declares **no**
`active` field - revoke a compromised admin by deleting their row. If you instead
want a reversible off-switch, declare an `active` field and gate on
`get(/admins/@user.id).active == true` (never declare `active` and then gate on
bare existence - that makes the switch inert; finding #392). Full model, the
validated `admins` collection, and the active off-switch pattern:
[admin-and-ownership.md](admin-and-ownership.md).

Distinguish two questions. The above is the **data plane** ("who may moderate the
data"). The separate **control plane** — who may deploy policy/UI, manage billing,
share access, run cloud edits, or act as a **platform super-admin** across tenants —
is the `access` block + `bounded share --role`. If the app has collaborators, external
contributors, or is a multi-tenant platform, read
[access-control.md](access-control.md) and add an `access` block; for a plain B2C app
the creator is `owner` and you need none of it.

### Step 4 — Identify the boundaries

Stop and ask: **what must be true no matter what any caller, agent, hook, or bug
does?** These are the properties a rule alone cannot guarantee, because a rule
only sees one write in isolation. Look for:

- **Money / value that must not be created or destroyed** → conservation. ("A
  transfer moves balance; the total never changes.")
- **Quotas / rate limits / budgets over time** → rolling caps. ("This agent
  spends at most 100/hour." "A player sends at most 20 inputs/second.")
- **Tenant / ownership isolation** → tenant tags and edges. ("A document always
  belongs to its org." "An order's items never reference another seller.")

If the description involves spending, balances, multi-tenant data, or per-actor
limits, there is a boundary hiding in it. Name each one as a sentence
("each buyer spends at most $5000/day"); step 5 turns the sentence into an
invariant.

For per-actor or per-tenant caps, make the actor/tenant a **path variable** before
you write the invariant. A per-agent spend cap should look like
`agents/$agentId/spend/$spendId` with `"scopeVariable": "$agentId"` and
`update`/`delete` set to `"false"`. Do not partition on the event id
(`$spendId`) — that gives each event its own cap and caps the wrong thing.

If you skip this step, the policy still compiles — it just doesn't protect
anything. This is the #1 way a generated policy is *wrong but green*.

### Step 5 — Express boundaries as invariants

Each boundary maps to one invariant type. Full detail and every key in
[invariants.md](invariants.md); the mapping:

| Boundary sentence | Invariant |
|---|---|
| "The total of X never changes" | `conserve` on a UInt/Int field |
| "At most N of X per window (per actor)" | `rollingSum` (+ `scopeVariable` for per-actor) |
| "Ranked/windowed sum over time (feeds, leaderboards)" | `windowSum` |
| "Cumulative outflow never exceeds cumulative inflow" | `flowBound` |
| "This numeric field stays within min/max bounds" | `bound` |
| "This document always belongs to its $tenant" | `tenantTag` |
| "This reference stays inside the same tenant" | `tenantEdge` |

Onchain invariants require explicit `"onchain": "onchainSupported"` ([invariants.md](invariants.md#onchain-coverage)). Give every invariant a `name` - it is the `409` error code at runtime.

```json
"invariants": [
  { "type": "rollingSum", "name": "daily_spend_cap",
    "field": "amountUsd", "windowSeconds": 86400, "limit": 5000,
    "scopeVariable": "$buyerId" }
]
```

### Step 6 — Choose tiers

| Tier | Semantics | Use for |
|---|---|---|
| `durable` | Committed before the caller sees success. **Required** for `rollingSum` and materialized/sharded `conserve`. | money, ledgers, quotas — anything an invariant protects |
| `checkpointed` | Interval-batched to storage; bounded loss window on hard failure. | high-write app state, presence, counters |
| `ephemeral` | In-memory only; gone on restart; fastest. | game ticks, cursors, transient room state |

Default to `durable`. Declaring `rollingSum` or non-direct `conserve` on a
non-durable collection is a **deploy error**, not a silent downgrade — so even a
realtime game's per-player rate-cap collection must be `durable`.

### Step 7 — Add the extras the description needs

Only what the description asks for. **Use the least-powerful tool that works** —
prefer declarative, enforced policy surfaces over imperative code:

- access control + enforced constraints → **enforced rules + declared
  invariants** (steps 3–5);
- a simple in-boundary side-effect that reacts to a write → a **hook**;
- logic that must **leave the boundary** (call an external API, use a secret) →
  a **function** — imperative logic outside the policy; reach for it last.

Decide with [functions-when-to-use.md](functions-when-to-use.md). Then add:

- **Onchain vs offchain & rent (`onchain`, `isPassthrough`, `keepRecordOnDelete`)** -> keep UI/drafts/notes/offchain-plugin queries `onchain: false` and put value/custody/proof-gated writes `onchain: true` ([onchain.md](../../bounded-onchain/docs/onchain.md)). On `onchain: true` collections, set `"isPassthrough": true` on action/event rows nothing on chain reads again (0 rent, mirrored offchain, create-only, no later `get()`); for stored onchain docs, remember rent returns to `funder` ONLY on `delete` (`delete: "false"` locks rent forever; set `"keepRecordOnDelete": true` to reclaim rent while keeping deleted rows readable offchain with `_deletedAt`; [passthrough & rent](../../bounded-onchain/docs/onchain.md#passthrough-collections-ispassthrough-true-vs-stored-docs-and-rent)).
- **Atomic companion writes (`requiresInBatch`)** -> when a write must land with companion documents in one `setMany` (e.g. a listing sale + wallet debit/credit), declare `requiresInBatch` so hostile partial-subset writes fail with `403 incomplete_batch` ([data-plane.md](data-plane.md#require-companion-writes-with-requiresinbatch)).
- **Side effects on write** -> `hooks.offchain.{create,update,delete}` (call
  `@DocumentPlugin.putDocument` / `updateField`). See
  [hooks-scheduled-webhooks.md](hooks-scheduled-webhooks.md).
- **Onchain side effects on write** → `hooks.onchain.{create,update,delete}` on an `onchain: true` collection.
  Use only compiler-supported onchain plugins; `@DocumentPlugin.updateField` can compose `get()` pre-state and `getAfter()` staged state, while `putDocument` remains offchain-only.
  See [policy-primitives.md](../../bounded-onchain/docs/policy-primitives.md#onchain-staged-document-updates).
- **Recurring jobs** (reset a quota nightly) → `hooks.scheduled.<name>` + a
  `schedule: { every, run }`.
- **One-shot timers** (fire a reminder when due) → `hooks.scheduled.<name>` +
  `dueRows: { run, onComplete }`.
- **Call an external API then write** → a top-level `functions` entry; invoke on
  demand, or name it in a `schedule`/`dueRows` `run` to run on a cadence as the
  system principal. See [functions.md](functions.md).
- **Notify an external system** → `webhooks: [{ url, on }]`.
- **Full-text search** → `search: { fields: [...] }`. See
  [files-and-search.md](files-and-search.md).
- **File uploads** → a `type: "storage"` collection.
- **Realtime rooms / multiplayer** → a `session` block + `hooks.tick`. See
  [realtime-and-games.md](realtime-and-games.md).

### Step 8 — Test, fix, deploy

```bash
bounded tests run
```

Write an allow and a deny test for every security seam
([policy-tests.md](policy-tests.md)). The two mistakes you will hit most:

1. **The `null` gap** — an optional field makes a "tautology" false.
   `amount <= 100 || amount > 100` admits `amount = null`. Fix: drop the
   `?`, or guard (`@newData.amount != null && @newData.amount <= 100`).
2. **The `null == null` auth bypass** — `@newData.owner == @user.id` is
   satisfied by an unauthenticated caller writing `owner: null`. Fix: prepend
   `@user.id != null &&`.

Never weaken a rule to make a test pass — the failing test is a write
production would have accepted. Strengthen the expression, rerun the tests until
clean, run the [quality checklist](quality-checklist.md), then `bounded deploy`.

---

## Worked examples

Three complete, validator-clean policies (team SaaS, spend-cap marketplace,
realtime game) live in **[policy-examples.md](policy-examples.md)** so this guide
stays focused on method. Read them once you have the eight steps.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| `@constants.ADMIN` in a rule | rejected: not a valid variable | declare top-level `constants` and reference `@const.ADMIN` |
| `@TokenPlugin.transfer` in `hooks.offchain` | rejected: onchain plugin in offchain context | use `@DocumentPlugin.putDocument` / `updateField` |
| `a / b` for division | rejected: `/` is for paths | use `//` (integer division) |
| `@data` in a `create` rule | rejected: nothing exists yet | use `@newData` |
| `@newData` in a `delete` rule | rejected: nothing being written | use `@data` |
| `rollingSum` on `ephemeral`/`checkpointed` | deploy error | set `tier: "durable"` |
| `rollingSum` field typed `Int` | rejected: must be `UInt` | use `UInt` |
| onchain collection with `"read": "<expr>"` | rejected: onchain data is public | set `"read": "true"` |
| Write rule without `@user.id != null` | deploys, but an unauthenticated caller matches a null owner (`null == null`) | lead with the auth guard |
| Optional field in a numeric guard | deploys, but a null value slips past the comparison | null-guard or make it required |
| No invariant on a money/quota field | deploys but unprotected | add the invariant (step 4) |

## Related

- [policy-examples.md](policy-examples.md) — the three full worked policies
- [policy-reference.md](policy-reference.md) — full syntax for every config key
- [invariants.md](invariants.md) — invariant types and the RULES-vs-INVARIANTS guide
- [admin-and-ownership.md](admin-and-ownership.md) — the "who is the admin?" model (no god-mode)
- [functions-when-to-use.md](functions-when-to-use.md) — when to reach for a function (and when not)
- [quality-checklist.md](quality-checklist.md) — the pre-deploy self-check
