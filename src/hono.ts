// Hono middleware: `app.use(ionblink(ib))`. Typed with small local interfaces, so there is no `hono` dependency.

import type { IonBlink } from './client.js'

/** The parts of Hono's `Context` this middleware uses. */
export interface HonoContextLike {
  set(key: 'ionblink', value: IonBlink): void
  /** Cloudflare Workers and other edge runtimes. Hono's getter throws where there is none (Node, Bun). */
  readonly executionCtx?: { waitUntil(promise: Promise<unknown>): void }
  /** Bindings and secrets on Workers. `any` because Hono's `use()` can't pass your Env type through to here. */
  readonly env?: any
}

/** For `new Hono<{ Variables: IonBlinkVariables }>()`, so `c.get('ionblink')` is typed. */
export type IonBlinkVariables = { ionblink: IonBlink }

/**
 * Puts the client on the context (`c.get('ionblink')`) and, where the runtime has `executionCtx.waitUntil`
 * (Cloudflare Workers), flushes after each response without delaying it. On Node and Bun the client's timer sends.
 *
 * Pass a client, or a function that makes one from the context, for secrets that live in `c.env` on Workers:
 *
 *   app.use(ionblink((c) => new IonBlink(c.env.IONBLINK_SECRET_KEY, { flushInterval: 0 })))
 */
export function ionblink<C extends HonoContextLike>(
  ib: IonBlink | ((c: C) => IonBlink),
): (c: C, next: () => Promise<void>) => Promise<void> {
  return async (c, next) => {
    const client = typeof ib === 'function' ? ib(c) : ib
    c.set('ionblink', client)
    await next()
    let ctx: HonoContextLike['executionCtx']
    try {
      ctx = c.executionCtx
    } catch {
      return // Hono throws "This context has no ExecutionContext" on Node and Bun
    }
    if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(client.flush())
  }
}
