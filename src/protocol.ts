/**
 * IonBlink wire protocol, version 1: the server part.
 *
 * What `ionblink-node` sends and the IonBlink API (`https://api.ionblink.com`) accepts from servers. The browser and
 * React Native SDKs live in https://github.com/Winding-Labs/ionblink-js, whose PROTOCOL.md documents the whole
 * protocol. The IonBlink API's CI checks this file against its own copy, so a change here must land there too.
 *
 *   POST {host}/v1/batch
 *     Authorization: Bearer <secret key, ib_sk_…>
 *     Content-Type: application/json
 *     Content-Encoding: gzip                        (only when the body is gzipped)
 *     Body: JSON `ServerBatch`
 *
 * One request carries one identity: a person, an anonymous visitor (anon, plus their session), or both, which joins
 * them. identify() and set() send the event `{ e: '$set', p: { id, ...traits } }` with `person = id`. App event names
 * never start with `$`.
 *
 * Binding: a request with `person` and the browser's `anon` (and `session`) binds that browser's live session to the
 * person, and IonBlink shows them as verified. The anon must be that session's, on this key's site, or nothing joins.
 * The server's person replaces whatever the browser claimed (a different one is flagged). A request with only
 * `person` joins a session the server bound to them, else the one browser claiming them (still only claimed), else
 * none: with several claimants it attaches to nobody, since any page can claim any user id.
 *
 * Answers: any 2xx = accepted (202 with an optional JSON `ServerAnswer`; extra fields are ignored). 400 = drop the
 * batch. 401/403 = the key is wrong or revoked: stop sending. 413 = split in half and resend. 429 and 5xx = retry with
 * backoff, honouring `Retry-After` (seconds). Every retry of one body keeps its `batch` id (the idempotency key) and
 * updates `sent_at`.
 *
 * Times are client milliseconds since the epoch. The API corrects clock skew with `receive_time - sent_at`.
 */

export const PROTOCOL_VERSION = 1

/** Limits the SDK respects and the API may enforce. */
export const LIMITS = {
  /** Events per request. */
  maxEvents: 200,
  /** Request body cap in bytes as sent (gzipped when Content-Encoding is gzip): 60 KB. */
  maxBody: 61440,
  /** Event name length, and property key length. */
  maxName: 64,
  /** String values are cut to this many characters. */
  maxString: 1024,
  /** Properties per object (extras are dropped). */
  maxProps: 50,
} as const

/** A JSON value. */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

/** One event. */
export interface ServerEvent {
  /** Client ms when the call was made. */
  t: number
  /** Event name: 1-64 characters. `$set` is the SDK's; app names never start with `$`. */
  e: string
  /** Properties (for `$set`: `{ id, ...traits }`). */
  p?: Record<string, Json>
}

/** The body of `POST {host}/v1/batch` from a server. */
export interface ServerBatch {
  v: 1
  lane: 'server'
  /** UUIDv7, the idempotency key: the same on every retry of the same body. */
  batch: string
  /** Client ms at this send attempt (updated on every attempt). */
  sent_at: number
  sdk: { name: 'ionblink-node'; v: string }
  /** Your user id (who.userId): 1-200 characters. */
  person?: string
  /** The browser's anonymous id (who.anonId): a UUID. With `person`, binds that browser's session to the person. */
  anon?: string
  /** The browser's session id (who.sessionId): a UUID, only with `anon`. */
  session?: string
  /** At most 200. */
  events: ServerEvent[]
}

/** The API's answer to a 2xx. Optional; extra fields are ignored. */
export interface ServerAnswer {
  ok?: boolean
}
