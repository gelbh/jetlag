# Contributing

[![CI](https://img.shields.io/github/actions/workflow/status/gelbh/jetlag/ci.yml?branch=main&label=CI)](https://github.com/gelbh/jetlag/actions/workflows/ci.yml)
[![Node](https://img.shields.io/badge/node-%3E%3D24-brightgreen)](https://github.com/gelbh/jetlag/blob/main/package.json)
[![npm](https://img.shields.io/badge/npm-11.16.0-CB3837)](https://github.com/gelbh/jetlag/blob/main/package.json)
[![Release](https://img.shields.io/github/v/release/gelbh/jetlag?display_name=tag&sort=semver)](https://github.com/gelbh/jetlag/releases)

## Prerequisites

- Node.js `>=24` (see `package.json` `engines`)
- npm (repo pins `packageManager`)
- On Apple Silicon, Node must be native arm64 (`node -p "process.arch"` → `arm64`). A Rosetta/x64 Node installs the wrong Biome/native optional deps and breaks `npm run lint`.
- Git worktrees: run `npm ci` **inside each worktree**. Never copy or symlink `node_modules` between the main tree and a worktree.
- Prefer `npm run lint` / `npx biome` over a global `biome` so the Biome version pinned in `package.json` is used.
- Rust via `rust-toolchain.toml` (pin `1.98.1` + `wasm32-unknown-unknown`). Geometry WASM: `npm run wasm:build` after crate changes (pkg is gitignored).
- [Doppler CLI](https://docs.doppler.com/docs/install-cli) for secrets
- Optional: [`just`](https://github.com/casey/just) (`brew install just`) for maintainer recipes

CI and husky call `npm run <script>` contracts in `package.json`. Day-to-day recipes live in the root `justfile` (`just --list`).

JS/TS/CSS lint and format use Biome (`npm run lint` / `npm run format`). Stylelint is retired. BEM-style class names (`__` / `--`) are convention-only; Biome has no `selector-class-pattern` equivalent. CSS lint uses Biome recommended with intentional offs in `biome.json` for `noDescendingSpecificity`, `noImportantStyles`, and `noDuplicateProperties` (map chrome `!important` and progressive unit fallbacks). Pre-commit runs Biome on staged files (autofix); pre-push and CI run `biome ci --error-on-warnings` on the full tree.

## Setup

```bash
# confirm arch first on Apple Silicon
node -p "process.arch"   # expect: arm64

npm ci
just env-pull
# or: doppler secrets download --no-file --format env > .env.local
```

## Where do env vars go?

| Kind                                                                                                                                                                                                                                                                                                              | Source of truth                        | Examples                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Functions non-secret params (`defineString`)                                                                                                                                                                                                                                                                      | `functions/.env.jet-lag-map-companion` | Stripe price IDs, `SESSION_OPS_MCP_URL`, `CF_*`, `CURSOR_CLOUD_AGENT_MODEL_ID`                                                                                                                                                                                                                                                                                                                                                       |
| Functions secrets (`defineSecret`)                                                                                                                                                                                                                                                                                | Google Secret Manager                  | `STRIPE_SECRET_KEY`, `CURSOR_API_KEY`, `CASTLE_SIEGE_SEAL_WRAP_KEY` (base64 of 32 AES wrap-key bytes; Castle Siege oracle). Prod values stay in GSM.                                                                                                                                                                                                                                                                                 |
| Local Functions secrets                                                                                                                                                                                                                                                                                           | `functions/.secret.local`              | Gitignored. `just secrets-local stub` fills missing keys with `local-stub` and leaves existing values. Committed list: `functions/.secret.local.example` (`just secrets-local example`). Opt-in real values: `just secrets-local pull` (or `--yes`) from prod GSM `jet-lag-map-companion` (ADC/IAM required; never run by `dev-local`). `just dev-local` runs stub ensure only and continues if it fails. Map play works with stubs. |
| App / Worker / CI                                                                                                                                                                                                                                                                                                 | Doppler                                | `VITE_*`, Worker bindings, `GCP_*`, Cloudflare deploy                                                                                                                                                                                                                                                                                                                                                                                |
| Admin auth                                                                                                                                                                                                                                                                                                        | Firebase custom claim `admin: true`    | Grant via `doppler run -- node functions/scripts/set-admin-claim.mjs` with `ADMIN_CLAIM_EMAILS` / `ADMIN_CLAIM_UIDS` (never commit personal emails). Rules/Functions/client gate on the claim. Notification mail still uses Functions param `ADMIN_EMAIL` (Doppler/GSM), not git.                                                                                                                                                    |
|                                                                                                                                                                                                                                                                                                                   |                                        |                                                                                                                                                                                                                                                                                                                                                                                                                                      |     |     |     | parent of 6d7eb5bb0 (chore(dx): harden functions .secret.local sync and GSM pull) |
| Kind                                                                                                                                                                                                                                                                                                              | Source of truth                        | Examples                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------                                                                                                                                                                                                                                                                      | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------                                                                                                                                                |
| Functions non-secret params (`defineString`)                                                                                                                                                                                                                                                                      | `functions/.env.jet-lag-map-companion` | Stripe price IDs, `SESSION_OPS_MCP_URL`, `CF_*`                                                                                                                                                                                                                                                                                                                                                                                      |
| Functions secrets (`defineSecret`)                                                                                                                                                                                                                                                                                | Google Secret Manager                  | `STRIPE_SECRET_KEY`, `CURSOR_API_KEY`, `CASTLE_SIEGE_SEAL_WRAP_KEY` (base64 of 32 AES wrap-key bytes; Castle Siege oracle). Prod values stay in GSM.                                                                                                                                                                                                                                                                                 |
| Local Functions secrets                                                                                                                                                                                                                                                                                           | `functions/.secret.local`              | Gitignored. `just secrets-local stub` fills missing keys with `local-stub` and leaves existing values. Committed list: `functions/.secret.local.example` (`just secrets-local example`). `just dev-local` runs that stub ensure and continues if it fails. Map play works with stubs.                                                                                                                                                |
| App / Worker / CI                                                                                                                                                                                                                                                                                                 | Doppler                                | `VITE_*`, Worker bindings, `GCP_*`, Cloudflare deploy                                                                                                                                                                                                                                                                                                                                                                                |
| Admin auth                                                                                                                                                                                                                                                                                                        | Firebase custom claim `admin: true`    | Grant via `doppler run -- node functions/scripts/set-admin-claim.mjs` with `ADMIN_CLAIM_EMAILS` / `ADMIN_CLAIM_UIDS` (never commit personal emails). Rules/Functions/client gate on the claim. Notification mail still uses Functions param `ADMIN_EMAIL` (Doppler/GSM), not git.                                                                                                                                                    |
| Castle Siege seal ciphertext: Functions decrypt with GSM `CASTLE_SIEGE_SEAL_WRAP_KEY`. Clients that seal need the same 32-byte key as base64 in Doppler / local env as `VITE_CASTLE_SIEGE_SEAL_WRAP_KEY_B64` (passed into SealVault; never commit real values). Unit tests inject wrap bytes via SealVault props. |

New Functions param: update the project dotenv (and a code `default` only when the prod value is stable and safe to commit). Do not mirror Functions-only params into Doppler unless another runtime needs them. Non-interactive deploy still requires the key in `functions/.env.jet-lag-map-companion` even when `defineString` has a code `default` (firebase-tools quirk). `npm run lint:functions-dotenv` must pass when Functions params change. A new `defineString` form that is neither a string literal nor `defineString(K.<PROP>)` via `OVERPASS_L2_ENV_KEYS` must extend `scripts/ci/check-functions-dotenv-params.mjs` in the same tip (otherwise the census fails closed on unresolved call sites).

## React memoization

This app uses React Compiler in full compile mode (exclude violators with `"use no memo"`).

- Prefer the Compiler over new `useMemo` / `useCallback` / `React.memo`.
- Keep or add hand memo only for effect-dependency precision, or for domain identity contracts (see hider elimination-mask thrash work).
- Do not mass-delete existing memos until Phase 3 strip is trusted after prod soak.

## Run the app

```bash
just dev-secrets
# Doppler config `dev` → npm run dev → http://localhost:5173/
```

Emulator stack (preferred):

```bash
just dev-local
# optional worktree: just dev-local <slug>
# → ~/Projects/worktrees/jetlag/<slug>
# bootstraps deps/WASM as needed, then Firebase emulators + Vite (Doppler `dev_emulator`)
# If default ports are busy, asks: kill those listeners, or bind the next free ports
# (no TTY: next free ports). Prints the Vite and Emulator UI URLs it actually bound
# Remapped stacks export client ports: VITE_FIREBASE_AUTH_EMULATOR_PORT,
# VITE_FIRESTORE_EMULATOR_PORT, VITE_FIREBASE_STORAGE_EMULATOR_PORT,
# VITE_FIREBASE_FUNCTIONS_EMULATOR_PORT. VITE_DEV_PORT is Vite --port only.
# Functions CORS allows http://localhost|127.0.0.1:5173-5200; Vite remap stays in that window
```

Two-terminal equivalent (default ports, `firebase.json`):

```bash
just emulators
# other terminal:
just dev-emulator
```

Do not run `npm run emulators:local` after a remapped `just dev-local` unless you also export those four client port vars (the npm script only reads `firebase.dev-local.json` when `VITE_FIREBASE_AUTH_EMULATOR_PORT` is set). Prefer `just emulators` for defaults.

### Expected emulator noise

`just dev-local` (especially a second stack on remapped ports) prints Firebase / Functions lines that look like failures. Most are expected for the locked emulator-only suite (`auth,firestore,storage,functions`). Map play does not need them silenced.

- **Dual suite:** Choosing new ports while another stack is up is intended. firebase-tools may warn `It seems that you are running multiple instances of the emulator suite for project demo-jetlag`. The launcher also prints `dev-local: second emulator suite is expected on new ports; prefer kill for a quiet single stack`.
- **Eventarc / Tasks:** Functions v2 late-starts these sidecars even when `--only` omits them. The launcher pins `emulators.eventarc` / `emulators.tasks` in generated `firebase.dev-local.json`, so you should not see `unable to start on port 9299` / `9499` hop spam unless something outside the map holds the port.
- **ADC:** `Application Default Credentials detected. Non-emulated services will access production using these credentials.` is expected when ADC is present. Do not strip credentials to silence it. Not required to fix for map play.
- **GSM 403 / secrets:** The Functions emulator reads `defineSecret` from gitignored `functions/.secret.local`. `just dev-local` runs a stub ensure (`just secrets-local stub`): missing keys are set to `local-stub`, and existing values stay. If that step fails, startup continues. Map play works with those stubs. `functions/.secret.local.example` is the committed key list; regenerate it with `just secrets-local example`. For real local values, run `just secrets-local pull` (confirm) or `just secrets-local pull --yes` against prod GSM project `jet-lag-map-companion` with ADC/IAM that can access those secrets. Logs print names and counts only, never values. Never commit `functions/.secret.local`. `dev-local` never runs pull. Keep `MOBILITY_DATABASE_ACCESS_TOKEN` as a shell export for geo discovery. The stub, example, and pull list `defineSecret` names only.
- **Schedulers ignored:** `function ignored because the pubsub emulator does not exist or is not running` is expected (`--only` has no Pub/Sub). That is OK for map play. Starting Pub/Sub still does not auto-run cron; invoke via `functions:shell` or a manual publish if you need a scheduled handler.
- **Trigger chatter:** Firestore triggers (capture, finalize, warm preload, and similar) log real work. Two suites double the volume. Prefer kill-defaults at the busy-port prompt for a quiet single stack.

If the map geometry kernel stubs with `jetlag-geometry-kernel pkg missing`, build WASM once:

```bash
npm run wasm:build
```

Then restart Vite.

## Tests

```bash
npm test
just e2e-smoke
```

Do not add a test that another test would already fail for. Prefer one specific case over two overlapping ones.

**Delete (or do not add):** tautologies (`{children}` / title echo), duplicate predicates of the same branch, `className` forwarding, computed-style restatements of CSS, third-party passthrough with no local contract.

**Keep:** unique regressions; empty/hidden states; a11y roles and names; emulator security rules (`src/test/emulator/`); import-ban tests; auth, App Check, billing, join/role gates, timer reconcile, offline writes; local wrapper contracts (`cn` merge, GPS copy in `InlineError`, frosted vs wash float tones, MapFloatSurface `title` → Alert branch); Playwright `@smoke` wiring. Collapse extra e2e only when a unit test already owns the rule and the e2e adds no wiring check.

Coverage floors in `vitest.config.ts` (`src/domain/**`, `src/services/**`) must stay green. Do not delete emulator rules tests to shrink the suite.

## Transit and geo

### Discover a GTFS feed

`scripts/geo/discover-transit-feed.mjs` ranks Transitland and Mobility Database feeds for a bbox. It writes `proposal.json` and draft snippets under `.cache/transit-discovery/<metro-id>/` only. Copying a metro into the shipped catalog is a manual step.

1. Obtain `TRANSITLAND_API_KEY` and `MOBILITY_DATABASE_ACCESS_TOKEN` locally. Transitland keys come from [transit.land](https://www.transit.land/). The Mobility Database value is a Bearer access token from [mobilitydatabase.org](https://mobilitydatabase.org/). Export them in the shell for the command below. Leave them out of git. This command does not read Doppler. Keep `MOBILITY_DATABASE_ACCESS_TOKEN` as a shell export. The Functions stub and `functions/.secret.local.example` list `defineSecret` names only, so that token is left out of both.
2. Run `node scripts/geo/discover-transit-feed.mjs --bbox … --metro-id … --label …`. `--bbox` is `minLon,minLat,maxLon,maxLat`. A single key queries only that index and sets `degraded.transitland` or `degraded.mobilityDatabase` on the proposal. With neither key the command exits with an error. Dual-key runs also fetch the Transitland Atlas Mobility Database crosswalk (partial coverage; unpaired candidates still appear). `--fixtures-only` ranks `scripts/geo/fixtures/discover-transit/` and skips the network.
3. Review the stdout scorecard gates (size / license / auth). Each gate prints `pass`, `fail`, or `unknown`. `unknown` is not a pass. Read `proposal.json` in the cache directory before copying a draft.
4. Manually copy drafts into `src/services/transit/transitCatalog.ts` (`draft-transit-metro.ts.snippet` into `TRANSIT_METROS`) and `scripts/geo/rebuild-gtfs-metros.mjs` (`draft-metro-sources.mjs.snippet` into `METRO_SOURCES`).
5. Rebuild GTFS via `node scripts/geo/rebuild-gtfs-metros.mjs --metro <id>`. That rebuild stays human-owned. Discovery does not download a zip into the repo.

## Release notes

Player-visible changes need a changeset. See [`.changeset/README.md`](.changeset/README.md). Merge into `main` requires the `changeset-status` check (or an allowed skip / empty changeset). Husky does not enforce this.

```bash
npx changeset
# or: just changeset
```
