// BetterSqlite3QueryRunner against an in-memory better-sqlite3 database, with
// the default promises and with SynchronousPromise.

import Database from 'better-sqlite3'
import { SynchronousPromise } from 'synchronous-promise'
import { BetterSqlite3QueryRunner, type BetterSqlite3QueryRunnerConfig } from '#ts-sql-query/sqlite/better-sqlite3'
import type { NodeSqliteQueryRunnerConfig } from '#ts-sql-query/sqlite/node-sqlite'
import type { PromiseProvider } from '#ts-sql-query'
import { assertType, type Exact } from '../../lib/assertType.js'
import { describe, test } from '../../lib/testRunner.js'
import { isRealDbEnabled } from '../../lib/backends.js'
import { sqliteDialect } from '../lib/dialects.js'
import { describeRunnerContract } from '../lib/runnerContract.js'

for (const sync of [false, true]) {
    describeRunnerContract({
        label: sync ? 'BetterSqlite3QueryRunner (SynchronousPromise)' : 'BetterSqlite3QueryRunner',
        severalStatements: 'refused by the library',
        severalStatementsWithParamsWithoutCount: 'refused by the library',
        selectAsAMutation: 'zero',
        errorScenarios: !sync,
        ...(sync ? {} : { errorFields: ['code'] }),
        dialect: sqliteDialect,
        nativeExecute: async (connection, sql) => connection.exec(sql),
        runnerClass: BetterSqlite3QueryRunner,
        realEnabled: isRealDbEnabled('sqlite', 'native', 'newest', sync ? 'better-sqlite3-sync' : 'better-sqlite3'),
        async create() {
            const db = new Database(':memory:')
            const runner = sync ? new BetterSqlite3QueryRunner(db, { promise: SynchronousPromise }) : new BetterSqlite3QueryRunner(db)
            return {
                runner,
                close: async () => {
                    db.close()
                },
            }
        },
    })
}

// The options are the ones every query runner of a synchronous SQLite driver has
describe('BetterSqlite3QueryRunnerConfig', () => {
    test('has-the-options-of-the-sqlite-query-runners', () => {
        assertType<Exact<BetterSqlite3QueryRunnerConfig, NodeSqliteQueryRunnerConfig>>()
        assertType<Exact<BetterSqlite3QueryRunnerConfig, { promise?: PromiseProvider | undefined; forUseInTransaction?: boolean | undefined }>>()
    })
})
