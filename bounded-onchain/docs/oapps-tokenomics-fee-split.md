# Worked example: a 55/25/20 fee split

> The rates here are an example. For how OpenApps launches and their fees work, see
> [launch economics](../../openapps/docs/launch-economics.md).
> No live run on a real network has been recorded for this policy.

**What's in here / when to read this:** you launch a token on Meteora (see
[meteora-token-launch.md](meteora-token-launch.md)) and want to *route the trading fees
to more than two parties*: here 55% treasury, 25% creator, 20% platform. Meteora splits
a fee between two parties at most, so the split is written in Bounded policy. It also
shows a **keeper** (schedule → function → onchain write) and a **build allowance** (a
rolling spend cap).

The full policy is [examples/oapps-tokenomics/policy.json](../examples/oapps-tokenomics/policy.json).

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [The shape of the split](#the-shape-of-the-split) | - | L32-L40 |
| [The launch (`vaults`, `launch`, `pools`)](#the-launch-vaults-launch-pools) | - | L42-L63 |
| [The permissionless distribute (`distributions` + `distributionsPost`)](#the-permissionless-distribute-distributions--distributionspost) | - | L65-L89 |
| [The keeper / offchain schedule → function → onchain write](#the-keeper--offchain-schedule--function--onchain-write) | - | L91-L131 |
| [The build allowance / an enforced rolling cap](#the-build-allowance--an-enforced-rolling-cap) | - | L133-L151 |
| [ENFORCED vs TRUSTED vs NEEDS LIVE PROOF](#enforced-vs-trusted-vs-needs-live-proof) | - | L153-L164 |
| [Run it](#run-it) | - | L166-L170 |
<!-- toc:end -->

## The shape of the split

- The pool is created with the app's own `feepool` account as its **creator**, and the
  config gives the creator 100% of the trading fee, so every fee can be claimed into
  `feepool`. A partner share (`feeAccount`) would be stuck, because Bounded has no
  partner-side claim.
- A permissionless write claims into `feepool` and pays the three parties in one hook,
  by **fixed bps literals in policy**: `5500 / 2500 / 2000`.
- The same split runs before and after graduation; only the claim function changes.

## The launch (`vaults`, `launch`, `pools`)

`vaults` creates the two app accounts once, idempotently:

```json
"create": "@AccountPlugin.createAccount(\"treasury\") && @AccountPlugin.createAccount(\"feepool\")"
```

`launch` creates the config: creator share 100, settled fee 3%, DAMM fee 2%, market caps
30→85, supply 1e9 at 6 decimals, and an anti-snipe decay from 50% to 3% over 300 slots.
Every position is explained in
[meteora-token-launch.md → createMeteoraConfig](meteora-token-launch.md#createmeteoraconfig--the-launch-config).

```json
"create": "@DeFiPlugin.createMeteoraConfig(@const.CONFIG_ID, \"treasury\", 300, 100, 200, 50, 30, 85, 1000000000, 6, 0, \"treasury\", 5000, 300, 60, 300)"
```

`pools` mints the token and names `feepool` as the pool creator:

```json
"create": "@DeFiPlugin.createMeteoraVirtualPool(@const.CONFIG_ID, $tokenId, @newData.name, @newData.symbol, @newData.uri, {creator: \"feepool\"})"
```

## The permissionless distribute (`distributions` + `distributionsPost`)

```json
"distributions/$distId": {
  "onchain": true,
  "isPassthrough": true,
  "fields": { "amount": "UInt" },
  "rules": { "read": "true", "create": "@user.address != null", "update": "false", "delete": "false" },
  "hooks": {
    "onchain": {
      "create": "@DeFiPlugin.claimMeteoraPoolFees(\"feepool\", @DeFiPlugin.getMeteoraVirtualPoolAddress(@const.OAPP_MINT, @const.CONFIG_ID)) && @TokenPlugin.transfer(\"feepool\", \"treasury\", @TokenPlugin.SOL, @MathPlugin.mulDivFloor(@newData.amount, 5500, 10000)) && @TokenPlugin.transfer(\"feepool\", @const.CREATOR, @TokenPlugin.SOL, @MathPlugin.mulDivFloor(@newData.amount, 2500, 10000)) && @TokenPlugin.transfer(\"feepool\", @const.PLATFORM, @TokenPlugin.SOL, @MathPlugin.mulDivFloor(@newData.amount, 2000, 10000))"
    }
  }
}
```

- The recipients and the bps are fixed in policy: a caller cannot redirect a leg or
  change a share.
- Only `amount`, the lamports to split, comes from the caller. An amount above the
  account's balance fails on chain.
- Any signed-in wallet may run it, so a stalled keeper blocks nobody.

`distributionsPost` is the same write for the graduated pool: it claims with
`claimDammV2PoolFees("feepool", getDammV2PoolAddress(mint))` instead. `dammClaims`
also sweeps the reserved leftover with `withdrawLeftover`.

## The keeper / offchain schedule → function → onchain write

Because fees do not auto-sweep, something has to fire `distributions` on a
cadence. **A schedule cannot run directly on an onchain
collection** - a scheduled mutation needs a server signer, which an onchain
collection lacks, and the validator rejects `schedule` on `"onchain": true` (see
[hooks-scheduled-webhooks.md](../../bounded-backend/docs/hooks-scheduled-webhooks.md#hooksscheduled--schedule---recurring-jobs)).
So the keeper is **offchain heartbeat → Bounded function (`actAs` a signer) →
onchain write**:

```json
"heartbeat/$id": {
  "fields": { "lastTick": "UInt", "note": "String" },
  "rules": { "read": "true", "create": "@user.id != null", "update": "@user.id != null && get(/admins/@user.id) != null", "delete": "false" },
  "schedule": { "every": "5m", "run": "keeper" }
},
"functions": {
  "keeper": {
    "auth": "get(/admins/@user.id) != null",
    "entry": "keeper.js",
    "actAs": "AK5RcyBCHnMmiS9KN1RMPktVKpjeEZKMhV6oe6r7m9Hm"
  }
}
```

The function writes rows into the permissionless collections, so every write still
passes their rules:

```js
export default async function keeper(_args, ctx) {
  await ctx.bounded.set(`claims/cycle-${Date.now()}`, { note: 'keeper' });
  return true;
}
```

- **This write lands on Poofnet only.** On devnet and mainnet `ctx.bounded` holds no key,
  so the function must sign with a service keypair kept in a function secret
  ([game settlement](onchain.md#1-server-signed---composable-today)).
- The example only claims. Your keeper computes `amount` and writes `distributions`.
- The function's `auth` admits only `admins/$userId`, and only the founder or an existing
  admin can add to that list.

## The build allowance / an enforced rolling cap

To cap what the app spends on builds, keep an **append-only spend log** with a
`rollingSum` invariant:

```json
"builds/$buildId": {
  "fields": { "amount": "UInt" },
  "rules": { "read": "@user.id != null", "create": "@user.id != null", "update": "false", "delete": "false" },
  "invariants": [
    { "type": "rollingSum", "name": "build_allowance_cap", "field": "amount", "windowSeconds": 86400, "limit": "@const.BUILD_ALLOWANCE" }
  ]
}
```

- `update` and `delete` deny, so the log cannot be rewritten to hide spend.
- The sum of `amount` over any trailing 24 hours never exceeds `@const.BUILD_ALLOWANCE`.
  Fees do not raise it: set the constant yourself. See
  [invariants.md](../../bounded-backend/docs/invariants.md).

## ENFORCED vs TRUSTED vs NEEDS LIVE PROOF

- **ENFORCED (policy, every write):** who may trigger each write, the recipients and bps
  of the split, and the rolling build allowance.
- **TRUSTED:** the plugin bodies that build the transactions, and the caller's `amount`:
  the policy has no `conserve` invariant on the treasury.
- **NOT DERIVABLE:** a fee-attributed total per recipient. The claims return `true` even
  when nothing was claimed. See
  [meteora-token-launch.md → what the fee surface cannot tell you yet](meteora-token-launch.md#what-the-fee-surface-cannot-tell-you-yet-read-before-building-fee-accounting).
- **NEEDS LIVE PROOF:** that a live trade charges the expected fee, that migration
  triggers at `migrationMarketCap`, and that `withdrawLeftover` releases exactly
  `leftover`.

## Run it

The full reference policy is at
[examples/oapps-tokenomics/](../examples/oapps-tokenomics/) with a README. It is
reference-only: no `appId`, and it deploys nothing.
