// A transaction whose function rejects or throws a falsy value (`Promise.reject()`, `throw undefined`, `null`, `0`,
// `''`), and a commit or a rollback the runner rejects with one, reject with that value: the error isn't swallowed into a resolved
// `undefined`. With the global Promise and with SynchronousPromise, the one of the `-sync` SQLite runners, and with and
// without a function registered after the next rollback. When that function fails, its error carries the falsy value as
// its `transactionError`.

import { SynchronousPromise } from 'synchronous-promise'
import { describe, expect, test } from '../../lib/testRunner.js'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import { MockQueryRunner, TsSqlQueryExecutionError, type PromiseProvider } from '#ts-sql-query'
import { ofDatabase } from '../../lib/ofDatabase.js'

class DBConnection extends SqliteConnection<'DBConnection'> {}

function connectionOf(
    promise: PromiseProvider,
    statements: string[],
    failing?: { readonly statement: 'commit' | 'rollback'; readonly value: unknown },
): DBConnection {
    return new DBConnection(
        ofDatabase(
            new MockQueryRunner(
                (type) => {
                    statements.push(type)
                    if (failing && type === failing.statement) {
                        throw failing.value
                    }
                    return undefined
                },
                { promise },
            ),
            'sqlite',
        ),
    )
}

/** What the promise rejects with, boxed so a falsy rejection is told apart from a resolution */
function settlementOf(promise: Promise<unknown>): Promise<{ readonly rejected: boolean; readonly value: unknown }> {
    return promise.then(
        (value) => ({ rejected: false, value }),
        (value: unknown) => ({ rejected: true, value }),
    )
}

const providers: Array<[string, PromiseProvider]> = [
    ['Promise', Promise],
    ['SynchronousPromise', SynchronousPromise],
]
const falsyValues: Array<[string, unknown]> = [
    ['undefined', undefined],
    ['null', null],
    ['0', 0],
    ['an empty string', ''],
]

for (const [name, promise] of providers) {
    for (const [valueName, value] of falsyValues) {
        describe(`a falsy rejection (${valueName}) with ${name}`, () => {
            test('a transaction whose function rejects with it rejects with it after the rollback', async () => {
                const statements: string[] = []
                const conn = connectionOf(promise, statements)
                const settlement = await settlementOf(conn.transaction(() => promise.reject(value)))
                expect(settlement).toEqual({ rejected: true, value })
                expect(statements).toEqual(['beginTransaction', 'rollback'])
                expect(conn.isTransactionActive()).toBe(false)
            })

            test('a transaction whose function throws it rejects with it after the rollback', async () => {
                const statements: string[] = []
                const conn = connectionOf(promise, statements)
                const settlement = await settlementOf(
                    conn.transaction(() => {
                        throw value
                    }),
                )
                expect(settlement).toEqual({ rejected: true, value })
                expect(statements).toEqual(['beginTransaction', 'rollback'])
                expect(conn.isTransactionActive()).toBe(false)
            })

            test('a transaction whose function rejects with it runs the functions after the rollback and rejects with it', async () => {
                const statements: string[] = []
                const conn = connectionOf(promise, statements)
                const settlement = await settlementOf(
                    conn.transaction(() => {
                        conn.executeAfterNextRollback(() => {
                            statements.push('after rollback')
                        })
                        return promise.reject(value)
                    }),
                )
                expect(settlement).toEqual({ rejected: true, value })
                expect(statements).toEqual(['beginTransaction', 'rollback', 'after rollback'])
            })

            test('a rollback the runner rejects with it rejects with it', async () => {
                const statements: string[] = []
                const conn = connectionOf(promise, statements, { statement: 'rollback', value })
                await conn.beginTransaction()
                const settlement = await settlementOf(conn.rollback())
                expect(settlement).toEqual({ rejected: true, value })
                expect(statements).toEqual(['beginTransaction', 'rollback'])
            })

            test('a rollback the runner rejects with it runs the functions after the rollback and rejects with it', async () => {
                const statements: string[] = []
                const conn = connectionOf(promise, statements, { statement: 'rollback', value })
                await conn.beginTransaction()
                conn.executeAfterNextRollback(() => {
                    statements.push('after rollback')
                })
                const settlement = await settlementOf(conn.rollback())
                expect(settlement).toEqual({ rejected: true, value })
                expect(statements).toEqual(['beginTransaction', 'rollback', 'after rollback'])
            })

            test('a rollback the runner rejects with it, with a function after the rollback that fails, gives its error with it as the transaction error', async () => {
                const statements: string[] = []
                const conn = connectionOf(promise, statements, { statement: 'rollback', value })
                await conn.beginTransaction()
                const failure = new Error('after rollback')
                conn.executeAfterNextRollback(() => {
                    throw failure
                })
                const settlement = await settlementOf(conn.rollback())
                expect(settlement.rejected).toBe(true)
                const error = settlement.value
                expect(error).toBeInstanceOf(TsSqlQueryExecutionError)
                if (!(error instanceof TsSqlQueryExecutionError)) {
                    return
                }
                expect(error.errorReason.reason).toBe('ERROR_EXECUTING_DEFERRED_IN_TRANSACTION')
                expect(error.cause).toBe(failure)
                expect(Object.hasOwn(error, 'transactionError')).toBe(true)
                expect(error.transactionError).toBe(value)
            })

            test('a transaction whose commit the runner rejects with it rejects with it', async () => {
                const statements: string[] = []
                const conn = connectionOf(promise, statements, { statement: 'commit', value })
                const settlement = await settlementOf(conn.transaction(() => promise.resolve(1)))
                expect(settlement).toEqual({ rejected: true, value })
                expect(statements).toEqual(['beginTransaction', 'commit', 'rollback'])
                expect(conn.isTransactionActive()).toBe(false)
            })

            test('a commit the runner rejects with it rejects with it and leaves the transaction open', async () => {
                const statements: string[] = []
                const conn = connectionOf(promise, statements, { statement: 'commit', value })
                await conn.beginTransaction()
                const settlement = await settlementOf(conn.commit())
                expect(settlement).toEqual({ rejected: true, value })
                expect(statements).toEqual(['beginTransaction', 'commit'])
                expect(conn.isTransactionActive()).toBe(true)
            })
        })
    }
}
