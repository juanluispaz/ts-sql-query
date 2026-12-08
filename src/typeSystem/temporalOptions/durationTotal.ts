// The options of `total` of a duration, as Temporal reads them: the unit (a text in the singular or the plural, or the
// `unit` of the options), and the date of reference (`relativeTo`): a Temporal.PlainDate or Temporal.PlainDateTime (of
// which only the date counts), or a value source of a plainDate or a plainDateTime. A unit of years, months or weeks
// needs the date of reference.

import { asNodeValueSource } from '../../nodes/ValueSourceNode.js'
import { isValueSource } from '../../nodes/valueSourceRoot.js'
import { classOf } from '../../nodes/adaptedTypeClass.js'
import { isPlainDateClass, isPlainDateTimeClass } from '../familyQuestions.js'
import { temporalIfAvailable } from '../../values/temporal/temporal.js'
import type { AnyValueSource } from '../valueSource.js'
import { isObjectLike } from '../../objects/plainObjects.js'
import { isTemporalUnit, type PlainTemporalDifferenceUnit } from './plainTemporalDifference.js'

/** A unit of a total, from the largest: the units of a difference */
export type DurationTotalUnit = PlainTemporalDifferenceUnit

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

/** The unit named, in the singular or the plural, or undefined when it isn't one */
function unitOf(name: string): DurationTotalUnit | undefined {
    const unit = name.endsWith('s') ? name.slice(0, -1) : name
    return isTemporalUnit(unit) ? unit : undefined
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
    return { unit, relativeTo: { year: relativeTo.year, month: relativeTo.month, day: relativeTo.day } }
}
