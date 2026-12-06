# Tables, views, values and `with`s

This folder has the sources of a query: the public classes the user extends to declare a table, a view or values
(`Table`, `View`, `Values`), what they are at run time (`TableOrViewRoot`), a `with` of a select (`WithViewImpl`), the
columns of a `with` or a compound select, and the types that tell a source and its columns apart for TypeScript. It
belongs to the model at run time with the type system and the nodes, coupled on purpose: a table creates its columns,
and a column knows its table ([`src/CONVENTIONS.md` §7](../CONVENTIONS.md#7-where-each-thing-lives)). Read the
[README of `src/`](../README.md) for the place of each layer.

## The files

| File | What it has |
|---|---|
| [`Table.ts`](./Table.ts), [`View.ts`](./View.ts), [`Values.ts`](./Values.ts) | The public classes `Table`, `View` and `Values` (with `OpaqueValues` and `ValuesRoot`), with the methods that declare the columns and make the copies of a source |
| [`TableOrViewRoot.ts`](./TableOrViewRoot.ts) | `TableOrViewRoot`, the class every table, view, values and `with` is an instance of at run time; `__asTableOrViewRoot`, `__isTableOrView` and `TableOrViewRuntime` |
| [`tableOrViewMembers.ts`](./tableOrViewMembers.ts) | The bodies of the methods that `Table`, `View` and `Values` share: the copies (`as`, `forUseInLeftJoinAs`, the old values and the values for insert of a table), a declared column, a virtual column made with a fragment |
| [`WithViewImpl.ts`](./WithViewImpl.ts) | `WithViewImpl`, a `with` of a select: a `TableOrViewRoot` with the select it writes. The select creates it: `forUseInQueryAs`, the views of a recursive select, the count of `executeSelectPage` of a compound select, or of a select with a distinct, a group by, a customization, a connect by or an aggregate (`result_for_count`) |
| [`columnsFrom.ts`](./columnsFrom.ts) | The columns of a `with` and of a compound select, copied from the columns of the select: their class (`projectedColumnClassOf`) and their optionality; `allValuesFromSameLeftJoin`, which the reading of a result shares |
| [`queryColumns.ts`](./queryColumns.ts) | The walks over the columns of a query: flatten them, find one by its dotted name, its position, whether one is an aggregate, whether all are allowed (see [The columns of a query](#the-columns-of-a-query)) |
| [`ITableOrView.ts`](./ITableOrView.ts) | `ITableOrView` and its kinds by `[type]` (`ITable`, `IView`, `IValues`, `IWithView`, `ITableOrViewAlias`, `OldValues`, `ValuesForInsert`, `ForUseInLeftJoin`, `ResolvedShape`); what has a source and the constraints of a database are in [`vocabulary/sources.ts`](../vocabulary/sources.ts) |
| [`Column.ts`](./Column.ts) | The marks of a column (`DBColumn`, `WritableDBColumn`, the primary key and default value marks, `Column`, `PrimaryKeyColumn`, …) and `__getColumnOfObject`, a column of a table by its name or its path |
| [`IConnection.ts`](./IConnection.ts) | `IConnection<DB>`, what a table, a view or values reads of a connection: its `[connection]` |
| [`tableOrViewTypes.ts`](./tableOrViewTypes.ts) | The types that derive a table or a view: aliased (`AliasedTableOrView`), for a left join (`AsForUseInLeftJoin`), the old values (`AsOldValues`), customized (`CustomizedTableOrView`), a `with` (`WithView`), from a reference (`FromRefBySource`), and the required and optional columns of a set, with or without a shape |
| [`columnPaths.ts`](./columnPaths.ts) | The columns of a table in groups as flat paths (`'coords.lat'`): `__columnPathsOf`, `__tableWithColumnPaths`, `__flattenSets`, `__expandColumnNames`, `__flattenShape` (see [The columns in a group](#the-columns-in-a-group)) |
| [`leftJoinColumns.ts`](./leftJoinColumns.ts) | `__setColumnsForLeftJoin`: the required columns of a copy made for a left join become `'originallyRequired'` |

`Table`, `View`, `Values` and `OpaqueValues` are public, exported by `ts-sql-query`; the rest is reachable only through
`__UNSUPPORTED__/*`.

## What a source is at run time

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
  columns (`columnPaths.ts`) and `isUsableValue` (`queryColumns.ts`) ask it.

**The methods of `Table`, `View` and `Values`** ([`tableOrViewMembers.ts`](./tableOrViewMembers.ts)): each class
declares its methods, because their overloads and their types are its own, and calls these functions for the body. A
copy of a table or a view is a new instance of the user's class (`__newInstanceOf`, its constructor called without
arguments), so its constructor declares the columns again, now of the copy. `as` and `forUseInLeftJoinAs` give it
the alias, the mark of a left join (every column optional, `__setColumnsForLeftJoin`) and the customization of the
original; `oldValues` and `valuesForInsert` of a table, their alias (`_old_`, `_values_for_insert_`) and their mark. Values make their copies with `__copy` of `ValuesRoot` (the same rows, written as the one `with` of
the original). A declared column is created by its node (`__newDBColumn`) with the class of its data type carrying its type adapter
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

## The types of a source and of a column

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
[`extras/extractColumns.ts`](../extras/extractColumns.ts) filters by it: the `__as…Column` that each method of `Table` and `Values` calls
gives the mark its type declares. `DBColumn` alone is rarely what a type asks for; at run time `__isColumn` answers it.

## The columns in a group

A table can group columns in plain objects (`coords = { lat: …, lng: … }`). The query builders and the SQL builders
work with flat names, the path of the column (`'coords.lat'`), the same name a nested property of a select has.
[`columnPaths.ts`](./columnPaths.ts) translates: it lists the paths of a table (kept on the table under a symbol, once),
flattens the values of a set, expands the name of a group given to `ignoreIfSet` or `keepOnly` into its columns, and
flattens a shape. Its head comment says why the definition, never the value, decides what is a group. How the insert
and the update use it is in the [README of the query builders](../queryBuilders/README.md).

## The columns of a query

**[`queryColumns.ts`](./queryColumns.ts)**: the columns of a query are a tree of value sources (`QueryColumns`); a
nested object is a dotted name (`a.b`). `flattenQueryColumns` gives the flat map in select-list order and throws when
two paths give the same name (`{ 'a.b': … }` and `{ a: { b: … } }`); `getQueryColumn` finds one by dotted name;
`queryColumnPosition` gives its position from 1 in that order; `isUsableValue` says which properties are columns
(not `__…`, a value source, a table, an object literal of a projection or a group, as
[the run-time twins](../complexProjections/README.md#the-run-time-twins) say). `hasAggregationQueryColumns` answers whether a column is an
aggregate; with the `discoveryOfThisQueryOnly` of the SQL builder, an aggregate of this select, not of a subquery
inside it.

## Invariants and traps

- **Caches live on the object, under a symbol.** The columns of a table and of a shape (`columnPaths.ts`) and the
  escaped names the SQL builder keeps on a table: never a `WeakMap`, and an object that can't be extended keeps
  nothing and is computed again. `columnPaths.ts` reads its cache only as an own property, so a table made with
  `Object.create` of another one (`__tableWithColumnPaths`) doesn't read the one of its prototype.
- **The run-time twins.** The optionality of the columns of a `with`, of a compound select and of a copy for a left
  join must give the answer of the types of `src/complexProjections/`
  ([complexProjections, "The run-time twins"](../complexProjections/README.md#the-run-time-twins)).

## How it is tested

In [`test/runners/general/`](../../test/runners/general/), besides the matrix: `ColumnGroupObjects.test.ts` (a table
and a group of columns), `WithNames.test.ts`, `ProjectionRulesCompound.test.ts` (the columns of a compound select).
In each cell of the matrix: `columns.groups.test.ts` and the `insert.*` and `docs.shapes` files (the columns in groups),
the `with-values*` and `cte.*` files (the `with`s and the values), and the `types.negative` cells (what a source
accepts).

## Extending it

- **A new kind of source** gets its `N*` form in [`vocabulary/sourceName.ts`](../vocabulary/sourceName.ts), its
  `[type]` interface in `ITableOrView.ts`, and, when it has columns derived from a table, its type in
  `tableOrViewTypes.ts`.
- **What is computed once per object** is kept as `columnPaths.ts` keeps it: under a symbol, not enumerable.

## Casts that stay

The casts left in this folder are where the types and the run time differ on purpose:

- `Values.ts` declares its class over a runtime base TypeScript doesn't see (`ValuesRuntime`, like `TableOrViewRuntime`), so it reaches the members of `ValuesRoot`, and gives its columns and rows to them, through casts.
- `forUseInLeftJoin()` of `Table`, `View` and `Values` returns `forUseInLeftJoinAs('')`, whose public type (`AsAliasedForUseInLeftJoin<this, ''>`) TypeScript doesn't take for `AsForUseInLeftJoin<this>`.
- `WithViewImpl` is its own columns object for `createColumnsFrom` and `__setColumnsForLeftJoin` (typed `QueryColumns`), and returns the copies of `as` and `forUseInLeftJoin*` as the public types of a `with`; `__isAllowed` and `__hasAggregation` read methods the `SelectData` doesn't declare (the comment there says why).
- `TableOrViewRuntime` is the runtime base of `Table` and `View`; `__leftJoinCopy` passes the copy as its columns object.
- `__getColumnOfObject` walks a path of groups of columns by name (`Column.ts`).
