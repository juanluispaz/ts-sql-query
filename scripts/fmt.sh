#!/bin/bash
# Format the code of the repository with oxfmt (.oxfmtrc.json). See `fmt --help`.

print_help() {
    cat <<'EOF'
Usage:
  fmt [--check] [<path>…]

Formats with oxfmt (the options and the ignored folders are in .oxfmtrc.json):
  with no path   the code of src/, test/, scripts/ and docs/js/
                 ({ts,mts,cts,js,mjs,cjs}), and the code files of the root of the
                 repository that git tracks (vitest.config.ts, mcr.config.mjs…)
  <path>…        only those files, or the code of those folders (the ignored
                 folders stay ignored; Markdown, JSON or YAML are never touched)

  --check        writes nothing; exits 1 when a file is not formatted (fmt:check)

oxfmt 0.81.0 doesn't always reach its own format in one pass (a few member chains
change again in a second one), so fmt runs it twice; the second pass is stable.
EOF
}

check=0
paths=()
for a in "$@"; do
    case "$a" in
        -h|--help) print_help; exit 0 ;;
        --check) check=1 ;;
        *) paths+=("$a") ;;
    esac
done
cd "$(dirname "$0")/.." || exit 2

if [ ${#paths[@]} -eq 0 ]; then
    paths=(src test scripts docs/js)
    while IFS= read -r f; do paths+=("$f"); done < <(git ls-files | grep -E '^[^/]+\.(ts|mts|cts|js|mjs|cjs)$')
fi

# Only the code: given a folder, oxfmt would also format its Markdown, JSON and YAML
code='{ts,mts,cts,js,mjs,cjs}'
patterns=()
for p in "${paths[@]}"; do
    if [ -d "$p" ]; then
        patterns+=("${p%/}/**/*.$code")
    else
        case "$p" in
            *.ts|*.mts|*.cts|*.js|*.mjs|*.cjs) patterns+=("$p") ;;
        esac
    fi
done
[ ${#patterns[@]} -eq 0 ] && exit 0

oxfmt=node_modules/.bin/oxfmt

if [ $check -eq 1 ]; then
    exec "$oxfmt" --check --no-error-on-unmatched-pattern "${patterns[@]}"
fi
"$oxfmt" --no-error-on-unmatched-pattern "${patterns[@]}" > /dev/null || exit $?
exec "$oxfmt" --no-error-on-unmatched-pattern "${patterns[@]}"
