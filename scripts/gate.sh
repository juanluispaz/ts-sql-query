#!/bin/bash
# The local gate before a commit is pushed. See `gate --help`.

cd "$(dirname "$0")/.." || exit 2
. scripts/_gate-common.sh

STEP_NAMES=(codegen fmt lint lint-types validate validate-tests build api tests runners-general audit docs)
STEP_COMMANDS=(
    "$gate_runner codegen"
    "$gate_runner fmt:check"
    "$gate_runner lint"
    "$gate_runner lint:types"
    "$gate_runner validate"
    "$gate_runner validate:tests"
    "$gate_runner build"
    "$gate_runner api:report $gate_flags--check"
    "$gate_runner tests $gate_flags--no-color"
    "$gate_runner tests ${gate_flags}runners/general --no-color"
    "$gate_runner tests:audit"
    "$gate_runner docs:check"
)

print_help() {
    cat << EOF
Usage:
  gate [--skip <step>[,<step>…]] [--only <step>[,<step>…]] [--keep-going]
       [--logs <dir>] [--lock <dir>] [--no-wait] [--list]

The local gate: every check CI runs (but the real WASM cells) and the mock matrix, one after another, under
the lock of the heavy jobs (the gate takes it itself and releases it when it ends,
also on failure or Ctrl-C). Each step writes its log; the gate reads the exit code
of each, prints one line per step and, for a failed one, the end of its log.
Steps, in order:

  codegen          codegen (the cells of the documentation, gitignored: CI generates them
                   first too, so a stale one doesn't pass or fail differently)
  fmt              fmt:check
  lint             lint
  lint-types       lint:types
  validate         validate (src/, tsrs)
  validate-tests   validate:tests (the whole test scope, one program per connector)
  build            build (the published artifact and its declarations, tsgo)
  api              api:report --check (api/v2.api.md matches the public API)
  tests            tests (the whole matrix, mocked)
  runners-general  tests runners/general (the checks of the repository: public paths,
                   folder layers, baselines…)
  audit            tests:audit
  docs             docs:check (Zensical from .venv/bin, put first in the PATH)

  --skip <steps>   don't run these steps (repeatable, or comma-separated)
  --only <steps>   run only these steps
  --keep-going     run every step even after one fails (default: stop at the first)
  --logs <dir>     where the logs go (default: a new directory in \$TMPDIR)
  --lock <dir>     the directory of the lock (default: $HEAVY_LOCK_DEFAULT)
  --no-wait        fail (exit 75) when the lock is taken, instead of waiting
  --list           print the steps and their commands, and exit

Exit 0 when every step run passed, 1 when one failed, 2 on a wrong argument.
Run as \`bun run gate\` (the steps run with bun) or \`npm run gate\` (with npm, the
tests under vitest). The gate before publishing, against the real engines, is
scripts/gate-real.sh (\`gate:real\`). See test/CLI.md § Gates.
EOF
}

gate_main gate "$@"
