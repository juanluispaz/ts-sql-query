// The filter a dynamic condition gives to each data type is derived from the operations its class exposes (FilterOf):
// it is the same filter the library wrote by hand for each data type before, written out here, except for the
// corrections at the end. The names of version 1 (NumberFilter, ...) are those same filters.

import { describe, expect, test } from '../../lib/testRunner.js'
import { assertType, type Exact } from '../../lib/assertType.js'
import {
    IntegersType,
    NoopQueryRunner,
    Table,
    exposeFilterOperations,
    filterOperation,
    type DataTypeOf,
    type DynamicCondition,
    type LocalDatesType,
    type LocalDateTimesType,
    type LocalTimesType,
    type IntType,
    type DecimalsType,
    type StringDecimalType,
    type RealsType,
    type StringType,
    type UuidsType,
    type ComparableType,
    type EqualableType,
    type EnumType,
    type FilterOf,
    type Dnum,
} from '#ts-sql-query'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import type {
    BigintFilter,
    BooleanFilter,
    ComparableFilter,
    DateFilter,
    DateTimeFilter,
    EqualableFilter,
    Filter,
    NullableFilter,
    NumberFilter,
    StringFilter,
    TimeFilter,
} from '#ts-sql-query/v1/expressions/dynamicConditionUsingFilters'

// ---- The filters as they were written by hand before they were derived ----------------------------------------------

interface ExpectedNullableFilter extends Filter {
    isNull?: boolean
    isNotNull?: boolean
}
interface ExpectedEqualableFilter<TYPE> extends ExpectedNullableFilter {
    equalsIfValue?: TYPE | null | undefined
    equals?: TYPE
    notEqualsIfValue?: TYPE | null | undefined
    notEquals?: TYPE
    isIfValue?: TYPE | null | undefined
    is?: TYPE | null | undefined
    isNotIfValue?: TYPE | null | undefined
    isNot?: TYPE | null | undefined
    inIfValue?: readonly TYPE[] | null | undefined
    in?: readonly TYPE[]
    notInIfValue?: readonly TYPE[] | null | undefined
    notIn?: readonly TYPE[]
}
interface ExpectedComparableFilter<TYPE> extends ExpectedEqualableFilter<TYPE> {
    lessThanIfValue?: TYPE | null | undefined
    lessThan?: TYPE
    greaterThanIfValue?: TYPE | null | undefined
    greaterThan?: TYPE
    lessOrEqualIfValue?: TYPE | null | undefined
    lessOrEqual?: TYPE
    greaterOrEqualIfValue?: TYPE | null | undefined
    greaterOrEqual?: TYPE
}
interface ExpectedTextFilter<TYPE> {
    equalsInsensitiveIfValue?: TYPE | null | undefined
    equalsInsensitive?: TYPE
    notEqualsInsensitiveIfValue?: TYPE | null | undefined
    notEqualsInsensitive?: TYPE
    likeIfValue?: TYPE | null | undefined
    like?: TYPE
    notLikeIfValue?: TYPE | null | undefined
    notLike?: TYPE
    likeInsensitiveIfValue?: TYPE | null | undefined
    likeInsensitive?: TYPE
    notLikeInsensitiveIfValue?: TYPE | null | undefined
    notLikeInsensitive?: TYPE
    startsWithIfValue?: TYPE | null | undefined
    startsWith?: TYPE
    notStartsWithIfValue?: TYPE | null | undefined
    notStartsWith?: TYPE
    endsWithIfValue?: TYPE | null | undefined
    endsWith?: TYPE
    notEndsWithIfValue?: TYPE | null | undefined
    notEndsWith?: TYPE
    startsWithInsensitiveIfValue?: TYPE | null | undefined
    startsWithInsensitive?: TYPE
    notStartsWithInsensitiveIfValue?: TYPE | null | undefined
    notStartsWithInsensitive?: TYPE
    endsWithInsensitiveIfValue?: TYPE | null | undefined
    endsWithInsensitive?: TYPE
    notEndsWithInsensitiveIfValue?: TYPE | null | undefined
    notEndsWithInsensitive?: TYPE
    containsIfValue?: TYPE | null | undefined
    contains?: TYPE
    notContainsIfValue?: TYPE | null | undefined
    notContains?: TYPE
    containsInsensitiveIfValue?: TYPE | null | undefined
    containsInsensitive?: TYPE
    notContainsInsensitiveIfValue?: TYPE | null | undefined
    notContainsInsensitive?: TYPE
}
interface ExpectedBooleanFilter extends ExpectedEqualableFilter<boolean> {}
interface ExpectedNumberFilter extends ExpectedComparableFilter<number> {}
interface ExpectedBigintFilter extends ExpectedComparableFilter<bigint> {}
interface ExpectedStringDecimalFilter extends ExpectedComparableFilter<string> {}
interface ExpectedStringFilter extends ExpectedComparableFilter<string>, ExpectedTextFilter<string> {}
interface ExpectedDateFilter extends ExpectedComparableFilter<Date> {}
interface ExpectedTimeFilter extends ExpectedComparableFilter<Date> {}
interface ExpectedDateTimeFilter extends ExpectedComparableFilter<Date> {}
interface ExpectedUuidsFilter<TYPE> extends ExpectedComparableFilter<TYPE>, ExpectedTextFilter<TYPE> {}

// ---- The checks -----------------------------------------------------------------------------------------------------

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
type Assert<T extends true> = T
type AssertNot<T extends false> = T

type Status = 'open' | 'closed'
type Version = string & { readonly __version: true }
type Code = number & { readonly __code: true }
type Money = number & { readonly __money: true }
type Amount = string & { readonly __amount: true }
type Ratio = number & { readonly __ratio: true }
type Day = string & { readonly __day: true }
type Hour = string & { readonly __hour: true }
type Moment = string & { readonly __moment: true }
type CustomerId = string & { readonly __customerId: true }
declare abstract class StatusType extends EnumType<Status, 'Status'> {}
declare abstract class CodeType extends EqualableType<Code, 'Code'> {}
declare abstract class VersionType extends ComparableType<Version, 'Version'> {}
declare abstract class MoneyType extends IntegersType<Money, 'Money'> {}
declare abstract class AmountType extends DecimalsType<Amount, 'Amount'> {}
declare abstract class RatioType extends RealsType<Ratio, 'Ratio'> {}
declare abstract class DayType extends LocalDatesType<Day, 'Day'> {}
declare abstract class HourType extends LocalTimesType<Hour, 'Hour'> {}
declare abstract class MomentType extends LocalDateTimesType<Moment, 'Moment'> {}
declare abstract class CustomerIdType extends UuidsType<CustomerId, 'CustomerId'> {}
declare abstract class CentsType extends IntType {}
declare abstract class NameType extends StringType {}

// The data types of the user: the filter of the family each one extends, with the type of its values
type IdenticalOfTheUser = [
    Assert<Equal<FilterOf<StatusType>, ExpectedEqualableFilter<Status>>>,
    Assert<Equal<FilterOf<CodeType>, ExpectedEqualableFilter<Code>>>,
    Assert<Equal<FilterOf<VersionType>, ExpectedComparableFilter<Version>>>,
    Assert<Equal<FilterOf<MoneyType>, ExpectedComparableFilter<Money>>>,
    Assert<Equal<FilterOf<AmountType>, ExpectedComparableFilter<Amount>>>,
    Assert<Equal<FilterOf<RatioType>, ExpectedComparableFilter<Ratio>>>,
    Assert<Equal<FilterOf<DayType>, ExpectedComparableFilter<Day>>>,
    Assert<Equal<FilterOf<HourType>, ExpectedComparableFilter<Hour>>>,
    Assert<Equal<FilterOf<MomentType>, ExpectedComparableFilter<Moment>>>,
    Assert<Equal<FilterOf<CentsType>, ExpectedNumberFilter>>,
    Assert<Equal<FilterOf<NameType>, ExpectedStringFilter>>,
]

// The names of version 1, and the filters of the data types they named
type IdenticalPublicNames = [
    Assert<Equal<NullableFilter, ExpectedNullableFilter>>,
    Assert<Equal<EqualableFilter<Status>, ExpectedEqualableFilter<Status>>>,
    Assert<Equal<ComparableFilter<Version>, ExpectedComparableFilter<Version>>>,
    Assert<Equal<BooleanFilter, ExpectedBooleanFilter>>,
    Assert<Equal<NumberFilter, ExpectedNumberFilter>>,
    Assert<Equal<BigintFilter, ExpectedBigintFilter>>,
    Assert<Equal<FilterOf<StringDecimalType>, ExpectedStringDecimalFilter>>,
    Assert<Equal<StringFilter, ExpectedStringFilter>>,
    Assert<Equal<DateFilter, ExpectedDateFilter>>,
    Assert<Equal<TimeFilter, ExpectedTimeFilter>>,
    Assert<Equal<DateTimeFilter, ExpectedDateTimeFilter>>,
    Assert<Equal<FilterOf<UuidsType<string, string>>, ExpectedUuidsFilter<string>>>,
]

// The columns of a dynamic condition built from value sources of the queries
class DBConnection extends PostgreSqlConnection<'DBConnection'> {}
const conn = new DBConnection(new NoopQueryRunner())
const tThing = new (class TThing extends Table<DBConnection, 'TThing'> {
    int = this.column('int', 'int')
    constructor() {
        super('thing')
    }
})()
const aCondition = tThing.int.equals(1)
const anIf = tThing.int.equalsIfValue(1)
const anAlwaysIf = conn.dynamicBooleanExpressionUsing(tThing)
const aNumber = conn.sum(tThing.int)
const anAggregatedArray = conn.aggregateAsArrayOfOneColumn(tThing.int)
type OfValueSources = DynamicCondition<{
    condition: typeof aCondition
    if: typeof anIf
    alwaysIf: typeof anAlwaysIf
    number: typeof aNumber
    array: typeof anAggregatedArray
}>
type FromValueSources = [
    // A condition is a boolean; an if and an always-if expose no operation
    Assert<Equal<NonNullable<OfValueSources['condition']>, ExpectedBooleanFilter>>,
    Assert<Equal<keyof NonNullable<OfValueSources['if']>, never>>,
    Assert<Equal<keyof NonNullable<OfValueSources['alwaysIf']>, never>>,
    // A number that may be an int or a double: the filter of the numbers
    Assert<Equal<NonNullable<OfValueSources['number']>, ExpectedNumberFilter>>,
]

// The filter of each data type given by its name in the definition of a dynamic condition
type ByName = DynamicCondition<{
    boolean: 'boolean'
    int: 'int'
    bigint: 'bigint'
    double: 'double'
    string: 'string'
    uuid: 'uuid'
    stringDecimal: 'stringDecimal'
    dnumDecimal: 'dnumDecimal'
    localDate: 'localDate'
    localTime: 'localTime'
    localDateTime: 'localDateTime'
    plainDate: 'plainDate'
    plainTime: 'plainTime'
    plainDateTime: 'plainDateTime'
    plainYearMonth: 'plainYearMonth'
    plainMonthDay: 'plainMonthDay'
    duration: 'duration'
    instant: 'instant'
    zonedDateTime: 'zonedDateTime'
}>
type IdenticalByName = [
    Assert<Equal<NonNullable<ByName['boolean']>, ExpectedBooleanFilter>>,
    Assert<Equal<NonNullable<ByName['int']>, ExpectedNumberFilter>>,
    Assert<Equal<NonNullable<ByName['bigint']>, ExpectedBigintFilter>>,
    Assert<Equal<NonNullable<ByName['double']>, ExpectedNumberFilter>>,
    Assert<Equal<NonNullable<ByName['string']>, ExpectedStringFilter>>,
    Assert<Equal<NonNullable<ByName['uuid']>, ExpectedUuidsFilter<string>>>,
    Assert<Equal<NonNullable<ByName['stringDecimal']>, ExpectedStringDecimalFilter>>,
    Assert<Equal<NonNullable<ByName['dnumDecimal']>, ExpectedComparableFilter<Dnum>>>,
    Assert<Equal<NonNullable<ByName['localDate']>, ExpectedDateFilter>>,
    Assert<Equal<NonNullable<ByName['localTime']>, ExpectedTimeFilter>>,
    Assert<Equal<NonNullable<ByName['localDateTime']>, ExpectedDateTimeFilter>>,
    Assert<Equal<NonNullable<ByName['plainDate']>, ExpectedComparableFilter<Temporal.PlainDate>>>,
    Assert<Equal<NonNullable<ByName['plainTime']>, ExpectedComparableFilter<Temporal.PlainTime>>>,
    Assert<Equal<NonNullable<ByName['plainDateTime']>, ExpectedComparableFilter<Temporal.PlainDateTime>>>,
    Assert<Equal<NonNullable<ByName['plainYearMonth']>, ExpectedComparableFilter<Temporal.PlainYearMonth>>>,
    Assert<Equal<NonNullable<ByName['plainMonthDay']>, ExpectedEqualableFilter<Temporal.PlainMonthDay>>>,
    Assert<Equal<NonNullable<ByName['duration']>, ExpectedEqualableFilter<Temporal.Duration>>>,
    Assert<Equal<NonNullable<ByName['instant']>, ExpectedComparableFilter<Temporal.Instant>>>,
    Assert<Equal<NonNullable<ByName['zonedDateTime']>, ExpectedComparableFilter<Temporal.ZonedDateTime>>>,
]

// The filter of a column of each data type in the definition of a dynamic condition
const tAllTypes = new (class TAllTypes extends Table<DBConnection, 'TAllTypes'> {
    boolean = this.column('boolean', 'boolean')
    int = this.column('int', 'int')
    bigint = this.column('bigint', 'bigint')
    double = this.column('double', 'double')
    string = this.column('string', 'string')
    uuid = this.column('uuid', 'uuid')
    stringDecimal = this.column('stringDecimal', 'stringDecimal')
    dnumDecimal = this.column('dnumDecimal', 'dnumDecimal')
    localDate = this.column('localDate', 'localDate')
    localTime = this.column('localTime', 'localTime')
    localDateTime = this.column('localDateTime', 'localDateTime')
    plainDate = this.column('plainDate', 'plainDate')
    plainTime = this.column('plainTime', 'plainTime')
    plainDateTime = this.column('plainDateTime', 'plainDateTime')
    plainYearMonth = this.column('plainYearMonth', 'plainYearMonth')
    plainMonthDay = this.column('plainMonthDay', 'plainMonthDay')
    duration = this.column('duration', 'duration')
    instant = this.column('instant', 'instant')
    zonedDateTime = this.column('zonedDateTime', 'zonedDateTime')
    constructor() {
        super('all_types')
    }
})()
type ByColumn = DynamicCondition<{
    boolean: typeof tAllTypes.boolean
    int: typeof tAllTypes.int
    bigint: typeof tAllTypes.bigint
    double: typeof tAllTypes.double
    string: typeof tAllTypes.string
    uuid: typeof tAllTypes.uuid
    stringDecimal: typeof tAllTypes.stringDecimal
    dnumDecimal: typeof tAllTypes.dnumDecimal
    localDate: typeof tAllTypes.localDate
    localTime: typeof tAllTypes.localTime
    localDateTime: typeof tAllTypes.localDateTime
    plainDate: typeof tAllTypes.plainDate
    plainTime: typeof tAllTypes.plainTime
    plainDateTime: typeof tAllTypes.plainDateTime
    plainYearMonth: typeof tAllTypes.plainYearMonth
    plainMonthDay: typeof tAllTypes.plainMonthDay
    duration: typeof tAllTypes.duration
    instant: typeof tAllTypes.instant
    zonedDateTime: typeof tAllTypes.zonedDateTime
}>
type IdenticalByColumn = [
    Assert<Equal<NonNullable<ByColumn['boolean']>, ExpectedBooleanFilter>>,
    Assert<Equal<NonNullable<ByColumn['int']>, ExpectedNumberFilter>>,
    Assert<Equal<NonNullable<ByColumn['bigint']>, ExpectedBigintFilter>>,
    Assert<Equal<NonNullable<ByColumn['double']>, ExpectedNumberFilter>>,
    Assert<Equal<NonNullable<ByColumn['string']>, ExpectedStringFilter>>,
    Assert<Equal<NonNullable<ByColumn['uuid']>, ExpectedUuidsFilter<string>>>,
    Assert<Equal<NonNullable<ByColumn['stringDecimal']>, ExpectedStringDecimalFilter>>,
    Assert<Equal<NonNullable<ByColumn['dnumDecimal']>, ExpectedComparableFilter<Dnum>>>,
    Assert<Equal<NonNullable<ByColumn['localDate']>, ExpectedDateFilter>>,
    Assert<Equal<NonNullable<ByColumn['localTime']>, ExpectedTimeFilter>>,
    Assert<Equal<NonNullable<ByColumn['localDateTime']>, ExpectedDateTimeFilter>>,
    Assert<Equal<NonNullable<ByColumn['plainDate']>, ExpectedComparableFilter<Temporal.PlainDate>>>,
    Assert<Equal<NonNullable<ByColumn['plainTime']>, ExpectedComparableFilter<Temporal.PlainTime>>>,
    Assert<Equal<NonNullable<ByColumn['plainDateTime']>, ExpectedComparableFilter<Temporal.PlainDateTime>>>,
    Assert<Equal<NonNullable<ByColumn['plainYearMonth']>, ExpectedComparableFilter<Temporal.PlainYearMonth>>>,
    Assert<Equal<NonNullable<ByColumn['plainMonthDay']>, ExpectedEqualableFilter<Temporal.PlainMonthDay>>>,
    Assert<Equal<NonNullable<ByColumn['duration']>, ExpectedEqualableFilter<Temporal.Duration>>>,
    Assert<Equal<NonNullable<ByColumn['instant']>, ExpectedComparableFilter<Temporal.Instant>>>,
    Assert<Equal<NonNullable<ByColumn['zonedDateTime']>, ExpectedComparableFilter<Temporal.ZonedDateTime>>>,
]

// ---- The known differences, accepted as corrections -----------------------------------------------------------------

// 1. A uuid of the user: the text operators take a text (they apply to asString()), not the value of the uuid
interface UserUuidFilter extends ExpectedComparableFilter<CustomerId>, ExpectedTextFilter<string> {}
type UuidOfTheUser = [
    Assert<Equal<FilterOf<CustomerIdType>, UserUuidFilter>>,
    AssertNot<Equal<FilterOf<UuidsType<CustomerId, string>>, ExpectedUuidsFilter<CustomerId>>>,
]
// 2. An aggregated array: an empty filter, no longer `Filter | Array<Filter>`
type AggregatedArray = [
    Assert<Equal<keyof FilterOf<DataTypeOf<typeof anAggregatedArray>>, never>>,
    Assert<Equal<keyof NonNullable<OfValueSources['array']>, never>>,
]

// What exposeFilterOperations accepts: a method that gives a condition and has no parameters or one that is required
abstract class LevelType extends IntegersType<number, 'Level'> {
    static override readonly type = 'Level'
    static override readonly [filterOperation] = exposeFilterOperations(this, IntegersType, ['isHigh', 'atLeast'])
    declare [filterOperation]: (typeof LevelType)[typeof filterOperation]
    isHigh() {
        return this.greaterThan(5)
    }
    atLeast(value: number) {
        return this.greaterOrEqual(value)
    }
    withOptional(value?: number) {
        return this.greaterOrEqual(value ?? 0)
    }
    withRest(...values: number[]) {
        return this.in(values)
    }
    withTwo(from: number, to: number) {
        return this.greaterOrEqual(from).and(this.lessOrEqual(to))
    }
    twice() {
        return this.multiply(2)
    }
}

describe('The filters of the data types', () => {
    test('an-alias-gives-the-method-it-stands-for-and-never-hides-a-name-exposed', () => {
        const methodOf = exposeFilterOperations(LevelType, IntegersType, ['isHigh'], { high: 'isHigh', equals: 'isHigh' })
        // An alias of the class, and one of version 1 that its family keeps
        expect(Reflect.apply(methodOf, undefined, ['high'])).toBe('isHigh')
        expect(Reflect.apply(methodOf, undefined, ['smaller'])).toBe('lessThan')
        // A name the family exposes wins over an alias with that name
        expect(methodOf('equals')).toBe('equals')
        // A class that exposes a name an alias of its family has: its own method
        abstract class SmallerType extends IntegersType<number, 'Smaller'> {
            static override readonly type = 'Smaller'
            static override readonly [filterOperation] = exposeFilterOperations(this, IntegersType, ['smaller'])
            declare [filterOperation]: (typeof SmallerType)[typeof filterOperation]
            smaller() {
                return this.lessThan(10)
            }
        }
        expect(SmallerType[filterOperation]('smaller')).toBe('smaller')
        // @ts-expect-error an alias stands for a name the class or its family exposes
        exposeFilterOperations(LevelType, IntegersType, ['isHigh'], { high: 'withTwo' })
        // The aliases are not in the types of the filter
        assertType<Exact<'high' extends keyof FilterOf<LevelType> ? true : false, false>>()
    })

    test('a-data-type-exposes-only-methods-that-give-a-condition-with-no-parameters-or-one-required', () => {
        // @ts-expect-error an optional parameter: the filter couldn't tell its value from true or false
        exposeFilterOperations(LevelType, IntegersType, ['withOptional'])
        // @ts-expect-error a rest parameter
        exposeFilterOperations(LevelType, IntegersType, ['withRest'])
        // @ts-expect-error two parameters
        exposeFilterOperations(LevelType, IntegersType, ['withTwo'])
        // @ts-expect-error it doesn't give a condition
        exposeFilterOperations(LevelType, IntegersType, ['twice'])
        // @ts-expect-error not a method of the class
        exposeFilterOperations(LevelType, IntegersType, ['nope'])
        const methodOf = exposeFilterOperations(LevelType, IntegersType, ['isHigh', 'atLeast'])
        expect([methodOf('isHigh'), methodOf('atLeast'), methodOf('lessThan')]).toEqual(['isHigh', 'atLeast', 'lessThan'])
        expect(Reflect.apply(methodOf, undefined, ['twice'])).toBe(undefined)
        assertType<Exact<keyof FilterOf<LevelType>, keyof FilterOf<IntegersType<number, 'Level'>> | 'isHigh' | 'atLeast'>>()
    })

    test('each-filter-is-the-one-written-by-hand-before-except-the-corrections', () => {
        type Checked = [IdenticalByName, IdenticalByColumn, IdenticalOfTheUser, IdenticalPublicNames, FromValueSources, UuidOfTheUser, AggregatedArray]
        assertType<Checked extends unknown[] ? true : false>()
        expect(true).toBe(true)
    })
})
