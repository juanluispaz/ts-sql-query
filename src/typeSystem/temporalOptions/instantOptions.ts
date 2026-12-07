// The options of `until`, `since` and `round` of an instant, as Temporal reads them. A difference has units of the
// time only, from the hour down, and its largest unit is by default the second (or the smallest unit when it is
// larger); the rest, as for a date and time (see plainTemporalDifference.ts): the increment divides the next larger
// unit and is less than it. A rounding has the units from the hour down too, and its increment must divide a day
// (24 hours, 1440 minutes, 86400 seconds...), up to a whole day: the instant is rounded as if it were positive, so its
// nanoseconds since the midnight in UTC before it are rounded, as for a date and time.

import { plainTemporalRoundingModeOf, type PlainTemporalRounding } from './plainTemporalRounding.js'

type TimeUnit = 'hour' | 'minute' | 'second' | 'millisecond' | 'microsecond' | 'nanosecond'

/** The nanoseconds of each unit of the time, its order from the largest unit of Temporal, and how many of it a day has */
const timeUnits: Readonly<Record<TimeUnit, { readonly order: number; readonly nanoseconds: bigint; readonly inADay: number }>> = {
    hour: { order: 4, nanoseconds: 3_600_000_000_000n, inADay: 24 },
    minute: { order: 5, nanoseconds: 60_000_000_000n, inADay: 1440 },
    second: { order: 6, nanoseconds: 1_000_000_000n, inADay: 86_400 },
    millisecond: { order: 7, nanoseconds: 1_000_000n, inADay: 86_400_000 },
    microsecond: { order: 8, nanoseconds: 1000n, inADay: 86_400_000_000 },
    nanosecond: { order: 9, nanoseconds: 1n, inADay: 86_400_000_000_000 },
}

function isTimeUnit(name: string): name is TimeUnit {
    return Object.hasOwn(timeUnits, name)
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
    if (value !== undefined && (value === null || typeof value !== 'object')) {
        return undefined
    }
    const options = (value ?? {}) as { largestUnit?: unknown; smallestUnit?: unknown; roundingIncrement?: unknown; roundingMode?: unknown }
    const smallest = timeUnitOf(options.smallestUnit)
    const largest = options.largestUnit === 'auto' ? undefined : timeUnitOf(options.largestUnit)
    if (smallest === null || largest === null) {
        return undefined
    }
    const smallestUnit = smallest ?? 'nanosecond'
    const largestUnit = largest ?? (timeUnits[smallestUnit].order < timeUnits[defaultLargestUnit].order ? smallestUnit : defaultLargestUnit)
    return { largestUnit, smallestUnit, roundingIncrement: options.roundingIncrement, roundingMode: options.roundingMode }
}

/**
 * The rounding the options of `round` of an instant ask for (a unit, or `{ smallestUnit, roundingIncrement,
 * roundingMode }`), as Temporal reads them; undefined when Temporal rejects them: no unit or one that isn't of the
 * time, an increment that doesn't divide a day, an unknown mode
 */
export function instantRoundingOf(value: unknown): PlainTemporalRounding | undefined {
    const options = (typeof value === 'string' ? { smallestUnit: value } : value) as {
        smallestUnit?: unknown
        roundingIncrement?: unknown
        roundingMode?: unknown
    } | null
    if (options === null || typeof options !== 'object') {
        return undefined
    }
    const name = timeUnitOf(options.smallestUnit)
    const unit = name ? timeUnits[name] : undefined
    if (!unit) {
        return undefined
    }
    const mode = plainTemporalRoundingModeOf(options.roundingMode)
    if (!mode) {
        return undefined
    }
    const increment = options.roundingIncrement === undefined ? 1 : Math.trunc(Number(options.roundingIncrement))
    if (!Number.isFinite(increment) || increment < 1 || increment > unit.inADay || unit.inADay % increment !== 0) {
        return undefined
    }
    return { step: unit.nanoseconds * BigInt(increment), mode }
}
