# The bench of the hot path

`bench` measures what the library does on every query, without a database: building the SQL, converting the values
and reading the rows of the result. The queries run on a `MockQueryRunner` that imitates `PgPoolQueryRunner`, on a
`PostgreSqlConnection` with the tables of [`schema.ts`](./schema.ts); `build.mysql-update` and `build.mysql-update-reading-columns` on a `MySqlConnection`, `build.sqlite-select-joins` on a
`SqliteConnection`, `build.oracle-select-joins` on an `OracleConnection`, the cases that name a database on its connection, and
the `run.*` cases on the real query runner of a pool (`PgPoolQueryRunner`, `MySql2PoolQueryRunner`,
`MssqlPoolPromiseQueryRunner`) over a stand-in of the pool of its driver (below). For each case it gives the time
per operation, the bytes allocated per operation (the garbage the GC will have to collect) and the passes of the GC.
The `retain.*` cases measure something else: the memory a long-lived connection keeps per query (below).

It is a small process, not a heavy job: it can run next to reading and editing, but not next to a heavy job (a
`tests` run, a `tsc`), which would make its numbers meaningless.

## Running it

```bash
bun run bench                       # on Bun
npm run bench                       # on Node (tsx, with --expose-gc)
bun run bench --quick               # few iterations: to try the bench, the numbers are noisy
bun run bench --filter '^read\.'    # only the cases whose name matches
bun run bench --save-baseline       # also keep the results as the baseline of this runtime
bun run bench --list                # the cases
bun run bench --help                # every option
```

Under npm the options go after `--`: `npm run bench -- --quick`. Options: `--filter <regex>`, `--rounds <n>` (11 by
default, 3 with `--quick`), `--round-ms <ms>` (target duration of a round, 100 by default, 10 with `--quick`),
`--quick`, `--json <file>`, `--save-baseline`, `--no-compare`, `--list`.

A full run takes about 25 s on Bun (each case also runs a child process, see below) and 20 s on Node.

## How a case is measured

1. `setup()` prepares the case (connection, tables, rows of the mock, a query already built for the `read` cases).
2. Warm-up: the operation runs for 300 ms (30 ms with `--quick`), so the JIT optimizes it.
3. Calibration: the number of operations of a round (`ops/round`) is the one that takes `--round-ms`.
4. Rounds: before each one a full GC (Node: `gc()`, Bun: `Bun.gc(true)`); then the operations of the round, timed with
   `performance.now()`. An asynchronous case (`read.*`, `convert.read-*`) awaits each operation.

The table gives the median of the rounds and `±%`, half of the range between the fastest and the slowest round, in % of
the median.

## What each runtime measures

| Measure | Node | Bun |
|---|---|---|
| time/op | median of the rounds | median of the rounds |
| bytes/op | `total_allocated_bytes` of `v8.getHeapStatistics()`, the counter of every byte V8 allocated, read before and after each round. Exact, but it advances in steps of the linear allocation buffer (~256 KiB), so a round must allocate much more than that: with rounds of 100 ms it is within 1% | JSC has no counter of allocated bytes, and the size of its heap only changes when it collects. Each case is measured again in a child process with the GC turned off (`BUN_JSC_useGC=0`): nothing is freed, so the growth of `heapCapacity` (of `bun:jsc`'s `heapStats()`) during N operations is what they allocated, to the 16 KiB block. The child warms up for 200 ms (at least 500 operations, at most 20 000), because the low tiers of the JIT allocate bigger objects for a constructor with a long chain of classes, and runs 5 rounds of the operations that allocate ~4 MiB. Within ~1–2%, except for the cases whose allocation changes with the tier of the JIT |
| GC/round, GC ms/round | passes of the GC (scavenges and full collections) that started during the round, and their time, from a `PerformanceObserver` of `gc` entries | n/a: JSC exposes no event nor counter of its passes |

The two runtimes allocate differently (Node, without pointer compression, uses 8 bytes per field; JSC has other object
layouts), so their numbers are not comparable with each other: compare a runtime only with itself. That's why each
runtime has its own baseline. The measures of time include what the operation costs in each runtime: on Node, a case
can be several times slower than on Bun, and that is a result, not an error of the bench.

What the mock leaves out: the conversions the real query runner does with the driver (the text of a `Date` or of a
Temporal value for pg, for example) happen at execution in the runner, on a copy of the parameters, and the mock doesn't
do them. The cases measure the library: the conversions of the connection, the SQL, the context of the query and the
reading of the rows.

## Reading the comparison

The results always go to `.bench/last.json` (or `--json <file>`). With `--save-baseline` they also go to
`.bench/baseline.<runtime>.json`. When a baseline of the same runtime exists, the table has two more columns:

- `Δ time`, the difference of the median time/op, in %;
- `Δ bytes`, the difference of the median bytes/op, in %.

A difference is marked `▲` (worse) or `▼` (better) when it is out of the noise:

- time: more than 10% and more than the `±%` of both runs added;
- bytes: more than 2%, more than 64 bytes and more than the `±%` of both runs added.

The baseline says which runtime, version and date it comes from, and whether it was a `--quick` run. Save it on a quiet
machine: a baseline taken under load has a wide `±%`, which hides real differences later.

## Noise

Measured on the reference machine (macOS, Apple Silicon, Bun 1.4.5, Node 26.13.1), with other processes running, with
two or three full runs one after the other:

- Bun: time/op moved between runs by +2% to +13%, mostly in the same direction for every case (the machine drifts), with
  a `±%` within a run of 1–8% (up to 19% for `build.insert-many`). bytes/op moved by less than 1%, 2.3% for
  `build.dynamic-condition`, whose `±%` is the widest (~16%).
- Node: on a quiet run, time/op moved by less than ±7% (a run under load had `±%` of 30–70% in its first cases, and the
  comparison with it flagged nothing but one case, as it should). bytes/op moved by less than ±2%. 0 to 3 passes of the
  GC per round of 100 ms.

So a difference in time below 10% needs several runs, alternating the two versions, to be believed; a difference in
bytes of a few % is real.

A case can give another time alone (`--filter`) than in a full run, because the cases share the optimizations of the
JIT: `read.nested-projection-100` gave ~50 µs alone and ~74 µs in the full run on Bun. Compare a full run with a full
run, and a filtered one with the same filter.

The insert of several rows has no hot spot left to remove: its time is spread over the context of each parameter, the
type adapters and the questions of family. A rewrite was estimated at 18 to 28 % less time, without its protections and
touching every dialect, and it was dropped.

## The cases

| Name | What it does |
|---|---|
| `build.select-simple` | select of 4 columns with 2 conditions and an order by |
| `build.select-joins` | select with an inner join and a left join |
| `build.select-nested-projection` | select with joins and objects nested 3 levels deep |
| `build.compound-union` | union of two selects, ordered and limited |
| `build.insert-many` | insert of 20 rows of 7 columns |
| `build.update-set-variants` | update with `set`, `setIfValue`, `setIfNotSet` and `ignoreIfSet` |
| `build.mysql-update` | update of 4 columns with a where on MySQL, whose set is checked for assignments that read each other |
| `build.mysql-update-reading-columns` | update of 4 columns on MySQL, 3 of them computed from the column they write: the set is analysed for assignments that read each other, and none does |
| `build.sqlite-select-joins` | select on SQLite with an inner join, comparisons of boolean columns, a concat and a `valueWhenNull` |
| `build.oracle-select-joins` | the same select on Oracle |
| `build.group-by-having` | select with an inner join, a group by, a having and an order by |
| `build.mysql-group-by-having`, `build.sqlserver-group-by-having`, `build.oracle-group-by-having` | a group by with a having and an order by on MySQL, SQL Server and Oracle |
| `build.having-select` | a `having(columns => …)` that reads a column of the select inside a select: the derived table |
| `build.mysql-group-by-select`, `build.oracle-group-by-select` | a correlated select in the group by: by its position on MySQL, in an outer apply on Oracle |
| `build.connection-per-query` | a new connection for each operation, as with a connection per request |
| `build.dynamic-condition` | where from `dynamicConditionFor` with `or`, `in` and 5 operators |
| `convert.params-date` | 20 `Date` parameters (`localDate`, `localDateTime`) |
| `convert.params-decimal` | 20 decimal parameters (`stringDecimal`, `dnumDecimal`) |
| `convert.params-temporal` | 20 Temporal parameters (`plainDate`, `instant`, `plainDateTime`) |
| `convert.read-date` | reads 100 rows of `localDate` and `localDateTime` given as text |
| `convert.read-decimal` | reads 100 rows of `stringDecimal` and `dnumDecimal` given as text |
| `convert.read-temporal` | reads 100 rows of `plainDate`, `instant` and `plainDateTime` given as text |
| `read.nested-projection-100` | reads 100 rows of a projection nested 3 levels deep |
| `read.aggregate-array` | reads 20 rows, each one with an `aggregateAsArray` of 10 objects (JSON text) |
| `read.aggregate-array-in-object` | the same, with the array inside an object of the projection |
| `run.pg-pool-select` | executes a select by id on a `PgPoolQueryRunner` whose pool resolves 1 row |
| `run.mysql2-pool-select` | executes a select by id on a `MySql2PoolQueryRunner` whose pool gives 1 row |
| `run.mssql-pool-select` | executes a select by id on a `MssqlPoolPromiseQueryRunner` whose pool resolves 1 row |
| `run.pg-pool-one-column-100` | executes a select of one column on a `PgPoolQueryRunner` whose pool resolves 100 rows |
| `retain.same-query` | memory kept per query: builds and executes the same select, on a `MockQueryRunner` |
| `retain.distinct-sql` | memory kept per query: each select has another alias of the table, so another SQL text |
| `retain.distinct-tables` | memory kept per query: each select is on a new table of one class, with another name |
| `retain.pg-pool-same-query` | memory kept per query: the same select on a `PgPoolQueryRunner` over its stand-in pool |

The `build.*` and `convert.params-*` cases build a new query on each operation and call `query()` and `params()`. The
`read.*` and `convert.read-*` cases build the query once in `setup()` and execute it on each operation: a built query
keeps its SQL, so the operation measures the execution and the reading of the rows the mock returns, not the building.
The Temporal cases are skipped, with a warning, in a runtime without a global `Temporal`.

The `run.*` cases measure what the query runner of a pool adds to each execution: taking a client, the query runner
over it, the execution and the shape of the rows, and giving the client back. Their pools (`createPgPoolConnection`,
`createMySql2PoolConnection` and `createMssqlPoolConnection` in [`schema.ts`](./schema.ts)) are stand-ins of the pools
of pg, mysql2 and mssql: they give the same client each time, as a pool gives back the clients it keeps, and its query
resolves the rows given, without a database. They also measure what every execution costs, like the place in the code
where the query was executed.

## Retained memory: the `retain.*` cases

A long-lived connection must not keep anything per query: a cache keyed by the SQL text or by a table, a query runner
kept per execution, a listener never removed. Each `retain.*` case runs on one connection created in `setup()`:

1. A round of 50 000 operations that is not measured: what is created once (the code the JIT optimizes, what the first
   query prepares) is not what each query keeps; without it the first round on Node keeps 6–10 B per operation more.
2. Rounds of 50 000 operations (3, 1 with `--quick`). Before and after each one, two full collections (Node: `gc()`,
   Bun: `Bun.gc(true)`) and the heap still alive, `process.memoryUsage().heapUsed` on both runtimes. The growth divided
   by the operations is the memory each query kept.
3. The median of the rounds is compared with the limit of the case, 16 B per query: above it the case is `FAIL`, the
   bench says which on stderr and ends with exit code 1. They don't take part in the baseline comparison.

The results go to their own table, `retained/op` (median), `min`, `max`, `limit` and `result`. Measured on the
reference machine, every case keeps between −1 and 1 B per query on both runtimes, the noise of the heap; a query that
keeps one small object (~40 B) fails. On Node, without `--expose-gc` (which `npm run bench` passes), they are skipped.

## Adding a case

Add an entry to `cases` in [`cases.ts`](./cases.ts):

- `name`: `<group>.<what>`, stable. It is the key of the baseline: renaming a case loses its comparison.
- `description`: one line, shown by `--list`.
- `async`: `true` when the operation returns a promise (an execution).
- `skipReason` (optional): a function that returns why the case can't run in this runtime.
- `setup()`: prepares everything that is not measured and returns the operation. The operation returns its result, so
  the JIT can't drop the work.
- `retain` (optional): `{ ops, maxBytesPerOp }` makes it a case of retained memory (above) instead of time and
  allocation; the `retain.*` cases use `RETAIN` of [`cases.ts`](./cases.ts).

Import the library only from its public paths (`#ts-sql-query`, `#ts-sql-query/...`), and the tables from [`schema.ts`](./schema.ts)
(add columns or tables there when a case needs them). Run the new case with `--quick --filter <name>` on Bun and on
Node, then save the baselines again (`--save-baseline`), since an old baseline doesn't have it (`new` in the table).
The files of this folder are type-checked by `bun run validate:tests` (the program of the runners and environments).
