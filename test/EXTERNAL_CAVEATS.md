# `test/` — per-dialect and per-driver caveats, as wired in today's matrix

**How each dialect / driver constraint is handled in the matrix right
now**: which tests it disables and where, which workaround is already
built into a runner, and what to re-check when the matrix grows a cell.
It is the operational companion to the three cause-based catalogues — it
answers *"what does this mean for the cell I'm writing?"*, not *"whose
fault is it?"*.

Most of what it documents is a **typed narrowing**: the library
deliberately does not expose `.returning(...)` on `MySqlConnection`,
`oldValues()` on `SqliteConnection`, `onConflictOn(...)` on
`MariaDBConnection`, … Those are `// NOT-APPLICABLE:` dialect boundaries
— the call cannot even be written — which is why they are tracked by
symmetry rather than by a catalogue of their own.

A constraint where the call **compiles** and the engine or the driver refuses
it belongs in [`ENGINE_SUPPORT.md`](./ENGINE_SUPPORT.md), and one this
repository could close in [`LIMITATIONS.md`](./LIMITATIONS.md)
([§ The decision rule](./LIMITATIONS.md#the-decision-rule)).

Treat the notes below as a checklist when the matrix is extended; the
end-to-end recipe for adding a database / connector / version is
[`NEW_DATABASE.md`](./NEW_DATABASE.md).

## How the constraints surface today

A test that a constraint disables is commented out in the cell with its full
body, under one of the four markers
([`LIMITATIONS.md` § The decision rule](./LIMITATIONS.md#the-decision-rule)).
Which tests they are isn't listed here: the index gives them, per cell.

```bash
bun run tests:where-is --search <any-api> --cell-caveats summary           # the map: each cell with its counts
bun run tests:where-is --search <any-api> --cell-caveats full --coord '<cells>'   # the markers of those cells
grep -rnE '^ +// NOT-APPLICABLE' test/db/<db>/newest/*/                     # without the index
```

## Dialect-specific notes (already wired in today's matrix)

### MySQL — no INSERT/UPDATE/DELETE RETURNING

MySQL has no RETURNING clause, so the library does not type
`.returning({...})` / `.returningOneColumn(...)` on `MySqlConnection` at
all: a `// NOT-APPLICABLE:` dialect boundary. If a future MySQL adds it
**and the library types it**, uncomment those tests in the cells of that
version.

### Oracle — no INSERT ... ON CONFLICT

Oracle has no equivalent of `INSERT ... ON CONFLICT DO NOTHING/UPDATE`, so
the on-conflict methods aren't typed there.

### Oracle — isolation level OR access mode, not both

`OracleConnection.isolationLevel(...)` accepts the isolation level
*or* the access mode, not both: a call with both
(`isolationLevel('snapshot', 'read only')`) is commented out, or written with
one argument.

### Oracle — a read only transaction refuses a table changed moments before

Oracle rejects a read only transaction that reads a table created or
changed moments before, with ORA-01466. The read only tests on Oracle select
without a table (`selectFromNoTable()` in
`docs:transaction/access-mode`, `select 1 from dual` in the runner
contract).

### SQL Server — no INSERT ... ON CONFLICT

As on Oracle.

### SQL Server — `isolationLevel(level)` only, no access mode

`SqlServerConnection.isolationLevel(...)` is typed with one argument
(the level); SQL Server's access modes (`read write` / `read only`)
are not exposed.

### MariaDB — bare `.onConflictDoUpdateSet({...})` only

MariaDB upserts on any unique-key conflict; you don't specify a
target. The library exposes the bare form on MariaDBConnection but
*not* the targeted `onConflictOn(col).doUpdateSet({...})` form.

### PostgreSQL — targeted upsert required (no bare form)

PostgreSQL requires a target: `.onConflictOn(col).doUpdateSet({...})` or
`.onConflictOnConstraint(name).doUpdateSet({...})`. The bare
`.onConflictDoUpdateSet({...})` form is not typed on `PostgreSqlConnection`, so
the call doesn't compile, a `// NOT-APPLICABLE:` boundary with its negative in
the dialect's `types.negative/`.

### SQLite — no `update returning old values`, no `delete using`

`tTable.oldValues()` is only typed on PostgreSqlConnection,
MariaDBConnection and SqlServerConnection, and `deleteFrom(...).using(...)`
is not available on SQLite.

### SQLite — no isolation-level method

`SqliteConnection` doesn't expose `isolationLevel(...)` (sqlite's
only mode is "serializable", set implicitly).

## Connectors not in the matrix today

A driver with a query runner in the public exports but no
`test/db/<db>/<version>/<connector>/` cell would be listed here; none is today.
Cells go one per driver, so a runner over the same driver as a cell has none of
its own: the single-connection `PgQueryRunner`, `MySql2QueryRunner`,
`MariaDBQueryRunner` and `OracleDBQueryRunner`, and the `*PoolPromise` twins
`MssqlPoolPromiseQueryRunner` and `OracleDBPoolPromiseQueryRunner`, are exercised
by the query-runner tests ([`RUNNER_TESTS.md`](./RUNNER_TESTS.md)). `extras/sync`
is covered by the `<connector>-sync` cells inside the main matrix
(`better-sqlite3-sync`, `bun_sqlite-sync`, `node_sqlite-sync`,
`sqlite-wasm-OO1-sync`).

When one is added to the main matrix:

1. Create the cell folder under the appropriate database following
   [`NEW_DATABASE.md`](./NEW_DATABASE.md).
2. Copy every `docs.*.test.ts` from a sibling cell of the same database.
3. Run `bun run tests <db>/<version>/<connector> --update-snapshots`
   to bake per-cell SQL.
4. Triage compile errors → comment out the offending tests with the
   one-line reason. Cross-reference the dialect notes above so you
   don't re-discover constraints already characterised in another
   cell of the same database.
5. Run `bun run tests:audit` and `bun run validate:tests` before
   merging.

## Connection-subclass patterns and the `docs.*` tests

A handful of features documented in `docs/` require an EqualableType `DBConnection`
subclass — they extend `transformValueFromDB` / `transformValueToDB` or expose
typed helper methods built with `buildFragmentWithArgs`. The shared domain
(`test/db/<db>/domain/connection.ts`) carries what the matrix covers of them, and
those tests live outside the `docs.*` files:

- **`buildFragmentWithArgs` / `buildFragmentWithArgsIfValue` / `buildFragmentWithMaybeOptionalArgs`**
  (docs/queries/sql-fragments.md, "Reusable fragments" /
  "Conditional fragments" / "Nullable fragments"). All three are
  `protected` on AbstractConnection; the domain's `DBConnection` exposes helpers
  built with them, covered by `fragments.with-args.test.ts`.
- **Public ids (id-manipulation.md)** — a data type of the user that
  encrypts or signs the id, covered by `docs.advanced.id-manipulation.test.ts`.
  The `IDEncrypter` of version 1 is exercised directly there
  (`docs-extra:id-manipulation/encrypter-…`).
- **createTableOrViewCustomization** (sql-fragments.md "Table or view
  customization") — defines alternative renderings for table
  references. Declared on the domain's `DBConnection`, covered by
  `select.table-customization.test.ts` and
  `select.table-customization-positions.test.ts`.

## Operational checklist when adding a new connector or version

The end-to-end recipe lives in [`NEW_DATABASE.md`](./NEW_DATABASE.md) —
follow it rather than a copy that drifts. Two things it does **not**
cover, because they are this file's subject:

1. **Triage the compile errors against the "Dialect-specific notes"
   above.** A cell that matches the new dialect on commented-out tests
   usually points at the same typed narrowing; reuse its reason instead
   of re-deriving one.
2. **Re-check the [`ENGINE_SUPPORT.md`](./ENGINE_SUPPORT.md) entries for
   that engine and version.** A new version tier inherits every gate at
   or above its engine release — that is what decides which tests it can
   run at all.
