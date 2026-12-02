import { describe, expect, test } from 'bun:test'
import type { Who } from '../src/index'
import { cleanProps } from '../src/validate'
import { client } from './helpers'

const ANON = '0192f0c1-7d2a-4b7c-9f3e-1a2b3c4d5e6f'
const SESSION = '0192f0c1-7d2a-7b7c-8f3e-1a2b3c4d5e6f'

describe('event names', () => {
  test.each([
    ['', 'non-empty'],
    ['   ', 'non-empty'],
    ['x'.repeat(65), 'over 64'],
    ['$set', 'reserved'],
    ['$pageview', 'reserved'],
  ])('%p is dropped with onError invalid', async (name, why) => {
    const { ib, sent, errors } = client()
    ib.event(name, {}, { userId: 'u_1' })
    await ib.flush()
    expect(sent.length).toBe(0)
    expect(errors.length).toBe(1)
    expect(errors[0]!.code).toBe('invalid')
    expect(errors[0]!.message).toContain(why)
  })

  test('a non-string name is dropped and never throws', async () => {
    const { ib, sent, errors } = client()
    ib.event(42 as unknown as string, {}, { userId: 'u_1' })
    ib.event(undefined as unknown as string, {}, { userId: 'u_1' })
    await ib.flush()
    expect(sent.length).toBe(0)
    expect(errors.map((e) => e.code)).toEqual(['invalid', 'invalid'])
  })

  test('64 characters is fine', async () => {
    const { ib, events } = client()
    ib.event('x'.repeat(64), {}, { userId: 'u_1' })
    await ib.flush()
    expect(events().length).toBe(1)
  })
})

describe('who', () => {
  const bad: [string, unknown][] = [
    ['missing', undefined],
    ['empty', {}],
    ['userId too long', { userId: 'u'.repeat(201) }],
    ['userId not a string', { userId: 123 }],
    ['anonId not a UUID', { anonId: 'abc' }],
    ['sessionId not a UUID', { anonId: ANON, sessionId: 'abc' }],
    ['sessionId without anonId', { userId: 'u_1', sessionId: SESSION }],
  ]
  test.each(bad)('%s: dropped with onError invalid', async (_, who) => {
    const { ib, sent, errors } = client()
    ib.event('A', {}, who as Who)
    await ib.flush()
    expect(sent.length).toBe(0)
    expect(errors.map((e) => e.code)).toEqual(['invalid'])
    expect(errors[0]!.message).toContain('who')
    expect(errors[0]!.message).toContain('The call was dropped')
  })

  test('null and empty values count as absent, so { userId: maybeUser?.id, ...whoFrom(h) } works', async () => {
    const { ib, sent, errors } = client()
    ib.event('A', {}, { userId: null, anonId: ANON, sessionId: '' })
    ib.event('B', {}, { userId: 'u_1', anonId: undefined })
    await ib.flush()
    expect(errors).toEqual([])
    expect(sent.map((s) => [s.body.person, s.body.anon, s.body.session])).toContainEqual([undefined, ANON, undefined])
  })
})

describe('props', () => {
  const sendOne = async (props: unknown) => {
    const { ib, events, errors } = client()
    ib.event('A', props as Record<string, unknown>, { userId: 'u_1' })
    await ib.flush()
    return { p: events()[0]?.p, errors }
  }

  test('undefined values are dropped, Dates become ISO strings, non-finite numbers become null', async () => {
    const d = new Date('2026-01-02T03:04:05.678Z')
    const { p } = await sendOne({ a: undefined, d, n: NaN, i: Infinity, ok: 1, f: () => 1, s: Symbol('x'), b: true, z: null })
    expect(p).toEqual({ d: '2026-01-02T03:04:05.678Z', n: null, i: null, ok: 1, b: true, z: null })
  })

  test('strings are cut to 1,024 characters and keys to 64', async () => {
    const { p } = await sendOne({ s: 'x'.repeat(5000), ['k'.repeat(100)]: 1 })
    expect((p!.s as string).length).toBe(1024)
    expect(Object.keys(p!)).toContain('k'.repeat(64))
  })

  test('at most 50 properties per object', async () => {
    const { p } = await sendOne(Object.fromEntries([...Array(80)].map((_, i) => [`k${i}`, i])))
    expect(Object.keys(p!).length).toBe(50)
    expect(p!.k0).toBe(0)
    expect(p!.k50).toBeUndefined()
  })

  test('objects nest at most 4 deep, counting props itself; arrays too', async () => {
    // levels: props (1), a (2), b (3), c and ok (4); anything nested in a 4th-level object or array is dropped
    const { p } = await sendOne({ a: { b: { c: { d: { e: 1 } }, ok: [1, [2]] } } })
    expect(p).toEqual({ a: { b: { c: {}, ok: [1, null] } } })
  })

  test('the whole props JSON stays within 8 KB: keys past the cap are dropped', async () => {
    const props = Object.fromEntries([...Array(12)].map((_, i) => [`k${i}`, String(i % 10).repeat(1000)]))
    const { p } = await sendOne(props)
    expect(JSON.stringify(p).length).toBeLessThanOrEqual(8192)
    expect(Object.keys(p!)).toEqual(['k0', 'k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7'])
  })

  test('an array, a string or a number as props is invalid', async () => {
    for (const props of [[1, 2], 'x', 5]) {
      const { p, errors } = await sendOne(props)
      expect(p).toBeUndefined()
      expect(errors.map((e) => e.code)).toEqual(['invalid'])
    }
  })

  test('a getter that throws makes the call invalid instead of throwing', async () => {
    const props = {
      get boom(): never {
        throw new Error('nope')
      },
    }
    const { errors } = await sendOne(props)
    expect(errors.map((e) => e.code)).toEqual(['invalid'])
  })

  test('cycles and self-returning toJSON end at the depth limit', () => {
    const a: Record<string, unknown> = { x: 1 }
    a.self = a
    const weird = { toJSON: () => weird }
    const out = cleanProps({ a, weird }, 'props', [])
    expect(typeof out).toBe('object')
    expect(JSON.stringify(out).length).toBeLessThan(200)
  })
})

describe('identify and set', () => {
  test('a missing, empty or too-long id is invalid', async () => {
    const { ib, sent, errors } = client()
    ib.identify('', { plan: 'pro' })
    ib.identify('u'.repeat(201))
    ib.set({ plan: 'pro' } as unknown as { id: string })
    ib.set(undefined as unknown as { id: string })
    await ib.flush()
    expect(sent.length).toBe(0)
    expect(errors.map((e) => e.code)).toEqual(['invalid', 'invalid', 'invalid', 'invalid'])
  })

  test('traits follow the props rules, and id is never cut by the 8 KB cap', async () => {
    const { ib, events } = client()
    const traits = Object.fromEntries([...Array(12)].map((_, i) => [`k${i}`, 'x'.repeat(1000)]))
    ib.identify('u'.repeat(200), { ...traits, when: new Date(0), gone: undefined })
    await ib.flush()
    const p = events()[0]!.p!
    expect(p.id).toBe('u'.repeat(200))
    expect(Object.keys(p)[0]).toBe('id')
    expect(JSON.stringify(p).length).toBeLessThanOrEqual(8192)
    expect('gone' in p).toBe(false)
  })

  test('identify with no traits sends just the id', async () => {
    const { ib, events } = client()
    ib.identify('u_1')
    await ib.flush()
    expect(events()).toEqual([{ t: expect.any(Number), e: '$set', p: { id: 'u_1' } }])
  })
})
