# `test/` — engine lifecycle: containers, WASM, schema/seed, per-worker DBs

Reference for the shared infrastructure that brings real databases up, keeps
them warm across runs, isolates them per-worker, and revalidates schema/seed
when they change. Covers both **docker-backed engines** (postgres, mysql,
mariadb, oracle, sqlserver) and **in-process WASM engines** (pglite,
sqlite-wasm-OO1). Native SQLite drivers (better-sqlite3, bun_sqlite,
bun_sql_sqlite, node_sqlite) need no lifecycle — they're in-process and stateless
per-test by construction.

The corresponding code lives under [test/lib/containerLifecycle.ts](./lib/containerLifecycle.ts);
per-database wiring lives in `test/db/<db>/runners.ts`. See
[`PER_DATABASE_LAYOUT.md`](./PER_DATABASE_LAYOUT.md) for the per-DB convention.

For wall-time numbers see [`BENCHMARKS.md`](./BENCHMARKS.md). For the test
mutation safety contract that runs ON TOP of this infra see
[`TEST_LIB.md` § `testContext.ts` — mutation safety contract](./TEST_LIB.md#testcontextts--mutation-safety-contract).

- [Container reuse](#container-reuse)
- [Cross-invocation reuse](#cross-invocation-reuse)
- [Docker preflight & sequential warmup](#docker-preflight--sequential-warmup)
- [Narrowing the docker scope](#narrowing-the-docker-scope)
- [Version-specific docker (`--docker-version closest`)](#version-specific-docker---docker-version-closest)
- [Participation vs real/mock](#participation-vs-realmock)
- [Schema / seed change revalidation](#schema--seed-change-revalidation)
- [Per-worker test databases](#per-worker-test-databases)
- [WASM lifecycle](#wasm-lifecycle)
- [Stopping the reused containers](#stopping-the-reused-containers)

## Container reuse

Each docker-backed runner (postgres, mariadb, mysql, oracle, sqlserver) starts
its testcontainer **lazily on the first `ctx.up()` and keeps it alive for the
entire test process**, then leaves cleanup to Ryuk on process exit. That alone
collapses a full `bun test test/db/mysql/` from minutes (one start/stop per
`.test.ts` file) to seconds.

The keep-alive lives in `createContainerHandle()`
([`lib/containerLifecycle.ts`](./lib/containerLifecycle.ts)) and is wired by every `test/db/<db>/runners.ts` factory.

### Cross-invocation reuse

The next step is to share the container *across* `bun test` invocations via
testcontainers' standard `TESTCONTAINERS_REUSE_ENABLE` flag. The opt-in lives
in explicit `--docker-mode` flags:

`--docker-mode reuse` (the default for `tests`) sets
`TESTCONTAINERS_REUSE_ENABLE=true`. `--docker-mode no-reuse` clears it, giving
hermetic behaviour:

Run `--docker` under **bun** (`bun run tests …`) — with `--parallel --no-isolate`
it builds each cell's pool once per worker, is the fastest runtime on the real-DB
matrix and the only one that runs the Bun SQL cells real (see
[`BENCHMARKS.md`](./BENCHMARKS.md)). The container lifecycle below is identical
under both runtimes.

```bash
# Local iterative loop (default — reuse).
bun run tests --docker
bun run tests postgres/newest/pg --docker

# Hermetic — fresh containers every run.
bun run tests --docker --docker-mode no-reuse
```

**Rule of thumb: locally, leave the default.** The hermetic mode is for the
few situations where you genuinely need a fresh container (debugging a
startup-side bug, confirming a fix in cold conditions). Leaving the containers
running between invocations is intentional and acceptable — the time saved on
every iteration is much larger than the cost of a few residual `docker ps`
entries.

On the mysql cell, cross-process reuse brings a run from several seconds (cold,
in-process keep-alive only) to about a second; without the keep-alive at all a
run takes minutes.

### What "reuse" actually does at process exit

- **Reuse on**: Ryuk leaves containers alive at process exit. They keep
  running on the docker host until you stop them. The next test invocation
  matches them by image+config hash (label `org.testcontainers.container-hash`)
  and attaches instead of starting fresh. Schema + seed are re-applied
  once per worker process, by its first `ctx.up()` of the database, so stale data
  from a previous run is wiped.
- **Reuse off**: Ryuk kills containers as soon as the process exits. The next
  run pays the full cold start cost.

## Docker preflight & sequential warmup

Container reuse keeps engines warm *between* runs, but the **first** real
`--docker` run on a clean host still has to cold-start every selected engine.
Left to the lazy path, all of them start **simultaneously** the instant the
parallel pass begins — up to one worker per CPU, each calling `ctx.up()` at
once. On a Docker host sized below the matrix's needs that memory spike gets
the biggest container (usually SQL Server) OOM-killed, and the run dissolves
into dozens of `Failed to connect` / pool-exhaustion / `beforeEach/afterEach
hook timed out` failures that look like test bugs but are pure infrastructure
starvation. (The full matrix wants ≈ 9 GiB of Docker memory; Docker Desktop
defaults well below that.)

To stop that, `tests.sh` runs a **preflight** before the test phases — only in
reuse mode, and only when at least one docker cell is selected real. It lives
in [`test/lib/dockerPreflight.ts`](./lib/dockerPreflight.ts), driven by the
`real_docker_rep_cells` / `warmup_docker_engines` helpers in
[`scripts/_test-common.sh`](../scripts/_test-common.sh). Two steps:

1. **Resource check.** Read the Docker runtime's advertised memory
   (`getContainerRuntimeClient().info`) and compare it to a conservative
   estimate for the engines this run will actually use. When it's short this is
   a **hard error that aborts the run** (exit 3) with the exact numbers and
   platform-specific instructions for raising the memory — far better than
   letting the run dissolve into 50 cryptic connection timeouts. The block is
   on by default; set `TSSQLQUERY_DOCKER_MEMORY_STRICT=0` to downgrade it to a
   warning and proceed anyway. A daemon whose info can't be read is never
   blocked on (we don't fail on an unknown).

2. **Sequential warmup.** Bring the needed containers up **one at a time**,
   waiting for each to become healthy before the next, so the cold-start
   memory cost is spread over time instead of stacked. The shell hands the
   preflight one candidate cell per (engine × version folder); it resolves each
   to its docker image through the hard `ENGINE_IMAGES` map and **dedups by
   image**, then drives a representative cell's `ctx.up()` (then `ctx.down()`)
   once per distinct image — that reuses the *exact* container builder the
   runners use, so the reuse hash matches and the workers attach to the
   container started here, and it front-loads the once-per-container schema-hash
   validation too. Under the default `latest` every folder resolves to the
   newest image, so it collapses back to one warmup per engine; the log names
   the resolved image (e.g. `mariadb: ready (mariadb:13.0)`), never the
   arbitrary version folder that drove it.

Why reuse-only: a container started in a separate preflight process survives
to the test workers solely because reusable containers are exempt from Ryuk
reaping. Under `--docker-mode no-reuse` it would be reaped the moment the
preflight exits, so the warmup is skipped there (the cold-start storm is
inherent to hermetic runs).

The warmup is **best-effort**: a slow image pull or transient daemon hiccup
warns but does not abort the run (the lazy per-cell acquire retries). The one
fatal outcome is the resource block above — and it's fatal by design, because
the single highest-impact fix for the underlying problem is **giving Docker
more memory**. The preflight makes the shortfall obvious and the warmup softens
the peak, but neither manufactures RAM the host doesn't have, so a short host is
stopped up front rather than allowed to fail slowly.

### Flaky docker runs on macOS

On Apple Silicon the SQL Server, Oracle and MySQL 5.7 images run emulated
as amd64 (see the notes in [`lib/dockerImages.ts`](./lib/dockerImages.ts)),
so they are slower and more fragile there. A docker failure seen only on
macOS is environmental until proven otherwise: rerun the test alone, and
take the Linux CI as the reference.

### Failures that are the memory or the disk of Docker

- **Oracle 21** (`oracle/oldest`) fails with connections cut when memory is short: run it again with
  `--mode sequential`.
- **SQL Server** empties its plan cache under memory pressure, and
  `test/runners/sqlserver/SqlDataTypeParams.test.ts` reads the type of a parameter from it: run that file alone.
- **An engine that doesn't start** may have no disk left: the images of every version take tens of GB. Remove the images
  that aren't in [`ENGINE_IMAGES`](./lib/dockerImages.ts).

## Narrowing the docker scope

Container reuse cuts the *startup* tax. `--docker newest` cuts the *matrix*
tax: only cells under `<db>/newest/*` keep their real-DB branch — older docker
versions transparently fall back to the mock for that run.

```bash
# Real backends only on `newest`; older versions go through the mock.
bun run tests --docker newest
```

Same shape as `--wasm` (a narrower scope than the full matrix), different
motivation:

- `--wasm` exists because real WASM is CPU-bound and dominates wall time when
  imported under parallel workers.
- `--docker newest` exists because most regressions surface on any recent
  version of an engine. Hitting `oldest` is only worth the wall-time cost when
  you're investigating something version-specific — backward-compatibility
  shims, deprecated SQL, fall-back code paths, etc.

The gate sits in [`test/lib/backends.ts`](./lib/backends.ts):
`isRealDbEnabled(db, 'docker', version, connector)` returns `false` when the docker selection is `newest` and the cell's version
is not `newest`. The version/connector are derived from the cell's `spec.label`
(`<version> / <connector>`); no per-cell changes are needed when a new
connector or version is added.

Default is `none` (docker cells mock). For an even finer scope, pass coords:
`--docker postgres/newest/pg` makes just that cell real and the rest mock.

When mixing flags:

| Combination | What runs real |
|---|---|
| `--docker` (= `all`) | every docker cell hits its real DB |
| `--docker newest` | only `<db>/newest/*` docker cells real; older versions mock |
| `--docker postgres/newest/pg` | only that cell real; every other docker cell mock |
| `--docker newest --wasm` | newest docker cells real, WASM phase real, older docker cells mock |

## Version-specific docker (`--docker-version closest`)

The test matrix organises each database into version folders on disk —
`test/db/<db>/<version>/`, where `<version>` is `newest`, `oldest`, and any
intermediate zone. By default every cell runs against the database's `newest`
image whatever its own folder, so a `postgres/oldest` cell emits pre-18 SQL yet
only ever runs on postgres 18.

`--docker-version closest` closes that gap. Each real docker cell runs against
**its own version folder's image**, so you can confirm the version-specific SQL
runs on a real engine of that version:

```bash
bun run tests postgres/oldest/pg --docker --docker-version closest
# → postgres/oldest/pg runs on a real postgres:17-alpine (not 18)
```

Default is `latest` (the normal behaviour). `closest` is opt-in.

### The map mirrors the file system

The image map lives in [`test/lib/dockerImages.ts`](./lib/dockerImages.ts):
`ENGINE_IMAGES[<db>][<version>]` gives the docker image the `<version>` folder
runs against. The folder names follow
[`PER_DATABASE_LAYOUT.md`](./PER_DATABASE_LAYOUT.md#version--compatibility-version-folders):
`newest` (compat `+∞`), `oldest` (a value below the lowest breakpoint), and the
literal value of each jump of capability between (e.g. `10_005_000`). Every image tag
is **pinned** (no floating `latest`), and may be a **different repository**
(pre-23ai Oracle → `gvenzl/oracle-xe`, not `gvenzl/oracle-free`). No
`compatibilityVersion` arithmetic, no "closest-below" guessing — one deliberate,
hand-maintained image per folder.

The map has **one entry per version folder**: the folder name is the key.

A `closest` cell whose version folder has **no entry** is a **hard error** — it
fails loud (with the exact `db/version` and how to fix) rather than silently
running on the wrong engine. SQLite has no container, so `closest` never touches
its cells.

### Adding a version tier — the maintenance step

When you create a new `test/db/<db>/<version>/` folder, add **one** entry to
the matching engine map in [`test/lib/dockerImages.ts`](./lib/dockerImages.ts):

```ts
// ENGINE_IMAGES['<db>']
'<version>': '<repo:tag>',   // e.g. oldest: 'postgres:17-alpine'
```

Pick a **pinned** image whose engine version matches the folder; it may be a
different repo/tag. If it is a **new repository** not already matched, add its
prefix to [`tests-stop-containers.sh`](../scripts/tests-stop-containers.sh) (the
existing `postgres:` / `mysql:` / `mariadb` / `mcr.microsoft.com/mssql/server` /
`gvenzl/oracle-xe` prefixes already cover their older tags). The tier's cells are made by
copying `newest`, editing what the version doesn't offer and baking (see
[`NEW_DATABASE.md` § Adding a compatibility version](./NEW_DATABASE.md#adding-a-compatibility-version)).
Then verify with
`bun run tests <db>/<version>/<connector> --docker --docker-version closest`;
the runner logs `[docker-version] <db>: using <image>` when the container starts.

### Narrow by design (memory)

The older images are SEPARATE keep-alive containers (kept per-image by
[`createContainerRegistry`](./lib/containerLifecycle.ts) — each with its own
reuse hash / `lockKey`). Starting two of them for one engine at once would blow
past the Docker memory budget the [preflight](#docker-preflight--sequential-warmup)
guards. So `closest` is gated with two hard errors (each with a fix-it message):

- it **requires focused coords** — never a full-matrix run, and
- the selection may need **at most one distinct image per engine**. Two version
  folders that resolve to **different** images (two containers) are rejected;
  two folders that resolve to the **same** image (e.g. `mysql/8_000_000` and
  `mysql/8_000_017` → `mysql:8.0`) are fine — the registry keys keep-alive
  handles by image, so they share one container started once.

Because "do these folders share an image?" is a fact of the hard `ENGINE_IMAGES`
map, the check is not recomputed in bash: `assert_closest_docker_ok` hands the
resolved real-docker cells to [`dockerVersionGuard.ts`](./lib/dockerVersionGuard.ts),
which resolves each to its image via the map and prints the
`<db> / <version> → <image>` summary up front (the runner also logs
`[docker-version] <db>: using <image>` when a non-`newest` container starts), so
the mapping is visible without guessing.

Stopping: `tests:stop-containers` matches the older-version images too — the
`postgres:` / `mysql:` / `mariadb` / `mcr.microsoft.com/mssql/server` prefixes
already cover their older tags, and `gvenzl/oracle-xe` covers pre-23ai
Oracle — so a version-specific container is cleaned up like any other.

### Why it exists

Every tier (`oldest`, and any intermediate) emits SQL for its own version, and a
normal run only ever validates that SQL against the latest engine. This mode is
the tool that closes the gap: when a tier's SQL changes, or when a new tier folder
adds its one image-map entry (above), `--docker-version closest` confirms the
version-specific SQL executes on a real engine of that version.

## Participation vs real/mock

`--docker newest` flips the real/mock gate but keeps every docker test
running (older versions mock). `--run-versions newest` is a different axis —
it filters the **file set** the runner walks (Axis 1, participation), so
older-version cells are not even enumerated:

| Flag | Older-version cells |
|---|---|
| `--docker newest` | run, against the mock (real/mock axis) |
| `--run-versions newest` | not run at all (participation axis) |

Practical use: coverage runs. Older-version coverage is almost always a
subset of the newest cell's coverage (same SQL builder, same expressions), so
feeding the runner the older tiers only pads the report.
`--run-versions newest` skips them — about a quarter of the files remain, and the
wall time drops at least as much (see [`BENCHMARKS.md`](./BENCHMARKS.md)). Without
a coord it also leaves out the query-runner tests (`test/runners/`), which have no
version tiers.

Focused runs (`tests <coord>`) accept `--run-versions newest` too, and combine it
with the multi-coord / glob / brace-expansion support to address arbitrary
slices of the matrix:

- Single-segment coord (`tests postgres --run-versions newest`): the run expands to
  `<db>/newest/` + `<db>/types.negative/`.
- Glob coord (`tests 'postgres/*/pg' --run-versions newest`): the script expands the
  glob, then keeps only the `<db>/newest` and `<db>/types.negative` paths of the
  expansion. So `postgres/*/pg` resolves to just `postgres/newest/pg`, and
  `mysql/*/mysql2` to just `mysql/newest/mysql2`.
- Brace expansion (`tests 'postgres/*/{pg,postgres}' --run-versions newest`): the same
  filter, whether you quote the coord or not.
- Multi-coord (`tests 'postgres/*/pg' sqlite/newest --run-versions newest`): combine
  literals, globs, and brace-expanded sets in a single invocation.
- A coord literally naming any other version folder (`postgres/oldest`,
  `mysql/8_000_017`) combined with `--run-versions newest` is rejected outright as an
  explicit contradiction.
- Coords under `runners` are not narrowed: the query-runner tests have no version tiers.

`tests --run-connectors wasm --run-versions newest` drops the older-version WASM entries
from the WASM path set too.

## Schema / seed change revalidation

The container reuse model could otherwise cause a footgun: edit `schema.sql`
or `seed.sql`, run the suite again, attach to the warm container with last
week's data. The infra protects against it.

Every docker runner hashes the **content** of `schema.sql` + `seed.sql` the
first time a process acquires its container (so once per
`bun test` invocation, not once per test file). The hash lives in
`hashSqlFiles()` ([`lib/containerLifecycle.ts`](./lib/containerLifecycle.ts)) and
the comparison against the value stored in a small `tssqlquery_meta` table living in a
dedicated control database is per-engine logic in `test/db/<db>/runners.ts`
(see for instance `validateOrResetForReuse` in [`postgres/runners.ts`](./db/postgres/runners.ts)).

Outcomes:

- **Hash matches** → the warm container is still in sync with the source
  files. Nothing to do; each worker loads its schema and seed as usual.
- **Hash differs** → wipe every worker test database from scratch and
  recreate the control database with the new hash. Each worker then
  loads its schema and seed into its empty database.
- **Meta table missing** (fresh container, never validated) → same as
  "hash differs": create the control database and stamp the hash. No worker
  reset is needed since the container starts empty.

The reset is the idiomatic "throw away the database and start over" for each
engine (`DROP DATABASE … CREATE DATABASE …` for mysql/mariadb/sqlserver,
`DROP USER tsapp_w<N> CASCADE … CREATE USER …` for oracle,
`DROP DATABASE tssqlquery_w<N> WITH (FORCE) … CREATE DATABASE …` for
postgres) — no per-table enumeration, so removed/renamed/orphan objects from
a previous schema are simply gone.

Across parallel workers the validator holds an engine-native advisory lock
(`pg_advisory_lock`, `GET_LOCK`, `sp_getapplock`, `DBMS_LOCK`) so the reset
runs exactly once even when several worker processes attach simultaneously.
The cost is paid once per process when the schema actually changed; if it
didn't, the validator is a single `SELECT … LIMIT 1`.

The cross-process serialisation of the first acquire is in
`withCrossProcessLock` ([`lib/containerLifecycle.ts`](./lib/containerLifecycle.ts)) —
a lockfile under `os.tmpdir()` keyed by the docker image name. Without it, the bun
workers all calling `withReuse().start()` at the same instant race past
testcontainers' `fetchByLabel` (no container has the hash label visible
yet) and each create their own container.

You don't need to do anything to opt in — this runs automatically whenever
`TESTCONTAINERS_REUSE_ENABLE=true` (and harmlessly on cold containers too).

## Per-worker test databases

Every docker runner gives each worker process its own test database —
`tssqlquery_w1`, `tssqlquery_w2`, … (for Oracle: users `tsapp_w1`,
`tsapp_w2`, …). The worker id is read from `BUN_TEST_WORKER_ID` /
`VITEST_POOL_ID` / `JEST_WORKER_ID` by `workerId()`
([`lib/containerLifecycle.ts`](./lib/containerLifecycle.ts)); when none is set (serial single-process invocation) everyone shares "worker 1"
and the database simply becomes `tssqlquery` / `tsapp`. The dedicated control
database `tssqlquery_meta` is disjoint from the worker databases so the reset
logic doesn't have to special-case "the database that owns the hash row".

Net effect: a worker's commit never leaks into another worker's view, so the
mutation safety contract (`withRollback` / `withCommit` / `withReseed` — see
[`TEST_LIB.md`](./TEST_LIB.md#testcontextts--mutation-safety-contract))
stays intra-worker and parallel test runs are safe by default.

The model is **parallel by default**; the opt-out is `--mode sequential` on
`tests` (the script sets `TSSQLQUERY_PARALLEL_DBS=false`, the runner adapter
then forces a serial pool and the per-worker DB infra collapses to a single
shared `tssqlquery` / `tsapp` — see `parallelDbsEnabled()` in
[`lib/containerLifecycle.ts`](./lib/containerLifecycle.ts)). The CLI handles
the runner-specific flag — `--parallel` for `bun test` (serial out of the
box), `--no-file-parallelism` for vitest (parallel out of the box).

The dedicated WASM phase (full-matrix `--wasm` two-phase split) is always
sequential; WASM is CPU-bound and parallel buys nothing. A focused /
connection-typed WASM run (`tests --run-connectors wasm --wasm`) is a single pass
that defaults to parallel — pass `--mode sequential` if you want the same shape
as the WASM phase.

## WASM lifecycle

WASM connectors (pglite, sqlite-wasm-OO1) run in-process: the WebAssembly
heap loads inside the worker process and the engine answers queries from
there. The two costs that make them their own gating category:

1. **Per-worker bootstrap**. PGlite's `PGlite.create('memory://')` spins up
   a full WASM-hosted PostgreSQL on first call. Without amortisation those
   hundreds of milliseconds, repeated per test, dominate postgres-matrix wall
   time. Per-process memoisation (see `getOrCreatePglite()` in
   [`postgres/runners.ts`](./db/postgres/runners.ts))
   drops that to a single startup per worker; per-file `up()` just re-applies
   schema + seed.
2. **CPU-bound under parallel workers**. Several workers bootstrapping WASM
   in parallel saturate the CPU; the docker pass overlapping them then
   doesn't get full parallel benefit. That's why the full-matrix `--wasm`
   flag triggers a **sequential WASM pass first** (the WASM cells plus the
   query-runner tests with a WASM engine, docker and native off), before the
   parallel main pass (which runs the WASM cells again, mocked, and skips the
   WASM runners' tests) — the WASM cost lands serially, not competing with the
   docker workers.

In focused mode (`tests <coord> --wasm`) the two-phase split doesn't fire —
`--wasm` runs the WASM cells real in a single pass.

### Running WASM real: the problem and the rule per case

Two costs decide how a real-WASM run is shaped, and they pull differently:

- **CPU** — every worker bootstraps its own PGlite and sqlite-wasm module.
  Mixed with the other cells in a parallel pass, those bootstraps compete with
  the docker and native workers for the CPU: the run gets slower than running
  the WASM cells on their own, sequentially (measured on
  `coverage:runners:with-matrix`: over a minute more mixed in parallel, against
  under a minute for the whole sequential WASM phase of the full matrix).
- **Memory** — one runner process holding the whole matrix (its module graph
  plus every result, or every coverage map) is what grows: the mocked matrix +
  real WASM in one vitest process peaks ~16 GB, which a 16 GB CI runner
  cannot hold. Running WASM in parallel does not by itself blow memory up:
  `coverage:runners:with-matrix` (every connector's `newest` cell, WASM real in
  parallel) stays around 5 GB across all bun/vitest processes, close to the same
  run with WASM mocked.

So each case gets the shape that avoids the cost it would otherwise hit:

| Case | Problem | Rule the CLI applies |
|---|---|---|
| Full matrix, `--wasm` (no coverage) | CPU contention if WASM mixes with the parallel pass | **Two phases**: real WASM alone and sequential first (with the query-runner tests of the WASM engines), then the parallel main pass with WASM mocked |
| Full matrix or `--run-connectors` without coords, `--wasm --coverage` | coverage needs ONE runner invocation, so it cannot use the two phases (merging two coverage outputs is fragile), and mixing WASM into the parallel pass is the contention above | **Rejected in parallel mode** (exit 2): pass `--mode sequential` — one sequential pass, WASM real inside it |
| No-docker CI (`--shard`) | memory: the whole mocked matrix + WASM in one process OOMs the 16 GB runner | **Shards**: four separate invocations, WASM real in shard 1 (with the query-runner tests of the WASM engines), sequential — memory frees between them |
| Focused (`tests <coord> --wasm`), with or without `--coverage` | the cell set is small, so neither the contention nor the memory reaches a problematic size | **Single pass, parallel** allowed — `coverage:runners:with-matrix` uses it: one coherent report in several minutes, the contention costs over a minute |

If a focused coverage run ever grows to where the contention matters, the way
out is the same as on the full matrix: `--mode sequential`. A two-pass run with
merged coverage (vitest's blob reporter + `--merge-reports`) is possible but
not wired: it is the merge the full-matrix guard avoids.

When `--wasm` is off, every WASM cell still runs — its SQL + params + type +
mock round-trip assertions all fire — but the WebAssembly module is never
imported. The cell falls back to the mock for its real-DB branch.

`process.on('beforeExit', ...)` closes the PGlite instance cleanly so
`bun test` doesn't exit with code 99 (pending-background-work).

## Stopping the reused containers

There is **no obligation** to stop the reused containers between runs — that
is the whole point. They consume some RAM in the background while you
iterate, and the next `bun run tests --docker` (or `tests <coord> --docker`)
invocation attaches to them in ~1 s instead of paying the full container
start-up. `tests:stop-containers` isn't a clean-up step: the maintainer runs it
whenever no tests are running, and an agent, without asking, only when it changes
the kind of run: when it switches between the older-version engines and the newest
ones (after a round of `--docker-version closest` or `--all-versions`, whose
older-version engines would take the memory of the newest ones in a whole
`--docker` run), so the engines aren't started over and over. Before switching it
runs what it can on the engines already up, so each switch is paid once. A
subagent never runs it.

One exception, by memory and not by mode: the `closest` step of `gate:real`
([`scripts/gate-real.sh`](../scripts/gate-real.sh), run by the maintainer or the
coordinator of a round) runs the older versions in three groups (PostgreSQL,
MariaDB and MySQL; SQL Server; Oracle) and stops the containers between them as
well as before the first and after the last. Each older version keeps its
container up until the next stop (one per image: the eight older folders of
PostgreSQL, MariaDB and MySQL share six images, since `mysql/8_000_000` and
`8_000_017` both run `mysql:8.0`, and `mariadb/10_003_003` and `oldest` both run
`mariadb:10.3`), and all of them together (six light ones, two of SQL Server,
one of Oracle) don't fit in the memory of Docker. The group of SQL Server does
leave its two containers up at once, one after the other (each `closest`
invocation still starts one image per engine, [§ Narrow by design](#narrow-by-design-memory)):
about 6.2 GB at rest by the figures of [`CLI.md`](./CLI.md#one-heavy-job-at-a-time), which fits in the ~11.7 GB of the Docker
VM with nothing else up. No engine is started twice for it, since each group
uses engines of its own. A failed
stop ends the step, with its log.

The command:

```bash
bun run tests:stop-containers
```

(`npm run tests:stop-containers` works the same — it's the same shell script
under the hood.)

The helper matches by image, so it only touches containers from this project —
it leaves unrelated testcontainers projects on your host alone.
