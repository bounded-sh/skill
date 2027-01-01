# Formal verification (experimental, opt-in)

`bounded verify --experimental` runs an SMT solver (Z3) over `policy.json` and reports which generated proof obligations it could discharge.
It is not part of any Bounded workflow.
`bounded deploy` validates and compiles the policy and never runs the prover; previews, releases, and an Autonomous Public Offering (APO) all accept a policy that was never proved.
Every rule and invariant is enforced by the runtime before commit whether or not it was proved, so a proof adds design-time evidence, never runtime behavior.
Run it only when a person explicitly asks for a proof report.
Without `--experimental` the command refuses and points back to `bounded tests run` and deploy.

## What it checks

- **Rule properties** per collection: each write rule is satisfiable, requires an authenticated caller (no `null == null` ownership match), is not trivially true, preserves `!` fields, and read rules use no `getAfter()`.
- **Function auth**: a function that declares `actAs` must have an `auth` rule that implies an admin gate (`get(/__admins__/@user.id) != null`, `get(/__owners__/@user.id) != null`, or an app-data `admins/$userId` membership).
- **Transfer-authority and public-read declarations** under the `proofs` key (below).

## Reading a report

`--json` (schema version 5) reports `status` (`PASSED`, `FAILED`, or `INVALID` when the policy itself does not validate), `passed`, `counts`, and one entry per check in `details`.
`passed` and `safeToDeploy` report the verify run's result; deploy does not read them.
A failed check carries `blocking: true`; a check the search could not decide counts as failed.
A check with `blocking: false` is a note, not a correction, and rerunning unchanged policy cannot resolve it.

The two counterexamples you will meet most:

1. **The `null` counterexample.** `amount <= 100 || amount > 100` is disproved by `amount = null`. Make the field required or guard it (`@newData.amount != null && ...`).
2. **The `null == null` bypass.** `@newData.ownerId == @user.id` is satisfied by an unauthenticated caller writing `ownerId: null`. Prepend `@user.id != null &&`.

Strengthen the expression, never weaken the property: the counterexample is a write production would accept.

A rule can also be too large to decide.
"Update rule exact decomposition exceeds aggregate branch budget" is a complexity limit, not a logic error; move a per-case check to a sibling document's rule that must accompany the write anyway.

Operational limits: the endpoint is rate-limited to about twenty requests per minute per app owner (`429`).
A `503` with `proof_substrate_unavailable` (`retryable: true`) means the prover lane is warming up or busy: wait 30 seconds and rerun the same command, at most three attempts in total, then report the proving service as degraded with the `correlationId`.
Never apply that retry to `bounded deploy`, and never retry `bounded deploy --create`, which can create another app.

## Proof-only declarations (`proofs`)

These blocks add obligations to a verify run and change nothing at runtime.
Omit them unless you are producing a proof report.

### `proofs.transferAuthority`

The verifier treats ownership-like fields (`owner`, `holder`, or a field detected from the rules) as reassignable only by the current holder.
Declare a different atomic condition when that is the design, such as a listed good moving to the buyer only when the paired payment lands in the same `setMany`:

```json
{
  "defs": {
    "settledSale": "@data.forSale == true && @newData.holder == @user.id && getAfter(/wallets/@data.holder).ink == get(/wallets/@data.holder).ink + @data.price && getAfter(/wallets/@user.id).ink == get(/wallets/@user.id).ink - @data.price"
  },
  "proofs": {
    "transferAuthority": [{ "scope": "goods/$goodId", "field": "holder", "name": "settledSale", "allow": "@def.settledSale" }]
  }
}
```

The collection's `update` rule still authorizes the write at runtime; the declaration only tells the prover which reassignment path is intended.

### `proofs.publicReads`

The verifier expects a non-literal read rule to imply an authenticated caller.
Name a collection here when a conditional read is intentionally public for a subset of documents (a published launch beside its private draft):

```json
{
  "proofs": { "publicReads": ["launches/$slug"] },
  "launches/$slug": {
    "fields": { "visibility": "String", "owner": "String" },
    "rules": { "read": "@data.visibility == 'public' || @data.owner == @user.id" }
  }
}
```

Use exact declared collection paths, each once; do not list a literal `true` or `false` read.
The runtime read rule still decides what is visible.
An oApp's APO request also reads this list as declared intent when its privacy classification meets a conditional read surface it cannot classify from the rule alone.

## Flags

`--verbose` prints every check; `--constants NAME=value` and `--environment` resolve the policy exactly as deploy does.

## Related

- [policy-tests.md](policy-tests.md): the concrete allow/deny loop that replaces verify on the normal path
- [invariants.md](invariants.md): the declarations the obligations are generated from
- [data-plane.md](data-plane.md): how a rejected write surfaces at runtime
