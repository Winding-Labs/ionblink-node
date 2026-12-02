import { describe, expect, test } from 'bun:test'
import { IonBlink, LIMITS } from '../src/index'
import { client, fakeFetch, KEY, sleep, until } from './helpers'

const ANON = '0192f0c1-7d2a-4b7c-9f3e-1a2b3c4d5e6f'
const SESSION = '0192f0c1-7d2a-7b7c-8f3e-1a2b3c4d5e6f'

describe('batching', () => {
  test('sends when flushAt events are queued, without flush()', async () => {
    const { ib, sent } = client({ flushAt: 3 })
    ib.event('A', {}, { userId: 'u_1' })
    ib.event('B', {}, { userId: 'u_1' })
    await sleep(10)
    expect(sent.length).toBe(0)
    ib.event('C', {}, { userId: 'u_1' })
    await until(() => sent.length === 1)
    expect(sent[0]!.body.events.map((e) => e.e)).toEqual(['A', 'B', 'C'])
  })

  test('flushAt counts every identity together, then sends one request per identity', async () => {
    const { ib, sent } = client({ flushAt: 3 })
    ib.event('A', {}, { userId: 'u_1' })
    ib.event('B', {}, { userId: 'u_2' })
    ib.event('C', {}, { userId: 'u_1' })
    await until(() => sent.length === 2)
    const byPerson = Object.fromEntries(sent.map((s) => [s.body.person, s.body.events.map((e) => e.e)]))
    expect(byPerson).toEqual({ u_1: ['A', 'C'], u_2: ['B'] })
  })

  test('sends on the timer, flushInterval ms after the first queued event', async () => {
    const { ib, sent } = client({ flushInterval: 30 })
    ib.event('A', {}, { userId: 'u_1' })
    ib.event('B', {}, { userId: 'u_1' })
    await sleep(10)
    expect(sent.length).toBe(0)
    await until(() => sent.length === 1, 500)
    expect(sent[0]!.body.events.length).toBe(2)
    // the timer starts again with the next event
    ib.event('C', {}, { userId: 'u_1' })
    await until(() => sent.length === 2, 500)
  })

  test('flushInterval 0 turns the timer off', async () => {
    const { ib, sent } = client({ flushInterval: 0 })
    ib.event('A', {}, { userId: 'u_1' })
    await sleep(40)
    expect(sent.length).toBe(0)
    await ib.flush()
    expect(sent.length).toBe(1)
  })

  test('groups by identity: person, anon, anon+session and person+anon go in separate requests', async () => {
    const { ib, sent } = client()
    ib.event('P', {}, { userId: 'u_1' })
    ib.event('A', {}, { anonId: ANON })
    ib.event('S', {}, { anonId: ANON, sessionId: SESSION })
    ib.event('J', {}, { userId: 'u_1', anonId: ANON, sessionId: SESSION })
    ib.event('P2', {}, { userId: 'u_1' })
    await ib.flush()
    expect(sent.length).toBe(4)
    const ids = sent.map((s) => ({ person: s.body.person, anon: s.body.anon, session: s.body.session, n: s.body.events.length }))
    expect(ids).toContainEqual({ person: 'u_1', anon: undefined, session: undefined, n: 2 })
    expect(ids).toContainEqual({ person: undefined, anon: ANON, session: undefined, n: 1 })
    expect(ids).toContainEqual({ person: undefined, anon: ANON, session: SESSION, n: 1 })
    expect(ids).toContainEqual({ person: 'u_1', anon: ANON, session: SESSION, n: 1 })
  })

  test('splits a group into requests of at most 200 events', async () => {
    const { ib, sent } = client({ flushAt: 1000 })
    for (let i = 0; i < 450; i++) ib.event('E', { i }, { userId: 'u_1' })
    await ib.flush()
    expect(sent.map((s) => s.body.events.length).sort((a, b) => b - a)).toEqual([200, 200, 50])
    const order = sent.flatMap((s) => s.body.events.map((e) => e.p!.i as number)).sort((a, b) => a - b)
    expect(order).toEqual([...Array(450).keys()])
  })

  test('splits a group so every request is at most 60 KB as sent', async () => {
    const { ib, sent } = client({ flushAt: 1000 })
    const big = Object.fromEntries([...Array(7)].map((_, i) => [`k${i}`, String(i).repeat(1000)]))
    for (let i = 0; i < 20; i++) ib.event('Big', big, { userId: 'u_1' })
    await ib.flush()
    expect(sent.length).toBeGreaterThan(2)
    for (const s of sent) expect(s.bytes).toBeLessThanOrEqual(LIMITS.maxBody)
    expect(sent.reduce((n, s) => n + s.body.events.length, 0)).toBe(20)
  })

  test('with gzip, splits only when the gzipped body passes 60 KB', async () => {
    const { ib, sent } = client({ flushAt: 1000, gzip: true })
    const big = Object.fromEntries([...Array(7)].map((_, i) => [`k${i}`, String(i).repeat(1000)]))
    for (let i = 0; i < 20; i++) ib.event('Big', big, { userId: 'u_1' })
    await ib.flush()
    expect(sent.length).toBe(1) // 140 KB of JSON, but it compresses far below 60 KB
    expect(sent[0]!.bytes).toBeLessThanOrEqual(LIMITS.maxBody)
  })

  test('at most 4 requests in flight', async () => {
    let active = 0
    let max = 0
    const { fetch, sent } = fakeFetch(async () => {
      active++
      max = Math.max(max, active)
      await sleep(15)
      active--
      return 202
    })
    const ib = new IonBlink(KEY, { fetch, flushInterval: 0, gzip: false })
    for (let i = 0; i < 10; i++) ib.event('E', {}, { userId: `u_${i}` })
    await ib.flush()
    expect(sent.length).toBe(10)
    expect(max).toBe(4)
  })

  test('the queue holds at most 10,000 events: past that the oldest are dropped and reported', async () => {
    const { ib, sent, errors } = client({ flushAt: 1_000_000 })
    for (let i = 0; i < 10_005; i++) ib.event('E', { i }, { userId: 'u_1' })
    await ib.flush()
    const dropped = errors.filter((e) => e.code === 'dropped')
    expect(dropped.length).toBe(1)
    expect(dropped[0]!.count).toBe(5)
    const got = sent.flatMap((s) => s.body.events.map((e) => e.p!.i as number))
    expect(got.length).toBe(10_000)
    expect(Math.min(...got)).toBe(5) // 0-4 were the oldest
  })
})

describe('flush', () => {
  test('resolves at once when nothing is queued', async () => {
    const { ib, sent } = client()
    await ib.flush()
    expect(sent.length).toBe(0)
  })

  test('waits for requests already in flight (started by flushAt)', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const { fetch, sent } = fakeFetch(async () => {
      await gate
      return 202
    })
    const ib = new IonBlink(KEY, { fetch, flushAt: 1, flushInterval: 0, gzip: false })
    ib.event('A', {}, { userId: 'u_1' })
    await until(() => sent.length === 1)
    let done = false
    const p = ib.flush().then(() => (done = true))
    await sleep(10)
    expect(done).toBe(false)
    release()
    await p
    expect(done).toBe(true)
  })

  test('does not wait for events queued after the call', async () => {
    const { fetch, sent } = fakeFetch(async (req) => {
      if (req.body.person === 'late') await sleep(200)
      return 202
    })
    const ib = new IonBlink(KEY, { fetch, flushInterval: 0, gzip: false })
    ib.event('A', {}, { userId: 'u_1' })
    const p = ib.flush()
    ib.event('B', {}, { userId: 'late' })
    void ib.flush()
    const t = Date.now()
    await p
    expect(Date.now() - t).toBeLessThan(150)
    await until(() => sent.length === 2)
  })

  test('never rejects: fetch throws synchronously, and onError throws too', async () => {
    const ib = new IonBlink(KEY, {
      fetch: () => {
        throw new Error('boom')
      },
      flushInterval: 0,
      maxRetries: 0,
      onError: () => {
        throw new Error('onError boom')
      },
    })
    ib.event('A', {}, { userId: 'u_1' })
    await expect(ib.flush()).resolves.toBeUndefined()
  })
})

describe('shutdown', () => {
  test('flushes, then later calls do nothing (with a debug note)', async () => {
    const logs: string[] = []
    const saved = console.log
    console.log = (...a: unknown[]) => logs.push(a.join(' '))
    try {
      const { ib, sent } = client({ debug: true })
      ib.event('A', {}, { userId: 'u_1' })
      ib.identify('u_1', { plan: 'pro' })
      await ib.shutdown()
      expect(sent.length).toBe(1)
      expect(sent[0]!.body.events.map((e) => e.e)).toEqual(['A', '$set'])
      ib.event('B', {}, { userId: 'u_1' })
      ib.set({ id: 'u_1' })
      await ib.flush()
      await ib.shutdown()
      expect(sent.length).toBe(1)
      expect(logs.some((l) => l.includes('event() does nothing: shutdown() was called'))).toBe(true)
      expect(logs.some((l) => l.includes('shutdown() does nothing'))).toBe(true)
    } finally {
      console.log = saved
    }
  })

  test('stops waiting after its timeout', async () => {
    const { ib } = client({ script: ['hang'], timeout: 5000 })
    ib.event('A', {}, { userId: 'u_1' })
    const t = Date.now()
    await ib.shutdown(40)
    expect(Date.now() - t).toBeLessThan(500)
  })

  test('stops the timer', async () => {
    const { ib, sent } = client({ flushInterval: 20 })
    await ib.shutdown()
    ib.event('A', {}, { userId: 'u_1' })
    await sleep(50)
    expect(sent.length).toBe(0)
  })
})

describe('disabled', () => {
  test('every call is a no-op and the key may be empty', async () => {
    const { fetch, sent } = fakeFetch()
    const ib = new IonBlink('', { disabled: true, fetch })
    ib.event('A', { x: 1 }, { userId: 'u_1' })
    ib.identify('u_1', { plan: 'pro' })
    ib.set({ id: 'u_1' })
    await ib.flush()
    await ib.shutdown()
    expect(sent.length).toBe(0)
  })
})
