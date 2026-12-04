// A money column: the columns declare their SQL data type money, so the value is read as an exact number, every digit,
// whatever the text the database gives for a money (PostgreSQL writes it as a currency of its locale, `$12.34`).
// exact_amount.cash is a money with 2 decimals: row 1 has the largest one, 92233720368547758.07, row 2 -1234567.89,
// row 3 0, row 4 none and row 5 12.34.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { Table } from '../../../../../src/Table.js'
import { scaledBigInt, withSqlDataType, type ScaledBigInt } from '../../../../../src/exports/v2/index.js'
import { DBConnection } from '../../domain/connection.js'
import { ctx } from './setup.js'

const tCash = new class TCash extends Table<DBConnection, 'TCash'> {
    id      = this.primaryKey('id', 'int')
    text    = this.optionalColumn('cash', 'stringDecimal', withSqlDataType({ family: 'money' }))
    scaled  = this.optionalColumn('cash', 'ScaledBigInt<2>', withSqlDataType({ family: 'money' }))
    number  = this.optionalColumn('cash', 'double', withSqlDataType({ family: 'money' }))
    constructor() { super('exact_amount') }
}()

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => { ctx.reset() })

    test('money/reads-every-digit-as-a-string-decimal', async () => {
        const expected = [
            { id: 1, cash: '92233720368547758.07' },
            { id: 2, cash: '-1234567.89' },
            { id: 3, cash: '0.00' },
            { id: 4 },
            { id: 5, cash: '12.34' },
        ]
        ctx.mockNext([
            { id: 1, cash: '92233720368547758.07' },
            { id: 2, cash: '-1234567.89' },
            { id: 3, cash: '0.00' },
            { id: 4, cash: null },
            { id: 5, cash: '12.34' },
        ])
        const rows = await ctx.conn.selectFrom(tCash)
            .select({ id: tCash.id, cash: tCash.text })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, (cash)::numeric as cash from exact_amount order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: number; cash?: string }>>>()
        expect(rows).toEqual(expected)
    })

    test('money/reads-every-digit-as-a-scaled-bigint', async () => {
        const expected = [
            { id: 1, cash: scaledBigInt(9223372036854775807n, 2) },
            { id: 2, cash: scaledBigInt(-123456789n, 2) },
            { id: 5, cash: scaledBigInt(1234n, 2) },
        ]
        ctx.mockNext([
            { id: 1, cash: '92233720368547758.07' },
            { id: 2, cash: '-1234567.89' },
            { id: 5, cash: '12.34' },
        ])
        const rows = await ctx.conn.selectFrom(tCash)
            .where(tCash.id.in([1, 2, 5]))
            .select({ id: tCash.id, cash: tCash.scaled })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, (cash)::numeric as cash from exact_amount where id in ($1, $2, $3) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
            5,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; cash?: ScaledBigInt<2> }>>>()
        expect(rows).toEqual(expected)
    })

    test('money/reads-as-a-double', async () => {
        const expected = [
            { id: 2, cash: -1234567.89 },
            { id: 5, cash: 12.34 },
        ]
        ctx.mockNext([
            { id: 2, cash: -1234567.89 },
            { id: 5, cash: 12.34 },
        ])
        const rows = await ctx.conn.selectFrom(tCash)
            .where(tCash.id.in([2, 5]))
            .select({ id: tCash.id, cash: tCash.number })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, (cash)::numeric as cash from exact_amount where id in ($1, $2) order by id"`)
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
        const expected = ['-1234567.89', '12.34', '92233720368547758.07']
        ctx.mockNext(JSON.stringify(['-1234567.89', '12.34', '92233720368547758.07']))
        const values = await ctx.conn.selectFrom(tCash)
            .where(tCash.id.in([1, 2, 5]))
            .selectOneColumn(ctx.conn.aggregateAsArrayOfOneColumn(tCash.text))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select (json_agg((cash)::numeric))::text as result from exact_amount where id in ($1, $2, $3)"`)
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
        const expected = [-1234567.89, 12.34]
        ctx.mockNext(JSON.stringify([-1234567.89, 12.34]))
        const values = await ctx.conn.selectFrom(tCash)
            .where(tCash.id.in([2, 5]))
            .selectOneColumn(ctx.conn.aggregateAsArrayOfOneColumn(tCash.number))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select (json_agg((cash)::numeric))::text as result from exact_amount where id in ($1, $2)"`)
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
                .set({ scaled: scaledBigInt(-987654321n, 2) })
                .where(tCash.id.equals(3))
                .executeUpdate()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"update exact_amount set cash = $1 where id = $2"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "-9876543.21",
                3,
              ]
            `)
            expect(updated).toBe(1)

            ctx.mockNext('-9876543.21')
            const value = await ctx.conn.selectFrom(tCash)
                .where(tCash.id.equals(3))
                .selectOneColumn(tCash.text)
                .executeSelectOne()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"select (cash)::numeric as result from exact_amount where id = $1"`)
            assertType<Exact<typeof value, string | null>>()
            expect(value).toBe('-9876543.21')
        })
    })
})
