# Helius Solana Privacy Rings

Integrate Helius Solana Privacy Rings (`@heliuslabs/spr` and `@heliuslabs/spr-web-prover`) with Bounded for confidential transfers, private PDA-owned escrows, regulated Custom Rings, and anonymous relayed claims without custom Rust plugins.

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [Invariants and prover modes](#invariants-and-prover-modes) | - | L20-L31 |
| [Constants and runtime gate](#constants-and-runtime-gate) | - | L33-L43 |
| [Derive app PDAs](#derive-app-pdas) | - | L45-L58 |
| [Default Ring escrow](#default-ring-escrow) | - | L60-L121 |
| [Custom Ring and auditor view](#custom-ring-and-auditor-view) | - | L123-L162 |
| [Anonymous relayer and sibling introspection](#anonymous-relayer-and-sibling-introspection) | Unauthenticated gas sponsorship for anonymous passthrough writes | L164-L237 |
<!-- toc:end -->

## Invariants and prover modes

- **Zero forced bundle bloat and bundler-safe injection**: `@bounded-sh/client` never bundles `@heliuslabs/spr` or emits unresolvable bare dynamic imports.
  Import optional Helius subpaths with literal `import` statements and pass them through `modules: { spr, sprKeypair, sprProgram, sprInterface, webProver }` so Vite, Webpack, Rollup, and Metro bundle cleanly while non-privacy apps add 0 KB.
- **Local-only shielded keys**: key derivation uses `modules.sprKeypair.ed25519DerivationMessage` (exact binary Solana off-chain message v0).
  Spend keys, nullifier secrets, viewing keys, and seeds stay strictly in client memory and never reach Bounded servers.
- **Fail-closed provers**:
  - `proverMode: "local"` (default): WebGPU/Wasm via `modules.webProver` (`WasmProver`); witnesses stay on-device.
  - `proverMode: "tee"`: requires an attested HPKE `proverTee` (such as `SignedTeePolicy` from `@heliuslabs/spr/client`) over HTTPS; refuses plaintext HTTP on non-loopback URLs.
  - `proverMode: "custom"`: caller-supplied prover for XARK custom circuits or future post-quantum STARK provers.
- **Strict plaintext leak guard (`strictPrivacy: true`)**: `composePrivateSet` rejects public Document keys (`amount`, `mint`, `recipient`, `viewingKey`, `spendKey`, `nullifierKey`, `privateKey`, `seed`, and snake_case equivalents) with `PrivacyLeakError` unless opted out via `allowPublicFields`.
- **Atomic SIMD-0385 Transaction v1 with positive execution budgets**: `composePrivateSet` automatically applies positive v1 defaults (`computeUnitLimit: 1_400_000`, `loadedAccountsDataSizeLimit: 64 MiB`, `heapSize: 160 KiB`), translates v0 `ComputeBudget` instructions into v1 header config, validates server-built instructions under the default allowlist, and re-validates the composed 4,096-byte v1 transaction against ONLY the caller's explicit `allowedAdditionalPrograms` plus write-intent binding.

## Constants and runtime gate

| SDK constant | Policy constant | Value |
|---|---|---|
| `HELIUS_SHIELDED_POOL_PROGRAM_ID` | `@Solana.privacyPoolProgram` | `ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW` |
| `HELIUS_USER_REGISTRY_PROGRAM_ID` | `@Solana.privacyRegistryProgram` | `regy3WAeRXMYuMYxr5iK3Bf9Arr3PcxGxyzAddbiqDQ` |

`HELIUS_SPR_INSTRUCTION_TAGS` exports instruction tags: `createRingConfig: 8`, `updateRingConfig: 9`, `updateRingConfigOwner: 10`, `setRingActivation: 11`, `deposit: 15`, `transact: 16`, `mergeTransact: 17`, `ringDeposit: 18`, `ringTransact: 19`, `ringMergeTransact: 20`, `ringAuthorityTransact: 21`, `createCache: 22`, `closeCache: 23`, `publicWithdraw: 24`.

- `@Solana.privacyPoolProgram` and `@Solana.privacyRegistryProgram` are compile-time address constants usable anywhere `@Solana.invoke` runs.
- `@Solana.ixCount`, `@Solana.ixProgram`, `@Solana.ixData`, `@Solana.ixAccount`, `Bytes` document fields, and generalized relayer `funder` (`allowGeneralizedFunder: true`) are **source and local-validator ready** and remain **gated on devnet and mainnet** until the cluster runtime upgrade ships ([policy-primitives.md](policy-primitives.md#instruction-introspection-bytes-fields-and-relayer-funder)).

## Derive app PDAs

Bounded signs CPIs for `@escrow` (`sha256("bounded_escrow" || appId)`) and named PDAs (`@Solana.signerAccount(name)`, `sha256("bounded_pda" || appId || name)`).
`deriveBoundedProgramOwner` works across Web, Node, and React Native (`setPlatform({ sha256 })` with pure-JS fallback):

```ts
import * as sprProgram from "@heliuslabs/spr/program";
import { deriveBoundedProgramOwner } from "@bounded-sh/client";

const appEscrow = await deriveBoundedProgramOwner("my-app-id", undefined, { sprProgram });
const namedEscrow = await deriveBoundedProgramOwner("my-app-id", "escrow", { sprProgram });
const ringAuth = await deriveBoundedProgramOwner("my-app-id", "ring_auth", { sprProgram });
const shieldedEscrowPda = namedEscrow.toShieldedPda({ viewingKey });
```

## Default Ring escrow

Store only public commitments, ciphertexts, and status in Bounded while `@Solana.signerAccount("escrow")` owns and releases shielded UTXOs via CPI to `@Solana.privacyPoolProgram`.
Pass `fieldTypes` (`"u64"`, `"i64"`, `"bool"`, `"string"`, `"address"`) on `boundedWrite` when encoding >53-bit integer strings or explicit typed fields locally (`Uint8Array` and `{ __bytes }` values encode as `BytesVal` automatically).

```json
{
  "privateEscrows/$escrowId": {
    "onchain": true,
    "fields": { "commitment": "String!", "nullifierHash": "String", "ciphertext": "String!", "sequence": "UInt!", "status": "String!", "arbiter": "Address!" },
    "rules": {
      "read": "true",
      "create": "@user.address != null && @newData.status == 'funded'",
      "update": "@user.address == @data.arbiter && @data.status == 'funded' && @newData.status == 'released'",
      "delete": "false"
    },
    "hooks": {
      "onchain": {
        "update": "@Solana.invoke(@Solana.privacyPoolProgram, [{ address: @Solana.signerAccount('escrow'), writable: false, signerName: 'escrow' }], @Bytes.concat(@Bytes.u8(16), @Bytes.utf8(@newData.nullifierHash)))"
      }
    }
  }
}
```

```ts
import * as spr from "@heliuslabs/spr";
import * as sprKeypair from "@heliuslabs/spr/keypair";
import * as sprProgram from "@heliuslabs/spr/program";
import * as webProver from "@heliuslabs/spr-web-prover";
import { createPrivacyClient } from "@bounded-sh/client";

const privacy = await createPrivacyClient({
  appId: "my-app-id",
  proverMode: "local",
  solanaRpcUrl,
  modules: { spr, sprKeypair, sprProgram, webProver },
});

const derivationSeed = await wallet.signMessage(privacy.getDerivationMessage(wallet.publicKey));
const walletKeys = privacy.deriveKeysFromSignature({ solanaPublicKey: wallet.publicKey, derivationSeed });
const escrowOwner = await privacy.deriveBoundedProgramOwner("my-app-id", "escrow");

// Default Ring call uses real @heliuslabs/spr (input, context?) shape
const transferTx = await privacy.transfer(
  { wallet: shieldedWallet, keys: walletKeys, feePayer: wallet.publicKey, recipient: escrowOwner.programOwner.address?.(escrowViewingPubkey), amount: 5_000_000n },
  sprContext,
);

const composed = await privacy.composePrivateSet({
  privacyInstructions: [shieldedTransferIx],
  boundedWrite: {
    authority: wallet.publicKey,
    fieldTypes: { sequence: "u64", arbiter: "address" },
    documents: [{ destinationPath: "privateEscrows/escrow-42", document: { commitment, ciphertext, sequence: "9007199254740993", status: "funded", arbiter } }],
  },
  feePayer: wallet.publicKey,
  blockhash: latestBlockhash,
  computeUnitLimit: 600_000,
  signers: [wallet],
});
```

## Custom Ring and auditor view

Govern Custom Ring allowlists, freezes, and compliance recovery via `@Solana.signerAccount("ring_auth")` on `isPassthrough: true` action collections so transfers pay zero document rent.
Pass `modules.sprInterface` for tag-19 `ringTransact({ ..., assemble })` assembly, and pass `ringAdapter` for unreleased tag-18 `ringDeposit` or tag-20 `ringMergeTransact` builders.

```ts
import * as spr from "@heliuslabs/spr";
import { SignedTeePolicy } from "@heliuslabs/spr/client";
import * as sprInterface from "@heliuslabs/spr/interface";
import * as sprKeypair from "@heliuslabs/spr/keypair";
import * as sprProgram from "@heliuslabs/spr/program";
import { createPrivacyClient } from "@bounded-sh/client";

const privacy = await createPrivacyClient({
  appId: "my-regulated-ring-app",
  proverMode: "tee",
  proverUrl: "https://prover.helius-rpc.com",
  solanaRpcUrl,
  proverTee: SignedTeePolicy.forNetwork("mainnet"),
  viewingKey: localViewingKey,
  modules: { spr, sprKeypair, sprInterface, sprProgram },
  ringAdapter: {
    buildRingDepositInstruction: myCustomRingDepositBuilder,
    buildRingMergeInstruction: myCustomRingMergeBuilder,
  },
});
const ringAuth = await privacy.deriveBoundedProgramOwner("my-regulated-ring-app", "ring_auth");

await privacy.ringDeposit({ tree: poolTreeAddress, depositor: wallet.publicKey, ringAuth: ringAuth.pda });
await privacy.ringTransact({
  proofInputs,
  ringProgramId,
  keys: walletKeys,
  assemble: { payer: wallet.publicKey, inputTrees: [poolTreeAddress], outputTree: poolTreeAddress, ringAuth: ringAuth.pda },
});
await privacy.ringAuthorityTransact({ proofInputs: recoveryProofInputs, ringProgramId, keys: authorityProofKeys });

const auditor = privacy.createAuditorView({ auditorLabel: "compliance-desk", ringProgramId, firstNullifier });
const decrypted = auditor.decryptUtxo(ciphertext, txViewingPubkey, salt, 0);
```

## Anonymous relayer and sibling introspection

Keep the user's real wallet off the transaction by proving ownership inside the proof (`proveAnonymousRingTransact`), signing Bounded `authority` with a one-time `EphemeralSigner` (always call `ephemeral.destroy()` in `finally`), and submitting through a relayer.
`composePrivateSet` keeps transaction `feePayer` (which defaults to `relayer.feePayer`) strictly separate from `boundedWrite.rentFunder` (which defaults to `authority`, or the Bounded sponsor wallet; pass `allowGeneralizedFunder: true` only for future runtime v13 third-party rent funders).

> **Runtime gate:** `@Solana.ixCount`, `@Solana.ixProgram`, `@Solana.ixData`, `@Solana.ixAccount`, `Bytes` fields, and third-party `rentFunder` (`allowGeneralizedFunder: true`) are source and local-validator ready; they remain gated on devnet and mainnet until the cluster runtime upgrade ships.

```json
{
  "anonymousClaims/$claimId": {
    "onchain": true,
    "isPassthrough": true,
    "fields": { "nullifierHash": "Bytes!", "proofDigest": "Bytes!", "ringId": "String!" },
    "rules": {
      "read": "true",
      "create": "@Solana.ixCount() >= 2 && @Solana.ixProgram(0) == @Solana.privacyPoolProgram && @Bytes.u8At(@Solana.ixData(0, 0, 1), 0) == 19 && @Bytes.sha256(@Solana.ixData(0, 0, 256)) == @newData.proofDigest",
      "update": "false",
      "delete": "false"
    }
  }
}
```

```ts
import * as spr from "@heliuslabs/spr";
import * as sprInterface from "@heliuslabs/spr/interface";
import { createPrivacyClient } from "@bounded-sh/client";

const privacy = await createPrivacyClient({
  appId: "my-anon-app",
  proverMode: "custom",
  modules: { spr, sprInterface },
  customProver: { proveCircuit: ({ circuitId, publicInputs, privateWitness }) => myProver.prove(circuitId, publicInputs, privateWitness) },
  relayer: { feePayer: relayerFeePayerPubkey, submitTransaction: (payload) => postToRelayer(payload) },
});

const anonProof = await privacy.proveAnonymousRingTransact({ proofInputs, ringProgramId, owner: inProofOwnerAuth, keys: walletKeys });
const xarkProof = await privacy.proveCustomCircuit({ circuitId: "xark-eligibility-v1", publicInputs: { epoch: 42 }, privateWitness: { credential } });

const ephemeral = await privacy.createEphemeralSigner();
try {
  const composed = await privacy.composePrivateSet({
    privacyInstructions: [anonRingInstruction, xarkVerifierInstruction],
    allowedAdditionalPrograms: [ringProgramId, xarkVerifierProgramId],
    boundedWrite: {
      authority: ephemeral.address,
      // rentFunder defaults to authority; set rentFunder + allowGeneralizedFunder: true on runtime v13+
      documents: [{ destinationPath: "anonymousClaims/claim-99", document: { nullifierHash, proofDigest, ringId: "ring-alpha" } }],
    },
    blockhash: latestBlockhash,
    ephemeralSigner: ephemeral,
    submit: true,
  });
} finally {
  ephemeral.destroy();
}
```

### Unauthenticated gas sponsorship for anonymous passthrough writes

For 0-rent `isPassthrough: true` Privacy Rings writes signed by an `EphemeralSigner` (with no Bounded session), an app owner can opt into unauthenticated `function`-mode gas sponsorship via `PUT /app/:id/gas-sponsorship`:

```json
{
  "mode": "function",
  "function": "sponsorPrivacyWrite",
  "allowUnauthenticated": true
}
```

- The decision function receives `authenticated: false` in `args` (alongside `writes`, `signer`, `quote`, and `recent`), so it can restrict sponsorship to specific `isPassthrough: true` paths and check `quote` / `recent` before returning `{ sponsor: true, attribution }` or `{ sponsor: false }`.
- Bounded enforces per-app and per-IP hold caps on unauthenticated sponsorships to prevent credit drain from anonymous callers.
- `mode: "always"` remains authenticated-only and refuses `allowUnauthenticated: true`.
- See [gas sponsorship functions](../../bounded-backend/docs/functions.md#gas-sponsorship-functions) for the full decision/receipt contract and [onchain.md](onchain.md#gas-sponsorship-and-unauthenticated-function-mode) for the onchain overview.
