// A Cloudflare Worker: a client per request (secrets live in env), the timer off, and the flush handed to
// ctx.waitUntil so the response doesn't wait for it.
import { IonBlink, whoFrom } from 'ionblink-node'

interface Env {
  IONBLINK_SECRET_KEY: string
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url)
    if (request.method !== 'POST' || url.pathname !== '/checkout') return new Response('Not found', { status: 404 })

    const ib = new IonBlink(env.IONBLINK_SECRET_KEY, { flushInterval: 0 })
    const { userId = 'u_123', total = 49 } = (await request.json().catch(() => ({}))) as { userId?: string; total?: number }
    // …charge the card…
    ib.event('Order Completed', { revenue: total, currency: 'USD' }, { userId, ...whoFrom(request.headers) })
    ctx.waitUntil(ib.flush())
    return Response.json({ ok: true })
  },
} satisfies ExportedHandler<Env>
