# Chain data - managed read-only Helius proxy

Bounded proxies Helius chain data through the standard managed services
surface: `ctx.services` in functions, `bounded services search|describe` in the
CLI. No provider keys in app code, every call metered and observed, and the
whole surface is read-only by construction.

For caller-scoped reads, `args.requestId` identifies the logical snapshot: retain it across retries and use a new id for fresh data.
Direct invocations also need an outer HTTP `Idempotency-Key`; see [managed-service replay](../../bounded-backend/docs/functions-ctx-services.md#direct-invocations).

```ts
const operationKey = `chain:${ctx.user.id}:${args.requestId}`;
// Solana: parsed activity for a wallet
const txs = await ctx.services.invoke("HELIUS_ENHANCED_TRANSACTIONS", {
  address: wallet, limit: 25
}, { idempotencyKey: `${operationKey}:transactions:v1` });
```

## What's available

| Tool | What it does |
|---|---|
| `HELIUS_RPC_CALL` | Solana mainnet JSON-RPC passthrough. Read-only allowlist: `getAccountInfo`, `getMultipleAccounts`, `getBalance`, `getTokenAccountsByOwner`, `getSignaturesForAddress`, `getTransaction`, `getProgramAccounts` (filters required), `simulateTransaction`. |
| `HELIUS_DAS_GET_ASSET` | One asset (NFT / compressed NFT / token) by id. |
| `HELIUS_DAS_GET_ASSETS_BY_OWNER` | Paginated assets held by a wallet. |
| `HELIUS_DAS_SEARCH_ASSETS` | Asset search by owner / creator / collection / tokenType. |
| `HELIUS_ENHANCED_TRANSACTIONS` | Parsed, human-readable transaction history for an address. |

Every read is Solana mainnet; no EVM chain tool exists.
`ctx.services.describe("helius")` returns every tool
with its input schema and per-call cost.

## The read-only guarantee

This proxy can observe the chain; it can never touch it. The passthrough tool
accepts only the explicit read-method allowlist above: `sendTransaction` and every signing or state-changing method is rejected
fail-closed, and so is any method not on the list. The fixed tools take their
method from Bounded's catalog, never from your input, and the plane holds no
signing material at all. `getProgramAccounts` needs filters, which bound the scan.

Sending transactions is a different plane entirely - onchain collections and
policy-gated writes (see `onchain.md`). Nothing you pass to `ctx.services` can
move funds or mutate chain state.

## Billing

Standard managed-services metering: each tool has a published provider cost
(Helius credits, at $5 per million) and Bounded charges the app owner's
credit pool at cost plus our markup, charged before the provider call,
refunded automatically if the provider errors. Cheap reads are fractions of a
cent (a Solana RPC read is ~6 µUSD); the expensive ones are asset search and
parsed history (~525 µUSD). Fail-closed 402 `services_credit_exhausted` when
the pool is empty.
Calls are also rate-isolated per app (429 `chain_data_rate_limited` on bursts).

## Views vs proxy - which one do I want?

Chain views and onchain collections are consistent, policy-gated, subscribable
chain STATE - the thing your rules, invariants, and live queries evaluate
against. The chain-data proxy is enrichment, history, and aggregates - parsed
activity feeds, portfolio lookups, token metadata.

Rule of thumb: if a policy decision or invariant depends on the value, model it
as a collection/view; if a UI panel, agent summary, or one-off analysis needs
it, the proxy is the right tool.

## Crediting an in-app balance from an incoming transfer

Prefer [accept-crypto](accept-crypto.md): the payer's transaction is verified and settled for you, and no key or address watching is needed.
If the app must watch its own address with `getSignaturesForAddress`, these rules keep one user's money out of another user's balance:

- **Credit once per signature.** Keep one record per transaction signature under a create-only rule (`update: false`, `delete: false`), and write it in the same `setMany` as the balance `increment`. A second scan then cannot credit it again.
- **Match on a reference the app issued before the payment** (a memo, or a unique amount reserved for one user with its time). Honor a reserved amount only when it was reserved before the transfer's block time.
- **Never bind a sender address to an account.** Exchange withdrawals come from shared wallets, so the next customer of that exchange would credit the first one. A sender address proves an account only when it is that user's own signed-in wallet (`ctx.user.address`).
- **Leave an unmatched transfer unmatched** for an admin to resolve. Do not retry old unmatched transfers against newly issued references.
- **Derive the watched address in the function**, never from an argument the client sends.
- **Keep the scan cheap and unbreakable.** Read all signature records with one `ctx.bounded.getMany`, skip a transaction the provider cannot return instead of aborting the scan, give every `ctx.services.invoke` its own key per attempt, and scan when the user says they paid, with a slow backoff, not on a short timer.
