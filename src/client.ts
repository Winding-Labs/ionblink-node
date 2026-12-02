import { IonBlinkError, type IonBlinkErrorCode } from './errors.js'
import { LIMITS, PROTOCOL_VERSION, type Json, type ServerBatch, type ServerEvent } from './protocol.js'
import { uuidv7 } from './uuid.js'
import { checkWho, cleanProps, isId, nameError, type Ids } from './validate.js'
import { VERSION } from './version.js'

/** Who an event is about: `userId`, `anonId`, or both. `sessionId` only with `anonId`. */
export interface Who {
  /** Your own user id (1-200 characters). Never an email. */
  userId?: string | null
  /** The browser's anonymous id: `ionblink.ids().anon`, or use `whoFrom(req.headers)`. */
  anonId?: string | null
  /** The browser's session id: `ionblink.ids().session`, or use `whoFrom(req.headers)`. */
  sessionId?: string | null
}

/** `identify({ ... })`: a person, and the browser session your server saw them sign in from. */
export interface IdentifyInput {
  /** Your own user id (1-200 characters). Never an email. */
  userId: string
  /** The browser's anonymous id from the request your server authenticated: `whoFrom(req.headers)`. With it, IonBlink
   *  binds that browser's session to `userId` and shows the person as verified. */
  anonId?: string | null
  /** The browser's session id, from the same request. Only with `anonId`. */
  sessionId?: string | null
  /** Traits, as for `set()`. */
  traits?: Props | null
}

/** Event properties or person traits: a plain object of JSON values. Dates become ISO strings. */
// `any`, not `unknown`, so values typed with an interface fit too
export type Props = Record<string, any>

/** Person traits for `set()`: `id` is your own user id. */
export type Traits = Props & { id: string }

/** The part of a fetch Response the SDK reads. */
export interface FetchResponse {
  readonly status: number
  readonly headers: { get(name: string): string | null }
  text(): Promise<string>
}

/** The part of fetch the SDK uses. The global fetch, undici and node-fetch all fit. */
export type FetchLike = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string | ArrayBuffer; signal: AbortSignal; redirect: 'manual' },
) => Promise<FetchResponse>

export interface IonBlinkOptions {
  /** Where events go: an https URL (a first-party proxy also works; http only for localhost). Default `'https://api.ionblink.com'`. */
  host?: string
  /** Send once this many events are queued (all identities together). Default `20`. */
  flushAt?: number
  /** Send queued events at most this many ms after they were queued; `0` turns the timer off. Default `1000`. */
  flushInterval?: number
  /** Retries after a network error, timeout, 429 or 5xx, with backoff. Default `3`. */
  maxRetries?: number
  /** Timeout per request in ms. Default `10000`. */
  timeout?: number
  /** A custom fetch (a proxy agent, a test double). Default: the global `fetch`. */
  fetch?: FetchLike
  /** Every call is a no-op and the key may be empty. Handy in tests. Default `false`. */
  disabled?: boolean
  /** Log what is queued and sent with `console.log` (never the key). Default `false`. */
  debug?: boolean
  /** Called for dropped events, give-ups, a rejected key and invalid calls. It never throws into your code. */
  onError?: (error: IonBlinkError) => void
  /** Gzip request bodies. Default `true` when `CompressionStream` exists (Node 18+, Bun, Deno, Workers). */
  gzip?: boolean
}

const HOST = 'https://api.ionblink.com'
const WHERE = 'Settings → Sites → Server keys'
const MAX_QUEUE = 10_000
const MAX_FLYING = 4
const TAG = '[ionblink]'
const SDK = { name: 'ionblink-node', v: VERSION } as const

interface Item {
  /** Identity key. anon and session are fixed-format UUIDs, so putting person last keeps it unambiguous. */
  k: string
  ids: Ids
  ev: ServerEvent
  /** Queue sequence number: flush() waits for every item up to the last one queued at call time. */
  s: number
}

function keyError(key: string): string | undefined {
  if (!key) {
    return `the secret key is missing. Pass it from the server's environment, new IonBlink(process.env.IONBLINK_SECRET_KEY), with a key from ${WHERE} in the IonBlink app. In tests, pass { disabled: true }.`
  }
  if (key.startsWith('ib_pk_')) {
    return `that's a site key for browsers and apps; server events need a secret key (ib_sk_…) from ${WHERE} in the IonBlink app.`
  }
  if (/^ib_sk_[0-9A-Za-z]{40}$/.test(key)) return undefined
  const why = !key.startsWith('ib_sk_') ? "doesn't start with ib_sk_" : key.length !== 46 ? `has ${key.length} characters` : 'has other characters'
  return `the secret key looks wrong: it should be ib_sk_ and 40 letters and digits (46 characters), but this one ${why}. Copy it again from ${WHERE} in the IonBlink app.`
}

function num(o: IonBlinkOptions, k: 'flushAt' | 'flushInterval' | 'maxRetries' | 'timeout', d: number, min: number): number {
  const v = o[k] ?? d
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min) {
    throw new TypeError(`IonBlink: options.${k} must be a number of at least ${min} (default ${d})`)
  }
  return v
}

const unref = (t: unknown): void => (t as { unref?: () => void }).unref?.()

/** The host as a URL, or why it can't be one. Every request carries the secret key, so plain http is for loopback only. */
function hostError(host: string): string | undefined {
  let u: URL
  try {
    u = new URL(host)
  } catch {
    return `options.host must be an https URL, such as ${HOST}`
  }
  if (u.protocol === 'https:') return undefined
  if (u.protocol !== 'http:') return `options.host must be an https URL, such as ${HOST}`
  if (/^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(u.hostname) || u.hostname.endsWith('.localhost')) return undefined
  return 'options.host must use https: every request carries the secret key (http is only for localhost)'
}

/** A browser, or a React Native or Expo app (which has `window` but no `document`): anything shipped there is public. */
function clientRuntime(): string | undefined {
  const g = globalThis as { window?: unknown; document?: unknown; navigator?: { product?: unknown } }
  if (g.navigator?.product === 'ReactNative') return 'An app bundle is public, so never put a secret key in one; use ionblink-react-native there'
  if (g.window !== undefined && g.document !== undefined) return 'Never ship a secret key to the browser; use ionblink-js there'
  return undefined
}

const plural = (n: number): string => `${n} event${n > 1 ? 's' : ''}`

/** Wait before retry `n` (0-based): 500 ms × 2^n with ±25% jitter, or the server's Retry-After; at most 30 s. */
export const backoff = (n: number, retryAfterMs?: number): number =>
  Math.round(Math.min(30_000, retryAfterMs ?? 500 * 2 ** n * (0.75 + Math.random() / 2)))

/**
 * IonBlink's server client. Create one per process (or per request on Cloudflare Workers), with a secret key:
 *
 *   const ib = new IonBlink(process.env.IONBLINK_SECRET_KEY!)
 *   ib.event('Order Completed', { revenue: 49 }, { userId: 'u_123' })
 *   await ib.flush()
 *
 * Calls queue events in memory and return at once. Nothing throws after the constructor: problems go to `onError`.
 */
export class IonBlink {
  readonly #key: string
  readonly #url: string
  readonly #flushAt: number
  readonly #interval: number
  readonly #retries: number
  readonly #timeout: number
  readonly #fetch: FetchLike | undefined
  readonly #debug: boolean
  readonly #onError: ((error: IonBlinkError) => void) | undefined
  readonly #gzip: boolean
  #queue: Item[] = []
  #seq = 0
  #drainTo = 0
  #flying = new Set<number>()
  #waiters: [number, () => void][] = []
  #timer: unknown
  #drops = 0
  #off: boolean
  #badKey = false
  #closed = false

  /**
   * @param secretKey Your secret key (`ib_sk_…`) from Settings → Sites → Server keys. Keep it on the server.
   * @throws TypeError when the key is missing or malformed, an option is invalid, or this runs in a browser or an app.
   */
  constructor(secretKey: string, options: IonBlinkOptions = {}) {
    const where = clientRuntime()
    if (where) throw new TypeError(`IonBlink: ionblink-node runs on servers only. ${where}.`)
    const o = options
    const key = `${secretKey ?? ''}`.trim()
    const bad = (key || !o.disabled) && keyError(key)
    if (bad) throw new TypeError('IonBlink: ' + bad)
    const host = `${o.host ?? HOST}`.replace(/\/+$/, '')
    const badHost = hostError(host)
    if (badHost) throw new TypeError('IonBlink: ' + badHost)
    this.#key = key
    this.#url = host + '/v1/batch'
    this.#flushAt = num(o, 'flushAt', 20, 1)
    this.#interval = num(o, 'flushInterval', 1000, 0)
    this.#retries = num(o, 'maxRetries', 3, 0)
    this.#timeout = num(o, 'timeout', 10_000, 1)
    this.#fetch = o.fetch
    this.#debug = !!o.debug
    this.#onError = o.onError
    this.#gzip = o.gzip !== false && typeof CompressionStream === 'function'
    this.#off = !!o.disabled
  }

  /**
   * Records an event. Names are 1-64 characters and don't start with `$`.
   * @param name What happened, such as `'Order Completed'`.
   * @param props Properties: a plain object of JSON values (at most 50 keys, 8 KB as JSON).
   * @param who `{ userId }`, `{ anonId, sessionId }` from the browser (see `whoFrom`), or both to join them.
   */
  event(name: string, props: Props | null | undefined, who: Who): void {
    if (this.#skip('event')) return
    const t = Date.now()
    const m = `event("${name}")`
    const bad = nameError(name)
    if (bad) return this.#invalid(`${m}: ${bad}`)
    const ids = checkWho(who)
    if (typeof ids === 'string') return this.#invalid(`${m}: ${ids}`)
    const p = this.#clean(m, props, 0)
    if (p) this.#push(ids, Object.keys(p).length ? { t, e: name, p } : { t, e: name })
  }

  /**
   * Sets traits on a person. The same as `set({ id: userId, ...traits })`.
   * @param userId Your own user id (1-200 characters). Never an email.
   */
  identify(userId: string, traits?: Props | null): void
  /**
   * Sets traits on a person and binds the browser session they signed in from: call it once your server has
   * authenticated the request, with the browser's ids from its headers. Anyone can make a browser claim any user id,
   * so IonBlink shows a person as verified only after a binding like this one.
   * @example ib.identify({ userId: user.id, ...whoFrom(req.headers), traits: { plan: 'pro' } })
   */
  identify(input: IdentifyInput): void
  identify(a: string | IdentifyInput, traits?: Props | null): void {
    if (a && typeof a === 'object') {
      const o = a as Partial<IdentifyInput>
      return this.#person('identify', o.userId, o.traits, { anonId: o.anonId, sessionId: o.sessionId })
    }
    this.#person('identify', a, traits)
  }

  /** Sets traits on the person `traits.id` (your own user id, never an email). */
  set(traits: Traits): void {
    this.#person('set', (traits as Partial<Traits> | null | undefined)?.id, traits)
  }

  /** Sends everything queued now and waits for requests already in flight, until all of it is sent or given up. Never rejects. */
  flush(): Promise<void> {
    return this.#skip('flush') ? Promise.resolve() : this.#flush()
  }

  /**
   * Stops the timer, flushes, and waits for requests in flight, for at most `timeoutMs`. Later calls do nothing.
   * Call it before a long-running process exits. Never rejects.
   */
  async shutdown(timeoutMs = 5000): Promise<void> {
    if (this.#skip('shutdown')) return
    const done = this.#flush()
    this.#closed = true
    let t: unknown
    await Promise.race([done, new Promise<void>((r) => (t = setTimeout(r, timeoutMs)))])
    clearTimeout(t as number)
  }

  #person(m: string, id: unknown, traits: unknown, browser?: Pick<Who, 'anonId' | 'sessionId'>): void {
    if (this.#skip(m)) return
    const t = Date.now()
    if (!isId(id)) return this.#invalid(`${m}(): the id must be your own user id: a string of 1-200 characters`)
    // with the browser's ids, the batch names the person and that session together, which binds them
    const ids = browser ? checkWho({ userId: id, ...browser }) : { person: id }
    if (typeof ids === 'string') return this.#invalid(`${m}(): ${ids}`)
    // the reserve keeps room for `id`, which goes first so the 8 KB cap never cuts it
    const p = this.#clean(`${m}()`, traits, JSON.stringify(id).length + 6)
    if (!p) return
    delete p.id
    this.#push(ids, { t, e: '$set', p: { id, ...p } })
  }

  #clean(m: string, props: unknown, reserve: number): Record<string, Json> | undefined {
    const cut: string[] = []
    const p = cleanProps(props, m.startsWith('event') ? 'props' : 'traits', cut, reserve)
    if (typeof p === 'string') return this.#invalid(`${m}: ${p}`)
    if (cut.length) this.#log(`${m}: past 8 KB, dropped ${cut.join(', ')}`)
    return p
  }

  #push(ids: Ids, ev: ServerEvent): void {
    const q = this.#queue
    q.push({ k: `${ids.anon ?? ''} ${ids.session ?? ''} ${ids.person ?? ''}`, ids, ev, s: ++this.#seq })
    if (q.length > MAX_QUEUE) {
      // reported when a request finishes or flush() runs, so an outage at high traffic doesn't call onError per event
      q.shift()
      this.#drops++
      this.#check()
    }
    if (q.length >= this.#flushAt) this.#drain()
    else if (this.#interval && !this.#timer) unref((this.#timer = setTimeout(() => this.#drain(), this.#interval)))
  }

  #reportDrops(): void {
    const n = this.#drops
    this.#drops = 0
    if (n) this.#error('dropped', `the queue passed ${MAX_QUEUE} events; dropped the oldest ${n}`, n)
  }

  // Nothing in here throws (onError is guarded and delivery is async), so the promise only ever resolves.
  #flush(): Promise<void> {
    this.#reportDrops()
    this.#drain()
    const target = this.#seq
    return new Promise((r) => {
      this.#waiters.push([target, r])
      this.#check()
    })
  }

  /** Marks everything queued so far for sending, and starts as many requests as there are free slots. */
  #drain(): void {
    clearTimeout(this.#timer as number)
    this.#timer = undefined
    this.#drainTo = this.#seq
    this.#pump()
  }

  #pump(): void {
    for (;;) {
      const head = this.#queue[0]
      if (this.#off || this.#flying.size >= MAX_FLYING || !head || head.s > this.#drainTo) return
      // the oldest item's identity, up to 200 events of it, in order
      const take: Item[] = []
      const rest: Item[] = []
      for (const it of this.#queue) (it.k === head.k && take.length < LIMITS.maxEvents ? take : rest).push(it)
      this.#queue = rest
      this.#flying.add(head.s)
      void this.#deliver(head.ids, take.map((i) => i.ev))
        .catch(() => {})
        .finally(() => {
          this.#flying.delete(head.s)
          this.#reportDrops()
          this.#pump()
          this.#check()
        })
    }
  }

  /** Resolves every flush() whose items are all sent or given up. */
  #check(): void {
    let min = this.#queue[0]?.s ?? Infinity
    for (const s of this.#flying) if (s < min) min = s
    this.#waiters = this.#waiters.filter(([target, r]) => (target < min ? (r(), false) : true))
  }

  async #deliver(ids: Ids, events: ServerEvent[]): Promise<void> {
    const batch = uuidv7()
    const n = events.length
    const half = async (): Promise<void> => {
      const mid = Math.ceil(n / 2)
      await this.#deliver(ids, events.slice(0, mid))
      await this.#deliver(ids, events.slice(mid))
    }
    for (let attempt = 0; ; attempt++) {
      if (this.#off) return
      const b: ServerBatch = { v: PROTOCOL_VERSION, lane: 'server', batch, sent_at: Date.now(), sdk: SDK, ...ids, events }
      const json = JSON.stringify(b)
      let body: string | ArrayBuffer = json
      if (this.#gzip) {
        try {
          body = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
        } catch {
          // send it plain
        }
      }
      const gz = typeof body !== 'string'
      const size = gz ? (body as ArrayBuffer).byteLength : new Blob([json]).size
      if (size > LIMITS.maxBody) return n > 1 ? half() : this.#error('dropped', `one event is over ${LIMITS.maxBody} bytes`, 1)
      this.#log(`sending ${plural(n)}, ${size} bytes${gz ? ' gzipped' : ''}`, b)
      const headers: Record<string, string> = { Authorization: `Bearer ${this.#key}`, 'Content-Type': 'application/json' }
      if (gz) headers['Content-Encoding'] = 'gzip'
      const ac = new AbortController()
      const timer = setTimeout(() => ac.abort(), this.#timeout)
      // never follow a redirect: the next hop would get the Authorization header from runtimes and fetch polyfills
      // that don't drop it across origins (Node 18's early undici, old node-fetch); a 3xx is rejected below
      const init = { method: 'POST' as const, headers, body, signal: ac.signal, redirect: 'manual' as const }
      let s = 0
      let retryAfter: number | undefined
      let why: string
      let err: unknown
      try {
        const f = this.#fetch // called bare: Workers' fetch throws "Illegal invocation" when called as a method
        const res = await (f ? f(this.#url, init) : fetch(this.#url, init))
        s = res.status
        const ra = parseFloat(res.headers.get('retry-after') as string)
        if (ra >= 0) retryAfter = ra * 1000
        why = `IonBlink answered ${s} ${await res.text().catch(() => '')}`.slice(0, 200).trim()
      } catch (e) {
        err = e
        why = ac.signal.aborted ? `timed out after ${this.#timeout} ms` : `network error (${String(e)})`
      }
      clearTimeout(timer)
      if (s >= 200 && s < 300) return this.#log(`${s} for batch ${batch}`)
      if (s === 401 || s === 403) return this.#reject(s, n)
      if (s === 413 && n > 1) return half()
      if (s === 400 || s === 413) return this.#error('dropped', why, n, s)
      if (s && s !== 429 && s < 500) return this.#error('rejected', `${why} (is options.host right?)`, n, s)
      if (attempt >= this.#retries) return this.#error('gave_up', `gave up on ${plural(n)}: ${why}`, n, s, err)
      const wait = backoff(attempt, retryAfter)
      this.#log(`${why}; retrying in ${wait} ms`)
      await new Promise((r) => setTimeout(r, wait))
    }
  }

  #reject(status: number, n: number): void {
    if (this.#badKey) return
    this.#badKey = this.#off = true
    n += this.#queue.length
    this.#queue = []
    console.error(`${TAG} IonBlink rejected the secret key (revoked, or for another site). Create a new one in ${WHERE}.`)
    this.#error('bad_key', `IonBlink answered ${status}: the client stopped`, n, status)
    this.#check()
  }

  #skip(m: string): boolean {
    const why = this.#closed ? 'shutdown() was called' : this.#badKey ? 'the secret key was rejected' : this.#off && 'disabled is on'
    if (why) this.#log(`${m}() does nothing: ${why}`)
    return !!why
  }

  #invalid(message: string): undefined {
    this.#error('invalid', message + '. The call was dropped.')
    return undefined
  }

  #error(code: IonBlinkErrorCode, message: string, count = 0, status?: number, cause?: unknown): void {
    this.#log(`${code}: ${message}`)
    try {
      this.#onError?.(new IonBlinkError(code, message, count, status, cause))
    } catch {
      // an onError that throws must not break delivery
    }
  }

  #log(...args: unknown[]): void {
    if (this.#debug) console.log(TAG, ...args)
  }
}
