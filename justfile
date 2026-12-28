# Jetlag maintainer DX. CI/husky use `npm run <contract>` in package.json.
# Install: brew install just   then: just --list

set positional-arguments

path_sep := if os() == "windows" { ";" } else { ":" }
export PATH := justfile_directory() + "/node_modules/.bin" + path_sep + env_var("PATH")

# --- env / dev ---

env-pull:
  doppler secrets download --no-file --format env > .env.local

secrets-local *args:
  #!/usr/bin/env bash
  set -euo pipefail
  cd "{{justfile_directory()}}"
  node scripts/dev/functions-secret-local.mjs "$@"

dev-secrets:
  doppler run --config dev -- npm run dev

dev-emulator:
  npm run dev:emulator

# Failproof emulator stack (deps/WASM/ports + emulators + Vite). Optional worktree slug.
dev-local slug="":
  ./scripts/dev/local.sh {{slug}}

build-secrets:
  doppler run --config prd -- npm run build

# --- test DX ---

test-watch:
  vitest --project unit

e2e-smoke:
  E2E_SMOKE=1 npm run test:e2e

e2e-ui:
  playwright test --ui

geometry-gates:
  node scripts/dev/geometry-gates.mjs

emulators:
  firebase emulators:start --project demo-jetlag --only auth,firestore,storage,functions

# --- worker ---

deploy-worker:
  npm run build && wrangler deploy

preview-worker:
  npm run build && wrangler dev

cf-typegen:
  wrangler types --env-file .dev.vars.example

# --- release helpers ---

changeset:
  npx changeset
