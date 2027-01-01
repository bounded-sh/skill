# Policy cheat sheet

What you need in view while writing a policy. Full meanings: [policy reference](policy-reference.md). From an app description to a policy, step by step: [policy generation](policy-generation-guide.md). Ready rules by pattern: [access patterns](access-patterns.md). Review before release: [quality checklist](quality-checklist.md).

| You are | Read |
|---|---|
| Writing a collection | [Shape](#shape), [Fields](#fields), [Rules](#rules), [Where logic goes](#where-logic-goes) |
| Holding a cap, a total or linked records | [Limits, totals and linked writes](#limits-totals-and-linked-writes) |
| Choosing onchain, or paying rent | [Onchain or offchain](#onchain-or-offchain) |
| Changing the policy of an app people already use | [Changing a live policy](#changing-a-live-policy) |
| Testing on this computer | [Test it](#test-it) |
| Looking at a refusal | [When a write is refused](#when-a-write-is-refused) |

## Shape

`8f...Yk` and every `"..."` are placeholders.

```json
{
  "constants": { "ADMIN": "8f...Yk" },
  "tenants/$tenantId/invoices/$invoiceId": {
    "description": "what this collection is",
    "fields": { "owner": "Address!", "amount": "UInt!", "paid": "Bool" },
    "rules": { "read": "...", "create": "...", "update": "...", "delete": "..." },
    "invariants": [],
    "hooks": { "onchain": {}, "offchain": {} },
    "queries": { "name": { "returnType": "UInt", "query": "..." } }
  }
}
```

One real collection, which its owner and the app's agent may update:

```json
"items/$itemId": {
  "fields": { "owner": "String!", "status": "String", "note": "String?", "createdAt": "UInt!" },
  "rules": { "read": "true",
    "create": "@user.id != null && @newData.owner == @user.id && @newData.status == 'open'",
    "update": "@user.id != null && (@user.id == @const.AGENT_ADDRESS || (@data.owner == @user.id && (@newData.note == null || @StringUtils.length(@newData.note) <= 500)))",
    "delete": "false" } }
```

- **Paths** alternate collection and `$variable`, so they always have an even number of segments: `boards/$boardId/events/$eventId`, never `live/board` or `live/boards/$boardId`. A refusal that names a segment is often really this. Two templates may not differ only in their variable names.
- **Blocks beside the collections:** `constants`, `defs`, `roles`, `access`, `functions`, `boundaries` (`egress`, `browser`), `governance` (`upgrade`), `auth`, `links`, `errorDisclosure`, `oapp`, `environments` (CLI-only); shapes in the [policy reference](policy-reference.md#top-level-blocks-alongside-the-collection-keys).
- **Reuse:** shared values go in `constants` (`@const.X`) and shared conditions in `defs` (`@def.x`) ([constants and defs](constants-and-defs.md)). `roles` grants scoped data access ([roles](roles.md)); `access` holds the roles that administer the app ([access control](access-control.md)).
- **Outside hosts:** `boundaries.egress` lists the hosts functions may call, `boundaries.browser` the ones the app's pages may reach ([browser boundary](browser-boundary.md)).
- **`auth` is off by default and usually not needed.** An email or social login already carries `@user.address` from an embedded wallet ([embedded wallets](../../bounded-onchain/docs/embedded-wallets.md)). Add `"auth": { "wallets": true }` only when a session signs in with an outside key: a person's own wallet, a `@bounded-sh/server` keypair client, or the CLI keypair data lane (the only way into a Bounded Local app). `"anonymous": true` allows browser guests, `"wallets": false` turns embedded wallets off, and `onchainWithoutLogin` covers onchain writes with no sign-in ([auth](../../bounded-frontend/docs/auth.md)).
- **`"keepRecordOnDelete": true`**, set on a collection (onchain or not, off by default), keeps deleted versions readable with `_deletedAt`. A single-document read returns the live document, or the latest deleted version when there is none; lists and queries return only live ones, and the `read` rule still applies. Rules see a deleted record as absent, so a `get(x) == null` guard opens again. Kept versions use storage, and deploying without the setting discards them ([details](data-plane.md#keep-deleted-records-with-keeprecordondelete)).

## Fields

- Types are exactly `String`, `Int`, `UInt`, `Bool`, `Float` (offchain only), `Address` and `Bytes` (raw binary and proofs; onchain it needs runtime v13). There is no `Boolean`, `Number`, `Timestamp`, array or object: a time is `UInt` seconds, a list is a sub-collection.
- `?` is optional; without it a field is required on create. Guard an optional field in rules: `@StringUtils.length(null)` stops the rule.
- `!` is readonly after create: the runtime rejects any later write that changes it, so no rule needs to. Leave it off a field people edit and off a state machine's `status`. `!?` may be set once later while it is still null.
- `id`, `pathId`, `absolutePath`, `relativePath` and every name starting with `_` are reserved and refused at deploy. A document's id is its path key; call your own identifiers something else (`slug`, `number`).
- `fields` may be left out, and types are then inferred from the rules; a field compared as two types is refused, so declare it.

## Rules

| Variable | Use | Limit |
|---|---|---|
| `@user.id` | who the caller is: ownership, membership | offchain only |
| `@user.address` | their wallet; the only identity in onchain rules | - |
| `@user.email` / `@user.isAnonymous` | verified email; guest gate (`== false`, no `!`) | offchain only |
| `@origin.kind` / `@origin.module` ... | where the call came from, set by the platform (`'live'`, `'function'`, `'sponsorship'`, `'user'`) | offchain only |
| `@data.f` | the stored record | not in `create` |
| `@newData.f` | the stored record with the write merged in | not in `delete` |
| `@time.now` | server clock, in seconds | - |
| `$pathVar` | path variable | - |
| `get(/p)` / `getAfter(/p)` | another record before / after this batch; `getAfter` reads the committed record when the batch does not touch it | unquoted, leading `/`, fixed segments only `[A-Za-z0-9_]`; `getAfter` not in `read` |
| `@const.X` / `@def.x` | declared constant / reusable condition | never `@constants.` |

- Operators: `&&` `||`, `==` `!=` `<` `<=` `>` `>=`, `+ - * **` and `//` (integer division; `/` is only for paths). There is no ternary: write `(cond && A) || (!cond && B)`. `+` is arithmetic, so join strings with `@StringUtils.concat`. Variables go straight into paths: `get(/teams/@newData.teamId/members/@user.id)`.
- An omitted rule denies. `"read": "true"` is a public read. A `read` rule sees only the record and `get()`, so store on the record, or on one it can reach, who may read it.
- Start `create`, `update` and `delete` with `@user.id != null &&`, unless the write is meant for signed-out callers or the collection is onchain, where rules use `@user.address`. Null equals null, so `@data.owner == @user.id` alone admits a signed-out caller to any record with no owner: one whose `owner` is optional, or one the runtime created, such as a `windowSum` target.
- A write rule that lets people change one field has to pin the rest, because `@newData` is the merged record.
- A client clock never meets `@time.now`: the client writes the time with `serverTimestamp()`.
- An OpenApps app's own agent has no bypass. Name `@const.AGENT_ADDRESS` in every `read` that is not public and in the writes of collections it maintains. It fills a preview with `--seed`, never with a wider rule.

## Where logic goes

| You want | Put it in |
|---|---|
| Who may do what, and valid values (403) | `rules`: true or false, on every write |
| Caps, conservation and tenant isolation across writes (409) | `invariants` - [invariants](invariants.md) |
| Something that follows a write | `hooks.offchain` (`@DocumentPlugin` only, after the commit, never blocks it) or `hooks.onchain` (every onchain plugin; `false` aborts the whole Solana write). Never gate a rule on `_hook_completed` - [hooks](hooks-scheduled-webhooks.md) |
| Moving funds, custody | `hooks.onchain` and the custody rule - [custody and PDAs](../../bounded-onchain/docs/custody-and-pdas.md), [plugin signatures](../../bounded-onchain/docs/plugins.md). A plugin call that changes something is refused in `rules` and in `hooks.offchain` |
| Something at a time, or a call to another system | `schedule`, `dueRows`, `webhooks` - [schedules and webhooks](hooks-scheduled-webhooks.md) |
| A read shaped for clients | `queries`: named and typed, with `count` and `queryAggregate` - [queries](queries.md) |
| Server code beyond expressions | a function - [when to use one](functions-when-to-use.md) |

## Limits, totals and linked writes

[Invariants](invariants.md) are `conserve`, `rollingSum`, `windowSum`, `flowBound`, `tenantTag`, `tenantEdge` and `bound`; open that page to declare one.

- `rollingSum` caps a total. `windowSum` keeps one people can read: the runtime maintains the field, so user writes leave it null.
- Their event records are history: set `update` and `delete` to `false`. The one delete the runtime allows is an offchain `rollingSum` record older than every window, where the rule permits it.
- Linked records go in one `setMany`, which lands whole or not at all. `requiresInBatch` refuses a write that arrives without its companions (`403 incomplete_batch`; [companion writes](data-plane.md#require-companion-writes-with-requiresinbatch)).
- A rate limit is a receipt of weight 1 under `rollingSum`, written in the same batch: the limited write's `create` checks `get(<receipt>) == null && getAfter(<receipt>) != null`.
- A first leaderboard can be an `increment` on the person's own public profile. They can inflate it, so say so; [trending feeds](trending-feeds.md) has the ranked kind.

## Onchain or offchain

Offchain is the default and fits most data: interface state, drafts, notes, private records, and anything that calls an offchain-only plugin. Mark a collection `"onchain": true` when it holds value or custody, or gates on or leaves a proof that others must be able to check ([onchain](../../bounded-onchain/docs/onchain.md)).

- **Rules change:** `"read"` must be `"true"`, `@user.address` is the only identity, and there is no `Float`, `@origin` or `get()` of an offchain collection.
- **Writes change:** an update is a patch, and sending a `!` field again fails with `FieldReadOnly` even when its value is the same. Never put onchain and offchain paths in one `setMany`.
- **Rent:** a stored record pays rent, refunded only when it is deleted and only to whoever funded it; `"delete": "false"` locks it forever. `keepRecordOnDelete` lets you delete for the refund and still read the record offchain.
- **`isPassthrough: true`** stores nothing onchain and pays no rent. It fits action and event rows that nothing onchain reads later: every write is a `create`, later onchain rules cannot `get()` it, and it is still mirrored offchain ([passthrough and rent](../../bounded-onchain/docs/onchain.md#passthrough-collections-ispassthrough-true-vs-stored-docs-and-rent)).
- **Invariants** on an onchain collection hold onchain only with `"onchain": "onchainSupported"`, which not every kind allows ([coverage](invariants.md#onchain-coverage)).
- **Who pays network fees and rent** is a platform setting (`PUT /app/:id/gas-sponsorship`), not a policy key; by default the signer pays ([gas sponsorship](functions.md#gas-sponsorship-functions)).
- **`governance.upgrade`** controls or freezes later policy changes ([governance](../../bounded-onchain/docs/onchain.md#policy-upgrade-governance-runtime-v3)). Real-network limits and failures: [onchain troubleshooting](../../bounded-onchain/docs/onchain-troubleshooting.md).

## Changing a live policy

- The file deploys whole. A collection left out of it reads as empty and refuses writes; its records stay, and answer again once it is back.
- A new field on a collection that has records needs `?`. Without it, every update of an older record is refused until the update supplies the field.
- Functions the file does not mention [stay deployed](functions.md#deploy-a-function).

## Test it

Put `policy-tests/<concern>.json` at the project root and run `bounded tests run --app-id <appId> --json`. It checks your local policy in a throwaway sandbox and deploys nothing; exit 1 names the failing step and rule. It needs an app id, so a new app is made first with `bounded deploy --create --name <name>`; an app's own agent uses its preview's. No deploy or release requires tests; an allow and a deny case are what show that a rule does what you meant, and an invariant needs one that trips it.

```json
{ "version": "1", "name": "owner-only note edit", "actors": { "Alice": "alice", "Bob": "bob" }, "steps": [
  { "op": "as", "who": "Alice" },
  { "op": "set", "path": "items/item_1", "data": { "owner": "$Alice", "status": "open", "createdAt": 1800000000 } },
  { "op": "set", "path": "items/item_1", "data": { "note": "hi" } },
  { "op": "as", "who": "Bob" },
  { "op": "set", "path": "items/item_1", "data": { "note": "mine" }, "shouldFail": true },
  { "op": "expect", "expr": "get(/items/item_1).note == 'hi'" } ] }
```

- Ops: `as`, `set`, `setMany` (`writes: [{ path, data }]`), `delete`, `read` (`path`), `expect` (`expr`), `setTime` (`epoch`, unix seconds), `advanceTime` (`seconds`, for windows), `invoke` (`function`, `args`); the rest are in [policy tests](policy-tests.md#ops).
- `expect` skips read rules; `read` goes through them, as the current actor.
- `invoke` of a function that calls `ctx.ai` fails `ai_invocation_replay_unsafe`; use `bounded functions invoke --idempotency-key` on a preview.
- Override constants with `"constants": { "AGENT_ADDRESS": "agent" }` and write as the agent with actor `"Agent": "agent"`.
- To test sign-in itself, use the app's real sign-in path; a tester wallet belongs only on a disposable preview.

## When a write is refused

| Status and `code` | Meaning |
|---|---|
| 403 | A rule refused it, or `incomplete_batch`: a required companion write is missing |
| 409 | An invariant refused it, or `mutation_conflict`, which can be retried |
| 400 `rule_validation_failed` | A field is missing or has the wrong type |
| 500 `rule_evaluation_failed` | The rule itself broke |

A refused read is not an error: it answers `null`, or a list without the record. `bounded decisions --app-id <appId>` shows the rule or clause behind recent refusals ([debugging a denied write](data-plane.md#debugging-a-denied-write)).
