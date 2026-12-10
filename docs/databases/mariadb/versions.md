# MariaDB: versions and limitations

The MariaDB versions ts-sql-query is tested on, and what a query that compiles can meet when it runs on one of them: an error of the database, or a result you don't expect. Read it to choose a version, or when the database rejects a query.

**The minimum version tested is MariaDB 10.3.**

## Versions tested

ts-sql-query is tested against real databases of MariaDB 10.3, 10.4, 10.5 and 13.0. They are the versions where something changes for the library, not all the ones that exist: a version between two of them, like 10.11 or 11.8, isn't run, and lacks what the next table says came after it.

The community support of three of them has ended: MariaDB 10.3 on 25 May 2023, 10.4 on 18 June 2024 and 10.5 on 24 June 2025.

## What needs a newer version

| What | From MariaDB | On an older version | What to do there |
|---|---|---|---|
| [`returning`](../../queries/insert.md#insert-returning) in an insert | 10.5 | Error 1064 | `returningLastInsertedId()` for the id of one row, or a select in the same transaction |
| `returningLastInsertedId()` in an insert of several rows, from a select, or with `onConflictDoUpdateSet` | 10.5 | Error 1064 | Insert the rows one by one, each with its `returningLastInsertedId()` |
| [`returning`](../../queries/update.md#update-returning) in an update, also with `oldValues()` | 13.0.1 | Error 1064 | A select in the same transaction: before the update for the old values, after it for the new ones |
| [Arrays of objects from an aggregate](../../queries/aggregate-as-object-array.md), except an [inline one of a single row](../../queries/aggregate-as-object-array.md#availability-in-each-database) | 10.5 | Error 1305 or 1064 | A second select, joined in your code |
| [`exceptAll`, `intersectAll`, `minusAll`](../../queries/compound-select.md) | 10.5 | Error 1064 | `except` and `intersect`, when the rows aren't repeated |
| [A recursive select](../../queries/recursive-select.md) used in an update or a delete | 12.3 | With the [`compatibilityVersion`](#what-compatibilityversion-changes) of an older version, `UNSUPPORTED_QUERY`; nothing is sent | A select before it, and the values it gives |
| The `UUID` column type, which the default [uuid strategy](index.md#uuid-strategies) uses | 10.7 | The type doesn't exist | `uuidStrategy = 'string'`, with a text column |
| A [`snapshot`](index.md#snapshot-isolation-and-older-versions) transaction that refuses to overwrite a row another transaction changed | 11.6.2 | The change of the other transaction is lost, without an error | Compute the value in the update itself, or check a version column in its `where` |

## On every version

| What | What happens | What to do |
|---|---|---|
| [`returning`](../../queries/update.md#update-returning) in an update, on a row that already had the new values | The row isn't returned: `executeUpdateOne` fails with `NO_RESULT` | `executeUpdateNoneOrOne` or `executeUpdateMany` |
| [An old value](../../queries/update.md#update-returning-old-values) of a column the update changes, inside an expression of the `returning`, or converted in SQL by its type adapter | `UNSUPPORTED_QUERY`; nothing is sent | Return it as a column of its own, and compute the expression in your code |
| [A set whose values read the columns it writes](index.md#the-set-of-an-update-reads-the-row-before-the-update), in a table without primary key, or with a `returning` | `UNSUPPORTED_QUERY` when the assignments can't be reordered; nothing is sent | Two updates, or the new values computed in your code |
| [`onConflictDoNothing()`](../../queries/insert-on-conflict.md#do-nothing) | It ignores other errors too: a text too long is stored cut, and a number out of range is stored as the nearest one | Check the values before the insert |
| [A column of the select that isn't in the group by](../../queries/aggregate-and-group-by.md#a-column-of-the-select-that-isnt-in-the-group-by) | The value of any row of the group, without an error | `groupByNonAggregatedColumns()` |
| [In the having](../../queries/aggregate-and-group-by.md#a-column-that-isnt-in-the-group-by-in-the-having), a column that isn't grouped, or a grouped expression written again: `s` of `tIssue.status.toUpperCase()` in `groupBy(s).having(s.equals('OPEN'))` | Error 1054, *Unknown column* | The column of the select: `having(columns => columns.s.equals('OPEN'))` |
| [A lock wait timeout](../../queries/transaction.md#when-the-database-rolls-back-the-transaction) in a server with `innodb_rollback_on_timeout` | The database rolls back the transaction and the library can't tell: what follows runs outside it | Let the error end the transaction |

## With Bun SQL

These depend on the driver: with `mariadb` they don't happen.

| What | On MariaDB | What happens | What to do |
|---|---|---|---|
| `.collate(...)` on a value of your code, and the insensitive operations with an `insensitiveCollation` | 10.5 and older | The database rejects the query: *COLLATION … is not valid for CHARACTER SET 'binary'* | Use the `mariadb` driver |
| A `plainDateTime` or an `instant` read | Every version | [Its digits below the millisecond are lost](../mysql/query-runners/bun_sql_mysql.md#fractions-of-a-second-below-the-millisecond) | Use the `mariadb` driver |

## What `compatibilityVersion` changes

The library doesn't ask the database its version: it writes the SQL of the newest one unless [`compatibilityVersion`](index.md#compatibility-version) says which one you have. Setting it doesn't give an older version what it lacks: the tables above hold with it too.

| If your MariaDB is older than | Without `compatibilityVersion` |
|---|---|
| 12.3 | The database rejects an update or a delete with a [select used as a view](../../queries/cte-subqueries.md#a-select-used-as-a-view-the-with-clause) or a [`Values`](../../configuration/mapping.md#mapping-constant-values-as-view) |
| 10.5 | It also rejects an insert with `returningLastInsertedId()` |
| 10.4 | It also rejects `divide`, `asDouble()`, the `average` of whole numbers, and a `where` after `selectFromNoTable()` |

From MariaDB 12.3 on, you don't need it.
