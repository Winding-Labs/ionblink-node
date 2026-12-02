# Cloudflare Worker example

`POST /checkout` records `Order Completed`, joins it to the browser session with `whoFrom(request.headers)`, and
flushes with `ctx.waitUntil(ib.flush())`: the response goes out at once and the Worker stays up until the event is
sent.

```sh
cd ../.. && bun install && bun run build && cd examples/cloudflare-worker   # build the SDK first
npm install
echo 'IONBLINK_SECRET_KEY=ib_sk_…' > .dev.vars    # local only; .dev.vars must stay out of git
npm run dev
```

```sh
curl -X POST localhost:8787/checkout -H 'content-type: application/json' -d '{"userId":"u_123","total":49}'
```

To deploy: `npx wrangler secret put IONBLINK_SECRET_KEY`, then `npm run deploy`.

Why a client per request: Workers keep secrets in `env`, which only exists inside a request, and a timer set in one
request may never fire after it ends. With `flushInterval: 0` and `waitUntil`, every request sends its own events.
