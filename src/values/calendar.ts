// The ISO calendar (the proleptic Gregorian one) and the text of its dates and times, as the databases write them

/** The number with zeros in front up to that length */
export function pad(value: number, length: number): string {
    return String(value).padStart(length, '0')
}

/** The year with at least 4 digits, and a negative one with its sign (`-0044`) */
export function yearText(year: number): string {
    return year < 0 ? '-' + pad(-year, 4) : pad(year, 4)
}

/** Whether the year has a February 29 */
export function isLeapYear(year: number): boolean {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

/** The days of a month of the year */
export function daysInMonth(year: number, month: number): number {
    if (month === 2) {
        return isLeapYear(year) ? 29 : 28
    }
    return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31
}

// A date, a time or both, with an optional offset: `2024-01-14`, `09:15:30.123`, `2024-01-14 09:15:30.123456`,
// `2024-01-14T09:15:30.1230000`, `2024-01-14 09:15:30+09`, `...+05:30`, `...+00:14:44`, `...Z`. The groups: year,
// month, day, hours, minutes, seconds, fraction of a second, offset, and the era the patterns below add
const dateTimeTextSource = /^(?:([+-]?\d{4,6})-(\d\d)-(\d\d))?(?:(?:^|[T ])(\d\d):(\d\d)(?::(\d\d)(?:[.,](\d+))?)?)?(?:\s*(Z|[+-]\d\d(?::?\d\d(?::?\d\d)?)?))?/
    .source

/** A date, a time or both (see above), with an optional PostgreSQL era `BC`: `0044-03-15 BC` */
export const dateTimeTextPattern = new RegExp(dateTimeTextSource + '( BC)?$', 'i')

/** A date, a time or both (see above), with an optional era `BC` or `AD`: `0044-03-15 BC`, `2024-01-14 AD` */
export const dateTimeTextWithEraPattern = new RegExp(dateTimeTextSource + '( BC| AD)?$', 'i')

/**
 * Puts the Date of a localDate, at 00:00 UTC of its day, at 10:00 UTC. A localDate has no time of day, and at 00:00 UTC
 * its day would be the previous one when it is read in a zone west of UTC: 10:00 UTC is the same day from UTC-10 to
 * UTC+13. No hour covers the 26 hours from UTC-12 to UTC+14: the local getters give the next day at UTC+14 (the Line
 * Islands of Kiribati) and the previous one at UTC-11 (American Samoa, Niue) and UTC-12 (uninhabited). The UTC getters
 * give the stored day everywhere (docs/configuration/dates-as-date.md)
 */
export function setTheHourOfALocalDate(value: Date): void {
    value.setUTCHours(10)
}
