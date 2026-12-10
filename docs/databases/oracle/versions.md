# Oracle: versions and limitations

The Oracle versions ts-sql-query is tested on, and what a query that compiles can meet when it runs on one of them: an error of the database, or a result you don't expect. Read it to choose a version, or when the database rejects a query.

**The minimum version tested is Oracle 21c, whose version number is 21.3.**

## The name and the number of a version

Oracle changed the name of its version 23 without changing its number: what began as Oracle 23ai (23.4) is called Oracle 26ai since 23.26. **`compatibilityVersion` takes the number, not the one in the name:**

| Name | Version number | `compatibilityVersion` |
|---|---|---|
| Oracle 26ai | 23.26 | Not needed. `23_026_000`, if you set it |
| Oracle 23ai | From 23.4 | Not needed. `23_004_000` for 23.4 or `23_009_000` for 23.9, if you set it |
| Oracle 21c | 21.3 | `21_003_000` |
| Oracle 19c | 19 | `19_000_000` |

To know the one of your database, ask for its number. Oracle 26ai gives something like `23.26.2.0.0`:

```sql
select version_full from product_component_version
```

This page says 23ai for everything from 23.4 on, so Oracle 26ai is included.

## Versions tested

ts-sql-query is tested against real databases of Oracle 21c (XE, 21.3) and Oracle 26ai (Free, 23.26). They are the versions where something changes for the library, not all the ones that exist. Oracle 19c isn't run.

## What needs a newer version

| What | From Oracle | On an older version | What to do there |
|---|---|---|---|
| The default [uuid strategy](index.md#uuid-strategies), `'built-in'` | 23.9 | `UUID_TO_RAW` and `RAW_TO_UUID` don't exist | `uuidStrategy = 'custom-functions'`, with the functions of the library, or `'string'` |
| [`booleanStorage = 'boolean'`](index.md#how-a-boolean-is-stored) | 23.4 | The type `BOOLEAN` doesn't exist | `'number'`, the default |
| `returning` in an [update](../../queries/update.md#availability-in-each-database) with `from`, or of a column of another table in a [delete](../../queries/delete.md#availability-in-each-database) with `using` | 23ai (23.4) | The database rejects the query | A select in the same transaction |

## On every version

| What | What happens | What to do |
|---|---|---|
| A uuid that isn't version 4, with the [uuid strategy](index.md#uuid-strategies) `'built-in'` | `ORA-62432` | `uuidStrategy = 'custom-functions'` |
| [A select used as a view](../../queries/cte-subqueries.md#a-select-used-as-a-view-the-with-clause), or a [`Values`](../../configuration/mapping.md#mapping-constant-values-as-view), in an update or a delete | `ORA-00928`, except in an update with `from` before Oracle 23ai, with its [`compatibilityVersion`](index.md#compatibility-version) | Write the select as a subquery, or send an update for each row |
| An empty text, also with [`allowEmptyString`](../../configuration/connection.md#allowing-empty-string) | Oracle stores a null; in a column that doesn't accept it, `ORA-01400` | Take the empty text as no value |
| [`stringConcat`](../../queries/aggregate-and-group-by.md#concatenating-text) of a very long text | `ORA-01489` | `aggregateAsArrayOfOneColumn`, and join the texts in your code |
| [A recursive query](../../queries/recursive-select.md#cycles) over data with a cycle, also with a limit on the depth | `ORA-32044` | `startWith` with `connectByNoCycle` |
| [A column of the select that isn't in the group by](../../queries/aggregate-and-group-by.md#a-column-of-the-select-that-isnt-in-the-group-by) | `ORA-00979` | `groupByNonAggregatedColumns()` |
| [In the having](../../queries/aggregate-and-group-by.md#a-column-that-isnt-in-the-group-by-in-the-having), a column that isn't grouped, or [an expression that carries a parameter](../../queries/aggregate-and-group-by.md#an-expression-that-carries-a-parameter-written-again) written again: `level` of `tIssue.priority.add(10)` in `groupBy(level).having(level.lessThan(100))` | `ORA-00979` | The column of the select: `having(columns => columns.level.lessThan(100))` |

The limits of the dates and times are in the last row of [What it offers and what it doesn't](index.md#what-it-offers-and-what-it-doesnt) and in [Dates before 1582](index.md#dates-before-1582).

## What `compatibilityVersion` changes

The library doesn't ask the database its version: it writes the SQL of the newest one unless [`compatibilityVersion`](index.md#compatibility-version) says which one you have, with [its number](#the-name-and-the-number-of-a-version). Setting it doesn't give an older version what it lacks: the tables above hold with it too.

On Oracle older than 23ai (23.4), like 21c with `21_003_000`, without it:

- The database rejects an [update](../../queries/update.md#update-using-other-tables-or-views) with `from` and a [delete](../../queries/delete.md) with `using`.
- It rejects a query that reads a [`Values`](../../configuration/mapping.md#mapping-constant-values-as-view).
- With [`libraryFunctions = 'installed'`](functions.md), the arithmetic of the dates and times of Temporal can fail with `ORA-07445`, which closes the connection.
