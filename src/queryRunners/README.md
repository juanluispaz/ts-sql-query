# The query runners

This folder has what reaches the database: the `QueryRunner` interface, the bases a query runner is built on, the
query runners of each driver (over one connection, over a pool, or both), the query runners that wrap another (to log or intercept) or take the
place of the database (the mocks), and the error mappers that read the errors of each driver.

A connection receives a query runner when it is created, and from then on it only talks to the database through it:
the SQL builder adds each parameter with `addParam`, a query builder executes the query with `executeQuery`, and the
connection begins and ends the transactions with `executeInTransaction`, `executeBeginTransaction`, `executeCommit` and
`executeRollback`.

Read the [README of `src/`](../README.md) for the place of this layer in the library, and the
[README of the connections](../connections/README.md) for the side that calls it. What each runner sends and delivers,
per data type and in each direction, what the connection hands over and accepts, the context of the query and the
checks of the driver object are [`CONTRACT.md`](./CONTRACT.md): this file explains how the runners are built, links
to it, and doesn't repeat it.

## Who owns what

The rule between the runner and the connection is in [`CLAUDE.md`](../../CLAUDE.md#other-library-rules) ("The query
runner and the connection"), and the table of who owns what in [§0 of the contract](./CONTRACT.md#0-the-rule). How it
is kept:

- **How a parameter reaches the database is the runner's**: its placeholder, the cast in it or the type it is sent with
  (a cast, a type of the driver, an OID), and the checks of the value sent (an exact decimal too wide for the
  database). The checks run after the type adapter, so they cover every parameter, also one added to SQL the user
  writes.
- **A rule that is the same for every driver of a database is still the runners'**: it lives in one module per
  database, in its folder here ([The folders](#the-folders)), not in the connection.
- **The runner decides with the context of the query**, the last argument of its methods: the type requested for each
  parameter, the one it is sent with (a type adapter can request another than the original one), whether the parameter
  is the value of a column (`isValueForColumn`), the type requested for each column of the result (`resultColumns`) and
  the configuration of the connection (`connectionConfiguration`).
- **Reading without loss is the runner's, the meaning of what is read is the connection's.** The runner sets the options
  of the query that make the driver deliver the value whole (text instead of a rounded number, a `BigInt` instead of a
  rounded integer) and gives the rows their shape; the SQL of the result columns and the conversion of each value belong
  to the SQL builder and the connection.

## What is public

- The interface [`QueryRunner`](./QueryRunner.ts) and the types around it (`DatabaseType`, `QueryType`,
  `ExecutableQueryType`, `QueryResultOf`, `PromiseProvider`, `BeginTransactionOpts`, `CommitOpts`, `RollbackOpts`,
  `ConnectionConfiguration`, `QueryResultColumn`, `FunctionExecutingQueryInformation`), exported by the root path
  `ts-sql-query`: a user can implement a query runner of their own.
- The query runners of the drivers, each one exported by the path of its driver, with its config type when it has one
  (`ts-sql-query/postgresql/pg` exports `PgQueryRunner`, `PgPoolQueryRunner` and their configs; `BunSqlPostgresQueryRunner`
  and `BunSqlSqliteQueryRunner` take no config; `ts-sql-query/oracle/oracledb` also exports `OracleDBBindType`). The
  paths of better-sqlite3, bun:sqlite, node:sqlite and sqlite-wasm also export the `registerSqliteFunctions` of their
  driver (not the path of Bun SQL). A driver that serves MySQL and MariaDB is exported under both
  (`ts-sql-query/mysql/mysql2` and `ts-sql-query/mariadb/mysql2`). A user creates them with their constructor and their
  config.
- The general-purpose query runners, exported by the root path: `MockQueryRunner` (with `noopQueryExecutor`,
  `MockQueryExecutor`, `MockQueryRunnerConfig`, `QueryRunnerName`), `NoopQueryRunner` (with `NoopQueryRunnerConfig`),
  `NoExecutionQueryRunner`, `InterceptorQueryRunner`, `LoggingQueryRunner` (with `QueryLogger`) and
  `ConsoleLogQueryRunner` (with `ConsoleLogQueryRunnerOpts`, `TimeGranularity`). A user extends some of them: the abstract
  `onQuery`, `onQueryResult` and `onQueryError` of `InterceptorQueryRunner`, the protected `logQuery`,
  `logQueryResult` and `logQueryError` of `LoggingQueryRunner`, and `executeMockedQuery` and `isSqlError` of
  `MockQueryRunner` are what their JSDoc offers to override.

No path of version 2 exports the bases (`AbstractQueryRunner`, `ManagedTransactionQueryRunner`, ...),
`ChainedQueryRunner` or the error mappers: they are reachable only through `__UNSUPPORTED__/*`. A test reaches an error
mapper through `src/undistributed/testing/` (the synthetic errors of `test/runners/general/mappers/`) or through a
runner of its driver against its engine, and wraps a runner with an `InterceptorQueryRunner`.

A user creates a query runner with its constructor and its config, and extends only what the JSDoc of a general-purpose
runner offers to override (above). The rest of a runner (its other members, public or protected, its bases and helpers)
is the library's: it changes, merges or becomes protected without a changelog entry. A change to a constructor, to its
config or to a member offered for override is a change of the public surface.

## The files

| File | What it has |
|---|---|
| [`QueryRunner.ts`](./QueryRunner.ts) | The interface `QueryRunner` and its public types |
| [`AbstractQueryRunner.ts`](./AbstractQueryRunner.ts) | The base of every runner of the library; `assertDatabase` and `unsupportedDatabaseError` for `useDatabase` |
| [`ManagedTransactionQueryRunner.ts`](./ManagedTransactionQueryRunner.ts) | The base of a runner over one connection of a driver: the shape of each type of query, the count of transactions, the transactions the database rolls back by itself; `nothing`, and the error of SQL of several statements read as rows |
| [`SqlTransactionQueryRunner.ts`](./SqlTransactionQueryRunner.ts) | A managed runner whose transactions begin and end with SQL (`begin transaction`, `commit`, `rollback`) |
| [`DelegatedSetTransactionQueryRunner.ts`](./DelegatedSetTransactionQueryRunner.ts) | A managed runner whose driver begins and ends the transaction, with the options sent before in a `set transaction` |
| [`AbstractPoolQueryRunner.ts`](./AbstractPoolQueryRunner.ts) | The base of a runner over a pool: a child runner per query or per transaction; `ignoreReleaseFailure`; `keepQueryRunnerOn` / `queryRunnerKeptOn`, the child kept on a connection of the pool |
| [`AbstractReservingSqlQueryRunner.ts`](./AbstractReservingSqlQueryRunner.ts) | The base of the runners over a `Sql` that reserves its connections and begins a transaction in a function it receives (postgres.js, Bun SQL); `rowsOfOneStatement`, `changedRowsOf` |
| [`AbstractBunSqlQueryRunner.ts`](./AbstractBunSqlQueryRunner.ts) | The base of the three runners of Bun SQL |
| [`bunSqlDriver.ts`](./bunSqlDriver.ts) | `isBunSqlErrorOf`, an error of a class of Bun SQL read from the global `Bun` when it is mapped (see [The types of Bun](#the-types-of-bun)) |
| [`ChainedQueryRunner.ts`](./ChainedQueryRunner.ts) | A runner that passes every call to the runner it wraps |
| [`InterceptorQueryRunner.ts`](./InterceptorQueryRunner.ts) | A chained runner that calls `onQuery` / `onQueryResult` / `onQueryError` around each query and each statement of a transaction |
| [`LoggingQueryRunner.ts`](./LoggingQueryRunner.ts) | An interceptor whose payload is the instant the query began, calling the functions of a `QueryLogger` |
| [`ConsoleLogQueryRunner.ts`](./ConsoleLogQueryRunner.ts) | A logging runner that writes with `console.log` |
| [`MockQueryRunner.ts`](./MockQueryRunner.ts) | The runner that takes the place of the database; `noopQueryExecutor`, `QueryRunnerName` |
| [`NoopQueryRunner.ts`](./NoopQueryRunner.ts) | A mock that answers as a database without rows |
| [`NoExecutionQueryRunner.ts`](./NoExecutionQueryRunner.ts) | A mock that rejects every query with `QUERY_NOT_ALLOWED` |
| [`QueryContext.ts`](./QueryContext.ts) | The public types `QueryContext` and `QueryParam`, which only the library makes (the mark `madeByTheLibrary`): what a runner receives besides the SQL and the params |
| [`QueryContextImpl.ts`](./QueryContextImpl.ts) | `QueryContextImpl` and `QueryParamImpl`, their implementation, and `libraryQueryContextOf`, the context of the library behind a `QueryContext` (see [The context of the query](#the-context-of-the-query)) |
| [`queryRunnerParams.ts`](./queryRunnerParams.ts) | `ParamBinding`, the `addParam` of each runner (`queryRunnerParamBindings`), the databases of each one (`queryRunnerDatabases`), the binding of a database without a driver (`databaseParamBinding`), `oracleOutParam`, and whether a parameter is a value of a data type of the user without a conversion (`isUnconvertedValueOfUser`, which decides what MySQL, MariaDB and Oracle send as its JSON or inside a bind descriptor) |
| [`queryRunnerResultColumns.ts`](./queryRunnerResultColumns.ts) | `addResultColumnOf`, the `addResultColumn` of every runner of the library: the name of a column of the result in the context, and its alias (see [The columns of the result](#the-columns-of-the-result)) |
| [`plainTemporalValues.ts`](./plainTemporalValues.ts) | The text of a Temporal value without zone (`plainTemporalText`), whether a value or a data type class is one, and the result columns a runner reads as text; the connections and the SQL builders use it too |
| [`processTimeZone.ts`](./processTimeZone.ts) | Whether the process runs in UTC (`isProcessInUtc`), whether a zone is UTC (`isUtcTimeZoneName`, `isUtcSessionTimeZone`, `isDatabaseTimeZoneOutsideUtc`), and the check that the session of a connection is in the zone of the database (`rejectSessionNotInDatabaseZone`) |
| [`givenSqlConnection.ts`](./givenSqlConnection.ts) | Whether the `Sql` a postgres.js or Bun SQL runner received is a pool, a reserved connection or a transaction |
| [`transactionIsolationLevel.ts`](./transactionIsolationLevel.ts) | `databaseIsolationLevel`: an isolation level in the words of each database, or `TRANSACTION_LEVEL_NOT_SUPPORTED` |
| [`transactionOutcome.ts`](./transactionOutcome.ts) | `TransactionOutcome`: follows a transaction the database rolled back by itself |
| [`errorMappers/errorReasonUtils.ts`](./errorMappers/errorReasonUtils.ts) | Helpers to read a property of an error only when it has the expected type, and to add `databaseErrorNumber` to a reason (used by the mappers of PostgreSQL, MySQL and MariaDB, and the engine mapper of SQLite) |
| `postgreSql/` | `PgQueryRunner`, `PgPoolQueryRunner` (pg), `PostgresQueryRunner` (postgres.js), `PgLiteQueryRunner` (PGlite), `BunSqlPostgresQueryRunner`; [`postgreSqlParamTypes.ts`](./postgreSql/postgreSqlParamTypes.ts) (the type of a parameter, its cast and its OID, the placeholder, the params given to the driver, and `postgreSqlZonedParam`, the mark of a parameter of a database outside UTC that `markPostgreSqlZonedParam` puts for the connection and for `addParam` of SQL written by hand; the SQL builder of PostgreSQL reads it too), [`postgreSqlIdentifiers.ts`](./postgreSql/postgreSqlIdentifiers.ts) (the 63 bytes PostgreSQL keeps of a name), [`postgreSqlDateTimeText.ts`](./postgreSql/postgreSqlDateTimeText.ts) (the text of an instant as PostgreSQL reads it, and the reading of a date text that keeps what it can't read), [`postgreSqlSessionTimeZone.ts`](./postgreSql/postgreSqlSessionTimeZone.ts) (the zone a `TimeZone` in the `options` of a connection gives the session), [`postgresJsSettings.ts`](./postgreSql/postgresJsSettings.ts) (the text postgres.js sends for a setting of the session, and the falsy ones it doesn't send), [`pgConfiguration.ts`](./postgreSql/pgConfiguration.ts) (of pg: the check that it reads text, not binary, and the zone of its session), [`postgresTransactionOutcome.ts`](./postgreSql/postgresTransactionOutcome.ts) (`PostgresTransactionOutcome`: the commit PostgreSQL answers with `ROLLBACK`) |
| `mySqlMariaDB/` | `MySql2QueryRunner`, `MySql2PoolQueryRunner` (mysql2), `MariaDBQueryRunner`, `MariaDBPoolQueryRunner` (mariadb), `BunSqlMySqlQueryRunner`; each serves MySQL and MariaDB. [`mySqlMariaDBParamTypes.ts`](./mySqlMariaDB/mySqlMariaDBParamTypes.ts) (the placeholder, with a decimal cast where it isn't the value of a column, the params given to the drivers, and those of Bun SQL), [`mySqlMariaDBIdentifiers.ts`](./mySqlMariaDB/mySqlMariaDBIdentifiers.ts) (the spaces MariaDB and MySQL remove at the beginning of an alias), [`mySqlMariaDBTransactionRollback.ts`](./mySqlMariaDB/mySqlMariaDBTransactionRollback.ts) (`isTransactionOpenAfterMySqlMariaDBError`: whether a failed statement left the transaction open; a deadlock rolls back the whole transaction), [`mySqlMariaDBResults.ts`](./mySqlMariaDB/mySqlMariaDBResults.ts) (the rows, the count and the id of an insert, read from the result of one statement or of several) |
| `sqlite/` | `AbstractSqliteQueryRunner` and `AbstractSqliteStatementQueryRunner`, `BetterSqlite3QueryRunner`, `BunSqliteQueryRunner`, `NodeSqliteQueryRunner`, `Sqlite3WasmOO1QueryRunner`, `BunSqlSqliteQueryRunner`; [`sqliteParamTypes.ts`](./sqlite/sqliteParamTypes.ts) (the params given to the drivers that reject a boolean), [`sqliteStatements.ts`](./sqlite/sqliteStatements.ts) (whether SQL has several statements, read as SQLite separates them, and the errors of the runners that refuse it); `functions/`: [`sqliteFunctions.ts`](./sqlite/functions/sqliteFunctions.ts) (the functions the library registers on a SQLite driver, and how; its header explains each one) and their implementations in JavaScript, [`sqliteDecimalFunctions.ts`](./sqlite/functions/sqliteDecimalFunctions.ts), [`sqliteTemporalFunctions.ts`](./sqlite/functions/sqliteTemporalFunctions.ts), [`sqliteUuidFunctions.ts`](./sqlite/functions/sqliteUuidFunctions.ts) |
| `sqlServer/` | `MssqlPoolQueryRunner`, `MssqlPoolPromiseQueryRunner` (mssql); [`sqlServerParamTypes.ts`](./sqlServer/sqlServerParamTypes.ts) (the placeholder, with a decimal cast where it isn't the value of a column, and the forms of a Temporal value sent to mssql) |
| `oracle/` | `OracleDBQueryRunner`, `AbstractOracleDBPoolQueryRunner`, `OracleDBPoolQueryRunner`, `OracleDBPoolPromiseQueryRunner` (oracledb); [`oracleParamTypes.ts`](./oracle/oracleParamTypes.ts) (the checks of a parameter, the placeholder, with the conversion of a Temporal value without zone and the casts outside UTC, and the bind of a temporal value), [`oracleParamMetadata.ts`](./oracle/oracleParamMetadata.ts) (`oracleDateParam`, `oracleZonedParam`: the marks of a parameter, put with `setMetadata`; `markOracleZonedParam` of `oracleParamTypes.ts` puts the second for the connection and for `addParam` of SQL written by hand), [`oracleSessionTimeZone.ts`](./oracle/oracleSessionTimeZone.ts) (the zone oracledb gives the session) |
| `<db>/errorMappers/` | The error mapper of the engine, its catalogue of codes, and one mapper per driver (see [The errors](#the-errors)) |
| [`CONTRACT.md`](./CONTRACT.md) | The contract of values between the runners and the connection |

## The hierarchy

```
QueryRunner (interface)
├── AbstractQueryRunner
│   ├── ManagedTransactionQueryRunner                      one connection of a driver
│   │   ├── SqlTransactionQueryRunner                      transactions with SQL
│   │   │   ├── PgQueryRunner
│   │   │   ├── PgLiteQueryRunner
│   │   │   ├── AbstractSqliteQueryRunner<CONNECTION>
│   │   │   │   ├── Sqlite3WasmOO1QueryRunner
│   │   │   │   └── AbstractSqliteStatementQueryRunner<CONNECTION>
│   │   │   │       ├── BetterSqlite3QueryRunner
│   │   │   │       ├── BunSqliteQueryRunner
│   │   │   │       └── NodeSqliteQueryRunner
│   │   │   └── AbstractReservingSqlQueryRunner<CONNECTION, TRANSACTION, RESERVED>
│   │   │       ├── PostgresQueryRunner
│   │   │       └── AbstractBunSqlQueryRunner
│   │   │           ├── BunSqlPostgresQueryRunner
│   │   │           ├── BunSqlMySqlQueryRunner
│   │   │           └── BunSqlSqliteQueryRunner
│   │   ├── DelegatedSetTransactionQueryRunner             transactions with the methods of the driver
│   │   │   ├── MySql2QueryRunner
│   │   │   ├── MariaDBQueryRunner
│   │   │   └── OracleDBQueryRunner
│   │   └── MssqlPoolQueryRunner                           the pool of mssql; a Transaction of it per transaction
│   ├── AbstractPoolQueryRunner                            a pool; the child runner it creates:
│   │   ├── PgPoolQueryRunner                              → PgQueryRunner
│   │   ├── MySql2PoolQueryRunner                          → MySql2QueryRunner
│   │   ├── MariaDBPoolQueryRunner                         → MariaDBQueryRunner
│   │   ├── MssqlPoolPromiseQueryRunner                    → MssqlPoolQueryRunner (over the pool)
│   │   └── AbstractOracleDBPoolQueryRunner                → OracleDBQueryRunner
│   │       ├── OracleDBPoolQueryRunner
│   │       └── OracleDBPoolPromiseQueryRunner
│   └── MockQueryRunner
│       ├── NoopQueryRunner
│       └── NoExecutionQueryRunner
└── ChainedQueryRunner<T>
    └── InterceptorQueryRunner<PAYLOAD, T>
        └── LoggingQueryRunner<T>
            └── ConsoleLogQueryRunner<T>
```

### What each base gives

**`AbstractQueryRunner`.** What every runner does the same way:

- `promise`, the provider of the promises (the global `Promise`; a synchronous runner sets another, like
  `SynchronousPromise`), used by `createResolvedPromise` and `createRejectedPromise`;
- `executeInTransaction` through the outermost runner: begin, `fn`, commit, and rollback when `fn` or the commit
  rejects; when the rollback fails too, the first error is the one given, with the rollback's attached
  (`attachRollbackError`) when it is a `TsSqlQueryExecutionError`;
- `executeCombined` (the two queries of a page, one after the other);
- the capabilities by default: not mocked, low-level transactions supported, `executeInTransaction` goes through
  begin and commit, no nested transactions;
- `addOutParam` rejecting with `OUT_PARAMS_NOT_SUPPORTED` (only Oracle has out parameters);
- `getErrorReason` (the reason of a `TsSqlError`, `UNKNOWN` otherwise) and `isSqlError` (always true);
- `getTransactionLevel` (with `databaseIsolationLevel`) and `getTransactionAccessMode` (SQLite has none), which throw
  for what the database doesn't offer.

**`ManagedTransactionQueryRunner`.** A runner over one connection. A subclass gives three primitives,
`executeQueryReturning` (the rows), `executeMutation` (the count of rows changed) and, when the driver reads it apart,
`executeInsertReturningLastInsertedId`; `executeQuery` turns each type of query into one of them and gives the result
its shape (`oneRowOf`, `oneColumnOfOneRowOf`, `oneColumnOfEachRowOf`, which throw `MORE_THAN_ONE_ROW` and
`ONLY_ONE_COLUMN_EXPECTED`; a row that isn't an object has no columns). What a primitive throws before it sends the
query (a `driverTypeOf` that throws, or gives what the driver can't bind) rejects the promise of `executeQuery`, as
`doCommit` and `doRollback` do the ones of the commit and the rollback: a query runner of a driver never throws from the
call, so a wrapper (`InterceptorQueryRunner`, `LoggingQueryRunner`) sees the error in its `onQueryError`. A pool runner
rejects too when the driver fails at once to give a connection, and when the query runner over a connection throws
from a call (`queryRunnerOf`, a query, the begin, the commit or the rollback), and so do the runners whose driver
begins the transaction when its `begin` throws. What still throws from the call is the code of the user: the `onQuery`
of an `InterceptorQueryRunner` (then the query isn't sent and `onQueryError` isn't called), and a query runner that
isn't of the library wrapped by a `ChainedQueryRunner` (the function of a `MockQueryRunner` that throws rejects). A statement whose count isn't read (a procedure, a change of the schema, a configuration of
the connection, a returning that collapsed, the statements of a transaction) goes through `executeWithoutCount`, by
default `executeMutation`: every runner whose count can reject (a `select` on mysql2 and mariadb, mssql's NOCOUNT, the
Bun SQL of MySQL and MariaDB) overrides it to run the statement without reading the count, so only an insert, update
or delete rejects; the SQLite runners that prepare statements and PGlite run it with `exec` when it has no params, so
SQL of several statements runs whole. It counts the transactions
(`transactionLevel`) and follows the ones the database rolls back by itself (see [Transactions](#transactions)). A
subclass begins, commits and rolls back in `doBeginTransaction`, `doCommit` and `doRollback`. Hooks with a default:
`executeMutationReturning`, `executeProcedure`, `containsInsertReturningClause`, `createBeginTransactionOptions`, `validateInTransaction`, `isForUseInTransaction`,
`isTransactionOpenInTheDatabase`, `rollbackAlreadyDoneByTheDatabase`.

**`SqlTransactionQueryRunner`.** `doBeginTransaction`, `doCommit` and `doRollback` run `begin transaction <options>`,
`commit` and `rollback` as statements, each through its own method (`executeBeginTransactionQuery`,
`executeCommitQuery`, `executeRollbackQuery`, by default `executeWithoutCount`), so a subclass changes how one of them runs
(PostgreSQL reads the answer to the commit) or what the begin writes (`createBeginTransactionQuery`).

**`DelegatedSetTransactionQueryRunner`.** The driver begins the transaction (`beginTransactionInTheDriver`) and the
subclass commits and rolls back with the methods of the driver. The isolation level and the access mode, which those
methods don't take, go before in `set transaction <options>` (run by `doSetTransaction`), which applies to the next transaction. Oracle has no method to begin: its
`beginTransactionInTheDriver` does nothing (Oracle begins with the first statement), and its `doSetTransaction` runs
without autocommit, because `set transaction` opens the transaction it configures.

**`AbstractSqliteQueryRunner` and `AbstractSqliteStatementQueryRunner`.** The base of the synchronous SQLite drivers:
the connection, the promise provider of the options (`promise`), `forUseInTransaction`, and `execute` with the
connection. The statement base serves the drivers that prepare each statement (better-sqlite3, node:sqlite,
bun:sqlite): a subclass gives `queryRows` and `runStatement`, and the base catches the synchronous throw of the driver
and turns it into a rejected promise, reads the id of an insert without returning from `lastInsertRowid` (`null` when
no row was inserted), and runs a schema modification without params with `exec`. `Sqlite3WasmOO1QueryRunner` extends
the first base and writes the three primitives itself, with `selectObjects`, `exec` and `changes()` of the OO1
`Database`.

**`AbstractPoolQueryRunner`.** A runner over a pool, generic in the connection of the pool and the runner over it. A
subclass gives `getConnection` (take a connection), `queryRunnerOf` (the runner of one connection over it; when it
throws, the connection goes back) and `releaseConnection` (give it back); the base keeps each connection with its
runner, so `getCurrentNativeConnection` of a subclass gives the connection with its type (`transactionConnection`, or
`currentQueryRunner` when it is the child's, as mssql's `Transaction`). Each call goes to the child runner and
then, outside a transaction, the connection goes back to the pool (`connectionUseEnded`). See
[Pool runners](#pool-runners).

**`AbstractReservingSqlQueryRunner`.** A runner over a `Sql` of postgres.js or Bun SQL, which can be a pool, a
reserved connection or a transaction (`givenConnection`): the subclass gives the constructor that `Sql` also as the
`pool` or as the reserved connection it is, each with the type of the driver, so the base reserves from the pool and
recognises the reserved connection of the caller without a cast. Queries run on `getSql()`: the transaction of
`executeInTransaction`, else the connection reserved for a low-level transaction, else the `Sql` given. See
[Reserving runners](#reserving-runners).

**`AbstractBunSqlQueryRunner`.** The three Bun SQL runners: the check that the `Sql` doesn't rename the columns of the
result (`INVALID_CONFIGURATION` for `transform.column.from`), `executeQueryReturning` and `executeMutation` with
`unsafe`, `driverParams` (the params as the driver receives them) and `beginNativeTransaction` with `begin`. Each
subclass checks the adapter of the `Sql`, and `BunSqlMySqlQueryRunner` requires `foundRows: true`.

**`AbstractOracleDBPoolQueryRunner`.** The two pool runners of Oracle: they differ only in where the pool comes from
(`getConnection`); the child is an `OracleDBQueryRunner`, and the connection is closed to give it back. The base also adds the out
parameters (`addOutParam` with `oracleOutParam`).

### The folders

One folder per database under `src/queryRunners/`, named as the folders of a database in every layer (`postgreSql`,
`mySqlMariaDB`, `sqlite`, `sqlServer`, `oracle`; [`src/CONVENTIONS.md` §7](../CONVENTIONS.md#7-where-each-thing-lives)). MySQL and MariaDB share a folder: each of their runners serves both
(`useDatabase` accepts `mySql` and `mariaDB`, and `database` is the one of the connection, `mySql` by default for
mysql2 and Bun SQL, `mariaDB` for mariadb). The bases common to several databases stay at the top of the folder; a base
of one database goes in its folder (`sqlite/AbstractSqliteQueryRunner.ts`, `oracle/AbstractOracleDBPoolQueryRunner.ts`),
and so does what only the runners of a database use: the rule of its parameters, its zones, its outcome of a
transaction, the functions SQLite gets registered.

The files of a database carry its name (`postgreSql…`, `pg…` for what is of the driver pg; `mySqlMariaDB…` for what
serves MariaDB and MySQL, `mySql…` or `mariaDB…` for what serves only one), and so do the names a module exports, at
the start or inside (`postgreSqlPlaceholder`, `checkOracleParam`, `isTransactionOpenAfterMySqlMariaDBError`); what is
of one driver inside a module of both MariaDB and MySQL carries the driver (`bunSqlMySqlDriverParams`). Two exceptions:
`postgresTransactionOutcome.ts` (`PostgresTransactionOutcome`), and the implementations in JavaScript of the SQLite
functions, named for what they compute (`decimalAdd`, `uuidStr`, `durationTotal`). What the root keeps that names a
database: [`queryRunnerParams.ts`](./queryRunnerParams.ts) is the table of every runner, so it names all of them, and it
has `oracleOutParam`, the out bind of Oracle; [`givenSqlConnection.ts`](./givenSqlConnection.ts) is of postgres.js and
Bun SQL, which serve several databases; [`transactionOutcome.ts`](./transactionOutcome.ts) is the base of
[`postgresTransactionOutcome.ts`](./postgreSql/postgresTransactionOutcome.ts).

## Executing a query

The steps, from the SQL builder to the result. The context of the query is [§4 of the
contract](./CONTRACT.md#4-the-context-of-the-query), and the query builder's side is in the
[README of the query builders](../queryBuilders/README.md#executing-a-query-and-reading-its-rows).

1. **While the SQL is built**, each parameter is added with `addParam`
   ([A parameter, from `addParam` to the driver](#a-parameter-from-addparam-to-the-driver)), and Oracle's out parameters
   with `addOutParam` and `oracleOutParam` the same way.
2. **The query builder** makes the context of the execution (`executionContextOf`) and calls
   `executeQuery(queryType, query, params, context)` with the params of the query, which every execution shares and
   only reads.
3. **A wrapper** (`ChainedQueryRunner` and its subclasses) passes the call to the runner it wraps, with the same
   context; an interceptor calls `onQuery` before and `onQueryResult` or `onQueryError` after, each with the context.
4. **A pool runner** takes a connection (unless a transaction holds one) and passes the call to the child.
5. **`ManagedTransactionQueryRunner.executeQuery`** picks the primitive for the type of query. A runner reads what it
   needs in the context it received (and, through `libraryQueryContextOf`, what the library writes only for its own
   runners): the requested types of the
   parameters and of the result columns, whether the insert has a returning clause (`containsInsertReturningClause`,
   which of SQL written by hand each runner asks its driver), the forced count of an Oracle insert of several rows.
6. **The primitive** rejects first, without sending anything, when the database already rolled the transaction back
   (`rejectWhenRolledBackByTheDatabase`); some runners also reject a session not in the zone of the database. It builds
   what the driver receives from the params (`postgreSqlDriverParams`, `sqliteDriverParamsByNumber`, Oracle's
   `bindParams`, ...: a copy when a value changes, the params themselves otherwise, which the drivers only read,
   `paramsReadByTheDriver`) and the options of the driver for this query, and sends the query.
7. **The result** comes back as rows keyed by the name of each column, or a count, or an id; `executeQuery` gives it the
   shape of the type of query. A failure goes through `statementOfTheTransactionFailed` (see
   [Transactions](#transactions)) and rejects.
8. **The query builder** (or the connection, for a procedure or a function) turns the rejection into a
   `TsSqlQueryExecutionError` with the reason `getErrorReason(error)` reads. For the statements of a transaction and
   the error of its function, the connection asks `isSqlError(error)` first: an error that isn't of the database or
   the driver goes out as it is ([README of the connections](../connections/README.md#transactions)).

What a runner sets per query so that the driver delivers each value without loss, and what may arrive for each data
type, is [§3 of the contract](./CONTRACT.md#3-reading).

### The golden rule

A runner sends to the database only the query it was asked to send
([CLAUDE.md](../../CLAUDE.md#the-librarys-golden-rule--only-the-query-you-asked-for), with its one exception,
`Sqlite3WasmOO1QueryRunner`). What it needs it reads from what the driver already gives: the result, the error, a flag of the connection
(`inTransaction` of better-sqlite3 and bun:sqlite, `isTransaction` of node:sqlite), an event of the driver (the
aborted `rollback` of a `Transaction` of mssql). `isTransactionOpenInTheDatabase` answers `undefined` when it can't
tell, and the runner acts as if the transaction were open.

### The SQL text is never rewritten

A runner never changes the SQL it receives (the rule is in [CLAUDE.md](../../CLAUDE.md#other-library-rules)). The one
exception: `OracleDBQueryRunner` adds a comment of the types of the binds at the end of a statement with binds
(`withBindsComment`: `/* binds: <a letter per bind, followed by the count when it repeats three or more times> */`),
because oracledb keeps each statement in its statement cache by its text, with the types of the binds and of the columns
of the result of its first execution: without the comment, the same text executed with binds of other types reads a value
with the type of an earlier one ([§0 of the contract](./CONTRACT.md#0-the-rule)). It is added inside `OracleDBQueryRunner`, after the wrappers and the mocks, so they
see the SQL without it. `test/runners/oracle/OracleDBStatementCache.test.ts` keeps it.

## A parameter, from `addParam` to the driver

1. The connection converts the value (`transformValueToDB`) and the SQL builder asks the query runner for its
   placeholder with `addParam(params, value, type, context)`; the library has already written the context of the
   parameter (its requested type, `forceTypeCast`, `isValueForColumn`) in the context of the query.
2. The `addParam` of each query runner of the library is a `ParamBinding` of
   [`queryRunnerParams.ts`](./queryRunnerParams.ts), taken from `queryRunnerParamBindings` by the name of the runner.
   A binding reads the context (or, for a parameter of SQL written by the user, which has none, `createQueryContext()` of the connection, makes one with the type given:
   `paramContextWithType`), pushes the value the connection handed, and returns the placeholder the module of its
   database writes (`postgreSqlPlaceholder`, `mySqlMariaDBPlaceholder`, `sqlServerPlaceholder`, `oraclePlaceholder`),
   with its cast where one is needed.
3. At execution, the query runner gives the driver the params as the module of its database makes them, a copy when a value changes
   (`postgreSqlDriverParams`, `mySqlMariaDBDriverParams`, `sqliteDriverParams`, …): what only the driver needs (a
   boolean as `1`/`0`, a type of the driver) is made there, so the params that the logs, the interceptors and the
   mocks see keep the value of the connection.
4. `MockQueryRunner` (and `NoopQueryRunner`, which extends it) calls the same binding: the binding of the runner it
   imitates when it is given its name, otherwise the one of its database (`databaseParamBinding`). So a mock writes the
   SQL and the params the real runner would.

What each runner sends, per data type, is the contract of [CONTRACT.md §2](./CONTRACT.md#2-sending); the modules of
parameters of each database are where it is implemented.

## The context of the query

`QueryContextImpl` implements `QueryContext`, what a query runner receives besides the SQL and the params: the last
argument of `executeQuery`, of the statements of a transaction, of `addParam`, `addOutParam` and `addResultColumn`, and of
the functions of an interceptor, a logger and a mock. It is never sent, and a copy of the params (to log them, to redact a value) changes
nothing of what the runner reads.

- **Built with the query.** The constructor of `SqlBuildContext` creates one, which `addParam` receives, and the data of
  the query keeps it with its params (`queryContext` of `QueryData`). While the query is written, the SQL builder writes
  in it what it knows of each parameter (`paramAt(index)` creates the `QueryParamImpl` of a parameter the first
  time it is asked: the original type, the requested one, the SQL data types, `forceTypeCast`, `isValueForColumn`, the
  metadata of the type adapters) and of the query: whether it has a returning clause (`containsInsertReturningClause`,
  `containsMutationReturningClause`), the affected row count the runner must give (`forcedAffectedRowCount`), the
  metadata the type adapters keep for the query, the configuration of the connection (`typeAdapterContextOf`,
  which the binding of a parameter reads), and the columns of the result (below). A parameter added by hand to SQL the user writes gets its context from its
  binding in [`queryRunnerParams.ts`](./queryRunnerParams.ts), with the type given, if any, in the context of
  `createQueryContext()` of the connection.
- **One for each execution.** `executionContextOf` of the query builders creates it from the context of the
  construction: a context that shares what the construction wrote (the returning flags, the forced count, the metadata
  of the query, the contexts of the parameters and the columns of the result, the same objects) and then receives what
  is only of this execution (where it was executed, its name and metadata, the configuration of the connection, whether
  it is the count of a page, and the column without an alias of the count of a page, the value of a function or the id
  of an inserted row). The params aren't copied: every execution shares them and only reads them. A query executed
  again before an execution ends doesn't change what the first one reads.
- **A query the library didn't build** has the context the caller gives, for SQL written by hand: the one of
  `createQueryContext()` of the connection, with its configuration (`connectionConfiguration`, after the check of
  `checkConnectionConfiguration` a query of the connection passes). The tests of a query runner used alone, without a
  connection, make an empty `QueryContextImpl` (through `#testing`); the user has no way to make one.
- **Who reads it.** The user's runner reads the public part. The library's query runners and the per-database modules
  of parameters read also the fields the public type doesn't have, through `libraryQueryContextOf(context)`. Only the
  library makes a context: each public interface of a context, and of a parameter or a column of one, carries the mark
  `madeByTheLibrary` (`vocabulary/marks.ts`), so an object or a class of the user isn't one, and a value that isn't one
  (from JavaScript, or through a cast) is rejected there with `INVALID_VALUE_TO_SEND_TO_DATABASE`
  (`contextNotOfTheLibrary`), as `NextTypeAdapter` rejects a context of a type adapter that isn't of the library.

### The columns of the result

`addResultColumn(name, type, context)` is the `addParam` of the result, the one way a column of the result reaches the
context, for a query of the library and for SQL written by hand:

- **A query of the library** declares its columns once, when it is built (`declareResultColumns` of the SQL builder,
  called by each query builder before it writes the SQL): for each column, in the order of the select list,
  `resultColumnAt(index, path, originalType)` creates its `QueryResultColumnImpl` and the SQL builder writes in it the
  type and the SQL data type its `transformProjection` requests; then `addResultColumn` of the runner, with the key of
  the row, gives it its name (`addResultColumn` of `QueryContextImpl`, which names the next column) and returns its
  alias, which the build context keeps (`resultColumnAliases` of `SqlBuildContext`) and the SQL builder writes where
  the outermost query names that column ([sqlBuilders, "The aliases of the result columns"](../sqlBuilders/README.md#the-aliases-of-the-result-columns)). Each execution shares the columns of its construction. The columns without an
  alias (the count of a page, the value of a function, the id of an inserted row) are given to the execution as before
  (`unnamedResultColumn`).
- **SQL written by hand** gets a new column with the type given as its original and requested type and the name as its
  path; without a type, only the alias.
- **The alias** is the one of the library when the context knows the connection: the contexts the library builds (the one of each execution too) and
  `createQueryContext()` of the connection carry its SQL builder (`resultColumnAliasWriter`, a contract of this layer
  that the SQL builder implements with `resultColumnAlias`, so the runner never imports the layer above). Without it
  (a context the library makes without a connection, for a query runner used alone, as its tests do) the name is always quoted the way every SQL builder
  quotes a name that must keep its case: `"` on Oracle, PostgreSQL and SQLite, a backtick on MariaDB and MySQL, `[` and
  `]` on SQL Server, with the closing one doubled inside the name. Either way the key of the column in the row is the
  name given.
- **A name the database wouldn't keep as that key** throws `UNSUPPORTED_RESULT_COLUMN_NAME`: the rule of each database
  is in its folder (`fitsInPostgreSqlIdentifier` of [`postgreSqlIdentifiers.ts`](./postgreSql/postgreSqlIdentifiers.ts),
  which the SQL builder of PostgreSQL uses to shorten its own aliases, and `keptByMySqlMariaDBAsAlias` of
  [`mySqlMariaDBIdentifiers.ts`](./mySqlMariaDB/mySqlMariaDBIdentifiers.ts)).

Every runner of the library gives the same answer for a database, so it lives in `AbstractQueryRunner` over its
`database` ([`queryRunnerResultColumns.ts`](./queryRunnerResultColumns.ts)), and `ChainedQueryRunner` passes it on.

`QueryParamImpl` is also used where a type must be resolved without a parameter: as the state of a
`TypeAdapterContextImpl` that points at no parameter, and to compute the type of each result column
(`declareResultColumns` of the SQL builder, `unnamedResultColumn` of the query builders).

## Transactions

The connection decides when a transaction begins and ends, and keeps the deferred functions
([README of the connections](../connections/README.md#transactions)); whether a transaction is open, and how it begins
and ends on the driver, is the runner's.

### The state of a transaction

| Runner | Where the state is |
|---|---|
| `ManagedTransactionQueryRunner` and below | `transactionLevel`, a counter: `isTransactionActive()` is `transactionLevel > 0` |
| `AbstractReservingSqlQueryRunner` | also `transaction` (the one of `executeInTransaction` while it runs) and `lowLevelTransaction` (the reserved connection of a low-level transaction) |
| `MssqlPoolQueryRunner` | `transaction`, the `Transaction` of mssql: `isTransactionActive()` is whether it has one |
| `AbstractPoolQueryRunner` | its own `transactionLevel`, and the connection it uses (`current`, a `ConnectionUse` with the child runner) |
| `MockQueryRunner` | `transactionDepth`, which `reset()` sets back to 0 |

`executeBeginTransaction` of a managed runner checks, in order: a runner created for a transaction something else
manages (`isForUseInTransaction`, the `forUseInTransaction` option) rejects with `NESTED_TRANSACTION_NOT_SUPPORTED`; so
does an open transaction without nested transactions; an option the database doesn't offer throws in
`doBeginTransaction` before anything is sent. The level is counted after the begin resolves, and a count that moved in
between is `FORBIDDEN_CONCURRENT_USAGE`. `executeCommit` and `executeRollback` reject with `NOT_IN_TRANSACTION` outside a
transaction, unless `validateInTransaction()` is false: Oracle commits without one begun, because every statement runs
in a transaction. A commit that fails leaves the transaction open (the rollback follows); a rollback that fails ends it.

### A transaction the database rolls back by itself

Some errors make the database roll back the whole transaction without being asked: a deadlock (MySQL, MariaDB, SQL
Server), an error that dooms the transaction (SQL Server), any failed statement on PostgreSQL (the transaction stays
failed, and the commit is answered `ROLLBACK`), a conflict clause that rolls back on SQLite. The statements that
follow would run outside any transaction, each committed at once. `TransactionOutcome`
([`src/queryRunners/transactionOutcome.ts`](./transactionOutcome.ts)) follows that, on `transactionOutcome` of each
managed runner:

1. Each primitive starts with `rejectWhenRolledBackByTheDatabase()`: after such a rollback, a statement is rejected
   without being sent, with a `TRANSACTION_ERROR` of type `transaction rolled back` caused by the statement that ended
   the transaction (`rolledBackError`).
2. A failed statement goes through `statementOfTheTransactionFailed`, the handler of a failure of every primitive
   (a field created once per runner, so no closure is created per query). Inside a transaction it records the first
   failure (`statementFailed`) and asks `isTransactionOpenInTheDatabase(error)`; `false` marks the transaction rolled
   back (`rolledBackByTheDatabase`).
3. `executeCommit` rejects with `rolledBackError()` without sending anything.
4. `executeRollback` sends nothing when the database already rolled back (`rollbackAlreadyDone`), and calls
   `rollbackAlreadyDoneByTheDatabase()` so the runner drops what it held (the reserved connection, the `Transaction`
   of mssql).

How each database answers the question:

| Runner | How it knows |
|---|---|
| better-sqlite3, bun:sqlite, node:sqlite | the flag of the connection (`inTransaction`, `isTransaction`) |
| mysql2, mariadb, Bun SQL MySQL | the reason of the error: a deadlock (`isTransactionOpenAfterMySqlMariaDBError`) |
| pg, PGlite, postgres.js, Bun SQL PostgreSQL | `PostgresTransactionOutcome`: the answer to the commit (`checkPostgresCommit`, `ROLLBACK` throws), and in a transaction the driver commits, `failureOfTheTransaction` after any failed statement |
| `MssqlPoolQueryRunner` | the `rollback` event of the `Transaction` of mssql with `aborted`, already received when the statement fails |
| sqlite-wasm, Bun SQL SQLite, Oracle | not answered: `undefined` |

When the driver begins and commits the transaction itself (`executeInTransaction` of a reserving runner), the body
ends with `failureOfTheTransaction()` when there is one, so the driver rolls back instead of committing.

### The options of the begin

`BeginTransactionOpts` is `[isolation level, access mode]`; the connection builds it with `isolationLevel`
([README of the connections](../connections/README.md#isolation-levels)). `getTransactionLevel` translates the level
into the words of the database and `getTransactionAccessMode` checks the access mode; both throw for what the database
doesn't offer. `createBeginTransactionOptions` writes `isolation level <level>, <access mode>`, and three places read
it: the `begin transaction` of `SqlTransactionQueryRunner`, the `set transaction` of
`DelegatedSetTransactionQueryRunner`, and the options given to `begin` of the driver in a reserving runner. An override
of it changes all of them: `BunSqlMySqlQueryRunner` returns only the access mode (MySQL and MariaDB take only that in
`start transaction`), sets the level before on the same reserved connection in `beginNativeTransaction`, and writes its
own `createBeginTransactionQuery` (`set transaction isolation level ...; start transaction ...`). SQL Server takes no
access mode (`sqlServerTransactionAccessMode`), and `MssqlPoolQueryRunner` gives the level to `begin` of mssql.

The connection gives each statement of a transaction a context of the query. The commit and the rollback of
`AbstractQueryRunner.executeInTransaction` have no options, as when the user calls them, and the context of the begin,
so a wrapper sees it on each statement of the transaction; a runner of a driver passes it to the statements it sends
(`doBeginTransaction`, `doCommit`, `doRollback`), so the check of the zone of the session reads the configuration of
the connection there too. A pool runner keeps it with the options of the begin until the first statement of the
transaction takes a connection.

### Pool runners

A pool runner holds no connection outside a transaction: each query takes one with `getConnection`, runs on the
child and gives it back in `connectionUseEnded`. When the driver gives it back with a promise (mariadb's `release()`,
oracledb's `close()`), a failure is ignored (`ignoreReleaseFailure`): the query already ended, and an unhandled
rejection would end the process on Node.js (and on Bun). pg and mysql2 give it back synchronously.

`executeBeginTransaction` takes no connection: it validates the options (so a wrong one fails there, as on the other
runners), sets the level to 1 and keeps the options. The first statement of the transaction takes the connection and
begins the transaction on the child with those options; a transaction without statements takes no connection, and its
commit or rollback send nothing. A commit that worked, or any rollback, gives the connection back. A connection taken
while another query already took one (a concurrent use of the runner) is given back, and the query is rejected with
`FORBIDDEN_CONCURRENT_USAGE`; the connection of the other query stays with it. `executeConnectionConfiguration`
outside a transaction is rejected with `NOT_IN_TRANSACTION`: only a transaction holds a dedicated connection.

**A connection goes back to the pool when the last query on it ends.** Each connection taken is a `ConnectionUse`: the
child runner and the count of the queries (and `execute`) running on it, each of which ends through its `ended`. A
query started while another one holds the connection runs on it and is counted on it. The connection goes back to the
pool when its count reaches 0 and it isn't the connection of a transaction that is running: never while a query still
runs on it, whatever ended first (the query that took it, a commit or a rollback, a begin that failed). Two cases detach
the current connection, which then goes back to the pool when its last query ends:

- a transaction begins while queries begun outside it still run on the current connection (a query that escaped the
  function of an earlier transaction, sent while its commit ran): the transaction never runs on a connection where
  its begin wasn't sent, so its first statement takes a connection of its own;
- the begin of a transaction fails while another statement already runs on that connection: the rollback that
  follows has nothing to roll back on it.

The count belongs to the connection, not to the pool runner, so a detached connection keeps counting its own queries.
The `ConnectionUse` is kept on the child runner (under a `Symbol`) and used again when the pool gives the same child
back with nothing running on it (pg, mysql2, mssql), so a query creates no object for it; mariadb and oracledb, with a
child per query, create one per query. The kept `ConnectionUse` holds the pool runner that used the connection last,
until another one uses it.

A pool gives back the connections it keeps, so the child of a connection is created once and used again:
`PgPoolQueryRunner` and `MySql2PoolQueryRunner` keep it on the connection (`keepQueryRunnerOn`, under a `Symbol` of
the module, not a `WeakMap`) and take it back (`queryRunnerKeptOn`) when it has no transaction and was created with
the same options (the nesting of transactions on pg, the database on mysql2), since several runners, each with its own
options, can share a pool. A connection that isn't extensible (a wrapper, a mock) gets a new child each time. mariadb
and oracledb give a new object for each `getConnection()`, even for the same connection of the pool, so their runners
create a child per query: keeping it on that object would cost more than it saves.

`executeQuery` of a pool runner runs on the child of the transaction directly, and takes a connection otherwise with
one function per query (the one that receives the connection, with the query), not two.

`MssqlPoolPromiseQueryRunner` is the exception: its child is an `MssqlPoolQueryRunner` over the whole pool, because
mssql only gives a connection of its pool for a `Transaction`; releasing it does nothing. It keeps that child in a
field of its own, used again outside a transaction: on the pool, shared by other runners, a query of one of them would
run in the transaction of another.

### Reserving runners

postgres.js and Bun SQL begin and commit a transaction themselves in a function they receive (`begin(fn)`), and a
transaction begun apart runs on a reserved connection:

- `executeInTransaction` runs the body inside `begin` (`beginNativeTransaction`), with `transaction` set while it runs.
  `executeInTransactionCallsBeginAndCommit` is then false: a wrapper doesn't see a begin or a commit, and
  `InterceptorQueryRunner` shows them as if they had run.
- `executeBeginTransaction` reserves a connection (`reserve()`), runs the `begin` there and keeps it in
  `lowLevelTransaction` until the commit or the rollback, which release it. A connection the caller reserved is never
  released by the runner. Each driver gives a reserved connection back with `releaseReservedConnection`, as the pool
  runners do with `releaseConnection`, and nothing waits for it (`execute` neither): both drivers take the
  connection back, or close it, inside `release()` (Bun, once no query still runs on it). postgres.js's `release()` is synchronous and returns nothing; Bun
  SQL's returns a promise that is already resolved (its types: "the returned promise resolves right away"), handled
  with `ignoreReleaseFailure` as the promise of a driver it types, not as a known failure.
- A runner created over a transaction of the driver rejects any begin (`NESTED_TRANSACTION_NOT_SUPPORTED`).
- `PostgresQueryRunner` over a reserved connection can't call `begin` (postgres.js has none there):
  `driverBeginsTheTransaction()` is false and the transaction goes through SQL.
- `BunSqlSqliteQueryRunner` runs the low-level transaction on the connection itself: SQLite has one connection, which
  Bun SQL doesn't reserve.

A subclass doesn't declare again `connection`, `transaction` or `lowLevelTransaction`: a field declared in a subclass
is set to `undefined` after the constructor of the base.

### Low-level and nested transactions

`lowLevelTransactionManagementSupported` is true on every runner of the library: it is part of the public `QueryRunner`
for a runner of the user that manages a transaction only with `transaction(fn)`, which answers `false` and makes
`beginTransaction` reject with `LOW_LEVEL_TRANSACTION_NOT_SUPPORTED`
([docs/api/error-management/library-raised-errors.md](../../docs/api/error-management/library-raised-errors.md)).
`isMocked` is likewise for the code of the user, which the library doesn't read: whether the runner takes the place of
the database ([docs/configuration/query-runners/index.md](../../docs/configuration/query-runners/index.md));
`ChainedQueryRunner` answers what the runner it wraps answers. `nestedTransactionsSupported` is false
by default; `PgQueryRunner`, `PgPoolQueryRunner` and `PgLiteQueryRunner` take `allowNestedTransactions`, and
`MockQueryRunner` allows them unless `allowNestedTransactions: false` (`NoopQueryRunner` sets it false by default).

## The wrappers and the mocks

**`ChainedQueryRunner`** passes every member to the runner it wraps, and a subclass overrides only what it changes.
`InterceptorQueryRunner` overrides the executions and the statements of a transaction (a statement of a transaction
has an empty query and its options as the params); its payload goes from `onQuery` to the other two without being kept
on the runner. The connection calls `executeInTransaction` with its own runner, the outermost wrapper, as the
outermost runner, and each wrapper passes it down unchanged, so the begin, the commit and the rollback go through every
wrapper.

**`MockQueryRunner`** executes nothing: each query and each statement of a transaction goes to `executeMockedQuery`
with its index, which calls the function given (or `noopQueryExecutor`). The value is checked against the shape of the
type of query (`checkedResult`, `INVALID_MOCKED_VALUE`), and then the library reads it as a real result. With the
`queryRunner` option it imitates the `addParam` of that runner, from `queryRunnerParamBindings`, and only accepts the
databases of `queryRunnerDatabases`; without it, it uses `databaseParamBinding` of its database. Its `isSqlError` is
true only for a `TsSqlError`, so an error of the application comes out as it is. The cells of the test matrix use it
this way: [`test/TEST_LIB.md`](../../test/TEST_LIB.md#how-the-mock-of-a-cell-imitates-its-runner).

**`NoopQueryRunner`** is a mock without a function and without nested transactions by default.
**`NoExecutionQueryRunner`** rejects every query, every statement of a transaction and `execute` with
`QUERY_NOT_ALLOWED`: for a connection used only for its methods.

## The errors

`getErrorReason(error)` of `AbstractQueryRunner` gives the reason of a `TsSqlError` as it is and asks the hook
`errorReasonOfDriver` for any other error; `isSqlError(error)` is true for a `TsSqlError` or when the hook
`isErrorOfDriver` says so. The base answers `UNKNOWN` and true; the runner of a driver, and its pool runner, override
the two hooks with the mapper of the driver (with `this.database` on MySQL and MariaDB). The connection reads both (see [Executing a query](#executing-a-query)).

The `errorMappers/` folder of each database has three kinds of file:

| Kind | PostgreSQL | MySQL, MariaDB | SQLite | SQL Server | Oracle |
|---|---|---|---|---|---|
| The engine: an engine error, already read, to a reason | `PostgresErrorMapper` | `MySqlMariaDBErrorMapper` | `SqliteErrorMapper` | `SqlServerErrorMapper` | `OracleErrorMapper` |
| The catalogue of codes | `PostgresSqlStateCodes` | `MySqlMariaDBErrorCodes` | `SqliteErrorCodes` | `SqlServerErrorCodes` | — |
| One per driver: reads its error, and its own codes | `PgErrorMapper`, `PostgresJsErrorMapper`, `PgLiteErrorMapper`, `BunSqlPostgresErrorMapper` | `MySql2ErrorMapper`, `MariaDBErrorMapper`, `BunSqlMySqlErrorMapper` | `BetterSqlite3ErrorMapper`, `BunSqliteErrorMapper`, `BunSqlSqliteErrorMapper`, `NodeSqliteErrorMapper`, `Sqlite3WasmOO1ErrorMapper` | `MssqlErrorMapper` | `OracleDBErrorMapper` |

A driver mapper exports `get<Driver>ErrorReason` (`UNKNOWN` for an error that isn't of its driver) and
`is<Driver>Error` (`isBunSqlMySqlAnyError` for Bun SQL MySQL). The Bun SQL mappers give `SQL_UNKNOWN` for an error of
Bun SQL they don't recognise. It reads the fields of the driver's error into the engine's shape (`PostgresEngineError`,
`MySqlMariaDBEngineError`, `SqliteEngineError`, `SqlServerEngineError`, `OracleEngineError`) and lets the engine mapper
decide; what only the driver raises (a network code, `NJS-` of oracledb, a closed pool) it maps itself. The helpers of
[`errorMappers/errorReasonUtils.ts`](./errorMappers/errorReasonUtils.ts) read a property only when it has the expected
type, and add `databaseErrorNumber` to a reason; not every mapper uses them.

`MySqlMariaDBErrorCodes` keeps the names and numbers of MySQL (`MYSQL_ERROR_CODE_NUMBERS`: those of 8.4, and those of
5.7 and 8.0 that 8.4 no longer lists, which 5.7 still sends), of MariaDB (`MARIADB_ERROR_CODE_NUMBERS`), both joined
(`MYSQL_MARIADB_ERROR_CODE_NUMBERS`, to recognise the name of an error of either engine), and the name of each number on
each engine (`MYSQL_ERROR_NUMBER_CODES`, `MARIADB_ERROR_NUMBER_CODES`, only the numbers with a single name). What an
error number means is a table per engine: `MySqlMariaDBErrorNumbers` has the numbers both engines give the same meaning
(the errors they had before MariaDB forked), `MySqlErrorNumbers` and `MariaDBErrorNumbers` the ones of each engine, and
each of the two builds its table (`MYSQL_ERROR_NUMBER_MEANINGS`, `MARIADB_ERROR_NUMBER_MEANINGS`) from the shared
numbers and its own. The same number can be another error on the other database, which is why the MySQL and MariaDB
mappers require the database of the connection (every query runner passes it), and why the number is read only with the
table of that database. A driver names a number with its own catalog (mysql2 with MySQL's, mariadb with MariaDB's),
which on the other engine can be another error, so the mapper of each driver replaces that name, for an error of the
engine with a number, with the one the catalog of the database of the connection gives it (mysql2 on MariaDB, mariadb on
MySQL). A number that catalog doesn't name is left without a name, so the words of a name don't classify it; with mysql2
3.24 and mariadb 3.5 that is, on MySQL, 98 of the numbers mysql2 names (89 handler errors `HA_*` below 1000, which MySQL
reports inside error 1030, 7 placeholders of unused numbers, and 3227 and 3229, whose names 8.4 gives other numbers),
and on MariaDB 126 of the numbers the mariadb driver names (its placeholders `ER_UNUSED_*` and `ER_MYSQL_*`, which
MariaDB doesn't send). Only a number that isn't in the table goes on to the next steps, which read the SQLSTATE, the
words of that name (`DUP`, `FOREIGN`, `LOCK`, ...), the message, and last the range of the number or the prefix of the
name: an error with a number the table doesn't have is classified by the words of its name too, and an error without a
number only by them. A word is a whole word of the name, between its underscores (`hasSymbolWord`): `LOCK` is a word of
`ER_LOCK_WAIT_TIMEOUT` and not of `ER_LH_AVRO_INVALID_BLOCK_SIZE`, `DB` not of `ER_INNODB_…`; a word that names the
same thing in another form is listed with it (`LOCKING`, `SEQUENCES`, `REPLICATION`). A number whose name has a word
that means something else for it goes in the table with the meaning of its text. The reasons themselves, and the tables per database that the documentation shows, are in
`docs/databases/*/errors.md`.

## Invariants and traps

- **The params keep the value the connection handed.** What only the driver needs is made at execution on a copy; logs,
  interceptors and mocks see the params as they are ([§2.3 and §2.4 of the contract](./CONTRACT.md#23-what-the-params-hold)).
- **A runner's `addParam` is its binding.** It calls `queryRunnerParamBindings.<Runner>`; a rule written in the runner
  instead would not be imitated by the mock, and the mock cells would show other SQL than the real ones.
- **The mock follows the bindings.** A change to a placeholder changes the SQL of every mock test of that database:
  the snapshots of the matrix change with it.
- **The isolation levels are a table per database** (`transactionIsolationLevel.ts`) that must say the same as the
  overloads of `isolationLevel` of each connection ([README of the connections](../connections/README.md#isolation-levels)).
- **On a synchronous SQLite runner, every result goes through the runner's promise provider.** With
  `SynchronousPromise` a whole query runs without deferring only if nothing in between uses the global `Promise`; a
  primitive catches the synchronous throw of the driver and returns a rejected promise of its provider.
- **The handlers passed to `then` are created once.** `statementOfTheTransactionFailed`, `connectionUseEnded` and the `ended` of a `ConnectionUse`, `nothing`, `noRows`, `rowsOfOneStatement`, `changedRowsOf`: a function of the module or
  a field of the runner, never a closure per query
  ([CLAUDE.md](../../CLAUDE.md#other-library-rules), the garbage of the code run on each query).
- **An empty `returning({})`** leaves the SQL without the clause: `executeMutationReturning` runs it as a mutation and
  gives no rows, because the path that reads rows fails or reads the header of the result on some drivers.
- **A script of several statements on SQLite** runs with `exec` only without params: a prepared statement rejects more
  than one (better-sqlite3) or runs only the first (node:sqlite, bun:sqlite). As an insert, an update or a delete,
  whose count is read, SQL of several statements is refused before it runs on those drivers and on Bun SQL SQLite
  (which gives the sum of the counts): the count is the one of the last statement on every runner that gives it
  ([§3.1 of the contract](./CONTRACT.md#31-per-runner-what-it-sets-per-query-and-what-it-delivers)).
- **An insert that inserted no row** (`on conflict do nothing`, `insert ignore`) gives `null` as its id: the id the
  driver reports then is the one of an earlier statement, or 0.
- **The driver object is checked at construction** (`INVALID_CONFIGURATION`), never with a query
  ([§5 of the contract](./CONTRACT.md#5-the-driver-object-what-the-runner-checks-isolates-and-leaves-to-the-user)).
- **A fix that relies on the internals of a driver** has a test that fails when they change:
  `MssqlPoolQueryRunner` flags the connection of a transaction the server aborted (`_acquiredConnection`,
  `hasError`), watched in `test/runners/sqlserver/` ([`RUNNER_TESTS.md`](../../test/RUNNER_TESTS.md)).
- **SQL Server keeps the isolation level on the session** after a transaction: when a transaction changed it,
  `MssqlPoolQueryRunner` puts back the one of the pool (`connectionIsolationLevel`) before the transaction ends, and
  when it can't, flags the connection as broken (the item above).

## How it is tested

- **The cell matrix** (`test/db/`) drives each runner through a connection; its mock cells use `MockQueryRunner`
  imitating the runner of the cell.
- **The runner tests** ([`test/runners/`](../../test/runners/), guide in
  [`test/RUNNER_TESTS.md`](../../test/RUNNER_TESTS.md)) call each exported runner directly with hand-written SQL.
  `runners/lib/runnerContract.ts` (`describeRunnerContract`) is what every runner promises: the shapes of the results
  and their errors, returning, ids, procedures, transactions (levels, access modes, nesting, the guards), concurrent
  use, the classification of errors. Each `runners/<db>/<Runner>.test.ts` hands it a factory and adds what is
  particular. Also: `overADriverTransaction.ts` (`forUseInTransaction` and the runners created over a transaction of the
  driver), `deadlockRollback.ts` (a transaction rolled back by a deadlock on MySQL and MariaDB),
  `postgres/TransactionThroughWrappers.test.ts` (the statements an interceptor shows),
  `general/PoolReleaseFailure.test.ts`, and the general-purpose runners in `runners/general/`. Run them with
  `bun run tests:runners` (`--docker --wasm` for every engine).
- **The error mappers** are tested three ways: real errors provoked on each engine (`error.*`, `errorScenarios.ts`),
  codes the engine raises on demand checked against the tables of `docs/databases/*/errors.md` (`raised.*`), and
  synthetic errors of each driver (`runners/general/mappers/*.synthetic.test.ts`) with a guard of the shape of the
  driver's error (`error.driver-error-shape`).
- **The environment tests** ([`test/ENVIRONMENT_TESTS.md`](../../test/ENVIRONMENT_TESTS.md)) run the runners with the
  process in other zones and a database outside UTC.
- **The parameters and the modules of each database**: the matrix asserts the SQL and the params the bindings write,
  through `MockQueryRunner` in a mocked run and through the real runner with `--docker`/`--wasm`; the parameter types
  of each database have their tests in `test/runners/`, listed in CONTRACT.md §2.2;
  `test/runners/general/MockQueryRunner.test.ts` covers the mock. The zone of the process and of the session:
  `ProcessTimeZone.test.ts` and `DatabaseTimeZone.test.ts` in `test/runners/general/`. The functions of SQLite:
  `test/runners/sqlite/` (`RegisterSqliteFunctions`, `SqliteDecimalFunctions`, `SqliteUuidFunctions`).
- **The context of the query**: `QueryRunnerFunctions.test.ts` (what the query builders record, the metadata of the
  type adapters, the result columns, where it was executed, `createQueryContext` of the connection) and `SqlDataType.test.ts`, in
  `test/runners/general/`.
- **Coverage**: `bun run coverage:runners` measures the runners and `bun run coverage:mappers` the error mappers
  ([CLAUDE.md](../../CLAUDE.md#commands), [`test/COVERAGE.md`](../../test/COVERAGE.md#coverage-of-the-query-runners)).

## Extending it

**A runner for a new driver of a supported database.**

1. Pick the base by how the driver works: one connection with transactions in SQL (`SqlTransactionQueryRunner`), one
   connection whose driver begins the transaction (`DelegatedSetTransactionQueryRunner`), a pool
   (`AbstractPoolQueryRunner` over the runner of one connection), a `Sql` that reserves and begins in a function
   (`AbstractReservingSqlQueryRunner`), a synchronous SQLite driver (`AbstractSqliteStatementQueryRunner`).
2. Write the primitives, `useDatabase` with `assertDatabase`, `getNativeRunner`, `getCurrentNativeConnection` and
   `execute`. Begin each primitive with `rejectWhenRolledBackByTheDatabase()`, pass failures to
   `statementOfTheTransactionFailed`, and answer `isTransactionOpenInTheDatabase` from what the driver gives, or leave
   it `undefined`.
3. Add its binding to `queryRunnerParamBindings` and `queryRunnerDatabases`, its name to `QueryRunnerName`, and make
   its `addParam` call the binding.
4. Write its error mapper in `<db>/errorMappers/`, over the engine mapper, and override `errorReasonOfDriver` and
   `isErrorOfDriver` with it.
5. Follow the checklist of [§6 of the contract](./CONTRACT.md#6-adding-or-changing-a-query-runner--checklist) for the
   values, add its path to `src/exports/v2/` and `package.json` (see [CLAUDE.md](../../CLAUDE.md#when-adding-or-changing-public-behavior)),
   and its tests in `test/runners/<db>/` (the "Adding a runner" steps of
   [`RUNNER_TESTS.md`](../../test/RUNNER_TESTS.md#adding-a-runner)).

**Not a runner: a library over a driver that already has one.** An ORM or a job queue that uses a supported driver gets
no query runner of its own: it shares the pool or a connection with the runners of that driver, as
[Combining with another library](../../docs/configuration/query-runners/combining-with-another-library.md) shows for
Prisma and pg-boss. A runner of its own would follow each major version of that library and see transactions it doesn't
manage.

**A parameter type or a placeholder** changes in `<db>/<db>ParamTypes.ts`; the binding in `queryRunnerParams.ts`
calls it, so the mock follows.

**A new database.** Its folder here, its `DatabaseType`, its rule of parameters (`<db>/<db>ParamTypes.ts`) and its
entry in `databaseParamBinding`, its isolation levels in `transactionIsolationLevel.ts`, its engine mapper and
catalogue, and a dialect in `test/runners/lib/dialects.ts`.

**A new kind of wrapper.** Extend `ChainedQueryRunner`, or `InterceptorQueryRunner` when it only needs to see each
query and its outcome; remember that a driver that begins its own transactions doesn't call the begin and the commit.

## The types of Bun

The query runners of Bun take and give the types of their driver, as every runner does: the `SQL` of `bun`
(`AbstractBunSqlQueryRunner.ts` and the three runners of Bun SQL) and the `Database` of `bun:sqlite`
(`sqlite/BunSqliteQueryRunner.ts`, also in `registerSqliteFunctions`), so who keeps the runner keeps the template call,
`close()` or `serialize()` of what `getNativeRunner()` gives. They are the only modules of `src/` that import from `bun`
or `bun:sqlite` (`no-restricted-imports`, with an exception for them in `.oxlintrc.json`). Those types declare the
globals of Bun (`Bun` and others) for the whole program that loads them, so a module of the library could use a global
that Node doesn't have and still compile: `bun run validate` compiles also the program of `src/` without them and their
public paths (`tsconfig.withoutBun.json`), which loads no type of Bun. Each of them begins with
`/// <reference types="bun-types" preserve="true" />`, which the compiler keeps in its declaration (without `preserve`
it drops it): a user who installed only `bun-types`, without `@types/bun` and without listing it in `types`, has no
module `bun` to resolve the import from, and with `skipLibCheck` the types of the runner would be `any` without an
error; the reference loads `bun-types`, which declares the modules `bun` and `bun:sqlite` (`check-declarations` compiles
a consumer with only `bun-types`, also with `skipLibCheck`, where a parameter that is `any` is what fails). With
`@types/bun` it resolves from the `node_modules` of npm, of pnpm and of the isolated linker of `bun install`; only pnpm
with `hoist: false` and without `skipLibCheck` reports it (TS2688), next to the same error `@types/bun` already gives
there for `node`, and `skipLibCheck` silences both with the types of Bun still resolved. Inside a runner, what the types
of Bun give through a conditional type (the result of `begin`, the functions `registerSqliteFunctions` registers) is
read through a local interface of what it calls, which a `SQL` or a `Database` of Bun is, instead of a cast. The error
mappers recognise an error by the class of Bun read when the error is mapped (`Bun.SQL.PostgresError`, the `SQLiteError`
of `process.getBuiltinModule('bun:sqlite')`), the same classes `bun` and `bun:sqlite` export, so a mapper imports
nothing of Bun and loads on Node.
