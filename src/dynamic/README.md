# The dynamic types over a model

This folder has the public types that let a function of the user describe a dynamic query by a model of its own (an
interface of its business), not by the columns: the filter a request sends, the order it asks for, the fields it picks.
They are only types, plus the run time of the picks. The filters themselves (`DynamicCondition`, the levels of `and`,
`or` and `not`, the extensions, the run time of `withValues`) are in the
[README of the expressions](../expressions/README.md#the-dynamic-conditions); the user documentation is
[`docs/dynamic/`](../../docs/dynamic/).

| File | What it has |
|---|---|
| [`condition.ts`](./condition.ts) | `FilterOf` (the filter of one data type), `DynamicDefinitionForModel`, `DynamicConditionForModel`; it re-exports `DynamicCondition` |
| [`orderBy.ts`](./orderBy.ts) | `OrderByForModel`; it re-exports `OrderByMode` |
| [`pick.ts`](./pick.ts) | `Pickable`, `DynamicPick`, `DynamicPickPaths`, the `PickValuesPath…` result types, and the functions `dynamicPick`, `dynamicPickPaths`, `expandTypeFromDynamicPickPaths`, `expandTypeProjectedAsNullableFromDynamicPickPaths` |

## What each type answers

- **`FilterOf<TYPE>`**: the filter of a column of that data type. Its keys are the names the class exposes to a filter
  (`FilterOperationNamesOf`, read from `[filterOperation]`, see
  [typeSystem, "The files"](../typeSystem/README.md#the-files)); the value of each is what its method takes: a
  `boolean` for a method without parameters, otherwise the union of its parameter over its overloads, without value
  sources and selects. The overloads are read by `ParameterOfOverloads`, which matches up to 4 call signatures, written
  out (no recursion); of a method with more, it reads the last four. The aliases of a class (the names of version 1) aren't keys: they are accepted only at run time.
- **`DynamicDefinitionForModel<MODEL>`**: the definition `DynamicCondition` reads, built from the model. A property
  becomes the name or the class of a data type: `boolean` → `'boolean'`, `number` → `'int'`, `string` → `'string'`,
  `Date` → `'localDateTime'`, a `Dnum` → `'dnumDecimal'`, a Temporal value its type, a `ScaledBigInt<S>` →
  `ScaledBigIntType<S>`. A union of literals is an `EnumType`; a branded text or number (a brand adds keys the base
  type doesn't have, `IsBrandOf`) is a `ComparableType`, because the model doesn't say which type of the user the
  column has: it has the operators that fit all of them, and keeps the brand in the values; a `ScaledBigInt` with a
  brand of the user is the family `ScaledBigIntsType`, without its type name. A nested object is the next level; an array, a `Map`, a `Set` or a binary value is `never` (no filter).
  The model says nothing about how the column is defined: for the exact filter of a column the user writes the
  definition by hand. `DynamicConditionForModel<MODEL, EXTENSION>` is `DynamicCondition<DynamicDefinitionForModel<MODEL>,
  EXTENSION>`.
- **`OrderByForModel<MODEL>`**: one clause of `orderByFromString`, a template literal type: the dotted path of a leaf
  of the model, optionally followed by an `OrderByMode`. Only leaves are offered (`'company.name'`, never `'company'`),
  as the run time of `orderByFromString` accepts only columns; a `Dnum`, a tuple, is a leaf; an array is not orderable.
  It is a subtype of `string`, so `orderByFromString` keeps taking a plain `string`.
- **`DynamicPick`, `DynamicPickPaths`, `PickValuesPath…`**: the types of a pick over the object of fields a select
  receives (not over a model). They are built by [`complexProjections/picking.ts`](../complexProjections/picking.ts)
  and the two projectors; see [complexProjections, "The two projectors"](../complexProjections/README.md#the-two-projectors).

**The bridges of `expandTypeFromDynamicPickPaths`.** While the names picked are a type parameter of the user's
function, the structural result of a pick is computed through mapped and conditional types that TypeScript can't
reduce, so it isn't assignable to a `Pick<Model, K>` or a `DeepPick<Model, PATHS>` the function declares. Each
overload intersects the result with two terms that are: `FlatPickValues` (keyed directly on the names picked, what
TypeScript relates to `Pick`) and `DeepPick` of [`extras/`](../extras/README.md) (covariant in its model, what it
relates to `DeepPick`). They aren't interchangeable (`FlatPickValues` iterates the names picked, `DeepPick` the keys
of the source), so both are needed. Both stay outside `Expand`, which would re-key them on a deferred `keyof`. The documented
`PickValuesPath…` types stay structural; only the return of the function carries the bridges. At run time the function
returns the result it receives. `expandTypeProjectedAsNullableFromDynamicPickPaths` is the same with the other projector.

**The rows expandTypeFromDynamicPickPaths accepts.** The result keeps what the rows have and adds what was picked, so
rows of another select would compile with properties they don't have. Each overload constrains its result to the rows
a select of `dynamicPickPaths` over the same fields can give (`RowOfDynamicPickPaths`), compared with the row of a pick
with nothing mandatory (all of it optional, through the same projector):

- A property that is a field has a value of the type of that field.
- A property that isn't a field is kept: a select can have other columns next to the pick
  (`{ ...dynamicPickPaths(fields, picked), total: … }`), and the result keeps them.
- The row must have every field (`FieldsMissingIn`), as the row of a pick always has them (each one optional), with or
  without other columns: rows of another select that share no name, or only some names, with the fields don't compile,
  `select({ id })` included, and neither do rows written by hand with only some of the fields. Rows that come from
  something else (a pick of only those fields, rows written by hand) can be valid, but their type doesn't say it, so
  only the rows of a pick, which have every field, compile. The error names what is missing:
  `Property 'title' is missing in type '…' but required in type 'RowOfASelectOfDynamicPickPaths<"title">'`. The
  names are `keyof … & string`, so that the error lists them instead of the alias that gives the keys of the row of the
  pick.
- A name in `mandatory` that is a required field of the first level (a column that is never `null`, or a nested object
  of an inner join) must be required in the rows, as `dynamicPickPaths` gives it when it receives it as mandatory. The
  constraint of `RESULT` checks it in each row (`PassItAsMandatoryToDynamicPickPathsToo`, a third argument of
  `RowOfThePick` intersected with each row, not with the array), so the error ends in `Property 'id' is optional in type
  '…' but required in type 'PassItAsMandatoryToDynamicPickPathsToo<"id">'`. With no required name in `mandatory`, the
  term is `unknown` (`MandatoryInTheRow`), which costs nothing and keeps the name of the term out of the error. A
  constraint of `MANDATORY` that read `RESULT` gave a more direct message, but cost far more for each call (measured
  with a probe of many calls like the ones of the documentation: about +1 200 to +2 100 types a call over no check at
  all, against +200 to +400 here). The names of `RowOfASelectOfDynamicPickPaths` and
  `PassItAsMandatoryToDynamicPickPathsToo` are what the error shows: TypeScript shows the alias written in the
  constraint, not one nested inside another alias, so each is written directly in `RowOfThePick` and `FieldsOfThePick`
  with the names as its argument (or as the branch a conditional resolves to, as in `MandatoryInTheRow`). The
  parameter stays `readonly MANDATORY[]`: a parameter of a type computed from `MANDATORY` lowers the priority of its
  inference, and a call whose result is assigned to a declared type inferred `MANDATORY` from that type instead (tried:
  a nested object with `projectingOptionalValuesAsNullable()` stopped compiling).

An array of rows typed as the pick of the names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them,
as a function that receives the rows of another one declares them) compiles too, with the result type it had before
`RowOfDynamicPickPaths`, except a `readonly` array of them, which gets an array where it used to get the type of one
row (see below). TypeScript can't relate a row whose type is still generic (`PickValuesPath<…, F | 'id'>` over
the `F` of the user's function) to a mapped type over its own keys, so `RowOfDynamicPickPaths` rejects it; each function
has four more array overloads (with and without `null` and `undefined`) whose constraint is the union of those two types
of the names passed (`PICK | MANDATORY`). A required name in `mandatory` is required in them, so they keep that check.
They go after the overloads of arrays, where a call with the rows of a select never reaches them, and before the
overloads of one row, so that an error is still reported against the last one. With concrete names they also accept rows
of that type, with other columns or not, like rows written by hand with the fields picked, or `select({ id })` with no
name picked and `'id'` in `mandatory`: the type is true. A single row or a page typed that way still doesn't compile,
unless it has every field:
in a probe of 40 calls like the ones of the documentation (arrays, rows and pages), the same overloads for one row
would add 1.5 % more types, and for a page 4.8 % more.

What these overloads cost, measured with `measure:compiler` against the tree without them: the library compiled from
its sources, +2.8 % of types (the check of the 8 declarations, paid without calling them), and the cell
`postgres/newest/pg` +2.3 %. A user of the published package (declaration files, with `skipLibCheck`) doesn't pay that
check: nothing for the calls with arrays and pages, which never reach these overloads, and about +4 000 types once, at
the first call with one row, which goes through them before reaching its own; then about +36 types for each such call.

Every overload of the arrays takes a `readonly` array (`readonly RESULT[]`), as the overloads of the arrays typed as the
pick do. With `RESULT[]`, a `readonly` array of the rows of a select, with the names generic or not, didn't match them
and reached the overloads of one row, whose constraint maps the elements of an array: it compiled, typed as one row (no
`length`) with the names generic, and with concrete names as an object with the members of the array that wasn't an
array and whose rows didn't get the pick. The result is a mutable array, as for the rows of a select. For the same
reason the overloads of a page constrain its `data` to a `readonly` array: a page whose `data` is `readonly` gets the
type of a page whose `data` isn't, with a mutable array. Measured against `data` as a mutable array: probes of calls with
arrays, rows and pages, right and wrong, keep their diagnostics, with about the same number of types, and `measure:compiler`
gives the library compiled from its sources the same figures and each `newest` cell about +500 types (+0.04 %).

What it can't check:

- Which fields were picked. With the names as a type parameter, the row of the select is the same whatever is picked
  (everything optional), so the rows of a pick of other names of the same fields are accepted.
- A nested name in `mandatory` (`'company.id'`), an optional column or an object of a left join: `mandatory` doesn't
  always change whether they are optional in the rows, so only a required field of the first level is compared.
- A property of a nested object that isn't a field, when the object has fields too: only the first level compares the
  names. A nested object with no field in common is rejected (TypeScript's check of weak types).
- An error reported against the last overload: with a page whose rows are wrong, TypeScript says what fails for a row,
  not for a page.
- Rows typed `any[]`, accepted on purpose, and rows with an index signature (`Record<string, unknown>[]`): for these,
  `number extends keyof ROW` holds as for an array, so without a required name in `mandatory` they compile and get the
  properties of the pick; with one, they are rejected.

Four details of the shape, each tried: the constraint starts with `object &` so that `RESULT` can't take a `null` or
`undefined` (with `{}` it simplifies away, and a `row | null` would take the overload without `null`, changing the result
type); it maps the elements of an array (`K extends number`) so that an array of wrong rows, reported against the last
overload, says which property is wrong instead of `never`, and doesn't ask the array for the fields; it is a mapped type,
not a conditional, because a conditional over `RESULT` in its own constraint accepted any row (a conditional in the keys
of a mapped type, as `FieldsMissingIn`, works, and so does one that only chooses whether an array gets the term of
`mandatory`); and the value of a field is the one of the pick without `undefined`, so an error shows the type of the
field as the user declared it.

**The run time of the picks.** `dynamicPick` and `dynamicPickPaths` copy from the object of fields what is picked or
in `mandatory`; only `true` picks; a name not in the object is ignored; a nested object is kept only when something in
it is kept. They walk the object with no limit of depth: the limit is in the types.

## Numbered levels and a model that refers to itself

No type here is recursive ([CLAUDE.md](../../CLAUDE.md#other-library-rules), "No recursive types in the library"). Each
walk over a model is written as 5 numbered levels, the deepest nesting of a complex projection:

| Walk | Levels | The last level |
|---|---|---|
| `DynamicDefinitionForModel1` … `5` | 5 | a nested object is `never`: it has no filter |
| `OrderableLeafPaths1` … `5` (of `OrderByForModel`) | 5 segments (`'a.b.c.d.e'`) | only its leaves; a nested object is too deep |
| `ParameterOfOverloads` (of `FilterOf`) | 4 call signatures | a method with more overloads gives the parameters of its last four |

A model that refers to itself (`interface Node { name: string, parent?: Node }`), which a JSON column typed with a
recursive interface can bring, compiles: its filters and its paths go 5 levels deep and stop. A recursive type would
fail there with TS2615, and explode on a wide model. Going deeper is outside what the library commits to; it isn't a
bug to fix by adding levels alone (every walk over a projection shares the depth, see
[complexProjections, "Numbered levels, not recursion"](../complexProjections/README.md#numbered-levels-not-recursion)).

## How it is tested

- [`test/runners/general/`](../../test/runners/general/): `DynamicDefinitionLevels.test.ts` (a model within 5 levels
  gives the same definition, a model that refers to itself gives its filters up to 5 levels, a definition of 6 levels
  isn't accepted), `OrderByForModel.test.ts` (the clauses, what isn't a clause, the 5 levels),
  `DynamicConditionFilters.test.ts` (`FilterOf` of each data type, and the aliases), `DataToProjectLevels.test.ts`
  (the objects a pick and a dynamic condition receive go up to 5 levels).
- The `types.negative` cells: `dynamic-condition.from-model.test.ts` and `dynamic-utilities.test.ts`.
- The matrix: `dynamic-condition.from-model.test.ts`, `dynamic-condition.pick*.test.ts`, `dynamic-pick.no-picks.test.ts`,
  `types.dynamic-utilities.test.ts` and the `docs.dynamic.*` files assert the SQL and the rows.

A type is pinned with `assertType<Exact<…>>`. A change to one of these types is checked against its previous definition
with a model that refers to itself and one nested deeper than 5 levels.
