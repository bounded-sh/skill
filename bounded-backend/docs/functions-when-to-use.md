# When to use a Function (and when NOT)

**What's in here / when to read this:** the decision guide - the
declarative-to-imperative hierarchy and concrete use/don't-use calls. Read it
*before* adding a function.

A function is **imperative logic outside the policy**. Its *writes* are still bounded by
enforced authorization rules and invariants, and its
*invocation* is policy-gated - but its **logic is not governed by policy**. So the
agent-facing rule is blunt:

> **Use the least-powerful tool that works. Do NOT reach for a function if a
> rule, an invariant, or a hook can do the job.** A function is the escape hatch,
> not the default.

## The hierarchy (most declarative → most imperative)

| Tier | What it is | Governed? | Reach for it when… |
|---|---|---|---|
| **1. Rules + invariants** | Declarative access control + enforced constraints (caps, conservation, isolation, ownership) | Authorization rules are **enforced** atomically. Declared invariants are **enforced** before commit on their supported surfaces. | **Always first.** Any access decision; any constraint that must hold across every write. |
| **2. Hooks** | In-DB bytecode side-effects *inside* the boundary (derive a field, cascade a write) | Outside the rules, but **can't leave the DB**: no external calls, no secrets; writes still answer to invariants | A simple reactive side-effect that only *reacts* to a write and stays in-boundary. |
| **3. Functions** | Imperative code that may **leave the boundary** (external API, secrets, complex multi-step logic, scheduled external work) | **Logic not governed.** Writes still go through invariants; invocation still gated by the `auth` rule | **Only** when you must pull from / push to the outside world, or run imperative logic the declarative tiers can't express. |

Climb this ladder top-down. Stop at the first rung that works. You only get to
rung 3 when rungs 1 and 2 genuinely cannot do it - because rung 3 is the only one
whose body the policy never sees.

## What each tool costs

The ladder is also the price list: each rung down costs more per user action.
The numbers are relative to one direct document read and are a guide, not a quote; the app's usage view has the real figures.

| What the app does | Relative cost | Why |
|---|---|---|
| A live `subscribe` delivering updates | no charge per delivered update | The server pushes changes over one socket. |
| A direct `get` from the client | 1 | One request and the rows read. |
| A direct `set` from the client, checked by a rule | about 3 | One request and one row written. |
| One function call, before it does anything | 1, plus about 3.5 for each second it runs | A function is billed for its whole wall-clock time, waiting included. |
| Each `ctx.bounded` read or write inside a function | the same as the direct call, plus the time the function waits for it | Each one is a separate network request (about a tenth of a second), and the function is billed while it waits. |
| A `ctx.services` or `ctx.ai` call | the provider's price on top | Billed per call. |
| Loading a function | about 1,500 | Charged once a day per function, and again for each new code version, policy revision or secret change. A policy publish reloads every function, so publish in batches, not after every small edit. |

So a function that reads six documents one after another and writes one costs roughly 15 direct reads, and a screen that calls it on every tap, scroll or heartbeat pays that each time.
Display data, a user's own rows, and likes, follows, presence and chat that pay nobody belong on `subscribe`, `get` and rule-checked `set`.
An action that pays money or feeds a paid reward stays behind a function or an invariant.
Inside a function, read in one `getMany` or `Promise.all`, and write in one `setMany`.

## The deciding question

> **Does the logic have to LEAVE the boundary?** (call an external API, read a
> secret, do imperative multi-step work that rules/hooks can't express.)
>
> - **No** → it's access control or an in-boundary constraint/side-effect →
>   **rule / invariant / hook**.
> - **Yes** → it's a **function**.

If it only *reacts to a write* and stays inside the DB, it's a hook. If it must
*pull from or push to the outside world*, it's a function.

## Concrete calls

| Scenario | Right tool | Why |
|---|---|---|
| "Only an admin may hide a post" | **rule** - `get(/admins/@user.id) != null` on `update` | Pure access control. A function here would duplicate an authorization rule the runtime already enforces. |
| "Balances are never minted or destroyed" | **invariant** - `conserve` on the balance field | A cross-write guarantee. Only an invariant *enforces* it; a function can't (and its own writes still answer to it anyway). |
| "A buyer should one-click buy a listed good from another user" | **rule + invariant** - a `holder` update rule that admits the settled-sale predicate, `conserve` on the wallet balance, one `setMany` | No external call needed. The buyer can invoke the atomic batch directly, or through a caller-scoped function, without `actAs`. Put the sale predicate in `defs` and reference it from the update rule. |
| "An agent spends at most $5000/day" | **invariant** - `rollingSum` window cap | Enforced quota. Never enforce a cap in function code - put it in the policy, then even a function's writes obey it. |
| "When a message is posted, bump the room's `lastMessageAt`" | **hook** - `hooks.offchain.create` → `updateField` | In-boundary cascade, reacts to a write, no external call. |
| "Charge a card via Stripe, then mark the order paid" | **function** | Must call an external API with a secret. Declarative policy can't `fetch`. |
| "Enrich a new lead from a third-party data API" | **function** | External pull + transform, then write back through the boundary. |
| "Summarize a document with an LLM and store the summary" | **function** | External LLM call + secret. The *write* still obeys your rules/invariants. |
| "Every night, pull FX rates from an API and write a rollup" | **function on a `schedule`** | Scheduled **external** work. (A nightly reset that touches only local docs is a scheduled **hook**, not a function - stay on rung 2.) |

Notice the symmetry: every "use a function" row crosses the boundary (Stripe,
Clearbit, an LLM, an FX API). Every "don't" row is access control, an enforced
constraint, or an in-boundary cascade - declarative or contained tiers that a
function would only weaken.

> The `get(/admins/@user.id) != null` gate above fits an `admins` registry with **no**
> `active` field - revoke a compromised admin by deleting their row. If you want a
> reversible off-switch (flip an admin off without deleting), declare an `active` field and
> gate on `get(/admins/@user.id).active == true` instead; never declare `active` and then
> gate on bare existence, which leaves the switch inert (see
> [admin-and-ownership.md](admin-and-ownership.md)).

## The trap to avoid

Re-implementing access control or a cap *inside* a function ("the function checks
the caller is an admin", "the function refuses if the total would exceed 100") is
the anti-pattern. That logic is now **outside the policy** and bypassable by any other
write path. Push authorization into the function's `auth` rule and the constraint
into an invariant; keep the function body to the part that genuinely needs to
leave the boundary.

**One function for every action is the same trap at full size.**
A single dispatcher (`invoke("api", { action, ... })`) with every collection writable only by that function moves all access control out of the policy, makes every tap a paid function call, and leaves the rules, invariants and hooks unused.
Give a function to the few actions that must leave the boundary or move money, and let rules carry the rest.

## Current boundary

A function is **imperative logic contained by an enforced policy boundary**: its
writes must pass runtime authorization rules and invariants,
and its invocation is gated by the function `auth` rule. Normal functions write
as the caller; `actAs` functions write as a service identity and must be
admin-gated. Keep guaranteed properties in declared invariants and keep
authorization in policy rules, not inside function code.

## Related

- [functions-graduation.md](functions-graduation.md) - start simple, then graduate from Bounded functions to the Bounded runtime or your own server when needed
- [functions.md](functions.md) - declare, write, deploy, invoke, secrets, limits
- [invariants.md](invariants.md) - the declared invariants a function's writes still obey
- [hooks-scheduled-webhooks.md](hooks-scheduled-webhooks.md) - rung 2 (in-boundary hooks) vs notify-out webhooks
- [policy-generation-guide.md](policy-generation-guide.md) - the method that defaults to enforced rules and declared invariants first
