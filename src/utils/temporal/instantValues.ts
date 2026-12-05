// What the query runners do with an instant (a Temporal.Instant): the wall clock of its instant in UTC, which every
// database stores in a column without zone (the database being in UTC) and converts into a column with zone.

import { __temporalIfAvailable, type TemporalPlainDateTime, type TemporalZonedDateTime } from '../../typeSystem/temporal.js'

/** Whether the value is a Temporal.Instant */
export function isInstantValue(value: unknown): boolean {
    if (value === null || typeof value !== 'object') {
        return false
    }
    const temporal = __temporalIfAvailable()
    return !!temporal && value instanceof temporal.Instant
}

/**
 * The wall clock in UTC of an instant, with all its digits, sent as a Temporal value without zone is (the database
 * being in UTC, it is the wall clock a column without zone keeps, and the one a column with zone converts from the zone
 * of the session); undefined for any other value
 */
export function instantUtcDateTime(value: unknown): TemporalPlainDateTime | undefined {
    if (!isInstantValue(value)) {
        return undefined
    }
    return (value as { toZonedDateTimeISO(zone: string): { toPlainDateTime(): TemporalPlainDateTime } }).toZonedDateTimeISO('UTC').toPlainDateTime()
}

/** Whether the value is a Temporal.ZonedDateTime (false when the runtime has no Temporal) */
export function isZonedDateTimeValue(value: unknown): value is TemporalZonedDateTime {
    const temporal = __temporalIfAvailable()
    return temporal !== undefined && value instanceof temporal.ZonedDateTime
}
