declare const __IB_VERSION__: string | undefined

/** The package version, injected by the build (esbuild `define`). Runs from source (tests) say `0.0.0-dev`. */
export const VERSION: string = typeof __IB_VERSION__ === 'string' ? __IB_VERSION__ : '0.0.0-dev'
