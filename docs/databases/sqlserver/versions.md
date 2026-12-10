# SQL Server: versions and limitations

The SQL Server versions ts-sql-query is tested on, and what a query that compiles can meet when it runs on one of them: an error of the database, or a result you don't expect. Read it to choose a version, or when the database rejects a query.

**The minimum version tested is SQL Server 2019, whose version number is 15.0.**

## The name and the number of a version

SQL Server is sold with a year, like SQL Server 2022, but its version number is another one, 16.0. Microsoft's documentation uses the year, and so does this page. **`compatibilityVersion` takes the number, not the year:**

| Name | Version number | `compatibilityVersion` |
|---|---|---|
| SQL Server 2025 | 17.0 | Not needed: it's the newest one. `17_000_000`, if you set it |
| SQL Server 2022 | 16.0 | `16_000_000` |
| SQL Server 2019 | 15.0 | `15_000_000` |

To know the one of your server, ask for its number. It gives something like `17.0.4075.5`, where the first part, 17, says it's SQL Server 2025:

```sql
select serverproperty('ProductVersion')
```

!!! warning "Two numbers that aren't the version"

    - **The year**: `compatibilityVersion = 2022` means a version older than every other one, and the library writes the SQL of the oldest, without an error.
    - **The compatibility level of the database** (150, 160, 170), which SQL Server sets apart for each database, and can be older than the server: it isn't the value of `compatibilityVersion` either. What the library writes for a version also runs in a database with an older level, at least from 150; only `customWindow` needs the level 160.

## Versions tested

ts-sql-query is tested against real databases of SQL Server 2019 (15.0), 2022 (16.0) and 2025 (17.0). A version older than 2019 isn't run.

## What needs a newer version

| What | From SQL Server | On an older version | What to do there |
|---|---|---|---|
| [`customWindow`](../../queries/sql-fragments.md#customizing-a-select), the `window` clause of a select | 2022 (16.0), in a database with the compatibility level 160 | *Incorrect syntax near …* | Write the window in each fragment, after its `over` |
| [`replaceAll('', …)`](../../configuration/connection.md#an-empty-text-written-in-the-query), with an empty text to look for | 2025 (17.0) | With a `compatibilityVersion` below `17_000_000`, `UNSUPPORTED_QUERY`, and nothing is sent; a text to look for that the query computes, like a column, and is empty gives the text as it is | Replace the text in your code |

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

The library doesn't ask the database its version: it writes the SQL of the newest one unless [`compatibilityVersion`](index.md#compatibility-version) says which one you have, with [its number](#the-name-and-the-number-of-a-version). With the property, the same query is written with what that version has, and gives the same result.

| Your SQL Server | Set `compatibilityVersion` to | Without it, the database rejects |
|---|---|---|
| 2022 (16.0) | `16_000_000` | `aggregateAsArray` and the other arrays of an aggregate, `currentDate()`, `substrToEnd` and `substringToEnd` |
| 2019 (15.0) | `15_000_000` | `minValue` and `maxValue` too |

On SQL Server 2025 (17.0) you don't need it.
