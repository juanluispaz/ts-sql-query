// OracleDBQueryRunner reads the expected type of each result column on the params: a column expected as a
// exact decimal or a bigint is fetched as text, with every digit, where oracledb would give a JavaScript number. The
// fetch type handler of the runner answers for every column, so the global settings of oracledb of the application
// (oracledb.fetchTypeHandler, fetchAsString, fetchAsBuffer, maxRows) don't change what the library receives; a DATE or
// a TIMESTAMP is the Date whose UTC getters are its digits, a CLOB is text.

import { fileURLToPath } from 'node:url'
import oracledb from 'oracledb'
import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { OracleDBQueryRunner } from '#ts-sql-query/oracle/oracledb'
import { isRealDbEnabled } from '../../lib/backends.js'
import { BigintType, DoubleType, type QueryResultColumn, type QueryRunner, createQueryContext } from '#ts-sql-query'
import { acquireRunnerTestDatabase } from '../../db/oracle/runners.js'
import { resultOfOwnProcess } from '../../lib/ownProcess.js'
import { DecimalsType } from '#ts-sql-query'
import { contextOf } from '../lib/params.js'

abstract class AmountType extends DecimalsType<string, 'Amount'> {
    static override readonly type = 'Amount'
}

describe.skipIf(!isRealDbEnabled('oracle', 'docker', 'newest', 'oracledb'))('OracleDBQueryRunner: result types', () => {
    let db: Awaited<ReturnType<typeof acquireRunnerTestDatabase>> | undefined
    let connection: oracledb.Connection | undefined
    let runner: QueryRunner | undefined

    beforeAll(async () => {
        db = await acquireRunnerTestDatabase()
        connection = await oracledb.getConnection({ user: db.user, password: db.password, connectString: db.connectString })
        runner = new OracleDBQueryRunner(connection)
    }, 300_000)
    afterAll(async () => {
        await connection?.close()
        await db?.release()
    }, 300_000)

    const sql = 'select cast(12345678901234567890.1234567891 as number(38, 10)) as "amount", cast(-0.25 as number(10, 2)) as "price", 1.5 as "plain" from dual'
    const decimal = (name: string): QueryResultColumn => ({ name, path: name, originalType: AmountType, requestedType: AmountType })
    const double = (name: string): QueryResultColumn => ({ name, path: name, originalType: DoubleType, requestedType: DoubleType })

    function paramsExpecting(columns: QueryResultColumn[]): any[] {
        const params: any[] = []
        contextOf(params).resultColumns = columns
        return params
    }

    test('a-own-decimal-column-is-fetched-as-text', async () => {
        const row = await runner!.executeQuery(
            'selectOneRow',
            sql,
            paramsExpecting([decimal('amount'), decimal('price'), double('plain')]),
            createQueryContext(),
        )
        expect(row).toEqual({ amount: '12345678901234567890.1234567891', price: '-.25', plain: 1.5 })
    })

    test('without-expectations-the-driver-gives-numbers', async () => {
        const row = await runner!.executeQuery('selectOneRow', sql, [], createQueryContext())
        expect(row).toEqual({ amount: 12345678901234567000, price: -0.25, plain: 1.5 })
    })

    test('the-only-column-without-a-name', async () => {
        const params = paramsExpecting([{ name: '', path: '', originalType: AmountType, requestedType: AmountType }])
        expect(
            await runner!.executeQuery(
                'selectOneColumnOneRow',
                'select cast(12345678901234567890.1234567891 as number(38, 10)) from dual',
                params,
                contextOf(params),
            ),
        ).toBe('12345678901234567890.1234567891')
    })

    test('a-bigint-column-is-fetched-as-text', async () => {
        const params = paramsExpecting([{ name: 'big', path: 'big', originalType: BigintType, requestedType: BigintType }, double('plain')])
        const row = await runner!.executeQuery(
            'selectOneRow',
            'select cast(123456789012345678901 as number(21)) as "big", 1.5 as "plain" from dual',
            params,
            contextOf(params),
        )
        expect(row).toEqual({ big: '123456789012345678901', plain: 1.5 })
    })

    test('the-global-settings-of-oracledb-are-not-applied', () => {
        // The settings are set in a process of its own, never in the process of the tests
        const connection = JSON.stringify({ user: db!.user, password: db!.password, connectString: db!.connectString })
        expect(resultOfOwnProcess(fileURLToPath(new URL('./ownProcess/globalSettingsOfOracleDB.ts', import.meta.url)), { args: [connection] })).toEqual({
            row: { amount: '12345678901234567890.1234567891', price: -0.25, plain: 1.5 },
            dates: { d: { isDate: true, iso: '2024-01-14T00:00:00.000Z' }, ts: { isDate: true, iso: '2024-01-14T09:15:30.123Z' } },
            rows: [{ n: 1 }, { n: 2 }, { n: 3 }],
        })
    }, 60_000)

    test('a-clob-is-fetched-as-text', async () => {
        const row = await runner!.executeQuery('selectOneRow', `select to_clob('some text') as "c" from dual`, [], createQueryContext())
        expect(row).toEqual({ c: 'some text' })
    })
})
