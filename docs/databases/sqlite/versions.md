# SQLite: versions and limitations

The SQLite versions ts-sql-query writes SQL for, how far each one is tested, and what a query that compiles can meet when it runs: an error, or a result you don't expect. Read it when you use an old SQLite, or when SQLite rejects a query.

**The minimum version is SQLite 3.29, checked only as SQL.** The queries are run on the newer SQLite each driver brings. On SQLite older than 3.42, set the [`compatibilityVersion`](#what-compatibilityversion-changes): without it, operations like `getTime()` don't work.

## Versions tested

SQLite isn't a server: its version is the one your driver brings. `select sqlite_version()` gives it.

| SQLite | What is tested |
|---|---|
| The one of each driver | The queries run |
| 3.38, 3.35, 3.30 and 3.29 | The SQL the library writes for that version, run on the newer SQLite of the drivers. Nothing has run on that version, so it can reject something this page doesn't say |

They are the versions where something changes for the library, not all the ones that exist.

## What needs a newer version

| What | From SQLite | On an older version | What to do there |
|---|---|---|---|
| `returning` in an [insert](../../queries/insert.md#insert-returning), an [update](../../queries/update.md#update-returning) or a [delete](../../queries/delete.md) | 3.35 | A syntax error | `returningLastInsertedId()` for the id of one row, or a select in the same transaction |
| `returningLastInsertedId()` in an insert of several rows, from a select, or with an update on conflict | 3.35 | A syntax error | Insert the rows one by one, each with its `returningLastInsertedId()` |
| [Other tables in an update](../../queries/update.md#update-using-other-tables-or-views) (`from`) | 3.33 | A syntax error | A subquery in the `set` and in the `where` |
| [The math functions](functions.md#math-functions), like `sqrt` or `power`, and the `modulo` of a `double` | 3.35 | *no such function* | Compute it in your code |

## On every version

| What | What happens | What to do |
|---|---|---|
| A uuid, or the arithmetic of an exact decimal, with their default strategies; a [duration](functions.md#the-functions-of-durations) of a column | *no such function*, if the functions aren't registered | [Register them](functions.md#registering-them-with-one-call), or choose another [uuid](index.md#uuid-strategies) or [decimal](index.md#exact-decimals-the-decimal-strategies) strategy |
| [The insensitive operations](index.md#case-insensitive-operations-fold-ascii-only), like `containsInsensitive('é')` | They ignore the case of the letters A to Z only: `É` isn't found, without an error | Store the text also in lower case, written by your code |
| [A column of the select that isn't in the group by](../../queries/aggregate-and-group-by.md#a-column-of-the-select-that-isnt-in-the-group-by) | The value of any row of the group, without an error | `groupByNonAggregatedColumns()` |
| [A date and time in a `localdate` strategy](index.md#the-limits-of-localdate), in the hour that repeats when the summer time ends | Two instants an hour apart are the same text, without an error | A `UTC` or numeric [strategy](index.md#which-one-to-choose) |
| [A function of the database](../../configuration/mapping.md#calling-a-function-of-the-database) | *no such function*, if it isn't registered in the driver | Register it. A stored procedure can't be called: SQLite has none |
| [A difference of more than 292 years](index.md#a-difference-of-more-than-292-years) between two instants, or two dates and times | The query fails | Compute it in your code |

## Depending on the driver

| Driver | What | What happens | What to do |
|---|---|---|---|
| Bun SQL | [The functions of the library](query-runners/bun_sql_sqlite.md) | They can't be registered: *no such function* | Use `bun:sqlite` |
| Bun SQL, [sqlite-wasm](query-runners/sqlite-wasm-OO1.md) | [A transaction SQLite rolls back by itself](../../queries/transaction.md#when-the-database-rolls-back-the-transaction), with an `ON CONFLICT ROLLBACK` | The library can't tell: what follows runs outside the transaction | Let the error end the transaction, or use another driver |
| [better-sqlite3](query-runners/better-sqlite3.md#large-integers), [bun:sqlite](query-runners/bun_sqlite.md#large-integers), [node:sqlite](query-runners/node_sqlite.md#large-integers), [Bun SQL](query-runners/bun_sql_sqlite.md#large-integers) | An integer beyond 2<sup>53</sup> | `PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE` | The option of the driver for large integers |
| [node:sqlite](query-runners/node_sqlite.md) before Node.js 22.16 | The functions of the library | `registerSqliteFunctions` throws `INVALID_CONFIGURATION` | Update Node.js |
| [node:sqlite](query-runners/node_sqlite.md) before Node.js 22.16 | The id of an insert written by hand and executed with the query runner (`insertReturningLastInsertedId`) | `UNSUPPORTED_QUERY`: the driver doesn't say whether it has a `returning` | Update Node.js |

## What `compatibilityVersion` changes

The library doesn't ask the database its version: it writes the SQL of the newest one unless [`compatibilityVersion`](index.md#compatibility-version) says which one you have. Setting it doesn't give an older version what it lacks: the tables above hold with it too.

| If your SQLite is older than | Without `compatibilityVersion`, these don't work |
|---|---|
| 3.42 | `getTime()`; with dates kept as Unix time in milliseconds, also the other date functions and the current date and time |
| 3.38 | Also the current date and time, with dates kept as Unix time in seconds |
| 3.35 | Also an insert with `returningLastInsertedId()` |
| 3.30 | Also an order with `nulls first` or `nulls last` |

From SQLite 3.42 on, you don't need it.
