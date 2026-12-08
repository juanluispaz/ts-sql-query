// OracleDBQueryRunner reads the expected type of each result column from the context of the query: a column expected as a
// exact decimal or a bigint is fetched as text, with every digit, where oracledb would give a JavaScript number. The
// fetch type handler of the runner answers for every column, so the global settings of oracledb of the application
// (oracledb.fetchTypeHandler, fetchAsString, fetchAsBuffer, maxRows) don't change what the library receives; a DATE or
// a TIMESTAMP is the Date whose UTC getters are its digits, a CLOB is text.

import { fileURLToPath } from 'node:url'
import oracledb from 'oracledb'
import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { OracleDBQueryRunner } from '#ts-sql-query/oracle/oracledb'
import { isRealDbEnabled } from '../../lib/backends.js'
import {
    BigintType,
    DoubleType,
    type ExecutableQueryType,
    InterceptorQueryRunner,
    type QueryContext,
    type DataTypeClass,
    type QueryResultOf,
    type QueryRunner,
} from '#ts-sql-query'
import { acquireRunnerTestDatabase } from '../../db/oracle/runners.js'
import { resultOfOwnProcess } from '../../lib/ownProcess.js'
import { DecimalsType } from '#ts-sql-query'
import { addParam, contextOf } from '../lib/params.js'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

/** A column of the result, by its name (also its path) and its type */
type ExpectedColumn = [name: string, type: DataTypeClass]

abstract class AmountType extends DecimalsType<string, 'Amount'> {
    static override readonly type = 'Amount'
}

/** A wrapper that gives the query runner a copy of the params, with the context it received */
class CopyingParams extends InterceptorQueryRunner<undefined> {
    override executeQuery<TYPE extends ExecutableQueryType>(
        queryType: TYPE,
        query: string,
        params: readonly unknown[],
        context: QueryContext,
    ): Promise<QueryResultOf<TYPE>> {
        return super.executeQuery(
            queryType,
            query,
            params.map((param) => param),
            context,
        )
    }
    onQuery(): undefined {
        return undefined
    }
    onQueryResult(): void {}
    onQueryError(): void {}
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
    const decimal = (name: string): ExpectedColumn => [name, AmountType]
    const double = (name: string): ExpectedColumn => [name, DoubleType]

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

    test('a-own-decimal-column-is-fetched-as-text', async () => {
        const params = paramsExpecting([decimal('amount'), decimal('price'), double('plain')])
        const row = await runner!.executeQuery('selectOneRow', sql, params, contextOf(params))
        expect(row).toEqual({ amount: '12345678901234567890.1234567891', price: '-.25', plain: 1.5 })
    })

    test('without-expectations-the-driver-gives-numbers', async () => {
        const row = await runner!.executeQuery('selectOneRow', sql, [], queryContextWithoutConnection())
        expect(row).toEqual({ amount: 12345678901234567000, price: -0.25, plain: 1.5 })
    })

    test('a-decimal-of-sql-written-by-hand-declared-with-add-result-column-is-fetched-as-text', async () => {
        // The alias addResultColumn gives is quoted, so the key is the name given, not upper-cased as a plain alias
        const context = queryContextWithoutConnection()
        const amount = runner!.addResultColumn('amount', 'stringDecimal', context)
        const row = await runner!.executeQuery(
            'selectOneRow',
            `select cast(12345678901234567890.1234567891 as number(38, 10)) as ${amount}, 1.5 as plain from dual`,
            [],
            context,
        )
        expect(amount).toBe('"amount"')
        expect(row).toEqual({ amount: '12345678901234567890.1234567891', PLAIN: 1.5 })
    })

    test('the-only-column-without-a-name', async () => {
        const params = paramsExpecting([['', AmountType]])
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
        const params = paramsExpecting([['big', BigintType], double('plain')])
        const row = await runner!.executeQuery(
            'selectOneRow',
            'select cast(123456789012345678901 as number(21)) as "big", 1.5 as "plain" from dual',
            params,
            contextOf(params),
        )
        expect(row).toEqual({ big: '123456789012345678901', plain: 1.5 })
    })

    test('a-wrapper-that-copies-the-params-and-passes-the-context-sends-and-reads-the-same', async () => {
        // A decimal expected as text, and a localDateTime parameter: oracledb binds it with the type its context gives
        const params = paramsExpecting([decimal('amount'), double('plain')])
        const at = addParam(runner!, params, new Date(Date.UTC(2024, 0, 15, 10, 30, 15)), 'localDateTime', false)
        const query = `select cast(12345678901234567890.1234567891 as number(38, 10)) as "amount", dump(${at}) as "sent", to_char(${at}, 'YYYY-MM-DD HH24:MI:SS') as "text", 1.5 as "plain" from dual`
        const direct = await runner!.executeQuery('selectOneRow', query, params, contextOf(params))
        const copied = await new CopyingParams(runner!).executeQuery('selectOneRow', query, params, contextOf(params))
        expect(copied).toEqual(direct)
        expect(copied).toMatchObject({ amount: '12345678901234567890.1234567891', text: '2024-01-15 10:30:15', plain: 1.5 })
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
        const row = await runner!.executeQuery('selectOneRow', `select to_clob('some text') as "c" from dual`, [], queryContextWithoutConnection())
        expect(row).toEqual({ c: 'some text' })
    })
})
