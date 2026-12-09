# Code Searcher

The **consumer half** of the [Code Indexer](../codeIndexer/CODE_INDEXER.md): given a
symbol, it queries the index and prints a single markdown report answering — in one
shot — the questions the coverage-generation agent actually asks:

- Does `X` exist? Is it **public** (importable through `package.json` exports) or
  **internal**? Or unknown (likely a typo / hallucination)?
- What is its **signature + JSDoc** (preferring the simplified-map form)?
- How is it **reached** from the public API — the call-chain up to the public callers
  (any area, grouped), crossing the interface↔class bridge?
- Where is it **explained** in the docs (page + heading + exact `md_line`), reflected
  in a **simplified definition**, and **tested** (matrix coverage by db + negative-type
  assertions)?

This folder is the **SEARCHER** — it only *reads* the index. The tool that *builds*
it ([`tests:index`](../codeIndexer/CODE_INDEXER.md)) is a separate producer. The
searcher reuses the indexer's [`db.ts`](../codeIndexer/db.ts) (the read-only handle)
and [`schema.ts`](../codeIndexer/schema.ts) (the `SCHEMA_VERSION` it gates on).

> **Regression guard:** [`verify.ts`](./verify.ts) (run via `tests:where-is:check`) has two phases.
> **(1) Pure logic** — `--coord` matrix matching and the door/section/level/task arg model — with no
> index and no DB (always runs, fast). **(2) Output regression** — a golden set asserting the query +
> render layers still produce the right reports (brand reverse/forward, `types` + def-span, `surface`
> own/full + span, the precise chain, the `bare` preset, not-found, and one check per finding of the
> reviews of the searcher: reconcile without false drift, the suites a helper declares, the keyof bridge
> through a conditional and the operations of `SqlBuilder.ts` without a caller and why, the local alias of
> an import, the content of `--ref-new` and `--ref-implements`), run against the built index and
> **skipped** when it isn't there. Two of them open the API of TypeScript (a small program, a few seconds):
> they resolve a twin file and a test of `test/runners/` on their own and compare their refs with the rows
> of the index (deduplication, and no identifier that resolves to an indexed declaration left out by the
> name filter). Volatile line numbers are **derived from the index or the source**, never
> hard-coded, so unrelated edits don't break it. It is **not** a `*.test.ts`, so the `test/` matrix never
> collects it; run it on demand. Validate types with `bun run validate:tests`.

> **Just want to USE it?** Read [`test/CODE_SEARCH.md`](../../CODE_SEARCH.md) instead —
> the agent-facing usage doc. This file is the **implementation reference** (modules,
> the read-only seam, how to extend it). The design rationale (the **why** — intents, the
> cross-cutting lessons, what was and wasn't built) lives in [`MODEL.md`](./MODEL.md), and the
> worked case studies that discovered it in [`CASE_STUDIES.md`](./CASE_STUDIES.md).

## Run it

WHAT to search for — exactly one (resolved in `search.ts`):

```bash
bun run tests:where-is --search <name>                                   # an exact name
bun run tests:where-is --search-pattern '<regex>'                        # regex → a full report per match
bun run tests:where-is --search-pattern-summary '<regex>'               # regex → a compact pick-list
bun run tests:where-is --search-location src/foo/Bar.ts:84               # a source location → enclosing fn
```

Also: `--location-target callees` (the fn invoked ON a src line), a TEST-file
`--search-location` (inverse search → the `test_block` + API it exercises), and
`--emits-keyword <sql-fragment>` (SQL token → the SqlBuilder code that emits it).

HOW to shape the report — **one levelled flag per section**:

```bash
bun run tests:where-is --search <name> --chain full          # whole internal stack (vs strict/broad)
bun run tests:where-is --search <name> --tests gaps          # who's-missing per db
bun run tests:where-is --search <name> --ref-return full --version-gates full --bugs full
bun run tests:where-is --search <name> --name-search full    # name-based discovery
bun run tests:where-is --search <name> --for overrides       # the section set of a task
bun run tests:where-is --search <name> --index <path>        # non-default index file
# or, directly:
bun test/lib/codeSearcher/search.ts --search <name> [flags]
npx tsx test/lib/codeSearcher/search.ts --search <name> [flags]          # under Node
```

Full flag reference: `bun run tests:where-is --help` (and [`MODEL.md`](./MODEL.md) for the model —
doors × levelled sections × `--coord` focus × tasks, and the rationale behind them).

- **`--search-pattern`** resolves to matching names and prints a **full report for each**
  (capped at 25, separated by `---`, with a note if truncated); **`--search-pattern-summary`**
  shares the same matcher (`matchNames` in [`search.ts`](search.ts)) but prints just the
  compact pick-list: name · kind · **segregated visibility counts** · total decls · a sample
  location ranked by `sampleRank` to prefer an **implementation class (abstract first, via
  `symbol.is_abstract`) over an interface**.
- **`--search-location <path:line>`** resolves to the INNERMOST member/symbol whose span
  contains that line (`enclosingAt` in [`queries.ts`](queries.ts)) and prints what it found
  before the report.

Under `npm run`, bare flags need the `--` separator (`npm run tests:where-is -- --search <name> --name-search full`);
under `bun run` they pass straight through.

It reads **`test/lib/codeIndexer/generated/code-index.sqlite`** by default (build it
first with `tests:index:newest`, or `tests:index` for every version tier). If the file is missing it exits non-zero with a hint.

## Staleness & compatibility gate ([`meta.ts`](meta.ts))

The index is a snapshot of the tree at build time, and **every answer comes only from that
snapshot** — the searcher never reads repo source/test files at query time. Its sole filesystem
touch is `existsSync` on the index file; the only external command is `git` (for the staleness
banner below, never for answer data). So a report is always internally consistent (one build), and
the banner is the *only* thing that tells you the snapshot has drifted from a working tree you're
editing — the fix is a rebuild (`tests:index`), not a live file read. Before trusting it, the
searcher reads the indexer's `meta` table and:

- **Refuses** (exit 3) when `schema_version` ≠ the tool's `SCHEMA_VERSION` — an index
  built by an incompatible tool version.
- **Warns** (in the report header, non-blocking) when the recorded `git_rev` differs
  from the working tree's `HEAD`, when the tree is **dirty**, or when the index was
  built `--no-resolve` (so `resolved_*` links are empty and reachability degrades to
  name matching).

Every report starts with a provenance line so the answer carries its own trust level:

```
> index: built 2026-06-03T20:32:03Z · 40fa555f-dirty · resolved · schema v6
> ⚠️  index built at 40fa555f, working tree is at d9100896 — likely STALE; rebuild with `tests:index:newest` (or `tests:index` for every version tier)
```

## What the report contains

Sections are emitted only when they have content.
Every printed `file:line` is followed by a **labelled** block range — `definition spans`
(declaration), `caller body` (calling function), `snippet spans` (doc fence) — from
`*_start_line`/`*_end_line` in the index (`symbol`, `member`, `invocation.caller_*`,
`doc_test_block`), so the label makes clear what the range is and a reader can open it.
In a **chain search** the line is the **exact invocation site** (`invocation.line`, where
the searched symbol is called), not the caller's start; the labelled range is the
caller's body.

Each section is a **levelled flag** (`none`/`summary`/`full` + shape levels); `none` hides it.
Defaults reproduce the classic report. The `R<n>` recipe labels match the section comments in
[`queries.ts`](queries.ts). The sections:

| Section | Source recipe | Answers |
|---|---|---|
| **Classification** | R1 | exists? **public** (importable) / **public-surface** (fluent API, not importable) / **internal** / not found — its **kind**, and for a member which public interfaces expose it |
| **Declared** | symbols by name | every declaration site prefixed with its **kind**, `path:line` + first JSDoc line |
| **Signature** | members by name | signature + JSDoc, prefixed `[public]` / `[public impl]` / `[internal]` + owner kind, **simplified-map form first** |
| **Referenced in implements/extends (implemented by)** | R4 + R8 | (`--ref-implements`) each class implementing an interface that declares the member — line points at the **implementation** with both the implementation span and the class span, or (inherited) just the class span with no concrete line — plus the simplified def(s) it realizes, located |
| **Explained in docs** | R3 | doc page + heading + exact `md_line`/`md_col` + kind + dbs |
| **Shown in simplified-def docs** | R8b | where the member appears inside a `decl` (simplified def) snippet |
| **Simplified definition** | R8 | per-source (`master`/`doc`/`doc-inquery`) shown-vs-real + drift |
| **Referenced as a return type (how to obtain a receiver)** | `producer` | (`--ref-return`) members whose return type yields a receiver of this type — the return-type role of "references to this element" (case B) |
| **Referenced as a type argument** | `reference` | (`--ref-type-arg`) where the searched type appears as a type argument (`Outer<This>`) — the type-bug surface, a type alias's blast radius (case J) |
| **Referenced as a parameter type** | `reference` | (`--ref-param`) where the searched type is a parameter's declared type |
| **Referenced as a field type** | `reference` | (`--ref-field`) where the searched type is a property/field's declared type |
| **Referenced in a construction (new)** | `reference` | (`--ref-new`) where the searched class is constructed (`new This(…)`) |
| **Referenced via property access** | `reference` | (`--ref-property`) where the searched member is read/written as `x.member` (not a call) — cases B/L |
| **Used as a brand key** | `reference` | (`--ref-brand`) where a `unique symbol` is a computed key `[sym]: T` (the phantom/branded-type markers) — `--search source --ref-brand` lists every branded type (case L) |
| **Surface / siblings** | `surfaceOf` | (`--surface own\|all\|full`) the members of the declaring type(s): a TYPE seed → its members, a MEMBER seed → its siblings. Level = inheritance scope (own / +inherited&implemented flat / broken-down-by-source via the `heritage` closure); every member carries `path:line` + span |
| **Version gates** | `version_gate` | (`--version-gates`) compatibility-version branches + the methods they gate (case E) |
| **Emitted SQL** | `emitted_sql` | (`--emitted-sql`) the asserted SQL the symbol's tests/docs produce, de-duped with the asserting cells (case C/D/F) |
| **Coverage** | R2 + neg_type | (`--tests <summary\|detail\|gaps>`) matrix tests by db (`newest/total`), per-test detail, or who's-missing per db; negative-type assertions |
| **Known divergences** | `todo_marker` | (`--bugs`) `// TODO[BUG]` markers **naming the symbol** (case C/D/F); name-scoped |
| **Known limitations** | `todo_marker` | (`--limitation`) `// TODO[LIMITATION]` markers **naming the symbol**; name-scoped |
| **Dialect boundaries** | `todo_marker` | (`--not-applicable`) `// NOT-APPLICABLE` markers **naming the symbol** — a permanent dialect boundary; name-scoped. `summary` groups by reason and reports the cell count |
| **External-runtime boundaries** | `todo_marker` | (`--not-supported`) `// NOT-SUPPORTED` markers **naming the symbol** — the engine, this engine version, its build or the driver can't run it; name-scoped. `summary` groups by reason and reports the cell count |
| **Mock-only scenarios** | `todo_marker` | (`--mock-only`) `// MOCK-ONLY` markers **naming the symbol**; name-scoped. The one category that is NOT a disabled test — the test runs in every mode, only its INPUT is mocked. `summary` groups by reason (the matrix is symmetric, so one scenario = N identical markers) and reports the cell count; `full` lists each |
| **Cell caveats** | `todo_marker` | (`--cell-caveats`) BUG, LIMITATION, NOT-SUPPORTED and NOT-APPLICABLE markers in the cells `--coord` matches — **coord-scoped**, not by symbol; `caveatMarkers` filtered by `cellFromPath ∈ coord` (case G) |
| **Search: chain (strict/broad/full)** | R5 | *(search, `--chain`)* call-chain — public callers grouped by area + direct callers; `full` = the whole internal stack |
| **Search: name** | R6 | *(search, `--name-search`)* name-based — hit count per dimension (low precision, high recall) |

**Public surface — read straight from the index.** The public/internal verdict is
**materialised by the indexer's publics-marking phase** (see CODE_INDEXER.md), so the searcher
just reads it: `symbol.is_public_surface` and `member.visibility` (`public` | `public_impl` |
`internal`). The rule: only functions exposed by a **public interface** are public; a **class**
method that implements one is `public_impl`; the rest are `internal` (e.g. `addOrderBy`). The
`[public]/[public impl]/[internal]` marker is `member.visibility` verbatim;
`publicInterfacesDeclaring` (in [`queries.ts`](queries.ts)) only NAMES the exposing interfaces
for the "exposed by X, Y" detail. This is why an internal helper still surfaces *through* the
chain search.

### The two searches (`--chain`, `--name-search`)

The "where/how is this used?" question has two distinct answers, each its own levelled flag.
`--chain` is off (`none`) unless a task turns it on; a bare `--chain` is `--chain strict`.

**Call-chain search (`--chain strict|broad|full`).** `callChain` in
[`queries.ts`](queries.ts) is an **iterative BFS upward** over the `invocation` table,
keeping module context. A hop is a **public hop** when the calling function is itself
public — a `public`/`public_impl` member, or a public-surface symbol — in the SAME module,
computed from `member.visibility` / `symbol.is_public_surface` (**any** area, not
only `queryBuilders`); public callers are grouped by area. The two `chain-*` strategies are
the same search at two stop points:
- **`chain-strict`** (what a bare `--chain` gives): a branch stops as soon as it reaches a public caller —
  you've reached the public API; the precise route public→internal.
- **`chain-broad`**: keep climbing past the public callers through the whole graph. Use
  when strict yields nothing, or for the full surrounding context. Bounded by `CHAIN_MAX_DEPTH`
  (8) / `CHAIN_MAX_EDGES` (400); a truncated graph is flagged.

**Type-precise by default.** `callChain` dispatches on the index's resolve mode (`meta.resolved`):
- `callChainResolved` (a resolved index) walks the **checker-resolved** callee edges —
  `resolved_member_id` for method calls, `resolved_symbol_id` for plain calls/`new` — and keys
  `visited` by the caller's resolved **ID** (mapped from `(module, name, span-start)` via
  `scopeIdResolver`, ~98% of scopes; arrow/anonymous leaves don't climb). So same-named-but-distinct
  methods never collapse mid-walk (the dozen `toSql` impls stay separate). The chain LEVEL is
  orthogonal — depth/stopping, not precision.
- `callChainByName` (a `--no-resolve` index, `resolved_*` NULL) is the original **name-based** walk
  (`callee_name`/`caller_name`); the section header flags it. Seeding is by name in both
  (`--search toSql` walks all of them); precision is in not conflating *other* names while climbing.

**`--chain full`** renders the *entire* internal stack — every recorded hop grouped by depth,
not just the public callers — for understanding a deep emission site end to end.

**Name-based search (`--name-search full`).** `discovery` in [`queries.ts`](queries.ts) ignores the
call-chain entirely and counts every occurrence of the name across all dimensions
(symbol/member/invocation/test/doc/neg). It finds usages the graph can't connect
(dynamic dispatch, re-exports), at the cost of noise — high recall, low precision.

> **Resolution-scatter caveat** (inherited from the index, see
> [`CODE_INDEXER.md`](../codeIndexer/CODE_INDEXER.md)): a fluent
> `.orderBy` resolves to the overloaded *interface* signatures, not the impl. The
> searcher therefore keys cross-dimension lookups on the **name** (`symbol_name` /
> `callee_name`), which is what the recipes do, so this scatter does not distort the
> answer. The `resolved_*` FKs are available for callers that want an exact link — the
> **call-chain uses them** (the precise walk above); the flat cross-dimension recipes stay name-keyed.

## Worked example — the validated chain

`tests:where-is --search addOrderBy` (internal, in `src/queryBuilders/SelectQueryBuilder.ts`)
— equivalently `--search-location src/queryBuilders/SelectQueryBuilder.ts:169`:

- **Search: chain-strict** → `orderBy` / `orderByFromString` at the `queryBuilders`
  layer — the public methods that wrap it.
- `tests:where-is --search orderBy` then lands the rest: **Referenced in implements/extends** `AbstractSelect`
  realizing the simplified def `SelectExpression`; **Explained in docs** at
  `docs/api/select.md` (the `SelectExpression` decl) plus every `.orderBy(...)`
  query example across `docs/queries/*.md` with exact lines; **Coverage** the matrix
  tests + the negative-type assertions.

That is the precise internal→public→docs→tests chain the index was built to support,
reachable from a single coverage-report symbol.

## Architecture & how to extend it

```
test/lib/codeSearcher/
├── search.ts     ← CLI entry: arg parse, open read-only, meta gate, print
├── meta.ts       ← staleness / schema-compat gate (reads the meta table)
├── queries.ts    ← the query layer: one typed function per recipe (R1–R8 + BFS)
├── render.ts     ← orchestrates queries → markdown; emits only non-empty sections
└── verify.ts     ← regression guard (tests:where-is:check)
```

- **Read-only seam.** `openIndexDbReadonly(path)` in [`db.ts`](../codeIndexer/db.ts)
  opens the same three backends (bun:sqlite / node:sqlite / better-sqlite3) read-only,
  exposing the narrow `QueryDb` interface (`all` + `close`). A search can never mutate
  the artifact and creates no `-wal`/`-shm` sidecars.
- **Add a question**: add a typed function to [`queries.ts`](queries.ts) (bind
  parameters, never interpolate), then a section in [`render.ts`](render.ts) that
  calls it and only prints when non-empty. Keep the recipe ↔ section mapping above in
  sync.
- **Add a section**: add its flag + levels to `SECTION_SPECS` in [`search.ts`](search.ts)
  (the table `parseArgs` validates against) and its key to `Sections` / `DEFAULT_SECTIONS` in
  [`render.ts`](render.ts), render it, add it to the tasks of `PRESETS` that need it, and document it
  in `HELP` ([`search.ts`](search.ts)) and [`test/CODE_SEARCH.md`](../../CODE_SEARCH.md).
- **Schema changes** ride through `SCHEMA_VERSION`: when the indexer bumps it, an old
  index is refused automatically — no version logic needed here.

## Status & remaining candidates

The searcher is **complete** for the flows the case studies (A–L) surfaced — see
[`MODEL.md`](./MODEL.md) for the as-built model and [`CASE_STUDIES.md`](./CASE_STUDIES.md) for what
drove each piece, including what was deliberately **not** built and why ([`MODEL.md` §6](./MODEL.md)).

**Shipped:** coverage **gaps per db** (`--tests gaps`),
**negative-type detail** (`--neg-types full`), **`--search-location` over tests** (the inverse
search), plus the dimensions `--ref-return`, version-gates, emitted-sql, **cell-caveats** (coord-scoped
caveats), the `propagate` task, and the name-scoped caveat sections (`--bugs`/`--limitation`/
`--not-supported`/`--not-applicable`/`--mock-only`). **The "references by role" family**
(case J): `--ref-return`/`--ref-implements` + the
`reference` dimension powering **`--ref-type-arg`** (type-bug), **`--ref-param`**, **`--ref-field`**,
**`--ref-new`** and **`--ref-property`** (cases B/L), the `--refs` shortcut, and the forward
**`--location-target produces`**. Plus **overload handling** — `--search-location` pins to the concrete
overload (with `--location-target enclosing-all` / landing on the impl → the whole function), keyed off
the **`member.is_implementation`** flag; and the **traceable `reference.enclosing_member_id/_symbol_id`
FK** (replacing a vague enclosing name). Plus the **`--for type-bug` task** (J-a) — `--declared full ·
--signature full · --ref-type-arg summary · --neg-types full · --not-applicable summary` (the route is the
signature, never the stack); the tasks were redesigned from the measured use in 2026-12 ([`MODEL.md` §0](./MODEL.md)). Plus the **forward-from-line
type navigation** (J-b) — **`--location-target types`** (the indexed types referenced ON the exact line →
each one's def) and **`--location-target types-all`** (across the whole function — every overload + impl
body, via the enclosing FK). A **terminal navigation report** (`type · role · defined-at` + site count),
not a section set — the dual of `--ref-type-arg`, reading `reference` forward; the 1-step replacement for
"read the alias names off `--signature full`, then `--search` each". Plus the **brand / phantom-type
dimension** (L) — `memberName` indexes identifier-keyed computed properties under `[source]`/`[sourceKind]`,
and a `reference` role=`brand` links each brand declaration to its `unique symbol` marker
(`src/vocabulary/marks.ts`), powering the reverse **`--ref-brand`** (`--search source --ref-brand` → every
type carrying the brand) and the forward **`--location-target brand`** (a `[sym]: T` line → the marker
symbol). `--ref-brand` ↔ `--location-target brand` mirror `--ref-type-arg` ↔ `--location-target types`.
Plus **`--surface`** — the members of the declaring type(s): a TYPE seed → its members (filling the
gap that a type search otherwise lists no members), a MEMBER seed → its siblings; one `surfaceOf` query,
both entry points. Its level is the **inheritance scope** (`own` / `all` / `full`) — `all`/`full` walk the
`heritage` closure (`extends` + `implements`, by name) to include inherited & implemented members, `full`
keeping them broken down by declaring type. Every member carries `path:line` + its span. And the
**type-precise call-chain** —
`callChain` walks the checker-resolved callee edges by ID (above), relaxing to name only on a
`--no-resolve` index.

**Genuinely-open candidates** (pick up when wanted):
- *(none material — the bug-fixer agenda is closed, the surface/chain/brand enhancements shipped, and the
  **output-regression harness** is in `verify.ts` phase 2: golden query+render asserts against the built
  index, derived line numbers, skipped when absent.)*

**Out of scope** (rationale in [`MODEL.md` §6](./MODEL.md)): JSON output (the agent reads markdown);
a `--real-capable` annotation (runtime, not static); a `--todo <category>` generic flag (each marker tag the
searcher consumes already has its own section); the **untested-public-surface sweep** and any **negative-coverage-gap lens** —
*"what's untested / what type-safety is missing"* belongs to a future **type-coverage** tool (the
type-level twin of runtime code coverage, which can read this index), not to the searcher.
