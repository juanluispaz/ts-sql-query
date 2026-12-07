#!/bin/bash
# Measure the cost of the compiler: tsc --extendedDiagnostics with one checker on
# src/ and on a set of cells of the test/ matrix, one line per program, compared
# with a saved baseline. The programs are built exactly like the slices of
# scripts/validate-tests.sh (scripts/_slice-configs.sh), so a figure here is the cost
# of the slice validate:tests checks for the same coordinate.
#
# One checker (--checkers 1): with several, the number of types depends on how
# the files fall among the checkers (test/BENCHMARKS.md), so only one checker
# gives Types and Instantiations that are exact and repeatable.
#
# tsc is tsgo, the TypeScript 7 binary of node_modules/.bin (the compiler the
# library is built with and its users compile with), never tsrs: tsrs writes
# no trace and counts other Types, so a baseline
# is of one compiler and one version, which the baseline keeps next to it.

set -e

cd "$(dirname "$0")/.."

print_usage() {
    cat <<'USAGE'
measure:compiler — the cost of the compiler (types, instantiations, memory, time)

  measure:compiler [<coord>…] [--save-baseline] [--label <x>]
  measure:compiler --trace <coord>

  HEAVY JOB: each program is a tsc run (the default set takes ~1 min). Run it
  alone: never next to another tsc, a tests run, the audit, the index or the
  bench (CLAUDE.md, "ONE HEAVY JOB AT A TIME").

  Each program runs `tsc --noEmit --extendedDiagnostics --checkers 1` and prints
  one line: Types, Instantiations, Memory used, Check time and the number of
  errors (the first 3 error lines below the line, when there are errors).

  Without coords it measures:
    src                          the library alone: the root tsconfig.json without
                                 src/undistributed/statementConformance.ts
    conformance                  that file and what it imports: the cost of the
                                 types of the statements, which it instantiates in
                                 every state (a canary of their changes)
    postgres/newest/pg  mysql/newest/mysql2  mariadb/newest/mariadb
    sqlite/newest/bun_sqlite  sqlserver/newest/mssql  oracle/newest/oracledb
    postgres/types.negative      the shared files of postgres, no cell

  <coord> = src | conformance | runners | <db>[/<version>[/<connector>[/<file>]]]
    Same vocabulary as validate:tests (glob and brace expansion, quoted or
    not); each cell (database, version, connector) is one program, built like
    the slice validate:tests checks for that cell.

  Options:
    --save-baseline   save the figures in .measure/baseline.txt (git-ignored),
                      replacing the line of each program measured, and the
                      version of the compiler in .measure/baseline.compiler.
    --label <x>       also keep this run in .measure/<x>.txt (e.g. before/after).
    --trace <coord>   measure one program with --generateTrace into
                      .measure/trace/ (git-ignored) and say what to read there.
    -h, --help        this help.

  A normal run compares each program with its line of the baseline, when there
  is one: the difference in % of Types, Instantiations and Memory used.

  What decides: Types and Instantiations (exact with one checker). Memory used
  moves little; Check time is noise of about ±3 %. Measure before and after a
  change of public types or of the types that walk projections.

  Under npm the arguments ride behind the `--` separator:
    npm run measure:compiler -- postgres/types.negative
USAGE
}

COORDS=()
SAVE_BASELINE=0
LABEL=""
TRACE=""
while [ $# -gt 0 ]; do
    case "$1" in
        -h|--help) print_usage; exit 0 ;;
        --save-baseline) SAVE_BASELINE=1 ;;
        --label)
            [ -n "${2:-}" ] || { echo "Error: --label needs a value." >&2; exit 2; }
            LABEL="$2"; shift ;;
        --trace)
            [ -n "${2:-}" ] || { echo "Error: --trace needs a coord." >&2; exit 2; }
            TRACE="$2"; shift ;;
        -*) echo "Error: unknown option '$1'; see --help." >&2; exit 2 ;;
        *) COORDS+=("$1") ;;
    esac
    shift
done

if [ -n "$TRACE" ] && [ "${#COORDS[@]}" -gt 0 ]; then
    echo "Error: --trace takes its own coord; don't add others." >&2
    exit 2
fi
if [ -n "$TRACE" ] && [ "$SAVE_BASELINE" -eq 1 ]; then
    echo "Error: --trace and --save-baseline don't go together (a trace slows the compiler)." >&2
    exit 2
fi
case "$LABEL" in
    */*|baseline) echo "Error: --label '$LABEL' is not a valid name." >&2; exit 2 ;;
esac

TSC=node_modules/.bin/tsc
if [ ! -x "$TSC" ]; then
    echo "Error: $TSC not found; run bun install (or npm install) first." >&2
    exit 1
fi

MEASURE_DIR=.measure
BASELINE="$MEASURE_DIR/baseline.txt"
BASELINE_COMPILER="$MEASURE_DIR/baseline.compiler"
COMPILER_VERSION=$("$TSC" --version)
mkdir -p "$MEASURE_DIR"
WORK=$(mktemp -d "${TMPDIR:-/tmp}/measure-compiler.XXXXXX")
# Generated configs live in test/ (where `extends: ./tsconfig.json` resolves);
# their pattern is git-ignored and they go away even on failure or interrupt.
trap 'rm -f test/tsconfig.measure.*.generated.json; rm -rf "$WORK"' EXIT

if [ -n "$TRACE" ]; then
    COORDS=("$TRACE")
elif [ "${#COORDS[@]}" -eq 0 ]; then
    COORDS=(src conformance postgres/newest/pg mysql/newest/mysql2 mariadb/newest/mariadb sqlite/newest/bun_sqlite
        sqlserver/newest/mssql oracle/newest/oracledb postgres/types.negative)
fi

# ---- programs: one per (database, connector), as in scripts/validate-tests.sh
# Each program is a name and a list of includes (relative to test/); `src` and
# `conformance` extend the root tsconfig.json (write_config). Parallel indexed arrays: bash 3.2 has no `declare -A`.
prog_names=()
prog_includes=()

add_program() {
    local name="$1" include="$2" i
    for i in "${!prog_names[@]}"; do
        if [ "${prog_names[$i]}" = "$name" ]; then
            if [ -n "$include" ]; then
                case "${prog_includes[$i]}" in
                    *"$include"$'\n'*) ;;
                    *) prog_includes[$i]="${prog_includes[$i]}$include"$'\n' ;;
                esac
            fi
            return
        fi
    done
    prog_names+=("$name")
    if [ -n "$include" ]; then prog_includes+=("$include"$'\n'); else prog_includes+=(""); fi
}

add_path() {
    local path="$1" rest db tail label include
    rest="${path#test/db/}"
    db="${rest%%/*}"
    tail="${rest#*/}"
    case "$tail" in
        types.negative|types.negative/*) label="types.negative"; include="" ;;
        domain|domain/*) label="domain"; include="" ;;
        */*)
            label="${tail#*/}"; label="${tail%%/*}/${label%%/*}"
            if [ -d "$path" ]; then include="db/$db/${tail%/}/**/*.ts"; else include="db/$db/$tail"; fi ;;
        *)
            echo "Error: coord path '$path' names a version folder with no connector; add one (e.g. $rest/<connector>)." >&2
            exit 2 ;;
    esac
    add_program "$db/$label" "$include"
}

for coord in "${COORDS[@]}"; do
    if [ "$coord" = "src" ] || [ "$coord" = "conformance" ]; then add_program "$coord" ""; continue; fi
    if [ "$coord" = "runners" ] || [ "$coord" = "environments" ]; then add_program runners ""; continue; fi
    case "$coord" in
        *[*?[{]*)
            if [[ "$coord" == *[!a-zA-Z0-9._/,*?{}\[\]-]* ]]; then
                echo "Error: coord '$coord' contains a disallowed character." >&2
                exit 2
            fi
            shopt -s nullglob
            # shellcheck disable=SC2294  # eval is intentional; input vetted above
            eval "hits=(test/db/$coord)"
            shopt -u nullglob
            if [ "${#hits[@]}" -eq 0 ]; then echo "Coordinate $coord matched no paths under test/db/" >&2; exit 1; fi
            for hit in "${hits[@]}"; do add_path "$hit"; done ;;
        */*)
            if [ ! -e "test/db/$coord" ]; then echo "Coordinate $coord matched no paths under test/db/" >&2; exit 1; fi
            add_path "test/db/$coord" ;;
        *)
            if [ ! -d "test/db/$coord" ]; then echo "Coordinate $coord matched no paths under test/db/" >&2; exit 1; fi
            while IFS= read -r hit; do add_path "$hit"; done \
                < <(find "test/db/$coord" -mindepth 2 -maxdepth 2 -type d | sort) ;;
    esac
done

if [ -n "$TRACE" ] && [ "${#prog_names[@]}" -ne 1 ]; then
    echo "Error: --trace '$TRACE' selects ${#prog_names[@]} programs; name a single cell." >&2
    exit 2
fi

# shellcheck source=scripts/_slice-configs.sh
. scripts/_slice-configs.sh

# write_library_config <cfg> <members>: a program of the library alone, with
# the options of the root tsconfig.json and the members given (include, exclude…).
write_library_config() {
    cat > "$1" <<EOF
{
    "extends": "../tsconfig.json",
    $2
}
EOF
}

# Writes the config of a program and prints its path: the same config as the
# slice of scripts/validate-tests.sh for that coordinate.
write_config() {
    local name="$1" includes="$2" cfg line
    local extra=()
    cfg="test/tsconfig.measure.$(echo "$name" | tr '/' '.').generated.json"
    if [ "$name" = "src" ]; then
        write_library_config "$cfg" '"include": ["../src/**/*"],
    '"$CONFORMANCE_EXCLUDE"
    elif [ "$name" = "conformance" ]; then
        # The bun-types that the Bun query runners of src reference, which the
        # modules this file imports use without referencing them (TextEncoder)
        write_library_config "$cfg" '"compilerOptions": { "types": ["bun-types"] },
    "include": ["../src/undistributed/statementConformance.ts"]'
    elif [ "$name" = "runners" ]; then
        write_runners_slice_config "$cfg"
    else
        while IFS= read -r line; do
            [ -n "$line" ] && extra+=("$line")
        done <<< "$includes"
        write_cell_slice_config "$cfg" "${name%%/*}" "${extra[@]}"
    fi
    echo "$cfg"
}

# value <log> <key>: the number after "<key>:" in the diagnostics (K and s dropped).
value() {
    grep -E "^$2:" "$1" | head -1 | sed -E 's/^[^:]*:[[:space:]]*//; s/[Ks]$//' | tr -d ' '
}

# baseline_of <name>: "types insts mem" of the baseline, or nothing.
baseline_of() {
    [ -f "$BASELINE" ] || return 0
    awk -v n="$1" '$1 == n { print $2, $3, $4; exit }' "$BASELINE"
}

pct() {
    awk -v a="$1" -v b="$2" 'BEGIN { if (b == "" || b == 0 || a == "") { print "-"; exit } d = (a - b) * 100 / b; printf "%+.2f%%", d }'
}

RESULTS="$WORK/results.txt"
: > "$RESULTS"
has_baseline=0
[ -f "$BASELINE" ] && [ "$SAVE_BASELINE" -eq 0 ] && [ -z "$TRACE" ] && has_baseline=1

if [ "$has_baseline" -eq 1 ]; then
    baseline_compiler=$(cat "$BASELINE_COMPILER" 2>/dev/null || echo "an unknown compiler")
    if [ "$baseline_compiler" != "$COMPILER_VERSION" ]; then
        echo "Warning: the baseline is of $baseline_compiler and this run of $COMPILER_VERSION; the Δ compares two compilers, not a change of the code." >&2
    fi
    # Δ is two bytes and printf pads bytes: one more of width in its columns
    printf '%-28s %6s %10s %9s %14s %9s %10s %9s %9s\n' program errors Types ΔTypes Instantiations ΔInst Memory\(K\) ΔMem Check\(s\)
else
    printf '%-28s %6s %10s %14s %10s %9s\n' program errors Types Instantiations Memory\(K\) Check\(s\)
fi

status=0
for i in "${!prog_names[@]}"; do
    name="${prog_names[$i]}"
    log="$WORK/$i.log"
    args=(--noEmit --extendedDiagnostics --checkers 1)
    if [ -n "$TRACE" ]; then
        rm -rf "$MEASURE_DIR/trace"
        args+=(--generateTrace "$MEASURE_DIR/trace")
    fi
    cfg=$(write_config "$name" "${prog_includes[$i]}")
    "$TSC" -p "$cfg" "${args[@]}" > "$log" 2>&1 || true
    rm -f "$cfg"
    types=$(value "$log" Types)
    insts=$(value "$log" Instantiations)
    mem=$(value "$log" "Memory used")
    check=$(value "$log" "Check time")
    errors=$(grep -c 'error TS' "$log" || true)
    if [ -z "$types" ]; then
        errors="fail"
        status=1
    elif [ "$errors" -gt 0 ]; then
        status=1
    fi
    if [ "$has_baseline" -eq 1 ]; then
        read -r bt bi bm <<< "$(baseline_of "$name")"
        printf '%-28s %6s %10s %8s %14s %8s %10s %8s %9s\n' "$name" "$errors" "${types:--}" "$(pct "$types" "$bt")" \
            "${insts:--}" "$(pct "$insts" "$bi")" "${mem:--}" "$(pct "$mem" "$bm")" "${check:--}"
    else
        printf '%-28s %6s %10s %14s %10s %9s\n' "$name" "$errors" "${types:--}" "${insts:--}" "${mem:--}" "${check:--}"
    fi
    if [ "$errors" = "fail" ]; then
        tail -3 "$log" | sed 's/^/    | /'
    elif [ "$errors" -gt 0 ]; then
        grep 'error TS' "$log" | head -3 | sed 's/^/    | /'
    fi
    if [ -n "$types" ]; then
        echo "$name $types $insts $mem $check $errors" >> "$RESULTS"
    fi
done

if [ "$SAVE_BASELINE" -eq 1 ]; then
    merged="$WORK/baseline.new"
    : > "$merged"
    # The lines of another compiler don't stay next to these: a baseline is of one compiler.
    if [ -f "$BASELINE" ] && [ "$(cat "$BASELINE_COMPILER" 2>/dev/null)" = "$COMPILER_VERSION" ]; then
        awk 'NR == FNR { seen[$1] = 1; next } !($1 in seen)' "$RESULTS" "$BASELINE" >> "$merged"
    fi
    cat "$RESULTS" >> "$merged"
    mv "$merged" "$BASELINE"
    echo "$COMPILER_VERSION" > "$BASELINE_COMPILER"
    echo ""
    echo "Baseline saved in $BASELINE ($(wc -l < "$RESULTS" | tr -d ' ') program(s); columns: program types instantiations memoryK checkS errors)."
fi
if [ -n "$LABEL" ]; then
    cp "$RESULTS" "$MEASURE_DIR/$LABEL.txt"
    echo "Run kept in $MEASURE_DIR/$LABEL.txt."
fi
if [ "$has_baseline" -eq 0 ] && [ "$SAVE_BASELINE" -eq 0 ] && [ -z "$TRACE" ]; then
    echo ""
    echo "No baseline in $BASELINE: --save-baseline to save one."
fi
if [ -n "$TRACE" ]; then
    cat <<EOF

Trace written in $MEASURE_DIR/trace/ (a trace slows the compiler: its times aren't comparable with a normal run).
What to read there:
  - types_0.json: every type the checker built (one file per checker; one checker here),
    each with its symbolName and firstDeclaration; the declarations with the most types
    are what multiplies (the top ones follow).
  - trace.json: the timeline of the check; open it in https://ui.perfetto.dev and look
    for the long checkSourceFile / checkExpression / structuredTypeRelatedTo slices,
    whose args name the file and the position.
  - legend.json: which config and checker each file belongs to.
EOF
    if command -v python3 > /dev/null 2>&1 && [ -f "$MEASURE_DIR/trace/types_0.json" ]; then
        echo ""
        echo "Declarations with the most types (count, symbol, file:line):"
        python3 -I - "$MEASURE_DIR/trace/types_0.json" "$PWD/" <<'PY'
import collections, json, sys
types = json.load(open(sys.argv[1]))
count = collections.Counter()
for t in types:
    d = t.get('firstDeclaration')
    if t.get('symbolName') and d:
        # tsc writes the paths in lower case on a case-insensitive file system
        path = d.get('path', '')
        if path.lower().startswith(sys.argv[2].lower()):
            path = path[len(sys.argv[2]):]
        count[(t['symbolName'], path, d.get('start', {}).get('line'))] += 1
for (name, path, line), n in count.most_common(15):
    print(f'  {n:8d}  {name}  {path}:{line}')
PY
    fi
fi
exit "$status"
