// The query runners of Bun SQL and postgres.js give a connection they reserved back to the pool with release(): Bun SQL
// returns a promise, postgres.js nothing. When it fails (a rejection, of a promise or of any thenable, or an exception
// thrown by release() itself), what ran on the connection has already ended: its result stays, the commit or the
// rollback ends as it did, and the failure is not left as a rejection nobody handles, which Node.js and Bun treat as
// fatal. The failure is ignored, as the pool runners ignore a failure to give a connection back.

import { afterEach, beforeEach, describe, expect, test } from '../../lib/testRunner.js'
import type { SQL } from 'bun'
import { BunSqlPostgresQueryRunner } from '#ts-sql-query/postgresql/bun-sql'
import { BunSqlMySqlQueryRunner } from '#ts-sql-query/mysql/bun-sql'

const releaseFailure = new Error('the connection could not be given back')

/** How release() fails */
type ReleaseFailure = 'rejected promise' | 'thrown' | 'rejected thenable'

const RELEASE_FAILURES: readonly ReleaseFailure[] = ['rejected promise', 'thrown', 'rejected thenable']

function failingRelease(failure: ReleaseFailure): unknown {
    switch (failure) {
        case 'rejected promise':
            return Promise.reject(releaseFailure)
        case 'thrown':
            throw releaseFailure
        case 'rejected thenable':
            // Not a Promise of the runtime: a thenable of another implementation
            return { then: (_resolve: unknown, reject: (error: unknown) => void) => { reject(releaseFailure) } }
    }
}

/**
 * A connection of Bun SQL reserved from the pool that answers every statement (but one that starts with 'fail', which
 * rejects) and fails when it is released
 */
function reservedConnection(command: string, failure: ReleaseFailure): object {
    const reserved = {
        unsafe: (query: string) => query.startsWith('fail')
            ? Promise.reject(new Error('the statement failed'))
            : Promise.resolve(Object.assign([{ value: 1 }], { count: 1, command: query.startsWith('commit') ? 'COMMIT' : query.startsWith('rollback') ? 'ROLLBACK' : command })),
        begin: (...args: unknown[]) => (args[args.length - 1] as (transaction: unknown) => Promise<unknown>)(reserved),
        release: () => failingRelease(failure),
    }
    return reserved
}

/** A pool of Bun SQL whose reserved connections fail when they are released */
function pool(adapter: 'postgres' | 'mysql', command: string, failure: ReleaseFailure): SQL {
    return {
        options: { adapter, foundRows: true },
        unsafe: () => Promise.resolve(Object.assign([{ value: 1 }], { count: 1, command })),
        reserve: () => Promise.resolve(reservedConnection(command, failure)),
    } as unknown as SQL
}

/** A runner for which the database rolls the transaction back by itself when a statement of it fails */
class RolledBackByTheDatabaseRunner extends BunSqlPostgresQueryRunner {
    protected override isTransactionOpenInTheDatabase(_error: unknown): boolean {
        return false
    }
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

    for (const failure of RELEASE_FAILURES) {
        const when = failure.replaceAll(' ', '-')

        test(`BunSqlPostgresQueryRunner/execute-on-a-connection-whose-release-fails-keeps-its-result/${when}`, async () => {
            const runner = new BunSqlPostgresQueryRunner(pool('postgres', 'SELECT', failure))
            const rows = await runner.execute(connection => (connection as { unsafe(query: string): Promise<unknown> }).unsafe('select 1 as value'))
            await settled()
            expect(rows).toEqual([{ value: 1 }])
            expect(unhandled).toEqual([])
        })

        test(`BunSqlPostgresQueryRunner/a-commit-whose-connection-release-fails-ends-the-transaction/${when}`, async () => {
            const runner = new BunSqlPostgresQueryRunner(pool('postgres', 'SELECT', failure))
            await runner.executeBeginTransaction()
            await runner.executeCommit()
            await settled()
            expect(runner.isTransactionActive()).toBe(false)
            expect(unhandled).toEqual([])
        })

        test(`BunSqlPostgresQueryRunner/a-rollback-whose-connection-release-fails-ends-the-transaction/${when}`, async () => {
            const runner = new BunSqlPostgresQueryRunner(pool('postgres', 'SELECT', failure))
            await runner.executeBeginTransaction()
            await runner.executeRollback()
            await settled()
            expect(runner.isTransactionActive()).toBe(false)
            expect(unhandled).toEqual([])
        })

        test(`BunSqlPostgresQueryRunner/a-rollback-the-database-already-did-whose-connection-release-fails-ends-the-transaction/${when}`, async () => {
            const runner = new RolledBackByTheDatabaseRunner(pool('postgres', 'SELECT', failure))
            await runner.executeBeginTransaction()
            const statementError = await runner.executeQuery('selectManyRows', 'fail', []).then(() => undefined, (error: unknown) => error)
            expect((statementError as Error).message).toBe('the statement failed')
            await runner.executeRollback()
            await settled()
            expect(runner.isTransactionActive()).toBe(false)
            expect(runner.lowLevelTransaction).toBe(undefined)
            expect(unhandled).toEqual([])
        })

        test(`BunSqlMySqlQueryRunner/a-transaction-with-isolation-level-whose-connection-release-fails-keeps-its-result/${when}`, async () => {
            const runner = new BunSqlMySqlQueryRunner(pool('mysql', 'SELECT', failure))
            const result = await runner.executeInTransaction(() => Promise.resolve('done'), runner, ['serializable'])
            await settled()
            expect(result).toBe('done')
            expect(unhandled).toEqual([])
        })
    }
})
