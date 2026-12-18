# Two-way Solana ecosystem interop

Bridge Bounded sessions with `@solana/web3.js`, Anchor, Jupiter, Metaplex, `@solana/kit`, and external wallet adapters (`@solana/wallet-adapter-react`, Wallet Standard, Dynamic, Privy, Para, or raw `Keypair`) without weakening signing or SIWS security invariants.

## Quick index

| Need | API | Jump to |
|---|---|---|
| Use Bounded's signed-in wallet in `@solana/web3.js`, Anchor, or Jupiter | `await getSolanaWallet()` | [Outbound: Session wallet to Solana libs](#outbound-session-wallet-to-solana-libs) |
| Use Bounded's signed-in wallet in `@solana/kit` (legacy, v0, Tx v1) | `getSolanaKitSigner()` | [Outbound: Session wallet to Solana libs](#outbound-session-wallet-to-solana-libs) |
| Run sign-in-free Bounded onchain writes from any external wallet | `withExternalWallet(wallet)` | [Inbound: External wallet to app](#inbound-external-wallet-to-app) |
| Mint a full Bounded session (offchain + sponsorship) from an external wallet | `await loginWithExternalWallet(wallet, opts)` | [Inbound: External wallet to app](#inbound-external-wallet-to-app) |

## Outbound: Session wallet to Solana libs

Export the active Bounded session (default Turnkey embedded wallet, connected browser wallet, or Privy) to external Solana libraries.
Every signing call re-validates live session identity and routes through Bounded's `AuthProvider`; signed-out, guest/anonymous, and wallet-less (`auth.wallets: false`) sessions are refused.

```ts
import { getSolanaWallet, getSolanaKitSigner } from "@bounded-sh/client";

// Standard Wallet Adapter / Anchor Wallet (dynamically loads PublicKey; 0 KB offchain cost)
const wallet = await getSolanaWallet(); // { publicKey, signTransaction, signAllTransactions, signMessage, sendTransaction }
const anchorProvider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });

// @solana/kit TransactionPartialSigner + MessagePartialSigner (legacy, v0, SIMD-0385 v1)
const kitSigner = getSolanaKitSigner();
```

## Inbound: External wallet to app

Choose the lane that matches what your app reads and writes:

| Lane | API | Requires `solana:signIn` | Use when |
|---|---|---|---|
| Sign-in-free onchain | `withExternalWallet(wallet, opts?)` | No (works with legacy adapters and raw `Keypair`) | Chain-authoritative `onchain: true` writes without minting a Bounded JWT (always user-paid) |
| Full Bounded session | `await loginWithExternalWallet(wallet, opts?)` | **Yes** (fails closed; never downgrades to `signMessage`) | Offchain collections, private reads, gas sponsorship, or `@user.id` sessions |

### Sign-in-free client (`withExternalWallet`)

```ts
import { withExternalWallet } from "@bounded-sh/client";

const client = withExternalWallet(externalWallet); // useWallet(), Wallet Standard, or Keypair

// Direct chain-authoritative write with zero SIWS roundtrips
await client.set(`orders/${orderId}`, { owner: client.address, amount: 100 }, { sync: "background" });

// Resolve a genuine @solana/web3.js PublicKey when passing to Anchor or web3.js libraries
const adapter = await client.resolveWalletAdapter();
const kitSigner = client.getKitSigner();
```

### Full session login (`loginWithExternalWallet`)

```ts
import { loginWithExternalWallet } from "@bounded-sh/client";

// Enforces Wallet Standard solana:signIn (refuses signMessage-only wallets)
const user = await loginWithExternalWallet(externalWallet, {
  // For mobile wallets that leave the page (e.g. Solana Mobile Android intents):
  leavesPage: true,
  prepare: async (action) => prepareMobileAdapter(action),
  confirmSignIn: () => showTapToContinue(),
});
```
