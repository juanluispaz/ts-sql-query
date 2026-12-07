// Every QueryRunner method that executes something, with the shape of what it
// returns: the wrapper tests (Chained, Interceptor, Logging, ConsoleLog) call
// each one through the wrapper, and the MockQueryRunner test checks its shape
// gate for each.

import type { QueryRunner, QueryType } from '#ts-sql-query'
import { contextOf } from './params.js'

/**
 * - row: a plain object, or nothing
 * - rows: an array of plain objects
 * - value: anything (one column, an id, a function's result)
 * - values: an array
 * - count: a number
 * - none: nothing (procedures, DDL, transaction control)
 */
export type ResultShape = 'row' | 'rows' | 'value' | 'values' | 'count' | 'none'

export interface RunnerCall {
    readonly type: QueryType
    readonly shape: ResultShape
    readonly call: (runner: QueryRunner, query: string, params: any[]) => Promise<unknown>
}

export const QUERY_CALLS: readonly RunnerCall[] = [
    { type: 'selectOneRow', shape: 'row', call: (r, q, p) => r.executeQuery('selectOneRow', q, p, contextOf(p)) },
    { type: 'selectManyRows', shape: 'rows', call: (r, q, p) => r.executeQuery('selectManyRows', q, p, contextOf(p)) },
    { type: 'selectOneColumnOneRow', shape: 'value', call: (r, q, p) => r.executeQuery('selectOneColumnOneRow', q, p, contextOf(p)) },
    { type: 'selectOneColumnManyRows', shape: 'values', call: (r, q, p) => r.executeQuery('selectOneColumnManyRows', q, p, contextOf(p)) },
    { type: 'insert', shape: 'count', call: (r, q, p) => r.executeQuery('insert', q, p, contextOf(p)) },
    { type: 'insertReturningLastInsertedId', shape: 'value', call: (r, q, p) => r.executeQuery('insertReturningLastInsertedId', q, p, contextOf(p)) },
    {
        type: 'insertReturningMultipleLastInsertedId',
        shape: 'values',
        call: (r, q, p) => r.executeQuery('insertReturningMultipleLastInsertedId', q, p, contextOf(p)),
    },
    { type: 'insertReturningOneRow', shape: 'row', call: (r, q, p) => r.executeQuery('insertReturningOneRow', q, p, contextOf(p)) },
    { type: 'insertReturningManyRows', shape: 'rows', call: (r, q, p) => r.executeQuery('insertReturningManyRows', q, p, contextOf(p)) },
    { type: 'insertReturningOneColumnOneRow', shape: 'value', call: (r, q, p) => r.executeQuery('insertReturningOneColumnOneRow', q, p, contextOf(p)) },
    { type: 'insertReturningOneColumnManyRows', shape: 'values', call: (r, q, p) => r.executeQuery('insertReturningOneColumnManyRows', q, p, contextOf(p)) },
    { type: 'update', shape: 'count', call: (r, q, p) => r.executeQuery('update', q, p, contextOf(p)) },
    { type: 'updateReturningOneRow', shape: 'row', call: (r, q, p) => r.executeQuery('updateReturningOneRow', q, p, contextOf(p)) },
    { type: 'updateReturningManyRows', shape: 'rows', call: (r, q, p) => r.executeQuery('updateReturningManyRows', q, p, contextOf(p)) },
    { type: 'updateReturningOneColumnOneRow', shape: 'value', call: (r, q, p) => r.executeQuery('updateReturningOneColumnOneRow', q, p, contextOf(p)) },
    { type: 'updateReturningOneColumnManyRows', shape: 'values', call: (r, q, p) => r.executeQuery('updateReturningOneColumnManyRows', q, p, contextOf(p)) },
    { type: 'delete', shape: 'count', call: (r, q, p) => r.executeQuery('delete', q, p, contextOf(p)) },
    { type: 'deleteReturningOneRow', shape: 'row', call: (r, q, p) => r.executeQuery('deleteReturningOneRow', q, p, contextOf(p)) },
    { type: 'deleteReturningManyRows', shape: 'rows', call: (r, q, p) => r.executeQuery('deleteReturningManyRows', q, p, contextOf(p)) },
    { type: 'deleteReturningOneColumnOneRow', shape: 'value', call: (r, q, p) => r.executeQuery('deleteReturningOneColumnOneRow', q, p, contextOf(p)) },
    { type: 'deleteReturningOneColumnManyRows', shape: 'values', call: (r, q, p) => r.executeQuery('deleteReturningOneColumnManyRows', q, p, contextOf(p)) },
    { type: 'executeProcedure', shape: 'none', call: (r, q, p) => r.executeQuery('executeProcedure', q, p, contextOf(p)) },
    { type: 'executeFunction', shape: 'value', call: (r, q, p) => r.executeQuery('executeFunction', q, p, contextOf(p)) },
    { type: 'executeDatabaseSchemaModification', shape: 'none', call: (r, q, p) => r.executeQuery('executeDatabaseSchemaModification', q, p, contextOf(p)) },
    { type: 'executeConnectionConfiguration', shape: 'none', call: (r, q, p) => r.executeQuery('executeConnectionConfiguration', q, p, contextOf(p)) },
]

/** A value of the given shape, as a mock would return it. */
export function sampleResult(shape: ResultShape): unknown {
    switch (shape) {
        case 'row':
            return { id: 1 }
        case 'rows':
            return [{ id: 1 }, { id: 2 }]
        case 'value':
            return 7
        case 'values':
            return [1, 2]
        case 'count':
            return 3
        case 'none':
            return undefined
    }
}
