# The connections

This folder has the class the user starts from: one connection per database (`PostgreSqlConnection`,
`SqliteConnection`, ...), which the user extends with a class of their own. A connection does three things:

- it **creates the queries and the values** of the user: `selectFrom`, `insertInto`, `update`, `deleteFrom`, `const`,
  the aggregate functions, the fragments, `dynamicConditionFor`, ... It creates them and hands them out; the query
  builders ([`src/queryBuilders/`](../queryBuilders/README.md)) and the value sources
  ([`src/typeSystem/`](../typeSystem/README.md)) do the rest;
- it **manages the transactions**: `transaction`, `beginTransaction`, `commit`, `rollback`, and the functions deferred
  to the commit or the rollback;
- it **owns the semantics of the values**: how a value of each data type is converted when it is sent
  (`transformValueToDB`) and when it is read (`transformValueFromDB`), and the options that change the SQL (the
  protected fields its SQL builder reads).

Read the [README of `src/`](../README.md) for the place of this layer in the library. The contract between the
connection and the query runners, per data type and per runner, is [`src/queryRunners/CONTRACT.md`](../queryRunners/CONTRACT.md):
this file links to it and doesn't repeat it.

## The files

| File | What it has |
|---|---|
| [`AbstractConnection.ts`](./AbstractConnection.ts) | The base of every connection: the constructor, the transactions, the creation of queries, values, aggregates and fragments, `executeProcedure` / `executeFunction`, the conversions of the values, the options common to every database, the quoting of identifiers |
| [`ConnectionImpl.ts`](./ConnectionImpl.ts) | `ConnectionImpl`, the state of a connection under its `[impl]`: its SQL builder, its `TransactionState`, and the hooks a connection of a database overrides in its own subclass (see [The state of a connection](#the-state-of-a-connection)); `connectionImplOf` |
| [`transactionState.ts`](./transactionState.ts) | `TransactionState`: the lists of the functions deferred to the end of a transaction and the bodies of `transaction`, `beginTransaction`, `commit`, `rollback` and the `execute…Next…` registrations, which the connection calls (see [Transactions](#transactions)) |
| [`valuesFromDB.ts`](./valuesFromDB.ts), [`valuesToDB.ts`](./valuesToDB.ts) | The conversion of each family of data types received from and sent to the database, which `transformValueFromDB` and `transformValueToDB` call (see [The base](#the-base)) |
| [`connectionMembers.ts`](./connectionMembers.ts) | The bodies of the members only some connections have (`sequenceOf`, `stringConcatDistinctOf`, `aggregateAsArrayDistinctOf`, `aggregateAsArrayOfOneColumnDistinctOf`, `anyValueOf`, `beginTransactionOptsOf`) |
| [`Connection.ts`](./Connection.ts) | The public types `Connection<DB>` (any connection of a database, an alias of `AbstractConnection<DB>`) and `TransactionIsolationLevel<DB>` |
| [`transactionDeferredFunctions.ts`](./transactionDeferredFunctions.ts) | How the functions deferred to the commit or the rollback run, and their errors; `isPromise` (see [`isPromise` and synchronous promises](#ispromise-and-synchronous-promises)) |
| [`postgreSql/PostgreSqlConnection.ts`](./postgreSql/PostgreSqlConnection.ts), [`mySqlMariaDB/MariaDBConnection.ts`](./mySqlMariaDB/MariaDBConnection.ts), [`mySqlMariaDB/MySqlConnection.ts`](./mySqlMariaDB/MySqlConnection.ts), [`oracle/OracleConnection.ts`](./oracle/OracleConnection.ts), [`sqlServer/SqlServerConnection.ts`](./sqlServer/SqlServerConnection.ts), [`sqlite/SqliteConnection.ts`](./sqlite/SqliteConnection.ts) | The connection of each database, in the folder of its database: its options, the members only it offers, its overrides of the conversions, the reading and writing of the names of its types (`sqlDataTypeFrom`, `buildNativeSqlDataTypeOf`, with the functions of the module below the class), and the subclass of `ConnectionImpl` of the database, not exported |
| [`NoopDBConnection.ts`](./NoopDBConnection.ts) | A connection to no database, with `NoopDBSqlBuilder`, that keeps the last query and its params (`NoopInterceptQueryRunner`) |
| [`mySqlMariaDB/mySqlMariaDBSqlDataTypes.ts`](./mySqlMariaDB/mySqlMariaDBSqlDataTypes.ts) | The SQL data type of a name of a type, and the name of a SQL data type, for MariaDB and MySQL, which share them (the other databases read and write theirs in their connection) |
| [`oracle/oracleSqlMacros.ts`](./oracle/oracleSqlMacros.ts) | Whether the SQL macros of the library are in the database |
| [`sqlite/SqliteConfiguration.ts`](./sqlite/SqliteConfiguration.ts) | The public types of the options of SQLite: `SqliteDateTimeFormat`, `SqliteDateTimeFormatType`, `SqliteDecimalStrategy`, `SqliteFunctionsOptions` |

Code of the connections that lives elsewhere:

| File | What it has |
|---|---|
| `ConnectionLike` in [`src/tables/TableOrViewLike.ts`](../tables/TableOrViewLike.ts) | `ConnectionLike<DB>`, what a `Table`, a `View` or `Values` reads of a connection: its `[connection]` |
| [`src/vocabulary/sourceName.ts`](../vocabulary/sourceName.ts) | `NDBType`, `NConnection`, `NDB`: the name of the database of a connection, for TypeScript |
| [`src/queryRunners/transactionIsolationLevel.ts`](../queryRunners/transactionIsolationLevel.ts) | The isolation levels each database offers, and their words in its SQL |
| [`src/values/calendar.ts`](../values/calendar.ts) | `setTheHourOfALocalDate`, and the patterns of a temporal text |
| [`src/typeSystem/familyQuestions.ts`](../typeSystem/familyQuestions.ts) | The questions about the family of a class (`isIntClass`, ...) the conversions decide by |
| `ConnectionConfiguration` in [`src/queryRunners/QueryRunner.ts`](../queryRunners/QueryRunner.ts) | The options of a connection as its SQL builder and its query runner read them |

## The hierarchy

```
AbstractConnection<DB>                       queries, values, transactions, conversions, common options
├── PostgreSqlConnection<NAME>               + sequence
├── MariaDBConnection<NAME>                  + sequence
├── OracleConnection<NAME>                   + sequence
├── SqlServerConnection<NAME>                + sequence
├── NoopDBConnection<NAME>                   + sequence
├── MySqlConnection<NAME>                    no sequences
└── SqliteConnection<NAME>                   no sequences
```

Every class is `abstract`: the user extends the one of their database, with the name of their connection as `NAME`,
and creates their own class:

```ts
class DBConnection extends PostgreSqlConnection<'DBConnection'> {
    // An option of the connection
    protected override insensitiveCollation = 'acs'
    // A sequence of the database
    customerSeq = this.sequence('customer_seq', 'int')
    // A stored procedure or function, through the protected executeProcedure / executeFunction
    myFunction(a: number) {
        return this.executeFunction('my_function', [this.const(a, 'int')], 'int', 'required')
    }
}
```

The tables and views are not members of the connection: they are classes of their own whose first type argument is
the class of the connection (`Table<DBConnection, 'TCustomer'>`). They read the name of its database from its
`[connection]` (`ConnectionLike`), so a table of one connection can't be used in a query of another.

Each public connection is exported by the path of its database (`ts-sql-query/postgresql`, ...; see
[`src/exports/v2/`](../exports/v2/)). `AbstractConnection` isn't exported:
`Connection<DB>` of [`Connection.ts`](./Connection.ts) names any connection of a database. No path of version 2
exports `NoopDBConnection`: it is reachable only through `ts-sql-query/__UNSUPPORTED__/connections/NoopDBConnection`,
and no test creates one.

### The name of the connection, for TypeScript

`DB` is the template literal `NConnection<'postgreSql', NAME>`, `postgreSql:DBConnection/` (see the comment at the top
of [`sourceName.ts`](../vocabulary/sourceName.ts)). It is the root of the `NSource` of every table, view and value of that
connection, and `SameDB<DB>` in the signatures of the connection checks that an argument belongs to it. `NDB` is a
plain `string`: the shape of `DB` isn't enforced in the type parameters, to make it easier for TypeScript.

### The constructor

Each connection of a database takes the query runner and, as its second argument, an SQL builder, a new one of its
dialect by default. It calls `super`, and then `queryRunner.useDatabase('<database>')`, which throws when the query
runner doesn't serve that database. The constructor of `AbstractConnection` wires the SQL builder to the connection
once (`queryRunner`, `connectionConfiguration`, `defaultTypeAdapter`, `nextTypeAdapter`), as
[the README of the SQL builders](../sqlBuilders/README.md#the-hierarchy-and-how-a-connection-gets-its-builder)
describes, and exposes the protected conversions as the public `defaultTypeAdapter`. `connectionConfiguration` and
`defaultTypeAdapter` are the connection object itself, seen through a public interface: no value is copied.

### The state of a connection

A connection is a class the user extends, so what the library keeps on it goes under one key, `[impl]`
([`CONVENTIONS.md` §2](../CONVENTIONS.md#2-internal-state)): an instance of `ConnectionImpl`, created by the
constructor of `AbstractConnection` from the class the connection of each database gives it as its third argument
(`PostgreSqlConnectionImpl`, ..., the base for `NoopDBConnection`), and set non-enumerable, so a log of the connection
shows only its own properties. No name of a member of the user's connection collides with the library's, and the
public types of the connections don't declare `[impl]`: the code of the library reads it with `connectionImplOf`.

The impl has the SQL builder (`sqlBuilder`, which every query of the connection is created with), the
`TransactionState` (`transaction`), the connection seen through its options (`configuration`, protected), and the
hooks of the conversions a database overrides in its subclass (see [The base](#the-base)). The protected options and
methods the user overrides (`insensitiveCollation`, `getDurationFractionDigits`, `transformValueToDB`, `escape`, ...)
are API and stay members of the connection; the subclass of the impl of a database reads an option the user sets
through `configuration`, when it is used, never copied.

`NoopDBConnection` wraps the query runner given (a `NoopQueryRunner` by default) in `NoopInterceptQueryRunner`, a
`ChainedQueryRunner` that keeps in `lastQuery` and `lastParams` the last query, or `'begin transaction'`, `'commit'`
or `'rollback'` and their options.

## The members only some databases offer

A member the database doesn't offer **doesn't exist** on its connection, so its use doesn't compile with
"Property ... does not exist", not with "Property ... is protected". So it isn't declared in `AbstractConnection` and
narrowed: each connection whose database offers it declares it, with its signatures, its types and its JSDoc for that
database. The body is the same on every database: one call to a function of
[`connectionMembers.ts`](./connectionMembers.ts), or one line of its own:

| Member | Declared on | Body |
|---|---|---|
| `sequence` (protected) | PostgreSQL, MariaDB, Oracle, SQL Server, NoopDB | `sequenceOf` (`new SequenceQueryBuilder(...)`) |
| `aggregateAsArrayDistinct`, `aggregateAsArrayOfOneColumnDistinct` | PostgreSQL, MariaDB, SQLite, NoopDB | `aggregateAsArrayDistinctOf`, `aggregateAsArrayOfOneColumnDistinctOf` |
| `stringConcatDistinct` | PostgreSQL, MariaDB, MySQL, Oracle, SQLite (without a separator), NoopDB | `stringConcatDistinctOf` |
| `anyValue` | PostgreSQL, MySQL, Oracle, SQLite, NoopDB | `anyValueOf` |
| `default` | every connection but SQLite | its own (`new DefaultImpl()`) |
| `isolationLevel` | every connection but SQLite, each with the levels its database offers | `beginTransactionOptsOf` |

SQL Server has no `stringConcatDistinct` because its `string_agg` rejects `distinct`, and SQLite no `default` because
its grammar accepts `default` only in the definition of a column, not as a value of an insert or an update (a column
left out takes its default there).

A signature can differ per database: SQLite's `stringConcatDistinct` has no separator, SQL Server's `isolationLevel`
no access mode, and Oracle's takes a level or an access mode, never both. What is the same on every database
(`stringConcat`, `aggregateAsArray`, `count`, ...) is a public method of `AbstractConnection`, written once. The
`types.negative` cells check that an absent member doesn't compile (`dialect-surface.test.ts`).

## Transactions

The connection keeps the state of the functions deferred to the end of the transaction, in a `TransactionState` of
its own ([`transactionState.ts`](./transactionState.ts)), the `transaction` of its impl; whether a transaction is
open is the query runner's (`isTransactionActive()` asks it), and so is how it is begun, committed and rolled back
(`executeInTransaction`, `executeBeginTransaction`, `executeCommit`, `executeRollback`). Each operation gives its
options a context of the query (`executionParamsOf`), so a query runner reads it as it does for a query, and an error
that goes out is a `TsSqlQueryExecutionError` with the source of the call (`executionErrorOf`; an error that isn't of
the database, like one thrown by the code of the application, goes out as it is).

The public methods of the connection (`transaction`, `beginTransaction`, `commit`, `rollback`, the `execute…Next…`
registrations, `getTransactionMetadata`) keep their signatures and JSDoc and call the `TransactionState`; the first
four create there the source of the call (`QueryExecutionSource`), so its stack starts where the user called. The
`TransactionState` calls back `isTransactionActive()` and `rollback()` of the connection, which a connection of the
user may override.

### `transaction(fn, isolationLevel?)`

1. With a transaction open and a query runner that doesn't support nested transactions, it rejects
   (`NESTED_TRANSACTION_NOT_SUPPORTED`).
2. It hands the query runner, through `executeInTransaction`, a body that saves the deferred lists
   (`pushTransactionStack`), calls `fn`, and then runs the functions of `executeBeforeNextCommit`, stopping at the
   first that fails. The query runner commits when the body resolves, and rolls back when it rejects.
3. After the commit, the functions of `executeAfterNextCommit` run; after the rollback, the ones of
   `executeAfterNextRollback`, with the error of the transaction.
4. At the end, either way, the saved lists come back (`popTransactionStack`).

`fn` may throw synchronously (a callback that isn't `async`): the body catches it and rejects, because every query
runner calls the body without a `try` and a synchronous throw would skip its rollback or its cleanup, leaving the
transaction open.

### `beginTransaction`, `commit`, `rollback`

- `beginTransaction` rejects with a query runner that only manages a transaction with `transaction(fn)`
  (`LOW_LEVEL_TRANSACTION_NOT_SUPPORTED`) and while another one is open without nested transactions
  (`NESTED_TRANSACTION_NOT_SUPPORTED`). It saves the lists once the database has begun.
- `commit` and `rollback` reject without a transaction open (`NOT_IN_TRANSACTION`).
- `commit` runs the functions of before next commit first; when one fails it calls `rollback()` and rejects with that
  error, with the error of the rollback attached (`attachRollbackError`, or `attachAdditionalError` for a function of
  after next rollback that failed). A commit the database rejects leaves the transaction open: the lists of after next
  commit and after next rollback stay, and no function of after next rollback runs; the functions of before next
  commit have already run, and their list becomes `false` until the transaction ends, so a second `commit()` doesn't
  run them again and `executeBeforeNextCommit` is refused, saying so. Only the rejection of the commit itself sets it:
  when a function of before next commit fails, the rollback has already ended the transaction and restored the saved
  lists. Once the database committed, the transaction has ended, even if
  a function of after next commit fails.
- `rollback` runs the functions of after next rollback whether the rollback succeeds or fails.

### The deferred functions

`executeBeforeNextCommit`, `executeAfterNextCommit`, `executeAfterNextRollback` and `getTransactionMetadata` keep their
lists and their map on the `TransactionState` of the connection (`beforeCommit`, `onCommit`, `onRollback`,
`transactionMetadata`). Each list has
three states, and the one of before next commit a fourth:

- `undefined`: no function registered;
- an array: the functions registered;
- `null`: its functions are running. Registering a function then throws
  `NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED`; which registrations are refused inside which list is in each method.
- `false`, only the list of before next commit: its functions ran in a commit the database rejected, and the
  transaction is still open. `executeBeforeNextCommit` throws `NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED` with a
  message that says so, and a second `commit()` doesn't run them again.

A transaction begun while another one has lists (a nested transaction, or one begun from a deferred function) saves
them in `transactionStack`, with the `null` of a list being run or the `false` of one already run, and gets its own; they come back when it ends
(`popTransactionStack`, which leaves every list `undefined` when nothing was saved).

How the functions run is [`transactionDeferredFunctions.ts`](./transactionDeferredFunctions.ts):
`callDeferredFunctionsStoppingOnError` for before next commit (the first that fails stops the rest, and the
transaction is rolled back) and `callDeferredFunctions` for the others (all run). A function that fails gives an
`ERROR_EXECUTING_DEFERRED_IN_TRANSACTION` with its index and its list; the next ones are attached to the first
(`attachAdditionalError`). After a rollback, they are attached to the error of the transaction when it is a
`TsSqlQueryExecutionError`; an error of the application has no place for them, so the error of the function goes out,
with the one of the application as its `transactionError`. A function may be synchronous or return a promise; they run
in order, and a synchronous run stays synchronous.

### `isPromise` and synchronous promises

[`transactionDeferredFunctions.ts`](./transactionDeferredFunctions.ts) runs a deferred function and, when it returns a
promise, chains the next ones after it; `AbstractConnection` does the same with the result of the functions before the
commit. Both decide with `isPromise`, which checks for a `then` function (a `PromiseLike`), never
`instanceof Promise`. A query runner may work with another promise: the one its `createResolvedPromise` makes (see
`PromiseProvider` in [`QueryRunner.ts`](../queryRunners/QueryRunner.ts)). The `-sync` cells of the test matrix use
`SynchronousPromise` of the package synchronous-promise, a constructor whose prototype is a plain object with its own
`then`, not a subclass of `Promise`: an `instanceof Promise` would take it for a plain value, so the next function
wouldn't wait for it and its rejection would be lost.

### Isolation levels

`isolationLevel(level, accessMode?)` of each connection offers, in its overloads, only the levels its database
delivers, named with the words of the SQL standard plus `snapshot`. It returns the tuple of `BeginTransactionOpts`
(`[level]`, `[level, accessMode]` or `[undefined, accessMode]`, built by `beginTransactionOptsOf`), typed as
`TransactionIsolationLevel<DB>`, a type marked with the name of the connection so that only that connection accepts
it. The query runner translates the level into the words of its database with `databaseIsolationLevel` of
[`transactionIsolationLevel.ts`](../queryRunners/transactionIsolationLevel.ts) (`snapshot` is `repeatable read` on PostgreSQL,
MariaDB and MySQL, `serializable` on Oracle), which throws `TRANSACTION_LEVEL_NOT_SUPPORTED` for a level the table of
that database doesn't have. The overloads of each connection and that table say the same; SQLite has no
`isolationLevel`, and its row of the table is empty: its transactions are always serializable, so there is no level to
choose, nor an access mode to send ([docs/databases/sqlite](../../docs/databases/sqlite/index.md)).

## The conversion of the values

The connection is the **last step of the chain** of a conversion: the type adapter of the value, then the statics of
its data type class, then the type adapter of the type requested, then the connection (`NextTypeAdapter`, in
[`src/sqlBuilders/TypeAdapterContextImpl.ts`](../sqlBuilders/TypeAdapterContextImpl.ts); see
[the type system](../typeSystem/README.md) and §1 of the [contract](../queryRunners/CONTRACT.md#1-the-pipeline)). Its
four methods are protected and have the names and parameters of a type adapter's, without `next`:

- `transformValueToDB(value, context)`: the value the user gave, checked and converted to the form the query runner
  receives (contract §2.1);
- `transformValueFromDB(value, context)`: the value the query runner delivered, accepted or rejected, converted to the
  value the data type promises (contract §3.3);
- `transformPlaceholder(placeholder, context)` and `transformProjection(sql, context)`: the SQL of a parameter and of a
  value as it leaves the database; the base writes them as they come.

The context says the type requested (`context.requestedType`, a data type class), its SQL data type and, when reading,
where the value comes from (`context.output`: a column of the result, a value inside an aggregated array, ...).

### The base

`transformValueToDB` and `transformValueFromDB` of `AbstractConnection` follow the same shape:

1. `null` and `undefined` give `null`; `''` gives `null` unless `allowEmptyString`.
2. One `if` per family, asked with the questions of [`familyQuestions.ts`](../typeSystem/familyQuestions.ts)
   (`isEnumClass`, `isBooleanClass`, `isIntClass`, ..., `isDurationClass`, `isAggregatedArrayClass`), never by
   the name of the type. A data type of the user is converted as its family.
3. A value the family doesn't accept throws `INVALID_VALUE_TO_SEND_TO_DATABASE` or
   `INVALID_VALUE_RECEIVED_FROM_DATABASE`; one read that lost digits, `PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE`.
4. A value of a class whose family converts nothing is returned as it is.

The two methods are the dispatchers: the checks of step 1 and the `if` of each family, which calls the function of that
family in [`valuesFromDB.ts`](./valuesFromDB.ts) or [`valuesToDB.ts`](./valuesToDB.ts) with what it reads of the
connection as arguments (`databaseTimeZone`, `isDatabaseOutsideUtc()` of the impl, the SQL builder, ...): no object
nor closure per value. What calls a hook a dialect overrides at a point of its own stays in the method: the text of a
uuid (`normalizeUuidText` of the impl) and the duration sent (`isDurationKeptAsInterval` of the impl,
`getDurationFractionDigits`, which may throw `INVALID_CONFIGURATION` only when it is used). The methods stay protected
and overridable, as before.

What each family accepts, and what reaches the query runner, is the contract (§2.1, §3.3, §3.4 for the temporal texts,
§7 for the zones); this folder implements it.

A localDate read is a `Date` at **10:00 UTC** of its day (`setTheHourOfALocalDate` of
[`calendar.ts`](../values/calendar.ts)): at 00:00 UTC, the day would be the previous one for a reader west of UTC, and
10:00 UTC is the same day in every offset from UTC-10 to UTC+13. A localTime read is put on 1970-01-01 UTC (with a
database outside UTC it keeps the instant the database gave, on `dateToConvertTimesBetweenZones`); a localDateTime
read keeps the `Date` as it comes.

Hooks of the base that a dialect overrides, instead of the whole method: methods of the impl, overridden by the
subclass of the impl of the database, except `getDurationFractionDigits`, a protected method of the connection that the
user overrides:

| Hook | Base | Overridden by |
|---|---|---|
| `normalizeUuidText` | the text as it is | MariaDB, MySQL, Oracle, SQLite: lower case with `uuidStrategy: 'string'`; SQL Server: lower case unless `useUpperCaseUuid` |
| `exactDecimalTextLacksTheDecimalsOfTheDatabase(output)` | `false`: the text keeps the decimals of the database | Oracle: inside an aggregated array; SQLite: always. The decimals of the SQL data type complete the text |
| `hasNativeDurations()` / `isDurationKeptAsInterval(sqlDataType)` | no interval: a duration is its ISO 8601 text | PostgreSQL and Oracle: an interval, unless the SQL data type of the column is a text |
| `getDurationFractionDigits()` | 9 | the user |
| `isDatabaseOutsideUtc()` | asks the SQL builder (`_isDatabaseOutsideUtc`) | — |

### What each dialect overrides

- **PostgreSQL** `transformValueToDB`: with a `databaseTimeZone` other than UTC, it marks a localDateTime, a localTime or
  an instant with `postgreSqlZonedParam` (`context.setMetadata`), which the module of the parameters of PostgreSQL
  ([`queryRunners/postgreSql/postgreSqlParamTypes.ts`](../queryRunners/postgreSql/postgreSqlParamTypes.ts)) reads to send it as a `timestamptz`. `transformProjection`: a money
  as `numeric`, a zoned date and time compared as `'equality'`, and outside UTC a localDateTime or a localTime with its
  zone.
- **Oracle** `transformValueToDB`: a boolean as `1`/`0` unless `booleanStorage: 'boolean'`; a duration that doesn't fit
  the interval of its column is rejected; a localTime on `dateOfStoredTimes` when the database is in UTC; outside UTC,
  the same marking as PostgreSQL with `oracleZonedParam` ([`queryRunners/oracle/oracleParamTypes.ts`](../queryRunners/oracle/oracleParamTypes.ts)).
  `transformProjection`: the Temporal values in a column of the result as their text with every digit (oracledb gives
  a `Date`, which keeps only the milliseconds), and a zoned date and time also inside an aggregated array, with the
  functions of the library when they are installed; outside UTC, a localDateTime or a localTime with its zone.
- **SQL Server** `transformProjection`: a decimal or a money in a column of the result as its text
  (`convert(nvarchar(41), ...)`), compared as `'columnEquality'`, because the driver gives a JavaScript number.
- **SQLite** `transformValueToDB` and `transformValueFromDB`: the dates and times, below; a bigint whose SQL data type is
  wider than 64 bits as its text.

### SQLite and its formats of dates

SQLite has no type for a date: the connection stores each one in the format `getDateTimeFormat(type)` gives for
`'date'`, `'time'` or `'dateTime'` (a `SqliteDateTimeFormat`: a text in the zone of the application or in UTC, or a
number, a Julian day or a Unix time), `'localdate milliseconds as text'` by default. The format is a protected method,
so a subclass can give one per type, and the SQL builder reads it through `ConnectionConfiguration` too.

A value read is accepted in **any** format, not only the one configured: `dateOfReceived` of the impl of SQLite reads a `Date`, a
text, or a number (also the text of a number); a number is a Julian day or a Unix time by the format, and where the
format is a text by `treatUnexpectedIntegerDateTimeAsJulian` and `unexpectedUnixDateTimeAreMilliseconds`
(`millisecondsOfNumber`); a text without zone is in UTC or in the zone of the process by the format, and where
the format is a number by `treatUnexpectedStringDateTimeAsUTC`. A text with an offset is that instant.
`sqliteFormatFlagsOf` decodes a format into bits, and rejects a format that isn't one of SQLite (`INVALID_CONFIGURATION`).

Two traps of the reading of a text:

- **A date without time is its 00:00 in the zone of the process** when neither the text nor the format says UTC, not
  in UTC as `new Date('2024-01-15')` reads it. The pattern of the module (`sqliteDateTextPattern`) reads the digits
  as written, with or without the zeros of the month and the day; a text it doesn't take is read by `Date`, which
  reads a date with a time in the zone of the process, so the connection adds `' 00:00'` to a short one. The day read is then kept as a localDate
  (`setTheHourOfALocalDate`).
- **A text in blank is not a date.** `numberReceived` doesn't take it for a number (it would be the Unix time 0, the
  first instant of 1970), and no pattern or `Date` reads it: it throws `INVALID_VALUE_RECEIVED_FROM_DATABASE`, as on
  the other databases. `''` is no value, unless `allowEmptyString`, which makes it a text in blank too.

The Temporal values without zone and the instants go through the same formats (`sqlitePlainTemporalValue` when sent;
a number read as the format says; a text with all its digits, by the base for a value without zone, and for an instant
in the zone the format of `'dateTime'` says).

## The options

The options of a connection are **protected fields and methods** the user overrides in their class
(`protected override insensitiveCollation = 'acs'`). The SQL builder reads them through `connectionConfiguration`,
and a query runner through `connectionConfiguration` of the context of the query, both typed as
`ConnectionConfiguration` of [`QueryRunner.ts`](../queryRunners/QueryRunner.ts); an option a database doesn't have is
`undefined` there. Their meaning for the user is in [`docs/configuration/`](../../docs/configuration/) and in the JSDoc
of each field. What each one touches in the code:

| Option | Where | What reads it |
|---|---|---|
| `allowEmptyString` | every connection | the conversions (`''` is no value) and the SQL builder (`_isValue`, which the `*IfValue` methods ask) |
| `insensitiveCollation` | every connection | the insensitive operations of the SQL builder |
| `compatibilityVersion` | every connection, with the breakpoints of its database in its JSDoc | the SQL builder, and the native names of the types (see the [SQL builders](../sqlBuilders/README.md#compatibilityversion-one-dialect-several-versions)) |
| `databaseTimeZone`, `dateToConvertTimesBetweenZones` | every connection | `isDatabaseOutsideUtc()` of the impl, the conversions of PostgreSQL and Oracle, the SQL builder, and the query runners of PostgreSQL and Oracle, which check that the session is in that zone; the SQL builder checks both for each query executed, and on MariaDB, MySQL, SQL Server and SQLite rejects a zone other than UTC before the query is sent (`_checkConnectionConfiguration`) |
| `dayOfStoredYearMonths`, `yearOfStoredMonthDays` | every connection | the conversions of a plainYearMonth and a plainMonthDay, and the SQL builder, which checks them for each query executed |
| `getDurationFractionDigits()` | every connection | the text of a duration sent |
| `uuidStrategy` | MariaDB, MySQL, Oracle, SQLite | `normalizeUuidText` of the impl, the SQL builder, the native name of a uuid |
| `useUpperCaseUuid` | SQL Server | `normalizeUuidText` of the impl, the SQL builder |
| `libraryFunctions` | every database but NoopDB | the SQL builder, and Oracle's `transformProjection`: whether they call the functions of the library (`tsq_...`) |
| `usePlatformDependentRound` | every database but NoopDB | the SQL builder |
| `ignoreNullInMinAndMaxValue` | PostgreSQL, SQL Server | the SQL builder |
| `useLikeInsteadOfIlike` | PostgreSQL | the SQL builder |
| `useSimultaneousAssignment` | MariaDB | the SQL builder |
| `booleanStorage` | Oracle | the conversions, the SQL builder, and `OracleDBQueryRunner` (a boolean bound as a `BOOLEAN`) |
| `dateOfStoredTimes` | Oracle | the conversions, the SQL builder, and the module of the parameters of Oracle ([`queryRunners/oracle/oracleParamTypes.ts`](../queryRunners/oracle/oracleParamTypes.ts)) |
| `ignoreNullInConcat`, `replaceInsensitiveCollation` | Oracle | the SQL builder |
| `replaceCollation` | Oracle, SQL Server | the SQL builder |
| `excludeTrailingBlanksInLength` | SQL Server | the SQL builder |
| `decimalStrategy`, `sqliteRunsInApplicationTimeZone` | SQLite | the SQL builder |
| `getDateTimeFormat()` | SQLite | the conversions of SQLite and the SQL builder |
| `treatUnexpectedIntegerDateTimeAsJulian`, `treatUnexpectedStringDateTimeAsUTC`, `unexpectedUnixDateTimeAreMilliseconds` | SQLite | only the conversions of SQLite, when they read a value |

Other protected members the user overrides: the four conversions, `isReservedKeyword`, `forceAsIdentifier` and
`escape` (the quoting of identifiers, which the SQL builder asks through `escape`), and `buildNativeSqlDataTypeOf`
(the native name of a SQL data type, built once per SQL data type and class of connection and kept on the SQL data
type; see
`sqlDataTypeFrom` and `nativeSqlDataTypeOf` in the [contract](../queryRunners/CONTRACT.md#26-the-sql-data-type-of-a-parameter)).

## Loading the module

**A module does nothing when it is loaded** (see the rule in [`CLAUDE.md`](../../CLAUDE.md#other-library-rules)), with
one exception, [`registerDataTypes.ts`](../typeSystem/registerDataTypes.ts), which fills the registry of the data types.
`AbstractConnection` imports it with a bare `import`, as `Table`, `View` and `Values` do: those are the modules a user
always starts from, so the registry is full before a data type is looked up by its name. The connections create nothing
at the top level beyond constants of their own (patterns, tables of names).

## Invariants and traps

- **The options are read when used, never copied.** `connectionConfiguration` and the `configuration` of the impl are the connection itself, and the
  fields of a subclass are set after the constructor of `AbstractConnection` runs: a value copied in a constructor
  would be the default, not the user's.
- **A member a database doesn't offer is absent**, not narrowed: declare it on each connection that has it, its body in
  `connectionMembers.ts`.
- **The questions of a family go from the most specific.** `isExactDecimalClass` answers yes for a scaled bigint and
  for a dnum too: the scaled bigint is asked before the exact decimal, and the dnum before the plain decimal when
  sending.
- **A value is converted once.** The connection gives the query runner the form its SQL needs (Oracle's `1`/`0`,
  SQLite's text or number of a date); the runner gives the driver what only the driver needs. The marks of a parameter
  (`postgreSqlZonedParam`, `oracleZonedParam`) are metadata of the context, not a change of the value.
- **`transaction` never throws synchronously**, and its chain ends with `then(onFulfilled, onRejected)`, not with
  `.finally`, which swallows a rejection with the synchronous promises (`SynchronousPromise`) of the `-sync` cells.
  `SynchronousPromise` also gives `onRejected` of a `then(onFulfilled, onRejected)` what `onFulfilled` throws: an
  `onFulfilled` that may fail returns a rejected promise (`createRejectedPromise`) instead of throwing (as here and in
  `InterceptorQueryRunner`), or, without a provider at hand, the two go in separate `then`s (as in
  `transactionDeferredFunctions.ts`).
- **The state of a transaction is the query runner's**: the connection keeps only the deferred lists. A commit the
  database rejects leaves them in place, the one of before next commit as `false` (its functions already ran).
- **A localDate read is at 10:00 UTC**, in every database; a date of SQLite is read in the zone the format says, never
  through `new Date(text)` of a date without time.

## How it is tested

- **The matrix** (`test/db/<db>/<version>/<connector>/`):
  - `marshalling.transform-validation.test.ts` (`to-db-validation/*`, `from-db-validation/*`): what each data type
    accepts and rejects in both directions; the decimals and the scaled bigints in `select.string-decimal`,
    `select.dnum-decimal`, `select.scaled-bigint`, `select.own-decimal`;
  - `transaction.*.test.ts` (`low-level`, `isolation-level`, `deferred-errors`, `deferring-guards`,
    `failed-statement-caught`, `nested-commit-function-failing`) and `errors.transaction-*.test.ts`;
  - `config.*.test.ts`, the options, one file per option or group (`config.uuid-strategy` on MariaDB, MySQL, Oracle
    and SQLite; `config.datetime-formats`, `config.datetime-roundtrip`, `config.decimal-strategy`,
    `config.application-time-zone` only on SQLite); `databaseTimeZone` is tested in
    `test/runners/general/DatabaseTimeZone.test.ts` and in `DatabaseOutsideUtc` of the environment tests of PostgreSQL
    and Oracle;
  - `sequence.next-current-value.test.ts`; the `docs.configuration.*` and `docs.transaction` cells;
  - `types.negative/dialect-surface.test.ts`: the members a database doesn't offer don't compile.
- **[`test/runners/general/`](../../test/runners/general/)**: `SqliteBlankDateText` (a text in blank is not a date),
  `SqliteDatesOfEveryYear` (the years 1 to 999), `DatabaseTimeZone`, `OracleStoredTimes`, `SqlDataType`,
  `DataTypeConversions` (the chain of a conversion), `DataTypeRegistry`, `ModuleLoadOrder`, `PackageExports`.
- **[`test/environments/sqlite/`](../../test/environments/sqlite/)** (see
  [`test/ENVIRONMENT_TESTS.md`](../../test/ENVIRONMENT_TESTS.md)): `LocalDateInAnyZone` (a localDate keeps its day with
  the process in other zones, with every format, native and WASM) and `ApplicationTimeZone`
  (`sqliteRunsInApplicationTimeZone`), each zone in a process of its own, because the suite pins UTC.
- `test/runners/<db>/SqlDataTypeCatalog.test.ts`: the native names of the types against the catalogue of each engine.

## Extending

**An option.** A protected field with its JSDoc on the connections of the databases that have it, its entry in
`ConnectionConfiguration` of [`QueryRunner.ts`](../queryRunners/QueryRunner.ts), read where it is used
(`connectionConfiguration` in the SQL builder, `connectionConfiguration` of the context in a query runner), a
`config.<option>.test.ts` in every cell and its page in `docs/configuration/`.

**A member only some databases offer.** Its body in [`connectionMembers.ts`](./connectionMembers.ts) (or in the SQL
builder, when it is SQL), its declaration with signatures and JSDoc on each connection that offers it, and the negative
test in the `dialect-surface.test.ts` of the others. A member every database offers is a method of `AbstractConnection`.

**A data type or a family.** Its question in [`familyQuestions.ts`](../typeSystem/familyQuestions.ts), its arm in
`transformValueToDB` and `transformValueFromDB` (after the more specific families it contains, before the families
that contain it) with its function in `valuesToDB.ts` and `valuesFromDB.ts`, the overrides of the dialects that store it otherwise, and its rows in §2.1 and §3.3 of the
[contract](../queryRunners/CONTRACT.md). See [adding a data type](../typeSystem/README.md#adding-a-data-type).

**An isolation level.** Its words in the table of [`transactionIsolationLevel.ts`](../queryRunners/transactionIsolationLevel.ts)
and in the overloads of `isolationLevel` of the connections that offer it, with `transaction.isolation-level.test.ts`.

**A database.** A connection that extends `AbstractConnection` (declaring `sequence` when the database has sequences), whose
constructor passes its SQL builder and the subclass of `ConnectionImpl` of its database (with the hooks it overrides) and calls `useDatabase`, in a folder of its database (`connections/<db>/`, with what
only its connection uses: [`src/CONVENTIONS.md` §7](../CONVENTIONS.md#7-where-each-thing-lives)); its name in `NDBType` and `DatabaseType`; its row in the
table of isolation levels; its options; `sqlDataTypeFrom` and `buildNativeSqlDataTypeOf`; the members it offers; its
path in [`src/exports/v2/`](../exports/v2/). The SQL builder and the cells: see
[the SQL builders](../sqlBuilders/README.md#extending-it) and [`test/NEW_DATABASE.md`](../../test/NEW_DATABASE.md).

## Casts that stay

The casts left in this folder are where the types and the run time differ on purpose:

- `AbstractConnection` hands itself as the `DefaultTypeAdapter` and the `ConnectionConfiguration` of its SQL builder and of its impl: those members are protected in the connection, so TypeScript doesn't take it for those interfaces.
- The public factories (`insertInto`, `selectFrom`, the `with`s, ...) return their query builder `as any`: it spares the compiler the comparison of the builder with the huge interfaces of `src/expressions/`; measure `validate:tests` before removing one.
- `(tableOrView as any).as(as)` in `createTableOrViewCustomization`: the runtime type `TableOrViewLike` has no `as`, which only the public types of a table, a view or a values have.
