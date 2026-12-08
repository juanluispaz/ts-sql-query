// The single object a test file imports as `ctx`. After `up()`, every test
// reaches the same database via `ctx.conn`; the underlying runner is either
// the real driver-backed one (when the backend is enabled) or the mock one
// (otherwise). Test bodies read both ways out of `ctx`:
//
//   ctx.mockNext(value)   – queues a value the mock will hand back to the
//                           next `executeXxx`. Ignored when the real DB is
//                           active.
//   ctx.lastSql / ctx.lastParams – the most recent SQL + params the builder
//                                  emitted, captured by CaptureInterceptor.
//   ctx.conn              – the ts-sql-query connection to query through.
//
// Because the test always seeds the mock with the same data the real seed
// contains, a single `expect(result).toEqual(expected)` line covers both
// modes; SQL + params + exact type assertions need no branching.
//
//   ctx.mockOnlyConnection() – the escape hatch for the extreme cases where
//                              the SCENARIO itself needs the mock as its
//                              input device (a value no real driver returns,
//                              an injected fault). It points `ctx.conn` at
//                              the mock for the current test instead of
//                              skipping the test on a real cell, so the body
//                              still runs — and still asserts — in every mode.

import {
    type BeginTransactionOpts,
    type DatabaseType,
    type PromiseProvider,
    type QueryContext,
    type QueryRunner,
    MockQueryRunner,
    type QueryRunnerName,
} from '#ts-sql-query'

/** The context the accessors of a test context give before its first query */
const emptyContext: QueryContext = queryContextWithoutConnection()
import { CaptureInterceptor } from './captureInterceptor.js'
import { closestVersionEnabled } from './dockerImages.js'
import { FaultInjectingQueryRunner, type FaultInjectingQueryRunnerOptions } from './FaultInjectingQueryRunner.js'
import { SwitchableQueryRunner } from './switchableRunner.js'
import { queryContextWithoutConnection } from './queryContextWithoutConnection.js'

export interface TestContext<CONN> {
    readonly label: string
    readonly canonicalForDocs: boolean
    readonly compatibilityVersion: number | undefined
    readonly realDbEnabled: boolean
    /**
     * The cell runs against a real database on the newest image of its engine, not on the image of its version
     * folder: a real run without `--docker-version closest`. False with the mock.
     */
    readonly realDbOnTheNewestImage: boolean
    readonly timeoutMs: number

    /** Available after `up()` resolves; throws if read earlier. */
    readonly conn: CONN

    readonly lastSql: string
    readonly lastParams: readonly unknown[]
    /** The context of the query of lastSql, as the query runner receives it */
    readonly lastContext: QueryContext
    readonly lastType: string
    /**
     * Last SQL ignoring transaction-control ops (begin / commit /
     * rollback). Use it when the interceptor would otherwise surface a
     * synthetic `"commit"` / `"rollback"` entry — typically right
     * after a `connection.transaction(...)` block — and the test wants
     * to assert the real query that ran inside.
     */
    readonly lastNoTransactionSql: string
    readonly lastNoTransactionParams: readonly unknown[]
    readonly lastNoTransactionContext: QueryContext
    readonly lastNoTransactionType: string
    readonly history: ReadonlyArray<{ type: string; sql: string; params: readonly unknown[] }>
    /** The context of each query of history, at the same index */
    readonly contextHistory: readonly QueryContext[]
    /**
     * Most recent `BeginTransactionOpts` array passed through
     * `connection.transaction(fn, opts)` or `connection.beginTransaction(opts)`.
     * Captured at the interceptor layer before any per-runner handling,
     * so the assertion works in BOTH mock and real-DB mode for every
     * connector — including those whose real runner manages the
     * transaction internally and therefore never fires the
     * `beginTransaction` query type the `history` entry depends on
     * (Porsager's `postgres`, Bun's `sql`, `oracledb`'s autocommit
     * flip). `undefined` when no transaction has been started yet.
     */
    readonly lastTransactionOpts: BeginTransactionOpts | undefined
    /** The context of the begin of the last transaction, captured with lastTransactionOpts */
    readonly lastTransactionContext: QueryContext | undefined

    /** Queue a value the mock will return for the NEXT data query. */
    mockNext(value: unknown): void

    /**
     * Build a config-varied connection from a caller-supplied `CONN`
     * subclass, threading BOTH the runner `ctx.conn` uses (the shared
     * `CaptureInterceptor`) AND the cell's `compatibilityVersion` — the same
     * two inputs `ctx.conn` itself was built from. This is the sanctioned
     * way for a test to obtain a connection with a config override:
     *
     *     class IgnoreNull extends DBConnection {
     *         protected override ignoreNullInMinAndMaxValue = true
     *     }
     *     const conn = ctx.withConnection(IgnoreNull)
     *
     * The subclass inherits every base config field (it `extends
     * DBConnection`) AND — crucially — the cell's `compatibilityVersion`,
     * resolved dynamically from the same place `ctx.conn` gets it, so the
     * identical test file works in every version-tier cell. Hand-constructing
     * `new IgnoreNull(ctx.conn.queryRunner)` instead drops the 2nd
     * constructor arg, silently running the connection at the class-default
     * `Number.POSITIVE_INFINITY` and emitting newest-tier SQL in an older
     * compatibility-version cell. Must be called after `up()`.
     */
    withConnection<T extends CONN>(subclass: new (queryRunner: QueryRunner, compatibilityVersion?: number) => T): T

    /**
     * Request a MOCK-ONLY connection: route `ctx.conn` — and every connection
     * derived from it for the rest of THIS test — to the `MockQueryRunner`,
     * even on a cell whose real backend is enabled. Returns that connection,
     * so a test reads either way:
     *
     *     const conn = ctx.mockOnlyConnection()   // explicit receiver
     *     ctx.mockOnlyConnection()                // ctx.conn is now mock-backed
     *
     * This is the sanctioned form for the genuine extreme cases DESIGN.md
     * §"Mock-only smell" describes: a test that drives a code path only
     * reachable from a value NO real driver of this connector ever hands back
     * (a numeric string for an int column, a null generated id, an
     * `undefined` function result), or from an INJECTED fault
     * (`withFaultInjection`). Those need the mock as their INPUT device — the
     * scenario, not the assertions, is what the real engine cannot supply.
     *
     * It REPLACES the older `if (ctx.realDbEnabled) return` guard, which
     * silently skipped the whole test under `--docker` / `--wasm` / `--native`:
     * the SQL snapshot, the param snapshot and the type assertion were then
     * validated in the mocked run only, and a real-DB run proved nothing. With
     * a mock-only connection the body executes in EVERY mode and asserts the
     * same things, so the test can never go quietly dark on a real cell.
     *
     * It does NOT excuse a test from real-DB validation when the engine CAN
     * produce the case — reach for it only with a `// MOCK-ONLY: <reason>`
     * marker naming what the real engine cannot supply (`// NOT-APPLICABLE:` /
     * `// TODO[BUG]:` license it too); `tests:audit` gates that.
     *
     * Scope is the current test: the switch is undone by `ctx.reset()` (the
     * `beforeEach` every cell registers), so the next test gets the cell's
     * normal runner back. Everything else keeps working across the switch —
     * `ctx.mockNext`, `ctx.lastSql` / `ctx.history`, `ctx.withConnection`,
     * `ctx.withFaultInjection` and the per-database `withXxx` factories all
     * observe the mock-backed queries. A no-op on a cell already running the
     * mock. Must be called after `up()`.
     */
    mockOnlyConnection(): CONN

    /**
     * A connection whose transaction-lifecycle calls (`beginTransaction` /
     * `commit` / `rollback`, including the ones `transaction(...)` runs
     * internally) can be made to FAIL on demand — the sanctioned way to drive
     * `AbstractConnection`'s driver-rejection error-classification ladders,
     * and, via `{ nestedTransactionsSupported: false }`, its
     * `NESTED_TRANSACTION_NOT_SUPPORTED` guards. Available on every cell.
     *
     * Returns the connection AND the `FaultInjectingQueryRunner` handle to arm
     * faults on. The injector wraps the SAME `CaptureInterceptor` `ctx.conn`
     * uses, so `ctx.lastSql` / `ctx.history` still observe this connection's
     * non-faulted queries, and it threads the cell's `compatibilityVersion`
     * exactly like `withConnection`. Must be called after `up()`.
     *
     *     const { conn, faults } = ctx.withFaultInjection()
     *     await conn.beginTransaction()
     *     faults.failCommit({ error: new Error('driver lost') })
     *     await expect(conn.commit()).rejects.toThrow('driver lost')
     *
     * Honest in both modes (it wraps mock OR real). NOTE: a faulted
     * `commit` / `rollback` in real-DB mode leaves the real transaction open —
     * run such a test through `ctx.withReseed(...)` so the harness's
     * poisoned-connection recovery discards it. In mock mode `ctx.reset()`
     * (from `beforeEach`) clears the mock's transaction-depth counter.
     */
    withFaultInjection(options?: FaultInjectingQueryRunnerOptions): { conn: CONN; faults: FaultInjectingQueryRunner }

    up(): Promise<void>
    down(): Promise<void>
    /** Forget captured state and mock queue. Call from `beforeEach`. */
    reset(): void
    /**
     * Restore the seeded data baseline. Runs the per-engine DATA-ONLY reset
     * (`test/db/<db>/domain/reset.sql` — TRUNCATE/DELETE + identity/sequence
     * rewind, no DROP/CREATE) followed by the seed, so it leaves the exact same
     * state a fresh schema rebuild would but without the catalog churn (the
     * heavy DROP+CREATE lives only in the once-per-worker bootstrap). No-op when
     * the real DB is off.
     */
    reseed(): Promise<void>
    /**
     * Run a mutating test body so any data it writes never reaches the
     * next test. Opens a transaction inside `ctx.conn`, runs `fn`, then
     * throws an internal rollback signal that the connection treats as a
     * normal exception and rolls back on. Because the MockQueryRunner is
     * configured to NOT classify our signal as a SQL error, the same code
     * path works in mock mode without wrapping the signal in a
     * `TsSqlQueryExecutionError`.
     *
     * Default cooperation primitive for any test that mutates state: it
     * leaves zero trace on the next test (or the next process, with
     * container reuse).
     */
    withRollback(fn: () => Promise<void>): Promise<void>

    /**
     * Escape hatch for tests that genuinely need their mutations to
     * commit — DDL on engines without transactional DDL
     * (MySQL/MariaDB/Oracle/SQL Server), assertions that read committed
     * state from a second connection, sequence-counter behaviour that
     * survives rollback, etc.
     *
     * Runs `fn` inside an `ctx.conn.transaction(...)` that commits
     * normally (no rollback signal). On exit — success OR failure —
     * `ctx.reseed()` runs to restore the baseline schema + seed, so the
     * next test starts from the same shape as if `withRollback` had
     * been used. Any schema objects the test created outside the
     * declared seed remain (the reseed only resets what the seed
     * declares); the test should drop those itself before the
     * `withCommit` body returns so the cleanup is self-contained.
     *
     * Prefer `withRollback` for plain DML. Reach for `withCommit` only
     * when the mutation genuinely cannot be rolled back, or when the
     * test must observe post-commit visibility semantics.
     */
    withCommit(fn: () => Promise<void>): Promise<void>

    /**
     * Like `withCommit` but does NOT open an outer transaction. Use
     * when the test body itself manages a transaction
     * (`connection.transaction(...)`) — wrapping that body in another
     * tx would nest, and most engines reject nested transactions.
     *
     * The body runs as-is; on exit — success OR failure — `ctx.reseed()`
     * runs in real-DB mode to restore the baseline so the next test
     * starts clean.
     *
     * This is the primitive to use for tests that document
     * `connection.transaction(...)` behaviour: the body opens its own
     * tx and commits or rolls back, `withReseed` does the cleanup.
     */
    withReseed(fn: () => Promise<void>): Promise<void>
}

export interface TestContextOptions<CONN> {
    label: string
    canonicalForDocs?: boolean | undefined
    compatibilityVersion?: number | undefined
    database: DatabaseType
    timeoutMs?: number | undefined
    /** True if this cell's real DB backend is enabled (`isRealDbEnabled(db, kind, version, connector)`). */
    realDbEnabled: boolean
    /**
     * Build a real (driver-backed) runner. Called from `up()` when
     * `realDbEnabled` is true. Returns the runner plus a shutdown hook.
     *
     * `forceNew` (passed by the harness's poisoned-connection recovery)
     * rebuilds a FRESH runner — clean transaction state — over the shared
     * pool/connection, replacing the memoised one so later cells get it too.
     * Engines wire it straight through to `memoizeSharedRunner(..., forceNew)`.
     */
    createRealRunner?: ((forceNew?: boolean) => Promise<{ runner: QueryRunner; shutdown: () => Promise<void> }>) | undefined
    /**
     * The query runner of the cell, which the mock imitates (`MockQueryRunnerConfig.queryRunner`): its parameters get
     * the placeholder, the cast and the value the real one gives them, so the mock pass captures the same SQL and
     * params as the real pass, and tests assert one snapshot for both modes. The database's placeholders without it.
     */
    mockQueryRunner?: QueryRunnerName | undefined
    /** Optional one-shot seed step run during `up()` after the real runner is created. */
    onUp?: ((realInterceptor: CaptureInterceptor) => Promise<void>) | undefined
    /**
     * Restore the seeded data baseline (per-engine DATA-ONLY reset.sql +
     * seed — TRUNCATE/DELETE + identity/sequence rewind, NOT a DROP+CREATE
     * schema rebuild). Called by `reseed()` between tests when the real backend
     * is enabled. Receives the **underlying** `QueryRunner` (the one returned by
     * `createRealRunner` — already unwrapped of the test-side
     * `CaptureInterceptor`) so the implementation can reuse the runner's
     * existing connection pool via `runner.getNativeRunner()`. Borrowing from
     * the pool instead of opening a fresh driver-level connection per reseed
     * avoids the auth handshake on every test that exercises a commit path — a
     * real cost on Oracle / SQL Server under the parallel matrix. The data-only
     * reset further cuts the per-reseed cost and (Oracle especially) the
     * shared-data-dictionary DDL contention the old schema rebuild caused.
     */
    onReseed?: ((runner: QueryRunner) => Promise<void>) | undefined
    /** Tear down anything `onUp` or `createRealRunner` allocated. */
    onDown?: (() => Promise<void>) | undefined
    /**
     * Build the user-facing connection from the runner it should talk to plus
     * the compat version. Normally the shared `CaptureInterceptor` (for
     * `ctx.conn`); a `FaultInjectingQueryRunner` wrapping it for
     * `withFaultInjection`. Every impl just does `new DBConnection(runner,
     * compatibilityVersion)`, so the param is any `QueryRunner`.
     */
    buildConnection(interceptor: QueryRunner, compatibilityVersion: number | undefined): CONN
    /**
     * Promise implementation the MOCK runner hands back results through. Sync
     * cells (`<connector>-sync`) pass `SynchronousPromise` so `ctx.conn`'s
     * `execute*()` return synchronously-resolved promises the `sync()` helper
     * can unwrap in the mock loop — mirroring what the sync real runner does
     * (built with the same `{ promise }` in `createRealRunner`). Absent ⇒ the
     * native `Promise` (the async default every other cell uses).
     */
    promiseProvider?: PromiseProvider | undefined
}

// Sentinel thrown by `withRollback` to roll a transaction back without
// surfacing the error to the test. The MockQueryRunner is told via its
// `isSqlError` that this is not a SQL error, so the connection
// re-throws it instead of wrapping it in a TsSqlQueryExecutionError.
class RollbackSignal extends Error {
    override readonly name = 'RollbackSignal'
    constructor() {
        super('rollback')
    }
}

// A user/application error thrown from a transaction body — NOT a SQL/driver
// error. A real driver's `isSqlError` returns false for it (it only recognises
// its own error type), so `connection.transaction(...)` propagates the SAME
// instance raw, unwrapped. The mock is told the same in `isSqlError` below, so
// the raw-propagation tests validate this contract in BOTH mock and real modes
// instead of being skipped under the mock. Re-exported from `testRunner.ts` so
// `*.test.ts` files (which may only import the admitted helpers) can throw it.
export class ApplicationError extends Error {
    override readonly name = 'ApplicationError'
}

// The mock of the cells. RollbackSignal (test-side rollback sentinel) and ApplicationError (a user error thrown from a
// transaction body) are deliberately NOT SQL errors: returning false here makes the connection propagate them raw —
// the same instance a real driver's `isSqlError` would let through. Everything else is treated as a SQL error so the
// wrapping tests (which throw `TsSqlQueryExecutionError`) still wrap under the mock. This mirrors a real driver, where
// only its own error type is a SQL error, closely enough that both the rollback path and the raw-propagation path
// behave identically in mock and real modes.
class TestMockQueryRunner extends MockQueryRunner {
    override isSqlError(error: unknown): boolean {
        return !(error instanceof RollbackSignal || error instanceof ApplicationError)
    }
}

const NON_CONSUMING_TYPES = new Set<string>([
    'beginTransaction',
    'commit',
    'rollback',
    'executeProcedure',
    'executeDatabaseSchemaModification',
    'executeConnectionConfiguration',
])

/** What the context calls on its connection itself; every connection of the library has both */
interface TestConnection {
    transaction<T>(fn: () => T | Promise<T>): Promise<T>
    isTransactionActive(): boolean
}

export function createTestContext<CONN extends TestConnection>(opts: TestContextOptions<CONN>): TestContext<CONN> {
    let conn: CONN | null = null
    let capture: CaptureInterceptor | null = null
    const mockQueue: unknown[] = []

    // The MockQueryRunner's internal `index` increments on every executor
    // call, including transaction control (begin/commit/rollback) and
    // procedures, which the test never primes for. We filter those out so
    // only "data query" calls (selects/inserts/updates/deletes/function)
    // consume from `mockQueue`, and use FIFO `shift()` so the queue index
    // stays decoupled from the runner's index.
    const mockRunner = new TestMockQueryRunner(
        (type, _query, _params) => {
            if (NON_CONSUMING_TYPES.has(type)) return undefined
            return mockQueue.shift()
        },
        {
            ...(opts.mockQueryRunner ? { queryRunner: opts.mockQueryRunner } : {}),
            // Sync cells hand results back through SynchronousPromise so `sync()`
            // can unwrap them in the mock loop; every other cell omits it (native
            // Promise). Conditional spread because `exactOptionalPropertyTypes`
            // forbids assigning `undefined` to the optional `promise` field.
            ...(opts.promiseProvider ? { promise: opts.promiseProvider } : {}),
        },
    )
    mockRunner.useDatabase(opts.database)

    let shutdownReal: (() => Promise<void>) | null = null
    // Sits between the capture interceptor and the runner it wraps, so a
    // single test can flip `ctx.conn` onto the mock (`mockOnlyConnection()`)
    // without disturbing anything the test reads out of `ctx`.
    let switchable: SwitchableQueryRunner | null = null
    // Hold the unwrapped runner so `onReseed` can borrow from its pool
    // instead of opening a fresh driver-level connection per reseed.
    let realRunner: QueryRunner | null = null

    // Recover from a poisoned connection. When a transaction's COMMIT fails
    // mid-flight — e.g. the connection drops under load — the pool runner
    // deliberately leaves its transaction counter > 0 ("commit failed → the
    // transaction may still be open"; see AbstractPoolQueryRunner.executeCommit).
    // Because the runner is shared per worker, that lingering state would make
    // the NEXT test that opens a transaction trip the nested-transaction guard
    // (NESTED_TRANSACTION_NOT_SUPPORTED) even though it did nothing wrong.
    // Detect the lingering state and DISCARD the connection: rebuild a fresh
    // runner (clean counter) over the shared pool via createRealRunner(forceNew),
    // then rewire the capture interceptor + user-facing connection — so the
    // contamination can't cascade. A no-op when the connection is clean (the
    // common case) or the backend is the mock.
    function connectionAfterUp(caller: string): CONN {
        if (conn === null) throw new Error(`TestContext "${opts.label}": ${caller} called before up()`)
        return conn
    }

    async function recreateRealRunnerIfPoisoned(): Promise<void> {
        if (!opts.realDbEnabled || !opts.createRealRunner || conn === null) return
        if (!conn.isTransactionActive()) return
        const created = await opts.createRealRunner(true)
        shutdownReal = created.shutdown
        realRunner = created.runner
        switchable = new SwitchableQueryRunner(created.runner, mockRunner)
        capture = new CaptureInterceptor(switchable)
        conn = opts.buildConnection(capture, opts.compatibilityVersion)
    }

    const ctx: TestContext<CONN> = {
        label: opts.label,
        canonicalForDocs: opts.canonicalForDocs === true,
        compatibilityVersion: opts.compatibilityVersion,
        realDbEnabled: opts.realDbEnabled,
        realDbOnTheNewestImage: opts.realDbEnabled && !closestVersionEnabled(),
        // Default timeout for `beforeAll(() => ctx.up(), ctx.timeoutMs)` /
        // `afterAll(() => ctx.down(), ctx.timeoutMs)` hooks. Covers the
        // worst-case container cold start (Oracle ~30–60s legit) under
        // heavy parallel contention (12 workers competing for the same
        // container can inflate that 2–3×). 6 minutes gives comfortable
        // headroom over the worst observed legitimate case without
        // waiting eternities for a truly hung hook.
        timeoutMs: opts.timeoutMs ?? 360_000,

        get conn(): CONN {
            if (conn === null) throw new Error(`TestContext "${opts.label}": conn read before up()`)
            return conn
        },
        get lastSql(): string {
            return capture?.lastSql ?? ''
        },
        get lastParams(): readonly unknown[] {
            return capture?.lastParams ?? []
        },
        get lastContext(): QueryContext {
            return capture?.lastContext ?? emptyContext
        },
        get lastType(): string {
            return capture?.lastType ?? ''
        },
        get lastNoTransactionSql(): string {
            return capture?.lastNoTransactionSql ?? ''
        },
        get lastNoTransactionParams(): readonly unknown[] {
            return capture?.lastNoTransactionParams ?? []
        },
        get lastNoTransactionContext(): QueryContext {
            return capture?.lastNoTransactionContext ?? emptyContext
        },
        get lastNoTransactionType(): string {
            return capture?.lastNoTransactionType ?? ''
        },
        get history() {
            return capture?.history ?? []
        },
        get contextHistory(): readonly QueryContext[] {
            return capture?.contextHistory ?? []
        },
        get lastTransactionOpts(): BeginTransactionOpts | undefined {
            return capture?.lastTransactionOpts
        },
        get lastTransactionContext(): QueryContext | undefined {
            return capture?.lastTransactionContext
        },

        mockNext(value) {
            mockQueue.push(value)
        },

        withConnection(subclass) {
            // Reach for the live CaptureInterceptor (`ctx.conn.queryRunner`)
            // and the cell's compatibilityVersion — the exact pair
            // `buildConnection` used to build `ctx.conn` in `up()`. Reading
            // `capture` at call time (not a captured snapshot) keeps this
            // correct after a poisoned-connection rebuild swaps the runner.
            if (capture === null) throw new Error(`TestContext "${opts.label}": withConnection called before up()`)
            return new subclass(capture, opts.compatibilityVersion)
        },

        mockOnlyConnection() {
            // Flip the switch UNDER the live capture interceptor, so `ctx.conn`
            // (and anything already built on that interceptor) is redirected in
            // place — no second connection, no second capture, nothing for the
            // test to re-wire.
            if (switchable === null || conn === null) throw new Error(`TestContext "${opts.label}": mockOnlyConnection called before up()`)
            switchable.useMock()
            return conn
        },

        withFaultInjection(options = {}) {
            // Wrap the live shared CaptureInterceptor with the injector and build
            // a CONN on top of it: conn → injector → capture → inner(mock|real).
            // The injector only overrides begin/commit/rollback (+
            // nestedTransactionsSupported), so data queries still flow through
            // `capture` and land in `ctx.lastSql`. Reading `capture` at call time
            // keeps this correct after a poisoned-connection rebuild.
            if (capture === null) throw new Error(`TestContext "${opts.label}": withFaultInjection called before up()`)
            const faults = new FaultInjectingQueryRunner(capture, options)
            const conn = opts.buildConnection(faults, opts.compatibilityVersion)
            return { conn, faults }
        },

        async up() {
            let inner: QueryRunner
            if (opts.realDbEnabled && opts.createRealRunner) {
                const created = await opts.createRealRunner()
                inner = created.runner
                shutdownReal = created.shutdown
                realRunner = inner
            } else {
                inner = mockRunner
                realRunner = null
            }
            switchable = new SwitchableQueryRunner(inner, mockRunner)
            capture = new CaptureInterceptor(switchable)
            conn = opts.buildConnection(capture, opts.compatibilityVersion)
            if (opts.realDbEnabled && opts.onUp) {
                await opts.onUp(capture)
            }
        },

        async down() {
            if (shutdownReal) {
                await shutdownReal()
                shutdownReal = null
            }
            if (opts.onDown) {
                await opts.onDown()
            }
            capture = null
            conn = null
            realRunner = null
            switchable = null
        },

        reset() {
            mockQueue.length = 0
            mockRunner.reset()
            capture?.reset()
            // Undo a `mockOnlyConnection()` from the previous test: the switch
            // is scoped to the test that asked for it, so the next one starts
            // on the cell's normal runner.
            switchable?.useDefault()
        },

        async reseed() {
            if (!opts.realDbEnabled || !opts.onReseed || !realRunner) return
            await opts.onReseed(realRunner)
        },

        async withRollback(fn) {
            // Same code path in both modes: open a transaction, run the
            // body, throw RollbackSignal to roll back, catch the signal
            // on the way out. The real DB rolls back its changes;
            // the mock simply records the begin/rollback in its log.
            const c = connectionAfterUp('withRollback')
            try {
                await c.transaction(async () => {
                    await fn()
                    throw new RollbackSignal()
                })
            } catch (e) {
                if (e instanceof RollbackSignal) return
                throw e
            } finally {
                // Rollback normally leaves the transaction counter at 0, but a
                // dropped connection mid-flight could still poison it — discard
                // the connection if so (no-op otherwise).
                await recreateRealRunnerIfPoisoned()
            }
        },

        async withCommit(fn) {
            // Run inside a real (committing) transaction. The body's
            // changes persist; we then call `reseed()` (which only runs
            // when the real DB is enabled) to restore the seeded
            // baseline so the next test starts from the same state as
            // it would after a `withRollback`. The reseed runs from a
            // `finally` so a failing body still triggers it — leaving
            // committed garbage behind would defeat the point.
            const c = connectionAfterUp('withCommit')
            try {
                await c.transaction(async () => {
                    await fn()
                })
            } finally {
                try {
                    if (opts.realDbEnabled && opts.onReseed && realRunner) {
                        await opts.onReseed(realRunner)
                    }
                } finally {
                    // A failed commit (e.g. connection dropped under load) leaves
                    // the runner's transaction counter poisoned; discard + rebuild
                    // the connection so the next test doesn't inherit it.
                    await recreateRealRunnerIfPoisoned()
                }
            }
        },

        async withReseed(fn) {
            // No outer transaction — the body is responsible for its
            // own transactional behaviour (typically a
            // `connection.transaction(...)` block, which is exactly the
            // API these tests document). Either way the reseed in the
            // `finally` restores the baseline so the next test starts
            // clean.
            try {
                await fn()
            } finally {
                try {
                    if (opts.realDbEnabled && opts.onReseed && realRunner) {
                        await opts.onReseed(realRunner)
                    }
                } finally {
                    // The body manages its own transaction; if its commit failed
                    // mid-flight the runner's counter is poisoned — discard +
                    // rebuild the connection so the next test starts clean.
                    await recreateRealRunnerIfPoisoned()
                }
            }
        },
    }
    return ctx
}
