import { describe, expect, test } from 'bun:test'
import { ionblink as expressIonblink } from '../src/express'
import { ionblink as honoIonblink, type HonoContextLike } from '../src/hono'
import type { IonBlink } from '../src/index'
import { client, until } from './helpers'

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
  test('sets c.ionblink and, on Workers, flushes with executionCtx.waitUntil after the handler', async () => {
    const { ib, sent } = client()
    const waited: Promise<unknown>[] = []
    const { c, vars } = fakeContext((p) => waited.push(p))
    await honoIonblink(ib)(c, async () => {
      expect(vars.get('ionblink')).toBe(ib)
      ib.event('Checkout Started', {}, { userId: 'u_1' })
    })
    expect(waited.length).toBe(1)
    await waited[0]
    expect(sent.length).toBe(1)
  })

  test('on Node and Bun (executionCtx throws) it carries on without flushing', async () => {
    const { ib, sent } = client()
    const { c, vars } = fakeContext()
    await honoIonblink(ib)(c, async () => ib.event('A', {}, { userId: 'u_1' }))
    expect(vars.get('ionblink')).toBe(ib)
    expect(sent.length).toBe(0)
  })

  test('takes a function that makes the client from the context (secrets in c.env on Workers)', async () => {
    const { ib } = client()
    const { c, vars } = fakeContext(() => {})
    let seen: unknown
    await honoIonblink((ctx) => ((seen = ctx), ib))(c, async () => {})
    expect(seen).toBe(c)
    expect(vars.get('ionblink')).toBe(ib)
  })
})

describe('ionblink-node/express', () => {
  function fakeRes() {
    const listeners: Record<string, (() => void)[]> = {}
    return {
      on(event: 'finish', fn: () => void) {
        ;(listeners[event] ??= []).push(fn)
        return this
      },
      emit(event: string) {
        for (const fn of listeners[event] ?? []) fn()
      },
      listeners,
    }
  }

  test('sets req.ionblink and calls next()', () => {
    const { ib } = client()
    const req: { ionblink?: IonBlink } = {}
    const res = fakeRes()
    let nexted = 0
    expressIonblink(ib)(req, res, () => nexted++)
    expect(req.ionblink).toBe(ib)
    expect(nexted).toBe(1)
    expect(res.listeners.finish).toBeUndefined()
  })

  test('flushOnFinish flushes when the response finishes', async () => {
    const { ib, sent } = client()
    const req: { ionblink?: IonBlink } = {}
    const res = fakeRes()
    expressIonblink(ib, { flushOnFinish: true })(req, res, () => {})
    req.ionblink!.event('Order Completed', { revenue: 49 }, { userId: 'u_1' })
    expect(sent.length).toBe(0)
    res.emit('finish')
    await until(() => sent.length === 1)
  })
})
