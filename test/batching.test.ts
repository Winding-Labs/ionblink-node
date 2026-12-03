import { describe, expect, test } from 'bun:test'
import { IonBlink } from '../src/index'
import { client, fakeFetch, until } from './helpers'

const ANON = '0192f0c1-7d2a-4b7c-9f3e-1a2b3c4d5e6f'
const SESSION = '0192f0c1-7d2a-7b7c-8f3e-1a2b3c4d5e6f'

describe('batching', () => {

  test('flushAt counts every identity together, then sends one request per identity', async () => {
    const { ib, sent } = client({ flushAt: 3 })
    ib.event('A', {}, { userId: 'u_1' })
    ib.event('B', {}, { userId: 'u_2' })
    ib.event('C', {}, { userId: 'u_1' })
    await until(() => sent.length === 2)
    const byPerson = Object.fromEntries(sent.map((s) => [s.body.person, s.body.events.map((e) => e.e)]))
    expect(byPerson).toEqual({ u_1: ['A', 'C'], u_2: ['B'] })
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
