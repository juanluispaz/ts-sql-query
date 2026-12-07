// The methods of an instant (Temporal.Instant): its epoch in milliseconds and nanoseconds, and its date and time in the
// zone of the database (UTC); and a plainDateTime as an instant. instant_value row 1 is 2024-01-14T09:15:30.123456Z,
// written with the offset +09:00 where the column keeps one, and row 2 is 1969-07-20T20:17:40Z; col_matrix row 1 has
// the date and time 2024-01-14 12:30:00. Every value expected is the one Temporal gives.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tColMatrixPlain, tInstantValue } from '../../domain/connection.js'
import { ctx } from './setup.js'

const deployed = Temporal.Instant.from('2024-01-14T09:15:30.123456Z')
const landed = Temporal.Instant.from('1969-07-20T20:17:40Z')

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('the-epoch-of-an-instant', async () => {
        ctx.mockNext([
            { id: 1, milliseconds: 1705223730123, nanoseconds: '1705223730123456000', wallNanoseconds: '1705223730123456000' },
            { id: 2, milliseconds: -14182940000, nanoseconds: '-14182940000000000', wallNanoseconds: '-14182940000000000' },
        ])
        const rows = await ctx.conn
            .selectFrom(tInstantValue)
            .select({
                id: tInstantValue.id,
                milliseconds: tInstantValue.instantAt.epochMilliseconds(),
                nanoseconds: tInstantValue.instantAt.epochNanoseconds(),
                wallNanoseconds: tInstantValue.wallAt.epochNanoseconds(),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, datediff_big(millisecond, '1970-01-01 00:00:00', instant_at) as milliseconds, datediff_big(microsecond, '1970-01-01 00:00:00', instant_at) * 1000 + datepart(nanosecond, instant_at) % 1000 as nanoseconds, datediff_big(microsecond, '1970-01-01 00:00:00', wall_at) * 1000 + datepart(nanosecond, wall_at) % 1000 as wallNanoseconds from instant_value order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof rows, Array<{ id: number; milliseconds: number; nanoseconds: bigint; wallNanoseconds?: bigint }>>>()
        expect(rows).toEqual([
            { id: 1, milliseconds: deployed.epochMilliseconds, nanoseconds: deployed.epochNanoseconds, wallNanoseconds: deployed.epochNanoseconds },
            { id: 2, milliseconds: landed.epochMilliseconds, nanoseconds: landed.epochNanoseconds, wallNanoseconds: landed.epochNanoseconds },
        ])
    })

    test('the-epoch-of-an-instant-before-1970-is-rounded-down', async () => {
        // Temporal rounds the milliseconds down, also before 1970: -0.5 milliseconds are -1
        const instant = Temporal.Instant.from('1969-12-31T23:59:59.9995Z')
        ctx.mockNext({ milliseconds: -1, nanoseconds: '-500000' })
        const row = await ctx.conn
            .selectFromNoTable()
            .select({
                milliseconds: ctx.conn.const(instant, 'instant').epochMilliseconds(),
                nanoseconds: ctx.conn.const(instant, 'instant').epochNanoseconds(),
            })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select datediff_big(millisecond, '1970-01-01 00:00:00', @0) as milliseconds, datediff_big(microsecond, '1970-01-01 00:00:00', @1) * 1000 + datepart(nanosecond, @1) % 1000 as nanoseconds"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "1969-12-31T23:59:59.9995Z",
            "1969-12-31T23:59:59.9995Z",
          ]
        `)
        expect(row).toEqual({ milliseconds: instant.epochMilliseconds, nanoseconds: instant.epochNanoseconds })
    })

    // NOT-SUPPORTED: SQL Server gives the nanoseconds as a bigint: after 2262 they don't fit (arithmetic overflow)
    /*
    test('the-nanoseconds-of-an-instant-after-2262', async () => {
        // More nanoseconds than a 64-bit integer holds
        const instant = Temporal.Instant.from('2300-01-01T00:00:00.000001Z')
        ctx.mockNext({ nanoseconds: '10413792000000001000' })
        const row = await ctx.conn.selectFromNoTable()
            .select({ nanoseconds: ctx.conn.const(instant, 'instant').epochNanoseconds() })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select datediff_big(microsecond, '1970-01-01 00:00:00', @0) * 1000 + datepart(nanosecond, @0) % 1000 as nanoseconds"`)
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "2300-01-01T00:00:00.000001Z",
          ]
        `)
        expect(row.nanoseconds).toBe(instant.epochNanoseconds)
        expect(row.nanoseconds > 9223372036854775807n).toBe(true)
    })
    */

    test('an-instant-of-its-epoch', async () => {
        // The milliseconds and the nanoseconds of each instant since 1970-01-01T00:00Z, and the instant of them; a number
        // given is the instant sent
        ctx.mockNext([
            { id: 1, fromMilliseconds: '2024-01-14 09:15:30.123', fromNanoseconds: '2024-01-14 09:15:30.123456', given: '2024-01-14T09:15:30.123Z' },
            { id: 2, fromMilliseconds: '1969-07-20 20:17:40', fromNanoseconds: '1969-07-20 20:17:40', given: '2024-01-14T09:15:30.123Z' },
        ])
        const rows = await ctx.conn
            .selectFrom(tInstantValue)
            .select({
                id: tInstantValue.id,
                fromMilliseconds: ctx.conn.instantFromEpochMilliseconds(tInstantValue.instantAt.epochMilliseconds()),
                fromNanoseconds: ctx.conn.instantFromEpochNanoseconds(tInstantValue.instantAt.epochNanoseconds()),
                given: ctx.conn.instantFromEpochMilliseconds(1705223730123),
            })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, dateadd(nanosecond, (((cast(datediff_big(millisecond, '1970-01-01 00:00:00', instant_at) as bigint) % 86400000 + 86400000) % 86400000) * 1000000) % 1000000000, dateadd(second, (((cast(datediff_big(millisecond, '1970-01-01 00:00:00', instant_at) as bigint) % 86400000 + 86400000) % 86400000) * 1000000) / 1000000000, cast(dateadd(day, (cast(datediff_big(millisecond, '1970-01-01 00:00:00', instant_at) as bigint) - ((cast(datediff_big(millisecond, '1970-01-01 00:00:00', instant_at) as bigint) % 86400000 + 86400000) % 86400000)) / 86400000, cast('1970-01-01' as date)) as datetime2))) as fromMilliseconds, dateadd(nanosecond, ((((datediff_big(microsecond, '1970-01-01 00:00:00', instant_at) * 1000 + datepart(nanosecond, instant_at) % 1000) % cast(86400000000000 as bigint) + cast(86400000000000 as bigint)) % cast(86400000000000 as bigint))) % 1000000000, dateadd(second, ((((datediff_big(microsecond, '1970-01-01 00:00:00', instant_at) * 1000 + datepart(nanosecond, instant_at) % 1000) % cast(86400000000000 as bigint) + cast(86400000000000 as bigint)) % cast(86400000000000 as bigint))) / 1000000000, cast(dateadd(day, ((datediff_big(microsecond, '1970-01-01 00:00:00', instant_at) * 1000 + datepart(nanosecond, instant_at) % 1000) - (((datediff_big(microsecond, '1970-01-01 00:00:00', instant_at) * 1000 + datepart(nanosecond, instant_at) % 1000) % cast(86400000000000 as bigint) + cast(86400000000000 as bigint)) % cast(86400000000000 as bigint))) / cast(86400000000000 as bigint), cast('1970-01-01' as date)) as datetime2))) as fromNanoseconds, @0 as given from instant_value order by id"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "2024-01-14T09:15:30.123Z",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; fromMilliseconds: Temporal.Instant; fromNanoseconds: Temporal.Instant; given: Temporal.Instant }>>>()
        expect(rows.map((row) => [row.id, row.fromMilliseconds.toString(), row.fromNanoseconds.toString(), row.given.toString()])).toEqual(
            [deployed, landed].map((instant, i) => [
                i + 1,
                Temporal.Instant.fromEpochMilliseconds(instant.epochMilliseconds).toString(),
                Temporal.Instant.fromEpochNanoseconds(instant.epochNanoseconds).toString(),
                Temporal.Instant.fromEpochMilliseconds(1705223730123).toString(),
            ]),
        )
    })

    test('an-instant-of-its-epoch-before-1970-and-of-a-value', async () => {
        // One millisecond before 1970, a day before it and a nanosecond after it: the whole days rounded down
        ctx.mockNext({ millisecondBefore: '1969-12-31 23:59:59.999', dayBefore: '1969-12-31 00:00:00', nanosecondAfter: '1970-01-01 00:00:00.000001' })
        const row = await ctx.conn
            .selectFromNoTable()
            .select({
                millisecondBefore: ctx.conn.instantFromEpochMilliseconds(ctx.conn.const(-1n, 'bigint')),
                dayBefore: ctx.conn.instantFromEpochMilliseconds(ctx.conn.const(-86400000n, 'bigint')),
                nanosecondAfter: ctx.conn.instantFromEpochNanoseconds(ctx.conn.const(1000n, 'bigint')),
            })
            .executeSelectOne()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select dateadd(nanosecond, (((@0 % 86400000 + 86400000) % 86400000) * 1000000) % 1000000000, dateadd(second, (((@0 % 86400000 + 86400000) % 86400000) * 1000000) / 1000000000, cast(dateadd(day, (@0 - ((@0 % 86400000 + 86400000) % 86400000)) / 86400000, cast('1970-01-01' as date)) as datetime2))) as millisecondBefore, dateadd(nanosecond, (((@1 % 86400000 + 86400000) % 86400000) * 1000000) % 1000000000, dateadd(second, (((@1 % 86400000 + 86400000) % 86400000) * 1000000) / 1000000000, cast(dateadd(day, (@1 - ((@1 % 86400000 + 86400000) % 86400000)) / 86400000, cast('1970-01-01' as date)) as datetime2))) as dayBefore, dateadd(nanosecond, (((@2 % cast(86400000000000 as bigint) + cast(86400000000000 as bigint)) % cast(86400000000000 as bigint))) % 1000000000, dateadd(second, (((@2 % cast(86400000000000 as bigint) + cast(86400000000000 as bigint)) % cast(86400000000000 as bigint))) / 1000000000, cast(dateadd(day, (@2 - ((@2 % cast(86400000000000 as bigint) + cast(86400000000000 as bigint)) % cast(86400000000000 as bigint))) / cast(86400000000000 as bigint), cast('1970-01-01' as date)) as datetime2))) as nanosecondAfter"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "-1",
            "-86400000",
            "1000",
          ]
        `)
        expect([row.millisecondBefore.toString(), row.dayBefore.toString(), row.nanosecondAfter.toString()]).toEqual([
            Temporal.Instant.fromEpochMilliseconds(-1).toString(),
            Temporal.Instant.fromEpochMilliseconds(-86400000).toString(),
            Temporal.Instant.fromEpochNanoseconds(1000n).toString(),
        ])
    })

    test('an-instant-as-a-date-and-time-of-the-database', async () => {
        ctx.mockNext([{ moment: '2024-01-14 09:15:30.123456', day: '2024-01-14', time: '09:15:30.123456', hour: 9 }])
        const rows = await ctx.conn
            .selectFrom(tInstantValue)
            .where(tInstantValue.instantAt.toPlainDate().equals(Temporal.PlainDate.from('2024-01-14')))
            .select({
                moment: tInstantValue.instantAt.toPlainDateTime(),
                day: tInstantValue.instantAt.toPlainDate(),
                time: tInstantValue.instantAt.toPlainTime(),
                hour: tInstantValue.instantAt.toPlainDateTime().hour(),
            })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select cast(switchoffset(instant_at, '+00:00') as datetime2) as moment, cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as date) as day, cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as time) as time, datepart(hour, cast(switchoffset(instant_at, '+00:00') as datetime2)) as hour from instant_value where cast(cast(switchoffset(instant_at, '+00:00') as datetime2) as date) = @0"`,
        )
        expect(ctx.lastParams.map(String)).toMatchInlineSnapshot(`
          [
            "2024-01-14",
          ]
        `)
        assertType<Exact<typeof rows, Array<{ moment: Temporal.PlainDateTime; day: Temporal.PlainDate; time: Temporal.PlainTime; hour: number }>>>()
        const inUtc = deployed.toZonedDateTimeISO('UTC')
        expect(rows.map((row) => [row.moment.toString(), row.day.toString(), row.time.toString(), row.hour])).toEqual([
            [inUtc.toPlainDateTime().toString(), inUtc.toPlainDate().toString(), inUtc.toPlainTime().toString(), inUtc.hour],
        ])
    })

    test('a-date-and-time-as-an-instant', async () => {
        ctx.mockNext([{ id: 1, at: '2024-01-14 12:30:00' }])
        const rows = await ctx.conn
            .selectFrom(tColMatrixPlain)
            .where(tColMatrixPlain.id.equals(1))
            .select({ id: tColMatrixPlain.id, at: tColMatrixPlain.mDatetime.toInstant() })
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, m_datetime as at from col_matrix where id = @0"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof rows, Array<{ id: number; at: Temporal.Instant }>>>()
        expect(rows.map((row) => [row.id, row.at.toString()])).toEqual([
            [1, Temporal.PlainDateTime.from('2024-01-14T12:30:00').toZonedDateTime('UTC').toInstant().toString()],
        ])
    })

    test('an-instant-and-its-date-and-time-are-the-same-moment', async () => {
        // The wall clock of the instant, as an instant again, is the instant
        ctx.mockNext([{ id: 1 }, { id: 2 }])
        const rows = await ctx.conn
            .selectFrom(tInstantValue)
            .where(tInstantValue.instantAt.toPlainDateTime().toInstant().equals(tInstantValue.instantAt))
            .where(tInstantValue.instantAt.equals(tInstantValue.wallAt.toPlainDateTime().toInstant()))
            .select({ id: tInstantValue.id })
            .orderBy('id')
            .executeSelectMany()
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id from instant_value where cast(switchoffset(instant_at, '+00:00') as datetime2) = instant_at and instant_at = cast(switchoffset(wall_at, '+00:00') as datetime2) order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        expect(rows).toEqual([{ id: 1 }, { id: 2 }])
    })
})
