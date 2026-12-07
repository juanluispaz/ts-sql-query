# `test/` — work deferred on purpose

Work the maintainer decided to do later, written down so it isn't lost.
It is a working list: an entry leaves when the work is done or dropped.
Bugs found and left for later go in [`BUGS.md`](./BUGS.md), not here.

Each entry says what it is, why it waits, and what is already known.

## Type system: the most precise SQL data type of a computed value

- **What:** rules to choose the most precise SQL data type of a value computed
  from columns with one (`int2 + int8` is `int8` on PostgreSQL, `sum(int2)` is
  `int8`, a `concat` of two `varchar(10)` is a `varchar(20)`, the scale of a
  product of two `numeric(10, 2)`), instead of leaving the computed value without
  the SQL data type of its column.
- **Why deferred:** no part of the library needs it. A computed value keeps the
  conversions of the type adapter of its receiver but not the SQL data type of
  the column, and a computed text keeps only what every database gives: large
  object and national. Precision, scale and length are what each database
  computes, often nothing, and the library never decides a rejection or a cast
  by the SQL data type of a computed value (CLAUDE.md).
- **Known** (probed on the engines of the matrix, 2026-11-17):
  - PostgreSQL 17 and 18: arithmetic and functions keep no precision, scale or
    length (`numeric(5,2) + numeric(5,2)` is `numeric`, every text operation is
    `text`); the integers widen (`int2 < int4 < int8`), `sum(int2)` is `int8`,
    `sum(int8)` is `numeric`, `ceil(int)` is `double precision`; `coalesce` and
    `case` keep a modifier only when every operand has the same.
  - Oracle 21 and 23: every `NUMBER` computed has no precision or scale; a text
    concatenated has the sum of the lengths in bytes (4 per character), up to
    4000; a `CLOB` or a national operand makes the result one; `nvl` and
    `nullif` take the type of their first argument, `coalesce` the longest.
  - SQL Server 2019, 2022 and 2025: the documented formulas of precision and
    scale, up to 38 by reducing the scale (which rounds silently); the lengths of
    texts add up to 8000 or 4000, beyond which the value is cut, unless one is
    `max`; `isnull` takes the type of its first argument, `coalesce` the
    precedence.
  - MySQL 5.7, 8, 26 and MariaDB 10.3 to 13: the formulas of precision and
    scale (`/` adds `div_precision_increment`), up to 65 digits with a scale of
    up to 30 on MySQL and 38 on MariaDB; `concat` adds the display widths; a
    `text` operand gives a `text`; differences between versions in `round`,
    `ceil` and `sign`.
  - SQLite: a computed value has no declared type at all; the storage class of
    each row depends on its value.
  - What the SQL data type of a value drives: the cast and the type of a
    parameter for the query runner, and the type and size of the out bind of a
    `returning` on Oracle.

## Type system: the text of a uuid in an aggregate

- **What:** check on the real engines that `max`, `min` and `anyValue` of the
  text of a uuid (`max(t.id.asString())`) give the text as the other texts of a
  uuid: in lower case on SQL Server, and converted to text on MariaDB where it
  meets another text.
- **Why deferred:** found while the text of a uuid became a data type of its
  own, a change that keeps the behaviour; it needs the final round on the real
  engines of the type system.
- **Known:** the aggregate of the text of a uuid is still the uuid in SQL
  (`max(uniqueidentifier)` on SQL Server, the native uuid of MariaDB), but the
  library treats it as a plain text, as it did before: the reading doesn't lower
  it, and the SQL doesn't convert it where it meets another text. `valueWhenNull`
  converts it already.

## Type system: `asInt` of an int whose value has decimals

- **What:** decide whether `asInt()` (and `asBigint()`) of an `int` rounds too.
  The commitment of the library is that a number with decimals that goes through
  `asInt` is rounded.
- **Why deferred:** the maintainer will decide it with the rest of the type
  system.
- **Known:** `asInt()` of a `double` writes `cast(round(x) as integer)`; of an
  `int` it writes nothing, because the data type says it is already an integer.
  An `int` can still have decimals in SQL: a SQLite column of an `INTEGER`
  affinity that keeps `2.5`, or a fragment typed `int` whose SQL divides. Then
  the value read is rejected with `INVALID_VALUE_RECEIVED_FROM_DATABASE` (it is
  not taken silently), and `asInt()` doesn't help: rounding there would cost a
  cast in every `asInt()` of an `int`, which the rule of the cleanest SQL avoids
  when the type says it isn't needed.

## Type system: converting an exact decimal to another number

- **What:** decide whether the exact decimals (`stringDecimal`, `DecimalsType`)
  get `asInt`, `asBigint` and `asDouble`.
- **Why deferred:** the maintainer will decide it with the rest of the type
  system and the decimal libraries that will extend `DecimalsType`.
- **Known:** today a decimal has none of them, so the only way to an int, a
  bigint or a double is a fragment. Its `ceil`, `floor` and `round` keep the
  decimal (exact), its floating point functions give a `double`, and `sign` an
  `int`. With the commitment of `asInt`, an `asInt` or an `asBigint` of a decimal
  would round (`cast(round(x) as integer)`, as for a `double`), and an
  `asDouble` would say in its name or its documentation that it loses digits.
  The integers that work only with themselves (`bigint`, `IntegersType`,
  `IntegersType of 8 bytes`) have no `asInt` or `asDouble` either.

## A data type name the library doesn't know, at run time

- **What:** decide what happens when a method that takes a data type gets, at run
  time, a name that is not a built-in data type (`column('x', 'integer')` from
  JavaScript, or a value cast to `any`): today the value source is created from
  the class of its data type, which `src/typeSystem/dataTypeClasses.ts` gives,
  and an unknown name throws an `INTERNAL` error there, without saying it is the
  user's name.
- **Why deferred:** the maintainer will decide it with the rest of the runtime of
  the type system; TypeScript already rejects the name.
- **Known:** before the classes, the name travelled as a string to the SQL and
  the type adapters.

## Explicit divisions on exact numbers

- **What:** two divisions whose name says what happens when the query is
  written: an integer division for the integer types (`int`, `bigint`,
  `IntegersType`, `IntegersType of 8 bytes`), and for `DecimalsType` a division that says it
  loses precision and returns a `double` (a name like `divideAsDouble`, to be
  chosen then).
- **Why deferred:** the plain `divide` of a bigint doesn't give a bigint, and
  the division of two decimals isn't exact, so neither `bigint` nor
  `DecimalsType` offers `divide`: a plain `divide` on an exact type is never
  silently lossy. The explicit operations need their own design.
- **Known:** `DecimalsType` has no `divide`; its rejection is in the
  `types.negative` cells (`expressions.test.ts`).

## Splitting an insert by the parameter limit of each engine

- **What:** split a multi-row insert into several statements when it would pass
  the parameter limit of the engine or the driver.
- **Why deferred:** it needs a decision per engine, and it adds statements the
  user didn't write.
- **Known** (from the error mappers and their tests):
  - PostgreSQL: 65535 parameters per statement; postgres.js refuses 65534 or
    more, so 65533.
  - SQLite (default build): 32766 parameters.
  - SQL Server: 2100 parameters per request, and at most 1000 rows in one
    `values`.
  - Oracle: at most 1000 values in an `in` list (ORA-01795); a multi-row insert
    with too many binds fails with PLS-00183.
  - mysql2 and mariadb interpolate the values in the client (`query`), so the
    server sees no parameters.

## `in` lists sent as one parameter

- **What:** send the values of an `in` list as a single parameter
  (`= any($1)` on PostgreSQL, `json_each` on SQLite, `openjson` on SQL Server,
  and so on) instead of one parameter per value.
- **Why deferred:** the inventory per engine is done; the proposal is pending.

## Measuring and raising type coverage

- **What:** a measure of how much of the type surface the tests pin, and a round
  to raise it.
- **Why deferred:** not started.

## The overloads of a fragment function, measured

- **What:** measure what the 2^N call signatures of `FragmentFunction1..5`
  (one per combination of a value or a value of the query in each argument, 32
  for five; also the `IfValue` and `MaybeOptional` forms) cost the compiler,
  against a shape with fewer signatures, as
  [`src/COMPILER.md`](../src/COMPILER.md) says ("Not measured").
- **Why deferred:** it isn't a renaming to measure but another design of the
  signatures, which changes what a call infers, its hover and the text of its
  errors; it needs that design first. A trace bounds its share at about 1.2 %
  of the types.

## A cleanup proposal for dead code in `src/`

- **What:** a list of code in `src/` that no test reaches and that looks
  removable, for the maintainer to review.
- **Why deferred:** a guard without a typed input is often defence against
  values from JavaScript, JSON or `any` (see
  [`COVERAGE_RUNBOOK.md`](./COVERAGE_RUNBOOK.md)). Nothing is deleted without
  that review.

## Temporal values for the date and time types

- **What:** accepting and returning the values of JavaScript's `Temporal` for
  the date and time types: `Temporal.PlainDate` for `localDate`,
  `Temporal.PlainTime` for `localTime`, `Temporal.PlainDateTime` for
  `localDateTime`, and probably `Temporal.Instant` for the instant columns
  (`timestamptz`, `datetimeoffset`, Oracle `TIMESTAMP WITH TIME ZONE`).
- **Why deferred:** the work on dates in any time zone keeps `Date`, and makes
  it right first. Temporal comes after, with its own design.
- **Known (2026-11-08):**
  - `Temporal` is a global in Node 26.1 and Bun 1.4.4 (run), and TypeScript 7
    ships `lib.esnext.temporal.d.ts`. Not checked: Node 22 and 24, and which
    `lib` the library's consumers compile with.
  - A plain value has no zone, which is what these types mean: with it, the
    process zone stops mattering, and a wall clock that doesn't exist locally
    (the spring-forward hour) no longer moves.
  - The text the connections send for dates in any time zone (`'2024-01-14'`,
    `'09:15:30.000'`, a date-time with the process offset on PostgreSQL and SQL
    Server, without it on MySQL and MariaDB) is close to what Temporal's
    `toString()` gives; a Temporal value would send its own text, with no
    offset for a plain value.
  - Temporal holds nanoseconds and `Date` milliseconds: PostgreSQL keeps
    microseconds and SQL Server `datetime2` 100 ns. Keeping them on reading
    needs the driver's text, not its `Date`: the per-query parsers of PGlite,
    or the driver options that hand text. Rebuilding a `Date` from its UTC
    components, which the reading side of the time-zone work does on some
    drivers, is for `Date` only.
  - Places that check `instanceof Date` today: `transformValueToDB` /
    `transformValueFromDB` in the connections (`AbstractConnection`,
    `SqlServerConnection`, `OracleConnection`), the `inferType` of
    `MssqlPoolQueryRunner`, and the decode of `aggregateAsArray` JSON.
  - To decide then: whether the choice is per connection or per column type,
    how the TypeScript types of the three value sources change, and what
    `Temporal.ZonedDateTime` maps to (only Oracle `TIMESTAMP WITH TIME ZONE`
    keeps a region name).

## Other conventions of a `localTime` on Oracle

- **What:** Oracle has no type of a time alone, and the library keeps a
  `localTime` in a `TIMESTAMP` (or a `DATE`) on the fixed day 1970-01-01, and
  compares it with that day (`currentTime()` too), keeping the index of the
  column. Two things were left for later: a convention of the connection other
  than the fixed day, `INTERVAL DAY(0) TO SECOND(n)` (and a fixed day other
  than 1970-01-01, like 1900-01-01); and type adapters that give one column
  another convention than its connection.
- **Why deferred:** the fixed day is what almost every library does (jOOQ, JDBC
  and Hibernate with 1970-01-01; Django and Doctrine with 1900-01-01; AWS DMS
  maps a `TIME` to a `TIMESTAMP(0)`), and none compares only the time of the
  day. `INTERVAL DAY TO SECOND` as a time of the day is real but niche: schemas
  made from .NET (DataObjects.NET `TimeOnly`, Dapper.NodaTime.Oracle
  `LocalTime`, linq2db and Devart `TimeSpan`) and a well-known Stack Overflow
  answer; no library outside .NET does it. Its cost is high: node-oracledb
  gives it as an `IntervalDS` (a bare one as a bind fails with NJS-044, `{ val }`
  works; fetched as text, NJS-119; its typings lack the constructor), the
  date functions need `extract`, the JSON of an aggregate `to_char`, and mixing
  it with a `TIMESTAMP` needs a conversion. A convention per column only serves a
  mixed database, and each one adds comparisons between conventions the SQL
  builder would have to reconcile.
- **Known:** `DAY(0)` accepts negative values (a `CHECK` is needed) and
  `SECOND(0)` rounds the fraction (23:59:59.9 fails with ORA-01873); measured on
  Oracle 23 with node-oracledb 26, which decodes it without any time zone.

## `aggregateAsArrayDistinct` on MySQL

- **What:** offering `aggregateAsArrayDistinct` / `aggregateAsArrayOfOneColumnDistinct` on
  MySQL, which rejects `json_arrayagg(distinct …)` (1064 on 5.7, 8.0, 8.4, 26.10).
- **Why deferred:** on 8.0.14+ it works only in the subquery form, through a correlated
  derived table with the distinct inside (`(select json_arrayagg(a_1_.x) from (select distinct
  t.x … where t.fk = p.id) a_1_)`: same rows as `select distinct` for 7 data types, no extra
  cost). The grouped form (the aggregate in a query with `group by`) has no emission: JSON_TABLE
  over the group's `json_arrayagg` fails with 1210 and a correlated derived table with 1054. A
  method that works in one form and fails in the other; in principle not done.
- **Known:** measured 2026-11-10 on 5.7.44 (impossible: 1054), 8.0.46, 8.4.13 and 26.10.0.

## External dates to watch

- **PostgreSQL 19:** general availability planned for 2026-11-19. The `newest`
  image in [`lib/dockerImages.ts`](./lib/dockerImages.ts) is `postgres:18-alpine`.
- **Prisma 8 final:**
  [`docs/configuration/query-runners/combining-with-another-library.md`](../docs/configuration/query-runners/combining-with-another-library.md)
  cites `@prisma/orm-postgres` `8.0.0-rc.22`; re-check it on the final release.
- **Zensical 1.0:** the documentation is built with Zensical 0.1.x, pinned in
  `docs/requirements.txt` because it is still 0.x; it reads `mkdocs.yml` until its
  module system arrives. Raise the version by hand, and re-check the build when 1.0
  (or its module system) is released.
- **TypeScript 7.1 and tsrs 7.1 final:** `package.json` pins the release
  candidates, `typescript` `7.1.1-rc` (tsgo: `build`, `measure:compiler`,
  `validate:tests --compiler tsgo`) and `tsrs` `7.1.0-rc.1` (`validate`,
  `validate:tests`, the API of the tools through `test/lib/tsApi.ts`). When the
  finals ship, raise both, run `validate:tests` with each compiler, compare the
  diagnostics of the `types.negative` cells byte for byte and the `.d.ts` of
  `dist/`, and save a new baseline of `measure:compiler`.

## The code searcher: three improvements of its review

- **What:** three findings of the review of the searcher (`tests:where-is`) left
  for later:
  - `--ref-brand` presents `[impl]` as a brand of types, but `impl` is a symbol
    of run time (`Symbol('ts-sql-query.impl')`), not a mark (`declare const …:
    unique symbol` in `src/vocabulary/marks.ts`). The indexer should tell a
    `brand` (a `declare const` without initializer) from a `key` (a symbol
    created with `Symbol(...)`), and record an element access whose argument
    resolves to such a symbol (`obj[impl]`) as a `key-access`, so that "who reads
    the state of a table" has an answer; today only `x[impl].field` has one,
    through `--ref-property field`.
  - "exposed by" repeats a name when it comes from the real interface and from
    the simplified map (`--search limit` lists `SelectExpression` twice): mark the
    one of the map with a suffix, "(simplified)".
  - "Direct callers" repeats the same caller once per line (`--search addOrderBy
    --chain strict` lists `addOrderByClauseFromString` 14 times): group by caller,
    with the list of its lines.
- **Why deferred:** none changes what the searcher finds; the fixes of the same
  review that did were done first.
- **Known:** each one needs a check in `tests:where-is:check` that fails before
  the change and passes after, as the other findings of the review have.

## The second pass of `fmt`

- **What:** [`scripts/fmt.sh`](../scripts/fmt.sh) runs oxfmt twice; remove the
  second pass (and its note in `fmt --help` and in CLAUDE.md, "in two passes")
  when oxfmt reaches its own format in one.
- **Why deferred:** oxfmt 0.81.0, the version pinned in `package.json`, doesn't:
  a few member chains change again in a second pass. `fmt:check` runs one pass in
  check mode, so it passes only on what two passes wrote.
- **Known:** check it on each new version of oxfmt: from the tree before a
  format (`git show <rev>:<file>` to a scratch folder, with `.oxfmtrc.json`), run
  one pass and then `--check`; if every file passes on the whole of `src`, `test`
  and `scripts`, drop the second pass.

## `transaction(async () => …)` in the `-sync` cells

- **What:** the `-sync` cells keep `await conn.transaction(async () => …)` (about
  1 540 lines in 120 files of the 20 `-sync` cells, commented-out tests included):
  a transaction whose function is `async`. Making them synchronous means writing
  the function without `async`, with `sync()` on each statement inside it, and
  the transaction itself in `sync()`.
- **Why deferred:** it isn't the rewrite `await` → `sync()` that
  `tests:sync-transform` does: with an `async` function the transaction resolves
  when the native promise of that function does, which `sync()` can't unwrap, so
  the tool and the rule `sync-pending` of `tests:audit` leave these `await` on
  purpose. It is a rewrite of each body, a task of its own.
- **Known:** until then those tests check the transaction on a synchronous
  runner through the asynchronous form, not that it runs synchronously.

## Geometry types

- **What:** data types for geometries (points, lines, polygons) and their
  functions, on the databases that have them (PostGIS on PostgreSQL, MySQL and
  MariaDB spatial types, SQL Server `geometry`/`geography`, Oracle
  `SDO_GEOMETRY`, SpatiaLite).
- **Why deferred:** the library has no geometry data type yet; the maintainer
  will design it in a later piece of work.
- **Known:** today a value of a data type of the user without a conversion that
  is an object is sent as its JSON text on MySQL and MariaDB, in a query the
  library builds. The mariadb driver alone would turn an object with the shape of
  GeoJSON (`{ type: 'Point', coordinates: [...] }`) into a geometry
  (`ST_PointFromText(...)`); the library no longer lets it, so a geometry type
  will have to say how its values are sent and read on each database.
