import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { IonBlink } from '../src/index'
import { captureConsole, client, fakeFetch, KEY, until } from './helpers'

const SRC = join(import.meta.dir, '..', 'src')

/** Source with comments and string literals blanked, so only code is left. */
function code(f: string): string {
  const s = readFileSync(join(SRC, f), 'utf8')
  let out = ''
  for (let i = 0; i < s.length; ) {
    const c = s[i]!
    if (c === '/' && s[i + 1] === '/') {
      while (i < s.length && s[i] !== '\n') i++
    } else if (c === '/' && s[i + 1] === '*') {
      i = s.indexOf('*/', i + 2) + 2
    } else if (c === "'" || c === '"' || c === '`') {
      for (i++; i < s.length && s[i] !== c; i++) if (s[i] === '\\') i++
      i++
      out += "''"
    } else {
      out += c
      i++
    }
  }
  return out
}

describe('runtime rule: fetch only', () => {
  const files = readdirSync(SRC).filter((f) => f.endsWith('.ts'))

  test.each(files)('%s uses no Node built-ins', (f) => {
    const raw = readFileSync(join(SRC, f), 'utf8')
    expect(raw).not.toMatch(/from ['"]node:|require\(|import\(['"]/)
    const c = code(f)
    for (const re of [/\bBuffer\b/, /\bsetImmediate\b/, /\b__dirname\b/, /\b__filename\b/, /\bglobal\./]) expect(c).not.toMatch(re)
    // `process` only behind a typeof guard (there is none today)
    for (const m of c.matchAll(/\bprocess\b/g)) expect(c.slice(Math.max(0, m.index! - 7), m.index)).toBe('typeof ')
  })
})

describe('serverless and edge patterns', () => {
  test('AWS Lambda / Vercel function: await ib.flush() before returning', async () => {
    const { ib, sent } = client({ flushInterval: 1000 })
    const handler = async () => {
      ib.event('Report Exported', { format: 'csv' }, { userId: 'u_1' })
      await ib.flush()
      return { statusCode: 200 }
    }
    await handler()
    expect(sent.length).toBe(1) // sent before the function could freeze
  })

  test('Cloudflare Workers: a client per request and ctx.waitUntil(ib.flush())', async () => {
    const { fetch, sent } = fakeFetch()
    const worker = {
      async fetch(_req: Request, env: { IONBLINK_SECRET_KEY: string }, ctx: { waitUntil(p: Promise<unknown>): void }) {
        const ib = new IonBlink(env.IONBLINK_SECRET_KEY, { fetch, flushInterval: 0 })
        ib.event('Checkout Started', {}, { userId: 'u_1' })
        ctx.waitUntil(ib.flush())
        return new Response('ok')
      },
    }
    const pending: Promise<unknown>[] = []
    const res = await worker.fetch(new Request('https://example.com/'), { IONBLINK_SECRET_KEY: KEY }, { waitUntil: (p) => pending.push(p) })
    expect(await res.text()).toBe('ok')
    await Promise.all(pending)
    expect(sent.length).toBe(1)
  })

  test("Next.js App Router: after(() => ib.flush()) runs once the response is sent", async () => {
    const { ib, sent } = client({ flushInterval: 1000 })
    const afterQueue: (() => unknown)[] = []
    const after = (fn: () => unknown) => void afterQueue.push(fn) // stands in for `after` from 'next/server'
    async function POST() {
      ib.event('Order Completed', { revenue: 49 }, { userId: 'u_1' })
      after(() => ib.flush())
      return Response.json({ ok: true })
    }
    await POST()
    expect(sent.length).toBe(0)
    await Promise.all(afterQueue.map((fn) => fn())) // Next.js runs these after responding
    expect(sent.length).toBe(1)
  })

  test('one-off scripts: flushAt: 1 sends each event at once', async () => {
    const { ib, sent } = client({ flushAt: 1 })
    ib.event('Backfill Done', { rows: 10 }, { userId: 'u_1' })
    await until(() => sent.length === 1)
  })

  const run = async (body: string) => {
    const index = JSON.stringify(join(SRC, 'index.ts'))
    const script = `
      import { IonBlink } from ${index}
      const fetch = async () => { console.log('sent'); return new Response('{"ok":true}', { status: 202 }) }
      const ib = new IonBlink('ib_sk_' + 'a'.repeat(40), { fetch, flushInterval: 60000 })
      ib.event('A', {}, { userId: 'u_1' })
      ${body}
    `
    const t = Date.now()
    const p = Bun.spawn(['bun', '-e', script], { stdout: 'pipe', stderr: 'pipe' })
    const out = await new Response(p.stdout).text()
    await p.exited
    return { out: out.trim(), ms: Date.now() - t, code: p.exitCode }
  }

  test('long-running servers: await ib.shutdown() on exit sends what is queued', async () => {
    const r = await run('await ib.shutdown()')
    expect(r.code).toBe(0)
    expect(r.out).toBe('sent')
  })

  test('the flush timer never keeps a process alive', async () => {
    const r = await run("console.log('end')")
    expect(r.code).toBe(0)
    expect(r.out).toBe('end') // exited at once, without waiting 60 s for the timer
    expect(r.ms).toBeLessThan(5000)
  })
})

describe('the secret key never reaches the console', () => {
  test('debug logs, a 401, give-ups, invalid calls and constructor errors', async () => {
    const out = await captureConsole(async () => {
      const a = client({ debug: true, gzip: true, script: [{ status: 503, headers: { 'Retry-After': '0' } }, 202] })
      a.ib.event('A', { x: 1 }, { userId: 'u_1' })
      a.ib.event('$bad', {}, { userId: 'u_1' })
      a.ib.event('B', {}, {})
      a.ib.identify('u_1', { plan: 'pro' })
      await a.ib.flush()
      await a.ib.shutdown()
      a.ib.event('C', {}, { userId: 'u_1' })

      const b = client({ debug: true, script: [401] })
      b.ib.event('A', {}, { userId: 'u_1' })
      await b.ib.flush()
      b.ib.event('B', {}, { userId: 'u_1' })

      const c = client({ debug: true, script: ['throw'], maxRetries: 0 })
      c.ib.event('A', {}, { userId: 'u_1' })
      await c.ib.flush()

      for (const k of [KEY.slice(0, -1), KEY + 'b', `"${KEY}"`]) {
        try {
          new IonBlink(k, { debug: true })
        } catch (e) {
          console.error(e)
        }
      }
    })
    expect(out.length).toBeGreaterThan(10)
    const all = out.join('\n')
    expect(all).not.toContain('a'.repeat(39)) // no part of the key, in any form
    expect(all).toContain('sending')
    expect(all).toContain('202 for batch')
  })
})
