// Coverage of the bigint / IntegersType / RealsType TYPE-DISPATCH arms of
// the numeric value-source methods. The existing select.numeric-ops /
// select.value-source.trig files exercise these methods only on plain
// `int`/`double` operands (`tIssue.priority`), which take the `else`
// branch of each method; the bigint and custom* arms (e.g.
// `ceil()` over a bigint, `round()` over a RealsType) were never
// reached. The emitted SQL is identical to the non-custom version — what
// the custom arm changes is the result's carried value-type — so the
// branch is exercised purely by feeding a differently-typed operand.
//
// Operand sources: bigint coverage comes from the read-only
// `viewCount` column (seed default 0); IntegersType/RealsType come from
// `const(v, a class of IntegersType)` or `const(v, a class of RealsType)`, which bind a plain
// number — EXCEPT the arithmetic-and-sign arms, which run over the real
// `cost_cents` / `billed_amount` worklog columns (marshalled, so `col OP col`
// stays resolvable and the results come back as clean numbers). The
// arithmetic with a `double` operand, `double-arithmetic`, uses a typed
// `priority.asDouble()` operand, which stays resolvable on every real DB —
// a const-built custom operand would emit two untyped params that postgres
// rejects as `unknown <op> unknown`.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tIssueWorklog, tReleaseDraft, vReleaseOverview, type Money, type ReleaseTag } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { IntegersType, RealsType, sync } from '#ts-sql-query'

// The data types of the values of the user, each one a class of the family of its values
abstract class ScoreCountType extends IntegersType<number, 'ScoreCount'> {
    static override readonly type = 'ScoreCount'
}
abstract class ScoreType extends RealsType<number, 'Score'> {
    static override readonly type = 'Score'
}
abstract class ReleaseTagType extends IntegersType<ReleaseTag, 'ReleaseTag'> {
    static override readonly type = 'ReleaseTag'
}
abstract class MoneyType extends RealsType<Money, 'Money'> {
    static override readonly type = 'Money'
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('own-numeric/own-int-abs', async () => {
        // IntegersType operand keeps the IntegersType result type through
        // abs.
        // This SQLite build returns abs of an integer as a
        // plain integer, so the value round-trips in both modes.
        const score = ctx.conn.const(7, ScoreCountType)
        const expected = [{ id: 1, a: 7 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    a: score.abs(),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, abs(?1) as a from issue where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            7,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; a: number }>>>()
        expect(result).toEqual(expected)
    })

    test('own-numeric/double-arithmetic', async () => {
        // Arithmetic with a `double` operand gives a double. A typed column operand
        // (`priority.asDouble()`) keeps the SQL resolvable on every real
        // DB — a const-built operand would emit two untyped params that
        // postgres rejects as `unknown <op> unknown`.
        const base = tIssue.priority.asDouble() // priority(id=1) = 2 -> 2.0
        const expected = [{ id: 1, sum: 4, diff: 1, prod: 4 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    sum: base.add(2),
                    diff: base.subtract(1),
                    prod: base.multiply(2),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast(priority as real) + ?1 as sum, cast(priority as real) - ?2 as diff, cast(priority as real) * ?3 as prod from issue where id = ?4"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            1,
            2,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; sum: number; diff: number; prod: number }>>>()
        expect(result).toEqual(expected)
    })

    test('own-numeric/own-double-roundn', async () => {
        // `roundn` on a RealsType const keeps the RealsType type; the number
        // of decimals is a plain number. The typeName is marshalled through its base
        // double on the connection, so the result round-trips as a number even where
        // the expression is cast to an exact type the driver hands over as a string.
        const v = ctx.conn.const(8, ScoreType)
        const expected = [{ id: 1, rn: 8 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    rn: v.roundn(2),
                })
                .executeSelectMany(),
        )
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    rn: number
                }>
            >
        >()
        if (ctx.realDbEnabled) {
            const row = result[0]!
            expect(row.id).toBe(1)
            expect(row.rn).toBe(8)
        } else {
            expect(result).toEqual(expected)
        }
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, round(?1, ?2) as rn from issue where id = ?3"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            8,
            2,
            1,
          ]
        `)
    })

    test('own-numeric/cast-double-as-int-and-bigint', async () => {
        // asInt()/asBigint() over a `double` take the unsafe-round arm
        // (a non-typesafe cast): the operand is wrapped in `round(...)`
        // and re-typed to int / bigint respectively.
        const d = ctx.conn.const(1.7, 'double')
        const expected = [{ id: 1, asInt: 2, asBig: 2n }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    asInt: d.asInt(),
                    asBig: d.asBigint(),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast(round(?1) as integer) as asInt, cast(round(?2) as integer) as asBig from issue where id = ?3"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1.7,
            1.7,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; asInt: number; asBig: bigint }>>>()
        expect(result).toEqual(expected)
    })
    test('own-numeric/bigint-arithmetic-and-sign', async () => {
        // Bigint arithmetic (add/subtract/modulo/minValue/maxValue/abs) keeps
        // the bigint result; sign() returns a plain number. view_count is a
        // marshalled bigint column (seed default 0). minValue/maxValue clamp via
        // greatest/least, so over 0 the bounds bind: minValue(5n)=5n,
        // maxValue(-3n)=-3n. `sg` comes back as a number (0, not 0n).
        const expected = [{ id: 1, a: 1n, s: -1n, m: 0n, mn: 5n, mx: -3n, ab: 0n, sg: 0 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    a: tIssue.viewCount.add(1n),
                    s: tIssue.viewCount.subtract(1n),
                    m: tIssue.viewCount.modulo(2n),
                    mn: tIssue.viewCount.minValue(5n),
                    mx: tIssue.viewCount.maxValue(-3n),
                    ab: tIssue.viewCount.abs(),
                    sg: tIssue.viewCount.sign(),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, view_count + ?1 as a, view_count - ?2 as s, view_count % ?3 as m, max(view_count, ?4) as mn, min(view_count, ?5) as mx, abs(view_count) as ab, sign(view_count) as sg from issue where id = ?6"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1n,
            1n,
            2n,
            5n,
            -3n,
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    a: bigint
                    s: bigint
                    m: bigint
                    mn: bigint
                    mx: bigint
                    ab: bigint
                    sg: number
                }>
            >
        >()
        expect(result).toEqual(expected)
    })

    test('own-numeric/bigint-arithmetic-optional', async () => {
        // Bigint arithmetic over the optional `duration_ms` column carries the
        // 'optional' marker through the operator, so `d` is `bigint | undefined`.
        // Worklog 1 has duration_ms = 5400000, so add(1n) = 5400001n.
        const expected = [{ id: 1, d: 5400001n }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    d: tIssueWorklog.durationMs.add(1n),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, duration_ms + ?1 as d from issue_worklog where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1n,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; d?: bigint }>>>()
        expect(result).toEqual(expected)
    })
    test('own-numeric/own-double-roundn-with-number-value-source-precision', async () => {
        // `roundn` on a RealsType receiver has two overloads: the literal
        // precision (`v.roundn(2)`, covered in own-double-roundn)
        // and the number value source precision arm exercised here — the second
        // argument is a column value source (`tIssue.priority`), so the
        // emitted SQL rounds to a column-driven number of decimals.
        // round(8, priority=2) = 8 > 7 → true. The comparison keeps the result
        // a boolean (a RealsType result leaks per-driver string/number, so
        // wrapping it in a predicate gives one cross-dialect value assertion).
        const v = ctx.conn.const(8, ScoreType)
        const expected = { id: 1, big: true }
        ctx.mockNext(expected)
        const row = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    big: v.roundn(tIssue.priority).greaterThan(7),
                })
                .executeSelectOne(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, round(?1, priority) > ?2 as big from issue where id = ?3"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            8,
            7,
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; big: boolean }>>()
        expect(row).toEqual(expected)
    })

    test('own-numeric/own-int-arithmetic-and-sign', async () => {
        // Arithmetic / min-max operators on an IntegersType operand. modulo uses
        // the own-RHS overload (cost % cost); sign() drops the brand to a
        // plain number. All carry leaf `number`; SQL is over the typed
        // `cost_cents` column (=100 for worklog 1). minValue/maxValue clamp via
        // greatest/least: minValue(150)=150, maxValue(80)=80.
        const expected = [{ id: 1, a: 102, s: 99, mu: 200, mo: 0, mn: 150, mx: 80, sg: 1 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    a: tIssueWorklog.costCents.add(2),
                    s: tIssueWorklog.costCents.subtract(1),
                    mu: tIssueWorklog.costCents.multiply(2),
                    mo: tIssueWorklog.costCents.modulo(tIssueWorklog.costCents),
                    mn: tIssueWorklog.costCents.minValue(150),
                    mx: tIssueWorklog.costCents.maxValue(80),
                    sg: tIssueWorklog.costCents.sign(),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cost_cents + ?1 as a, cost_cents - ?2 as s, cost_cents * ?3 as mu, cost_cents % cost_cents as mo, max(cost_cents, ?4) as mn, min(cost_cents, ?5) as mx, sign(cost_cents) as sg from issue_worklog where id = ?6"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            1,
            2,
            150,
            80,
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    a: number
                    s: number
                    mu: number
                    mo: number
                    mn: number
                    mx: number
                    sg: number
                }>
            >
        >()
        expect(result).toEqual(expected)
    })

    test('own-numeric/own-double-arithmetic-and-sign', async () => {
        // add/subtract/multiply/minValue/maxValue/abs/sign on a RealsType
        // operand. add uses the own-RHS overload (amount + amount); sign()
        // drops the brand. `billed_amount` ('Money', marshalled) = 200 for
        // worklog 1. minValue(250)=250, maxValue(150)=150.
        const expected = [{ id: 1, a: 400, s: 199, mu: 400, mn: 250, mx: 150, ab: 200, sg: 1 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    a: tIssueWorklog.billedAmount.add(tIssueWorklog.billedAmount),
                    s: tIssueWorklog.billedAmount.subtract(1),
                    mu: tIssueWorklog.billedAmount.multiply(2),
                    mn: tIssueWorklog.billedAmount.minValue(250),
                    mx: tIssueWorklog.billedAmount.maxValue(150),
                    ab: tIssueWorklog.billedAmount.abs(),
                    sg: tIssueWorklog.billedAmount.sign(),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, billed_amount + billed_amount as a, billed_amount - ?1 as s, billed_amount * ?2 as mu, max(billed_amount, ?3) as mn, min(billed_amount, ?4) as mx, abs(billed_amount) as ab, sign(billed_amount) as sg from issue_worklog where id = ?5"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
            250,
            150,
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    a: number
                    s: number
                    mu: number
                    mn: number
                    mx: number
                    ab: number
                    sg: number
                }>
            >
        >()
        expect(result).toEqual(expected)
    })

    test('own-numeric/own-arithmetic-both-operand-optional', async () => {
        // The own-VALUE-SOURCE-RHS arithmetic overload merges the argument's
        // optionality into the result while KEEPING the custom brand, so a
        // `required-custom.add(optional-custom)` yields an OPTIONAL custom leaf
        // (`?: number`). The optional operand is synthesized with `.asOptional()`
        // on the same required column — still present at runtime, so the value
        // is observed. Worklog 1: cost_cents 100 -> 200; billed_amount 200 -> 400.
        const expected = [{ id: 1, ci: 200, cd: 400 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    ci: tIssueWorklog.costCents.add(tIssueWorklog.costCents.asOptional()),
                    cd: tIssueWorklog.billedAmount.add(tIssueWorklog.billedAmount.asOptional()),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cost_cents + cost_cents as ci, billed_amount + billed_amount as cd from issue_worklog where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; ci?: number; cd?: number }>>>()
        expect(result).toEqual(expected)
    })

    test('own-numeric/bigint-arithmetic-value-source-rhs', async () => {
        // The bigint value-SOURCE-RHS arithmetic overload: add / subtract take
        // a bigint value source as the right operand, and the `.asOptional()`
        // RHS merges its optionality into the result (`?: bigint`). view_count
        // is 0 (default) for issue 1, so every result is 0n (the optional leaf
        // is still present).
        const expected = [{ id: 1, a: 0n, s: 0n, o: 0n }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    a: tIssue.viewCount.add(tIssue.viewCount),
                    s: tIssue.viewCount.subtract(tIssue.viewCount),
                    o: tIssue.viewCount.add(tIssue.viewCount.asOptional()),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, view_count + view_count as a, view_count - view_count as s, view_count + view_count as o from issue where id = ?1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; a: bigint; s: bigint; o?: bigint }>>>()
        expect(result).toEqual(expected)
    })

    test('own-numeric/value-when-null-and-null-if-value-on-bigint-own-int-own-double', async () => {
        // `valueWhenNull` / `nullIfValue` are redefined on the bigint /
        // IntegersType / RealsType leaves with a brand-keeping return branch:
        // valueWhenNull re-imposes `required` (coalesce), nullIfValue re-imposes
        // `optional` (nullif), and the carried bigint / IntegersType / RealsType
        // type is preserved. The other tests only exercise the plain
        // number value source versions of these two methods.
        //
        // Worklog 2 has duration_ms NULL, so coalesce(duration_ms, 0n) surfaces
        // the 0n fallback (proving the required re-imposition fires) while
        // nullif(duration_ms, 0n) stays NULL -> the optional `dni` leaf is
        // absent. cost_cents 100 and billed_amount 50 are non-null marshalled
        // columns (Cents -> int, Money -> double), so their nullIfValue(0)
        // results come back present as clean numbers.
        const expected = [{ id: 2, dwn: 0n, cwn: 100, cni: 100, bwn: 50, bni: 50 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(2))
                .select({
                    id: tIssueWorklog.id,
                    dwn: tIssueWorklog.durationMs.valueWhenNull(0n),
                    dni: tIssueWorklog.durationMs.nullIfValue(0n),
                    cwn: tIssueWorklog.costCents.valueWhenNull(0),
                    cni: tIssueWorklog.costCents.nullIfValue(0),
                    bwn: tIssueWorklog.billedAmount.valueWhenNull(0),
                    bni: tIssueWorklog.billedAmount.nullIfValue(0),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, ifnull(duration_ms, ?1) as dwn, nullif(duration_ms, ?2) as dni, ifnull(cost_cents, ?3) as cwn, nullif(cost_cents, ?4) as cni, ifnull(billed_amount, ?5) as bwn, nullif(billed_amount, ?6) as bni from issue_worklog where id = ?7"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            0n,
            0n,
            0,
            0,
            0,
            0,
            2,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    dwn: bigint
                    dni?: bigint
                    cwn: number
                    cni?: number
                    bwn: number
                    bni?: number
                }>
            >
        >()
        expect(result).toEqual(expected)
    })

    test('own-numeric/own-double-roundn-with-own-double-value-source-precision', async () => {
        // roundn with a BRAND-MATCHED RealsType value source as the precision
        // argument (same 'Score' brand as the receiver). round(8, 2) = 8 > 7 ->
        // true (wrapped in a predicate for one cross-dialect value, since a
        // RealsType result leaks per-driver).
        const v = ctx.conn.const(8, ScoreType)
        const prec = ctx.conn.const(2, ScoreType)
        const expected = { id: 1, big: true }
        ctx.mockNext(expected)
        const row = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    big: v.roundn(prec).greaterThan(7),
                })
                .executeSelectOne(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, round(?1, ?2) > ?3 as big from issue where id = ?4"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            8,
            2,
            7,
            1,
          ]
        `)
        assertType<Exact<typeof row, { id: number; big: boolean }>>()
        expect(row).toEqual(expected)
    })

    test('own-numeric/own-double-modulo-value-source', async () => {
        // modulo over a RealsType operand with a RealsType value source on the
        // RHS keeps the RealsType leaf. billed_amount 200 % 200 = 0; 'Money' is
        // marshalled to double, so the result is a clean number.
        const expected = [{ id: 1, m: 0 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    m: tIssueWorklog.billedAmount.modulo(tIssueWorklog.billedAmount),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, mod(billed_amount, billed_amount) as m from issue_worklog where id = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; m: number }>>>()
        expect(result).toEqual(expected)
    })

    test('own-numeric/own-int-modulo-const', async () => {
        // modulo over an IntegersType operand with a literal RHS keeps the IntegersType
        // leaf. cost_cents 100 % 2 = 0; 'Cents' is marshalled to int, so the result
        // is a clean number.
        const expected = [{ id: 1, m: 0 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    m: tIssueWorklog.costCents.modulo(2),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, cost_cents % ?1 as m from issue_worklog where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; m: number }>>>()
        expect(result).toEqual(expected)
    })

    test('own-numeric/branded-newtype-keeps-or-erases-the-brand', async () => {
        // On a branded-newtype receiver (`ReleaseTag` = IntegersType, `Money` =
        // RealsType), brand-KEEPING methods carry the brand through while
        // brand-ERASING ones drop it to a plain `number`: `abs` keeps `ReleaseTag`,
        // `sign` returns `number` on both. Both brands are marshalled (ReleaseTag→int,
        // Money→double), so the results read back as clean numbers: abs(5)=5,
        // sign(5)=1, sign(4)=1.
        const tag = ctx.conn.const(5 as ReleaseTag, ReleaseTagType)
        const money = ctx.conn.const(4 as Money, MoneyType)
        const expected = [{ id: 1, keepInt: 5, eraseInt: 1, eraseDbl: 1 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    keepInt: tag.abs(), // IntegersType KEEP → ReleaseTag
                    eraseInt: tag.sign(), // IntegersType ERASE → number
                    eraseDbl: money.sign(), // RealsType ERASE → number
                })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, abs(?1) as keepInt, sign(?2) as eraseInt, sign(?3) as eraseDbl from issue where id = ?4"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            5,
            5,
            4,
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    keepInt: ReleaseTag
                    eraseInt: number
                    eraseDbl: number
                }>
            >
        >()
        expect(result).toEqual(expected)
    })

    test('own-numeric/own-double-add-with-branded-type-const-operand', async () => {
        // RealsType `add` with a branded TYPE const as the right operand
        // (`billedAmount.add(const(2 as Money, MoneyType))`).
        // billed_amount ('Money'→double) is 200 for worklog 1, so 200 + 2 = 202
        // (clean number).
        const money2 = ctx.conn.const(2 as Money, MoneyType)
        const expected = [{ id: 1, cd: 202 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    cd: tIssueWorklog.billedAmount.add(money2),
                })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, billed_amount + ?1 as cd from issue_worklog where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; cd: number }>>>()
        expect(result).toEqual(expected)
    })

    test('own-numeric/optional-own-receiver-add-keeps-brand-and-optional', async () => {
        // An OPTIONAL branded IntegersType receiver (`optionalReleaseOrdinal`,
        // ReleaseTag via plusOffsetAdapter) through the `add` operator: the result
        // stays OPTIONAL and keeps the ReleaseTag brand (`ord?: ReleaseTag`). The
        // view's optional_release_ordinal = release id (release 1 has download_count,
        // so it is present) and the column reads +1000 via plusOffsetAdapter, so the
        // emitted `optional_release_ordinal + $1` sums the RAW value.
        const tag10 = ctx.conn.const(10 as ReleaseTag, ReleaseTagType)
        const expected = [{ id: 1, ord: 1011 }]
        ctx.mockNext([{ id: 1, ord: 11 }])
        const result = sync(
            ctx.conn
                .selectFrom(vReleaseOverview)
                .where(vReleaseOverview.id.equals(1))
                .select({
                    id: vReleaseOverview.id,
                    ord: vReleaseOverview.optionalReleaseOrdinal.add(tag10),
                })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, optional_release_ordinal + ?1 as ord from release_overview where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            10,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; ord?: ReleaseTag }>>>()
        expect(result).toEqual(expected)
    })

    test('own-numeric/brand-survival-own-int-minmax', async () => {
        // minValue / maxValue on a branded ReleaseTag (IntegersType) value keep the
        // ReleaseTag brand. minValue clamps via greatest, maxValue via least. Over 6
        // with a branded operand: minValue(10)=greatest(6,10)=10,
        // maxValue(10)=least(6,10)=6. ReleaseTag is marshalled to int → clean numbers.
        const tag = ctx.conn.const(6 as ReleaseTag, ReleaseTagType)
        const expected = [{ id: 1, mn: 10, mx: 6 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    mn: tag.minValue(10 as ReleaseTag),
                    mx: tag.maxValue(10 as ReleaseTag),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, max(?1, ?2) as mn, min(?3, ?4) as mx from issue where id = ?5"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            6,
            10,
            6,
            10,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; mn: ReleaseTag; mx: ReleaseTag }>>>()
        expect(result).toEqual(expected)
    })

    test('own-numeric/brand-survival-own-int-arithmetic', async () => {
        // add / subtract / multiply / modulo on a branded ReleaseTag (IntegersType)
        // value keep the ReleaseTag brand. Over 6 with branded operands: add(4)=10,
        // subtract(4)=2, multiply(2)=12, modulo(4)=2. ReleaseTag is marshalled to
        // int → clean integers.
        const tag = ctx.conn.const(6 as ReleaseTag, ReleaseTagType)
        const expected = [{ id: 1, a: 10, s: 2, mu: 12, mo: 2 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    a: tag.add(4 as ReleaseTag),
                    s: tag.subtract(4 as ReleaseTag),
                    mu: tag.multiply(2 as ReleaseTag),
                    mo: tag.modulo(4 as ReleaseTag),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, ?1 + ?2 as a, ?3 - ?4 as s, ?5 * ?6 as mu, ?7 % ?8 as mo from issue where id = ?9"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            6,
            4,
            6,
            4,
            6,
            2,
            6,
            4,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; a: ReleaseTag; s: ReleaseTag; mu: ReleaseTag; mo: ReleaseTag }>>>()
        expect(result).toEqual(expected)
    })

    test('own-numeric/brand-survival-own-int-nullhandling', async () => {
        // valueWhenNull / nullIfValue on a branded ReleaseTag (IntegersType) const
        // keep the ReleaseTag brand. valueWhenNull re-imposes `required`
        // (coalesce), nullIfValue re-imposes `optional` (nullif). Over receiver 6:
        // coalesce(6, 0)=6 and nullif(6, 0)=6 (6≠0, so the optional leaf is
        // present). ReleaseTag is marshalled to int → clean numbers.
        const tag = ctx.conn.const(6 as ReleaseTag, ReleaseTagType)
        const expected = [{ id: 1, vwn: 6, niv: 6 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    vwn: tag.valueWhenNull(0 as ReleaseTag),
                    niv: tag.nullIfValue(0 as ReleaseTag),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, ifnull(?1, ?2) as vwn, nullif(?3, ?4) as niv from issue where id = ?5"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            6,
            0,
            6,
            0,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; vwn: ReleaseTag; niv?: ReleaseTag }>>>()
        expect(result).toEqual(expected)
    })

    test('own-numeric/brand-survival-own-double-abs-and-rounding', async () => {
        // abs / ceil / floor / round on a branded Money (RealsType) const keep
        // the Money brand. Over the integer input 4 each result is the clean
        // integer 4. Money is marshalled to double, so every leaf reads back as a
        // clean number.
        const money = ctx.conn.const(4 as Money, MoneyType)
        const expected = [
            {
                id: 1,
                ab: 4,
                ce: 4,
                fl: 4,
                ro: 4,
            },
        ]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    ab: money.abs(),
                    ce: money.ceil(),
                    fl: money.floor(),
                    ro: money.round(),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, abs(?1) as ab, ceil(?2) as ce, floor(?3) as fl, round(?4) as ro from issue where id = ?5"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            4,
            4,
            4,
            4,
            1,
          ]
        `)
        assertType<
            Exact<
                typeof result,
                Array<{
                    id: number
                    ab: Money
                    ce: Money
                    fl: Money
                    ro: Money
                }>
            >
        >()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(result[0]!.ab).toBeCloseTo(4, 5)
            expect(result[0]!.ce).toBeCloseTo(4, 5)
            expect(result[0]!.fl).toBeCloseTo(4, 5)
            expect(result[0]!.ro).toBeCloseTo(4, 5)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('own-numeric/brand-survival-own-double-roundn', async () => {
        // roundn on a branded Money (RealsType) const keeps the Money brand
        // through both overloads: the literal-precision arm (`roundn(2)`) and the
        // value-source-precision arm (`roundn(<Money const>)`). round(8, 2)=8 for
        // both. Money is marshalled to double, so each leaf reads back as a clean
        // number; the real-DB branch asserts with toBeCloseTo.
        const money = ctx.conn.const(8 as Money, MoneyType)
        const prec = ctx.conn.const(2 as Money, MoneyType)
        const expected = [{ id: 1, rl: 8, rv: 8 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    rl: money.roundn(2),
                    rv: money.roundn(prec),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, round(?1, ?2) as rl, round(?3, ?4) as rv from issue where id = ?5"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            8,
            2,
            8,
            2,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; rl: Money; rv: Money }>>>()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(result[0]!.rl).toBeCloseTo(8, 5)
            expect(result[0]!.rv).toBeCloseTo(8, 5)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('own-numeric/brand-survival-own-double-arithmetic', async () => {
        // add / subtract on a branded Money (RealsType) value keep the Money
        // brand. A bare const receiver would emit two untyped placeholders postgres
        // can't resolve for these operators; a leading round() (identity for the
        // integer receiver 8) types the left operand as numeric so the operator
        // resolves, without changing the value. Over round(8)=8 with a branded
        // operand: add(2)=10, subtract(2)=6. Money is marshalled to double → clean
        // numbers; the real-DB branch asserts with toBeCloseTo.
        const money = ctx.conn.const(8 as Money, MoneyType)
        const base = ctx.conn.const(2 as Money, MoneyType)
        const expected = [{ id: 1, a: 10, s: 6 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    a: money.round().add(base),
                    s: money.round().subtract(base),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, round(?1) + ?2 as a, round(?3) - ?4 as s from issue where id = ?5"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            8,
            2,
            8,
            2,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; a: Money; s: Money }>>>()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(result[0]!.a).toBeCloseTo(10, 5)
            expect(result[0]!.s).toBeCloseTo(6, 5)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('own-numeric/brand-survival-own-double-minmax', async () => {
        // minValue / maxValue on a branded Money (RealsType) value keep the Money
        // brand. minValue clamps via greatest, maxValue via least. A bare const
        // receiver would emit greatest/least over two untyped placeholders, which
        // postgres compares as text ('10' sorts before '8'); a leading round()
        // (identity for the integer receiver 8) types the left operand so the
        // comparison is numeric. Over round(8)=8 with a branded operand:
        // minValue(10)=greatest(8,10)=10, maxValue(10)=least(8,10)=8. Money is
        // marshalled to double → clean numbers; the real-DB branch asserts with
        // toBeCloseTo.
        const money = ctx.conn.const(8 as Money, MoneyType)
        const expected = [{ id: 1, mn: 10, mx: 8 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    mn: money.round().minValue(10 as Money),
                    mx: money.round().maxValue(10 as Money),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, max(round(?1), ?2) as mn, min(round(?3), ?4) as mx from issue where id = ?5"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            8,
            10,
            8,
            10,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; mn: Money; mx: Money }>>>()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(result[0]!.mn).toBeCloseTo(10, 5)
            expect(result[0]!.mx).toBeCloseTo(8, 5)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('own-numeric/brand-survival-own-double-modulo', async () => {
        // modulo on a branded Money (RealsType) const keeps the Money brand. It
        // emits self-typing SQL over placeholders (modulo casts to numeric), so it
        // resolves directly without a type anchor. Over receiver 8 with a branded
        // operand: modulo(2)=0. Money is marshalled to double → a clean number; the
        // real-DB branch asserts with toBeCloseTo.
        const money = ctx.conn.const(8 as Money, MoneyType)
        const base = ctx.conn.const(2 as Money, MoneyType)
        const expected = [{ id: 1, mo: 0 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    mo: money.modulo(base),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, mod(?1, ?2) as mo from issue where id = ?3"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            8,
            2,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; mo: Money }>>>()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(result[0]!.mo).toBeCloseTo(0, 5)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('own-numeric/brand-survival-own-double-nullhandling', async () => {
        // valueWhenNull / nullIfValue on a branded Money (RealsType) const keep
        // the Money brand. valueWhenNull re-imposes `required` (coalesce),
        // nullIfValue re-imposes `optional` (nullif). Over receiver 8:
        // coalesce(8, 0)=8 and nullif(8, 0)=8 (8≠0, so the optional leaf is
        // present). Money is marshalled to double → clean numbers; the real-DB
        // branch asserts with toBeCloseTo.
        const money = ctx.conn.const(8 as Money, MoneyType)
        const expected = [{ id: 1, vwn: 8, niv: 8 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.id.equals(1))
                .select({
                    id: tIssue.id,
                    vwn: money.valueWhenNull(0 as Money),
                    niv: money.nullIfValue(0 as Money),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, ifnull(?1, ?2) as vwn, nullif(?3, ?4) as niv from issue where id = ?5"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            8,
            0,
            8,
            0,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; vwn: Money; niv?: Money }>>>()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(result[0]!.vwn).toBeCloseTo(8, 5)
            expect(result[0]!.niv).toBeCloseTo(8, 5)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('own-numeric/adapter-column-through-non-add-arithmetic', async () => {
        // The per-column TypeAdapter (plusOffsetAdapter, read +1000) on the branded
        // IntegersType view column propagates through `subtract` (the arithmetic result
        // reads +1000), keeping the ReleaseTag brand and the receiver's optionality.
        // The view maps the ordinal to release id; release 1 has a non-null
        // download_count so `optionalReleaseOrdinal` is present, and it is 1 →
        // `optSub` = (1 - 1) + 1000 = 1000.
        const one = ctx.conn.const(1 as ReleaseTag, ReleaseTagType)
        const expected = [{ id: 1, optSub: 1000 }]
        ctx.mockNext([{ id: 1, optSub: 0 }])
        const result = sync(
            ctx.conn
                .selectFrom(vReleaseOverview)
                .where(vReleaseOverview.id.equals(1))
                .select({
                    id: vReleaseOverview.id,
                    optSub: vReleaseOverview.optionalReleaseOrdinal.subtract(one),
                })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, optional_release_ordinal - ?1 as optSub from release_overview where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; optSub?: ReleaseTag }>>>()
        expect(result).toEqual(expected)
    })

    test('own-numeric/own-double-add-number-literal-overload', async () => {
        // The `add(value: number)` overload on a RealsType receiver (distinct from
        // the `add` overload that takes a RealsType value source). The
        // column is declared `<number, 'Money'>`, so its value type is a plain number
        // and the result leaf is `number` (not branded). `billed_amount` ('Money' ->
        // double, marshalled, no per-column adapter) = 200 for worklog 1, so the literal
        // binds raw and 200 + 2 = 202.
        const expected = [{ id: 1, cd: 202 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tIssueWorklog)
                .where(tIssueWorklog.id.equals(1))
                .select({
                    id: tIssueWorklog.id,
                    cd: tIssueWorklog.billedAmount.add(2),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, billed_amount + ?1 as cd from issue_worklog where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; cd: number }>>>()
        expect(result).toEqual(expected)
    })

    test('own-numeric/own-double-adapter-column-through-multiply', async () => {
        // `shiftedAmount` is a RealsType ('Money') column carrying a per-column
        // TypeAdapter (plusOffsetAdapter: read +1000 / write -1000) and reading its DB
        // DEFAULT of 300. `.multiply(2)` takes the number-literal overload, so the
        // result leaf is a plain `number`. The factor 2 is a number without a unit, so
        // it is bound as it is, not through the adapter; the DB multiplies the raw
        // stored 300 (300 * 2 = 600), and the product is read back THROUGH the adapter
        // (+1000): 600 + 1000 = 1600. The mock supplies the raw pre-read value; the
        // projector applies the +1000 read on both paths.
        const expected = [{ id: 1, v: 1600 }]
        ctx.mockNext([{ id: 1, v: 600 }])
        const result = sync(
            ctx.conn
                .selectFrom(tReleaseDraft)
                .where(tReleaseDraft.id.equals(1))
                .select({
                    id: tReleaseDraft.id,
                    v: tReleaseDraft.shiftedAmount.multiply(2),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, shifted_amount * ?1 as v from release_draft where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; v: number }>>>()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(result[0]!.v).toBeCloseTo(1600, 5)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('own-numeric/optional-own-double-receiver-through-multiply', async () => {
        // An OPTIONAL RealsType receiver (`budget`, 'Money', no per-column adapter)
        // through the `multiply(number)` operator keeps the receiver's optionality:
        // the result leaf is `?: number`. Draft 1 has budget = 1500.5 (present), so the
        // literal binds raw and 1500.5 * 2 = 3001.
        const expected = [{ id: 1, v: 3001 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tReleaseDraft)
                .where(tReleaseDraft.id.equals(1))
                .select({
                    id: tReleaseDraft.id,
                    v: tReleaseDraft.budget.multiply(2),
                })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, budget * ?1 as v from release_draft where id = ?2"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2,
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; v?: number }>>>()
        if (ctx.realDbEnabled) {
            expect(result[0]!.id).toBe(1)
            expect(result[0]!.v).toBeCloseTo(3001, 5)
        } else {
            expect(result).toEqual(expected)
        }
    })

    test('own-numeric/minmax-optional-own-double-receiver-poisons', async () => {
        // Receiver-optional poison CASE on a RealsType receiver: `budget`
        // ('Money', optional, no per-column adapter). The plain-number operand overload
        // returns app type `number`, so the leaf is `?: number` (Money's app type is
        // number). Draft 1 has budget = 1500.5 → minValue(100)=greatest(1500.5,100)=1500.5,
        // maxValue(100)=least(1500.5,100)=100; draft 2 has NULL budget → both poison to
        // NULL (keys absent). The receiver-only poison guards a single operand.
        const expected = [{ id: 1, mn: 1500.5, mx: 100 }, { id: 2 }]
        ctx.mockNext(expected)
        const result = sync(
            ctx.conn
                .selectFrom(tReleaseDraft)
                .select({
                    id: tReleaseDraft.id,
                    mn: tReleaseDraft.budget.minValue(100),
                    mx: tReleaseDraft.budget.maxValue(100),
                })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, max(budget, ?1) as mn, min(budget, ?2) as mx from release_draft order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            100,
            100,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; mn?: number; mx?: number }>>>()
        expect(result).toEqual(expected)
    })
    test('own-numeric/minmax-operand-optional-own-int-keeps-brand', async () => {
        // Operand-optional poison CASE on an IntegersType: `releaseOrdinal` is a
        // REQUIRED branded ReleaseTag view column (id, read +1000 via plusOffsetAdapter);
        // `optionalReleaseOrdinal` is its OPTIONAL branded sibling. The value-source
        // overload keeps the ReleaseTag brand and merges the operand's optionality → the
        // leaf is `?: ReleaseTag`. The result reads through the receiver's plusOffsetAdapter
        // (+1000). Release 1 has both present → greatest/least(1,1)=1 → 1001; release 2 has
        // NULL optional_release_ordinal → poison (keys absent).
        // The result reads through plusOffsetAdapter (+1000), so the mock is primed with
        // the raw greatest/least output and the assertion expects it +1000. release 2 has
        // NULL optional_release_ordinal → poison; releases 1 and 3 clamp to 1001/1003.
        const expected = [{ id: 1, mn: 1001 as ReleaseTag, mx: 1001 as ReleaseTag }, { id: 2 }, { id: 3, mn: 1003 as ReleaseTag, mx: 1003 as ReleaseTag }]
        ctx.mockNext([{ id: 1, mn: 1, mx: 1 }, { id: 2 }, { id: 3, mn: 3, mx: 3 }])
        const result = sync(
            ctx.conn
                .selectFrom(vReleaseOverview)
                .select({
                    id: vReleaseOverview.id,
                    mn: vReleaseOverview.releaseOrdinal.minValue(vReleaseOverview.optionalReleaseOrdinal),
                    mx: vReleaseOverview.releaseOrdinal.maxValue(vReleaseOverview.optionalReleaseOrdinal),
                })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, max(release_ordinal, optional_release_ordinal) as mn, min(release_ordinal, optional_release_ordinal) as mx from release_overview order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ id: number; mn?: ReleaseTag; mx?: ReleaseTag }>>>()
        expect(result).toEqual(expected)
    })
    test('own-numeric/minmax-both-optional-own-int-keeps-brand', async () => {
        // Both-optional poison CASE on an IntegersType: `optionalReleaseOrdinal` on
        // both sides → the guard checks both operands joined by `or`, and the brand +
        // optionality both propagate → `?: ReleaseTag`. Release 1 present (1001); release 2
        // NULL → poison (keys absent). Closes the IntegersType both-optional poison arm.
        // The result reads through plusOffsetAdapter (+1000), so the mock is primed with
        // the raw greatest/least output and the assertion expects it +1000. release 2 has
        // NULL optional_release_ordinal → poison; releases 1 and 3 clamp to 1001/1003.
        const expected = [{ id: 1, mn: 1001 as ReleaseTag, mx: 1001 as ReleaseTag }, { id: 2 }, { id: 3, mn: 1003 as ReleaseTag, mx: 1003 as ReleaseTag }]
        ctx.mockNext([{ id: 1, mn: 1, mx: 1 }, { id: 2 }, { id: 3, mn: 3, mx: 3 }])
        const result = sync(
            ctx.conn
                .selectFrom(vReleaseOverview)
                .select({
                    id: vReleaseOverview.id,
                    mn: vReleaseOverview.optionalReleaseOrdinal.minValue(vReleaseOverview.optionalReleaseOrdinal),
                    mx: vReleaseOverview.optionalReleaseOrdinal.maxValue(vReleaseOverview.optionalReleaseOrdinal),
                })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, max(optional_release_ordinal, optional_release_ordinal) as mn, min(optional_release_ordinal, optional_release_ordinal) as mx from release_overview order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ id: number; mn?: ReleaseTag; mx?: ReleaseTag }>>>()
        expect(result).toEqual(expected)
    })
    test('own-numeric/minmax-both-required-own-int-value-source-keeps-brand', async () => {
        // A same-brand VALUE-SOURCE operand on a REQUIRED IntegersType receiver keeps the
        // ReleaseTag brand with no poison CASE (both operands required): the emitted SQL is
        // a bare greatest/least over two column refs and the leaf stays `ReleaseTag`.
        // release_ordinal reads +1000 → release 1 = 1001,
        // release 2 = 1002.
        // The result reads through plusOffsetAdapter (+1000), so the mock is primed with
        // the raw greatest/least output (1, 2, 3) and the assertion expects 1001/1002/1003.
        const expected = [
            { id: 1, mn: 1001 as ReleaseTag, mx: 1001 as ReleaseTag },
            { id: 2, mn: 1002 as ReleaseTag, mx: 1002 as ReleaseTag },
            { id: 3, mn: 1003 as ReleaseTag, mx: 1003 as ReleaseTag },
        ]
        ctx.mockNext([
            { id: 1, mn: 1, mx: 1 },
            { id: 2, mn: 2, mx: 2 },
            { id: 3, mn: 3, mx: 3 },
        ])
        const result = sync(
            ctx.conn
                .selectFrom(vReleaseOverview)
                .select({
                    id: vReleaseOverview.id,
                    mn: vReleaseOverview.releaseOrdinal.minValue(vReleaseOverview.releaseOrdinal),
                    mx: vReleaseOverview.releaseOrdinal.maxValue(vReleaseOverview.releaseOrdinal),
                })
                .orderBy('id')
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, max(release_ordinal, release_ordinal) as mn, min(release_ordinal, release_ordinal) as mx from release_overview order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ id: number; mn: ReleaseTag; mx: ReleaseTag }>>>()
        expect(result).toEqual(expected)
    })
})
