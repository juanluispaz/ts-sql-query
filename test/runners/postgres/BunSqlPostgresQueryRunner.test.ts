// BunSqlPostgresQueryRunner over Bun SQL's postgres adapter. Bun only.

import { isRealDbEnabled } from '../../lib/backends.js'
import { acquireRunnerTestDatabase } from '../../db/postgres/runners.js'
import { postgresDialect } from '../lib/dialects.js'
import { describeRunnerContract } from '../lib/runnerContract.js'
import { describe, expect, test } from '../../lib/testRunner.js'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

const isBun = typeof globalThis.Bun !== 'undefined'

describeRunnerContract({
    label: 'BunSqlPostgresQueryRunner',
    dialect: postgresDialect,
    selectAsAMutation: 'its rows',
    nativeExecute: (connection, sql) => connection.unsafe(sql),
    realEnabled: isBun && isRealDbEnabled('postgres', 'docker', 'newest', 'bun_sql_postgres'),
    errorFields: ['code', 'errno'],
    async create(failure) {
        const { BunSqlPostgresQueryRunner } = await import('#ts-sql-query/postgresql/bun-sql')
        const db = await acquireRunnerTestDatabase(failure)
        const { SQL } = await import('bun')
        const sql = new SQL(db.uri, { max: 2 })
        return {
            runnerClass: BunSqlPostgresQueryRunner,
            runner: new BunSqlPostgresQueryRunner(sql),
            close: async () => {
                await sql.close()
                await db.release()
            },
        }
    },
})

// The query runner over a connection the caller reserved: it runs every statement and transaction on it, and leaves it
// to the caller to release
describeRunnerContract({
    label: 'BunSqlPostgresQueryRunner (reserved connection)',
    errorScenarios: false,
    dialect: postgresDialect,
    selectAsAMutation: 'its rows',
    nativeExecute: (connection, sql) => connection.unsafe(sql),
    realEnabled: isBun && isRealDbEnabled('postgres', 'docker', 'newest', 'bun_sql_postgres'),
    async create(failure) {
        const { BunSqlPostgresQueryRunner } = await import('#ts-sql-query/postgresql/bun-sql')
        const db = await acquireRunnerTestDatabase(failure)
        const { SQL } = await import('bun')
        const sql = new SQL(db.uri, { max: 2 })
        const reserved = await sql.reserve()
        return {
            runnerClass: BunSqlPostgresQueryRunner,
            runner: new BunSqlPostgresQueryRunner(reserved),
            close: async () => {
                await reserved.release()
                await sql.close()
                await db.release()
            },
        }
    },
})

// Bun SQL has no option to deliver a value as its text for one query, and its raw values are binary for some types when
// the query has parameters: the type given to addResultColumn changes nothing of what the runner delivers, a date comes
// as the Date Bun SQL gives (a limit of the driver; the library reads that Date as a plainDate in a query it builds)
describe.skipIf(!(isBun && isRealDbEnabled('postgres', 'docker', 'newest', 'bun_sql_postgres')))(
    'BunSqlPostgresQueryRunner: a column of SQL written by hand',
    () => {
        test('a-date-declared-as-a-plain-date-comes-as-the-date-bun-sql-gives', async () => {
            const { BunSqlPostgresQueryRunner } = await import('#ts-sql-query/postgresql/bun-sql')
            const db = await acquireRunnerTestDatabase()
            const { SQL } = await import('bun')
            const sql = new SQL(db.uri, { max: 1 })
            try {
                const runner = new BunSqlPostgresQueryRunner(sql)
                const context = queryContextWithoutConnection()
                const day = runner.addResultColumn('Day', 'plainDate', context)
                expect(await runner.executeQuery('selectOneRow', `select '2024-01-14'::date as ${day}`, [], context)).toEqual({
                    Day: new Date(Date.UTC(2024, 0, 14)),
                })
            } finally {
                await sql.close()
                await db.release()
            }
        })
    },
)

describe.skipIf(!(isBun && isRealDbEnabled('postgres', 'docker', 'newest', 'bun_sql_postgres')))('BunSqlPostgresQueryRunner: the count of a statement', () => {
    test('several-statements-without-params-give-the-count-of-the-last', async () => {
        // Bun SQL gives the result of each statement, each with its count, and none for all of them
        const { BunSqlPostgresQueryRunner } = await import('#ts-sql-query/postgresql/bun-sql')
        const db = await acquireRunnerTestDatabase()
        const { SQL } = await import('bun')
        const sql = new SQL(db.uri, { max: 1 })
        try {
            const runner = new BunSqlPostgresQueryRunner(sql)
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
            await sql.close()
            await db.release()
        }
    })
})
