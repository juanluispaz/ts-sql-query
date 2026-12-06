#!/bin/bash
# Build the code index (the queryable SQLite map of the codebase). See `tests:index --help`.

print_help() {
    cat <<'EOF'
Usage:
  tests:index [--newest] [--out <path>] [--no-resolve] [--ts-server <tsrs|tsgo>] [--use-bun] [--sink <true|false>] [--help]

  --newest     : index only the NEWEST slice of the matrix — `<db>/newest/` +
                 `<db>/types.negative/` (mirrors the runner's `--run-versions newest`),
                 plus all of src/, docs, test/runners/ and test/environments/. The older
                 version tiers (`<db>/oldest/`, `<db>/8_000_000/`, …) and `<db>/domain/`
                 cells are dropped from the program. Lower RAM / faster (the program grows
                 with the matrix), and it's the slice the agent works with
                 day-to-day, so it's exposed as its own script (`tests:index:newest`). The
                 index records its coverage in `meta.scope` (`newest` vs `full`) so a
                 consumer can tell a reduced index from a full one; a `--newest` build to
                 the default --out overwrites a previous full index at that path (the index
                 is a disposable derived artifact, rebuilt each run). Type-resolved searches
                 still work — only the dropped cells' rows are absent.
  --no-resolve : skip type resolution → name-based, low-memory/fast build (~3.1 GB / ~8 s
                 vs ~4.3 GB / ~15 s, newest scope). Same schema/rows; resolved_*_id FKs stay
                 NULL, so name-based searches still work and the type-resolved ones (chain,
                 ref-by-role, overload pinning) do not.
  --ts-server <tsrs|tsgo>
               : the server of the API of TypeScript 7.1 that compiles the program (default
                 tsrs; tsgo gives the same index, ~250 s / ~11 GB). See test/lib/TS_API.md.
  --use-bun    : force the bun runtime whichever way this script was invoked (npm or bun).
                 A little faster, a higher peak (it buffers) — see RUNTIME below.
  --sink <true|false>
               : stream each dimension out in batches as it is detected (true), or buffer
                 it in full and write it in one transaction (false). Same rows either way
                 (`tests:index:verify` covers both); the index records which mode built it
                 (`meta.rows`). Defaults PER RUNTIME — node: true, bun: false — because the
                 two engines fail differently, not because one mode is better:
                   * node streams: V8 dies at a fixed heap ceiling, so a lower peak keeps
                     the build away from it.
                   * bun buffers: no ceiling to hit, and bun:sqlite is very syscall-heavy,
                     which favours fewer, larger transactions.
                 Measured with the defaults: the RUNTIME table below.
  Run `tests:index:verify` for a fast structural smoke test of the extractors.

RUNTIME — the program and its checker live in the server of the API of TypeScript 7.1 (tsrs, a
native process); this process holds the syntax trees it reads and the rows it writes. The
identical test files of a database are resolved once, so the cost grows with the distinct
files, not with the matrix. Measured 2026-12-06 on this tree (client + server):

  | invocation                          | peak RSS | wall  |
  |-------------------------------------|----------|-------|
  | npm run tests:index:newest (node)   | ~4.3 GB  | ~15 s |
  | bun run tests:index:newest          | ~5.2 GB  | ~12 s |
  | npm run tests:index (full, node)    | ~5.0 GB  | ~29 s |

`npm run` runs it on node; `bun run`, or running the script directly, runs it on bun. Both
give the same index; node streams the rows (`--sink true`) and peaks lower. This script raises
node's heap for it (`--max-old-space-size`, override with TESTS_INDEX_HEAP_MB): without that a
build that outgrows the default ceiling dies with a bare V8 OOM stack trace that says nothing
about why.

PURPOSE: build the CODE INDEX — a queryable SQLite database that maps the whole
project (src + tests + docs) so tooling can ask precise questions
about it instead of grepping: does a symbol exist? is it public or internal? which
tests/docs exercise it, and where? what public call-chain reaches an internal symbol?

This is the INDEXER. The tool that ANSWERS searches over the index (where-is) is a
separate consumer that reuses this tool's code (db.ts / schema.ts / model.ts).

The index is a disposable derived artifact, rebuilt from scratch each run, written to
test/lib/codeIndexer/generated/code-index.sqlite (gitignored) — inside the tool's own
folder rather than .test-report/, which the test harness wipes even when the index is
still valid. Pass --out to write elsewhere. The run prints which SQLite backend served
the build (bun:sqlite under Bun; node:sqlite or better-sqlite3 under Node).

Reference (build, schema, consume, how to extend): test/lib/codeIndexer/CODE_INDEXER.md.

Dispatches to `bun` when invoked via `bun run`, else to `tsx`.
EOF
}

case "${1:-}" in
    -h|--help) print_help; exit 0 ;;
esac

# shellcheck source=scripts/_test-common.sh
source "$(dirname "$0")/_test-common.sh"

# `--use-bun` forces the bun runtime whichever way the script was invoked — the runtime
# choice is a memory-vs-speed trade here, not a preference (see the RUNTIME note in --help),
# so it has to be reachable without changing the entry point. Mirrors `tests --use-vitest`.
# Node is faster, so the trade only pays off on a machine that can't spare the RAM.
use_bun=0
args=()
for a in "$@"; do
    if [ "$a" = "--use-bun" ]; then use_bun=1; else args+=("$a"); fi
done

if [ "$use_bun" = 1 ] || [ "$(detect_runtime)" = "bun" ]; then
    if command -v bun >/dev/null 2>&1; then
        exec bun test/lib/codeIndexer/build.ts "${args[@]}"
    fi
    echo "tests:index: bun requested but not installed — falling back to node/tsx." >&2
fi

# Node needs its heap raised well past the 4 GB default: the resolved build would otherwise
# die with a bare OOM stack trace that says nothing about why (figures in the RUNTIME note).
# Override with TESTS_INDEX_HEAP_MB; if it still OOMs, use --use-bun or --no-resolve.
NODE_OPTIONS="${NODE_OPTIONS:-} --max-old-space-size=${TESTS_INDEX_HEAP_MB:-28672}" \
    exec tsx test/lib/codeIndexer/build.ts "${args[@]}"
