// The context of a query (QueryContext of src/queryRunners/QueryContext.ts): what the query builders record of a query,
// which a query runner receives next to its params, and what a type adapter kept of the query and of a parameter under a
// symbol of its own. A query runner used alone, without a connection, receives an empty one.

import { describe, expect, test } from '../../lib/testRunner.js'
import type { QueryContextImpl } from '#testing'
import { IntType, StringType, type DataTypeClass } from '#ts-sql-query'
import { RealsType } from '#ts-sql-query'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

// The data types of the values of the user, each one a class of the family of its values
abstract class MoneyType extends RealsType<number, 'Money'> {
    static override readonly type = 'Money'
}

function contextBuiltAt(stack: string): QueryContextImpl {
    const source = new Error('source')
    source.stack = stack
    const context = queryContextWithoutConnection()
    context.executionSource = source
    return context
}

describe('QueryRunner functions', () => {
    test('nothing-recorded', () => {
        const context = queryContextWithoutConnection()
        expect(context.executionName).toBeUndefined()
        expect(context.executionMetadata).toBeUndefined()
        expect(context.executionSource).toBeUndefined()
        expect(context.executionStack).toBeUndefined()
        expect(context.functionExecutingQuery).toBeUndefined()
        expect(context.isSelectPageCount).toBe(false)
        expect(context.resultColumns).toBeUndefined()
        expect(context.getResultColumn('id')).toBeUndefined()
        // The configuration it was made with: every context has the one of its connection
        expect(context.connectionConfiguration).toBe(queryContextWithoutConnection().connectionConfiguration)
        expect(context.getParam(0)).toBeUndefined()
        expect(context.getMetadata(Symbol('mark'))).toBeUndefined()
        // Each one is a context of its own
        expect(queryContextWithoutConnection()).not.toBe(context)
    })

    test('execution-name-and-metadata', () => {
        const context = queryContextWithoutConnection()
        context.executionName = 'load users'
        context.executionMetadata = { tag: 1 }
        expect(context.executionName).toBe('load users')
        expect(context.executionMetadata).toEqual({ tag: 1 })
    })

    test('param-types', () => {
        const context = queryContextWithoutConnection()
        const setType = (index: number, type: DataTypeClass, forceTypeCast: boolean) => {
            const param = context.paramAt(index)
            param.setOriginalType(type)
            param.forceTypeCast = forceTypeCast
        }
        setType(0, IntType, true)
        setType(2, MoneyType, false)
        // A type adapter requested to send the third one as a text
        context.paramAt(2).requestedType = StringType
        expect(
            [0, 1, 2].map((index) => {
                const param = context.getParam(index)
                return [param?.originalType, param?.requestedType, param?.forceTypeCast, param?.isValueForColumn]
            }),
        ).toEqual([
            [IntType, IntType, true, false],
            [undefined, undefined, undefined, undefined],
            [MoneyType, StringType, false, false],
        ])
    })

    test('param-metadata-of-its-own-symbol', () => {
        const context = queryContextWithoutConnection()
        const mark = Symbol('mark')
        context.paramAt(1).setMetadata(mark, 'kept')
        expect([context.getParam(0)?.getMetadata(mark), context.getParam(1)?.getMetadata(mark)]).toEqual([undefined, 'kept'])
        expect(context.getParam(1)?.originalType?.type).toBeUndefined()
    })

    test('query-metadata-of-its-own-symbol', () => {
        const context = queryContextWithoutConnection()
        const mark = Symbol('mark')
        context.setMetadata(mark, 'kept')
        expect(context.getMetadata(mark)).toBe('kept')
        expect(context.getMetadata(Symbol('other'))).toBeUndefined()
        expect(queryContextWithoutConnection().getMetadata(mark)).toBeUndefined()
    })

    test('page-count-query', () => {
        const context = queryContextWithoutConnection()
        context.isSelectPageCount = true
        expect(context.isSelectPageCount).toBe(true)
    })

    test('result-columns', () => {
        const context = queryContextWithoutConnection()
        context.resultColumnAt(0, 'id', IntType).name = 'id'
        expect(context.getResultColumn('id')).toEqual({ name: 'id', path: 'id', originalType: IntType, requestedType: IntType })
        expect(context.getResultColumn('name')).toBeUndefined()
    })

    test('function-executing-the-query', () => {
        const context = contextBuiltAt(
            'Error\n    at libraryInternals (/lib/x.js:1:1)\n    at loadUsers (/app/users.ts:10:5)\n    at main (/app/main.ts:3:1)\n',
        )
        expect(context.executionSource).toBeInstanceOf(Error)
        expect(context.executionStack).toContain('loadUsers')
        expect(context.functionExecutingQuery).toEqual({ functionName: 'loadUsers', fileName: '/app/users.ts', lineNumber: '10', positionNumber: '5' })
    })

    test('async-function-executing-the-query', () => {
        const context = contextBuiltAt('Error\n    at libraryInternals (/lib/x.js:1:1)\n    at async loadUsers (/app/users.ts:10)\n')
        expect(context.functionExecutingQuery).toEqual({
            functionName: 'loadUsers',
            fileName: '/app/users.ts',
            lineNumber: '10',
            positionNumber: undefined,
        })
    })

    test('top-level-code-executing-the-query', () => {
        const context = contextBuiltAt('Error\n    at libraryInternals (/lib/x.js:1:1)\n    at /app/script.ts:7:2\n')
        expect(context.functionExecutingQuery).toEqual({
            functionName: undefined,
            fileName: '/app/script.ts',
            lineNumber: '7',
            positionNumber: '2',
        })
    })

    test('anonymous-function-executing-the-query', () => {
        const context = contextBuiltAt('Error\n    at libraryInternals (/lib/x.js:1:1)\n    at <anonymous> (/app/script.ts:7:2)\n')
        expect(context.functionExecutingQuery).toEqual({
            functionName: undefined,
            fileName: '/app/script.ts',
            lineNumber: '7',
            positionNumber: '2',
        })
    })

    test('no-file-to-report', () => {
        expect(contextBuiltAt('Error\n    at libraryInternals (/lib/x.js:1:1)\n    at eval (<anonymous>)\n').functionExecutingQuery).toBeUndefined()
        expect(contextBuiltAt('Error without frames').functionExecutingQuery).toBeUndefined()
    })
})
