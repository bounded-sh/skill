# Files & Search

> AI-generated media (`ctx.ai.generateImage` / `generateSpeech` / `generateMusic` / `generateVideo`) lands in these same
> policy-declared storage collections as normal file docs — same read rules, same
> URLs, same accounting. See [functions.md §media](functions-ctx-ai.md#ctxai-media-generation---images-speech-and-music-sync-video-async-jobs).


**What's in here / when to read this:** `type: "storage"` file collections
(`setFile`/`getFiles`) and `search: { fields }` full-text indexing.

Two collection features for content-heavy apps: **storage** collections store files
with the same path-scoped auth as data, and **search** declares full-text
indexing on chosen fields.

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [Files - `type: "storage"`](#files--type-storage) | System metadata vs your declared fields, Reading files back, Reading a file from a function, Saving a file from a function, Deleting a file from a function | L28-L230 |
| [Search - `search: { fields: (...) }`](#search--search--fields--) | The search query | L232-L288 |
| [Choosing between them and ordinary data](#choosing-between-them-and-ordinary-data) | - | L290-L297 |
| [Related](#related) | - | L299-L304 |
<!-- toc:end -->

## Files — `type: "storage"`

A collection declared `"type": "storage"` stores each document as a file
(blob) addressed by its path, with metadata fields you declare. Auth is exactly the
same `rules` model as any collection — so file access is scoped by path just like
data.

```json
{
  "users/$userId/files/$fileId": {
    "type": "storage",
    "fields": { "name": "String", "owner": "String!" },
    "rules": {
      "read":   "@user.id != null && $userId == @user.id",
      "create": "@user.id != null && $userId == @user.id",
      "update": "false",
      "delete": "@user.id != null && $userId == @user.id"
    }
  }
}
```

- The path scopes the file. `users/$userId/files/$fileId` with
  `$userId == @user.id` means a user can only touch files under their own id —
  the runtime evaluates that authorization rule on each direct file operation.
  The rule is not itself a guarantee of product intent. `@user.id` is the
  universal stable identity (always
  present for an authenticated user, wallet or email/social), so it's the right
  key for ownership here.
- Storage collections are offchain.

### System metadata vs your declared fields

A storage document carries **two** kinds of metadata:

- **System metadata** — populated automatically by `setFile`: `contentType`,
  `size` (bytes), `status` (`"ready"` once uploaded), `uploadedBy`, `createdAt`.
  You never set these (passing them is a 400).
- **Your declared `fields`** (`name`, `owner`, …) — set them **atomically with the
  upload** by passing `metadata` to `setFile`. They land in `@newData` for the
  CREATE rule and persist with the file — no second write, so `update: "false"` is
  fine. The server validates `metadata` against your declared `fields` (an unknown
  or reserved key is a 400, never a silent drop).

```ts
import { setFile, getFiles, get } from "@bounded-sh/client";

// Upload the bytes AND set declared fields in one call (atomic create).
await setFile("users/u1/files/avatar", file, {
  metadata: { name: "avatar.png", owner: user.id },
});
```

So a create rule can gate on the metadata you upload, e.g.
`"create": "@newData.owner == @user.id"` — the file is created only if the
`owner` you pass matches the caller. (`owner` here is an identity/ownership key, so
use `@user.id`, the universal identity — not the wallet `@user.address`.)
The field is typed `String!`, not `Address!`, for that reason: `@user.id` is a
universal account id (a Better Auth id for email/social logins), not a base58
wallet address, so an `Address!` field would reject uploads from every non-wallet
user. Use `Address!` with `@user.address` only if the example is deliberately
wallet-only.

`setFile`'s `metadata` applies on **create** only. To change an existing file's
declared fields, `set(path, {...})` it like any doc (an update — your `update` rule
must allow it). To replace just the bytes, `setFile(path, file)` again - but only
where the collection permits updates. If you pinned immutability with
`"update": "false"` (the pattern recommended below for anything a third party
fetches later, such as a token `uri`), a byte replacement is refused by design;
write a new path instead.

### Reading files back

`getFiles(path)` lists readable files with their metadata and a download URL:
`{ data: [{ path, url, metadata }] }`, where `metadata` carries both system fields
and your declared fields. For a single file you can also `get(path)` / subscribe the
storage document like any other doc.

```ts
const { data } = await getFiles("users/u1/files");
// data[0] = { path, url, metadata: { name, owner, contentType, size, status, … } }
const bytes = await (await fetch(data[0].url)).text();    // download via the returned url
```

#### `url` has two modes, decided by your read rule

The shape of `url` is not a client option - the runtime picks it by evaluating the
collection's **`read` rule against the anonymous principal** for that file:

| Read rule authorizes anonymous? | What `url` is |
|---|---|
| No (e.g. `@user.id != null && $userId == @user.id`) | a **short-lived signed link**, valid ~60 seconds, carrying the caller's identity. Fetch it now; never store it. |
| Yes (e.g. `"read": "true"`) | a **tokenless, permanent public URL**. No token, no expiry, safe to persist and hand to third parties. |

**The public URL is permanent but revocable.** It is not a signed snapshot: the
serve path re-evaluates the anonymous read rule on **every GET** against the file's
current document. Tighten the rule (redeploy a policy where that path is no longer
anonymous-readable) or delete the file and the very next request 403s, everywhere,
including links already published. So it is durable enough to mint token metadata or
a public asset URL against, and still under policy control - but treat any URL you
have published to third parties as something you must not later revoke by accident.

Two consequences worth designing around:

- **Uploads stay policy-governed.** Only `read` decides publicness; your `create`
  rule still decides who may publish. "Any signed-in user may publish their own
  small permanent public JSON" is exactly expressible: public `read`, owner-scoped
  `create`, `update`/`delete` denied.
- **Public objects are served `Cache-Control: public, no-store`**, because the
  authorization decision is generation-scoped and must never be replayed from a
  cache after revocation. Every third-party fetch therefore reaches the worker and
  bills as a request; there is no CDN cache in front of it. Fine for small JSON
  documents, wrong for a hot image or video path. They also carry
  `Content-Disposition: attachment` and a sandbox CSP, so a browser navigating
  straight to the URL downloads rather than renders it - programmatic `fetch` by a
  wallet or indexer is unaffected.

```json
{
  "public/$fileId": {
    "type": "storage",
    "fields": { "owner": "String!" },
    "rules": {
      "read":   "true",
      "create": "@newData.owner == @user.id",
      "update": "false",
      "delete": "false"
    }
  }
}
```

`read: "true"` is what makes `getFiles` hand back the permanent URL for this
collection. A rule that merely admits every *authenticated* caller
(`@user.id != null`) is **not** anonymous-readable and still yields signed links.

### Reading a file from a function

Use `await ctx.bounded.getFile(filePath)` to read a file the app already stored, such as a picture a person uploaded, instead of having the client send its bytes with every call.
Pass the full path of a file in a declared storage collection, such as `pictures/<fileId>`.
Bounded checks the acting identity and verified function origin against the collection's read rule.
A scheduled function without `actAs` reads with a null user identity and a verified function origin, which the read rule can check.

```ts
const { url } = await ctx.bounded.getFile(`pictures/${args.pictureId}`);
const response = await fetch(url);
if (!response.ok) throw new Error(`Picture download failed: ${response.status}`);
const bytes = new Uint8Array(await response.arrayBuffer());
```

The result is `{ filePath, url, contentType }`, where `url` follows the same two modes as `getFiles`, so fetch a signed `url` right away.
Anyone who holds a link can download the file while the link lives, so never hand a private file's link to someone the read rule would refuse.
`getFile` throws an error with `code: "storage_file_not_found"` when the file is missing or not yet uploaded, with `code: "policy_denied"` when the read rule refuses, and also for a malformed path or one outside a storage collection.
Redeploy existing functions so their pinned runtime includes the method.

### Saving a file from a function

Use `await ctx.bounded.setFile(filePath, data, { contentType, metadata })` to save a file the function holds, such as a picture from an outside service, as a file in a declared storage collection.
Pass a full file path named from your own data, such as `pictures/<storyId>-<page>`: saving to the same path again replaces that file, so a retried function never leaves a second one.
`data` is the file as a `Uint8Array` or `ArrayBuffer`, or as standard base64 without a data URL prefix, of at most 100 MiB, the same limit as a client upload.
The function holds the whole file in its memory, plus a copy while sending it, so a file near that limit is too large to save from a function.
Pass a large file as bytes rather than as base64, which costs more memory to decode, and save several large files one after another.
Pass `contentType` for anything but a JPEG, PNG, WebP or GIF image, which is recognized from its bytes; any other file without it is stored as `application/octet-stream`.
`metadata` sets your declared fields, validated as for the client's `setFile`, and unlike the client it also applies when a save replaces a file.
It travels in a request header, so it may take at most 8 KiB once JSON-stringified and URI-encoded.
Bounded checks the acting identity, verified function origin, the collection's create rule (its update rule when a file is already at that path), and invariants before storing the file.
A replaced file keeps its `uploadedBy`.
A scheduled function without `actAs` saves with a null user identity and a verified function origin, which the create rule can check.
A file it creates has a null `uploadedBy`, which `@user.id == @data.uploadedBy` also matches for signed-out readers, so add `@user.id != null` to such a read rule.
A collection whose update rule refuses, such as `"update": "false"`, also refuses a second save to the same path, so there a retry throws once the first save has landed.

```ts
const { filePath } = await ctx.bounded.setFile(`pictures/${args.storyId}-${args.page}`, picture, {
  contentType: "image/png",
  metadata: { storyId: args.storyId },
});
await ctx.bounded.set(`pages/${args.storyId}-${args.page}`, { picture: filePath });
```

The result is `{ filePath, contentType, url? }`, where `url` follows the same two modes as `getFiles`, so store `filePath` rather than a signed `url`.
Policy refusals and invalid input throw.
Redeploy existing functions so their pinned runtime includes the method.

### Deleting a file from a function

Use `await ctx.bounded.deleteFile(filePath)` with the full path of a file in a declared storage collection.
Bounded checks the acting identity, verified function origin, file delete rule, and invariants before removing the file document.
For scheduled cleanup, configure the function to act as a dedicated service identity and scope the file delete rule to that identity, the function's origin, and the file's expiry.
A scheduled function without `actAs` has a null user identity and a verified function origin, which the delete rule can check alongside expiry.
Use `deleteFile` for the file bytes and storage accounting.

The result is `{ status }` with these values.

| Status | Meaning |
|---|---|
| `deleted` | The file document was removed and object deletion was acknowledged. |
| `queued` | The file document was removed and a durable object deletion retry is queued. |
| `pending` | The file document was removed and the object is left to orphan reconciliation. |
| `absent` | No file document remained at that path. |

Policy refusals and unexpected failures throw.
Once the file document is gone, previously issued download URLs can no longer read it.
Redeploy existing functions so their pinned runtime includes the method.

## Search — `search: { fields: [...] }`

Declare which `String` fields are full-text indexed. The runtime maintains the
index; you query it through the data plane.

> **You don't strictly need a `search` block to call `search()`.** With no
> `search` declared, the runtime falls back to an in-memory scan over the whole
> document (every field), still honoring `read` rules — handy for small or
> bounded collections. Declaring `search: { fields }` upgrades that to a
> *maintained index* scoped to those fields: scalable, and `opts.fields` then
> narrows to a subset of the declared (indexed) fields. Declare it for anything
> that grows; rely on the fallback only for small working sets.

```json
{
  "orgs/$orgId/docs/$docId": {
    "fields": { "org": "String", "title": "String", "body": "String" },
    "tier": "durable",
    "search": { "fields": ["title", "body"] },
    "rules": {
      "read":   "@user.id != null",
      "create": "@user.id != null",
      "update": "@user.id != null",
      "delete": "@user.id != null"
    }
  }
}
```

- `fields` must be a non-empty array of valid field names (dotted names allowed).
- Index those fields you actually search; each adds write-time index cost.
- Search respects `read` rules — results a caller can't read are not returned.

### The search query

Search is a query mode on the collection, combinable with filters and paging (see
[queries.md](queries.md)):

```ts
// SDK — search(path, query, opts?). Returns the matching documents.
import { search } from "@bounded-sh/client";          // or "@bounded-sh/server"
const hits = await search("orgs/o1/docs", "quarterly revenue");
// restrict to a subset of the indexed fields, and/or page:
const titleHits = await search("orgs/o1/docs", "revenue", { fields: ["title"], limit: 20 });
```

```bash
# CLI
bounded data search --app-id <id> --path orgs/o1/docs --query "quarterly revenue"
```

- `query` is a required non-empty string (positional); `opts` takes `fields`
  (restrict to a subset of the indexed fields), `limit`, and `cursor` (paging).
- Match is case-insensitive over the declared `search.fields`.
- **Read rules are enforced per document** — a caller only gets matches they are
  allowed to read (e.g. with `read: "@data.owner == @user.id"`, each user
  searches only their own rows).

## Choosing between them and ordinary data

| Need | Use |
|---|---|
| Store an uploaded image / pdf / blob | `type: "storage"` collection |
| Store structured metadata about a file | the storage collection's `fields` |
| Free-text find across titles/bodies | `search: { fields: [...] }` |
| Exact-match / range / membership lookups | ordinary filters ([queries.md](queries.md)) |

## Related

- [sdk-reference.md](../../bounded-frontend/docs/sdk-reference.md) — `setFile`/`getFiles`/`search` signatures
- [policy-reference.md](policy-reference.md) — the `type` and `search` config keys
- [queries.md](queries.md) — filters, paging, and the search query in detail
- [policy-generation-guide.md](policy-generation-guide.md) — when a description calls for files/search
