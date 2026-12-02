/**
 * UUIDv7 (RFC 9562): 48 bits of Unix ms, then random bits. Used for batch ids, which only need to be unique.
 *
 * Randomness comes from the global `crypto.getRandomValues` (Node 19+, Bun, Deno, Workers, edge runtimes). Node 18
 * has no global `crypto` unless started with `--experimental-global-webcrypto`, and every runtime with
 * `crypto.randomUUID` also has `getRandomValues`, so the fallback is `Math.random`: fine for an idempotency key,
 * since the time prefix already separates batches.
 */
export function uuidv7(ms: number = Date.now()): string {
  const r = new Uint8Array(10)
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto
  if (c?.getRandomValues) c.getRandomValues(r)
  else for (let i = 0; i < 10; i++) r[i] = (Math.random() * 256) | 0
  r[0] = (r[0]! & 0x0f) | 0x70 // version 7
  r[2] = (r[2]! & 0x3f) | 0x80 // variant 10
  let h = ms.toString(16).padStart(12, '0')
  for (const b of r) h += (b < 16 ? '0' : '') + b.toString(16)
  return h.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')
}
