#!/bin/bash
# The bench of the hot path of the library (test/bench/). See `bench --help` and test/bench/README.md.

print_help_banner() {
    cat <<'BANNER'
PURPOSE: the BENCH of the hot path of the library — building queries, converting values and reading
results on a MockQueryRunner, no database. Per case: time/op (median of the rounds), bytes allocated
per op and the passes of the GC per round. Results go to .bench/last.json; --save-baseline keeps
them as .bench/baseline.<runtime>.json, and the next runs on the same runtime show the difference.

Runtime: `bun run bench` runs it on Bun, `npm run bench -- …` on Node (tsx, --expose-gc).
Each runtime measures bytes differently (exact on Node, to the 16 KiB block on Bun): compare only
against a baseline of the same runtime. Reference: test/bench/README.md.

--- options (from test/bench/bench.ts) ---
BANNER
}

case "${1:-}" in
    -h|--help) print_help_banner ;;   # then fall through to bench.ts --help below
esac

# shellcheck source=scripts/_test-common.sh
source "$(dirname "$0")/_test-common.sh"

if [ "$(detect_runtime)" = "bun" ]; then
    exec bun test/bench/bench.ts "$@"
else
    exec node --expose-gc --import tsx test/bench/bench.ts "$@"
fi
