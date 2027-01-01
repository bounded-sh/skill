# Onchain trading - Phoenix perps & DEX swaps (server-signed execution)

**What's in here / when to read this:** you want an app to actually *trade* onchain
- open/close a leveraged perp (long or short), swap one token for another (spot),
read live position size / mark price / unrealized PnL, and do it under **server
(service-key) custody** so the backend executes without a user signing each order.
This is the execution layer for trading agents, copy-trading, treasury/DCA bots,
and autonomous desks. For plain token movement and the onchain basics (protocols,
`onchain:true`, the eventual-consistency mirror, server-signed vs client-signed
settlement) read [onchain.md](onchain.md) first - this builds on it.

> Jupiter and Phoenix are unavailable on devnet.
> `DeFiPlugin.swap` and `getSwapQuote` use direct Meteora DAMM v2 pools on devnet; a completed submitted swap there is not yet proven.
> Source presence, Poofnet behavior, and local cloned-program tests are not live support evidence.

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [Current devnet status](#current-devnet-status) | - | L32-L41 |
| [The model: a plugin call in an onchain hook](#the-model-a-plugin-call-in-an-onchain-hook) | `source` - who holds the position (custody), Named escrow accounts - the third custody model (read this before pooling funds) | L43-L89 |
| [Phoenix perps - `@PhoenixPerpsPlugin`](#phoenix-perps---phoenixperpsplugin) | Minimal perp flow | L91-L148 |
| [DEX swaps - `@DeFiPlugin`](#dex-swaps---defiplugin) | `swapInMeteoraVirtualPool` minimum-output floor | L150-L194 |
| [Making it safe (the Bounded part)](#making-it-safe-the-bounded-part) | - | L196-L209 |
| [Reserve-at-open loss cap / making the enforced cap bind the *real* onchain loss](#reserve-at-open-loss-cap--making-the-enforced-cap-bind-the-real-onchain-loss) | What is ENFORCED vs what is trusted (state it honestly) | L211-L255 |
| [Notes & gotchas](#notes--gotchas) | - | L257-L261 |
<!-- toc:end -->

## Current devnet status

| Integration | Devnet support | Live verification |
|---|---|---|
| `DeFiPlugin.swap` and `getSwapQuote` via direct Meteora DAMM v2 | unverified | live quotes and unsigned simulations passed; a completed submitted swap is not established |
| Phoenix perps and reads | unsupported | not run |
| DFlow prediction order and KYC | unsupported | not run |
| Other Meteora, DAMM v2, and CP-AMM functions | unverified | no retained live proof |
| Pump.fun and PumpSwap | unverified | no retained live proof |
| Tensor | unverified | no retained live proof |

## The model: a plugin call in an onchain hook

A trade is a **document write** to an `"onchain": true` collection whose policy
declares a `hooks.onchain` plugin call. Bounded builds the
Solana transaction, the writer's wallet signs it, and the Bounded program signs for the
escrow PDA, which is the trading authority. Same mechanism as any other onchain hook.

```json
{
  "trades/$id": {
    "onchain": true,
    "fields": { "market": "String", "size": "UInt" },
    "rules": { "read": "true", "create": "@user.address != null", "update": "false", "delete": "false" },
    "hooks": {
      "onchain": { "create": "@PhoenixPerpsPlugin.placeLong(@contract.address, @newData.market, @newData.size)" }
    }
  }
}
```

### `source` - who holds the position (custody)

The first argument to every trading function is the **source** (the trading
authority / fund owner):

| `source` value | Custody model | Use for |
|---|---|---|
| `@contract.address` | **Server custody, ONE shared fund** - a program-ID sentinel that this built-in plugin resolves to the app escrow PDA - the app's single shared fund - under its server-signed contract. The backend trades autonomously; no user signature per order. | trading agents, desks, treasury/DCA bots, a single pooled fund |
| **any other string** (an account id) | **Server custody, ONE fund PER NAME** - the string is treated as a Bounded account id and resolved to its own named PDA. The program signs for it exactly as it does for the escrow. | per-market, per-launch, per-round, or per-tenant funds that must not share a balance |
| `@newData.source` (a user wallet) | The user's own wallet is the authority (client-signed path). | self-custody trading where the user signs |

### Named escrow accounts - the third custody model (read this before pooling funds)

With `@contract.address`, every market, launch or round in the app shares ONE balance.
With an account id per entity, each has its own program-signed PDA, and a hook for
entity A cannot name entity B's account. Decide before the first deposit lands.
The resolver rule, the create-and-fund hook, payouts and id hygiene are in
[custody and PDAs](custody-and-pdas.md).

An argument takes an account id only when that function's existing manifest description lists wallet,
`@contract.address`, and account-id forms, as `@TokenPlugin.transfer`, `@DeFiPlugin.createPool`,
`claimMeteoraPoolFees`, `claimDammV2PoolFees`, `swapInMeteoraVirtualPool`, and `closeCpAmmPosition` do.

For an **autonomous desk** (acts every cycle with no per-trade human gate),
`@contract.address` is the plugin-source syntax: the resolved escrow PDA is the fund, the backend is the
only writer, and access rules + invariants on the collection are the guardrails.
For the escrow's concrete public key, see [policy-primitives.md](policy-primitives.md#contractaddress-is-a-sentinel-not-the-escrow-address).

## Phoenix perps - `@PhoenixPerpsPlugin`

Phoenix is unsupported on current devnet.

Leveraged long/short on Phoenix. Collateral is **PhUSD** (bridge USDC ↔ PhUSD with
the ember calls). Sizes are in **base lots** of the market. `subaccountIndex`:
omit / `0` = cross-margin, `1`–`100` = isolated-margin subaccounts.

**Lifecycle / write functions** (used in `hooks.onchain`):

| Function | Signature | Does |
|---|---|---|
| `registerTrader` | `(source, subaccountIndex?)` | One-time: create the trader PDA after the source authority is Phoenix-onboarded. |
| `emberDeposit` | `(source, amount)` | Bridge USDC → PhUSD (collateral currency). |
| `emberWithdraw` | `(source, amount?)` | Bridge PhUSD → USDC; the whole balance when `amount` is omitted. |
| `depositFunds` | `(source, amount, subaccountIndex?)` | Deposit PhUSD collateral into the margin account. |
| `withdrawFunds` | `(source, amount?, subaccountIndex?)` | Withdraw collateral. |
| `placeLong` | `(source, market, sizeBaseLots, subaccountIndex?, slippageBps?)` | Open/add a **long**. |
| `placeShort` | `(source, market, sizeBaseLots, subaccountIndex?, slippageBps?)` | Open/add a **short**. |
| `closePosition` | `(source, market, sizeBaseLots, side, subaccountIndex?, slippageBps?)` | Reduce/close. `side`: `1` = close a long (ask), `0` = close a short (bid). |
| `transferToIsolated` | `(source, amount, subaccountIndex)` | Move collateral cross → isolated. |
| `transferToCross` | `(source, subaccountIndex)` | Sweep collateral isolated → cross. |
| `syncParentToChild` | `(source, subaccountIndex)` | Copy capabilities to an isolated subaccount (run before its first deposit). |

**Read functions** (live position state - for monitors, sizing, stop/target logic):

| Function | Signature | Returns |
|---|---|---|
| `getMarkPrice` | `(market)` | Current mark price. |
| `getPositionSize` | `(source, market, subaccountIndex?)` | Open size (signed: + long / − short). |
| `getUnrealizedPnl` | `(source, subaccountIndex?)` | Live unrealized PnL of the whole subaccount. |
| `getCollateralBalance` | `(source, subaccountIndex?)` | Deposited collateral. |
| `getPortfolioValue` | `(source, subaccountIndex?)` | Collateral + unrealized PnL. |
| `hasPosition` | `(source, market, subaccountIndex?)` | Bool. |
| `isRegistered` | `(source, subaccountIndex?)` | Bool - trader PDA exists. |

There is no `getPhUSDBalance` function in the current manifest or compiler catalog.

> On Poofnet, Phoenix registration and onboarding are simulated.
> On live Solana, Phoenix onboarding is a separate prerequisite for each new authority, including a new app escrow PDA.
> Use Phoenix's current [build/send registration flow](https://docs.phoenix.trade/sdk/register); `registerTrader` cannot auto-whitelist an authority.

> `market` is a Phoenix **market address** (e.g. the SOL market
> `71Si24E4uc3oCaPbPZTozC1ptSNNqygjjebxSmErSsC2`). "Leverage" is expressed as
> position size relative to deposited collateral - size big vs collateral = more
> leverage; the margin account enforces maintenance.

### Minimal perp flow

```
registerTrader(@contract.address)
emberDeposit(@contract.address, <usdc>)         // → PhUSD
depositFunds(@contract.address, <phusd>)         // collateral in
placeLong(@contract.address, "<market>", <lots>) // open
  … monitor getUnrealizedPnl / getMarkPrice …
closePosition(@contract.address, "<market>", <lots>, 1)  // close the long
withdrawFunds(@contract.address, <phusd>)
```

## DEX swaps - `@DeFiPlugin`

Spot swaps and liquidity (Meteora / cp-AMM pools), incl. tokenized assets.
`swap` and `getSwapQuote` retain their existing API and use Jupiter on mainnet.
On devnet, the implementation selects an executable direct Meteora DAMM v2 pool for the exact input and output mint pair.

| Function | Signature | Does |
|---|---|---|
| `swap` | `(source, tokenInMint, tokenOutMint, amountIn, slippageBps?)` | Exact-input spot swap; default slippage is 500 basis points. |
| `getSwapQuote` | `(tokenInMint, tokenOutMint, amountIn)` | Offchain-only expected output in the output token's smallest units; devnet quotes include Token-2022 transfer fees. |
| `getMeteoraSwapQuote` | `(tokenMintAddress, tokenToSwapInMintAddress, tokenAmount)` | Quote against a Meteora pool. **Offchain-only** - the compiler rejects it inside an onchain hook. |
| `swapInMeteoraVirtualPool` | `(source, poolTokenMint, tokenMint, amount, minimumAmountOut?, slippageBps?)` | Swap against a Meteora virtual pool, with a minimum-output floor (see below). |
| `createPool` / `createMeteoraVirtualPool` | [full contracts](plugins/DeFiPlugin.md) | Create liquidity pools; `source` follows the uniform custody rule, so a per-entity account id gives each launch its own pot. |
| `createCpAmmPosition` / `addCpAmmLiquidity` / `removeCpAmmLiquidity` / `lockCpAmmPosition` / `closeCpAmmPosition` | [full contracts](plugins/DeFiPlugin.md) | cp-AMM position lifecycle; `source`/`owner` follows the uniform custody rule. |
| `getMeteoraVirtualPoolAddress` / `getDammV2PoolAddress` / `getCpAmmPoolAddress` | [full contracts](plugins/DeFiPlugin.md) | Resolve the corresponding pool address. |

`@TokenPlugin.SOL` is the native-token alias.
`@TokenPlugin.USDC` resolves to devnet USDC for `solana_devnet` and `realtime_devnet`, and to mainnet USDC for mainnet.
Use that network's USDC mint or an app-owned devnet mint with liquidity for the exact pair you intend to trade.

### `swapInMeteoraVirtualPool` minimum-output floor

```
@DeFiPlugin.swapInMeteoraVirtualPool(source, poolTokenMint, tokenMint, amount, minimumAmountOut?, slippageBps?) -> Bool
```

`minimumAmountOut` is the **minimum output in the output token's smallest units**: the swap reverts when the pool would return less, and a zero floor is refused on a value-bearing swap.
When you omit it, the transaction builder quotes the pool and binds a floor `slippageBps` below that quote (default 500, 5%), so a price already moved when the transaction is built moves the floor too.
Prefer your own floor: `@DeFiPlugin.getMeteoraSwapQuote` is offchain-only, so quote in a function or on the client, subtract your own slippage, write the resulting minimum as a document field, and have `rules` constrain it (for example `@newData.minOut > 0`) before the hook passes `@newData.minOut` through.
On devnet and mainnet today the curve must be paired with SOL; another quote needs runtime v13.

Two limits worth knowing before you design around it:

- **There is no deadline parameter.** A stale queued write cannot be time-bounded at the swap; bound it in policy instead (for example, reject a write whose `@newData.quotedAt` is older than N seconds against `@time.now`).
- **The swap returns `Bool`, not the output amount.** A successful call tells you the floor was met, not what you received. Read the resulting balance (or the mirror) afterwards if you need the figure.

```json
"hooks": { "onchain": { "create":
  "@DeFiPlugin.swap(@contract.address, @TokenPlugin.SOL, @const.APP_DEVNET_MINT, @newData.amountIn)" } }
```

The direct devnet route requires DAMM v2 liquidity for the exact mint pair; it does not fall back to Jupiter, DBC bonding curves, or DLMM pools.
The transaction builder derives the minimum output from slippage and Token-2022 transfer fees.
The runtime preserves source-account authorization and validates the instruction before the DAMM CPI enforces that floor; it does not independently derive an economic price floor.
Collection rules still decide who may trade and which assets and amounts may be spent.

## Making it safe (the Bounded part)

Plugin **bodies are trusted** (they build the Solana tx), but everything *around*
the trade is governed by the collection's rules - that's where you put the guardrails:

- **Who can trade** → `rules.create` (owner-only; the desk's backend identity for an autonomous desk).
- **What/where** → `rules` + field validation on `market`, `side`, `size` (e.g. only whitelisted markets, `size <= cap`).
- **Loss / spend ceilings** → a `rollingSum` cap (rolling-24h daily-loss) on a
  per-desk loss collection, so the desk stops trading at the cap. The naive version
  caps *realized-loss rows the code writes at close* - which only binds losses your
  code chooses to record, not the real onchain outcome. The robust version is the
  **reserve-at-open** pattern below, which makes the enforced cap bind the realized
  onchain loss as an upper bound. See [invariants.md](../../bounded-backend/docs/invariants.md#onchain-coverage)
  for what the invariants reach onchain.

## Reserve-at-open loss cap / making the enforced cap bind the *real* onchain loss

A `rollingSum` daily-loss cap is only as honest as the rows fed into it. If a loss row
is written *after* a trade settles, a crashed or skipped writeback produces a real loss
that never reaches the capped window.

Reserve the worst case at OPEN instead. For an **isolated-margin** perp (Phoenix
subaccount `1`–`100`), the committed margin is the most the position can lose. So the
write that opens the position also appends one row reserving exactly that margin, in the
same `setMany`. A reservation over the cap fails the whole batch, including the order.

Both collections must be `onchain: true`: a batch cannot mix an onchain path with an
offchain one ([onchain.md](onchain.md#onchain-and-offchain-collections-coexist-and-the-0xbc4-gotcha)).

```json
{
  "desks/$deskId/lossReservations/$positionId": {
    "description": "Reserve-at-open loss cap. Opening a position appends its isolated margin here; the rolling 24h cap rejects any open that would breach the daily-loss cap.",
    "onchain": true,
    "fields": { "reservedMicro": "UInt!" },
    "rules": {
      "read":   "true",
      "create": "@user.address != null && get(/desks/$deskId).owner == @user.address",
      "update": "false", "delete": "false"
    },
    "invariants": [
      { "type": "rollingSum", "name": "reserved_daily_loss_cap", "onchain": "onchainSupported",
        "field": "reservedMicro", "windowSeconds": 86400, "limit": 500000, "scopeVariable": "$deskId" }
    ]
  }
}
```

The create rule of the position collection must require the reservation, for example
`getAfter(/desks/$deskId/lossReservations/$positionId).reservedMicro == @newData.marginMicro`,
and its hook must move exactly `marginMicro` into the isolated subaccount. Without that
rule a position can open with no reservation. A reservation leaves the window 24 hours
after it is written; closing a position early does not free it.

### What is ENFORCED vs what is trusted (state it honestly)

- **ENFORCED (policy, every write):** the 24h sum of *reserved* loss per desk never
  exceeds the cap, and an over-cap open fails before the order exists.
- **TRUSTED (outside the policy):** the plugin bodies that build and send the order, and
  Phoenix liquidating an isolated position before it loses more than its margin.

## Notes & gotchas

- **Eventual consistency:** confirm the transaction first, then poll the expected Bounded postcondition with a bounded deadline.
  The Phoenix read helpers are offchain-only source functions and are currently unsupported on devnet.
- **Collateral currency is PhUSD** for Phoenix; bridge with `emberDeposit`/`emberWithdraw`.
