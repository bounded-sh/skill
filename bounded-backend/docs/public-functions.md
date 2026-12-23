# Public functions - HTTP routes without a Bounded session

What's in here: how to give an app an endpoint that anyone (or any machine) can
call, what the function receives and returns, how identity and CORS work on it,
the limits, and the two narrower public modes (`webhook`, `browser`) that predate it.

A normal function is reached through `/invoke` with a Bounded session token and
is gated by its `auth` rule. A **public function** is reached at the app's own
API host with plain HTTP - `GET`, `POST`, sub-paths, query strings, your own
headers - and the platform never requires a token. That is what a REST API, a
public JWKS document, a machine-to-machine token endpoint, or a callback URL
needs, and it is the only supported way to serve them: the whole-backend runtime
(`bounded runtime deploy`) is invoked through `/agents/<name>/<session>` only, not
by arbitrary HTTP paths.

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [Declare one](#declare-one) | - | L34-L73 |
| [Where it answers](#where-it-answers) | On the app's own address | L75-L110 |
| [Write one](#write-one) | - | L112-L150 |
| [What the caller gets, and what the platform records](#what-the-caller-gets-and-what-the-platform-records) | Replays, Refusals - nothing ran, nothing was charged | L152-L202 |
| [Who is calling](#who-is-calling) | - | L204-L241 |
| [Background work from a public route](#background-work-from-a-public-route) | - | L243-L273 |
| [Limits and fences](#limits-and-fences) | - | L275-L295 |
| [The two narrower public modes](#the-two-narrower-public-modes) | - | L297-L312 |
| [Related](#related) | - | L314-L319 |
<!-- toc:end -->

## Declare one

```json
{
  "functions": {
    "broker": {
      "auth": "true",
      "entry": "functions/broker.ts",
      "public": true,
      "methods": ["GET", "POST"],
      "cors": "app",
      "secrets": ["SIGNING_KEY"]
    }
  }
}
```

| Key | Meaning |
|---|---|
| `public` | `true` opens the route. **`auth: "true"` alone never does** - on `/invoke` that rule means "any signed-in caller", and every existing function that uses it stays token-gated. A public function must still declare the literal `auth: "true"`, and cannot combine with `actAs`, `build`, `apps`, `email`, `queueCallable`, `webhook`, or `browser`. |
| `methods` | The verbs the route answers: any of `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, uppercase, no duplicates. Omitted means `POST` only. `HEAD` is admitted whenever `GET` is. `OPTIONS` follows `cors`. Anything else is a `405` naming the allowed set. |
| `cors` | `"app"`: the platform answers preflight itself and reflects an `Origin` only when it is one of the app's configured origins - the slug host, active custom domains, and any extras you added with `bounded domains origins` (see [domains](../../bounded-deploy/docs/domains.md)). `"passthrough"`: `OPTIONS` reaches your function and your own `Access-Control-*` headers are honored. Omitted: no CORS headers cross at all, even if the function sets them. There is no wildcard mode; use `passthrough` and set the header yourself if a route is truly for any origin. |
| `site` | `true` also serves the function on the app's own site address, at `/<functionName>/...` on every host that serves the site. Requires `public: true`. See [On the app's own address](#on-the-apps-own-address). |

Deploy it like any function - the keys ride the policy, or the CLI flags:

```sh
bounded functions deploy broker --entry functions/broker.ts --app-id <id> \
  --auth true --public --method GET --method POST --cors app
bounded functions list --app-id <id>     # prints the public URL beside each public function
```

A code pin that omits the flags preserves `public`, `methods`, `cors`, and `site`
together; an explicit `--public=false` (or `public: false` in policy) drops all
four. `site` has no flag: declare it in `policy.json`. Withdrawing the route makes the function ordinary again, so give it a
caller-gated `auth` at the same time (for example `@user.id != null`) or delete
it: an ordinary function whose rule is the literal `"true"` has no caller gate
at all, and nothing refuses that for you. `auth: "true"` never opens a route on
its own; only the explicit public declaration does, and deploy validation
refuses every invalid combination by name.

## Where it answers

```text
https://<slug>-api.bounded.page/<functionName>[/<anything>]        once the app has a slug
https://functions.bounded.sh/apps/<appId>/<functionName>[/<anything>]   always
https://<site host>/<functionName>[/<anything>]                    with "site": true
```

`<slug>-api.bounded.page` keeps `/agents/*` for the whole-backend runtime; every
other path is a public function, or `404` when no `public: true` function of that
name exists. The sub-path after the function name and the query string are yours.

### On the app's own address

Add `"site": true` and the function also answers on the app's own site address. The function's name is the path:

```json
"api": { "auth": "true", "entry": "functions/api.ts", "public": true, "methods": ["GET", "POST"], "site": true }
```

```text
https://app.example.com/api/v1/status       the api function, on a custom domain
https://<slug>.bounded.page/api/v1/status   the same function, on the slug host
```

It answers on every address that serves the app's site, with no DNS record or certificate to add, and the other two addresses keep answering.
Once the app has an active custom domain, `bounded functions list` and a function deploy report that address as the function's public URL.
A new declaration reaches every address within about 30 seconds of the deploy.

- The function owns its first path segment on the site. A site file, page route or server route at `/<functionName>` or below it is never served, so check the site has nothing there before declaring it. Only the exact segment matches: `/apis` and `/v1/api` stay with the site.
- A site deploy that carries files under that path still succeeds, and its `--json` output lists them in `upload.receipt.hiddenBySiteFunctions`, so a clash shows up at deploy time.
- `health` cannot be a site function: the platform answers `/health` itself on every address.
- The answer is served with `Content-Security-Policy: sandbox`, so HTML it returns renders without scripts, forms or the site's stored session, and a JavaScript content type is served as `text/plain`. Serve a page or a script from the site itself, or from the function's other addresses.
- A private site's sign-in does not cover it: it is as public there as on its other addresses.
- Calls from the site's own pages are same-origin, so they need no `cors`.
- While a deploy is publishing, the site address can answer `503` for a moment, as the site's pages do.

## Write one

The function receives a standard `Request` as its first argument and may return a
`Response`; anything else it returns is served as JSON with status `200`.

```ts
export default async function broker(req: Request, ctx) {
  const url = new URL(req.url);            // https://<slug>-api.bounded.page/v0/tokens?x=1
  if (url.pathname === "/.well-known/jwks.json" && req.method === "GET") {
    return new Response(JSON.stringify({ keys: await publicKeys(ctx) }), {
      headers: { "content-type": "application/json", "cache-control": "public, max-age=300" },
    });
  }
  if (url.pathname === "/v0/tokens" && req.method === "POST") {
    // Authorization is YOURS. ctx.user.id is a real caller only when the request
    // carried a valid Bounded bearer; otherwise it is the anonymous public principal.
    const apiKey = req.headers.get("x-api-key");
    if (!(await apiKeyIsValid(ctx, apiKey))) {
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401, headers: { "content-type": "application/json", "www-authenticate": "Bearer" },
      });
    }
    const body = await req.json();
    await ctx.bounded.set(`tokens/${body.id}`, { issuedBy: ctx.user.id }); // rules + invariants still apply
    return Response.json({ ok: true });
  }
  return new Response("not found", { status: 404 });
}
```

What crosses in and out:

- `req.url` is the entry origin plus the sub-path and query: `https://<slug>-api.bounded.page/v0/tokens?x=1` on the app host, `https://functions.bounded.sh/v0/tokens?x=1` on the dispatcher host, `https://app.example.com/v0/tokens?x=1` on a site address. Route on `pathname`.
- Your caller's headers reach you as sent, including `Authorization` (so your own tokens work), minus `cookie`, `x-bounded-*`, `x-internal-*`, `x-test-*`, and hop-by-hop fields.
- Request bodies are UTF-8 text up to 128 KiB, never compressed. `GET`/`HEAD` carry no body.
- Response headers cross only from this allowlist: `content-type`, `cache-control`, `etag`, `last-modified`, `expires`, `vary`, `content-language`, `content-disposition`, `allow`, `retry-after`, `www-authenticate`, `link`, x402's `payment-required`, `payment-response` and `x-payment-response`, plus the `Access-Control-*` set under `cors: "passthrough"`. `Set-Cookie` never does.
  The payment headers let a function charge for its own route: it sets the price on its `402` and checks the payment itself. Under `cors: "app"` the platform exposes them to the configured origin, so the app's own page can read the terms and pay.
- A thrown error is a `500 { "error": "<message>" }`. Every response carries `x-bounded-invocation-id`, which matches the durable log entry in `bounded functions logs`.
- Cost-bearing calls (`ctx.ai`, `ctx.services`) still need an idempotency key; a caller may supply an outer `Idempotency-Key` header exactly as on `/invoke`. That header is also what makes a request replayable (below).

## What the caller gets, and what the platform records

The status your function returns is the status the caller receives, and it is also the status the platform settles, logs and counts.
The platform decodes your response before it records anything, so a `Response` with status `403` is a rejection everywhere (`bounded functions logs`, analytics, billing), never a "200 OK" wearing a 403.

| Your function | Caller receives | Recorded as | Same `Idempotency-Key` again |
|---|---|---|---|
| Returns `2xx` | that status and body | `completed` | replays the stored response |
| Returns `4xx` other than `408`, `425`, `429` | that status and body | `rejected` (terminal) | replays the stored rejection |
| Returns `408`, `425` or `429` | that status and body | `failed` (retryable) | runs again |
| Returns `5xx`, or throws | that status (`500` for a throw) | `failed` (retryable) | runs again |
| Returns a `3xx` | `502 { "code": "public_function_redirect", "repairRequired": true }` | `repair_required` | replays the `502` until you redeploy |
| Returns a non-HTTP status | `502 { "code": "public_function_invalid_status", "repairRequired": true }` | `repair_required` | replays the `502` until you redeploy |
| Escapes the public envelope entirely | `503 { "code": "public_function_protocol_invalid", "repairRequired": true }` | `repair_required` | replays the `503` until you redeploy |

`repairRequired` means the platform classified your code, not the request: nothing about retrying the call changes the answer.
The body names the `failingGeneration` (code version and policy revision); deploying a new code version or promoting a new policy revision reopens the operation, and the next call with the same key runs your new code.
Public functions cannot redirect; answer with a body that carries the location instead.

A function whose pinned code predates the public HTTP contract answers `503 { "code": "public_function_runtime_stale", "retry": { "condition": "none" } }` before anything runs; redeploy it.

### Replays

Send an `Idempotency-Key` and the platform remembers the terminal outcome of that request for **seven days from its completion**:

- The same request again (same method, path, query, body and credential headers) receives the recorded response with `x-bounded-replay: response` for the first **24 hours**, and afterwards the recorded status alone (`x-bounded-replay: receipt`, empty body), without running your function or charging your payer either way. A verified Bounded bearer counts as the same caller even after a token refresh.
- A request that presents only the platform's receipt capability (`x-bounded-replay-receipt`, returned on the original response) receives the recorded **status alone** (`x-bounded-replay: receipt`, empty body): enough for a redelivering caller to know the work is done, never the original payload.
- Any other caller under the same key gets `409 { "code": "idempotency_replay_unauthorized" }`: the platform never hands one caller another caller's response, and never confirms the operation exists.
- A **different** request under the same key is `409 { "code": "idempotency_conflict", "retry": { "condition": "request_changed" } }` and does not run.
  A paid x402 request is a different request from the unpaid one that got the `402`: send it under another `Idempotency-Key`, or none.
- A request whose recorded result has aged out (or was too large to keep, above 128 KiB) is `409 { "code": "idempotency_result_unavailable" }`; it was not executed again.
- While the first attempt is still running, a duplicate is `409 { "code": "invocation_in_progress" }` with `Retry-After`.

Without an `Idempotency-Key` every request is its own operation and nothing is replayed.
Bodies over 128 KiB are recorded as a receipt (status only) rather than stored.
In the rare case the platform could not record a finished run's outcome, the response still carries the run's real status and body but no receipt capability and the header `x-bounded-replay: unrecorded`; a repeat of that request is a new run, so treat it like any at-least-once delivery.

### Refusals - nothing ran, nothing was charged

Every function run is funded by the app's payer before it starts.
When it cannot be, the caller gets a stable code and a `retry` block, and your function never ran:

| Status | `code` | `retry.condition` | Meaning |
|---|---|---|---|
| `402` | `insufficient_funds` | `funding_available` | The payer has no credits. Top up; the very next call runs. |
| `402` | `allocation_exceeded`, `allocation_closed`, `allocation_not_found`, `spend_limit_exceeded` | `allocation_restored` | The app's spending allocation cannot cover a run. |
| `429` | `usage_cap_exceeded` | `cap_reset` | A per-app cap (`dimension` names it) is reached for the period. |
| `503` | `services_billing_unavailable`, `courtesy_renewal_unavailable`, `ledger_capacity_exhausted`, `admission_protocol_unavailable`, `app_billing_unavailable` | `service_recovery` | Billing could not decide right now; honor `Retry-After`. |

A refusal is not an attempt: it does not appear as a failed run in `bounded functions logs` or in the failure rate, it is counted separately (see [analytics](../../bounded/docs/analytics.md)), and it is safe to retry under the same `Idempotency-Key` once the condition clears.
Every refusal still carries `x-bounded-invocation-id`.

## Who is calling

Identity is **verify-if-present**:

- A valid Bounded bearer for this app runs the function as that user: `ctx.user` is the caller and `ctx.bounded` writes as them, exactly like `/invoke`.
- No token, a token for another app, an expired one, or a token of your own scheme in `Authorization` all run the function under the reserved public principal `__bounded_public_v1__:<hash of app + function>` with `ctx.user.claims.public === true`. The platform **never** rejects a public request because of its `Authorization` header.

So one handler can serve your signed-in web app and your headless SDKs, but
"public" means public: gate every action yourself. `ctx.user.id` is non-null on
both paths, so policy rules like `@user.id != null` pass for the public
principal - write rules against real identities (`get(/admins/@user.id) != null`,
an owner field) where it matters. Rules and invariants still run on every
`ctx.bounded` write.

The principal has a name in policy. The platform injects
`@const.BOUNDED_PUBLIC_PRINCIPAL_<FN>` for every `public: true` function (the
function name uppercased, so `broker` gives `BOUNDED_PUBLIC_PRINCIPAL_BROKER`),
and a public deploy and `bounded functions list` print the same value beside the
URL, so you never copy a hash:

```jsonc
"tokens/$id": {
  "rules": {
    // only the broker route may mint; a signed-in human may not
    "create": "@user.id == @const.BOUNDED_PUBLIC_PRINCIPAL_BROKER",
    // any signed-in identity EXCEPT the anonymous route
    "read": "@user.id != null && @user.id != @const.BOUNDED_PUBLIC_PRINCIPAL_BROKER"
  }
}
```

See [constants](constants-and-defs.md#platform-injected-constants-constbounded_).

> **Naming it needs an app id.** Like every `BOUNDED_*` constant, the principal is computed from the app id,
> so it does not exist before the app does: `bounded deploy --create` verifies the policy first and refuses a
> rule that references one with `@const.BOUNDED_PUBLIC_PRINCIPAL_<FN> is not defined in the constants block`.
> Create the app first (or deploy the constant-free policy with `--create`), then deploy the policy that
> names the principal.

## Background work from a public route

A public function may call `ctx.enqueue`, but only for a target that opted into
**public-origin** replay with `publicQueueCallable: true`. The queued run then
replays **as this route's public principal** (the same `ctx.user.id`, `claims.public`,
no `actAs`/build/apps/email authority), never as the system principal, and the
target's own `auth` rule is evaluated for it exactly as for a direct call by that
identity - so gate the target on the constant:

```jsonc
"functions": {
  "broker":  { "auth": "true", "entry": "functions/broker.ts", "public": true, "methods": ["POST"] },
  "deliver": { "auth": "@user.id == @const.BOUNDED_PUBLIC_PRINCIPAL_BROKER", "entry": "functions/deliver.ts", "publicQueueCallable": true }
}
```

Enqueuing any other target throws inside `ctx.enqueue` with
`enqueue_public_origin_not_allowed` - nothing is accepted and dropped later. A
call that carried a valid Bounded bearer still enqueues as the **route**, not as
that user (a queued replay is never deputized; pass what the job needs in the
payload). Public runs also get a smaller fan-out budget and at most 10 enqueue
intents per invocation. Details: [ctx.enqueue](functions-ctx-enqueue.md#public-origin-jobs).

**Owner-funded calls are reachable from an anonymous caller.** `ctx.ai` and
`ctx.services` work exactly as they do on `/invoke` and are billed to you, and
the per-user AI spend cap keys on `ctx.user.id` - which is the SAME public
principal for every anonymous caller, so they share one cap rather than getting
one each. Gate them behind your own check (an API key, a signed nonce, a
per-caller quota you keep in `ctx.bounded`) before you call them. `ctx.build`,
`ctx.apps` and email authority are withheld from a public run outright, and the
declaration cannot ask for them.

## Limits and fences

- Two limits per Cloudflare location, both checked before any config or body read: 600 requests per minute from one caller network address per app (IPv6 addresses count by their /64), then 3,000 per minute per app+function shared by every caller.
  Either one exhausted returns `429` with `Retry-After: 60`.
  A crowd on one shared network (venue Wi-Fi, a school, an office) counts as one caller, so keep a busy route's work per request small.
- Shared copies: a `200` reply to a `GET` may say `Cache-Control: s-maxage=<seconds>` (for example `public, max-age=0, s-maxage=60`), and the platform then answers the same address (function, sub-path and query string) with that one reply for that long, without running your function or charging your payer; a shared answer carries `Age`.
  Say it only on a reply that is the same for every caller.
  A request that carries `Authorization`, another credential header (a name with `api-key`, `token`, `secret` or `signature` in it) or an `Idempotency-Key` always runs, and so does an address whose reply is `private`, `no-store` or `no-cache`, sets `Vary`, carries x402 payment headers or is paced; `max-age` alone only speaks to browsers.
  Copies are kept per Cloudflare location, a new deploy starts fresh, and removing `public: true` still closes the route on the next request.
- Pacing: a `200` reply to a `GET` may carry `x-openapps-pace: <seconds>` (a whole number, at most 10), and the platform then does not run that same function, sub-path and query string again for that long.
  A `GET` for it that arrives sooner waits at the edge, uncharged, then runs and gets its own fresh reply, so a caller that polls in a loop ends up calling at that pace; nothing is served from a stored copy.
  Calls that wait at once run one at a time, the interval apart, and only a call whose turn is more than 10 seconds away is refused, with `429` and `Retry-After`.
  A caller whose own timeout is shorter than the wait gives up with its turn still taken, and its run may still happen at that turn.
  Every caller of one address without an `Authorization` header shares that address's line, so it suits an address one caller polls (a private link), not one many callers share: callers times seconds has to fit in 10, or some are refused.
  Each `Authorization` value is paced on its own, other addresses and verbs are never held, the pace ends with the first reply that omits the header, and the header never reaches the caller.
  It is kept per Cloudflare location and is a throttle, not a guarantee: a caller that varies the query string is not held, and neither is one whose calls reach different locations.
  A caller on one kept-open connection, or a server calling from one place, stays in one location; a caller that opens a new connection per call can be spread over several, and one that alternates between the function host and the app's own address may reach a different location on each.
- 128 KiB body, UTF-8 only, no `Content-Encoding`. Function timeout as declared (`timeout`, default 30s).
- Single-surface: a public function is invisible to `/invoke` (`404`), cannot be a schedule, `dueRows`, live-call, queue, or Open Apps target (neither `queueCallable` nor `publicQueueCallable`), and the validator refuses those references.
- Removing `public: true` closes the route on the next request. Deploying `public: true` on a function whose code predates this contract answers `503 public_function_runtime_stale` before anything runs, until you redeploy it.
- Every run is funded before it starts (see [billing](../../bounded/docs/billing.md#function-runs-are-funded-before-they-start)); a payer at zero gets `402 insufficient_funds`, never a run the platform absorbs.

## The two narrower public modes

Both predate `public` and stay as they are:

| Mode | Declare | URL | Transport |
|---|---|---|---|
| Webhook receiver | `"webhook": true` | `POST https://functions.bounded.sh/webhooks/<appId>/<fn>` | Server-to-server only. `Content-Type: application/json`, `x-bind-event-id`, `x-bind-signature: sha256=<hex>`; the function receives `{ eventId, signature, body }` with `body` the exact raw JSON text and must verify the HMAC with its declared secret. No CORS, 128 KiB cap. |
| Browser-public | `"browser": { "origins": ["https://app.example.com"] }` | `POST https://functions.bounded.sh/public/<appId>/<fn>` | `Origin` must exactly match a declared origin; `POST` and its preflight only; JSON object body up to 16 KiB passed directly as `args`; exact-origin CORS. |

Each requires the literal `auth: "true"`, refuses `actAs`/`build`/`apps`/`email`,
runs under its own reserved principal (`__bounded_webhook_v1__:`,
`__bounded_browser_v1__:`), and is single-surface. Declare exactly one of
`webhook`, `browser`, or `public` per function. New work should use `public`.

Browser-public functions share the two `public` limits above.
Webhook receivers keep one limit: 120 requests per minute per app+function per Cloudflare location, then `429` with `Retry-After: 60`.

## Related

- [functions.md](functions.md) - declaring, `ctx`, invoke, deploy
- [backend-runtime.md](backend-runtime.md) - the whole-backend runtime and its `/agents` invoke path
- [domains.md](../../bounded-deploy/docs/domains.md) - the slug that gives an app its `-api` host and configured origins
- [cli-reference.md](../../bounded-deploy/docs/cli-reference.md) - `functions deploy --public --method --cors`
