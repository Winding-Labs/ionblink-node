// Builds dist/:
//   dist/esm/*.js + *.d.ts   ES modules ("type": "module")
//   dist/cjs/*.js + *.d.ts   CommonJS ("type": "commonjs"), so require() users get CommonJS types too
// One bundle per entry (index, hono, express). The package version is compiled in (no package.json read at runtime).
import { build, type BuildOptions } from 'esbuild'
import { copyFileSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const dist = join(root, 'dist')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }

rmSync(dist, { recursive: true, force: true })

const common: BuildOptions = {
  entryPoints: ['index', 'hono', 'express'].map((e) => join(root, 'src', `${e}.ts`)),
  bundle: true,
  platform: 'neutral',
  target: 'es2022',
  legalComments: 'none',
  charset: 'utf8',
  define: { __IB_VERSION__: JSON.stringify(pkg.version) },
  logLevel: 'warning',
}
await build({ ...common, format: 'esm', outdir: join(dist, 'esm') })
await build({ ...common, format: 'cjs', outdir: join(dist, 'cjs') })
writeFileSync(join(dist, 'esm', 'package.json'), '{ "type": "module" }\n')
writeFileSync(join(dist, 'cjs', 'package.json'), '{ "type": "commonjs" }\n')

const tsc = Bun.spawnSync(['bun', 'x', 'tsc', '-p', 'tsconfig.build.json', '--emitDeclarationOnly'], { cwd: root, stdout: 'inherit', stderr: 'inherit' })
if (tsc.exitCode !== 0) {
  console.error('build: declarations failed')
  process.exit(1)
}
const types = join(dist, 'types')
for (const f of readdirSync(types)) {
  for (const out of ['esm', 'cjs']) copyFileSync(join(types, f), join(dist, out, f))
}
rmSync(types, { recursive: true })

// smoke check: both formats load, export what they should, and carry the version
for (const entry of ['index', 'hono', 'express']) {
  const esm = await import(join(dist, 'esm', `${entry}.js`))
  const cjs = require(join(dist, 'cjs', `${entry}.js`))
  const want = entry === 'index' ? 'IonBlink' : 'ionblink'
  if (typeof esm[want] !== 'function' || typeof cjs[want] !== 'function') throw new Error(`build: dist ${entry} is missing ${want}`)
}
const { VERSION } = await import(join(dist, 'esm', 'index.js'))
if (VERSION !== pkg.version) throw new Error(`build: VERSION is ${VERSION}, package.json says ${pkg.version}`)

console.log(`built ionblink-node ${pkg.version}: dist/esm, dist/cjs (js + d.ts)`)
