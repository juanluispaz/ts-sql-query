// LoggingQueryRunner reports every call to the logger callbacks it was given
// (any of them may be missing); ConsoleLogQueryRunner writes those reports with console.log, also over a
// NoopQueryRunner.

import { fileURLToPath } from 'node:url'
import { describe, expect, test } from '../../lib/testRunner.js'
import { resultOfOwnProcess } from '../../lib/ownProcess.js'
import { LoggingQueryRunner, type QueryLogger, MockQueryRunner, type QueryRunner, type QueryType, TsSqlError } from '#ts-sql-query'
import { QUERY_CALLS, sampleResult, type RunnerCall } from '../lib/queryRunnerCalls.js'
import { rejectionOf } from '../lib/runnerContract.js'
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

class ManagedMock extends MockQueryRunner {
    override get executeInTransactionCallsBeginAndCommit(): boolean {
        return false
    }
    override executeInTransaction<T>(fn: () => Promise<T>): Promise<T> {
        return fn()
    }
}

const TRANSACTION_CALLS: readonly RunnerCall[] = [
    { type: 'beginTransaction', shape: 'none', call: (r) => r.executeBeginTransaction([], queryContextWithoutConnection()) },
    { type: 'commit', shape: 'none', call: (r) => r.executeCommit([], queryContextWithoutConnection()) },
    { type: 'rollback', shape: 'none', call: (r) => r.executeRollback([], queryContextWithoutConnection()) },
]

function recordingLogger(parts: readonly ('onQuery' | 'onQueryResult' | 'onQueryError')[]): { logger: QueryLogger; events: string[] } {
    const events: string[] = []
    const logger: QueryLogger = {}
    if (parts.includes('onQuery')) {
        logger.onQuery = (type, query, params, { startedAt }) => {
            events.push(`query ${type} ${query} ${JSON.stringify(params)} ${typeof startedAt}`)
        }
    }
    if (parts.includes('onQueryResult')) {
        logger.onQueryResult = (type, _query, _params, result, { startedAt, endedAt }) => {
            events.push(`result ${type} ${JSON.stringify(result)} ${endedAt >= startedAt}`)
        }
    }
    if (parts.includes('onQueryError')) {
        logger.onQueryError = (type, _query, _params, error, { startedAt, endedAt }) => {
            events.push(`error ${type} ${error instanceof Error ? error.message : String(error)} ${endedAt >= startedAt}`)
        }
    }
    return { logger, events }
}

describe('LoggingQueryRunner', () => {
    for (const { type, shape, call } of [...QUERY_CALLS, ...TRANSACTION_CALLS]) {
        const result = sampleResult(shape)
        test(`${type}-is-logged`, async () => {
            const { logger, events } = recordingLogger(['onQuery', 'onQueryResult', 'onQueryError'])
            expect(await call(new LoggingQueryRunner(logger, mock()), 'q', [1])).toEqual(result)
            const query = type === 'beginTransaction' || type === 'commit' || type === 'rollback' ? '' : 'q'
            const params = query ? '[1]' : '[]'
            expect(events).toEqual([`query ${type} ${query} ${params} bigint`, `result ${type} ${JSON.stringify(result)} true`])
        })

        test(`${type}-error-is-logged`, async () => {
            const { logger, events } = recordingLogger(['onQuery', 'onQueryResult', 'onQueryError'])
            expect(await rejectionOf(call(new LoggingQueryRunner(logger, mock(true)), 'q', [1]))).toBe(failure)
            expect(events[1]).toBe(`error ${type} database failure true`)
        })

        test(`${type}-with-only-some-callbacks`, async () => {
            const onlyQuery = recordingLogger(['onQuery'])
            expect(await call(new LoggingQueryRunner(onlyQuery.logger, mock()), 'q', [1])).toEqual(result)
            expect(onlyQuery.events).toHaveLength(1)
            const onlyResult = recordingLogger(['onQueryResult'])
            expect(await rejectionOf(call(new LoggingQueryRunner(onlyResult.logger, mock(true)), 'q', [1]))).toBe(failure)
            expect(onlyResult.events).toEqual([])
            const onlyError = recordingLogger(['onQueryError'])
            expect(await call(new LoggingQueryRunner(onlyError.logger, mock()), 'q', [1])).toEqual(result)
            expect(onlyError.events).toEqual([])
        })
    }

    test('calls-without-params-are-logged', async () => {
        const { logger, events } = recordingLogger(['onQuery', 'onQueryResult', 'onQueryError'])
        const runner = new LoggingQueryRunner(logger, mock())
        for (const { call } of QUERY_CALLS) {
            await call(runner, 'q', undefined as any)
        }
        await runner.executeBeginTransaction(undefined, queryContextWithoutConnection())
        await runner.executeCommit(undefined, queryContextWithoutConnection())
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        await runner.executeRollback(undefined, queryContextWithoutConnection())
        expect(events.filter((e) => e.startsWith('query'))).toHaveLength(QUERY_CALLS.length + 4)
        expect(await runner.executeInTransaction(async () => 'r', runner, undefined, queryContextWithoutConnection())).toBe('r')
        const managed = new LoggingQueryRunner(logger, ofDatabase(new ManagedMock(() => undefined), 'postgreSql'))
        expect(await managed.executeInTransaction(async () => 'r', managed, undefined, queryContextWithoutConnection())).toBe('r')
    })

    test('execute-in-transaction-goes-through-the-logger', async () => {
        const { logger, events } = recordingLogger(['onQuery', 'onQueryResult'])
        const runner = new LoggingQueryRunner(logger, mock())
        expect(await runner.executeInTransaction(async () => 'r', runner, [], queryContextWithoutConnection())).toBe('r')
        expect(events.map((e) => e.split(' ').slice(0, 2).join(' '))).toEqual([
            'query beginTransaction',
            'result beginTransaction',
            'query commit',
            'result commit',
        ])
    })

    test('execute-in-transaction-without-low-level-transactions', async () => {
        const { logger, events } = recordingLogger(['onQuery', 'onQueryResult'])
        const runner = new LoggingQueryRunner(logger, ofDatabase(new ManagedMock(() => undefined), 'postgreSql'))
        expect(await runner.executeInTransaction(async () => 'r', runner, ['serializable'], queryContextWithoutConnection())).toBe('r')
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
        expect(events).toEqual([
            'query beginTransaction  ["serializable"] bigint',
            'result beginTransaction undefined true',
            'query commit  [] bigint',
            'result commit undefined true',
            'query beginTransaction  [] bigint',
            'result beginTransaction undefined true',
            'query rollback  [] bigint',
            'result rollback undefined true',
        ])
    })

    test('a-transaction-refused-before-it-begins-shows-no-rollback', async () => {
        class RefusingMock extends MockQueryRunner {
            override get executeInTransactionCallsBeginAndCommit(): boolean {
                return false
            }
            override executeInTransaction<T>(): Promise<T> {
                return Promise.reject(new Error('refused'))
            }
        }
        const { logger, events } = recordingLogger(['onQuery', 'onQueryResult'])
        const runner = new LoggingQueryRunner(logger, ofDatabase(new RefusingMock(() => undefined), 'postgreSql'))

        await rejectionOf(runner.executeInTransaction(async () => 'r', runner, [], queryContextWithoutConnection()))

        expect(events).toEqual([])
    })

    test('execute-in-transaction-without-low-level-transactions-and-no-callbacks', async () => {
        const runner = new LoggingQueryRunner({}, ofDatabase(new ManagedMock(() => undefined), 'postgreSql'))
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
    })

    test('a-logger-that-is-an-instance-of-a-class-keeps-its-this', async () => {
        class CollectingLogger implements QueryLogger {
            readonly entries: string[] = []
            onQuery(queryType: QueryType): void {
                this.entries.push('query ' + queryType)
            }
            onQueryResult(queryType: QueryType): void {
                this.entries.push('result ' + queryType)
            }
            onQueryError(queryType: QueryType): void {
                this.entries.push('error ' + queryType)
            }
        }
        const logger = new CollectingLogger()
        await new LoggingQueryRunner(logger, mock()).executeQuery('selectManyRows', 'select 1', [], queryContextWithoutConnection())
        await rejectionOf(new LoggingQueryRunner(logger, mock(true)).executeQuery('update', 'update t set a = 1', [], queryContextWithoutConnection()))
        expect(logger.entries).toEqual(['query selectManyRows', 'result selectManyRows', 'query update', 'error update'])
    })

    test('a-subclass-without-a-logger-logs-overriding-the-log-methods', async () => {
        const spans: string[] = []
        class TracingQueryRunner<T extends QueryRunner> extends LoggingQueryRunner<T> {
            protected override logQueryResult(
                queryType: QueryType,
                query: string,
                _params: any[],
                _result: any,
                timestamps: { startedAt: bigint; endedAt: bigint },
            ): void {
                spans.push(queryType + ' ' + query + ' ' + (timestamps.endedAt >= timestamps.startedAt))
            }
            protected override logQueryError(queryType: QueryType, _query: string, _params: any[], error: any): void {
                spans.push(queryType + ' failed: ' + error.message)
            }
        }
        const runner = new TracingQueryRunner(mock())
        expect(runner.logger).toEqual({})
        await runner.executeQuery('selectManyRows', 'select 1', [], queryContextWithoutConnection())
        await rejectionOf(new TracingQueryRunner(mock(true)).executeQuery('update', 'update t set a = 1', [], queryContextWithoutConnection()))
        expect(spans).toEqual(['selectManyRows select 1 true', 'update failed: database failure'])
    })

    test('an-undefined-logger-after-the-query-runner-wraps-the-query-runner', async () => {
        // What a subclass written in JavaScript that forwards its arguments gives: super(queryRunner, logger), without a logger
        const inner = mock()
        const forwardedArguments: unknown[] = [inner, undefined]
        const runner: unknown = Reflect.construct(LoggingQueryRunner, forwardedArguments)
        expect(runner instanceof LoggingQueryRunner && runner.queryRunner === inner && runner.logger).toEqual({})
        expect(runner instanceof LoggingQueryRunner && (await runner.executeQuery('selectManyRows', 'select 1', [], queryContextWithoutConnection()))).toEqual(
            sampleResult('rows'),
        )
    })

    test('arguments-that-are-not-objects-are-an-invalid-configuration', () => {
        // What code without types can give: no query runner, or a logger that isn't an object
        const reasonOfCreating = (forwardedArguments: unknown[]): unknown => {
            try {
                Reflect.construct(LoggingQueryRunner, forwardedArguments)
            } catch (error) {
                return error instanceof TsSqlError ? error.errorReason : error
            }
            return 'created'
        }
        expect(reasonOfCreating([])).toEqual({ reason: 'INVALID_CONFIGURATION', name: 'queryRunner', value: undefined })
        expect(reasonOfCreating([undefined])).toEqual({ reason: 'INVALID_CONFIGURATION', name: 'queryRunner', value: undefined })
        expect(reasonOfCreating(['log'])).toEqual({ reason: 'INVALID_CONFIGURATION', name: 'queryRunner', value: undefined })
        expect(reasonOfCreating([undefined, mock()])).toEqual({ reason: 'INVALID_CONFIGURATION', name: 'logger', value: undefined })
        expect(reasonOfCreating([7, mock()])).toEqual({ reason: 'INVALID_CONFIGURATION', name: 'logger', value: 7 })
    })

    test('a-failing-logger-does-not-change-how-the-transaction-ends', async () => {
        const throwing: QueryLogger = {
            onQuery: (type) => {
                if (type !== 'beginTransaction') throw new Error('logger')
            },
        }
        const runner = new LoggingQueryRunner(throwing, ofDatabase(new ManagedMock(() => undefined), 'postgreSql'))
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
    })
})

// ConsoleLogQueryRunner writes with console.log, replaced in a process of its own to read what it writes, never in the
// process of the tests (ownProcess/consoleLogQueryRunner.ts); an error is read as `{ isError: true, name, message }`
const consoleLogScript = fileURLToPath(new URL('./ownProcess/consoleLogQueryRunner.ts', import.meta.url))
let consoleLogResult: Record<string, unknown> | undefined
const loggedIn = (name: string): unknown => (consoleLogResult ??= resultOfOwnProcess<Record<string, unknown>>(consoleLogScript))[name]
const failureLogged = { isError: true, name: failure.name, message: failure.message }

describe('ConsoleLogQueryRunner', () => {
    test('logs-the-query', () => {
        expect(loggedIn('logs-the-query')).toEqual([['selectOneRow', 'select 1', [7]]])
    }, 60_000)

    test('logs-the-result', () => {
        expect(loggedIn('logs-the-result')).toEqual([
            ['selectOneRow', 'select 1', [7]],
            ['selectOneRow', 'select 1', [7], { id: 1 }],
        ])
    })

    test('logs-the-result-as-an-object', () => {
        expect(loggedIn('logs-the-result-as-an-object')).toEqual([
            ['selectOneRow', { query: 'select 1', params: [7] }],
            ['selectOneRow', { query: 'select 1', params: [7], result: { id: 1 } }],
        ])
    })

    test('logs-the-end-without-the-result', () => {
        const lines = loggedIn('logs-the-end-without-the-result') as unknown[][]
        expect(lines[0]).toEqual(['selectOneRow (onQuery)', 'select 1', [7]])
        expect(String(lines[1]![0])).toMatch(/^\[Took \d+ms\] selectOneRow \(onQueryResult\)$/)
        expect(lines[1]!.slice(1)).toEqual(['select 1', [7]])
    })

    test('logs-the-end-without-the-result-as-an-object', () => {
        const lines = loggedIn('logs-the-end-without-the-result-as-an-object') as unknown[][]
        expect(String(lines[0]![0])).toMatch(/^\[\d+\] selectOneRow$/)
        expect(lines[0]![1]).toEqual({ query: 'select 1', params: [7] })
        expect(String(lines[1]![0])).toMatch(/^\[\d+\] selectOneRow$/)
        expect(lines[1]![1]).toEqual({ query: 'select 1', params: [7] })
    })

    test('logs-the-error', () => {
        const lines = loggedIn('logs-the-error') as unknown[][]
        expect(String(lines[0]![0])).toMatch(/^\[\d+\] selectOneRow \(onQuery\)$/)
        expect(String(lines[1]![0])).toMatch(/^\[\d+\]\[Took \d+ns\] selectOneRow \(onQueryError\)$/)
        expect(lines[1]!.slice(1)).toEqual(['select 1', [7], failureLogged])
    })

    test('logs-the-error-as-an-object', () => {
        const lines = loggedIn('logs-the-error-as-an-object') as unknown[][]
        expect(lines[1]).toEqual(['selectOneRow', { query: 'select 1', params: [7], error: failureLogged }])
    })

    test('console-log-over-a-noop-query-runner', () => {
        expect(loggedIn('console-log-over-a-noop-query-runner')).toEqual({
            reason: 'INVALID_CONFIGURATION',
            rows: [],
            database: 'sqlite',
            logged: [['selectManyRows', 'select 1', []]],
        })
    })
})
