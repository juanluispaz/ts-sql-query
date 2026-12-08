import type { SqlBuildContext } from './SqlBuildContext.js'
import { SqlOperation0Node } from '../nodes/operations.js'
import { durationFieldNames, type DurationFieldsGiven } from '../nodes/durationOfFields.js'
import type { TemporalDuration } from '../vocabulary/temporalTypes.js'
import { isZonedDateTimeValue } from '../values/temporal/instantValues.js'
import type {
    PlainTemporalDifference,
    PlainTemporalDifferenceFields,
    PlainTemporalDifferenceUnit,
} from '../typeSystem/temporalOptions/plainTemporalDifference.js'
import type { PlainTemporalFields } from '../typeSystem/temporalOptions/plainTemporalFields.js'
import type { SqlBuilder, SqlOperation, SqlOperationOptions, SqlOperationValues } from './SqlBuilder.js'
import { SqlPart } from '../nodes/queryPart.js'
import { ValueSourceNode } from '../nodes/ValueSourceNode.js'
import { isConstNode } from '../nodes/constants.js'

/**
 * The option an operation reached by its name was created with, by the same name its factory writes it with (see
 * SqlOperationOptions): the node keeps it as unknown
 */
export function operationOptionOf<OP extends keyof SqlOperation & keyof SqlOperationOptions>(_operation: OP, option: unknown): SqlOperationOptions[OP] {
    return option as SqlOperationOptions[OP]
}

/** The first operand an operation reached by its name was created with, when it is given and isn't a part (see SqlOperationValues) */
export function operationValueOf<OP extends keyof SqlOperation & keyof SqlOperationValues>(_operation: OP, value: unknown): SqlOperationValues[OP] {
    return value as SqlOperationValues[OP]
}

/**
 * The node of an operand when it is a const (a value of the query); undefined otherwise, also for the reference to a
 * const column of the select, written as that column
 */
export function constOperandOf(operand: SqlPart): ValueSourceNode | undefined {
    return operand instanceof ValueSourceNode && isConstNode(operand) ? operand : undefined
}

/** The instant of a zoned date and time kept as text, as an operand of a comparison (see isZonedTextComparison) */
export class ZonedTextInstantOperand extends SqlPart {
    readonly valueSource: SqlPart
    constructor(valueSource: SqlPart) {
        super()
        this.valueSource = valueSource
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext): string {
        return sqlBuilder.zonedToInstant(context, this.valueSource)
    }
}

/**
 * The other operand of a comparison of a zoned date and time kept as text, as an instant: a Temporal value, its instant
 * (sent as an instant); a value source, its instant; each one of a list; anything else (a null) as it is
 */
export function zonedTextInstantValue(value: unknown): unknown {
    if (isZonedDateTimeValue(value)) {
        return value.toInstant()
    }
    if (value instanceof ValueSourceNode) {
        return new ZonedTextInstantOperand(value)
    }
    if (Array.isArray(value)) {
        return value.map(zonedTextInstantValue)
    }
    return value
}

/** The seconds and the nanoseconds of a second, as seconds with a fraction: the seconds alone when there are none */
export function secondsWithFraction(seconds: string, nanoseconds: string): string {
    return nanoseconds === '0' ? seconds : seconds + ' + ' + nanoseconds + ' / 1000000000.0'
}

/**
 * The SQL in parentheses, unless it is a name, a number or a parameter (with its sign), or it is in parentheses already.
 * It reads the SQL because the parts of a duration of fields of the query reach it as text, composed by the temporal
 * SQL builder from the SQL of each field; the parentheses inside a quoted text or name don't count
 */
export function groupedSql(sql: string | undefined): string | undefined {
    if (sql === undefined || /^-?[\w.$?@:"`]+$/.test(sql)) {
        return sql
    }
    if (sql.startsWith('(') && sql.endsWith(')')) {
        // In parentheses already when the first one closes at the end
        let depth = 0
        let quote: string | undefined = undefined
        for (let i = 0, length = sql.length; i < length; i++) {
            const char = sql[i]
            if (quote !== undefined) {
                if (char === quote) {
                    quote = undefined
                }
            } else if (char === "'" || char === '"' || char === '`') {
                quote = char
            } else if (char === '(') {
                depth++
            } else if (char === ')') {
                depth--
                if (depth === 0) {
                    if (i === length - 1) {
                        return sql
                    }
                    break
                }
            }
        }
    }
    return '(' + sql + ')'
}

/** Whether the field of the query is given too in a field before the one in the position given */
export function isFieldGivenBefore(fields: DurationFieldsGiven, field: unknown, position: number): boolean {
    for (let i = 0; i < position; i++) {
        if (fields[durationFieldNames[i]!] === field) {
            return true
        }
    }
    return false
}

/** Whether a field of the time of a duration (its hours ... nanoseconds) is of the query */
export function timeOfDurationFieldsIsOfTheQuery(fields: DurationFieldsGiven): boolean {
    for (let i = 4, length = durationFieldNames.length; i < length; i++) {
        const field = fields[durationFieldNames[i]!]
        if (field !== undefined && typeof field !== 'number') {
            return true
        }
    }
    return false
}

/** The nanoseconds of the seconds and the fraction of a duration of fields that are numbers */
export function nanosecondsOfNumberFields(fields: DurationFieldsGiven): bigint {
    return (
        (typeof fields.seconds === 'number' ? BigInt(fields.seconds) * 1_000_000_000n : 0n) +
        (typeof fields.milliseconds === 'number' ? BigInt(fields.milliseconds) * 1_000_000n : 0n) +
        (typeof fields.microseconds === 'number' ? BigInt(fields.microseconds) * 1000n : 0n) +
        (typeof fields.nanoseconds === 'number' ? BigInt(fields.nanoseconds) : 0n)
    )
}

/** The whole seconds of the time of a duration of fields that are numbers */
export function secondsOfNumberFields(fields: DurationFieldsGiven): number {
    return (
        numberField(fields.hours, 3600) +
        numberField(fields.minutes, 60) +
        numberField(fields.seconds, 1) +
        Math.trunc((numberField(fields.milliseconds, 1_000_000) + numberField(fields.microseconds, 1000) + numberField(fields.nanoseconds, 1)) / 1_000_000_000)
    )
}

/** A field that is a number, times its factor; 0 for another field */
function numberField(field: unknown, factor: number): number {
    return typeof field === 'number' ? field * factor : 0
}

/** Whether a field given adds something: a field of the query, or a number that isn't 0 */
function addsSomething(field: unknown): boolean {
    return field !== undefined && field !== 0
}

/** Whether a duration of fields of the query adds something in the part given (see AbstractTemporalSqlBuilder.durationOfFieldsPart) */
export function durationOfFieldsHasPart(fields: DurationFieldsGiven, part: 'M' | 'D' | 'S' | 'N'): boolean {
    const ms = fields.milliseconds
    const us = fields.microseconds
    const ns = fields.nanoseconds
    const fractionOfTheQuery =
        (ms !== undefined && typeof ms !== 'number') || (us !== undefined && typeof us !== 'number') || (ns !== undefined && typeof ns !== 'number')
    const fractionNumber = (typeof ms === 'number' ? ms * 1_000_000 : 0) + (typeof us === 'number' ? us * 1000 : 0) + (typeof ns === 'number' ? ns : 0)
    switch (part) {
        case 'M':
            return addsSomething(fields.years) || addsSomething(fields.months)
        case 'D':
            return addsSomething(fields.weeks) || addsSomething(fields.days)
        case 'S':
            return (
                addsSomething(fields.hours) ||
                addsSomething(fields.minutes) ||
                addsSomething(fields.seconds) ||
                fractionOfTheQuery ||
                Math.trunc(fractionNumber / 1_000_000_000) !== 0
            )
        default:
            return fractionOfTheQuery || fractionNumber % 1_000_000_000 !== 0
    }
}

/** Whether a value source is a duration plus or minus another one */
export function isDurationSum(valueSource: SqlPart): boolean {
    if (!(valueSource instanceof ValueSourceNode)) {
        return false
    }
    const operation = valueSource.operationName()
    return operation === 'durationAdd' || operation === 'durationSubtract'
}

/** The index of the largest field of a duration that isn't zero, from 0 (the years) to 9 (the nanoseconds); 10 for zero */
export function largestFieldOf(duration: TemporalDuration): number {
    if (duration.years !== 0) {
        return 0
    }
    if (duration.months !== 0) {
        return 1
    }
    if (duration.weeks !== 0) {
        return 2
    }
    if (duration.days !== 0) {
        return 3
    }
    if (duration.hours !== 0) {
        return 4
    }
    if (duration.minutes !== 0) {
        return 5
    }
    if (duration.seconds !== 0) {
        return 6
    }
    if (duration.milliseconds !== 0) {
        return 7
    }
    if (duration.microseconds !== 0) {
        return 8
    }
    if (duration.nanoseconds !== 0) {
        return 9
    }
    return 10
}

/** Whether the fields of a with are only an hour, a minute or a second, at least one (see withWholeTime) */
export function withChangesOnlyWholeTime(given: PlainTemporalFields): boolean {
    return (
        given.year === undefined &&
        given.month === undefined &&
        given.day === undefined &&
        given.millisecond === undefined &&
        given.microsecond === undefined &&
        given.nanosecond === undefined &&
        (given.hour !== undefined || given.minute !== undefined || given.second !== undefined)
    )
}

/** The SQL negated with a minus; between parentheses when it starts with one, since `--` starts a comment */
export function negatedSql(sql: string): string {
    return sql.startsWith('-') ? '-(' + sql + ')' : '-' + sql
}

/**
 * The duration a duration is computed from, keeping its storage (an interval, of days to seconds or of years to months,
 * or its text): the one negated or without its sign; undefined for any other value
 */
export function durationComputedFrom(valueSource: SqlPart): SqlPart | undefined {
    if (!(valueSource instanceof ValueSourceNode)) {
        return undefined
    }
    const node = valueSource
    if (node instanceof SqlOperation0Node && (node.operation === 'durationNegated' || node.operation === 'durationAbs')) {
        return node.receiver
    }
    return undefined
}

/** The difference of two values of a date, a time or a date and time to write (see appendDifference) */
export interface PlainTemporalDifferenceSql {
    readonly one: SqlPart
    readonly two: SqlPart
    readonly fields: PlainTemporalDifferenceFields
    readonly difference: PlainTemporalDifference
    /**
     * The nanoseconds of the step of the rounding (the smallest unit times the increment); 0 for weeks, months and years,
     * the units of the calendar
     */
    readonly step: bigint
    /**
     * The nanoseconds of the unit the whole difference is counted in: a day for a date; for a time or a date and time,
     * the smallest unit the database keeps (see temporalTick), or a nanosecond for a step that isn't a multiple of it
     */
    readonly tick: bigint
    /** Whether the whole difference is counted in nanoseconds, for a step that isn't a multiple of the unit of the database */
    readonly inNanoseconds: boolean
}

/** The position of each unit, from the year */
export const unitIndex: Readonly<Record<PlainTemporalDifferenceUnit, number>> = {
    year: 0,
    month: 1,
    week: 2,
    day: 3,
    hour: 4,
    minute: 5,
    second: 6,
    millisecond: 7,
    microsecond: 8,
    nanosecond: 9,
}

/** The nanoseconds of each unit of the time, and of the day */
export const nanosecondsOfUnit: Readonly<Record<Exclude<PlainTemporalDifferenceUnit, 'year' | 'month' | 'week'>, bigint>> = {
    day: 86_400_000_000_000n,
    hour: 3_600_000_000_000n,
    minute: 60_000_000_000n,
    second: 1_000_000_000n,
    millisecond: 1_000_000n,
    microsecond: 1000n,
    nanosecond: 1n,
}

/**
 * The parts of a duration a zoned date and time adds: the months (its years too) and the days (its weeks too) of its
 * date, the interval of its time, and, for a value source, the condition that it has a date (when it may have none)
 */
export interface ZonedDurationPartsSql {
    readonly months: string | undefined
    readonly days: string | undefined
    readonly seconds: string | undefined
    readonly hasDate: string | undefined
}

/** The seconds of a number of nanoseconds, as an exact decimal number */
export function secondsOfNanosecondsText(nanoseconds: bigint): string {
    const negative = nanoseconds < 0n
    const absolute = negative ? -nanoseconds : nanoseconds
    const fraction = String(absolute % 1_000_000_000n)
        .padStart(9, '0')
        .replace(/0+$/, '')
    return (negative ? '-' : '') + String(absolute / 1_000_000_000n) + (fraction === '' ? '' : '.' + fraction)
}
