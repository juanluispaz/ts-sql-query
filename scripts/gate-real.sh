#!/bin/bash
# The real gate before publishing, after the local gate: its heavy part again, the published artifact and every
# engine. See `gate:real --help`.

cd "$(dirname "$0")/.." || exit 2
. scripts/_gate-common.sh

# Stops the containers of the tests; its exit code is read, and a failure ends the step: the next engines wouldn't fit
gate_real_stop_containers() {
    local log="$1/stop-containers-$2.log"
    bun run tests:stop-containers > "$log" 2>&1 && return 0
    echo "tests:stop-containers ($2) failed, exit $?; log: $log"
    return 1
}

# The versions older than newest of the engines of Docker, each against an image of its own version
# (--docker-version closest), one version per invocation. The containers are stopped when the mode changes, as
# test/ENGINE_LIFECYCLE.md § Stopping the reused containers says: before the first group (from the newest engines of
# the steps before to the older versions) and at the end (back, so the next newest run doesn't find the older ones).
# Between the groups they are stopped too, the exception documented there: each older version keeps its container
# up until the next stop, and the light engines (6 containers: the 8 older folders share images), SQL Server (2) and
# Oracle together don't fit in the memory of Docker; the two of SQL Server alone, about 6.2 GB at rest, do. No engine is
# started twice for it: each group uses engines of its own.
gate_real_closest() {
    local dir="$GATE_LOGS/closest" group db version log rc failed=0
    mkdir -p "$dir" || return 2
    for group in "postgres mariadb mysql" sqlserver oracle; do
        gate_real_stop_containers "$dir" "before-${group%% *}" || return 1
        for db in $group; do
            for version in $(cd "test/db/$db" && ls -d */ | tr -d / | grep -v -x -E 'newest|domain|types\.negative' | sort -r); do
                log="$dir/${db}_$version.log"
                # MySQL 5.7 has no arm64 image: emulated as amd64 (test/lib/dockerImages.ts)
                if [ "$db/$version" = mysql/oldest ]; then
                    DOCKER_DEFAULT_PLATFORM=linux/amd64 bun run tests "$db/$version/*" --docker --docker-version closest --no-color > "$log" 2>&1
                else
                    bun run tests "$db/$version/*" --docker --docker-version closest --no-color > "$log" 2>&1
                fi
                rc=$?
                echo "$db/$version: exit $rc; $(grep -E '^\s*[0-9]+ (pass|fail)' "$log" | tr -s ' \n' ' ')"
                [ $rc = 0 ] || failed=1
            done
        done
    done
    gate_real_stop_containers "$dir" end || return 1
    return $failed
}

STEP_NAMES=(validate-tests tests runners audit docs build dist-smoke newest runners-real environments-real native closest bench-bun bench-node)
STEP_COMMANDS=(
    "bun run validate:tests"
    "bun run tests --no-color"
    "bun run tests:runners --no-color"
    "bun run tests:audit"
    "bun run docs:check"
    "bun run build"
    "node scripts/dist-smoke.mjs && bun scripts/dist-smoke.mjs"
    "bun run tests --docker --wasm --run-versions newest --no-color"
    "bun run tests:runners --docker --wasm --no-color"
    "bun run tests:environments --docker --wasm --no-color"
    "npm run tests -- --run-connectors native --no-color"
    "gate_real_closest"
    "bun run bench"
    "npm run bench"
)

print_help() {
    cat << EOF
Usage:
  gate:real [--skip <step>[,<step>…]] [--only <step>[,<step>…]] [--keep-going]
            [--logs <dir>] [--lock <dir>] [--no-wait] [--list]

The gate before publishing (scripts/gate-real.sh): what the local gate (scripts/gate.sh)
checks that is heavy, the published artifact, and every engine for real. One step
after another under the lock of the heavy jobs (taken by the gate itself, released
when it ends, also on failure or Ctrl-C), each with its log. Hours long: the
engines of Docker are started, and stopped when the gate changes mode. Run by the
maintainer or the coordinator of a round, never by a subagent. Steps, in order:

  validate-tests     validate:tests (the whole test scope)
  tests              the whole matrix, mocked
  runners            tests:runners, mocked
  audit              tests:audit
  docs               docs:check (Zensical from .venv/bin)
  build              build
  dist-smoke         imports every entry of the package's exports by its name, from
                     dist/ installed in a temporary consumer, under Node and under
                     Bun (scripts/dist-smoke.mjs)
  newest             the newest cells against their engines (--docker --wasm)
  runners-real       the query-runner tests against their engines
  environments-real  the environment tests against their engines
  native             the node_sqlite cells under Node's node:sqlite (npm run tests)
  closest            each older version of PostgreSQL, MariaDB, MySQL, SQL Server and
                     Oracle against an image of its version (--docker-version closest),
                     grouped by engine, the containers stopped before, between groups
                     (they don't fit together) and at the end
  bench-bun          bench under Bun (compare with your saved baseline)
  bench-node         bench under Node

  --skip <steps>   don't run these steps (repeatable, or comma-separated)
  --only <steps>   run only these steps
  --keep-going     run every step even after one fails (default: stop at the first)
  --logs <dir>     where the logs go (default: a new directory in \$TMPDIR)
  --lock <dir>     the directory of the lock (default: $HEAVY_LOCK_DEFAULT)
  --no-wait        fail (exit 75) when the lock is taken, instead of waiting
  --list           print the steps and their commands, and exit

The steps run with bun but native and bench-node, which need Node. Exit 0 when every
step run passed, 1 when one failed, 2 on a wrong argument. See test/CLI.md § Gates.
EOF
}

gate_main gate-real "$@"
