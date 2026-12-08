#!/bin/bash
# Compile the declarations of dist/ (what `build` emits) as a project of a user compiles them, with the tsc of the
# typescript package (tsgo, the compiler of the users). The root tsconfig.json has skipLibCheck, so nothing else checks
# the published .d.ts as a user without it sees them. See `check-declarations --help`.

print_help() {
    cat <<'EOF'
Usage:
  check-declarations [<dist folder>]   (default: dist)

Compiles the declarations of the folder as a project of a user, without
skipLibCheck, without the DOM and without Temporal in its lib (es2023 only,
types: []), in three configurations:
  strict          strict: true
  not strict      strict: false
  strictest       strict, exactOptionalPropertyTypes, noUncheckedIndexedAccess

In four projects:
  every file      every .d.ts of the folder, with the packages of the
                  repository (also what only __UNSUPPORTED__ reaches)
  consumer        a project that imports every public path by the name of
                  the package, from the package npm packs of the folder with
                  the package.json that is published, installed in its
                  node_modules next to the drivers of the repository: the
                  map of exports, its types and the files of the package;
                  and an object of the user with every member of a context
                  but the mark of the library isn't one
  only bun-types  the same package with bun-types installed and not
                  @types/bun, importing the paths of Bun: their
                  declarations must load the types of Bun, and, also
                  compiled with skipLibCheck, which hides an error of a
                  .d.ts, the parameter of the constructor of each runner
                  must be a type of Bun, not any; no runner of Bun found
                  is a failure
  no driver       the same package alone in node_modules, with no driver
                  nor its types installed, importing the paths that aren't
                  of a driver (ts-sql-query, ts-sql-query/postgresql…)

It fails on any error in a file that isn't of a driver's package. Two drivers
are exceptions, whose declarations need the libraries of a browser: those of
@electric-sql/pglite need the DOM (Blob, File, URL, IDBDatabase) and Emscripten,
and those of @sqlite.org/sqlite-wasm need Worker and WebAssembly, so a user of
the path of PGlite or of sqlite-wasm without skipLibCheck needs dom (or
webworker) in its lib; those errors are of the driver, not of the declarations
of ts-sql-query, and are ignored.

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

common='"noEmit": true, "module": "node20", "target": "es2023", "lib": ["es2023"], "types": []'
base="$common, \"skipLibCheck\": false"
configs=(
    "strict|$base, \"strict\": true"
    "not strict|$base, \"strict\": false"
    "strictest|$base, \"strict\": true, \"exactOptionalPropertyTypes\": true, \"noUncheckedIndexedAccess\": true"
)

failed=0

# Compiles the project of a folder in each configuration, and in the extra ones given:
# check <folder> <title> <include, as JSON> [<name|options>…]
check() {
    local folder="$1" title="$2" include="$3"
    shift 3
    for config in "${configs[@]}" "$@"; do
        local name="${config%%|*}"
        local options="${config#*|}"
        local file="$folder/tsconfig.$(echo "$name" | tr ' ' '-').json"
        echo "{ \"compilerOptions\": { $options }, \"include\": $include }" > "$file"
        local output status errors
        output="$("$tsc" -p "$file" 2>&1)"
        status=$?
        # An error is ignored only when its file (the start of the line, before its position) is of one of those drivers:
        # an error of a .d.ts of ts-sql-query whose message cites a type of them is still an error
        errors="$(echo "$output" | grep -E 'error TS[0-9]+' | grep -v -E '^[^ (]*node_modules/(@electric-sql/pglite|@sqlite\.org/sqlite-wasm)/')"
        if [ $status -ne 0 ] && ! echo "$output" | grep -qE 'error TS[0-9]+'; then
            # The compiler failed without a diagnostic: it didn't run
            echo ">>> check-declarations — $title, $name: the compiler failed"
            echo "$output"
            failed=1
        elif [ -n "$errors" ]; then
            echo ">>> check-declarations — $title, $name: errors"
            echo "$errors"
            failed=1
        else
            echo ">>> check-declarations — $title, $name: OK"
        fi
    done
}

# Every .d.ts of the folder, with the packages of the repository
mkdir "$work/all"
echo '{ "type": "module" }' > "$work/all/package.json"
ln -s "$dist" "$work/all/dist"
ln -s "$root/node_modules" "$work/all/node_modules"
check "$work/all" "every file" '["dist/**/*.d.ts"]'

# The package as npm publishes it: the folder with the package.json of the publication, packed by npm (its `files`)
mkdir -p "$work/package" "$work/packed" "$work/installed"
cp -R "$dist/." "$work/package/"
(cd "$root" && node scripts/write-dist-package-json.mjs "$work/package") || { echo ">>> check-declarations: the package.json of the publication could not be written"; exit 1; }
tarball="$(cd "$work/package" && npm pack --ignore-scripts --silent --pack-destination "$work/packed" 2>/dev/null | tail -1)"
if [ -z "$tarball" ] || [ ! -f "$work/packed/$tarball" ]; then
    echo ">>> check-declarations: npm pack failed"
    exit 1
fi
tar -xzf "$work/packed/$tarball" -C "$work/installed"

# Every public path of the package (its map of exports, but package.json and __UNSUPPORTED__), imported by its name
# (a path of a driver is `<package>/<database>/<driver>` in version 2, and one of version 1 is also below a folder)
public_paths() {
    node -e '
const pkg = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))
for (const key of Object.keys(pkg.exports)) {
    if (key !== "./package.json" && !key.includes("*") && (process.argv[2] !== "top" || key.split("/").length <= 2)) {
        console.log(pkg.name + key.slice(1))
    }
}' "$work/installed/package/package.json" "$1"
}
paths="$(public_paths all)"
top_paths="$(public_paths top)"
write_imports() {
    local file="$1"
    shift
    : > "$file"
    local i=0
    for path in "$@"; do
        echo "import * as path$i from '$path'" >> "$file"
        echo "export { path$i }" >> "$file"
        i=$((i + 1))
    done
}

# A consumer with the drivers of the repository installed
mkdir -p "$work/consumer/node_modules"
echo '{ "type": "module" }' > "$work/consumer/package.json"
for entry in "$root/node_modules"/* "$root/node_modules"/.bin; do
    name="$(basename "$entry")"
    [ "$name" = "ts-sql-query" ] || ln -s "$entry" "$work/consumer/node_modules/$name"
done
cp -R "$work/installed/package" "$work/consumer/node_modules/ts-sql-query"
# shellcheck disable=SC2086
write_imports "$work/consumer/index.ts" $paths
# Only the library makes a context: the published declarations keep its mark, so an object of the user with every other
# member of a context isn't one (each @ts-expect-error unused would be an error)
cat >> "$work/consumer/index.ts" <<'TS'
import type { QueryContext, QueryParam, QueryResultColumn, TypeAdapterContext } from 'ts-sql-query'
type MadeByTheUser<T> = { [K in keyof T as K extends string ? K : never]: T[K] }
declare const query: MadeByTheUser<QueryContext>
declare const param: MadeByTheUser<QueryParam>
declare const column: MadeByTheUser<QueryResultColumn>
declare const adapter: MadeByTheUser<TypeAdapterContext>
// @ts-expect-error only the library makes the context of a query
export const queryContext: QueryContext = query
// @ts-expect-error nor the context of a parameter
export const queryParam: QueryParam = param
// @ts-expect-error nor a column of the result
export const resultColumn: QueryResultColumn = column
// @ts-expect-error nor the context of a type adapter
export const adapterContext: TypeAdapterContext = adapter
TS
check "$work/consumer" "consumer of every public path" '["index.ts"]'

# A consumer of the paths of Bun with bun-types installed and not @types/bun: the reference of their declarations loads
# it, and the parameter of each constructor is a type of Bun, not any (an any would leave the @ts-expect-error unused).
# Without skipLibCheck a reference that doesn't load bun is already an error of a .d.ts of ts-sql-query; with it, that
# error is hidden and the parameter would be any, which only the @ts-expect-error tells
mkdir -p "$work/buntypes/node_modules/@types"
echo '{ "type": "module" }' > "$work/buntypes/package.json"
for name in bun-types undici-types @types/node; do
    ln -s "$root/node_modules/$name" "$work/buntypes/node_modules/$name"
done
cp -R "$work/installed/package" "$work/buntypes/node_modules/ts-sql-query"
bun_paths="$(echo "$paths" | grep -E '/bun-sql(ite)?$')"
: > "$work/buntypes/index.ts"
i=0
for path in $bun_paths; do
    for runner in $(node -e '
const text = require("fs").readFileSync(process.argv[1], "utf8")
for (const match of text.matchAll(/\b(\w+QueryRunner)\b/g)) console.log(match[1])' "$work/installed/package/exports/v2/${path#*/}.d.ts" | sort -u); do
        {
            echo "import { $runner as Runner$i } from '$path'"
            echo "// @ts-expect-error a number isn't the object of the driver"
            echo "export const connection$i: ConstructorParameters<typeof Runner$i>[0] = 1"
        } >> "$work/buntypes/index.ts"
        i=$((i + 1))
    done
done
if [ "$i" -eq 0 ]; then
    echo ">>> check-declarations — consumer of the paths of Bun with only bun-types: no query runner of Bun found in the paths of Bun"
    failed=1
fi
check "$work/buntypes" "consumer of the paths of Bun with only bun-types" '["index.ts"]' "skip lib check|$common, \"skipLibCheck\": true, \"strict\": true"

# A consumer without any driver nor its types: the paths that aren't of a driver (ts-sql-query, ts-sql-query/postgresql…)
mkdir -p "$work/nodriver/node_modules"
echo '{ "type": "module" }' > "$work/nodriver/package.json"
cp -R "$work/installed/package" "$work/nodriver/node_modules/ts-sql-query"
# shellcheck disable=SC2086
write_imports "$work/nodriver/index.ts" $top_paths
check "$work/nodriver" "consumer without drivers" '["index.ts"]'

exit $failed
