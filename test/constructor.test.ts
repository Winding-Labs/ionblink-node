import { afterEach, describe, expect, test } from 'bun:test'
import { IonBlink } from '../src/index'
import { KEY } from './helpers'

const g = globalThis as Record<string, unknown>

const message = (fn: () => unknown): string => {
  try {
    fn()
  } catch (e) {
    expect(e).toBeInstanceOf(TypeError)
    return (e as Error).message
  }
  throw new Error('expected a TypeError')
}

describe('constructor errors', () => {
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  afterEach(() => {
    delete g.window
    delete g.document
    if (nav) Object.defineProperty(globalThis, 'navigator', nav)
    else delete g.navigator
  })

  test('a missing key says where to get one, and how to skip it in tests', () => {
    for (const k of [undefined, '', '   ']) {
      const m = message(() => new IonBlink(k as string))
      expect(m).toContain('secret key is missing')
      expect(m).toContain('IONBLINK_SECRET_KEY')
      expect(m).toContain('Settings → Sites → Server keys')
      expect(m).toContain('disabled: true')
    }
  })

  test('a site key (ib_pk_) explains the difference', () => {
    const m = message(() => new IonBlink('ib_pk_' + 'b'.repeat(40)))
    expect(m).toBe(
      "IonBlink: that's a site key for browsers and apps; server events need a secret key (ib_sk_…) from Settings → Sites → Server keys in the IonBlink app.",
    )
  })

  test('a malformed key says what it should look like and never echoes the key', () => {
    const cases: [string, string][] = [
      ['ib_sk_' + 'c'.repeat(39), 'has 45 characters'],
      ['ib_sk_' + 'c'.repeat(39) + '-', 'has other characters'],
      ['sk_' + 'c'.repeat(43), "doesn't start with ib_sk_"],
      ['"ib_sk_' + 'c'.repeat(40) + '"', "doesn't start with ib_sk_"],
    ]
    for (const [k, why] of cases) {
      const m = message(() => new IonBlink(k))
      expect(m).toContain('ib_sk_ and 40 letters and digits (46 characters)')
      expect(m).toContain(why)
      expect(m).not.toContain('c'.repeat(10))
    }
  })

  test('surrounding whitespace (a trailing newline from an env file) is fine', () => {
    expect(() => new IonBlink(`  ${KEY}\n`)).not.toThrow()
  })

  test('throws in a browser (window and document defined)', () => {
    g.window = {}
    g.document = {}
    const m = message(() => new IonBlink(KEY))
    expect(m).toContain('Never ship a secret key to the browser; use ionblink-js there')
    expect(m).not.toContain(KEY)
  })

  test('throws in a React Native or Expo app (window, no document): an app bundle is public', () => {
    g.window = globalThis
    Object.defineProperty(globalThis, 'navigator', { value: { product: 'ReactNative' }, configurable: true, writable: true })
    const m = message(() => new IonBlink(KEY))
    expect(m).toContain('An app bundle is public')
    expect(m).toContain('ionblink-react-native')
    expect(m).not.toContain(KEY)
  })

  test('window alone (Deno 1.x) is not a browser', () => {
    g.window = {}
    expect(() => new IonBlink(KEY)).not.toThrow()
  })

  test('invalid options throw with the default in the message', () => {
    expect(message(() => new IonBlink(KEY, { flushAt: 0 }))).toContain('options.flushAt must be a number of at least 1 (default 20)')
    expect(message(() => new IonBlink(KEY, { flushInterval: -1 }))).toContain('options.flushInterval')
    expect(message(() => new IonBlink(KEY, { maxRetries: NaN }))).toContain('options.maxRetries')
    expect(message(() => new IonBlink(KEY, { timeout: Infinity }))).toContain('options.timeout')
    expect(message(() => new IonBlink(KEY, { host: 'api.ionblink.com' }))).toContain('options.host must be an https URL')
    expect(message(() => new IonBlink(KEY, { host: '/ib' }))).toContain('options.host')
    expect(message(() => new IonBlink(KEY, { host: 'ftp://api.ionblink.com' }))).toContain('options.host must be an https URL')
  })

  test('host: https only, since every request carries the key; plain http only for loopback', () => {
    for (const h of ['http://api.ionblink.com', 'http://example.com/ib', 'http://10.0.0.5:8787', 'http://localhost.example.com']) {
      expect(message(() => new IonBlink(KEY, { host: h }))).toContain('options.host must use https')
    }
    for (const h of ['https://api.ionblink.com', 'https://example.com/ib/', 'http://localhost:8787', 'http://127.0.0.1:8787', 'http://[::1]:8787', 'http://api.localhost']) {
      expect(() => new IonBlink(KEY, { host: h })).not.toThrow()
    }
  })

  test('disabled: true allows an empty key, but a wrong key is still caught', () => {
    expect(() => new IonBlink('', { disabled: true })).not.toThrow()
    expect(() => new IonBlink(undefined as unknown as string, { disabled: true })).not.toThrow()
    expect(message(() => new IonBlink('ib_pk_' + 'b'.repeat(40), { disabled: true }))).toContain('site key')
  })
})
