// sqlite-wasm binds a JS number that is an integer as a 64-bit integer, so one beyond that range (1e20, 2^63,
// 1.5e300) would wrap without an error. Sqlite3WasmOO1QueryRunner sends it as a real, and the value read back is the
// one sent. An integer beyond the safe range is read as a bigint.

import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { Sqlite3WasmOO1QueryRunner } from '#ts-sql-query/sqlite/sqlite-wasm'
import { isRealDbEnabled } from '../../lib/backends.js'
import { addParam, contextOf } from '../lib/params.js'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'

describe.skipIf(!isRealDbEnabled('sqlite', 'wasm', 'newest', 'sqlite-wasm-OO1'))('Sqlite3WasmOO1QueryRunner: numbers beyond a 64-bit integer', () => {
    let db: import('@sqlite.org/sqlite-wasm').Database | undefined
    let runner: Sqlite3WasmOO1QueryRunner | undefined

    beforeAll(async () => {
        const sqlite3InitModule = (await import('@sqlite.org/sqlite-wasm')).default
        const sqlite3 = await sqlite3InitModule()
        db = new sqlite3.oo1.DB(':memory:', 'c')
        runner = new Sqlite3WasmOO1QueryRunner(db)
        await runner.executeQuery('executeDatabaseSchemaModification', 'create table numbers (v real not null)', [], queryContextWithoutConnection())
    })
    afterAll(() => {
        db?.close()
    })

    const values = [1e20, -1e20, 2 ** 63, -(2 ** 63), 1.5e300, -1.5e300, 1e18, 2 ** 53 + 2, 1.5]

    test('stored-and-read-back', async () => {
        for (const value of values) {
            await runner!.executeQuery('delete', 'delete from numbers', [], queryContextWithoutConnection())
            const params: any[] = []
            await runner!.executeQuery(
                'insert',
                `insert into numbers (v) values (${addParam(runner!, params, value, 'double', false)})`,
                params,
                contextOf(params),
            )
            const read = await runner!.executeQuery('selectOneColumnOneRow', 'select v from numbers', [], queryContextWithoutConnection())
            expect([value, read]).toEqual([value, value])
        }
    })

    test('as-a-value-in-the-query', async () => {
        // An integer within the 64-bit range comes back from an expression as a bigint, as the driver reads an integer
        for (const value of [1e20, -1e20, 2 ** 63, 1.5e300, -1.5e300, 1.5]) {
            const params: any[] = []
            const read = await runner!.executeQuery(
                'selectOneColumnOneRow',
                `select ${addParam(runner!, params, value, 'double', false)}`,
                params,
                contextOf(params),
            )
            expect([value, read]).toEqual([value, value])
        }
    })

    test('an-integer-beyond-the-safe-range-is-read-as-a-bigint', async () => {
        // sqlite-wasm gives an integer beyond 2^53 as a bigint, and one within it as a number
        expect(await runner!.executeQuery('selectOneRow', 'select 9007199254740993 as big, 12 as small', [], queryContextWithoutConnection())).toEqual({
            big: 9007199254740993n,
            small: 12,
        })
    })
})
