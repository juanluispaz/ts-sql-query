import { operationsThatNeedParenthesis, type OperationsThatNeedParenthesis } from '../../sqlBuilders/operationsThatNeedParenthesis.js'

/** The operations of MariaDB and MySQL whose SQL is wrapped in parenthesis when it is an operand of another operation */
export const mySqlMariaDBOperationsThatNeedParenthesis: OperationsThatNeedParenthesis = {
    ...operationsThatNeedParenthesis,
    // `concat(...)`, a self-contained call
    _concat: false,
    // Both spellings of `_concatIgnoringNull` (`concat_ws(...)` / `concat(...)`) are self-contained calls, so neither
    // needs wrapping as an operand.
    _concatIgnoringNull: false,
    _is: true,
    _day: true,
    // `_millisecond` is written as a self-contained call, so it never needs the wrapping the base's trailing
    // `% 1000` form asks for.
    _millisecond: false,
    // `weekday(...) + 1`
    _dayOfWeek: true,
    // `timestamp(date, time)`, a self-contained call
    _toPlainDateTimeAt: false,
    // `cast(...) * 1000`
    _epochNanoseconds: true,
    // `date_add(...)`, `sec_to_time(...)`
    _addDuration: false,
    _subtractDuration: false,
    _addDurationRejecting: false,
    _subtractDurationRejecting: false,
    // An instant computed on its wall clock in UTC: `date_add(...)`, which delimits itself
    _roundInstant: false,
    _instantAddDuration: false,
    _instantSubtractDuration: false,
    _instantFromEpochMilliseconds: false,
    _instantFromEpochNanoseconds: false,
}
