# `test/` — what the engine, its version, its build or the driver cannot run

Catalogue of the **external runtime boundaries** the test matrix meets: a
feature the deployed database has no version of, a feature a *particular*
engine version predates, a function this build of the engine was not
compiled with, or a driver that has no API for it.

These are **not** library bugs and **not** deliberate gaps in `src/`.
The API is callable — nothing in the type surface stops the call — and
`ts-sql-query` emits correct, standard SQL for it. The engine or the
driver is what refuses, lacks, or mis-evaluates it.

Everything here carries the `// NOT-SUPPORTED: <reason>` marker on the
affected tests. **Nothing here is a TODO**: no change in this repository
re-enables these tests. Only upgrading, rebuilding or replacing the
external system would — which is somebody else's release, not our
backlog. Do not "work down" this file.

## Which catalogue an entry belongs to

| File | What it catalogues | Marker | Pending? |
|---|---|---|---|
| [`BUGS.md`](./BUGS.md) | defects in `src/` — the library should do it and fails | `// TODO[BUG]:` | yes, fix it |
| [`LIMITATIONS.md`](./LIMITATIONS.md) | deliberate gaps in `src/`, or a case this harness can't drive | `// TODO[LIMITATION]:` | maybe, if the decision changes |
| **This file** | the engine / this engine version / its build / the driver can't run it | `// NOT-SUPPORTED:` | **no — not ours to close** |
| symmetry + `types.negative/` | a **dialect** boundary the type surface itself draws | `// NOT-APPLICABLE:` | **no — permanent by design** |

**The decision rule** — *is there a change in **this repo** that re-enables
the test in **this cell**?*

- **Yes** → `TODO[LIMITATION]` (or `TODO[BUG]` if the library is simply
  wrong). It is actionable debt and belongs in `LIMITATIONS.md`.
- **No — only an external upgrade would** → `NOT-SUPPORTED`, here.

An in-repo close path counts **only when it covers every connector of the
dialect**. A workaround that would rescue four SQLite runners and leave
one behind (registering a user-defined function, which Bun SQL's sqlite adapter
can't do) does not make the gap actionable debt; SQL that gives the result on
all of them does.

**`NOT-SUPPORTED` vs `NOT-APPLICABLE`** — both are permanent; they differ
in **who draws the boundary**, and only `NOT-APPLICABLE` keeps a live test:

- `NOT-APPLICABLE` — the **type surface** draws it. The method is not typed
  on this connection, or the overload resolves to `never`, so the call
  cannot even be written here; it usually has a `types.negative/`
  counterpart. The SQL is still worth asserting through the mock, so the
  test may stay **live but mock-only**.
- `NOT-SUPPORTED` — the **runtime** draws it. The call compiles, the
  library emits SQL, and the engine rejects it, lacks the function, or
  evaluates it differently. There is nothing left to assert: a mock run
  would only replay the suite's own seeded values through a query no
  engine of this cell can execute. The test stays **commented out**, full
  canonical body preserved, exactly like a `NOT-APPLICABLE` placeholder.

## Library policy on engine feature support

The library does **not** detect whether the target engine supports a
feature and does **not** throw a pre-emptive error when emitting SQL the
deployed server will reject. Compatibility-version branches (e.g.
`compatibilityVersion >= 13_000_001`) only switch between **valid forms of
the same emitted SQL** — they do not act as version-gate exceptions. When a
feature only exists on a newer server release and the user's deployed
engine is older, the database raises its own SQL error and that error
surfaces verbatim to the caller. This applies even when an older release
line is still in service and the lib's default `compatibilityVersion`
(`Number.POSITIVE_INFINITY`) is ahead of what is GA: it is the user's
responsibility to pin `compatibilityVersion` to match their server, and the
engine's error is the source of truth for what it accepts.

Therefore "the lib emits SQL my old server rejects" is **never** a library
bug — it is an entry in this file, or a user configuration mistake.

## Finding the affected tests

```bash
bun run tests:where-is --search <api> --not-supported full
```

lists every `// NOT-SUPPORTED` that **names the API** across the matrix,
with cell + file:line (`summary` groups by reason and reports how many
cells carry each — the matrix is symmetric, so one engine fact repeats
across every cell of the dialect). For the per-cell **map** of every
caveat declared on a target area, use `tests:where-is --search <any-api>
--cell-caveats summary --coord '<cells>'` (or `full` for the markers).
Plain `grep -rn "NOT-SUPPORTED" test/db/` still works when the index isn't
built.

Which engine image a version folder runs under `--docker-version closest`
is pinned in `ENGINE_IMAGES`
([`test/lib/dockerImages.ts`](./lib/dockerImages.ts)) — that map, not the
folder name, is what decides whether an entry below applies to a cell.

## Vendor support of each version of the matrix

The tier of a version decides the effort it gets ([`CLAUDE.md`](../CLAUDE.md), "The effort a version gets depends on
its tier"): **newest** (a case is solved), **supported by the vendor** (a case is analysed) and **out of the vendor's
support** (only the limit is marked). This table says which versions of the matrix are in which tier. Consulted on
**2026-12-09**, from the official pages linked in each row; where a date isn't published, the row says so. The
versions are those of `ENGINE_IMAGES` ([`test/lib/dockerImages.ts`](./lib/dockerImages.ts)) and of the folders
`test/db/<db>/<version>/`.

Each folder covers a range of `compatibilityVersion`, and the range can hold versions the matrix doesn't run:

| Engine | Folder | Versions that get the SQL of that folder |
|---|---|---|
| PostgreSQL | `newest` | 18 and later |
| PostgreSQL | `oldest` | before 18 |
| MySQL | `newest` | 8.0.19 and later (8.4, 9.7 and 26.x included) |
| MySQL | `8_000_017` | 8.0.17 – 8.0.18 |
| MySQL | `8_000_000` | 8.0.0 – 8.0.16 |
| MySQL | `oldest` | 5.x |
| MariaDB | `newest` | 13.0.1 and later |
| MariaDB | `10_005_000` | 10.5 – 13.0.0 (10.6, 10.11, 11.x and 12.x included) |
| MariaDB | `10_004_000` | 10.4 |
| MariaDB | `10_003_003`, `oldest` | 10.3 |
| SQL Server | `newest` | 2025 (17.0) and later |
| SQL Server | `16_000_000` | 2022 |
| SQL Server | `oldest` | before 2022 (2019, 2017…) |
| Oracle | `newest` | 23.4 and later (23ai, 26ai) |
| Oracle | `oldest` | before 23.4 (21c, 19c…) |

| Engine | Version (image) | Folders | End of standard support | Extended support | Supported today | Tier | Source |
|---|---|---|---|---|---|---|---|
| PostgreSQL | 18 (`postgres:18-alpine`, 18.6; PGlite 0.5.11 is 18.6 in every folder) | `postgres/newest` | 2030-11-14 (last minor release) | none | yes | newest | [versioning](https://www.postgresql.org/support/versioning/) |
| PostgreSQL | 17 (`postgres:17-alpine`, 17.11) | `postgres/oldest` | 2029-11-08 | none | yes | supported | [versioning](https://www.postgresql.org/support/versioning/) |
| MySQL | 26.10 Innovation (`mysql:26.10`, 26.10.0; the last is 26.10.0.1, 2026-11-24) | `mysql/newest` | until the next Innovation release; no date published | none | yes | newest | [releases](https://dev.mysql.com/doc/refman/8.4/en/mysql-releases.html), [26.10 notes](https://dev.mysql.com/doc/relnotes/mysql/26.10/en/) |
| MySQL | 8.0 (`mysql:8.0`, 8.0.46) | `mysql/8_000_017`, `mysql/8_000_000` | Premier April 2025 | April 2026 (Sustaining Support since 2026-04-21) | no | out of support | [Lifetime Support Policy](https://www.oracle.com/us/assets/lifetime-support-technology-069183.pdf), [EOL notice](https://www.mysql.com/support/eol-notice.html) |
| MySQL | 5.7 (`mysql:5.7`, 5.7.44) | `mysql/oldest` | Premier October 2020 | October 2023 (Sustaining Support since 2023-10-25) | no | out of support | same |
| MariaDB | 13.0 rolling (`mariadb:13.0`, 13.0.2) | `mariadb/newest` | community end of life "Q4 2026", no day published | none published for rolling releases | doubtful: ends this quarter, and 13.1 is stable since 2026-11-23 | newest | [maintenance policy](https://mariadb.org/about/#maintenance-policy), [releases](https://mariadb.org/mariadb/all-releases/) |
| MariaDB | 10.5 (`mariadb:10.5`, 10.5.29) | `mariadb/10_005_000` | community 2025-06-24 | Enterprise 2025-07-16 | no | out of support | [maintenance policy](https://mariadb.org/about/#maintenance-policy) |
| MariaDB | 10.4 (`mariadb:10.4`, 10.4.34) | `mariadb/10_004_000` | 2024-06-18 | 2024-06-18 | no | out of support | same |
| MariaDB | 10.3 (`mariadb:10.3`, 10.3.39) | `mariadb/10_003_003`, `mariadb/oldest` | 2023-05-25 | 2023-05-25 | no | out of support | same |
| SQL Server | 2025 (`mssql/server:2025-latest`, 17.0.4075.5) | `sqlserver/newest` | mainstream 2031-01-07 | 2036-01-07 | yes | newest | [lifecycle 2025](https://learn.microsoft.com/en-us/lifecycle/products/sql-server-2025) |
| SQL Server | 2022 (`mssql/server:2022-latest`, 16.0.4305.5) | `sqlserver/16_000_000` | mainstream 2028-01-12 | 2033-01-12 | yes (mainstream) | supported | [lifecycle 2022](https://learn.microsoft.com/en-us/lifecycle/products/sql-server-2022) |
| SQL Server | 2019 (`mssql/server:2019-latest`, 15.0.4500.2) | `sqlserver/oldest` | mainstream 2025-03-01 (passed) | 2030-01-09 | yes, extended only | supported | [lifecycle 2019](https://learn.microsoft.com/en-us/lifecycle/products/sql-server-2019) |
| Oracle | 26ai (`gvenzl/oracle-free:23-slim-faststart`, which already ships the `26ai` home, line 23.26) | `oracle/newest` | Premier December 2031 (26ai EE, long term support) | "TBD" in the policy | yes | newest | [Lifetime Support Policy](https://www.oracle.com/us/assets/lifetime-support-technology-069183.pdf) (effective 2026-12-04) |
| Oracle | 21c Innovation Release (`gvenzl/oracle-xe:21-slim-faststart`) | `oracle/oldest` | Premier July 2027 | "Not Available" | yes, until July 2027 | supported (out of support from July 2027) | same |

- **Oracle 23ai has no row of its own** in the Lifetime Support Policy effective 2026-12-04: the row is "26ai
  Enterprise Edition (Long Term Support Release)", GA October 2025, reached from 23ai with the Release Update of
  October 2025 (line 23.26). The dates per platform of MOS note 742060.1 need an account and weren't checked.
- **Oracle Database Free and XE have no support contract.** The table gives the lifecycle of each release, which is what
  decides the effort.
- **SQL Server 2019 is in extended support only**: security fixes, no functional fixes. It is analysed with less
  priority than 2022.
- **MySQL** gives a long term release 5 years of Premier and 3 of Extended support; an Innovation release is supported
  only until the next one, with no date published.
- **SQLite has no vendor support**: every folder of SQLite runs the engine each driver ships, and only the SQL emitted
  for its `compatibilityVersion` changes. Measured with `select sqlite_version()` on 2026-12-09 (macOS, Bun 1.4.5,
  Node 26.13.1): `better-sqlite3` 13.0.3 ships 3.53.4; `bun_sqlite` and `bun_sql_sqlite` (Bun 1.4.5) 3.54.0;
  `node_sqlite` (Node 26.13.1) 3.54.1, another version on another Node; `sqlite-wasm-OO1`
  (`@sqlite.org/sqlite-wasm` 3.54.1-build1) 3.54.1. Under `bun run tests`, the `node_sqlite` cells run Bun's
  implementation.

Versions supported by their vendor today that fall in the range of a folder and that the matrix doesn't run (facts on
2026-12-09; changing the matrix is the maintainer's decision):

- PostgreSQL 19 (released 2026-11-19, supported until 2031-11-19), newer than `newest`; PostgreSQL 15 and 16
  (supported until 2027-11-11 and 2028-11-09), in the range of `oldest`.
- MySQL 8.4 LTS (Premier until April 2029, Extended until April 2032) and 9.7 LTS (GA April 2026, Premier until April
  2031, Extended until April 2034), in the range of `newest`, which runs only the Innovation release 26.10.
- MariaDB 10.11, 11.4, 11.8 and 12.3, long term releases with community support until 2028-02-16, 2029-05-29,
  2028-06-04 and 2029-06-12, in the range of `10_005_000`, whose image is 10.5; MariaDB 13.1 (rolling, stable since
  2026-11-23, community end of life Q1 2027), newer than the image of `newest`.
- Oracle 19c LTS (Premier until December 2029, Extended until December 2032), in the range of `oldest`; no XE or Free
  image of 19c is published by gvenzl.
- SQL Server 2017 (extended support until 2027-10-13), in the range of `oldest`.

---

# 1. Engine gaps that hold at every version

The dialect has no version of this feature. Not tied to a tier: the test is
commented out on **every** cell of that database and runs live on the
dialects that do support it.

## SQLite has no DDL for stored procedures or user-defined SQL functions

SQLite has no `CREATE PROCEDURE` and no `CREATE FUNCTION`: a user-defined
function can only be registered **through the driver, at runtime**, and a
stored procedure has no equivalent at all. The shared domain declares its
procedures/functions in each dialect's `schema.sql` (`cm_int()`,
`cm_bigint()`, … plus `refresh_stats` / `archive_project` /
`count_open_issues` / `project_name`), and the SQLite seed schema simply
cannot ship those bodies — which in turn means the SQLite domain has no
`callCmInt()` / `callRefreshStats()` wrapper to call.

So this is a boundary of the **engine**, not of `executeProcedure` /
`executeFunction` (both are perfectly callable on `SqliteConnection`; the
library emits `call …` / `select …()` for them). It is also, by a wide
margin, the largest single family in this catalogue: `exec.procedure-*`,
`exec.function-*` and the whole `exec.function-value-kinds` fan-out —
every return data type × {required, optional} × {no-adapter, trailing-adapter} —
are commented out on all five SQLite version tiers and run live on the
other five dialects.

Registering a UDF through the driver would **not** close it: it does not
rescue Bun SQL (no UDF API — see § 3), it cannot
express a stored procedure at all, and a function invented by the test
harness would no longer be the domain's declared surface. Nothing about
this is pending.

### PostgreSQL rejects a pattern with a nondeterministic collation

`ilike` with a nondeterministic collation is rejected on every version, and `like` until PostgreSQL 17:
`nondeterministic collations are not supported for ILIKE` and `… for LIKE`. Checked on real PostgreSQL 17 and 18. So
`useLikeInsteadOfIlike` with such a collation works from PostgreSQL 18, and that test is `NOT-SUPPORTED` on
`postgres/oldest`. Without a collation the option needs no version: `lower(x) like lower(y)` runs on all of them.

### SQLite's `%` operator truncates floating-point operands to integers

SQLite's `%` converts **both** operands to integers (`select 2 % 1.5` → `0`), so the library writes a `modulo` with a
floating-point operand with `mod(a, b)`, one of SQLite's math functions, which computes it on doubles (`0.5`). An
integer `modulo` stays `%`. The math functions exist from SQLite 3.35, built with `SQLITE_ENABLE_MATH_FUNCTIONS`, as
every engine of the matrix is, and the same ones `power()` or `ceil()` need.

### SQLite has no exact decimal type

SQLite has no exact decimal type (sqlite.org/datatype3.html §3, measured on
bun:sqlite 3.51, node:sqlite 3.53, better-sqlite3 3.53.4 and sqlite-wasm
3.54.1). A column with numeric affinity (`decimal`, `numeric`, …) turns a
decimal text into a floating point number when it stores it; a `TEXT` column of
a `STRICT` table keeps the text, but the database compares and orders it as text
and computes with texts in floating point. None of the four drivers ships SQLite's
decimal extension (ext/misc/decimal.c), and Bun SQL can't register functions.

**What this means for tests** — the domain stores `exact_amount` as `TEXT` in a
`STRICT` table, its seed is in canonical text, and the cells use the default
`decimalStrategy`, `'decimal-extension and tsq-functions with canonical text'`, with
the functions `registerSqliteFunctions` of each query runner registers, called by
`test/db/sqlite/runners.ts`; the `bun_sql_sqlite` cells run the tests that write
those functions with `ctx.mockOnlyConnection()`. `config.decimal-strategy.test.ts`
covers the six strategies.


### Bun SQL on MySQL 8: a text parameter converted to a TIME

Through Bun SQL, MySQL 8 converts a text parameter to a TIME wrongly: `cast(? as time(6))` with `'10:07:30'` is
`00:00:00`, with `'10:00:00.001'` `01:00:00` and with `'10:07:29.999'` the right time (measured with the driver's own
`sql.unsafe`, MySQL 8.0 and the newest image; MySQL 5.7, MariaDB and mysql2 read every one right). A `plainTime`
constant used inside an expression that takes its time, as `round` does, is another time there:
`column.plain-temporal-round.test.ts` (`a-time-rounded-to-a-unit`, `a-time-rounded-with-an-increment-and-a-mode`) is
`NOT-SUPPORTED` on the `bun_sql_mysql` cells of MySQL 8. A column is read right.

The `oldest` cell writes the time of the day with `time_to_sec(?)` and `microsecond(?)`: through Bun SQL, MySQL 8 reads
`microsecond('10:00:00.001')` as `0` (MySQL 8.0.46 and 26.10; MySQL 5.7.44 gives `1000`), and that cell runs on the
newest image unless `--docker-version closest`, so its `a-time-rounded-with-an-increment-and-a-mode` is `NOT-SUPPORTED`
too (`a-time-rounded-to-a-unit` rounds times without a fraction and passes).

### MySQL, mostly 5.7: a prepared statement calling a function of the library fails while functions are created

MySQL 5.7 fails a server-side prepared statement that calls a stored function with a compound body (`DECLARE`, `SET`,
`IF`), like the `tsq_*` functions of the library, with `ER_NEED_REPREPARE` (1615, `Prepared statement needs to be
re-prepared`) when routines are created or dropped in any database of the server while it runs. Measured with 8 to 15
seconds of queries while another session creates and drops functions in another database: Bun SQL 11 of 17503 and 2
of 40759, mysql2's `execute` 3 of 12665; mysql2's `query` (no server-side prepare, the one of `MySql2QueryRunner`) 0 of
13177, a function with a single `RETURN` 0, and MySQL 8.0 and 26.10 0 of over 100000 in that probe; a whole run of the
matrix on MySQL 26.10 showed it once too (`mysql/8_000_000/bun_sql_mysql`, `column.duration-methods.test.ts`), which
passed alone. Bun SQL always prepares on the
server and rejects `prepare: false` on MySQL.

In the tests each worker created its functions (`schema.sql`) while the other workers ran queries, so one or two of the
tests that call a `tsq_*` function failed at random, mostly on `mysql/oldest/bun_sql_mysql` with `--docker-version
closest` (MySQL 5.7). A worker DB that already has its schema now only restores its data (`test/db/mysql/runners.ts`),
so no function is created while the tests run, but in the first run after a change of the schema.

### A duration kept as text needs a function on SQLite

A duration (`Temporal.Duration`) is kept as its ISO 8601 text on SQLite; adding one of a column to a date or a time
calls `tsq_duration_part`, which `registerSqliteFunctions` registers. Bun SQL's sqlite adapter has no
user-defined-function API, so on the `bun_sql_sqlite` cells
`column.plain-temporal-arithmetic.test.ts` (`a-duration-of-a-column-is-added-and-subtracted`) and
`docs.configuration.dates-and-times.test.ts` (`docs:dates-and-times/adding-and-subtracting-a-duration`) are `NOT-SUPPORTED`; a
duration given as a value adds without the function there. The duration between two dates or times (`until`, `since`)
is written by `tsq_duration_text`, or `tsq_duration_round` when it is rounded to the calendar: every test of
`column.plain-temporal-difference.test.ts` but `options-temporal-rejects-are-rejected` (rejected before the query is
sent) and `docs.configuration.dates-and-times.test.ts` (`docs:dates-and-times/the-duration-between-two-values`) are
`NOT-SUPPORTED` on those cells, and every test of `column.duration-methods.test.ts` (the fields, the sign, the negation and
the absolute value of a duration kept as text read it with `tsq_duration_part`), as `docs:dates-and-times/the-fields-of-a-duration`.
The total of a duration in a unit is computed by `tsq_duration_total`, and durations added together by `tsq_duration_add`:
every test of `column.duration-total.test.ts` and of `column.duration-arithmetic.test.ts` is `NOT-SUPPORTED` on those cells,
and so is `select.having-select-columns.test.ts` (`having-on-a-constant-date-of-the-select-in-a-computation-of-dates`),
whose having computes the days between two dates with `tsq_duration_total`.

### SQLite's `lower()` / `upper()` fold ASCII only, and `NOCASE` does not rescue them

SQLite's built-in `lower()` / `upper()` only fold the 26 ASCII letters; every
other code point passes through untouched. Verified against a real engine:
`lower('CAFÉ')` → `cafÉ`, `upper('café')` → `CAFé`, and therefore
`'CAFÉ' LIKE 'café'` → `0`. Every SQLite driver in this matrix is a non-ICU
build, which is also what a user gets from the stock npm packages.

This **cascades into the whole `*Insensitive` family**. With
`insensitiveCollation` unset (the default), `equalsInsensitive` /
`containsInsensitive` / `startsWithInsensitive` / … all fall through to
`lower(a) like lower(b)`, so on SQLite `.containsInsensitive('é')` does not
match `'É'` — a fully typed call silently returning fewer rows.

**Setting `insensitiveCollation: 'NOCASE'` does not help**: SQLite's `NOCASE`
collation is *also* ASCII-only. Without an ICU build there is no escape through
`lower()` **or** through a collation, so this is not something the user can
configure their way out of — it is a property of the deployed SQLite. The
library emits the same SQL every other dialect gets; the engine folds less.

**What this means for tests**: the matrix asserts case folding with ASCII data
(`'Ada Lovelace'` → `'ADA LOVELACE'`), where SQLite agrees with everyone else.
A non-ASCII insensitive assertion would have to be gated on SQLite, so the
non-ASCII coverage in `select.string-ops.test.ts` stays on `.length()`, which
*is* character-correct on SQLite.



### `stringConcat` truncates at `group_concat_max_len` before MySQL 8.0

`group_concat()` silently truncates its result at the session's `group_concat_max_len`, with a warning (1260) and never
an error. On MySQL it is **1024 bytes** by default, and the library raises it in each query that uses `stringConcat`
with the hint `/*+ SET_VAR(group_concat_max_len=…) */`, from MySQL 8.0. MySQL 5.7 has no such hint: the application
sets the variable in its connections. On MariaDB the default is 1 MB (measured on 10.3 and 13.0), and there is no hint
either.

**What this means for tests** — `string-concat-of-a-long-text-is-not-cut` in
`select.string-concat-aggregate` is commented out with `// NOT-SUPPORTED:` in the `mysql/oldest` cells.

### MariaDB and Oracle cannot report the running transaction's isolation level

`transaction.isolation-level.test.ts` checks, inside the transaction, the
isolation level the database reports for it (`*-is-active-on-the-database`):
that is what proves `ts-sql-query` translated the requested level to the
right words. PostgreSQL (`current_setting('transaction_isolation')`), SQL
Server (`sys.dm_exec_sessions.transaction_isolation_level`) and MySQL 8.0+
(`performance_schema.events_transactions_current`) report it; these two
cannot, at any version:

- **MariaDB** — `@@transaction_isolation` is the session's level, which a
  `SET TRANSACTION` for the next transaction does not change;
  `INFORMATION_SCHEMA.INNODB_TRX.TRX_ISOLATION_LEVEL` comes from a cache
  refreshed at most every 0.1 s, so it reports a previous transaction's
  level (verified on 10.3 and 13.0: `READ UNCOMMITTED` for every level);
  and `performance_schema` is disabled by default.
- **Oracle** — the level appears only in `V$TRANSACTION.FLAG`, a dynamic
  performance view that only SYS can grant access to (`SYSTEM` gets
  `ORA-01031` granting it), so the test users cannot read it.

The `*-builds-*-opts` tests still run live on both, and Oracle and MariaDB
refuse an isolation level they do not know, so a translation to the wrong
words fails there; what goes unchecked is a translation to another level
they do know.

### SQLite can't read a column named `true` or `false` of a subquery or a `with`

A column of a subquery or of a `with` whose name is `true` or `false` can't be
referenced from the outer query, quoted or not (verified on SQLite 3.51.0):

- `select s."true" from (select flag as "true" from t) as s` and the same
  unquoted → `no such column: s.true`;
- `with w as (select flag as "true" from t) select w."true" from w`, and also
  with the name in the column list of the `with`, `with w("true") as (...)`
  → `no such column: w.true`;
- `select * from (select flag as "true", id as "false" from t) as s` returns
  the columns as `column1` and `column2`.

The parser reads the name as the boolean literal even quoted. `null` doesn't
have this problem (`s."null"` works), and as an alias of the outermost select
`"true"` is fine. `TRUE` and `FALSE` are in the reserved words of SQLite
(`sqlBuilders/sqlite/sqliteReservedWords.ts`), so the library quotes them, but no
form of the name works there.

**What this means for users** — a property `true` or `false` of a select used
as a subquery, a `with` (`forUseInQueryAs`) or a `Values`, read from the outer
query, fails on SQLite: give it another name. No test of the matrix is gated by
this.

### Oracle can't use a sequence named like a function of `STANDARD` inside a PL/SQL block

A sequence whose name is the one of a function of the `STANDARD` package of
PL/SQL (`ABS`, `LENGTH`, …) works in a plain statement (`insert ... values
(ABS.nextval)`, `select ABS.nextval from dual`), but inside a
`begin ... end;` block it fails, quoted (`"ABS"`) or not, with
`ORA-06550` / `PLS-00225: subprogram or cursor 'ABS' reference is out of
scope`: PL/SQL resolves the name to the function before the sequence
(verified on Oracle 23ai, 23.26.2). Qualified with its schema
(`MY_SCHEMA.ABS.nextval`) it works. A lowercase quoted name (`"abs"`) is
another object, not the sequence created as `abs`, so it isn't affected.

The library writes a multi-row insert on Oracle as a `begin ... end;` block,
so a sequence with one of those names fails there, and in a single-row insert
it works. The library can't qualify the name itself: it doesn't know the
schema without sending a query of its own.

**What this means for users** — name such a sequence with its schema where
it is declared, `this.sequence('MY_SCHEMA.ABS', 'int')` or
`this.autogeneratedPrimaryKeyBySequence('id', 'MY_SCHEMA.ABS', 'int')`; the
library writes the name as it is (`MY_SCHEMA.ABS.nextval`). Or give it another
name. No test of the matrix is gated by this.

### Oracle stores an empty string as NULL

Oracle has no empty string: `''` in a `VARCHAR2` is NULL. With `allowEmptyString`
on, the library sends `''` as it is, and Oracle stores a NULL, which a `NOT NULL`
column refuses (`ORA-01400: cannot insert NULL`) and a nullable one reads back as
null. The round trip of `''` the other databases make can't happen.

**Tests:** `config.allow-empty-string.test.ts` —
`allow-empty-string: setIfValue keeps an empty string and round-trips it verbatim`
is commented out with `// NOT-SUPPORTED:` in the `oracle/*` cells.

### SQLite rounds the digits below a millisecond when it reads a text

SQLite keeps a date and time with millisecond precision, and rounds the
fractional seconds of a text to it when it reads the text:
`strftime('%f', '2024-01-14 10:30:15.123789')` is `15.124` and
`unixepoch(..., 'subsec')` ends in `.124`. The library reads the text itself
and drops those digits, as every other database does (`.123`), so on SQLite
`getTime()` and `getMilliseconds()` of a value with digits below a millisecond
can be one millisecond more than the `Date` read. The library can't avoid it:
the rounding happens inside SQLite's date functions.

**Tests:** `select.date-ops.test.ts` —
`getTime-drops-the-digits-below-a-millisecond` is commented out with
`// NOT-SUPPORTED:` in the `sqlite/*` cells.

### Bun SQL reads a timestamp or a datetime only as a Date

Bun SQL (`BunSqlPostgresQueryRunner`, `BunSqlMySqlQueryRunner`) gives a
PostgreSQL `timestamp` and a MySQL / MariaDB `datetime` as a `Date`, which
stops at the millisecond, and has no option to give its text: its `raw()`
values are the binary protocol (measured on Bun 1.4.4). A `plainDateTime`
or an `instant` read through it loses the digits below the millisecond, which every other
driver keeps (pg and PGlite with text parsers per query, postgres.js `raw()`
with the parser of each column, mysql2 / mariadb `dateStrings`). A `date`
and a `time` keep all their digits.

**Tests:** `column.plain-temporal.test.ts` —
`a-plain-date-time-keeps-the-microseconds`,
`a-plain-date-time-is-stored-with-the-digits-the-column-keeps` and, on
PostgreSQL, `a-plain-date-before-the-year-1` are commented out with
`// NOT-SUPPORTED:` in the `bun_sql_postgres` and `bun_sql_mysql` cells;
`column.instant.test.ts` — `instant-columns-are-read-as-instants` and
`an-instant-is-stored-with-the-digits-the-column-keeps`, plus
`instants-are-returned-by-a-delete` (PostgreSQL, MariaDB) and, on PostgreSQL,
`an-instant-selected-as-a-constant`, in the same cells.

### Zoned dates and times are computed with the rules of the zones on Oracle and PostgreSQL only

A `zonedDateTime` (a `Temporal.ZonedDateTime`) is computed with the rules of its zone on Oracle and PostgreSQL. Oracle's
`TIMESTAMP WITH TIME ZONE` keeps its region with each value. PostgreSQL computes with the IANA zones but its
`timestamptz` keeps one normalized instant, so a zoned date and time is computed in the query (its instant and the zone
the query gives it), and a column keeps it as its RFC 9557 text. MariaDB, MySQL, SQL Server and SQLite keep it as that
text too, which gives its parts and its instant without the rules. Their rules differ from Temporal's (measured
2026-11-21 against Temporal, Europe/Madrid): MariaDB and MySQL `convert_tz`, with the time zone tables loaded (the docker
images have them), leave 1969 and 1900 unconverted, lose the summer time in 2050 (MySQL 8.0 and 26.10, MariaDB 13 give
+01:00) or leave it unconverted (MySQL 5.7, MariaDB 10.3), take the skipped 02:30 of 2024-03-31 to 01:00Z (Temporal
01:30Z) and give null for an unknown zone; SQL Server's `AT TIME ZONE` (2019, 2022, 2025) knows only Windows names, is
right in 2050 and 2110 and for the skipped hour, but applies today's rules to the past (1969 +02:00, Temporal +01:00;
1900 +01:00, Temporal -00:15) and merges zones (Romance Standard Time gives Paris the history of Madrid); SQLite has no
zones. So what computes with the rules of the zones isn't typed on them, and a query written anyway fails when it is
built (`UNSUPPORTED_QUERY`). MySQL before 8.0.19 and MariaDB take a text with an offset as its wall clock, so the library
computes the instant (the wall clock minus the offset). Bun SQL delivers a wall clock or an instant computed from a
zoned date and time on MariaDB, MySQL and PostgreSQL as a `Date`, without the digits below the millisecond (its zoned
value itself is read as text, with every digit).

**Tests:** `column.zoned-date-time.test.ts` — outside the `oracle/*` and `postgres/*` cells every test is commented out
with `// NOT-APPLICABLE:` but `a-zoned-date-and-time-kept-and-read`, `the-parts-of-a-zoned-date-and-time` and
`zoned-date-and-times-compared-by-their-instant` (the `types.negative` cells reject what needs the rules);
`the-parts-of-a-zoned-date-and-time` is commented out with `// NOT-SUPPORTED:` in the `bun_sql_mysql` and
`postgres/*/bun_sql_postgres` cells; `docs.configuration.dates-and-times.test.ts` —
`docs:dates-and-times/zoned-dates-and-times` and `docs:dates-and-times/the-arithmetic-of-a-zoned-date-and-time` are
`NOT-APPLICABLE` outside the `oracle/*` and `postgres/*` cells.

### SQL Server's date and time types start at the year 1

`date`, `datetime2` and `time` hold no value before 0001-01-01, and tedious
rejects such a parameter before sending it (`Validation failed for parameter
'0'. Out of range.`). PostgreSQL and Oracle keep a date before the year 1
(see the year of such a date in `docs/configuration/dates-and-times.md`,
Known limits).

**Tests:** `column.plain-temporal.test.ts` — `a-plain-date-before-the-year-1`
and `column.instant.test.ts` — `an-instant-before-the-year-1` are commented
out with `// NOT-SUPPORTED:` in the `sqlserver/*` cells.

### Oracle and SQL Server reject an order by in a subquery without a row-limiting clause

No test is commented out for this: the library writes a no-op `offset 0
rows` after the order by of every query that isn't the root on these two
databases, and the queries run. Without it, measured on Oracle 23.26.2 (26ai
Free) and SQL Server 2025 (17.0.4075.5):

```sql
select i.id, (select p.name from project p where p.id = i.project_id order by p.name) as n
from issue i where i.id = 1
select id from issue where id in (select id from issue order by id)
```

fail on Oracle with `ORA-00907: missing right parenthesis`, and on SQL
Server with error 1033 (`The ORDER BY clause is invalid in views, inline
functions, derived tables, subqueries, and common table expressions, unless
TOP, OFFSET or FOR XML is also specified`). SQL Server gives the same error
for a derived table (`select t.id from (select id from issue order by id
desc) t`) and a `with` (`with w as (select id from issue order by id desc)
select id from w`); Oracle accepts those two. With `order by … offset 0 rows`
every one of them runs on both. The SQL is asserted, among others, by
`select.subquery-shapes.test.ts` → `compound-order-by-as-derived-table-via-for-use-in-query-as`
(Oracle and SQL Server: there it was commented out under a `NOT-APPLICABLE` that this entry contradicts, and runs on
SQL Server 2019 and 2025) and `cte.recursive-union-variants.test.ts` →
`recursive-result-order-by-alone-then-for-use-in-query-as` (SQL Server).

### Oracle rejects a `with` before `insert`

`with w as (select 1 as x from dual) insert into issue (id) select x from w`
fails with `ORA-00928: SELECT keyword missing` (measured on Oracle 23.26.2,
26ai Free); `insert into issue (id) with w as (select 1 as x from dual)
select x from w` runs. No test is commented out: on Oracle, as on MariaDB
and MySQL, the library writes the `with` of an insert inside its select
(`insert.from-select.variants.test.ts` → `insert-from-select-source-with-cte`).

### MySQL and MariaDB don't find a column of the from in a select of the having that is the term of the group by

A select that refers to the outer query, given to the group by and again to the having, is written in both places.
In the having, MySQL and MariaDB look for the column of the from it reads (`issue.project_id`) among what the query
groups and selects, and don't find it. Measured on MySQL 26.10 and MariaDB 13.0 with the library's own SQL:

```sql
select (select organization_id as result from project where id = issue.project_id) as organizationId, count(*) as issues
from issue where priority >= ? group by (select organization_id as result from project where id = issue.project_id)
having (select organization_id as result from project where id = issue.project_id) > ? order by organizationId
```

Both reject it with 1054 (`Unknown column '<database>.issue.project_id' in 'WHERE'`). MySQL groups such a select by its
position (`group by 1`, because written again it isn't the same for it): there the having written again is rejected
with 1055 (`Expression #1 of HAVING clause is not in GROUP BY clause and contains nonaggregated column
'….issue.project_id'`, MySQL 26.10, 2026-12-10). PostgreSQL and SQLite run it;
Oracle and SQL Server write the select once in an `outer apply` and refer to its column. The test
`group-by-a-select-that-refers-to-the-outer-query-given-again` of `select.subquery-shapes` (MariaDB and MySQL cells)
is `NOT-SUPPORTED` there; `having(columns => …)` over the column of the select works (`group by 1 having level < ?`).

### MySQL doesn't recognise a select of the group by inside another expression

A select that refers to the outer query, given to the group by and then used inside a fragment of the select list, is
written again there, and with `only_full_group_by` (the default) MySQL doesn't see it is the one of the group by:

```sql
select (select organization_id as result from project where id = issue.project_id) * 10 as organization, count(*) as issues
from issue group by (select organization_id as result from project where id = issue.project_id) order by organization
```

MySQL 5.7, 8.0 and 26.10 reject it with 1055 (`Expression #1 of SELECT list is not in GROUP BY clause and contains
nonaggregated column '….issue.project_id'`, 2026-12-10), and the same with the select under an `asOptional()`, which
the library writes again in the group by. The tests
`group-by-a-select-that-refers-to-the-outer-query-used-in-a-fragment` of `select.group-by-alias` and
`group-by-a-select-that-refers-to-the-outer-query-under-as-optional` of `select.subquery-shapes` are `NOT-SUPPORTED` in
the MySQL cells and run in the other databases.

### MariaDB until 10.5 gives no group when a select of the having repeats the one of the group by

A select given to the group by and used, in the having, inside another select that reads the same table:

```sql
select (select organization_id as result from project where id = issue.project_id) as organizationId, count(*) as issues
from issue group by (select organization_id as result from project where id = issue.project_id)
having count(*) in (select id as result from issue where (select organization_id as result from project where id = issue.project_id) = ?)
order by organizationId
```

MariaDB 10.3, 10.4 and 10.5, all out of support, answer no row; MariaDB 13.0 and the other databases give the two
groups (2026-12-10; the releases in between, not tried). The test
`group-by-a-select-used-in-a-select-that-reads-the-same-table` of `select.group-by-alias` is `NOT-SUPPORTED` in the
`10_005_000`, `10_004_000`, `10_003_003` and `oldest` cells.

### MySQL and MariaDB take only a number or a parameter in `limit` and `offset`

Their `limit` and `offset` take a literal or a `?`, never an expression nor a subquery. Measured on MySQL 26.10 and
MariaDB 13.0 with the library's own SQL:

```sql
select id as id from issue order by id limit ? + ?
select id as id from issue order by id limit (select count(*) as result from project)
```

both fail with error 1064 (`You have an error in your SQL syntax … near '+ 1'` and `… near '(select count(*) …'`);
`limit ?` and `limit ? offset ?` with a `const` run. The type of a value source can't tell a `const` from an operation
of consts, so on these two databases `limit` and `offset` take only a number: a value of the query there doesn't
compile. The tests of a value in `limit`/`offset` (`select.limit-offset-value-source.test.ts`, and the four
`allow-when/*limit*`/`*offset*` tests of `select.allow-when.limit-offset-compound.test.ts`) are `NOT-APPLICABLE` in
the MySQL and MariaDB cells, and `types.negative/select.test.ts` rejects a `const` there. The const, the operation of
consts and the subquery run on Oracle 23.26 (26ai Free), PostgreSQL 18, SQL Server 2025 and SQLite.

# 2. Engine version gates

The dialect **does** support the feature — from a given release on. The
cells below that release cannot run it and never will: a version folder is
pinned to its image in `ENGINE_IMAGES`, so `mariadb/10_004_000` is
MariaDB 10.4 forever. The same test runs live on the tiers whose engine is
at or above the gate, which is where the emitted SQL gets validated.

**Keyed to the engine version, never to the `newest` label.** When a newer
tier is added and `newest` moves, every cell at or above the gate keeps
running these tests live and only the cells below stay commented.

| Engine | Gate | Feature |
|---|---|---|
| MariaDB | 10.5 | `json_arrayagg` (aggregate-as-array), `INSERT … RETURNING`, `EXCEPT ALL` / `INTERSECT ALL` |
| MariaDB | 13 (10.5 rejects; releases in between not verified) | a quoted built-in function name (``executeFunction('mod', …)`` → `` `mod`(…) ``) calls the built-in function |
| MariaDB | 12.3 | a `WITH` clause prefixing `UPDATE` / `DELETE` (CTE-on-DML); with an older `compatibilityVersion` it is a derived table, see below |
| MariaDB | 13.0.1 | `UPDATE … RETURNING` + `OLD_VALUE(col)` (GA in 13.0.2); `OLD_VALUE` inside an expression is broken, see § 4 |
| MariaDB | — | `RETURNING` on multi-table DML — no release accepts it yet (13.0.2), see § 4 |
| MySQL | 8.0.1 / 8.0.19 | recursive `WITH` / the `VALUES` row constructor |
| MySQL | 8.0.2 | window functions and the named `WINDOW` clause |
| MySQL | 8.0.4 | `regexp_replace` (case-insensitive replace; `replaceAll` with an empty text to look for, which the library writes from a declared 8.0) |
| MySQL | 8.0.14 | `json_arrayagg` over a correlated derived table (`aggregateAsArray`); a `with` that refers to the outer query, recursive or not (a correlated select as a CTE: in a scalar subquery, in the `in` of a subquery with a compound, in an `exists`; 8.0.13 rejects each one with *Unknown column*, 8.0.14 gives the rows: probed by hand on both, `mysql:8.0.13` / `mysql:8.0.14` under amd64 emulation, outside the matrix) |
| MySQL | 8.0.31 | `EXCEPT` / `INTERSECT` (base and `ALL`) |
| MySQL | 9 | `col IN (<const>, <subquery>)` evaluated correctly for a `TIME` column |
| Oracle | 23ai | multi-table `UPDATE … FROM` / `DELETE … USING` |
| SQL Server | 2022 | the named `WINDOW` clause, the `<<` / `>>` bit-shift operators |
| SQL Server | 2025 | `regexp_replace`: `replaceAll` with an empty text to look for puts the replacement at every position (before it, `replace` gives the text as it is) |

### MariaDB `json_arrayagg` (aggregate-as-array / JSON array projection) requires MariaDB 10.5+

The `aggregateAsArray` projections and every JSON-array value source compile
to `json_arrayagg(...)` (usually `cast((select json_arrayagg(...) …) as char)`),
which MariaDB only ships from **10.5**. Earlier releases have no such function,
so the query fails at runtime — `ER_SP_DOES_NOT_EXIST (1305) FUNCTION
<db>.json_arrayagg does not exist` for a bare call, or `ER_PARSE_ERROR (1064)`
when a `DISTINCT` / `ORDER BY` sits inside the (unknown) function and the parser
rejects it first.

Verified: green on the `10_005_000` cell (real `mariadb:10.5`), rejected on
`10_004_000` / `oldest` (real `mariadb:10.4` / `10.3`). The library emits the
same `json_arrayagg` SQL on every `compatibilityVersion` — there is no
older-MariaDB equivalent it could switch to (`GROUP_CONCAT` builds a delimited
string, not a JSON array), so this is deliberately **not** a
`compatibilityVersion` breakpoint.

**What this means for tests** — the `aggregate-as-array*`,
`aggregate-nested-object`, `docs:aggregate-as-object-array`, `docs:metadata/personal-data-out-of-a-logged-column` and every
inline-aggregated-array test (also
`distinct: order-by-insensitive-of-a-column-of-the-select-as-aggregated-array` and
`uuid-asString-ordered-by-its-text-as-aggregated-array`, whose orderings without an
aggregated array run live in the tests of the same name without the suffix) is commented out with `// NOT-SUPPORTED: see
ENGINE_SUPPORT.md` on the MariaDB cells below 10.5 (`10_004_000` / `10_003_003` /
`oldest`) and runs live on MariaDB 10.5+ (`10_005_000` and `newest`) and the
other dialects — keyed to the engine version, not the `newest` label. Stays
`NOT-SUPPORTED` rather than `NOT-APPLICABLE` because the API is callable on
`MariaDBConnection` and MariaDB 10.5+ accepts the SQL.



### MariaDB `INSERT … RETURNING` requires MariaDB 10.5+

[MariaDB added `RETURNING` on `INSERT` in 10.5.0](https://mariadb.com/kb/en/insert/);
earlier releases reject the clause with `ER_PARSE_ERROR (1064)`. The library
emits an explicit `.returning(...)` on an INSERT as `insert … returning …` on
**every** `compatibilityVersion` (the `10_005_000` breakpoint only switches the
*implicit* last-inserted-id read between `returning id` and a `last_insert_id()`
follow-up — the user-requested explicit RETURNING is always emitted, per this
file's engine-support policy). Verified: green on `10_005_000` (real
`mariadb:10.5`), rejected on `10_004_000` / `oldest` (real `mariadb:10.4` /
`10.3`).

**Sequence-assigned primary keys are a special case.** At `compatibilityVersion
< 10_005_000` the library reads an auto-generated INSERT key back from what the
driver gives as the last inserted id, which only tracks `AUTO_INCREMENT`. For a
**sequence** primary key of one row it writes
`last_insert_id(nextval(<seq>))`, which makes the next value that id (verified on
10.3 with the `mariadb`, `mysql2` and Bun SQL drivers), but not in an insert with
an `on conflict`, whose row may be left out.

**What this means for tests** — the `insert.returning`,
`insert.execute-variants` (including the `throws-when-*` guards, which never
reach the library check because the RETURNING SQL is rejected first),
`insert.on-conflict.dynamic-set`, `insert.from-select.variants`,
`insert.multi-row` and `docs:insert` RETURNING tests are commented out with `//
NOT-SUPPORTED: see ENGINE_SUPPORT.md` on the MariaDB cells below 10.5
(`10_004_000` / `10_003_003` / `oldest`) and run live on MariaDB 10.5+
(`10_005_000` and `newest`) — keyed to the engine version, not the `newest`
label. Callable on `MariaDBConnection`, accepted by 10.5+, so `NOT-SUPPORTED`
not `NOT-APPLICABLE`.



### MariaDB `EXCEPT ALL` / `INTERSECT ALL` compound variants require MariaDB 10.5+

MariaDB added the base `EXCEPT` / `INTERSECT` set operators in 10.3 but the
**`ALL`** variants (`EXCEPT ALL`, `INTERSECT ALL`) only in **10.5**; earlier
releases reject them with `ER_PARSE_ERROR (1064)`. (`minusAll` routes through the
`EXCEPT ALL` alias, so it is the same gap.) The library emits the `ALL` form on
every `compatibilityVersion` — there is no older-compatible rewrite it switches
to.

Verified: green on `10_005_000` (real `mariadb:10.5`), rejected on `10_004_000`
/ `oldest` (real `mariadb:10.4` / `10.3`). Plain `UNION [ALL]`, `EXCEPT`,
`INTERSECT` and `MINUS` all run live on 10.4.

**What this means for tests** — the `exceptAll` / `intersectAll` / `minusAll`
cases in `select.compound*` are commented out with `// NOT-SUPPORTED: see
ENGINE_SUPPORT.md` on the MariaDB cells below 10.5 (`10_004_000` / `10_003_003` /
`oldest`) and run live on MariaDB 10.5+ (`10_005_000` and `newest`) — keyed to
the engine version, not the `newest` label. Callable + accepted by 10.5+ →
`NOT-SUPPORTED`, not `NOT-APPLICABLE`.



### MariaDB resolves a quoted built-in function name only in newer releases

`executeFunction` writes the name of the function as an identifier, quoted when
it is a reserved word: `executeFunction('mod', …)` is written `` select `mod`(?, ?) ``.
The quotes are required for a stored function whose name is a reserved word, so
the library can't drop them. MariaDB 10.5 and older resolve a quoted name
followed by `(` only to a stored function and reject the call to the built-in
`mod` with `1630 FUNCTION <schema>.mod does not exist`; MariaDB 13 calls the
built-in function. The release in between that changed it has not been
verified (no tier between 10.5 and 13).

**What this means for tests** — `execute-function-with-two-params` (which calls
the built-in `mod`) is commented out with `// NOT-SUPPORTED: see
ENGINE_SUPPORT.md` on the MariaDB cells up to 10.5 (`10_005_000` / `10_004_000`
/ `10_003_003` / `oldest`) and runs live on `newest`. MySQL calls the built-in
function on every tier.



### MariaDB CTE-on-DML (a `WITH` clause prefixing `UPDATE` / `DELETE`) requires MariaDB 12.3+

MariaDB accepts a `WITH … AS (…)` common-table-expression clause **in
front of an `UPDATE` or `DELETE`** only from **MariaDB 12.3** onward.
Every earlier release rejects the leading `WITH` at the parser with
`ER_PARSE_ERROR (1064, SQLSTATE 42000)`, pointing at the `update …` /
`delete …` keyword immediately after the CTE definition.

Verified by running the exact SQL the library emits (`with p(id, name) as
(values (1, 'renamed')) update project, p set project.name = p.name where
project.id = p.id`) against real containers:

| MariaDB | leading-`WITH` UPDATE / DELETE |
|---|---|
| 10.5 · 10.6 · 11.4 · 11.8 · 12.0 · 12.1 · 12.2 | **rejected** (`ER_PARSE_ERROR`) |
| **12.3.2** and later (the matrix's `newest` image is `mariadb:13.0`) | **accepted** |

So with a `compatibilityVersion` below 12.3 the library writes each `with` of an
update or a delete as a derived table where it is used (`update project, (select
? as id, ? as name union all select ?, ?) as p set …`), as it does with every
`with` on MySQL before 8.0. Only a recursive `with` is rejected there
(`UNSUPPORTED_QUERY`). The default `compatibilityVersion` writes the `with`, so a
connection to an earlier version must say its own.



### MariaDB UPDATE ... RETURNING requires MariaDB 13.0.1+

[MariaDB added `UPDATE ... RETURNING` (and the matching `OLD_VALUE(col)` helper) in MariaDB 13.0.1](https://jira.mariadb.org/browse/MDEV-5092)
(GA in 13.0.2). The library tracks that via the `>= 13_000_001`
`compatibilityVersion` breakpoint documented in
[`docs/databases/mariadb/index.md`](../docs/databases/mariadb/index.md);
at `newest` (the default `Number.POSITIVE_INFINITY`) the
`MariaDBSqlBuilder` emits the new syntax, including
`returning old_value(col)` for `tTable.oldValues()` references.

**What this means for tests** — the `newest` cells run against MariaDB 13.0
(`ENGINE_IMAGES.mariadb.newest`), so single-table `UPDATE ... RETURNING`
tests are live there. The older tiers (`10_005_000`, `10_004_000`,
`10_003_003`, `oldest`) keep them commented out with `// NOT-SUPPORTED: see
ENGINE_SUPPORT.md`: their own engines predate 13.0.1 and reject every
`UPDATE ... RETURNING` with `ER_PARSE_ERROR (1064)`. Two cases stay
commented at `newest` too — the next two sections.

### MariaDB `OLD_VALUE(col)` only works as a bare RETURNING item (MDEV-40126)

On MariaDB 13.0.2, `OLD_VALUE(col)` returns the pre-update value only when it
is a RETURNING item of its own. Inside an expression it is broken
([MDEV-40126](https://jira.mariadb.org/browse/MDEV-40126), open), verified
against a real 13.0.2 container:

- inside a function — `col in (old_value(col))`, `concat(old_value(col), …)`,
  `coalesce(old_value(col), …)`, `ifnull(…, old_value(col))` — it silently
  returns the **post**-update value;
- as an operand of an operator — `col = old_value(col)`, `old_value(col) + 0`,
  `between`, `case when old_value(col) …` — it is a syntax error
  (`ER_PARSE_ERROR 1064`).

So the library rejects (`UNSUPPORTED_QUERY`) a value of the returning computed
with the old value of a column the set assigns, and such an old value that its type
adapter converts (`transformProjection`) or of a custom boolean; the old value of a column the
set doesn't assign is also the new one, so it is written. The `newest` tests
that use an old value inside an expression stay `NOT-SUPPORTED` with a marker
citing MDEV-40126.

### MySQL and MariaDB before 10.5 can't read the row before in an `on duplicate key update`

MySQL and MariaDB compute the assignments of an `on duplicate key update` from
left to right, each one reading what an earlier one wrote. The library reorders
them when that is enough; when they read each other (a swap), the value the row
had must be read with a subquery over a derived table of the table, and only
MariaDB 10.5+ accepts it there (measured on 10.5.29 and 13.0.2, with a
returning too). MySQL rejects it (1093 `You can't specify target table … for
update in FROM clause` on 8.0+, 1054 `Unknown column 'project.id'` on 5.7), and
MariaDB 10.4 and 10.3 too (1054). No other emission gives the rows of the other
databases, so such an insert is refused with `UNSUPPORTED_QUERY` there. The
tests are `insert.on-conflict-set-reads-the-row-before` →
`an-on-conflict-update-that-swaps-two-columns-swaps-them` (the refusal in the
MySQL cells and in the MariaDB cells below 10.5).

### MariaDB returns in RETURNING only the rows an UPDATE changes

An `UPDATE … RETURNING` returns only the rows whose values change: a row the
`where` matches whose new values are the ones it already had isn't returned. In
`update t set price = 2.00 where id in (1, 2) returning id` with the row 2 already
at `2.00`, MariaDB returns the row 1 alone; PostgreSQL, Oracle, SQL Server and
SQLite return both (measured on MariaDB 13.0.2 with SQL written by hand in the
client and with the mariadb driver, with `foundRows` on and off; by hand, the same
on 13.1.1-rc and on the development build 13.1.2, so no release changes it yet). No SQL makes
MariaDB return the unchanged rows, and reading them would need another query, so
the library leaves it as MariaDB gives it: `executeUpdateOne` gives `NO_RESULT`
and `executeUpdateMany` misses the row. The test is `update.returning` →
`update-returning-a-row-the-update-leaves-as-it-was`, whose expected rows on the
MariaDB cells are only the changed one.

### MariaDB drops the rows of RETURNING when the set reads the updated table through a derived table

An `UPDATE … RETURNING` whose set has a subquery over a derived table of the
same table, like `set name = (select x.slug from (select id, slug from project)
as x where x.id = project.id) … returning name`, runs and changes the row, but
MariaDB answers with an OK packet instead of the rows of the returning
(measured on 13.0.2); a subquery over another table, or over the table without a
derived table, keeps them. That is the form the library writes for a set whose
assignments read each other on MariaDB (they are computed from left to right),
so with a returning such an update is refused with `UNSUPPORTED_QUERY`; with
`useSimultaneousAssignment` (a session with `SIMULTANEOUS_ASSIGNMENT`) the set is
written as it is and the returning works. The tests are
`update.set-reads-the-row-before-the-update` →
`a-set-that-swaps-two-columns-returns-them-swapped` (the refusal, on the MariaDB
cells) and `config.simultaneous-assignment` (the flag).

### MariaDB rejects RETURNING on multi-table DML (verified against 13.0.2)

Separate from the version gate above, the `mariadb` SqlBuilder emits a
DML shape that MariaDB rejects independent of the RETURNING version gate.
Verified by running the emitted SQL against a real MariaDB 13.0.2
container:

- **RETURNING on a multi-table UPDATE / DELETE** — `UPDATE a, b SET ...
  RETURNING ...` is rejected with `ER_NOT_SUPPORTED_YET (1235)` ("RETURNING
  for multi-table UPDATE") and `DELETE ... USING a, b ... RETURNING ...` with
  `ER_PARSE_ERROR` at `returning`, even though single-table
  `DELETE ... RETURNING` works (it has shipped since MariaDB 10.0.5) and
  single-table `UPDATE ... RETURNING` works from 13.0.1+. The multi-table RETURNING form is not accepted on any
  current MariaDB. Affects `update.from.variants`,
  `update.allow-when.from-and-joins`, `delete.using.variants` and
  `delete.allow-when.using-and-joins`.

This stays `NOT-SUPPORTED` rather than `NOT-APPLICABLE` because the
library emits the SQL (no type-level narrowing) and a future MariaDB
release could accept this shape. Re-probe against the real engine before
reactivating.



### MariaDB doesn't see a column of the outer query inside a derived table

A derived table (a select in the `from`) can't refer to a column of the
query around it: measured on MariaDB 13.0.2 and 10.5.29,

```sql
select id, (select json_arrayagg(date_format(_array_1_.result, '%m/%Y'))
            from (select distinct work_date as result from issue_worklog
                  where issue_worklog.issue_id = issue.id) as _array_1_) as months
from issue where id = 1
```

fails with error 1054 (`Unknown column 'issue.id' in 'WHERE'`, `… in 'where
clause'` on 10.5), while the same query without the correlation runs, and
PostgreSQL 18 and SQLite 3.51 run both. So for a value whose
projection compares as `'none'` (`comparison` of `transformProjection`), the library doesn't write the distinct of
`aggregateAsArrayDistinct` / `aggregateAsArrayOfOneColumnDistinct` over a
select of the distinct values on MariaDB (it does on PostgreSQL and SQLite):
the distinct stays inside `json_arrayagg` and compares the converted texts.
The MariaDB cells of
`select.type-adapter.transform-projection-aggregated-array` assert that form
and its rows (`the-distinct-of-an-aggregate-function-alone-compares-the-values`,
`…-of-objects-alone-…`, `the-distinct-of-a-correlated-aggregate-function-…`).
Re-probe the correlated query before changing it.

### A select whose having reads a column of the select inside a select, correlated with an outer query, on MariaDB and MySQL before 8.0.14

A select whose having refers to its columns (`having(columns => …)`) and reads one of them inside a select is written
over a derived table with its groups, and its having is the where over it (`src/sqlBuilders/GROUPING.md`, "The having over
a derived table"). When that select is itself correlated with an outer query
(`subSelectUsing(tProject).from(tIssue).where(tIssue.projectId.equals(tProject.id))`), the derived table refers to the
outer query, and MariaDB (10.3, 10.4, 10.5, 13.0, run with the tests) and MySQL 5.7 (raw SQL; 8.0 and 26.10 run it)
don't see the outer query from a derived table:

```sql
select id as id from project where exists(select _grouped_1_.status as status, _grouped_1_.total as total
from (select status as status, count(*) as total from issue where project_id = project.id group by status) as _grouped_1_
where _grouped_1_.total = ifnull((select _grouped_1_.total + ? as result from project where id = ?), ?)) order by id
-- Unknown column 'project.id' in 'WHERE' (1054)
```

An error of the engine, never other rows; MySQL 8.0.14 and later, and the other databases, run it. The tests
`having-a-count-all-inside-a-select-of-the-having-of-a-correlated-select` and
`having-an-aggregate-fragment-without-columns-inside-a-select-of-the-having-of-a-correlated-select` of
`select.having-with-a-select` are commented out under `// NOT-SUPPORTED` in the MariaDB cells and `mysql/oldest`.

### MySQL 5.7: recursive CTEs and the `VALUES` row constructor are refused (`compatibilityVersion < 8_000_000`)

At `compatibilityVersion < 8_000_000` (targeting MySQL 5.x) the builder enters "MySql
compatibility mode": a `WITH` clause is inlined into the `FROM` rather than emitted, and
two constructs it cannot express on that version are refused outright with a
`TsSqlProcessingError { reason: 'UNSUPPORTED_QUERY' }` at query-build time:

- **Recursive queries** (recursive `WITH`) — added in MySQL **8.0.1**; MySQL 5.7 has no
  recursive CTE and no equivalent, so the builder throws rather than emit invalid SQL.
- **`VALUES` row constructors** (a `Values` source used as a derived table) — the
  `VALUES ROW(...), ...` table constructor arrived in MySQL **8.0.19**; below it the
  builder throws.

The throw is by design and documented on the MySQL configuration page. It is
`NOT-SUPPORTED` all the same: the target version simply cannot run the query, which is
the same outcome as the server rejecting the SQL — the library merely reports it earlier
and more clearly. Not `NOT-APPLICABLE`, because the API is callable and every
MySQL 8.0.1+ / 8.0.19+ engine accepts the query the newer cells emit.

Verified against real `mysql:5.7`: the `cte.recursive-*`, `docs.recursive-select`,
`with-values*` and the recursive-projection cases in `customize-query.select` /
`select.aggregate-as-array-inline-wrapped` throw on `oldest`; all run live on `8_000_000`
/ `newest`.

**What this means for tests** — those cases are commented out with
`// NOT-SUPPORTED: see ENGINE_SUPPORT.md` on the MySQL `oldest` cell and run live on every
other MySQL cell (identical snapshot on 8.0+).

A third case follows from the inlined `WITH`: a table customization
(`createTableOrViewCustomization`) of a `with` whose fragment reads it inside a select of its
own (`(select * from ${table} where …) ${alias}`) writes the inlined select there with no
alias, and MySQL 5.7 rejects it with 1248 `Every derived table must have its own alias`.
Verified against real `mysql:5.7`: the `cte-customized-then-*` tests of
`cte.aliased-and-left-join` fail so on `oldest` and run live on `8_000_000` / `newest`.



### MySQL 5.7 does not record the running transaction's isolation level by default

MySQL 8.0+ reports the isolation level of the running transaction in
`performance_schema.events_transactions_current`, which is what the
`*-is-active-on-the-database` tests of `transaction.isolation-level.test.ts`
read. MySQL 5.7 ships that transaction instrumentation disabled (the
query returns no row), so the tests are commented out on the
`mysql/oldest` cells and run on every MySQL 8.0+ cell.

### MySQL accepts a date and time literal with an offset from MySQL 8.0.19

A `DATETIME` or `TIMESTAMP` value written with an offset
(`'2024-01-15 02:30:15+09:00'`) is accepted from MySQL 8.0.19, which converts it
to the session zone. MySQL 5.7 rejects it with `Incorrect DATETIME value`.

**Tests:** `select.date-ops.test.ts` —
`getTime-is-the-instant-for-each-temporal-type-of-the-engine` and
`getDay-is-the-day-of-the-instant-in-utc` are commented out with
`// NOT-SUPPORTED:` in the `mysql/oldest/*` cells.

### MySQL window functions and the named `WINDOW` clause require MySQL 8.0.2+

Window functions (`OVER (...)`) and the named `WINDOW` clause (which
`customizeQuery.customWindow` emits as `window <name> as (…)`) arrived in MySQL **8.0.2**;
MySQL 5.7 rejects both with `ER_PARSE_ERROR (1064)`. The library emits them on every
`compatibilityVersion`.

Verified against real `mysql:5.7`: `select count(*) over (partition by 1) from (select 1)
t` → 1064; the `customize-query.select` / `customize-query.compound` /
`select.has-aggregation.customize-query` window cases run live on every cell whose engine
is MySQL 8.0.2+ (all tiers except `oldest`, which is 5.7).

**What this means for tests** — those cases are commented out with
`// NOT-SUPPORTED: see ENGINE_SUPPORT.md` on any cell whose engine is below MySQL 8.0.2
(today only the 5.7 `oldest` cell) and run live on the rest. Keyed to the real engine
version, not the `newest` label — when a newer tier is added and `newest` moves, every
cell at or above 8.0.2 keeps running them live.



### MySQL case-insensitive replace emits `regexp_replace`, which requires MySQL 8.0.4+

`replaceAllInsensitive` (and the collation-driven replace paths) emit `regexp_replace`,
added in MySQL **8.0.4**. MySQL 5.7 has no such function and rejects the call with
`ER_SP_DOES_NOT_EXIST (1305)` (`FUNCTION <db>.regexp_replace does not exist`). The library
emits it on every `compatibilityVersion`.

Verified against real `mysql:5.7`: the `select.collation` and `update.set-if`
regexp_replace cases fail with 1305; they run live on every MySQL 8.0.4+ engine.

**What this means for tests** — those cases are commented out with
`// NOT-SUPPORTED: see ENGINE_SUPPORT.md` on any cell whose engine is below MySQL
8.0.4 (today only the 5.7 `oldest` cell) and run live on the rest — keyed to the
real engine version, not the `newest` label.



### MySQL `aggregateAsArray` (JSON array projection) requires MySQL 8.0.14+

`aggregateAsArray` emits `json_arrayagg(...)` over a correlated derived table (e.g.
`(select json_arrayagg(_array_1_.result) from (select … where fk = outer.id …) as _array_1_)`).
`json_arrayagg` itself exists on 5.7 (a plain correlated `json_arrayagg` runs on 5.7.44); what
needs MySQL **8.0.14** is the derived table that references an outer column: "Prior to MySQL
8.0.14, a derived table cannot contain outer references" (MySQL reference manual, Derived
Tables). MySQL 5.7 rejects the query with `ER_BAD_FIELD_ERROR (1054)` (`Unknown column '…' in
'where clause'`). There is no `group_concat`-based form the builder falls back to.

Verified against real `mysql:5.7` (5.7.44): the inline aggregate-as-array queries fail with
1054; they run live on every MySQL 8.0.14+ engine (8.0.46, 8.4.13, 26.10.0 measured).

**What this means for tests** — the affected cases in
`select.aggregate-as-array-inline-wrapped`, `docs.aggregate-as-object-array`,
`select.compound`, `select.runtime-value-coverage`, the ordered aggregated array of
`config.type-adapter.transform-projection-decoded`, the inline array ordered by a double of
`select.aggregate-as-array.value-type-coverage` →
`aggregate-of-object-with-double-as-inline-array-ordered-by-the-double` and the aggregated
arrays of `select.value-source.uuid-cast` → `uuid-asString-ordered-by-its-text-as-aggregated-array`
are commented out with
`// NOT-SUPPORTED: see ENGINE_SUPPORT.md` on any cell whose engine is below MySQL
8.0.14 (today only the 5.7 `oldest` cell) and run live on the rest — keyed to the
real engine version, not the `newest` label. A correlated CTE (`subSelectUsing(...)…forUseInQueryAs`)
is written on 5.7 as a derived table with the same outer reference, so
`cte.aliased-and-left-join` → `correlated-cte-is-declared-inside-the-in-subquery` is commented
out the same way on the 5.7 cell (1054 `Unknown column 'project.id' in 'where clause'`).



### MySQL before 26 writes a `TIME` of 100 hours or more wrongly in JSON

MySQL's `TIME` is a duration, from `-838:59:59` to `838:59:59`, not only a time of day. Read as
a column it comes back right (`100:00:00`), but written into JSON on 5.7.44, 8.0.46 and
8.4.13 the hours are wrong: `json_array(time '-838:59:59')` gives `"-06:59:59.000000"`,
`time '100:00:00'` gives `"04:00:00…"`, and in 8.0 `json_arrayagg` gave `"-630:59:59.000000"`.
26.10.0 and MariaDB are right. Measured 2026-11-10 with the `mysql` client on each image.

**What this means** — the library's `localTime` is a time of day: a stored `100:00:00` is
rejected when read (`INVALID_VALUE_RECEIVED_FROM_DATABASE`, hours above 23), so no library
data type carries such a value. Only a type of the user over a `TIME` used as a duration would meet
it, inside an aggregated array on MySQL before 26. No test covers it.

### MySQL 8.0 doesn't find a `TIME` in a prepared `in` list of several values

On MySQL 8.0.46, a prepared statement (the binary protocol) whose `in` list has several
values sent as text doesn't find a row of a `TIME` column: `t in (?, ?)` with
`'09:15:30.123'` and `'10:00:00.000'` finds nothing, where `t = ?`, `t in (?)` (one value,
which MySQL turns into `=`), `t in (cast(? as time(3)))`, the same list as literals, and the
same query through the text protocol find it. 26.10.0 and 5.7.44 find it. Measured
2026-11-14 with mysql2's `execute` against `query`, and with Bun SQL.

**What the library does** — of the runners of MySQL only `BunSqlMySqlQueryRunner`
prepares its statements. With a `compatibilityVersion` of MySQL 8 (from 8.0 and
below 9) a list of several times is written as `(t = ? or t = ?)`, and a `notIn`
as `(t <> ? and t <> ?)`, with every runner: it solves the next section too.

### MySQL `EXCEPT` / `INTERSECT` compound operators require MySQL 8.0.31+

MySQL added `EXCEPT` and `INTERSECT` (base and the `ALL` variants) in **8.0.31**; MySQL
5.7 rejects every form with `ER_PARSE_ERROR (1064)`. (`minus` / `minusAll` route through
the `EXCEPT` aliases, so they are the same gap.) The library emits the operator on every
`compatibilityVersion` — there is no older-compatible rewrite (a `NOT IN` / `NOT EXISTS`
emulation) it switches to. Plain `UNION [ALL]` is unaffected (5.7 supports it).

Verified: `(select 1) except (select 2)` and `(select 1) intersect (select 2)` → 1064 on
real `mysql:5.7`; the same SQL runs live on every MySQL 8.0.31+ engine.

**What this means for tests** — the `except*` / `intersect*` / `minus*` cases in
`select.compound*` and `customize-query.compound` are commented out with
`// NOT-SUPPORTED: see ENGINE_SUPPORT.md` on any cell whose engine is below MySQL
8.0.31 (today only the 5.7 `oldest` cell) and run live on the rest — keyed to the
real engine version, not the `newest` label.



### MySQL 8.0 drops the constant operand in `col IN (<const>, <subquery>)` for a TIME column

Verified against a real `mysql:8.0` (8.0.46) container: a `TIME` column compared
with `col IN (<time-const>, (<subquery returning TIME>))` **excludes** the row that
matches the constant when the list also contains a subquery — the constant operand
is effectively dropped:

```
started_at = '09:15:00'                                     -> matches worklog 1
started_at IN ('09:15:00','10:30:00')                       -> 1,3
started_at IN ('09:15:00', (SELECT ... WHERE id=3))         -> 3        (1 lost!)
started_at IN (CAST('09:15:00' AS TIME), (SELECT ...))      -> 3        (not a coercion issue)
started_at = '09:15:00' OR started_at = (SELECT ...)        -> 1,3      (OR form is fine)
```

Only the `TIME` type is affected (the `int` / `string` / `localDate` /
`localDateTime` / `custom*` variants of the same `inN(const, subquery)` test all
pass); it is a server-side type-aggregation quirk in MySQL 8.0's evaluation of
`IN(...)` when the list mixes a constant with a subquery. **MySQL 9 evaluates it
correctly** (the `newest` cell — `mysql:9` when verified, `mysql:26.10` today — returns both rows).

The library writes such a list comparing element by element, as in the section
above, with a `compatibilityVersion` of MySQL 8.



### MySQL 8.0 evaluates `time IN (?, ?)` wrongly in a prepared statement (Bun SQL)

A second TIME quirk of MySQL 8.0, specific to **server-side prepared
statements**: `time_col IN (?, ?)` with two or more placeholders matches no row,
while `= ?`, `IN (?)` and `IN (cast(? as time), …)` work. Verified on 8.0.46 —
`mysql2.execute()` returns 0 where `mysql2.query()` returns 1 — and correct on
26.10. The `mysql2` connector is not affected (text protocol); **Bun SQL always
prepares the statement**. With a `compatibilityVersion` of MySQL 8 the library
compares such a list element by element (the section on the `TIME` in a prepared
`in` list), so `localTime-in-n-multi-const` and `ownLocalTime-in-array-in-n` run
live in every cell.


### Oracle counts the dates before 15 October 1582 in the Julian calendar

Verified against Oracle 21 (`gvenzl/oracle-xe:21`) and 23 (`gvenzl/oracle-free:23`):

```
date '1582-10-15' - date '1582-10-04'                -> 1        (JavaScript: 11)
date '1970-01-01' - date '0999-01-14'                -> 354632   (JavaScript: 354637)
to_char(date '0999-01-14', 'Dy')                     -> Sat      (JavaScript getUTCDay: 1, Monday)
to_char(date '1600-01-14', 'Dy')                     -> Fri      (JavaScript: 5, Friday)
to_date('1582-10-10', 'YYYY-MM-DD')                  -> 15-OCT-82 (the day doesn't exist)
```

A JavaScript `Date` uses the proleptic Gregorian calendar. The digits the library sends
and reads before 1582 are the same on both sides; what differs is what Oracle computes
from them: `getDay()` and `getTime()` of a date before 15 October 1582 (5 days off in
year 999). The library writes the same SQL as for any other date; a Gregorian-aware
emission would make every `getDay()` / `getTime()` worse for a range few schemas hold.

**What this means for tests** — the `read getters` and `send getters` cases of
`getDay` and `getTime` for the `0999-01-14` values in
`test/environments/oracle/LocalTemporalValuesInAnyZone.test.ts` are declared as this engine
limit (`oracleLimitOf`). Documented for users in
`docs/databases/oracle/index.md` ("Dates before 1582").

### Oracle multi-table `UPDATE … FROM` / `DELETE … USING` requires Oracle Database 23ai

Oracle added the ANSI `UPDATE … FROM` and `DELETE … USING` forms in
[Oracle Database 23ai](https://docs.oracle.com/en/database/oracle/oracle-database/23/sqlrf/UPDATE.html);
earlier releases reject the `FROM` / `USING` keyword at the parser with
`ORA-00933: SQL command not properly ended`. The methods
`connection.update(t).from(...)` and `connection.deleteFrom(t).using(...)`
(including a `.innerJoin` / `.leftJoin` chained *after* `from` / `using`)
are exposed on `OracleConnection` for **all** versions and documented as
requiring 23ai on the [update](../docs/queries/update.md) /
[delete](../docs/queries/delete.md) pages.

With a `compatibilityVersion` below 23 the library writes the delete as `delete
from t where rowid in (select t.rowid from t, … where …)` and the update as a
`merge` of the table with the select of its rows and of the values that read the
tables (`merge into t using (select t.rowid as _rowid_, <value> as _value_1_ from t, …
where …) _merge_1_ on (t.rowid = _merge_1_._rowid_) when matched then update set …`),
verified on 21c and 26ai: two rows for the same one are ORA-30926, as in 23ai.

**What this means for tests** — at the `oracle/oldest` cell
(`compatibilityVersion 21_000_000`) the tests with a `returning` over them are
commented out with `// NOT-SUPPORTED`: a merge has no returning in 21c, and the
one of a delete reads only its table.

This stays `NOT-SUPPORTED` rather than `NOT-APPLICABLE` because the
methods are callable on `OracleConnection` (no type-level narrowing) and
23ai accepts the SQL — only the older engine rejects it. That is distinct
from the direct `UPDATE … JOIN` / `DELETE … JOIN` grammar Oracle lacks in
**every** version, which IS typed `never` on the Oracle update/delete
surface and is marked `NOT-APPLICABLE` with a paired `types.negative/`
assertion.



### SQL Server named `WINDOW` clause requires SQL Server 2022+

The `customizeQuery` `customWindow` extension emits a named window definition —
`… window <name> as (<spec>) …` referenced by `over <name>`. Named windows are
standard SQL (PostgreSQL, MySQL 8+, MariaDB 10.2+); SQL Server added them in
**2022**. SQL Server 2019 has no `WINDOW` clause and rejects the keyword with
`Incorrect syntax near 'window'` — or, when the clause precedes an
`ORDER BY … OFFSET … FETCH`, a cascading `Incorrect syntax near '<window name>'`
/ `Invalid usage of the option next in the FETCH statement`. Verified against
real `mcr.microsoft.com/mssql/server:2019-latest`.

The library emits the named-window form on every `compatibilityVersion` (valid on
SQL Server 2022+ and every other dialect with named windows). Stays
`NOT-SUPPORTED` rather than `NOT-APPLICABLE` because `customWindow` is callable
and SQL Server 2022+ accepts it. Affects the `customWindow` / projection-hook
cases in `customize-query.select`, `customize-query.compound`,
`cte.recursive-union-variants` and `select.has-aggregation.customize-query` —
commented out with `// NOT-SUPPORTED: see ENGINE_SUPPORT.md` on any cell whose
engine is below SQL Server 2022 (today only the real-2019 `oldest` cell) and live
everywhere else. Keyed to the real engine version, not the `oldest`/`newest` label.



### SQL Server `<<` / `>>` bit-shift operators require SQL Server 2022+

SQL Server added the `<<` (left) and `>>` (right) bit-shift operators in **2022**;
2019 has neither and rejects `a << b` with `Incorrect syntax near '<'` (verified
against real 2019: `select 5 << 2` → syntax error). The `intLeftShift` domain
fragment (a `buildFragmentWithArgs` template in
`test/db/sqlserver/domain/connection.ts`) emits `<<`, so the two
`fragments.with-args` tests that exercise it are commented out with `//
NOT-SUPPORTED: see ENGINE_SUPPORT.md` on the `sqlserver/oldest` cell (real 2019)
and run live on 2022 / 2025. The operator is version-specific, not a library
defect; a portable pre-2022 form (`x * power(2, n)`) exists, but the fragment
deliberately demonstrates the native operator.

### SQL Server rejects a subquery inside an aggregate function

An aggregate function can't take an expression with a subquery: an
`aggregateAsArray` whose element is an inline query value
(`forUseAsInlineQueryValue`), written as `json_arrayagg(json_object(…, 'x':
(select … ))))`, fails with error 130 (`Cannot perform an aggregate function on
an expression containing an aggregate or a subquery`), measured on SQL Server
2025. The same elements in an inline aggregated array
(`forUseAsInlineAggregatedArrayValue`) run, because that one is a `for json
path` select and not an aggregate. The test
`select.aggregate-as-array.value-type-coverage` →
`aggregate-of-object-with-custom-booleans-of-inline-subqueries` is commented out
with `// NOT-SUPPORTED` in the SQL Server cells, and runs live on the other
databases.

### SQL Server rejects an aggregate in the recursive part of a recursive `with`

The recursive part of a recursive `with` can't hold an aggregate: an `afterQuery`
of a recursive select used as a `with`, written at the end of its recursive part,
that reads `(select count(*) … from other_cte) > 0` fails with error 467 (`GROUP
BY, HAVING, or aggregate functions are not allowed in the recursive part of a
recursive common table expression`), measured on SQL Server 2025. An `exists` in
that place is written as a value, not a condition, and fails too. The test
`customize-query.select` →
`customize-recursive-select-after-query-reads-a-cte-as-cte` is commented out with
`// NOT-SUPPORTED` in the SQL Server cells, and runs live on the other databases.



# 3. Driver and build boundaries

The engine supports it; the **connector** in this cell does not. This is
within-dialect divergence, so the same test typically runs live on a
sibling connector of the same database — which is exactly what makes it a
driver boundary and not a dialect one.

## `tedious` rejects a bare `NULL` bound as a own-typed parameter

The `mssql` driver (tedious) resolves a parameter's TDS type from the bound
**value**. For an explicit `null` on an enum / EqualableType / ComparableType
column there is no value to read the type from, so the bind fails with
`EPARAM` (*"Validation failed for parameter … not implemented"*) before the
statement reaches SQL Server. Omitting the column instead (so the engine
stores its `NULL`) works, and that outcome is what
`insert-optional-own-type-columns-omitted` validates; only the
**explicit-null bind** is unsupported. `insert-optional-own-type-columns-set-to-null`
in `sqlserver/*/mssql/insert.optional-own-type-columns.test.ts` is therefore
commented out with `// NOT-SUPPORTED:` (full canonical body preserved).

## MariaDB discards placeholder values in a prepared `VALUES (...)` table constructor (Bun SQL)

MariaDB silently drops the bound values of placeholders that sit inside a
`VALUES (...)` table constructor of a **server-side prepared statement**
([MDEV-33477](https://jira.mariadb.org/browse/MDEV-33477), open; reproduced on
MariaDB 10.5, 12.3 and 13.0 with `mysql2.execute()` and `mariadb.execute()` too).
A select over it reads empty strings, an insert-from-select is refused (`Incorrect
integer value: ''`), an update / delete through it touches nothing. The `mariadb`
connector is not affected (it sends the query through the text protocol with the
values interpolated), nor MySQL, where the library emits `VALUES ROW(...)`; **Bun
SQL always prepares the statement**. So through `BunSqlMySqlQueryRunner`
(`losesTheParamsOfValues` of the query runner) a [`Values`](../docs/configuration/mapping.md#mapping-constant-values-as-view)
source is written on MariaDB with a select for each row, which keeps them:
`with v(a, b) as (select ?, ? union all select ?, ?)`.

Verified through Bun SQL on 13.0.2. On MariaDB 10.5 and earlier a null parameter is
`binary` (the next section), and one in any row makes the texts of its column arrive
as bytes padded with zeros, so a null is written there as the literal `null`
(`select ?, null union all select ?, ?`; verified on 10.3, 10.4, 10.5 and 13.0).

## MariaDB 10.5 and earlier and MySQL 5.7 type a prepared statement's parameters as `binary` (Bun SQL)

On MariaDB 10.5 and earlier, a parameter of a **server-side prepared statement**
has the `binary` character set (verified against `mariadb:10.5`; 12.3 and 13.0
type it as the connection's character set). So `? collate utf8mb4_bin` is
rejected (`COLLATION 'utf8mb4_bin' is not valid for CHARACTER SET 'binary'`), and
an expression built only from parameters — `coalesce(?, ?)` — comes back as
bytes, which the library refuses as a string (`INVALID_VALUE_RECEIVED_FROM_DATABASE`).
The `mariadb` connector is not affected (text protocol); **Bun SQL always
prepares the statement**.

The collation tests, the parameter-only fragment tests and the text of a uuid compared
insensitively with a collation (`select.value-source.uuid-cast` →
`uuid-asString-equalsInsensitive-with-a-text-that-is-not-a-uuid-and-a-collation`, which writes
`… = ? collate utf8mb4_general_ci`) that hit this are therefore commented out with `// NOT-SUPPORTED:` in the `bun_sql_mysql` cells of
the tiers whose engine is 10.5 or earlier (`10_005_000`, `10_004_000`,
`10_003_003`, `oldest`) and run live on `newest` and on the `mariadb` connector.
Verified with `--docker-version closest`.

MySQL 5.7 behaves the same way (verified against `mysql:5.7`, which also returns a
`nullif(?, ?)` over date parameters as bytes): the same collation, parameter-only
fragment and `temporal/*-null-if-value*` tests are commented out in
`mysql/oldest/bun_sql_mysql` and run live on `mysql2` and on the MySQL 8.0+ tiers.

## MySQL 8.0 and later keep the column's scale in `round(x, ?)` of a prepared statement (Bun SQL)

In a **server-side prepared statement**, MySQL 8.0 and later fix the type of
`round(decimal_column, ?)` when they prepare it, without the number of decimals
of the parameter: the result keeps the scale of the column (`round(amount, ?)`
with 4 over a `decimal(30,10)` gives `12345678901234567890.1235000000`). The text
protocol, and a literal number of decimals, give the scale of the rounding
(`…1235`), and so does MySQL 5.7 even when prepared (verified on 5.7.44, 8.0.46
and 26.10.0 with `mysql2` `query` and `execute`, and Bun SQL). It is the same
number with another text: a `DecimalsType` or `stringDecimal` read through Bun
SQL has the trailing zeros. The `mysql2` connector is not affected; **Bun SQL
always prepares the statement**.

`abs-ceil-floor-round-and-modulo-keep-every-digit` in `select.own-decimal` and
`select.string-decimal` expects the scale of the column in the `bun_sql_mysql`
cells of MySQL 8.0 and later. The `oldest` cell (MySQL 5.7) expects the scale of
the rounding on its own engine (`--docker-version closest`) and the scale of the
column on the newest image, which a run without that flag uses.

## PGlite's ICU doesn't fold case with a nondeterministic collation

PGlite creates an ICU collation with `deterministic = false`, but its build of ICU doesn't apply the strength of the
locale: with the `case_insensitive` collation of the domain (`und-u-ks-level2`), `('ABC' collate "case_insensitive") =
'abc'` is `false`, where PostgreSQL folds the case and gives `true` (the `pg` cells assert it). Verified on PGlite 0.5.11
(PostgreSQL 18.6), with literals and with the parameters the library sends. The library writes the same SQL on every
PostgreSQL connector, and only another build of PGlite would close it. `collate forces case-insensitive equality` in
`select.collation` is therefore commented out with `// NOT-SUPPORTED:` in the `postgres/*/pglite` cells, and
`replaceAllInsensitive honours insensitiveCollation` (the `replace` of PostgreSQL 18 with that collation) in
`postgres/newest/pglite`; both run live on the other PostgreSQL connectors.

### Oracle rejects a cycle in a recursive `with` even with a limit on the depth

When the rows of a recursive `with` form a cycle, Oracle answers `ORA-32044: cycle detected while executing recursive WITH query`, also when a condition on a level column would end the walk (verified on the `newest` and `oldest` images). PostgreSQL, MySQL, MariaDB, SQLite and SQL Server follow the cycle until the condition stops it. On Oracle, `connectByNoCycle` is the way to walk data with a cycle. The test `docs:recursive-select/depth-limit` is commented out with `// NOT-SUPPORTED:` on the Oracle cells.

### `libraryFunctions`'s UDF cannot be registered on Bun SQL

`libraryFunctions` lets a SQLite connection route
`replaceAllInsensitive` through a case-folding user-defined function (`tsq_ci_replace`).
Registering that UDF needs a driver-level user-defined-function API. **better-sqlite3**,
**bun:sqlite** (`Database.function`, Bun 1.4+), **node:sqlite** and **sqlite-wasm**
expose one and run the test live; Bun SQL's sqlite adapter (no UDF API, and it does not
expose the `bun:sqlite` `Database` it opens) does not, so
`tsq_ci_replace` cannot be registered there. This is **within-dialect divergence** across SQLite runners, so it is a
per-runner boundary, not a dialect frontier — and only that driver growing a
UDF-registration API would close it. The `libraryFunctions` test is
commented with `// NOT-SUPPORTED:` (full canonical body preserved) on `bun_sql_sqlite`
and runs live on the other SQLite runners.

*(Judgement note for a future maintainer: the `uuid_str`/`uuid_blob`
platform-dependent case is `NOT-APPLICABLE`; the difference here is that the
UDF is the **library's own** and four sibling SQLite runners register it, so the
boundary is the driver rather than the dialect. Worth a second look if the taxonomy
line moves.)*



### Reading an integer beyond 2^53: exact, or a loud error on the native SQLite drivers

An integer beyond `Number.MAX_SAFE_INTEGER` (`9_007_199_254_740_991`) is read
exactly on every connector except the native SQLite drivers in their default
mode. Where a driver still hands it over rounded, the library doesn't accept it
silently: the integer arms of `transformValueFromDB` (`int`, `bigint`) reject a
`number` outside the safe-integer range with
`PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE` rather than return a clean,
**wrong** value. So every connector either returns the exact integer or throws.

**Exact by the query runner.** The runners ask the driver for the value without
loss on every query, whatever the user configured on the driver (see
[`CONTRACT.md` § 3.1](../src/queryRunners/CONTRACT.md#31-per-runner-what-it-sets-per-query-and-what-it-delivers)):

| connector | how the value arrives |
|---|---|
| `pg`, `postgres`, `pglite`, `bun_sql_postgres` | an `int8` exact: as its text on `pg`, as each driver gives it on the others |
| `mysql2` | a `BIGINT` as its text: the runner sets `supportBigNumbers` and `bigNumberStrings` |
| `mariadb` | a `BIGINT` as a `bigint`: the runner sets `bigIntAsNumber: false` |
| `bun_sql_mysql` | a `BIGINT` exact, as Bun SQL gives it (its text on MySQL) |
| `mssql` | a `BIGINT` as its text (tedious) |
| `oracledb` | a column whose SQL data type is an integer wider than a number, as its text: the runner's `fetchTypeHandler` reads it by the SQL data type requested for the column (the one of its type, or the one a type adapter requests in `transformProjection`); an integer whose SQL data type fits in a number, like an `int` or a type of the user that doesn't say 8 bytes, is fetched as a `number`, so a value beyond 2^53 there raises `PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE` |
| `sqlite-wasm-OO1` | a `bigint` for an integer beyond the safe range (the OO1 API) |

**The native SQLite drivers: exact only in the driver's exact-integer mode.**
v2 removed the forced `safeIntegers(true)` from `BetterSqlite3QueryRunner`, so
every native SQLite runner behaves the same way, and left the choice to the
application: the mode makes the driver give **every** integer column as a
`bigint`, which only the application can decide (see the *Safe Integers* note on
each driver's page under [`docs/databases/sqlite/query-runners/`](../docs/databases/sqlite/query-runners/)).
The library does not touch the connection object the application hands it.

| connector | default | how the application makes it exact |
|---|---|---|
| `better-sqlite3` | rounds → `PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE` | `safeIntegers` on the database |
| `bun_sqlite`, `bun_sql_sqlite` | rounds → `PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE` | `safeIntegers` in the configuration |
| `node_sqlite` | the driver refuses the value (an `ERR_OUT_OF_RANGE`), which `NodeSqliteErrorMapper` reports as `PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE`, with the exact digits as text and an empty `typeName` (the type isn't known at that layer) | `setReadBigInts` on the statement |

**How the suite validates it.**

- `marshalling/bigint-column-scalar-read-past-2p53` (`select.value-marshalling.test.ts`)
  writes `9007199254740993` into the `bigint` `view_count` column and reads it back
  as a scalar column through the shared `ctx.conn`: the exact value on every
  connector of the first table, `PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE` on
  the native SQLite drivers. The mock seeds what the real driver returns, so mock
  and real agree.
- `asBigint-on-double-keeps-bigint-arithmetic-exact` (`select.value-source.casts.test.ts`)
  computes `2 + 9007199254740993` (= 9007199254740995, the first sum past 2^53) and
  asserts the exact `bigint` everywhere: on the native SQLite drivers, under
  `--docker` / real native runs, it reads the value through a **second, opt-in
  connection** returned by `ctx.withSafeIntegers()` (see [`runners.ts`](db/sqlite/runners.ts)),
  which turns the driver's exact-integer mode on **per statement**. That scope
  matters: the mode is otherwise all-or-nothing, and the in-memory database is a
  singleton shared across every test file, so a database-wide flip would make
  every other test's `number` read a `bigint`.
- `docs-extra:type-adapters/requested-sql-data-type-reads-a-value-beyond-2-53` and
  `docs-extra:id-manipulation/connection-encrypted-id-beyond-2-53-round-trip`
  read a value beyond 2^53 through a type adapter that requests the SQL data type
  of 8 bytes, and through a type whose class says it: exact on Oracle too, which
  reads the value by that SQL data type.

The two config layers are kept distinct on purpose: the `config.*` tests pin
*ts-sql-query connection-level* config (`insensitiveCollation`, `uuidStrategy`,
the datetime format) through the sanctioned `withXxx` factories over the shared
driver connection, whereas `withSafeIntegers()` reaches the *driver-level* reader
and so returns a separate connection.



# 4. Watchlist — entries a newer image would close

Everything else in this file is settled: the cell's engine is pinned and
the gap is permanent there. These are the exception — they sit on a
**moving** tier (`newest`, whose image is bumped as releases ship), so a
future image genuinely re-enables them. They are still `NOT-SUPPORTED` and
not a TODO: nothing in this repo closes them, and the work when the day
comes is "bump the image, uncomment", not "implement something".

- **MariaDB `OLD_VALUE(col)` inside an expression (MDEV-40126)** — when an
  image ships the fix, uncomment the `newest` tests whose marker cites
  MDEV-40126 and re-validate them against the real engine.
- **MariaDB `RETURNING` on multi-table DML** — no MariaDB release accepts
  it today (verified against 13.0.2). Re-probe against the real engine
  before reactivating.

The rest of § 2 is **not** a watchlist: those tiers exist precisely to pin
an old engine's behaviour, so their gaps are permanent by construction.


## Oracle 21 fails with ORA-07445 expanding a scalar SQL macro whose argument has a scalar subquery

Oracle 21 has scalar SQL macros (`SQL_MACRO(SCALAR)`), but its server process fails with
`ORA-07445: exception encountered: core dump [qksptfSubExprContainScalar()+149] [SIGSEGV]` (the driver sees
`NJS-500`, the connection closed) expanding one whose argument has a scalar subquery, like the one the arithmetic of a
zoned date and time names its operand with (`(select … from dual where rownum = 1) _zone_`). Measured on
`gvenzl/oracle-xe:21-slim-faststart`; Oracle 23 (`gvenzl/oracle-free:23-slim-faststart`) expands it. The library uses
its SQL macros of the Temporal values (`tsq_text_of_date`, …) from `compatibilityVersion` 23.4, so the `oldest` cell of
Oracle writes the conversions inline with the functions of the library installed too. Oracle also rejects a scalar SQL
macro inside the argument of another one (`ORA-64630`), so the library has no macro for the parameters.
