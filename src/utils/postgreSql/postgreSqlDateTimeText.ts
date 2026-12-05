// The text of a date and time as PostgreSQL reads it and gives it.

import { instantUtcDateTime, isZonedDateTimeValue } from '../../values/temporal/instantValues.js'
import { plainTemporalText } from '../../queryRunners/plainTemporalValues.js'
import { parseUtcDateTimeText } from '../../values/utcDateTimeText.js'

/**
 * The text of an instant (or of the instant of a zoned date and time) as PostgreSQL reads it: its wall clock in UTC with
 * the offset `+00`, which makes it the same value for a `timestamptz` and for a `timestamp` (that ignores the offset),
 * and the era for a year before 1 (`0044-03-15 09:15:30+00 BC`); undefined for any other value
 */
export function postgreSqlInstantText(value: unknown): string | undefined {
    // A zoned date and time goes as its instant, which PostgreSQL keeps (its zone is written in the query)
    const dateTime = instantUtcDateTime(isZonedDateTimeValue(value) ? value.toInstant() : value)
    if (!dateTime) {
        return undefined
    }
    const text = plainTemporalText(dateTime, true)!
    return text.endsWith(' BC') ? text.slice(0, -3) + '+00 BC' : text + '+00'
}

/**
 * The parser of a driver for the text of a date or a timestamp without zone (PostgreSQL's `date` and `timestamp`): the
 * Date whose UTC getters are its digits, where the parsers of the drivers build it with the local ones, from the zone
 * of the process. A text in another form (`infinity`) is given as it is.
 */
export function parseUtcDateTimeTextOrKeepIt(text: string): Date | string {
    return parseUtcDateTimeText(text) ?? text
}
