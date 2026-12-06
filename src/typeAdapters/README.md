# The type adapters

This folder has the public API of the type adapters: what a user implements to change how the values of a column or a
value are sent to the database and read from it, and the contexts it receives. A type adapter is given to a column or
a value of the query (`column('name', type, adapter)`); the library calls it in the chain of a conversion, before the
statics of the class of the data type and the connection. Read the [README of `src/`](../README.md) for the place of
each layer.

## The files

| File | What it has |
|---|---|
| [`TypeAdapter.ts`](./TypeAdapter.ts) | The interface `TypeAdapter` and the contexts it receives (`TypeAdapterContext`, `TypeAdapterValueToDBContext`, `TypeAdapterPlaceholderContext`, `TypeAdapterProjectionContext`, `TypeAdapterValueFromDBContext`), `DefaultTypeAdapter` (the `next` of the chain), `ProjectionOutput` and `ProjectionComparison`; the model of the SQL data types (`SqlDataType` and its 26 forms); `DataTypeClass`, what a type adapter reads of the class of a data type; and the adapters the library offers: `CustomBooleanTypeAdapter`, `ForceTypeCast`, `withSqlDataType` and `OracleDateAsTimestampTypeAdapter` |

Every name of `TypeAdapter.ts` is public (exported by `ts-sql-query`, and `OracleDateAsTimestampTypeAdapter` by
`ts-sql-query/oracle`). Their implementation is elsewhere, because the SQL builder points the contexts at what it
converts: `TypeAdapterContextImpl` and `NextTypeAdapter`, the chain of a conversion, are in
[sqlBuilders, "The contexts of a query"](../sqlBuilders/README.md#the-contexts-of-a-query). How each step of a
conversion is used is in [connections, "The conversion of the values"](../connections/README.md#the-conversion-of-the-values),
and what reaches the query runner in [CONTRACT §1](../queryRunners/CONTRACT.md#1-the-pipeline).

## Rules

- **What reads or changes a context is a method of its class**, never a new method of `TypeAdapter`: what is added
  later doesn't break the adapters of the users ([sqlBuilders, "Rules of the contexts"](../sqlBuilders/README.md#rules-of-the-contexts)).
- **The JSDoc here is the documentation of the user**: the hover of each member shows it.

## How it is tested

`test/runners/general/`: `RequestedTypeAdapter.test.ts`, `AdapterPropagation.test.ts`, `DataTypeConversions.test.ts`
(the chain of a conversion), `SqlDataType.test.ts` (the SQL data type in the context of a type adapter); in each cell
of the matrix, the `select.type-adapter.*` files and the custom boolean.
