// A DecimalsType parameter added by hand to a query written by hand, on every MariaDB query runner (mariadb, its pool,
// Bun SQL): it is cast to a decimal with the digits of the value, so the database computes with every digit instead
// of a double, and a value beyond decimal(65, 30) is rejected before anything is sent. Added without its type, it is
// a text, which the database computes as a double.

import mariadb from 'mariadb'
import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { MariaDBQueryRunner } from '#ts-sql-query/mariadb/mariadb'
import { isRealDbEnabled } from '../../lib/backends.js'
import { acquireRunnerTestDatabase } from '../../db/mariadb/runners.js'
import { DecimalsType, TsSqlError } from '#ts-sql-query'
import { contextOf } from '../lib/params.js'

// The data types of the user the parameters are of, each one a class of the family of its values
abstract class AmountType extends DecimalsType<string, 'Amount'> {
    static override readonly type = 'Amount'
}

// 30 digits, 10 of them decimals: a double keeps about 16
const exact = '12345678901234567890.1234567891'

describe.skipIf(!isRealDbEnabled('mariadb', 'docker', 'newest', 'mariadb'))('MariaDB query runners: an exact decimal parameter in hand-written SQL', () => {
    let db: Awaited<ReturnType<typeof acquireRunnerTestDatabase>> | undefined
    let connection: Awaited<ReturnType<typeof mariadb.createConnection>> | undefined
    let runner: MariaDBQueryRunner | undefined

    beforeAll(async () => {
        db = await acquireRunnerTestDatabase()
        connection = await mariadb.createConnection({ host: db.host, port: db.port, user: db.user, password: db.password, database: db.database })
        runner = new MariaDBQueryRunner(connection)
    }, 300_000)
    afterAll(async () => {
        await connection?.end()
        await db?.release()
    }, 300_000)

    test('computes-with-every-digit', async () => {
        const params: any[] = []
        const placeholder = runner!.addParam(params, exact, AmountType, contextOf(params))
        expect(placeholder).toBe('cast(? as decimal(30, 10))')
        expect(await runner!.executeQuery('selectOneColumnOneRow', `select cast(${placeholder} + 0 as char)`, params, contextOf(params))).toBe(exact)
    })

    test('without-a-type-the-text-is-computed-as-a-double', async () => {
        const params: any[] = []
        const placeholder = runner!.addParam(params, exact, undefined, contextOf(params))
        expect(placeholder).toBe('?')
        expect(await runner!.executeQuery('selectOneColumnOneRow', `select cast(${placeholder} + 0 as char)`, params, contextOf(params))).not.toBe(exact)
    })

    test('a-value-beyond-the-widest-decimal-is-rejected', () => {
        const params: any[] = []
        let error: unknown
        try {
            runner!.addParam(params, '1.' + '1'.repeat(31), AmountType, contextOf(params))
        } catch (e) {
            error = e
        }
        expect(error instanceof TsSqlError ? error.errorReason : undefined).toEqual({
            reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE',
            value: '1.' + '1'.repeat(31),
            typeName: 'Amount',
            paramIndex: 0,
        })
        expect(params).toEqual([])
    })
})
