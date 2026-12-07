// A money column, read as an exact number with every digit: MariaDB has no money type, so the tests are not
// applicable here.

import { afterAll, beforeAll, beforeEach, describe } from '../../../../lib/testRunner.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    // NOT-APPLICABLE: MariaDB has no money type: a money column is a decimal there.
    /*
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
        expect(ctx.lastSql).toMatchInlineSnapshot()
        expect(ctx.lastParams).toMatchInlineSnapshot()
        assertType<Exact<typeof rows, Array<{ id: number; cash?: string }>>>()
        expect(rows).toEqual(expected)
    })
    */

    // NOT-APPLICABLE: MariaDB has no money type: a money column is a decimal there.
    /*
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
        expect(ctx.lastSql).toMatchInlineSnapshot()
        expect(ctx.lastParams).toMatchInlineSnapshot()
        assertType<Exact<typeof rows, Array<{ id: number; cash?: ScaledBigInt<2> }>>>()
        expect(rows).toEqual(expected)
    })
    */

    // NOT-APPLICABLE: MariaDB has no money type: a money column is a decimal there.
    /*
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
        expect(ctx.lastSql).toMatchInlineSnapshot()
        expect(ctx.lastParams).toMatchInlineSnapshot()
        assertType<Exact<typeof rows, Array<{ id: number; cash?: number }>>>()
        expect(rows).toEqual(expected)
    })
    */

    // NOT-APPLICABLE: MariaDB has no money type: a money column is a decimal there.
    /*
    test('money/reads-every-digit-in-an-array-aggregate', async () => {
        const expected = ['-1234567.89', '12.34', '92233720368547758.07']
        ctx.mockNext(JSON.stringify(['-1234567.89', '12.34', '92233720368547758.07']))
        const values = await ctx.conn.selectFrom(tCash)
            .where(tCash.id.in([1, 2, 5]))
            .selectOneColumn(ctx.conn.aggregateAsArrayOfOneColumn(tCash.text))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot()
        expect(ctx.lastParams).toMatchInlineSnapshot()
        assertType<Exact<typeof values, string[]>>()
        expect([...values].sort((a, b) => Number(a) - Number(b))).toEqual(expected)
    })
    */

    // NOT-APPLICABLE: MariaDB has no money type: a money column is a decimal there.
    /*
    test('money/reads-as-a-double-in-an-array-aggregate', async () => {
        const expected = [-1234567.89, 12.34]
        ctx.mockNext(JSON.stringify([-1234567.89, 12.34]))
        const values = await ctx.conn.selectFrom(tCash)
            .where(tCash.id.in([2, 5]))
            .selectOneColumn(ctx.conn.aggregateAsArrayOfOneColumn(tCash.number))
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot()
        expect(ctx.lastParams).toMatchInlineSnapshot()
        assertType<Exact<typeof values, number[]>>()
        expect([...values].sort((a, b) => a - b)).toEqual(expected)
    })
    */

    // NOT-APPLICABLE: MariaDB has no money type: a money column is a decimal there.
    /*
    test('money/writes-a-scaled-bigint-and-reads-it-back', async () => {
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            const updated = await ctx.conn.update(tCash)
                .set({ scaled: scaledBigInt(-987654321n, 2) })
                .where(tCash.id.equals(3))
                .executeUpdate()
            expect(ctx.lastSql).toMatchInlineSnapshot()
            expect(ctx.lastParams).toMatchInlineSnapshot()
            expect(updated).toBe(1)

            ctx.mockNext('-9876543.21')
            const value = await ctx.conn.selectFrom(tCash)
                .where(tCash.id.equals(3))
                .selectOneColumn(tCash.text)
                .executeSelectOne()
            expect(ctx.lastSql).toMatchInlineSnapshot()
            assertType<Exact<typeof value, string | null>>()
            expect(value).toBe('-9876543.21')
        })
    })
    */
})
