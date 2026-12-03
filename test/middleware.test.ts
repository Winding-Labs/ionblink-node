import { describe, expect, test } from 'bun:test'
import { ionblink as honoIonblink, type HonoContextLike } from '../src/hono'
import type { IonBlink } from '../src/index'
import { client } from './helpers'

/** A stand-in for Hono's Context. `executionCtx` throws like Hono does when the runtime has none (Node, Bun). */
function fakeContext(waitUntil?: (p: Promise<unknown>) => void) {
  const vars = new Map<string, unknown>()
  const c = {
    set: (k: 'ionblink', v: IonBlink) => void vars.set(k, v),
    get executionCtx(): { waitUntil(p: Promise<unknown>): void } {
      if (!waitUntil) throw new Error('This context has no ExecutionContext')
      return { waitUntil }
    },
  } satisfies HonoContextLike
  return { c, vars }
}

describe('ionblink-node/hono', () => {

  test('takes a function that makes the client from the context (secrets in c.env on Workers)', async () => {
    const { ib } = client()
    const { c, vars } = fakeContext(() => {})
    let seen: unknown
    await honoIonblink((ctx) => ((seen = ctx), ib))(c, async () => {})
    expect(seen).toBe(c)
    expect(vars.get('ionblink')).toBe(ib)
  })
})
