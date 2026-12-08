// The options of `until`, `since` and `round` of an instant, as Temporal reads them. A difference has units of the
// time only, from the hour down, and its largest unit is by default the second (or the smallest unit when it is
// larger); the rest, as for a date and time (see plainTemporalDifference.ts): the increment divides the next larger
// unit and is less than it. A rounding has the units from the hour down too, and its increment must divide a day
// (24 hours, 1440 minutes, 86400 seconds...), up to a whole day: the instant is rounded as if it were positive, so its
// nanoseconds since the midnight in UTC before it are rounded, as for a date and time.

import { isObjectLike, propertyOf } from '../../objects/plainObjects.js'
import { plainTemporalRoundingModeOf, type PlainTemporalRounding } from './plainTemporalRounding.js'
import { nanosecondsOfTemporalUnit, temporalUnitOrder } from './plainTemporalDifference.js'

type TimeUnit = 'hour' | 'minute' | 'second' | 'millisecond' | 'microsecond' | 'nanosecond'

/** How many of each unit of the time a day has */
const timeUnitsInADay: Readonly<Record<TimeUnit, number>> = {
    hour: 24,
    minute: 1440,
    second: 86_400,
    millisecond: 86_400_000,
    microsecond: 86_400_000_000,
    nanosecond: 86_400_000_000_000,
}

function isTimeUnit(name: string): name is TimeUnit {
    return Object.hasOwn(timeUnitsInADay, name)
}

/** The unit of the time named, in the singular or the plural; null when it isn't one, undefined when not given */
function timeUnitOf(name: unknown): TimeUnit | undefined | null {
    if (name === undefined) {
        return undefined
    }
    if (typeof name !== 'string') {
        return null
    }
    const unit = name.endsWith('s') ? name.slice(0, -1) : name
    return isTimeUnit(unit) ? unit : null
}

/**
 * The options of `until` (or `since`) of an instant as the ones of a date and time with the same meaning: its units
 * checked, and its largest unit always given (the second by default, the hour for a zoned date and time, or the
 * smallest unit when it is larger). Undefined when Temporal rejects a unit; the rest is checked as for a date and time
 */
export function instantDifferenceOptionsOf(value: unknown, defaultLargestUnit: 'second' | 'hour' = 'second'): object | undefined {
    if (value !== undefined && !isObjectLike(value)) {
        return undefined
    }
    const smallest = timeUnitOf(propertyOf(value, 'smallestUnit'))
    const largestUnitOption = propertyOf(value, 'largestUnit')
    const largest = largestUnitOption === 'auto' ? undefined : timeUnitOf(largestUnitOption)
    if (smallest === null || largest === null) {
        return undefined
    }
    const smallestUnit = smallest ?? 'nanosecond'
    const largestUnit = largest ?? (temporalUnitOrder[smallestUnit] < temporalUnitOrder[defaultLargestUnit] ? smallestUnit : defaultLargestUnit)
    return { largestUnit, smallestUnit, roundingIncrement: propertyOf(value, 'roundingIncrement'), roundingMode: propertyOf(value, 'roundingMode') }
}

/**
 * The rounding the options of `round` of an instant ask for (a unit, or `{ smallestUnit, roundingIncrement,
 * roundingMode }`), as Temporal reads them; undefined when Temporal rejects them: no unit or one that isn't of the
 * time, an increment that doesn't divide a day, an unknown mode
 */
export function instantRoundingOf(value: unknown): PlainTemporalRounding | undefined {
    const options = typeof value === 'string' ? { smallestUnit: value } : value
    if (!isObjectLike(options)) {
        return undefined
    }
    const unit = timeUnitOf(propertyOf(options, 'smallestUnit'))
    if (!unit) {
        return undefined
    }
    const inADay = timeUnitsInADay[unit]
    const mode = plainTemporalRoundingModeOf(propertyOf(options, 'roundingMode'))
    if (!mode) {
        return undefined
    }
    const roundingIncrement = propertyOf(options, 'roundingIncrement')
    const increment = roundingIncrement === undefined ? 1 : Math.trunc(Number(roundingIncrement))
    if (!Number.isFinite(increment) || increment < 1 || increment > inADay || inADay % increment !== 0) {
        return undefined
    }
    return { step: nanosecondsOfTemporalUnit[unit] * BigInt(increment), mode }
}
