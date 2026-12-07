// The query runners of Bun SQL give a connection they reserved back to the pool with release(), whose types say it
// returns a Promise<void>. Bun resolves it every time, right away: these tests don't reproduce a known failure, they pin
// that the runner handles the promise the driver types, as the pool runners handle the one of mariadb and oracledb.
// When it rejects, what ran on the connection keeps its outcome and no rejection is left unhandled.

import { afterEach, beforeEach, describe, expect, test } from '../../lib/testRunner.js'
import type { SQL } from 'bun'
import { BunSqlPostgresQueryRunner } from '#ts-sql-query/postgresql/bun-sql'

const releaseFailure = new Error('the connection could not be given back')

/** A connection of Bun SQL reserved from the pool that answers every statement and whose release() rejects */
function reservedConnection(): object {
    return {
        unsafe: (query: string) => Promise.resolve(Object.assign([{ value: 1 }], { count: 1, command: query.startsWith('commit') ? 'COMMIT' : 'SELECT' })),
        release: () => Promise.reject(releaseFailure),
    }
}

/** A pool of Bun SQL whose reserved connections reject their release */
function pool(): SQL {
    return {
        options: { adapter: 'postgres' },
        unsafe: () => Promise.resolve(Object.assign([{ value: 1 }], { count: 1, command: 'SELECT' })),
        reserve: () => Promise.resolve(reservedConnection()),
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
    const settled = () => new Promise(resolve => setTimeout(resolve, 20))

    test('BunSqlPostgresQueryRunner/execute-on-a-connection-whose-release-rejects-keeps-its-result', async () => {
        const runner = new BunSqlPostgresQueryRunner(pool())
        const rows = await runner.execute(connection => (connection as { unsafe(query: string): Promise<unknown> }).unsafe('select 1 as value'))
        await settled()
        expect(rows).toEqual([{ value: 1 }])
        expect(unhandled).toEqual([])
    })

    test('BunSqlPostgresQueryRunner/a-commit-whose-connection-release-rejects-ends-the-transaction', async () => {
        const runner = new BunSqlPostgresQueryRunner(pool())
        await runner.executeBeginTransaction()
        await runner.executeCommit()
        await settled()
        expect(runner.isTransactionActive()).toBe(false)
        expect(unhandled).toEqual([])
    })
})
