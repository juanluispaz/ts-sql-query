# Behavior changes from v1

An application that moves from v1 to v2 gets other results in some places without changing a line. This page lists them, so that you recognize a result that moved. There is nothing to do unless your code relied on the old result: if it compensated for a wrong value, remove the compensation. What you do have to change is in [Migrating from v1](migrating-from-v1.md).

The sections go from what changes the rows to what only changes the text:

1. [Queries that read or write other rows](#queries-that-read-or-write-other-rows): v1 emitted them wrong.
2. [Transactions the database had already lost](#transactions-the-database-had-already-lost): they now reject.
3. [Values, with a way back](#values-with-a-way-back): changed on purpose, with a property of the connection to undo it.
4. [Values, corrected](#values-corrected): functions that gave a wrong value.
5. [Queries that never worked no longer compile](#queries-that-never-worked-no-longer-compile).
6. [What only changes the SQL text](#what-only-changes-the-sql-text): logs, test snapshots, mocks and interceptors.

## Queries that read or write other rows

**Conditions:**

- **Compound selects are read from left to right**: `a.union(b).intersect(c)` is `(a union b) intersect c`. PostgreSQL, MySQL, MariaDB and SQL Server did the `intersect` first. And a compound used as an operand, `a.except(b.union(c))`, keeps its parentheses ([docs](../../queries/compound-select.md#combining-more-than-two-selects)).
- **An operation inside a fragment or another operation is written in parentheses**: `` sql`${priority.add(10)} * 2` `` computed `priority + 20`, and `flag.equals(minutes.isNull())` was read as `(flag = minutes) is null`.
- **A filter in a customization of a table** (`createTableOrViewCustomization`) was lost when the table was then copied with `as`, `forUseInLeftJoin` or `forUseInLeftJoinAs`.
- `.notEndsWith(...)` on MySQL and MariaDB selected the rows it should exclude.
- `contains`, `startsWith`, `endsWith` and their variants escaped the search text wrongly: `\` on MySQL and MariaDB, `_` on SQL Server, and `\`, `%`, `_` and `[` on Oracle.
- `notIn(['', 'x'])`, without [`allowEmptyString`](../../configuration/connection.md#an-empty-string-in-a-list), gave no rows: the empty text was sent as a null. It is now left out of the list.
- `.equals(1.5)` of an `int`, and the other comparisons with a value that isn't an integer, threw an error. Now the value is sent, and it finds no row. Writing such a value still throws.
- `subSelectDistinctUsing(...)` emitted no `distinct`.
- MySQL, MariaDB: a column of a table in `having` was read as the column of the select with the same name. **If it isn't in the group by, the database now rejects the query** ([docs](../../queries/aggregate-and-group-by.md#a-column-that-isnt-in-the-group-by-in-the-having)).
- Oracle, MariaDB, MySQL before 8.0: an aggregate of the query, used inside a subquery of the `having`, was read as an aggregate of that subquery, and gave other groups ([docs](../../queries/aggregate-and-group-by.md#filtering-the-groups-by-the-columns-of-the-select)).

**Writes:**

- `.on(a).or(b)` in the join of an update or a delete was emitted as `and`. It is now `or`, so **it affects more rows**.
- MySQL, MariaDB: `set({ name: tProject.slug, slug: tProject.name })` swaps the two columns, as on the other databases. In v1 each assignment read what an earlier one had written, and both ended equal ([MySQL](../../databases/mysql/index.md#the-set-of-an-update-reads-the-row-before-the-update), [MariaDB](../../databases/mariadb/index.md#the-set-of-an-update-reads-the-row-before-the-update)).
- `ignoreIfHasNoValueWhen(true, 'column')` did the opposite: it wrote the column without a value, and left out the one with a value.
- `executeInsert(min, max)` counts the real rows. v1 counted any plain insert as one, so `executeInsert(5)` failed after inserting 7.
- `.onConflictOn(column).doUpdateSet({})`, with nothing to set, failed on the conflict. It now does nothing.
- `returningLastInsertedId()` after an `onConflictDoNothing()` that skips the row is `null`. On MySQL and MariaDB it was `0`.
- Oracle: an insert of several rows was malformed SQL, and now works.

**Order and limits:**

- `orderBy`, `limit` and `offset` of a recursive select, and its `customizeQuery`, applied to its first part, before the recursion. They now apply to the whole result.
- `orderBy('name', 'insensitive')` could order by the column `name` of the table instead of the one of the select, on PostgreSQL.
- MySQL, MariaDB: `'asc nulls last insensitive'` and `'desc nulls first insensitive'` lost the case insensitivity.
- Oracle: an `orderBy` in a subquery is now honoured.
- Oracle, SQL Server: `orderBy(connection.random())` didn't shuffle the rows, because `random()` was the same in all of them.

## Transactions the database had already lost

**PostgreSQL: catching the error of a statement doesn't save the transaction.** PostgreSQL answers the commit of a failed transaction with a rollback. v1 didn't look at that answer, so `connection.transaction(...)` resolved and nothing was saved. v2 rejects with `TRANSACTION_ERROR` ([docs](../../databases/postgresql/index.md#a-statement-that-fails-inside-a-transaction)).

**MariaDB, MySQL, SQL Server, SQLite: a transaction the database rolled back by itself is over**, as after a deadlock. v1 went on sending statements, which the database committed one by one. v2 rejects them with `TRANSACTION_ERROR`, when the query runner can tell ([docs](../../queries/transaction.md#when-the-database-rolls-back-the-transaction)).

**A `commit()` rolls back when an `executeBeforeNextCommit` function fails.** v1 left the transaction open.

## Values, with a way back

These give other results on purpose. A property of the connection brings back the old one. The date of Oracle's times and the object of a left join that finds no row also have a way back, in [Migrating from v1](migrating-from-v1.md#what-to-change-although-it-compiles).

| Database | What changes | To go back |
|---|---|---|
| PostgreSQL | `.minValue(...)` and `.maxValue(...)` are `NULL` when an operand is `NULL`; v1 ignored the `NULL` | [`ignoreNullInMinAndMaxValue = true`](../../databases/postgresql/index.md#minvalue-maxvalue-and-null) |
| SQL Server | The same; v1 gave one or the other operand | [`ignoreNullInMinAndMaxValue = true`](../../databases/sqlserver/index.md#minvalue-maxvalue-and-null), which ignores the `NULL`: not quite v1 |
| Oracle | `.concat(...)` with a `NULL` operand is `NULL`. `startsWith`, `endsWith` and `contains` with a `NULL` text match no row; v1 matched them all | [`ignoreNullInConcat = true`](../../databases/oracle/index.md#concatenation-and-null), or `.concatIgnoringNull(...)` for one concatenation |
| Oracle | `.replaceAll(...)` with a `NULL` operand is `NULL` | [`ignoreNullInConcat = true`](../../databases/oracle/index.md#replaceall-and-null) |
| SQL Server, Oracle | `.replaceAll(...)` is case-sensitive even in a case-insensitive database | [`replaceCollation = ''`](../../configuration/collations.md#replacecollation-sql-server-and-oracle) |
| SQL Server | A uuid is given in lower case; v1 gave it in upper case | [`useUpperCaseUuid = true`](../../databases/sqlserver/index.md#uuid-management) |
| MariaDB, MySQL, Oracle, SQLite | With the uuid strategy `'string'`, a uuid is sent and read in lower case; v1 left it as it was | [The strategy `'string as sent'`](../../configuration/data-types.md#uuid-values) |
| SQL Server | `.length()` counts trailing blanks | [`excludeTrailingBlanksInLength = true`](../../databases/sqlserver/index.md#length-and-trailing-blanks) |
| PostgreSQL, MySQL, MariaDB | `.round()` of a `double` breaks ties away from zero | `usePlatformDependentRound = true` ([PostgreSQL](../../databases/postgresql/index.md#rounding-behavior), [MySQL](../../databases/mysql/index.md#rounding-behavior), [MariaDB](../../databases/mariadb/index.md#rounding-behavior)) |

<!-- doc-code-snippet-template: sqlserver -->
```ts
class DBConnection extends SqlServerConnection<'DBConnection'> {
    protected override ignoreNullInMinAndMaxValue = true
    protected override excludeTrailingBlanksInLength = true
    protected override replaceCollation = ''
}
```

## Values, corrected

These gave a wrong value in v1. There is no way back.

**Numbers:**

- `average(...)` is computed in floating point. On SQL Server, the one of an `int` column was cut to an integer; on MySQL and MariaDB, to 4 decimals.
- MySQL, MariaDB: `.divide(...)` cut `1 / 3` to 4 decimals.
- SQL Server: `intColumn.power(0.5)` was `1`, and a `double` was sent as the less precise `real`.
- SQLite: `.modulo(...)` with a `double` lost its fraction.
- `asInt()` and `asBigint()` of a `double` give an integer in the SQL too, so what follows is integer arithmetic.
- PostgreSQL: `connection.const(7, 'int').lessThan(10)` was `false`, compared as text.
- `.logn(n)` on PostgreSQL, Oracle and SQLite, and `.log10()` on Oracle, had their arguments reversed. `.ln()` on SQLite was in base 10. `.cbrt()` computed the cube, except on PostgreSQL.
- SQLite: `connection.random()` is a `double` in `[0, 1)`, not a 64-bit integer.

**Texts:**

- `substr`, `substring`, `substrToEnd` and `substringToEnd` follow JavaScript: a negative index counts from the end in `substr` and is 0 in `substring`, which swaps its arguments when `start > end`.
- MySQL, MariaDB: `.length()` counts characters, not bytes: `'café'` is 4, not 5.
- MySQL 8.0 and newer: `stringConcat` isn't cut at 1024 bytes.
- SQL Server: `.valueWhenNull(...)` doesn't cut the fallback to the length of the column, and `.is('')` is true for a `NULL` without `allowEmptyString`.
- An empty text written in the query, like `t.concat('')`, gives what JavaScript gives; without `allowEmptyString` it gave `NULL` ([docs](../../configuration/connection.md#an-empty-text-written-in-the-query)).

**Dates:**

- MySQL, MariaDB: `getTime()` is right outside 1970 to 2038.
- SQLite: `getTime()` of a `localdate` strategy, with the process outside UTC, was off by the offset of the zone.
- `getMilliseconds()` on MySQL, MariaDB and PostgreSQL could be 1000 or wrap to 0, and `getSeconds()` on PostgreSQL could be 60.
- SQL Server: `getDay()` doesn't depend on `SET DATEFIRST`: 0 is always Sunday.

**Other:**

- SQL Server, Oracle: a `between` selected as a value is `NULL`, not `false`, when its upper bound is `NULL`.
- The [type adapter](../../advanced/data-types/type-adapters.md) of a column no longer converts a value of another data type computed from it, like its `length()`. It still converts the ones of its own, like a `sum`.
- [`dynamicPickPaths`](../../dynamic/helper-types/picks.md) dropped a path of 3 or more levels.
- SQL Server: an update or a delete gives the rows it changed, not the ones its trigger changed.
- Oracle: [an aggregated array](../../queries/aggregate-as-object-array.md) lost an element that was an empty array or a required empty text. The empty array is now there, and the empty text rejects the query, as in a column.
- SQLite, SQL Server: a `double` in an aggregated array lost its last digits.
- MySQL: a recursive select that reads the outer query from [two levels down](../../queries/recursive-select.md#a-recursive-select-that-refers-to-the-outer-query) gave the rows of the first row for all of them.
- MySQL, MariaDB: an object or an array given as the value of [a type without a conversion](../../advanced/data-types/type-adapters.md#a-type-of-yours-whose-family-converts-nothing) is sent as its JSON text.
- SQL of several statements, written by hand and run through the query runner, gives the rows the last one changed, and is rejected where it must give rows ([docs](../../advanced/running-queries/query-execution-metadata.md#sql-written-by-hand)).

## Queries that never worked no longer compile

The database rejected these queries, or they always failed, and now the compiler says so: if it points at one of them, that query was failing.

| Where | What no longer compiles | What to write |
|---|---|---|
| Every database | An aggregate in `where`, `groupBy` or the `on` of a join | A `having`, or a [subquery](../../queries/cte-subqueries.md) |
| All but Oracle | An aggregate of an aggregate | Aggregate over a subquery that aggregates |
| Every database | An aggregate next to a column that isn't grouped, in a select of a compound, in `exists` or in `insertInto(...).from(select)` | [Group by the column](../../queries/aggregate-and-group-by.md#grouping-by-every-non-aggregated-column) |
| By database | An aggregate, a `groupBy` or a `distinct` in the part of a [recursive select](../../queries/recursive-select.md) that repeats | Aggregate over the recursive select |
| Every database | A [`with` that refers to the outer query](../../queries/cte-subqueries.md#a-view-that-refers-to-the-outer-query), used outside that query | |
| MariaDB, Oracle, SQL Server | A [recursive select that refers to the outer query](../../queries/recursive-select.md#a-recursive-select-that-refers-to-the-outer-query), as a value or inside `exists` or `in` | |
| Every database | `insertInto(table).from(select)` with a column the table doesn't have | |
| PostgreSQL | `.onConflictOnConstraint(...)` with a text or an expression | [A raw fragment](../../queries/insert-on-conflict.md#a-conflict-on-a-named-constraint): `` connection.rawFragment`customer_name_key` `` |
| PostgreSQL | `.onConflictDoUpdateSet(...)` and its variants, without a target | [`.onConflictOn(column).doUpdateSet(...)`](../../queries/insert-on-conflict.md#update-the-existing-row-upsert) |
| MariaDB | `returning` in a delete with `using` | Read the rows before the delete, in the same transaction |
| MariaDB, MySQL | An operation or a subquery in `limit` or `offset` | A number, or an integer given with `const` |
| Oracle, SQL Server | `recursiveUnion`, `recursiveUnionOn` | `recursiveUnionAll`, `recursiveUnionAllOn` |
| MySQL, Oracle, SQL Server | `aggregateAsArrayDistinct`, `aggregateAsArrayOfOneColumnDistinct` | |
| SQL Server | `stringConcatDistinct` | |
| SQLite | `stringConcatDistinct(value, separator)`; `connection.default()` | `stringConcatDistinct(value)`; omit the column |
| Oracle | `.orderingSiblingsOnly()` after the `.orderBy(...)` of a compound query | |

## What only changes the SQL text

These affect logs, test snapshots, mocks and interceptors that read the SQL. They mean the same. The parameters can change too, in number and in order.

| Database | v1 | v2 |
|---|---|---|
| All | The names the library adds: `a_1_`, `recursive_select_1`, `result_for_count` | `_array_1_`, `_recursive_1_`, `_count_`: with an underscore at both ends |
| All | `avg(x)` | `avg(cast(x as float))`, with the floating-point type of each database |
| All | `with w as (...)` not used in the query | Left out |
| All but SQLite | The parameter of a `localTime`, the text `'05:06:07'` | A `Date` on 1970-01-01, whose UTC getters are the time; on Oracle, on 1972-01-01 |
| All but MySQL and MariaDB | `group by first_name + @1`, with the parameter twice | `group by first_name + @0`, with the parameter once |
| PostgreSQL | `json_agg(...)` | `(json_agg(...))::text` |
| PostgreSQL | `update customer as _new_ ... from (select _old_.* ...)` for `oldValues()` | `update customer ... returning old.x` |
| MySQL, MariaDB | `json_arrayagg(...)` | `cast(json_arrayagg(...) as char)` |
| MySQL, MariaDB | `order by ln is null, ln asc` | `order by last_name is null, ln asc`, with the column; also on SQL Server |
| MySQL | `values (?) on duplicate key update x = values(x)` | `values (?) as _new_ on duplicate key update customer.x = _new_.x` |
| MariaDB | `on duplicate key update x = values(x)` | `on duplicate key update x = value(x)` |
| MariaDB, SQLite | `insert into ...` | `insert into ... returning id`, to read the last inserted id |
| SQLite | `where id = ?` | `where id = ?1` |
| SQLite | `order by ln is null, ln asc` | `order by ln asc nulls last` |
| SQLite | `where id in ()` | `where 0` |
| SQL Server, Oracle | `where (invoiced = 1)`, for a boolean column | `where invoiced = 1` |
| SQL Server | `getdate()` for `currentDate()` | `current_date`, or `cast(getdate() as date)` below 2025 |
| SQL Server | `isnull(x, @0)` | `coalesce(x, @0)` |
| SQL Server | `substring(x, @0, len(x) - @1)` for `substrToEnd` and `substringToEnd` | `substring(x, @0)` |
| SQL Server | `string_agg(...)` for the aggregated arrays | `json_arrayagg(...)` |
