# Next.js App Router example

- `lib/ionblink.ts`: the one shared client.
- `app/api/checkout/route.ts`: a route handler that records `Order Completed`, joins it to the browser session with
  `whoFrom(request.headers)`, and flushes in `after()`.
- `app/actions.ts`: a server action that takes the browser's ids as an argument (server actions can't set headers).
- `app/page.tsx`: the browser side, sending `ionblink.ids()` as `x-ionblink-anon` and `x-ionblink-session`.

```sh
cd ../.. && bun install && bun run build && cd examples/nextjs   # build the SDK first
npm install
```

Create `.env.local`:

```sh
IONBLINK_SECRET_KEY=ib_sk_…              # server only: never NEXT_PUBLIC_
NEXT_PUBLIC_IONBLINK_SITE_KEY=ib_pk_…    # optional: the browser SDK, for joining sessions
```

Then `npm run dev`, open http://localhost:3000 and click the buttons. With `debug` on in development, the terminal
shows each send and the answer. `after()` needs Next.js 15.1 or later.
