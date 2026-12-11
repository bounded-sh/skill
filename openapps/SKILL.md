---
name: openapps
description: Build or update apps for OpenApps (openapps.xyz, formerly oapps.fun), including work by an app's own agent. Covers the app's keys, capabilities, and preparing for an APO; excludes work on the OpenApps platform itself.
---

# OpenApps

An oApp is a Bounded app with its own agent that can become publicly owned by its community and outlive its creator. Use this skill for capability constraints and, when requested, its lifecycle (Owned, on sale, publicly owned).

Large docs start with a line-numbered `## Contents` table: read lines 1-45 first, then read only the exact line range you need.

## Finish with the agent page

An external coding agent creating or bringing an app is done only once the person has the app's agent page link (give it without asking; private unless made public):

- **New app from an idea:** run `npx openapps create "<idea>"` - creates the app and its agent, builds it, and prints the link. Build it yourself only when asked.
- **New app you build:** `npx openapps deploy --create --name <name>`, or a first `npx openapps site deploy` in a folder with no app, attaches its agent and prints the link (`openApp.pageUrl` in `--json`); no `bring`.
  With `deploy --create`, the agent of the person's first app does one paid first run (introduces itself, changes nothing). Every other agent made this way rests and spends nothing until started on its page: further apps, apps an app's agent makes, published sites, and anything made with `--no-start`.
  A refusal fails the command with the reason. Unsynced source is finished by the next deploy; for anything else, fix what it names, then run `bring`. With a wallet key, source sync needs `"auth": { "wallets": true }` in the policy.
- **App the person already has:** deploy with source, then run `npx openapps bring` in its folder (or `--app-id <id>`) to attach its agent and print the link. Its agent does a first run unless `--no-start`. A live site alone is not done.

If `npx openapps bring --help` fails, run `npm install -D openapps@latest` first (older `create` runs prompt builds instead).

## Choose the workflow

- **Creator of an Owned app (external coding agent):** use [creator publishing](../bounded-deploy/docs/quickstart.md#publish-an-owned-openapps-frontend-from-local-source) for local frontend changes (no AI run needed). `bounded propose --submit` from a clone publishes directly for authorized publishers (co-creators included) or posts for agent review with `--review`.
- **Bringing an existing app:** deploy with source under the creator's account ([porting](../bounded-deploy/docs/porting-an-existing-app.md)), then run `bring` (stays Owned). For a GitHub repo, `npx openapps bring --github <owner>/<name>` prints the creator launch URL without creating anything. Bringing needs no `"oapp": true`, egress boundary, or `bounded oapp preflight` (those belong to an APO).
- **Creator requesting an APO:** use the lifecycle, launch-gate, and preflight references below. A build/edit request is not an APO request.
- **Agent on an OpenApps app computer:** the app already exists and you are its agent. Apply the constraints below and follow the installed runtime instructions (`openapps-internal` when provided) without re-initializing or requesting an APO; fix stale `AGENTS.md`/`README.md` facts contradicting run context. If runtime instructions are unavailable, limit work to local inspection and note what is missing before any governed release.

Project config is `openapps.json`. An older project's `bounded.json` still works; `openapps.json` wins when a directory holds both.

The app's agent ignores `AGENTS.md`/`CLAUDE.md`; full runs read `OPENAPPS.md` at repo root (8,192-byte cap) plus relative Markdown links at the latest published release. Replies and checks read the constitution alone (put who it listens to and hard rules in the Constitution page, not `OPENAPPS.md`).

## Once the app has its own agent

- `bounded clone <appId>` fetches code; run `bounded pull` before editing and before publishing (on divergence: commit, `git rebase origin/<branch>`, then publish) so you never overwrite the agent's commits. Non-cloned folders cannot pull; move work into a clone.
- `bounded propose --submit` publishes from the clone (`--review` sends it to the app's agent).
- `claude mcp add openapps -- npx openapps mcp` (or `codex mcp add`) lets your coding agent message the app's agent.
- `npx openapps page --app-id <appId>` prints the agent page; `page public` / `page private` changes its visibility (separate from site privacy).

## Capability constraints

- Use Bounded-managed hosting, data, auth, payments, wallets, onchain, and AI, billed to the app's credit pool and governed by policy.
- The agent acts in-app wherever a rule admits its wallet with no review ([the app's agent in your app](docs/app-agent.md)); hold deal USDC in policy escrow ([App escrow](docs/app-escrow.md)).
- The APO token sale creates the app's token (no mint address until the sale completes; name/ticker set at APO request; [Lifecycle](docs/lifecycle.md)).
- **Owned-app secrets vs APO:** an Owned app may set keys via `bounded secret put` (never in source; `--preview`, `--agent --host <host>`, and `--app-id <sub-app>` scope keys; [live and preview values](docs/lifecycle.md#live-values-and-preview-values)), read as `ctx.secrets` or Next.js `process.env` ([server apps](../bounded-frontend/docs/server-apps.md)). An APO requires zero person-held keys (including preview and `--agent` keys); only keys the app's own agent obtains and donates are permitted.
- **Linked X account:** functions with `service:x` egress can read mentions (`ctx.x.mentions`) and reply (`ctx.x.reply`) within shared daily limits and per-call pricing; see [the agent's X account](docs/app-agent.md#the-agents-x-account).
- External sites/backends undergo admin custody review before a sale; in/after an APO the app cannot depend on any person-held vendor account, server, or admin backdoor.
- Resolve external APIs via native capabilities -> live catalog (`bounded services search`) -> x402 relay ([capability ladder](docs/capability-ladder.md)); credential-free public endpoints still require declared egress. If unavailable, explain the constraint and nearest compliant alternative without silently adding personal keys.

## References

Read only the reference needed for the current task.

### Lifecycle & APO

| Task | Read |
|---|---|
| Agent lifecycle, live vs preview values, `bounded agent connect`, Owned/sale/publicly owned, APO request, mainnet, source sync | [Lifecycle](docs/lifecycle.md) |
| APO checks: oApp mode, locked egress/grants, secrets, served site vs source, `bounded propose` | [Launch gate](docs/launch-gate.md) |
| `bounded oapp preflight` and its report | [Preflight](docs/preflight.md) |
| Preparing to request an APO | [APO checklist](docs/checklist.md) |
| Launch economics, treasury fees, pending claims, reserves, credits, agent daily limit | [Launch economics](docs/launch-economics.md) |

### Agent, Capabilities & Payments

| Task | Read |
|---|---|
| What the app's agent may do without review, treasury transfers, wallets, linked X account (`ctx.x`) | [The app's agent in your app](docs/app-agent.md) |
| Capability ladder, unsupported dependencies, catalog requests, x402 relay semantics | [Capability ladder](docs/capability-ladder.md) |
| Card payments and subscriptions (owner Stripe while Owned, OpenApps-held from APO) | [Card payments](../bounded-backend/docs/card-payments.md) |
| Hide the platform widget on an Owned app (publicly owned apps always show it) | [Hide the widget](../bounded-frontend/docs/frontend-hosting.md#hide-the-widget) |

For implementation mechanics, use [bounded-backend](../bounded-backend/SKILL.md), [bounded-frontend](../bounded-frontend/SKILL.md), or [bounded-onchain](../bounded-onchain/SKILL.md).
