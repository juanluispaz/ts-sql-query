// InterceptorQueryRunner forwards every call to the runner it wraps (with
// empty hooks it does nothing else), and reports each one, with its result or
// its error.

import { describe, expect, test } from '../../lib/testRunner.js'
import { PassThroughQueryRunner } from '../../lib/PassThroughQueryRunner.js'
import {
    type ExecutableQueryType,
    InterceptorQueryRunner,
    LocalDateType,
    MockQueryRunner,
    type QueryRunner,
    type QueryResultOf,
    type QueryType,
    Table,
    type QueryContext,
} from '#ts-sql-query'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { QUERY_CALLS, sampleResult } from '../lib/queryRunnerCalls.js'
import { rejectionOf } from '../lib/runnerContract.js'
import { addOutParam, addParam } from '../lib/params.js'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'
import { ofDatabase } from '../../lib/ofDatabase.js'

const failure = new Error('database failure')

function mock(fail = false): MockQueryRunner {
    const shapes = new Map(QUERY_CALLS.map((c) => [c.type, c.shape]))
    return ofDatabase(
        new MockQueryRunner((type) => {
            if (fail) throw failure
            const shape = shapes.get(type)
            return shape ? sampleResult(shape) : undefined
        }, {}),
        'postgreSql',
    )
}

class Recorder<T extends QueryRunner> extends InterceptorQueryRunner<string, T> {
    readonly events: string[] = []
    onQuery(queryType: QueryType, query: string, params: any[]): string {
        this.events.push(`query ${queryType} ${query} ${JSON.stringify(params)}`)
        return 'payload-' + queryType
    }
    onQueryResult(queryType: QueryType, _query: string, _params: any[], result: any, payload: string): void {
        this.events.push(`result ${queryType} ${JSON.stringify(result)} ${payload}`)
    }
    onQueryError(queryType: QueryType, _query: string, _params: any[], error: any, payload: string): void {
        this.events.push(`error ${queryType} ${error.message} ${payload}`)
    }
}

describe('InterceptorQueryRunner without hooks', () => {
    for (const { type, shape, call } of QUERY_CALLS) {
        test(`${type}-is-forwarded`, async () => {
            expect(await call(new PassThroughQueryRunner(mock()), 'q', [1])).toEqual(sampleResult(shape))
        })
    }

    test('calls-without-params-are-forwarded', async () => {
        const runner = new PassThroughQueryRunner(mock())
        for (const { shape, call } of QUERY_CALLS) {
            expect(await call(runner, 'q', undefined as any)).toEqual(sampleResult(shape))
        }
    })

    test('the-rest-of-the-interface-is-forwarded', async () => {
        const inner = mock()
        const runner = new PassThroughQueryRunner(inner)
        expect(runner.database).toBe('postgreSql')
        runner.useDatabase('sqlite')
        expect(inner.database).toBe('sqlite')
        expect(runner.getNativeRunner()).toBeNull()
        expect(runner.getCurrentNativeConnection()).toBeUndefined()
        expect(await runner.execute(async () => 'ran')).toBe('ran')
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        expect(runner.isTransactionActive()).toBe(true)
        await runner.executeCommit([], queryContextWithoutConnection())
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        await runner.executeRollback([], queryContextWithoutConnection())
        expect(runner.isTransactionActive()).toBe(false)
        expect(await runner.executeInTransaction(async () => 'r', runner, [], queryContextWithoutConnection())).toBe('r')
        const params: any[] = []
        expect(addParam(runner, params, 1, 'int', false)).toBe('?1')
        let error: unknown
        try {
            addOutParam(runner, params, 'id', 'int', false)
        } catch (e) {
            error = e
        }
        expect(error).toBeDefined()
        expect(
            await runner.executeCombined(
                async () => 1,
                async () => 2,
            ),
        ).toEqual([1, 2])
        expect(await runner.createResolvedPromise(3)).toBe(3)
        expect(await rejectionOf(runner.createRejectedPromise(failure))).toBe(failure)
        expect([runner.isMocked, runner.lowLevelTransactionManagementSupported, runner.nestedTransactionsSupported]).toEqual([true, true, true])
        expect(runner.getErrorReason(failure)).toEqual({ reason: 'UNKNOWN' })
        expect(runner.isSqlError(failure)).toBe(false)
    })
})

describe('InterceptorQueryRunner', () => {
    for (const { type, shape, call } of QUERY_CALLS) {
        test(`${type}-reports-the-result`, async () => {
            const runner = new Recorder(mock())
            expect(await call(runner, 'q', [1])).toEqual(sampleResult(shape))
            expect(runner.events).toEqual([`query ${type} q [1]`, `result ${type} ${JSON.stringify(sampleResult(shape))} payload-${type}`])
        })

        test(`${type}-reports-the-error`, async () => {
            const runner = new Recorder(mock(true))
            expect(await rejectionOf(call(runner, 'q', [1]))).toBe(failure)
            expect(runner.events).toEqual([`query ${type} q [1]`, `error ${type} database failure payload-${type}`])
        })
    }

    test('calls-without-params-are-reported', async () => {
        const runner = new Recorder(mock())
        for (const { call } of QUERY_CALLS) {
            await call(runner, 'q', undefined as any)
        }
        await runner.executeBeginTransaction(undefined, queryContextWithoutConnection())
        await runner.executeCommit(undefined, queryContextWithoutConnection())
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        await runner.executeRollback(undefined, queryContextWithoutConnection())
        expect(runner.events.filter((e) => e.startsWith('query'))).toHaveLength(QUERY_CALLS.length + 4)
        expect(await runner.executeInTransaction(async () => 'r', runner, undefined, queryContextWithoutConnection())).toBe('r')
    })

    test('transaction-control-is-reported', async () => {
        const runner = new Recorder(mock())
        await runner.executeBeginTransaction(['serializable'], queryContextWithoutConnection())
        await runner.executeCommit([], queryContextWithoutConnection())
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        await runner.executeRollback([], queryContextWithoutConnection())
        expect(runner.events).toEqual([
            'query beginTransaction  ["serializable"]',
            'result beginTransaction undefined payload-beginTransaction',
            'query commit  []',
            'result commit undefined payload-commit',
            'query beginTransaction  []',
            'result beginTransaction undefined payload-beginTransaction',
            'query rollback  []',
            'result rollback undefined payload-rollback',
        ])
    })

    test('transaction-control-errors-are-reported', async () => {
        const runner = new Recorder(mock(true))
        expect(await rejectionOf(runner.executeBeginTransaction([], queryContextWithoutConnection()))).toBe(failure)
        expect(await rejectionOf(runner.executeCommit([], queryContextWithoutConnection()))).toBe(failure)
        expect(await rejectionOf(runner.executeRollback([], queryContextWithoutConnection()))).toBe(failure)
        expect(runner.events.filter((e) => e.startsWith('error'))).toEqual([
            'error beginTransaction database failure payload-beginTransaction',
            'error commit database failure payload-commit',
            'error rollback database failure payload-rollback',
        ])
    })

    test('execute-in-transaction-goes-through-the-interceptor', async () => {
        const runner = new Recorder(mock())
        expect(await runner.executeInTransaction(async () => 'r', runner, [], queryContextWithoutConnection())).toBe('r')
        expect(runner.events.map((e) => e.split(' ').slice(0, 2).join(' '))).toEqual([
            'query beginTransaction',
            'result beginTransaction',
            'query commit',
            'result commit',
        ])
    })

    test('execute-in-transaction-commits-and-rolls-back-without-the-options-of-the-begin', async () => {
        // The commit and the rollback of executeInTransaction receive no params, as when they are called by hand
        class ManagedMock extends MockQueryRunner {
            override get executeInTransactionCallsBeginAndCommit(): boolean {
                return false
            }
            override executeInTransaction<T>(fn: () => Promise<T>): Promise<T> {
                return fn()
            }
        }
        const bodyFailure = new Error('body')
        for (const inner of [mock(), ofDatabase(new ManagedMock(() => undefined), 'postgreSql')]) {
            const runner = new Recorder(inner)
            expect(await runner.executeInTransaction(async () => 'r', runner, ['serializable'], queryContextWithoutConnection())).toBe('r')
            expect(
                await rejectionOf(
                    runner.executeInTransaction(
                        async () => {
                            throw bodyFailure
                        },
                        runner,
                        ['serializable'],
                        queryContextWithoutConnection(),
                    ),
                ),
            ).toBe(bodyFailure)
            expect(runner.events.filter((e) => e.startsWith('query'))).toEqual([
                'query beginTransaction  ["serializable"]',
                'query commit  []',
                'query beginTransaction  ["serializable"]',
                'query rollback  []',
            ])
        }
    })

    test('execute-in-transaction-gives-the-commit-and-the-rollback-the-context-of-the-begin', async () => {
        // The commit and the rollback of executeInTransaction receive the context of its begin, also when the
        // interceptor shows the statements of a driver that begins and ends the transaction by itself
        class ManagedMock extends MockQueryRunner {
            override get executeInTransactionCallsBeginAndCommit(): boolean {
                return false
            }
            override executeInTransaction<T>(fn: () => Promise<T>): Promise<T> {
                return fn()
            }
        }
        class ContextRecorder extends InterceptorQueryRunner<undefined> {
            readonly contexts: QueryContext[] = []
            onQuery(_queryType: QueryType, _query: string, _params: readonly unknown[], context: QueryContext): undefined {
                this.contexts.push(context)
                return undefined
            }
            onQueryResult(): void {}
            onQueryError(): void {}
        }
        const bodyFailure = new Error('body')
        for (const inner of [mock(), ofDatabase(new ManagedMock(() => undefined), 'postgreSql')]) {
            const runner = new ContextRecorder(inner)
            const committed = queryContextWithoutConnection()
            expect(await runner.executeInTransaction(async () => 'r', runner, ['serializable'], committed)).toBe('r')
            const rolledBack = queryContextWithoutConnection()
            expect(
                await rejectionOf(
                    runner.executeInTransaction(
                        async () => {
                            throw bodyFailure
                        },
                        runner,
                        ['serializable'],
                        rolledBack,
                    ),
                ),
            ).toBe(bodyFailure)
            expect(runner.contexts.map((context) => (context === committed ? 'committed' : context === rolledBack ? 'rolled back' : 'other'))).toEqual([
                'committed',
                'committed',
                'rolled back',
                'rolled back',
            ])
        }
    })

    test('execute-in-transaction-without-low-level-transactions', async () => {
        // A runner managing transactions itself: the interceptor still reports
        // begin and commit / rollback around the body.
        class ManagedMock extends MockQueryRunner {
            override get executeInTransactionCallsBeginAndCommit(): boolean {
                return false
            }
            override executeInTransaction<T>(fn: () => Promise<T>): Promise<T> {
                return fn()
            }
        }
        const inner = ofDatabase(new ManagedMock(() => undefined), 'postgreSql')
        const runner = new Recorder(inner)
        expect(await runner.executeInTransaction(async () => 'r', runner, [], queryContextWithoutConnection())).toBe('r')
        const bodyFailure = new Error('body')
        expect(
            await rejectionOf(
                runner.executeInTransaction(
                    async () => {
                        throw bodyFailure
                    },
                    runner,
                    [],
                    queryContextWithoutConnection(),
                ),
            ),
        ).toBe(bodyFailure)
        expect(runner.events).toEqual([
            'query beginTransaction  []',
            'result beginTransaction undefined payload-beginTransaction',
            'query commit  []',
            'result commit undefined payload-commit',
            'query beginTransaction  []',
            'result beginTransaction undefined payload-beginTransaction',
            'query rollback  []',
            'result rollback undefined payload-rollback',
        ])
    })
})

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}
class TCustomer extends Table<DBConnection, 'TCustomer'> {
    id = this.primaryKey('id', 'int')
    birthday = this.column('birthday', 'localDate')
    constructor() {
        super('customer')
    }
}
const tCustomer = new TCustomer()

describe('The context of each execution of a query', () => {
    test('a-query-executed-again-before-the-first-ends-keeps-the-context-of-each-and-shares-the-params', async () => {
        const seen: { params: readonly unknown[]; context: QueryContext }[] = []
        // The contexts the database received, in the order it received them
        const received: QueryContext[] = []
        let release!: () => void
        const gate = new Promise<void>((resolve) => {
            release = resolve
        })
        /** The first execution reaches the database only when the gate opens, after the second one ended */
        class FirstWaits extends InterceptorQueryRunner<undefined> {
            override executeQuery<TYPE extends ExecutableQueryType>(
                queryType: TYPE,
                query: string,
                params: readonly unknown[],
                context: QueryContext,
            ): Promise<QueryResultOf<TYPE>> {
                seen.push({ params, context })
                if (seen.length === 1) {
                    return gate.then(() => super.executeQuery(queryType, query, params, context))
                }
                return super.executeQuery(queryType, query, params, context)
            }
            onQuery(): undefined {
                return undefined
            }
            onQueryResult(): void {}
            onQueryError(): void {}
        }
        const database = ofDatabase(
            new MockQueryRunner((_type, _query, _params, index, context) => {
                received.push(context)
                return [{ id: index + 1, birthday: new Date(Date.UTC(2024, 0, 15)) }]
            }, {}),
            'postgreSql',
        )
        const connection = new DBConnection(new FirstWaits(database))
        const query = connection
            .selectFrom(tCustomer)
            .where(tCustomer.birthday.equals(new Date(Date.UTC(2024, 0, 15))))
            .select({ id: tCustomer.id, birthday: tCustomer.birthday })
        let firstEnded = false
        const first = query.executeSelectMany().then((rows) => {
            firstEnded = true
            return rows
        })
        // The second runs whole while the first hasn't reached the database; each one reads the date the database gives
        // as a localDate, a Date at 10:00 UTC of its day
        expect(await query.executeSelectMany()).toEqual([{ id: 1, birthday: new Date(Date.UTC(2024, 0, 15, 10)) }])
        expect(firstEnded).toBe(false)
        expect(received.length).toBe(1)
        release()
        // The first reads its row, after the second, with its own context
        expect(await first).toEqual([{ id: 2, birthday: new Date(Date.UTC(2024, 0, 15, 10)) }])
        const [one, two] = seen
        expect(received).toEqual([two!.context, one!.context])
        expect(received[0]).toBe(two!.context)
        expect(received[1]).toBe(one!.context)
        // The same params, which no execution changes
        expect(two!.params).toBe(one!.params)
        // The context of each one, with where each was executed and the columns it reads
        expect(two!.context).not.toBe(one!.context)
        expect(one!.context.executionStack).toBeDefined()
        expect(two!.context.executionStack).not.toBe(one!.context.executionStack)
        expect(one!.context.getResultColumn('birthday')?.requestedType).toBe(LocalDateType)
        expect(two!.context.getResultColumn('birthday')?.requestedType).toBe(LocalDateType)
        // What the construction wrote, shared by both: the type of the parameter
        expect(one!.context.getParam(0)?.requestedType).toBe(LocalDateType)
        expect(two!.context.getParam(0)).toBe(one!.context.getParam(0))
    })
})
