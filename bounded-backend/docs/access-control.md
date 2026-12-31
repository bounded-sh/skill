# Access control - the `access` block, roles, and platform super-admins

**What's in here / when to read this:** how to control *who can administer an app*
(deploy, manage privacy/billing, share, fork the UI) - and how to build
a **platform** on Bounded with **super-admins**. This is the CONTROL plane. For the DATA
plane (who can read/write app data) see [admin-and-ownership.md](admin-and-ownership.md)
and [roles.md](roles.md). The two compose; the bridge below connects them.

> **B2C default - you usually need none of this.** A normal app: the creator is the
> `owner` and can do everything; everyone else has nothing until granted. No `access`
> block required. Only reach for this when you want collaborators, external contributors,
> or a multi-tenant platform with super-admins.

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [The one model](#the-one-model) | - | L32-L41 |
| [⚠️ Read this first: control roles vs an `admins/$userId` collection](#-read-this-first-control-roles-vs-an-adminsuserid-collection) | - | L43-L71 |
| [Control roles (preset bundles of capabilities)](#control-roles-preset-bundles-of-capabilities) | What each preset actually contains (the capability matrix), `bounded share` sets ONE role per collaborator (last-write-wins) | L73-L132 |
| [Custom roles + capabilities (the flexible layer)](#custom-roles--capabilities-the-flexible-layer) | The `developer` role IS the "bounded-agent" role | L134-L174 |
| [Share by email - registered OR brand-new (important)](#share-by-email---registered-or-brand-new-important) | - | L176-L185 |
| [The bridge - control roster → data plane (no backdoor)](#the-bridge---control-roster--data-plane-no-backdoor) | - | L187-L207 |
| [Visitors - gating data on "was invited"](#visitors---gating-data-on-was-invited) | - | L209-L225 |
| [Platform use-case - super-admins (multi-tenant apps on Bounded)](#platform-use-case---super-admins-multi-tenant-apps-on-bounded) | - | L227-L311 |
| [Related](#related) | - | L313-L319 |
<!-- toc:end -->

## The one model

Two planes, one identity, one source of truth:

- **Identity = the account.** Tracked by the canonical account **id** (`@user.id`).
  **Email and wallet are facets** you author/share with - they resolve to the id. So you
  can invite, log in, and share **by email** and it just works (see "Share by email").
- **Control plane** (this doc): the `access` block in `policy.json` + `bounded share`.
- **Data plane**: `policy.json` rules + invariants. **No owner god-mode** - the owner is
  governed too. The control roster is exposed to policy as *opt-in* primitives (the bridge).

## ⚠️ Read this first: control roles vs an `admins/$userId` collection

The single most common confusion (for humans AND agents): **the `access` block does NOT
replace a data-plane `admins` collection.** They answer different questions - pick by
*who* the "admin" is.

| If the "admin" is… | …it's the | Use |
|---|---|---|
| someone who **operates the app** (deploys, billing, settings) - your **team** | **control plane** | `bounded share --role` or the `access` block (this doc) |
| one of your **app's end-users** with elevated **in-app** powers (forum moderator, game admin) - **changes at runtime** | **data plane** | a normal `admins/$userId` collection + rules gating on `get(/admins/@user.id)` - see [admin-and-ownership.md](admin-and-ownership.md) |

Rule of thumb: *"helps run the app" → control plane (access block). "is a special kind of
my app's user" → data plane (a collection you write at runtime).*

The two look identical but are NOT the same - mind the underscores:

- `get(/__admins__/@user.id)` - **double underscore, RESERVED.** The control-plane admin
  set (your collaborators with the admin role), exposed **read-only**. You can't write it.
- `get(/admins/@user.id)` - **your own collection.** A data-plane collection you define
  and `set(...)` at runtime (moderators, etc.). Governed by your rules + the founder-genesis
  pattern.

They only meet at the optional **bridge**: a rule *may* read `get(/__admins__/@user.id)` if
you want your operators to also have data powers. An `actAs` service-identity
function's `auth` rule may use that bridge as its admin gate (`get(/__admins__/@user.id) != null` or
`get(/__owners__/@user.id) != null`, keyed by `@user.id`), so an app whose privileged functions
are run by its own team needs no `admins` collection at all. Otherwise the two never touch.
**A B2C app with end-user roles (moderators, etc.) uses an `admins`/`roles` collection and may
need no `access` block at all.**

## Control roles (preset bundles of capabilities)

| Role | Can |
|---|---|
| `owner` | everything (one per app, transferable) |
| `admin` | manage the app and its roster + act on data - *not* delete/transfer |
| `developer` | **read the source** + deploy/update policy, functions, and the UI - this IS the **bounded-agent** role (renames the legacy `policy` role) |
| `viewer` | read-only management surfaces (the "external people" tier) |
| `billing` | view + manage billing |

Grant with the CLI:

```bash
bounded share <wallet>          --role developer --app-id <id>
bounded share newperson@x.com   --role developer --app-id <id>   # works before they sign up
bounded share alice@example.com --role admin --app-id <id>
```

### What each preset actually contains (the capability matrix)

The prose above is a summary - this is the ground truth. `admin` is **owner minus
`app:delete` and `app:transfer`**, so **`admin`
is a strict superset of `developer`** (and of `viewer`/`billing`). It already includes
`code:read` + `policy:deploy` + `functions:deploy` + `ui:deploy`.

| Capability | owner | admin | developer | viewer | billing |
|---|:--:|:--:|:--:|:--:|:--:|
| `app:view` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `analytics:view` (raw analytics, `bounded decisions`, per-user lists) | ✓ | ✓ | ✓ | ✓ | - |
| `code:read` (read source) | ✓ | ✓ | ✓ | - | - |
| `policy:deploy` | ✓ | ✓ | ✓ | - | - |
| `functions:deploy` | ✓ | ✓ | ✓ | - | - |
| `ui:deploy` | ✓ | ✓ | ✓ | - | - |
| `ui:fork` | ✓ | ✓ | - | - | - |
| `cloud:prompt` / `cloud:apply` | ✓ | ✓ | - | - | - |
| `data:act` | ✓ | ✓ | - | - | - |
| `app:settings` | ✓ | ✓ | - | - | - |
| `billing:manage` | ✓ | ✓ | - | - | ✓ |
| `access:manage` (roster) | ✓ | ✓ | - | - | - |
| `app:delete` | ✓ | - | - | - | - |
| `app:transfer` | ✓ | - | - | - | - |

**⇒ To let someone edit AND redeploy an app AND manage its data, settings and
collaborators - but not delete it or transfer ownership - grant `admin` alone.** You do **not** also
need `developer`; `admin` already covers deploy. Reach for `developer` when you want *only*
build/deploy powers (e.g. an AI agent) with no settings/billing/data access.

### `bounded share` sets ONE role per collaborator (last-write-wins)

The CLI stores a **single** role per subject - re-sharing with a new role **replaces** the
old one, it does not stack. (The `access`-block `grants` array below is the only place
capabilities compose - via *custom roles*, not by listing a person twice.) Since the presets
nest (`viewer`/`billing`/`developer` ⊂ `admin` ⊂ `owner`), pick the **one** preset that
covers everything the person needs; if no single preset fits, define a custom role.

Verify the effective result any time with:

```bash
bounded access --app-id <id> --json   # per-member capability arrays - the source of truth
```

## Custom roles + capabilities (the flexible layer)

Roles are *bundles of capabilities*. The atomic capabilities (`surface:action`):
`app:view` · `analytics:view` · `app:settings` · `app:delete` · `app:transfer` · `access:manage` ·
`billing:manage` · `policy:deploy` · `functions:deploy` · `ui:deploy` · `ui:fork` ·
`code:read` · `cloud:prompt` · `cloud:apply` · `data:act`.

Author custom roles + grants in the **`access` block of `policy.json`** (agents edit this
directly; it deploys with the policy):

```jsonc
{
  "access": {
    "roles": { "reviewer": ["app:view", "code:read"] },   // sees + reads source, deploys nothing
    // grants are always to a SPECIFIC, named subject (so the roster is a real list):
    "grants": [
      { "subject": "alice@example.com", "role": "admin" },
      { "subject": "bob@example.com",   "role": "reviewer" }
    ]
  }
}
```

- **grants → `subject`** = `email` | `wallet` | account id - always a **specific** person.
  `team:<name>`, `audience` and the `owner` role are refused. "Any signed-in user can create a
  post" is a plain **data rule** (`"create": "@user.id != null"`), not a grant.
- **`role`** pulls in a preset or a custom role; or skip it and list raw `capabilities`.

### The `developer` role IS the "bounded-agent" role

To let an **AI agent** build an app end-to-end - read the source, then deploy policy,
functions, and UI - share its key (or grant) as **`developer`**. That preset is exactly
`app:view + analytics:view + code:read + policy:deploy + functions:deploy + ui:deploy` - everything an agent
needs and nothing it doesn't (no delete/transfer/billing/roster):

```bash
bounded share <agent-wallet-or-email> --role developer --app-id <id>
```

`code:read` is the capability to **retrieve the project's source** (clone/read the managed
repo).

## Share by email - registered OR brand-new (important)

A grant authored by email is **stored as the email** and matched against the recipient's
**verified** email facet. So:

- **Already-registered email** → matches immediately, however they log in.
- **Brand-new, never-bound email** → the grant waits in the manifest and **binds the
  instant that person verifies the email at signup**. No pending list, no migration.

Only OTP/social-verified emails ever match, so only a proven holder of the address gets in.

## The bridge - control roster → data plane (no backdoor)

Being an owner/admin does **not** bypass data rules. Instead the runtime injects read-only
role sets your policy can **opt into**:

```jsonc
"posts/$id": {
  "rules": {
    // an admin (control plane) may moderate - only because the policy SAYS so:
    "update": "@user.id == @data.author || get(/__admins__/@user.id) != null"
  }
}
```

Available sets: `/__owners__`, `/__admins__`, `/__developers__`, `/__viewers__`,
`/__billing__`, `/__collaborators__`, and `/__managers__` (owner + every collaborator) -
all keyed on `@user.id` and matched across the account's wallet/email facets. They are
**read-only projections** of the control roster: a data-plane write can never create or
modify an entry (the `__`-prefixed paths are write-blocked), so nobody can self-promote.
This keeps the no-god-mode + provability guarantees: the control plane *seeds* the data
plane, policy still governs everyone.

## Visitors - gating data on "was invited"

`bounded site invite <email>` lets one person see a private app without giving them a role.
Once they sign in with that email, the platform records them at `/__invitees__/<accountId>`,
another read-only projection your rules can opt into:

```jsonc
"members/$id": {
  "rules": { "read": "get(/__invitees__/@user.id) != null" }
}
```

The record carries `kind`, `invitedBy` (the account id of whoever invited them) and
`redeemedAt`. It is platform-written and write-blocked, and because it is a `__` path it
cannot be declared as a collection, listed, or joined - rules read it, nothing else.

A visitor holds no role and no capability.

## Platform use-case - super-admins (multi-tenant apps on Bounded)

Building a **platform** (a multi-tenant SaaS, marketplace, or tool where *your* users each
own sub-resources, and *you* need super-admins across all of them)? Two layers, and they
stack cleanly:

**1. Platform super-admins (control plane).** The people who run the platform are the app
`owner` + `admin` grants in the `access` block. They deploy policy, manage billing, and -
via the bridge - can be given cross-tenant data powers your policy declares. Make one
easily:

```bash
bounded share ops@yourco.com --role admin --app-id <platformAppId>
```

**2. In-app super-admins (data plane), closed by construction.** When *your platform's own users*
include super-admins (e.g. moderators who can act across every tenant), declare them as a
flat admin registry and gate rules on it:

```jsonc
{
  "constants": { "FOUNDER": "<your-account-id>" },
  "admins/$userId": {
    "fields": { "active": "Bool" },
    "rules": {
      "read":   "@user.id != null",
      // only ACTIVE admins add admins; the founder bootstraps (genesis clause).
      // Every privileged gate reads `.active == true`, not mere existence, so
      // `active: false` is a REAL off-switch (see the revocation note below).
      // Gate on THIS collection (/admins), NOT the control-plane bridge (/__admins__). Every
      // write action needs `@user.id != null` so an anonymous caller can't slip in.
      "create": "@user.id != null && (get(/admins/@user.id).active == true || @user.id == @const.FOUNDER)",
      "update": "@user.id != null && get(/admins/@user.id).active == true",
      "delete": "@user.id != null && get(/admins/@user.id).active == true"
    }
  },
  "tenants/$tenantId": {
    "fields": { "owner": "String!", "name": "String" },
    "rules": {
      "read":   "true",
      "create": "@user.id != null && @newData.owner == @user.id",
      // the holder may transfer; an ACTIVE admin may moderate but NOT seize
      // ownership (@newData.owner == @data.owner).
      "update": "@user.id != null && (@user.id == @data.owner || (get(/admins/@user.id).active == true && @newData.owner == @data.owner))",
      "delete": "@user.id != null && (@user.id == @data.owner || get(/admins/@user.id).active == true)"
    }
  },
  "tenants/$tenantId/items/$itemId": {
    "fields": { "body": "String" },
    "rules": {
      "read":   "true",
      "create": "@user.id != null && @user.id == get(/tenants/$tenantId).owner",
      "update": "@user.id != null && (@user.id == get(/tenants/$tenantId).owner || get(/admins/@user.id).active == true)",
      "delete": "@user.id != null && get(/admins/@user.id).active == true"
    }
  }
}
```

*(Validates clean at deploy. The `.active == true` gate implies the record
exists, so it is at least as strict as an existence check, and the only
intentionally public rules are the `read` rules.)*

> **`active` is a REAL off-switch - use it to revoke.** Every privileged rule gates on
> `get(/admins/@user.id).active == true`, not on mere existence, so writing
> `{ "active": false }` to a misbehaving admin instantly strips every power - they can no
> longer moderate, transfer, or add/remove admins. An active admin (or the founder)
> performs that deactivating write. Because `update` itself requires `.active == true`, a
> deactivated admin cannot flip their own row back on (no self-reactivation). Keep at
> least one active admin: the founder genesis `create` clause is the recovery path if the
> active set is ever emptied. The rule is scoped: **if a registry declares an `active`
> field, every gate (and its own `update`/`delete`) must consult it** - do not gate on
> `get(/admins/@user.id) != null` alone here, because that checks only that the row exists
> and makes `active` a dead, decorative field. (An admin registry that declares **no**
> `active` field is a valid, simpler design - there, revocation is by deleting the row;
> see [service-keys.md](service-keys.md) and the bare-existence gate in
> [admin-and-ownership.md](admin-and-ownership.md).)

The admin `create` rule makes super-admin a **closed set** - only an existing active
admin (or the founder at genesis) can add one, so there is no self-promotion and no side
door - which is the platform-grade guarantee you can't get from a
"service-role key." Tenant owners manage their own tenant; platform super-admins manage all;
every write is still checked. See [admin-and-ownership.md](admin-and-ownership.md) for the
bootstrap details, and [invariants.md](invariants.md) for `tenantTag` isolation
so one tenant can never touch another's data.

## Related

- Hit `requires a keypair`/`401`/`403` or about to conclude "no access / blocked on the owner"? → the [access playbook](../../bounded-deploy/docs/access-playbook.md) (check identity + `bounded access` before surrendering)
- Data-plane admin/owner patterns and a closed admin set → [admin-and-ownership.md](admin-and-ownership.md)
- Top-level `roles` block (cross-collection read/write grants) → [roles.md](roles.md)
- Sharing, linking, teams, login → [auth.md](../../bounded-frontend/docs/auth.md)
- Tenant isolation invariants → [invariants.md](invariants.md#tenanttag---documents-carry-their-tenant)
