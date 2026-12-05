# The query builders

This folder has the objects the user holds while writing a query: `connection.selectFrom(t)`, `insertInto(t)`,
`update(t)`, `deleteFrom(t)` and what each of their methods returns, plus the builders of fragments, of dynamic
conditions and of sequences. A query builder keeps what the user said and nothing more; when the query is executed (or
written inside another one) it hands itself to the SQL builder, which writes the SQL, and then it reads the rows the
query runner returns. Read the [README of `src/`](../README.md) for the place of this layer in the library.

Three things meet here:

- **The types the user sees** are the interfaces of [`src/expressions/`](../expressions/) (`SelectExpression`,
  `InsertExpression`, `ExecutableUpdate`, `DynamicConditionExpression`, ...): what each state of the query offers and
  what it returns. The class of a statement `implements` the interfaces of its states with `any` type arguments, and
  its methods take and return `any`. The connection returns it typed as the interface (most of the time through
  `as any`), so TypeScript checks the user's code against the interfaces, never against these classes.
- **The SQL builder** ([`src/sqlBuilders/`](../sqlBuilders/README.md)) writes the SQL. A query builder is also the data
  the SQL builder reads: the classes implement the data interfaces of
  [`SqlBuilder.ts`](../sqlBuilders/SqlBuilder.ts) (`PlainSelectData`, `CompoundSelectData`, `InsertData`,
  `UpdateData`, `DeleteData`), and the SQL builder reads their `__` fields directly
  (`_buildSelect(this, context)`, `_buildInsert(this, context)`, ...). A field of a query builder is therefore read in
  two folders: renaming one is a change of the SQL builders too.
- **The query runner** ([`src/queryRunners/`](../queryRunners/CONTRACT.md)) executes the SQL. The query builder chooses
  the type of the query (`'selectManyRows'`, `'insertReturningLastInsertedId'`, ...), gives the runner the params with
  the context of the query, and converts what comes back.

Who creates them: [`AbstractConnection`](../connections/AbstractConnection.ts) (`selectFrom`, `selectDistinctFrom`,
`selectFromNoTable`, `subSelectUsing`, `insertInto`, `update`, `updateAllowingNoWhere`, `deleteFrom`,
`deleteAllowingNoWhereFrom`, `fragmentWithType`, `aggregateFragmentWithType`, the `build*FragmentWith*Args*` methods,
`dynamicConditionFor`),
[`AbstractAdvancedConnection`](../connections/AbstractAdvancedConnection.ts) (`sequence`),
[`tableOrViewMembers.ts`](../internal/tableOrViewMembers.ts) (`virtualColumnFromFragment`) and
[`nullable.ts`](../typeSystem/nullable.ts) (`fragmentWithType` of a class of a data type of the user). The select also creates selects and compound selects of
its own (`union`, the recursive select).

## The files

| File | What it has |
|---|---|
| [`AbstractQueryBuilder.ts`](./AbstractQueryBuilder.ts) | The base of every statement: `__derive`, the cache of the SQL, the execution of a query that returns rows, the reading of the result, the check of the count of rows; the context of an execution (`__setQueryMetadata`, `__resultColumnsOf`) and `parseJsonPreservingNumbers` |
| [`AbstractMutationQueryBuilder.ts`](./AbstractMutationQueryBuilder.ts) | What the insert, the update and the delete share (`returning`, `customizeQuery`, `params`), and `AbstractSetsQueryBuilder`, the `*When` forms of the methods about the values to set |
| [`SelectQueryBuilder.ts`](./SelectQueryBuilder.ts) | `SelectQueryBuilder` (a plain select, also recursive) and `CompoundSelectQueryBuilder` (`union`, `intersect`, ...), with what they share in `AbstractSelect` |
| [`InsertQueryBuilder.ts`](./InsertQueryBuilder.ts) | The insert: of one row, of several, from a select, of the default values, with on conflict, returning |
| [`UpdateQueryBuilder.ts`](./UpdateQueryBuilder.ts) | The update, with its `from` and its joins |
| [`DeleteQueryBuilder.ts`](./DeleteQueryBuilder.ts) | The delete, with its `using` and its joins |
| [`sets.ts`](./sets.ts) | The modes of the methods about the values to set (`IF_VALUE`, `IF_SET`, ...) and the functions that apply them |
| [`joins.ts`](./joins.ts) | The joins of the select, the update and the delete, and the checks over a list of joins |
| [`FragmentQueryBuilder.ts`](./FragmentQueryBuilder.ts) | The builders of fragments of SQL (`sql\`...\``) and of the functions made of fragments |
| [`DynamicConditionBuilder.ts`](./DynamicConditionBuilder.ts) | The condition made from a dynamic filter (`dynamicConditionFor(...).withValues(filter)`) |
| [`SequenceQueryBuilder.ts`](./SequenceQueryBuilder.ts) | A sequence: its `nextValue()` and `currentValue()` |

## A query is immutable

Each method of a query returns a new query and leaves the one it is called on as it was. So the same query can be the
starting point of several:

```ts
const base = conn.selectFrom(tCustomer).where(tCustomer.active.isTrue())
const byName = base.select({ name: tCustomer.name })   // base is unchanged
const byId = base.select({ id: tCustomer.id })
```

### `__derive` and the copy constructors

A method starts with `const result = this.__derive()`, changes `result` and returns it. `__derive` is abstract in
`AbstractQueryBuilder`; each class of statement implements it with `new <Class>.__Copy(this)`, a **copy constructor**
kept as a private static of the class:

```ts
private static readonly __Copy = function SelectQueryBuilderCopy(this: SelectQueryBuilder, source: SelectQueryBuilder) {
    this.__sqlBuilder = source.__sqlBuilder
    this.__columns = source.__columns
    ...
} as unknown as QueryCopyConstructor<SelectQueryBuilder>
static {
    SelectQueryBuilder.__Copy.prototype = SelectQueryBuilder.prototype
}
```

It is a plain function called with `new` whose prototype is the one of the class (`QueryCopyConstructor`), so the copy
is an instance of the class without running its constructor. It writes **every field of the class, those of the
classes it extends included, by name, in the order a constructor of the class creates them**. Why:

- A generic copy (`Object.assign`, a loop over the keys) of an object with this many fields leaves it in dictionary
  mode on V8, which slows down the copy and every later read of a field; written by name in the body of a constructor,
  the fields go inside the object.
- The order is the one of a query just created, which the test below checks: V8 gives two objects the same hidden
  class when they get the same properties in the same order, so a copy and a query just created have one shape, and
  the code that reads their fields (the SQL builder, the reading of the result) sees one shape instead of several.
- The classes are compiled with the semantics of define for their fields (target `es2023`): a field declared without
  a value (`__where?: ... | undefined`) exists on the object, as `undefined`. So the copy writes it too, to keep the
  same fields in the same order.
- The fields keyed by a symbol that exist only for TypeScript (`[source]`, `[from]`, `[using]`, `[type]`,
  `[resultType]`, `[columnsType]`, ...) are written with `declare`: they don't exist at run time, and the copy doesn't
  write them. The one symbol field that exists, `[isSelectQueryObject]` of the selects (how a select is recognised, see
  [`symbols.ts`](../utils/symbols.ts)), is written by the copy.
- It lives in the body of the class, not next to it, so that it can write the fields that are `private` or
  `protected` (a function outside the class can't).

The classes with a copy constructor are `SelectQueryBuilder`, `CompoundSelectQueryBuilder`, `InsertQueryBuilder`,
`UpdateQueryBuilder` and `DeleteQueryBuilder`. `AbstractMutationQueryBuilder` creates no field (its abstract fields only
name what each statement has), so each statement creates and copies its own.

### What a copy shares and what it starts again

The copy **shares** every value of the query it comes from: the projection (`__columns`), the conditions, the lists of
tables, of joins, of the order by, the values to set, the customization. A method that changes one of them **replaces
it with a new one on the copy, never changes it in place**:

- a condition: `result.__where = this.__where ? this.__where.and(where) : where` (a value source is never changed
  once created; see the [README of the nodes](../nodes/README.md));
- a list: `concat` or `slice` before adding (`from`, `__join`, `orderBy`, `groupBy`, the `from` of the update, the
  `using` of the delete); the `Set`s of the select (`__groupByColumnNames`, `__havingColumnNames`) are copied before
  adding to them;
- the values to set: copied with `__copySets` before applying the method (see [The values to set](#the-values-to-set-setsts)).

A few helpers write on `this`, and they are called only on a copy just made, never on the query a method is called
on: `__addOrderBy` pushes to the copy's own `__orderBy` (`orderBy` and `orderByFromString` give it one with
`slice()` first); `__createSelectColumnReferences` adds to `__havingColumnNames`, which `having` copies first (or the
helper creates); `__getSetsForMultipleInsert` of the insert replaces the copy's `__sets` or `__multiple` with copies
and returns them to be changed; `__setOnConflictUpdate` of the insert gives the copy a new `__onConflictUpdateSets`.

The copy **starts again** what is computed from the fields, because the method is about to change one of them:

| Field | In the copy | Why |
|---|---|---|
| `__query` | `''` | the SQL of the query it comes from no longer describes the copy |
| `__params` | a new `[]` | the SQL builder fills them while writing `__query` |
| `__withs`, `__withsGenerated` | a new `[]`, `false` | the `with`s are found from the fields (`__generateWiths`) |
| `__requiredTablesOrViews` (select) | `undefined` | the optional joins that are written depend on what the query uses |
| `__recursiveSelect` (select) | `undefined` | the select that writes a recursive query is made for each query |

[`QueryBuilderCopies.test.ts`](../../test/runners/general/QueryBuilderCopies.test.ts) checks both halves: each copy
has the same own keys, in the same order, as a query just created, and a method changes only its own field plus
`__params` and `__withs`.

Not every method copies. A method that changes nothing may return the same query: the `*When` methods with `false`,
the `set*` methods of the update when the object given flattens to nothing, and the `disallow*` methods, which only check the values
already set and throw at the call (see [The values to set](#the-values-to-set-setsts)).

## Building the SQL

`query()` writes the SQL once and keeps it in `__query`; `params()` calls it when there is no SQL yet and returns
`__params`. The SQL builder pushes each parameter to `__params` through the `SqlBuildContext` created for it
(`new SqlBuildContext(this.__params)`). So executing the same query object again doesn't write its SQL again, and the
copy made by a method starts with no SQL (above).

Before writing, a query finds what it needs from its fields:

- **The `with`s.** `__generateWiths` walks every field that can carry a value source, a table or a view (tables,
  joins, conditions, values to set, returning, order by, limit, customization) and adds each `with` it reaches to
  `__withs`; `__withsGenerated` says it was done. The select does it in `__asSelectData`, the insert, the update and the
  delete in `query()` and `__toSql`.
- **The optional joins of a select.** With an `optionalJoin*`, `__asSelectData` computes `__requiredTablesOrViews`
  (`__generateRequiredTableOrView`): the tables used by the projection, the conditions, the group by, the order by, the
  customization and the `on` of the joins that aren't optional, and then, until nothing new is added, the tables used
  by the `on` of each optional join whose table is already required. The SQL builder writes an optional join only when
  its table is in that set.
- **The recursive select.** After `recursiveUnion*`, `__asSelectData` returns another select that writes it
  (`__buildRecursive`): a `with recursive` view whose body is the first part `union` the recursive part, and an outer
  select over that view with the projection, the order by, the limit and the offset. It is kept in `__recursiveSelect`.
  The order by, limit and offset given before `recursiveUnion*` belong to the first part; those given after, to the
  recursive query. A customization, given before or after, applies to the whole recursive query: `beforeWithQuery` and
  `afterWithQuery` go to the body of the `with`, the other hooks to the outer select, and `queryExecutionName` /
  `queryExecutionMetadata` stay on the select that is executed. The view gets a name unique among every recursive select (`recursive_select_<n>`, from a counter
  of the module), and each query writes it with a number of its own (`generatedNameOf` of `SqlBuildContext`), so the
  SQL doesn't depend on the queries defined before
  ([`RecursiveSelectNames.test.ts`](../../test/runners/general/RecursiveSelectNames.test.ts)).

`__asSelectData` returns the select itself (or the recursive one): the select is its own `SelectData`. Every user of a
select as data (a compound select, `forUseInQueryAs`, `forUseAsInlineQueryValue`, `forUseAsInlineAggregatedArrayValue`,
the insert from a select) goes through it, so the `with`s and the required tables are computed before the SQL builder
reads it.

A query builder is also a `SqlPart` (`AbstractQueryBuilder` extends it, see
[the protocol of the parts of a query](../nodes/README.md#the-protocol-of-the-parts-of-a-query)):
`__toSql(sqlBuilder, context)` writes it inside another query, with the context of
that query (its params, its position). That path doesn't use `__query`. An insert, an update or a delete goes inside
another query only as an argument of a `rawFragment` (`` connection.rawFragment`...${deleteQuery}...` ``,
[docs/queries/sql-fragments.md](../../docs/queries/sql-fragments.md)): its `with`s go up to the query that contains it
(`__addWiths` of `AbstractMutationQueryBuilder`), and nothing else does, because its tables, its old values and its
values for insert are its own, not the containing query's (the other walks of the discovery give the neutral answer
of `LibraryObject` there).

The checks that don't build the SQL walk the same fields: `__isAllowed` (whether every `allowWhen` is open) and
`__hasAggregation`. Each class walks its fields in `__isAllowed` and mirrors that walk in `__hasAggregation`, skipping
the tables (a table never carries an aggregate). The joins of the update and the delete have the three walks in
[`joins.ts`](./joins.ts) (`__addWithsOfJoins`, `__joinsAreAllowed`, `__joinsHaveAggregation`). A field added to a class goes in `__generateWiths`, `__isAllowed` and
`__hasAggregation` when it can carry a value source.

## Executing a query and reading its rows

Each `execute*` method follows the same steps:

1. `new QueryExecutionSource('Query executed at')`: the stack of the user's call, kept for the errors. The engine
   captures the frames there but formats the text of `stack` only when something reads it (an error, a query runner
   that reads `executionStack`); formatting it costs more than the rest of a mocked execution, so nothing reads it on
   the way of a query that succeeds. Its first line is the standard one of an `Error`:
   `QueryExecutionSource: Query executed at`.
2. `this.query()`.
3. `__setQueryMetadata(source, this.__params, sqlBuilder, resultColumns, this.__customization)`: the params of this
   execution, a copy of `__params` with a context of its own (where it was executed, the columns of the result, the
   configuration of the connection, the name and the metadata of the customization), which the query runner reads with
   `getQueryContext`. See [§4 of the contract](../queryRunners/CONTRACT.md#4-the-context-of-the-query). The columns of
   the result come from `__resultColumnsOf(columns, sqlBuilder)`: the projection flattened in the order the SQL builder
   writes it, each column under the key it is read from (`_resultColumnKey`), with its original type and the one its
   `transformProjection` requests.
4. The query runner's `executeQuery(<type of query>, this.__query, executionParams)`, through `__executeOneRow`,
   `__executeManyRows` or directly (the counts of the insert, the update and the delete, the ids of an insert).
5. The reading of the result (below), and the check of the count of rows when `min` or `max` is given.

**Errors.** Every failure is reported through the promise returned, made with the runner's own promise
(`createRejectedPromise`): the runners of synchronous databases only work with theirs. An error of the driver becomes a
`TsSqlQueryExecutionError` with the reason the runner reads from it (`getErrorReason`). An error thrown while building
the query is caught by the `try` of the `execute*` method and goes through `__rejectExecution`: an error that isn't of
the library, thrown before the query has SQL (its text is still empty), comes from the user's code (an error given to
`allowWhen`, a `transformValueToDB` of their own) and arrives as it is. The function under it, `__rejectedExecution`,
is shared with `executeProcedure` and `executeFunction` of the connection.

**Nothing to send.** Some executions resolve without sending a query: an insert of `values([])` (`[]`, `0`, `null`, or
`NO_RESULT` for `executeInsertOne`), an update with no column to set (`0`, `null`, `[]`, or `NO_COLUMN_SETS` for
`executeUpdateOne`). The check of `min` and `max` still runs on the count 0. The SQL is still built, so a query that
can't be built still rejects; for an insert of `values([])` it is empty text, which every driver rejects, so it isn't
sent.

**The count of rows.** `__checkRowCount` throws `MINIMUM_ROWS_NOT_REACHED` or `MAXIMUM_ROWS_EXCEEDED` with the verb of
the statement in the message ([`QueryRowCountErrors.test.ts`](../../test/runners/general/QueryRowCountErrors.test.ts)).
The insert counts what it got: the length of the rows or ids, 1 or 0 for one id, or the count the runner gives.

### Reading the result

- `__transformRow(row, read, index)` reads a row of the projection: `__transformRootObject` walks the properties of
  `__columns` (only the usable ones: `isUsableValue` skips a property starting with `__`, what isn't an object, and an
  object that is neither a group nor a nested object of the projection), reads each value by its name or by its `_resultColumnKey`, and converts it.
- `__transformValueFromDB` converts one value: the text of a uuid in lower case when the SQL builder asks for it
  (`_lowerCaseUuidTextReceived`), then the `transformValueFromDB` of the type adapter chain, with the context prepared by the SQL builder
  (`_prepareTypeAdapterReadContext`). A null for a required value throws `MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE`;
  an error of the conversion gets the index of the row and the path of the column.
- `__transformProjectedObject` reads a nested object of the projection and decides whether the object exists, by the
  projection rules of [`projectionRules.ts`](../complexProjections/projectionRules.ts): the same rules the types apply,
  so a change to one is a change to the other, and in the same order: rule 2 is checked only for an object without a
  value required in it (rule 1). Rule 2 (every value from the same left join) is
  `allValuesFromSameLeftJoin` of [`columnsFrom.ts`](../internal/columnsFrom.ts), shared with the columns of a compound
  select. Rule 3 needs no check here (a required value without a value already throws), and rule 4 is the object
  without any value, which is left out.
- `__transformAggregatedArray` reads an aggregated array: its JSON is parsed with `parseJsonPreservingNumbers` (text
  that isn't a JSON array throws `INVALID_JSON_RECEIVED_FROM_DATABASE`), and each element is read as a value, an
  object of the projection or a nested aggregated array; an element read as nothing is left out. An empty or missing
  array is `[]` when it is required, `null` otherwise. `__transformOneColumnValue` reads the only column of a query of one
  column, an aggregated array too.
- `__projectOptionalValuesAsNullable` (`projectingOptionalValuesAsNullable()`) writes `null` for a property without a
  value instead of leaving it out. A compound select keeps the one of its first select.

**The analysis of a nested object, once per reading.** What `__transformProjectedObject` needs that depends only on
the object, the SQL builder and its place in the row (its properties, their paths and keys, rule 2) is computed by
`projectedObjectInfoOf` on the first row and kept on the object itself, under a symbol, not enumerable. It is valid
only for one reading and one path: each execution takes a new number (`++readNumber`, a counter of the module), passed
down as `read`, and the kept info is used only when its `read` and `pathPrefix` match. The user can change a nested
object of the projection between two executions, use the same object at two places, or execute it on two connections
whose keys differ; each reading sees it as it is
([`ProjectionReadAnalysis.test.ts`](../../test/runners/general/ProjectionReadAnalysis.test.ts)). The library never
freezes a projection; an object of the user that can't be extended (`Object.isExtensible` is false: frozen, sealed)
can't keep it, and computes it on every row. The root object is walked without it.

**`parseJsonPreservingNumbers`.** `JSON.parse` turns every number into a double, so an integer past 2^53 is rounded,
and a reviver only sees the rounded value. The reviver's third argument (`context.source`) is the text of each
primitive: the parse gives each number as its text, and the conversion of its data type (`bigint`, `int`, `double`,
which accept text) reads it without loss. Without `context.source` it falls back to the plain parse. A
database whose driver decodes a `json` column into JavaScript numbers before the library sees it gets its outermost
aggregated array as text from the SQL builder (`_finalizeAggregatedArrayResult`, see the
[README of the SQL builders](../sqlBuilders/README.md)), so the text reaches this parse.

The reviver costs a call for every value of the JSON, so an aggregated array is parsed without it only when the
conversion of every value in it, at any level, gives the same result from a number as from its text, and nobody but
the library converts it. That is when the class of each value, apart from a type adapter without `transformValueFromDB`
(one that only says a SQL data type), is one of the data types of the library by identity: `IntType`, `DoubleType`,
`BooleanType` (and the boolean of a condition), `LocalDateType`, `LocalTimeType`, `LocalDateTimeType`, `PlainDateType`,
`PlainTimeType`, `PlainDateTimeType`, `PlainYearMonthType`, `PlainMonthDayType`, `DurationType`, `InstantType` and
`ZonedDateTimeType`.
An int, a double and a boolean read the text of a number as that number; a date, a time or a duration rejects both
(SQLite reads both as the same number). The rest keep the reviver:

- a text or a uuid: they read the text of a number of the database (a `'string'` over a numeric column), and reject a
  number;
- a bigint, an exact decimal, an enumeration: a number loses digits or is read differently;
- a class of the user, also one that extends a data type of the library: its `transformValueFromDB` receives the text,
  as the documentation of the data types of the user says;
- a value whose type adapter has a `transformValueFromDB`.

The answer is computed once per aggregated array and kept on it under a symbol (`needsTheTextOfItsNumbers`). A
connection of the user that overrides `transformValueFromDB` receives the text of every number too, so its arrays keep
the reviver: whether the class of the connection overrides it is computed once per class of connection, by its id
(`connectionConvertsFromDB`, like the native names of the SQL data types), looking at the prototype that declares the
method: the one of `AbstractConnection`, or of a connection of the library that overrides it and says so with the
static `libraryConversionFromDB` (`SqliteConnection`), is the library's.

## The select and the compound select

`AbstractSelect` has what both share: the projection, the order by, the limit and offset, the customization, the
executions, the compound operators, the uses inside another query.

- **The order by by name.** `orderBy('name')` checks that the name is a column of the select
  (`ORDER_BY_COLUMN_NOT_IN_SELECT`). `orderByFromString('name desc, other')` lowers the text, splits it by commas,
  finds each column in the projection ignoring case (nested ones with a dot: `'company.name'`) and accepts only the
  orderings of `OrderByMode` (`INVALID_ORDER_BY_ORDERING`). Both share `__addOrderByClauseFromString` / `__addOrderBy`.
- **The group by and the having.** `groupBy('name')` groups by the column of the select with that name
  (`GROUP_BY_COLUMN_NOT_IN_SELECT` when there is none) and remembers it in `__groupByColumnNames`. `groupByNonAggregatedColumns()` adds every column of the projection that uses a table and
  isn't an aggregate, and the columns outside the aggregate of a column that mixes both. `having(columns => ...)` gives
  the function references to the columns of the select (`__createSelectColumnReferences`: an object whose prototype is
  the column, written by the SQL builder as the select list writes it), and remembers them in `__havingColumnNames`.
- **The compound.** `union`, `intersect`, `except`, `minus` and their `All` forms create a
  `CompoundSelectQueryBuilder` with the `SelectData` of both selects. Its columns are made from the first select's
  (`createColumnsFrom`), its `__subSelectUsing` merges both without repeating one. A compound of a compound nests: the
  code reads left to right.
- **Inside another query.** `forUseInQueryAs(name)` is a `WithViewImpl` over the select's data;
  `forUseAsInlineQueryValue()` a value source of the select; `forUseAsInlineAggregatedArrayValue()` an aggregate over a
  copy of the data marked `__asInlineAggregatedArrayValue`, so the select itself is still usable as it is. A recursive
  select used with `forUseInQueryAs` builds its views for that use, named as given; its order by, limit, offset and
  customization go where they can be written. The outer select that writes a recursive query when it is executed
  doesn't exist inside another query, so its hooks are placed one by one, by a list of the hooks that have a place
  (a hook not in it, also one added later, is dropped rather than written where its SQL can't go):
  - `beforeQuery` and `afterQuery` go to the body of the `with` (the union of the first part and the recursive one), as
    in a `with` of a select that isn't recursive;
  - without an order by, a limit, an offset or the hooks of the order by, the recursive view itself is the `with`
    named as given, and `afterSelectKeyword`, `beforeColumns` and `customWindow` are dropped: the body of the `with`
    is a compound, with no select list of its own;
  - with any of them, a second `with` named as given wraps the recursive one
    (`<name> as (select ... from <recursive view> order by ... limit ...)`), because an order by or a limit can't go
    on the recursive part; that wrapping select carries the order by, the limit, the offset, `beforeOrderByItems`,
    `afterOrderByItems`, `afterSelectKeyword`, `beforeColumns` and `customWindow`.
- **`executeSelectPage`.** It sends two queries, the page and the count, through the runner's `executeCombined`; with
  `count` already given in its argument it sends only the page, with `data` only the count. The count
  (`__buildSelectCount`) is the same query without the page: for a select without `distinct`, group by, customization,
  connect by or aggregate it is `select count(*)` over its tables, joins and where; otherwise, and always for a
  compound, it wraps the select in a `with` named `result_for_count`. The wrapped data is a spread of
  `__asSelectData()` (`{...data}`): a plain object without the methods of the class, whose fields can be changed without
  touching the select. `__dropPaginationForCount` removes from it the limit, the offset, the order by and the
  customizations of the order by (`beforeOrderByItems`, `afterOrderByItems`); the other customizations stay, because
  they decorate the statement.

The select is the only statement that sends more than one query, as the [golden rule](../../CLAUDE.md) allows for
`executeSelectPage`.

## The insert

The insert has one class for every form; which SQL it writes depends on its fields (`query()` and `__toSql`):

| Form | Made by | Fields | Written by |
|---|---|---|---|
| One row | `set*`, `values(object)`, `dynamicSet` | `__sets` | `_buildInsert` |
| Several rows | `values([...])` | `__multiple` (one object per row), `__isMultiple` | `_buildInsertMultiple` |
| From a select | `from(select)` | `__from` | `_buildInsertFromSelect` |
| Default values | `defaultValues()` | `__sets` is the constant `DEFAULT_VALUES` of the module, compared by identity | `_buildInsertDefaultValues` |

`values([row])` with one row is an insert of one row marked `__isMultiple`, so the id it returns is an array.

`DEFAULT_VALUES` keeps its identity because nothing can change the sets after `defaultValues()`: it is offered only
before any value is given, and its state (`CustomizableExecutableInsertDefaultValues` of
[`expressions/insert.ts`](../expressions/insert.ts)) has only the returning, `customizeQuery` and the executions, no
method about the values to set, so `__copySets` never copies it.

- **The shape.** `shapedAs(shape)` maps the properties of the object given to `set` to the columns; `extendShape` adds
  to it without overriding a property already mapped (`INVALID_SHAPE_OVERRIDE`). Nested objects and their paths are
  flattened by [`columnPaths.ts`](../utils/columnPaths.ts) (`__flattenSets`, `__flattenShape`, `__expandColumnNames`).
- **On conflict.** `onConflictOn(...columns)` or `onConflictOnConstraint(...)` sets the target, with its `where`
  (`__onConflictOnColumnsWhere`); `doNothing` / `onConflictDoNothing` sets `__onConflictDoNothing`; `doUpdateSet*` /
  `onConflictDoUpdate*` creates `__onConflictUpdateSets` (with the shape of the insert copied to
  `__onConflictUpdateShape`). **From then on, the methods about the values to set (`set*`, `ignore*`, `keepOnly`,
  `disallow*`, `extendShape`) apply to the sets of the update**, and `where` to its `__onConflictUpdateWhere`.
  `__valuesForInsert` keeps the `valuesForInsert()` pseudo-table the update refers to; the MySQL SQL builder reads it
  to know whether the insert needs its row alias (`as _new_`).
- **`returningLastInsertedId()`** finds the only autogenerated primary key of the table and keeps it in `__idColumn`, or
  throws `NO_AUTOGENERATED_ID_COLUMN_FOUND` at the call. `executeInsert` then uses `'insertReturningLastInsertedId'`
  for one row, `'insertReturningMultipleLastInsertedId'` for several or from a select, and reads each id with the type
  adapter of the column, without the conversion of its SQL (`__readInsertedId`). Without a conflict that can skip the
  row (a do nothing, a `where` of the update, or an update left with no column, sent as a do nothing), a missing id is
  an error.

## The update and the delete

They share the `where` (several are joined with `and`), `__allowNoWhere` (given by `updateAllowingNoWhere` /
`deleteAllowingNoWhereFrom`; the SQL builder throws `MISSING_WHERE` without it), the returning and the joins:

- the update has `from(table)` (`__froms`), the delete `using(table)` (`__using`);
- both have `join`, `innerJoin`, `leftJoin`, `leftOuterJoin` and `on`, from [`joins.ts`](./joins.ts).

The update's `returning` also keeps `__oldValues`: the table of the old values the projection refers to, which the SQL
builder writes. `__hasColumnsToSet` decides whether there is anything to update: with a shape, any value set; without
one, only a property that is a column of the table (the object given to `set` can have others).

### The joins (`joins.ts`)

`__addJoin` returns a copy with the join at the end of a new list `__joins`, without its `on`. `__addOnToLastJoin`
returns a copy whose list has a new last join with the condition (joined with `and` to an `on` already there). So the
join is in `__joins` as soon as it is written, and the checks that don't build the query (`__isAllowed`,
`__hasAggregation`) see it and its `on`; and an `on` added to a query already built adds to its last join and leaves
the query it comes from as it was
([`UpdateDeleteJoins.test.ts`](../../test/runners/general/UpdateDeleteJoins.test.ts)).

The select adds its joins with `__addJoin` too; an `optional*Join` asks it to mark the join `__optional`, and marks the
select `__hasOptionalJoin` itself (`__join`). Its `on` is `__addOnToLastJoin` too, which keeps the mark.

## The values to set (`sets.ts`)

The insert and the update offer the same family of methods about the values to set. Each one is a mode, the sum of a
flag about the new value and at most one about the value already set for the column:

| Flag | The value is set or removed only when |
|---|---|
| `IF_VALUE` | the new value is a value (`_isValue`) |
| `IF_SET` | the column is already set |
| `IF_NOT_SET` | the column isn't set |
| `IF_HAS_VALUE` | the column is set with a value |
| `IF_HAS_NO_VALUE` | the column isn't set, or set with no value |

`setIfNotSetIfValue` is `IF_NOT_SET | IF_VALUE`, `ignoreIfHasValue` is `__ignoreSets` with `IF_HAS_VALUE`,
`ignoreAnySetWithNoValue` is `__keepOnlySets` keeping none with `IF_HAS_NO_VALUE`, and so on. The functions of the
file apply a mode to an object of values to set: `__applySets` (`set*`), `__applySetsForAll` (`setForAll*`, each row
compared with its own values), `__ignoreSets`, `__keepOnlySets`, `__disallowSets` and `__disallowOtherSets`. They
change the object they are given, in place: **the caller gives them a copy** (`__copySets`, or the rows copied by
`__getSetsForMultipleInsert`), because the object of the values to set is shared with every query derived from the
same one ([`InsertImmutability.test.ts`](../../test/runners/general/InsertImmutability.test.ts)).

The `disallow*` methods check the values already set when they are called and throw `DISALLOWED_BY_QUERY_RULE` (or
the error given, with `disallowedProperty` and, for a row of a multiple insert, `disallowedIndex`). They change
nothing and return the same query. The `*When(when, ...)` forms of `AbstractSetsQueryBuilder` call the method only
when `when` is true.

## The other builders

- **`FragmentQueryBuilder`** is what `fragmentWithType(...)` returns: its `sql` tag creates a value source of a fragment
  (`__createFragment`) with the class of the data type, the optionality and the adapter given. `FragmentFunctionBuilder`
  (`buildFragmentWithArgs`) makes a function whose arguments that aren't value sources become constants of the type of
  their `Argument`. `FragmentFunctionBuilderIfValue` (`buildFragmentWithArgsIfValue`) returns the neutral condition of
  the `*IfValue` operations when an optional argument in value mode has no value, with the optionality of the condition
  the function builds. `FragmentFunctionBuilderMaybeOptional` (`buildFragmentWithMaybeOptionalArgs`) gives the result the optionality its arguments give. The
  aggregate forms mark the result `__isAggregate`. The function of the user can return one of its arguments, so what the
  builder changes on the result goes on a copy (`__copyOfValueSource`).
- **`DynamicConditionBuilder`** turns a filter object into a condition: `and`, `or` and `not`, the extensions of the
  user, nested objects of the definition, and for a column the operations its data type exposes to filters
  (`[filterOperation]` of the class, see the [README of the type system](../typeSystem/README.md)), also by an alias
  the class declares, like a name of version 1 that version 2 renamed (`smaller` for `lessThan`). An operation the
  value source of the column doesn't have throws `DYNAMIC_CONDITION_UNKNOWN_OPERATION`. An empty value
  adds no condition, except for `is`, `isNot` and the `*IfValue` operations. An operation without parameters takes
  `true` or `false` (its negation). What doesn't fit throws a `DYNAMIC_CONDITION_*` reason with the path of the filter.
- **`SequenceQueryBuilder`** creates the value source of `nextValue()` and `currentValue()` of a sequence.

None of them is a statement: they have no `__derive` and nothing to execute.

## Invariants and traps

- **A field of a statement is in its copy constructor**, in the order the class creates it. Missing, it is lost on the
  next method called; out of order, the copy no longer has its fields in the order of a query just created.
  `QueryBuilderCopies.test.ts` fails in both cases.
- **Never change a shared value in place.** Lists, sets, objects of values to set and conditions are shared by every
  query derived from the same one. Replace them on the copy. The helpers that change in place (`__addOrderBy`,
  `__createSelectColumnReferences`, the functions of `sets.ts`) are called only on what the copy just got as its own.
- **A copy starts its cache again**: `__query`, `__params`, `__withs`, `__withsGenerated`, and on the select
  `__requiredTablesOrViews` and `__recursiveSelect`. A new cached field joins that list.
- **Keep the `__isAllowed` / `__hasAggregation` / `__generateWiths` walks complete.** A field that can carry a value
  source and isn't walked is a `with` not written, an `allowWhen` not seen, an aggregate not detected.
- **The fields are the SQL builder's data.** Renaming or changing the meaning of a `__` field of a statement changes
  the data interfaces of [`SqlBuilder.ts`](../sqlBuilders/SqlBuilder.ts) and the SQL builders that read them.
- **The reading and the types follow the same projection rules.** A change to the reading of nested objects is a
  change to [`projectionRules.ts`](../complexProjections/projectionRules.ts) and to
  [`columnsFrom.ts`](../internal/columnsFrom.ts), and the other way round.
- **The code of this folder runs on each query** (building, executing, reading every row): the rules of
  [CLAUDE.md](../../CLAUDE.md) about garbage hold here. The kept info of a projected object is the precedent of a cache
  under a hidden symbol, valid for one reading.
- **Only the query the user asked for.** The executions send their query and nothing else; the only exception here is
  `executeSelectPage`.

## How it is tested

- The test matrix (`test/db/<db>/<version>/<connector>/`) asserts the SQL, the params and the result of every
  statement on every database; the query builders are reached through it.
- [`test/runners/general/`](../../test/runners/general/) has the tests of what this folder guarantees on its own:
  - `QueryBuilderCopies.test.ts`: the fields of the copies, and what a copy shares;
  - `InsertImmutability.test.ts`: an insert derived with a method about the values to set (also on conflict) leaves
    the insert it comes from with the same SQL and params;
  - `UpdateDeleteJoins.test.ts`: an `on` after building, and the checks that see the last join;
  - `ProjectionReadAnalysis.test.ts`: a projection changed between executions, used twice, or read by two databases;
  - `RecursiveSelectNames.test.ts`: the names of the recursive selects of a query;
  - `QueryRowCountErrors.test.ts`: the messages of `min` and `max`;
  - `DynamicConditionRenamedRules.test.ts`: `withValues` applies the names of version 1 that version 2 renamed;
  - `ProjectionRulesCompound.test.ts` (an object of a left join read from a compound select),
    `ProjectionPropertyNames.test.ts` (a property named as one every object inherits) and `OrderByOfWrapper.test.ts`
    (a select in the order by of a wrapped query), which reach this folder and the SQL builders.
- The benchmark ([`test/bench/`](../../test/bench/README.md)) measures building queries (`build.select-*`,
  `build.compound-union`, `build.insert-many`, `build.update-set-variants`, `build.dynamic-condition`) and reading
  results. A change to `__derive`, a copy constructor, a method of a statement or the reading is measured with it
  before and after.

## Extending

- **A new field of a statement.** Declare it in the class (with `| undefined` when it can be assigned `undefined`),
  write it in the copy constructor of the class at the position the class creates it (a field of `AbstractSelect` goes
  in both copy constructors of the selects), add it to the data interface of `SqlBuilder.ts` when the SQL builder reads
  it, and walk it in `__generateWiths`, `__isAllowed` and `__hasAggregation` when it can carry a value source. A field
  that only exists for TypeScript is a `declare`.
- **A new method.** Declare it in the interfaces of [`src/expressions/`](../expressions/) for the states that offer it;
  implement it here with `__derive()`, replacing the value it changes. If it is a variant of an existing one, share
  the core in a helper of the class (as `__setColumns`, `__addOrderByClauseFromString`), not by building a string and
  delegating.
- **A new mode of the values to set.** A flag in `sets.ts` and its case in `currentValueMatches`; then the methods of
  the insert and the update, and their `*When` forms in `AbstractSetsQueryBuilder`.
- **A new `execute*` method.** Follow the steps of [Executing a query](#executing-a-query-and-reading-its-rows): build
  in the `try`, `__setQueryMetadata` with the columns of the result, a type of query the runners know, the reading
  through `__executeOneRow` / `__executeManyRows`, every failure through the runner's promise.
- **A new statement.** A class that extends `AbstractQueryBuilder` (or `AbstractMutationQueryBuilder`), its copy
  constructor and `__derive`, its data interface and `_build*` method in the SQL builder, its interfaces in
  `src/expressions/`, its creation in the connection, and a case in `QueryBuilderCopies.test.ts`.

## Casts that stay

The casts left in this folder are where the types and the run time differ on purpose:

- The copy constructors are typed `QueryCopyConstructor<T>` through `as unknown as`, because they are `function`s with a `prototype`.
- A left join receives the public `ForUseInLeftJoin<...>`, which TypeScript doesn't take for the `AnyTableOrView` the builder keeps.
- `groupByNonAggregatedColumns` adds `DBColumn`s (what `__registerRequiredColumn` collects) to the group by, a list of `AnyValueSource`; a recursive `with` reads the columns of its view by name; an insert from a select keeps the select builder as its `SelectData`; the holder of `projectedObjectInfoKey` is a hidden property under a symbol.
