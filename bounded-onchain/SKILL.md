---
name: bounded-onchain
description: >-
  Add onchain to a Bounded app: Solana collections, embedded
  non-custodial wallets for email/social users (@user.address, Turnkey by default),
  client- and server-signed transactions, DEX/perps trading patterns, and crypto payments
  (accept USDC/crypto non-custodially). Use for wallet, token, on-chain
  transaction, or crypto payment work. Part of the Bounded
  skill family; policy and the actor model live in bounded-backend.
---

# Bounded onchain

Wallets, tokens, on-chain transactions, and crypto payments. Default Turnkey email/social login includes `@user.address` ([embedded wallets](docs/embedded-wallets.md)); keep `@user.id` for ownership and `@user.address` for wallet/onchain semantics. Pair with **bounded-backend** for rules and **bounded** to route across the family.

Large docs start with a line-numbered `## Contents` table: read lines 1-45 first, then read only the exact line range you need.

## Reference Router

Read only the row matching the current task or term.

### Core, Collections & Transactions

| Task or term | Read |
|---|---|
| Onchain collections, `onchain:true`, `--protocol`, Solana, mainnet permit, patches, readonly `!`, `FieldReadOnly` | [onchain](docs/onchain.md) |
| `isPassthrough: true`, 0-rent action rows, `delete` rent reclaim, `keepRecordOnDelete`, stored vs passthrough | [passthrough & rent](docs/onchain.md#passthrough-collections-ispassthrough-true-vs-stored-docs-and-rent) |
| Gas sponsorship, `PUT /app/:id/gas-sponsorship`, unauthenticated `function` mode (`allowUnauthenticated: true`) | [gas sponsorship](docs/onchain.md#gas-sponsorship-and-unauthenticated-function-mode) |
| Poofnet onchain simulation, `bounded wallet fund`, `realtime_offchain` | [Poofnet simulation](docs/onchain.md#poofnet-onchain-simulation-on-realtime_offchain) |
| Helius mirror/indexer, eventual consistency, unmirrored writes, recovery | [mirror completeness](docs/onchain.md#mirror-completeness) |
| Bonding curve, AMM, shared price/counter, slippage, race under load | [shared prices and counters](docs/onchain.md#shared-prices-and-counters-under-load) |
| Transaction too large, 413, 1182/1232-byte limit, lookup tables | [transaction-size limit](docs/onchain.md#transaction-size-limit-one-hook--one-solana-transaction) |
| `governance.upgrade`, immutable/controller policy, manifest root, runtime v3 | [runtime-v3 governance](docs/onchain.md#policy-upgrade-governance-runtime-v3) |
| Who holds funds, custody, escrow vs named PDA vs user wallet, `@AccountPlugin.createAccount`, create-fund-use | [custody and PDAs](docs/custody-and-pdas.md) |
| Complete policy for escrow, vault, treasury, staking, market, launch, NFT, Token-2022, randomness, liquidity | [examples index](docs/examples.md) |

### Wallets, Auth & Ecosystem Interop

| Task or term | Read |
|---|---|
| Embedded wallet for email/social users, `@user.address`, Turnkey, `auth.wallets` | [embedded wallets](docs/embedded-wallets.md) |
| Bring-your-own Solana wallet login, `walletLogin`, Phantom / Wallet-Standard, SIWS | [wallet login](../bounded-frontend/docs/auth.md#solana-wallet-login-bring-your-own) |
| Wallet-direct onchain writes without SIWS (`set({ signer, sync, skipPreflight })`) | [wallet-direct writes](../bounded-frontend/docs/auth.md#sign-in-free-wallet-direct-onchain-writes) |
| Two-way Solana ecosystem interop: `getSolanaWallet()`, `getSolanaKitSigner()`, `withExternalWallet()`, `loginWithExternalWallet()` | [ecosystem interop](docs/ecosystem-interop.md) |
| `403 anonymous_onchain_blocked`, guest/`signInAnonymously` writing an onchain collection | [guests cannot write onchain](docs/onchain.md#guests-cannot-write-to-an-onchain-collection) |

### Privacy, VM Primitives & State Machines

| Task or term | Read |
|---|---|
| Helius Privacy Rings, Default/Custom Rings, `ring_auth`, `createPrivacyClient`, `composePrivateSet`, `deriveBoundedProgramOwner`, anonymous relayer, unauth sponsorship, XARK/STARK | [privacy rings](docs/privacy-rings.md) |
| `@CPI`, `@Solana`, `@Bytes`, `@App`, `updateField`, `@PredictionMarketPlugin`, PDAs, `get`/`getAfter`, `@contract.address`, `verifyEd25519`, `secp256k1Recover`, `ixCount`/`ixProgram`/`ixData`/`ixAccount`, `privacyPoolProgram`, `Bytes` fields, `sha256`/`keccak256` | [policy primitives](docs/policy-primitives.md) |
| Rule arithmetic overflow, int64, division-first pins | [rule arithmetic](docs/policy-primitives.md#rule-arithmetic-is-bounded-on-chain---write-pins-division-first) |
| Auction, order book, financial state machine, permissionless crank, lazy claim, fixed-point, oracle, `_hook_completed`, `_error_message` | [policy-native state machines](docs/policy-native-state-machines.md) |
| Randomness, VRF, raffle/gacha/shuffle, `@OraclePlugin`, `requestRandomness`, `getRandomNumber`, `isRevealPath` | [randomness](docs/randomness.md) |

### Plugins, Trading, Launches & Payments

| Task or term | Read |
|---|---|
| Plugin namespace/function lookup, exact signature, manifest argument descriptions, signer markers, callable context | [plugin catalog](docs/plugins.md) (then `docs/plugins/<Namespace>.md`) |
| Scan every bare signature and callable context | [complete signatures index](docs/plugin-signatures.md) |
| Trading, Phoenix perps, DEX swaps, server-signed execution | [onchain trading](docs/onchain-trading.md) |
| Escrow custody, `source` argument, per-entity named PDA accounts | [named escrow accounts](docs/onchain-trading.md#named-escrow-accounts---the-third-custody-model-read-this-before-pooling-funds) |
| Pyth USD prices, decimal strings, `getPriceFeedScaled`, micro-USD | [price-feed units](docs/plugins/PriceFeedPlugin.md#price-units-and-integer-rules) |
| Token-2022 transfer tax, withheld fees, mint harvesting, withdrawal authority | [transfer-fee collection](docs/token-transfer-fees.md) |
| Meteora launch, DBC, anti-snipe decay, DAMM v2, `createMeteoraVirtualPool`, `claimDammV2PoolFees` | [Meteora launch](docs/meteora-token-launch.md) |
| Pump.fun, PumpSwap, `@PumpFunPlugin`, `createToken`/`createTokenV2`, `buyExactSolIn`, fee sharing, `pumpswapDeposit`/`Withdraw` | [Pump.fun reference](docs/pump-fun.md) |
| Multi-party fee split, `feepool`, `mulDivFloor`, keeper writes, `actAs`, `rollingSum` | [oApps tokenomics](docs/oapps-tokenomics-fee-split.md) |
| `onramp()`, buy SOL/USDC by card, Coinbase Onramp | [onramp](docs/onramp.md) |
| Accept crypto/USDC non-custodially, `payments.acceptCrypto` | [accept crypto](docs/accept-crypto.md) |
| Accept card payments or subscriptions, `service:card` | [card payments](../bounded-backend/docs/card-payments.md) |

### Troubleshooting & Errors

| Task or term | Read |
|---|---|
| Failing onchain write: error lookup, rent, ATA payer, transaction limits, confirmation, env diffs | [onchain troubleshooting](docs/onchain-troubleshooting.md) |
| `SOLANA_DEVNET_RPC_URL is required`, `SOLANA_MAINNET_RPC_URL`, CLI submission fails before signing | [CLI explicit RPC](docs/onchain-troubleshooting.md#cli-submission-needs-an-explicit-rpc-endpoint) |
| Browser onchain `set()` cannot submit, `chain` in `init()`, Helius RPC, `rpcUrl` override | [Browser/SDK RPC](docs/onchain-troubleshooting.md#browsersdk-rpc-defaults-and-overrides) |
| `onchain account resolution failed (422)`, account not found, wrong mint/pool derivation | [Missing accounts vs 502s](docs/onchain-troubleshooting.md#missing-onchain-accounts-vs-platform-502s) |
| `onchain account resolution failed (502)` / `onchain query failed (502)` / `Transaction building failed` | [Platform 502s](docs/onchain-troubleshooting.md#platform-resolver-and-onchain-query-502s) |
| Pump.fun `insufficient lamports` (`need 1461600`, `Create Metadata Accounts v3`) | [error table](docs/onchain-troubleshooting.md#error-to-cause-to-fix) · [token-launch](docs/examples/token-launch.md) |
| Anchor/custom errors or stale numeric decoding | [custom-error diagnosis](docs/onchain.md#diagnose-custom-errors-by-the-live-anchor-log-name) |

## Rules Of Thumb

- **Default auth:** Turnkey email/social already carries `@user.address`; add `"auth": { "wallets": true }` only for external-keypair sessions ([embedded wallets](docs/embedded-wallets.md#the-recommended-login-for-an-onchain-app)). Ownership uses `@user.id`; onchain uses `@user.address`.
- **Wallet-direct writes & interop:** pass `{ signer, sync, skipPreflight }` or `withExternalWallet(wallet)` to skip SIWS; use `getSolanaWallet()`, `getSolanaKitSigner()`, or `loginWithExternalWallet()` for ecosystem interop ([interop](docs/ecosystem-interop.md)).
- **Orthogonal VM primitives first:** compose `@Solana.invoke`, `@Solana.ix*`, `@Bytes.*`, and `Bytes` fields ([privacy rings](docs/privacy-rings.md)) instead of custom Rust plugins; `@Solana.ix*`, `Bytes`, and relayer `funder` stay gated until cluster upgrade ([primitives](docs/policy-primitives.md#instruction-introspection-bytes-fields-and-relayer-funder)).
- **No guest onchain writes:** `signInAnonymously` returns `403 anonymous_onchain_blocked` on all networks; keep guest flows offchain and upgrade first ([guests](docs/onchain.md#guests-cannot-write-to-an-onchain-collection)).
- **Custody (before first deposit):** choose named PDAs vs `@contract.address` escrow before the first deposit (retrofitting migrates live balances); check each function's manifest description before assuming an argument accepts all custody forms ([custody](docs/custody-and-pdas.md)).
- **Passthrough vs stored & rent:** stored docs pay rent refunded to `funder` ONLY on `delete` (`delete: "false"` locks rent forever; `keepRecordOnDelete: true` reclaims rent while keeping deleted rows readable offchain). `isPassthrough: true` pays 0 rent, runs rules/hooks, and mirrors offchain, but later onchain rules cannot `get()` it and every write is a `create` (use for action rows: buys/payouts/cranks/proof gates; keep stored when later rules `get()` it; [passthrough & rent](docs/onchain.md#passthrough-collections-ispassthrough-true-vs-stored-docs-and-rent)).
- **Explicit RPC & mainnet:** CLI writes require `SOLANA_DEVNET_RPC_URL` / `SOLANA_MAINNET_RPC_URL` ([CLI RPC](docs/onchain-troubleshooting.md#cli-submission-needs-an-explicit-rpc-endpoint)). Mainnet needs a paid plan and binds ownership to the creator wallet (one-time hand-over only to OpenApps custody; [onchain.md](docs/onchain.md)).
- **`@contract.address` sentinel:** never pass `@contract.address` to `@AccountPlugin.getAccountAddress(...)` on Devnet; pass the Devnet program literal ([primitives](docs/policy-primitives.md#contractaddress-is-a-sentinel-not-the-escrow-address)).
- **Treat discovery, deployed-runtime support, and live-network verification as three independent states.** Check `bounded plugins list/describe --json`; never infer devnet support from manifests/Poofnet; check registry version before emitting v2/v3 primitives ([primitives](docs/policy-primitives.md)).
- **Query plane:** `onchain: true` for chain reads, `onchain: false` for anything calling an offchain-only plugin (`@DeFiPlugin.getSwapQuote`) or offchain reads. Browser anonymous chain queries work on devnet; require a signed-in wallet on mainnet.
- **Poofnet parity & receipts:** `bounded wallet fund` is `realtime_offchain` only; validation-only success is a parity bug. On Poofnet, success is `_hook_completed == _transaction_hash` (row existence and `_error_message == null` are pending only); never treat immediate read-after-write as confirmation. Never read `_hook_completed`/`_transaction_hash` in policy rules (chains store no `_` stamps); gate on hook-written fields with retryable op ids ([state machines](docs/policy-native-state-machines.md#never-read-reserved-receipt-stamps-in-a-rule)).
- **Evidence & infra:** read hosted URLs from `bounded domains list --json` (`slugUrl`) or site-deploy receipt `url` (not `apps inspect`). Helius mirroring is shared Bounded infra ([mirror](docs/onchain.md#mirror-completeness)). Crypto settles non-custodially to the seller.
