# `test/` — coverage reference

How to measure the coverage of the suite, which source a report covers and in which formats it comes. The rest of the
flags are in [`CLI.md`](./CLI.md); the round that turns a report into tests, in
[`COVERAGE_RUNBOOK.md`](./COVERAGE_RUNBOOK.md).

- [Memory: keep `--report` off a full-matrix coverage run](#memory-keep---report-off-a-full-matrix-coverage-run)
- [Vitest is the recommended path for coverage](#vitest-is-the-recommended-path-for-coverage)
- [Coverage of the query runners](#coverage-of-the-query-runners)
- [Coverage of the error mappers](#coverage-of-the-error-mappers)
- [Coverage report formats](#coverage-report-formats)
- [Scope](#scope-which-source-files-end-up-in-the-report)
- [Aliases](#aliases)

Pass `--coverage` to any of the test CLIs; output lands under
`.test-report/coverage/`:

```bash
# Whole matrix, mock-only, parallel — fastest coverage pass.
bun run tests --coverage

# Full real coverage (docker + WASM) over the full matrix. Sequential
# because --wasm + parallel + coverage on the full matrix is forbidden —
# see CLI.md, "Forbidden combinations". With coords it can stay parallel.
bun run tests --coverage --docker --wasm --mode sequential

# One cell.
bun run tests postgres/newest/pg --coverage

# Just the WASM cells. No coord, so it needs --mode sequential as well.
bun run tests --run-connectors wasm --wasm --coverage --mode sequential

# Under npm/vitest, prefix flags with `--`:
npm run tests -- --coverage
```

## Memory: keep `--report` off a full-matrix coverage run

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
default coverage scope (see [Scope](#scope-which-source-files-end-up-in-the-report)). Adding `--docker` / `--wasm`
therefore adds coverage only to out-of-scope driver code while costing far
more time and memory — reach for a real-backend pass only when you
specifically need one, not to see uncovered `src/`. The query runners have
their own report: see [Coverage of the query runners](#coverage-of-the-query-runners).

## Vitest is the recommended path for coverage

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

## Coverage of the query runners

The query runners (`src/queryRunners/*QueryRunner.ts` and the folders of
`src/queryRunners/`) are out of the default scope on purpose: their driver code only runs against a real engine and would dilute
the library's report. They have a report of their own:

```bash
bun run coverage:runners                      # html report, opens it
bun run coverage:runners:for-discover-tests   # json + json-summary + text-summary, no html
bun run coverage:runners:with-matrix          # the same plus every connector's newest cell
```

They run the query-runner tests ([`RUNNER_TESTS.md`](./RUNNER_TESTS.md)) and
the environment tests ([`ENVIRONMENT_TESTS.md`](./ENVIRONMENT_TESTS.md)),
which call every exported runner directly against its engine, with
`--coverage-scope runners` and the docker and WASM connectors real
(`runners environments --docker --wasm`; the native ones are real by default), under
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

## Coverage of the error mappers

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

## Scope (which source files end up in the report)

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

## Aliases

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
| `coverage:runners` | `tests --use-vitest --use-bun --coverage --coverage-scope runners runners environments --docker --wasm --open` — see [Coverage of the query runners](#coverage-of-the-query-runners) |
| `coverage:runners:for-discover-tests` | same, with the discovery formats (`json`, `json-summary`, `text-summary`) and no html |
| `coverage:runners:with-matrix` | the discovery run over `runners environments '*/newest'` |
| `coverage:mappers` | `tests --use-vitest --use-bun --coverage --coverage-scope mappers runners --docker --wasm --open` — see [Coverage of the error mappers](#coverage-of-the-error-mappers) |
| `coverage:mappers:for-discover-tests` | same, with the discovery formats and no html |
| `coverage:mappers:with-matrix` | the discovery run over `runners '*/newest'` |
| `coverage:reopen` | Same script as `tests:reopen`. |

`<per-db coords>` = `mariadb/*/mariadb mysql/*/mysql2 oracle/*/oracledb
oracle/newest/oracledb-boolean postgres/*/pg sqlite/*/better-sqlite3 sqlserver/*/mssql` (all version
tiers); `<per-db newest>` swaps the `*` for `newest` and leaves out
`oracledb-boolean`.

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
