// Per-connection coverage of SqlServerConnection's minValue/maxValue NULL-handling
// options — SQL-Server-only.
//
// SQL Server's native `least` / `greatest` (2022+) and the `iif` emulation IGNORE a NULL
// operand and return the present value, which contradicts the optional type the library
// declares (a NULL operand should propagate to a NULL result). By default the builder wraps
// them in a poison `CASE` (see select.value-source.greatest-least.test.ts). This file pins
// the two escape hatches:
//   - `ignoreNullInMinAndMaxValue = true` — keep the bare native form (ignores NULL).
//   - `libraryFunctions` (tsq_greatest_strict / tsq_least_strict) — a user null-propagating function, emitted
//     as `func(a, b)` (no operand repetition). `dbo.tsq_greatest_strict` / `dbo.tsq_least_strict`
//     are created by the schema (domain/schema.sql) — the same helpers the docs tell users
//     to create. Scalar UDFs must be called two-part-named on SQL Server, hence `dbo.`.
//
// A subclass of `DBConnection` sets the options while sharing `ctx.conn`'s
// CaptureInterceptor, so the emitted SQL is captured and runs against the real engine.
// assignee_id is NULL only for issue 3.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue } from '../../domain/connection.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('ignoreNullInMinAndMaxValue: keeps bare native least/greatest (ignores NULL)', async () => {
        // With the opt-out, the NULL row (issue 3) returns the present operand 5 instead
        // of NULL — the ignore-NULL semantics. Below the 16_000_000 breakpoint (this cell
        // targets SQL Server 2019) the builder emits the `iif` emulation, which yields the
        // same values; at 2022+ it emits native least()/greatest().
        const conn = ctx.withIgnoreNullInMinAndMaxValue()
        const expected = [
            { id: 1, floored: 5, capped: 1 },
            { id: 2, floored: 5, capped: 2 },
            { id: 3, floored: 5, capped: 5 },
            { id: 4, floored: 5, capped: 3 },
        ]
        ctx.mockNext(expected)
        const rows = await conn
            .selectFrom(tIssue)
            .select({ id: tIssue.id, floored: tIssue.assigneeId.minValue(5), capped: tIssue.assigneeId.maxValue(5) })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, iif(assignee_id > @0, assignee_id, @1) as floored, iif(assignee_id < @2, assignee_id, @3) as capped from issue order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            5,
            5,
            5,
            5,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; floored?: number; capped?: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('libraryFunctions: minValue and maxValue call the functions of the library and propagate NULL', async () => {
        // With the opt-in, the emitted SQL calls the user function once per operand (no
        // repetition), and a NULL row (issue 3) poisons to NULL — matching the default
        // CASE, without repeating the operand.
        const conn = ctx.withLibraryFunctions()
        const expected = [
            { id: 1, floored: 5, capped: 1 },
            { id: 2, floored: 5, capped: 2 },
            { id: 3, floored: undefined, capped: undefined },
            { id: 4, floored: 5, capped: 3 },
        ]
        ctx.mockNext(expected)
        const rows = await conn
            .selectFrom(tIssue)
            .select({ id: tIssue.id, floored: tIssue.assigneeId.minValue(5), capped: tIssue.assigneeId.maxValue(5) })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, dbo.tsq_greatest_strict(assignee_id, @0) as floored, dbo.tsq_least_strict(assignee_id, @1) as capped from issue order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            5,
            5,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; floored?: number; capped?: number }>>>()
        expect(rows).toEqual(expected)
    })
})
