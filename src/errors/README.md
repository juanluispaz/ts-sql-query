# The errors

This folder has the errors of the library: `TsSqlError`, the base of every error it throws, `TsSqlQueryExecutionError`
(a failure of the database or of the driver, with the reason the error mappers of the query runners read),
`TsSqlProcessingError` (an error found while the query is written or a value is converted, without reaching the
database) and `QueryExecutionSource` (where the query was executed, kept as the cause). Each error has its
`errorReason`, one member of the union `TsSqlErrorReason`. It is at level 1 of the order of the layers, above
[`objects/`](../objects/README.md) ([`src/CONVENTIONS.md` §7](../CONVENTIONS.md#7-where-each-thing-lives)): it imports
only the questions of `objects/`, and every layer throws its errors. Read the [README of `src/`](../README.md) for the
place of each layer.

## The files

| File | What it has |
|---|---|
| [`TsSqlErrorReason.ts`](./TsSqlErrorReason.ts) | The union of the reasons (`TsSqlErrorReason`, one member per reason with its own fields), the reasons of a broken invariant of the library (`TsSqlInternalErrorReason`), `TsSqlDatabaseErrorCode`, `TsSqlDatabaseErrorNumber`: only types |
| [`TsSqlError.ts`](./TsSqlError.ts) | The classes `TsSqlError`, `TsSqlQueryExecutionError`, `TsSqlProcessingError`, `QueryExecutionSource`. Building their message and their stack never throws: a cause that is a revoked proxy, or whose `message` or `stack` throws or isn't a text, is written with `valueForMessage` or left out |
| [`valueForMessage.ts`](./valueForMessage.ts) | The value written in the message of an error (`valueForMessage`: never `[object Object]`, cut at 100 characters, counted as code points, followed by `…` and the length, and never throwing, not even with an object whose `toString`, getters or proxy traps throw, so every message that repeats a value of the user, of a driver or of the configuration calls it instead of `String` or `JSON.stringify`), which the stack of an error needs too. It asks what the value is with the questions of [`objects/plainObjects.ts`](../objects/plainObjects.ts). Not public |

All of them but `valueForMessage.ts` are public, exported by the root path `ts-sql-query`. The user documentation of the reasons is
[`docs/api/error-management/`](../../docs/api/error-management/overview.md), whose hidden maintenance note says how it
is rebuilt from this folder; what each driver gives and which reason it becomes is in the error mappers of the query
runners ([queryRunners, "The errors"](../queryRunners/README.md#the-errors)).

## Invariants and traps

- **A reason is a member of the union, with the fields it fills.** A new reason or a new field changes the public
  types: its member in `TsSqlErrorReason.ts`, with `| undefined` spelled out on an optional field (`exactOptionalPropertyTypes`), its row
  in the documentation of the errors, and a changelog entry.

## How it is tested

The reasons each failure gives are asserted in the `errors.*` files of each cell of the matrix and in the tests of the
error mappers (`test/runners/`, see [queryRunners, "How it is tested"](../queryRunners/README.md#how-it-is-tested)).

## Casts that stay

- The errors forward their `message` to the constructor of their base, whose overloads don't accept the
  `string | unknown` of the implementation.
