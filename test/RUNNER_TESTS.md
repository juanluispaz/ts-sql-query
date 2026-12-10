# `test/runners/` — the query-runner tests

The cell matrix under [`db/`](./db/) tests the library through a connection:
the query runner underneath is whatever each cell connects with, and it is
reached only the way the connection drives it. The tests under
[`runners/`](./runners/) go one level lower — the level everything else is
built on — and call each **exported query runner** directly, through the
`QueryRunner` interface, with hand-written SQL. They are what
[`coverage:runners`](./CLI.md#coverage-of-the-query-runners) measures.

They sit outside the matrix: no version tiers, no symmetry rule, no
`tests:audit` (which walks `db/` only). Each runner is tested as a whole,
whatever class hierarchy implements it.

## Layout

| Path | What |
|---|---|
| `runners/lib/runnerContract.ts` | `describeRunnerContract(...)`: the behaviour every runner promises — the five select shapes and their shape errors, inserts / updates / deletes with and without RETURNING, ids, procedures and functions, transactions (levels, access modes, nesting, the state guards), concurrent use, the rest of the interface and error classification |
| `runners/lib/errorScenarios.ts` | the real errors provoked per database (`error.*` tests) and how a connection that fails on purpose is reported — see [The error scenarios](#the-error-scenarios) |
| `runners/lib/raisedErrors.ts`, `runners/lib/documentedMappings.ts` | the codes the engine raises on demand (`raised.*` tests), with their expected reason read from the native mapping docs — see [The raised errors](#the-raised-errors) |
| `runners/lib/overADriverTransaction.ts` | `describeOverADriverTransaction(...)`: a runner created inside a transaction something else manages. The statements run in that transaction, and the runner neither begins a transaction inside it nor ends it. One `<db>/QueryRunnerOverADriverTransaction.test.ts` per database that has such a runner (PostgreSQL, MySQL, MariaDB, SQLite, SQL Server) |
| `runners/lib/deadlockRollback.ts` | `describeDeadlockRollback(...)`: a deadlock makes MySQL and MariaDB roll back the victim's whole transaction, and its runner must reject what follows instead of running it outside any transaction. `mysql/TransactionRolledBackByADeadlock.test.ts`, `mariadb/TransactionRolledBackByADeadlock.test.ts` |
| `runners/lib/dialects.ts` | the hand-written SQL per database: the probe tables, function and procedure the contract creates, and the statement shapes the SqlBuilders emit there (RETURNING / OUTPUT / RETURNING INTO, `from dual`, …). What a database can't do is a missing entry, and the matching test is skipped |
| `runners/lib/queryRunnerCalls.ts` | every executing `QueryRunner` method with the shape of what it returns, for the database-less tests |
| `runners/<db>/<Runner>.test.ts` | one file per driver runner: a factory for the runner (and its variants: `SynchronousPromise`, `allowNestedTransactions`, the `*PoolPromise` twin) handed to the contract, plus what is particular to it |
| `runners/general/mappers/` | the synthetic driver errors: one `<Mapper>.synthetic.test.ts` per error mapper — see [The synthetic driver errors](#the-synthetic-driver-errors) |
| `runners/general/` | the runners and functions that need no database: `MockQueryRunner`, `NoopQueryRunner`, `InterceptorQueryRunner`, `LoggingQueryRunner` / `ConsoleLog*QueryRunner`, the Bun SQL configuration checks, the functions `QueryRunner.ts` exports, and what the library does the same on every database: the registry of the data types (`DataTypeRegistry.test.ts`) a value source that doesn't change once created (`ValueSourceImmutability.test.ts`) and the lists the library only reads, accepted as readonly arrays (`ReadonlyInputs.test.ts`); also checks of the repository itself, as the links between its `.md` files (`MarkdownLinks.test.ts`) |

Particular cases live next to their runner: Oracle's commit outside a
transaction and its OUT binds (`oracle/OracleDBCommit.test.ts`,
`oracle/OracleDBOutBinds.test.ts`), SQL Server's isolation level on the
pooled connection and its parameter types
(`sqlserver/MssqlPoolQueryRunner.test.ts`, `sqlserver/MssqlParamTypes.test.ts`),
Oracle's `driverTypeOf` (`oracle/OracleDBParamTypes.test.ts`), and how the
PostgreSQL runners type a parameter, with a cast or sent typed, and the
`driverTypeOf` of postgres.js and PGlite (`postgres/PostgreSqlParamTypes.test.ts`).

One fix relies on driver internals and has a test watching each side of it:
`MssqlPoolQueryRunner` flags the connection of a transaction the server
aborted (mssql's `_acquiredConnection` / `hasError`) so the pool doesn't lend
it out at the transaction's isolation level.
`the-mssql-internals-the-aborted-transaction-fix-relies-on` fails when an
mssql upgrade removes those internals, and
`does-not-outlive-a-transaction-the-server-aborted` fails when the fix stops
working for any reason.

The same holds for any new fix that relies on driver internals: it comes
with a test of those internals, so a driver upgrade that removes them fails
loudly.

Bun SQL traps the tests already account for:

- The Bun SQL runners check the `Bun.SQL` instance they are given: its
  adapter must be the one the runner speaks, and the MySQL runner needs
  `foundRows: true` (`general/BunSqlConfiguration.test.ts`).
- `Bun.SQL` connects on the first query, not when it is created.
- Its row arrays carry extra properties (`count`, `command`): spread them
  before comparing with `toEqual`.
- When it connects it opens its whole pool (10 connections by default): a
  test gives it a small `max` (`max: 2`), or the engine runs out of
  connections (PostgreSQL allows 100).
- A test of a Bun SQL runner imports `bun` dynamically, inside the function
  that creates the runner (`const { SQL } = await import('bun')`): Node can't
  import `bun`, and a static import breaks the file under vitest on Node.

## The engines

A docker-backed runner test gets its engine from the same lifecycle the cells
use: `acquireRunnerTestDatabase()` in each `db/<db>/runners.ts` acquires the
`newest` image's container and the worker database bootstrapped with the
domain schema, and returns how to connect; the test builds its own driver
from it and `release()`s it at the end. PGlite, sqlite-wasm and the native
SQLite drivers open their own in-memory database.

Whether a test runs is decided like a cell's: `isRealDbEnabled(<db>, <kind>,
'newest', <connector folder>)`, so `--docker` / `--wasm` / `--native` (and
their coords, e.g. `--docker postgres/newest/pg`) select them too; a runner
whose engine isn't selected is skipped.

The tests that need an environment of their own (the process in another
zone, a database outside UTC), on every version of the engine, are the
environment tests, in `test/environments/`: see
[`ENVIRONMENT_TESTS.md`](./ENVIRONMENT_TESTS.md).

The runtime is the one the script was launched with — `bun run` runs the
tests on Bun, `npm run` on Node — and each runtime runs what it can: on Node
the Bun runners are skipped. `--use-node` forces Node under `bun run`, and
`--use-bun` forces Bun under `npm run`; Bun runs every runner, so the
`coverage:runners*` scripts pass `--use-bun` to measure them all.

A case that changes what isn't ours to change (a global, a setting of a
driver, the unhandled rejections of the process) runs in a process of its
own: a script in the `ownProcess/` folder next to its test, run with
`resultOfOwnProcess` (`test/lib/ownProcess.ts`). What only those scripts run
doesn't count in `coverage:runners` nor in any other coverage report (see
[Coverage of the query runners](./CLI.md#coverage-of-the-query-runners)).

## The error scenarios

The `error.*` tests check the error mappers (the `errorMappers/` folders of
`src/queryRunners/`) on real errors. Each scenario in
`lib/errorScenarios.ts` provokes one error on the engine — a duplicate key,
a missing table, a deadlock or a lock timeout between two sessions, a
statement cancelled from another session — and states the `errorReason` it
must be reported as, from what the error means, not from what the mapper
returns. Every runner of the database runs every scenario, so each one also
checks how that driver's error object is read (code, number, names).

- A scenario creates its own objects (`rt_err_*`) and drops them afterwards.
- `serverOnly` scenarios need a second session on the same database, or a
  condition an in-process engine doesn't survive; they skip on PGlite and
  SQLite. `onlyRunners` limits a scenario to the drivers the error depends
  on.
- A variant of a runner (nested transactions, `SynchronousPromise`) maps
  errors the same way and passes `errorScenarios: false`.

Besides them, each database server's runner is built with a wrong password,
a port nothing listens on and a database that doesn't exist —
`create(failure)`, from `acquireRunnerTestDatabase(failure)` — and every
runner runs a query on a connection it already closed
(`error.query-on-a-closed-connection`). Their coverage is
[`coverage:mappers`](./CLI.md#coverage-of-the-error-mappers).

## The raised errors

Most error codes have no condition a test can provoke — a full disk, a
corrupted page, a replication failure — but the engine can raise them on
demand: PostgreSQL's `raise exception ... using errcode`, MySQL and MariaDB's
`signal ... set mysql_errno`, Oracle's `pragma exception_init` + `raise`,
SQL Server's `raiserror` (only from 13000). The engine and the driver are
real; only the condition is not.

The `raised.<code>` tests take every code the native mapping docs
(`docs/databases/*/errors.md`) list, have the engine
raise it on a session of their own (replaced if the code breaks it), and
check the library reports the reason and subtype of its row: the docs are
the expectation, so a mapper change that doesn't update its row fails here.
Left out, with the reason in `raisedErrors.ts`: entries that depend on the
message or come from a connector, the client library's own codes (MySQL
`CR_*`), the Oracle codes the thin driver treats as a broken connection, and
the SQL Server messages that aren't in `sys.messages` or use a placeholder
`raiserror` doesn't take.

## The synthetic driver errors

What neither a real condition nor the engine can produce — a socket reset,
a pool closed under the runner, a TLS or SASL failure, a protocol message
the driver didn't expect, a corrupted SQLite file, an SQL Server error below
13000, the fallback paths a driver without error numbers would take — is
checked with error objects built in the shape the driver gives them
(`runners/general/mappers/`, helper `syntheticErrors.ts`). Each case names
where its shape comes from (the driver's source file, the engine's
documentation) and the reason its error means; the driver's own error class
is used when it exports one. A case goes through the mapper of the driver
(`get<Driver>ErrorReason` and `is<Driver>Error`), from the testing module of
the tests, as the runner of the driver asks it for an error that isn't a
`TsSqlError`; the mapping of the SQLite engine, which every SQLite driver
shares, comes from there too.

On MySQL and MariaDB the rows of the native mapping docs are also checked
there with the error as the engine sends it (`MySqlMariaDBDocumentedRows.test.ts`):
the number, the SQLSTATE and the English text of the engine's own error list
(`mySqlMariaDBServerErrors.ts`, the numbers the docs list). A `raised.<code>`
test sends HY000 and a text of its own, so a reason the real SQLSTATE or text
decides only shows here; a row of a server number missing from that file fails.

The shape they copy is guarded: each runner lists in `errorFields` the
properties its synthetic cases fill, and `error.driver-error-shape` checks a
real error of that driver still has them, so a driver upgrade that changes
its errors fails there.

## The params the SqlBuilders annotate

Some runners read more than the SQL and the values: what is recorded on the
params array as non-enumerable properties — the name and the category of the
type of each parameter and whether the database must receive its type
(forceTypeCast), kept by `addParam` and `addOutParam` (SQL Server binds with
them; Oracle declares a RETURNING OUT bind with them; postgres.js and PGlite send
a parameter typed with them), whether a mutation
carries a returning clause, a forced affected-row count, the query execution
name and metadata. All of it is the context of the query
([`src/queryRunners/QueryContextImpl.ts`](../src/queryRunners/QueryContextImpl.ts)), which a
runner receives as the last argument of each method; the runner tests build the params the
library would with `addParam` and `addOutParam` (`addTypedParam` in the contract), keep the
context of those params with `contextOf(params)` of `test/runners/lib/params.ts`, give it to
`executeQuery`, and set the rest on it (as `forcedAffectedRowCount`). Every context has the configuration of its
connection; a runner used alone gets the configuration of no connection, which answers as a connection without any
setting (`queryContextWithoutConnection()` of `test/lib/queryContextWithoutConnection.ts`).

## Running them

```bash
bun run tests:runners                 # all of them (docker and WASM runners skipped)
bun run tests:runners --docker --wasm # every runner against its engine (seconds, warm)
bun run tests runners/postgres --docker
bun run tests runners/sqlite --sqlite-extensions  # also the tests that build the extensions of SQLite
bun run validate:tests runners        # type-check them (part of the full validate:tests)
```

`runners` is a coordinate root of the `tests` CLI. The full matrix (`bun run
tests` with no coord) includes them. A full `--wasm` run and `--shard 1` run the
tests with a WASM engine real, in their sequential unit with docker and native
off; the main pass and shard 4 have WASM off, skip those and run the others, so
nothing runs twice. `--run-versions newest` and `--run-connectors` without a
`runners` coord leave them out.

The tests that load the extensions of SQLite built from `runners/sqlite/extensions/` (`SqliteDecimalFunctions`,
`SqliteUuidFunctions` and the loading tests of `SqliteExtensionsPage`) run only with `--sqlite-extensions`: they compile
the C sources with the compiler of the machine, which is slow and needs the headers of SQLite 3.53 or later, so the
usual runs and the CI skip them without compiling anything. Run them when the decimal or uuid functions of the library
for SQLite, or the page of the extensions, change (see [`runners/sqlite/extensions/README.md`](runners/sqlite/extensions/README.md)).

## Adding a runner

1. If its database is new, add a dialect to `lib/dialects.ts`.
2. Add `runners/<db>/<Runner>.test.ts`: build the runner in `create()` (from
   `acquireRunnerTestDatabase()` for a docker engine) and call
   `describeRunnerContract` with its dialect, its gate and the
   options that describe it (`pool`, `nestedTransactions`,
   `endWithoutTransaction`).
3. Add a test for anything particular to it, then check `coverage:runners`.
