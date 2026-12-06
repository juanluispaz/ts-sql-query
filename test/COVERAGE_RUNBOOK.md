# `test/` — coverage-driven test generation: agent runbook

> **What this document is.** A self-contained operating manual for an agent
> (or a human) running a session of "expand the `test/` matrix driven by the
> coverage report". The user invokes it via a one-line prompt of the form
> **"read `test/COVERAGE_RUNBOOK.md` and generate the next batch of tests"**.
> Everything the agent needs is here or behind a link spelled out here.
>
> **What this document is NOT.** A re-statement of the design rules. The
> rules live in [`DESIGN.md`](./DESIGN.md) (normative). The mechanics live
> in [`WRITING_TESTS.md`](./WRITING_TESTS.md) (how-to). This runbook
> orchestrates them; it does not duplicate them.
>
> **Why this exists.** Previous sessions of coverage-driven test generation
> shipped recurring rule violations. Every antipattern caught here has a
> matching entry in [`ANTIPATTERNS.md`](./ANTIPATTERNS.md) — read both
> before starting a round.

- [§0 Mandatory reading](#mandatory-reading)
- [§0.5 Staleness safeguard](#staleness-safeguard)
- [§1 The loop, end to end](#the-loop-end-to-end)
- [§2 Discovery](#discovery)
- [§3 Discount the coverage biases](#discount-the-coverage-biases)
- [§4 Pre-proposal pre-flight](#pre-proposal-pre-flight)
- [§5 Proposing waves](#proposing-waves)
- [§6 Executing one wave — canonical cell only](#executing-one-wave)
- [§7 The validation gate](#the-validation-gate)
- [§8 Propagation](#propagation)
- [§9 Closing the round](#closing-the-round)
- [§10 Operational rules](#operational-rules)
- [§11 Where this runbook ends](#where-this-runbook-ends)

## Mandatory reading

Before reading any coverage report, hold the following in working memory
**in full**. Do not skim. Past rounds that skimmed shipped rule-violating
tests on the first wave.

1. **[`CLAUDE.md`](../CLAUDE.md)** at the repo root — repo-wide conventions,
   the `tests` / `tests:audit` command vocabulary, the reserved `test*`
   names.
2. **[`CODE_SEARCH.md`](./CODE_SEARCH.md)** in full — the doors, sections,
   presets and cross-cutting reading conventions are all operational, not
   optional. **Pay special attention to
   [§ "This tool vs. textual search"](./CODE_SEARCH.md#this-tool-vs-textual-search)**
   so that, **before the first search of the session**, you know when to
   reach for `tests:where-is` (semantic, structural, cross-world: symbol
   declarations, call-chains, type-arg references, brand sites, doc + test
   + example coverage) and when to fall back to `grep` (literal text,
   byte-anchored edits, prose, switch case literals). Skipping this step
   and going straight to `grep` is the pattern that recently lost
   `Table.ts` from a bug fix — the entry listed two files; `--declared
   full` would have listed the three. Refresh the index at session start:
   `npm run tests:index:newest` (newest cells — low RAM, the day-to-day default;
   use the full `npm run tests:index` only when a query must reach an older tier).
3. **[`DESIGN.md`](./DESIGN.md)** in full — the normative core. Pay
   specific attention to:
   - § Real-DB validation — the `mock-validated` vs `real-validated`
     vocabulary that closes the round.
   - § Symmetry rule + § Full-canonical-body discipline — commented bodies
     must be the full canonical.
   - § Mock-only is a smell (both forms) — most common past failure.
   - § The `as any` runtime-guard exception — the ONLY sanctioned `as any`
     in test bodies.
4. **[`WRITING_TESTS.md`](./WRITING_TESTS.md)** — operational counterpart.
   The sections the runbook deep-links into:
   - § Testing a runtime guard that is also typed at compile time.
   - § When the canonical cell can't compile the body.
   - § Imports used only from commented-out blocks.
   - § When a test surfaces a bug in `src/`.
5. **[`BUGS.md`](./BUGS.md)** — every entry. A bug entry is a contract:
   it lists which tests are wrapped, which workarounds are forbidden, and
   what the final fix has to do. Reading the entry first prevents
   re-surfacing the same bug and proposing a workaround.
6. **[`LIMITATIONS.md`](./LIMITATIONS.md)** — every entry. These are
   declared library gaps. A wave that assumes the lib will detect
   a `GROUP BY` that leaves a column out, gate by deployed-engine-version, or
   enforce something `LIMITATIONS.md` says it will not enforce is doomed.
7. **[`EXTERNAL_CAVEATS.md`](./EXTERNAL_CAVEATS.md)** — every
   "Dialect-specific notes" subsection. These are the caveats in force on
   today's matrix: MySQL no RETURNING, Oracle/SqlServer/MariaDB on-conflict shapes. The
   §8 propagation sweep is mechanical only if the agent knows the
   catalog.
8. **[`ANTIPATTERNS.md`](./ANTIPATTERNS.md)** — every entry. Catalogue of
   past failures, the rule each violated and the gate adopted. If a
   proposed wave matches an entry by shape, you're about to repeat
   history.

If any of these has changed since the last successful round, the changes
take priority over what this runbook remembers; this runbook is a
synthesis, not the source of truth.

## Staleness safeguard

The matrix changes over time: new connectors land, old ones get retired,
`compatibilityVersion` subfolders are added, new caveats accumulate in
`EXTERNAL_CAVEATS.md`, the bug list shifts as the fixing agent picks
entries off, the `coverage:for-discover-tests` alias may grow / shrink
its flag set. Any concrete number, filename, command, anchor or
cross-reference in **this** file is a snapshot of when it was last
touched; do not let it overrule the working tree.

**Pre-flight at session start — three quick checks**:

1. **Run the audit to enumerate the matrix as it stands today**:
   ```bash
   bun run tests:audit
   ```
   Its `Symmetry:` line (`N cells, M test files, K tests per cell`, over the
   whole matrix) is the authoritative count for this session.

   For a flat, machine-readable listing of every active cell (sorted, one
   per line, no audit narrative), use `bun run tests --list-cells` — same
   set, no test execution. Useful when verifying the propagation target
   set in §8 before copy-baking.

2. **Diff this runbook's "last touched" markers against today's state**.
   Quick spot-checks:
   - Does the EXTERNAL_CAVEATS catalog this runbook lists in §4.5 / §7 /
     §8 still match the headings under
     [`EXTERNAL_CAVEATS.md` § "Dialect-specific notes (already wired in today's matrix)"](./EXTERNAL_CAVEATS.md)?
   - Are the open entries in `BUGS.md` the ones the runbook points at, or
     has the fixing agent picked some off?
   - Is the canonical path the runbook proposes still the reference cell of
     that database (see
     [`WRITING_TESTS.md` § Canonical cell for `docs.*` files](./WRITING_TESTS.md#canonical-cell-for-docs-files))?

3. **If drift is observed, fix this runbook in the same session**. The
   change is part of the work — see "Maintenance contract" below.

**Maintenance contract**:

- Matrix shape changes (new/removed cell): re-walk §4.5, §8, §10.
- Canonical path changes: update §6.1.
- Discovery alias changes: keep §2 true.
- `tests` CLI flag changes (`--run-versions`, `--run-connectors`, etc.): re-check
  §1, §6, §8.
- Anchor moves in DESIGN.md / WRITING_TESTS.md / BUGS.md /
  LIMITATIONS.md / EXTERNAL_CAVEATS.md / ANTIPATTERNS.md: whoever moves
  them searches this runbook + the prompt at
  [`test/lib/canonical-cell-review-prompt.md`](./lib/canonical-cell-review-prompt.md)
  and updates both.

## The loop, end to end

One session runs this sequence exactly once.

```
   §2  Discover         coverage report → list of in-scope src/ files
   §3  Discount biases  istanbul-shape artifacts to filter out
   §4  Pre-flight       grep src/ + tests + BUGS + LIMITATIONS +
                        EXTERNAL_CAVEATS + ANTIPATTERNS
   §5  Propose          generous wave list with explicit justification
       ─ user OK ─
   §6  Execute          write canonical cell only (postgres/newest/pg for
                        most families; sqlite/newest/bun_sqlite for docs.*)
                        + bake snapshots + real-DB validate the canonical
   §7  Validate         delegate canonical review to a sub-agent BEFORE
                        propagating  (QUALITY_GATE.md)
       ─ fix or accept ─
   §8  Propagate        cp to every active cell, re-bake per cell, re-apply
                        per-connector caveats from EXTERNAL_CAVEATS.md
   §9  Close            tests:audit + validate:tests +
                        full mock run; report mock-validated vs
                        real-validated per test
```

§7 is the gate prior rounds were missing. Skipping it ships rule-violating
tests to every cell, which the user catches during visual inspection. The
cost of running it is one sub-agent invocation per canonical file; the
cost of shipping is hours of cleanup the next session.

## Discovery

The user runs `bun run coverage:for-discover-tests` **before** the
session. The alias produces
`.test-report/coverage/coverage-summary.json` and `coverage-final.json` in
istanbul JSON format. It runs one connector per database over **every
version tier** (mocked) — every connector of a database shares its
`SqlBuilder` and the tier folder sets the `compatibilityVersion`, so one
connector per tier sees the same library code; `:newest` is the quicker
variant restricted to the `newest` tiers. A compatibility-version branch
still uncovered here is one no tier's tests build, not one no tier can
reach. The scope excludes `src/queryRunners/**` (driver code, measured by
`coverage:runners` / `coverage:mappers`). Code that depends on a
per-connector configuration (an `uuidStrategy`, a SQLite date-time
format) is only covered when the measured connector's cell sets it. Full alias definition in
[`CLI.md` § Aliases — coverage:for-discover-tests](./CLI.md#aliases).

The agent reads both files and surfaces the in-scope `src/` files sorted
by `lines%` ascending. Files outside `src/exports/` (`src/tables/`, `src/nodes/`, …) appear
in coverage but **are not** part of the public surface (`package.json`
`exports` does not enumerate them outside the `__UNSUPPORTED__/*` escape
hatch). Tests must never import from there; their coverage is whatever
flows through the public surface, no more.

## Discount the coverage biases

`coverage-summary.json`'s `lines%` is the rawest signal. Several artefacts
of the istanbul format inflate the uncov count without representing real
gaps. Filter them out before proposing waves.

| Bias | Where it shows up | How to recognise it | How to discount it |
|---|---|---|---|
| **TypeScript overload signature duplication** | `Table.ts`, `View.ts`, `Values.ts`, `AbstractConnection.column*`, every `virtualColumnFromFragment*` | `fnMap` entries whose `loc` covers <2 lines and whose `name` is one of `column`/`optionalColumn`/`autogeneratedPrimaryKey`/etc. The impl runs; the 20 overload signatures above it count as 20 uncov functions. | Treat `fnMap` entries whose `loc.start.line` equals `loc.end.line` as type-level and not coverable. Look at the actual `if/else` branches of the impl to see what's reachable. |
| **Node-strategy hook explosion** | `src/nodes/*.ts` | Many node strategies (one `NodeStrategy` object per kind of node, e.g. `sqlOperation1ValueSourceNode`) × the propagation hooks (`__addWiths`, `__registerTableOrView`, `__registerRequiredColumn`, `__getOldValues`, `__getValuesForInsert`, `__isAllowed`, `__hasAggregation`). The hooks fire only in specific contexts: CTEs, `oldValues()`, `valuesForInsert()`, `allowWhen(false)`, an aggregate in the query. | Measure coverage **per node strategy** (≥1 hook hit = strategy exercised), not per hook aggregated. Most of the apparent gap is the SAME strategy missing most of its hooks in the same execution context. |
| **`.catch(e => throw)` arms** | every `executeSelect*` / `executeInsert*` / `executeUpdate*` / `executeDelete*` | uncov line is exactly the `throw new TsSqlQueryExecutionError(source, …)` inside a `.catch((e) => …)` wrapping a driver promise. | Reachable without docker: a `TypeAdapter` that throws while a result is read rejects inside the chain that `.catch` wraps, in mocked runs too (see `errors.adapter-throw-wrapping.test.ts`), and the native SQLite cells surface real driver errors. Only an arm that wraps nothing but the driver call stays uncovered under `--native none`; discount that one, and check the others before discounting them. |
| **Anonymous `.then` / `.map` closures uncov** | every query builder when the happy path took a shortcut | `fnMap` entry `name: "anonymous_NN"` with a small `loc` near a `.then`/`.map`/`.catch` | Closure isn't separately reachable from public API; either the call sequence happens to short-circuit before it or it's a `.catch` arm (see the row above). |
| **`lines% − branches% > 10`** | mixed `??`, `?.`, `&&`, default-arg evaluation | The number under `branches.pct` is much lower than `lines.pct` | Branch coverage is the honest signal for branchy code. Look at the `branchMap` for that file to see which short-circuit operands stayed evaluated to the same side. |

After applying these filters, the in-scope file list often shrinks to
6-12 files with material uncov, not the 30+ the raw `lines%` sort
suggests.

**Uncovered is not dead.** Never delete code in `src/` because no test
reaches it. The TypeScript types are erased at runtime, and a value can
come from JavaScript, from JSON or through `any`: a guard that no typed
input reaches is defence against those. Classify it as defensive and keep
it; a cleanup is a separate proposal the maintainer reviews (see
[`DEFERRED.md`](./DEFERRED.md)).

**"Invalid SQL" doesn't make a walker branch unreachable.** The
introspection walkers (`__hasAggregation`, `__isAllowed`) never execute the
query, so an aggregate placed where the SQL would be invalid still reaches
them, through a `rawFragment` or a scalar subquery made with
`forUseAsInlineQueryValue()`. Test those branches with `queryHasAggregation`
/ `isQueryAllowed` from
[`lib/queryIntrospection.ts`](./lib/queryIntrospection.ts), building the
query without executing it (see `has-aggregation.sql-invalid-positions.test.ts`).

## Pre-proposal pre-flight

For every file that survives §3, run **five** grep passes before proposing
a wave. Each one has caught a separate class of failure in previous
rounds.

### Verify the API actually exists

```bash
bun run tests:where-is --search <api-symbol>
```

The `Classification` block tells you immediately whether the symbol
exists (`public` / `public impl` / `internal` / **not found**) and on
which surface it lives. **Not found** means the API is a hallucination —
don't propose a test; open a follow-up to discuss whether the documented
behaviour lives under a different name or whether the docs are stale.
Paste the `Classification` block into the wave plan as a verifiable
artifact. See [`CODE_SEARCH.md`](./CODE_SEARCH.md) for the full report
shape and [`ANTIPATTERNS.md` § Hallucinated API](./ANTIPATTERNS.md#5-hallucinated-api)
for context.

If the index isn't built yet, run `npm run tests:index:newest` first (or the
full `npm run tests:index` when you need older-tier cells).
A bare `grep -rn "<api-symbol>\b" src/` is an acceptable fallback when
the index is unavailable — same exit rule (no hits → hallucination).

### Verify the existing test inventory

```bash
bun run tests:where-is --search <api-symbol> --for coverage-gap
```

`--for coverage-gap` is the preset for this step — it expands to
`classification full · chain full · producers · tests gaps · examples
full · cell-caveats`, so a single call gives you the public reach of
the API, every cell **missing** coverage, the legacy examples and the
declared reason markers on cells (`// NOT-APPLICABLE` /
`// NOT-SUPPORTED` / `// TODO[BUG]` / `// TODO[LIMITATION]`).
`--cell-caveats` is **always on** under this preset; the level is the
**view**: without `--coord` you get the per-cell **map** (each cell +
its caveat counts), with `--coord` the preset auto-raises to the
**markers** themselves (each line cell-prefixed) — `--coord` only
narrows which cells appear, it never changes the view. Refine with
`--tests detail` if you also want per-test names for cells that
already cover the API. See
[`CODE_SEARCH.md` § Presets](./CODE_SEARCH.md#the-command-youll-use)
for the full preset map and the `--bugs` (name-scoped) vs
`--cell-caveats` (coord-scoped) distinction.

If your proposed wave targets a cell that already covers the API, the
wave is redundant — drop it. `--tests gaps` identifies the cells where
the wave can actually close a hole. For cells with existing tests,
**read those tests in full** (not just the test names) to judge whether
the coverage is strong (full-canonical-body, mock-validated →
real-validated) or weak (`mirror-image smell`,
`stub-as-commented-test`). A weak existing test justifies a wave that
strengthens it; a strong one means the wave is duplication.

Fallback when the index is unavailable:

```bash
grep -rln "<api-symbol>" test/db/postgres/newest/pg/ | head
grep -rln "<api-symbol>" test/db/sqlite/newest/bun_sqlite/ | head
```
If the existing test covers the API but the asserted *value* is weak
(e.g. `expect(rows.length).toBe(2)` instead of `expect(rows).toEqual(...)`),
the wave is not "add a test" but "strengthen the existing test". Frame it
that way in the proposal.

### Check `BUGS.md` for prior characterizations

If the wave touches an API that already has a `BUGS.md` entry, that entry
**dictates** how the wave is written:

- If the bug is "TS rejects an API the lib is supposed to support", the
  test stays block-commented with the canonical bare body per
  [`DESIGN.md` § Full-canonical-body discipline](./DESIGN.md#full-canonical-body).
  Workarounds (interpolating an irrelevant column to satisfy the typer,
  casting through `as any`) are explicitly forbidden by the entry; they
  hide the bug from the very test that surfaced it.
- If the bug is "the lib emits SQL the engine rejects", the test asks for
  `ctx.mockOnlyConnection()` with a `// MOCK-ONLY:` marker naming the engine
  + the SQL the test pins, per [`DESIGN.md` §
  Mock-only smell](./DESIGN.md#mock-only-smell).

If the wave **finds** a new bug, the test author follows
[`WRITING_TESTS.md` § When a test surfaces a bug in `src/`](./WRITING_TESTS.md#when-a-test-surfaces-a-bug-in-src)
(two-minute triage; no diagnosis; no fix), wraps the test in `/* */` with
`// TODO[BUG] see test/BUGS.md` on the line above, and continues. The
fixing agent takes the entry from there.

### Check `LIMITATIONS.md` for declared library gaps

A coverage gap inside a `src/` branch may exist because the lib
**deliberately chose not to support** that path:

- A `GROUP BY` that is present but leaves a column out is not detected (engine
  errors at runtime; that error surfaces verbatim). A select with an aggregate
  and no `GROUP BY` at all is detected at compile time.
- A misplaced aggregate predicate is not rewritten into `HAVING`.
- Deployed-engine version mismatches (no pre-emptive throws; see
  [`ENGINE_SUPPORT.md` § Library policy on engine feature support](./ENGINE_SUPPORT.md#library-policy-on-engine-feature-support)).
- Window functions not exposed through the fluent API.
- Query introspection (`__isAllowed`, `__hasAggregation`) has no public API
  (tests reach both through the single `test/lib/queryIntrospection.ts` seam).

A wave proposal that assumes one of the above is a wrong wave. Cross-check
[`LIMITATIONS.md`](./LIMITATIONS.md) before proposing.

### Check `EXTERNAL_CAVEATS.md` for per-connector caveats

Every wave that adds tests propagating across the matrix must sweep
[`EXTERNAL_CAVEATS.md`](./EXTERNAL_CAVEATS.md) first and produce a list of
`(test_name, cell)` pairs that need post-propagation re-wrapping. The
sweep is a single grep against the post-bake canonical:

```bash
# Did this wave's canonical pass `Date` / `bigint` /
# `.returning(` / `onConflict` / `isolationLevel(.*,` to any
# API path likely to trip the catalog?
grep -nE "new Date\(|n[^a-zA-Z0-9]|\.returning\(|onConflict|isolationLevel\(" test/db/postgres/newest/pg/<new-file>.test.ts
```

The list this produces is what §8 re-wraps after propagation.

## Proposing waves

Generous batches. The user runs the full validation matrix
(`bun run tests --docker --wasm`) once per round, well over 10 minutes even
with warm containers ([`BENCHMARKS.md`](./BENCHMARKS.md)); concentrate as much work as possible into one round
so the validation cost amortises.

**Each wave entry must answer**:

1. **What public API does it cover?** (Symbol-level, not file-level.)
2. **What concrete uncov lines does it target?** (After discounting the
   biases in §3.)
3. **Why isn't it redundant?** Cite the existing tests grep surfaced in
   §4.2 and explain what semantically new shape the proposal adds.
4. **Which cells does it touch?** Cells where the API is supported (full
   body) + cells where it isn't (commented-out body with the full
   canonical preserved inside `/* */`, per
   [`DESIGN.md` § Symmetry rule](./DESIGN.md#symmetry-rule)).
5. **Does it surface a known caveat?** Cross-reference the
   `EXTERNAL_CAVEATS` list from §4.5.

**Each wave entry should disclose its risks**:

- "Mocks-only is currently green; docker may reveal X" is honest.
- "Real-DB behaviour for SqlServer's JSON aggregate wrap of `bigint`
  (`convert(nvarchar, …)`) may diverge from this snapshot" is the kind
  of disclosure that lets the user know what to expect.

Honest reporting beats wave count. **A wave the user has to reject after
grep-checking is worse than no wave at all** — it burns the user's review
budget on noise.

## Executing one wave

The canonical cell is **one** file. Get that file right before copying it
anywhere else.

### Default canonical paths

- `postgres/newest/pg/` for most families: `select.*`, `insert.*`,
  `update.*`, `delete.*`, `errors.*`, `transaction.*`, `fragments.*`,
  `raw-fragment.*`, `with-values.*`, `customize-query.*`,
  `dynamic-condition.*`.
- `sqlite/newest/bun_sqlite/` for `docs.*` files.
- The cell that owns the dialect-specific behaviour for tests that only
  run on one dialect (`postgres/newest/pg/` for
  `select.postgres-const-force-type-cast.test.ts`,
  `sqlite/newest/bun_sqlite/` for `config.datetime-formats.test.ts`,
  etc.).

PostgreSQL is the **superset** dialect (sequences, RETURNING, LATERAL, ON
CONFLICT, JSON, MERGE on newer versions). Writing the canonical there
first means the test exercises the fullest surface the lib supports.

### Rules

Every rule lives in [`DESIGN.md`](./DESIGN.md) and
[`WRITING_TESTS.md`](./WRITING_TESTS.md). The runbook **does not**
restate them — it lists which one to reach for and links to it.

| Concern | Authoritative section |
|---|---|
| Unconditional value assertion (no mirror-image smell) | [`DESIGN.md` § Mock-only smell — Mirror-image form](./DESIGN.md#mirror-image-form) |
| When the SQL the test pins is mock-only by design | [`DESIGN.md` § Mock-only smell — Mock-only connection form](./DESIGN.md#mock-only-connection-form--the-sanctioned-escape-hatch) |
| `as any` is forbidden except for runtime-guard tests | [`DESIGN.md` § The `as any` runtime-guard exception](./DESIGN.md#as-any-runtime-guard) |
| Mutation safety (`withRollback` / `withCommit` / `withReseed`) | [`TEST_LIB.md` § Mutation safety contract](./TEST_LIB.md#testcontextts--mutation-safety-contract) |
| When the canonical can't compile the body | [`WRITING_TESTS.md` § When the canonical cell can't compile the body](./WRITING_TESTS.md#when-the-canonical-cell-cant-compile-the-body) |
| `void import` for commented-block-only imports | [`WRITING_TESTS.md` § Imports used only from commented-out blocks](./WRITING_TESTS.md#imports-used-only-from-commented-out-blocks) |
| Test scenarios are realistic queries on the shared domain | [`DESIGN.md` § Principles 10](./DESIGN.md#principles) |
| The body inside `/* */` is the FULL canonical, not a stub | [`DESIGN.md` § Full-canonical-body discipline](./DESIGN.md#full-canonical-body) |
| Snapshots are `toMatchInlineSnapshot()` with no argument, then baked | [`WRITING_TESTS.md` § Updating snapshots](./WRITING_TESTS.md#updating-snapshots) |

If a finding fits one of these, the section name + anchor is what goes
in the proposal / report — not a re-paraphrase.

### Baking the canonical + real-DB validation

Iterate locally:

```bash
bun run tests <canonical-path> --update-snapshots
```

Read the diff of every test you added before moving on. The user will
read it too; submitting un-reviewed bakes is how prior rounds shipped
weaknesses like `expect(rows.length).toBeGreaterThan(0)` and
`assertType<Exact<{...; externalRef: string | undefined; ...}>>>` at the
same time.

**Then promote the canonical from mock-validated to real-validated for
its cell**, before propagating. Per
[`DESIGN.md` § Real-DB validation](./DESIGN.md#real-db-validation):

- **Canonical is SQLite native** (`sqlite/newest/bun_sqlite`, also
  `better-sqlite3`/`node_sqlite`): the bake above already ran
  real-DB. The canonical is real-validated; no flag needed.
- **Canonical is docker-backed** (`postgres/newest/pg`, mariadb / mysql /
  oracle / sqlserver canonical cells): run
  `bun run tests <canonical-path> --docker`.
- **Canonical is WASM** (rare for canonical, but in some dialect-specific
  tests): run `bun run tests <canonical-path> --wasm`.

The above runs the path AND the kind's full real layer. If you want only
the canonical cell to come up real while the rest of the run stays mock
(useful when the wave touches a `SqlBuilder` branch shared with siblings
and you want a fast sanity sweep of the whole family with one cell
real-validated), pass the cell as the flag's argument:
`bun run tests <wave-coord-glob> --docker postgres/newest/pg` — only
`postgres/newest/pg` comes up against its real engine; every other docker
cell falls through to the mock. Same shape for `--wasm <cell>` and
`--native <cell>`.
See [`CLI.md` § Flags — Axis 2](./CLI.md#flags).

If the real-DB run reveals a divergence (different value, different
ordering, different affected-row count), that divergence is the signal
the assertion needs adjustment — either by sorting, by UPDATE-in-rollback,
or by splitting the assertion with a documented constraint, per
[`DESIGN.md` § Mirror-image form](./DESIGN.md#mirror-image-form). The
canonical that propagates must be the **strongest unconditional
assertion you can defend**.

## The validation gate

After the canonical cell bakes green AND has been real-validated for its
cell, delegate the review to a sub-agent — see
[`QUALITY_GATE.md`](./QUALITY_GATE.md) for the full protocol. Short
version:

1. One sub-agent invocation per canonical file.
2. Use the `Explore` sub-agent type.
3. Pass the prompt from
   [`test/lib/canonical-cell-review-prompt.md`](./lib/canonical-cell-review-prompt.md)
   with `<canonical-path>` and `<intent>` filled in.
4. **Verdict GREEN** → propagate per §8.
   **Verdict YELLOW** → fix minors at the writing agent's discretion;
   propagate. The user can override at end-of-session inspection.
   **Verdict RED** → fix every critical issue, re-bake, re-validate the
   canonical against real-DB, re-invoke the sub-agent on the fixed file.
   **Do not propagate** until GREEN or YELLOW.
5. The sub-agent also produces the **EXTERNAL_CAVEATS sweep** —
   `(test_name, target_cells)` list to re-wrap mechanically in §8.

## Propagation

Once the canonical is GREEN/YELLOW, propagate via a small `cp` script (or
`cp` + Edit) following the recipe in
[`WRITING_TESTS.md`](./WRITING_TESTS.md):

1. **Identify active cells from the working tree** — never rely on a
   count this document hardcoded. Inventory drifts: new connectors land,
   old ones are retired, new `compatibilityVersion` subfolders show up.
   Recompute fresh with `--list-cells` (runner-free, deterministic, skips
   `domain/` + `types.negative/` for you):

   ```bash
   bun run tests --list-cells              # every active cell, sorted
   ```

   It honours the path filters, so you can preview exactly the set a
   scoped propagation will touch before copy-baking:

   ```bash
   bun run tests 'postgres/*/{pg,postgres}' --run-versions newest --list-cells
   ```

   The single normative count is the `Symmetry:` line of `bun run tests:audit`
   (`N cells, M test files, K tests per cell`, over the whole matrix).

   To see, per cell, the **propagation delta** for the symbol you're
   about to copy (classification, missing-coverage cells, examples,
   declared caveats), add a focused `tests:where-is` call:

   ```bash
   bun run tests:where-is --search <canonical-fn> --for propagation --coord '<focused-cells>'
   ```

   `--for propagation` bundles `classification · tests gaps · examples
   · cell-caveats · chain none`. `--cell-caveats` is **always on**
   under this preset; the level is the **view**: no `--coord` gives
   the per-cell **map** (each cell + its caveat counts, useful when
   browsing the whole matrix), `--coord` auto-raises to the
   **markers** themselves (`// NOT-APPLICABLE` / `// NOT-SUPPORTED` /
   `// TODO[BUG]` / `// TODO[LIMITATION]` declared inside the focused cells, e.g.
   "NOT-APPLICABLE: MySQL has no RETURNING") — `--coord` only narrows
   which cells appear, it never changes the view. See
   [`CODE_SEARCH.md`](./CODE_SEARCH.md#the-command-youll-use) for the
   name-scoped (`--bugs` / `--limitation` / `--not-supported` / `--not-applicable`) vs
   coord-scoped (`--cell-caveats`) distinction.

2. **Copy the canonical** to each active cell. For tests that don't apply
   to a cell (per the [Symmetry rule](./DESIGN.md#symmetry-rule) or per
   the EXTERNAL_CAVEATS sweep), prepare a `/* */` wrap with the canonical
   body preserved and one of the four first-class reason markers above
   the block: `// NOT-APPLICABLE:` (dialect boundary by design),
   `// NOT-SUPPORTED:` (the engine / this engine version / its build / the
   driver can't run it), `// TODO[LIMITATION]:` (library hasn't covered it
   yet) or `// TODO[BUG]:` (library defect). **Never** replace the body with a
   stub — see
   [`DESIGN.md` § Full-canonical-body discipline](./DESIGN.md#full-canonical-body),
   [`ANTIPATTERNS.md` § Stub as commented test](./ANTIPATTERNS.md#2-stub-as-commented-test)
   and [`LIMITATIONS.md`](./LIMITATIONS.md) for the marker comparison.

3. **Bake snapshots** in one pass over every cell:
   ```bash
   bun run tests '*/*/*/<file>.test.ts' --update-snapshots
   ```
   or one cell at a time with `'<db>/<version>/<connector>/<file>.test.ts'`.

4. **Apply the EXTERNAL_CAVEATS re-wrap list from §4.5 / §7.** Block-comment
   the relevant tests in the affected cells with the canonical body
   preserved and the documented reason header. `UuidsType` needs no wrap:
   the domain's `uuidStrategy` is `'string'`, so no SQLite cell depends on a
   UUID extension.

5. **For "not typed on this dialect" cells** (today: sqlite for `.oldValues()` /
   `deleteFrom(...).using(...)` / `isolationLevel(...)`, mysql for
   `.returning(...)`): write the FULL
   canonical body inside `/* */`, not a stub. The reason header is
   `// NOT-APPLICABLE: <dialect-feature>` (these are deliberate dialect
   boundaries, not pending work). The reason describes this cell's own
   dialect only; it names no other cell, file or database (see
   [`WRITING_TESTS.md` § What a test comment says](./WRITING_TESTS.md#what-a-test-comment-says)).

6. **Audit symmetry**:
   ```bash
   bun run tests:audit
   ```
   Must pass before the round closes.

7. **Typecheck**:
   ```bash
   bun run validate:tests   # tsc, one program per connector — CI gates this
   ```
   Must pass. (For the inner edit loop use `bun run validate:tests:newest`.) Errors often signal that the cell's connection type
   rejects an API used in the test — re-check whether the right answer is
   "this dialect doesn't support it" (block-comment with
   `// NOT-APPLICABLE: <reason>`), "the engine can't run it"
   (`// NOT-SUPPORTED: …`), "the lib hasn't covered it yet"
   (`// TODO[LIMITATION]: …`) or "we hit the lib bug from §4.3"
   (`// TODO[BUG]: …`).

## Closing the round

In order:

1. `bun run tests:audit` — symmetry, must be green.
2. `bun run validate:tests` (tsc, one program per connector) — must be green.
3. `bun run tests` — full mock matrix end to end, must be green.
4. **Report to the user** with the new vocabulary:

   For every test the wave shipped, list its state:

   - **`real-validated en <cell>`** — the cell's bake-green pass included
     a real-DB run (SQLite native automatically; docker / WASM cells if
     the agent ran the matching `--docker` / `--wasm` flag). The cells
     the wave touched that are in this state are validated by an engine.
   - **`mock-validated only`** — the cell's snapshots pass the mock
     round-trip but no engine has run the test. Typically every cell
     other than the canonical when the agent only real-validated the
     canonical per §6.3.

   The report shape:

   ```
   Wave: <one-line summary>
   real-validated in:
     - postgres/newest/pg (docker)
     - sqlite/newest/bun_sqlite (native)
   mock-validated only (pending real-DB pass):
     - postgres/oldest/pg
     - postgres/newest/postgres
     - sqlite/newest/better-sqlite3
     - … <all other cells>
   commented out per dialect / driver caveat:
     - sqlite/newest/bun_sqlite (no `deleteFrom(...).using(...)`)
     - mysql/newest/mysql2 (no RETURNING)
   ```

   This report is what tells the user which cells to expect changes in
   when they run their `bun run tests --docker --wasm` pass over the full
   matrix.

5. **Additional fields in the report**:
   - Which waves shipped, which were rejected (with grep evidence — never
     a one-line "redundant").
   - Which cells got commented-out tests for which reason (cross-reference
     `EXTERNAL_CAVEATS.md` and `BUGS.md`).
   - Which assertions ended up behind `ctx.mockOnlyConnection()` and what
     specific constraint forced them (the `// MOCK-ONLY:` marker each one
     carries), per [`DESIGN.md` § Mock-only smell — Mock-only connection
     form](./DESIGN.md#mock-only-connection-form--the-sanctioned-escape-hatch).
     The honest answer is "none in this round" most of the time.

6. **Stop**. Do not propose the next round. The user starts the next
   round by re-running this runbook against fresh coverage data; close
   cleanly.

## Operational rules

- **ONE HEAVY JOB AT A TIME — non-negotiable.** Never have two of these in
  flight at once: `bun run tests` (whole matrix, with or without
  `--docker` / `--wasm`), any `tsc` (`validate:tests`,
  `validate:tests:newest`, `validate`, `build*`), `tests:audit`,
  `tests:index*`, the example suites. The whole-matrix run under vitest peaks at
  roughly 16 GB and a tsc slice at roughly 8 GB, so two together get one OOM-killed (`EXIT=137`, usually
  with no summary printed) and leave the survivor emitting **contention
  timeouts that are indistinguishable from real regressions**. Run each gate
  serially and wait; a failure from an overlapped run must be discarded and
  re-run alone, never triaged. **Count the engines too:** with `--docker` the
  containers hold roughly 7 GB at rest (SQL Server and Oracle about 3 GB each)
  inside a Docker VM provisioned roughly 12 GB, and `--docker-mode reuse` keeps them up between runs —
  so a later `tsc` competes with them. Leave them running: `tests:stop-containers`
  is only for changing the kind of run (see
  [`ENGINE_LIFECYCLE.md`](./ENGINE_LIFECYCLE.md)), never a clean-up, and a delegated
  agent never runs it; if a heavy job doesn't fit next to the idle engines, ask
  the maintainer. The one-at-a-time rule binds the COORDINATOR as much as any
  delegated agent — delegated agents must not run heavy jobs at all. See
  [`CLI.md` § One heavy job at a time](./CLI.md#one-heavy-job-at-a-time).
- **Use `bun run …` for everything** — the matrix, coverage, and the helpers
  (`tests:where-is`, `validate:tests`). One consistent runtime avoids confusing
  the agent; the matrix under bun (`--parallel --no-isolate`) is the fastest and
  the only runtime that runs the Bun SQL cells real (see
  [`BENCHMARKS.md`](./BENCHMARKS.md)). Two exceptions run under npm/node:
  `npm run tests -- --run-connectors native` for Node's `node:sqlite` (the
  node_sqlite cells), and `npm run tests:index*` (node builds the index
  faster).
- **Never** touch the user's `test` / `test:*` aliases in `package.json`.
  They are reserved. Canonical CLI vocabulary is `tests` / `tests:audit`
  / `tests:stop-containers` / `tests:reopen` (see
  [`CLI.md`](./CLI.md)).
- **Never** commit / push / open PRs unless the user explicitly asks. End
  the session with the changes on the working tree.
- **Never** create cells for new `compatibilityVersion`s or new
  connectors during a coverage-driven session. Those are separate,
  scheduled rounds — see [`NEW_DATABASE.md`](./NEW_DATABASE.md).
- **Never** `as any` to make TS accept an overload-rejection on a public
  API. If tempted, you're looking at a `BUGS.md` entry waiting to be
  written — see [`DESIGN.md` § The `as any` runtime-guard exception](./DESIGN.md#as-any-runtime-guard)
  and [`ANTIPATTERNS.md` § As any to bypass typer rejection](./ANTIPATTERNS.md#4-as-any-to-bypass-typer-rejection).
- **Never** silently truncate coverage. If the round is bounded
  ("top-N waves only", "newest cells only", "skip docker"), log the
  truncation when reporting back to the user.
- **Never** ship a wave whose validation sub-agent verdict was RED. Fix
  the canonical, re-bake, re-validate.
- **Test scenarios are realistic queries on the shared domain.**
  Synthetic `select a, b from T` patterns fail the validation sub-agent's
  DESIGN principle-10 check.

## Where this runbook ends

This runbook orchestrates. The authoritative sources stay authoritative:

- *How a test is written* → [`DESIGN.md`](./DESIGN.md) (rules) +
  [`WRITING_TESTS.md`](./WRITING_TESTS.md) (how-to).
- *What the lib has wrong today* → [`BUGS.md`](./BUGS.md).
- *What the lib cannot do today* → [`LIMITATIONS.md`](./LIMITATIONS.md).
- *What each connector cannot do today* →
  [`EXTERNAL_CAVEATS.md`](./EXTERNAL_CAVEATS.md).
- *Past failure modes + gates* → [`ANTIPATTERNS.md`](./ANTIPATTERNS.md).
- *Validation gate protocol* → [`QUALITY_GATE.md`](./QUALITY_GATE.md) +
  [`lib/canonical-cell-review-prompt.md`](./lib/canonical-cell-review-prompt.md).
- *How to run things* → [`README.md`](./README.md) (map) +
  [`CLI.md`](./CLI.md) (reference).
- *Engine / container infra* → [`ENGINE_LIFECYCLE.md`](./ENGINE_LIFECYCLE.md).
- *test/lib/ reference* → [`TEST_LIB.md`](./TEST_LIB.md).

When this runbook contradicts any of those, **those are the source of
truth and this is the synthesis**.
