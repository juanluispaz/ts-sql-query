import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import type { NodeValueSource } from '../nodes/ValueSourceNode.js'
import type { DataTypeClass } from './dataTypeClass.js'
import { ComparableTypeWithoutOf } from './comparable.js'
import { localDateSqlDataType, localDateTimeSqlDataType, localTimeSqlDataType } from './dateTimeSqlDataTypes.js'
import { LocalDateTimeType, LocalDateType, LocalTimeType } from './localDates.js'
import type {
    TemporalDateUnit,
    TemporalDifferenceOptions,
    TemporalDisambiguationOptions,
    TemporalDuration,
    TemporalDurationLike,
    TemporalPlainDate,
    TemporalPlainDateFields,
    TemporalPlainDateTime,
    TemporalPlainTime,
    TemporalPlainTimeFields,
    TemporalOverflowOptions,
    TemporalRoundingOptions,
    TemporalTimeUnit,
    TemporalDurationLikeOfQuery,
    TemporalPlainDateFieldsOfQuery,
    TemporalPlainTimeFieldsOfQuery,
} from '../vocabulary/temporalTypes.js'
import type { IntOfQuery, CombinedOptionality, CombinedOptionalityOfUnion, OptionalType } from './valueSource.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { DataTypeOf, AnyType, OperandOfType, OptionalityOf, SourceOf, ValueSource, OperandOf, DataTypeOfClass } from './base.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { SqlFunction0 } from '../sqlBuilders/SqlBuilder.js'
import { newSqlOperationOfPart2ValueSource, operation0, operation1 } from '../nodes/operations.js'
import { newSqlOperationConstValueSource } from '../nodes/constants.js'
import { getOptionalType2 } from '../nodes/operands.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { DurationType, durationArgument } from './durations.js'
import { durationFieldNames, hasWithFieldOfTheQuery, newWithFieldsValueSource } from '../nodes/durationOfFields.js'
import { InstantType } from './instants.js'
import { type ZonedDateTimeType, zonedOfWallClock, type OfDatabaseWithZoneRules } from './zonedDateTimes.js'
import { IntType } from './number.js'
import { StringType } from './strings.js'
import { BooleanConditionType, type BooleanType } from './logical.js'
import { PlainMonthDayType, PlainYearMonthType } from './plainYearMonths.js'
import { computedTypeClassOf } from '../nodes/dataTypeClassOf.js'
import { wallClockClassOf } from '../nodes/adaptedTypeClass.js'
import { isObjectLike, propertyOf } from '../objects/plainObjects.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { ofFamily } from './dataTypeOfName.js'
import type { OfFamily, WithoutOf } from './dataTypeOfName.js'

/** The value plus or minus a duration, of the same data type */
function withDuration(valueSource: AnyType, operation: 'addDuration' | 'subtractDuration', duration: unknown, options: unknown): NodeValueSource {
    const rejecting = isRejectingOverflow(options)
    return operation1(
        valueSource,
        rejecting ? (operation === 'addDuration' ? 'addDurationRejecting' : 'subtractDurationRejecting') : operation,
        durationArgument(duration, durationFieldNames),
        computedTypeClassOf(valueSource),
    )
}

/**
 * Whether the options of Temporal ask to reject a day the month hasn't or a field out of its range (overflow 'reject');
 * an error for another option
 */
export function isRejectingOverflow(options: unknown): boolean {
    const overflow = propertyOf(options, 'overflow')
    if (overflow !== undefined && overflow !== 'constrain' && overflow !== 'reject') {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: overflow, typeName: 'overflow' },
            'Invalid overflow option, it must be constrain or reject: ' + valueForMessage(overflow),
        )
    }
    return overflow === 'reject'
}

/** The value with the fields given, of the same data type */
function withFields(valueSource: AnyType, fields: unknown, options: unknown): NodeValueSource {
    const sameClass = computedTypeClassOf(valueSource)
    return operation1(valueSource, isRejectingOverflow(options) ? 'withFieldsRejecting' : 'withFields', withFieldsArgument(fields, sameClass), sameClass)
}

/**
 * The fields given to with: as they are, or, with a field of the query (an int, like a column), the fields as an
 * operand that reaches each of them (see durationOfFields), of the class given
 */
export function withFieldsArgument(fields: unknown, typeClass: DataTypeClass): unknown {
    if (!isObjectLike(fields) || isValueSource(fields) || !hasWithFieldOfTheQuery(fields)) {
        return fields
    }
    return newWithFieldsValueSource(fields, typeClass)
}

/** The value rounded, of the same data type */
function rounded(valueSource: AnyType, options: unknown): NodeValueSource {
    return operation1(valueSource, 'roundTemporal', options, computedTypeClassOf(valueSource))
}

/**
 * The duration from the value to the other one (until), or from the other one to the value (since), with the options
 * of Temporal. A value given is a const of the data type of the value
 */
export function plainTemporalDifference(valueSource: AnyType, operation: 'until' | 'since', other: unknown, options: unknown): NodeValueSource {
    const operand = isValueSource(other) ? other : newSqlOperationConstValueSource(other, computedTypeClassOf(valueSource), 'required')
    return newSqlOperationOfPart2ValueSource(operation, valueSource, operand, options, DurationType, getOptionalType2(valueSource, operand))
}

/** A part of a date or a time (its month, its microseconds, ...): an int */
function partOf(valueSource: AnyType, operation: keyof SqlFunction0): NodeValueSource {
    return operation0(valueSource, operation, IntType)
}

/*
 * The dates and times without a zone as Temporal has them: a date (plainDate, a Temporal.PlainDate), a time of the day
 * (plainTime, a Temporal.PlainTime), and both (plainDateTime, a Temporal.PlainDateTime). They are the same in the
 * database as the localDate, localTime and localDateTime, whose values are a Date; a value without zone is what a
 * Temporal value is, so it reaches the database and comes back as its digits, with all the digits of the fraction of a
 * second the database keeps, and no zone takes part.
 */

/**
 * The family of a date without a zone whose value is like a Temporal.PlainDate. A data type of the user extends it with
 * its type name, sent and read as one:
 * `class DueDayType extends PlainDatesType<DueDay, 'DueDay'> { static override readonly type = 'DueDay' }`
 */
export abstract class PlainDatesType<VALUE_TYPE, TYPE_NAME extends string> extends ComparableTypeWithoutOf<VALUE_TYPE, TYPE_NAME> {
    static override readonly [ofFamily]: OfFamily | undefined = this
    /** The data type of a value of a type of yours of this family, of that type name, for a specific use (see EqualableType.of) */
    declare static readonly of: <VALUE_TYPE, TYPE_NAME extends string>(typeName: TYPE_NAME) => DataTypeOfClass<PlainDatesType<VALUE_TYPE, TYPE_NAME>>
    static override readonly sqlDataType: SqlDataType | undefined = localDateSqlDataType

    /** The year, as an int: Temporal's `year` */
    year(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    year(): unknown {
        return partOf(this, 'year')
    }
    /** The month, as an int from 1 (January) to 12 (December): Temporal's `month` */
    month(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    month(): unknown {
        return partOf(this, 'month')
    }
    /** The day of the month, as an int from 1 to 31: Temporal's `day` */
    day(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    day(): unknown {
        return partOf(this, 'day')
    }
    /** The day of the week, as an int from 1 (Monday) to 7 (Sunday), on every database: Temporal's `dayOfWeek` */
    dayOfWeek(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    dayOfWeek(): unknown {
        return partOf(this, 'dayOfWeek')
    }
    /** The day of the year, as an int from 1 to 366: Temporal's `dayOfYear` */
    dayOfYear(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    dayOfYear(): unknown {
        return partOf(this, 'dayOfYear')
    }
    /** The code of the month, `'M01'` to `'M12'`: Temporal's `monthCode` */
    monthCode(): ValueSource<SourceOf<this>, StringType, OptionalityOf<this>>
    monthCode(): unknown {
        return operation0(this, 'monthCode', StringType)
    }
    /** The days of the month of the date, from 28 to 31, as an int: Temporal's `daysInMonth` */
    daysInMonth(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    daysInMonth(): unknown {
        return partOf(this, 'daysInMonthOf')
    }
    /** The days of the year, 365 or 366, as an int: Temporal's `daysInYear` */
    daysInYear(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    daysInYear(): unknown {
        return partOf(this, 'daysInYearOf')
    }
    /** The months of the year, 12, as an int: Temporal's `monthsInYear` */
    monthsInYear(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    monthsInYear(): unknown {
        return partOf(this, 'monthsInYearOf')
    }
    /** Whether the year is a leap year, with a February 29: Temporal's `inLeapYear` */
    inLeapYear(): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    inLeapYear(): unknown {
        return operation0(this, 'inLeapYearOf', BooleanConditionType)
    }

    /** This date at 00:00, a plainDateTime: Temporal's `toPlainDateTime()` */
    toPlainDateTime(): ValueSource<SourceOf<this>, PlainDateTimeType, OptionalityOf<this>>
    /** This date at the time of the day given, a plainDateTime: Temporal's `toPlainDateTime(time)` */
    toPlainDateTime(time: TemporalPlainTime): ValueSource<SourceOf<this>, PlainDateTimeType, OptionalityOf<this>>
    /** This date at the time of the day of the plainTime given, a plainDateTime: Temporal's `toPlainDateTime(time)` */
    toPlainDateTime<VALUE extends OperandOfType<'type:plainTime:'>>(
        time: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, PlainDateTimeType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    toPlainDateTime(time?: unknown): unknown {
        if (time === undefined) {
            return operation0(this, 'toPlainDateTime', PlainDateTimeType)
        }
        return operation1(this, 'toPlainDateTimeAt', time, PlainDateTimeType)
    }
    /**
     * This date as a localDate, a Date at 10:00 UTC of the day, whose UTC getters give it: what the same column gives
     * declared as a localDate
     */
    toLocalDate(): ValueSource<SourceOf<this>, LocalDateType, OptionalityOf<this>>
    toLocalDate(): unknown {
        return operation0(this, 'toDateValue', LocalDateType)
    }
    /** The month of the year of this date, a plainYearMonth: Temporal's `toPlainYearMonth()` */
    toPlainYearMonth(): ValueSource<SourceOf<this>, PlainYearMonthType, OptionalityOf<this>>
    toPlainYearMonth(): unknown {
        return operation0(this, 'toPlainYearMonth', PlainYearMonthType)
    }
    /** The day of the month of this date, a plainMonthDay: Temporal's `toPlainMonthDay()` */
    toPlainMonthDay(): ValueSource<SourceOf<this>, PlainMonthDayType, OptionalityOf<this>>
    toPlainMonthDay(): unknown {
        return operation0(this, 'toPlainMonthDay', PlainMonthDayType)
    }

    /**
     * The date plus the duration given, with the semantics of Temporal's `add`: the years and months first, keeping the day in the month (Jan 31 plus a month is Feb 29), then the days, and the whole days of the time (`PT36H` is one day). The duration is a
     * Temporal.Duration, its fields (`{ days: 3 }`), or a value of the type duration
     */
    add(
        duration: TemporalDuration | TemporalDurationLike,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The date plus the duration given, with the semantics of Temporal's `add`: the years and months first, keeping the day in the month (Jan 31 plus a month is Feb 29), then the days, and the whole days of the time (`PT36H` is one day). The duration is a
     * Temporal.Duration, its fields (`{ days: 3 }`), or a value of the type duration
     */
    add<VALUE extends OperandOfType<'type:duration:'>>(
        duration: VALUE,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /** The value plus the duration of the fields given, as Temporal's `add`, where a field is an integer or an int of the query, like a column (`{ days: tInvoice.graceDays }`): the database knows its value. The query fails, as Temporal throws, when the fields have different signs */
    add<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        duration: TemporalDurationLikeOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    add(duration: unknown, options?: unknown): unknown {
        return withDuration(this, 'addDuration', duration, options)
    }
    /** The date minus the duration given, with the semantics of Temporal's `subtract`: the duration negated, added. With `{ overflow: 'reject' }` a day the month hasn't is rejected, as an error of the query */
    subtract(
        duration: TemporalDuration | TemporalDurationLike,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /** The date minus the duration given, with the semantics of Temporal's `subtract`: the duration negated, added. With `{ overflow: 'reject' }` a day the month hasn't is rejected, as an error of the query */
    subtract<VALUE extends OperandOfType<'type:duration:'>>(
        duration: VALUE,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /** The value minus the duration of the fields given, as Temporal's `subtract`, where a field is an integer or an int of the query, like a column (`{ days: tInvoice.graceDays }`). The query fails, as Temporal throws, when the fields have different signs */
    subtract<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        duration: TemporalDurationLikeOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    subtract(duration: unknown, options?: unknown): unknown {
        return withDuration(this, 'subtractDuration', duration, options)
    }
    /**
     * The date with the fields given in place of its own, as Temporal's `with`: a field out of its range is taken to the nearest value it can have, and the day to the last one of the month when the month has fewer (`with({ day: 31 })` in February is the 29th or 28th). The fields are integers
     */
    with(fields: TemporalPlainDateFields, options?: TemporalOverflowOptions): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /** The value with the fields given in place of its own, as Temporal's `with`, where a field is an integer or an int of the query, like a column (`{ day: tCustomer.paymentDay }`): the database takes it to its range, or makes the query fail where Temporal throws (a month or a day below 1; with `{ overflow: 'reject' }`, out of its range) */
    with<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        fields: TemporalPlainDateFieldsOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    with(fields: unknown, options?: unknown): unknown {
        return withFields(this, fields, options)
    }

    /**
     * The duration from this date to the other one, as Temporal's `until`: in days and smaller units by
     * default; `largestUnit` asks for larger ones, and `smallestUnit`, `roundingIncrement` and `roundingMode` round it
     * (`{ largestUnit: 'month' }` from Jan 31 to Mar 30 is P1M30D)
     */
    until(other: VALUE_TYPE, options?: TemporalDifferenceOptions<TemporalDateUnit>): ValueSource<SourceOf<this>, DurationType, OptionalityOf<this>>
    /**
     * The duration from this date to the other one, as Temporal's `until`: in days and smaller units by
     * default; `largestUnit` asks for larger ones, and `smallestUnit`, `roundingIncrement` and `roundingMode` round it
     * (`{ largestUnit: 'month' }` from Jan 31 to Mar 30 is P1M30D)
     */
    until<VALUE extends OperandOf<this>>(
        other: VALUE,
        options?: TemporalDifferenceOptions<TemporalDateUnit>,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DurationType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    until(other: unknown, options?: unknown): unknown {
        return plainTemporalDifference(this, 'until', other, options)
    }
    /**
     * The duration from the other date to this one, as Temporal's `since`: `until` from this one to the other, with
     * the rounding mode inverted (floor for ceil), negated
     */
    since(other: VALUE_TYPE, options?: TemporalDifferenceOptions<TemporalDateUnit>): ValueSource<SourceOf<this>, DurationType, OptionalityOf<this>>
    /**
     * The duration from the other date to this one, as Temporal's `since`: `until` from this one to the other, with
     * the rounding mode inverted (floor for ceil), negated
     */
    since<VALUE extends OperandOf<this>>(
        other: VALUE,
        options?: TemporalDifferenceOptions<TemporalDateUnit>,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DurationType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    since(other: unknown, options?: unknown): unknown {
        return plainTemporalDifference(this, 'since', other, options)
    }
}

export const PlainDatesTypeWithoutOf: WithoutOf<typeof PlainDatesType> &
    (abstract new <VALUE_TYPE, TYPE_NAME extends string>() => PlainDatesType<VALUE_TYPE, TYPE_NAME>) = PlainDatesType

/**
 * The family of a time of the day without a zone whose value is like a Temporal.PlainTime. A data type of the user
 * extends it with its type name, sent and read as one:
 * `class ShiftStartType extends PlainTimesType<ShiftStart, 'ShiftStart'> { static override readonly type = 'ShiftStart' }`
 */
export abstract class PlainTimesType<VALUE_TYPE, TYPE_NAME extends string> extends ComparableTypeWithoutOf<VALUE_TYPE, TYPE_NAME> {
    static override readonly [ofFamily]: OfFamily | undefined = this
    /** The data type of a value of a type of yours of this family, of that type name, for a specific use (see EqualableType.of) */
    declare static readonly of: <VALUE_TYPE, TYPE_NAME extends string>(typeName: TYPE_NAME) => DataTypeOfClass<PlainTimesType<VALUE_TYPE, TYPE_NAME>>
    static override readonly sqlDataType: SqlDataType | undefined = localTimeSqlDataType

    /**
     * This time of the day as a localTime, a Date on 1970-01-01, which stops at the millisecond, whose UTC getters give
     * it: what the same column gives declared as a localTime
     */
    toLocalTime(): ValueSource<SourceOf<this>, LocalTimeType, OptionalityOf<this>>
    toLocalTime(): unknown {
        return operation0(this, 'toDateValue', LocalTimeType)
    }

    /** The hour, as an int from 0 to 23: Temporal's `hour` */
    hour(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    hour(): unknown {
        return partOf(this, 'hour')
    }
    /** The minute, as an int from 0 to 59: Temporal's `minute` */
    minute(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    minute(): unknown {
        return partOf(this, 'minute')
    }
    /** The second, as an int from 0 to 59, without its fraction: Temporal's `second` */
    second(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    second(): unknown {
        return partOf(this, 'second')
    }
    /** The millisecond of the second, as an int from 0 to 999: Temporal's `millisecond` */
    millisecond(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    millisecond(): unknown {
        return partOf(this, 'millisecond')
    }
    /**
     * The microsecond of the millisecond, as an int from 0 to 999: Temporal's `microsecond`. 0 where the database keeps
     * no microseconds
     */
    microsecond(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    microsecond(): unknown {
        return partOf(this, 'microsecond')
    }

    /**
     * The time plus the duration given, with the semantics of Temporal's `add`: only its time, going round at midnight (23:30 plus an hour is 00:30). The duration is a
     * Temporal.Duration, its fields (`{ days: 3 }`), or a value of the type duration
     */
    add(
        duration: TemporalDuration | TemporalDurationLike,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The time plus the duration given, with the semantics of Temporal's `add`: only its time, going round at midnight (23:30 plus an hour is 00:30). The duration is a
     * Temporal.Duration, its fields (`{ days: 3 }`), or a value of the type duration
     */
    add<VALUE extends OperandOfType<'type:duration:'>>(
        duration: VALUE,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /** The value plus the duration of the fields given, as Temporal's `add`, where a field is an integer or an int of the query, like a column (`{ days: tInvoice.graceDays }`): the database knows its value. The query fails, as Temporal throws, when the fields have different signs */
    add<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        duration: TemporalDurationLikeOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    add(duration: unknown, options?: unknown): unknown {
        return withDuration(this, 'addDuration', duration, options)
    }
    /** The time minus the duration given, with the semantics of Temporal's `subtract`: the duration negated, added. With `{ overflow: 'reject' }` a day the month hasn't is rejected, as an error of the query */
    subtract(
        duration: TemporalDuration | TemporalDurationLike,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /** The time minus the duration given, with the semantics of Temporal's `subtract`: the duration negated, added. With `{ overflow: 'reject' }` a day the month hasn't is rejected, as an error of the query */
    subtract<VALUE extends OperandOfType<'type:duration:'>>(
        duration: VALUE,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /** The value minus the duration of the fields given, as Temporal's `subtract`, where a field is an integer or an int of the query, like a column (`{ days: tInvoice.graceDays }`). The query fails, as Temporal throws, when the fields have different signs */
    subtract<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        duration: TemporalDurationLikeOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    subtract(duration: unknown, options?: unknown): unknown {
        return withDuration(this, 'subtractDuration', duration, options)
    }
    /**
     * The time with the fields given in place of its own, as Temporal's `with`: a field out of its range is taken to the nearest value it can have (`with({ hour: 25 })` is 23). The fields are integers
     */
    with(fields: TemporalPlainTimeFields, options?: TemporalOverflowOptions): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /** The value with the fields given in place of its own, as Temporal's `with`, where a field is an integer or an int of the query, like a column (`{ day: tCustomer.paymentDay }`): the database takes it to its range, or makes the query fail where Temporal throws (a month or a day below 1; with `{ overflow: 'reject' }`, out of its range) */
    with<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        fields: TemporalPlainTimeFieldsOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    with(fields: unknown, options?: unknown): unknown {
        return withFields(this, fields, options)
    }
    /**
     * The time rounded, as Temporal's `round`: to the unit given (`'minute'`), or with options, to multiples of
     * `roundingIncrement` of `smallestUnit` (`{ smallestUnit: 'minute', roundingIncrement: 15 }`) in the
     * `roundingMode` given (`'halfExpand'` by default: half up). A time goes round at midnight (23:59:59.5 to the second is 00:00:00)
     */
    round(options: TemporalTimeUnit | TemporalRoundingOptions<TemporalTimeUnit>): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    round(options: unknown): unknown {
        return rounded(this, options)
    }

    /**
     * The duration from this time to the other one, as Temporal's `until`: in hours and smaller units by
     * default; `largestUnit` asks for larger ones, and `smallestUnit`, `roundingIncrement` and `roundingMode` round it
     * (from 10:00 to 08:30 is -PT1H30M)
     */
    until(other: VALUE_TYPE, options?: TemporalDifferenceOptions<TemporalTimeUnit>): ValueSource<SourceOf<this>, DurationType, OptionalityOf<this>>
    /**
     * The duration from this time to the other one, as Temporal's `until`: in hours and smaller units by
     * default; `largestUnit` asks for larger ones, and `smallestUnit`, `roundingIncrement` and `roundingMode` round it
     * (from 10:00 to 08:30 is -PT1H30M)
     */
    until<VALUE extends OperandOf<this>>(
        other: VALUE,
        options?: TemporalDifferenceOptions<TemporalTimeUnit>,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DurationType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    until(other: unknown, options?: unknown): unknown {
        return plainTemporalDifference(this, 'until', other, options)
    }
    /**
     * The duration from the other time to this one, as Temporal's `since`: `until` from this one to the other, with
     * the rounding mode inverted (floor for ceil), negated
     */
    since(other: VALUE_TYPE, options?: TemporalDifferenceOptions<TemporalTimeUnit>): ValueSource<SourceOf<this>, DurationType, OptionalityOf<this>>
    /**
     * The duration from the other time to this one, as Temporal's `since`: `until` from this one to the other, with
     * the rounding mode inverted (floor for ceil), negated
     */
    since<VALUE extends OperandOf<this>>(
        other: VALUE,
        options?: TemporalDifferenceOptions<TemporalTimeUnit>,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DurationType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    since(other: unknown, options?: unknown): unknown {
        return plainTemporalDifference(this, 'since', other, options)
    }
}

export const PlainTimesTypeWithoutOf: WithoutOf<typeof PlainTimesType> &
    (abstract new <VALUE_TYPE, TYPE_NAME extends string>() => PlainTimesType<VALUE_TYPE, TYPE_NAME>) = PlainTimesType

/**
 * The family of a date and a time of the day without a zone whose value is like a Temporal.PlainDateTime. A data type
 * of the user extends it with its type name, sent and read as one:
 * `class MeterReadingType extends PlainDateTimesType<MeterReading, 'MeterReading'> { static override readonly type = 'MeterReading' }`
 */
export abstract class PlainDateTimesType<VALUE_TYPE, TYPE_NAME extends string> extends ComparableTypeWithoutOf<VALUE_TYPE, TYPE_NAME> {
    static override readonly [ofFamily]: OfFamily | undefined = this
    /** The data type of a value of a type of yours of this family, of that type name, for a specific use (see EqualableType.of) */
    declare static readonly of: <VALUE_TYPE, TYPE_NAME extends string>(typeName: TYPE_NAME) => DataTypeOfClass<PlainDateTimesType<VALUE_TYPE, TYPE_NAME>>
    static override readonly sqlDataType: SqlDataType | undefined = localDateTimeSqlDataType

    /** The year, as an int: Temporal's `year` */
    year(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    year(): unknown {
        return partOf(this, 'year')
    }
    /** The month, as an int from 1 (January) to 12 (December): Temporal's `month` */
    month(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    month(): unknown {
        return partOf(this, 'month')
    }
    /** The day of the month, as an int from 1 to 31: Temporal's `day` */
    day(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    day(): unknown {
        return partOf(this, 'day')
    }
    /** The day of the week, as an int from 1 (Monday) to 7 (Sunday), on every database: Temporal's `dayOfWeek` */
    dayOfWeek(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    dayOfWeek(): unknown {
        return partOf(this, 'dayOfWeek')
    }
    /** The day of the year, as an int from 1 to 366: Temporal's `dayOfYear` */
    dayOfYear(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    dayOfYear(): unknown {
        return partOf(this, 'dayOfYear')
    }
    /** The code of the month, `'M01'` to `'M12'`: Temporal's `monthCode` */
    monthCode(): ValueSource<SourceOf<this>, StringType, OptionalityOf<this>>
    monthCode(): unknown {
        return operation0(this, 'monthCode', StringType)
    }
    /** The days of the month of the date, from 28 to 31, as an int: Temporal's `daysInMonth` */
    daysInMonth(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    daysInMonth(): unknown {
        return partOf(this, 'daysInMonthOf')
    }
    /** The days of the year, 365 or 366, as an int: Temporal's `daysInYear` */
    daysInYear(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    daysInYear(): unknown {
        return partOf(this, 'daysInYearOf')
    }
    /** The months of the year, 12, as an int: Temporal's `monthsInYear` */
    monthsInYear(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    monthsInYear(): unknown {
        return partOf(this, 'monthsInYearOf')
    }
    /** Whether the year is a leap year, with a February 29: Temporal's `inLeapYear` */
    inLeapYear(): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    inLeapYear(): unknown {
        return operation0(this, 'inLeapYearOf', BooleanConditionType)
    }

    /** The hour, as an int from 0 to 23: Temporal's `hour` */
    hour(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    hour(): unknown {
        return partOf(this, 'hour')
    }
    /** The minute, as an int from 0 to 59: Temporal's `minute` */
    minute(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    minute(): unknown {
        return partOf(this, 'minute')
    }
    /** The second, as an int from 0 to 59, without its fraction: Temporal's `second` */
    second(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    second(): unknown {
        return partOf(this, 'second')
    }
    /** The millisecond of the second, as an int from 0 to 999: Temporal's `millisecond` */
    millisecond(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    millisecond(): unknown {
        return partOf(this, 'millisecond')
    }
    /**
     * The microsecond of the millisecond, as an int from 0 to 999: Temporal's `microsecond`. 0 where the database keeps
     * no microseconds
     */
    microsecond(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    microsecond(): unknown {
        return partOf(this, 'microsecond')
    }

    /**
     * This date and time as a localDateTime, a Date, which stops at the millisecond: in a database in UTC, its UTC
     * getters give it; what the same column gives declared as a localDateTime
     */
    toLocalDateTime(): ValueSource<SourceOf<this>, LocalDateTimeType, OptionalityOf<this>>
    toLocalDateTime(): unknown {
        return operation0(this, 'toDateValue', wallClockClassOf(this, LocalDateTimeType))
    }
    /** The date of this date and time, a plainDate: Temporal's `toPlainDate()` */
    toPlainDate(): ValueSource<SourceOf<this>, PlainDateType, OptionalityOf<this>>
    toPlainDate(): unknown {
        return operation0(this, 'toPlainDate', PlainDateType)
    }
    /** The time of the day of this date and time, a plainTime: Temporal's `toPlainTime()` */
    toPlainTime(): ValueSource<SourceOf<this>, PlainTimeType, OptionalityOf<this>>
    toPlainTime(): unknown {
        return operation0(this, 'toPlainTime', PlainTimeType)
    }
    /**
     * The instant of this date and time as a wall clock of the zone of the database, an instant: Temporal's
     * `toZonedDateTime(zone).toInstant()` with the zone of the database, which completes it
     */
    toInstant(): ValueSource<SourceOf<this>, InstantType, OptionalityOf<this>>
    toInstant(): unknown {
        return operation0(this, 'toInstant', wallClockClassOf(this, InstantType))
    }
    /**
     * This date and time as a wall clock of the zone given (an IANA name or an offset), a zonedDateTime: Temporal's
     * `toZonedDateTime(zone, { disambiguation })`. A wall clock that the zone repeats or skips takes the instant the
     * disambiguation says: `'compatible'` (the default) the earlier of a repeated one and the later of a skipped one;
     * `'reject'` makes the query fail
     */
    toZonedDateTime(
        this: OfDatabaseWithZoneRules,
        timeZone: string,
        options?: TemporalDisambiguationOptions,
    ): ValueSource<SourceOf<this>, ZonedDateTimeType, OptionalityOf<this>>
    /** This date and time as a wall clock of the zone of the string given, a zonedDateTime: Temporal's `toZonedDateTime` */
    toZonedDateTime<VALUE extends OperandOfType<'type:string:'>>(
        this: OfDatabaseWithZoneRules,
        timeZone: VALUE,
        options?: TemporalDisambiguationOptions,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, ZonedDateTimeType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    toZonedDateTime(timeZone: unknown, options?: unknown): unknown {
        return zonedOfWallClock(this, timeZone, options)
    }

    /**
     * The date and time plus the duration given, with the semantics of Temporal's `add`: the years and months first, keeping the day in the month (Jan 31 plus a month is Feb 29), then the days and the time. The duration is a
     * Temporal.Duration, its fields (`{ days: 3 }`), or a value of the type duration
     */
    add(
        duration: TemporalDuration | TemporalDurationLike,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The date and time plus the duration given, with the semantics of Temporal's `add`: the years and months first, keeping the day in the month (Jan 31 plus a month is Feb 29), then the days and the time. The duration is a
     * Temporal.Duration, its fields (`{ days: 3 }`), or a value of the type duration
     */
    add<VALUE extends OperandOfType<'type:duration:'>>(
        duration: VALUE,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /** The value plus the duration of the fields given, as Temporal's `add`, where a field is an integer or an int of the query, like a column (`{ days: tInvoice.graceDays }`): the database knows its value. The query fails, as Temporal throws, when the fields have different signs */
    add<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        duration: TemporalDurationLikeOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    add(duration: unknown, options?: unknown): unknown {
        return withDuration(this, 'addDuration', duration, options)
    }
    /** The date and time minus the duration given, with the semantics of Temporal's `subtract`: the duration negated, added. With `{ overflow: 'reject' }` a day the month hasn't is rejected, as an error of the query */
    subtract(
        duration: TemporalDuration | TemporalDurationLike,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /** The date and time minus the duration given, with the semantics of Temporal's `subtract`: the duration negated, added. With `{ overflow: 'reject' }` a day the month hasn't is rejected, as an error of the query */
    subtract<VALUE extends OperandOfType<'type:duration:'>>(
        duration: VALUE,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /** The value minus the duration of the fields given, as Temporal's `subtract`, where a field is an integer or an int of the query, like a column (`{ days: tInvoice.graceDays }`). The query fails, as Temporal throws, when the fields have different signs */
    subtract<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        duration: TemporalDurationLikeOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    subtract(duration: unknown, options?: unknown): unknown {
        return withDuration(this, 'subtractDuration', duration, options)
    }
    /**
     * The date and time with the fields given in place of its own, as Temporal's `with`: a field out of its range is taken to the nearest value it can have, and the day to the last one of the month when the month has fewer. The fields are integers
     */
    with(
        fields: TemporalPlainDateFields & TemporalPlainTimeFields,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /** The value with the fields given in place of its own, as Temporal's `with`, where a field is an integer or an int of the query, like a column (`{ day: tCustomer.paymentDay }`): the database takes it to its range, or makes the query fail where Temporal throws (a month or a day below 1; with `{ overflow: 'reject' }`, out of its range) */
    with<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        fields: TemporalPlainDateFieldsOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>> & TemporalPlainTimeFieldsOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    with(fields: unknown, options?: unknown): unknown {
        return withFields(this, fields, options)
    }
    /** The date of this date and time at 00:00, as Temporal's `withPlainTime()` */
    withPlainTime(): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /** The date of this date and time at the time of the day given, as Temporal's `withPlainTime(time)` */
    withPlainTime(time: TemporalPlainTime): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /** The date of this date and time at the time of the day of the plainTime given, as Temporal's `withPlainTime(time)` */
    withPlainTime<VALUE extends OperandOfType<'type:plainTime:'>>(
        time: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    withPlainTime(time?: unknown): unknown {
        const date = operation0(this, 'toPlainDate', PlainDateType)
        const sameClass = computedTypeClassOf(this)
        return time === undefined ? operation0(date, 'toPlainDateTime', sameClass) : operation1(date, 'toPlainDateTimeAt', time, sameClass)
    }
    /**
     * The date and time rounded, as Temporal's `round`: to the unit given (`'minute'`), or with options, to multiples of
     * `roundingIncrement` of `smallestUnit` (`{ smallestUnit: 'minute', roundingIncrement: 15 }`) in the
     * `roundingMode` given (`'halfExpand'` by default: half up). Rounded to a day it is the midnight before or after it
     */
    round(
        options: TemporalTimeUnit | 'day' | 'days' | TemporalRoundingOptions<TemporalTimeUnit | 'day' | 'days'>,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    round(options: unknown): unknown {
        return rounded(this, options)
    }

    /**
     * The duration from this date and time to the other one, as Temporal's `until`: in days and smaller units by
     * default; `largestUnit` asks for larger ones, and `smallestUnit`, `roundingIncrement` and `roundingMode` round it
     * (`{ smallestUnit: 'hour', roundingMode: 'halfExpand' }` to the nearest hour)
     */
    until(
        other: VALUE_TYPE,
        options?: TemporalDifferenceOptions<TemporalDateUnit | TemporalTimeUnit>,
    ): ValueSource<SourceOf<this>, DurationType, OptionalityOf<this>>
    /**
     * The duration from this date and time to the other one, as Temporal's `until`: in days and smaller units by
     * default; `largestUnit` asks for larger ones, and `smallestUnit`, `roundingIncrement` and `roundingMode` round it
     * (`{ smallestUnit: 'hour', roundingMode: 'halfExpand' }` to the nearest hour)
     */
    until<VALUE extends OperandOf<this>>(
        other: VALUE,
        options?: TemporalDifferenceOptions<TemporalDateUnit | TemporalTimeUnit>,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DurationType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    until(other: unknown, options?: unknown): unknown {
        return plainTemporalDifference(this, 'until', other, options)
    }
    /**
     * The duration from the other date and time to this one, as Temporal's `since`: `until` from this one to the other, with
     * the rounding mode inverted (floor for ceil), negated
     */
    since(
        other: VALUE_TYPE,
        options?: TemporalDifferenceOptions<TemporalDateUnit | TemporalTimeUnit>,
    ): ValueSource<SourceOf<this>, DurationType, OptionalityOf<this>>
    /**
     * The duration from the other date and time to this one, as Temporal's `since`: `until` from this one to the other, with
     * the rounding mode inverted (floor for ceil), negated
     */
    since<VALUE extends OperandOf<this>>(
        other: VALUE,
        options?: TemporalDifferenceOptions<TemporalDateUnit | TemporalTimeUnit>,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DurationType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    since(other: unknown, options?: unknown): unknown {
        return plainTemporalDifference(this, 'since', other, options)
    }
}

export const PlainDateTimesTypeWithoutOf: WithoutOf<typeof PlainDateTimesType> &
    (abstract new <VALUE_TYPE, TYPE_NAME extends string>() => PlainDateTimesType<VALUE_TYPE, TYPE_NAME>) = PlainDateTimesType

/** A date without a zone, a Temporal.PlainDate */
export abstract class PlainDateType extends PlainDatesTypeWithoutOf<TemporalPlainDate, 'plainDate'> {
    static override readonly [ofFamily]: OfFamily | undefined = undefined
    static override readonly type = 'plainDate'
}

/** A time of the day without a zone, a Temporal.PlainTime */
export abstract class PlainTimeType extends PlainTimesTypeWithoutOf<TemporalPlainTime, 'plainTime'> {
    static override readonly [ofFamily]: OfFamily | undefined = undefined
    static override readonly type = 'plainTime'
}

/** A date and a time of the day without a zone, a Temporal.PlainDateTime */
export abstract class PlainDateTimeType extends PlainDateTimesTypeWithoutOf<TemporalPlainDateTime, 'plainDateTime'> {
    static override readonly [ofFamily]: OfFamily | undefined = undefined
    static override readonly type = 'plainDateTime'
}
