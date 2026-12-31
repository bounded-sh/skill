# Realtime & Games

Bounded runs every app on a realtime, policy-enforced runtime, so subscriptions and live
queries come for free. For multiplayer and games it adds a **server-authoritative
loop**: rooms with a fixed `tick`, fog-of-war via per-player view collections,
and enforced per-player rate caps. The
honest limit on what anti-cheat can enforce is in
[hooks-and-anti-cheat.md](hooks-and-anti-cheat.md).

The loop itself is `session.live`, a TypeScript module of three pure functions
(`init`/`tick`/`views`) that you upload: **[live-runtime.md](live-runtime.md)**.

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [Subscriptions & live queries](#subscriptions--live-queries) | React: `useQuery` (recommended - no callback to get wrong), Imperative: `subscribe` | L29-L129 |
| [Sessions - rooms with a server loop](#sessions---rooms-with-a-server-loop) | - | L131-L161 |
| [Server-authoritative state (no forged ticks)](#server-authoritative-state-no-forged-ticks) | - | L163-L176 |
| [Intents + enforced rate caps](#intents--enforced-rate-caps) | - | L178-L214 |
| [Fog-of-war via per-player view collections](#fog-of-war-via-per-player-view-collections) | - | L216-L231 |
| [The honest anti-cheat boundary](#the-honest-anti-cheat-boundary) | - | L233-L249 |
| [Related](#related) | - | L251-L258 |
<!-- toc:end -->

## Subscriptions & live queries

Every collection is live. There are two ways to consume a live feed; **in React,
reach for the hook first.**
Neither of them is a timer: a client that re-reads a path on `setInterval` is
working around the live feed, not using it. See
[never poll a collection](../../bounded-frontend/docs/sdk-reference.md#never-poll-a-collection).

### React: `useQuery` (recommended - no callback to get wrong)

`useQuery(path, options?)` subscribes for you and returns an **auto-updating
value** - `{ data, loading, error }`. `data` always holds the **full, current,
read-rule-filtered** result the server last delivered (an array for a collection,
the doc or `null` for a single doc) and the component re-renders whenever ANY
writer changes the set. There is no `onData` callback, so the classic trap of
"treating the first callback as the final state" cannot happen - a doc another
client writes a moment later just appears in `data` on the next render. (Same
shape as Convex's `useQuery`.)

```tsx
import { useQuery } from "@bounded-sh/client";

function Roster({ roomId }: { roomId: string }) {
  const { data: peers, loading, error } = useQuery<Presence[]>(
    `rooms/${roomId}/presence`,
    { filter: { online: true } },
  );
  if (loading) return <Spinner/>;
  if (error)   return <Error e={error}/>;
  return <>{peers!.map(p => <Peer key={p._id} p={p}/>)}</>;   // shows EVERYONE, always
}
```

Pass `path = null` to skip subscribing until an id is ready. `useQuery` takes the
same `filter`/`shape`/`sort`/`limit`/`prompt` options as `get`/`subscribe`.

### Imperative: `subscribe`

Outside React (or for non-render side-effects), `subscribe(path, { onData })`
streams a single document or a filtered collection - delivering the full current
set on every change (not polls) - and returns an unsubscribe function. `useQuery`
is a thin wrapper over it.

```ts
import { subscribe } from "@bounded-sh/client";

const stop = await subscribe(`rooms/${roomId}/view/${user.id}`, {
  onData: (view) => render(view),   // called on every change
  onError: (e) => console.error(e),
});
// later: await stop();
```

`subscribe` takes the same structured `filter` and `shape` as `get` - the live
feed only delivers matching documents (initial snapshot AND deltas), with `shape`
relationships expanded:

```ts
const stop = await subscribe("orders", {
  filter: { status: "open", total: { $gt: 100 } },   // deterministic; same operators as get()
  shape: { buyer: {} },                               // expand links on each delivered doc
  onData: (rows) => render(rows),                     // rows is a plain array (see payload shape)
});
```

**`onData` payload shape.** The argument passed to `onData` mirrors the *path*,
not `get`'s paged envelope:

- **Single document** (`subscribe("users/u1", …)`) → the document object, or
  `null` when it doesn't exist / the read rule denies it.
- **Collection** (`subscribe("messages", …)`, with or without `filter`/`limit`)
  → a **plain array** of the matching documents (`[]` when none match). The whole
  current matching set is re-delivered on each change; `onData` is *not* a
  per-row delta callback.

> **`onData` fires REPEATEDLY - never treat the first call as the complete/final
> set** (this is the #1 way a working subscription is misread as broken). The
> first delivery is the snapshot of what exists *right now*; every later write by
> **any** writer (another client, `bounded data set`, a function, a tick) fires
> `onData` again with the new full array. A doc a *different* identity creates a
> moment after you subscribe arrives in a **later** `onData`, not the first - so a
> one-shot `if (logged) return` / log-the-first-payload-only guard makes a healthy
> feed look like it "never delivers peer B". **Render/merge on every call, not
> once** (or just use `useQuery`, which does this for you). To see what the server
> actually sent, log on every call:
> `onData: d => console.log(d.length, d.map(x => x._createdBy))`. (If a row *is*
> delivered but your UI drops it, the bug is your render/merge - e.g. a staleness
> gate comparing a **seconds** timestamp to a **millisecond** `Date.now()`, or
> keying on the wrong id - not the realtime layer.)

> **Differs from `get()` on purpose.** A *paged* `get("messages", { limit })`
> returns `{ data, nextCursor, status }`. `subscribe("messages", { limit })`
> delivers the **bare array** to `onData` (there is no `nextCursor` on a live
> feed - `limit` caps how many docs the feed tracks). Destructure the array
> directly (`onData: (rows) => …`), **not** `onData: ({ data }) => …` - the
> latter yields `undefined`.

`SubscribeOptions`: `filter`, `sort`, `shape`, `limit`, `cursor`, `prompt`, `onData`,
`onError`. (`sort` works as in `get`: the server sorts every delivered array.) Read access is enforced per
delivered document - a player's subscription to `view/$playerId` only ever
delivers their own view, and a `shape` expansion the caller can't read is omitted.

## Sessions - rooms with a server loop

A `session` block turns a top-level `collection/$var` template into a room with a
server-driven loop. It is only valid on a top-level template, never onchain.

```json
"rooms/$roomId": {
  "rules": { "read": "@user.id != null", "create": "@user.id != null", "update": "false", "delete": "false" },
  "session": {
    "intentRule": "@user.id != null",
    "live": { "module": "arena", "everyMs": 33, "maxLifetimeSec": 3600 }
  }
}
```

| `session` key | Meaning | Constraints |
|---|---|---|
| `live` | the module and its loop | see [live-runtime.md](live-runtime.md#the-sessionlive-policy-block) |
| `intentRule` | who may send intents | without it every intent is refused |
| `checkpointSeconds` | how often the room state is saved | 1–3600 s |
| `settleTo` | the document written by a settlement | must match exactly one declared offchain template outside the room subtree; may only use the room's own `$var` |
| `settleFrom` | computes the settled value from room documents | `{ collection (sub-collection of the room), field, op: "sum"\|"last", as? }`; without it the caller supplies the data |
| `settleRule` | who may settle | without it settlement is refused (`403`) |

The flow: clients send **intents**; `tick` reads them and advances the state;
players see only what `views` projects, never what a client writes.

Settlement does not run by itself: a signed-in caller who passes `settleRule` sends
`POST /rooms/<roomId>/settle`, and the SDK has no helper for it. To record a live
room's result, have the tick
[call a function](live-runtime.md#calling-out-from-a-tick-the-call-primitive) instead.

## Server-authoritative state (no forged ticks)

Game state lives in collections **no external writer can update**:

```json
"rooms/$roomId": {
  "rules": { "read": "@user.id != null", "create": "@user.id != null", "update": "false", "delete": "false" }
}
```

`update: "false"` and `delete: "false"` mean there is no write path for a forged
tick - only the room's `tick` advances state, and a checkpoint can't break any
invariant. Clients never write state directly; they send **intents**
(`live.intent`).

## Intents + enforced rate caps

When players write their actions as documents, a `rollingSum` with `scopeVariable`
enforces a per-player ceiling per window. It does not count `live.intent` messages,
which never touch a collection: limit those inside `tick`.

```json
"rooms/$roomId/players/$playerId/intents/$intentId": {
  "fields": { "player": "String", "kind": "String", "weight": "UInt" },
  "rules": {
    "read": "false",
    "create": "@user.id != null && $playerId == @user.id && @newData.player == @user.id && @newData.weight == 1",
    "update": "false",
    "delete": "false"
  },
  "invariants": [
    { "type": "rollingSum", "name": "input_rate_cap",
      "field": "weight", "windowSeconds": 1, "limit": 20, "scopeVariable": "$playerId" }
  ]
}
```

An intent collection is append-only (the cap makes it so): each intent is a fresh
document, `update`/`delete` rejected, so the input log can't be rewritten. This
example scopes on `$playerId`, so each player gets an independent 20/sec budget.
Scope on `$roomId` instead only if you deliberately want a single shared per-room
ceiling - that lets one player consume the whole budget and starve the rest of
the room, so keep it as a *separate*, clearly-labeled cap rather than the
per-player one.

> **Pin the cap weight in the create rule** (`@newData.weight == 1`). The `weight`
> is client-supplied and the cap works by summing it, so without this pin a
> modified client can send every intent with `weight: 0`; the running total never
> reaches 20, the cap never trips, and the player fires unlimited actions (macro /
> turbo-fire) - the exact cheat this page exists to stop. The rule, not the client,
> must fix each action's cost. (Use a small fixed set like `@newData.weight == 1 ||
> @newData.weight == 5` when different inputs legitimately cost different amounts.)

## Fog-of-war via per-player view collections

Hidden information never reaches a client it can't see. The tick projects into
`view/$playerId` only what that player may see; the read rule ties the view to its
owner. Set the room's own `read` rule to `"false"`: its document holds the whole state.

```json
"rooms/$roomId/view/$playerId": {
  "fields": { "visibleJson": "String" },
  "rules": { "read": "@user.id != null && $playerId == @user.id", "create": "false", "update": "false", "delete": "false" }
}
```

Because other players' hands, fogged tiles, and hidden units are never written into
your `view`, patching the client cannot reveal them - there is nothing to reveal.
This is the structural cure for maphacks and wallhacks.

## The honest anti-cheat boundary

Server authority + invariants shut down a large class of cheats structurally:

- **State manipulation** (teleport, set score/health) - no write path; `update:
  "false"` + tick-only advancement.
- **Maphacks / wallhacks** - fog-of-war views; hidden data never sent.
- **Macro / turbo-fire** - a limit inside `tick` for live intents, `rollingSum` caps for documents.
- **Forging what a player did** - append-only, owner-attributed intent log.

What **no backend can cure**: a script firing only *legal* inputs at *human*
timing but with superhuman accuracy. Every input is individually valid, so nothing
rejects it; the residual is a statistical/ML detection problem on legal inputs,
best fed by the tamper-proof input log via `webhooks`. Be explicit with users:
Bounded solves the structural part and gives the best substrate for the
statistical part - it does not "solve cheating." Full treatment:
[hooks-and-anti-cheat.md](hooks-and-anti-cheat.md).

## Related

- [live-runtime.md](live-runtime.md) - the `session.live` runtime (3 pure fns) and the tick `call` primitive
- [ai-npcs.md](ai-npcs.md) - a tick that `call`s a function = an AI NPC / in-game settlement
- [sdk-reference.md](../../bounded-frontend/docs/sdk-reference.md) - `subscribe` and `SubscribeOptions`
- [hooks-scheduled-webhooks.md](hooks-scheduled-webhooks.md) - hooks and `enforceRules`
- [hooks-and-anti-cheat.md](hooks-and-anti-cheat.md) - the trust boundary in depth
- [invariants.md](invariants.md) - `rollingSum` + `scopeVariable` for per-player caps
