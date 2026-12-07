// The options of `total` of a duration, as Temporal reads them: the unit (a text in the singular or the plural, or the
// `unit` of the options), and the date of reference (`relativeTo`): a Temporal.PlainDate or Temporal.PlainDateTime (of
// which only the date counts), or a value source of a plainDate or a plainDateTime. A unit of years, months or weeks
// needs the date of reference.

import { asNodeValueSource } from '../../nodes/ValueSourceNode.js'
import { isValueSource } from '../../nodes/valueSourceRoot.js'
import { classOf } from '../../nodes/adaptedTypeClass.js'
import { isPlainDateClass, isPlainDateTimeClass } from '../familyQuestions.js'
import { temporalIfAvailable } from '../../values/temporal/temporal.js'
import type { TemporalPlainDate } from '../../vocabulary/temporalTypes.js'
import type { AnyValueSource } from '../valueSource.js'
import { isObjectLike } from '../../objects/plainObjects.js'

/** A unit of a total, from the largest */
export type DurationTotalUnit = 'year' | 'month' | 'week' | 'day' | 'hour' | 'minute' | 'second' | 'millisecond' | 'microsecond' | 'nanosecond'

/** A unit of a total, in the singular or the plural */
type DurationTotalUnitName = DurationTotalUnit | `${DurationTotalUnit}s`

/** The date of reference given as a value: its year, its month and its day */
export interface DurationTotalDate {
    readonly year: number
    readonly month: number
    readonly day: number
}

/** The total to compute */
interface DurationTotal {
    readonly unit: DurationTotalUnit
    /** The date of reference: undefined without it, its parts when given as a value, the value source otherwise */
    readonly relativeTo: DurationTotalDate | AnyValueSource | undefined
}

const units: Readonly<Record<DurationTotalUnitName, DurationTotalUnit>> = {
    year: 'year',
    month: 'month',
    week: 'week',
    day: 'day',
    hour: 'hour',
    minute: 'minute',
    second: 'second',
    millisecond: 'millisecond',
    microsecond: 'microsecond',
    nanosecond: 'nanosecond',
    years: 'year',
    months: 'month',
    weeks: 'week',
    days: 'day',
    hours: 'hour',
    minutes: 'minute',
    seconds: 'second',
    milliseconds: 'millisecond',
    microseconds: 'microsecond',
    nanoseconds: 'nanosecond',
}

/** The unit named, in the singular or the plural, or undefined when it isn't one */
function unitOf(name: string): DurationTotalUnit | undefined {
    return isDurationTotalUnitName(name) ? units[name] : undefined
}

function isDurationTotalUnitName(name: string): name is DurationTotalUnitName {
    return Object.hasOwn(units, name)
}

/** Whether the unit is one of the calendar (years, months, weeks), which needs a date of reference */
function isCalendarTotalUnit(unit: DurationTotalUnit): boolean {
    return unit === 'year' || unit === 'month' || unit === 'week'
}

/** The total the options of `total` ask for, as Temporal reads them; undefined when Temporal rejects them */
export function durationTotalOf(options: unknown): DurationTotal | undefined {
    if (typeof options === 'string') {
        const unit = unitOf(options)
        return unit === undefined || isCalendarTotalUnit(unit) ? undefined : { unit, relativeTo: undefined }
    }
    if (!isObjectLike(options)) {
        return undefined
    }
    const name = 'unit' in options ? options.unit : undefined
    const unit = typeof name === 'string' ? unitOf(name) : undefined
    if (unit === undefined) {
        return undefined
    }
    const relativeTo = 'relativeTo' in options ? options.relativeTo : undefined
    if (relativeTo === undefined) {
        return isCalendarTotalUnit(unit) ? undefined : { unit, relativeTo: undefined }
    }
    if (isValueSource(relativeTo)) {
        const typeClass = classOf(asNodeValueSource(relativeTo))
        return isPlainDateClass(typeClass) || isPlainDateTimeClass(typeClass) ? { unit, relativeTo } : undefined
    }
    const temporal = isObjectLike(relativeTo) ? temporalIfAvailable() : undefined
    if (!temporal || !(relativeTo instanceof temporal.PlainDate || relativeTo instanceof temporal.PlainDateTime)) {
        return undefined
    }
    const date = relativeTo as TemporalPlainDate
    return { unit, relativeTo: { year: date.year, month: date.month, day: date.day } }
}
