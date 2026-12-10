# Behavior changes from v1

An application that moves from v1 to v2 gets other results in some places without changing a line: v2 corrects what v1 emitted wrong, rejects what v1 lost without telling, refuses to compile queries that never worked, and changes the SQL text it writes. There is nothing to do about these unless your code relied on the old result: if it compensated for a wrong value, remove the compensation; if it needs the old value back, some have a property of the connection for it. What you do have to change is in [Migrating from v1](migrating-from-v1.md).

The sections go from what changes the rows to what only changes the text:

1. [Queries that read or write other rows](#queries-that-read-or-write-other-rows): conditions, inserts and updates that v1 emitted wrong.
2. [Transactions the database had already lost](#transactions-the-database-had-already-lost): they now reject, where v1 resolved and nothing was saved.
3. [Values, with a way back](#values-with-a-way-back): `NULL` in `minValue`, `maxValue` and Oracle's `concat`, `replaceAll`, `length` and `round`, and the object of a left join with a value about its missing row.
4. [Values, corrected](#values-corrected): functions that gave a wrong value.
5. [Queries that never worked no longer compile](#queries-that-never-worked-no-longer-compile): the database rejected them; now the compiler does.
6. [What only changes the SQL text](#what-only-changes-the-sql-text): logs, test snapshots, mocks and interceptors.

## Queries that read or write other rows

v1 emitted these wrong, or did what wasn't asked. Check any code that relied on the old result.

**Compound selects:**

- `a.union(b).intersect(c)` is `(a union b) intersect c`, and `a.except(b.union(c))` is `a except (b union c)`, on every database. v1 wrote the selects one after the other, without grouping, so PostgreSQL, MySQL, MariaDB and SQL Server did the `intersect` first, and a compound used as an operand was read as part of the chain. **The rows can be others** ([docs](../../queries/compound-select.md#combining-more-than-two-selects)).

**Conditions:**

- **A comparison of an `int` with a value that isn't an integer no longer throws.** `.equals(1.5)`, `.in([1.5])`, `.greaterThan(NaN)` and the same in a dynamic condition threw `Invalid int value to send to the db` in v1. Now the value is sent, and `.equals(1.5)` finds no row, as the same SQL does, where your code used to get an error. Writing such a value (`set`, and `const`) still throws.
- `.on(a).or(b)` in the join of a multi-table update or delete emitted `and` (seen on MySQL, MariaDB, PostgreSQL and SQL Server). It now emits `or`, so **it affects more rows**.
- `.notEndsWith(...)` on MySQL and MariaDB was emitted as `like`, selecting the rows it should exclude.
- `contains`, `startsWith`, `endsWith` and their variants escaped special characters of the search text wrongly: `\` on MySQL and MariaDB, `_` on SQL Server, and `\`, `%`, `_` and `[` on Oracle.
- `subSelectDistinctUsing(...)` emitted no `distinct`.
- MySQL, MariaDB: a column of a table in `having` is written with the name of the table. These databases took it as the column of the select with the same name, and filtered by that value. **If that column isn't in the group by, the database rejects the query** ([docs](../../queries/aggregate-and-group-by.md#a-column-that-isnt-in-the-group-by-in-the-having)).
- Oracle, MariaDB, MySQL before 8.0: an aggregate of the select written inside a select of the `having`, like `count(tIssue.id)` as the column of a `subSelectUsing(tIssue)` in an `in`, was read by the database as an aggregate of that inner select, and the query returned other groups. The select is now written over a derived table with its groups, where the aggregate is a column ([docs](../../queries/aggregate-and-group-by.md#filtering-the-groups-by-the-columns-of-the-select)).
- MySQL, MariaDB: `groupBy('alias')` of an expression with parameters is written with its position, `group by 1`. Don't add columns through `afterSelectKeyword` or `beforeColumns` in [`customizeQuery`](../../queries/sql-fragments.md#customizing-a-select) in those queries.
- A table, view, values or `with` given a customization with `createTableOrViewCustomization` and then copied with `as`, `forUseInLeftJoin` or `forUseInLeftJoinAs` lost the customization: the copy read the rows of the table without it, a filter of the customization included. The copy now keeps it.
- An empty string in the list of `in`, `notIn`, `inN` or `notInN`, without [`allowEmptyString`](../../configuration/connection.md#allowing-empty-string), was sent as a null inside the list, and a null makes `not in` true for no row: `notIn(['', 'x'])` returned no rows. It is now left out of the list, as a value the list doesn't have; a list of only empty strings is an empty list, and in `inIfValue`, `notInIfValue` and a dynamic filter it leaves out the condition. On Oracle it happens with `allowEmptyString` too.
- SQLite: in an insert into a table named `excluded` whose `doUpdateSet` reads `valuesForInsert()`, the columns of the table and the values to insert were both the row that was already there. The table now has an alias (PostgreSQL rejected the query).
- A value in the `${...}` of a fragment that is an operation or a predicate (`is null`, `in`, `like`, `between`, `not`), like `level` of `tIssue.priority.add(10)` in `` sql`${level} * 2` ``, was written without parentheses, so the operators of your SQL applied to a part of it: `priority + $1 * 2` computed `priority + 20`, `not ${a.or(b)}` negated only `a`, and `${flag} = ${minutes.isNull()}` was `(flag = minutes) is null`, which gave **other values and other rows**. It is written in parentheses wherever it is in the text, also as an argument of a function: `coalesce((priority + $1), 0)`.
- An operand of an operation of the library that is a predicate, or a value that writes another operation, was written without parentheses: `t.flag.equals(t.minutes.isNull())` was `flag = minutes is null`, `(flag = minutes) is null` on PostgreSQL, MySQL, MariaDB and SQLite, and `t.flag.equals(t.priority.between(1, 2))`, `in` or `like` the same on MySQL, MariaDB and SQLite; `t.id.multiply(t.id.add(1).asOptional())` was `id * id + $1`, and the same with `allowWhen`, `disallowWhen`, `trueWhenNoValue` and `valueWhenNoValue`. They gave **other values and other rows**; they are written in parentheses.

**Writes:**

- MySQL, MariaDB: an update whose values read the columns it writes, like `set({ name: tProject.slug, slug: tProject.name })`, reads the row before the update, as on the other databases. In v1 each assignment read what an earlier one had written, so that update left both columns equal ([MySQL](../../databases/mysql/index.md#the-set-of-an-update-reads-the-row-before-the-update), [MariaDB](../../databases/mariadb/index.md#the-set-of-an-update-reads-the-row-before-the-update)).
- `ignoreIfHasNoValueWhen(true, 'column')` did the opposite in v1: it wrote the column without a value (as `NULL`), and left out the one with a value.
- `.onConflictOn(column).doUpdateSet({})`, with nothing to set, was a plain insert that failed on the conflict. It is now `on conflict do nothing`; `insert ignore` on MySQL and MariaDB.
- `executeInsert(min, max)` counts the real rows. v1 counted any plain insert as one row, so `executeInsert(5)` failed after inserting 7, and `executeInsert(0, 2)` passed.
- `returningLastInsertedId()` after an `onConflictDoNothing()` that skips the row is `null`. It was `0` on MySQL and MariaDB, and an older id on `BetterSqlite3QueryRunner` when `compatibilityVersion` is below SQLite 3.35.
- Oracle: a multi-row insert was emitted as a malformed `insert allinto ...`. It is now a `begin ... end;` block.

**Ordering, limits and `customizeQuery`:**

- `orderBy`, `limit` and `offset` of a recursive select applied to its first part, before the recursion. They now apply to the whole result.
- The hooks of `customizeQuery` of a recursive select applied to its first part too: `beforeQuery` was written inside the `with`, before that part, and `afterQuery` after its `where`, before the `union`. They now apply to the whole recursive select: executed directly, `beforeQuery` goes before `with recursive` and `afterQuery` after the select that reads it; used as a `with` (`forUseInQueryAs`), they go around the whole recursive select inside its `with`. A `with` that only those hooks read was left out of the query, and the database rejected it; it is now written in the `with` of the query: after the recursive one when the recursive select is executed directly, and before it when it is used as a `with`.
- `orderBy('alias', mode)`, with a mode that wraps the column like `'insensitive'`, could order by another column: `lower("n")` means the column `n` of the table, if there is one, on PostgreSQL. It is now `lower(first_name)`, the expression of the select. On Oracle, it doesn't change.
- MySQL, MariaDB: `'asc nulls last insensitive'` and `'desc nulls first insensitive'` lost the case insensitivity.
- Oracle: an `orderBy` in a subquery gets `offset 0 rows`, which makes Oracle honour it.
- Oracle, SQL Server: `connection.random()` gave the same value in every row, so `orderBy(connection.random())` didn't shuffle the rows. It is now another value in each row, as on the other databases (`dbms_random.value` on Oracle, `rand(checksum(newid()))` on SQL Server).

## Transactions the database had already lost

**PostgreSQL: catching the error of a statement doesn't save the transaction.** PostgreSQL answers the commit of a failed transaction with a rollback. v1 didn't look at that answer, so `connection.transaction(...)` resolved, and nothing was saved. v2 reads it and rejects with `TRANSACTION_ERROR`, `transactionErrorType: 'transaction rolled back'`, running the after-rollback functions ([docs](../../databases/postgresql/index.md#a-statement-that-fails-inside-a-transaction)).

**MariaDB, MySQL, SQL Server, SQLite: a transaction the database rolled back by itself is over.** A deadlock, for example, can do this. v1 had no check for it and went on sending statements, which the database runs on their own, committed one by one. When the query runner can tell from the error, v2 rejects those statements with the same `TRANSACTION_ERROR`, without sending them. `Sqlite3WasmOO1QueryRunner` can't tell ([docs](../../queries/transaction.md#when-the-database-rolls-back-the-transaction)).

## Values, with a way back

These give other results on purpose. A property of the connection brings back the old SQL, and for the object of a left join, a mark in the query brings back the old result.

| Database | What changes | To go back |
|---|---|---|
| PostgreSQL | `.minValue(...)` and `.maxValue(...)` are `NULL` when an operand is `NULL`; v1 ignored the `NULL` | [`ignoreNullInMinAndMaxValue = true`](../../databases/postgresql/index.md#minvalue-maxvalue-and-null) |
| SQL Server | `.minValue(...)` and `.maxValue(...)` are `NULL` when an operand is `NULL`. v1's `iif(a > b, a, b)` gave `b` when `a` was `NULL`, and `NULL` when `b` was | [`ignoreNullInMinAndMaxValue = true`](../../databases/sqlserver/index.md#minvalue-maxvalue-and-null). This isn't quite v1: it emits `greatest(a, b)`, which ignores a `NULL` on either side. v1's `iif` only comes back with a `compatibilityVersion` below 2022 |
| Oracle | `.concat(...)` is `NULL` when an operand is `NULL`. `startsWith`, `endsWith`, `contains` and their `Insensitive` variants with a `NULL` search term match no row; v1 matched them all | [`ignoreNullInConcat = true`](../../databases/oracle/index.md#concatenation-and-null), or [`.concatIgnoringNull(...)`](../../databases/oracle/index.md#concatenation-and-null) for one concatenation |
| Oracle | `.replaceAll(...)` and `.replaceAllInsensitive(...)` are `NULL` when the text to look for or the replacement is `NULL`; v1 gave the text (a `NULL` text to look for) or deleted each match (a `NULL` replacement) | [`ignoreNullInConcat = true`](../../databases/oracle/index.md#replaceall-and-null) |
| Every database | In an object whose values come from the same left join, `isNull()`, `isNotNull()` and `valueWhenNull(…)` of a column required in its table (and what is computed from them), and `count`, `countAll`, `countDistinct` and `aggregateAsArray…` keep the object when the join finds no row, with the columns of the join optional in it; v1 left the object out, so their value for that case never arrived. `{ assignee: { id: assignee.id, name: assignee.fullName.valueWhenNull('Unassigned') } }` gives `{ assignee: { name: 'Unassigned' } }` for an issue without assignee, so code that tested `!r.assignee` to find those rows no longer finds them. An element of `aggregateAsArray` with such a value is no longer left out | Mark a column of the join with [`asRequiredInOptionalObject()`](../../queries/complex-projections.md#a-value-about-the-missing-row-keeps-the-object), or test the value itself |
| SQL Server, Oracle | `.replaceAll(...)` is case-sensitive even in a case-insensitive database | [`replaceCollation = ''`](../../configuration/collations.md#replacecollation-sql-server-and-oracle) |
| SQL Server | A uuid and its text are given in lower case; v1 gave the upper case of a `uniqueidentifier` | [`useUpperCaseUuid = true`](../../databases/sqlserver/index.md#uuid-management) |
| MariaDB, MySQL, Oracle, SQLite | With the uuid strategy `'string'`, the text of a uuid is sent and read in lower case; v1 left it as it was | [The strategy `'string as sent'`](../../configuration/data-types.md#uuid-values) |
| SQL Server | `.length()` counts trailing blanks | [`excludeTrailingBlanksInLength = true`](../../databases/sqlserver/index.md#length-and-trailing-blanks) |
| Oracle | A `localTime` is stored on 1972-01-01, the date Oracle keeps a time of the day on; v1 stored it on 1970-01-01, so a time v1 wrote doesn't match a comparison with one of v2, and orders before it | [`dateOfStoredTimes = '1970-01-01'`](../../databases/oracle/index.md#a-time-of-the-day) |
| PostgreSQL, MySQL, MariaDB | `.round()` over a floating-point value breaks ties away from zero | `usePlatformDependentRound = true` ([PostgreSQL](../../databases/postgresql/index.md#rounding-behavior), [MySQL](../../databases/mysql/index.md#rounding-behavior), [MariaDB](../../databases/mariadb/index.md#rounding-behavior)) |

<!-- doc-code-snippet-template: sqlserver -->
```ts
class DBConnection extends SqlServerConnection<'DBConnection'> {
    protected override ignoreNullInMinAndMaxValue = true
    protected override excludeTrailingBlanksInLength = true
    protected override replaceCollation = ''
}
```

**A value about the row of a left join being there keeps the object of that join**, with a mark on a column of the join to go back. In an object whose values come from the same left join, `isNull()`, `isNotNull()` and `valueWhenNull(…)` of a column required in its table (and what is computed from them), and `count`, `countAll`, `countDistinct` and `aggregateAsArray…`, no longer go away with the row: v1 left the object out when the join found no row, so their value for that case never arrived. Now the object is there with those values, and the columns of the join are optional in it. `{ assignee: { id: assignee.id, name: assignee.fullName.valueWhenNull('Unassigned') } }` gave no `assignee` for an issue without assignee, and gives `{ assignee: { name: 'Unassigned' } }`. An element of `aggregateAsArray` with such a value is no longer left out. Code that tested whether the object is there (`!r.assignee`) to find the rows without assignee now never finds them: test the value itself, or mark a column of the join with `asRequiredInOptionalObject()` to keep the object of v1 (see [A value about the missing row keeps the object](../../queries/complex-projections.md#a-value-about-the-missing-row-keeps-the-object)).

## Values, corrected

These returned a wrong value in v1, or depended on something they shouldn't. If your code compensates for one, remove the compensation; there is no way back.

**`valueWhenNull('')` on a connection without `allowEmptyString`:** the empty text is sent as null, so v1 gave no value where its type promised a text; reading it now rejects with `MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE`, as a required column with an empty text does, with a message that says why. Set `allowEmptyString`, or keep the value optional. On Oracle an empty text is null with `allowEmptyString` too.

**An empty text written in the query:** `''` or `connection.const('', 'string')` as an operand of `concat`, `concatIgnoringNull`, the `contains` / `startsWith` / `endsWith` family or as the replacement of `replaceAll` gives what JavaScript gives (`t.concat('')` is `t`, `t.contains('')` is true for every text, `t.replaceAll('b', '')` deletes each `b`); v1 sent it as `null` without `allowEmptyString`, so the result was `null` on every database but Oracle. And `replaceAll('', r)` and `replaceAllInsensitive('', r)` put `r` at every position, where v1 gave `null` without `allowEmptyString` and the text with it or on Oracle (MySQL before 8.0 and SQL Server before 2025 reject it).

**A `double` inside an aggregated array (SQLite, SQL Server) and a `double` parameter of Oracle beyond the range of NUMBER:** an aggregated array keeps every digit of a `double` (SQLite wrote 15 significant digits, SQL Server 16), and Oracle sends a `double` that a NUMBER can't hold as a `BINARY_DOUBLE` instead of failing.

**The rows an insert, update or delete changed on SQL Server (`mssql`):** with a trigger that changes rows of another table, v1 gave the count of the trigger; v2 gives the one of the statement. Under `SET NOCOUNT ON`, where SQL Server reports no count, v1 gave `undefined`; v2 rejects with `INVALID_CONFIGURATION` (`name` `'NOCOUNT'`) after the statement ran (see [mssql → Connection requirements](../../databases/sqlserver/query-runners/mssql.md#connection-requirements)).

**The rows SQL of several statements changed:** SQL of several statements without parameters, written by hand and executed as an insert, an update or a delete, gives the rows the last statement changed on every query runner whose driver executes it and gives that count (on PostgreSQL, a last statement that is a select gives the number of its rows); v1 gave `undefined`, 0 or, on mssql, the count of the first statement. On mysql2 and mariadb, a select executed as an insert, an update or a delete, alone or as the last statement (with `multipleStatements`), has rows and no count: it is rejected with `UNSUPPORTED_QUERY` after it ran; v1 gave `undefined`. The query runners of better-sqlite3, bun:sqlite, node:sqlite and Bun SQL SQLite reject SQL of several statements with `UNSUPPORTED_QUERY` before anything runs: their drivers reject it, run only the first statement or give the sum of the counts. Executed as an insert that gives the id of the inserted row, SQL of several statements gives the id of the last statement on mysql2 and mariadb with `multipleStatements`; v1 gave `undefined`.

**The rows SQL of several statements reads:** SQL of several statements without parameters, written by hand and executed as a query that reads rows (a select, or a statement with `returning`), is rejected with `UNSUPPORTED_QUERY`, never read as the rows of one of them. v1 gave `undefined` on pg, the array of the results of each statement on postgres.js and on mysql2 and mariadb with `multipleStatements`, the rows of the first statement that gives rows on sqlite-wasm and the first set of rows on mssql; better-sqlite3 rejected it with its own error. The query runners of SQLite reject it before anything runs, the others once it ran. On mssql a select among statements that give no rows still gives its rows: the driver doesn't tell that the others ran.

**A recursive select that refers to the outer query from two levels down, on MySQL:** inside the `in` of a subquery, or ordered and read as an array (`forUseAsInlineAggregatedArrayValue()` after `orderBy`), v1 gave the rows of the first row of the outer query for every row, because MySQL evaluates such a recursive `with` only once; v2 gives the rows of each row.

**An aggregated array of a required text on Oracle:** an element whose value is an empty text, null on Oracle (like `valueWhenNull('')`), was left out of the array without an error; v2 rejects with `MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE`, as a column does and as the other databases do.

**An aggregated array of required arrays on Oracle:** the inner array of a row without rows (`aggregateAsArrayOfOneColumn` of a `forUseAsInlineAggregatedArrayValue()` without `asOptionalNonEmptyArray()`, or `forUseAsInlineAggregatedArrayValue()` of a select of one column that is a required array) was left out of the outer array without an error; v2 gives `[]` in its place, as the other databases do.

**A value of yours is never taken for an object of the library:** the library recognises its value sources, tables, queries, raw fragments and `Default` by their class and reads no property of a value to learn what it is. An object with a method `__toSql` is sent as a parameter (v1 wrote its text into the SQL), a JSON with a key `__operation` no longer changes the parentheses, and a `Proxy` that throws on an unknown key no longer makes a query fail.

**A value that isn't a raw fragment where one goes:** in a customization of a query, a value that `rawFragment` didn't make (code without types, a value read from JSON) is rejected with `INVALID_VALUE_TO_SEND_TO_DATABASE` (`typeName` `'rawFragment'`); v1 failed with a `TypeError`.

**A row of `Values` that isn't an object:** a `null` in the rows given to `Values.create` (code without types, rows read from JSON) is rejected with `INVALID_VALUE_TO_SEND_TO_DATABASE` (`typeName` `'row'`) when the values are created; v1 failed with a `TypeError` when the query was written.

**A compound with something that isn't a select:** `union`, `intersect`, `except` and the like with a value that isn't a select (code without types, a value read from JSON) is rejected with `INVALID_VALUE_TO_SEND_TO_DATABASE` (`typeName` `'select'`); v1 failed with a `TypeError`.

**A row that isn't an object:** a query runner of yours that gives a row that isn't an object makes the query reject with `INVALID_VALUE_RECEIVED_FROM_DATABASE` (`typeName` `'row'`), and an element of an aggregated array of objects that isn't an object in the JSON of the database is `INVALID_JSON_RECEIVED_FROM_DATABASE`. v1 failed with an error whose cause was a `TypeError` with a `null` row or with a nested projection; with a number or a text as the row of a flat projection it read the columns as missing (`MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE` for a required one, no value for an optional one). A nested object of the projection given as `0` or `false` leaves its columns without a value; v1 read the `0` or the `false` as their value.

**A raw fragment of only an integer in an order by (MariaDB, MySQL):** a raw fragment whose SQL is only an integer given in its `${...}`, like `` connection.rawFragment`${connection.const(2, 'int')}` ``, is written `? + 0` there. v1 wrote the parameter, and `mysql2` and `mariadb` write its value in the SQL, where an integer alone is the position of a column of the select: the rows were ordered by that column. A constant itself in `groupBy` or `orderBy`, and a typed fragment of only constants, no longer compiles (see [Migrating from v1](migrating-from-v1.md#types-that-now-reject-what-compiled)).

**A select in the group by (Oracle, SQL Server):** a term of the group by with a select, like a column of the select read with `subSelectUsing` (`groupBy('organizationId')` of `organizationId: connection.subSelectUsing(tIssue).from(tProject).where(tProject.id.equals(tIssue.projectId)).selectOneColumn(tProject.organizationId).forUseAsInlineQueryValue()`), is computed once for each row in an `outer apply` after the joins of the from (`from issue outer apply (select (select …) as _value_ from dual) _apply_1_ … group by _apply_1_._value_`), and the select list, the where, the having and the order by refer to its column where they give that same value or name its column. v1 wrote the select in the group by, and Oracle (*ORA-22818*) and SQL Server rejected the query.

**A property of the result whose name starts with whitespace (MySQL, MariaDB):** a query with one, like `select({ ' name': tCustomer.firstName })`, is rejected with `UNSUPPORTED_RESULT_COLUMN_NAME` when it is built, before anything is sent. These databases remove the whitespace at the beginning of an alias (a space, a tab, a line break), so the row had the column under another name: v1 left the property out without an error, or failed with `Expected a value as result of the column…` when its value was required.

**An object or an array as the value of a data type of yours without a conversion (MySQL, MariaDB, Oracle):** in a query the library builds, on MySQL and MariaDB it is sent as its JSON text; mysql2 sent an object as `'[object Object]'`, an array was written as a list of values, and the mariadb driver turned an object with the shape of GeoJSON into a geometry. On Oracle it is sent as a value, never read as a bind descriptor of oracledb (`{ val, dir, type }`): bind a type of oracledb with `driverTypeOf`. The params of SQL you write by hand with the query runner go to the driver as in v1.

**The stack of the execution source:** `executionStack`, `QueryExecutionSource.stack` and the `Source:` part of the stack of a `TsSqlQueryExecutionError` start with `QueryExecutionSource: Query executed at` instead of `Query executed at`.

**A `Date` read from the database:** it no longer has the property `___type___` that v1 added to a `Date` read from a `localDate`, `localTime` or `localDateTime` column. On SQL Server, a `Date` given to SQL you write by hand without a type is sent as a `datetime2`, whatever column it was read from.

**Logarithms and roots:**

- `.logn(n)` on PostgreSQL, Oracle and SQLite had its arguments reversed: `log(value, n)`, now `log(n, value)`.
- `.log10()` on Oracle was the logarithm of 10 in base `x`. `.ln()` on SQLite was emitted as `log(x)`, base 10.
- `cbrt()` computes the cube root; except on PostgreSQL, it computed the cube.

**Numbers:**

- `average(...)` is computed in floating point. On SQL Server, the average of an `int` column was truncated to an integer; on MySQL and MariaDB, it was cut to 4 decimals.
- `asInt()` and `asBigint()` over a double produce an integer type in SQL, so what follows is integer arithmetic.
- MySQL, MariaDB: `.divide(...)` always divides in floating point, `1 / 3` was cut to 4 decimals, and `.asDouble()` really is a double.
- PostgreSQL: `const(7, 'int').lessThan(10)` was `false`, compared as text; the constant now has its type.
- SQL Server: `.power(...)` over an integer keeps the fraction: `intColumn.power(0.5)` was `1`. `double` values are sent as `float`, not the less precise `real`.
- SQLite: `.modulo(...)` with a `double` keeps its fraction: `1.5.modulo(1)` was `0`.
- SQLite: `connection.random()` returns a `double` in `[0, 1)`, not a 64-bit integer.

**Strings:**

- `substr`, `substring`, `substrToEnd` and `substringToEnd` follow JavaScript, with a number and with an index that the query computes: a negative index counts from the end in `substr` and is 0 in `substring`, and `substring` swaps its arguments when `start > end`.
- MySQL, MariaDB: `.length()` counts characters, not bytes: `'café'` is 4, not 5.
- MySQL: from 8.0, `stringConcat` isn't cut at 1024 bytes ([docs](../../databases/mysql/index.md#stringconcat-of-long-texts)).
- SQL Server: `.valueWhenNull(...)` doesn't cut the fallback to the type of the column.
- SQL Server: `.is('')` and `.isNot('')` (or with `connection.const('', 'string')`) compare with null on a connection without `allowEmptyString`, which sends the empty text as null, as `is not distinct from` does on the other databases: `body.is('')` is true for a null `body`. It was false.

**Dates:**

- `getTime()` on MySQL and MariaDB is right outside 1970 to 2038, where `unix_timestamp` doesn't work. Its SQL also changes on Oracle and SQLite.
- SQLite: `getTime()` in a `localdate` strategy of dates (the default), with the process outside UTC, is the `getTime()` of the `Date` read. It read the text stored as if it were in UTC, so in Madrid it was one or two hours more.
- `getMilliseconds()` truncates on MySQL, MariaDB and PostgreSQL, where rounding could reach 1000 or wrap to 0. On SQLite, it rounds the fraction before taking the remainder.
- PostgreSQL: `getSeconds()` doesn't reach 60.
- SQL Server: `getDay()` doesn't depend on `SET DATEFIRST`: 0 is always Sunday.

**Other:**

- SQL Server, Oracle: a projected `between` whose upper bound is optional is `NULL` when that bound is `NULL`. It was `false`.
- [`dynamicPickPaths`](../../dynamic/helper-types/picks.md) with a path of 3 or more levels dropped it.
- [`expandTypeFromDynamicPickPaths`](../../dynamic/helper-types/picks.md#expanding-result-types-from-dynamic-picks) gave a `readonly` array of rows the type of one row, without `length` nor `map` (with the names picked as a type parameter), or of an object that wasn't an array and whose rows didn't get the pick (with the names fixed); it gives an array, as for the same rows not `readonly`. A page whose `data` is a `readonly` array got the type of one row too; it gets the type of a page.

**The value an error message repeats:** a message of an error writes an object or an array as its JSON, where v1 wrote `[object Object]`, and cuts a value longer than 100 characters, followed by `…` and its length; the whole value stays in `errorReason` (see [Security](../../advanced/security.md)).

## Queries that never worked no longer compile

v2 refuses, when your code compiles, queries that the database rejects or that always failed. v1 compiled them and they failed when they ran, so your application never ran them successfully: if the compiler points at one of them, that query was failing. Write it as each item says.

**Aggregates, where SQL doesn't allow them:**

- An aggregate function in `where`, `and`, `or`, `groupBy` or the `on` of a join. It stays allowed in `select`, `having` and `orderBy`. A custom fragment that is an aggregate has its [own builders](../../queries/sql-fragments.md#aggregate-fragments), to get the same check.
- An aggregate of an aggregate (`connection.max(connection.count(tCustomer.id))`), except on Oracle. Aggregate over a subquery that aggregates.
- `groupBy('name')` with a column of the select that is an aggregate.
- A select with an aggregate and a column neither aggregated nor grouped, without `group by`, as the second or a later select of a `union` (or another compound operator), in `exists` or `notExists`, or in `insertInto(...).from(select)`. v1 reported it only when the select was executed or used with `forUseInQueryAs`; on SQLite and MariaDB the database ran it and gave a value of any row of the group.
- In the part that repeats of a recursive select: an aggregate, on every database; a `groupBy`, except on MariaDB and PostgreSQL; a select distinct, except on MariaDB, PostgreSQL and SQLite. `recursiveUnionOn` and `recursiveUnionAllOn` of a select with an aggregate among its columns, which they repeat in that part.
- A table of the selects of a compound in the hooks of its `customizeQuery`: it isn't in scope there.

**Update and delete:**

- MariaDB: `returning` and `returningOneColumn` in a delete with `using`, which MariaDB rejects. Read the rows with a select before the delete, in the same transaction.

**Insert and on conflict:**

- `.onConflictOnConstraint(...)` only takes a raw fragment ([docs](../../queries/insert-on-conflict.md#a-conflict-on-a-named-constraint)). The name as a string or an expression didn't work, and it has been deprecated since v1.68.0 (14 Jun 2026):

    ```ts
    const inserted = await connection.insertInto(tCustomer)
        .set({ firstName: 'John', lastName: 'Smith', companyId: 1 })
        .onConflictOnConstraint(connection.rawFragment`customer_name_key`)
        .doNothing()
        .executeInsert()
    ```

- PostgreSQL: `.onConflictDoUpdateSet(...)`, `.onConflictDoUpdateSetIfValue(...)` and `.onConflictDoUpdateDynamicSet()` without a target are gone (deprecated in v1.69.0; PostgreSQL requires a target for `do update`). Use [`.onConflictOn(column).doUpdateSet(...)`](../../queries/insert-on-conflict.md#update-the-existing-row-upsert).
- `insertInto(table).from(select)` with a column the table doesn't have.

**A `with` that refers to the outer query:**

- A select that reads a `with` that refers to the outer query (`forUseInQueryAs` of a select of `subSelectUsing`) refers to that query too, like a select of `subSelectUsing`: executing it on its own, using it as the select of `insertInto(...).from(...)`, using its value, its `in` or its `exists` in a query without the tables of the outer query, and using the `with` in the `from`, the `using` or a join of an update or a delete no longer compile. Nor does placing its value next to an aggregate without grouping by it; SQLite ran that query and gave the value of any row of the group.
- MariaDB, Oracle and SQL Server: a recursive select that refers to tables of the outer query, or a compound select whose first select is one, as `forUseAsInlineQueryValue()` or inside `exists`, `notExists`, `in`, `notIn`, another compound select or a `${…}` of `rawFragment`. Its `with` is written inside the other query, which SQL Server doesn't allow and where Oracle and MariaDB don't let it refer to the outer query.

**Limit and offset:**

- MariaDB, MySQL: an operation or a subquery in `limit` or `offset`. Their `limit` takes only a number or a parameter, so only a number or an integer given with `const` compiles there.

**Per database.** v1.69.0 deprecates them on those databases:

| Database | No longer available | Use |
|---|---|---|
| Oracle, SQL Server | `recursiveUnion`, `recursiveUnionOn` | `recursiveUnionAll`, `recursiveUnionAllOn` |
| MySQL, Oracle, SQL Server | `aggregateAsArrayDistinct`, `aggregateAsArrayOfOneColumnDistinct` | |
| SQL Server | `stringConcatDistinct` | |
| SQLite | `stringConcatDistinct(value, separator)`; `connection.default()` | `stringConcatDistinct(value)`; omit the column |
| Oracle | `.orderingSiblingsOnly()` after the `.orderBy(...)` of a compound query | |

## What only changes the SQL text

These affect logs, test snapshots, mocks and interceptors that read the SQL. They mean the same; where a change of SQL also changes the result, it is in the sections above. The parameters can change too, in number and in order.

| Database | v1 | v2 |
|---|---|---|
| SQLite | `where id = ?` | `where id = ?1`, also with `MockQueryRunner` and `NoopQueryRunner` |
| SQLite | `insert into ...` | `insert into ... returning id`, to read the last inserted id |
| SQLite | `order by ln is null, ln asc` | `order by ln asc nulls last` |
| SQLite | `where id in ()` | `where 0` |
| MariaDB | `insert into ...` | `insert into ... returning id`, to read the last inserted id |
| MariaDB | `on duplicate key update x = values(x)` | `on duplicate key update x = value(x)` |
| MySQL | `values (?) on duplicate key update x = values(x)` | `values (?) as _new_ on duplicate key update customer.x = _new_.x` |
| MySQL, MariaDB | `order by ln is null, ln asc` | `order by last_name is null, ln asc`, with the column |
| MySQL, MariaDB | `json_arrayagg(...)` | `cast(json_arrayagg(...) as char)` |
| Oracle | `json_arrayagg(x)` of a required text or a required aggregated array | `json_arrayagg(x null on null)`, also in `json_array` |
| PostgreSQL | `json_agg(...)` | `(json_agg(...))::text` |
| PostgreSQL | `update customer as _new_ ... from (select _old_.* ...)` for `oldValues()` | `update customer ... returning old.x` |
| SQL Server, Oracle | `where (invoiced = 1)`, `(a = 1) and (b = 1)` for a boolean column | `where invoiced = 1`, `a = 1 and b = 1`: in parentheses only where it is an operand, like `not (invoiced = 1)` |
| SQL Server | `getdate()` for `currentDate()` | `current_date`, or `cast(getdate() as date)` below 2025 |
| SQL Server | `isnull(x, @0)` | `coalesce(x, @0)` |
| SQL Server | `substring(x, @0, len(x) - @1)` for `substrToEnd` and `substringToEnd` | `substring(x, @0)` |
| SQL Server | `string_agg(...)` for the aggregated arrays | `json_arrayagg(...)` |
| SQL Server | `iif([ln] is null, 1, 0)` in `order by` | `iif(customer.last_name is null, 1, 0)`, with the column |
| All but SQLite | The parameter of a `localTime`, the string `'05:06:07'` | A `Date` on 1970-01-01 whose UTC getters are the time; on Oracle on `dateOfStoredTimes`, the date it stores times on (1972-01-01 by default) |
| All but MySQL and MariaDB | `group by first_name + @1`, with the parameter twice | `group by first_name + @0`, with the parameter once |
| All | `with w as (...)` not used in the query | Left out |
| All | A column in `beforeOrderByItems` and `afterOrderByItems`, bare | With the name of the table |
| All | `avg(x)` | `avg(cast(x as float))`, with the floating-point type of each database |
| All | An operation on a `valueWhenNull(<value>)` checked it for `NULL`: `case when ... then 1 else 0 end = 1` around `is` and `isNot` (SQL Server), `coalesce(..., '')` in `concatIgnoringNull` (PostgreSQL, SQLite), a `NULL` branch in `startsWith`, `endsWith` and `contains` (Oracle, SQL Server), in `concat` and `replaceAll` (Oracle) and `isnull(..., 'null')` in an aggregated array (SQL Server before 2025) | Without the check: the result of `valueWhenNull` with a value is never `NULL`. `valueWhenNull('')` whose empty text is `NULL` (without `allowEmptyString`, or Oracle) keeps it |
| All | The names the library adds: `a_1_`, `recursive_select_1`, `result_for_count` | With an underscore at both ends and a word that says what they are for: `_array_1_`, `_recursive_1_`, `_count_` |

`ConsoleLogQueryRunner` with `logTimestamps` writes one space between the time and the type of the query in the line of a query that begins (`[1234] selectOneRow`), where v1 wrote two.
