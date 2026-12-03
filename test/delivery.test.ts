import { describe, expect, test } from 'bun:test'
import { IonBlink, VERSION, whoFrom } from '../src/index'
import { uuidv7 } from '../src/uuid'
import { captureConsole, client, KEY } from './helpers'

const UUID7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('wire format', () => {
  test('POST {host}/v1/batch with the bearer key and a ServerBatch body', async () => {
    const { ib, sent } = client()
    const before = Date.now()
    ib.event('Order Completed', { order_id: 'o_1', revenue: 49, currency: 'USD' }, { userId: 'u_123' })
    await ib.flush()
    expect(sent.length).toBe(1)
    const s = sent[0]!
    expect(s.url).toBe('https://api.ionblink.com/v1/batch')
    expect(s.headers).toEqual({ Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' })
    const b = s.body
    expect(Object.keys(b)).toEqual(['v', 'lane', 'batch', 'sent_at', 'sdk', 'person', 'events'])
    expect(b.v).toBe(1)
    expect(b.lane).toBe('server')
    expect(b.batch).toMatch(UUID7)
    expect(b.sent_at).toBeGreaterThanOrEqual(before)
    expect(b.sdk).toEqual({ name: 'ionblink-node', v: VERSION })
    expect(b.person).toBe('u_123')
    expect(b.events).toEqual([{ t: expect.any(Number), e: 'Order Completed', p: { order_id: 'o_1', revenue: 49, currency: 'USD' } }])
    expect(b.events[0]!.t).toBeGreaterThanOrEqual(before)
  })

  test('identify({ userId, anonId, sessionId }) binds: one batch names the person and the browser session', async () => {
    const { ib, sent, errors } = client()
    const anon = uuidv7()
    const session = uuidv7()
    ib.identify({ userId: 'u_1', anonId: anon, sessionId: session, traits: { plan: 'pro' } })
    ib.identify({ userId: 'u_2', ...whoFrom({}) }) // no browser ids: traits only
    ib.identify({ userId: 'u_3', anonId: 'not-a-uuid' })
    ib.identify({ userId: 'u_4', sessionId: session })
    await ib.flush()
    const one = sent.find((s) => s.body.person === 'u_1')!.body
    expect([one.anon, one.session, one.events]).toEqual([anon, session, [{ t: expect.any(Number), e: '$set', p: { id: 'u_1', plan: 'pro' } }]])
    const two = sent.find((s) => s.body.person === 'u_2')!.body
    expect(['anon' in two, 'session' in two]).toEqual([false, false])
    expect(sent.length).toBe(2)
    expect(errors.map((e) => [e.code, e.message])).toEqual([
      ['invalid', expect.stringContaining('anonId must be a UUID')],
      ['invalid', expect.stringContaining('sessionId needs who.anonId')],
    ])
  })

  test('a custom host (a first-party proxy) with a path and a trailing slash', async () => {
    const { ib, sent } = client({ host: 'https://example.com/ib/' })
    ib.event('A', {}, { userId: 'u_1' })
    await ib.flush()
    expect(sent[0]!.url).toBe('https://example.com/ib/v1/batch')
  })
})

describe('answers', () => {
  test('401 disables the client for its lifetime and logs once, without the key', async () => {
    const { ib, sent, errors } = client({ script: [401] })
    const out = await captureConsole(async () => {
      ib.event('A', {}, { userId: 'u_1' })
      ib.event('B', {}, { userId: 'u_2' }) // a second request that also gets 401
      await ib.flush()
      ib.event('C', {}, { userId: 'u_1' })
      await ib.flush()
    })
    expect(sent.length).toBe(2)
    expect(out).toEqual([
      '[ionblink] IonBlink rejected the secret key (revoked, or for another site). Create a new one in Settings → Sites → Server keys.',
    ])
    expect(errors.filter((e) => e.code === 'bad_key').length).toBe(1)
    expect(errors[0]!.status).toBe(401)
    expect(out.join('\n')).not.toContain(KEY)
  })

  test('403 does the same', async () => {
    const { ib, sent, errors } = client({ script: [403] })
    await captureConsole(async () => {
      ib.event('A', {}, { userId: 'u_1' })
      await ib.flush()
      ib.event('B', {}, { userId: 'u_1' })
      await ib.flush()
    })
    expect(sent.length).toBe(1)
    expect(errors.map((e) => e.code)).toEqual(['bad_key'])
  })

  test('a redirect is never followed (the next hop would get the key): asked for manual, a 3xx is rejected', async () => {
    const inits: { redirect?: string }[] = []
    const errors: { code: string; status?: number }[] = []
    const ib = new IonBlink(KEY, {
      fetch: async (_url, init) => {
        inits.push(init)
        return new Response(null, { status: 307, headers: { location: 'https://elsewhere.example/v1/batch' } })
      },
      onError: (e) => errors.push(e),
    })
    ib.event('A', {}, { userId: 'u_1' })
    await ib.flush()
    expect(inits.map((i) => i.redirect)).toEqual(['manual'])
    expect(errors.map((e) => [e.code, e.status])).toEqual([['rejected', 307]])
  })
})
