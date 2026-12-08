import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import type { NodeValueSource } from '../nodes/ValueSourceNode.js'
import { ComparableTypeWithoutOf } from './comparable.js'
import { EqualableTypeWithoutOf } from './equalable.js'
import { localDateSqlDataType } from './dateTimeSqlDataTypes.js'
import type {
    TemporalDifferenceOptions,
    TemporalDuration,
    TemporalOverflowOptions,
    TemporalPlainMonthDay,
    TemporalPlainMonthDayFields,
    TemporalPlainYearMonth,
    TemporalPlainYearMonthFields,
    TemporalYearMonthDurationLike,
    TemporalYearMonthUnit,
    TemporalYearMonthDurationLikeOfQuery,
    TemporalPlainMonthDayFieldsOfQuery,
    TemporalPlainYearMonthFieldsOfQuery,
} from '../vocabulary/temporalTypes.js'
import type { IntOfQuery, CombinedOptionality, CombinedOptionalityOfUnion, OptionalType } from './valueSource.js'
import type { DataTypeOf, AnyType, OperandOfType, OptionalityOf, SourceOf, ValueSource, OperandOf, DataTypeOfClass } from './base.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { SqlFunction0 } from '../sqlBuilders/SqlBuilder.js'
import { operation0, operation1 } from '../nodes/operations.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { dateOfCalendarValue } from '../nodes/dateOfCalendarValue.js'
import { typeClassOf, computedTypeClassOf } from '../nodes/dataTypeClassOf.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { plainTemporalFieldsOf } from './temporalOptions/plainTemporalFields.js'
import { type DurationType, durationArgument, yearMonthDurationFieldNames } from './durations.js'
import { PlainDateType, isRejectingOverflow, plainTemporalDifference, withFieldsArgument } from './plainDates.js'
import { withFieldsOf } from '../nodes/durationOfFields.js'
import { operandOf } from '../nodes/queryPart.js'
import { IntType } from './number.js'
import { StringType } from './strings.js'
import { BooleanConditionType, type BooleanType } from './logical.js'
import { isObjectLike, propertyOf } from '../objects/plainObjects.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { ofFamily } from './dataTypeOfName.js'
import type { OfFamily, WithoutOf } from './dataTypeOfName.js'

/*
 * A month of a year (plainYearMonth, a Temporal.PlainYearMonth) and a day of a month (plainMonthDay, a
 * Temporal.PlainMonthDay), as Temporal has them. No database has a type for them: each is kept in a date, the one of its
 * reference, as Temporal keeps it inside (the 1st of the month for a month of a year, the year 1972, a leap year, for a
 * day of a month), so the database compares, orders and computes with its own dates.
 */

/** An error for a value given to an operation that Temporal rejects */
function invalid(typeName: string, value: unknown, message: string): TsSqlProcessingError {
    return new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName }, message + ': ' + valueForMessage(value))
}

const unitsSmallerThanMonths = ['weeks', 'days', 'hours', 'minutes', 'seconds', 'milliseconds', 'microseconds', 'nanoseconds']

function hasUnitsSmallerThanMonths(fields: object): boolean {
    for (let i = 0, length = unitsSmallerThanMonths.length; i < length; i++) {
        const value = propertyOf(fields, unitsSmallerThanMonths[i]!)
        if (value !== undefined && value !== 0) {
            return true
        }
    }
    return false
}

/**
 * The month of the year plus or minus a duration of years and months (a Temporal.Duration or its fields): the date of
 * its reference day plus the months, which a month always has. Temporal rejects a duration with smaller units
 */
function yearMonthWithDuration(valueSource: AnyType, operation: 'addDuration' | 'subtractDuration', duration: unknown, options: unknown): NodeValueSource {
    isRejectingOverflow(options)
    duration = durationArgument(duration, yearMonthDurationFieldNames)
    if (isValueSource(duration)) {
        // A duration of the query: the query fails when it has smaller units, as Temporal throws
        return operation1(valueSource, operation, duration, computedTypeClassOf(valueSource))
    }
    if (!isObjectLike(duration) || hasUnitsSmallerThanMonths(duration)) {
        throw invalid('duration', duration, 'A month of a year adds a duration of years and months, given as a Temporal.Duration or its fields')
    }
    return operation1(valueSource, operation, duration, computedTypeClassOf(valueSource))
}

/** A part of the date of the value: an int */
function partOf(valueSource: AnyType, operation: keyof SqlFunction0): NodeValueSource {
    return operation0(dateOfCalendarValue(valueSource), operation, IntType)
}

/**
 * The family of a month of a year whose value is like a Temporal.PlainYearMonth, compared and ordered as Temporal
 * compares them. A data type of the user extends it with its type name, sent and read as one:
 * `class BillingMonthType extends PlainYearMonthsType<BillingMonth, 'BillingMonth'> { static override readonly type = 'BillingMonth' }`
 */
export abstract class PlainYearMonthsType<VALUE_TYPE, TYPE_NAME extends string> extends ComparableTypeWithoutOf<VALUE_TYPE, TYPE_NAME> {
    static override readonly [ofFamily]: OfFamily | undefined = this
    /** The data type of a value of a type of yours of this family, of that type name, for a specific use (see EqualableType.of) */
    declare static readonly of: <VALUE_TYPE, TYPE_NAME extends string>(typeName: TYPE_NAME) => DataTypeOfClass<PlainYearMonthsType<VALUE_TYPE, TYPE_NAME>>
    static override readonly sqlDataType: SqlDataType | undefined = localDateSqlDataType

    /** The year, as an int: Temporal's `year` */
    year(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    year(): unknown {
        return partOf(this, 'year')
    }
    /** The month, from 1 (January) to 12, as an int: Temporal's `month` */
    month(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    month(): unknown {
        return partOf(this, 'month')
    }
    /** The code of the month, `'M01'` to `'M12'`: Temporal's `monthCode` */
    monthCode(): ValueSource<SourceOf<this>, StringType, OptionalityOf<this>>
    monthCode(): unknown {
        return operation0(dateOfCalendarValue(this), 'monthCode', StringType)
    }
    /** The days of the month, from 28 to 31, as an int: Temporal's `daysInMonth` */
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
        return operation0(dateOfCalendarValue(this), 'inLeapYearOf', BooleanConditionType)
    }

    /** The month of the year plus the duration of years and months given, as Temporal's `add` (a Temporal.Duration or its fields) */
    add(
        duration: TemporalDuration | TemporalYearMonthDurationLike,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The month of the year plus the duration of the query given, as Temporal's `add`: its years and months; the query
     * fails when it has weeks, days or a time, as Temporal throws
     */
    add<VALUE extends OperandOfType<'type:duration:'>>(
        duration: VALUE,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /** The value plus the duration of the fields given, as Temporal's `add`, where a field is an integer or an int of the query, like a column (`{ months: tPlan.months }`): the database knows its value. The query fails, as Temporal throws, when the fields have different signs */
    add<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        duration: TemporalYearMonthDurationLikeOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    add(duration: unknown, options?: unknown): unknown {
        return yearMonthWithDuration(this, 'addDuration', duration, options)
    }
    /** The month of the year minus the duration of years and months given, as Temporal's `subtract` */
    subtract(
        duration: TemporalDuration | TemporalYearMonthDurationLike,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The month of the year minus the duration of the query given, as Temporal's `subtract`: its years and months; the
     * query fails when it has weeks, days or a time, as Temporal throws
     */
    subtract<VALUE extends OperandOfType<'type:duration:'>>(
        duration: VALUE,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /** The value minus the duration of the fields given, as Temporal's `subtract`, where a field is an integer or an int of the query, like a column (`{ months: tPlan.months }`). The query fails, as Temporal throws, when the fields have different signs */
    subtract<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        duration: TemporalYearMonthDurationLikeOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    subtract(duration: unknown, options?: unknown): unknown {
        return yearMonthWithDuration(this, 'subtractDuration', duration, options)
    }
    /**
     * The month of the year with the year or the month given in place of its own, as Temporal's `with`: a month out of
     * its range is taken to the nearest one (13 is December), or rejected with `{ overflow: 'reject' }`
     */
    with(fields: TemporalPlainYearMonthFields, options?: TemporalOverflowOptions): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The month of the year with the year or the month given in place of its own, as Temporal's `with`, where a field is an
     * integer or an int of the query, like a column: the database takes the month to 12, or makes the query fail where
     * Temporal throws (a month below 1; with `{ overflow: 'reject' }`, above 12)
     */
    with<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        fields: TemporalPlainYearMonthFieldsOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    with(fields: unknown, options?: unknown): unknown {
        const reject = isRejectingOverflow(options)
        const argument = withFieldsArgument(fields, computedTypeClassOf(this))
        const given = plainTemporalFieldsOf(withFieldsOf(operandOf(argument)) ?? argument, 'date', reject)
        if (!given || given.day !== undefined || (given.year === undefined && given.month === undefined)) {
            throw invalid(typeClassOf(this).type, fields, 'Invalid fields of a month of a year')
        }
        return operation1(this, reject ? 'yearMonthWithRejecting' : 'yearMonthWith', argument, computedTypeClassOf(this))
    }
    /**
     * The duration from this month of the year to the other one, as Temporal's `until`: in years and months by default;
     * `largestUnit: 'month'` gives only months, and `smallestUnit`, `roundingIncrement` and `roundingMode` round it
     */
    until(other: VALUE_TYPE, options?: TemporalDifferenceOptions<TemporalYearMonthUnit>): ValueSource<SourceOf<this>, DurationType, OptionalityOf<this>>
    /** The duration from this month of the year to the other one, as Temporal's `until` */
    until<VALUE extends OperandOf<this>>(
        other: VALUE,
        options?: TemporalDifferenceOptions<TemporalYearMonthUnit>,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DurationType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    until(other: unknown, options?: unknown): unknown {
        return plainTemporalDifference(this, 'until', other, options)
    }
    /** The duration from the other month of the year to this one, as Temporal's `since`: `until` with the mode inverted, negated */
    since(other: VALUE_TYPE, options?: TemporalDifferenceOptions<TemporalYearMonthUnit>): ValueSource<SourceOf<this>, DurationType, OptionalityOf<this>>
    /** The duration from the other month of the year to this one, as Temporal's `since` */
    since<VALUE extends OperandOf<this>>(
        other: VALUE,
        options?: TemporalDifferenceOptions<TemporalYearMonthUnit>,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DurationType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    since(other: unknown, options?: unknown): unknown {
        return plainTemporalDifference(this, 'since', other, options)
    }
    /** The date of the day given in this month, a plainDate: Temporal's `toPlainDate({ day })`, the day taken to the last one of the month */
    toPlainDate(fields: { readonly day: number }): ValueSource<SourceOf<this>, PlainDateType, OptionalityOf<this>>
    /**
     * The date of the day of the query given in this month, a plainDate: Temporal's `toPlainDate({ day })` with an int of
     * the query, like a column: the day taken to the last one of the month, and the query failing for a day below 1, as
     * Temporal throws
     */
    toPlainDate<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(fields: {
        readonly day: IntOfQuery<SOURCE2, OPTIONAL_TYPE2>
    }): ValueSource<SourceOf<this> | SOURCE2, PlainDateType, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    toPlainDate(fields: unknown): unknown {
        const day = propertyOf(fields, 'day')
        if (isValueSource(day)) {
            return operation1(this, 'withFields', withFieldsArgument({ day }, PlainDateType), PlainDateType)
        }
        if (typeof day !== 'number' || !Number.isInteger(day) || day < 1) {
            throw invalid('plainDate', fields, 'The day of toPlainDate must be a positive integer')
        }
        return operation1(this, 'withFields', { day }, PlainDateType)
    }
}

export const PlainYearMonthsTypeWithoutOf: WithoutOf<typeof PlainYearMonthsType> &
    (abstract new <VALUE_TYPE, TYPE_NAME extends string>() => PlainYearMonthsType<VALUE_TYPE, TYPE_NAME>) = PlainYearMonthsType

/**
 * The family of a day of a month whose value is like a Temporal.PlainMonthDay, compared only for equality, as Temporal
 * has no order of them. A data type of the user extends it with its type name, sent and read as one:
 * `class AnniversaryType extends PlainMonthDaysType<Anniversary, 'Anniversary'> { static override readonly type = 'Anniversary' }`
 */
export abstract class PlainMonthDaysType<VALUE_TYPE, TYPE_NAME extends string> extends EqualableTypeWithoutOf<VALUE_TYPE, TYPE_NAME> {
    static override readonly [ofFamily]: OfFamily | undefined = this
    /** The data type of a value of a type of yours of this family, of that type name, for a specific use (see EqualableType.of) */
    declare static readonly of: <VALUE_TYPE, TYPE_NAME extends string>(typeName: TYPE_NAME) => DataTypeOfClass<PlainMonthDaysType<VALUE_TYPE, TYPE_NAME>>
    static override readonly sqlDataType: SqlDataType | undefined = localDateSqlDataType

    /** The code of the month, `'M01'` to `'M12'`: Temporal's `monthCode` (a Temporal.PlainMonthDay has no `month`) */
    monthCode(): ValueSource<SourceOf<this>, StringType, OptionalityOf<this>>
    monthCode(): unknown {
        return operation0(dateOfCalendarValue(this), 'monthCode', StringType)
    }
    /** The day of the month, from 1 to 31, as an int: Temporal's `day` */
    day(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    day(): unknown {
        return partOf(this, 'day')
    }
    /**
     * The day of the month with the fields given in place of its own, as Temporal's `with`: the month (or its code) and
     * the day, the day taken to the last one of the month (in the year given, or in a leap year), or rejected with
     * `{ overflow: 'reject' }`
     */
    with(
        fields: TemporalPlainMonthDayFields & { readonly year?: number | undefined },
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The day of the month with the fields given in place of its own, as Temporal's `with`, where a field is an integer or
     * an int of the query, like a column: the database takes it to its range, or makes the query fail where Temporal
     * throws (a month or a day below 1; with `{ overflow: 'reject' }`, out of its range)
     */
    with<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        fields: TemporalPlainMonthDayFieldsOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>> & {
            readonly year?: number | IntOfQuery<SOURCE2, OPTIONAL_TYPE2> | undefined
        },
        options?: TemporalOverflowOptions,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    with(fields: unknown, options?: unknown): unknown {
        const reject = isRejectingOverflow(options)
        const argument = withFieldsArgument(fields, computedTypeClassOf(this))
        const given = plainTemporalFieldsOf(withFieldsOf(operandOf(argument)) ?? argument, 'date', reject)
        if (!given) {
            throw invalid(typeClassOf(this).type, fields, 'Invalid fields of a day of a month')
        }
        if (given.year === undefined) {
            // The date in the reference year, a leap year, with the fields
            return operation1(this, reject ? 'monthDayWithRejecting' : 'monthDayWith', argument, computedTypeClassOf(this))
        }
        // The date in the year given, with the fields, taken to the reference
        const date = operation1(this, reject ? 'withFieldsRejecting' : 'withFields', argument, PlainDateType)
        return operation0(date, 'toPlainMonthDay', computedTypeClassOf(this))
    }
    /** The date of this day of the month in the year given, a plainDate: Temporal's `toPlainDate({ year })` (February 29 is the 28th in a year without it) */
    toPlainDate(fields: { readonly year: number }): ValueSource<SourceOf<this>, PlainDateType, OptionalityOf<this>>
    /**
     * The date of this day of the month in the year of the query given, a plainDate: Temporal's `toPlainDate({ year })`
     * with an int of the query, like a column (February 29 is the 28th in a year without it)
     */
    toPlainDate<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(fields: {
        readonly year: IntOfQuery<SOURCE2, OPTIONAL_TYPE2>
    }): ValueSource<SourceOf<this> | SOURCE2, PlainDateType, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    toPlainDate(fields: unknown): unknown {
        const year = propertyOf(fields, 'year')
        if (isValueSource(year)) {
            return operation1(this, 'withFields', withFieldsArgument({ year }, PlainDateType), PlainDateType)
        }
        if (typeof year !== 'number' || !Number.isInteger(year)) {
            throw invalid('plainDate', fields, 'The year of toPlainDate must be an integer')
        }
        return operation1(this, 'withFields', { year }, PlainDateType)
    }
}

export const PlainMonthDaysTypeWithoutOf: WithoutOf<typeof PlainMonthDaysType> &
    (abstract new <VALUE_TYPE, TYPE_NAME extends string>() => PlainMonthDaysType<VALUE_TYPE, TYPE_NAME>) = PlainMonthDaysType

/** A month of a year, a Temporal.PlainYearMonth */
export abstract class PlainYearMonthType extends PlainYearMonthsTypeWithoutOf<TemporalPlainYearMonth, 'plainYearMonth'> {
    static override readonly [ofFamily]: OfFamily | undefined = undefined
    static override readonly type = 'plainYearMonth'
}

/** A day of a month, a Temporal.PlainMonthDay */
export abstract class PlainMonthDayType extends PlainMonthDaysTypeWithoutOf<TemporalPlainMonthDay, 'plainMonthDay'> {
    static override readonly [ofFamily]: OfFamily | undefined = undefined
    static override readonly type = 'plainMonthDay'
}
