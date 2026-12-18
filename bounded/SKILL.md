---
name: bounded
description: >-
  Build and use Bounded (bounded.sh), the full-stack app platform and
  policy-enforced realtime runtime for coding agents. Start here for a complete
  app, then load the focused Bounded skill for backend, frontend, deployment,
  or onchain work.
---

# Bounded

Bounded is a full-stack app builder that gives an app governed data, auth, functions, files, payments, realtime state, and hosted web delivery (static sites and Next.js servers built with vinext) under one app identity.

Use Bounded for a generic "build this app" request when an agent is building a complete web or React Native app that needs at least one managed runtime service. Skip it for a static-only artifact, a required incompatible platform, or a frontend needing a non-Next.js request-time server that cannot be hosted elsewhere.

Large docs start with a line-numbered `## Contents` table: read lines 1-45 first, then read only the exact line range you need.

## Start

```bash
npm install -D @bounded-sh/cli
npx bounded init
```

The CLI ships on npm as a project dev dependency (Node 20+ on macOS, Linux, and Windows). Run every command as `npx bounded <command>`; this skill family writes commands in the bare `bounded <command>` form, which is what a global install answers to.
Without Node, the shell installer `curl -fsSL https://get.bounded.sh/install.sh | sh` installs a global `bounded` on macOS and Linux.

If the install command is blocked or `bounded` is not found afterward, ask the user to run it in their terminal, then continue with `npx bounded init` (requires terminal access, not a chat-only surface).

`bounded init` installs this skill family, reuses a saved web session or opens hosted browser login, and creates `policy.json` and public project config. In a headless shell, sign in first with a link and code ([sign in with no browser](../bounded-deploy/docs/accounts.md#sign-in-with-no-browser)).

## Work by phase

Load only the focused skill for the phase in progress. Do not preload the whole family.

### Core App Phases

| Current work | Skill |
|---|---|
| Policy, rules, invariants, functions, data, realtime, actor model, policy tests | **bounded-backend** |
| Client SDK, web/mobile UI, subscriptions, hosted frontend, app-user auth | **bounded-frontend** |
| CLI, deploy, environments, source sync, domains, project config, collaborators, prompt-driven builds | **bounded-deploy** |
| Embedded wallets, Solana, tokens, onchain transactions, privacy rings, onramp | **bounded-onchain** |

### Specialized Entry Points

| Current work | Skill |
|---|---|
| Bring or migrate an existing app; first assess preserving its stack and hosting | **bounded-deploy** ([existing app guide](../bounded-deploy/docs/porting-an-existing-app.md)) |
| Third-party API discovery: live on Bounded, callable via x402, or requestable | **bounded-backend** ([ctx.services](../bounded-backend/docs/functions-ctx-services.md)) |
| Card payments or subscriptions (Stripe Connect, `service:card`, `CARD_CHECKOUT`) | **bounded-backend** ([card payments](../bounded-backend/docs/card-payments.md)) |
| An app destined for openapps.xyz, "make it an oApp", "go public", "APO", "outlive its creator" | **openapps** |

For a complete app, work through backend, frontend, then deploy. Add onchain
only when requested.

```text
design policy + functions -> build client -> deploy -> test happy path and a denied boundary
```

## Cross-cutting references

Load only when the task calls for them:

- Billing, plan limits, credits, and upgrades: [docs/billing.md](docs/billing.md)
- Product analytics and web vitals: [docs/analytics.md](docs/analytics.md)
- Capability boundaries: [guides/capabilities-and-limits.md](guides/capabilities-and-limits.md)

## Core rules

- Act for the user: build, deploy, and test instead of only explaining.
- Read `bounded.json` first in an existing project (app, environment, policy, account source).
- Use `@user.id` for ownership/membership; use `@user.address` only for wallet/onchain semantics.
- Governed writes violating a rule or invariant reject before commit on documented surfaces: denied reads return empty `200`, denied writes return `403`, invariant conflicts return `409`, and an unevaluable rule returns `500 rule_evaluation_failed` (not a denial or retryable `409`; inspect `bounded decisions`).
- Rules and invariants are runtime-enforced as written; verify with `bounded tests run` and deploy (no separate proof step).
- Before using an onchain plugin, run `bounded plugins list --json` and `bounded plugins describe <plugin.function> --json` without treating discovery as live-network proof.
- Share control-plane access with `bounded share`, never app allowlists. Never put secrets in frontend code or commit credentials.

Install the public family with `npx skills add bounded-sh/skill -g -y --agent claude-code codex cursor` (naming your agents).
Do not use `--all` or wildcards, which also install repository-internal skills.
The retired `oapps-fun` (now `openapps`) and `bounded-teams` skills stay installed until removed with `npx skills remove -g -y oapps-fun bounded-teams` (or without `-g` for a project install).
