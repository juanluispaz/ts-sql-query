# MySQL: versions and limitations

The MySQL versions ts-sql-query is tested on, and what a query that compiles can meet when it runs on one of them: an error of the database, or a result you don't expect. Read it to choose a version, or when the database rejects a query.

**The minimum version tested is MySQL 5.7.** On MySQL older than 9, set the [`compatibilityVersion`](#what-compatibilityversion-changes): without it, a query can fail or give other rows.

## Versions tested

ts-sql-query is tested against real databases of MySQL 5.7, 8.0 and 26.10. They are the versions where something changes for the library, not all the ones that exist: a version between two of them, like 8.4 or 9.7, isn't run. MySQL 8.0 is run in one of its last releases, 8.0.46; the next table says which earlier releases of 8.0 lack something.

Oracle's support of two of them has ended: MySQL 5.7 in October 2023 and 8.0 in April 2026.

## What needs a newer version

| What | From MySQL | On an older version | What to do there |
|---|---|---|---|
| [Recursive queries](../../queries/recursive-select.md) | 8.0.1 | With the [`compatibilityVersion`](#what-compatibilityversion-changes) of 5.7, `UNSUPPORTED_QUERY`; nothing is sent | A query for each level |
| [`intersect`, `except`, `minus`](../../queries/compound-select.md) and their `All` versions | 8.0.31 | Error 1064 | `in` and `notIn`, or `exists` and `notExists`, with a subquery |
| [`Values`](../../configuration/mapping.md#mapping-constant-values-as-view) | 8.0.19 | An error of the database; with the [`compatibilityVersion`](#what-compatibilityversion-changes) of 5.7, `UNSUPPORTED_QUERY`, and nothing is sent | One query for each row |
| [An inline array of objects](../../queries/aggregate-as-object-array.md#ordering-and-limiting-the-array) that refers to the outer query and has an order, a limit, a `distinct`, a group by or a compound | 8.0.14 | Error 1054, *Unknown column* | [`aggregateAsArray`](../../queries/aggregate-as-object-array.md#aggregate-as-an-array-of-objects) with a join and a group by, and order the array in your code |
| [A `with` that refers to the outer query](../../queries/cte-subqueries.md#a-view-that-refers-to-the-outer-query) | 8.0.14 | Error 1054, *Unknown column* | The select written as a subquery |
| [`replaceAllInsensitive`](../../configuration/collations.md#replaceallinsensitive-the-insensitive-twin) | 8.0.4 | Error 1305: `regexp_replace` doesn't exist | Replace the text in your code |
| [`replaceAll('', …)`](../../configuration/connection.md#an-empty-text-written-in-the-query), with an empty text to look for | 8.0.4 | Error 1305; with the [`compatibilityVersion`](#what-compatibilityversion-changes) of 5.7, `UNSUPPORTED_QUERY`, and nothing is sent, and a text to look for that the query computes, like a column, and is empty gives the text as it is | Replace the text in your code |
| The default [uuid strategy](index.md#uuid-strategies), `'binary'` | 8.0 | `UUID_TO_BIN` and `BIN_TO_UUID` don't exist | [Create the two functions](functions.md#uuid_to_bin-and-bin_to_uuid-for-mysql-57), or `uuidStrategy = 'string'` |

## On every version

| What | What happens | What to do |
|---|---|---|
| [A `snapshot` transaction](index.md#snapshot-isolation-doesnt-protect-writes) that writes a row another transaction changed | The change of the other transaction is lost, without an error | Compute the value in the update itself, or check a version column in its `where` |
| [`onConflictDoNothing()`](../../queries/insert-on-conflict.md#do-nothing) | It ignores other errors too: a text too long is stored cut, and a number out of range is stored as the nearest one | Check the values before the insert |
| [A set whose values read the columns it writes](index.md#the-set-of-an-update-reads-the-row-before-the-update), in a table without primary key | `UNSUPPORTED_QUERY` when the assignments can't be reordered; nothing is sent | Two updates, or the new values computed in your code |
| [A column of the select that isn't in the group by](../../queries/aggregate-and-group-by.md#a-column-of-the-select-that-isnt-in-the-group-by) | Error 1055, unless the group by has the primary key of its table | `groupByNonAggregatedColumns()` |
| [In the having](../../queries/aggregate-and-group-by.md#a-column-that-isnt-in-the-group-by-in-the-having), a column that isn't grouped, or a grouped expression written again: `s` of `tIssue.status.toUpperCase()` in `groupBy(s).having(s.equals('OPEN'))` | Error 1054, *Unknown column* | The column of the select: `having(columns => columns.s.equals('OPEN'))` |
| [A lock wait timeout](../../queries/transaction.md#when-the-database-rolls-back-the-transaction) in a server with `innodb_rollback_on_timeout` | The database rolls back the transaction and the library can't tell: what follows runs outside it | Let the error end the transaction |

## With Bun SQL

These depend on the driver: with `mysql2` they don't happen.

| What | On MySQL | What happens | What to do |
|---|---|---|---|
| `.collate(...)` on a value of your code, and the insensitive operations with an `insensitiveCollation` | 5.7 | The database rejects the query: *COLLATION … is not valid for CHARACTER SET 'binary'* | Use `mysql2` |
| A `plainDateTime` or an `instant` read | Every version | [Its digits below the millisecond are lost](query-runners/bun_sql_mysql.md#fractions-of-a-second-below-the-millisecond) | Use `mysql2` |

## What `compatibilityVersion` changes

The library doesn't ask the database its version: it writes the SQL of the newest one unless [`compatibilityVersion`](index.md#compatibility-version) says which one you have. Setting it doesn't give an older version what it lacks: the tables above hold with it too.

| If your MySQL is older than | Without `compatibilityVersion` |
|---|---|
| 9 | An `in` or a `notIn` of several times (a `localTime` or a `plainTime`) gives other rows, with Bun SQL or with a subquery among them |
| 8.0.19 | The database also rejects an insert with `onConflictDoUpdateSet`, and the operations on the instant of a [zoned date and time](../../configuration/zoned-dates-and-times.md) kept as text (comparing, ordering, `toInstant()`) ignore its offset, without an error |
| 8.0.17 | It also rejects `divide`, `asDouble()` and the `average` of whole numbers |
| 8.0 | It also rejects a `where` after `selectFromNoTable()`, and every query with a `with`: with the property, the select goes in the `from` instead |

From MySQL 9 on, you don't need it.
