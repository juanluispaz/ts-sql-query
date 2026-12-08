// MockQueryRunner: what each method hands to the query executor, the shape
// gate it applies to the executor's answer, and its transaction bookkeeping.

import { SynchronousPromise } from 'synchronous-promise'
import { describe, expect, test } from '../../lib/testRunner.js'
import { QUERY_CALLS, sampleResult, type ResultShape } from '../lib/queryRunnerCalls.js'
import { reasonOf, rejectionOf } from '../lib/runnerContract.js'
import { addOutParam, addParam, typeNameOf } from '../lib/params.js'
import {
    ComparableType,
    EnumType,
    EqualableType,
    type DataTypeClass,
    MockQueryRunner,
    noopQueryExecutor,
    type MockQueryExecutor,
    type DatabaseType,
    type QueryType,
    TsSqlProcessingError,
} from '#ts-sql-query'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'
import { ofDatabase } from '../../lib/ofDatabase.js'

// The data types of the user the parameters are of, each one a class of the family of its values
abstract class BigType extends EqualableType<unknown, 'Big'> {
    static override readonly type = 'Big'
}
abstract class RatioType extends ComparableType<unknown, 'Ratio'> {
    static override readonly type = 'Ratio'
}
abstract class StatusType extends EnumType<unknown, 'Status'> {
    static override readonly type = 'Status'
    static override readonly values = null
}

const INVALID: { [shape in ResultShape]: readonly unknown[] } = {
    row: [1, new Date()],
    rows: ['rows', [1]],
    value: [],
    values: [1],
    count: ['3'],
    none: [5],
}

const DEFAULT_FOR_NOTHING: { [type in QueryType]?: unknown } = {
    selectManyRows: [],
    selectOneColumnManyRows: [],
    insertReturningMultipleLastInsertedId: [],
    insertReturningManyRows: [],
    insertReturningOneColumnManyRows: [],
    updateReturningManyRows: [],
    updateReturningOneColumnManyRows: [],
    deleteReturningManyRows: [],
    deleteReturningOneColumnManyRows: [],
    insert: 1,
    update: 0,
    delete: 0,
}

describe('MockQueryRunner', () => {
    for (const { type, shape, call } of QUERY_CALLS) {
        test(`${type}-hands-the-query-to-the-executor`, async () => {
            const seen: unknown[][] = []
            const runner = new MockQueryRunner((t, q, p, i) => {
                seen.push([t, q, p, i])
                return sampleResult(shape)
            })
            expect(await call(runner, 'the query', [1, 'a'])).toEqual(sampleResult(shape))
            await call(runner, 'second', [])
            expect(seen).toEqual([
                [type, 'the query', [1, 'a'], 0],
                [type, 'second', [], 1],
            ])
        })

        test(`${type}-without-a-mocked-value`, async () => {
            for (const nothing of [undefined, null]) {
                const runner = new MockQueryRunner(() => nothing)
                const expected = type in DEFAULT_FOR_NOTHING ? DEFAULT_FOR_NOTHING[type] : shape === 'none' ? undefined : nothing
                expect(await call(runner, 'q', [])).toEqual(expected)
            }
        })

        for (const invalid of INVALID[shape]) {
            test(`${type}-rejects-${JSON.stringify(invalid)}`, async () => {
                const runner = new MockQueryRunner(() => invalid)
                const error = await rejectionOf(call(runner, 'q', []))
                expect(reasonOf(error)).toBe('INVALID_MOCKED_VALUE')
            })
        }

        test(`${type}-passes-the-executor-error-on`, async () => {
            const failure = new Error('executor failure')
            const runner = new MockQueryRunner(() => {
                throw failure
            })
            expect(await rejectionOf(call(runner, 'q', []))).toBe(failure)
        })
    }

    test('transactions-go-through-the-executor', async () => {
        const seen: unknown[][] = []
        const runner = new MockQueryRunner((t, q, p) => {
            seen.push([t, q, p])
            return undefined
        })
        await runner.executeBeginTransaction(['serializable'], queryContextWithoutConnection())
        expect(runner.isTransactionActive()).toBe(true)
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        await runner.executeCommit([], queryContextWithoutConnection())
        expect(runner.isTransactionActive()).toBe(true)
        await runner.executeRollback([], queryContextWithoutConnection())
        expect(runner.isTransactionActive()).toBe(false)
        await runner.executeRollback([], queryContextWithoutConnection())
        expect(runner.isTransactionActive()).toBe(false)
        expect(seen).toEqual([
            ['beginTransaction', 'begin transaction', ['serializable']],
            ['beginTransaction', 'begin transaction', []],
            ['commit', 'commit', []],
            ['rollback', 'rollback', []],
            ['rollback', 'rollback', []],
        ])
    })

    for (const step of ['begin', 'commit', 'rollback'] as const) {
        test(`${step}-rejects-a-mocked-value`, async () => {
            const runner = new MockQueryRunner(() => 1)
            const run =
                step === 'begin'
                    ? runner.executeBeginTransaction([], queryContextWithoutConnection())
                    : step === 'commit'
                      ? runner.executeCommit([], queryContextWithoutConnection())
                      : runner.executeRollback([], queryContextWithoutConnection())
            expect(reasonOf(await rejectionOf(run))).toBe('INVALID_MOCKED_VALUE')
        })

        test(`${step}-passes-the-executor-error-on`, async () => {
            const failure = new Error(step)
            const runner = new MockQueryRunner(() => {
                throw failure
            })
            const run =
                step === 'begin'
                    ? runner.executeBeginTransaction([], queryContextWithoutConnection())
                    : step === 'commit'
                      ? runner.executeCommit([], queryContextWithoutConnection())
                      : runner.executeRollback([], queryContextWithoutConnection())
            expect(await rejectionOf(run)).toBe(failure)
        })
    }

    test('calls-without-params', async () => {
        const runner = new MockQueryRunner(() => undefined)
        for (const { call } of QUERY_CALLS) {
            await call(runner, 'q', undefined as any)
        }
        await runner.executeBeginTransaction(undefined, queryContextWithoutConnection())
        await runner.executeCommit(undefined, queryContextWithoutConnection())
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        await runner.executeRollback(undefined, queryContextWithoutConnection())
        expect(await runner.executeInTransaction(async () => 'r', runner, undefined, queryContextWithoutConnection())).toBe('r')
    })

    test('reset', async () => {
        const indexes: number[] = []
        const runner = new MockQueryRunner((_t, _q, _p, i) => {
            indexes.push(i)
            return undefined
        })
        await runner.executeQuery('selectOneRow', 'q', [], queryContextWithoutConnection())
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        runner.reset()
        expect(runner.isTransactionActive()).toBe(false)
        await runner.executeQuery('selectOneRow', 'q', [], queryContextWithoutConnection())
        expect(indexes).toEqual([0, 1, 0])
    })

    test('execute-in-transaction', async () => {
        const seen: string[] = []
        const runner = new MockQueryRunner((t) => {
            seen.push(t)
            return undefined
        })
        expect(await runner.executeInTransaction(async () => 'r', runner, [], queryContextWithoutConnection())).toBe('r')
        const failure = new Error('body')
        expect(
            await rejectionOf(
                runner.executeInTransaction(
                    async () => {
                        throw failure
                    },
                    runner,
                    [],
                    queryContextWithoutConnection(),
                ),
            ),
        ).toBe(failure)
        expect(seen).toEqual(['beginTransaction', 'commit', 'beginTransaction', 'rollback'])
    })

    test('execute-in-transaction-keeps-the-body-error-when-the-rollback-fails', async () => {
        const failure = new Error('body')
        const runner = new MockQueryRunner((t) => {
            if (t === 'rollback') throw new Error('rollback')
            return undefined
        })
        expect(
            await rejectionOf(
                runner.executeInTransaction(
                    async () => {
                        throw failure
                    },
                    runner,
                    [],
                    queryContextWithoutConnection(),
                ),
            ),
        ).toBe(failure)
    })

    const PLACEHOLDERS: [DatabaseType, string, string][] = [
        ['mariaDB', '?', '?'],
        ['mySql', '?', '?'],
        ['oracle', ':0', ':1'],
        ['postgreSql', '$1', '$2'],
        ['sqlite', '?1', '?2'],
        ['sqlServer', '@0', '@1'],
    ]
    for (const [database, first, second] of PLACEHOLDERS) {
        test(`params-on-${database}`, () => {
            const runner = ofDatabase(new MockQueryRunner(() => undefined), database)
            const params: any[] = []
            expect([addParam(runner, params, 'a', 'string', false), addParam(runner, params, 'b', 'string', false)]).toEqual([first, second])
            expect(params).toEqual(['a', 'b'])
            expect(runner.database).toBe(database)
        })
    }

    // The type a parameter is forced to have: a cast on PostgreSQL, as pg writes it; nothing on the others
    const FORCED: [DatabaseType, string][] = [
        ['mariaDB', '?'],
        ['mySql', '?'],
        ['oracle', ':0'],
        ['postgreSql', '$1::int4'],
        ['sqlite', '?1'],
        ['sqlServer', '@0'],
    ]
    for (const [database, placeholder] of FORCED) {
        test(`forced-type-on-${database}`, () => {
            const runner = ofDatabase(new MockQueryRunner(() => undefined), database)
            expect(addParam(runner, [], 1, 'int', true)).toBe(placeholder)
        })
    }
    test('forced-type-on-postgreSql-by-the-value', () => {
        const runner = ofDatabase(new MockQueryRunner(() => undefined), 'postgreSql')
        const cases: [unknown, string | DataTypeClass, string][] = [
            [1, StatusType, '$1::int4'],
            [5000000000, BigType, '$1::int8'],
            [1.5, RatioType, '$1::float8'],
            [5n, 'Count', '$1::int8'],
            ['open', StatusType, '$1'],
            [null, StatusType, '$1'],
        ]
        for (const [value, type, placeholder] of cases) {
            expect([typeNameOf(type), value, addParam(runner, [], value, type, true)]).toEqual([typeNameOf(type), value, placeholder])
        }
    })

    test('params-without-a-database', () => {
        const runner = new MockQueryRunner(() => undefined)
        let error: unknown
        try {
            addParam(runner, [], 1, 'int', false)
        } catch (e) {
            error = e
        }
        expect(reasonOf(error)).toBe('INVALID_CONFIGURATION')
        runner.useDatabase('sqlite')
        expect(addParam(runner, [], 1, 'int', false)).toBe('?1')
    })

    test('params-on-an-unknown-database', () => {
        const runner = new MockQueryRunner(() => undefined)
        runner.useDatabase('dbase' as any)
        let error: unknown
        try {
            addParam(runner, [], 1, 'int', false)
        } catch (e) {
            error = e
        }
        expect(reasonOf(error)).toBe('UNSUPPORTED_DATABASE')
    })

    test('out-params', () => {
        const oracle = ofDatabase(new MockQueryRunner(() => undefined), 'oracle')
        const params: any[] = []
        expect(addOutParam(oracle, params, 'id', 'int', false)).toBe(':0')
        expect(addOutParam(oracle, params, '', 'int', false)).toBe(':1')
        expect(params).toEqual([{ dir: 3003, as: 'id' }, { dir: 3003 }])
        let error: unknown
        try {
            new MockQueryRunner(() => undefined).addOutParam([], 'id', 'int', queryContextWithoutConnection())
        } catch (e) {
            error = e
        }
        expect(reasonOf(error)).toBe('OUT_PARAMS_NOT_SUPPORTED')
    })

    test('result-columns', () => {
        // The alias, quoted as each database quotes a name, with its closing quote doubled inside; the column, with the
        // type given as its original and requested type, only when it has a type
        const expected: { [database in DatabaseType]: string } = {
            mariaDB: '`My ``Col``]"`',
            mySql: '`My ``Col``]"`',
            oracle: '"My `Col`]"""',
            postgreSql: '"My `Col`]"""',
            sqlite: '"My `Col`]"""',
            sqlServer: '[My `Col`]]"]',
        }
        for (const database of Object.keys(expected) as DatabaseType[]) {
            const runner = ofDatabase(new MockQueryRunner(() => undefined), database)
            const context = queryContextWithoutConnection()
            expect({ database, alias: runner.addResultColumn('My `Col`]"', 'localDate', context) }).toEqual({ database, alias: expected[database] })
            expect(runner.addResultColumn('n', undefined, context)).toBe(
                database === 'sqlServer' ? '[n]' : database === 'mySql' || database === 'mariaDB' ? '`n`' : '"n"',
            )
            expect(context.resultColumns?.map((column) => [column.name, column.path, column.originalType.type, column.requestedType.type])).toEqual([
                ['My `Col`]"', 'My `Col`]"', 'localDate', 'localDate'],
            ])
            expect(context.getResultColumn('My `Col`]"')).toBe(context.resultColumns?.[0])
        }
        let error: unknown
        try {
            new MockQueryRunner(() => undefined).addResultColumn('n', 'int', queryContextWithoutConnection())
        } catch (e) {
            error = e
        }
        expect(reasonOf(error)).toBe('INVALID_CONFIGURATION')
    })

    test('without-a-function-it-answers-as-a-database-without-rows', async () => {
        const runner = ofDatabase(new MockQueryRunner(), 'postgreSql')
        expect(runner.database).toBe('postgreSql')
        expect(runner.queryExecutor).toBe(noopQueryExecutor)
        expect(await runner.executeQuery('selectManyRows', 'select 1', [], queryContextWithoutConnection())).toEqual([])
        expect(await runner.executeQuery('selectOneRow', 'select 1', [], queryContextWithoutConnection())).toBeUndefined()
        expect(await runner.executeQuery('insert', 'insert', [], queryContextWithoutConnection())).toBe(0)
        expect(await runner.executeQuery('update', 'update', [], queryContextWithoutConnection())).toBe(0)
    })

    test('a-subclass-answers-overriding-execute-mocked-query', async () => {
        const seen: string[] = []
        class OrdersMock extends MockQueryRunner {
            protected override executeMockedQuery(type: QueryType, query: string, _params: any[], index: number): any {
                seen.push(index + ' ' + type + ' ' + query)
                if (type === 'selectManyRows') {
                    return [{ id: 1 }]
                }
                return undefined
            }
        }
        const runner = new OrdersMock()
        expect(await runner.executeQuery('selectManyRows', 'select id from orders', [], queryContextWithoutConnection())).toEqual([{ id: 1 }])
        await runner.executeBeginTransaction([], queryContextWithoutConnection())
        await runner.executeCommit([], queryContextWithoutConnection())
        expect(seen).toEqual(['0 selectManyRows select id from orders', '1 beginTransaction begin transaction', '2 commit commit'])
        // What it returns is checked as the result of a function
        class WrongMock extends MockQueryRunner {
            protected override executeMockedQuery(): any {
                return 'not rows'
            }
        }
        expect(reasonOf(await rejectionOf(new WrongMock().executeQuery('selectManyRows', 'q', [], queryContextWithoutConnection())))).toBe(
            'INVALID_MOCKED_VALUE',
        )
    })

    test('sql-errors', () => {
        const plain = new MockQueryRunner(() => undefined)
        const library = new TsSqlProcessingError({ reason: 'NOT_IN_TRANSACTION' }, 'probe')
        expect(plain.isSqlError(library)).toBe(true)
        expect(plain.isSqlError(new Error('app'))).toBe(false)
        expect(plain.getErrorReason(library)).toEqual({ reason: 'NOT_IN_TRANSACTION' })
        expect(plain.getErrorReason(new Error('app'))).toEqual({ reason: 'UNKNOWN' })
        class CustomErrorsMock extends MockQueryRunner {
            override isSqlError(error: unknown): boolean {
                return super.isSqlError(error) || error instanceof RangeError
            }
        }
        const custom = new CustomErrorsMock(() => undefined)
        expect(custom.isSqlError(new RangeError('x'))).toBe(true)
        expect(custom.isSqlError(new Error('x'))).toBe(false)
        expect(custom.isSqlError(library)).toBe(true)
    })

    test('a-null-in-the-rows-is-an-invalid-mocked-value', async () => {
        const runner = new MockQueryRunner(() => [null])

        expect(reasonOf(await rejectionOf(runner.executeQuery('selectManyRows', 'q', [], queryContextWithoutConnection())))).toBe('INVALID_MOCKED_VALUE')
    })

    test('the-rest-of-the-interface', async () => {
        const runner = new MockQueryRunner(() => undefined)
        expect(runner.getNativeRunner()).toBeNull()
        expect(runner.getCurrentNativeConnection()).toBeUndefined()
        expect(await runner.execute(async (connection) => connection)).toBeNull()
        expect(
            await runner.executeCombined(
                async () => 1,
                async () => 2,
            ),
        ).toEqual([1, 2])
        expect(await runner.createResolvedPromise(3)).toBe(3)
        const failure = new Error('x')
        expect(await rejectionOf(runner.createRejectedPromise(failure))).toBe(failure)
        expect([runner.isMocked, runner.lowLevelTransactionManagementSupported, runner.nestedTransactionsSupported]).toEqual([true, true, true])
    })

    test('promise-provider', async () => {
        const executor: MockQueryExecutor = () => ({ id: 1 })
        const runner = ofDatabase(new MockQueryRunner(executor, { promise: SynchronousPromise }), 'sqlite')
        expect(runner.executeQuery('selectOneRow', 'q', [], queryContextWithoutConnection())).toBeInstanceOf(SynchronousPromise)
        expect(runner.createResolvedPromise(1)).toBeInstanceOf(SynchronousPromise)
        expect(await runner.executeQuery('selectOneRow', 'q', [], queryContextWithoutConnection())).toEqual({ id: 1 })
    })
})
