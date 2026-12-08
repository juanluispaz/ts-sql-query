// PostgresQueryRunner over postgres.js.

import postgres from 'postgres'
import { PostgresQueryRunner } from '#ts-sql-query/postgresql/postgres'
import { isRealDbEnabled } from '../../lib/backends.js'
import { acquireRunnerTestDatabase } from '../../db/postgres/runners.js'
import { postgresDialect } from '../lib/dialects.js'
import { describeRunnerContract } from '../lib/runnerContract.js'
import { describe, expect, test } from '../../lib/testRunner.js'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

describeRunnerContract({
    label: 'PostgresQueryRunner',
    dialect: postgresDialect,
    selectAsAMutation: 'its rows',
    nativeExecute: (connection, sql) => connection.unsafe(sql),
    runnerClass: PostgresQueryRunner,
    realEnabled: isRealDbEnabled('postgres', 'docker', 'newest', 'postgres'),
    errorFields: ['code', 'severity'],
    clientTimeout: true,
    async create(failure) {
        const db = await acquireRunnerTestDatabase(failure)
        // query_timeout is in seconds: postgres.js cancels the query and rejects with QUERY_TIMEOUT
        const sql = postgres(db.uri, { max: 2, onnotice: () => {}, ...(failure === 'client timeout' ? { query_timeout: 0.3 } : {}) })
        return {
            runner: new PostgresQueryRunner(sql),
            close: async () => {
                await sql.end()
                await db.release()
            },
        }
    },
})

// The query runner over a connection the caller reserved: it runs every statement and transaction on it, and leaves it
// to the caller to release
describeRunnerContract({
    label: 'PostgresQueryRunner (reserved connection)',
    errorScenarios: false,
    dialect: postgresDialect,
    selectAsAMutation: 'its rows',
    nativeExecute: (connection, sql) => connection.unsafe(sql),
    runnerClass: PostgresQueryRunner,
    realEnabled: isRealDbEnabled('postgres', 'docker', 'newest', 'postgres'),
    async create(failure) {
        const db = await acquireRunnerTestDatabase(failure)
        const sql = postgres(db.uri, { max: 2, onnotice: () => {} })
        const reserved = await sql.reserve()
        return {
            runner: new PostgresQueryRunner(reserved),
            close: async () => {
                reserved.release()
                await sql.end()
                await db.release()
            },
        }
    },
})

// The errors of postgres.js that depend on how its client is created
describe.skipIf(!isRealDbEnabled('postgres', 'docker', 'newest', 'postgres'))('PostgresQueryRunner (errors of the client options)', () => {
    async function errorOf(promise: Promise<unknown>): Promise<unknown> {
        return promise.then(
            () => {
                throw new Error('Expected a rejection')
            },
            (error: unknown) => error,
        )
    }

    test('error.waited-longer-than-queue-timeout-for-a-connection', async () => {
        const db = await acquireRunnerTestDatabase()
        const sql = postgres(db.uri, { max: 1, queue_timeout: 0.3, onnotice: () => {} })
        // The only connection of the pool is taken
        const reserved = await sql.reserve()
        try {
            const runner = new PostgresQueryRunner(sql)
            const error = await errorOf(runner.executeQuery('selectManyRows', 'select 1', [], queryContextWithoutConnection()))
            expect(runner.isSqlError(error)).toBe(true)
            expect(runner.getErrorReason(error)).toMatchObject({ reason: 'SQL_TIMEOUT', timeoutType: 'connection', databaseErrorCode: 'QUEUE_TIMEOUT' })
        } finally {
            reserved.release()
            await sql.end()
            await db.release()
        }
    }, 30_000)

    test('error.nul-character-in-a-connection-parameter', async () => {
        const db = await acquireRunnerTestDatabase()
        const sql = postgres(db.uri, { max: 1, connection: { application_name: 'rt\0err' }, onnotice: () => {} })
        try {
            const runner = new PostgresQueryRunner(sql)
            const error = await errorOf(runner.executeQuery('selectManyRows', 'select 1', [], queryContextWithoutConnection()))
            expect(runner.isSqlError(error)).toBe(true)
            expect(runner.getErrorReason(error)).toMatchObject({
                reason: 'SQL_CONNECTION_ERROR',
                errorType: 'invalid connection configuration',
                databaseErrorCode: 'NUL_CHARACTER',
            })
        } finally {
            await Promise.race([sql.end().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 2000))])
            await db.release()
        }
    }, 30_000)

    test('error.query-timeout-carries-the-cancel', async () => {
        const db = await acquireRunnerTestDatabase('client timeout')
        const sql = postgres(db.uri, { max: 1, query_timeout: 0.3, onnotice: () => {} })
        try {
            const runner = new PostgresQueryRunner(sql)
            const error = await errorOf(runner.executeQuery('selectManyRows', 'select pg_sleep(2)', [], queryContextWithoutConnection()))
            expect(runner.getErrorReason(error)).toMatchObject({ reason: 'SQL_TIMEOUT', timeoutType: 'statement', databaseErrorCode: 'QUERY_TIMEOUT' })
            // The cancel of the query, answered by the server
            expect((error as { cause?: { code?: unknown } }).cause?.code).toBe('57014')
        } finally {
            await sql.end()
            await db.release()
        }
    }, 30_000)
})

describe.skipIf(!isRealDbEnabled('postgres', 'docker', 'newest', 'postgres'))('PostgresQueryRunner: a column of SQL written by hand', () => {
    test('a-date-declared-as-a-plain-date-comes-as-its-text', async () => {
        // Without a type it comes as the Date postgres.js gives; declared with addResultColumn as a plainDate, as the
        // library reads that column in a query it builds: its text
        const db = await acquireRunnerTestDatabase()
        const sql = postgres(db.uri, { max: 1 })
        try {
            const runner = new PostgresQueryRunner(sql)
            expect(await runner.executeQuery('selectOneRow', `select '2024-01-14'::date as "Day"`, [], queryContextWithoutConnection())).toEqual({
                Day: new Date(Date.UTC(2024, 0, 14)),
            })
            const context = queryContextWithoutConnection()
            const day = runner.addResultColumn('Day', 'plainDate', context)
            expect(await runner.executeQuery('selectOneRow', `select '2024-01-14'::date as ${day}`, [], context)).toEqual({ Day: '2024-01-14' })
        } finally {
            await sql.end()
            await db.release()
        }
    })
})

describe.skipIf(!isRealDbEnabled('postgres', 'docker', 'newest', 'postgres'))('PostgresQueryRunner: the count of a statement', () => {
    test('a-statement-without-a-count-changed-no-rows', async () => {
        // postgres.js gives a count of null for a statement whose command tag has no number (a create table), as pg
        // gives a rowCount of null: both are 0 rows changed
        const db = await acquireRunnerTestDatabase()
        const sql = postgres(db.uri, { max: 1, onnotice: () => {} })
        try {
            const runner = new PostgresQueryRunner(sql)
            expect(await runner.executeQuery('update', 'create temporary table runner_count_probe (a int)', [], queryContextWithoutConnection())).toBe(0)
        } finally {
            await sql.end()
            await db.release()
        }
    })

    test('several-statements-without-params-give-the-count-of-the-last', async () => {
        // postgres.js gives the result of each statement, each with its count, and none for all of them
        const db = await acquireRunnerTestDatabase()
        const sql = postgres(db.uri, { max: 1, onnotice: () => {} })
        try {
            const runner = new PostgresQueryRunner(sql)
            await runner.executeQuery(
                'executeDatabaseSchemaModification',
                'create temporary table runner_count_several (a int)',
                [],
                queryContextWithoutConnection(),
            )
            await runner.executeQuery('insert', 'insert into runner_count_several values (1), (2), (3)', [], queryContextWithoutConnection())
            const changed = await runner.executeQuery(
                'update',
                'update runner_count_several set a = a + 10 where a < 3; update runner_count_several set a = a where a > 10 or a = 3',
                [],
                queryContextWithoutConnection(),
            )
            expect(changed).toBe(3)
        } finally {
            await sql.end()
            await db.release()
        }
    })
})
