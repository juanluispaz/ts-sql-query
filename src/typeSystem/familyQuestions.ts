import type { DataTypeClass } from './dataTypeClass.js'
import { fitsInANumberSql } from './sqlFamilyQuestions.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { classOf } from '../nodes/adaptedTypeClass.js'
import { isSelectColumnReference } from '../nodes/selectColumnReference.js'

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

type FamilyClass = abstract new (...args: any) => any

/** The class of each family, the one a class of it extends */
export interface FamilyClasses {
    readonly boolean: FamilyClass
    readonly int: FamilyClass
    readonly integers: FamilyClass
    readonly double: FamilyClass
    readonly reals: FamilyClass
    readonly decimals: FamilyClass
    readonly scaledBigInts: FamilyClass
    readonly enum: FamilyClass
    readonly dnumDecimals: FamilyClass
    readonly string: FamilyClass
    readonly uuids: FamilyClass
    readonly localDates: FamilyClass
    readonly localTimes: FamilyClass
    readonly localDateTimes: FamilyClass
    readonly plainDates: FamilyClass
    readonly plainTimes: FamilyClass
    readonly plainDateTimes: FamilyClass
    readonly plainYearMonths: FamilyClass
    readonly plainMonthDays: FamilyClass
    readonly durations: FamilyClass
    readonly instants: FamilyClass
    readonly zonedDateTimes: FamilyClass
    readonly aggregatedArrays: FamilyClass
    readonly booleanConditions: FamilyClass
    readonly uuidTexts: FamilyClass
}

let familyClasses: FamilyClasses | undefined

/**
 * Gives the class of each family; registerDataTypes.ts calls it once, when it is loaded. The classes import this module,
 * so it can't import them
 */
export function registerFamilyClasses(classes: FamilyClasses): void {
    familyClasses = classes
}

/** Where a class keeps its families; the class it was computed for, since a class inherits the statics of the class it extends */
const familiesKey: unique symbol = Symbol('ts-sql-query.familiesKey')

interface ClassFamilies {
    readonly typeClass: DataTypeClass
    readonly families: number
}

/** Whether the class is the one given or extends it */
function extendsClass(typeClass: DataTypeClass, base: FamilyClass): boolean {
    return typeClass === (base as unknown as DataTypeClass) || (typeClass as unknown as { prototype: unknown }).prototype instanceof base
}

function computeFamilies(typeClass: DataTypeClass, classes: FamilyClasses): number {
    let families = 0
    if (extendsClass(typeClass, classes.boolean)) {
        families |= BOOLEAN
    }
    if (extendsClass(typeClass, classes.int)) {
        families |= INT
    }
    if (extendsClass(typeClass, classes.integers)) {
        families |= INTEGERS
    }
    if (extendsClass(typeClass, classes.double)) {
        families |= DOUBLE
    }
    if (extendsClass(typeClass, classes.reals)) {
        families |= REALS
    }
    if (extendsClass(typeClass, classes.decimals)) {
        families |= DECIMALS
    }
    if (extendsClass(typeClass, classes.scaledBigInts)) {
        families |= SCALED_BIG_INTS
    }
    if (extendsClass(typeClass, classes.enum)) {
        families |= ENUM
    }
    if (extendsClass(typeClass, classes.dnumDecimals)) {
        families |= DNUM_DECIMALS
    }
    if (extendsClass(typeClass, classes.string)) {
        families |= STRING
    }
    if (extendsClass(typeClass, classes.uuids)) {
        families |= UUIDS
    }
    if (extendsClass(typeClass, classes.localDates)) {
        families |= LOCAL_DATES
    }
    if (extendsClass(typeClass, classes.localTimes)) {
        families |= LOCAL_TIMES
    }
    if (extendsClass(typeClass, classes.localDateTimes)) {
        families |= LOCAL_DATE_TIMES
    }
    if (extendsClass(typeClass, classes.plainDates)) {
        families |= PLAIN_DATES
    }
    if (extendsClass(typeClass, classes.plainTimes)) {
        families |= PLAIN_TIMES
    }
    if (extendsClass(typeClass, classes.plainDateTimes)) {
        families |= PLAIN_DATE_TIMES
    }
    if (extendsClass(typeClass, classes.plainYearMonths)) {
        families |= PLAIN_YEAR_MONTHS
    }
    if (extendsClass(typeClass, classes.plainMonthDays)) {
        families |= PLAIN_MONTH_DAYS
    }
    if (extendsClass(typeClass, classes.durations)) {
        families |= DURATIONS
    }
    if (extendsClass(typeClass, classes.instants)) {
        families |= INSTANTS
    }
    if (extendsClass(typeClass, classes.zonedDateTimes)) {
        families |= ZONED_DATE_TIMES
    }
    if (extendsClass(typeClass, classes.aggregatedArrays)) {
        families |= AGGREGATED_ARRAYS
    }
    if (extendsClass(typeClass, classes.booleanConditions)) {
        families |= BOOLEAN_CONDITIONS
    }
    if (extendsClass(typeClass, classes.uuidTexts)) {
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
    if (familyClasses === undefined) {
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'The families of the data types are not registered: registerDataTypes.ts was not loaded')
    }
    const families = computeFamilies(typeClass, familyClasses)
    // A class that can't take a property (frozen by the user) computes them on each call
    if (Object.isExtensible(typeClass)) {
        const value: ClassFamilies = { typeClass, families }
        Object.defineProperty(typeClass, familiesKey, { value })
    }
    return (families & family) !== 0
}

export function isBooleanClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, BOOLEAN)
}
/** The boolean of a condition (BooleanConditionType), only for the run time: its SQL is a condition */
function isBooleanConditionClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, BOOLEAN_CONDITIONS)
}
/**
 * Whether the value source is written as a condition: the boolean of a condition, but not the reference to a column of
 * a select that is one (the select list writes it as a value)
 */
export function isCondition(valueSource: object): boolean {
    return isBooleanConditionClass(classOf(valueSource)) && !isSelectColumnReference(valueSource)
}
/**
 * An int, a number of JavaScript: an IntType, or an integer (IntegersType) whose SQL data type fits in a number (an int
 * of 4 bytes by default)
 */
export function isIntClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, INT) || (isOf(typeClass, INTEGERS) && fitsInANumberSql(typeClass))
}
/** The int of the library: IntType, or a class that adapts it; not an integer of the user */
export function isIntTypeClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, INT)
}
/**
 * A bigint of JavaScript: an integer (IntegersType, also BigintType) whose SQL data type doesn't fit in a number (8
 * bytes, more than 15 digits, a precision without limit): what its values are says how they are kept in JavaScript
 */
export function isBigintClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, INTEGERS) && !fitsInANumberSql(typeClass)
}
/** A double: a DoubleType, or a floating point number of the user (RealsType) */
export function isDoubleClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, DOUBLE) || isOf(typeClass, REALS)
}
/** The double of the library: DoubleType, or a class that adapts it; not a floating point number of the user */
export function isDoubleTypeClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, DOUBLE)
}
/**
 * An exact decimal: a stringDecimal, a dnumDecimal, a decimal of the user or a scaled bigint; its value is its text, a
 * dnum for the ones of the dnum family (isDnumDecimalClass), or a bigint for a scaled bigint
 * (scaleOfScaledBigIntClass)
 */
export function isExactDecimalClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, DECIMALS) || isOf(typeClass, SCALED_BIG_INTS)
}
/** An exact decimal whose value is a scaled bigint: a class of the family ScaledBigIntsType */
export function isScaledBigIntClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, SCALED_BIG_INTS)
}
/**
 * The scale of the values of a scaled bigint, the one of the SQL data type of its class (`{ family: 'exact numeric',
 * scale: 2 }`), or undefined when it doesn't say an integer of 0 or more
 */
export function scaleOfScaledBigIntClass(typeClass: DataTypeClass): number | undefined {
    const sqlDataType = typeClass.sqlDataType
    if (sqlDataType?.family !== 'exact numeric') {
        return undefined
    }
    const scale = sqlDataType.scale
    return scale !== undefined && Number.isSafeInteger(scale) && scale >= 0 ? scale : undefined
}
/** A value of an enumeration: a class of the family EnumType, whose values are the ones it says (valuesOfEnumClass) */
export function isEnumClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, ENUM)
}
/**
 * The values of an enumeration, the ones of its class (`static values`), or null when the class says any value goes; a
 * class that says nothing is an error
 */
export function valuesOfEnumClass(typeClass: DataTypeClass): readonly unknown[] | null {
    const values = (typeClass as { readonly values?: unknown }).values
    if (values === null || Array.isArray(values)) {
        return values
    }
    throw new TsSqlProcessingError({ reason: 'INVALID_CONFIGURATION', name: 'values', value: typeClass.type }, 'The enumeration ' + typeClass.type + " doesn't say its values: static override readonly values = [...] as const, or null for any value")
}
/** An exact decimal whose value is a dnum: a dnumDecimal or a decimal of the user of the dnum family */
export function isDnumDecimalClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, DNUM_DECIMALS)
}
export function isStringClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, STRING)
}
export function isUuidClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, UUIDS)
}
/** The text of a uuid (UuidTextType), only for the run time: its SQL is the uuid */
export function isUuidTextClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, UUID_TEXTS)
}
export function isLocalDateClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, LOCAL_DATES)
}
export function isLocalTimeClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, LOCAL_TIMES)
}
export function isLocalDateTimeClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, LOCAL_DATE_TIMES)
}
/** A date whose value is like a Temporal.PlainDate: a plainDate, or a type of the user of its family */
export function isPlainDateClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, PLAIN_DATES)
}
/** A time whose value is like a Temporal.PlainTime: a plainTime, or a type of the user of its family */
export function isPlainTimeClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, PLAIN_TIMES)
}
/** A date and a time whose value is like a Temporal.PlainDateTime: a plainDateTime, or a type of the user of its family */
export function isPlainDateTimeClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, PLAIN_DATE_TIMES)
}
/** A month of a year whose value is like a Temporal.PlainYearMonth: a plainYearMonth, or a type of the user of its family */
export function isPlainYearMonthClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, PLAIN_YEAR_MONTHS)
}
/** A day of a month whose value is like a Temporal.PlainMonthDay: a plainMonthDay, or a type of the user of its family */
export function isPlainMonthDayClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, PLAIN_MONTH_DAYS)
}
/** A duration whose value is like a Temporal.Duration: a duration, or a type of the user of its family */
export function isDurationClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, DURATIONS)
}
/** An exact moment whose value is like a Temporal.Instant: an instant, or a type of the user of its family */
export function isInstantClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, INSTANTS)
}
/** An exact moment in a time zone whose value is like a Temporal.ZonedDateTime: a zonedDateTime, or a type of the user of its family */
export function isZonedDateTimeClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, ZONED_DATE_TIMES)
}
export function isAggregatedArrayClass(typeClass: DataTypeClass): boolean {
    return isOf(typeClass, AGGREGATED_ARRAYS)
}
