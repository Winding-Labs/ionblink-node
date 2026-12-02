# Contributing

Thanks for helping. Bug reports, fixes and small improvements are welcome. For a bigger change, open an issue first so
we can agree on the shape before you write it.

## Setup

You need [bun](https://bun.sh) 1.3.14.

```sh
git clone https://github.com/Winding-Labs/ionblink-node.git
cd ionblink-node
bun install
bun run check
```

## Commands

| Command | What it does |
|---|---|
| `bun run typecheck` | `tsc --noEmit` over source, tests and scripts. |
| `bun test` | All tests. No network; about 2 seconds. |
| `bun run build` | Builds `dist/esm` and `dist/cjs` (JavaScript and types), then loads both to check them. |
| `bun run size` | Fails if `import { IonBlink }` passes 4.5 KB gzipped. |
| `bun run check` | All four, in that order. CI runs the same. |

## Tests are required

Every fix comes with a test that fails without it. Every feature comes with tests for its edges. Tests use the scripted
fake fetch in `test/helpers.ts`, never the network, and keep timers short.

## Pull requests

- One change per pull request, with a short description of what and why.
- `bun run check` passes.
- Behaviour users can see gets a line in `CHANGELOG.md` under the unreleased version.
- Follow the rules in [AGENTS.md](AGENTS.md#rules): fetch only, zero runtime dependencies, nothing throws after the
  constructor, never log the key, stay within the size budget.
- Prose in docs and messages: short sentences, plain words, no marketing, no emojis.

CI runs one check job on each pull request. For first-time contributors it starts after a maintainer approves the run.

## Releases

Maintainers release from `main`:

1. Move the unreleased `CHANGELOG.md` entries under the new version and date, and bump `version` in `package.json`.
2. Merge that to `main`.
3. Push a tag `v<version>` (for example `v0.2.0`) on that commit.

The release workflow checks that the tag matches `package.json` and is on `main`, runs the checks and packs the package
(job `build`); then job `publish`, the only one with the npm OIDC token, publishes that tarball with trusted publishing
(OIDC, no token) and provenance.

The npm account owner publishes the first version by hand, because npm trusted publishing needs the package to exist.
After that, the package's trusted publisher is this repository, `release.yml` and the `npm` environment.
