import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { isPlainMonthDayClass, isPlainYearMonthClass, valuesOfEnumClass } from '../typeSystem/familyQuestions.js'
import type { TemporalInstant, TemporalPlainDate, TemporalPlainDateTime, TemporalPlainTime } from '../vocabulary/temporalTypes.js'
import { temporalFor } from '../values/temporal/temporal.js'
import { zonedDateTimeText } from '../values/temporal/plainDateTimeText.js'
import { isDnumValue, textOfDnum, textOfScaledDigits } from '../values/exactDecimalValues.js'
import { dayOfStoredYearMonthsOf, yearOfStoredMonthDaysOf } from '../values/temporal/temporalReference.js'
import { decimalText } from './valuesFromDB.js'
import { valueForMessage } from '../errors/valueForMessage.js'

// The conversion of each family of data types sent to the database, called by transformValueToDB of
// AbstractConnection: see README.md, "The conversion of the values"

export function invalidValueToSend(value: unknown, typeName: string, what: string, detail?: string): TsSqlProcessingError {
    return new TsSqlProcessingError(
        { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName },
        'Invalid ' + what + ' value to send to the db: ' + valueForMessage(value) + (detail ?? ''),
    )
}

export function enumToDB(value: unknown, requestedType: DataTypeClass, type: string): unknown {
    const values = valuesOfEnumClass(requestedType)
    if (values !== null && !values.includes(value)) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type },
            'Invalid ' + type + ' value to send to the db, not one of the values of the enumeration: ' + valueForMessage(value),
        )
    }
    return value
}

export function booleanToDB(value: unknown, type: string): boolean {
    if (typeof value === 'boolean') {
        return value
    }
    throw invalidValueToSend(value, type, 'boolean')
}

export function intToDB(value: unknown, type: string): number {
    if (typeof value === 'number' && Number.isInteger(value)) {
        return value
    }
    throw invalidValueToSend(value, type, 'int')
}

export function bigintToDB(value: unknown, type: string): bigint {
    if (typeof value === 'bigint') {
        return value
    }
    throw invalidValueToSend(value, type, 'bigint')
}

export function doubleToDB(value: unknown, type: string): number {
    if (typeof value === 'number') {
        return value
    }
    throw invalidValueToSend(value, type, 'double')
}

export function scaledBigIntToDB(value: unknown, type: string, scale: number): string {
    // A scaled bigint is sent as the text of its decimal, at the scale of its data type (`12345n` with the
    // scale 2 is `123.45`)
    if (typeof value === 'bigint') {
        return textOfScaledDigits(value, scale)
    }
    throw invalidValueToSend(value, type, 'scaled bigint')
}

export function dnumDecimalToDB(value: unknown, type: string): string {
    // A dnum is sent as its text, with all its decimals (`[1250n, 2]` is `12.50`), as any exact decimal
    if (isDnumValue(value)) {
        return textOfDnum(value)
    }
    throw invalidValueToSend(value, type, 'dnum decimal')
}

export function exactDecimalToDB(value: unknown, type: string): string {
    // A decimal is sent as its text, with a point as the decimal separator and without an exponent, so every
    // database reads it with all its digits
    if (typeof value === 'string' && decimalText.test(value)) {
        return value
    }
    throw invalidValueToSend(value, type, 'decimal')
}

export function stringToDB(value: unknown, type: string): string {
    if (typeof value === 'string') {
        return value
    }
    throw invalidValueToSend(value, type, 'string')
}

export function localDateToDB(value: unknown, type: string): Date {
    if (value instanceof Date && !isNaN(value.getTime())) {
        return value
    }
    throw invalidValueToSend(value, type, 'localDate')
}

export function localTimeToDB(value: unknown, type: string, databaseOutsideUtc: boolean): Date {
    if (value instanceof Date && !isNaN(value.getTime())) {
        if (databaseOutsideUtc) {
            // With a databaseTimeZone other than UTC a localTime is the instant of a time on its own day, as it
            // is read (on the dateToConvertTimesBetweenZones): that day gives the offset the database converts it with
            return new Date(value.getTime())
        }
        // The time of a localTime is the one of its UTC getters, whatever the zone of the process, on
        // 1970-01-01 UTC: the day the value is read back on. Each query runner sends it in the form its
        // driver needs (a text, a TIME, a TIMESTAMP).
        return new Date(Date.UTC(1970, 0, 1, value.getUTCHours(), value.getUTCMinutes(), value.getUTCSeconds(), value.getUTCMilliseconds()))
    }
    throw invalidValueToSend(value, type, 'localTime')
}

export function localDateTimeToDB(value: unknown, type: string): Date {
    if (value instanceof Date && !isNaN(value.getTime())) {
        return value
    }
    throw invalidValueToSend(value, type, 'localDateTime')
}

export function plainDateToDB(value: unknown, type: string): TemporalPlainDate {
    // A Temporal value is sent as it is: each query runner gives its driver the form it needs
    if (value instanceof temporalFor(type).PlainDate) {
        return value
    }
    throw invalidValueToSend(value, type, 'plainDate')
}

export function plainYearMonthOrMonthDayToDB(
    value: unknown,
    requestedType: DataTypeClass,
    type: string,
    dayOfStoredYearMonths: number,
    yearOfStoredMonthDays: number,
): TemporalPlainDate {
    // Stored in the date of the day of a month of a year (dayOfStoredYearMonths), or of the year of a day of a
    // month (yearOfStoredMonthDays). A Temporal.PlainDate, which each query runner gives its driver as a date
    const temporal = temporalFor(type)
    if (isPlainYearMonthClass(requestedType) && value instanceof temporal.PlainYearMonth) {
        return value.toPlainDate({ day: dayOfStoredYearMonthsOf(dayOfStoredYearMonths) })
    }
    if (isPlainMonthDayClass(requestedType) && value instanceof temporal.PlainMonthDay) {
        return value.toPlainDate({ year: yearOfStoredMonthDaysOf(yearOfStoredMonthDays) })
    }
    throw invalidValueToSend(value, type, type)
}

export function plainTimeToDB(value: unknown, type: string): TemporalPlainTime {
    if (value instanceof temporalFor(type).PlainTime) {
        return value
    }
    throw invalidValueToSend(value, type, 'plainTime')
}

export function plainDateTimeToDB(value: unknown, type: string): TemporalPlainDateTime {
    if (value instanceof temporalFor(type).PlainDateTime) {
        return value
    }
    throw invalidValueToSend(value, type, 'plainDateTime')
}

export function instantToDB(value: unknown, type: string): TemporalInstant {
    if (value instanceof temporalFor(type).Instant) {
        return value
    }
    throw invalidValueToSend(value, type, 'instant')
}

export function zonedDateTimeToDB(value: unknown, type: string, sqlBuilder: SqlBuilder): unknown {
    if (!(value instanceof temporalFor(type).ZonedDateTime)) {
        throw invalidValueToSend(value, type, 'zonedDateTime')
    }
    if (sqlBuilder.zonedKeptAsText()) {
        return zonedDateTimeText(value)
    }
    if (!sqlBuilder.supportZonedDateTimes()) {
        return sqlBuilder.zonedDateTimeUnsupported()
    }
    return value
}
