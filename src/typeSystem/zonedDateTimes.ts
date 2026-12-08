import type { DataTypeClass } from './dataTypeClass.js'
import type { NodeValueSource } from '../nodes/ValueSourceNode.js'
import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import { ComparableTypeWithoutOf } from './comparable.js'
import { temporalFor } from '../values/temporal/temporal.js'
import type {
    TemporalDateUnit,
    TemporalDifferenceOptions,
    TemporalDisambiguation,
    TemporalDuration,
    TemporalDurationLike,
    TemporalOffsetOption,
    TemporalOverflowOptions,
    TemporalPlainDateFields,
    TemporalPlainTime,
    TemporalPlainTimeFields,
    TemporalRoundingOptions,
    TemporalTimeUnit,
    TemporalZonedDateTime,
    TemporalDurationLikeOfQuery,
    TemporalPlainDateFieldsOfQuery,
    TemporalPlainTimeFieldsOfQuery,
} from '../vocabulary/temporalTypes.js'
import type { IntOfQuery, AnyValueSource, CombinedOptionality, CombinedOptionalityOfUnion, OptionalType } from './valueSource.js'
import type { DataTypeOf, AnyType, OperandOfType, OptionalityOf, SourceOf, ValueSource, OperandOf, DataTypeOfClass } from './base.js'
import type { NSource, NDBWithType } from '../vocabulary/sourceName.js'
import type { HasSource } from '../vocabulary/sources.js'
import { newSqlOperation2ValueSource, newSqlOperationOfPart2ValueSource, operation0, operation1 } from '../nodes/operations.js'
import { newSqlOperationConstValueSource } from '../nodes/constants.js'
import { getOptionalType2 } from '../nodes/operands.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { compatibleInterpretation, isZonedDisambiguation, preferringOffsetInterpretation, zonedWithInterpretationOf } from './temporalOptions/zonedOptions.js'
import { plainTemporalDifferenceOf } from './temporalOptions/plainTemporalDifference.js'
import { plainTemporalRoundingOf } from './temporalOptions/plainTemporalRounding.js'
import { instantDifferenceOptionsOf } from './temporalOptions/instantOptions.js'

import { computedTypeClassOf } from '../nodes/dataTypeClassOf.js'
import { DoubleType, IntType } from './number.js'
import { DurationType, durationArgument } from './durations.js'
import { durationFieldNames } from '../nodes/durationOfFields.js'
import { BigintType } from './bigint.js'
import { StringType } from './strings.js'
import { InstantType } from './instants.js'
import { PlainDateTimeType, PlainDateType, PlainTimeType, isRejectingOverflow } from './plainDates.js'
import { LocalDateTimeType } from './localDates.js'
import { isObjectLike, propertyOf } from '../objects/plainObjects.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import type { SqlOperationOptions } from '../sqlBuilders/SqlBuilder.js'
import { ofFamily } from './dataTypeOfName.js'
import type { OfFamily, WithoutOf } from './dataTypeOfName.js'

/*
 * An exact moment in a time zone as Temporal has it: a zoned date and time (a Temporal.ZonedDateTime), an instant with
 * the zone it is seen in, an IANA name like `Europe/Madrid` or an offset like `+05:30`, which gives it its date and
 * time there. A database keeps it only where a column keeps a zone with each value: Oracle's `TIMESTAMP WITH TIME
 * ZONE`. Two are ordered by their instant, as Temporal's `ZonedDateTime.compare`.
 */

/** The type in the database of a zoned date and time: a date and a time with the zone of each value (Oracle's `TIMESTAMP WITH TIME ZONE`) */
/**
 * A value source of a database that computes with the rules of the time zones (Oracle, PostgreSQL): what needs them
 * (taking a value to a zone, the arithmetic of a zoned date and time) is offered only there. MariaDB, MySQL, SQLite and SQL
 * Server keep a zoned date and time as its text, which gives its parts and its instant without them
 */
export type OfDatabaseWithZoneRules = HasSource<NDBWithType<'oracle' | 'postgreSql'>>

const zonedDateTimeSqlDataType: SqlDataType = { family: 'datetime', fields: 'timestamp', timeZone: 'kept' }

/**
 * A plainDateTime as the bodies of this module call it: the implementation signatures of its overloaded methods, which
 * take what the public method received (src/COMPILER.md, "Less branching"), and give a value source
 */
interface PlainDateTimeCalls extends AnyType {
    with(fields: unknown, options?: unknown): AnyType
    round(options: unknown): AnyType
}

/** A zoned date and time as the bodies of this module call it (see PlainDateTimeCalls) */
interface ZonedDateTimeCalls extends AnyType {
    toPlainDate(): { toPlainDateTime(time?: unknown): AnyType }
}

/** The date and time of the zoned date and time in its zone: a plainDateTime */
function plainDateTimeOf(valueSource: AnyType): PlainDateTimeCalls {
    return operation0(valueSource, 'zonedToPlainDateTime', PlainDateTimeType) as unknown as PlainDateTimeCalls
}

/**
 * The zoned date and time where a wall clock computed from it, to take it back to its zone with wallClockIn, refers to
 * it: the database computes the value once and names it
 */
function referenceOf(zoned: AnyType): ZonedDateTimeCalls {
    return operation0(zoned, 'zonedOperandReference', computedTypeClassOf(zoned)) as unknown as ZonedDateTimeCalls
}

/**
 * A wall clock (a plainDateTime value source computed from the reference of the zoned date and time, see referenceOf)
 * in the zone of the zoned date and time, as Temporal interprets it
 */
function wallClockIn(wallClock: AnyType, zoned: AnyType, interpretation: SqlOperationOptions['zonedOfWallClockIn']): NodeValueSource {
    return newSqlOperationOfPart2ValueSource(
        'zonedOfWallClockIn',
        wallClock,
        zoned,
        interpretation,
        computedTypeClassOf(zoned),
        getOptionalType2(wallClock, zoned),
    )
}

/** The zoned date and time plus or minus a duration, as Temporal's `add` and `subtract` */
function withDuration(valueSource: AnyType, operation: 'zonedAddDuration' | 'zonedSubtractDuration', duration: unknown, options: unknown): NodeValueSource {
    const rejecting = isRejectingOverflow(options)
        ? operation === 'zonedAddDuration'
            ? 'zonedAddDurationRejecting'
            : 'zonedSubtractDurationRejecting'
        : operation
    return operation1(valueSource, rejecting, durationArgument(duration, durationFieldNames), computedTypeClassOf(valueSource))
}

/**
 * The duration from the zoned date and time to the other one (until), or from the other one to it (since), with the
 * options of Temporal: in hours and smaller units (the default) the difference of their instants; in days or larger
 * units the days of the calendar in their zone. A value given is a const of the data type of the value
 */
function difference(valueSource: AnyType, operation: 'until' | 'since', other: unknown, options: unknown): NodeValueSource {
    const settings = plainTemporalDifferenceOf(options, 'timestamp', false, 'hour')
    if (!settings) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: options, typeName: 'zonedDateTime' },
            'Invalid options of ' + operation + ' of a zoned date and time: ' + valueForMessage(options),
        )
    }
    const operand = isValueSource(other) ? other : newSqlOperationConstValueSource(other, computedTypeClassOf(valueSource), 'required')
    const optionalType = getOptionalType2(valueSource, operand)
    const largestUnit = settings.largestUnit
    if (largestUnit === 'year' || largestUnit === 'month' || largestUnit === 'week' || largestUnit === 'day') {
        return newSqlOperationOfPart2ValueSource(operation === 'until' ? 'zonedUntil' : 'zonedSince', valueSource, operand, options, DurationType, optionalType)
    }
    return newSqlOperationOfPart2ValueSource(
        operation,
        inUtcOf(valueSource),
        inUtcOf(operand),
        instantDifferenceOptionsOf(options, 'hour'),
        DurationType,
        optionalType,
    )
}

/** The wall clock in UTC of the instant of the zoned date and time, a plainDateTime: where the time is computed */
function inUtcOf(valueSource: AnyType | AnyValueSource): NodeValueSource {
    return operation0(valueSource, 'zonedInUtc', PlainDateTimeType)
}

/** The zone given checked as Temporal checks it, when it is a value: an IANA name or an offset; a value source as it is */
function checkedTimeZone(timeZone: unknown): unknown {
    if (isValueSource(timeZone)) {
        return timeZone
    }
    try {
        // Temporal rejects an unknown zone, or what isn't a string, as it does creating a zoned date and time
        new (temporalFor('zonedDateTime').ZonedDateTime)(0n, timeZone as string)
        return timeZone
    } catch (error) {
        if (error instanceof TsSqlProcessingError) {
            throw error
        }
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: timeZone, typeName: 'zonedDateTime' },
            'Invalid time zone: ' + valueForMessage(timeZone),
            error,
        )
    }
}

/** The instant of the value source in the zone given, of the class given (see InstantsType.toZonedDateTimeISO) */
export function zonedOfInstant(instant: AnyType, timeZone: unknown, typeClass: DataTypeClass): NodeValueSource {
    return operation1(instant, 'instantToZoned', checkedTimeZone(timeZone), typeClass)
}

/** The wall clock of the value source in the zone given, with its disambiguation (see PlainDateTimesType.toZonedDateTime) */
export function zonedOfWallClock(wallClock: AnyType, timeZone: unknown, options: unknown): NodeValueSource {
    const disambiguation = propertyOf(options, 'disambiguation') ?? 'compatible'
    if ((options !== undefined && !isObjectLike(options)) || !isZonedDisambiguation(disambiguation)) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: options, typeName: 'zonedDateTime' },
            'Invalid options of toZonedDateTime: ' + valueForMessage(options),
        )
    }
    const zone = checkedTimeZone(timeZone)
    return newSqlOperation2ValueSource(
        'plainDateTimeToZoned',
        wallClock,
        zone,
        disambiguation satisfies SqlOperationOptions['plainDateTimeToZoned'],
        ZonedDateTimeType,
        getOptionalType2(wallClock, zone),
    )
}

/**
 * The family of an exact moment in a time zone whose value is like a Temporal.ZonedDateTime. A data type of the user
 * extends it with its type name, sent and read as one:
 * `class MeetingStartType extends ZonedDateTimesType<MeetingStart, 'MeetingStart'> { static override readonly type = 'MeetingStart' }`
 */
export abstract class ZonedDateTimesType<VALUE_TYPE, TYPE_NAME extends string> extends ComparableTypeWithoutOf<VALUE_TYPE, TYPE_NAME> {
    static override readonly [ofFamily]: OfFamily | undefined = this
    /** The data type of a value of a type of yours of this family, of that type name, for a specific use (see EqualableType.of) */
    declare static readonly of: <VALUE_TYPE, TYPE_NAME extends string>(typeName: TYPE_NAME) => DataTypeOfClass<ZonedDateTimesType<VALUE_TYPE, TYPE_NAME>>
    static override readonly sqlDataType: SqlDataType | undefined = zonedDateTimeSqlDataType

    /** The instant of the zoned date and time: Temporal's `toInstant` */
    toInstant(): ValueSource<SourceOf<this>, InstantType, OptionalityOf<this>>
    toInstant(): unknown {
        return operation0(this, 'zonedToInstant', InstantType)
    }
    /** The instant of the zoned date and time as a localDateTime, a Date, which stops at the millisecond */
    toLocalDateTime(): ValueSource<SourceOf<this>, LocalDateTimeType, OptionalityOf<this>>
    toLocalDateTime(): unknown {
        return operation0(operation0(this, 'zonedToInstant', InstantType), 'toDateValue', LocalDateTimeType)
    }
    /** The date and time in its zone, a plainDateTime: Temporal's `toPlainDateTime` */
    toPlainDateTime(): ValueSource<SourceOf<this>, PlainDateTimeType, OptionalityOf<this>>
    toPlainDateTime(): unknown {
        return plainDateTimeOf(this)
    }
    /** The date in its zone, a plainDate: Temporal's `toPlainDate` */
    toPlainDate(): ValueSource<SourceOf<this>, PlainDateType, OptionalityOf<this>>
    toPlainDate(): unknown {
        return operation0(plainDateTimeOf(this), 'toPlainDate', PlainDateType)
    }
    /** The time of the day in its zone, a plainTime: Temporal's `toPlainTime` */
    toPlainTime(): ValueSource<SourceOf<this>, PlainTimeType, OptionalityOf<this>>
    toPlainTime(): unknown {
        return operation0(plainDateTimeOf(this), 'toPlainTime', PlainTimeType)
    }
    /** The name of its zone, as a string: Temporal's `timeZoneId` (`'Europe/Madrid'`, or an offset like `'+05:30'`) */
    timeZoneId(): ValueSource<SourceOf<this>, StringType, OptionalityOf<this>>
    timeZoneId(): unknown {
        return operation0(this, 'zonedTimeZoneId', StringType)
    }
    /** The offset from UTC of its zone at its instant, as a string: Temporal's `offset` (`'+01:00'`) */
    offset(): ValueSource<SourceOf<this>, StringType, OptionalityOf<this>>
    offset(): unknown {
        return operation0(this, 'zonedOffset', StringType)
    }
    /** The offset from UTC of its zone at its instant, in nanoseconds, as an int: Temporal's `offsetNanoseconds` */
    offsetNanoseconds(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    offsetNanoseconds(): unknown {
        return operation0(this, 'zonedOffsetNanoseconds', IntType)
    }
    /** The milliseconds since 1970-01-01T00:00Z of its instant, as an int, rounded down: Temporal's `epochMilliseconds` */
    epochMilliseconds(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    epochMilliseconds(): unknown {
        return operation0(this.toInstant(), 'epochMilliseconds', IntType)
    }
    /** The nanoseconds since 1970-01-01T00:00Z of its instant, as a bigint: Temporal's `epochNanoseconds` */
    epochNanoseconds(): ValueSource<SourceOf<this>, BigintType, OptionalityOf<this>>
    epochNanoseconds(): unknown {
        return operation0(this.toInstant(), 'epochNanoseconds', BigintType)
    }
    /** The year in its zone, as an int: Temporal's `year` */
    year(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    year(): unknown {
        return operation0(plainDateTimeOf(this), 'year', IntType)
    }
    /** The month in its zone, from 1 to 12, as an int: Temporal's `month` */
    month(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    month(): unknown {
        return operation0(plainDateTimeOf(this), 'month', IntType)
    }
    /** The day of the month in its zone, as an int: Temporal's `day` */
    day(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    day(): unknown {
        return operation0(plainDateTimeOf(this), 'day', IntType)
    }
    /** The day of the week in its zone, from 1 (Monday) to 7 (Sunday), as an int: Temporal's `dayOfWeek` */
    dayOfWeek(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    dayOfWeek(): unknown {
        return operation0(plainDateTimeOf(this), 'dayOfWeek', IntType)
    }
    /** The day of the year in its zone, from 1, as an int: Temporal's `dayOfYear` */
    dayOfYear(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    dayOfYear(): unknown {
        return operation0(plainDateTimeOf(this), 'dayOfYear', IntType)
    }
    /** The hour in its zone, as an int: Temporal's `hour` */
    hour(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    hour(): unknown {
        return operation0(plainDateTimeOf(this), 'hour', IntType)
    }
    /** The minute in its zone, as an int: Temporal's `minute` */
    minute(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    minute(): unknown {
        return operation0(plainDateTimeOf(this), 'minute', IntType)
    }
    /** The second in its zone, as an int: Temporal's `second` */
    second(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    second(): unknown {
        return operation0(plainDateTimeOf(this), 'second', IntType)
    }
    /** The millisecond of the second, as an int: Temporal's `millisecond` */
    millisecond(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    millisecond(): unknown {
        return operation0(plainDateTimeOf(this), 'millisecond', IntType)
    }
    /** The microsecond of the millisecond, from 0 to 999, as an int: Temporal's `microsecond` */
    microsecond(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    microsecond(): unknown {
        return operation0(plainDateTimeOf(this), 'microsecond', IntType)
    }
    /** The same instant in the zone given (an IANA name or an offset), of the same data type: Temporal's `withTimeZone` */
    withTimeZone(this: OfDatabaseWithZoneRules, timeZone: string): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /** The same instant in the zone of the string given (an IANA name or an offset), of the same data type: Temporal's `withTimeZone` */
    withTimeZone<VALUE extends OperandOfType<'type:string:'>>(
        this: OfDatabaseWithZoneRules,
        timeZone: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    withTimeZone(timeZone: unknown): unknown {
        return zonedOfInstant(this.toInstant(), timeZone, computedTypeClassOf(this))
    }

    /**
     * The zoned date and time plus the duration given, as Temporal's `add`: its years, months, weeks and days are added
     * to the date in its zone (the day kept in the month, or rejected with `overflow: 'reject'`, which makes the query
     * fail), and the wall clock reached is taken back to its zone (moved forward when the zone skips it, the earlier one
     * when it repeats it); then its hours and smaller units are added to that instant. The duration is a
     * Temporal.Duration or its fields (`{ days: 1, hours: 2 }`)
     */
    add(
        this: OfDatabaseWithZoneRules,
        duration: TemporalDuration | TemporalDurationLike,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /** The zoned date and time plus the duration given, as Temporal's `add`, a duration value source */
    add<VALUE extends OperandOfType<'type:duration:'>>(
        this: OfDatabaseWithZoneRules,
        duration: VALUE,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /** The value plus the duration of the fields given, as Temporal's `add`, where a field is an integer or an int of the query, like a column (`{ days: tInvoice.graceDays }`): the database knows its value. The query fails, as Temporal throws, when the fields have different signs */
    add<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        this: OfDatabaseWithZoneRules,
        duration: TemporalDurationLikeOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    add(duration: unknown, options?: unknown): unknown {
        return withDuration(this, 'zonedAddDuration', duration, options)
    }
    /** The zoned date and time minus the duration given, as Temporal's `subtract`: `add` of the duration negated */
    subtract(
        this: OfDatabaseWithZoneRules,
        duration: TemporalDuration | TemporalDurationLike,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /** The zoned date and time minus the duration given, as Temporal's `subtract`, a duration value source */
    subtract<VALUE extends OperandOfType<'type:duration:'>>(
        this: OfDatabaseWithZoneRules,
        duration: VALUE,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /** The value minus the duration of the fields given, as Temporal's `subtract`, where a field is an integer or an int of the query, like a column (`{ days: tInvoice.graceDays }`). The query fails, as Temporal throws, when the fields have different signs */
    subtract<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        this: OfDatabaseWithZoneRules,
        duration: TemporalDurationLikeOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    subtract(duration: unknown, options?: unknown): unknown {
        return withDuration(this, 'zonedSubtractDuration', duration, options)
    }
    /**
     * The zoned date and time with the fields given in place of its own, as Temporal's `with`: the fields of its date
     * and time in its zone (the day taken to the last one of the month, or rejected with `overflow: 'reject'`), and the
     * wall clock taken back to its zone keeping its offset when the zone still has it (`offset: 'prefer'`, the default;
     * the field `offset` gives another one), otherwise disambiguated (`disambiguation`); `offset: 'use'` takes the
     * offset as it is, `'ignore'` disambiguates always, and `'reject'` makes the query fail when the zone hasn't it
     */
    with(
        this: OfDatabaseWithZoneRules,
        fields: TemporalPlainDateFields & TemporalPlainTimeFields & { readonly offset?: string | undefined },
        options?: TemporalOverflowOptions & {
            readonly disambiguation?: TemporalDisambiguation | undefined
            readonly offset?: TemporalOffsetOption | undefined
        },
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The zoned date and time with the fields given in place of the ones of its wall clock, as Temporal's `with`, where a
     * field is an integer or an int of the query, like a column (see with of a plainDateTime)
     */
    with<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        this: OfDatabaseWithZoneRules,
        fields: TemporalPlainDateFieldsOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>> &
            TemporalPlainTimeFieldsOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>> & { readonly offset?: string | undefined },
        options?: TemporalOverflowOptions & {
            readonly disambiguation?: TemporalDisambiguation | undefined
            readonly offset?: TemporalOffsetOption | undefined
        },
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    with(fields: unknown, options?: unknown): unknown {
        const offsetField = isObjectLike(fields) ? propertyOf(fields, 'offset') : undefined
        const interpretation = zonedWithInterpretationOf(options, offsetField)
        if (!interpretation) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: offsetField === undefined ? options : fields, typeName: 'zonedDateTime' },
                'Invalid fields or options of with of a zoned date and time: ' + valueForMessage(fields) + ', ' + valueForMessage(options),
            )
        }
        let onlyOffset = offsetField !== undefined
        if (isObjectLike(fields)) {
            for (const name in fields) {
                if (name !== 'offset' && propertyOf(fields, name) !== undefined) {
                    onlyOffset = false
                }
            }
        }
        const wall = onlyOffset
            ? plainDateTimeOf(referenceOf(this))
            : plainDateTimeOf(referenceOf(this)).with(
                  fields,
                  options === null || options === undefined ? undefined : { overflow: propertyOf(options, 'overflow') },
              )
        return wallClockIn(wall, this, interpretation)
    }
    /**
     * The zoned date and time at the time of the day given, or at the start of its day without one, as Temporal's
     * `withPlainTime`: the wall clock taken back to its zone as `'compatible'` disambiguates it
     */
    withPlainTime(this: OfDatabaseWithZoneRules, time?: TemporalPlainTime): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /** The zoned date and time at the time of the day of the plainTime given, as Temporal's `withPlainTime` */
    withPlainTime<VALUE extends OperandOfType<'type:plainTime:'>>(
        this: OfDatabaseWithZoneRules,
        time: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    withPlainTime(time?: unknown): unknown {
        if (time === undefined) {
            // Offered on the databases that compute with the rules of the zones, as this method (see OfDatabaseWithZoneRules)
            return (this as unknown as { startOfDay(): unknown }).startOfDay()
        }
        return wallClockIn(referenceOf(this).toPlainDate().toPlainDateTime(time), this, compatibleInterpretation)
    }
    /**
     * The start of its day in its zone, as Temporal's `startOfDay`: its midnight, or the first instant of the day when
     * the zone skips midnight
     */
    startOfDay(this: OfDatabaseWithZoneRules): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    startOfDay(): unknown {
        return wallClockIn(referenceOf(this).toPlainDate().toPlainDateTime(), this, compatibleInterpretation)
    }
    /** The hours of its day in its zone, as a double: Temporal's `hoursInDay` (23 or 25 where the zone changes its offset) */
    hoursInDay(this: OfDatabaseWithZoneRules): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    hoursInDay(): unknown {
        return operation0(this, 'zonedHoursInDay', DoubleType)
    }
    /**
     * The zoned date and time rounded, as Temporal's `round`: to the start of its day or of the next one (`'day'`, the
     * nearer one by the length of the day in its zone), or its wall clock rounded to the unit given (`'minute'`), or with
     * options, to multiples of `roundingIncrement` of `smallestUnit` in the `roundingMode` given (`'halfExpand'` by
     * default), taken back to its zone keeping its offset when the zone still has it
     */
    round(
        this: OfDatabaseWithZoneRules,
        options: TemporalTimeUnit | 'day' | 'days' | TemporalRoundingOptions<TemporalTimeUnit | 'day' | 'days'>,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    round(options: unknown): unknown {
        const rounding = plainTemporalRoundingOf(options, 'timestamp')
        if (!rounding) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: options, typeName: 'zonedDateTime' },
                'Invalid options to round a zoned date and time: ' + valueForMessage(options),
            )
        }
        if (rounding.step === 86_400_000_000_000n) {
            return operation1(this, 'zonedRoundToDay', rounding.mode, computedTypeClassOf(this))
        }
        return wallClockIn(plainDateTimeOf(referenceOf(this)).round(options), this, preferringOffsetInterpretation)
    }
    /**
     * The duration from this zoned date and time to the other one, as Temporal's `until`: in hours and smaller units
     * by default, the difference of their instants; with a `largestUnit` of days or larger, the days of the calendar in
     * their zone (both must be in the same zone, or the query fails), each with its length there; `smallestUnit`,
     * `roundingIncrement` and `roundingMode` round it
     */
    until(
        this: OfDatabaseWithZoneRules,
        other: VALUE_TYPE,
        options?: TemporalDifferenceOptions<TemporalDateUnit | TemporalTimeUnit>,
    ): ValueSource<SourceOf<this>, DurationType, OptionalityOf<this>>
    /** The duration from this zoned date and time to the other one, as Temporal's `until` */
    until<VALUE extends OperandOf<this>>(
        this: OfDatabaseWithZoneRules,
        other: VALUE,
        options?: TemporalDifferenceOptions<TemporalDateUnit | TemporalTimeUnit>,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DurationType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    until(other: unknown, options?: unknown): unknown {
        return difference(this, 'until', other, options)
    }
    /** The duration from the other zoned date and time to this one, as Temporal's `since`: `until` with the rounding mode inverted, negated */
    since(
        this: OfDatabaseWithZoneRules,
        other: VALUE_TYPE,
        options?: TemporalDifferenceOptions<TemporalDateUnit | TemporalTimeUnit>,
    ): ValueSource<SourceOf<this>, DurationType, OptionalityOf<this>>
    /** The duration from the other zoned date and time to this one, as Temporal's `since` */
    since<VALUE extends OperandOf<this>>(
        this: OfDatabaseWithZoneRules,
        other: VALUE,
        options?: TemporalDifferenceOptions<TemporalDateUnit | TemporalTimeUnit>,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DurationType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    since(other: unknown, options?: unknown): unknown {
        return difference(this, 'since', other, options)
    }
}

export const ZonedDateTimesTypeWithoutOf: WithoutOf<typeof ZonedDateTimesType> &
    (abstract new <VALUE_TYPE, TYPE_NAME extends string>() => ZonedDateTimesType<VALUE_TYPE, TYPE_NAME>) = ZonedDateTimesType

/** An exact moment in a time zone, a Temporal.ZonedDateTime */
export abstract class ZonedDateTimeType extends ZonedDateTimesTypeWithoutOf<TemporalZonedDateTime, 'zonedDateTime'> {
    static override readonly [ofFamily]: OfFamily | undefined = undefined
    static override readonly type = 'zonedDateTime'
}
