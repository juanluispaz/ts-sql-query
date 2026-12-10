# The SQL builders

This folder writes the SQL text of every query and fills its params. A query builder (in
[`src/queryBuilders/`](../queryBuilders/README.md)) keeps what the user asked for, and is itself the data the SQL
builder reads: it implements the data interfaces of [`SqlBuilder.ts`](./SqlBuilder.ts) (`SelectData`, `InsertData`,
`UpdateData`, `DeleteData`). When the query is built, the SQL builder of the connection turns that data into one string
and pushes each value, in order, into the params the query runner receives. Each value source writes
itself by calling back into the SQL builder: the node of the value source decides which method
([`src/nodes/README.md`](../nodes/README.md)), and the SQL builder decides the text of that method for its database.

Read [`CLAUDE.md`](../../CLAUDE.md) first: its rules on the cleanest SQL, on capability hooks and context fields
instead of special cases, on never throwing to pre-empt an error of the database, and on the code that runs on each
query apply to every line here. The map of `src/` is [`../README.md`](../README.md). What the query runner does with
the params and the context of the query is in [`src/queryRunners/CONTRACT.md`](../queryRunners/CONTRACT.md); how a
value source is typed is in [`src/typeSystem/README.md`](../typeSystem/README.md). What each database resolves the alias
of a column of the select to in the group by, the having and the order by, with the evidence of each engine, is in
[`ALIASES.md`](./ALIASES.md).

## The files

| File | What it has |
|---|---|
| [`SqlBuilder.ts`](./SqlBuilder.ts) | The data of the queries (`SelectData` = `PlainSelectData` \| `CompoundSelectData`, `InsertData`, `UpdateData`, `DeleteData`, `WithData`, `JoinData`, `OrderByEntry`, `QueryColumns`), the interface `SqlBuilder` (what the rest of the library calls) and `SqlOperation` (one method per operation a node can name); only types |
| [`queryData.ts`](./queryData.ts) | The questions asked of the data of a `with` at run time, the `[impl]` of the `with` or the values: `withDataOf`, `isWithValuesData`, `getWithData`. Whether a value writes its own SQL (`instanceof SqlPart`) and the operation it writes (`operationName()`) are questions of the protocol of the parts of a query, in [`src/nodes/queryPart.ts`](../nodes/queryPart.ts) |
| [`AbstractSqlBuilderCore.ts`](./AbstractSqlBuilderCore.ts) | The first link of `AbstractSqlBuilder` (see [The chain of the base](#the-chain-of-the-base)): its fields, the identifiers and their quoting, the literals, the names of the tables, `appendSql…` / `appendValue…` / `appendCondition…`, the params and the contexts of the type adapters, the aliases and the projection and conversion of the result columns |
| [`AbstractExpressionsSqlBuilder.ts`](./AbstractExpressionsSqlBuilder.ts) | The operations of the values: null checks, comparisons, `in`, like and its insensitive forms, between, the constants, text functions, numbers and math, `and` / `or`, concat, substr, replace, the typed constants, calls of procedures and functions, fragments and the aggregate functions |
| [`AbstractTemporalSqlBuilder.ts`](./AbstractTemporalSqlBuilder.ts) | The temporal operations: the parts of a date and a time, instants and epochs, zoned date-times, durations, `with`, rounding, differences, and the check of the zone of the database (`isDatabaseOutsideUtc`, `checkConnectionConfiguration`) |
| [`AbstractSelectSqlBuilder.ts`](./AbstractSelectSqlBuilder.ts) | The select: `with`, inline selects, compound selects, from and joins, group by, order by, limit and offset, the value written for a column (`appendValueForColumn`, `appendSetValue`), and the aggregated arrays |
| [`AbstractSqlBuilder.ts`](./AbstractSqlBuilder.ts) | The last link, `AbstractSqlBuilder` itself, which `implements SqlBuilder`: insert, sequences, update and delete |
| [`SqlBuildContext.ts`](./SqlBuildContext.ts) | `SqlBuildContext`, the state of the construction of the SQL of one query (see [`SqlBuildContext`](#sqlbuildcontext-the-state-of-one-construction)) |
| [`TypeAdapterContextImpl.ts`](./TypeAdapterContextImpl.ts) | `TypeAdapterContextImpl`, the context a type adapter receives, and `NextTypeAdapter`, the `next` of the chain of a conversion (see [The contexts of a query](#the-contexts-of-a-query)). It implements public types of [`typeAdapters/`](../typeAdapters/README.md) and lives here because the SQL builder points it at what it converts, and it reads the nodes |
| [`operationsThatNeedParenthesis.ts`](./operationsThatNeedParenthesis.ts) | The operations whose SQL is wrapped in parenthesis when it is an operand of another one: the base list, which is the one of PostgreSQL (PostgreSQL has no list of its own) |
| [`namedInTheQuery.ts`](./namedInTheQuery.ts) | `isNamedInTheQuery`: whether a table of the user has the name the database gives to a row of the statement (`old` in the returning of an update on PostgreSQL 18, `excluded` in an on conflict), which then gets an alias |
| [`groupByTermsInApply.ts`](./groupByTermsInApply.ts) | `GroupByTermsInApply`, the record of the terms of the group by that Oracle and SQL Server write in an outer apply, `groupByTermsInApplyOf`, which finds them, and the functions that read it, `columnOfTheTermInApply` and `appendOuterApplies` (see [A select in the group by](#a-select-in-the-group-by)) |
| [`reservedWords.ts`](./reservedWords.ts) | `reservedWordsOf` and `isReservedWord`: a set of reserved words indexed by length and first character, searched in any case without creating a string |
| [`mySqlMariaDB/AbstractMySqlMariaDBSqlBuilder.ts`](./mySqlMariaDB/AbstractMySqlMariaDBSqlBuilder.ts) | What MariaDB and MySQL share |
| [`mySqlMariaDB/MariaDBSqlBuilder.ts`](./mySqlMariaDB/MariaDBSqlBuilder.ts), [`mySqlMariaDB/MySqlSqlBuilder.ts`](./mySqlMariaDB/MySqlSqlBuilder.ts) | What only one of them does |
| [`oracle/OracleSqlBuilder.ts`](./oracle/OracleSqlBuilder.ts), [`postgreSql/PostgreSqlSqlBuilder.ts`](./postgreSql/PostgreSqlSqlBuilder.ts), [`sqlServer/SqlServerSqlBuilder.ts`](./sqlServer/SqlServerSqlBuilder.ts), [`sqlite/SqliteSqlBuilder.ts`](./sqlite/SqliteSqlBuilder.ts) | One dialect each |
| `<db>/<db>ReservedWords.ts` (`mySqlReservedWords.ts` and `mariaDBReservedWords.ts` in `mySqlMariaDB/`), `<db>/<db>OperationsThatNeedParenthesis.ts` (all but PostgreSQL) | The reserved words of each database, built with `reservedWordsOf`; its list of the operations wrapped in parenthesis, spread from the base one |
| [`oracle/OracleDateAsTimestampTypeAdapter.ts`](./oracle/OracleDateAsTimestampTypeAdapter.ts) | The public type adapter of a `localDateTime` or a `localTime` Oracle keeps in a `DATE`: it marks its parameters (`oracleDateParam`) and answers `keptByValueWhenNull` of [`typeAdapters/adapterQuestions.ts`](../typeAdapters/adapterQuestions.ts); `OracleSqlBuilder` recognises it (`isDateReadAsTimestamp`) |
| [`oracle/oracleInstantSql.ts`](./oracle/oracleInstantSql.ts) | The date and time in UTC that the SQL of an instant written as `from_tz(<it>, '+00:00')` starts from, read back from that SQL (the connection of Oracle uses it too) |
| [`temporalSql.ts`](./temporalSql.ts) | Pure helpers and types of the SQL of the temporal operations, shared by the base and the dialects |
| [`uuidTextSql.ts`](./uuidTextSql.ts) | The operand `UuidTextAsTextOperand` and the questions of a comparison with the text of a uuid (see [The text of a uuid in a comparison](#the-text-of-a-uuid-in-a-comparison)) |

What is of one database goes in the folder of that database, named after it (`mySql…`, `mariaDB…` or `mySqlMariaDB…`
in `mySqlMariaDB/`); what serves several goes at the root ([`src/CONVENTIONS.md` §7](../CONVENTIONS.md#7-where-each-thing-lives)).
The walks over the columns of a query (`flattenQueryColumns`, `isUsableValue`, ...) are in
[`tables/queryColumns.ts`](../tables/README.md).

## The hierarchy, and how a connection gets its builder

```
AbstractSqlBuilderCore → AbstractExpressionsSqlBuilder → AbstractTemporalSqlBuilder → AbstractSelectSqlBuilder →
AbstractSqlBuilder
├── AbstractMySqlMariaDBSqlBuilder
│   ├── MariaDBSqlBuilder
│   └── MySqlSqlBuilder
├── OracleSqlBuilder
├── PostgreSqlSqlBuilder
├── SqlServerSqlBuilder
└── SqliteSqlBuilder
```

Each connection class takes its builder as the second argument of its constructor, with a new instance of its own
dialect as the default (`new PostgreSqlConnection(queryRunner)` creates a `PostgreSqlSqlBuilder`). The constructor of
[`AbstractConnection`](../connections/AbstractConnection.ts) then wires the builder to the connection, once:

- `queryRunner`: the query runner of the connection, which `appendParam` asks for each placeholder (`addParam`) and
  `addOutParam` for each out bind;
- `connectionConfiguration`: the connection itself, seen through the interface `ConnectionConfiguration` of
  [`QueryRunner.ts`](../queryRunners/QueryRunner.ts): `compatibilityVersion`, `insensitiveCollation`,
  `allowEmptyString`, `uuidStrategy`, `escape`, ... Everything a dialect reads of the configuration comes from here;
- `defaultTypeAdapter` and `nextTypeAdapter`: the conversions of the connection, and the chain a type adapter
  delegates to.

So a builder belongs to one connection object, and it holds no state of a query: everything of the query being
written is in its `SqlBuildContext`. The only state a builder keeps across queries are two `TypeAdapterContextImpl`
reused for what isn't part of a construction (a value only looked at, a projection, a value read).

The interface `SqlBuilder` is what expressions, nodes, query builders and connections call; it is not the full shape of
`AbstractSqlBuilder`: most hooks, the ones only the builder calls or a dialect overrides, are only on the class.

### The boundary

No name of the SQL builder has a prefix ([`CONVENTIONS.md` §3.4](../CONVENTIONS.md#3-naming)): its visibility says who
calls a member, and the interface `SqlBuilder` of [`SqlBuilder.ts`](./SqlBuilder.ts) is made of groups named by their
consumer:

| Group | Who calls it | What |
|---|---|---|
| `SqlOperation` | the nodes, by its name (`keyof SqlOperation`), and `typeSystem/` names it when it makes a node | the operations: `equals`, `concat`, `addDuration`, ... |
| `SqlBuilderForQueryBuilders` | `queryBuilders/` | the SQL of a whole query (`buildSelect`, `buildInsert…`, `buildUpdate`, `buildDelete`), the columns of its result and how they are read (`declareResultColumns`, `resolveResultColumn`, `transformValueFromDB`, `resultColumnKey`) |
| `SqlBuilderForNodes` | `nodes/` | what a node writes besides an operation: names of columns, references to a column of the select, constants with their type, raw fragments, aggregated arrays |
| `SqlBuilderForWalks` | the walks of `nodes/`, `tables/` and `queryBuilders/`, which receive the SQL builder | `isValue` and `aggregatesOfTheSelectFound` ([nodes, "The walks"](../nodes/README.md#the-walks)) |
| `SqlBuilderForConnections` | `connections/` | the calls of procedures and functions, the names of the dialect (`isReservedKeyword`, `forceAsIdentifier`, ...) and its time zones |
| `SqlBuilderWiring` | `connections/` writes it, the query builders and nodes read it | the query runner, the configuration and the type adapters |
| `SqlBuilderForItsParts` | only the parts the SQL builder creates (they receive it as a `SqlBuilder`) | `appendSql`, `appendOrderByColumnForExpression`, `appendUuidTextAsText`, `resolveRequestedTypeOfProjection` |

It also extends `ResultColumnAliasWriter` of the query runners (`resultColumnAlias`). The consumers receive the whole
`SqlBuilder`. `test/runners/general/SqlBuilderBoundary.test.ts` checks it: every public member of a class of the SQL
builders is in the interface, every member of a group has a reference in the folder of its consumer and those of
`SqlBuilderForItsParts` none outside this folder, every protected member is overridden or read from another file (or
it is private), and a literal that names an operation, given to a parameter that receives one, is typed.

### The chain of the base

`AbstractSqlBuilder` is one class written in five files, each a class that extends the one before, by topic (the table
of [The files](#the-files)). A dialect and every import name only `AbstractSqlBuilder`, the last link; the others
are `abstract` and nothing outside this folder imports them. The rules of the chain:

- **A link calls only what it or an earlier link declares.** A small hook that an earlier link reads lives in that link
  (the questions of the text of a uuid and of a zoned date and time kept as text that the comparisons ask, in the
  expressions; `fromNoTable` and `hasOrderByAliasNeedingTheValue`, in the core). When an earlier link needs a member
  of a later one, it is declared there `abstract`, with the same signature: the three that hand the SQL builder itself to
  a part (`appendSql`, `appendConditionSql`, `appendRawFragment`), declared in the core and written by
  `AbstractSqlBuilder`.
- **The fields are in the first link**, in the order of the original class, so they are initialised in the same
  order; only the first link has a constructor. The walks of a query receive the SQL builder itself, with no object
  made for them ([the README of the nodes](../nodes/README.md#the-walks)): a SQL builder is created with each
  connection, often one per request, so what its constructor makes is paid by each.
- **The configuration of the connection** (`connectionConfiguration`, the connection itself) is the `CONFIG` of the
  chain: the public `ConnectionConfiguration` by default, and in a dialect an interface of its own that says what its
  connection gives (the literal strategies of MariaDB, MySQL, Oracle and SQLite, the formats of SQLite), so the dialect
  reads them without casts.
- **`AbstractSqlBuilder` `implements SqlBuilder`**, which checks that the chain is complete. The core is not a
  `SqlBuilder` for TypeScript (to be one it would declare `abstract` the 223 members the later links write), so what
  hands the SQL builder to a part (`toSql`, `toSqlForCondition`) is written in `AbstractSqlBuilder`, which is one, and
  declared `abstract` in the core. A part that calls a method of the SQL builder finds it in the interface
  `SqlBuilder`, never through a cast to the class.

## `SqlBuildContext`: the state of one construction

[`SqlBuildContext`](./SqlBuildContext.ts) is created by whoever builds a query: the query builders
(`new SqlBuildContext(this.params = [])` in the data of the select, insert, update and delete) and the connection, for a
procedure or a function call. One context lives for one rendering of one query, subqueries included. Only the
SQL builders read or write its fields; nothing of it reaches the query runner but `params` and its `queryContext`, which
the data of the query keeps for its executions.

| Field | What it holds | Who sets it, who restores it |
|---|---|---|
| `params` | The values of the query, in placeholder order | `appendParam` pushes through `queryRunner.addParam`; never removed |
| `queryContext` | The context of the query built with `params` (`QueryContextImpl`), the one `addParam` receives: per parameter, its requested type and `isValueForColumn`; for the query, `containsInsertReturningClause`, `containsMutationReturningClause`, `forcedAffectedRowCount`, `connectionConfiguration` | Per parameter: `transformParamToDB` and `appendParam` (through the type adapter context), `addOutParam`. For the query: the `set…` methods at the top of `AbstractSqlBuilderCore`, and `typeAdapterContextOf` (`connectionConfiguration`). What it means is in [CONTRACT.md § 4](../queryRunners/CONTRACT.md#4-the-context-of-the-query) |
| `typeAdapterContext` | The context the type adapters receive while this query is written, created on first use | `typeAdapterContextOf` |
| `resultColumns`, `resultColumnAliases` | The columns of the result of the outermost query and the alias `addResultColumn` of the query runner gave each one, which `appendResultColumnAlias` writes in the lists of columns of the outermost query by index (`resultColumnAliasAt`) and `appendResultColumnAliasOf` in a reference to one by its name (`resultColumnAliasOf(path)`) | `declareResultColumns`, called by each query builder before it writes the SQL; never restored |
| `rootQuery` | The outermost query | `ensureRootQuery` (only when unset) at the start of `buildSelect`, `buildInsert*`, `buildUpdate`, `buildDelete`; `resetRootQuery` at their end |
| `safeTableOrView` | The table whose columns are written without its name: the only table of a from without joins, the table of an insert, of an update or a delete without from/using/joins | Each `build…` sets it through `setSafeTableOrView` and restores the previous one; a compound select, every order by and the on conflict set it to none. A dialect may refuse one (MySQL before 8.0: a `with`, written inline) |
| `orderBySafeTableOrView` | The safe table of the select clause, kept while the order by is written: a term that wraps a column of the select in an expression writes it as the select list does | `buildSelectWithColumnsInfo`, around `buildSelectOrderBy` |
| `selectColumnsSql` | The SQL of each column of the select being written, with the range of params it consumed | Set around the having and the order by of the select that wrote them |
| `namesResultColumns` | The select being written names its columns with the aliases of the result: the outermost query and the arms of its compound (`isOutermostQuery`), so the order by of a compound refers to them by those aliases (a column of a select list is referred to by the alias that list wrote, `SelectColumnSql.alias`) | `buildSelectWithColumnsInfo` sets it to its `isOutermostQuery` and restores it at its end |
| `orderByOnWrapper` | The order by being written is the one of a select that wraps the query: its names are columns of the wrapper | Set to `true` around the order by over a wrapper (and, on SQL Server, around the order by of a compound inside the wrapper of an aggregated array); **every select starts with it `false` and restores it at its end**, so a select used as a value inside that order by orders by its own columns |
| `resultConversionDeferred`, `resultConversionWrapperAlias`, `resultConversionWithAllColumns` | The columns are converted by a select that wraps the query (see "The conversion of the result columns" below): the inner select writes them as they are; the alias of the wrapper; whether the wrapper also passes on every other column (`wrapper.*`, when a customization adds columns) | `buildSelectWithColumnsInfo`, saved and restored around the part they apply to |
| `forceAliasFor`, `forceAliasAs` | A table written with another alias: the target of an update with old values (`_new_`), the old values subquery (`_old_`), the old values in the returning of an update that reads a table named `old` (`_old_`, PostgreSQL 18), the target of an upsert of a table named `excluded` (`_target_`, PostgreSQL and SQLite), `inserted` / `deleted` in an output of SQL Server, the table name in the on duplicate key update of MySQL 8.0.19+ | Set and restored by the method that writes that part |
| `fakeNamesOf` | The tables whose columns are written as columns of a subquery that gives them with the columns of other tables (`<alias>._<table>__<column>_`, `fakeColumnName`): the `_old_` subquery of an update, or the derived table of a having (its alias, from `havingOverADerivedTable`) | `buildUpdate`, the where over the derived table of a having; cleared by every insert, delete and the `_old_` subquery itself; a select narrows it to its `outerTablesOrViews` |
| `havingOverADerivedTable` | The select written over a derived table whose where (its having) or order by is being written: the alias of the derived table, the tables of the select, its columns there and the values it gives (of its order by, the aggregates of its having), and the one of a select around | Set around the where and the order by over the derived table, and restored (see "The having over a derived table") |
| `generateExternalWith`, `withGenerated`, `withGeneratedFinished` | Which `with`s are still to be written: the outermost query writes its own; an inline select writes only the ones with external dependencies | `buildWith`, `buildInlineSelect`, saved and restored by each select |
| `aggregateArrayWrapped` | The select being written is inside the wrapper of an aggregated array | `buildSelectWithColumnsInfo` |
| `resultingOperation` | The logical operation (`and` / `or`) a condition just written ends in, so the next one knows whether it needs parentheses | `and`, `or`; `buildInlineSelect` saves and restores it, so the and/or inside a subquery don't leak out |
| `assigningValueToColumn` | The value being written is assigned to a column (the values of an insert, the set of an update): its parameter is marked `isValueForColumn` | `appendValueForColumn`, only for a plain value (not a value source, nor a row of `values`) |
| `updateOldRowColumns` | MySQL, MariaDB: the columns of the target that the set must read with their value before the update | `updateSetPropertiesInOrder` (cleared by `buildUpdate` after the set), `buildInsertOnConflictUpdateSetColumns` (restored at its end) |
| `uuidTextsAsText` | The `asString()` of a uuid in a column of a compound select whose other arm has another text | `buildCompoundCore`, when `uuidTextKeepsTheUuidType()`; restored in a `finally` |
| `orderByEntryWrittenAs` | The entry of the order by being written is already written another way, so the column inside is written as it is (a guard against recursion, one literal for the three rewrites, which never meet in one entry: each is of another data type): `'decimalAsReal'`, SQLite's exact decimal by its key or its terms; `'zonedAsInstant'`, a zoned date and time kept as text by its instant; `'uuidTextAsText'`, the text of a uuid as a text, or where it isn't ordered (the null check of the nulls emulation, the insensitive term) | Set and restored to the value it had by the method that rewrites: `appendOrderByColumnAlias` and `appendOrderByEntryTerms` of `SqliteSqlBuilder`; `appendOrderByColumnAlias`, `appendOrderByColumnExpression`, `appendOrderByEmulatedNullsTerm`, `appendOrderByColumnAliasInsensitive` |
| `newGeneratedName()`, `generatedNameOf()` | A new name of the library in this query, with a number no other name has in it; the name in this query of the `with` of a recursive select, so the SQL doesn't depend on the queries defined before. See [The names the library writes](#the-names-the-library-writes) | Callers |

**What goes in the context.** Each field is of one of three kinds: state of the whole query (`params`, `queryContext`,
`typeAdapterContext`, `resultColumns`, `rootQuery`, the generated numbers and names); the frame of the part being
written, set by that part and restored at its end, so a part inside sees its own (`safeTableOrView`,
`selectColumnsSql`, `namesResultColumns`, `orderByOnWrapper`, the conversion of the result, `havingOverADerivedTable`,
...); or the guard against recursion of a rewrite (`orderByEntryWrittenAs`). A position or a choice one call makes for
the next one is an argument or a method with its name, never a field a part sets for another one far away to read; and
what only one dialect or one kind of select needs is a frame of its own, kept by the SQL builder of that dialect
(`GroupByTermsInApply` of Oracle and SQL Server, `withsWrittenAbove` of MySQL) or made only when that select needs it,
not a field of the context of every query: each field is written in every construction.

The discipline is the same for every field: **save the old value, set it, write the part, restore it**, even when
the restore looks unnecessary. A context is shared by a query and all of its subqueries, so a field left set leaks
into whatever is written next: a select used as a value inside the order by of a wrapper would read the outer
`orderByOnWrapper` as its own
([`OrderByOfWrapper.test.ts`](../../test/runners/general/OrderByOfWrapper.test.ts)).

## The contexts of a query

Three objects carry what is known of a query, each with a lifetime of its own:

| Object | How many | Who reads it |
|---|---|---|
| [`SqlBuildContext`](#sqlbuildcontext-the-state-of-one-construction) | one for each rendering of a query | only the SQL builders (and the nodes, which pass it to them); only its `params` and its `queryContext` leave the construction |
| `QueryContextImpl` ([queryRunners, "The context of the query"](../queryRunners/README.md#the-context-of-the-query)) | one for each construction (`queryContext` of the `SqlBuildContext`, kept with the data of the query), and one for each execution | the query runner, which receives it with the params |
| `TypeAdapterContextImpl` | one for each construction, created when first needed; two of each SQL builder; and one for each value read inside the reading of another value (rare), none on the usual path | the type adapters, the statics of the classes of the data types and the connection, during a conversion |

### The context of the type adapters

`TypeAdapterContextImpl` implements the four contexts a type adapter receives. It is **pointed** at what is processed
before each transform, instead of being created for it: `prepareParam` (a parameter, or with none a value transformed
only to look at it), `prepareProjection` (the SQL of a value that leaves the database), `prepareRead` (a value read),
`startPlaceholder` (the placeholder of the parameter just converted, which goes through the chain again) and
`clearParam`. The SQL builder does it: `typeAdapterContextOf(context)` gives the one of the construction (kept in
`context.typeAdapterContext`), or without a construction the one of the SQL builder; `transformValueFromDB` uses
the one for the values read, apart because the requested type of a value read is resolved with a projection, which
uses the other.

- **A reading inside a reading.** A `transformValueFromDB` may execute and read another query before it returns,
  before or after it calls `next`: a query runner with synchronous promises reads it right away. The context of the
  value being read must stay pointed at it, so `transformValueFromDB` uses the read context of the SQL builder only
  when no value is being read with it (`readingValue`), and gives a reading inside it a context of its own: one object
  for each value read inside the reading of another value (rare), none on the usual path. A context is valid only during the call that receives it.

- **Where its state lives.** Pointed at a parameter, the types and `forceTypeCast` it gives and changes
  (`setRequestedType`, `setRequestedSqlDataType`, ...) are those of the `QueryParamImpl` of the parameter, so
  what an adapter decides is already in the context of the query the runner reads. Pointed at anything else, they are
  in a `QueryParamImpl` of its own.
- **The requested type of a value read** is the one its projection requests: it is resolved only when an adapter asks
  for it (`requestedType`, `requestedSqlDataType`), through the SQL builder (`resolveRequestedTypeOfProjection`).
- **The metadata.** `setMetadata` writes only in a parameter being prepared or in the column of the result being
  resolved (`resolveResultColumn`, which `declareResultColumns` and `unnamedResultColumn` call), and
  `setQueryMetadata` only in the context of the query being built: a value only looked at, or a projection called
  only to learn what it says, writes nothing. A value read (`prepareRead`) takes the requested types of its column,
  resolved when the query was built, and reads its metadata (`getMetadata`); a value without a column (inside an
  aggregated array) resolves its requested type with its projection when an adapter asks for it.
- **What a connection's projection learns beyond the SQL.** A projection receives the SQL, not the node. Where a
  connection needs to know what the SQL is, the SQL builder of its database says it by the node, and only where it is
  needed: PostgreSQL with a database outside UTC gives the form of the SQL (`setProjectedSqlForm`: a parameter already
  a timestamptz, an operand, an operand that needs parentheses), a field of the context, `undefined` in every other
  query (created with it, so every context has one shape: measured, no cost on the bench). The other way, the projection of a float in the JSON of an aggregated array on SQL Server
  says it wrote the text of a JSON number (`projectsAJsonNumber`), and the JSON takes it as a number while the type
  requested is still a float: a type adapter that converts it says the type it gives, and its text goes as a string.

### The chain of a conversion: `NextTypeAdapter`

A value goes to the database through four steps: the type adapter of the value, the statics of the class of its data
type (`transformValueToDB`, ... of `BaseType`), the type adapter of the type requested with one
(`setRequestedType(type, typeAdapter)`), and the connection; each one calls `next` with what it received, so a value
read meets them in the same order and each one converts what the next one gives back. `NextTypeAdapter` is that
`next`: one for each connection, which its constructor sets on the SQL builder (`nextTypeAdapter`).

- It keeps nothing of a conversion: the step being applied and the class and adapters of the value are in the context
  (`conversionStep`, `conversionClass`, `conversionTypeAdapter`, `requestedTypeAdapter`), and each call gives the step
  back as it found it, so a step that calls `next` twice goes through the rest of the chain twice.
- A step without the method skips it without calling anything, and the type adapter of the requested type is skipped
  when it is the one of the value, already in the chain.
- A context that isn't a `TypeAdapterContextImpl` goes straight to the connection. No code of the library passes one:
  it is for a `next` called by the user's code with a context of its own.

How each step is used is in [connections, "The conversion of the values"](../connections/README.md#the-conversion-of-the-values),
the statics of the classes in [typeSystem, "What exists for TypeScript, and what at run time"](../typeSystem/README.md#what-exists-for-typescript-and-what-at-run-time),
and what reaches the query runner in [CONTRACT §1](../queryRunners/CONTRACT.md#1-the-pipeline).

### Rules of the contexts

- **What reads or changes a context is a method or a property of its class** (`CLAUDE.md`, "What reads or changes a
  context is a method of its class"): a new piece of metadata or a new decision point is a field or a method of
  `QueryContextImpl`, `QueryParamImpl` or `TypeAdapterContextImpl` (and of its public interface when the user
  reads it), never a loose function nor a new method of `TypeAdapter`. Nothing hangs from the params: the context
  travels apart. `libraryQueryContextOf`, one of the two functions `QueryContextImpl.ts` exports, only gives the
  `QueryContextImpl` behind a `QueryContext` (the other, `contextNotOfTheLibrary`, is the error of a context the
  library didn't make); what is read or written goes through the class (`paramAt`, `getParam`,
  the constructor that takes the context of the construction, `built`). A transform receives only what it transforms;
  the original type stays read-only next to the requested one.
- **An execution writes only what is its own.** The contexts of the parameters and the metadata of the query are
  shared by the construction and every execution: what an execution sets goes in the fields of its own
  `QueryContextImpl`.
- **No garbage.** The contexts of the type adapters are reused, not created per value; a `QueryParamImpl` is
  created only for a parameter that gets one; the maps of metadata only when a first value is kept. This is the code
  of every query (the hot path of the [README of `src/`](../README.md#the-hot-path)).

## The hooks, by topic

The base writes standard SQL. A dialect changes it only through hooks, not by copying a whole method: when an
override would repeat a piece of the base, that piece becomes an overridable method of the base (CLAUDE.md, "Share,
don't duplicate"). The naming says what a hook is:

- `support…` — a capability of the database: yes or no. It is always a method, whether the answer is fixed for the
  class (`supportTableAliasWithAs`, `supportOrderByWhenAggregateArray`, `supportAggregateArrayOfOneRow`,
  `supportFetchWithoutOffset`, `supportILike`, ...) or depends on the connection (`supportOrderByNullsFirstLast`,
  which reads `compatibilityVersion` on SQLite; `supportCastAsDouble` on MySQL and MariaDB), so a dialect can turn
  a fixed answer into one that reads the connection without changing the base nor the other dialects.
- `needs…` — a decision for one query: whether it needs a wrapper or an extra clause (`needsSelectOrderByWrap`,
  `needsCompoundOrderByWrap` and its four parts, `needsResultConversionWrap`, `needsDistinctConversionWrap`,
  `needsOffsetToOrderSubquery`, `needsAggregateArrayWrapper`).
- `uses…` — a choice of the dialect between two correct emissions (`usesUpdateOldValueInFrom`,
  `usesInsertSupportWith`, `usesDecimalKeyFunctions`).
- `build…` — a whole clause or query (`buildSelect`, `buildWith`, `buildFromJoins`, `buildSelectOrderBy`,
  `buildSelectLimitOffset`, `buildInsert…`, `buildUpdateFrom`, `buildDeleteUsing`, `build…Returning`,
  `build…Output`).
- `append…` — a piece inside a clause, returned as a string (`appendRawColumnName`, `appendParam`,
  `appendColumnAlias`, `appendOrderByColumnAlias`, `appendSetValue`, ...).
- Methods that return a fixed piece of SQL: `trueValue`, `falseValue`, `trueValueForCondition`,
  `falseValueForCondition`, `likeEscape`, `literalBackslash` (a backslash inside a literal: `\\` on MariaDB and MySQL, where `\` escapes),
  `exceptKeyword` (`minus` on Oracle), `updateNewAlias`, `quoteColumnAliasToKeepItsCase`, `roundnTruncatesTheScale`,
  `regexpReplacementFirstGroup` (MySQL and MariaDB), `parenthesisedOperations` (the base list of
  [`operationsThatNeedParenthesis.ts`](./operationsThatNeedParenthesis.ts), or the one of the folder of the dialect).
- The operations of `SqlOperation` (`equals`, `concat`, `add`, `currentDate`, ...): one method each, called by the
  nodes by name.

The hooks that shape a query, by topic:

| Topic | Hooks |
|---|---|
| Identifiers and aliases | `escape` (delegates to the connection), `identifierOpenQuote` / `identifierCloseQuote`, `forceAsIdentifier`, `isQuotedIdentifier`, `isPlainIdentifier` (the names a strict escape leaves without quotes; Oracle: they start with a letter), `isNameWrittenAsItIs` / `unquotedNameRunPattern` / `endOfQuotedNamePartOfDialect` (see "No text ends early" in [Invariants and traps](#invariants-and-traps)), `isReservedKeyword`, `supportTableAliasWithAs` (Oracle: no `as` before a table alias), `quoteColumnAliasToKeepItsCase` / `appendColumnAliasKeepingItsCase` (PostgreSQL lowers and Oracle uppers an unquoted alias), `resultColumnKey` (PostgreSQL keeps only 63 bytes of a name) |
| Columns | `appendColumnName`, `appendColumnNameForCondition`, `appendRawColumnName` (aliases, `forceAliasFor`, `fakeNamesOf`, `safeTableOrView`, old values), `appendRawColumnNameForValuesForInsert` (`excluded.`, `values()`, `value()`, `_new_.`), `appendColumnNameForUpdate` |
| Values and params | `appendValue`, `appendSql`, `appendCondition…`, `appendParam`, `appendConditionParam`, `addOutParam`, `transformParamToDB`, `typedOperand` (PostgreSQL types a constant only where every other operand is a parameter too and the operation needs it), `appendLiteralValue` / `appendUnsafeLiteralValue` |
| The result columns | `appendColumnValue`, `appendResultColumnProjection`, `finalizeAggregatedArrayResult`, `appendSelectColumn` |
| `with` | `buildWith`, `buildWithValues`, `withValuesRowConstructorKeyword` (MySQL: `row(...)`), `appendWithColumns`, `appendWithKeyword`, `usesInsertSupportWith` |
| Compound selects | `appendCompoundOperator`, `exceptKeyword`, `compoundIntersectHasPrecedence`, `compoundOperandNeedsGrouping`, `buildSelectWithColumnsInfoForCompound`, `wrapCompoundArm`, `hasOrderBy`, `buildCompoundCore`, `uuidTextKeepsTheUuidType` / `appendUuidTextAsText` |
| Group by and having | `buildSelectGroupBy`, `appendGroupBySelectColumn`, `appendGroupByPosition`, `appendHavingCondition`, `appendSelectColumnReference…` |
| Order by | `buildSelectOrderBy`, `appendOrderByEntry`, `appendOrderByEntryTerms`, `supportOrderByNullsFirstLast` / `appendOrderByEntryEmulatingNulls` / `appendOrderByNullsTerm`, `appendOrderByColumnAlias`, `appendOrderByColumnAliasInsensitive`, `appendInsensitiveOrderByCollateReceiver`, `appendOrderByColumnForExpression`, `supportOrderByColumnAliasInExpression`, `needsSelectOrderByWrap`, `distinctOrdersOnlyBySelectedExpressions` / `isOrderByTermInExpression`, `needsCompound…OrderByWrap`, `isUuidTextOrderByEntry` |
| Limit and offset | `buildSelectLimitOffset`, `supportFetchWithoutOffset`, `needsOffsetToOrderSubquery` |
| Insert | `buildInsertStart` / `buildInsertInto` / `buildInsertEnd`, `buildInsertColumnsAndValues`, `appendInsertSequenceColumns`, `buildInsertSelectSource`, `buildInsertOnConflictBeforeInto` / `…BeforeReturning`, `buildInsertOnConflictUpdateSetColumns`, `buildInsertOutput` / `buildInsertReturning`, `nextSequenceValue` |
| Update and delete | `buildAfterUpdateTable`, `updateSetPropertiesInOrder`, `usesUpdateOldValueInFrom`, `buildUpdateFrom`, `appendUpdateOldValueForUpdate`, `buildDeleteUsing`, `build…Output` / `build…Returning`, `buildQueryReturning` |
| Aggregated arrays | `needsAggregateArrayWrapper`, `isAggregateArrayOfOneRow`, `jsonArrayAggregateFunction`, `jsonArrayFunction`, `jsonObjectFunction`, `jsonObjectKeyValueSeparator`, `appendAggregateArrayValue`, `appendAggregateArrayClauses`, `isSelectOfAggregatedArrayValues`, `buildSelectAsAggregatedArray` |

### Constants of a dialect, marks and state

A builder keeps no constant of its class in the instance:

- A constant of the class read from an instance is a method of the prototype, `x(): T { return v }`, and a dialect
  overrides it with another method. A field would be created again in each instance, and a dialect that needs to read
  the connection could not override it (TypeScript doesn't let a method or an accessor override a property).
- A constant read from the class itself is `static readonly` (as the data types of [`src/typeSystem/`](../typeSystem/)
  do).
- A field that exists only for TypeScript is `declare`: the mark `[database]` (`'mySql'`, `'mariaDB'`,
  `'postgreSql'`, `'sqlite'`, `'sqlServer'` or `'oracle'`, the names of `NDBType`) makes each builder a
  distinct type, so a connection doesn't accept the builder of another database, and nothing reads it at run time.
- State is a field created in the constructor, always in the same order: with its initial value, or with `!` when
  another object assigns it right after (the connection wires `queryRunner`, `connectionConfiguration` and the
  type adapters once).

## `compatibilityVersion`: one dialect, several versions

A dialect writes the SQL of the oldest version the user declares in `compatibilityVersion` (a protected field of the
connection, `Number.POSITIVE_INFINITY` by default, so the newest SQL). The number is
`major * 1_000_000 + minor * 1_000 + patch`: `8_000_019` is MySQL 8.0.19, `10_003_003` MariaDB 10.3.3, `3_035_000`
SQLite 3.35.

A dialect branches on it **inside a hook**, with one comparison against `this.connectionConfiguration.compatibilityVersion`:

```ts
override usesUpdateOldValueInFrom(): boolean {
    // From PostgreSQL 18 the returning reads the values before the update with `old.`
    return this.connectionConfiguration.compatibilityVersion < 18_000_000
}
```

When a decision shared by two dialects branches at a different version in each, it is a capability hook that each
dialect overrides with its own comparison (`supportCastAsDouble` of `AbstractMySqlMariaDBSqlBuilder`: `8_000_017` on
MySQL, `10_004_000` on MariaDB), like `supportOldRowReadInOnDuplicateKeyUpdate`.

The branches of the builders, to know what to expect (the connections have a few of their own, in their conversions
and the native names of the types): PostgreSQL 18 (`old.` in the returning); MySQL 8.0 (`with`; before it each one
is written inline as a derived table), 8.0.17 (cast as double), 8.0.19 (the row alias `_new_` of
`on duplicate key update`); MariaDB 10.3.3 (`value()`), 10.4 (cast as double), 10.5 (insert returning, reading the old
row in `on duplicate key update`), 10.7 (native uuid, with `uuidStrategy` `'uuid'`), 13.0.1 (`old_value()`); SQLite 3.30
(`nulls first/last`), 3.35 (insert returning), 3.38 and 3.42 (`unixepoch`, and its `'subsec'`); Oracle 23.4 (`values`
as a table); SQL Server 16 (`greatest`/`least`) and 17 (some string and date functions, `json_arrayagg`). Engine and
version limits beyond what a branch handles are in [`test/ENGINE_SUPPORT.md`](../../test/ENGINE_SUPPORT.md).

A branch is tested by the version folders of the matrix (`test/db/<db>/<version>/`, plus `oldest/`), each with its
connection's `compatibilityVersion`; see [`test/PER_DATABASE_LAYOUT.md`](../../test/PER_DATABASE_LAYOUT.md) and
[`test/NEW_DATABASE.md` § Adding a compatibility version](../../test/NEW_DATABASE.md#adding-a-compatibility-version).

## How a select is written

`buildSelect(query, context)` marks the root query and calls `buildSelectWithColumnsInfo(query, context,
columnsForInsert, isOutermostQuery)`, which writes both a plain and a compound select. An inline select (a subquery used
as a value or in `exists`/`in`) goes through `buildInlineSelect`, which is never the outermost query and saves the
`with` state and `resultingOperation` around it. `isOutermostQuery` decides whether the columns are converted for the
result (see below) and whether an aggregated array is finalized to text.

### A plain select

In order:

1. Save the context fields this select changes (`safeTableOrView`, the `with` state, `aggregateArrayWrapped`,
   `orderByOnWrapper`, which it resets to `false`) and narrow `fakeNamesOf` to `outerTablesOrViews`.
2. The safe table: the only table of the from when no join is written (an optional join is written only when something
   uses its table: `requiredTablesOrViews` of the data of the select).
3. The wrapper of an aggregated array, if needed (see below); `customization.beforeQuery`; the `with`.
4. `select`, `customization.afterSelectKeyword`, `distinct`, `customization.beforeColumns`, the columns. Each column
   is recorded in `selectColumnsSql` with its SQL and its range of params, for the group by, the having and the order
   by that refer to it. A column of an insert from a select goes through `columnsForInsert` (a custom boolean is
   remapped to the column's values).
5. `from` with the joins (`buildFromJoins`: a join whose `on` ends up empty is written with
   `trueValueForCondition`; on the join with a recursive select that is an error, `MISSING_RECURSIVE_CONDITION`), or
   `fromNoTable()` (Oracle: ` from dual`).
6. `where`; Oracle's `start with` and `connect by` (an empty `connect by` is `MISSING_RECURSIVE_CONDITION` too);
   `group by`; `having` (with `selectColumnsSql` set); `customization.customWindow`. A distinct aggregated array whose
   values are converted is then written over the select of its distinct values (`getDistinctAggregatedArrayToWrap`).
7. The order by, with the safe table unset (it qualifies every column) and `orderBySafeTableOrView` set; written over a
   wrapper when it must be (below).
8. Limit and offset; `for json path` on SQL Server; `customization.afterQuery`; the end of the aggregated array
   wrapper; restore the context.

The group by and the having refer to a column of the select by its SQL, not by its alias: a name in a group by is
resolved against the columns of the from first. When the column's SQL has parameters, the base writes its position
(each placeholder is a different parameter), which is what MariaDB and MySQL get; PostgreSQL, Oracle, SQL Server and
SQLite repeat the SQL (`appendGroupBySelectColumn`: their placeholders are numbered or named, and can be repeated).
A term given as a value of the select (`groupBy(level)` of `select({ level })`) refers to its column too: written again
it could get new placeholders, or other generated names (`_sorted_2_` where the column has `_sorted_1_`), and be another expression
for the database; an entry of the order by that is that term names the column. MySQL also
groups by its position a column of the select with a select (by its name or given again as a value), which written
again isn't the same for it (1055); MariaDB accepts it written again. Given as it is
to the having it is written again (`test/LIMITATIONS.md`): replacing it there would ask each value the having writes.
MariaDB and MySQL write a column of the select as its expression in the having when a group by column with the same
name, also under an `asOptional()`, would shadow its alias (`buildSelectGroupBy` of
`AbstractMySqlMariaDBSqlBuilder`), and inside an aggregate of the having, also one written as an aggregate fragment, where they read a bare name as the column of the table before the alias (`aggregateOfTheHaving`: written
as its value, `max(issue.title)`). A column of the select taken
from `having(columns => …)` is written as a condition only where it is one: a fragment writes each of its values with
the condition form (`appendSelectColumnReferenceForCondition`), and on SQL Server and Oracle only a boolean is compared
with 1 (or with true on Oracle's native booleans) there; any other value is written as itself (`(priority + @0) * 2`,
`count(*) > 1`). A constant doesn't reach the group by nor the order by: the types reject it ([expressions, "A
constant in the group by or the order by"](../expressions/README.md#a-constant-in-the-group-by-or-the-order-by)), and
every term they receive is written. What the types can't know is written as it is, and the database answers for it:
SQL Server rejects a term of the group by without a column (`random()`) and a parameter alone in the order by (a raw
fragment that is only `${x}`). A term with a select goes in an outer apply on Oracle and SQL Server ([A select in the
group by](#a-select-in-the-group-by)). The name of a column of the select that is a constant (`orderBy('kind')`) is written as any other
name: its alias, or, where the column is converted in the result (a decimal or a money on SQL Server), its expression
before the conversion, which carries the type of the constant (`cast(@0 as decimal(2, 1))`), never the bare parameter.

#### A value alone in the group by or the order by

A term given as a value (not as a name of the select) goes through `appendValueTerm`, with the part it writes (the
value of a raw fragment that is only `${x}`). An integer alone there is the position of a column of the select
(`group by 1`, `order by 1`), and `true` too on MariaDB and on MySQL before 8.0 (measured on MariaDB 10.3 and 13.0
and MySQL 5.7; not on MySQL 8.0 nor 9): `expr + 0` is an expression of the same value, which no engine takes as a
position. So:

- **A literal of a boolean** (`true()`, `false()`) is written `true + 0` (`1 + 0` where the dialect writes a boolean as
  a number: SQLite, Oracle without its native boolean) where `booleanLiteralIsAPosition()` says so: MariaDB, MySQL
  before 8.0, SQLite, Oracle without its native boolean.
- **A parameter on MariaDB and MySQL**: mysql2 and mariadb write its value in the SQL, so the term asks its part for the
  data type of the parameter its SQL is alone (`dataTypeOfItsParameter()` of the protocol: a const of a value, also
  through a wrapper that writes it as it is), and a number, a bigint, a boolean, or an enumeration that may have a value
  that isn't a text, is written `? + 0`. The other databases bind the parameter, which is never a position.

Any other term is written as it is. The types reject a constant in those clauses, also a typed fragment of only
constants, so what reaches it is a raw fragment that is only `${const(1, 'int')}` or `${true()}` (the raw overload of
`orderBy`, which the types don't check); a typed fragment that is only `${x}` answers what its value answers, so a value
that came in past the types is written the same way. SQL Server rejects both, a constant expression (408) and a bare
parameter (1008), and PostgreSQL a constant that isn't an integer (`order by true`, 42601), with an error
([`test/LIMITATIONS.md`](../../test/LIMITATIONS.md)).

#### A select in the group by

Oracle (ORA-22818) and SQL Server (error 144, "Cannot use an aggregate or a subquery in an expression used for the group
by list") reject a select in a term of the group by, whether it refers to the outer query (`subSelectUsing`) or not.
Their SQL builders write such a term once, in an outer apply after the joins of the from, and the query refers to its
column wherever it writes that same node:

```sql
select _apply_1_._value_ as "organizationId", count(*) as "issues"
from issue outer apply (select (select organization_id as "result" from project where id = issue.project_id) as _value_ from dual) _apply_1_
where priority >= :0 group by _apply_1_._value_ having _apply_1_._value_ > :1 order by "organizationId"
```

The outer apply gives one row for each row of the from, with the value of the term for that row: the same rows and
groups as the term written in place. Its parameters go in the outer apply, at its place in the text.

- **Only those two SQL builders decide it**, only for a plain select with a group by and a from: their
  `buildSelectWithColumnsInfo` looks at each term before the select is written (`groupByTermsInApplyOf`). A column, the
  usual term, isn't walked; any other term is walked with the search `aggregatesOrSelects`, found where it reaches a
  select, and a term with an aggregate of the query (`aggregatesOfThisQuery`), which the group by can't have, stays as
  it is. The
  other databases accept a select in the group by and write nothing of this.
- **The state is a frame of that select**, the record `GroupByTermsInApply`, made only when it has such a term and
  kept by the SQL builder (not by `SqlBuildContext`) while the select is written, with the frame of a select around it
  (`outer`). Each term gets a name of `newGeneratedName` (`_apply_N_`). The `appendSql` and `appendConditionSql` of the two
  builders write `_apply_N_._value_` for that node (`columnOfTheTermInApply`), a condition in its value form (compared with 1, or
  the boolean of Oracle 23ai with `booleanStorage: 'boolean'`); without a frame they read one field more. So the select list, the where, the having
  and the order by that give the term again, or name its column, refer to the outer apply; so does a select inside the
  query, but one that reads itself a table the term refers to: there the term is a value of the rows of that select,
  written as it is (`termsInApplySeenFrom`).
- **The from is written without the frame of its select**: the `buildFromJoins` of the two builders knows the from of
  that select by its list of tables (`query.tablesOrViews`, the same array), writes it and then the outer applies with
  the frame of the select around, so there, and inside the outer apply, the term is written as it is. A hook in the
  base that wrote the from of a select measured 3 % slower on `build.select-joins` (PostgreSQL), so the base
  has none.
- **The same node, not an equal one, is replaced**, also under a wrapper that writes its operand as it is
  (`asOptional()`, `asRequiredInOptionalObject()`). An equal value built again is written in place, and the database
  rejects the select as before.

### The having over a derived table

What each database resolves a name to in the group by, the having and the order by is in [ALIASES.md](./ALIASES.md):
read it before changing how a column of the select is written in those clauses.

A column of the select taken from `having(columns => …)` can be used inside a select of the having
(`exists(subSelectUsing(issue).from(project).where(project.id.equals(columns.name)))`). Written there as its SQL, it can
name a column of that select (`id + $1`, the SQL of a select of one table, names the `id` of `project`), and an
aggregate of the group that reads no column (`count(*)`, an aggregate of constants or an aggregate fragment without
one) is an aggregate of that select; Oracle reads in the select list of a select inside another one any aggregate of
the columns of the outer select as one of that select; as its alias, only MySQL, MariaDB and SQLite see it there, and
MySQL and MariaDB reject the alias of an aggregate. Each of those gives other rows, without an error. So a select whose
having refers to its columns (`havingColumnNames`) and reads one of them inside a select is written, on every database,
over a derived table with its groups, and its having is the where over it:

```sql
select _grouped_1_.status as status, _grouped_1_.total as total from (select status as status, count(*) as total from issue group by status) as _grouped_1_
where _grouped_1_.total = coalesce((select _grouped_1_.total + $1 as result from project where id = $2), $3) order by status
```

An aggregate of the select written by the user inside a select of the having, not through `columns`
(`having(count(issue.id).in(subSelectUsing(issue).from(project).where(…).selectOneColumn(count(issue.id))))`), is an
aggregate of the outer select for SQL, and PostgreSQL, SQL Server, SQLite and MySQL 8.0 and later read it so. Oracle
reads it in the select list of a select inside another one as an aggregate of that select, and MariaDB and MySQL before
8.0 (where it is the column of the select of an `in`, which they turn into a condition of that select) too: other rows,
without an error (raw SQL on Oracle 21 and 23, MariaDB 10.3 to 13.0, MySQL 5.7). On those
(`supportAggregateOfTheOuterSelectInASelect()` false) such a select is written over the derived table too, where that
aggregate is a column:

```sql
select _grouped_1_."status" as "status", _grouped_1_."issues" as "issues" from (select status as "status", count(id) as "issues" from issue group by status) _grouped_1_
where _grouped_1_."issues" in (select _grouped_1_."issues" as "result" from project where id < :0) order by "status"
```

- **The decision** (`needsHavingOverADerivedTable`, before the select list is written) is a walk of the having with
  `isAllowed(this, 'notAllowedInsideASelect')`: a select walks its inside with `'notAllowed'`, where a reference to a
  column of the select answers false. Any reference inside a select
  counts, also one to a column of a select inside it, which only writes the derived table where it wasn't needed; a
  disallowed value answers false too, and its error is given when the having is written. On the databases above, also
  `hasAnAggregateOfTheSelectInsideASelect`, a walk with `registerRequiredColumn` and
  `'aggregatesOfTheSelectInsideASelect'`, which registers in `aggregatesOfTheSelectFound()` only the aggregates inside a
  select that read some table, and only tables that select refers to outside it: it starts with no table and each
  select takes all of its `outerTablesOrViews` (`'aggregatesOfTheSelectInsideThisSelect'`), so a having without a
  select that refers to the outer query makes no set, and what it fills is kept by the SQL builder. On MariaDB and
  MySQL before 8.0 any such aggregate counts, also one that isn't the column of the select of an `in`, which only
  writes the derived table where it wasn't needed. A select read as an aggregated array is written so inside the
  select that wraps it (`_array_N_`), and SQL Server's select of the values of an array (`for json path`) converts its
  values over the derived table; the list of the aggregate of an array without that wrapper, the distinct values of an
  aggregated array, and a select with a column without a name are not written so.
- **The derived table** is the select with its columns, its from, its where and its group by (and `customWindow`), and
  the values it gives after them, each in `values` with its name over it in `valueNames`: each value source of the
  order by that isn't a column of the select (`_value_N_`, ordered over it by that name); each aggregate of the select in
  the having, registered by the walk of `registerRequiredColumn` with `'havingOverADerivedTable'` (outside
  the selects of the having any aggregate; inside one, an aggregate that reads some table, and only tables of the
  select, `registerAggregateOfTheSelect` of `nodes/ValueSourceNode.ts`): the column of the select or the value of its
  own of the same aggregate when there is one (`isTheSameAggregateAs` of the node: the same function of the same
  value), a `_value_N_` otherwise; and each column of the tables of the select that the having reads outside its aggregates
  (`_<table>__<column>_`, the same walk, which leaves the references and the aggregates out). The select over it writes
  its columns (converted there when it is the outermost query, `resultConversionWrapperAlias` for the order by of a
  converted column), `afterSelectKeyword`, the distinct and `beforeColumns`; the order by, the limit and `afterQuery`
  go around, as on any select.
- **Over the derived table** the reference to a column of the select is its column (`selectColumnOverTheDerivedTable`,
  also from a select inside the where whose own having is written over another derived table: `outer`), an aggregate
  the derived table gives is its column (`aggregateOverTheDerivedTable`, asked by the node of an aggregate function and
  of an aggregate fragment when it is written, by the node itself, so an aggregate written again elsewhere, like a
  `count(*)` of a select of the having, stays its own). Inside a select of the having (`writingInsideASelect`, set by
  `buildInlineSelect` while the derived table is in the context) only the aggregates the walk found there are
  (`aggregatesInsideASelect`): the same object, given in the having or in the order by, is there an aggregate of that
  select unless it reads some table and only tables of the outer one (a `count(*)` is one of that select). And a
  column of the tables of the select is written through `fakeNamesOf` (`_grouped_1_._issue__status_`), also inside a select of the having that refers to it (a select narrows
  `fakeNamesOf` to its `outerTablesOrViews`, so its own tables keep their names).
- **A column of the select with such an aggregate** (in the select list, not in the having): on the same databases
  (`supportAggregateOfTheOuterSelectInASelect()` false) each column of a plain select that isn't a column of a table
  is walked (`columnsWithAnAggregateOfTheSelectInsideASelect`): first `contains` with
  `aggregatesAlsoInsideSelects`, which stops at the first aggregate, also one inside a select, then, only there, the
  walk of the having. A select
  without a group by nor a having that has a column of its tables isn't walked: an aggregate of it inside a select would
  make the query invalid, not give other rows (measured: the walk of every column made `build.oracle-select-joins` 3 %
  slower). The ones with an aggregate of the select inside a select are
  written over the derived table, not in it (`columnsOverIt`): the other columns are columns of the derived table, and
  what it gives for those (their aggregates, the columns of the tables they read outside them) is decided before the
  select is written (`appendColumnsOfTheSelectOverItsDerivedTable`), because they come first in the text with their
  parameters; the derived table then writes it (`valuesToWrite`, `requiredColumns`). A having, if there is one, is the
  where over it. A value of the order by that isn't a column of the select is walked the same way (an entry that is a
  name or a column of a table isn't) and, with such an aggregate, is in `columnsOverIt` too: it is written over the
  derived table, in its order by.
- **What it doesn't give**: a select correlated with an outer query is written over a derived table that refers to the
  outer query, which MariaDB and MySQL before 8.0.14 don't accept (unknown column), in
  [`test/LIMITATIONS.md`](../../test/LIMITATIONS.md).

### The order by and its wrappers

An entry of the order by is a name of a column of the select, a value source, or a raw fragment. A bare alias works on
every database. The difficulty is an alias **inside an expression** (`lower(alias)`, `alias collate x`, the
`alias is null` that emulates `nulls last`):

- PostgreSQL and SQL Server resolve a name inside an expression of the order by against the columns of the from,
  never an alias; MariaDB, MySQL and SQLite take a column of the from with the same name before the alias. Their
  `supportOrderByColumnAliasInExpression()` is `false`, and `appendOrderByColumnForExpression` writes the column as
  the select list writes it. When the column's SQL has parameters (`getOrderBySelectColumnWithParams`),
  `appendOrderBySelectColumnWithParams` repeats that SQL with the same parameters, except on MariaDB and MySQL, which
  write it again with new ones. Oracle keeps the alias (`true`, the default).
- MariaDB, MySQL and SQL Server have no `nulls first/last`, nor SQLite before 3.30 (`supportOrderByNullsFirstLast()`):
  the order is emulated with a term before the column (`<col> is null`; `iif(<col> is null, 1, 0)` on SQL Server).
- An insensitive order writes `lower(...)`, or `... collate <insensitiveCollation>`, or nothing when
  `insensitiveCollation` is `''`. SQL Server rejects a `collate` on a `uniqueidentifier`:
  `appendInsensitiveOrderByCollateReceiver` converts it to `nvarchar(36)` first.

The order by is written over a select that wraps the query (`select * from (<query>) _sorted_N_ order by ...`) when no way of
writing it on the query itself is right:

- **A compound select** can only order by its columns on the strict databases. It is wrapped
  (`needsCompoundOrderByWrap`) when the order by has an insensitive term written as a function
  (`supportFunctionInCompoundOrderBy`: only MariaDB and MySQL accept one) or as a `collate`
  (`supportCollateInCompoundOrderBy`: MariaDB, MySQL, SQLite), a value source or a raw fragment with parameters (not
  on MariaDB and MySQL; a raw fragment without parameters is the user's own term, such as `1`, and stays), a nulls
  emulation (SQL Server, SQLite before 3.30), a zoned date and time kept as text, the text of a uuid (SQL Server), or
  (SQLite) an exact decimal. The
  compound inside the wrapper is written as it is.
- **A distinct select** whose order by names a converted result column (see below) whose conversion doesn't order like
  the value (`needsSelectOrderByWrap`): the order by works on the values, the wrapper converts them.
- **A distinct select on a database that orders it only by the expressions it selects**
  (`distinctOrdersOnlyBySelectedExpressions`: SQL Server, error 145; PostgreSQL) whose order by wraps a column of the
  select in an expression (`isOrderByTermInExpression`: the text of a uuid written as a text, an insensitive term, the
  null check of the nulls emulation), when every entry is a column of the select, by its name or as the same value
  source (or the `asString()` of the same uuid); otherwise it is written as before. Over the wrapper an entry that is a
  value source of the select is written as its column (`appendOrderByEntry`). This wrapper is also written inside
  the wrapper of an aggregated array.
- **MySQL**: an order by of a column of the select that is a term of the group by (by its name or given again as the
  same value source), used inside an expression (the emulation of nulls, an insensitive order), where MySQL doesn't take
  what the order by writes as the grouped one (1055, `MySqlSqlBuilder.needsSelectOrderByWrap`): a column grouped by its
  position (its SQL has parameters, or a select), or a grouped expression that reads a column not grouped as it is
  (`upper(status)` with `group by upper(status)`; [ALIASES.md](./ALIASES.md)). An order by with an entry that isn't a
  column of the select (an aggregate, a raw fragment), which the wrapper can't see, isn't wrapped.

On the wrapper, `orderByOnWrapper` is `true`: a name is a column of the wrapper, so it is written as a bare alias.

**Oracle orders a compound select by position** (`order by 2`), not by alias, unless a customization adds columns
(they move every position) or the order by is written over a wrapper (`OracleSqlBuilder.appendOrderByColumnAlias`,
with `queryColumnPosition` of [`queryColumns.ts`](../tables/queryColumns.ts)).

### Limit, offset and the order by of a subquery

The base writes the standard `offset N rows fetch next M rows only` (Oracle, SQL Server); PostgreSQL, SQLite, MariaDB
and MySQL write `limit … offset …` (SQLite, MariaDB and MySQL need a limit before an offset: `limit 2147483647`).

Two hooks of the base handle the rest:

- `supportFetchWithoutOffset()`: SQL Server requires an `offset` before `fetch next`, so `offset 0 rows` is written.
- `needsOffsetToOrderSubquery()`: an order by in a query that isn't the root needs a row-limiting clause, so a no-op
  `offset 0 rows` is written. Oracle gives ORA-00907 for a bare order by in a subquery of an expression (a scalar
  subquery, the list of an `in`); it accepts one in a derived table or a `with`, where the offset is written all the
  same. SQL Server rejects an order by in a derived table, a subquery or a CTE without top, offset or for xml
  (error 1033). Both answer `true`; the measures are in
  [`test/ENGINE_SUPPORT.md`](../../test/ENGINE_SUPPORT.md#oracle-and-sql-server-reject-an-order-by-in-a-subquery-without-a-row-limiting-clause).

MariaDB and MySQL ignore the order by of a derived table without a limit too: inside the wrapper of an aggregated
array they write `limit 2147483647`. SQL Server also adds `order by <position of the primary key, or 1>` to a select
with a limit or an offset and no order by.

### The aliases of the result columns

The columns of the result of the outermost query are declared before the query is written (`declareResultColumns`):
each one goes through `addResultColumn` of the query runner, which gives its alias (see
[queryRunners, "The columns of the result"](../queryRunners/README.md#the-columns-of-the-result)). That alias is written
only where the outermost query names a column of its result, after the `with`s and outside the wrapper of an
aggregated array: the lists of columns of the outermost query, written in the order of the declaration, take it by
index (`appendResultColumnAlias(index, name)`, `resultColumnAliasAt`: the select list and the arms of a compound select
that is the outermost query, a returning or an output clause, the select that wraps the query to convert its columns,
SQLite's wrapper of a compound with exact decimals), and the few references by name to a column of the outermost query
look it up (`appendResultColumnAliasOf(name)`, `resultColumnAliasOf`: its order by, the column of the distinct values
of an aggregated array). A reference to a column of a select uses the alias its list wrote, kept in the `SelectColumnSql` of the
column (`alias`): the order by of a plain select (an arm written apart too, and a converted column by its inner alias)
and the having of MySQL and MariaDB, also from a subquery of the having. The order by of a compound inside the compound,
which has no list of its own, uses the aliases of the result when its select writes them (`namesResultColumns`). Every other alias, a select inside the query too (a subquery, the select of an
`insert … select`, a `with`, the inner alias `_raw_<name>_` of the conversion wrapper), is written by
`appendColumnAlias` with the rule of the SQL builder, which is also the one of `resultColumnAlias`, the alias the
runners of the library return: a query of the library writes the same SQL whoever writes its aliases, and a query
runner that keeps its contract (the key of the row stays the name) gives an alias that names the same column as the
rule of the library
([`ResultColumnAliases.test.ts`](../../test/runners/general/ResultColumnAliases.test.ts)).

### The conversion of the result columns

A column of the outermost query (or of the returning of a mutation) leaves the database through
`appendResultColumnProjection`: the `transformProjection` of its type adapter or of the connection, which may wrap
its SQL. The conversion is written in the select list, except where the query compares or orders the column: the
group by, the having and the order by use the column's own SQL. When that is not enough, the query is wrapped and the
wrapper converts:

- a compound select whose converted column doesn't compare like the value across arms, or whose order by names a
  converted column that doesn't order like the value (`needsResultConversionWrap`): the arms are written with
  `resultConversionDeferred`, and the wrapper converts;
- a distinct select whose converted column doesn't compare like the value, or whose order by names one that doesn't
  order like it (`needsDistinctConversionWrap`);
- a select whose order by is written over a wrapper anyway (`needsSelectOrderByWrap`).

In a plain select without distinct, an order by that names such a column writes the column's own SQL, not its alias.

How a conversion compares (`'value'`, `'columnEquality'`, `'none'`) is what its `transformProjection` says in its
context (`projectionComparison`). When a customization adds columns, the wrapper passes on `wrapper.*` and the
converted columns get the inner alias `_raw_<name>_` (`resultConversionWithAllColumns`).

### Compound selects

`buildCompoundCore` writes `<first arm> <operator> <second arm>`. The operators compose as the code reads, left to
right: `a.union(b).intersect(c)` is `(a union b) intersect c` everywhere. The SQL makes that explicit
(`compoundOperandNeedsGrouping`): a compound second operand is always grouped; a compound first operand is grouped
when `intersect` follows another operator on a database where `intersect` has precedence
(`compoundIntersectHasPrecedence`: `true` by default, `false` on Oracle and SQLite, which read a chain from left to
right). An arm is also grouped when it orders, limits or offsets.

How an arm is grouped (`wrapCompoundArm`; MariaDB and MySQL override `buildSelectWithColumnsInfoForCompound`
instead):

| Database | An arm that must be read apart |
|---|---|
| PostgreSQL (the base) | `(<arm>)` |
| MariaDB, MySQL | `(<arm>)`; an operand that is itself a compound: `select * from (<arm>) as _compound_N_` (MySQL 5.7 and MariaDB 10.3 don't accept a compound in parentheses as an operand) |
| Oracle, SQLite | `select * from (<arm>)` |
| SQL Server | `select * from (<arm>) _compound_N_` |

`except` and `minus` are the same operator: the keyword is `exceptKeyword`, `except` except on Oracle (`minus`).
MariaDB writes `except` too: it reads `minus` only with `sql_mode=ORACLE`, a mode the library doesn't support (the
header of [`mariaDBReservedWords.ts`](./mySqlMariaDB/mariaDBReservedWords.ts), measured on the engines).
SQL Server and MariaDB with a native uuid (10.7+, `uuidStrategy` `'uuid'`) answer `uuidTextKeepsTheUuidType()`: the
text of a uuid in a column whose other arm has another text is converted to a text (`uuidTextsAsText`), because the
database gives the column the type of the uuid (see [The text of a uuid in a comparison](#the-text-of-a-uuid-in-a-comparison)). SQLite
rewrites a duplicate-removing compound of exact decimals so that `1.5` and `1.50` are one row
(`SqliteSqlBuilder.buildCompoundCore`).

### `with`

`buildWith` writes the `with`s of the outermost query once (`withGenerated`); an inline select then writes only the
ones with external dependencies (`generateExternalWith`).

MySQL evaluates a recursive `with` that refers to a query two levels up (in the `in` of a subquery, or inside the
derived table that wraps an ordered aggregated array) only once, for the first row of that query, and gives those rows
for every row, without an error; written one level below the query it refers to, it is evaluated for each row (raw SQL
on 8.0.46 and 26.10.0). So on MySQL (`writesRecursiveWithsNearTheQueryTheyReferTo()`, from 8.0) such a `with` goes up:

- **The withs of each select carry it.** A select used as a value brings to the select that holds it a recursive `with`
  that refers to the outer query, with the `with`s it reads (`addInlineQueryWiths` of the nodes), up to the outermost
  query; the other `with`s that refer to the outer query stay inside the select that reads them, as on every database.
- **The highest select that can write it does.** `buildWith` of `MySqlSqlBuilder` writes a `with` that refers to the
  outer query only in a select whose outer tables are all the ones it refers to (never in the outermost query), and
  not again where a select around already wrote it: the `with`s written by the selects around the one being written,
  when one of them is recursive, are a frame kept by the SQL builder (`withsWrittenAbove`, not a field of
  `SqlBuildContext`), restored at the end of each correlated inline select. A recursive `with` that refers to tables of
  the select right above it stays where it is read.
- **The `with` of an aggregated array** whose select reads a recursive `with` that refers to the outer query goes
  before its wrapper (`appendAggregateArrayWrapperBegin`), not inside the derived table.

The other databases and the queries without such a `with` write as before: the cost on MySQL is a look at the
`hasExternalDependencies` of each `with` a select writes. A `with` is written `name [(columns)] as (<select>)`, with
`recursive` where the database wants it (not on Oracle nor SQL Server); values are `name(columns) as (values (...),
...)`: MySQL needs `row(...)` for each row, PostgreSQL types each value, Oracle before 23.4 writes
`select ... from dual union all ...`, MariaDB with Bun SQL, which loses the parameters inside `values`
(`losesTheParamsOfValues` of the query runner), `select ... union all ...`, SQL Server `name as (select * from (values ...) as name(columns))`. MySQL before
8.0 has no `with`: each one is written inline as a derived table where it is used, with the name of the `with` as its
alias (`appendTableOrViewNoAliasForFrom`, which `rawFragmentTableAlias` also gives to a customized `with`), and a
recursive one or `values` is `UNSUPPORTED_QUERY`. MariaDB before 12.3 has no `with` before an update or a delete, and
writes it inline there too (`writesWithsInline`, with the `values` as a select of each row).

MariaDB, MySQL and Oracle answer `usesInsertSupportWith()` with `false` (on MariaDB and MySQL a leading
`with … insert into` is a syntax error): the `with` is written by the select of the insert.

### Aggregated arrays

An inline select used as an aggregated array (`asInlineAggregatedArrayValue`) is written as the JSON aggregate over
its rows: `json_agg` and `json_build_object` (PostgreSQL; `jsonb_build_object` with `distinct`, since `json` has no
equality), `json_arrayagg` and `json_object` (MariaDB, MySQL, Oracle with ` value ` between key and value),
`json_group_array` and `json_object` (SQLite). SQL Server writes a plain select of objects as the select itself with
`for json path`; the other forms use `json_arrayagg` from SQL Server 17 (without distinct), and otherwise the JSON
text built with `string_agg`.

When the aggregate can't go around the select's own clauses, the select is wrapped
(`select <aggregate of _array_N_.col> from (<select>) _array_N_`, `needsAggregateArrayWrapper`): a compound, a distinct, a group
by, a having, a select of aggregates (unless it gives one row as it is: then the array of one value,
`isAggregateArrayOfOneRow`), and an order by or a limit where the aggregate can't take them (only MariaDB writes them
inside the aggregate: `supportOrderByWhenAggregateArray`, `supportLimitWhenAggregateArray`). A value inside the JSON
is converted by `appendAggregatedArrayValueProjection` (the connection converts a double on SQLite and SQL Server,
whose JSON keeps fewer digits than a double needs: [the contract, Reading](../queryRunners/CONTRACT.md#reading)); the outermost aggregated array is finalized to text on
PostgreSQL, MariaDB and MySQL (`finalizeAggregatedArrayResult`, called by `appendColumnValue`), whose drivers parse a
JSON column and round big integers, so the library reads the text without loss. Only the outermost one: a nested
aggregated array is inside the JSON of its parent and stays an array. Oracle, SQL Server and SQLite give it as text
already.

## Insert, update, delete

### Insert

`buildInsert` (one row), `buildInsertMultiple`, `buildInsertFromSelect` and `buildInsertDefaultValues` share the
start (`buildInsertStart`: customization, `with`, `insert … into <table>`) and the end (`buildInsertEnd`: on conflict,
returning, customization). A shape (`shape`) maps the properties of the values to columns; a property that isn't a
column of the table is skipped. A column with a sequence that the insert doesn't set gets `nextSequenceValue`.

**`nextSequenceValue` must not write parameters.** In a multi-row insert, the SQL of the sequences that no row sets
is computed once (`appendInsertSequenceColumns(..., true, ...)`) and repeated in every row: a parameter would be
pushed once and placed many times. Each dialect writes it as text (`nextval('<seq>')`, `next value for <seq>`,
`nextval(<seq>)`, `<seq>.nextval`).

Oracle writes a multi-row insert as a PL/SQL block (`begin insert …; insert …; end;`) and records the count of rows
for the runner (`setForcedAffectedRowCount`): the driver gives no count of rows for a PL/SQL block, and the block
inserts one row per value (Oracle has no on conflict). Only an insert without returning reads it; with returning, the
count is the rows returned.

In an insert from a select (`buildInsertFromSelect`), the sequences the select doesn't give are added to the
`columns` of the data of the select while it is written and removed in a `finally`: the builder changes, for that
time, an object of the query.

The on conflict:

| Database | Shape |
|---|---|
| PostgreSQL, SQLite (the base) | `on conflict [(cols) [where …]] [on constraint …] do nothing \| do update set … [where …]`; the row proposed is `excluded.` |
| MariaDB, MySQL | `insert ignore` for do nothing; `on duplicate key update …` for the update; the row proposed is `values(col)`, `value(col)` on MariaDB 10.3.3+, `_new_.col` on MySQL 8.0.19+ (row alias `as _new_`; for an insert from a select, the select becomes a derived table `_new_` only when the update reads that row) |

A `do update set` whose assignments all resolved to nothing (every value dropped by `ignoreAnySetWithNoValue()` or a
`*IfValue`, or no property that is a column) becomes `do nothing` / `insert ignore`, keeping the conflict target and
without the where of the update: an empty set is a syntax error, and dropping the clause would make the insert fail on
the conflict (`isInsertOnConflictUpdateSetEmpty`). The assignments are resolved
(`resolveInsertOnConflictUpdateSetColumns`, with the shape) without writing SQL, so that can be asked first.

Returning: the base writes ` returning …`; SQL Server writes ` output inserted.…` after the columns; Oracle writes
` returning … into <out binds>`; MySQL writes none. MariaDB before 10.5 and SQLite before 3.35 don't write the
returning of the id of a single-row insert (`containsInsertReturningClause` is `false`, and the runner reads the id of
the inserted row); any other returning is written as asked.

### Update

`buildUpdate` writes `update <table> set …`, the from or joins, the where (a missing where is `MISSING_WHERE` unless
allowed) and the returning. MariaDB and MySQL write the other tables after the target (`buildAfterUpdateTable`), the
others `from …`.

**The order of the assignments on MariaDB and MySQL.** Every other database computes each value of the set with the row
as it was before the update; MariaDB and MySQL compute them from left to right, and each one reads the value an earlier
assignment already wrote (with several tables, in no order MySQL promises). `updateSetPropertiesInOrder` (and the same
analysis for `on duplicate key update`, `analyzeAssignments`) reorders the assignments when that is enough (one table,
no cycle: one that reads a column goes before the one that writes it, the SQL otherwise the same); otherwise (a cycle
such as `set a = b, b = a`, or several tables) the columns involved are read with their value
before the update through a subquery correlated by the primary key (`updateOldRowColumns`,
`appendUpdateOldRowColumn`). Nothing changes with `useSimultaneousAssignment` (MariaDB's `SIMULTANEOUS_ASSIGNMENT`).
When it can't be done (no primary key; an update with returning, which MariaDB answers without its rows; in
`on duplicate key update`, MySQL and MariaDB before 10.5, `supportOldRowReadInOnDuplicateKeyUpdate`) it is
`UNSUPPORTED_QUERY`.

**The old values of an update** (`oldValues()`, a table whose alias is `_old_`):

| Database | How the returning reads the value before the update |
|---|---|
| PostgreSQL 18+ | `old.<col>` |
| PostgreSQL before 18 (the base, `usesUpdateOldValueInFrom()`) | The target is aliased `_new_`, and the from is a subquery `(select _old_.*, <other columns as _<alias or name of their table>__<col>_> from <table> as _old_, <other tables> where … for no key update of _old_) as _old_`, joined to the target by its primary key (`NO_PRIMARY_KEY_FOUND` without one; `for update of _old_` when the set writes the key); the columns of the other tables are read from it (`fakeNamesOf`) |
| SQL Server | `deleted.<col>` in the `output` |
| MariaDB 13.0.1+ | `old_value(<col>)` |

MySQL, Oracle and SQLite don't offer `oldValues()` (a compile error on their connections), so the base path isn't
reached there, though SQLite overrides `appendUpdateOldValueForUpdate` to write no lock.

### Delete

`buildDelete` writes `delete from <table>`, the other tables (`using …` by default; `from …` on SQL Server; MariaDB and
MySQL `using <table>, …`), the where and the returning (or SQL Server's `output deleted.…`).

## The other files

**[`temporalSql.ts`](./temporalSql.ts)**: functions without state and types for the SQL of the temporal operations,
imported by the base and the dialects: `groupedSql` (a part of a duration of fields of the query between parentheses,
where it is an operation, which the fields say, `durationOfFieldsPartIsAnOperation`: the library doesn't read the SQL
of the part) and `negatedSql` (a minus before SQL that never starts with one, so never `--`: a part writes a negative
number between parentheses, and `negatedIntervalSql` wraps an operand that is a negation, by its node), the
nanoseconds of the fields of a duration (their names, in order, are `durationFieldNames` of
`nodes/durationOfFields.ts`), the operand `ZonedTextInstantOperand` (a `SqlPart`) (the instant of a zoned date and time
kept as text), the shapes of a difference, `constOperandOf` (the node of an operand that is a const), and
`operationOptionOf` and `operationValueOf`, which read the option and the first value of an operation reached by its
name (see below), today all temporal. The temporal hooks themselves are methods of `AbstractSqlBuilder` (`addDuration`,
`until`, `zoned…`, `duration…`) overridden per dialect. What the values mean, and the rules on zones, are in
[CONTRACT.md § 7](../queryRunners/CONTRACT.md#7-dates-and-times).

A conversion between a data type read as a `Date` and a Temporal one (`toPlainDate`, `toLocalDateTime`, ...; the
hooks `toTemporalValue` and `toDateValue`, the SQL as it is in every dialect) gives what the same column gives
declared with the other data type. So it adds no cast that changes the value: a SQL Server `datetime` keeps its steps
of 1/300 s (`.007`), and a cast to `datetimeoffset(7)` there would give another value than the column.

### An empty text as an operand

An empty text known when the query is built (`''`, or a constant whose value is `''`:
`isEmptyTextKnownWhenTheQueryIsBuilt`) as an operand of a text operation is written as what it means, whatever
`allowEmptyString` says: without it the connection sends an empty text as null, and the operation would give null
where JavaScript gives a text. It costs one comparison per operand of these operations only.

- **`concat`, `concatIgnoringNull`**: the literal `''` takes the place of the operand (`t || ''`, `concat(t, '')`,
  `t + ''`), not dropped, so the conversion of the other operand stays (the text of a uuid on SQL Server). Oracle
  drops it instead: `''` is null there, and `concat_strict(t, '')` or the null check of the `case` would make it null.
  `concat` of `OracleSqlBuilder` writes the other operand alone; in a chain, `concatChainDropsValue` drops a value
  `''` and `concatChainSql` skips a receiver `''`. Its `concatIgnoringNull` writes `''` with the native `||`.
- **The affix predicates** (`contains`, `startsWith`, `endsWith`, their `not` and `Insensitive` forms):
  `likeAnyText` writes `<receiver> like '%'` (`not like '%'`), true for every text and null for a null one, with no
  escape, `lower`, `ilike` nor `collate`. The base predicates check it first; the insensitive ones then call
  `…InsensitiveText`, the hook a dialect overrides (MariaDB and MySQL, SQL Server). So the null emulation of Oracle's
  affix patterns never sees an empty text.
- **`replaceAll`, `replaceAllInsensitive`**: an empty replacement is the literal `''` (`appendReplaceOperand`,
  `escapeRegexpReplacement`, whose dialect part is `escapeRegexpReplacementText`). An empty text to look for: below.

A comparison with null is not a text operation: there an empty text known when the query is built is what the
connection sends, null without `allowEmptyString` (`isNullWhenSent`), and on Oracle always, where an empty text is
null; the conversion of its position decides it (`emptyTextSent`): a type adapter that sends an empty text as another
value makes it that value. It decides `isNull` and `isNotNull` of a constant, settled while the query is built, and the null check of the
`is` and `isNot` of SQL Server, so they give the rows of `is not distinct from` on the other databases. The conversion
runs while the SQL is built: a type adapter that throws for an empty text throws when the SQL of
`const('').isNull()` is built, and the query isn't sent.

### `replaceAll` with an empty text to look for

`replaceAll` and `replaceAllInsensitive` give what `String.prototype.replaceAll` gives: with an empty text to look for
(`'aBcb'.replaceAll('', 'X')` is `'XaXBXcXbX'`), the replacement at every position, also at the start and at the end.
The `replace` of every database gives the text as it is, so the base (`replaceAllOrEmptyFind`) writes another way.
The dialect writes the replace itself in `replaceText` and `replaceTextInsensitive`.

- An empty text known when the query is built writes only `replaceAllEmptyFind`, whatever `allowEmptyString` says;
  where the database has no way (`supportReplaceAllEmptyFind` false) it is rejected (`UNSUPPORTED_QUERY`): its
  `replace` gives the text as it is.
- A text to look for computed by the query (a column, an expression; not a constant, whose value is known), on a
  connection with `allowEmptyString`, writes `case when <emptyTextCondition> then <replaceAllEmptyFind> else
  <replace> end`. A text that isn't empty, a constant too, writes the replace alone.
- `replaceAllEmptyFind` per database: PostgreSQL `regexp_replace(t, '', r, 'g')`; MariaDB and MySQL
  `concat(r, regexp_replace(t, '(?s)(.)', concat('<group 1>', r)))`, because MySQL rejects an empty pattern and MariaDB
  skips empty matches (and `(?:)` on MySQL gives `''` for an empty text, where JavaScript gives `r`); Oracle
  `regexp_replace(t, '()', r)`; SQL Server 2025 `regexp_replace(t, '(?:)', r)` (an empty pattern gives the text);
  SQLite `tsq_ci_replace(t, '', r)` with the functions of the library, a recursive query without them (below). The replacement goes through
  `escapeRegexpReplacement`, so it stays literal.
- `emptyTextCondition` doesn't compare with `''`: on MariaDB, MySQL (a `PAD SPACE` collation) and SQL Server `' ' = ''`
  is true. It is `char_length(x) = 0` on MariaDB and MySQL, `datalength(x) = 0` on SQL Server, `x = ''` on PostgreSQL
  and `length(x) = 0` on SQLite. Oracle has none: an empty text is null there, so a value of the query can't be told
  from null and writes the replace.
- Where the insensitive replace already gives the result for a text of the query
  (`replaceTextInsensitivePutsEmptyFind`: PostgreSQL's `regexp_replace(..., 'gi')`, SQLite's `tsq_ci_replace`), it is
  written as it is.
- `supportReplaceAllEmptyFind` is false where there is no way: MySQL before 8.0 and SQL Server before 2025, without
  `regexp_replace`. A text to look for of the query that is empty writes the `replace` there (its value isn't known).
- MySQL gives a parameter without a value the character set binary, and the `replace` that escapes a text of the query
  for `regexp_replace` then gives a binary text, which `regexp_replace` rejects (`Character set … cannot be used in
  conjunction with 'binary'`). `appendRegexpTextToEscape` writes such a parameter in `concat('', ?)`, which takes the
  character set of the text and keeps the collation of the other operands; a `cast(? as char)` takes the collation of
  the connection, and a column with another one fails (`Illegal mix of collations`).

### The names the library writes

Every name of a table, a derived table, a `with` or a column that the library adds to a query starts and ends with an
underscore and says what it is for: `_old_`, or, when the query may have several, with the number of one counter for
the whole query, `_sorted_2_`. They are made only in [`tables/generatedNames.ts`](../tables/generatedNames.ts), whose
type `GeneratedNameRole` lists the words: a fixed one with `generatedName(role)`, a numbered one with
`newGeneratedName(role, context)` of the SQL builder, which also quote it where the database needs it (Oracle takes
no name that starts with an underscore without quotes). So the user knows which names not to use
([`docs/queries/select.md`](../../docs/queries/select.md)), and a name of the user is never renamed nor looked for.
`tsq_` is only for the functions of the library in the database. The exceptions are `result`, the column of a
`selectOneColumn`, which is API, and the names the databases give (`excluded`, `old`, `inserted`, `deleted`). The test
`GeneratedNames` rejects one written by hand.

### SQLite: a replace without the functions of the library

SQLite's `replace` distinguishes the case and leaves a text as it is for an empty text to look for. Without
`tsq_ci_replace`, `replaceAllInsensitive` and the empty text to look for are a recursive query in parenthesis, which
replaces one match (or puts the replacement before one character) in each step:

```sql
(with recursive _replaced_1_(_text_, _find_, _replacement_, _result_) as (select <text>, <find>, <replacement>, '' union all
  select substr(_text_, instr(lower(_text_), lower(_find_)) + length(_find_)), _find_, _replacement_,
    _result_ || substr(_text_, 1, instr(lower(_text_), lower(_find_)) - 1) || _replacement_
  from _replaced_1_ where instr(lower(_text_), lower(_find_)) > 0)
 select _result_ || _text_ from _replaced_1_ where instr(lower(_text_), lower(_find_)) = 0)
```

- **The operands are all in the first select, which has no from**, each one once: a column written without its table
  can't be taken by a column of the recursive query, and it is valid wherever a value is (an aggregate of the outer
  select, a group by, a set, a returning, the select of another recursive query), one inside another too.
- A text to look for of the query that can be empty stops at once (`f <> ''`), so it gives the text as it is; with
  `allowEmptyString` the `case when` above never writes it for an empty one. A replacement of the query that can be
  null adds `|| substr(r, 1, 0)` to the result, null without any match too, as `replace`.
- It folds what `lower` folds (ASCII), as the other insensitive operations do there.

### The text of a uuid in a comparison

The text of a uuid (`asString()`, `UuidTextType`) writes no conversion: its SQL is the uuid. Where the database keeps
that type (`uuidTextKeepsTheUuidType()`: SQL Server's `uniqueidentifier`, MariaDB 10.7+ with `uuidStrategy` `'uuid'`)
a comparison with a text converts that text to a uuid: SQL Server fails for a text that isn't a uuid (`Conversion
failed when converting from a character string to uniqueidentifier`), MariaDB makes it NULL and gives the wrong rows
without an error (`notEquals('abc')` finds none). And SQL Server orders a `uniqueidentifier` by its last bytes first,
not as its text.

So `uuidTextComparedAsText` decides, at the start of `equals`, `notEquals`, `inList`, `notInList`, `lessThan`,
`greaterThan`, `lessOrEqual`, `greaterOrEqual`, `between`, `notBetween`, the `is` and `isNot` of MariaDB (SQL
Server's call `equals`), and the branches of `equalsInsensitive` and `notEqualsInsensitive` that compare without
`lower` (with a collation, only the receiver: on MariaDB the `collate` after the other operand makes a text of it, a
native UUID too; SQL Server's override converts both, as it is, the case doesn't matter there), whether the text of the uuid is written as a text (`appendUuidTextAsText`: `lower(convert(nvarchar(36), u))`,
`cast(u as char(36))`), through the operand `UuidTextAsTextOperand` (a `SqlPart`):

- An order (`<`, `between`, ...) always: the order of the texts is the one of every database.
- An equality only when the other operand may not be a uuid (`isUuidOperand`): a text written in the query in the
  form of a uuid (`xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`, in any case; another form the database accepts as a uuid,
  with braces or without hyphens, isn't the text of the uuid), a null, a uuid or the text of another uuid, a list
  of them, or a select of one column that is one of them in every arm, compares the uuids: the same rows (the equality of two uuids ignores the case, as the collation of the
  database does by default), and the column is read by its index.
- The text of a uuid on the other side of a text that isn't one (`title.equals(u.asString())`) is converted too.

`like` and the affix predicates are left as they are: they accept the uuid and compare its text.

On MariaDB with a native uuid, `valueWhenNull`, `nullIfValue`, `min` and `max` write each text of a uuid as a char
(`cast(u as char(36))`): their result is a text, and a UUID neither orders as its text (MariaDB orders a uuid v1 by its
time) nor compares with another text. The text of a constant uuid is its parameter, already a text: it is written as
it is, there and as a value of a fragment (`appendFragmentParam`, `appendRawFragmentParam`), the other place where the
text of a uuid is written as a char.

The `order by` of the text of a uuid writes it as a text (`appendUuidTextAsText`) where the database would order the
uuid (`isUuidTextOrderByEntry`: an `asString()` named by its column, written as an expression, or a column of a
compound that is one in every arm; not a column already converted by `uuidTextsAsText`). `appendOrderByColumnAlias`
and `appendOrderByColumnExpression` convert it once, guarded by `orderByEntryWrittenAs` (`'uuidTextAsText'`); the null
check of the `nulls first/last` emulation and the insensitive `lower(...)` / `collate` set that guard too, because they
don't need the text or already give it. On SQL Server a compound select is ordered over a wrapper
(`needsCompoundUuidTextOrderByWrap`), and so is a distinct select (see the order by and its wrappers). In a distinct
select that orders only by what it selects, an `asString()` expression that isn't ordered over a wrapper is left as it
is, because only then is it the expression of the select.

### Oracle: `concat` and null

Oracle's `||` reads a null as an empty text: `'x' || null` is `'x'`, where every other database gives null. That shows
twice: a `concat` that gives a text where its type says it can be null, and an affix predicate (`startsWith`,
`contains`, ...) over a null term that becomes `like '%'` and finds every row instead of none. `concat` and the affix
patterns are one seam on purpose: a `startsWith` that gives null while `concat` doesn't would only move the
difference. Each call picks one of three ways (per call, because the connection gives the builder its configuration
after its constructor):

- with `libraryFunctions`, the function of the library that gives null for a null operand
  (`oracleConcatFunction`, written by `concatSql`; the affix patterns nest it): it writes each operand once, and
  needs no parenthesis around it (`needsParenthesis`);
- with `ignoreNullInConcat`, the native `||`, Oracle's own meaning;
- otherwise, null is given as on the other databases: `case when <a> is null or <b> is null … then null else a || b
  || … end`, one flat `case` over the whole chain. `appendConcatNullCheck` writes the check over the operands that
  can be null when the query runs, with their params, before the ones of the value; `concatChainSql` writes the
  value with no null handling. Both walk the operands of the chain directly, descending into a `concat` operand: an
  operand that is any other operation (a concat inside `valueWhenNull`) is one leaf, with its own `case`. Without an
  operand that can be null the check is empty, no param has been pushed, and the bare `||` is written; a chain that
  already holds a null (`concatChainIsNull`) is null. The affix patterns wrap their pattern the same way
  (`poisonAffixPattern`), with the term written twice.

The `case` writes each operand that can be null twice, with its own params each time (the library never reuses a
placeholder): free for a column; the function of the library is there for an expensive operand. A `.concatIfValue()`
is a link of the chain even without a value, when only its operand goes (`concatChainDropsValue`): as a leaf, a
receiver that is a concat would come back with its own `case`, which this level then writes twice, once per branch.
`concatIgnoringNull` is the native `||` whatever the configuration: it never gives null for a null operand.

### Oracle: `replaceAll` and null

Oracle's `replace` gives the text for a null text to look for and deletes each match for a null replacement (a null
text is an empty one there). `replaceAllOrEmptyFind` of `OracleSqlBuilder` gives null as the other databases do,
unless `ignoreNullInConcat`: a null known when the query is built writes `null`; otherwise the text to look for and
the replacement that can be null when the query runs (`canBeNullWhenTheQueryRuns`: not a constant, not `''`) are
checked first, `case when <f> is null [or <r> is null] then null else <replace> end`, their params before the ones of
the replace. The receiver needs no check (`replace` of a null text is null). It isn't a function of the library, even
with `libraryFunctions`: a PL/SQL function would lose the collation forced on its operands.

### The parentheses of an operand

An operation writes each operand with `appendSqlParenthesis` (or `appendValueParenthesis`), which wraps it when its node
writes an operation of `parenthesisedOperations` (`needsParenthesis`). The list has every operation whose SQL isn't
delimited: the arithmetic, the comparisons and the predicates (`is null`, `in`, `like` and the affixes, `between`,
`not`, `not exists`: on SQLite, MySQL and MariaDB they bind at the level of `=` or looser, so `flag = priority is null`
would be `(flag = priority) is null`), `and`, `or`, `concat`, `collate`, a fragment, and each form of a dialect that
ends in an operator (`sign(x) * power(...)` of `cbrt`, `dayofweek(x) - 1`). A node that writes the SQL of another
(`asOptional`, `allowWhen`, `trueWhenNoValue`, `valueWhenNoValue`, a virtual column, a fragment that is only `${x}`)
gives the operation of that one (`operationName`), so it is wrapped as that one would be. Three more cases:

- A boolean column stored with other values (`CustomBooleanTypeAdapter`), and on Oracle without its boolean and on SQL
  Server any boolean column, is written as a condition as its comparison, `done = 'Y'`, `invoiced = 1`, without
  parentheses (`columnWritesAComparisonAsCondition`), so a `where`, an `on`, a `case when` and an `and` or `or` write
  it as it is: where its condition is an operand (`negate`, `appendConditionSqlParenthesis`, a value of a fragment) it is wrapped
  (`conditionNeedsParenthesis`, from `writesAComparisonAsCondition` of the part), and so is a fragment of only that
  column used as a value (`writesAComparison`).
- A condition written as a value with a `case` (Oracle without its boolean, SQL Server) delimits itself and isn't
  wrapped again (`writesAConditionAsACase`).
  A fragment writes each boolean as a condition, and only `booleanAsValue` of the connection, which the user calls,
  asks for the value: the library doesn't read the text around it to choose (decided by the maintainer).
- The operand of `not` is wrapped whenever it is an operation of the list, also a comparison or a predicate that binds
  tighter than `not` on every database: `not (a = b)`, as version 1 wrote it. It is a decision, not a need of the
  precedence: it reads well, and it keeps the meaning on MySQL and MariaDB with `sql_mode=HIGH_NOT_PRECEDENCE`, where
  `not a = b` is `(not a) = b`.

The library never reads the SQL already written to decide (its own or a fragment's): where the node knows, it says;
where nothing knows, the safe form is written. On PostgreSQL an instant, the one of a zoned date and time and, on a
database outside UTC, the one of a date and time without zone or of an instant is followed by `::timestamptz` (its type)
or by `at time zone`, which bind tighter than any operator (`instantToZoned`, the operand of a zoned operation, the text
of a zoned value, `postgreSqlZonedValueSql` for the argument of the parts of a date). The operand is wrapped as for any
operator, by its node (`operandNeedsParenthesis`): a column, a parameter, a call or a `case` isn't; an operation of the
list is, and so is a fragment, whatever its text; a name read from another select (a derived table, the select a
wrapper reads) is wrapped as the value it reads, an extra pair that changes nothing. `instantToZoned` writes a parameter
without the type its position would force and casts it itself (`$1::timestamptz` with every query runner). The
projection of the connection with a database outside UTC (`PostgreSqlConnection.transformProjection`) receives the SQL,
and what the node says of it in the context of the type adapters (`setProjectedSqlForm`, given by the SQL builder
of PostgreSQL only with a database outside UTC, `pgProjectedSqlForm`): a parameter of a date and time is already a
timestamptz and stays as it is (`$1::timestamptz`), any other value is cast and wrapped as an operand by its node
(`ts::timestamptz`, `(ts + …)::timestamptz`); a projection without it (a context that isn't the library's) writes the
safe form, `(<sql>)::timestamptz`. The wall clock that the offset `'prefer'` uses three times is computed once in a subquery unless it is a
column (`isComputedZonedOperand`), on PostgreSQL; on Oracle it is always a cast (`zonedWallClockOfPlain`), computed once.

### The parentheses of a value of a fragment

The text of a fragment (`fragment.sql`, `rawFragment`) is the user's, and the library doesn't read it: a value written
there as an operation (`priority + 10`, a comparison, a predicate, an `or`, another fragment; for a fragment, also a
column written as its comparison) is wrapped in parentheses (`fragmentValueNeedsParenthesis` of
`AbstractExpressionsSqlBuilder`), so `${level} * 2` is `(priority + $1) * 2` and not `priority + $1 * 2`, another value
without an error. It is wrapped wherever it is in the text, also where it stands alone, as an argument of a function or
an element of a list: `coalesce(${level}, 0)` is `coalesce((priority + $1), 0)`, and `(${level}) * 2`, where the user
already wrote the parentheses, is `((priority + $1)) * 2`. The library doesn't read the text around the value: knowing
whether a `(` or a `,` there delimits an operand would mean parsing the user's SQL (a comment, a quoted text), and an
extra pair of parentheses never changes the meaning. A whole fragment that is an operand of another operation is
wrapped by that operation (`fragment` is in `parenthesisedOperations`). A fragment inside another one, or a virtual
column made with one, is wrapped too, even when its text is a single call (`(length(title)) + (length(title))`,
`(calculateAge(birthday)) is not null`); a fragment that is only one value (`${x}`, the shape of its template, not its
text) writes that value, and is wrapped as it is. `fragment` and `rawFragment` share `appendFragmentSql`: a fragment
writes its values as conditions, a raw fragment as values (a condition written as a value with a `case` delimits
itself, `writesAConditionAsACase`).

## Invariants and traps

- **Params are pushed in the order of the text.** A placeholder is the next param. Never write a piece of SQL with
  params and then drop it, and never compute a piece once and place it twice (`nextSequenceValue`); to repeat a
  column with params, reuse its SQL only on databases whose placeholders can repeat (`appendGroupBySelectColumn`,
  `appendOrderBySelectColumnWithParams`); otherwise write it again with new params, write its position or wrap the
  query.
- **Context fields are saved and restored.** Every select resets `orderByOnWrapper`; every `build…` restores
  `safeTableOrView`, `fakeNamesOf` and the root query; `buildInlineSelect` restores `resultingOperation`.
- **The root query decides the outermost conversions.** `ensureRootQuery` sets it only when unset, so a `with`, a
  subquery or the select of an insert is never the outermost query; `isOutermostQuery` and `isCurrentRootQuery` must
  agree.
- **Same rows everywhere.** A wrapper exists to keep that (the order of compound operators, the order by of a
  subquery, the order of the assignments): don't remove one because one engine accepts the SQL without it.
- **Only the query the user asked for**: a builder writes one statement (Oracle's PL/SQL block of a multi-row insert
  is one statement). No probe, no second query to learn something.
- **Never throw to pre-empt the database**: an error here is for a query that would silently give wrong rows and has no
  correct SQL (`MISSING_RECURSIVE_CONDITION`, `MISSING_WHERE`, the assignment cases above), or a query the library
  can't write at all (`UNSUPPORTED_QUERY`).
- **The hot path**: a builder runs on every query, so CLAUDE.md, "The code the library runs on each query", applies to
  it. What a construction keeps lives in its context, not in the builder (beyond the two reused type adapter contexts
  above).
- **The escaped names, kept.** The escaped name of a column (`escapedColumnName`), of a table or view
  (`escapedTableOrViewName`, not for a generated name) and of its alias (`escapedTableOrViewAlias`) is computed once
  and kept in an array indexed by `connectionClassId` (the small id of the class of the connection, `connectionClassIdOf` in
  [sqlDataTypes](../sqlDataTypes/README.md#the-native-name-of-a-sql-data-type-kept)): what the library's `escape` gives depends
  only on the database. The array is a field of the `[impl]` of the table or view (`escapedNames`, `escapedAliases`) and
  of the node of the column (`escapedNames`). A connection whose class overrides `escape`, `isReservedKeyword` or `forceAsIdentifier`
  (the documentation invites it, and an override can depend on the instance, like its `compatibilityVersion`) keeps
  nothing: `keepsEscapedNames`, set when the connection is created, says it, and its names are escaped each time.
  A name used once (a `with`, a forced alias) is escaped each time.
- **A builder doesn't change the data it reads**, except `buildInsertFromSelect` (see "Insert"): keep its `finally`.
- **No text ends early.** Every value goes as a parameter; the text written in the SQL can't close what holds it:
  - **Identifiers.** `forceAsIdentifier` doubles the closing quote of the database inside the name (`"` on
    PostgreSQL, Oracle and SQLite, `` ` `` on MariaDB and MySQL, `]` on SQL Server: `identifierOpenQuote` /
    `identifierCloseQuote`). A name counts as already quoted (`isQuotedIdentifier`, written as it is) only when it
    is a sequence of parts separated by dots, each quoted well (the closing quote doubled inside) or without quotes,
    with at least one quoted (`"s"."T"`, `[s].[t]`, `dbo.[Order]`): only starting and ending with the quote isn't
    enough, and nothing is stuck to a quoted part (`` `a`# `` is quoted). The characters of a part without quotes are
    those its database accepts there, `unquotedNameRunPattern`: letters, marks, digits, `_`, `$` and the dots between the
    parts on MariaDB and MySQL; the same on PostgreSQL and SQLite, but a part doesn't start with `$` (a parameter, or
    on PostgreSQL a text quoted with dollars); also `#` and `@` on Oracle (`V$SESSION`, `T#1`, `t@link`) and SQL Server
    (`#temp`, `##global`, `@table`). `#` starts a comment on MariaDB and MySQL, `#` and `@` are operators on
    PostgreSQL, and `#x`, `@x`, `$x` are parameters on SQLite. A name that isn't strict (a table, a view, a `with`, a
    sequence, a function or a procedure) is written as it is when it is a sequence of those runs and parts quoted with
    any quotes the database reads as the quotes of a name, stuck together or not (`endOfQuotedNamePartOfDialect` with
    `alternativeQuotes`: Oracle's `"S"."T"@remote`; SQL Server's `"` with `QUOTED_IDENTIFIER` on; SQLite's `` ` `` and
    `[...]`, which ends at its first `]`; MariaDB and MySQL's `"` with `ANSI_QUOTES`, only without a backslash, which
    escapes inside a text without that mode; PostgreSQL's `U&"..."`, with its `UESCAPE` when it isn't a backslash).
    Anything else is quoted, without an error: the database says whether that name exists. So a name that the
    database read well keeps its SQL, and one that would have broken it is now one name.
  - **Literals.** `appendLiteralValue` (the values of a `CustomBooleanTypeAdapter`) and the keys of the objects of
    `aggregateAsArray` go through `appendUnsafeLiteralValue`, which doubles `'` and, where it escapes
    (`literalBackslash`, MariaDB and MySQL), `\`. SQL Server below 2025 writes the JSON as text: the key goes in as
    `JSON.stringify` writes it, inside that literal.
  - **Collations.** `appendCollationName` writes the name of a collation (`insensitiveCollation`, `replaceCollation`,
    `replaceInsensitiveCollation`, `.collate(...)`) as it is when it is made of the characters its database accepts
    there (`unquotedCollationName`): letters, digits, `_` and `$`, not first on SQLite, and also `#` on Oracle and
    SQL Server (every name the databases ship: `utf8mb4_bin`, `Latin1_General_CI_AS`, `BINARY_CI`, `NOCASE`), and as a
    quoted identifier otherwise, without an error (the database says whether it exists). PostgreSQL always quotes it: it folds an
    unquoted name to lower case.

## How it is tested

- **The cell matrix** ([`test/db/`](../../test/db/), [`test/DESIGN.md`](../../test/DESIGN.md)): each cell asserts the
  SQL, the params and the result of each query, per database, version and connector. The mock mode pins the SQL text;
  the real engines (`--docker`, `--wasm`, the native SQLite cells) prove the database accepts it and gives the rows. A
  change of emission shows up as a snapshot diff across the cells: read it, and run the affected cells on real engines,
  oldest and newest tier. The files are named by topic: `select.compound*`, `select.order-by*`,
  `select.order-by-limit-offset`, `select.group-by-alias`, `select.having-select-columns`, `select.distinct`,
  `select.aggregate-as-array*`, `select.type-adapter.transform-projection*`, `with-values*`, `cte.*`,
  `insert.multi-row*`, `insert.on-conflict*`, `update.set-reads-the-row-before-the-update`,
  `insert.on-conflict-set-reads-the-row-before`, `update.with-old-values*`, `update.from-with-old-values*`,
  `sequence.next-current-value`, `customize-query.*`.
- **The version folders** test each `compatibilityVersion` branch (see above).
- **No reading of SQL text**: `test/runners/general/SqlTextReading.test.ts` finds in `src/` a regular expression
  tested on a variable of SQL, a look at its characters or a comparison with a piece of SQL; each one that stays is
  listed there with its reason (the structure of the template of a fragment, the true and the false of a condition, the
  instant in UTC of Oracle, the several statements of SQLite),
  and the test fails on a new one and on a listed one that is gone.
- **[`test/runners/general/`](../../test/runners/general/)**: focused tests of the builder over a `MockQueryRunner`,
  such as `OrderByOfWrapper` (a select inside the order by of a wrapper), `RecursiveSelectNames`
  (`generatedNameOf`), `WithNames`, `QuotedIdentifiers`, `ProjectionPropertyNames`, `UpdateDeleteJoins`,
  `EmptyTextOperand` and `ReplaceAllInsensitiveEmptyFind` (an empty text as an operand).
- **The contexts** in `test/runners/general/`: `QueryRunnerFunctions.test.ts` and `SqlDataType.test.ts` (what the
  construction writes in the context of the query and of a type adapter), `RequestedTypeAdapter.test.ts` (the order of
  the steps with a requested type and its adapter), `AdapterPropagation.test.ts`, `DataTypeConversions.test.ts` (the
  chain of a conversion).
- **The benchmark** ([`test/bench/README.md`](../../test/bench/README.md)): a change to the code that builds each
  query is measured before and after.

## Extending it

**A new operation.** Add its method to the right group of `SqlOperation` in [`SqlBuilder.ts`](./SqlBuilder.ts), its
standard SQL in `AbstractSqlBuilder`, and an override only in the dialects that differ. The node that calls it and the
method of the data type are in [`src/nodes/`](../nodes/README.md) and [`src/typeSystem/`](../typeSystem/README.md).
Write each operand with `appendSqlParenthesis` / `appendValueParenthesis` so precedence comes from
`parenthesisedOperations`.

**A dialect difference.** Find the hook of the base that writes that piece. If there is none, extract the piece of the
base into a new overridable method that keeps the base output byte for byte (the matrix proves no snapshot changes), and
override it. A yes/no of the database is a `support…`; a per-query decision is a `needs…`; a state the inner part
must know is a field of `SqlBuildContext`, saved and restored by whoever sets it. Don't test the class of the builder
or the name of the database in the base.

**A version branch.** One comparison with `compatibilityVersion` inside the hook, newest behaviour on the `>=` side;
a version folder in the matrix with its `compatibilityVersion` and an image in the test infrastructure.

**A new database.** A subclass of `AbstractSqlBuilder` (or of `AbstractMySqlMariaDBSqlBuilder` for a sibling of
those two), with its identifiers, reserved words, booleans, limit/offset, compound grouping, sequences, returning and
on conflict, in `sqlBuilders/<db>/` with its reserved words (built with `reservedWordsOf`) and its list of operations
wrapped in parenthesis (spread from the base one); its connection in [`src/connections/`](../connections/) passing it
to `AbstractConnection`, its module of parameter types in `src/queryRunners/<db>/`, and its cells: see
[`test/NEW_DATABASE.md`](../../test/NEW_DATABASE.md).

## Casts that stay

The casts left in this folder are where the types and the run time differ on purpose:

- `getWithData` of `queryData.ts` gives a `with` view as its `WithData`.
- `operationOptionOf` and `operationValueOf` of `temporalSql.ts` read the option of an operation reached by its name
  (the node keeps it as `unknown`) as the type that `SqlOperationOptions` / `SqlOperationValues` (`SqlBuilder.ts`) give
  for that name, the one its factory in `typeSystem/` writes it with (a typed parameter or a `satisfies`).
