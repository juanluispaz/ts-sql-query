// The process of the case of the global settings of oracledb of OracleDBResultTypes.test.ts: it sets
// oracledb.fetchTypeHandler, fetchAsString, fetchAsBuffer and maxRows in its own process, as an application may, runs
// three queries with OracleDBQueryRunner on a connection to the database of the argument ({ user, password,
// connectString }), and prints what each gave (a Date as whether it is a Date and its ISO text).

import oracledb from 'oracledb'
import { OracleDBQueryRunner } from '#ts-sql-query/oracle/oracledb'
import { queryContextOf } from '#testing'
import { DecimalsType, DoubleType, type QueryResultColumn } from '#ts-sql-query'
import { printResult } from '../../../lib/ownProcess.js'

abstract class AmountType extends DecimalsType<string, 'Amount'> {
    static override readonly type = 'Amount'
}

const decimal = (name: string): QueryResultColumn => ({ name, path: name, originalType: AmountType, requestedType: AmountType })
const double = (name: string): QueryResultColumn => ({ name, path: name, originalType: DoubleType, requestedType: DoubleType })

function dateOf(value: unknown): { isDate: boolean; iso: string } {
    return { isDate: value instanceof Date, iso: value instanceof Date ? value.toISOString() : String(value) }
}

function paramsExpecting(columns: QueryResultColumn[]): any[] {
    const params: any[] = []
    queryContextOf(params).resultColumns = columns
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
    const row = await runner.executeQuery('selectOneRow', sql, paramsExpecting([decimal('amount'), double('price'), double('plain')]))
    const dates = (await runner.executeQuery(
        'selectOneRow',
        `select date '2024-01-14' as "d", timestamp '2024-01-14 09:15:30.123' as "ts" from dual`,
        [],
    )) as Record<string, unknown>
    const rows = await runner.executeQuery('selectManyRows', 'select level as "n" from dual connect by level <= 3', [])
    printResult({ row, dates: { d: dateOf(dates['d']), ts: dateOf(dates['ts']) }, rows })
} finally {
    await connection.close()
}
