# PostgreSQL: versions and limitations

The PostgreSQL versions ts-sql-query is tested on, and what a query that compiles can meet when it runs on one of them: an error of the database, or a result you don't expect. Read it to choose a version, or when the database rejects a query.

**The minimum version tested is PostgreSQL 17.**

## Versions tested

ts-sql-query is tested against real databases of PostgreSQL 17 and 18, and PGlite, which is PostgreSQL 18. They are the versions where something changes for the library, not all the ones that exist. A version older than 17 isn't run.

## What needs a newer version

| What | From PostgreSQL | On an older version | What to do there |
|---|---|---|---|
| [`useLikeInsteadOfIlike`](index.md#collations-case-sensitivity) with an `insensitiveCollation` that is nondeterministic | 18 | *nondeterministic collations are not supported for LIKE* | A deterministic collation, without that option |
| [`oldValues()`](../../queries/update.md#update-returning-old-values) in an update of a table without primary key | 18 | With the [`compatibilityVersion`](#what-compatibilityversion-changes) of 17, `NO_PRIMARY_KEY_FOUND` | A select before the update, in the same transaction |

## On every version

| What | What happens | What to do |
|---|---|---|
| [A statement that fails inside a transaction](index.md#a-statement-that-fails-inside-a-transaction) | The whole transaction fails, even if you catch the error | Find out before whether it would fail, or run it outside the transaction |
| An insensitive operation with a pattern, like `containsInsensitive`, with a nondeterministic `insensitiveCollation` | *nondeterministic collations are not supported for ILIKE* | `useLikeInsteadOfIlike`, from PostgreSQL 18 |
| [A column of the select that isn't in the group by](../../queries/aggregate-and-group-by.md#a-column-of-the-select-that-isnt-in-the-group-by) | *must appear in the GROUP BY clause*, unless the group by has the primary key of its table | `groupByNonAggregatedColumns()` |
| [An expression that carries a parameter](../../queries/aggregate-and-group-by.md#an-expression-that-carries-a-parameter-written-again) written again in the having: `level` of `tIssue.priority.add(10)` in `groupBy(level).having(level.lessThan(100))` | *must appear in the GROUP BY clause* | The column of the select: `having(columns => columns.level.lessThan(100))` |

The limits of the dates and times are in the last row of [What it offers and what it doesn't](index.md#what-it-offers-and-what-it-doesnt).

## With PGlite

| What | What happens | What to do |
|---|---|---|
| A nondeterministic collation that ignores case | It doesn't ignore it: `'ABC'` isn't equal to `'abc'`, without an error | The insensitive operations without an `insensitiveCollation` |

## With Bun SQL

| What | What happens | What to do |
|---|---|---|
| A `plainDateTime` or an `instant` read | [Its digits below the millisecond are lost](query-runners/bun_sql_postgres.md#fractions-of-a-second-below-the-millisecond) | Use another driver |

## What `compatibilityVersion` changes

The library doesn't ask the database its version: it writes the SQL of the newest one unless [`compatibilityVersion`](index.md#compatibility-version) says which one you have.

On PostgreSQL 17, set it to use [`oldValues()`](../../queries/update.md#update-returning-old-values), because without it the database rejects the update, and `replaceAllInsensitive` with `useLikeInsteadOfIlike` and a nondeterministic `insensitiveCollation`, which it also rejects without it.
