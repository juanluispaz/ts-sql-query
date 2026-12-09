#!/bin/bash
# Run one heavy command under the lock of the heavy jobs. See `scripts/heavy.sh --help`.

print_help() {
    cat << EOF
Usage:
  scripts/heavy.sh [--lock <dir>] [--no-wait] [--] <command> [<arg>…]

Runs <command> holding the lock of the heavy jobs (one heavy job at a time on the
machine: CLAUDE.md, test/CLI.md § One heavy job at a time), and exits with its
exit code. The lock is released when the command ends, also when it fails or on
Ctrl-C. scripts/gate.sh and scripts/gate-real.sh take the same lock themselves.
A command started under the lock that asks for it again (heavy.sh bun run gate)
runs under it instead of waiting for itself. Exit 2 when the directory of the
lock can't be created.

  --lock <dir>   the directory of the lock (default: $HEAVY_LOCK_DEFAULT);
                 every heavy job of the machine must use the same one
  --no-wait      fail (exit 75) when the lock is taken, instead of waiting

Example:
  scripts/heavy.sh bun run validate:tests
EOF
}

. "$(dirname "$0")/_heavy-lock.sh"

lock="$HEAVY_LOCK_DEFAULT"
wait=1
while [ $# -gt 0 ]; do
    case "$1" in
        --help | -h)
            print_help
            exit 0
            ;;
        --lock)
            [ -n "${2:-}" ] || {
                echo "--lock needs a directory" >&2
                exit 2
            }
            lock="$2"
            shift 2
            ;;
        --no-wait)
            wait=0
            shift
            ;;
        --)
            shift
            break
            ;;
        *) break ;;
    esac
done
[ $# -gt 0 ] || {
    print_help >&2
    exit 2
}

heavy_lock_take "$lock" "heavy.sh $*" "$wait" || exit $?
"$@"
rc=$?
heavy_lock_release
exit $rc
