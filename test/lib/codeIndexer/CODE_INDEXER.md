# Code Indexer

A queryable **SQLite map of the whole `ts-sql-query` codebase** — `src/` + the
`test/` matrix + the published `docs/` — so tooling can
ask precise questions about the project instead of grepping:

- Does symbol `X` exist? Is it public (importable through `package.json` exports) or
  internal?
- Which tests / documentation snippets exercise `X`, in which databases, and where
  exactly (file:line)?
- Given an internal symbol, what public call-chain reaches it (crossing dynamic
  `keyof` dispatch), and which builder interface + doc page corresponds?
- Which `src/expressions` interfaces are not implemented by any builder?

This folder is the **INDEXER** — it *builds* the database. The tool that *answers*
searches over it — the **`tests:where-is` searcher** — is a separate consumer that
reuses this tool's [`db.ts`](db.ts) (its read-only `openIndexDbReadonly`) and
[`schema.ts`](schema.ts); see [`../codeSearcher/CODE_SEARCHER.md`](../codeSearcher/CODE_SEARCHER.md).

> **Just want to USE it?** Read [`test/CODE_SEARCH.md`](../../CODE_SEARCH.md) instead —
> the agent-facing usage doc. This file is the **implementation reference** (how to
> build it, what's inside, how to extend it). The rationale of the searcher that reads it lives in
> [`../codeSearcher/MODEL.md`](../codeSearcher/MODEL.md).

## Build it

```bash
npm run tests:index:newest         # preferred day-to-day: newest cells only (low RAM/fast, type-resolved)
npm run tests:index                # full index: all version tiers + domain (precise, type-resolved; heavier RAM)
npm run tests:index -- --no-resolve   # name-based, low-memory / fast build
npm run tests:index:verify         # structural smoke test of the extractors (a few seconds)
npm run tests:index:newest -- --ts-server tsgo   # the same index, with tsgo as the server of the API
# or, directly:
bun test/lib/codeIndexer/build.ts [--newest] [--out <path>] [--no-resolve] [--ts-server tsrs|tsgo]
npx tsx test/lib/codeIndexer/build.ts [--newest] [--out <path>] [--no-resolve] [--ts-server tsrs|tsgo]
```

**`--no-resolve`** (experimental, internal — **not** part of the searcher's documented usage) skips the
type resolution (`getSymbolAtLocation`), so the checker's type cache never grows: **about 3 GB and
8 s** instead of **about 4.3 GB and 15 s** (newest scope). Same schema and same rows; the only difference is every
`resolved_symbol_id` / `resolved_member_id` is NULL — name-based search (`symbol_name`) still works, but
you lose binding-level precision and the lib-vs-noise filter (most test-ref name occurrences aren't
lib API). Use it on RAM-constrained machines or when only name discovery is needed; the precise build is
the default.

*Searcher consequence.* The searcher detects this build from the `meta.resolve` field (`name-based` vs
`resolved`). The features that depend on resolved FKs **relax to name matching** on a `--no-resolve`
index: notably the **call-chain** (`callChain` falls back to `callChainByName`, walking `callee_name`/
`caller_name` edges instead of resolved IDs — so same-named methods can cross funnels), and the
resolution-gated `reference` dimension is empty (`--ref-*` / `--location-target types`/`brand` return
nothing). The report header prints `name-based` and the chain section flags the fallback. This is why
`--no-resolve` stays out of the agent-facing [`CODE_SEARCH.md`](../../CODE_SEARCH.md): the documented tool
is the precise (resolved) build.

Output (default): **`test/lib/codeIndexer/generated/code-index.sqlite`** — gitignored
(via the `generated` rule), and rebuilt **from scratch each run** (about 15 s for the newest scope and
30 s for the full one: a second to build the unified program, the rest to extract + type-resolve every
reference and stream it out). It lives in the tool's own `generated/` folder rather than `.test-report/`, which
the test harness wipes even when the index is still valid. The run prints the chosen
backend in brackets and, per ref dimension, the share that type-resolved.

### Runtime backends ([`db.ts`](db.ts))

`openIndexDb(path)` dispatches by runtime and produces an **identical** index (the only
per-run difference is `meta.built_at`):

| Runtime | Backend | Notes |
|---|---|---|
| Bun | `bun:sqlite` | native, fastest, no deps |
| Node | `node:sqlite` | built-in (Node 22.5+/24+), zero extra deps |
| Node (fallback) | `better-sqlite3` | when `node:sqlite` isn't exposed |

The SQL it runs is plain portable SQLite, so **any** SQLite reader can open the result
— you don't have to use `db.ts`.

## One unified build + type-resolved references

The indexer builds **a single program over `src/` + `test/` at once** (from
[`test/tsconfig.json`](../../tsconfig.json), whose `include` is `["**/*.ts",
"../src/**/*.ts"]`), in the server of the API of TypeScript 7.1 (tsrs by default, tsgo with
`--ts-server tsgo`; see [`../TS_API.md`](../TS_API.md)). Every file — the real source, the simplified
master, the hand-written matrix tests, the tests of `test/runners/` and `test/environments/`, the
generated doc cells — is compiled together (the tests reach `src/` through the aliases of the `imports`
field of the root `package.json`, `#ts-sql-query…` and `#testing…`, which the compiler resolves to the
same files); the extractors only **read** their complete, compiled source files from that program (see
[`resolve.ts`](resolve.ts)). Nothing is parsed in isolation and no file is sliced in
memory — whatever TypeScript compiles is the complete file, and `BEGIN/END` regions are
honoured by **line range** over that complete file.

**Identical test files are resolved once.** The cells are symmetric: of the 8091 test files of the newest
scope, 4713 have the same text as another file of their database (26,873 in the full scope). The program
holds one of them, the representative (the first in path order); the other twins stay out of it, and the
extractors give each twin the rows of its representative (its blocks, refs and emitted SQL; its markers
are read from the file). The imports of a test (`../../domain/…`, `./setup.js`) resolve within its
database, so a twin binds as its representative does. That rests on one assumption: **the `setup.ts` of
every cell of a database exports a `ctx` of the same type** (each builds it with the same function of
the `runners.ts` of its database), so the same text binds to the same declarations in any of its cells.
The build checks it: it asks the checker the type of `ctx` of each cell that holds a twin or a
representative, and stops with a message naming the cells when two of them differ
([`CodeIndexTwins.test.ts`](../../runners/general/CodeIndexTwins.test.ts) makes two cells differ to prove it). `tests:where-is:check`
checks the result: it resolves a twin on its own, in a program of its own, and compares its refs with
the rows the index gave it. `meta.deduplicated_test_files` counts the twins.

**A ref is recorded only when its name exists in the index** (a symbol or a member): a name nothing has
(`ctx`, `expect`, a local, a column of a table of the tests) can join no query, so it is neither stored
nor sent to the checker (6.2 M test refs become 1.4 M in the newest scope). A local alias of an import
(`import { DynamicCondition as DynamicConditionOfVersion1 }`) is recorded under the name it imports, so
the filter keeps it. `tests:where-is:check` resolves every identifier of a test file without the filter
and fails if one that resolves to an indexed declaration has no row.

Because one checker spans the whole tree, every reference is **type-resolved**, not just
name-matched: `getSymbolAtLocation` binds a ref token to its declaration (asked for all the tokens of a
file in one request), and a `declMap` (declaration node → the row we emitted, by stable node identity: a
declaration handle resolves to the very node the extractor walked) maps it back to a `symbol`/`member`
row, once per symbol. So `*_ref` and `invocation` rows carry **`resolved_symbol_id`** /
**`resolved_member_id`** FKs alongside the name — a `.equals()` in a test resolves to the
exact `EqualableValueSource.equals` member, not every `equals` in the codebase. JOIN on
the FK for an exact, collision-free link; fall back to `symbol_name` for the references
that bind outside the indexed surface (test helpers, locals, Bun globals, dynamic-table
columns — the bulk of test identifiers, which is why a cell's resolved share is well
under 100%). The `keyof` dispatch (a dynamic element access) is bridged from the creation site,
where the checker resolves the operation name to the member of the SqlBuilder (pattern §1).

**Resolution-scatter caveat (read before counting member coverage).** A fluent call resolves
to the declaration the checker binds for the *static* receiver type, which for this library is
usually an **overloaded interface signature**, not the implementation. `.orderBy(...)` resolves
across the `*ExecutableSelectExpression` overloads in `src/expressions/select.ts`, NOT the
`AbstractSelect.orderBy` implementation that wraps
`AbstractSelectData.addOrderBy`. So a single `resolved_member_id` under-counts a logical method. To ask "is method
M exercised?", match by **member NAME across the owning family** (all real members named `M`),
not one id — start from `addOrderBy`'s invocation caller name, then the real members of that
name. The bare `is_public member with no resolved ref` count is inflated for the same reason —
treat it as candidates, confirmed by a name-level check.

## What it indexes (24 tables — [`schema.ts`](schema.ts) is authoritative)

Built by one extractor per dimension; rows are assembled in [`model.ts`](model.ts) and
bulk-inserted by [`build.ts`](build.ts) (which also writes the `meta` table directly).

### build metadata — `meta`
- **meta** — key/value build provenance: `schema_version` (bump → a consumer can reject an
  incompatible index), `built_at` (ISO), `git_rev` + `git_dirty`, `resolve`
  (`resolved`|`name-based`), `rows` (`streamed/<batch>`|`buffered`, the `--sink` mode), `scope`
  (`full`|`newest`), `tool`. Lets a consumer detect a STALE index (compare `built_at`/
  `git_rev` to the working tree), a `--no-resolve` index (FKs are NULL) or a newest-scope index
  (older version tiers + domain cells absent) before trusting it. The searcher reads all of these
  but `rows`, `scope` and `tool`, so its report header does not show the scope.

### `src/` dimension — [`extractSrc.ts`](extractSrc.ts)
- **module** — every `src/**/*.ts` (+ the simplified query map as a pseudo-module);
  `area`, `is_public`, `export_subpath`, `zone`.
- **symbol** — interface/class/type/function/const/enum, with `is_public` (directly
  importable), **`is_public_surface`** (importable OR a fluent-API/simplified interface —
  see the *publics-marking phase* below), **`is_abstract`** (1 for an `abstract class` — the
  shared implementation base), full span, JSDoc.
- **member** — methods/properties/getters of interfaces & classes, private ones included
  (signature **only** — the declaration up to the body/initializer, no implementation — + span +
  JSDoc; read the body via the span), with **`access`** = `public` | `protected` | `private` |
  `#private` (its modifier, or a `#` name; a section that hides what can't be called from outside
  filters on it: `--surface` doesn't inherit private members, `reconcile` compares public ones) and
  **`visibility`** = `public` | `public_impl` | `internal`
  (the publics-marking phase) and **`is_implementation`** (1 = the declaration has a body — the impl;
  0 = an overload/interface signature). For an OVERLOADED method the impl is the `: any` catch-all (not
  a callable overload); for a NON-overloaded method it is the single visible definition. A search uses
  this to land-on-impl → show the whole function, and to mark the catch-all in the by-name signature list.
  Members named by a **computed key** are kept under a bracketed name: `[index]`/`[call]`/`[construct]`
  for index/call/construct signatures, and `[source]`/`[sourceKind]`/… for an **identifier-keyed computed
  property** (`[source]: SOURCE`) — the phantom/branded-type pattern (case L). The brand→marker link is
  also captured as a `reference` row (role=`brand`), so the member shows on its owner's surface *and*
  `--ref-brand` lists every type a marker brands.
- **heritage** — `extends` / `implements` edges (`base_name` = head identifier), plus a
  **`commented`** flag (`implements` commented out in source, `/*Name,*/`, captured so a
  deliberate gap is distinguishable from a forgotten one) and a **`simplified`** flag
  (synthesised edges linking a builder to the simplified def it realizes — see *Three
  tricky patterns* §3). Real analyses filter `commented=0 AND simplified=0`. A **type alias
  that composes named types** (`type AB = A & B`, `type X = AbstractConnection<DB>`) emits the
  same `extends` edges from the alias to each top-level constituent (`emitAliasComposition`),
  and inline object-literal parts (`type Y = A & { x }`) contribute their members to the alias
  — so the surface/heritage closure flows THROUGH a `kind='type'` node instead of dead-ending on
  it (an `interface Foo extends AB` / `class C implements AB` reaches A's and B's members).
  Unions, mapped and conditional types carry no statically-knowable base/member set and are left
  alone; edges to TS-lib / unindexed names join nothing downstream (a harmless no-op).
- **constructs** — `(symbol_id, class_symbol_id)`: a constant whose type has a construct signature
  that returns an indexed class (`const SelectQueryBuilderOf = facadeConstructorOf(SelectQueryBuilder)`),
  so `--ref-new` of the class counts the `new` of the constant.
- **export_path** — `(symbol_id, subpath, version, deprecated)`: every entry of the `exports` map a
  public symbol is imported from; `version` is `v2` (`src/exports/v2/`) or `v1` (`src/exports/v1/`,
  `deprecated = 1`). The classification names the path of v2, or says a name is only in a deprecated
  path of v1.
- **reconcile** / **reconcile_gap** — the hand-maintained SIMPLIFIED definitions the docs
  render, mapped to the real code with a public-member diff (drift radar). `via`
  (`class`=collapsing query defs via a curated subtree map · `name`=same-name real symbol)
  and **`source`** — one row per (def, source) so a search can tell WHERE it's shown:
  `master` (simplifiedQueryDefinition.ts) · `doc` (the full reassembly cell) · `doc-inquery`
  (the subset extracts, `partial=1`). `reconcile_gap` carries `source` too. See *Three tricky
  patterns* §3.
- **invocation** — call graph of `src/` call sites: `caller_name`/`caller_kind` + the
  enclosing scope's span (`caller_start_line`/`caller_end_line` = the function to *read*
  for context), `callee_name`, `kind`, `line`/`col`, plus the type-resolved
  **`resolved_symbol_id`** / **`resolved_member_id`** of the callee (an exact call edge,
  not just a name). **`kind='operation'`** bridges the `keyof` dispatch (pattern §1): the
  operation name `'op'` passed where an operation is expected, resolved to the member of the
  `SqlBuilder` that its node will call through an element access.

#### Publics-marking phase (derives `symbol.is_public_surface` + `member.visibility`)
A finalization pass in `extractSrc.ts`, run once every symbol and member is known. The
rule, from the architecture: **only functions exposed by a PUBLIC INTERFACE are public.**
A *public interface* is an `interface` that is directly exported (`is_public`) OR lives in
the fluent-API area `expressions` / the curated `simplified` map — these are reached
through the public connection methods even though their module isn't directly importable.
From that the phase sets:
- `symbol.is_public_surface = 1` when the symbol is directly importable OR is such an interface.
- `member.visibility`:
  - `public` — declared on a public interface (the contract).
  - `public_impl` — a CLASS member with `access = 'public'` that the user reaches (*public by
    implementation*), decided by heritage: a public interface of the class's heritage closure
    declares its name (extends/implements, through classes, interfaces and composing aliases;
    commented `implements` count, they are the contract the compiler couldn't check), or a
    simplified def the class realizes (its root in `SIMPLIFIED_TO_ROOT` or a descendant), or the same
    for a class that extends it (a method of a base class that a subclass exposes, e.g.
    `AbstractSetsQueryBuilder.set`); or its class is exported, a base of an exported class (the
    methods of `AbstractConnection`), or a class of `src/typeSystem/` (a value source is an instance
    of the class of its data type). E.g. `AbstractSelect.orderBy`, `IntType.add`.
  - `internal` — the rest (e.g. `addOrderBy`, `ValueSourceNode.allowWhen`, a protected option).

Materialising these (vs. recomputing the heuristic per query) keeps the rule in ONE place
and makes consumer queries a single predicate (`WHERE visibility='public'`,
`WHERE is_public_surface=1`). The rule doesn't match by name alone: since the internals lost their `__`
prefix, a member of a node or of the data of a query (`query`, `params`, `allowWhen`) shares names with
the API and a name match would call it public.

### `test/` matrix dimension — [`extractTests.ts`](extractTests.ts)
- **test_block** — one `test()`/`it()` leaf, in its matrix cell (`db`,`version`,
  `connector`), full `describe > … > test` name, `is_active`. A name built by an expression (a template
  literal, `name + '-…'`) is kept as its source text, and a curried modifier
  (`test.skipIf(cond)(name, fn)`) is a test too. The tests of `test/runners/<db>/` and
  `test/environments/<db>/` are blocks too, with `version` = `runners` / `environments`, `db` = their
  folder (`general` for what is of no database) and an empty `connector`. A suite whose tests a helper
  declares (`describeRunnerContract({ label, … })`, `describeSyntheticErrors(…)`,
  `describeLocalTemporalValuesInAnyZone(…)`: any call of a `describe<Name>`) has no `test()` in its file, so
  the call is one block, named `describeRunnerContract(<label>)`, with the refs of its arguments (the
  runner class, the driver). The searcher counts these suites apart from the matrix.
- **test_ref** — one row per OCCURRENCE of an API name in a block (a name some symbol or member
  of the index has), with `line`/`col` and the type-resolved `resolved_symbol_id`/`resolved_member_id`. (The autogenerated
  `connector='documentation'` cells are excluded — they are the documentation dimension
  below.)

### documentation dimension — [`extractDocTests.ts`](extractDocTests.ts)
- **doc_test_block** — every snippet from the autogenerated doc-code cells, by `kind`:
  `test` (ts + documented SQL, asserted), `fn` (compile-only ts), `decl` (typescript
  type decls). Located by SOURCE markdown (`page`, `area`, `heading`, fence
  `start_line`..`end_line`) + the generated `.test.ts` span (`gen_*`) so a consumer can
  read the exact test. **`simplified_def`** names the interface/class a snippet declares when
  it's a simplified def (e.g. `SelectExpression`) — the precise def→doc anchor.
- **doc_test_ref** — one row per occurrence, plus the type-resolved
  `resolved_symbol_id`/`resolved_member_id`. Refs are taken from the COMPILED generated
  cell (so the checker resolves them) within the BEGIN/END region, then mapped back to
  `.md` coordinates (`md_line`/`md_col`) — the in-region copy is verbatim line-for-line,
  so `md_line = gen_line + (md_start − begin_file_line)` and the column is unchanged.
  Answers "where in the docs is `X` reflected / explained?".

### negative-type dimension — [`extractNegTypeTests.ts`](extractNegTypeTests.ts)
- **neg_type** — one row per `// @ts-expect-error` in a `test/db/<db>/types.negative/` cell:
  the `description` (the rule), `marker_line` → `target_line` (the code asserted to fail),
  `snippet`, and the enclosing `scope`. These compile-only files are otherwise just a coarse
  block in the test dimension; this makes each negative assertion first-class.
- **neg_type_ref** — the API names in the statement that contains the target line, resolved —
  "WHICH API (+ line) does this negative test guard?" (e.g. `onConflictOn`/`insertInto`/`values`).

### extras — [`extractExtras.ts`](extractExtras.ts)
Six dimensions the searcher's intents need (see [`../codeSearcher/MODEL.md`](../codeSearcher/MODEL.md) §5).
`version_gate`, `sql_emit`, `producer` and `reference` reuse the `extractSrc` declMap; `todo_marker` and
`emitted_sql` scan the test sources (no declMap).
- **version_gate** — one row per comparison against a per-db compatibility-version field
  (`compatibilityVersion <op> <numeric breakpoint>`) in the SqlBuilders: the enclosing method,
  the `operator` (mirrored so it reads field-first), the `breakpoint` literal. The navigation
  target for version/matrix work (`--version-gates`, case E).
- **sql_emit** — one row per SQL-ish string literal emitted inside a SqlBuilder method (`literal`
  + `literal_lc` for case-insensitive LIKE). The build-side bridge `--emits-keyword <fragment>`
  uses: from a bad SQL token to the code that emits it (case D/F).
- **producer** — `(member_id, produces_symbol_id)`: a member whose return type resolves (via the
  checker) to an indexed interface/class — "what call returns a receiver of this type" (`--ref-return`,
  case B). Self-returns (`this`) and unresolved types are skipped.
- **reference** — references to an indexed **element**, tagged by syntactic **`role`**.
  TYPE roles (`resolved_symbol_id` set): `type-arg` (used as a type argument `Outer<This>` —
  `--ref-type-arg`, the type-bug surface, case J), `param` (a parameter's declared type — `--ref-param`),
  `field` (a property/field's declared type — `--ref-field`). VALUE roles: `new` (a class constructed
  `new X(...)`, `resolved_symbol_id` set — `--ref-new`) and `property` (a MEMBER read/written via
  `x.member`, NOT a call callee — `resolved_member_id` set, `--ref-property`, cases B/L) and `brand` (a
  `unique symbol` used as a computed key `[sym]: T` — the phantom/branded-type markers in
  `src/vocabulary/marks.ts`, `resolved_symbol_id` set — `--ref-brand`, case L). The
  return-type position is omitted — `producer` (`--ref-return`) covers it. Resolution-based (uses
  `resolveToken`, honours `--no-resolve` → empty under it); each row carries the resolved FK (what is
  referenced), the site (`module_id`, `line`, `col`) and the **enclosing declaration as a traceable FK**
  (`enclosing_member_id` if the ref sits in a method/property, else `enclosing_symbol_id` — never a
  free-text name; its span/owner/name come from the joined row).

  *Note on the family's storage.* The searcher's "references by role" (`--ref-*`) is one agent-facing
  question spanning **two different storage kinds**: `reference` is an **occurrence** table (one row per
  textual site), whereas `producer` (`--ref-return`) and `heritage` (`--ref-implements`) are **semantic
  edge** tables (one row per resolved member→type / class→base relationship, reused by the produces
  lookup and the reconcile/coverage audit). The shape follows the *use*, not the role name — they are
  deliberately not the same table.
- **todo_marker** — one row per reason marker in a test cell (`file`, `line`, `tag`, `text`).
  Four forms are recognised: a `// TODO[<TAG>]` (the bracketed modifier → `tag`: `BUG`, `LIMITATION`, … or
  NULL for a bare `// TODO`) **and** the three first-class non-TODO markers, each under its own tag —
  **`// NOT-SUPPORTED: <reason>`**, **`// NOT-APPLICABLE: <reason>`** and **`// MOCK-ONLY: <reason>`**
  (matching the audit's `NOT_SUPPORTED_REASON` / `NOT_APPLICABLE_REASON` / `MOCK_ONLY_REASON`). The
  searcher classifies by tag into **five distinct
  categories**: `--bugs` (`tag='BUG'` — a src/ defect; `test/BUGS.md`), `--limitation`
  (`tag='LIMITATION'` — not covered yet / harness; `test/LIMITATIONS.md`), **`--not-supported`**
  (`tag='NOT-SUPPORTED'` — the engine / this engine version / its build / the driver can't run it;
  `test/ENGINE_SUPPORT.md`), **`--not-applicable`**
  (`tag='NOT-APPLICABLE'` — a *permanent dialect boundary*, the test runs in the cells whose dialect
  supports it) and **`--mock-only`** (`tag='MOCK-ONLY'` — a **live, fully-running** test whose INPUT is
  mocked). None is ever merged into another (different cause, different future). `--cell-caveats`
  surfaces the four DISABLED-test categories by cell, counted per category; MOCK-ONLY is excluded there
  (it blocks no wave and repeats identically across every cell).

    **Extraction scans `test/db/` only.** It used to scan all of `test/`, and that swept up the tooling's
    own prose: the audit checks that DOCUMENT these markers quote them verbatim
    (`// TODO[BUG]: <reason>`), and each quote was indexed as a marker. Not harmless — those quotes were
    at one point the **entire** BUG population (22 of 22), so `--bugs` reported "22 known bugs" with none
    in the matrix and listed audit source files instead of tests. A marker is only real on a test.

    **A marker's `text` spans its continuation lines.** A reason rarely fits on one line, so extraction
    keeps consuming the following `//` lines until a non-comment line or another marker. Line-scoped
    capture truncated the reason at the first newline, which silently broke the name-scoped sections —
    a marker whose second line read "…the only way to reach the `transformValueFromDB` arm under test."
    was invisible to a `--mock-only` search for that symbol. Any other `// TODO[<tag>]` is indexed, not
    yet consumed.
- **emitted_sql** — one row per `toMatchInlineSnapshot` argument that looks like SQL, in a matrix
  cell (`source='test'`) or a generated documentation cell (`source='doc'`). NO block FK: the
  searcher recovers the owning block by `file` + line-containment (`test_block.start_line..end_line`,
  or `doc_test_block.gen_start_line..gen_end_line`), so this stays decoupled from those extractors.
  Surfaced by `--emitted-sql` (the SQL a symbol's tests/docs assert, cases C/D) and matchable by
  fragment for the stale-SQL sweep (case F).

## Three tricky patterns it captures

The index goes out of its way to handle three `ts-sql-query`-specific shapes a naïve
name-based pass would miss.

### 1. `keyof` operation dispatch — crossing dynamic dispatch

[`src/sqlBuilders/SqlBuilder.ts`](../../../src/sqlBuilders/SqlBuilder.ts) declares one
interface per group of operations (`SqlFunction0/1/2`, `SqlComparator*`,
`AggregateFunctions*`, …) and groups them into a single **`SqlBuilder`**, implemented by
**`AbstractSqlBuilder`**. To avoid a case per operation, a value source stores the
operation as `operation: keyof Sql…`, and the node strategies of
[`src/nodes/`](../../../src/nodes/README.md) (e.g. `SqlOperation1Node` in
[`src/nodes/operations.ts`](../../../src/nodes/operations.ts)) dispatch with
`sqlBuilder[this.operation](…)` — an ELEMENT access whose target is dynamic, invisible
to a name-based call graph.

The bridge: the operation name is a string LITERAL at the **creation** site, passed where an
operation is expected — a node creation such as `newSqlOperation1ValueSource('concat', …)`, the
shortcuts the classes of the data types in `src/typeSystem/` call (`operation0(this, 'asInt',
IntType)`), or a helper of theirs that forwards it (`partOf(this, 'year')`,
`withDuration(this, 'addDuration', …)`). The literal may sit in a branch of a conditional argument,
through parentheses (`operation1(this, reject ? 'yearMonthWithRejecting' : 'yearMonthWith', …)`):
each branch is a candidate, never the condition (`operation === 'until' ? 'zonedUntil' : 'zonedSince'`
compares `'until'`, it doesn't pass it). The indexer recognises it by the checker, not by a list of
names: a string argument that is the name of a method of an interface of `SqlBuilder.ts`, whose
**contextual type** admits that very literal (the parameter is a `keyof` of an interface of
`SqlBuilder.ts`, a union of operation names, or a type parameter constrained to one) and that names a
property of `SqlBuilder`. A union of its own counts only for a parameter that receives an operation
(its name says `operation`), or when every text of the union, as the checker resolves it, names a member
of `SqlBuilder` (a `keyof` of its interfaces, however it is printed): an operation has the name of a
field or a unit too (`'day' | 'hour'`). It records an
`invocation.kind='operation'` edge **resolved to that member of the SqlBuilder**
(`resolved_member_id` → `SqlFunction1.concat`), so the precise chain crosses the keyof —
`--search concat` climbs to `concat()`/`concatIfValue()`, and `--ref-implements` goes on to
`AbstractExpressionsSqlBuilder.concat` and the override of each dialect. A new helper needs no change
here. (An operation that is only ever a variable, never a literal at any call, has no static name.)
`tests:where-is:check` fails when an operation of `SqlBuilder.ts` has no caller and isn't in its list of
operations without a caller, each with its reason.

### 2. interface → builder implementation coverage

The interfaces in `src/expressions/*` are meant to be IMPLEMENTED by the builders in
`src/queryBuilders/*`. Some `implements` entries are **commented out** in source
(`/*Name<…>,*/`) because the type was too complex for the compiler — deliberate gaps the
AST drops. The indexer parses those too (**`heritage.commented=1`**), so a deliberate gap
is distinguishable from a forgotten one.

That powers a **coverage audit** (a query over `heritage`): close the real
`implements` edges upward over `extends`; any `src/expressions` interface outside that
closure is uncovered — then split into deliberate (commented), by-design families
(`*Filter` / `*FragmentExpression` / `FragmentBuilder*` / callbacks, never
builder-implemented), and the real CANDIDATES to check. Run it after adding interfaces to
confirm none was forgotten (the last sweep left only `NotSubselectUsing`, a typing-system
internal).

### 3. simplified definitions → the real implementing class (and drift detection)

[`src/undistributed/simplifiedQueryDefinition.ts`](../../../src/undistributed/simplifiedQueryDefinition.ts)
holds hand-maintained, compiler-protection-free SIMPLIFIED versions of the query types —
the ones the docs render (indexed as `area='simplified'`, and as the generated `decl`
doc cells). A curated table in [`reconcileSimplified.ts`](reconcileSimplified.ts) maps each to the
**root class** of the subtree that implements it (e.g. `SelectExpression → AbstractSelect`,
`Connection → AbstractConnection`), and the tool **expands DOWN to the root + every
descendant class**. Coverage is the UNION of that whole chain, so members spread over deeper
or specific classes — `Connection`'s methods split across the per-db connections — stay
discoverable WITHOUT hardcoding the leaves (a new subclass is picked up automatically), and
synthesised edges land on every class in the chain so the call-chain finds the simplified
def wherever it lands. The root is the topmost OPERATION-SPECIFIC class (the abstract base
where one exists, else the concrete builder — never the universal `AbstractQueryBuilder`).
Members match by NAME. From that:

- a synthesised **`heritage`** edge (`class implements <simplified>`, `simplified=1`) makes
  the simplified def show up as "another implemented interface", so it's discoverable
  through the same tooling: internal → call-chain → builder → simplified def → docs.
- a **`reconcile`** row + **`reconcile_gap`** rows record the public-member diff: members
  the simplified is **missing** (reachable on a mapped class, absent from the simplified —
  over-broad) or **extra** (reachable on NO mapped class — genuine drift: a rename / a
  member that no longer exists). A drift radar for the hand-maintained map.

That's pass 1 (the collapsing query defs, `via='class'`, `source='master'`). The rest is
covered by NAME (no edges — already name-discoverable, just the diff), and **each of the three
simplified sources is reconciled separately** so a search can tell WHERE a def is shown
(`reconcile.source`, and `reconcile_gap.source` on the member detail):

- `source='master'` — the other defs in `simplifiedQueryDefinition.ts` (ValueSource hierarchy,
  TypeAdapter, …) vs their real same-name symbol.
- `source='doc'` — `simplifiedDefinition.generated.test.ts` (the full reassembly of the doc
  pages): a per-source row for **every** def it shows, including ones also in the master
  (`SelectExpression`, `Connection`, …) PLUS the **doc-only additions** (the `TsSqlError`
  ecosystem, query-runner config, filter types — shown with internals stripped). A def of the cell
  is read with what it inherits through `extends` and `implements` from the other defs of the cell,
  as the master is (`TypeAdapterValueToDBContext extends TypeAdapterContext`); a doc-only addition is
  compared with the real members reached through the same bases only (`NoExecutionQueryRunner`,
  shown without its base, with its own).
- `source='doc-inquery'` — `simplifiedDefinitionInQuery.generated.test.ts` (the SUBSET extracts
  showing only the methods relevant to a query). `partial=1`: its `missing` is by design (a
  subset), so it emits no `missing` gaps — only `extra` (shown-but-not-real = a real error).

The **def→doc-location anchor** is `doc_test_block.simplified_def` (the interface/class a snippet
declares). So the precise chain `internal addOrderBy → (invocation) orderBy → (heritage
simplified=1) SelectExpression → doc_test_block WHERE simplified_def='SelectExpression' →
doc_test_ref orderBy` lands on every doc page that shows the simplified Select's `orderBy`,
grouped by `source`. (Actual *usage* of `orderBy` in query-example snippets is the complementary
path: `doc_test_ref.resolved_member_id` → the real member, in `docs/queries/*.md`.)

**What the real side is.** Its contract: the public members a public interface of the heritage of each
class declares (`member.visibility` `public` or `public_impl`, see the publics-marking phase). A field of a
class without modifier that no interface declares (`DynamicConditionBuilder.definition`, its `process*`
methods) is not part of it, so it is never "missing". A def may also show **protected** members, the ones a
subclass overrides or reads (the simplified `Connection` lists `compatibilityVersion`, `escape`,
`transformValueToDB`…; `Table`, `View` and `Values` list `column`, `primaryKey`, `virtualColumnFromFragment`…,
all without a modifier): they are documented there, not drift, so they are never "extra".

Caveat: `missing_in_simplified` is **over-broad** for `via='class'` — the member closure is
name-based, so it crosses generic interfaces the type system actually keeps apart (a delete
builder appears to "reach" `groupBy`), the same limitation as the call chain. Treat it as
candidates. `extra_in_simplified` is the clean drift signal; the current sweep flags only a
handful of minor groupings (the simplified flattens a method onto a type whose real interface
puts it on a sibling). The mapping/discoverability is exact.

## The simplified definitions — sources & reading semantics

The docs render hand-maintained, compiler-protection-free SIMPLIFIED versions of the library
types (so a reader — or the agent — can reason about the API without the heavy generics). The
index touches several files; know which is which:

| File | Role | How the index reads it |
|---|---|---|
| `src/undistributed/simplifiedQueryDefinition.ts` | **The MASTER** — the COMPLETE simplified defs of `src/expressions` (Select/Insert/Update/Delete/Connection/ValueSource hierarchy/…). The author writes it, then manually decomposes it across doc pages. | `extractSrc.ts` indexes it as the `simplified` pseudo-module (`area='simplified'`) — symbols + members. Feeds reconcile passes 1 (`via='class'`) & 2 (`via='name'`, `source='master'`). |
| `src/errors/TsSqlErrorReason.ts`, `src/errors/TsSqlError.ts` | The error types. Self-contained, so it is NOT replicated in the master — it IS the source, shown in the docs directly with the few internal impls stripped (the extractor injects dummies by replacing strategic comments, without shifting lines). | Indexed as normal `src/` symbols. Its simplified doc copy is read from the generated cell (below) for reconcile pass 3. |
| `docs/**/*.md` | The master decomposed into pages + the additions (the `TsSqlError` ecosystem, query-runner config, filter types). | The snippets become the documentation dimension (`extractDocTests.ts` → `doc_test_*`). |
| `test/db/general/newest/documentation/simplifiedDefinition.generated.test.ts` | The generated cell that reassembles those doc pages = master + additions. | reconcile `source='doc'`: a per-source row for **every** def it shows (incl. master defs) + the **doc-only additions**. Also a `doc_test_block` per snippet, tagged `simplified_def`. |
| `test/db/general/newest/documentation/simplifiedDefinitionInQuery.generated.test.ts` | **SUBSETS / extracts** — the query docs show only the methods relevant to that query scope, NOT the full defs. | reconcile `source='doc-inquery'`, `partial=1` (its `missing` is by design, so no `missing` gaps). Also `doc_test` blocks, tagged `simplified_def`. |

**`BEGIN/END` is the boundary.** In every generated cell, only the code between
`// BEGIN <page>:<line>` and `// END <page>:<line>` comes from the `.md` (the actual snippet);
everything outside is test scaffolding (imports, the mock, `void` usage marks, `assertSql`).
The MASTER carries the same markers (page-less `// BEGIN` / `// END`), wrapping the real defs;
the trailing `makeCompilerHappy` `ValueSource` merge + noop type aliases (compiler scaffolding)
sit OUTSIDE them. The extractors honour these by **line range** over the complete compiled file:
- `extractSrc.ts` indexes only the master declarations inside its BEGIN/END region — the
  `makeCompilerHappy_*` placeholders are simply never indexed (no name filter needed).
- `extractDocTests.ts` takes each snippet's refs from inside its BEGIN/END pair (then maps
  positions back to the `.md`) — never the scaffolding.
- reconcile pass 3 keeps only declarations **inside** a BEGIN/END region when parsing the cell.

**Knowing which source you're looking at.** A `reconcile` row's `source` distinguishes master
vs doc; a `doc_test_block.page` gives the exact `.md` page of a doc snippet; `area='simplified'`
on a `symbol`/`member` is always the master file.

## Consume it

```ts
import { openIndexDb } from 'test/lib/codeIndexer/db.js'   // or any SQLite reader
const db = await openIndexDb('test/lib/codeIndexer/generated/code-index.sqlite')
const rows = db.all(`SELECT db, count(DISTINCT id) AS tests
                     FROM test_ref JOIN test_block ON test_block.id = test_ref.test_block_id
                     WHERE symbol_name = ? GROUP BY db`, ['groupBy'])
db.close()
```

- DDL: [`schema.ts`](schema.ts). Row shapes / INSERT column orders: [`model.ts`](model.ts).
- The index is read-only after the build. Counts are derived: occurrences of a name =
  `COUNT(*)` over the relevant `*_ref` table.

### Useful queries

```sql
-- Build provenance / staleness gate (run FIRST in a consumer): is the index resolved,
-- which git rev, and was the tree dirty? Compare git_rev to `git rev-parse HEAD`.
SELECT key, value FROM meta;   -- schema_version, built_at, git_rev, git_dirty, resolve, rows, scope, tool

-- Existence & classification (kills hallucinated API)
SELECT (SELECT count(*) FROM symbol WHERE name=:n AND is_public=1) AS public_symbol,
       (SELECT count(*) FROM member WHERE name=:n)                 AS members;

-- Where reflected in the docs (page:line:col + section + db)
SELECT dtb.page, r.md_line, r.md_col, dtb.heading, dtb.kind,
       group_concat(DISTINCT dtb.db) AS dbs
FROM doc_test_ref r JOIN doc_test_block dtb ON dtb.id = r.doc_test_block_id
WHERE r.symbol_name=:n GROUP BY dtb.page, r.md_line, r.md_col;

-- Where used in src + the enclosing function to read
SELECT m.path, i.caller_name, i.caller_start_line, i.caller_end_line
FROM invocation i JOIN module m ON m.id = i.module_id
WHERE i.callee_name=:n AND i.caller_name IS NOT NULL;

-- EXACT usage of one specific member (e.g. EqualableValueSource.equals), collision-free:
-- resolve the member id once, then count test occurrences that bind to THAT member.
SELECT count(*) AS uses
FROM test_ref tr
WHERE tr.resolved_member_id = (
  SELECT mm.id FROM member mm JOIN symbol s ON s.id = mm.symbol_id
  WHERE s.name = 'EqualableValueSource' AND mm.name = 'equals');

-- Method coverage handling resolution-scatter: ALL real members named :m across the family
-- (a fluent call binds to an overloaded interface signature, not the impl — see the caveat).
WITH fam AS (
  SELECT m.id FROM member m JOIN symbol s ON s.id = m.symbol_id
  JOIN module mo ON mo.id = s.module_id WHERE m.name = :m AND mo.area != 'simplified')
SELECT 'test' dim, count(*) n FROM test_ref    WHERE resolved_member_id IN (SELECT id FROM fam)
UNION ALL SELECT 'doc', count(*)  FROM doc_test_ref WHERE resolved_member_id IN (SELECT id FROM fam);

-- Negative-type coverage: which API a `@ts-expect-error` guards, with its rule + .md line.
SELECT nt.db, nt.file, nt.marker_line, nt.description, group_concat(DISTINCT m.name) AS guards_api
FROM neg_type nt JOIN neg_type_ref r ON r.neg_type_id = nt.id
JOIN member m ON m.id = r.resolved_member_id
GROUP BY nt.id;
```

## Architecture & how to modify it

The pipeline is a straight line — **extractors → rows → DDL → bulk insert**, with one
file per concern. To change behaviour you almost always touch the three that mirror
each other (schema ↔ model ↔ extractor), kept in sync by hand.

```
        resolve.ts  buildProgram(): ONE program over src/ + test/ in the server of the API
        │           (declMap declaration-node → row, the Resolver for the refs, by file)
        ▼
  extractSrc.ts         ─┐  READ the complete, compiled source files from the Program
  extractTests.ts        │  (BEGIN/END honoured by line range, never sliced); resolve
  extractDocTests.ts     │  each reference via the checker → resolved_*_id; emit row
  extractNegTypeTests.ts │  objects (ids from a shared Ids counter)
  extractExtras.ts       ─┘
        │  walk.ts only ENUMERATES paths (test/) to feed the Program lookup
        ▼
  model.ts   row TYPES (one interface per table) + INSERTS (sql + column order)
        │
        ▼
  build.ts   buildProgram() → open db → exec SCHEMA → extractors, one dimension at a time, each inserted as it is extracted → close
        │
        ▼
  db.ts      IndexDb backend (bun:sqlite / node:sqlite / better-sqlite3)
```

| File | Role |
|---|---|
| [`resolve.ts`](resolve.ts) | `buildProgram()` (the single src+test program in the server of the API, its checker, the twins left out of it) + the `declMap` type + the `Resolver` (the ref tokens of a file → indexed `symbol`/`member` rows, in one request). |
| [`walk.ts`](walk.ts) | recursive `*.ext` file walk (bun has no `globSync`) — enumerates paths; the SourceFiles come from the Program. |
| [`extractSrc.ts`](extractSrc.ts) | symbols/members/heritage/invocations + the simplified-master pseudo-module (BEGIN/END-restricted); builds the `declMap` the other extractors resolve against. |
| [`reconcileSimplified.ts`](reconcileSimplified.ts) | the curated `simplified def → class` table + the synthesised heritage edges and the member-coverage diff (`reconcile`/`reconcile_gap`). Edit the table here to add a mapping. |
| [`extractTests.ts`](extractTests.ts) | `test_block`/`test_ref`; **exports the shared AST helpers** (`cellOf`, `asTestCall`, `describeName`, `firstStringArg`, `collectRefPositions`) reused by `extractDocTests`. |
| [`extractDocTests.ts`](extractDocTests.ts) | the documentation dimension (BEGIN/END snippet regions in the compiled generated cells; refs resolved, positions mapped back to the `.md`). |
| [`extractNegTypeTests.ts`](extractNegTypeTests.ts) | `neg_type`/`neg_type_ref` — one row per `// @ts-expect-error` in `types.negative` cells + the API it guards (resolved). |
| [`extractExtras.ts`](extractExtras.ts) | `version_gate`/`sql_emit`/`producer`/`reference` (`extractExtras`), `todo_marker` (`extractTodoMarkers`) and `emitted_sql` (`extractEmittedSql`). |
| [`verify.ts`](verify.ts) | structural smoke test (`tests:index:verify`) — re-extracts in `--no-resolve` mode and asserts counts/referential-integrity/id-uniqueness/reconcile invariants in memory. |
| [`model.ts`](model.ts) | `*Row` interfaces + `INSERTS` (the SQL + column order + a `row()` mapper) + the `Ids` counter. |
| [`schema.ts`](schema.ts) | the SQLite DDL as one exported `SCHEMA` string. |
| [`build.ts`](build.ts) | orchestrator + the CLI entry (runs on import). |
| [`db.ts`](db.ts) | the `IndexDb` abstraction + the three `open*IndexDb` backends. |

### Add a column to an existing table
1. **`schema.ts`** — add the column to the `CREATE TABLE`.
2. **`model.ts`** — add the field to the `*Row` interface AND to that table's `INSERTS`
   entry (both the `sql` column list and the `row()` array — keep them aligned).
3. The **extractor** for that table — populate the field on every row it pushes.

### Add a whole dimension (new table + extractor)
1. **`schema.ts`** — new `CREATE TABLE` (+ indexes).
2. **`model.ts`** — new `*Row` interface(s) + a new `INSERTS` entry per table.
3. **new `extractXxx.ts`** — take `(ip, resolver, ids)`, read SourceFiles from the program
   (`ip.sourceFile(rel)`, `sourceFilesOf`), return `{ ...rows }`; reuse `walk.ts` (path enumeration) and
   the exported AST helpers from `extractTests.ts` (`collectRefPositions`, then
   `resolver.resolveMany(tokens)` once per file for the resolved FKs). Give a twin
   (`ip.twins`) the rows of its representative.
4. **`build.ts`** — call the extractor inside its own block scope, `insertMany` its rows, push a
   count line, and let it fall out of scope (the per-dimension streaming pattern).

### Add a runtime backend
Implement one more `open*IndexDb(path): Promise<IndexDb>` in [`db.ts`](db.ts) (the
interface is small: `exec` / `run` / `insertMany` / `all` / `close` / `backend`), and
wire it into the `openIndexDb` dispatcher. Everything above `db.ts` is backend-agnostic.

### Conventions & gotchas (read before editing)
- **`schema.ts` is a JS template literal** — a stray backtick (`` ` ``) or `${` in a SQL
  comment ends the literal and breaks the file. Keep them out of SCHEMA comments.
- **`schema.ts` ↔ `model.ts` must stay in lockstep**: a column added in one but not the
  other is a silent `INSERT` mismatch. The `row()` array order must match the `sql`
  column order.
- **Type-resolved + a name fallback.** `*_ref`/`invocation` rows carry both the
  `symbol_name` (text) and the checker-resolved `resolved_symbol_id`/`resolved_member_id`.
  Prefer the FK (exact, collision-free); the name is the fallback for refs that bind
  outside the indexed surface. The one thing the checker can't do — the **commented `heritage`**
  capture (text the AST drops) — is still handled by string parsing.
- **Ask the checker by batches.** Every question is a round trip to the server: collect the tokens of a
  file, ask once, and fill the rows (`Resolver.resolveMany`); never one request per token.
- **`*_ref` tables are one row per occurrence** (with `line`/`col`); a count is
  `COUNT(*)`, not a stored column.
- **One program over `src/` + `test/`** (built in `resolve.ts` from
  `test/tsconfig.json`), shared by every extractor — no per-file `createSourceFile`, no
  in-memory slicing. It uses the API of TypeScript 7.1 (`typescript/async`) through
  [`../tsApi.ts`](../tsApi.ts), with tsrs as the server ([`../TS_API.md`](../TS_API.md)).
- Typecheck edits with `bun run validate:tests`.

## Notes

- The `.sqlite` is a **disposable derived artifact** — gitignored; don't commit it.
- Rebuild after `src/`, `test/` or `docs/` change. If `docs/` changed, regenerate the
  doc-code cells first (`bun run codegen:doc-code`) so the documentation dimension is
  current.
- Unlike a pure-parse pass, it builds a real type-checked program over the whole tree: the newest
  index takes about 15 s and peaks at about 4.3 GB (the client and the server together), the full one
  about 30 s and 5 GB ([`test/BENCHMARKS.md`](../../BENCHMARKS.md#the-tools-of-the-compiler-api)).
