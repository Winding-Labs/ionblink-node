// Validation of what app code passes in. The rules mirror the browser SDK: JSON values only, at most 50 properties
// per object, keys cut to 64 characters, strings cut to 1,024, objects nested at most 4 deep (counting props itself),
// and the whole props JSON at most 8 KB. Nothing here throws: a bad call comes back as a message.

import { LIMITS, type Json } from './protocol.js'

const { maxString, maxProps, maxName } = LIMITS
const MAX_DEPTH = 4
const MAX_PROPS_JSON = 8192
const MAX_ID = 200
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The identity fields of a request, as sent. */
export interface Ids {
  person?: string
  anon?: string
  session?: string
}

export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)

export const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= MAX_ID

const absent = (v: unknown): v is null | undefined | '' => v === undefined || v === null || v === ''

function clean(v: unknown, depth: number): Json | undefined {
  switch (typeof v) {
    case 'string':
      return v.slice(0, maxString)
    case 'number':
      return Number.isFinite(v) ? v : null
    case 'boolean':
      return v
    case 'object': {
      if (v === null) return null
      if (depth > MAX_DEPTH) return undefined
      // Dates (and anything else with toJSON) become what JSON.stringify would write: an ISO string for a Date
      const j = (v as { toJSON?: unknown }).toJSON
      if (typeof j === 'function') return clean(j.call(v), depth + 1)
      if (depth >= MAX_DEPTH) return undefined
      if (Array.isArray(v)) {
        const out: Json[] = []
        for (const x of v.slice(0, maxProps)) {
          const c = clean(x, depth + 1)
          out.push(c === undefined ? null : c)
        }
        return out
      }
      const o: Record<string, Json> = {}
      let n = 0
      for (const k of Object.keys(v)) {
        if (n >= maxProps) break
        const c = clean((v as Record<string, unknown>)[k], depth + 1)
        if (c === undefined) continue
        o[k.slice(0, maxName)] = c
        n++
      }
      return o
    }
    default:
      return undefined // undefined, functions, symbols, bigints
  }
}

/**
 * Cleans props or traits. Returns the clean object, or a string that says why the input can't be used.
 * Keys that would push the JSON past 8 KB (less `reserve`) are dropped and listed in `cut`.
 */
export function cleanProps(p: unknown, what: string, cut: string[], reserve = 0): Record<string, Json> | string {
  if (p === undefined || p === null) return {}
  if (typeof p !== 'object' || Array.isArray(p)) return `${what} must be a plain object, not ${Array.isArray(p) ? 'an array' : typeof p}`
  let o: Record<string, Json>
  try {
    o = clean(p, 0) as Record<string, Json>
  } catch (e) {
    return `${what} could not be read: ${String(e)}`
  }
  const out: Record<string, Json> = {}
  let size = 2 + reserve
  for (const k of Object.keys(o)) {
    const add = JSON.stringify(k).length + JSON.stringify(o[k]).length + 2
    if (size + add > MAX_PROPS_JSON) cut.push(k)
    else {
      out[k] = o[k]!
      size += add
    }
  }
  return out
}

/** Why an event name is invalid, or undefined when it is fine. */
export function nameError(n: unknown): string | undefined {
  if (typeof n !== 'string' || !n.trim()) return 'the name must be a non-empty string'
  if (n.length > maxName) return 'the name is over 64 characters'
  if (n[0] === '$') return 'names starting with "$" are reserved for IonBlink'
  return undefined
}

/** The ids to send for `who`, or a string that says why `who` is invalid. */
export function checkWho(who: unknown): Ids | string {
  if (!who || typeof who !== 'object') return 'who (the third argument) is missing: pass { userId } or { anonId }'
  const { userId, anonId, sessionId } = who as Record<string, unknown>
  const ids: Ids = {}
  if (!absent(userId)) {
    if (!isId(userId)) return 'who.userId must be your own user id: a string of 1-200 characters'
    ids.person = userId
  }
  for (const [k, v] of [['anonId', anonId], ['sessionId', sessionId]] as const) {
    if (!absent(v) && !isUuid(v)) return `who.${k} must be a UUID from the browser's ionblink.ids()`
  }
  if (!absent(anonId)) ids.anon = anonId as string
  if (!absent(sessionId)) {
    if (!ids.anon) return 'who.sessionId needs who.anonId'
    ids.session = sessionId as string
  }
  return ids.person || ids.anon ? ids : 'who needs userId or anonId'
}
