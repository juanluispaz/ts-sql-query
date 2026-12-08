# The type adapters

This folder has the public API of the type adapters: what a user implements to change how the values of a column or a
value are sent to the database and read from it, and the contexts it receives. A type adapter is given to a column or
a value of the query (`column('name', type, adapter)`); the library calls it in the chain of a conversion, before the
statics of the class of the data type and the connection. Read the [README of `src/`](../README.md) for the place of
each layer.

## The files

| File | What it has |
|---|---|
| [`TypeAdapter.ts`](./TypeAdapter.ts) | The interface `TypeAdapter` and the contexts it receives (`TypeAdapterContext`, `TypeAdapterValueToDBContext`, `TypeAdapterPlaceholderContext`, `TypeAdapterProjectionContext`, `TypeAdapterValueFromDBContext`), `DefaultTypeAdapter` (the `next` of the chain), `ProjectionOutput` and `ProjectionComparison`; and the adapters the library offers for every database: `CustomBooleanTypeAdapter`, `ForceTypeCast`, `withSqlDataType` |
| [`adapterQuestions.ts`](./adapterQuestions.ts) | The questions a type adapter of the library answers for the type system, each keyed by a symbol, and the function that asks it (`adapterKeptByValueWhenNull`: whether the result of `valueWhenNull` keeps the adapter of its receiver). An adapter that doesn't answer gets the answer of every adapter |

Every name of `TypeAdapter.ts` is public, exported by `ts-sql-query`. What a type adapter reads of a data type and
of a value is public too, and lives with its own concept: `DataTypeClass` in
[`typeSystem/dataTypeClass.ts`](../typeSystem/dataTypeClass.ts), and the model of the SQL data types (`SqlDataType`
and its forms) in [`sqlDataTypes/SqlDataType.ts`](../sqlDataTypes/README.md). An adapter of one database lives with the SQL
builder of that database, which recognises it: `OracleDateAsTimestampTypeAdapter` is in
[`sqlBuilders/oracle/`](../sqlBuilders/README.md#the-files), exported by `ts-sql-query/oracle`; what the type system
must ask of it, it answers through `adapterQuestions.ts`, so no layer below the SQL builders imports it. Their implementation is elsewhere, because the SQL builder points the contexts at what it
converts: `TypeAdapterContextImpl` and `NextTypeAdapter`, the chain of a conversion, are in
[sqlBuilders, "The contexts of a query"](../sqlBuilders/README.md#the-contexts-of-a-query). How each step of a
conversion is used is in [connections, "The conversion of the values"](../connections/README.md#the-conversion-of-the-values),
and what reaches the query runner in [CONTRACT §1](../queryRunners/CONTRACT.md#1-the-pipeline).

## Rules

- **What reads or changes a context is a method of its class**, never a new method of `TypeAdapter`: what is added
  later doesn't break the adapters of the users ([sqlBuilders, "Rules of the contexts"](../sqlBuilders/README.md#rules-of-the-contexts)).
- **The JSDoc here is the documentation of the user**: the hover of each member shows it.
- **Only the library makes a context.** `TypeAdapterContext`, and the four contexts that extend it, carry the mark
  `madeByTheLibrary` (`vocabulary/marks.ts`), which `TypeAdapterContextImpl` declares and no object or class of the
  user has; `NextTypeAdapter` rejects a context that isn't of the library (from JavaScript, or through a cast) with
  `INVALID_VALUE_TO_SEND_TO_DATABASE`. A type adapter, then, is tested through a query, with a `MockQueryRunner`: the
  SQL, the params and the rows it gives show what the adapter did.

## How it is tested

`test/runners/general/`: `RequestedTypeAdapter.test.ts`, `AdapterPropagation.test.ts`, `DataTypeConversions.test.ts`
(the chain of a conversion), `SqlDataType.test.ts` (the SQL data type in the context of a type adapter); in each cell
of the matrix, the `select.type-adapter.*` files and the custom boolean.
