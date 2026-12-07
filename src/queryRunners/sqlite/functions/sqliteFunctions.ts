/*
 * The SQL functions the library may write on SQLite, in JavaScript, for the query runners that register them on their
 * driver (registerSqliteFunctions):
 *
 * - The functions of SQLite's decimal extension (ext/misc/decimal.c) the decimal strategies with functions write:
 *   decimal_add, decimal_sub, decimal_mul, decimal_cmp and decimal_sum, with the results of the extension. decimal_add
 *   and decimal_sub keep the largest scale, decimal_mul keeps the decimals of both operands but trims the zeros at the
 *   end down to the smaller scale, decimal_sum keeps the largest scale, is 0 when every value is null and null without
 *   rows, decimal_cmp gives -1, 0 or 1, a null operand gives null, and a zero keeps the sign of the operation that gave
 *   it ('-0.00'). The extension's decimal_add and decimal_sub fail with "out of memory" on a null operand; these return
 *   null (the library never sends them one).
 * - The functions of the library the decimal extension doesn't have, named with the prefix of the library (tsq_) so no
 *   function of SQLite or of an extension has their name: tsq_decimal_key, tsq_decimal_abs, tsq_decimal_ceil,
 *   tsq_decimal_floor, tsq_decimal_round, tsq_decimal_mod, tsq_decimal_min and tsq_decimal_max.
 * - The functions of SQLite's uuid extension (ext/misc/uuid.c) the uuid strategy 'uuid-extension' writes: uuid,
 *   uuid_str and uuid_blob. uuid() generates a version 7 UUID (the extension generates a version 4), whose text and
 *   whose blob sort by the time they were generated.
 * - tsq_ci_replace, a case-insensitive replace, for replaceAllInsensitive with libraryFunctions 'installed'.
 * - tsq_utc_of_epoch, the date and time in UTC of a number of units since the epoch, with libraryFunctions 'installed'.
 * - tsq_date_with, a date with some of its fields given, with libraryFunctions 'installed'.
 * - tsq_day_in_month_or_error, for Temporal's overflow 'reject', with libraryFunctions 'installed'.
 * - tsq_duration_negated, the ISO 8601 text of a duration negated, with libraryFunctions 'installed'.
 * - tsq_date_plus_duration, tsq_datetime_plus_duration and tsq_instant_plus_duration, a value plus a duration of the
 *   query given whole, as their text, with libraryFunctions 'installed'.
 * - tsq_duration_round_of, tsq_duration_round of two dates and times given whole, as their text, with
 *   libraryFunctions 'installed'.
 * - tsq_duration_sum and tsq_duration_total_of, tsq_duration_add and tsq_duration_total of durations given whole, as
 *   their ISO 8601 text, with libraryFunctions 'installed'.
 * - tsq_round_to, an integer (given as its text) rounded to a multiple of a step in a rounding mode of Temporal, as
 *   its text, for the rounding of a time and of a difference with libraryFunctions 'installed'.
 * - tsq_zoned_wall, the date and time of the RFC 9557 text of a zoned date and time, the text before its offset, for
 *   the date and time and the parts of a zoned date and time with libraryFunctions 'installed'.
 * - tsq_duration_part, a part of the ISO 8601 text of a duration, to add or subtract a duration kept as its text.
 * - tsq_duration_text, the ISO 8601 text of a duration of its fields, to write a duration a query computes (until,
 *   since).
 * - tsq_duration_round, the duration from one date and time to another rounded to the calendar, as Temporal's until
 *   with a largest unit of weeks, months or years and a rounding.
 *
 * How they are registered, and why:
 *
 * - Every function but uuid() is deterministic: the same arguments give the same result. They are registered as
 *   deterministic, which SQLite requires to use a function in an index on an expression, a partial index or a generated
 *   column (an index on tsq_decimal_key(column) serves the comparisons of an exact decimal). uuid() isn't: each call
 *   gives a new value.
 * - None is registered as direct only (SQLITE_DIRECTONLY): that flag forbids a function in views, triggers, CHECK
 *   constraints, defaults and indexes, which is where a user may want these.
 * - On sqlite-wasm the deterministic ones are also innocuous (SQLITE_INNOCUOUS: no side effects, nothing but their
 *   arguments), so a database with trusted_schema off still uses them in its schema; the other drivers have no such
 *   option. On sqlite-wasm the number of arguments is given explicitly, because it would otherwise be taken from the
 *   length of the JavaScript function.
 * - decimal_sum is also a window function (it can take out a row that leaves the frame). tsq_decimal_min and
 *   tsq_decimal_max aren't: taking out a row needs every value of the frame in the state, and the same registration is
 *   the plain aggregate, whose state would then grow with the whole group.
 * - registerSqliteFunctions reads the functions the database already has (pragma function_list) once, when it is
 *   called: it is a setup call the user makes, not a query added to the ones the user runs.
 * - A decimal function the database already has with the same name and number of arguments (the real decimal
 *   extension, written in C, exact and faster) is left as it is, and so is a tsq_ci_replace the user registered (it may
 *   be a replace on purpose different, like one aware of more of Unicode). The uuid functions are always registered,
 *   replacing the ones the database has: the SQLite of some platforms (macOS) ships the uuid extension, whose uuid()
 *   generates version 4 UUIDs, which don't sort by the time they were generated. The skip option keeps any of them.
 * - uuid() takes the version 7 UUIDs of the runtime only on Bun (Bun.randomUUIDv7), whose UUIDs generated in the same
 *   millisecond keep their order; Node's randomUUIDv7 (node:crypto, Node 24 and later) doesn't keep it (measured:
 *   about half of 100,000 UUIDs generated in a row come out of order), so on Node, and anywhere else, the UUIDs come
 *   from the library's generator, which keeps it.
 */

import type { SqliteFunctionsOptions } from '../../../connections/sqlite/SqliteConfiguration.js'
import {
    decimalAbs,
    decimalAdd,
    decimalCeil,
    decimalChoiceResult,
    decimalCmp,
    decimalFloor,
    decimalKey,
    decimalMaxStep,
    decimalMinStep,
    decimalMod,
    decimalMul,
    decimalRound,
    decimalSub,
    decimalSumInverse,
    decimalSumResult,
    decimalSumStep,
} from './sqliteDecimalFunctions.js'
import { uuidBlob, uuidStr, uuidV7 } from './sqliteUuidFunctions.js'
import {
    dateTimePlusDuration,
    datePlusDuration,
    dateWith,
    dayInMonthOrError,
    durationAdd,
    durationNegated,
    durationPart,
    durationRound,
    durationRoundOf,
    durationSum,
    durationText,
    durationTotal,
    durationTotalOf,
    instantPlusDuration,
    roundTo,
    utcOfEpoch,
    zonedWall,
} from './sqliteTemporalFunctions.js'

/** A scalar SQL function */
interface SqliteScalarFunction {
    readonly name: string
    readonly arity: number
    readonly deterministic: boolean
    /** Registered even when the database already has a function with its name and number of arguments */
    readonly replacesExisting?: boolean | undefined
    readonly fn: (...args: unknown[]) => unknown
}

/**
 * An aggregate SQL function, whose state starts as null for each group. With inverse, it is also a window function:
 * inverse takes out of the state a row that leaves the frame, and result gives the value of the current frame too.
 */
interface SqliteAggregateFunction {
    readonly name: string
    readonly arity: number
    readonly step: (state: any, value: unknown) => any
    readonly inverse?: ((state: any, value: unknown) => any) | undefined
    readonly result: (state: any) => unknown
}

// Texts

// The pattern of the last text looked for: the rows of a query usually look for the same one
let ciReplaceFind = ''
let ciReplacePattern: RegExp | undefined

/**
 * As SQLite's replace, ignoring the case: a null operand gives null. An empty text to look for puts the replacement at
 * every position, as String.prototype.replaceAll does, between the characters as the other databases do (a character
 * of two UTF-16 code units isn't split)
 */
function ciReplace(source: unknown, find: unknown, replacement: unknown): unknown {
    if (source === null || source === undefined || find === null || find === undefined || replacement === null || replacement === undefined) {
        return null
    }
    const findText = String(find as unknown)
    if (findText === '') {
        return replacementAtEveryPosition(String(source as unknown), String(replacement as unknown))
    }
    if (ciReplacePattern === undefined || findText !== ciReplaceFind) {
        ciReplacePattern = new RegExp(findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
        ciReplaceFind = findText
    }
    const replacementText = String(replacement as unknown)
    // In the replacement of a pattern, $ starts a substitution; $$ is a literal $
    return String(source as unknown).replace(ciReplacePattern, replacementText.includes('$') ? replacementText.replaceAll('$', '$$$$') : replacementText)
}

function replacementAtEveryPosition(source: string, replacement: string): string {
    let result = replacement
    for (let i = 0, length = source.length; i < length; i++) {
        const code = source.charCodeAt(i)
        if (code >= 0xd800 && code <= 0xdbff && i + 1 < length) {
            const next = source.charCodeAt(i + 1)
            if (next >= 0xdc00 && next <= 0xdfff) {
                result += source[i]! + source[i + 1]! + replacement
                i++
                continue
            }
        }
        result += source[i]! + replacement
    }
    return result
}

// The functions

const pure = true

const sqliteScalarFunctions: readonly SqliteScalarFunction[] = [
    { name: 'decimal_add', arity: 2, deterministic: pure, fn: decimalAdd as SqliteScalarFunction['fn'] },
    { name: 'decimal_sub', arity: 2, deterministic: pure, fn: decimalSub as SqliteScalarFunction['fn'] },
    { name: 'decimal_mul', arity: 2, deterministic: pure, fn: decimalMul as SqliteScalarFunction['fn'] },
    { name: 'decimal_cmp', arity: 2, deterministic: pure, fn: decimalCmp as SqliteScalarFunction['fn'] },
    { name: 'tsq_decimal_key', arity: 1, deterministic: pure, fn: decimalKey as SqliteScalarFunction['fn'] },
    { name: 'tsq_decimal_abs', arity: 1, deterministic: pure, fn: decimalAbs as SqliteScalarFunction['fn'] },
    { name: 'tsq_decimal_ceil', arity: 1, deterministic: pure, fn: decimalCeil as SqliteScalarFunction['fn'] },
    { name: 'tsq_decimal_floor', arity: 1, deterministic: pure, fn: decimalFloor as SqliteScalarFunction['fn'] },
    { name: 'tsq_decimal_round', arity: 2, deterministic: pure, fn: decimalRound as SqliteScalarFunction['fn'] },
    { name: 'tsq_decimal_mod', arity: 2, deterministic: pure, fn: decimalMod as SqliteScalarFunction['fn'] },
    { name: 'uuid', arity: 0, deterministic: false, replacesExisting: true, fn: uuidV7 },
    { name: 'uuid_str', arity: 1, deterministic: pure, replacesExisting: true, fn: uuidStr as SqliteScalarFunction['fn'] },
    { name: 'uuid_blob', arity: 1, deterministic: pure, replacesExisting: true, fn: uuidBlob as SqliteScalarFunction['fn'] },
    { name: 'tsq_ci_replace', arity: 3, deterministic: pure, fn: ciReplace as SqliteScalarFunction['fn'] },
    { name: 'tsq_round_to', arity: 3, deterministic: pure, fn: roundTo as SqliteScalarFunction['fn'] },
    { name: 'tsq_zoned_wall', arity: 1, deterministic: pure, fn: zonedWall as SqliteScalarFunction['fn'] },
    { name: 'tsq_duration_part', arity: 2, deterministic: pure, fn: durationPart as SqliteScalarFunction['fn'] },
    { name: 'tsq_duration_text', arity: 8, deterministic: pure, fn: durationText as SqliteScalarFunction['fn'] },
    { name: 'tsq_duration_round', arity: 13, deterministic: pure, fn: durationRound as SqliteScalarFunction['fn'] },
    { name: 'tsq_duration_total', arity: 9, deterministic: pure, fn: durationTotal as SqliteScalarFunction['fn'] },
    { name: 'tsq_duration_add', arity: 9, deterministic: pure, fn: durationAdd as SqliteScalarFunction['fn'] },
    { name: 'tsq_utc_of_epoch', arity: 2, deterministic: pure, fn: utcOfEpoch as SqliteScalarFunction['fn'] },
    { name: 'tsq_date_with', arity: 5, deterministic: pure, fn: dateWith as SqliteScalarFunction['fn'] },
    { name: 'tsq_day_in_month_or_error', arity: 2, deterministic: pure, fn: dayInMonthOrError as SqliteScalarFunction['fn'] },
    { name: 'tsq_duration_negated', arity: 1, deterministic: pure, fn: durationNegated as SqliteScalarFunction['fn'] },
    { name: 'tsq_date_plus_duration', arity: 3, deterministic: pure, fn: datePlusDuration as SqliteScalarFunction['fn'] },
    { name: 'tsq_datetime_plus_duration', arity: 3, deterministic: pure, fn: dateTimePlusDuration as SqliteScalarFunction['fn'] },
    { name: 'tsq_instant_plus_duration', arity: 3, deterministic: pure, fn: instantPlusDuration as SqliteScalarFunction['fn'] },
    { name: 'tsq_duration_round_of', arity: 7, deterministic: pure, fn: durationRoundOf as SqliteScalarFunction['fn'] },
    { name: 'tsq_duration_sum', arity: 3, deterministic: pure, fn: durationSum as SqliteScalarFunction['fn'] },
    { name: 'tsq_duration_total_of', arity: 5, deterministic: pure, fn: durationTotalOf as SqliteScalarFunction['fn'] },
]

const sqliteAggregateFunctions: readonly SqliteAggregateFunction[] = [
    { name: 'decimal_sum', arity: 1, step: decimalSumStep, inverse: decimalSumInverse, result: decimalSumResult },
    { name: 'tsq_decimal_min', arity: 1, step: decimalMinStep, result: decimalChoiceResult },
    { name: 'tsq_decimal_max', arity: 1, step: decimalMaxStep, result: decimalChoiceResult },
]

/** A function of the database, as pragma function_list gives it */
interface SqliteFunctionOfTheDatabase {
    readonly name: unknown
    readonly narg: unknown
}

/**
 * The functions to register: the ones of the library that the options don't skip, except the ones the database already
 * has with the same name and number of arguments (a function with a variable number of arguments, narg -1, takes any)
 * and that don't replace an existing one (the uuid functions do). readFunctions runs sqliteFunctionListQuery on the
 * database; when the list can't be read, every one the options don't skip.
 */
export function sqliteFunctionsToRegister(
    readFunctions: () => unknown,
    options: SqliteFunctionsOptions | undefined,
): { scalar: SqliteScalarFunction[]; aggregate: SqliteAggregateFunction[] } {
    let existing: readonly SqliteFunctionOfTheDatabase[] | undefined
    try {
        existing = readFunctions() as SqliteFunctionOfTheDatabase[]
    } catch {
        existing = undefined
    }
    const skip = new Set<string>()
    const skipped = options?.skip ?? []
    for (let i = 0, length = skipped.length; i < length; i++) {
        skip.add(skipped[i]!.toLowerCase())
    }
    const scalar: SqliteScalarFunction[] = []
    for (let i = 0, length = sqliteScalarFunctions.length; i < length; i++) {
        const fn = sqliteScalarFunctions[i]!
        if (fn.replacesExisting ? !skip.has(fn.name) : !isSkippedOrInTheDatabase(skip, existing, fn.name, fn.arity)) {
            scalar.push(fn)
        }
    }
    const aggregate: SqliteAggregateFunction[] = []
    for (let i = 0, length = sqliteAggregateFunctions.length; i < length; i++) {
        const fn = sqliteAggregateFunctions[i]!
        if (!isSkippedOrInTheDatabase(skip, existing, fn.name, fn.arity)) {
            aggregate.push(fn)
        }
    }
    return { scalar, aggregate }
}

function isSkippedOrInTheDatabase(
    skip: ReadonlySet<string>,
    existing: readonly SqliteFunctionOfTheDatabase[] | undefined,
    name: string,
    arity: number,
): boolean {
    if (skip.has(name)) {
        return true
    }
    if (existing) {
        for (let i = 0, length = existing.length; i < length; i++) {
            const fn = existing[i]!
            if (String(fn.name).toLowerCase() === name && (Number(fn.narg) === arity || Number(fn.narg) === -1)) {
                return true
            }
        }
    }
    return false
}

/** The query that lists the functions of the database, run once by registerSqliteFunctions */
export const sqliteFunctionListQuery = 'select name, narg from pragma_function_list'
