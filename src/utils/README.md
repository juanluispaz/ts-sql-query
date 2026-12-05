# The utils folder

This folder has what several layers of the library share and that has no layer of its own. Three things live here:

- **Types of the model**, read by almost every folder: the names of the sources for TypeScript
  ([`sourceName.ts`](./sourceName.ts)), the keys of the marks of the types ([`symbols.ts`](./symbols.ts)), the
  interfaces of a table, a view and their columns ([`ITableOrView.ts`](./ITableOrView.ts), [`Column.ts`](./Column.ts)).
  They aren't utilities: they are the vocabulary of the types the user sees, defined here.
- **Helpers of the layers**: the questions asked of a value of a query ([`queryDataDiscovery.ts`](./queryDataDiscovery.ts)),
  the paths of the columns in a group ([`columnPaths.ts`](./columnPaths.ts)), the transactions, the calendar, the text
  of a date, the names of the SQL data types, the reserved words.
- **What is of one database**, in a folder of that database: the parameter types each query runner uses, the reserved
  words of its SQL, the zone of its session, and the functions the library registers on SQLite. The binding of the
  `addParam` of every query runner ([`queryRunnerParams.ts`](./queryRunnerParams.ts)) and the Temporal helpers
  ([`temporal/`](./temporal/)) sit next to them.

Read the [README of `src/`](../README.md) for the place of each layer. Nothing here is a public path: the files of
[`src/exports/`](../exports/) don't re-export any of them, and the tests import the few they need from
[`src/undistributed/testing/index.ts`](../undistributed/testing/index.ts).

## What goes where

The rule is in [CLAUDE.md](../../CLAUDE.md) ("The query runner and the connection"): what is specific to one database
goes in its folder, never in `src/utils/` itself.

| Folder | Database | Names of the files |
|---|---|---|
| [`postgreSql/`](./postgreSql/) | PostgreSQL | `postgreSql…` (`pg…` for what is of the driver pg) |
| [`mySqlMariaDB/`](./mySqlMariaDB/) | MariaDB and MySQL | `mySqlMariaDB…` for what serves both; `mySql…` or `mariaDB…` for what serves only one |
| [`sqlServer/`](./sqlServer/) | SQL Server | `sqlServer…` |
| [`oracle/`](./oracle/) | Oracle | `oracle…` |
| [`sqlite/`](./sqlite/) | SQLite | `sqlite…` |
| [`temporal/`](./temporal/) | every database | the Temporal values and their options |

The names a module exports carry the database too, at the start or inside (`postgreSqlPlaceholder`,
`isPostgreSqlReservedWord`, `checkOracleParam`, `isTransactionOpenAfterMySqlMariaDBError`); what is of one driver
inside a module of both MariaDB and MySQL carries the driver (`bunSqlMySqlDriverParams`). Two exceptions:
`postgresTransactionOutcome.ts` (`PostgresTransactionOutcome`), and the implementations in JavaScript of the SQLite
functions, named for what they compute (`decimalAdd`, `uuidStr`, `durationTotal`).

What the root keeps that names a database: [`queryRunnerParams.ts`](./queryRunnerParams.ts) is the table of every
query runner, so it names all of them, and it has `oracleOutParam`, the out bind of Oracle;
[`operationsThatNeedParenthesis.ts`](./operationsThatNeedParenthesis.ts) is the base list, which is the one of
PostgreSQL (PostgreSQL has no list of its own); the pattern of a date text in [`calendar.ts`](./calendar.ts) accepts
PostgreSQL's era `BC`; [`givenSqlConnection.ts`](./givenSqlConnection.ts) is of postgres.js and Bun SQL, which serve
several databases; [`transactionOutcome.ts`](./transactionOutcome.ts) is the base of
[`postgresTransactionOutcome.ts`](./postgreSql/postgresTransactionOutcome.ts).

## The files

### The types of the model

| File | What it has | Who reads it |
|---|---|---|
| [`sourceName.ts`](./sourceName.ts) | The `N*` names: the string types that say for TypeScript where a value comes from (`NSource`, `NDB`, `NTable`, `NAlias`, `NAsLeftJoin`, `NAggregate`, …) and the types that read them back (`NGetDBFrom`, `NGetDBTypeFrom`, `NGetNameFrom`) | the type system, the connections, the complex projections, the expressions, `Connection`/`Table`/`View`/`Values` |
| [`symbols.ts`](./symbols.ts) | The `unique symbol` keys of the marks of the types (`source`, `type`, `connection`, `valueType`, `optionalType`, …) and the few keys with a value at run time | almost every folder |
| [`ITableOrView.ts`](./ITableOrView.ts) | `HasSource`, `ITableOrView` and its kinds by `[type]` (`ITable`, `IView`, `IValues`, `IWithView`, `ITableOrViewAlias`, `OldValues`, `ValuesForInsert`, `ForUseInLeftJoin`, `ResolvedShape`, `IRawFragment`), `OfDB`/`OfSameDB`/`SameDB`, and `IQueryDataDiscovery` | every layer |
| [`Column.ts`](./Column.ts) | The marks of a column (`DBColumn`, `WritableDBColumn`, the primary key and default value marks, `Column`, `PrimaryKeyColumn`, …) and `__getColumnOfObject`, a column of a table by its name or its path `Table`/`Values`, the nodes, the query builders, the SQL builders, the expressions, the complex projections, `src/internal/`, `valueSourceFactory.ts` |
| [`IConnection.ts`](./IConnection.ts) | `IConnection<DB>`, what a table, a view or values reads of a connection: its `[connection]` | `Table`, `View`, `Values`, the connections |
| [`RawFragment.ts`](./RawFragment.ts) | `RawFragment<SOURCE>`, the fragment the `rawFragment` of a select gives | the connections, the expressions, the query and SQL builders, `src/internal/` |
| [`tableOrViewUtils.ts`](./tableOrViewUtils.ts) | The types that derive a table or a view: aliased (`AliasedTableOrView`), for a left join (`AsForUseInLeftJoin`), the old values (`AsOldValues`), customized (`CustomizedTableOrView`), a `with` (`WithView`), from a reference (`FromRefBySource`), and the required and optional columns of a set, with or without a shape | `Table`/`View`/`Values`, the connections, the expressions, `src/internal/` (the `with`), `src/extras/` |
| [`compileErrors.ts`](./compileErrors.ts) | `CompileError<MESSAGE>`: the type of a member that is a compile error with a message; `NotOnThisDatabase`, `NeedsWhere`, `NeedsRequiredColumns` | `Table`, the expressions |
| [`resultUtils.ts`](./resultUtils.ts) | `MandatoryPropertiesOf`, `OptionalPropertiesOf` | the complex projections, the expressions |
| [`objectUtils.ts`](./objectUtils.ts) | `Expand`, `UsableKeyOf`, `RequiredKeys`, and the values that a walk over a model by dotted path doesn't enter (`TerminalValue` and its parts) | the complex projections, the expressions, `src/dynamic/`, `src/extras/` |

### The helpers of the layers

| File | What it has | Who reads it |
|---|---|---|
| [`queryDataDiscovery.ts`](./queryDataDiscovery.ts) | The questions asked of any value of a query (`__addWiths`, `__registerTableOrView`, `__registerRequiredColumn`, `__getOldValues`, `__getValuesForInsert`, `__isAllowed`, `__hasAggregation`), with the answer of a value that doesn't implement them; the marked SQL builders that narrow two of them | the nodes, the query builders, the SQL builders, `src/internal/` |
| [`columnPaths.ts`](./columnPaths.ts) | The columns of a table in groups as flat paths (`'coords.lat'`): `__columnPathsOf`, `__tableWithColumnPaths`, `__flattenSets`, `__expandColumnNames`, `__flattenShape` | the insert and the update, the SQL builders, `Values`, `src/extras/` |
| [`leftJoinUtils.ts`](./leftJoinUtils.ts) | `__setColumnsForLeftJoin`: the required columns of a copy made for a left join become `'originallyRequired'` | `src/internal/` (the `with`, the members of a table) |
| [`inCreation.ts`](./inCreation.ts) | `InCreation<T>` and `__inCreation`: the writable view of an object whose fields are `readonly`, for its creation | the nodes (which re-export it), `src/internal/`, the connections, the select |

### Transactions

| File | What it has | Who reads it |
|---|---|---|
| [`transactionDeferredFunctions.ts`](./transactionDeferredFunctions.ts) | How the functions deferred to the commit or the rollback run (`callDeferredFunctions`, `callDeferredFunctionsStoppingOnError`), and `isPromise` | [`AbstractConnection`](../connections/AbstractConnection.ts) |
| [`transactionIsolationLevel.ts`](./transactionIsolationLevel.ts) | `databaseIsolationLevel`: the words of each database for an isolation level, or `TRANSACTION_LEVEL_NOT_SUPPORTED` | [`AbstractQueryRunner`](../queryRunners/AbstractQueryRunner.ts) |
| [`transactionOutcome.ts`](./transactionOutcome.ts) | `TransactionOutcome`: follows a transaction the database rolled back by itself | [`ManagedTransactionQueryRunner`](../queryRunners/ManagedTransactionQueryRunner.ts), and the PostgreSQL subclass |

How the deferred functions run and what the isolation levels are is in the
[README of the connections](../connections/README.md#transactions); only `isPromise` is told here (below).

### Parameters, values and their text

| File | What it has | Who reads it |
|---|---|---|
| [`queryRunnerParams.ts`](./queryRunnerParams.ts) | `ParamBinding`, the `addParam` of each query runner (`queryRunnerParamBindings`), the databases of each one (`queryRunnerDatabases`), the binding of a database without a driver (`databaseParamBinding`), and `oracleOutParam` | the query runners, `MockQueryRunner` |
| [`sqlDataTypeNames.ts`](./sqlDataTypeNames.ts) | Reading the name of a type of a database (`nativeTypeParts`, `argumentNumber`, `unquotedArgument`, `withNativeName`), and the caches kept in a SQL data type for each class of connection | the connections, the PostgreSQL parameter types, the MySQL/MariaDB SQL data types |
| [`exactDecimalValues.ts`](./exactDecimalValues.ts) | The forms of an exact decimal (its text, a dnum, a scaled bigint) and the conversions between them | `AbstractConnection`, `OracleDBQueryRunner` |
| [`exactDecimalParams.ts`](./exactDecimalParams.ts) | The precision and scale of the text of a decimal sent (`exactDecimalDigitsOf`), and its rejection (`rejectExactDecimalParam`) | the parameter types of MySQL/MariaDB, SQL Server and Oracle |
| [`calendar.ts`](./calendar.ts) | The ISO calendar: `pad`, `yearText`, `isLeapYear`, `daysInMonth`, the patterns of a text of a date and time (`dateTimeTextPattern`, `dateTimeTextWithEraPattern`), and `setTheHourOfALocalDate` | the connections, and modules of this folder (the text of a date, Temporal, the Oracle parameter types, the SQLite functions) |
| [`utcDateTimeText.ts`](./utcDateTimeText.ts) | The text of a `Date` from its UTC getters (`utcDateText`, `utcTimeText`), its reading back (`parseUtcDateTimeText`), and `isDateTimeTextOutOfCalendar` | the connections, the parameter types |
| [`processTimeZone.ts`](./processTimeZone.ts) | Whether the process runs in UTC (`isProcessInUtc`), whether a zone is UTC (`isUtcTimeZoneName`, `isUtcSessionTimeZone`), and the check that the session of a connection is in the zone of the database (`rejectSessionNotInDatabaseZone`) | the query runners, `AbstractSqlBuilder` |
| [`givenSqlConnection.ts`](./givenSqlConnection.ts) | What the `sql` of a postgres.js or Bun SQL query runner is: the pool, a reserved connection or a transaction | [`AbstractReservingSqlQueryRunner`](../queryRunners/AbstractReservingSqlQueryRunner.ts) |

### Writing SQL

| File | What it has | Who reads it |
|---|---|---|
| [`operationsThatNeedParenthesis.ts`](./operationsThatNeedParenthesis.ts) | The operations whose SQL is wrapped in parenthesis when it is an operand of another one: the base list | `AbstractSqlBuilder`, the lists of each database |
| [`reservedWords.ts`](./reservedWords.ts) | `reservedWordsOf` and `isReservedWord`: a set of reserved words indexed by length and first character, searched in any case without creating a string | the lists of each database |

### Each database

| File | What it has |
|---|---|
| [`postgreSql/postgreSqlParamTypes.ts`](./postgreSql/postgreSqlParamTypes.ts) | The type of a parameter (its cast and its OID), the placeholder, and the params given to the driver |
| [`postgreSql/postgreSqlParamMetadata.ts`](./postgreSql/postgreSqlParamMetadata.ts) | `postgreSqlZonedParam`, the mark a connection outside UTC puts on a parameter, kept in its context in the query (`setMetadata`) for the query runner |
| [`postgreSql/postgreSqlDateTimeText.ts`](./postgreSql/postgreSqlDateTimeText.ts) | The text of an instant as PostgreSQL reads it, and the reading of a date text that keeps what it can't read |
| [`postgreSql/postgreSqlSessionTimeZone.ts`](./postgreSql/postgreSqlSessionTimeZone.ts) | The zone a `TimeZone` in the `options` of a connection gives the session |
| [`postgreSql/pgConfiguration.ts`](./postgreSql/pgConfiguration.ts) | Of the driver pg: the check that it reads text, not binary, and the zone of its session |
| [`postgreSql/postgresTransactionOutcome.ts`](./postgreSql/postgresTransactionOutcome.ts) | `PostgresTransactionOutcome`: a transaction PostgreSQL left failed |
| [`postgreSql/postgreSqlReservedWords.ts`](./postgreSql/postgreSqlReservedWords.ts) | The reserved words |
| [`mySqlMariaDB/mySqlMariaDBParamTypes.ts`](./mySqlMariaDB/mySqlMariaDBParamTypes.ts) | The placeholder (a decimal cast where it isn't the value of a column), the params given to the drivers, and those of Bun SQL |
| [`mySqlMariaDB/mySqlMariaDBSqlDataTypes.ts`](./mySqlMariaDB/mySqlMariaDBSqlDataTypes.ts) | The SQL data type of a name of a type, and the name of a SQL data type, for both databases |
| [`mySqlMariaDB/mySqlMariaDBTransactionRollback.ts`](./mySqlMariaDB/mySqlMariaDBTransactionRollback.ts) | Whether a failed statement left the transaction open |
| [`mySqlMariaDB/mySqlMariaDBOperationsThatNeedParenthesis.ts`](./mySqlMariaDB/mySqlMariaDBOperationsThatNeedParenthesis.ts) | The list of the operations wrapped in parenthesis |
| [`mySqlMariaDB/mySqlReservedWords.ts`](./mySqlMariaDB/mySqlReservedWords.ts), [`mySqlMariaDB/mariaDBReservedWords.ts`](./mySqlMariaDB/mariaDBReservedWords.ts) | The reserved words of each one |
| [`sqlServer/sqlServerParamTypes.ts`](./sqlServer/sqlServerParamTypes.ts) | The placeholder (a decimal cast where it isn't the value of a column), and the forms of a Temporal value sent to mssql |
| [`sqlServer/sqlServerOperationsThatNeedParenthesis.ts`](./sqlServer/sqlServerOperationsThatNeedParenthesis.ts), [`sqlServer/sqlServerReservedWords.ts`](./sqlServer/sqlServerReservedWords.ts) | The list of the operations wrapped in parenthesis; the reserved words |
| [`oracle/oracleParamTypes.ts`](./oracle/oracleParamTypes.ts) | The checks of a parameter, the placeholder (with the conversion of a Temporal value without zone, and the casts outside UTC), and the bind of a temporal value |
| [`oracle/oracleParamMetadata.ts`](./oracle/oracleParamMetadata.ts) | `oracleDateParam`, `oracleZonedParam`: the marks a connection puts on a parameter, kept in its context in the query (`setMetadata`) for the query runner |
| [`oracle/oracleSessionTimeZone.ts`](./oracle/oracleSessionTimeZone.ts) | The zone oracledb gives the session |
| [`oracle/oracleInstantSql.ts`](./oracle/oracleInstantSql.ts) | The date and time in UTC that the SQL of an instant written as `from_tz(<it>, '+00:00')` starts from, read back from that SQL |
| [`oracle/oracleSqlMacros.ts`](./oracle/oracleSqlMacros.ts) | Whether the SQL macros of the library are in the database |
| [`oracle/oracleOperationsThatNeedParenthesis.ts`](./oracle/oracleOperationsThatNeedParenthesis.ts), [`oracle/oracleReservedWords.ts`](./oracle/oracleReservedWords.ts) | The list of the operations wrapped in parenthesis; the reserved words |
| [`sqlite/sqliteParamTypes.ts`](./sqlite/sqliteParamTypes.ts) | The params given to the drivers that reject a boolean |
| [`sqlite/sqliteFunctions.ts`](./sqlite/sqliteFunctions.ts) | The functions the library registers on a SQLite driver, and how; its header explains each one |
| [`sqlite/sqliteDecimalFunctions.ts`](./sqlite/sqliteDecimalFunctions.ts), [`sqlite/sqliteTemporalFunctions.ts`](./sqlite/sqliteTemporalFunctions.ts), [`sqlite/sqliteUuidFunctions.ts`](./sqlite/sqliteUuidFunctions.ts) | Their implementations in JavaScript |
| [`sqlite/sqliteOperationsThatNeedParenthesis.ts`](./sqlite/sqliteOperationsThatNeedParenthesis.ts), [`sqlite/sqliteReservedWords.ts`](./sqlite/sqliteReservedWords.ts) | The list of the operations wrapped in parenthesis; the reserved words |

The SQL data types of PostgreSQL, SQL Server, Oracle and SQLite are read and written in their connections
(`sqlDataTypeFrom`, `buildNativeSqlDataTypeOf`); only MariaDB and MySQL, which share them, have a module here.

### Temporal

The values of Temporal: the text the library sends of them, what it accepts reading, and the options of their
methods, read as Temporal reads them, so a query computes what Temporal computes. The design of the temporal values
(what each one is, which zone completes it) is in [CONTRACT.md §7](../queryRunners/CONTRACT.md#7-dates-and-times).

| File | What it has | Who reads it |
|---|---|---|
| [`plainTemporalValues.ts`](./temporal/plainTemporalValues.ts) | The text of a value without zone (`plainTemporalText`), whether a value or a data type class is one, and the result columns a query runner reads as text | the connections, the query runners, the SQL builders |
| [`plainDateTimeText.ts`](./temporal/plainDateTimeText.ts) | Reading a value without zone, an instant and a zoned date and time from the text a database gives, keeping every digit up to the nanosecond; the text of a date, a time and a zoned date and time | the connections, the SQL builders |
| [`instantValues.ts`](./temporal/instantValues.ts) | Whether a value is an instant or a zoned date and time, and the wall clock in UTC of an instant | the parameter types, a query runner, the SQL builders |
| [`durationValues.ts`](./temporal/durationValues.ts) | A duration: its ISO 8601 text, the forms the drivers give, and its parts (`DurationParts`) | the connections, the SQL builders, the parameter types, `OracleDBQueryRunner` |
| [`durationTotal.ts`](./temporal/durationTotal.ts) | The options of `total` of a duration | the type system, the SQL builders |
| [`plainTemporalDifference.ts`](./temporal/plainTemporalDifference.ts) | The options of `until` and `since` of a value without zone | the type system, the SQL builders |
| [`plainTemporalRounding.ts`](./temporal/plainTemporalRounding.ts) | The options of `round` of a value without zone | the type system, the SQL builders |
| [`plainTemporalFields.ts`](./temporal/plainTemporalFields.ts) | The fields of `with` of a value without zone, also fields of the query | the type system, the SQL builders |
| [`instantOptions.ts`](./temporal/instantOptions.ts) | The options of `until`, `since` and `round` of an instant | the type system, the SQL builders |
| [`zonedOptions.ts`](./temporal/zonedOptions.ts) | How a wall clock computed from a zoned date and time goes back to an instant (`disambiguation`, `offset`) | the type system, the SQL builders |
| [`temporalReference.ts`](./temporal/temporalReference.ts) | The date a value that is only a part of one is stored in (`dayOfStoredYearMonthsOf`, `yearOfStoredMonthDaysOf`, `dateOfStoredTimesOf`), checked | the connections, the SQL builders, the Oracle parameter types |

## The types of the model

### The `N*` names

A value source, a table and a view carry their origin in `[source]`, a string type built with the templates of
[`sourceName.ts`](./sourceName.ts). Every name starts with the database (`postgreSql:`) and the name of the connection,
and ends in `/`, so a prefix match infers its parts: `NTable<DB, 'customer'>` is `` `${DB}table:customer/` ``, an
alias adds `alias:<name>/`, a left join turns `table:` into `leftJoin-table:` (`NAsLeftJoin`). The header of the file
lists every form. The type system reads them to check that two values come from the same connection
(`NWithSameDB`, `OfSameDB`), that a value is in a source of the query, that an aggregate isn't nested where the
database doesn't allow it (`NNotNestedAggregate`), and to tell the database for a message (`NGetDBTypeFrom`).
`NDB` and `NSource` are `string`: the database is not enforced where it would slow TypeScript down. How the type
system uses the source is in the [README of the type system](../typeSystem/README.md).

### The marks of the types

[`symbols.ts`](./symbols.ts) declares the keys. Most are only types: an interface declares `[source]: SOURCE` or
`[type]: 'column'`, and no object has that property at run time. The keys with a value at run time are
`isSelectQueryObject` (the select query has it, and [`inlineSelect.ts`](../nodes/inlineSelect.ts) recognizes a select
by it) and the statics of the classes of the data types (`computedType`, `unadaptedClass`, `valueOperandClass`,
`arithmeticOperandClass`, `ofStatics`, `typesOfName`), explained in the [README of the type system](../typeSystem/README.md).

### Tables, views and columns

[`ITableOrView.ts`](./ITableOrView.ts) has the interfaces that tell, for TypeScript, what a source is, by `[type]`:
`'table'`, `'view'`, `'values'`, `'with'`, `'tableOrViewAlias'`, and the special ones, `'oldValues'`,
`'valuesForInsert'`, `'forUseInLeftJoin'`, `'resolvedShape'`, `'rawFragment'`. What the query builders accept is
written with these (an `insertInto` takes an `ITable`, never an `IView`).

[`Column.ts`](./Column.ts) answers two separate questions with two marks: whether a value source is a column of a
source (`DBColumn`, `[type]: 'column'`), and whether the user gives it a value in an insert, an update or a row of
`Values` (`WritableDBColumn`, `[writable]: true`). A column of a view or of a `with` carries neither mark; a computed
column and a virtual column carry neither. Whether a source accepts an insert, an update or a delete is decided by the
type of the source (`ITable`), never by these marks: the columns of `Values` are writable, and `Values` can't be
updated. At run time the column has `__writable`, `__isComputed`, `__hasDefault` and `__isPrimaryKey`
([`nodes/column.ts`](../nodes/column.ts)); `__writable` must agree with the mark on every source, because
[`extras/utils.ts`](../extras/utils.ts) filters by it: the `__as…Column` that each method of `Table` and `Values` calls
gives the mark its type declares. `DBColumn` alone is rarely what a type asks for; at run time `__isColumn` answers it.

### The compile errors

A member that the query can't use in its state, or that its database doesn't have, is typed as `CompileError<MESSAGE>`:
an object with the message as its only key. The member stays in the autocompletion, and calling it gives an error that
reads the message. `CompileErrorInThisState` is `any` where the interface is instantiated with `any`, so the classes
that implement the fluent interfaces still implement the member. The fluent interfaces that use them are in
[`src/expressions/`](../expressions/), explained in the [README of the query builders](../queryBuilders/README.md).

## Walkthroughs

### A parameter, from `addParam` to the driver

1. The connection converts the value (`transformValueToDB`) and the SQL builder asks the query runner for its
   placeholder with `addParam(params, value, type)`; the library has already written the context of the parameter
   (its requested type, `forceTypeCast`) in `params`.
2. The `addParam` of each query runner of the library is a `ParamBinding` of
   [`queryRunnerParams.ts`](./queryRunnerParams.ts), taken from `queryRunnerParamBindings` by the name of the runner.
   A binding reads the context (or, for a parameter of SQL written by the user, makes one with the type given:
   `paramContextWithType`), pushes the value the connection handed, and returns the placeholder the module of its
   database writes (`postgreSqlPlaceholder`, `mySqlMariaDBPlaceholder`, `sqlServerPlaceholder`, `oraclePlaceholder`),
   with its cast where one is needed.
3. At execution, the query runner gives the driver a copy of the params made by the module of its database
   (`postgreSqlDriverParams`, `mySqlMariaDBDriverParams`, `sqliteDriverParams`, …): what only the driver needs (a
   boolean as `1`/`0`, a type of the driver) is made there, so the params that the logs, the interceptors and the
   mocks see keep the value of the connection.
4. `MockQueryRunner` (and `NoopQueryRunner`, which extends it) calls the same binding: the binding of the runner it
   imitates when it is given its name, otherwise the one of its database (`databaseParamBinding`). So a mock writes the
   SQL and the params the real runner would.

What each runner sends, per data type, is the contract of [CONTRACT.md §2](../queryRunners/CONTRACT.md#2-sending);
this folder is where it is implemented.

### The native name of a SQL data type, kept

`nativeSqlDataTypeOf(sqlDataType)` of [`AbstractConnection`](../connections/AbstractConnection.ts) gives the name of
the type of its database for a SQL data type. It is built once for each SQL data type and class of connection
(`buildNativeSqlDataTypeOf`) and kept on the SQL data type itself, as [CLAUDE.md](../../CLAUDE.md) asks of what the
library computes on each query; what the name is for is in
[CONTRACT.md §2.6](../queryRunners/CONTRACT.md#26-the-sql-data-type-of-a-parameter). How it is kept:

1. `connectionClassIdOf(connection)` gives the class of the connection a small number, the first time, kept in the
   class under a symbol.
2. `keptNativeSqlDataType` reads the array kept in the SQL data type under a symbol, not enumerable, at that index:
   the name, `null` for "the database can't hold it", `undefined` for "not built yet".
3. `keepNativeSqlDataType` writes it there; a frozen SQL data type keeps nothing and is built again each time.

`keptDerivedOfSqlDataType` and `keepDerivedOfSqlDataType` are the same cache for what a query runner derives from that
name under a key of its own (the PostgreSQL type of a parameter in
[`postgreSqlParamTypes.ts`](./postgreSql/postgreSqlParamTypes.ts)).

### The questions asked of a value of a query

A query builder or a SQL builder learns what a value of the query holds (the `with`s it needs, its tables, its
columns, whether it aggregates) by asking it: the methods of `IQueryDataDiscovery`, implemented by the nodes and
listed in the [README of the nodes](../nodes/README.md). [`queryDataDiscovery.ts`](./queryDataDiscovery.ts) asks them
of any value, which may be a constant, a plain object or anything the user put in a projection: a value without the
method gives the neutral answer (nothing added, allowed, no aggregation).

Two of them can be asked a narrower question by giving them a marked SQL builder instead of the SQL builder itself:
`__hasAggregation` with `__aggregationOfThisQueryOnly(sqlBuilder)` looks only at the aggregates of the query, not of a
subquery inside it, and `__registerRequiredColumn` with `__columnsOutsideAggregates(sqlBuilder)` registers only the
columns outside the aggregates, those a group by must have. A marked SQL builder is an object created with
`Object.create(sqlBuilder)`, made once for each SQL builder and kept on it under the symbol of its mark; a node
recognizes it with `__isAggregationOfThisQueryOnly` or `__isColumnsOutsideAggregates`. `groupByNonAggregatedColumns` of
the select uses both: a column that mixes an aggregate with columns outside it groups those columns.

### The columns in a group

A table can group columns in plain objects (`coords = { lat: …, lng: … }`). The query builders and the SQL builders
work with flat names, the path of the column (`'coords.lat'`), the same name a nested property of a select has.
[`columnPaths.ts`](./columnPaths.ts) translates: it lists the paths of a table (kept on the table under a symbol, once),
flattens the values of a set, expands the name of a group given to `ignoreIfSet` or `keepOnly` into its columns, and
flattens a shape. Its head comment says why the definition, never the value, decides what is a group. How the insert
and the update use it is in the [README of the query builders](../queryBuilders/README.md).

### `isPromise` and synchronous promises

[`transactionDeferredFunctions.ts`](./transactionDeferredFunctions.ts) runs a deferred function and, when it returns a
promise, chains the next ones after it; `AbstractConnection` does the same with the result of the functions before the
commit. Both decide with `isPromise`, which checks for a `then` function (a `PromiseLike`), never
`instanceof Promise`. A query runner may work with another promise: the one its `createResolvedPromise` makes (see
`PromiseProvider` in [`QueryRunner.ts`](../queryRunners/QueryRunner.ts)). The `-sync` cells of the test matrix use
`SynchronousPromise` of the package synchronous-promise, a constructor whose prototype is a plain object with its own
`then`, not a subclass of `Promise`: an `instanceof Promise` would take it for a plain value, so the next function
wouldn't wait for it and its rejection would be lost.

## Invariants and traps

- **Nothing runs on load.** These modules declare constants, symbols, tables and functions; the rule and its one
  exception are in [CLAUDE.md](../../CLAUDE.md) ("A module does nothing when it is loaded"). A table built at the top
  level (`reservedWordsOf(...)`, the bindings of `queryRunnerParamBindings`) creates only values of its own.
- **Caches live on the object, under a symbol.** The native names (`sqlDataTypeNames.ts`), the columns of a table and
  of a shape (`columnPaths.ts`), the marked SQL builders (`queryDataDiscovery.ts`): never a `WeakMap`, and an object that
  can't be extended keeps nothing and is computed again. `columnPaths.ts` reads its cache only as an own property, so a
  table made with `Object.create` of another one (`__tableWithColumnPaths`) doesn't read the one of its prototype.
- **A binding pushes the value the connection handed.** A change of what reaches the driver goes in the driver params
  of the database (made on a copy), not in the binding; the one exception, the integer beyond 64 bits of
  `Sqlite3WasmOO1QueryRunner`, is in CONTRACT.md §2.2.
- **The mock follows the bindings.** A change to a placeholder changes the SQL of every mock test of that database:
  the snapshots of the matrix change with it.
- **The `N*` names are matched by prefix.** A new form must keep the database and the connection first and end in
  `/`, or `NGetDBFrom`, `NGetNameFrom` and `NAsLeftJoin` stop matching it.
- **A mark of the types has no value at run time.** Reading `value[source]` gives `undefined`; the marks that have a
  value are the ones listed in [The marks of the types](#the-marks-of-the-types).
- **The isolation levels are a table per database** that must say the same as the overloads of `isolationLevel` of
  each connection ([README of the connections](../connections/README.md#isolation-levels)).
- **`InCreation` is the only writer of a `readonly` field.** Its use is limited to the creation of the object and to
  whoever finishes it (the marks of a column, the copy of a table with its alias, the name a recursive select gives
  its view).

## How it is tested

No test imports this folder directly. Most modules are checked through what uses them; the tests of a module by
itself import its functions from [`src/undistributed/testing/`](../undistributed/testing/index.ts):

- **The parameters**: the matrix cells (`test/db/`) assert the SQL and the params, written by the bindings through
  `MockQueryRunner` in a mocked run and by the real runner with `--docker`/`--wasm`. The parameter types of each
  database have their tests in [`test/runners/`](../../test/runners/), listed in CONTRACT.md §2.2;
  `test/runners/general/MockQueryRunner.test.ts` covers the mock.
- **Temporal**: `test/runners/general/` has a test per module (`DurationValues`, `DurationTotal`, `DurationSum`,
  `InstantValues`, `InstantOptions`, `PlainTemporalValues`, `PlainTemporalDifference`, `PlainYearMonthValues`,
  `ZonedDateTimeValues`, `OracleStoredTimes`).
- **The zone of the process and of the session**: `ProcessTimeZone.test.ts` and `DatabaseTimeZone.test.ts` in
  `test/runners/general/`, and the environment tests ([`test/ENVIRONMENT_TESTS.md`](../../test/ENVIRONMENT_TESTS.md)).
- **The functions of SQLite**: `test/runners/sqlite/` (`RegisterSqliteFunctions`, `SqliteDecimalFunctions`,
  `SqliteUuidFunctions`).
- **The SQL data types**: `test/runners/general/SqlDataType.test.ts` and `DataTypeSqlDataType.test.ts`, and
  `test/runners/sqlite/SqlDataTypeCatalog.test.ts`.
- **Transactions**: the `transaction.*` and `errors.transaction-*` files of each cell (deferred functions, isolation
  levels, a statement failed inside a transaction); the `-sync` cells run them with synchronous promises.
- **Column groups**: `columns.groups.test.ts` and the `insert.*` and `docs.shapes` files of each cell.
- **The types** (`N*` names, marks, compile errors): the `types.negative` cells and the `assertType` of every cell;
  `bun run validate` compiles them with the library.
- **Loading**: `test/runners/general/ModuleLoadOrder.test.ts` reads the run-time imports of every module of `src/`
  and checks that no class extends a class of a module that reaches its own module.

## Extending it

- **A helper for one database** goes in its folder, named after it (`mySql…`, `mariaDB…` or `mySqlMariaDB…` in
  `mySqlMariaDB/`). A helper that several databases use goes in the root, named for what it does.
- **A parameter type or a placeholder** changes in `<db>ParamTypes.ts`; the binding in `queryRunnerParams.ts` calls
  it. A new query runner of the library adds its name to `QueryRunnerName` of
  [`MockQueryRunner.ts`](../queryRunners/MockQueryRunner.ts) and an entry to both `queryRunnerParamBindings` and
  `queryRunnerDatabases` (their types require one for every name); then the checklist of
  [CONTRACT.md §6](../queryRunners/CONTRACT.md#6-adding-or-changing-a-query-runner--checklist).
- **A new database** gets its folder here: the module of its parameter types, its reserved words (built with
  `reservedWordsOf`), its list of operations wrapped in parenthesis (spread from the base one), and an entry in the
  table of `transactionIsolationLevel.ts` and in `databaseParamBinding`. The rest is in the
  [README of the SQL builders](../sqlBuilders/README.md#extending-it) and
  [`test/NEW_DATABASE.md`](../../test/NEW_DATABASE.md).
- **A new kind of source** gets its `N*` form in `sourceName.ts`, its `[type]` interface in `ITableOrView.ts`, and,
  when it has columns derived from a table, its type in `tableOrViewUtils.ts`.
- **A new mark** is a `unique symbol` in `symbols.ts`; it has no value at run time unless it is listed in
  [The marks of the types](#the-marks-of-the-types).
- **A new option of a Temporal method** is read in its module of `temporal/`, as Temporal reads it, and has its test
  in `test/runners/general/`.
- **What is computed once per SQL data type or per object** is kept as `sqlDataTypeNames.ts` and `columnPaths.ts`
  keep it: under a symbol, not enumerable, indexed by `connectionClassIdOf` when it depends on the connection.

## Casts that stay

The casts left in this folder are where the types and the run time differ on purpose:

- `__getColumnOfObject` walks a path of groups of columns by name (`Column.ts`); `sqlDataTypeNames.ts` keeps its cache under a symbol on the SQL data type; `durationValues.ts` gives Temporal's `Duration.from` an object read from JSON.
