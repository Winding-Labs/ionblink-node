import { isUuid } from './validate.js'

/** Anything with `get(name)`: fetch `Headers`, Next.js `headers()`, a `Map`. */
export interface HeadersLike {
  get(name: string): string | null | undefined
}

/** Request headers: fetch `Headers`, or a plain object such as Node and Express `req.headers`. */
export type HeaderSource = HeadersLike | Record<string, string | string[] | undefined>

function read(h: HeaderSource, name: string): unknown {
  if (typeof (h as HeadersLike).get === 'function') return (h as HeadersLike).get(name)
  const o = h as Record<string, unknown>
  if (o[name] !== undefined) return o[name]
  for (const k in o) if (k.toLowerCase() === name) return o[k]
  return undefined
}

/**
 * Reads the browser's ids from the `x-ionblink-anon` and `x-ionblink-session` request headers, so a server event joins
 * that visitor's live session. Missing or malformed values are left out, so the result is always safe to spread:
 *
 *   ib.event('Order Completed', props, { userId: user.id, ...whoFrom(req.headers) })
 *
 * In the browser, send them with `const ids = ionblink.ids()` and
 * `fetch('/api/checkout', { headers: { 'x-ionblink-anon': ids.anon, 'x-ionblink-session': ids.session } })`.
 */
export function whoFrom(headers: HeaderSource | null | undefined): { anonId?: string; sessionId?: string } {
  if (!headers || typeof headers !== 'object') return {}
  const pick = (name: string): string | undefined => {
    let v = read(headers, name)
    if (Array.isArray(v)) v = v[0]
    return typeof v === 'string' ? v.trim() : undefined
  }
  const anon = pick('x-ionblink-anon')
  if (!isUuid(anon)) return {}
  const session = pick('x-ionblink-session')
  return isUuid(session) ? { anonId: anon, sessionId: session } : { anonId: anon }
}
