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
value source is typed is in [`src/typeSystem/README.md`](../typeSystem/README.md).

## The files

| File | What it has |
|---|---|
| [`SqlBuilder.ts`](./SqlBuilder.ts) | The data of the queries (`SelectData` = `PlainSelectData` \| `CompoundSelectData`, `InsertData`, `UpdateData`, `DeleteData`, `WithData`, `JoinData`, `OrderByEntry`, `QueryColumns`), the interface `SqlBuilder` (what the rest of the library calls) and `SqlOperation` (one method per operation a node can name); only types |
| [`queryData.ts`](./queryData.ts) | The questions asked of the data of a `with` at run time, the `[impl]` of the `with` or the values: `withDataOf`, `isWithValuesData`, `getWithData`. Whether a value writes its own SQL (`instanceof SqlPart`) and the operation it writes (`operationName()`) are questions of the protocol of the parts of a query, in [`src/nodes/queryPart.ts`](../nodes/queryPart.ts) |
| [`AbstractSqlBuilderCore.ts`](./AbstractSqlBuilderCore.ts) | The first link of `AbstractSqlBuilder` (see [The chain of the base](#the-chain-of-the-base)): its fields, the identifiers and their quoting, the literals, the names of the tables, `_appendSql…` / `_appendValue…` / `_appendCondition…`, the params and the contexts of the type adapters, the aliases and the projection and conversion of the result columns |
| [`AbstractExpressionsSqlBuilder.ts`](./AbstractExpressionsSqlBuilder.ts) | The operations of the values: null checks, comparisons, `in`, like and its insensitive forms, between, the constants, text functions, numbers and math, `and` / `or`, concat, substr, replace, the typed constants, calls of procedures and functions, fragments and the aggregate functions |
| [`AbstractTemporalSqlBuilder.ts`](./AbstractTemporalSqlBuilder.ts) | The temporal operations: the parts of a date and a time, instants and epochs, zoned date-times, durations, `with`, rounding, differences, and the check of the zone of the database (`_isDatabaseOutsideUtc`, `_checkConnectionConfiguration`) |
| [`AbstractSelectSqlBuilder.ts`](./AbstractSelectSqlBuilder.ts) | The select: `with`, inline selects, compound selects, from and joins, group by, order by, limit and offset, the value written for a column (`_appendValueForColumn`, `_appendSetValue`), and the aggregated arrays |
| [`AbstractSqlBuilder.ts`](./AbstractSqlBuilder.ts) | The last link, `AbstractSqlBuilder` itself, which `implements SqlBuilder`: insert, sequences, update and delete |
| [`SqlBuildContext.ts`](./SqlBuildContext.ts) | `SqlBuildContext`, the state of the construction of the SQL of one query (see [`SqlBuildContext`](#sqlbuildcontext-the-state-of-one-construction)) |
| [`TypeAdapterContextImpl.ts`](./TypeAdapterContextImpl.ts) | `TypeAdapterContextImpl`, the context a type adapter receives, and `NextTypeAdapter`, the `next` of the chain of a conversion (see [The contexts of a query](#the-contexts-of-a-query)). It implements public types of [`typeAdapters/`](../typeAdapters/README.md) and lives here because the SQL builder points it at what it converts, and it reads the nodes |
| [`operationsThatNeedParenthesis.ts`](./operationsThatNeedParenthesis.ts) | The operations whose SQL is wrapped in parenthesis when it is an operand of another one: the base list, which is the one of PostgreSQL (PostgreSQL has no list of its own) |
| [`reservedWords.ts`](./reservedWords.ts) | `reservedWordsOf` and `isReservedWord`: a set of reserved words indexed by length and first character, searched in any case without creating a string |
| [`mySqlMariaDB/AbstractMySqlMariaDBSqlBuilder.ts`](./mySqlMariaDB/AbstractMySqlMariaDBSqlBuilder.ts) | What MariaDB and MySQL share |
| [`mySqlMariaDB/MariaDBSqlBuilder.ts`](./mySqlMariaDB/MariaDBSqlBuilder.ts), [`mySqlMariaDB/MySqlSqlBuilder.ts`](./mySqlMariaDB/MySqlSqlBuilder.ts) | What only one of them does |
| [`oracle/OracleSqlBuilder.ts`](./oracle/OracleSqlBuilder.ts), [`postgreSql/PostgreSqlSqlBuilder.ts`](./postgreSql/PostgreSqlSqlBuilder.ts), [`sqlServer/SqlServerSqlBuilder.ts`](./sqlServer/SqlServerSqlBuilder.ts), [`sqlite/SqliteSqlBuilder.ts`](./sqlite/SqliteSqlBuilder.ts) | One dialect each |
| `<db>/<db>ReservedWords.ts` (`mySqlReservedWords.ts` and `mariaDBReservedWords.ts` in `mySqlMariaDB/`), `<db>/<db>OperationsThatNeedParenthesis.ts` (all but PostgreSQL) | The reserved words of each database, built with `reservedWordsOf`; its list of the operations wrapped in parenthesis, spread from the base one |
| [`oracle/OracleDateAsTimestampTypeAdapter.ts`](./oracle/OracleDateAsTimestampTypeAdapter.ts) | The public type adapter of a `localDateTime` or a `localTime` Oracle keeps in a `DATE`: it marks its parameters (`oracleDateParam`) and answers `keptByValueWhenNull` of [`typeAdapters/adapterQuestions.ts`](../typeAdapters/adapterQuestions.ts); `OracleSqlBuilder` recognises it (`_isDateReadAsTimestamp`) |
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

- `queryRunner`: the query runner of the connection, which `_appendParam` asks for each placeholder (`addParam`) and
  `_addOutParam` for each out bind;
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

### The chain of the base

`AbstractSqlBuilder` is one class written in five files, each a class that extends the one before, by topic (the table
of [The files](#the-files)). A dialect and every import name only `AbstractSqlBuilder`, the last link; the others
are `abstract` and nothing outside this folder imports them. The rules of the chain:

- **A link calls only what it or an earlier link declares.** A small hook that an earlier link reads lives in that link
  (the questions of the text of a uuid and of a zoned date and time kept as text that the comparisons ask, in the
  expressions; `_fromNoTable` and `_hasOrderByAliasNeedingTheValue`, in the core). When an earlier link needs a member
  of a later one, it is declared there `abstract`, with the same signature: the three that hand the SQL builder itself to
  a part (`_appendSql`, `_appendConditionSql`, `_appendRawFragment`), declared in the core and written by
  `AbstractSqlBuilder`.
- **The fields are in the first link**, in the order of the original class, so they are initialised in the same
  order; only the first link has a constructor, which makes the three `Discovery` of the SQL builder (`discovery`,
  `discoveryOfThisQueryOnly`, `discoveryOutsideAggregates`, see
  [the README of the nodes](../nodes/README.md#the-protocol-of-the-parts-of-a-query)), once per SQL builder.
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
| `params` | The values of the query, in placeholder order | `_appendParam` pushes through `queryRunner.addParam`; never removed |
| `queryContext` | The context of the query built with `params` (`QueryContextImpl`), the one `addParam` receives: per parameter, its requested type and `isValueForColumn`; for the query, `containsInsertReturningClause`, `containsMutationReturningClause`, `forcedAffectedRowCount`, `connectionConfiguration` | Per parameter: `_transformParamToDB` and `_appendParam` (through the type adapter context), `_addOutParam`. For the query: the `_set…` methods at the top of `AbstractSqlBuilderCore`, and `_typeAdapterContextOf` (`connectionConfiguration`). What it means is in [CONTRACT.md § 4](../queryRunners/CONTRACT.md#4-the-context-of-the-query) |
| `typeAdapterContext` | The context the type adapters receive while this query is written, created on first use | `_typeAdapterContextOf` |
| `resultColumns`, `resultColumnAliases` | The columns of the result of the outermost query and the alias `addResultColumn` of the query runner gave each one, which `_appendResultColumnAlias` writes in the lists of columns of the outermost query by index (`resultColumnAliasAt`) and `_appendResultColumnAliasOf` in a reference to one by its name (`resultColumnAliasOf(path)`) | `_declareResultColumns`, called by each query builder before it writes the SQL; never restored |
| `rootQuery` | The outermost query | `_ensureRootQuery` (only when unset) at the start of `_buildSelect`, `_buildInsert*`, `_buildUpdate`, `_buildDelete`; `_resetRootQuery` at their end |
| `safeTableOrView` | The table whose columns are written without its name: the only table of a from without joins, the table of an insert, of an update or a delete without from/using/joins | Each `_build…` sets it through `_setSafeTableOrView` and restores the previous one; a compound select, every order by and the on conflict set it to none. A dialect may refuse one (MySQL before 8.0: a `with`, written inline) |
| `orderBySafeTableOrView` | The safe table of the select clause, kept while the order by is written: a term that wraps a column of the select in an expression writes it as the select list does | `_buildSelectWithColumnsInfo`, around `_buildSelectOrderBy` |
| `selectColumnsSql` | The SQL of each column of the select being written, with the range of params it consumed | Set around the having and the order by of the select that wrote them |
| `namesResultColumns` | The select being written names its columns with the aliases of the result: the outermost query and the arms of its compound (`isOutermostQuery`), so its order by and the having of MySQL and MariaDB refer to them by those aliases | `_buildSelectWithColumnsInfo` sets it to its `isOutermostQuery` and restores it at its end |
| `orderByOnWrapper` | The order by being written is the one of a select that wraps the query: its names are columns of the wrapper | Set to `true` around the order by over a wrapper (and, on SQL Server, around the order by of a compound inside the wrapper of an aggregated array); **every select starts with it `false` and restores it at its end**, so a select used as a value inside that order by orders by its own columns |
| `resultConversionDeferred`, `resultConversionWrapperAlias`, `resultConversionWithAllColumns` | The columns are converted by a select that wraps the query (see "The conversion of the result columns" below): the inner select writes them as they are; the alias of the wrapper; whether the wrapper also passes on every other column (`wrapper.*`, when a customization adds columns) | `_buildSelectWithColumnsInfo`, saved and restored around the part they apply to |
| `forceAliasFor`, `forceAliasAs` | A table written with another alias: the target of an update with old values (`_new_`), the old values subquery (`_old_`), `inserted` / `deleted` in an output of SQL Server, the table name in the on duplicate key update of MySQL 8.0.19+ | Set and restored by the method that writes that part |
| `fakeNamesOf` | The tables whose columns are written as columns of the `_old_` subquery of an update (`_old_.<table>__<column>`) | `_buildUpdate`; cleared by every insert, delete and the `_old_` subquery itself; a select narrows it to its `subSelectUsing` |
| `generateExternalWith`, `withGenerated`, `withGeneratedFinished` | Which `with`s are still to be written: the outermost query writes its own; an inline select writes only the ones with external dependencies | `_buildWith`, `_buildInlineSelect`, saved and restored by each select |
| `aggregateArrayWrapped` | The select being written is inside the wrapper of an aggregated array | `_buildSelectWithColumnsInfo` |
| `resultingOperation` | The logical operation (`_and` / `_or`) a condition just written ends in, so the next one knows whether it needs parentheses | `_and`, `_or`; `_buildInlineSelect` saves and restores it, so the and/or inside a subquery don't leak out |
| `assigningValueToColumn` | The value being written is assigned to a column (the values of an insert, the set of an update): its parameter is marked `isValueForColumn` | `_appendValueForColumn`, only for a plain value (not a value source, nor a row of `values`) |
| `updateOldRowColumns` | MySQL, MariaDB: the columns of the target that the set must read with their value before the update | `_updateSetPropertiesInOrder` (cleared by `_buildUpdate` after the set), `_buildInsertOnConflictUpdateSetColumns` (restored at its end) |
| `uuidTextsAsText` | The `asString()` of a uuid in a column of a compound select whose other arm has another text | `_buildCompoundCore`, when `_uuidTextKeepsTheUuidType()`; restored in a `finally` |
| `orderByDecimalAsReal` | SQLite: an exact decimal of the order by is being written by its key or its terms, so the column inside them is written as it is (guard against recursion) | `_appendOrderByColumnAlias` and `_appendOrderByEntryTerms` of `SqliteSqlBuilder` |
| `orderByZonedAsInstant` | A zoned date and time kept as text is being ordered by its instant (guard against recursion) | `_appendOrderByColumnAlias` |
| `orderByUuidTextAsText` | The text of a uuid of the order by is being written as a text, or where it isn't ordered (the null check of the nulls emulation, the insensitive term): it isn't converted there | `_appendOrderByColumnAlias`, `_appendOrderByColumnExpression`, `_appendOrderByEmulatedNullsTerm`, `_appendOrderByColumnAliasInsensitive` |
| `generateUnique()`, `generatedNameOf()` | A number unique in this query (the aliases `o_N_`, `a_N_`, `_t_N_`, `c_N_`); the name in this query of a generated name (`recursive_select_<n>`), so the SQL doesn't depend on the queries defined before | Callers |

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
| `TypeAdapterContextImpl` | one for each construction, created when first needed, and two of each SQL builder | the type adapters, the statics of the classes of the data types and the connection, during a conversion |

### The context of the type adapters

`TypeAdapterContextImpl` implements the four contexts a type adapter receives. It is **pointed** at what is processed
before each transform, instead of being created for it: `prepareParam` (a parameter, or with none a value transformed
only to look at it), `prepareProjection` (the SQL of a value that leaves the database), `prepareRead` (a value read),
`startPlaceholder` (the placeholder of the parameter just converted, which goes through the chain again) and
`clearParam`. The SQL builder does it: `_typeAdapterContextOf(context)` gives the one of the construction (kept in
`context.typeAdapterContext`), or without a construction the one of the SQL builder; `_transformValueFromDB` uses
the one for the values read, apart because the requested type of a value read is resolved with a projection, which
uses the other.

- **A reading inside a reading.** A `transformValueFromDB` may execute and read another query before it returns,
  before or after it calls `next`: a query runner with synchronous promises reads it right away. The context of the
  value being read must stay pointed at it, so `_transformValueFromDB` uses the read context of the SQL builder only
  when no value is being read with it (`readingValue`), and gives a reading inside it a context of its own: an object
  only for that rare reading, none for each value or row. A context is valid only during the call that receives it.

- **Where its state lives.** Pointed at a parameter, the types and `forceTypeCast` it gives and changes
  (`setRequestedType`, `setRequestedSqlDataType`, ...) are those of the `QueryParamImpl` of the parameter, so
  what an adapter decides is already in the context of the query the runner reads. Pointed at anything else, they are
  in a `QueryParamImpl` of its own.
- **The requested type of a value read** is the one its projection requests: it is resolved only when an adapter asks
  for it (`requestedType`, `requestedSqlDataType`), through the SQL builder (`_resolveRequestedTypeOfProjection`).
- **The metadata.** `setMetadata` writes only in a parameter being prepared or in the column of the result being
  resolved (`_resolveResultColumn`, which `_declareResultColumns` and `unnamedResultColumn` call), and
  `setQueryMetadata` only in the context of the query being built: a value only looked at, or a projection called
  only to learn what it says, writes nothing. A value read (`prepareRead`) takes the requested types of its column,
  resolved when the query was built, and reads its metadata (`getMetadata`); a value without a column (inside an
  aggregated array) resolves its requested type with its projection when an adapter asks for it.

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
  travels apart. `libraryQueryContextOf`, the one function `QueryContextImpl.ts` exports, only gives the
  `QueryContextImpl` behind a `QueryContext`; what is read or written goes through the class (`paramAt`, `getParam`,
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

- `_support…` — a capability of the database: yes or no. It is always a method, whether the answer is fixed for the
  class (`_supportTableAliasWithAs`, `_supportOrderByWhenAggregateArray`, `_supportAggregateArrayOfOneRow`,
  `_supportFetchWithoutOffset`, `_supportILike`, ...) or depends on the connection (`_supportOrderByNullsFirstLast`,
  which reads `compatibilityVersion` on SQLite; `_supportCastAsDouble` on MySQL and MariaDB), so a dialect can turn
  a fixed answer into one that reads the connection without changing the base nor the other dialects.
- `_needs…` — a decision for one query: whether it needs a wrapper or an extra clause (`_needsSelectOrderByWrap`,
  `_needsCompoundOrderByWrap` and its four parts, `_needsResultConversionWrap`, `_needsDistinctConversionWrap`,
  `_needsOffsetToOrderSubquery`, `_needsAggregateArrayWrapper`).
- `_build…` — a whole clause or query (`_buildSelect`, `_buildWith`, `_buildFromJoins`, `_buildSelectOrderBy`,
  `_buildSelectLimitOffset`, `_buildInsert…`, `_buildUpdateFrom`, `_buildDeleteUsing`, `_build…Returning`,
  `_build…Output`).
- `_append…` — a piece inside a clause, returned as a string (`_appendRawColumnName`, `_appendParam`,
  `_appendColumnAlias`, `_appendOrderByColumnAlias`, `_appendSetValue`, ...).
- Methods that return a fixed piece of SQL: `_trueValue`, `_falseValue`, `_trueValueForCondition`,
  `_falseValueForCondition`, `_likeEscape`, `_literalBackslash` (a backslash inside a literal: `\\` on MariaDB and MySQL, where `\` escapes),
  `_exceptKeyword` (`minus` on Oracle), `_updateNewAlias`, `_quoteColumnAliasToKeepItsCase`, `_roundnTruncatesTheScale`,
  `_regexpReplacementFirstGroup` (MySQL and MariaDB), `_operationsThatNeedParenthesis` (the base list of
  [`operationsThatNeedParenthesis.ts`](./operationsThatNeedParenthesis.ts), or the one of the folder of the dialect).
- The operations of `SqlOperation` (`_equals`, `_concat`, `_add`, `_currentDate`, ...): one method each, called by the
  nodes by name.

The hooks that shape a query, by topic:

| Topic | Hooks |
|---|---|
| Identifiers and aliases | `_escape` (delegates to the connection), `_identifierOpenQuote` / `_identifierCloseQuote`, `_forceAsIdentifier`, `_isQuotedIdentifier`, `_isPlainIdentifier` (the names a strict escape leaves without quotes; Oracle: they start with a letter), `_isNameWrittenAsItIs` / `_unquotedNameRun` / `_endOfQuotedNamePart` (see "No text ends early" in [Invariants and traps](#invariants-and-traps)), `_identifierWithoutQuotes`, `_isReservedKeyword`, `_supportTableAliasWithAs` (Oracle: no `as` before a table alias), `_quoteColumnAliasToKeepItsCase` / `_appendColumnAliasKeepingItsCase` (PostgreSQL lowers and Oracle uppers an unquoted alias), `_resultColumnKey` (PostgreSQL keeps only 63 bytes of a name) |
| Columns | `_appendColumnName`, `_appendColumnNameForCondition`, `_appendRawColumnName` (aliases, `forceAliasFor`, `fakeNamesOf`, `safeTableOrView`, old values), `_appendRawColumnNameForValuesForInsert` (`excluded.`, `values()`, `value()`, `_new_.`), `_appendColumnNameForUpdate` |
| Values and params | `_appendValue`, `_appendSql`, `_appendCondition…`, `_appendParam`, `_appendConditionParam`, `_addOutParam`, `_transformParamToDB`, `_typedOperand` (PostgreSQL types a constant only where every other operand is a parameter too and the operation needs it), `_appendLiteralValue` / `_appendUnsafeLiteralValue` |
| The result columns | `_appendColumnValue`, `_appendResultColumnProjection`, `_finalizeAggregatedArrayResult`, `_appendSelectColumn` |
| `with` | `_buildWith`, `_buildWithValues`, `_withValuesRowConstructorKeyword` (MySQL: `row(...)`), `_appendWithColumns`, `_appendWithKeyword`, `_usesInsertSupportWith` |
| Compound selects | `_appendCompoundOperator`, `_exceptKeyword`, `_compoundIntersectHasPrecedence`, `_compoundOperandNeedsGrouping`, `_buildSelectWithColumnsInfoForCompound`, `_wrapCompoundArm`, `_hasOrderBy`, `_buildCompoundCore`, `_uuidTextKeepsTheUuidType` / `_appendUuidTextAsText` |
| Group by and having | `_buildSelectGroupBy`, `_appendGroupBySelectColumn`, `_appendGroupByPosition`, `_appendHavingCondition`, `_appendSelectColumnReference…` |
| Order by | `_buildSelectOrderBy`, `_appendOrderByEntry`, `_appendOrderByEntryTerms`, `_supportOrderByNullsFirstLast` / `_appendOrderByEntryEmulatingNulls` / `_appendOrderByNullsTerm`, `_appendOrderByColumnAlias`, `_appendOrderByColumnAliasInsensitive`, `_appendInsensitiveOrderByCollateReceiver`, `_appendOrderByColumnForExpression`, `_supportOrderByColumnAliasInExpression`, `_needsSelectOrderByWrap`, `_distinctOrdersOnlyBySelectedExpressions` / `_isOrderByTermInExpression`, `_needsCompound…OrderByWrap`, `_isUuidTextOrderByEntry` |
| Limit and offset | `_buildSelectLimitOffset`, `_supportFetchWithoutOffset`, `_needsOffsetToOrderSubquery` |
| Insert | `_buildInsertStart` / `_buildInsertInto` / `_buildInsertEnd`, `_buildInsertColumnsAndValues`, `_appendInsertSequenceColumns`, `_buildInsertSelectSource`, `_buildInsertOnConflictBeforeInto` / `…BeforeReturning`, `_buildInsertOnConflictUpdateSetColumns`, `_buildInsertOutput` / `_buildInsertReturning`, `_nextSequenceValue` |
| Update and delete | `_buildAfterUpdateTable`, `_updateSetPropertiesInOrder`, `_usesUpdateOldValueInFrom`, `_buildUpdateFrom`, `_appendUpdateOldValueForUpdate`, `_buildDeleteUsing`, `_build…Output` / `_build…Returning`, `_buildQueryReturning` |
| Aggregated arrays | `_needsAggregateArrayWrapper`, `_isAggregateArrayOfOneRow`, `_jsonArrayAggregateFunction`, `_jsonArrayFunction`, `_jsonObjectFunction`, `_jsonObjectKeyValueSeparator`, `_appendAggregateArrayValue`, `_appendAggregateArrayClauses`, `_isSelectOfAggregatedArrayValues`, `_buildSelectAsAggregatedArray` |

### Constants of a dialect, marks and state

A builder keeps no constant of its class in the instance:

- A constant of the class read from an instance is a method of the prototype, `_x(): T { return v }`, and a dialect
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
override _usesUpdateOldValueInFrom(): boolean {
    // From PostgreSQL 18 the returning reads the values before the update with `old.`
    return this.connectionConfiguration.compatibilityVersion < 18_000_000
}
```

When a decision shared by two dialects branches at a different version in each, it is a capability hook that each
dialect overrides with its own comparison (`_supportCastAsDouble` of `AbstractMySqlMariaDBSqlBuilder`: `8_000_017` on
MySQL, `10_004_000` on MariaDB), like `_supportOldRowReadInOnDuplicateKeyUpdate`.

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

`_buildSelect(query, context)` marks the root query and calls `_buildSelectWithColumnsInfo(query, context,
columnsForInsert, isOutermostQuery)`, which writes both a plain and a compound select. An inline select (a subquery used
as a value or in `exists`/`in`) goes through `_buildInlineSelect`, which is never the outermost query and saves the
`with` state and `resultingOperation` around it. `isOutermostQuery` decides whether the columns are converted for the
result (see below) and whether an aggregated array is finalized to text.

### A plain select

In order:

1. Save the context fields this select changes (`safeTableOrView`, the `with` state, `aggregateArrayWrapped`,
   `orderByOnWrapper`, which it resets to `false`) and narrow `fakeNamesOf` to `subSelectUsing`.
2. The safe table: the only table of the from when no join is written (an optional join is written only when something
   uses its table: `requiredTablesOrViews` of the data of the select).
3. The wrapper of an aggregated array, if needed (see below); `customization.beforeQuery`; the `with`.
4. `select`, `customization.afterSelectKeyword`, `distinct`, `customization.beforeColumns`, the columns. Each column
   is recorded in `selectColumnsSql` with its SQL and its range of params, for the group by, the having and the order
   by that refer to it. A column of an insert from a select goes through `columnsForInsert` (a custom boolean is
   remapped to the column's values).
5. `from` with the joins (`_buildFromJoins`: a join whose `on` ends up empty is written with
   `_trueValueForCondition`; on the join with a recursive select that is an error, `MISSING_RECURSIVE_CONDITION`), or
   `_fromNoTable()` (Oracle: ` from dual`).
6. `where`; Oracle's `start with` and `connect by` (an empty `connect by` is `MISSING_RECURSIVE_CONDITION` too);
   `group by`; `having` (with `selectColumnsSql` set); `customization.customWindow`. A distinct aggregated array whose
   values are converted is then written over the select of its distinct values (`_getDistinctAggregatedArrayToWrap`).
7. The order by, with the safe table unset (it qualifies every column) and `orderBySafeTableOrView` set; written over a
   wrapper when it must be (below).
8. Limit and offset; `for json path` on SQL Server; `customization.afterQuery`; the end of the aggregated array
   wrapper; restore the context.

The group by and the having refer to a column of the select by its SQL, not by its alias: a name in a group by is
resolved against the columns of the from first. When the column's SQL has parameters, the base writes its position
(each placeholder is a different parameter), which is what MariaDB and MySQL get; PostgreSQL, Oracle, SQL Server and
SQLite repeat the SQL (`_appendGroupBySelectColumn`: their placeholders are numbered or named, and can be repeated).
MariaDB and MySQL write a column of the select as its expression in the having when a group by column with the same
name would shadow its alias (`_buildSelectGroupBy` of `AbstractMySqlMariaDBSqlBuilder`).

### The order by and its wrappers

An entry of the order by is a name of a column of the select, a value source, or a raw fragment. A bare alias works on
every database. The difficulty is an alias **inside an expression** (`lower(alias)`, `alias collate x`, the
`alias is null` that emulates `nulls last`):

- PostgreSQL and SQL Server resolve a name inside an expression of the order by against the columns of the from,
  never an alias; MariaDB, MySQL and SQLite take a column of the from with the same name before the alias. Their
  `_supportOrderByColumnAliasInExpression()` is `false`, and `_appendOrderByColumnForExpression` writes the column as
  the select list writes it. When the column's SQL has parameters (`_getOrderBySelectColumnWithParams`),
  `_appendOrderBySelectColumnWithParams` repeats that SQL with the same parameters, except on MariaDB and MySQL, which
  write it again with new ones. Oracle keeps the alias (`true`, the default).
- MariaDB, MySQL and SQL Server have no `nulls first/last`, nor SQLite before 3.30 (`_supportOrderByNullsFirstLast()`):
  the order is emulated with a term before the column (`<col> is null`; `iif(<col> is null, 1, 0)` on SQL Server).
- An insensitive order writes `lower(...)`, or `... collate <insensitiveCollation>`, or nothing when
  `insensitiveCollation` is `''`. SQL Server rejects a `collate` on a `uniqueidentifier`:
  `_appendInsensitiveOrderByCollateReceiver` converts it to `nvarchar(36)` first.

The order by is written over a select that wraps the query (`select * from (<query>) o_N_ order by ...`) when no way of
writing it on the query itself is right:

- **A compound select** can only order by its columns on the strict databases. It is wrapped
  (`_needsCompoundOrderByWrap`) when the order by has an insensitive term written as a function
  (`_supportFunctionInCompoundOrderBy`: only MariaDB and MySQL accept one) or as a `collate`
  (`_supportCollateInCompoundOrderBy`: MariaDB, MySQL, SQLite), a value source or a raw fragment with parameters (not
  on MariaDB and MySQL; a raw fragment without parameters is the user's own term, such as `1`, and stays), a nulls
  emulation (SQL Server, SQLite before 3.30), a zoned date and time kept as text, the text of a uuid (SQL Server), or
  (SQLite) an exact decimal. The
  compound inside the wrapper is written as it is.
- **A distinct select** whose order by names a converted result column (see below) whose conversion doesn't order like
  the value (`_needsSelectOrderByWrap`): the order by works on the values, the wrapper converts them.
- **A distinct select on a database that orders it only by the expressions it selects**
  (`_distinctOrdersOnlyBySelectedExpressions`: SQL Server, error 145; PostgreSQL) whose order by wraps a column of the
  select in an expression (`_isOrderByTermInExpression`: the text of a uuid written as a text, an insensitive term, the
  null check of the nulls emulation), when every entry is a column of the select, by its name or as the same value
  source (or the `asString()` of the same uuid); otherwise it is written as before. Over the wrapper an entry that is a
  value source of the select is written as its column (`_appendOrderByEntry`). This wrapper is also written inside
  the wrapper of an aggregated array.
- **MySQL**: an order by of a column of the select that is grouped by its position, whose SQL has parameters, used
  inside an expression (`MySqlSqlBuilder._needsSelectOrderByWrap`).

On the wrapper, `orderByOnWrapper` is `true`: a name is a column of the wrapper, so it is written as a bare alias.

**Oracle orders a compound select by position** (`order by 2`), not by alias, unless a customization adds columns
(they move every position) or the order by is written over a wrapper (`OracleSqlBuilder._appendOrderByColumnAlias`,
with `queryColumnPosition` of [`queryColumns.ts`](../tables/queryColumns.ts)).

### Limit, offset and the order by of a subquery

The base writes the standard `offset N rows fetch next M rows only` (Oracle, SQL Server); PostgreSQL, SQLite, MariaDB
and MySQL write `limit … offset …` (SQLite, MariaDB and MySQL need a limit before an offset: `limit 2147483647`).

Two hooks of the base handle the rest:

- `_supportFetchWithoutOffset()`: SQL Server requires an `offset` before `fetch next`, so `offset 0 rows` is written.
- `_needsOffsetToOrderSubquery()`: an order by in a query that isn't the root needs a row-limiting clause, so a no-op
  `offset 0 rows` is written. Oracle gives ORA-00907 for a bare order by in a subquery of an expression (a scalar
  subquery, the list of an `in`); it accepts one in a derived table or a `with`, where the offset is written all the
  same. SQL Server rejects an order by in a derived table, a subquery or a CTE without top, offset or for xml
  (error 1033). Both answer `true`; the measures are in
  [`test/ENGINE_SUPPORT.md`](../../test/ENGINE_SUPPORT.md#oracle-and-sql-server-reject-an-order-by-in-a-subquery-without-a-row-limiting-clause).

MariaDB and MySQL ignore the order by of a derived table without a limit too: inside the wrapper of an aggregated
array they write `limit 2147483647`. SQL Server also adds `order by <position of the primary key, or 1>` to a select
with a limit or an offset and no order by.

### The aliases of the result columns

The columns of the result of the outermost query are declared before the query is written (`_declareResultColumns`):
each one goes through `addResultColumn` of the query runner, which gives its alias (see
[queryRunners, "The columns of the result"](../queryRunners/README.md#the-columns-of-the-result)). That alias is written
only where the outermost query names a column of its result, after the `with`s and outside the wrapper of an
aggregated array: the lists of columns of the outermost query, written in the order of the declaration, take it by
index (`_appendResultColumnAlias(index, name)`, `resultColumnAliasAt`: the select list and the arms of a compound select
that is the outermost query, a returning or an output clause, the select that wraps the query to convert its columns,
SQLite's wrapper of a compound with exact decimals), and the few references by name to a column of the outermost query
look it up (`_appendResultColumnAliasOf(name)`, `resultColumnAliasOf`: its order by, the column of the distinct values
of an aggregated array). A reference to a column of a select whose list writes those aliases uses them too
(`namesResultColumns`): the order by of an arm written apart or of a compound inside the compound, and the having of
MySQL and MariaDB, by its position (`_appendResultColumnAlias`). Every other alias, a select inside the query too (a subquery, the select of an
`insert … select`, a `with`, the inner alias `<name>_tsq_raw` of the conversion wrapper), is written by
`_appendColumnAlias` with the rule of the SQL builder, which is also the one of `_resultColumnAlias`, the alias the
runners of the library return: a query of the library writes the same SQL whoever writes its aliases, and a query
runner that keeps its contract (the key of the row stays the name) gives an alias that names the same column as the
rule of the library
([`ResultColumnAliases.test.ts`](../../test/runners/general/ResultColumnAliases.test.ts)).

### The conversion of the result columns

A column of the outermost query (or of the returning of a mutation) leaves the database through
`_appendResultColumnProjection`: the `transformProjection` of its type adapter or of the connection, which may wrap
its SQL. The conversion is written in the select list, except where the query compares or orders the column: the
group by, the having and the order by use the column's own SQL. When that is not enough, the query is wrapped and the
wrapper converts:

- a compound select whose converted column doesn't compare like the value across arms, or whose order by names a
  converted column that doesn't order like the value (`_needsResultConversionWrap`): the arms are written with
  `resultConversionDeferred`, and the wrapper converts;
- a distinct select whose converted column doesn't compare like the value, or whose order by names one that doesn't
  order like it (`_needsDistinctConversionWrap`);
- a select whose order by is written over a wrapper anyway (`_needsSelectOrderByWrap`).

In a plain select without distinct, an order by that names such a column writes the column's own SQL, not its alias.

How a conversion compares (`'value'`, `'columnEquality'`, `'none'`) is what its `transformProjection` says in its
context (`_projectionComparison`). When a customization adds columns, the wrapper passes on `wrapper.*` and the
converted columns get the inner alias `<name>_tsq_raw` (`resultConversionWithAllColumns`).

### Compound selects

`_buildCompoundCore` writes `<first arm> <operator> <second arm>`. The operators compose as the code reads, left to
right: `a.union(b).intersect(c)` is `(a union b) intersect c` everywhere. The SQL makes that explicit
(`_compoundOperandNeedsGrouping`): a compound second operand is always grouped; a compound first operand is grouped
when `intersect` follows another operator on a database where `intersect` has precedence
(`_compoundIntersectHasPrecedence`: `true` by default, `false` on Oracle and SQLite, which read a chain from left to
right). An arm is also grouped when it orders, limits or offsets.

How an arm is grouped (`_wrapCompoundArm`; MariaDB and MySQL override `_buildSelectWithColumnsInfoForCompound`
instead):

| Database | An arm that must be read apart |
|---|---|
| PostgreSQL (the base) | `(<arm>)` |
| MariaDB, MySQL | `(<arm>)`; an operand that is itself a compound: `select * from (<arm>) as _t_N_` (MySQL 5.7 and MariaDB 10.3 don't accept a compound in parentheses as an operand) |
| Oracle, SQLite | `select * from (<arm>)` |
| SQL Server | `select * from (<arm>) _t_N_` |

`except` and `minus` are the same operator: the keyword is `_exceptKeyword`, `except` except on Oracle (`minus`).
MariaDB writes `except` too: it reads `minus` only with `sql_mode=ORACLE`, a mode the library doesn't support (the
header of [`mariaDBReservedWords.ts`](./mySqlMariaDB/mariaDBReservedWords.ts), measured on the engines).
SQL Server and MariaDB with a native uuid (10.7+, `uuidStrategy` `'uuid'`) answer `_uuidTextKeepsTheUuidType()`: the
text of a uuid in a column whose other arm has another text is converted to a text (`uuidTextsAsText`), because the
database gives the column the type of the uuid (see [The text of a uuid in a comparison](#the-text-of-a-uuid-in-a-comparison)). SQLite
rewrites a duplicate-removing compound of exact decimals so that `1.5` and `1.50` are one row
(`SqliteSqlBuilder._buildCompoundCore`).

### `with`

`_buildWith` writes the `with`s of the outermost query once (`withGenerated`); an inline select then writes only the
ones with external dependencies (`generateExternalWith`). A `with` is written `name [(columns)] as (<select>)`, with
`recursive` where the database wants it (not on Oracle nor SQL Server); values are `name(columns) as (values (...),
...)`: MySQL needs `row(...)` for each row, PostgreSQL types each value, Oracle before 23.4 writes
`select ... from dual union all ...`, SQL Server `name as (select * from (values ...) as name(columns))`. MySQL before
8.0 has no `with`: each one is written inline as a derived table where it is used, and a recursive one or `values` is
`UNSUPPORTED_QUERY`.

MariaDB, MySQL and Oracle answer `_usesInsertSupportWith()` with `false` (on MariaDB and MySQL a leading
`with … insert into` is a syntax error): the `with` is written by the select of the insert.

### Aggregated arrays

An inline select used as an aggregated array (`asInlineAggregatedArrayValue`) is written as the JSON aggregate over
its rows: `json_agg` and `json_build_object` (PostgreSQL; `jsonb_build_object` with `distinct`, since `json` has no
equality), `json_arrayagg` and `json_object` (MariaDB, MySQL, Oracle with ` value ` between key and value),
`json_group_array` and `json_object` (SQLite). SQL Server writes a plain select of objects as the select itself with
`for json path`; the other forms use `json_arrayagg` from SQL Server 17 (without distinct), and otherwise the JSON
text built with `string_agg`.

When the aggregate can't go around the select's own clauses, the select is wrapped
(`select <aggregate of a_N_.col> from (<select>) a_N_`, `_needsAggregateArrayWrapper`): a compound, a distinct, a group
by, a having, a select of aggregates (unless it gives one row as it is: then the array of one value,
`_isAggregateArrayOfOneRow`), and an order by or a limit where the aggregate can't take them (only MariaDB writes them
inside the aggregate: `_supportOrderByWhenAggregateArray`, `_supportLimitWhenAggregateArray`). A value inside the JSON
is converted by `_appendAggregatedArrayValueProjection` (the connection converts a double on SQLite and SQL Server,
whose JSON keeps fewer digits than a double needs: [the contract, Reading](../queryRunners/CONTRACT.md#reading)); the outermost aggregated array is finalized to text on
PostgreSQL, MariaDB and MySQL (`_finalizeAggregatedArrayResult`, called by `_appendColumnValue`), whose drivers parse a
JSON column and round big integers, so the library reads the text without loss. Only the outermost one: a nested
aggregated array is inside the JSON of its parent and stays an array. Oracle, SQL Server and SQLite give it as text
already.

## Insert, update, delete

### Insert

`_buildInsert` (one row), `_buildInsertMultiple`, `_buildInsertFromSelect` and `_buildInsertDefaultValues` share the
start (`_buildInsertStart`: customization, `with`, `insert … into <table>`) and the end (`_buildInsertEnd`: on conflict,
returning, customization). A shape (`shape`) maps the properties of the values to columns; a property that isn't a
column of the table is skipped. A column with a sequence that the insert doesn't set gets `_nextSequenceValue`.

**`_nextSequenceValue` must not write parameters.** In a multi-row insert, the SQL of the sequences that no row sets
is computed once (`_appendInsertSequenceColumns(..., true, ...)`) and repeated in every row: a parameter would be
pushed once and placed many times. Each dialect writes it as text (`nextval('<seq>')`, `next value for <seq>`,
`nextval(<seq>)`, `<seq>.nextval`).

Oracle writes a multi-row insert as a PL/SQL block (`begin insert …; insert …; end;`) and records the count of rows
for the runner (`_setForcedAffectedRowCount`): the driver gives no count of rows for a PL/SQL block, and the block
inserts one row per value (Oracle has no on conflict). Only an insert without returning reads it; with returning, the
count is the rows returned.

In an insert from a select (`_buildInsertFromSelect`), the sequences the select doesn't give are added to the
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
the conflict (`_isInsertOnConflictUpdateSetEmpty`). The assignments are resolved
(`_resolveInsertOnConflictUpdateSetColumns`, with the shape) without writing SQL, so that can be asked first.

Returning: the base writes ` returning …`; SQL Server writes ` output inserted.…` after the columns; Oracle writes
` returning … into <out binds>`; MySQL writes none. MariaDB before 10.5 and SQLite before 3.35 don't write the
returning of the id of a single-row insert (`containsInsertReturningClause` is `false`, and the runner reads the id of
the inserted row); any other returning is written as asked.

### Update

`_buildUpdate` writes `update <table> set …`, the from or joins, the where (a missing where is `MISSING_WHERE` unless
allowed) and the returning. MariaDB and MySQL write the other tables after the target (`_buildAfterUpdateTable`), the
others `from …`.

**The order of the assignments on MariaDB and MySQL.** Every other database computes each value of the set with the row
as it was before the update; MariaDB and MySQL compute them from left to right, and each one reads the value an earlier
assignment already wrote (with several tables, in no order MySQL promises). `_updateSetPropertiesInOrder` (and the same
analysis for `on duplicate key update`, `_analyzeAssignments`) reorders the assignments when that is enough (one table,
no cycle: one that reads a column goes before the one that writes it, the SQL otherwise the same); otherwise (a cycle
such as `set a = b, b = a`, or several tables) the columns involved are read with their value
before the update through a subquery correlated by the primary key (`updateOldRowColumns`,
`_appendUpdateOldRowColumn`). Nothing changes with `useSimultaneousAssignment` (MariaDB's `SIMULTANEOUS_ASSIGNMENT`).
When it can't be done (no primary key; an update with returning, which MariaDB answers without its rows; in
`on duplicate key update`, MySQL and MariaDB before 10.5, `_supportOldRowReadInOnDuplicateKeyUpdate`) it is
`UNSUPPORTED_QUERY`.

**The old values of an update** (`oldValues()`, a table whose alias is `_old_`):

| Database | How the returning reads the value before the update |
|---|---|
| PostgreSQL 18+ | `old.<col>` |
| PostgreSQL before 18 (the base, `_usesUpdateOldValueInFrom()`) | The target is aliased `_new_`, and the from is a subquery `(select _old_.*, <other columns as <alias or name of their table>__<col>> from <table> as _old_, <other tables> where … for no key update of _old_) as _old_`, joined to the target by its primary key (`NO_PRIMARY_KEY_FOUND` without one; `for update of _old_` when the set writes the key); the columns of the other tables are read from it (`fakeNamesOf`) |
| SQL Server | `deleted.<col>` in the `output` |
| MariaDB 13.0.1+ | `old_value(<col>)` |

MySQL, Oracle and SQLite don't offer `oldValues()` (a compile error on their connections), so the base path isn't
reached there, though SQLite overrides `_appendUpdateOldValueForUpdate` to write no lock.

### Delete

`_buildDelete` writes `delete from <table>`, the other tables (`using …` by default; `from …` on SQL Server; MariaDB and
MySQL `using <table>, …`), the where and the returning (or SQL Server's `output deleted.…`).

## The other files

**[`temporalSql.ts`](./temporalSql.ts)**: functions without state and types for the SQL of the temporal operations,
imported by the base and the dialects: `groupedSql` and `negatedSql` (parentheses only where needed; never `--`), the
nanoseconds of the fields of a duration (their names, in order, are `durationFieldNames` of
`nodes/durationOfFields.ts`), the operand `ZonedTextInstantOperand` (a `SqlPart`) (the instant of a zoned date and time
kept as text), the shapes of a difference, `constOperandOf` (the node of an operand that is a const), and
`operationOptionOf` and `operationValueOf`, which read the option and the first value of an operation reached by its
name (see below), today all temporal. The temporal hooks themselves are methods of `AbstractSqlBuilder` (`_addDuration`,
`_until`, `_zoned…`, `_duration…`) overridden per dialect. What the values mean, and the rules on zones, are in
[CONTRACT.md § 7](../queryRunners/CONTRACT.md#7-dates-and-times).

A conversion between a data type read as a `Date` and a Temporal one (`toPlainDate`, `toLocalDateTime`, ...; the
hooks `_toTemporalValue` and `_toDateValue`, the SQL as it is in every dialect) gives what the same column gives
declared with the other data type. So it adds no cast that changes the value: a SQL Server `datetime` keeps its steps
of 1/300 s (`.007`), and a cast to `datetimeoffset(7)` there would give another value than the column.

### An empty text as an operand

An empty text known when the query is built (`''`, or a constant whose value is `''`:
`_isEmptyTextKnownWhenTheQueryIsBuilt`) as an operand of a text operation is written as what it means, whatever
`allowEmptyString` says: without it the connection sends an empty text as null, and the operation would give null
where JavaScript gives a text. It costs one comparison per operand of these operations only.

- **`concat`, `concatIgnoringNull`**: the literal `''` takes the place of the operand (`t || ''`, `concat(t, '')`,
  `t + ''`), not dropped, so the conversion of the other operand stays (the text of a uuid on SQL Server). Oracle
  drops it instead: `''` is null there, and `concat_strict(t, '')` or the null check of the `case` would make it null.
  `_concat` of `OracleSqlBuilder` writes the other operand alone; in a chain, `_concatChainDropsValue` drops a value
  `''` and `_concatChainSql` skips a receiver `''`. Its `concatIgnoringNull` writes `''` with the native `||`.
- **The affix predicates** (`contains`, `startsWith`, `endsWith`, their `not` and `Insensitive` forms):
  `_likeAnyText` writes `<receiver> like '%'` (`not like '%'`), true for every text and null for a null one, with no
  escape, `lower`, `ilike` nor `collate`. The base predicates check it first; the insensitive ones then call
  `_…InsensitiveText`, the hook a dialect overrides (MariaDB and MySQL, SQL Server). So the null emulation of Oracle's
  affix patterns never sees an empty text.
- **`replaceAll`, `replaceAllInsensitive`**: an empty replacement is the literal `''` (`_appendReplaceOperand`,
  `_escapeRegexpReplacement`, whose dialect part is `_escapeRegexpReplacementText`). An empty text to look for: below.

A comparison with null is not a text operation: there an empty text known when the query is built is what the
connection sends, null without `allowEmptyString` (`_isNullWhenSent`), and on Oracle always, where an empty text is
null; the conversion of its position decides it (`_emptyTextSent`): a type adapter that sends an empty text as another
value makes it that value. It decides `isNull` and `isNotNull` of a constant, settled while the query is built, and the null check of the
`is` and `isNot` of SQL Server, so they give the rows of `is not distinct from` on the other databases. The conversion
runs while the SQL is built: a type adapter that throws for an empty text throws when the SQL of
`const('').isNull()` is built, and the query isn't sent.

### `replaceAll` with an empty text to look for

`replaceAll` and `replaceAllInsensitive` give what `String.prototype.replaceAll` gives: with an empty text to look for
(`'aBcb'.replaceAll('', 'X')` is `'XaXBXcXbX'`), the replacement at every position, also at the start and at the end.
The `replace` of every database gives the text as it is, so the base (`_replaceAllOrEmptyFind`) writes another way.
The dialect writes the replace itself in `_replaceText` and `_replaceTextInsensitive`.

- An empty text known when the query is built writes only `_replaceAllEmptyFind`, whatever `allowEmptyString` says;
  where the database has no way (`_supportReplaceAllEmptyFind` false) it writes `_replaceText` with the literal `''`,
  which gives the text as it is.
- A text to look for computed by the query (a column, an expression; not a constant, whose value is known), on a
  connection with `allowEmptyString`, writes `case when <_emptyTextCondition> then <_replaceAllEmptyFind> else
  <replace> end`. A text that isn't empty, a constant too, writes the replace alone.
- `_replaceAllEmptyFind` per database: PostgreSQL `regexp_replace(t, '', r, 'g')`; MariaDB and MySQL
  `concat(r, regexp_replace(t, '(?s)(.)', concat('<group 1>', r)))`, because MySQL rejects an empty pattern and MariaDB
  skips empty matches (and `(?:)` on MySQL gives `''` for an empty text, where JavaScript gives `r`); Oracle
  `regexp_replace(t, '()', r)`; SQL Server 2025 `regexp_replace(t, '(?:)', r)` (an empty pattern gives the text);
  SQLite `tsq_ci_replace(t, '', r)` with the functions of the library. The replacement goes through
  `_escapeRegexpReplacement`, so it stays literal.
- `_emptyTextCondition` doesn't compare with `''`: on MariaDB, MySQL (a `PAD SPACE` collation) and SQL Server `' ' = ''`
  is true. It is `char_length(x) = 0` on MariaDB and MySQL, `datalength(x) = 0` on SQL Server, `x = ''` on PostgreSQL
  and `length(x) = 0` on SQLite. Oracle has none: an empty text is null there, so a value of the query can't be told
  from null and writes the replace.
- Where the insensitive replace already gives the result for a text of the query
  (`_replaceTextInsensitivePutsEmptyFind`: PostgreSQL's `regexp_replace(..., 'gi')`, SQLite's `tsq_ci_replace`), it is
  written as it is.
- `_supportReplaceAllEmptyFind` is false where there is no way: MySQL before 8.0 and SQL Server before 2025, without
  `regexp_replace`, and SQLite without the functions of the library (a recursive query in a subquery would work, but
  its names can't take the place of a column of the query written without its table, and it repeats the text four
  times).
- MySQL gives a parameter without a value the character set binary, and the `replace` that escapes a text of the query
  for `regexp_replace` then gives a binary text, which `regexp_replace` rejects (`Character set … cannot be used in
  conjunction with 'binary'`). `_appendRegexpTextToEscape` writes such a parameter in `concat('', ?)`, which takes the
  character set of the text and keeps the collation of the other operands; a `cast(? as char)` takes the collation of
  the connection, and a column with another one fails (`Illegal mix of collations`).

### The text of a uuid in a comparison

The text of a uuid (`asString()`, `UuidTextType`) writes no conversion: its SQL is the uuid. Where the database keeps
that type (`_uuidTextKeepsTheUuidType()`: SQL Server's `uniqueidentifier`, MariaDB 10.7+ with `uuidStrategy` `'uuid'`)
a comparison with a text converts that text to a uuid: SQL Server fails for a text that isn't a uuid (`Conversion
failed when converting from a character string to uniqueidentifier`), MariaDB makes it NULL and gives the wrong rows
without an error (`notEquals('abc')` finds none). And SQL Server orders a `uniqueidentifier` by its last bytes first,
not as its text.

So `_uuidTextComparedAsText` decides, at the start of `_equals`, `_notEquals`, `_in`, `_notIn`, `_lessThan`,
`_greaterThan`, `_lessOrEqual`, `_greaterOrEqual`, `_between`, `_notBetween`, the `_is` and `_isNot` of MariaDB (SQL
Server's call `_equals`), and the branches of `_equalsInsensitive` and `_notEqualsInsensitive` that compare without
`lower` (with a collation, only the receiver: on MariaDB the `collate` after the other operand makes a text of it, a
native UUID too; SQL Server's override converts both, as it is, the case doesn't matter there), whether the text of the uuid is written as a text (`_appendUuidTextAsText`: `lower(convert(nvarchar(36), u))`,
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
it is, there and as a value of a fragment (`_appendFragmentParam`, `_appendRawFragmentParam`), the other place where the
text of a uuid is written as a char.

The `order by` of the text of a uuid writes it as a text (`_appendUuidTextAsText`) where the database would order the
uuid (`_isUuidTextOrderByEntry`: an `asString()` named by its column, written as an expression, or a column of a
compound that is one in every arm; not a column already converted by `uuidTextsAsText`). `_appendOrderByColumnAlias`
and `_appendOrderByColumnExpression` convert it once, guarded by `orderByUuidTextAsText`; the null check of the
`nulls first/last` emulation and the insensitive `lower(...)` / `collate` set that flag too, because they don't need
the text or already give it. On SQL Server a compound select is ordered over a wrapper
(`_needsCompoundUuidTextOrderByWrap`), and so is a distinct select (see the order by and its wrappers). In a distinct
select that orders only by what it selects, an `asString()` expression that isn't ordered over a wrapper is left as it
is, because only then is it the expression of the select.

### Oracle: `concat` and null

Oracle's `||` reads a null as an empty text: `'x' || null` is `'x'`, where every other database gives null. That shows
twice: a `concat` that gives a text where its type says it can be null, and an affix predicate (`startsWith`,
`contains`, ...) over a null term that becomes `like '%'` and finds every row instead of none. `_concat` and the affix
patterns are one seam on purpose: a `startsWith` that gives null while `concat` doesn't would only move the
difference. Each call picks one of three ways (per call, because the connection gives the builder its configuration
after its constructor):

- with `libraryFunctions`, the function of the library that gives null for a null operand
  (`_oracleConcatFunction`, written by `_concatSql`; the affix patterns nest it): it writes each operand once, and
  needs no parenthesis around it (`_needsParenthesis`);
- with `ignoreNullInConcat`, the native `||`, Oracle's own meaning;
- otherwise, null is given as on the other databases: `case when <a> is null or <b> is null … then null else a || b
  || … end`, one flat `case` over the whole chain. `_appendConcatNullCheck` writes the check over the operands that
  can be null when the query runs, with their params, before the ones of the value; `_concatChainSql` writes the
  value with no null handling. Both walk the operands of the chain directly, descending into a `_concat` operand: an
  operand that is any other operation (a concat inside `valueWhenNull`) is one leaf, with its own `case`. Without an
  operand that can be null the check is empty, no param has been pushed, and the bare `||` is written; a chain that
  already holds a null (`_concatChainIsNull`) is null. The affix patterns wrap their pattern the same way
  (`_poisonAffixPattern`), with the term written twice.

The `case` writes each operand that can be null twice, with its own params each time (the library never reuses a
placeholder): free for a column; the function of the library is there for an expensive operand. A `.concatIfValue()`
is a link of the chain even without a value, when only its operand goes (`_concatChainDropsValue`): as a leaf, a
receiver that is a concat would come back with its own `case`, which this level then writes twice, once per branch.
`concatIgnoringNull` is the native `||` whatever the configuration: it never gives null for a null operand.

### Oracle: `replaceAll` and null

Oracle's `replace` gives the text for a null text to look for and deletes each match for a null replacement (a null
text is an empty one there). `_replaceAllOrEmptyFind` of `OracleSqlBuilder` gives null as the other databases do,
unless `ignoreNullInConcat`: a null known when the query is built writes `null`; otherwise the text to look for and
the replacement that can be null when the query runs (`_canBeNullWhenTheQueryRuns`: not a constant, not `''`) are
checked first, `case when <f> is null [or <r> is null] then null else <replace> end`, their params before the ones of
the replace. The receiver needs no check (`replace` of a null text is null). It isn't a function of the library, even
with `libraryFunctions`: a PL/SQL function would lose the collation forced on its operands.

## Invariants and traps

- **Params are pushed in the order of the text.** A placeholder is the next param. Never write a piece of SQL with
  params and then drop it, and never compute a piece once and place it twice (`_nextSequenceValue`); to repeat a
  column with params, reuse its SQL only on databases whose placeholders can repeat (`_appendGroupBySelectColumn`,
  `_appendOrderBySelectColumnWithParams`); otherwise write it again with new params, write its position or wrap the
  query.
- **Context fields are saved and restored.** Every select resets `orderByOnWrapper`; every `_build…` restores
  `safeTableOrView`, `fakeNamesOf` and the root query; `_buildInlineSelect` restores `resultingOperation`.
- **The root query decides the outermost conversions.** `_ensureRootQuery` sets it only when unset, so a `with`, a
  subquery or the select of an insert is never the outermost query; `isOutermostQuery` and `_isCurrentRootQuery` must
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
- **The escaped names, kept.** The escaped name of a column (`_escapedColumnName`), of a table or view
  (`_escapedTableOrViewName`, not for a generated name) and of its alias (`_escapedTableOrViewAlias`) is computed once
  and kept in an array indexed by `connectionClassId` (the small id of the class of the connection, `connectionClassIdOf` in
  [sqlDataTypes](../sqlDataTypes/README.md#the-native-name-of-a-sql-data-type-kept)): what the library's `escape` gives depends
  only on the database. The array is a field of the `[impl]` of the table or view (`escapedNames`, `escapedAliases`) and
  of the node of the column (`escapedNames`). A connection whose class overrides `escape`, `isReservedKeyword` or `forceAsIdentifier`
  (the documentation invites it, and an override can depend on the instance, like its `compatibilityVersion`) keeps
  nothing: `keepsEscapedNames`, set when the connection is created, says it, and its names are escaped each time.
  A name used once (a `with`, a forced alias) is escaped each time.
- **A builder doesn't change the data it reads**, except `_buildInsertFromSelect` (see "Insert"): keep its `finally`.
- **No text ends early.** Every value goes as a parameter; the text written in the SQL can't close what holds it:
  - **Identifiers.** `_forceAsIdentifier` doubles the closing quote of the database inside the name (`"` on
    PostgreSQL, Oracle and SQLite, `` ` `` on MariaDB and MySQL, `]` on SQL Server: `_identifierOpenQuote` /
    `_identifierCloseQuote`). A name counts as already quoted (`_isQuotedIdentifier`, written as it is) only when it
    is a sequence of parts separated by dots, each quoted well (the closing quote doubled inside) or without quotes,
    with at least one quoted (`"s"."T"`, `[s].[t]`, `dbo.[Order]`): only starting and ending with the quote isn't
    enough, and nothing is stuck to a quoted part (`` `a`# `` is quoted). The characters of a part without quotes are
    those its database accepts there, `_unquotedNameRun`: letters, marks, digits, `_`, `$` and the dots between the
    parts on MariaDB and MySQL; the same on PostgreSQL and SQLite, but a part doesn't start with `$` (a parameter, or
    on PostgreSQL a text quoted with dollars); also `#` and `@` on Oracle (`V$SESSION`, `T#1`, `t@link`) and SQL Server
    (`#temp`, `##global`, `@table`). `#` starts a comment on MariaDB and MySQL, `#` and `@` are operators on
    PostgreSQL, and `#x`, `@x`, `$x` are parameters on SQLite. A name that isn't strict (a table, a view, a `with`, a
    sequence, a function or a procedure) is written as it is when it is a sequence of those runs and parts quoted with
    any quotes the database reads as the quotes of a name, stuck together or not (`_endOfQuotedNamePart` with
    `alternativeQuotes`: Oracle's `"S"."T"@remote`; SQL Server's `"` with `QUOTED_IDENTIFIER` on; SQLite's `` ` `` and
    `[...]`, which ends at its first `]`; MariaDB and MySQL's `"` with `ANSI_QUOTES`, only without a backslash, which
    escapes inside a text without that mode; PostgreSQL's `U&"..."`, with its `UESCAPE` when it isn't a backslash).
    Anything else is quoted, without an error: the database says whether that name exists. So a name that the
    database read well keeps its SQL, and one that would have broken it is now one name.
  - **Literals.** `_appendLiteralValue` (the values of a `CustomBooleanTypeAdapter`) and the keys of the objects of
    `aggregateAsArray` go through `_appendUnsafeLiteralValue`, which doubles `'` and, where it escapes
    (`_literalBackslash`, MariaDB and MySQL), `\`. SQL Server below 2025 writes the JSON as text: the key goes in as
    `JSON.stringify` writes it, inside that literal.
  - **Collations.** `_collationName` writes the name of a collation (`insensitiveCollation`, `replaceCollation`,
    `replaceInsensitiveCollation`, `.collate(...)`) as it is when it is made of the characters its database accepts
    there (`_unquotedCollationName`): letters, digits, `_` and `$`, not first on SQLite, and also `#` on Oracle and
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
Write each operand with `_appendSqlParenthesis` / `_appendValueParenthesis` so precedence comes from
`_operationsThatNeedParenthesis`.

**A dialect difference.** Find the hook of the base that writes that piece. If there is none, extract the piece of the
base into a new overridable method that keeps the base output byte for byte (the matrix proves no snapshot changes), and
override it. A yes/no of the database is a `_support…`; a per-query decision is a `_needs…`; a state the inner part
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
