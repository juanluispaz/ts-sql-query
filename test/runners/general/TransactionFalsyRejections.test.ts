// A transaction whose function rejects or throws a falsy value (`Promise.reject()`, `throw undefined`, `null`, `0`,
// `''`), and a commit or a rollback the runner rejects with one, reject with that value: the error isn't swallowed into a resolved
// `undefined`. With the global Promise and with SynchronousPromise, the one of the `-sync` SQLite runners, and with and
// without a function registered after the next rollback.

import { SynchronousPromise } from 'synchronous-promise'
import { describe, expect, test } from '../../lib/testRunner.js'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import { MockQueryRunner, type PromiseProvider } from '#ts-sql-query'

class DBConnection extends SqliteConnection<'DBConnection'> {}

function connectionOf(
    promise: PromiseProvider,
    statements: string[],
    failing?: { readonly statement: 'commit' | 'rollback'; readonly value: unknown },
): DBConnection {
    return new DBConnection(
        new MockQueryRunner(
            (type) => {
                statements.push(type)
                if (failing && type === failing.statement) {
                    throw failing.value
                }
                return undefined
            },
            { database: 'sqlite', promise },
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
