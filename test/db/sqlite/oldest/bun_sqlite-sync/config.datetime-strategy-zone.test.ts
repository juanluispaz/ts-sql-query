// The strategy of dates decides the zone of what the date functions compute: the wall clock of the application for a
// localdate strategy, UTC for the rest; and an instant is the same in all of them. The suite pins UTC, so here the SQL
// is compared; what it gives in other zones is proved in test/environments/sqlite/ApplicationTimeZone.test.ts, which
// starts a process in each zone.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import type { DBConnection } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '#ts-sql-query'

// 2024-01-15T10:30:45.123Z
const REF = new Date(Date.UTC(2024, 0, 15, 10, 30, 45, 123))
const REF_INSTANT = Temporal.Instant.fromEpochMilliseconds(REF.getTime())

function dateFunctions(conn: DBConnection): string {
    const dateTime = conn.const(REF, 'localDateTime')
    const time = conn.const(REF, 'localTime')
    const date = conn.const(REF, 'localDate')
    return conn
        .selectFromNoTable()
        .select({
            time: dateTime.getTime(),
            fullYear: dateTime.getFullYear(),
            day: dateTime.getDay(),
            hours: dateTime.getHours(),
            timeHours: time.getHours(),
            timeMinutes: time.getMinutes(),
            dateDate: date.getDate(),
            today: conn.currentDate(),
        })
        .query()
}

function instantFunctions(conn: DBConnection): string {
    const instant = conn.const(REF_INSTANT, 'instant')
    return conn
        .selectFromNoTable()
        .select({
            epochMilliseconds: instant.epochMilliseconds(),
            epochNanoseconds: instant.epochNanoseconds(),
            currentEpoch: conn.currentInstant().epochMilliseconds(),
            plusTwoHours: instant.add({ hours: 2 }),
            rounded: instant.round('hour'),
            ofEpoch: conn.instantFromEpochMilliseconds(conn.const(1705314645123, 'int')),
            plainDateTime: instant.toPlainDateTime(),
            zonedToInstant: conn.const(REF_INSTANT.toZonedDateTimeISO('Asia/Tokyo'), 'zonedDateTime').toInstant(),
        })
        .query()
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('date functions with localdate seconds as text', () => {
        expect(dateFunctions(ctx.withDateTimeFormat('localdate seconds as text'))).toMatchInlineSnapshot(
            `"select round((julianday(?1, 'utc') - 2440587.5) * 86400000.0) as time, cast(strftime('%Y', ?2) as integer) as fullYear, cast(strftime('%w',?3) as integer) as day, cast(strftime('%H', ?4) as integer) as hours, cast(strftime('%H', ?5) as integer) as timeHours, cast(strftime('%M', ?6) as integer) as timeMinutes, cast(strftime('%d', ?7) as integer) as dateDate, date('now', 'localtime') as today"`,
        )
    })

    test('date functions with localdate milliseconds as text', () => {
        expect(dateFunctions(ctx.withDateTimeFormat('localdate milliseconds as text'))).toMatchInlineSnapshot(
            `"select round((julianday(?1, 'utc') - 2440587.5) * 86400000.0) as time, cast(strftime('%Y', ?2) as integer) as fullYear, cast(strftime('%w',?3) as integer) as day, cast(strftime('%H', ?4) as integer) as hours, cast(strftime('%H', ?5) as integer) as timeHours, cast(strftime('%M', ?6) as integer) as timeMinutes, cast(strftime('%d', ?7) as integer) as dateDate, date('now', 'localtime') as today"`,
        )
    })

    test('date functions with localdate seconds as text using T separator', () => {
        expect(dateFunctions(ctx.withDateTimeFormat('localdate seconds as text using T separator'))).toMatchInlineSnapshot(
            `"select round((julianday(?1, 'utc') - 2440587.5) * 86400000.0) as time, cast(strftime('%Y', ?2) as integer) as fullYear, cast(strftime('%w',?3) as integer) as day, cast(strftime('%H', ?4) as integer) as hours, cast(strftime('%H', ?5) as integer) as timeHours, cast(strftime('%M', ?6) as integer) as timeMinutes, cast(strftime('%d', ?7) as integer) as dateDate, date('now', 'localtime') as today"`,
        )
    })

    test('date functions with localdate milliseconds as text using T separator', () => {
        expect(dateFunctions(ctx.withDateTimeFormat('localdate milliseconds as text using T separator'))).toMatchInlineSnapshot(
            `"select round((julianday(?1, 'utc') - 2440587.5) * 86400000.0) as time, cast(strftime('%Y', ?2) as integer) as fullYear, cast(strftime('%w',?3) as integer) as day, cast(strftime('%H', ?4) as integer) as hours, cast(strftime('%H', ?5) as integer) as timeHours, cast(strftime('%M', ?6) as integer) as timeMinutes, cast(strftime('%d', ?7) as integer) as dateDate, date('now', 'localtime') as today"`,
        )
    })

    test('date functions with UTC seconds as text', () => {
        expect(dateFunctions(ctx.withDateTimeFormat('UTC seconds as text'))).toMatchInlineSnapshot(
            `"select round((julianday(?1) - 2440587.5) * 86400000.0) as time, cast(strftime('%Y', ?2) as integer) as fullYear, cast(strftime('%w',?3) as integer) as day, cast(strftime('%H', ?4) as integer) as hours, cast(strftime('%H', ?5) as integer) as timeHours, cast(strftime('%M', ?6) as integer) as timeMinutes, cast(strftime('%d', ?7) as integer) as dateDate, date('now') as today"`,
        )
    })

    test('date functions with UTC milliseconds as text', () => {
        expect(dateFunctions(ctx.withDateTimeFormat('UTC milliseconds as text'))).toMatchInlineSnapshot(
            `"select round((julianday(?1) - 2440587.5) * 86400000.0) as time, cast(strftime('%Y', ?2) as integer) as fullYear, cast(strftime('%w',?3) as integer) as day, cast(strftime('%H', ?4) as integer) as hours, cast(strftime('%H', ?5) as integer) as timeHours, cast(strftime('%M', ?6) as integer) as timeMinutes, cast(strftime('%d', ?7) as integer) as dateDate, date('now') as today"`,
        )
    })

    test('date functions with UTC seconds as text using T separator', () => {
        expect(dateFunctions(ctx.withDateTimeFormat('UTC seconds as text using T separator'))).toMatchInlineSnapshot(
            `"select round((julianday(?1) - 2440587.5) * 86400000.0) as time, cast(strftime('%Y', ?2) as integer) as fullYear, cast(strftime('%w',?3) as integer) as day, cast(strftime('%H', ?4) as integer) as hours, cast(strftime('%H', ?5) as integer) as timeHours, cast(strftime('%M', ?6) as integer) as timeMinutes, cast(strftime('%d', ?7) as integer) as dateDate, date('now') as today"`,
        )
    })

    test('date functions with UTC milliseconds as text using T separator', () => {
        expect(dateFunctions(ctx.withDateTimeFormat('UTC milliseconds as text using T separator'))).toMatchInlineSnapshot(
            `"select round((julianday(?1) - 2440587.5) * 86400000.0) as time, cast(strftime('%Y', ?2) as integer) as fullYear, cast(strftime('%w',?3) as integer) as day, cast(strftime('%H', ?4) as integer) as hours, cast(strftime('%H', ?5) as integer) as timeHours, cast(strftime('%M', ?6) as integer) as timeMinutes, cast(strftime('%d', ?7) as integer) as dateDate, date('now') as today"`,
        )
    })

    test('date functions with UTC seconds as text using Z timezone', () => {
        expect(dateFunctions(ctx.withDateTimeFormat('UTC seconds as text using Z timezone'))).toMatchInlineSnapshot(
            `"select round((julianday(?1) - 2440587.5) * 86400000.0) as time, cast(strftime('%Y', ?2) as integer) as fullYear, cast(strftime('%w',?3) as integer) as day, cast(strftime('%H', ?4) as integer) as hours, cast(strftime('%H', ?5) as integer) as timeHours, cast(strftime('%M', ?6) as integer) as timeMinutes, cast(strftime('%d', ?7) as integer) as dateDate, date('now') as today"`,
        )
    })

    test('date functions with UTC milliseconds as text using Z timezone', () => {
        expect(dateFunctions(ctx.withDateTimeFormat('UTC milliseconds as text using Z timezone'))).toMatchInlineSnapshot(
            `"select round((julianday(?1) - 2440587.5) * 86400000.0) as time, cast(strftime('%Y', ?2) as integer) as fullYear, cast(strftime('%w',?3) as integer) as day, cast(strftime('%H', ?4) as integer) as hours, cast(strftime('%H', ?5) as integer) as timeHours, cast(strftime('%M', ?6) as integer) as timeMinutes, cast(strftime('%d', ?7) as integer) as dateDate, date('now') as today"`,
        )
    })

    test('date functions with UTC seconds as text using T separator and Z timezone', () => {
        expect(dateFunctions(ctx.withDateTimeFormat('UTC seconds as text using T separator and Z timezone'))).toMatchInlineSnapshot(
            `"select round((julianday(?1) - 2440587.5) * 86400000.0) as time, cast(strftime('%Y', ?2) as integer) as fullYear, cast(strftime('%w',?3) as integer) as day, cast(strftime('%H', ?4) as integer) as hours, cast(strftime('%H', ?5) as integer) as timeHours, cast(strftime('%M', ?6) as integer) as timeMinutes, cast(strftime('%d', ?7) as integer) as dateDate, date('now') as today"`,
        )
    })

    test('date functions with UTC milliseconds as text using T separator and Z timezone', () => {
        expect(dateFunctions(ctx.withDateTimeFormat('UTC milliseconds as text using T separator and Z timezone'))).toMatchInlineSnapshot(
            `"select round((julianday(?1) - 2440587.5) * 86400000.0) as time, cast(strftime('%Y', ?2) as integer) as fullYear, cast(strftime('%w',?3) as integer) as day, cast(strftime('%H', ?4) as integer) as hours, cast(strftime('%H', ?5) as integer) as timeHours, cast(strftime('%M', ?6) as integer) as timeMinutes, cast(strftime('%d', ?7) as integer) as dateDate, date('now') as today"`,
        )
    })

    test('date functions with Julian day as real number', () => {
        expect(dateFunctions(ctx.withDateTimeFormat('Julian day as real number'))).toMatchInlineSnapshot(
            `"select round((julianday(?1) - 2440587.5) * 86400000.0) as time, cast(strftime('%Y', ?2) as integer) as fullYear, cast(strftime('%w',?3) as integer) as day, cast(strftime('%H', ?4) as integer) as hours, cast(strftime('%H', ?5 + 2440587.5) as integer) as timeHours, cast(strftime('%M', ?6 + 2440587.5) as integer) as timeMinutes, cast(strftime('%d', ?7) as integer) as dateDate, julianday(date('now')) as today"`,
        )
    })

    test('date functions with Unix time seconds as integer', () => {
        expect(dateFunctions(ctx.withDateTimeFormat('Unix time seconds as integer'))).toMatchInlineSnapshot(
            `"select (?1 * 1000) as time, cast(strftime('%Y', ?2, 'unixepoch') as integer) as fullYear, cast(strftime('%w',?3, 'unixepoch') as integer) as day, cast(strftime('%H', ?4, 'unixepoch') as integer) as hours, cast(strftime('%H', ?5, 'unixepoch') as integer) as timeHours, cast(strftime('%M', ?6, 'unixepoch') as integer) as timeMinutes, cast(strftime('%d', ?7, 'unixepoch') as integer) as dateDate, cast(strftime('%s', date('now')) as integer) as today"`,
        )
    })

    test('date functions with Unix time milliseconds as integer', () => {
        expect(dateFunctions(ctx.withDateTimeFormat('Unix time milliseconds as integer'))).toMatchInlineSnapshot(
            `"select ?1 as time, cast(strftime('%Y', cast(floor(?2 / 1000.0) as integer), 'unixepoch') as integer) as fullYear, cast(strftime('%w',cast(floor(?3 / 1000.0) as integer), 'unixepoch') as integer) as day, cast(strftime('%H', cast(floor(?4 / 1000.0) as integer), 'unixepoch') as integer) as hours, cast(strftime('%H', cast(floor(?5 / 1000.0) as integer), 'unixepoch') as integer) as timeHours, cast(strftime('%M', cast(floor(?6 / 1000.0) as integer), 'unixepoch') as integer) as timeMinutes, cast(strftime('%d', cast(floor(?7 / 1000.0) as integer), 'unixepoch') as integer) as dateDate, (cast(strftime('%s', date('now')) as integer) * 1000) as today"`,
        )
    })

    test('functions of an instant with localdate milliseconds as text', () => {
        expect(instantFunctions(ctx.withDateTimeFormat('localdate milliseconds as text'))).toMatchInlineSnapshot(
            `"select round((julianday(?1, 'utc') - 2440587.5) * 86400000.0) as epochMilliseconds, (cast(round((julianday(?2, 'utc') - 2440587.5) * 86400000.0) as integer) * 1000000) as epochNanoseconds, round((julianday(strftime('%Y-%m-%d %H:%M:%f', 'now', 'localtime'), 'utc') - 2440587.5) * 86400000.0) as currentEpoch, strftime('%Y-%m-%d %H:%M:%f', strftime('%Y-%m-%d %H:%M:%f', ?4, 'utc', ?3), 'localtime') as plusTwoHours, strftime('%Y-%m-%d %H:%M:%f', strftime('%Y-%m-%d %H:%M:%f', date(?5, 'utc'), ((cast((2 * cast(round((julianday(?6, 'utc') - julianday(date(?6, 'utc'))) * 86400000) as integer) + 3600000) / 7200000 as integer) * 3600000) / 1000.0) || ' seconds'), 'localtime') as rounded, strftime('%Y-%m-%d %H:%M:%f', strftime('%Y-%m-%d %H:%M:%f', date('1970-01-01', (cast((?7 - ((?7 % 86400000 + 86400000) % 86400000)) / 86400000 as integer)) || ' days'), ((((?7 % 86400000 + 86400000) % 86400000) * 1000000) / 1000000000.0) || ' seconds'), 'localtime') as ofEpoch, ?8 as plainDateTime, strftime('%Y-%m-%d %H:%M:%f', strftime('%Y-%m-%d %H:%M:%f', substr(?9, 1, instr(?10, '[') - 1)), 'localtime') as zonedToInstant"`,
        )
    })

    test('functions of an instant with UTC milliseconds as text', () => {
        expect(instantFunctions(ctx.withDateTimeFormat('UTC milliseconds as text'))).toMatchInlineSnapshot(
            `"select round((julianday(?1) - 2440587.5) * 86400000.0) as epochMilliseconds, (cast(round((julianday(?2) - 2440587.5) * 86400000.0) as integer) * 1000000) as epochNanoseconds, round((julianday(strftime('%Y-%m-%d %H:%M:%f', 'now')) - 2440587.5) * 86400000.0) as currentEpoch, strftime('%Y-%m-%d %H:%M:%f', ?4, ?3) as plusTwoHours, strftime('%Y-%m-%d %H:%M:%f', date(?5), ((cast((2 * cast(round((julianday(?6) - julianday(date(?6))) * 86400000) as integer) + 3600000) / 7200000 as integer) * 3600000) / 1000.0) || ' seconds') as rounded, strftime('%Y-%m-%d %H:%M:%f', date('1970-01-01', (cast((?7 - ((?7 % 86400000 + 86400000) % 86400000)) / 86400000 as integer)) || ' days'), ((((?7 % 86400000 + 86400000) % 86400000) * 1000000) / 1000000000.0) || ' seconds') as ofEpoch, ?8 as plainDateTime, strftime('%Y-%m-%d %H:%M:%f', substr(?9, 1, instr(?10, '[') - 1)) as zonedToInstant"`,
        )
    })

    test('functions of an instant with Julian day as real number', () => {
        expect(instantFunctions(ctx.withDateTimeFormat('Julian day as real number'))).toMatchInlineSnapshot(
            `"select round((julianday(?1) - 2440587.5) * 86400000.0) as epochMilliseconds, (cast(round((julianday(?2) - 2440587.5) * 86400000.0) as integer) * 1000000) as epochNanoseconds, round((julianday(julianday('now')) - 2440587.5) * 86400000.0) as currentEpoch, julianday(?4, ?3) as plusTwoHours, julianday(date(?5), ((cast((2 * cast(round((julianday(?6) - julianday(date(?6))) * 86400000) as integer) + 3600000) / 7200000 as integer) * 3600000) / 1000.0) || ' seconds') as rounded, julianday(date('1970-01-01', (cast((?7 - ((?7 % 86400000 + 86400000) % 86400000)) / 86400000 as integer)) || ' days'), ((((?7 % 86400000 + 86400000) % 86400000) * 1000000) / 1000000000.0) || ' seconds') as ofEpoch, ?8 as plainDateTime, julianday(substr(?9, 1, instr(?10, '[') - 1)) as zonedToInstant"`,
        )
    })

    test('functions of an instant with Unix time milliseconds as integer', () => {
        expect(instantFunctions(ctx.withDateTimeFormat('Unix time milliseconds as integer'))).toMatchInlineSnapshot(
            `"select ?1 as epochMilliseconds, (?2 * 1000000) as epochNanoseconds, cast(round((julianday('now') - 2440587.5) * 86400000.0) as integer) as currentEpoch, cast(round((julianday(cast(floor(?4 / 1000.0) as integer), 'unixepoch', (((?4 % 1000) + 1000) % 1000 / 1000.0) || ' seconds', ?3) - 2440587.5) * 86400000.0) as integer) as plusTwoHours, cast(round((julianday(date(cast(floor(?5 / 1000.0) as integer), 'unixepoch', (((?5 % 1000) + 1000) % 1000 / 1000.0) || ' seconds'), ((cast((2 * cast(round((julianday(cast(floor(?6 / 1000.0) as integer), 'unixepoch', (((?6 % 1000) + 1000) % 1000 / 1000.0) || ' seconds') - julianday(date(cast(floor(?6 / 1000.0) as integer), 'unixepoch', (((?6 % 1000) + 1000) % 1000 / 1000.0) || ' seconds'))) * 86400000) as integer) + 3600000) / 7200000 as integer) * 3600000) / 1000.0) || ' seconds') - 2440587.5) * 86400000.0) as integer) as rounded, cast(round((julianday(date('1970-01-01', (cast((?7 - ((?7 % 86400000 + 86400000) % 86400000)) / 86400000 as integer)) || ' days'), ((((?7 % 86400000 + 86400000) % 86400000) * 1000000) / 1000000000.0) || ' seconds') - 2440587.5) * 86400000.0) as integer) as ofEpoch, ?8 as plainDateTime, cast(round((julianday(substr(?9, 1, instr(?10, '[') - 1)) - 2440587.5) * 86400000.0) as integer) as zonedToInstant"`,
        )
    })

    test('a time in a Julian day reads the hours of the day', () => {
        const conn = ctx.withDateTimeFormat('Julian day as real number')
        const time = conn.const(REF, 'localTime')
        ctx.mockNext({ hours: 10, minutes: 30, seconds: 45, milliseconds: 123 })
        const row = sync(
            conn
                .selectFromNoTable()
                .select({
                    hours: time.getHours(),
                    minutes: time.getMinutes(),
                    seconds: time.getSeconds(),
                    milliseconds: time.getMilliseconds(),
                })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select cast(strftime('%H', ?1 + 2440587.5) as integer) as hours, cast(strftime('%M', ?2 + 2440587.5) as integer) as minutes, cast(strftime('%S', ?3 + 2440587.5) as integer) as seconds, cast(round(strftime('%f', ?4) * 1000) as integer) % 1000 as milliseconds"`,
        )
        assertType<Exact<typeof row, { hours: number; minutes: number; seconds: number; milliseconds: number }>>()
        expect(row).toEqual({ hours: 10, minutes: 30, seconds: 45, milliseconds: 123 })
    })

    test('a date time in a Julian day comes back with its milliseconds', () => {
        const conn = ctx.withDateTimeFormat('Julian day as real number')
        ctx.mockNext({ value: 2460324.938022257 })
        const row = sync(
            conn
                .selectFromNoTable()
                .select({ value: conn.const(REF, 'localDateTime') })
                .executeSelectOne(),
        )
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as value"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            2460324.938022257,
          ]
        `)
        assertType<Exact<typeof row, { value: Date }>>()
        expect(row.value.getTime()).toBe(REF.getTime())
    })
})
