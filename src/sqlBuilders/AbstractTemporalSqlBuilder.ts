import { instantRoundingOf } from '../typeSystem/temporalOptions/instantOptions.js'
import type { SqlBuildContext } from './SqlBuildContext.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { isUtcTimeZoneName } from '../queryRunners/processTimeZone.js'
import { durationSqlDataTypeOf, temporalFieldsOf } from '../typeSystem/sqlFamilyQuestions.js'
import type { DurationTotalDate, DurationTotalUnit } from '../typeSystem/temporalOptions/durationTotal.js'
import { SqlOperationOfPart2Node } from '../nodes/operations.js'
import { temporalIfAvailable } from '../values/temporal/temporal.js'
import { dateOfCalendarPart } from '../nodes/dateOfCalendarValue.js'
import {
    durationIsoText,
    durationOfArgument,
    durationOfParts,
    durationPartsFor,
    isZeroDuration,
    type DurationParts,
    type DurationPartsSql,
} from '../values/temporal/durationValues.js'
import {
    hasFieldOfTheQuery,
    isFieldOfTheQuery,
    plainTemporalFieldsOf,
    type PlainTemporalFieldOfQuery,
    type PlainTemporalFields,
} from '../typeSystem/temporalOptions/plainTemporalFields.js'
import { dateOfStoredTimesOf, dayOfStoredYearMonthsOf, yearOfStoredMonthDaysOf } from '../values/temporal/temporalReference.js'
import { plainTemporalRoundingOf, type PlainTemporalRounding } from '../typeSystem/temporalOptions/plainTemporalRounding.js'
import type { ZonedInterpretation } from '../typeSystem/temporalOptions/zonedOptions.js'
import { plainTemporalDifferenceOf } from '../typeSystem/temporalOptions/plainTemporalDifference.js'
import { reusedConstOf } from '../nodes/constants.js'
import { classOf, sqlDataTypeOf } from '../nodes/adaptedTypeClass.js'
import { isIntClass, isPlainYearMonthClass } from '../typeSystem/familyQuestions.js'
import { durationFieldsOf, unexpectedDurationField, withFieldsOf, type DurationFieldsGiven } from '../nodes/durationOfFields.js'
import { registeredDataType } from '../typeSystem/dataTypeRegistry.js'
import {
    durationComputedFrom,
    isDurationSum,
    withChangesOnlyWholeTime,
    durationFieldNamesInOrder,
    durationOfFieldsHasPart,
    groupedSql,
    isFieldGivenBefore,
    largestFieldOf,
    nanosecondsOfNumberFields,
    nanosecondsOfUnit,
    negatedSql,
    secondsOfNanosecondsText,
    secondsOfNumberFields,
    secondsWithFraction,
    timeOfDurationFieldsIsOfTheQuery,
    unitIndex,
    type DurationField,
    type PlainTemporalDifferenceSql,
    type ZonedDurationPartsSql,
} from './temporalSql.js'
import { AbstractExpressionsSqlBuilder } from './AbstractExpressionsSqlBuilder.js'
import { SqlPart } from '../nodes/queryPart.js'
import { ColumnNode } from '../nodes/column.js'
import { ValueSourceNode, nodeOf } from '../nodes/ValueSourceNode.js'
import type { ConnectionConfiguration } from '../queryRunners/QueryRunner.js'
import { valueForMessage } from '../errors/valueForMessage.js'

export abstract class AbstractTemporalSqlBuilder<
    CONFIG extends ConnectionConfiguration = ConnectionConfiguration,
> extends AbstractExpressionsSqlBuilder<CONFIG> {
    // The date-part family. PostgreSQL is the dialect that reaches it — it declares no
    // override of its own — so this family is written in PostgreSQL's form: the
    // `_appendSqlForDatePartArgument` receiver, the `::integer` casts, and `_monthFromZero`'s
    // `- 1`. Every other dialect overrides all of it. Keep it in step with PostgreSQL:
    // it is not dead code, it is the code PostgreSQL runs.
    _day(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(day from ' + this._appendSqlForDatePartArgument(valueSource, context) + ')'
    }
    _epochMilliseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        // Mirrors `Date.getTime()`, so the result is in MILLISECONDS. `extract(epoch …)`
        // answers in seconds, including the fractional part; the digits below a millisecond
        // are dropped, as the Date read drops them (floor, also before 1970)
        return 'floor(extract(epoch from ' + this._appendSqlForDatePartArgument(valueSource, context) + ') * 1000)'
    }
    _year(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(year from ' + this._appendSqlForDatePartArgument(valueSource, context) + ')'
    }
    _monthFromZero(context: SqlBuildContext, valueSource: SqlPart): string {
        // Mirrors `Date.getMonth()`, which is 0-based, while `extract(month …)` is 1-based.
        // The `- 1` is why `_operationsThatNeedParenthesis()._monthFromZero` is registered.
        return 'extract(month from ' + this._appendSqlForDatePartArgument(valueSource, context) + ') - 1'
    }
    _dayOfWeekFromSunday(context: SqlBuildContext, valueSource: SqlPart): string {
        // `dow` (day of week, 0-based from Sunday) matches `Date.getDay()`. It is a
        // PostgreSQL-only field name — a dialect without it must override this.
        return 'extract(dow from ' + this._appendSqlForDatePartArgument(valueSource, context) + ')'
    }
    _hour(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(hour from ' + this._appendSqlForDatePartArgument(valueSource, context) + ')'
    }
    _minute(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(minute from ' + this._appendSqlForDatePartArgument(valueSource, context) + ')'
    }
    _second(context: SqlBuildContext, valueSource: SqlPart): string {
        // `extract(second …)` yields a numeric that INCLUDES the fraction (45.9996), and
        // `numeric::integer` rounds away from zero — so the bare cast reports 46 for
        // :45.9996 and 60 for :59.9996, a value this method's declared type (and the
        // JS `Date.getSeconds()` contract, an integer 0-59) does not allow.
        return 'trunc(extract(second from ' + this._appendSqlForDatePartArgument(valueSource, context) + '))::integer'
    }
    _millisecond(context: SqlBuildContext, valueSource: SqlPart): string {
        // Same rounding cast as `_second`: `extract(millisecond …)` includes the
        // sub-millisecond fraction, so :45.9996 rounds up to 46000, and the `% 1000`
        // then wraps it to 0 instead of 999.
        return 'trunc(extract(millisecond from ' + this._appendSqlForDatePartArgument(valueSource, context) + '))::integer % 1000'
    }
    // The date functions with the semantics of Temporal (plainDate, plainTime, plainDateTime), in PostgreSQL's form, as
    // the family above: every other dialect overrides them
    _month(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(month from ' + this._appendSqlForDatePartArgument(valueSource, context) + ')'
    }
    _dayOfWeek(context: SqlBuildContext, valueSource: SqlPart): string {
        // `isodow`: 1 Monday to 7 Sunday, as Temporal's dayOfWeek
        return 'extract(isodow from ' + this._appendSqlForDatePartArgument(valueSource, context) + ')'
    }
    _dayOfYear(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(doy from ' + this._appendSqlForDatePartArgument(valueSource, context) + ')'
    }
    _microsecond(context: SqlBuildContext, valueSource: SqlPart): string {
        // Temporal's microsecond is the one of the millisecond (0 to 999). `extract(microseconds …)` gives the
        // microseconds of the minute, with a fraction a cast would round
        return 'trunc(extract(microseconds from ' + this._appendSqlForDatePartArgument(valueSource, context) + '))::integer % 1000'
    }
    _toPlainDate(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(' + this._appendSql(valueSource, context, false) + ' as date)'
    }
    /** The code of the month of a date, `'M01'` to `'M12'` */
    _monthCode(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'to_char(' + this._appendSqlForDatePartArgument(valueSource, context) + ', \'"M"MM\')'
    }
    /** The days of the month of the date of a value */
    _daysInMonthOf(context: SqlBuildContext, valueSource: SqlPart): string {
        return "extract(day from date_trunc('month', " + this._appendSqlForDatePartArgument(valueSource, context) + ") + interval '1 month - 1 day')::integer"
    }
    /** The days of the year of the date of a value: the days of its February plus the 337 of the other months */
    _daysInYearOf(context: SqlBuildContext, valueSource: SqlPart): string {
        return '337 + ' + this._daysInMonth(context, this._integerPart(this._year(context, valueSource)), '2')
    }
    /** Whether the year of the date of a value is a leap year: its February has 29 days */
    _inLeapYearOf(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._daysInMonth(context, this._integerPart(this._year(context, valueSource)), '2') + ' = 29'
    }
    /** The months of the year of the date of a value: 12 (null for a null value) */
    _monthsInYearOf(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'case when ' + this._appendSqlForDatePartArgument(valueSource, context) + ' is not null then 12 end'
    }
    /** The month of the year of a date, kept in the date of its reference day (see _temporalReference) */
    _toPlainYearMonth(context: SqlBuildContext, valueSource: SqlPart): string {
        const year = this._integerPart(this._year(context, valueSource))
        const month = this._integerPart(this._month(context, valueSource))
        return this._makeDate(context, year, month, String(this._dayOfStoredYearMonths()))
    }
    /** The day of the month of a date, kept in the date of its reference year (see _temporalReference) */
    _toPlainMonthDay(context: SqlBuildContext, valueSource: SqlPart): string {
        const month = this._integerPart(this._month(context, valueSource))
        const day = this._integerPart(this._day(context, valueSource))
        return this._makeDate(context, String(this._yearOfStoredMonthDays()), month, day)
    }
    /** The day of the date a month of a year is stored in (dayOfStoredYearMonths of the connection, 1 by default) */
    protected _dayOfStoredYearMonths(): number {
        return dayOfStoredYearMonthsOf(this.connectionConfiguration.dayOfStoredYearMonths)
    }
    /** The year of the date a day of a month is stored in (yearOfStoredMonthDays of the connection, 1972 by default) */
    protected _yearOfStoredMonthDays(): number {
        return yearOfStoredMonthDaysOf(this.connectionConfiguration.yearOfStoredMonthDays)
    }
    _toPlainTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(' + this._appendSql(valueSource, context, false) + ' as time)'
    }
    _toPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        // A date at 00:00
        return 'cast(' + this._appendSql(valueSource, context, false) + ' as timestamp)'
    }
    /**
     * The nanoseconds since 1970-01-01T00:00Z of an instant: its seconds since the epoch with their fraction (the
     * microseconds PostgreSQL keeps), exact as a numeric, beyond the 64 bits of an integer too (before 1678, after 2262)
     */
    _epochNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'trunc(extract(epoch from ' + this._appendSqlForDatePartArgument(valueSource, context) + ') * 1000000000)'
    }
    /**
     * The date and time of an instant in the zone of the database: a timestamp, which converts a timestamptz with the
     * zone of the session (the zone of the database), and is the value itself for a column without zone
     */
    _instantToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isDeclaredWithoutZone(valueSource)) {
            return this._appendSql(valueSource, context, false)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + '::timestamp'
    }
    /**
     * Whether the SQL data type the value declares (withSqlDataType on its column) says that it keeps a wall clock, without
     * a zone (`timeZone: 'none'`: a PostgreSQL timestamp, a SQL Server datetime2, an Oracle TIMESTAMP): it is its own date
     * and time in the zone of the database, and nothing takes it from another zone. Without a declaration the column may
     * keep an instant or an offset
     */
    protected _isDeclaredWithoutZone(valueSource: SqlPart): boolean {
        if (!(valueSource instanceof ValueSourceNode)) {
            return false
        }
        const sqlDataType = sqlDataTypeOf(classOf(valueSource.valueSource))
        return sqlDataType?.family === 'datetime' && sqlDataType.timeZone === 'none'
    }
    /**
     * The instant of a date and time, a wall clock of the zone of the database: the same value, which the database
     * completes with the zone of its session where the instant meets a value with zone, or is read
     */
    _toInstant(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendSql(valueSource, context, false)
    }
    /**
     * A localDate as a plainDate, or a localTime as a plainTime: the same value, kept in the same columns, whose digits
     * are the ones the Temporal value has
     */
    _toTemporalValue(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendSql(valueSource, context, false)
    }
    /**
     * A Temporal value as the one with a Date kept in the same columns (a plainDate as a localDate, a plainTime as a
     * localTime, a plainDateTime or an instant as a localDateTime): the same value, which is read as a Date
     */
    _toDateValue(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendSql(valueSource, context, false)
    }
    /**
     * The wall clock in UTC of an instant, where Temporal computes its arithmetic: a value without zone of a database in
     * UTC is it, and so is a timestamptz in a session in UTC
     */
    _instantInUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendSql(valueSource, context, false)
    }
    /** The instant of an integer of milliseconds since 1970-01-01T00:00Z, as Temporal's `Instant.fromEpochMilliseconds` */
    _instantFromEpochMilliseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendInstantOfEpoch(context, valueSource, 86_400_000n, 1_000_000n)
    }
    /** The instant of an integer of nanoseconds since 1970-01-01T00:00Z, as Temporal's `Instant.fromEpochNanoseconds` */
    _instantFromEpochNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendInstantOfEpoch(context, valueSource, 86_400_000_000_000n, 1n)
    }
    /**
     * The instant of a number of units since 1970-01-01T00:00Z (perDay in a day, of nanoseconds each): its wall clock in
     * UTC is the day 1970-01-01 plus the whole days, rounded down, plus the nanoseconds of the rest, which the remainder
     * gives from 0 (the remainder of a division has the sign of the dividend). Integers only: exact in every date the
     * database has
     */
    private _appendInstantOfEpoch(context: SqlBuildContext, valueSource: SqlPart, perDay: bigint, nanoseconds: bigint): string {
        const operand = this._temporalOperand(valueSource)
        const name = this._libraryFunctionsInstalled() ? this._utcOfEpochFunctionName() : undefined
        if (name !== undefined) {
            // Its wall clock in UTC by the function of the library, the number written once
            return this._instantOfUtc(context, this._utcOfEpochSql(name, this._epochOperand(context, operand), this._bigintLiteral(nanoseconds)))
        }
        const day = this._bigintLiteral(perDay)
        const days = this._truncatedDivision('(' + this._epochOperand(context, operand) + ' - ' + this._epochRemainder(context, operand, day) + ')', day)
        const date = this._addDaysToDate(context, this._epochDate(), this._integerOfBigint(days))
        const rest = this._epochRemainder(context, operand, day)
        return this._instantOfUtc(
            context,
            this._dateTimeOfNanoseconds(context, date, nanoseconds === 1n ? rest : rest + ' * ' + this._bigintLiteral(nanoseconds)),
        )
    }
    protected _integerOrNull(value: number | undefined): string {
        return value === undefined ? 'null' : String(value)
    }
    /** A date with some fields (year, month, day, reject) by the function of the library tsq_date_with */
    protected _dateWithFunction(context: SqlBuildContext, valueSource: SqlPart, fields: string): string {
        return 'tsq_date_with(' + this._appendSql(valueSource, context, this._isConstOperand(valueSource)) + ', ' + fields + ')'
    }
    /** The call of the function of the library that gives the wall clock in UTC of a number of units since the epoch */
    protected _utcOfEpochSql(name: string, value: string, unitNanoseconds: string): string {
        return name + '(' + value + ', ' + unitNanoseconds + ')'
    }
    /** The function of the library that gives the wall clock in UTC of a number of units since the epoch; undefined where the SQL is short */
    protected _utcOfEpochFunctionName(): string | undefined {
        return 'tsq_utc_of_epoch'
    }
    /** The rest of a number of units since the epoch after its whole days, from 0 */
    private _epochRemainder(context: SqlBuildContext, valueSource: SqlPart, day: string): string {
        return '(' + this._integerRemainder('(' + this._integerRemainder(this._epochOperand(context, valueSource), day) + ' + ' + day + ')', day) + ')'
    }
    /** An integer of units since the epoch, as an integer of 64 bits, which its products need: an int is cast */
    private _epochOperand(context: SqlBuildContext, valueSource: SqlPart): string {
        if (valueSource instanceof ValueSourceNode && isIntClass(classOf(valueSource.valueSource))) {
            return this._bigintOfInteger(this._appendSql(valueSource, context, false))
        }
        return this._appendSqlParenthesis(valueSource, context, false)
    }
    /** An integer (or a number without fraction) as an integer of 64 bits */
    protected _bigintOfInteger(sql: string): string {
        return 'cast(' + sql + ' as bigint)'
    }
    protected _epochDate(): string {
        return "date '1970-01-01'"
    }
    /**
     * Whether the database computes with the rules of the time zones, which a zonedDateTime needs (Oracle, which also
     * keeps a zone with each value, and PostgreSQL): on the others it is an error of the construction of the query
     */
    _supportZonedDateTimes(): boolean {
        return false
    }
    /*
     * A database without a type for a zoned date and time keeps it as its RFC 9557 text, the one of Temporal's toString
     * (`2024-03-02T12:05:00+01:00[Europe/Madrid]`): its SQL is that text, which gives without the rules of the zones its
     * wall clock, its offset, its zone and its instant (the wall clock minus the offset). Each piece is written by the
     * database from the value source, written again in each place it is used (a parameter can't be repeated by its text)
     */
    /** Whether the functions of the library are in the database (`libraryFunctions`) */
    protected _libraryFunctionsInstalled(): boolean {
        return this.connectionConfiguration.libraryFunctions === 'installed'
    }
    /** The wall clock in UTC of the instant of the RFC 9557 text of a zoned date and time, a value without zone of the database */
    protected _zonedTextUtc(_context: SqlBuildContext, _valueSource: SqlPart): string {
        return this._zonedDateTimeUnsupported()
    }
    /** The wall clock in its zone of the RFC 9557 text of a zoned date and time, a plainDateTime */
    protected _zonedTextWall(_context: SqlBuildContext, _valueSource: SqlPart): string {
        return this._zonedDateTimeUnsupported()
    }
    /** The zone in brackets of the RFC 9557 text of a zoned date and time */
    protected _zonedTextZone(_context: SqlBuildContext, _valueSource: SqlPart): string {
        return this._zonedDateTimeUnsupported()
    }
    /** The offset of the RFC 9557 text of a zoned date and time, `+00:00` for a `Z` */
    protected _zonedTextOffset(_context: SqlBuildContext, _valueSource: SqlPart): string {
        return this._zonedDateTimeUnsupported()
    }
    /** The nanoseconds of the offset of the RFC 9557 text of a zoned date and time, an integer */
    protected _zonedTextOffsetNanoseconds(_context: SqlBuildContext, _valueSource: SqlPart): string {
        return this._zonedDateTimeUnsupported()
    }
    _zonedToInstant(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._zonedKeptAsText()) {
            return this._instantOfUtc(context, this._zonedTextUtc(context, valueSource))
        }
        return this._zonedDateTimeUnsupported()
    }
    _zonedToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._zonedKeptAsText()) {
            return this._zonedTextWall(context, valueSource)
        }
        return this._zonedDateTimeUnsupported()
    }
    _zonedTimeZoneId(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._zonedKeptAsText()) {
            return this._zonedTextZone(context, valueSource)
        }
        return this._zonedDateTimeUnsupported()
    }
    _zonedOffset(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._zonedKeptAsText()) {
            return this._zonedTextOffset(context, valueSource)
        }
        return this._zonedDateTimeUnsupported()
    }
    _zonedOffsetNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._zonedKeptAsText()) {
            return this._zonedTextOffsetNanoseconds(context, valueSource)
        }
        return this._zonedDateTimeUnsupported()
    }
    _instantToZoned(_context: SqlBuildContext, _valueSource: SqlPart, _value: unknown, _typeClass: DataTypeClass): string {
        return this._zonedDateTimeUnsupported()
    }
    _zonedInUtc(_context: SqlBuildContext, _valueSource: SqlPart): string {
        return this._zonedDateTimeUnsupported()
    }
    /*
     * The arithmetic of a zoned date and time, on the databases that compute with zones (_supportZonedDateTimes), written
     * here with the pieces each of them writes in its own way: the instant is computed on its wall clock in UTC (a value
     * without zone), and taken back to its zone (_zonedOfUtc); the wall clock in its zone is the one of that instant
     * there (_zonedWallOfUtc). A database without variables writes an operand again in each place it is used, so a
     * computed one is computed once in a scalar subquery that names it (_zonedComputedOnce)
     */
    /**
     * Whether an operand of a computation of zones is computed once, in a scalar subquery that names it (see
     * _zonedComputedOnce): a computed value, and a parameter (whose placeholder converts the text sent). A column, or a
     * text, is written in each place it is used
     */
    protected _isComputedZonedOperand(operand: unknown): operand is ValueSourceNode {
        // A duration of fields of the query is written by its parts, each where it is used
        return operand instanceof ValueSourceNode && !(operand instanceof ColumnNode) && durationFieldsOf(operand) === undefined
    }
    /** The SQL of an operand of a computation of zones where it is used: the operand, or its name in the scalar subquery that computes it */
    protected _zonedOperandSql(context: SqlBuildContext, operand: SqlPart, name: string): string {
        return this._isComputedZonedOperand(operand) ? 'tsq_z.' + name : this._appendSqlParenthesis(operand, context, false)
    }
    /**
     * The SQL of a computation of zones, with its computed operands (see _isComputedZonedOperand) computed once in
     * a scalar subquery that names them: without variables, a computed value written in each place it is used would be
     * written again in each use of a computation of it, so the text would grow exponentially with each one
     */
    protected _zonedComputedOnce(context: SqlBuildContext, sql: string, operand: unknown, name: string, other?: unknown, otherName?: string): string {
        // A const is written with its type: a column of the subquery has the type of what it selects
        let columns = this._isComputedZonedOperand(operand) ? this._appendSql(operand, context, this._typesTemporalConsts()) + ' as ' + name : ''
        if (other !== undefined && this._isComputedZonedOperand(other)) {
            columns += (columns === '' ? '' : ', ') + this._appendSql(other, context, this._typesTemporalConsts()) + ' as ' + otherName
        }
        return columns === '' ? sql : '(select ' + sql + ' from (select ' + columns + this._fromNoTable() + this._zonedComputedOnceFence() + ') tsq_z)'
    }
    /** What keeps the database from computing a value named in a scalar subquery again in each place it is used (see _zonedComputedOnce) */
    protected _zonedComputedOnceFence(): string {
        return ''
    }
    /** The zone of a zoned date and time (whose SQL where it is used is sql), as _zonedWallOfUtc and _zonedOfUtc take it */
    protected _zonedZoneOf(_context: SqlBuildContext, _zoned: SqlPart, _sql: string): string {
        return this._zonedDateTimeUnsupported()
    }
    /** The wall clock in UTC of a zoned date and time (of its SQL), a value without zone */
    protected _zonedUtcOf(_sql: string): string {
        return this._zonedDateTimeUnsupported()
    }
    /** The wall clock in its zone of a zoned date and time (of its SQL), a value without zone */
    protected _zonedWallOf(_sql: string, _zone: string): string {
        return this._zonedDateTimeUnsupported()
    }
    /** The wall clock in a zone of the instant of a wall clock in UTC */
    protected _zonedWallOfUtc(_utc: string, _zone: string): string {
        return this._zonedDateTimeUnsupported()
    }
    /** The zoned date and time of the instant of a wall clock in UTC, in a zone */
    protected _zonedOfUtc(_utc: string, _zone: string): string {
        return this._zonedDateTimeUnsupported()
    }
    /** An interval of a number of seconds (with their fraction) */
    protected _zonedSecondsInterval(_seconds: string): string {
        return this._zonedDateTimeUnsupported()
    }
    /** The midnight of the day of a wall clock, or of the next day */
    protected _zonedMidnightOf(_wall: string, _nextDay: boolean): string {
        return this._zonedDateTimeUnsupported()
    }
    /** The hours of an interval of days to seconds, with their fraction */
    protected _zonedHoursOf(_interval: string): string {
        return this._zonedDateTimeUnsupported()
    }
    /** A time zone given to toZonedDateTime or toZonedDateTimeISO, as _zonedWallOfUtc and _zonedOfUtc take it */
    protected _zonedTimeZoneSql(_context: SqlBuildContext, _value: unknown): string {
        return this._zonedDateTimeUnsupported()
    }
    /** What _zonedTimeZoneSql receives that isn't a zone: a name Temporal rejects, or a value that isn't a text */
    protected _invalidTimeZone(zone: unknown, cause?: unknown): never {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: zone, typeName: 'zonedDateTime' },
            'Invalid time zone: ' + valueForMessage(zone),
            cause,
        )
    }
    /** A wall clock plus the months and the days of the date of a duration (see ZonedDurationPartsSql), with Temporal's overflow */
    protected _zonedWallPlusDate(_context: SqlBuildContext, _wall: string, _months: string | undefined, _days: string | undefined, _reject: boolean): string {
        return this._zonedDateTimeUnsupported()
    }
    /**
     * The parts of a duration of fields of the query (multiplied by sign) a zoned date and time adds, as
     * ZonedDurationPartsSql has them but its time: the seconds and the nanoseconds apart, each undefined when its fields
     * give nothing. It may have no date only when a field of the query gives it: then the date is added when it isn't 0
     */
    protected _zonedDurationOfFieldsParts(
        context: SqlBuildContext,
        duration: SqlPart,
        sign: 1 | -1,
    ): { months: string | undefined; days: string | undefined; seconds: string | undefined; nanoseconds: string | undefined; hasDate: string | undefined } {
        const fields = durationFieldsOf(duration)!
        const hasMonths = this._durationHasPart(duration, 'M')
        const hasDays = this._durationHasPart(duration, 'D')
        const months = hasMonths ? this._signedDurationTextPart(context, duration, 'M', sign) : undefined
        const days = hasDays ? this._signedDurationTextPart(context, duration, 'D', sign) : undefined
        const seconds = this._durationHasPart(duration, 'S') ? this._signedDurationTextPart(context, duration, 'S', sign) : undefined
        const nanoseconds = this._durationHasPart(duration, 'N') ? this._signedDurationTextPart(context, duration, 'N', sign) : undefined
        // A date given by numbers alone is always a date
        const numberMonths = hasMonths && typeof (fields.years ?? 0) === 'number' && typeof (fields.months ?? 0) === 'number'
        const numberDays = hasDays && typeof (fields.weeks ?? 0) === 'number' && typeof (fields.days ?? 0) === 'number'
        let hasDate: string | undefined
        // With the functions of the library the date is added by the function, which takes no date as no date: the
        // condition isn't written (its parameters would be sent without their place in the SQL)
        if ((hasMonths || hasDays) && !numberMonths && !numberDays && !this._libraryFunctionsInstalled()) {
            hasDate =
                (hasMonths ? this._durationTextPart(context, duration, 'M') + ' <> 0' : '') +
                (hasMonths && hasDays ? ' or ' : '') +
                (hasDays ? this._durationTextPart(context, duration, 'D') + ' <> 0' : '')
        }
        return { months, days, seconds, nanoseconds, hasDate }
    }
    /** The parts of a duration (multiplied by sign) a zoned date and time adds; undefined when it adds nothing */
    protected _zonedDurationParts(_context: SqlBuildContext, _value: unknown, _sign: 1 | -1): ZonedDurationPartsSql | undefined {
        return this._zonedDateTimeUnsupported()
    }
    /** A plainDateTime as the wall clock the computations of zones take */
    protected _zonedWallClockOfPlain(sql: string): string {
        return sql
    }
    /** Whether the zone gives the wall clock at the instant (its wall clock in UTC) */
    private _zonedIsWallClockOf(instant: string, zone: string, wall: string): string {
        return this._zonedWallOfUtc(instant, zone) + ' = ' + wall
    }
    /**
     * A timestamp, or an error of the query: the timestamp plus no day, the day 28 of February 2001 checked (or the 29,
     * which it hasn't, when the day given is 29) minus 28
     */
    private _zonedOrError(context: SqlBuildContext, value: string, day: string): string {
        return this._shiftDays(context, value, '(' + this._validDayOrError(context, '2001', '2', day) + ' - 28)', 'timestamp')
    }
    /** A wall clock in a zone, with Temporal's disambiguation */
    _plainDateTimeToZoned(_context: SqlBuildContext, _valueSource: SqlPart, _value: unknown, _value2: unknown, _typeClass: DataTypeClass): string {
        return this._zonedDateTimeUnsupported()
    }
    /**
     * The zoned date and time a wall clock computed from it refers to (see _zonedOfWallClockIn): the value, or its name
     * in the scalar subquery that computes it
     */
    _zonedOperandReference(context: SqlBuildContext, valueSource: SqlPart): string {
        if (!this._supportZonedDateTimes()) {
            return this._zonedDateTimeUnsupported()
        }
        return this._zonedOperandSql(context, valueSource, 'x')
    }
    /** The hours from the start of its day to the start of the next one, in its zone: Temporal's `hoursInDay` */
    _zonedHoursInDay(_context: SqlBuildContext, _valueSource: SqlPart): string {
        return this._zonedDateTimeUnsupported()
    }
    /** Rounded to a day, as Temporal's `round('day')`: the start of its day or of the next one in its zone */
    _zonedRoundToDay(_context: SqlBuildContext, _valueSource: SqlPart, _value: unknown, _typeClass: DataTypeClass): string {
        return this._zonedDateTimeUnsupported()
    }
    /**
     * A wall clock (the receiver) in the zone of a zoned date and time (the value) with an offset, as Temporal's option
     * `offset` 'use' (the wall clock minus the offset, of the value or the one given) or 'reject' (the same, failing the
     * query when the zone hasn't that offset for that wall clock). With 'prefer' and 'ignore' the wall clock is taken to
     * its zone, as each database does it. The wall clock is computed from the value by its reference (see
     * _zonedOperandReference), so it is written in each place it is used, inside the scalar subquery that computes the
     * value once
     */
    _zonedOfWallClockIn(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, _typeClass: DataTypeClass): string {
        const interpretation = value2 as ZonedInterpretation
        if (!this._supportZonedDateTimes() || (interpretation.offset !== 'use' && interpretation.offset !== 'reject')) {
            return this._zonedDateTimeUnsupported()
        }
        const zoned = this._zonedOperandSql(context, value, 'x')
        const zone = this._zonedZoneOf(context, value, zoned)
        const wall = this._zonedWallClockOfPlain(this._appendSql(valueSource, context, false))
        const offset =
            interpretation.offsetNanoseconds === undefined
                ? '(' + this._zonedWallOf(zoned, zone) + ' - ' + this._zonedUtcOf(zoned) + ')'
                : this._zonedSecondsInterval(secondsOfNanosecondsText(interpretation.offsetNanoseconds))
        const withOffset = '(' + wall + ' - ' + offset + ')'
        const utc =
            interpretation.offset === 'use'
                ? withOffset
                : this._zonedOrError(context, withOffset, 'case when ' + this._zonedIsWallClockOf(withOffset, zone, wall) + ' then 28 else 29 end')
        return this._zonedComputedOnce(context, this._zonedOfUtc(utc, zone), value, 'x')
    }
    _zonedAddDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        return this._withSignOfDurationFieldsChecked(context, this._appendZonedWithDuration(context, valueSource, value, 1, false), value, 'timestamp')
    }
    _zonedSubtractDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        return this._withSignOfDurationFieldsChecked(context, this._appendZonedWithDuration(context, valueSource, value, -1, false), value, 'timestamp')
    }
    _zonedAddDurationRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        return this._withSignOfDurationFieldsChecked(context, this._appendZonedWithDuration(context, valueSource, value, 1, true), value, 'timestamp')
    }
    _zonedSubtractDurationRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        return this._withSignOfDurationFieldsChecked(context, this._appendZonedWithDuration(context, valueSource, value, -1, true), value, 'timestamp')
    }
    /** A zoned date and time plus a duration (multiplied by sign), as Temporal adds it */
    protected _appendZonedWithDuration(_context: SqlBuildContext, _valueSource: SqlPart, _value: unknown, _sign: 1 | -1, _reject: boolean): string {
        return this._zonedDateTimeUnsupported()
    }
    _zonedUntil(_context: SqlBuildContext, _valueSource: SqlPart, _value: SqlPart, _value2: unknown, _typeClass: DataTypeClass): string {
        return this._zonedDateTimeUnsupported()
    }
    _zonedSince(_context: SqlBuildContext, _valueSource: SqlPart, _value: SqlPart, _value2: unknown, _typeClass: DataTypeClass): string {
        return this._zonedDateTimeUnsupported()
    }
    /** The instant of a wall clock in UTC (see _instantInUtc) */
    protected _instantOfUtc(_context: SqlBuildContext, sql: string): string {
        return sql
    }
    /**
     * The instant rounded as Temporal rounds it: as if it were positive, to a step that divides a day, so its
     * nanoseconds since the midnight in UTC before it are rounded (the receiver is its wall clock in UTC)
     */
    _roundInstant(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const rounding = instantRoundingOf(value)
        if (!rounding) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: typeClass.type },
                'Invalid options to round an instant: ' + valueForMessage(value),
            )
        }
        const tick = this._roundingTick(rounding)
        if (tick === undefined) {
            // A step that divides the smallest unit the database keeps: nothing to round
            return this._instantOfUtc(context, this._appendSql(valueSource, context, false))
        }
        const byFunction = this._dateTimeRoundedByFunction(context, valueSource, rounding, tick)
        if (byFunction !== undefined) {
            return this._instantOfUtc(context, byFunction)
        }
        const date = this._dateOfValue(context, valueSource)
        return this._instantOfUtc(context, this._dateTimeOfTicks(context, date, this._roundedSinceMidnight(context, valueSource, rounding, tick), tick))
    }
    /** The instant plus a duration of the time alone, added to its wall clock in UTC (the receiver) */
    _instantAddDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        return this._appendInstantWithDuration(context, valueSource, value, 1)
    }
    _instantSubtractDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        return this._appendInstantWithDuration(context, valueSource, value, -1)
    }
    /**
     * The instant plus a duration (multiplied by sign), added to its wall clock in UTC (the receiver) as to a date and
     * time. A duration given as a value has only the time (checked when the query is built); a value source may have
     * days or more, which Temporal rejects: the query fails then (see _valueOrErrorWhenDurationHasDays)
     */
    private _appendInstantWithDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, sign: 1 | -1): string {
        const byFunction = this._appendPlusDuration(context, valueSource, value, 'instant', sign)
        if (byFunction !== undefined) {
            return this._instantOfUtc(context, byFunction)
        }
        const sum = this._appendWithDuration(context, valueSource, value, registeredDataType('plainDateTime'), sign)
        if (!(value instanceof ValueSourceNode)) {
            return this._instantOfUtc(context, sum)
        }
        if (durationFieldsOf(value)) {
            // Its fields are of the time alone
            return this._instantOfUtc(context, this._withSignOfDurationFieldsChecked(context, sum, value, 'timestamp'))
        }
        return this._instantOfUtc(context, this._valueOrErrorWhenDurationHasDays(context, sum, value))
    }
    /**
     * A date and time, or an error of the query when the duration has days, weeks, months or years: the date and time
     * plus no day, the day 28 of February 2001 checked (or the 29, which it hasn't, when the duration has them) minus
     * 28. A null duration is no error
     */
    private _valueOrErrorWhenDurationHasDays(context: SqlBuildContext, value: string, duration: SqlPart): string {
        return this._valueOrErrorWhen(context, value, this._durationHasDaysSql(context, duration), 'timestamp')
    }
    /**
     * The value (a date, a time or a date and time, as fields says), or an error of the query when the condition holds,
     * as Temporal throws: the value plus no day, the day 28 of February 2001 checked (or the 29, which it hasn't, when
     * the condition holds) minus 28. A null condition is no error
     */
    protected _valueOrErrorWhen(context: SqlBuildContext, value: string, condition: string, fields: 'date' | 'time' | 'timestamp'): string {
        const day = 'case when ' + condition + ' then 29 else 28 end'
        return this._shiftDays(context, value, '(' + this._validDayOrError(context, '2001', '2', day) + ' - 28)', fields)
    }
    /** The condition that a duration has days, weeks, months or years: of its ISO 8601 text, its months or days aren't 0 */
    protected _durationHasDaysSql(context: SqlBuildContext, duration: SqlPart): string {
        if (this._isDurationKeptAsText(duration)) {
            return this._durationTextPart(context, duration, 'M') + ' <> 0 or ' + this._durationTextPart(context, duration, 'D') + ' <> 0'
        }
        const interval = this._appendSqlParenthesis(duration, context, false)
        return 'extract(year from ' + interval + ') <> 0 or extract(month from ' + interval + ') <> 0 or extract(day from ' + interval + ') <> 0'
    }
    _toPlainDateTimeAt(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        // A date plus a time of the day is the timestamp of that day at that time; a time given as a value is sent with
        // its type, which the operator needs
        return this._appendSqlParenthesisExcluding(valueSource, context, '_toPlainDateTimeAt', false) + ' + ' + this._appendPlainTimeOperand(context, value)
    }
    /** The time of the day of `toPlainDateTime(time)`: a value source as it is, a value as a plainTime with its type */
    protected _appendPlainTimeOperand(context: SqlBuildContext, value: unknown): string {
        return this._appendValueParenthesis(value, context, registeredDataType('plainTime'), true)
    }
    _addDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isPlainYearMonthClass(typeClass) && value instanceof ValueSourceNode) {
            return this._appendYearMonthWithDurationOfQuery(context, valueSource, value, 1)
        }
        const fields = this._temporalFieldsOfDurationOperation(typeClass)
        return this._withSignOfDurationFieldsChecked(
            context,
            this._appendPlusDuration(context, valueSource, value, fields, 1) ?? this._appendWithDuration(context, valueSource, value, typeClass, 1),
            value,
            fields,
        )
    }
    _subtractDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isPlainYearMonthClass(typeClass) && value instanceof ValueSourceNode) {
            return this._appendYearMonthWithDurationOfQuery(context, valueSource, value, -1)
        }
        const fields = this._temporalFieldsOfDurationOperation(typeClass)
        return this._withSignOfDurationFieldsChecked(
            context,
            this._appendPlusDuration(context, valueSource, value, fields, -1) ?? this._appendWithDuration(context, valueSource, value, typeClass, -1),
            value,
            fields,
        )
    }
    /**
     * A month of a year plus a duration of the query (multiplied by sign), as Temporal adds it: its date plus the months
     * of the duration (with its years), in the month they reach; the query fails, as Temporal throws, when the duration
     * has weeks, days or a time
     */
    private _appendYearMonthWithDurationOfQuery(context: SqlBuildContext, valueSource: SqlPart, duration: SqlPart, sign: 1 | -1): string {
        const yearMonth = registeredDataType('plainYearMonth')
        const date = this._hasDurationMonths(duration, yearMonth, 'date', sign)
            ? this._datePlusDurationMonths(context, valueSource, duration, sign)
            : this._appendSql(valueSource, context, false)
        const belowMonths = this._durationHasUnitsBelowMonthsSql(context, duration)
        return this._withSignOfDurationFieldsChecked(
            context,
            belowMonths === undefined ? date : this._valueOrErrorWhen(context, date, belowMonths, 'date'),
            duration,
            'date',
        )
    }
    /**
     * The condition that a duration has weeks, days or a time, which a month of a year doesn't add; undefined when it
     * can't have them: of its ISO 8601 text, its days or its time aren't 0; an interval isn't its months
     */
    protected _durationHasUnitsBelowMonthsSql(context: SqlBuildContext, duration: SqlPart): string | undefined {
        if (durationFieldsOf(duration)) {
            // Of the parts its fields give
            let condition = ''
            if (this._durationHasPart(duration, 'D')) {
                condition += this._durationTextPart(context, duration, 'D') + ' <> 0'
            }
            if (this._durationHasPart(duration, 'S')) {
                condition += (condition === '' ? '' : ' or ') + this._durationTextPart(context, duration, 'S') + ' <> 0'
            }
            if (this._durationHasPart(duration, 'N')) {
                condition += (condition === '' ? '' : ' or ') + this._durationTextPart(context, duration, 'N') + ' <> 0'
            }
            return condition === '' ? undefined : condition
        }
        if (this._isDurationKeptAsText(duration)) {
            return (
                this._durationTextPart(context, duration, 'D') +
                ' <> 0 or ' +
                this._durationTextPart(context, duration, 'S') +
                ' <> 0 or ' +
                this._durationTextPart(context, duration, 'N') +
                ' <> 0'
            )
        }
        const interval = this._appendSqlParenthesis(duration, context, false)
        return "date_trunc('month', " + interval + ') <> ' + interval
    }
    /**
     * A value plus a duration of the query (multiplied by sign) with the function of the library that takes the duration
     * whole, written once, with libraryFunctions installed; undefined for a duration given as a value, without the
     * functions, or where the database has no such function for that value and that duration (see _plusDurationFunction)
     */
    protected _appendPlusDuration(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        fields: 'date' | 'time' | 'timestamp' | 'instant',
        sign: 1 | -1,
    ): string | undefined {
        if (!this._libraryFunctionsInstalled() || !(value instanceof ValueSourceNode) || durationFieldsOf(value)) {
            // A duration of fields of the query is written by its parts, where each one is used
            return undefined
        }
        const duration: SqlPart = value
        const name = this._plusDurationFunction(fields, duration)
        if (name === undefined) {
            return undefined
        }
        return (
            name +
            '(' +
            this._plusDurationOperand(context, valueSource, fields) +
            ', ' +
            this._appendSql(duration, context, false) +
            ', ' +
            sign +
            this._plusDurationExtraArguments(fields) +
            ')'
        )
    }
    /**
     * The function of the library that adds a duration of the query to a date, a time, a date and time or an instant (its
     * wall clock in UTC): undefined where the SQL of the database is short already
     */
    protected _plusDurationFunction(_fields: 'date' | 'time' | 'timestamp' | 'instant', _duration: SqlPart): string | undefined {
        return undefined
    }
    /** The value a function that adds a duration takes */
    protected _plusDurationOperand(context: SqlBuildContext, valueSource: SqlPart, _fields: 'date' | 'time' | 'timestamp' | 'instant'): string {
        return this._appendSql(valueSource, context, this._isConstOperand(valueSource))
    }
    /** The arguments after the sign of a function that adds a duration */
    protected _plusDurationExtraArguments(_fields: 'date' | 'time' | 'timestamp' | 'instant'): string {
        return ''
    }
    /**
     * A date, a time or a date and time plus a duration (multiplied by sign), as Temporal adds it (see DurationParts):
     * PostgreSQL adds an interval with the same rules (the months first, kept in the month, then the days and the
     * time; a time goes round at midnight and takes only the time of the interval), except a date, which takes the
     * whole days of the time (`-PT36H` is minus one day, where the interval would give two)
     */
    protected _appendWithDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass, sign: 1 | -1): string {
        const fields = this._temporalFieldsOfDurationOperation(typeClass)
        // A const is written with its type: next to an interval PostgreSQL can't tell a date, a time or a timestamp
        const typed = this._isConstOperand(valueSource)
        if (!(value instanceof ValueSourceNode)) {
            const parts = this._constantDurationParts(value, typeClass, fields, sign)
            if (isZeroDuration(parts)) {
                return this._appendSql(valueSource, context, false)
            }
            const written = this._appendSqlParenthesis(valueSource, context, typed)
            if (fields === 'date' && parts.months === 0) {
                // A date plus a number of days is a date
                return written + ' + ' + this._appendValue(parts.days, context, registeredDataType('int'), true)
            }
            const interval = this._appendValue(durationOfParts(parts, 'duration'), context, registeredDataType('duration'), true)
            return fields === 'date' ? 'cast(' + written + ' + ' + interval + ' as date)' : written + ' + ' + interval
        }
        const duration = value
        const operator = sign < 0 ? ' - ' : ' + '
        if (durationFieldsOf(duration)) {
            // Written by the parts its fields give, however the database keeps a duration
            return this._appendWithDurationOfFields(context, valueSource, duration, fields, operator, typed)
        }
        if (!this._isDurationKeptAsText(duration)) {
            if (fields !== 'date') {
                return this._appendSqlParenthesis(valueSource, context, typed) + operator + this._appendSqlParenthesis(duration, context, false)
            }
            const interval = this._appendSqlParenthesis(duration, context, false)
            const months = '(extract(year from ' + interval + ') * 12 + extract(month from ' + interval + '))::integer'
            const days =
                '(extract(day from ' + interval + ') + trunc(extract(epoch from ' + interval + " - date_trunc('day', " + interval + ')) / 86400))::integer'
            return (
                'cast(' +
                this._appendSqlParenthesis(valueSource, context, typed) +
                operator +
                'make_interval(months => ' +
                months +
                ', days => ' +
                days +
                ') as date)'
            )
        }
        const months = this._durationTextPart(context, duration, 'M')
        const days = this._durationTextPart(context, duration, 'D')
        const seconds = this._durationTextPart(context, duration, 'S')
        const nanoseconds = this._durationTextPart(context, duration, 'N')
        if (fields === 'date') {
            return (
                'cast(' +
                this._appendSqlParenthesis(valueSource, context, typed) +
                operator +
                'make_interval(months => ' +
                months +
                '::integer, days => (' +
                days +
                ' + trunc(' +
                seconds +
                ' / 86400))::integer) as date)'
            )
        }
        const time = 'secs => ' + seconds + ' + ' + nanoseconds + ' / 1000000000.0'
        const interval =
            fields === 'time' ? 'make_interval(' + time + ')' : 'make_interval(months => ' + months + '::integer, days => ' + days + '::integer, ' + time + ')'
        return this._appendSqlParenthesis(valueSource, context, typed) + operator + interval
    }
    /**
     * A date, a time or a date and time plus a duration of fields of the query (the operator its sign), with only the
     * parts its fields give: a date plus whole days is a date; an interval of the months, the days (with the whole days
     * of the time, for a date) and the seconds otherwise
     */
    private _appendWithDurationOfFields(
        context: SqlBuildContext,
        valueSource: SqlPart,
        duration: SqlPart,
        fields: 'date' | 'time' | 'timestamp',
        operator: string,
        typed: boolean,
    ): string {
        const value = this._appendSqlParenthesis(valueSource, context, typed)
        const hasMonths = fields !== 'time' && this._durationHasPart(duration, 'M')
        const hasDays = fields !== 'time' && this._durationHasPart(duration, 'D')
        const hasSeconds = this._durationHasPart(duration, 'S')
        const hasNanoseconds = fields !== 'date' && this._durationHasPart(duration, 'N')
        if (fields === 'date') {
            const days = this._durationOfFieldsWholeDays(context, duration)
            if (!hasMonths) {
                return days === undefined ? this._appendSql(valueSource, context, false) : value + operator + days
            }
            const interval = 'make_interval(months => ' + this._durationTextPart(context, duration, 'M') + (days === undefined ? '' : ', days => ' + days) + ')'
            return 'cast(' + value + operator + interval + ' as date)'
        }
        let interval = ''
        if (hasMonths) {
            interval += 'months => ' + this._durationTextPart(context, duration, 'M')
        }
        if (hasDays) {
            interval += (interval === '' ? '' : ', ') + 'days => ' + this._durationTextPart(context, duration, 'D')
        }
        if (hasSeconds || hasNanoseconds) {
            const seconds = hasSeconds ? this._durationTextPart(context, duration, 'S') : undefined
            const nanoseconds = hasNanoseconds ? this._durationTextPart(context, duration, 'N') + ' / 1000000000.0' : undefined
            interval +=
                (interval === '' ? '' : ', ') +
                'secs => ' +
                (seconds === undefined ? nanoseconds : nanoseconds === undefined ? seconds : seconds + ' + ' + nanoseconds)
        }
        return interval === '' ? this._appendSql(valueSource, context, false) : value + operator + 'make_interval(' + interval + ')'
    }
    /**
     * The parts of a duration (multiplied by sign) as SQL, in the order months, days, seconds, nanoseconds, each
     * undefined when it adds nothing; undefined when the duration adds nothing. A constant gives its numbers, as
     * parameters; a value source kept as text its parts read with tsq_duration_part (a database with intervals reads
     * the parts of an interval itself). For a date the days take the whole days of the time; for a time only the time
     * counts. With timeInMicroseconds (MariaDB and MySQL) the seconds are the whole time in microseconds, the digits
     * below them dropped, and there are no nanoseconds
     */
    protected _durationPartsSql(
        context: SqlBuildContext,
        value: unknown,
        typeClass: DataTypeClass,
        fields: 'date' | 'time' | 'timestamp',
        sign: 1 | -1,
        timeInMicroseconds: boolean = false,
    ): DurationPartsSql | undefined {
        if (!(value instanceof ValueSourceNode)) {
            const parts = this._constantDurationParts(value, typeClass, fields, sign)
            if (isZeroDuration(parts)) {
                return undefined
            }
            const int = registeredDataType('int')
            return {
                months: parts.months === 0 ? undefined : this._appendValue(parts.months, context, int, false),
                days: parts.days === 0 ? undefined : this._appendValue(parts.days, context, int, false),
                seconds: timeInMicroseconds
                    ? parts.seconds === 0 && Math.trunc(parts.nanoseconds / 1000) === 0
                        ? undefined
                        : this._appendValue(
                              BigInt(parts.seconds) * 1_000_000n + BigInt(Math.trunc(parts.nanoseconds / 1000)),
                              context,
                              registeredDataType('bigint'),
                              false,
                          )
                    : parts.seconds === 0
                      ? undefined
                      : this._appendValue(BigInt(parts.seconds), context, registeredDataType('bigint'), false),
                nanoseconds: timeInMicroseconds || parts.nanoseconds === 0 ? undefined : this._appendValue(parts.nanoseconds, context, int, false),
                constant: parts,
            }
        }
        const duration = value
        if (durationFieldsOf(duration)) {
            return this._durationOfFieldsPartsSql(context, duration, fields, sign, timeInMicroseconds)
        }
        if (fields === 'date') {
            const months = this._signedDurationTextPart(context, duration, 'M', sign)
            const days =
                '(' +
                this._signedDurationTextPart(context, duration, 'D', sign) +
                ' + ' +
                this._truncatedDivision(this._signedDurationTextPart(context, duration, 'S', sign), '86400') +
                ')'
            return { months, days, seconds: undefined, nanoseconds: undefined, constant: undefined }
        }
        const months = fields === 'time' ? undefined : this._signedDurationTextPart(context, duration, 'M', sign)
        const days = fields === 'time' ? undefined : this._signedDurationTextPart(context, duration, 'D', sign)
        if (timeInMicroseconds) {
            const microseconds =
                '(' +
                this._signedDurationTextPart(context, duration, 'S', sign) +
                ' * 1000000 + ' +
                this._truncatedDivision(this._signedDurationTextPart(context, duration, 'N', sign), '1000') +
                ')'
            return { months, days, seconds: microseconds, nanoseconds: undefined, constant: undefined }
        }
        return {
            months,
            days,
            seconds: this._signedDurationTextPart(context, duration, 'S', sign),
            nanoseconds: this._signedDurationTextPart(context, duration, 'N', sign),
            constant: undefined,
        }
    }
    /**
     * The parts of a duration of fields of the query (multiplied by sign) as _durationPartsSql gives them: only the ones
     * its fields give (undefined the others)
     */
    private _durationOfFieldsPartsSql(
        context: SqlBuildContext,
        duration: SqlPart,
        fields: 'date' | 'time' | 'timestamp',
        sign: 1 | -1,
        timeInMicroseconds: boolean,
    ): DurationPartsSql {
        const months = fields !== 'time' && this._durationHasPart(duration, 'M') ? this._signedDurationTextPart(context, duration, 'M', sign) : undefined
        if (fields === 'date') {
            return {
                months: groupedSql(months),
                days: groupedSql(this._signedDurationOfFieldsWholeDays(context, duration, sign)),
                seconds: undefined,
                nanoseconds: undefined,
                constant: undefined,
            }
        }
        const days = fields !== 'time' && this._durationHasPart(duration, 'D') ? this._signedDurationTextPart(context, duration, 'D', sign) : undefined
        const hasSeconds = this._durationHasPart(duration, 'S')
        const hasNanoseconds = this._durationHasPart(duration, 'N')
        let seconds = hasSeconds ? this._signedDurationTextPart(context, duration, 'S', sign) : undefined
        let nanoseconds = hasNanoseconds ? this._signedDurationTextPart(context, duration, 'N', sign) : undefined
        if (timeInMicroseconds) {
            const microseconds = nanoseconds === undefined ? undefined : this._truncatedDivision(nanoseconds, '1000')
            seconds =
                seconds === undefined
                    ? microseconds
                    : microseconds === undefined
                      ? seconds + ' * 1000000'
                      : '(' + seconds + ' * 1000000 + ' + microseconds + ')'
            nanoseconds = undefined
        }
        // Each part grouped: it is written inside another expression (as `interval <part> day` of MySQL)
        return { months: groupedSql(months), days: groupedSql(days), seconds: groupedSql(seconds), nanoseconds: groupedSql(nanoseconds), constant: undefined }
    }
    /** A part of the ISO 8601 text of a duration (see _durationTextPart), negated when sign is -1 */
    protected _signedDurationTextPart(context: SqlBuildContext, valueSource: SqlPart, part: 'M' | 'D' | 'S' | 'N', sign: 1 | -1): string {
        const sql = this._durationTextPart(context, valueSource, part)
        return sign < 0 ? negatedSql(sql) : sql
    }
    /**
     * Whether a duration of the query may add something in the part given (see _durationTextPart): one of fields of the
     * query only when one of its fields gives it, another one always. It writes nothing
     */
    protected _durationHasPart(duration: SqlPart, part: 'M' | 'D' | 'S' | 'N'): boolean {
        const fields = durationFieldsOf(duration)
        return fields === undefined || durationOfFieldsHasPart(fields, part)
    }
    /**
     * A duration written by itself, of fields of the query: no operation writes it whole, each writes the parts it uses
     * (see _durationOfFieldsPart)
     */
    _durationOfFields(context: SqlBuildContext, valueSource: SqlPart): string {
        const fields = durationFieldsOf(valueSource)!
        const text = this._durationTextOfFields(context, fields)
        const condition = this._signOfDurationFieldsCondition(context, fields)
        return condition === undefined ? text : this._textOrErrorWhen(context, text, condition)
    }
    /**
     * The ISO 8601 text of a duration of fields of the query, as Temporal's toString writes it for the duration of those
     * fields: each field as given, the seconds with their fraction (see tsq_duration_text)
     */
    private _durationTextOfFields(context: SqlBuildContext, fields: DurationFieldsGiven): string {
        return (
            this._durationTextFunctionName() +
            '(' +
            this._durationFieldArgument(context, fields.years) +
            ', ' +
            this._durationFieldArgument(context, fields.months) +
            ', ' +
            this._durationFieldArgument(context, fields.weeks) +
            ', ' +
            this._durationFieldArgument(context, fields.days) +
            ', ' +
            this._durationFieldArgument(context, fields.hours) +
            ', ' +
            this._durationFieldArgument(context, fields.minutes) +
            ', ' +
            this._durationTextTimeArgument(this._durationNanosecondsOfFields(context, fields)) +
            ", 'second')"
        )
    }
    /** A field of a duration as an argument: a number as it is, 0 when it isn't given, a field of the query written here */
    protected _durationFieldArgument(context: SqlBuildContext, field: unknown): string {
        if (typeof field === 'number') {
            return String(field)
        }
        if (field instanceof SqlPart) {
            return this._appendSqlParenthesis(field, context, false)
        }
        if (field === undefined) {
            return '0'
        }
        throw unexpectedDurationField(field)
    }
    /** The nanoseconds of the seconds and the fraction of the fields of a duration, a bigint (a number when they are numbers) */
    private _durationNanosecondsOfFields(context: SqlBuildContext, fields: DurationFieldsGiven): string {
        let sql = this._durationNanosecondsTerm(context, '', fields.seconds, '1000000000')
        sql = this._durationNanosecondsTerm(context, sql, fields.milliseconds, '1000000')
        sql = this._durationNanosecondsTerm(context, sql, fields.microseconds, '1000')
        sql = this._durationNanosecondsTerm(context, sql, fields.nanoseconds, '')
        const constant = nanosecondsOfNumberFields(fields)
        if (sql === '') {
            return String(constant)
        }
        return constant === 0n ? sql : sql + ' + ' + constant
    }
    /** The sum of nanoseconds given plus a field of the query in its unit (a bigint), or the sum as it is for another field */
    private _durationNanosecondsTerm(context: SqlBuildContext, sql: string, field: unknown, factor: string): string {
        if (field === undefined || typeof field === 'number') {
            return sql
        }
        if (!(field instanceof SqlPart)) {
            throw unexpectedDurationField(field)
        }
        const term = this._bigintOfDurationField(this._appendSqlParenthesis(field, context, false))
        return (sql === '' ? '' : sql + ' + ') + (factor === '' ? term : term + ' * ' + factor)
    }
    /** An int of the query given as a field of a duration, as a bigint the nanoseconds of the duration are computed with */
    protected _bigintOfDurationField(sql: string): string {
        return this._bigintOfInteger(sql)
    }
    /** A text, or an error of the query when the condition holds (see _anyValueOrErrorWhen) */
    protected _textOrErrorWhen(context: SqlBuildContext, text: string, condition: string): string {
        return this._anyValueOrErrorWhen(context, text, condition)
    }
    /**
     * A part of a duration of fields of the query, as tsq_duration_part reads one of a text, or undefined when no field
     * gives it: 'M' the months with the years, 'D' the days with the weeks, 'S' the whole seconds of the time, 'N' the
     * nanoseconds below the second. The numbers given are added as one; a field of the query is written where it is used
     * (each part writes it again, with its parameters). The milliseconds, microseconds and nanoseconds give whole
     * seconds to 'S'; more than one of them is added as a bigint, in nanoseconds
     */
    private _durationOfFieldsPart(context: SqlBuildContext, fields: DurationFieldsGiven, part: 'M' | 'D' | 'S' | 'N'): string | undefined {
        switch (part) {
            case 'M':
                return this._sumOfDurationFields(context, fields.years, 12, fields.months, 1, undefined, 0, undefined)
            case 'D':
                return this._sumOfDurationFields(context, fields.weeks, 7, fields.days, 1, undefined, 0, undefined)
            case 'S': {
                const fraction = this._durationFractionSql(context, fields, true)
                return this._sumOfDurationFields(context, fields.hours, 3600, fields.minutes, 60, fields.seconds, 1, fraction)
            }
            default:
                return this._durationFractionSql(context, fields, false)
        }
    }
    /**
     * The sum of up to three fields, each multiplied by its factor, and of a term in SQL: the numbers added as one, a
     * field of the query written with its factor; undefined when it adds nothing
     */
    private _sumOfDurationFields(
        context: SqlBuildContext,
        a: unknown,
        factorA: number,
        b: unknown,
        factorB: number,
        c: unknown,
        factorC: number,
        term: string | number | undefined,
    ): string | undefined {
        let constant = typeof term === 'number' ? term : 0
        let sql = ''
        let terms = 0
        if (typeof a === 'number') {
            constant += a * factorA
        } else if (a instanceof SqlPart) {
            sql += this._durationFieldTerm(context, a, factorA)
            terms++
        } else if (a !== undefined) {
            throw unexpectedDurationField(a)
        }
        if (typeof b === 'number') {
            constant += b * factorB
        } else if (b instanceof SqlPart) {
            sql += (terms > 0 ? ' + ' : '') + this._durationFieldTerm(context, b, factorB)
            terms++
        } else if (b !== undefined) {
            throw unexpectedDurationField(b)
        }
        if (typeof c === 'number') {
            constant += c * factorC
        } else if (c instanceof SqlPart) {
            sql += (terms > 0 ? ' + ' : '') + this._durationFieldTerm(context, c, factorC)
            terms++
        } else if (c !== undefined) {
            throw unexpectedDurationField(c)
        }
        if (typeof term === 'string') {
            sql += (terms > 0 ? ' + ' : '') + term
            terms++
        }
        if (constant !== 0) {
            sql += (terms > 0 ? ' + ' : '') + constant
            terms++
        }
        if (terms === 0) {
            return undefined
        }
        return terms === 1 && !sql.endsWith(' * ' + factorA) && !sql.endsWith(' * ' + factorB) && !sql.endsWith(' * ' + factorC) ? sql : '(' + sql + ')'
    }
    /**
     * The days a duration of fields of the query adds to a date, as Temporal adds it: its days (with its weeks) and the
     * whole days of its time (computed here when the time is of numbers alone); undefined when it adds none
     */
    private _durationOfFieldsWholeDays(context: SqlBuildContext, duration: SqlPart): string | undefined {
        const fields = durationFieldsOf(duration)!
        if (!timeOfDurationFieldsIsOfTheQuery(fields)) {
            return this._sumOfDurationFields(context, fields.weeks, 7, fields.days, 1, undefined, 0, Math.trunc(secondsOfNumberFields(fields) / 86400))
        }
        const days = this._durationOfFieldsPart(context, fields, 'D')
        const wholeDays = this._truncatedDivision(this._durationOfFieldsPart(context, fields, 'S')!, '86400')
        return days === undefined ? wholeDays : '(' + days + ' + ' + wholeDays + ')'
    }
    protected _signedDurationOfFieldsWholeDays(context: SqlBuildContext, duration: SqlPart, sign: 1 | -1): string | undefined {
        const days = this._durationOfFieldsWholeDays(context, duration)
        return days === undefined || sign > 0 ? days : negatedSql(days)
    }
    /** A field of the query multiplied by its factor */
    private _durationFieldTerm(context: SqlBuildContext, field: SqlPart, factor: number): string {
        const sql = this._appendSqlParenthesis(field, context, false)
        return factor === 1 ? sql : sql + ' * ' + factor
    }
    /**
     * Of the milliseconds, microseconds and nanoseconds of a duration of fields of the query, the whole seconds (seconds)
     * or the nanoseconds below the second: a number when they are all numbers, SQL otherwise; undefined (or 0) when
     * they add nothing
     */
    private _durationFractionSql(context: SqlBuildContext, fields: DurationFieldsGiven, seconds: true): string | number | undefined
    private _durationFractionSql(context: SqlBuildContext, fields: DurationFieldsGiven, seconds: false): string | undefined
    private _durationFractionSql(context: SqlBuildContext, fields: DurationFieldsGiven, seconds: boolean): string | number | undefined {
        const ms = fields.milliseconds
        const us = fields.microseconds
        const ns = fields.nanoseconds
        let constant = 0
        let ofTheQuery = 0
        let field: SqlPart | undefined = undefined
        let unit = 1
        if (typeof ms === 'number') {
            constant += ms * 1_000_000
        } else if (ms instanceof SqlPart) {
            ofTheQuery++
            field = ms
            unit = 1000
        } else if (ms !== undefined) {
            throw unexpectedDurationField(ms)
        }
        if (typeof us === 'number') {
            constant += us * 1000
        } else if (us instanceof SqlPart) {
            ofTheQuery++
            field = us
            unit = 1_000_000
        } else if (us !== undefined) {
            throw unexpectedDurationField(us)
        }
        if (typeof ns === 'number') {
            constant += ns
        } else if (ns instanceof SqlPart) {
            ofTheQuery++
            field = ns
            unit = 1_000_000_000
        } else if (ns !== undefined) {
            throw unexpectedDurationField(ns)
        }
        if (ofTheQuery === 0) {
            if (seconds) {
                return Math.trunc(constant / 1_000_000_000)
            }
            const rest = constant % 1_000_000_000
            return rest === 0 ? undefined : String(rest)
        }
        if (field !== undefined && ofTheQuery === 1 && constant === 0) {
            // Its whole seconds, and the rest in nanoseconds
            const sql = this._appendSqlParenthesis(field, context, false)
            if (seconds) {
                return this._truncatedDivision(sql, String(unit))
            }
            const rest = this._integerRemainder(sql, String(unit))
            return unit === 1_000_000_000 ? '(' + rest + ')' : '(' + rest + ') * ' + 1_000_000_000 / unit
        }
        // Their nanoseconds, as a bigint: its whole seconds, and the rest
        let total = ''
        if (ms instanceof SqlPart) {
            total += this._bigintOfInteger(this._appendSqlParenthesis(ms, context, false)) + ' * 1000000'
        }
        if (us instanceof SqlPart) {
            total += (total === '' ? '' : ' + ') + this._bigintOfInteger(this._appendSqlParenthesis(us, context, false)) + ' * 1000'
        }
        if (ns instanceof SqlPart) {
            total += (total === '' ? '' : ' + ') + this._bigintOfInteger(this._appendSqlParenthesis(ns, context, false))
        }
        if (constant !== 0) {
            total += ' + ' + constant
        }
        total = '(' + total + ')'
        return seconds ? this._truncatedDivision(total, '1000000000') : '(' + this._integerRemainder(total, '1000000000') + ')'
    }
    /**
     * The value computed with a duration of fields of the query, or an error of the query when its fields have different
     * signs, as Temporal throws (see _valueOrErrorWhen); the value as it is for another duration, or when the fields
     * can't have different signs: one field of the query and no number, or numbers of one sign known
     */
    private _withSignOfDurationFieldsChecked(context: SqlBuildContext, value: string, duration: unknown, fields: 'date' | 'time' | 'timestamp'): string {
        const given = durationFieldsOf(duration)
        const condition = given ? this._signOfDurationFieldsCondition(context, given) : undefined
        return condition === undefined ? value : this._valueOrErrorWhen(context, value, condition, fields)
    }
    /**
     * The condition that the fields of a duration of fields of the query have different signs, which Temporal rejects;
     * undefined when they can't: one field of the query and no number, or numbers of one sign known
     */
    protected _signOfDurationFieldsCondition(context: SqlBuildContext, given: DurationFieldsGiven): string | undefined {
        let numberSign = 0
        let ofTheQuery = 0
        for (let i = 0, length = durationFieldNamesInOrder.length; i < length; i++) {
            const field = given[durationFieldNamesInOrder[i]!]
            if (typeof field === 'number') {
                if (field !== 0) {
                    numberSign = field < 0 ? -1 : 1
                }
            } else if (field !== undefined) {
                ofTheQuery++
            }
        }
        if (numberSign === 0 && ofTheQuery < 2) {
            return undefined
        }
        let positive = ''
        let negative = ''
        for (let i = 0, length = durationFieldNamesInOrder.length; i < length; i++) {
            const field = given[durationFieldNamesInOrder[i]!]
            if (!(field instanceof SqlPart) || isFieldGivenBefore(given, field, i)) {
                continue
            }
            const part = field
            if (numberSign <= 0) {
                positive += (positive === '' ? '' : ' or ') + this._appendSqlParenthesis(part, context, false) + ' > 0'
            }
            if (numberSign >= 0) {
                negative += (negative === '' ? '' : ' or ') + this._appendSqlParenthesis(part, context, false) + ' < 0'
            }
        }
        return numberSign > 0 ? negative : numberSign < 0 ? positive : '(' + positive + ') and (' + negative + ')'
    }
    /** An integer division that truncates toward zero, as Temporal balances a time into days: a division of integers */
    protected _truncatedDivision(dividend: string, divisor: string): string {
        return '(' + dividend + ' / ' + divisor + ')'
    }
    /** Whether the operand is a const, a parameter */
    protected _isConstOperand(operand: SqlPart): boolean {
        return operand instanceof ValueSourceNode && operand.isConstValue()
    }
    /**
     * A date, a time or a date and time with the fields given in place of its own, as Temporal's `with` (see
     * plainTemporalFieldsOf): built from its parts, each the one given or the one of the value, the day taken to the
     * last one of the month when the month has fewer. The fields are written as integers, checked here: the year and the
     * month appear twice when the day may not fit, and a parameter can't be repeated on every database
     */
    _withFields(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return this._appendWithFields(context, valueSource, value, typeClass, false)
    }
    /**
     * with of a month of a year (its year, its month or its code; checked when the operation is made): the date of the
     * year and the month, given or of the value, on the reference day, which every month has
     */
    _yearMonthWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        return this._appendYearMonthWith(context, valueSource, value, false)
    }
    /** with of a month of a year rejecting a month of the query out of its range, as an error of the query */
    _yearMonthWithRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        return this._appendYearMonthWith(context, valueSource, value, true)
    }
    /** with of a month of a year (see _yearMonthWith), a month of the query taken to its range or rejected */
    private _appendYearMonthWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, reject: boolean): string {
        const given = plainTemporalFieldsOf(withFieldsOf(value) ?? value, 'date', reject)!
        const year = given.year === undefined ? this._integerPart(this._year(context, valueSource)) : this._withFieldSql(context, given.year, 'year', reject)
        const month =
            given.month === undefined ? this._integerPart(this._month(context, valueSource)) : this._withFieldSql(context, given.month, 'month', reject)
        return this._withFieldsOfTheQueryChecked(context, this._makeDate(context, year, month, String(this._dayOfStoredYearMonths())), given, reject, 'date')
    }
    /**
     * with of a day of a month without a year (its month or its code and its day): the date in the reference year, a
     * leap year, with the fields, the day taken to the last one of the month or rejected
     */
    _monthDayWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return this._appendWithFields(context, valueSource, value, typeClass, false, this._yearOfStoredMonthDays())
    }
    _monthDayWithRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return this._appendWithFields(context, valueSource, value, typeClass, true, this._yearOfStoredMonthDays())
    }
    _withFieldsRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return this._appendWithFields(context, valueSource, value, typeClass, true)
    }
    /** with, taking a day the month hasn't to its last day, or rejecting it (reject) as an error of the query */
    protected _appendWithFields(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        typeClass: DataTypeClass,
        reject: boolean,
        inYear?: number,
    ): string {
        const fields = this._temporalFieldsOfDurationOperation(typeClass)
        const given = plainTemporalFieldsOf(withFieldsOf(value) ?? value, fields, reject, inYear)
        if (!given) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: typeClass.type },
                'Invalid fields to put in a ' + typeClass.type + ': ' + valueForMessage(value),
            )
        }
        if (hasFieldOfTheQuery(given)) {
            // A field of the query is written where it is used, taken to its range or checked; without the function of
            // the library, which takes a null field as one not given
            return this._withFieldsOfTheQueryChecked(context, this._appendWithFieldsInline(context, valueSource, given, fields, reject), given, reject, fields)
        }
        if (fields !== 'date' && withChangesOnlyWholeTime(given)) {
            return this._withWholeTime(context, valueSource, given, fields)
        }
        if (fields === 'date' && this._libraryFunctionsInstalled()) {
            // The function of the library, the value written once: a field not given (null) is the one of the value
            return this._dateWithFunction(
                context,
                valueSource,
                this._integerOrNull(given.year as number | undefined) +
                    ', ' +
                    this._integerOrNull(given.month as number | undefined) +
                    ', ' +
                    this._integerOrNull(given.day as number | undefined) +
                    ', ' +
                    (reject ? '1' : '0'),
            )
        }
        return this._appendWithFieldsInline(context, valueSource, given, fields, reject)
    }
    /** with, built from the parts of the value and the fields given (see _appendWithFields) */
    private _appendWithFieldsInline(
        context: SqlBuildContext,
        valueSource: SqlPart,
        given: PlainTemporalFields,
        fields: 'date' | 'time' | 'timestamp',
        reject: boolean,
    ): string {
        let year = ''
        let month = ''
        let day = ''
        if (fields !== 'time') {
            year = given.year === undefined ? this._integerPart(this._year(context, valueSource)) : this._withFieldSql(context, given.year, 'year', reject)
            month = given.month === undefined ? this._integerPart(this._month(context, valueSource)) : this._withFieldSql(context, given.month, 'month', reject)
            day = given.day === undefined ? this._integerPart(this._day(context, valueSource)) : this._withFieldSql(context, given.day, 'day', reject)
            // Only a day that may not fit in the month is taken to its last day: one given above 28 or of the query, or
            // the one of the value in another month
            const mayNotFit = given.day === undefined ? given.year !== undefined || given.month !== undefined : typeof given.day !== 'number' || given.day > 28
            if (mayNotFit) {
                day = reject ? this._validDayOrError(context, year, month, day) : this._leastOf(day, this._daysInMonth(context, year, month))
            }
        }
        if (fields === 'date') {
            return this._makeDate(context, year, month, day)
        }
        const hour = given.hour === undefined ? this._integerPart(this._hour(context, valueSource)) : this._withFieldSql(context, given.hour, 'hour', reject)
        const minute =
            given.minute === undefined ? this._integerPart(this._minute(context, valueSource)) : this._withFieldSql(context, given.minute, 'minute', reject)
        const second =
            given.second === undefined ? this._integerPart(this._second(context, valueSource)) : this._withFieldSql(context, given.second, 'second', reject)
        let nanoseconds: string
        if (given.millisecond === undefined && given.microsecond === undefined && given.nanosecond === undefined) {
            nanoseconds = this._nanosecondOfSecond(context, valueSource)
        } else if (typeof given.millisecond === 'number' && typeof given.microsecond === 'number' && typeof given.nanosecond === 'number') {
            nanoseconds = String(given.millisecond * 1_000_000 + given.microsecond * 1000 + given.nanosecond)
        } else {
            // The parts of the fraction not given are the ones of the value
            const ofTheValue = this._nanosecondOfSecond(context, valueSource)
            const milliseconds =
                given.millisecond === undefined
                    ? this._truncatedDivision(ofTheValue, '1000000')
                    : this._withFieldSql(context, given.millisecond, 'millisecond', reject)
            const microseconds =
                given.microsecond === undefined
                    ? this._integerRemainder(this._truncatedDivision(ofTheValue, '1000'), '1000')
                    : this._withFieldSql(context, given.microsecond, 'microsecond', reject)
            const ofTheMicrosecond =
                given.nanosecond === undefined
                    ? this._integerRemainder(ofTheValue, '1000')
                    : this._withFieldSql(context, given.nanosecond, 'nanosecond', reject)
            nanoseconds = '(' + milliseconds + ' * 1000000 + ' + microseconds + ' * 1000 + ' + ofTheMicrosecond + ')'
        }
        if (fields === 'time') {
            return this._makeTime(context, hour, minute, second, nanoseconds)
        }
        return this._makeTimestamp(context, year, month, day, hour, minute, second, nanoseconds)
    }
    /**
     * with of a time or a date and time that changes only its hour, its minute or its second: the value plus the
     * seconds from each of its fields to the one given, a time of the same day (the fields given are valid)
     */
    protected _withWholeTime(context: SqlBuildContext, valueSource: SqlPart, given: PlainTemporalFields, _fields: 'time' | 'timestamp'): string {
        return this._appendSqlParenthesis(valueSource, context, false) + ' + make_interval(secs => ' + this._withSeconds(context, valueSource, given) + ')'
    }
    /** The seconds from the hour, the minute and the second of the value to the ones given (see _withWholeTime) */
    protected _withSeconds(context: SqlBuildContext, valueSource: SqlPart, given: PlainTemporalFields): string {
        let result = given.hour === undefined ? '' : '(' + (given.hour as number) + ' - ' + this._integerPart(this._hour(context, valueSource)) + ') * 3600'
        if (given.minute !== undefined) {
            result += (result ? ' + ' : '') + '(' + (given.minute as number) + ' - ' + this._integerPart(this._minute(context, valueSource)) + ') * 60'
        }
        if (given.second !== undefined) {
            result += (result ? ' + ' : '') + '(' + (given.second as number) + ' - ' + this._integerPart(this._second(context, valueSource)) + ')'
        }
        return result
    }
    /**
     * A time or a date and time rounded, as Temporal's `round` (see plainTemporalRoundingOf): the nanoseconds since
     * midnight rounded to multiples of the step, and the time of them (going round at midnight) or the date plus them
     * (the next day for the end of the day). The time since midnight is written again each time it appears: the
     * parameters of MariaDB and MySQL are positional
     */
    _roundTemporal(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const fields = this._temporalFieldsOfDurationOperation(typeClass)
        const rounding = plainTemporalRoundingOf(value, fields)
        if (!rounding) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: typeClass.type },
                'Invalid options to round a ' + typeClass.type + ': ' + valueForMessage(value),
            )
        }
        const tick = this._roundingTick(rounding)
        if (tick === undefined) {
            // A step that divides the smallest unit the database keeps: nothing to round
            return this._appendSql(valueSource, context, false)
        }
        if (fields === 'time') {
            return this._timeOfTicks(context, this._roundedSinceMidnight(context, valueSource, rounding, tick), tick)
        }
        const byFunction = this._dateTimeRoundedByFunction(context, valueSource, rounding, tick)
        if (byFunction !== undefined) {
            return byFunction
        }
        const date = this._dateOfValue(context, valueSource)
        return this._dateTimeOfTicks(context, date, this._roundedSinceMidnight(context, valueSource, rounding, tick), tick)
    }
    /**
     * A date and time rounded by the function of the library that takes it whole (see _dateTimeRoundFunctionName), with
     * the step in units of tick nanoseconds, writing the value once; undefined without it
     */
    private _dateTimeRoundedByFunction(context: SqlBuildContext, valueSource: SqlPart, rounding: PlainTemporalRounding, tick: bigint): string | undefined {
        const name = this._libraryFunctionsInstalled() ? this._dateTimeRoundFunctionName(tick) : undefined
        if (name === undefined) {
            return undefined
        }
        // The step is a number the parameter of the function converts
        return name + '(' + this._dateTimeFunctionOperand(context, valueSource) + ', ' + String(rounding.step / tick) + ", '" + rounding.mode + "')"
    }
    /** A date and time as a function of the library takes it whole: the value */
    protected _dateTimeFunctionOperand(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendSql(valueSource, context, false)
    }
    /**
     * The name of the function of the library that rounds a date and time to a step of units of tick nanoseconds in a
     * mode, where the SQL without it writes the value several times; undefined where it has none
     */
    protected _dateTimeRoundFunctionName(_tick: bigint): string | undefined {
        return undefined
    }
    /**
     * The nanoseconds of the smallest unit of time the database keeps (_temporalTick), the unit a rounding is computed in;
     * a nanosecond for a step that isn't a multiple of it, and undefined for one that divides it (nothing to round)
     */
    private _roundingTick(rounding: PlainTemporalRounding): bigint | undefined {
        const tick = this._temporalTick()
        if (tick % rounding.step === 0n) {
            return undefined
        }
        return rounding.step % tick === 0n ? tick : 1n
    }
    /** The nanoseconds of the smallest unit of time a time or a date and time of the database keeps: a nanosecond by default */
    protected _temporalTick(): bigint {
        return 1n
    }
    /** The time since midnight of the value in units of tick nanoseconds (see _temporalTick), rounded to the step in its mode */
    private _roundedSinceMidnight(context: SqlBuildContext, valueSource: SqlPart, rounding: PlainTemporalRounding, tick: bigint): string {
        const stepValue = rounding.step / tick
        const step = this._bigintLiteral(stepValue)
        if (this._libraryFunctionsInstalled()) {
            return this._roundToFunction(this._sinceMidnight(context, valueSource, tick), step, rounding.mode)
        }
        const twoSteps = this._bigintLiteral(stepValue * 2n)
        switch (rounding.mode) {
            case 'trunc':
                return this._truncatedDivision(this._sinceMidnight(context, valueSource, tick), step) + ' * ' + step
            case 'ceil':
                return (
                    this._truncatedDivision('(' + this._sinceMidnight(context, valueSource, tick) + ' + ' + this._bigintLiteral(stepValue - 1n) + ')', step) +
                    ' * ' +
                    step
                )
            case 'halfExpand':
                return this._truncatedDivision('(2 * ' + this._sinceMidnight(context, valueSource, tick) + ' + ' + step + ')', twoSteps) + ' * ' + step
            case 'halfTrunc':
                return (
                    this._truncatedDivision(
                        '(2 * ' + this._sinceMidnight(context, valueSource, tick) + ' + ' + this._bigintLiteral(stepValue - 1n) + ')',
                        twoSteps,
                    ) +
                    ' * ' +
                    step
                )
            case 'halfEven': {
                // halfExpand of y = 2 * value + step, less one at half way to an odd multiple, where y is a multiple of four
                // steps plus two: the value appears twice, written left to right, as the parameters appear in the text
                const y = '(2 * ' + this._sinceMidnight(context, valueSource, tick) + ' + ' + step + ')'
                const doubled = '(2 * ' + this._sinceMidnight(context, valueSource, tick) + ' + ' + step + ')'
                return (
                    '(' +
                    this._truncatedDivision(y, twoSteps) +
                    ' - case when ' +
                    this._integerRemainder(doubled, this._bigintLiteral(stepValue * 4n)) +
                    ' = ' +
                    twoSteps +
                    ' then 1 else 0 end) * ' +
                    step
                )
            }
        }
    }
    /** The time since midnight of a time or a date and time in units of tick nanoseconds: the database's own unit, or nanoseconds */
    private _sinceMidnight(context: SqlBuildContext, valueSource: SqlPart, tick: bigint): string {
        return tick === 1n ? this._nanosecondsSinceMidnight(context, valueSource) : this._ticksSinceMidnight(context, valueSource)
    }
    /** The time since midnight of a time or a date and time in the smallest unit the database keeps (see _temporalTick) */
    protected _ticksSinceMidnight(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._nanosecondsSinceMidnight(context, valueSource)
    }
    /** The time of the day of a number of units of tick nanoseconds since midnight, going round at midnight */
    private _timeOfTicks(context: SqlBuildContext, ticks: string, tick: bigint): string {
        return tick === 1n ? this._timeOfNanoseconds(context, ticks) : this._timeOfDatabaseTicks(context, ticks)
    }
    /** The date plus a number of units of tick nanoseconds, a date and time */
    private _dateTimeOfTicks(context: SqlBuildContext, date: string, ticks: string, tick: bigint): string {
        return tick === 1n ? this._dateTimeOfNanoseconds(context, date, ticks) : this._dateTimeOfDatabaseTicks(context, date, ticks)
    }
    /** The time of the day of a number of the smallest units the database keeps since midnight (see _temporalTick) */
    protected _timeOfDatabaseTicks(context: SqlBuildContext, ticks: string): string {
        return this._timeOfNanoseconds(context, ticks)
    }
    /** The date plus a number of the smallest units the database keeps (see _temporalTick) */
    protected _dateTimeOfDatabaseTicks(context: SqlBuildContext, date: string, ticks: string): string {
        return this._dateTimeOfNanoseconds(context, date, ticks)
    }
    /** An integer literal that the database takes as a bigint */
    protected _bigintLiteral(value: bigint): string {
        return String(value)
    }
    /** The nanoseconds since midnight of a time or a date and time, with the digits the database keeps */
    protected _nanosecondsSinceMidnight(context: SqlBuildContext, valueSource: SqlPart): string {
        // The epoch of a time is its seconds since midnight; a timestamp is taken to its time first
        const value = this._appendSql(valueSource, context, false)
        const time = temporalFieldsOf(classOf((valueSource as ValueSourceNode).valueSource)) === 'time' ? value : 'cast(' + value + ' as time)'
        return '(round(extract(epoch from ' + time + ') * 1000000)::bigint * 1000)'
    }
    protected _dateOfValue(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(' + this._appendSql(valueSource, context, false) + ' as date)'
    }
    /** The time of the day of a number of nanoseconds since midnight, going round at midnight */
    protected _timeOfNanoseconds(_context: SqlBuildContext, nanoseconds: string): string {
        return "time '00:00' + make_interval(secs => (" + nanoseconds + ') / 1000000000.0)'
    }
    /** The date plus a number of nanoseconds, a date and time */
    protected _dateTimeOfNanoseconds(_context: SqlBuildContext, date: string, nanoseconds: string): string {
        return date + ' + make_interval(secs => (' + nanoseconds + ') / 1000000000.0)'
    }
    /** A part of a date or a time as an integer (PostgreSQL's extract gives a numeric) */
    protected _integerPart(sql: string): string {
        return 'cast(' + sql + ' as integer)'
    }
    /** The remainder of the division of two integers, with the sign of the dividend */
    protected _integerRemainder(dividend: string, divisor: string): string {
        return dividend + ' % ' + divisor
    }
    protected _leastOf(value: string, other: string): string {
        return 'least(' + value + ', ' + other + ')'
    }
    protected _greatestOf(value: string, other: string): string {
        return 'greatest(' + value + ', ' + other + ')'
    }
    /**
     * A field given to with as SQL: a number as it is (checked and taken to its range already), a field of the query
     * written here (where it is used: the parameters of MariaDB and MySQL are positional), taken to its range as
     * Temporal's overflow 'constrain' takes it (the month to 12, a field of the time to between 0 and its largest
     * value; the day to the last one of its month where it is used); with reject as it is, checked by
     * _withFieldsOfTheQueryCondition
     */
    protected _withFieldSql(
        context: SqlBuildContext,
        field: number | PlainTemporalFieldOfQuery,
        name: 'year' | 'month' | 'day' | 'hour' | 'minute' | 'second' | 'millisecond' | 'microsecond' | 'nanosecond',
        reject: boolean,
    ): string {
        if (typeof field === 'number') {
            return String(field)
        }
        const sql = this._appendSqlParenthesis(field, context, false)
        if (reject || name === 'year' || name === 'day') {
            return sql
        }
        if (name === 'month') {
            return this._leastOf(sql, '12')
        }
        return this._greatestOf(this._leastOf(sql, name === 'hour' ? '23' : name === 'minute' || name === 'second' ? '59' : '999'), '0')
    }
    /**
     * The condition that a field of the query given to with is out of the range Temporal takes, which makes the query
     * fail as Temporal throws: a month or a day below 1, and with reject a month above 12 or a field of the time out
     * of its range (a day the month hasn't is rejected where the day is used); undefined when no field of the query can
     * be out of it
     */
    private _withFieldsOfTheQueryCondition(context: SqlBuildContext, given: PlainTemporalFields, reject: boolean): string | undefined {
        let condition = ''
        if (isFieldOfTheQuery(given.month)) {
            const month = given.month
            condition +=
                this._appendSqlParenthesis(month, context, false) +
                ' < 1' +
                (reject ? ' or ' + this._appendSqlParenthesis(month, context, false) + ' > 12' : '')
        }
        if (isFieldOfTheQuery(given.day)) {
            condition += (condition === '' ? '' : ' or ') + this._appendSqlParenthesis(given.day, context, false) + ' < 1'
        }
        if (reject) {
            condition = this._withTimeFieldOutOfRange(context, condition, given.hour, 23)
            condition = this._withTimeFieldOutOfRange(context, condition, given.minute, 59)
            condition = this._withTimeFieldOutOfRange(context, condition, given.second, 59)
            condition = this._withTimeFieldOutOfRange(context, condition, given.millisecond, 999)
            condition = this._withTimeFieldOutOfRange(context, condition, given.microsecond, 999)
            condition = this._withTimeFieldOutOfRange(context, condition, given.nanosecond, 999)
        }
        return condition === '' ? undefined : condition
    }
    /** The condition given, or a field of the time of the query below 0 or above its largest value */
    private _withTimeFieldOutOfRange(context: SqlBuildContext, condition: string, field: number | PlainTemporalFieldOfQuery | undefined, max: number): string {
        if (!isFieldOfTheQuery(field)) {
            return condition
        }
        const part = field
        return (
            (condition === '' ? '' : condition + ' or ') +
            this._appendSqlParenthesis(part, context, false) +
            ' < 0 or ' +
            this._appendSqlParenthesis(part, context, false) +
            ' > ' +
            max
        )
    }
    /** The value computed by with, or an error of the query when a field of the query is out of range (see _withFieldsOfTheQueryCondition) */
    protected _withFieldsOfTheQueryChecked(
        context: SqlBuildContext,
        value: string,
        given: PlainTemporalFields,
        reject: boolean,
        fields: 'date' | 'time' | 'timestamp',
    ): string {
        const condition = this._withFieldsOfTheQueryCondition(context, given, reject)
        return condition === undefined ? value : this._valueOrErrorWhen(context, value, condition, fields)
    }
    /** A date plus the months of a duration of the query (multiplied by sign), with its years */
    protected _datePlusDurationMonths(context: SqlBuildContext, valueSource: SqlPart, duration: SqlPart, sign: 1 | -1): string {
        return this._datePlusMonths(context, valueSource, this._durationMonthsSql(context, duration, registeredDataType('plainYearMonth'), 'date', sign))
    }
    /** A date plus a number of months, a date in the month they reach (its day taken to the last one of that month when it has fewer) */
    protected _datePlusMonths(context: SqlBuildContext, valueSource: SqlPart, months: string): string {
        return 'cast(' + this._appendSqlParenthesis(valueSource, context, false) + ' + make_interval(months => ' + months + ') as date)'
    }
    protected _daysInMonth(_context: SqlBuildContext, year: string, month: string): string {
        return 'extract(day from make_date(' + year + ', ' + month + ", 1) + interval '1 month - 1 day')::integer"
    }
    /** The date of its parts, which are in their ranges */
    protected _makeDate(_context: SqlBuildContext, year: string, month: string, day: string): string {
        return 'make_date(' + year + ', ' + month + ', ' + day + ')'
    }
    /** The nanoseconds of the second of a time, with the digits the database keeps */
    protected _nanosecondOfSecond(context: SqlBuildContext, valueSource: SqlPart): string {
        return '(trunc(extract(microseconds from ' + this._appendSqlForDatePartArgument(valueSource, context) + '))::integer % 1000000 * 1000)'
    }
    /** The time of its parts, which are in their ranges */
    protected _makeTime(_context: SqlBuildContext, hour: string, minute: string, second: string, nanoseconds: string): string {
        return 'make_time(' + hour + ', ' + minute + ', ' + secondsWithFraction(second, nanoseconds) + ')'
    }
    /** The date and time of its parts, which are in their ranges */
    protected _makeTimestamp(
        _context: SqlBuildContext,
        year: string,
        month: string,
        day: string,
        hour: string,
        minute: string,
        second: string,
        nanoseconds: string,
    ): string {
        return 'make_timestamp(' + year + ', ' + month + ', ' + day + ', ' + hour + ', ' + minute + ', ' + secondsWithFraction(second, nanoseconds) + ')'
    }
    _addDurationRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return this._withSignOfDurationFieldsChecked(
            context,
            this._appendWithDurationRejecting(context, valueSource, value, typeClass, 1),
            value,
            this._temporalFieldsOfDurationOperation(typeClass),
        )
    }
    _subtractDurationRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return this._withSignOfDurationFieldsChecked(
            context,
            this._appendWithDurationRejecting(context, valueSource, value, typeClass, -1),
            value,
            this._temporalFieldsOfDurationOperation(typeClass),
        )
    }
    /**
     * A date or a date and time plus a duration rejecting, as an error of the query, a day the month it reaches hasn't
     * (Temporal's overflow 'reject': only the months can reach one): the value plus the duration as always, shifted by
     * the day of the value in that month, checked, minus the day of the value, which is no day. The month reached is
     * year * 12 + month - 1 plus the months of the duration
     */
    protected _appendWithDurationRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass, sign: 1 | -1): string {
        const fields = this._temporalFieldsOfDurationOperation(typeClass)
        const result =
            this._appendPlusDuration(context, valueSource, value, fields, sign) ?? this._appendWithDuration(context, valueSource, value, typeClass, sign)
        if (fields === 'time' || !this._hasDurationMonths(value, typeClass, fields, sign)) {
            return result
        }
        if (this._libraryFunctionsInstalled()) {
            // The day of the value checked in the month reached by the function of the library, the value written once more
            return this._shiftDays(
                context,
                result,
                this._dayInMonthOrErrorSql(context, valueSource, this._durationMonthsSql(context, value, typeClass, fields, sign)),
                fields,
            )
        }
        const monthIndex =
            '(' +
            this._integerPart(this._year(context, valueSource)) +
            ' * 12 + ' +
            this._integerPart(this._month(context, valueSource)) +
            ' - 1 + ' +
            this._durationMonthsSql(context, value, typeClass, fields, sign) +
            ')'
        const checkedDay = this._validDayOrError(
            context,
            this._truncatedDivision(monthIndex, '12'),
            this._integerRemainder(monthIndex, '12') + ' + 1',
            this._integerPart(this._day(context, valueSource)),
        )
        return this._shiftDays(context, result, '(' + checkedDay + ' - ' + this._integerPart(this._day(context, valueSource)) + ')', fields)
    }
    /**
     * 0, or an error of the query when the day of the value isn't in the month the months given reach (Temporal's overflow
     * 'reject'), with the function of the library
     */
    protected _dayInMonthOrErrorSql(context: SqlBuildContext, valueSource: SqlPart, months: string): string {
        return 'tsq_day_in_month_or_error(' + this._appendSql(valueSource, context, this._isConstOperand(valueSource)) + ', ' + months + ')'
    }
    /** Whether the duration may have months: a constant with them, or a value source (an interval of days to seconds of Oracle has none) */
    protected _hasDurationMonths(value: unknown, typeClass: DataTypeClass, fields: 'date' | 'time' | 'timestamp', sign: 1 | -1): boolean {
        if (value instanceof ValueSourceNode) {
            return this._durationHasPart(value, 'M')
        }
        return this._constantDurationParts(value, typeClass, fields, sign).months !== 0
    }
    /** The months of a duration (multiplied by sign), with its years */
    protected _durationMonthsSql(
        context: SqlBuildContext,
        value: unknown,
        typeClass: DataTypeClass,
        fields: 'date' | 'time' | 'timestamp',
        sign: 1 | -1,
    ): string {
        if (!(value instanceof ValueSourceNode)) {
            return this._appendValue(this._constantDurationParts(value, typeClass, fields, sign).months, context, registeredDataType('int'), false)
        }
        const duration = value
        if (this._isDurationKeptAsText(duration) || durationFieldsOf(duration)) {
            return this._signedDurationTextPart(context, duration, 'M', sign)
        }
        const interval = this._appendSqlParenthesis(duration, context, false)
        return (sign < 0 ? '-' : '') + 'cast(extract(year from ' + interval + ') * 12 + extract(month from ' + interval + ') as integer)'
    }
    /** The day given, that the month of the year has, or an error of the query when it hasn't: the day of a date of them */
    protected _validDayOrError(_context: SqlBuildContext, year: string, month: string, day: string): string {
        return 'extract(day from make_date(' + year + ', ' + month + ', ' + day + '))::integer'
    }
    protected _shiftDays(_context: SqlBuildContext, value: string, days: string, fields: 'date' | 'time' | 'timestamp'): string {
        return fields === 'date' ? value + ' + ' + days : value + ' + make_interval(days => ' + days + ')'
    }
    /** What a duration is added to: a date, a time, or a date and time (by the SQL data type of the result) */
    protected _temporalFieldsOfDurationOperation(typeClass: DataTypeClass): 'date' | 'time' | 'timestamp' {
        return temporalFieldsOf(typeClass) ?? 'timestamp'
    }
    _until(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, _typeClass: DataTypeClass): string {
        return this._appendDifference(context, valueSource, value, value2, false)
    }
    _since(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, _typeClass: DataTypeClass): string {
        return this._appendDifference(context, valueSource, value, value2, true)
    }
    /**
     * The duration from one date, time or date and time to another, as Temporal's `until` (or `since`: `until` with the
     * rounding mode negated, negated), with its options (see plainTemporalDifferenceOf). Each field of the duration is
     * computed with integers from the parts of both values (see PlainTemporalDifferenceSql), and the duration is made of
     * them (_durationOfDifference). A piece that appears several times is written again each time, in the order of the
     * text: the parameters of MariaDB and MySQL are positional
     */
    private _appendDifference(context: SqlBuildContext, valueSource: SqlPart, other: SqlPart, options: unknown, since: boolean): string {
        return this._durationOfDifference(context, this._differenceSqlOf(valueSource, other, options, since))
    }
    /** The difference to write of two values with the options of until (or since) */
    private _differenceSqlOf(valueSource: SqlPart, other: SqlPart, options: unknown, since: boolean): PlainTemporalDifferenceSql {
        const typeClass = classOf((valueSource as ValueSourceNode).valueSource)
        const fields = isPlainYearMonthClass(typeClass) ? 'yearMonth' : (temporalFieldsOf(typeClass) ?? 'timestamp')
        const difference = plainTemporalDifferenceOf(options, fields, since)
        if (!difference) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: options, typeName: 'duration' },
                'Invalid options of ' + (since ? 'since' : 'until') + ': ' + valueForMessage(options),
            )
        }
        if (fields === 'yearMonth') {
            // Counted in months: a year is 12 of them. Only the year and the month of each value are used: of the date a
            // value was taken from with toPlainYearMonth, which has them, instead of the date of its reference
            const step = (difference.smallestUnit === 'year' ? 12n : 1n) * BigInt(difference.increment)
            return {
                one: this._temporalOperand(dateOfCalendarPart(valueSource)),
                two: this._temporalOperand(dateOfCalendarPart(other)),
                fields,
                difference,
                step,
                tick: 1n,
                inNanoseconds: false,
            }
        }
        const smallestUnit = difference.smallestUnit
        const unit = smallestUnit === 'year' || smallestUnit === 'month' || smallestUnit === 'week' ? undefined : nanosecondsOfUnit[smallestUnit]
        const step = unit === undefined ? 0n : unit * BigInt(difference.increment)
        const databaseTick = fields === 'date' ? nanosecondsOfUnit['day'] : this._temporalTick()
        const tick = step === 0n || databaseTick % step === 0n || step % databaseTick === 0n ? databaseTick : 1n
        return {
            one: this._temporalOperand(valueSource),
            two: this._temporalOperand(other),
            fields,
            difference,
            step,
            tick,
            inNanoseconds: tick === 1n && databaseTick !== 1n,
        }
    }
    /**
     * An operand of a computation of dates and times, which writes it several times: a const is written once, and its
     * placeholder repeated (the parameters are numbered), with its type on PostgreSQL (its parts are taken with extract)
     */
    protected _temporalOperand(operand: SqlPart): SqlPart {
        if (!this._isConstOperand(operand)) {
            return operand
        }
        return nodeOf(reusedConstOf((operand as ValueSourceNode).valueSource, this._typesTemporalConsts()))
    }
    /** Whether a const of a computation of dates and times is written with its type */
    protected _typesTemporalConsts(): boolean {
        return false
    }
    /**
     * The duration of a difference: its ISO 8601 text (see _durationTextOfDifference), where the database has no type for
     * a duration that keeps its fields; PostgreSQL writes an interval
     */
    protected _durationOfDifference(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        return this._durationTextOfDifference(context, d)
    }
    /**
     * The duration of a difference as its ISO 8601 text, with the function of the library tsq_duration_text: rounded to
     * the calendar, tsq_duration_round's; otherwise the whole difference written once (see _differenceWhole), the days
     * of a date or the nanoseconds of a time, that the function balances up to the largest unit
     */
    private _durationTextOfDifference(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        if (this._differenceIsRoundedToTheCalendar(d)) {
            return this._durationRoundedToTheCalendar(context, d)
        }
        const whole = this._differenceWhole(context, d)
        const unit = "'" + this._differenceBalanceUnit(d) + "'"
        if (d.fields === 'yearMonth') {
            return this._durationTextFunctionName() + '(0, ' + whole + ', 0, 0, 0, 0, 0, ' + unit + ')'
        }
        if (d.fields === 'date') {
            return this._durationTextFunctionName() + '(0, 0, 0, ' + whole + ', 0, 0, 0, ' + unit + ')'
        }
        return (
            this._durationTextFunctionName() +
            '(0, 0, 0, 0, 0, 0, ' +
            this._durationTextTimeArgument(this._nanosecondsOfDifference(whole, d)) +
            ', ' +
            unit +
            ')'
        )
    }
    /** The nanoseconds of the time of a difference as the function of the library takes them: as they are */
    protected _durationTextTimeArgument(nanoseconds: string): string {
        return nanoseconds
    }
    /** The name of the function of the library that writes the ISO 8601 text of a duration of its fields */
    protected _durationTextFunctionName(): string {
        return 'tsq_duration_text'
    }
    /**
     * The largest unit a difference is balanced up to, as tsq_duration_text takes it: 'week', 'day', 'hour', 'minute' or
     * 'second' (the milliseconds and smaller units are written in the seconds)
     */
    private _differenceBalanceUnit(d: PlainTemporalDifferenceSql): string {
        const largest = d.difference.largestUnit
        return largest === 'millisecond' || largest === 'microsecond' || largest === 'nanosecond' ? 'second' : largest
    }
    /** A number of units of the difference (see PlainTemporalDifferenceSql.tick) as nanoseconds */
    protected _nanosecondsOfDifference(ticks: string, d: PlainTemporalDifferenceSql): string {
        return d.tick === 1n ? ticks : ticks + ' * ' + this._bigintLiteral(d.tick)
    }
    /**
     * Whether a difference is rounded: a step of the calendar, or one that doesn't divide the unit the difference is
     * counted in (see PlainTemporalDifferenceSql.tick), of which the difference is a multiple
     */
    protected _differenceIsRounded(d: PlainTemporalDifferenceSql): boolean {
        return d.step === 0n || d.tick % d.step !== 0n
    }
    /**
     * Whether a difference is computed by the function of the library tsq_duration_round: in months or years, Temporal
     * counts the whole months from the first value without passing the second one, and no database counts them so;
     * rounded with weeks, months or years, it rounds counting them from the first value, and a rounding of the days that
     * reaches the next one gives it
     */
    protected _differenceIsRoundedToTheCalendar(d: PlainTemporalDifferenceSql): boolean {
        if (d.fields === 'yearMonth') {
            // Unrounded, its months; rounded only in months (largest and smallest unit), in a mode that isn't half way,
            // its months rounded as integers. Otherwise Temporal rounds with the days from the start of the step to the
            // value and to its end (the length of the months): the function, on the 1st of each month
            const difference = d.difference
            return (
                this._differenceIsRounded(d) && (difference.largestUnit === 'year' || difference.smallestUnit === 'year' || difference.mode.startsWith('half'))
            )
        }
        const largest = unitIndex[d.difference.largestUnit]
        return largest <= 1 || (largest === 2 && this._differenceIsRounded(d))
    }
    /**
     * The duration of a difference rounded to the calendar, with the function of the library tsq_duration_round: the
     * year, the month, the day and the nanoseconds of the day of each value (a date at 00:00), the units, the increment,
     * the mode of until (since negates it) and the sign of the result (-1 for since)
     */
    protected _durationRoundedToTheCalendar(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        const difference = d.difference
        if (this._libraryFunctionsInstalled()) {
            // The function of the library that takes each date or date and time whole, writing it once; a month of a year
            // is counted from its first day, as Temporal does
            const one = d.fields === 'yearMonth' ? this._durationRoundOfMonthOperand(context, d.one) : this._durationRoundOfOperand(context, d.one)
            const two = d.fields === 'yearMonth' ? this._durationRoundOfMonthOperand(context, d.two) : this._durationRoundOfOperand(context, d.two)
            const ofValues = this._durationRoundOfFunctionName() + '(' + one + ', ' + two + ', '
            return (
                ofValues +
                "'" +
                difference.largestUnit +
                "', '" +
                difference.smallestUnit +
                "', " +
                difference.increment +
                ", '" +
                difference.mode +
                "', " +
                (difference.negated ? '-1' : '1') +
                ')'
            )
        }
        let result = this._durationRoundFunctionName() + '('
        result += this._differencePartsForFunction(context, d, d.one) + ', '
        result += this._differencePartsForFunction(context, d, d.two) + ', '
        return (
            result +
            "'" +
            difference.largestUnit +
            "', '" +
            difference.smallestUnit +
            "', " +
            difference.increment +
            ", '" +
            difference.mode +
            "', " +
            (difference.negated ? '-1' : '1') +
            ')'
        )
    }
    /** The year, the month, the day and the nanoseconds of the day of a value, as arguments of a function */
    private _differencePartsForFunction(context: SqlBuildContext, d: PlainTemporalDifferenceSql, valueSource: SqlPart): string {
        const value = this._differenceConstParts(valueSource)
        if (value) {
            // A value given: its parts, computed here, each one a parameter
            const int = registeredDataType('int')
            let parts = this._appendValue(value.year, context, int, false) + ', ' + this._appendValue(value.month, context, int, false) + ', '
            parts += d.fields === 'yearMonth' ? '1, ' : this._appendValue(value.day, context, int, false) + ', '
            return (
                parts +
                (d.fields === 'date' || d.fields === 'yearMonth' ? '0' : this._appendValue(value.nanoseconds, context, registeredDataType('bigint'), false))
            )
        }
        let result = this._integerPart(this._year(context, valueSource)) + ', ' + this._integerPart(this._month(context, valueSource)) + ', '
        // A month of a year is counted from its 1st, as Temporal does
        result += d.fields === 'yearMonth' ? '1, ' : this._integerPart(this._day(context, valueSource)) + ', '
        result += d.fields === 'date' || d.fields === 'yearMonth' ? '0' : this._nanosecondsSinceMidnight(context, valueSource)
        return result
    }
    /**
     * The parts of a value given for a difference computed by a function of the library: of a Temporal date, date and time
     * or month of a year whose time the database keeps whole (no digit below its _temporalTick) and of a year from 1 (a
     * database may count the years before it in its own way); undefined otherwise, written by the database
     */
    private _differenceConstParts(valueSource: SqlPart): { year: number; month: number; day: number; nanoseconds: bigint } | undefined {
        // A const, also one whose placeholder is repeated (its operation is the one of the const)
        if (!(valueSource instanceof ValueSourceNode) || !valueSource.isConstValue()) {
            return undefined
        }
        const value: unknown = valueSource.getConstValue()
        const temporal = temporalIfAvailable()
        if (
            !temporal ||
            !(value instanceof temporal.PlainDate || value instanceof temporal.PlainDateTime || value instanceof temporal.PlainYearMonth) ||
            value.year < 1
        ) {
            return undefined
        }
        const nanoseconds =
            value instanceof temporal.PlainDateTime
                ? BigInt(value.hour) * 3600000000000n +
                  BigInt(value.minute) * 60000000000n +
                  BigInt(value.second) * 1000000000n +
                  BigInt(value.millisecond) * 1000000n +
                  BigInt(value.microsecond) * 1000n +
                  BigInt(value.nanosecond)
                : 0n
        if (nanoseconds % this._temporalTick() !== 0n) {
            return undefined
        }
        return { year: value.year, month: value.month, day: value instanceof temporal.PlainYearMonth ? 1 : value.day, nanoseconds }
    }
    /** A date or a date and time as tsq_duration_round_of takes it: the value */
    protected _durationRoundOfOperand(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendSql(valueSource, context, this._isConstOperand(valueSource))
    }
    /** The name of the function of the library that negates the ISO 8601 text of a duration */
    protected _durationNegatedFunctionName(): string {
        return 'tsq_duration_negated'
    }
    /** The first day of the month of a month of a year, as tsq_duration_round_of takes it */
    protected _durationRoundOfMonthOperand(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._makeDate(context, this._integerPart(this._year(context, valueSource)), this._integerPart(this._month(context, valueSource)), '1')
    }
    /** The name of the function of the library that rounds a difference of two values given whole to the calendar */
    protected _durationRoundOfFunctionName(): string {
        return 'tsq_duration_round_of'
    }
    /** The name of the function of the library that rounds a difference to the calendar */
    protected _durationRoundFunctionName(): string {
        return 'tsq_duration_round'
    }
    /**
     * The whole difference of a difference that isn't rounded to the calendar (see _differenceIsRoundedToTheCalendar),
     * in units of d.tick (days for a date): the total, or rounded to multiples of the step in the mode; negated for since
     */
    protected _differenceWhole(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        const whole = this._differenceIsRounded(d) ? this._differenceRounded(context, d) : this._differenceTotalInTicks(context, d)
        return d.difference.negated ? negatedSql(whole) : whole
    }
    /**
     * The whole difference rounded to multiples of the step in the mode: a division that truncates toward zero of the
     * value moved by the mode, so each mode writes the value once or twice (halfEven, on the magnitude, three times)
     */
    private _differenceRounded(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        const stepValue = d.step / d.tick
        const step = this._bigintLiteral(stepValue)
        if (this._libraryFunctionsInstalled()) {
            return this._roundToFunction(this._differenceTotalInTicks(context, d), step, d.difference.mode)
        }
        const twoSteps = this._bigintLiteral(stepValue * 2n)
        const lessOne = this._bigintLiteral(stepValue - 1n)
        const twoLessOne = this._bigintLiteral(stepValue * 2n - 1n)
        let quotient: string
        switch (d.difference.mode) {
            case 'trunc':
                quotient = this._differenceDivision(d, this._differenceTotalInTicks(context, d), step)
                break
            case 'ceil':
                quotient = this._differenceDivision(
                    d,
                    '(' +
                        this._differenceTotalInTicks(context, d) +
                        ' + case when ' +
                        this._differenceTotalInTicks(context, d) +
                        ' > 0 then ' +
                        lessOne +
                        ' else 0 end)',
                    step,
                )
                break
            case 'floor':
                quotient = this._differenceDivision(
                    d,
                    '(' +
                        this._differenceTotalInTicks(context, d) +
                        ' - case when ' +
                        this._differenceTotalInTicks(context, d) +
                        ' < 0 then ' +
                        lessOne +
                        ' else 0 end)',
                    step,
                )
                break
            case 'expand':
                quotient = this._differenceDivision(
                    d,
                    '(' +
                        this._differenceTotalInTicks(context, d) +
                        ' + case when ' +
                        this._differenceTotalInTicks(context, d) +
                        ' < 0 then -' +
                        lessOne +
                        ' else ' +
                        lessOne +
                        ' end)',
                    step,
                )
                break
            case 'halfExpand':
                quotient = this._differenceDivision(
                    d,
                    '(2 * ' +
                        this._differenceTotalInTicks(context, d) +
                        ' + case when ' +
                        this._differenceTotalInTicks(context, d) +
                        ' < 0 then -' +
                        step +
                        ' else ' +
                        step +
                        ' end)',
                    twoSteps,
                )
                break
            case 'halfTrunc':
                quotient = this._differenceDivision(
                    d,
                    '(2 * ' +
                        this._differenceTotalInTicks(context, d) +
                        ' + case when ' +
                        this._differenceTotalInTicks(context, d) +
                        ' < 0 then -' +
                        lessOne +
                        ' else ' +
                        lessOne +
                        ' end)',
                    twoSteps,
                )
                break
            case 'halfCeil':
                // Half way up: the floor of (2 * value + step) / (2 * step)
                quotient = this._differenceDivision(
                    d,
                    '(2 * ' +
                        this._differenceTotalInTicks(context, d) +
                        ' + ' +
                        step +
                        ' - case when 2 * ' +
                        this._differenceTotalInTicks(context, d) +
                        ' + ' +
                        step +
                        ' < 0 then ' +
                        twoLessOne +
                        ' else 0 end)',
                    twoSteps,
                )
                break
            case 'halfFloor':
                // Half way down: the ceiling of (2 * value - step) / (2 * step)
                quotient = this._differenceDivision(
                    d,
                    '(2 * ' +
                        this._differenceTotalInTicks(context, d) +
                        ' - ' +
                        step +
                        ' + case when 2 * ' +
                        this._differenceTotalInTicks(context, d) +
                        ' - ' +
                        step +
                        ' > 0 then ' +
                        twoLessOne +
                        ' else 0 end)',
                    twoSteps,
                )
                break
            case 'halfEven': {
                // On the magnitude: halfExpand of 2 * magnitude + step, less one where that is four steps times something
                // plus two (half way to an odd multiple); with the sign of the value
                if (this._differenceHalfEvenOverTotalOnce()) {
                    // The total is written once, named in a scalar subquery, where it is long (see _differenceHalfEvenOverTotalOnce)
                    const t = 'tsq_r.t'
                    const formula =
                        this._signOf(t) +
                        ' * (' +
                        this._differenceDivision(d, '(2 * abs(' + t + ') + ' + step + ')', twoSteps) +
                        ' - case when ' +
                        this._integerRemainder('(2 * abs(' + t + ') + ' + step + ')', this._bigintLiteral(stepValue * 4n)) +
                        ' = ' +
                        twoSteps +
                        ' then 1 else 0 end) * ' +
                        step
                    return '(select ' + formula + ' from (select ' + this._differenceTotalInTicks(context, d) + ' as t' + this._fromNoTable() + ') tsq_r)'
                }
                const sign = this._signOf(this._differenceTotalInTicks(context, d))
                const moved = '(2 * abs(' + this._differenceTotalInTicks(context, d) + ') + ' + step + ')'
                const movedAgain = '(2 * abs(' + this._differenceTotalInTicks(context, d) + ') + ' + step + ')'
                return (
                    '(' +
                    sign +
                    ' * (' +
                    this._differenceDivision(d, moved, twoSteps) +
                    ' - case when ' +
                    this._integerRemainder(movedAgain, this._bigintLiteral(stepValue * 4n)) +
                    ' = ' +
                    twoSteps +
                    ' then 1 else 0 end) * ' +
                    step +
                    ')'
                )
            }
        }
        return '(' + quotient + ' * ' + step + ')'
    }
    /**
     * Whether halfEven, which writes the total of a difference four times, writes it once, named in a scalar subquery: on a
     * database whose total is long and whose derived table sees the columns of the query around it (Oracle, SQL Server)
     */
    protected _differenceHalfEvenOverTotalOnce(): boolean {
        return false
    }
    /** The integer rounded to a multiple of the step in a mode of Temporal by the function of the library, which writes it once */
    protected _roundToFunction(value: string, step: string, mode: string): string {
        return 'tsq_round_to(' + value + ', ' + step + ", '" + mode + "')"
    }
    protected _signOf(value: string): string {
        return 'sign(' + value + ')'
    }
    /** The date of a value of a difference: the value of a date, the date of a date and time */
    protected _differenceDateOf(context: SqlBuildContext, d: PlainTemporalDifferenceSql, valueSource: SqlPart): string {
        return d.fields === 'date' ? this._appendSql(valueSource, context, false) : this._dateOfValue(context, valueSource)
    }
    /** The days from the date of the first value to the one of the second */
    private _differenceDays(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        return this._daysBetween(context, this._differenceDateOf(context, d, d.two), this._differenceDateOf(context, d, d.one))
    }
    /**
     * The whole difference in units of d.tick: the total of the database (see _differenceTotal), in nanoseconds for a
     * step that isn't a multiple of the unit of the database
     */
    private _differenceTotalInTicks(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        const total = this._differenceTotal(context, d)
        return d.inNanoseconds ? this._nanosecondsOfDatabaseTicks(total, this._temporalTick()) : total
    }
    /**
     * A whole difference in the smallest unit the database keeps as nanoseconds, to round it to a step that isn't a
     * multiple of that unit (a step of Temporal divides the next unit: only SQL Server, of 100 nanoseconds, has one)
     */
    protected _nanosecondsOfDatabaseTicks(ticks: string, tick: bigint): string {
        return '(' + ticks + ' * ' + this._bigintLiteral(tick) + ')'
    }
    /** An integer division that truncates toward zero of the whole difference (see _nanosecondsOfDatabaseTicks) */
    protected _differenceDivision(_d: PlainTemporalDifferenceSql, dividend: string, divisor: string): string {
        return this._truncatedDivision(dividend, divisor)
    }
    /**
     * The whole difference: in days for a date, otherwise in the smallest unit of time the database keeps (see
     * _temporalTick): the days of the dates and the time of the day of each value
     */
    protected _differenceTotal(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        switch (d.fields) {
            case 'date':
                return this._differenceDays(context, d)
            case 'yearMonth':
                return this._differenceMonths(context, d)
            case 'time':
                return this._differenceTime(context, d)
            default:
                return (
                    '(' +
                    this._differenceDays(context, d) +
                    ' * ' +
                    this._bigintLiteral(nanosecondsOfUnit['day'] / this._temporalTick()) +
                    ' + ' +
                    this._differenceTime(context, d) +
                    ')'
                )
        }
    }
    /** The months from the month of the year of the first value to the one of the second */
    private _differenceMonths(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        const two = this._integerPart(this._year(context, d.two)) + ' * 12 + ' + this._integerPart(this._month(context, d.two))
        const one = this._integerPart(this._year(context, d.one)) + ' * 12 + ' + this._integerPart(this._month(context, d.one))
        return '(' + two + ' - (' + one + '))'
    }
    /** The time from the time of the day of the first value to the one of the second, in the unit of the database */
    protected _differenceTime(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        return '(' + this._ticksSinceMidnight(context, d.two) + ' - ' + this._ticksSinceMidnight(context, d.one) + ')'
    }
    /** The days from one date to another; the dates appear in the SQL in this order (to, from) where the order matters */
    protected _daysBetween(_context: SqlBuildContext, to: string, from: string): string {
        return '(' + to + ' - ' + from + ')'
    }
    protected _addDaysToDate(_context: SqlBuildContext, date: string, days: string): string {
        return '(' + date + ' + ' + days + ')'
    }
    /** An integer computed from bigints, as the integer the database takes where it needs one (PostgreSQL's make_interval) */
    protected _integerOfBigint(sql: string): string {
        return sql
    }
    /**
     * The parts of a duration given as a value (a Temporal.Duration or its fields), multiplied by sign, as Temporal adds
     * it to a value of those fields
     */
    protected _constantDurationParts(value: unknown, typeClass: DataTypeClass, fields: 'date' | 'time' | 'timestamp', sign: 1 | -1): DurationParts {
        const duration = durationOfArgument(value, typeClass.type)
        if (!duration) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: 'duration' },
                'Invalid duration to add or subtract: ' + valueForMessage(value),
            )
        }
        return durationPartsFor(duration, fields, sign)
    }
    /** Whether the database keeps a duration in an interval of its own (PostgreSQL, Oracle) */
    protected _supportNativeDurations(): boolean {
        return true
    }
    /** Whether a duration value source is kept as its ISO 8601 text: on a database without intervals, or a text column */
    protected _isDurationKeptAsText(valueSource: SqlPart): boolean {
        if (!this._supportNativeDurations()) {
            return true
        }
        if (isDurationSum(valueSource)) {
            return this._isDurationSumKeptAsText()
        }
        // A duration computed from another one (negated, abs) is kept as that one
        const from = durationComputedFrom(valueSource)
        if (from) {
            return this._isDurationKeptAsText(from)
        }
        return (
            durationSqlDataTypeOf(sqlDataTypeOf(classOf((valueSource as ValueSourceNode).valueSource)), classOf((valueSource as ValueSourceNode).valueSource))
                ?.family === 'character string'
        )
    }
    /**
     * A part of the ISO 8601 text of a duration, with the function of the library tsq_duration_part: 'M' the months
     * (its years too), 'D' the days (its weeks too), 'S' the whole seconds of its time, 'N' the nanoseconds of the
     * second; each with the sign of the duration
     */
    protected _durationTextPart(
        context: SqlBuildContext,
        valueSource: SqlPart,
        part: 'M' | 'D' | 'S' | 'N' | 'sign' | 'largest' | 'years' | 'months' | 'weeks' | 'days' | 'hours' | 'minutes' | 'seconds',
    ): string {
        const fields = durationFieldsOf(valueSource)
        if (fields) {
            if (part === 'M' || part === 'D' || part === 'S' || part === 'N') {
                return this._durationOfFieldsPart(context, fields, part) ?? '0'
            }
            // Another part of the duration as it is kept: of its text
        }
        return this._durationPartFunctionName() + '(' + this._appendSql(valueSource, context, false) + ", '" + part + "')"
    }
    /**
     * A field of a duration as Temporal reads the duration kept: of its ISO 8601 text, the field as written (with
     * tsq_duration_part), the milliseconds, microseconds and nanoseconds of its fraction; of an interval, its fields
     */
    _durationField(context: SqlBuildContext, operand: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        const valueSource = this._temporalOperand(operand)
        const field = value as DurationField
        if (!this._isDurationKeptAsText(valueSource)) {
            return this._intervalField(context, valueSource, field)
        }
        switch (field) {
            case 'milliseconds':
                return '(' + this._truncatedDivision(this._durationTextPart(context, valueSource, 'N'), '1000000') + ')'
            case 'microseconds':
                return '(' + this._integerRemainder(this._truncatedDivision(this._durationTextPart(context, valueSource, 'N'), '1000'), '1000') + ')'
            case 'nanoseconds':
                return '(' + this._integerRemainder(this._durationTextPart(context, valueSource, 'N'), '1000') + ')'
            default:
                return this._durationTextPart(context, valueSource, field)
        }
    }
    /**
     * A field of an interval of PostgreSQL, as the duration read of it: it keeps months (the years of Temporal are its
     * months / 12), days and a time in microseconds, and no weeks nor nanoseconds (zero, null for a null interval)
     */
    protected _intervalField(context: SqlBuildContext, valueSource: SqlPart, field: DurationField): string {
        const interval = this._appendSqlParenthesis(valueSource, context, false)
        switch (field) {
            case 'years':
            case 'months':
            case 'days':
            case 'hours':
            case 'minutes':
                return 'cast(extract(' + field.slice(0, -1) + ' from ' + interval + ') as integer)'
            case 'seconds':
                return 'cast(trunc(extract(second from ' + interval + ')) as integer)'
            case 'milliseconds':
                return '(cast(trunc(extract(microseconds from ' + interval + ')) as integer) / 1000 % 1000)'
            case 'microseconds':
                return '(cast(trunc(extract(microseconds from ' + interval + ')) as integer) % 1000)'
            default:
                return 'case when ' + interval + ' is not null then 0 end'
        }
    }
    _durationSign(context: SqlBuildContext, operand: SqlPart): string {
        const valueSource = this._temporalOperand(operand)
        if (this._isDurationKeptAsText(valueSource)) {
            return this._durationTextPart(context, valueSource, 'sign')
        }
        // An interval whose fields have one sign: the sign of its seconds
        return 'cast(sign(extract(epoch from ' + this._appendSqlParenthesis(valueSource, context, false) + ')) as integer)'
    }
    _durationNegated(context: SqlBuildContext, operand: SqlPart): string {
        const valueSource = this._temporalOperand(operand)
        if (!this._isDurationKeptAsText(valueSource)) {
            return negatedSql(this._appendSqlParenthesis(valueSource, context, false))
        }
        if (this._libraryFunctionsInstalled()) {
            return this._durationNegatedFunctionName() + '(' + this._appendSql(valueSource, context, false) + ')'
        }
        // The text without its sign, or with a minus; a duration of zero as it is (Temporal writes it without sign)
        let result =
            'case when ' +
            this._textFirstCharacter(this._appendSql(valueSource, context, false)) +
            " = '-' then " +
            this._textFromSecondCharacter(this._appendSql(valueSource, context, false))
        result += ' when ' + this._durationTextPart(context, valueSource, 'sign') + ' = 0 then ' + this._appendSql(valueSource, context, false)
        result +=
            ' when ' +
            this._textFirstCharacter(this._appendSql(valueSource, context, false)) +
            " = '+' then " +
            this._textWithMinus(this._textFromSecondCharacter(this._appendSql(valueSource, context, false)))
        return result + ' else ' + this._textWithMinus(this._appendSql(valueSource, context, false)) + ' end'
    }
    _durationAbs(context: SqlBuildContext, operand: SqlPart): string {
        const valueSource = this._temporalOperand(operand)
        if (!this._isDurationKeptAsText(valueSource)) {
            const interval = this._appendSqlParenthesis(valueSource, context, false)
            return 'case when ' + interval + " < interval '0' then " + negatedSql(interval) + ' else ' + interval + ' end'
        }
        const result =
            'case when ' +
            this._textFirstCharacter(this._appendSql(valueSource, context, false)) +
            " in ('-', '+') then " +
            this._textFromSecondCharacter(this._appendSql(valueSource, context, false))
        return result + ' else ' + this._appendSql(valueSource, context, false) + ' end'
    }
    /**
     * The duration in a unit, as Temporal's `total`, with the function of the library tsq_duration_total: the months
     * (its years too), the weeks, the days, the whole seconds of the time and the nanoseconds of the second of the
     * duration, the year, the month and the day of the date of reference (0, 0, 0 without one), and the unit. The
     * function computes it with integers, the double rounded once as Temporal's, and fails without a date of reference
     * for a duration with years, months or weeks, as Temporal
     */
    _durationTotal(context: SqlBuildContext, operand: SqlPart, value: unknown, value2: unknown, _typeClass: DataTypeClass): string {
        const total = { unit: value2 as DurationTotalUnit, relativeTo: value as DurationTotalDate | SqlPart | undefined }
        const duration = this._temporalOperand(operand)
        let result =
            this._libraryFunctionsInstalled() && !this._differenceGivingItsFields(duration)
                ? this._durationTotalOfFunctionName() + '(' + this._durationOperandForFunction(context, duration) + ', '
                : this._durationTotalFunctionName() + '(' + this._durationPartsForTotal(context, duration) + ', '
        const relativeTo = total.relativeTo
        if (relativeTo === undefined) {
            result += '0, 0, 0'
        } else if (relativeTo instanceof ValueSourceNode) {
            const date = this._temporalOperand(relativeTo)
            result +=
                this._integerPart(this._year(context, date)) +
                ', ' +
                this._integerPart(this._month(context, date)) +
                ', ' +
                this._integerPart(this._day(context, date))
        } else {
            // The parts of a Temporal value, integers
            const date = relativeTo as DurationTotalDate
            result += String(date.year) + ', ' + String(date.month) + ', ' + String(date.day)
        }
        return result + ", '" + total.unit + "')"
    }
    /**
     * The months, the weeks, the days, the whole seconds and the nanoseconds of a duration, as the arguments of
     * tsq_duration_total: of its ISO 8601 text, with tsq_duration_part; of an interval of PostgreSQL, its fields
     */
    protected _durationPartsForTotal(context: SqlBuildContext, valueSource: SqlPart): string {
        const difference = this._differenceGivingItsFields(valueSource)
        if (difference) {
            return this._differencePartsForTotal(context, difference)
        }
        if (this._isDurationKeptAsText(valueSource)) {
            return (
                this._durationTextPart(context, valueSource, 'M') +
                ', ' +
                this._durationTextPart(context, valueSource, 'weeks') +
                ', ' +
                this._durationTextPart(context, valueSource, 'days') +
                ', ' +
                this._durationTextPart(context, valueSource, 'S') +
                ', ' +
                this._durationTextPart(context, valueSource, 'N')
            )
        }
        const interval = this._appendSqlParenthesis(valueSource, context, false)
        let result =
            'cast(extract(year from ' +
            interval +
            ') * 12 + extract(month from ' +
            interval +
            ') as bigint), 0, cast(extract(day from ' +
            interval +
            ') as bigint), '
        result +=
            'cast(extract(hour from ' +
            interval +
            ') * 3600 + extract(minute from ' +
            interval +
            ') * 60 + trunc(extract(second from ' +
            interval +
            ')) as bigint), '
        return result + 'cast(extract(microseconds from ' + interval + ') as bigint) % 1000000 * 1000'
    }
    /**
     * The difference (until, since) not rounded to the calendar a duration is, or undefined: tsq_duration_total takes its
     * fields as the difference computes them, not the duration made of them
     */
    private _differenceGivingItsFields(valueSource: SqlPart): PlainTemporalDifferenceSql | undefined {
        if (!(valueSource instanceof SqlOperationOfPart2Node) || (valueSource.operation !== '_until' && valueSource.operation !== '_since')) {
            return undefined
        }
        const d = this._differenceSqlOf(valueSource.receiver, valueSource.value, valueSource.value2, valueSource.operation === '_since')
        return this._differenceIsRoundedToTheCalendar(d) ? undefined : d
    }
    /**
     * The parts of a difference not rounded to the calendar as tsq_duration_total takes them: its weeks when they are its
     * largest unit (a duration with weeks needs a date of reference), and the rest as days (of a date) or as its time
     */
    private _differencePartsForTotal(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        if (d.fields === 'yearMonth') {
            return this._differenceWhole(context, d) + ', 0, 0, 0, 0'
        }
        if (d.difference.largestUnit !== 'week') {
            return d.fields === 'date' ? '0, 0, ' + this._differenceWhole(context, d) + ', 0, 0' : '0, 0, 0, ' + this._differenceTimeForTotal(context, d, false)
        }
        const week = this._bigintLiteral((7n * nanosecondsOfUnit['day']) / d.tick)
        const weeks = this._differenceDivision(d, this._differenceWhole(context, d), week)
        return (
            '0, ' +
            weeks +
            ', ' +
            (d.fields === 'date'
                ? '(' + this._integerRemainder(this._differenceWhole(context, d), week) + '), 0, 0'
                : '0, ' + this._differenceTimeForTotal(context, d, true))
        )
    }
    /**
     * The time of a difference as the whole seconds and the nanoseconds tsq_duration_total takes: of a time, its
     * nanoseconds; of a date and time, its seconds and the nanoseconds of the last one. Without its weeks when they are
     * given apart (afterWeeks)
     */
    protected _differenceTimeForTotal(context: SqlBuildContext, d: PlainTemporalDifferenceSql, afterWeeks: boolean): string {
        if (d.fields === 'time') {
            return '0, ' + this._nanosecondsOfDifference(this._differenceTimeOfTotal(context, d, afterWeeks), d)
        }
        const second = this._bigintLiteral(nanosecondsOfUnit['second'] / d.tick)
        const seconds = this._differenceDivision(d, this._differenceTimeOfTotal(context, d, afterWeeks), second)
        // The nanoseconds of less than a second: a bigint
        const nanoseconds = '(' + this._integerRemainder(this._differenceTimeOfTotal(context, d, afterWeeks), second) + ')'
        return seconds + ', ' + (d.tick === 1n ? nanoseconds : nanoseconds + ' * ' + this._bigintLiteral(d.tick))
    }
    /** The whole difference in units of d.tick, without its weeks when they are given apart (afterWeeks) */
    protected _differenceTimeOfTotal(context: SqlBuildContext, d: PlainTemporalDifferenceSql, afterWeeks: boolean): string {
        if (!afterWeeks) {
            return this._differenceWhole(context, d)
        }
        return '(' + this._integerRemainder(this._differenceWhole(context, d), this._bigintLiteral((7n * nanosecondsOfUnit['day']) / d.tick)) + ')'
    }
    /**
     * A duration plus or minus another one (sign), as Temporal's add and subtract, with the function of the library
     * tsq_duration_add: the largest field that isn't zero, the days, the whole seconds and the nanoseconds of each one
     * (see _durationPartsForSum), and the sign. Where the database has intervals the sum is one (PostgreSQL), or its ISO
     * 8601 text (see _isDurationSumKeptAsText)
     */
    _durationAdd(context: SqlBuildContext, operand: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        return this._appendDurationSum(context, operand, value, 1)
    }
    _durationSubtract(context: SqlBuildContext, operand: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        return this._appendDurationSum(context, operand, value, -1)
    }
    private _appendDurationSum(context: SqlBuildContext, operand: SqlPart, value: unknown, sign: 1 | -1): string {
        if (this._libraryFunctionsInstalled()) {
            // The functions of the library take each duration whole, writing it once
            let sum = this._durationSumFunctionName() + '(' + this._durationOperandForFunction(context, this._temporalOperand(operand)) + ', '
            if (value instanceof ValueSourceNode) {
                sum += this._durationOperandForFunction(context, this._temporalOperand(value))
            } else {
                const duration = durationOfArgument(value, 'duration')
                if (!duration) {
                    throw new TsSqlProcessingError(
                        { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: 'duration' },
                        'Invalid duration to add or subtract: ' + valueForMessage(value),
                    )
                }
                sum += this._durationTextLiteral(durationIsoText(duration))
            }
            return sum + ', ' + sign + ')'
        }
        let result = this._durationAddFunctionName() + '(' + this._durationPartsForSum(context, this._temporalOperand(operand)) + ', '
        if (value instanceof ValueSourceNode) {
            result += this._durationPartsForSum(context, this._temporalOperand(value))
        } else {
            const duration = durationOfArgument(value, 'duration')
            if (!duration) {
                throw new TsSqlProcessingError(
                    { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: 'duration' },
                    'Invalid duration to add or subtract: ' + valueForMessage(value),
                )
            }
            // The parts of a Temporal value, integers
            const time =
                ((((BigInt(duration.hours) * 60n + BigInt(duration.minutes)) * 60n + BigInt(duration.seconds)) * 1000n + BigInt(duration.milliseconds)) *
                    1000n +
                    BigInt(duration.microseconds)) *
                    1000n +
                BigInt(duration.nanoseconds)
            result +=
                String(largestFieldOf(duration)) + ', ' + String(duration.days) + ', ' + String(time / 1_000_000_000n) + ', ' + String(time % 1_000_000_000n)
        }
        return result + ', ' + sign + ')'
    }
    /**
     * The largest field that isn't zero, the days, the whole seconds of the time and the nanoseconds of the second of a
     * duration, as the arguments of tsq_duration_add: of its ISO 8601 text, with tsq_duration_part; of an interval of
     * PostgreSQL, its fields (its months are its years and months, it has no weeks)
     */
    protected _durationPartsForSum(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isDurationKeptAsText(valueSource)) {
            return (
                this._durationTextPart(context, valueSource, 'largest') +
                ', ' +
                this._durationTextPart(context, valueSource, 'days') +
                ', ' +
                this._durationTextPart(context, valueSource, 'S') +
                ', ' +
                this._durationTextPart(context, valueSource, 'N')
            )
        }
        const interval = this._appendSqlParenthesis(valueSource, context, false)
        const fraction = 'abs(cast(extract(microseconds from ' + interval + ') as bigint) % 1000000)'
        let result =
            'case when extract(year from ' +
            interval +
            ') <> 0 or extract(month from ' +
            interval +
            ') <> 0 then 1 when extract(day from ' +
            interval +
            ') <> 0 then 3 when extract(hour from ' +
            interval +
            ') <> 0 then 4 when extract(minute from ' +
            interval +
            ') <> 0 then 5'
        result +=
            ' when trunc(extract(second from ' +
            interval +
            ')) <> 0 then 6 when ' +
            fraction +
            ' >= 1000 then 7 when ' +
            fraction +
            ' <> 0 then 8 else 10 end, '
        result +=
            'cast(extract(day from ' +
            interval +
            ') as bigint), cast(extract(hour from ' +
            interval +
            ') * 3600 + extract(minute from ' +
            interval +
            ') * 60 + trunc(extract(second from ' +
            interval +
            ')) as bigint), '
        return result + 'cast(extract(microseconds from ' + interval + ') as bigint) % 1000000 * 1000'
    }
    /** Whether a duration plus or minus another one is the ISO 8601 text of the sum, where the database has intervals */
    protected _isDurationSumKeptAsText(): boolean {
        return false
    }
    /**
     * A duration as the functions of the library that take it whole receive it (tsq_duration_sum, tsq_duration_total_of):
     * its ISO 8601 text, or its interval where the function takes one (PostgreSQL)
     */
    protected _durationOperandForFunction(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendSql(valueSource, context, false)
    }
    /**
     * A duration of the query kept in an interval of the database, written in a column that keeps its ISO 8601 text: the
     * text, as the library writes a duration it sends (only a database with intervals has both)
     */
    protected _durationIntervalAsText(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._durationOperandForFunction(context, valueSource)
    }
    /**
     * A duration of the query kept as its ISO 8601 text, written in a column that keeps it in an interval of the database:
     * the interval of its parts (only a database with intervals has both)
     */
    protected _durationTextAsInterval(context: SqlBuildContext, valueSource: SqlPart, _column: SqlPart): string {
        return this._appendSql(valueSource, context, false)
    }
    /**
     * The value (of any type), or an error of the query when the condition holds, as Temporal throws: the value when the
     * day 28 of February 2001 is valid, the day 29 checked when the condition holds. A null condition is no error
     */
    protected _anyValueOrErrorWhen(context: SqlBuildContext, value: string, condition: string): string {
        return 'case when ' + this._validDayOrError(context, '2001', '2', 'case when ' + condition + ' then 29 else 28 end') + ' = 28 then ' + value + ' end'
    }
    /** The ISO 8601 text of a duration given as a value, written in the query: a text of the library, of digits and letters */
    protected _durationTextLiteral(text: string): string {
        return "'" + text + "'"
    }
    /** The name of the function of the library that adds and subtracts two durations given whole */
    protected _durationSumFunctionName(): string {
        return 'tsq_duration_sum'
    }
    /** The name of the function of the library that gives the total of a duration given whole */
    protected _durationTotalOfFunctionName(): string {
        return 'tsq_duration_total_of'
    }
    /** The name of the function of the library that adds and subtracts durations */
    protected _durationAddFunctionName(): string {
        return 'tsq_duration_add'
    }
    /** The name of the function of the library that gives the total of a duration */
    protected _durationTotalFunctionName(): string {
        return 'tsq_duration_total'
    }
    protected _textFirstCharacter(text: string): string {
        return 'substr(' + text + ', 1, 1)'
    }
    protected _textFromSecondCharacter(text: string): string {
        return 'substr(' + text + ', 2)'
    }
    protected _textWithMinus(text: string): string {
        return "'-' || " + text
    }
    /** The name of the function of the library that reads a part of the ISO 8601 text of a duration */
    protected _durationPartFunctionName(): string {
        return 'tsq_duration_part'
    }
    /** Whether the database supports a databaseTimeZone other than UTC, completing the zone of a value with its session */
    protected _supportDatabaseOutsideUtc(): boolean {
        return false
    }
    _isDatabaseOutsideUtc(): boolean {
        const zone = this.connectionConfiguration.databaseTimeZone
        return zone !== undefined && zone !== 'UTC' && !isUtcTimeZoneName(zone)
    }
    /** Rejects, for each query executed, a configuration of the connection this database can't honor */
    _checkConnectionConfiguration(): void {
        dayOfStoredYearMonthsOf(this.connectionConfiguration.dayOfStoredYearMonths)
        yearOfStoredMonthDaysOf(this.connectionConfiguration.yearOfStoredMonthDays)
        dateOfStoredTimesOf(this.connectionConfiguration.dateOfStoredTimes)
        if (!this._isDatabaseOutsideUtc()) {
            return
        }
        const zone = this.connectionConfiguration.databaseTimeZone
        if (!this._supportDatabaseOutsideUtc()) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_CONFIGURATION', name: 'databaseTimeZone', value: zone },
                'A databaseTimeZone other than UTC is not supported on this database (' +
                    valueForMessage(zone) +
                    '): it can\'t complete the zone of a value without zone for every date (see "A database outside UTC" in the documentation)',
            )
        }
        const referenceDate = this.connectionConfiguration.dateToConvertTimesBetweenZones
        if (referenceDate !== undefined && referenceDate !== 'today' && !/^\d{4}-\d{2}-\d{2}$/.test(referenceDate)) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_CONFIGURATION', name: 'dateToConvertTimesBetweenZones', value: referenceDate },
                "dateToConvertTimesBetweenZones must be a date 'YYYY-MM-DD' or 'today': " + valueForMessage(referenceDate),
            )
        }
    }
    protected _appendSqlForDatePartArgument(valueSource: SqlPart, context: SqlBuildContext): string {
        // A const receiver is forced to carry its type cast: an untyped placeholder inside
        // `extract(... from $1)` has no type for the engine to resolve.
        if (valueSource instanceof ValueSourceNode && valueSource.isConstValue()) {
            return this._appendSql(this._typedOperand(valueSource, undefined), context, true)
        }
        return this._appendSql(valueSource, context, false)
    }
}
