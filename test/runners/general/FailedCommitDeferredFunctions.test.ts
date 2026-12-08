// A commit the database rejects leaves the transaction open: the functions of executeBeforeNextCommit already ran in it,
// so registering another one is rejected with a message that says so, a second commit doesn't run them again, and the
// next transaction starts with its lists empty. With the global Promise and with SynchronousPromise, and with functions
// before the commit that return nothing and that return a promise.

import { SynchronousPromise } from 'synchronous-promise'
import { describe, expect, test } from '../../lib/testRunner.js'
import { reasonOf, rejectionOf } from '../lib/runnerContract.js'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import { MockQueryRunner, type PromiseProvider, TsSqlProcessingError } from '#ts-sql-query'
import { ofDatabase } from '../../lib/ofDatabase.js'

class DBConnection extends SqliteConnection<'DBConnection'> {}

const AFTER_REJECTED_COMMIT =
    'You cannot call executeBeforeNextCommit after a commit the database rejected: the functions before the next commit already ran in it, and the transaction is still open'
const INSIDE_BEFORE_COMMIT = 'You cannot call executeBeforeNextCommit inside an executeBeforeNextCommit'

function connectionRejectingFirstCommit(promise: PromiseProvider, statements: string[]): DBConnection {
    let commits = 0
    return new DBConnection(
        ofDatabase(
            new MockQueryRunner(
                (type) => {
                    statements.push(type)
                    if (type === 'commit' && commits++ === 0) {
                        throw new TsSqlProcessingError({ reason: 'UNSUPPORTED_QUERY' }, 'commit rejected')
                    }
                    return undefined
                },
                { promise },
            ),
            'sqlite',
        ),
    )
}

function registrationErrorOf(fn: () => void): unknown {
    try {
        fn()
    } catch (e) {
        return e
    }
    return undefined
}

const providers: Array<[string, PromiseProvider]> = [
    ['Promise', Promise],
    ['SynchronousPromise', SynchronousPromise],
]
const beforeCommitShapes: Array<[string, (events: string[], name: string, promise: PromiseProvider) => () => void | Promise<void>]> = [
    [
        'returning-nothing',
        (events, name) => () => {
            events.push(name)
        },
    ],
    [
        'returning-a-promise',
        (events, name, promise) => () => {
            events.push(name)
            return promise.resolve()
        },
    ],
]

for (const [name, promise] of providers) {
    for (const [shape, beforeCommitFn] of beforeCommitShapes) {
        describe(`a commit the database rejects with ${name} and a function before the commit ${shape}`, () => {
            test('registering-a-function-before-the-next-commit-is-rejected-saying-the-commit-was-rejected', async () => {
                const events: string[] = []
                const conn = connectionRejectingFirstCommit(promise, [])
                await conn.beginTransaction()
                conn.executeBeforeNextCommit(beforeCommitFn(events, 'before commit', promise))
                await rejectionOf(conn.commit())
                expect(conn.isTransactionActive()).toBe(true)
                const error = registrationErrorOf(() =>
                    conn.executeBeforeNextCommit(() => {
                        events.push('second before commit')
                    }),
                )
                expect(error).toBeInstanceOf(TsSqlProcessingError)
                expect(reasonOf(error)).toBe('NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED')
                expect((error as Error).message).toBe('NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED: ' + AFTER_REJECTED_COMMIT)
                await conn.rollback()
            })

            test('a-second-commit-does-not-run-the-functions-before-the-commit-again', async () => {
                const events: string[] = []
                const statements: string[] = []
                const conn = connectionRejectingFirstCommit(promise, statements)
                await conn.beginTransaction()
                conn.executeBeforeNextCommit(beforeCommitFn(events, 'before commit', promise))
                conn.executeAfterNextCommit(() => {
                    events.push('after commit')
                })
                await rejectionOf(conn.commit())
                await conn.commit()
                expect(events).toEqual(['before commit', 'after commit'])
                expect(statements).toEqual(['beginTransaction', 'commit', 'commit'])
                expect(conn.isTransactionActive()).toBe(false)
            })

            test('the-next-transaction-registers-and-runs-its-functions-before-the-commit', async () => {
                const events: string[] = []
                const conn = connectionRejectingFirstCommit(promise, [])
                await conn.beginTransaction()
                conn.executeBeforeNextCommit(beforeCommitFn(events, 'before commit', promise))
                await rejectionOf(conn.commit())
                await conn.rollback()
                await conn.beginTransaction()
                conn.executeBeforeNextCommit(beforeCommitFn(events, 'before commit of the next transaction', promise))
                await conn.commit()
                expect(events).toEqual(['before commit', 'before commit of the next transaction'])
            })
        })
    }

    describe(`a function before the commit with ${name}`, () => {
        test('registering-a-function-before-the-next-commit-inside-one-is-rejected-saying-so', async () => {
            const conn = connectionRejectingFirstCommit(promise, [])
            let error: unknown
            await conn.beginTransaction()
            conn.executeBeforeNextCommit(() => {
                error = registrationErrorOf(() => conn.executeBeforeNextCommit(() => {}))
            })
            await rejectionOf(conn.commit())
            await conn.rollback()
            expect(error).toBeInstanceOf(TsSqlProcessingError)
            expect(reasonOf(error)).toBe('NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED')
            expect((error as Error).message).toBe('NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED: ' + INSIDE_BEFORE_COMMIT)
        })
    })
}
