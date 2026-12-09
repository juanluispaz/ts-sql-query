import { operationsThatNeedParenthesis, type OperationsThatNeedParenthesis } from '../operationsThatNeedParenthesis.js'

/** The operations of MariaDB and MySQL whose SQL is wrapped in parenthesis when it is an operand of another operation */
export const mySqlMariaDBOperationsThatNeedParenthesis: OperationsThatNeedParenthesis = {
    ...operationsThatNeedParenthesis,
    // `concat(...)`, a self-contained call
    concat: false,
    // Both spellings of `concatIgnoringNull` (`concat_ws(...)` / `concat(...)`) are self-contained calls, so neither
    // needs wrapping as an operand.
    concatIgnoringNull: false,
    is: true,
    day: true,
    // `millisecond` is written as a self-contained call, so it never needs the wrapping the base's trailing
    // `% 1000` form asks for.
    millisecond: false,
    // `weekday(...) + 1`
    dayOfWeek: true,
    // `dayofweek(...) - 1`
    dayOfWeekFromSunday: true,
    // `sign(x) * power(abs(x), 1.0e0 / 3.0e0)`
    cbrt: true,
    // `timestamp(date, time)`, a self-contained call
    toPlainDateTimeAt: false,
    // `cast(...) * 1000`
    epochNanoseconds: true,
    // `date_add(...)`, `sec_to_time(...)`
    addDuration: false,
    subtractDuration: false,
    addDurationRejecting: false,
    subtractDurationRejecting: false,
    // An instant computed on its wall clock in UTC: `date_add(...)`, which delimits itself
    roundInstant: false,
    instantAddDuration: false,
    instantSubtractDuration: false,
    instantFromEpochMilliseconds: false,
    instantFromEpochNanoseconds: false,
}
