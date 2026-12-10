// Numeric value-source methods by operand shape and receiver leaf:
//
//   1. Value-SOURCE (column RHS) operands for minValue / maxValue / valueWhenNull /
//      nullIfValue on bigint / IntegersType / RealsType, and subtract on IntegersType /
//      RealsType.
//   2. Const operands for logn / divide / atan2 on a double, divide on a
//      RealsType, and modulo on both.
//   3. ceil / floor / round on a RealsType.
//   4. asRequiredInOptionalObject / onlyWhenOrNull / ignoreWhenAsNull on a own-numeric
//      column.
//
// Receivers and seeded values (all deterministic):
//   - tIssue.viewCount   — bigint, seed default 0 for every issue.
//   - tIssueWorklog.costCents    — IntegersType 'Cents', worklog 1 = 100.
//   - tIssueWorklog.billedAmount — RealsType 'Money', worklog 1 = 200.
// The custom leaves' typeNames are marshalled through their base type on the
// connection, so every arm round-trips as a number whatever representation its
// expression produces.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tIssueWorklog, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '#ts-sql-query'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    // ── 1. Value-source (column RHS) operand twins ────────────────────────

    test('value-source-rhs/bigint-min-max-valuewhennull-nullifvalue', async () => {
        // minValue / maxValue / valueWhenNull / nullIfValue on a bigint with a
        // value-SOURCE (column) RHS. The RHS is the same `view_count` column (= 0 default), so
        // greatest/least of a value with itself is itself; valueWhenNull keeps
        // the non-null value; nullIfValue(self) collapses to NULL -> absent.
        const expected = [{ id: 1, mn: 0n, mx: 0n, wn: 0n }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    mn: tIssue.viewCount.minValue(tIssue.viewCount),
                    mx: tIssue.viewCount.maxValue(tIssue.viewCount),
                    wn: tIssue.viewCount.valueWhenNull(tIssue.viewCount),
                    ni: tIssue.viewCount.nullIfValue(tIssue.viewCount),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, max(view_count, view_count) as mn, min(view_count, view_count) as mx, ifnull(view_count, view_count) as wn, nullif(view_count, view_count) as ni from issue where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    mn: bigint
                    mx: bigint
                    wn: bigint
                    ni?: bigint
                }>
            >
        >()
        expect(result).toEqual(expected)
    })

    test('value-source-rhs/own-int-arithmetic-and-clamps', async () => {
        // subtract / minValue / maxValue / valueWhenNull / nullIfValue on a
        // IntegersType with a value-SOURCE (column) RHS. The RHS is the same
        // `cost_cents` column (= 100 for worklog 1): subtract(self) = 0, the clamps
        // are 100, valueWhenNull keeps 100, nullIfValue(self) collapses to NULL ->
        // absent.
        const expected = [{ id: 1, s: 0, mn: 100, mx: 100, wn: 100 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    s: tIssueWorklog.costCents.subtract(tIssueWorklog.costCents),
                    mn: tIssueWorklog.costCents.minValue(tIssueWorklog.costCents),
                    mx: tIssueWorklog.costCents.maxValue(tIssueWorklog.costCents),
                    wn: tIssueWorklog.costCents.valueWhenNull(tIssueWorklog.costCents),
                    ni: tIssueWorklog.costCents.nullIfValue(tIssueWorklog.costCents),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cost_cents - cost_cents as s, max(cost_cents, cost_cents) as mn, min(cost_cents, cost_cents) as mx, ifnull(cost_cents, cost_cents) as wn, nullif(cost_cents, cost_cents) as ni from issue_worklog where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    s: number
                    mn: number
                    mx: number
                    wn: number
                    ni?: number
                }>
            >
        >()
        expect(result).toEqual(expected)
    })

    test('value-source-rhs/own-double-arithmetic-and-clamps', async () => {
        // subtract / minValue / maxValue / valueWhenNull / nullIfValue on a
        // RealsType with a value-SOURCE (column) RHS. The RHS is the same
        // `billed_amount` column (= 200 for worklog 1): subtract(self) = 0, the
        // clamps are 200, valueWhenNull keeps 200, nullIfValue(self) collapses to
        // NULL -> absent.
        const expected = [{ id: 1, s: 0, mn: 200, mx: 200, wn: 200 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    s: tIssueWorklog.billedAmount.subtract(tIssueWorklog.billedAmount),
                    mn: tIssueWorklog.billedAmount.minValue(tIssueWorklog.billedAmount),
                    mx: tIssueWorklog.billedAmount.maxValue(tIssueWorklog.billedAmount),
                    wn: tIssueWorklog.billedAmount.valueWhenNull(tIssueWorklog.billedAmount),
                    ni: tIssueWorklog.billedAmount.nullIfValue(tIssueWorklog.billedAmount),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, billed_amount - billed_amount as s, max(billed_amount, billed_amount) as mn, min(billed_amount, billed_amount) as mx, ifnull(billed_amount, billed_amount) as wn, nullif(billed_amount, billed_amount) as ni from issue_worklog where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    s: number
                    mn: number
                    mx: number
                    wn: number
                    ni?: number
                }>
            >
        >()
        expect(result).toEqual(expected)
    })

    // ── 2. Const operand twins for value-source-only methods ──────────────

    test('const-rhs/double-logn-divide-atan2', async () => {
        // logn / divide / atan2 on a double with a CONST RHS. `priority.asDouble()`
        // (= 2.0 for issue 1) keeps the operand a typed double so `col OP const`
        // resolves on every engine. logn(2) = 1, divide(4) = 0.5, atan2(2) = π/4.
        const base = tIssue.priority.asDouble()
        const expected = [{ id: 1, ln: 1, di: 0.5, at: Math.PI / 4 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    ln: base.logn(2),
                    di: base.divide(4),
                    at: base.atan2(2),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, log(?1, cast(priority as real)) as ln, cast(priority as real) / ?2 as di, atan2(cast(priority as real), ?3) as at from issue where id = ?4"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            4,
            2,
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    ln: number
                    di: number
                    at: number
                }>
            >
        >()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(result[0]!.ln).toBeCloseTo(1, 5)
            expect(result[0]!.di).toBeCloseTo(0.5, 5)
            expect(result[0]!.at).toBeCloseTo(Math.PI / 4, 5)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('const-rhs/own-double-divide', async () => {
        // divide on a RealsType with a CONST RHS: `billed_amount` ('Money',
        // marshalled) = 200 for worklog 1, and divide(4) = 50; the divisor is a
        // plain number.
        const expected = [{ id: 1, di: 50 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    di: tIssueWorklog.billedAmount.divide(4),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, billed_amount / ?1 as di from issue_worklog where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            4,
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    di: number
                }>
            >
        >()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(result[0]!.di).toBeCloseTo(50, 5)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('const-rhs/double-modulo', async () => {
        // modulo on a RealsType (billed_amount = 200 for worklog 1) and a plain
        // double (issue_id cast to double = 1) with a CONST RHS: 200 % 3 = 2, 1 %
        // 3 = 1. A fractional `%` can't run on a float on every engine, so the
        // emitted form casts to numeric / uses mod(...).
        const expected = [{ id: 1, mo: 2, mc: 1 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    mo: tIssueWorklog.billedAmount.modulo(3),
                    mc: tIssueWorklog.issueId.asDouble().modulo(3),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, mod(billed_amount, ?1) as mo, mod(cast(issue_id as real), ?2) as mc from issue_worklog where id = ?3"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
            3,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; mo: number; mc: number }>>>()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(Number(result[0]!.mo)).toBeCloseTo(2, 5)
            expect(Number(result[0]!.mc)).toBeCloseTo(1, 5)
        } else {
            expect(result).toEqual(expected)
        }
    })

    // ── 3. RealsType ceil / floor / round ──────────────────────────────

    test('own-double-rounding', async () => {
        // ceil / floor / round over a RealsType operand take the dedicated
        // RealsType arm and keep the RealsType type. `billed_amount` ('Money', marshalled) = 200 for worklog 1, already a
        // whole number, so all three return 200 as a clean number.
        const expected = [{ id: 1, c: 200, f: 200, r: 200 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    c: tIssueWorklog.billedAmount.ceil(),
                    f: tIssueWorklog.billedAmount.floor(),
                    r: tIssueWorklog.billedAmount.round(),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, ceil(billed_amount) as c, floor(billed_amount) as f, round(billed_amount) as r from issue_worklog where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; c: number; f: number; r: number }>>>()
        // ceil/floor come back as clean numbers on every dialect. round over a
        // RealsType can leak the driver's raw value as a string on the
        // postgres drivers (the `round(...::numeric)` form a type of the user is not
        // marshalled out of), so the real-DB branch coerces `r` through
        // Number(...); the mock keeps the exact shared shape.
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(result[0]!.c).toBe(200)
            expect(result[0]!.f).toBe(200)
            expect(Number(result[0]!.r)).toBe(200)
        } else {
            expect(result).toEqual(expected)
        }
    })

    // ── 4. Projection modifiers on a own-numeric column ────────────────

    test('projection-modifiers/own-int-as-required-in-optional-object', async () => {
        // `asRequiredInOptionalObject()` on an IntegersType column keeps the brand
        // and re-imposes the `requiredInOptionalObject` marker, projected as a
        // direct leaf `?: number`. `cost_cents` = 100 for worklog 1; the column is required, so
        // the leaf is always present.
        const expected = { id: 1, c: 100 }
        ctx.mockNext(expected)
        const row = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    c: tIssueWorklog.costCents.asRequiredInOptionalObject(),
                })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cost_cents as c from issue_worklog where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; c?: number }>>()
        expect(row).toEqual(expected)
    })

    test('projection-modifiers/own-int-only-when-or-null', async () => {
        // `onlyWhenOrNull(false)` on an IntegersType column replaces the projection
        // with a NULL literal at SQL-build time and widens the leaf to optional
        // while keeping the brand. The mock returns the shape the driver yields for a NULL
        // column — the property is absent under optional-as-undefined.
        ctx.mockNext([{ id: 1 }])
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    c: tIssueWorklog.costCents.onlyWhenOrNull(false),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, null as c from issue_worklog where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; c?: number }>>>()
        expect(result).toEqual([{ id: 1 }])
    })

    test('projection-modifiers/own-double-ignore-when-as-null-passthrough', async () => {
        // `ignoreWhenAsNull(false)` on a RealsType column is the
        // pass-through branch: the column flows through unchanged but the leaf
        // is still widened to optional, keeping the brand. `billed_amount` = 200 for
        // worklog 1, so the leaf is present.
        const expected = [{ id: 1, b: 200 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    b: tIssueWorklog.billedAmount.ignoreWhenAsNull(false),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, billed_amount as b from issue_worklog where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; b?: number }>>>()
        expect(result).toEqual(expected)
    })
    test('value-source-rhs/bigint-modulo', async () => {
        // `modulo` on a bigint with a value-SOURCE RHS (a const bigint 3n).
        // view_count = 0 for issue 1, so 0 % 3 = 0. The bigint `mod(...
        const expected = [{ id: 1, mo: 0n }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    mo: tIssue.viewCount.modulo(ctx.conn.const(3n, 'bigint')),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, view_count % ?1 as mo from issue where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3n,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; mo: bigint }>>>()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(BigInt(result[0]!.mo)).toBe(0n)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('value-source-rhs/bigint-multiply', async () => {
        // `multiply` on a bigint gives a bigint, with a const, a value and a value-SOURCE
        // RHS. duration_ms = 5400000 for worklog 1: x 3 = 16200000, x 2 = 10800000, and
        // x itself = 29160000000000, beyond the integers a JavaScript number keeps exact.
        // duration_ms is optional, so every product is optional.
        const expected = [{ id: 1, mc: 16200000n, mv: 10800000n, ms: 29160000000000n }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    mc: tIssueWorklog.durationMs.multiply(ctx.conn.const(3n, 'bigint')),
                    mv: tIssueWorklog.durationMs.multiply(2n),
                    ms: tIssueWorklog.durationMs.multiply(tIssueWorklog.durationMs),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, duration_ms * ?1 as mc, duration_ms * ?2 as mv, duration_ms * duration_ms as ms from issue_worklog where id = ?3"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3n,
            2n,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; mc?: bigint; mv?: bigint; ms?: bigint }>>>()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(BigInt(result[0]!.mc!)).toBe(16200000n)
            expect(BigInt(result[0]!.mv!)).toBe(10800000n)
            expect(BigInt(result[0]!.ms!)).toBe(29160000000000n)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('value-source-rhs/bigint-value-when-null-optional-receiver', async () => {
        // `valueWhenNull` with a value-SOURCE arg over an OPTIONAL bigint
        // receiver: coalesce(duration_ms, $1) removes the null, so the result
        // optionality flips to REQUIRED (`bigint`, not `bigint | undefined`).
        // duration_ms = 5400000 for worklog 1.
        const expected = [{ id: 1, wn: 5400000n }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    wn: tIssueWorklog.durationMs.valueWhenNull(ctx.conn.const(0n, 'bigint')),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, ifnull(duration_ms, ?1) as wn from issue_worklog where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0n,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; wn: bigint }>>>()
        expect(result).toEqual(expected)
    })

    test('projection-modifiers/bigint-as-required-in-optional-object', async () => {
        // `asRequiredInOptionalObject()` on a bigint leaf (view_count, required)
        // re-imposes the requiredInOptionalObject marker as a direct `?: bigint`
        // leaf.
        const expected = { id: 1, v: 0n }
        ctx.mockNext(expected)
        const row = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    v: tIssue.viewCount.asRequiredInOptionalObject(),
                })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, view_count as v from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; v?: bigint }>>()
        expect(row).toEqual(expected)
    })

    test('projection-modifiers/bigint-only-when-or-null', async () => {
        // `onlyWhenOrNull(false)` on a bigint leaf replaces the projection with a
        // NULL literal at build time and widens the leaf to optional.
        ctx.mockNext([{ id: 1 }])
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    v: tIssue.viewCount.onlyWhenOrNull(false),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, null as v from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; v?: bigint }>>>()
        expect(result).toEqual([{ id: 1 }])
    })

    test('projection-modifiers/bigint-ignore-when-as-null-passthrough', async () => {
        // `ignoreWhenAsNull(false)` on a bigint leaf is the pass-through branch:
        // the column flows through unchanged but the leaf is widened to optional.
        const expected = [{ id: 1, v: 0n }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    v: tIssue.viewCount.ignoreWhenAsNull(false),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, view_count as v from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; v?: bigint }>>>()
        expect(result).toEqual(expected)
    })

    test('value-source-rhs/own-int-add-cross-table-operand', async () => {
        // IntegersType arithmetic (add) with a value-source operand drawn from a
        // DIFFERENT table (a joined alias): `worklog2` is a self-join alias joined
        // on the same id, so `cost_cents + worklog2.cost_cents` is a cross-table
        // operand. Worklog 1: cost_cents 100 -> 100 + 100 = 200.
        const worklog2 = tIssueWorklog.as('worklog2')
        const expected = [{ id: 1, sum: 200 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .join(worklog2)
                .on(worklog2.id.equals(tIssueWorklog.id))
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    sum: tIssueWorklog.costCents.add(worklog2.costCents),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue_worklog.id as id, issue_worklog.cost_cents + worklog2.cost_cents as sum from issue_worklog join issue_worklog as worklog2 on worklog2.id = issue_worklog.id where issue_worklog.id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; sum: number }>>>()
        expect(result).toEqual(expected)
    })

    test('value-source-rhs/bigint-add-cross-table-operand', async () => {
        // bigint `add` with a value-source operand from a self-join alias: `issue2` is
        // joined on the same id, so `view_count + issue2.view_count` uses qualified
        // columns from two instances of the issue table. view_count = 0 (seed default)
        // for every issue, so 0 + 0 = 0.
        const issue2 = tIssue.as('issue2')
        const expected = [{ id: 1, sum: 0n }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .join(issue2)
                .on(issue2.id.equals(tIssue.id))
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    sum: tIssue.viewCount.add(issue2.viewCount),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id, issue.view_count + issue2.view_count as sum from issue join issue as issue2 on issue2.id = issue.id where issue.id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; sum: bigint }>>>()
        // The mock keeps the exact shape.
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(BigInt(result[0]!.sum)).toBe(0n)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('value-source-rhs/own-double-add-cross-table-operand', async () => {
        // RealsType `add` with a value-source operand from a self-join alias:
        // `worklog2` is joined on the same id, so `billed_amount +
        // worklog2.billed_amount` uses qualified columns from two instances of the
        // worklog table. billed_amount ('Money', marshalled) = 200 for worklog 1, so
        // 200 + 200 = 400.
        const worklog2 = tIssueWorklog.as('worklog2')
        const expected = [{ id: 1, sum: 400 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .join(worklog2)
                .on(worklog2.id.equals(tIssueWorklog.id))
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    sum: tIssueWorklog.billedAmount.add(worklog2.billedAmount),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue_worklog.id as id, issue_worklog.billed_amount + worklog2.billed_amount as sum from issue_worklog join issue_worklog as worklog2 on worklog2.id = issue_worklog.id where issue_worklog.id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; sum: number }>>>()
        expect(result).toEqual(expected)
    })
    test('nullable-const/double-value-when-null-and-null-if-value', async () => {
        // `valueWhenNull(0)` / `nullIfValue(0)` on a plain OPTIONAL double
        // receiver. estimated_hours is NULL for issue 1: valueWhenNull(0) flips
        // the optionality to required and realizes 0 (`coalesce(estimated_hours,
        // $1)`); nullIfValue(0) keeps it optional and `nullif(NULL, $2)` stays
        // NULL -> the leaf is absent.
        const expected = [{ id: 1, wn: 0 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    wn: tIssue.estimatedHours.valueWhenNull(0),
                    ni: tIssue.estimatedHours.nullIfValue(0),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, ifnull(estimated_hours, ?1) as wn, nullif(estimated_hours, ?2) as ni from issue where id = ?3"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0,
            0,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; wn: number; ni?: number }>>>()
        expect(result).toEqual(expected)
    })

    // ── 8. valueWhenNull / nullIfValue with a CROSS-TABLE value-source operand ─

    test('value-source-rhs/own-int-value-when-null-cross-table-operand', async () => {
        // `valueWhenNull` with a value-source operand drawn from a DIFFERENT
        // table (a self-join alias): `worklog2` is joined on the same id, so
        // `coalesce(issue_worklog.cost_cents, worklog2.cost_cents)` qualifies
        // both operands with distinct table aliases. cost_cents is required
        // (non-null), so coalesce keeps the left value and the optionality stays
        // required. Worklog 1: cost_cents 100 -> 100.
        const worklog2 = tIssueWorklog.as('worklog2')
        const expected = [{ id: 1, wn: 100 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .join(worklog2)
                .on(worklog2.id.equals(tIssueWorklog.id))
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    wn: tIssueWorklog.costCents.valueWhenNull(worklog2.costCents),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue_worklog.id as id, ifnull(issue_worklog.cost_cents, worklog2.cost_cents) as wn from issue_worklog join issue_worklog as worklog2 on worklog2.id = issue_worklog.id where issue_worklog.id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; wn: number }>>>()
        expect(result).toEqual(expected)
    })

    test('value-source-rhs/own-int-null-if-value-cross-table-operand', async () => {
        // `nullIfValue` with a value-source operand from a self-join alias:
        // `nullif(issue_worklog.cost_cents, worklog2.cost_cents)` qualifies both
        // operands with distinct table aliases. worklog2 joins on the same id, so
        // the two cost_cents are equal (100 == 100) and `nullif` collapses to
        // NULL -> the leaf is optional and absent under optional-as-undefined.
        const worklog2 = tIssueWorklog.as('worklog2')
        const expected = [{ id: 1 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .join(worklog2)
                .on(worklog2.id.equals(tIssueWorklog.id))
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    ni: tIssueWorklog.costCents.nullIfValue(worklog2.costCents),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue_worklog.id as id, nullif(issue_worklog.cost_cents, worklog2.cost_cents) as ni from issue_worklog join issue_worklog as worklog2 on worklog2.id = issue_worklog.id where issue_worklog.id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; ni?: number }>>>()
        expect(result).toEqual(expected)
    })

    test('value-source-rhs/own-double-value-when-null-cross-table-operand', async () => {
        // `valueWhenNull` with a value-source operand from a self-join alias:
        // `coalesce(issue_worklog.billed_amount, worklog2.billed_amount)`
        // qualifies both operands with distinct table aliases. billed_amount
        // ('Money', marshalled) is required, so coalesce keeps the left value and
        // the optionality stays required. Worklog 1: billed_amount 200 -> 200.
        const worklog2 = tIssueWorklog.as('worklog2')
        const expected = [{ id: 1, wn: 200 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .join(worklog2)
                .on(worklog2.id.equals(tIssueWorklog.id))
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    wn: tIssueWorklog.billedAmount.valueWhenNull(worklog2.billedAmount),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue_worklog.id as id, ifnull(issue_worklog.billed_amount, worklog2.billed_amount) as wn from issue_worklog join issue_worklog as worklog2 on worklog2.id = issue_worklog.id where issue_worklog.id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; wn: number }>>>()
        expect(result).toEqual(expected)
    })

    test('value-source-rhs/own-double-null-if-value-cross-table-operand', async () => {
        // `nullIfValue` with a value-source operand from a self-join alias:
        // `nullif(issue_worklog.billed_amount, worklog2.billed_amount)` qualifies
        // both operands with distinct table aliases. worklog2 joins on the same
        // id, so the two billed_amount are equal (200 == 200) and `nullif`
        // collapses to NULL -> the leaf is optional and absent under
        // optional-as-undefined.
        const worklog2 = tIssueWorklog.as('worklog2')
        const expected = [{ id: 1 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .join(worklog2)
                .on(worklog2.id.equals(tIssueWorklog.id))
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    ni: tIssueWorklog.billedAmount.nullIfValue(worklog2.billedAmount),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue_worklog.id as id, nullif(issue_worklog.billed_amount, worklog2.billed_amount) as ni from issue_worklog join issue_worklog as worklog2 on worklog2.id = issue_worklog.id where issue_worklog.id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; ni?: number }>>>()
        expect(result).toEqual(expected)
    })
    // ── 9. Scalar-subquery OPERAND on a numeric receiver ──────────────────
    // A scalar subquery built with `.selectOneColumn(<agg>).forUseAsInlineQueryValue()`
    // fed as the RIGHT operand of a numeric operator, emitting `col OP (select …)`.
    // The inline query value is always OPTIONAL (a scalar subquery may return zero
    // rows), so every result leaf widens to optional. Each operand subquery draws
    // from a DIFFERENT table than the receiver, so the emitted subquery is
    // non-correlated and its value is deterministic: max(project.id) = 4 (4 seeded
    // projects) for the int/double operand, max(issue_worklog.duration_ms) = 5400000
    // (worklog 1) for the bigint operand. Receivers are on issue 1: priority = 2,
    // view_count = 0 (default). A fresh subquery builder is used per key (a value
    // source is single-use).

    test('subquery-operand/int-req-add-scalar-subquery', async () => {
        // int-required receiver + int scalar subquery → `priority + (select max(id) …)`.
        // priority(issue 1) = 2, max(project.id) = 4 → 2 + 4 = 6. Optional inline
        // value widens the leaf to `?: number`.
        const expected = [{ id: 1, v: 6 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    v: tIssue.priority.add(ctx.conn.selectFrom(tProject).selectOneColumn(ctx.conn.max(tProject.id)).forUseAsInlineQueryValue()),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, priority + (select max(id) as result from project) as v from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; v?: number }>>>()
        expect(result).toEqual(expected)
    })

    test('subquery-operand/bigint-req-add-scalar-subquery', async () => {
        // bigint-required receiver + bigint scalar subquery →
        // `view_count + (select max(duration_ms) …)`. view_count(issue 1) = 0,
        // max(issue_worklog.duration_ms) = 5400000 → 0 + 5400000 = 5400000n. A bigint
        // sum can come back as a string on some drivers, so the real-DB branch coerces
        // through BigInt(...); the mock keeps the exact bigint shape.
        const expected = [{ id: 1, v: 5400000n }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    v: tIssue.viewCount.add(
                        ctx.conn.selectFrom(tIssueWorklog).selectOneColumn(ctx.conn.max(tIssueWorklog.durationMs)).forUseAsInlineQueryValue(),
                    ),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, view_count + (select max(duration_ms) as result from issue_worklog) as v from issue where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; v?: bigint }>>>()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(BigInt(result[0]!.v!)).toBe(5400000n)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('subquery-operand/double-req-add-scalar-subquery', async () => {
        // double-required receiver (`priority.asDouble()`) + double scalar subquery
        // (`max(id).asDouble()`) → `priority::float + (select max(id)::float …)`.
        // priority(issue 1) = 2.0, max(project.id) = 4.0 → 2.0 + 4.0 = 6.0.
        const expected = [{ id: 1, v: 6 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    v: tIssue.priority
                        .asDouble()
                        .add(ctx.conn.selectFrom(tProject).selectOneColumn(ctx.conn.max(tProject.id).asDouble()).forUseAsInlineQueryValue()),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast(priority as real) + (select cast(max(id) as real) as result from project) as v from issue where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; v?: number }>>>()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(result[0]!.v).toBeCloseTo(6, 5)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('subquery-operand/int-receiver-exact-operators', async () => {
        // int receiver (priority = 2) with the int scalar subquery (= 4) across the
        // integer-exact operators: subtract / multiply / modulo / power / minValue /
        // maxValue. subtract = -2, multiply = 8, modulo = 2, power = 16,
        // minValue = greatest(2,4) = 4, maxValue = least(2,4) = 2. Every leaf is
        // optional (the inline value is optional) and comes back as a clean number.
        const sub = () => ctx.conn.selectFrom(tProject).selectOneColumn(ctx.conn.max(tProject.id)).forUseAsInlineQueryValue()
        const expected = [{ id: 1, s: -2, mu: 8, mo: 2, pw: 16, mn: 4, mx: 2 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    s: tIssue.priority.subtract(sub()),
                    mu: tIssue.priority.multiply(sub()),
                    mo: tIssue.priority.modulo(sub()),
                    pw: tIssue.priority.power(sub()),
                    mn: tIssue.priority.minValue(sub()),
                    mx: tIssue.priority.maxValue(sub()),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, priority - (select max(id) as result from project) as s, priority * (select max(id) as result from project) as mu, priority % (select max(id) as result from project) as mo, power(priority, (select max(id) as result from project)) as pw, max(priority, (select max(id) as result from project)) as mn, min(priority, (select max(id) as result from project)) as mx from issue where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    s?: number
                    mu?: number
                    mo?: number
                    pw?: number
                    mn?: number
                    mx?: number
                }>
            >
        >()
        expect(result).toEqual(expected)
    })

    test('subquery-operand/int-receiver-float-operators', async () => {
        // int receiver (priority = 2) with the int scalar subquery (= 4) across the
        // float-result operators: divide / logn / roundn / atan2. divide = 2/4 = 0.5,
        // logn = log_4(2) = 0.5, roundn = round(2, 4 decimals) = 2, atan2(2, 4) ≈ 0.4636.
        // The real results are floats (and a numeric-cast round can leak the driver's
        // raw string), so the real-DB branch asserts with toBeCloseTo via Number(...).
        const sub = () => ctx.conn.selectFrom(tProject).selectOneColumn(ctx.conn.max(tProject.id)).forUseAsInlineQueryValue()
        const expected = [{ id: 1, di: 0.5, ln: 0.5, rn: 2, at: Math.atan2(2, 4) }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    di: tIssue.priority.divide(sub()),
                    ln: tIssue.priority.logn(sub()),
                    rn: tIssue.priority.roundn(sub()),
                    at: tIssue.priority.atan2(sub()),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast(priority as real) / (select max(id) as result from project) as di, log((select max(id) as result from project), priority) as ln, round(priority, (select max(id) as result from project)) as rn, atan2(priority, (select max(id) as result from project)) as at from issue where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    di?: number
                    ln?: number
                    rn?: number
                    at?: number
                }>
            >
        >()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(Number(result[0]!.di)).toBeCloseTo(0.5, 5)
            expect(Number(result[0]!.ln)).toBeCloseTo(0.5, 5)
            expect(Number(result[0]!.rn)).toBeCloseTo(2, 5)
            expect(Number(result[0]!.at)).toBeCloseTo(Math.atan2(2, 4), 5)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('subquery-operand/double-receiver-operators', async () => {
        // double receiver (`priority.asDouble()` = 2.0) with the double scalar subquery
        // (`max(id).asDouble()` = 4.0) across the full operator set: subtract / multiply /
        // divide / modulo / power / logn / roundn / atan2 / minValue / maxValue.
        // subtract = -2, multiply = 8, divide = 0.5, modulo = 2, power = 16,
        // logn = log_4(2) = 0.5, roundn = round(2.0, 2) = 2 (roundn's decimal-place
        // operand must be an integer — a double places emits round(numeric, double)
        // which PostgreSQL rejects, so this cell uses an int-literal places while the
        // other operators take the double scalar subquery), atan2(2,4) ≈ 0.4636,
        // minValue = greatest(2,4) = 4, maxValue = least(2,4) = 2. All floats, so the
        // real-DB branch asserts with toBeCloseTo via Number(...).
        const sub = () => ctx.conn.selectFrom(tProject).selectOneColumn(ctx.conn.max(tProject.id).asDouble()).forUseAsInlineQueryValue()
        const base = () => tIssue.priority.asDouble()
        const expected = [{ id: 1, s: -2, mu: 8, di: 0.5, mo: 2, pw: 16, ln: 0.5, rn: 2, at: Math.atan2(2, 4), mn: 4, mx: 2 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    s: base().subtract(sub()),
                    mu: base().multiply(sub()),
                    di: base().divide(sub()),
                    mo: base().modulo(sub()),
                    pw: base().power(sub()),
                    ln: base().logn(sub()),
                    rn: base().roundn(2),
                    at: base().atan2(sub()),
                    mn: base().minValue(sub()),
                    mx: base().maxValue(sub()),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast(priority as real) - (select cast(max(id) as real) as result from project) as s, cast(priority as real) * (select cast(max(id) as real) as result from project) as mu, cast(priority as real) / (select cast(max(id) as real) as result from project) as di, mod(cast(priority as real), (select cast(max(id) as real) as result from project)) as mo, power(cast(priority as real), (select cast(max(id) as real) as result from project)) as pw, log((select cast(max(id) as real) as result from project), cast(priority as real)) as ln, round(cast(priority as real), ?1) as rn, atan2(cast(priority as real), (select cast(max(id) as real) as result from project)) as at, max(cast(priority as real), (select cast(max(id) as real) as result from project)) as mn, min(cast(priority as real), (select cast(max(id) as real) as result from project)) as mx from issue where id = ?2"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    s?: number
                    mu?: number
                    di?: number
                    mo?: number
                    pw?: number
                    ln?: number
                    rn: number
                    at?: number
                    mn?: number
                    mx?: number
                }>
            >
        >()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(Number(result[0]!.s)).toBeCloseTo(-2, 5)
            expect(Number(result[0]!.mu)).toBeCloseTo(8, 5)
            expect(Number(result[0]!.di)).toBeCloseTo(0.5, 5)
            expect(Number(result[0]!.mo)).toBeCloseTo(2, 5)
            expect(Number(result[0]!.pw)).toBeCloseTo(16, 5)
            expect(Number(result[0]!.ln)).toBeCloseTo(0.5, 5)
            expect(Number(result[0]!.rn)).toBeCloseTo(2, 5)
            expect(Number(result[0]!.at)).toBeCloseTo(Math.atan2(2, 4), 5)
            expect(Number(result[0]!.mn)).toBeCloseTo(4, 5)
            expect(Number(result[0]!.mx)).toBeCloseTo(2, 5)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('subquery-operand/bigint-receiver-operators', async () => {
        // bigint receiver (view_count = 0) with the bigint scalar subquery
        // (`max(duration_ms)` = 5400000) across subtract / modulo / minValue /
        // maxValue. subtract = -5400000, modulo = 0 % 5400000 = 0, minValue =
        // greatest(0, 5400000) = 5400000, maxValue = least(0, 5400000) = 0.
        const sub = () => ctx.conn.selectFrom(tIssueWorklog).selectOneColumn(ctx.conn.max(tIssueWorklog.durationMs)).forUseAsInlineQueryValue()
        const expected = [{ id: 1, s: -5400000n, mo: 0n, mn: 5400000n, mx: 0n }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    s: tIssue.viewCount.subtract(sub()),
                    mo: tIssue.viewCount.modulo(sub()),
                    mn: tIssue.viewCount.minValue(sub()),
                    mx: tIssue.viewCount.maxValue(sub()),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, view_count - (select max(duration_ms) as result from issue_worklog) as s, view_count % (select max(duration_ms) as result from issue_worklog) as mo, max(view_count, (select max(duration_ms) as result from issue_worklog)) as mn, min(view_count, (select max(duration_ms) as result from issue_worklog)) as mx from issue where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    s?: bigint
                    mo?: bigint
                    mn?: bigint
                    mx?: bigint
                }>
            >
        >()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(BigInt(result[0]!.s!)).toBe(-5400000n)
            expect(BigInt(result[0]!.mo!)).toBe(0n)
            expect(BigInt(result[0]!.mn!)).toBe(5400000n)
            expect(BigInt(result[0]!.mx!)).toBe(0n)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('num-tail/int-receiver-double-column-promotes', async () => {
        // int receiver (issue_id, required int = 1 for worklog 1) with a
        // plain-DOUBLE COLUMN operand (doubleVirtual, a required virtual double =
        // billed_amount = 200): power / logn / atan2 take the value-source
        // overload and PROMOTE to a double result. power(1, 200) = 1, logn(base
        // 200 of 1) = 0, atan2(1, 200) is a small float. Both operands required →
        // required `number` leaves.
        const expected = [{ id: 1, pw: 1, ln: 0, at: Math.atan2(1, 200) }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    pw: tIssueWorklog.issueId.power(tIssueWorklog.doubleVirtual),
                    ln: tIssueWorklog.issueId.logn(tIssueWorklog.doubleVirtual),
                    at: tIssueWorklog.issueId.atan2(tIssueWorklog.doubleVirtual),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, power(issue_id, billed_amount) as pw, log(billed_amount, issue_id) as ln, atan2(issue_id, billed_amount) as at from issue_worklog where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; pw: number; ln: number; at: number }>>>()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(Number(result[0]!.pw)).toBeCloseTo(1, 5)
            expect(Number(result[0]!.ln)).toBeCloseTo(0, 5)
            expect(Number(result[0]!.at)).toBeCloseTo(Math.atan2(1, 200), 5)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('num-tail/double-opt-receiver-unary-f1-and-casts', async () => {
        // Optional-double receiver (estimated_hours, NULL in seed → set to 8 inside the
        // rollback so every result is present). The unary family (abs/ceil/floor/sign),
        // the SqlFunction0 math (exp/ln/log10/cbrt), and the cast arm
        // (asInt/asBigint/asDouble) all keep the receiver's OPTIONAL marker, so every
        // leaf is `?: number` (asBigint `?: bigint`). Over 8: abs/ceil/floor = 8, sign = 1,
        // exp/ln/log10/cbrt are floats (toBeCloseTo), asInt/asDouble = 8, asBigint = 8n. A
        // `::numeric`-cast result can leak the driver's raw string, so the real-DB branch
        // coerces through Number(...) / BigInt(...).
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            sync(ctx.conn.update(tIssue).set({ estimatedHours: 8 }).where(tIssue.id.equals(1)).executeUpdate())

            const expected = {
                id: 1,
                ab: 8,
                ce: 8,
                fl: 8,
                sg: 1,
                ex: Math.exp(8),
                l: Math.log(8),
                l10: Math.log10(8),
                cb: Math.cbrt(8),
                ai: 8,
                abi: 8n,
                ad: 8,
            }
            ctx.mockNext(expected)
            const row = sync(
                ctx.conn
                    .selectFrom(tIssue)
                    .where(tIssue.id.equals(1))
                    .select({
                        id: tIssue.id,
                        ab: tIssue.estimatedHours.abs(),
                        ce: tIssue.estimatedHours.ceil(),
                        fl: tIssue.estimatedHours.floor(),
                        sg: tIssue.estimatedHours.sign(),
                        ex: tIssue.estimatedHours.exp(),
                        l: tIssue.estimatedHours.ln(),
                        l10: tIssue.estimatedHours.log10(),
                        cb: tIssue.estimatedHours.cbrt(),
                        ai: tIssue.estimatedHours.asInt(),
                        abi: tIssue.estimatedHours.asBigint(),
                        ad: tIssue.estimatedHours.asDouble(),
                    })
                    .executeSelectOne(),
            )
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select id as id, abs(estimated_hours) as ab, ceil(estimated_hours) as ce, floor(estimated_hours) as fl, sign(estimated_hours) as sg, exp(estimated_hours) as ex, ln(estimated_hours) as l, log10(estimated_hours) as l10, sign(estimated_hours) * power(abs(estimated_hours), 1.0e0 / 3.0e0) as cb, cast(round(estimated_hours) as integer) as ai, cast(round(estimated_hours) as integer) as abi, estimated_hours as ad from issue where id = ?1"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
              ]
            `)
            assertType<
                Exact<
                    typeof row,
                    {
                        id: number
                        ab?: number
                        ce?: number
                        fl?: number
                        sg?: number
                        ex?: number
                        l?: number
                        l10?: number
                        cb?: number
                        ai?: number
                        abi?: bigint
                        ad?: number
                    }
                >
            >()
            if (ctx.realDbEnabled) {
                expect(row.id).toBe(1)
                expect(Number(row.ab)).toBeCloseTo(8, 5)
                expect(Number(row.ce)).toBeCloseTo(8, 5)
                expect(Number(row.fl)).toBeCloseTo(8, 5)
                expect(Number(row.sg)).toBeCloseTo(1, 5)
                expect(Number(row.ex)).toBeCloseTo(Math.exp(8), 5)
                expect(Number(row.l)).toBeCloseTo(Math.log(8), 5)
                expect(Number(row.l10)).toBeCloseTo(Math.log10(8), 5)
                expect(Number(row.cb)).toBeCloseTo(Math.cbrt(8), 10)
                expect(Number(row.ai)).toBeCloseTo(8, 5)
                expect(BigInt(row.abi!)).toBe(8n)
                expect(Number(row.ad)).toBeCloseTo(8, 5)
            } else {
                expect(row).toEqual(expected)
            }
        })
    })

    test('num-tail/int-opt-receiver-unary-and-arithmetic', async () => {
        // Optional-int receiver (minutes, = 90 for worklog 1, present). The unary
        // family (abs/ceil/floor/sign), the cast arm (asDouble/asBigint), and
        // const-operand arithmetic (subtract/modulo/minValue/maxValue) all keep
        // the OPTIONAL marker, so every leaf is `?: number` (asBigint `?:
        // bigint`). Over 90: abs/ceil/floor = 90, sign = 1, asDouble = 90,
        // asBigint = 90n, subtract(1) = 89, modulo(4) = 2, minValue(50) =
        // greatest(90,50) = 90, maxValue(50) = least(90,50) = 50.
        const expected = {
            id: 1,
            ab: 90,
            ce: 90,
            fl: 90,
            sg: 1,
            ad: 90,
            abi: 90n,
            s: 89,
            mo: 2,
            mn: 90,
            mx: 50,
        }
        ctx.mockNext(expected)
        const row = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    ab: tIssueWorklog.minutes.abs(),
                    ce: tIssueWorklog.minutes.ceil(),
                    fl: tIssueWorklog.minutes.floor(),
                    sg: tIssueWorklog.minutes.sign(),
                    ad: tIssueWorklog.minutes.asDouble(),
                    abi: tIssueWorklog.minutes.asBigint(),
                    s: tIssueWorklog.minutes.subtract(1),
                    mo: tIssueWorklog.minutes.modulo(4),
                    mn: tIssueWorklog.minutes.minValue(50),
                    mx: tIssueWorklog.minutes.maxValue(50),
                })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, abs(minutes) as ab, ceil(minutes) as ce, floor(minutes) as fl, sign(minutes) as sg, cast(minutes as real) as ad, minutes as abi, minutes - ?1 as s, minutes % ?2 as mo, max(minutes, ?3) as mn, min(minutes, ?4) as mx from issue_worklog where id = ?5"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            4,
            50,
            50,
            1,
          ]
        `)
        assertType<
            Exact<
                typeof row,
                {
                    id: number
                    ab?: number
                    ce?: number
                    fl?: number
                    sg?: number
                    ad?: number
                    abi?: bigint
                    s?: number
                    mo?: number
                    mn?: number
                    mx?: number
                }
            >
        >()
        if (ctx.realDbEnabled) {
            expect(row.id).toBe(1)
            expect(Number(row.ab)).toBe(90)
            expect(Number(row.ce)).toBe(90)
            expect(Number(row.fl)).toBe(90)
            expect(Number(row.sg)).toBe(1)
            expect(Number(row.ad)).toBe(90)
            expect(BigInt(row.abi!)).toBe(90n)
            expect(Number(row.s)).toBe(89)
            expect(Number(row.mo)).toBe(2)
            expect(Number(row.mn)).toBe(90)
            expect(Number(row.mx)).toBe(50)
        } else {
            expect(row).toEqual(expected)
        }
    })

    test('num-tail/bigint-opt-receiver-arithmetic', async () => {
        // Optional-bigint receiver (duration_ms, = 5400000 for worklog 1,
        // present). const-operand arithmetic
        // (subtract/modulo/minValue/maxValue) keep the OPTIONAL marker → every
        // leaf `?: bigint`. Over 5400000n:
        // subtract(1n) = 5399999n, modulo(1000000n) = 400000n, minValue(1n) =
        // greatest(5400000,1) = 5400000n, maxValue(1n) = least(5400000,1) = 1n.
        const expected = {
            id: 1,
            s: 5399999n,
            mo: 400000n,
            mn: 5400000n,
            mx: 1n,
        }
        ctx.mockNext(expected)
        const row = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    s: tIssueWorklog.durationMs.subtract(1n),
                    mo: tIssueWorklog.durationMs.modulo(1000000n),
                    mn: tIssueWorklog.durationMs.minValue(1n),
                    mx: tIssueWorklog.durationMs.maxValue(1n),
                })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, duration_ms - ?1 as s, duration_ms % ?2 as mo, max(duration_ms, ?3) as mn, min(duration_ms, ?4) as mx from issue_worklog where id = ?5"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1n,
            1000000n,
            1n,
            1n,
            1,
          ]
        `)
        assertType<
            Exact<
                typeof row,
                {
                    id: number
                    s?: bigint
                    mo?: bigint
                    mn?: bigint
                    mx?: bigint
                }
            >
        >()
        if (ctx.realDbEnabled) {
            expect(row.id).toBe(1)
            expect(BigInt(row.s!)).toBe(5399999n)
            expect(BigInt(row.mo!)).toBe(400000n)
            expect(BigInt(row.mn!)).toBe(5400000n)
            expect(BigInt(row.mx!)).toBe(1n)
        } else {
            expect(row).toEqual(expected)
        }
    })

    test('num-tail/direct-divide-value-projection', async () => {
        // A bare `divide` projected directly (never fed into another operator).
        // Both operands are required columns on issue 1 (priority = 2, id = 1), so
        // the result is a required `number`: 2 / 1 = 2.
        const expected = [{ id: 1, dv: 2 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    dv: tIssue.priority.divide(tIssue.id),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cast(priority as real) / id as dv from issue where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; dv: number }>>>()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(Number(result[0]!.dv)).toBeCloseTo(2, 5)
        } else {
            expect(result).toEqual(expected)
        }
    })
})
