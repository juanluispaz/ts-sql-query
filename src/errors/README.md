# The errors

This folder has the errors of the library: `TsSqlError`, the base of every error it throws, `TsSqlQueryExecutionError`
(a failure of the database or of the driver, with the reason the error mappers of the query runners read),
`TsSqlProcessingError` (an error found while the query is written or a value is converted, without reaching the
database) and `QueryExecutionSource` (where the query was executed, kept as the cause). Each error has its
`errorReason`, one member of the union `TsSqlErrorReason`. It is at level 1 of the order of the layers, above
[`objects/`](../objects/README.md) ([`src/CONVENTIONS.md` §7](../CONVENTIONS.md#7-where-each-thing-lives)): it imports
only the questions of `objects/`, and every layer throws its errors. Read the [README of `src/`](../README.md) for the
place of each layer.

## Who the errors are for

The reader of an error is someone on a Friday night with an error in production, reading the logs to understand what
fails and fix it. That reader has shaped every error of the library: the reason, its detail, the names it carries
(table, column, constraint, value) and the message. Each choice is made for them:

- **The reason says what happened, not what is near it.** A locked account isn't a permission denied: there is no
  grant to give. An error isn't forced into the closest reason to save a detail.
- **A detail is added when it helps that reader.** If a new detail makes sense, it is added (a new readable literal),
  and the other databases are checked to see whether they can give it too. Not every detail exists on every database.
- **A field carries only what it says.** `columnName` is a column, never the first name between quotes of the
  message; when the database doesn't say it, the field is absent rather than wrong.
- **Classified by the database's own words.** The number, the SQLSTATE and the official text of the engine decide,
  checked against its catalogue; a guess from a word of the name is the last resort, matching whole words only.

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
- **Nothing of version 1 in the errors.** The errors were redesigned in version 2: no name, field or shape of version 1
  is kept next to the new one, not even for code being migrated. One name, the one that makes sense.

## How it is tested

The reasons each failure gives are asserted in the `errors.*` files of each cell of the matrix and in the tests of the
error mappers (`test/runners/`, see [queryRunners, "How it is tested"](../queryRunners/README.md#how-it-is-tested)).
