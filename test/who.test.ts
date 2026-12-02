import { describe, expect, test } from 'bun:test'
import { whoFrom } from '../src/index'
import { client } from './helpers'

const ANON = '0192f0c1-7d2a-4b7c-9f3e-1a2b3c4d5e6f'
const SESSION = '0192f0c1-7d2a-7b7c-8f3e-1a2b3c4d5e6f'

describe('whoFrom', () => {
  test('fetch Headers (Hono, Next.js, Workers, Deno, Bun)', () => {
    const h = new Headers({ 'X-IonBlink-Anon': ANON, 'x-ionblink-session': SESSION })
    expect(whoFrom(h)).toEqual({ anonId: ANON, sessionId: SESSION })
  })

  test('a plain object (Node and Express req.headers), with string[] values and any case', () => {
    expect(whoFrom({ 'x-ionblink-anon': ANON, 'x-ionblink-session': SESSION, host: 'example.com' })).toEqual({ anonId: ANON, sessionId: SESSION })
    expect(whoFrom({ 'x-ionblink-anon': [ANON, 'second'], 'x-ionblink-session': [SESSION] })).toEqual({ anonId: ANON, sessionId: SESSION })
    expect(whoFrom({ 'X-IonBlink-Anon': ANON })).toEqual({ anonId: ANON })
  })

  test('anything with get(), such as a Map', () => {
    expect(whoFrom(new Map([['x-ionblink-anon', ANON]]))).toEqual({ anonId: ANON })
  })

  test('missing or malformed values are left out', () => {
    expect(whoFrom(new Headers())).toEqual({})
    expect(whoFrom({})).toEqual({})
    expect(whoFrom(undefined)).toEqual({})
    expect(whoFrom(null)).toEqual({})
    expect(whoFrom({ 'x-ionblink-anon': 'not-a-uuid', 'x-ionblink-session': SESSION })).toEqual({})
    expect(whoFrom({ 'x-ionblink-anon': ANON, 'x-ionblink-session': 'undefined' })).toEqual({ anonId: ANON })
    // a session without an anon id is useless on its own
    expect(whoFrom({ 'x-ionblink-session': SESSION })).toEqual({})
  })

  test('spreads into who next to userId, and the event joins the session', async () => {
    const { ib, sent, errors } = client()
    const headers = new Headers({ 'x-ionblink-anon': ANON, 'x-ionblink-session': SESSION })
    ib.event('Order Completed', { revenue: 49 }, { userId: 'u_123', ...whoFrom(headers) })
    ib.event('Webhook', {}, { userId: 'u_123', ...whoFrom(new Headers()) })
    await ib.flush()
    expect(errors).toEqual([])
    const joined = sent.find((s) => s.body.anon)!.body
    expect([joined.person, joined.anon, joined.session]).toEqual(['u_123', ANON, SESSION])
  })
})
