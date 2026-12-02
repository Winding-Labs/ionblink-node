// ionblink-node: IonBlink's server SDK. Fetch only, no Node built-ins, so it runs unchanged on Node 18+, Bun, Deno,
// Cloudflare Workers and Vercel Edge.

export { IonBlink } from './client.js'
export type { FetchLike, FetchResponse, IdentifyInput, IonBlinkOptions, Props, Traits, Who } from './client.js'
export { IonBlinkError } from './errors.js'
export type { IonBlinkErrorCode } from './errors.js'
export { whoFrom } from './who.js'
export type { HeaderSource, HeadersLike } from './who.js'
export { LIMITS, PROTOCOL_VERSION } from './protocol.js'
export type { Json, ServerAnswer, ServerBatch, ServerEvent } from './protocol.js'
export { VERSION } from './version.js'
