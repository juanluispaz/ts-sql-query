# shellcheck shell=bash
# Sourced by gate.sh and gate-real.sh. Not executable on its own. Runs the steps of a gate one after another, each with its
# log, and reads the exit code of each. The caller defines the arrays STEP_NAMES (the name of each step, what --skip
# and --only take) and STEP_COMMANDS (its command line, run with eval from the root of the repository), and then
# calls gate_main with its own name and its arguments. Defines:
#
#   gate_runner          "bun run" or "npm run", as the gate was invoked
#   gate_flags           "-- " under npm (before the flags of a script), else nothing: written right before them
#   GATE_LOGS            the directory of the logs, while the steps run
#   gate_main <name> <arg>…
#
# gate_main parses --skip, --only, --keep-going, --logs, --lock, --no-wait and --list (the help of each gate lists them),
# takes the lock of the heavy jobs, runs the steps and prints one line per step and a summary. Exit code: 0 when every
# step that ran passed, 1 when one failed, 2 on a wrong argument or a lock that can't be created, 75 when the lock is
# taken and --no-wait was given.

. "$(dirname "${BASH_SOURCE[0]}")/_heavy-lock.sh"

# As the other scripts (_test-common.sh): npm_config_user_agent says whether `npm run` or `bun run` invoked the gate;
# run directly, bun
if [ "${npm_config_user_agent%%/*}" = npm ]; then
    gate_runner="npm run"
    gate_flags="-- "
else
    gate_runner="bun run"
    gate_flags=""
fi

gate_list_contains() {
    case ",$1," in
        *",$2,"*) return 0 ;;
        *) return 1 ;;
    esac
}

gate_check_names() {
    local list="$1" name i found
    local IFS=','
    for name in $list; do
        found=0
        for ((i = 0; i < ${#STEP_NAMES[@]}; i++)); do
            [ "${STEP_NAMES[$i]}" = "$name" ] && found=1
        done
        if [ $found = 0 ]; then
            echo "Unknown step: $name (the steps: ${STEP_NAMES[*]})" >&2
            return 1
        fi
    done
}

gate_seconds() {
    local s=$1
    if [ "$s" -ge 60 ]; then echo "$((s / 60))m$((s % 60))s"; else echo "${s}s"; fi
}

gate_main() {
    local gate="$1"
    shift
    local skip="" only="" keep_going=0 logs="" lock="$HEAVY_LOCK_DEFAULT" wait=1 i
    while [ $# -gt 0 ]; do
        case "$1" in
            --help | -h)
                print_help
                return 0
                ;;
            --list)
                for ((i = 0; i < ${#STEP_NAMES[@]}; i++)); do printf '%-16s %s\n' "${STEP_NAMES[$i]}" "${STEP_COMMANDS[$i]}"; done
                return 0
                ;;
            --skip | --only | --logs | --lock)
                if [ -z "${2:-}" ]; then
                    echo "$1 needs a value" >&2
                    return 2
                fi
                case "$1" in
                    --skip) skip="$skip,$2" ;;
                    --only) only="$only,$2" ;;
                    --logs) logs="$2" ;;
                    --lock) lock="$2" ;;
                esac
                shift 2
                ;;
            --keep-going)
                keep_going=1
                shift
                ;;
            --no-wait)
                wait=0
                shift
                ;;
            *)
                echo "Unknown argument: $1 (see --help)" >&2
                return 2
                ;;
        esac
    done
    skip="${skip#,}"
    only="${only#,}"
    gate_check_names "$skip" || return 2
    gate_check_names "$only" || return 2

    local tmp="${TMPDIR:-/tmp}"
    if [ -z "$logs" ]; then logs="$(mktemp -d "${tmp%/}/ts-sql-query-$gate.XXXXXX")" || return 2; fi
    mkdir -p "$logs" || return 2
    # A step that is a function of the gate writes its own logs there
    GATE_LOGS="$logs"
    # docs:check runs Zensical, installed in the .venv of the repository (docs/requirements.txt)
    if [ -d .venv/bin ]; then PATH="$PWD/.venv/bin:$PATH"; fi

    heavy_lock_take "$lock" "$gate" "$wait" || return $?
    echo "$gate: logs in $logs"
    local total=$((SECONDS)) failed="" ran=0 name command log start rc
    for ((i = 0; i < ${#STEP_NAMES[@]}; i++)); do
        name="${STEP_NAMES[$i]}"
        command="${STEP_COMMANDS[$i]}"
        if [ -n "$only" ] && ! gate_list_contains "$only" "$name"; then continue; fi
        if gate_list_contains "$skip" "$name"; then
            echo "  $name: skipped"
            continue
        fi
        log="$logs/$name.log"
        start=$SECONDS
        printf '  %s: %s … ' "$name" "$command"
        eval "$command" > "$log" 2>&1
        rc=$?
        ran=$((ran + 1))
        if [ $rc = 0 ]; then
            echo "OK ($(gate_seconds $((SECONDS - start))))"
        else
            echo "FAILED, exit $rc ($(gate_seconds $((SECONDS - start)))); log: $log"
            tail -n 25 "$log" | sed 's/^/      | /'
            failed="$failed $name"
            if [ $keep_going = 0 ]; then break; fi
        fi
    done
    heavy_lock_release
    if [ -n "$failed" ]; then
        echo "$gate FAILED:$failed ($ran steps run, $(gate_seconds $((SECONDS - total))))"
        return 1
    fi
    echo "$gate OK ($ran steps, $(gate_seconds $((SECONDS - total))))"
}
