# Changelog

All notable changes to this package are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows [semver](https://semver.org).

## 0.1.1 - Unreleased

### Changed

- Nothing in the package. The first version published by CI (npm trusted publishing), with npm provenance.

## 0.1.0 - 2026-12-02

### Added

- `IonBlink` client: `event(name, props, who)`, `identify(userId, traits)`, `set(traits)`, `flush()` and
  `shutdown(timeoutMs)`.
- `identify({ userId, anonId, sessionId, traits })` binds the browser session a person signed in from, so IonBlink
  shows them as verified, not just claimed. `IdentifyInput` is exported.
- Options: `host`, `flushAt`, `flushInterval`, `maxRetries`, `timeout`, `fetch`, `disabled`, `debug`, `onError`,
  `gzip`.
- Clear constructor errors for a missing key, a site key (`ib_pk_`), a malformed key, use in a browser or a React
  Native or Expo app, a `host` that isn't https (plain http only for localhost), and bad options. The key is never
  printed.
- Redirects are never followed (`redirect: 'manual'`), so the `Authorization` header never reaches another host.
- Batching by identity: one request per person or visitor, at most 4 in flight, each at most 200 events and 60 KB as
  sent. A queue of at most 10,000 events.
- Delivery: gzip where `CompressionStream` exists, retries with backoff and `Retry-After` for 429, 5xx, network errors
  and timeouts, the same batch id on every retry, 413 splitting, and a client that stops on 401 or 403.
- Validation that mirrors the browser SDK: event names, props and traits limits, `who` rules. Invalid calls are
  dropped and reported, never thrown.
- `whoFrom(headers)` to join server events to the browser session from the `x-ionblink-anon` and
  `x-ionblink-session` headers.
- `IonBlinkError` with codes `bad_key`, `rejected`, `dropped`, `gave_up` and `invalid`.
- `ionblink-node/hono` and `ionblink-node/express` middleware.
- Wire protocol v1 types and limits: `ServerBatch`, `ServerEvent`, `PROTOCOL_VERSION`, `LIMITS`.
- ESM and CommonJS builds, each with its own types. Runs on Node 18+, Bun, Deno, Cloudflare Workers and Vercel Edge.
