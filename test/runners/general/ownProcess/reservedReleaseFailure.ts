// The process of ReservedReleaseFailure.test.ts: it listens to the unhandled rejections of its own process, runs the
// cases on a runner of Bun SQL whose reserved connections reject their release(), and prints, for each case, what it
// gave and the rejections nobody handled.

import type { SQL } from 'bun'
import { BunSqlMySqlQueryRunner } from '#ts-sql-query/mysql/bun-sql'
import { BunSqlPostgresQueryRunner } from '#ts-sql-query/postgresql/bun-sql'
import { printResult } from '../../../lib/ownProcess.js'
import { queryContextWithoutConnection } from '../../../lib/queryContextWithoutConnection.js'

const releaseFailure = new Error('the connection could not be given back')

/** A connection of Bun SQL reserved from the pool that answers every statement and whose release() rejects */
function reservedConnection(): object {
    return {
        unsafe: (query: string) => Promise.resolve(Object.assign([{ value: 1 }], { count: 1, command: query.startsWith('commit') ? 'COMMIT' : 'SELECT' })),
        begin: (callback: (transaction: object) => Promise<unknown>) => callback(reservedConnection()),
        release: () => Promise.reject(releaseFailure),
    }
}

/** A pool of Bun SQL of the adapter given whose reserved connections reject their release */
function pool(adapter: 'postgres' | 'mysql' = 'postgres'): SQL {
    return {
        options: { adapter, foundRows: true },
        unsafe: () => Promise.resolve(Object.assign([{ value: 1 }], { count: 1, command: 'SELECT' })),
        reserve: () => Promise.resolve(reservedConnection()),
    } as unknown as SQL
}

let unhandled: string[] = []
process.on('unhandledRejection', (reason: unknown) => {
    unhandled.push(reason instanceof Error ? reason.message : String(reason))
})
const settled = () => new Promise((resolve) => setTimeout(resolve, 20))

const result: Record<string, { value?: unknown; unhandled: string[] }> = {}

// The listener sees a rejection left unhandled
const leftUnhandled = Promise.reject(new Error('left unhandled'))
await settled()
leftUnhandled.catch(() => undefined)
result['control'] = { unhandled }

unhandled = []
const executed = new BunSqlPostgresQueryRunner(pool())
const rows = await executed.execute((connection) => (connection as { unsafe(query: string): Promise<unknown> }).unsafe('select 1 as value'))
await settled()
result['execute'] = { value: rows, unhandled }

unhandled = []
const committed = new BunSqlPostgresQueryRunner(pool())
await committed.executeBeginTransaction([], queryContextWithoutConnection())
await committed.executeCommit([], queryContextWithoutConnection())
await settled()
result['commit'] = { value: committed.isTransactionActive(), unhandled }

// A transaction with an isolation level on MySQL sets the level and begins on a connection it reserves itself
unhandled = []
const isolated = new BunSqlMySqlQueryRunner(pool('mysql'))
const inTransaction = await isolated.executeInTransaction(() => Promise.resolve('done'), isolated, ['serializable'], queryContextWithoutConnection())
await settled()
result['isolation-level'] = { value: inTransaction, unhandled }

printResult(result)
