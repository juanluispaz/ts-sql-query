# `test/` — CLI reference

The `tests` family of scripts: every command, every flag, every alias.
Reference, not tutorial.

For the navigation map see [`README.md`](./README.md). For wall-time numbers
see [`BENCHMARKS.md`](./BENCHMARKS.md). For the docker / WASM lifecycle that
the `--docker` / `--wasm` flags drive see
[`ENGINE_LIFECYCLE.md`](./ENGINE_LIFECYCLE.md).

- [The scripts](#the-scripts)
- [One heavy job at a time](#one-heavy-job-at-a-time)
- [Gates: before a push and before publishing](#gates)
- [Test-loop discipline](#test-loop-discipline)
- [Flags](#flags)
- [Sharding the no-docker matrix](#sharding)
- [Focused runs](#focused-runs)
- [Coord patterns: literals, globs, braces, multi-coord](#coord-patterns)
- [Narrowing inside a coordinate](#narrowing-inside-a-coordinate)
- [Listing cells or tests without running](#listing-cells-or-tests-without-running)
- [The validation summary](#the-validation-summary)
- [Coverage](#coverage)
- [Coverage report formats](#coverage-report-formats)
- [Test-execution report formats](#test-execution-report-formats)
- [Measuring the cost of the compiler](#measuring-the-cost-of-the-compiler)
- [Aliases](#aliases)
- [Forbidden combinations](#forbidden-combinations)
- [Reserved names](#reserved-names)

## The scripts

| Script | What it runs |
|---|---|
| `tests [<coord>…]` | No args: full matrix under `test/` (parallel, no docker, no real WASM by default; widen with flags). One or more positional coords: focused run on those paths only — globs (`'postgres/*/pg'`) and brace expansion (`postgres/*/{pg,postgres}`) supported, quoted or not; the root `runners` (`runners`, `runners/postgres`) addresses the query-runner tests under `test/runners/` ([`RUNNER_TESTS.md`](./RUNNER_TESTS.md)). Same flag set either way. `--help` for all options. |
| `tests:runners` | `tests runners`: only the query-runner tests ([`RUNNER_TESTS.md`](./RUNNER_TESTS.md)). Takes the same flags (`--docker --wasm` for every runner against its engine). |
| `tests:environments` | The environment tests under `test/environments/` (the process in other zones, a database outside UTC), each case in a process of its own; coord root `environments`. `--docker --wasm` runs them against the engines, `--all-versions` once per version of each engine (one image per engine in each pass). Neither `tests` nor `tests:runners` runs them. See [`ENVIRONMENT_TESTS.md`](./ENVIRONMENT_TESTS.md). |
| `tests:audit [<coord>…]` | Mechanical audit of `test/db/`: the symmetry check + the anti-cheat content rules (`mirror-image`, `one-sided-guard`). Static (no docker/DB). Accepts positional `<coord>` args to scope the run, same grammar as `tests` (see [Coord patterns](#coord-patterns)). Pre-merge check. See [`lib/audit/AUDIT.md`](./lib/audit/AUDIT.md). |
| `tests:stop-containers` | Stops the warm docker containers that `--docker --docker-mode reuse` left running. |
| `tests:reopen` | Re-open the previously generated `--report` / `--coverage` HTML without re-running tests. |
| `tests:index`, `tests:index:newest` | Build the code index the searcher reads: all version tiers, or only the `newest` + `types.negative` cells (lower RAM, the session default). See [`CODE_SEARCH.md`](./CODE_SEARCH.md). |
| `tests:index:verify` | Fast structural smoke test of the code indexer (no type checker, no DB). |
| `tests:where-is` | The code searcher: answers questions about a TypeScript symbol from the index. See [`CODE_SEARCH.md`](./CODE_SEARCH.md). |
| `tests:where-is:check` | DB-free unit checks of the searcher's coord matching and argument model. |
| `measure:compiler [<coord>…]` | The cost of the compiler (Types, Instantiations, Memory used, Check time) on `src/` and on cells of the matrix, compared with a saved baseline. See [Measuring the cost of the compiler](#measuring-the-cost-of-the-compiler). |
| `gate`, `gate:real` | The gate before a push (`scripts/gate.sh`) and the gate before publishing, against the real engines (`scripts/gate-real.sh`), under the lock of the heavy jobs. See [Gates](#gates). |

Each script is a single shell script that detects runtime via
`npm_config_user_agent` — `bun run X` dispatches to `bun test`, `npm run X`
to `vitest run`. Same entry under either runtime.

**Under `npm run`**, bare `--flag` tokens are consumed by npm itself as
config (you'll see `npm warn Unknown cli config "--flag"`). Use the `--`
separator: `npm run tests -- --docker --run-versions newest`. Bun does not have
this problem. The first-class flags ride behind that same single `--`
(`npm run tests -- <coord> --test-name-pattern inner-join --update-snapshots`): no
second `--` and no spelling of the runner. To pass flags of the runner too, a second
`--` separates them from the flags of the script:
`npm run tests -- <script-flags> -- <runner-args>`.

## One heavy job at a time

**Non-negotiable, and it applies to whoever is driving — a human at a terminal,
the agent, or a delegated subagent.** Never have two heavy jobs in flight at
once. The heavy set:

| Job | Peak RSS |
|---|---|
| `bun run tests` (whole matrix; `--docker` / `--wasm` on top) | ~4 GB, plus the engines under `--docker` |
| `npm run tests` (whole matrix under vitest) | ~16 GB with real WASM in one process; ~9 GB under `--docker` |
| `bun run validate:tests` (per-connector split with tsrs, each with half the cores as checkers, at least 4) | ~2.1 GB (largest slice); ~4.7 GB with `--compiler tsgo` |
| `bun run validate:tests <coord>` (narrowed to the cells a coord selects) | smaller — one cell takes seconds |
| `bun run validate:tests:newest` (single tsrs program, the default 4 checkers) | ~6.1 GB |
| `bun run validate` (tsrs) / `build` (tsgo) | ~0.2 GB / ~0.35 GB |
| `bun run measure:compiler` (one tsgo program at a time, one checker) | ~1.2 GB per cell |
| `bun run tests:audit`, `npm run tests:index` / `tests:index:newest` | multi-GB |

Two of those together can exceed the RAM of a 16 GB box, and then the OS
OOM-killer takes one out; when they do fit, the CPU contention still produces
the bogus failures described below. Start one, **wait for it to finish, then start the next**.
Backgrounding one and launching another "while it runs" is the same violation —
it is exactly how the OOM happens. Cheap work during the wait (reading files,
small greps, editing tests or docs) is fine; anything competing for RAM or CPU
is not. To watch a long run, use a blocking waiter
(`until grep -q "Test Files" run.log; do sleep 15; done`), never a second
workload.


**Count the engines too.** With `--docker` the containers are a second multi-GB
consumer of the same budget. Measured at REST immediately after a full matrix
run (under load it is higher):

| Engine | Image | Mem at rest |
|---|---|---|
| SQL Server | `mcr.microsoft.com/mssql/server:2025-latest` | ~3.10 GB |
| Oracle | `gvenzl/oracle-free:23-slim-faststart` | ~2.60 GB |
| MySQL | `mysql:26.10` | ~0.83 GB |
| MariaDB | `mariadb:13.0` | ~0.36 GB |
| PostgreSQL | `postgres:18-alpine` | ~0.32 GB |
| | **total** | **~7.2 GB** |

…all inside a Docker VM provisioned ~11.7 GB of host RAM, reserved whether or
not the engines are busy. A `--docker` run therefore commits most of the machine
before the first test executes — that is why the headroom for a second job is
not merely thin, it is negative.

**Container reuse holds that memory between runs.** `--docker-mode reuse` is the
default, so the engines stay up after the run ends: a `tsc` started "now that
no tests are running" still competes with ~7 GB of idle containers. Run
`bun run tests:stop-containers` before a heavy non-docker job, or when handing
the machine back — at the cost of a cold start on the next `--docker` run. See
[`ENGINE_LIFECYCLE.md`](./ENGINE_LIFECYCLE.md).

Two failure modes make an overlap expensive to diagnose, which is why this is a
hard rule rather than a preference:

- **The victim dies with `EXIT=137`** (SIGKILL). Often after many minutes of
  wall-time, and with no test summary printed — the log reads as truncated
  rather than killed. Always check for the exit code before trusting a tail.
- **The survivor emits bogus failures.** CPU starvation pushes tests past the
  60 s per-test timeout (`--timeout`), and a contention timeout is
  indistinguishable from a real regression in the output. A run that overlapped
  another heavy job proves nothing: **discard its failures and re-run it
  alone** — never interpret them.

Wall-time numbers assume a machine that is otherwise idle; see
[`BENCHMARKS.md`](./BENCHMARKS.md).

## Gates

Two scripts run, one after another, everything a change must pass, under the
**lock of the heavy jobs**: a directory (`$TMPDIR/ts-sql-query-heavy.lock` by
default, `--lock <dir>` to choose another) created with `mkdir`, which is atomic,
so two jobs never both hold it. A job waits while another holds it (`--no-wait`
fails with exit 75 instead), writes in it who holds it (`owner`: pid, start,
label), and removes it when it ends, also on failure or Ctrl-C; it never removes
a lock that isn't its own (a lock left by a job that died is removed by hand,
after checking that its pid no longer runs: the wait says when it doesn't). A
directory that can't be created (its parent missing, not writable) fails with
exit 2 instead of waiting. A job started under the lock that asks for the same
one (`scripts/heavy.sh bun run gate`) runs under it instead of waiting for
itself. Every heavy job of the machine must
use the same directory: a single heavy command runs under it with
`scripts/heavy.sh [--lock <dir>] <command…>` (`scripts/heavy.sh bun run validate:tests`).

| Script | Steps, in order | When |
|---|---|---|
| `gate` (`scripts/gate.sh`) | `codegen` (as CI, before everything), `fmt:check`, `lint`, `lint:types`, `validate`, `validate:tests`, `build`, `api:report --check` (the file of the public API in `api/` matches the code: [`MAINTAINING.md` § The public API](../MAINTAINING.md#the-public-api)), the whole matrix mocked, `tests runners/general`, `tests:audit`, `docs:check` | before a push: every check of CI and the mock matrix (minutes) |
| `gate:real` (`scripts/gate-real.sh`) | `validate:tests`, the matrix and the runner tests mocked, `tests:audit`, `docs:check`, `build`, every entry of the package's `exports` imported by its name from `dist/` installed in a temporary consumer, under Node and Bun (`scripts/dist-smoke.mjs`), the newest cells, the runner tests and the environment tests against the engines (`--docker --wasm`), the `node_sqlite` cells under Node, each older version against an image of its own (`--docker-version closest`, grouped by engine, the containers stopped before, between groups (they don't fit together: [`ENGINE_LIFECYCLE.md` § Stopping the reused containers](ENGINE_LIFECYCLE.md#stopping-the-reused-containers)) and at the end), `bench` under Bun and Node | before publishing (hours; the maintainer or the coordinator of a round, never a subagent) |

Both take the same options: `--skip <step>[,<step>…]` and `--only
<step>[,<step>…]` (the names of the steps are in `--help` and `--list`),
`--keep-going` to run every step after a failure (by default the gate stops at
the first), `--logs <dir>` for the logs (by default a new directory in
`$TMPDIR`), `--lock <dir>` and `--no-wait`. Each step writes its log; the gate
reads the exit code of each, prints one line per step (`OK` or `FAILED, exit N`
with the end of its log) and exits 0 only when every step run passed.

```bash
bun run gate                                   # the whole local gate, the steps under bun
npm run gate -- --skip docs                    # under npm (the tests under vitest), without docs:check
bun run gate --only lint,lint-types,validate   # the cheap checks only
bun run gate:real --skip bench-bun,bench-node  # the real gate, without the bench
```

`docs:check` runs Zensical from the `.venv` of the repository: the gates put
`.venv/bin` first in the `PATH`.

## Test-loop discipline

The suite holds **hundreds of thousands of tests across over 20k files**.
Mocked-only a full run takes seconds under bun (`--parallel --no-isolate`) and
under a minute under vitest (`isolate:false`); with `--docker` add real-DB cost
on top — **over 10 minutes** (vitest also mocks the Bun SQL cells; see
[`BENCHMARKS.md`](./BENCHMARKS.md)). Running the real matrix on every inner
iteration still burns minutes per hour.

The cells are heavily symmetric — for most changes, the `<db>/oldest/*`
cells emit the **same** SQL + params snapshots as the matching `<db>/newest/*`
cell (same SqlBuilder, same expression tree). Re-running them is wasted
feedback.

**Recommended order while iterating** (prefer `bun run tests …`; `npm run tests
-- …` runs the same matrix under vitest):

1. `tests <coord>` — single cell or file. Tightest loop; use while editing.
2. `tests --run-versions newest` — change spans several databases. Skips
   the older version tiers (about a quarter of the files, and of the wall time or less).
3. `tests` — full mocked matrix. **Pre-push** sanity sweep.
4. `tests --docker` / `--wasm` — only when the change touches a docker-backed
   connector / the WASM path, or as a final confidence check
   (`bun run tests --docker`). Under Bun the `node_sqlite` cells (+ their
   `-sync` twin) run against Bun's own `node:sqlite`; add
   `npm run tests -- --run-connectors native` to run them against Node's.

Widen the scope explicitly when you have a reason: touching a
compatibility-version branch in a `SqlBuilder`, investigating a regression
that might be version-specific, or pushing a release-blocking change.
Otherwise, narrow stays the default.

## Flags

Orthogonal — combine freely (except for the [Forbidden combinations](#forbidden-combinations)).

A new mode is a flag of [`scripts/tests.sh`](../scripts/tests.sh) (as
`--use-bun` / `--use-node` are), never an environment variable to prefix the
command with. One existing exception: `VITEST_MAIN_HEAP_MB` (the heap of
the main vitest process, see [Coverage](#coverage)) has no flag.

| Flag | What it does | Default |
|---|---|---|
| **Axis 1 — participation (what RUNS; excludes, never mocks)** | | |
| `--run-versions <all\|newest>` | Post-filter on the coords by version: `newest` visits only `<db>/newest/*` (+ `<db>/types.negative/*`), also for globs and braces — older versions are **not executed at all** (unlike `--docker newest`, which runs them through the mock). Its main use is a shorter run, coverage included, when the older tiers would repeat the newest cell. A coord that literally names another version folder is an error. Coords under `runners` are not narrowed; without a coord the query-runner tests (`test/runners/`) don't run. | `all` |
| `--run-connectors <all\|docker\|wasm\|native>` | Post-filter on the coords by connector kind. `wasm` = pglite + sqlite-wasm-OO1(+sync); `native` = embedded SQLite drivers that need no extra infra (better-sqlite3(+sync), bun_sqlite(+sync), bun_sql_sqlite, node_sqlite(+sync)); the `-sync` twins belong to the kind of their async cell. The vocabulary mirrors `RealDbBackend` in [`lib/backends.ts`](./lib/backends.ts); the folder lists are `WASM_CONNECTOR_NAMES` / `NATIVE_CONNECTOR_NAMES` in [`scripts/_test-common.sh`](../scripts/_test-common.sh) (`KEEP IN SYNC`); `docker` = containerised engines, plus the `documentation` cells (which never reach an engine). Pure path filter (excludes the rest from the run) — it does **not** set real/mock. The query-runner tests (`test/runners/`) are outside the three kinds: any value but `all` leaves them out. | `all` |
| **Axis 2 — real/mock (what's REAL among what runs)** | | |
| `--docker [all\|none\|newest\|<coord>]`… | Which docker-backed cells run against a real container. Bare = `all`; `newest` = only `<db>/newest/*`; a `<coord>` = only the matching docker cell(s) real, the rest mock. **Repeat the flag** for several coords (see note below). | `none` (mock) |
| `--wasm [all\|none\|newest\|<coord>]`… | Same vocabulary and coord rules as `--docker` (repeat the flag for several coords — see note below), for the WASM cells (pglite, sqlite-wasm-OO1). When real on the full matrix, WASM runs in its own sequential phase (two-phase split). | `none` (mock) |
| `--native [all\|none\|newest\|<coord>]`… | Same vocabulary and coord rules as `--docker` (repeat the flag for several coords — see note below), for the native SQLite drivers (better-sqlite3, bun_sqlite, bun_sql_sqlite, node_sqlite). `--native none` forces them to the mock — the cheap way to make a run fully mock. | `all` (real) |
| **Engine / runtime controls (neither axis — container lifecycle and runtime, not which cells run or which are real)** | | |
| `--docker-mode <reuse\|no-reuse>` | Container reuse policy. `reuse` sets `TESTCONTAINERS_REUSE_ENABLE=true`, keeps containers alive between invocations, and (in reuse mode only) runs a **docker preflight** before the test phases: a memory-budget check + a sequential cold-start warmup of the engines the run will hit, so they don't all start at once and OOM-kill each other on an under-provisioned host. `no-reuse` is hermetic and skips the preflight. See [`ENGINE_LIFECYCLE.md` § Docker preflight & sequential warmup](./ENGINE_LIFECYCLE.md#docker-preflight--sequential-warmup). The memory check **aborts the run** (exit 3, with how to raise the memory) when Docker is short — set `TSSQLQUERY_DOCKER_MEMORY_STRICT=0` to downgrade it to a warning and proceed. | `reuse` |
| `--docker-version <latest\|closest>` | Which image a real docker cell runs against. `latest` (default) uses the database's `newest` image for every cell. `closest` runs each real docker cell against **its own version folder's** image (e.g. `postgres/oldest` on a real PostgreSQL 17 instead of 18), so version-specific SQL can be confirmed on a real engine of that version. The map mirrors the version folders on disk — `ENGINE_IMAGES[<db>][<version>]` in [`test/lib/dockerImages.ts`](./lib/dockerImages.ts), one hand-maintained image per folder (the image may be a different repo); a version folder with no entry is a **hard error** (fails loud), and adding a tier means adding one entry — see [`ENGINE_LIFECYCLE.md` § Adding a version tier](./ENGINE_LIFECYCLE.md#adding-a-version-tier--the-maintenance-step). **Narrow by design**: `closest` also requires focused coords and at most one distinct image per engine (older images are separate containers that must not all start at once; two folders that map to the same image are fine). | `latest` |
| `--mode <parallel\|sequential>` | Parallel uses one worker per logical core (minus reserved); sequential runs everything in one worker. | `parallel` |
| `--shard [<1\|2\|3\|4>]` | Split the no-docker matrix into 4 memory-bounded shards, each its own runner invocation (memory freed between them → peak = biggest shard, not the sum). Bare = all four in sequence; `<n>` = only that shard. Full-matrix / no-docker only — rejects coords, `--coverage`, `--docker`, `--run-connectors`, `--run-versions`. See [Sharding the no-docker matrix](#sharding). | off |
| `--use-vitest` | Force the vitest **runner**, keeping the runtime the script was invoked with: under `bun run` it runs vitest on Bun (`bun --bun vitest`), so the Bun-only cells (`bun_sql_*`, `bun_sqlite`) still run against their engines; under `npm run`, vitest on Node. Implied by `--ui`. | off |
| `--use-node` | Force the **Node runtime** even under `bun run`. `bun test` needs Bun, so it implies the vitest runner (vitest on Node). The `coverage:report*` / `coverage:for-discover-tests*` scripts pass both flags. | off |
| `--use-bun` | Force the **Bun runtime** even under `npm run`: `bun test`, or vitest on Bun with `--use-vitest` — what the Bun-only cells need to run against their engines. Exclusive with `--use-node`. The `coverage:runners*` scripts pass `--use-vitest --use-bun`. | off |
| `--ui` | Launch `@vitest/ui` (implies `--use-vitest`). | off |
| `--isolate` | `bun test` only: run every test file in a fresh global, instead of each worker keeping one global and module registry across its files (`--no-isolate`). Use it to debug a test that only fails after another file ran in the same worker; slower, every file rebuilds its DB pool. Ignored under vitest. | off |
| **Reports & coverage** | | |
| `--report` | Emit test-execution report under `.test-report/`. | off |
| `--report-format <name>` | Repeatable. See [Test-execution report formats](#test-execution-report-formats). | runtime-dependent |
| `--coverage` | Emit coverage report under `.test-report/coverage/`. | off |
| `--coverage-format <name>` | Repeatable. See [Coverage report formats](#coverage-report-formats). | `html` |
| `--coverage-scope <library\|runners\|mappers\|all>` | Which source the coverage report measures: the library without its query runners, the query runners alone, the error mappers alone, or all of `src/`. See [Scope](#scope-which-source-files-end-up-in-the-report). | `library` |
| `--open` | After a green run, open the richest available HTML report. | off |
| **Narrowing (runtime-agnostic — translated to the active runner's spelling)** | | |
| `--update-snapshots` | Refresh the snapshots of the tests this run executes. Translated to bun's `--update-snapshots` / vitest's `--update` for you. | off |
| `--test-name-pattern <regex>` | Run only the tests whose name matches `<regex>`, composed with the path filter. Translated to bun's `--test-name-pattern` / vitest's `--testNamePattern` for you. | (none) |
| `--bail [<N>]` | Stop the run after `N` test failures (`N` defaults to 1). Emitted as `--bail=N`, accepted verbatim by both runtimes. `--bail 0` is rejected; omit the flag to disable bailing. | off |
| `--timeout <ms>` | Override the per-test timeout (positive integer ms). Translated to bun's `--timeout` / vitest's `--testTimeout`. `--timeout 0` is rejected. | `60000` |
| `--no-color` | Strip ANSI colors from the output (sets `NO_COLOR=1`, honoured by both runtimes). Also suppresses the WASM-phase color re-injection on a TTY. | off |
| `--sqlite-extensions` | Build the loadable extensions of SQLite (`test/runners/sqlite/extensions/`) with the C compiler of the machine and run the query-runner tests that load them; off, those tests are skipped without compiling anything (the usual runs and the CI). See [`RUNNER_TESTS.md`](./RUNNER_TESTS.md#running-them). | off |
| `--trace-files` | vitest only. A line to the standard error when each test file starts and ends, with the process that runs it (`[trace-files] <time> pid <pid> start\|end <file>`), written straight to the stream so it is in the log even when the process hangs. The CI runs its shards with it: the files of a hung shard that started and didn't end are the ones each worker was running, `grep -o '\[trace-files\].*' <log> \| awk '$5=="start"{s[$6]=$0} $5=="end"{delete s[$6]} END{for(f in s) print s[f]}'`. bun:test prints the name of each file it runs. | off |
| **Listing (enumerate, don't run — mutually exclusive)** | | |
| `--list-cells` | Print the connector-level cells the current coords/`--run-versions`/`--run-connectors` select, one per line, then exit without running. See [Listing cells or tests without running](#listing-cells-or-tests-without-running). | off |
| `--list-cells-with-mode [running\|all\|real\|mock\|skipped]` | Like `--list-cells`, but each cell is annotated with its real/mock/skipped mode under the current flags. Optional filter: `running` (default — cells that will run), `all` (incl. off/skipped), `real`, `mock`, `skipped`. See [Listing cells or tests without running](#listing-cells-or-tests-without-running). | off |
| `--list-files` | Print the `*.test.ts` files the current selection would run (filesystem walk, runtime-agnostic), then exit without running. See [Listing cells or tests without running](#listing-cells-or-tests-without-running). | off |
| `--list-tests` | Print the test *names* the current selection would run (vitest-backed), then exit without running. See [Listing cells or tests without running](#listing-cells-or-tests-without-running). | off |
| **Run summary (after a normal run)** | | |
| `--validation-summary [running\|all\|real\|mock\|skipped]` | After a normal run, print the same annotated block `--list-cells-with-mode` would — which cells were validated real vs mock. Same optional filter. See [The validation summary](#the-validation-summary). | off |

**Two axes.** *Axis 1* (positional coords → `--run-versions` →
`--run-connectors`) decides what **runs**; it only ever EXCLUDES cells.
*Axis 2* (`--docker` / `--wasm` / `--native`) decides what runs **real** vs
the **mock** among them. The two are orthogonal: `--run-connectors docker`
runs *only* docker cells; `--docker` makes (some) docker cells *real*. A cell
not selected as real for its kind falls back to the mock — the test body runs
either way, so no test is duplicated.

**Targeting specific cells real (the bug-fix flow).** The `<coord>` form of
`--docker` / `--wasm` / `--native` uses the same coord rules as the positional
args, with two things to keep in mind:

- **One token per flag — repeat it for more.** Each `--docker`/`--wasm`/`--native`
  consumes exactly the next token. To mark several cells real, repeat the flag:
  `--docker postgres/newest/pg --docker mariadb/newest`. Do **not** space-separate
  (`--docker postgres/newest/pg mariadb/newest`) — only the first token attaches
  to the flag; the rest fall through to the *positional* coords (Axis 1), silently
  narrowing the run instead of marking another cell real.
- **Cell-level granularity.** The real/mock gate keys on the cell
  `<db>/<version>/<connector>`, so a 4th-level `<file>` coord is **rejected with
  an error** — it would add no granularity (the cell is the unit). Drop the file
  segment: `--docker postgres/newest/pg`, not
  `--docker postgres/newest/pg/select.basic.test.ts`. (Positional Axis-1 coords
  *do* accept the `<file>` level — that narrows which tests **run**.)

Mixing a literal with a coord (`--docker all postgres/newest/pg`) errors; a coord
that matches no running cell of that kind warns as a no-op.

```bash
# One cell real, everything else mock — cheap regression while fixing a SqlBuilder.
bun run tests --docker postgres/newest/pg

# Two specific cells real — repeat the flag, don't space-separate.
bun run tests --docker postgres/newest/pg --docker mariadb/newest
```

**Every test runs in both modes.** With `--docker` off (default), a
docker-backed connector's real-DB branch is gated off but its SQL, params,
type and mock round-trip assertions still execute. Same for `--wasm` off and
pglite / sqlite-wasm-OO1. Native SQLite is real by default (`--native all`);
`--native none` routes it through the mock too.

```bash
# Full matrix, mocked docker/wasm, real native. Seconds under bun, under a minute under vitest.
bun run tests

# + real docker backends. Over 10 minutes with warm containers.
bun run tests --docker

# Smoke against real DBs but only on the newest version of each engine.
bun run tests --docker newest

# Skip older-version cells entirely (participation: not run at all).
bun run tests --run-versions newest

# Full matrix (docker + real WASM first phase; the WASM phase itself takes under a minute under bun).
# The WASM phase runs every wasm cell real, across all version tiers, plus the
# query-runner tests of those engines; then the parallel main pass.
bun run tests --docker --wasm

# Only WASM cells run, real WASM module.
bun run tests --run-connectors wasm --wasm

# Only docker-backed connectors run, against real containers.
bun run tests --run-connectors docker --docker

# Only the embedded SQLite drivers run (zero-infra, real by default). Under bun
# node_sqlite runs against Bun's own node:sqlite; `npm run tests -- --run-connectors native`
# runs it against Node's.
bun run tests --run-connectors native

# Bug-fix flow: validate one cell real, everything else cheap mock.
bun run tests --docker postgres/newest/pg

# Hermetic — fresh containers every run.
bun run tests --docker --docker-mode no-reuse

# Confirm a cell's version-specific SQL on a real engine of that version
# (postgres/oldest → a real PostgreSQL 17). Focused + one image per engine.
bun run tests postgres/oldest/pg --docker --docker-version closest

# The environment tests (the process in other zones, a database outside UTC)
# on every version of the engines, one pass per version (test/ENVIRONMENT_TESTS.md).
bun run tests:environments --docker --wasm --all-versions

# Fully mocked — even native SQLite routed through the mock.
bun run tests --native none
```

## Sharding

The no-docker matrix (the full mocked run plus the real WASM cells — what
`tests --wasm` covers) is **one logical CI job**, but run as a single
process it accumulates every test file's module graph (vitest `isolate:false`)
and peaks **~15.9 GB**. That is right at the **16 GB** CI-runner limit, where
**Node 26 OOMs** at the final aggregation (all tests pass, then the process
dies). `--shard` splits that one job into **4 memory-bounded groups**, each its
own runner invocation — so a group's module graph is freed when its process
exits and the peak is the **biggest shard**, not the sum (8.8 GiB under the CI
limit; the figures per shard are in
[`BENCHMARKS.md` § Sharding](./BENCHMARKS.md#sharding-the-no-docker-ci-split)).

```bash
# All four shards in sequence, one invocation (local equivalent of the 4 CI steps).
bun run tests --shard

# Just one shard — CI runs one step per shard so each gets its own readable log.
bun run tests --shard 1
```

Every test runs in **exactly one** shard. The partition of the cells is complete
and disjoint; the query-runner tests with a WASM engine are named by both shard 1
and shard 4 (`test/runners/` as a whole), and each shard runs what its selection
of engines leaves on, so nothing runs twice:

| Shard | Connectors | Mode |
|---|---|---|
| **1 · wasm** | `pglite`, `sqlite-wasm-OO1`, `sqlite-wasm-OO1-sync` — all versions, **real** — plus the query-runner tests with a WASM engine (`wasm_runner_test_files` in [`scripts/_test-common.sh`](../scripts/_test-common.sh)), docker and native off | **sequential** |
| **2 · sqlite-A** | `better-sqlite3(+sync)`, `node_sqlite(+sync)` | parallel |
| **3 · sqlite-B** | `bun_sqlite(+sync)`, `bun_sql_sqlite` | parallel |
| **4 · rest** | everything else — docker engines (mocked) + `documentation` + `types.negative` + the query-runner tests (`test/runners/`), WASM off, so the WASM runners' tests skip here | parallel |

The partition and the membership of each shard live in `shard_paths` in
[`scripts/_test-common.sh`](../scripts/_test-common.sh); CI runs one step per shard
([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)). File counts, wall times
and peak memory per shard: [`BENCHMARKS.md` § Sharding](./BENCHMARKS.md#sharding-the-no-docker-ci-split).

- **Shard 1 runs `sequential`** (`--no-file-parallelism` + `TSSQLQUERY_PARALLEL_DBS=false`)
  because the per-worker WASM module bootstrap is CPU-bound and murderous under
  parallel workers (see `getOrCreateSqliteWasm` in [`db/sqlite/runners.ts`](./db/sqlite/runners.ts)).
  It also gets a heap bump (`--max-old-space-size=8192`, node/vitest only) since a
  single sequential worker holds thousands of files' module graph at once. Unlike
  the two-phase `--wasm` flow there is **no double-run**: the WASM cells run only in
  shard 1 (real), never again mocked in another shard.
- **Full-matrix / no-docker only.** `--shard` defines its own connector/version
  partition and its own per-shard real/mock policy, so it rejects positional
  coords, `--coverage`, `--docker`, `--run-connectors` and `--run-versions`.
  Native SQLite stays real by default (`--native none` still forces the mock).
- **Opt-in.** Without `--shard` nothing changes — the normal WASM-phase +
  main-pass flow is untouched. Docker, focused, and coverage runs are unaffected.
- **Other ways to lower the peak don't serve.** vitest's `vmForks` and
  `vmThreads` pools keep it low but run each file in a realm of its own, where
  `instanceof` fails and the library's errors lose their reason (`UNKNOWN`);
  `isolate: true` takes hours; two workers with a bigger heap leave about 1 GB
  of margin.

CI calls `--shard` through the `test:no-docker:shard` package alias, one step per
shard; outside CI use the canonical `tests --shard` (see [Reserved names](#reserved-names)).

## Focused runs

When iterating on a single change and you do not want to wait for the full
matrix, pass one or more positional `<coord>` arguments to the same `tests`
script. Same flags either way — only delta is that `--wasm` becomes a
single-pass override in focused mode (the two-phase split fires only on the
full matrix).

Each positional argument is a path under `test/db/`; it can resolve to any
of four levels — database, version, connector, or a single test file:

```
<coord> = <db>[/<version>[/<connector>[/<file>]]]
```

| Level | What it is | Examples |
|---|---|---|
| `<db>` | Folder under `test/db/`. | `mariadb`, `mysql`, `oracle`, `postgres`, `sqlite`, `sqlserver` |
| `<version>` | Compatibility-version folder under `<db>/`. `newest` (= `Number.POSITIVE_INFINITY`), `oldest` (the `< lowest-breakpoint` zone), or the literal numeric breakpoint when one exists. `<db>/types.negative/` is a sibling for compile-time negatives — not a version folder — and is included only under `--run-connectors=all`. | `newest`, `oldest`, `8_000_017`, `10_005_000` |
| `<connector>` | Per-driver folder under `<db>/<version>/`. | postgres: `pg`, `postgres`, `bun_sql_postgres`, `pglite`; sqlite: `better-sqlite3`, `bun_sql_sqlite`, `bun_sqlite`, `node_sqlite`, `sqlite-wasm-OO1` |
| `<file>` | A single `*.test.ts` file inside `<connector>/` — narrowest focus. | `select.basic.test.ts` |

### Documentation tests are ordinary matrix cells

The doc-snippet SQL tests are **not a special case** — they are generated into the
matrix as a `documentation` connector in each db's `newest` version
(`test/db/<db>/newest/documentation/doc-code.generated.test.ts`), plus a synthetic
`general` db for the non-db templates
(`test/db/general/newest/documentation/<name>.generated.test.ts`). They are always
mock (self-contained), so `--docker`/`--wasm` don't apply to them, and
`--list-cells-with-mode` / `--validation-summary` report them as
`mock (documentation; always mock)` whatever the flags. For participation they
belong to the `docker` kind (`--run-connectors docker` runs them,
`--run-connectors wasm` / `native` don't). They're addressed with the same
four-level coords as any other cell:

```bash
bun run tests '*/newest/documentation'                              # every doc test cell
bun run tests postgres/newest/documentation                        # one db's doc cell
bun run tests general/newest/documentation                         # the non-db (general) docs
bun run tests postgres/newest/documentation/doc-code.generated.test.ts  # one file
```

The generated files are gitignored (`*.generated.test.ts`) and produced by
`bun run codegen:doc-code` from templates at
`test/templates/doc-code/newest/documentation/`. Full reference:
[`DOC_CODE_EXTRACTOR.md`](./DOC_CODE_EXTRACTOR.md).

```bash
# Level 4: single test file (the narrowest focus).
bun run tests postgres/newest/pg/select.basic.test.ts

# Level 3: one (version × connector) cell.
bun run tests postgres/newest/pg

# Same cell + real docker (container reused across runs by default).
bun run tests postgres/newest/pg --docker

# Level 2: whole version, every connector.
bun run tests postgres/oldest --docker

# Level 1: whole database, every (version × connector).
bun run tests postgres --docker

# Refresh this cell's snapshots — first-class flag, same spelling under
# both runtimes (npm needs its usual single `--` separator for script flags).
bun run tests postgres/newest/pg --docker --update-snapshots

# Pass runner-specific flags the script doesn't wrap through after `--`.
# (`--rerun-each` is a bun-only runner flag, shown under bun; vitest has its own.)
bun run tests postgres/newest/pg --docker -- --rerun-each 3

# Real WASM on a wasm cell — single pass (no two-phase split here).
bun run tests postgres/oldest/pglite --wasm --mode sequential
```

## Coord patterns

A coord can be a literal path, a glob, a brace-expanded set, or any
combination — all in any number of positional arguments. **The script
handles globs AND braces whether you quote the coord or not.**

```bash
# Single connector across every version folder.
bun run tests 'postgres/*/pg' --docker
bun run tests postgres/*/pg --docker

# Same, with --run-versions newest: the script keeps only the newest and
# types.negative paths of the expansion — only postgres/newest/pg actually runs.
bun run tests 'postgres/*/pg' --docker --run-versions newest

# Two connectors of one database, every version.
bun run tests 'postgres/*/{pg,postgres}' --docker
bun run tests postgres/*/{pg,postgres} --docker

# Multiple unrelated coords combined in one run.
bun run tests 'postgres/*/pg' sqlite/newest/bun_sqlite \
                    '{mariadb,mysql}/newest' --docker

# Glob across every database, one file pattern.
bun run tests '*/newest/*/select.basic.test.ts'
```

**Internals**: when a coord contains any of `*`, `?`, `[`, or `{`, the
script vets the string against a strict whitelist (alphanumerics,
`. _ / -`, and the pattern chars themselves) and asks bash to expand braces
+ globs in one shot. Anything outside that vocabulary is rejected before
any expansion runs.

A brace with a single name (`postgres/*/{pg}`) is not a brace for bash: it
stays literal and matches nothing. Write the plain path (`postgres/*/pg`).

To bake a file in every cell in one pass, glob all three levels:
`bun run tests '*/*/*/<file>.test.ts' --update-snapshots`.

An unmatched glob/brace expansion is an error (nullglob), not a silent
zero-test run. A coord that literally names a version folder other than
`newest` or `types.negative` (`postgres/oldest`, `mysql/8_000_017`) together with
`--run-versions newest` is rejected outright — that's an explicit contradiction.

## Narrowing inside a coordinate

`--test-name-pattern <regex>` runs only the tests whose name matches the
regex, composed with the path filter. It's a first-class script flag — the
script translates it to bun's `--test-name-pattern` or vitest's
`--testNamePattern` for you, so the spelling is the same under bun and npm.

```bash
# Run only the test(s) whose name matches the regex in this cell
bun run tests postgres/newest/pg --docker --test-name-pattern inner-join

# File + test-name regex
bun run tests postgres/newest/pg/select.basic.test.ts --docker --test-name-pattern inner-join

# File + test-name regex + snapshot refresh — canonical
# "update one test's snapshot" recipe
bun run tests postgres/newest/pg/select.basic.test.ts --docker \
              --test-name-pattern inner-join --update-snapshots

# Under npm: same first-class flags, same spelling. The only npm-ism is
# the single `--` separator npm requires for ANY script flag (the same
# one `--docker` already needs) — there is no SECOND `--` and no
# runtime-specific runner spelling:
npm run tests -- postgres/newest/pg/select.basic.test.ts --docker \
                 --test-name-pattern inner-join --update-snapshots
```

`--update-snapshots` only refreshes the snapshots of the tests the runner
actually executed, so combining it with `--test-name-pattern <regex>` (or a
narrow coord) is a safe way to fix one test's inline snapshot without
churning every other snapshot in the file or cell. Run unscoped over the
full matrix it rewrites **every** snapshot — the script prints a warning in
that case but still proceeds, so deliberate mass-regeneration stays
possible.

Pass-through after `--` remains the right tool for runner-specific flags the
script doesn't wrap — but for snapshot refresh and test-name filtering,
reach for the first-class flags.

These three runner behaviours are first-class so you don't have to
forward them after `--`:

- **`--bail [<N>]`** stops the run after `N` failures (default 1). In the
  iterate-on-one-cell loop (`tests <cell> --docker`), a broken canonical
  aborts immediately instead of waiting for the rest of the cell. Emitted as
  `--bail=N` — bun and vitest both accept it. `--bail 0` is rejected; omit
  the flag to keep running through failures.
- **`--timeout <ms>`** overrides the per-test timeout (default `60000`, the
  value baked into the runner config). Emitted as bun's `--timeout` /
  vitest's `--testTimeout`. Raise it to debug a slow docker-backed cell;
  lower it to fail-fast on a suspected hang instead of waiting the full 60s.
  `--timeout 0` is rejected.
- **`--no-color`** sets `NO_COLOR=1` (both runtimes honour it), keeping
  transcripts and `grep` / `tail` pipelines free of ANSI escapes.

```bash
bun run tests postgres/newest/pg --docker --bail          # stop at first failure
bun run tests postgres/newest/pg --docker --bail 3        # stop after 3 failures
bun run tests postgres/newest/pg --docker --timeout 180000 # roomier timeout for a slow cell
bun run tests postgres/newest/pg --no-color 2>&1 | tail   # clean, parseable output
```

## Listing cells or tests without running

Four terminal flags enumerate the selection and exit without running it:
cells (plain or mode-annotated), files, then test names. They are mutually
exclusive (pass only one).

### `--list-cells`

`--list-cells` prints the connector-level cells
(`test/db/<db>/<version>/<connector>`) that the current
coords / `--run-versions` / `--run-connectors` select — one per line, sorted — then
exits **without running any test**. It's runner-free and deterministic: a
drop-in replacement for the hand-rolled `for db in test/db/*/…` inventory
loop, and it honours every path filter for free because it lists exactly
the cells a real run would visit.

```bash
# Every active cell (matches the cell count tests:audit reports).
bun run tests --list-cells

# The exact set a propagation would touch — verify before copy-baking.
bun run tests 'postgres/*/{pg,postgres}' --run-versions newest --list-cells

# Only one connector type.
bun run tests --run-connectors native --list-cells

# A single file collapses to its owning cell.
bun run tests sqlite/newest/better-sqlite3/config.uuid-strategy.test.ts --list-cells
#   → test/db/sqlite/newest/better-sqlite3
```

A selection that resolves to no connector cell (e.g. a coord naming only a
`types.negative/` folder) prints a note to stderr and exits non-zero.

### `--list-cells-with-mode`

`--list-cells-with-mode` annotates cells with their mode under the *current*
flags. Unlike `--list-cells` — which lists only the selection —
`--list-cells-with-mode` considers the **whole matrix** and gives every cell
a verdict plus the reason, so you can see not just what runs but what's
**off and why**. (It's its own terminal flag — not a modifier — so the
listing is unambiguous.)

The per-cell **verdict**:

- `real` — runs against a real engine: `(docker)` / `(wasm)` / `(native)`.
- `mock` — runs, but against the mock, with the reason its kind's
  selection didn't include it: `(docker; needs --docker)`, `(wasm; needs
  --wasm)`, `(docker; --docker newest skips <version>)`, or `(docker; not in
  --docker coords)`. The `documentation` cells always say `(documentation;
  always mock)`.
- `skipped` — off, **excluded from the run** (the runner never sees it),
  with the reason (in precedence order): `(not selected: outside coords)`,
  `(excluded by --run-connectors <type>)`, `(excluded by --run-versions newest)`.

An **optional filter** selects which verdicts to print:

| filter | shows |
|---|---|
| *(omitted)* / `running` | the cells that run a body: `real` + `mock`. The default. |
| `all` | the whole matrix, including the off (`skipped`) ones. |
| `real` | only `real` cells. |
| `mock` | only `mock` cells. |
| `skipped` | only the off cells (any skip reason). |

```bash
# Default (running): only the cells that run; docker/wasm cells are mock
# without their flag, native is always real.
bun run tests 'postgres/*/{pg,pglite}' --list-cells-with-mode

# all → the whole matrix, each off cell labelled with why it's excluded.
bun run tests postgres/newest --run-connectors docker --docker --list-cells-with-mode all
#   …
#   test/db/mariadb/newest/mariadb               skipped (not selected: outside coords)
#   …
#   test/db/postgres/newest/bun_sql_postgres     real    (docker)
#   test/db/postgres/newest/documentation        mock    (documentation; always mock)
#   test/db/postgres/newest/pg                   real    (docker)
#   test/db/postgres/newest/pglite               skipped (excluded by --run-connectors docker)
#   test/db/postgres/newest/postgres             real    (docker)
#   …
#   -- 4 running cells: 3 real, 1 mock; 84 other cells skipped

# real keeps only the cells that bring up a real engine ("active cases").
bun run tests postgres/newest --docker --wasm --list-cells-with-mode real

# skipped → only the off cells; here, oldest excluded by --run-versions newest.
bun run tests postgres --run-versions newest --docker --list-cells-with-mode skipped
```

A footer tallies the **running** cells (real + mock) and, separately, the
count of **other cells skipped** — independent of the display filter:

```
-- 4 running cells: 3 real, 1 mock; 84 other cells skipped
```

The real/mock projection mirrors `isRealDbEnabled()` in
[`lib/backends.ts`](./lib/backends.ts) — the runtime source of truth for the real/mock gate — but stays a
runner-free bash computation, so `--list-cells-with-mode` is as instant as
`--list-cells`. (If the gate logic in `backends.ts` changes, the `cell_mode`
helper in [`scripts/_test-common.sh`](../scripts/_test-common.sh) must change
with it; a `KEEP IN SYNC` marker flags it there.)

### `--list-files`

`--list-files` prints the `*.test.ts` files the current selection would run
— one per line, sorted — then exits without running them. It's the
file-granularity sibling of `--list-cells`: the level you actually copy-bake
during propagation, and a clean input for a per-file loop.

Like `--list-cells` it's a **runner-free filesystem walk** — runtime-agnostic
and deterministic, no vitest needed. The `*.test.ts` glob mirrors the
runner's own include (`test/**/*.test.ts`), so the output is exactly the
file set a real run would visit, including in-scope `types.negative/` files.
The per-cell count matches the "N test files per cell" line in
`tests:audit`.

```bash
# Every test file in one cell (matches tests:audit's per-cell file count).
bun run tests postgres/newest/pg --list-files

# Only the native SQLite connectors.
bun run tests sqlite/newest --run-connectors native --list-files
```

> vitest also offers `vitest list --filesOnly`, but `--list-files` stays a
> filesystem walk on purpose: it works without vitest (so it's usable from a
> bun-only loop), is faster (no collection phase), and lists files by
> discovery rather than by whether they register a runtime test — which is
> what you want for inventory and propagation. `--list-tests` is the only
> listing flag that must defer to vitest.

### `--list-tests`

`--list-tests` prints the test *names* the current selection would run —
one full `file > describe > test` name per line — then exits without
running them. It's the tool for **reviewing what already exists before
deciding where to add coverage**, and for previewing which tests a
`--test-name-pattern` matches.

Unlike `--list-cells` (a pure filesystem walk), enumerating test names needs
a runner to collect them, and **bun has no collect-only mode** — so
`--list-tests` is **vitest-backed by design**: it always shells out to
`vitest list` regardless of how the script was invoked. It is the one flag
in the family that is not runtime-agnostic. Collection imports the test
files and evaluates their `describe`/`test` registration but **not** the
test bodies or `beforeAll` hooks, so no real DB is bootstrapped. It honours
the coord / `--run-versions` / `--run-connectors` path filter and `--test-name-pattern`.

```bash
# Every test name in one cell.
bun run tests postgres/newest/pg --list-tests

# Preview which tests a pattern matches before running with it.
bun run tests postgres/newest/pg --list-tests --test-name-pattern inner-join

# Machine-readable: pass --json through after `--`.
bun run tests sqlite/newest --run-connectors native --list-tests -- --json
```

`--list-cells`, `--list-cells-with-mode`, `--list-files` and `--list-tests`
are mutually exclusive — passing more than one is rejected (all are terminal
listing actions).

## The validation summary

`--validation-summary` is the run-time counterpart of
`--list-cells-with-mode`: instead of listing-and-exiting, it lets the run
proceed normally and then prints the same annotated real/mock block at the
end. It
answers, after the fact, **which cells were validated against a real engine
versus only the mock** — the "mock-validated vs real-validated" distinction
a coverage round reports when it closes (see
[`COVERAGE_RUNBOOK.md`](./COVERAGE_RUNBOOK.md)).

```bash
# Full matrix + the breakdown of what actually hit a real engine.
bun run tests --docker --validation-summary

# Only the real cells, for one database.
bun run tests postgres/newest --docker --wasm --validation-summary real
```

It takes the same optional filter as `--list-cells-with-mode`
(`running` — default, the cells that ran; `all`; `real`; `mock`; `skipped`)
and is identical in shape (same `cell_mode` projection). It is independent
of pass/fail and is mutually exclusive with the terminal listing actions
(those exit before any run could happen).

## Coverage

Pass `--coverage` to any of the test CLIs; output lands under
`.test-report/coverage/`:

```bash
# Whole matrix, mock-only, parallel — fastest coverage pass.
bun run tests --coverage

# Full real coverage (docker + WASM) over the full matrix. Sequential
# because --wasm + parallel + coverage on the full matrix is forbidden —
# see "Forbidden combinations" below. With coords it can stay parallel.
bun run tests --coverage --docker --wasm --mode sequential

# One cell.
bun run tests postgres/newest/pg --coverage

# Just the WASM cells. No coord, so it needs --mode sequential as well.
bun run tests --run-connectors wasm --wasm --coverage --mode sequential

# Under npm/vitest, prefix flags with `--`:
npm run tests -- --coverage
```

### Memory: keep `--report` off a full-matrix coverage run

The `coverage:*` package scripts deliberately do **not** pass `--report`.
`--report --report-format=html` (the test-execution SPA, `@vitest/ui`)
serialises **every** test result in one shot via `flatted.stringify`
(a `JSON.stringify` with a replacer, backed by a `Map` of every seen
object). At the matrix's size that single
serialisation blows past node's ~4 GB default old-space and dies with
`FATAL … CALL_AND_RETRY_LAST Allocation failed - JavaScript heap out of
memory` in `JsonStringify`/`MapGrow` — after the whole run already
passed. The coverage HTML (istanbul, one small `*.ts.html` per source
file) is not the culprit and is all you need to see what's uncovered, so
the coverage scripts emit that alone.

The coverage pass is a single un-shardable runner invocation, so vitest on
Node gets two heap settings of 8 GB:

- The **main vitest process**, which collects every file's results, always
  starts with `--max-old-space-size=8192` (coverage or not). The
  `VITEST_MAIN_HEAP_MB` environment variable overrides it.
- Under `--mode sequential`, the **coverage pass** also exports
  `NODE_OPTIONS=--max-old-space-size=8192`, for the single worker that holds
  the whole selection. Export your own `NODE_OPTIONS=--max-old-space-size=<MB>`
  to override it for the heaviest full-real `--docker --wasm` coverage runs.
  In parallel mode it isn't set: each worker holds only its slice.

For **src** coverage specifically, `coverage:report` (mock-only, parallel,
one connector per db) is enough: the only source that runs differently
under a real DB is the query runners, which are **excluded** from the
default coverage scope (see "Scope" below). Adding `--docker` / `--wasm`
therefore adds coverage only to out-of-scope driver code while costing far
more time and memory — reach for a real-backend pass only when you
specifically need one, not to see uncovered `src/`. The query runners have
their own report: see [Coverage of the query runners](#coverage-of-the-query-runners).

### Vitest is the recommended path for coverage

Bun ships a minimal coverage facility — lcov/text only, line-level data
with no column or branch info — and its test-exec reporter is limited to
`junit` and `dots`. The HTML test-execution SPA is vitest-only. Bun handles
both `--report` and `--coverage` natively, but the artifacts are leaner.

To use vitest when invoking via `bun run`, pass `--use-vitest`: it runs
vitest on Bun, so every cell — the Bun-only ones included — runs as under
`bun test`, with vitest's coverage stack (measured: the same numbers as
vitest on Node). Add `--use-node` for vitest on Node, which is what
the `coverage:report*` / `coverage:for-discover-tests*` scripts use: it is
faster than vitest on Bun for the mock-only library passes. `--ui` implies
`--use-vitest`.

Under Node, coverage needs Node 22.18 or later: [`mcr.config.mjs`](../mcr.config.mjs) imports the scopes from a
`.ts` module ([`test/lib/coverage/scopes.ts`](lib/coverage/scopes.ts)) with the native loader, which needs the type
stripping of Node. Like the lint, this is a requirement of development, not of the users of the library.

### Coverage of the query runners

The query runners (`src/queryRunners/*QueryRunner.ts` and the folders of
`src/queryRunners/`) are out of the default scope on purpose: their driver code only runs against a real engine and would dilute
the library's report. They have a report of their own:

```bash
bun run coverage:runners                      # html report, opens it
bun run coverage:runners:for-discover-tests   # json + json-summary + text-summary, no html
bun run coverage:runners:with-matrix          # the same plus every connector's newest cell
```

They run the query-runner tests ([`RUNNER_TESTS.md`](./RUNNER_TESTS.md)),
which call every exported runner directly against its engine, with
`--coverage-scope runners` and the docker and WASM connectors real
(`runners --docker --wasm`; the native ones are real by default), under
vitest on Bun (`--use-vitest --use-bun`). Without a runtime flag the tests
CLI runs on the runtime it was launched with (`bun run` → Bun, `npm run` →
Node), and each runtime runs what it can: the same command on Node works and
skips the Bun runners. `--use-node` forces Node under `bun run` and
`--use-bun` forces Bun under `npm run`; these scripts force Bun because Bun
runs every runner — the Bun ones only exist there, and Bun's `node:sqlite`
exercises `NodeSqliteQueryRunner`'s code the same way Node's does. A run
takes well under a minute with warm containers.
`:with-matrix` adds `'*/newest'` (several minutes, around 5 GB plus the engines)
to see what the cells add on top.

What a test runs in a process of its own (`resultOfOwnProcess` of
`test/lib/ownProcess.ts`, the scripts of the `ownProcess/` folders, and the
cases of the environment tests) counts in no coverage report, of any scope:
neither vitest's V8 coverage nor bun's follows a child process. Measured with
`ReservedReleaseFailure` and `LoggingQueryRunner` under both: the code only
their children run (the options `logTimestamps`, `logDurations` and
`paramsAsObject` of `ConsoleLogQueryRunner`, a release of Bun SQL that
rejects) shows 0 hits. A line uncovered there may be tested in a child: look
for its case in an `ownProcess/` script before adding one.

### Coverage of the error mappers

The error mappers (the `errorMappers/` folders of `src/queryRunners/`, one
per database and `src/queryRunners/errorMappers/`) turn a driver's error into an
`errorReason`; they are in neither the library nor the runners scope, and
have a report of their own, over the same query-runner tests (their
`error.*` scenarios provoke real errors on each engine, see
[`RUNNER_TESTS.md`](./RUNNER_TESTS.md#the-error-scenarios)):

```bash
bun run coverage:mappers                      # html report, opens it
bun run coverage:mappers:for-discover-tests   # json + json-summary + text-summary, no html
bun run coverage:mappers:with-matrix          # the same plus every connector's newest cell
```

`--coverage-scope all` covers runners, mappers and library in one report.

## Coverage report formats

| `--coverage-format` | Under vitest | Under bun |
|---|---|---|
| `html` (default) | istanbul `html` reporter from V8 coverage data; `.test-report/coverage/index.html` + one `*.ts.html` per source file | lcov + a post-render via [`test/lib/coverage/lcovToHtml.ts`](./lib/coverage/lcovToHtml.ts); `.test-report/coverage/index.html` |
| `text` | terminal table | bun's stdout table |
| `lcov` | `.test-report/coverage/lcov.info` | `.test-report/coverage/lcov.info` |
| `lcovonly` | lcov without summary | (errors) |
| `clover` | clover.xml | (errors) |
| `cobertura` | cobertura.xml | (errors) |
| `json` | full json | (errors) |
| `json-summary` | summary json | (errors) |
| `text-summary` | terminal summary | (errors) |
| `teamcity` | TeamCity service messages | (errors) |
| `monocart` | swaps `@vitest/coverage-v8` for `vitest-monocart-coverage`; native V8 byte-range coverage; SPA at index.html | lcov + a post-render via [`test/lib/coverage/lcovToMonocart.ts`](./lib/coverage/lcovToMonocart.ts); MCR's `html-spa` + per-file `.ts.html` drill-downs |

Under vitest you can pass `--coverage-format` multiple times to emit
several formats in one run, except `monocart`, which goes alone (it replaces
the coverage provider the other formats need). Under bun, multiple is supported only when the
combo doesn't target the same filename (i.e. `html + monocart` errors —
both write `index.html`).

**`html` vs `monocart` under vitest**:

- **Data granularity** — both consume V8 byte-range coverage. `html`
  projects bytes back to lines and paints each whole line green/red.
  `monocart` keeps byte-range data and paints **tokens** inside a line; adds
  a `Bytes` metric. Inside `a ?? b ? c : d` you can literally see which
  sub-expression fired.
- **Output shape** — `html` grows linearly with the source tree (one
  `*.ts.html` per file + istanbul assets). `monocart` is compact (one
  `index.html` + one minified `coverage-data.js`).
- **Both** open straight from `file://`; neither needs `vite preview` (that
  dance is only for the test-execution SPA).
- **Filtering** — `html` honours `coverage.include` / `coverage.exclude` from `vitest.config.ts`.
  `monocart` ignores them (running as a custom provider) and reads
  `sourceFilter` / `entryFilter` from
  [`mcr.config.mjs`](../mcr.config.mjs), which builds them from the same
  module as `vitest.config.ts` and the bunfig of bun
  ([`test/lib/coverage/scopes.ts`](lib/coverage/scopes.ts)).
- **When to pick** — daily coverage / CI green-red gate → `html`.
  Investigating a specific gap → `monocart`.

### Scope (which source files end up in the report)

`--coverage-scope` picks one of four scopes:

| Scope | Measures |
|---|---|
| `library` (default) | `src/` without the query runners, what only they use and their error mappers (`*QueryRunner.ts` of `src/queryRunners/` and its folders, the `errorMappers/` folders, the functions of SQLite, and the files of the folders of the databases only the runners use: the configuration of `pg`, the zones of the sessions, the outcome of a transaction of PostgreSQL, the rollback of MySQL and MariaDB, the parameters of SQLite) — the library's own code, with the files of `src/queryRunners/` every query runs through: the context of the query, the binding of the parameters, the zone of the process, the isolation levels, the outcome of a transaction, the plain temporal values, and the parameters of each database the binding uses (`postgreSqlParamTypes`, `mySqlMariaDBParamTypes`, `sqlServerParamTypes`, `oracleParamTypes`, `oracleParamMetadata`, and `postgreSqlDateTimeText`, which they and the connection import) |
| `runners` | the query runners and what only they use (`*QueryRunner.ts` of `src/queryRunners/` and its folders without their `errorMappers/` folders and without the parameters the library binds: the configuration of `pg`, the zones of the sessions, the parameters of SQLite, the functions of SQLite) — see [Coverage of the query runners](#coverage-of-the-query-runners) |
| `mappers` | the `errorMappers/` folders of `src/queryRunners/` alone — see [Coverage of the error mappers](#coverage-of-the-error-mappers) |
| `all` | every file under `src/` |

`test/**` and `src/undistributed/**` (not distributed) are never measured. No file is in two of `library`, `runners`
and `mappers`, and every other file of `src/` is in one. The scopes are written once, in
[`test/lib/coverage/scopes.ts`](lib/coverage/scopes.ts) (the scope of each file, and the one list written by hand:
the files of the folders of the databases the library binds every parameter with), and each tool reads the scope from
`TS_SQL_QUERY_COVERAGE_SCOPE`:

- [`vitest.config.ts`](../vitest.config.ts): `test.coverage.exclude` for `library`, so the report lists only the
  files the tests load, and `test.coverage.include` for the other scopes, from the module
- [`mcr.config.mjs`](../mcr.config.mjs): `sourceFilter` / `entryFilter`, from the module
- [`bunfig.toml`](../bunfig.toml): `coveragePathIgnorePatterns` — the `library` scope, a static copy of what the
  module gives (`bun test/lib/coverage/scopes.ts bun-ignore library`), because bun reads it before any code runs;
  for the others the script generates a bunfig from the module (`write_scoped_bunfig` in
  [`scripts/_test-common.sh`](../scripts/_test-common.sh)). bun's parallel workers only read the repo's
  `bunfig.toml`, so under `bun test` the `runners`, `mappers` and `all` scopes need `--mode sequential` (or
  `--use-vitest`).

[`CoveragePartition.test.ts`](runners/general/CoveragePartition.test.ts) derives from the imports of `src/` which
files of the folders of the databases are the library's (what the library reaches without going through a runner),
and checks the scopes of the module against it, the globs of each scope and the copy of `bunfig.toml`.

To narrow the report for a specific cell, use `tests <coord>` — coverage
then only sees files imported by that cell's tests.

`.test-report/` is wiped at the start of every run with `--report` or
`--coverage`, so older reports or different-format artifacts never seed the
next one.

## Test-execution report formats

`--report-format` is repeatable. Default depends on runtime — `html` under
vitest, `junit` under bun. Setting it implies `--report`.

Under vitest: pass-through (`html`, `default`, `verbose`, `dot`, `tap`,
`tap-flat`, `junit`, `json`, `tree`, `github-actions`).

Under bun: only `junit` (file → `.test-report/junit.xml`) and `dot` /
`dots` (terminal, compact one-char-per-test progress). Other formats error.
Multiple `--report-format` values are not supported (bun's `--reporter` is
single-valued); first one wins and a warning is printed.

**`dot` vs `dots` — use either.** The compact progress reporter is the one
format whose *name* differs between runners (bun's is `dots`, vitest's is
`dot`). The script accepts both as synonyms and normalises to the active
runner's real name, so `--report-format dot` works under bun and
`--report-format dots` works under vitest. `dot` is the documented canonical
(it matches the mocha/jest/vitest convention). This is also the answer to
"just give me terminal-only pass/fail progress" — there's no separate
`--quiet`/`--silent` flag (vitest has `--silent`, bun has none; this suite's
tests emit no `console.log` to silence anyway, and `… 2>&1 | tail` already
yields the summary on either runtime).

For the html test-execution SPA pass `--use-vitest`.

## Measuring the cost of the compiler

`measure:compiler` measures what a change of types costs the compiler: how many
types and instantiations tsc builds, the memory it uses and the time it spends
checking. It runs `tsc --noEmit --extendedDiagnostics --checkers 1` (tsgo, the
TypeScript 7 of the `typescript` package, from `node_modules/.bin`; never tsrs,
which writes no trace and counts other Types) once per program and prints one
line for each.

```bash
bun run measure:compiler                          # the default set, ~16 s
bun run measure:compiler postgres/types.negative  # only the programs named
bun run measure:compiler --save-baseline          # save the figures as the baseline
bun run measure:compiler --label before           # also keep this run in .measure/before.txt
bun run measure:compiler --trace postgres/newest/pg
npm run measure:compiler -- postgres/newest/pg    # under npm, behind `--`
```

It is a **heavy job**: one tsc program after another, ~1.2 GB each for a cell.
Run it alone ([One heavy job at a time](#one-heavy-job-at-a-time)), and never
next to anything that takes CPU, or the times mean nothing.

**What it measures.** Without coords: `src` (the root `tsconfig.json`, the
library alone, without `src/undistributed/statementConformance.ts`),
`conformance` (that file and what it imports: the cost of the types of the
statements, which it instantiates in every state, a canary of a change to them),
one `newest` cell per database (`postgres/newest/pg`,
`mysql/newest/mysql2`, `mariadb/newest/mariadb`, `sqlite/newest/bun_sqlite`,
`sqlserver/newest/mssql`, `oracle/newest/oracledb`) and
`postgres/types.negative`. With coords, only those: `src`, `conformance`,
`runners`, or the
coordinates of `validate:tests` (`<db>[/<version>[/<connector>[/<file>]]]`,
globs and braces). Each cell is one program built like the slice
`validate:tests` checks for it, with the same shared files (`test/lib`,
`test/templates`, `test/db/general`, the database's `runners.ts`,
`types.negative` and `domain`, and `src/` without the conformance, which no
test imports); `<db>/types.negative` is that slice without a cell.

**One checker.** With several checkers the number of types depends on how the
files fall among them, and adding files, even empty ones, changes it by tens of
percent (see [`BENCHMARKS.md`](./BENCHMARKS.md)). With `--checkers 1` Types and
Instantiations are exact and repeat run after run.

**The output.** One line per program: the number of errors, Types,
Instantiations, Memory used (K) and Check time (s). When a program has errors,
its first three error lines follow it, indented, without breaking the columns;
the exit code is then 1. A normal run compares each program with its line of
the baseline (`.measure/baseline.txt`, git-ignored), when there is one, and adds
the difference in % of Types, Instantiations and Memory used.
`--save-baseline` replaces the lines of the programs it measured and keeps the
others, and saves the version of the compiler in `.measure/baseline.compiler`:
the lines of another version are dropped, and a normal run against a baseline of
another version warns that its Δ compares two compilers.

**Which figures decide.** Types and Instantiations: they are exact, and they
are what a change of types moves. Memory used follows them and moves little.
Check time is noise of about ±3 % from one run to the next: don't read a
difference smaller than that.

**When to measure.** On a change of the public types, or of the types that walk
projections (`src/complexProjections/`, the result types of a select), always
before and after: `--save-baseline` on the tree without the change, then a
normal run with it. The baseline only means something against the same tree
of tests: a test added between the two runs adds its own types.

**A trace.** `--trace <coord>` measures a single program with
`--generateTrace .measure/trace` (git-ignored) and lists the declarations with
the most types. In the folder, `types_0.json` holds every type the checker
built, with its `symbolName` and `firstDeclaration`; `trace.json` is the
timeline of the check, to open in <https://ui.perfetto.dev>, where the long
`checkSourceFile`, `checkExpression` and `structuredTypeRelatedTo` slices name
the file and the position. A trace slows the compiler: its times aren't
comparable with a normal run.

The generated configs (`test/tsconfig.measure.*.generated.json`) are removed at
the end, also when the run fails or is interrupted.

## Aliases

Canonical (project-level):

| Alias | Equivalent |
|---|---|
| `tests:reopen` | Opens the previously generated report without re-running tests. Errors out clearly if neither `.test-report/index.html` nor `.test-report/coverage/index.html` exists. |

User-level shortcuts (personal — feel free to adjust). Both families scope
coverage to **one connector per database** (`--native none` + explicit
per-db coords, mock-only) — coverage-identical to the full matrix, since
the only source that runs differently per connector is `src/queryRunners/**`,
which is out of scope. The display ones (`coverage:report*`) wrap
`--coverage --open` under vitest and render the HTML report; the discovery
ones (`coverage:for-discover-tests*`) emit machine-readable coverage
artifacts only (no HTML, no auto-open) under `.test-report/coverage/` for
the AI to read when asked to suggest additional tests from the gaps. Each
family has an all-tiers default and a `:newest` variant narrowed to the
`<db>/newest/*` cells:

| Alias | Equivalent |
|---|---|
| `coverage:report` | `tests --use-vitest --use-node --coverage --native none --open <per-db coords>` |
| `coverage:report:newest` | same, but `<per-db newest>` cells only |
| `coverage:for-discover-tests` | `tests --use-vitest --use-node --coverage --coverage-format json --coverage-format json-summary --coverage-format text-summary --native none <per-db coords>` |
| `coverage:for-discover-tests:newest` | same, but `<per-db newest>` cells only |
| `coverage:runners` | `tests --use-vitest --use-bun --coverage --coverage-scope runners runners --docker --wasm --open` — see [Coverage of the query runners](#coverage-of-the-query-runners) |
| `coverage:runners:for-discover-tests` | same, with the discovery formats (`json`, `json-summary`, `text-summary`) and no html |
| `coverage:runners:with-matrix` | the discovery run over `runners '*/newest'` |
| `coverage:mappers` | `tests --use-vitest --use-bun --coverage --coverage-scope mappers runners --docker --wasm --open` — see [Coverage of the error mappers](#coverage-of-the-error-mappers) |
| `coverage:mappers:for-discover-tests` | same, with the discovery formats and no html |
| `coverage:mappers:with-matrix` | the discovery run over `runners '*/newest'` |
| `coverage:reopen` | Same script as `tests:reopen`. |

`<per-db coords>` = `mariadb/*/mariadb mysql/*/mysql2 oracle/*/oracledb
postgres/*/pg sqlite/*/better-sqlite3 sqlserver/*/mssql` (all version
tiers); `<per-db newest>` swaps the `*` for `newest`.

**The discovery alias**
(`coverage:for-discover-tests`) runs **one connector per database across
all version tiers** — coverage-identical to the full matrix (query-runners
are out of scope) at a fraction of the files, except for code that depends
on a configuration only another connector's cell sets. The all-tiers scope matters:
the version-gated emulation branches in the `SqlBuilder`s only light up
under the older tiers, so a newest-only pass leaves them dark. The
`:newest` variant narrows to the `<db>/newest/*` cells — cheaper, but blind
to those older-tier branches; reach for it only when older-version coverage
is redundant with the matching newest cell. Used by
[`COVERAGE_RUNBOOK.md`](./COVERAGE_RUNBOOK.md) as the input for
coverage-driven test generation.

## Forbidden combinations

`--coverage --wasm --mode parallel` on the **full matrix** is rejected
with exit 2. Coverage requires a single runner invocation, but `--wasm` in
parallel mode splits the full matrix into two phases (real WASM sequential
+ main parallel mocked) and merging the two coverage shards is fragile.
Pass `--mode sequential`, pass coords (a focused run never splits — `--wasm`
is a single-pass override there), drop `--wasm`, or drop `--coverage`.

The per-case rules (two phases, sequential coverage, shards, focused single
pass) and the measurements behind them are in
[`ENGINE_LIFECYCLE.md` § Running WASM real](./ENGINE_LIFECYCLE.md#running-wasm-real-the-problem-and-the-rule-per-case).

`--coverage-scope runners` / `mappers` / `all` under `bun test` in parallel mode is
rejected with exit 2: bun's parallel workers read only the repo's
`bunfig.toml`. Pass `--mode sequential` or `--use-vitest`.

When `--coverage` is set, a run that gets past that rejection (`--mode
sequential` or coords) bypasses the two-phase split entirely and runs everything
in one invocation with WASM real. The single-pass coverage report ends up cleaner
than two separately-collected shards would be. The rejection also applies to
`--run-connectors wasm --wasm --coverage` without coords: it would not split, but
it isn't focused either, so pass `--mode sequential` there too.

`--shard` is rejected (exit 2) alongside positional coords, `--coverage`,
`--docker`, `--run-connectors` or `--run-versions`: it defines its own
connector/version partition and per-shard real/mock policy, so those flags
would contradict it. See [Sharding the no-docker matrix](#sharding).

The rest of the rejected combinations, all with exit 2:

- `--list-cells`, `--list-cells-with-mode`, `--list-files` and `--list-tests`
  together: pass only one. `--validation-summary` with any of them: it prints
  after a run, and they exit before one.
- `--use-node` with `--use-bun`.
- `--run-versions newest` with a coord that literally names another version
  folder, as in [Coord patterns](#coord-patterns).
- `--run-connectors` with a value that leaves no paths to run (e.g.
  `runners/postgres --run-connectors native`).
- `--docker-version closest` without coords, without a real docker cell, or
  with more than one distinct image per engine.
- `--coverage-scope runners` / `mappers` / `all` without `--coverage`.
- `--docker` / `--wasm` / `--native` mixing a literal with a coord
  (`--docker all postgres/newest/pg`), or with a 4th-level `<file>` coord.
- `--coverage-format monocart` with another format under vitest, or with `html`
  under bun; a `--coverage-format` or `--report-format` the active runner doesn't
  have.
- `--bail 0` and `--timeout 0`.

## Reserved names

`test` and any `test:*` in `package.json` are **user-only aliases**. The
agent must use the canonical `tests` / `tests:audit` / `tests:stop-containers`
/ `tests:reopen` instead. If you see `test` / `test:foo` in `package.json`,
assume the user added it as a personal shortcut and **do not run it** unless
explicitly instructed. The one consumer besides the user is CI, whose steps call
`test:no-docker:shard`; the canonical spelling of the same run is `tests --shard`.
