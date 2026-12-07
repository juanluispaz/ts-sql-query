# shellcheck shell=bash
# Sourced by tests.sh and the other scripts under scripts/. Not executable on
# its own. Defines:
#
#   detect_runtime              echoes "bun" or "npm"
#   run_phase <runtime> <mode> <paths…>  runs the test runner once
#
# `npm_config_user_agent` is set by both `npm run` and `bun run`; the
# token before the first `/` is what we branch on. When invoked
# directly (no var set) we default to bun, since day-to-day dev in
# this project prefers Bun.

detect_runtime() {
    local rt="${npm_config_user_agent%%/*}"
    if [ -z "$rt" ]; then rt="bun"; fi
    if [ "$rt" != "bun" ] && [ "$rt" != "npm" ]; then rt="npm"; fi
    printf '%s\n' "$rt"
}

# Write a bunfig.toml whose coveragePathIgnorePatterns select the given
# --coverage-scope (`runners` | `mappers` | `all`) and echo its path.
# Everything else is copied from the repo's bunfig.toml (the `library` scope).
# bun only takes the ignore patterns from its config file, so `runners` lists
# everything under src/ that is NOT a query runner (src/queryRunners/**, without
# the errorMappers/ folders), and `mappers` everything that is NOT in an
# errorMappers/ folder of src/queryRunners/.
#
#   Args: <scope>
write_scoped_bunfig() {
    local scope="$1" patterns entry name
    case "$scope" in
        all) patterns='"test/**", "src/undistributed/**"' ;;
        runners)
            patterns='"test/**", "src/queryRunners/errorMappers/**", "src/queryRunners/*/errorMappers/**"'
            for entry in src/*; do
                name="${entry#src/}"
                [ "$name" = "queryRunners" ] && continue
                if [ -d "$entry" ]; then patterns="$patterns, \"src/$name/**\""; else patterns="$patterns, \"src/$name\""; fi
            done
            # The files of src/queryRunners/ that aren't a runner are the library's, and so are the
            # parameters of each database queryRunnerParams binds (LIBRARY_FILES_OF_THE_RUNNERS of
            # vitest.config.ts, kept in sync with it; CoveragePartition.test.ts checks both).
            for entry in src/queryRunners/*.ts; do
                case "$entry" in *QueryRunner.ts) ;; *) patterns="$patterns, \"$entry\"" ;; esac
            done
            patterns="$patterns, \"src/queryRunners/postgreSql/postgreSqlParamTypes.ts\", \"src/queryRunners/postgreSql/postgreSqlParamMetadata.ts\", \"src/queryRunners/postgreSql/postgreSqlDateTimeText.ts\", \"src/queryRunners/postgreSql/postgreSqlIdentifiers.ts\", \"src/queryRunners/mySqlMariaDB/mySqlMariaDBParamTypes.ts\", \"src/queryRunners/mySqlMariaDB/mySqlMariaDBIdentifiers.ts\", \"src/queryRunners/sqlServer/sqlServerParamTypes.ts\", \"src/queryRunners/oracle/oracleParamTypes.ts\", \"src/queryRunners/oracle/oracleParamMetadata.ts\"" ;;
        mappers)
            patterns='"test/**", "src/queryRunners/*.ts"'
            for entry in src/*; do
                name="${entry#src/}"
                [ "$name" = "queryRunners" ] && continue
                if [ -d "$entry" ]; then patterns="$patterns, \"src/$name/**\""; else patterns="$patterns, \"src/$name\""; fi
            done
            for entry in src/queryRunners/*/; do
                name="${entry#src/queryRunners/}"; name="${name%/}"
                [ "$name" = "errorMappers" ] && continue
                patterns="$patterns, \"src/queryRunners/$name/*.ts\""
                for sub in src/queryRunners/"$name"/*/; do
                    [ -d "$sub" ] || continue
                    sub="${sub%/}"
                    [ "${sub##*/}" = "errorMappers" ] && continue
                    patterns="$patterns, \"$sub/**\""
                done
            done ;;
        *) echo "write_scoped_bunfig: unsupported scope '$scope'" >&2; return 2 ;;
    esac
    local dir file
    dir="$(mktemp -d)" || return 2
    file="$dir/bunfig.toml"
    sed "s|^coveragePathIgnorePatterns = .*|coveragePathIgnorePatterns = [$patterns]|" bunfig.toml > "$file" || return 2
    printf '%s\n' "$file"
}

# Run one test pass.
#
# Args: <runtime> <mode> <paths…>
#   <runtime> = "bun" | "npm"
#   <mode>    = "parallel" | "sequential"
#   <paths…>  = paths/files to pass to the runner, plus any
#               extra pass-through args.
#
# Returns the runner's exit code. bun:test's exit codes 99 and 100
# both indicate "fully green run + spurious shutdown signal":
#   - 99  : leaked handles on a green run (PGlite's worker threads
#           keep the loop alive even after all tests pass).
#   - 100 : same shape, raised when stdout is not a TTY (which is the
#           default under CI, under `tee`, or under any kind of
#           output redirect). Empirical: with 0 failures, a TTY run
#           returns 0 and a piped run returns 100 — bun's exit-time
#           handle accounting flips signal based on output mode.
# Remapping both to 0 keeps "0 fail" the contract.
run_phase() {
    local runtime="$1" mode="$2"
    shift 2
    local ec
    # Per-test timeout. bun's default of 5s (and vitest's) is too tight
    # for the docker-backed cells under heavy parallel load (an Oracle
    # `withReseed` drops + recreates the schema and can spike past 5s
    # during contention). 60s covers the worst legitimate cases without
    # masking hangs for long, and is mirrored in `vitest.config.ts`
    # (`testTimeout: 60_000`). `--timeout <N>` overrides it via the
    # TEST_TIMEOUT_MS global; left unset we keep the 60000 default.
    local tmo="${TEST_TIMEOUT_MS:-60000}"
    if [ "$runtime" = "bun" ]; then
        local parallel_flag=
        # `--parallel` implies `--isolate` (a fresh global + module registry per
        # file), which rebuilds every cell's DB pool / schema bootstrap per file.
        # `--no-isolate` (Bun 1.4+) keeps one global per worker across its files,
        # the same model as vitest's `isolate: false` — see test/BENCHMARKS.md.
        # `--isolate` on the tests CLI (BUN_ISOLATE=on) restores per-file isolation.
        if [ "$mode" = "parallel" ]; then
            if [ "${BUN_ISOLATE:-off}" = "on" ]; then parallel_flag="--parallel"; else parallel_flag="--parallel --no-isolate"; fi
        fi
        # An empty "$@" turns into a literal "" token that `bun test`
        # interprets as a filter matching every project file AND exits 99.
        # BUN_TEST_CONFIG: a generated bunfig with another coverage scope
        # (--coverage-scope, see write_scoped_bunfig).
        local config_flag=
        if [ -n "${BUN_TEST_CONFIG:-}" ]; then config_flag="--config=$BUN_TEST_CONFIG"; fi
        if [ "$#" -gt 0 ]; then
            bun $config_flag test $parallel_flag --timeout "$tmo" "$@"
        else
            bun $config_flag test $parallel_flag --timeout "$tmo"
        fi
        ec=$?
        if [ "$ec" -eq 99 ] || [ "$ec" -eq 100 ]; then ec=0; fi
    else
        local serial_flag=
        if [ "$mode" = "sequential" ]; then serial_flag="--no-file-parallelism"; fi
        # `passWithNoTests` and other shared knobs live in
        # vitest.config.ts so they apply to direct `npx vitest run`
        # invocations too — not just to runs that go through us. The CLI
        # `--testTimeout` wins over the config value, so passing it here
        # makes --timeout authoritative (and is a no-op at the default).
        #
        # The main vitest process collects every file's results; on the
        # full matrix (over 20k files) it sits right at V8's ~4 GB default
        # old-space and dies with "FATAL … heap out of memory" (or crawls
        # in GC just under it). The flag is passed to the main process
        # only — forks don't inherit it, so the per-worker ceiling (and
        # the CI shards' RAM budget) is unchanged.
        local vitest_bin
        vitest_bin="$(command -v vitest || echo node_modules/.bin/vitest)"
        if [ "${VITEST_RUNTIME:-node}" = "bun" ]; then
            # vitest on the Bun runtime (`--use-vitest` under `bun run`): Bun
            # manages its own heap, so the Node heap flag does not apply.
            bun --bun "$vitest_bin" run $serial_flag --testTimeout="$tmo" "$@"
        else
            node --max-old-space-size="${VITEST_MAIN_HEAP_MB:-8192}" "$vitest_bin" run $serial_flag --testTimeout="$tmo" "$@"
        fi
        ec=$?
    fi
    return $ec
}

# Paths that hit the in-process WASM connectors. The two-phase test
# script runs these as its dedicated sequential phase when --wasm is
# set in full-matrix mode.
#
# DERIVED, not hand-listed: populated below (once WASM_CONNECTOR_NAMES and
# the connector-walk helpers are defined) with EVERY wasm-kind connector cell
# in EVERY version — pglite + sqlite-wasm-OO1(+sync) across all version tiers.
# The wasm phase/group must run ALL wasm cells real (no `newest`-only subset),
# so this can't be a fixed short list: a new wasm cell or a new version tier is
# picked up automatically. See `list_wasm_connector_paths` below.
WASM_PATHS=()

# Connector folder names by connection type. Used by the
# `--run-connectors` flag to filter the cell set the runner visits.
# Mirrors the `RealDbBackend` type in `test/lib/backends.ts`:
#
#   wasm   : WebAssembly-based engines that bootstrap a real module
#            inside the JS process. Same gating profile as `--wasm`.
#   native : connectors that go real with no extra infrastructure
#            (no docker, no WASM bootstrap). Today the embedded SQLite
#            drivers — same `false` boolean overload that backends.ts
#            normalises to `'native'`.
#   docker : everything else — connectors that need a real container.
#            Computed as the complement of WASM + NATIVE at filter
#            time, so adding a new docker connector folder does not
#            require updating this file.
#
# Keep these two lists in sync with the connector folders under
# `test/db/<db>/<version>/`, INCLUDING the `-sync` variants (the runner +
# mock resolve through SynchronousPromise; same gating profile as the async
# cell). Adding a WASM or NATIVE connector — or a new `-sync` twin — means
# adding its folder name here too. `pglite` is async-only (no `-sync`).
# !!! KEEP IN SYNC with RealDbBackend / isRealDbEnabled in
# test/lib/backends.ts (the runtime gate). !!!
WASM_CONNECTOR_NAMES=(pglite sqlite-wasm-OO1 sqlite-wasm-OO1-sync)
NATIVE_CONNECTOR_NAMES=(better-sqlite3 better-sqlite3-sync bun_sql_sqlite bun_sqlite bun_sqlite-sync node_sqlite node_sqlite-sync)

# Internal: connector folder name matches the given type.
# Returns 0 on match, 1 on miss. `docker` is the complement of WASM ∪
# NATIVE — see comment above.
_connector_matches_kind() {
    local cn="$1" kind="$2" item
    case "$kind" in
        wasm)
            for item in "${WASM_CONNECTOR_NAMES[@]}"; do
                [ "$item" = "$cn" ] && return 0
            done
            return 1 ;;
        native)
            for item in "${NATIVE_CONNECTOR_NAMES[@]}"; do
                [ "$item" = "$cn" ] && return 0
            done
            return 1 ;;
        docker)
            for item in "${WASM_CONNECTOR_NAMES[@]}"; do
                [ "$item" = "$cn" ] && return 1
            done
            for item in "${NATIVE_CONNECTOR_NAMES[@]}"; do
                [ "$item" = "$cn" ] && return 1
            done
            return 0 ;;
        *) return 1 ;;
    esac
}

# Emit every `test/db/<db>/<version>/<connector>/` folder in the
# project (one per line, trailing slash). Used by
# `apply_connection_type_filter` when it has to expand a broad path
# (test/, test/db/<db>/, …) to its connector children. Skips the
# `domain/` and `types.negative/` siblings of <version> — neither
# holds connector folders.
list_all_connector_paths() {
    local db version vname connector
    for db in test/db/*/; do
        [ -d "$db" ] || continue
        for version in "$db"*/; do
            [ -d "$version" ] || continue
            vname="${version%/}"; vname="${vname##*/}"
            case "$vname" in domain|types.negative) continue ;; esac
            for connector in "$version"*/; do
                [ -d "$connector" ] && printf '%s\n' "$connector"
            done
        done
    done
}

# True when connector folder name <cn> is one of the following names.
#   Args: <cn> <name…>
_name_in_list() {
    local cn="$1" item; shift
    for item in "$@"; do [ "$item" = "$cn" ] && return 0; done
    return 1
}

# Emit every wasm-kind connector cell in the project (all databases, ALL
# version tiers) — one per line, trailing slash. This is the canonical wasm
# path set: the wasm phase/group runs every one of these real. Derived from
# `_connector_matches_kind … wasm` (WASM_CONNECTOR_NAMES) so a new wasm cell
# or version tier is covered automatically — no fixed list to forget.
list_wasm_connector_paths() {
    local cell cn
    while IFS= read -r cell; do
        cn="${cell%/}"; cn="${cn##*/}"
        _connector_matches_kind "$cn" wasm && printf '%s\n' "$cell"
    done < <(list_all_connector_paths)
}

# Emit every `test/db/<db>/types.negative/` folder (one per line, trailing
# slash). These siblings of the <version> folders hold compile-time negative
# tests — the runner visits them but they register no runtime tests. They are
# NOT connector cells (list_all_connector_paths skips them), so the shard
# partition adds them explicitly to the `rest` shard to stay complete.
list_types_negative_paths() {
    local db_dir
    for db_dir in test/db/*/; do
        [ -d "${db_dir}types.negative" ] && printf '%s\n' "${db_dir}types.negative/"
    done
}

# Populate WASM_PATHS from the derivation above (declared empty near the top).
# Done here, after the connector-walk helpers exist. Nothing reads WASM_PATHS
# during sourcing — resolve_main_paths / filter_newest_wasm_paths run later —
# so populating it at this point in the file is safe.
while IFS= read -r _wp; do WASM_PATHS+=("$_wp"); done < <(list_wasm_connector_paths)
unset _wp

# ---------------------------------------------------------------------------
# Shard partition (--shard). Splits the no-docker matrix into 4 mutually-
# exclusive groups so each fits well under the 16 GB CI runner — the single-
# process main pass peaks ~15.9 GB on Node 26 and OOMs at the final
# aggregation. No test runs in more than one shard.
#
#   1 · wasm     : the wasm-kind connectors (pglite, sqlite-wasm-OO1(+sync)),
#                  ALL versions, REAL. Runs sequential — the per-worker WASM
#                  module bootstrap is CPU-bound and murderous under parallel
#                  workers (see getOrCreateSqliteWasm in
#                  test/db/sqlite/runners.ts).
#   2 · sqlite-A : better-sqlite3(+sync), node_sqlite(+sync).
#   3 · sqlite-B : bun_sqlite(+sync), bun_sql_sqlite.
#   4 · rest     : everything else — the COMPLEMENT: every connector cell not
#                  claimed by shards 1-3 (docker engines + documentation) PLUS
#                  the types.negative folders and the query-runner tests, so no
#                  file is dropped. The tests of the WASM runners run in shard 1,
#                  where the WASM engines are real, and skip here.
#
# Groups 2/3 are hand-balanced by file count so each parallel shard stays
# memory-bounded; shard 1 runs sequential. Current figures: test/BENCHMARKS.md.
SHARD2_CONNECTOR_NAMES=(better-sqlite3 better-sqlite3-sync node_sqlite node_sqlite-sync)
SHARD3_CONNECTOR_NAMES=(bun_sqlite bun_sqlite-sync bun_sql_sqlite)

# Echo the runner paths for shard <n> (1..4), one per line. Shards 1-3 are
# explicit connector-cell sets; shard 4 is the complement + types.negative,
# so the four shards partition the full matrix with no overlap and no gaps.
shard_paths() {
    local n="$1" cell cn
    case "$n" in
        1)
            list_wasm_connector_paths
            wasm_runner_test_files ;;
        2)
            while IFS= read -r cell; do
                cn="${cell%/}"; cn="${cn##*/}"
                _name_in_list "$cn" "${SHARD2_CONNECTOR_NAMES[@]}" && printf '%s\n' "$cell"
            done < <(list_all_connector_paths) ;;
        3)
            while IFS= read -r cell; do
                cn="${cell%/}"; cn="${cn##*/}"
                _name_in_list "$cn" "${SHARD3_CONNECTOR_NAMES[@]}" && printf '%s\n' "$cell"
            done < <(list_all_connector_paths) ;;
        4)
            while IFS= read -r cell; do
                cn="${cell%/}"; cn="${cn##*/}"
                _connector_matches_kind "$cn" wasm && continue
                _name_in_list "$cn" "${SHARD2_CONNECTOR_NAMES[@]}" && continue
                _name_in_list "$cn" "${SHARD3_CONNECTOR_NAMES[@]}" && continue
                printf '%s\n' "$cell"
            done < <(list_all_connector_paths)
            list_types_negative_paths
            # The query-runner tests and the environment tests (outside the cell matrix)
            printf '%s\n' test/runners/
            printf '%s\n' test/environments/ ;;
    esac
}

# Print the connector-level cells (test/db/<db>/<version>/<connector>,
# no trailing slash) selected by the current MAIN_PATHS, one per line,
# sorted and de-duplicated. Powers --list-cells.
#
# Reads (globals): MAIN_PATHS[]
#
# MAIN_PATHS entries may sit at any level (test/, a <db>/, a <version>/,
# a connector/, or a single *.test.ts file) and may be glob-expanded.
# We intersect each against the full connector-cell inventory from
# list_all_connector_paths (which already drops domain/ + types.negative/):
# a cell is emitted when it equals the path, lives under it, or — for a
# file/connector path — contains it. Returns 1 (with a stderr note) when
# the selection resolves to no connector cell, e.g. a coord that names
# only a types.negative folder.
list_cells_from_main_paths() {
    local p cc cell
    local all=() out=()
    while IFS= read -r cell; do all+=("$cell"); done < <(list_all_connector_paths)
    for p in "${MAIN_PATHS[@]}"; do
        p="${p%/}"
        # A file target collapses to its connector directory.
        if [ -f "$p" ]; then p="${p%/*}"; fi
        for cell in "${all[@]}"; do
            cc="${cell%/}"
            # `"$cc/"` matches `"$p"/*` both when cc == p (the glob's `*`
            # accepts the empty tail) and when cc sits under p — so one
            # case covers exact-connector and broader-prefix paths alike.
            case "$cc/" in
                "$p"/*) out+=("$cc") ;;
            esac
        done
    done
    if [ "${#out[@]}" -eq 0 ]; then
        echo "--list-cells: the selection resolved to no connector cells (only domain/ or types.negative/?)." >&2
        return 1
    fi
    printf '%s\n' "${out[@]}" | sort -u
}

# Print the `*.test.ts` files selected by the current MAIN_PATHS, one per
# line, sorted and de-duplicated. Powers --list-files.
#
# Reads (globals): MAIN_PATHS[]
#
# Like list_cells_from_main_paths this is a pure filesystem walk (no
# runner), but it lists at file granularity. The `*.test.ts` glob mirrors
# the runner's own include (`test/**/*.test.ts` in vitest.config.ts; bun's
# default test-file pattern), so the output is exactly the file set a real
# run would visit — including any `types.negative/` files when they're in
# scope, since MAIN_PATHS is already scope/connection-filtered. Returns 1
# (with a stderr note) when nothing matches.
list_files_from_main_paths() {
    local p f out=()
    for p in "${MAIN_PATHS[@]}"; do
        p="${p%/}"
        if [ -f "$p" ]; then
            case "$p" in *.test.ts) out+=("$p") ;; esac
        elif [ -d "$p" ]; then
            while IFS= read -r f; do out+=("$f"); done < <(find "$p" -type f -name '*.test.ts')
        fi
    done
    if [ "${#out[@]}" -eq 0 ]; then
        echo "--list-files: the selection matched no *.test.ts files." >&2
        return 1
    fi
    printf '%s\n' "${out[@]}" | sort -u
}

# ---------------------------------------------------------------------------
# INTERNAL real/mock env channel (script → runtime gate)
#
# The real/mock decision per backend KIND travels from this script to the
# test runtime through three env vars — the authoritative contract lives
# HERE (this is the side that produces them); the consumer
# `test/lib/backends.ts` parses them and points back here.
#
#   TS_SQL_QUERY_DOCKER  — which docker-backed cells run real
#   TS_SQL_QUERY_WASM    — which WASM cells (pglite, sqlite-wasm-OO1) run real
#   TS_SQL_QUERY_NATIVE  — which native SQLite cells run real
#
# Each value is one of:
#   all          every cell of this kind is real
#   none         every cell of this kind is mocked
#   newest       only `<db>/newest/*` cells of this kind are real
#   <cell-list>  comma list of `<db>/<version>/<connector>` keys — only the
#                listed cells are real (the granular `--<kind> <coord>` form)
#
# These are INTERNAL: users never set them. They are derived from the
# `--docker` / `--wasm` / `--native` flags by resolve_kind_real (literal
# all|none|newest, or coords expanded to a cell-list) and serialised by
# kind_env_value below. A cell not selected for its kind falls back to the
# mock; the test body runs in both modes.
# ---------------------------------------------------------------------------

# Echo the env string for a kind's resolved real-selection: the literal mode
# for all|none|newest, or a comma-joined <db>/<version>/<connector> list for
# `cells`.
#   Args: <mode> <cells-space-separated>
kind_env_value() {
    local mode="$1" cells="$2" out="" c
    if [ "$mode" = "cells" ]; then
        for c in $cells; do out="${out:+$out,}$c"; done
        printf '%s\n' "$out"
    else
        printf '%s\n' "$mode"
    fi
}

# Resolve whether a cell that IS in the run runs against a REAL engine or
# the MOCK under the current flags, and why. Echoes one tab-separated record:
#
#     <verdict>\t<annotation>
#
#   verdict    ∈ real | mock   (never `skipped` — that's a path-exclusion
#              decision made by _cell_mode_classified, not a runtime gate)
#   annotation human-readable "(kind; reason)" suffix
#
# Arg: <cell-path>  e.g. test/db/postgres/newest/pg  (trailing slash ok)
# Reads (globals): the resolved per-kind selections set by tests.sh —
#   {DOCKER,WASM,NATIVE}_MODE_SEL (all|none|newest|cells) and
#   {DOCKER,WASM,NATIVE}_CELLS (space list of <db>/<version>/<connector>).
#
# !!! MIRRORS isRealDbEnabled() in test/lib/backends.ts — KEEP IN SYNC. !!!
# That function is the runtime source of truth; whenever it returns false the
# cell falls back to the MOCK (it still runs). Every "false" reason here is a
# `mock` verdict, NOT a skip. This is the bash projection of the same per-kind
# selection so --list-cells-with-mode / --validation-summary stay runner-free.
cell_mode() {
    local cell="${1%/}"
    local rest="${cell#test/db/}"
    local db="${rest%%/*}"
    local r2="${rest#*/}"; local version="${r2%%/*}"
    local connector="${rest##*/}"

    # The tests generated from the documentation never reach an engine, whatever
    # the selection of its kind (they don't call isRealDbEnabled).
    if [ "$connector" = "documentation" ]; then
        printf 'mock\t(documentation; always mock)\n'
        return
    fi

    local kind mode cells flag
    if _connector_matches_kind "$connector" wasm; then
        kind=wasm; mode="${WASM_MODE_SEL:-none}"; cells="$WASM_CELLS"; flag=--wasm
    elif _connector_matches_kind "$connector" native; then
        kind=native; mode="${NATIVE_MODE_SEL:-all}"; cells="$NATIVE_CELLS"; flag=--native
    else
        kind=docker; mode="${DOCKER_MODE_SEL:-none}"; cells="$DOCKER_CELLS"; flag=--docker
    fi

    case "$mode" in
        all)    printf 'real\t(%s)\n' "$kind" ;;
        none)   printf 'mock\t(%s; needs %s)\n' "$kind" "$flag" ;;
        newest)
            if [ "$version" = "newest" ]; then printf 'real\t(%s)\n' "$kind"
            else printf 'mock\t(%s; %s newest skips %s)\n' "$kind" "$flag" "$version"; fi ;;
        cells)
            case " $cells " in
                *" $db/$version/$connector "*) printf 'real\t(%s)\n' "$kind" ;;
                *) printf 'mock\t(%s; not in %s coords)\n' "$kind" "$flag" ;;
            esac ;;
    esac
}

# Echo ONE representative real docker cell per (engine × version folder) —
# `<db>/<version>/<connector>`, one per line, de-duplicated to the FIRST real
# docker cell of each (engine, version) pair.
#
# One cell per (engine, version) — NOT per engine — because that is the level at
# which the docker IMAGE can differ (a version folder maps to its own image
# under `--docker-version closest`). Both consumers resolve those coords to
# images through the hard `ENGINE_IMAGES` map and dedup by IMAGE, so this helper
# never has to know or compute images:
#   · `warmup_docker_engines` → `test/lib/dockerPreflight.ts` warms each distinct
#     image once (under the default `latest` every folder → the newest image, so
#     it collapses back to one per engine);
#   · `assert_closest_docker_ok` → `test/lib/dockerVersionGuard.ts` rejects a
#     selection where one engine needs two DIFFERENT images.
# All connectors of a cell share its container, so one connector per pair is
# enough. Reads the same globals `cell_mode` / `list_cells_from_main_paths` read
# (MAIN_PATHS + the resolved DOCKER_* / WASM_* / NATIVE_* selections), so the
# result tracks exactly which cells the run will hit on a real container.
real_docker_rep_cells() {
    local cell verdict ann rest db version r2 connector seen=" " bunOnly=" "
    while IFS= read -r cell; do
        [ -n "$cell" ] || continue
        cell="${cell%/}"
        IFS=$'\t' read -r verdict ann < <(cell_mode "$cell")
        [ "$verdict" = "real" ] || continue
        # Keep only docker-backed engines; the annotation is `(docker)` for
        # a real docker cell (wasm / native reals carry their own kind tag).
        case "$ann" in *'(docker'*) ;; *) continue ;; esac
        connector="${cell##*/}"
        # `bun_*` cells (e.g. bun_sql_postgres) are unfit to DRIVE the warmup,
        # even though cell_mode tags them docker: these Bun-only drivers import
        # `bun:sql`, and under the tsx/node warmup path the import fails. They
        # share their cell's container with a node-safe sibling (pg / mariadb /
        # mysql2 / …), so skipping them as reps loses no coverage — the
        # container is still reached through that sibling. A selection with only
        # `bun_*` cells of an (engine, version) gets that sibling as its rep below,
        # even though it isn't selected: it resolves to the same image.
        rest="${cell#test/db/}"; db="${rest%%/*}"
        r2="${rest#*/}"; version="${r2%%/*}"
        case "$connector" in
            bun_*)
                case "$bunOnly" in *" $db/$version "*) ;; *) bunOnly="$bunOnly$db/$version " ;; esac
                continue ;;
        esac
        case "$seen" in *" $db/$version "*) continue ;; esac
        seen="$seen$db/$version "
        printf '%s\n' "$rest"
    done < <(list_cells_from_main_paths 2>/dev/null)
    local pair sibling name
    for pair in $bunOnly; do
        case "$seen" in *" $pair "*) continue ;; esac
        for sibling in "test/db/$pair"/*/; do
            sibling="${sibling%/}"
            name="${sibling##*/}"
            case "$name" in bun_*) continue ;; esac
            case " ${WASM_CONNECTOR_NAMES[*]} ${NATIVE_CONNECTOR_NAMES[*]} " in *" $name "*) continue ;; esac
            [ -f "$sibling/setup.ts" ] || continue
            seen="$seen$pair "
            printf '%s\n' "${sibling#test/db/}"
            break
        done
    done
}

# Guardrail for `--docker-version closest`. The resolved real docker selection
# must (a) contain at least one real docker cell and (b) not need two DIFFERENT
# images for one engine — two images of one engine are two separate containers,
# defeating the memory bound the mode exists to respect. Two version folders
# that resolve to the SAME image (e.g. mysql/8_000_000 + mysql/8_000_017 →
# mysql:8.0) are fine — one container, started once.
#
# Whether two folders share an image is a fact of the hard `ENGINE_IMAGES` map,
# which lives in test/lib/dockerImages.ts. So we do NOT recompute it in bash:
# we hand the resolved real-docker cells (one per engine × version, from
# real_docker_rep_cells) to `test/lib/dockerVersionGuard.ts`, which resolves
# each to its image through the map and returns the verdict. Runtime-agnostic
# script (imports only the map, no `bun:` drivers), but we still dispatch the
# active launcher for consistency with the warmup. Returns the guard's exit
# code: 0 ok (+ summary on stderr), 1 conflict / unmapped folder, 2 no real
# docker cell selected.
assert_closest_docker_ok() {
    local reps=() c rt
    while IFS= read -r c; do
        [ -n "$c" ] && reps+=("$c")
    done < <(real_docker_rep_cells 2>/dev/null)

    rt="$(detect_runtime)"
    local guard=(tsx test/lib/dockerVersionGuard.ts)
    [ "$rt" = "bun" ] && guard=(bun test/lib/dockerVersionGuard.ts)

    if [ "${#reps[@]}" -gt 0 ]; then
        "${guard[@]}" "${reps[@]}"
    else
        "${guard[@]}"   # no cells → the guard reports "needs ≥1 real docker cell"
    fi
}

# Sequentially warm up the docker engines a `--docker` run will hit, after a
# Docker resource check. REUSE MODE ONLY: a container started here survives to
# the test workers only because reusable containers are exempt from Ryuk
# reaping — under `--docker-mode no-reuse` the warmed container would be reaped
# the moment this helper's process exits, so the caller must gate on reuse.
#
# Best-effort by contract: a warmup hiccup (slow image pull, transient daemon
# error) returns non-zero but the caller treats only exit code 3 — the strict
# resource-block from dockerPreflight.ts — as fatal. Everything else falls
# through to the lazy per-cell acquire, which retries.
#
#   Args: <runtime> <rep-cell…>   (<runtime> = "bun" | "npm")
warmup_docker_engines() {
    local runtime="$1"; shift
    [ "$#" -eq 0 ] && return 0
    # Announce the ENGINES (deduped first path segment), not the raw cell coords:
    # the coords carry an arbitrary version folder that is NOT the image warmed
    # (dockerPreflight dedups by resolved image and logs the actual image tag).
    local _engines="" _c _e
    for _c in "$@"; do
        _e="${_c%%/*}"
        case " $_engines " in *" $_e "*) ;; *) _engines="$_engines $_e" ;; esac
    done
    echo "Pre-warming docker engine(s) sequentially before the run:$_engines" >&2
    # In UTC like the test processes (test/lib/setupTimezone.ts): the query runners the warmup creates require some
    # settings only when the process isn't in UTC (oracledb: ORA_SDTZ)
    if [ "$runtime" = "bun" ]; then
        TZ=UTC bun test/lib/dockerPreflight.ts "$@"
    else
        TZ=UTC tsx test/lib/dockerPreflight.ts "$@"
    fi
}

# Expand a set of coords (same coord rules) into cell keys
# <db>/<version>/<connector>, IGNORING the --run-versions/--run-connectors
# gating. One key per line. Reuses the coord machinery by re-resolving with
# those filters forced to `all`, then restoring. Powers resolve_kind_real.
expand_real_coords() {
    local _coords=("$@")
    local _sc=("${COORDS[@]}") _f="$FOCUSED" _rv="$RUN_VERSIONS" _rc="$RUN_CONNECTORS"
    local _m=("${MAIN_PATHS[@]}") _w=("${WASM_LIST[@]}") rc
    COORDS=("${_coords[@]}"); FOCUSED=on
    RUN_VERSIONS=all; RUN_CONNECTORS=all
    local _p
    if resolve_main_paths >/dev/null 2>&1; then
        # A 4th-level <file> coord resolves to a *.test.ts path here. The
        # real/mock gate keys on the cell <db>/<version>/<connector>, so a
        # file adds no granularity — signal it (rc=3) so the caller can
        # reject it instead of silently promoting the whole cell to real.
        rc=0
        for _p in "${MAIN_PATHS[@]}"; do
            case "$_p" in *.test.ts) rc=3; break ;; esac
        done
        [ "$rc" -eq 0 ] && list_cells_from_main_paths 2>/dev/null | sed 's#^test/db/##'
    else rc=1; fi
    COORDS=("${_sc[@]}"); FOCUSED="$_f"; RUN_VERSIONS="$_rv"; RUN_CONNECTORS="$_rc"
    MAIN_PATHS=("${_m[@]}"); WASM_LIST=("${_w[@]}")
    return "$rc"
}

# Resolve one backend KIND's real-selection from its --flag tokens.
#   Args: <kind> <default-mode> <token…>
# Sets globals: REAL_MODE (all|none|newest|cells), REAL_CELLS (space list of
# <db>/<version>/<connector>). Warns (stderr) when given coords that match no
# running cell of this kind (no-op). Returns 2 on contradictory tokens
# (a literal mixed with coords, or more than one literal).
resolve_kind_real() {
    local kind="$1" default_mode="$2"; shift 2
    local tokens=("$@")
    REAL_MODE="$default_mode"; REAL_CELLS=""
    [ "${#tokens[@]}" -eq 0 ] && return 0

    local literals=() coords=() t
    for t in "${tokens[@]}"; do
        case "$t" in all|none|newest) literals+=("$t") ;; *) coords+=("$t") ;; esac
    done
    if [ "${#literals[@]}" -gt 0 ]; then
        if [ "${#coords[@]}" -gt 0 ] || [ "${#literals[@]}" -gt 1 ]; then
            echo "Error: --$kind takes EITHER one of all|none|newest OR coords, not both (got: ${tokens[*]})." >&2
            return 2
        fi
        REAL_MODE="${literals[0]}"
        return 0
    fi

    # All coords: expand → keep only this kind's cells → build the list.
    local key conn out="" candidate=0 inrun=0 runsel expanded erc
    runsel="$(list_cells_from_main_paths 2>/dev/null | sed 's#^test/db/##')"
    # Command substitution (not process substitution) so we can read
    # expand_real_coords's exit code: rc=3 means a 4th-level <file> coord,
    # which the cell-level real/mock gate can't honour — reject it.
    expanded="$(expand_real_coords "${coords[@]}")"; erc=$?
    if [ "$erc" -eq 3 ]; then
        echo "Error: --$kind does not accept a 4th-level <file> coord (got: ${coords[*]}). The real/mock selection is per cell <db>/<version>/<connector>; drop the file segment (e.g. postgres/newest/pg, not postgres/newest/pg/x.test.ts)." >&2
        return 2
    fi
    while IFS= read -r key; do
        [ -n "$key" ] || continue
        conn="${key##*/}"
        _connector_matches_kind "$conn" "$kind" || continue
        candidate=$((candidate + 1))
        out="${out:+$out }$key"
        case $'\n'"$runsel"$'\n' in *$'\n'"$key"$'\n'*) inrun=$((inrun + 1)) ;; esac
    done <<< "$expanded"
    REAL_MODE=cells; REAL_CELLS="$out"
    if [ "$candidate" -eq 0 ]; then
        echo "Warning: --$kind ${coords[*]} matched no $kind cells (no-op)." >&2
    elif [ "$inrun" -eq 0 ]; then
        echo "Warning: --$kind ${coords[*]} targets $kind cells excluded from the run by --run-versions/--run-connectors/coords (no-op)." >&2
    fi
    return 0
}

# The cells the current COORDS match, IGNORING the --run-versions / --run-connectors
# gating, one per line (no trailing slash). Used to tell "outside the coords
# you asked for" apart from "excluded by a filter" when annotating modes.
# Empty COORDS → the whole connector matrix.
#
# Implemented by re-resolving the coords with RUN_VERSIONS/RUN_CONNECTORS forced to
# `all` (so nothing is gated out), then restoring the real selection. Reads
# COORDS / FOCUSED indirectly via resolve_main_paths.
_coord_universe_cells() {
    local _scope="$RUN_VERSIONS" _conn="$RUN_CONNECTORS" rc
    local _main=("${MAIN_PATHS[@]}") _wasm=("${WASM_LIST[@]}")
    RUN_VERSIONS=all
    RUN_CONNECTORS=all
    if resolve_main_paths >/dev/null 2>&1; then
        list_cells_from_main_paths 2>/dev/null
        rc=$?
    else
        rc=1
    fi
    RUN_VERSIONS="$_scope"; RUN_CONNECTORS="$_conn"
    MAIN_PATHS=("${_main[@]}"); WASM_LIST=("${_wasm[@]}")
    return $rc
}

# Classify ONE cell against ALL of the current gates and explain why, for
# the full-matrix listing. Echoes "<verdict>\t<annotation>" with verdict ∈
# real | mock | skipped.
#
# `skipped` means the cell is EXCLUDED FROM THE RUN entirely (the runner
# never sees it) — only the path-level filters do that, checked here in
# precedence order: outside coords > --run-connectors > --run-versions newest.
# If the cell survives those it IS in the run, and cell_mode decides real vs
# mock from the per-kind --docker/--wasm/--native selection.
#
# Arg: <cell-path> <universe>   (<universe> = newline list from
#                                _coord_universe_cells)
# Reads (globals): RUN_VERSIONS, RUN_CONNECTORS (+ whatever cell_mode reads).
_cell_mode_classified() {
    local cell="${1%/}" universe="$2"
    local rest="${cell#test/db/}"
    local version connector
    rest="${rest#*/}"; version="${rest%%/*}"
    connector="${cell##*/}"

    case $'\n'"$universe"$'\n' in
        *$'\n'"$cell"$'\n'*) ;;  # inside the coord selection
        *) printf 'skipped\t(not selected: outside coords)\n'; return ;;
    esac
    if [ "${RUN_CONNECTORS:-all}" != "all" ] && ! _connector_matches_kind "$connector" "$RUN_CONNECTORS"; then
        printf 'skipped\t(excluded by --run-connectors %s)\n' "$RUN_CONNECTORS"; return
    fi
    if [ "${RUN_VERSIONS:-all}" = "newest" ] && [ "$version" != "newest" ]; then
        printf 'skipped\t(excluded by --run-versions newest)\n'; return
    fi
    cell_mode "$cell"
}

# List EVERY connector cell in the matrix annotated with its real/mock/
# skipped mode under the current flags, one per line, aligned. Powers
# --list-cells-with-mode and --validation-summary.
#
# The universe is the whole matrix on purpose (the chosen semantics): a cell
# outside the current coords/scope/connections selection is shown as
# `skipped` WITH THE REASON it is off, rather than silently omitted. The
# filter then selects which verdicts to print:
#   running (default) cells that will run a body: real + mock.
#   all               every cell, including the off (skipped) ones.
#   real / mock / skipped   only that verdict.
#
# Footer tallies running cells (real + mock) and, separately, the count of
# OTHER cells that are skipped — independent of the display filter.
# Reads (globals): MAIN_PATHS[]/COORDS etc. via _coord_universe_cells.
list_cells_with_mode() {
    local filter="${1:-running}"
    local universe all_cells cell verdict annotation show shown=0
    local n_real=0 n_mock=0 n_skipped=0
    universe="$(_coord_universe_cells)"
    all_cells="$(list_all_connector_paths)"
    while IFS= read -r cell; do
        [ -n "$cell" ] || continue
        cell="${cell%/}"
        IFS=$'\t' read -r verdict annotation < <(_cell_mode_classified "$cell" "$universe")
        case "$verdict" in
            real)    n_real=$((n_real + 1)) ;;
            mock)    n_mock=$((n_mock + 1)) ;;
            skipped) n_skipped=$((n_skipped + 1)) ;;
        esac
        show=0
        case "$filter" in
            all)     show=1 ;;
            running) [ "$verdict" != "skipped" ] && show=1 ;;
            real)    [ "$verdict" = "real" ] && show=1 ;;
            mock)    [ "$verdict" = "mock" ] && show=1 ;;
            skipped) [ "$verdict" = "skipped" ] && show=1 ;;
        esac
        if [ "$show" -eq 1 ]; then
            printf '%-44s %-7s %s\n' "$cell" "$verdict" "$annotation"
            shown=$((shown + 1))
        fi
    done <<<"$all_cells"
    if [ "$shown" -eq 0 ]; then
        case "$filter" in
            real)    echo "(no cells run against a real engine under the current flags — add --docker and/or --wasm)" >&2 ;;
            mock)    echo "(no cells run as mock under the current flags — every running cell is real)" >&2 ;;
            skipped) echo "(no cells are off — every matrix cell is in the current selection)" >&2 ;;
        esac
    fi
    # Footer: running cells (real + mock) headline; the off ones counted
    # separately as "other cells skipped". Independent of the display filter.
    printf -- '-- %d running cells: %d real, %d mock; %d other cells skipped\n' \
        "$((n_real + n_mock))" "$n_real" "$n_mock" "$n_skipped"
}

# Filter MAIN_PATHS in-place against a connection-type. Each path is
# classified by its connector segment (4th component under test/db/):
#
#   * Paths at or below the connector level (test/db/<db>/<version>/<connector>/…)
#     are kept iff the connector matches the requested type.
#   * Paths above the connector level (test/, test/db/<db>/,
#     test/db/<db>/<version>/) are *expanded* to their connector
#     children, then filtered.
#   * `<db>/types.negative/` paths are dropped under any non-all
#     filter — they're dialect-level compile-time checks, not tied to
#     a connector.
#
# Reads (globals): MAIN_PATHS[], WASM_CONNECTOR_NAMES[],
#                  NATIVE_CONNECTOR_NAMES[].
# Writes (globals): MAIN_PATHS[] (replaced with the filtered set).
# Returns 0 if the filtered set is non-empty, 2 otherwise (caller
# typically prints a context-specific error then exits).
#
# No-op when kind == "all".
apply_connection_type_filter() {
    local kind="$1"
    [ "$kind" = "all" ] && return 0
    local filtered=() p rel parts cn cp cn_cp
    for p in "${MAIN_PATHS[@]}"; do
        rel="${p#test/db/}"
        rel="${rel%/}"
        IFS='/' read -ra parts <<< "$rel"
        if [ "${parts[1]:-}" = "types.negative" ]; then
            continue
        fi
        # Below the connector level (< 3 segments) → broad path: walk
        # every connector and keep the ones whose path starts with
        # this prefix AND match the type.
        if [ "${#parts[@]}" -lt 3 ]; then
            while IFS= read -r cp; do
                cn_cp="${cp%/}"; cn_cp="${cn_cp##*/}"
                if _connector_matches_kind "$cn_cp" "$kind"; then
                    case "$cp" in
                        "$p"*) filtered+=("$cp") ;;
                    esac
                fi
            done < <(list_all_connector_paths)
            continue
        fi
        cn="${parts[2]}"
        _connector_matches_kind "$cn" "$kind" && filtered+=("$p")
    done
    MAIN_PATHS=("${filtered[@]}")
    [ "${#MAIN_PATHS[@]}" -eq 0 ] && return 2
    return 0
}

# Emit newline-separated paths for the `--run-versions newest` filter — one
# `<db>/newest/` plus the dialect-agnostic `<db>/types.negative/` per
# database under `test/db/`. Different from `--docker newest`
# (which only flips the real/mock gate on docker-backed cells): this
# narrows which TEST FILES the runner visits at all. Used by `tests`
# and `tests <coord>` to keep coverage runs short by skipping the
# older-version cells whose coverage is already produced by the
# matching newest cell.
expand_newest_paths() {
    local db_dir db
    for db_dir in test/db/*/; do
        [ -d "$db_dir" ] || continue
        db=${db_dir%/}
        db=${db##*/}
        if [ -d "${db_dir}newest" ]; then
            printf '%s\n' "${db_dir}newest/"
        fi
        if [ -d "${db_dir}types.negative" ]; then
            printf '%s\n' "${db_dir}types.negative/"
        fi
    done
}

# The query-runner tests with a WASM engine. They are outside the cells, so the
# sequential WASM unit has to name them; a pass with WASM off skips them, so
# nothing runs twice. Run them with docker and native off: these files also hold
# tests of other runners, which the main pass runs.
wasm_runner_test_files() {
    grep -rlE "isRealDbEnabled\('[a-z]+', 'wasm'" test/runners test/environments | sort
}

# Keep only WASM_PATHS entries that pass through a `newest/` segment.
# Used by the `--run-versions newest` filter so the WASM phase
# skips e.g. `postgres/oldest/pglite/`.
filter_newest_wasm_paths() {
    local p
    for p in "${WASM_PATHS[@]}"; do
        case "$p" in
            */newest/*) printf '%s\n' "$p" ;;
        esac
    done
}

# Map the user-facing coverage format(s) to runner-specific flags.
# Echoes flags one per line so callers can `while IFS= read` them
# into an array. Errors go to stderr; return non-zero on unsupported
# formats so the caller can short-circuit.
#
# Args: <runtime> <format1> [<format2> ...]
#
# Bun (second-class for coverage — its V8 profile is collapsed to
# lcov.info before we ever see it, so column-level data is lost):
# native --coverage-reporter accepts repeated flags. Supported
# values are `text` (terminal) and `lcov` (file). `html` is
# synthesised by asking bun for lcov and post-processing the
# resulting lcov.info via test/lib/coverage/lcovToHtml.ts (lcov-parse +
# istanbul-reports). Any other format is vitest-only and triggers
# an error — the user must drop the format or pass --use-vitest.
#
# Vitest (the recommended path for coverage — V8-rich data, all
# reporters native via @vitest/coverage-v8): pass each format
# through as `--coverage.reporter=<name>`. Whatever vitest supports
# is supported here too; vitest validates the names.
coverage_runner_flags() {
    local runtime="$1"; shift
    case "$runtime" in
        bun)
            # `monocart` is the third "html-emitting" format alongside
            # the istanbul-html post-render. Both consume bun's
            # lcov.info, so the only extra step we ask bun for is
            # the lcov emission. The post-render itself happens in
            # finalize_report → render_coverage_monocart_bun.
            local emit_lcov=off
            local has_monocart=off
            local has_html=off
            for fmt in "$@"; do
                case "$fmt" in
                    text)
                        printf -- '--coverage-reporter=text\n' ;;
                    lcov)
                        emit_lcov=on ;;
                    html)
                        emit_lcov=on; has_html=on ;;
                    monocart)
                        emit_lcov=on; has_monocart=on ;;
                    *)
                        echo "coverage_runner_flags: bun does not support --coverage-format=$fmt — supported under bun: text|lcov|html|monocart (use --use-vitest for others)" >&2
                        return 1 ;;
                esac
            done
            # Both html and monocart write to
            # .test-report/coverage/index.html; one would clobber
            # the other. Force the user to pick. text + lcov stay
            # composable with either.
            if [ "$has_monocart" = "on" ] && [ "$has_html" = "on" ]; then
                echo "coverage_runner_flags: --coverage-format=monocart and =html both write to .test-report/coverage/index.html; pick one. (text and lcov can coexist with either.)" >&2
                return 1
            fi
            if [ "$emit_lcov" = "on" ]; then
                # Match vitest's `coverage.reportsDirectory` layout
                # (.test-report/coverage/) so both runners land
                # coverage artifacts under the same subdirectory —
                # only .test-report/index.html itself (vitest's
                # test-execution SPA) lives one level up.
                printf -- '--coverage-reporter=lcov\n'
                printf -- '--coverage-dir=./.test-report/coverage\n'
            fi ;;
        npm)
            # `monocart` under vitest swaps the coverage provider
            # entirely (vitest-monocart-coverage as a custom
            # provider, V8 raw data → MCR). It can't be combined
            # with other --coverage-format values because the V8
            # provider that emits istanbul-style reports isn't
            # running. Errors out instead of silently dropping the
            # other formats.
            local has_monocart=off
            for fmt in "$@"; do
                if [ "$fmt" = "monocart" ]; then has_monocart=on; break; fi
            done
            if [ "$has_monocart" = "on" ]; then
                if [ "$#" -gt 1 ]; then
                    echo "coverage_runner_flags: --coverage-format=monocart under vitest replaces the coverage provider — it can't be combined with other --coverage-format values. Pass monocart on its own; configure additional MCR reports in mcr.config.mjs." >&2
                    return 1
                fi
                printf -- '--coverage.provider=custom\n'
                printf -- '--coverage.customProviderModule=vitest-monocart-coverage\n'
            else
                for fmt in "$@"; do
                    printf -- '--coverage.reporter=%s\n' "$fmt"
                done
            fi ;;
        *)
            echo "coverage_runner_flags: unsupported runtime=$runtime" >&2
            return 1 ;;
    esac
}

# Map the user-facing test-execution report format(s) to runner-
# specific flags. Echoes flags one per line, mirroring
# coverage_runner_flags.
#
# Args: <runtime> <format1> [<format2> ...]
#
# Bun is single-valued for `--reporter` (the last value wins inside
# bun's parser, so passing two would silently lose one). We honour
# the first format and warn loudly that the rest were dropped — the
# user still gets an artifact, which matches the "warn-not-error
# when something usable remains" rule. Supported under bun:
#   junit  → bun's JUnit XML reporter, written to
#            .test-report/junit.xml. No browser viewer comes with
#            it; pair with --use-vitest if you want the html SPA.
#   dots   → terminal-only progress dots; produces no file.
# Any other value (notably `html`) is vitest-only and errors.
#
# The compact progress reporter is the one place the runners disagree
# on a format NAME (not just a flag spelling): bun calls it `dots`,
# vitest calls it `dot`. We accept either as a synonym and normalise to
# the active runner's real name, so the documented canonical `dot`
# works under bun and a `dots` carried over from bun works under vitest.
#
# Vitest accepts any number of `--reporter=<name>` flags and
# validates the names itself.
report_runner_flags() {
    local runtime="$1"; shift
    case "$runtime" in
        bun)
            if [ "$#" -eq 0 ]; then return 0; fi
            if [ "$#" -gt 1 ]; then
                echo "Warning: bun's --reporter is single-valued; keeping --report-format=$1 and dropping: ${*:2}" >&2
            fi
            case "$1" in
                junit)
                    printf -- '--reporter=junit\n'
                    printf -- '--reporter-outfile=./.test-report/junit.xml\n' ;;
                dot|dots)
                    # bun's reporter is `dots`; accept vitest's `dot`
                    # spelling as a synonym and normalise to bun's name.
                    printf -- '--reporter=dots\n' ;;
                *)
                    echo "report_runner_flags: bun does not support --report-format=$1 — supported under bun: junit|dot|dots (use --use-vitest for html and the rest)" >&2
                    return 1 ;;
            esac ;;
        npm)
            for fmt in "$@"; do
                case "$fmt" in
                    dots)
                        # vitest's reporter is `dot`; normalise bun's
                        # `dots` spelling so either name works here too.
                        printf -- '--reporter=dot\n' ;;
                    *)
                        printf -- '--reporter=%s\n' "$fmt" ;;
                esac
            done ;;
        *)
            echo "report_runner_flags: unsupported runtime=$runtime" >&2
            return 1 ;;
    esac
}

# Map the two runner-narrowing knobs (snapshot refresh + test-name
# filter) to runner-specific spelling, mirroring report_runner_flags /
# coverage_runner_flags. Echoes flags one per line; the test-name
# pattern's VALUE goes on its own line so it survives embedded spaces
# when the caller reads back with `IFS= read -r`.
#
# Args: <runtime> <update:on|off> <pattern>
#
# bun and vitest share the short forms (`-u`, `-t`) but diverge on the
# long ones — that divergence (plus npm's `-- --` pass-through dance) is
# exactly what these first-class flags hide:
#   snapshot refresh : bun `--update-snapshots`  | vitest `--update`
#   test-name filter : bun `--test-name-pattern` | vitest `--testNamePattern`
narrowing_runner_flags() {
    local runtime="$1" update="$2" pattern="$3"
    case "$runtime" in
        bun)
            [ "$update" = "on" ] && printf -- '--update-snapshots\n'
            if [ -n "$pattern" ]; then
                printf -- '--test-name-pattern\n'
                printf -- '%s\n' "$pattern"
            fi ;;
        npm)
            [ "$update" = "on" ] && printf -- '--update\n'
            if [ -n "$pattern" ]; then
                printf -- '--testNamePattern\n'
                printf -- '%s\n' "$pattern"
            fi ;;
        *)
            echo "narrowing_runner_flags: unsupported runtime=$runtime" >&2
            return 1 ;;
    esac
}

# The default coverage scope (`--coverage-scope library`) lives in bunfig.toml
# (`coveragePathIgnorePatterns`) for bun and in vitest.config.ts
# (`test.coverage.exclude`) for vitest, which both runners read natively. For
# the other scopes (`runners`, `mappers`, `all`), bun gets a generated bunfig
# (write_scoped_bunfig above) and vitest reads TS_SQL_QUERY_COVERAGE_SCOPE in
# vitest.config.ts.

# Wipe ./.test-report/ so previous artifacts don't contaminate the
# next run, then recreate it empty. All test-report output lives
# under this single root:
#   .test-report/index.html       — vitest test-execution SPA
#                                   (`--report-format=html`)
#   .test-report/junit.xml        — bun JUnit report
#                                   (`--report-format=junit`)
#   .test-report/coverage/        — coverage report (any format)
#                                   from either runner
# The legacy ./coverage/ is also wiped so an old checkout doesn't
# leak stale files into the new layout. We mkdir -p .test-report
# eagerly because bun's --reporter-outfile and --coverage-dir don't
# create parent directories themselves; vitest creates them, so the
# eager mkdir is purely for the bun path's benefit but is harmless
# under vitest. Idempotent.
clean_report_dir() {
    rm -rf .test-report coverage
    mkdir -p .test-report
}

# Append a "Round details" markdown block to $GITHUB_STEP_SUMMARY
# describing what the phase actually covered. Sits next to vitest's
# auto-injected summary (under npm) and our own bun summary block
# (under bun), so the Actions UI distinguishes back-to-back reports
# that look identical otherwise. Driven by the flags/paths the caller
# passes in — does not hard-code phase order.
#
# Args: <label> <mode> <runtime> <docker-env> <wasm-env> <native-env> <run-versions> <run-connectors>
#   <label>        free-form, e.g. "WASM phase", "Main phase", "Coverage run"
#   <mode>         "parallel" | "sequential"
#   <runtime>      "bun" | "npm" (for the runner line)
#   <docker/wasm/native-env>  the resolved per-kind real selection for this
#                  phase: `all` | `none` | `newest` | a comma cell-list.
#   <run-versions> participation version filter ("all" | "newest").
#   <run-connectors> participation connector filter ("all"|docker|wasm|native).
#
# Silently no-ops when $GITHUB_STEP_SUMMARY is unset (local runs).
emit_phase_legend() {
    local label="$1" mode="$2" runtime="$3" docker_env="$4" wasm_env="$5" native_env="$6" rv="$7" rc="$8"
    if [ -z "${GITHUB_STEP_SUMMARY:-}" ]; then return 0; fi
    local runner
    case "$runtime" in
        bun) runner='bun test' ;;
        npm) runner="vitest (${VITEST_RUNTIME:-node})" ;;
        *)   runner="$runtime" ;;
    esac
    {
        printf '### Round details\n\n'
        printf -- '- **Phase:** %s\n' "$label"
        printf -- '- **Runner:** %s\n' "$runner"
        printf -- '- **Mode:** %s\n' "$mode"
        printf -- '- **Runs (participation):** versions=%s, connectors=%s\n' "$rv" "$rc"
        printf -- '- **Real engine (per kind):** docker=%s, wasm=%s, native=%s\n' "$docker_env" "$wasm_env" "$native_env"
        printf '\n'
    } >> "$GITHUB_STEP_SUMMARY"
}

# Parse a captured bun-test log and append a markdown block to
# $GITHUB_STEP_SUMMARY that mirrors the auto-injected vitest
# `github-actions` reporter. Bun ships no equivalent reporter, so
# CI summaries would otherwise be empty on the bun job while the
# node matrix shows full per-phase numbers (`tests.sh --wasm`
# invokes the runner twice, so vitest emits two summary blocks).
# This keeps both runtimes visually symmetric in the Actions UI.
#
# Args: <phase-label> <captured-log-file>
#
# Silently no-ops when $GITHUB_STEP_SUMMARY is unset (local runs)
# or the log file is empty / missing.
emit_bun_github_summary() {
    local label="$1" logfile="$2"
    if [ -z "${GITHUB_STEP_SUMMARY:-}" ] || [ ! -s "$logfile" ]; then return 0; fi

    # bun's end-of-run summary looks like:
    #     N pass
    #     M fail
    #     K skip          (only when skips > 0)
    #     ...
    #   Ran T tests across F files. [D]
    local pass fail skip total files duration summary
    pass=$(grep -Eo '^[[:space:]]*[0-9]+ pass([[:space:]]|$)' "$logfile" | tail -1 | grep -Eo '[0-9]+' || true)
    fail=$(grep -Eo '^[[:space:]]*[0-9]+ fail([[:space:]]|$)' "$logfile" | tail -1 | grep -Eo '[0-9]+' || true)
    skip=$(grep -Eo '^[[:space:]]*[0-9]+ skip([[:space:]]|$)' "$logfile" | tail -1 | grep -Eo '[0-9]+' || true)
    summary=$(grep -E 'Ran [0-9]+ tests? across [0-9]+ files?' "$logfile" | tail -1)
    total=$(printf '%s' "$summary" | grep -Eo 'Ran [0-9]+' | grep -Eo '[0-9]+' || true)
    files=$(printf '%s' "$summary" | grep -Eo 'across [0-9]+' | grep -Eo '[0-9]+' || true)
    duration=$(printf '%s' "$summary" | grep -Eo '\[[^]]+\]' || true)

    local icon="✅"
    if [ "${fail:-0}" -gt 0 ]; then icon="❌"; fi
    local results="${icon} ${pass:-0} passes"
    if [ "${fail:-0}" -gt 0 ]; then results="${results} · ❌ ${fail} fails"; fi
    if [ -n "${skip:-}" ] && [ "$skip" -gt 0 ]; then results="${results} · ⏭️ ${skip} skipped"; fi
    results="${results} · ${total:-0} total"

    {
        printf '## Bun Test Report — %s\n\n' "$label"
        printf '### Summary\n\n'
        printf -- '- Test Files: %s %s total\n' "$icon" "${files:-0}"
        printf -- '- Test Results: %s\n' "$results"
        if [ -n "$duration" ]; then printf -- '- Duration: %s\n' "$duration"; fi
        printf '\n'
    } >> "$GITHUB_STEP_SUMMARY"
}

# Render .test-report/coverage/lcov.info → .test-report/coverage/
# (so it sits next to vitest's coverage output, same layout). Glue
# lives in test/lib/coverage/lcovToHtml.ts — runs UNDER BUN (not
# node) so the bun path stays bun-only. The file lives under test/
# rather than scripts/ so `validate:tests` typechecks its
# assumptions about LCOV and istanbul shapes. It wires lcov-parse
# and istanbul-reports (transitive via @vitest/coverage-v8); each
# does one job, our glue is only the format adapter.
#
# The lcov is already filtered by bun via bunfig.toml's
# coveragePathIgnorePatterns, so rendering reflects the project's
# coverage scope.
render_coverage_html_bun() {
    if [ ! -f .test-report/coverage/lcov.info ]; then
        echo "Warning: .test-report/coverage/lcov.info not produced; cannot render coverage HTML." >&2
        return 1
    fi
    bun test/lib/coverage/lcovToHtml.ts .test-report/coverage/lcov.info .test-report/coverage
}

# Render .test-report/coverage/lcov.info as monocart-coverage-reports
# under bun. Same pipeline shape as render_coverage_html_bun, but the
# entry point uses MCR (html-spa + console-summary) instead of plain
# istanbul-reports. Validation in coverage_runner_flags already
# guarantees this isn't called alongside the istanbul-html renderer
# (they'd both write index.html into the same dir).
render_coverage_monocart_bun() {
    if [ ! -f .test-report/coverage/lcov.info ]; then
        echo "Warning: .test-report/coverage/lcov.info not produced; cannot render monocart report." >&2
        return 1
    fi
    bun test/lib/coverage/lcovToMonocart.ts .test-report/coverage/lcov.info .test-report/coverage
}

# Open the most useful HTML report in the default browser. The two
# possible locations correspond to the two kinds of report and need
# DIFFERENT delivery mechanisms:
#
#   1. .test-report/index.html
#         — Vitest's test-execution SPA (from `--report-format=html`,
#           requires @vitest/ui). The page fetches metadata, which
#           browsers refuse to do under file://, so we serve it via
#           `bunx vite preview --outDir .test-report --open` (a
#           static-file server, NOT the interactive runner from
#           --ui). The command blocks until Ctrl+C.
#
#   2. .test-report/coverage/index.html
#         — Plain istanbul coverage report. Emitted by vitest when
#           `--coverage-format=html` is set without
#           `--report-format=html`, or by bun via our lcov-to-html
#           glue. It's static HTML and opens fine over file://, so
#           we hand it straight to the OS opener — no server.
#
# Preference: if (1) exists, use it (richest report). Otherwise
# fall back to (2).
#
# Used by `--open` (after a test run) and by `tests:reopen` (no test
# run, just open).
open_report_in_browser() {
    if [ -f .test-report/index.html ]; then
        echo "Serving .test-report/ via vite preview (Ctrl+C to stop)…" >&2
        bunx vite preview --outDir .test-report --open
        return $?
    fi
    if [ -f .test-report/coverage/index.html ]; then
        local target=".test-report/coverage/index.html"
        if command -v open >/dev/null 2>&1; then
            open "$target"
        elif command -v xdg-open >/dev/null 2>&1; then
            xdg-open "$target"
        elif command -v start >/dev/null 2>&1; then
            start "$target"
        else
            echo "No open/xdg-open/start on PATH — open $target manually." >&2
            return 1
        fi
        return 0
    fi
    echo "Error: no report at .test-report/index.html or .test-report/coverage/index.html. Generate it with --coverage --report-format=html (recommended) or --coverage --coverage-format=html first." >&2
    return 1
}

# Resolve the path set the runner will visit, plus the WASM subset for
# the two-phase split. Splits cleanly between the full-matrix flow
# (`COORDS` empty) and the focused flow (one or more coords).
#
# Reads (globals):
#   COORDS[]         — positional coord args from the caller (may be empty).
#   RUN_VERSIONS            — "all" | "newest".
#   FOCUSED          — "on" | "off". Set by the caller from `${#COORDS[@]}`.
#   WASM_PATHS[]     — the canonical WASM path list (defined above).
#
# Writes (globals):
#   MAIN_PATHS[]     — paths the main pass will run on. In full-matrix
#                      mode this is `(test/)` or the newest-only expansion;
#                      in focused mode it's the union of expanded coords.
#   WASM_LIST[]      — paths the optional WASM phase will run on
#                      (full-matrix mode only; ignored in focused mode
#                      where --wasm is a single-pass override).
#
# Exit codes:
#   0 on success. Non-zero (with an error to stderr) on:
#     * --run-versions newest matches no paths (full matrix or bare-db coord),
#     * a coord with `oldest` under --run-versions newest (explicit conflict),
#     * a glob/brace coord that matches nothing,
#     * a deep coord that doesn't exist on disk,
#     * a coord with characters outside the strict whitelist
#       (alphanumerics, `. _ / -`, and `{,} * ? [ ]`).
#
# Why the eval in the focused/expand branch: brace expansion only
# fires on tokens written literally in the source — running it on a
# variable's contents requires re-tokenisation. Glob expansion would
# work without eval, but routing both through a single eval keeps
# the cartesian-product semantics consistent for `{a,b}/*/c`. The
# whitelist guards the eval so a hostile coord (`; rm -rf /`) is
# rejected before any expansion runs.
resolve_main_paths() {
    WASM_LIST=("${WASM_PATHS[@]}")
    if [ "$FOCUSED" = "off" ]; then
        MAIN_PATHS=(test/)
        if [ "$RUN_VERSIONS" = "newest" ]; then
            MAIN_PATHS=()
            while IFS= read -r p; do MAIN_PATHS+=("$p"); done < <(expand_newest_paths)
            if [ "${#MAIN_PATHS[@]}" -eq 0 ]; then
                echo "Error: --run-versions newest matched no paths under test/db/. Add a <db>/newest/ folder or drop --run-versions newest." >&2
                return 2
            fi
            WASM_LIST=()
            while IFS= read -r p; do WASM_LIST+=("$p"); done < <(filter_newest_wasm_paths)
        fi
        return 0
    fi

    # Focused mode: classify, expand, filter each coord.
    #   bare-db : single segment (`postgres`).
    #   expand  : contains `*`, `?`, `[`, or `{` — glob and/or brace
    #             expansion. Both quoted (`'postgres/*/pg'`) and
    #             unquoted (`postgres/*/pg`) forms work; quoted braces
    #             (`'postgres/*/{pg,postgres}'`) are re-tokenised via
    #             the vetted eval so the same cartesian product runs
    #             either way.
    #   deep    : slash-separated literal (`postgres/newest/pg/file.test.ts`).
    MAIN_PATHS=()
    local coord shape matches added t i
    for coord in "${COORDS[@]}"; do
        case "$coord" in
            *[*?[{]*)       shape=expand ;;
            */*)            shape=deep ;;
            *)              shape=bare-db ;;
        esac
        # `runners[/…]` addresses the query-runner tests under test/runners/ and
        # `environments[/…]` the environment tests under test/environments/
        # (outside the cell matrix: no version tiers, so --run-versions does
        # not narrow them); every other coord is a matrix path under test/db/.
        local base="test/db/"
        case "$coord" in
            runners|runners/*|environments|environments/*) base="test/"; [ "$shape" = "bare-db" ] && shape=deep ;;
        esac
        if [ "$RUN_VERSIONS" = "newest" ]; then
            case "$coord" in
                */oldest|*/oldest/*)
                    echo "Error: --run-versions newest is incompatible with a coord pointing at oldest: $coord" >&2
                    return 2 ;;
            esac
            # A version folder named literally (a glob or brace is filtered below)
            if [ "$shape" != "bare-db" ] && [ "$base" = "test/db/" ]; then
                local coord_version="${coord#*/}"; coord_version="${coord_version%%/*}"
                case "$coord_version" in
                    newest|types.negative|*[*?[{},]*) ;;
                    *)
                        echo "Error: --run-versions newest is incompatible with a coord pointing at the version $coord_version: $coord" >&2
                        return 2 ;;
                esac
            fi
        fi
        case "$shape" in
            expand)
                if [[ "$coord" == *[!a-zA-Z0-9._/,*?{}\[\]-]* ]]; then
                    echo "Error: coord '$coord' contains a disallowed character. Allowed: alphanumerics, '. _ / -', and the pattern chars '{,} * ? [ ]'." >&2
                    return 2
                fi
                shopt -s nullglob
                # shellcheck disable=SC2294  # eval is intentional; input vetted above
                eval "matches=($base$coord)"
                shopt -u nullglob
                if [ "${#matches[@]}" -eq 0 ]; then
                    echo "Coordinate $coord matched no paths under test/db/" >&2
                    return 1
                fi
                MAIN_PATHS+=("${matches[@]}")
                ;;
            bare-db)
                if [ "$RUN_VERSIONS" = "newest" ]; then
                    added=0
                    for sub in newest types.negative; do
                        if [ -d "test/db/$coord/$sub" ]; then
                            MAIN_PATHS+=("test/db/$coord/$sub/")
                            added=1
                        fi
                    done
                    if [ "$added" -eq 0 ]; then
                        echo "Error: --run-versions newest matched no subfolders under test/db/$coord/ (looked for newest/ + types.negative/)." >&2
                        return 2
                    fi
                else
                    t="test/db/$coord"
                    if [ ! -e "$t" ]; then
                        echo "Coordinate not found: $coord (looked for $t)" >&2
                        return 1
                    fi
                    MAIN_PATHS+=("$t")
                fi
                ;;
            deep)
                t="$base$coord"
                if [ ! -e "$t" ]; then
                    echo "Coordinate not found: $coord (looked for $t)" >&2
                    return 1
                fi
                MAIN_PATHS+=("$t")
                ;;
        esac
    done

    # Final --run-versions newest pass: keep only newest + types.negative of what
    # a glob may have pulled in (bare-db was already scope-expanded above). The
    # query-runner tests have no version tiers.
    if [ "$RUN_VERSIONS" = "newest" ]; then
        local filtered=() rel sub
        for t in "${MAIN_PATHS[@]}"; do
            case "$t" in
                test/db/*/*)
                    rel="${t#test/db/*/}"
                    case "${rel%%/*}" in
                        newest|types.negative) filtered+=("$t") ;;
                    esac ;;
                test/db/*)
                    for sub in newest types.negative; do
                        [ -d "$t/$sub" ] && filtered+=("$t/$sub/")
                    done ;;
                *) filtered+=("$t") ;;
            esac
        done
        MAIN_PATHS=("${filtered[@]}")
        if [ "${#MAIN_PATHS[@]}" -eq 0 ]; then
            echo "Error: --run-versions newest left no paths to run for ${COORDS[*]}." >&2
            return 2
        fi
    fi

    # Append `/` for directory targets so the runner treats them as
    # path filters, not project-name filters. Idempotent: the bare-db +
    # --run-versions newest branch already appends a trailing slash, and a
    # double slash (`…/newest//`) breaks the single-`%/` strip in
    # list_cells_from_main_paths / list_files_from_main_paths.
    for i in "${!MAIN_PATHS[@]}"; do
        case "${MAIN_PATHS[$i]}" in
            */) ;;
            *) if [ -d "${MAIN_PATHS[$i]}" ]; then MAIN_PATHS[$i]="${MAIN_PATHS[$i]}/"; fi ;;
        esac
    done
}

# Fill in runtime-aware defaults for the report/coverage format arrays
# when the user enabled the flag but didn't pin a format. Also injects
# `default` alongside `html` under vitest so the user isn't left
# staring at a frozen prompt during the SPA boot (vitest's html
# reporter prints only a single line on completion).
#
# Reads (globals): REPORT, COVERAGE, runtime
# Reads/Writes (globals): REPORT_FORMAT[], COVERAGE_FORMAT[]
#
# The choice of default depends on runtime because bun and vitest
# don't share a usable format:
#   * Vitest's html reporter is the SPA viewer (the recommended
#     path's default).
#   * Bun can't emit html for test-execution — junit is the only
#     file artifact it produces, so that's bun's default.
# The user can always override with --report-format / --coverage-format;
# the helpers `report_runner_flags` and `coverage_runner_flags`
# validate per runtime and error if an unsupported format is asked
# for.
resolve_runner_format_defaults() {
    if [ "$REPORT" = "on" ] && [ "${#REPORT_FORMAT[@]}" -eq 0 ]; then
        if [ "$runtime" = "bun" ]; then
            REPORT_FORMAT=("junit")
        else
            REPORT_FORMAT=("html")
        fi
    fi
    if [ "$COVERAGE" = "on" ] && [ "${#COVERAGE_FORMAT[@]}" -eq 0 ]; then
        COVERAGE_FORMAT=("html")
    fi
    # Inject `default` when vitest's only reporter is `html` (which is
    # silent during the SPA boot). Bun reporters all print to the
    # terminal natively, so the injection is vitest-only.
    if [ "$REPORT" = "on" ] && [ "$runtime" = "npm" ]; then
        local fmt has_terminal_reporter=off
        for fmt in "${REPORT_FORMAT[@]}"; do
            case "$fmt" in
                html) ;;
                *) has_terminal_reporter=on; break ;;
            esac
        done
        if [ "$has_terminal_reporter" = "off" ]; then
            REPORT_FORMAT=("default" "${REPORT_FORMAT[@]}")
        fi
    fi
}

# Validate --open against the resolved REPORT/COVERAGE state. --open
# needs html among the requested formats AND at least one of --report
# / --coverage actually on, otherwise there's nothing to open. The
# `monocart` value also satisfies --open because it writes its own
# index.html (MCR html-spa under bun, MCR v8 SPA under vitest).
#
# Reads (globals): OPEN_AFTER, REPORT, COVERAGE, REPORT_FORMAT[],
#                  COVERAGE_FORMAT[], runtime
# No writes.
# Exit codes: 0 on valid combo or --open=off; 2 on misconfiguration
# (with a runtime-aware error message to stderr).
validate_open_request() {
    if [ "$OPEN_AFTER" != "on" ]; then return 0; fi
    if [ "$REPORT" = "off" ] && [ "$COVERAGE" = "off" ]; then
        echo "Error: --open requires --report or --coverage." >&2
        return 2
    fi
    local fmt has_html=off
    if [ "$REPORT" = "on" ]; then
        for fmt in "${REPORT_FORMAT[@]}"; do
            if [ "$fmt" = "html" ]; then has_html=on; break; fi
        done
    fi
    if [ "$has_html" = "off" ] && [ "$COVERAGE" = "on" ]; then
        for fmt in "${COVERAGE_FORMAT[@]}"; do
            case "$fmt" in
                html|monocart) has_html=on; break ;;
            esac
        done
    fi
    if [ "$has_html" = "off" ]; then
        if [ "$runtime" = "bun" ]; then
            echo "Error: --open requires html among the requested formats. Under bun, html is only available for coverage — pass --coverage-format=html (or =monocart), or add --use-vitest for the html test-execution SPA." >&2
        else
            echo "Error: --open requires html among the requested formats — pass --report-format=html, --coverage-format=html, or --coverage-format=monocart." >&2
        fi
        return 2
    fi
    return 0
}

# One entry point used by tests.sh
# after a successful run. Two things happen here:
#
#   1. Bun coverage post-render: when bun emitted lcov and html was
#      among the requested COVERAGE formats, we run lcovToHtml.ts
#      so .test-report/coverage/index.html exists. Vitest writes
#      its own HTML natively, so this is a no-op there.
#
#   2. Optional browser open: when --open is on, hand off to
#      open_report_in_browser (which picks vitest's test-exec SPA
#      via vite preview if present, else the plain static coverage
#      report via file://).
#
# Args: <runtime> <open_after> <coverage_format1> [<coverage_format2> ...]
finalize_report() {
    local runtime="$1" open_after="$2"
    shift 2
    local has_html_coverage=off
    local has_monocart_coverage=off
    for fmt in "$@"; do
        case "$fmt" in
            html)     has_html_coverage=on ;;
            monocart) has_monocart_coverage=on ;;
        esac
    done
    # Bun post-render: the two html-producing formats run their own
    # converters against the lcov.info bun emitted. Validation in
    # coverage_runner_flags guarantees they're mutually exclusive,
    # so at most one of these branches executes per run.
    if [ "$runtime" = "bun" ] && [ "$has_html_coverage" = "on" ]; then
        render_coverage_html_bun || return 1
    fi
    if [ "$runtime" = "bun" ] && [ "$has_monocart_coverage" = "on" ]; then
        render_coverage_monocart_bun || return 1
    fi
    if [ "$open_after" = "on" ]; then
        open_report_in_browser || return 1
    fi
}
