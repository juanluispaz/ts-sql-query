// The query runners of Bun SQL give a connection they reserved back to the pool with release(), which returns a promise.
// When it rejects, what ran on the connection has already ended: its result stays, and the failure is not left as a
// rejection nobody handles, which Node.js and Bun treat as fatal.

import { afterEach, beforeEach, describe, expect, test } from '../../lib/testRunner.js'
import type { SQL } from 'bun'
import { BunSqlPostgresQueryRunner } from '#ts-sql-query/postgresql/bun-sql'
import { BunSqlMySqlQueryRunner } from '#ts-sql-query/mysql/bun-sql'

const releaseFailure = new Error('the connection could not be given back')

/** A connection of Bun SQL reserved from the pool that answers every statement and fails when it is released */
function reservedConnection(command: string): object {
    const reserved = {
        unsafe: (query: string) => Promise.resolve(Object.assign([{ value: 1 }], { count: 1, command: query.startsWith('commit') ? 'COMMIT' : command })),
        begin: (...args: unknown[]) => (args[args.length - 1] as (transaction: unknown) => Promise<unknown>)(reserved),
        release: () => Promise.reject(releaseFailure),
    }
    return reserved
}

/** A pool of Bun SQL whose reserved connections fail when they are released */
function pool(adapter: 'postgres' | 'mysql', command: string): SQL {
    return {
        options: { adapter, foundRows: true },
        unsafe: () => Promise.resolve(Object.assign([{ value: 1 }], { count: 1, command })),
        reserve: () => Promise.resolve(reservedConnection(command)),
    } as unknown as SQL
}

describe('ReservedReleaseFailure', () => {
    let unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => { unhandled.push(reason) }
    beforeEach(() => {
        unhandled = []
        process.on('unhandledRejection', onUnhandled)
    })
    afterEach(() => {
        process.off('unhandledRejection', onUnhandled)
    })

    test('BunSqlPostgresQueryRunner/execute-on-a-connection-that-fails-to-go-back-keeps-its-result', async () => {
        const runner = new BunSqlPostgresQueryRunner(pool('postgres', 'SELECT'))
        const rows = await runner.execute(connection => (connection as { unsafe(query: string): Promise<unknown> }).unsafe('select 1 as value'))
        await new Promise(resolve => setTimeout(resolve, 20))
        expect(rows).toEqual([{ value: 1 }])
        expect(unhandled).toEqual([])
    })

    test('BunSqlPostgresQueryRunner/a-commit-whose-connection-fails-to-go-back-leaves-no-unhandled-rejection', async () => {
        const runner = new BunSqlPostgresQueryRunner(pool('postgres', 'SELECT'))
        await runner.executeBeginTransaction()
        await runner.executeCommit()
        await new Promise(resolve => setTimeout(resolve, 20))
        expect(runner.isTransactionActive()).toBe(false)
        expect(unhandled).toEqual([])
    })

    test('BunSqlMySqlQueryRunner/a-transaction-with-isolation-level-whose-connection-fails-to-go-back-leaves-no-unhandled-rejection', async () => {
        const runner = new BunSqlMySqlQueryRunner(pool('mysql', 'SELECT'))
        const result = await runner.executeInTransaction(() => Promise.resolve('done'), runner, ['serializable'])
        await new Promise(resolve => setTimeout(resolve, 20))
        expect(result).toBe('done')
        expect(unhandled).toEqual([])
    })
})
