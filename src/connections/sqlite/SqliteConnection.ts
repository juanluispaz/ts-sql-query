import type { NAggregate, NConnection, NNotNestedAggregate, NSource } from '../../vocabulary/sourceName.js'
import { asPublicValueSource } from '../../nodes/ValueSourceNode.js'
import { argumentNumber, nativeNameFor, nativeTypeParts, withNativeName } from '../../sqlDataTypes/sqlDataTypeNames.js'
import type { QueryRunner } from '../../queryRunners/QueryRunner.js'
import { SqliteSqlBuilder } from '../../sqlBuilders/sqlite/SqliteSqlBuilder.js'
import { type AggregatedArrayColumns, type SourceOfAggregatedArray, AbstractConnection } from '../AbstractConnection.js'
import { ConnectionImpl, connectionImplOf } from '../ConnectionImpl.js'
import type { SqliteDateTimeFormat, SqliteDateTimeFormatType, SqliteDecimalStrategy } from './SqliteConfiguration.js'
import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import type { ResultObjectValuesForAggregatedArray } from '../../complexProjections/resultWithOptionalsAsUndefined.js'
import type { ResultObjectValuesProjectedAsNullableForAggregatedArray } from '../../complexProjections/resultWithOptionalsAsNull.js'
import type { source, valueType } from '../../vocabulary/marks.js'
import { libraryConversionFromDB } from '../../queryBuilders/AbstractQueryBuilder.js'
import { pad, setTheHourOfALocalDate, yearText } from '../../values/calendar.js'
import { aggregateAsArrayDistinctOf, aggregateAsArrayOfOneColumnDistinctOf, anyValueOf, stringConcatDistinctOf } from '../connectionMembers.js'
import type { SameDB } from '../../vocabulary/sources.js'
import type {
    ProjectionOutput,
    TypeAdapterProjectionContext,
    TypeAdapterValueFromDBContext,
    TypeAdapterValueToDBContext,
} from '../../typeAdapters/TypeAdapter.js'
import type { SqlDataType } from '../../sqlDataTypes/SqlDataType.js'
import {
    isBigintClass,
    isInstantClass,
    isLocalDateClass,
    isLocalDateTimeClass,
    isLocalTimeClass,
    isPlainDateClass,
    isPlainDateTimeClass,
    isPlainMonthDayClass,
    isPlainTimeClass,
    isPlainYearMonthClass,
} from '../../typeSystem/familyQuestions.js'
import { instantToDB, plainDateTimeToDB, plainDateToDB, plainTimeToDB, plainYearMonthOrMonthDayToDB } from '../valuesToDB.js'
import { isKeptInADateClass, isPlainTemporalClass } from '../../queryRunners/plainTemporalValues.js'
import { parseInstantText, plainDateText } from '../../values/temporal/plainDateTimeText.js'
import { temporalFor } from '../../values/temporal/temporal.js'
import type { TemporalPlainDate, TemporalPlainDateTime, TemporalPlainTime } from '../../vocabulary/temporalTypes.js'
import { isExactDecimalSql, sqlDataTypeDescribes, typeSqlDataTypeOf } from '../../typeSystem/sqlFamilyQuestions.js'
import { isDateTimeTextOutOfCalendar, utcDateText, utcTimeText } from '../../values/utcDateTimeText.js'
import { valueForMessage } from '../../errors/valueForMessage.js'
import type { AnyValueSource, TypedValueSource } from '../../typeSystem/valueSource.js'
import type { AggregatedArrayProjectableAsNullableType, AggregatedArrayType } from '../../typeSystem/aggregatedArrays.js'
import type { ValueSourceLike, RemapValueSourceTypeWithOptionalType, ValueSource } from '../../typeSystem/base.js'
import type { StringType } from '../../typeSystem/strings.js'

export abstract class SqliteConnection<NAME extends string> extends AbstractConnection<NConnection<'sqlite', NAME>> {
    static {
        Object.defineProperty(this, libraryConversionFromDB, { value: true })
    }
    /**
     * The SQL data type of a column of SQLite, as it is declared (`pragma table_info`), with that name as its native
     * one: the six types of a STRICT table as they are (`INTEGER`, `INT`, `REAL`, `TEXT`, `BLOB`, `ANY`); in a table
     * that isn't STRICT, the common names of the other databases (`VARCHAR(n)`, `DECIMAL(p, s)`, `DATETIME`,
     * `BOOLEAN`, `UUID`, …), the intent of who wrote them; any other name, a user-defined type (override this method
     * to read a name of your own); no name, a value of any type
     */
    override sqlDataTypeFrom(nativeName: string): SqlDataType {
        return withNativeName(sqliteFamilyOf(nativeName), 'sqlite', nativeName)
    }
    /**
     * The type of a STRICT table of SQLite for a SQL data type: its native name of SQLite when it has one, otherwise
     * where this connection stores it (a date as its date and time format says, a uuid as its uuid strategy says, a
     * decimal as text); undefined when SQLite can't hold it (never another type)
     */
    protected override buildNativeSqlDataTypeOf(sqlDataType: SqlDataType): string | undefined {
        const native = nativeNameFor(sqlDataType, 'sqlite')
        if (native !== undefined) {
            return native
        }
        switch (sqlDataType.family) {
            case 'exact numeric':
                return sqlDataType.bytes !== undefined || sqlDataType.scale === 0 ? 'INTEGER' : 'TEXT'
            case 'approximate numeric':
                return 'REAL'
            case 'boolean':
                return 'INTEGER'
            case 'character string':
            case 'document':
            case 'enumeration':
                return 'TEXT'
            case 'datetime': {
                const fields = sqlDataType.fields
                if (fields === 'year') return undefined
                const format: string = this.getDateTimeFormat(fields === 'timestamp' ? 'dateTime' : fields)
                return format.endsWith('as real number') ? 'REAL' : format.endsWith('as integer') ? 'INTEGER' : 'TEXT'
            }
            case 'binary string':
                return sqlDataType.external ? undefined : 'BLOB'
            case 'uuid':
                return this.uuidStrategy === 'uuid-extension' ? 'BLOB' : 'TEXT'
            case 'variant':
                return 'ANY'
            default:
                return undefined
        }
    }

    /**
     * How a uuid is stored: `'uuid-extension'` (the default), a blob of 16 bytes converted with the functions `uuid`,
     * `uuid_str` and `uuid_blob` of SQLite's uuid extension, which some builds of SQLite have and
     * `registerSqliteFunctions` registers; `'string'`, a text column, whose uuids are sent and read in lower case; or
     * `'string as sent'`, a text column whose uuids are sent and read in the case they have
     */
    protected uuidStrategy: 'string' | 'string as sent' | 'uuid-extension' = 'uuid-extension'

    /**
     * How an exact decimal is stored, computed, compared and ordered. SQLite has no exact decimal type: a
     * decimal lives in a `TEXT` column (of a `STRICT` table, so SQLite doesn't turn it into a floating point
     * number). Every strategy is exact: an operation it can't do exactly is rejected when the query is built.
     *
     * - `'decimal-extension and tsq-functions'`: the functions of the `decimal` extension of SQLite (`decimal_add`,
     *   `decimal_sub`, `decimal_mul`, `decimal_sum` and `decimal_cmp`, written in C when the extension is loaded),
     *   plain SQL for the order by, `min`, `max` and the grouping, and functions of the library (`tsq_`) for what the
     *   extension doesn't have: `ceil`, `floor`, `round`, `roundn` and `modulo`.
     * - `'decimal-functions'`: the functions of the `decimal` extension and the ones of the library for the order by,
     *   the grouping, `min` and `max` (`tsq_decimal_key`, `tsq_decimal_min`, `tsq_decimal_max`).
     * - `'text'`: plain SQL, no function to register; the arithmetic, the sums and the roundings are rejected.
     *
     * Each has a canonical text variant (`'… with canonical text'`, and `'canonical text'` for `'text'`), the default
     * being `'decimal-extension and tsq-functions with canonical text'`: the library writes every value in its
     * canonical text (`007.50` as `7.5`, `-0.00` as `0`) and takes the values stored as written so, which compare,
     * group and remove duplicates as their text. The values read come back so (`1.50` is read as `1.5`).
     *
     * See the SQLite page of the documentation.
     */
    protected decimalStrategy: SqliteDecimalStrategy = 'decimal-extension and tsq-functions with canonical text'

    /**
     * Whether the functions of the library are registered in the connection of the driver (`registerSqliteFunctions`):
     * `'installed'` or `'not installed'` (the default). The ones a setting of the connection needs (of its decimal
     * strategy, of its uuid strategy) and the ones of durations are called anyway. With them registered the library also
     * calls `tsq_ci_replace` for `replaceAllInsensitive`, which ignores the case of the text; without it, SQLite's
     * `replace` distinguishes the case (SQLite has no `replace` that ignores it), `tsq_round_to` for a rounding, the functions of
     * durations that take them whole (`tsq_duration_sum`, `tsq_duration_total_of`, `tsq_duration_round_of`,
     * `tsq_duration_negated`, the ones that add a duration of the query to a value, `tsq_day_in_month_or_error`, `tsq_utc_of_epoch`, `tsq_date_with`), and
     * `tsq_zoned_wall` for the date and time and the parts of a zoned date and time kept as its text, which write the
     * value once. The connectors without functions
     * written in JavaScript (`bun:sql`) can't register them.
     */
    protected libraryFunctions: 'installed' | 'not installed' = 'not installed'

    /**
     * Says that SQLite runs in the same zone as the application, so the date functions computed
     * by the database give what JavaScript gives for the same value. SQLite reads the zone from
     * the C library, so set it when the process starts: changing `process.env.TZ` afterwards
     * doesn't reach SQLite under Bun with a native driver.
     *
     * With it, `getTime()` reads a local text in the local zone, the other getters of a time or a
     * date time in a UTC or numeric format read it in the local zone, and `currentDate()` in those
     * formats returns the local day. Those expressions run slower, and SQLite doesn't accept them
     * in a `check` or in an index. By default (`false`), those functions work in UTC.
     *
     * See the SQLite page of the documentation.
     */
    protected sqliteRunsInApplicationTimeZone: boolean = false
    /**
     * The scale of `roundn` is a whole number of decimals, and SQLite truncates a fractional one (`roundn(1.6)` rounds to
     * 1 decimal), while the other databases round it. ts-sql-query rounds it on every database: a number is sent
     * rounded, ties away from zero, and an expression that isn't an integer is written rounded (`round(<scale>)`), so
     * `roundn(1.6)` rounds to 2 decimals.
     *
     * Setting this flag to `true` sends and writes the scale as it is, and SQLite truncates it as it does natively.
     */
    protected usePlatformDependentRound: boolean = false

    /** A connection to SQLite that sends its queries through the query runner given */
    constructor(queryRunner: QueryRunner, sqlBuilder = new SqliteSqlBuilder()) {
        super(queryRunner, sqlBuilder, SqliteConnectionImpl)
        queryRunner.useDatabase('sqlite')
    }

    /**
     * As `aggregateAsArray`, with each different object once: two objects are the same when all their properties are
     */
    aggregateAsArrayDistinct<COLUMNS extends AggregatedArrayColumns<NConnection<'sqlite', NAME>>>(
        columns: COLUMNS & NNotNestedAggregate<SourceOfAggregatedArray<COLUMNS>, NConnection<'sqlite', NAME>>,
    ): ValueSource<
        SourceOfAggregatedArray<COLUMNS> | NAggregate<NConnection<'sqlite', NAME>>,
        AggregatedArrayProjectableAsNullableType<
            Array<{ [P in keyof ResultObjectValuesForAggregatedArray<COLUMNS>]: ResultObjectValuesForAggregatedArray<COLUMNS>[P] }>,
            Array<{
                [
                    P in keyof ResultObjectValuesProjectedAsNullableForAggregatedArray<COLUMNS>
                ]: ResultObjectValuesProjectedAsNullableForAggregatedArray<COLUMNS>[P]
            }>
        >,
        'required'
    > {
        return asPublicValueSource(aggregateAsArrayDistinctOf(columns))
    }
    /** As `aggregateAsArrayOfOneColumn`, with each different value once */
    aggregateAsArrayOfOneColumnDistinct<VALUE extends TypedValueSource<any, any, any>>(
        value: VALUE & NNotNestedAggregate<VALUE[typeof source], NConnection<'sqlite', NAME>>,
    ): ValueSource<VALUE[typeof source] | NAggregate<NConnection<'sqlite', NAME>>, AggregatedArrayType<Array<VALUE[typeof valueType]>>, 'required'> {
        return asPublicValueSource(aggregateAsArrayOfOneColumnDistinctOf(value))
    }
    /**
     * As `stringConcat`, with each different text once, joined with the default separator `','`, in any order: SQLite
     * rejects `distinct` with a separator, so there is no separator to give (`stringConcat(value, separator)` takes one,
     * with the repeated texts). Optional: no value without rows
     */
    stringConcatDistinct<SOURCE extends NSource>(
        value: ValueSourceLike<SOURCE, StringType, any> & SameDB<NConnection<'sqlite', NAME>> & NNotNestedAggregate<SOURCE, NConnection<'sqlite', NAME>>,
    ): ValueSource<SOURCE | NAggregate<NConnection<'sqlite', NAME>>, StringType, 'optional'>
    stringConcatDistinct(value: AnyValueSource): unknown {
        return stringConcatDistinctOf(value, undefined)
    }

    /**
     * Any value of the group, for a column that isn't in the group by, of the data type of the value: on SQLite the
     * value is written as it is, a bare column, which SQLite takes from one of the rows of the group. Optional: when some
     * rows of the group have null, the result can be null even if others have a value
     */
    anyValue<TYPE extends TypedValueSource<any, any, any>>(
        value: TYPE & SameDB<NConnection<'sqlite', NAME>> & NNotNestedAggregate<TYPE[typeof source], NConnection<'sqlite', NAME>>,
    ): RemapValueSourceTypeWithOptionalType<TYPE[typeof source] | NAggregate<NConnection<'sqlite', NAME>>, TYPE, 'optional'> {
        return asPublicValueSource(anyValueOf(value))
    }

    /**
     * Minimum SQLite version the generated SQL must support, encoded as
     * `major * 1_000_000 + minor * 1_000 + patch` (e.g. `3_035_000` for
     * SQLite 3.35.0, `3_029_000` for SQLite 3.29.0). Defaults to
     * `Number.POSITIVE_INFINITY` (latest).
     *
     * Recognised breakpoints:
     * - `>= 3_042_000`: the `'subsec'` modifier (added in SQLite 3.42) is used
     *   with `unixepoch()` to obtain Unix-milliseconds values without going
     *   through `julianday()` arithmetic.
     * - `>= 3_038_000`: the `unixepoch()` function (added in SQLite 3.38) is
     *   used instead of `cast(strftime('%s', ...) as integer)` to obtain
     *   Unix-seconds values.
     * - `>= 3_035_000`: the `RETURNING` clause (added in SQLite 3.35 for
     *   `DELETE`, `INSERT` and `UPDATE`) is emitted on `INSERT` to retrieve the
     *   last inserted id directly from the statement.
     * - `>= 3_030_000`: native `NULLS FIRST` / `NULLS LAST` syntax in
     *   `ORDER BY` is emitted (added in SQLite 3.30).
     * - below those breakpoints, `NULLS FIRST` / `NULLS LAST` ordering is
     *   emulated, `last_insert_rowid()` is used to retrieve the inserted id,
     *   and `strftime('%s', ...)` / `julianday()` arithmetic is used to obtain
     *   Unix timestamps.
     */
    declare protected compatibilityVersion: number

    /**
     * How a date, a time or a date and time is stored (the argument says which): as a text, in the zone of the
     * application (`'localdate …'`) or in UTC (`'UTC …'`), with seconds or milliseconds, or as a number, a Julian day
     * or a Unix time in seconds or milliseconds. `'localdate milliseconds as text'` by default for the three. Override
     * it to choose another. A value read is accepted in any of these forms
     */
    protected getDateTimeFormat(_type: SqliteDateTimeFormatType): SqliteDateTimeFormat {
        return 'localdate milliseconds as text'
    }
    /**
     * How a number is read where a date of a text format is expected: by default (`false`) an integer is a Unix time
     * and a number with decimals a Julian day; `true` reads every number as a Julian day, so a Julian day at noon, an
     * integer, isn't read as a Unix time
     */
    protected treatUnexpectedIntegerDateTimeAsJulian: boolean = false
    /**
     * How a text without zone is read where a date of a number format (a Julian day or a Unix time) is expected: by
     * default (`false`) in the zone of the application; `true` reads it in UTC
     */
    protected treatUnexpectedStringDateTimeAsUTC: boolean = false
    /**
     * Where a date of a text format is expected and an integer is read as a Unix time: by default (`false`) its seconds
     * since 1970-01-01; `true` reads its milliseconds
     */
    protected unexpectedUnixDateTimeAreMilliseconds: boolean = false

    /**
     * The SQL of a value as it leaves the database, as the type requested for it in the context. On SQLite, a real
     * inside the JSON of an aggregated array is written with all its digits, and compares as `'columnEquality'`
     */
    protected override transformProjection(sql: string, context: TypeAdapterProjectionContext): string {
        const declared = context.requestedSqlDataType
        const sqlDataType =
            declared !== undefined && sqlDataTypeDescribes(declared, context.requestedType) ? declared : typeSqlDataTypeOf(context.requestedType)
        if (context.output === 'aggregatedArrayValue' && sqlDataType?.family === 'approximate numeric') {
            // The JSON functions write a real with 15 significant digits: it goes as the JSON number of its 17 (printf
            // gives at most 16 without '!'). An integer goes the same way, as the double it is, so that a distinct
            // keeps one of 2 and 2.0, as SQLite compares them. printf gives 0.0 of a null, Inf of an infinity (json()
            // reads it only from SQLite 3.42) and a number of a text: those are written by the JSON function. The JSON
            // text keeps which values are equal, not their order
            context.comparison = 'columnEquality'
            return (
                'case when typeof(' +
                sql +
                ") in ('real', 'integer') and abs(" +
                sql +
                ") < 9e999 then json(printf('%!.17g', " +
                sql +
                ')) else ' +
                sql +
                ' end'
            )
        }
        return super.transformProjection(sql, context)
    }
    /**
     * Converts a value received from the database as the type requested for it in the context, as the connection of
     * every database does. On SQLite, a date or a time is read in the format `getDateTimeFormat` gives for it, and in
     * the other formats as `treatUnexpectedIntegerDateTimeAsJulian`, `treatUnexpectedStringDateTimeAsUTC` and
     * `unexpectedUnixDateTimeAreMilliseconds` say
     */
    protected override transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext): unknown {
        if (value === null || value === undefined || (value === '' && !this.allowEmptyString)) {
            return super.transformValueFromDB(value, context)
        }
        if (isPlainTemporalClass(context.requestedType)) {
            // A Temporal value without zone kept as a number (a Julian day, a Unix time) is read as the digits of the
            // UTC instant it gives; a text is read by the connection, with all its digits
            const kind: SqliteDateTimeFormatType = isKeptInADateClass(context.requestedType)
                ? 'date'
                : isPlainTimeClass(context.requestedType)
                  ? 'time'
                  : 'dateTime'
            const number = numberReceived(value)
            if (number !== undefined) {
                return super.transformValueFromDB(
                    new Date(connectionImplOf<SqliteConnectionImpl>(this).millisecondsOfNumber(number, kind, this.getDateTimeFormat(kind))),
                    context,
                )
            }
            return super.transformValueFromDB(value, context)
        }
        if (isInstantClass(context.requestedType)) {
            // An instant kept as a number (a Julian day, a Unix time) is that instant; a text, with all its digits, the
            // instant of its offset, or else of the zone its format says (getDateTimeFormat('dateTime'), as a localDateTime)
            const temporal = temporalFor(context.requestedType.type)
            if (value instanceof temporal.Instant) {
                return value
            }
            const number = numberReceived(value)
            if (number !== undefined) {
                const milliseconds = connectionImplOf<SqliteConnectionImpl>(this).millisecondsOfNumber(number, 'dateTime', this.getDateTimeFormat('dateTime'))
                if (!isNaN(milliseconds)) {
                    return temporal.Instant.fromEpochMilliseconds(milliseconds)
                }
            } else if (typeof value === 'string') {
                const format = this.getDateTimeFormat('dateTime')
                const textZone =
                    format.startsWith('UTC') || (!format.startsWith('localdate') && this.treatUnexpectedStringDateTimeAsUTC) ? 'UTC' : temporal.Now.timeZoneId()
                const received = parseInstantText(value, textZone, context.requestedType.type)
                if (received) {
                    return received
                }
            }
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: context.requestedType.type },
                'Invalid instant value received from the db: ' + valueForMessage(value),
            )
        }
        if (isLocalDateClass(context.requestedType)) {
            const result = connectionImplOf<SqliteConnectionImpl>(this).dateOfReceived(
                value,
                'date',
                context.requestedType.type,
                this.getDateTimeFormat('date'),
            )
            setTheHourOfALocalDate(result)
            return result
        }
        if (isLocalTimeClass(context.requestedType)) {
            const result = connectionImplOf<SqliteConnectionImpl>(this).dateOfReceived(
                value,
                'time',
                context.requestedType.type,
                this.getDateTimeFormat('time'),
            )
            result.setFullYear(1970, 0, 1)
            return result
        }
        if (isLocalDateTimeClass(context.requestedType)) {
            return connectionImplOf<SqliteConnectionImpl>(this).dateOfReceived(
                value,
                'dateTime',
                context.requestedType.type,
                this.getDateTimeFormat('dateTime'),
            )
        }
        return super.transformValueFromDB(value, context)
    }
    /**
     * Converts a value sent to the database as the type requested for it in the context, as the connection of every
     * database does. On SQLite, a date or a time is sent in the format `getDateTimeFormat` gives for it, and a bigint
     * whose SQL data type is wider than the 64 bits of SQLite as its text
     */
    protected override transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext): unknown {
        if (value === null || value === undefined || (value === '' && !this.allowEmptyString)) {
            return super.transformValueToDB(value, context)
        }
        if (isBigintClass(context.requestedType) && isExactDecimalSql(context.requestedType)) {
            // An integer whose SQL data type is wider than the 64 bits of SQLite is an exact number kept as its text, as
            // an exact decimal is: the SQL of the library computes and compares it with the decimal functions
            if (typeof value === 'bigint') {
                return value.toString()
            }
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: context.requestedType.type },
                'Invalid bigint value to send to the db: ' + valueForMessage(value),
            )
        }
        const requestedType = context.requestedType
        const type = requestedType.type
        if (isInstantClass(requestedType)) {
            // An instant, kept in the format of a localDateTime (getDateTimeFormat('dateTime')): a text of its wall clock
            // in UTC, or in the zone of the process for a localdate format, or its number
            const format = this.getDateTimeFormat('dateTime')
            const zone = format.startsWith('localdate') ? temporalFor(type).Now.timeZoneId() : 'UTC'
            const dateTime = instantToDB(value, type).toZonedDateTimeISO(zone).toPlainDateTime()
            return sqlitePlainTemporalValue(dateTime, dateTime, format, type)
        }
        // A Temporal value without zone of the type, kept in the format of its type (getDateTimeFormat)
        if (isPlainDateClass(requestedType)) {
            return sqlitePlainTemporalValue(plainDateToDB(value, type), undefined, this.getDateTimeFormat('date'), type)
        }
        if (isPlainYearMonthClass(requestedType) || isPlainMonthDayClass(requestedType)) {
            const date = plainYearMonthOrMonthDayToDB(value, requestedType, type, this.dayOfStoredYearMonths, this.yearOfStoredMonthDays)
            return sqlitePlainTemporalValue(date, undefined, this.getDateTimeFormat('date'), type)
        }
        if (isPlainTimeClass(requestedType)) {
            return sqlitePlainTemporalValue(undefined, plainTimeToDB(value, type), this.getDateTimeFormat('time'), type)
        }
        if (isPlainDateTimeClass(requestedType)) {
            const dateTime = plainDateTimeToDB(value, type)
            return sqlitePlainTemporalValue(dateTime, dateTime, this.getDateTimeFormat('dateTime'), type)
        }
        if (isLocalDateClass(context.requestedType)) {
            if (value instanceof Date && !isNaN(value.getTime())) {
                const dateTimeFormat = this.getDateTimeFormat('date')
                switch (dateTimeFormat) {
                    case 'Julian day as real number':
                        return millisecondsToJulian(utcDayOf(value.getFullYear(), value.getMonth(), value.getDate()))
                    case 'Unix time seconds as integer':
                        return Math.trunc(utcDayOf(value.getFullYear(), value.getMonth(), value.getDate()) / 1000)
                    case 'Unix time milliseconds as integer':
                        return utcDayOf(value.getFullYear(), value.getMonth(), value.getDate())
                    default:
                        return sqliteDateTimeText(value, 'date', sqliteFormatFlagsOf(dateTimeFormat))
                }
            }
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: context.requestedType.type },
                `Invalid localDate value to send to the db: ${valueForMessage(value)} (type ${typeof value})`,
            )
        }
        if (isLocalTimeClass(context.requestedType)) {
            if (value instanceof Date && !isNaN(value.getTime())) {
                const dateTimeFormat = this.getDateTimeFormat('time')
                switch (dateTimeFormat) {
                    case 'Julian day as real number': {
                        const milliseconds = Date.UTC(1970, 0, 1, value.getUTCHours(), value.getUTCMinutes(), value.getUTCSeconds(), value.getUTCMilliseconds())
                        return millisecondsToJulian(milliseconds) - 2440587.5 /* 1970-01-01 */
                    }
                    case 'Unix time seconds as integer':
                        return Math.trunc(
                            Date.UTC(1970, 0, 1, value.getUTCHours(), value.getUTCMinutes(), value.getUTCSeconds(), value.getUTCMilliseconds()) / 1000,
                        )
                    case 'Unix time milliseconds as integer':
                        return Date.UTC(1970, 0, 1, value.getUTCHours(), value.getUTCMinutes(), value.getUTCSeconds(), value.getUTCMilliseconds())
                    default:
                        return sqliteDateTimeText(value, 'time', sqliteFormatFlagsOf(dateTimeFormat))
                }
            }
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: context.requestedType.type },
                `Invalid localTime value to send to the db: ${valueForMessage(value)} (type ${typeof value})`,
            )
        }
        if (isLocalDateTimeClass(context.requestedType)) {
            if (value instanceof Date && !isNaN(value.getTime())) {
                const dateTimeFormat = this.getDateTimeFormat('dateTime')
                switch (dateTimeFormat) {
                    case 'Julian day as real number':
                        return millisecondsToJulian(value.getTime())
                    case 'Unix time seconds as integer':
                        return Math.trunc(value.getTime() / 1000)
                    case 'Unix time milliseconds as integer':
                        return value.getTime()
                    default:
                        return sqliteDateTimeText(value, 'dateTime', sqliteFormatFlagsOf(dateTimeFormat))
                }
            }
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: context.requestedType.type },
                `Invalid localDateTime value to send to the db: ${valueForMessage(value)} (type ${typeof value})`,
            )
        }
        return super.transformValueToDB(value, context)
    }
}

/** The state of a connection to SQLite, with the reading of a date or a time received in any of its formats */
class SqliteConnectionImpl extends ConnectionImpl {
    override normalizeUuidText(value: string): string {
        // A uuid in a text column is written and read in lower case, as the other strategies and databases give it;
        // 'string as sent' keeps the text as it is
        return this.configuration.uuidStrategy === 'string' ? value.toLowerCase() : value
    }
    /**
     * SQLite has no exact decimal type: the text of an exact decimal is the one stored, and the decimals of its value are
     * the ones its SQL data type says
     */
    override exactDecimalTextLacksTheDecimalsOfTheDatabase(_output: ProjectionOutput): boolean {
        return true
    }
    /**
     * The Date of a localDate, a localTime or a localDateTime (kind) received from the database, marked with its type,
     * before the caller sets what the Date of its type keeps: a Date; a text, in the zone of its offset, or else the one the format of its type
     * says (treatUnexpectedStringDateTimeAsUTC for a number format); or a number (see millisecondsOfNumber). A
     * text of a number is that number
     */
    dateOfReceived(value: unknown, kind: SqliteDateTimeFormatType, typeName: string, dateTimeFormat: SqliteDateTimeFormat): Date {
        const number = numberReceived(value)
        if (number !== undefined && typeof value === 'string') {
            value = number
        }
        let result: Date
        if (value instanceof Date) {
            if (kind === 'date') {
                result = new Date(utcDayOf(value.getFullYear(), value.getMonth(), value.getDate()))
            } else if (kind === 'time') {
                result = new Date(value.getTime())
            } else {
                result = value
            }
        } else if (typeof value === 'string') {
            if (isDateTimeTextOutOfCalendar(value)) {
                throw new TsSqlProcessingError(
                    { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName },
                    `Invalid ${localTypeNameOf(kind)} value received from the db: ${valueForMessage(value)} (out of the calendar)`,
                )
            }
            const text = kind === 'time' && value.trim() !== '' && !containsDate(value) ? '1970-01-01 ' + value : value
            const match = sqliteDateTextPattern.exec(text.trim())
            // An offset at its end (`Z`, `+09:00`): read with the pattern, so the day of a date without time
            // (`2024-01-15`) isn't taken for an offset; a text of another form, by its end
            if (match ? match[8] !== undefined : timezoneAtEnd.test(text)) {
                result = kind === 'date' ? utcDateOnly(sqliteDateOfMatch(match, text, false)) : sqliteDateOfMatch(match, text, false)
            } else if (this.textWithoutZoneIsUtc(dateTimeFormat)) {
                result = kind === 'date' ? utcDateOnly(sqliteDateOfMatch(match, text, true)) : sqliteDateOfMatch(match, text, true)
            } else if (kind === 'date') {
                // A date without time is its 00:00 in the zone of the process, not in UTC as a Date reads it: the match
                // of one without spaces at its end already gives that time, another short text gets ' 00:00'
                let local: Date
                if (value.length > 10 || (match && match[4] === undefined && !whitespaceAtEnd.test(value))) {
                    local = sqliteDateOfMatch(match, value, false)
                } else {
                    const withTime = value + ' 00:00'
                    local = sqliteDateOfMatch(sqliteDateTextPattern.exec(withTime.trim()), withTime, false)
                }
                result = new Date(utcDayOf(local.getFullYear(), local.getMonth(), local.getDate()))
            } else {
                result = sqliteDateOfMatch(match, text, false)
            }
        } else if (typeof value === 'number' || typeof value === 'bigint') {
            result = new Date(this.millisecondsOfNumber(Number(value), kind, dateTimeFormat))
            if (kind === 'date') {
                result.setUTCHours(0, 0, 0, 0)
            }
        } else {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName },
                `Invalid ${localTypeNameOf(kind)} value received from the db: ${valueForMessage(value)} (type ${typeof value})`,
            )
        }
        if (isNaN(result.getTime())) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName },
                `Invalid ${localTypeNameOf(kind)} value received from the db: ${valueForMessage(value)} (.getTime() returns NaN)`,
            )
        }
        return result
    }
    /**
     * Whether a text without zone of a date or a time is in UTC: as the format says, or, with a format that is a number,
     * as treatUnexpectedStringDateTimeAsUTC says
     */
    textWithoutZoneIsUtc(dateTimeFormat: SqliteDateTimeFormat): boolean {
        const flags = sqliteFormatFlagsOf(dateTimeFormat)
        return (flags & numberFormat) !== 0 ? this.configuration.treatUnexpectedStringDateTimeAsUTC === true : (flags & textInUtc) !== 0
    }
    /**
     * The milliseconds since 1970-01-01 UTC of a date or a time kept as a number, as a localDate, a localTime or a
     * localDateTime reads it: a Julian day (of a time, the fraction of a day since midnight, or a Julian day near
     * 1970-01-01), or a Unix time in seconds or milliseconds, by the format of its type; with a format that isn't a
     * number, a number with a fraction is a Julian day, and an integer a Unix time (treatUnexpectedIntegerDateTimeAsJulian,
     * unexpectedUnixDateTimeAreMilliseconds)
     */
    millisecondsOfNumber(number: number, kind: SqliteDateTimeFormatType, dateTimeFormat: SqliteDateTimeFormat): number {
        if (dateTimeFormat === 'Julian day as real number') {
            return julianToMilliseconds(kind === 'time' ? number + 2440587.5 /* 1970-01-01 */ : number)
        }
        if (dateTimeFormat === 'Unix time seconds as integer') {
            return number * 1000
        }
        if (dateTimeFormat === 'Unix time milliseconds as integer') {
            return number
        }
        if (this.configuration.treatUnexpectedIntegerDateTimeAsJulian || !Number.isInteger(number)) {
            return julianToMilliseconds(kind === 'time' && number >= -1 && number <= 1 ? number + 2440587.5 /* 1970-01-01 */ : number)
        }
        return this.configuration.unexpectedUnixDateTimeAreMilliseconds ? number : number * 1000
    }
}

/** The name of the data type that reads a date, a time or a date and time of SQLite as a Date */
function localTypeNameOf(kind: SqliteDateTimeFormatType): 'localDate' | 'localTime' | 'localDateTime' {
    return kind === 'date' ? 'localDate' : kind === 'time' ? 'localTime' : 'localDateTime'
}

// What a format of a date or a time of SQLite (SqliteDateTimeFormat) says, as the bits of a number
const textInUtc = 1
const textWithMilliseconds = 2
const textWithTSeparator = 4
const textWithZ = 8
const numberFormat = 16

/** What the format says (see the bits above); a format that isn't one of SQLite is an invalid configuration */
function sqliteFormatFlagsOf(dateTimeFormat: SqliteDateTimeFormat): number {
    switch (dateTimeFormat) {
        case 'localdate seconds as text':
            return 0
        case 'localdate milliseconds as text':
            return textWithMilliseconds
        case 'localdate seconds as text using T separator':
            return textWithTSeparator
        case 'localdate milliseconds as text using T separator':
            return textWithMilliseconds | textWithTSeparator
        case 'UTC seconds as text':
            return textInUtc
        case 'UTC milliseconds as text':
            return textInUtc | textWithMilliseconds
        case 'UTC seconds as text using T separator':
            return textInUtc | textWithTSeparator
        case 'UTC milliseconds as text using T separator':
            return textInUtc | textWithMilliseconds | textWithTSeparator
        case 'UTC seconds as text using Z timezone':
            return textInUtc | textWithZ
        case 'UTC milliseconds as text using Z timezone':
            return textInUtc | textWithMilliseconds | textWithZ
        case 'UTC seconds as text using T separator and Z timezone':
            return textInUtc | textWithTSeparator | textWithZ
        case 'UTC milliseconds as text using T separator and Z timezone':
            return textInUtc | textWithMilliseconds | textWithTSeparator | textWithZ
        case 'Julian day as real number':
        case 'Unix time seconds as integer':
        case 'Unix time milliseconds as integer':
            return numberFormat
        default:
            throw new TsSqlProcessingError(
                { reason: 'INVALID_CONFIGURATION', name: 'dateTimeFormat', value: dateTimeFormat },
                'Invalid sqlite date time format: ' + valueForMessage(dateTimeFormat),
            )
    }
}

/**
 * The text of a localDate, a localTime or a localDateTime (kind) in a text format (its bits, see sqliteFormatFlagsOf):
 * the digits of the zone of the application, or of UTC for a time or a date and time of a UTC format (a localDate is
 * always its day in the zone of the application), with the seconds or the milliseconds, the separator and the `Z` the
 * format says
 */
function sqliteDateTimeText(value: Date, kind: SqliteDateTimeFormatType, flags: number): string {
    const inUtc = kind !== 'date' && (flags & textInUtc) !== 0
    let text = ''
    if (kind !== 'time') {
        text = inUtc ? utcDateText(value) : yearText(value.getFullYear()) + '-' + pad(value.getMonth() + 1, 2) + '-' + pad(value.getDate(), 2)
        if (kind === 'date') {
            return text
        }
        text += (flags & textWithTSeparator) !== 0 ? 'T' : ' '
    }
    if (inUtc) {
        text +=
            (flags & textWithMilliseconds) !== 0
                ? utcTimeText(value)
                : pad(value.getUTCHours(), 2) + ':' + pad(value.getUTCMinutes(), 2) + ':' + pad(value.getUTCSeconds(), 2)
    } else {
        text += pad(value.getHours(), 2) + ':' + pad(value.getMinutes(), 2) + ':' + pad(value.getSeconds(), 2)
        if ((flags & textWithMilliseconds) !== 0) {
            text += '.' + pad(value.getMilliseconds(), 3)
        }
    }
    if ((flags & textWithZ) !== 0) {
        text += 'Z'
    }
    return text
}

/**
 * The number of a value received where a date kept as a number can come: a number, a bigint, or the text of a number;
 * undefined for anything else
 */
function numberReceived(value: unknown): number | undefined {
    if (typeof value === 'number' || typeof value === 'bigint') {
        return Number(value)
    }
    return typeof value === 'string' && value.trim() !== '' && !isNaN(+value) ? +value : undefined
}

/** The milliseconds of 00:00 UTC of a day, also of the years 0 to 99, which Date.UTC takes as 1900 to 1999 */
function utcDayOf(year: number, month: number, day: number): number {
    const result = new Date(0)
    result.setUTCFullYear(year, month, day)
    return result.getTime()
}

// A date of SQLite as text: its date, its time and its offset (see sqliteDateOfMatch)
const sqliteDateTextPattern = /^([+-]?\d{1,6})-(\d\d?)-(\d\d?)(?:[T ](\d\d?):(\d\d?)(?::(\d\d?)(?:\.(\d+))?)?)?\s*(Z|[+-]\d\d?(?::?\d\d)?)?$/i

/**
 * The Date of a text of a date of SQLite, with the match of sqliteDateTextPattern on it trimmed: with an offset (`Z`,
 * `+09:00`), that instant; without one, of its digits in UTC (inUtc) or in the zone of the process. The year is read as
 * it is written: a Date reads the text of the years 0 to 99 as 1900 to 1999 or 2000 to 2049. The fraction of a second
 * is cut to the millisecond. A text of another form (no match) is read as a Date reads it.
 */
function sqliteDateOfMatch(match: RegExpExecArray | null, text: string, inUtc: boolean): Date {
    if (!match) {
        return new Date(inUtc ? text + 'Z' : text)
    }
    const [, yearText, monthText, dayText, hoursText, minutesText, secondsText, fractionText, offsetText] = match
    const year = Number(yearText)
    const month = Number(monthText) - 1
    const day = Number(dayText)
    const hours = hoursText === undefined ? 0 : Number(hoursText)
    const minutes = minutesText === undefined ? 0 : Number(minutesText)
    const seconds = secondsText === undefined ? 0 : Number(secondsText)
    const milliseconds = fractionText === undefined ? 0 : Number((fractionText + '00').slice(0, 3))
    const result = new Date(0)
    if (offsetText === undefined && !inUtc) {
        result.setFullYear(year, month, day)
        result.setHours(hours, minutes, seconds, milliseconds)
        return result
    }
    result.setUTCFullYear(year, month, day)
    result.setUTCHours(hours, minutes, seconds, milliseconds)
    if (offsetText !== undefined && offsetText.toUpperCase() !== 'Z') {
        const digits = offsetText.slice(1).replace(':', '')
        const offsetMinutes =
            Number(digits.slice(0, digits.length > 2 ? digits.length - 2 : digits.length)) * 60 + (digits.length > 2 ? Number(digits.slice(-2)) : 0)
        result.setTime(result.getTime() - (offsetText[0] === '-' ? -offsetMinutes : offsetMinutes) * 60000)
    }
    return result
}

function millisecondsToJulian(value: number): number {
    return value / 86400000.0 + 2440587.5
}

function julianToMilliseconds(value: number): number {
    // A Julian day in a double is only exact to some microseconds, and a Date would truncate it to the previous millisecond
    return Math.round((value - 2440587.5) * 86400000.0)
}

function utcDateOnly(value: Date): Date {
    return new Date(utcDayOf(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()))
}

const timezoneAtEnd = /(([+-]\d\d?(:\d\d?)?)|Z)$/
const dateAtStart = /^\d+-\d\d?-\d\d?(\s|T)/
const whitespaceAtEnd = /\s$/

function containsDate(value: string): boolean {
    return dateAtStart.test(value)
}

/** The family of a declared type of SQLite (see sqlDataTypeFrom), without its native name */
function sqliteFamilyOf(nativeName: string): SqlDataType {
    const { key, args } = nativeTypeParts(nativeName)
    const n0 = argumentNumber(args[0])
    const n1 = argumentNumber(args[1])
    switch (key) {
        case '':
        case 'any':
            return { family: 'variant' }
        case 'int':
        case 'integer':
        case 'bigint':
        case 'int8':
            return { family: 'exact numeric', scale: 0, bytes: 8 }
        case 'smallint':
        case 'int2':
            return { family: 'exact numeric', scale: 0, bytes: 2 }
        case 'tinyint':
            return { family: 'exact numeric', scale: 0, bytes: 1 }
        case 'mediumint':
            return { family: 'exact numeric', scale: 0, bytes: 3 }
        case 'int4':
            return { family: 'exact numeric', scale: 0, bytes: 4 }
        case 'decimal':
        case 'numeric':
        case 'dec':
            return { family: 'exact numeric', precision: n0, scale: n0 === undefined ? undefined : (n1 ?? 0) }
        case 'real':
        case 'double':
        case 'double precision':
        case 'float':
        case 'float8':
            return { family: 'approximate numeric', precision: 53 }
        case 'float4':
            return { family: 'approximate numeric', precision: 24 }
        case 'boolean':
        case 'bool':
            return { family: 'boolean' }
        case 'text':
        case 'clob':
            return { family: 'character string' }
        case 'varchar':
        case 'character varying':
        case 'varchar2':
            return { family: 'character string', length: n0 }
        case 'char':
        case 'character':
            return { family: 'character string', length: n0 ?? 1, fixed: true }
        case 'nvarchar':
        case 'nvarchar2':
        case 'national character varying':
            return { family: 'character string', length: n0, national: true }
        case 'nchar':
        case 'national character':
            return { family: 'character string', length: n0 ?? 1, fixed: true, national: true }
        case 'blob':
        case 'bytea':
            return { family: 'binary string' }
        case 'binary':
            return { family: 'binary string', length: n0 ?? 1, fixed: true }
        case 'varbinary':
            return { family: 'binary string', length: n0 }
        case 'date':
            return { family: 'datetime', fields: 'date' }
        case 'time':
            return { family: 'datetime', fields: 'time', timeZone: 'none' }
        case 'datetime':
        case 'timestamp':
            return { family: 'datetime', fields: 'timestamp', timeZone: 'none' }
        case 'uuid':
            return { family: 'uuid' }
        case 'json':
            return { family: 'document', format: 'json' }
    }
    return { family: 'user-defined', name: nativeName.trim() }
}

/**
 * A Temporal value without zone, given as its date, its time or both (a date and time), in the format SQLite keeps its
 * type in (getDateTimeFormat): its digits as text, with the seconds or the milliseconds the format says (the digits
 * below are dropped), the `T` separator and the `Z` of the format (a value without zone has the same digits in every
 * zone); or the number of the instant its digits give in UTC: a Julian day (of a time, the fraction of a day since
 * midnight), or a Unix time in seconds or milliseconds. A value whose digits in UTC are no instant (the ends of the
 * range of a Temporal value without zone) can't be a number.
 */
function sqlitePlainTemporalValue(
    date: TemporalPlainDate | TemporalPlainDateTime | undefined,
    time: TemporalPlainTime | TemporalPlainDateTime | undefined,
    dateTimeFormat: SqliteDateTimeFormat,
    typeName: string,
): string | number {
    const flags = sqliteFormatFlagsOf(dateTimeFormat)
    if ((flags & numberFormat) !== 0) {
        // A time counts from 1970-01-01
        const milliseconds =
            (date ? utcDayOf(date.year, date.month - 1, date.day) : 0) +
            (time ? ((time.hour * 60 + time.minute) * 60 + time.second) * 1000 + time.millisecond : 0)
        if (!(milliseconds >= -8.64e15 && milliseconds <= 8.64e15)) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: date ?? time, typeName },
                `Invalid ${typeName} value to send to the db: ${valueForMessage(date ?? time)} (no instant in UTC to keep as ${dateTimeFormat})`,
            )
        }
        if (dateTimeFormat === 'Julian day as real number') {
            return date ? millisecondsToJulian(milliseconds) : millisecondsToJulian(milliseconds) - 2440587.5 /* 1970-01-01 */
        }
        return dateTimeFormat === 'Unix time seconds as integer' ? Math.trunc(milliseconds / 1000) : milliseconds
    }
    if (!time) {
        return plainDateText(date!)
    }
    const timeText =
        pad(time.hour, 2) +
        ':' +
        pad(time.minute, 2) +
        ':' +
        pad(time.second, 2) +
        ((flags & textWithMilliseconds) !== 0 ? '.' + pad(time.millisecond, 3) : '') +
        ((flags & textWithZ) !== 0 ? 'Z' : '')
    if (!date) {
        return timeText
    }
    return plainDateText(date) + ((flags & textWithTSeparator) !== 0 ? 'T' : ' ') + timeText
}
