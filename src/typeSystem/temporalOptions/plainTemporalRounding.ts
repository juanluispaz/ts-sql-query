// The options of `round` of a Temporal value without zone, as Temporal reads them: the unit (in the singular or the
// plural), the increment (truncated to an integer, dividing the next larger unit and less than it; 1 for a day) and the
// mode. A time since midnight is never negative, so the nine modes of Temporal are five: floor is trunc, expand is
// ceil, halfFloor is halfTrunc and halfCeil is halfExpand.

import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import { isObjectLike, propertyOf } from '../../objects/plainObjects.js'
import { isPlainTemporalDifferenceMode, type PlainTemporalDifferenceMode } from './plainTemporalDifference.js'
import { temporalOptionText } from './temporalOptionText.js'
import { nanosecondsOfTemporalUnit } from './plainTemporalDifference.js'

/** How the time since midnight is rounded */
export type PlainTemporalRoundingMode = 'trunc' | 'ceil' | 'halfExpand' | 'halfTrunc' | 'halfEven'

/** The mode of rounding an operation reached by its name receives as its operand */
export function expectPlainTemporalRoundingMode(value: unknown): PlainTemporalRoundingMode {
    if (value === 'trunc' || value === 'ceil' || value === 'halfExpand' || value === 'halfTrunc' || value === 'halfEven') {
        return value
    }
    throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'unexpected value' }, 'Expected a mode of rounding')
}

/** The rounding to apply: to multiples of step nanoseconds, with the mode given */
export interface PlainTemporalRounding {
    readonly step: bigint
    readonly mode: PlainTemporalRoundingMode
}

type RoundingUnit = 'nanosecond' | 'microsecond' | 'millisecond' | 'second' | 'minute' | 'hour' | 'day'

/** How many of each unit the next larger unit has */
const maximumOfUnit: Readonly<Record<RoundingUnit, number>> = {
    nanosecond: 1000,
    microsecond: 1000,
    millisecond: 1000,
    second: 60,
    minute: 60,
    hour: 24,
    day: 1,
}

function isRoundingUnit(name: string): name is RoundingUnit {
    return Object.hasOwn(maximumOfUnit, name)
}

/** The mode of rounding of a value that is never negative, by the name of the mode of Temporal */
const roundingModes: Readonly<Record<PlainTemporalDifferenceMode, PlainTemporalRoundingMode>> = {
    trunc: 'trunc',
    floor: 'trunc',
    ceil: 'ceil',
    expand: 'ceil',
    halfExpand: 'halfExpand',
    halfCeil: 'halfExpand',
    halfTrunc: 'halfTrunc',
    halfFloor: 'halfTrunc',
    halfEven: 'halfEven',
}

/** The mode of rounding given in the options (halfExpand when not given), or undefined when Temporal rejects it */
export function plainTemporalRoundingModeOf(roundingMode: unknown): PlainTemporalRoundingMode | undefined {
    if (roundingMode === undefined) {
        return 'halfExpand'
    }
    const name = temporalOptionText(roundingMode)
    return isPlainTemporalDifferenceMode(name) ? roundingModes[name] : undefined
}

/**
 * The rounding the options of `round` of a time ('time') or a date and time ('timestamp') ask for, as Temporal reads
 * them; undefined when Temporal rejects them: no unit or one the type hasn't (a day for a time), an increment that
 * doesn't divide the next unit or isn't less than it, an unknown mode
 */
export function plainTemporalRoundingOf(value: unknown, fields: 'date' | 'time' | 'timestamp'): PlainTemporalRounding | undefined {
    const options = typeof value === 'string' ? { smallestUnit: value } : value
    const smallestUnit = propertyOf(options, 'smallestUnit')
    if (fields === 'date' || !isObjectLike(options) || typeof smallestUnit !== 'string') {
        return undefined
    }
    const name = smallestUnit.endsWith('s') ? smallestUnit.slice(0, -1) : smallestUnit
    if (!isRoundingUnit(name) || (name === 'day' && fields !== 'timestamp')) {
        return undefined
    }
    const maximum = maximumOfUnit[name]
    const mode = plainTemporalRoundingModeOf(propertyOf(options, 'roundingMode'))
    const roundingIncrement = propertyOf(options, 'roundingIncrement')
    const increment = roundingIncrement === undefined ? 1 : Math.trunc(Number(roundingIncrement))
    if (!mode || !Number.isFinite(increment) || increment < 1) {
        return undefined
    }
    if (name === 'day' ? increment !== 1 : increment >= maximum || maximum % increment !== 0) {
        return undefined
    }
    return { step: nanosecondsOfTemporalUnit[name] * BigInt(increment), mode }
}
