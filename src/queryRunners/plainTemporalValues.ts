// What the query runners do with the Temporal values without zone (plainDate, plainTime, plainDateTime, plainYearMonth,
// plainMonthDay): the text they
// give their drivers, and the result columns they read as text, so no digit of the fraction of a second is lost.

import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { existingQueryContextOf } from './QueryContextImpl.js'
import {
    isDurationClass,
    isInstantClass,
    isPlainDateClass,
    isPlainDateTimeClass,
    isPlainMonthDayClass,
    isPlainTimeClass,
    isPlainYearMonthClass,
    isZonedDateTimeClass,
} from '../typeSystem/familyQuestions.js'
import { temporalIfAvailable } from '../values/temporal/temporal.js'
import type { TemporalPlainDateTime } from '../vocabulary/temporalTypes.js'
import { plainDateText, plainTimeText } from '../values/temporal/plainDateTimeText.js'
import { isObjectLike } from '../values/plainObjects.js'

/**
 * The text of a Temporal value without zone, as the databases read it: `YYYY-MM-DD`, `HH:MM:SS[.fffffffff]` and
 * `YYYY-MM-DD HH:MM:SS[.fffffffff]`, without an offset (the database completes nothing: it is a wall clock). A year
 * before 1 has its sign (`-0044-03-15`), or, with `withEra` (PostgreSQL), the era: `0044-03-15 BC` for the year -43.
 * Undefined for any other value.
 */
export function plainTemporalText(value: unknown, withEra: boolean = false): string | undefined {
    if (!isObjectLike(value)) {
        return undefined
    }
    const temporal = temporalIfAvailable()
    if (!temporal) {
        return undefined
    }
    if (value instanceof temporal.PlainTime) {
        return plainTimeText(value)
    }
    const isDate = value instanceof temporal.PlainDate
    if (!isDate && !(value instanceof temporal.PlainDateTime)) {
        return undefined
    }
    const year = value.year
    const bc = withEra && year < 1
    // The year 0 is 1 BC
    const date = plainDateText(value, bc ? 1 - year : year)
    const era = bc ? ' BC' : ''
    return isDate ? date + era : date + ' ' + plainTimeText(value as TemporalPlainDateTime) + era
}

/** Whether the value is a Temporal value without zone: a PlainDate, a PlainTime or a PlainDateTime */
export function isPlainTemporalValue(value: unknown): boolean {
    if (!isObjectLike(value)) {
        return false
    }
    const temporal = temporalIfAvailable()
    return !!temporal && (value instanceof temporal.PlainDate || value instanceof temporal.PlainTime || value instanceof temporal.PlainDateTime)
}

/**
 * Whether the class is one of a Temporal value without zone: a plainDate, a plainTime, a plainDateTime, a
 * plainYearMonth, a plainMonthDay, or one of their families
 */
export function isPlainTemporalClass(typeClass: DataTypeClass | undefined): boolean {
    return typeClass !== undefined && (isKeptInADateClass(typeClass) || isPlainTimeClass(typeClass) || isPlainDateTimeClass(typeClass))
}

/**
 * Whether the class is one of a Temporal value kept in a date: a plainDate, a plainYearMonth or a plainMonthDay (in the
 * date of its reference), or one of their families
 */
export function isKeptInADateClass(typeClass: DataTypeClass | undefined): boolean {
    return typeClass !== undefined && (isPlainDateClass(typeClass) || isPlainYearMonthClass(typeClass) || isPlainMonthDayClass(typeClass))
}

/**
 * Whether the class is one of a Temporal value a query runner reads as text: a Temporal value without zone, a duration
 * or an instant
 */
function isReadAsTextClass(typeClass: DataTypeClass | undefined): boolean {
    return (
        typeClass !== undefined &&
        (isPlainTemporalClass(typeClass) || isDurationClass(typeClass) || isInstantClass(typeClass) || isZonedDateTimeClass(typeClass))
    )
}

/**
 * The names (keys in the row) of the result columns of the query with these params that are Temporal values without
 * zone, durations or instants, which the query runner reads as text; undefined when there is none, or the query wasn't built by the library
 */
export function plainTemporalResultColumns(params: any[]): string[] | undefined {
    const columns = existingQueryContextOf(params)?.resultColumns
    if (!columns) {
        return undefined
    }
    let result: string[] | undefined = undefined
    for (let i = 0, length = columns.length; i < length; i++) {
        const column = columns[i]!
        if (isReadAsTextClass(column.requestedType)) {
            if (!result) {
                result = []
            }
            result.push(column.name)
        }
    }
    return result
}
