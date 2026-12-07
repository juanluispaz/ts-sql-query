import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { TypeAdapterValueFromDBContext } from '../typeAdapters/TypeAdapter.js'
import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { isDnumDecimalClass, isPlainYearMonthClass, scaleOfScaledBigIntClass, valuesOfEnumClass } from '../typeSystem/familyQuestions.js'
import { parseUtcDateTimeText } from '../values/utcDateTimeText.js'
import { setTheHourOfALocalDate } from '../values/calendar.js'
import { temporalFor } from '../values/temporal/temporal.js'
import type { TemporalPlainDateTime } from '../vocabulary/temporalTypes.js'
import {
    parseInstantText,
    parsePlainDateTimeText,
    parseStoredZonedDateTimeText,
    parseZonedDateTimeText,
    plainDateTimeOfUtcDate,
} from '../values/temporal/plainDateTimeText.js'
import { durationOfReceivedValue } from '../values/temporal/durationValues.js'
import { decimalsOfSqlDataType, dnumOfText, exactDecimalTextWithDecimals, isDnumValue, scaledDigitsOfText, textOfDnum } from '../values/exactDecimalValues.js'
import { valueForMessage } from '../errors/valueForMessage.js'

// The conversion of each family of data types received from the database, called by transformValueFromDB of
// AbstractConnection: see README.md, "The conversion of the values"

// The texts of a number read from or sent to the database
const integerText = /^(-?\d+)$/
const integerTextWithZeroFraction = /^-?\d+(\.0+)?$/
const zeroFraction = /\.0+$/
const doubleText = /^(-?(\d+(\.\d+)?|\.\d+)([eE][-+]?\d+)?|NaN|-?Infinity)$/
export const decimalText = /^-?(\d+(\.\d+)?|\.\d+)$/

/** The text of a decimal with the zero before its point that a database can leave out (`.5`, `-.5`) */
function withZeroBeforeThePoint(value: string): string {
    if (value.startsWith('.')) {
        return '0' + value
    }
    if (value.startsWith('-.')) {
        return '-0' + value.substring(1)
    }
    return value
}

/**
 * The scale of the values of a class of the scaled bigints, the one of its SQL data type: a class that doesn't say
 * one (a class of yours of the family without its SQL data type) has no values to convert
 */
export function scaleOfScaledBigInt(typeClass: DataTypeClass): number {
    const scale = scaleOfScaledBigIntClass(typeClass)
    if (scale === undefined) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_CONFIGURATION', name: 'sqlDataType', value: typeClass.sqlDataType },
            'The data type ' +
                typeClass.type +
                " of the family of the scaled bigints says no scale of its values in its SQL data type: give its class a static sqlDataType like { family: 'exact numeric', scale: 2 }",
        )
    }
    return scale
}

/**
 * The value of an enumeration received from the database: one of its values, also when the database gives it in
 * another form, as the text of a number of the list (a number in JSON, an integer some drivers give as text); any
 * value when its class says any value goes (values null)
 */
export function enumValueReceived(value: unknown, typeClass: DataTypeClass): unknown {
    const values = valuesOfEnumClass(typeClass)
    if (values === null || values.includes(value)) {
        return value
    }
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') {
        const text = String(value)
        for (let i = 0, length = values.length; i < length; i++) {
            const enumValue = values[i]
            if ((typeof enumValue === 'string' || typeof enumValue === 'number' || typeof enumValue === 'bigint') && String(enumValue) === text) {
                return enumValue
            }
        }
    }
    throw new TsSqlProcessingError(
        { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: typeClass.type },
        'Invalid ' + typeClass.type + ' value received from the db, not one of the values of the enumeration: ' + valueForMessage(value),
    )
}

export function booleanFromDB(value: unknown, type: string): boolean {
    if (typeof value === 'boolean') {
        return value
    }
    if (typeof value === 'number') {
        return !!value
    }
    if (typeof value === 'bigint') {
        return !!value
    }
    if (typeof value === 'string') {
        // Engines without a native boolean type store it as 0/1, and
        // some drivers (notably oracledb) hand a numeric column back
        // as a string to preserve precision — exactly as the `int`
        // case below already accommodates. Accept a numeric string
        // the same way the `number` branch does (`!!value`).
        if (integerText.test(value)) {
            return !!+value
        }
        // A boolean as text, in any case: PostgreSQL writes 't' and 'f' (a driver that hands the text,
        // or a mock that imitates it), Oracle 'TRUE' and 'FALSE' (the RETURNING of a BOOLEAN column)
        const lowerCase = value.toLowerCase()
        if (lowerCase === 't' || lowerCase === 'true') {
            return true
        }
        if (lowerCase === 'f' || lowerCase === 'false') {
            return false
        }
    }
    throw new TsSqlProcessingError(
        { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
        'Invalid boolean value received from the db: ' + valueForMessage(value),
    )
}

export function intFromDB(value: unknown, type: string): number {
    if (typeof value === 'number') {
        if (!Number.isInteger(value)) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
                'Invalid int value received from the db: ' + valueForMessage(value),
            )
        }
        // An integer beyond the safe range arrived as a rounded JavaScript number:
        // the exact value is already gone. Refuse it the same way the string/bigint
        // arms below do, so every route reaches the same verdict (homogeneous read).
        if (!Number.isSafeInteger(value)) {
            throw new TsSqlProcessingError(
                { reason: 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE', value, typeName: type },
                'Precision lost reading an int value from the db: the driver returned ' +
                    value +
                    ' as a rounded JavaScript number outside the safe integer range. Read the column as bigint, or enable the driver big-integer mode.',
            )
        }
        return value
    }
    if (typeof value === 'string') {
        // Accept a trailing `.0` (SQLite serialises an integer *expression* such as
        // `priority + 1` as `3.0` in a JSON aggregate — the lossless parser keeps
        // that as the string `"3.0"`, and the `number` arm above already treats an
        // integral float as an int via `Number.isInteger`, so the string arm matches).
        if (!integerTextWithZeroFraction.test(value)) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
                'Invalid int value received from the db: ' + valueForMessage(value),
            )
        }
        const result = +value
        if (!Number.isSafeInteger(result)) {
            throw new TsSqlProcessingError(
                { reason: 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE', value, typeName: type },
                'Precision lost reading an int value from the db: ' +
                    valueForMessage(value) +
                    ' exceeds the JavaScript safe integer range. Read the column as bigint.',
            )
        }
        return result
    }
    if (typeof value === 'bigint') {
        const result = Number(value)
        if (!Number.isSafeInteger(result)) {
            throw new TsSqlProcessingError(
                { reason: 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE', value, typeName: type },
                'Precision lost reading an int value from the db: the bigint ' +
                    value +
                    ' exceeds the JavaScript safe integer range. Read the column as bigint.',
            )
        }
        return result
    }
    throw new TsSqlProcessingError(
        { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
        'Invalid int value received from the db: ' + valueForMessage(value),
    )
}

export function bigintFromDB(value: unknown, type: string): bigint {
    if (typeof value === 'number') {
        if (!Number.isInteger(value)) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
                'Invalid bigint value received from the db: ' + valueForMessage(value),
            )
        }
        // A number that is an integer but not a SAFE integer has already lost
        // precision before it reached here: the driver handed the value over as a
        // rounded JavaScript number (its big-integer / fetch-as-string mode is off),
        // or a bigint travelled through a JSON aggregate as a bare JSON number that
        // JSON.parse rounded (the emission side quotes bigint leaves precisely so the
        // aggregate path never hits this). `BigInt(value)` would mint a
        // clean but WRONG bigint; throw instead so no route corrupts silently.
        if (!Number.isSafeInteger(value)) {
            throw new TsSqlProcessingError(
                { reason: 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE', value, typeName: type },
                'Precision lost reading a bigint value from the db: the driver returned ' +
                    value +
                    ' as a rounded JavaScript number outside the safe integer range. Enable the driver big-integer / fetch-as-string mode so the value arrives exactly.',
            )
        }
        return BigInt(value)
    }
    if (typeof value === 'string') {
        // Strip a trailing `.0+` (fractional zeros only) before parsing, symmetric to
        // the `int` arm: `BigInt('4.0')` throws, so a `bigint` leaf an engine serialises
        // with a REAL-affinity suffix (SQLite renders an integer-valued REAL expression
        // as `4.0` inside a JSON aggregate) would otherwise be refused. A genuine
        // fractional part (`4.5`) leaves the string untouched and still fails `BigInt`,
        // so it throws — an integer type is not fractional.
        try {
            return BigInt(value.replace(zeroFraction, ''))
        } catch {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
                'Invalid bigint value received from the db: ' + valueForMessage(value),
            )
        }
    }
    if (typeof value === 'bigint') {
        return value
    }
    throw new TsSqlProcessingError(
        { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
        'Invalid bigint value received from the db: ' + valueForMessage(value),
    )
}

export function doubleFromDB(value: unknown, type: string): number {
    if (typeof value === 'number') {
        return value
    }
    if (typeof value === 'string') {
        // Scientific notation is how SQL Server gives every digit of a float inside an aggregated array (the text of
        // style 3, `1.2345678900000000e+002`); the leading dot (`.5`), a number a driver may write without its leading
        // zero. `+value` reads each of them as the exact double
        if (!doubleText.test(value)) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
                'Invalid double value received from the db: ' + valueForMessage(value),
            )
        }
        return +value
    }
    if (typeof value === 'bigint') {
        return Number(value)
    }
    throw new TsSqlProcessingError(
        { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
        'Invalid double value received from the db: ' + valueForMessage(value),
    )
}

export function scaledBigIntFromDB(value: unknown, type: string, scale: number): bigint {
    // The value of a scaled bigint is the integer of its digits at the scale of its data type: the decimals
    // the database gives don't matter, only that the value keeps every digit
    let text: string
    if (typeof value === 'string' && decimalText.test(value)) {
        text = withZeroBeforeThePoint(value)
    } else if (typeof value === 'bigint') {
        text = '' + value
    } else if (isDnumValue(value)) {
        text = textOfDnum(value)
    } else if (typeof value === 'number') {
        throw new TsSqlProcessingError(
            { reason: 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE', value, typeName: type },
            'Precision lost reading a decimal value from the db: the driver returned ' + value + ' as a JavaScript number',
        )
    } else {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
            'Invalid decimal value received from the db: ' + valueForMessage(value),
        )
    }
    const digits = scaledDigitsOfText(text, scale)
    if (digits === undefined) {
        throw new TsSqlProcessingError(
            { reason: 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE', value, typeName: type },
            'Precision lost reading a decimal value from the db: ' + valueForMessage(text) + ' has a digit beyond the scale ' + scale + ' of ' + type,
        )
    }
    return digits
}

export function exactDecimalFromDB(
    value: unknown,
    requestedType: DataTypeClass,
    type: string,
    context: TypeAdapterValueFromDBContext,
    lacksTheDecimalsOfTheDatabase: boolean,
): unknown {
    let text: string
    if (typeof value === 'string') {
        // The text the database gives keeps its digits, and its decimals when the database keeps them (`1.50`);
        // the query runner adds the zeros at its end when the driver says the decimals and the text doesn't
        // have them (Oracle). A number without the zero before the point (`.5`, as Oracle writes it) gets it
        if (!decimalText.test(value)) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
                'Invalid decimal value received from the db: ' + valueForMessage(value),
            )
        }
        text = withZeroBeforeThePoint(value)
    } else if (typeof value === 'number') {
        // The driver gave a JavaScript number: the digits beyond its precision, and the scale, are already
        // lost, and nothing tells which
        throw new TsSqlProcessingError(
            { reason: 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE', value, typeName: type },
            'Precision lost reading a decimal value from the db: the driver returned ' + value + ' as a JavaScript number',
        )
    } else if (typeof value === 'bigint') {
        text = '' + value
    } else if (isDnumValue(value)) {
        text = textOfDnum(value)
    } else {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
            'Invalid decimal value received from the db: ' + valueForMessage(value),
        )
    }
    // The decimals of the value are the ones the database gives; where it doesn't give them, the ones the SQL
    // data type says (the scale of a `numeric(18, 4)`), and without them, the ones of the value received. A
    // digit other than a zero beyond them is never removed
    if (lacksTheDecimalsOfTheDatabase) {
        const decimals = decimalsOfSqlDataType(context.requestedSqlDataType)
        if (decimals !== undefined) {
            text = exactDecimalTextWithDecimals(text, decimals)
        }
    }
    if (isDnumDecimalClass(requestedType)) {
        return dnumOfText(text)
    }
    return text
}

export function stringFromDB(value: unknown, type: string): string {
    if (typeof value === 'string') {
        return value
    }
    throw new TsSqlProcessingError(
        { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
        'Invalid string value received from the db: ' + valueForMessage(value),
    )
}

export function localDateFromDB(value: unknown, type: string): Date {
    // Every value in the database is in UTC: the day of a Date received is the one of its UTC getters, and
    // a text is read as UTC (or as its instant, when it has an offset). Some engines write a date with a
    // time (Oracle's DATE inside a JSON aggregate is "2024-01-15T00:00:00"): only its day is kept.
    // The Date is at 10:00 UTC (see setTheHourOfALocalDate); the plainDate data type, which has no time of
    // day, needs no such hour.
    const received = receivedDate(value)
    if (!received) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
            'Invalid localDate value received from the db: ' + valueForMessage(value),
        )
    }
    const result = new Date(0)
    result.setUTCFullYear(received.getUTCFullYear(), received.getUTCMonth(), received.getUTCDate())
    setTheHourOfALocalDate(result)
    return result
}

export function localTimeFromDB(value: unknown, type: string, databaseOutsideUtc: boolean): Date {
    // The time of a Date received is the one of its UTC getters, and a text is read as UTC (or as its
    // instant, when it has an offset). Some engines write a time with a date (Oracle's TIMESTAMP inside a
    // JSON aggregate is "1970-01-01T09:15:00"): only its time is kept, on 1970-01-01.
    const received = receivedDate(value)
    if (!received) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
            'Invalid localTime value received from the db: ' + valueForMessage(value),
        )
    }
    // With a databaseTimeZone other than UTC the database gives the instant of the time on the day of the
    // dateToConvertTimesBetweenZones: that day gives it its offset, and the Date keeps it
    return databaseOutsideUtc
        ? new Date(received.getTime())
        : new Date(Date.UTC(1970, 0, 1, received.getUTCHours(), received.getUTCMinutes(), received.getUTCSeconds(), received.getUTCMilliseconds()))
}

export function localDateTimeFromDB(value: unknown, type: string): Date {
    // A Date received is kept: the query runner gives the UTC digits of a value without zone in its UTC
    // getters, and the instant of a zoned one. A text is read as UTC, or as its instant when it has an offset.
    const received = receivedDate(value)
    if (!received) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
            'Invalid localDateTime value received from the db: ' + valueForMessage(value),
        )
    }
    return received
}

export function plainDateFromDB(value: unknown, type: string, databaseTimeZone: string): unknown {
    // The day of a PlainDateTime or of a text with a time (Oracle's DATE inside a JSON aggregate is
    // "2024-01-15T00:00:00"), as the day of a localDate
    const temporal = temporalFor(type)
    if (value instanceof temporal.PlainDate) {
        return value
    }
    const received = value instanceof temporal.PlainDateTime ? value : receivedPlainDateTime(value, type, databaseTimeZone)
    if (!received) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
            'Invalid plainDate value received from the db: ' + valueForMessage(value),
        )
    }
    return received.toPlainDate()
}

export function plainYearMonthOrMonthDayFromDB(value: unknown, requestedType: DataTypeClass, type: string, databaseTimeZone: string): unknown {
    // Kept in a date: the month of its year, or the day of its month, on any day or year, with the reference of
    // Temporal (as Temporal's from takes a date)
    const temporal = temporalFor(type)
    const yearMonth = isPlainYearMonthClass(requestedType)
    if (value instanceof (yearMonth ? temporal.PlainYearMonth : temporal.PlainMonthDay)) {
        return value
    }
    const date =
        value instanceof temporal.PlainDate
            ? value
            : value instanceof temporal.PlainDateTime
              ? value.toPlainDate()
              : receivedPlainDateTime(value, type, databaseTimeZone)?.toPlainDate()
    if (!date) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
            'Invalid ' + type + ' value received from the db: ' + valueForMessage(value),
        )
    }
    return yearMonth ? date.toPlainYearMonth() : date.toPlainMonthDay()
}

export function plainTimeFromDB(value: unknown, type: string, databaseTimeZone: string): unknown {
    // The time of a PlainDateTime or of a text with a date (Oracle's TIMESTAMP inside a JSON aggregate is
    // "1970-01-01T09:15:00"), as the time of a localTime
    const temporal = temporalFor(type)
    if (value instanceof temporal.PlainTime) {
        return value
    }
    const received = value instanceof temporal.PlainDateTime ? value : receivedPlainDateTime(value, type, databaseTimeZone)
    if (!received) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
            'Invalid plainTime value received from the db: ' + valueForMessage(value),
        )
    }
    return received.toPlainTime()
}

export function plainDateTimeFromDB(value: unknown, type: string, databaseTimeZone: string): unknown {
    const temporal = temporalFor(type)
    if (value instanceof temporal.PlainDateTime) {
        return value
    }
    const received = value instanceof temporal.PlainDate ? value.toPlainDateTime() : receivedPlainDateTime(value, type, databaseTimeZone)
    if (!received) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
            'Invalid plainDateTime value received from the db: ' + valueForMessage(value),
        )
    }
    return received
}

export function instantFromDB(value: unknown, type: string, databaseTimeZone: string): unknown {
    // Its text with all the digits of its fraction of a second: with an offset it is that instant, without one
    // the wall clock of the zone of the database; or a valid Date, from a driver that gives one, its instant
    const temporal = temporalFor(type)
    if (value instanceof temporal.Instant) {
        return value
    }
    const received =
        value instanceof Date
            ? isNaN(value.getTime())
                ? undefined
                : temporal.Instant.fromEpochMilliseconds(value.getTime())
            : typeof value === 'string'
              ? parseInstantText(value, databaseTimeZone, type)
              : undefined
    if (!received) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
            'Invalid instant value received from the db: ' + valueForMessage(value),
        )
    }
    return received
}

export function zonedDateTimeFromDB(value: unknown, type: string, sqlBuilder: SqlBuilder): unknown {
    // Its instant followed by its zone in brackets, the text the database writes of it (see parseZonedDateTimeText),
    // or on a database that keeps it as text, the RFC 9557 text kept (see parseStoredZonedDateTimeText)
    if (value instanceof temporalFor(type).ZonedDateTime) {
        return value
    }
    const received =
        typeof value !== 'string' ? undefined : sqlBuilder._zonedKeptAsText() ? parseStoredZonedDateTimeText(value, type) : parseZonedDateTimeText(value, type)
    if (!received) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
            'Invalid zonedDateTime value received from the db: ' + valueForMessage(value),
        )
    }
    return received
}

export function durationFromDB(value: unknown, type: string): unknown {
    // Its ISO text, the text of a PostgreSQL interval, an interval of oracledb or the number of its
    // microseconds, whatever the storage: a duration whose fields mix signs (PostgreSQL's `-1 days +02:03:00`)
    // can't be a Temporal.Duration
    const received = durationOfReceivedValue(value, type)
    if (!received) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type },
            'Invalid duration value received from the db: ' + valueForMessage(value),
        )
    }
    return received
}

/**
 * The Date of a localDate, a localTime or a localDateTime received from the database: a valid Date as it is, a text
 * read as UTC, or as its instant when it has an offset (see parseUtcDateTimeText); undefined for anything else
 */
function receivedDate(value: unknown): Date | undefined {
    if (value instanceof Date) {
        return isNaN(value.getTime()) ? undefined : value
    }
    if (typeof value === 'string') {
        return parseUtcDateTimeText(value)
    }
    return undefined
}

/**
 * The PlainDateTime of a plainDate, a plainTime or a plainDateTime received from the database: a text with all the
 * digits of its fraction of a second, the digits of the zone of the database when it has an offset (see
 * parsePlainDateTimeText), or a valid Date, from a driver that gives one, by its UTC getters; undefined for anything
 * else
 */
function receivedPlainDateTime(value: unknown, typeName: string, databaseTimeZone: string): TemporalPlainDateTime | undefined {
    if (value instanceof Date) {
        return isNaN(value.getTime()) ? undefined : plainDateTimeOfUtcDate(value, typeName)
    }
    if (typeof value === 'string') {
        return parsePlainDateTimeText(value, databaseTimeZone, typeName)
    }
    return undefined
}
