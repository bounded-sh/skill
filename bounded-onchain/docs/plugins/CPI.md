<!-- GENERATED FILE. Do not hand-edit.
     Source: bounded-onchain/data/plugin-catalog.json (extracted from bounded-monorepo manifests).
     Prose: bounded-onchain/docs/plugins/_fragments/.
     Regenerate: node scripts/generate-plugin-catalog.mjs -->

# `@CPI`

Descriptor-bound CPI calls (memo, lamports, Kamino, DLMM, Raydium, PumpSwap, Phoenix stop losses and take profits, stake pools).

Argument descriptions and signer markers below are copied from the existing monorepo manifest. `-` under `Signer in manifest` means undeclared, not confirmed non-signing.

## Descriptor lane

`@CPI.*` calls are descriptor-bound: the deploy binds program id, account schema, and attested instruction bytes, so policy code cannot vary the shape. They require attested transaction data, which exists only in `hooks.onchain` execution. Custody of the `source` argument varies per descriptor - `memoNote`/`transferLamports` follow the uniform three-form rule, while the Kamino family is wallet-only (the obligation owner).

## Transactional

Use the per-function `Callable from` line below. A `false` return or thrown error in a hook aborts the entire write.

### `CPI.createAssociatedTokenAccount`

```
@CPI.createAssociatedTokenAccount(source, owner, mint, tokenProgram) - creates owner's associated token account for mint when it does not exist yet (idempotent). The source signs and pays its rent. Use it for a mint created earlier in the same hook, such as the LP mint of a pool that @CPI.pumpMigrateV2 just opened; tokenProgram is the program that owns the mint.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | **yes** | Funded wallet that pays the account's rent; it must sign the transaction. |
| `owner` | address | yes | - | The account's owner: a wallet, @contract.address, or a named account. |
| `mint` | address | yes | - | The token mint. |
| `tokenProgram` | address | yes | - | The token program that owns the mint (classic SPL Token or Token-2022). |

### `CPI.dlmmSwap`

```
@CPI.dlmmSwap(source, lbPair, reserveX, reserveY, inputMint, outputMint, oracle, amountIn, minAmountOut) - swaps through a Meteora DLMM pair. `minAmountOut` is required slippage protection. The bin arrays the trade crosses are resolved automatically from a live quote. Classic SPL mints only; Token-2022 pairs are unsupported in v1.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | - | Who signs and owns the token accounts: wallet, @contract.address escrow, or named account. |
| `lbPair` | address | yes | - | The DLMM pair account. |
| `reserveX` | address | yes | - | Pair reserve for token X. |
| `reserveY` | address | yes | - | Pair reserve for token Y. |
| `inputMint` | address | yes | - | Mint being sold. |
| `outputMint` | address | yes | - | Mint being bought. |
| `oracle` | address | yes | - | The pair's oracle account. |
| `amountIn` | u64 | yes | - | Exact input amount, in base units. |
| `minAmountOut` | u64 | yes | - | Minimum output to accept; the swap fails below this. |

### `CPI.kaminoBorrow`

```
@CPI.kaminoBorrow(sourceAddress, obligationId, lendingMarket, borrowReserve, reserveLiquidityMint, reserveSourceLiquidity, borrowReserveLiquidityFeeReceiver, obligationFarmUserState, reserveFarmState, liquidityAmount) - borrows liquidityAmount (token base units) against the obligation's collateral (borrowObligationLiquidityV2); the borrowed tokens land in source's ATA (created if missing). Chain refresh prefixes for ALL open reserves in the SAME hook: @CPI.kaminoRefreshReserve(depositReserve...) && @CPI.kaminoRefreshReserve(borrowReserve...) && @CPI.kaminoRefreshObligation(...) && @CPI.kaminoBorrow(...). Bind vault/fee accounts via @const from the reserve's on-chain state. No debt farm: pass the KLend program id for both farm args. Referred users (obligations carrying a referrer) are unsupported in v1.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | string | yes | **yes** | The borrowing wallet (obligation owner) |
| `obligationId` | number | yes | - | u8 obligation id used at init |
| `lendingMarket` | string | yes | - | Lending market address (bind via @const) |
| `borrowReserve` | string | yes | - | Borrow reserve address (bind via @const) |
| `reserveLiquidityMint` | string | yes | - | The borrow reserve's liquidity token mint |
| `reserveSourceLiquidity` | string | yes | - | The borrow reserve's liquidity supply vault (from reserve state) |
| `borrowReserveLiquidityFeeReceiver` | string | yes | - | The borrow reserve's fee receiver vault (from reserve state) |
| `obligationFarmUserState` | string | yes | - | Obligation debt-farm user state, or the KLend program id when the reserve has no debt farm |
| `reserveFarmState` | string | yes | - | Reserve debt farm state, or the KLend program id when the reserve has no debt farm |
| `liquidityAmount` | number | yes | - | Borrow amount in token base units |

### `CPI.kaminoDeposit`

```
@CPI.kaminoDeposit(sourceAddress, obligationId, lendingMarket, reserve, reserveLiquidityMint, reserveLiquiditySupply, reserveCollateralMint, reserveDestinationDepositCollateral, obligationFarmUserState, reserveFarmState, liquidityAmount) - deposits liquidityAmount (token base units) into a Kamino reserve as obligation collateral (depositReserveLiquidityAndObligationCollateralV2). Chain refresh prefixes in the SAME hook: @CPI.kaminoRefreshReserve(...) && @CPI.kaminoRefreshObligation(...) && @CPI.kaminoDeposit(...). Bind the per-reserve vault accounts via @const from the reserve's on-chain state (they are NOT derivable - old and new reserves use different seed schemes). If the reserve has no collateral farm, pass the KLend program id for BOTH farm args; farmed reserves need an initialized obligation farm state (created outside this set) - v1 targets farmless reserves. The user must already hold the SPL token (wrapped SOL for the SOL reserve - no wrap step is performed). Token-2022 reserves are unsupported (token programs pinned to classic SPL).
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | string | yes | **yes** | The depositing wallet (obligation owner) |
| `obligationId` | number | yes | - | u8 obligation id used at init |
| `lendingMarket` | string | yes | - | Lending market address (bind via @const) |
| `reserve` | string | yes | - | Deposit reserve address (bind via @const) |
| `reserveLiquidityMint` | string | yes | - | The reserve's liquidity token mint |
| `reserveLiquiditySupply` | string | yes | - | The reserve's liquidity supply vault (from reserve state) |
| `reserveCollateralMint` | string | yes | - | The reserve's collateral (cToken) mint (from reserve state) |
| `reserveDestinationDepositCollateral` | string | yes | - | The reserve's collateral supply vault (from reserve state) |
| `obligationFarmUserState` | string | yes | - | Obligation farm user state, or the KLend program id when the reserve has no collateral farm |
| `reserveFarmState` | string | yes | - | Reserve collateral farm state, or the KLend program id when the reserve has no collateral farm |
| `liquidityAmount` | number | yes | - | Deposit amount in token base units |

### `CPI.kaminoInitObligation`

```
@CPI.kaminoInitObligation(sourceAddress, obligationId, lendingMarket) - creates a VANILLA Kamino obligation (tag 0) for source on the given lending market (bind lendingMarket via @const, e.g. Main Market 7u3HeHxYDLhnCoErrtycNokbQYbWGzLs6JSDqGAv5PfF). obligationId is a u8 (0-255) so one wallet can hold several obligations; use 0 unless you need more. Requires @CPI.kaminoInitUserMetadata to have run for source. First-deposit chain: @CPI.kaminoInitUserMetadata(...) && @CPI.kaminoInitObligation(...) && @CPI.kaminoRefreshReserve(...) && @CPI.kaminoRefreshObligation(...) && @CPI.kaminoDeposit(...).
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | string | yes | **yes** | The obligation owner wallet |
| `obligationId` | number | yes | - | u8 obligation id (0-255); 0 for the default obligation |
| `lendingMarket` | string | yes | - | Kamino lending market address (bind via @const) |

### `CPI.kaminoInitUserMetadata`

```
@CPI.kaminoInitUserMetadata(sourceAddress, userLookupTable) - one-time Kamino Lend onboarding: creates the user_metadata PDA for source (fails if it already exists). Pass the System program id (11111111111111111111111111111111) as userLookupTable unless the user has a dedicated Kamino lookup table. Run before @CPI.kaminoInitObligation. Referrals are not supported (referrer metadata is passed as Kamino's None sentinel).
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | string | yes | **yes** | The wallet onboarding to Kamino Lend (owner + fee payer identity) |
| `userLookupTable` | string | yes | - | User lookup table address; pass 11111111111111111111111111111111 when none exists |

### `CPI.kaminoRefreshObligation`

```
@CPI.kaminoRefreshObligation(sourceAddress, obligationId, lendingMarket) - refreshes an obligation of ANY shape. The open reserves are resolved automatically from live state, including the effect of Kamino mutations earlier in the same transaction, so the three former fixed shapes (Empty/Deposited/full) are gone. Refresh each reserve first: @CPI.kaminoRefreshReserve(...) && @CPI.kaminoRefreshObligation(...) && @CPI.kaminoDeposit(...).
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `sourceAddress` | string | yes | - | The obligation owner: wallet, @contract.address escrow, or named account. |
| `obligationId` | number | yes | - | u8 obligation index for this owner/market (use 0 unless you hold several). |
| `lendingMarket` | string | yes | - | The Kamino lending market, bound via @const. |

### `CPI.kaminoRefreshReserve`

```
@CPI.kaminoRefreshReserve(sourceAddress, reserve, lendingMarket, pythOracle, switchboardPriceOracle, switchboardTwapOracle, scopePrices) - refreshes a reserve's accrued interest + oracle price; Kamino requires it in the same slot before deposit/borrow/withdraw. Chain it as a prefix, e.g. deposit hook = @CPI.kaminoRefreshReserve(...) && @CPI.kaminoRefreshObligation(...) && @CPI.kaminoDeposit(...). Bind the reserve's oracle accounts via @const from its on-chain config; for every unused oracle slot pass the KLend program id KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD (Kamino's None sentinel - most mainnet reserves price via scopePrices only). source is required by the CPI framework but unused by the instruction.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | string | yes | **yes** | The acting wallet (framework source; not an instruction account) |
| `reserve` | string | yes | - | Reserve address to refresh (bind via @const) |
| `lendingMarket` | string | yes | - | Lending market the reserve belongs to (bind via @const) |
| `pythOracle` | string | yes | - | Pyth price account, or the KLend program id if unused |
| `switchboardPriceOracle` | string | yes | - | Switchboard price aggregator, or the KLend program id if unused |
| `switchboardTwapOracle` | string | yes | - | Switchboard TWAP aggregator, or the KLend program id if unused |
| `scopePrices` | string | yes | - | Scope prices account (most reserves), or the KLend program id if unused |

### `CPI.kaminoRepay`

```
@CPI.kaminoRepay(sourceAddress, obligationId, lendingMarket, repayReserve, reserveLiquidityMint, reserveDestinationLiquidity, obligationFarmUserState, reserveFarmState, liquidityAmount) - repays obligation debt from source's ATA (repayObligationLiquidityV2; the V1 instruction rejects CPI callers). Pass 18446744073709551615 (u64 max) as liquidityAmount to repay the full debt. Kamino does not require refresh prefixes for repay, but a following withdraw in the same hook does: repay-and-withdraw = @CPI.kaminoRepay(...) && @CPI.kaminoRefreshReserve(...) && @CPI.kaminoRefreshObligation(...) && @CPI.kaminoWithdraw(...). No debt farm: pass the KLend program id for both farm args.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | string | yes | **yes** | The repaying wallet (obligation owner) |
| `obligationId` | number | yes | - | u8 obligation id used at init |
| `lendingMarket` | string | yes | - | Lending market address (bind via @const) |
| `repayReserve` | string | yes | - | Reserve whose debt is being repaid (bind via @const) |
| `reserveLiquidityMint` | string | yes | - | The repay reserve's liquidity token mint |
| `reserveDestinationLiquidity` | string | yes | - | The repay reserve's liquidity supply vault (from reserve state) |
| `obligationFarmUserState` | string | yes | - | Obligation debt-farm user state, or the KLend program id when the reserve has no debt farm |
| `reserveFarmState` | string | yes | - | Reserve debt farm state, or the KLend program id when the reserve has no debt farm |
| `liquidityAmount` | number | yes | - | Repay amount in token base units; u64 max repays everything |

### `CPI.kaminoWithdraw`

```
@CPI.kaminoWithdraw(sourceAddress, obligationId, lendingMarket, withdrawReserve, reserveLiquidityMint, reserveSourceCollateral, reserveCollateralMint, reserveLiquiditySupply, obligationFarmUserState, reserveFarmState, collateralAmount) - withdraws obligation collateral and redeems it for the underlying token into source's ATA (withdrawObligationCollateralAndRedeemReserveCollateralV2; the V1 instruction rejects CPI callers). collateralAmount is in COLLATERAL (cToken) units; pass 18446744073709551615 (u64 max) to withdraw everything the LTV allows. Chain refresh prefixes for ALL open reserves in the SAME hook: @CPI.kaminoRefreshReserve(...) && @CPI.kaminoRefreshObligation(...) && @CPI.kaminoWithdraw(...). No collateral farm: pass the KLend program id for both farm args.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | string | yes | **yes** | The withdrawing wallet (obligation owner) |
| `obligationId` | number | yes | - | u8 obligation id used at init |
| `lendingMarket` | string | yes | - | Lending market address (bind via @const) |
| `withdrawReserve` | string | yes | - | Reserve collateral is withdrawn from (bind via @const) |
| `reserveLiquidityMint` | string | yes | - | The withdraw reserve's liquidity token mint |
| `reserveSourceCollateral` | string | yes | - | The reserve's collateral supply vault (from reserve state) |
| `reserveCollateralMint` | string | yes | - | The reserve's collateral (cToken) mint (from reserve state) |
| `reserveLiquiditySupply` | string | yes | - | The reserve's liquidity supply vault (from reserve state) |
| `obligationFarmUserState` | string | yes | - | Obligation collateral-farm user state, or the KLend program id when the reserve has no collateral farm |
| `reserveFarmState` | string | yes | - | Reserve collateral farm state, or the KLend program id when the reserve has no collateral farm |
| `collateralAmount` | number | yes | - | Withdraw amount in collateral (cToken) base units; u64 max withdraws all |

### `CPI.memoNote`

```
@CPI.memoNote(sourceAddress, note) - writes `note` to the SPL Memo program, signed by source (wallet, @contract.address escrow, or named account)
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | string | yes | **yes** | The address attesting the memo: a wallet, @contract.address for the app escrow, or an account id (a named app PDA; see the custody guide) |
| `note` | string | yes | - | UTF-8 memo text recorded on-chain |

### `CPI.phoenixCancelStopLoss`

```
@CPI.phoenixCancelStopLoss(source, market, isLong, subaccountIndex) - removes the source's Phoenix stop loss for that direction in market. Only a write paid by the payer that funded the stop account can cancel (Phoenix refuses any other payer). When neither a stop loss nor a take profit is left on the market, the stop account closes and its rent returns to that payer.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | **yes** | The Phoenix trader's authority: wallet, app escrow, or named account. |
| `market` | address | yes | - | The Phoenix market (orderbook) account. |
| `isLong` | boolean | yes | - | The stop to remove: true for a long's, false for a short's. |
| `subaccountIndex` | number | yes | - | Phoenix subaccount index; 0 for the cross-margin account. |

### `CPI.phoenixCancelTakeProfit`

```
@CPI.phoenixCancelTakeProfit(source, market, isLong, subaccountIndex) - removes the source's Phoenix take profit for that direction in market, leaving its stop loss in place. Only a write paid by the payer that funded the stop account can cancel (Phoenix refuses any other payer). When neither a take profit nor a stop loss is left on the market, the stop account closes and its rent returns to that payer.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | **yes** | The Phoenix trader's authority: wallet, app escrow, or named account. |
| `market` | address | yes | - | The Phoenix market (orderbook) account. |
| `isLong` | boolean | yes | - | The take profit to remove: true for a long's, false for a short's. |
| `subaccountIndex` | number | yes | - | Phoenix subaccount index; 0 for the cross-margin account. |

### `CPI.phoenixPlaceStopLoss`

```
@CPI.phoenixPlaceStopLoss(source, market, triggerPrice, executionPrice, isLong, subaccountIndex) - puts a Phoenix stop loss on the source's whole open position in market (Phoenix refuses one with no position, or on the wrong side of it). When the mark price reaches triggerPrice, Phoenix's keeper closes the position with an IOC order filled at executionPrice or better (below the trigger for a long, above it for a short). Prices are Phoenix ticks: USD price x 1,000,000 / (tickSize x 10^baseLotsDecimals) from the market's exchange config (SOL: 100 ticks per dollar). isLong is true to protect a long, false for a short. Placing again replaces that direction's stop. Closing the position does not remove the stop; cancel it with @CPI.phoenixCancelStopLoss. The stop account's rent returns to the payer that funded it once neither a stop loss nor a take profit is left.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | **yes** | The Phoenix trader's authority: wallet, app escrow, or named account. |
| `market` | address | yes | - | The Phoenix market (orderbook) account. |
| `triggerPrice` | number | yes | - | Mark price in ticks at which the stop fires. |
| `executionPrice` | number | yes | - | Worst fill price in ticks; the close fails rather than fill past it. |
| `isLong` | boolean | yes | - | true for a long (fires as the price falls), false for a short (fires as it rises). |
| `subaccountIndex` | number | yes | - | Phoenix subaccount index; 0 for the cross-margin account. |

### `CPI.phoenixPlaceTakeProfit`

```
@CPI.phoenixPlaceTakeProfit(source, market, triggerPrice, executionPrice, isLong, subaccountIndex) - puts a Phoenix take profit on the source's whole open position in market (Phoenix refuses one with no position, or on the wrong side of it). When the mark price reaches triggerPrice (above the price for a long, below it for a short), Phoenix's keeper closes the position with an IOC order filled at executionPrice or better. Prices are Phoenix ticks: USD price x 1,000,000 / (tickSize x 10^baseLotsDecimals) from the market's exchange config (SOL: 100 ticks per dollar). isLong is true for a long's take profit, false for a short's. It sits beside the position's stop loss in the same stop account (one rent, paid by the payer that first funded it); placing again replaces only the take profit. Phoenix checks neither price against the market. When the stop loss fires, or the position closes, the take profit stays set but can never fire on a later position (and the same for a stop loss left by a take profit); the next take profit on that side replaces it, and @CPI.phoenixCancelTakeProfit removes it.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | **yes** | The Phoenix trader's authority: wallet, app escrow, or named account. |
| `market` | address | yes | - | The Phoenix market (orderbook) account. |
| `triggerPrice` | number | yes | - | Mark price in ticks at which the take profit fires. |
| `executionPrice` | number | yes | - | Worst fill price in ticks; the close fails rather than fill past it. |
| `isLong` | boolean | yes | - | true for a long (fires as the price rises), false for a short (fires as it falls). |
| `subaccountIndex` | number | yes | - | Phoenix subaccount index; 0 for the cross-margin account. |

### `CPI.pumpMigrateV2`

```
@CPI.pumpMigrateV2(source, mint, quoteMint) - opens the PumpSwap pool of a pump coin whose token-paired bonding curve is complete (pump's permissionless migrate_v2). The source signs and pays the new pool's rent, so it must be a funded wallet. A coin whose pool is already open is left as it is; an incomplete curve fails.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | **yes** | Funded wallet that pays the pool's rent; it must sign the transaction. |
| `mint` | address | yes | - | The pump coin's mint. |
| `quoteMint` | address | yes | - | The curve's quote mint, for example USDC. |

### `CPI.pumpSwapDeposit`

```
@CPI.pumpSwapDeposit(source, pool, baseMint, quoteMint, lpMint, lpTokenAmountOut, maxBaseAmountIn, maxQuoteAmountIn) - adds liquidity to a PumpSwap pool of any quote token (SOL-paired pools also have @PumpFunPlugin.pumpswapDeposit). Mints exactly lpTokenAmountOut LP tokens to the source and takes the matching share of both sides, failing above either maximum. Derive pool and lpMint with @Solana.pda when a writer must not choose them. The source's LP token account (Token-2022) must exist: create it first with @CPI.createAssociatedTokenAccount, in the same hook when the pool opens in the same transaction.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | **yes** | Liquidity provider: wallet, app escrow, or named account. |
| `pool` | address | yes | - | The PumpSwap pool account. |
| `baseMint` | address | yes | - | The pool's base token mint (the coin). |
| `quoteMint` | address | yes | - | The pool's quote token mint, for example USDC. |
| `lpMint` | address | yes | - | The pool's LP token mint. |
| `lpTokenAmountOut` | number | yes | - | LP tokens to mint, in the units of the pool's lp_supply. |
| `maxBaseAmountIn` | number | yes | - | Most base tokens to spend; the deposit fails above this. |
| `maxQuoteAmountIn` | number | yes | - | Most quote tokens to spend; the deposit fails above this. |

### `CPI.pumpSwapWithdraw`

```
@CPI.pumpSwapWithdraw(source, pool, baseMint, quoteMint, lpMint, lpTokenAmountIn, minBaseAmountOut, minQuoteAmountOut) - takes liquidity out of a PumpSwap pool of any quote token (SOL-paired pools also have @PumpFunPlugin.pumpswapWithdraw). Burns exactly lpTokenAmountIn of the source's LP tokens and pays it that share of both vaults, failing below either minimum; the quote side is slightly under its share when the pool holds virtual quote reserves. Derive pool and lpMint with @Solana.pda when a writer must not choose them.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | **yes** | Liquidity provider holding the LP tokens: wallet, app escrow, or named account. |
| `pool` | address | yes | - | The PumpSwap pool account. |
| `baseMint` | address | yes | - | The pool's base token mint (the coin). |
| `quoteMint` | address | yes | - | The pool's quote token mint, for example USDC. |
| `lpMint` | address | yes | - | The pool's LP token mint. |
| `lpTokenAmountIn` | number | yes | - | LP tokens to burn, in the units of the pool's lp_supply. |
| `minBaseAmountOut` | number | yes | - | Fewest base tokens to receive; the withdraw fails below this. |
| `minQuoteAmountOut` | number | yes | - | Fewest quote tokens to receive; the withdraw fails below this. |

### `CPI.raydiumDeposit`

```
@CPI.raydiumDeposit(source, poolState, token0Vault, token1Vault, vault0Mint, vault1Mint, lpMint, lpTokenAmount, maximumToken0Amount, maximumToken1Amount) - mints `lpTokenAmount` LP tokens, spending at most the two maximum amounts. Both maximums are required slippage protection.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | - | Liquidity provider: wallet, @contract.address escrow, or named account. |
| `poolState` | address | yes | - | The pool state account. |
| `token0Vault` | address | yes | - | Pool vault for token 0. |
| `token1Vault` | address | yes | - | Pool vault for token 1. |
| `vault0Mint` | address | yes | - | Mint of token 0. |
| `vault1Mint` | address | yes | - | Mint of token 1. |
| `lpMint` | address | yes | - | The pool's LP token mint. |
| `lpTokenAmount` | u64 | yes | - | LP tokens to mint. |
| `maximumToken0Amount` | u64 | yes | - | Most token 0 to spend; the deposit fails above this. |
| `maximumToken1Amount` | u64 | yes | - | Most token 1 to spend; the deposit fails above this. |

### `CPI.raydiumSwapBaseInput`

```
@CPI.raydiumSwapBaseInput(source, ammConfig, poolState, inputVault, outputVault, inputMint, outputMint, observationState, amountIn, minimumAmountOut) - swaps an exact input amount through a Raydium CPMM pool. `minimumAmountOut` is required slippage protection. Input and output token accounts are the source's ATAs for each mint; both classic SPL and Token-2022 mints work, including mixed pools.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | - | Who signs and owns the token accounts: wallet, @contract.address escrow, or named account. |
| `ammConfig` | address | yes | - | The pool's AMM config account. |
| `poolState` | address | yes | - | The pool state account. |
| `inputVault` | address | yes | - | Pool vault holding the input mint. |
| `outputVault` | address | yes | - | Pool vault holding the output mint. |
| `inputMint` | address | yes | - | Mint being sold. |
| `outputMint` | address | yes | - | Mint being bought. |
| `observationState` | address | yes | - | The pool's oracle observation account. |
| `amountIn` | u64 | yes | - | Exact input amount, in base units. |
| `minimumAmountOut` | u64 | yes | - | Minimum output to accept; the swap fails below this. |

### `CPI.raydiumWithdraw`

```
@CPI.raydiumWithdraw(source, poolState, token0Vault, token1Vault, vault0Mint, vault1Mint, lpMint, lpTokenAmount, minimumToken0Amount, minimumToken1Amount) - burns `lpTokenAmount` LP tokens for the underlying pair. Both minimums are required slippage protection.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | - | Liquidity provider: wallet, @contract.address escrow, or named account. |
| `poolState` | address | yes | - | The pool state account. |
| `token0Vault` | address | yes | - | Pool vault for token 0. |
| `token1Vault` | address | yes | - | Pool vault for token 1. |
| `vault0Mint` | address | yes | - | Mint of token 0. |
| `vault1Mint` | address | yes | - | Mint of token 1. |
| `lpMint` | address | yes | - | The pool's LP token mint. |
| `lpTokenAmount` | u64 | yes | - | LP tokens to burn. |
| `minimumToken0Amount` | u64 | yes | - | Least token 0 to accept; the withdraw fails below this. |
| `minimumToken1Amount` | u64 | yes | - | Least token 1 to accept; the withdraw fails below this. |

### `CPI.stakePoolDepositSol`

```
@CPI.stakePoolDepositSol(source, stakePool, reserveStake, poolMint, managerFeeAccount, referralFeeAccount, lamports, minimumPoolTokensOut) - deposits SOL into any SPL stake pool and receives that pool's tokens. `minimumPoolTokensOut` is required slippage protection. Pools configuring a SOL deposit authority are unsupported.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | - | Who provides the lamports: wallet, @contract.address escrow, or named account. |
| `stakePool` | address | yes | - | The stake pool account. |
| `reserveStake` | address | yes | - | The pool's reserve stake account. |
| `poolMint` | address | yes | - | The pool token mint. |
| `managerFeeAccount` | address | yes | - | Account receiving the pool's fee tokens. |
| `referralFeeAccount` | address | yes | - | Account receiving referral fee tokens. |
| `lamports` | u64 | yes | - | Lamports to deposit. |
| `minimumPoolTokensOut` | u64 | yes | - | Minimum pool tokens to accept; the transaction fails below this. |

### `CPI.stakePoolWithdrawSol`

```
@CPI.stakePoolWithdrawSol(source, stakePool, reserveStake, poolMint, managerFeeAccount, poolTokens, minimumLamportsOut) - burns pool tokens and receives SOL from the pool's reserve. `minimumLamportsOut` is required slippage protection. Fails if the reserve lacks liquidity; pools configuring a SOL withdraw authority are unsupported.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | - | Who burns the pool tokens and receives lamports. |
| `stakePool` | address | yes | - | The stake pool account. |
| `reserveStake` | address | yes | - | The pool's reserve stake account. |
| `poolMint` | address | yes | - | The pool token mint. |
| `managerFeeAccount` | address | yes | - | Account receiving the pool's fee tokens. |
| `poolTokens` | u64 | yes | - | Pool tokens to burn. |
| `minimumLamportsOut` | u64 | yes | - | Minimum lamports to accept; the transaction fails below this. |

### `CPI.token2022HarvestFees`

```
@CPI.token2022HarvestFees(source, mint, accounts) - permissionlessly harvests withheld Token-2022 fees from pipe-separated token account addresses into the mint. Includes non-ATA pool vaults. Empty, closed, already harvested, or wrong-mint sources are skipped by SPL Token-2022. This does not pay anyone; compose with token2022WithdrawMintFees to collect directly into the authority's treasury. Transaction construction must fit all accounts, bytes and compute limits.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | **yes** | Acting wallet, app escrow, or named account. |
| `mint` | address | yes | - | Token-2022 mint carrying TransferFeeConfig. |
| `accounts` | string | yes | - | Pipe-separated token account addresses, not wallet owners; empty string is a no-op harvest. |

### `CPI.token2022RevokeFeeAuthority`

```
@CPI.token2022RevokeFeeAuthority(source, mint) - permanently revokes the Token-2022 transfer-fee configuration authority. The current and scheduled rates remain; this does not revoke minting or the separate fee-withdrawal authority. Source must be the current fee-config authority (wallet, @contract.address, or named account). Irreversible; repeating it fails.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | **yes** | Current transfer-fee configuration authority: wallet, app escrow, or named account. |
| `mint` | address | yes | - | Token-2022 mint carrying TransferFeeConfig. |

### `CPI.token2022SetTransferFee`

```
@CPI.token2022SetTransferFee(source, mint, feeBasisPoints, maxFee) - sets a new Token-2022 transfer fee (basis points, 0-10000) and its per-transfer cap in base units. Source must be the current transfer-fee configuration authority (wallet, @contract.address, or named account) and signs. On Solana the new rate takes effect at the start of the epoch after next (2-4 days on mainnet); transfers until then keep the current rate. Poofnet applies it at once. Fails once the authority is revoked.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | **yes** | Current transfer-fee configuration authority: wallet, app escrow, or named account. |
| `mint` | address | yes | - | Token-2022 mint carrying TransferFeeConfig. |
| `feeBasisPoints` | number | yes | - | New transfer fee in basis points, 0-10000. |
| `maxFee` | number | yes | - | Largest fee withheld from one transfer, in the mint's base units. |

### `CPI.token2022WithdrawMintFees`

```
@CPI.token2022WithdrawMintFees(source, mint) - withdraws all fees already harvested into the Token-2022 mint to the source authority's ATA, creating it if needed. Source must be the mint's withdraw-withheld authority (wallet, @contract.address, or named account). Does not collect fees still held on individual token accounts; consumers can permissionlessly harvest those with the SPL SDK. A zero balance succeeds without a payout. Returns Bool; read actual balance deltas for accounting.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | **yes** | Withdraw-withheld authority and fee recipient: wallet, app escrow, or named account. |
| `mint` | address | yes | - | Token-2022 mint with harvested withheld fees. |

### `CPI.token2022WithdrawMintFeesTo`

```
@CPI.token2022WithdrawMintFeesTo(source, mint, recipient) - withdraws all fees already harvested into the Token-2022 mint to the recipient's ATA, creating it if needed. Source must be the mint's withdraw-withheld authority (wallet, @contract.address, or named account) and signs; recipient is any wallet, the app escrow, or a named account, so a dedicated fee-authority PDA can collect into a treasury it never controls. The withdrawal is not a transfer and levies no transfer fee. Does not collect fees still held on individual token accounts; harvest those first with @CPI.token2022HarvestFees.
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | address | yes | **yes** | Withdraw-withheld authority: wallet, app escrow, or named account. |
| `mint` | address | yes | - | Token-2022 mint with harvested withheld fees. |
| `recipient` | address | yes | - | Owner of the receiving associated token account: wallet, app escrow, or named account. |

### `CPI.transferLamports`

```
@CPI.transferLamports(sourceAddress, recipientAddress, lamports) - System-program transfer of raw lamports
```

- Callable from: `hooks.onchain`

| Arg | Type | Required | Signer in manifest | Description |
|---|---|---|---|---|
| `source` | string | yes | **yes** | The address lamports leave from: a wallet, @contract.address for the app escrow, or an account id (a named app PDA; see the custody guide) |
| `recipient` | string | yes | - | The address receiving the lamports |
| `lamports` | number | yes | - | Amount in lamports (1 SOL = 1_000_000_000) |
