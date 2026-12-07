# The tsconfig of each program of the test/ scope, sourced by validate-tests.sh
# (the programs it checks) and measure-compiler.sh (the programs it measures), so
# a figure of measure:compiler is the cost of the slice validate:tests checks for
# the same coordinate. The includes are relative to test/, where
# `extends: ./tsconfig.json` resolves.

# write_cell_slice_config <cfg> <db> [<include>…]: a slice of the cells of one
# database: the shared infrastructure, that database's runners.ts,
# types.negative and domain, the given cell includes, and src. Without
# src/undistributed/statementConformance.ts, which no test imports: `bun run
# validate` checks it with src, and in every slice it would cost the compiler
# its comparisons again.
write_cell_slice_config() {
    local cfg="$1" db="$2" includes="" path
    shift 2
    for path in "$@"; do
        includes+="        \"$path\",
"
    done
    cat > "$cfg" <<EOF
{
    "extends": "./tsconfig.json",
    "include": [
        "lib/**/*.ts",
        "templates/**/*.ts",
        "db/general/**/*.ts",
        "db/$db/runners.ts",
        "db/$db/types.negative/**/*.ts",
        "db/$db/domain/**/*.ts",
$includes        "../src/**/*.ts"
    ],
    "exclude": ["../src/undistributed/statementConformance.ts"]
}
EOF
}

# write_runners_slice_config <cfg>: the query-runner tests (test/runners/), the
# environment tests (test/environments/) and the bench (test/bench/), outside the
# cell matrix, with every database's runners.ts they acquire engines from and
# that file's domain.
write_runners_slice_config() {
    cat > "$1" <<EOF
{
    "extends": "./tsconfig.json",
    "include": [
        "lib/**/*.ts",
        "runners/**/*.ts",
        "environments/**/*.ts",
        "bench/**/*.ts",
        "db/*/runners.ts",
        "db/*/domain/**/*.ts",
        "../src/**/*.ts"
    ]
}
EOF
}
