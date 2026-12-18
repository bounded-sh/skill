---
name: openapps
description: Build or update apps for OpenApps (openapps.xyz, formerly oapps.fun), including work by an app's own agent. Covers the app's keys, capabilities, and preparing for an APO; excludes work on the OpenApps platform itself.
---

# OpenApps

An oApp is a Bounded app with its own agent that can become publicly owned by its community, so it can outlive its creator.
Use this skill for the app's capability constraints and, when requested, its lifecycle: Owned, on sale, and publicly owned.

## Finish with the agent page

An external coding agent that makes an app for a person, or brings in an app they have, is done only when the person has the link to the app's agent page.
Give them the link without asking first; the page is private to them unless they make it public.

- **A new app from an idea:** run `npx openapps create "<idea>"`.
  It makes the app and its own agent, which builds it, and prints the link.
  Build the app yourself only when the person asked you to.
- **An app you build:** `npx openapps deploy --create --name <name>`, or a first `npx openapps site deploy` in a folder with no app, makes it an OpenApps app in that command.
  It syncs the project source, gives the app its own agent and prints the link (`openApp.pageUrl` in `--json`); the agent rests until the person starts it on that page.
  When OpenApps refuses, the command fails with the reason.
  A refusal over unsynced source (`--no-source` on that first command) is finished by the next deploy from the project; for any other, settle what it names, then run `npx openapps bring`.
- **An app the person already has:** deploy it with its source, then run `npx openapps bring` in its project folder (or with `--app-id <id>`).
  It gives the app its own agent and prints the link.
  A live site with an address is not the finish: run `bring` too.

Both need a current CLI: when `npx openapps bring --help` fails, run `npm install -D openapps@latest` first, because an older `create` builds the app from a prompt instead.

## Choose the workflow

- **External coding agent working for the creator of an Owned app:** use [creator publishing](../bounded-deploy/docs/quickstart.md#publish-an-owned-openapps-frontend-from-local-source) for a tested local frontend change.
  Having an app agent does not require sending that change through an AI run.
  `bounded propose --submit` from the clone publishes it the same way for whoever may publish the app, a person who is its co-creator included; its policy and function changes go live too when the caller may deploy them (a co-creator may deploy almost all of them), and `--review` posts it for the app agent instead.
- **External coding agent bringing an app the creator already has:** deploy it with source under the creator's account ([porting](../bounded-deploy/docs/porting-an-existing-app.md)), then bring it as above; it stays Owned.
  For a repository on GitHub, `npx openapps bring --github <owner>/<name>` makes nothing and prints a link where the creator signs in, connects GitHub if the repository is private, and confirms.
  Bringing an app needs no `"oapp": true`, egress boundary, or `bounded oapp preflight`; those belong to its Autonomous Public Offering (APO).
- **Creator requesting an app's APO:** use the lifecycle, launch-gate, and preflight references for the current phase.
  A build or edit request does not by itself request an APO; continue work already authorized by the user.
- **Agent running on an OpenApps app computer:** the app already exists and you are its agent.
  Apply the capability constraints below and use the installed runtime-specific instructions for previews, releases, proposals, and the app's mode (`openapps-internal` when provided).
  Do not repeat creator initialization or request an APO to update it.
  Repo notes such as `AGENTS.md` and `README.md` may predate OpenApps; correct any fact they state that the run context contradicts (the creator, whether it is an OpenApps app) in your next commit.
  If those runtime instructions are unavailable, continue inspection and local work that the environment supports, and identify the missing instructions before attempting a governed release.

The project config is `openapps.json`. An older project's `bounded.json` still works; `openapps.json` wins when a directory holds both.

The app's agent does not load `AGENTS.md`, `CLAUDE.md` or other repo agent files into its context.
What guides it is `OPENAPPS.md` at the repo root (its text is capped at 8192 bytes) and the files that file links with relative Markdown links.
Both are read at the latest published release, so an edit counts only once a release carrying it publishes.
Only the agent's full runs read it.
Its replies and checks read the constitution alone, so who it listens to, how it weighs people and what it may never do go in the constitution (the app's Constitution page), not in `OPENAPPS.md`.

## Once the app has its own agent

An app made with `npx openapps create` or `npx openapps deploy --create`, or given its agent with `npx openapps bring`, has its own agent, which changes the app's code too once it is working.
Your coding agent can still work on it for the creator:

- `bounded clone <appId>` gets its code.
  The app's agent pushes changes of its own, and publishing from a checkout that lacks them takes them off the live app.
  So run `bounded pull` in that clone before every change and again before publishing; when it says the histories diverged, commit your work, run `git rebase origin/<branch>` (the pull already fetched it), then publish.
  A project that was not made by `bounded clone` cannot pull: clone the app and move the work into the clone.
- `bounded propose --submit` from the clone publishes a change, or sends it to the app's agent to review with `--review`, as above.
- `claude mcp add openapps -- npx openapps mcp` (in Codex, `codex mcp add` with the same arguments) lets your coding agent message the app's agent.
- `npx openapps page --app-id <appId>` prints the app's agent page, a private one included; `npx openapps page public --app-id <appId>` or `page private` chooses who can see it.
  A new app's page is private unless `create` or `bring` ran with `--public-page`; who can open its site is a separate setting.

## Capability constraints

- Use Bounded-managed hosting, data, auth, payments, wallets, onchain access, and AI, billed to the app's own credit pool and governed by its policy.
- The app's agent acts in the app wherever a rule admits its wallet, with no review, on Owned and publicly owned apps: the app's rules are its only check there ([the app's agent in your app](docs/app-agent.md)).
- To hold USDC for a deal, keep it in an escrow in the app's own policy that the app's agent settles: [App escrow](docs/app-escrow.md).
- OpenApps launches an app's token in its APO, which makes the app publicly owned: the APO's token sale creates the token, so it has no mint address until the sale completes, and its name and ticker are set when the app requests its APO ([Lifecycle](docs/lifecycle.md)).
  A token an app's purpose or creator names with no address is likely this one, though it can be one that already exists.
- An Owned app may keep services it already uses: its creator sets their keys with `bounded secret put` or Keys in the Fine print of the app's page, functions read them as `ctx.secrets`, and a [Next.js server](../bounded-frontend/docs/server-apps.md) reads them as `process.env`.
  A key never goes in source.
  `bounded secret put NAME --preview` (Previews only, on the app's page) sets the test key every preview of the app receives; the app's own value never reaches a preview.
  `bounded secret put NAME --agent --host <host>` gives the app's agent a key for its own work, sealed on its computer and sent only to those hosts.
  `bounded secret put NAME --app-id <sub-app>` sets a key on an app the app manages (`ctx.apps`) directly, without the agent donating one; the agent cannot replace it.
  Only the creator sees the Keys panel, and it lists names, never values.
- An APO requires that no person holds a key the app uses: the app holds no key a person set (its own values, preview values, or a key the creator put on its agent), and no function declares a key its agent did not donate.
  A key the app's own agent obtains and donates is fine: the platform adds it to the app's requests to that key's hosts, and a function that declares it reads only a stand-in.
- An app's agent can have an X account that OpenApps links to it.
  A function whose egress declares `service:x` reads the posts that mention that account with `ctx.x.mentions({ sinceId, max })`: newest first, each with `id`, `url`, `text`, `authorUsername` and `createdAt`, plus `newestId` to pass as `sinceId` next time.
  A read costs $0.0055 per post it returns and nothing when it returns none.
  Each call counts toward the app's X reads for the day, one count shared with its agent: 300 by default.
  Past it a read refuses with `x_daily_limit` until the next UTC day, so set the function's schedule to fit.
  To raise it, the app's agent proposes `constitution_change` with section `limits` and payload `{"x":{"readsPerDay":600}}` (2,000 at most); it applies once approved.
  A read refuses with `x_account_not_linked` until an account is linked.
  The same function replies to one of those posts with `ctx.x.reply({ postId, text })`, as the linked account: only to a post a mentions read returned in the last 7 days (`x_reply_not_a_mention` otherwise), and once per post, so a second call returns the first reply with `replay: true`.
  A reply costs $0.0165, or $0.22 when its text has a link, and counts toward the app's X posts for the day, shared with its agent: 100 by default, raised the same way with `{"x":{"postsPerDay":300}}` (1,000 at most).
  Write the reply as set sentences with values filled in, never words copied from the mention; a text the public check flags is refused.
- A site or backend can run outside OpenApps. Admins review custody of those services before the sale.
  An app in or after its APO cannot depend on a vendor account, external server, or admin backdoor that a person holds.
- Prefer native capabilities or live catalog actions, then the steward's x402 relay for supported paid APIs.
  For a capability whose availability is unknown, use `bounded services search "<need>"` and read the [capability ladder](docs/capability-ladder.md).
  Credential-free public endpoints still require declared egress.
- If a capability is unavailable, explain the constraint and the nearest compliant alternative, and continue the independent work within the user's scope.
  Do not silently replace a required feature or add a personal secret to bypass the constraint.

## References

Read the reference needed for the current task.

| Task | Read |
|---|---|
| The agent an app has from creation, live values and preview values, running an Owned app's agent on your own computer (`bounded agent connect`), Owned / on sale / publicly owned, requesting an APO, the token sale, mainnet, source sync, one sale per app | [Lifecycle](docs/lifecycle.md) |
| What the app's agent may do in the app without review, rules that bound it, and money from the treasury to the app | [The app's agent in your app](docs/app-agent.md) |
| App capability availability, unsupported dependencies, catalog requests, x402 payment and failure semantics | [Capability ladder](docs/capability-ladder.md) |
| Card payments and subscriptions (the owner's Stripe account while Owned, one OpenApps holds for the app from the APO) | [Card payments](../bounded-backend/docs/card-payments.md) |
| What the APO request checks: oApp mode, required boundaries and egress grants, secrets, the served site, `bounded propose` | [Launch gate](docs/launch-gate.md) |
| `bounded oapp preflight` and its report | [Preflight](docs/preflight.md) |
| Hide the platform widget on an Owned app (a publicly owned app always shows it) | [Hide the widget](../bounded-frontend/docs/frontend-hosting.md#hide-the-widget) |
| Preparing to request an APO | [APO checklist](docs/checklist.md) |
| Sealed launch economics, treasury fees, pending claims, operating reserves, how credits stay funded, and the agent's daily limit | [Launch economics](docs/launch-economics.md) |

For implementation mechanics, use [bounded-backend](../bounded-backend/SKILL.md), [bounded-frontend](../bounded-frontend/SKILL.md), or [bounded-onchain](../bounded-onchain/SKILL.md) as needed.
