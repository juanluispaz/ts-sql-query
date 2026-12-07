// The functions of the library for the dates, the times and the durations (see sqliteFunctions.ts)

import { daysInMonth, pad } from '../../../values/calendar.js'

/**
 * tsq_round_to: an integer, given as its text (a function would read an integer of more than 53 bits as a rounded
 * number), rounded to a multiple of a step in a rounding mode of Temporal, as its text: the quotient truncated toward
 * zero, moved away from zero as the mode says for its remainder
 */
export function roundTo(value: unknown, step: unknown, mode: unknown): unknown {
    if (value === null || value === undefined || step === null || step === undefined || mode === null || mode === undefined) {
        return null
    }
    const v = BigInt(String(value as unknown))
    const s = BigInt(String(step as unknown))
    const q = v / s
    const r = v - q * s
    if (r === 0n) {
        return String(v)
    }
    const away = q + (v < 0n ? -1n : 1n)
    const doubled = 2n * (r < 0n ? -r : r)
    let result: bigint
    switch (mode) {
        case 'trunc':
            result = q
            break
        case 'floor':
            result = v < 0n ? away : q
            break
        case 'ceil':
            result = v > 0n ? away : q
            break
        case 'expand':
            result = away
            break
        default:
            if (doubled > s) {
                result = away
            } else if (doubled < s) {
                result = q
            } else if (mode === 'halfExpand') {
                result = away
            } else if (mode === 'halfTrunc') {
                result = q
            } else if (mode === 'halfCeil') {
                result = v > 0n ? away : q
            } else if (mode === 'halfFloor') {
                result = v < 0n ? away : q
            } else {
                result = q % 2n === 0n ? q : away
            }
    }
    return String(result * s)
}

/**
 * tsq_zoned_wall: the date and time of the RFC 9557 text of a zoned date and time (`2024-03-02T12:05:00+01:00[Europe/Madrid]`),
 * the text before its offset (`2024-03-02T12:05:00`): before its `Z`, or before the 6 characters of its offset
 */
export function zonedWall(zoned: unknown): unknown {
    if (zoned === null || zoned === undefined) {
        return null
    }
    const text = String(zoned as unknown)
    const bracket = text.indexOf('[')
    const dateTime = bracket < 0 ? text : text.slice(0, bracket)
    return dateTime.slice(0, dateTime.length - (dateTime.endsWith('Z') ? 1 : 6))
}

/**
 * tsq_duration_part: a part of the ISO 8601 text of a duration, as the same function of the library on the other
 * databases reads it: 'M' the months (its years too), 'D' the days (its weeks too), 'S' the whole seconds of its time,
 * 'N' the nanoseconds of the second; 'years', 'months', 'weeks', 'days', 'hours', 'minutes' and 'seconds' (without its
 * fraction) each field as written; each with the sign of the duration; 'sign' the sign of the duration (-1, 0 or 1);
 * 'largest' the largest field that isn't zero (0 the years ... 6 the seconds, 7 the milliseconds, 8 the microseconds, 9
 * the nanoseconds; 10 for a duration of zero); null for a null text
 */
export function durationPart(value: unknown, part: unknown): number | null {
    if (value === null || value === undefined) {
        return null
    }
    const text = String(value as unknown)
        .trim()
        .toUpperCase()
    let i = 0
    let sign = 1
    if (text[0] === '-' || text[0] === '+') {
        sign = text[0] === '-' ? -1 : 1
        i = 1
    }
    i++
    let number = ''
    let inTime = false
    let result = 0
    let nonzero = false
    let largest = 10
    for (; i < text.length; i++) {
        const c = text[i]!
        if (c === 'T') {
            inTime = true
        } else if ('0123456789.,'.includes(c)) {
            number += c === ',' ? '.' : c
        } else {
            const whole = Number(number.split('.')[0] || '0')
            if (/[1-9]/.test(number)) {
                nonzero = true
                const fraction = Number(((number.split('.')[1] ?? '') + '000000000').slice(0, 9))
                const index =
                    c === 'Y'
                        ? 0
                        : c === 'M' && !inTime
                          ? 1
                          : c === 'W'
                            ? 2
                            : c === 'D'
                              ? 3
                              : c === 'H'
                                ? 4
                                : c === 'M'
                                  ? 5
                                  : whole !== 0
                                    ? 6
                                    : fraction >= 1_000_000
                                      ? 7
                                      : fraction >= 1000
                                        ? 8
                                        : 9
                largest = Math.min(largest, index)
            }
            if (part === 'M' && !inTime && c === 'Y') {
                result += 12 * whole
            } else if (part === 'M' && !inTime && c === 'M') {
                result += whole
            } else if (part === 'D' && c === 'W') {
                result += 7 * whole
            } else if (part === 'D' && c === 'D') {
                result += whole
            } else if (part === 'S' && inTime && c === 'H') {
                result += 3600 * whole
            } else if (part === 'S' && inTime && c === 'M') {
                result += 60 * whole
            } else if (part === 'S' && c === 'S') {
                result += whole
            } else if (part === 'N' && c === 'S' && number.includes('.')) {
                result = Number((number.split('.')[1]! + '000000000').slice(0, 9))
            } else if (
                (part === 'years' && !inTime && c === 'Y') ||
                (part === 'months' && !inTime && c === 'M') ||
                (part === 'weeks' && c === 'W') ||
                (part === 'days' && c === 'D') ||
                (part === 'hours' && inTime && c === 'H') ||
                (part === 'minutes' && inTime && c === 'M') ||
                (part === 'seconds' && c === 'S')
            ) {
                result = whole
            }
            number = ''
        }
    }
    if (part === 'sign') {
        return nonzero ? sign : 0
    }
    if (part === 'largest') {
        return largest
    }
    return sign * result + 0
}

/** The absolute value of a bigint */
function absoluteBigint(value: bigint): bigint {
    return value < 0n ? -value : value
}

/** An integer argument of SQL as a bigint; null for null */
function bigintArgument(value: unknown): bigint | null {
    if (value === null || value === undefined) {
        return null
    }
    if (typeof value === 'string' && /^-?\d+$/.test(value)) {
        // An integer given as its text: a driver gives an integer beyond 2^53 to a function as a rounded number
        return BigInt(value)
    }
    return typeof value === 'bigint' ? value : BigInt(Math.trunc(Number(value)))
}

/**
 * tsq_duration_text: the ISO 8601 text of a duration of its fields, as Temporal's toString writes it, as the same
 * function of the library on the other databases: the years, months, weeks, days, hours and minutes, written as they
 * are given, and the nanoseconds of its time, balanced up to the largest unit given (a duration computed: until, since,
 * a sum; 'second' for one of the fields given, which Temporal doesn't balance): the months go to the years ('year'), the days of the time to the days ('day'),
 * and the weeks of the days to the weeks too ('week'); the time is written in hours, minutes and seconds ('week', 'day', 'hour'), minutes and seconds
 * ('minute') or seconds ('second'); every field with the sign of the duration; null when a field is null
 */
export function durationText(
    years: unknown,
    months: unknown,
    weeks: unknown,
    days: unknown,
    hours: unknown,
    minutes: unknown,
    nanoseconds: unknown,
    unit: unknown,
): string | null {
    if (typeof nanoseconds === 'string' && !/^-?\d+$/.test(nanoseconds)) {
        // The nanoseconds given as text are a real: SQLite turned an integer that overflowed its 64 bits (a difference
        // of more than 292 years) into one, which has lost digits
        throw new Error("tsq_duration_text: the nanoseconds of the time don't fit in the 64-bit integers of SQLite")
    }
    let y = bigintArgument(years)
    let mo = bigintArgument(months)
    let w = bigintArgument(weeks)
    let d = bigintArgument(days)
    let h = bigintArgument(hours)
    let mi = bigintArgument(minutes)
    let ns = bigintArgument(nanoseconds)
    if (y === null || mo === null || w === null || d === null || h === null || mi === null || ns === null) {
        return null
    }
    if (unit === 'year') {
        y += mo / 12n
        mo %= 12n
    }
    if (unit === 'week' || unit === 'day') {
        d += ns / 86_400_000_000_000n
        ns %= 86_400_000_000_000n
        if (unit === 'week') {
            w += d / 7n
            d %= 7n
        }
    }
    const negative = y < 0n || mo < 0n || w < 0n || d < 0n || h < 0n || mi < 0n || ns < 0n
    let date = ''
    if (y !== 0n) date += absoluteBigint(y) + 'Y'
    if (mo !== 0n) date += absoluteBigint(mo) + 'M'
    if (w !== 0n) date += absoluteBigint(w) + 'W'
    if (d !== 0n) date += absoluteBigint(d) + 'D'
    ns = absoluteBigint(ns)
    h = absoluteBigint(h)
    mi = absoluteBigint(mi)
    let time = ''
    if (unit === 'week' || unit === 'day' || unit === 'hour') {
        h += ns / 3_600_000_000_000n
        ns %= 3_600_000_000_000n
    }
    if (h !== 0n) time += h + 'H'
    if (unit !== 'second') {
        mi += ns / 60_000_000_000n
        ns %= 60_000_000_000n
    }
    if (mi !== 0n) time += mi + 'M'
    if (ns > 0n) {
        const fraction = ns % 1_000_000_000n
        time += String(ns / 1_000_000_000n) + (fraction > 0n ? '.' + String(fraction).padStart(9, '0').replace(/0+$/, '') : '') + 'S'
    }
    if (date === '' && time === '') {
        return 'PT0S'
    }
    return (negative ? '-' : '') + 'P' + date + (time === '' ? '' : 'T' + time)
}

/** The days from 1970-01-01 to a date of the proleptic Gregorian calendar */
function daysFromCivil(year: number, month: number, day: number): number {
    const y = month <= 2 ? year - 1 : year
    const era = Math.floor(y / 400)
    const yearOfEra = y - era * 400
    const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1
    const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear
    return era * 146097 + dayOfEra - 719468
}

/** The days from 1970-01-01 to the date plus the months, its day kept in the month (Jan 31 plus a month is Feb 29) */
function daysOfDatePlusMonths(year: number, month: number, day: number, months: number): number {
    const index = year * 12 + month - 1 + months
    const y = Math.floor(index / 12)
    const m = index - y * 12 + 1
    return daysFromCivil(y, m, Math.min(day, daysInMonth(y, m)))
}

/**
 * Whether the second value plus what a rounding added (the days from the end to it and the nanoseconds beyond) isn't
 * before the end, for a duration of the sign given
 */
function reachesEnd(sign: bigint, days: number, nanoseconds: bigint): boolean {
    return sign * (BigInt(days) * 86_400_000_000_000n + nanoseconds) >= 0n
}

/** Whether a value between r1 and r2 (at num of den beyond r1) is rounded to r2, by Temporal's mode and its sign */
function roundsAway(num: bigint, den: bigint, mode: string, negative: boolean, r1IsEven: boolean): boolean {
    if (num === 0n) {
        return false
    }
    if (num >= den) {
        return true
    }
    const unsigned =
        mode === 'ceil'
            ? negative
                ? 'zero'
                : 'infinity'
            : mode === 'floor'
              ? negative
                  ? 'infinity'
                  : 'zero'
              : mode === 'halfCeil'
                ? negative
                    ? 'halfZero'
                    : 'halfInfinity'
                : mode === 'halfFloor'
                  ? negative
                      ? 'halfInfinity'
                      : 'halfZero'
                  : mode === 'expand'
                    ? 'infinity'
                    : mode === 'trunc'
                      ? 'zero'
                      : mode === 'halfExpand'
                        ? 'halfInfinity'
                        : mode === 'halfTrunc'
                          ? 'halfZero'
                          : 'halfEven'
    if (unsigned === 'zero') {
        return false
    }
    if (unsigned === 'infinity') {
        return true
    }
    const twice = 2n * num
    if (twice !== den) {
        return twice > den
    }
    return unsigned === 'halfInfinity' || (unsigned === 'halfEven' && !r1IsEven)
}

type TimeUnit = 'day' | 'hour' | 'minute' | 'second' | 'millisecond' | 'microsecond' | 'nanosecond'

const nanosecondsOfUnit: Readonly<Record<TimeUnit, bigint>> = {
    day: 86_400_000_000_000n,
    hour: 3_600_000_000_000n,
    minute: 60_000_000_000n,
    second: 1_000_000_000n,
    millisecond: 1_000_000n,
    microsecond: 1000n,
    nanosecond: 1n,
}

function isTimeUnit(name: string): name is TimeUnit {
    return Object.hasOwn(nanosecondsOfUnit, name)
}

/** The nanoseconds of the unit of the time (or the day) named by the SQL of the library */
function nanosecondsOf(name: string): bigint {
    if (!isTimeUnit(name)) {
        throw new Error('Unknown unit of the time: ' + name)
    }
    return nanosecondsOfUnit[name]
}

/**
 * tsq_duration_round: the duration from one date and time (its year, month, day and nanoseconds of the day) to another,
 * as Temporal's until with a largest unit of weeks, months or years ('week', 'month', 'year') rounded to the smallest
 * unit, the increment and the mode given (the mode of until: since passes it negated, and -1 as sign to negate the
 * result), as Temporal rounds it to the calendar from the first date; its ISO 8601 text. A date is one at 00:00
 */
export function durationRound(
    year1: unknown,
    month1: unknown,
    day1: unknown,
    nanoseconds1: unknown,
    year2: unknown,
    month2: unknown,
    day2: unknown,
    nanoseconds2: unknown,
    largestUnit: unknown,
    smallestUnit: unknown,
    roundingIncrement: unknown,
    roundingMode: unknown,
    negation: unknown,
): string | null {
    const ns1 = bigintArgument(nanoseconds1)
    const ns2 = bigintArgument(nanoseconds2)
    const increment = bigintArgument(roundingIncrement)
    const resultSign = bigintArgument(negation)
    if (
        year1 === null ||
        month1 === null ||
        day1 === null ||
        year2 === null ||
        month2 === null ||
        day2 === null ||
        ns1 === null ||
        ns2 === null ||
        increment === null ||
        resultSign === null
    ) {
        return null
    }
    const y1 = Number(year1)
    const m1 = Number(month1)
    const d1 = Number(day1)
    const y2 = Number(year2)
    const m2 = Number(month2)
    const d2 = Number(day2)
    const largest = String(largestUnit)
    const smallest = String(smallestUnit)
    const mode = String(roundingMode)
    const day = 86_400_000_000_000n
    const e1 = daysFromCivil(y1, m1, d1)
    const e2 = daysFromCivil(y2, m2, d2)
    // The date of the second value moved a day when its time has the sign its date hasn't
    let time = ns2 - ns1
    let e2Adjusted = e2
    if (time > 0n && e2 < e1) {
        e2Adjusted = e2 + 1
        time -= day
    } else if (time < 0n && e2 > e1) {
        e2Adjusted = e2 - 1
        time += day
    }
    let years = 0n
    let months = 0n
    let weeks = 0n
    let days: bigint
    if (largest === 'week') {
        const allDays = BigInt(e2Adjusted - e1)
        weeks = allDays / 7n
        days = allDays - weeks * 7n
    } else {
        // The whole months that don't pass the second date with the day of the first one
        const z = e2Adjusted + 719468
        const era = Math.floor(z / 146097)
        const dayOfEra = z - era * 146097
        const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365)
        const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100))
        const mp = Math.floor((5 * dayOfYear + 2) / 153)
        const dA = dayOfYear - Math.floor((153 * mp + 2) / 5) + 1
        const mA = mp < 10 ? mp + 3 : mp - 9
        const yA = yearOfEra + era * 400 + (mA <= 2 ? 1 : 0)
        const k = Math.trunc(((yA * 12 + mA) * 32 + dA - (y1 * 12 + m1) * 32 - d1) / 32)
        years = largest === 'year' ? BigInt(Math.trunc(k / 12)) : 0n
        months = BigInt(k) - years * 12n
        days = BigInt(e2Adjusted - daysOfDatePlusMonths(y1, m1, d1, k))
    }
    const sign = BigInt(e2 - e1) * day + ns2 - ns1 < 0n ? -1n : 1n
    if (smallest === 'year' || smallest === 'month' || smallest === 'week') {
        let r1: bigint
        let startMonths = years * 12n + months
        let endMonths = startMonths
        let startWeeks = 0n
        let endWeeks = 0n
        if (smallest === 'year') {
            r1 = (years / increment) * increment
            startMonths = r1 * 12n
            endMonths = (r1 + increment * sign) * 12n
        } else if (smallest === 'month') {
            r1 = (months / increment) * increment
            startMonths = years * 12n + r1
            endMonths = startMonths + increment * sign
        } else {
            r1 = ((largest === 'week' ? weeks : days / 7n) / increment) * increment
            startWeeks = r1
            endWeeks = r1 + increment * sign
        }
        const start = daysOfDatePlusMonths(y1, m1, d1, Number(startMonths)) + Number(startWeeks) * 7
        const end = daysOfDatePlusMonths(y1, m1, d1, Number(endMonths)) + Number(endWeeks) * 7
        let num = BigInt(e2 - start) * day + ns2 - ns1
        let den = BigInt(end - start) * day
        num = num < 0n ? -num : num
        den = den < 0n ? -den : den
        // The progress from r1 in increments, rounded: past r2 when the second value is beyond it
        const whole = num / den
        const rest = num - whole * den
        const steps = whole + (rest !== 0n && roundsAway(rest, den, mode, sign < 0n, ((r1 < 0n ? -r1 : r1) / increment + whole) % 2n === 0n) ? 1n : 0n)
        const units = r1 + increment * sign * steps
        const up = steps > 0n
        days = 0n
        time = 0n
        if (smallest === 'year') {
            years = units
            months = 0n
        } else if (smallest === 'month') {
            months = units
            if (
                up &&
                largest === 'year' &&
                sign * BigInt(daysOfDatePlusMonths(y1, m1, d1, Number(years * 12n + units)) - daysOfDatePlusMonths(y1, m1, d1, Number((years + sign) * 12n))) >=
                    0n
            ) {
                years += sign
                months = 0n
            }
        } else {
            weeks = units
        }
    } else {
        // The days and the time rounded, and the next week, month or year when that reaches it
        const step = nanosecondsOf(smallest) * increment
        const toRound = days * day + time
        const remainder = toRound % step
        let rounded = toRound - remainder
        if (remainder !== 0n) {
            const up = roundsAway(remainder < 0n ? -remainder : remainder, step, mode, toRound < 0n, (rounded / step) % 2n === 0n)
            if (up) {
                rounded += step * (toRound < 0n ? -1n : 1n)
            }
        }
        const expanded = rounded / day !== toRound / day
        days = rounded / day
        time = rounded - days * day
        if (expanded && largest === 'week' && reachesEnd(sign, e2 - (e1 + Number(weeks + sign) * 7), ns2 - ns1 + rounded - toRound)) {
            weeks += sign
            days = 0n
            time = 0n
        } else if (
            expanded &&
            largest !== 'week' &&
            reachesEnd(sign, e2 - daysOfDatePlusMonths(y1, m1, d1, Number(years * 12n + months + sign)), ns2 - ns1 + rounded - toRound)
        ) {
            days = 0n
            time = 0n
            if (largest === 'year' && reachesEnd(sign, e2 - daysOfDatePlusMonths(y1, m1, d1, Number((years + sign) * 12n)), ns2 - ns1 + rounded - toRound)) {
                years += sign
                months = 0n
            } else {
                months += sign
            }
        }
    }
    return durationText(years * resultSign, months * resultSign, weeks * resultSign, days * resultSign, 0n, 0n, time * resultSign, 'hour')
}

/**
 * a / b (b positive) as a double rounded once, to the nearest (ties to even), as Temporal divides: the integer q from
 * 2^52 to 2^53 and the exponent s with q * 2^-s the nearest to a / b, computed with integers
 */
function exactQuotient(a: bigint, b: bigint): number {
    if (a === 0n) {
        return 0
    }
    let x = absoluteBigint(a)
    let y = b
    let s = 0
    const low = 2n ** 52n
    const high = 2n ** 53n
    while (x >= y * high) {
        y *= 2n
        s--
    }
    while (x < y * low) {
        x *= 2n
        s++
    }
    let q = x / y
    const twice = 2n * (x - q * y)
    if (twice > y || (twice === y && q % 2n === 1n)) {
        q += 1n
    }
    const result = Number(q) * Math.pow(2, -s)
    return a < 0n ? -result : result
}

/**
 * tsq_duration_total: a duration (its months, its years too; its weeks; its days; the whole seconds of its time and the
 * nanoseconds of the second, each with the sign of the duration) in a unit ('year' ... 'nanosecond'), as Temporal's
 * total, as the same function of the library on the other databases. With a date of reference (its year, month and
 * day; 0, 0, 0 without one) the duration is added to it, the months first and the day kept in the month, and the unit
 * counted from it, a month or a year with the days of the calendar there; without one a day is 24 hours, and a
 * duration with months or weeks, or a unit of them, is an error. A double, rounded once; null when an argument is null
 */
export function durationTotal(
    months: unknown,
    weeks: unknown,
    days: unknown,
    seconds: unknown,
    nanoseconds: unknown,
    year: unknown,
    month: unknown,
    dayOfMonth: unknown,
    unit: unknown,
): number | null {
    if (typeof nanoseconds === 'string' && !/^-?\d+$/.test(nanoseconds)) {
        // The nanoseconds of a difference given as text are a real: SQLite turned an integer that overflowed its 64 bits
        // (a difference of more than 292 years) into one, which has lost digits
        throw new Error("tsq_duration_total: the nanoseconds of the time don't fit in the 64-bit integers of SQLite")
    }
    const mo = bigintArgument(months)
    const w = bigintArgument(weeks)
    const d = bigintArgument(days)
    const sec = bigintArgument(seconds)
    const ns = bigintArgument(nanoseconds)
    if (mo === null || w === null || d === null || sec === null || ns === null || year === null || month === null || dayOfMonth === null || unit === null) {
        return null
    }
    const y1 = Number(year)
    const m1 = Number(month)
    const d1 = Number(dayOfMonth)
    const name = String(unit as unknown)
    const day = 86_400_000_000_000n
    const calendar = name === 'year' || name === 'month' || name === 'week'
    if (m1 === 0) {
        if (mo !== 0n || w !== 0n || calendar) {
            throw new Error('tsq_duration_total: a duration with years, months or weeks, or a total in years, months or weeks, needs a date of reference')
        }
        return exactQuotient((d * 86_400n + sec) * 1_000_000_000n + ns, nanosecondsOf(name))
    }
    // The duration added to the date at 00:00: the months, then the days, the weeks and the whole days of the time
    const time = sec * 1_000_000_000n + ns
    let overflow = time / day
    if (time - overflow * day < 0n) {
        overflow -= 1n
    }
    const timeOfDay = time - overflow * day
    const e1 = daysFromCivil(y1, m1, d1)
    const e2 = daysOfDatePlusMonths(y1, m1, d1, Number(mo)) + Number(w * 7n + d + overflow)
    if (!calendar) {
        return exactQuotient(BigInt(e2 - e1) * day + timeOfDay, nanosecondsOf(name))
    }
    if (e2 === e1 && timeOfDay === 0n) {
        return 0
    }
    // The whole units from the date to the end without passing it (as until), and the progress to the next one
    const e2Adjusted = timeOfDay > 0n && e2 < e1 ? e2 + 1 : e2
    const sign = BigInt(e2 - e1) * day + timeOfDay < 0n ? -1 : 1
    let r1: number
    if (name === 'week') {
        r1 = Math.trunc((e2Adjusted - e1) / 7)
    } else {
        const z = e2Adjusted + 719468
        const era = Math.floor(z / 146097)
        const dayOfEra = z - era * 146097
        const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365)
        const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100))
        const mp = Math.floor((5 * dayOfYear + 2) / 153)
        const dA = dayOfYear - Math.floor((153 * mp + 2) / 5) + 1
        const mA = mp < 10 ? mp + 3 : mp - 9
        const yA = yearOfEra + era * 400 + (mA <= 2 ? 1 : 0)
        const k = Math.trunc(((yA * 12 + mA) * 32 + dA - (y1 * 12 + m1) * 32 - d1) / 32)
        r1 = name === 'month' ? k : Math.trunc(k / 12)
    }
    let start = unitsFrom(y1, m1, d1, e1, name, r1)
    let end = unitsFrom(y1, m1, d1, e1, name, r1 + sign)
    if (absoluteBigint(BigInt(e2 - start) * day + timeOfDay) >= absoluteBigint(BigInt(end - start) * day)) {
        // The end beyond the next unit (the day of the date wasn't in the month of the end): from that unit
        r1 += sign
        start = end
        end = unitsFrom(y1, m1, d1, e1, name, r1 + sign)
    }
    const den = absoluteBigint(BigInt(end - start) * day)
    return exactQuotient(BigInt(r1) * den + BigInt(sign) * absoluteBigint(BigInt(e2 - start) * day + timeOfDay), den)
}

/**
 * tsq_duration_add: the sum of two durations, the second times sign (1 to add it, -1 to subtract it), each given by its
 * largest field that isn't zero (tsq_duration_part 'largest'), its days, the whole seconds of its time and the
 * nanoseconds of the second, each with its sign, as Temporal's add and subtract, as the same function of the library on
 * the other databases: a duration with years, months or weeks is an error, a day is 24 hours, and the sum is balanced up
 * to the largest field of the two; its ISO 8601 text. Null when an argument is null
 */
export function durationAdd(
    largest1: unknown,
    days1: unknown,
    seconds1: unknown,
    nanoseconds1: unknown,
    largest2: unknown,
    days2: unknown,
    seconds2: unknown,
    nanoseconds2: unknown,
    sign: unknown,
): string | null {
    const d1 = bigintArgument(days1)
    const s1 = bigintArgument(seconds1)
    const n1 = bigintArgument(nanoseconds1)
    const d2 = bigintArgument(days2)
    const s2 = bigintArgument(seconds2)
    const n2 = bigintArgument(nanoseconds2)
    const k = bigintArgument(sign)
    if (largest1 === null || largest2 === null || d1 === null || s1 === null || n1 === null || d2 === null || s2 === null || n2 === null || k === null) {
        return null
    }
    const largest = Math.min(Number(largest1), Number(largest2))
    if (largest <= 2) {
        throw new Error("tsq_duration_add: a duration with years, months or weeks can't be added nor subtracted")
    }
    const day = 86_400_000_000_000n
    const total = (d1 + k * d2) * day + (s1 + k * s2) * 1_000_000_000n + n1 + k * n2
    const days = largest === 3 ? total / day : 0n
    return durationText(0n, 0n, 0n, days, 0n, 0n, total - days * day, largest <= 4 ? 'hour' : largest === 5 ? 'minute' : 'second')
}

/**
 * tsq_utc_of_epoch: the date and time in UTC (YYYY-MM-DD HH:MM:SS.SSS, to the millisecond, as the date functions keep
 * it) of a number of units since 1970-01-01T00:00Z, given as its text, of the nanoseconds given each
 */
export function utcOfEpoch(value: unknown, unitNanoseconds: unknown): string | null {
    if (value === null || value === undefined || unitNanoseconds === null || unitNanoseconds === undefined) {
        return null
    }
    // An integer, or a real without fraction (the date functions compute the milliseconds as one)
    const text = String(value as unknown)
    const units = /^-?\d+$/.test(text) ? BigInt(text) : BigInt(Math.trunc(Number(text)))
    const nanoseconds = units * BigInt(String(unitNanoseconds as unknown))
    // To the nearest millisecond, half up, as the date functions of SQLite add the seconds of the rest of the day
    const shifted = nanoseconds + 500000n
    const milliseconds = shifted / 1000000n - (shifted % 1000000n < 0n ? 1n : 0n)
    return textOfTime(Number(milliseconds), false)
}

/**
 * tsq_date_with: a date (its text, YYYY-MM-DD) with the year, the month and the day given in place of its own (null
 * keeps its own), as Temporal's with: a day the month hasn't is its last day, or an error with reject (1)
 */
export function dateWith(value: unknown, year: unknown, month: unknown, day: unknown, reject: unknown): string | null {
    const parts = dateTimeParts(value)
    if (!parts) {
        return null
    }
    const y = year === null || year === undefined ? parts.year : Number(year)
    const m = month === null || month === undefined ? parts.month : Number(month)
    let d = day === null || day === undefined ? parts.day : Number(day)
    const last = new Date(0)
    last.setUTCFullYear(y, m, 0)
    if (d > last.getUTCDate()) {
        if (Number(reject) === 1) {
            throw new Error('tsq_date_with: the month ' + m + ' of ' + y + ' has no day ' + d)
        }
        d = last.getUTCDate()
    }
    return pad(y, 4) + '-' + pad(m, 2) + '-' + pad(d, 2)
}

/**
 * tsq_day_in_month_or_error: 0, or an error when the day of a date (its text, YYYY-MM-DD, as the date functions write
 * it) isn't in the month that the months given reach from it, as Temporal's overflow 'reject' fails
 */
export function dayInMonthOrError(value: unknown, months: unknown): number | null {
    const parts = dateTimeParts(value)
    if (!parts || months === null || months === undefined) {
        return null
    }
    const index = parts.year * 12 + parts.month - 1 + Number(months)
    const year = Math.trunc(index / 12)
    const month = index % 12
    const lastDay = new Date(0)
    lastDay.setUTCFullYear(year, month + 1, 0)
    if (parts.day > lastDay.getUTCDate()) {
        throw new Error('tsq_day_in_month_or_error: the month ' + (month + 1) + ' of ' + year + ' has no day ' + parts.day)
    }
    return 0
}

/** tsq_duration_negated: the ISO 8601 text of a duration negated; a duration of zero as it is */
export function durationNegated(value: unknown): string | null {
    if (value === null || value === undefined) {
        return null
    }
    const text = String(value as unknown)
    if (text.startsWith('-')) {
        return text.slice(1)
    }
    if (durationPart(text, 'sign') === 0) {
        return text
    }
    return '-' + (text.startsWith('+') ? text.slice(1) : text)
}

/**
 * A date and time (its text, YYYY-MM-DD HH:MM:SS.SSS, as the date functions write it) plus the ISO 8601 text of a
 * duration multiplied by sign, as the date functions add it: the months to the first of the month, the day kept in the
 * month; then the days and, for a date and time, the seconds of the time (for a date, its whole days), to the
 * millisecond; the text of the result, or null
 */
function plusDuration(value: unknown, duration: unknown, sign: unknown, date: boolean): string | null {
    const parts = dateTimeParts(value)
    const months = durationPart(duration, 'M')
    const days = durationPart(duration, 'D')
    const seconds = durationPart(duration, 'S')
    const nanoseconds = durationPart(duration, 'N')
    if (!parts || months === null || days === null || seconds === null || nanoseconds === null || sign === null || sign === undefined) {
        return null
    }
    const s = Number(sign)
    const monthIndex = parts.year * 12 + parts.month - 1 + s * months
    const year = Math.floor(monthIndex / 12)
    const month = monthIndex - year * 12
    const lastDay = new Date(0)
    lastDay.setUTCFullYear(year, month + 1, 0)
    const first = new Date(0)
    first.setUTCFullYear(year, month, Math.min(parts.day, lastDay.getUTCDate()))
    const start = first.getTime()
    let time = start + (date ? 0 : parts.nanoseconds / 1000000)
    if (date) {
        time += (s * days + Math.trunc((s * seconds) / 86400)) * 86400000
    } else {
        time += s * days * 86400000 + Math.round((s * seconds + (s * nanoseconds) / 1000000000) * 1000)
    }
    return textOfTime(time, date)
}

/** The text YYYY-MM-DD HH:MM:SS.SSS (or YYYY-MM-DD) of the milliseconds since 1970-01-01T00:00 of a wall clock */
function textOfTime(milliseconds: number, date: boolean): string {
    const value = new Date(milliseconds)
    const day = pad(value.getUTCFullYear(), 4) + '-' + pad(value.getUTCMonth() + 1, 2) + '-' + pad(value.getUTCDate(), 2)
    if (date) {
        return day
    }
    return (
        day +
        ' ' +
        pad(value.getUTCHours(), 2) +
        ':' +
        pad(value.getUTCMinutes(), 2) +
        ':' +
        pad(value.getUTCSeconds(), 2) +
        '.' +
        pad(value.getUTCMilliseconds(), 3)
    )
}

/** tsq_date_plus_duration: a date plus a duration, as the date functions add it (see plusDuration) */
export function datePlusDuration(value: unknown, duration: unknown, sign: unknown): string | null {
    return plusDuration(value, duration, sign, true)
}

/** tsq_datetime_plus_duration: a date and time plus a duration, as the date functions add it (see plusDuration) */
export function dateTimePlusDuration(value: unknown, duration: unknown, sign: unknown): string | null {
    return plusDuration(value, duration, sign, false)
}

/** tsq_instant_plus_duration: an instant (its date and time in UTC) plus a duration of hours and smaller units */
export function instantPlusDuration(value: unknown, duration: unknown, sign: unknown): string | null {
    if (durationPart(duration, 'M') || durationPart(duration, 'D')) {
        throw new Error('tsq_instant_plus_duration: an instant takes only a duration of hours and smaller units')
    }
    return plusDuration(value, duration, sign, false)
}

/**
 * tsq_duration_round_of: the duration from one date and time to another (their texts, YYYY-MM-DD HH:MM:SS.SSS, as the
 * date functions write them) rounded to the calendar, as tsq_duration_round of their parts
 */
export function durationRoundOf(
    one: unknown,
    two: unknown,
    largestUnit: unknown,
    smallestUnit: unknown,
    increment: unknown,
    mode: unknown,
    negation: unknown,
): unknown {
    const a = dateTimeParts(one)
    const b = dateTimeParts(two)
    if (!a || !b) {
        return null
    }
    return durationRound(a.year, a.month, a.day, a.nanoseconds, b.year, b.month, b.day, b.nanoseconds, largestUnit, smallestUnit, increment, mode, negation)
}

/** The year, the month, the day and the nanoseconds of the day of a text YYYY-MM-DD HH:MM:SS.SSS, or undefined */
function dateTimeParts(value: unknown): { year: number; month: number; day: number; nanoseconds: number } | undefined {
    if (value === null || value === undefined) {
        return undefined
    }
    const match = /^(-?\d+)-(\d\d)-(\d\d)(?:[ T](\d\d):(\d\d):(\d\d)(?:\.(\d+))?)?/.exec(String(value as unknown))
    if (!match) {
        return undefined
    }
    const milliseconds = Number((match[7] ?? '').padEnd(3, '0').slice(0, 3))
    const seconds = Number(match[4] ?? 0) * 3600 + Number(match[5] ?? 0) * 60 + Number(match[6] ?? 0)
    return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]), nanoseconds: (seconds * 1000 + milliseconds) * 1000000 }
}

/** tsq_duration_sum: two ISO 8601 texts of durations added (sign 1) or subtracted (-1), as tsq_duration_add of their parts */
export function durationSum(one: unknown, two: unknown, sign: unknown): string | null {
    return durationAdd(
        durationPart(one, 'largest'),
        durationPart(one, 'days'),
        durationPart(one, 'S'),
        durationPart(one, 'N'),
        durationPart(two, 'largest'),
        durationPart(two, 'days'),
        durationPart(two, 'S'),
        durationPart(two, 'N'),
        sign,
    )
}

/** tsq_duration_total_of: the ISO 8601 text of a duration in a unit, as tsq_duration_total of its parts */
export function durationTotalOf(value: unknown, year: unknown, month: unknown, dayOfMonth: unknown, unit: unknown): number | null {
    return durationTotal(
        durationPart(value, 'M'),
        durationPart(value, 'weeks'),
        durationPart(value, 'days'),
        durationPart(value, 'S'),
        durationPart(value, 'N'),
        year,
        month,
        dayOfMonth,
        unit,
    )
}

/** The days from 1970-01-01 to a date plus a number of weeks, months or years ('week', 'month', 'year'), the day kept in the month */
function unitsFrom(year: number, month: number, day: number, days: number, unit: string, units: number): number {
    return unit === 'week' ? days + 7 * units : daysOfDatePlusMonths(year, month, day, unit === 'month' ? units : 12 * units)
}
