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
| [`TableOrViewRoot.ts`](./TableOrViewRoot.ts) | `TableOrViewRoot`, the class every table, view, values and `with` is an instance of at run time, with its state under `[impl]`; `isTableOrView` and `TableOrViewRuntime` |
| [`TableOrViewImpl.ts`](./TableOrViewImpl.ts) | The state of a source under its `[impl]`: `TableOrViewImpl` (name, alias, marks, customization, the walks of a query and the caches), `WithSelectImpl` (a `with` of a select) and `ValuesImpl` (values), and `tableOrViewImplOf` |
| [`tableOrViewMembers.ts`](./tableOrViewMembers.ts) | The bodies of the methods that `Table`, `View` and `Values` share: the copies (`as`, `forUseInLeftJoinAs`, the old values and the values for insert of a table), a declared column, a virtual column made with a fragment |
| [`generatedNames.ts`](./generatedNames.ts) | The names the library adds to a query, `_old_` or `_sorted_1_`, and their words (`GeneratedNameRole`): see [The names the library writes](../sqlBuilders/README.md#the-names-the-library-writes) |
| [`WithViewImpl.ts`](./WithViewImpl.ts) | `WithViewImpl`, a `with` of a select: a `TableOrViewRoot` with the select it writes. The select creates it: `forUseInQueryAs`, the views of a recursive select, the count of `executeSelectPage` of a compound select, or of a select with a distinct, a group by, a customization, a connect by or an aggregate (`_count_`) |
| [`columnsFrom.ts`](./columnsFrom.ts) | The columns of a `with` and of a compound select, copied from the columns of the select: their class (`projectedColumnClassOf`), their optionality and the origins of a column of a `with`; `allValuesFromSameLeftJoin`, which the reading of a result shares |
| [`queryColumns.ts`](./queryColumns.ts) | The walks over the columns of a query: flatten them, find one by its dotted name, its position, whether one is an aggregate, whether all are allowed (see [The columns of a query](#the-columns-of-a-query)) |
| [`TableOrViewLike.ts`](./TableOrViewLike.ts) | `TableOrViewLike` and its kinds by `[sourceKind]` (`TableLike`, `ViewLike`, `ValuesLike`, `WithViewLike`, `TableOrViewAliasLike`, `OldValues`, `ValuesForInsert`, `ForUseInLeftJoin`, `ResolvedShape` with its mark `AnyResolvedShape`), the mark of a `with` that refers to the outer query (`RefersToOuterSources` and the types that read it, see [A with that refers to the outer query](#a-with-that-refers-to-the-outer-query)), and `ConnectionLike<DB>`, what a table, a view or values reads of its connection (its `[connection]`); what has a source and the constraints of a database are in [`vocabulary/sources.ts`](../vocabulary/sources.ts) |
| [`Column.ts`](./Column.ts) | The marks of a column (`DBColumn`, `WritableDBColumn`, the primary key and default value marks, `Column`, `PrimaryKeyColumn`, …) and `getColumnOfObject`, a column of a table by its name or its path |
| [`tableOrViewTypes.ts`](./tableOrViewTypes.ts) | The types that derive a table or a view: aliased (`AliasedTableOrView`), for a left join (`AsForUseInLeftJoin`), the old values (`AsOldValues`), customized (`CustomizedTableOrView`), a `with` (`WithView`), from a reference (`FromRefBySource`), and the required and optional columns of a set, with or without a shape |
| [`columnPaths.ts`](./columnPaths.ts) | The columns of a table in groups as flat paths (`'coords.lat'`): `columnPathsOf`, `tableWithColumnPaths`, `columnsInfoOfSets`, `flattenSets`, `expandColumnNames`, `flattenShape` (see [The columns in a group](#the-columns-in-a-group)) |
| [`leftJoinColumns.ts`](./leftJoinColumns.ts) | `setColumnsForLeftJoin`: the required columns of a copy made for a left join (also a `requiredOutsideRow` column of a with) become `'originallyRequired'` |

`Table`, `View`, `Values` and `OpaqueValues` are public, exported by `ts-sql-query`; the rest is reachable only through
`__UNSUPPORTED__/*`.

## What a source is at run time

`TableOrViewRoot` is what a table, a view, values and a `with` are at run time. Its own properties are only the
columns and the groups of columns of the user: whatever the library keeps of it is in one object under the key
`[impl]` ([`src/CONVENTIONS.md` §2](../CONVENTIONS.md#2-internal-state)), defined by the constructor of the root, not
enumerable, so a spread or a `for…in` of a table sees only its columns, and no name of the user is reserved: a column
or a group called `__name` or `__legacy` is a column like any other. That object, a `TableOrViewImpl`
([`TableOrViewImpl.ts`](./TableOrViewImpl.ts)), has the name, the alias of a copy, the customization
(`createTableOrViewCustomization`: its SQL in `template`, its name, and `customizationApply`, which gives it again to a
copy), the marks of a copy for a left join, of the old values of an update and of the values of an insert, the caches
(the escaped name and alias, the paths of the columns), and what the query reaches through it (the walks of a
query: the table itself, which is the object the user holds, and what its customization reaches). It extends
`QueryPart` (see [the protocol of the parts of a query](../nodes/README.md#the-protocol-of-the-parts-of-a-query)).
`TableOrViewRoot` extends `LibraryObject`, the root of every object of the library the user holds, and answers the
walks of a query by asking its `[impl]`. `tableOrViewImplOf(tableOrView)` gives the `[impl]` of a table of the
public types.

- `Table` and `View` extend it through `TableOrViewRuntime`, a cast TypeScript doesn't see, so their public types and
  their `.d.ts` have only what they declare; `Values` extends it directly in `ValuesRoot`, which its public class
  extends through a cast the same way; `WithViewImpl` extends it directly.
- Every field of the impl is written by its constructor, always in the same order, so every impl of a class has one
  shape; a copy (`as`, `forUseInLeftJoinAs`, `oldValues`, ...) writes its alias and its marks in the impl of the new
  object right after creating it.
- `isTableOrView` (`instanceof`) tells a table from a group of columns, which is any other object: the paths of the
  columns (`columnPaths.ts`) and `isUsableValue` (`queryColumns.ts`) ask it.
- Its own properties are the columns and the groups, so `TableOrViewRoot` declares them with an index signature of
  `unknown`: the walks over the columns (`setColumnsForLeftJoin`, the names of the columns of values,
  `createColumnsFrom` into a `with`) take it as a `ColumnsObject` and ask what each property is. A copy made for a
  left join is one too, although its public type (`ForUseInLeftJoin`) keeps it out of the other joins:
  `tableOrViewOfLeftJoin` gives it to the joins as the table or view it is.

**The methods of `Table`, `View` and `Values`** ([`tableOrViewMembers.ts`](./tableOrViewMembers.ts)): each class
declares its methods, because their overloads and their types are its own, and calls these functions for the body. A
copy of a table or a view is a new instance of the user's class (`newInstanceOf`, its constructor called without
arguments), so its constructor declares the columns again, now of the copy. `as` and `forUseInLeftJoinAs` give it
the alias, the mark of a left join (every column optional, `setColumnsForLeftJoin`) and the customization of the
original; `oldValues` and `valuesForInsert` of a table, their alias (`_old_`, `_values_for_insert_`) and their mark. Values make their copies with `copyOfValues` (the same rows, written as the one `with` of
the original, which the `source` of the impl of the copy keeps). A declared column is created by its node (`newDBColumn`) with the class of its data type carrying its type adapter
(`declaredColumn`); a virtual column made with a fragment runs its builder the first time it is written
(`virtualColumnOfFragment`; see the exception in [nodes, "Rules"](../nodes/README.md#rules)).

**A `with` of a select** (`WithViewImpl`) keeps the SQL builder and the data of its select in its impl
(`WithSelectImpl`); its columns are created by its constructor (`createColumnsFrom`, see below). A copy (`as`,
`forUseInLeftJoinAs`) keeps the impl of the `with` it was made from in `originalWith`, and the query writes the
original once, however many copies it uses. The view of a recursive select inside its own recursive member writes no
`with` of its own (`ignoreWith`). A `with` whose select uses tables of the query around it has
`hasExternalDependencies`, so the select used as a value writes it: see [A with that refers to the outer
query](#a-with-that-refers-to-the-outer-query). A gate (`allowWhen`) or an aggregate inside its select is one of the
`with` (`isAllowed`, `contains` of its impl ask the select).

**The columns of a `with` or a compound select** ([`columnsFrom.ts`](./columnsFrom.ts)) are new columns of the view
that copy the columns of the select. Their class is the data type the select projects with the type adapter of the
value as it has it (`projectedColumnClassOf`: the text of a uuid stays the uuid, the boolean of a condition is a
value; a boolean whose adapter is a `CustomBooleanTypeAdapter` is projected as a boolean of the database, and has no
adapter). The columns of a compound select belong to one view without a name, shared by every compound select: no query
writes it nor compares it. Their optionality is the run-time twin of the types of `src/complexProjections/`, and must give the same
answer: the rules and why are in [complexProjections, "The run-time twins"](../complexProjections/README.md#the-run-time-twins).

### A with that refers to the outer query

A `with` made of a select that refers to tables of the outer query (`forUseInQueryAs` of a select of `subSelectUsing`,
or of a select that reads such a `with`) can only be read inside that outer query: it is written inside the select
that reads it, never at the top of the statement. Its own source stays the `with`'s; the tables of the outer query go
apart, so the scope of the select that reads it grows without mixing them into the source of its columns.

- **In the types**, the `with` carries the mark `[outerSources]` (`RefersToOuterSources<OUTER>`, the sources of those
  tables), kept by its alias, its left join and its customization (`OuterSourcesMark` in `tableOrViewTypes.ts`). The
  from and the joins of a select take it with an extra type parameter `OUTER`, inferred from the optional mark
  (`MaybeRefersToOuterSources<OUTER>`), and add it to `REQUIRED` (`OuterSourcesRequired<OUTER>`). It is inferred, not
  computed from the type of the table: a conditional over a generic table would stay unresolved in `REQUIRED`, and a
  query over a generic table would no longer execute; with nothing to infer, `OUTER` keeps its default, `never`, and
  `REQUIRED` doesn't change. With them in `REQUIRED` the select is a subquery for the types (no `execute*`), its
  value, its `in` and its `exists` need those tables in the query around them, and its select can name their columns.
  `OuterSourcesOf<SOURCE>` reads them back from the source of a select (the next part of a compound or recursive
  select, `forUseInQueryAs`, an insert from a select). The from of an update and the using of a delete, which are inside no other query, reject it with
  `WithoutOuterSources`.
- **At run time**, the select data adds the tables of the outer query of such a `with`, given to its from or a join,
  to its `outerTablesOrViews` (`addOuterTablesOrViewsOf`, which asks `outerTablesOrViewsOfItsSelect` of the impl),
  once, when the query is built. That list is what `registerTableOrView` (the optional joins of the outer query it
  needs), `isAllowed`, `getOldValues` and the fake names of the old values of an update read, and what
  `hasExternalDependencies` of a `with` made of that select is computed from. `WithSelectImpl.registerRequiredColumn`
  asks its select for the columns of those tables it writes, so the `_old_` subquery of an update pre-projects them.
  The select a recursive select gives outside it (over the view of the recursive one) adds them too: its part that
  repeats can refer to tables of the outer query its first part doesn't.
- **Where it is written**: inside the select that reads it, except a recursive one where the SQL builder writes it near
  the query it refers to (MySQL, [sqlBuilders, "`with`"](../sqlBuilders/README.md#with)): `isRecursiveWithOfTheOuterQuery`
  of the impl says it is one, and a select used as a value carries it, with the `with`s it reads, in the `with`s of
  the select that holds it (`addInlineQueryWiths`).

### The columns of a with

A `with` reads the columns of its select, or of the first select of a compound one (`WithViewImpl` walks
`firstQuery` down to it): those are the columns its types are made of, while the columns of a compound select already
carry the rule of their object. `createColumnsFrom` makes them in one of three ways (`ColumnsCreation`):

- `'with'` (`forUseInQueryAs`, the view a recursive select gives outside it, an alias of a `with`): each column keeps
  its optionality (`required`, `optional`, `originallyRequired`, `requiredInOptionalObject`) and gets its **origins**,
  `ColumnNode.origins`: one `WithColumnOrigin` for each table or view its value comes from, made once per table or view
  of the `with` and shared by the columns that come from the same one. The `with` keeps what makes them
  (`WithSelectImpl.originsOfColumns`, an `OriginsOfAWith`): the tables already seen and their origins in two small
  arrays, where an origin is found by the index of its table (the tables of a select are few, so a loop costs less than
  a `Map`). They are made the first time the walk of the origins asks for those of a column, not when the `with` is
  created: until then the column keeps the value of the select they come from (`originValue`), and asks its `with` for
  them (`TableOrViewImpl.originsOf`). A copy of the column (`asRequiredInOptionalObject`) keeps the same value and the
  same `with`, so it gets the same origins. An origin is a `TableOrViewRoot` of its own that is a left join when the
  table or view it stands for is one. A column of no table (a constant, `countAll`, a select that refers to no row)
  has no origins, and registers nothing in the walk of the origins, as the value it comes from: rule 2 doesn't
  count it as a table, as in the select written without the `with`. An alias makes its columns again, with origins of
  its own.
- `'flatWith'` (the view a recursive select gives to its recursive part, the copy of a `with` for a left join, and the
  `_count_` of a page): `required` stays, everything else is `optional`, no origins. Its rows come from the
  recursive part, or the left join is the only source of its columns, as of a table's.
- `'compound'`: the rule of each object is written into its copies (complexProjections, "The run-time twins").

**The walk of the origins.** Rule 2 at run time (`allValuesFromSameLeftJoin`) walks the columns with
`registerTableOrView` and `'originsOfWithColumns'` ([nodes, "The walks"](../nodes/README.md#the-walks)): there a column
with origins registers them instead of its `with` (`ColumnNode.registerTableOrView`), and an operation registers what
its operands register, so the origins go through it as the tables do. Every other walk (the `from`, `isAllowed`, the
optional joins) is `'asWritten'` and sees the `with`. The origins are what the source of a column of a `with` is for the types
(`NWithColumnSource`: the `with` followed by the source of the value): two origins are the same object exactly when
two sources are the same string, so the run time answers rule 2 as the types do. The first time rule 2 asks for a
column of a `with`, when a result is read or when a compound select over the `with` is created (the rule of each of
its objects), the tables of the value of that column are registered and its origins made; after that it costs nothing
more.

## The types of a source and of a column

[`TableOrViewLike.ts`](./TableOrViewLike.ts) has the interfaces that tell, for TypeScript, what a source is, by `[sourceKind]`:
`'table'`, `'view'`, `'values'`, `'with'`, `'tableOrViewAlias'`, and the special ones, `'oldValues'`,
`'valuesForInsert'`, `'forUseInLeftJoin'`, `'resolvedShape'`, `'rawFragment'`. What the query builders accept is
written with these (an `insertInto` takes an `TableLike`, never an `ViewLike`).

[`Column.ts`](./Column.ts) answers two separate questions with two marks: whether a value source is a column of a
source (`DBColumn`, `[sourceKind]: 'column'`), and whether the user gives it a value in an insert, an update or a row of
`Values` (`WritableDBColumn`, `[writable]: true`). A column of a view or of a `with` carries neither mark; a computed
column and a virtual column carry neither. Whether a source accepts an insert, an update or a delete is decided by the
type of the source (`TableLike`), never by these marks: the columns of `Values` are writable, and `Values` can't be
updated. At run time its node, a `ColumnNode`, has `writable`, `isComputed`, `hasDefault` and
`isPrimaryKey` ([`nodes/column.ts`](../nodes/column.ts)); `writable` must agree with the mark on every source, because
[`extras/extractColumns.ts`](../extras/extractColumns.ts) filters by it: the `as…Column` that each method of `Table` and `Values` calls
gives the mark its type declares. `DBColumn` alone is rarely what a type asks for; at run time `isColumn` answers it.

## The columns in a group

A table can group columns in plain objects (`coords = { lat: …, lng: … }`). The query builders and the SQL builders
work with flat names, the path of the column (`'coords.lat'`), the same name a nested property of a select has.
[`columnPaths.ts`](./columnPaths.ts) translates: it lists the paths of a table (kept in its `[impl]`, once),
flattens the values of a set, expands the name of a group given to `ignoreIfSet` or `keepOnly` into its columns, and
flattens a shape. Its head comment says why the definition, never the value, decides what is a group. How the insert
and the update use it is in the [README of the query builders](../queryBuilders/README.md).

## The columns of a query

**[`queryColumns.ts`](./queryColumns.ts)**: the columns of a query are a tree of value sources (`QueryColumns`); a
nested object is a dotted name (`a.b`). `flattenQueryColumns` gives the flat map in select-list order and throws when
two paths give the same name (`{ 'a.b': … }` and `{ a: { b: … } }`); `getQueryColumn` finds one by dotted name;
`queryColumnPosition` gives its position from 1 in that order; `isUsableValue` says which properties are columns
(a value source, a table, an object literal of a projection or a group, whatever its name, as
[the run-time twins](../complexProjections/README.md#the-run-time-twins) say). `queryColumnsContain` answers whether a
column has what a search looks for; with `aggregatesOfThisQuery`, an aggregate of this select, not of a subquery inside
it.

## Invariants and traps

- **The caches of a source are fields of its `[impl]`**: the paths of its columns (`columnPaths.ts`) and the escaped
  name and alias the SQL builder keeps (never a `WeakMap`). Nothing is written on a shape, an object of the
  user: the columns info of a shape is computed when the query builder asks for it (once for all the rows of a
  `values` of many rows), and not kept.
  `tableWithColumnPaths` gives a new object without prototype with a key for each column and group,
  never an `Object.create` of the table, which would inherit its `[impl]`.
- **Nothing of the library is a property of a table.** A walk over the properties of a table, a group or a projection
  (`for…in`) sees only what the user declared, so it needs no filter by name.
- **The run-time twins.** The optionality of the columns of a `with`, of a compound select and of a copy for a left
  join must give the answer of the types of `src/complexProjections/`
  ([complexProjections, "The run-time twins"](../complexProjections/README.md#the-run-time-twins)), and the origins of
  a column of a `with` the answer of its source: an alias of a `with` with the same origins as the `with` would put two
  copies of a left join in one object of rule 2, and a copy for a left join that kept them would hide that its own left
  join is the source of its columns.

## How it is tested

In [`test/runners/general/`](../../test/runners/general/), besides the matrix: `ColumnGroupObjects.test.ts` (a table
and a group of columns), `WithNames.test.ts`, `ProjectionRulesCompound.test.ts` (the columns of a compound select).
`cte.same-result-as-direct-select.test.ts` of each cell compares a `with` read back with the select written without
it, in its type and its rows.
In each cell of the matrix: `columns.groups.test.ts` and the `insert.*` and `docs.shapes` files (the columns in groups),
`columns.names-with-two-underscores.test.ts` (columns, groups and keys of a projection named like the library's own
properties once were),
the `with-values*` and `cte.*` files (the `with`s and the values), and the `types.negative` cells (what a source
accepts).

## Extending it

- **A new kind of source** gets its `N*` form in [`vocabulary/sourceName.ts`](../vocabulary/sourceName.ts), its
  `[sourceKind]` interface in `TableOrViewLike.ts`, and, when it has columns derived from a table, its type in
  `tableOrViewTypes.ts`.
- **What is computed once per object** is a field of its impl, written as `undefined` by the constructor.

## Casts that stay

The casts left in this folder are where the types and the run time differ on purpose:

- `Values.ts` declares its class over a runtime base TypeScript doesn't see (`ValuesRuntime`, like `TableOrViewRuntime`), so it reaches the members of `ValuesRoot`, and gives its columns and rows to them, through casts.
- `forUseInLeftJoin()` of `Table`, `View` and `Values` returns `forUseInLeftJoinAs('')`, whose public type (`AsAliasedForUseInLeftJoin<this, ''>`) TypeScript doesn't take for `AsForUseInLeftJoin<this>`.
- `WithViewImpl` is its own columns object for `createColumnsFrom` and `setColumnsForLeftJoin` (typed `QueryColumns`), and returns the copies of `as` and `forUseInLeftJoin*` as the public types of a `with`; `isAllowed` and `contains` of `WithSelectImpl` read methods the `SelectData` doesn't declare (the comment there says why), and its walks add the `with` the user holds to the list of `with`s, typed `WithViewLike`.
- `tableOrViewImplOf` reads the `[impl]` of a table of the public types, which don't declare it.
- `TableOrViewRuntime` is the runtime base of `Table` and `View`; `leftJoinCopy` passes the copy as its columns object.
- `getColumnOfObject` walks a path of groups of columns by name (`Column.ts`).
