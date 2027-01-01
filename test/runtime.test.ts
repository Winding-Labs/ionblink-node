import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { IonBlink } from '../src/index'
import { captureConsole, client, KEY } from './helpers'

const SRC = join(import.meta.dir, '..', 'src')

describe('serverless and edge patterns', () => {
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
