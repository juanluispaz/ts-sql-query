# The query builders

This folder has the objects the user holds while writing a query: `connection.selectFrom(t)`, `insertInto(t)`,
`update(t)`, `deleteFrom(t)` and what each of their methods returns, plus the builders of fragments, of dynamic
conditions and of sequences. A query builder keeps what the user said and nothing more; when the query is executed (or
written inside another one) it hands itself to the SQL builder, which writes the SQL, and then it reads the rows the
query runner returns. Read the [README of `src/`](../README.md) for the place of this layer in the library.

Three things meet here:

- **The types the user sees** are the interfaces of [`src/expressions/`](../expressions/) (`SelectExpression`,
  `InsertExpression`, `ExecutableUpdate`, `DynamicConditionExpression`, ...): what each state of the query offers and
  what it returns. The class of a statement serves every state of those interfaces without implementing them (see
  [A statement and its states](#a-statement-and-its-states)). The connection returns it typed as the interface of the
  state it starts in, through `startedIn`, so TypeScript checks the user's code against the interfaces, never against
  these classes.
- **The SQL builder** ([`src/sqlBuilders/`](../sqlBuilders/README.md)) writes the SQL. A query builder is also the data
  the SQL builder reads: the classes implement the data interfaces of
  [`SqlBuilder.ts`](../sqlBuilders/SqlBuilder.ts) (`PlainSelectData`, `CompoundSelectData`, `InsertData`,
  `UpdateData`, `DeleteData`), and the SQL builder reads their `__` fields directly
  (`buildSelect(this, context)`, `buildInsert(this, context)`, ...). A field of a query builder is therefore read in
  two folders: renaming one is a change of the SQL builders too.
- **The query runner** ([`src/queryRunners/`](../queryRunners/CONTRACT.md)) executes the SQL. The query builder chooses
  the type of the query (`'selectManyRows'`, `'insertReturningLastInsertedId'`, ...), gives the runner the params with
  the context of the query, and converts what comes back.

Who creates them: [`AbstractConnection`](../connections/AbstractConnection.ts) (`selectFrom`, `selectDistinctFrom`,
`selectFromNoTable`, `subSelectUsing`, `insertInto`, `update`, `updateAllowingNoWhere`, `deleteFrom`,
`deleteAllowingNoWhereFrom`, `fragmentWithType`, `aggregateFragmentWithType`, the `build*FragmentWith*Args*` methods,
`dynamicConditionFor`),
the connections with sequences ([`connectionMembers.ts`](../connections/connectionMembers.ts), `sequenceOf`, behind `sequence`),
[`tableOrViewMembers.ts`](../tables/tableOrViewMembers.ts) (`virtualColumnOfFragment`, behind `virtualColumnFromFragment`) and
[`nullable.ts`](../typeSystem/nullable.ts) (`fragmentWithType` of a class of a data type of the user). The select also creates selects and compound selects of
its own (`union`, the recursive select).

## The files

| File | What it has |
|---|---|
| [`AbstractQueryBuilder.ts`](./AbstractQueryBuilder.ts) | The base of every query the user holds, a facade over its data (`QueryData` of [`../nodes/QueryData.ts`](../nodes/QueryData.ts)); `facadeConstructorOf`, the only way a query is created; over the data, the execution of a query that returns rows, the reading of the result, the check of the count of rows and `parseJsonPreservingNumbers`; the context of an execution (`executionContextOf`, and `unnamedResultColumn` for a column without an alias) |
| [`AbstractMutationQueryBuilder.ts`](./AbstractMutationQueryBuilder.ts) | What the insert, the update and the delete share (`returning`, `customizeQuery`, `params`), and `AbstractSetsQueryBuilder`, the `*When` forms of the methods about the values to set |
| [`SelectQueryBuilder.ts`](./SelectQueryBuilder.ts) | `SelectQueryBuilder` (a plain select, also recursive) and `CompoundSelectQueryBuilder` (`union`, `intersect`, ...), with what they share in `AbstractSelect` |
| [`InsertQueryBuilder.ts`](./InsertQueryBuilder.ts) | The insert: of one row, of several, from a select, of the default values, with on conflict, returning |
| [`UpdateQueryBuilder.ts`](./UpdateQueryBuilder.ts) | The update, with its `from` and its joins |
| [`DeleteQueryBuilder.ts`](./DeleteQueryBuilder.ts) | The delete, with its `using` and its joins |
| [`sets.ts`](./sets.ts) | The modes of the methods about the values to set (`IF_VALUE`, `IF_SET`, ...) and the functions that apply them |
| [`joins.ts`](./joins.ts) | The joins of the select, the update and the delete, and the checks over a list of joins |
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

### The query and its data

The query the user holds is a **facade**: it has only its public methods and, under the key `[impl]`
([`../nodes/impl.ts`](../nodes/impl.ts)), its **data**, an instance of the class of data of its statement
(`PlainSelectData`, `CompoundSelectData`, `InsertData`, `UpdateData`, `DeleteData`, all extending `QueryData` of
[`../nodes/QueryData.ts`](../nodes/QueryData.ts)). The data has the fields with plain names, which the SQL builder reads
(it receives the data, never the query), and the methods only the library calls; the query has no field of its own,
so the names of the API and of the data never meet. A select is recognised by the class of its data
(`SelectQueryData`, with `selectDataOf` of [`../nodes/inlineSelect.ts`](../nodes/inlineSelect.ts)), whether the value
is the query or its data.

A method of the query derives the data, changes the copy and returns a new query over it:

```ts
where(condition: LogicalOperand): SelectQueryBuilder {
    const result = this[impl].derive()
    result.where = ...
    return new SelectQueryBuilderOf(result)
}
```

A query is created only with the constructor `facadeConstructorOf` gives each class (`SelectQueryBuilderOf`,
`InsertQueryBuilderOf`, ...): it writes `[impl]` on an object with the prototype of the class, without running the
constructors of the classes it extends, which have nothing to do and cost time and memory on each method. A method
shared by several classes (`projectingOptionalValuesAsNullable`, `customizeQuery`, `returning`, `orderBy`, ...) creates
its query with `facadeOf` of its class. A method that changes nothing may return the same query.

## A statement and its states

The interfaces of a statement in [`src/expressions/`](../expressions/README.md) describe each of its states: what the
state offers, and a compile error (`CompileError`, `NotOnThisDatabase`) where a member isn't available. One class per
statement serves them all (`SelectQueryBuilder` and `CompoundSelectQueryBuilder`, `InsertQueryBuilder`,
`UpdateQueryBuilder`, `DeleteQueryBuilder`), and it doesn't `implements` them: a state can't be implemented (its
members that are compile errors aren't methods), and the instantiation with `any` would force every method of the class
to return `any`. So:

- its methods return the class (a method of a base, the base class: `facadeOf` is narrowed in each base), take their
  real parameters (the light shapes, an object for the sets, the names of the columns), and its executions return what
  they give at run time (`Promise<number>`, `Promise<unknown>`, `Promise<unknown[]>`);
- the connection starts a query through `startedIn<STATE>(query)` of [`AbstractQueryBuilder.ts`](./AbstractQueryBuilder.ts),
  the one named bridge to the state its factory declares, inferred from its return type. Comparing the class with the
  state, directly or by variance, would cost the compiler in `src` and in every cell, and doesn't compile for the
  select, whose first state has `CLAUSES = never`;
- [`undistributed/statementConformance.ts`](../undistributed/statementConformance.ts), checked by the compiler with
  `src/` (`bun run validate`) and never run, checks what an `implements` would check, and more: that the class has
  every member each interface offers, in its instantiation with `any` and in the states a query goes through taken from
  the public API, that each overload of a member (up to 8) passes its arguments to the method of the class, the
  parameters compared one way (a method compared with a method is bivariant, which would let a narrower parameter pass),
  that what the class returns serves what the state returns (the same type, a wider one that erases what only the state
  knows, a class of a statement for the next state, or an object of the library with the marks of the public type it
  hides), and that a member that isn't a method has a type the state accepts. It doesn't see a parameter the class makes
  required where the state has it optional (TypeScript doesn't compare it), a generic parameter but by its constraint,
  nor the return of a generic signature. A new member of an interface, or a new state, goes there too;
  `measure:compiler conformance` measures its cost.

The execution and the reading of the rows are functions of [`AbstractQueryBuilder.ts`](./AbstractQueryBuilder.ts) over
the data (`executeOneRow(data, ...)`): `QueryData` lives in the layer of the nodes, which asks whether a value is a
select, and can't import the data types the reading needs. The walks of the discovery over the columns of a query
(`registerTableOrViewWithOfColumns`, ...) are functions of [`../tables/queryColumns.ts`](../tables/queryColumns.ts).

### `derive` and the copy constructors

`derive` is abstract in `QueryData`; each class of data implements it with `new <Class>.Copy(this)`, a **copy
constructor** kept as a private static of the class:

```ts
private static readonly Copy = function PlainSelectDataCopy(this: PlainSelectData, source: PlainSelectData) {
    this.sqlBuilder = source.sqlBuilder
    this.columns = source.columns
    ...
} as unknown as QueryCopyConstructor<PlainSelectData>
static {
    PlainSelectData.Copy.prototype = PlainSelectData.prototype
}
```

It is a plain function called with `new` whose prototype is the one of the class (`QueryCopyConstructor`), so the copy
is an instance of the class without running its constructor. It writes **every field of the class, those of the
classes it extends included, by name, in the order a constructor of the class creates them**. Why:

- A generic copy (`Object.assign`, a loop over the keys) of an object with this many fields leaves it in dictionary
  mode on V8, which slows down the copy and every later read of a field; written by name in the body of a constructor,
  the fields go inside the object.
- The order is the one of the data of a query just created, which the test below checks: V8 gives two objects the
  same hidden class when they get the same properties in the same order, so a copy and the data of a query just
  created have one shape, and the code that reads their fields (the SQL builder, the reading of the result) sees one
  shape instead of several.
- The classes are compiled with the semantics of define for their fields (target `es2023`): a field declared without
  a value (`where?: ... | undefined`) exists on the object, as `undefined`. So the copy writes it too, to keep the
  same fields in the same order.
- The fields keyed by a symbol that exist only for TypeScript (`[source]`, `[from]`, `[using]`, `[queryState]`,
  `[resultType]`, `[columnsType]`, ...) are declared on the query with `declare`: they don't exist at run time.
- It lives in the body of the class, not next to it, so that it can write the fields that are `private` or
  `protected` (a function outside the class can't).

The classes with a copy constructor are `PlainSelectData`, `CompoundSelectData`, `InsertData`, `UpdateData` and
`DeleteData`. `MutationData` creates no field (its abstract fields only name what each statement has), so each
statement creates and copies its own.

### What a copy shares and what it starts again

The copy **shares** every value of the query it comes from: the projection (`columns`), the conditions, the lists of
tables, of joins, of the order by, the values to set, the customization. A method that changes one of them **replaces
it with a new one on the copy, never changes it in place**:

- a condition: `result.where = andConditionNode(this.where, condition)`, the node of the `and` of both (a value source
  is never changed once created; see the [README of the nodes](../nodes/README.md)). Every condition of a query (the
  `where` of a select, an update or a delete, the `having` of a select, the `on` of a join, the `start with` and
  `connect by` of Oracle and the `where` of an `on conflict`) is kept as the node of the condition, classified where it
  enters ([`CONVENTIONS.md` §1](../CONVENTIONS.md#1-library-objects-and-their-protocol));
- a list: `concat` or `slice` before adding (`from`, `join`, `orderBy`, `groupBy`, the `from` of the update, the
  `using` of the delete); the `Set`s of the select (`groupByColumnNames`, `havingColumnNames`) are copied before
  adding to them;
- the values to set: copied with `copySets` before applying the method (see [The values to set](#the-values-to-set-setsts)).

A few helpers write on `this`, and they are called only on a copy just made, never on the query a method is called
on: `addOrderBy` pushes to the copy's own `orderBy` (`orderBy` and `orderByFromString` give it one with
`slice()` first); `createSelectColumnReferences` adds to `havingColumnNames`, which `having` copies first (or the
helper creates); `getSetsForMultipleInsert` of the insert replaces the copy's `sets` or `multiple` with copies
and returns them to be changed; `setOnConflictUpdate` of the insert gives the copy a new `onConflictUpdateSets`.

The copy **starts again** what is computed from the fields, because the method is about to change one of them:

| Field | In the copy | Why |
|---|---|---|
| `query` | `''` | the SQL of the query it comes from no longer describes the copy |
| `params` | `undefined` | created when the SQL is written, the only time the SQL builder fills them |
| `withs`, `withsGenerated` | a new `[]`, `false` | the `with`s are found from the fields (`generateWiths`) |
| `requiredTablesOrViews` (select) | `undefined` | the optional joins that are written depend on what the query uses |
| `recursiveSelect` (select) | `undefined` | the select that writes a recursive query is made for each query |

[`QueryBuilderCopies.test.ts`](../../test/runners/general/QueryBuilderCopies.test.ts) checks both halves on the data:
a query has no own key but `[impl]`, the data of each copy has the same own keys, in the same order, as the data of a
query just created, and a method changes only its own field plus `withs`.

Not every method copies. A method that changes nothing may return the same query: the `*When` methods with `false`,
the `set*` methods of the update when the object given flattens to nothing, and the `disallow*` methods, which only check the values
already set and throw at the call (see [The values to set](#the-values-to-set-setsts)).

## Building the SQL

`query()` writes the SQL once and keeps it in `query`; `params()` calls it when there is no SQL yet and returns
`params`. The SQL builder pushes each parameter to `params` through the `SqlBuildContext` created for it
(`new SqlBuildContext(this.params)`). So executing the same query object again doesn't write its SQL again, and the
copy made by a method starts with no SQL (above).

Before writing, a query finds what it needs from its fields:

- **The `with`s.** `generateWiths` walks every field that can carry a value source, a table or a view (tables,
  joins, conditions, values to set, returning, order by, limit, customization) and adds each `with` it reaches to
  `withs`; `withsGenerated` says it was done. The select does it in `asSelectData`, the insert, the update and the
  delete in `buildQuery()` and `toSql`.
- **The optional joins of a select.** With an `optionalJoin*`, `asSelectData` computes `requiredTablesOrViews`
  (`generateRequiredTableOrView`): the tables used by the projection, the conditions, the group by, the order by, the
  customization and the `on` of the joins that aren't optional, and then, until nothing new is added, the tables used
  by the `on` of each optional join whose table is already required. The SQL builder writes an optional join only when
  its table is in that set.
- **The recursive select.** After `recursiveUnion*`, `asSelectData` returns another select that writes it
  (`buildRecursive`): a `with recursive` view whose body is the first part `union` the recursive part, and an outer
  select over that view with the projection, the order by, the limit and the offset. It is kept in `recursiveSelect`.
  The order by, limit and offset given before `recursiveUnion*` belong to the first part; those given after, to the
  recursive query. A customization, given before or after, applies to the whole recursive query: `beforeWithQuery` and
  `afterWithQuery` go to the body of the `with`, the other hooks to the outer select (used as a `with`, the query that
  reads it replaces the outer select, and `beforeQuery` and `afterQuery` go to the body too, before its `with`s are
  computed, so a `with` read only by their fragments is written), and `queryExecutionName` / `queryExecutionMetadata`
  stay on the select that is executed. The view gets a name unique among every recursive select
  (`recursive_select_<n>`, from a counter of the module), and each query writes it with a number of its own
  (`generatedNameOf` of `SqlBuildContext`), so the SQL doesn't depend on the queries defined before
  ([`RecursiveSelectNames.test.ts`](../../test/runners/general/RecursiveSelectNames.test.ts)).

`asSelectData` returns the data of the select itself (or of the recursive one): the data is the `SelectData` the SQL builder reads. Every user of a
select as data (a compound select, `forUseInQueryAs`, `forUseAsInlineQueryValue`, `forUseAsInlineAggregatedArrayValue`,
the insert from a select) goes through it, so the `with`s and the required tables are computed before the SQL builder
reads it.

A query builder is also a `SqlPart` (`AbstractQueryBuilder` extends it, see
[the protocol of the parts of a query](../nodes/README.md#the-protocol-of-the-parts-of-a-query)):
`toSql(sqlBuilder, context)` of its data writes it inside another query, with the context of
that query (its params, its position). That path doesn't use `query`. An insert, an update or a delete goes inside
another query only as an argument of a `rawFragment` (`` connection.rawFragment`...${deleteQuery}...` ``,
[docs/queries/sql-fragments.md](../../docs/queries/sql-fragments.md)): its `with`s go up to the query that contains it
(`addWiths` of `MutationData`), and nothing else does, because its tables, its old values and its
values for insert are its own, not the containing query's (the other walks of the discovery give the neutral answer
of `QueryPart` there).

The checks that don't build the SQL walk the same fields: `isAllowed` (whether every `allowWhen` is open) and
`hasAggregation`. Each class walks its fields in `isAllowed` and mirrors that walk in `hasAggregation`, skipping
the tables (a table never carries an aggregate). The joins of the update and the delete have the three walks in
[`joins.ts`](./joins.ts) (`addWithsOfJoins`, `joinsAreAllowed`, `joinsHaveAggregation`). A field added to a class goes in `generateWiths`, `isAllowed` and
`hasAggregation` when it can carry a value source.

## Executing a query and reading its rows

Each `execute*` method follows the same steps:

1. `new QueryExecutionSource('Query executed at')`: the stack of the user's call, kept for the errors. The engine
   captures the frames there but formats the text of `stack` only when something reads it (an error, a query runner
   that reads `executionStack`); formatting it costs more than the rest of a mocked execution, so nothing reads it on
   the way of a query that succeeds. Its first line is the standard one of an `Error`:
   `QueryExecutionSource: Query executed at`.
2. `this.query()`.
3. `executionContextOf(source, this.queryContext, sqlBuilder, undefined, this.customization)`: the context of this
   execution, made from the one the construction of the SQL wrote (`queryContext`, kept with `params`): where it was
   executed, the configuration of the connection, the name and the metadata of the customization. The params of the
   query and the columns of its result aren't copied: every execution shares them, and only reads them. See [§4 of the contract](../queryRunners/CONTRACT.md#4-the-context-of-the-query). The columns of
   the result were declared when the query was built (`buildQuery` calls `declareResultColumns` of the SQL builder with
   the projection: each column, in the order the SQL builder writes it, under the key it is read from
   (`resultColumnKey`), with its original type and the one its `transformProjection` requests, through `addResultColumn`
   of the query runner). The count of a page, the value of a function and the id of an inserted row give their column
   without an alias to the execution (`unnamedResultColumn`).
4. The query runner's `executeQuery(<type of query>, this.query, this.params, executionContext)`, through `executeOneRow`,
   `executeManyRows` or directly (the counts of the insert, the update and the delete, the ids of an insert).
5. The reading of the result (below), and the check of the count of rows when `min` or `max` is given.

**Errors.** Every failure is reported through the promise returned, made with the runner's own promise
(`createRejectedPromise`): the runners of synchronous databases only work with theirs. An error of the driver becomes a
`TsSqlQueryExecutionError` with the reason the runner reads from it (`getErrorReason`). An error thrown while building
the query is caught by the `try` of the `execute*` method and goes through `rejectExecution`: an error that isn't of
the library, thrown before the query has SQL (its text is still empty), comes from the user's code (an error given to
`allowWhen`, a `transformValueToDB` of their own) and arrives as it is. The function under it, `rejectedExecution`,
is shared with `executeProcedure` and `executeFunction` of the connection.

**Nothing to send.** Some executions resolve without sending a query: an insert of `values([])` (`[]`, `0`, `null`, or
`NO_RESULT` for `executeInsertOne`), an update with no column to set (`0`, `null`, `[]`, or `NO_COLUMN_SETS` for
`executeUpdateOne`). The check of `min` and `max` still runs on the count 0. The SQL is still built, so a query that
can't be built still rejects; for an insert of `values([])` it is empty text, which every driver rejects, so it isn't
sent.

**The count of rows.** `checkRowCount` throws `MINIMUM_ROWS_NOT_REACHED` or `MAXIMUM_ROWS_EXCEEDED` with the verb of
the statement in the message ([`QueryRowCountErrors.test.ts`](../../test/runners/general/QueryRowCountErrors.test.ts)).
The insert counts what it got: the length of the rows or ids, 1 or 0 for one id, or the count the runner gives.

### Reading the result

- `transformRow(row, reading, index)` reads a row of the projection: `transformRootObject` walks the properties of
  `columns` (only the usable ones: `isUsableValue` skips what isn't an object, and an
  object that is neither a group nor a nested object of the projection), reads each value by its name or by its `resultColumnKey`, and converts it.
- `transformValueFromDB` converts one value: the text of a uuid in lower case when the SQL builder asks for it
  (`lowerCaseUuidTextReceived`), then the `transformValueFromDB` of the type adapter chain, through the SQL builder
  (`transformValueFromDB`, which points its context at the value). A null for a required value throws `MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE`
  (with one more sentence for a `valueWhenNull('')` whose empty text reaches the database as null, which says why: the
  connection without `allowEmptyString`, Oracle (`isEmptyTextNullInTheDatabase`), or else the conversion of its data
  type); an error of the conversion gets the index of the row and the path of the column.
- **Each value with its column.** A value of a column of the result is read with the `QueryResultColumnImpl` its
  construction declared: its requested type, its SQL data type and its metadata are already resolved, so the reading
  calls no `transformProjection`. A row is read synchronously and its values in the order the columns were declared
  (the order of `flattenQueryColumns`: `transformRootObject` and `transformProjectedObject` visit the same usable
  properties, a nested object in place). The index of each column is passed down, never kept in the module:
  `transformRootObject` counts its columns, a nested object adds its `columnCount`, and `transformProjectedObject`
  receives the index of its first column and finds each property's with `firstColumns` (both in the analysis of the
  nested object, below); a query of one column reads column 0 (and so does the value of `executeFunction`, with the
  column of its result). So a `transformValueFromDB` that executes and reads another query in the middle of a row (a
  query runner with synchronous promises does it right away), or catches the error of that reading, leaves the
  columns of the row it is in as they were, and the value it converts keeps its context, also when it reads the other
  query before it calls `next` (the SQL builder gives that reading a context of its own: see
  [sqlBuilders, "The context of the type adapters"](../sqlBuilders/README.md#the-context-of-the-type-adapters)). With
  asynchronous promises the other query is read after the row, and two queries executed at the same time on the same
  connection read their rows one after the other, never interleaved: a row is read synchronously
  ([`ResultColumnMetadata.test.ts`](../../test/runners/general/ResultColumnMetadata.test.ts)). A value inside an
  aggregated array has no column: its requested type is resolved by its projection when an adapter asks for it.
- `transformProjectedObject` reads a nested object of the projection and decides whether the object exists, by the
  projection rules of [`projectionRules.ts`](../complexProjections/projectionRules.ts): the same rules the types apply,
  so a change to one is a change to the other, and in the same order: rule 2 is checked only for an object without a
  value required in it (rule 1). Rule 2 (every value from the same left join) is
  `allValuesFromSameLeftJoin` of [`columnsFrom.ts`](../tables/columnsFrom.ts), shared with the columns of a compound
  select; a value outside the row (`requiredOutsideRow`) breaks it. Rule 3 needs no check here, and rule 4 is the
  object without any value, which is left out. A required value without a value throws only when the rules keep the
  object and every object around it: its leaves are read with `valueReadFromDB`, which doesn't check it; the first one
  missing of an object the rules keep stays in the reading of that object (`missingRequired`), its container takes it
  when the rules keep the container too, and the caller of the outermost object (`rejectMissingRequired`) throws it.
  So an object those rules leave out (a left join that found no row, with a `valueWhenNull('')` of an optional column
  of it), and an object inside it, throw nothing. An aggregated array that is a value of such an object defers the same
  way: the first missing value of its elements (`transformAggregatedArray` with `deferred`, which `transformRootObject`
  follows for the elements read as a root) waits in its reading until the object takes it.
- `transformAggregatedArray` reads an aggregated array: its JSON is parsed with `parseJsonPreservingNumbers` (text
  that isn't a JSON array throws `INVALID_JSON_RECEIVED_FROM_DATABASE`), and each element is read as a value, an
  object of the projection or a nested aggregated array; an element read as nothing is left out. An empty or missing
  array is `[]` when it is required (also `requiredOutsideRow`), `null` otherwise. `transformOneColumnValue` reads the only column of a query of one
  column, an aggregated array too.
- `projectOptionalValuesAsNullable` (`projectingOptionalValuesAsNullable()`) writes `null` for a property without a
  value instead of leaving it out. A compound select keeps the one of its first select.

**The reading, once per execution.** What the reading of a row needs that depends only on the projection and the SQL
builder (for each nested object, its properties, their paths and keys, the index of the first column of each one and
its number of columns, rule 2, and the reading of each nested object and aggregated array inside it; for the root, the
reading of its nested objects and aggregated arrays) is computed when the reading of an execution starts
(`rootReadingOf`, `objectReadingOf`, `arrayReadingOf`: once per execution, not per row) and passed down. It is not
kept anywhere: the library writes nothing on the objects of the user's projection, so a projection the user changes
between two executions, an object used at two places, or one executed on two connections whose keys differ is read
as it is in each execution, and a frozen projection reads as fast as any other
([`ProjectionReadAnalysis.test.ts`](../../test/runners/general/ProjectionReadAnalysis.test.ts)).

**`parseJsonPreservingNumbers`.** `JSON.parse` turns every number into a double, so an integer past 2^53 is rounded,
and a reviver only sees the rounded value. The reviver's third argument (`context.source`) is the text of each
primitive: the parse gives each number as its text, and the conversion of its data type (`bigint`, `int`, `double`,
which accept text) reads it without loss. Without `context.source` it falls back to the plain parse. A
database whose driver decodes a `json` column into JavaScript numbers before the library sees it gets its outermost
aggregated array as text from the SQL builder (`finalizeAggregatedArrayResult`, see the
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
  orderings of `OrderByMode` (`INVALID_ORDER_BY_ORDERING`). Both share `addOrderByClauseFromString` / `addOrderBy`.
  `orderBy` of a constant adds nothing: it doesn't change the order, SQL Server rejects a parameter there, and on
  MariaDB and MySQL mysql2 and mariadb write the value in the SQL, where an integer is the position of a column.
- **The group by and the having.** `groupBy('name')` groups by the column of the select with that name
  (`GROUP_BY_COLUMN_NOT_IN_SELECT` when there is none) and remembers it in `groupByColumnNames`. `groupByNonAggregatedColumns()` adds every column of the projection that uses a table and
  isn't an aggregate, and the columns outside the aggregate of a column that mixes both. `having(columns => ...)` gives
  the function references to the columns of the select (`createSelectColumnReferences`: an object whose prototype is
  the column, written by the SQL builder as the select list writes it), and remembers them in `havingColumnNames`.
- **The compound.** `union`, `intersect`, `except`, `minus` and their `All` forms create a
  `CompoundSelectQueryBuilder` with the `SelectData` of both selects. Its columns are made from the first select's
  (`createColumnsFrom`), its `outerTablesOrViews` (the tables of the outer query it refers to) merges both without repeating one. A compound of a compound nests: the
  code reads left to right.
- **Inside another query.** `forUseInQueryAs(name)` is a `WithViewImpl` over the select's data;
  `forUseAsInlineQueryValue()` a value source of the select; `forUseAsInlineAggregatedArrayValue()` an aggregate over a
  copy of the data marked `asInlineAggregatedArrayValue`, so the select itself is still usable as it is. A recursive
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
  (`buildSelectCount`) is the same query without the page: for a select without `distinct`, group by, customization,
  connect by or aggregate it is `select count(*)` over its tables, joins and where; otherwise, and always for a
  compound, it wraps the select in a `with` named `result_for_count`. The wrapped data is a copy made with `derive()`
  after `asSelectData()`: an object of the same class, whose fields can be changed without touching the select (see
  [A query is immutable](#a-query-is-immutable)). `dropPaginationForCount` removes from it the limit, the offset, the order by and the
  customizations of the order by (`beforeOrderByItems`, `afterOrderByItems`); the other customizations stay, because
  they decorate the statement.

The select is the only statement that sends more than one query, as the [golden rule](../../CLAUDE.md) allows for
`executeSelectPage`.

## The insert

The insert has one class for every form; which SQL it writes depends on its fields (`buildQuery()` and `toSql`):

| Form | Made by | Fields | Written by |
|---|---|---|---|
| One row | `set*`, `values(object)`, `dynamicSet` | `sets` | `buildInsert` |
| Several rows | `values([...])` | `multiple` (one object per row), `isMultiple` | `buildInsertMultiple` |
| From a select | `from(select)` | `from` | `buildInsertFromSelect` |
| Default values | `defaultValues()` | `sets` is the constant `DEFAULT_VALUES` of the module, compared by identity | `buildInsertDefaultValues` |

`values([row])` with one row is an insert of one row marked `isMultiple`, so the id it returns is an array.

`DEFAULT_VALUES` keeps its identity because nothing can change the sets after `defaultValues()`: it is offered only
before any value is given, and its state (`CustomizableExecutableInsertDefaultValues` of
[`expressions/insert.ts`](../expressions/insert.ts)) has only the returning, `customizeQuery` and the executions, no
method about the values to set, so `copySets` never copies it.

- **The shape.** `shapedAs(shape)` maps the properties of the object given to `set` to the columns; `extendShape` adds
  to it without overriding a property already mapped (`INVALID_SHAPE_OVERRIDE`). Nested objects and their paths are
  flattened by [`columnPaths.ts`](../tables/columnPaths.ts) (`columnsInfoOfSets`, `flattenSets`, `flattenShape`,
  `expandColumnNames`); a `values` of many rows computes the columns info of the shape once, for all its rows.
- **On conflict.** `onConflictOn(...columns)` or `onConflictOnConstraint(...)` sets the target, with its `where`
  (`onConflictOnColumnsWhere`); `doNothing` / `onConflictDoNothing` sets `onConflictDoNothing`; `doUpdateSet*` /
  `onConflictDoUpdate*` creates `onConflictUpdateSets` (with the shape of the insert copied to
  `onConflictUpdateShape`). **From then on, the methods about the values to set (`set*`, `ignore*`, `keepOnly`,
  `disallow*`, `extendShape`) apply to the sets of the update**, and `where` to its `onConflictUpdateWhere`.
  `valuesForInsert` keeps the `valuesForInsert()` pseudo-table the update refers to; the MySQL SQL builder reads it
  to know whether the insert needs its row alias (`as _new_`).
- **`returningLastInsertedId()`** finds the only autogenerated primary key of the table and keeps it in `idColumn`, or
  throws `NO_AUTOGENERATED_ID_COLUMN_FOUND` at the call. `executeInsert` then uses `'insertReturningLastInsertedId'`
  for one row, `'insertReturningMultipleLastInsertedId'` for several or from a select, and reads each id with the type
  adapter of the column, without the conversion of its SQL (`readInsertedId`). Without a conflict that can skip the
  row (a do nothing, a `where` of the update, or an update left with no column, sent as a do nothing), a missing id is
  an error.

## The update and the delete

They share the `where` (several are joined with `and`), `allowNoWhere` (given by `updateAllowingNoWhere` /
`deleteAllowingNoWhereFrom`; the SQL builder throws `MISSING_WHERE` without it), the returning and the joins:

- the update has `from(table)` (`froms`), the delete `using(table)` (`using`);
- both have `join`, `innerJoin`, `leftJoin`, `leftOuterJoin` and `on`, from [`joins.ts`](./joins.ts).

The update's `returning` also keeps `oldValues`: the table of the old values the projection refers to, which the SQL
builder writes. `hasColumnsToSet` decides whether there is anything to update: with a shape, any value set; without
one, only a property that is a column of the table (the object given to `set` can have others).

### The joins (`joins.ts`)

`addJoin` returns a copy with the join at the end of a new list `joins`, without its `on`. `addOnToLastJoin`
returns a copy whose list has a new last join with the condition (joined with `and` to an `on` already there). So the
join is in `joins` as soon as it is written, and the checks that don't build the query (`isAllowed`,
`hasAggregation`) see it and its `on`; and an `on` added to a query already built adds to its last join and leaves
the query it comes from as it was
([`UpdateDeleteJoins.test.ts`](../../test/runners/general/UpdateDeleteJoins.test.ts)).

The select adds its joins with `addJoin` too; an `optional*Join` asks it to mark the join `optional`, and marks the
select `hasOptionalJoin` itself (`join`). Its `on` is `addOnToLastJoin` too, which keeps the mark.

## The values to set (`sets.ts`)

The insert and the update offer the same family of methods about the values to set. Each one is a mode, the sum of a
flag about the new value and at most one about the value already set for the column:

| Flag | The value is set or removed only when |
|---|---|
| `IF_VALUE` | the new value is a value (`isValue`) |
| `IF_SET` | the column is already set |
| `IF_NOT_SET` | the column isn't set |
| `IF_HAS_VALUE` | the column is set with a value |
| `IF_HAS_NO_VALUE` | the column isn't set, or set with no value |

`setIfNotSetIfValue` is `IF_NOT_SET | IF_VALUE`, `ignoreIfHasValue` is `ignoreSets` with `IF_HAS_VALUE`,
`ignoreAnySetWithNoValue` is `keepOnlySets` keeping none with `IF_HAS_NO_VALUE`, and so on. The functions of the
file apply a mode to an object of values to set: `applySets` (`set*`), `applySetsForAll` (`setForAll*`, each row
compared with its own values), `ignoreSets`, `keepOnlySets`, `disallowSets` and `disallowOtherSets`. They
change the object they are given, in place: **the caller gives them a copy** (`copySets`, or the rows copied by
`getSetsForMultipleInsert`), because the object of the values to set is shared with every query derived from the
same one ([`InsertImmutability.test.ts`](../../test/runners/general/InsertImmutability.test.ts)).

The `disallow*` methods check the values already set when they are called and throw `DISALLOWED_BY_QUERY_RULE` (or
the error given, with `disallowedProperty` and, for a row of a multiple insert, `disallowedIndex`). They change
nothing and return the same query. The `*When(when, ...)` forms of `AbstractSetsQueryBuilder` call the method only
when `when` is true.

## The other builders

- **`DynamicConditionBuilder`** turns a filter object into a condition: `and`, `or` and `not`, the extensions of the
  user, nested objects of the definition, and for a column the operations its data type exposes to filters
  (`[filterOperation]` of the class, see the [README of the type system](../typeSystem/README.md)), also by an alias
  the class declares, like a name of version 1 that version 2 renamed (`smaller` for `lessThan`). An operation the
  value source of the column doesn't have throws `DYNAMIC_CONDITION_UNKNOWN_OPERATION`. An empty value
  adds no condition, except for `is`, `isNot` and the `*IfValue` operations. An operation without parameters takes
  `true` or `false` (its negation). What doesn't fit throws a `DYNAMIC_CONDITION_*` reason with the path of the filter.
- **`SequenceQueryBuilder`** creates the value source of `nextValue()` and `currentValue()` of a sequence.

None of them is a statement: they have no `derive` and nothing to execute.

## Invariants and traps

- **A field of a statement is in its copy constructor**, in the order the class creates it. Missing, it is lost on the
  next method called; out of order, the copy no longer has its fields in the order of a query just created.
  `QueryBuilderCopies.test.ts` fails in both cases.
- **Never change a shared value in place.** Lists, sets, objects of values to set and conditions are shared by every
  query derived from the same one. Replace them on the copy. The helpers that change in place (`addOrderBy`,
  `createSelectColumnReferences`, the functions of `sets.ts`) are called only on what the copy just got as its own.
- **A copy starts its cache again**: `query`, `params`, `withs`, `withsGenerated`, and on the select
  `requiredTablesOrViews` and `recursiveSelect`. A new cached field joins that list.
- **Keep the `isAllowed` / `hasAggregation` / `generateWiths` walks complete.** A field that can carry a value
  source and isn't walked is a `with` not written, an `allowWhen` not seen, an aggregate not detected.
- **The fields are the SQL builder's data.** Renaming or changing the meaning of a `__` field of a statement changes
  the data interfaces of [`SqlBuilder.ts`](../sqlBuilders/SqlBuilder.ts) and the SQL builders that read them.
- **The reading and the types follow the same projection rules.** A change to the reading of nested objects is a
  change to [`projectionRules.ts`](../complexProjections/projectionRules.ts) and to
  [`columnsFrom.ts`](../tables/columnsFrom.ts), and the other way round.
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
  results. A change to `derive`, a copy constructor, a method of a statement or the reading is measured with it
  before and after.

## Extending

- **A new field of a statement.** Declare it in the class (with `| undefined` when it can be assigned `undefined`),
  write it in the copy constructor of the class at the position the class creates it (a field of `AbstractSelect` goes
  in both copy constructors of the selects), add it to the data interface of `SqlBuilder.ts` when the SQL builder reads
  it, and walk it in `generateWiths`, `isAllowed` and `hasAggregation` when it can carry a value source. A field
  that only exists for TypeScript is a `declare`.
- **A new method.** Declare it in the interfaces of [`src/expressions/`](../expressions/) for the states that offer it;
  implement it here with `derive()`, replacing the value it changes. If it is a variant of an existing one, share
  the core in a helper of the class (as `setColumns`, `addOrderByClauseFromString`), not by building a string and
  delegating.
- **A new mode of the values to set.** A flag in `sets.ts` and its case in `currentValueMatches`; then the methods of
  the insert and the update, and their `*When` forms in `AbstractSetsQueryBuilder`.
- **A new `execute*` method.** Follow the steps of [Executing a query](#executing-a-query-and-reading-its-rows): build
  in the `try`, `executionContextOf` with the columns of the result, a type of query the runners know, the reading
  through `executeOneRow` / `executeManyRows`, every failure through the runner's promise.
- **A new statement.** A class that extends `AbstractQueryBuilder` (or `AbstractMutationQueryBuilder`), its copy
  constructor and `derive`, its data interface and `build*` method in the SQL builder, its interfaces in
  `src/expressions/`, its creation in the connection, and a case in `QueryBuilderCopies.test.ts`.

## Casts that stay

The casts left in this folder are where the types and the run time differ on purpose:

- The copy constructors are typed `QueryCopyConstructor<T>` through `as unknown as`, because they are `function`s with a `prototype`.
- A left join receives the public `ForUseInLeftJoin<...>`, which TypeScript doesn't take for the `AnyTableOrView` the builder keeps.
- `groupByNonAggregatedColumns` adds `DBColumn`s (what `registerRequiredColumnOf` collects) to the group by, a list of `AnyValueSource`; a recursive `with` reads the columns of its view by name; an insert from a select keeps the data of the select as its `SelectData`.
