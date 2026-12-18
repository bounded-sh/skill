# Helius Solana Privacy Rings

Integrate Helius Solana Privacy Rings (`@heliuslabs/spr` and `@heliuslabs/spr-web-prover`) with Bounded for confidential transfers, private PDA-owned escrows, regulated Custom Rings, and anonymous relayed claims without custom Rust plugins.

## Quick index

| Need | Jump to |
|---|---|
| Bundle bloat, key locality, prover modes, leak guard, Tx v1 composition | [Invariants and prover modes](#invariants-and-prover-modes) |
| Program IDs, instruction tags, and devnet/mainnet runtime gate | [Constants and runtime gate](#constants-and-runtime-gate) |
| Derive Bounded app escrow or named PDA as a Helius `ProgramOwner` | [Derive app PDAs](#derive-app-pdas) |
| Default Ring confidential transfer + private escrow | [Default Ring escrow](#default-ring-escrow) |
| Custom Ring (`ring_auth`), freeze/recovery, and auditor view | [Custom Ring and auditor view](#custom-ring-and-auditor-view) |
| Anonymous relayer, ephemeral signer, and XARK/STARK sibling checks | [Anonymous relayer and sibling introspection](#anonymous-relayer-and-sibling-introspection) |

## Invariants and prover modes

- **Zero forced bundle bloat**: `@heliuslabs/spr` and `@heliuslabs/spr-web-prover` are optional dynamic peers; non-privacy apps add 0 KB.
- **Local-only shielded keys**: spend keys, nullifier secrets, viewing keys, and derivation seeds remain strictly in client memory and never reach Bounded servers.
- **Fail-closed provers**:
  - `proverMode: "local"` (default): client-side WebGPU/Wasm via `WasmProver`; witnesses stay on-device.
  - `proverMode: "tee"`: requires an attested HPKE `proverTee` (such as `SignedTeePolicy`) over HTTPS; refuses plaintext HTTP on non-loopback URLs.
  - `proverMode: "custom"`: caller-supplied prover for XARK custom circuits or future post-quantum STARK provers.
- **Strict plaintext leak guard (`strictPrivacy: true`)**: `composePrivateSet` rejects public Document fields named `amount`, `mint`, `recipient`, `viewingKey`, `spendKey`, `nullifierKey`, `privateKey`, or `seed` (plus snake_case variants) with `PrivacyLeakError` unless opted out via `allowPublicFields`.
- **Atomic SIMD-0385 Transaction v1**: `composePrivateSet` validates server-built Bounded instructions under the default allowlist first, then re-validates the composed 4,096-byte v1 transaction against ONLY the caller's explicit `allowedAdditionalPrograms` plus write-intent binding.

## Constants and runtime gate

| SDK constant | Policy constant | Value |
|---|---|---|
| `HELIUS_SHIELDED_POOL_PROGRAM_ID` | `@Solana.privacyPoolProgram` | `ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW` |
| `HELIUS_USER_REGISTRY_PROGRAM_ID` | `@Solana.privacyRegistryProgram` | `regy3WAeRXMYuMYxr5iK3Bf9Arr3PcxGxyzAddbiqDQ` |

`HELIUS_SPR_INSTRUCTION_TAGS` exports instruction tags: `createRingConfig: 8`, `updateRingConfig: 9`, `updateRingConfigOwner: 10`, `setRingActivation: 11`, `deposit: 15`, `transact: 16`, `mergeTransact: 17`, `ringDeposit: 18`, `ringTransact: 19`, `ringMergeTransact: 20`, `ringAuthorityTransact: 21`, `createCache: 22`, `closeCache: 23`, `publicWithdraw: 24`.

- `@Solana.privacyPoolProgram` and `@Solana.privacyRegistryProgram` are compile-time address constants usable anywhere `@Solana.invoke` runs.
- `@Solana.ixCount`, `@Solana.ixProgram`, `@Solana.ixData`, `@Solana.ixAccount`, `Bytes` document fields, and generalized relayer `funder` are **source and local-validator ready** and remain **gated on devnet and mainnet** until the cluster runtime upgrade ships ([policy-primitives.md](policy-primitives.md#instruction-introspection-bytes-fields-and-relayer-funder)).

## Derive app PDAs

Bounded signs CPIs for `@escrow` (`sha256("bounded_escrow" || appId)`) and named PDAs (`@Solana.signerAccount(name)`, `sha256("bounded_pda" || appId || name)`).
Use `deriveBoundedProgramOwner` to compute the exact PDA and wrap it as a Helius `ProgramOwner` or `ShieldedPda`:

```ts
import { deriveBoundedProgramOwner } from "@bounded-sh/client";

const appEscrow = await deriveBoundedProgramOwner("my-app-id");
const namedEscrow = await deriveBoundedProgramOwner("my-app-id", "escrow");
const ringAuth = await deriveBoundedProgramOwner("my-app-id", "ring_auth");
const shieldedEscrowPda = await namedEscrow.toShieldedPda({ viewingKey });
```

## Default Ring escrow

Store only public commitments, ciphertexts, and status in Bounded while `@Solana.signerAccount("escrow")` owns and releases shielded UTXOs via CPI to `@Solana.privacyPoolProgram`.

```json
{
  "privateEscrows/$escrowId": {
    "onchain": true,
    "fields": { "commitment": "String!", "nullifierHash": "String", "ciphertext": "String!", "status": "String!", "arbiter": "Address!" },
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
import { createPrivacyClient, composePrivateSet } from "@bounded-sh/client";

const privacy = await createPrivacyClient({ appId: "my-app-id", proverMode: "local", solanaRpcUrl });
const derivationSeed = await wallet.signMessage(privacy.getDerivationMessage(wallet.publicKey));
const walletKeys = privacy.deriveKeysFromSignature({ solanaPublicKey: wallet.publicKey, derivationSeed });
const escrowOwner = await privacy.deriveBoundedProgramOwner("my-app-id", "escrow");

const transferIx = await privacy.transfer({
  wallet: shieldedWallet,
  keys: walletKeys,
  destination: escrowOwner.programOwner.address?.(escrowViewingPubkey),
  amount: 5_000_000n,
});

const composed = await composePrivateSet({
  appId: "my-app-id",
  privacyInstructions: [transferIx],
  boundedWrite: {
    authority: wallet.publicKey,
    documents: [{ destinationPath: "privateEscrows/escrow-42", document: { commitment, ciphertext, status: "funded", arbiter } }],
  },
  feePayer: wallet.publicKey,
  blockhash: latestBlockhash,
  computeUnitLimit: 600_000,
  signers: [wallet],
});
```

## Custom Ring and auditor view

Govern Custom Ring allowlists, freezes, and compliance recovery via `@Solana.signerAccount("ring_auth")` on `isPassthrough: true` action collections so transfers pay zero document rent.

```json
{
  "ringMembers/$member": {
    "onchain": true,
    "fields": { "allowed": "Boolean!", "frozen": "Boolean!" },
    "rules": { "read": "true", "create": "@user.address == @const.RING_ADMIN", "update": "@user.address == @const.RING_ADMIN", "delete": "false" }
  },
  "ringTransfers/$txId": {
    "onchain": true,
    "isPassthrough": true,
    "fields": { "ringId": "String!", "nullifierHash": "String!", "encryptedAuditMemo": "String!" },
    "rules": { "read": "true", "create": "get(/ringMembers/@user.address) != null && get(/ringMembers/@user.address).allowed == true && get(/ringMembers/@user.address).frozen == false", "update": "false", "delete": "false" },
    "hooks": {
      "onchain": {
        "create": "@Solana.invoke(@Solana.privacyPoolProgram, [{ address: @Solana.signerAccount('ring_auth'), writable: false, signerName: 'ring_auth' }], @Bytes.concat(@Bytes.u8(19), @Bytes.utf8(@newData.nullifierHash)))"
      }
    }
  }
}
```

```ts
import { createPrivacyClient } from "@bounded-sh/client";
import { SignedTeePolicy } from "@heliuslabs/spr";

const privacy = await createPrivacyClient({
  appId: "my-regulated-ring-app",
  proverMode: "tee",
  proverUrl: "https://prover.helius-rpc.com",
  solanaRpcUrl,
  proverTee: new SignedTeePolicy({ network: "mainnet" }),
  viewingKey: localViewingKey,
});
const ringAuth = await privacy.deriveBoundedProgramOwner("my-regulated-ring-app", "ring_auth");

await privacy.ringDeposit({ tree: poolTreeAddress, depositor: wallet.publicKey, ringAuth: ringAuth.pda, layout, payload });
await privacy.ringTransact({ proofInputs, ringProgramId, keys: walletKeys, payer: wallet.publicKey, inputTrees: [poolTreeAddress], outputTree: poolTreeAddress, ringAuth: ringAuth.pda, inputs, treeContexts, encodedData });
await privacy.ringAuthorityTransact({ proofInputs: recoveryProofInputs, ringProgramId, keys: authorityProofKeys });

const auditor = privacy.createAuditorView({ auditorLabel: "compliance-desk", ringProgramId, firstNullifier });
const decrypted = auditor.decryptUtxo(ciphertext, txViewingPubkey, salt, 0);
```

## Anonymous relayer and sibling introspection

Keep the user's real wallet off the transaction by proving ownership inside the proof (`proveAnonymousRingTransact`), signing Bounded authority with a one-time `EphemeralSigner` (always call `ephemeral.destroy()` in `finally`), and submitting through a relayer.
Pair sibling XARK or post-quantum STARK verifier instructions by opting their program IDs into `allowedAdditionalPrograms` and checking them with `@Solana.ix*` and `Bytes` on an `isPassthrough: true` collection.

> **Runtime gate:** `@Solana.ixCount`, `@Solana.ixProgram`, `@Solana.ixData`, `@Solana.ixAccount`, `Bytes` fields, and generalized relayer `funder` are source and local-validator ready; they remain gated on devnet and mainnet until the cluster runtime upgrade ships.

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
const privacy = await createPrivacyClient({
  appId: "my-anon-app",
  proverMode: "custom",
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
      payer: relayerFeePayerPubkey,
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
