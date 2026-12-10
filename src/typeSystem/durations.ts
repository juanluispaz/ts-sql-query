import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import { nodeOf, type NodeValueSource } from '../nodes/ValueSourceNode.js'
import { isConstOfAValue } from '../nodes/constants.js'
import { classOf, typeAdapterOf } from '../nodes/adaptedTypeClass.js'
import { isDurationValue } from '../values/temporal/durationValues.js'
import { EqualableTypeWithoutOf } from './equalable.js'
import type { AnyValueSource, IntOfQuery, CombinedOptionality, CombinedOptionalityOfUnion, OptionalType } from './valueSource.js'
import type {
    TemporalDurationLikeOfQuery,
    TemporalDayOrTimeUnit,
    TemporalDuration,
    TemporalDurationLike,
    TemporalPlainDate,
    TemporalPlainDateTime,
    TemporalRelativeTotalOptions,
    TemporalTotalOptions,
} from '../vocabulary/temporalTypes.js'
import type { DataTypeOf, AnyType, OperandOfType, OptionalityOf, SourceOf, ValueSource, DataTypeOfClass } from './base.js'
import type { NSource } from '../vocabulary/sourceName.js'
import { newSqlOperation2ValueSource, operation0, operation1 } from '../nodes/operations.js'
import { isObjectLike, propertyOf } from '../objects/plainObjects.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { DoubleType, IntType } from './number.js'
import { getOptionalType2 } from '../nodes/operands.js'
import { durationTotalOf } from './temporalOptions/durationTotal.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { computedTypeClassOf } from '../nodes/dataTypeClassOf.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { durationFieldNames, hasDurationFieldOfTheQuery, newDurationOfFieldsValueSource, type DurationFieldName } from '../nodes/durationOfFields.js'
import type { SqlOperationOptions, SqlOperationValues } from '../sqlBuilders/SqlBuilder.js'
import { ofFamily } from './dataTypeOfName.js'
import type { OfFamily, WithoutOf } from './dataTypeOfName.js'

/** A field of a duration: an int */
function fieldOf(valueSource: AnyType, field: SqlOperationOptions['durationField']): NodeValueSource {
    return operation1(valueSource, 'durationField', field, IntType)
}

/** The duration negated or its absolute value: a duration of the same data type */
function sameDuration(valueSource: AnyType, operation: 'durationNegated' | 'durationAbs'): NodeValueSource {
    return operation0(valueSource, operation, computedTypeClassOf(valueSource))
}

/** The duration plus or minus another one: a duration of the same data type */
function sumOf(valueSource: AnyType, operation: 'durationAdd' | 'durationSubtract', other: unknown): NodeValueSource {
    return operation1(valueSource, operation, other, computedTypeClassOf(valueSource))
}

/** The fields a duration of the time alone has, the only ones Temporal adds to an instant */
export const timeDurationFieldNames: readonly DurationFieldName[] = ['hours', 'minutes', 'seconds', 'milliseconds', 'microseconds', 'nanoseconds']
/** The fields of a duration a month of a year adds */
export const yearMonthDurationFieldNames: readonly DurationFieldName[] = ['years', 'months']

/**
 * The duration given to an operation that adds it: the value given, or, for fields with a value of the query (an int,
 * like a column), a duration of those fields (see durationOfFields). Its numbers are checked as Temporal checks them
 * (integers of one sign), and its fields are among the ones given (allowed). A const is its Temporal.Duration, which
 * each database adds by its numbers: sent as a duration, Oracle's would have to fit one interval
 */
export function durationArgument(duration: unknown, allowed: readonly DurationFieldName[]): unknown {
    if (isValueSource(duration)) {
        const node = nodeOf(duration)
        const value = isConstOfAValue(node) && typeAdapterOf(classOf(duration)) === undefined ? node.getConstValue() : undefined
        return isDurationValue(value) ? value : duration
    }
    if (!isObjectLike(duration) || !hasDurationFieldOfTheQuery(duration)) {
        return duration
    }
    let sign = 0
    for (let i = 0, length = durationFieldNames.length; i < length; i++) {
        const name = durationFieldNames[i]!
        const field = propertyOf(duration, name)
        if (field === undefined) {
            continue
        }
        if (!allowed.includes(name)) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: name, typeName: 'duration' },
                'Invalid field of the duration to add or subtract: ' + valueForMessage(name),
            )
        }
        if (isValueSource(field)) {
            continue
        }
        if (typeof field !== 'number' || !Number.isInteger(field)) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: field, typeName: 'duration' },
                'Invalid ' + name + ' of the duration to add or subtract, it must be an integer: ' + valueForMessage(field),
            )
        }
        if (field !== 0) {
            const fieldSign = field < 0 ? -1 : 1
            if (sign !== 0 && sign !== fieldSign) {
                throw new TsSqlProcessingError(
                    { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: field, typeName: 'duration' },
                    'Invalid ' + name + ' of the duration to add or subtract, the fields must have one sign: ' + valueForMessage(field),
                )
            }
            sign = fieldSign
        }
    }
    return newDurationOfFieldsValueSource(duration, DurationType)
}

/** The duration in a unit, as Temporal's `total`: a double */
function totalOf(valueSource: AnyType, options: unknown): NodeValueSource {
    const total = durationTotalOf(options)
    if (!total) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: options, typeName: 'duration' },
            'Invalid options of total: ' + valueForMessage(options),
        )
    }
    return newSqlOperation2ValueSource(
        'durationTotal',
        valueSource,
        total.relativeTo satisfies SqlOperationValues['durationTotal'] | AnyValueSource | undefined,
        total.unit satisfies SqlOperationOptions['durationTotal'],
        DoubleType,
        getOptionalType2(valueSource, total.relativeTo),
    )
}

/*
 * An amount of time as Temporal has it: a duration (a Temporal.Duration), in years, months, weeks, days, hours ...
 * nanoseconds. PostgreSQL keeps it in an interval, Oracle in an interval of days to seconds or of years to months; the
 * other databases have no type for it, and keep it as its ISO 8601 text, the text of Temporal, as does a column whose
 * SQL data type is a text on any database. Two durations are compared only for equality: Temporal doesn't order them
 * without a date of reference (a month has no fixed number of days).
 */

/** The type in the database of a duration: an interval with every field (PostgreSQL's `interval`) */
const durationSqlDataType: SqlDataType = { family: 'interval' }

/**
 * The family of a duration whose value is like a Temporal.Duration. A data type of the user extends it with its type
 * name, sent and read as one:
 * `class LeadTimeType extends DurationsType<LeadTime, 'LeadTime'> { static override readonly type = 'LeadTime' }`
 */
export abstract class DurationsType<VALUE_TYPE, TYPE_NAME extends string> extends EqualableTypeWithoutOf<VALUE_TYPE, TYPE_NAME> {
    static override readonly [ofFamily]: OfFamily | undefined = this
    /** The data type of a value of a type of yours of this family, of that type name, for a specific use (see EqualableType.of) */
    declare static readonly of: <VALUE_TYPE, TYPE_NAME extends string>(typeName: TYPE_NAME) => DataTypeOfClass<DurationsType<VALUE_TYPE, TYPE_NAME>>
    static override readonly sqlDataType: SqlDataType | undefined = durationSqlDataType

    /** The years, as an int with the sign of the duration: Temporal's `years` of the duration as it is kept */
    years(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    years(): unknown {
        return fieldOf(this, 'years')
    }
    /** The months, as an int with the sign of the duration: Temporal's `months` of the duration as it is kept */
    months(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    months(): unknown {
        return fieldOf(this, 'months')
    }
    /** The weeks, as an int with the sign of the duration: Temporal's `weeks` of the duration as it is kept */
    weeks(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    weeks(): unknown {
        return fieldOf(this, 'weeks')
    }
    /** The days, as an int with the sign of the duration: Temporal's `days` of the duration as it is kept */
    days(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    days(): unknown {
        return fieldOf(this, 'days')
    }
    /** The hours, as an int with the sign of the duration: Temporal's `hours` of the duration as it is kept */
    hours(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    hours(): unknown {
        return fieldOf(this, 'hours')
    }
    /** The minutes, as an int with the sign of the duration: Temporal's `minutes` of the duration as it is kept */
    minutes(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    minutes(): unknown {
        return fieldOf(this, 'minutes')
    }
    /** The seconds, without their fraction, as an int with the sign of the duration: Temporal's `seconds` of the duration as it is kept */
    seconds(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    seconds(): unknown {
        return fieldOf(this, 'seconds')
    }
    /** The milliseconds of the fraction of a second, from 0 to 999, as an int with the sign of the duration: Temporal's `milliseconds` of the duration as it is kept */
    milliseconds(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    milliseconds(): unknown {
        return fieldOf(this, 'milliseconds')
    }
    /** The microseconds of the millisecond, from 0 to 999, as an int with the sign of the duration: Temporal's `microseconds` of the duration as it is kept */
    microseconds(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    microseconds(): unknown {
        return fieldOf(this, 'microseconds')
    }
    /** The nanoseconds of the microsecond, from 0 to 999, as an int with the sign of the duration: Temporal's `nanoseconds` of the duration as it is kept */
    nanoseconds(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    nanoseconds(): unknown {
        return fieldOf(this, 'nanoseconds')
    }
    /** The sign of the duration, as an int: -1, 0 or 1, Temporal's `sign` */
    sign(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    sign(): unknown {
        return operation0(this, 'durationSign', IntType)
    }
    /** The duration with the opposite sign, Temporal's `negated()` */
    negated(): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    negated(): unknown {
        return sameDuration(this, 'durationNegated')
    }
    /** The duration without its sign, Temporal's `abs()` */
    abs(): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    abs(): unknown {
        return sameDuration(this, 'durationAbs')
    }
    /**
     * The duration in the unit given (of days or of the time; a day is 24 hours), as a double with the fraction of the
     * unit: Temporal's `total` without a date of reference (`PT36H` is 1.5 days). A duration with years, months or
     * weeks fails the query: they need a date of reference
     */
    total(unit: TemporalDayOrTimeUnit | TemporalTotalOptions): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    /**
     * The duration in the unit given, as a double with the fraction of the unit, counted from the date of reference
     * (`relativeTo`; of a date and time, its date): Temporal's `total` with `relativeTo`. The duration is added to the
     * date, and a month or a year counts the days of the calendar there (`P1M2D` from Jan 31, 2024 is 1.069 months)
     */
    total(options: TemporalRelativeTotalOptions<TemporalPlainDate | TemporalPlainDateTime>): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    /**
     * The duration in the unit given, as a double with the fraction of the unit, counted from the date of reference
     * (`relativeTo`, a plainDate or the date of a plainDateTime): Temporal's `total` with `relativeTo`. The duration is
     * added to the date, and a month or a year counts the days of the calendar there
     */
    total<RELATIVE_TO extends OperandOfType<'type:plainDate:'> | OperandOfType<'type:plainDateTime:'>>(
        options: TemporalRelativeTotalOptions<RELATIVE_TO>,
    ): ValueSource<SourceOf<this> | SourceOf<RELATIVE_TO>, DoubleType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<RELATIVE_TO>>>
    total(options: unknown): unknown {
        return totalOf(this, options)
    }
    /**
     * The duration plus the one given, as Temporal's `add`: a day is 24 hours, and the sum is balanced up to the largest
     * field of the two (`PT90M` plus `PT30M` is `PT120M`, `P1D` plus `PT25H` is `P2DT1H`). A duration with years, months
     * or weeks fails the query, as Temporal throws. The duration is a Temporal.Duration or its fields (`{ hours: 2 }`)
     */
    add(other: TemporalDuration | TemporalDurationLike): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The duration plus the one given, as Temporal's `add`: a day is 24 hours, and the sum is balanced up to the largest
     * field of the two. A duration with years, months or weeks fails the query, as Temporal throws
     */
    add<VALUE extends OperandOfType<'type:duration:'>>(
        other: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /** The duration plus the one of the fields given, as Temporal's `add`, where a field is an integer or an int of the query, like a column (`{ hours: tShift.extraHours }`). A duration with years, months or weeks fails the query, as Temporal throws */
    add<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        other: TemporalDurationLikeOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    add(other: unknown): unknown {
        return sumOf(this, 'durationAdd', durationArgument(other, durationFieldNames))
    }
    /**
     * The duration minus the one given, as Temporal's `subtract`: the other one negated, added. A duration with years,
     * months or weeks fails the query, as Temporal throws. The duration is a Temporal.Duration or its fields
     */
    subtract(other: TemporalDuration | TemporalDurationLike): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /** The duration minus the one given, as Temporal's `subtract`: the other one negated, added */
    subtract<VALUE extends OperandOfType<'type:duration:'>>(
        other: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /** The duration minus the one of the fields given, as Temporal's `subtract`, where a field is an integer or an int of the query, like a column */
    subtract<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(
        other: TemporalDurationLikeOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>,
    ): ValueSource<SourceOf<this> | SOURCE2, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>>
    subtract(other: unknown): unknown {
        return sumOf(this, 'durationSubtract', durationArgument(other, durationFieldNames))
    }
}

export const DurationsTypeWithoutOf: WithoutOf<typeof DurationsType> &
    (abstract new <VALUE_TYPE, TYPE_NAME extends string>() => DurationsType<VALUE_TYPE, TYPE_NAME>) = DurationsType

/** A duration, a Temporal.Duration */
export abstract class DurationType extends DurationsTypeWithoutOf<TemporalDuration, 'duration'> {
    static override readonly [ofFamily]: OfFamily | undefined = undefined
    static override readonly type = 'duration'
}
