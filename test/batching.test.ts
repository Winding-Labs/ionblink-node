import { describe, expect, test } from 'bun:test'
import { client } from './helpers'

const ANON = '0192f0c1-7d2a-4b7c-9f3e-1a2b3c4d5e6f'
const SESSION = '0192f0c1-7d2a-7b7c-8f3e-1a2b3c4d5e6f'

describe('batching', () => {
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
