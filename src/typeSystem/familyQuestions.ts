import type { DataTypeClass } from './dataTypeClass.js'
import { __fitsInANumberSql } from './sqlFamilyQuestions.js'
import { BooleanConditionType, BooleanType } from './logical.js'
import { DoubleType, IntType } from './number.js'
import { IntegersType, RealsType } from './numeric.js'
import { DecimalsType, DnumDecimalsType } from './decimals.js'
import { ScaledBigIntsType } from './scaledBigInts.js'
import { StringType } from './strings.js'
import { UuidsType } from './uuids.js'
import { UuidTextType } from './uuidText.js'
import { LocalDatesType, LocalDateTimesType, LocalTimesType } from './localDates.js'
import { PlainDatesType, PlainDateTimesType, PlainTimesType } from './plainDates.js'
import { DurationsType } from './durations.js'
import { InstantsType } from './instants.js'
import { ZonedDateTimesType } from './zonedDateTimes.js'
import { PlainMonthDaysType, PlainYearMonthsType } from './plainYearMonths.js'
import { AggregatedArraysType } from './aggregatedArrays.js'
import { EnumType } from './enum.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { __classOf } from '../nodes/adaptedTypeClass.js'
import { __isSelectColumnReference } from '../nodes/selectColumnReference.js'

// The families a class is of, as bits: computed the first time a class is asked, and kept in the class itself
const BOOLEAN = 1 << 0
const INT = 1 << 1
const INTEGERS = 1 << 2
const DOUBLE = 1 << 3
const REALS = 1 << 4
const DECIMALS = 1 << 5
const SCALED_BIG_INTS = 1 << 6
const ENUM = 1 << 7
const DNUM_DECIMALS = 1 << 8
const STRING = 1 << 9
const UUIDS = 1 << 10
const LOCAL_DATES = 1 << 11
const LOCAL_TIMES = 1 << 12
const LOCAL_DATE_TIMES = 1 << 13
const PLAIN_DATES = 1 << 14
const PLAIN_TIMES = 1 << 15
const PLAIN_DATE_TIMES = 1 << 16
const PLAIN_YEAR_MONTHS = 1 << 17
const PLAIN_MONTH_DAYS = 1 << 18
const DURATIONS = 1 << 19
const INSTANTS = 1 << 20
const ZONED_DATE_TIMES = 1 << 21
const AGGREGATED_ARRAYS = 1 << 22
const BOOLEAN_CONDITIONS = 1 << 23
const UUID_TEXTS = 1 << 24

/** Where a class keeps its families; the class it was computed for, since a class inherits the statics of the class it extends */
const familiesKey: unique symbol = Symbol('dataTypeFamilies')

interface ClassFamilies {
    readonly typeClass: DataTypeClass
    readonly families: number
}

/** Whether the class is the one given or extends it */
function extendsClass(typeClass: DataTypeClass, base: abstract new (...args: any) => any): boolean {
    return typeClass === (base as unknown as DataTypeClass) || (typeClass as unknown as { prototype: unknown }).prototype instanceof base
}

function computeFamilies(typeClass: DataTypeClass): number {
    let families = 0
    if (extendsClass(typeClass, BooleanType)) {
        families |= BOOLEAN
    }
    if (extendsClass(typeClass, IntType)) {
        families |= INT
    }
    if (extendsClass(typeClass, IntegersType)) {
        families |= INTEGERS
    }
    if (extendsClass(typeClass, DoubleType)) {
        families |= DOUBLE
    }
    if (extendsClass(typeClass, RealsType)) {
        families |= REALS
    }
    if (extendsClass(typeClass, DecimalsType)) {
        families |= DECIMALS
    }
    if (extendsClass(typeClass, ScaledBigIntsType)) {
        families |= SCALED_BIG_INTS
    }
    if (extendsClass(typeClass, EnumType)) {
        families |= ENUM
    }
    if (extendsClass(typeClass, DnumDecimalsType)) {
        families |= DNUM_DECIMALS
    }
    if (extendsClass(typeClass, StringType)) {
        families |= STRING
    }
    if (extendsClass(typeClass, UuidsType)) {
        families |= UUIDS
    }
    if (extendsClass(typeClass, LocalDatesType)) {
        families |= LOCAL_DATES
    }
    if (extendsClass(typeClass, LocalTimesType)) {
        families |= LOCAL_TIMES
    }
    if (extendsClass(typeClass, LocalDateTimesType)) {
        families |= LOCAL_DATE_TIMES
    }
    if (extendsClass(typeClass, PlainDatesType)) {
        families |= PLAIN_DATES
    }
    if (extendsClass(typeClass, PlainTimesType)) {
        families |= PLAIN_TIMES
    }
    if (extendsClass(typeClass, PlainDateTimesType)) {
        families |= PLAIN_DATE_TIMES
    }
    if (extendsClass(typeClass, PlainYearMonthsType)) {
        families |= PLAIN_YEAR_MONTHS
    }
    if (extendsClass(typeClass, PlainMonthDaysType)) {
        families |= PLAIN_MONTH_DAYS
    }
    if (extendsClass(typeClass, DurationsType)) {
        families |= DURATIONS
    }
    if (extendsClass(typeClass, InstantsType)) {
        families |= INSTANTS
    }
    if (extendsClass(typeClass, ZonedDateTimesType)) {
        families |= ZONED_DATE_TIMES
    }
    if (extendsClass(typeClass, AggregatedArraysType)) {
        families |= AGGREGATED_ARRAYS
    }
    if (extendsClass(typeClass, BooleanConditionType)) {
        families |= BOOLEAN_CONDITIONS
    }
    if (extendsClass(typeClass, UuidTextType)) {
        families |= UUID_TEXTS
    }
    return families
}

/** Whether the class is of the family (one of the constants above), the class of the family itself or one that extends it */
function isOf(typeClass: DataTypeClass, family: number): boolean {
    const kept = (typeClass as { [familiesKey]?: ClassFamilies | undefined })[familiesKey]
    if (kept !== undefined && kept.typeClass === typeClass) {
        return (kept.families & family) !== 0
    }
    const families = computeFamilies(typeClass)
    // A class that can't take a property (frozen by the user) computes them on each call
    if (Object.isExtensible(typeClass)) {
        const value: ClassFamilies = { typeClass, families }
        Object.defineProperty(typeClass, familiesKey, { value })
    }
    return (families & family) !== 0
}

export function __isBooleanClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, BOOLEAN)
}
/** The boolean of a condition (BooleanConditionType), only for the run time: its SQL is a condition */
export function __isBooleanConditionClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, BOOLEAN_CONDITIONS)
}
/**
 * Whether the value source is written as a condition: the boolean of a condition, but not the reference to a column of
 * a select that is one (the select list writes it as a value)
 */
export function __isCondition(valueSource: object): boolean {
    return __isBooleanConditionClass(__classOf(valueSource)) && !__isSelectColumnReference(valueSource)
}
/**
 * An int, a number of JavaScript: an IntType, or an integer (IntegersType) whose SQL data type fits in a number (an int
 * of 4 bytes by default)
 */
export function __isIntClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, INT) || (isOf(typeClass, INTEGERS) && __fitsInANumberSql(typeClass))
}
/**
 * A bigint of JavaScript: an integer (IntegersType, also BigintType) whose SQL data type doesn't fit in a number (8
 * bytes, more than 15 digits, a precision without limit): what its values are says how they are kept in JavaScript
 */
export function __isBigintClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, INTEGERS) && !__fitsInANumberSql(typeClass)
}
/** A double: a DoubleType, or a floating point number of the user (RealsType) */
export function __isDoubleClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, DOUBLE) || isOf(typeClass, REALS)
}
/**
 * An exact decimal: a stringDecimal, a dnumDecimal, a decimal of the user or a scaled bigint; its value is its text, a
 * dnum for the ones of the dnum family (__isDnumDecimalClass), or a bigint for a scaled bigint
 * (__scaleOfScaledBigIntClass)
 */
export function __isExactDecimalClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, DECIMALS) || isOf(typeClass, SCALED_BIG_INTS)
}
/** An exact decimal whose value is a scaled bigint: a class of the family ScaledBigIntsType */
export function __isScaledBigIntClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, SCALED_BIG_INTS)
}
/**
 * The scale of the values of a scaled bigint, the one of the SQL data type of its class (`{ family: 'exact numeric',
 * scale: 2 }`), or undefined when it doesn't say an integer of 0 or more
 */
export function __scaleOfScaledBigIntClass(typeClass: DataTypeClass): number | undefined {
    const sqlDataType = typeClass.sqlDataType
    if (sqlDataType?.family !== 'exact numeric') {
        return undefined
    }
    const scale = sqlDataType.scale
    return scale !== undefined && Number.isSafeInteger(scale) && scale >= 0 ? scale : undefined
}
/** A value of an enumeration: a class of the family EnumType, whose values are the ones it says (__valuesOfEnumClass) */
export function __isEnumClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, ENUM)
}
/**
 * The values of an enumeration, the ones of its class (`static values`), or null when the class says any value goes; a
 * class that says nothing is an error
 */
export function __valuesOfEnumClass(typeClass: DataTypeClass): readonly unknown[] | null {
    const values = (typeClass as { readonly values?: unknown }).values
    if (values === null || Array.isArray(values)) {
        return values
    }
    throw new TsSqlProcessingError({ reason: 'INVALID_CONFIGURATION', name: 'values', value: typeClass.type }, 'The enumeration ' + typeClass.type + " doesn't say its values: static override readonly values = [...] as const, or null for any value")
}
/** An exact decimal whose value is a dnum: a dnumDecimal or a decimal of the user of the dnum family */
export function __isDnumDecimalClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, DNUM_DECIMALS)
}
export function __isStringClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, STRING)
}
export function __isUuidClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, UUIDS)
}
/** The text of a uuid (UuidTextType), only for the run time: its SQL is the uuid */
export function __isUuidTextClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, UUID_TEXTS)
}
export function __isLocalDateClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, LOCAL_DATES)
}
export function __isLocalTimeClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, LOCAL_TIMES)
}
export function __isLocalDateTimeClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, LOCAL_DATE_TIMES)
}
/** A date whose value is like a Temporal.PlainDate: a plainDate, or a type of the user of its family */
export function __isPlainDateClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, PLAIN_DATES)
}
/** A time whose value is like a Temporal.PlainTime: a plainTime, or a type of the user of its family */
export function __isPlainTimeClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, PLAIN_TIMES)
}
/** A date and a time whose value is like a Temporal.PlainDateTime: a plainDateTime, or a type of the user of its family */
export function __isPlainDateTimeClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, PLAIN_DATE_TIMES)
}
/** A month of a year whose value is like a Temporal.PlainYearMonth: a plainYearMonth, or a type of the user of its family */
export function __isPlainYearMonthClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, PLAIN_YEAR_MONTHS)
}
/** A day of a month whose value is like a Temporal.PlainMonthDay: a plainMonthDay, or a type of the user of its family */
export function __isPlainMonthDayClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, PLAIN_MONTH_DAYS)
}
/** A duration whose value is like a Temporal.Duration: a duration, or a type of the user of its family */
export function __isDurationClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, DURATIONS)
}
/** An exact moment whose value is like a Temporal.Instant: an instant, or a type of the user of its family */
export function __isInstantClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, INSTANTS)
}
/** An exact moment in a time zone whose value is like a Temporal.ZonedDateTime: a zonedDateTime, or a type of the user of its family */
export function __isZonedDateTimeClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, ZONED_DATE_TIMES)
}
export function __isAggregatedArrayClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, AGGREGATED_ARRAYS)
}
