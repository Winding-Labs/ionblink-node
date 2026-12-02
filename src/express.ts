// Express middleware: `app.use(ionblink(ib))`. Typed with small local interfaces, so there is no `express` dependency.

import type { IonBlink } from './client.js'

declare global {
  namespace Express {
    interface Request {
      /** The IonBlink client, set by `ionblink()` from `ionblink-node/express`. */
      ionblink?: IonBlink
    }
  }
}

export interface IonBlinkExpressOptions {
  /** Flush when each response finishes: for Express on serverless platforms. Default `false`. */
  flushOnFinish?: boolean
}

/** The part of Express's (and Node's) response this middleware uses. */
export interface ResponseLike {
  on(event: 'finish', listener: () => void): unknown
}

/**
 * Sets `req.ionblink`. With `flushOnFinish`, starts a flush as each response finishes (serverless Express, where the
 * process may stop between requests). Long-running servers don't need it: the client's timer sends.
 */
export function ionblink(
  ib: IonBlink,
  options: IonBlinkExpressOptions = {},
): (req: object, res: ResponseLike, next: () => void) => void {
  return (req, res, next) => {
    ;(req as { ionblink?: IonBlink }).ionblink = ib
    if (options.flushOnFinish) res.on('finish', () => void ib.flush())
    next()
  }
}
