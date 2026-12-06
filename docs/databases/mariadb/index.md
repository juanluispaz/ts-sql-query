<!-- doc-code-template: mariadb -->
# MariaDB

This page has what is particular to MariaDB: what it offers and what it doesn't, how to declare its version, sequences, the limit of `stringConcat`, what `snapshot` protects, the UUID strategies, and rounding. The functions to create in the database are in [MariaDB functions](functions.md). To define the connection and map your tables, the pages to read are [Connection](../../configuration/connection.md) and [Mapping](../../configuration/mapping.md).

## Defining the connection

```ts
import { MariaDBConnection } from "ts-sql-query/mariadb";

class DBConnection extends MariaDBConnection<'DBConnection'> { }
```

Create a connection object for each request, and don't share it between concurrent requests: see [Instantiating the connection](../../configuration/connection.md#instantiating-the-connection-with-the-database-connection).

## What it offers and what it doesn't

What isn't offered doesn't compile on this connection. On a version older than the one shown, the database rejects the query. Each link goes to the page that explains the feature, with all the databases side by side.

| What | On this database |
|---|---|
| [`returning` in an insert](../../queries/insert.md#availability-per-database) | From MariaDB 10.5 |
| [`returning` in an update](../../queries/update.md#availability-in-each-database) | From MariaDB 13.0.1 |
| [`returning` in a delete](../../queries/delete.md#availability-in-each-database) | From MariaDB 10.0.5 |
| [`oldValues()` in an update](../../queries/update.md#availability-in-each-database) | From MariaDB 13.0.1 |
| [Insert on conflict](../../queries/insert-on-conflict.md#what-each-database-offers) | `onConflictDoNothing` and `onConflictDoUpdateSet`. `onConflictOn` and `onConflictOnConstraint` aren't offered |
| Other tables in an [update](../../queries/update.md#availability-in-each-database) or a [delete](../../queries/delete.md#availability-in-each-database) | `from`, `using`, and a join right after `update` or `deleteFrom` |
| [Compound queries](../../queries/compound-select.md#availability-in-each-database) | `union`, `unionAll`; `intersect`, `except`, `minus` from MariaDB 10.3; their `All` versions from MariaDB 10.5 |
| [Recursive queries](../../queries/recursive-select.md#availability-in-each-database) | `recursiveUnionAll`, `recursiveUnion`. `startWith` and `connectBy` aren't offered |
| [Arrays of objects from an aggregate](../../queries/aggregate-as-object-array.md#availability-in-each-database) | From MariaDB 10.5, also the `Distinct` versions |
| [`stringConcatDistinct`, `anyValue`](../../queries/aggregate-and-group-by.md#how-each-function-is-written-in-each-database) | `stringConcatDistinct` yes; `anyValue` isn't offered |
| [Sequences](../../configuration/mapping.md#using-a-sequence) | From MariaDB 10.3 |
| [Stored procedures](../../configuration/mapping.md#calling-a-stored-procedure) and [functions](../../configuration/mapping.md#calling-a-function-of-the-database) | Yes |
| [Isolation levels](../../queries/transaction.md#what-each-database-offers) | `read uncommitted`, `read committed`, `snapshot` ([with a limitation](#snapshot-isolation-and-older-versions)), `serializable` |
| [Zoned dates and times](../../configuration/zoned-dates-and-times.md#zoned-dates-and-times) | Kept as their text, with their parts and compared by their instant. What computes with the rules of the zones isn't offered: [Computing with the zones on the other databases](../../configuration/zoned-dates-and-times.md#computing-with-the-zones-on-the-other-databases) |
| Known limits of the dates and times | With [Bun SQL](../mysql/query-runners/bun_sql_mysql.md#fractions-of-a-second-below-the-millisecond), a `datetime` is read to the millisecond |

## Compatibility version

The `compatibilityVersion` property says which MariaDB version the SQL must work on, encoded as the integer `major * 1_000_000 + minor * 1_000 + patch` — e.g. `10_005_000` for MariaDB 10.5.0, `10_003_003` for MariaDB 10.3.3. The numeric separator `_` is for readability only (`10_005_000 === 10005000`). The default is `Number.POSITIVE_INFINITY` (latest), so every supported feature is emitted.

You can set this to your real database version (whatever it is) regardless of whether ts-sql-query currently uses it — extra granularity is harmless and future-proof.

Recognised breakpoints (with the default `Number.POSITIVE_INFINITY` every breakpoint below is enabled — the list reads as the bar you need to clear to keep each feature):

- `>= 13_000_001`: target MariaDB 13.0.1+. Column references on a table-or-view returned by `.oldValues()` are emitted as `OLD_VALUE(col)` so that `UPDATE ... RETURNING` can return both pre- and post-update values in a single statement (added in MariaDB 13.0.1 via [MDEV-5092](https://jira.mariadb.org/browse/MDEV-5092)). Bare column references on the updated table continue to mean the post-update value inside `RETURNING`. Note: MariaDB only supports `RETURNING` on single-table `UPDATE` statements; old values of joined tables can't be returned. MariaDB also only returns the pre-update value when the old value is returned as a column of its own: used inside an expression (for example `tTable.name.equals(oldValues.name)` or `oldValues.name.concat('!')`), MariaDB 13.0.2 returns the post-update value or rejects the query with a syntax error ([MDEV-40126](https://jira.mariadb.org/browse/MDEV-40126)). Return the old value as its own column and compute the expression in your code instead.
- `>= 10_005_000`: target MariaDB 10.5+. The `RETURNING` clause (supported on `INSERT` and `DELETE` since MariaDB 10.5) is emitted on `INSERT` to retrieve the last inserted ID directly from the statement. Below this breakpoint the last inserted ID reported by the underlying connector after the query execution is used instead.
- `>= 10_004_000`: target MariaDB 10.4+. `DOUBLE` is used as a cast target (added in MariaDB 10.4.0) whenever a value must be turned into a floating point number — `.asDouble()`, both operands of `.divide(...)`. Below this breakpoint the value is multiplied by the approximate literal `1.0e0` instead, which promotes it to `DOUBLE` on any version.
- `>= 10_003_003`: target MariaDB 10.3.3+. The `VALUE(col)` function — added in MariaDB 10.3.3 ([MDEV-12172](https://jira.mariadb.org/browse/MDEV-12172)) as a rename of `VALUES(col)`, to avoid the name clash with the standard Table Value Constructors syntax introduced in the same release — is emitted inside `ON DUPLICATE KEY UPDATE` to reference the values being inserted. The 10.3 line went GA at 10.3.7, so every stable 10.3 release is past this breakpoint. Below it the legacy `VALUES(col)` name is emitted instead — it remains accepted by every modern MariaDB version, so generated SQL stays runnable.

```ts
import { MariaDBConnection } from "ts-sql-query/mariadb";

class DBConnection extends MariaDBConnection<'DBConnection'> {
    protected override compatibilityVersion = 10_004_000
}
```

## Sequences

MariaDB exposes server-side `SEQUENCE` objects (added in MariaDB 10.3.0 via [MDEV-10139](https://jira.mariadb.org/browse/MDEV-10139)), and `ts-sql-query` lets you reference them from a `MariaDBConnection`. The `sequence(...)` builder and `autogeneratedPrimaryKeyBySequence(...)` emit `NEXTVAL(seq)` / `LASTVAL(seq)`, matching the function form documented in the MariaDB knowledge base. `LASTVAL(seq)` is scoped to the current connection, so it returns the value most recently produced by `NEXTVAL(seq)` within the same session (or `NULL` if none).

```ts
class DBConnection extends MariaDBConnection<'DBConnection'> {
    customerSeq = this.sequence('customer_seq', 'int')
}

const tCustomer = new class TCustomer extends Table<DBConnection, 'TCustomer'> {
    id = this.autogeneratedPrimaryKeyBySequence('id', 'customer_seq', 'int')
    /* ... */
    
    constructor() {
        super('customer'); // table name in the database
    }
}()
```

Set `compatibilityVersion` to your MariaDB version (or leave the default) so the rest of the SQL is emitted accordingly. There is no fallback below 10.3 — the server simply does not recognise the `SEQUENCE` syntax, so don't expose sequences when targeting older versions.

## `stringConcat` truncates long results

`stringConcat` is emitted as `GROUP_CONCAT()`, which **silently truncates** its result at the session's `group_concat_max_len` — **1024 bytes by default**. It raises a warning, never an error, so the value arrives as a clean but incomplete string:

```
LENGTH(GROUP_CONCAT(6 x 200 chars)) = 1024      -- expected 1205
SHOW WARNINGS -> Warning 1260 "Row 6 was cut by GROUP_CONCAT()"
```

There is no alternative function on this engine (`STRING_AGG` does not exist), so the limit is inherent to the aggregate and the library cannot work around it. It is session configuration your application owns — raise it on the connection if you aggregate long strings:

```js
pool.on('connection', c => c.query('SET SESSION group_concat_max_len = 1000000'))
```

## `snapshot` isolation and older versions

`connection.isolationLevel('snapshot')` runs the transaction at MariaDB's `REPEATABLE READ`. Since MariaDB 11.6.2 a write to a row another transaction changed after the snapshot is refused (error 1020, _Record has changed since last read_), as on the other databases. Before that version, or with the `innodb_snapshot_isolation` system variable turned off, the write is not refused and another transaction's update can be lost without any error — the same defect MySQL has. The scenario, and what to do instead, is in [Transaction isolation](../../queries/transaction.md#mysql-and-mariadb-snapshot-writes).

Further reading: [MDEV-35124](https://jira.mariadb.org/browse/MDEV-35124) (`innodb_snapshot_isolation` turned on by default), [Jepsen's note on MariaDB's fix](https://jepsen.io/blog/2024-11-07-mariadb-snapshot-isolation) and [Jepsen's analysis of MySQL 8.0.34](https://jepsen.io/analyses/mysql-8.0.34), whose anomalies MariaDB shared.

## The set of an update reads the row before the update

MariaDB computes the assignments of the set of an update from left to right, and each one reads the value an earlier one already wrote; the other databases read the row as it was before the update. ts-sql-query writes the set so that MariaDB gives the same rows:

- When a value reads a column that another assignment writes before it, and the update has one table, the assignments are reordered: `set({ name: tProject.name.concat('!'), slug: tProject.name })` is written `update project set slug = name, name = concat(name, ?) where id = ?`, and `slug` gets the name before the update.
- When the assignments read each other (`set({ name: tProject.slug, slug: tProject.name })`, which swaps the two columns), or the update has more than one table, the columns involved are read with their value before the update, by the primary key: `update project set name = (select _old_.slug from (select id, slug from project) as _old_ where _old_.id = project.id), slug = (select _old_.name from (select id, name from project) as _old_ where _old_.id = project.id) where id = ?`.
- A table without primary key can't be read that way, and such an update is refused with `UNSUPPORTED_QUERY` before anything is sent.
- With a returning, MariaDB answers the update without its rows when the set reads the table that way (measured on MariaDB 13.0.2), so such an update is also refused with `UNSUPPORTED_QUERY`.

An update whose values don't read the columns it writes is written as it is.

The `on duplicate key update` of an insert (`onConflictDoUpdateSet`) is written the same way: its assignments are reordered when that is enough. When they read each other, MariaDB 10.5+ reads the columns involved there with their value before, as in an update; before 10.5 it can't (1054); where it can't, the insert is refused with `UNSUPPORTED_QUERY` before anything is sent.

When the `sql_mode` of your sessions has `SIMULTANEOUS_ASSIGNMENT` (MariaDB 10.3.5+), MariaDB already reads the row before the update; say it with `useSimultaneousAssignment`, and the set is written as it is given, also with a returning:

```ts
import { MariaDBConnection } from "ts-sql-query/mariadb";

class DBConnection extends MariaDBConnection<'DBConnection'> {
    protected override useSimultaneousAssignment = true
}
```


## Collations & case sensitivity

MariaDB's default collation (`utf8mb4_uca1400_ai_ci`) is case- **and accent-insensitive** — so `equals` / `contains` / `like` fold both case and accents out of the box, where PostgreSQL, Oracle and SQLite would not. The plain string operations follow that configured collation; the `*Insensitive` operations force case-insensitivity over it. To force the *case-sensitive* direction, use a binary collation (`utf8mb4_bin`) with `.collate('<name>')` per value or on the column — the `SET collation_connection` session variable does **not** retarget a column comparison. `REPLACE` ignores collation on MariaDB, so `replaceAll` is byte-wise case-sensitive with nothing to configure; for a case-insensitive replace use [`.replaceAllInsensitive(...)`](../../configuration/collations.md#replaceallinsensitive-the-insensitive-twin). See the dedicated [Collations & case sensitivity](../../configuration/collations.md) page and the [MySQL / MariaDB tab](../../configuration/collations.md#per-database).

!!! warning "Validate the case sensitivity, then configure the connection"

    The case- and accent-insensitive (`_ai_ci`) default is common but **not guaranteed** — a database or column can be created with a binary (`utf8mb4_bin`) or case-sensitive collation, and a deployment you don't control may differ. Confirm it rather than assuming: `SELECT @@collation_database` for the database default, or `SHOW FULL COLUMNS FROM your_table` per column (the `Collation` column).

    If it **is** case-insensitive, tell ts-sql-query so it generates the leanest SQL: set **`insensitiveCollation = ''`** on the connection. The `*Insensitive` operations then trust the column's collation and drop the redundant `lower(a) = lower(b)` — which also defeats indexes — emitting the bare comparison the already-CI column folds correctly:

    ```ts
    class DBConnection extends MariaDBConnection<'DBConnection'> {
        override insensitiveCollation = '' // the database is already case-insensitive — trust it
    }
    ```

    Note too that the **plain** operations already fold case (and accents) here — `.equals(...)` behaves like `.equalsInsensitive(...)`. Where a query needs a case-sensitive comparison, force it with `.collate('utf8mb4_bin')`.

## UUID strategies

`ts-sql-query` provides different strategies to handle UUID values in MariaDB. These strategies control how UUID values are represented in JavaScript and stored in the database.

- `'uuid'` *(default strategy)*: UUIDs are treated as strings and stored using the native `UUID` column type. This requires MariaDB version 10.7 or higher.
- `'string'`: UUIDs are treated as strings and stored in character-based columns such as `CHAR(36)`, `VARCHAR(36)`, or `TEXT`. This option can be used with older MariaDB versions or when avoiding the `UUID` type. The library sends and reads the text of a uuid in lower case, the case the other strategies and databases give it: a uuid sent in upper case is stored and read in lower case, and an equality with it finds the uuid stored by the library.
- `'string as sent'`: as `'string'`, but the text of a uuid is sent and read as it is, in the case it has. A uuid stored in upper case is read in upper case, and an equality compares the text as the column's collation does. Choose it for a column that other applications fill in upper case and compare as it is.

With `'uuid'` (MariaDB 10.7 or newer), an expression whose operands are a `UUID` and a text that isn't a uuid has the type `UUID`, and that text becomes NULL. So the text of a uuid, `asString()`, is written `cast(... as char(36))` where it meets another text: in `valueWhenNull`, in a column of a `union` whose other select has a text there, and as a value of a fragment, whose SQL the library doesn't know. Everywhere else it is written as it is. The `UUID` column gives the uuid in lower case, whatever the case it was sent in. A uuid constant written in upper case, and its text, come back as they were sent: `connection.const('A0EEBC99-…', 'uuid')` is written `?`, which doesn't go through the `UUID` type of MariaDB. MariaDB generates uuids in lower case (`UUID()`), as PostgreSQL does (`gen_random_uuid()`) and JavaScript does (`crypto.randomUUID()`), so this only happens with a uuid that comes in upper case from outside, like one of SQL Server, whose `NEWID()` gives it in upper case; a type adapter that lowers it when it is sent, [as on PostgreSQL](../postgresql/index.md#uuid-handling), gives it in lower case.

You can configure the strategy by overriding the `uuidStrategy` field in your connection class:

```ts
import { MariaDBConnection } from "ts-sql-query/mariadb";

class DBConnection extends MariaDBConnection<'DBConnection'> {
    protected override uuidStrategy = 'string' as const
}
```

The text of a uuid, `asString()`, is a text: `tRecord.id.asString().equals(text)` compares texts, so it follows the collation, as any other text does. With the default collation, case-insensitive, `'NONE'` equals `'none'`. With `'uuid'`, a text in the form of a uuid is compared as a uuid, so `'0A8F…'` equals `'0a8f…'` whatever the collation; with `'string'` and `'string as sent'` it is compared as a text, equal with the default collation and different with a case-sensitive one. To compare a uuid, compare the uuid column: `tRecord.id.equals('0a8f…')` compares the uuids and finds the same rows on every database.

!!! tip "Generating UUIDs"

    Prefer **UUID v7** over UUID v4. MariaDB's native `UUID` type stores UUIDs with version ≥ 6 in canonical byte order ([MDEV-29959](https://jira.mariadb.org/browse/MDEV-29959), since MariaDB 10.10.6 / 10.11.5 — predates the RFC 9562 publication), so v7 keeps its chronological ordering on the primary-key index. MariaDB 11.7+ also exposes a server-side `UUID_v7()` function. As a general rule, generating the UUID in the database as a column `DEFAULT` is preferred over generating it in application code; the latter is the fallback when the value must be known before the `INSERT`. See the [column types](../../configuration/data-types.md) page for more context.

## Rounding behavior

MariaDB's native `ROUND` function applies **different tie-breaking rules** depending on whether its argument is an exact-value or an approximate-value number. Per the [MariaDB knowledge base](https://mariadb.com/kb/en/round/):

> For exact-value numbers (`DECIMAL`), `ROUND()` uses the **"round half away from zero"** rule (so `round(0.5) → 1` and `round(2.5) → 3`).
>
> For approximate-value numbers (`DOUBLE`), the result depends on the C library, which rounds half to even on the usual platforms (so `round(0.5) → 0` and `round(2.5) → 2`).

ts-sql-query breaks ties away from zero on every dialect, matching JavaScript's `Math.round` for positive `.5` values. Expressions such as `.divide(...)` and `.asDouble()` produce a `DOUBLE`, so without care `.round()` would silently switch tie-breaking rules depending on what came before it in the chain. To keep `.round()` predictable and portable, **the MariaDB connection casts the operand back to an exact type before applying `round`**, so `value.round()` always rounds ties away from zero regardless of the operand's type.

For example, `tIssue.priority.divide(2).round()` (where `priority = 1`) yields `round(0.5) = 1` on every dialect, including MariaDB.

If you prefer MariaDB's native `round(<double>)` semantics — typically because your application is single-dialect and you want the IEEE 754 round-to-even tie-breaking common on modern systems, or because existing queries depend on that result — set `usePlatformDependentRound = true` on your connection:

```ts
import { MariaDBConnection } from "ts-sql-query/mariadb";

class DBConnection extends MariaDBConnection<'DBConnection'> {
    protected override usePlatformDependentRound = true
}
```

With the flag on, `value.round()` and `value.roundn(n)` emit `round(x)` directly: when `x` is an exact expression you still get away-from-zero, but when `x` is a `DOUBLE` expression (the type produced by `.divide(...)`, `.asDouble()`, and many other arithmetic chains) the tie-breaking follows the C library's rules.

The flag also sends and writes the scale of `roundn` as it is. MariaDB rounds a fractional scale (`roundn(1.6)` is 2 decimals), which is what the library does on every database without the flag.

## Time zones

Which column types fall in which [kind of temporal column](../../advanced/dates-and-times/column-kinds-and-session.md#the-four-kinds-of-temporal-column), and what the zone of the database and the session do (see [Time zones](../../configuration/time-zones.md)):

| kind | types |
|---|---|
| 1 — no handling | `DATE`, `TIME`, `DATETIME` |
| 2 — pinned, delivered without the zone | `TIMESTAMP` (stored as UTC, converted with the session zone) |
| 3 — pinned, delivered with the zone | *none* |
| 4 — zone stored per value | *none* |

The zone of the database is the server's `time_zone`: `SYSTEM` by default, the zone of the operating system of the machine it runs on, or the one set in the server. It must be UTC. The session takes it unless something sets another: leave it so, since a `TIMESTAMP` column and `now()` follow the session. Bun SQL sets the session to `+00:00`, which is right only with the server in UTC. The query runner can't read either without a query of its own, so it doesn't check them. With both in UTC, `now()` and `utc_timestamp()` give the same time:

```sql
SELECT @@global.time_zone, @@session.time_zone, now(), utc_timestamp();
```

!!! warning "`TIMESTAMP` is not this engine's `timestamptz`"

    "Stored as UTC" reads like "safe", but it is kind 2, not kind 3: the conversion uses the **session's** zone and what reaches the driver is a bare wall clock. With the session in UTC it holds the UTC digits, as a `DATETIME` does.
