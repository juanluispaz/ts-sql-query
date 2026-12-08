import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import type { NodeValueSource } from '../nodes/ValueSourceNode.js'
import { ComparableTypeWithoutOf } from './comparable.js'
import type { OptionalityOf, SourceOf, ValueSource, DataTypeOfClass, AnyType } from './base.js'
import { operation0 } from '../nodes/operations.js'
import type { SqlFunction0 } from '../sqlBuilders/SqlBuilder.js'
import { IntType } from './number.js'
import { localDateSqlDataType, localDateTimeSqlDataType, localTimeSqlDataType } from './dateTimeSqlDataTypes.js'
import { type PlainDateTimeType, PlainDateType, PlainTimeType } from './plainDates.js'
import { InstantType, plainDateTimeOfInstant } from './instants.js'
import { wallClockClassOf } from '../nodes/adaptedTypeClass.js'
import { ofFamily } from './dataTypeOfName.js'
import type { OfFamily, WithoutOf } from './dataTypeOfName.js'

/** A part of a date or a time (its day, its hours, ...): an int */
function datePartOf(valueSource: AnyType, operation: keyof SqlFunction0): NodeValueSource {
    return operation0(valueSource, operation, IntType)
}

/**
 * The family of a date without a zone. A data type of the user extends it with its type name, sent and read as one:
 * `class ReleaseDayType extends LocalDatesType<ReleaseDay, 'ReleaseDay'> { static override readonly type = 'ReleaseDay' }`
 */
export abstract class LocalDatesType<VALUE_TYPE, TYPE_NAME extends string> extends ComparableTypeWithoutOf<VALUE_TYPE, TYPE_NAME> {
    static override readonly [ofFamily]: OfFamily | undefined = this
    /** The data type of a value of a type of yours of this family, of that type name, for a specific use (see EqualableType.of) */
    declare static readonly of: <VALUE_TYPE, TYPE_NAME extends string>(typeName: TYPE_NAME) => DataTypeOfClass<LocalDatesType<VALUE_TYPE, TYPE_NAME>>
    static override readonly sqlDataType: SqlDataType | undefined = localDateSqlDataType

    /** The day of the month, as an int from 1 to 31: what `getUTCDate()` of the Date read gives */
    getDate(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getDate(): unknown {
        return datePartOf(this, 'day')
    }
    /**
     * The day of the week, as an int from 0 (Sunday) to 6 (Saturday), like `getUTCDay()` of the Date read, on every
     * database
     */
    getDay(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getDay(): unknown {
        return datePartOf(this, 'dayOfWeekFromSunday')
    }
    /** The year, as an int: what `getUTCFullYear()` of the Date read gives */
    getFullYear(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getFullYear(): unknown {
        return datePartOf(this, 'year')
    }
    /**
     * The month, as an int from 0 (January) to 11 (December), like `getUTCMonth()` of the Date read; the SQL
     * subtracts 1 from the month of the database
     */
    getMonth(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getMonth(): unknown {
        return datePartOf(this, 'monthFromZero')
    }

    /**
     * The date as a plainDate: the day of the UTC getters of the Date read, what the same column gives declared as a
     * plainDate
     */
    toPlainDate(): ValueSource<SourceOf<this>, PlainDateType, OptionalityOf<this>>
    toPlainDate(): unknown {
        return operation0(this, 'toTemporalValue', PlainDateType)
    }
}

export const LocalDatesTypeWithoutOf: WithoutOf<typeof LocalDatesType> &
    (abstract new <VALUE_TYPE, TYPE_NAME extends string>() => LocalDatesType<VALUE_TYPE, TYPE_NAME>) = LocalDatesType

/**
 * The family of a time of the day without a zone. A data type of the user extends it with its type name, sent and
 * read as one:
 * `class OpeningTimeType extends LocalTimesType<OpeningTime, 'OpeningTime'> { static override readonly type = 'OpeningTime' }`
 */
export abstract class LocalTimesType<VALUE_TYPE, TYPE_NAME extends string> extends ComparableTypeWithoutOf<VALUE_TYPE, TYPE_NAME> {
    static override readonly [ofFamily]: OfFamily | undefined = this
    /** The data type of a value of a type of yours of this family, of that type name, for a specific use (see EqualableType.of) */
    declare static readonly of: <VALUE_TYPE, TYPE_NAME extends string>(typeName: TYPE_NAME) => DataTypeOfClass<LocalTimesType<VALUE_TYPE, TYPE_NAME>>
    static override readonly sqlDataType: SqlDataType | undefined = localTimeSqlDataType

    /** The hours, as an int from 0 to 23: what `getUTCHours()` of the Date read gives */
    getHours(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getHours(): unknown {
        return datePartOf(this, 'hour')
    }
    /**
     * The milliseconds of the second, as an int from 0 to 999; the digits below a millisecond are dropped: what
     * `getUTCMilliseconds()` of the Date read gives
     */
    getMilliseconds(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getMilliseconds(): unknown {
        return datePartOf(this, 'millisecond')
    }
    /** The minutes, as an int from 0 to 59: what `getUTCMinutes()` of the Date read gives */
    getMinutes(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getMinutes(): unknown {
        return datePartOf(this, 'minute')
    }
    /**
     * The seconds, as an int from 0 to 59, without the fraction of a second: what `getUTCSeconds()` of the Date
     * read gives
     */
    getSeconds(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getSeconds(): unknown {
        return datePartOf(this, 'second')
    }

    /**
     * The time of the day as a plainTime, with all the digits the database keeps: what the same column gives declared
     * as a plainTime
     */
    toPlainTime(): ValueSource<SourceOf<this>, PlainTimeType, OptionalityOf<this>>
    toPlainTime(): unknown {
        return operation0(this, 'toTemporalValue', PlainTimeType)
    }
}

export const LocalTimesTypeWithoutOf: WithoutOf<typeof LocalTimesType> &
    (abstract new <VALUE_TYPE, TYPE_NAME extends string>() => LocalTimesType<VALUE_TYPE, TYPE_NAME>) = LocalTimesType

/**
 * The family of a date and a time of the day without a zone. A data type of the user extends it with its type name,
 * sent and read as one:
 * `class AuditStampType extends LocalDateTimesType<AuditStamp, 'AuditStamp'> { static override readonly type = 'AuditStamp' }`
 */
export abstract class LocalDateTimesType<VALUE_TYPE, TYPE_NAME extends string> extends ComparableTypeWithoutOf<VALUE_TYPE, TYPE_NAME> {
    static override readonly [ofFamily]: OfFamily | undefined = this
    /** The data type of a value of a type of yours of this family, of that type name, for a specific use (see EqualableType.of) */
    declare static readonly of: <VALUE_TYPE, TYPE_NAME extends string>(typeName: TYPE_NAME) => DataTypeOfClass<LocalDateTimesType<VALUE_TYPE, TYPE_NAME>>
    static override readonly sqlDataType: SqlDataType | undefined = localDateTimeSqlDataType

    /** The day of the month, as an int from 1 to 31: what `getUTCDate()` of the Date read gives */
    getDate(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getDate(): unknown {
        return datePartOf(this, 'day')
    }
    /**
     * The day of the week, as an int from 0 (Sunday) to 6 (Saturday), like `getUTCDay()` of the Date read, on every
     * database
     */
    getDay(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getDay(): unknown {
        return datePartOf(this, 'dayOfWeekFromSunday')
    }
    /** The year, as an int: what `getUTCFullYear()` of the Date read gives */
    getFullYear(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getFullYear(): unknown {
        return datePartOf(this, 'year')
    }
    /**
     * The month, as an int from 0 (January) to 11 (December), like `getUTCMonth()` of the Date read; the SQL
     * subtracts 1 from the month of the database
     */
    getMonth(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getMonth(): unknown {
        return datePartOf(this, 'monthFromZero')
    }
    /** The hours, as an int from 0 to 23: what `getUTCHours()` of the Date read gives */
    getHours(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getHours(): unknown {
        return datePartOf(this, 'hour')
    }
    /**
     * The milliseconds of the second, as an int from 0 to 999; the digits below a millisecond are dropped: what
     * `getUTCMilliseconds()` of the Date read gives
     */
    getMilliseconds(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getMilliseconds(): unknown {
        return datePartOf(this, 'millisecond')
    }
    /** The minutes, as an int from 0 to 59: what `getUTCMinutes()` of the Date read gives */
    getMinutes(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getMinutes(): unknown {
        return datePartOf(this, 'minute')
    }
    /**
     * The seconds, as an int from 0 to 59, without the fraction of a second: what `getUTCSeconds()` of the Date
     * read gives
     */
    getSeconds(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getSeconds(): unknown {
        return datePartOf(this, 'second')
    }
    /**
     * The milliseconds since 1970-01-01 00:00, as an int, counting the date and the time as UTC: what `getTime()` of
     * the Date read gives. The digits below a millisecond are dropped
     */
    getTime(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    getTime(): unknown {
        return datePartOf(this, 'epochMilliseconds')
    }

    /**
     * The instant of the Date read, an instant, with all the digits the database keeps: JavaScript's
     * `toTemporalInstant()`, what the same column gives declared as an instant
     */
    toInstant(): ValueSource<SourceOf<this>, InstantType, OptionalityOf<this>>
    toInstant(): unknown {
        return operation0(this, 'toInstant', wallClockClassOf(this, InstantType))
    }
    /**
     * The date and time as a plainDateTime, with all the digits the database keeps: the UTC getters of the Date read,
     * in a database in UTC; what the same column gives declared as a plainDateTime, as `toInstant().toPlainDateTime()`
     */
    toPlainDateTime(): ValueSource<SourceOf<this>, PlainDateTimeType, OptionalityOf<this>>
    toPlainDateTime(): unknown {
        return plainDateTimeOfInstant(this)
    }
    /** The date as a plainDate, as `toPlainDateTime().toPlainDate()` */
    toPlainDate(): ValueSource<SourceOf<this>, PlainDateType, OptionalityOf<this>>
    toPlainDate(): unknown {
        return operation0(plainDateTimeOfInstant(this), 'toPlainDate', PlainDateType)
    }
    /** The time of the day as a plainTime, as `toPlainDateTime().toPlainTime()` */
    toPlainTime(): ValueSource<SourceOf<this>, PlainTimeType, OptionalityOf<this>>
    toPlainTime(): unknown {
        return operation0(plainDateTimeOfInstant(this), 'toPlainTime', PlainTimeType)
    }
}

export const LocalDateTimesTypeWithoutOf: WithoutOf<typeof LocalDateTimesType> &
    (abstract new <VALUE_TYPE, TYPE_NAME extends string>() => LocalDateTimesType<VALUE_TYPE, TYPE_NAME>) = LocalDateTimesType

/** A date without a zone, a JavaScript Date */
export abstract class LocalDateType extends LocalDatesTypeWithoutOf<Date, 'localDate'> {
    static override readonly [ofFamily]: OfFamily | undefined = undefined
    static override readonly type = 'localDate'
}

/** A time of the day without a zone, a JavaScript Date */
export abstract class LocalTimeType extends LocalTimesTypeWithoutOf<Date, 'localTime'> {
    static override readonly [ofFamily]: OfFamily | undefined = undefined
    static override readonly type = 'localTime'
}

/** A date and a time of the day without a zone, a JavaScript Date */
export abstract class LocalDateTimeType extends LocalDateTimesTypeWithoutOf<Date, 'localDateTime'> {
    static override readonly [ofFamily]: OfFamily | undefined = undefined
    static override readonly type = 'localDateTime'
}
