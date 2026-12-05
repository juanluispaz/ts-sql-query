# The internal implementations

This folder has the objects at run time behind public types that several layers share: the contexts of a query
(the state of its construction, what its query runner reads, what its type adapters receive and the chain of a
conversion), the base of the tables, views, values and `with`s, a `with` of a select, a raw fragment, the columns of
a `with` or a compound select, and the bodies of the methods of `Table`, `View` and `Values`. None of it is public:
the public types are declared in the modules of the user (`QueryContext.ts`, `TypeAdapter.ts`, `Table.ts`, ...) and
these classes implement them; the files here are reachable only through `__UNSUPPORTED__/*`. Read the
[README of `src/`](../README.md) for the place of each layer.

Most of what is here is explained where it is used; this document is the index: what each file is, who creates its
objects and when, what they must keep, and where the rest is explained.

## The files

| File | What it has | Created by, and when | Explained in |
|---|---|---|---|
| [`SqlBuildContext.ts`](./SqlBuildContext.ts) | `SqlBuildContext`, the state of the construction of the SQL of one query: its params, the context of the query hung on them, and what the SQL builder keeps while it writes (where it is, what it already wrote) | `new SqlBuildContext(this.__params)` each time a query builder writes its SQL (`query()` of the select, insert, update and delete), the count of `executeSelectPage` (with params of its own), and the connection for a procedure or a function call: one per rendering, shared by the query and all of its subqueries | [sqlBuilders, `SqlBuildContext`](../sqlBuilders/README.md#sqlbuildcontext-the-state-of-one-construction): each field, who sets it and who restores it |
| [`QueryContextImpl.ts`](./QueryContextImpl.ts) | `QueryContextImpl` (the context of a query) and `QueryParamContextImpl` (the context of each parameter), and the functions that find them on the params or hang them there | see [The context of the query](#the-context-of-the-query) | [CONTRACT §4](../queryRunners/CONTRACT.md#4-the-context-of-the-query): each field, who writes it and what it is for |
| [`TypeAdapterContextImpl.ts`](./TypeAdapterContextImpl.ts) | `TypeAdapterContextImpl`, the context a type adapter receives, and `NextTypeAdapter`, the `next` of the chain of a conversion | see [The context of the type adapters](#the-context-of-the-type-adapters) and [The chain of a conversion](#the-chain-of-a-conversion-nexttypeadapter) | [connections, "The conversion of the values"](../connections/README.md#the-conversion-of-the-values), [CONTRACT §1](../queryRunners/CONTRACT.md#1-the-pipeline) |
| [`TableOrViewRoot.ts`](./TableOrViewRoot.ts) | `TableOrViewRoot`, the class every table, view, values and `with` is an instance of at run time; `__asTableOrViewRoot`, `__isTableOrView` and `TableOrViewRuntime` | the user, with `new` of a class of a table, a view or values; the select, for a `with` | [Tables, views, values and `with`s](#tables-views-values-and-withs) |
| [`tableOrViewMembers.ts`](./tableOrViewMembers.ts) | the bodies of the methods that `Table`, `View` and `Values` share: the copies (`as`, `forUseInLeftJoinAs`, the old values and the values for insert of a table), a declared column, a virtual column made with a fragment | called by those classes | [Tables, views, values and `with`s](#tables-views-values-and-withs) |
| [`WithViewImpl.ts`](./WithViewImpl.ts) | `WithViewImpl`, a `with` of a select: a `TableOrViewRoot` with the select it writes | the select: `forUseInQueryAs`, the views of a recursive select, the count of `executeSelectPage` of a compound select, or of a select with a distinct, a group by, a customization, a connect by or an aggregate (`result_for_count`) | [sqlBuilders, `with`](../sqlBuilders/README.md#with) |
| [`columnsFrom.ts`](./columnsFrom.ts) | the columns of a `with` and of a compound select, copied from the columns of the select: their class (`projectedColumnClassOf`) and their optionality; `allValuesFromSameLeftJoin`, which the reading of a result shares | the constructor of `WithViewImpl`, and the compound select for its columns; the factory for the class of a select used as a value | [complexProjections, "The run-time twins"](../complexProjections/README.md#the-run-time-twins) |
| [`RawFragmentImpl.ts`](./RawFragmentImpl.ts) | `RawFragmentImpl`, a piece of SQL without a data type (`connection.rawFragment`) | `__createRawFragment` of the factory, called by `rawFragment` of the connection | [Raw fragments](#raw-fragments) |

## The contexts of a query

Three objects carry what is known of a query, each with a lifetime of its own:

| Object | How many | Who reads it |
|---|---|---|
| `SqlBuildContext` | one for each rendering of a query | only the SQL builders (and the nodes, which pass it to them); only its `params` and the context hung on them leave the construction |
| `QueryContextImpl` | one hung on the params of the query when it is built, and one for each execution | the query runner: the user's with `getQueryContext`, the library's directly |
| `TypeAdapterContextImpl` | one for each construction, created when first needed, and two of each SQL builder | the type adapters, the statics of the classes of the data types and the connection, during a conversion |

### The context of the query

`QueryContextImpl` implements `QueryContext`, what a query runner may read besides the SQL and the params; it travels
on the params as a property hidden under a symbol (out of a listing, a spread and `JSON.stringify`), and is never sent.

- **Built with the query.** The constructor of `SqlBuildContext` hangs one on its params (`queryContextOf`). While the
  query is written, the SQL builder writes in it what it knows of each parameter (`paramAt(index)` creates the
  `QueryParamContextImpl` of a parameter the first time it is asked: the original type, the requested one, the SQL
  data types, `forceTypeCast`, `isValueForColumn`, the metadata of the type adapters) and of the query: whether it has
  a returning clause (`containsInsertReturningClause`, `containsMutationReturningClause`), the affected row count the
  runner must give (`forcedAffectedRowCount`), the metadata the type adapters keep for the query, and the configuration
  of the connection (`_typeAdapterContextOf`, which the binding of a parameter reads). A parameter added by hand to SQL
  the user writes gets its context from its binding in `utils/queryRunnerParams.ts`, with the type given, if any.
- **One for each execution.** `__setQueryMetadata` of the query builders calls `paramsForExecution`: a copy of the
  params with a context of their own, which receives what the construction wrote (`copyBuiltTo`: the returning flags,
  the forced count, the metadata of the query and the contexts of the parameters, the same objects) and then what is
  only of this execution (where it was executed, its name and metadata, the result columns, the configuration of the
  connection, whether it is the count of a page). A query executed again before an execution ends doesn't change what
  the first one reads.
- **A query the library didn't build** has no context: `getQueryContext` gives `emptyQueryContext`.
- **Who reads it.** The user's runner reads the public part with `getQueryContext`. The library's query runners and
  the per-database modules of `utils/` read also the fields the public type doesn't have, through
  `existingQueryContextOf(params)` and `existingParamContextOf(params, index)`, which give `undefined` for params
  without a context.

`QueryParamContextImpl` is also used where a type must be resolved without a parameter: as the state of a
`TypeAdapterContextImpl` that points at no parameter, and to compute the type of each result column
(`__resultColumnsOf` of the query builders).

### The context of the type adapters

`TypeAdapterContextImpl` implements the four contexts a type adapter receives. It is **pointed** at what is processed
before each transform, instead of being created for it: `prepareParam` (a parameter, or with none a value transformed
only to look at it), `prepareProjection` (the SQL of a value that leaves the database), `prepareRead` (a value read),
`startPlaceholder` (the placeholder of the parameter just converted, which goes through the chain again) and
`clearParam`. The SQL builder does it: `_typeAdapterContextOf(context)` gives the one of the construction (kept in
`context.typeAdapterContext`), or without a construction the one of the SQL builder; `_typeAdapterReadContextOf()` the
one for the values read, apart because the requested type of a value read is resolved with a projection, which uses
the other.

- **Where its state lives.** Pointed at a parameter, the types and `forceTypeCast` it gives and changes
  (`setRequestedType`, `setRequestedSqlDataType`, ...) are those of the `QueryParamContextImpl` of the parameter, so
  what an adapter decides is already in the context of the query the runner reads. Pointed at anything else, they are
  in a `QueryParamContextImpl` of its own.
- **The requested type of a value read** is the one its projection requests: it is resolved only when an adapter asks
  for it (`requestedType`, `requestedSqlDataType`), through the SQL builder (`_resolveRequestedTypeOfProjection`).
- **The metadata.** `setMetadata` writes only in a parameter being prepared, and `setQueryMetadata` only in the
  context of the query being built: a value only looked at, or a projection called only to learn what it says, writes
  nothing.

### The chain of a conversion: `NextTypeAdapter`

A value goes to the database through four steps: the type adapter of the value, the statics of the class of its data
type (`transformValueToDB`, ... of `BaseType`), the type adapter of the type requested with one
(`setRequestedType(type, typeAdapter)`), and the connection; each one calls `next` with what it received, so a value
read meets them in the same order and each one converts what the next one gives back. `NextTypeAdapter` is that
`next`: one for each connection, which its constructor sets on the SQL builder (`_nextTypeAdapter`).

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
  `QueryContextImpl`, `QueryParamContextImpl` or `TypeAdapterContextImpl` (and of its public interface when the user
  reads it), never a loose function nor a new method of `TypeAdapter`. The functions exported by
  `QueryContextImpl.ts` only find the context on the params or hang it there; what they read or write goes through
  the class (`paramAt`, `getParam`, `copyBuiltTo`). A transform receives only what it transforms; the original type
  stays read-only next to the requested one.
- **An execution writes only what is its own.** The contexts of the parameters and the metadata of the query are
  shared by the construction and every execution: what an execution sets goes in the fields of its own
  `QueryContextImpl`.
- **No garbage.** The contexts of the type adapters are reused, not created per value; a `QueryParamContextImpl` is
  created only for a parameter that gets one; the maps of metadata only when a first value is kept. This is the code
  of every query (the hot path of the [README of `src/`](../README.md#the-hot-path)).

## Tables, views, values and `with`s

`TableOrViewRoot` is what a table, a view, values and a `with` are at run time: the name, the alias of a copy, the
customization (`createTableOrViewCustomization`: its SQL in `__template`, its name, and `__customizationApply`, which
gives it again to a copy), the marks of a copy for a left join, of the old values of an update and of the values of an
insert, and what the query reaches through it (the walks of the discovery: itself, and what its customization
reaches). It extends `LibraryObject`, the root of every object of the library the user holds (see
[the protocol of the parts of a query](../nodes/README.md#the-protocol-of-the-parts-of-a-query)), and keeps its neutral
answers where it reaches nothing.

- `Table` and `View` extend it through `TableOrViewRuntime`, a cast TypeScript doesn't see, so their public types and
  their `.d.ts` have only what they declare; `Values` extends it directly in `ValuesRoot`, which its public class
  extends through a cast the same way; `WithViewImpl` extends it directly.
- A field only some of them have is declared without an initial value (`declare`): it exists only on the objects that
  get it. Its fields are written while the object is created, through `__inCreation` (see
  [nodes, "Rules"](../nodes/README.md#rules)).
- `__isTableOrView` (`instanceof`) tells a table from a group of columns, which is any other object: the paths of the
  columns (`utils/columnPaths.ts`) and `isUsableValue` (`sqlBuilders/queryColumns.ts`) ask it.

**The methods of `Table`, `View` and `Values`** ([`tableOrViewMembers.ts`](./tableOrViewMembers.ts)): each class
declares its methods, because their overloads and their types are its own, and calls these functions for the body. A
copy of a table or a view is a new instance of the user's class (`__newInstanceOf`, its constructor called without
arguments), so its constructor declares the columns again, now of the copy. `as` and `forUseInLeftJoinAs` give it
the alias, the mark of a left join (every column optional, `__setColumnsForLeftJoin`) and the customization of the
original; `oldValues` and `valuesForInsert` of a table, their alias (`_old_`, `_values_for_insert_`) and their mark. Values make their copies with `__copy` of `ValuesRoot` (the same rows, written as the one `with` of
the original). A declared column is created by the factory with the class of its data type carrying its type adapter
(`__declaredColumn`); a virtual column made with a fragment runs its builder the first time it is written
(`__virtualColumnFromFragment`; see the exception in [nodes, "Rules"](../nodes/README.md#rules)).

**A `with` of a select** (`WithViewImpl`) keeps the SQL builder and the data of its select; its columns are created by
its constructor (`createColumnsFrom`, see below). A copy (`as`, `forUseInLeftJoinAs`) keeps the `with` it was made
from in `__originalWith`, and the query writes the original once, however many copies it uses. The view of a recursive
select inside its own recursive member writes no `with` of its own (`__ignoreWith`). A `with` whose select uses tables
of the query around it (`subSelectUsing`) has `__hasExternalDependencies`, so the select used as a value writes it. A
gate (`allowWhen`) or an aggregate inside its select is one of the `with` (`__isAllowed`, `__hasAggregation` ask the
select).

**The columns of a `with` or a compound select** ([`columnsFrom.ts`](./columnsFrom.ts)) are new columns of the view
that copy the columns of the select. Their class is the data type the select projects with the type adapter of the
value as it has it (`projectedColumnClassOf`: the text of a uuid stays the uuid, the boolean of a condition is a
value; a boolean whose adapter is a `CustomBooleanTypeAdapter` is projected as a boolean of the database, and has no
adapter). Their optionality is the run-time twin of the types of `src/complexProjections/`, and must give the same
answer: the rules and why are in [complexProjections, "The run-time twins"](../complexProjections/README.md#the-run-time-twins).

## Raw fragments

`RawFragmentImpl` is `connection.rawFragment\`...\``: SQL without a data type, with value sources and queries inside.
It is not a value source (it has no node): it can't be projected nor compared, and goes in an order by, the hooks of
`customizeQuery`, a table customization and `onConflictOnConstraint`. It is written by `_rawFragment` of the SQL
builder, and reaches what its parameters reach. The SQL builder recognises it with `instanceof` where it must (on a database that doesn't take an expression in the order by of a compound select, a fragment with parameters
there makes the select written over a wrapper). The name or the alias of a table
inside a raw fragment is a value source of its own, in [`nodes/tableOrViewRawFragment.ts`](../nodes/tableOrViewRawFragment.ts).

## How it is tested

In [`test/runners/general/`](../../test/runners/general/), besides the matrix:

- the context of the query: `QueryRunnerFunctions.test.ts` (what the query builders record, the metadata of the type
  adapters, the result columns, where it was executed, the readers of version 1), `SqlDataType.test.ts` (the SQL data
  type in the context of the query and of a type adapter);
- the chain of a conversion: `RequestedTypeAdapter.test.ts` (the order of the steps with a requested type and its
  adapter), `AdapterPropagation.test.ts`, `DataTypeConversions.test.ts`;
- the fields of `SqlBuildContext`: `OrderByOfWrapper.test.ts` (a field left set leaks into a subquery),
  `RecursiveSelectNames.test.ts` (`generatedNameOf`);
- the tables and the `with`s: `ColumnGroupObjects.test.ts` (a table and a group of columns), `WithNames.test.ts`,
  `ProjectionRulesCompound.test.ts` (the columns of a compound select).

## Casts that stay

The casts left in this folder are where the types and the run time differ on purpose:

- `WithViewImpl` is its own columns object for `createColumnsFrom` and `__setColumnsForLeftJoin` (typed `QueryColumns`), and returns the copies of `as` and `forUseInLeftJoin*` as the public types of a `with`; `__isAllowed` and `__hasAggregation` read methods the `SelectData` doesn't declare (the comment there says why).
- `TypeAdapterContextImpl` reads the conversions of a data type class (`DataTypeConversions`), statics the public `DataTypeClass` doesn't declare; `TableOrViewRuntime` is the runtime base of `Table` and `View`; `__leftJoinCopy` passes the copy as its columns object.
