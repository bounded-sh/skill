# Fee split - reference policy

A Meteora launch (bonding curve → DAMM v2 graduation) whose trading fees are split 55%
treasury / 25% creator / 20% platform, written as a Bounded policy. The rates are an
example. **Reference-only**: `bounded.json` has no `appId`; never deploy it as is. No
live run on a real network has been recorded.

Read [../../docs/oapps-tokenomics-fee-split.md](../../docs/oapps-tokenomics-fee-split.md)
for the walkthrough.

## Files

- `policy.json` - the policy, with the four anti-snipe decay arguments.
- `policy.verify-today.json` - the same policy without those four arguments.
- `keeper.js` - the scheduled function body; it only claims.
- `bounded.json` - `protocol: realtime_mainnet`, reference-only.

## Proof report (optional, experimental)

```
bounded verify --experimental                                   # uses policy.json (per bounded.json)
bounded verify --experimental policy.verify-today.json
```

The report is opt-in ([formal verification](../../../bounded-backend/docs/formal-verification.md)) and does not show that a Meteora transaction can execute.

## The 11 collections

| Collection | Onchain | Role |
|---|---|---|
| `admins/$userId` | no | keeper/admin identity set |
| `vaults/$vaultId` | yes | create the `treasury` + `feepool` PDAs (idempotent) |
| `launch/$launchId` | yes | launch config: creator share 100, decay 50%→3% |
| `pools/$tokenId` | yes | mint + open the virtual pool, with `feepool` as its creator |
| `trades/$tradeId` | yes | trading passthrough |
| `claims/$claimId` | yes | permissionless pre-migration claim into `feepool` |
| `distributions/$distId` | yes | pre-migration split: treasury 5500 / creator 2500 / platform 2000 bps |
| `dammClaims/$claimId` | yes | permissionless post-migration claim + leftover sweep |
| `distributionsPost/$distId` | yes | post-migration split, same bps |
| `builds/$buildId` | no | build allowance (`rollingSum` cap) |
| `heartbeat/$id` | no | keeper heartbeat + `schedule` → `functions.keeper` (`actAs`) |

## What's enforced vs trusted

See the doc's [ENFORCED vs TRUSTED vs NEEDS LIVE PROOF](../../docs/oapps-tokenomics-fee-split.md#enforced-vs-trusted-vs-needs-live-proof).

The placeholder constants (`OAPP_MINT`, `CREATOR`, `PLATFORM`, `KEEPER`, `FOUNDER`) are
swapped for the real mint, recipient wallets, and founder user id at launch.
