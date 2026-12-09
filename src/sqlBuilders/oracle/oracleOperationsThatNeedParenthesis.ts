import { operationsThatNeedParenthesis, type OperationsThatNeedParenthesis } from '../operationsThatNeedParenthesis.js'

/** The operations of Oracle whose SQL is wrapped in parenthesis when it is an operand of another operation */
export const oracleOperationsThatNeedParenthesis: OperationsThatNeedParenthesis = {
    ...operationsThatNeedParenthesis,
    epochMilliseconds: true,
    // `(trunc(...) - date '1970-01-01') * ... + to_number(...)`
    epochNanoseconds: true,
    // `millisecond` is written as a self-contained call, so it never needs the wrapping the base's trailing
    // `% 1000` form asks for.
    millisecond: false,
    dayOfWeekFromSunday: true,
    // `trunc(x) - trunc(x, 'IW') + 1`
    dayOfWeek: true,
    // `mod(...)`, a self-contained call
    microsecond: false,
    // `timestamp '1970-01-01 00:00:00' + (...)`
    toPlainTime: true,
    // `cot` is written as the compound expression `1 / tan(x)` (Oracle has no native COT function), so it must be
    // parenthesised when used as an operand of another operation.
    cot: true,
    // `sign(x) * power(abs(x), 1.0e0 / 3.0e0)`
    cbrt: true,
    // `(... - ...) * 24`, `(...) * 1000000000`
    zonedHoursInDay: true,
    zonedOffsetNanoseconds: true,
    // `replaceAll`/`replaceAllInsensitive` append a trailing `collate USING_NLS_COMP` reset whenever
    // `replaceCollation`/`insensitiveCollation` forces a collation. That trailing `collate` binds looser than the
    // operators — and than an outer `replace`'s own forced collation — that embed it, so the whole expression must be
    // wrapped when used as an operand. Without this, chaining (`replaceAll().replaceAll()`, `replaceAll().collate()`,
    // `replaceAll().replaceAllInsensitive()`) writes two adjacent `collate` clauses — `... collate USING_NLS_COMP collate
    // BINARY` — which Oracle rejects (`ORA-00907: missing right parenthesis`). A parenthesised double collate is valid,
    // so this is only registered on the dialects that add the reset (Oracle and SQL Server), never on the base (MariaDB,
    // MySQL, PostgreSQL and SQLite write a bare `replace(...)` with no trailing collate, so wrapping it would only add
    // noise).
    replaceAll: true,
    replaceAllInsensitive: true,
    // An instant computed on its wall clock in UTC: `from_tz(...)`, which delimits itself
    roundInstant: false,
    instantAddDuration: false,
    instantSubtractDuration: false,
    instantFromEpochMilliseconds: false,
    instantFromEpochNanoseconds: false,
    // `from_tz(...) at time zone z`, which binds looser than an operator after it
    instantToZoned: true,
    plainDateTimeToZoned: true,
    zonedOfWallClockIn: true,
    zonedAddDuration: true,
    zonedSubtractDuration: true,
    zonedAddDurationRejecting: true,
    zonedSubtractDurationRejecting: true,
    zonedRoundToDay: true,
}
