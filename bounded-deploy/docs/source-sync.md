# Cloud Source Sync — source rides the deploy

Bounded keeps an optional cloud copy of an app's source tree in the "Artifacts" repository.
It powers `bounded clone` / `bounded pull` and the public source page of publicly owned oApps (`/__bounded/source`).
There is no separate register/sync machinery: **a deploy either carries its source or it does not.**
An ordinary `bounded site deploy ./dist` uploads only the built static artifact and does not sync source.

## Enable it

`bounded init` writes it into every new project's `bounded.json`:

```json
{ "sourcePush": true }
```

A project created before that default, or one whose config lacks the field, adds the same line; a project that must not sync sets it to `false`.
With it set, every `bounded deploy` and `bounded site deploy` also pushes
the project tree to the app's cloud source repository and prints:

```text
source synced: <shortsha> (<n> files)
```

One-off control on either deploy command:

```sh
bounded site deploy ./dist --with-source   # push source this once
bounded site deploy ./dist --no-source     # skip it this once
```

The flag beats the config. With no config and no flag, deploys do not push
source. A failed source push after a successful deploy does not fail the deploy: the site and rules are live, but the cloud copy of the source is not this deploy's. The warning says so: an OpenApps agent would work from the last synced snapshot, and an app that has never synced cannot be handed to an agent at all.
Fix the cause it names and deploy again (`--with-source` forces one sync).

## A site published without its source

This applies to an OpenApps app, whose source is public whenever the app is public.
An ordinary Bounded app is different: its owner chooses whether its source is public, and a private source answers `404`.
Do not republish to change that; it is a setting, not a missing sync.

For an OpenApps app, the source page (`/__bounded/source`), and `bounded clone` for anyone who is not on the app, show the code the live site was built from, never the bare head of the cloud repository.
A site publish that carries its source ties the two together.
A changed site published without its source has no code tied to it.
The page then answers `503 source_visibility_unavailable` and shows nothing, to everyone, until a publish carries the source again.
Nothing fails at publish time, so the publisher does not see it happen.

This is the usual result for a project that keeps its code in its own Git repository and publishes built files from that machine: its `bounded.json` was not written by `bounded init` and has no `sourcePush` line.
Pushing to that repository does not reach Bounded; only a deploy that carries its source does.

- Check the project's `bounded.json` for `"sourcePush": true` before the first site publish, and add it if it is missing.
- After a publish, look for the `source synced:` line. Its absence means the source did not go.
- To repair an OpenApps app whose public source page answers that `503` after a site publish, publish the current site once with `bounded site deploy <dir> --with-source`. A `503` can also be a passing outage, so check the last publish first.
- A sync that rides a policy deploy moves the cloud copy but not what the page shows: the page follows the site publish.

## Canonical sites also establish the widget editing base

For a canonical frontend deploy, enabling source with `--with-source` or
`"sourcePush": true` also prepares the exact base that the hosted widget will
edit. Before uploading the site, the CLI packages the secret-safe filtered
project source together with the exact frontend files about to be deployed. It
rejects the deploy before upload if that archive exceeds any Build-base limit:

- 24 MiB compressed
- 96 MiB unpacked
- 8,000 archive entries
- 400 bytes per archive path

After the site upload, Router compares the local frontend's path, size, and
content digest set with the authoritative canonical deployment. Build then
verifies the actual `dist/**` bytes inside the archive before importing it. The
CLI accepts only a receipt for that exact app, canonical deployment, archive,
and frontend digest, then prints `widget editing base ready: ...`.

The source-repository push and this editing-base receipt are independent:

- `source synced: ...` proves that the filtered tree reached the cloud Git
  repository. A source-sync failure remains a warning.
- `widget editing base ready: ...` proves that the hosted widget has an exact
  base for the canonical site. If the site landed but this receipt was not
  established, the command exits nonzero and prints safe recovery guidance; it
  does not roll back the landed site.

Use the printed command as-is. A retry for the same canonical deployment is
pinned to its deploy id and the original frontend directory:

```sh
bounded site seed-build-base --app-id <id> --deploy-id <deploy-id> -- ./dist
```

`seed-build-base [dir]` defaults to `./dist`. It rebuilds the filtered-source
archive locally and succeeds only when that directory's frontend bytes match
the current canonical deployment. If a newer canonical deployment won the
race, redeploy those exact frontend files with `site deploy --with-source`
instead of seeding an obsolete deployment. A retired target is terminal until
it is restored, so the CLI does not print an unsafe retry for that case.

A source-only change is not a conflict: re-running the deploy (or the seed)
with byte-identical frontend bytes and changed project source refreshes the
editing base to the new source snapshot for the same canonical deployment.
The one base a CLI seed never replaces is one already carrying hosted-widget
edits (promoted lineage) - the CLI reports that distinctly, and deploying
changed frontend bytes as a new canonical deployment is what re-anchors
editing to your files.

Frontend variants are previews. `site deploy --variant ... --with-source` may
sync source, but it does not replace or re-establish the canonical widget
editing base.

## The data model

- The cloud source repo is a git repository; every push is a commit on `main`.
- Some deploys carry source, some don't — both are honest states. The repo's
  history is the ledger of which trees were synced and when.
- Authority: pushing source is part of DEPLOY authority. Whoever may
  `bounded site deploy` an app may sync the source that produced it. Tokens
  are short-lived, minted per invocation, and never logged.

## What requires synced source

- **Handing an existing app to its OpenApps agent** (Launch, "Use an existing app"). The agent's computer works from a clone of the synced source, so the venue refuses the handover with `user_app_source_not_synced` until a deploy with source lands, and a run on an app whose source is missing ends with `hermes_source_not_synced`.
- **Requesting an oApp's Autonomous Public Offering (APO).** The APO request reads the release the app serves, including its synced source revision, and is refused without one (`oapp_app_release_source_not_synced`).
  An OpenApps app's source is public whenever the app is public, and every app that opens is public.
- **`bounded clone` / `bounded pull`** - read the same repo (read-only
  tokens, `code:read` authority). Browser login is the default identity, and a
  cloned checkout keeps `account.keySource: web`; `--link` exists only for an
  explicitly selected wallet key.

## Removed legacy surface (do not suggest these)

The remote-edit era CLI surface is gone: `bounded dev`, `bounded dashboard`, the
localhost dashboard daemon and its `/apps/:appId/propose|validate|deploy` API,
and the `bounded live-edit` command group (`register`/`validate`/`deploy`, the
`liveEdit.artifacts`/`artifactPush` knobs). `bounded edit "<prompt>"` is the live
prompt-build command. A `liveEdit` block in an old `bounded.json` is ignored with a
deprecation notice; `liveEdit.artifactPush: true` is honored as `sourcePush:
true`. Editing happens in your working tree with your own tools; deploying and
source sync are the only cloud writes.
