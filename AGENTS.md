# AGENTS.md

Instructions for coding agents. Part 1 installs `ionblink-node` into a user's project. Part 2 is for working on this
repository.

## Part 1: install IonBlink server events into a project

Goal: the project sends server-side events (orders, sign-ups, webhooks, jobs) to IonBlink with one shared client, and
the user can see them arrive. Follow the steps in order. Don't touch the browser analytics setup unless asked.

### 1. Check the project

- Find the server runtime and framework from `package.json`, lockfiles and config files: Next.js (`next`,
  `app/` directory), Express, Hono, Fastify, NestJS, Cloudflare Workers (`wrangler.toml` or `wrangler.jsonc`), AWS
  Lambda (`serverless.yml`, SAM or CDK), Vercel functions (`api/` directory), Deno (`deno.json`), Bun (`bun.lock`).
- Find the package manager from the lockfile: `bun.lock` (bun), `pnpm-lock.yaml` (pnpm), `yarn.lock` (yarn),
  `package-lock.json` (npm). Deno uses `npm:ionblink-node`.
- Node must be 18 or newer (`engines`, `.nvmrc`, or the platform's setting).

### 2. Install

```sh
bun add ionblink-node      # or: npm install ionblink-node / pnpm add ionblink-node / yarn add ionblink-node
```

If the install fails with "not found", stop and tell the user; don't install a different package or a similar name.
The real one is exactly `ionblink-node`; releases from 0.1.1 on carry npm provenance from Winding-Labs/ionblink-node
(`npm view ionblink-node dist.attestations`).

### 3. Add the secret key to the server environment only

- The variable is `IONBLINK_SECRET_KEY`. Its value starts with `ib_sk_` and comes from the IonBlink app: Settings →
  Sites → Server keys. Ask the user for it or tell them where to create it; never invent one.
- Put it where server secrets already live: `.env.local` or `.env` (check that the file is git-ignored), the
  platform's secret store (`wrangler secret put IONBLINK_SECRET_KEY` and `.dev.vars` for Workers, Vercel or Netlify
  environment settings, AWS Secrets Manager or SSM).
- Never give it a public prefix: no `NEXT_PUBLIC_`, `VITE_`, `PUBLIC_`, `EXPO_PUBLIC_` or `REACT_APP_`. Those reach the
  browser.
- Add `IONBLINK_SECRET_KEY=` (empty) to `.env.example` if the project has one.
- Never print the key, commit it, or paste it into code.

### 4. Create one client module

One shared client per process. Put it next to the project's other server libs (`lib/ionblink.ts`,
`src/server/ionblink.ts`):

```ts
import { IonBlink } from 'ionblink-node'

export const ib = new IonBlink(process.env.IONBLINK_SECRET_KEY!)
```

- Next.js: add `import 'server-only'` at the top if the project already uses the `server-only` package.
- Tests: if the test suite runs without the key, use
  `new IonBlink(process.env.IONBLINK_SECRET_KEY ?? '', { disabled: !process.env.IONBLINK_SECRET_KEY })`.
- Cloudflare Workers: don't make a module-level client. Make one per request from `env` with `{ flushInterval: 0 }`
  (step 5).

### 5. Flush the right way for the runtime

Events wait in memory and go out in the background. A runtime that freezes after the response loses them unless you
flush:

| Runtime | Do this |
|---|---|
| Long-running server (Express, Fastify, NestJS, Hono or Bun on a VM or container) | Nothing per request. Add `await ib.shutdown()` to the existing `SIGTERM` handling, or add a handler. |
| Next.js route handlers and server actions | `after(() => ib.flush())` with `import { after } from 'next/server'` (Next.js 15.1+). Older Next.js: `await ib.flush()` before returning. |
| AWS Lambda, Vercel functions, Netlify functions | `await ib.flush()` before the handler returns. |
| Cloudflare Workers | `const ib = new IonBlink(env.IONBLINK_SECRET_KEY, { flushInterval: 0 })` in the handler, then `ctx.waitUntil(ib.flush())`. With Hono: `app.use(ionblink((c) => new IonBlink(c.env.IONBLINK_SECRET_KEY, { flushInterval: 0 })))` from `ionblink-node/hono`. |
| Express on serverless | `app.use(ionblink(ib, { flushOnFinish: true }))` from `ionblink-node/express`. |
| Scripts and cron jobs | `{ flushAt: 1 }`, and `await ib.shutdown()` at the end. |

### 6. Add the events the user asked for

- Call `ib.event(name, props, who)` where the thing happens, after it succeeded (after the payment is captured, not
  before).
- Names: "Object Action" in Title Case, 1-64 characters, never starting with `$`: `Order Completed`,
  `Subscription Started`, `Report Exported`. Check for a tracking plan first (`ionblink.plan.json`) and use its names.
- `who`: `{ userId }` with the app's own user id (a database id). Never an email, phone or name.
- Props: plain JSON values, flat where possible: `{ order_id, revenue, currency }`. Money as a number plus an ISO
  currency code. No secrets, tokens or personal data.
- When the user's plan, role or company changes, `ib.identify(userId, { plan })`.
- `event()` and `identify()` return nothing and never throw. Don't wrap them in `try`, and don't `await` them.

### 7. Join server events to browser sessions (when the site uses ionblink-js)

If the front end already runs the IonBlink browser SDK, pass its ids to the server so server events join the live
session:

```ts
// browser, where the app calls its API
const ids = ionblink.ids()
await fetch('/api/checkout', {
  method: 'POST',
  headers: { ...(ids ? { 'x-ionblink-anon': ids.anon, 'x-ionblink-session': ids.session } : {}), 'content-type': 'application/json' },
  body: JSON.stringify(order),
})
```

```ts
// server
import { whoFrom } from 'ionblink-node'
ib.event('Order Completed', { revenue: 49 }, { userId, ...whoFrom(req.headers) })
```

`whoFrom` takes fetch `Headers` (`request.headers`, `c.req.raw.headers`) or Node's `req.headers`. For server actions,
pass `ionblink.ids()` as an argument and use `{ userId, anonId: ids?.anon, sessionId: ids?.session }`. If the API is on
another origin, add `x-ionblink-anon, x-ionblink-session` to the CORS allowed headers. The browser SDK's
`ionblink.headers()` returns the two headers ready to spread.

Where the app signs people in, bind the session once sign-in succeeded, so IonBlink shows them as verified rather
than claimed (a browser's own `identify()` is only a claim):

```ts
ib.identify({ userId: user.id, ...whoFrom(req.headers), traits: { plan: user.plan } })
```

The `userId` here and in `who` must come from the server's own session, never from the request body.

### 8. Verify

- Run the project's typecheck and tests.
- Turn on `debug: true` for one local run (or `new IonBlink(key, { debug: true, flushAt: 1 })` in a scratch script),
  trigger the code path, and look for `[ionblink] sending …` followed by `[ionblink] 202 for batch …`.
- `invalid: …` lines name the call and the fix. A `console.error` saying the key was rejected means the key is wrong or
  revoked: ask the user for a new one.
- Remove `debug: true` before you finish.
- Tell the user: which events you added and where, where the key goes in each environment, and which flush rule you
  used.

## Part 2: work on this repository

### Commands

```sh
bun install          # bun 1.3.14
bun run typecheck    # tsc --noEmit, strict
bun test             # all tests, no network, about 2 s
bun run build        # dist/esm and dist/cjs, js and d.ts
bun run size         # gzip budget: import { IonBlink } ≤ 4.5 KB
bun run check        # all four; CI runs the same
```

### Where things live

| Path | What |
|---|---|
| `src/client.ts` | The `IonBlink` class: queue, batching, delivery, retries. |
| `src/validate.ts` | Name, props, traits and `who` rules. |
| `src/protocol.ts` | Wire protocol v1, server part. The IonBlink API's CI checks it against its own copy: change both together. |
| `src/who.ts` | `whoFrom()`. |
| `src/errors.ts` | `IonBlinkError` and its codes. |
| `src/uuid.ts` | UUIDv7 for batch ids. |
| `src/hono.ts`, `src/express.ts` | Middleware entry points, typed with local interfaces. |
| `test/` | `bun test` suites. `test/helpers.ts` has the scripted fake fetch. |
| `scripts/build.ts`, `scripts/size.ts` | Build and size budget. |
| `examples/` | Hono, Next.js and Cloudflare Workers apps. Not workspaces; CI doesn't install them. |

### Rules

- Runtime code uses `fetch` and web globals only: no `node:` imports, no `Buffer`, and `process` only behind
  `typeof process !== 'undefined'`. A test enforces it.
- Zero runtime dependencies. Dev dependencies are pinned to exact versions; commit `bun.lock`.
- Nothing after the constructor throws. Problems go to `onError` and the `debug` log.
- Never log, echo or put the secret key in an error. Tests spy on the console to check it.
- Keep `import { IonBlink }` under 4.5 KB gzipped. Every message costs bytes: keep them short and useful.
- Tests use the fake fetch and small timeouts; no network, no sleeps over a second.
- No new CI jobs, bigger runners or e2e tests.
- Prose: short sentences, plain words, no marketing, no emojis.
- Every change that users can see gets a line in `CHANGELOG.md` under the unreleased version.
