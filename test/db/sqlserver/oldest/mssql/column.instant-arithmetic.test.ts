// The arithmetic of an instant (Temporal.Instant), as Temporal's: plus and minus a duration of the time, the duration
// between two instants, and rounded. instant_value row 1 is 2024-01-14T09:15:30.123456Z, written with the offset +09:00
// where the column keeps one, and row 2 is 1969-07-20T20:17:40Z. Every value expected is the one Temporal gives; a
// duration is compared as Temporal compares two of them (PostgreSQL keeps it in an interval, without its fields).

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tInstantValue, tDurationValue, tColMatrixPlain } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { TsSqlError } from '#ts-sql-query'

const deployed = Temporal.Instant.from('2024-01-14T09:15:30.123456Z')
const landed = Temporal.Instant.from('1969-07-20T20:17:40Z')
const later = Temporal.Instant.from('2124-03-15T10:00:00.123Z')

/** The message of the error the query building throws */
function messageOf(build: () => unknown): string {
    try {
        build()
        return 'no error'
    } catch (error) {
        return error instanceof Error ? error.message : 'not an error'
    }
}

/** The reason of the error the query building throws */
function rejectionOf(build: () => unknown): string {
    try {
        build()
        return 'no error'
    } catch (error) {
        return (error as { errorReason?: { reason?: string } }).errorReason?.reason ?? String(error)
    }
}

/** Whether the query fails with an error of the database */
async function failureOf(query: Promise<unknown>): Promise<boolean> {
    try {
        await query
        return false
    } catch (error) {
        return error instanceof TsSqlError
    }
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('an-instant-plus-and-minus-a-duration-of-the-time', async () => {
        ctx.mockNext([{ plus: '2024-01-15 10:45:30.623456+00', minus: '2024-01-14 08:15:30.123455+00' }])
        const rows = await ctx.conn
            .selectFrom(tInstantValue)
            .where(tInstantValue.id.equals(1))
            .select({
                plus: tInstantValue.instantAt.add({ hours: 25, minutes: 30, milliseconds: 500 }),
                minus: tInstantValue.instantAt.subtract(Temporal.Duration.from('PT1H0.000001S')),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select dateadd(nanosecond, @2, cast(dateadd(second, @1, dateadd(day, @0, cast(switchoffset(instant_at, '+00:00') as datetime2))) as datetime2)) as plus, dateadd(nanosecond, @4, cast(dateadd(second, @3, cast(switchoffset(instant_at, '+00:00') as datetime2)) as datetime2)) as minus from instant_value where id = @5"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "1",
            "5400",
            "500000000",
            "-3600",
            "-1000",
            "1",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ plus: Temporal.Instant; minus: Temporal.Instant }>>>()
        expect(rows.map((row) => [row.plus.toString(), row.minus.toString()])).toEqual([
            [deployed.add({ hours: 25, minutes: 30, milliseconds: 500 }).toString(), deployed.subtract(Temporal.Duration.from('PT1H0.000001S')).toString()],
        ])
    })

    test('a-duration-with-days-isnt-added-to-an-instant', () => {
        // As Temporal: a day has no fixed length without a zone
        expect(rejectionOf(() => tInstantValue.instantAt.add({ days: 1 } as never))).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE')
        expect(messageOf(() => tInstantValue.instantAt.add({ days: 1 } as never))).toBe(
            'INVALID_VALUE_TO_SEND_TO_DATABASE: An instant only adds or subtracts hours and smaller units, as in Temporal: {"days":1}',
        )
        expect(rejectionOf(() => tInstantValue.instantAt.subtract(Temporal.Duration.from('P1W')))).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE')
        expect(rejectionOf(() => tInstantValue.instantAt.add(Temporal.Duration.from('PT48H')))).toBe('no error')
    })

    test('a-const-duration-is-added-as-its-value', async () => {
        // Also one that an interval of days to seconds or of hours would not hold as it is (30 hours, a month), a null one,
        // a const month of a year, whose parameter goes before the one of the months, and a const date at a const time
        const connection = ctx.conn
        const plain = { date: Temporal.PlainDate.from('2024-01-31'), month: Temporal.PlainYearMonth.from('2024-01'), time: Temporal.PlainTime.from('10:20') }
        const date = connection.const(plain.date, 'plainDate')
        const month = connection.const(plain.month, 'plainYearMonth')
        const expected = {
            plus: deployed.add({ hours: 30 }),
            minus: deployed.subtract({ milliseconds: 1500 }),
            nextMonth: plain.date.add({ months: 1, hours: 24 }),
            nextMonths: plain.month.add({ months: 2 }),
            previousMonths: plain.month.subtract({ years: 1 }),
            at: plain.date.toPlainDateTime(plain.time),
            years: 0,
            clock: true,
        }
        ctx.mockNext({ ...expected, plus: expected.plus.toString(), minus: expected.minus.toString(), clock: 1, nothing: null })
        const row = await connection
            .selectFrom(tInstantValue)
            .where(tInstantValue.id.equals(1))
            .select({
                plus: tInstantValue.instantAt.add(connection.duration({ hours: 30 })),
                minus: tInstantValue.instantAt.subtract(connection.duration({ milliseconds: 1500 })),
                nextMonth: date.add(connection.duration({ months: 1, hours: 24 })),
                nextMonths: month.add(connection.duration({ months: 2 })),
                previousMonths: month.subtract({ years: connection.const(1, 'int') }),
                at: date.toPlainDateTime(connection.const(plain.time, 'plainTime')),
                years: connection.duration({ hours: 30 }).years(),
                clock: connection
                    .currentPlainTime()
                    .add(connection.duration({ hours: 1 }))
                    .isNotNull(),
                nothing: tInstantValue.instantAt.add(connection.optionalConst(null, 'duration')),
            })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select dateadd(second, @1, dateadd(day, @0, cast(switchoffset(instant_at, '+00:00') as datetime2))) as plus, dateadd(nanosecond, @3, cast(dateadd(second, @2, cast(switchoffset(instant_at, '+00:00') as datetime2)) as datetime2)) as minus, dateadd(day, @6, dateadd(month, @5, @4)) as nextMonth, dateadd(month, @8, @7) as nextMonths, dateadd(month, -(@9 * 12), @10) as previousMonths, dateadd(day, datediff(day, 0, @11), cast(@12 as datetime2)) as at, dbo.tsq_duration_part(@13, 'years') as years, cast(case when dateadd(second, @14, convert(time, current_timestamp)) is not null then 1 else 0 end as bit) as clock, dateadd(day, (day(datefromparts(2001, 2, case when dbo.tsq_duration_part(@20, 'M') <> 0 or dbo.tsq_duration_part(@21, 'D') <> 0 then 29 else 28 end)) - 28), dateadd(nanosecond, dbo.tsq_duration_part(@19, 'N'), cast(dateadd(second, dbo.tsq_duration_part(@18, 'S') % 86400, dateadd(day, (dbo.tsq_duration_part(@16, 'D') + dbo.tsq_duration_part(@17, 'S') / 86400), dateadd(month, dbo.tsq_duration_part(@15, 'M'), cast(switchoffset(instant_at, '+00:00') as datetime2)))) as datetime2))) as nothing from instant_value where id = @22"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "1",
            "21600",
            "-1",
            "-500000000",
            "2024-01-31",
            "1",
            "1",
            "2024-01-01",
            "2",
            "1",
            "2024-01-01",
            "2024-01-31",
            "10:20:00",
            "PT30H",
            "3600",
            "null",
            "null",
            "null",
            "null",
            "null",
            "null",
            "null",
            "1",
          ]
        `)
        assertType<
            Exact<
                typeof row,
                {
                    plus: Temporal.Instant
                    minus: Temporal.Instant
                    nextMonth: Temporal.PlainDate
                    nextMonths: Temporal.PlainYearMonth
                    previousMonths: Temporal.PlainYearMonth
                    at: Temporal.PlainDateTime
                    years: number
                    clock: boolean
                    nothing?: Temporal.Instant
                }
            >
        >()
        const { nothing, ...values } = row
        expect(nothing).toBeUndefined()
        expect(Object.entries(values).map(([name, value]) => [name, value.toString()])).toEqual(
            Object.entries(expected).map(([name, value]) => [name, value.toString()]),
        )
        // As the same duration given as a value: checked when the query is built
        expect(rejectionOf(() => tInstantValue.instantAt.add(connection.duration({ days: 1 })))).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE')
    })

    test('an-instant-plus-and-minus-a-duration-of-a-column', async () => {
        // duration_value row 3 is PT90M, in span and in span_text
        const span = Temporal.Duration.from('PT90M')
        ctx.mockNext([
            { id: 1, plus: '2024-01-14 10:45:30.123456+00', minus: '2024-01-14 07:45:30.123456+00' },
            { id: 2, plus: '1969-07-20 21:47:40+00', minus: '1969-07-20 18:47:40+00' },
        ])
        const rows = await ctx.conn
            .selectFrom(tInstantValue)
            .join(tDurationValue)
            .on(tDurationValue.id.equals(3))
            .select({
                id: tInstantValue.id,
                plus: tInstantValue.instantAt.add(tDurationValue.span),
                minus: tInstantValue.instantAt.subtract(tDurationValue.spanText),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select instant_value.id as id, dateadd(day, (day(datefromparts(2001, 2, case when dbo.tsq_duration_part(duration_value.span, 'M') <> 0 or dbo.tsq_duration_part(duration_value.span, 'D') <> 0 then 29 else 28 end)) - 28), dateadd(nanosecond, dbo.tsq_duration_part(duration_value.span, 'N'), cast(dateadd(second, dbo.tsq_duration_part(duration_value.span, 'S') % 86400, dateadd(day, (dbo.tsq_duration_part(duration_value.span, 'D') + dbo.tsq_duration_part(duration_value.span, 'S') / 86400), dateadd(month, dbo.tsq_duration_part(duration_value.span, 'M'), cast(switchoffset(instant_value.instant_at, '+00:00') as datetime2)))) as datetime2))) as plus, dateadd(day, (day(datefromparts(2001, 2, case when dbo.tsq_duration_part(duration_value.span_text, 'M') <> 0 or dbo.tsq_duration_part(duration_value.span_text, 'D') <> 0 then 29 else 28 end)) - 28), dateadd(nanosecond, -dbo.tsq_duration_part(duration_value.span_text, 'N'), cast(dateadd(second, -dbo.tsq_duration_part(duration_value.span_text, 'S') % 86400, dateadd(day, (-dbo.tsq_duration_part(duration_value.span_text, 'D') + -dbo.tsq_duration_part(duration_value.span_text, 'S') / 86400), dateadd(month, -dbo.tsq_duration_part(duration_value.span_text, 'M'), cast(switchoffset(instant_value.instant_at, '+00:00') as datetime2)))) as datetime2))) as minus from instant_value join duration_value on duration_value.id = @0 order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; plus: Temporal.Instant; minus?: Temporal.Instant }>>>()
        expect(rows.map((row) => [row.id, row.plus.toString(), row.minus?.toString()])).toEqual(
            [deployed, landed].map((instant, i) => [i + 1, instant.add(span).toString(), instant.subtract(span).toString()]),
        )
    })

    test('an-instant-plus-and-minus-a-duration-of-fields-of-the-query', async () => {
        // The int 42 of col_matrix row 1 as hours and as milliseconds: an instant adds the fields of the time alone
        const rowsOfTemporal = [deployed, landed].map((instant, i) => ({
            id: i + 1,
            plus: instant.add({ hours: 42, minutes: 30 }),
            minus: instant.subtract({ milliseconds: 42 }),
        }))
        ctx.mockNext(rowsOfTemporal.map((row) => ({ id: row.id, plus: row.plus.toString(), minus: row.minus.toString() })))
        const rows = await ctx.conn
            .selectFrom(tInstantValue)
            .join(tColMatrixPlain)
            .on(tColMatrixPlain.id.equals(1))
            .select({
                id: tInstantValue.id,
                plus: tInstantValue.instantAt.add({ hours: tColMatrixPlain.mInt, minutes: 30 }),
                minus: tInstantValue.instantAt.subtract({ milliseconds: tColMatrixPlain.mInt }),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select instant_value.id as id, dateadd(day, (day(datefromparts(2001, 2, case when col_matrix.m_int < 0 then 29 else 28 end)) - 28), dateadd(second, (col_matrix.m_int * 3600 + 1800) % 86400, dateadd(day, (col_matrix.m_int * 3600 + 1800) / 86400, cast(switchoffset(instant_value.instant_at, '+00:00') as datetime2)))) as plus, dateadd(nanosecond, -(col_matrix.m_int % 1000) * 1000000, cast(dateadd(second, -col_matrix.m_int / 1000 % 86400, dateadd(day, -col_matrix.m_int / 1000 / 86400, cast(switchoffset(instant_value.instant_at, '+00:00') as datetime2))) as datetime2)) as minus from instant_value join col_matrix on col_matrix.id = @0 order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; plus: Temporal.Instant; minus: Temporal.Instant }>>>()
        expect(rows.map((row) => [row.id, row.plus.toString(), row.minus.toString()])).toEqual(
            rowsOfTemporal.map((row) => [row.id, row.plus.toString(), row.minus.toString()]),
        )
    })

    test('a-duration-of-a-column-with-days-makes-the-query-fail', async () => {
        // As Temporal: duration_value row 1 has 3 days, row 2 is -PT26H, kept in span as -1 day -2 hours where it is an
        // interval, and as it is in span_text
        ctx.mockNext([{ at: '2024-01-17 13:20:36.912456+00' }])
        const withDays = await failureOf(
            ctx.conn
                .selectFrom(tInstantValue)
                .join(tDurationValue)
                .on(tDurationValue.id.equals(1))
                .where(tInstantValue.id.equals(1))
                .select({ at: tInstantValue.instantAt.add(tDurationValue.spanText) })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select dateadd(day, (day(datefromparts(2001, 2, case when dbo.tsq_duration_part(duration_value.span_text, 'M') <> 0 or dbo.tsq_duration_part(duration_value.span_text, 'D') <> 0 then 29 else 28 end)) - 28), dateadd(nanosecond, dbo.tsq_duration_part(duration_value.span_text, 'N'), cast(dateadd(second, dbo.tsq_duration_part(duration_value.span_text, 'S') % 86400, dateadd(day, (dbo.tsq_duration_part(duration_value.span_text, 'D') + dbo.tsq_duration_part(duration_value.span_text, 'S') / 86400), dateadd(month, dbo.tsq_duration_part(duration_value.span_text, 'M'), cast(switchoffset(instant_value.instant_at, '+00:00') as datetime2)))) as datetime2))) as at from instant_value join duration_value on duration_value.id = @0 where instant_value.id = @1"`,
        )
        expect(withDays).toBe(ctx.realDbEnabled)
        ctx.mockNext([{ at: '2024-01-15 11:15:30.123456+00' }])
        const hours = await ctx.conn
            .selectFrom(tInstantValue)
            .join(tDurationValue)
            .on(tDurationValue.id.equals(2))
            .where(tInstantValue.id.equals(1))
            .select({ at: tInstantValue.instantAt.subtract(tDurationValue.spanText) })
            .executeSelectMany()
        expect(hours.map((row) => row.at?.toString())).toEqual([deployed.subtract(Temporal.Duration.from('-PT26H')).toString()])
    })

    test('the-duration-between-two-instants', async () => {
        ctx.mockNext(
            [deployed, landed].map((instant, i) => ({
                id: i + 1,
                seconds: instant.until(later).toString(),
                hours: instant.until(later, { largestUnit: 'hour' }).toString(),
                minutes: instant.since(later, { smallestUnit: 'minute', roundingMode: 'floor' }).toString(),
            })),
        )
        const rows = await ctx.conn
            .selectFrom(tInstantValue)
            .select({
                id: tInstantValue.id,
                seconds: tInstantValue.instantAt.until(later),
                hours: tInstantValue.instantAt.until(later, { largestUnit: 'hour' }),
                minutes: tInstantValue.instantAt.since(later, { smallestUnit: 'minute', roundingMode: 'floor' }),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, dbo.tsq_duration_text(0, 0, 0, 0, 0, 0, cast((datediff(day, cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as date), cast(cast(@0 as datetime2) as date)) * cast(864000000000 as bigint) + (datediff_big(nanosecond, cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as time), cast(cast(@1 as datetime2) as time)) / 100)) as decimal(38)) * 100, 'second') as seconds, dbo.tsq_duration_text(0, 0, 0, 0, 0, 0, cast((datediff(day, cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as date), cast(cast(@2 as datetime2) as date)) * cast(864000000000 as bigint) + (datediff_big(nanosecond, cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as time), cast(cast(@3 as datetime2) as time)) / 100)) as decimal(38)) * 100, 'hour') as hours, dbo.tsq_duration_text(0, 0, 0, 0, 0, 0, cast(-(((datediff(day, cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as date), cast(cast(@4 as datetime2) as date)) * cast(864000000000 as bigint) + (datediff_big(nanosecond, cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as time), cast(cast(@5 as datetime2) as time)) / 100)) + case when (datediff(day, cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as date), cast(cast(@6 as datetime2) as date)) * cast(864000000000 as bigint) + (datediff_big(nanosecond, cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as time), cast(cast(@7 as datetime2) as time)) / 100)) > 0 then 599999999 else 0 end) / 600000000 * 600000000) as decimal(38)) * 100, 'minute') as minutes from instant_value order by id"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "2124-03-15T10:00:00.123Z",
            "2124-03-15T10:00:00.123Z",
            "2124-03-15T10:00:00.123Z",
            "2124-03-15T10:00:00.123Z",
            "2124-03-15T10:00:00.123Z",
            "2124-03-15T10:00:00.123Z",
            "2124-03-15T10:00:00.123Z",
            "2124-03-15T10:00:00.123Z",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; seconds: Temporal.Duration; hours: Temporal.Duration; minutes: Temporal.Duration }>>>()
        const differences: string[] = []
        for (const row of rows) {
            const instant = row.id === 1 ? deployed : landed
            const expected = [
                instant.until(later),
                instant.until(later, { largestUnit: 'hour' }),
                instant.since(later, { smallestUnit: 'minute', roundingMode: 'floor' }),
            ]
            const got = [row.seconds, row.hours, row.minutes]
            expected.forEach((duration, i) => {
                if (Temporal.Duration.compare(duration, got[i]!) !== 0) {
                    differences.push(row.id + ': ' + duration.toString() + ' got ' + got[i]!.toString())
                }
            })
        }
        expect(differences).toEqual([])
    })

    test('the-duration-between-two-instants-more-than-292-years-apart', async () => {
        // More nanoseconds than a 64-bit integer holds; and two dates and times as far apart, in days
        const from = Temporal.Instant.from('1700-01-01T00:00:00.000001Z')
        const to = Temporal.Instant.from('2100-06-15T12:30:45.123456Z')
        const fromDateTime = from.toZonedDateTimeISO('UTC').toPlainDateTime()
        const toDateTime = to.toZonedDateTimeISO('UTC').toPlainDateTime()
        ctx.mockNext({
            seconds: '3510300:30:45.123455',
            hours: '3510300:30:45.123455',
            minutes: '-3510300:31:00',
            total: 3510300.512534293,
            days: '146262 days 12:30:45.123455',
        })
        const row = await ctx.conn
            .selectFromNoTable()
            .select({
                seconds: ctx.conn.const(from, 'instant').until(to),
                hours: ctx.conn.const(from, 'instant').until(to, { largestUnit: 'hour' }),
                minutes: ctx.conn.const(from, 'instant').since(to, { largestUnit: 'minute', smallestUnit: 'minute', roundingMode: 'halfEven' }),
                total: ctx.conn.const(from, 'instant').until(to, { largestUnit: 'hour' }).total('hours'),
                days: ctx.conn.const(fromDateTime, 'plainDateTime').until(toDateTime),
            })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select dbo.tsq_duration_text(0, 0, 0, 0, 0, 0, cast((datediff(day, cast(cast(@1 as datetime2) as date), cast(cast(@0 as datetime2) as date)) * cast(864000000000 as bigint) + (datediff_big(nanosecond, cast(cast(@2 as datetime2) as time), cast(cast(@3 as datetime2) as time)) / 100)) as decimal(38)) * 100, 'second') as seconds, dbo.tsq_duration_text(0, 0, 0, 0, 0, 0, cast((datediff(day, cast(cast(@5 as datetime2) as date), cast(cast(@4 as datetime2) as date)) * cast(864000000000 as bigint) + (datediff_big(nanosecond, cast(cast(@6 as datetime2) as time), cast(cast(@7 as datetime2) as time)) / 100)) as decimal(38)) * 100, 'hour') as hours, dbo.tsq_duration_text(0, 0, 0, 0, 0, 0, cast(-(select sign(_ticks_._value_) * ((2 * abs(_ticks_._value_) + 600000000) / 1200000000 - case when (2 * abs(_ticks_._value_) + 600000000) % cast(2400000000 as bigint) = 1200000000 then 1 else 0 end) * 600000000 from (select (datediff(day, cast(cast(@9 as datetime2) as date), cast(cast(@8 as datetime2) as date)) * cast(864000000000 as bigint) + (datediff_big(nanosecond, cast(cast(@10 as datetime2) as time), cast(cast(@11 as datetime2) as time)) / 100)) as _value_) _ticks_) as decimal(38)) * 100, 'minute') as minutes, dbo.tsq_duration_total(0, 0, 0, (datediff(day, cast(cast(@13 as datetime2) as date), cast(cast(@12 as datetime2) as date)) * cast(864000000000 as bigint) + (datediff_big(nanosecond, cast(cast(@14 as datetime2) as time), cast(cast(@15 as datetime2) as time)) / 100)) / 10000000, ((datediff(day, cast(cast(@17 as datetime2) as date), cast(cast(@16 as datetime2) as date)) * cast(864000000000 as bigint) + (datediff_big(nanosecond, cast(cast(@18 as datetime2) as time), cast(cast(@19 as datetime2) as time)) / 100)) % 10000000) * 100, 0, 0, 0, 'hour') as total, dbo.tsq_duration_text(0, 0, 0, 0, 0, 0, cast((datediff(day, cast(@21 as date), cast(@20 as date)) * cast(864000000000 as bigint) + (datediff_big(nanosecond, cast(@21 as time), cast(@20 as time)) / 100)) as decimal(38)) * 100, 'day') as days"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "2100-06-15T12:30:45.123456Z",
            "1700-01-01T00:00:00.000001Z",
            "1700-01-01T00:00:00.000001Z",
            "2100-06-15T12:30:45.123456Z",
            "2100-06-15T12:30:45.123456Z",
            "1700-01-01T00:00:00.000001Z",
            "1700-01-01T00:00:00.000001Z",
            "2100-06-15T12:30:45.123456Z",
            "2100-06-15T12:30:45.123456Z",
            "1700-01-01T00:00:00.000001Z",
            "1700-01-01T00:00:00.000001Z",
            "2100-06-15T12:30:45.123456Z",
            "2100-06-15T12:30:45.123456Z",
            "1700-01-01T00:00:00.000001Z",
            "1700-01-01T00:00:00.000001Z",
            "2100-06-15T12:30:45.123456Z",
            "2100-06-15T12:30:45.123456Z",
            "1700-01-01T00:00:00.000001Z",
            "1700-01-01T00:00:00.000001Z",
            "2100-06-15T12:30:45.123456Z",
            "2100-06-15T12:30:45.123456",
            "1700-01-01T00:00:00.000001",
          ]
        `)
        const expected = [
            from.until(to),
            from.until(to, { largestUnit: 'hour' }),
            from.since(to, { largestUnit: 'minute', smallestUnit: 'minute', roundingMode: 'halfEven' }),
            fromDateTime.until(toDateTime),
        ]
        const got = [row.seconds, row.hours, row.minutes, row.days]
        expect(
            expected.flatMap((duration, i) =>
                Temporal.Duration.compare(duration, got[i]!, { relativeTo: fromDateTime }) === 0
                    ? []
                    : [i + ': ' + duration.toString() + ' got ' + got[i]!.toString()],
            ),
        ).toEqual([])
        expect(row.total).toBe(from.until(to, { largestUnit: 'hour' }).total('hours'))
    })

    test('an-instant-rounded', async () => {
        ctx.mockNext([
            { id: 1, hour: '2024-01-14 09:00:00+00', ninety: '2024-01-14 09:00:00+00', floor: '2024-01-14 09:15:30+00' },
            { id: 2, hour: '1969-07-20 20:00:00+00', ninety: '1969-07-20 21:00:00+00', floor: '1969-07-20 20:17:40+00' },
        ])
        const rows = await ctx.conn
            .selectFrom(tInstantValue)
            .select({
                id: tInstantValue.id,
                hour: tInstantValue.instantAt.round('hour'),
                ninety: tInstantValue.instantAt.round({ smallestUnit: 'minute', roundingIncrement: 90 }),
                floor: tInstantValue.instantAt.round({ smallestUnit: 'second', roundingMode: 'floor' }),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, dateadd(nanosecond, ((2 * (datediff_big(nanosecond, cast('00:00' as time), cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as time)) / 100) + cast(36000000000 as bigint)) / cast(72000000000 as bigint) * cast(36000000000 as bigint)) % 10000000 * 100, dateadd(second, ((2 * (datediff_big(nanosecond, cast('00:00' as time), cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as time)) / 100) + cast(36000000000 as bigint)) / cast(72000000000 as bigint) * cast(36000000000 as bigint)) / 10000000, cast(cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as date) as datetime2))) as hour, dateadd(nanosecond, ((2 * (datediff_big(nanosecond, cast('00:00' as time), cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as time)) / 100) + cast(54000000000 as bigint)) / cast(108000000000 as bigint) * cast(54000000000 as bigint)) % 10000000 * 100, dateadd(second, ((2 * (datediff_big(nanosecond, cast('00:00' as time), cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as time)) / 100) + cast(54000000000 as bigint)) / cast(108000000000 as bigint) * cast(54000000000 as bigint)) / 10000000, cast(cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as date) as datetime2))) as ninety, dateadd(nanosecond, ((datediff_big(nanosecond, cast('00:00' as time), cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as time)) / 100) / 10000000 * 10000000) % 10000000 * 100, dateadd(second, ((datediff_big(nanosecond, cast('00:00' as time), cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as time)) / 100) / 10000000 * 10000000) / 10000000, cast(cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as date) as datetime2))) as floor from instant_value order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: number; hour: Temporal.Instant; ninety: Temporal.Instant; floor: Temporal.Instant }>>>()
        expect(rows.map((row) => [row.id, row.hour.toString(), row.ninety.toString(), row.floor.toString()])).toEqual(
            [deployed, landed].map((instant, i) => [
                i + 1,
                instant.round('hour').toString(),
                instant.round({ smallestUnit: 'minute', roundingIncrement: 90 }).toString(),
                instant.round({ smallestUnit: 'second', roundingMode: 'floor' }).toString(),
            ]),
        )
    })

    test('an-instant-computed-as-a-date-and-time-of-the-database', async () => {
        // An instant rounded, plus a duration, or of its epoch, taken to its date and time in the zone of the database (UTC)
        ctx.mockNext([
            { hour: '2024-01-14 09:00:00', later: '2024-01-14 10:15:30.123456', earlier: '2024-01-14', day: '2024-01-14', dayOfNanoseconds: '2024-01-14' },
        ])
        const rows = await ctx.conn
            .selectFrom(tInstantValue)
            .where(tInstantValue.id.equals(1))
            .select({
                hour: tInstantValue.instantAt.round('hour').toPlainDateTime(),
                later: tInstantValue.instantAt.add({ hours: 1 }).toPlainDateTime(),
                earlier: tInstantValue.instantAt.subtract({ minutes: 30 }).toPlainDate(),
                day: ctx.conn.instantFromEpochMilliseconds(tInstantValue.instantAt.epochMilliseconds()).toPlainDate(),
                dayOfNanoseconds: ctx.conn.instantFromEpochNanoseconds(tInstantValue.instantAt.epochNanoseconds()).toPlainDate(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select dateadd(nanosecond, ((2 * (datediff_big(nanosecond, cast('00:00' as time), cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as time)) / 100) + cast(36000000000 as bigint)) / cast(72000000000 as bigint) * cast(36000000000 as bigint)) % 10000000 * 100, dateadd(second, ((2 * (datediff_big(nanosecond, cast('00:00' as time), cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as time)) / 100) + cast(36000000000 as bigint)) / cast(72000000000 as bigint) * cast(36000000000 as bigint)) / 10000000, cast(cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as date) as datetime2))) as hour, dateadd(second, @0, cast(switchoffset(instant_at, '+00:00') as datetime2)) as later, cast(dateadd(second, @1, cast(switchoffset(instant_at, '+00:00') as datetime2)) as date) as earlier, cast(dateadd(nanosecond, (((cast(datediff_big(millisecond, '1970-01-01 00:00:00', instant_at) as bigint) % 86400000 + 86400000) % 86400000) * 1000000) % 1000000000, dateadd(second, (((cast(datediff_big(millisecond, '1970-01-01 00:00:00', instant_at) as bigint) % 86400000 + 86400000) % 86400000) * 1000000) / 1000000000, cast(dateadd(day, (cast(datediff_big(millisecond, '1970-01-01 00:00:00', instant_at) as bigint) - ((cast(datediff_big(millisecond, '1970-01-01 00:00:00', instant_at) as bigint) % 86400000 + 86400000) % 86400000)) / 86400000, cast('1970-01-01' as date)) as datetime2))) as date) as day, cast(dateadd(nanosecond, ((((datediff_big(microsecond, '1970-01-01 00:00:00', instant_at) * 1000 + datepart(nanosecond, instant_at) % 1000) % cast(86400000000000 as bigint) + cast(86400000000000 as bigint)) % cast(86400000000000 as bigint))) % 1000000000, dateadd(second, ((((datediff_big(microsecond, '1970-01-01 00:00:00', instant_at) * 1000 + datepart(nanosecond, instant_at) % 1000) % cast(86400000000000 as bigint) + cast(86400000000000 as bigint)) % cast(86400000000000 as bigint))) / 1000000000, cast(dateadd(day, ((datediff_big(microsecond, '1970-01-01 00:00:00', instant_at) * 1000 + datepart(nanosecond, instant_at) % 1000) - (((datediff_big(microsecond, '1970-01-01 00:00:00', instant_at) * 1000 + datepart(nanosecond, instant_at) % 1000) % cast(86400000000000 as bigint) + cast(86400000000000 as bigint)) % cast(86400000000000 as bigint))) / cast(86400000000000 as bigint), cast('1970-01-01' as date)) as datetime2))) as date) as dayOfNanoseconds from instant_value where id = @2"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3600,
            -1800,
            1,
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    hour: Temporal.PlainDateTime
                    later: Temporal.PlainDateTime
                    earlier: Temporal.PlainDate
                    day: Temporal.PlainDate
                    dayOfNanoseconds: Temporal.PlainDate
                }>
            >
        >()
        expect(
            rows.map((row) => [row.hour.toString(), row.later.toString(), row.earlier.toString(), row.day.toString(), row.dayOfNanoseconds.toString()]),
        ).toEqual([
            [
                deployed.round('hour').toZonedDateTimeISO('UTC').toPlainDateTime().toString(),
                deployed.add({ hours: 1 }).toZonedDateTimeISO('UTC').toPlainDateTime().toString(),
                deployed.subtract({ minutes: 30 }).toZonedDateTimeISO('UTC').toPlainDate().toString(),
                deployed.toZonedDateTimeISO('UTC').toPlainDate().toString(),
                deployed.toZonedDateTimeISO('UTC').toPlainDate().toString(),
            ],
        ])
    })

    test('an-instant-before-1970-rounded-as-temporal', async () => {
        // Temporal rounds an instant as if it were positive: before 1970 trunc is floor too
        const instant = Temporal.Instant.from('1969-12-31T23:59:30.5Z')
        ctx.mockNext({ trunc: '1969-12-31 23:59:00+00', ceil: '1970-01-01 00:00:00+00', day: '1970-01-01 00:00:00+00' })
        const row = await ctx.conn
            .selectFromNoTable()
            .select({
                trunc: ctx.conn.const(instant, 'instant').round({ smallestUnit: 'minute', roundingMode: 'trunc' }),
                ceil: ctx.conn.const(instant, 'instant').round({ smallestUnit: 'minute', roundingMode: 'ceil' }),
                day: ctx.conn.const(instant, 'instant').round({ smallestUnit: 'hour', roundingIncrement: 24 }),
            })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select dateadd(nanosecond, ((datediff_big(nanosecond, cast('00:00' as time), cast(cast(@1 as datetime2) as time)) / 100) / 600000000 * 600000000) % 10000000 * 100, dateadd(second, ((datediff_big(nanosecond, cast('00:00' as time), cast(cast(@1 as datetime2) as time)) / 100) / 600000000 * 600000000) / 10000000, cast(cast(cast(@0 as datetime2) as date) as datetime2))) as trunc, dateadd(nanosecond, (((datediff_big(nanosecond, cast('00:00' as time), cast(cast(@3 as datetime2) as time)) / 100) + 599999999) / 600000000 * 600000000) % 10000000 * 100, dateadd(second, (((datediff_big(nanosecond, cast('00:00' as time), cast(cast(@3 as datetime2) as time)) / 100) + 599999999) / 600000000 * 600000000) / 10000000, cast(cast(cast(@2 as datetime2) as date) as datetime2))) as ceil, dateadd(nanosecond, ((2 * (datediff_big(nanosecond, cast('00:00' as time), cast(cast(@5 as datetime2) as time)) / 100) + cast(864000000000 as bigint)) / cast(1728000000000 as bigint) * cast(864000000000 as bigint)) % 10000000 * 100, dateadd(second, ((2 * (datediff_big(nanosecond, cast('00:00' as time), cast(cast(@5 as datetime2) as time)) / 100) + cast(864000000000 as bigint)) / cast(1728000000000 as bigint) * cast(864000000000 as bigint)) / 10000000, cast(cast(cast(@4 as datetime2) as date) as datetime2))) as day"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "1969-12-31T23:59:30.5Z",
            "1969-12-31T23:59:30.5Z",
            "1969-12-31T23:59:30.5Z",
            "1969-12-31T23:59:30.5Z",
            "1969-12-31T23:59:30.5Z",
            "1969-12-31T23:59:30.5Z",
          ]
        `)
        expect([row.trunc.toString(), row.ceil.toString(), row.day.toString()]).toEqual([
            instant.round({ smallestUnit: 'minute', roundingMode: 'trunc' }).toString(),
            instant.round({ smallestUnit: 'minute', roundingMode: 'ceil' }).toString(),
            instant.round({ smallestUnit: 'hour', roundingIncrement: 24 }).toString(),
        ])
    })
})
