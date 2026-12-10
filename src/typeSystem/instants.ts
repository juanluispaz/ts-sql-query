import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import type { NodeValueSource } from '../nodes/ValueSourceNode.js'
import { ComparableTypeWithoutOf } from './comparable.js'
import { temporalFor } from '../values/temporal/temporal.js'
import type {
    TemporalDifferenceOptions,
    TemporalDuration,
    TemporalInstant,
    TemporalRoundingOptions,
    TemporalTimeDurationLike,
    TemporalTimeUnit,
    TemporalTimeDurationLikeOfQuery,
} from '../vocabulary/temporalTypes.js'
import type { IntOfQuery, AnyValueSource, CombinedOptionality, CombinedOptionalityOfUnion, OptionalType } from './valueSource.js'
import type { DataTypeOf, AnyType, OperandOfType, OptionalityOf, SourceOf, ValueSource, OperandOf, DataTypeOfClass } from './base.js'
import type { NSource } from '../vocabulary/sourceName.js'
import { newSqlOperationOfPart2ValueSource, operation0, operation1 } from '../nodes/operations.js'
import { newSqlOperationConstValueSource } from '../nodes/constants.js'
import { getOptionalType2 } from '../nodes/operands.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { computedTypeClassOf } from '../nodes/dataTypeClassOf.js'
import { wallClockClassOf } from '../nodes/adaptedTypeClass.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { instantDifferenceOptionsOf } from './temporalOptions/instantOptions.js'
import { DurationType, durationArgument, timeDurationFieldNames } from './durations.js'
import { IntType } from './number.js'
import { BigintType } from './bigint.js'
import { PlainDateTimeType, PlainDateType, PlainTimeType } from './plainDates.js'
import { LocalDateTimeType } from './localDates.js'
import { ZonedDateTimeType, zonedOfInstant, type OfDatabaseWithZoneRules } from './zonedDateTimes.js'
import { isObjectLike, propertyOf } from '../objects/plainObjects.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { ofFamily } from './dataTypeOfName.js'
import type { OfFamily, WithoutOf } from './dataTypeOfName.js'

/**
 * The date and time of the instant (or of the instant of a localDateTime) in the zone of the database: a plainDateTime
 */
export function plainDateTimeOfInstant(valueSource: AnyType): NodeValueSource {
    return operation0(valueSource, 'instantToPlainDateTime', wallClockClassOf(valueSource, PlainDateTimeType))
}

/** The wall clock of the instant in UTC, a plainDateTime: where Temporal computes the arithmetic of an instant */
function inUtcOf(valueSource: AnyType | AnyValueSource): NodeValueSource {
    return operation0(valueSource, 'instantInUtc', PlainDateTimeType)
}

/**
 * The instant plus or minus a duration of the time alone, of the same data type. A value with days or more is rejected
 * here, as Temporal rejects it; a value source with them makes the query fail
 */
function withDuration(valueSource: AnyType, operation: 'instantAddDuration' | 'instantSubtractDuration', duration: unknown): NodeValueSource {
    // A const is checked as its value
    const given = isValueSource(duration) ? durationArgument(duration, timeDurationFieldNames) : duration
    const fields = isObjectLike(given) && !isValueSource(given) ? given : undefined
    if (
        fields &&
        ((propertyOf(fields, 'years') ?? 0) !== 0 ||
            (propertyOf(fields, 'months') ?? 0) !== 0 ||
            (propertyOf(fields, 'weeks') ?? 0) !== 0 ||
            (propertyOf(fields, 'days') ?? 0) !== 0)
    ) {
        // As Temporal: an instant has no calendar nor zone to give a day its length
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: given, typeName: 'duration' },
            'An instant only adds or subtracts hours and smaller units, as in Temporal: ' + valueForMessage(given),
        )
    }
    return operation1(inUtcOf(valueSource), operation, durationArgument(given, timeDurationFieldNames), computedTypeClassOf(valueSource))
}

/**
 * The duration from the instant to the other one (until), or from the other one to the instant (since), with the
 * options of Temporal: the difference of their wall clocks in UTC, with units of the time alone. A value given is a
 * const of the data type of the instant
 */
function difference(valueSource: AnyType, operation: 'until' | 'since', other: unknown, options: unknown): NodeValueSource {
    const normalized = instantDifferenceOptionsOf(options)
    if (!normalized) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: options, typeName: 'instant' },
            'Invalid options of ' + operation + ' of an instant: ' + valueForMessage(options),
        )
    }
    const operand = isValueSource(other) ? other : newSqlOperationConstValueSource(other, computedTypeClassOf(valueSource), 'required')
    return newSqlOperationOfPart2ValueSource(
        operation,
        inUtcOf(valueSource),
        inUtcOf(operand),
        normalized,
        DurationType,
        getOptionalType2(valueSource, operand),
    )
}

/**
 * The instant of an integer of milliseconds (or nanoseconds) since 1970-01-01T00:00Z, as Temporal's
 * `Instant.fromEpochMilliseconds` (or `fromEpochNanoseconds`): of a value source, computed by the database; of a number
 * (or a bigint), the Temporal.Instant, sent as a value. Temporal rejects a number that isn't an integer or is out of its
 * range
 */
export function instantFromEpoch(value: unknown, operation: 'instantFromEpochMilliseconds' | 'instantFromEpochNanoseconds'): NodeValueSource {
    if (isValueSource(value)) {
        return operation0(value, operation, InstantType)
    }
    let instant: TemporalInstant
    try {
        const temporal = temporalFor('instant')
        instant =
            operation === 'instantFromEpochMilliseconds'
                ? temporal.Instant.fromEpochMilliseconds(value as number)
                : temporal.Instant.fromEpochNanoseconds(value as bigint)
    } catch (error) {
        if (error instanceof TsSqlProcessingError) {
            throw error
        }
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: 'instant' },
            'Invalid ' +
                (operation === 'instantFromEpochMilliseconds' ? 'milliseconds' : 'nanoseconds') +
                ' since the epoch of an instant: ' +
                valueForMessage(value),
            error,
        )
    }
    return newSqlOperationConstValueSource(instant, InstantType, 'required')
}

/*
 * An exact moment as Temporal has it: an instant (a Temporal.Instant), the same everywhere, with nanoseconds. It is kept
 * in any column of a date and a time: one with zone (PostgreSQL's `timestamptz`, Oracle's `TIMESTAMP WITH TIME ZONE`,
 * SQL Server's `datetimeoffset`) holds its instant; one without zone, the wall clock of the instant in the zone of the
 * database. It reaches the database and comes back with all the digits of the fraction of a second the database keeps.
 * Two instants are ordered by their moment, as Temporal's `Instant.compare`.
 */

/** The type in the database of an instant: a date and a time that hold one normalized instant (PostgreSQL's `timestamptz`) */
const instantSqlDataType: SqlDataType = { family: 'datetime', fields: 'timestamp', timeZone: 'instant' }

/**
 * The family of an exact moment whose value is like a Temporal.Instant. A data type of the user extends it with its type
 * name, sent and read as one:
 * `class PaymentInstantType extends InstantsType<PaymentInstant, 'PaymentInstant'> { static override readonly type = 'PaymentInstant' }`
 */
export abstract class InstantsType<VALUE_TYPE, TYPE_NAME extends string> extends ComparableTypeWithoutOf<VALUE_TYPE, TYPE_NAME> {
    static override readonly [ofFamily]: OfFamily | undefined = this
    /** The data type of a value of a type of yours of this family, of that type name, for a specific use (see EqualableType.of) */
    declare static readonly of: <VALUE_TYPE, TYPE_NAME extends string>(typeName: TYPE_NAME) => DataTypeOfClass<InstantsType<VALUE_TYPE, TYPE_NAME>>
    static override readonly sqlDataType: SqlDataType | undefined = instantSqlDataType

    /** The milliseconds since 1970-01-01T00:00Z, as an int, rounded down: Temporal's `epochMilliseconds` */
    epochMilliseconds(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    epochMilliseconds(): unknown {
        return operation0(this, 'epochMilliseconds', IntType)
    }
    /** The nanoseconds since 1970-01-01T00:00Z, as a bigint: Temporal's `epochNanoseconds` */
    epochNanoseconds(): ValueSource<SourceOf<this>, BigintType, OptionalityOf<this>>
    epochNanoseconds(): unknown {
        return operation0(this, 'epochNanoseconds', BigintType)
    }
    /**
     * The date and time of the instant in the zone of the database, a plainDateTime: Temporal's
     * `toZonedDateTimeISO(zone).toPlainDateTime()` with the zone of the database
     */
    toPlainDateTime(): ValueSource<SourceOf<this>, PlainDateTimeType, OptionalityOf<this>>
    toPlainDateTime(): unknown {
        return plainDateTimeOfInstant(this)
    }
    /** The date of the instant in the zone of the database, a plainDate: `toZonedDateTimeISO(zone).toPlainDate()` */
    toPlainDate(): ValueSource<SourceOf<this>, PlainDateType, OptionalityOf<this>>
    toPlainDate(): unknown {
        return operation0(plainDateTimeOfInstant(this), 'toPlainDate', PlainDateType)
    }
    /** The time of the day of the instant in the zone of the database, a plainTime: `toZonedDateTimeISO(zone).toPlainTime()` */
    toPlainTime(): ValueSource<SourceOf<this>, PlainTimeType, OptionalityOf<this>>
    toPlainTime(): unknown {
        return operation0(plainDateTimeOfInstant(this), 'toPlainTime', PlainTimeType)
    }

    /**
     * The instant as a localDateTime, a Date, which stops at the millisecond: `new Date(epochMilliseconds)`, what the
     * same column gives declared as a localDateTime
     */
    toLocalDateTime(): ValueSource<SourceOf<this>, LocalDateTimeType, OptionalityOf<this>>
    toLocalDateTime(): unknown {
        return operation0(this, 'toDateValue', wallClockClassOf(this, LocalDateTimeType))
    }

    /**
     * The instant in the zone given (an IANA name or an offset), a zonedDateTime, with its date and time there:
     * Temporal's `toZonedDateTimeISO`
     */
    toZonedDateTimeISO(this: OfDatabaseWithZoneRules, timeZone: string): ValueSource<SourceOf<this>, ZonedDateTimeType, OptionalityOf<this>>
    /** The instant in the zone of the string given, a zonedDateTime: Temporal's `toZonedDateTimeISO` */
    toZonedDateTimeISO<VALUE extends OperandOfType<'type:string:'>>(
        this: OfDatabaseWithZoneRules,
        timeZone: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, ZonedDateTimeType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    toZonedDateTimeISO(timeZone: unknown): unknown {
        return zonedOfInstant(this, timeZone, ZonedDateTimeType)
    }
    /**
     * The instant plus the duration given, as Temporal's `add`: of hours and smaller units only (a day has no fixed
     * length without a zone). The duration is a Temporal.Duration or its fields (`{ hours: 2 }`)
     */
    add(duration: TemporalDuration | TemporalTimeDurationLike): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The instant plus the duration given, as Temporal's `add`: of hours and smaller units only (a day has no fixed
     * length without a zone). The duration is a value source: the query fails when it has days, weeks, months or years
     */
    add<VALUE extends OperandOfType<'type:duration:'>>(
        duration: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /** The value plus the duration of the fields given, as Temporal's `add`, where a field is an integer or an int of the query, like a column (`{ hours: tShift.hours }`): the database knows its value. The query fails, as Temporal throws, when the fields have different signs */
    add<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        duration: TemporalTimeDurationLikeOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    add(duration: unknown): unknown {
        return withDuration(this, 'instantAddDuration', duration)
    }
    /** The instant minus the duration given, as Temporal's `subtract`: of hours and smaller units only */
    subtract(duration: TemporalDuration | TemporalTimeDurationLike): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The instant minus the duration given, as Temporal's `subtract`: of hours and smaller units only. The duration is
     * a value source: the query fails when it has days, weeks, months or years
     */
    subtract<VALUE extends OperandOfType<'type:duration:'>>(
        duration: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /** The value minus the duration of the fields given, as Temporal's `subtract`, where a field is an integer or an int of the query, like a column (`{ hours: tShift.hours }`). The query fails, as Temporal throws, when the fields have different signs */
    subtract<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        duration: TemporalTimeDurationLikeOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    subtract(duration: unknown): unknown {
        return withDuration(this, 'instantSubtractDuration', duration)
    }
    /**
     * The instant rounded, as Temporal's `round`: to the unit given (`'minute'`), or with options, to multiples of
     * `roundingIncrement` of `smallestUnit`, which must divide a day (`{ smallestUnit: 'minute', roundingIncrement: 90 }`),
     * in the `roundingMode` given (`'halfExpand'` by default: half up)
     */
    round(options: TemporalTimeUnit | TemporalRoundingOptions<TemporalTimeUnit>): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    round(options: unknown): unknown {
        return operation1(inUtcOf(this), 'roundInstant', options, computedTypeClassOf(this))
    }
    /**
     * The duration from this instant to the other one, as Temporal's `until`: in seconds and smaller units by default;
     * `largestUnit` asks for minutes or hours, and `smallestUnit`, `roundingIncrement` and `roundingMode` round it
     */
    until(other: VALUE_TYPE, options?: TemporalDifferenceOptions<TemporalTimeUnit>): ValueSource<SourceOf<this>, DurationType, OptionalityOf<this>>
    /**
     * The duration from this instant to the other one, as Temporal's `until`: in seconds and smaller units by default;
     * `largestUnit` asks for minutes or hours, and `smallestUnit`, `roundingIncrement` and `roundingMode` round it
     */
    until<VALUE extends OperandOf<this>>(
        other: VALUE,
        options?: TemporalDifferenceOptions<TemporalTimeUnit>,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DurationType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    until(other: unknown, options?: unknown): unknown {
        return difference(this, 'until', other, options)
    }
    /** The duration from the other instant to this one, as Temporal's `since`: `until` with the rounding mode inverted, negated */
    since(other: VALUE_TYPE, options?: TemporalDifferenceOptions<TemporalTimeUnit>): ValueSource<SourceOf<this>, DurationType, OptionalityOf<this>>
    /** The duration from the other instant to this one, as Temporal's `since`: `until` with the rounding mode inverted, negated */
    since<VALUE extends OperandOf<this>>(
        other: VALUE,
        options?: TemporalDifferenceOptions<TemporalTimeUnit>,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DurationType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    since(other: unknown, options?: unknown): unknown {
        return difference(this, 'since', other, options)
    }
}

export const InstantsTypeWithoutOf: WithoutOf<typeof InstantsType> &
    (abstract new <VALUE_TYPE, TYPE_NAME extends string>() => InstantsType<VALUE_TYPE, TYPE_NAME>) = InstantsType

/** An exact moment, a Temporal.Instant */
export abstract class InstantType extends InstantsTypeWithoutOf<TemporalInstant, 'instant'> {
    static override readonly [ofFamily]: OfFamily | undefined = undefined
    static override readonly type = 'instant'
}
