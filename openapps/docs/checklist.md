# Checklist before requesting an Autonomous Public Offering (APO)

**What's in here:** the full checklist before the creator requests an app's APO. Part of the **openapps** skill; the compact rules and the router are in [../SKILL.md](../SKILL.md).

## Practical checklist before requesting the APO

- The app has its own agent and runs on mainnet under the OpenApps custody key: from the end of its setup when its agent built it, from the agent's first release when it already existed (`oapp_opening_mainnet_custody_required`).
  An existing app handed to an agent needs synced source first (`user_app_source_not_synced`).
- The person asking is the app's owner; nobody else can ask (`owner_required`).
- The app is public: its page, its site, and its source (`oapp_opening_public_app_required`).
- The split of sale proceeds is final: none, or sealed (`oapp_opening_proceeds_split_unsealed`).
- The app never had a sale: an app has one, and a request after a failed sale is refused too (`oapp_opening_sale_exists`).
- Boundaries were written early and cover the app's money and state rules as declared invariants, not ad-hoc checks.
  They are the trust artifact buyers read alongside your source.
- `bounded oapp preflight` is READY on the deployed app; every blocking finding it names is fixed at the source, not worked around.
- The policy is marked `"oapp": true`, and its `boundaries.egress` carries `service:cap` and `service:x402` in a locked entry; the preflight names a missing one (`oapp_opening_capability_grants_missing`).
- Every capability the app needs is native, a live catalog action, or callable through x402; for anything else the app's agent got its own key, or the app does without it.
- `policy.json` contains **no** rule, function, or egress that depends on a user-held credential, and `bounded deploy` accepts it.
- `bounded secret list` shows no key a person set, preview values included, and `bounded secret list --agent` shows no key you put on the agent: only keys the app's agent obtained and donated itself may remain.
- Functions use `ctx.ai` / `ctx.services` / `ctx.bounded` only, with no fetches to key-authenticated endpoints.
- Every external egress is declared and either credential-free, native, or relay-eligible.
- Source rides the deploy (`sourcePush: true` in `bounded.json`), and the synced tree is the real, complete project, including the policy file its `bounded.json` names.
- Any outside site or backend passes an OpenApps review of who controls it: after the sale the app cannot depend on a vendor account, server or admin access a person holds.
- If the public website is external, propose its visitor address so people can open it from OpenApps.
  Every `init({ appId })` literal names this app.
- Every script the page runs ships inside the tree: dependencies come from npm and the build bundles them.
- Set the constitution's objectives if the app has a specific purpose.
  Otherwise the agent aims to acquire and retain users and earn sustainable revenue.
  Changes after launch require formal review.
- The creator knows what the sale changes: from the moment an operator starts it, the platform holds the app and nobody can change it until the sale ends.
  A graduated sale makes the app publicly owned for good; a failed one hands it back.
- Read the venue's actual sale minimum, order minimum, opening countdown and bidding duration.
  The default countdown is one minute and bidding lasts 24 hours.
- Leave the app as it is while the request waits: a change to the app means the creator asks again before the sale can start.
- Running costs (AI spend, service calls, relayed calls + surcharge) are sane against the app's expected inflow: out of budget means frozen, and you should be able to say at what usage level that happens.
- **No refresh timers in the frontend.** Collections are live, so poll loops buy nothing and bill the app's own buckets for every open tab, forever.
  A publicly owned app has no owner standing by to tune an interval later, so a `setInterval` that re-reads data is a permanent, unbounded drain.
  Use `useQuery`/`subscribe`; see [never poll a collection](../../bounded-frontend/docs/sdk-reference.md#never-poll-a-collection).
- Anything you had to rule out is in your handoff to the user, with the reasoning, not silently dropped.
