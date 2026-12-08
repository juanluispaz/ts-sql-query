import type { TsSqlDatabaseErrorNumber, TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { propertyOf } from '../../objects/plainObjects.js'

/** A reason that carries the number of the error of the database */
export type TsSqlErrorReasonWithNumber = Extract<TsSqlErrorReason, { databaseErrorNumber?: unknown }>

/** Gives the reason with the number of the error of the database, or the reason as it is when there is no number. */
export function withDatabaseErrorNumber(
    reason: TsSqlErrorReasonWithNumber,
    databaseErrorNumber: TsSqlDatabaseErrorNumber | undefined,
): TsSqlErrorReasonWithNumber {
    if (databaseErrorNumber === undefined) {
        return reason
    }
    return { ...reason, databaseErrorNumber }
}

/** Gives a map with the keys and the values of the one given swapped; of a value repeated, the last key is kept. */
export function reversedMap<K, V>(map: ReadonlyMap<K, V>): Map<V, K> {
    const result = new Map<V, K>()
    for (const [key, value] of map) {
        result.set(value, key)
    }
    return result
}

/** Gives the number written in the text, or `undefined` when there is no text or it isn't a finite number. */
export function numberValue(value: string | undefined): number | undefined {
    if (value === undefined) {
        return undefined
    }
    const number = Number(value)
    return Number.isFinite(number) ? number : undefined
}

/** Gives the value when it is a text, otherwise `undefined`. */
export function stringValue(value: unknown): string | undefined {
    return typeof value === 'string' ? value : undefined
}

/** Gives the value when it is a text or a number, otherwise `undefined`. */
export function stringOrNumberValue(value: unknown): string | number | undefined {
    return typeof value === 'string' || typeof value === 'number' ? value : undefined
}

/** Gives the property of the error with that name when it is a text, otherwise `undefined`. */
export function getStringProperty(error: object, property: string): string | undefined {
    return stringValue(propertyOf(error, property))
}

/** Gives the property of the error with that name when it is a text or a number, otherwise `undefined`. */
export function getStringOrNumberProperty(error: object, property: string): string | number | undefined {
    return stringOrNumberValue(propertyOf(error, property))
}
