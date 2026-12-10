import { operationsThatNeedParenthesis, type OperationsThatNeedParenthesis } from '../operationsThatNeedParenthesis.js'

/** The operations of SQLite whose SQL is wrapped in parenthesis when it is an operand of another operation */
export const sqliteOperationsThatNeedParenthesis: OperationsThatNeedParenthesis = {
    ...operationsThatNeedParenthesis,
    // `1 / tan(x)`
    cot: true,
    // `(cast(strftime('%w', x) as integer) + 6) % 7 + 1`
    dayOfWeek: true,
    // `sign(x) * power(abs(x), 1.0e0 / 3.0e0)`
    cbrt: true,
    // `'M' || strftime('%m', x)`
    monthCode: true,
    // `case … end`, which delimits itself
    microsecond: false,
    // A call of a date function of SQLite
    toPlainDateTimeAt: false,
    // A call of a date function of SQLite
    addDuration: false,
    subtractDuration: false,
    addDurationRejecting: false,
    subtractDurationRejecting: false,
    // An instant computed on its wall clock in UTC: a call of a date function of SQLite, or `case … end`, which delimits itself
    roundInstant: false,
    instantAddDuration: false,
    instantSubtractDuration: false,
    instantFromEpochMilliseconds: false,
    instantFromEpochNanoseconds: false,
}
