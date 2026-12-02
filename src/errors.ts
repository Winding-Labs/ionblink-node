/**
 * - `bad_key`: the API refused the secret key (401 or 403). The client stops sending for its lifetime.
 * - `rejected`: the API refused a request for another reason, such as a 404 from a wrong `host`.
 * - `dropped`: events were dropped: the API answered 400, an event was too big to send, or the queue passed 10,000.
 * - `gave_up`: retries ran out (network errors, timeouts, 429 or 5xx answers).
 * - `invalid`: a call was dropped because its input was invalid (event name, props, who, or id).
 */
export type IonBlinkErrorCode = 'bad_key' | 'rejected' | 'dropped' | 'gave_up' | 'invalid'

/** What `onError` receives. The SDK never throws these: it hands them to `onError` and carries on. */
export class IonBlinkError extends Error {
  override name = 'IonBlinkError'
  /** What went wrong. */
  declare readonly code: IonBlinkErrorCode
  /** How many events were lost (0 when none were). */
  declare readonly count: number
  /** The HTTP status, when the API answered. */
  declare readonly status?: number

  constructor(code: IonBlinkErrorCode, message: string, count = 0, status?: number, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause })
    Object.assign(this, status ? { code, count, status } : { code, count })
  }
}
