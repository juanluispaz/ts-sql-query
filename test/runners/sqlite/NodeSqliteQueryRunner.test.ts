// NodeSqliteQueryRunner against an in-memory node:sqlite database (Node's, or
// Bun's implementation under Bun), with the default promises and with
// SynchronousPromise.

import { createRequire } from 'node:module'
import { describe, expect, test } from '../../lib/testRunner.js'
import { SynchronousPromise } from 'synchronous-promise'
import { NodeSqliteQueryRunner } from '#ts-sql-query/sqlite/node-sqlite'
import { isRealDbEnabled } from '../../lib/backends.js'
import { sqliteDialect } from '../lib/dialects.js'
import type { DatabaseSync } from 'node:sqlite'
import { describeRunnerContract, reasonOf, rejectionOf } from '../lib/runnerContract.js'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

// node:sqlite is built into Node 22.5+ (and Bun 1.4+); without it the tests are skipped
function nodeSqliteAvailable(): boolean {
    try {
        createRequire(import.meta.url)('node:sqlite')
        return true
    } catch {
        return false
    }
}

for (const sync of [false, true]) {
    describeRunnerContract({
        label: sync ? 'NodeSqliteQueryRunner (SynchronousPromise)' : 'NodeSqliteQueryRunner',
        severalStatements: 'refused by the library',
        severalStatementsWithParamsWithoutCount: 'refused by the library',
        selectAsAMutation: 'the count before',
        errorScenarios: !sync,
        ...(sync ? {} : { errorFields: ['code', 'errcode', 'errstr'] }),
        dialect: sqliteDialect,
        nativeExecute: async (connection, sql) => connection.exec(sql),
        realEnabled: nodeSqliteAvailable() && isRealDbEnabled('sqlite', 'native', 'newest', sync ? 'node_sqlite-sync' : 'node_sqlite'),
        async create() {
            const { DatabaseSync } = await import('node:sqlite')
            const db = new DatabaseSync(':memory:')
            const runner = sync ? new NodeSqliteQueryRunner(db, { promise: SynchronousPromise }) : new NodeSqliteQueryRunner(db)
            return {
                runner,
                close: async () => {
                    db.close()
                },
            }
        },
    })
}

// A database opened with returnArrays gives each row as an array; the runner reads the rows of its statements as objects
async function returnArraysAvailable(): Promise<boolean> {
    if (!nodeSqliteAvailable()) {
        return false
    }
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(':memory:')
    try {
        return typeof db.prepare('select 1').setReturnArrays === 'function'
    } finally {
        db.close()
    }
}

describe.skipIf(!(await returnArraysAvailable()))('NodeSqliteQueryRunner: the configuration of the database', () => {
    test('the-rows-are-objects-with-return-arrays-on-the-database', async () => {
        const { DatabaseSync } = await import('node:sqlite')
        const db = new DatabaseSync(':memory:', { returnArrays: true })
        try {
            const runner = new NodeSqliteQueryRunner(db)
            expect(await runner.executeQuery('selectOneRow', "select 1 as one, 'text' as some_name", [], queryContextWithoutConnection())).toEqual({
                one: 1,
                some_name: 'text',
            })
            expect(await runner.executeQuery('selectOneColumnOneRow', 'select 2 as two', [], queryContextWithoutConnection())).toBe(2)
            // The database keeps it for its own statements
            expect(db.prepare('select 1 as one').all()).toEqual([[1]])
        } finally {
            db.close()
        }
    })
})

// The node:sqlite of Node before 22.16 has no columns(): nothing says whether an insert written by hand has a returning
describe('NodeSqliteQueryRunner over a node:sqlite without columns()', () => {
    test('the-id-of-an-insert-written-by-hand-is-rejected-before-it-runs', async () => {
        let ran = false
        const statement = {
            run: () => {
                ran = true
                return { changes: 1, lastInsertRowid: 7 }
            },
        }
        const runner = new NodeSqliteQueryRunner({ prepare: () => statement } as unknown as DatabaseSync)
        const error = await rejectionOf(runner.executeQuery('insertReturningLastInsertedId', 'insert into t values (1)', [], queryContextWithoutConnection()))
        expect(reasonOf(error)).toBe('UNSUPPORTED_QUERY')
        expect(ran).toBe(false)
    })
})
