# Policy Tests — Concrete Allow/Deny Examples (`bounded tests`)

Policy tests are files in `policy-tests/*.json` that assert concrete outcomes:
this actor, writing this document, at this time, is **allowed** or **denied**,
and leaves the state you expect. They are the fast, example-based loop that
guides a human or AI toward the right policy before it is deployed, and they run
through the same enforcement engine production writes use.

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [What policy tests are](#what-policy-tests-are) | - | L26-L31 |
| [When to write them](#when-to-write-them) | - | L33-L50 |
| [File format](#file-format) | Ops | L52-L163 |
| [Running](#running) | - | L165-L185 |
| [How results read](#how-results-read) | - | L187-L195 |
| [Isolation](#isolation) | - | L197-L208 |
| [Related](#related) | - | L210-L217 |
| [A rejection for the wrong reason is a FALSE GREEN](#a-rejection-for-the-wrong-reason-is-a-false-green) | - | L219-L253 |
<!-- toc:end -->

## What policy tests are

A policy test runs one concrete scenario through the real enforcement engine and
checks the result. It says nothing about inputs it did not run, so cover each
security seam from both sides: the creator flip actually works, the rate cap
actually trips at write 21, the non-owner is actually denied.

## When to write them

- **Every security seam gets an allow test and a deny test.** "Owner can
  update" is only half specified without "non-owner cannot."
- **Every invariant gets a test that fires it.** A **vacuous invariant** (a
  `rollingSum` whose `scopeVariable` never matches real write paths, a
  `conserve` on a field the intended write path never touches) deploys fine and
  never fires. A policy test that runs the real 21st write in a window, or the
  real transfer, catches that.
- **After every fix.** Once a test exposes a hole and you strengthen the rule,
  keep the test so the fix cannot regress silently.
- **The AI edit loop:** edit `policy.json` → `bounded tests run` → read the
  denial verbatim → fix the policy → `bounded deploy`.

`bounded tests run` executes the local policy in a fresh throwaway sandbox and does not modify the target app's deployed policy.
It still needs an existing app ID for authentication and plan context.
For a brand-new project with no app ID, create and record the app first (`bounded deploy --create`), then run the policy tests before the next deployment.
You may instead pass `--app-id` for another app you administer when you need the local-policy test loop before creating the new app.

## File format

One file per logical concern, `policy-tests/*.json`:

```json
{
  "version": "1",
  "name": "creator can flip private_test to countdown, nobody else",
  "actors": {
    "Alice": "alice-wallet-or-id",
    "Bridge": { "id": "4k5g...", "address": "4k5g..." },
    "Xavi": { "id": "xavi", "x": { "id": "1234567890", "handle": "xavi" } }
  },
  "constants": { "MAX_LEN": 14 },
  "steps": [
    { "op": "as", "who": "Alice" },
    { "op": "setTime", "epoch": 1800000000 },
    { "op": "set", "path": "launches/demo", "data": { "creator": "$Alice" } },
    { "op": "set", "path": "launches/demo", "data": { "x": 1 }, "shouldFail": true },
    { "op": "expect", "expr": "get(/launches/demo).status == 'countdown'" }
  ]
}
```

- **`actors`** - a string sets both `@user.id` and `@user.address` to that value (matches wallet login).
  Object form `{id?, address?, email?, x?}` splits identity for email/onchain scenarios (add `x` for a linked X account, below); an object giving only `address` gets the same value as its `id`.
  Steps before any `as` run **unauthenticated** (`@user.id == null`); use that to assert anonymous denial.
- **`x`** on an object actor gives that actor a linked X account: `{ "id", "handle", "imageUrl"? }`.
  The sandbox stores it at `__connections__/<actor id>` exactly as a completed X link does in production, so `get(/__connections__/@user.id).xHandle` returns the handle (lowercased, without `@`) and `xId` and `xLinkedAt` are set too; `xImageUrl` is the `imageUrl` you give (an `https://` URL) or `null`.
  An actor without `x` has no linked account, so `get(/__connections__/@user.id).xId` is `null` and you can test the deny side.
  The actor needs an `id` of letters, digits, `_`, or `-`.
  Use this instead of a constant that switches the linked-account rule off in tests.
  See [connected accounts](../../bounded-frontend/docs/connected-accounts.md).
- **`constants`** — merged over the policy's own `constants` block before
  compile. Shrink a cap here to make a limit testable without 21 real writes.
  `expect` and `ensure` expressions read `@const.NAME` and `@def.name` from the policy under test, with these overrides applied, the same way its rules do: `{ "op": "expect", "expr": "@const.MAX_LEN == 14" }`.
- **`$Actor` substitution** is recursive over string values of the parsed JSON and is applied before execution.
  **`$Name` always interpolates that actor's `id`**, never its `address`.
  For a string actor the two are the same value, so the choice is invisible; for an object actor whose `id` and `address` differ, `$Name` yields the `id` while the caller `as` switched to still reports the other value as `@user.address` - so an onchain-style expectation such as `$author == @user.address` fails on a mismatch you did not write.
  A write-step `path` is a JSON string, but a `get(/...)` or `getAfter(/...)` path inside `expr` is parsed as an unquoted expression path.
  Literal segments in those expression paths accept only ASCII letters, digits, and `_`.
  A hyphen is not a path-segment character, so an expression such as `get(/runs/run-001)` is invalid even though `"path": "runs/run-001"` is a valid write path.
  If one fixture ID must appear in both a write path and an expectation path, use a grammar-safe value such as `run_001`, not a UUID or run ID containing `-`.
  There is no documented quoted-segment escape for a `get()` expression path.
  When substitution is used as a scalar value in an expression, quote it as a string literal: `"get(/x).owner == '$Alice'"`.

**Testing an onchain collection.** Onchain rules key on `@user.address`, so declare those actors
as plain strings (or as an object with only `address`, which copies it into `id`). Then `$Name`
and `@user.address` are the same value and the rule under test sees what you wrote:

```json
{
  "version": "1",
  "name": "an author can only post as themselves",
  "actors": { "Ana": "4k5g..." },
  "steps": [
    { "op": "as", "who": "Ana" },
    { "op": "set", "path": "posts/p_001", "data": { "author": "$Ana" } },
    { "op": "expect", "expr": "get(/posts/p_001).author == '$Ana'" }
  ]
}
```

With an onchain `create` rule of `@newData.author == @user.address`, that write is admitted. Give
`Ana` an object form with a distinct `id` and the same write is denied, because `$Ana` carried the
`id` into `author` while the rule compared it against the address.

### Ops

| op | fields | does |
|---|---|---|
| `as` | `who` | Switch the caller identity (an `actors` key) for subsequent steps. |
| `setTime` | `epoch` | Set the logical clock to a unix-seconds value. Default: real time at run start. |
| `advanceTime` | `seconds` | Move the logical clock forward — crosses `rollingSum` windows. |
| `set` | `path`, `data`, `shouldFail?` | Write one document through the real rules and invariants. |
| `setMany` | `writes: [{path,data}]`, `shouldFail?` | Atomic batch write. A write with `data: null` deletes that path in the same batch. |
| `delete` | `path`, `shouldFail?` | Delete one document. |
| `deleteMany` | `paths`, `shouldFail?` | Delete many documents. |
| `mock` | `function`, `returns` | Stub a plugin function call for all later steps (args ignored). Write the name exactly as a policy hook does - `@AccountPlugin.createAccount`. The `@`, the dots, and case are normalized away, so `accountplugin_createaccount` is equivalent. A name that is not plugin-function shaped fails the file at validation. |
| `ensure` | `expr`, `then?` | If `expr` is truthy, run the nested `then` steps; else skip. Without `then`, behaves like `expect` (idempotency helper). |
| `expect` | `expr` \| `left`+`right` \| `not` | Assert against current sandbox state. Mutually exclusive: `expr` must be truthy; `left`/`right` compare by `JSON.stringify` equality; `not` must be falsy. `get()` inside `expr` reads that sandbox state with read rules skipped, so it cannot prove a denied read; prove a denied read with a second real session. Write and delete denials stay on `shouldFail`. |
| `invoke` | `function`, `args?`, `shouldFail?` | Run a policy-declared app function in the sandbox as the current actor. The function's `auth` rule is enforced (same actor/clock/mocks); its declared `actAs` applies; its `ctx.bounded` writes run through the real rules + invariants. `shouldFail` passes on an auth denial OR a function error. `bounded tests run` sends your local `functions/*.ts` sources along automatically (deployed-policy runs have no sources, so `invoke` needs the local-policy loop). |
| `snapshot` | `name`, `expectSame?` | Capture the sandbox's FULL document state under a name. With `expectSame`, assert it is identical (per-path document data) to a previously captured snapshot — the mismatch report names the added/removed/changed paths. |

`shouldFail: true` on any write op means the step **passes if the write is
denied** and its denial is recorded — the run only fails if a write that
should have been denied unexpectedly succeeds.

**The setup-twice gate**: show a `setup`
function is safe to re-run by invoking it twice around snapshots —

```json
{ "op": "invoke", "function": "setup", "args": { "slug": "x" } },
{ "op": "snapshot", "name": "s1" },
{ "op": "invoke", "function": "setup", "args": { "slug": "x" } },
{ "op": "snapshot", "name": "s2", "expectSame": "s1" }
```

**Limits:** ≤64KB per file, ≤200 steps per file, ≤50 files per run, ≤25
function sources ≤512KB each, 120s wall clock per run.

**Run budget:** each `bounded tests run` is one run, however many files it sends.
An app gets 50 runs up front, refilled at 4 per minute, with at most 2 running at once, shared by everyone running that app's tests.
Past it the server answers 429 and the CLI waits and retries a few times, so a suite sent one file per call spends one run per file and slows down, while the whole directory in one call costs one run.

**`invoke` caveats:** the function's own `Date.now()` is NOT overridden (its
writes evaluate `@time.now` on the test's logical clock, so avoid `setTime`
far from real time in files that invoke functions stamping wall-clock into
time-pinned rules); declared function `secrets` are unavailable in the
sandbox (such invokes fail closed); `ctx.enqueue` intents and `ctx.build`
authority are withheld from sandbox runs. Bootstrap/seeding mode and onchain
`fund` remain out of scope.

## Running

```bash
bounded tests run                                    # policy-tests/*.json against LOCAL policy.json
bounded tests run --deployed-policy                  # against the app's already-deployed policy instead
bounded tests run --file test-votes.json --file test-admins.json
bounded tests push                                   # attach local files to the app (merge by fileName)
bounded tests push --replace                         # overwrite the app's attached set
bounded tests list                                   # what's attached
bounded tests pull --dir policy-tests                # fetch attached files (won't overwrite without --force)
```

`bounded tests run` defaults to `policy-tests/`, sends files inline with your
**local** `policy.json` as the policy under test — the pre-deploy loop, no
push needed. Human output is per-file PASS/FAIL with the failing step's
denial printed verbatim; exit code is 1 on any failure. `--json` gives the
full machine-readable run. Full flag reference:
[cli-reference.md](../../bounded-deploy/docs/cli-reference.md).

The dashboard has a **Policy tests** tab next to Functions: list attached
tests, run one or all, and expand any run into its per-step trace.

## How results read

Each run returns, per file: `status` (`pass`/`fail`/`error` — `error` means
the policy or test file failed to validate/compile, before any step ran),
timing, counts, the sandbox app id, and a `steps[]` trace (`index`, `op`, a
one-line `summary`, `ok`, and — on failure — the engine's rule-denial `error`
verbatim: rule type, path, message). **The executor stops at the first
failing step**; every step before it still has a full trace, so you see
exactly how far the scenario got before the policy diverged from intent.

## Isolation

Every run gets a **fresh sandbox app**, one per test file per run: same engine
as a production app (`realtime_offchain`, the realtime DO, rules plus runtime
invariants — no parallel evaluator), platform-owned, never claimable, deleted
after the run. Because the sandbox runs the offchain engine, an
`onchain: true` path's **onchain hook is simulated in-worker** and its offchain
hook runs after it — both run. Mocks apply everywhere the sandbox evaluates the
function: rules (including read rules), hooks, and named queries. Writes go through the identical enforcement path a real caller
would hit, so a pass means the write really would be allowed in production. Policy
tests never read or write your app's real data, and never gate `bounded
deploy`.

## Related

- [quality-checklist.md](quality-checklist.md) — where test coverage fits in
  the pre-deploy self-check
- [testing-authed-apps.md](testing-authed-apps.md) — end-to-end browser tests
  against a real deployed app, a different layer than policy tests
- [cli-reference.md](../../bounded-deploy/docs/cli-reference.md) — full
  `bounded tests` flags

## A rejection for the wrong reason is a FALSE GREEN

Adversarial suites — the ones where every assertion is "this write must be
refused" — are the suites that catch the bugs a clean deploy does not. They
also fail silently in a way that is worse than no suite at all: **a write can be
refused because your test document was malformed, and be counted as blocked.**

Two ways it happens, both observed:

- **Schema rejection (HTTP 400).** You added a required field to a collection.
  Every hand-written attack document in your suite now lacks it, so the platform
  refuses the *shape* and the rule never runs. The suite still prints "blocked".
- **A broken test.** `ReferenceError`, a renamed helper, a typo in a path. The
  call throws, the harness catches, and it looks like the policy defended you.

Classify the failure instead of trusting it:

```js
if (/status code 400|is not defined|is not a function/.test(msg)) {
  console.log(`${name} ... NOT TESTED - never reached the policy`);
  notTested++;               // count as a GAP, never as a pass
} else {
  blocked++;                 // an actual policy decline
}
```

Two related habits:

- **Assert relatively, not absolutely.** `activeCount === 7` breaks the moment
  the suite runs twice or against a seeded app, and every later run reads as a
  protocol failure. Assert the *delta* your operation caused.
- **A suite that dies in setup reports nothing.** If setup depends on protocol
  state (a queue being clear, an item being live rather than staged), make it
  wait for that state explicitly — otherwise a correct behaviour change looks
  like a broken protocol.
