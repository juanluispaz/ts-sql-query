// The process of the case of the global settings of oracledb of OracleDBResultTypes.test.ts: it sets
// oracledb.fetchTypeHandler, fetchAsString, fetchAsBuffer and maxRows in its own process, as an application may, runs
// three queries with OracleDBQueryRunner on a connection to the database of the argument ({ user, password,
// connectString }), and prints the whole rows each gave (each column of the dates as whether it is a Date and its
// ISO text).

import oracledb from 'oracledb'
import { OracleDBQueryRunner } from '#ts-sql-query/oracle/oracledb'
import { type DataTypeClass, DecimalsType, DoubleType } from '#ts-sql-query'
import { printResult } from '../../../lib/ownProcess.js'
import { contextOf } from '../../lib/params.js'
import { queryContextWithoutConnection } from '../../../lib/queryContextWithoutConnection.js'

/** A column of the result, by its name (also its path) and its type */
type ExpectedColumn = [name: string, type: DataTypeClass]

abstract class AmountType extends DecimalsType<string, 'Amount'> {
    static override readonly type = 'Amount'
}

const decimal = (name: string): ExpectedColumn => [name, AmountType]
const double = (name: string): ExpectedColumn => [name, DoubleType]

function dateOf(value: unknown): { isDate: boolean; iso: string } {
    return { isDate: value instanceof Date, iso: value instanceof Date ? value.toISOString() : String(value) }
}

function paramsExpecting(columns: ExpectedColumn[]): any[] {
    // Each column as a query of the library declares it, with its path, its type and its name
    const params: any[] = []
    const context = contextOf(params)
    for (let i = 0; i < columns.length; i++) {
        const [name, type] = columns[i]!
        context.resultColumnAt(i, name, type).name = name
    }
    return params
}

oracledb.fetchTypeHandler = (metadata) =>
    metadata.name === 'plain' || metadata.name === 'amount' ? { converter: (value: unknown) => 'global ' + String(value) } : undefined
oracledb.fetchAsString = [oracledb.NUMBER, oracledb.DATE]
oracledb.fetchAsBuffer = [oracledb.BLOB]
oracledb.maxRows = 1

const connection = await oracledb.getConnection(JSON.parse(process.argv[2]!) as oracledb.ConnectionAttributes)
try {
    const runner = new OracleDBQueryRunner(connection)
    const sql = 'select cast(12345678901234567890.1234567891 as number(38, 10)) as "amount", cast(-0.25 as number(10, 2)) as "price", 1.5 as "plain" from dual'
    const params = paramsExpecting([decimal('amount'), double('price'), double('plain')])
    const row = await runner.executeQuery('selectOneRow', sql, params, contextOf(params))
    const dates = (await runner.executeQuery(
        'selectOneRow',
        `select date '2024-01-14' as "d", timestamp '2024-01-14 09:15:30.123' as "ts" from dual`,
        [],
        queryContextWithoutConnection(),
    )) as Record<string, unknown>
    const rows = await runner.executeQuery('selectManyRows', 'select level as "n" from dual connect by level <= 3', [], queryContextWithoutConnection())
    // Every column of the row, so that one more fails the comparison
    const datesRow: Record<string, { isDate: boolean; iso: string }> = {}
    for (const [name, value] of Object.entries(dates)) datesRow[name] = dateOf(value)
    printResult({ row, dates: datesRow, rows })
} finally {
    await connection.close()
}
