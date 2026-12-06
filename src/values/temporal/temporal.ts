import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import type { TemporalObject } from '../../vocabulary/temporalTypes.js'

/*
 * Temporal at run time: it is read from the global object when a value is converted, never when a module is loaded: a
 * runtime without it (Node 22 and 24) loads the library, and fails only converting a value of these types, unless a
 * polyfill installed it in the global object. Its types are in vocabulary/temporalTypes.ts.
 */

/** The Temporal object of the runtime, or of a polyfill installed in the global object; an error for a type without it */
export function temporalFor(typeName: string): TemporalObject {
    const temporal = (globalThis as { Temporal?: TemporalObject }).Temporal
    if (temporal === undefined) {
        throw new TsSqlProcessingError({ reason: 'TEMPORAL_NOT_AVAILABLE', typeName }, 'The values of the type ' + typeName + ' are Temporal values, and this runtime has no Temporal: use a runtime with it (Node 26, Bun 1.4) or install a polyfill in the global object')
    }
    return temporal
}

/** The Temporal object of the runtime or of a polyfill, or undefined without it: for a value that may be a Temporal one */
export function temporalIfAvailable(): TemporalObject | undefined {
    return (globalThis as { Temporal?: TemporalObject }).Temporal
}
