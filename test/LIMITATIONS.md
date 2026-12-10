# `test/` — known library limitations that affect tests

Extends [`docs/about/limitations.md`](../docs/about/limitations.md)
with limitations that **only the project author can declare as such**.
These are deliberate gaps in `src/` — or cases this test harness cannot
drive — that an agent writing tests needs to know about so it doesn't
waste cycles assuming the library will enforce or expose something it
won't.

Treat anything listed here as a **constraint**, not a TODO list to work
down. Every entry is closeable *in this repository*, which is exactly what
distinguishes it from [`ENGINE_SUPPORT.md`](./ENGINE_SUPPORT.md) — but
closing one is a decision, not a chore. If you think one of these should
change, ask first.

**This file is deliberately small.** It used to carry every reason a test
was disabled, including the ones nothing in this repo could ever fix — an
old engine version, a missing SQL function, a driver without an API — which
made it read as a mountain of debt nobody could pay down. Those moved to
[`ENGINE_SUPPORT.md`](./ENGINE_SUPPORT.md) under their own marker. Keep them
out: an entry that lands here should be one someone on this project could
sit down and close.

## Types of the user inside an array aggregate need their conversion

The JSON of an array aggregate is parsed keeping every number as its text, so that no precision is lost, and it's the transformation of the type that converts it. An `IntegersType`, `RealsType`, `UuidsType` or `LocalDates/Times/DateTimesType` is converted as the built-in type of its family (an `IntegersType` as an `int`), so it needs nothing registered; an `enum`, an `EqualableType` or a `ComparableType` must register its conversion, the best place being the connection. Without it, a number arrives in the array as text, while a plain select gives what the driver gives. The domain of the tests registers it through `baseTypeForCustom`.

## The golden rule: no closing a gap with a query of its own

The library sends to the database **only the query the user asked for**
(`executeSelectPage` sends two; begin, commit and rollback go their own way).
A gap is never closed by adding a query (a probe to read a state, a `select`
to ask what the driver didn't say), not even only after an error: the network
round trip between the backend and the database is expensive. When the driver
gives nothing, the gap stays here. See [`CLAUDE.md`](../CLAUDE.md).

## The decision rule

*Is there a change in **this repo** that re-enables the test in **this
cell**?*

- **Yes, and the library is wrong** → `// TODO[BUG]:`, tracked in
  [`BUGS.md`](./BUGS.md).
- **Yes, but it is a deliberate choice not to** → `// TODO[LIMITATION]:`,
  **this file**.
- **No — only an external upgrade would** (a newer engine release, an ICU
  build, a driver growing an API) → `// NOT-SUPPORTED:`, tracked in
  [`ENGINE_SUPPORT.md`](./ENGINE_SUPPORT.md).
- **The type surface itself forbids the call here** → `// NOT-APPLICABLE:`,
  tracked by symmetry + the dialect's `types.negative/`.

An in-repo close path counts **only when it covers every connector of the
dialect**. `cot()` is here because `1 / tan(x)` closes it on all five SQLite
runners (Oracle already emits exactly that); `reverse()` is **not**, because
its only close path is a UDF that Bun SQL's sqlite adapter cannot
register.

|  | Limitation | Bug | Not supported | Dialect boundary |
|---|---|---|---|---|
| Marker | `// TODO[LIMITATION]: <reason>` | `// TODO[BUG]: <reason>` | `// NOT-SUPPORTED: <reason>` | `// NOT-APPLICABLE: <reason>` |
| Cause | A deliberate gap in `src/`, or something this harness can't drive | A defect in `src/`: the library *should* do it and currently doesn't | The engine / this engine version / its build / the driver can't run it | The type surface doesn't expose the call here at all |
| Who closes it | us, if the decision changes | us, it's a defect | **somebody else's release** | **nobody — correct by design** |
| Lives in | This file, plus the marker on the affected tests | [`BUGS.md`](./BUGS.md) plus the marker | [`ENGINE_SUPPORT.md`](./ENGINE_SUPPORT.md) plus the marker | Symmetry only, plus (often) a paired assertion in the dialect's `types.negative/` |
| Reactivates in **this** cell | If the lib covers it, yes | When the bug is fixed, yes | Only if the external system changes | **Never** |
| Test action | Comment out (full canonical body) with the marker, or work around per the entry's recipe | Mark the assertion / block-comment the canonical body per [`WRITING_TESTS.md`](./WRITING_TESTS.md#when-a-test-surfaces-a-bug-in-src) | Block-comment the canonical body with the marker; it runs live where the engine supports it | Block-comment the canonical body; the same test runs live in the cells whose dialect supports it |

**Before writing the reason, decide which AXIS the failure lives on.** The static
type system and the runtime one are separate in this library on purpose: the
TypeScript types do not exist at runtime, and the runtime carries its own data
type (the class of the value source) which the library resolves from the context AND the value in
hand. A true statement about one axis does not justify a gap on the other. "The
type system cannot express this" is a real, permanent limitation when the *type
surface* is what has to reject the call — a position that only accepts a whole
number, say, which `number` cannot narrow. It is **not** a reason when the
information is available at runtime and the library simply does not use it: that
is a defect in the runtime half, and it belongs in [`BUGS.md`](./BUGS.md). Crossing
the two is how a bug gets filed as a limitation and then inherited as settled.

The test that separates the two: **who decides the data type of that position?**

- **The position itself decides** — a row count (`limit` / `offset`), a character
  index (`substr` / `substring`), a value written into a declared column. These
  would be typed `int` if TypeScript had an `int`, with no `double` overload; the
  type is not a choice, it is what the position *means*. A runtime check there is
  not the library preempting the engine — it is the type check the type system
  cannot perform, standing in for a type that cannot be written. Legitimate.
- **The library decides, from context and value** — every OPERAND: `coalesce`,
  the comparisons, the arithmetic. `<int> + 2.5` really is a double operation, so
  a mismatch here means the library picked the wrong type, and refusing the
  caller's value only preempts the engine, which is the one that understands
  queries. The fix is always to pick the type that fits the value, never to
  reject the value.

Two cases that are often misfiled:

- **`allowNestedTransactions` on a runner that doesn't support it** is
  `NOT-APPLICABLE`: it is a capability of the runner. A savepoint is a
  different feature, not a way to close it.
- **A false `NOT-APPLICABLE`** shows as a commented body that would compile in
  that cell, with an empty `toMatchInlineSnapshot()` because it never ran
  there. If the call is typed in that dialect, the test runs live (or gets the
  marker of its real cause). A different SQL on this dialect is the reason for
  none of the four markers: when the call compiles here and the engine runs
  it, the test is live in this cell and asserts this dialect's SQL. A test
  name that names one dialect's behaviour is the same trace of a body copied
  from another cell.

`NOT-APPLICABLE` and `NOT-SUPPORTED` are **first-class categories, not
sub-tags of TODO** (no `// TODO[NOT-APPLICABLE]` — "TODO" implies pending
work, which is wrong for a permanent boundary). For `NOT-APPLICABLE` the
reason should name the boundary (which dialect / feature) and, where it
exists, point to the paired `types.negative/` assertion that locks the
compile-time rejection.

To find affected tests:

```bash
bun run tests:where-is --search <api> --limitation full
```

returns each `// TODO[LIMITATION]` that **names the API** across the
matrix, with cell + file:line (`--not-supported` is the same view for the
engine/driver boundaries). To see the per-cell **map** of caveats
declared on a target area (e.g. "what limitations live in mariadb/newest
cells, named or not"), use `tests:where-is --search <any-api>
--cell-caveats summary --coord '<cells>'` (or `full` for the markers
themselves). Plain `grep -rn "TODO\[LIMITATION\]" test/db/` still works
when the index isn't built.

---

## A GROUP BY that leaves a column out is not detected

**Engines split into two camps:**

- **Strict** — [SQL Server](../docs/databases/sqlserver/index.md)
  and [Oracle](../docs/databases/oracle/index.md)
  require **every** non-aggregated column that appears in the SELECT
  to also appear in the `GROUP BY`. Forgetting one is a runtime SQL
  error.
- **Permissive** — [PostgreSQL](../docs/databases/postgresql/index.md)
  (since 9.1, when the PK is in the GROUP BY), [MySQL](../docs/databases/mysql/index.md),
  [MariaDB](../docs/databases/mariadb/index.md) and
  [SQLite](../docs/databases/sqlite/index.md) accept
  forms where some non-aggregated columns are omitted from GROUP BY.
  MySQL only within limits: `ONLY_FULL_GROUP_BY`, in the default `sql_mode`
  since 5.7.5, rejects a non-grouped column unless it is functionally
  dependent on the grouped ones. MariaDB and SQLite accept it by default.

A select with an aggregate and no group by at all is detected at compile
time (a column that refers to a table and is not aggregated makes the
`execute*` / `forUse*` calls, a compound with it as any of its selects,
`exists` / `notExists` and `insertInto(...).from(select)` not compile).
Two forms of it are not detected: a select inside a `rawFragment`, and a
select over a table given as a type parameter (`TableOrViewOf` +
`fromRef`), where TypeScript defers the check until the table is known
and so lets the select compile (not closeable without rejecting the
right ones). A column that mixes an aggregate and a table column in one
expression (`tCustomer.companyId.add(connection.count(...))`) is the
case below of a column left out of the group by, hidden in an
expression; `groupByNonAggregatedColumns()` groups the columns outside
the aggregate. A group by that is present but
leaves a column out is **not** detected: a query that compiles and runs
fine on PostgreSQL (grouping by a primary key) may crash at execution time
against SQL Server or Oracle with a "column not in group by" diagnostic.
`groupByNonAggregatedColumns()` groups by every non-aggregated column of
the select and avoids it.

**What this means for tests** — when you write a `docs:` /
`docs-extra:` test that uses `groupBy`, always include EVERY
non-aggregated column from the projection in the `groupBy` argument
list, even if your local sqlite/postgres canonical accepts the
shorter form. The conservative shape ports cleanly to every cell.

```ts
// Good — explicit, works on all six dialects:
.groupBy(tOrganization.id, tOrganization.name)
.select({
    organizationId:   tOrganization.id,
    organizationName: tOrganization.name,
    projectCount:     connection.count(tProject.id),
})

// Risky — SQL Server / Oracle will reject this at runtime:
.groupBy(tOrganization.id)
.select({
    organizationId:   tOrganization.id,
    organizationName: tOrganization.name, // <-- not in GROUP BY
    projectCount:     connection.count(tProject.id),
})
```

The existing `docs:aggregate-and-group-by/group-by-expressions` and
`docs:select/with-clause` tests follow the conservative shape; do the
same in any new aggregate test.


## `select({})` compiles and sends invalid SQL

A select with an empty object compiles and sends `select  from <table>`,
which no database accepts. The maintainer decided not to reject it in the
types: it would add complexity to types that are already complex, for little
value. Don't write a test that expects a compile error for it.

## The library does not auto-rewrite a misplaced aggregate predicate into HAVING

Aggregates now **are** flagged in the type system: `count(...)`, `sum(...)`,
`average(...)`, etc. carry an `NAggregate` source brand (`NSourceAllowingAggregate`),
and the brand **survives arithmetic and comparison** — so
`connection.sum(tFoo.priority).add(1).greaterThan(1)` (an aggregate-arithmetic
expression) is a **compile error** in `where(...)`, `groupBy(...)` and a join
`on(...)`, not just a bare `count()`. There is no brand-drop residual.

The remaining limitation is narrower:

- **The library cannot derive a `HAVING` requirement from the query
  shape.** You must place aggregate predicates in `.having(...)` yourself;
  a misplaced aggregate is rejected at compile time, but `.where(...)` is
  never *rewritten* into `.having(...)` for you.

**What this means for tests** — if you need a predicate on an aggregate,
use `.having(...)`. An aggregate in `where`/`groupBy`/`on` no longer reaches
the engine at all — the TypeScript surface rejects it — so it is a compile
error to fix, not a runtime "aggregate not allowed in WHERE" to characterize.


## MariaDB 10.3 / MySQL 5.7 reject a `WHERE` clause without a `FROM`

`selectFromNoTable().where(...)` emits `select <cols> where <cond>` with no
FROM clause. MySQL **8.0+** and MariaDB **10.4+** accept a bare `SELECT … WHERE`,
but MariaDB **10.3** and MySQL **5.7** require a FROM and reject it with
`ER_PARSE_ERROR (1064)`. Verified against real `mariadb:10.3` and real `mysql:5.7`:
`select 1 as x where 1 = 1` → 1064 on both, while `select 1 as x from dual where 1
= 1` → OK; the same no-FROM SQL runs live on the `10_004_000` / `10_005_000` MariaDB
cells (real 10.4 / 10.5) and the `8_000_000` / `newest` MySQL cells (identical
snapshot).

The library emits the no-FROM form on every `compatibilityVersion` — valid on
every other engine/version this matrix runs. It is closeable (the builder could
emit `from dual` on MariaDB/MySQL when a `selectFromNoTable` carries a WHERE) but
that is deliberately not gated: `from dual` is not portable to PostgreSQL /
SQLite, so it would be a MySQL/MariaDB-specific rewrite for a degenerate query
(a WHERE over a single constant row). Stays `TODO[LIMITATION]` rather than
`NOT-APPLICABLE` because the API is callable and MariaDB 10.4+ / MySQL 8.0+ accept it.

**What this means for tests** — the
`build-fragment-with-args-if-value-emits-when-value-present` and
`build-fragment-with-args-if-value-arity-1-emits-when-present` tests in
`fragments.with-args` are commented out with `// TODO[LIMITATION]: see
LIMITATIONS.md` on the `10_003_003` / `oldest` MariaDB cells (real `mariadb:10.3`)
and the `oldest` MySQL cell (real `mysql:5.7`), all under `--docker-version
closest`, and run live everywhere else.


## SQL Server rejects a bare bind parameter as an ORDER BY term (error 1008)

SQL Server reads a lone variable / literal in an ORDER BY position as an
**ordinal column position** and raises `Msg 1008 … The SELECT item
identified by the ORDER BY number N contains a variable as part of the
expression identifying a column position. Variables are only allowed
when ordering by an expression referencing a column name.` Verified
against a real `mcr.microsoft.com/mssql/server:2025-latest` container:
`select … order by col, @p` fails, while wrapping the term in any
expression — `order by col, @p + 0` — succeeds.

The library never writes a bare parameter there from a value source of
its own: a constant in the order by doesn't compile (it doesn't change the
order), and any other value source is an expression. Nor from the name of
a column of the select that is a constant: it is written as its alias,
or, for a decimal or a money (converted in the result), as
`cast(@0 as decimal(p, s))`, which a real SQL Server 2025 accepts. What
remains is SQL the user writes: a `rawFragment` whose text is only an
embedded value source (`` rawFragment`${const(1, 'int')}` ``) renders a
bare `@param` (a typed fragment of only constants is a constant, and
doesn't compile there), and one that is only a literal of a boolean
(`` rawFragment`${true()}` ``) renders `convert(bit, 1)`, which SQL Server
rejects as a constant expression: `Msg 408 … A constant expression was
encountered in the ORDER BY list` (raw SQL on SQL Server 2019 and 2025).
PostgreSQL rejects that `true` too, `non-integer constant in ORDER BY`
(42601, the engine of the newest cells and PGlite). Affects the
`*-order-by-raw-fragment-embedding-value-source` tests of
`select.compound`, and `order-by-a-raw-fragment-of-only-an-integer-then-a-column`
and `order-by-a-raw-fragment-of-only-true-then-a-column` of
`select.order-by.variants` (the second also on PostgreSQL). It stays as
the user wrote it: a raw fragment is SQL the library doesn't read, and
SQL Server and PostgreSQL answer with an error, never with other rows.
MariaDB and MySQL write a parameter of a number there `? + 0`, and
MariaDB, MySQL before 8.0, SQLite and Oracle without
its native boolean a literal of a boolean `true + 0` or `1 + 0`, because
there the result would be wrong without an error: an integer alone (the
value of a parameter, which mysql2 and mariadb write in the SQL) is the
position of a column, and `true` too on MariaDB and MySQL 5.7.


## Query introspection (`isAllowed`, `contains`) has no public API yet — tests reach internals via a single helper

ts-sql-query carries two parallel introspection webs threaded through
every query builder, value source, table/view, CTE, fragment and
column. Both are non-destructive walkers that mirror `toSql` and
answer a question about the built query without rendering SQL:

- `isAllowed` — "is every `allowWhen` / `disallowWhen` gate in this
  query open?"
- `contains` — "does this query contain an aggregation?" (with the search
  `aggregatesAlsoInsideSelects`; the library asks it other questions too)

They are the scaffolding for an unfinished **query introspection
API** — the planned public surface (something like
`query.isAllowed()` alongside a future `query.resultSchema()` for
OpenAPI emission) is not yet exposed. No `execute*` / `query()` /
`build*` call invokes `isAllowed` for this question (the SQL builders
ask it, with another literal, whether a having must be written over a
derived table). `contains` decides SQL in several places
(`groupByNonAggregatedColumns()`, the count of a select page, the SQL
builders: the derived table of the having, the outer apply of a group by,
MySQL's group by position), each with the search of its question; the
seam asks the plain one.

Because the public surface does not yet exist, the only way to
exercise the walkers from tests — and verify that the scaffolding
stays correct (in sync with `toSql` as new value-source /
table-or-view / query-builder shapes are added) — is to call the
internal methods of the data of the query (`[impl]`) directly. That **breaks
[`test/DESIGN.md` § Public surface only](./DESIGN.md#public-surface-only)**.

**What this means for tests** — the exception is centralised in a
single seam, [`test/lib/queryIntrospection.ts`](./lib/queryIntrospection.ts), which is
the one and only place in the suite allowed to call `isAllowed` /
`contains` of the data of a query (and its `sqlBuilder`). All
`allowWhen` / `disallowWhen` tests must invoke `isQueryAllowed(query)`
and all aggregation-introspection tests `queryHasAggregation(query)`
from that helper; **no test body may reach into those methods
directly** and no test may copy the casts the helper performs.

Crucially, the existence of this helper does NOT widen the licence:
it does not justify reaching into any other internal from a test
(the `sets`, `columns` or `where` of the data of a query, its
`sqlBuilder` outside the helper, etc.). When the public
introspection surface lands, these helpers either become thin
wrappers around it or are removed — test bodies that use them should
not need to change. If a future test needs a new introspection
capability that the public API still does not expose, extend
`test/lib/queryIntrospection.ts` (one stable seam, one documented exception);
do not open a second escape route.


## Window functions are not supported through the fluent API

This is also documented in [`docs/about/limitations.md` § Does ts-sql-query
support window functions?](../docs/about/limitations.md#does-ts-sql-query-support-window-functions),
restated here because it affects test authoring:

- The library does not type `OVER (...)`, `PARTITION BY`, `ROW_NUMBER()`,
  `LAG()`, `LEAD()`, etc. as first-class operators.
- The only way to emit them is the `connection.fragmentWithType(...).sql\`…\``
  escape hatch (or `connection.rawFragment\`…\`` for the typeless
  variant) plus the `customWindow` extension point of `customizeQuery`
  for the `WINDOW` clause.

**What this means for tests** — there is no `docs:` test in the
suite today that exercises a window function (the docs pages don't
show any). If a future page introduces one, the test will look more
like a `docs.sql-fragments.test.ts` entry than a clean fluent-API
call. Keep it scoped to the SQL-fragments path and do not try to
build a wrapper that pretends window functions are part of the
typed surface.


## SQL Server SNAPSHOT isolation needs `ALLOW_SNAPSHOT_ISOLATION` on the test database

`isolationLevel('snapshot')` type-checks on `SqlServerConnection` and
SQL Server 2025 fully supports it — but only once the database has
`ALTER DATABASE … SET ALLOW_SNAPSHOT_ISOLATION ON` (verified: without
it the engine raises `Msg 3952`; with it a snapshot transaction reading
a table commits fine).

The matrix's SQL Server setup **deliberately** does not enable the
option. `ALLOW_SNAPSHOT_ISOLATION` is database-wide and makes **every**
data modification start generating row versions in `tempdb` (≈14 bytes
per modified row plus version-store writes), not just the snapshot
transactions — an overhead we avoid on the SQL Server container, which
runs x86 under ARM emulation and is already the slowest cell of the
matrix. The trade is poor: the test's mock half (that the library
forwards the `['snapshot']` transaction opts) is already covered by the
other isolation levels, and `snapshot` runs for real on the PostgreSQL,
MySQL, MariaDB and Oracle cells, so all the option would buy is
confirming that SQL Server's own `SNAPSHOT` transaction commits.

The two snapshot tests in the SQL Server cells'
`transaction.isolation-level.test.ts` (the opts it builds and the level
active on the database) therefore stay commented with `TODO[LIMITATION]`. Re-evaluate if the cost stops
mattering (e.g. a native, non-emulated SQL Server runner): enabling the
option in the cell setup — and reading a real table inside the
transaction to exercise the version store — would let it run.


## `attachRollbackError` cannot be exercised through this matrix's runners

`attachRollbackError` (in [`src/errors/TsSqlError.ts`](../src/errors/TsSqlError.ts))
is wired by `ManagedTransactionQueryRunner.executeInTransaction` and its pool
twin when the body's error AND the subsequent rollback both throw.
`MockQueryRunner` has its own `executeInTransaction` that swallows the rollback
error without chaining, so it never reaches the attach helper.

`ctx.withFaultInjection()` does not close this. `faults.failRollback(...)` makes
the rollback reject in both modes, but in the mocked run the rejection ends in
that swallow, so `rollbackError` stays unset; only over a real runner does it
reach the attach branch. The same test would have to assert a different value
per mode, which is what `mirror-image` / `one-sided-guard` forbid. It is a
harness gap, not a per-dialect boundary.

The branch is **dialect-agnostic**, in the shared managed-transaction runners, so
the query-runner tests in [`runners/`](./runners/) are its home: their contract
test `execute-in-transaction-keeps-the-body-error-when-the-rollback-fails` ends
every runner's transaction through an outermost query runner whose rollback
fails, so the attach branch runs for real (see
[`CLI.md` § Coverage of the query runners](./CLI.md#coverage-of-the-query-runners)).

The per-cell test stays a `TODO[LIMITATION]` placeholder in
`errors.transaction-attachments.test.ts`, in every cell: through
`connection.transaction(...)` the path is not drivable in both modes. It would
reactivate if `MockQueryRunner.executeInTransaction` chained the rollback error
the way the managed runners do.


## A negative `substr` / `substring` index is only resolved when it is a literal

The four slicing methods mirror JS, where a negative index means "from the end"
for `substr` and "clamp to 0" for `substring`. Both are resolved **at build
time** (see `AbstractSqlBuilder.substrToEnd` and its per-dialect overrides), so
they need the sign of the index to be known while the SQL is built — which is
true for a number literal and false for a value source:

```ts
tIssue.title.substrToEnd(-2)              // resolved: emits the dialect's from-the-end idiom
tIssue.title.substrToEnd(tIssue.priority) // NOT resolved: assumed non-negative
```

With a **value-source index** the library keeps the `<index> + 1` conversion,
which is correct for a non-negative index and wrong for a negative one. Closing
this would mean emitting `case when <index> < 0 then … else <index> + 1 end`
around every slicing call — taxing the majority of queries, which never pass a
negative index, to cover an exotic one. The author ruled against paying that
cost on the common path.

**What this means for tests**: the negative-index coverage in
`select.string-ops.test.ts` (`negative-index-follows-javascript`) uses literals.
A value-source index carrying a negative value at runtime is outside the
contract.


## `.length()` on SQL Server under-reports a string that is exactly at its column's maximum length

`.length()` mirrors JS `String.length`, which counts trailing blanks; T-SQL's
`LEN()` excludes them (`len('Draft  ')` is 5, not 7). The library bridges the gap
in `SqlServerSqlBuilder.length` by appending a sentinel character and subtracting
it back: `len(<x> + '.') - 1`. This is correct for every normal string.

It fails at **one exact extreme**: a value whose length already equals its
column's declared maximum. T-SQL string `+` on two **non-`max`** character types
caps the result at the type's declared maximum and silently truncates the
overflow, so for a value at the cap the appended `.` is dropped, `len` returns the
maximum, and `- 1` yields **maximum − 1**:

```
declare @x8000 varchar(8000) = REPLICATE('a', 8000);
  LEN(@x8000 + '.') - 1 = 7999     LEN(@x8000) = 8000     -- true length 8000
declare @x4000 nvarchar(4000) = REPLICATE(N'a', 4000);
  LEN(@x4000 + N'.') - 1 = 3999    LEN(@x4000) = 4000
```

(Under `tedious`, a bound `const` string of exactly 4000 characters is sent as
`nvarchar(4000)`, so it reaches this without even a column at the cap.)

**Why the default is a limitation and not a bug to fix.** The value has to be
*exactly* at the bounded type's maximum for the defect to appear — one precise
extreme, not a range. A fully-correct form exists —
`len(cast(<x> as varchar(max)) + '.') - 1`, verified to give 8000 / 7 / 4 for the
cases above — but the author ruled against carrying the extra cast on every
`.length()` call to cover only the max-length case: documenting the edge is
preferred over complicating the common query. The trailing-blank handling that the
sentinel provides is correct for every string shorter than the column's maximum.

**The opt-out — `excludeTrailingBlanksInLength`.** A connection flag (default
`false`) lets a user trade the JS-faithful default for SQL Server's **native
`len(x)`**. With it set, the builder emits a bare `len(<x>)`:

- the max-length edge disappears (`len(REPLICATE('a', 8000))` = 8000, correct), and
  the query is lighter (no sentinel);
- but trailing blanks are **excluded** again (`len('Draft  ')` = 5, T-SQL's native
  semantics, diverging from JS `String.length`).

So it is a genuine trade, not a strict improvement: it is the right choice for an
application whose SQL Server columns hold max-length values and whose data does not
depend on trailing blanks. An application needing both trailing-blank fidelity *and*
correctness at the exact maximum has no single form that serves it (the
`varchar(max)` cast would, at a cost the default declined) — a vanishingly rare
combination (a value exactly at the cap that also ends in significant spaces).

**What this means for tests**: no fixture holds a max-length string, so the matrix
cannot express the default's edge. Do not add one to "fix" the default — it is a
documented edge with an opt-out, not a regression. The opt-out's `len(x)` emission
is snapshot-lockable on any string.


## SQLite's build has no `cot()` function

`NumberValueSource.cot()` is a public method, callable on `SqliteConnection` (its
negative-type tests reject only a wrong *column* type, not SQLite itself), and the
base `AbstractSqlBuilder` emits `cot(<x>)`. The SQLite builds here expose the rest of
the trig family (`acos`/`asin`/`atan`/`cos`/`sin`/`tan`) but **not** `cot`:

```text
sqlite> select cot(1.0);
Parse error: no such function: cot
```

So the boundary is one missing function, not a dialect gap — the trig siblings all run
live on SQLite. It stays a **`TODO[LIMITATION]`** rather than a
[`NOT-SUPPORTED`](./ENGINE_SUPPORT.md) precisely because a close path exists that
covers **every** SQLite runner, UDF API or not:

1. **Emulate `cot(x)` as `1 / tan(x)`** — exactly what `OracleSqlBuilder.cot`
   already does (Oracle also lacks a native `COT`). SQLite exposes `tan`, so a
   `SqliteSqlBuilder.cot` override emitting `1 / tan(<x>)` (plus `cot: true` in a
   SQLite list of the operations that need parenthesis, built from the base list as
   `sqlBuilders/oracle/oracleOperationsThatNeedParenthesis.ts` is) would make `cot`
   work on SQLite and turn every `cot` test there live. This is the cheapest close
   and the recommended one when someone picks this up.
2. Register a `cot` UDF on the connectors that expose a UDF API. Note this is a
   *partial* path — Bun SQL has no UDF API — which is why
   `reverse()`, whose only close path is this one, is `NOT-SUPPORTED` instead.

The emulation is **deliberately deferred**, to keep taxonomy work free of a `src/`
behaviour change; the `cot` tests on the SQLite cells stay commented
with `TODO[LIMITATION]` (full canonical body preserved) and run live on the other
five dialects.


## `replaceAllInsensitive` does not honour `insensitiveCollation` on PostgreSQL / SQLite

Both `replaceAllInsensitive` and the `insensitiveCollation` connection config are
callable/typed on `PostgreSqlConnection` and `SqliteConnection`, so this is a
**behavioural gap**, not a typed narrowing. PostgreSQL implements case-insensitive
replace as a fixed `regexp_replace(…, 'gi')`; the `'gi'` flag folds case but takes no
collation, so a configured `insensitiveCollation` cannot influence it. SQLite's
UDF/`replace` fallback likewise does not read `insensitiveCollation`. The result is a
documented limitation (the config is silently ignored on these engines), reworded away
from `NOT-APPLICABLE` because the API is callable — closing it would mean the library
threading the collation into a different emitted form on those engines. The affected
`select.collation` assertions are commented with `TODO[LIMITATION]` (full canonical
body preserved) on the PostgreSQL and SQLite cells; the collation-honouring path runs
live on Oracle and SQL Server, whose `REPLACE` reads the forced collation. (Distinct
from `replaceCollation`, which is a config declared only on Oracle/SQL Server and stays
a genuine `NOT-APPLICABLE` elsewhere.)


## SQLite without the functions of the library: `replaceAll` with an empty text to look for gives the text

`replaceAll('', 'X')` and `replaceAllInsensitive('', 'X')` put the replacement at every position on the other
databases (and on SQLite with `libraryFunctions = 'installed'`, through `tsq_ci_replace`), as
`String.prototype.replaceAll` does. Without the functions of the library the query is `replace(t, '', 'X')`, which
gives the text as it is. A recursive query in a subquery would do it, but its names can't take the place of a column
of the query written without its table, and it repeats the text four times, so it was left out. The tests of the
empty text to look for run with `ctx.withLibraryFunctions()` on SQLite; the case without the functions is pinned by
`test/runners/sqlite/SqliteCiReplace.test.ts` and `test/runners/general/EmptyTextOperand.test.ts`.

## Some query runners don't detect a transaction the database rolled back

When a statement makes the database roll the whole transaction back by itself
(a deadlock on MySQL and MariaDB; on SQL Server an error that dooms the
transaction; a conflict clause or `RAISE(ROLLBACK)` on SQLite), the query
runners notice it and reject what follows with `TRANSACTION_ERROR`
(`transaction rolled back`)
([docs](../docs/queries/transaction.md#when-the-database-rolls-back-the-transaction)).
They read it from what the driver already gives, never with a query of their
own: the library sends only the queries asked for (an extra round trip to the
database is a cost the user didn't ask for). Where the driver gives nothing,
it isn't detected, and the statements that follow run outside any
transaction, each one committed at once:

- **`BunSqlSqliteQueryRunner`** (Bun SQL has no `inTransaction`). The error
  doesn't tell either: a conflict clause that rolls back fails with the same
  `SQLITE_CONSTRAINT` as one that rolls back only the statement.
- **`Sqlite3WasmOO1QueryRunner`**: the C API has `sqlite3_get_autocommit(db)`,
  but the `Database` the query runner gets doesn't reach it (`db.pointer`
  does, `sqlite3.capi` lives on the module). It would need the module in the
  query runner's configuration.
- **MySQL / MariaDB with `innodb_rollback_on_timeout`**: the lock wait timeout
  then rolls back the transaction; the error is the same as without it, and
  the server status that would say it is not in an error's answer.

A future driver version that gives the transaction state (a flag of the
connection, the server status of the answer) closes each of them with the hook
the other query runners use (`isTransactionOpenInTheDatabase`).

## Two runners of SQLite give the count of the statement before

A statement that changes no rows (a change of the schema, a `select`),
executed as an insert, an update or a delete (SQL written by hand), gives the
count its driver gives
([`src/queryRunners/CONTRACT.md` §3.1](../src/queryRunners/CONTRACT.md#31-per-runner-what-it-sets-per-query-and-what-it-delivers)).
On **`NodeSqliteQueryRunner`** and **`Sqlite3WasmOO1QueryRunner`** that is the
count of the statement before: SQLite counts only an insert, an update and a
delete, and keeps the last count (`sqlite3_changes`), which these drivers give
for any statement. Nothing they give tells the statement apart; reading
`total_changes()` before and after would be a query of its own.

The contract tests of the runners fix it (`selectAsAMutation: 'the count
before'` in `test/runners/sqlite/`). A future driver that tells the type of
the statement closes it.

## A value with parameters given again to the having is written again

A value of the select kept in a variable and given again to `groupBy` and `orderBy`, like `level` of
`tIssue.priority.add(10)` in `select({ level }).groupBy(level).orderBy(level)`, refers to its column of the select: the
group by repeats its SQL with the same parameters (its position on MariaDB and MySQL) and the order by names it. Given
again to `having`, like `having(level.lessThan(100))`, it is written again with new parameters (`having (priority + $3)
< $4`), and the database rejects it: for PostgreSQL, Oracle and SQL Server it isn't the expression of the group by
(`must appear in the GROUP BY clause`, ORA-00979), and MariaDB and MySQL, grouped by the position, don't find the column
in the having (`Unknown column 'priority' in 'having clause'`, 1054). Writing it as its column there would need a check on every value the
having writes, paid by every query. `having(columns => columns.level.lessThan(100))` refers to the column and works on
every database (`test/db/<db>/<version>/<connector>/select.group-by-alias.test.ts`,
`group-by-an-expression-with-a-parameter-given-again`).

On MariaDB and MySQL the same happens without parameters: a term of the group by that reads a column not grouped as it
is, given as it is to the having, like `s` of `tIssue.status.toUpperCase()` in
`select({ s }).groupBy(s).having(s.equals('OPEN'))`, is written there again (`having upper(status) = ?`), and both
reject it, because a column of the tables that isn't grouped as it is doesn't exist in the having (`Unknown column
'status' in 'having clause'`, `in 'HAVING'` on MariaDB 13.0, 1054; raw SQL on MySQL 5.7.44, 8.0.46 and 26.10.0 and
MariaDB 10.3 and 13.0, 2026-12-09, and the table of [`src/sqlBuilders/ALIASES.md`](../src/sqlBuilders/ALIASES.md)). The other databases accept it: there the grouped
expression written again is the grouped one. `having(columns => columns.s.equals('OPEN'))` writes the alias on MariaDB
and MySQL and works on every database.

## What a dynamic pick's type can't know

Which properties a dynamic pick brings is decided at runtime, and the rules that
make a nested object optional (rules 1 and 2 of the
[complex projections](../docs/queries/complex-projections.md#rules-for-nested-object-projections))
depend on them, so the declared type can miss these cases:

- **`expandTypeFromDynamicPickPaths`**: it declares the object as present when the
  picked leaves make it optional, because the type has a `DeepPick` of the whole
  model. That part is what lets a generic helper return
  `DeepPick<Model, FIELDS>[]` over a generic `FIELDS`; narrowing it to the picked
  leaves breaks those helpers. `PickValuesPath` says it right.
- **A picked `asRequiredInOptionalObject` leaf** next to a mandatory one: with no
  value it drops the object, while the type, where picked properties don't count,
  keeps it required.
- **A picked leaf from another table** next to a mandatory left-join leaf: it turns
  rule 2 off, so the left-join leaf can be missing while the object exists.

The [docs](../docs/dynamic/helper-types/picks.md#expanding-result-types-from-dynamic-picks)
say it. The tests are commented out in `types.dynamic-utilities`.

## A select whose having reads a column of the select inside a select, correlated with an outer query, on MariaDB and MySQL before 8.0.14

A select whose having refers to its columns (`having(columns => …)`) and reads one of them inside a select is written
over a derived table with its groups, and its having is the where over it (`src/sqlBuilders/README.md`, "The having over
a derived table"). When that select is itself correlated with an outer query
(`subSelectUsing(tProject).from(tIssue).where(tIssue.projectId.equals(tProject.id))`), the derived table refers to the
outer query, and MariaDB (10.3, 10.4, 10.5, 13.0, run with the tests) and MySQL 5.7 (raw SQL; 8.0 and 26.10 run it)
don't see the outer query from a derived table:

```sql
select id as id from project where exists(select h_1_.status as status, h_1_.total as total
from (select status as status, count(*) as total from issue where project_id = project.id group by status) as h_1_
where h_1_.total = ifnull((select h_1_.total + ? as result from project where id = ?), ?)) order by id
-- Unknown column 'project.id' in 'WHERE' (1054)
```

An error of the engine, never other rows; MySQL 8.0.14 and later, and the other databases, run it. The tests
`having-a-count-all-inside-a-select-of-the-having-of-a-correlated-select` and
`having-an-aggregate-fragment-without-columns-inside-a-select-of-the-having-of-a-correlated-select` of
`select.having-with-a-select` are commented out under `// NOT-SUPPORTED` in the MariaDB cells and `mysql/oldest`.

## MySQL: an order by that mixes a grouped column in an expression with an expression outside the select

On MySQL a column of the select grouped by its position (`group by 1`: its SQL has parameters, or it has a select), or a
grouped expression, that the order by writes inside an expression (the null check that emulates `nulls first`, the
`lower(…)` of an insensitive order) is ordered over a select that wraps the query
(`select * from (… group by 1) as o_1_ order by lower(level)`). When another entry of the order by is an expression that
isn't a column of the select (an aggregate such as `count(*)`, a raw fragment), the wrapper can't see it, the query isn't
wrapped, and MySQL rejects the expression written again (`Expression #1 of ORDER BY clause is not in GROUP BY clause`,
1055). Selecting that expression and ordering by its column avoids it.

## A grouped expression given as it is in a having that reads a column of the select inside a select

When the having reads a column of the select inside a select, the query is written over a derived table
(`src/sqlBuilders/README.md`, "The having over a derived table"), which gives the columns of the tables the having reads
outside it. A term of the group by that is an expression, given to that having as it is and not through
`having(columns => …)`, reads its columns there (`status as issue__status`, next to `group by upper(status)`), and
PostgreSQL rejects the query: the column isn't grouped (the other databases not run). `columns.…` of the same expression refers to it and works.

## MySQL, MariaDB: an aggregate fragment that uses a column of the select outside its aggregate function

Inside an aggregate of the having these databases read a bare name as the column of the table, so a column of the select
taken from `having(columns => …)` is written there as its value. A fragment the user declares as an aggregate is written
that way as a whole: in `` aggregateFragmentWithType('int', 'required').sql`sum(${tIssue.number}) + ${columns.level}` ``,
with `level` an expression of the group by, the value outside the function is rejected (`Unknown column 'issue.priority'
in 'having clause'`, 1054). The library doesn't read the SQL of a fragment, so it can't tell which values are inside the
function. Adding the column outside the fragment (`.add(columns.level)`) writes its alias, which works.
