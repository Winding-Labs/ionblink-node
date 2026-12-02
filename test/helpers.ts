// Test helpers: a fake fetch that records requests and answers by script. No network.
import { IonBlink, type FetchLike, type IonBlinkError, type IonBlinkOptions, type ServerBatch } from '../src/index'

/** An obviously fake secret key: ib_sk_ and 40 repeated letters. */
export const KEY = 'ib_sk_' + 'a'.repeat(40)

export interface Sent {
  url: string
  headers: Record<string, string>
  /** Bytes as sent (gzipped when Content-Encoding is gzip). */
  bytes: number
  body: ServerBatch
}

/** A status, a full answer, a thrown network error, a request that never answers (until aborted), or a function. */
export type Answer =
  | number
  | { status: number; headers?: Record<string, string>; body?: string }
  | 'throw'
  | 'hang'
  | ((req: Sent, i: number) => Answer | Promise<Answer>)

export async function gunzip(b: ArrayBuffer): Promise<string> {
  return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Polls until `cond()` is true; fails the test after `ms`. */
export async function until(cond: () => boolean, ms = 1000): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error('until: timed out')
    await sleep(2)
  }
}

/** Answers with the script in order; the last answer repeats; an empty script answers 202 `{ ok: true }`. */
export function fakeFetch(...script: Answer[]): { fetch: FetchLike; sent: Sent[] } {
  const sent: Sent[] = []
  let i = 0
  const fetch: FetchLike = async (url, init) => {
    const gz = init.headers['Content-Encoding'] === 'gzip'
    const raw = init.body
    const text = gz ? await gunzip(raw as ArrayBuffer) : (raw as string)
    const bytes = typeof raw === 'string' ? new TextEncoder().encode(raw).byteLength : raw.byteLength
    const req: Sent = { url, headers: { ...init.headers }, bytes, body: JSON.parse(text) as ServerBatch }
    sent.push(req)
    const n = i++
    let a: Answer = script.length ? script[Math.min(n, script.length - 1)]! : 202
    while (typeof a === 'function') a = await a(req, n)
    if (a === 'throw') throw new TypeError('fetch failed')
    if (a === 'hang') {
      return new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => reject(new DOMException('This operation was aborted', 'AbortError')))
      })
    }
    const r = typeof a === 'number' ? { status: a } : a
    const body = r.body ?? (r.status === 202 ? '{"ok":true}' : '')
    return new Response(body, { status: r.status, headers: r.headers })
  }
  return { fetch, sent }
}

/** A client wired to a fake fetch. The timer is off and gzip is off unless the options say otherwise. */
export function client(opts: IonBlinkOptions & { script?: Answer[] } = {}) {
  const errors: IonBlinkError[] = []
  const { script = [], ...rest } = opts
  const f = fakeFetch(...script)
  const ib = new IonBlink(KEY, { fetch: f.fetch, flushInterval: 0, gzip: false, onError: (e) => errors.push(e), ...rest })
  const events = () => f.sent.flatMap((s) => s.body.events)
  return { ib, sent: f.sent, errors, events }
}

/** Collects everything written to the console while `fn` runs. */
export async function captureConsole(fn: () => unknown): Promise<string[]> {
  const out: string[] = []
  const names = ['log', 'error', 'warn', 'info', 'debug'] as const
  const saved = names.map((n) => console[n])
  for (const n of names) {
    console[n] = (...args: unknown[]) => {
      out.push(args.map((a) => (typeof a === 'string' ? a : a instanceof Error ? `${a.message} ${a.stack}` : JSON.stringify(a))).join(' '))
    }
  }
  try {
    await fn()
  } finally {
    names.forEach((n, i) => (console[n] = saved[i]!))
  }
  return out
}
