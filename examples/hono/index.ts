// Hono on Bun: POST /checkout records "Order Completed" and joins it to the visitor's browser session.
import { Hono } from 'hono'
import { IonBlink, whoFrom } from 'ionblink-node'
import { ionblink, type IonBlinkVariables } from 'ionblink-node/hono'

const ib = new IonBlink(process.env.IONBLINK_SECRET_KEY!, { debug: true })

const app = new Hono<{ Variables: IonBlinkVariables }>()
app.use(ionblink(ib))

app.post('/checkout', async (c) => {
  type Body = { userId?: string; total?: number }
  const { userId = 'u_123', total = 49 }: Body = await c.req.json<Body>().catch(() => ({}))
  // …charge the card…
  c.get('ionblink').event('Order Completed', { revenue: total, currency: 'USD' }, { userId, ...whoFrom(c.req.raw.headers) })
  return c.json({ ok: true })
})

// a long-running server: send what is queued before exiting
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await ib.shutdown()
    process.exit(0)
  })
}

export default { port: 3000, fetch: app.fetch }
