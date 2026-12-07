// The Temporal values without zone (plainDate, plainTime, plainDateTime) read from the database, and their text sent to
// it: the same grammar as the text of a localDate, a localTime or a localDateTime (utcDateTimeText.ts), keeping all the
// digits of the fraction of a second, up to the nanosecond.

import { temporalFor } from './temporal.js'
import type { TemporalInstant, TemporalPlainDate, TemporalPlainDateTime, TemporalPlainTime, TemporalZonedDateTime } from '../../vocabulary/temporalTypes.js'
import { dateTimeTextWithEraPattern, pad, yearText } from '../calendar.js'

/** The digits of a text of a date, a time or both, and the seconds of its offset when it has one */
interface DateTimeTextParts {
    readonly dateTime: TemporalPlainDateTime
    readonly offsetSeconds: number | undefined
}

/**
 * The digits of a text of a date, a time or both, as the database writes it, and its offset (`Z`, `+09`, `+05:30`,
 * `-03:30:45`) when it has one. A date without a time is at 00:00, a time without a date is on 1970-01-01. The fraction
 * of a second is kept up to the nanosecond, and the digits beyond are dropped. Every year is read as it is written
 * (`0099` is the year 99), and `BC` (PostgreSQL) is a year before 1 (`0044 BC` is the year -43). Undefined when the text
 * is not one of these forms or its digits are out of the calendar (`2024-02-30`, `24:00:00`).
 */
function parseDateTimeText(text: string, typeName: string): DateTimeTextParts | undefined {
    const match = dateTimeTextWithEraPattern.exec(text.trim())
    if (!match) {
        return undefined
    }
    const [, yearText, monthText, dayText, hoursText, minutesText, secondsText, fractionText, offsetText, eraText] = match
    if (yearText === undefined && hoursText === undefined) {
        return undefined
    }
    let year = 1970
    let month = 1
    let day = 1
    if (yearText !== undefined) {
        year = Number(yearText)
        month = Number(monthText)
        day = Number(dayText)
        if (eraText?.toUpperCase() === ' BC') {
            // The year 1 BC is the year 0
            year = 1 - year
        }
    }
    const temporal = temporalFor(typeName)
    let dateTime: TemporalPlainDateTime
    try {
        // The constructor rejects the digits out of the calendar, as from with overflow: 'reject'
        dateTime = new temporal.PlainDateTime(
            year,
            month,
            day,
            hoursText === undefined ? 0 : Number(hoursText),
            minutesText === undefined ? 0 : Number(minutesText),
            secondsText === undefined ? 0 : Number(secondsText),
            fractionDigitsAt(fractionText, 0),
            fractionDigitsAt(fractionText, 3),
            fractionDigitsAt(fractionText, 6),
        )
    } catch {
        return undefined
    }
    if (offsetText === undefined) {
        return { dateTime, offsetSeconds: undefined }
    }
    let offsetSeconds = 0
    if (offsetText.toUpperCase() !== 'Z') {
        const digits = offsetText.slice(1).replaceAll(':', '')
        offsetSeconds = Number(digits.slice(0, 2)) * 3600 + Number(digits.slice(2, 4) || '0') * 60 + Number(digits.slice(4, 6) || '0')
        if (offsetText[0] === '-') {
            offsetSeconds = -offsetSeconds
        }
    }
    return { dateTime, offsetSeconds }
}

/** The number of the 3 digits of the fraction of a second from the position given, 0 for the digits it doesn't have */
function fractionDigitsAt(fraction: string | undefined, start: number): number {
    let result = 0
    for (let i = start; i < start + 3; i++) {
        result = result * 10 + (fraction !== undefined && i < fraction.length ? fraction.charCodeAt(i) - 48 : 0)
    }
    return result
}

/** The nanoseconds of the limit of an instant, before and after 1970 */
const instantLimitNanoseconds = 8_640_000_000_000_000_000_000n

/** The instant of the digits of a text with that offset */
function instantOfParts(parts: DateTimeTextParts & { readonly offsetSeconds: number }, typeName: string): TemporalInstant | undefined {
    const dateTime = parts.dateTime
    const seconds = epochDays(dateTime.year, dateTime.month, dateTime.day) * 86400 + dateTime.hour * 3600 + dateTime.minute * 60 + dateTime.second
    const nanoseconds = BigInt(seconds) * 1_000_000_000n + BigInt(dateTime.millisecond * 1_000_000 + dateTime.microsecond * 1000 + dateTime.nanosecond)
    if (nanoseconds > instantLimitNanoseconds || nanoseconds < -instantLimitNanoseconds) {
        // The digits in UTC are beyond the range of an instant
        return undefined
    }
    try {
        return temporalFor(typeName).Instant.fromEpochNanoseconds(nanoseconds - BigInt(parts.offsetSeconds) * 1_000_000_000n)
    } catch {
        // Beyond the range of an instant
        return undefined
    }
}

/** The days from 1970-01-01 to a date of the proleptic Gregorian calendar (the days_from_civil of Howard Hinnant) */
function epochDays(year: number, month: number, day: number): number {
    const y = month <= 2 ? year - 1 : year
    const era = Math.floor(y / 400)
    const yearOfEra = y - era * 400
    const dayOfYear = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1
    const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear
    return era * 146097 + dayOfEra - 719468
}

/**
 * The PlainDateTime of a text of a date, a time or both, as the database writes it (see parseDateTimeText): its digits
 * when the text has no offset, and with one the digits of the instant it gives in the zone of the database, the zone
 * of the session that wrote them. Undefined when the text is not one of these forms or its digits are out of the
 * calendar.
 */
export function parsePlainDateTimeText(text: string, databaseTimeZone: string, typeName: string): TemporalPlainDateTime | undefined {
    const parts = parseDateTimeText(text, typeName)
    if (!parts || parts.offsetSeconds === undefined) {
        return parts?.dateTime
    }
    return instantOfParts(parts as DateTimeTextParts & { readonly offsetSeconds: number }, typeName)
        ?.toZonedDateTimeISO(databaseTimeZone)
        .toPlainDateTime()
}

/**
 * The Instant of a text of a date and a time, as the database writes it (see parseDateTimeText): the instant it gives
 * with its offset, and without one the instant of its digits as a wall clock of the zone of the database. Undefined
 * when the text is not one of these forms, its digits are out of the calendar, or it is beyond the range of an instant.
 */
export function parseInstantText(text: string, databaseTimeZone: string, typeName: string): TemporalInstant | undefined {
    const parts = parseDateTimeText(text, typeName)
    if (!parts) {
        return undefined
    }
    if (parts.offsetSeconds !== undefined) {
        return instantOfParts(parts as DateTimeTextParts & { readonly offsetSeconds: number }, typeName)
    }
    try {
        return parts.dateTime.toZonedDateTime(databaseTimeZone).toInstant()
    } catch {
        return undefined
    }
}

/** The PlainDateTime whose digits are the UTC getters of a Date, as a driver that gives a Date delivers a value without zone */
export function plainDateTimeOfUtcDate(value: Date, typeName: string): TemporalPlainDateTime {
    return temporalFor(typeName).Instant.fromEpochMilliseconds(value.getTime()).toZonedDateTimeISO('UTC').toPlainDateTime()
}

/** The digits of the fraction of a second, without the zeros at its end; empty for a whole second */
function fractionDigits(value: TemporalPlainTime | TemporalPlainDateTime): string {
    const digits = pad(value.millisecond, 3) + pad(value.microsecond, 3) + pad(value.nanosecond, 3)
    return digits.replace(/0+$/, '')
}

/**
 * `YYYY-MM-DD`; the year has at least 4 digits, and a negative one its sign (`-0044-03-15`). The year written can be
 * given, for a database that writes the years before 1 in another way (PostgreSQL: `0044-03-15 BC`).
 */
export function plainDateText(value: TemporalPlainDate | TemporalPlainDateTime, year: number = value.year): string {
    return yearText(year) + '-' + pad(value.month, 2) + '-' + pad(value.day, 2)
}

/** `HH:MM:SS[.fffffffff]`, with the digits of the fraction of a second it has, up to the nanosecond */
export function plainTimeText(value: TemporalPlainTime | TemporalPlainDateTime): string {
    const fraction = fractionDigits(value)
    return pad(value.hour, 2) + ':' + pad(value.minute, 2) + ':' + pad(value.second, 2) + (fraction === '' ? '' : '.' + fraction)
}

/**
 * The RFC 9557 text of a zoned date and time, as Temporal's `toString` writes it: its wall clock in its zone, with the
 * digits of the fraction of a second it has, its offset rounded to the minute (`+00:00` in UTC) and its zone in brackets:
 * `2024-03-02T12:05:00+01:00[Europe/Madrid]`. A database without a type for it keeps it as this text
 */
export function zonedDateTimeText(value: TemporalZonedDateTime): string {
    const wall = value.toPlainDateTime()
    // Temporal rounds an offset of seconds (the local mean time of a zone before its standard time) to the minute, half away from zero
    const offsetMinutes = Math.round(Math.abs(value.offsetNanoseconds) / 60_000_000_000)
    const offset = (value.offsetNanoseconds < 0 && offsetMinutes > 0 ? '-' : '+') + pad(Math.trunc(offsetMinutes / 60), 2) + ':' + pad(offsetMinutes % 60, 2)
    return plainDateText(wall) + 'T' + plainTimeText(wall) + offset + '[' + value.timeZoneId + ']'
}

/**
 * The zoned date and time of the RFC 9557 text a database keeps it in (see zonedDateTimeText), as Temporal's `from`
 * reads it with the option `offset: 'prefer'`: the offset written when the zone has it at that wall clock (also rounded to
 * the minute), otherwise the wall clock in its zone, as the rules of the zone now give it. Another text the database
 * gives of an instant and a zone is read as parseZonedDateTimeText does. Undefined when it isn't one
 */
export function parseStoredZonedDateTimeText(text: string, typeName: string): TemporalZonedDateTime | undefined {
    try {
        return temporalFor(typeName).ZonedDateTime.from(text, { offset: 'prefer' })
    } catch {
        return parseZonedDateTimeText(text, typeName)
    }
}

/**
 * The zoned date and time of a text: its instant followed by its zone in brackets, as Temporal writes it
 * (`2024-01-14T10:15:30.123+01:00[Europe/Madrid]`) or as a database gives it (the instant in UTC, `...Z[EUROPE/MADRID]`;
 * Temporal reads the name of the zone whatever its case). Undefined when it isn't one, or the zone is unknown
 */
export function parseZonedDateTimeText(text: string, typeName: string): TemporalZonedDateTime | undefined {
    const open = text.lastIndexOf('[')
    if (open < 0 || !text.endsWith(']')) {
        return undefined
    }
    const instant = parseInstantText(text.slice(0, open), 'UTC', typeName)
    if (!instant) {
        return undefined
    }
    try {
        return instant.toZonedDateTimeISO(text.slice(open + 1, -1))
    } catch {
        return undefined
    }
}
