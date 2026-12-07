// Months of a year (Temporal.PlainYearMonth) and days of a month (Temporal.PlainMonthDay), kept in a date: calendar_value
// row 1 is 2024-02 and 02-29 (from the date 2024-02-29), row 2 is 1999-12 and 12-31 (from 1999-12-31), and row 3 is kept
// out of the reference, on 2025-01-15 and in the year 2000 (from 2023-07-04).

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tCalendarValue, tColMatrixPlain, tDurationValue } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { TsSqlError } from '#ts-sql-query'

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

    test('a-month-of-a-year-and-a-day-of-a-month-are-read-from-their-dates', async () => {
        // A date out of the reference gives its month of the year, or its day of the month
        ctx.mockNext([
            { id: 1, monthOf: '2024-02-01', dayOf: '1972-02-29' },
            { id: 2, monthOf: '1999-12-01', dayOf: '1972-12-31' },
            { id: 3, monthOf: '2025-01-15', dayOf: '2000-03-15' },
        ])
        const rows = await ctx.conn
            .selectFrom(tCalendarValue)
            .select({ id: tCalendarValue.id, monthOf: tCalendarValue.monthOf, dayOf: tCalendarValue.dayOf })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, month_of as "monthOf", day_of as "dayOf" from calendar_value order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: number; monthOf: Temporal.PlainYearMonth; dayOf: Temporal.PlainMonthDay }>>>()
        expect(rows.map((row) => [row.id, row.monthOf.toString(), row.dayOf.toString()])).toEqual([
            [1, '2024-02', '02-29'],
            [2, '1999-12', '12-31'],
            [3, '2025-01', '03-15'],
        ])
        expect(rows[0]!.monthOf).toBeInstanceOf(Temporal.PlainYearMonth)
        expect(rows[0]!.dayOf).toBeInstanceOf(Temporal.PlainMonthDay)
    })

    test('a-month-of-a-year-and-a-day-of-a-month-are-written-in-the-date-of-their-reference', async () => {
        // The 1st of the month, and the year 1972: equal to the ones a date is taken to
        await ctx.withRollback(async () => {
            await ctx.conn
                .insertInto(tCalendarValue)
                .values({
                    id: 4,
                    monthOf: Temporal.PlainYearMonth.from('2030-07'),
                    dayOf: Temporal.PlainMonthDay.from('07-04'),
                    bornOn: Temporal.PlainDate.from('2030-07-04'),
                })
                .executeInsert()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"insert into calendar_value (id, month_of, day_of, born_on) values ($1, $2, $3, $4)"`)
            expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
              [
                "4",
                "2030-07-01",
                "1972-07-04",
                "2030-07-04",
              ]
            `)
            ctx.mockNext([{ monthOf: '2030-07-01', dayOf: '1972-07-04', sameMonth: true, sameDay: true }])
            const rows = await ctx.conn
                .selectFrom(tCalendarValue)
                .where(tCalendarValue.id.equals(4))
                .select({
                    monthOf: tCalendarValue.monthOf,
                    dayOf: tCalendarValue.dayOf,
                    sameMonth: tCalendarValue.monthOf.equals(tCalendarValue.bornOn.toPlainYearMonth()),
                    sameDay: tCalendarValue.dayOf.equals(tCalendarValue.bornOn.toPlainMonthDay()),
                })
                .executeSelectMany()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select month_of as "monthOf", day_of as "dayOf", month_of = date_trunc('month', born_on)::date as "sameMonth", day_of = make_date(1972, cast(extract(month from born_on) as integer), cast(extract(day from born_on) as integer)) as "sameDay" from calendar_value where id = $1"`,
            )
            expect(rows.map((row) => [row.monthOf.toString(), row.dayOf.toString(), row.sameMonth, row.sameDay])).toEqual([['2030-07', '07-04', true, true]])
        })
    })

    test('the-parts-of-a-month-of-a-year-and-of-a-day-of-a-month', async () => {
        ctx.mockNext([
            { id: 1, year: 2024, month: 2, monthCode: 'M02', dayMonthCode: 'M02', day: 29 },
            { id: 2, year: 1999, month: 12, monthCode: 'M12', dayMonthCode: 'M12', day: 31 },
        ])
        const rows = await ctx.conn
            .selectFrom(tCalendarValue)
            .where(tCalendarValue.id.lessOrEqual(2))
            .select({
                id: tCalendarValue.id,
                year: tCalendarValue.monthOf.year(),
                month: tCalendarValue.monthOf.month(),
                monthCode: tCalendarValue.monthOf.monthCode(),
                dayMonthCode: tCalendarValue.dayOf.monthCode(),
                day: tCalendarValue.dayOf.day(),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, extract(year from month_of) as year, extract(month from month_of) as month, to_char(month_of, '"M"MM') as "monthCode", to_char(day_of, '"M"MM') as "dayMonthCode", extract(day from day_of) as day from calendar_value where id <= $1 order by id"`,
        )
        assertType<Exact<typeof rows, Array<{ id: number; year: number; month: number; monthCode: string; dayMonthCode: string; day: number }>>>()
        expect(rows).toEqual([
            { id: 1, year: 2024, month: 2, monthCode: 'M02', dayMonthCode: 'M02', day: 29 },
            { id: 2, year: 1999, month: 12, monthCode: 'M12', dayMonthCode: 'M12', day: 31 },
        ])
    })

    test('a-date-is-taken-to-its-month-of-the-year-and-its-day-of-the-month', async () => {
        // Row 3 is kept out of the reference: it isn't equal to the ones of its date, as in Temporal
        ctx.mockNext([
            { id: 1, month: '2024-02-01', day: '1972-02-29', sameMonth: true, sameDay: true },
            { id: 2, month: '1999-12-01', day: '1972-12-31', sameMonth: true, sameDay: true },
            { id: 3, month: '2023-07-01', day: '1972-07-04', sameMonth: false, sameDay: false },
        ])
        const rows = await ctx.conn
            .selectFrom(tCalendarValue)
            .select({
                id: tCalendarValue.id,
                month: tCalendarValue.bornOn.toPlainYearMonth(),
                day: tCalendarValue.bornOn.toPlainMonthDay(),
                sameMonth: tCalendarValue.bornOn.toPlainYearMonth().equals(tCalendarValue.monthOf),
                sameDay: tCalendarValue.bornOn.toPlainMonthDay().equals(tCalendarValue.dayOf),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, date_trunc('month', born_on)::date as month, make_date(1972, cast(extract(month from born_on) as integer), cast(extract(day from born_on) as integer)) as day, date_trunc('month', born_on)::date = month_of as "sameMonth", make_date(1972, cast(extract(month from born_on) as integer), cast(extract(day from born_on) as integer)) = day_of as "sameDay" from calendar_value order by id"`,
        )
        assertType<
            Exact<typeof rows, Array<{ id: number; month: Temporal.PlainYearMonth; day: Temporal.PlainMonthDay; sameMonth: boolean; sameDay: boolean }>>
        >()
        expect(rows.map((row) => [row.id, row.month.toString(), row.day.toString(), row.sameMonth, row.sameDay])).toEqual([
            [1, '2024-02', '02-29', true, true],
            [2, '1999-12', '12-31', true, true],
            [3, '2023-07', '07-04', false, false],
        ])
    })

    test('the-years-and-months-from-the-month-of-a-date-to-another-with-and-without-the-functions-of-the-library', async () => {
        // The month of the year of a date counts from the year and the month of that date: the values are the ones of
        // Temporal for the dates read, with and without the functions of the library (the mock answers no rows: there
        // it is the SQL that is checked)
        const june2025 = Temporal.PlainYearMonth.from('2025-06')
        const query = (conn: typeof ctx.conn) =>
            conn
                .selectFrom(tCalendarValue)
                .select({
                    id: tCalendarValue.id,
                    bornOn: tCalendarValue.bornOn,
                    untilJune: tCalendarValue.bornOn.toPlainYearMonth().until(june2025),
                    inMonths: tCalendarValue.bornOn.toPlainYearMonth().until(june2025, { largestUnit: 'month' }),
                    inYears: tCalendarValue.bornOn.toPlainYearMonth().until(june2025, { smallestUnit: 'year', roundingMode: 'halfExpand' }),
                    sinceInYears: tCalendarValue.bornOn.toPlainYearMonth().since(june2025, { smallestUnit: 'year', roundingMode: 'halfExpand' }),
                })
                .orderBy('id')
                .executeSelectMany()
        ctx.mockNext([])
        const withFunctions = await query(ctx.withLibraryFunctions())
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, born_on as "bornOn", make_interval(months => (cast(extract(year from $1::date) as integer) * 12 + cast(extract(month from $1::date) as integer) - (cast(extract(year from born_on) as integer) * 12 + cast(extract(month from born_on) as integer)))) as "untilJune", make_interval(months => (cast(extract(year from $2::date) as integer) * 12 + cast(extract(month from $2::date) as integer) - (cast(extract(year from born_on) as integer) * 12 + cast(extract(month from born_on) as integer)))) as "inMonths", tsq_duration_round_of(date_trunc('month', born_on)::date, date_trunc('month', $3::date)::date, 'year', 'year', 1, 'halfExpand', 1) as "inYears", tsq_duration_round_of(date_trunc('month', born_on)::date, date_trunc('month', $4::date)::date, 'year', 'year', 1, 'halfExpand', -1) as "sinceInYears" from calendar_value order by id"`,
        )
        ctx.mockNext([])
        const withoutFunctions = await query(ctx.conn)
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, born_on as "bornOn", make_interval(months => (cast(extract(year from $1::date) as integer) * 12 + cast(extract(month from $1::date) as integer) - (cast(extract(year from born_on) as integer) * 12 + cast(extract(month from born_on) as integer)))) as "untilJune", make_interval(months => (cast(extract(year from $2::date) as integer) * 12 + cast(extract(month from $2::date) as integer) - (cast(extract(year from born_on) as integer) * 12 + cast(extract(month from born_on) as integer)))) as "inMonths", tsq_duration_round(cast(extract(year from born_on) as integer), cast(extract(month from born_on) as integer), 1, 0, $3, $4, 1, 0, 'year', 'year', 1, 'halfExpand', 1) as "inYears", tsq_duration_round(cast(extract(year from born_on) as integer), cast(extract(month from born_on) as integer), 1, 0, $5, $6, 1, 0, 'year', 'year', 1, 'halfExpand', -1) as "sinceInYears" from calendar_value order by id"`,
        )
        expect(withFunctions.length).toBe(ctx.realDbEnabled ? 3 : 0)
        type Row = (typeof withFunctions)[number]
        const months = (duration: Temporal.Duration) => duration.years * 12 + duration.months
        const read = (row: Row) => [row.id, months(row.untilJune), months(row.inMonths), months(row.inYears), months(row.sinceInYears)]
        const ofTemporal = (row: Row) => {
            const month = row.bornOn.toPlainYearMonth()
            return [
                row.id,
                months(month.until(june2025)),
                months(month.until(june2025, { largestUnit: 'month' })),
                months(month.until(june2025, { smallestUnit: 'year', roundingMode: 'halfExpand' })),
                months(month.since(june2025, { smallestUnit: 'year', roundingMode: 'halfExpand' })),
            ]
        }
        expect(withFunctions.map(read)).toEqual(withFunctions.map(ofTemporal))
        expect(withoutFunctions.map(read)).toEqual(withoutFunctions.map(ofTemporal))
    })

    test('months-of-a-year-are-compared-and-ordered-days-of-a-month-only-compared', async () => {
        ctx.mockNext([{ id: 2 }, { id: 1 }])
        const before2025 = await ctx.conn
            .selectFrom(tCalendarValue)
            .where(tCalendarValue.monthOf.lessThan(Temporal.PlainYearMonth.from('2025-01')))
            .select({ id: tCalendarValue.id })
            .orderBy('id', 'desc')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from calendar_value where month_of < $1 order by id desc"`)
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "2025-01-01",
          ]
        `)
        expect(before2025.map((row) => row.id)).toEqual([2, 1])
        ctx.mockNext([{ id: 1 }])
        const leapDay = await ctx.conn
            .selectFrom(tCalendarValue)
            .where(tCalendarValue.dayOf.equals(Temporal.PlainMonthDay.from('02-29')))
            .select({ id: tCalendarValue.id })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from calendar_value where day_of = $1"`)
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "1972-02-29",
          ]
        `)
        expect(leapDay.map((row) => row.id)).toEqual([1])
        ctx.mockNext([{ id: 3 }, { id: 1 }, { id: 2 }])
        const byMonth = await ctx.conn.selectFrom(tCalendarValue).select({ id: tCalendarValue.id }).orderBy(tCalendarValue.monthOf, 'desc').executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from calendar_value order by calendar_value.month_of desc"`)
        expect(byMonth.map((row) => row.id)).toEqual([3, 1, 2])
    })

    test('the-facts-of-the-calendar-of-a-month-of-a-year-and-of-a-date', async () => {
        ctx.mockNext([
            { id: 1, daysInMonth: 29, daysInYear: 366, monthsInYear: 12, inLeapYear: true, dateDaysInMonth: 29, dateInLeapYear: true },
            { id: 2, daysInMonth: 31, daysInYear: 365, monthsInYear: 12, inLeapYear: false, dateDaysInMonth: 31, dateInLeapYear: false },
        ])
        const rows = await ctx.conn
            .selectFrom(tCalendarValue)
            .where(tCalendarValue.id.lessOrEqual(2))
            .select({
                id: tCalendarValue.id,
                daysInMonth: tCalendarValue.monthOf.daysInMonth(),
                daysInYear: tCalendarValue.monthOf.daysInYear(),
                monthsInYear: tCalendarValue.monthOf.monthsInYear(),
                inLeapYear: tCalendarValue.monthOf.inLeapYear(),
                dateDaysInMonth: tCalendarValue.bornOn.daysInMonth(),
                dateInLeapYear: tCalendarValue.bornOn.inLeapYear(),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, extract(day from date_trunc('month', month_of) + interval '1 month - 1 day')::integer as "daysInMonth", 337 + extract(day from make_date(cast(extract(year from month_of) as integer), 2, 1) + interval '1 month - 1 day')::integer as "daysInYear", case when month_of is not null then 12 end as "monthsInYear", extract(day from make_date(cast(extract(year from month_of) as integer), 2, 1) + interval '1 month - 1 day')::integer = 29 as "inLeapYear", extract(day from date_trunc('month', born_on) + interval '1 month - 1 day')::integer as "dateDaysInMonth", extract(day from make_date(cast(extract(year from born_on) as integer), 2, 1) + interval '1 month - 1 day')::integer = 29 as "dateInLeapYear" from calendar_value where id <= $1 order by id"`,
        )
        assertType<
            Exact<
                typeof rows,
                Array<{
                    id: number
                    daysInMonth: number
                    daysInYear: number
                    monthsInYear: number
                    inLeapYear: boolean
                    dateDaysInMonth: number
                    dateInLeapYear: boolean
                }>
            >
        >()
        expect(rows).toEqual([
            { id: 1, daysInMonth: 29, daysInYear: 366, monthsInYear: 12, inLeapYear: true, dateDaysInMonth: 29, dateInLeapYear: true },
            { id: 2, daysInMonth: 31, daysInYear: 365, monthsInYear: 12, inLeapYear: false, dateDaysInMonth: 31, dateInLeapYear: false },
        ])
    })

    test('a-month-of-a-year-plus-years-and-months-and-with-another-year-or-month', async () => {
        // A month out of its range is taken to the nearest one (13 is December), as in Temporal
        ctx.mockNext([
            { id: 1, plus: '2025-01-01', minus: '2023-01-01', lastMonth: '2024-12-01', inYear2000: '2000-02-01' },
            { id: 2, plus: '2000-11-01', minus: '1998-11-01', lastMonth: '1999-12-01', inYear2000: '2000-12-01' },
        ])
        const rows = await ctx.conn
            .selectFrom(tCalendarValue)
            .where(tCalendarValue.id.lessOrEqual(2))
            .select({
                id: tCalendarValue.id,
                plus: tCalendarValue.monthOf.add({ months: 11 }),
                minus: tCalendarValue.monthOf.subtract(Temporal.Duration.from({ years: 1, months: 1 })),
                lastMonth: tCalendarValue.monthOf.with({ month: 13 }),
                inYear2000: tCalendarValue.monthOf.with({ year: 2000 }),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, cast(month_of + $1::interval as date) as plus, cast(month_of + $2::interval as date) as minus, make_date(cast(extract(year from month_of) as integer), 12, 1) as "lastMonth", make_date(2000, cast(extract(month from month_of) as integer), 1) as "inYear2000" from calendar_value where id <= $3 order by id"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "P11M",
            "-P13M",
            "2",
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{
                    id: number
                    plus: Temporal.PlainYearMonth
                    minus: Temporal.PlainYearMonth
                    lastMonth: Temporal.PlainYearMonth
                    inYear2000: Temporal.PlainYearMonth
                }>
            >
        >()
        expect(rows.map((row) => [row.id, row.plus.toString(), row.minus.toString(), row.lastMonth.toString(), row.inYear2000.toString()])).toEqual([
            [1, '2025-01', '2023-01', '2024-12', '2000-02'],
            [2, '2000-11', '1998-11', '1999-12', '2000-12'],
        ])
    })

    test('a-month-of-a-year-plus-and-minus-a-duration-of-the-query', async () => {
        // duration_value row 1 keeps P1Y2M in span_calendar, row 2 none: 2024-02 plus P1Y2M is 2025-04, as in Temporal
        ctx.mockNext([
            { id: 1, plus: '2025-04-01', minus: '2022-12-01' },
            { id: 2, plus: null, minus: null },
        ])
        const rows = await ctx.conn
            .selectFrom(tCalendarValue)
            .join(tDurationValue)
            .on(tDurationValue.id.equals(tCalendarValue.id))
            .where(tCalendarValue.id.lessOrEqual(2))
            .select({
                id: tCalendarValue.id,
                plus: tCalendarValue.monthOf.add(tDurationValue.spanCalendar),
                minus: tCalendarValue.monthOf.subtract(tDurationValue.spanCalendar),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select calendar_value.id as id, cast(calendar_value.month_of + duration_value.span_calendar as date) + (extract(day from make_date(2001, 2, case when date_trunc('month', duration_value.span_calendar) <> duration_value.span_calendar then 29 else 28 end))::integer - 28) as plus, cast(calendar_value.month_of - duration_value.span_calendar as date) + (extract(day from make_date(2001, 2, case when date_trunc('month', duration_value.span_calendar) <> duration_value.span_calendar then 29 else 28 end))::integer - 28) as minus from calendar_value join duration_value on duration_value.id = calendar_value.id where calendar_value.id <= $1 order by id"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "2",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; plus?: Temporal.PlainYearMonth; minus?: Temporal.PlainYearMonth }>>>()
        const february = Temporal.PlainYearMonth.from('2024-02')
        expect(rows.map((row) => [row.id, row.plus?.toString(), row.minus?.toString()])).toEqual([
            [1, february.add('P1Y2M').toString(), february.subtract('P1Y2M').toString()],
            [2, undefined, undefined],
        ])
    })

    test('a-duration-of-the-query-with-days-makes-a-month-of-a-year-fail', async () => {
        // As Temporal throws: duration_value row 1 keeps 3 days and a time in span and in span_text; row 3 keeps PT1H30M
        // in span and PT90M in span_text
        ctx.mockNext([{ plus: '2024-02-01' }])
        const withDays = await failureOf(
            ctx.conn
                .selectFrom(tCalendarValue)
                .join(tDurationValue)
                .on(tDurationValue.id.equals(1))
                .where(tCalendarValue.id.equals(1))
                .select({ plus: tCalendarValue.monthOf.add(tDurationValue.span) })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select cast(calendar_value.month_of + duration_value.span as date) + (extract(day from make_date(2001, 2, case when date_trunc('month', duration_value.span) <> duration_value.span then 29 else 28 end))::integer - 28) as plus from calendar_value join duration_value on duration_value.id = $1 where calendar_value.id = $2"`,
        )
        expect(withDays).toBe(ctx.realDbEnabled)
        ctx.mockNext([{ minus: '2024-02-01' }])
        const withTime = await failureOf(
            ctx.conn
                .selectFrom(tCalendarValue)
                .join(tDurationValue)
                .on(tDurationValue.id.equals(3))
                .where(tCalendarValue.id.equals(1))
                .select({ minus: tCalendarValue.monthOf.subtract(tDurationValue.spanText) })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select cast(calendar_value.month_of + make_interval(months => -tsq_duration_part(duration_value.span_text, 'M')) as date) + (extract(day from make_date(2001, 2, case when tsq_duration_part(duration_value.span_text, 'D') <> 0 or tsq_duration_part(duration_value.span_text, 'S') <> 0 or tsq_duration_part(duration_value.span_text, 'N') <> 0 then 29 else 28 end))::integer - 28) as minus from calendar_value join duration_value on duration_value.id = $1 where calendar_value.id = $2"`,
        )
        expect(withTime).toBe(ctx.realDbEnabled)
    })

    test('a-month-of-a-year-plus-and-minus-months-of-the-query', async () => {
        // The int 42 of col_matrix row 1 as months, and one year more
        const february = Temporal.PlainYearMonth.from('2024-02')
        ctx.mockNext([
            {
                plus: february.add({ months: 42 }).toPlainDate({ day: 1 }).toString(),
                minus: february.subtract({ years: 1, months: 42 }).toPlainDate({ day: 1 }).toString(),
            },
        ])
        const rows = await ctx.conn
            .selectFrom(tCalendarValue)
            .join(tColMatrixPlain)
            .on(tColMatrixPlain.id.equals(1))
            .where(tCalendarValue.id.equals(1))
            .select({
                plus: tCalendarValue.monthOf.add({ months: tColMatrixPlain.mInt }),
                minus: tCalendarValue.monthOf.subtract({ years: 1, months: tColMatrixPlain.mInt }),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select cast(calendar_value.month_of + make_interval(months => col_matrix.m_int) as date) as plus, cast(calendar_value.month_of + make_interval(months => -(col_matrix.m_int + 12)) as date) + (extract(day from make_date(2001, 2, case when col_matrix.m_int < 0 then 29 else 28 end))::integer - 28) as minus from calendar_value join col_matrix on col_matrix.id = $1 where calendar_value.id = $2"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "1",
            "1",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ plus: Temporal.PlainYearMonth; minus: Temporal.PlainYearMonth }>>>()
        expect(rows.map((row) => [row.plus.toString(), row.minus.toString()])).toEqual([
            [february.add({ months: 42 }).toString(), february.subtract({ years: 1, months: 42 }).toString()],
        ])
    })

    test('a-month-of-a-year-and-a-day-of-a-month-taken-to-a-date-of-the-query', async () => {
        // calendar_value row 1 is 2024-02 and 02-29; the int 42 of col_matrix row 1 as the day is the last one of February,
        // plus 1981 as the year is 2023, which has no February 29, plus 1982 is 2024; a day below 1 fails, as Temporal throws
        const yearMonth = Temporal.PlainYearMonth.from('2024-02')
        const monthDay = Temporal.PlainMonthDay.from('02-29')
        const expected = {
            lastDay: yearMonth.toPlainDate({ day: 29 }),
            in2023: monthDay.toPlainDate({ year: 2023 }),
            in2024: monthDay.toPlainDate({ year: 2024 }),
        }
        ctx.mockNext([{ lastDay: expected.lastDay.toString(), in2023: expected.in2023.toString(), in2024: expected.in2024.toString() }])
        const rows = await ctx.conn
            .selectFrom(tCalendarValue)
            .join(tColMatrixPlain)
            .on(tColMatrixPlain.id.equals(1))
            .where(tCalendarValue.id.equals(1))
            .select({
                lastDay: tCalendarValue.monthOf.toPlainDate({ day: tColMatrixPlain.mInt }),
                in2023: tCalendarValue.dayOf.toPlainDate({ year: tColMatrixPlain.mInt.add(ctx.conn.const(1981, 'int')) }),
                in2024: tCalendarValue.dayOf.toPlainDate({ year: tColMatrixPlain.mInt.add(ctx.conn.const(1982, 'int')) }),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select make_date(cast(extract(year from calendar_value.month_of) as integer), cast(extract(month from calendar_value.month_of) as integer), least(col_matrix.m_int, extract(day from make_date(cast(extract(year from calendar_value.month_of) as integer), cast(extract(month from calendar_value.month_of) as integer), 1) + interval '1 month - 1 day')::integer)) + (extract(day from make_date(2001, 2, case when col_matrix.m_int < 1 then 29 else 28 end))::integer - 28) as "lastDay", make_date((col_matrix.m_int + $1), cast(extract(month from calendar_value.day_of) as integer), least(cast(extract(day from calendar_value.day_of) as integer), extract(day from make_date((col_matrix.m_int + $1), cast(extract(month from calendar_value.day_of) as integer), 1) + interval '1 month - 1 day')::integer)) as in2023, make_date((col_matrix.m_int + $2), cast(extract(month from calendar_value.day_of) as integer), least(cast(extract(day from calendar_value.day_of) as integer), extract(day from make_date((col_matrix.m_int + $2), cast(extract(month from calendar_value.day_of) as integer), 1) + interval '1 month - 1 day')::integer)) as in2024 from calendar_value join col_matrix on col_matrix.id = $3 where calendar_value.id = $4"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "1981",
            "1982",
            "1",
            "1",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ lastDay: Temporal.PlainDate; in2023: Temporal.PlainDate; in2024: Temporal.PlainDate }>>>()
        expect(rows.map((row) => [row.lastDay.toString(), row.in2023.toString(), row.in2024.toString()])).toEqual([
            [expected.lastDay.toString(), expected.in2023.toString(), expected.in2024.toString()],
        ])
        ctx.mockNext([{ value: '2024-02-01' }])
        const failed = await failureOf(
            ctx.conn
                .selectFrom(tCalendarValue)
                .join(tColMatrixPlain)
                .on(tColMatrixPlain.id.equals(1))
                .where(tCalendarValue.id.equals(1))
                .select({ value: tCalendarValue.monthOf.toPlainDate({ day: ctx.conn.const(0, 'int').subtract(tColMatrixPlain.mInt) }) })
                .executeSelectMany(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select make_date(cast(extract(year from calendar_value.month_of) as integer), cast(extract(month from calendar_value.month_of) as integer), least(($1 - col_matrix.m_int), extract(day from make_date(cast(extract(year from calendar_value.month_of) as integer), cast(extract(month from calendar_value.month_of) as integer), 1) + interval '1 month - 1 day')::integer)) + (extract(day from make_date(2001, 2, case when ($2 - col_matrix.m_int) < 1 then 29 else 28 end))::integer - 28) as value from calendar_value join col_matrix on col_matrix.id = $3 where calendar_value.id = $4"`,
        )
        expect(failed).toBe(ctx.realDbEnabled)
    })

    test('the-years-and-months-from-a-month-of-a-year-to-another', async () => {
        // In years and months by default; rounded to the year, by the days of the months, as Temporal (since rounds
        // with the mode inverted, negated). PostgreSQL's interval gives the months as years and months: the months
        // are compared
        ctx.mockNext([
            { id: 1, until: 'P2Y6M', inMonths: 'P30M', sinceInYears: '-P2Y', byFive: 'P30M' },
            { id: 2, until: 'P26Y8M', inMonths: 'P320M', sinceInYears: '-P27Y', byFive: 'P320M' },
        ])
        const august2026 = Temporal.PlainYearMonth.from('2026-08')
        const rows = await ctx.conn
            .selectFrom(tCalendarValue)
            .where(tCalendarValue.id.lessOrEqual(2))
            .select({
                id: tCalendarValue.id,
                until: tCalendarValue.monthOf.until(august2026),
                inMonths: tCalendarValue.monthOf.until(august2026, { largestUnit: 'month' }),
                sinceInYears: tCalendarValue.monthOf.since(august2026, { smallestUnit: 'year', roundingMode: 'halfExpand' }),
                byFive: tCalendarValue.monthOf.until(august2026, { largestUnit: 'month', roundingIncrement: 5 }),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, make_interval(months => (cast(extract(year from $1::date) as integer) * 12 + cast(extract(month from $1::date) as integer) - (cast(extract(year from month_of) as integer) * 12 + cast(extract(month from month_of) as integer)))) as until, make_interval(months => (cast(extract(year from $2::date) as integer) * 12 + cast(extract(month from $2::date) as integer) - (cast(extract(year from month_of) as integer) * 12 + cast(extract(month from month_of) as integer)))) as "inMonths", tsq_duration_round(cast(extract(year from month_of) as integer), cast(extract(month from month_of) as integer), 1, 0, $3, $4, 1, 0, 'year', 'year', 1, 'halfExpand', -1) as "sinceInYears", make_interval(months => (((cast(extract(year from $5::date) as integer) * 12 + cast(extract(month from $5::date) as integer) - (cast(extract(year from month_of) as integer) * 12 + cast(extract(month from month_of) as integer))) / 5) * 5)) as "byFive" from calendar_value where id <= $6 order by id"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "2026-08-01",
            "2026-08-01",
            "2026",
            "8",
            "2026-08-01",
            "2",
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{ id: number; until: Temporal.Duration; inMonths: Temporal.Duration; sinceInYears: Temporal.Duration; byFive: Temporal.Duration }>
            >
        >()
        const months = (duration: Temporal.Duration) => duration.years * 12 + duration.months
        expect(rows.map((row) => [row.id, months(row.until), months(row.inMonths), months(row.sinceInYears), months(row.byFive)])).toEqual([
            [1, 30, 30, -24, 30],
            [2, 320, 320, -324, 320],
        ])
    })

    test('a-month-of-a-year-and-a-day-of-a-month-taken-to-a-date-or-to-other-fields', async () => {
        // The day is taken to the last one of the month, February 29 to the 28th in a year without it, as Temporal
        ctx.mockNext([
            { id: 1, lastDay: '2024-02-29', in2023: '2023-02-28', inApril: '1972-04-29', day30: '1972-02-29' },
            { id: 2, lastDay: '1999-12-31', in2023: '2023-12-31', inApril: '1972-04-30', day30: '1972-12-30' },
        ])
        const rows = await ctx.conn
            .selectFrom(tCalendarValue)
            .where(tCalendarValue.id.lessOrEqual(2))
            .select({
                id: tCalendarValue.id,
                lastDay: tCalendarValue.monthOf.toPlainDate({ day: 31 }),
                in2023: tCalendarValue.dayOf.toPlainDate({ year: 2023 }),
                inApril: tCalendarValue.dayOf.with({ month: 4 }),
                day30: tCalendarValue.dayOf.with({ day: 30 }),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, make_date(cast(extract(year from month_of) as integer), cast(extract(month from month_of) as integer), least(31, extract(day from make_date(cast(extract(year from month_of) as integer), cast(extract(month from month_of) as integer), 1) + interval '1 month - 1 day')::integer)) as "lastDay", make_date(2023, cast(extract(month from day_of) as integer), least(cast(extract(day from day_of) as integer), extract(day from make_date(2023, cast(extract(month from day_of) as integer), 1) + interval '1 month - 1 day')::integer)) as in2023, make_date(1972, 4, least(cast(extract(day from day_of) as integer), extract(day from make_date(1972, 4, 1) + interval '1 month - 1 day')::integer)) as "inApril", make_date(1972, cast(extract(month from day_of) as integer), least(30, extract(day from make_date(1972, cast(extract(month from day_of) as integer), 1) + interval '1 month - 1 day')::integer)) as day30 from calendar_value where id <= $1 order by id"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "2",
          ]
        `)
        assertType<
            Exact<
                typeof rows,
                Array<{ id: number; lastDay: Temporal.PlainDate; in2023: Temporal.PlainDate; inApril: Temporal.PlainMonthDay; day30: Temporal.PlainMonthDay }>
            >
        >()
        expect(rows.map((row) => [row.id, row.lastDay.toString(), row.in2023.toString(), row.inApril.toString(), row.day30.toString()])).toEqual([
            [1, '2024-02-29', '2023-02-28', '04-29', '02-29'],
            [2, '1999-12-31', '2023-12-31', '04-30', '12-30'],
        ])
    })
})
