# The complex projections

A **complex projection** is what the user passes to `select(...)` (or to a `returning`, or to `aggregateAsArray`)
when it is more than a flat list of columns: objects inside objects, a table or a left join placed whole as a value,
the columns a table groups in objects, a pick chosen at run time. The user sees it in
[Complex projections](../../docs/queries/complex-projections.md),
[aggregate as an array of objects](../../docs/queries/aggregate-as-object-array.md),
[compound select](../../docs/queries/compound-select.md) and the dynamic picks. The questions it answers are: what
object does each row become, which properties may be missing, when is a nested object missing whole, and whether a
missing value is left out (`undefined`) or written as `null`.

This folder is **only types**: no file in it has code that runs. It answers, for TypeScript, which projection a
position accepts and which type its result has. What happens at run time with the same projection (the flat SQL
aliases, reading a row back into objects, dropping an absent object) lives elsewhere, and must give the same answer:
see [The run-time twins](#the-run-time-twins). For the rest of the library see the [README of `src/`](../README.md).

## The files

| File | What it has |
|---|---|
| [`dataToProject.ts`](./dataToProject.ts) | What a projection may be (`DataToProject`, `DataToProjectOfAny`, `DataToProjectOf`), its source (`GetDataToProjectSource`), and the names of its columns that a group by or an order by can use (`NonAggregatedColumnNames`, `RequiredColumnNames`) |
| [`projectionRules.ts`](./projectionRules.ts) | The rules that decide whether a nested object is optional: `ContainsRequiredInOptionalObject` (rule 1), `AllFromSameLeftJoinWithOriginallyRequired` (rule 2), `ContainsRequired` (rule 3) |
| [`resultWithOptionalsAsUndefined.ts`](./resultWithOptionalsAsUndefined.ts) | The result of a projection by default: a missing value is an optional property (`ResultObjectValues`, `ResultObjectValuesForAggregatedArray`) |
| [`resultWithOptionalsAsNull.ts`](./resultWithOptionalsAsNull.ts) | The result with `projectingOptionalValuesAsNullable()`: every property is there, a missing value is `null` (`ResultObjectValuesProjectedAsNullable`, `ResultObjectValuesProjectedAsNullableForAggregatedArray`) |
| [`compound.ts`](./compound.ts) | `ColumnsForCompound`: the mark a compound select (`union`, `intersect`, `except`, `minus`, their `all`, the recursive unions) compares to check that both queries have the same columns |
| [`asWithView.ts`](./asWithView.ts) | The columns of a select used as a view: `ColumnsForWithView` (`forUseInQueryAs`), `ColumnsForRecursiveView` (the view a recursive select gives to its recursive part), `ColumnsForWithLeftJoin` (a `with` for a left join) and `ColumnsForWithCopy` (an alias or a customization of a `with`) |
| [`asLeftJoin.ts`](./asLeftJoin.ts) | `ColumnsForLeftJoin`: the columns of a table, view or with view prepared for a left join (`forUseInLeftJoin`, `forUseInLeftJoinAs`) |
| [`tableAlias.ts`](./tableAlias.ts) | `ColumnsForAlias`: the columns of a table or view under another alias (`as`) |
| [`columnGroups.ts`](./columnGroups.ts) | The columns a table, view or values groups in plain objects: which keys are groups, the paths and names of their columns, and what an insert, an update or a set receives for a group |
| [`picking.ts`](./picking.ts) | The dynamic picks: the paths that can be picked (`PickablePaths`), the object of booleans of `dynamicPick` (`PickingAsBooleanObjectMap`), and the projection after a pick (`PickWithOthersAsOptionals`, `PickMandatoryOnly`) |

Who uses them: [`expressions/select.ts`](../expressions/select.ts), `insert.ts`, `update.ts` and `delete.ts` (the
`select` and the `returning`), [`AbstractConnection.ts`](../connections/AbstractConnection.ts),
`MariaDBConnection.ts`, `PostgreSqlConnection.ts` and `SqliteConnection.ts` (`aggregateAsArray`
and `aggregateAsArrayDistinct`), [`dynamic/pick.ts`](../dynamic/pick.ts), [`extras/rowTypes.ts`](../extras/rowTypes.ts),
[`tables/tableOrViewTypes.ts`](../tables/tableOrViewTypes.ts) (the alias, the left join and the groups of a table),
`vocabulary/sourceName.ts` and
[`expressions/dynamicConditionUsingFilters.ts`](../expressions/dynamicConditionUsingFilters.ts).

## The model

**The optionality of a value.** Every value source carries one of five optionalities (`OptionalType` in
[`typeSystem/valueSource.ts`](../typeSystem/valueSource.ts)):

| Optionality | Where it comes from | What it says |
|---|---|---|
| `required` | a required column, a constant, most operations over required values | it always has a value |
| `requiredOutsideRow` | `isNull()`, `isNotNull()` and `valueWhenNull(…)` of an `originallyRequired` value (`NullTestOptionality`), what is computed from them, and `count`, `countAll`, `countDistinct` and `aggregateAsArray…` | it always has a value, and it isn't of the row of a left join: it tells whether the join found the row, or something of the group |
| `optional` | an optional column, `asOptional()`, operations over an optional value | it may be missing |
| `requiredInOptionalObject` | `asRequiredInOptionalObject()` | the object that holds it makes no sense without it |
| `originallyRequired` | a required column of a table prepared for a left join (`ColumnsForLeftJoin` turns `required` into it) | it is required in its table, so it is missing only when the join found no row |

An operation over two values combines them (`CombinedOptionality` for TypeScript, `mergeOptional` and
[`nodes/operands.ts`](../nodes/operands.ts) at run time). A projection is an object whose leaves are value sources,
and the rules below read the optionality of each leaf.

**A value outside the row.** `requiredOutsideRow` is a literal of its own, as the others: the user reads it in a hover
and in an error. Every position of the library that asks for a required value takes it too: the operands of an
operation (`OperandOf` reads no optionality), the arguments of a fragment function (`RequiredArgumentOptionalType`),
limit and offset (`IntegerValueSourceLike`), a column of a select that an insert or another select of a compound
compares (`RemapValueSourceLikeType`, used by `ExecutableSelectColumns` of
[`expressions/select.ts`](../expressions/select.ts) and by `SelectForInsertOfGroup`), the mark of a compound
(`OptionalTypeRequiredOrAny`) and the value of a result (the `ValueSourceValueType…` helpers). A function of the user
typed `ValueSource<…, 'required'>` doesn't take it, as it doesn't take an `originallyRequired` value: it names the
optionality it takes. At run time `isRequiredOptionality` answers "required" for both. What rebuilds an optionality
keeps it by hand: `CombinedOptionality` and `mergeOptional` (it survives a `required` other operand), `MergeRequired`
(`concatIgnoringNull`), `CombinedOptionalityOfUnion` (the arguments of a fragment function), `CoalesceOptionality`
(`valueWhenNull` with a value source), `KeepOutsideRow` (`is`, `isNot` and their `IfValue`, which keep it when an
operand already has it and never make it); and a check written `'required' extends O` asks a second time
(`OptionalTypeForLeftJoin`, `OptionalTypeForRecursiveView`, `OptionalTypeForWithLeftJoin`, `IsRequired`). Over a
required column of a left join, `isNull()`, `isNotNull()` and `valueWhenNull()` change only when the join finds no row:
that is why they are `'requiredOutsideRow'`. Over a column optional in its table they describe the row found (a project
without an archive date), and stay `required`. A fragment is what the user declares: it is `'requiredOutsideRow'` only
through a required argument of a fragment function that is, as any other optionality of that argument.

**The input.** `DataToProject<SOURCE>` is what a `select` accepts: a table or view, a table for a left join, or an
object whose properties are value sources of the sources of the query, other objects, tables or views, or tables for a
left join. Each level is its own type (`DataToProject1` to `DataToProject5`), and the last level accepts only values.
`DataToProjectOfAny` is the same without the source (for the extras, the filters and the picks),
`DataToProjectOf<T>` the same shape with leaves of another type and no tables (the extensions of a dynamic
condition). Each level has `[source]?: SOURCE`, a property no projection gives, there for the error messages of
TypeScript: a value source and a table have the same property, so when a value of a table that isn't in the query is
placed in a projection the error ends with `Types of property '[source]' are incompatible`, naming the source of the
value, the sources the query allows, and `Did you mean '…table:TCompany/'?`. Without it the error ends with `Index
signature for type 'string' is missing in type '…'`, which doesn't say what is wrong. It doesn't change what compiles.

**The output.** The result type maps each leaf to its value type, and each nested object to an object or to
"missing", by the rules. A leaf's value type comes from the helpers of
[`typeSystem/valueSource.ts`](../typeSystem/valueSource.ts) (`ValueSourceValueTypeForObjectResult`,
`ValueSourceValueTypeForRequiredInOptionalObject`, `ValueSourceValueTypeForOptionalObjectResultSameOuterJoin` and
their `Nullable` twins); which helper applies is what the rule of the object decides.

## The projection rules

The projection rules decide, for each nested object of a projection, whether the object itself is optional and which
of its leaves may be missing. They are written once here; the user's version, with tables of rows, is in
[Rules for nested object projections](../../docs/queries/complex-projections.md#rules-for-nested-object-projections).
The examples below use `tCompany` of the documentation (`id` and `name` required; `parentId`, `ubicationLatitude` and
`ubicationLongitude` optional, the last two `string`), and `parent = tCompany.forUseInLeftJoinAs('parent')` joined by
`parentId`. Results are shown with the default projector.

The first rule that matches applies, and each nested object is judged on its own. Only the **required keys** of the
object count (`RequiredKeys`): a property a pick made optional is never a candidate for rules 1, 2 or 3. The one
exception is a value outside the row (`requiredOutsideRow`), which takes the object out of rule 2 from any key:
at run time a picked key is there, and it keeps the object (`ContainsRequiredOutsideRow`).

1. **Rule 1: a value is `requiredInOptionalObject`** (`ContainsRequiredInOptionalObject`). The object is optional.
   Its `required` and `requiredInOptionalObject` leaves are required in it, every other leaf
   (`originallyRequired` included) is optional. At run time the object is missing when any
   `requiredInOptionalObject` leaf has no value, even if others have one; its inner objects go with it.

   ```ts
   select({
       id: tCompany.id,
       ubication: { latitude: tCompany.ubicationLatitude.asRequiredInOptionalObject(), longitude: tCompany.ubicationLongitude }
   })
   // { id: number, ubication?: { latitude: string, longitude?: string } }
   // latitude null, longitude '-3.7'  →  { id: 1 }
   ```

2. **Rule 2: every leaf comes from the same left join, and one is `originallyRequired`**
   (`AllFromSameLeftJoinWithOriginallyRequired`). Its `originallyRequired` leaves act as `requiredInOptionalObject`:
   the object is optional, those leaves are required in it, and the object is missing when one of them has no value
   (the join found no row). Inner objects are ignored by this check. A leaf with no table (a constant) doesn't break
   it, and an aggregate counts only the tables of its argument, as the run time sees them; a leaf of another table, of
   two tables, or of a table that isn't a left join does, and so does a `requiredOutsideRow` leaf whatever its tables
   (`IsRequiredOutsideRow`; at run time, `allValuesFromSameLeftJoin`): a value about the row being there, or of the
   group, keeps the object, which then follows rule 3.

   ```ts
   select({ id: tCompany.id, parent: { id: parent.id, parentId: parent.parentId } })
   // { id: number, parent?: { id: number, parentId?: number } }
   // no parent row  →  { id: 1 }

   select({ id: tCompany.id, parent: { id: parent.id, name: parent.name.valueWhenNull('-') } })
   // rule 3: { id: number, parent: { id?: number, name: string } }
   // no parent row  →  { id: 1, parent: { name: '-' } }
   ```

3. **Rule 3: a leaf is `required`, or an inner object is required** (`ContainsRequired`). The object is required.
   Its `required` leaves are required; every other leaf is optional. An inner object makes its container required
   only when it is required itself: rules 1 and 2 are checked on the inner object first, and an inner object they
   match is optional.

   ```ts
   select({ id: tCompany.id, info: { name: tCompany.name, parentName: parent.name } })
   // { id: number, info: { name: string, parentName?: string } }
   ```

4. **Rule 4: anything else.** The object is optional and every leaf is optional; at run time it is missing when no
   leaf and no inner object has a value.

   ```ts
   select({ id: tCompany.id, ubication: { latitude: tCompany.ubicationLatitude, longitude: tCompany.ubicationLongitude } })
   // { id: number, ubication?: { latitude?: string, longitude?: string } }
   // latitude null, longitude null  →  { id: 1 }
   ```

What each leaf becomes, by its optionality and the rule of its object:

| Leaf | Rule 1 | Rule 2 | Rule 3 | Rule 4 |
|---|---|---|---|---|
| `required` | required | required | required | required |
| `requiredOutsideRow` | required | (never: it breaks rule 2) | required | (never) |
| `requiredInOptionalObject` | required | required | optional | optional |
| `originallyRequired` | optional | required | optional | optional |
| `optional` | optional | optional | optional | optional |
| **the object** | optional | optional | required | optional |

(Some cells are never reached by a required key: a `requiredInOptionalObject` one always makes the object rule 1,
and a `required` one keeps it out of rule 4. They apply to a key a pick made optional, which the rules don't read.)

**The first level is never optional.** The object passed to `select` is always there: `ResultObjectValues` maps its
leaves with `ValueSourceValueTypeForObjectResult` (required stays required, anything else is optional) and applies no
rule to it. The exception is `aggregateAsArray` of the connection: each element of the array follows the rules on its
first level too (`ResultObjectValuesForAggregatedArray`), but an element is never `undefined` or `null`, because the
run time leaves out of the array an element the rules make missing. The inline aggregated array of a select (`forUseAsInlineAggregatedArrayValue`) uses the plain
`ResultObjectValues`: its run time reads each element as a first level and drops nothing (see the comment in
`ForUseAsInlineAggregatedArrayValueFn` of [`expressions/select.ts`](../expressions/select.ts)).

**The `-?` and the `| undefined` of each rule.** Each rule maps its required keys with `-?` and checks a leaf as
`TYPE[K] extends ValueSourceOfOptionality<…> | undefined`. In the queries of the test cells removing them changes no type, but
the rules answer differently without them for an object with an optional key when the user compiles without
`strictNullChecks` (then `RequiredKeys` gives every key), and for a required key whose type includes `undefined`: they
stay.

**The value `any`.** When the optionality is `any` (an argument typed `any`), the checks take the least strict answer:
`IsRequired`, `IsRequiredInOptionalObject`, `IsOriginallyRequired` and `IsRequiredOutsideRow` answer "no".

**`FalseWhenNever`.** Each rule maps the required keys to `true`, `false` or `never` and takes the union; a union
that is `never` (nothing matched) becomes `false`, and the rule holds only when the union is exactly `true`. It is
written `[T] extends [never]`: a bare `T extends never` distributes over the union and gives `never` for `never`
([TypeScript#23182](https://github.com/microsoft/TypeScript/issues/23182)).

## The two projectors

The same rules are written twice, once per way of telling a missing value:

- [`resultWithOptionalsAsUndefined.ts`](./resultWithOptionalsAsUndefined.ts), the default: a leaf that may be missing
  is an optional property (`lng?: number`), an optional object is `| undefined` and an optional property of its
  container. `TransformOptionalProperties` turns each `T | undefined` property into `?: T`; it receives the object
  alone, before the caller adds `| undefined` to it. When the user compiles without `strict`, `undefined extends
  string` holds and there is no way to tell optional properties apart, so it leaves the properties as they are.
- [`resultWithOptionalsAsNull.ts`](./resultWithOptionalsAsNull.ts), after `projectingOptionalValuesAsNullable()`:
  every property is there, a leaf that may be missing is `T | null`, an optional object is `| null`.

Which one a query gets: `projectingOptionalValuesAsNullable()` of the select adds `'nullable optionals'` to its
clauses and its result becomes `ResultObjectValuesProjectedAsNullable<COLUMNS>`
([`expressions/select.ts`](../expressions/select.ts)); the compound select does the same, and so does
`projectingOptionalValuesAsNullable()` after the `returning` of an insert, an update and a delete. `aggregateAsArray`
(and `aggregateAsArrayDistinct` of MariaDB, PostgreSQL and SQLite) gives both (`AggregatedArrayProjectableAsNullableType`), and the
`projectingOptionalValuesAsNullable()` of the aggregated array picks the second. The dynamic picks have a version of
each (`PickValuesPath…` and `…ProjectedAsNullable` in [`dynamic/pick.ts`](../dynamic/pick.ts)).

**Logic about the shape of the result goes into both files** ([CLAUDE.md](../../CLAUDE.md), "Architecture"). They have
the same structure level by level; the differences are only the value-type helpers (`…ForObjectResult` against
`…ForNullableObjectResult`, and so on), `| undefined` against `| null`, and `TransformOptionalProperties`, which only
the first has.

**Picks.** After a pick, a projection may have optional properties (`PickWithOthersAsOptionals` makes the non-mandatory
ones `?:`). That is why every leaf check is `COLUMNS[P] extends AnyValueSource | undefined` and maps
`NonNullable<COLUMNS[P]>`: an optional property is still a leaf. `PickMandatoryOnly` keeps only the picked paths. A
nested object is kept when one of its inner paths is picked, so that a required object never has everything in it
optional; picking the object picks all it contains.

## Numbered levels, not recursion

The library has no recursive types ([CLAUDE.md](../../CLAUDE.md#other-library-rules), "No recursive types in the
library"): a recursive type fails on a model that refers to itself and explodes on a wide one. Every type of this
folder that walks a projection is written as numbered levels (`ResultObjectValues`, `ResultObjectValues2` …
`ResultObjectValues5`), each calling the next, and the last stops.

| What walks | Levels | The last level |
|---|---|---|
| A projection (`DataToProject`, `DataToProjectOfAny`, `DataToProjectOf`, the result types, `GetDataToProjectSource`, `NonAggregatedColumnNames`, `RequiredColumnNames`, the picks) | 5: the first level plus 4 nested objects (`a.b.c.d`, the deepest leaf `a.b.c.d.x`) | accepts only values; the result types map a deeper object to `never` |
| `ContainsRequired` … `ContainsRequired5` | 5: the object it judges and 4 levels of inner objects | an inner object one level deeper is taken as required unless rule 1 or 2 matches it |
| `ColumnsForCompound`, `ColumnsForWithView`, `ColumnsForRecursiveView`, `ColumnsForWithLeftJoin`, `ColumnsForWithCopy`, `ColumnsForLeftJoin`, `ColumnsForAlias` | 5 | keeps a deeper object as it is, without remapping it |
| The groups of a table (`HasWritableColumnAt…`, `HasRequiredColumnAt…`, `InsertInputOfGroupAt…`, `PartialInputOfGroupAt…`, `InsertValuesOfGroupAt…`, `UpdateValuesOfGroupAt…`, `SelectForInsertOfGroupAt…`) | 4 levels of groups | accepts only columns |
| The paths and names of a table's columns (`ColumnPathsAt…`, `ColumnNamesAt…`, `RequiredColumnPathsAt…`, `ColumnAtPath…`, `ShapeValuesAt…`, `ResolveShapeContentAt…`; `ShapeOfColumns` is `DataToProjectOf`) | 5 segments: up to 4 groups and the column | enters no group (`ColumnNamesAt5` still names a group, without its columns) |
| `SelectColumnsKinds` … `SelectColumnsKinds5` and `SelectColumnsKindOfValue` ([`expressions/select.ts`](../expressions/select.ts): whether a select has aggregates and columns that aren't, for the group by and the recursive part) | 5, as a projection | reads only values |
| The fields of a dynamic filter (`DynamicDefinition` … `5`, `DynamicConditionFields` … `5`, `DynamicFilterFields` … `5`, `DynamicConditionColumnExtension` … `5`, in [`expressions/dynamicConditionUsingFilters.ts`](../expressions/dynamicConditionUsingFilters.ts)) | 5 | has only columns (only rules, in `DynamicConditionColumnExtension5`) |
| `not`, `and` and `or` of a dynamic filter (`LogicalFilter1` … `LogicalFilter9`) | 10 filters: the filter and 9 nested in it; the filter of a group starts the count again | `MaxNestingOf10FiltersReached`: the fields only |

The walks over a model of the user, outside this folder, follow the same depth: see
[dynamic/README.md](../dynamic/README.md#numbered-levels-and-a-model-that-refers-to-itself) and
[extras/README.md](../extras/README.md); the dynamic filters are explained in
[expressions/README.md](../expressions/README.md#the-numbered-levels).

Beyond the limit, the input doesn't compile: a fifth nested object in a `select` is rejected, because the slot at that
depth expects a value source (`types.negative/select.test.ts`). The exception is a table placed whole: `DataToProject1`
to `DataToProject4` accept a table or a table for a left join without looking inside it, and the walks treat its
groups as nested objects. A table with groups placed deep enough goes past the fifth level, where the result types
give `never` and `ContainsRequired5` makes its assumption; nothing else reaches them. The assumption can disagree with
the run time: in `select({ id: tDeep.id, a: { b: tDeep } })`, where every column of `tDeep` is optional and one is
four groups deep (`g1.g2.g3.g4.x`), the type says `a` is required, because the group `g4` is an inner object beyond
the levels `ContainsRequired5` reads, while at run time `a` is missing when every column is null. A group whose only columns are
deeper than four levels of groups has no writable column the types can see, so `ColumnsGroupKeyOf` doesn't take it as
a group; the run time (`columnPathsOf` of [`tables/columnPaths.ts`](../tables/columnPaths.ts)) has no limit.

All the levels of one walk change together: a fix at one level is a fix at every level, in both projectors. What the
levels and the cap cost the compiler is in [`COMPILER.md`](../COMPILER.md#numbered-levels-not-recursion).

## The run-time twins

The types decide what the user's code sees; the run time decides what the user's code gets. For every place where a
type of this folder decides an optionality, there is code that decides it again at run time, and both must give the
same answer. If one side changes alone, the result stops matching its type: an object the type says is there is
missing (a crash in the user's code), or a property the type says is required arrives `undefined`.

| Type | Run time | What it decides |
|---|---|---|
| The rules of [`projectionRules.ts`](./projectionRules.ts), applied by both projectors | `transformProjectedObject` and `objectReadingOf` of [`AbstractQueryBuilder.ts`](../queryBuilders/AbstractQueryBuilder.ts) | whether a nested object read from a row exists |
| Rule 2 (`AllFromSameLeftJoinWithOriginallyRequired`) | `allValuesFromSameLeftJoin` of [`tables/columnsFrom.ts`](../tables/columnsFrom.ts), shared by the reading and the compound select | every value from the same left join |
| The rules, for the columns of a compound select | `getInnerObjectRuleToApply` and the switch over its rule in `createColumnsOfObject`, reached through `createColumnsFrom` of a compound select, in [`tables/columnsFrom.ts`](../tables/columnsFrom.ts) | the optionality of each column of the compound select |
| `WithColumn` of [`asWithView.ts`](./asWithView.ts), with `NWithColumnSource` of [`vocabulary/sourceName.ts`](../vocabulary/sourceName.ts) | `createColumnsFrom` of a `with` (`'with'`), which keeps the optionality and gives each column its origins, and the discovery of the origins that rule 2 walks ([tables, "The columns of a with"](../tables/README.md#the-columns-of-a-with)) | the optionality of each column of a with view, and which columns come from the same left join |
| `OptionalTypeForRecursiveView` and `OptionalTypeForWithLeftJoin` of [`asWithView.ts`](./asWithView.ts) | `flatColumnOptionalType` of [`tables/columnsFrom.ts`](../tables/columnsFrom.ts) (`'flatWith'`), and `setColumnsForLeftJoin` for the left join | the columns of the view of a recursive part, and of a `with` for a left join, are required or optional |
| `OptionalTypeForLeftJoin` of [`asLeftJoin.ts`](./asLeftJoin.ts) | `setColumnsForLeftJoin` of [`tables/leftJoinColumns.ts`](../tables/leftJoinColumns.ts) | `required` becomes `originallyRequired` |
| `IsColumnsGroupCandidate` and `ColumnsGroupKeyOf` of [`columnGroups.ts`](./columnGroups.ts) | `isColumnsGroupCandidate` and `isColumnsGroup` of [`tables/columnPaths.ts`](../tables/columnPaths.ts), asked through `isUsableValue` of [`tables/queryColumns.ts`](../tables/queryColumns.ts) | which property of a table is a group |

For the last pair both sides take as a candidate any object that isn't a value source, a table or view, an array, a
function or a `Date`: an object literal, an instance of a class and an object without prototype alike. A candidate is a
group when it has a column inside, at most four groups deep, without entering a table: so a helper of the table that
refers back to it (`helper = new Helper(this)`) is not a group, and walking it never loops. The type asks for a
writable column, the run time for any value source (a group of virtual columns alone is a group only at run time). The paths of the columns (`collectColumnPaths`) stop at the same depth. An object literal of a
projection, which can hold a table, is entered without the check; inside a table every object is checked.

**Reading the result.** How a row becomes objects, how each rule is checked there, and how the reading of the
projection is computed once per execution, is in the
[README of the query builders](../queryBuilders/README.md#reading-the-result). For the aggregated arrays:
`aggregateAsArray` reads each element with `transformProjectedObject` (mode `'InnerResultObject'`), so an element the
rules make missing is left out of the array; the inline aggregated array reads each element as a first level
(`transformRootObject`, mode `'ResultObject'`).

**The columns of a compound select.** The result of a compound select has the type of its first query, and its
columns are copies of the first query's columns that belong to a view without a name, not to a left join. The read
would see no left join there, so rule 2 could never hold. `createColumnsFrom` therefore writes the rule of each nested
object into the optionality of its copies, so that the read gives the same answer as on the first query:

| Rule of the object (`getInnerObjectRuleToApply`) | What the copy gets |
|---|---|
| 1 | `originallyRequired` becomes `optional` (only the marked leaves decide) |
| 2 | `originallyRequired` becomes `requiredInOptionalObject` (the read applies rule 1, which drops the object when the join found no row) |
| 3 and 4 | `requiredOutsideRow` becomes `required`, and everything else that isn't `required` becomes `optional` |
| the first level | keeps its optionality |

`getInnerObjectRuleToApply` follows the same order as the types: rule 1 as soon as a leaf is
`requiredInOptionalObject`; rule 2 when a leaf is `originallyRequired` and `allValuesFromSameLeftJoin` holds; rule 3
when a leaf is required or an inner object is rule 3 itself; rule 4 otherwise.
[`ProjectionRulesCompound.test.ts`](../../test/runners/general/ProjectionRulesCompound.test.ts) shows the case of an
object with a value of two left joins and a constant (rule 3), kept in the direct query and in the compound one.

**The columns of a with view** apply no rule: each keeps its optionality, and the rules run in the query that reads
the view as they would over the original columns. So an object of the view read whole, rebuilt from its columns, or a
new object that mixes them has the type and the rows of the same select written without the view. For rule 2 to see
which columns come from the same left join, the source of a column is the with followed by the source of its value
without its database (`NWithColumnSource`): `${DB}with:w/leftJoin-table:TAppUser/` for a column of that left join,
one member for each table the value comes from. The source of the view is the with and the sources of its columns.
Two parts of a source are left out, so a column of the view isn't taken for what it was in its select:
`noTableOrViewRequired/` (a constant of the view is a column of it: with it alone a column would count as a constant
outside the view, and `select w.c, count(*) from w` would compile) and `aggregate/` (an aggregate of the view is a
column of it, read without a group by). A column without a table has the with alone as its source (or a chain of
withs and aliases only), which rule 2 doesn't count as a table (`NIsWithColumnOfNoTable`), as it doesn't count the
constant written in the same select: an object with a constant of the view and the columns of one left join is missing
when the join finds no row. An alias of the with goes right after the with
(`${DB}with:w/alias:a/leftJoin-table:TAppUser/`), so the alias and the with are two different left joins; a with over
a with adds its own (`${DB}with:w2/with:w/…`), one more segment for each with the user chains, never a recursive type.
The run time gives the same answer with the origins of the columns
([tables, "The columns of a with"](../tables/README.md#the-columns-of-a-with)).

Two views keep the flat columns, required or optional: the one a recursive select gives to its recursive part
(`ColumnsForRecursiveView`), whose rows come from the recursive part and not from the joins of the first one, and a with
for a left join (`ColumnsForWithLeftJoin`), whose left join is the only source of its columns, as of a table's: its
required columns are required only when the join finds the row (`originallyRequired`), and every other one is optional.
The with of a compound select, and the view a recursive select gives outside it, are made from the columns of its
first select, which give its types.

**The compound mark.** `ColumnsForCompound` takes `required` and `requiredOutsideRow` for either of them and makes every
other optionality `any` (`OptionalTypeRequiredOrAny`), and maps nested objects so they are compared column by column. It is only the mark the
two queries are compared with; the result type of the compound select is the one of its first query.

## Invariants and traps

- **The rules decide objects, not SQL.** The SQL of a nested projection is flat: one column per leaf, aliased by its
  path (`"ubication.latitude"`). Nothing in this folder changes the query; it changes only what the result is.
- **Optional keys never trigger a rule.** Rules 1 to 3 read `RequiredKeys`; a pick, which makes keys optional, never
  makes an object required or optional by itself. A value outside the row in an optional key still takes the object
  out of rule 2 (it falls to rule 4), since at run time the picked key keeps it.
- **An inner object counts for its container only as a rule-3 object.** Rules 1 and 2 don't look at inner objects,
  and an optional inner object never makes its container required.
- **Rule 2 needs at least one `originallyRequired` leaf.** All leaves from the same left join, all optional in their
  table, is rule 4: a row found with nulls and no row found give the same result.
- **`asOptional()` takes a value out of rules 2 and 3**, since it is no longer `originallyRequired` or `required`.
- **The decision tree is written many times:** at levels 2 to 5 of each projector, and at the first level of each
  `ForAggregatedArray` variant (which goes on with level 2 of its projector). A change to one branch is a change to all
  of them. At the first level of an element, rules 3 and 4 give the same type (no `| undefined` is added there), so
  that level asks rules 1 and 2 only.

## How it is tested

The types are tested with `assertType<Exact<…>>` next to the rows the run time gives, so a rule changed on one side
fails either the compilation or the comparison of rows.

- The matrix of `test/db/` (the reference cell is `test/db/postgres/newest/pg/`):
  `select.complex-projection.inner-rules.test.ts` (each rule in a select, a compound and a with view),
  `select.complex-projection.mixed-rules.test.ts` (leaves of different optionalities, constants, two left joins, both
  projectors), `select.complex-projection.table-object.test.ts`, `select.nested-object-depth3-exact.test.ts` (depth 3
  and 4, both projectors), `select.compound-nested-object.test.ts`, `select.aggregate-as-array.element-projection-rules.test.ts`,
  `select.aggregate-as-array.element-outer-join-rule.test.ts`, `select.aggregate-nested-object.test.ts`,
  `select.complex-projection.value-outside-the-row.test.ts` (the values outside the row, in a select, a compound, a
  with and an element, and the functions of the user typed `'required'` that take them),
  `select.projection-alias-recursion.test.ts` (`as` and `forUseInLeftJoinAs` through a nested object),
  `cte.recursive-nested-object.test.ts`, `columns.groups.test.ts` and `docs.complex-projections.test.ts`.
- `test/db/<db>/types.negative/select.test.ts` (a fifth nested object doesn't compile) and
  `types.negative/columns.groups.test.ts`.
- [`test/runners/general/ProjectionRulesCompound.test.ts`](../../test/runners/general/ProjectionRulesCompound.test.ts):
  an object read from a compound select is the one its first query gives, as its type says.
- [`test/runners/general/ProjectionReadAnalysis.test.ts`](../../test/runners/general/ProjectionReadAnalysis.test.ts):
  the analysis kept on a nested object follows a projection changed between executions.
- [`test/runners/general/ProjectionPropertyNames.test.ts`](../../test/runners/general/ProjectionPropertyNames.test.ts):
  a property named like one every object inherits is a column.

A change to these types is checked as any change of the type surface
([CLAUDE.md](../../CLAUDE.md), "When adding or changing public behavior"): one cell first, then widen.

## Extending

- **A change to a rule** touches, together: `projectionRules.ts`; every level of both projectors and of their
  `ForAggregatedArray` variants; `getInnerObjectRuleToApply` and the switch of `createColumnsFrom`;
  `transformProjectedObject` (and `allValuesFromSameLeftJoin` for rule 2); and the user's page,
  [complex-projections.md](../../docs/queries/complex-projections.md). Its tests assert the type and the rows in a
  select, a compound select, a with view and an aggregated array, under both projectors.
- **A new optionality** is a new literal of `OptionalType`, never a mark on another one (the user reads it), and a new
  case in each `Is…` check, in each position that takes a required value, in the table of
  the leaves above, in `CombinedOptionality` and `mergeOptional`, in `OptionalTypeForRecursiveView` and `OptionalTypeForWithLeftJoin` /
  `flatColumnOptionalType`, `OptionalTypeForLeftJoin` / `setColumnsForLeftJoin`, `CompoundColumnOptionalType`, and in the read.
- **A new walk over a projection** (a remapping like `ColumnsForAlias`) is written with the same five numbered levels,
  the last one stopping. Over the groups of a table it follows the depths of `columnGroups.ts`.
- **A deeper projection** is a new level in every walk of the table in
  [Numbered levels, not recursion](#numbered-levels-not-recursion), in both projectors, plus moving the boundary of
  the `types.negative` test. The depth is shared: a walk that stops sooner than the input allows gives a wrong type.
