// A DATETIMEOFFSET read and written as text, so the offset each value was written with is kept: tedious reads the
// column as a Date, which has no zone. The type adapter has the database give the column as the text of convert with
// the style 126 (transformProjection, in a column of the result and inside the JSON of an aggregated array) and
// converts the text sent with a cast to datetimeoffset (transformPlaceholder); the value in the application is that
// text. The style 126 writes the seven digits of the fraction of a second, and no fraction when it is zero. The column
// keeps its SQL everywhere else: the where and the order by compare the instants.
//
// Seed (flight_leg): 1 departs 2024-07-01 10:30:15.1234567 +09:00 and arrives 2024-07-01 07:45:00 +02:00; 2 departs at
// the same instant written with +00:00 (01:30:15.1234567 UTC), no arrival; 3 departs 2024-06-30 22:00:00 -05:00
// (03:00 UTC, after 1 and 2, but the smallest text), no arrival.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { DBConnection } from '../../domain/connection.js'
import { ctx } from './setup.js'
import {
    ComparableType,
    type DefaultTypeAdapter,
    type TypeAdapter,
    type TypeAdapterValueFromDBContext,
    type TypeAdapterValueToDBContext,
    type TypeAdapterPlaceholderContext,
    type TypeAdapterProjectionContext,
    Table,
} from '#ts-sql-query'

// The departures read as Temporal values without zone
const tFlightLegPlain = new (class TFlightLegPlain extends Table<DBConnection, 'TFlightLegPlain'> {
    id = this.primaryKey('id', 'int')
    departsAt = this.column('departs_at', 'plainDateTime')
    constructor() {
        super('flight_leg')
    }
})()

// The data types of the values of the user, each one a class of the family of its values
abstract class ZonedDateTimeType extends ComparableType<ZonedDateTime, 'ZonedDateTime'> {
    static override readonly type = 'ZonedDateTime'
}

// A date and time with the offset it was written with, as text, like '2024-07-01T10:30:15.1234567+09:00'
type ZonedDateTime = string

const zonedDateTimeAsText: TypeAdapter = {
    transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown {
        if (context.originalType.type === 'ZonedDateTime' && value !== null && value !== undefined) {
            if (typeof value === 'string') {
                return value
            }
            throw new Error('Cannot read a ' + typeof value + ' as a ZonedDateTime')
        }
        return next.transformValueFromDB(value, context)
    },
    transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown {
        if (context.originalType.type === 'ZonedDateTime') {
            return value
        }
        return next.transformValueToDB(value, context)
    },
    transformPlaceholder(placeholder: string, context: TypeAdapterPlaceholderContext, next: DefaultTypeAdapter): string {
        if (context.originalType.type === 'ZonedDateTime') {
            return 'cast(' + placeholder + ' as datetimeoffset)'
        }
        return next.transformPlaceholder(placeholder, context)
    },
    transformProjection(sql: string, context: TypeAdapterProjectionContext, next: DefaultTypeAdapter): string {
        if (context.originalType.type === 'ZonedDateTime') {
            context.comparison = 'none'
        }
        if (context.originalType.type === 'ZonedDateTime' && (context.output === 'resultColumn' || context.output === 'aggregatedArrayValue')) {
            return 'convert(nvarchar(40), ' + sql + ', 126)'
        }
        return next.transformProjection(sql, context)
    },
}

// The instant of a text read, to the millisecond
function instantOf(text: ZonedDateTime): number {
    return Date.parse(text.replace(/(\.\d{3})\d*/, '$1'))
}

const tFlightLeg = new (class TFlightLeg extends Table<DBConnection, 'TFlightLeg'> {
    id = this.primaryKey('id', 'int')
    departsAt = this.column('departs_at', ZonedDateTimeType, zonedDateTimeAsText)
    arrivesAt = this.optionalColumn('arrives_at', ZonedDateTimeType, zonedDateTimeAsText)
    constructor() {
        super('flight_leg')
    }
})()

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('select-reads-the-zone-of-each-value', async () => {
        const expected = [
            { id: 1, departsAt: '2024-07-01T10:30:15.1234567+09:00', arrivesAt: '2024-07-01T07:45:00+02:00' },
            { id: 2, departsAt: '2024-07-01T01:30:15.1234567+00:00' },
            { id: 3, departsAt: '2024-06-30T22:00:00-05:00' },
        ]
        ctx.mockNext(expected)

        const rows = await ctx.conn
            .selectFrom(tFlightLeg)
            .select({
                id: tFlightLeg.id,
                departsAt: tFlightLeg.departsAt,
                arrivesAt: tFlightLeg.arrivesAt,
            })
            .orderBy('id')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, convert(nvarchar(40), departs_at, 126) as departsAt, convert(nvarchar(40), arrives_at, 126) as arrivesAt from flight_leg order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, { id: number; departsAt: ZonedDateTime; arrivesAt?: ZonedDateTime }[]>>()
        expect(rows).toEqual(expected)
    })

    test('insert-writes-the-zone-of-the-value', async () => {
        const expected = { departsAt: '2024-07-01T10:30:15.1230000+09:00', arrivesAt: '2024-07-01T07:45:00.5000000+02:00' }
        ctx.mockNext(1)
        ctx.mockNext(expected)

        await ctx.withRollback(async () => {
            const inserted = await ctx.conn
                .insertInto(tFlightLeg)
                .set({
                    id: 10,
                    departsAt: '2024-07-01T10:30:15.123+09:00',
                    arrivesAt: '2024-07-01T07:45:00.5+02:00',
                })
                .executeInsert()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"insert into flight_leg (id, departs_at, arrives_at) values (@0, cast(@1 as datetimeoffset), cast(@2 as datetimeoffset))"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                10,
                "2024-07-01T10:30:15.123+09:00",
                "2024-07-01T07:45:00.5+02:00",
              ]
            `)
            expect(inserted).toBe(1)

            const row = await ctx.conn
                .selectFrom(tFlightLeg)
                .where(tFlightLeg.id.equals(10))
                .select({
                    departsAt: tFlightLeg.departsAt,
                    arrivesAt: tFlightLeg.arrivesAt,
                })
                .executeSelectOne()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"select convert(nvarchar(40), departs_at, 126) as departsAt, convert(nvarchar(40), arrives_at, 126) as arrivesAt from flight_leg where id = @0"`,
            )
            assertType<Exact<typeof row, { departsAt: ZonedDateTime; arrivesAt?: ZonedDateTime }>>()
            expect(row).toEqual(expected)
        })
    })

    test('insert-returning-gives-the-zone-of-the-value', async () => {
        const expected = { id: 11, departsAt: '2024-01-14T19:30:15.1230000+09:00', arrivesAt: '2024-01-14T12:30:00+01:00' }
        ctx.mockNext(expected)

        await ctx.withRollback(async () => {
            const row = await ctx.conn
                .insertInto(tFlightLeg)
                .set({
                    id: 11,
                    departsAt: '2024-01-14T19:30:15.123+09:00',
                    arrivesAt: '2024-01-14T12:30:00+01:00',
                })
                .returning({
                    id: tFlightLeg.id,
                    departsAt: tFlightLeg.departsAt,
                    arrivesAt: tFlightLeg.arrivesAt,
                })
                .executeInsertOne()
            expect(ctx.lastSql).toMatchInlineSnapshot(
                `"insert into flight_leg (id, departs_at, arrives_at) output inserted.id as id, convert(nvarchar(40), inserted.departs_at, 126) as departsAt, convert(nvarchar(40), inserted.arrives_at, 126) as arrivesAt values (@0, cast(@1 as datetimeoffset), cast(@2 as datetimeoffset))"`,
            )
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                11,
                "2024-01-14T19:30:15.123+09:00",
                "2024-01-14T12:30:00+01:00",
              ]
            `)
            assertType<Exact<typeof row, { id: number; departsAt: ZonedDateTime; arrivesAt?: ZonedDateTime }>>()
            expect(row).toEqual(expected)
        })
    })

    test('aggregate-as-array-keeps-the-zone-of-each-value', async () => {
        const expected = [
            { id: 1, departsAt: '2024-07-01T10:30:15.1234567+09:00', arrivesAt: '2024-07-01T07:45:00+02:00' },
            { id: 2, departsAt: '2024-07-01T01:30:15.1234567+00:00' },
        ]
        ctx.mockNext({ legs: JSON.stringify([{ ...expected[0] }, { ...expected[1], arrivesAt: null }]) })

        const row = await ctx.conn
            .selectFrom(tFlightLeg)
            .where(tFlightLeg.id.in([1, 2]))
            .select({
                legs: ctx.conn.aggregateAsArray({
                    id: tFlightLeg.id,
                    departsAt: tFlightLeg.departsAt,
                    arrivesAt: tFlightLeg.arrivesAt,
                }),
            })
            .executeSelectOne()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select concat('[', string_agg(concat('{', '"id": ', convert(nvarchar(41), id), ', "departsAt": ', '"' + string_escape(convert(nvarchar(max), convert(nvarchar(40), departs_at, 126)), 'json') + '"', ', "arrivesAt": ', isnull('"' + string_escape(convert(nvarchar(max), convert(nvarchar(40), arrives_at, 126)), 'json') + '"', 'null'), '}'), ','), ']') as legs from flight_leg where id in (@0, @1)"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
          ]
        `)
        assertType<Exact<typeof row, { legs: { id: number; departsAt: ZonedDateTime; arrivesAt?: ZonedDateTime }[] }>>()
        // The aggregate without an order by gives the values in no fixed order
        expect([...row.legs].sort((a, b) => a.id - b.id)).toEqual(expected)
    })

    test('update-writes-the-zone-of-a-value-and-of-another-column', async () => {
        // ends up with the arrival the departure had before the update, with its offset -05:00
        const expected = { departsAt: '2024-07-01T08:00:00.5000000+05:30', arrivesAt: '2024-06-30T22:00:00-05:00' }
        ctx.mockNext(1)
        ctx.mockNext(expected)

        await ctx.withRollback(async () => {
            const updated = await ctx.conn
                .update(tFlightLeg)
                .set({
                    arrivesAt: tFlightLeg.departsAt,
                    departsAt: '2024-07-01T08:00:00.5+05:30',
                })
                .where(tFlightLeg.id.equals(3))
                .executeUpdate()
            expect(ctx.lastSql).toMatchInlineSnapshot(`"update flight_leg set arrives_at = departs_at, departs_at = cast(@0 as datetimeoffset) where id = @1"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "2024-07-01T08:00:00.5+05:30",
                3,
              ]
            `)
            expect(updated).toBe(1)

            const row = await ctx.conn
                .selectFrom(tFlightLeg)
                .where(tFlightLeg.id.equals(3))
                .select({
                    departsAt: tFlightLeg.departsAt,
                    arrivesAt: tFlightLeg.arrivesAt,
                })
                .executeSelectOne()
            assertType<Exact<typeof row, { departsAt: ZonedDateTime; arrivesAt?: ZonedDateTime }>>()
            expect(row).toEqual(expected)
        })
    })

    test('where-equals-compares-the-instant', async () => {
        // 1 (+09:00) and 2 (+00:00) depart at 01:30:15.1234567 UTC, the same instant whichever offset the value is written with
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)
        ctx.mockNext(expected)

        const withOffset = await ctx.conn
            .selectFrom(tFlightLeg)
            .where(tFlightLeg.departsAt.equals('2024-07-01T01:30:15.1234567+00:00'))
            .select({ id: tFlightLeg.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from flight_leg where departs_at = cast(@0 as datetimeoffset) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "2024-07-01T01:30:15.1234567+00:00",
          ]
        `)
        assertType<Exact<typeof withOffset, { id: number }[]>>()
        expect(withOffset).toEqual(expected)

        const withOtherOffset = await ctx.conn
            .selectFrom(tFlightLeg)
            .where(tFlightLeg.departsAt.equals('2024-07-01T10:30:15.1234567+09:00'))
            .select({ id: tFlightLeg.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "2024-07-01T10:30:15.1234567+09:00",
          ]
        `)
        expect(withOtherOffset).toEqual(expected)
    })

    test('where-less-than-compares-the-instant', async () => {
        // 3 departs at 03:00 UTC, after 02:00 UTC, although its text 2024-06-30T22:00 is the smallest
        const expected = [{ id: 1 }, { id: 2 }]
        ctx.mockNext(expected)

        const rows = await ctx.conn
            .selectFrom(tFlightLeg)
            .where(tFlightLeg.departsAt.lessThan('2024-07-01T02:00:00+00:00'))
            .select({ id: tFlightLeg.id })
            .orderBy('id')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from flight_leg where departs_at < cast(@0 as datetimeoffset) order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "2024-07-01T02:00:00+00:00",
          ]
        `)
        assertType<Exact<typeof rows, { id: number }[]>>()
        expect(rows).toEqual(expected)
    })

    test('order-by-the-column-orders-by-the-instant', async () => {
        // By the text, 3 (2024-06-30T22:00-05:00) would come first and 1 (2024-07-01T10:30+09:00) last
        const expected = [
            { id: 1, departsAt: '2024-07-01T10:30:15.1234567+09:00' },
            { id: 2, departsAt: '2024-07-01T01:30:15.1234567+00:00' },
            { id: 3, departsAt: '2024-06-30T22:00:00-05:00' },
        ]
        ctx.mockNext(expected)

        const rows = await ctx.conn
            .selectFrom(tFlightLeg)
            .select({
                id: tFlightLeg.id,
                departsAt: tFlightLeg.departsAt,
            })
            .orderBy('departsAt')
            .orderBy('id')
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, convert(nvarchar(40), departs_at, 126) as departsAt from flight_leg order by flight_leg.departs_at, id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, { id: number; departsAt: ZonedDateTime }[]>>()
        expect(rows).toEqual(expected)
    })

    test('union-compares-the-instant', async () => {
        // 1 and 2 depart at the same instant, written with +09:00 and +00:00: the union compares the instants and keeps
        // one row, whichever of the two texts
        ctx.mockNext(['2024-07-01T10:30:15.1234567+09:00'])
        const departures = await ctx.conn
            .selectFrom(tFlightLeg)
            .where(tFlightLeg.id.equals(1))
            .selectOneColumn(tFlightLeg.departsAt)
            .union(ctx.conn.selectFrom(tFlightLeg).where(tFlightLeg.id.equals(2)).selectOneColumn(tFlightLeg.departsAt))
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select convert(nvarchar(40), _sorted_1_.result, 126) as result from (select departs_at as result from flight_leg where id = @0 union select departs_at as result from flight_leg where id = @1) as _sorted_1_"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
          ]
        `)
        assertType<Exact<typeof departures, ZonedDateTime[]>>()
        expect(departures.map(instantOf)).toEqual([Date.UTC(2024, 6, 1, 1, 30, 15, 123)])
    })

    test('distinct-compares-the-instant', async () => {
        ctx.mockNext(['2024-07-01T10:30:15.1234567+09:00'])
        const departures = await ctx.conn
            .selectDistinctFrom(tFlightLeg)
            .where(tFlightLeg.id.in([1, 2]))
            .selectOneColumn(tFlightLeg.departsAt)
            .executeSelectMany()

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select convert(nvarchar(40), _sorted_1_.result, 126) as result from (select distinct departs_at as result from flight_leg where id in (@0, @1)) as _sorted_1_"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            2,
          ]
        `)
        assertType<Exact<typeof departures, ZonedDateTime[]>>()
        expect(departures.map(instantOf)).toEqual([Date.UTC(2024, 6, 1, 1, 30, 15, 123)])
    })

    test('a-datetimeoffset-read-as-a-plain-date-time-is-in-utc', async () => {
        // Flight 3 departs 2024-06-30 22:00 -05:00, 2024-07-01 03:00 UTC: its date, its time and its parts are the ones
        // of UTC, as tedious delivers its instant
        ctx.mockNext([{ departsAt: '2024-07-01T03:00:00.0000000', day: '2024-07-01', time: '03:00:00', hour: 3 }])
        const rows = await ctx.conn
            .selectFrom(tFlightLegPlain)
            .where(tFlightLegPlain.id.equals(3))
            .select({
                departsAt: tFlightLegPlain.departsAt,
                day: tFlightLegPlain.departsAt.toPlainDate(),
                time: tFlightLegPlain.departsAt.toPlainTime(),
                hour: tFlightLegPlain.departsAt.hour(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select departs_at as departsAt, cast(switchoffset(departs_at, '+00:00') as date) as day, cast(switchoffset(departs_at, '+00:00') as time) as time, datepart(hour, switchoffset(departs_at, '+00:00')) as hour from flight_leg where id = @0"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
          ]
        `)
        expect(rows.map((row) => [row.departsAt.toString(), row.day.toString(), row.time.toString(), row.hour])).toEqual([
            ['2024-07-01T03:00:00', '2024-07-01', '03:00:00', 3],
        ])
    })

    test('a-datetimeoffset-read-as-a-plain-date-time-computes-in-utc', async () => {
        // Flight 3 departs 2024-06-30 22:00 -05:00, read as 2024-07-01T03:00:00: its difference with another date and
        // time, with and without the functions of the library, and its rounding, are the ones of that value
        const query = (connection: typeof ctx.conn) =>
            connection
                .selectFrom(tFlightLegPlain)
                .where(tFlightLegPlain.id.equals(3))
                .select({
                    departsAt: tFlightLegPlain.departsAt,
                    since: tFlightLegPlain.departsAt.since(Temporal.PlainDateTime.from('2024-07-01T00:00'), {
                        largestUnit: 'month',
                        smallestUnit: 'nanosecond',
                    }),
                    hours: tFlightLegPlain.departsAt.until(Temporal.PlainDateTime.from('2024-07-02T00:00')),
                    rounded: tFlightLegPlain.departsAt.round({ smallestUnit: 'hour', roundingIncrement: 6 }),
                })
                .executeSelectMany()
        ctx.mockNext([{ departsAt: '2024-07-01T03:00:00.0000000', since: 'PT3H', hours: 'PT21H', rounded: '2024-07-01T06:00:00.0000000' }])
        const withFunctions = await query(ctx.withLibraryFunctions())
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select departs_at as departsAt, dbo.tsq_duration_round_of(switchoffset(departs_at, '+00:00'), @0, 'month', 'nanosecond', 1, 'trunc', -1) as since, dbo.tsq_duration_text(0, 0, 0, 0, 0, 0, cast(dbo.tsq_ticks_between(switchoffset(departs_at, '+00:00'), @1) as decimal(38)) * 100, 'day') as hours, dbo.tsq_datetime_round(switchoffset(departs_at, '+00:00'), 216000000000, 'halfExpand') as rounded from flight_leg where id = @2"`,
        )
        ctx.mockNext([{ departsAt: '2024-07-01T03:00:00.0000000', since: 'PT3H', hours: 'PT21H', rounded: '2024-07-01T06:00:00.0000000' }])
        const withoutFunctions = await query(ctx.conn)
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select departs_at as departsAt, dbo.tsq_duration_round(datepart(year, switchoffset(departs_at, '+00:00')), datepart(month, switchoffset(departs_at, '+00:00')), datepart(day, switchoffset(departs_at, '+00:00')), datediff_big(nanosecond, cast('00:00' as time), cast(switchoffset(departs_at, '+00:00') as time)), @0, @1, @2, @3, 'month', 'nanosecond', 1, 'trunc', -1) as since, dbo.tsq_duration_text(0, 0, 0, 0, 0, 0, cast((datediff(day, cast(switchoffset(departs_at, '+00:00') as date), cast(@4 as date)) * cast(864000000000 as bigint) + (datediff_big(nanosecond, cast(switchoffset(departs_at, '+00:00') as time), cast(@4 as time)) / 100)) as decimal(38)) * 100, 'day') as hours, dateadd(nanosecond, ((2 * (datediff_big(nanosecond, cast('00:00' as time), cast(switchoffset(departs_at, '+00:00') as time)) / 100) + cast(216000000000 as bigint)) / cast(432000000000 as bigint) * cast(216000000000 as bigint)) % 10000000 * 100, dateadd(second, ((2 * (datediff_big(nanosecond, cast('00:00' as time), cast(switchoffset(departs_at, '+00:00') as time)) / 100) + cast(216000000000 as bigint)) / cast(432000000000 as bigint) * cast(216000000000 as bigint)) / 10000000, cast(cast(switchoffset(departs_at, '+00:00') as date) as datetime2))) as rounded from flight_leg where id = @5"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "2024",
            "7",
            "1",
            "0",
            "2024-07-02T00:00:00",
            "3",
          ]
        `)
        const read = (row: (typeof withFunctions)[number]) => [row.departsAt.toString(), row.since.toString(), row.hours.toString(), row.rounded.toString()]
        const departsAt = Temporal.PlainDateTime.from('2024-07-01T03:00:00')
        const expected = [
            departsAt.toString(),
            departsAt.since(Temporal.PlainDateTime.from('2024-07-01T00:00'), { largestUnit: 'month', smallestUnit: 'nanosecond' }).toString(),
            departsAt.until(Temporal.PlainDateTime.from('2024-07-02T00:00')).toString(),
            departsAt.round({ smallestUnit: 'hour', roundingIncrement: 6 }).toString(),
        ]
        expect(withFunctions.map(read)).toEqual([expected])
        expect(withoutFunctions.map(read)).toEqual([expected])
    })
})
