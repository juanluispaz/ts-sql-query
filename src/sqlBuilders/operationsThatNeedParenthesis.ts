import type { OperationName } from '../nodes/queryPart.js'

// The base list, the one of PostgreSQL

/** Whether the SQL of each operation is wrapped in parenthesis when it is an operand of another operation */
export type OperationsThatNeedParenthesis = { readonly [operation in OperationName]?: boolean | undefined }

export const operationsThatNeedParenthesis: OperationsThatNeedParenthesis = {
    // The predicates (`is null`, `in`, `like`, `between`, `not`) bind looser than `=` on SQLite, MySQL and MariaDB, or
    // at its level from the left, and `is null` looser than `=` on PostgreSQL: `flag = priority is null` is
    // `(flag = priority) is null` there
    isNull: true,
    isNotNull: true,
    inList: true,
    notInList: true,
    like: true,
    notLike: true,
    likeInsensitive: true,
    notLikeInsensitive: true,
    startsWith: true,
    notStartsWith: true,
    endsWith: true,
    notEndsWith: true,
    startsWithInsensitive: true,
    notStartsWithInsensitive: true,
    endsWithInsensitive: true,
    notEndsWithInsensitive: true,
    contains: true,
    notContains: true,
    containsInsensitive: true,
    notContainsInsensitive: true,
    between: true,
    notBetween: true,
    negate: true,
    notExists: true,
    equals: true,
    notEquals: true,
    is: true,
    isNot: true,
    equalsInsensitive: true,
    notEqualsInsensitive: true,
    lessThan: true,
    greaterThan: true,
    lessOrEqual: true,
    greaterOrEqual: true,
    and: true,
    or: true,
    concat: true,
    // Same as `concat`: the base spelling is the `||` operator (plus a `coalesce` per nullable operand), so it must be
    // wrapped when embedded as an operand. A dialect that writes a self-contained call sets it back to false.
    concatIgnoringNull: true,
    add: true,
    subtract: true,
    multiply: true,
    divide: true,
    modulo: true,
    fragment: true,
    // The date-part family below is written in PostgreSQL's form, and PostgreSQL is the dialect that reaches it (it
    // declares no override of its own). Both of these write a trailing operator (`- 1`, `% 1000`), so they need wrapping
    // when embedded. A dialect whose override is a self-contained call sets these back to false.
    monthFromZero: true,
    daysInYearOf: true,
    inLeapYearOf: true,
    millisecond: true,
    microsecond: true,
    // A date plus a time of the day (`date + time`)
    toPlainDateTimeAt: true,
    // A date or a time plus or minus an interval (`x + $1::interval`)
    addDuration: true,
    subtractDuration: true,
    addDurationRejecting: true,
    subtractDurationRejecting: true,
    // An instant computed on its wall clock in UTC: a date and time plus an interval (`x + $1::interval`), or that at
    // time zone 'UTC' outside UTC
    roundInstant: true,
    instantAddDuration: true,
    instantSubtractDuration: true,
    instantFromEpochMilliseconds: true,
    instantFromEpochNanoseconds: true,
    // A zoned date and time computed on its wall clock in UTC: `(<utc>) at time zone 'UTC'`, which binds tighter than
    // the operators it is embedded in only by its left
    plainDateTimeToZoned: true,
    zonedOfWallClockIn: true,
    // `to_char(...) || '[UTC]'`
    instantToZoned: true,
    zonedAddDuration: true,
    zonedSubtractDuration: true,
    zonedAddDurationRejecting: true,
    zonedSubtractDurationRejecting: true,
    zonedRoundToDay: true,
    // `<x> collate <name>` binds looser than the operators it is embedded in, so it needs wrapping when used as an
    // operand (`(x collate name) = …`). The receiver's own parenthesis is handled by `appendSqlParenthesis` inside
    // `collate`.
    collate: true,
}
