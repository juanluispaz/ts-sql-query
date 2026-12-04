// postgres.js and Bun SQL begin and commit a transaction(fn) by themselves: a wrapper has to show those statements.

import { describe, expect, test } from '../../lib/testRunner.js'
import { LoggingQueryRunner, type QueryType } from '../../../src/exports/v2/index.js'

const isBun = typeof globalThis.Bun !== 'undefined'

describe('A wrapper over Bun SQL', () => {
    test.skipIf(!isBun)('sees-the-begin-and-the-commit-of-a-transaction', async () => {
        const { BunSqlSqliteQueryRunner } = await import('../../../src/exports/v2/sqlite/bun-sql.js')
        const { SqliteConnection } = await import('../../../src/exports/v2/sqlite.js')
        const { SQL } = await import('bun')

        class DBConnection extends SqliteConnection<'DBConnection'> {}
        const log: QueryType[] = []
        const inner = new BunSqlSqliteQueryRunner(new SQL({ adapter: 'sqlite', filename: ':memory:' }))
        const connection = new DBConnection(new LoggingQueryRunner({ onQuery(type) { log.push(type) } }, inner))

        await connection.transaction(async () => {})

        expect(log).toEqual(['beginTransaction', 'commit'])
    })
})
