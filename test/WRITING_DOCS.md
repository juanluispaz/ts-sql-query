# Writing and validating documentation

How a page of [`docs/`](../docs/) is written, reviewed and validated. It is kept in `test/` because `docs/` is
published. The short form of these rules is in [`CLAUDE.md`](../CLAUDE.md#writing-and-validating-documentation).

The reader knows TypeScript and has used SQL, but doesn't have it fresh. A page must let them recall what each thing is, why it exists and when to choose it, and find everything the feature offers. [`docs/queries/compound-select.md`](../docs/queries/compound-select.md) and [`docs/queries/select-page.md`](../docs/queries/select-page.md) are the models.

## How a page reads

- It opens saying what the thing is and which questions it answers, in the reader's words, and what it can be confused with. Then what each option does, with one small worked example of data and result, when to choose each one and what it costs, what applies to what, and availability per database when it varies.
- Plain short sentences. Say what happens, not what the library "allows you to". No marketing, no filler, no internals, tests or `src/` paths in the prose of a user page. A warning box only for what can really surprise.
- **A query goes with its SQL and its parameters**, so the reader can turn to what they know. Only an example about an error that sends nothing goes without.
- Say which object has each method or option (a value, the connection, the query runner, the pool). Where a page asks for something on the pool or the session, it shows the hook of the driver that does it, or links to it. Expand an acronym the first time, and explain the SQL concept the page is about. Keep apart what belongs to the schema and what belongs to the connection.
- A table when several things are compared on the same axes, and it must be complete. A page that names a word or option shows where it goes in the code.
- Sections in the order the reader needs: the everyday first, nothing that interrupts a topic or depends on something explained later. A title says what the section has; don't keep a bad one to protect an anchor. When a page moves, add it to `redirect_maps` in `mkdocs.yml`, which redirects files and not anchors.
- A typical way of doing something isn't the rule, and "on every database" needs all of them.

## Where things go

`docs/queries` is what the query builder and the expressions do in the usual scenario: the `*IfValue` methods, the ignorable expressions and the order by, with sections that make the rest discoverable. `docs/dynamic` lets the reader discover every dynamic capability, with the complementary functions and types and the cases of dynamism, and it repeats what it needs to read coherently. Handling dynamic queries properly is a merit of this library: tell it with facts. Never describe the library by comparison with other libraries or drivers, on any page. Declarative queries come first: building conditions with `if`s is for the cases that need it.

## Scope of a page

don't turn a page into an SQL course. A complex or advanced feature may deserve its own page; leave a short section with a link where a reader would look first. Don't remove a type or a list that a table replaces unless the table has everything they had.

## Tabs and code of the examples

- The per-database tabs are synced across the site: fixed labels in a fixed order, `=== "MariaDB"`, `=== "MySQL"`, `=== "Oracle"`, `===+ "PostgreSQL"` (the default), `=== "SQLite"`, `=== "SQL Server"`. Never combine two in one tab ("MySQL / MariaDB"). A `<name>` in a heading breaks its slug.
- Each `.join(x).on(...)`, `.innerJoin(...)` or `.leftJoin(...)` goes on its own line with its `.on`, never on the line of `selectFrom(...)`.
- The examples of the docs use the tables the doc-code templates declare (`tCustomer`, `tCompany`, … in `test/templates/doc-code/newest/documentation/<db>.ts`); the `docs.*` tests use the domain tables with the same shape, and the values of `test/db/<db>/domain/seed.sql`.

## Everything stated has a source

Library behaviour: the code and a run. Engines and versions: [`test/ENGINE_SUPPORT.md`](./ENGINE_SUPPORT.md), [`test/LIMITATIONS.md`](./LIMITATIONS.md), the SQL builders, the markers of the matrix, or a real run. Without a source, don't state it. Inventory what the feature offers from the types before writing: what is offered and not explained is a gap. Check the signatures of `docs/api/*` against the types.

## A bug is not a warning

When something surprises a reader, gives different results per database or contradicts its types, stop. Reproduce it on a real engine with a minimal case, compile it too, and bring what happens, the evidence, the severity and a recommendation. It may be a gap of the documentation and the intended behaviour, so don't change behaviour that a test fixes on purpose without asking.

## Before changing a snapshot, ask what that test proves

A test that only compares SQL text doesn't prove the query does what its name says: make the failing test meaningful, with real rows, before fixing anything. Never make a function stop doing what its name promises, nor make a query worse, to satisfy a test or a rare case. Say where you'd touch before writing, and keep the change to what's needed.

## How deep to test what a page says

Reviewing documentation has found more real bugs than most test rounds, because it asks what each thing promises. Keep that depth:
- **A claim isn't checked until it has run.** Each statement of behaviour gets a run: a worked table of results is produced by running it, not by reasoning, and a list of what a function accepts or rejects is tried value by value.
- **Compile it too.** Whether the types allow a case matters as much as what it does: write the probe, read the real error, and use `assertType<Exact<...>>` to pin the type. Add the rejected forms to the `types.negative` cells. A mock test proves the SQL text and nothing about the result.
- **Check rows, not only SQL.** For anything whose name promises a behaviour (`Insensitive`, `IfValue`, a page, a count), assert the rows on a real engine, with data that shows the difference: mixed case for `Insensitive`, a null in the list for `notIn`, a value with a wildcard for `contains`. Use a setting that really is what the test says it is: `collate "C"` proves nothing about insensitivity.
- **Probe every engine and version the claim covers.** A temporary test with raw SQL through `(ctx.conn as any).queryRunner` in `<db>/<version>/<connector>`, run with `--docker --docker-version closest`, answers what an engine really does; delete it afterwards and check `git status`. Compare at least the oldest and newest tier: PostgreSQL 17 and 18 differ in what `like` accepts, and MySQL 5.7 in what a parameter's collation does. PGlite and the sync cells have limits of their own.
- **Try the edges the reader will meet:** empty list, empty string, `null`, `undefined`, `0`, a value of another shape from JSON, text that looks like a number or a date, a one-letter name, a row without a match, a transaction refused before it begins, a wrapper around the runner, process time zone other than UTC set at launch (the suite pins UTC late, so it needs a spawned process).
- **Follow a surprise to its cause.** Before calling something a bug or a limit, find why: the history (`git log -S`, `git log -L`), who reads the method, what the driver does, what the engine's documentation says. A name or a test can be the wrong part; so can a remembered fact. Check it against the code and bring the evidence.
- **Read every failure.** An old tier failing is usually an engine limit: say which, with its marker and an entry in [`test/ENGINE_SUPPORT.md`](./ENGINE_SUPPORT.md), and never mark before seeing the real error. A test that passes alone and failed in a whole run is flaky, environmental, or depends on what ran before it (state shared through a cache or a connection): rerun it alone, then with the tests before it in pairs (`--test-name-pattern '(a|b)'`), and say which. Discard any run that overlapped another heavy job.
- **A fix isn't done until the same run would have caught it:** the test fails before the fix and passes after, on the engine where it happened. After a change touching SQL text, check with a script that the snapshot diff has only the expected change, and don't accept a mass rebake unread.

## Validating a change of documentation

One heavy job at a time:
1. Every new block of code has its test in `test/db/postgres/newest/pg/docs.<page>.test.ts`, with `// doc-start` and `// doc-end`, values of the real seed in `test/db/<db>/domain/seed.sql`, and snapshots left empty to be baked. The blocks of the docs are compiled and their SQL asserted by `bun run codegen:doc-code`, each block on its own against `test/templates/doc-code/newest/documentation/<db>.ts`: see [`test/DOC_CODE_EXTRACTOR.md`](./DOC_CODE_EXTRACTOR.md). The generated cells are gitignored, so without regenerating them a stale file hides errors.
2. Propagate to the cells of each database, adapting what a dialect doesn't offer or marking it with `NOT-APPLICABLE` (not typed there) or `NOT-SUPPORTED` (an engine or version limit), with a new limit in [`test/ENGINE_SUPPORT.md`](./ENGINE_SUPPORT.md). In `-sync` cells, `sync()` replaces `await`: a copied `await` passes there without checking that the query runs synchronously, and `tests:audit` (rule `sync-pending`) rejects the `await` of a promise of the connection (a query, `beginTransaction`, `commit`, `rollback`, `transaction(() => …)`); what it leaves on purpose is in [`test/lib/audit/AUDIT.md` § `sync-pending`](./lib/audit/AUDIT.md#sync-pending--a--sync-cell-file-still-in-the-asynchronous-form). A new test name goes in all cells, and `tests:audit` checks it. `tests:propagate`, `tests:mark` and `tests:sync-transform` do this mechanically (see their `--help`), and `docs:sql-tabs` writes the SQL tabs of a page's new blocks.
3. `bun run codegen:doc-code`, then `bun run validate:tests` (it stops at the first connector with errors, so repeat until it says all type-checked OK), `bun run tests`, `bun run tests:audit` and `bun run docs:check`. The audit tolerates `as any` and casts only in a test of exceptions through a helper with a `catch`, and treats `objectContaining` or `toContain` as weak matchers. `python3 scripts/llms.py --update-agents` updates the sizes in `docs/AGENTS.md`, and a new page must join an area of `scripts/llms.py`.
4. New tests on real engines, per version: `bun run tests '<db>/<version>/*/<file>.test.ts' --docker --docker-version closest`, one version at a time, and SQLite and PGlite with `--wasm`, leaving the containers running. Before publishing, the whole matrix on real engines too, with `npm run tests -- --run-connectors native`. If the Docker disk fills up during a whole `--docker --wasm` run, run it per database, stopping the containers in between. A failure with `No space left on device` isn't a result.
5. Read the exit code of each step: `cmd | tail` hides it. Don't commit on a run you haven't read whole, and a script that commits on green must cover every step that ran.

## Reviewing docs with agents

an agent reviewing a page touches only that page and its `test/db/postgres/newest/pg/docs.<page>.test.ts`. It runs no `tsc`, `validate*`, full matrix, audit, index or docker. It may bake its own file, and run temporary copies on `postgres/newest/pglite` with `--wasm` or on `sqlite/newest/bun_sqlite`, which it deletes afterwards. It reports a suspected bug with a reproduction and writes nothing about it in the page. The coordinator propagates to the other cells; the reference cell of each database is `postgres/newest/pg`, `mysql/newest/mysql2`, `mariadb/newest/mariadb`, `sqlite/newest/bun_sqlite`, `sqlserver/newest/mssql` and `oracle/newest/oracledb`. MySQL and MariaDB use `onConflictDoUpdateSet`, not `onConflictOn`. A cell where every use of an import is commented out needs a `void` footer for it (see [`test/WRITING_TESTS.md` § Imports used only from commented-out blocks](./WRITING_TESTS.md#imports-used-only-from-commented-out-blocks)).

## Reporting

start with the result, say what was validated and how with real numbers and what wasn't, and separate what was confirmed from what was only read. Don't relay what an agent says as a fact: read it and check what matters. Say when pages were checked through agents' reports and not line by line. End with numbered decisions and a recommendation for each. The agent manages git: it commits each coherent package of work when it is done, without asking, and never pushes; an intermediate commit doesn't have to compile nor pass the tests, the end of the work does. Keep bug fixes and docs in separate commits. While an agent edits the same tree, stage the exact files you changed, never a directory, and read `git diff --cached --stat` before committing: an agent's unfinished work never goes into your commit. When a tool call is denied, don't tell an agent to retry it nor do it through another one: stop that line of work, note it where the maintainer reviews the work, and ask. A remark of the maintainer on a page applies to that page first, and then becomes a rule for the others.
