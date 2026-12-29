---
name: bounded-deploy
description: >-
  Ship and configure a Bounded app: CLI setup, browser-backed developer login,
  deploy, hosted frontend publishing, environments, source sync,
  domains, bounded.json, collaborators, and release recovery. Part of the
  Bounded skill family.
---

# Bounded deploy

Initialize, ship, configure, and share a Bounded app. Policy authoring lives in **bounded-backend**; client SDK and app-user auth live in **bounded-frontend**.

Large docs start with a line-numbered `## Contents` table: read lines 1-45 first, then read only the exact line range you need.

## Default workflow

For a new project or a normal release, read
[docs/quickstart.md](docs/quickstart.md). The expected path is:

```bash
bounded init
bounded deploy --create --name my-app
```

`bounded init` reuses a saved web session or opens hosted browser login, writing public `bounded.json` (`"sourcePush": true`) and `policy.json`. Never put credentials in either file.

## Task router

Read only the reference needed for the current task.

### Setup, Deploy & Environments

| Task | Read |
|---|---|
| First setup, normal deploy, creator publishing an Owned OpenApps frontend, multiple app IDs | [docs/quickstart.md](docs/quickstart.md) |
| Web account login, headless sign-in, session refresh, account switching | [docs/accounts.md](docs/accounts.md) |
| Multi-environment policies: per-env app id, constants, schedule cadence, function scoping | [docs/environments.md](docs/environments.md) |
| Build an app from a prompt, iterate with `edit`, watch/cancel/gate a run | [docs/cli-reference.md](docs/cli-reference.md) (Prompt-driven builds) |
| Bring or migrate an existing app; preserve its stack where supported | [docs/porting-an-existing-app.md](docs/porting-an-existing-app.md) |

### Hosting, Domains & Source

| Task | Read |
|---|---|
| Hosted web frontend, preview, private/public access | [frontend-hosting.md](../bounded-frontend/docs/frontend-hosting.md) |
| Source sync, `--with-source`, clone, pull | [docs/source-sync.md](docs/source-sync.md) |
| Custom domains and vanity slugs | [docs/domains.md](docs/domains.md) |

### Access, Capabilities & Reference

| Task | Read |
|---|---|
| Share, access, owner mismatch, `401`/`403` | [docs/access-playbook.md](docs/access-playbook.md) |
| Third-party API discovery and requests: `bounded services search/describe/request/status` | [docs/cli-reference.md](docs/cli-reference.md) (Capabilities) |
| APO dry run: `bounded oapp preflight` | [docs/cli-reference.md](docs/cli-reference.md) (Open Apps) |
| Delete an app permanently (browser-confirmed, owner only) | [docs/cli-reference.md](docs/cli-reference.md) (`apps delete`) |
| Uncommon command or exact flag lookup | [docs/cli-reference.md](docs/cli-reference.md) |
| Local signing keys, profiles, CI key auth, legacy key-owned apps (advanced only) | [docs/key-and-account-safety.md](docs/key-and-account-safety.md) |

Do not load the local-key reference during normal onboarding; use it only when explicitly asked for local signing, CI key auth, profiles, or key-owned app recovery.

## Incident router

| Symptom / code | Action |
|---|---|
| `deploy_in_progress`, `operationId`, `recoveryCommand` | Run only the exact owner-visible `recoveryCommand` with unchanged inputs and let the CLI poll ([deploy recovery](docs/cli-reference.md#recover-an-in-progress-policy-deploy)). |
| Terminal op (`410 policy_operation_unrecoverable`, abandoned, superseded, target-mismatch, manual-intervention; no `recoveryCommand`) | Never invent a recovery command; run a fresh `bounded deploy` or escalate if operator review is named. |
| `onchain_creation_pending` / `unreadable` / `superseded` (`409`) | Re-run the SAME `bounded deploy` for that app id to resume mainnet creation. Never re-run `--create` (strands rent). |
| `onchain_creation_owner_conflict` (`409`) | Integrity fault (finalized under unexpected wallet); do not retry, escalate for operator review. |
| Site upload `canonical_apply_pending` / `in_progress` / `external_apply_unavailable` | Inspect `bounded site versions --app-id <id> --json` ([interrupted site deployments](docs/cli-reference.md#interrupted-site-deployments)); policy deploy status does not diagnose site slots. |
| Unsure if deploy slot is free or will land | Run read-only `bounded deploy status --json` (`freshDeploySafe`) and `bounded deploy preflight --json` (credit balance + `would_likely_admit/refuse/unknown`). |
| `402 deploy_credit_insufficient` on `site deploy` | Billing, not identity: run `bounded billing status`, `bounded billing topup --credits <n>`, and retry under the same identity. |
| Custom domain still pending after DNS | Run `bounded domains list --app-id <id> --env <environment> --json` and follow [domains](docs/domains.md#after-adding-dns-refresh-through-the-cli) (no provider-dashboard steps). |
| `site_control_denied` (`403`), wrong owner, `401`/`403`, `boundary_violation` | Run `bounded whoami` and `bounded access --app-id <id>` first; see [access playbook](docs/access-playbook.md) (switching accounts never bypasses boundaries). |
| `project_daily_limit_exceeded` (`429`) | Free cap (20 apps / 24h): report `limit`/`resetsAtMs`, wait, reuse a user-approved app, or upgrade; deleting apps does not free quota ([billing](../bounded/docs/billing.md#project-creation-limits)). |

## Release rules

- Read `bounded.json` first; its named `policy.json` is what deploys. Diff a policy generator's output against the committed file before running it; update or delete stale generators, never deploy stale output.
- `bounded deploy` validates/compiles and refuses invalid policies before changes (no separate proof step).
- After release-critical deploys, verify with `bounded apps inspect --app-id <id> --json`.
- Publish a site with its source (`"sourcePush": true` in `bounded.json`, or `--with-source`). An OpenApps app's source page shows only code tied to the live site, so a changed site published without its source leaves that page with nothing to show until a publish carries it; this matters most for a project built from its own Git repository, whose `bounded.json` may lack the line. See [source sync](docs/source-sync.md#a-site-published-without-its-source).
- Resolve hosted URLs from the site receipt or `bounded domains list --app-id <id> --env <environment> --json`; never invent a hostname.
- Share access via `bounded share <email-or-wallet> --role admin|developer|viewer|billing`. Never commit credentials, sessions, tokens, or secrets.
