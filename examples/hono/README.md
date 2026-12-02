# Hono example

A Hono server on Bun with one route, `POST /checkout`, that records `Order Completed` and joins it to the visitor's
browser session through the `x-ionblink-anon` and `x-ionblink-session` headers.

```sh
cd ../.. && bun install && bun run build && cd examples/hono   # build the SDK first
bun install
IONBLINK_SECRET_KEY=ib_sk_… bun start
```

```sh
curl -X POST localhost:3000/checkout \
  -H 'content-type: application/json' \
  -H 'x-ionblink-anon: 0192f0c1-7d2a-4b7c-9f3e-1a2b3c4d5e6f' \
  -d '{"userId":"u_123","total":49}'
```

`debug: true` prints each send and the answer. On Node, serve the same app with `@hono/node-server`:
`serve({ fetch: app.fetch, port: 3000 })`. On Cloudflare Workers, see the README's Hono on Workers recipe.
