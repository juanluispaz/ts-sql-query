// A money column: the columns declare their SQL data type money, so the value is read as an exact number, every digit,
// with its 4 decimals (SQL Server writes a money as a text with 2 decimals unless it is asked for the 4).
// exact_amount.cash is a money with 4 decimals: row 1 has the largest one, 922337203685477.5807, row 2 -12.3456,
// row 3 0, row 4 none and row 5 1234.5678.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { Table } from '../../../../../src/Table.js'
import { scaledBigInt, withSqlDataType, type ScaledBigInt } from '../../../../../src/exports/v2/index.js'
import { DBConnection } from '../../domain/connection.js'
import { ctx } from './setup.js'

const tCash = new class TCash extends Table<DBConnection, 'TCash'> {
    id      = this.primaryKey('id', 'int')
    text    = this.optionalColumn('cash', 'stringDecimal', withSqlDataType({ family: 'money', scale: 4 }))
    scaled  = this.optionalColumn('cash', 'ScaledBigInt<4>', withSqlDataType({ family: 'money', scale: 4 }))
    number  = this.optionalColumn('cash', 'double', withSqlDataType({ family: 'money', scale: 4 }))
    constructor() { super('exact_amount') }
}()

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => { ctx.reset() })

    test('money/reads-every-digit-as-a-string-decimal', async () => {
        const expected = [
            { id: 1, cash: '922337203685477.5807' },
            { id: 2, cash: '-12.3456' },
            { id: 3, cash: '0.0000' },
            { id: 4 },
            { id: 5, cash: '1234.5678' },
        ]
        ctx.mockNext([
            { id: 1, cash: '922337203685477.5807' },
            { id: 2, cash: '-12.3456' },
            { id: 3, cash: '0.0000' },
            { id: 4, cash: null },
            { id: 5, cash: '1234.5678' },
        ])
        const rows = await ctx.conn.selectFrom(tCash)
            .select({ id: tCash.id, cash: tCash.text })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, convert(nvarchar(41), cash, 2) as cash from exact_amount order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: number; cash?: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('money/reads-every-digit-as-a-scaled-bigint', async () => {
        const expected = [
            { id: 1, cash: scaledBigInt(9223372036854775807n, 4) },
            { id: 2, cash: scaledBigInt(-123456n, 4) },
            { id: 5, cash: scaledBigInt(12345678n, 4) },
        ]
        ctx.mockNext([
            { id: 1, cash: '922337203685477.5807' },
            { id: 2, cash: '-12.3456' },
            { id: 5, cash: '1234.5678' },
        ])
        const rows = await ctx.conn.selectFrom(tCash)
            .where(tCash.id.in([1, 2, 5]))
            .select({ id: tCash.id, cash: tCash.scaled })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, convert(nvarchar(41), cash, 2) as cash from exact_amount where id in (@0, @1, @2) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
            5,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; cash?: ScaledBigInt<4> }>>>()
        expect(rows).toEqual(expected)
    })

    test('money/reads-as-a-double', async () => {
        const expected = [
            { id: 2, cash: -12.3456 },
            { id: 5, cash: 1234.5678 },
        ]
        ctx.mockNext([
            { id: 2, cash: -12.3456 },
            { id: 5, cash: 1234.5678 },
        ])
        const rows = await ctx.conn.selectFrom(tCash)
            .where(tCash.id.in([2, 5]))
            .select({ id: tCash.id, cash: tCash.number })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cash as cash from exact_amount where id in (@0, @1) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            5,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; cash?: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('money/reads-every-digit-in-an-array-aggregate', async () => {
        const expected = ['-12.3456', '1234.5678', '922337203685477.5807']
        ctx.mockNext(JSON.stringify(['-12.3456', '1234.5678', '922337203685477.5807']))
        const values = await ctx.conn.selectFrom(tCash)
            .where(tCash.id.in([1, 2, 5]))
            .selectOneColumn(ctx.conn.aggregateAsArrayOfOneColumn(tCash.text))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select concat('[', string_agg(isnull('"' + convert(nvarchar(41), cash, 2) + '"', 'null'), ','), ']') as result from exact_amount where id in (@0, @1, @2)"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
            5,
          ]
        `)
        assertType<Exact<typeof values, string[]>>()
        expect([...values].sort((a, b) => Number(a) - Number(b))).toEqual(expected)
    })

    test('money/reads-as-a-double-in-an-array-aggregate', async () => {
        const expected = [-12.3456, 1234.5678]
        ctx.mockNext(JSON.stringify([-12.3456, 1234.5678]))
        const values = await ctx.conn.selectFrom(tCash)
            .where(tCash.id.in([2, 5]))
            .selectOneColumn(ctx.conn.aggregateAsArrayOfOneColumn(tCash.number))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select concat('[', string_agg(isnull(convert(nvarchar(41), cash, 2), 'null'), ','), ']') as result from exact_amount where id in (@0, @1)"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            5,
          ]
        `)
        assertType<Exact<typeof values, number[]>>()
        expect([...values].sort((a, b) => a - b)).toEqual(expected)
    })

    test('money/writes-a-scaled-bigint-and-reads-it-back', async () => {
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            const updated = await ctx.conn.update(tCash)
                .set({ scaled: scaledBigInt(-98765432109n, 4) })
                .where(tCash.id.equals(3))
                .executeUpdate()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"update exact_amount set cash = @0 where id = @1"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "-9876543.2109",
                3,
              ]
            `)
            expect(updated).toBe(1)

            ctx.mockNext('-9876543.2109')
            const value = await ctx.conn.selectFrom(tCash)
                .where(tCash.id.equals(3))
                .selectOneColumn(tCash.text)
                .executeSelectOne()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"select convert(nvarchar(41), cash, 2) as result from exact_amount where id = @0"`)
            assertType<Exact<typeof value, string | null>>()
            expect(value).toBe('-9876543.2109')
        })
    })
})
