import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import type { TemporalObject } from '../../vocabulary/temporalTypes.js'
import { isObjectLike } from '../../objects/plainObjects.js'

/*
 * Temporal at run time: it is read from the global object when a value is converted, never when a module is loaded: a
 * runtime without it (Node 22 and 24) loads the library, and fails only converting a value of these types, unless a
 * polyfill installed it in the global object. Its types are in vocabulary/temporalTypes.ts.
 */

/** The Temporal object of the runtime, or of a polyfill installed in the global object; an error for a type without it */
export function temporalFor(typeName: string): TemporalObject {
    const temporal = temporalIfAvailable()
    if (temporal === undefined) {
        throw new TsSqlProcessingError(
            { reason: 'TEMPORAL_NOT_AVAILABLE', typeName },
            'The values of the type ' +
                typeName +
                ' are Temporal values, and this runtime has no Temporal: use a runtime with it (Node 26, Bun 1.4) or install a polyfill in the global object',
        )
    }
    return temporal
}

/** The Temporal object of the runtime or of a polyfill, or undefined without it: for a value that may be a Temporal one */
export function temporalIfAvailable(): TemporalObject | undefined {
    // Without the Temporal of the lib of TypeScript, the global object doesn't declare it
    const global: { readonly Temporal?: TemporalObject | undefined } = globalThis
    return global.Temporal
}

/**
 * Whether the value is a Temporal value of any of its types (a date, a time, both, a month, a day, an instant, a zoned
 * date and time, a duration); false when the runtime has no Temporal
 */
export function isTemporalValue(value: unknown): boolean {
    if (!isObjectLike(value)) {
        return false
    }
    const temporal = temporalIfAvailable()
    return (
        !!temporal &&
        (value instanceof temporal.PlainDate ||
            value instanceof temporal.PlainTime ||
            value instanceof temporal.PlainDateTime ||
            value instanceof temporal.PlainYearMonth ||
            value instanceof temporal.PlainMonthDay ||
            value instanceof temporal.Instant ||
            value instanceof temporal.ZonedDateTime ||
            value instanceof temporal.Duration)
    )
}
