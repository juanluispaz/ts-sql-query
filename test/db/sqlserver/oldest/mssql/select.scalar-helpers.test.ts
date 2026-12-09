// Coverage of connection-level scalar helpers that no other test
// exercises today: `pi()`, `random()`, `currentTime()` and
// `currentTimestamp()`. The latter two are tested for SQLite via
// config.datetime-formats but other dialects' overrides are never hit.
//
// `random()` is non-deterministic — the real-DB assertion only checks
// the column comes back as a number, not the value.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { ctx } from './setup.js'
import { tIssue } from '../../domain/connection.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('pi', async () => {
        const expected = [{ p: Math.PI }]
        ctx.mockNext(expected)
        const rows = await ctx.conn.selectFromNoTable().select({ p: ctx.conn.pi() }).executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select pi() as p"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ p: number }>>>()
        if (ctx.realDbEnabled) {
            expect(rows[0]!.p).toBeCloseTo(Math.PI, 3)
        } else {
            expect(rows).toEqual(expected)
        }
    })

    test('random', async () => {
        // Non-deterministic but bounded to [0, 1).
        const expected = [{ r: 0.5 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn.selectFromNoTable().select({ r: ctx.conn.random() }).executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select rand(checksum(newid())) as r"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ r: number }>>>()
        // rand() is non-deterministic, so the value can't be pinned; assert
        // the column comes back as a number in both mock and real modes.
        expect(rows.length).toBe(1)
        expect(typeof rows[0]!.r).toBe('number')
    })

    test('random-gives-another-value-in-each-row', async () => {
        // A random value is computed for each row: the four issues don't all get the same one, each from 0 to 1
        ctx.mockNext([
            { id: 1, r: 0.1 },
            { id: 2, r: 0.7 },
            { id: 3, r: 0.4 },
            { id: 4, r: 0.9 },
        ])
        const rows = await ctx.conn.selectFrom(tIssue).select({ id: tIssue.id, r: ctx.conn.random() }).orderBy('id').executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, rand(checksum(newid())) as r from issue order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: number; r: number }>>>()
        expect(rows.map((row) => row.id)).toEqual([1, 2, 3, 4])
        expect(new Set(rows.map((row) => row.r)).size).toBeGreaterThan(1)
        for (const row of rows) {
            expect(row.r).toBeGreaterThanOrEqual(0)
            expect(row.r).toBeLessThan(1)
        }
    })

    test('currentTime', async () => {
        // Mock value goes through the LocalTime type adapter, so we
        // don't pin the runtime value — only the SQL/params/defined-ness
        // are asserted.
        ctx.mockNext([{ t: '12:00:00' }])
        const rows = await ctx.conn.selectFromNoTable().select({ t: ctx.conn.currentTime() }).executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select convert(time, current_timestamp) as t"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        expect(rows[0]!.t).toBeDefined()
    })

    test('currentTime/compared-with-a-time-of-the-day', async () => {
        // The current time is a time of the day, compared with another only by the time of the day: it is never before
        // the start of the day nor after its end, whatever day each one is kept with
        ctx.mockNext([{ afterStartOfDay: true, beforeEndOfDay: true }])
        const startOfDay = new Date(Date.UTC(1970, 0, 1, 0, 0, 0, 0))
        const endOfDay = new Date(Date.UTC(1970, 0, 1, 23, 59, 59, 999))
        const rows = await ctx.conn
            .selectFromNoTable()
            .select({
                afterStartOfDay: ctx.conn.currentTime().greaterOrEqual(startOfDay),
                beforeEndOfDay: ctx.conn.currentTime().lessOrEqual(endOfDay),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select cast(case when convert(time, current_timestamp) >= @0 then 1 else 0 end as bit) as afterStartOfDay, cast(case when convert(time, current_timestamp) <= @1 then 1 else 0 end as bit) as beforeEndOfDay"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1970-01-01T00:00:00.000Z,
            1970-01-01T23:59:59.999Z,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ afterStartOfDay: boolean; beforeEndOfDay: boolean }>>>()
        expect(rows).toEqual([{ afterStartOfDay: true, beforeEndOfDay: true }])
    })

    test('currentTimestamp', async () => {
        ctx.mockNext([{ ts: new Date() }])
        const rows = await ctx.conn.selectFromNoTable().select({ ts: ctx.conn.currentTimestamp() }).executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select current_timestamp as ts"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        expect(rows[0]!.ts).toBeDefined()
    })
})
