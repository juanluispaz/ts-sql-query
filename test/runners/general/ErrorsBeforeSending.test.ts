// What a query runner finds wrong before it sends a query (a driverTypeOf that gives what the driver can't bind, or
// that throws) rejects the promise of executeQuery, as an error of the driver does: it never throws from the call, so
// an InterceptorQueryRunner around it sees the error in its onQueryError. The drivers are stand-ins that answer with no
// rows and count the calls they receive: nothing reaches them.

import type { ConnectionPool } from 'mssql'
import type { Connection as OracleConnection } from 'oracledb'
import type { PGlite } from '@electric-sql/pglite'
import { describe, expect, test } from '../../lib/testRunner.js'
import { InterceptorQueryRunner, TsSqlError, type QueryRunner, type QueryType } from '#ts-sql-query'
import { MssqlPoolQueryRunner } from '#ts-sql-query/sqlserver/mssql'
import { OracleDBQueryRunner } from '#ts-sql-query/oracle/oracledb'
import { PgLiteQueryRunner } from '#ts-sql-query/postgresql/pglite'
import { addParam, contextOf } from '../lib/params.js'

const failure = new Error('driverTypeOf failed')

/** Keeps the type of each query that ended, and its error */
class ErrorRecorder extends InterceptorQueryRunner<undefined> {
    readonly errors: Array<{ queryType: QueryType; error: unknown }> = []
    onQuery(): undefined {
        return undefined
    }
    onQueryResult(): void {}
    onQueryError(queryType: QueryType, _query: string, _params: readonly unknown[], error: unknown): void {
        this.errors.push({ queryType, error })
    }
}

/** The calls a stand-in of a driver received to execute a query */
interface Calls {
    count: number
}

/** A pool of mssql whose requests answer with no rows */
function mssqlPool(calls: Calls): ConnectionPool {
    return {
        request: () => ({
            input: () => undefined,
            query: () => {
                calls.count++
                return Promise.resolve({ recordset: [], rowsAffected: [0] })
            },
        }),
    } as unknown as ConnectionPool
}

/** A connection of oracledb that answers with no rows */
function oracleConnection(calls: Calls): OracleConnection {
    return {
        execute: () => {
            calls.count++
            return Promise.resolve({ rows: [], rowsAffected: 0 })
        },
    } as unknown as OracleConnection
}

/** A database of PGlite that answers with no rows */
function pgliteDatabase(calls: Calls): PGlite {
    return {
        query: () => {
            calls.count++
            return Promise.resolve({ rows: [], affectedRows: 0, fields: [] })
        },
    } as unknown as PGlite
}

/** Runs a query with one parameter through an InterceptorQueryRunner around the query runner */
function executedThroughAnInterceptor(runner: QueryRunner, queryType: 'selectManyRows' | 'update'): { recorder: ErrorRecorder; execution: Promise<unknown> } {
    const recorder = new ErrorRecorder(runner)
    const params: unknown[] = []
    const placeholder = addParam(runner, params, 1, 'int', false)
    let execution: Promise<unknown>
    try {
        execution = recorder.executeQuery(queryType, 'select ' + placeholder, params, contextOf(params))
    } catch (error) {
        execution = Promise.resolve({ thrownFromTheCall: error })
    }
    return { recorder, execution }
}

async function rejectionOf(execution: Promise<unknown>): Promise<unknown> {
    try {
        return { resolved: await execution }
    } catch (error) {
        return error
    }
}

describe('ErrorsBeforeSending', () => {
    for (const queryType of ['selectManyRows', 'update'] as const) {
        test('MssqlPoolQueryRunner/a-driverTypeOf-that-is-not-a-type-of-mssql-rejects-the-promise/' + queryType, async () => {
            const calls: Calls = { count: 0 }
            const runner = new MssqlPoolQueryRunner(mssqlPool(calls), { driverTypeOf: () => 'Money' })
            const { recorder, execution } = executedThroughAnInterceptor(runner, queryType)
            const error = await rejectionOf(execution)
            expect(error instanceof TsSqlError ? error.errorReason : error).toEqual({ reason: 'INVALID_CONFIGURATION', name: 'driverTypeOf', value: 'Money' })
            expect(recorder.errors).toEqual([{ queryType, error }])
            expect(calls.count).toBe(0)
        })

        test('OracleDBQueryRunner/a-driverTypeOf-that-throws-rejects-the-promise/' + queryType, async () => {
            const calls: Calls = { count: 0 }
            const runner = new OracleDBQueryRunner(oracleConnection(calls), {
                driverTypeOf: () => {
                    throw failure
                },
            })
            const { recorder, execution } = executedThroughAnInterceptor(runner, queryType)
            expect(await rejectionOf(execution)).toBe(failure)
            expect(recorder.errors).toEqual([{ queryType, error: failure }])
            expect(calls.count).toBe(0)
        })

        test('PgLiteQueryRunner/a-driverTypeOf-that-throws-rejects-the-promise/' + queryType, async () => {
            const calls: Calls = { count: 0 }
            const runner = new PgLiteQueryRunner(pgliteDatabase(calls), {
                driverTypeOf: () => {
                    throw failure
                },
            })
            const { recorder, execution } = executedThroughAnInterceptor(runner, queryType)
            expect(await rejectionOf(execution)).toBe(failure)
            expect(recorder.errors).toEqual([{ queryType, error: failure }])
            expect(calls.count).toBe(0)
        })

        test('the-stand-ins-of-the-drivers-receive-the-query-when-nothing-fails/' + queryType, async () => {
            const calls: Calls = { count: 0 }
            const runners: QueryRunner[] = [
                new MssqlPoolQueryRunner(mssqlPool(calls)),
                new OracleDBQueryRunner(oracleConnection(calls)),
                new PgLiteQueryRunner(pgliteDatabase(calls)),
            ]
            for (const runner of runners) {
                const { recorder, execution } = executedThroughAnInterceptor(runner, queryType)
                await execution
                expect(recorder.errors).toEqual([])
            }
            expect(calls.count).toBe(3)
        })
    }
})
