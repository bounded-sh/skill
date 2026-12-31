# The oApp lifecycle: Owned, on sale, publicly owned

**What's in here:** how an oApp starts with its own agent, how its live app and previews get different values, the three modes an app is in, running an Owned app's agent on your own computer, what requesting its Autonomous Public Offering (APO) requires, what happens during and after the token sale, why every oApp runs on mainnet, and source sync. Part of the **openapps** skill; the compact rules and the router are in [../SKILL.md](../SKILL.md).

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [One app and its agent, from the start](#one-app-and-its-agent-from-the-start) | - | L24-L37 |
| [Live values and preview values](#live-values-and-preview-values) | - | L39-L49 |
| [The three modes](#the-three-modes) | - | L51-L73 |
| [The automatic check](#the-automatic-check) | - | L75-L87 |
| [Running an Owned app's agent on your own computer](#running-an-owned-apps-agent-on-your-own-computer) | - | L89-L118 |
| [From Owned to publicly owned](#from-owned-to-publicly-owned) | - | L120-L154 |
| [Backing before the sale](#backing-before-the-sale) | - | L156-L166 |
| [What requesting an APO requires](#what-requesting-an-apo-requires) | - | L168-L195 |
| [oApps run on mainnet](#oapps-run-on-mainnet) | - | L197-L210 |
| [Source sync](#source-sync) | - | L212-L249 |
<!-- toc:end -->

## One app and its agent, from the start

An OpenApps app is two Bounded apps that stay together for its whole life: the app people use, and the root app of its agent.
The agent is a Hermes agent with its own computer, and it exists from the moment the app is created on openapps.xyz.
An app starts one of two ways:

- **From scratch:** the creator creates it on openapps.xyz, and the agent builds the first version.
- **From an existing Bounded app:** the creator hands an app they already built (with `bounded init`, `bounded deploy`, and `bounded site deploy`) to a new agent.
  The agent's computer works from a clone of the app's synced source, so the handover is refused with `user_app_source_not_synced` until a deploy with source lands.
  An app that already belongs to an agent is refused with `user_app_already_attached`, and one whose billing is set to another account or pool with `user_app_billing_bound`.
  An app already on Solana mainnet under the owner's own wallet must first transfer its on-chain owner role to OpenApps custody (`user_app_custody_transfer_required`): one transaction the owner's wallet signs, and the app itself stays the owner's.

An APO never copies anything.
The app that goes on sale, and the app its holders later govern, is the same app with the same agent.

## Live values and preview values

The agent tests a change on a preview: a separate app on the test network, with its own app id, data and address.
Values that differ between the live app and its previews belong in two places:

- **Keys** go in secrets (never in source; only the creator sees the Keys panel in Fine print, which lists names, never values). The live app reads `bounded secret put NAME`, every preview reads `bounded secret put NAME --preview` (live values never reach previews), `bounded secret put NAME --agent --host <host>` seals a key on the agent's computer sent only to those hosts, and `bounded secret put NAME --app-id <sub-app>` sets a key directly on a managed sub-app (`ctx.apps`) that the agent cannot replace.
- **Everything else** that differs (a network name, an RPC host, addresses, caps, a schedule's cadence) goes in policy `constants` with an [`environments` block](../../bounded-deploy/docs/environments.md). The base `constants` hold the test values, and the entry whose `appId` is the live app holds the live ones.

A release applies the entry whose `appId` is the live app: its constants, its schedule cadence, and the functions scoped to it.
A preview matches no entry, so it gets the base constants and none of the functions scoped to an entry.
Functions read the resolved values as `ctx.constants`.

## The three modes

Who controls the app is its mode.
The same agent keeps working in every mode.

| Mode | Who controls the app | Who approves a release or a governed action |
|---|---|---|
| Owned | its creator and co-creators | the first authorized approval or veto decides the exact terms immediately |
| On sale | the platform, while the app's token sale runs or settles | nobody; the only release that can ship is a repair the Gauntlet asked for, which the platform approves |
| Publicly owned | participating token holders | one Support/Veto ballot for the full period, weighted by the tokens participants lock |

The [app agent's wallet](app-agent.md) can take in-app actions the policy allows, subject to sale restrictions and the app's spending and approval rules.
The agent can ship ordinary work immediately after checks, or invite objections in Discussion for as long as the decision warrants.
Object advises the agent and never casts a vote.
The constitution, its settings, new financial authority, spending beyond [existing authority](launch-economics.md#the-agents-daily-limit) and any reserved decisions require formal review.
The current settings govern even a change to those settings (24 hours by default).
Veto wins only with more weight than Support.
A tie proceeds, silence proceeds unless disabled and an explicit requirement for positive approval needs a real yes (more Support than Veto).
A release hold requires approval.
With no eligible decision makers, silence grants nothing.

On sale and on a publicly owned app there is no owner: no creator's chat, no creator's approval, and no creator's settings.
The agent runs on its own schedule and talks to people in the app's Discussion.

## The automatic check

While the agent runs on its own, a free automatic check looks for anything new and starts a run when it finds work.
It looks every 15 minutes unless the app has a shorter interval, a whole number of minutes from 5 to 15.
The interval in effect is the one the agent set, else the one saved in the app's AI settings, else 15.

- The agent sets it with its `set_check_interval` tool, on any app, at once and with no approval.
- On an Owned app the creator or a co-creator sets it to 15, 10 or 5 minutes on the app's page (Constitution, Fine print, My limits, Full AI controls, Checks).
  A save there with a different interval replaces the one the agent set.
- The same save is `POST /oapp/<rootAppId>/ai-settings`, which `platform_api` on `npx openapps mcp` reaches.
  Its body is `{ expectedRevision, settings }`: the `revision` and the whole `settings` a GET of that route returns, with `settings.checkIntervalMinutes` changed.
- The interval is also the soonest the agent can ask for its next run (`nextRunInHours`) or book a later look (`schedule_check` `afterMinutes`).
- A check is free; a check that starts a run spends a run, so a shorter interval can start more runs.

## Running an Owned app's agent on your own computer

While an app is Owned, its creator or a co-creator can run its agent on their own computer: `bounded agent connect <app>` (an app link, name or id, or no argument inside the app's clone).
Claude Code is the default engine and must be installed and signed in with its own login.
Use `bounded agent connect <app> --engine codex` to run with Codex CLI 0.171.0 or newer on macOS or Linux instead.
Codex needs its own ChatGPT account login in the dedicated profile the command uses; if that login is missing, follow the exact login command the CLI prints and reconnect.
The agent uses that person's own Claude or Codex plan, so the app pays nothing for the agent's thinking; the app still pays for its hosting, its data, paid tools and any use of its cloud computer.
These are the two supported engines.

`--model` selects the model for the chosen engine, such as `bounded agent connect <app> --model sonnet` or `bounded agent connect <app> --engine codex --model <codex-model>`.
Without `--model`, the engine uses its own default model.
`--effort` requests the local agent's reasoning effort, for example `bounded agent connect <app> --model sonnet --effort high` or `bounded agent connect <app> --engine codex --effort high`.
For Claude Code, the choices are `low`, `medium`, `high`, `xhigh` and `max`.
Claude Code can [lower the request](https://code.claude.com/docs/en/model-config.md#adjust-effort-level) to a level supported by the model or allowed by its settings.
The startup check confirms that Claude can answer.
OpenApps cannot verify the effort level Claude applies.
For Codex, the choices are `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` and `ultra`.
Choose a level supported by your model.
Leave off `--effort` to use the local runner's default for the selected model.
Each run reports the model and token usage; Codex reports gross token usage for the run.

- One computer per app at a time. Ctrl-C disconnects and stops the run in progress.
- While connected, the creator's and co-creators' chat messages, [the automatic check](#the-automatic-check) and full runs run there. The command waits to be sent a run; it does not poll.
- Each run works in its own folder under `~/.bounded/agents/<app>/`, signed in as the app's agent, never as the person. Claude Code's sandbox confines the agent's commands to that folder and to the OpenApps, source and npm hosts and the app's own site.
- The agent commits and pushes a `work/<runId>` branch. The folder starts again from `main` at every run, so work not pushed when a run ends is gone.
- Filing a release, signing in to a website as the app's account, wallet signing, card checkout and human help run on the app's own cloud computer, which the app pays for. The agent hands that work over itself.
- The app's page offers three places for the agent to think: In the cloud, On my computer when it's on, and Only on my computer.
  - On my computer when it's on: when the computer is off or does not answer within 15 seconds, the same run starts in the cloud.
  - Only on my computer: when the computer is off the agent waits and starts no paid run by itself; messages are answered when the computer connects, and work that needs the cloud computer waits for the creator's Start run.
- An app in its APO or publicly owned cannot connect: its agent runs only in the cloud.

## From Owned to publicly owned

1. **Owned: build locally or with the agent.** An external coding agent acting for the creator can use [direct frontend publishing](../../bounded-deploy/docs/quickstart.md#publish-an-owned-openapps-frontend-from-local-source) without an app-agent run, subject to the platform's checks.
   The app's own agent works on previews and submits the actual release for checks, including when using your connected computer.
   Automatic lets the agent choose worthwhile work.
   While Owned, the creator and co-creators have equal final say over product direction within the constitution.
   After APO, that authority ends unless the active constitution grants it explicitly.
   Product direction cannot waive a release hold or grant spending or approval rights.
   A release publishes the app to Solana mainnet (see [oApps run on mainnet](#oapps-run-on-mainnet)).
2. **Request the APO.** The creator submits the storefront (name, ticker, description, images), the constitution, and accepts the terms: see [what requesting an APO requires](#what-requesting-an-apo-requires).
   The platform checks the saved declaration and holds the app as soon as the request succeeds.
3. **An admin starts the sale.** An OpenApps admin reviews the request and can start the sale or return the held app to its founder.
   Ordinary external production releases pause while the app is held.
   Existing backings are converted to auction orders before the opening countdown begins.
   If a conversion fails, the sale stays in preparation and accepts no public orders; an admin must retry or return the app.
   The platform continues to hold the app: it has no owner, and nobody but its agent can change it (owner and collaborator changes are refused with `managed_app_mutation_forbidden`).
   The app keeps the address it already serves, and the sale, its listing, and the constitution appear on openapps.xyz.
4. **During the sale.** The Gauntlet runs 15 checks on what the app serves; graduation requires a pass or an explicit admin waiver for this sale.
   An attempt starts when the sale starts and again after each release during it, and the agent's periodic check asks for one whenever the app is owed one.
   Its public record is `GET /public/oapps/<rootAppId>/gauntlet/attempts`, newest first (`limit` 1 to 20, default 10; page on with the answer's `nextCursor` as `cursor`).
   The bidding deadline and the Gauntlet deadline are separate: the current bidding window is 24 hours, followed by up to 48 hours for the remaining launch requirements.
   Read the sale's actual opening, closing, and grace timestamps; the venue can configure the bidding duration and opening countdown.
   A waiver only skips the Gauntlet requirement; it does not bypass the minimum raise or create a pool before bidding closes.
   Nothing changes on the app except a repair the Gauntlet asked for, which the agent releases and the platform approves.
   No proposal can be filed while the sale runs.
5. **The sale ends.**
   After graduation the former creator has no special authority.
   Holders decide formal changes, including changes to the constitution and daily limit.
   A failed or expired sale hands the app back to its owner exactly as it was, and it is Owned again.
   Once bidding has closed with the raise and Gauntlet requirements met, the sale waits for an OpenApps admin to launch its coin, for every launch type; after that click the platform completes the launch on its own, including token creation, pool creation, and the creator and venue payouts, even when nobody has the page open.
   A launch recovery control resumes outstanding steps; it never reopens bidding or creates a second pool.
   An operator can also do both: hand an app back while no sale can still succeed (for a request whose sale never started, that declines it), and make a graduated app's hold permanent.

**An app has one sale.**
An APO request for an app that already had a sale is refused with `oapp_opening_sale_exists`, including after a failed sale.

## Backing before the sale

New backings are no longer offered.
A backing made before that is escrowed USDC with one of four maximum market caps ($25K, $50K, $100K or $250K, rounded to the sale's price grid), not a purchase of an already launched token.
It cannot be edited, and it stays withdrawable in full until the sale starts.
A sale's saved `ccapledgeterms/<rootAppId>.backerInterval` says whether it reserves a backer-only first interval: the time the sale's schedule takes to release its first 1/24.
When the schedule runs evenly to the close, that is 1/24 of the bidding window, one hour of a 24-hour sale.
A sale that sells a final batch together at the close spreads only the rest across the window, so its interval runs longer: about 1.4 hours of a 24-hour sale whose final batch is 30% of the sale.
When disabled before Start by OpenApps, public funding opens at the scheduled start; the agent cannot change this term.
When enabled, only the converted backing orders participate during it; ordinary orders become available after that interval clears.
The countdown before bidding and this first bidding interval are separate.

## What requesting an APO requires

The request is `POST /app/<mainAppId>/oapp-opening` on the developer API, from the owner's own account, after the app has its agent.
A refusal is `{ ok: false, error: "<code>", message? }`; show `message` when it is present, because it is written for the creator.

| Requirement | Refusal |
|---|---|
| The caller owns the app | `owner_required` |
| The app has its agent attached | `oapp_opening_agent_not_attached` |
| The app is not already on sale or publicly owned | `oapp_opening_already_started` |
| Neither the app nor its agent is being deleted | `oapp_opening_app_being_deleted` |
| The declaration has exactly the shape below | `invalid_oapp_opening_declaration`, `invalid_oapp_opening_slug`, `invalid_oapp_opening_storefront`, `invalid_oapp_opening_constitution`, `invalid_oapp_opening_intent`, `invalid_oapp_opening_terms` |
| The venue's record of the agent is complete, and its treasury names the creator's wallet | `oapp_opening_agent_record_unavailable` |
| The app runs on mainnet under the OpenApps custody key: from the end of its setup when its agent built it, from the agent's first release when it already existed (see [oApps run on mainnet](#oapps-run-on-mainnet)) | `oapp_opening_mainnet_custody_required` |
| The app is public: its page, its site, and its source | `oapp_opening_public_app_required` |
| The split of sale proceeds is final: there is none, or it is sealed | `oapp_opening_proceeds_split_unsealed` |
| The app never had a sale | `oapp_opening_sale_exists` |
| The app has synced source | `oapp_app_release_source_not_synced` |
| The app passes the APO safety checks | see [the launch gate](launch-gate.md) |

An app that publishes while the request reads it is refused with `oapp_opening_app_changing`; ask again once it has settled.

The founder submits `storefront`, `constitution` and `acceptedTerms`.
The sale launches on Meteora: a request that names pump.fun (`economicModel: "pump-v1"`, `quoteMint` or `creatorFeeBps`) is refused with `oapp_opening_pump_off`.
The constitution has seven text sections (`preamble`, `purpose`, `objectives`, `tools`, `skills`, `workflow`, `safetyRules`), each up to 4000 bytes, including empty sections.
The platform reads the current managed source, privacy evidence, models and spending limits.
The request runs no agent and requires no redeployment of the original external site.

Once the sale has started, `GET /public/oapps/<rootAppId>/opening` reports it: `phase` is `sale`, `open`, or `returned`, and it answers 404 `oapp_opening_not_found` before that.

## oApps run on mainnet

An oApp's app runs on Solana **mainnet** (`realtime_mainnet`), even when its policy has no onchain collections.
You do not choose this and you do not pass `--protocol`: an app its agent builds from scratch is created on mainnet, an existing off-chain app moves there with the agent's first release request, and every release publishes there.

- **The on-chain owner is an OpenApps custody key**, not your wallet and not the platform admin.
  That is what lets the platform publish the app's policy updates with no person holding the key that owns it.
  An ordinary `--create --protocol realtime_mainnet` app is different: that one is owned by *your* wallet, and its only possible move is the one-time hand-over to OpenApps custody when you give it to an agent (see **bounded-onchain**).
- **Records do not move to mainnet.** When an off-chain app moves, its policy is deployed for mainnet, and anything its `onchain: true` collections held on the simulator stays behind: those collections start empty on mainnet.
- **Previews stay on Poofnet** (simulated money), by design, so prove money paths there.

The venue's sale network is separate from the app's workload network.
A test venue may run its auction, token and pool on Solana Devnet while the app itself still follows the mainnet release rules above.
Use that venue's Devnet USDC and explorer links; a Devnet balance cannot pay for real operating credits.

## Source sync

The agent works from the app's synced source, and so does the APO request: the app must serve a release whose source is synced.
Source rides the deploy; there is no separate register or sync machinery.
`bounded init` turns it on for every new project; an older project enables it once in `bounded.json`:

```json
{ "sourcePush": true }
```

With that set, every `bounded site deploy` (and `bounded deploy`) also pushes the project source tree to the app's cloud source repository and prints `source synced: <sha>`.
One-off control: `--with-source` / `--no-source` on the deploy commands.
An app headed to OpenApps must deploy with source ON, so the agent can release future changes from the managed source.

Right after a canonical `site deploy --with-source`, attach the exact source that produced the live site to its deployment:

```bash
out=$(bounded site deploy ./dist --app-id <app-id> --with-source --json)
bounded site publish-source --app-id <app-id> \
  --deploy-id "$(jq -r .deployId <<<"$out")" \
  --rev "$(jq -r .sourceSync.sha <<<"$out")"
```

`publish-source` attests that this source revision produced the live deployment, so the platform can show and edit that exact source.
Only the account that published the live site can run it.
The deployment must still be the live one and the revision the app's current source head, and the deploy must keep its editing base (no `--no-editing-base`).
On `direct_source_head_changed`, `direct_source_site_changed`, or `direct_source_base_unavailable`, redeploy with `--with-source` and attach the new revision.

A draft whose site you published this way can be handed to one person as their own copy (a claim-only personal version) only if its attached source is exactly the source the app was installed with plus one new top-level folder, say `site/`, that holds exactly the served files at the same paths:
- No other file is added, removed or changed: not `policy.json`, `package.json`, `OPENAPPS.md`, `README.md`, `src/` or `.gitignore`, and no file mode (no symlinks or executables).
- The one other allowed change is `build` in `openapps.json`, set exactly to `{"command":"rm -rf dist && cp -R site dist","output":"dist"}`; or leave it as installed.
- The folder name is plain (letters, digits, `.`, `_`, `-`, starting with a letter or digit, not ending in `.`; not `dist`, `node_modules`, a Windows device name like `CON` or `LPT1`, or any installed top-level name in any letter case), and nothing in it has a `.git*` name.
- Every file in it is a regular file served byte for byte at the same path, and no text file in it names the app's id or its root app id.
- Images, fonts, media and PDFs may sit in the folder (for example `site/img/`) so a rebuild keeps them.
- Any other binary refuses, and so does any file over the 5 MB source cap anywhere in the source, installed or not; an SVG is text and matches like any source file.

Start from `bounded clone <app-id> draft`, run `git -C draft checkout -- .` to undo the clone's own edits to the project config and `.gitignore`, add `draft/site/`, check that `git -C draft status --porcelain` lists only `site/` (and `openapps.json` for the copy build), then deploy `site` with `--with-source` from `draft` and run `publish-source`.
A broken rule refuses the offer with `personal_versions_direct_site_<rule>`.
