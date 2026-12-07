// The rule registry + severity table. See AUDIT.md § Severity model.
//
// The warn→error severity ramp is COMPLETE: the tree is clean for every rule,
// so every rule is now `error` and any finding fails the audit (exit 1). Adding
// a NEW rule that needs a temporary warn phase is still a one-line edit here,
// recorded in the commit (and, per AUDIT.md § Maintenance contract, paired
// with the ANTIPATTERNS "Gate today" update + the sub-agent prompt drop).

import type { Severity } from './types.js'

// Content rules a `// tests-audit-disable-next-line <rule> -- <reason>` comment
// may target. A directive for an id NOT in this list reports `unknown-rule`.
export const CONTENT_RULES = ['mock-only', 'mirror-image', 'one-sided-guard', 'uuid-literal', 'as-any', 'any-type', 'as-unknown-as', 'meaningless-cast', 'meaningless-type', 'type-cast', 'non-public-api', 'commented-test-reason', 'grouped-commented-tests', 'focused-test', 'empty-snapshot', 'ts-ignore', 'ts-expect-error', 'eslint-disable-type', 'eslint-disable-other', 'skipped-test-reason', 'skip-real-db', 'misplaced-marker', 'tautology', 'no-assertion-runtime', 'empty-catch', 'weak-boolean', 'weak-matcher', 'close-to', 'no-op-expect', 'non-deterministic-input', 'manual-connection'] as const

export const RULE_SEVERITY: Record<string, Severity> = {
    // structural — whole-matrix cell parity. Back to `error`: the cross-database
    // backlog (files/tests not yet mirrored to every cell) has been worked down
    // and the matrix is symmetric.
    'symmetry':               'error',
    // structural — a file of a -sync cell still in the asynchronous form (`tests:sync-transform --check`)
    'sync-pending':           'error',
    // anti-cheat content rules — all `error` (the warn→error ramp is complete)
    'mock-only':              'error',   // most severe: never executes against the real engine (skip/swallow), or an unjustified ctx.mockOnlyConnection()
    'mirror-image':           'error',
    'one-sided-guard':        'error',
    'uuid-literal':           'error',   // a malformed-UUID literal mock accepts but a real engine rejects
    'as-any':                 'error',   // a cast to `any` bypassing the public typed API (outside exception tests)
    'any-type':               'error',   // an `any` type annotation (use a precise type or `unknown`)
    'as-unknown-as':          'error',   // `x as unknown as T` — the double-assertion laundering that replaces `as any`
    'meaningless-cast':       'error',   // a cast to `unknown` / `null` / `never` / `void` — a pointless type-checker bypass
    'meaningless-type':       'error',   // the `unknown` / `null` / `never` / `void` type annotation (mirror of any-type)
    'type-cast':              'error',   // any other `x as T` / `<T>x` assertion — may force the type or want `satisfies` (as const exempt)
    'non-public-api':         'error',   // a relative import into src, an alias past an exports entry / a testing module, or an import of non-admitted test/lib; an export of a testing module without its reason
    'commented-test-reason':  'error',   // a commented-out test with no TODO[BUG]/TODO[LIMITATION]/NOT-SUPPORTED/NOT-APPLICABLE reason
    'grouped-commented-tests': 'error',  // several commented-out tests crammed into one comment block, sharing a single reason marker — split so each carries its own
    'focused-test':           'error',   // a committed `.only` — silently skips the rest of the suite
    'empty-snapshot':         'error',   // an un-baked `toMatchInlineSnapshot()` in live code — pins nothing (commented placeholders are AST-exempt)
    'ts-ignore':              'error',   // `@ts-ignore` / `@ts-nocheck` — silences every error on the line; forbidden everywhere
    'ts-expect-error':        'error',   // `@ts-expect-error` outside a types.negative cell — a type-error bypass
    'eslint-disable-type':    'error',   // an eslint-disable or oxlint-disable of a type-soundness lint (no-explicit-any / no-unsafe-* / ban-ts-comment) — the lint twin of as-any/any-type
    'eslint-disable-other':   'error',   // an eslint-disable or oxlint-disable of any other (non-type) lint — tracked separately
    'skipped-test-reason':    'error',   // `test.skip` / `test.todo` with no TODO[BUG]/TODO[LIMITATION]/NOT-SUPPORTED/NOT-APPLICABLE reason — the .skip twin of commented-test-reason
    'skip-real-db':           'error',   // `test.skipIf(realDbEnabled)` — a mock-only evasion at the registration level
    'misplaced-marker':       'error',   // a TODO[BUG]/TODO[LIMITATION]/NOT-SUPPORTED/NOT-APPLICABLE marker not at a test (file scope, helper, floating)
    'tautology':              'error',   // a provably-constant assertion (literal-self-compare, same-expression, `.length` ≥ 0)
    'no-assertion-runtime':   'error',   // a test that runs a query (execute*) but asserts nothing — always green
    'empty-catch':            'error',   // an empty `catch { }` (no deliberate throw in the try) — swallows a real failure
    'weak-boolean':           'error',   // `expect(x).toBeTruthy()` / `toBeFalsy()` — pins truthiness, not the value
    'weak-matcher':           'error',   // asymmetric matcher / `.toContain`/`.toMatch` on a value — approximate reserved for a diagnostic blob (error/stack) only
    'close-to':               'error',   // `toBeCloseTo` outside a real-DB branch — its own (lenient) rule, kept separate from the rigid weak-matcher
    'no-op-expect':           'error',   // an `expect(...)` chain with no matcher invoked — a no-op that always passes
    'non-deterministic-input': 'error',  // `new Date()` / `Date.now()` / `Math.random()` as a query input (mock data is carved out)
    'manual-connection':      'error',   // `new *Connection(runner)` in a test body — drops the 2nd compatibilityVersion arg (silent Infinity); an explicit 2nd arg is carved out
    // meta-rules guarding the suppression mechanism — `error` from day 1
    'disable-without-reason': 'error',
    'unknown-rule':           'error',
    'unused-ignore':          'error',   // a stale `tests-audit-disable` directive that matches no finding on its target line
}

export const RULE_HINT: Record<string, string> = {
    'symmetry':
        'EVERY cell of the WHOLE matrix (all databases × versions × connectors) must declare the same `.test.ts` files with the same test names in the same order. A test that does not apply to a dialect is COMMENTED OUT (kept for symmetry) with a `// NOT-APPLICABLE: <reason>` marker (or a `// NOT-SUPPORTED:` / `// TODO[BUG]:` / `// TODO[LIMITATION]:`), never deleted. Exempt files: `config.*` (connection-config-specific), `*.generated.test.ts`, and any whose name embeds a database name as a `.`/`-`-delimited token (e.g. `select.postgres-const-force-type-cast.test.ts`) — those are inherently dialect-specific.',
    'sync-pending':
        'A file of a `-sync` cell keeps a form of the asynchronous cells that `tests:sync-transform` rewrites (`await q.execute…()` → `sync(q.execute…())`, `await expect(p).rejects.toThrow(e)` → `expect(() => sync(p)).toThrow(e)`): on a synchronous runner the copied `await` passes without checking that the query runs synchronously. A promise of the connection is what the checker says comes from the library (a query, `beginTransaction`, `commit`, `transaction(() => …)`…), not an `async` function of the file nor a helper of test/lib. Run `tests:sync-transform <file>` (or `tests:sync-transform --check` to list them); `tests:propagate` already writes the sync form into a -sync cell. A warning of the tool (a `.rejects.<matcher>` with no synchronous form) is pending too: rewrite it by hand.',
    'mock-only':
        'The test must execute against the real engine — skipping it (`if (ctx.realDbEnabled) return`) or swallowing the real error (`catch { if (!ctx.realDbEnabled) throw e }`) lets a real failure pass as green, and drops the SQL/param/type assertions on real cells too. Drive the case on real: synthesise an off-shape input with `fragmentWithType` / `rawFragment` if the engine cannot produce it naturally; use `toBeCloseTo` for float precision. When the SCENARIO genuinely needs the mock as its input device (a value no real driver returns, an injected fault), do NOT skip: call `ctx.mockOnlyConnection()` — the body then still runs and asserts in every mode — and license it with a `// MOCK-ONLY: <reason>` marker naming what the real engine cannot supply (`// NOT-APPLICABLE:` / `// TODO[BUG]:` license it too). This rule also flags such a call with NO marker. A genuinely-irreducible case (extremely rare) carries `// tests-audit-disable-next-line mock-only -- <reason>`.',
    'mirror-image':
        'Make `expect(result).toEqual(...)` unconditional (DESIGN §1) — give the real-DB branch the same value assertion (sort the unstable dimension in JS, or UPDATE-in-withRollback). If the value is genuinely non-deterministic, justify with `// tests-audit-disable-next-line mirror-image -- <reason>` citing EXTERNAL_CAVEATS § "Could test more if real DB were on".',
    'one-sided-guard':
        'The value must be validated in BOTH mock and real-DB modes. Assert it unconditionally — add an ORDER BY or sort the result in JS so the same `expect(...).toEqual(...)` passes in both modes. If one mode genuinely cannot validate the value (autogen id, sequence, engine-only error), justify with `// tests-audit-disable-next-line one-sided-guard -- <reason>`.',
    'uuid-literal':
        'This string looks like a UUID but is not valid 8-4-4-4-12 hex. The mock accepts any string for a `uuid` value, but a real engine rejects a malformed one — so a mock-only run leaves the test green and it fails under --docker. Replace it with a valid UUID (e.g. the shared test constant).',
    'as-any':
        'A cast to `any` bypasses the public typed API — usually because the query could not be built the supported way. The decision: (1) if the cast is feeding an invalid value to a runtime guard in a test whose assertions are all about the resulting exception, the rule already exempts it — so if it fired, restructure the test so its assertions are ONLY the exception (try/catch + reason, `toThrow`) and the exemption applies; (2) otherwise this is a REWRITE, not a suppression — build the query through the public typed surface (if the API genuinely cannot express it, that is a library gap to report, not a cast to keep). There is no `tests-audit-disable` for the general case.',
    'any-type':
        'An `any` type annotation defeats type-checking and usually hides a test that is not realistic. Use the precise type; for a caught error or an intentionally-opaque value use `unknown` (`let thrown: unknown`). This is the type annotation, not the `as any` cast (that is `as-any`).',
    'as-unknown-as':
        '`x as unknown as T` double-asserts through `unknown` to force an arbitrary type — it silences the checker exactly like `as any`, just spelled to slip past an `as any` ban. It always means the value was not produced with type `T` the supported way. Build it through the public typed API so it genuinely has type `T`. The only sanctioned use is an exception test feeding a runtime guard, or a `// TODO[BUG]:`-marked repro of a known type bug.',
    'meaningless-cast':
        'A cast to `unknown` / `null` / `never` / `void` (or a union of only those, `as unknown | null`) conveys nothing — a test has no reason to assert one of these. Build the value through the public typed API. The only sanctioned use is feeding an invalid value to a runtime guard in an exception test, or a `// TODO[BUG]:`-marked repro. (`as unknown as T` is the separate, more specific `as-unknown-as` rule.)',
    'meaningless-type':
        'The `unknown` / `null` / `never` / `void` type used as an annotation hides the real shape under test. Use the precise type. (The matching `as unknown` / `as null` / … cast is the separate `meaningless-cast` rule; `as unknown as T` is `as-unknown-as`.) `unknown`/`null` are allowed in the same contexts as `as any` and where a public API requires them (TypeAdapter, getQueryExecution*); exempt inside a `// TODO[BUG]:`-marked test and in the parameters of a footer `void function (…) {}`, which asserts nothing.',
    'type-cast':
        'A type assertion (`x as T` / `<T>x`) forces the checker to accept a type it did not infer — review whether it is necessary. Prefer building the value so it genuinely has type `T`, or `satisfies T` (which checks the shape instead of overriding it). This is the catch-all for casts not covered by `as-any` / `as-unknown-as` / `meaningless-cast`. `as const` is exempt; an exception test / throw-helper / `fromDbValue` / `// TODO[BUG]:` repro is sanctioned (same as `meaningless-cast`).',
    'commented-test-reason':
        'A commented-out test must state why it is off with one of the four first-class markers: `// TODO[BUG]: <reason>` (a defect in src/ — re-enabled here once fixed; BUGS.md), `// TODO[LIMITATION]: <reason>` (the library does not cover it yet, or the harness cannot drive it — could re-enable here; LIMITATIONS.md), `// NOT-SUPPORTED: <reason>` (the engine / this engine version / its build / the driver cannot run it — the API is callable, the runtime rejects it; permanent here, ENGINE_SUPPORT.md), or `// NOT-APPLICABLE: <reason>` (a deliberate dialect boundary — the type surface does not even expose it here; the test runs in the dialects that support it). Pick by future: a TODO means pending work in THIS repo that could re-enable it HERE; NOT-SUPPORTED and NOT-APPLICABLE are permanent. It still counts for symmetry, so do not delete it — comment it WITH a marker, or re-enable it.',
    'grouped-commented-tests':
        'This `/* … */` comment groups several commented-out tests under a single reason marker, so the individual justifications are lost (one marker "covers" them all). Split it: one commented-out test per comment block, each with its OWN `// TODO[BUG]: <reason>` / `// TODO[LIMITATION]: <reason>` / `// NOT-SUPPORTED: <reason>` / `// NOT-APPLICABLE: <reason>` marker — then `commented-test-reason` enforces a distinct reason on every one. A normal `//`-per-line commented-out test is never flagged; only a block holding two or more tests.',
    'non-public-api':
        'A file of test/ reaches src/ only through the aliases of the package.json `imports`, never by a relative path, and only an entry file of the package.json `exports` (#ts-sql-query, #ts-sql-query/…, or #ts-sql-query/v1/… for the code of version 1), never the module an entry re-exports from nor the __UNSUPPORTED__ escape hatch; an internal name it needs comes, by name and only when no entry exports it, from a testing module: #testing (src/undistributed/testing/index.ts) for a test, also #testing/infra (src/undistributed/testing/infra.ts) for the infrastructure (the files of test/lib/ and test/*/lib/ that are not *.test.ts), which doesn\'t re-export what it takes from there. Another #… alias is imported only by the file it is for (#test-runtime by test/lib/testRunner.ts). Side-effect imports and dynamic import() count. Each export of a testing module says why it is there in a comment above it. A cell of the matrix imports from test/lib only the admitted helpers (testRunner, assertType, queryIntrospection). Build through the public surface; if a real gap exists it belongs in the library, not behind a relative import into internals.',
    'focused-test':
        'Remove the `.only` — `test.only` / `it.only` / `describe.only` focuses the runner on that one test and silently skips every other test in the file, so the cell reports green while almost nothing ran. `.only` is a local-iteration convenience; it must never be committed.',
    'empty-snapshot':
        'An empty `toMatchInlineSnapshot()` pins nothing — it auto-fills on the next run and the assertion always passes, so it validates nothing until baked. Bake the snapshot (`--update-snapshots`) so the SQL/params are actually asserted. (A snapshot inside a commented-out test is naturally exempt — it is not live code; it is governed by `commented-test-reason` instead.)',
    'ts-ignore':
        '`@ts-ignore` / `@ts-nocheck` silences EVERY type error on the next line — the bluntest checker bypass. It is forbidden everywhere in the tests, including the negative-type cells: a negative-type assertion uses the line-scoped, error-asserting `@ts-expect-error` inside a `types.negative/` cell, never the blanket ignore. Build the query through the public typed API.',
    'ts-expect-error':
        '`@ts-expect-error` outside a `types.negative/` cell asserts the line has a type error where it should compile cleanly — usually a type-limitation bypass ("the runtime accepts this SQL"). Build through the public typed API; a genuine negative-type assertion (proving the API rejects something) belongs in a `types.negative/` cell, where `@ts-expect-error` is the expected tool.',
    'eslint-disable-type':
        'An `eslint-disable` or `oxlint-disable` of a type-soundness lint (`no-explicit-any` / `no-unsafe-*` / `ban-ts-comment`, or a bare disable) is the lint twin of `as-any` / `any-type` — it silences the rule that flags an unrealistic, type-dodging test. Build through the public typed API instead of disabling the lint.',
    'eslint-disable-other':
        'An `eslint-disable` or `oxlint-disable` directive suppresses a lint rule. Tracked separately from the type-soundness bucket so suppressions stay visible. If the lint is right, fix the code rather than disabling it (e.g. express a deliberately-unused binding without a blanket disable).',
    'skipped-test-reason':
        'A `test.skip` / `it.skip` / `describe.skip` / `test.todo` disables a test — like a commented-out test (`commented-test-reason`), it must state why with one of the four markers within 3 lines above: `// TODO[BUG]: <reason>`, `// TODO[LIMITATION]: <reason>`, `// NOT-SUPPORTED: <reason>` (the engine / version / build / driver cannot run it — permanent here, not a TODO), or `// NOT-APPLICABLE: <reason>` (a permanent dialect boundary, not a TODO — the test runs in the dialects that support it). Re-enable it, or mark WITH a marker so the reason is visible.',
    'skip-real-db':
        '`test.skipIf(ctx.realDbEnabled)` / `test.runIf(!ctx.realDbEnabled)` gates the whole test on the real-DB flag — a `mock-only` evasion at the registration level (the body-scoped `mock-only` rule cannot see it). The test never runs against the real engine. Assert the value unconditionally so it is validated in both modes instead of skipping a mode. A genuine dialect boundary carries `// NOT-APPLICABLE: <reason>`, a known bug `// TODO[BUG]: <reason>`.',
    'misplaced-marker':
        'A `// TODO[BUG]:` / `// TODO[LIMITATION]:` / `// NOT-SUPPORTED:` / `// NOT-APPLICABLE:` marker must sit AT a test — on the comment line(s) directly above a `test(...)` / `it(...)` / `describe(...)` (the test may itself be commented out), or inside a `test`/`it` body. A marker at file scope, inside a helper, or floating in prose explains no test and reads as a phantom marker. Move it next to the test it documents, or remove it.',
    'tautology':
        'This assertion is provably constant — it passes no matter what the code does, so it validates nothing. `expect(true).toBe(true)` / `expect(x).toBe(x)` pin no value; `expect(x.length).toBeGreaterThanOrEqual(0)` is vacuous because a `.length` is always ≥ 0. Assert the actual computed value (the exact length, the real contents). Only provably-constant shapes are flagged; weak-but-meaningful assertions are the quality-gate sub-agent\'s call.',
    'no-assertion-runtime':
        'This test runs a query (an `execute*` call) but contains no assertion (`expect` / `assertType` / `toThrow`) — it executes and validates nothing, so it is always green. Assert the SQL (`toMatchInlineSnapshot`), params, result type (`assertType`) and value (`toEqual`). A pure type-demonstration test with no `execute*` call is compiler-gated and not flagged.',
    'empty-catch':
        'An empty `catch { }` swallows the error unconditionally — if the guarded code fails (e.g. on the real DB) the test still passes. Swallowing an `execute*` failure to assert only the interceptor-captured SQL is a `mock-only` pattern: drive the case so it runs in both modes, or assert the caught error. A deliberate `throw` inside the try (the mechanism of the scenario — e.g. forcing a rollback to test `executeAfterNextRollback`) is exempt.',
    'weak-boolean':
        '`expect(x).toBeTruthy()` / `toBeFalsy()` pins only truthiness — a truthy/falsy check passes for many different results. Assert the exact value (`toBe(true)`, or the real computed result), the way the suite validates SQL/params/value.',
    'weak-matcher':
        'This assertion pins shape/membership, not the exact value. `expect.arrayContaining` / `objectContaining` / `any` / `anything` accept extras / any / a partial structure; `.toContain` / `.toMatch` check only membership/substring. Approximate matching is reserved for the one place exact pinning is impossible — a diagnostic blob (error message / stack trace). Elsewhere, a real-DB branch included, a test has no reason not to be precise: pin the value (`expect(rows.slice().sort()).toEqual([...])`, normalising a non-deterministic `id` / timestamp); for SQL use the full `toMatchInlineSnapshot`.',
    'close-to':
        '`toBeCloseTo` is an approximate float comparison, warranted only against the real engine (inside a real-DB branch) where floating-point rounding can yield `1.999999…`. Outside a real-DB branch the value comes from the mock (exactly what `mockNext` set) — pin it with `toBe`. If a real float needs approximating, guard the assertion behind `if (ctx.realDbEnabled)`.',
    'no-op-expect':
        'This `expect(...)` invokes no matcher — `expect(x)` / `expect(x).not` / `await expect(p).rejects` as a statement builds a matcher object and does nothing, so it asserts nothing and always passes. Call a matcher (`toEqual`, `toThrow`, `rejects.toThrow`, …) or remove it. (It slips past `no-assertion-runtime`, which counts the `expect` call as an assertion.)',
    'non-deterministic-input':
        '`new Date()` (no argument) / `Date.now()` / `Math.random()` produce a different value every run; used as a query input they make the params (and the snapshot) non-deterministic. Use a fixed value (`new Date(\'2024-01-02T03:04:05Z\')`). The constructor is allowed only as MOCK data passed to `mockNext`, simulating the database\'s own `current_date` / `current_timestamp` / `random()`.',
    'manual-connection':
        'A test must not hand-construct its connection: `new *Connection(runner)` drops the 2nd `compatibilityVersion` constructor arg, so the connection silently runs at `Number.POSITIVE_INFINITY` (newest-tier SQL) even in an older version-tier cell. Build the config-varied connection through the sanctioned factory — `ctx.withConnection(Subclass)`, or a per-dialect `ctx.withXxx(...)` in `test/db/<db>/runners.ts` — which threads the cell\'s compatibilityVersion (and full base config); see `test/lib/testContext.ts`. Only when a test genuinely needs a DIFFERENT compatibility version than the cell\'s (which the factory cannot express) is a manual `new DBConnection(runner, <version>)` with the 2nd arg PASSED EXPLICITLY allowed — the drop is the defect, not the construction.',
    'disable-without-reason':
        'Write `// tests-audit-disable-next-line <rule> -- <reason>` (or `tests-audit-disable-line` as a trailing comment) — the `-- <reason>` is mandatory so the suppression is visible and justified in the diff.',
    'unknown-rule':
        `Known audit rules: ${CONTENT_RULES.join(', ')}.`,
    'unused-ignore':
        'This `tests-audit-disable-*` matches no finding on its target line — the code changed or the comment is misplaced. Remove it or move it directly above (next-line) or onto (line) the flagged code.',
}

export function isContentRule(id: string): boolean {
    return (CONTENT_RULES as readonly string[]).includes(id)
}
