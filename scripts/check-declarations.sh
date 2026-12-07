#!/bin/bash
# Compile the declarations of dist/ (what `build` emits) as a project of a user compiles them, with the tsc of the
# typescript package (tsgo, the compiler of the users). The root tsconfig.json has skipLibCheck, so nothing else checks
# the published .d.ts as a user without it sees them. See `check-declarations --help`.

print_help() {
    cat <<'EOF'
Usage:
  check-declarations [<dist folder>]   (default: dist)

Compiles every .d.ts of the folder as a project of a user, without skipLibCheck,
without the DOM and without Temporal in its lib (es2023 only, types: []), in
three configurations:
  strict          strict: true
  not strict      strict: false
  strictest       strict, exactOptionalPropertyTypes, noUncheckedIndexedAccess

It fails on any error in a file that isn't of a driver's package. The one
exception is PGlite: the declarations of @electric-sql/pglite need the DOM
(Blob, File, URL, IDBDatabase) and Emscripten, so a user of the path of PGlite
without skipLibCheck needs dom in its lib; those errors are of PGlite, not of
the declarations of ts-sql-query, and are ignored.

Run by `build` after it emits dist/.
EOF
}

case "$1" in
    -h|--help) print_help; exit 0 ;;
esac

root="$(cd "$(dirname "$0")/.." && pwd)"
dist="$(cd "${1:-$root/dist}" && pwd)" || exit 1
tsc="$root/node_modules/.bin/tsc"

work="$(mktemp -d "${TMPDIR:-/tmp}/ts-sql-query-declarations-XXXXXX")"
trap 'rm -rf "$work"' EXIT
echo '{ "type": "module" }' > "$work/package.json"
ln -s "$dist" "$work/dist"
ln -s "$root/node_modules" "$work/node_modules"

base='"noEmit": true, "module": "node20", "target": "es2023", "lib": ["es2023"], "types": [], "skipLibCheck": false'
configs=(
    "strict|$base, \"strict\": true"
    "not strict|$base, \"strict\": false"
    "strictest|$base, \"strict\": true, \"exactOptionalPropertyTypes\": true, \"noUncheckedIndexedAccess\": true"
)

failed=0
for config in "${configs[@]}"; do
    name="${config%%|*}"
    options="${config#*|}"
    file="$work/tsconfig.$(echo "$name" | tr ' ' '-').json"
    echo "{ \"compilerOptions\": { $options }, \"include\": [\"dist/**/*.d.ts\"] }" > "$file"
    output="$("$tsc" -p "$file" 2>&1)"
    status=$?
    errors="$(echo "$output" | grep -E 'error TS[0-9]+' | grep -v 'node_modules/@electric-sql/pglite/')"
    if [ $status -ne 0 ] && ! echo "$output" | grep -qE 'error TS[0-9]+'; then
        # The compiler failed without a diagnostic: it didn't run
        echo ">>> check-declarations — $name: the compiler failed"
        echo "$output"
        failed=1
    elif [ -n "$errors" ]; then
        echo ">>> check-declarations — $name: errors"
        echo "$errors"
        failed=1
    else
        echo ">>> check-declarations — $name: OK"
    fi
done
exit $failed
