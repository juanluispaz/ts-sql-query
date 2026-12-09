// Behavioral coverage of date/time operators. Uses the seeded
// `created_at` columns and connection-level `currentDate` /
// `currentDateTime` helpers.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tIssue, tOrganization, tIssueWorklog, tProject, tProjectRelease, tProjectReview, vReleaseOverview, tReleaseDraft } from '../../domain/connection.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('currentDate', async () => {
        const expected = [{ today: new Date() }]
        ctx.mockNext(expected)
        const rows = await ctx.conn.selectFromNoTable().select({ today: ctx.conn.currentDate() }).executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select trunc(current_timestamp) as "today" from dual"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ today: Date }>>>()
        if (ctx.realDbEnabled) {
            expect(rows[0]?.today).toBeInstanceOf(Date)
        }
    })

    test('currentDateTime', async () => {
        const expected = [{ now: new Date() }]
        ctx.mockNext(expected)
        const rows = await ctx.conn.selectFromNoTable().select({ now: ctx.conn.currentDateTime() }).executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select current_timestamp as "now" from dual"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ now: Date }>>>()
        if (ctx.realDbEnabled) {
            expect(rows[0]?.now).toBeInstanceOf(Date)
        }
    })

    test('getFullYear', async () => {
        const expected = [{ id: 1, year: 2024 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id: tOrganization.id,
                year: tOrganization.createdAt.getFullYear(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id", extract(year from created_at) as "year" from "organization" where id = :0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; year: number }>>>()
        if (ctx.realDbEnabled) {
            expect(rows[0]?.year).toBeGreaterThanOrEqual(2000)
        }
    })

    test('getMonth-getDate', async () => {
        const expected = [{ id: 1, month: 6, date: 15 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id: tOrganization.id,
                month: tOrganization.createdAt.getMonth(),
                date: tOrganization.createdAt.getDate(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as "id", extract(month from created_at) - 1 as "month", extract(day from created_at) as "date" from "organization" where id = :0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; month: number; date: number }>>>()
        if (ctx.realDbEnabled) {
            // getMonth() follows JS Date semantics: 0 = January, 11 = December.
            expect(rows[0]?.month).toBeGreaterThanOrEqual(0)
            expect(rows[0]?.month).toBeLessThanOrEqual(11)
            expect(rows[0]?.date).toBeGreaterThanOrEqual(1)
            expect(rows[0]?.date).toBeLessThanOrEqual(31)
        }
    })

    test('getHours-getMinutes-getSeconds', async () => {
        const expected = [{ id: 1, h: 12, m: 30, s: 45 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({
                id: tIssue.id,
                h: tIssue.createdAt.getHours(),
                m: tIssue.createdAt.getMinutes(),
                s: tIssue.createdAt.getSeconds(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as "id", extract(hour from created_at) as "h", extract(minute from created_at) as "m", trunc(extract(second from created_at)) as "s" from issue where id = :0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; h: number; m: number; s: number }>>>()
        if (ctx.realDbEnabled) {
            expect(rows[0]?.h).toBeGreaterThanOrEqual(0)
            expect(rows[0]?.h).toBeLessThan(24)
        }
    })

    test('getDay-day-of-week', async () => {
        // `.getDay()` returns the day-of-week (0..6 / 1..7 depending on
        // the dialect). The SQL form this dialect emits is pinned by the
        // snapshot below.
        const expected = [{ id: 1, dow: 6 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id: tOrganization.id,
                dow: tOrganization.createdAt.getDay(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as "id", mod(trunc(timestamp '1970-01-01 00:00:00' + (created_at - timestamp '1970-01-01 00:00:00')) - trunc(timestamp '1970-01-01 00:00:00' + (created_at - timestamp '1970-01-01 00:00:00'), 'IW') + 1, 7) as "dow" from "organization" where id = :0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; dow: number }>>>()
        if (ctx.realDbEnabled) {
            // JS Date.getDay() returns 0..6 (Sunday=0). SQLite's
            // strftime('%w') also returns 0..6.
            expect(rows[0]?.dow).toBeGreaterThanOrEqual(0)
            expect(rows[0]?.dow).toBeLessThanOrEqual(6)
        }
    })

    test('getTime-epoch-millis', async () => {
        // `.getTime()` returns the JS-style epoch milliseconds — every
        // dialect emits a different conversion to integer.
        const expected = [{ id: 1, t: 1718454645000 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tOrganization)
            .where(tOrganization.id.equals(1))
            .select({
                id: tOrganization.id,
                t: tOrganization.createdAt.getTime(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as "id", (trunc(timestamp '1970-01-01 00:00:00' + (created_at - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (created_at - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "t" from "organization" where id = :0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; t: number }>>>()
        if (ctx.realDbEnabled) {
            expect(rows[0]?.t).toBeGreaterThan(0)
        }
    })

    test('getMilliseconds', async () => {
        // `.getMilliseconds()` returns the millisecond component (0..999).
        // The expression this dialect uses is pinned by the snapshot below.
        const expected = [{ id: 1, ms: 0 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssue)
            .where(tIssue.id.equals(1))
            .select({
                id: tIssue.id,
                ms: tIssue.createdAt.getMilliseconds(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id", to_number(to_char(created_at, 'FF3')) as "ms" from issue where id = :0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; ms: number }>>>()
        if (ctx.realDbEnabled) {
            expect(rows[0]?.ms).toBeGreaterThanOrEqual(0)
            expect(rows[0]?.ms).toBeLessThan(1000)
        }
    })

    test('compare-date-with-current', async () => {
        // Find rows whose created_at is before "now".
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tOrganization)
            .where(tOrganization.createdAt.lessOrEqual(ctx.conn.currentDateTime()))
            .select({ id: tOrganization.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id" from "organization" where created_at <= current_timestamp order by "id""`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)
    })
    test('localDate-getters', async () => {
        // a localDate exposes getFullYear/getMonth/getDate/getDay.
        // work_date is a pure `localDate` column; worklog 1 is 2024-03-04 (a
        // Monday). getMonth follows JS semantics (0 = January) and getDay
        // follows JS semantics (0 = Sunday) on every dialect.
        const expected = [{ y: 2024, mo: 2, d: 4, dow: 1 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssueWorklog)
            .where(tIssueWorklog.id.equals(1))
            .select({
                y: tIssueWorklog.workDate.getFullYear(),
                mo: tIssueWorklog.workDate.getMonth(),
                d: tIssueWorklog.workDate.getDate(),
                dow: tIssueWorklog.workDate.getDay(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(year from work_date) as "y", extract(month from work_date) - 1 as "mo", extract(day from work_date) as "d", mod(trunc(work_date) - trunc(work_date, 'IW') + 1, 7) as "dow" from issue_worklog where id = :0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ y: number; mo: number; d: number; dow: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('localTime-getters-optional', async () => {
        // a localTime exposes getHours/getMinutes/getSeconds/
        // getMilliseconds. started_at is an OPTIONAL localTime column, so each
        // getter carries the 'optional' marker through to a `number | undefined`
        // leaf. Worklog 1 started at 09:15:00.
        const expected = [{ h: 9, m: 15, s: 0, ms: 0 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tIssueWorklog)
            .where(tIssueWorklog.id.equals(1))
            .select({
                h: tIssueWorklog.startedAt.getHours(),
                m: tIssueWorklog.startedAt.getMinutes(),
                s: tIssueWorklog.startedAt.getSeconds(),
                ms: tIssueWorklog.startedAt.getMilliseconds(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(hour from started_at) as "h", extract(minute from started_at) as "m", trunc(extract(second from started_at)) as "s", to_number(to_char(started_at, 'FF3')) as "ms" from issue_worklog where id = :0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ h?: number; m?: number; s?: number; ms?: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('own-temporal-getters-and-compare', async () => {
        // The date/time getters and comparison on the custom temporal columns.
        // releasedOn (LocalDatesType, required) -> getFullYear; cutoffTime
        // (LocalTimesType, required) -> getHours; signedOffAt
        // (LocalDateTimesType, optional) -> getTime (the custom getter encodes
        // the optional leaf as `t?: number`, not `number | undefined`); and
        // releasedOn.lessThan(date) -> boolean. Release 1: released_on
        // 2024-01-15, cutoff_time 17:00:00, signed_off_at 2024-01-14 12:30:00.
        const epoch = new Date(Date.UTC(2024, 0, 14, 12, 30, 0)).getTime()
        const expected = [{ y: 2024, h: 17, t: epoch, before: true }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.id.equals(1))
            .select({
                y: tProjectRelease.releasedOn.getFullYear(),
                h: tProjectRelease.cutoffTime.getHours(),
                t: tProjectRelease.signedOffAt.getTime(),
                before: tProjectRelease.releasedOn.lessThan(new Date(Date.UTC(2024, 1, 1, 10, 0, 0))),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(year from released_on) as "y", extract(hour from cutoff_time) as "h", (trunc(timestamp '1970-01-01 00:00:00' + (signed_off_at - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (signed_off_at - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "t", case when released_on < :0 then 1 else 0 end as "before" from project_release where id = :1"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-02-01T10:00:00.000Z,
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ y: number; h: number; t?: number; before: boolean }>>>()
        expect(rows).toEqual(expected)
    })

    test('optional-localdate-getters', async () => {
        // The OPTIONAL-receiver branch of localDate getters: reviewDate
        // is an OPTIONAL plain `localDate`, so each getter carries the optional
        // marker to a `number | undefined` leaf. Review 1: review_date 2024-05-20 (a
        // Monday) -> year 2024, month 4 (May, JS 0-indexed), date 20, day-of-week 1.
        const expected = [{ y: 2024, mo: 4, d: 20, dow: 1 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tProjectReview)
            .where(tProjectReview.id.equals(1))
            .select({
                y: tProjectReview.reviewDate.getFullYear(),
                mo: tProjectReview.reviewDate.getMonth(),
                d: tProjectReview.reviewDate.getDate(),
                dow: tProjectReview.reviewDate.getDay(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(year from review_date) as "y", extract(month from review_date) - 1 as "mo", extract(day from review_date) as "d", mod(trunc(review_date) - trunc(review_date, 'IW') + 1, 7) as "dow" from project_review where id = :0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ y?: number; mo?: number; d?: number; dow?: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('required-localtime-getters', async () => {
        // The REQUIRED-receiver branch of localTime getters: reviewTime
        // is a REQUIRED plain `localTime`, so each getter is a required `number`
        // leaf. Review 1: review_time 14:30:45 -> hours 14, minutes 30,
        // seconds 45, milliseconds 0.
        const expected = [{ h: 14, m: 30, s: 45, ms: 0 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tProjectReview)
            .where(tProjectReview.id.equals(1))
            .select({
                h: tProjectReview.reviewTime.getHours(),
                m: tProjectReview.reviewTime.getMinutes(),
                s: tProjectReview.reviewTime.getSeconds(),
                ms: tProjectReview.reviewTime.getMilliseconds(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(hour from review_time) as "h", extract(minute from review_time) as "m", trunc(extract(second from review_time)) as "s", to_number(to_char(review_time, 'FF3')) as "ms" from project_review where id = :0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ h: number; m: number; s: number; ms: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('own-localdate-remaining-getters', async () => {
        // The remaining localDate getters on the own-localDate
        // column releasedOn (required): getMonth (JS 0-indexed), getDate, and
        // getDay (JS 0 = Sunday). Release 1: released_on
        // 2024-01-15 (a Monday) -> month 0 (January), date 15, day-of-week 1.
        const expected = [{ mo: 0, d: 15, dow: 1 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.id.equals(1))
            .select({
                mo: tProjectRelease.releasedOn.getMonth(),
                d: tProjectRelease.releasedOn.getDate(),
                dow: tProjectRelease.releasedOn.getDay(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(month from released_on) - 1 as "mo", extract(day from released_on) as "d", mod(trunc(released_on) - trunc(released_on, 'IW') + 1, 7) as "dow" from project_release where id = :0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ mo: number; d: number; dow: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('own-localtime-remaining-getters', async () => {
        // The remaining localTime getters on the own-localTime
        // column cutoffTime (required): getMinutes, getSeconds, getMilliseconds.
        // Release 1: cutoff_time 17:00:00 -> 0, 0, 0.
        const expected = [{ m: 0, s: 0, ms: 0 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.id.equals(1))
            .select({
                m: tProjectRelease.cutoffTime.getMinutes(),
                s: tProjectRelease.cutoffTime.getSeconds(),
                ms: tProjectRelease.cutoffTime.getMilliseconds(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(minute from cutoff_time) as "m", trunc(extract(second from cutoff_time)) as "s", to_number(to_char(cutoff_time, 'FF3')) as "ms" from project_release where id = :0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ m: number; s: number; ms: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('own-localdatetime-optional-getters', async () => {
        // The full localDateTime getter set on the OPTIONAL
        // own-localDateTime column signedOffAt — every getter carries the
        // optional marker through to a `?: number` leaf (the custom getter
        // encodes the optional leaf as `?: number`, not `number | undefined`). Release 1: signed_off_at 2024-01-14 12:30:00 (a Sunday) ->
        // year 2024, month 0, date 14, day-of-week 0, hours 12, minutes 30,
        // seconds 0, milliseconds 0.
        const expected = [{ y: 2024, mo: 0, d: 14, dow: 0, h: 12, m: 30, s: 0, ms: 0 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.id.equals(1))
            .select({
                y: tProjectRelease.signedOffAt.getFullYear(),
                mo: tProjectRelease.signedOffAt.getMonth(),
                d: tProjectRelease.signedOffAt.getDate(),
                dow: tProjectRelease.signedOffAt.getDay(),
                h: tProjectRelease.signedOffAt.getHours(),
                m: tProjectRelease.signedOffAt.getMinutes(),
                s: tProjectRelease.signedOffAt.getSeconds(),
                ms: tProjectRelease.signedOffAt.getMilliseconds(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(year from signed_off_at) as "y", extract(month from signed_off_at) - 1 as "mo", extract(day from signed_off_at) as "d", mod(trunc(timestamp '1970-01-01 00:00:00' + (signed_off_at - timestamp '1970-01-01 00:00:00')) - trunc(timestamp '1970-01-01 00:00:00' + (signed_off_at - timestamp '1970-01-01 00:00:00'), 'IW') + 1, 7) as "dow", extract(hour from signed_off_at) as "h", extract(minute from signed_off_at) as "m", trunc(extract(second from signed_off_at)) as "s", to_number(to_char(signed_off_at, 'FF3')) as "ms" from project_release where id = :0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ y?: number; mo?: number; d?: number; dow?: number; h?: number; m?: number; s?: number; ms?: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('temporal-equals-and-not-equals', async () => {
        // Equalable members (`.equals` / `.notEquals`) on a temporal column.
        // releasedOn (LocalDatesType): release
        // 1 → 2024-01-15, 2 → 2024-02-20, 3 → 2024-03-01. `.equals(2024-01-15)`
        // matches release 1; `.notEquals(2024-01-15)` matches 2 and 3.
        const target = new Date(Date.UTC(2024, 0, 15))
        const expected = [{ id: 1 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.releasedOn.equals(target))
            .select({ id: tProjectRelease.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id" from project_release where released_on = :0 order by "id""`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-01-15T00:00:00.000Z,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)

        const expectedOthers = [{ id: 2 }, { id: 3 }]
        ctx.mockNext(expectedOthers)
        const others = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.releasedOn.notEquals(target))
            .select({ id: tProjectRelease.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id" from project_release where released_on <> :0 order by "id""`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-01-15T00:00:00.000Z,
          ]
        `)
        expect(others).toEqual(expectedOthers)
    })

    test('temporal-is-and-is-not', async () => {
        // `.is` / `.isNot` — the null-safe equality arm on a temporal column
        // (IS NOT DISTINCT FROM / IS DISTINCT FROM). For a non-null operand it
        // behaves like equals/notEquals but the leaf is always required.
        const target = new Date(Date.UTC(2024, 0, 15))
        const expected = [{ id: 1 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.releasedOn.is(target))
            .select({ id: tProjectRelease.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id" from project_release where decode(released_on, :0, 1, 0 ) = 1 order by "id""`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-01-15T00:00:00.000Z,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)

        const expectedOthers = [{ id: 2 }, { id: 3 }]
        ctx.mockNext(expectedOthers)
        const others = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.releasedOn.isNot(target))
            .select({ id: tProjectRelease.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id" from project_release where decode(released_on, :0, 1, 0 ) = 0 order by "id""`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-01-15T00:00:00.000Z,
          ]
        `)
        expect(others).toEqual(expectedOthers)
    })

    test('temporal-in-and-in-n', async () => {
        // `.in([d1, d2])` (array form) and `.inN(d1, d2)` (variadic form) on a
        // plain localDate column. work_date: worklog 1 → 2024-03-04, 2 →
        // 2024-03-05, 3 → 2024-03-06. `.in([03-04, 03-06])` matches 1 and 3;
        // `.inN(03-04, 03-05)` matches 1 and 2.
        const d1 = new Date(Date.UTC(2024, 2, 4))
        const d2 = new Date(Date.UTC(2024, 2, 5))
        const d3 = new Date(Date.UTC(2024, 2, 6))
        const expectedIn = [{ id: 1 }, { id: 3 }]
        ctx.mockNext(expectedIn)
        const inRows = await ctx.conn
            .selectFrom(tIssueWorklog)
            .where(tIssueWorklog.workDate.in([d1, d3]))
            .select({ id: tIssueWorklog.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id" from issue_worklog where work_date in (:0, :1) order by "id""`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-03-04T00:00:00.000Z,
            2024-03-06T00:00:00.000Z,
          ]
        `)
        assertType<Exact<typeof inRows, Array<{ id: number }>>>()
        expect(inRows).toEqual(expectedIn)

        const expectedInN = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expectedInN)
        const inNRows = await ctx.conn
            .selectFrom(tIssueWorklog)
            .where(tIssueWorklog.workDate.inN(d1, d2))
            .select({ id: tIssueWorklog.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id" from issue_worklog where work_date in (:0, :1) order by "id""`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-03-04T00:00:00.000Z,
            2024-03-05T00:00:00.000Z,
          ]
        `)
        expect(inNRows).toEqual(expectedInN)
    })

    test('temporal-between-and-not-between', async () => {
        // `.between(lo, hi)` / `.notBetween(lo, hi)` on a temporal column —
        // the Comparable 3-arg arm with Date bounds. releasedOn between
        // 2024-01-01 and 2024-02-28 matches releases 1 (01-15) and 2 (02-20);
        // notBetween matches release 3 (03-01).
        const lo = new Date(Date.UTC(2024, 0, 1))
        const hi = new Date(Date.UTC(2024, 1, 28))
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.releasedOn.between(lo, hi))
            .select({ id: tProjectRelease.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id" from project_release where released_on between :0 and :1 order by "id""`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-01-01T00:00:00.000Z,
            2024-02-28T00:00:00.000Z,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number }>>>()
        expect(rows).toEqual(expected)

        const expectedOut = [{ id: 3 }]
        ctx.mockNext(expectedOut)
        const out = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.releasedOn.notBetween(lo, hi))
            .select({ id: tProjectRelease.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id" from project_release where released_on not between :0 and :1 order by "id""`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-01-01T00:00:00.000Z,
            2024-02-28T00:00:00.000Z,
          ]
        `)
        expect(out).toEqual(expectedOut)
    })

    test('temporal-between-value-source-bounds-projected-is-optional', async () => {
        // `between(temporalVS, temporalVS)` projecting the both-bound
        // optional-boolean leaf. The optional lower bound is synthesized with
        // `.asOptional()` on the same required own-localDate column
        // (asOptional preserves the TYPE_NAME), so the bound's optionality
        // merges into the projected boolean (`?: boolean`). Release 1:
        // released_on 2024-01-15 is between itself and itself -> true.
        const expected = [{ id: 1, b: true }]
        ctx.mockNext(expected)
        const result = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.id.equals(1))
            .select({
                id: tProjectRelease.id,
                b: tProjectRelease.releasedOn.between(tProjectRelease.releasedOn.asOptional(), tProjectRelease.releasedOn),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as "id", case when released_on between released_on and released_on then 1 when not (released_on between released_on and released_on) then 0 else null end as "b" from project_release where id = :0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; b?: boolean }>>>()
        expect(result).toEqual(expected)
    })

    test('temporal-comparison-value-source-column-overload', async () => {
        // The temporal equals/notEquals/is/isNot VALUE-SOURCE-column overload:
        // comparing the `released_on` column with itself, equals/is are true and
        // notEquals/isNot are false. Both operands are required columns, so each
        // leaf is a plain required boolean.
        const expected = [{ id: 1, eq: true, ne: false, i: true, ni: false }]
        ctx.mockNext(expected)
        const result = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.id.equals(1))
            .select({
                id: tProjectRelease.id,
                eq: tProjectRelease.releasedOn.equals(tProjectRelease.releasedOn),
                ne: tProjectRelease.releasedOn.notEquals(tProjectRelease.releasedOn),
                i: tProjectRelease.releasedOn.is(tProjectRelease.releasedOn),
                ni: tProjectRelease.releasedOn.isNot(tProjectRelease.releasedOn),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as "id", case when released_on = released_on then 1 else 0 end as "eq", case when released_on <> released_on then 1 else 0 end as "ne", case when decode(released_on, released_on, 1, 0 ) = 1 then 1 else 0 end as "i", case when decode(released_on, released_on, 1, 0 ) = 0 then 1 else 0 end as "ni" from project_release where id = :0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; eq: boolean; ne: boolean; i: boolean; ni: boolean }>>>()
        expect(result).toEqual(expected)
    })

    test('temporal-value-when-null-with-optional-value-source-default', async () => {
        // `valueWhenNull(optional value source)` on a temporal column — the
        // optional VS default keeps the result optional (`?: Date`). The default
        // is `.asOptional()` on the same column, present at runtime, so the value
        // is observed. Release 1: signed_off_at 2024-01-14 12:30.
        const expected = [{ id: 1, soff: new Date(Date.UTC(2024, 0, 14, 12, 30, 0)) }]
        ctx.mockNext(expected)
        const result = await ctx.conn
            .selectFrom(tProjectRelease)
            .where(tProjectRelease.id.equals(1))
            .select({
                id: tProjectRelease.id,
                soff: tProjectRelease.signedOffAt.valueWhenNull(tProjectRelease.signedOffAt.asOptional()),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "id", nvl(signed_off_at, signed_off_at) as "soff" from project_release where id = :0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; soff?: Date }>>>()
        expect(result).toEqual(expected)
    })
    test('optional-localdatetime-getters', async () => {
        // The getters of an OPTIONAL plain `localDateTime` (archivedAt): each of
        // the 9 getters carries the optional marker to a `number | undefined`
        // leaf. archivedAt is set to a fixed timestamp in-rollback so the values
        // are deterministic: 2024-06-15 13:45:30 (a Saturday) -> year 2024, month
        // 5 (June, JS 0-indexed), date 15, day-of-week 6, hours 13, minutes 45,
        // seconds 30, ms 0.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            await ctx.conn
                .update(tProject)
                .set({ archivedAt: new Date(Date.UTC(2024, 5, 15, 13, 45, 30)) })
                .where(tProject.id.equals(1))
                .executeUpdate()

            const expected = [
                {
                    y: 2024,
                    mo: 5,
                    d: 15,
                    dow: 6,
                    h: 13,
                    m: 45,
                    s: 30,
                    ms: 0,
                    t: Date.UTC(2024, 5, 15, 13, 45, 30),
                },
            ]
            ctx.mockNext(expected)
            const rows = await ctx.conn
                .selectFrom(tProject)
                .where(tProject.id.equals(1))
                .select({
                    y: tProject.archivedAt.getFullYear(),
                    mo: tProject.archivedAt.getMonth(),
                    d: tProject.archivedAt.getDate(),
                    dow: tProject.archivedAt.getDay(),
                    h: tProject.archivedAt.getHours(),
                    m: tProject.archivedAt.getMinutes(),
                    s: tProject.archivedAt.getSeconds(),
                    ms: tProject.archivedAt.getMilliseconds(),
                    t: tProject.archivedAt.getTime(),
                })
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select extract(year from archived_at) as "y", extract(month from archived_at) - 1 as "mo", extract(day from archived_at) as "d", mod(trunc(timestamp '1970-01-01 00:00:00' + (archived_at - timestamp '1970-01-01 00:00:00')) - trunc(timestamp '1970-01-01 00:00:00' + (archived_at - timestamp '1970-01-01 00:00:00'), 'IW') + 1, 7) as "dow", extract(hour from archived_at) as "h", extract(minute from archived_at) as "m", trunc(extract(second from archived_at)) as "s", to_number(to_char(archived_at, 'FF3')) as "ms", (trunc(timestamp '1970-01-01 00:00:00' + (archived_at - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (archived_at - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "t" from project where id = :0"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                1,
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
    })

    test('view-own-localdate-getters', async () => {
        // The own-localDate getters through a VIEW column (the table side is
        // covered by own-localdate-remaining-getters). vReleaseOverview.releasedOn
        // is a required LocalDatesType ('ReleaseDay'), so getFullYear/getMonth/
        // getDate/getDay each project a required `number`. Release 1 through the
        // view: released_on 2024-01-15 (a Monday) -> year 2024, month 0 (January,
        // JS 0-indexed), date 15, day-of-week 1.
        const expected = [{ y: 2024, mo: 0, d: 15, dow: 1 }]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(vReleaseOverview)
            .where(vReleaseOverview.id.equals(1))
            .select({
                y: vReleaseOverview.releasedOn.getFullYear(),
                mo: vReleaseOverview.releasedOn.getMonth(),
                d: vReleaseOverview.releasedOn.getDate(),
                dow: vReleaseOverview.releasedOn.getDay(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(year from released_on) as "y", extract(month from released_on) - 1 as "mo", extract(day from released_on) as "d", mod(trunc(released_on) - trunc(released_on, 'IW') + 1, 7) as "dow" from release_overview where id = :0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ y: number; mo: number; d: number; dow: number }>>>()
        expect(rows).toEqual(expected)
    })

    test('view-own-localdatetime-optional-getters', async () => {
        // The full own-localDateTime getter set through a VIEW column (the
        // table side is covered by own-localdatetime-optional-getters).
        // vReleaseOverview.signedOffAt is an OPTIONAL LocalDateTimesType
        // ('SignOffStamp') — the sole optional-own-localDateTime column on any
        // View — so every getter carries the optional marker to a `?: number`
        // leaf. Release 1 through the view: signed_off_at 2024-01-14 12:30:00 (a
        // Sunday) -> year 2024, month 0, date 14, day-of-week 0, hours 12, minutes
        // 30, seconds 0, milliseconds 0, and getTime epoch millis.
        const expected = [
            {
                y: 2024,
                mo: 0,
                d: 14,
                dow: 0,
                h: 12,
                m: 30,
                s: 0,
                ms: 0,
                t: Date.UTC(2024, 0, 14, 12, 30, 0),
            },
        ]
        ctx.mockNext(expected)
        const rows = await ctx.conn
            .selectFrom(vReleaseOverview)
            .where(vReleaseOverview.id.equals(1))
            .select({
                y: vReleaseOverview.signedOffAt.getFullYear(),
                mo: vReleaseOverview.signedOffAt.getMonth(),
                d: vReleaseOverview.signedOffAt.getDate(),
                dow: vReleaseOverview.signedOffAt.getDay(),
                h: vReleaseOverview.signedOffAt.getHours(),
                m: vReleaseOverview.signedOffAt.getMinutes(),
                s: vReleaseOverview.signedOffAt.getSeconds(),
                ms: vReleaseOverview.signedOffAt.getMilliseconds(),
                t: vReleaseOverview.signedOffAt.getTime(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select extract(year from signed_off_at) as "y", extract(month from signed_off_at) - 1 as "mo", extract(day from signed_off_at) as "d", mod(trunc(timestamp '1970-01-01 00:00:00' + (signed_off_at - timestamp '1970-01-01 00:00:00')) - trunc(timestamp '1970-01-01 00:00:00' + (signed_off_at - timestamp '1970-01-01 00:00:00'), 'IW') + 1, 7) as "dow", extract(hour from signed_off_at) as "h", extract(minute from signed_off_at) as "m", trunc(extract(second from signed_off_at)) as "s", to_number(to_char(signed_off_at, 'FF3')) as "ms", (trunc(timestamp '1970-01-01 00:00:00' + (signed_off_at - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (signed_off_at - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "t" from release_overview where id = :0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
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

    test('optional-own-temporal-getters-realize-the-undefined-inhabitant', async () => {
        // OPTIONAL-own-temporal getters on a 2-row projection where the second row
        // is NULL, so the getter leaves realize both a value and `undefined`.
        // `targetDay` (optional LocalDatesType) getters and `cutoff`
        // (optional LocalTimesType) getters both carry the optional marker to a
        // `?: number` leaf. Draft 1: target_day 2024-07-10 (a Wednesday) ->
        // year 2024, month 6 (July, JS 0-indexed), date 10, day-of-week 3; cutoff
        // 08:30:00 -> hours 8, minutes 30, seconds 0, milliseconds 0. Draft 2 leaves
        // both NULL, so every getter leaf is absent.
        const expected = [{ id: 1, y: 2024, mo: 6, d: 10, dow: 3, h: 8, mi: 30, s: 0, ms: 0 }, { id: 2 }]
        ctx.mockNext([
            { id: 1, y: 2024, mo: 6, d: 10, dow: 3, h: 8, mi: 30, s: 0, ms: 0 },
            { id: 2, y: null, mo: null, d: null, dow: null, h: null, mi: null, s: null, ms: null },
        ])
        const rows = await ctx.conn
            .selectFrom(tReleaseDraft)
            .select({
                id: tReleaseDraft.id,
                y: tReleaseDraft.targetDay.getFullYear(),
                mo: tReleaseDraft.targetDay.getMonth(),
                d: tReleaseDraft.targetDay.getDate(),
                dow: tReleaseDraft.targetDay.getDay(),
                h: tReleaseDraft.cutoff.getHours(),
                mi: tReleaseDraft.cutoff.getMinutes(),
                s: tReleaseDraft.cutoff.getSeconds(),
                ms: tReleaseDraft.cutoff.getMilliseconds(),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as "id", extract(year from target_day) as "y", extract(month from target_day) - 1 as "mo", extract(day from target_day) as "d", mod(trunc(target_day) - trunc(target_day, 'IW') + 1, 7) as "dow", extract(hour from cutoff) as "h", extract(minute from cutoff) as "mi", trunc(extract(second from cutoff)) as "s", to_number(to_char(cutoff, 'FF3')) as "ms" from release_draft order by "id""`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    id: number
                    y?: number
                    mo?: number
                    d?: number
                    dow?: number
                    h?: number
                    mi?: number
                    s?: number
                    ms?: number
                }>
            >
        >()
        expect(rows).toEqual(expected)
    })

    test('local-date-read-back-matches-its-row', async () => {
        // A localDate read from the database (2024-03-04, the work date of worklog 1)
        // finds its row when it's sent back: only the date is compared.
        ctx.mockNext(new Date(Date.UTC(2024, 2, 4, 10, 0, 0)))
        const workDate = await ctx.conn.selectFrom(tIssueWorklog).where(tIssueWorklog.id.equals(1)).selectOneColumn(tIssueWorklog.workDate).executeSelectOne()
        ctx.mockNext([1])
        const ids = await ctx.conn
            .selectFrom(tIssueWorklog)
            .where(tIssueWorklog.workDate.equals(workDate))
            .selectOneColumn(tIssueWorklog.id)
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as "result" from issue_worklog where work_date = :0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-03-04T10:00:00.000Z,
          ]
        `)
        assertType<Exact<typeof ids, number[]>>()
        expect(ids).toEqual([1])
    })

    test('getTime-is-the-instant-for-each-temporal-type-of-the-engine', async () => {
        // getTime() of a localDateTime is the milliseconds of its instant, the same as the getTime() of the Date read,
        // whatever Oracle type holds the value: a DATE, a TIMESTAMP with nanoseconds (truncated to the millisecond, as a
        // Date), a TIMESTAMP WITH TIME ZONE stored with an offset or a region, a TIMESTAMP WITH LOCAL TIME ZONE, before
        // 1970 too, and a parameter. The values come from SQL fragments of each type.
        const value = () => ctx.conn.fragmentWithType('localDateTime', 'required')
        const date = value().sql`to_date('2024-01-14 10:30:15', 'YYYY-MM-DD HH24:MI:SS')`
        const timestamp = value().sql`timestamp '2024-01-14 10:30:15.123456789'`
        const withOffset = value().sql`timestamp '2024-01-14 19:30:15.123456 +09:00'`
        const withRegion = value().sql`timestamp '2024-07-01 19:30:15.123 Europe/Madrid'`
        const localTimeZone = value().sql`cast(timestamp '2024-01-14 10:30:15.123 +00:00' as timestamp with local time zone)`
        const beforeEpoch = value().sql`timestamp '1960-06-01 00:00:00.250456 -05:00'`
        const lastDayBeforeEpoch = value().sql`timestamp '1969-12-31 23:30:00.000 -05:00'`
        const parameter = ctx.conn.const(new Date('2024-01-14T10:30:15.123Z'), 'localDateTime')
        const expected = {
            date: Date.UTC(2024, 0, 14, 10, 30, 15),
            timestamp: Date.UTC(2024, 0, 14, 10, 30, 15, 123),
            withOffset: Date.UTC(2024, 0, 14, 10, 30, 15, 123),
            withRegion: Date.UTC(2024, 6, 1, 17, 30, 15, 123),
            localTimeZone: Date.UTC(2024, 0, 14, 10, 30, 15, 123),
            beforeEpoch: Date.UTC(1960, 5, 1, 5, 0, 0, 250),
            lastDayBeforeEpoch: Date.UTC(1970, 0, 1, 4, 30),
            parameter: Date.UTC(2024, 0, 14, 10, 30, 15, 123),
        }
        ctx.mockNext(expected)

        const row = await ctx.conn
            .selectFromNoTable()
            .select({
                date: date.getTime(),
                timestamp: timestamp.getTime(),
                withOffset: withOffset.getTime(),
                withRegion: withRegion.getTime(),
                localTimeZone: localTimeZone.getTime(),
                beforeEpoch: beforeEpoch.getTime(),
                lastDayBeforeEpoch: lastDayBeforeEpoch.getTime(),
                parameter: parameter.getTime(),
            })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select (trunc(timestamp '1970-01-01 00:00:00' + (to_date('2024-01-14 10:30:15', 'YYYY-MM-DD HH24:MI:SS') - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (to_date('2024-01-14 10:30:15', 'YYYY-MM-DD HH24:MI:SS') - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "date", (trunc(timestamp '1970-01-01 00:00:00' + (timestamp '2024-01-14 10:30:15.123456789' - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (timestamp '2024-01-14 10:30:15.123456789' - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "timestamp", (trunc(timestamp '1970-01-01 00:00:00' + (timestamp '2024-01-14 19:30:15.123456 +09:00' - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (timestamp '2024-01-14 19:30:15.123456 +09:00' - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "withOffset", (trunc(timestamp '1970-01-01 00:00:00' + (timestamp '2024-07-01 19:30:15.123 Europe/Madrid' - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (timestamp '2024-07-01 19:30:15.123 Europe/Madrid' - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "withRegion", (trunc(timestamp '1970-01-01 00:00:00' + (cast(timestamp '2024-01-14 10:30:15.123 +00:00' as timestamp with local time zone) - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (cast(timestamp '2024-01-14 10:30:15.123 +00:00' as timestamp with local time zone) - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "localTimeZone", (trunc(timestamp '1970-01-01 00:00:00' + (timestamp '1960-06-01 00:00:00.250456 -05:00' - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (timestamp '1960-06-01 00:00:00.250456 -05:00' - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "beforeEpoch", (trunc(timestamp '1970-01-01 00:00:00' + (timestamp '1969-12-31 23:30:00.000 -05:00' - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (timestamp '1969-12-31 23:30:00.000 -05:00' - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "lastDayBeforeEpoch", (trunc(timestamp '1970-01-01 00:00:00' + (:0 - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (:0 - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "parameter" from dual"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2024-01-14T10:30:15.123Z,
          ]
        `)
        assertType<
            Exact<
                typeof row,
                {
                    date: number
                    timestamp: number
                    withOffset: number
                    withRegion: number
                    localTimeZone: number
                    beforeEpoch: number
                    lastDayBeforeEpoch: number
                    parameter: number
                }
            >
        >()
        expect(row).toEqual(expected)
    })

    test('getDay-is-the-day-of-the-instant-in-utc', async () => {
        // 2024-01-15 02:30 +09:00 is Sunday 2024-01-14 17:30 UTC (getDay 0), the day of its offset is a Monday
        const value = () => ctx.conn.fragmentWithType('localDateTime', 'required')
        const withOffset = value().sql`timestamp '2024-01-15 02:30:15.123 +09:00'`
        const withRegion = value().sql`timestamp '2024-01-15 00:30:15.123 Europe/Madrid'`
        const timestamp = value().sql`timestamp '2024-01-14 17:30:15.123'`
        const expected = { withOffset: 0, withRegion: 0, timestamp: 0 }
        ctx.mockNext(expected)

        const row = await ctx.conn
            .selectFromNoTable()
            .select({
                withOffset: withOffset.getDay(),
                withRegion: withRegion.getDay(),
                timestamp: timestamp.getDay(),
            })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select mod(trunc(timestamp '1970-01-01 00:00:00' + (timestamp '2024-01-15 02:30:15.123 +09:00' - timestamp '1970-01-01 00:00:00')) - trunc(timestamp '1970-01-01 00:00:00' + (timestamp '2024-01-15 02:30:15.123 +09:00' - timestamp '1970-01-01 00:00:00'), 'IW') + 1, 7) as "withOffset", mod(trunc(timestamp '1970-01-01 00:00:00' + (timestamp '2024-01-15 00:30:15.123 Europe/Madrid' - timestamp '1970-01-01 00:00:00')) - trunc(timestamp '1970-01-01 00:00:00' + (timestamp '2024-01-15 00:30:15.123 Europe/Madrid' - timestamp '1970-01-01 00:00:00'), 'IW') + 1, 7) as "withRegion", mod(trunc(timestamp '1970-01-01 00:00:00' + (timestamp '2024-01-14 17:30:15.123' - timestamp '1970-01-01 00:00:00')) - trunc(timestamp '1970-01-01 00:00:00' + (timestamp '2024-01-14 17:30:15.123' - timestamp '1970-01-01 00:00:00'), 'IW') + 1, 7) as "timestamp" from dual"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof row, { withOffset: number; withRegion: number; timestamp: number }>>()
        expect(row).toEqual(expected)
    })

    test('getTime-drops-the-digits-below-a-millisecond', async () => {
        // 10:30:15.123789: getTime() and getMilliseconds() drop the digits below
        // a millisecond, as the Date read drops them (123, not 124)
        const expected = { t: 1705228215123, ms: 123, d: new Date(Date.UTC(2024, 0, 14, 10, 30, 15, 123)) }
        ctx.mockNext(expected)
        const value = ctx.conn.fragmentWithType('localDateTime', 'required').sql`timestamp '2024-01-14 10:30:15.123789'`
        const row = await ctx.conn.selectFromNoTable().select({ t: value.getTime(), ms: value.getMilliseconds(), d: value }).executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select (trunc(timestamp '1970-01-01 00:00:00' + (timestamp '2024-01-14 10:30:15.123789' - timestamp '1970-01-01 00:00:00')) - date '1970-01-01') * 86400000 + to_number(to_char(timestamp '1970-01-01 00:00:00' + (timestamp '2024-01-14 10:30:15.123789' - timestamp '1970-01-01 00:00:00'), 'SSSSSFF3')) as "t", to_number(to_char(timestamp '2024-01-14 10:30:15.123789', 'FF3')) as "ms", timestamp '2024-01-14 10:30:15.123789' as "d" from dual"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof row, { t: number; ms: number; d: Date }>>()
        expect(row).toEqual(expected)
        expect(row.t).toBe(row.d.getTime())
    })
})
