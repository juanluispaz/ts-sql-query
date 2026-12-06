# The SQL data types

This folder has the SQL data types: their public model (`SqlDataType` and its forms, what a type adapter declares with
`withSqlDataType` and a class of a data type with its static `sqlDataType`), the native name of each one on each
database, read and written, and the caches kept on a SQL data type. What a SQL data type is for (the type a parameter is sent with, the size of an out bind) is in
[CONTRACT.md §2.6](../queryRunners/CONTRACT.md#26-the-sql-data-type-of-a-parameter). Read the
[README of `src/`](../README.md) for the place of each layer.

## The files

| File | What it has | Who reads it |
|---|---|---|
| [`SqlDataType.ts`](./SqlDataType.ts) | The public model: `SqlDataType`, the union of its 24 families (`ExactNumericSqlDataType`, `CharacterStringSqlDataType`, `DatetimeSqlDataType`, ...), `SqlDataTypeCommon`, `SqlDataTypeNative`, `IntervalSqlDataTypeFields`; only types, exported by `ts-sql-query` | every layer that sends or reads a value with its type |
| [`sqlDataTypeNames.ts`](./sqlDataTypeNames.ts) | Reading the name of a type of a database (`nativeTypeParts`, `argumentNumber`, `unquotedArgument`, `withNativeName`), the small id of a class of connection (`connectionClassIdOf`), and the caches kept in a SQL data type for each class of connection | the connections, the PostgreSQL parameter types, the MySQL/MariaDB SQL data types, the SQL builders (the escaped names) |

The SQL data types of PostgreSQL, SQL Server, Oracle and SQLite are read and written in their connections
(`sqlDataTypeFrom`, `buildNativeSqlDataTypeOf`); MariaDB and MySQL, which share them, have
[`connections/mySqlMariaDB/mySqlMariaDBSqlDataTypes.ts`](../connections/mySqlMariaDB/mySqlMariaDBSqlDataTypes.ts).

## The native name of a SQL data type, kept

`nativeSqlDataTypeOf(sqlDataType)` of [`AbstractConnection`](../connections/AbstractConnection.ts) gives the name of
the type of its database for a SQL data type. It is built once for each SQL data type and class of connection
(`buildNativeSqlDataTypeOf`) and kept on the SQL data type itself, as [CLAUDE.md](../../CLAUDE.md) asks of what the
library computes on each query; what the name is for is in
[CONTRACT.md §2.6](../queryRunners/CONTRACT.md#26-the-sql-data-type-of-a-parameter). How it is kept:

1. `connectionClassIdOf(connection)` gives the class of the connection a small number, the first time, kept in the
   class under a symbol.
2. `keptNativeSqlDataType` reads the array kept in the SQL data type under a symbol, not enumerable, at that index:
   the name, `null` for "the database can't hold it", `undefined` for "not built yet".
3. `keepNativeSqlDataType` writes it there; a frozen SQL data type keeps nothing and is built again each time.

`keptDerivedOfSqlDataType` and `keepDerivedOfSqlDataType` are the same cache for what a query runner derives from that
name under a key of its own (the PostgreSQL type of a parameter in
[`postgreSqlParamTypes.ts`](../queryRunners/postgreSql/postgreSqlParamTypes.ts)).

## Invariants and traps

- **Caches live on the object, under a symbol**, never in a `WeakMap`; an object that can't be extended keeps nothing
  and is computed again.

## How it is tested

`test/runners/general/SqlDataType.test.ts` and `DataTypeSqlDataType.test.ts`, and `test/runners/<db>/SqlDataTypeCatalog.test.ts`
(the native names against the catalogue of each engine).

## Casts that stay

- `sqlDataTypeNames.ts` keeps its cache under a symbol on the SQL data type.
