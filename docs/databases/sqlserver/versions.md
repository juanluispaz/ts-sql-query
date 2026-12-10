# SQL Server: versions and limitations

The SQL Server versions ts-sql-query is tested on, and what a query that compiles can meet when it runs on one of them: an error of the database, or a result you don't expect. Read it to choose a version, or when the database rejects a query.

**The minimum version tested is SQL Server 2019.**

## Versions tested

ts-sql-query is tested against real databases of SQL Server 2019, 2022 and 2025. A version older than 2019 isn't run.

## What needs a newer version

| What | From SQL Server | On an older version | What to do there |
|---|---|---|---|
| [`customWindow`](../../queries/sql-fragments.md#customizing-a-select), the `window` clause of a select | 2022 | *Incorrect syntax near 'window'* | Write the window in each fragment, after its `over` |
| [`replaceAll('', …)`](../../configuration/connection.md#an-empty-text-written-in-the-query), with an empty text to look for | 2025 | With the `compatibilityVersion` of an older version, `UNSUPPORTED_QUERY`, and nothing is sent; a text to look for that the query computes, like a column, and is empty gives the text as it is | Replace the text in your code |

With [`compatibilityVersion`](#what-compatibilityversion-changes) set to your version, the rest of what the library writes runs on the three.

## On every version

| What | What happens | What to do |
|---|---|---|
| A [`returning`](../../queries/update.md#update-returning) with a subquery, like an inline query value, an inline array or an `exists` | Error 10705, *Subqueries are not allowed in the OUTPUT clause* | Return the columns, and make the subquery in a select after it |
| An aggregate function over a subquery, like an inline query value in the objects of an [`aggregateAsArray`](../../queries/aggregate-as-object-array.md) | Error 130, *Cannot perform an aggregate function on an expression containing an aggregate or a subquery* | [An inline query as an array](../../queries/aggregate-as-object-array.md#an-inline-query-as-an-array-of-objects), or a join |
| [A `snapshot` transaction](../../queries/transaction.md#what-each-database-offers) | Error 3952, unless the database has the option `ALLOW_SNAPSHOT_ISOLATION` | `ALTER DATABASE … SET ALLOW_SNAPSHOT_ISOLATION ON` |
| [A column of the select that isn't in the group by](../../queries/aggregate-and-group-by.md#a-column-of-the-select-that-isnt-in-the-group-by) | *is invalid in the select list because it is not contained in either an aggregate function or the GROUP BY clause* | `groupByNonAggregatedColumns()` |
| [In the having](../../queries/aggregate-and-group-by.md#a-column-that-isnt-in-the-group-by-in-the-having), a column that isn't grouped, or [an expression that carries a parameter](../../queries/aggregate-and-group-by.md#an-expression-that-carries-a-parameter-written-again) written again: `level` of `tIssue.priority.add(10)` in `groupBy(level).having(level.lessThan(100))` | Error 8121 | The column of the select: `having(columns => columns.level.lessThan(100))` |
| A date or an instant before the year 1 | Rejected before it is sent | None: [the types of SQL Server begin there](../../about/limitations.md#can-a-date-before-the-year-1-be-kept) |

## What `compatibilityVersion` changes

The library doesn't ask the database its version: it writes the SQL of the newest one unless [`compatibilityVersion`](index.md#compatibility-version) says which one you have. With the property, the same query is written with what that version has, and gives the same result.

| If your SQL Server is older than | Without `compatibilityVersion`, the database rejects |
|---|---|
| 2025 | `aggregateAsArray` and the other arrays of an aggregate, `currentDate()`, `substrToEnd` and `substringToEnd` |
| 2022 | `minValue` and `maxValue` too |
