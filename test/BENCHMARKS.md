# `test/` — wall-time benchmarks

Reference numbers for the `test/` matrix (now **~428k tests / ~27.9k files**, see
[Latest measurements](#latest-measurements)) under each invocation regime, on a 12-logical-core reference machine (macOS, warm reused
containers when docker is involved), measured one run at a time. Use when picking
a workflow. The bun and vitest columns are **not** an identical-workload
comparison — some connectors only run real under one runtime (see the ‡ caveat
under [Cross-runtime timings](#cross-runtime-timings)). Update after the matrix
grows materially or a runtime changes its isolation model.

These are timings of the test suite. The speed and the garbage of the library itself (building
queries, converting values, reading results) are measured by the bench, [`bench/README.md`](./bench/README.md).

Companion to [`CLI.md`](./CLI.md) (how to run things) and
[`ENGINE_LIFECYCLE.md`](./ENGINE_LIFECYCLE.md) (why docker is the bottleneck once
it's on).

- [Latest measurements](#latest-measurements)
- [The one lever that matters: no per-file isolation](#the-one-lever-that-matters-no-per-file-isolation)
- [Cross-runtime timings](#cross-runtime-timings)
- [Bun: `--parallel --no-isolate`](#bun---parallel---no-isolate)
- [Sharding: the no-docker CI split](#sharding-the-no-docker-ci-split)
- [The tools of the compiler API](#the-tools-of-the-compiler-api)
- [Practical workflow](#practical-workflow)

> **History note.** Up to Bun 1.3, `bun test --parallel` always implied
> `--isolate` (a fresh global per file) with no opt-out, so bun rebuilt every
> cell's DB pool on every file and the real-DB matrix took hours under it; the
> matrix ran under node + vitest (`isolate: false`). Bun 1.4.0 added
> `--no-isolate` for `--parallel`, which `scripts/_test-common.sh` now passes by
> default — and with it bun is the faster runtime on every loop measured below,
> mocked and real. The default runner is **bun** since then.

## Latest measurements

Measured 2026-11-08 under Bun, on the full matrix including the query-runner tests
(**403,342 tests, 26,379 files**; 394,961 pass and 8,381 are skipped). The other tables of this file are dated runs at the matrix size each
one states: use them to compare regimes and runtimes, and this one for the current cost.

| Invocation | Selection | Wall |
|---|---|---|
| `bun run tests` (mocked main pass) | 403,342 tests / 26,379 files | **11 s** |
| `bun run tests --wasm`, the sequential WASM unit | 63,360 tests / 4,114 files | **38 s** |
| `bun run tests --docker --wasm`, its main pass (cold containers, measured 2026-11-05 on 24,857 files) | the full matrix | **788 s (~13 min)** |
| `npm run tests -- --run-connectors native` (Node, measured 2026-11-07, before the `sqlite3` cells were removed) | 208,165 tests pass | **22 s** |

## The one lever that matters: no per-file isolation

Almost the entire runtime story reduces to **per-file isolation**.

By default a test runner tears the environment down and re-imports every module
between files. At over 20k files that re-import is the dominant cost: the module
graph — including [`lib/containerLifecycle.ts`](./lib/containerLifecycle.ts),
whose `memoizeSharedRunner` caches the real-DB connection pool + schema bootstrap
in a module-level closure — is rebuilt per file, so the memoisation is defeated
and the **pool + schema bootstrap is rebuilt once per file** instead of once per
worker.

Both runtimes are configured to skip it: vitest with `isolate: false` in
[`vitest.config.ts`](../vitest.config.ts), bun with `--parallel --no-isolate`
(passed by `run_phase` in [`scripts/_test-common.sh`](../scripts/_test-common.sh)).
Each worker then **reuses its module graph across every file it runs**, so the
memoisation holds: one pool per worker, not one per file.

Controlled A/B under bun 1.4.4 on the 22 530-file matrix (toggling only the flag):

| Selection | bun `--parallel` (isolated) | bun `--parallel --no-isolate` | Speed-up |
|---|---|---|---|
| `tests --run-versions newest` (5 598 files, mocked) | 16.8 s | **2.1 s** | **~8×** |
| `tests` (22 530 files, mocked) | 62 s / 6.7 GB | **9.9 s / 3.8 GB** | **~6×** |
| 5 newest docker cells (oracledb, mssql, pg, mysql2, mariadb; 1 387 files, real) | 207 s | **114 s** | **~1.8×** |

The same lever was measured for vitest when the matrix was ~4.1k files
(`isolate: true` → `false`: mocked newest 79 s → 9.5 s, `postgres/newest/pg`
243 pool builds → 12). The effect is structural — pool/import amortised per
worker vs rebuilt per file — and holds at any size.

## Cross-runtime timings

Same commands under both runtimes, both without per-file isolation, measured when
the matrix had ~22.5k files (12-core macOS, sequential — never two runs at once);
for the current cost under bun see [Latest measurements](#latest-measurements).
Peak RSS is the summed resident memory of the test processes (the docker engines
are on top — see [Practical workflow](#practical-workflow)):

| Invocation | bun wall / peak | vitest wall / peak | Reading |
|---|---|---|---|
| `tests --run-versions newest` (mocked) | **~2 s** | ~17 s | not identical work‡ |
| `tests` (mocked, 357 246 tests / 22 530 files) | **~10 s / 3.8 GB** | ~48 s / 4.0 GB† | not identical work‡ |
| 5 newest docker cells (1 387 files, warm) | **114 s / 1.8 GB** | 143 s / 3.0 GB | same docker cells |
| `tests --docker` (warm containers) | **670 s / 2.7 GB** | 729 s / 9.0 GB | bun runs MORE real cells‡ |
| `tests --docker --wasm` (warm containers) | **742 s / 3.7 GB** (WASM phase 27 s) | ~9:00 (17k-file matrix) | — |

**† vitest's mocked run is memory-heavy.** At this size each worker carries a
large accumulated module graph — the accumulation that peaks ~15.9 GB and OOMs
the 16 GB CI runner on Node 26 (see [`CLI.md` § Sharding](./CLI.md#sharding)).
The main vitest process, which collects every file's results, also outgrows
V8's ~4 GB default heap on the full matrix: `run_phase` in
[`scripts/_test-common.sh`](../scripts/_test-common.sh) starts it with
`--max-old-space-size=8192` (workers keep the default). Without it the run dies
with "heap out of memory", or crawls in GC just under the limit (~2.5× slower).

**‡ The `bun` and `vitest` columns are NOT the same workload.** The docker
connectors `pg` / `postgres` / `mysql2` / `mariadb` / `oracledb` / `mssql` and the
`better-sqlite3(-sync)` driver run real under both runtimes. The
rest split by runtime:

- **real only under bun**: `bun_sql_postgres`, `bun_sql_mysql` (docker) and
  `bun_sqlite(-sync)`, `bun_sql_sqlite` (embedded) — they import `bun` /
  `bun:sqlite`;
- **real under both, against different engines**: `node_sqlite(-sync)` —
  `node:sqlite` is a different implementation under each runtime (Bun ships its own since 1.4), so
  each run validates its own runtime's.

Under `--docker`, bun therefore validates 11 more docker cells against their
engine than vitest does — and is still faster — while vitest validates Node's
`node:sqlite`, which is cheap.

## Bun: `--parallel --no-isolate`

`--no-isolate` (Bun 1.4+) lets each `--parallel` worker keep one global object and
module registry across the files it runs: the `memoizeSharedRunner` cache, the
per-worker databases keyed on `BUN_TEST_WORKER_ID` and their live pools survive
from one file to the next, exactly as under vitest's `isolate: false`. The price
is the same as vitest's: a file can see what an earlier file in the same worker
left behind (module-level state, unclosed handles). The suite is written for that
model — every cell resets its fixture per test (`ctx.reset()` / `onReseed`).

To debug a test that only fails after another file ran in the same worker, run
with `--isolate` (`bun run tests <coord> --isolate`): it restores bun's default
fresh-global-per-file mode for that run (slower — every file rebuilds its pool).
The flag is ignored under vitest.

Serial mode (`--mode sequential`, no `--parallel`) never isolated and is
unaffected.

## Sharding: the no-docker CI split

The mocked matrix + real WASM run as one **vitest** process peaks ~15.9 GB and
OOMs the 16 GB CI runner on Node 26 at the final aggregation. `--shard` splits it
into four mutually-exclusive groups (no overlap), each a separate runner
invocation so memory frees between them — peak = biggest shard, not the sum. CI
runs one step per shard (node + bun); bun's unsharded mocked run peaks far lower
(3.8 GB), but the shards keep both CI jobs on the same partition. Partition +
rationale: [`CLI.md` § Sharding](./CLI.md#sharding).

| Shard | files now § | vitest wall † | peak RSS ‡ |
|---|---|---|---|
| 1 · wasm (real, **sequential**) | 3 496 | ~53 s | 4.8 GiB |
| 2 · sqlite native A | 5 820 | ~8 s | 8.8 GiB |
| 3 · sqlite native B | 5 820 | ~8 s | 6.3 GiB |
| 4 · rest (docker mocked + docs + query-runner tests) | 8 558 | ~10 s | 8.4 GiB |
| **all four in sequence** | | ~83 s | biggest shard |

§ Per `shard_paths` in [`scripts/_test-common.sh`](../scripts/_test-common.sh). The
four query-runner test files with a WASM engine are listed by both shard 1 and
shard 4, so the column adds up to four more than the matrix's 23 690 files; their
tests run once, in the shard whose engines are on.
† 12-core macOS, unconstrained, vitest 5 when the matrix had 22.5k files. ‡ peak resident
memory under the **CI limit** (`--cpus=4 --memory=16g`, Node 26, Linux; measured
with vitest 4 on the 17k-file matrix) — the
number that matters here, ~7 GB under the ~15.9 GB single-process peak. Shard 1 is
sequential (the WASM module bootstrap is per-worker; running it parallel is
catastrophic) and gets `--max-old-space-size=8192` on node.

## `validate*`: the compiler

`validate`, `validate:tests` and `validate:tests:newest` compile with tsrs, the port of TypeScript 7 to Rust; `build` and `measure:compiler` with tsgo, the `tsc` of the `typescript` package, which the users of the library compile with (`validate:tests --compiler tsgo` checks the matrix with it, as the release flow does). tsrs 7.1.0-rc.1 and tsgo 7.1.1-rc gave the same diagnostics byte for byte: no error on the repo, and the six `types.negative` cells with their `@ts-expect-error` directives disabled (891 to 947 errors each, with `--pretty false` and `--pretty true`) and a copy of `postgres/newest/pg` with two columns of its domain changed (829 errors). Wall time and peak RSS (`/usr/bin/time -l`) on 12 cores and 24 GB, with the engines of the tests up in Docker, half the cores as checkers where the script sets them:

| Command | tsgo 7.0.2 | tsgo 7.1.1-rc | tsrs 7.1.0-rc.1 |
|---|---|---|---|
| `validate` (`src/`) | 0.3 s / 0.6 GB | 0.2 s / 0.3 GB | 0.1 s / 0.16 GB |
| `validate:tests postgres/newest/pg` | — | 1.0 s / 1.4 GB | 0.4 s / 0.67 GB |
| `validate:tests <db>/types.negative` | — | 0.3 s / 0.46–0.49 GB | 0.16 s / 0.23–0.24 GB |
| `validate:tests` (the whole split) | 96 s / 8.1 GB | 46 s / 4.7 GB | 16 s / 2.1 GB |
| `validate:tests:newest` (one program) | ~19 GB (not run next to the engines) | 33 s / 9.1 GB | 4 s / 6.1 GB |
| The whole matrix as one program (`test/tsconfig.json`) | past 17 GB | stopped at 12.9 GB after 7 min swapping | 19 s / 7.2 GB |
| `build` | 0.4 s / 0.6 GB | 0.3 s / 0.34 GB | — |

With tsrs, the whole matrix in one program fits in 16 GB; the split stays as it is, which is a decision of its own. The `measure:compiler` programs with tsgo 7.1.1-rc against 7.0.2 (one checker): Types between −0.64 % and +0.05 % and Instantiations between −0.09 % and +0.14 %, Memory used −40 % on `src`, −45 % on `postgres/types.negative` and −52 % on each newest cell, and about half the check time. tsrs counts about 0.1 % fewer Types for the same program and writes no trace, so a baseline of `measure:compiler` is of tsgo and of one version, which `.measure/baseline.compiler` keeps.

## `validate:tests`: the checkers of tsc

TypeScript 7 checks the files of a program in parallel (`--checkers`, 4 by default), each checker building the types its files reach, so more checkers repeat more types. [`scripts/validate-tests.sh`](../scripts/validate-tests.sh) gives each slice half the cores, at least 4. The whole split on 12 cores with tsgo 7.0, two runs each where there are two (wall time, peak):

| Checkers | Wall time | Peak |
|---|---|---|
| 2 | 199 s | 8.1 GB |
| 4 (the default of tsc) | 165 s, 139 s | 8.2–8.3 GB |
| 6 (half of 12 cores) | 115 s, 107 s | 7.9–8.2 GB |
| 8 | 135 s, 122 s | 7.8–8.1 GB |
| 12 | 142 s | 7.9 GB |

The number of types tsc reports in parallel depends on how the files fall among the checkers: adding files, even empty ones, can change it by tens of percent with no change in the code. To compare the cost of a change of types, measure with `bun run measure:compiler` (`--checkers 1`, see [CLI.md § Measuring the cost of the compiler](CLI.md#measuring-the-cost-of-the-compiler)).

## The tools of the compiler API

The code index, the audit and the authoring tools read TypeScript through the API of TypeScript 7.1, with tsrs as
the server ([`lib/TS_API.md`](./lib/TS_API.md)); before 2026-12-06 they used TypeScript 6 in process. Measured
2026-12-06 on 12 cores and 24 GB, one job at a time, wall time and peak RSS (for the API: the client and the
server together, sampled every second):

| Tool | TypeScript 6 | API of 7.1, tsgo server | API of 7.1, tsrs server |
|---|---|---|---|
| `tests:index:newest`, the same index | 346 s / 10.2 GB | 254 s / 11.1 GB | 69 s / 9.3 GB |
| `tests:index:newest` with the identical test files resolved once and the refs no index name can join left out | — | — | **15 s / 4.3 GB** |
| `tests:index` (full scope), the same | — | — | **29 s / 5.0 GB** |
| `tests:index:newest -- --no-resolve` | — | — | 8 s / 3.1 GB |
| `tests:audit` (whole matrix, 0 problems) | 389 s / 2.3 GB | — | 280 s / 1.5 GB |
| `tests:propagate` + `tests:mark` + `tests:sync-transform` over one file of every cell of a database | 2.4 s / 0.6 GB | — | 2.5 s / 0.3 GB |

The index of the API is the one of TypeScript 6, row for row ([`lib/TS_API.md`](./lib/TS_API.md#how-it-was-checked));
of the last two rows' index, 4713 of the 8091 test files of the newest scope (26,873 in the full one) are twins of
another file of their database, and 6.2 M test refs become 1.4 M.

## Practical workflow

> **Every number in this file assumes the machine is otherwise idle, and that is
> a requirement, not a caveat.** Never run two heavy jobs at once (whole matrix,
> the whole `validate:tests` and `validate:tests:newest`, `measure:compiler`, `tests:audit`, `tests:index*`, the
> example suites; a tsrs run over `src/`, one cell or a probe is light, see CLAUDE.md): the whole-matrix
> vitest run peaks ~15.9 GB, `validate:tests:newest` ~6.1 GB with tsrs and the per-connector split ~4.7 GB with tsgo, so together
> they exceed a 16 GB box and the OOM-killer takes one out (`EXIT=137`, usually
> with no summary printed). The survivor is worse than useless — CPU starvation
> pushes tests past the 60 s per-test timeout, and a contention timeout looks
> exactly like a real regression. Discard and re-run alone; never interpret.
> **The engines count against the same budget.** With `--docker`, the containers
> hold ~7.2 GB at rest (SQL Server ~3.1, Oracle ~2.6, MySQL ~0.8, MariaDB ~0.36,
> PostgreSQL ~0.32) inside a Docker VM provisioned ~11.7 GB of host RAM — and
> `--docker-mode reuse` (the default) keeps them up BETWEEN runs, so they compete
> with a later `tsc` too. `bun run tests:stop-containers` releases them.
>
> Full rule: [`CLI.md` § One heavy job at a time](./CLI.md#one-heavy-job-at-a-time).

**Default runner: bun** (`bun run tests …`) for the `test/` matrix — fastest on
every loop and the lowest memory, and the only runtime that runs the Bun SQL cells
against their engines. vitest stays fully supported; CI runs both, and the publish
pipeline stays on npm/Node.

- **Daily iteration (mocked)**: `bun run tests` (~10 s) or
  `bun run tests --run-versions newest` (~2 s). `bun run tests <coord>` for a
  single cell.
- **Validate one cell against real-DB cheaply**: `bun run tests <cell>` — the
  embedded SQLite cells (`better-sqlite3`, `bun_sqlite`, `bun_sql_sqlite`,
  `node_sqlite` against Bun's `node:sqlite`, and their `-sync` twins) are real at
  mock-loop speed. See
  [`DESIGN.md` § Real-DB validation](./DESIGN.md#real-db-validation) for the cost
  tiers.
- **Pre-merge confidence**: `bun run tests --docker --wasm` — every docker, WASM
  and bun-embedded cell runs against its real engine. **Then**
  `npm run tests -- --run-connectors native`, which runs the `node_sqlite`
  cells (and their `-sync` twin) against Node's `node:sqlite` — under bun they
  run against Bun's.
- **WASM-touching changes**: `bun run tests --run-connectors wasm --wasm`.
- **No-docker CI (memory-bounded)**: `bun run tests --shard` runs the four CI
  shards in sequence; peak = biggest shard, not the sum. See
  [`CLI.md` § Sharding](./CLI.md#sharding).

**Refreshing the docker rows** (macOS 12-core reference; one run at a time, never
two in parallel — same machine skews both):

```sh
# warm the engines once, then time the second run
bun run tests --docker --wasm
/usr/bin/time -p bun run tests --docker --wasm          # "real" = wall
/usr/bin/time -p npm run tests -- --docker --wasm       # the vitest column
bun run tests:stop-containers                           # tear the engines down after
```

Needs enough Docker VM disk for all five engines up at once (oracle + mssql are
the big ones); free space first if the run aborts with "no space left on device".

CI keeps both runtimes green (both jobs run `tests --shard`, one step per shard,
through the `test:no-docker:shard` alias), and the publish pipeline stays on npm/Node — see [`CLAUDE.md`](../CLAUDE.md).
