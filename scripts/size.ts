// Size budget: what `import { IonBlink } from 'ionblink-node'` adds to a minified bundle, gzipped, must stay ≤ 4.5 KB (4.0 KB today: the headroom is for fixes, not features).
// Run after `bun run build`. Exits 1 when the budget breaks.
import { build } from 'esbuild'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const BUDGET = 4.5 * 1024
const root = join(import.meta.dir, '..')
if (!existsSync(join(root, 'dist/esm/index.js'))) throw new Error('run `bun run build` first')

const out = await build({
  stdin: {
    contents: "import { IonBlink } from './dist/esm/index.js'\nexport default IonBlink\n",
    resolveDir: root,
    loader: 'js',
  },
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'neutral',
  write: false,
})
const code = out.outputFiles[0]!.contents
const gz = gzipSync(code, { level: 9 }).length
const ok = gz <= BUDGET
console.log(`${ok ? 'ok  ' : 'FAIL'} import { IonBlink }: ${code.length} bytes minified, ${gz} bytes gzipped (budget ${BUDGET})`)
if (!ok) process.exit(1)
