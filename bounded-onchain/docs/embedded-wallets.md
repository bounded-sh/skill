# Embedded wallets - Turnkey by default

Bounded gives supported email/social users a non-custodial Solana wallet by
default. The normal behavior is:

<!-- toc:start -->
## Contents

Read only the line range you need.

| Section | Subsections | Lines |
|---|---|---|
| [Wallets are scoped to the app](#wallets-are-scoped-to-the-app) | - | L40-L63 |
| [The recommended login for an onchain app](#the-recommended-login-for-an-onchain-app) | - | L65-L136 |
| [What the user gets](#what-the-user-gets) | - | L138-L183 |
| [When to configure auth explicitly](#when-to-configure-auth-explicitly) | Disable embedded wallets, Legacy hosted Bounded auth | L185-L223 |
| [Turnkey login and signing](#turnkey-login-and-signing) | - | L225-L258 |
| [Bring-your-own wallet is a companion path](#bring-your-own-wallet-is-a-companion-path) | - | L260-L290 |
| [Origins and custom domains](#origins-and-custom-domains) | - | L292-L302 |
| [Checklist](#checklist) | - | L304-L314 |
<!-- toc:end -->

- `authMode` defaults to **Turnkey**.
- Wallet provisioning defaults to **enabled** and **eager**.
- Turnkey is the sole embedded-wallet implementation. There is no provider
  selector.
- A completed email/social login returns a user with a real `address`, exposed
  to policy as `@user.address`.
- The stable account identity remains `@user.id`. Use it for ownership,
  membership, and ordinary auth rules.

For the majority of apps, **keep those defaults**. Do not add `authMode:
'turnkey'` to client code and do not add `auth.wallets` to policy merely to get
a wallet. Explicit configuration is for exceptions.

Browser guests and phone-only sessions are exceptions. A bring-your-own wallet
login also behaves differently: its `@user.address` is the wallet the user
connected.

## Wallets are scoped to the app

New apps use a separate embedded wallet for each signed-in account and app.
The same person has different addresses and balances in different new apps.
Existing apps keep their existing shared wallet and address.
The server selects the scope; do not add `walletScope` to SDK initialization or policy.
Use `@bounded-sh/client` 0.0.99 or later for the scoped wallet protocol.
An older client receives a compatibility error when attempting unsupported wallet operations, with no shared-wallet fallback.

The account identity and any linked guest principal remain stable.
Continue using `@user.id` for ownership; `@user.address` identifies the active app wallet.
Connected external wallets, the developer account wallet, and OpenApps runtime wallets retain their own behavior.

Email-code entry and normal signing use a Bounded-controlled iframe inside the app page.
The same frame retains its private signing session in memory when third-party storage is unavailable.
A full reload may require another email code.
Social login keeps its existing redirect/popup flow.
Authentication can succeed while the wallet still needs verification; the next wallet operation can request a fresh code.

`getTurnkeyWalletRecoveryUrl()` returns a link for the current embedded wallet that the user can save.
It opens a trusted top-level Bounded page, requires fresh owner email verification, and supports key export even after app deletion.
Deleting an app disables its signing integration but does not delete the user's wallet or funds.
The recovery link selects a wallet; possessing the link does not authorize access.
Private keys and provider authentication proofs stay inside trusted Bounded pages.

## The recommended login for an onchain app

Use the shared widget with no auth-mode override:

```ts
import { init, openBoundedWidget } from "@bounded-sh/client";

await init({
  appId: "<APP_ID>",
  // Declare the onchain network; the SDK uses Bounded's keyless Helius RPC.
  // An optional top-level `rpcUrl` overrides it for blockhash reads and submission.
  // A nested walletLogin.rpcUrl configures wallet login only.
  chain: "solana_devnet",
  walletLogin: true,                             // offering the wallet lane below
});

const user = await openBoundedWidget({
  methods: ["email", "google"],
  wallet: true,
});

console.log(user.id);      // stable account identity
console.log(user.address); // Turnkey address for email/social,
                           // connected address for the wallet lane
```

`wallet: true` adds the optional bring-your-own wallet button. It is not needed
for Turnkey wallet provisioning. Use it when users who already hold a Solana
wallet should be able to sign in with that wallet.
**That button needs a policy opt-in of its own**: the issuer refuses to mint a
session for an external wallet unless the app deployed `"auth": { "wallets": true }`.
The client knob alone fails with "wallet login is not enabled for this app".
When you offer the wallet lane, also pass `walletLogin: true` to `init()` so the
app declares the lane it offers; `init()` then restores a wallet session across
reloads through the recorded login method.
On `@bounded-sh/client` 0.0.72 and earlier, wallet sessions were wiped on every
reload regardless - see the workaround in
[wallet login -> "Wallet sessions survive reloads"](../../bounded-frontend/docs/auth.md#solana-wallet-login-bring-your-own).

No auth block is required in `policy.json` for the DEFAULT (Turnkey, embedded) path:

```json
{
  "notes/$id": {
    "rules": {
      "read": "true",
      "create": "@user.id != null && @newData.owner == @user.id"
    },
    "fields": {
      "owner": "String",
      "text": "String"
    }
  }
}
```

This omission is intentional for a normal app: the platform fills in the
Turnkey, eager-wallet defaults, so do not generate a redundant block.
The one exception is any EXTERNAL-keypair session - the issuer gates every one
of them on a deployed `"auth": { "wallets": true }`, because it refuses to mint a
session for a key it did not provision.
That covers more than the browser button: bring-your-own wallet login
(`wallet: true` / `walletLogin`), a server SDK authenticating with a keypair,
and the CLI's keypair lane (`bounded data` / `functions invoke` under
`bounded account use --global`) all open the same sign-in-with-Solana session
and all hit the same gate.
Add the block only when one of those lanes is in play.
The CLI's DEFAULT identity (web login via `bounded login`) does not need it on
a CLOUD app: data commands under a web session exchange the platform login for
an app session server-side, with no wallet involved.
A Bounded Local app is the exception - it can only be reached over the keypair
lane, so it does need the block.

## What the user gets

After a supported email OTP or email-carrying social login completes:

```ts
const user = await openBoundedWidget({ methods: ["email", "google"] });

user.id;      // account identity, mirrored as @user.id
user.email;   // verified email, mirrored as @user.email
user.address; // eagerly provisioned Turnkey wallet, mirrored as @user.address
```

Keep the two identifiers separate:

- Use `@user.id` for offchain ownership, membership, allowlists, and auth gates.
- Use `@user.address` for wallet and onchain semantics.
- Guard onchain actions with `@user.address != null` because guest, phone-only,
  explicitly wallet-disabled, or otherwise unsupported sessions may not have an
  embedded address.

For example:

```json
{
  "profiles/$id": {
    "rules": {
      "create": "@user.id != null && @newData.ownerId == @user.id"
    },
    "fields": {
      "ownerId": "String"
    }
  },
  "orders/$id": {
    "onchain": true,
    "rules": {
      "create": "@user.address != null && @newData.owner == @user.address"
    },
    "fields": {
      "owner": "String"
    }
  }
}
```

Onchain collections require wallet identity. Offchain collections should keep
using the stable account identity unless the data itself is wallet-addressed.

## When to configure auth explicitly

Only leave the default path when the product intentionally requires it.

### Disable embedded wallets

For an app that explicitly must not provision wallets:

```json
{
  "auth": {
    "wallets": false
  }
}
```

Email/social users in that app should be treated as having
`@user.address == null` unless they connect their own wallet.

### Legacy hosted Bounded auth

`authMode: 'bounded'` selects the legacy hosted BetterAuth email path while
keeping Turnkey as the wallet implementation. Do not use it in new apps just
because older examples contain it. If an existing app depends on this mode,
configure only its login and provisioning behavior:

```json
{
  "auth": {
    "wallets": {
      "authMode": "bounded",
      "provisioning": "eager"
    }
  }
}
```

`provider` and `environment` are not valid `auth.wallets` settings. Do not emit
them in new or migrated policy.

## Turnkey login and signing

The unified widget's email lane runs Turnkey-native OTP by default. The app's
Turnkey organization must have its application brand and email OTP activity
configured by the platform. That is an issuer prerequisite, not a client-side
setting.

For a custom browser email flow, the client exposes a bridge to the trusted Bounded iframe.
Mount an iframe in your login UI and pass it to the handle; the code input and verification stay inside that frame.

```ts
import { startTurnkeyEmailLogin } from "@bounded-sh/client";

const attempt = await startTurnkeyEmailLogin(email);
const user = await attempt.run(iframe); // a mounted HTMLIFrameElement
```

For an app-scoped wallet, keep the iframe mounted after login so its in-memory signing session survives; hide and show it as needed.
Use the standard login widget if you do not want to manage this lifecycle.

Turnkey provisioning and signing helpers include `getOrCreateTurnkeyWallet`,
`signSolanaMessageViaTurnkey`, and the normal auth-provider methods
`signMessage`, `signTransaction`, and `signAndSubmitTransaction`. Signing
requires user approval on an in-app approve card (wallet address, requesting
origin, Approve/Cancel): within a live 24-hour signing session (established by the login
code itself on the default email lane) approval is one click; otherwise the
card collects a fresh Turnkey-emailed one-time code inline first, which
establishes the session for the next 24 hours. Sessions are per device, never
renew silently, and end on logout; wallet creation and address reads never
prompt. Never place a server-side credential or signer secret in frontend code.
Because a mainnet blockhash now lives about 33 seconds, less than an emailed code
takes, pass `{ onchain: true }` to `set` and `setMany` for onchain collections so
that code is collected before the transaction is built, and call `prepareToSign()`
before any flow that builds and signs a transaction outside them.

## Bring-your-own wallet is a companion path

Users who already have a Solana wallet can connect it through wallet login.
This path needs `"auth": { "wallets": true }` deployed in `policy.json` - the
issuer refuses an external-wallet session without it - and, if the app runs on a
host that is not first-party (a tunnel, a preview URL), that origin registered
with `bounded domains origins add https://<host> --app-id <id> --env <env>`,
because the SIWS proof is bound to the browser origin.

```ts
import { init, login } from "@bounded-sh/client";

await init({
  appId: "<APP_ID>",
  authMethod: "phantom",
  walletLogin: {
    // Solana Mobile (Seeker/Saga) reaches its wallet by leaving the page, so
    // each operation needs a fresh tap. The SDK awaits this only for such a
    // wallet; an in-page wallet is unaffected. The Bounded login widget
    // supplies its own for the login signature.
    confirmWalletAction: (action) => showTapToContinue(action),
  },
});

const user = await login();
console.log(user.address); // the connected wallet
```

This gives the user the local wallet's signing surface. It can coexist with the
default Turnkey email/social path. The embedded provisioner does not overwrite a
connected wallet address.

## Origins and custom domains

Hosted auth binds sessions to the app and its registered origins. Claiming a
Bounded slug or adding a custom domain registers that origin for the app. If the
frontend moves to another domain, add that domain before testing login. Do not
work around `origin is not registered for this appId` or `relying party not
allowed for app` by hardcoding a different app ID into the bundle.

Build each environment with its own app ID and service URLs. The auth defaults
stay the same across staging and production; only environment-specific values
change.

## Checklist

- Keep default Turnkey auth for most apps.
- Omit redundant `authMode: 'turnkey'` configuration, and `auth.wallets: true` UNLESS an EXTERNAL-keypair session signs in - bring-your-own wallet login, a server-SDK keypair client, or the CLI keypair data lane; each of those requires it.
- Expect an address after supported email/social login completes.
- Use `@user.id` for identity and `@user.address` for wallet semantics.
- Add `walletLogin` only when users should connect an existing wallet - and
  deploy `"auth": { "wallets": true }` alongside it, which that path requires.
- Otherwise use explicit policy only to disable wallets or retain the legacy
  hosted login mode.
- Register every deployed or custom frontend origin against the correct app ID.
