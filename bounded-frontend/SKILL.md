---
name: bounded-frontend
description: >-
  Wire a web or React Native frontend to Bounded: the @bounded-sh/client SDK
  (reads, writes, subscriptions, queries), hosted static frontends, and end-user
  auth UI (email OTP, OAuth, browser guest/anonymous accounts and upgrade). Use when
  building the client of a Bounded app or handling how end users sign in. Part of
  the Bounded skill family; server-side rules, functions, and the actor model live
  in the bounded-backend skill, and deploy/hosting config in bounded-deploy.
---

# Bounded frontend

Client side of a Bounded app: `@bounded-sh/client` SDK, end-user auth, and hosted web delivery. Policy governs every client write, so pair with **bounded-backend** for rules/invariants, **bounded-deploy** for hosting/domains, and **bounded** to route across the family.

Large docs start with a line-numbered `## Contents` table: read lines 1-45 first, then read only the exact line range you need.

## Reference Router

Read only the row matching the current task or term.

### SDK, Queries & Apps

| Task or term | Read |
|---|---|
| SDK reads, writes, subscriptions, paging, `queryAggregate`, `count`, filters, sort, cursor, `setMany`, `set(path, null)` | [SDK reference](docs/sdk-reference.md) |
| Build a web frontend | [web app guide](docs/building-a-webapp.md) |
| Local dev server (`npm run dev`, Vite, localhost), login popup fails, `redirect_uri origin is not a registered origin`, CORS | [develop on localhost](docs/building-a-webapp.md#develop-on-localhost) |
| Refresh timer, `setInterval`, polling, countdown, stale UI | [SDK reference](docs/sdk-reference.md#never-poll-a-collection) |
| Build for React Native / mobile | [React Native guide](docs/building-for-react-native.md) |
| Next.js (vinext) or Express server apps, secrets, limits | [server apps](docs/server-apps.md) |

### Auth, Wallets & Identity

| Task or term | Read |
|---|---|
| Email OTP, OAuth, `openBoundedWidget`, unified login widget, default Turnkey auth | [app auth](docs/app-auth.md) |
| Bring-your-own wallet login; `walletLogin`, `authMethod:'phantom'`, `supportsWalletSignIn`, Wallet Standard, `getCurrentUser() null after reload`, reload session restore (`bounded_last_auth_method`) | [wallet login](docs/auth.md#solana-wallet-login-bring-your-own) |
| Wallet-direct onchain writes without SIWS (`set({ signer, sync, skipPreflight })`) | [wallet-direct writes](docs/auth.md#sign-in-free-wallet-direct-onchain-writes) |
| Two-way Solana ecosystem interop: `getSolanaWallet()`, `getSolanaKitSigner()`, `withExternalWallet()`, `loginWithExternalWallet()` | [ecosystem interop](../bounded-onchain/docs/ecosystem-interop.md) |
| Guests, anonymous users, invite links, account upgrade | [anonymous accounts](docs/anonymous-accounts.md) |
| Link X account, `connect('x')`, `completeConnection`, `getConnections`, `__connections__` | [connected accounts](docs/connected-accounts.md) |
| Embedded wallet, `auth.wallets`, `@user.address` after email/social login | [embedded wallets](../bounded-onchain/docs/embedded-wallets.md) |
| CLI developer login or `bounded login` | [developer accounts](../bounded-deploy/docs/accounts.md) |

### Hosting, Domains & Payments

| Task or term | Read |
|---|---|
| Hosted frontend and app URLs | [frontend hosting](docs/frontend-hosting.md) |
| Hide or limit the hosted widget, `/__bounded/widget.js`, `openApps.widget.visibility` | [hide the widget](docs/frontend-hosting.md#hide-the-widget) |
| `onramp()`, buy SOL/USDC by card, Coinbase Onramp, wallet top-up | [onramp](../bounded-onchain/docs/onramp.md) |

## Rules Of Thumb

- Every client write is policy-governed (`403` = rule denial, see **bounded-backend**); denied reads return empty `200`.
- **Live by default; never poll collections.** Use `useQuery` or `subscribe`, and tick countdowns on local clock state. Poll only non-live surfaces (`runQuery`, `functions.invoke`, third-party), pausing on hidden tabs with backoff ([never poll](docs/sdk-reference.md#never-poll-a-collection)).
- Batch computed reads with `runQueryMany`; never map `runQuery` over a list ([batch queries](docs/sdk-reference.md#batch-your-queries)).
- Put provider API keys in backend secrets, never frontend code. For `npm audit` `uuid` GHSA-w5hq-g745-h8pq (`@solana/web3.js -> jayson`), use the [override recipe](docs/sdk-reference.md#npm-audit-reports-a-moderate-uuid-advisory---here-is-the-fix) and audit remaining findings with `npm audit --omit=dev`.
- **Keep default Turnkey auth.** Email/social logins already carry `@user.address`; deploy `"auth": { "wallets": true }` only for external-keypair sessions ([recommended login](../bounded-onchain/docs/embedded-wallets.md#the-recommended-login-for-an-onchain-app)).
- Key ownership/membership on `@user.id`; use `@user.address` only for wallet/onchain semantics.
- **Mobile wallet login needs `@solana-mobile/wallet-standard-mobile`** (`legacy-peer-deps=true` in `.npmrc`); never pre-check `window.solana` before opening the widget ([Solana Mobile](docs/auth.md#solana-mobile-seeker--saga)).
