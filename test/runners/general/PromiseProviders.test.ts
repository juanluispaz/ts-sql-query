// The same errors and the same calls with the global Promise and with SynchronousPromise as the provider of the promises
// of the query runner: the functions deferred to the end of a transaction, also when they execute queries, and the
// functions of an interceptor.

import { SynchronousPromise } from 'synchronous-promise'
import { describe, expect, test } from '../../lib/testRunner.js'
import { reasonOf, rejectionOf } from '../lib/runnerContract.js'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import { InterceptorQueryRunner, MockQueryRunner, type PromiseProvider, TsSqlProcessingError, TsSqlQueryExecutionError } from '#ts-sql-query'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'
import { ofDatabase } from '../../lib/ofDatabase.js'

class DBConnection extends SqliteConnection<'DBConnection'> {}

function connectionWith(promise: PromiseProvider): DBConnection {
    return new DBConnection(
        ofDatabase(
            new MockQueryRunner(
                (type, query) => {
                    if (query === 'fail') {
                        throw new TsSqlProcessingError({ reason: 'UNSUPPORTED_QUERY' }, 'fail')
                    }
                    return type === 'selectOneColumnOneRow' ? 1 : undefined
                },
                { promise },
            ),
            'sqlite',
        ),
    )
}

function queryOf(conn: DBConnection, query: string): Promise<unknown> {
    return conn.queryRunner.executeQuery('selectOneColumnOneRow', query, [], queryContextWithoutConnection())
}

const providers: Array<[string, PromiseProvider]> = [
    ['Promise', Promise],
    ['SynchronousPromise', SynchronousPromise],
]

for (const [name, promise] of providers) {
    describe(`deferred functions with ${name}`, () => {
        test('an-error-of-the-body-arrives-as-it-is-when-an-after-rollback-function-executes-a-query', async () => {
            const conn = connectionWith(promise)
            const bodyError = new Error('body')
            const caught = await rejectionOf(
                conn.transaction(() => {
                    conn.executeAfterNextRollback(() => queryOf(conn, 'q') as Promise<any>)
                    throw bodyError
                }),
            )
            expect(caught).toBe(bodyError)
        })

        test('an-error-of-the-database-in-the-body-has-no-additional-error-when-an-after-rollback-function-executes-a-query', async () => {
            const conn = connectionWith(promise)
            const caught = await rejectionOf(
                conn.transaction(() => {
                    conn.executeAfterNextRollback(() => queryOf(conn, 'q') as Promise<any>)
                    return queryOf(conn, 'fail')
                }),
            )
            expect(caught).toBeInstanceOf(TsSqlQueryExecutionError)
            expect(reasonOf(caught)).toBe('UNSUPPORTED_QUERY')
            expect((caught as TsSqlQueryExecutionError).additionalErrors).toBeUndefined()
        })

        test('a-failed-after-commit-function-after-one-that-executes-a-query-is-not-its-own-additional-error', async () => {
            const conn = connectionWith(promise)
            const failure = new Error('after commit')
            const caught = await rejectionOf(
                conn.transaction(() => {
                    conn.executeAfterNextCommit(() => queryOf(conn, 'q') as Promise<any>)
                    conn.executeAfterNextCommit(() => {
                        throw failure
                    })
                }),
            )
            expect(reasonOf(caught)).toBe('ERROR_EXECUTING_DEFERRED_IN_TRANSACTION')
            expect((caught as TsSqlQueryExecutionError).cause).toBe(failure)
            expect((caught as TsSqlQueryExecutionError).additionalErrors).toBeUndefined()
        })

        test('a-failed-after-commit-function-does-not-run-the-after-rollback-functions', async () => {
            const conn = connectionWith(promise)
            const failure = new Error('after commit')
            const events: string[] = []
            const caught = await rejectionOf(
                conn.transaction(() => {
                    conn.executeAfterNextCommit(() => {
                        throw failure
                    })
                    conn.executeAfterNextRollback(() => {
                        events.push('after rollback')
                    })
                }),
            )
            expect(reasonOf(caught)).toBe('ERROR_EXECUTING_DEFERRED_IN_TRANSACTION')
            expect((caught as TsSqlQueryExecutionError).cause).toBe(failure)
            expect(events).toEqual([])
        })
    })
}

class FailingResultInterceptor extends InterceptorQueryRunner<undefined> {
    readonly calls: string[] = []
    onQuery(): undefined {
        return undefined
    }
    onQueryResult(): void {
        this.calls.push('result')
        throw new Error('interceptor')
    }
    onQueryError(): void {
        this.calls.push('error')
    }
}

for (const [name, promise] of providers) {
    describe(`interceptor with ${name}`, () => {
        test('an-on-query-result-that-throws-does-not-call-on-query-error', async () => {
            const runner = new FailingResultInterceptor(ofDatabase(new MockQueryRunner(() => 1, { promise }), 'sqlite'))
            const caught = await rejectionOf(runner.executeQuery('selectOneColumnOneRow', 'q', [], queryContextWithoutConnection()))
            expect((caught as Error).message).toBe('interceptor')
            expect(runner.calls).toEqual(['result'])
        })
    })
}
