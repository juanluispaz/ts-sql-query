#!/bin/bash
# The report of the public API (test/lib/apiReport.ts). See `api:report --help` and MAINTAINING.md § The public API.

print_help() {
    cat << 'EOF'
Usage:
  api:report [--check]

Writes api/v2.api.md: each name each path of version 2 of the package exports,
with its declaration as the published .d.ts write it. It compiles the declarations into a temporary
directory (tsgo, under a second) and never touches dist/.

  --check   write nothing: fail (exit 1) when the report differs from the code, so a
            change of the public API shows in the diff of its commit

Run as `bun run api:report` (on Bun) or `npm run api:report -- --check` (on Node,
with tsx). The local gate runs it with --check (step `api`). See MAINTAINING.md
§ The public API.
EOF
}

case "${1:-}" in
    -h | --help)
        print_help
        exit 0
        ;;
esac

cd "$(dirname "$0")/.." || exit 2
# npm_config_user_agent says which runner invoked it (as detect_runtime of _test-common.sh, without loading that file):
# bun under `bun run` or run directly, Node with tsx under any other
case "${npm_config_user_agent%%/*}" in
    "" | bun) exec bun test/lib/apiReport.ts "$@" ;;
    *) exec node --import tsx test/lib/apiReport.ts "$@" ;;
esac
