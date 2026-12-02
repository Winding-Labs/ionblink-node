import { after } from 'next/server'
import { whoFrom } from 'ionblink-node'
import { ib } from '@/lib/ionblink'

export async function POST(request: Request) {
  const { userId = 'u_123', total = 49 } = (await request.json().catch(() => ({}))) as { userId?: string; total?: number }
  // …charge the card…
  ib.event('Order Completed', { revenue: total, currency: 'USD' }, { userId, ...whoFrom(request.headers) })
  // runs after the response is sent, so the user doesn't wait and the event still goes out
  after(() => ib.flush())
  return Response.json({ ok: true })
}
