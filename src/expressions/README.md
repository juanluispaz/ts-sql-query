# The interfaces of the statements

This folder has the types the user writes against while building a statement: what `selectFrom(t)`, `insertInto(t)`,
`update(t)` and `deleteFrom(t)` return, what each of their methods offers in each state, the builders of fragments,
`Sequence` and the dynamic conditions. It has no code that runs: the classes of
[`src/queryBuilders/`](../queryBuilders/README.md) implement these interfaces, and the connection returns those classes
typed as them. The questions it answers are: which method can be called now, what it returns, which message the user
reads when a method can't be called, and which database offers it. For the place of this folder in the library see the
[README of `src/`](../README.md).

## The files

| File | What it has |
|---|---|
| [`select.ts`](./select.ts) | `SelectExpression` (a select as it is built), `CompoundSelectExpression`, `SubSelectExpression`, `ConnectByExpression`, `CompoundableSelectLike`, `SelectClause`, the customizations, `OrderByMode`, the check of the group by and the uses of a select inside another query |
| [`insert.ts`](./insert.ts) | `InsertExpression` (before the values), `InsertValuesExpression` and `InsertRowsExpression` (one row, several rows), the executable states, the on conflict and the returning, the types of the values to insert |
| [`update.ts`](./update.ts) | `UpdateExpression` with its states, the executable update, the returning, the types of the values to set (`UpdateSets`, `UpdateValues`, `UpdateShape`) |
| [`delete.ts`](./delete.ts) | `DeleteExpression` with its states, the executable delete, the returning |
| [`fragment.ts`](./fragment.ts) | The builders of the functions made of fragments (`buildFragmentWithArgs`, `buildFragmentWithArgsIfValue`, `buildFragmentWithMaybeOptionalArgs` and their aggregate forms) and the functions they give |
| [`sequence.ts`](./sequence.ts) | `Sequence`: `nextValue()` and `currentValue()` |
| [`dynamicConditionUsingFilters.ts`](./dynamicConditionUsingFilters.ts) | The filters of a dynamic condition: `DynamicCondition`, `DynamicFilter`, `DynamicDefinition`, the extensions, `DynamicConditionExpression` (`withValues`) |

The `sql` tag of `fragmentWithType(...)` is typed in [`typeSystem/fragments.ts`](../typeSystem/fragments.ts); the
types of a projection and of a result in [`complexProjections/`](../complexProjections/README.md); the public types of
the dynamic queries over a model in [`dynamic/`](../dynamic/README.md).

## A statement as interfaces

**The class serves the interfaces; the compiler checks it.** `SelectQueryBuilder`, `InsertQueryBuilder` and the
others don't implement the interfaces: [`undistributed/statementConformance.ts`](../undistributed/statementConformance.ts)
checks that each class serves every interface in its instantiation with `any` and in the concrete states a query goes
through
([queryBuilders, "A statement and its states"](../queryBuilders/README.md#a-statement-and-its-states)). TypeScript
checks the user's code against the interfaces, never against the classes. So every conditional type that decides a
member must give the member when its state is `any`: `Gate` of `select.ts` asks `IsAny<CLAUSES>`, and
`CompileErrorInThisState` of [`vocabulary/compileErrors.ts`](../vocabulary/compileErrors.ts) asks `0 extends (1 & T)`.
Without that branch the check no longer finds the member in the instantiation with `any`. `IsAny` is written
`boolean extends (CLAUSES extends never ? true : false)` because `1 & CLAUSES` is `never` for a type constrained to
strings.

**A member that can't be called now is a compile error, not a missing member.** Its type is `CompileError<MESSAGE>`
(an object whose only key is the message): the member stays in the autocompletion, and calling it shows why it isn't
available and how to write the query instead of "Type 'never' has no call signatures". A union of messages gives one
key per message, so the error lists them all. `NotOnThisDatabase` is the same for a member another database has: the
message names the database of the query, the databases that have it and, when there is one, another way to write it.

The three statements model their states in three ways, each chosen for what its states need:

- **The select: one interface, the clauses as a union.** `SelectExpression<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>`
  is the only interface of a select being built. `CLAUSES` is the union of the `SelectClause` already written
  (`'where'`, `'select'`, `'join open'`, `'recursive'`, ...), and it shows in the hover of the query. Each member is
  `Gate<CLAUSES, MESSAGE, MEMBER>`: `MESSAGE` is `never` when the member is available, otherwise the reason
  (`NeedsColumns`, `Once`, `NotAfterRecursive`, `TablesFirst`, `NotOnSubselect`, ...; `First` keeps the first that
  applies). So the clauses after the tables go in any order, `where`, `having` and `on` repeat, and what can't go
  together is rejected with a message. A union, intersect, except or minus gives a `CompoundSelectExpression`, whose
  `where`, `select`, `join`, `groupBy` and `having` are compile errors. `FROM` are the tables of the from and the
  joins; `REQUIRED` carries the database (also when the tables are generic) and, in a select of `subSelectUsing`, the
  tables of the outer query, which a select also takes from a `with` of its from or its joins that refers to them
  ([tables, "A with that refers to the outer query"](../tables/README.md#a-with-that-refers-to-the-outer-query)). The
  `REQUIRED` of a compound select is the union of the `REQUIRED` of its selects (`RequiredOfBoth`, in `CompoundFn`), and
  so is the one of a recursive select with the recursive part of `recursiveUnion` and `recursiveUnionAll`: the next
  select can refer to tables of the outer query the first one doesn't, and the result refers to them too.
- **The update and the delete: one interface, the states as parameters.** `UpdateExpression<TABLE, USING, SHAPE,
  WHERE, SETS, FROM>` and `DeleteExpression<TABLE, USING, WHERE, FROM>`, with `UpdateWhereState`, `UpdateSetsState`,
  `UpdateFromState` (and the `Delete…` ones). `Ready` (update: the values to set and the where) and `WhereFirst` (delete:
  the where) let a method that executes appear only when what it needs is given, the where not being needed after
  `updateAllowingNoWhere` / `deleteAllowingNoWhereFrom`; the message names what is missing. `FROM` tracks the other
  tables in the order the SQL writes them: the tables of `from` (`using`) before the joins, no join after several of
  them, `on` right after its join (`'join open'`).
- **The insert: one interface per state.** `InsertExpression` before the values; `InsertValuesExpression` (one row)
  and `InsertRowsExpression` (several) while the values are given, with `MISSING_KEYS` (the required columns without a
  value yet) and `MISSING_KEYS_IN_SHAPE` (the required columns a shape doesn't have): `Complete` makes the executions,
  the on conflict and the returning a `NeedsRequiredColumns` message, one line per column missing, until both are
  `never`. Then the `CustomizableExecutable…` interfaces: one per form (simple, multiple, from a select, default
  values) and per on conflict state.

**The marks other queries read.** A select has `[queryState]` (`'ExecutableSelectQuery'` once it has columns,
`'SelectWithoutColumns'` before), `[source]`, `[resultType]`, `[columnsType]`; an update `[queryState]`
`'ExecutableUpdateQuery'` once it is ready, `'UpdateQueryNotReady'` before. A fragment, `exists`, `in`, an insert from
a select or another arm of a compound select accepts the statement through these marks, so a statement that isn't
ready can't be placed there. A recursive select that refers to the tables of the outer query, and a compound select
whose first select is one, have another `[queryState]` on MariaDB, Oracle and SQL Server (`RecursiveSelectQueryMark`, a
text that says why): its `with` would be written inside the other query, which SQL Server doesn't allow and where
Oracle and MariaDB don't let it refer to the outer query; `forUseAsInlineQueryValue` and
`forUseAsInlineAggregatedArrayValue` reject it there too, through the same mark.

**The group by.** A select with an aggregate and a column that refers to a table, is not an aggregate and is not
grouped needs a group by. `SelectColumnsKinds` walks the projection, level by level up to its 5 levels, and gives
`'aggregate'`, `'notAggregated'` or both: an aggregate carries the source `NAggregate`, a constant only the source of
no table; `CONSTANTS` are the sources that have one value per group (the tables of the outer query of a select of
`subSelectUsing`). `MissingGroupBy` reads it, and it is checked in two places:

- on the `this` of the members that execute or use the select (`GroupByCheck`), not as the type of the member: with a
  generic table, inside a function that receives the table, the check is deferred, and a deferred `this` still lets
  the method be called;
- on the argument of the query that receives a select (`select: SELECT & SelectGroupByCheck<SELECT>`), through the
  mark `[missingGroupBy]`: an arm of a compound select, `exists`, an insert from a select.

A compound select is not checked again (`'compound'` in `MissingGroupBy`): its first select was checked when the
compound was made. The same walk tells whether the recursive part of a recursive select has an aggregate
(`RecursivePartShape`, `RecursivePartCheck`).

## A constant in the group by or the order by

A constant ([vocabulary, "A constant"](../vocabulary/README.md#a-constant)) is the same in every row: it doesn't
change the groups nor the order, and databases differ on what they do with one there (SQL Server rejects it, MySQL and
MariaDB read an integer as the position of a column). `groupBy` and `orderBy` don't compile with one, with an error
that says why (`CompileError<'groupBy of a constant adds nothing: its value is the same in every row'>`):

- `groupBy` is one signature, generic in its terms (`TERMS`), which takes names of the columns of the select
  (`NonAggregatedColumnNames`, without the aggregates nor the constants) and values, mixed; `ConstantTermsCheck`
  intersects the rest parameter with the error when one of the values is a constant.
- `orderBy` of a select, of a compound select and of a recursive select has its value overload last, generic in the
  source of the value (`ConstantTermCheck`), so the error the compiler shows when no overload matches is that one.
- `NIsConstant` is written with `Extract` and `Exclude`, so the source of a column of a table given as a type
  parameter (still generic) answers false and its name stays in the names a group by takes.

A name of a column of the select (`orderBy('kind')`, `orderByFromString`) is written as its alias, valid on every
database, so it isn't rejected. A fragment is a constant when every `${}` it receives is one, or it has none: what the
user declares, so it is rejected too. A raw fragment (the raw overload of `orderBy`) isn't checked: it is written as
it is.

## Per database: `OfDB`

The interfaces are the same for every connection; what a database doesn't have is decided by the database the source
of the query carries. The source of a table or of `REQUIRED` is a string that starts with the type of the database
(`NDBWithType` in [`vocabulary/sourceName.ts`](../vocabulary/sourceName.ts)), and `OfDB<'postgreSql' | 'sqlite'>` of
[`vocabulary/sources.ts`](../vocabulary/sources.ts) is "a source of one of these databases". A member that only some
databases have is a conditional on it:

```ts
type OnConflictOnColumnFnType<TABLE, USING, NEXT> =
    TABLE extends OfDB<'postgreSql' | 'sqlite'>
    ? (column: ..., ...columns: ...[]) => NEXT & OnConflictOnColumnWhere<TABLE, USING, NEXT>
    : OnConflictTargetNotAvailable<TABLE, 'onConflictOn', 'PostgreSQL and SQLite'>
```

- A conditional lists the databases that offer a member, or, the other way round, the ones that lack something
  (`OfDB<'sqlServer' | 'oracle' | 'mariaDB'>` in `ForUseInQueryAs`).
- The other side is a `NotOnThisDatabase` message, often with the other way to write it (`recursiveUnion` on Oracle
  and SQL Server points to `recursiveUnionAll`; a join right after the table of an update, outside MariaDB and MySQL,
  points to `from(...)`).
- An argument that is a table or a select carries `OfSameDB<…>`: a table or a select of another connection is
  rejected.
- The members of the select test `[REQUIRED] extends [OfDB<…>]`; the insert, update and delete test `TABLE extends
  OfDB<…>`.

Where the database is checked in the select: `startWith`, `connectBy`, `connectByNoCycle` and `orderingSiblingsOnly`
(Oracle); `intersectAll`, `exceptAll`, `minusAll` (`CompoundAllFn`: MariaDB, MySQL, Oracle, PostgreSQL);
`recursiveUnion` and `recursiveUnionOn` (`RECURSIVE_UNION_DBS`: not Oracle nor SQL Server, which take only
`union all` in a recursive query); a group by or a `distinct` in the recursive part (`RecursivePartCheck`);
`forUseInQueryAs` of a select that refers to the tables of the outer query (not on SQL Server, Oracle and MariaDB),
and `forUseAsInlineAggregatedArrayValue` of such a select ([below](#the-inline-aggregated-array)). In the insert: the returning
and `returningLastInsertedId` of each form, and the on conflict (below). In the update and the delete: the join right
after the table, `using` (not SQLite).

The `types.negative/dialect-surface.test.ts` cell of each database pins the members it must not offer, with the
exact message (`assertType<Exact<typeof member, { '<message>': never }>>`).

## `CompoundableSelectLike` and the mark of the columns

A compound select needs both selects to have the same columns, with the same data types and the same optionality.
The first select's `union(select)` takes `SELECT extends CompoundableSelectLike<SOURCE, COLUMNS, RESULT>` with the
columns of the first one. What is compared is the member `[compoundableColumns]`, built from `ColumnsForCompound` of
[`complexProjections/compound.ts`](../complexProjections/compound.ts) (how it takes each
optionality is in [complexProjections, "The compound mark"](../complexProjections/README.md#the-run-time-twins)).

It is written as a mapped type in place, `{ [K in keyof ColumnsForCompound<any, COLUMNS>]: ColumnsForCompound<any,
COLUMNS>[K] }`, not as `ColumnsForCompound<any, COLUMNS>`. Two instantiations of the same alias are compared by
TypeScript through the variance it measured for its type arguments, not by their structure, and that took an arm with
an extra column as compatible. The mapped type forces the comparison of the properties. The mark is both the
parameter and the result of a function, `(input: X) => X`; that form came with the fix of an arm that omitted a column
with an optional value. The same member is in `CompoundableSelectLike`, `SelectExpression` and `CompoundSelectExpression`,
written the same way; a change to one is a change to the three. `types.negative/select-construction.test.ts` has the cases (another name, another data type,
an extra column also over the same table and in a nested object, another optionality).

## On conflict, with and without a target

The SQL of the databases differs: PostgreSQL needs the target of the conflict before `do update` (the columns or the
constraint); SQLite takes the columns; MariaDB and MySQL take the conflict of any unique key and have no target. The
insert offers both paths, each gated by database:

| Member | Databases |
|---|---|
| `onConflictOn(...columns)`, then `.where(...)` (the predicate of a partial unique index) and `doNothing`, `doUpdateSet`, `doUpdateSetIfValue`, `doUpdateDynamicSet` | PostgreSQL, SQLite |
| `onConflictOnConstraint(name)`, then the same `do…` | PostgreSQL |
| `onConflictDoNothing()` | MariaDB, MySQL, PostgreSQL, SQLite |
| `onConflictDoUpdateSet`, `onConflictDoUpdateSetIfValue`, `onConflictDoUpdateDynamicSet` (no target) | MariaDB, MySQL, SQLite; on PostgreSQL the message points to `onConflictOn(...)` / `onConflictOnConstraint(...)` (`OnConflictWithoutTargetNotAvailable`) |
| `where(...)` of the update of the conflict | PostgreSQL, SQLite |

On MariaDB and MySQL, `onConflictOn` and `onConflictOnConstraint` are a message that points to the forms without
target (`OnConflictTargetNotAvailable`).

**What the row returns afterwards.** Each on conflict member receives the interface that follows it as type
arguments: `NEXT` for what follows `doUpdateSet`, `NEXT_WHERE` for what follows the `where` of the update. When a
conflicting row may be neither inserted nor updated (`doNothing`, `doUpdateSetIfValue` and `doUpdateDynamicSet`, which
can be left without values, and the `where` of the update), the next state is an `…OnConflictOptional` interface: its
returning gives `ExecutableInsertReturningOptional` (no `executeInsertOne`) and its `returningLastInsertedId` an id
`| null` for one row (for several rows, the row not inserted is missing from the array). After a plain `doUpdateSet` every row is inserted or updated, and the returning keeps `executeInsertOne`. The
insert of default values (`CustomizableExecutableInsertDefaultValues`) has no on conflict.

The run time of the on conflict (which fields it fills, the sets of the update) is in the
[README of the query builders](../queryBuilders/README.md#the-insert).

## The inline aggregated array

`forUseAsInlineAggregatedArrayValue()` turns a select into a value: an array of its rows, as an aggregate.
`ForUseAsInlineAggregatedArrayValue` decides by database whether the select can be used so (a select that refers to
the tables of the outer query: not when it is recursive on SQL Server, Oracle and MariaDB, nor, on MariaDB alone, when
it is a compound, has a group by or a `distinct`). `ForUseAsInlineAggregatedArrayValueFn` gives its type: one column
gives an array of its values; an object gives `ResultObjectValues` of the columns, or
`ResultObjectValuesProjectedAsNullable` after `projectingOptionalValuesAsNullable()`. It uses the plain result types,
not the `…ForAggregatedArray` ones of `aggregateAsArray`: its run time reads each element as a first level and drops
none ([complexProjections, "The projection rules"](../complexProjections/README.md#the-projection-rules)).

## The fragments and `Default`

**The functions made of fragments.** `buildFragmentWithArgs(arg1, ...)` of the connection returns a
`FragmentBuilderN` (0 to 5 arguments); its `as(impl)` gives the function the queries call, `FragmentFunctionN`. Each
argument can be a value of its data type or a value of the query (a column, an expression). The source of the result
is the union of the sources of the arguments that are values of the query, or the source of no table of the database
(`NO_SOURCE`) when all are plain values (`SourceOfFragmentCall`). The function has one call signature, with type
parameters per argument:

- `FragmentFunctionN` and `FragmentFunctionIfValueN` take, in each argument, `TypeOfArgument<A> | ArgForFn<S, A, O>`
  (the value, or a value source of the source `S` and the optionality `O`). `S` is inferred
  from a value source and stays `never` for a value; the result reads the sources through `NoInfer`: without it, a call
  in a position that expects a type (the operand of `equals`, a column of `select`) infers `S` from that type too, and
  a call with values gets the source of the position, an aggregate included.
- A required argument takes a value source of any optionality but `'optional'`, with its own type parameter `O`
  (`RequiredArgumentOptionalType`, `'required'` for a value): a required column of a left join, or a value required in
  an optional object, is a value of the query that is null only where an operation of the library would also give
  null. The result combines the optionality of the fragment with them (`ResultOfFragmentCall`, `CombinedOptionality`
  in the `IfValue` form), the same result an operation of the library gives with that operand; an optional argument
  adds nothing, the fragment already says what it gives for a null. An aggregate fragment (`EXTRA_SOURCE` is its mark
  of an aggregate) gives the optionality it declares (`OptionalityOfRequiredArguments`), as the aggregates of the
  library do: `count` of a column of a left join is required.
- A value typed `any` infers neither `S` nor `O`, as a value doesn't, so a required argument given one gives
  `'required'`: the user declared the argument, and `any` is their giving up of the check. An operation of the
  library with an `any` operand is optional instead, because there nobody declared what the operand is; what
  answering `'optional'` here would cost is in [COMPILER, "Overloads or unions"](../COMPILER.md#overloads-or-unions).
- `FragmentFunctionMaybeOptionalN` needs the type of what is given, for its optionality (a `null` is optional), so its
  type parameter is the whole argument (`SourceOfArgumentGiven`, `OptionalityOfArgumentGiven`); an `any` counts as an
  optional value. Each form reads each member of a union apart: `flag ? t1.req : 5` adds the source of its value
  source, and its optionality combines the one of each member. Its aggregate form combines that with the optionality
  the fragment declares (`OptionalityOfMaybeOptionalCall`), `'optional'` when it takes arguments: `max` over no rows
  is null, as the `max` of the library is optional.

One signature costs the compiler less than one overload per combination
([COMPILER, "Overloads or unions"](../COMPILER.md#overloads-or-unions)) and gives errors on the argument that is wrong.
What each call infers and rejects is pinned in `test/runners/general/FragmentFunctionInference.test.ts`. The variants:

| Builder | The function gives |
|---|---|
| `FragmentBuilderN` / `FragmentFunctionN` | the value `impl` returns, with that source |
| `FragmentBuilderNIfValue` / `FragmentFunctionIfValueN` | an `IfValueSource`: a condition left out when an argument created with `valueArg` has no value; `impl` receives those arguments as `ArgForBuilderIfValue` |
| `FragmentBuilderMaybeOptionalN` / `FragmentFunctionMaybeOptionalN` | the value with the optionality the arguments combine (`CombinedOptionalityOfUnion`), and the aggregate form with the one `impl` declares too; `impl` must return an `'optional'` value |

`EXTRA_SOURCE` is added to the source of the result: the aggregate builders (`buildAggregateFragmentWithArgs`) pass
`NAggregate`, so the result counts as an aggregate for the group by. The run time is
`fragmentBuilders.ts` ([nodes, "The builders of fragments"](../nodes/README.md#the-builders-of-fragments)). A
new argument count is a new numbered interface in each family.

**`Default`.** `Default` ([`nodes/Default.ts`](../nodes/Default.ts)) is a brand (`[sourceKind]: 'default'`); its run time is one object, `defaultObject`,
whose `[impl]` (`DefaultPart`, a `SqlPart`) writes `defaultKeyword` of the SQL builder (the keyword `default`). `connection.default()` gives it on every database except
SQLite. The types accept it only as the value of a column with a default value (`InputOfColumn` and
`InputOfOptionalColumn` of [`complexProjections/columnGroups.ts`](../complexProjections/columnGroups.ts)). It is not a
value source: code that converts a value of a column (a type adapter, the boolean of a column) must leave it as it
is.

**`Sequence`** is the interface of `SequenceQueryBuilder`: `nextValue()` and `currentValue()` give value sources.

## The dynamic conditions

A dynamic condition is a condition built at run time from a filter object, like one a request sends:
`connection.dynamicConditionFor(fields, extension?).withValues(filter)`. The user documentation is
[dynamic conditions](../../docs/api/dynamic-conditions.md) and [`docs/dynamic/`](../../docs/dynamic/).

### The two types of a filter

| Type | Over | Used for |
|---|---|---|
| `DynamicFilter<DEFINITION, EXTENSION>` | the object of value sources given to `dynamicConditionFor` (`Filterable`, a `DataToProjectOfAny`) | the parameter of `withValues` |
| `DynamicCondition<DEFINITION, EXTENSION>` | a `DynamicDefinition`: each field declared by the name of a data type (`'int'`, a name registered by the user like `'Money'`, `'ScaledBigInt<2>'`), by its data type (`MoneyType`), or by a value source | the type of a filter in a signature that doesn't mention the columns, like the parameter of an API; `DynamicConditionForModel` builds one from a model |

Both are the same shape: `LogicalFilter1` over the fields. The filter of a field is `FilterOf` of its data type (for
`DynamicCondition`, `FilterTypeOf` turns the name or the class into the data type; for `DynamicFilter`,
`MapValueSourceToFilter` reads `[valueSourceType]` of the value source). `FilterOf` lives in
[`dynamic/condition.ts`](../dynamic/condition.ts): an optional property for each operation the class of the data type
exposes with `exposeFilterOperations` ([typeSystem, "The files"](../typeSystem/README.md#the-files)).

### The numbered levels

There are no recursive types (the rule is in [CLAUDE.md](../../CLAUDE.md#other-library-rules)). A filter has two
depths, and both are numbered:

- **The fields: 5 levels**, as a complex projection. `DynamicDefinition` … `DynamicDefinition5`,
  `DynamicConditionFields` … `DynamicConditionFields5` and `DynamicFilterFields` … `DynamicFilterFields5`; the last
  level has only columns. `DynamicDefinitionLevels.test.ts` and `DataToProjectLevels.test.ts` pin that a sixth level
  isn't accepted.
- **`not`, `and` and `or`: 10 filters**, the filter and 9 nested in it. `LogicalFilter1` … `LogicalFilter9`, each
  offering `not`, `and` and `or` of the next; the tenth is `MaxNestingOf10FiltersReached<FIELDS>`, the fields only,
  marked with the empty interface `NotAndOrNestedDeeperThan10Levels` so the hover says why `not`, `and` and `or` are
  gone.
- **A group of the definition restarts the count.** The filter of a group is `LogicalFilter1` over the fields of the
  next level: up to 10 filters inside each group, up to 5 levels of groups.

The limit holds for what is written in place, an object literal checked for excess properties. A filter already typed
`DynamicCondition` placed at the tenth filter is accepted, and the run time has no limit: it walks what it receives
however deep. `types.negative/dynamic-condition.test.ts` pins the ninth and the tenth filter of `and`, `not`, an `or`
inside a group, the typed filter, and the same depth for `withValues`.

### The extensions

The second argument of `dynamicConditionFor` (`DynamicConditionExtension`, a `DataToProjectOf<DynamicConditionRule>`)
adds rules of the user: functions that receive the value of the filter and return a condition. The types follow what
`DynamicConditionBuilder` does:

| Run time | Type |
|---|---|
| A key of the filter that is a function of the extension is applied before looking for a field | `ExtensionRules` adds the rules as keys of each level; `NonReplacedField` removes a field with the name of a rule |
| A nested object of the extension goes with the group of the same name | `NestedExtension<EXTENSION, KEY>` |
| The whole extension of the level is also passed to every column, where a rule wins over an operation of the same name, and an object of rules gives nested keys (`processAdditionalColumnFilter`) | `ColumnFilterWithExtension`: `Omit<FilterOf…, keyof EXTENSION> & DynamicConditionColumnExtension<EXTENSION>`, 5 levels (`DynamicConditionColumnExtension` … `5`) |

`DynamicFilterFields` adds `ExtensionRules` only when there is an extension (`[EXTENSION] extends [never]`), so a
filter without an extension has exactly the fields.

### The names of version 1

Two kinds of names changed, and both keep working:

- **The operations** version 2 renamed (`smaller` → `lessThan`, `largeAs` → `greaterOrEqual`, `lessOrEquals` →
  `lessOrEqual`, ... and their `IfValue`). They are aliases given to `exposeFilterOperations` (in
  [`typeSystem/comparable.ts`](../typeSystem/comparable.ts)): the run time applies them, the types don't offer them,
  and a name the class or its family exposes wins over an alias. A filter written for version 1, like one another
  system sends, gives the same condition.
- **The types**: `DynamicCondition` of version 1 declared a column of a type of the user with a tuple
  (`['customInt', T]`), and had a filter type per data type (`NumberFilter`, `StringFilter`, ...). They are defined
  in [`exports/v1/expressions/dynamicConditionUsingFilters.ts`](../exports/v1/expressions/dynamicConditionUsingFilters.ts):
  the tuples are mapped to data types, level by level up to 5 (`DefinitionOfVersion1` …), and fed to the
  `DynamicCondition` of version 2; each filter type is `FilterOf` of its data type.

### The run time

[`queryBuilders/DynamicConditionBuilder.ts`](../queryBuilders/DynamicConditionBuilder.ts) walks the filter
([queryBuilders, "The other builders"](../queryBuilders/README.md#the-other-builders)). What the types rely on:

- the result starts as the neutral condition and each key adds its condition with `and` (`or` inside an `or`), so an
  empty filter, or one whose values are all missing, adds no condition; `withValues` is typed as an `'optional'`
  condition;
- the order of a key: `and`, `or`, `not`; then a rule of the extension; then a field of the definition (a group is a
  filter of its own, with the extension of its name);
- for a column, the operation is the method the class of its data type gives for that name (`[filterOperation]`),
  aliases included; a missing value adds no condition, except for `is`, `isNot` and the `*IfValue` operations; an
  operation without parameters takes `true` (the condition) or `false` (its negation);
- what doesn't fit throws a `TsSqlProcessingError` with a `DYNAMIC_CONDITION_*` reason and the path of the filter. A
  key that is no field throws even when its value is `null`.

The tolerance to a missing value is on purpose: don't reject an empty value nor add an option for it. It isn't a
security hole: the caller can send no filter at all, so the limits are the conditions written in the code.

## Invariants and traps

- **Every conditional that decides a member keeps its `any` branch** (`Gate`, `CompileErrorInThisState`), or the
  test of conformance no longer sees the member in the instantiation with `any`.
- **Not available is a message, not an absent member.** Removing a member for a database or a state loses the message
  the user reads; use `CompileError` or `NotOnThisDatabase`.
- **The group by check goes on the `this` or on the argument**, never as the type of the member: with a generic table
  the member would be unusable.
- **The compound mark is a mapped type in place.** Written through the alias, an arm with an extra column compiles
  again.
- **The result of the execute methods is written out in place** (`{ [P in keyof RESULT]: RESULT[P] }`), not through a
  named type: so the hover of the variable that receives it shows the properties of the row. Don't move it into a
  type declaration.
- **The numbered levels of one walk change together**: the 5 levels of the fields in `DynamicDefinition`, both
  `…Fields`, `DynamicConditionColumnExtension` and the definitions of version 1; the 10 `LogicalFilter`; the 5 levels of
  `SelectColumnsKinds`. They are listed in
  [complexProjections, "Numbered levels, not recursion"](../complexProjections/README.md#numbered-levels-not-recursion).
- **The types of a dynamic filter and `DynamicConditionBuilder` change together.** The order of the keys, where the
  extension goes, and which values add no condition are written once in each.
- **The filter of a data type is derived.** A method added to `exposeFilterOperations` of a class becomes a property
  of `FilterOf` for every filter of that data type and of the classes that extend it.
- **A per-database list is a fact about the engines.** Each `OfDB<…>` list must match what the SQL builder of each
  database writes and the engine accepts ([test/ENGINE_SUPPORT.md](../../test/ENGINE_SUPPORT.md)); a member offered
  where the engine rejects it breaks "what compiles is a valid query".

## How it is tested

- **What compiles and what doesn't**: the `types.negative` cells of each database (`test/db/<db>/types.negative/`):
  `select-construction`, `select`, `subqueries` (the states of the select, the compound mark, the group by, the
  recursive part), `insert`, `update`, `delete`, `fragments`, `dialect-surface` (the members each database must not
  offer, with their message), `dynamic-condition`, `dynamic-condition.from-model`, `dynamic-utilities`. A rejected
  form is a `@ts-expect-error` placed where TypeScript 7 reports the error, next to a positive control that compiles; a
  type is pinned with `assertType<Exact<…>>` of [`test/lib/assertType.ts`](../../test/lib/assertType.ts). A TS2589 on
  an `Exact` means too much branching: reduce it, never weaken the assertion.
- **What runs**: the matrix (`test/db/<db>/<version>/<connector>/`) asserts the SQL, the params, the result type and
  the rows of each statement; the dynamic conditions in `dynamic-condition.*.test.ts` (operators, combinations,
  `deep-and-or`, `extension`, `nested-extension`, `column-extension-errors`, `errors`, `from-model`, `equivalence`) and
  the `docs.dynamic.*` files; the on conflict in `insert.on-conflict*.test.ts` and `insert.shaped-on-conflict*.test.ts`;
  the fragments in `fragments*.test.ts`; `Default` in `insert.default-keyword.test.ts`.
- **[`test/runners/general/`](../../test/runners/general/)**: `DynamicConditionFilters.test.ts` (the filter of each
  data type, derived), `DynamicConditionRenamedRules.test.ts` (the names of version 1 at run time),
  `DynamicDefinitionLevels.test.ts` and `DataToProjectLevels.test.ts` (the 5 levels, a rule of the extension at the
  fourth level).
- A change to these types is a change to the type surface: one cell first (`bun run validate:tests
  postgres/newest/pg`), then the `types.negative` cells, then one cell per database, then the full
  `bun run validate:tests` ([CLAUDE.md](../../CLAUDE.md#when-adding-or-changing-public-behavior)).

## Extending

- **A new method of a statement.** Declare it in the interface of each state that offers it, gated by `Gate` (select)
  or by the state parameters (update, delete), or in the interfaces of the insert states; give the reason when it
  isn't available; implement it in the class ([queryBuilders, "Extending"](../queryBuilders/README.md#extending)); add
  the rejected forms to `types.negative`.
- **A new clause of the select.** A new `SelectClause`, added by the member that writes it, read by the gates that
  depend on it, and removed or kept by `CompoundClauses` and `RecursiveClauses` as the clause applies after a compound
  or a recursive union.
- **A member for some databases.** An `OfDB<…>` conditional with the databases that have it and a `NotOnThisDatabase`
  otherwise, and its line in the `dialect-surface` cell of each database that doesn't have it.
- **A new operation in the dynamic filters.** Expose the method in `exposeFilterOperations` of its class; the types
  and the run time follow. A renamed operation keeps its old name as an alias.
- **The `…When` methods stay.** Replacing them with a combinator (`.when(cond, q => …)`) was considered and rejected,
  because it breaks working code only to have fewer declarations.
