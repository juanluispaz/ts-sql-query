# The extras

Helpers for the user's code around the queries, outside the query builder: encrypting the ids sent outside the
application, unwrapping a synchronous promise, picking and omitting by dotted paths, naming the type of a row, and
taking the columns out of a table. None of them is used by the library to build or run a query. For the place of this
folder in the library see the [README of `src/`](../README.md).

| File | What it has | Public path |
|---|---|---|
| [`IDEncrypter.ts`](./IDEncrypter.ts) | `IDEncrypter` (`encrypt`, `decrypt`) and `isValidEncryptedID` | `ts-sql-query/IDEncrypter` |
| [`sync.ts`](./sync.ts) | `sync(promise)` | `ts-sql-query` |
| [`deepUtilities.ts`](./deepUtilities.ts) | `DeepPickPaths`, `DeepPick`, `DeepOmit`, `deepPick`, `deepOmit` | `ts-sql-query` |
| [`types.ts`](./types.ts) | The types of a row (`SelectedRow`, `InsertableRow`, `UpdatableRow`, their `…Values` and `…ShapedAs` forms), the names of the columns (`ColumnKeys`, `WritableColumnKeys`, `IdColumnKeys`, ...), `ColumnsAtPaths`, `ShapeAtPaths`, `TableOrViewOf`, `TableOrViewLeftJoinOf`, `fromRef` | `ts-sql-query` |
| [`utils.ts`](./utils.ts) | `extractColumnsFrom` and its family (`extractWritableColumnsFrom`, `extractIdColumnsFrom`, ..., the `…NamesFrom` forms, `extractWritableShapeFrom`) | `ts-sql-query` |

## `IDEncrypter`

It turns a `bigint` id into a URL-safe text of 16 chars (plus the prefix given) and back, so an id can leave the
application without showing the sequence behind it ([user documentation](../../docs/advanced/id-manipulation.md)).
The text is: the id and a checksum of it and of the prefix (`checksumValue`, two hex digits) encrypted with AES-128-CTR, in base64 with
`+`, `/` and `=` replaced by `-`, `_` and `.`; then that checksum in hex; then a public checksum of the text and the
prefix (`checksumString`). The checksum of the id also rotates the password and the initialization vector given to the
constructor, so consecutive ids give very different texts. `decrypt` checks the prefix, the public checksum, and that
the checksum inside, the one in clear and the one of the id decrypted agree, and throws an `Error` otherwise.

Invariants:

- **The format is a contract with data already published.** Texts made by an `IDEncrypter` are stored and sent by the
  user's systems; any change to the algorithm, the checksums, the rotation or the alphabet makes every text made
  before undecryptable. It doesn't change.
- **`isValidEncryptedID` and `checksumString` need nothing else** (no `crypto`, no other function of the module), so
  the user can copy them to the user interface to check an id typed by a person without the server.
- **It has its own public path**, `ts-sql-query/IDEncrypter`, because it imports `crypto` of Node: `ts-sql-query`
  itself stays free of it. Importing the module does nothing.
- An id beyond int64 gives a longer text; the order of the texts is not the order of the ids.

Tested by `column.id-encrypter.test.ts` (an encrypted id as a column of the matrix: inserts, returning, comparisons)
and `docs.advanced.id-manipulation.test.ts`.

## `sync`

`sync(promise)` returns the value (or throws the error) of a promise that has already settled when its `then` returns, and throws the
`TsSqlProcessingError` `SYNCHRONOUS_PROMISE_EXPECTED` otherwise. With a promise like `SynchronousPromise` (whose `then`
runs at once) and a runner of a synchronous SQLite driver, the user's code runs a query without `await`
([user documentation](../../docs/advanced/running-queries/synchronous-query-runners.md)).

It works because the code of `src/` has no `async` nor `await` and chains its promises with `.then`
([CLAUDE.md](../../CLAUDE.md#module--typescript-conventions)): with a synchronous promise provider, the whole chain of a
query settles before `sync` reads it. One `await` in the path of a query breaks every `-sync` cell. Those cells
(`test/db/sqlite/<version>/<connector>-sync/`) run the matrix through `sync()`; PGlite has none, it is asynchronous.

## `DeepPick`, `DeepOmit` and their paths

The deep analogues of `keyof`, `Pick` and `Omit` over dotted paths (`'org.address.city'`), for the user's own objects
([user documentation](../../docs/advanced/tables-and-rows/deep-utilities.md)). A value of `TerminalValue`
([`utils/objectUtils.ts`](../utils/objectUtils.ts): a `Date`, a binary value, a collection, the Temporal values) is a
leaf; a plain object is entered, whatever it holds.

- **Numbered levels.** `DeepPickPaths1` … `5`, `DeepPick1` … `5`, `DeepOmit1` … `5`: the 5 levels of a complex
  projection. At the fifth level `DeepPickPaths` offers the keys but no deeper path, and a path that goes deeper keeps
  the whole value. A model that refers to itself gives its paths up to that depth and compiles.
- **`DeepPick` is covariant in its model.** It is a mapped type driven by the paths, the same at every level; the only
  conditional over a value of the model is `DeepNullOf`, an `Extract` that keeps its `null`. That is what lets a generic function return the `DeepPick` of the rows of its query as
  the `DeepPick` of a business model, and why `expandTypeFromDynamicPickPaths` uses it as a bridge
  ([dynamic/README.md](../dynamic/README.md#what-each-type-answers)). A deep pick built with a conditional on the model
  (`UnionToIntersection`, a deep simplify) loses it.
- **The run time.** `deepPick` creates the intermediate objects it needs; it keeps an intermediate `null` and skips a
  path through an `undefined` one. `deepOmit` copies every object it changes and never changes the one it receives.
  Both walk the paths given, with no limit of depth.

Tested by [`DeepUtilitiesLevels.test.ts`](../../test/runners/general/DeepUtilitiesLevels.test.ts) (the same types
within 5 levels, a model that refers to itself, the depth, the covariance) and
`docs.advanced.tables-and-rows.deep-utilities.test.ts`.

## The types of a row and `extractColumnsFrom`

**The types of a row** name what a query of a table gives or receives, so the user's code doesn't spell it out:

- `SelectedRow<T>` is the row of a select of every column of a table or view (computed and virtual ones included):
  `ResultObjectValues` of `ColumnsAtPaths<T, ColumnKeys<T>>`, the same object `extractColumnsFrom(t)` gives at run time.
  Given an object of columns and expressions instead, it is the row of a select of that object. `SelectedValues` is the
  same type; the `…ProjectedAsNullable` forms use the other projector.
- `InsertableRow`, `UpdatableRow`, `UpdatableOnInsertConflictRow` (and the `…Values` and `…ShapedAs` forms) are the
  types `set` of each statement receives, taken from [`expressions/insert.ts`](../expressions/insert.ts) and
  [`expressions/update.ts`](../expressions/update.ts) (`MandatoryInsertSetsContent`, `UpdateSetsContent`,
  `OnConflictUpdateSetsContent`, ...). They are the same types, not copies: what `set` accepts and what these types
  name can't drift apart.

**`extractColumnsFrom` and its family** take from a table, a view or any object the value sources that match (every
one, the writable columns, the primary key, the autogenerated or the provided part of it), keeping the groups of
columns with what matches in them, and leaving out what the optional array names (a column, a column of a group by its
path, a whole group). The `…NamesFrom` forms give the paths; `extractWritableShapeFrom` a shape whose values are the
paths. The types are the `…ColumnKeys` of [`types.ts`](./types.ts) with `ColumnsAtPaths` and `ShapeAtPaths`.

- **What a group is.** At run time a group is an object `isColumnsGroupCandidate` of
  [`utils/columnPaths.ts`](../utils/columnPaths.ts) accepts, whose key doesn't start with `__`, that isn't already on the
  path being walked (a helper of the table that refers back to it doesn't loop), and that keeps at least one column. The
  types ask `IsColumnsGroupCandidate`. The pair is one of the
  [run-time twins](../complexProjections/README.md#the-run-time-twins) of the column groups.
- **The depth.** The types go 5 segments deep (up to 4 groups and the column: `ColumnKeys1` … `5`,
  `WritableColumnKeys1` … `5`, `IdColumnKeys…`, `AutogeneratedIdColumnKeys…`, `ProvidedIdColumnKeys…`, `ColumnsAtPaths1`
  … `5`, `ShapeAtPaths1` … `5`; `ColumnGroupKeys1` … `4`), the same depth as the columns of a table in
  [`complexProjections/columnGroups.ts`](../complexProjections/columnGroups.ts). The run time (`extractTree`,
  `extractPaths`) has no limit of depth; only the check of the path stops a loop.
- **`fromRef`** gives back, typed with its columns, a table received as `TableOrViewOf` / `TableOrViewLeftJoinOf` (a
  parameter that names the table without its columns); at run time it returns the reference.

Tested by `columns.groups.test.ts`, `types.utility-types.test.ts`, `docs.advanced.tables-and-rows.*` in the matrix, the
`types.negative` cells `utility-types.test.ts` and `columns.groups.test.ts`, and
[`ColumnGroupObjects.test.ts`](../../test/runners/general/ColumnGroupObjects.test.ts) (an object literal, an instance
of a class and an object without prototype are the same group; an object that only refers back to the table isn't
one).

## Casts that stay

The casts left in this folder are where the types and the run time differ on purpose:

- The functions that list paths (`extractColumnNamesFrom`, ...) return the `string[]` of `extractPaths` as the union of the paths their types compute.
