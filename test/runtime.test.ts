import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { IonBlink } from '../src/index'
import { captureConsole, client, KEY } from './helpers'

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
