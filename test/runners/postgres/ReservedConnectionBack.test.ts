// The query runners of postgres.js and Bun SQL over a pool of one connection give the connection they reserved back.
// PostgreSQL answers the commit of a transaction with a failed statement with ROLLBACK: the rollback that follows sends
// nothing and gives the connection back.

import postgres from 'postgres'
import { PostgresQueryRunner } from '#ts-sql-query/postgresql/postgres'
import { TsSqlError, type QueryRunner } from '#ts-sql-query'
import { isRealDbEnabled } from '../../lib/backends.js'
import { expect } from '../../lib/testRunner.js'
import { acquireRunnerTestDatabase } from '../../db/postgres/runners.js'
import { describeReservedConnectionBack } from '../lib/reservedConnectionBack.js'
import { rejectionOf } from '../lib/runnerContract.js'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

const isBun = typeof globalThis.Bun !== 'undefined'

async function rollBackInTheDatabase(runner: QueryRunner): Promise<void> {
    const failed = await rejectionOf(runner.executeQuery('selectOneColumnOneRow', 'select 1 / 0', [], queryContextWithoutConnection()))
    expect(failed).toBeInstanceOf(Error)
    const commitError = await rejectionOf(runner.executeCommit([], queryContextWithoutConnection()))
    expect(commitError instanceof TsSqlError && commitError.errorReason).toEqual({
        reason: 'TRANSACTION_ERROR',
        transactionErrorType: 'transaction rolled back',
    })
    expect(runner.isTransactionActive()).toBe(true)
}

describeReservedConnectionBack({
    label: 'PostgresQueryRunner',
    realEnabled: isRealDbEnabled('postgres', 'docker', 'newest', 'postgres'),
    async create() {
        const db = await acquireRunnerTestDatabase()
        const sql = postgres(db.uri, { max: 1, onnotice: () => {} })
        const runner = new PostgresQueryRunner(sql)
        return {
            runner,
            rollBackInTheDatabase: () => rollBackInTheDatabase(runner),
            close: async () => {
                await sql.end()
                await db.release()
            },
        }
    },
})

describeReservedConnectionBack({
    label: 'BunSqlPostgresQueryRunner',
    realEnabled: isBun && isRealDbEnabled('postgres', 'docker', 'newest', 'bun_sql_postgres'),
    async create() {
        const { BunSqlPostgresQueryRunner } = await import('#ts-sql-query/postgresql/bun-sql')
        const db = await acquireRunnerTestDatabase()
        const { SQL } = await import('bun')
        const sql = new SQL(db.uri, { max: 1 })
        const runner = new BunSqlPostgresQueryRunner(sql)
        return {
            runner,
            rollBackInTheDatabase: () => rollBackInTheDatabase(runner),
            close: async () => {
                await sql.close()
                await db.release()
            },
        }
    },
})
