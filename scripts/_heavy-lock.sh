# shellcheck shell=bash
# Sourced by heavy.sh, gate.sh and gate-real.sh. Not executable on its own. The lock of the heavy jobs: one heavy job
# at a time on the machine (CLAUDE.md, test/CLI.md § One heavy job at a time). Defines:
#
#   HEAVY_LOCK_DEFAULT                         the directory of the lock when no --lock is given
#   heavy_lock_take <dir> <label> <wait 1|0>   takes the lock, waiting for its owner unless <wait> is 0; returns 0 when
#                                              taken, 75 when it is taken by another job and <wait> is 0, 2 when the
#                                              directory can't be created
#   heavy_lock_release                         lets it go (also run on exit, on failure and on Ctrl-C)
#
# The lock is a directory: mkdir is atomic on every file system, so two jobs never both take it. Its file `owner` says
# who holds it (pid, start, label). A job removes only a lock whose owner is its own pid, never someone else's: a lock
# left by a job that died is removed by hand, after checking that its pid no longer runs (the wait says when it
# doesn't). The holder exports TS_SQL_QUERY_HEAVY_LOCK with the directory, so a job it starts that asks for the same
# lock (`scripts/heavy.sh bun run gate`) runs under it instead of waiting for itself, as long as the owner of the lock
# is one of its ancestors (a job that outlives its holder doesn't enter the lock of a later one).

HEAVY_LOCK_DEFAULT="${TMPDIR:-/tmp}"
HEAVY_LOCK_DEFAULT="${HEAVY_LOCK_DEFAULT%/}/ts-sql-query-heavy.lock"
HEAVY_LOCK_HELD=""
HEAVY_LOCK_OWNER_WRITTEN=0

heavy_lock_release() {
    if [ -n "$HEAVY_LOCK_HELD" ]; then
        local pid=""
        read -r pid _ 2> /dev/null < "$HEAVY_LOCK_HELD/owner"
        if [ "$pid" = "$$" ]; then
            rm -rf "$HEAVY_LOCK_HELD"
        elif [ "$HEAVY_LOCK_OWNER_WRITTEN" = 0 ]; then
            # Interrupted between its mkdir and writing `owner`: the directory is ours and still empty (rmdir doesn't
            # remove one where another job already wrote its owner)
            rmdir "$HEAVY_LOCK_HELD" 2> /dev/null
        fi
        HEAVY_LOCK_HELD=""
        HEAVY_LOCK_OWNER_WRITTEN=0
        unset TS_SQL_QUERY_HEAVY_LOCK
    fi
}

# Who holds the lock, and whether its pid still runs
heavy_lock_describe() {
    local dir="$1" owner pid
    owner="$(cat "$dir/owner" 2> /dev/null)"
    if [ -z "$owner" ]; then
        if [ -n "$(find "$dir" -maxdepth 0 -mmin +1 2> /dev/null)" ]; then
            echo "no owner written for over a minute: it may be left by a job stopped right after taking it; if no job holds it, remove $dir by hand"
        else
            echo "owner not written yet"
        fi
        return
    fi
    pid="${owner%% *}"
    if ps -p "$pid" > /dev/null 2>&1; then
        echo "$owner"
    else
        echo "$owner; its pid $pid no longer runs: if no job holds it, remove $dir by hand"
    fi
}

# Whether the pid of the owner of the lock is this shell or one of its ancestors
heavy_lock_owner_is_ancestor() {
    local dir="$1" owner="" p="$$"
    read -r owner _ 2> /dev/null < "$dir/owner"
    [ -n "$owner" ] || return 1
    while [ -n "$p" ] && [ "$p" -gt 1 ]; do
        [ "$p" = "$owner" ] && return 0
        p="$(ps -o ppid= -p "$p" 2> /dev/null | tr -d ' ')"
    done
    return 1
}

heavy_lock_take() {
    local dir="${1%/}" label="$2" wait="$3" waited=0
    if [ "${TS_SQL_QUERY_HEAVY_LOCK:-}" = "$dir" ] && heavy_lock_owner_is_ancestor "$dir"; then
        # A job started by the holder of this lock: it runs under it
        return 0
    fi
    # Before the mkdir, so a Ctrl-C right after it doesn't leave the lock behind
    trap heavy_lock_release EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM
    until mkdir "$dir" 2> /dev/null; do
        if [ ! -d "$dir" ]; then
            # Released between the two calls, or it can't be created at all
            mkdir "$dir" 2> /dev/null && break
            if [ ! -d "$dir" ]; then
                echo "Can't create the lock of the heavy jobs: $dir (does its parent exist, and can it be written?)" >&2
                return 2
            fi
        fi
        if [ "$wait" = 0 ]; then
            echo "The lock of the heavy jobs is taken: $dir ($(heavy_lock_describe "$dir"))" >&2
            return 75
        fi
        # Every 10 minutes, so a long wait shows who holds the lock
        if [ $((waited % 600)) = 0 ]; then
            echo "Waiting for the lock of the heavy jobs: $dir ($(heavy_lock_describe "$dir"))" >&2
        fi
        sleep 20
        waited=$((waited + 20))
    done
    HEAVY_LOCK_HELD="$dir"
    echo "$$ $(date '+%Y-%m-%d %H:%M:%S') $label" > "$dir/owner"
    HEAVY_LOCK_OWNER_WRITTEN=1
    export TS_SQL_QUERY_HEAVY_LOCK="$dir"
}
