# ctx.ai - real AI, no API keys

**What's in here:** one capability of the function `ctx` API, split out of
[functions.md](functions.md) so a function that does not use it never loads it.
Declaring, writing, invoking and deploying a function are in [functions.md](functions.md).

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [Typed answers: `ctx.ai.evaluate`](#typed-answers-ctxaievaluate) | - | L112-L153 |
| [Speech to text with `ctx.ai.transcribe`](#speech-to-text-with-ctxaitranscribe) | - | L155-L197 |
| [Any AI SDK, and streaming: the OpenAI-compatible endpoint](#any-ai-sdk-and-streaming-the-openai-compatible-endpoint) | - | L199-L226 |
| [How your user pays for it - route through Bounded, don't hand-roll](#how-your-user-pays-for-it--route-through-bounded-dont-hand-roll) | - | L228-L248 |
| [ctx.ai media generation - images, speech and music (sync), video (async jobs)](#ctxai-media-generation---images-speech-and-music-sync-video-async-jobs) | - | L250-L381 |
<!-- toc:end -->

**If your app needs an LLM, you do not need an OpenAI/Anthropic key or endpoint.**
Bounded is your AI router. Call `ctx.ai.run(model, input)` inside any function: it
routes through the Bounded AI Gateway, billed to the **app owner's** credit
pool, and
**capped fail-closed** (over budget → the call is denied, never a surprise bill).
This is the difference between an app that *actually reasons* and one that fakes it
with templated strings — reach for `ctx.ai`, not `Math.random()`.

```ts
// functions/scout.ts — real inference, zero keys
export default async function (args, ctx) {
  const operationId = `scout:${args.deskId}:${args.id}:v1`;
  const out = await ctx.ai.run("claude-opus-4.8", {        // any model the gateway routes
    messages: [
      { role: "system", content: "You are a markets analyst. Return ONE JSON thesis." },
      { role: "user", content: args.headlines },
    ],
  }, { idempotencyKey: operationId });
  const text = out.response ?? out.choices?.[0]?.message?.content;
  await ctx.bounded.set(`desks/${args.deskId}/theses/${args.id}`, JSON.parse(text));
  return { ok: true };
}
```

- **Contract:** `ctx.ai.run(model: string, input: any, options: {
  idempotencyKey: string }): Promise<any>`. The key is required and must be a
  1–256-byte UTF-8 string. `model` is
  config (swap models with no code change); `input` is the provider request shape
  (`{ messages: [...] }` for chat).
- **Model ids — LOOK THEM UP, never guess.** The platform admits and prices
  models from **Vercel AI Gateway's public catalog**; a model absent from it
  refuses with `ai_model_price_unavailable` (400) before any provider work or
  charge. The authoritative, always-current list is
  <https://ai-gateway.vercel.sh/v1/models>, a public JSON listing that needs
  no key: each `data[]` entry's `id` is the exact string to pass and its
  `pricing` is the list price per token. Fetch it whenever you are about to
  write a `ctx.ai.run` call and are not certain the id exists, and use the id
  exactly as listed, dots included (`claude-opus-4.8`, not `claude-opus-4-8`).
  Do NOT trust model names from training memory: providers rename and retire
  ids faster than any documentation snapshot, and a plausible-looking id that
  is not in the catalog fails every call.
- **Id shapes.** Every catalog id is `<creator>/<model>`. Bare ids for the
  well-known families get their creator prefix automatically (`claude-*` →
  `anthropic/`, `gpt-*` → `openai/`, `grok-*` → `spacexai/`, `deepseek-*` →
  `deepseek/`, `kimi-*` → `moonshotai/`, `glm-*` → `zai/`); any other bare id
  is refused as unpriced. Listed on 2026-09-22: `gpt-5.6-luna` (cheapest
  frontier), `gpt-5.6-sol`, `claude-opus-4.8`, `claude-sonnet-5`,
  `claude-haiku-4.5`, `spacexai/grok-4.5`, `deepseek/deepseek-v4-pro`,
  `moonshotai/kimi-k3`, `zai/glm-5.3-flash` (the platform's own cheap
  default). Treat this list as examples, not the catalog; the URL above is
  the catalog.
- **Make the key a business operation, not an invocation.** AI operation keys
  are **app-global** across function names, principals, manual/scheduled paths,
  and retries. Include the callsite/entity/revision when work may intentionally
  differ, for example `prospect:<id>:assessment:v2`. The same key and exact
  model/input/actor replay the stored terminal result without another provider
  call or charge. Reusing it with changed model/input/actor/kind returns `409
  ai_operation_idempotency_conflict`.
- **Direct invokes need outer replay provenance too.** A browser/server call to
  the function must supply an HTTP `Idempotency-Key` in the invoke options;
  scheduled/system calls already carry stable provenance. Without replay-safe
  provenance, a cost-bearing `ctx.ai`/`ctx.services` call fails `503` before
  billing or provider contact.
- **Billing is pinned at admission.** The operation stores its exact model price
  row and pricing-table timestamp before reserving an upper bound. Success
  settles the gateway's own reported cost for that request plus the documented
  5% and releases the rest; only a response that carries no cost falls back to
  the reported token counts at the pinned rates, with cache reads and writes at
  the model's own published rates. A pricing rollover during the call cannot
  change its settlement.
  If usage cannot be priced, Bounded briefly retries the original generation's receipt lookup, then waives an unresolved charge and releases the reservation.
  Successful output still returns; the same operation never regenerates or charges later for a waived call.
  A lost billing acknowledgement retries the saved settlement without rerunning the model.
  Other ambiguous operations can return `503 ai_operation_attention_required`; preserve the same key and contact support.
  Repeated unpriceable calls can pause that payer's model with `503 ai_billing_paused`; contact support instead of generating under new keys.
  Confirmed provider failures release the reservation and replay their terminal error.
- **Provider errors are branchable.** `ai_provider_not_configured` (503, the
  deployment has no gateway key), `provider_budget_exhausted` (502, the
  platform's own gateway budget refused the call), `provider_auth_failed` (502,
  the gateway refused the platform's own credential; never your app's),
  `provider_inference_failed` (the gateway's status passed through, with
  `providerStatus` and, on a 429, `retryAfter` in `e.details`),
  `provider_transport_failed` (502, timeout or unreachable). Each refunds the
  reservation and replays as that terminal error on the same key. Catch
  `e.code`, don't regex messages.
- **Cap it in policy.** The account's credit pool is the platform ceiling. For a
  *per-user* / *per-app* AI budget the runtime enforces, write an append-only spend event
  under a `rollingSum` in the same flow (the
  [spend-cap recipe](invariants.md#rollingsum--caps-over-time-windows)) — so "this
  desk spends ≤ $X/day on reasoning" is an invariant, not a hope.

### Typed answers: `ctx.ai.evaluate`

`ctx.ai.evaluate` asks named questions about a JSON state and any images, and returns typed answers rather than text.
It defaults to the decision model `typesafe-ai/jev`, needs no vendor key, and bills like `ctx.ai.run`.

```ts
export default async function (args: { requestId: string; post: unknown }, ctx: any) {
  const out = await ctx.ai.evaluate({
    idempotencyKey: `triage:${args.requestId}`,
    state: { post: args.post },
    questions: {
      spam: { type: "boolean", instructions: "Is this post spam?" },
      route: {
        type: "choice",
        instructions: "Who should handle it?",
        criteria: { support: "a support question", sales: "a sales lead", none: "needs no reply" },
      },
      urgency: { type: "score", instructions: "How urgent is it?", criteria: ["low", "medium", "high"] },
    },
  });
  return { spam: out.answers.spam.probability, route: out.answers.route.choice };
}
```

- **Contract:** `ctx.ai.evaluate(opts: { state, questions, idempotencyKey, images?, model? })`.
  The key has the same rules as `ctx.ai.run`, and a direct invoke needs `--idempotency-key` the same way.
  `model` is a `creator/model` id.
- **`state`:** any JSON, up to 64 KB.
- **`images`:** up to 10 `data:image/...;base64,` URLs, 8 MiB together.
  Jev reads the pixels, and questions can call them `attached_images`.
  An object `state` keeps its fields beside them; any other `state` moves under a `state` field.
  Still images only, so send a video as frames.
  The platform resizes any image that is not PNG or JPEG of 280 to 1024 pixels a side, at $0.0005 each.
  With images, `model` defaults to `typesafe-ai/jev-1.14.0`.
- **`questions`:** 1 to 32, keyed by ids of letters, digits and underscores, up to 64 characters, not starting with a digit.
  - `{ type: "boolean", instructions, criteria?: { true, false } }`
  - `{ type: "choice", instructions, criteria }`, where the keys of `criteria` are the options (up to 255).
  - `{ type: "score", instructions, criteria }`, where `criteria` is an array of 2 to 10 ordered levels.
- **Answers:** `answers.<id>` holds `probability` (of yes) for a boolean, `choice`, `probabilities` and `confidence` for a choice, and `score`, `probabilities` (by level index) and `confidence` for a score.
  For a choice, `probabilities` holds each option's probability. With the default model, `confidence` is how far the chosen option's probability sits above an even split, from 0 (every option equally likely) to 1: `(p - 1/n) / (1 - 1/n)` for `n` options.
  With two options that is the gap between them: a choice at `confidence` 0.06 is 53% against 47%, and `confidence` 0.7 is 85% against 15%.
  The result also carries `model`, `usage`, `costMicroUsd` and `meter`.

### Speech to text with `ctx.ai.transcribe`

**Availability:** Transcription is available on Bounded staging.
Use `--env staging` when deploying and invoking a function that uses it.
Before using transcription in any environment, run `bounded services describe CTX_AI_TRANSCRIBE --env <environment>` and require `live` readiness.
Use this synchronous function capability to get the recognized words from a short recording.
Bounded sends the recording to its AI Gateway and bills the app owner's credits by input duration.
Bounded selects the transcription model.
Set the function's [`auth` rule](functions.md) to control who can submit recordings.

```ts
export default async function transcribeClip(args: {
  recordingId: string;
  audio: string;
  language?: string;
}, ctx) {
  const transcript = await ctx.ai.transcribe({
    audio: args.audio,
    language: args.language,
    idempotencyKey: `transcribe:${ctx.user.id}:${args.recordingId}:v1`,
  });
  return { text: transcript.text, language: transcript.language };
}
```

- **Audio** is raw base64 of a mono 16-bit PCM WAV recording, with a standard 44-byte header and the samples immediately after it.
  Send 8-48 kHz and 0.1-15 seconds of audio.
  Encode browser recordings to that format before invoking and leave the data URL prefix off the base64.
- **Language** is optional.
  Pass a lowercase ISO 639-1 or ISO 639-3 code such as `es` or `fil`.
  Omit it to let the model detect the language.
- **Result** includes `text`, optional detected `language`, verified input `durationSeconds`, `model`, and the settled `costMicroUsd` and `costCents`.
  `costMicroUsd` is an exact integer, and `costCents` may be fractional.
  An empty `text` is a successful response when the model recognizes no words.
- **Retries** use the same app-global `idempotencyKey` of 1-256 UTF-8 bytes for the same recording, language, and caller.
  Direct function invokes also need the outer HTTP `Idempotency-Key` described above.
  A repeated transcription operation can return the stored result without another gateway call or charge.
  The dispatcher can return HTTP `409` for a repeated Function invocation whose outer key already completed.
  That response means execution was suppressed.
  Reuse the original transcript if available, and keep the same inner key if the application needs to recover the result in a new invocation.
  Changing the audio, language, or caller under the same key returns `409 ai_operation_idempotency_conflict`.
- **Errors** include `400 ai_transcription_invalid_audio` for unsupported or malformed recordings and HTTP `402` for insufficient credits.
  The platform validates audio and reserves credits before sending the clip.

### Any AI SDK, and streaming: the OpenAI-compatible endpoint

`https://ai.bounded.internal/v1` is an OpenAI-compatible endpoint billed to the app exactly like `ctx.ai.run`: same model catalog, admission, caps, settlement, and error codes.
Function code reads it as `ctx.ai.baseURL`; server-app code reads it as `process.env.BOUNDED_AI_BASE_URL`.
Requests to it never leave the platform, so any API key string works and no provider key is needed.

- Served: `POST /chat/completions`, including `stream: true`. A streamed call settles from the stream's final usage block.
- Forwarded fields: `messages`, `max_tokens` or `max_completion_tokens` (default 1024), `tools`, `tool_choice`, `response_format`, `reasoning_effort`, `temperature`, `top_p`, `stop`, `seed`, `frequency_penalty`, `presence_penalty`, `parallel_tool_calls`. Other fields are dropped.
- Each request is its own operation with no idempotency key: a retried request is a new provider call, billed for what it used. Use `ctx.ai.run` where a retried invocation must not call the model again.
- Errors use OpenAI's envelope, `{ error: { message, type, code } }`, with the codes listed above.
- A site variant's server cannot use it (`403 ai_billing_unavailable`).
- A function's result is buffered, so streamed text reaches a user only from a [server app](../../bounded-frontend/docs/server-apps.md).

```ts
// A Next.js route in a server app, with the Vercel AI SDK.
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { streamText } from "ai";

const bounded = createOpenAICompatible({ name: "bounded", baseURL: process.env.BOUNDED_AI_BASE_URL! });

export async function POST(req: Request) {
  const { prompt } = await req.json();
  const result = streamText({ model: bounded("anthropic/claude-haiku-4.5"), prompt, maxOutputTokens: 2000 });
  return result.toTextStreamResponse();
}
```

The OpenAI SDK works the same way: `new OpenAI({ baseURL: ctx.ai.baseURL, apiKey: "bounded" })`.

### How your user pays for it — route through Bounded, don't hand-roll

Credits are **per-account** (the app owner's payer pool). Two things to wire and to tell the user:

1. **Use the owner's Bounded account.** Wallet/keypair owners should run
   `bounded link` to attach the owner key to a web account (also the day-one
   key-safety step). Web-account owners should run `bounded account use --web`
   and `bounded login` (`--device` with no browser). Billing and credits live on that account.
2. **Top up through Bounded** — never a custom checkout:
   - Stripe: `POST /billing/checkout { kind: "credits_topup", amountUsdCents, idempotencyKey }` -> redirect the user to the returned `url`. Or `bounded billing topup --credits <n>`. The old per-bucket `services_topup` is retired and answers `410 bucket_topup_retired`.
   - Crypto (USDC on Solana): `POST /billing/x402/intent` -> pay -> `POST /billing/x402/settle`.
   - Free includes up to 5 courtesy credits per calendar month (infrastructure and managed services, not AI, subject to the shared promotional budget), allows one Build at a time, and can still purchase credits, which do fund AI.
   - Pro ($25/mo) includes 500 credits per monthly billing period; Team ($99/mo) includes 1,980. AI Build, `ctx.ai`, `ctx.services`, and infra usage all draw from that one pool; purchased credits top it up on any plan.

   Full rails, amounts, and webhooks: [billing.md](../../bounded/docs/billing.md). **If your app
   charges *its own* users for anything, route that through Bounded billing too** —
   don't build a parallel payment page that bypasses the metered, fail-closed ledger.

> The same `ctx.ai` powers AI NPCs / AI players in live rooms (funded via
> `session.live.runAs`); that live-tick path is in [ai-npcs.md](ai-npcs.md). The
> function path above is the **general case for any app**.

### ctx.ai media generation - images, speech and music (sync), video (async jobs)

`ctx.ai` also generates **images, speech, music and video natively** - same no-keys posture,
same payer attribution and billing as text AI: reserve before generation, settle the actual cost plus Bounded's markup, and release unused credits.
Confirmed failures refund the reservation; ambiguous video outcomes retain it for reconciliation.
Use these native APIs instead of wiring a provider with `fetch` and your own key.

This is one-off generation inside a running app. When the image or video is an
asset someone reviews, releases, and later edits, forks or rolls back, use an image
or video build instead ([ctx.build](functions-ctx-build.md#image-and-video-builds)).

```ts
// IMAGE - synchronous (seconds). Choose a model explicitly.
export default async function makeAvatar(args, ctx) {
  const img = await ctx.ai.generateImage({
    model: "bfl/flux-kontext-pro",
    prompt: args.prompt,                    // required
    // REQUIRED, and app-global FOREVER: include a per-request discriminator
    // (here args.requestId), or this user's SECOND avatar - a new prompt under
    // the same key - is refused 409 ai_operation_idempotency_conflict rather
    // than generated. Only a genuine RETRY of the same request should reuse it.
    idempotencyKey: `avatar:${ctx.user.id}:${args.requestId}`,
    destinationPath: "avatars",             // a policy-declared type:"storage" collection
    // size?, seed?, metadata? (declared fields)
    // returnBase64: true  - skip storage, get raw bytes back (≤8MB)
  });
  // img: { filePath, url?, contentType, model, costMicroUsd, costCents }
  await ctx.bounded.set(`profiles/${ctx.user.id}`, { avatar: img.filePath });
  return { avatar: img.filePath };
}
```

```ts
// SPEECH - synchronous text to speech (seconds). Choose a model explicitly.
export default async function sayWord(args, ctx) {
  const clip = await ctx.ai.generateSpeech({
    model: "elevenlabs/eleven-v3",          // a gateway speech model priced per character
    text: args.text,                         // required: up to 2500 characters, 1000 for wav or flac
    language: "gu",                          // optional language hint
    // voice?: a provider voice id; speed?: 0.5 to 2
    // outputFormat?: "mp3" | "opus" | "aac" | "flac" | "wav", or a provider
    // variant such as "mp3_44100_128" (raw pcm/ulaw/alaw are refused)
    // REQUIRED and app-global forever: key the phrase, so a retry replays it.
    idempotencyKey: `word:${args.course}:${args.wordId}`,
    destinationPath: "audio",                // a policy-declared type:"storage" collection
    // metadata? (declared fields); returnBase64: true - skip storage (≤8MB)
  });
  // clip: { filePath, url?, contentType, model, characters, costMicroUsd, costCents }
  await ctx.bounded.set(`words/${args.wordId}`, { audio: clip.filePath });
  return { audio: clip.filePath };
}
```

```ts
// MUSIC - a synchronous song from a prompt. Choose a model explicitly.
export default async function writeSong(args, ctx) {
  const song = await ctx.ai.generateMusic({
    model: "elevenlabs/music-v2.5",          // a gateway music model, priced per second of song
    prompt: `${args.style}\n\nLyrics:\n${args.lyrics}`, // required: up to 4100 characters
    durationSeconds: 120,                    // required: whole seconds, 3 to 300
    // REQUIRED and app-global forever: key the song, so a retry replays it.
    idempotencyKey: `song:${ctx.user.id}:${args.songId}`,
    destinationPath: "songAudio",            // a policy-declared type:"storage" collection
    // metadata? (declared fields); returnBase64: true - skip storage (≤8MB)
  });
  // song: { filePath, url?, contentType, model, durationSeconds, costMicroUsd, costCents }
  await ctx.bounded.set(`songs/${args.songId}`, { audio: song.filePath });
  return { audio: song.filePath };
}
```

```ts
// VIDEO - an async JOB (generation takes minutes). Start it, then let the
// frontend live-subscribe to the mirror doc; or poll ctx.ai.getJob(jobId).
export default async function makeClip(args, ctx) {
  const { jobId, jobPath } = await ctx.ai.generateVideo({
    model: "alibaba/wan-v2.5-t2v-preview",
    prompt: args.prompt,
    // REQUIRED, app-global forever, and capped at 256 UTF-8 BYTES - never
    // interpolate a raw user prompt (a long one fails
    // ai_idempotency_key_required). Key the business operation instead.
    idempotencyKey: `clip:${ctx.user.id}:${args.clipId}`,
    durationSeconds: 5,                        // required for the cost reservation
    resolution: "1280x720",
    destinationPath: "clips",                  // policy-declared storage collection
    // jobPath?: "aiJobs" - declare aiJobs/$jobId in policy and the job status
    // mirrors there as a normal live-subscribable document
  });
  return { jobId, jobPath };                   // jobPath null if not declared
}
```

The essentials:

- **Images are normal Bounded files** governed by the storage collection's read rules.
  Persist `filePath`, then resolve URLs with `getFiles`; private download URLs expire after about 60 seconds.
- **Edit an image with one or two inline references** using `ctx.ai.generateImage({ model: "spacexai/grok-imagine-image-2.0", prompt, referenceImages, destinationPath, idempotencyKey })`.
  Each reference has `mediaType` (`image/jpeg`, `image/png`, or `image/webp`) and `base64` (standard base64 bytes).
  Inputs can total up to 512 KiB decoded, and their order is preserved.
  It returns one medium-quality 1K image, or a 2048x2048 one with `size: "2048x2048"`, for example for print.
  A `size` other than `"1024x1024"` or `"2048x2048"`, or a `seed`, is refused.
  Each input costs $0.01, and the output $0.06 at 1K or $0.08 at 2048x2048, plus Bounded's markup.
  The gateway requires zero data retention and no prompt training for these calls.
  For private photos, use a policy-governed storage destination so the bytes follow your app's file deletion rules.
  `returnBase64: true` puts the result bytes in the durable operation replay response.
  A 2048x2048 result is a PNG of several megabytes and can pass the 8 MB `returnBase64` limit, so save it with `destinationPath`.
  A 2048x2048 edit usually takes over 20 seconds and can wait up to two minutes, so declare `"timeout": 180` on the function in `policy.json` (the default is 30 seconds).
- **Speech is billed per character** (Unicode code points), reserved exactly before the call and settled from the gateway's reported cost plus Bounded's markup.
  Only speech models with a per-character price are accepted; token-priced speech models fail before generation with `ai_media_model_unknown` (403).
  Languages differ by model: check that the model speaks your language; an unsupported language, or text longer than the provider takes, fails with `ai_media_failed` and is refunded.
- **Music is billed per second of song**: the requested `durationSeconds` plus one second is reserved before the call, then settled from the gateway's reported cost plus Bounded's markup and the rest released.
  Only models the gateway lists as music are accepted, and any option the call does not take is refused rather than ignored.
  A prompt that names an artist or band, or quotes copyrighted lyrics, fails with `ai_content_moderated` (422) and is refunded.
  The call waits for the whole song, up to six minutes, so declare `"timeout": 420` on the function in `policy.json` (the default is 30 seconds).
- **Generate each phrase once and store it.** Play the stored file's URL in an `<audio>` element; never call `generateSpeech` on every play.
  A storage collection anyone may read gives permanent tokenless URLs.
- **Videos complete through a job** with `pending`, `running`, `succeeded`, or `failed` status.
  Declare `aiJobs/$jobId` to subscribe to the status mirror, or call `ctx.ai.getJob(jobId)`.
  Success supplies `filePath` and the settled `costMicroUsd`; `actualCents` is the same amount in cents.
  Generation times out after 15 minutes; storing a completed video has its own 15-minute limit.
  Missing price receipts use the same short retry and waiver policy as text, so they do not keep a completed video pending.
  Terminal job records expire after 90 days; generated files remain app data.
- **A video can start from a stored picture.**
  `imagePath` on `ctx.ai.generateVideo` is the full path of a stored JPEG, PNG or WebP of at most 20 MB, such as a `generateImage` result or a user's upload, that the function may read, as with `ctx.bounded.getFile`, under a read rule that does not need the user's email: the provider's link to the picture never carries it.
  Use it with an image-to-video model such as `alibaba/wan-v2.6-i2v`: a text-only model refuses a picture (`ai_video_image_unsupported`), a picture-only model refuses a request without one (`ai_video_image_required`), and a model that does neither, such as a reference-to-video model, refuses every request (`ai_video_model_unsupported`), all before anything is charged.
- **All four APIs require an explicit Vercel AI Gateway model.**
  The examples above are verified choices; other models need supported pricing from Bounded's maintained table or the gateway catalog.
  Video also requires `durationSeconds`; use dimensions and durations supported by the chosen model.
  Unpriced requests fail before generation with `ai_media_model_unknown` (403).
- **Branchable errors:** `ai_content_moderated` (422), `ai_credit_exhausted` (402), and `provider_not_configured` (503).
  Catch `e.code` rather than parsing error messages.
  Use `generateImage`, `generateSpeech`, `generateMusic` or `generateVideo` for media models; `ctx.ai.run` is the text interface.
