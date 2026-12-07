// Coverage of the CONST-receiver arm of the temporal date-part getters.
// the argument of a date part has two arms: a
// `isConstValue()` -> `forceTypeCast = true` arm that wraps the placeholder in
// a `::date`/`::time`/`::timestamp` cast inside `extract(...)`, and a plain
// column arm with no cast (the const-cast arm exists so an untyped `$1` inside
// `extract(...)` resolves on PostgreSQL). Here the receiver is a
// `const(new Date(...), 'localDate'|...)`, so it takes the const-cast arm; each
// dialect's cast form is pinned by the snapshot.
//
// The const values are fixed and TZ-independent under the suite's forced UTC,
// so every getter's realized value is deterministic and real-DB-validatable.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssueWorklog, tProjectRelease, tProjectReview } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { LocalDatesType } from '#ts-sql-query'

// The data types of the values of the user, each one a class of the family of its values
abstract class ReleaseDayType extends LocalDatesType<Date, 'ReleaseDay'> {
    static override readonly type = 'ReleaseDay'
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('const-localdate-getters', async () => {
        // getFullYear/getMonth/getDate/getDay on a `const(..., 'localDate')`.
        // 2024-01-15 is a Monday -> year 2024, month 0 (JS 0-indexed),
        // date 15, day-of-week 1. Each `extract(... from $N::date)` carries the
        // const cast.
        const d = ctx.conn.const(new Date(Date.UTC(2024, 0, 15)), 'localDate')
        const expected = [{ y: 2024, mo: 0, d: 15, dow: 1 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFromNoTable()
            .select({
                y: d.getFullYear(),
                mo: d.getMonth(),
                d: d.getDate(),
                dow: d.getDay(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(year from :0) as "y", extract(month from :1) - 1 as "mo", extract(day from :2) as "d", mod(trunc(:3) - trunc(:3, 'IW') + 1, 7) as "dow" from dual"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-01-15T00:00:00.000Z,
            2024-01-15T00:00:00.000Z,
            2024-01-15T00:00:00.000Z,
            2024-01-15T00:00:00.000Z,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ y: number; mo: number; d: number; dow: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('const-localtime-getters', async () => {
        // getHours/getMinutes/getSeconds on a `const(..., 'localTime')`.
        // 12:34:56 -> hours 12, minutes 34, seconds 56. Each
        // `extract(... from $N::time)` carries the const cast.
        const t = ctx.conn.const(new Date('1970-01-01T12:34:56Z'), 'localTime')
        const expected = [{ h: 12, m: 34, s: 56 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFromNoTable()
            .select({
                h: t.getHours(),
                m: t.getMinutes(),
                s: t.getSeconds(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(hour from :0) as "h", extract(minute from :1) as "m", trunc(extract(second from :2)) as "s" from dual"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1972-01-01T12:34:56.000Z,
            1972-01-01T12:34:56.000Z,
            1972-01-01T12:34:56.000Z,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ h: number; m: number; s: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('const-localdatetime-getters', async () => {
        // getFullYear/getMonth/getHours/getTime on a `const(..., 'localDateTime')`.
        // 2024-01-15 12:34:56 UTC -> year 2024, month 0, hours 12, epoch millis.
        // Each `extract(... from $N::timestamp)` carries the const cast.
        const ts = ctx.conn.const(new Date('2024-01-15T12:34:56Z'), 'localDateTime')
        const expected = [{ y: 2024, mo: 0, h: 12, t: Date.UTC(2024, 0, 15, 12, 34, 56) }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFromNoTable()
            .select({
                y: ts.getFullYear(),
                mo: ts.getMonth(),
                h: ts.getHours(),
                t: ts.getTime(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(year from :0) as "y", extract(month from :1) - 1 as "mo", extract(hour from :2) as "h", (trunc(timestamp '1970-01-01 00:00:00' + (:3 - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (:3 - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "t" from dual"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-01-15T12:34:56.000Z,
            2024-01-15T12:34:56.000Z,
            2024-01-15T12:34:56.000Z,
            2024-01-15T12:34:56.000Z,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ y: number; mo: number; h: number; t: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('const-localdatetime-pre-epoch-gettime', async () => {
        // getTime() outside the 1970..today window every other test sits in. 1969-12-30 12:00
        // is -129600000; 1969-12-31 12:00 is -43200000 — the last day before the epoch, where
        // a signed day count added to an unsigned time-of-day comes out sign-flipped; the
        // .500 case keeps a sub-second term pointing forward while the total is negative; and
        // 3002 sits above the upper bound of a seconds-since-epoch reading.
        const pre = ctx.conn.const(new Date('1969-12-30T12:00:00Z'), 'localDateTime')
        const eve = ctx.conn.const(new Date('1969-12-31T12:00:00Z'), 'localDateTime')
        const sub = ctx.conn.const(new Date('1969-12-30T12:00:00.500Z'), 'localDateTime')
        const far = ctx.conn.const(new Date('3002-01-01T00:00:00Z'), 'localDateTime')
        const expected = [{ pre: -129600000, eve: -43200000, sub: -129599500, far: Date.UTC(3002, 0, 1) }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFromNoTable()
            .select({
                pre: pre.getTime(),
                eve: eve.getTime(),
                sub: sub.getTime(),
                far: far.getTime(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select (trunc(timestamp '1970-01-01 00:00:00' + (:0 - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (:0 - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "pre", (trunc(timestamp '1970-01-01 00:00:00' + (:1 - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (:1 - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "eve", (trunc(timestamp '1970-01-01 00:00:00' + (:2 - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (:2 - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "sub", (trunc(timestamp '1970-01-01 00:00:00' + (:3 - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (:3 - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "far" from dual"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1969-12-30T12:00:00.000Z,
            1969-12-31T12:00:00.000Z,
            1969-12-30T12:00:00.500Z,
            3002-01-01T00:00:00.000Z,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ pre: number; eve: number; sub: number; far: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('const-localtime-milliseconds', async () => {
        // getMilliseconds on a `const(..., 'localTime')` — the sub-second arm of
        // the const-cast surface. 12:34:56 has a zero millisecond component, so
        // `extract(millisecond from $N::time)::integer % 1000` -> 0. The const
        // cast on the placeholder is pinned by the snapshot.
        const t = ctx.conn.const(new Date('1970-01-01T12:34:56Z'), 'localTime')
        const expected = [{ ms: 0 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFromNoTable()
            .select({
                ms: t.getMilliseconds(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select to_number(to_char(:0, 'FF3')) as "ms" from dual"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1972-01-01T12:34:56.000Z,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ ms: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('const-localdatetime-more-getters', async () => {
        // getDate/getDay/getMinutes/getSeconds/getMilliseconds on a
        // `const(..., 'localDateTime')` — the remaining component getters of the
        // const-cast surface. 2024-01-15 12:34:56 UTC is a Monday -> date 15,
        // day-of-week 1, minutes 34, seconds 56, milliseconds 0. Each
        // `extract(... from $N::timestamp)` carries the const cast.
        const ts = ctx.conn.const(new Date('2024-01-15T12:34:56Z'), 'localDateTime')
        const expected = [{ d: 15, dow: 1, m: 34, s: 56, ms: 0 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFromNoTable()
            .select({
                d: ts.getDate(),
                dow: ts.getDay(),
                m: ts.getMinutes(),
                s: ts.getSeconds(),
                ms: ts.getMilliseconds(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(day from :0) as "d", mod(trunc(timestamp '1970-01-01 00:00:00' + (:1 - timestamp '1970-01-01 00:00:00')) - trunc(timestamp '1970-01-01 00:00:00' + (:1 - timestamp '1970-01-01 00:00:00'), 'IW') + 1, 7) as "dow", extract(minute from :2) as "m", trunc(extract(second from :3)) as "s", to_number(to_char(:4, 'FF3')) as "ms" from dual"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-01-15T12:34:56.000Z,
            2024-01-15T12:34:56.000Z,
            2024-01-15T12:34:56.000Z,
            2024-01-15T12:34:56.000Z,
            2024-01-15T12:34:56.000Z,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ d: number; dow: number; m: number; s: number; ms: number }>>>()
        expect(rows).toEqual(expected)
    })

    // Chained getter after a projection modifier — each modifier returns the
    // temporal leaf unchanged (up to its optional marker), so the following
    // date-part getter still fires on a COLUMN receiver. The column arm carries
    // no const cast; the modifier shapes the extracted expression (coalesce /
    // nullif / plain) and the projected optional marker of the number leaf.

    test('chained-valuewhennull-localdate-getmonth', async () => {
        // `workDate.valueWhenNull(fallback).getMonth()` — valueWhenNull re-imposes
        // the `required` marker, so the getMonth leaf is a required `number`.
        // work_date is non-null on worklog 1 (2024-03-04), so coalesce yields
        // 2024-03-04 -> month 2 (March, JS 0-indexed).
        const fallback = new Date(Date.UTC(2000, 0, 1))
        const expected = [{ mo: 2 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssueWorklog)
            .where(tIssueWorklog.id.equals(1))
            .select({
                mo: tIssueWorklog.workDate.valueWhenNull(fallback).getMonth(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select extract(month from nvl(work_date, :0)) - 1 as "mo" from issue_worklog where id = :1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2000-01-01T00:00:00.000Z,
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ mo: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('chained-nullifvalue-localdate-getmonth', async () => {
        // `workDate.nullIfValue(other).getMonth()` — nullIfValue widens the leaf
        // to optional (nullif could yield NULL), so the getMonth leaf is
        // `?: number`. `other` (2000-01-01) differs from work_date, so
        // nullif yields 2024-03-04 -> month 2 (March, JS 0-indexed).
        const other = new Date(Date.UTC(2000, 0, 1))
        const expected = [{ mo: 2 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssueWorklog)
            .where(tIssueWorklog.id.equals(1))
            .select({
                mo: tIssueWorklog.workDate.nullIfValue(other).getMonth(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select extract(month from nullif(work_date, :0)) - 1 as "mo" from issue_worklog where id = :1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2000-01-01T00:00:00.000Z,
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ mo?: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('chained-asrequiredinoptionalobject-localdate-getmonth', async () => {
        // `reviewDate.asRequiredInOptionalObject().getMonth()` — the optional
        // review_date column re-marked `requiredInOptionalObject`. As the sole
        // projected field (no required sibling) the object is treated as optional,
        // so the getMonth leaf carries the undefined arm (`?: number`).
        // review 1: review_date 2024-05-20 -> month 4 (May, JS 0-indexed).
        const expected = [{ mo: 4 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tProjectReview)
            .where(tProjectReview.id.equals(1))
            .select({
                mo: tProjectReview.reviewDate.asRequiredInOptionalObject().getMonth(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select extract(month from review_date) - 1 as "mo" from project_review where id = :0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ mo?: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('chained-onlywhenornull-localtime-gethours', async () => {
        // `startedAt.onlyWhenOrNull(true).getHours()` — onlyWhenOrNull(true) keeps
        // the value source unchanged; the getHours leaf stays optional
        // (`?: number`). worklog 1: started_at 09:15:00 -> hours 9.
        const expected = [{ h: 9 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssueWorklog)
            .where(tIssueWorklog.id.equals(1))
            .select({
                h: tIssueWorklog.startedAt.onlyWhenOrNull(true).getHours(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select extract(hour from started_at) as "h" from issue_worklog where id = :0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ h?: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('chained-ignorewhenasnull-localtime-gethours', async () => {
        // `startedAt.ignoreWhenAsNull(false).getHours()` — ignoreWhenAsNull(false)
        // is the pass-through branch (the value flows unchanged); the getHours leaf
        // stays optional (`?: number`). worklog 1: started_at 09:15:00
        // -> hours 9.
        const expected = [{ h: 9 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssueWorklog)
            .where(tIssueWorklog.id.equals(1))
            .select({
                h: tIssueWorklog.startedAt.ignoreWhenAsNull(false).getHours(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select extract(hour from started_at) as "h" from issue_worklog where id = :0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ h?: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('chained-modifiers-own-local-date-time-getfullyear', async () => {
        // The five projection modifiers on the LocalDateTimesType column
        // signedOffAt, each followed by getFullYear — proving the modifier returns
        // the own-temporal leaf so the getter still fires, and pinning each
        // modifier's SQL shape + projected optional marker:
        //   valueWhenNull            -> coalesce(...), required `number` leaf
        //   nullIfValue              -> nullif(...),   optional leaf
        //   asRequiredInOptionalObject -> plain,       requiredInOptionalObject leaf
        //   onlyWhenOrNull(true)     -> plain (kept),  optional leaf
        //   ignoreWhenAsNull(false)  -> plain (kept),  optional leaf
        // vwn is required, so it anchors the object and the other four leaves
        // project as `?: number` (no undefined arm). release 1: signed_off_at
        // 2024-01-14 12:30:00 -> year 2024 for every arm (coalesce/nullif fall
        // through to the non-null column value).
        const fallback = new Date(Date.UTC(2000, 0, 1, 0, 0, 0))
        const other = new Date(Date.UTC(1999, 0, 1, 0, 0, 0))
        const expected = [{ vwn: 2024, nif: 2024, rio: 2024, own: 2024, ign: 2024 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.id.equals(1))
            .select({
                vwn: tProjectRelease.signedOffAt.valueWhenNull(fallback).getFullYear(),
                nif: tProjectRelease.signedOffAt.nullIfValue(other).getFullYear(),
                rio: tProjectRelease.signedOffAt.asRequiredInOptionalObject().getFullYear(),
                own: tProjectRelease.signedOffAt.onlyWhenOrNull(true).getFullYear(),
                ign: tProjectRelease.signedOffAt.ignoreWhenAsNull(false).getFullYear(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(year from nvl(signed_off_at, :0)) as "vwn", extract(year from nullif(signed_off_at, :1)) as "nif", extract(year from signed_off_at) as "rio", extract(year from signed_off_at) as "own", extract(year from signed_off_at) as "ign" from project_release where id = :2"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2000-01-01T00:00:00.000Z,
            1999-01-01T00:00:00.000Z,
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ vwn: number; nif?: number; rio?: number; own?: number; ign?: number }>>>()
        expect(rows).toEqual(expected)
    })
    // The optionalConst receiver arm of the same const-cast getter surface.
    // `optionalConst(..., kind)` is still a const value, so `isConstValue()` is
    // true and each getter takes the same `forceTypeCast` arm (identical SQL to
    // the required-const twin above). The only difference is the projected leaf:
    // an optional temporal receiver yields an optional number leaf
    // (`?: number`). The const values are non-null, so every getter
    // realizes a concrete part and the value assertion stays deterministic.

    test('optional-const-localdate-getters', async () => {
        // getFullYear/getMonth/getDate/getDay on an `optionalConst(..., 'localDate')`.
        // Same 2024-01-15 (Monday) const as const-localdate-getters -> year 2024,
        // month 0, date 15, day-of-week 1; every leaf projects as `?: number`.
        const d = ctx.conn.optionalConst(new Date(Date.UTC(2024, 0, 15)), 'localDate')
        const expected = [{ y: 2024, mo: 0, d: 15, dow: 1 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFromNoTable()
            .select({
                y: d.getFullYear(),
                mo: d.getMonth(),
                d: d.getDate(),
                dow: d.getDay(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(year from :0) as "y", extract(month from :1) - 1 as "mo", extract(day from :2) as "d", mod(trunc(:3) - trunc(:3, 'IW') + 1, 7) as "dow" from dual"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-01-15T00:00:00.000Z,
            2024-01-15T00:00:00.000Z,
            2024-01-15T00:00:00.000Z,
            2024-01-15T00:00:00.000Z,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ y?: number; mo?: number; d?: number; dow?: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('optional-const-localtime-getters', async () => {
        // getHours/getMinutes/getSeconds/getMilliseconds on an
        // `optionalConst(..., 'localTime')`. Same 12:34:56 const as
        // const-localtime-getters -> hours 12, minutes 34, seconds 56,
        // milliseconds 0; every leaf projects as `?: number`.
        const t = ctx.conn.optionalConst(new Date('1970-01-01T12:34:56Z'), 'localTime')
        const expected = [{ h: 12, m: 34, s: 56, ms: 0 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFromNoTable()
            .select({
                h: t.getHours(),
                m: t.getMinutes(),
                s: t.getSeconds(),
                ms: t.getMilliseconds(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(hour from :0) as "h", extract(minute from :1) as "m", trunc(extract(second from :2)) as "s", to_number(to_char(:3, 'FF3')) as "ms" from dual"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1972-01-01T12:34:56.000Z,
            1972-01-01T12:34:56.000Z,
            1972-01-01T12:34:56.000Z,
            1972-01-01T12:34:56.000Z,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ h?: number; m?: number; s?: number; ms?: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('optional-const-localdatetime-getters', async () => {
        // The full nine-getter set on an `optionalConst(..., 'localDateTime')`:
        // getFullYear/getMonth/getDate/getDay/getHours/getMinutes/getSeconds/
        // getMilliseconds/getTime. Same 2024-01-15 12:34:56 UTC const as the
        // required twin -> year 2024, month 0, date 15, day-of-week 1, hours 12,
        // minutes 34, seconds 56, milliseconds 0, epoch millis; every leaf
        // projects as `?: number`.
        const ts = ctx.conn.optionalConst(new Date('2024-01-15T12:34:56Z'), 'localDateTime')
        const expected = [
            {
                y: 2024,
                mo: 0,
                d: 15,
                dow: 1,
                h: 12,
                m: 34,
                s: 56,
                ms: 0,
                t: Date.UTC(2024, 0, 15, 12, 34, 56),
            },
        ]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFromNoTable()
            .select({
                y: ts.getFullYear(),
                mo: ts.getMonth(),
                d: ts.getDate(),
                dow: ts.getDay(),
                h: ts.getHours(),
                m: ts.getMinutes(),
                s: ts.getSeconds(),
                ms: ts.getMilliseconds(),
                t: ts.getTime(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(year from :0) as "y", extract(month from :1) - 1 as "mo", extract(day from :2) as "d", mod(trunc(timestamp '1970-01-01 00:00:00' + (:3 - timestamp '1970-01-01 00:00:00')) - trunc(timestamp '1970-01-01 00:00:00' + (:3 - timestamp '1970-01-01 00:00:00'), 'IW') + 1, 7) as "dow", extract(hour from :4) as "h", extract(minute from :5) as "m", trunc(extract(second from :6)) as "s", to_number(to_char(:7, 'FF3')) as "ms", (trunc(timestamp '1970-01-01 00:00:00' + (:8 - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (:8 - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "t" from dual"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-01-15T12:34:56.000Z,
            2024-01-15T12:34:56.000Z,
            2024-01-15T12:34:56.000Z,
            2024-01-15T12:34:56.000Z,
            2024-01-15T12:34:56.000Z,
            2024-01-15T12:34:56.000Z,
            2024-01-15T12:34:56.000Z,
            2024-01-15T12:34:56.000Z,
            2024-01-15T12:34:56.000Z,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    y?: number
                    mo?: number
                    d?: number
                    dow?: number
                    h?: number
                    m?: number
                    s?: number
                    ms?: number
                    t?: number
                }>
            >
        >()
        expect(rows).toEqual(expected)
    })

    test('own-localdatetime-asoptional-projected', async () => {
        // `tProjectRelease.publishedAt.asOptional()` projected directly — the
        // required LocalDateTimesType column re-marked optional by `asOptional()`,
        // the required->optional overload projected on its own (no other modifier
        // shapes it). published_at is non-null on release 1, so the leaf realizes a
        // concrete Date and projects as `?: Date`.
        const expected = [{ p: new Date('2024-01-16T09:00:00Z') }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.id.equals(1))
            .select({
                p: tProjectRelease.publishedAt.asOptional(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select published_at as "p" from project_release where id = :0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ p?: Date }>>>()
        expect(rows).toEqual(expected)
    })

    test('const-localdatetime-subsecond-getters-truncate', async () => {
        // The sub-second contract of the date-part getters, which mirror JavaScript's
        // `Date` accessors: `getSeconds()` is 0-59 and `getMilliseconds()` 0-999, and the
        // part below each is TRUNCATED, never rounded. A dialect extracting the seconds
        // as a fractional number and rounding it reports a 60th second for :59.999, and
        // one whose millisecond field goes through an approximate value loses the 1 of
        // :01.001. Both instants carry plain millisecond precision, so a JS `Date`
        // expresses them exactly and every dialect can store them.
        const endOfMinute = ctx.conn.const(new Date('2024-01-15T12:30:59.999Z'), 'localDateTime')
        const firstMilli = ctx.conn.const(new Date('2024-01-15T12:30:01.001Z'), 'localDateTime')
        const expected = [{ s1: 59, ms1: 999, s2: 1, ms2: 1 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFromNoTable()
            .select({
                s1: endOfMinute.getSeconds(),
                ms1: endOfMinute.getMilliseconds(),
                s2: firstMilli.getSeconds(),
                ms2: firstMilli.getMilliseconds(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select trunc(extract(second from :0)) as "s1", to_number(to_char(:1, 'FF3')) as "ms1", trunc(extract(second from :2)) as "s2", to_number(to_char(:3, 'FF3')) as "ms2" from dual"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-01-15T12:30:59.999Z,
            2024-01-15T12:30:59.999Z,
            2024-01-15T12:30:01.001Z,
            2024-01-15T12:30:01.001Z,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ s1: number; ms1: number; s2: number; ms2: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('const-own-localdate-getfullyear', async () => {
        // getFullYear() of a LocalDatesType const: 2024-02-20 gives 2024.
        const d = new Date('2024-02-20T00:00:00Z')
        ctx.mockNext(2024)
        const year = await ctx.conn.selectFromNoTable().selectOneColumn(ctx.conn.const(d, ReleaseDayType).getFullYear()).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select extract(year from :0) as "result" from dual"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-02-20T00:00:00.000Z,
          ]
        `)
        assertType<Exact<typeof year, number>>()
        expect(year).toBe(2024)
    })
})
