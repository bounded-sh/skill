# Service keys - let a backend function transact as its own identity

Sometimes a Bounded Function needs to act as **itself** - a backend/service
identity - not as the user who invoked it. Examples: a payout bot that writes to
a `payouts` collection only it may touch, a market-maker posting quotes, a cron
job that settles balances. Bounded supports this directly:

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [Live game calls and AI NPCs: `runAs` and `actAs`](#live-game-calls-and-ai-npcs-runas-and-actas) | - | L82-L111 |
| [You can have as many as you want](#you-can-have-as-many-as-you-want) | - | L113-L163 |
| [Key storage - the important part](#key-storage---the-important-part) | - | L165-L205 |
| [`actAs` cannot log in - that is what the SERVICE USER is for](#actas-cannot-log-in---that-is-what-the-service-user-is-for) | - | L207-L246 |
| [Security properties](#security-properties) | - | L248-L259 |
| [When to use this vs. acting as the caller](#when-to-use-this-vs-acting-as-the-caller) | - | L261-L270 |
<!-- toc:end -->

> **A function declares `actAs: "<address>"`. It then transacts as that fixed
> service identity, and the policy authorizes that address like any other
> (`@user.address == @const.PAYOUT_BOT`).**

Authorization stays in the policy, so the service identity can only do exactly
what the policy grants its address. **A service identity is the app developer's
own backend actor - Bounded never custodies *user* funds.**

Because `actAs` changes who `ctx.bounded` writes as, it is the privileged
Functions mode. Gate every `actAs` function's `auth` rule on the app's admin
predicate through a runtime-valid gate; nothing checks that for you. When the people who may
run it are your own team, gate on the control-plane roster and declare nothing:
`@user.id != null && (get(/__owners__/@user.id) != null || get(/__admins__/@user.id) != null)`
admits the owner and every `bounded share --role admin` collaborator. When they
are end-users of the app, gate on an app-data registry such as
`get(/admins/@user.id) != null` and declare a bootstrap-safe `admins/$userId`
collection with a founder genesis clause before deploying the Function; see
[admin-and-ownership.md](admin-and-ownership.md#bootstrapping-the-first-admin---the-genesis-flow).
Public user-invoked functions should usually omit `actAs` and write as the caller.

> **Revocation - pick one and be consistent.** The bare `get(/admins/@user.id) != null`
> gate above is valid when the `admins` registry declares **no** `active` field: you revoke
> a compromised admin by **deleting** their row. If you want a reversible off-switch on
> these money-adjacent payout/quote functions (flip an admin off *without* deleting the
> row), instead declare an `active` field and gate every privileged rule **and** the
> function `auth` on `get(/admins/@user.id).active == true` - see the real off-switch
> pattern in [admin-and-ownership.md](admin-and-ownership.md). Do not declare `active` and
> then gate on bare existence: that makes the switch inert.

### Who can act as a service identity? (by caller - read this before wiring a grant)

The mode you use depends on **who invokes the function**, and they are not
interchangeable:

| Caller | Service-identity path | Notes |
|---|---|---|
| **A live tick** (`session.live` room) | **`session.live.runAs`** - declared once on the `live` block; all of this game's live `call`s run as it. Gate the called function with `auth: "@origin.kind == 'live' && @origin.module == '<game>'"`. | A game flow no admin triggers can act as a service identity this way. |
| **A direct end-user** (SDK `invoke`, `@origin.kind == 'user'`) | **`actAs`, with an `auth` rule that you gate on admins.** `auth: "@user.id != null"` + `actAs: MINT` lets every signed-in user act as the service identity, and nothing refuses that for you: never ship it. | A function that non-admins may invoke writes as its caller; there is no user-`runAs`. |
| **A scheduled hook or scheduled function** | No `runAs`. A scheduled hook writes as the system principal and no write rule runs on its writes (invariants still do). A scheduled function without `actAs` writes with `@user.id == null` and `@origin.kind == 'user'`, so a rule that needs a signed-in user or a function origin refuses it. | Give the scheduled function `actAs` and gate the rule on `@origin.kind == 'function' && @origin.module == '<name>'` plus that service identity. `'scheduled'` is never stamped. |

**The pattern for a USER-triggered privileged/conserved write (the one people get
wrong): split CLAIM from SETTLE.**

1. **Claim** - the user-invoked function (writes as the player) does only what the
   *player* is allowed to do: verify something (e.g. re-check a payment with the
   provider via `fetch` + a secret), then record an **idempotent intent** doc
   (create-only - `update: "false"` on that collection, keyed by a provider id so a
   replay is denied). It does **not** touch the service-owned ledger/mint.
2. **Settle** - the **live tick** (running with `runAs = <serviceIdentity>`)
   `call`s a settle function gated `@origin.kind == 'live'`, which reads the
   unsettled intents via `ctx.bounded`, does the privileged/conserved
   `setMany([...])`, and flips the intent to settled. A scheduled function with `actAs` can settle
   too.

Because the claim record is **user-authored, it is untrusted** - the settle step
must **re-derive every value from the trusted source** (re-verify, and take the
amount/owner/product from the provider, never from the claim record). See the
end-user-payments recipe in [billing.md](../../bounded/docs/billing.md#app-payments).

## Live game calls and AI NPCs: `runAs` and `actAs`

A live call runs as the anonymous SYSTEM principal by default
(`ctx.user = {id:null, address:null, email:null, system:true}`), and `ctx.ai`
refuses a call with no identity (`403 function_capability_required`).
Declare `session.live.runAs: "<address>"` once on the room's `live` block and
every live call of that game acts as that wallet
(`ctx.user.id == ctx.user.address == runAs`). `actAs` on one function gives that
function its own identity instead.

> **Precedence (live calls):** function `actAs` > session `runAs` > anonymous
> SYSTEM. The app owner's credits pay for `ctx.ai` in every case, so the wallet
> itself needs no credits.
> `@origin` + the `session.live.calls` whitelist say *who may call*; `runAs` /
> `actAs` say *who the call acts as*. Both are policy fields, not stored secrets.

The policy, the tick and the function of a complete NPC are in
[ai-npcs.md](ai-npcs.md); who a live call is in rules is in
[principals-and-origins.md](principals-and-origins.md).

> **Identity vs. wallet, in one line.** When a function acts as a service
> identity, `@user.address` is the *real wallet* the function transacts as, so
> service-key rules compare it against a wallet pubkey constant
> (`@user.address == @const.PAYOUT_BOT`). That is a genuine onchain/wallet
> use of `@user.address` and stays as-is. For the *caller's* own identity -
> ownership, membership, admin/auth guards on the people who invoke the function
> - use the universal `@user.id` (always present; equals the wallet address for
> wallet logins, the account identity for email/social logins). Never use
> `@user.id`, `@user.email`, or `@user.isAnonymous` inside an `onchain:true`
> collection - only `@user.address` is allowed there.

## You can have as many as you want

`actAs` is **per function**, so an app can declare **many** distinct service
identities - `runPayouts` acts as `PAYOUT_BOT`, `postQuotes` acts as
`MARKET_MAKER`, `settle` acts as `SETTLER`, each gated by its own policy rules.
There is no single global service key; mint one identity per role.

```json
{
  "constants": {
    "PAYOUT_BOT":   "9aZ…address",
    "MARKET_MAKER": "4kT…address"
  },

  "payouts/$id": {
    "fields": { "to": "Address", "amount": "UInt" },
    "rules": {
      "read":   "@user.id != null",
      "create": "@user.address == @const.PAYOUT_BOT",
      "update": "false", "delete": "false"
    }
  },

  "quotes/$id": {
    "rules": { "read": "true",
               "create": "@user.address == @const.MARKET_MAKER",
               "update": "@user.address == @const.MARKET_MAKER", "delete": "false" }
  },

  "functions": {
    "runPayouts": { "auth": "get(/admins/@user.id) != null",
                    "entry": "functions/runPayouts.ts", "actAs": "9aZ…address" },
    "postQuotes": { "auth": "get(/admins/@user.id) != null",
                    "entry": "functions/postQuotes.ts", "actAs": "4kT…address" }
  }
}
```

```ts
// functions/runPayouts.ts - ctx.bounded already acts as PAYOUT_BOT
export default async function runPayouts(args, ctx) {
  console.log("paying out", args.id);              // shows up in dashboard logs
  await ctx.bounded.set(`payouts/${args.id}`, { to: args.to, amount: args.amount });
  return { ok: true };
}
```

The caller still has to pass the function's own `auth` rule to invoke it; the
owner-declared `actAs` is the authorization to act as that address. The function
code doesn't change - `ctx.bounded` simply writes as the service identity, and
the `@const.PAYOUT_BOT` rule authorizes it.

## Key storage - the important part

**For data-plane writes, there is NO private key to store.** The service
"address" is just the identity the owner's function is authorized to act as; the
platform asserts it for the function and the policy gates it. Nothing to mint,
nothing to leak, nothing to rotate. This is the recommended, most-secure path
for the common case (writing/reading app data as a backend actor).

You only need a **real keypair + private key** when the service identity must
**cryptographically sign** - i.e. submit an on-chain Solana transaction (not
just a data-plane write). In that case:

- The **private key is a function secret**, declared once in the function's
  `secrets` block (a redeploy preserves it - you do not restate it every time),
  stored with `secret put`, and exposed only to that one function as
  `ctx.env.NAME`.
  The value stays server-side (never in your repo, never returned; only the *name* is ever shown).
  `actAs` itself is a policy `functions`-block field and can also be replaced with `--act-as` on a standalone function deploy.
  Set the secret value through stdin so it does not appear in argv or shell history, then declare the name on the function deploy when you want to replace that function's secret grant:
  ```bash
  printf '%s' "$PAYOUT_BOT_KEY" | bounded secret put PAYOUT_BOT_KEY --value-stdin --app-id <id>
  bounded functions deploy runPayouts \
    --entry functions/runPayouts.ts \
    --app-id <id> \
    --auth 'get(/admins/@user.id) != null' \
    --act-as '9aZ…address' \
    --secret PAYOUT_BOT_KEY
  ```
  A standalone `functions deploy` preserves omitted function metadata, including existing `actAs` and secret grants.
  Supplying `--act-as` or `--secret` replaces the corresponding declaration.
  The secret value itself remains in the app-scoped secret store until it is explicitly changed or removed.
- If you mint the keypair locally, keep the private key in
  `~/.openapps/keys/<name>.json` with `0600` perms (machine-local, never
  committed) until you set it as the secret, then you can delete the local copy.
  The **public address** is the only half that goes in the policy
  (`constants` + `actAs`).

| You need… | Private key? | Where it lives |
| --- | --- | --- |
| Write/read app data as a backend identity | **No** | nothing stored - just the address in policy |
| Sign an on-chain Solana tx as the identity | Yes | function **secret** (server-side); local mint → `~/.openapps/keys/` `0600` |

## `actAs` cannot log in - that is what the SERVICE USER is for

`actAs` works because the **dispatcher** synthesizes the identity from a string in
your policy: it swaps the caller for that address before your code runs. There is
no key and no signature anywhere in that path, which is exactly why it needs
nothing stored. It also means `actAs` only exists **inside** a dispatched
function.

Anything that authenticates from **outside** - a browser driving your deployed app
to test it, a headless QA run signing in behind your auth - cannot use `actAs`.
Logging in through the front door means signing a SIWS challenge, and a
synthesized identity has nothing to sign with.

For that, an app can admit an **agent identity**: a normal, non-privileged user
whose private key the platform holds instead of you - the principal Bounded's
agents act as inside your app. It signs in like any other user;
its reads and writes pass the same rules and the same invariants;
`@user.id` is just an address. It gets **no implicit access to anything** - an app
admits it by DECLARING its address as an ordinary policy constant and granting it
whatever that app wants, in the same rule language as any other principal. That is
what makes it safe rather than a backdoor: it is visible, the rules treat
it like any other principal, and on an oApp it appears in the constitution, so
holders can see that the platform holds a key which can act in their app and
exactly what it may do.

The two are complementary, not alternatives:

| | `actAs` | agent identity |
|---|---|---|
| Key | none (synthesized) | held by the platform |
| Usable from | inside a dispatched function | anywhere, including a browser login |
| Can sign a challenge | no | yes |
| Authorized by | your policy rules | your policy rules |

Policies name it `@const.AGENT` by convention. **Grant it the least it needs, and
on a live app that usually means READ** - the grant is the whole blast radius,
because logging a browser in puts the token in your app's own `localStorage`
where your page can read it. See
[functions-ctx-browser.md](functions-ctx-browser.md#driving-your-app-signed-in---the-agent-identity) for
driving a signed-in page with `ctx.browser`.

## Security properties

- **Policy is the gate.** Even acting as the right address, a function can only
  do what the rule grants it.
- **Scoped & owner-controlled.** The service identity is bound to one app and is
  declared by the app owner (who controls both the function and the policy), so
  there is no privilege escalation beyond what the owner already controls.
- **No ambient key.** The data-plane path needs no private key at all; the only
  private key in play is the optional on-chain signing key, isolated to its
  function as a secret.
- **One identity per role.** Don't reuse `PAYOUT_BOT` for unrelated writes; mint
  another address and gate it separately.

## When to use this vs. acting as the caller

| You want… | Use |
| --- | --- |
| Write **on behalf of the user** who called the function | default `ctx.bounded` (acts as the caller) |
| Write **as a backend identity** the user can't impersonate | a **service key** (`actAs`, this doc) |
| A scheduled/cron write with no caller | a **service key** (`actAs`), or the SYSTEM principal |
| **All** of a game's live calls to share one identity | `session.live.runAs` (session-wide) - see [ai-npcs.md](ai-npcs.md) + [principals-and-origins.md](principals-and-origins.md) |
| One live function to act as a *different* identity than the game's `runAs` | per-function `actAs` (overrides `runAs` for that function) |
| A **live game call with no player** (e.g. an AI NPC) | declare `session.live.runAs` (or per-function `actAs`) - the live call is otherwise the anonymous SYSTEM principal and can't use `ctx.ai`; see [ai-npcs.md](ai-npcs.md) |
