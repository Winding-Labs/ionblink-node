import { describe, expect, test } from 'bun:test'
import { backoff } from '../src/client'
import { IonBlink, VERSION, whoFrom } from '../src/index'
import { uuidv7 } from '../src/uuid'
import { captureConsole, client, fakeFetch, KEY, until } from './helpers'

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

  test('an event with no props has no p', async () => {
    const { ib, events } = client()
    ib.event('Signed Up', undefined, { userId: 'u_1' })
    ib.event('Logged In', {}, { userId: 'u_1' })
    await ib.flush()
    expect(events()).toEqual([
      { t: expect.any(Number), e: 'Signed Up' },
      { t: expect.any(Number), e: 'Logged In' },
    ])
  })

  test('identify and set send $set with person = id, id first in p', async () => {
    const { ib, sent } = client()
    ib.identify('u_1', { email: 'ada@example.com', plan: 'pro', id: 'ignored' })
    ib.set({ plan: 'team', id: 'u_2' })
    await ib.flush()
    const byPerson = Object.fromEntries(sent.map((s) => [s.body.person, s.body.events]))
    expect(byPerson.u_1).toEqual([{ t: expect.any(Number), e: '$set', p: { id: 'u_1', email: 'ada@example.com', plan: 'pro' } }])
    expect(Object.keys(byPerson.u_2![0]!.p!)).toEqual(['id', 'plan'])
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

  test('gzip: Content-Encoding gzip, and the body round-trips through DecompressionStream', async () => {
    const { ib, sent } = client({ gzip: true })
    ib.event('A', { note: 'x'.repeat(500) }, { userId: 'u_1' })
    await ib.flush()
    expect(sent[0]!.headers['Content-Encoding']).toBe('gzip')
    expect(sent[0]!.body.events[0]!.p).toEqual({ note: 'x'.repeat(500) }) // fakeFetch gunzipped it
    expect(sent[0]!.bytes).toBeLessThan(200)
  })

  test('gzip is on by default where CompressionStream exists', async () => {
    const { fetch, sent } = fakeFetch()
    const ib = new IonBlink(KEY, { fetch, flushInterval: 0 })
    ib.event('A', {}, { userId: 'u_1' })
    await ib.flush()
    expect(sent[0]!.headers['Content-Encoding']).toBe('gzip')
  })

  test('uuidv7: version 7, variant 10, time-ordered prefix', () => {
    const a = uuidv7(1_700_000_000_000)
    const b = uuidv7(1_700_000_000_001)
    expect(a).toMatch(UUID7)
    expect(a.slice(0, 13) < b.slice(0, 13)).toBe(true)
    expect(a.replace(/-/g, '').slice(0, 12)).toBe((1_700_000_000_000).toString(16).padStart(12, '0'))
    expect(new Set([...Array(1000)].map(() => uuidv7())).size).toBe(1000)
  })
})

describe('answers', () => {
  test('any 2xx is done; extra JSON fields are ignored', async () => {
    const { ib, sent, errors } = client({ script: [{ status: 200, body: '{"ok":true,"extra":[1,2]}' }] })
    ib.event('A', {}, { userId: 'u_1' })
    await ib.flush()
    expect(sent.length).toBe(1)
    expect(errors).toEqual([])
  })

  test('400 drops the batch and reports dropped, with the server message', async () => {
    const { ib, sent, errors } = client({ script: [{ status: 400, body: 'bad event name' }] })
    ib.event('A', {}, { userId: 'u_1' })
    ib.event('B', {}, { userId: 'u_1' })
    await ib.flush()
    expect(sent.length).toBe(1)
    expect(errors.length).toBe(1)
    expect(errors[0]!.code).toBe('dropped')
    expect(errors[0]!.status).toBe(400)
    expect(errors[0]!.count).toBe(2)
    expect(errors[0]!.message).toContain('bad event name')
  })

  test('413 splits in half and resends each half under a new batch id', async () => {
    const { ib, sent, errors } = client({ script: [413, 202] })
    for (let i = 0; i < 10; i++) ib.event('E', { i }, { userId: 'u_1' })
    await ib.flush()
    expect(sent.map((s) => s.body.events.length)).toEqual([10, 5, 5])
    expect(new Set(sent.map((s) => s.body.batch)).size).toBe(3)
    expect(errors).toEqual([])
  })

  test('413 on a single event drops it', async () => {
    const { ib, sent, errors } = client({ script: [413] })
    ib.event('E', {}, { userId: 'u_1' })
    await ib.flush()
    expect(sent.length).toBe(1)
    expect(errors.map((e) => [e.code, e.count])).toEqual([['dropped', 1]])
  })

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

  test('429 honours Retry-After, keeps the batch id and updates sent_at', async () => {
    const { ib, sent, errors } = client({ script: [{ status: 429, headers: { 'Retry-After': '0.03' } }, 202] })
    ib.event('A', {}, { userId: 'u_1' })
    await ib.flush()
    expect(sent.length).toBe(2)
    expect(sent[1]!.body.batch).toBe(sent[0]!.body.batch)
    expect(sent[1]!.body.sent_at - sent[0]!.body.sent_at).toBeGreaterThanOrEqual(25)
    expect(sent[1]!.body.events).toEqual(sent[0]!.body.events)
    expect(errors).toEqual([])
  })

  test('5xx answers retry with the same batch id', async () => {
    const ra0 = { 'Retry-After': '0' }
    const { ib, sent, errors } = client({ script: [{ status: 503, headers: ra0 }, { status: 500, headers: ra0 }, 202], maxRetries: 3 })
    ib.event('A', {}, { userId: 'u_1' })
    await ib.flush()
    expect(sent.length).toBe(3)
    expect(new Set(sent.map((s) => s.body.batch)).size).toBe(1)
    expect(errors).toEqual([])
  })

  test('a network error retries after about 500 ms (no Retry-After), with the same batch id', async () => {
    const { ib, sent, errors } = client({ script: ['throw', 202], maxRetries: 1 })
    ib.event('A', {}, { userId: 'u_1' })
    const t = Date.now()
    await ib.flush()
    expect(Date.now() - t).toBeGreaterThanOrEqual(370)
    expect(sent.length).toBe(2)
    expect(sent[1]!.body.batch).toBe(sent[0]!.body.batch)
    expect(errors).toEqual([])
  })

  test('gives up after maxRetries and reports gave_up', async () => {
    const { ib, sent, errors } = client({ script: [{ status: 502, headers: { 'Retry-After': '0' } }], maxRetries: 2 })
    ib.event('A', {}, { userId: 'u_1' })
    ib.event('B', {}, { userId: 'u_1' })
    await ib.flush()
    expect(sent.length).toBe(3)
    expect(errors.map((e) => [e.code, e.count, e.status])).toEqual([['gave_up', 2, 502]])
  })

  test('times out a request with AbortController', async () => {
    const { ib, sent, errors } = client({ script: ['hang'], timeout: 30, maxRetries: 0 })
    ib.event('A', {}, { userId: 'u_1' })
    const t = Date.now()
    await ib.flush()
    expect(Date.now() - t).toBeLessThan(500)
    expect(sent.length).toBe(1)
    expect(errors[0]!.code).toBe('gave_up')
    expect(errors[0]!.message).toContain('timed out after 30 ms')
  })

  test('other 4xx answers (such as 404 from a wrong host) are rejected, not retried', async () => {
    const { ib, sent, errors } = client({ script: [404] })
    ib.event('A', {}, { userId: 'u_1' })
    await ib.flush()
    expect(sent.length).toBe(1)
    expect(errors.map((e) => [e.code, e.status])).toEqual([['rejected', 404]])
    expect(errors[0]!.message).toContain('options.host')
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

  test('backoff: 500 ms × 2^n ± 25%, capped at 30 s; Retry-After wins, also capped', () => {
    for (let n = 0; n < 12; n++) {
      for (let i = 0; i < 50; i++) {
        const w = backoff(n)
        const base = 500 * 2 ** n
        expect(w).toBeGreaterThanOrEqual(Math.min(30_000, Math.floor(base * 0.75)))
        expect(w).toBeLessThanOrEqual(Math.min(30_000, Math.ceil(base * 1.25)))
      }
    }
    expect(backoff(0, 2000)).toBe(2000)
    expect(backoff(5, 0)).toBe(0)
    expect(backoff(0, 120_000)).toBe(30_000)
  })

  test('a fetch that never answers and ignores the signal still lets shutdown() return', async () => {
    const ib = new IonBlink(KEY, { fetch: () => new Promise(() => {}), flushInterval: 0, timeout: 5000 })
    ib.event('A', {}, { userId: 'u_1' })
    await ib.shutdown(30)
  })

  test('requests from a flushAt run finish even if nobody awaits them', async () => {
    const { ib, sent } = client({ flushAt: 1 })
    ib.event('A', {}, { userId: 'u_1' })
    await until(() => sent.length === 1)
  })
})
