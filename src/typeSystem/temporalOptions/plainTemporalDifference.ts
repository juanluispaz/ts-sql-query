// The options of `until` and `since` of a Temporal value without zone, as Temporal reads them (its difference
// settings): the units in the singular or the plural, the largest unit 'auto' (the larger of the day, or the hour for
// a time, and the smallest unit), the smallest unit the nanosecond (the day for a date), not larger than the largest;
// the increment truncated to an integer from 1 to 1e9, dividing the next larger unit and less than it for a unit of
// the time; the mode, 'trunc' by default. `since` is `until` with the mode negated (floor for ceil), negated.

import { isObjectLike, propertyOf } from '../../objects/plainObjects.js'
import { temporalOptionText } from './temporalOptionText.js'

/** A unit of a difference, from the largest */
export type PlainTemporalDifferenceUnit = 'year' | 'month' | 'week' | 'day' | 'hour' | 'minute' | 'second' | 'millisecond' | 'microsecond' | 'nanosecond'

/** A mode of rounding of Temporal */
export type PlainTemporalDifferenceMode = 'ceil' | 'floor' | 'expand' | 'trunc' | 'halfCeil' | 'halfFloor' | 'halfExpand' | 'halfTrunc' | 'halfEven'

/** The difference to compute */
export interface PlainTemporalDifference {
    readonly largestUnit: PlainTemporalDifferenceUnit
    readonly smallestUnit: PlainTemporalDifferenceUnit
    readonly increment: number
    /** The mode of `until`: the one given, negated for `since` */
    readonly mode: PlainTemporalDifferenceMode
    /** Whether the result is negated (`since`) */
    readonly negated: boolean
}

/** The position of each unit of Temporal, from the year */
export const temporalUnitOrder: Readonly<Record<PlainTemporalDifferenceUnit, number>> = {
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
export const nanosecondsOfTemporalUnit: Readonly<Record<Exclude<PlainTemporalDifferenceUnit, 'year' | 'month' | 'week'>, bigint>> = {
    day: 86_400_000_000_000n,
    hour: 3_600_000_000_000n,
    minute: 60_000_000_000n,
    second: 1_000_000_000n,
    millisecond: 1_000_000n,
    microsecond: 1000n,
    nanosecond: 1n,
}

export function isTemporalUnit(name: string): name is PlainTemporalDifferenceUnit {
    return Object.hasOwn(temporalUnitOrder, name)
}

/** How many of each unit of the time the next larger unit has */
const maximumIncrement: Readonly<Partial<Record<PlainTemporalDifferenceUnit, number>>> = {
    hour: 24,
    minute: 60,
    second: 60,
    millisecond: 1000,
    microsecond: 1000,
    nanosecond: 1000,
}

const negatedModes: Readonly<Record<PlainTemporalDifferenceMode, PlainTemporalDifferenceMode>> = {
    ceil: 'floor',
    floor: 'ceil',
    expand: 'expand',
    trunc: 'trunc',
    halfCeil: 'halfFloor',
    halfFloor: 'halfCeil',
    halfExpand: 'halfExpand',
    halfTrunc: 'halfTrunc',
    halfEven: 'halfEven',
}

/** Whether the name is the one of a mode of rounding of Temporal */
export function isPlainTemporalDifferenceMode(name: string): name is PlainTemporalDifferenceMode {
    return Object.hasOwn(negatedModes, name)
}

/** The unit named, in the singular or the plural, if the value has it */
function unitOf(name: unknown, fields: PlainTemporalDifferenceFields): PlainTemporalDifferenceUnit | undefined | null {
    if (name === undefined) {
        return undefined
    }
    if (typeof name !== 'string') {
        return null
    }
    const unit = name.endsWith('s') ? name.slice(0, -1) : name
    if (!isTemporalUnit(unit)) {
        return null
    }
    const order = temporalUnitOrder[unit]
    if ((fields === 'date' && order > 3) || (fields === 'time' && order < 4) || (fields === 'yearMonth' && order > 1)) {
        return null
    }
    return unit
}

/** What a difference is of: a date, a time, a date and time, or a month of a year (in years and months) */
export type PlainTemporalDifferenceFields = 'date' | 'time' | 'timestamp' | 'yearMonth'

/**
 * The difference the options of `until` (or of `since`) of a date ('date'), a time ('time'), a date and time
 * ('timestamp') or a month of a year ('yearMonth') ask for, as Temporal reads them; undefined when Temporal rejects
 * them. The largest unit 'auto' is the larger of the smallest unit and the default one: the day for a date and time,
 * the hour for a time and for a zoned date and time (its default is given), the year for a month of a year
 */
export function plainTemporalDifferenceOf(
    value: unknown,
    fields: PlainTemporalDifferenceFields,
    since: boolean,
    defaultLargestUnit?: 'hour',
): PlainTemporalDifference | undefined {
    if (value !== undefined && !isObjectLike(value)) {
        return undefined
    }
    const smallest = unitOf(propertyOf(value, 'smallestUnit'), fields)
    const largestUnitOption = propertyOf(value, 'largestUnit')
    const largestGiven = largestUnitOption === 'auto' ? undefined : unitOf(largestUnitOption, fields)
    if (smallest === null || largestGiven === null) {
        return undefined
    }
    const smallestUnit = smallest ?? (fields === 'date' ? 'day' : fields === 'yearMonth' ? 'month' : 'nanosecond')
    const defaultLargest = fields === 'time' ? 'hour' : fields === 'yearMonth' ? 'year' : (defaultLargestUnit ?? 'day')
    const largestUnit = largestGiven ?? (temporalUnitOrder[defaultLargest] <= temporalUnitOrder[smallestUnit] ? defaultLargest : smallestUnit)
    if (temporalUnitOrder[largestUnit] > temporalUnitOrder[smallestUnit]) {
        return undefined
    }
    const roundingMode = propertyOf(value, 'roundingMode')
    const modeName = roundingMode === undefined ? 'trunc' : temporalOptionText(roundingMode)
    if (!isPlainTemporalDifferenceMode(modeName)) {
        return undefined
    }
    const roundingIncrement = propertyOf(value, 'roundingIncrement')
    const increment = roundingIncrement === undefined ? 1 : Math.trunc(Number(roundingIncrement))
    if (!Number.isFinite(increment) || increment < 1 || increment > 1e9) {
        return undefined
    }
    const maximum = maximumIncrement[smallestUnit]
    if (maximum !== undefined && (increment >= maximum || maximum % increment !== 0)) {
        return undefined
    }
    return { largestUnit, smallestUnit, increment, mode: since ? negatedModes[modeName] : modeName, negated: since }
}
