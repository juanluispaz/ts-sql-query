// The behaviour every query runner promises through the QueryRunner interface,
// checked against the runner's real engine with hand-written SQL (see
// dialects.ts). Each test/runners/<db>/<Runner>.test.ts calls
// describeRunnerContract with a factory for its runner; what a database can't
// do (no RETURNING, no procedures, the levels it doesn't offer) is decided by
// its dialect, so the same contract fits every runner.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../lib/testRunner.js'
import { type QueryRunner, QueryExecutionSource, TsSqlError, TsSqlProcessingError, TsSqlQueryExecutionError } from '#ts-sql-query'
import { PassThroughQueryRunner } from '../../lib/PassThroughQueryRunner.js'
import type { RunnerDialect } from './dialects.js'
import { CONNECTION_FAILURES, ERROR_SCENARIOS } from './errorScenarios.js'
import { DRIVER_NAMED_ERROR_NUMBERS, raisedErrors } from './raisedErrors.js'
import type { RunnerConnectionFailure } from '../../lib/containerLifecycle.js'
import { addOutParam, addParam, contextOf } from './params.js'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

export interface RunnerUnderTest {
    readonly runner: QueryRunner
    close(): Promise<void>
}

export interface RunnerContractOptions {
    /** describe() label, e.g. 'PgPoolQueryRunner'. */
    readonly label: string
    readonly dialect: RunnerDialect
    /** Whether the runner's engine is available in this run (see isRealDbEnabled). */
    readonly realEnabled: boolean
    /**
     * Builds the runner. With a `failure` (a database server's runner only),
     * one whose connection fails that way, from acquireRunnerTestDatabase(failure).
     */
    create(failure?: RunnerConnectionFailure): Promise<RunnerUnderTest>
    /** The runner was built with nested transactions allowed. */
    readonly nestedTransactions?: boolean
    /** A pool runner: it holds a dedicated connection only inside a transaction. */
    readonly pool?: boolean
    /** commit/rollback without a transaction are accepted (Oracle's single-connection runner: Oracle is always in one). */
    readonly endWithoutTransaction?: boolean
    readonly timeoutMs?: number
    /**
     * Run the database's error scenarios (errorScenarios.ts) on this runner;
     * default true. A variant of a runner already tested (nested transactions,
     * SynchronousPromise) maps errors the same way and turns them off.
     */
    readonly errorScenarios?: boolean
    /**
     * Properties a real error of this driver has, that the synthetic error
     * cases of its mapper (test/runners/general/mappers/) fill in: the guard
     * that the shape they copy is still the driver's.
     */
    readonly errorFields?: readonly string[]
    /**
     * Properties of a real error of this driver that the mapper reads by their
     * value, undocumented by the driver, with the value it expects (`'typeof
     * number'` asks only for its type): the guard that a new version of the
     * driver still sets them.
     */
    readonly errorFieldValues?: Readonly<Record<string, string>>
    /** create('client timeout') gives the driver a short timeout of its own (see CLIENT_TIMEOUTS). */
    readonly clientTimeout?: boolean
    /** A database server: a second create() reaches the same database (not an in-process one); default true but on SQLite. */
    readonly sharedDatabase?: boolean
    /**
     * The driver doesn't tell that the database rolled the transaction back by itself (no flag of the connection, nothing
     * in the error), and the library sends no query to ask: the tests of such a transaction don't apply.
     */
    readonly rolledBackTransactionUndetected?: boolean
    /**
     * The driver rejects a script of several statements in one call unless it is configured to accept them (mysql2 and
     * mariadb without `multipleStatements`)
     */
    readonly schemaScriptRejected?: boolean
    /**
     * What an update of SQL of several statements without params gives: by default the number of rows the last one
     * changed; refused by the driver (one statement per call, or a parse error) or by the library (a driver of SQLite that
     * runs only the first one, or gives the sum of all), before anything changes
     */
    readonly severalStatements?: 'refused by the driver' | 'refused by the library'
    /**
     * What a statement whose count isn't read (a change of the schema, a configuration) gives for SQL of several
     * statements with params: by default they all run; refused by the library before anything runs when the driver runs
     * only the first one or rejects more than one (a prepared statement: better-sqlite3, bun:sqlite, node:sqlite)
     */
    readonly severalStatementsWithParamsWithoutCount?: 'refused by the library'
    /**
     * A query that reads rows, of SQL whose only select is followed by a statement without rows, gives the rows of the
     * select: the driver gives a set of rows only for each select, and doesn't tell that another statement ran (mssql)
     */
    readonly readsTheOnlySetOfRows?: boolean
    /**
     * What a select executed as an update gives, the count the driver gives for it: the number of its rows (PostgreSQL's
     * command tag, SQL Server's count of the statement), 0, or the count of the statement before (node:sqlite,
     * sqlite-wasm: SQLite keeps it, and these drivers give it); by default it rejects once it ran, because the driver
     * gives rows and no count (mysql2, mariadb)
     */
    readonly selectAsAMutation?: 'its rows' | 'zero' | 'the count before'
    /** Runs a statement with the driver's own API on the connection execute(fn) / getCurrentNativeConnection() give */
    readonly nativeExecute: (connection: any, sql: string) => Promise<unknown>
}

const SEED: readonly { id: number; name: string; amount: number | null }[] = [
    { id: 1, name: 'one', amount: 10 },
    { id: 2, name: 'two', amount: 20 },
    { id: 3, name: 'three', amount: null },
]

const ALL_LEVELS = ['read uncommitted', 'read committed', 'repeatable read', 'snapshot', 'serializable'] as const

/**
 * Adds a parameter with its type, as the SqlBuilders do: SQL Server
 * binds it with that type instead of inferring one from the value (a null can't be inferred).
 * Harmless on the databases whose runner doesn't read it.
 */
export function addTypedParam(runner: QueryRunner, params: any[], value: unknown, type: 'int' | 'string'): string {
    return addParam(runner, params, value, type, false)
}

/** Rows with their id as a number (an Oracle OUT bind returns it as a string; the library converts it later). */
function withNumericIds(rows: readonly any[]): any[] {
    return rows.map((row) => ({ ...row, id: Number(row.id) })).sort((a, b) => a.id - b.id)
}

export function reasonOf(error: unknown): string | undefined {
    return error instanceof TsSqlError ? error.errorReason.reason : undefined
}

function errorOf(fn: () => unknown): unknown {
    try {
        fn()
    } catch (e) {
        return e
    }
    throw new Error('Expected the call to throw')
}

export async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
    try {
        await promise
    } catch (e) {
        return e
    }
    throw new Error('Expected the promise to be rejected')
}

export function describeRunnerContract(opts: RunnerContractOptions): void {
    const { dialect } = opts
    const timeout = opts.timeoutMs ?? 180_000
    let under: RunnerUnderTest | undefined
    const r = (): QueryRunner => {
        if (!under) throw new Error(opts.label + ': runner read before beforeAll')
        return under.runner
    }
    const col = dialect.column
    const probeColumns = `${col('id')}, ${col('name')}`

    async function reseed(): Promise<void> {
        const runner = r()
        while (runner.isTransactionActive()) {
            await runner.executeRollback([], queryContextWithoutConnection())
        }
        await runner.executeQuery('delete', 'delete from rt_probe', [], queryContextWithoutConnection())
        await runner.executeQuery('delete', 'delete from rt_auto', [], queryContextWithoutConnection())
        for (const row of SEED) {
            const params: any[] = []
            const sql = `insert into rt_probe (id, name, amount) values (${addTypedParam(runner, params, row.id, 'int')}, ${addTypedParam(runner, params, row.name, 'string')}, ${addTypedParam(runner, params, row.amount, 'int')})`
            await runner.executeQuery('insert', sql, params, contextOf(params))
        }
    }

    async function count(): Promise<number> {
        return Number(await r().executeQuery('selectOneColumnOneRow', 'select count(*) from rt_probe', [], queryContextWithoutConnection()))
    }

    describe.skipIf(!opts.realEnabled)(opts.label, () => {
        beforeAll(async () => {
            under = await opts.create()
            for (const ddl of dialect.setup) {
                await under.runner.executeQuery('executeDatabaseSchemaModification', ddl, [], queryContextWithoutConnection())
            }
        }, timeout)
        afterAll(async () => {
            if (under) {
                await under.close()
                under = undefined
            }
        }, timeout)
        beforeEach(reseed, timeout)

        // ---- reads -------------------------------------------------------

        test('select-one-row', async () => {
            const p: any[] = []
            const row = await r().executeQuery(
                'selectOneRow',
                `select ${probeColumns} from rt_probe where id = ${addParam(r(), p, 1, 'int', false)}`,
                p,
                contextOf(p),
            )
            expect(row).toEqual({ id: 1, name: 'one' })
        })

        test('select-one-row-without-rows-is-undefined', async () => {
            const p: any[] = []
            const row = await r().executeQuery(
                'selectOneRow',
                `select ${probeColumns} from rt_probe where id = ${addParam(r(), p, 99, 'int', false)}`,
                p,
                contextOf(p),
            )
            expect(row).toBeUndefined()
        })

        test('select-one-row-with-two-rows-fails', async () => {
            const error = await rejectionOf(r().executeQuery('selectOneRow', `select ${probeColumns} from rt_probe`, [], queryContextWithoutConnection()))
            expect(reasonOf(error)).toBe('MORE_THAN_ONE_ROW')
        })

        test('select-many-rows', async () => {
            const rows = await r().executeQuery('selectManyRows', `select ${probeColumns} from rt_probe order by id`, [], queryContextWithoutConnection())
            // Spread: Bun SQL's row arrays carry extra properties (count, command)
            expect([...rows]).toEqual([
                { id: 1, name: 'one' },
                { id: 2, name: 'two' },
                { id: 3, name: 'three' },
            ])
        })

        test('select-one-column-one-row', async () => {
            const p: any[] = []
            const value = await r().executeQuery(
                'selectOneColumnOneRow',
                `select ${col('name')} from rt_probe where id = ${addParam(r(), p, 2, 'int', false)}`,
                p,
                contextOf(p),
            )
            expect(value).toBe('two')
        })

        test('select-one-column-one-row-without-rows-is-undefined', async () => {
            const p: any[] = []
            const value = await r().executeQuery(
                'selectOneColumnOneRow',
                `select ${col('name')} from rt_probe where id = ${addParam(r(), p, 99, 'int', false)}`,
                p,
                contextOf(p),
            )
            expect(value).toBeUndefined()
        })

        test('select-one-column-one-row-with-two-columns-fails', async () => {
            const p: any[] = []
            const error = await rejectionOf(
                r().executeQuery(
                    'selectOneColumnOneRow',
                    `select ${probeColumns} from rt_probe where id = ${addParam(r(), p, 1, 'int', false)}`,
                    p,
                    contextOf(p),
                ),
            )
            expect(reasonOf(error)).toBe('ONLY_ONE_COLUMN_EXPECTED')
        })

        test('select-one-column-one-row-with-two-rows-fails', async () => {
            const error = await rejectionOf(
                r().executeQuery('selectOneColumnOneRow', `select ${col('name')} from rt_probe`, [], queryContextWithoutConnection()),
            )
            expect(reasonOf(error)).toBe('MORE_THAN_ONE_ROW')
        })

        test('select-one-column-many-rows', async () => {
            const values = await r().executeQuery(
                'selectOneColumnManyRows',
                `select ${col('name')} from rt_probe order by id`,
                [],
                queryContextWithoutConnection(),
            )
            expect(values).toEqual(['one', 'two', 'three'])
        })

        test('select-one-column-many-rows-with-two-columns-fails', async () => {
            const error = await rejectionOf(
                r().executeQuery('selectOneColumnManyRows', `select ${probeColumns} from rt_probe`, [], queryContextWithoutConnection()),
            )
            expect(reasonOf(error)).toBe('ONLY_ONE_COLUMN_EXPECTED')
        })

        test('result-column-alias-keeps-its-name', async () => {
            // The alias addResultColumn gives keeps the case, the spaces and the closing quote of the database inside
            // the name (Oracle doesn't accept a double quote inside a quoted name); a column declared with a type is
            // added to the context, one without a type isn't
            const close = { mariaDB: '`', mySql: '`', oracle: undefined, postgreSql: '"', sqlite: '"', sqlServer: ']' }[dialect.database]
            const names = ['Mixed Case', ...(close ? ['a' + close + 'b'] : [])]
            const context = queryContextWithoutConnection()
            const aliases = names.map((name, i) => r().addResultColumn(name, i === 0 ? 'string' : undefined, context))
            const row = await r().executeQuery(
                'selectOneRow',
                `select ${aliases.map((alias, i) => `'v${i}' as ${alias}`).join(', ')}${dialect.fromNoTable}`,
                [],
                context,
            )
            expect(row).toEqual(Object.fromEntries(names.map((name, i) => [name, 'v' + i])))
            expect(context.resultColumns?.map((column) => column.name)).toEqual(['Mixed Case'])
        })

        test('result-column-name-the-database-would-change-is-rejected', async () => {
            // PostgreSQL keeps the first 63 bytes of an alias, MariaDB and MySQL remove the spaces at its beginning: the
            // key of the column in the row wouldn't be the name, so addResultColumn rejects it before anything is sent.
            // The longest name PostgreSQL keeps, and a name with spaces at its end, keep their key
            const rejected = { mariaDB: [' a', '\ta'], mySql: [' a', '\ta'], oracle: [], postgreSql: ['a'.repeat(62) + 'é'], sqlite: [], sqlServer: [] }[
                dialect.database
            ]
            for (const name of rejected) {
                expect({ name, reason: reasonOf(errorOf(() => r().addResultColumn(name, 'string', queryContextWithoutConnection()))) }).toEqual({
                    name,
                    reason: 'UNSUPPORTED_RESULT_COLUMN_NAME',
                })
            }
            const names = ['a'.repeat(61) + 'é', 'a ']
            const context = queryContextWithoutConnection()
            const aliases = names.map((name) => r().addResultColumn(name, 'string', context))
            const row = await r().executeQuery(
                'selectOneRow',
                `select ${aliases.map((alias, i) => `'v${i}' as ${alias}`).join(', ')}${dialect.fromNoTable}`,
                [],
                context,
            )
            expect(row).toEqual(Object.fromEntries(names.map((name, i) => [name, 'v' + i])))
        })

        test('select-null-value', async () => {
            const p: any[] = []
            const value = await r().executeQuery(
                'selectOneColumnOneRow',
                `select ${col('amount')} from rt_probe where id = ${addParam(r(), p, 3, 'int', false)}`,
                p,
                contextOf(p),
            )
            expect(value).toBeNull()
        })

        // ---- inserts -----------------------------------------------------

        test('insert-reports-inserted-rows', async () => {
            const p: any[] = []
            const inserted = await r().executeQuery(
                'insert',
                `insert into rt_probe (id, name) values (${addParam(r(), p, 10, 'int', false)}, ${addParam(r(), p, 'ten', 'string', false)})`,
                p,
                contextOf(p),
            )
            expect(inserted).toBe(1)
            expect(await count()).toBe(4)
        })

        test('insert-returning-last-inserted-id', async () => {
            const p1: any[] = []
            const first = Number(await r().executeQuery('insertReturningLastInsertedId', dialect.insertReturningId(r(), p1, 'auto one'), p1, contextOf(p1)))
            const p2: any[] = []
            const second = Number(await r().executeQuery('insertReturningLastInsertedId', dialect.insertReturningId(r(), p2, 'auto two'), p2, contextOf(p2)))
            expect(first).toBeGreaterThan(0)
            expect(second).toBeGreaterThan(first)
        })

        test.skipIf(!dialect.insertReturningIds)('insert-returning-multiple-last-inserted-ids', async () => {
            const p: any[] = []
            const ids = (
                await r().executeQuery('insertReturningMultipleLastInsertedId', dialect.insertReturningIds!(r(), p, ['many one', 'many two']), p, contextOf(p))
            ).map(Number)
            expect(ids).toHaveLength(2)
            expect(ids[1]!).toBeGreaterThan(ids[0]!)
        })

        test.skipIf(!dialect.insertReturningRow)('insert-returning-one-row', async () => {
            const p: any[] = []
            const row = await r().executeQuery('insertReturningOneRow', dialect.insertReturningRow!(r(), p, 20, 'twenty'), p, contextOf(p))
            expect(withNumericIds([row])).toEqual([{ id: 20, name: 'twenty' }])
        })

        test.skipIf(!dialect.insertReturningRow)('insert-returning-many-rows', async () => {
            const p: any[] = []
            const rows = await r().executeQuery('insertReturningManyRows', dialect.insertReturningRow!(r(), p, 21, 'twenty-one'), p, contextOf(p))
            expect(withNumericIds(rows)).toEqual([{ id: 21, name: 'twenty-one' }])
        })

        // ---- updates -----------------------------------------------------

        test('update-reports-updated-rows', async () => {
            const p: any[] = []
            const updated = await r().executeQuery(
                'update',
                `update rt_probe set amount = ${addParam(r(), p, 5, 'int', false)} where id >= ${addParam(r(), p, 2, 'int', false)}`,
                p,
                contextOf(p),
            )
            expect(updated).toBe(2)
        })

        test.skipIf(!dialect.updateReturningRow)('update-returning-one-row', async () => {
            const p: any[] = []
            const row = await r().executeQuery('updateReturningOneRow', dialect.updateReturningRow!(r(), p, 'THREE', 3), p, contextOf(p))
            expect(withNumericIds([row])).toEqual([{ id: 3, name: 'THREE' }])
        })

        test.skipIf(!dialect.updateReturningRow)('update-returning-one-row-with-two-rows-fails', async () => {
            const p: any[] = []
            const error = await rejectionOf(r().executeQuery('updateReturningOneRow', dialect.updateReturningRow!(r(), p, 'X', 2), p, contextOf(p)))
            expect(reasonOf(error)).toBe('MORE_THAN_ONE_ROW')
        })

        test.skipIf(!dialect.updateReturningRow)('update-returning-many-rows', async () => {
            const p: any[] = []
            const rows = await r().executeQuery('updateReturningManyRows', dialect.updateReturningRow!(r(), p, 'X', 2), p, contextOf(p))
            expect(withNumericIds(rows)).toEqual([
                { id: 2, name: 'X' },
                { id: 3, name: 'X' },
            ])
        })

        test.skipIf(!dialect.updateReturningId)('update-returning-one-column-one-row', async () => {
            const p: any[] = []
            const id = await r().executeQuery('updateReturningOneColumnOneRow', dialect.updateReturningId!(r(), p, 'X', 3), p, contextOf(p))
            expect(Number(id)).toBe(3)
        })

        test.skipIf(!dialect.updateReturningId)('update-returning-one-column-many-rows', async () => {
            const p: any[] = []
            const ids = await r().executeQuery('updateReturningOneColumnManyRows', dialect.updateReturningId!(r(), p, 'X', 2), p, contextOf(p))
            expect(ids.map(Number).sort((a, b) => a - b)).toEqual([2, 3])
        })

        test.skipIf(!dialect.updateReturningRow)('update-returning-one-column-one-row-with-two-columns-fails', async () => {
            const p: any[] = []
            const error = await rejectionOf(r().executeQuery('updateReturningOneColumnOneRow', dialect.updateReturningRow!(r(), p, 'X', 3), p, contextOf(p)))
            expect(reasonOf(error)).toBe('ONLY_ONE_COLUMN_EXPECTED')
        })

        test('update-flagged-without-returning-clause-runs-as-a-plain-update', async () => {
            // An empty `returning({})` makes the SqlBuilder emit no returning
            // clause and flag the params; the runner then runs a plain update and
            // reports no returned rows.
            const p: any[] = []
            const sql = `update rt_probe set name = ${addParam(r(), p, 'plain', 'string', false)} where id = ${addParam(r(), p, 1, 'int', false)}`
            contextOf(p).containsMutationReturningClause = false
            const rows = await r().executeQuery('updateReturningManyRows', sql, p, contextOf(p))
            expect(rows).toEqual([])
            const p2: any[] = []
            expect(
                await r().executeQuery(
                    'selectOneColumnOneRow',
                    `select ${col('name')} from rt_probe where id = ${addParam(r(), p2, 1, 'int', false)}`,
                    p2,
                    contextOf(p2),
                ),
            ).toBe('plain')
        })

        test('update-of-several-statements-gives-the-count-of-the-last', async () => {
            // The first statement changes one row and the last two: the sum would be 3
            const outcome = await r()
                .executeQuery(
                    'update',
                    `update rt_probe set amount = 7 where id = 1; update rt_probe set ${col('name')} = 'several' where id >= 2`,
                    [],
                    queryContextWithoutConnection(),
                )
                .then(
                    (changed: unknown) => changed,
                    (e: unknown) => e,
                )
            const names = await r().executeQuery(
                'selectOneColumnManyRows',
                `select ${col('name')} from rt_probe order by id`,
                [],
                queryContextWithoutConnection(),
            )
            if (opts.severalStatements === 'refused by the library') {
                expect(reasonOf(outcome)).toBe('UNSUPPORTED_QUERY')
                expect(names).toEqual(['one', 'two', 'three'])
            } else if (opts.severalStatements === 'refused by the driver') {
                expect(outcome).toBeInstanceOf(Error)
                expect(reasonOf(outcome)).not.toBe('UNSUPPORTED_QUERY')
                expect(names).toEqual(['one', 'two', 'three'])
            } else {
                expect(outcome).toBe(2)
                expect(names).toEqual(['one', 'several', 'several'])
            }
        })

        test('update-of-a-select-gives-the-count-of-the-driver', async () => {
            expect(await r().executeQuery('update', 'update rt_probe set amount = 7 where id = 1', [], queryContextWithoutConnection())).toBe(1)
            const outcome = await r()
                .executeQuery('update', `select ${col('name')} from rt_probe`, [], queryContextWithoutConnection())
                .then(
                    (changed: unknown) => changed,
                    (e: unknown) => e,
                )
            if (opts.selectAsAMutation === 'its rows') {
                expect(outcome).toBe(3)
            } else if (opts.selectAsAMutation === 'zero') {
                expect(outcome).toBe(0)
            } else if (opts.selectAsAMutation === 'the count before') {
                expect(outcome).toBe(1)
            } else {
                expect(reasonOf(outcome)).toBe('UNSUPPORTED_QUERY')
            }
        })

        test('update-of-several-statements-whose-last-is-a-select-gives-the-count-of-the-driver', async () => {
            const outcome = await r()
                .executeQuery(
                    'update',
                    `update rt_probe set ${col('name')} = 'several' where id = 1; select ${col('name')} from rt_probe`,
                    [],
                    queryContextWithoutConnection(),
                )
                .then(
                    (changed: unknown) => changed,
                    (e: unknown) => e,
                )
            const names = await r().executeQuery(
                'selectOneColumnManyRows',
                `select ${col('name')} from rt_probe order by id`,
                [],
                queryContextWithoutConnection(),
            )
            if (opts.severalStatements === 'refused by the library') {
                expect(reasonOf(outcome)).toBe('UNSUPPORTED_QUERY')
                expect(names).toEqual(['one', 'two', 'three'])
            } else if (opts.severalStatements === 'refused by the driver') {
                expect(outcome).toBeInstanceOf(Error)
                expect(reasonOf(outcome)).not.toBe('UNSUPPORTED_QUERY')
                expect(names).toEqual(['one', 'two', 'three'])
            } else {
                if (opts.selectAsAMutation === 'its rows') {
                    expect(outcome).toBe(3)
                } else if (opts.selectAsAMutation === 'zero') {
                    expect(outcome).toBe(0)
                } else if (opts.selectAsAMutation === 'the count before') {
                    // sqlite-wasm runs every statement and gives the count SQLite keeps: the one of the update
                    expect(outcome).toBe(1)
                } else {
                    expect(reasonOf(outcome)).toBe('UNSUPPORTED_QUERY')
                }
                expect(names).toEqual(['several', 'two', 'three'])
            }
        })

        for (const [name, sql] of [
            ['update-of-a-create-table-as-select-gives-the-rows-created', 'create table rt_probe_copy as select id, name from rt_probe'],
            ['update-of-a-select-into-gives-the-rows-created', 'select id, name into rt_probe_copy from rt_probe'],
        ] as const) {
            // PostgreSQL gives these statements the command tag of a select, with the number of rows created
            test.skipIf(dialect.database !== 'postgreSql')(name, async () => {
                try {
                    expect(await r().executeQuery('update', sql, [], queryContextWithoutConnection())).toBe(3)
                    expect(
                        Number(await r().executeQuery('selectOneColumnOneRow', 'select count(*) from rt_probe_copy', [], queryContextWithoutConnection())),
                    ).toBe(3)
                } finally {
                    await r().executeQuery('executeDatabaseSchemaModification', 'drop table if exists rt_probe_copy', [], queryContextWithoutConnection())
                }
            })
        }

        test.skipIf(dialect.database !== 'sqlite')('update-of-a-change-of-the-schema-gives-no-count', async () => {
            expect(await r().executeQuery('update', 'update rt_probe set amount = 7 where id = 1', [], queryContextWithoutConnection())).toBe(1)
            try {
                const changed = await r().executeQuery('update', 'create table rt_probe_schema (a int)', [], queryContextWithoutConnection())
                // SQLite counts only the rows of an insert, an update or a delete, and keeps the count of the last one
                expect(changed).toBe(opts.selectAsAMutation === 'the count before' ? 1 : 0)
            } finally {
                await r().executeQuery('executeDatabaseSchemaModification', 'drop table if exists rt_probe_schema', [], queryContextWithoutConnection())
            }
        })

        test.skipIf(dialect.database !== 'sqlite' && dialect.database !== 'mySql' && dialect.database !== 'mariaDB')(
            'insert-of-several-statements-returning-the-last-inserted-id',
            async () => {
                const before = Number(await r().executeQuery('selectOneColumnOneRow', 'select count(*) from rt_auto', [], queryContextWithoutConnection()))
                const outcome = await r()
                    .executeQuery(
                        'insertReturningLastInsertedId',
                        "insert into rt_auto (name) values ('several one'); insert into rt_auto (name) values ('several two')",
                        [],
                        queryContextWithoutConnection(),
                    )
                    .then(
                        (id: unknown) => id,
                        (e: unknown) => e,
                    )
                const after = Number(await r().executeQuery('selectOneColumnOneRow', 'select count(*) from rt_auto', [], queryContextWithoutConnection()))
                if (opts.severalStatements === 'refused by the library') {
                    expect(reasonOf(outcome)).toBe('UNSUPPORTED_QUERY')
                    expect(after).toBe(before)
                } else if (opts.severalStatements === 'refused by the driver') {
                    expect(outcome).toBeInstanceOf(Error)
                    expect(reasonOf(outcome)).not.toBe('UNSUPPORTED_QUERY')
                    expect(after).toBe(before)
                } else {
                    // The id of the last statement
                    const last = await r().executeQuery(
                        'selectOneColumnOneRow',
                        "select id from rt_auto where name = 'several two'",
                        [],
                        queryContextWithoutConnection(),
                    )
                    expect(Number(outcome)).toBe(Number(last))
                    expect(after).toBe(before + 2)
                }
            },
        )

        test.skipIf(dialect.database !== 'mySql' && dialect.database !== 'mariaDB')('procedure-that-gives-rows-runs', async () => {
            const runner = r()
            await runner.executeQuery('executeDatabaseSchemaModification', 'drop procedure if exists rt_rows', [], queryContextWithoutConnection())
            try {
                await runner.executeQuery(
                    'executeDatabaseSchemaModification',
                    'create procedure rt_rows() begin select name from rt_probe; end',
                    [],
                    queryContextWithoutConnection(),
                )
                expect(await runner.executeQuery('executeProcedure', 'call rt_rows()', [], queryContextWithoutConnection())).toBeUndefined()
            } finally {
                await runner.executeQuery('executeDatabaseSchemaModification', 'drop procedure if exists rt_rows', [], queryContextWithoutConnection())
            }
        })

        test.skipIf(dialect.database !== 'mySql' && dialect.database !== 'mariaDB')(
            'configuration-of-several-statements-whose-last-is-a-select-runs',
            async () => {
                const outcome = await r()
                    .executeQuery('executeConnectionConfiguration', 'set @rt_a = 1; select @rt_a', [], queryContextWithoutConnection())
                    .then(
                        (result: unknown) => result,
                        (e: unknown) => e,
                    )
                if (opts.severalStatements === 'refused by the driver') {
                    expect(outcome).toBeInstanceOf(Error)
                    expect(reasonOf(outcome)).not.toBe('UNSUPPORTED_QUERY')
                } else {
                    expect(outcome).toBeUndefined()
                }
            },
        )

        test.skipIf((dialect.database !== 'sqlite' && dialect.database !== 'postgreSql') || !!opts.pool)(
            'configuration-of-several-statements-runs-them-all',
            async () => {
                try {
                    await r().executeQuery(
                        'executeConnectionConfiguration',
                        'create table rt_cfg_a (x int); create table rt_cfg_b (x int)',
                        [],
                        queryContextWithoutConnection(),
                    )
                    const created = await r().executeQuery(
                        'selectOneColumnOneRow',
                        dialect.database === 'sqlite'
                            ? "select count(*) from sqlite_master where name in ('rt_cfg_a', 'rt_cfg_b')"
                            : "select count(*) from information_schema.tables where table_name in ('rt_cfg_a', 'rt_cfg_b') and table_schema = current_schema()",
                        [],
                        queryContextWithoutConnection(),
                    )
                    expect(Number(created)).toBe(2)
                } finally {
                    await r().executeQuery(
                        'executeDatabaseSchemaModification',
                        'drop table if exists rt_cfg_a; drop table if exists rt_cfg_b',
                        [],
                        queryContextWithoutConnection(),
                    )
                }
            },
        )

        test.skipIf(dialect.database !== 'sqlite')('schema-modification-of-several-statements-with-params', async () => {
            const before = await r().executeQuery(
                'selectOneColumnManyRows',
                'select amount from rt_probe where id in (1, 2) order by id',
                [],
                queryContextWithoutConnection(),
            )
            const p: any[] = []
            const sql = `update rt_probe set amount = ${addParam(r(), p, 5, 'int', false)} where id = 1; update rt_probe set amount = 9 where id = 2`
            const outcome = await r()
                .executeQuery('executeDatabaseSchemaModification', sql, p, contextOf(p))
                .then(
                    (result: unknown) => result,
                    (e: unknown) => e,
                )
            const amounts = await r().executeQuery(
                'selectOneColumnManyRows',
                'select amount from rt_probe where id in (1, 2) order by id',
                [],
                queryContextWithoutConnection(),
            )
            if (opts.severalStatementsWithParamsWithoutCount === 'refused by the library') {
                expect(reasonOf(outcome)).toBe('UNSUPPORTED_QUERY')
                expect(amounts).toEqual(before)
            } else {
                expect(outcome).toBeUndefined()
                expect(amounts).toEqual([5, 9])
            }
        })

        test('select-of-several-statements-is-rejected', async () => {
            const error = await rejectionOf(
                r().executeQuery(
                    'selectManyRows',
                    `select ${col('name')} from rt_probe where id = 1; select ${col('name')} from rt_probe where id = 2`,
                    [],
                    queryContextWithoutConnection(),
                ),
            )
            if (opts.severalStatements === 'refused by the driver') {
                expect(reasonOf(error)).not.toBe('UNSUPPORTED_QUERY')
            } else {
                expect(reasonOf(error)).toBe('UNSUPPORTED_QUERY')
            }
        })

        test('select-of-a-select-and-an-update-is-rejected', async () => {
            const outcome = await r()
                .executeQuery(
                    'selectManyRows',
                    `select ${col('name')} from rt_probe where id = 1; update rt_probe set ${col('name')} = 'several'`,
                    [],
                    queryContextWithoutConnection(),
                )
                .then(
                    (rows: unknown) => rows,
                    (e: unknown) => e,
                )
            const names = await r().executeQuery(
                'selectOneColumnManyRows',
                `select ${col('name')} from rt_probe order by id`,
                [],
                queryContextWithoutConnection(),
            )
            if (dialect.database === 'sqlite') {
                // Refused before anything is sent
                expect(reasonOf(outcome)).toBe('UNSUPPORTED_QUERY')
                expect(names).toEqual(['one', 'two', 'three'])
            } else if (opts.severalStatements === 'refused by the driver') {
                expect(outcome).toBeInstanceOf(Error)
                expect(reasonOf(outcome)).not.toBe('UNSUPPORTED_QUERY')
                expect(names).toEqual(['one', 'two', 'three'])
            } else if (opts.readsTheOnlySetOfRows) {
                expect(outcome).toEqual([{ name: 'one' }])
                expect(names).toEqual(['several', 'several', 'several'])
            } else {
                // Refused once it ran
                expect(reasonOf(outcome)).toBe('UNSUPPORTED_QUERY')
                expect(names).toEqual(['several', 'several', 'several'])
            }
        })

        test.skipIf(dialect.database !== 'sqlite')('update-with-a-semicolon-in-a-text-a-name-or-a-comment-is-one-statement', async () => {
            const changed = await r().executeQuery(
                'update',
                `update rt_probe /* ; */ set "name" = 'a;b' where id = 1 or [name] = ';' or \`name\` = 'c'';d'; -- ; update rt_probe set name = 'x'\n ;`,
                [],
                queryContextWithoutConnection(),
            )
            expect(changed).toBe(1)
            expect(await r().executeQuery('selectOneColumnManyRows', 'select name from rt_probe order by id', [], queryContextWithoutConnection())).toEqual([
                'a;b',
                'two',
                'three',
            ])
        })

        test.skipIf(dialect.database !== 'sqlite')('update-of-a-create-trigger-with-its-body-is-one-statement', async () => {
            // The statements of the body of a trigger end with `;` too, and they belong to the create trigger
            try {
                await r().executeQuery(
                    'update',
                    `create trigger rt_probe_renames after update of amount on rt_probe begin update rt_probe set name = 'by trigger' where id = new.id; select 1; END`,
                    [],
                    queryContextWithoutConnection(),
                )
                expect(await r().executeQuery('update', 'update rt_probe set amount = 5 where id = 2', [], queryContextWithoutConnection())).toBe(1)
                expect(await r().executeQuery('selectOneColumnManyRows', 'select name from rt_probe order by id', [], queryContextWithoutConnection())).toEqual(
                    ['one', 'by trigger', 'three'],
                )
            } finally {
                await r().executeQuery('executeDatabaseSchemaModification', 'drop trigger if exists rt_probe_renames', [], queryContextWithoutConnection())
            }
        })

        test.skipIf(dialect.database !== 'sqlite')('update-of-a-create-trigger-followed-by-another-statement-is-several', async () => {
            const outcome = await r()
                .executeQuery(
                    'update',
                    `create trigger rt_probe_renames after update of amount on rt_probe begin update rt_probe set name = 'by trigger' where id = new.id; end; update rt_probe set name = 'several'`,
                    [],
                    queryContextWithoutConnection(),
                )
                .then(
                    (changed: unknown) => changed,
                    (e: unknown) => e,
                )
            try {
                if (opts.severalStatements === 'refused by the library') {
                    expect(reasonOf(outcome)).toBe('UNSUPPORTED_QUERY')
                    expect(
                        await r().executeQuery('selectOneColumnManyRows', 'select name from rt_probe order by id', [], queryContextWithoutConnection()),
                    ).toEqual(['one', 'two', 'three'])
                } else {
                    expect(outcome).toBe(3)
                }
            } finally {
                await r().executeQuery('executeDatabaseSchemaModification', 'drop trigger if exists rt_probe_renames', [], queryContextWithoutConnection())
            }
        })

        // ---- deletes -----------------------------------------------------

        test('delete-reports-deleted-rows', async () => {
            const p: any[] = []
            const deleted = await r().executeQuery('delete', `delete from rt_probe where id >= ${addParam(r(), p, 2, 'int', false)}`, p, contextOf(p))
            expect(deleted).toBe(2)
            expect(await count()).toBe(1)
        })

        test.skipIf(!dialect.deleteReturningRow)('delete-returning-one-row', async () => {
            const p: any[] = []
            const row = await r().executeQuery('deleteReturningOneRow', dialect.deleteReturningRow!(r(), p, 3), p, contextOf(p))
            expect(withNumericIds([row])).toEqual([{ id: 3, name: 'three' }])
        })

        test.skipIf(!dialect.deleteReturningRow)('delete-returning-many-rows', async () => {
            const p: any[] = []
            const rows = await r().executeQuery('deleteReturningManyRows', dialect.deleteReturningRow!(r(), p, 2), p, contextOf(p))
            expect(withNumericIds(rows)).toEqual([
                { id: 2, name: 'two' },
                { id: 3, name: 'three' },
            ])
        })

        // ---- one-column returning and the shape errors of mutations -----

        test.skipIf(!dialect.insertReturningRow)('insert-returning-one-column-one-row', async () => {
            const p: any[] = []
            const sql = (dialect.insertReturningIdWithClause ?? dialect.insertReturningId)(r(), p, 'auto')
            expect(Number(await r().executeQuery('insertReturningOneColumnOneRow', sql, p, contextOf(p)))).toBeGreaterThan(0)
        })

        test.skipIf(!dialect.insertReturningIds)('insert-returning-one-column-many-rows', async () => {
            const p: any[] = []
            expect(await r().executeQuery('insertReturningOneColumnManyRows', dialect.insertReturningIds!(r(), p, ['a', 'b']), p, contextOf(p))).toHaveLength(2)
        })

        test.skipIf(!dialect.insertReturningIds)('insert-returning-last-inserted-id-with-two-rows-fails', async () => {
            const p: any[] = []
            expect(
                reasonOf(
                    await rejectionOf(r().executeQuery('insertReturningLastInsertedId', dialect.insertReturningIds!(r(), p, ['a', 'b']), p, contextOf(p))),
                ),
            ).toBe('MORE_THAN_ONE_ROW')
        })

        test.skipIf(!dialect.insertReturningRow)('insert-returning-last-inserted-id-with-two-columns-fails', async () => {
            const p: any[] = []
            expect(
                reasonOf(
                    await rejectionOf(r().executeQuery('insertReturningLastInsertedId', dialect.insertReturningRow!(r(), p, 30, 'thirty'), p, contextOf(p))),
                ),
            ).toBe('ONLY_ONE_COLUMN_EXPECTED')
        })

        test.skipIf(!dialect.insertReturningRows)('insert-returning-multiple-last-inserted-ids-with-two-columns-fails', async () => {
            const p: any[] = []
            const sql = dialect.insertReturningRows!(r(), p, [
                { id: 31, name: 'a' },
                { id: 32, name: 'b' },
            ])
            expect(reasonOf(await rejectionOf(r().executeQuery('insertReturningMultipleLastInsertedId', sql, p, contextOf(p))))).toBe(
                'ONLY_ONE_COLUMN_EXPECTED',
            )
        })

        test.skipIf(!dialect.insertReturningRows)('insert-returning-one-row-with-two-rows-fails', async () => {
            const p: any[] = []
            const sql = dialect.insertReturningRows!(r(), p, [
                { id: 33, name: 'a' },
                { id: 34, name: 'b' },
            ])
            expect(reasonOf(await rejectionOf(r().executeQuery('insertReturningOneRow', sql, p, contextOf(p))))).toBe('MORE_THAN_ONE_ROW')
        })

        test.skipIf(!dialect.insertReturningRows)('insert-returning-one-column-one-row-with-two-rows-fails', async () => {
            const p: any[] = []
            const sql = dialect.insertReturningRows!(r(), p, [
                { id: 35, name: 'a' },
                { id: 36, name: 'b' },
            ])
            expect(reasonOf(await rejectionOf(r().executeQuery('insertReturningOneColumnOneRow', sql, p, contextOf(p))))).toBe('MORE_THAN_ONE_ROW')
        })

        test.skipIf(!dialect.insertReturningRow)('insert-returning-one-column-with-two-columns-fails', async () => {
            const p1: any[] = []
            expect(
                reasonOf(
                    await rejectionOf(r().executeQuery('insertReturningOneColumnOneRow', dialect.insertReturningRow!(r(), p1, 37, 'a'), p1, contextOf(p1))),
                ),
            ).toBe('ONLY_ONE_COLUMN_EXPECTED')
            const p2: any[] = []
            expect(
                reasonOf(
                    await rejectionOf(r().executeQuery('insertReturningOneColumnManyRows', dialect.insertReturningRow!(r(), p2, 38, 'b'), p2, contextOf(p2))),
                ),
            ).toBe('ONLY_ONE_COLUMN_EXPECTED')
        })

        test.skipIf(!dialect.insertReturningIdWithClause)('insert-returning-last-inserted-id-through-a-returning-clause', async () => {
            const p: any[] = []
            expect(
                Number(await r().executeQuery('insertReturningLastInsertedId', dialect.insertReturningIdWithClause!(r(), p, 'clause'), p, contextOf(p))),
            ).toBeGreaterThan(0)
        })

        test.skipIf(dialect.database !== 'sqlite' && dialect.database !== 'mySql' && dialect.database !== 'mariaDB')(
            'insert-written-by-hand-gives-the-id-the-driver-says',
            async () => {
                // The driver, and not the text, says whether the statement has a returning clause
                const insert = (sql: string) => r().executeQuery('insertReturningLastInsertedId', sql, [], queryContextWithoutConnection())
                const first = Number(await insert("insert into rt_auto (name) values (' returning ')"))
                expect(first).toBeGreaterThan(0)
                if (dialect.insertReturningIdWithClause) {
                    expect(Number(await insert("insert into rt_auto (name) values ('upper case') RETURNING id + 1000"))).toBe(first + 1001)
                }
            },
        )

        test.skipIf(!dialect.insertNothing)('insert-of-no-row-returns-no-id', async () => {
            const p1: any[] = []
            const id = await r().executeQuery('insertReturningLastInsertedId', dialect.insertReturningId(r(), p1, 'first'), p1, contextOf(p1))
            const p2: any[] = []
            expect(await r().executeQuery('insertReturningLastInsertedId', dialect.insertNothing!(r(), p2, Number(id)), p2, contextOf(p2))).toBeNull()
        })

        test.skipIf(!dialect.updateReturningRow)('update-returning-one-column-many-rows-with-two-columns-fails', async () => {
            const p: any[] = []
            expect(
                reasonOf(await rejectionOf(r().executeQuery('updateReturningOneColumnManyRows', dialect.updateReturningRow!(r(), p, 'X', 2), p, contextOf(p)))),
            ).toBe('ONLY_ONE_COLUMN_EXPECTED')
        })

        test.skipIf(!dialect.updateReturningId)('update-returning-one-column-one-row-with-two-rows-fails', async () => {
            const p: any[] = []
            expect(
                reasonOf(await rejectionOf(r().executeQuery('updateReturningOneColumnOneRow', dialect.updateReturningId!(r(), p, 'X', 2), p, contextOf(p)))),
            ).toBe('MORE_THAN_ONE_ROW')
        })

        test.skipIf(!dialect.deleteReturningId)('delete-returning-one-column', async () => {
            const p1: any[] = []
            expect(Number(await r().executeQuery('deleteReturningOneColumnOneRow', dialect.deleteReturningId!(r(), p1, 3), p1, contextOf(p1)))).toBe(3)
            const p2: any[] = []
            expect(
                (await r().executeQuery('deleteReturningOneColumnManyRows', dialect.deleteReturningId!(r(), p2, 1), p2, contextOf(p2)))
                    .map(Number)
                    .sort((a, b) => a - b),
            ).toEqual([1, 2])
        })

        test.skipIf(!dialect.deleteReturningRow)('delete-returning-shape-errors', async () => {
            const p1: any[] = []
            expect(reasonOf(await rejectionOf(r().executeQuery('deleteReturningOneRow', dialect.deleteReturningRow!(r(), p1, 2), p1, contextOf(p1))))).toBe(
                'MORE_THAN_ONE_ROW',
            )
            await reseed()
            const p2: any[] = []
            expect(
                reasonOf(await rejectionOf(r().executeQuery('deleteReturningOneColumnOneRow', dialect.deleteReturningRow!(r(), p2, 3), p2, contextOf(p2)))),
            ).toBe('ONLY_ONE_COLUMN_EXPECTED')
            await reseed()
            const p3: any[] = []
            expect(
                reasonOf(await rejectionOf(r().executeQuery('deleteReturningOneColumnOneRow', dialect.deleteReturningId!(r(), p3, 2), p3, contextOf(p3)))),
            ).toBe('MORE_THAN_ONE_ROW')
            await reseed()
            const p4: any[] = []
            expect(
                reasonOf(await rejectionOf(r().executeQuery('deleteReturningOneColumnManyRows', dialect.deleteReturningRow!(r(), p4, 2), p4, contextOf(p4)))),
            ).toBe('ONLY_ONE_COLUMN_EXPECTED')
        })

        test('insert-of-a-duplicate-key-fails', async () => {
            const runner = r()
            const p: any[] = []
            const error = await rejectionOf(
                runner.executeQuery(
                    'insert',
                    `insert into rt_probe (id, name) values (${addParam(runner, p, 1, 'int', false)}, ${addParam(runner, p, 'dup', 'string', false)})`,
                    p,
                    contextOf(p),
                ),
            )
            expect(runner.isSqlError(error)).toBe(true)
            expect(typeof runner.getErrorReason(error).reason).toBe('string')
        })

        test.skipIf(dialect.database !== 'sqlite')('boolean-params-are-sent-as-numbers', async () => {
            const p: any[] = []
            expect(
                await r().executeQuery(
                    'selectOneColumnOneRow',
                    `select ${addParam(r(), p, true, '', false)} + ${addParam(r(), p, false, '', false)}`,
                    p,
                    contextOf(p),
                ),
            ).toBe(1)
        })

        // ---- procedures and functions ------------------------------------

        test.skipIf(!dialect.procedureCall)('execute-procedure', async () => {
            expect(await r().executeQuery('executeProcedure', dialect.procedureCall!, [], queryContextWithoutConnection())).toBeUndefined()
        })

        test.skipIf(!dialect.functionCall)('execute-function', async () => {
            expect(Number(await r().executeQuery('executeFunction', dialect.functionCall!, [], queryContextWithoutConnection()))).toBe(42)
        })

        test('execute-function-shape-errors', async () => {
            const alias = (name: string) => (dialect.database === 'oracle' ? `"${name}"` : name)
            expect(
                reasonOf(
                    await rejectionOf(
                        r().executeQuery(
                            'executeFunction',
                            `select 1 as ${alias('a')}, 2 as ${alias('b')}` + dialect.fromNoTable,
                            [],
                            queryContextWithoutConnection(),
                        ),
                    ),
                ),
            ).toBe('ONLY_ONE_COLUMN_EXPECTED')
            expect(
                reasonOf(await rejectionOf(r().executeQuery('executeFunction', `select ${col('id')} from rt_probe`, [], queryContextWithoutConnection()))),
            ).toBe('MORE_THAN_ONE_ROW')
            expect(
                await r().executeQuery('executeFunction', `select ${col('id')} from rt_probe where id < 0`, [], queryContextWithoutConnection()),
            ).toBeUndefined()
        })

        // ---- transactions ------------------------------------------------

        test('begin-and-commit-keeps-the-change', async () => {
            const runner = r()
            await runner.executeBeginTransaction([], queryContextWithoutConnection())
            expect(runner.isTransactionActive()).toBe(true)
            await runner.executeQuery('delete', 'delete from rt_probe', [], queryContextWithoutConnection())
            await runner.executeCommit([], queryContextWithoutConnection())
            expect(runner.isTransactionActive()).toBe(false)
            expect(await count()).toBe(0)
        })

        test('begin-and-rollback-discards-the-change', async () => {
            const runner = r()
            await runner.executeBeginTransaction([], queryContextWithoutConnection())
            await runner.executeQuery('delete', 'delete from rt_probe', [], queryContextWithoutConnection())
            await runner.executeRollback([], queryContextWithoutConnection())
            expect(runner.isTransactionActive()).toBe(false)
            expect(await count()).toBe(3)
        })

        test('commit-without-transaction', async () => {
            if (opts.endWithoutTransaction) {
                expect(await r().executeCommit([], queryContextWithoutConnection())).toBeUndefined()
            } else {
                // With the promise of the runner: a synchronous runner only works with its own
                const rejected = r().createRejectedPromise(new Error('expected'))
                await rejectionOf(rejected)
                const promise = r().executeCommit([], queryContextWithoutConnection())
                expect(promise.constructor).toBe(rejected.constructor)
                expect(reasonOf(await rejectionOf(promise))).toBe('NOT_IN_TRANSACTION')
            }
        })

        test('rollback-without-transaction', async () => {
            if (opts.endWithoutTransaction) {
                expect(await r().executeRollback([], queryContextWithoutConnection())).toBeUndefined()
            } else {
                // With the promise of the runner: a synchronous runner only works with its own
                const rejected = r().createRejectedPromise(new Error('expected'))
                await rejectionOf(rejected)
                const promise = r().executeRollback([], queryContextWithoutConnection())
                expect(promise.constructor).toBe(rejected.constructor)
                expect(reasonOf(await rejectionOf(promise))).toBe('NOT_IN_TRANSACTION')
            }
        })

        test('nested-begin', async () => {
            const runner = r()
            await runner.executeBeginTransaction([], queryContextWithoutConnection())
            if (opts.nestedTransactions) {
                await runner.executeBeginTransaction([], queryContextWithoutConnection())
                await runner.executeCommit([], queryContextWithoutConnection())
                expect(runner.isTransactionActive()).toBe(true)
            } else {
                expect(reasonOf(await rejectionOf(runner.executeBeginTransaction([], queryContextWithoutConnection())))).toBe(
                    'NESTED_TRANSACTION_NOT_SUPPORTED',
                )
            }
            await runner.executeRollback([], queryContextWithoutConnection())
            expect(runner.isTransactionActive()).toBe(false)
        })

        test('execute-in-transaction-commits', async () => {
            const runner = r()
            const result = await runner.executeInTransaction(
                async () => {
                    expect(runner.isTransactionActive()).toBe(true)
                    await runner.executeQuery('delete', 'delete from rt_probe', [], queryContextWithoutConnection())
                    return 'done'
                },
                runner,
                [],
                queryContextWithoutConnection(),
            )
            expect(result).toBe('done')
            expect(await count()).toBe(0)
        })

        test('execute-in-transaction-rolls-back-on-error', async () => {
            const runner = r()
            const failure = new Error('application failure')
            const error = await rejectionOf(
                runner.executeInTransaction(
                    async () => {
                        await runner.executeQuery('delete', 'delete from rt_probe', [], queryContextWithoutConnection())
                        throw failure
                    },
                    runner,
                    [],
                    queryContextWithoutConnection(),
                ),
            )
            expect(error).toBe(failure)
            expect(runner.isTransactionActive()).toBe(false)
            expect(await count()).toBe(3)
        })

        test('execute-in-transaction-keeps-the-body-error-when-the-rollback-fails', async () => {
            // executeInTransaction ends the transaction through the outermost
            // query runner the connection uses; here one whose rollback rolls
            // back and then fails.
            const runner = r()
            const rollbackFailure = new Error('rollback failure')
            class FailingRollback extends PassThroughQueryRunner<QueryRunner> {
                override executeRollback(): Promise<void> {
                    return this.queryRunner.executeRollback([], queryContextWithoutConnection()).then(() => {
                        throw rollbackFailure
                    })
                }
            }
            const outermost = new FailingRollback(runner)
            const executionFailure = new TsSqlQueryExecutionError(new QueryExecutionSource('source'), { reason: 'UNKNOWN' }, 'body failure')
            const error = await rejectionOf(
                runner.executeInTransaction(
                    async () => {
                        throw executionFailure
                    },
                    outermost,
                    [],
                    queryContextWithoutConnection(),
                ),
            )
            expect(error).toBe(executionFailure)
            const rollbackError = (error as TsSqlQueryExecutionError).rollbackError
            if (rollbackError !== undefined) {
                expect(rollbackError).toBe(rollbackFailure)
            }
            const plainFailure = new Error('plain body failure')
            expect(
                await rejectionOf(
                    runner.executeInTransaction(
                        async () => {
                            throw plainFailure
                        },
                        outermost,
                        [],
                        queryContextWithoutConnection(),
                    ),
                ),
            ).toBe(plainFailure)
            expect(runner.isTransactionActive()).toBe(false)
            expect(await count()).toBe(3)
        })

        for (const level of ALL_LEVELS) {
            const offered = dialect.isolationLevels.includes(level)
            const enabled = !dialect.levelsNotEnabled?.includes(level)
            test(`begin-with-isolation-level-${level.replace(/ /g, '-')}`, async () => {
                const runner = r()
                if (offered && !enabled) {
                    await runner.executeBeginTransaction([level], queryContextWithoutConnection())
                    expect(runner.isSqlError(await rejectionOf(count()))).toBe(true)
                    // The server may have aborted the transaction already, refusing the rollback
                    await runner.executeRollback([], queryContextWithoutConnection()).catch(() => undefined)
                    expect(runner.isTransactionActive()).toBe(false)
                    // The connection doesn't keep the level the transaction couldn't use
                    expect(await count()).toBe(3)
                } else if (offered) {
                    await runner.executeBeginTransaction([level], queryContextWithoutConnection())
                    expect(await count()).toBe(3)
                    await runner.executeCommit([], queryContextWithoutConnection())
                } else {
                    const error = await rejectionOf(runner.executeBeginTransaction([level], queryContextWithoutConnection()))
                    expect(reasonOf(error)).toBe('TRANSACTION_LEVEL_NOT_SUPPORTED')
                    expect(runner.isTransactionActive()).toBe(false)
                }
            })
        }

        test('execute-in-transaction-with-isolation-level', async () => {
            const runner = r()
            const level = dialect.isolationLevels[0]
            if (level) {
                expect(await runner.executeInTransaction(() => count(), runner, [level], queryContextWithoutConnection())).toBe(3)
            } else {
                const error = await rejectionOf(runner.executeInTransaction(() => count(), runner, ['serializable'], queryContextWithoutConnection()))
                expect(reasonOf(error)).toBe('TRANSACTION_LEVEL_NOT_SUPPORTED')
            }
        })

        test('begin-with-unknown-isolation-level-fails', async () => {
            const error = await rejectionOf(r().executeBeginTransaction(['dirty' as any], queryContextWithoutConnection()))
            expect(reasonOf(error)).toBe('TRANSACTION_LEVEL_NOT_SUPPORTED')
        })

        test('begin-with-access-mode', async () => {
            const runner = r()
            if (dialect.accessModeAlone) {
                await runner.executeBeginTransaction([undefined, 'read only'], queryContextWithoutConnection())
                // Without a table: Oracle refuses a read-only transaction reading a table created moments before (ORA-01466)
                expect(Number(await runner.executeQuery('selectOneColumnOneRow', 'select 1' + dialect.fromNoTable, [], queryContextWithoutConnection()))).toBe(
                    1,
                )
                await runner.executeCommit([], queryContextWithoutConnection())
            } else {
                const error = await rejectionOf(runner.executeBeginTransaction([undefined, 'read only'], queryContextWithoutConnection()))
                expect(reasonOf(error)).toBe('TRANSACTION_ACCESS_MODE_NOT_SUPPORTED')
            }
            expect(runner.isTransactionActive()).toBe(false)
        })

        test.skipIf(!dialect.levelWithAccessMode)('begin-with-isolation-level-and-access-mode', async () => {
            const runner = r()
            await runner.executeBeginTransaction([dialect.isolationLevels[0], 'read only'], queryContextWithoutConnection())
            expect(await count()).toBe(3)
            await runner.executeCommit([], queryContextWithoutConnection())
        })

        test('begin-with-unknown-access-mode-fails', async () => {
            const error = await rejectionOf(r().executeBeginTransaction([undefined, 'write only' as any], queryContextWithoutConnection()))
            expect(reasonOf(error)).toBe('TRANSACTION_ACCESS_MODE_NOT_SUPPORTED')
            expect(r().isTransactionActive()).toBe(false)
        })

        // ---- the rest of the interface -----------------------------------

        test('database-and-use-database', () => {
            const runner = r()
            expect(runner.database).toBe(dialect.database)
            runner.useDatabase(dialect.database)
            const other = dialect.database === 'postgreSql' ? 'mySql' : 'postgreSql'
            let error: unknown
            try {
                runner.useDatabase(other)
            } catch (e) {
                error = e
            }
            expect(reasonOf(error)).toBe('UNSUPPORTED_DATABASE')
        })

        test('native-runner-and-transaction', async () => {
            const runner = r()
            expect(runner.getNativeRunner()).toBeDefined()
            runner.getCurrentNativeConnection()
            await runner.executeInTransaction(
                async () => {
                    runner.getCurrentNativeConnection()
                },
                runner,
                [],
                queryContextWithoutConnection(),
            )
        })

        test('execute-hands-over-the-native-connection', async () => {
            const result = await r().execute(async (connection) => {
                expect(connection).toBeDefined()
                return 'ran'
            })
            expect(result).toBe('ran')
        })

        test('execute-hands-over-the-connection-of-the-transaction', async () => {
            const runner = r()
            const insert = `insert into rt_probe (id, name) values (50, 'native')`
            await runner.executeBeginTransaction([], queryContextWithoutConnection())
            try {
                await runner.execute((connection) => opts.nativeExecute(connection, insert))
                expect(await count()).toBe(4)
            } finally {
                await runner.executeRollback([], queryContextWithoutConnection())
            }
            expect(await count()).toBe(3)
        })

        test('execute-hands-over-the-connection-of-the-transaction-begun-with-a-function', async () => {
            const runner = r()
            const insert = `insert into rt_probe (id, name) values (50, 'native')`
            const undo = new Error('undo')
            const error = await rejectionOf(
                runner.executeInTransaction(
                    async () => {
                        await runner.execute((connection) => opts.nativeExecute(connection, insert))
                        expect(await count()).toBe(4)
                        throw undo
                    },
                    runner,
                    [],
                    queryContextWithoutConnection(),
                ),
            )
            expect(error).toBe(undo)
            expect(await count()).toBe(3)
        })

        test('execute-outside-a-transaction', async () => {
            const runner = r()
            let current: unknown = 'not read'
            await runner.execute(async (connection) => {
                current = runner.getCurrentNativeConnection()
                await opts.nativeExecute(connection, 'select count(*) from rt_probe')
            })
            expect(current).toBeUndefined()
            expect(runner.getCurrentNativeConnection()).toBeUndefined()
        })

        test('current-native-connection-is-the-one-of-the-transaction', async () => {
            const runner = r()
            const insert = `insert into rt_probe (id, name) values (50, 'native')`
            await runner.executeBeginTransaction([], queryContextWithoutConnection())
            try {
                let given: unknown
                await runner.execute(async (connection) => {
                    given = connection
                })
                const current = runner.getCurrentNativeConnection()
                expect(current).toBeDefined()
                expect(current).toBe(given)
                await opts.nativeExecute(current, insert)
                expect(await count()).toBe(4)
            } finally {
                await runner.executeRollback([], queryContextWithoutConnection())
            }
            expect(await count()).toBe(3)
            expect(runner.getCurrentNativeConnection()).toBeUndefined()
        })

        test('current-native-connection-of-a-transaction-begun-with-a-function', async () => {
            const runner = r()
            const insert = `insert into rt_probe (id, name) values (50, 'native')`
            const undo = new Error('undo')
            const error = await rejectionOf(
                runner.executeInTransaction(
                    async () => {
                        // A pool query runner takes the connection with the first statement of the transaction
                        expect(await count()).toBe(3)
                        await opts.nativeExecute(runner.getCurrentNativeConnection(), insert)
                        expect(await count()).toBe(4)
                        throw undo
                    },
                    runner,
                    [],
                    queryContextWithoutConnection(),
                ),
            )
            expect(error).toBe(undo)
            expect(await count()).toBe(3)
        })

        test.skipIf(dialect.database !== 'postgreSql')('commit-rolled-back-carries-the-failed-statement', async () => {
            const runner = r()
            await runner.executeBeginTransaction([], queryContextWithoutConnection())
            const failure = await rejectionOf(
                runner.executeQuery('insert', `insert into rt_probe (id, name) values (1, 'dup')`, [], queryContextWithoutConnection()),
            )
            const error = await rejectionOf(runner.executeCommit([], queryContextWithoutConnection()))
            await runner.executeRollback([], queryContextWithoutConnection())
            expect(reasonOf(error)).toBe('TRANSACTION_ERROR')
            expect((error as { cause?: unknown }).cause).toBe(failure)
        })

        const rollsBack = opts.rolledBackTransactionUndetected ? undefined : dialect.statementThatRollsBackTheTransaction
        const rolledBackRows = async () =>
            Number(await r().executeQuery('selectOneColumnOneRow', 'select count(*) from rt_probe where id >= 60', [], queryContextWithoutConnection()))

        test.skipIf(!rollsBack)('transaction-rolled-back-by-the-database', async () => {
            const runner = r()
            await runner.executeBeginTransaction([], queryContextWithoutConnection())
            await runner.executeQuery('insert', `insert into rt_probe (id, name) values (60, 'before')`, [], queryContextWithoutConnection())
            const failure = await rejectionOf(runner.executeQuery('insert', rollsBack!, [], queryContextWithoutConnection()))
            const next = await rejectionOf(
                runner.executeQuery('insert', `insert into rt_probe (id, name) values (61, 'after')`, [], queryContextWithoutConnection()),
            )
            const commit = await rejectionOf(runner.executeCommit([], queryContextWithoutConnection()))
            expect(runner.isTransactionActive()).toBe(true)
            await runner.executeRollback([], queryContextWithoutConnection())
            expect(runner.isTransactionActive()).toBe(false)
            expect([reasonOf(next), (next as { cause?: unknown }).cause === failure]).toEqual(['TRANSACTION_ERROR', true])
            expect([reasonOf(commit), (commit as { cause?: unknown }).cause === failure]).toEqual(['TRANSACTION_ERROR', true])
            expect(await rolledBackRows()).toBe(0)
        })

        test.skipIf(!rollsBack)('transaction-rolled-back-by-the-database-after-a-caught-failure', async () => {
            const runner = r()
            await runner.executeBeginTransaction([], queryContextWithoutConnection())
            await runner.executeQuery('insert', `insert into rt_probe (id, name) values (60, 'before')`, [], queryContextWithoutConnection())
            // A duplicate key only fails its own statement
            await rejectionOf(runner.executeQuery('insert', `insert into rt_probe (id, name) values (1, 'dup')`, [], queryContextWithoutConnection()))
            const failure = await rejectionOf(runner.executeQuery('insert', rollsBack!, [], queryContextWithoutConnection()))
            const commit = await rejectionOf(runner.executeCommit([], queryContextWithoutConnection()))
            await runner.executeRollback([], queryContextWithoutConnection())
            expect([reasonOf(commit), (commit as { cause?: unknown }).cause === failure]).toEqual(['TRANSACTION_ERROR', true])
            expect(await rolledBackRows()).toBe(0)
        })

        test.skipIf(!rollsBack)('transaction-function-rolled-back-by-the-database', async () => {
            const runner = r()
            const error = await rejectionOf(
                runner.executeInTransaction(
                    async () => {
                        await runner.executeQuery('insert', `insert into rt_probe (id, name) values (60, 'before')`, [], queryContextWithoutConnection())
                        await rejectionOf(runner.executeQuery('insert', rollsBack!, [], queryContextWithoutConnection()))
                        await rejectionOf(
                            runner.executeQuery('insert', `insert into rt_probe (id, name) values (61, 'after')`, [], queryContextWithoutConnection()),
                        )
                    },
                    runner,
                    [],
                    queryContextWithoutConnection(),
                ),
            )
            expect(reasonOf(error)).toBe('TRANSACTION_ERROR')
            expect(runner.isTransactionActive()).toBe(false)
            expect(await rolledBackRows()).toBe(0)
        })

        test('execute-combined', async () => {
            const runner = r()
            const result = await runner.executeCombined(
                () => count(),
                () => runner.executeQuery('selectOneColumnManyRows', `select ${col('id')} from rt_probe order by id`, [], queryContextWithoutConnection()),
            )
            expect([result[0], result[1].map(Number)]).toEqual([3, [1, 2, 3]])
        })

        test('connection-configuration', async () => {
            const runner = r()
            if (opts.pool) {
                // Outside a transaction a pool runner has no dedicated connection to configure
                expect(
                    reasonOf(
                        await rejectionOf(
                            runner.executeQuery('executeConnectionConfiguration', dialect.connectionConfiguration, [], queryContextWithoutConnection()),
                        ),
                    ),
                ).toBe('NOT_IN_TRANSACTION')
                await runner.executeBeginTransaction([], queryContextWithoutConnection())
                expect(
                    await runner.executeQuery('executeConnectionConfiguration', dialect.connectionConfiguration, [], queryContextWithoutConnection()),
                ).toBeUndefined()
                await runner.executeCommit([], queryContextWithoutConnection())
            } else {
                expect(
                    await runner.executeQuery('executeConnectionConfiguration', dialect.connectionConfiguration, [], queryContextWithoutConnection()),
                ).toBeUndefined()
            }
        })

        test('schema-modification-script-of-several-statements-runs-whole', async () => {
            // Every statement of the script runs, or the call fails: never only the first one
            const runner = r()
            const { script, cleanup } = dialect.schemaScript
            const removeIt = async () => {
                for (const sql of cleanup) {
                    await runner.executeQuery('executeDatabaseSchemaModification', sql, [], queryContextWithoutConnection()).catch(() => undefined)
                }
            }
            await removeIt()
            try {
                const failure = await runner.executeQuery('executeDatabaseSchemaModification', script, [], queryContextWithoutConnection()).then(
                    () => undefined,
                    (e: unknown) => e,
                )
                const lastTableExists = await runner
                    .executeQuery('selectOneColumnOneRow', 'select count(*) from rt_script_b', [], queryContextWithoutConnection())
                    .then(
                        () => true,
                        () => false,
                    )
                if (opts.schemaScriptRejected) {
                    expect(failure).toBeInstanceOf(Error)
                    expect(lastTableExists).toBe(false)
                } else {
                    expect(failure).toBeUndefined()
                    expect(lastTableExists).toBe(true)
                }
            } finally {
                await removeIt()
            }
        })

        test('promises-and-capabilities', async () => {
            const runner = r()
            expect(await runner.createResolvedPromise(7)).toBe(7)
            const failure = new Error('rejected')
            expect(await rejectionOf(runner.createRejectedPromise(failure))).toBe(failure)
            expect(runner.isMocked).toBe(false)
            expect(typeof runner.lowLevelTransactionManagementSupported).toBe('boolean')
            expect(typeof runner.executeInTransactionCallsBeginAndCommit).toBe('boolean')
            expect(runner.nestedTransactionsSupported).toBe(!!opts.nestedTransactions)
        })

        test('out-params', () => {
            const runner = r()
            const params: any[] = []
            if (dialect.database === 'oracle') {
                expect(addOutParam(runner, params, 'id', 'int', false)).toBe(':0')
                expect(params).toHaveLength(1)
            } else {
                let error: unknown
                try {
                    addOutParam(runner, params, 'id', 'int', false)
                } catch (e) {
                    error = e
                }
                expect(reasonOf(error)).toBe('OUT_PARAMS_NOT_SUPPORTED')
            }
        })

        // ---- concurrent use ----------------------------------------------

        test.skipIf(!!opts.nestedTransactions)('two-transactions-begun-at-once', async () => {
            // A query runner is one connection: a second transaction begun while
            // the first is being begun is refused — by the runner, or by the
            // database when the first BEGIN already reached it.
            const runner = r()
            const results = await Promise.allSettled([
                runner.executeBeginTransaction([], queryContextWithoutConnection()),
                runner.executeBeginTransaction([], queryContextWithoutConnection()),
            ])
            const errors = results.filter((result) => result.status === 'rejected').map((result) => result.reason)
            expect(errors.length).toBeGreaterThan(0)
            for (const error of errors) {
                expect(['NESTED_TRANSACTION_NOT_SUPPORTED', 'FORBIDDEN_CONCURRENT_USAGE'].includes(reasonOf(error)!) || runner.isSqlError(error)).toBe(true)
            }
            while (runner.isTransactionActive()) {
                await runner.executeRollback([], queryContextWithoutConnection()).catch(() => undefined)
            }
            expect(await count()).toBe(3)
        })

        test.skipIf(!opts.pool)('two-queries-at-once-outside-a-transaction', async () => {
            // A pool runner takes a connection per query outside a transaction;
            // two at once on the same runner is a concurrent use it refuses when
            // they overlap (they may not: the first can finish before the second
            // gets its connection).
            const runner = r()
            const results = await Promise.allSettled([count(), count(), count()])
            for (const result of results) {
                if (result.status === 'fulfilled') {
                    expect(result.value).toBe(3)
                } else {
                    expect(reasonOf(result.reason)).toBe('FORBIDDEN_CONCURRENT_USAGE')
                }
            }
            expect(await count()).toBe(3)
            expect(runner.isTransactionActive()).toBe(false)
        })

        // ---- errors ------------------------------------------------------

        test('sql-error-is-recognised', async () => {
            const runner = r()
            const error = await rejectionOf(runner.executeQuery('selectManyRows', `select missing_column from rt_probe`, [], queryContextWithoutConnection()))
            expect(runner.isSqlError(error)).toBe(true)
            expect(typeof runner.getErrorReason(error).reason).toBe('string')
        })

        test('error-classification', async () => {
            const runner = r()
            const sqlError = await rejectionOf(
                runner.executeQuery('selectManyRows', `select missing_column from rt_probe`, [], queryContextWithoutConnection()),
            )
            expect(runner.isSqlError(sqlError)).toBe(true)
            const library = new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, 'probe')
            expect(runner.getErrorReason(library)).toEqual({ reason: 'NOT_IN_TRANSACTION' })
            expect(runner.isSqlError(library)).toBe(true)
            expect(runner.isSqlError(new Error('application'))).toBe(false)
        })

        test('library-error-keeps-its-reason', () => {
            const runner = r()
            const error = new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, 'probe')
            expect(runner.getErrorReason(error)).toEqual({ reason: 'NOT_IN_TRANSACTION' })
            expect(runner.isSqlError(error)).toBe(true)
        })

        // ---- error mapping -----------------------------------------------

        const scenarios = opts.errorScenarios === false ? [] : (ERROR_SCENARIOS[dialect.database] ?? [])
        const sharedDatabase = opts.sharedDatabase ?? dialect.database !== 'sqlite'
        for (const scenario of scenarios) {
            const skip = (!!scenario.serverOnly && !sharedDatabase) || (!!scenario.onlyRunners && !scenario.onlyRunners.includes(opts.label))
            test.skipIf(skip)(
                'error.' + scenario.name,
                async () => {
                    const runner = r()
                    const others: RunnerUnderTest[] = []
                    for (const sql of scenario.setup ?? []) {
                        await runner.executeQuery('executeDatabaseSchemaModification', sql, [], queryContextWithoutConnection())
                    }
                    try {
                        const error = await rejectionOf(
                            scenario.run({
                                runner,
                                async otherSession() {
                                    const other = await opts.create()
                                    others.push(other)
                                    return other.runner
                                },
                            }),
                        )
                        expect(runner.isSqlError(error)).toBe(true)
                        expect(runner.getErrorReason(error)).toMatchObject(scenario.expected)
                    } finally {
                        for (const other of others) {
                            await other.close().catch(() => undefined)
                        }
                        while (runner.isTransactionActive()) {
                            await runner.executeRollback([], queryContextWithoutConnection()).catch(() => undefined)
                        }
                        for (const sql of scenario.cleanup ?? []) {
                            await runner.executeQuery('executeDatabaseSchemaModification', sql, [], queryContextWithoutConnection()).catch(() => undefined)
                        }
                    }
                },
                timeout,
            )
        }

        // The codes the engine raises on demand, on a session of their own: a
        // code that means a broken connection may break it, and then it is replaced
        const raised = opts.errorScenarios === false || !sharedDatabase ? [] : raisedErrors(dialect.database)
        let raiseSession: RunnerUnderTest | undefined
        afterAll(async () => {
            await raiseSession?.close().catch(() => undefined)
            raiseSession = undefined
        }, timeout)
        for (const entry of raised) {
            test(
                'raised.' + entry.number,
                async () => {
                    raiseSession ??= await opts.create()
                    const session = raiseSession
                    const error = await rejectionOf(session.runner.executeQuery('update', entry.sql, [], queryContextWithoutConnection()))
                    try {
                        await session.runner.executeQuery('selectManyRows', 'select 1' + dialect.fromNoTable, [], queryContextWithoutConnection())
                    } catch {
                        raiseSession = undefined
                        await Promise.race([session.close().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 2000))])
                    }
                    expect(session.runner.isSqlError(error)).toBe(true)
                    const code = dialect.database === 'mySql' && DRIVER_NAMED_ERROR_NUMBERS.has(entry.number as number) ? {} : { databaseErrorCode: entry.code }
                    expect(session.runner.getErrorReason(error)).toMatchObject({ ...entry.expected, ...code, databaseErrorNumber: entry.number })
                },
                timeout,
            )
        }

        test.skipIf(opts.errorScenarios === false || !opts.errorFields)(
            'error.driver-error-shape',
            async () => {
                const error = await rejectionOf(r().executeQuery('selectManyRows', 'select rt_err_missing from rt_probe', [], queryContextWithoutConnection()))
                for (const field of opts.errorFields!) {
                    expect({ field, present: !!error && typeof error === 'object' && field in error }).toEqual({ field, present: true })
                }
                for (const [field, expected] of Object.entries(opts.errorFieldValues ?? {})) {
                    const value: unknown = !!error && typeof error === 'object' ? Reflect.get(error, field) : undefined
                    expect({ field, value: expected.startsWith('typeof ') ? `typeof ${typeof value}` : value }).toEqual({ field, value: expected })
                }
            },
            timeout,
        )

        test.skipIf(opts.errorScenarios === false || !opts.clientTimeout)(
            'error.client-timeout',
            async () => {
                const slow = await opts.create('client timeout')
                try {
                    const error = await rejectionOf(slow.runner.executeQuery('update', dialect.sleep!, [], queryContextWithoutConnection()))
                    expect(slow.runner.isSqlError(error)).toBe(true)
                    expect(slow.runner.getErrorReason(error)).toMatchObject({ reason: 'SQL_TIMEOUT', timeoutType: 'statement' })
                } finally {
                    await Promise.race([slow.close().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 2000))])
                }
            },
            timeout,
        )

        const connectionFailures = opts.errorScenarios === false ? {} : (CONNECTION_FAILURES[dialect.database] ?? {})
        for (const [failure, expected] of Object.entries(connectionFailures)) {
            test.skipIf(!sharedDatabase)(
                'error.connection-' + failure.replaceAll(' ', '-'),
                async () => {
                    // The driver may fail while connecting (inside create) or at the first query
                    let failing: RunnerUnderTest | undefined
                    let error: unknown
                    try {
                        failing = await opts.create(failure as RunnerConnectionFailure)
                        await failing.runner.executeQuery('selectManyRows', 'select 1' + dialect.fromNoTable, [], queryContextWithoutConnection())
                    } catch (e) {
                        error = e
                    } finally {
                        // Some drivers never finish ending a connection that failed to open
                        await Promise.race([failing?.close().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 2000))])
                    }
                    expect(error).toBeDefined()
                    // The runner whose connection failed, or a runner of the same class when the driver failed inside create
                    const classifier = failing?.runner ?? r()
                    expect(classifier.isSqlError(error)).toBe(true)
                    expect(classifier.getErrorReason(error)).toMatchObject(expected)
                },
                timeout,
            )
        }

        test.skipIf(opts.errorScenarios === false)(
            'error.query-on-a-closed-connection',
            async () => {
                const closed = await opts.create()
                await closed.close()
                const error = await rejectionOf(
                    closed.runner.executeQuery('selectManyRows', 'select 1' + dialect.fromNoTable, [], queryContextWithoutConnection()),
                )
                expect(closed.runner.isSqlError(error)).toBe(true)
                expect(closed.runner.getErrorReason(error)).toMatchObject({ reason: 'SQL_CONNECTION_ERROR' })
            },
            timeout,
        )
    })
}
