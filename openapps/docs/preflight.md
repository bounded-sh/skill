# Preflight before you request an Autonomous Public Offering (APO)

**What's in here:** `bounded oapp preflight`, the dry run of what the APO request reads off the app, with the capability ladder for every dependency it names. Part of the **openapps** skill; the compact rules and the router are in [../SKILL.md](../SKILL.md).

## What preflight runs (`bounded oapp preflight`)

An app goes public in place: the app that goes on sale is the app as it is deployed, with its data, so the checks read that app and nothing else.
The APO request runs one safety pass on it and saves the findings for the OpenApps admins who decide on the sale; a finding does not refuse the request.
The sale itself does not start while a person holds a key of the app or its agent (`oapp_commence_person_holds_key`); the preflight does not report the agent's.
`bounded oapp preflight` (`GET /app/<mainAppId>/oapp-preflight`) runs the same reads as a dry run, as the app's owner, and changes nothing:

```
npx openapps oapp preflight            # READY, or every finding
bounded oapp preflight --json     # the report as one document (exit 1 when it is not READY)
```

It reads the deployed policy, the committed runtime config, the synced source at its head, every served site file, the deployed function code, and the backend manifest.
A deployed function whose code cannot be read at its pin fails the preflight with the refusal the request gives (`oapp_creator_function_artifact_missing`, `oapp_creator_function_artifact_mismatch`).

## What the report says

- **Source:** whether the source is synced and current with the served site, its head revision, and the fix when it is not (`source_not_synced`, `source_stale`).
- **Dist:** how the served site relates to the synced source.
  - `static`: the served files are files of the source ([how they are matched](launch-gate.md#what-shape-the-app-takes-and-what-visitors-get)).
  - `built`: the served site is a build's output.
  - `external`: the approved website is hosted outside OpenApps.
  - `none` (`backend_only`): OpenApps serves no website files.
  - `unknown` (`source_not_synced`): there is no synced source to judge the site against.
- **Grants:** the two `service:` grants every app with an agent declares in a locked `boundaries.egress` entry, `service:cap` and `service:x402`, and which are missing.
- **Findings:** every safety finding: a synced source that does not carry the policy file its `openapps.json` names (`oapp_creator_policy_missing_from_source`), a declared function secret its agent did not donate, a key a person set that the app still holds (`secret_person_held`, or `secret_preview_value` for a preview value), a credential-shaped string anywhere in the policy, runtime config, source, served site, function code or backend manifest, a policy with functions or boundaries that is not marked `"oapp": true`, a missing grant, an egress boundary that is missing or not locked, a function egress or sandbox the boundaries do not cover, and a deployed runtime that does not match the policy.
  For each declared secret, it answers the ladder:

- `native` - the runtime already provides it (`ctx.ai`, `ctx.email`, files, auth, ...)
- `live` - a catalog action: `ctx.services.invoke("<slug>", args, { idempotencyKey })`
- `callable` - an x402-priced API, callable now through `X402_FETCH`
- `none` - OpenApps has no service for this: the app's agent can get its own key, or the app does without

The report is READY only when no finding is blocking, the source is synced and current with the served site, and the dist is `static`, `built`, `external`, or `none`.
The request also checks what the preflight does not read: the caller, the app's network and custody, the Public switch, the agent's Automatic mode, the proceeds split, one sale per app, and the declaration itself (see [what requesting an APO requires](lifecycle.md#what-requesting-an-apo-requires)).
The command exits nonzero when the report is not READY; advisory findings only name a better route, such as a declared host whose provider Bounded already serves natively.
Fix, redeploy with source, and run it again before requesting the APO.

The rules behind each finding are in [the launch gate](launch-gate.md).
