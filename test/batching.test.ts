import { describe, expect, test } from 'bun:test'
import { IonBlink } from '../src/index'
import { client, fakeFetch, sleep } from './helpers'

const ANON = '0192f0c1-7d2a-4b7c-9f3e-1a2b3c4d5e6f'
const SESSION = '0192f0c1-7d2a-7b7c-8f3e-1a2b3c4d5e6f'

describe('shutdown', () => {
  test('flushes, then later calls do nothing (with a debug note)', async () => {
    const logs: string[] = []
    const saved = console.log
    console.log = (...a: unknown[]) => logs.push(a.join(' '))
    try {
      const { ib, sent } = client({ debug: true })
      ib.event('A', {}, { userId: 'u_1' })
      ib.identify('u_1', { plan: 'pro' })
      await ib.shutdown()
      expect(sent.length).toBe(1)
      expect(sent[0]!.body.events.map((e) => e.e)).toEqual(['A', '$set'])
      ib.event('B', {}, { userId: 'u_1' })
      ib.set({ id: 'u_1' })
      await ib.flush()
      await ib.shutdown()
      expect(sent.length).toBe(1)
      expect(logs.some((l) => l.includes('event() does nothing: shutdown() was called'))).toBe(true)
      expect(logs.some((l) => l.includes('shutdown() does nothing'))).toBe(true)
    } finally {
      console.log = saved
    }
  })

  test('stops the timer', async () => {
    const { ib, sent } = client({ flushInterval: 20 })
    await ib.shutdown()
    ib.event('A', {}, { userId: 'u_1' })
    await sleep(50)
    expect(sent.length).toBe(0)
  })
})

describe('disabled', () => {
  test('every call is a no-op and the key may be empty', async () => {
    const { fetch, sent } = fakeFetch()
    const ib = new IonBlink('', { disabled: true, fetch })
    ib.event('A', { x: 1 }, { userId: 'u_1' })
    ib.identify('u_1', { plan: 'pro' })
    ib.set({ id: 'u_1' })
    await ib.flush()
    await ib.shutdown()
    expect(sent.length).toBe(0)
  })
})
