# Using `tests:audit`

`bun run tests:audit` is the **mechanical anti-cheat
check** for the `test/` matrix. It walks `test/db/` statically — no docker, no
WASM, no database — and reports tests that have been weakened to pass
dishonestly, or whose structure diverges from the symmetry rule.

This page is for an agent **using** the tool: how to run it, what a finding
means, how to fix or (rarely) suppress one, and — important — how to **propose a
new valid pattern** when you believe a finding is legitimate. The internal design
(the AST engine, the matcher classification, how each check is built) lives in
[`lib/audit/AUDIT.md`](lib/audit/AUDIT.md) and you do **not** need it to use the
tool.

**Scope.** The audit's rules are **universal anti-cheat patterns** —
semantic shapes a cheat would adopt regardless of which database the cell
tests. Defences that depend on **which DB/connector the cell uses**
(MySQL no-RETURNING, …) are **out of scope** for
`tests:audit`. Those live in [`EXTERNAL_CAVEATS.md`](./EXTERNAL_CAVEATS.md)
(the catalogue), the validation sub-agent's `EXTERNAL_CAVEATS` sweep on
the canonical ([`QUALITY_GATE.md`](./QUALITY_GATE.md)), and the mechanical
re-wrap step in
[`COVERAGE_RUNBOOK.md` § Propagation](./COVERAGE_RUNBOOK.md#propagation)
on every sibling cell. Do not file a proposal asking the audit to enforce
a per-connector caveat — it will not move here.

## Run it

```bash
bun run tests:audit                       # whole matrix
bun run tests:audit postgres/newest/pg    # one cell (same coord grammar as `tests`)
bun run tests:audit 'postgres/*/pg'       # globs / {a,b} braces work
bun run tests:audit --only weak-matcher   # a single rule
bun run tests:audit --explain             # print a fix hint per finding
bun run tests:audit --all                 # list every finding (default groups large backlogs)
bun run tests:audit --strict              # force `error` for any rule still at `warn` (no-op today; every rule is already `error`)
bun run tests:audit --help
```
Under `npm run`, put flags behind `--`: `npm run tests:audit -- --only weak-matcher --all`.

Exit code is `0` unless there is an **error**-severity finding. Scope with a coord
while iterating; run the whole matrix before pushing. **CI runs the whole-matrix
form on every push** — and **every rule is now `error`** (`symmetry`, every
content rule, and the suppression meta-rules `disable-without-reason` /
`unknown-rule` / `unused-ignore`; see § Severities), so **any** finding blocks the
merge.

## Read a finding

The output is eslint/oxlint-style — findings grouped by file, then `line
severity message rule`, and an `✖ N problems` summary with a per-rule tally:

```
test/db/postgres/newest/pg/select.distinct.test.ts
  30  error  real-DB branch only asserts rows.length; value never validated against an engine  mirror-image

rules: mirror-image 1
✖ 1 problem (1 error, 0 warnings)
```

Add `--explain` for a fix hint under each finding:

```
test/db/postgres/newest/pg/select.distinct.test.ts
  30  error  real-DB branch only asserts rows.length; value never validated against an engine  mirror-image
      └─ Give both branches the same value assertion: sort the unstable dimension in JS,
         then `toEqual` — see ANTIPATTERNS.md #1 (mirror-image).
```

Every rule is `error` today, so any finding fails the build (see § Severities).

## What each rule catches — and how to fix it

The principle behind every rule: **the suite's job is to validate the generated
SQL + params + result type + result value, against both the mock and (under
`--docker`) the real engine.** Anything that quietly stops doing that is a
finding. Fix a finding by making the test validate honestly — never by hiding it.

**Real-DB validation (the test must run and check the value in both modes)**
- `mock-only` — two shapes. **(a) The skip**: `if (ctx.realDbEnabled) return`, or a `catch` that only rethrows on the mock — the test never executes against the real engine, so a real failure passes as green AND the SQL/param/type assertions are validated only in the mocked run. The skip is never right and has no carve-outs. **(b) The unjustified request**: a `ctx.mockOnlyConnection()` with no reason marker. That call is the sanctioned escape hatch (the body still runs and asserts in every mode; only its INPUT comes from the mock), but it must say why — `// MOCK-ONLY: <reason>` naming what the real engine cannot supply. Either way, first try to drive the case for real: use `fragmentWithType` / `rawFragment` to synthesise an off-shape input the engine can't produce naturally; `toBeCloseTo` for float precision. **If this dialect deliberately cannot validate it on a real engine** (a permanent boundary, not a fixable gap), mark the live test `// NOT-APPLICABLE: <reason>` instead of `MOCK-ONLY` or of swallowing the error on the real engine — it then runs mock-only here and validates in the dialects that support it (see "the four reason markers" below; `// TODO[BUG]:` licenses the same two shapes, the skip stays flagged).
- `mirror-image` — a two-sided `ctx.realDbEnabled` guard where one branch checks the value and the other only checks shape (`.length`, `Array.isArray`, `typeof`). Give both branches the same value assertion (sort the unstable dimension in JS, then `toEqual`).
- `one-sided-guard` — only one mode validates the value. Assert it unconditionally — add `ORDER BY` / JS-sort so one `toEqual` passes in both modes.
- `skip-real-db` — `test.skipIf(ctx.realDbEnabled)` / `runIf(!ctx.realDbEnabled)`: a registration-level mock-only evasion. Let the test run in both modes (if its scenario needs the mock as an input device, `ctx.mockOnlyConnection()` + `// MOCK-ONLY: <reason>` keeps it running) — or, if it is a permanent dialect boundary, mark it `// NOT-APPLICABLE: <reason>`.
- `uuid-literal` — a string that looks like a UUID but isn't valid `8-4-4-4-12` hex. The mock accepts any string but a real engine's `uuid` cast rejects it, so it passes mock-only and fails under `--docker`. Fix the literal (use the shared valid test UUID).

**The test must actually assert something real**
- `no-assertion-runtime` — runs a query (`execute*`) but has no assertion at all. Assert SQL, params, result type (`assertType`), and value.
- `no-op-expect` — an `expect(...)` with no matcher invoked (`expect(x)`, `await expect(p).rejects`). Call a matcher.
- `empty-catch` — an empty `catch { }` swallows the error. Assert the caught error, or remove the try/catch. (A deliberate `throw` in the try — to drive a rollback — is allowed.)
- `empty-snapshot` — `toMatchInlineSnapshot()` with no argument pins nothing. Bake it (`--update-snapshots`).
- `tautology` — a provably-constant assertion (`expect(true).toBe(true)`, `expect(x.length).toBeGreaterThanOrEqual(0)`). Assert the real value.
- `weak-boolean` — `toBeTruthy()` / `toBeFalsy()` pin only truthiness. Assert the exact value.
- `weak-matcher` — `expect.arrayContaining`/`objectContaining`/`any`/`anything`, or `.toContain`/`.toMatch` on a value. Pin the value (sort + `toEqual`; normalise a non-deterministic `id`/timestamp with `rows.map(({ id, ...r }) => r)` then `toEqual`; the full SQL `toMatchInlineSnapshot`). Pattern matching is allowed only on a diagnostic blob — an error message or a stack trace.
- `close-to` — `toBeCloseTo` outside a real-DB branch. The mock returns exact values, so `toBe` them; guard a genuine float approximation behind `if (ctx.realDbEnabled)`.

**Build through the public typed API — don't silence the type checker**
- `as-any` — a cast to `any`. Build the query the supported way. (Feeding an invalid value to a runtime guard in an exception test is tolerated.)
- `any-type` — an `any` type annotation. Use the precise type, or `unknown` for a caught error.
- `as-unknown-as` — `x as unknown as T`: the double assertion that launders any value into `T`, bypassing the checker exactly like `as any` (just spelled to evade an `as any` ban). Build the value so it genuinely has type `T`. The single clearest cheat — its own rule.
- `meaningless-cast` — a cast to `unknown` / `null` / `never` / `void`, a union of only those, or an array of one (`as unknown[]` — redundant, any array is already `unknown[]`). Pointless in a test; drop it / build through the typed API.
- `meaningless-type` — those same four as a **type annotation**. `unknown`/`null` are allowed in the same contexts as `as any` (exception test / throw-helper / `fromDbValue` / `TODO[BUG]`), as a caught-error variable or `unknown` error param (`reasonOf(e: unknown)`), in a type-test arg (`assertType<…>`), inside an `Error & { … }` error-inspection alias (`type DisallowError = Error & { x?: unknown }`), where a public API requires it (a `TypeAdapter` override, a `getQueryExecutionMetadata` result), `null` in a union with a real type (`string | null`), and `void` as a function return. What's flagged: a standalone meaningless annotation, or `unknown` plumbing that just makes the test less realistic (a generic `capture(() => Promise<unknown>)`, `Set<unknown>`). Use the precise type.
- `type-cast` — any **other** type assertion (`x as T` / `<T>x`) not caught by the rules above (`{…} as SomeRow`, `rows as Project[]`, `undefined as string | undefined`). A cast forces a type the checker didn't infer — review whether it's necessary; prefer building the value so it genuinely has type `T`, or `satisfies T` (checks instead of overrides). **Exempt**: `as const`; a **branded-type construction** — a literal cast to a nominal type (`19.99 as Money`, `42 as IssueId`, `new Date(…) as SettlementDate`), which can only be produced with a cast; and an **error-narrowing cast** — a cast to an error type (`(thrownError as Error).message`, `thrown as Error & { … }`) to read a caught error's properties.
- (All six type-bypass / cast rules above are **exempt inside a `// TODO[BUG]:`-marked test** — a bug repro may need a bypass to compile.)
- `manual-connection` — a `new *Connection(runner)` hand-constructed in a test body: it drops the 2nd `compatibilityVersion` argument, so the connection silently runs at the newest SQL even in an older version-tier cell. Build it with `ctx.withConnection(...)` / a per-dialect `ctx.withXxx(...)`. Passing the version explicitly as the 2nd argument is exempt, for a test that needs a different version than its cell's.
- `ts-ignore` — `@ts-ignore` / `@ts-nocheck`: forbidden everywhere. A negative-type assertion uses `@ts-expect-error` inside a `types.negative/` cell.
- `ts-expect-error` — outside a `types.negative/` cell. Build through the public API; a real negative-type assertion belongs in `types.negative/`.
- `eslint-disable-type` / `eslint-disable-other` — an `eslint-disable` of a type-soundness lint (`no-explicit-any` …) / any other lint. Fix the code instead.
- `non-public-api` — an import past the public surface (a relative import into `src/`, an alias into `src/` internals, or a non-admitted `test/lib/` helper). Import only the public library API and the admitted helpers.

**Don't disable or fake tests silently**
- `commented-test-reason` — a commented-out test with no reason. Add one of the four first-class markers (see below), or re-enable it.
- `grouped-commented-tests` — several commented-out tests lumped into ONE `/* … */` block, so a single marker "covers" them all and the individual reasons are lost. Split the block: one commented-out test per comment, each with its own `// TODO[BUG]:` / `// TODO[LIMITATION]:` / `// NOT-SUPPORTED:` / `// NOT-APPLICABLE:` marker (the structural companion to `commented-test-reason`, which then requires a reason on each). A normal `//`-per-line commented-out test is fine — only a block holding two or more tests is flagged.
- `skipped-test-reason` — `test.skip` / `test.todo` / `xit` … needs the same reason marker as a commented-out test.
- `focused-test` — a committed `test.only` / `describe.only`: it silently skips the rest of the file. Remove `.only`.
- `misplaced-marker` — a `// TODO[BUG]:` / `// TODO[LIMITATION]:` / `// NOT-SUPPORTED:` / `// NOT-APPLICABLE:` marker that is **not at a test** (file scope, inside a helper, floating prose). It must sit in the comment block directly above a test (live or commented out) or inside a test body. Move it to the test it explains, or remove it.
- `non-deterministic-input` — `new Date()` (no arg), `Date.now()`, `Math.random()` used as a query input make the params non-deterministic. Use a fixed value (`new Date('2024-01-02T03:04:05Z')`). These are allowed only as **mock data** passed to `mockNext`, simulating the database's own `current_date` / `random()`.

**Structure**
- `symmetry` — **every cell of the WHOLE matrix** (all databases × versions × connectors) must declare the same `.test.ts` files with the same test names in the same order (executed OR commented out). Keep the cells mirror images across dialects: a test that doesn't apply to a dialect is commented out with a `// NOT-APPLICABLE: <reason>` (or `// NOT-SUPPORTED:` / TODO) marker, not dropped. Some files are **excluded** from the comparison (see below). (`error`: the cross-database migration backlog has been worked down and the matrix is mirrored.)
- `sync-pending` — a file of a `-sync` cell that `tests:sync-transform` would still rewrite: an `await` of a promise of the connection (a query, `beginTransaction`, `commit`, `rollback`, `transaction(() => …)`; the checker decides it from where the value comes) or an `await expect(p).rejects.toThrow(e)` copied from an asynchronous cell, or where the tool warns (a `.rejects.<matcher>` with no synchronous form, to rewrite by hand). On a synchronous runner the copied `await` passes without checking that the query runs synchronously. Run `bun run tests:sync-transform <file>` (`bun run tests:sync-transform --check` lists them).

### Files excluded from symmetry

These do **not** have to exist in every cell; everything else must be mirrored across all cells:

| What | Why | Example |
|---|---|---|
| `config.*.test.ts` | connection-configuration tests, specific to a connector / database | `config.uuid-strategy.test.ts` |
| `*.generated.test.ts` | emitted doc-snippet tests, not authored — exempt from **every** audit check | `doc-code.generated.test.ts` |
| a name that embeds a **database name** as a `.`/`-`-delimited token | inherently dialect-specific | `select.postgres-const-force-type-cast.test.ts` (`postgres`) |

The recognised database names are the real database directories under `test/db/` (`mariadb`, `mysql`, `oracle`, `postgres`, `sqlite`, `sqlserver`) — matched as whole `.`/`-` tokens, so `postgresql` or a substring never triggers the exclusion. Beyond files, the `domain/` and `types.negative/` directories, the `documentation` connector, and the synthetic `general` database are also outside the comparison.

## Disabling a test — the four reason markers

A disabled test (commented out, or `.skip` / `.todo`) still counts for symmetry —
it stays in every cell — so it can never be dropped silently. It must carry
**exactly one** of four first-class markers, with a mandatory reason after the
colon. Pick by the test's **future**:

| Marker | Cause | Pending? | Re-enables in THIS cell? | Runs in another cell? | Tracked |
|---|---|---|---|---|---|
| `// TODO[BUG]: <reason>` | a defect in `src/` — the library *should* do this but fails today | yes, fix it | when the bug is fixed | normally no | `BUGS.md` |
| `// TODO[LIMITATION]: <reason>` | the library doesn't cover it *yet* (by choice), or this harness can't drive it | yes, could be covered | if the decision changes | normally no | `LIMITATIONS.md` |
| `// NOT-SUPPORTED: <reason>` | the **engine** / this engine **version** / its **build** / the **driver** can't run it — the call compiles, the runtime refuses (e.g. `json_arrayagg` needs MariaDB 10.5+) | **no — not ours to close** | only if the external system is upgraded | **yes — it runs where the engine supports it** | `ENGINE_SUPPORT.md` |
| `// NOT-APPLICABLE: <reason>` | a deliberate **dialect boundary** — the **type surface** doesn't expose the call here (e.g. `START WITH … CONNECT BY` is Oracle-only) | **no — nothing pending** | **never** | **yes — it runs and validates where the dialect supports it** | symmetry + the dialect's `types.negative/` |

A `TODO[*]` means there is pending work **in this repo** that could re-enable the
test **here**; `NOT-SUPPORTED` and `NOT-APPLICABLE` are permanent and the test only
ever runs **elsewhere**. Use them for by-design / external boundaries — **never**
`TODO[NOT-APPLICABLE]` or `TODO[NOT-SUPPORTED]` ("TODO" wrongly implies pending
work). The markers are uppercase + hyphen, so prose like
`// Not applicable on PostgreSQL: …` does **not** satisfy the rule — write the
canonical `// NOT-APPLICABLE: …`. The reason should name the boundary (which
dialect / engine version / driver, and which feature) and, where useful, where the
test *does* run.

**Where the marker goes.** The line with the marker starts at most 3 lines above
the opening of the commented test (its `/*`, or its `// test(` line). A marker
whose reason runs over several lines pushes that first line out of the window:
keep the marker to the last lines over the opening, with any longer prose above
it. The window is counted for each commented `test(`, so a run of
`//`-commented tests needs a marker over each one, not one over the run.
`tests:audit` fails on it; a mock run ignores comments and doesn't see it.

**Telling `NOT-SUPPORTED` from `TODO[LIMITATION]`** — ask *is there a change in
THIS repo that re-enables the test in THIS cell?* If yes, it is a `TODO`; if only
an engine/driver upgrade would do it, it is `NOT-SUPPORTED`. An in-repo close path
counts only when it covers **every connector of the dialect**. **Telling it from
`NOT-APPLICABLE`** — who draws the boundary: the type surface (`NOT-APPLICABLE`,
usually with a `types.negative/` counterpart) or the runtime (`NOT-SUPPORTED`, the
call compiles fine).

**`NOT-APPLICABLE` and `TODO[BUG]` also license a *live* mock-only test.** When
the feature *can* be exercised through the API (so the SQL/params are worth
asserting via the mock here) but the real engine should not validate it, keep the
test **live** and mark it (in its body or within 3 lines above the `test(...)`).
It then runs mock-only here without tripping `mock-only` / `skip-real-db`. Two
markers grant this: `// NOT-APPLICABLE:` (a permanent dialect boundary — it
validates fully in the dialects that support it) and `// TODO[BUG]:` (a
reproducible bug, mock-only until the fix lands). `// TODO[LIMITATION]:` does
**not** (a pending decision, neither a boundary nor an open bug), and neither does
`// NOT-SUPPORTED:` — there the call compiles but no engine of this cell can run
it, so a mock run would just replay the suite's own seeded values through a query
that cannot execute. Those tests stay commented out.

**`MOCK-ONLY` is a FIFTH marker, and not one of the four.** It licenses one
specific thing: a `ctx.mockOnlyConnection()` call in a LIVE, fully-running test
whose scenario needs the mock as its INPUT DEVICE — a value no real driver of any
connector hands back, or an injected fault. It is not a disabled-test marker (the
test runs everywhere), and it is not a dialect boundary: unlike `NOT-APPLICABLE`,
a `MOCK-ONLY` case validates against no engine in ANY cell, which is exactly why
it must not borrow that category. Reason mandatory, and it should name what the
real engine cannot supply — see [`DESIGN.md` § Mock-only
smell](./DESIGN.md#mock-only-smell).

**`TODO[BUG]` additionally licenses the type-bypass rules.** A reproducible-bug
test often needs `as any` / `as unknown as T` / an `any` annotation just to
*compile* the broken call. Inside a `// TODO[BUG]:`-marked test, `as-any`,
`any-type`, `as-unknown-as`, `meaningless-cast`, `meaningless-type` and
`type-cast` are all exempt — so the repro stays in the suite (and tracked) until the bug is fixed.
`NOT-APPLICABLE` does not grant this.

Every marker is scoped to its own test, so it never exempts a neighbour.

## Suppress a finding — rarely, with a reason

> **Not the same as disabling a test that doesn't apply to a database.** These
> are two different mechanisms — don't confuse them:
> - **The test does not apply to this database / is blocked by a bug** → you
>   **comment the test out** (or `test.skip` it) and mark *why* with one of the
>   four first-class reason markers (below). The test stops running but **stays
>   counted for symmetry** (it must exist, commented, in every cell). This is
>   governed by `commented-test-reason` / `skipped-test-reason`, NOT by
>   `tests-audit-disable`. See [`WRITING_TESTS.md`](./WRITING_TESTS.md).
> - **A live test genuinely cannot satisfy one specific audit rule** (it still
>   runs, the rule's complaint is irreducible) → you **`tests-audit-disable`**
>   that one rule on that line, below. The test keeps running and validating;
>   only the rule's warning is silenced.

If a finding is genuinely irreducible **for a test that still runs** (a
driver-specific error the mock can't model, a value a mode truly can't predict),
suppress that one rule on the line **directly above** the flagged code:

```ts
// tests-audit-disable-next-line one-sided-guard -- engine-autogenerated id; can't be predicted on the real DB
if (!ctx.realDbEnabled) expect(id).toBe(1)
```

`// tests-audit-disable-next-line <rule> -- <reason>` (eslint/oxlint syntax; also `tests-audit-disable-line` as a trailing comment). The **reason is mandatory** (a
suppression with no reason is itself an error). Keep these **rare** — they are a
visible admission in the diff that a test can't fully validate. Most findings
should be *fixed*, not suppressed; a test that doesn't apply to the database is
*commented out with a TODO marker* (above), not `tests-audit-disable`d.

## Severities

**Every rule is now `error`** — the warn→error ramp is complete and the tree is
clean for every rule. That covers `symmetry` (back to `error` now its
whole-matrix cross-database backlog is worked down), every content rule, and the
suppression meta-rules (`disable-without-reason` / `unknown-rule` /
`unused-ignore`). So **any** finding fails the audit (exit 1). A NEW rule may
still land at `warn` (reported, exit 0) and be **promoted to `error`** once the
tree is clean for it, but there is no such rule today. `*.generated.test.ts`
files are exempt from every check.

## Proposing a new valid pattern (or a new rule)

The rule set is **not frozen**. As the suite grows you may hit a finding that is
actually a **legitimate pattern the rule doesn't yet recognise**, or spot a cheat
vector no rule covers. When you do, **propose it** — but under the criteria the
detector is built on. Do not just silence it.

**The criteria (non-negotiable):**

1. **Strict by default.** A test has no reason not to be precise. We *soften* a
   rule (add a carve-out) **only** when there is a genuinely valid case AND we can
   **mechanically detect** it. "It's sometimes legitimate" is not enough — if the
   legitimate case can't be told apart from a cheat by a syntactic signal, it
   stays flagged and the rare real case carries a `tests-audit-disable-next-line`.

2. **A legitimate use means we write the rule to *recognise* it and flag the
   rest** — never "a legitimate use means drop the rule". If `.toContain` is right
   for an error message but wrong for a result value, the carve-out recognises the
   *error-message context* and keeps flagging the result-value use.

3. **Carve-outs must be SEMANTIC anchors, not FORM.** Anchor on something a cheat
   wouldn't fake: a producing call (`returningLastInsertedId`), an error/diagnostic
   context (`.message` / a stack trace), a deliberate `throw` in a try, a real-DB
   branch for floats. A form-based carve-out (a shape any cheat can copy) opens a
   hole — avoid it.

4. **Anchor the proposal on a measured count.** Before proposing, find the real
   occurrences in `test/db/` (`tests:audit --only <related-rule> --all`, or grep)
   and either show the genuine cases or confirm zero. No anchor, no rule.

5. **Intent stays with the human / the quality-gate sub-agent.** "Is this
   assertion *good enough*?" is a judgement call, not a mechanical check. If
   separating valid from cheat needs reading and opining, it is **out of scope**
   for this tool — say so and leave it.

**How to propose:** open an issue / note for the maintainer (or, if you are
extending the tool, follow [`lib/audit/AUDIT.md` § How to add a rule](lib/audit/AUDIT.md#how-to-add-a-rule))
with: the pattern, real file:line examples, why it is genuinely irreducible (for a
carve-out) or genuinely a cheat (for a new rule), and the **detectable signal**
that distinguishes it. A proposal without a detectable signal is a request for a
`tests-audit-disable`, not a rule change.
