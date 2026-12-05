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
