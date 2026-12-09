# `test/` — ts-sql-query test suite

The ts-sql-query test suite. It replaced the legacy example scripts of
`src/examples/`, removed once it covered what they proved.

This file is the **navigation map**. Pick the topic you need; jump to its
authoritative document.

## What the suite guarantees, per test

Each test goes through a single connection (`ctx.conn`) backed by either
the real driver-backed runner or a `MockQueryRunner`, and asserts:

1. The SQL string the builder emitted (`ctx.lastSql`) — inline snapshot.
2. The bound params (`ctx.lastParams`) — inline snapshot.
3. The exact TypeScript type of the result (no widening, no narrowing).
4. The returned value — `expect(result).toEqual(expected)` covers both
   modes because the mock is pre-primed (`ctx.mockNext(expected)`) with
   the same data the real seed contains.

Everything tested by the suite (except the compile-time negatives) runs
through the **same** code path in both modes, so anything that passes the
suite has potentially gone through the real database.

The suite's **purpose is real-DB validation**; the mock is the cheap
feedback loop and regression gate. See
[`DESIGN.md` § Real-DB validation](./DESIGN.md#real-db-validation) for the
`mock-validated` vs `real-validated` vocabulary the round-closing report
uses.

## Navigation map — read this when you want to …

### … understand what is and isn't allowed

| Want | Read |
|---|---|
| The rules every test must follow | [`DESIGN.md`](./DESIGN.md) |
| Why mock-only is suspicious (and the mirror-image variant) | [`DESIGN.md` § Mock-only is a smell](./DESIGN.md#mock-only-smell) |
| When `as any` is allowed | [`DESIGN.md` § The `as any` runtime-guard exception](./DESIGN.md#as-any-runtime-guard) |
| The symmetry rule + full-canonical-body discipline | [`DESIGN.md` § Symmetry rule](./DESIGN.md#symmetry-rule), [§ Full-canonical-body](./DESIGN.md#full-canonical-body) |

### … run things

| Want | Read |
|---|---|
| **Why you must never run two heavy jobs at once (non-negotiable)** | [`CLI.md` § One heavy job at a time](./CLI.md#one-heavy-job-at-a-time) |
| Run every check before a push (`gate`) or before publishing, against the real engines (`gate:real`), under the lock of the heavy jobs | [`CLI.md` § Gates](./CLI.md#gates); how a round of work is organised: [`MAINTAINING.md`](../MAINTAINING.md) |
| Quick `tests` commands and the inner-loop discipline | [`CLI.md`](./CLI.md) |
| Coverage runs and report formats (html, monocart, etc.) | [`CLI.md` § Coverage](./CLI.md#coverage) |
| Wall-time numbers for each invocation, bun vs vitest | [`BENCHMARKS.md`](./BENCHMARKS.md) |
| Measure the speed and the garbage of the library's hot path (build, convert, read; no database), and compare with a baseline (`bench`) | [`bench/README.md`](./bench/README.md) |
| Validate the documentation code examples (type-check + mock SQL tests of the doc snippets) | [`DOC_CODE_EXTRACTOR.md`](./DOC_CODE_EXTRACTOR.md) |
| Test the query runners directly (`test/runners/`, `tests:runners`) | [`RUNNER_TESTS.md`](./RUNNER_TESTS.md) |
| Test what needs an environment of its own: the process in other zones, a database outside UTC, every version of the engine (`test/environments/`, `tests:environments`) | [`ENVIRONMENT_TESTS.md`](./ENVIRONMENT_TESTS.md) |
| The shell scripts behind the CLIs | [`scripts/tests.sh`](../scripts/tests.sh) |

### … write or port a test

| Want | Read |
|---|---|
| Anatomy of a `.test.ts` file | [`WRITING_TESTS.md` § Anatomy](./WRITING_TESTS.md#anatomy-of-a-test-file) |
| Update inline snapshots | [`WRITING_TESTS.md` § Updating snapshots](./WRITING_TESTS.md#updating-snapshots) |
| Promote a test from mock-validated to real-validated | [`WRITING_TESTS.md` § Real-DB validation of one cell](./WRITING_TESTS.md#real-db-validation-of-one-cell) |
| Test a runtime guard the typer blocks | [`WRITING_TESTS.md` § Testing a runtime guard](./WRITING_TESTS.md#testing-a-runtime-guard-that-is-also-typed-at-compile-time) |
| Extend the shared project-management domain | [`WRITING_TESTS.md` § Extending the shared domain](./WRITING_TESTS.md#extending-the-shared-domain) |
| Write the test in the canonical cell when that cell can't compile it | [`WRITING_TESTS.md` § When the canonical cell can't compile the body](./WRITING_TESTS.md#when-the-canonical-cell-cant-compile-the-body) |
| Handle an import that only appears in a commented block | [`WRITING_TESTS.md` § Imports used only from commented-out blocks](./WRITING_TESTS.md#imports-used-only-from-commented-out-blocks) |
| Write a `docs:` snippet test | [`WRITING_TESTS.md` § Docs snippets](./WRITING_TESTS.md#docs-snippets) |
| Hand off a `src/` bug you discovered | [`WRITING_TESTS.md` § When a test surfaces a bug in `src/`](./WRITING_TESTS.md#when-a-test-surfaces-a-bug-in-src) |
| **Pick the right marker for a test you must disable** (bug · limitation · engine can't run it · dialect boundary) | [`LIMITATIONS.md` § The decision rule](./LIMITATIONS.md#the-decision-rule) |
| Write a negative type test | [`WRITING_TESTS.md` § Negative type tests](./WRITING_TESTS.md#negative-type-tests) |
| Type-check the test matrix (which command, RAM) | [`WRITING_TESTS.md` § Type-checking the test matrix](./WRITING_TESTS.md#type-checking-the-test-matrix) |

### … add a database, connector, or version

| Want | Read |
|---|---|
| End-to-end "add a new database" | [`NEW_DATABASE.md`](./NEW_DATABASE.md) |
| End-to-end "add a new connector" or "add a new compatibility version" | [`NEW_DATABASE.md`](./NEW_DATABASE.md) |
| The tree convention every database must satisfy | [`PER_DATABASE_LAYOUT.md`](./PER_DATABASE_LAYOUT.md) |
| The factory pattern in `runners.ts` | [`PER_DATABASE_LAYOUT.md` § `runners.ts`](./PER_DATABASE_LAYOUT.md#runnersts--per-connector-context-factories) |

### … generate tests from a coverage report (agent-driven round)

| Want | Read |
|---|---|
| The runbook itself | [`COVERAGE_RUNBOOK.md`](./COVERAGE_RUNBOOK.md) |
| The canonical-cell validation gate (pre-propagation review) | [`QUALITY_GATE.md`](./QUALITY_GATE.md) |
| The actual prompt the validation sub-agent receives | [`lib/canonical-cell-review-prompt.md`](./lib/canonical-cell-review-prompt.md) |
| The mechanical anti-cheat check (`tests:audit`) — running it, what a finding means, how to fix/suppress, how to propose a new pattern | [`TESTS_AUDIT.md`](./TESTS_AUDIT.md) |
| Catalogue of past failure modes with rules + gates | [`ANTIPATTERNS.md`](./ANTIPATTERNS.md) |
| Find where a symbol lives / is reached / explained / tested; verify an API exists before proposing a wave (`tests:where-is`, builds on `tests:index`) | [`CODE_SEARCH.md`](./CODE_SEARCH.md) |

### … detect missing tests from the type surface (agent-driven round)

The complement to the coverage round: instead of *"which lines never executed?"*
it asks *"which capability the types advertise is never asserted?"* — and finds
the type-vs-impl bugs coverage is blind to (a reachable-but-untested overload
whose emitted SQL / result type / value is wrong).

| Want | Read |
|---|---|
| The runbook itself (type-driven, multi-agent missing-tests audit) | [`TYPE_AUDIT_RUNBOOK.md`](./TYPE_AUDIT_RUNBOOK.md) |
| The unit (type-path) + the COVERED evidence bar | [`TYPE_AUDIT_RUNBOOK.md` § The unit](./TYPE_AUDIT_RUNBOOK.md#the-unit-the-type-path) |
| The degeneracy bar (output-coincidence ≠ coverage) | [`TYPE_AUDIT_RUNBOOK.md` § The degeneracy bar](./TYPE_AUDIT_RUNBOOK.md#the-degeneracy-bar) |
| Where the bugs hide (recurring themes to hunt) | [`TYPE_AUDIT_RUNBOOK.md` § Recurring themes](./TYPE_AUDIT_RUNBOOK.md#recurring-themes) |
| Turning a finding into a baked, propagated test (the generation half) | [`COVERAGE_RUNBOOK.md` § Proposing waves](./COVERAGE_RUNBOOK.md#proposing-waves) onward (identical regardless of how the gap was found) |

### … audit where the library and the engine quietly disagree (the semantic audit)

A third audit, on a different axis again. Coverage asks *"what isn't exercised?"*;
the type audit asks *"which advertised capability is never asserted?"*; this one
asks *"where does the library promise the user one thing and ask the database for
another — with nothing failing?"* It finds the defects a **green** matrix hides:
a declared `bigint` computed in floating point, a `getSeconds()` that returns 60,
an emitted literal the engine reads as an exact type. One round of it found 13
defects across 5 dialects, every one years old.

| Want | Read |
|---|---|
| The runbook itself (multi-agent, probe-driven) | [`SEMANTIC_AUDIT_RUNBOOK.md`](./SEMANTIC_AUDIT_RUNBOOK.md) |
| The unit (a promise the engine doesn't keep) | [`SEMANTIC_AUDIT_RUNBOOK.md` § The unit](./SEMANTIC_AUDIT_RUNBOOK.md#the-unit-a-promise-the-engine-doesnt-keep) |
| The evidence bar (PROBE, never reason) | [`SEMANTIC_AUDIT_RUNBOOK.md` § The evidence bar](./SEMANTIC_AUDIT_RUNBOOK.md#the-evidence-bar-probe-never-reason) |
| The highest-yield question (*which dialects hand-spell one concept, and do they agree?*) | [`SEMANTIC_AUDIT_RUNBOOK.md` § The four lenses](./SEMANTIC_AUDIT_RUNBOOK.md#the-four-lenses) |
| Fingerprints to grep for (a string `expected` on a numeric leaf, a rationalising comment, `Number(...)` laundering, a loose `toBeCloseTo`) | [`SEMANTIC_AUDIT_RUNBOOK.md` § Fingerprints](./SEMANTIC_AUDIT_RUNBOOK.md#fingerprints-that-have-paid-off) |
| **Where the round before you was wrong** (inherited verdicts, false filed premises, load-bearing "excess") | [`SEMANTIC_AUDIT_RUNBOOK.md` § Where the round before you was wrong](./SEMANTIC_AUDIT_RUNBOOK.md#where-the-round-before-you-was-wrong) |

### … find context fast (the searcher)

`tests:where-is` answers *"where does this symbol live / get reached /
get explained / get tested"* in one report. **Read
[`CODE_SEARCH.md`](./CODE_SEARCH.md) in full once at session start** —
doors, sections, tasks (`--for`) and reading conventions are all operational.
Pay special attention to
[§ "This tool vs. textual search"](./CODE_SEARCH.md#this-tool-vs-textual-search):
it is the gate that decides searcher vs grep per question. The hot spots
where the docs wire it into the flow are below — use them as quick
reminders, not as a substitute for reading the searcher doc once.

**Before you `grep`** — if your next move targets a symbol, type, member
or SQL token, the searcher already models it. Reach for one of these:

| If you were about to grep for… | Use this instead |
|---|---|
| a method / type / symbol name in `src/` (`virtualColumnFromFragment`) | `--search <name> --declared full` — every declaration site (the lesson the `Table.ts` miss taught: a bug entry can name two files when the symbol lives in three) |
| "what helper exists that contains this token?" (`NoTableOrViewRequired`) | `--search-pattern-summary '<token>'` — pick-list of every matching name with kind, visibility, count, sample |
| "who overrides / implements this?" | `--for overrides` — every declaration, each class that overrides or inherits it, the version gates |
| "who calls this from the public surface?" | `--for reach` — call-chain stopping at the first public caller |
| "from this signature, what types does it compose and where do they live?" | `--location-target types` (or `--ref-type-arg` for blast radius of a type alias) |
| "what dispatches on this `unique symbol` brand?" | `--location-target brand` or `--ref-brand` |
| a SQL token → the builder code that emits it | `--emits-keyword '<sql-fragment>'` |
| every place a name appears anywhere (high recall fallback) | `--name-search full` |

Grep still wins for **literal prose** (comments, doc bodies, `EXTERNAL_CAVEATS.md`
catalogues), **switch case literals** (`case 'x'`), **byte-anchored mass edits**
(perl/python on file positions) and **exact occurrence counts**. The rule of
thumb lives in [`CODE_SEARCH.md`](./CODE_SEARCH.md#this-tool-vs-textual-search).

Then, for the tasks of a round (`--for <task>`; the table of tasks is in [`CODE_SEARCH.md` § Tasks](./CODE_SEARCH.md#tasks----for-task)):

| Want | Command shape | Where it's wired |
|---|---|---|
| Verify an API exists before proposing a wave | `--search <api>` (the default report: classification + declarations) | [`COVERAGE_RUNBOOK.md` § Verify the API actually exists](./COVERAGE_RUNBOOK.md#verify-the-api-actually-exists), [`ANTIPATTERNS.md` § Hallucinated API](./ANTIPATTERNS.md#5-hallucinated-api), [`WRITING_TESTS.md` § When a test surfaces a bug](./WRITING_TESTS.md#when-a-test-surfaces-a-bug-in-src) |
| Plan a coverage wave (existing coverage + missing cells + markers) | `--for propagate` | [`COVERAGE_RUNBOOK.md` § Verify the existing test inventory](./COVERAGE_RUNBOOK.md#verify-the-existing-test-inventory) |
| Propagate the canonical to sibling cells (+ the markers of the target cells) | `--for propagate --coord '<cells>'` | [`COVERAGE_RUNBOOK.md` § Propagation](./COVERAGE_RUNBOOK.md#propagation), [`QUALITY_GATE.md`](./QUALITY_GATE.md) |
| Investigate a `src/` emission bug (every override + version gates; add `--emitted-sql summary` for the SQL the tests assert) | `--for overrides` | [`BUGS.md` § Common bug shapes](./BUGS.md#common-bug-shapes) |
| Investigate a `src/` type bug (overload, variance, assignability — the route is the signature, not the call-chain) | `--for type-bug` | [`BUGS.md` § Common bug shapes](./BUGS.md#common-bug-shapes) |
| Change a type and find everything that uses it | `--for type-change` | [`CODE_SEARCH.md` § Sections](./CODE_SEARCH.md#sections--one-levelled-flag-each-none-hides) (the `--ref-*` family) |
| After patching `src/`, find docs/tests/examples to refresh | `--emitted-sql full --docs full --tests detail --bugs` | [`BUGS.md` § When the fix lands](./BUGS.md) |
| Add or extend a compatibility-version cell | `--version-gates full --not-supported summary --tests summary` | [`NEW_DATABASE.md` § Adding a compatibility version](./NEW_DATABASE.md#adding-a-compatibility-version) |
| Add a `@ts-expect-error` rule, consistent with existing locks | `--neg-types full` | [`WRITING_TESTS.md` § Negative type tests](./WRITING_TESTS.md#negative-type-tests) |
| Browse declared caveats on cells (all four disabled-test categories per cell: `NOT-APPLICABLE`, `NOT-SUPPORTED`, `TODO[BUG]`, `TODO[LIMITATION]`) | `--cell-caveats summary` (or `full` with `--coord`) | [`LIMITATIONS.md`](./LIMITATIONS.md), [`ENGINE_SUPPORT.md`](./ENGINE_SUPPORT.md), [`EXTERNAL_CAVEATS.md`](./EXTERNAL_CAVEATS.md) |
| See which scenarios are validated with a MOCKED input (a live test using `ctx.mockOnlyConnection()`) | `--search <symbol> --mock-only summary` | [`DESIGN.md` § Mock-only smell](./DESIGN.md#mock-only-smell) |

`npm run tests:index:newest` builds the underlying index for the newest cells
(gitignored, low RAM — the day-to-day default); `npm run tests:index` builds the
full index (all version tiers + domain) when a query must reach an older tier.
The implementation references under `lib/codeSearcher/` and
`lib/codeIndexer/` are for the agent **modifying** the tools, not for
the agent consuming them.

### … know what's broken or limited

| Want | Read |
|---|---|
| Bugs in `src/` the suite has surfaced | [`BUGS.md`](./BUGS.md) |
| Work the maintainer decided to do later | [`DEFERRED.md`](./DEFERRED.md) |
| Deliberate gaps in `src/` (not bugs — declared limitations we could close) | [`LIMITATIONS.md`](./LIMITATIONS.md) |
| What the engine / this engine version / its build / the driver cannot run (permanent, not our backlog) | [`ENGINE_SUPPORT.md`](./ENGINE_SUPPORT.md) |
| How a per-dialect / per-driver caveat is wired today (which tests it disables, which workaround is already in the runner) | [`EXTERNAL_CAVEATS.md`](./EXTERNAL_CAVEATS.md) |

### … understand the infrastructure

| Want | Read |
|---|---|
| Every file under `test/lib/` (assertType, captureInterceptor, ctx, runtime shim, audit, setupTimezone, …) | [`TEST_LIB.md`](./TEST_LIB.md) |
| How the documentation code examples are tested — type-checked AND their SQL asserted via mock (the extractor, templates, simplified definitions) | [`DOC_CODE_EXTRACTOR.md`](./DOC_CODE_EXTRACTOR.md) |
| The mutation safety contract (`withRollback` / `withCommit` / `withReseed`) | [`TEST_LIB.md` § Mutation safety contract](./TEST_LIB.md#testcontextts--mutation-safety-contract) |
| How the code index is built / how to modify the indexer or searcher (schema, extractors, queries) | [`lib/codeIndexer/CODE_INDEXER.md`](./lib/codeIndexer/CODE_INDEXER.md), [`lib/codeSearcher/CODE_SEARCHER.md`](./lib/codeSearcher/CODE_SEARCHER.md) |
| The `tests:audit` tool — symmetry check + anti-cheat content rules, the severity model, the `tests-audit-disable-*` suppression | [`lib/audit/AUDIT.md`](./lib/audit/AUDIT.md) |
| How the mock of a cell imitates its real runner | [`TEST_LIB.md`](./TEST_LIB.md#how-the-mock-of-a-cell-imitates-its-runner) |
| The linter (`bun run lint`, `lint:types`) — its profiles, the rules of the project's plugin, the exceptions, how to add a rule | [`lib/lint/README.md`](./lib/lint/README.md) |
| Docker container reuse, schema/seed revalidation, per-worker DBs | [`ENGINE_LIFECYCLE.md`](./ENGINE_LIFECYCLE.md) |
| The WASM lifecycle (pglite, sqlite-wasm-OO1) | [`ENGINE_LIFECYCLE.md` § WASM lifecycle](./ENGINE_LIFECYCLE.md#wasm-lifecycle) |

## Layout in one screen

```
test/
├── *.md                                  ← documentation (this file is the map)
├── tsconfig.json, tsconfig.newest.json
├── lib/                                  ← infra (TEST_LIB.md is the reference)
│   ├── testRunner.ts                     ← bun:test | vitest shim
│   ├── testContext.ts                    ← `ctx` factory + mutation safety
│   ├── captureInterceptor.ts             ← SQL + params capture
│   ├── switchableRunner.ts               ← the seam behind `ctx.mockOnlyConnection()`
│   ├── FaultInjectingQueryRunner.ts      ← transaction faults on demand
│   ├── backends.ts                       ← `isRealDbEnabled`, `RealDbBackend`
│   ├── assertType.ts                     ← `Exact<A,B>`, `assertType<T extends true>`
│   ├── audit/                            ← tests:audit: symmetry check + anti-cheat rules (AUDIT.md)
│   ├── lint/                             ← the plugin of the linter, the rules of the project (README.md)
│   ├── containerLifecycle.ts             ← container/per-worker infra
│   ├── dockerImages.ts                   ← `ENGINE_IMAGES`, the image per version folder
│   ├── dockerPreflight.ts, dockerVersionGuard.ts ← docker warmup and guardrails
│   ├── coords.ts                         ← matrix coordinates
│   ├── queryIntrospection.ts             ← query introspection escape hatch
│   ├── setupTimezone.ts                  ← forces UTC
│   ├── setupTemporal.ts, temporalReference.ts ← Temporal on Node 22/24 (polyfill); is the runtime's Temporal exact
│   ├── canonical-cell-review-prompt.md   ← validation sub-agent prompt asset
│   ├── coverage/                         ← bun lcov → html / monocart
│   ├── docCodeExtractor/                 ← doc snippet → matrix test cell: type-check + mock SQL, and DocCodeMockRunner.ts (DOC_CODE_EXTRACTOR.md)
│   ├── codeIndexer/                      ← builds the queryable SQLite code map (tests:index, CODE_INDEXER.md)
│   └── codeSearcher/                     ← searches that map: where-is a symbol (tests:where-is, CODE_SEARCHER.md)
├── runners/                              ← query-runner tests, outside the matrix (RUNNER_TESTS.md)
├── templates/                            ← doc-code templates (DOC_CODE_EXTRACTOR.md)
└── db/<database>/<compatibilityVersion>/<connector>/
                                          ← test cells; see PER_DATABASE_LAYOUT.md
```

- `<database>` = one of `docs/databases/*.md`
  (`mariadb`, `mysql`, `oracle`, `postgres`, `sqlite`, `sqlserver`).
- `<compatibilityVersion>` = `newest` (default,
  `Number.POSITIVE_INFINITY`), the literal numeric value of a
  documented breakpoint other than the highest, which `newest` covers (e.g.
  `10_005_000`, `8_000_017`), or `oldest` (the `< lowest-breakpoint` zone).
- `<connector>` = a query runner of that database, named after its page in
  `docs/databases/*/query-runners/*.md` or `additional/*.md`;
  `<connector>-sync`, the same runner driven synchronously; a storage twin such
  as `oracledb-boolean` (the same runner with the booleans stored as Oracle
  23ai's `BOOLEAN`, `newest` only); or `documentation`, the tests generated from
  the docs.

Not every (version × connector) cell is valid. Folders for invalid
cells simply do not exist. A WASM engine bundles one database version
(`pglite` runs PostgreSQL 18), so its older-version cells run the
library's compatibility mode against that engine, not an older one.

## TL;DR commands

> **One heavy job at a time.** Never run two of these concurrently — the
> whole matrix peaks roughly 16 GB under vitest and the newest typecheck roughly 6 GB, so the second one gets
> OOM-killed (`EXIT=137`) and the survivor reports bogus contention
> timeouts. **The engines count too**: under `--docker` the containers hold
> roughly 7 GB at rest inside a Docker VM provisioned roughly 12 GB, and container
> reuse keeps them up BETWEEN runs — `bun run tests:stop-containers` frees
> them before a heavy non-docker job. Wait for each to finish. See
> [`CLI.md` § One heavy job at a time](./CLI.md#one-heavy-job-at-a-time).

```bash
# Daily mocked loop: seconds under bun (--no-isolate), under a minute under vitest (isolate:false).
bun run tests            # or `npm run tests` for the same matrix under vitest

# One cell, fastest possible iteration.
bun run tests postgres/newest/pg

# Real-DB validation of one cell (docker). Add --bail to abort on first failure
# while iterating — saves wall-time on the slow lane.
bun run tests postgres/newest/pg --docker --bail

# Real WASM on a wasm cell.
bun run tests postgres/oldest/pglite --wasm

# Update snapshots.
bun run tests postgres/newest/pg --update-snapshots

# Enumerate the active cells (sorted, one per line, no test execution).
# Handy before propagating a wave or scoping a focused run.
bun run tests --list-cells

# Pre-push sanity sweep.
bun run tests:audit && bun run validate:tests && bun run tests

# Full real matrix (the user's confidence check).
bun run tests --docker --wasm
```

Full reference: [`CLI.md`](./CLI.md).
