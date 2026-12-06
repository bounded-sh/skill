## Devnet status

Phoenix is unsupported on current devnet (`NO-DEVNET-PHOENIX`); this page documents the discovered source contract, not a runnable devnet flow. The first argument to every trading function is the uniform custody `source` (wallet, `@contract.address` escrow, or account id); collateral is PhUSD bridged via the ember calls; sizes are base lots. The full trading model, reservation patterns, and risk invariants are in [onchain-trading.md](../onchain-trading.md).

Stop losses and take profits are descriptor calls, not part of this namespace: `@CPI.phoenixPlaceStopLoss`, `@CPI.phoenixCancelStopLoss`, `@CPI.phoenixPlaceTakeProfit` and `@CPI.phoenixCancelTakeProfit` in [CPI.md](CPI.md). Both can go in the same hook as the `placeLong` or `placeShort` that opens the position, and one position holds both.
