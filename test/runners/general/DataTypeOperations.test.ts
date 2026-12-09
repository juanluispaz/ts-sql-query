// What the operations of the data types give and accept, for the compiler: the data type, the source and the
// optionality of the result; which data types work together (int and double, through their group) and which only with
// themselves (a data type of the user, a bigint, a decimal); the logical data types; the families a data type of the
// user extends; the arguments and fragments of a data type; a class given where a data type goes; and the filter a
// dynamic condition gives to a column.

import { describe, expect, test } from '../../lib/testRunner.js'
import { assertType, type Exact } from '../../lib/assertType.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import {
    AdditiveType,
    BooleanType,
    ComparableType,
    DecimalsType,
    DivisibleType,
    DoubleType,
    EnumType,
    EqualableType,
    IntType,
    IntegersType,
    LocalDateTimeType,
    LocalDateType,
    MultipliableType,
    RealsType,
    StringType,
    UuidType,
    UuidsType,
    NoopQueryRunner,
    Table,
    type IfValueSource,
    type CombinedOptionality,
    type OptionalityOf,
    type SourceOf,
    type DataTypeOf,
    type ValueSource,
    type DynamicConditionForModel,
} from '#ts-sql-query'
import type {
    DefaultTypeAdapter,
    TypeAdapterPlaceholderContext,
    TypeAdapterProjectionContext,
    TypeAdapterValueFromDBContext,
    TypeAdapterValueToDBContext,
    BigintType,
    extractColumnsFrom,
} from '#ts-sql-query'
import type { DynamicCondition, FilterOf } from '#ts-sql-query'
import type { DynamicCondition as DynamicConditionOfVersion1 } from '#ts-sql-query/v1/expressions/dynamicConditionUsingFilters'

type Money = number & { readonly __money: unique symbol }
type Other = number & { readonly __other: unique symbol }
type Status = 'a' | 'b'

// A data type of the user: a class that extends its family with its type name
abstract class MoneyType extends IntegersType<Money, 'Money'> {
    static override readonly type = 'Money'
}
abstract class OtherType extends IntegersType<Other, 'Other'> {
    static override readonly type = 'Other'
}
// An integer of the user named like a built-in data type
abstract class IntNamedType extends IntegersType<number, 'int'> {}
abstract class PriceType extends DecimalsType<string, 'Price'> {
    static override readonly type = 'Price'
}
abstract class RatioType extends RealsType<number, 'Ratio'> {
    static override readonly type = 'Ratio'
}
abstract class StatusType extends EnumType<Status, 'Status'> {
    static override readonly type = 'Status'
    static override readonly values = ['a', 'b'] as const
}
// Another data type with the same type name
abstract class OwnStatusType extends EqualableType<Status, 'Status'> {}

class DBConnection extends PostgreSqlConnection<'DBConnection'> {
    moneyArg = this.arg(MoneyType, 'optional')
    // A fragment of an int, an optional money and a text that takes only a value: inside it, each argument is a value
    // source of its data type and optionality
    intMoneyAndText = this.buildFragmentWithArgs(this.arg('int', 'required'), this.moneyArg, this.valueArg('string', 'required')).as((int, money, text) => {
        assertType<Exact<DataTypeOf<typeof int>, IntType>>()
        assertType<Exact<OptionalityOf<typeof int>, 'required'>>()
        assertType<Exact<DataTypeOf<typeof money>, MoneyType>>()
        assertType<Exact<OptionalityOf<typeof money>, 'optional'>>()
        assertType<Exact<DataTypeOf<typeof text>, StringType>>()
        return this.fragmentWithType('int', 'optional').sql`${int} + ${money} + length(${text})`
    })
}

class TFirst extends Table<DBConnection, 'TFirst'> {
    anInt = this.column('an_int', 'int')
    aString = this.column('a_string', 'string')
    aMoney = this.column('a_money', MoneyType)
    anOther = this.column('an_other', OtherType)
    intNamedMoney = this.column('int_named_money', IntNamedType)
    aBoolean = this.column('a_boolean', 'boolean')
    aBigint = this.column('a_bigint', 'bigint')
    aDecimal = this.column('a_decimal', PriceType)
    aStringDecimal = this.column('a_string_decimal', 'stringDecimal')
    aCustomDouble = this.column('a_custom_double', RatioType)
    aUuid = this.column('a_uuid', 'uuid')
    aDate = this.optionalColumn('a_date', 'localDate')
    aDateTime = this.column('a_date_time', 'localDateTime')
    aStatus = this.column('a_status', StatusType)
    ownStatus = this.column('own_status', OwnStatusType)
    constructor() {
        super('first')
    }
}

class TSecond extends Table<DBConnection, 'TSecond'> {
    anInt = this.column('an_int', 'int')
    aDouble = this.optionalColumn('a_double', 'double')
    otherMoney = this.optionalColumn('other_money', MoneyType)
    otherDecimal = this.optionalColumn('other_decimal', PriceType)
    optionalString = this.optionalColumn('optional_string', 'string')
    constructor() {
        super('second')
    }
}

const conn = new DBConnection(new NoopQueryRunner())
const tFirst = new TFirst()
const tSecond = new TSecond()
type S1 = SourceOf<typeof tFirst.anInt>
type S2 = SourceOf<typeof tSecond.anInt>

const {
    anInt,
    aString,
    aMoney,
    anOther,
    intNamedMoney,
    aBoolean,
    aBigint,
    aDecimal,
    aStringDecimal,
    aCustomDouble,
    aUuid,
    aDate,
    aDateTime,
    aStatus,
    ownStatus,
} = tFirst
const { aDouble, otherMoney, otherDecimal, optionalString } = tSecond
// A number whose data type TypeScript doesn't know: int or double
const aNumber = tSecond.anInt.add(1)
// The data type of such a number, the group of int and double, as the sum of an int gives it
const sumOfAnInt = conn.sum(tFirst.anInt)
type NumberGroupType = DataTypeOf<typeof sumOfAnInt>

describe('The operations of the data types', () => {
    test('int-and-double-work-together-through-their-group', () => {
        assertType<Exact<typeof aNumber, ValueSource<S2, NumberGroupType, 'required'>>>()
        const intEqualsDouble = anInt.equals(aDouble)
        assertType<Exact<typeof intEqualsDouble, ValueSource<S1 | S2, BooleanType, 'optional'>>>()
        const intEqualsNumber = anInt.equals(5)
        assertType<Exact<typeof intEqualsNumber, ValueSource<S1, BooleanType, 'required'>>>()
        aDouble.lessThan(anInt)
        // @ts-expect-error a string is not a number
        anInt.equals(aString)
        // @ts-expect-error an integer of the user is not an int
        anInt.equals(aMoney)
        // @ts-expect-error an int is not an integer of the user
        aMoney.equals(anInt)
        // @ts-expect-error another type name
        aMoney.equals(anOther)
        // @ts-expect-error an integer of the user named like a built-in type is not that type
        anInt.equals(intNamedMoney)
        const moneyEqualsMoney = aMoney.equals(otherMoney)
        assertType<Exact<typeof moneyEqualsMoney, ValueSource<S1 | S2, BooleanType, 'optional'>>>()
        aMoney.equals(1 as Money)
        expect(conn.selectFrom(tFirst).join(tSecond).on(intEqualsDouble).select({ id: anInt }).where(moneyEqualsMoney).query()).toBe(
            'select first.an_int as id from first join second on first.an_int = second.a_double where first.a_money = second.other_money',
        )
    })

    test('the-result-keeps-the-data-type-and-the-optionality', () => {
        const optionalInt = anInt.asOptional()
        assertType<Exact<typeof optionalInt, ValueSource<S1, IntType, 'optional'>>>()
        const doubleIsNull = aDouble.isNull()
        assertType<Exact<typeof doubleIsNull, ValueSource<S2, BooleanType, 'required'>>>()
        const optionalMoney = aMoney.asOptional()
        assertType<Exact<typeof optionalMoney, ValueSource<S1, MoneyType, 'optional'>>>()
        const intEqualsIfValue = anInt.equalsIfValue(null)
        assertType<Exact<typeof intEqualsIfValue, IfValueSource<S1, 'required'>>>()
        const coalesced = aDouble.valueWhenNull(anInt)
        assertType<Exact<typeof coalesced, ValueSource<S2 | S1, DoubleType, 'required'>>>()
        const inN = anInt.inN(1, aDouble)
        assertType<Exact<typeof inN, ValueSource<S1 | S2, BooleanType, 'optional'>>>()
        expect(IntType.is(optionalInt)).toBe(true)
    })

    test('the-logical-data-types', () => {
        const anIf = aDouble.equalsIfValue(null as number | null)
        assertType<Exact<typeof anIf, IfValueSource<S2, 'optional'>>>()
        const anAlwaysIf = conn.dynamicBooleanExpressionUsing(tFirst)
        type S0 = SourceOf<typeof anAlwaysIf>
        const booleanAndIf = aBoolean.and(anIf)
        assertType<Exact<typeof booleanAndIf, ValueSource<S1 | S2, BooleanType, 'optional'>>>()
        const ifAndBoolean = anIf.and(aBoolean)
        assertType<Exact<typeof ifAndBoolean, ValueSource<S2 | S1, BooleanType, 'optional'>>>()
        const ifAndAlwaysIf = anIf.and(anAlwaysIf)
        assertType<Exact<SourceOf<typeof ifAndAlwaysIf>, S2 | S0>>()
        assertType<typeof ifAndAlwaysIf extends IfValueSource<any, any> ? true : false>()
        const alwaysIfOrIf = anAlwaysIf.or(anIf)
        assertType<Exact<SourceOf<typeof alwaysIfOrIf>, S0 | S2>>()
        // What an always-if gives stays one; what an if gives doesn't become one
        const anAlwaysIfOfBoth = conn.dynamicBooleanExpressionUsing(tFirst, tSecond)
        assertType<typeof alwaysIfOrIf extends typeof anAlwaysIfOfBoth ? true : false>()
        assertType<typeof ifAndAlwaysIf extends typeof anAlwaysIfOfBoth ? false : true>()
        // @ts-expect-error a number is not logical
        aBoolean.and(anInt)
        // A condition is not a value to select; a boolean is
        // @ts-expect-error a condition is not a value
        conn.selectFrom(tSecond).select({ anIf })
        conn.selectFrom(tFirst).select({ aBoolean })
        expect(BooleanType.is(booleanAndIf)).toBe(true)
    })

    test('an-int-with-a-double-gives-a-double-and-with-a-value-the-number-in-general', () => {
        const intPlusInt = anInt.add(anInt)
        assertType<Exact<typeof intPlusInt, ValueSource<S1, IntType, 'required'>>>()
        const intPlusDouble = anInt.add(aDouble)
        assertType<Exact<typeof intPlusDouble, ValueSource<S1 | S2, DoubleType, 'optional'>>>()
        const intPlusValue = anInt.add(1)
        assertType<Exact<typeof intPlusValue, ValueSource<S1, NumberGroupType, 'required'>>>()
        const doublePlusValue = aDouble.add(1)
        assertType<Exact<typeof doublePlusValue, ValueSource<S2, DoubleType, 'optional'>>>()
        const intPlusNumber = anInt.add(aNumber)
        assertType<Exact<typeof intPlusNumber, ValueSource<S1 | S2, NumberGroupType, 'required'>>>()
        const numberTimesDouble = aNumber.multiply(aDouble)
        assertType<Exact<typeof numberTimesDouble, ValueSource<S2, DoubleType, 'optional'>>>()
        const intCeil = aDouble.ceil()
        assertType<Exact<typeof intCeil, ValueSource<S2, IntType, 'optional'>>>()
        const intSqrt = anInt.sqrt()
        assertType<Exact<typeof intSqrt, ValueSource<S1, DoubleType, 'required'>>>()
        const intDivide = anInt.divide(anInt)
        assertType<Exact<typeof intDivide, ValueSource<S1, DoubleType, 'required'>>>()
        const intAsBigint = anInt.asBigint()
        assertType<Exact<typeof intAsBigint, ValueSource<S1, BigintType, 'required'>>>()
        const intWhenNullDouble = anInt.valueWhenNull(aDouble)
        assertType<Exact<typeof intWhenNullDouble, ValueSource<S1 | S2, DoubleType, 'optional'>>>()
        const intWhenNullValue = anInt.valueWhenNull(0)
        assertType<Exact<typeof intWhenNullValue, ValueSource<S1, NumberGroupType, 'required'>>>()
        const intWhenNullInt = anInt.valueWhenNull(anInt)
        assertType<Exact<typeof intWhenNullInt, ValueSource<S1, IntType, 'required'>>>()
        const stringWhenNull = aString.valueWhenNull('')
        assertType<Exact<typeof stringWhenNull, ValueSource<S1, StringType, 'required'>>>()
        const moneyWhenNull = aMoney.valueWhenNull(otherMoney)
        assertType<Exact<typeof moneyWhenNull, ValueSource<S1 | S2, MoneyType, 'optional'>>>()
        expect(DoubleType.is(intPlusDouble)).toBe(true)
        expect(IntType.is(intPlusValue)).toBe(true)
    })

    test('the-other-numbers-work-only-with-themselves', () => {
        const bigintPlusBigint = aBigint.add(aBigint)
        assertType<Exact<typeof bigintPlusBigint, ValueSource<S1, BigintType, 'required'>>>()
        // @ts-expect-error a bigint is not an int
        aBigint.add(anInt)
        const bigintTimesBigint = aBigint.multiply(aBigint)
        assertType<Exact<typeof bigintTimesBigint, ValueSource<S1, BigintType, 'required'>>>()
        // @ts-expect-error a bigint has no divide
        expect(() => aBigint.divide(aBigint)).toThrow(TypeError)
        const bigintSign = aBigint.sign()
        assertType<Exact<typeof bigintSign, ValueSource<S1, IntType, 'required'>>>()
        const moneyTimesMoney = aMoney.multiply(otherMoney)
        assertType<Exact<typeof moneyTimesMoney, ValueSource<S1 | S2, MoneyType, 'optional'>>>()
        // @ts-expect-error an integer of the user has no sqrt
        expect(() => aMoney.sqrt()).toThrow(TypeError)
        const decimalExp = aDecimal.exp()
        assertType<Exact<typeof decimalExp, ValueSource<S1, DoubleType, 'required'>>>()
        const decimalRoundn = aDecimal.roundn(anInt)
        assertType<Exact<typeof decimalRoundn, ValueSource<S1, PriceType, 'required'>>>()
        const decimalPower = aStringDecimal.power(aDouble)
        assertType<Exact<typeof decimalPower, ValueSource<S1 | S2, DoubleType, 'optional'>>>()
        const decimalPlusDecimal = aDecimal.add(otherDecimal)
        assertType<Exact<typeof decimalPlusDecimal, ValueSource<S1 | S2, PriceType, 'optional'>>>()
        // @ts-expect-error a decimal of the user is not a string decimal
        aDecimal.add(aStringDecimal)
        // @ts-expect-error a decimal is not an int
        aStringDecimal.add(anInt)
        const ratioRoundn = aCustomDouble.roundn(anInt)
        assertType<Exact<typeof ratioRoundn, ValueSource<S1, RatioType, 'required'>>>()
        const ratioSqrt = aCustomDouble.sqrt()
        assertType<Exact<typeof ratioSqrt, ValueSource<S1, RatioType, 'required'>>>()
        expect(MoneyType.is(moneyTimesMoney)).toBe(true)
        expect(PriceType.is(decimalRoundn)).toBe(true)
    })

    test('texts-uuids-and-dates', () => {
        const concatenated = aString.concat(optionalString)
        assertType<Exact<typeof concatenated, ValueSource<S1 | S2, StringType, 'optional'>>>()
        const concatenatedIgnoringNull = optionalString.concatIgnoringNull(aString)
        assertType<Exact<typeof concatenatedIgnoringNull, ValueSource<S2 | S1, StringType, 'required'>>>()
        const stringLength = aString.length()
        assertType<Exact<typeof stringLength, ValueSource<S1, IntType, 'required'>>>()
        const substring = aString.substr(anInt, 2)
        assertType<Exact<typeof substring, ValueSource<S1, StringType, 'required'>>>()
        // @ts-expect-error a number is not a text
        aString.concat(anInt)
        // @ts-expect-error a bigint is not a position
        aString.substr(aBigint, 2)
        const replaced = aString.replaceAll('a', optionalString)
        assertType<Exact<typeof replaced, ValueSource<S1 | S2, StringType, 'optional'>>>()
        const replacedInsensitive = aString.replaceAllInsensitive(optionalString, 'x')
        assertType<Exact<typeof replacedInsensitive, ValueSource<S1 | S2, StringType, 'optional'>>>()
        const maybeFind: string | undefined = undefined as string | undefined
        const replacedIfValue = aString.replaceAllIfValue(maybeFind, 'x')
        assertType<Exact<typeof replacedIfValue, ValueSource<S1, StringType, 'required'>>>()
        const replacedInsensitiveIfValue = optionalString.replaceAllInsensitiveIfValue(maybeFind, aString)
        assertType<Exact<typeof replacedInsensitiveIfValue, ValueSource<S2 | S1, StringType, 'optional'>>>()
        // @ts-expect-error a number is not a text to look for
        aString.replaceAll(anInt, 'x')
        // @ts-expect-error a number is not a text to look for
        aString.replaceAllInsensitive(anInt, 'x')
        // @ts-expect-error a number is not a text to put in its place
        aString.replaceAllInsensitive('a', 1)
        const uuidText = aUuid.asString()
        assertType<Exact<typeof uuidText, ValueSource<S1, StringType, 'required'>>>()
        // @ts-expect-error a uuid is not a text
        aUuid.equals(aString)
        const year = aDate.getFullYear()
        assertType<Exact<typeof year, ValueSource<S1, IntType, 'optional'>>>()
        const time = aDateTime.getTime()
        assertType<Exact<typeof time, ValueSource<S1, IntType, 'required'>>>()
        // @ts-expect-error a date is not a date and time
        aDate.lessThan(aDateTime)
        expect(StringType.is(uuidText)).toBe(true)
        expect(UuidType.is(aUuid)).toBe(true)
        expect(LocalDateType.is(aDate)).toBe(true)
        expect(LocalDateTimeType.is(aDateTime)).toBe(true)
    })

    test('the-enumerations-and-the-other-types-of-the-user', () => {
        aStatus.equals('a')
        aStatus.in(['a', 'b'])
        // The NType is the type name, whatever the family: two data types of the same type name are one for TypeScript
        // (an error of the user)
        aStatus.equals(ownStatus)
        // @ts-expect-error an enumeration has no order
        expect(() => aStatus.lessThan('a')).toThrow(TypeError)
        expect(StatusType.is(aStatus)).toBe(true)
    })

    test('aggregated-arrays', () => {
        const anArray = conn.aggregateAsArray({ a: aDate })
        type SA = SourceOf<typeof anArray>
        type ArrayType = DataTypeOf<typeof anArray>
        // A value of the group: a value outside the row of a left join ('requiredOutsideRow')
        assertType<Exact<typeof anArray, ValueSource<SA, ArrayType, 'requiredOutsideRow'>>>()
        // An inline select of one value has no value when it gives no rows
        const optionalArray = conn.selectFrom(tFirst).selectOneColumn(anArray).forUseAsInlineQueryValue()
        type SO = SourceOf<typeof optionalArray>
        assertType<Exact<typeof optionalArray, ValueSource<SO, ArrayType, 'optional'>>>()
        const emptyForNoValue = optionalArray.useEmptyArrayForNoValue()
        assertType<Exact<typeof emptyForNoValue, ValueSource<SO, ArrayType, 'required'>>>()
        const asNullable = optionalArray.projectingOptionalValuesAsNullable()
        assertType<Exact<OptionalityOf<typeof asNullable>, 'optional'>>()
        // The rows: the optional values of each element left out, or projected as null
        const withEmptyArray = conn.selectFrom(tSecond).select({ dates: emptyForNoValue })
        assertType<Exact<Awaited<ReturnType<typeof withEmptyArray.executeSelectOne>>, { dates: { a?: Date }[] }>>()
        const withNullable = conn.selectFrom(tSecond).select({ dates: asNullable })
        assertType<Exact<Awaited<ReturnType<typeof withNullable.executeSelectOne>>, { dates?: { a: Date | null }[] }>>()
        expect(conn.selectFrom(tSecond).select({ dates: emptyForNoValue }).query()).toBe(
            "select ((select json_agg(json_build_object('a', a_date)) as result from first))::text as dates from second",
        )
    })

    test('another-source-for-a-value-source', () => {
        // A column of a select used as a view keeps its data type and its optionality, with the source of the view
        const asView = conn.selectFrom(tFirst).select({ anInt, aMoney: aMoney.asOptional() }).forUseInQueryAs('x')
        type SX = SourceOf<typeof asView.anInt>
        assertType<Exact<DataTypeOf<typeof asView.anInt>, IntType>>()
        assertType<Exact<OptionalityOf<typeof asView.anInt>, 'required'>>()
        assertType<Exact<DataTypeOf<typeof asView.aMoney>, MoneyType>>()
        assertType<Exact<OptionalityOf<typeof asView.aMoney>, 'optional'>>()
        assertType<Exact<SourceOf<typeof asView.aMoney>, SX>>()
        assertType<S1 extends SX ? false : true>()
        // An int position takes a number of another source, and not a text
        const doubleInput: ValueSource<S2, DoubleType, 'required'> = aDouble.valueWhenNull(0)
        const intEqualsDouble = anInt.equals(doubleInput)
        assertType<Exact<SourceOf<typeof intEqualsDouble>, S1 | S2>>()
        // @ts-expect-error a text is not what an int position accepts
        const intEqualsText = anInt.equals(aString)
        expect([intEqualsDouble, intEqualsText].length).toBe(2)
    })

    test('the-arguments-and-the-fragments-of-a-data-type', () => {
        // An int takes a number or an int value source; an optional money a money, null, undefined or a money value
        // source; the text that takes only a value, a text
        const ofValues = conn.intMoneyAndText(5, 5 as Money, 'x')
        assertType<Exact<DataTypeOf<typeof ofValues>, IntType>>()
        const ofValueSources = conn.intMoneyAndText(anInt, otherMoney, 'x')
        assertType<Exact<SourceOf<typeof ofValueSources>, S1 | S2>>()
        const withoutMoney = [conn.intMoneyAndText(anInt, null, 'x'), conn.intMoneyAndText(anInt, undefined, 'x')]
        // @ts-expect-error a text is not an int
        const textForInt = conn.intMoneyAndText('5', null, 'x')
        // @ts-expect-error a value source of another type name
        const otherForMoney = conn.intMoneyAndText(5, anOther, 'x')
        // @ts-expect-error an argument that takes only a value takes no value source
        const valueSourceForValue = conn.intMoneyAndText(5, null, aString)
        expect([ofValues, ofValueSources, ...withoutMoney, textForInt, otherForMoney, valueSourceForValue].length).toBe(7)
        expect(conn.selectFrom(tFirst).join(tSecond).on(anInt.equals(tSecond.anInt)).selectOneColumn(ofValueSources).query()).toBe(
            'select first.an_int + second.other_money + length($1) as result from first join second on first.an_int = second.an_int',
        )

        const fragmentOfOne = conn.fragmentWithType('int', 'optional').sql`${aString} + 1`
        assertType<Exact<typeof fragmentOfOne, ValueSource<S1, IntType, 'optional'>>>()
        expect(IntType.is(fragmentOfOne)).toBe(true)
    })

    test('a-value-that-may-not-be-a-value-source-is-narrowed-by-instanceof', () => {
        const anything: unknown = anInt
        // @ts-expect-error the type guard takes a value source
        IntType.is(anything)
        if (anything instanceof IntType) {
            assertType<Exact<typeof anything, IntType>>()
        }
        expect(anything instanceof IntType).toBe(true)
    })

    test('a-method-that-takes-a-data-type-takes-its-class-too', () => {
        class TProbe extends Table<DBConnection, 'TProbe'> {
            byClass = this.column('amount', MoneyType)
            builtInByClass = this.optionalColumn('id', IntType)
            builtInByName = this.optionalColumn('id', 'int')
            // @ts-expect-error a family has no type name
            family = this.column('id', IntegersType)
            constructor() {
                super('probe_table')
            }
        }
        const tProbe = new TProbe()
        assertType<Exact<SourceOf<typeof tProbe.byClass>, SourceOf<typeof tProbe.builtInByName>>>()
        assertType<Exact<DataTypeOf<typeof tProbe.byClass>, MoneyType>>()
        assertType<Exact<OptionalityOf<typeof tProbe.byClass>, 'required'>>()
        // A column: extractColumnsFrom takes it
        assertType<Exact<ReturnType<typeof extractColumnsFrom<TProbe>>['byClass'], typeof tProbe.byClass>>()
        assertType<Exact<typeof tProbe.builtInByClass, typeof tProbe.builtInByName>>()
        const moneyConst = conn.const(5 as Money, MoneyType)
        const intConst = conn.const(5, 'int')
        assertType<Exact<SourceOf<typeof moneyConst>, SourceOf<typeof intConst>>>()
        assertType<Exact<DataTypeOf<typeof moneyConst>, MoneyType>>()
        // @ts-expect-error the value of a constant is of the type of its data type
        conn.const(5, MoneyType)
        expect(MoneyType.is(moneyConst)).toBe(true)
    })

    test('a-union-of-type-names-gives-a-union-of-value-sources', () => {
        // The value at run time is of one of the names, so its type is the union of their value sources, not one value
        // source whose data type is the union
        const nameOf = (asInt: boolean): 'int' | 'string' => (asInt ? 'int' : 'string')
        const name = nameOf(true)
        class TProbe extends Table<DBConnection, 'TProbe'> {
            byUnion = this.column('id', name)
            byInt = this.column('id', 'int')
            byString = this.column('name', 'string')
            constructor() {
                super('probe_table')
            }
        }
        const tProbe = new TProbe()
        assertType<Exact<typeof tProbe.byUnion, typeof tProbe.byInt | typeof tProbe.byString>>()
        const constant = conn.const(1, name)
        const intConstant = conn.const(1, 'int')
        const stringConstant = conn.const('a', 'string')
        assertType<Exact<typeof constant, typeof intConstant | typeof stringConstant>>()
        const fragment = conn.fragmentWithType(name, 'required')
        const intFragment = conn.fragmentWithType('int', 'required')
        const stringFragment = conn.fragmentWithType('string', 'required')
        assertType<Exact<typeof fragment, typeof intFragment | typeof stringFragment>>()
        expect(IntType.is(constant)).toBe(true)
    })

    test('the-conversions-of-a-data-type-are-statics-with-the-parameters-of-a-type-adapter', () => {
        abstract class ConvertedIntType extends IntegersType<number, 'Converted'> {
            static override transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown {
                return next.transformValueFromDB(value, context)
            }
            static override transformProjection(sql: string, context: TypeAdapterProjectionContext, next: DefaultTypeAdapter): string {
                context.setRequestedType('bigint')
                return next.transformProjection(sql, context)
            }
        }
        assertType<
            Exact<typeof ConvertedIntType.transformValueToDB, (value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter) => unknown>
        >()
        assertType<
            Exact<
                typeof ConvertedIntType.transformPlaceholder,
                (placeholder: string, context: TypeAdapterPlaceholderContext, next: DefaultTypeAdapter) => string
            >
        >()
        // @ts-expect-error a placeholder is a text
        abstract class WrongConversionType extends IntegersType<number, 'Converted'> {
            static override transformPlaceholder(placeholder: string, context: TypeAdapterPlaceholderContext, next: DefaultTypeAdapter): number {
                return next.transformPlaceholder(placeholder, context).length
            }
        }
        expect(WrongConversionType.type).toBe('WrongConversionType')
    })

    test('each-family-adds-what-its-numbers-can-do-and-works-only-with-itself', () => {
        interface Cash {
            cash: true
        }
        abstract class CashType extends AdditiveType<Cash, 'Cash'> {
            static override readonly type = 'Cash'
        }
        abstract class ScaledType extends MultipliableType<number, 'Scaled'> {
            static override readonly type = 'Scaled'
        }
        abstract class QuantityType extends IntegersType<number, 'Quantity'> {
            static override readonly type = 'Quantity'
        }
        abstract class UnitPriceType extends DecimalsType<string, 'UnitPrice'> {
            static override readonly type = 'UnitPrice'
        }
        abstract class ShareType extends DivisibleType<number, 'Share'> {
            static override readonly type = 'Share'
        }
        abstract class FractionType extends RealsType<number, 'Fraction'> {
            static override readonly type = 'Fraction'
        }
        abstract class TagType extends EqualableType<string, 'Tag'> {
            static override readonly type = 'Tag'
        }
        abstract class VersionType extends ComparableType<string, 'Version'> {
            static override readonly type = 'Version'
        }
        class TFamilies extends Table<DBConnection, 'TFamilies'> {
            cash = this.column('cash', CashType)
            scaled = this.column('scaled', ScaledType)
            quantity = this.column('quantity', QuantityType)
            price = this.column('unit_price', UnitPriceType)
            share = this.column('share', ShareType)
            fraction = this.column('fraction', FractionType)
            tag = this.column('tag', TagType)
            version = this.column('version', VersionType)
            // @ts-expect-error a family has no type name of its own
            family = this.column('family', AdditiveType)
            constructor() {
                super('families')
            }
        }
        const families = new TFamilies()
        // The type name is part of the data type: a value source of the same family and another type name isn't one
        abstract class OtherCashType extends AdditiveType<Cash, 'OtherCash'> {
            static override readonly type = 'OtherCash'
        }
        abstract class OtherQuantityType extends IntegersType<number, 'OtherQuantity'> {
            static override readonly type = 'OtherQuantity'
        }
        type SF = SourceOf<typeof families.cash>
        const sameCash: ValueSource<SF, CashType, 'required'> = families.cash
        // @ts-expect-error another type name
        const otherCash: ValueSource<SF, OtherCashType, 'required'> = families.cash
        const sameQuantity: ValueSource<SF, QuantityType, 'required'> = families.quantity
        // @ts-expect-error another type name
        const otherQuantity: ValueSource<SF, OtherQuantityType, 'required'> = families.quantity
        expect([sameCash, otherCash, sameQuantity, otherQuantity].length).toBe(4)
        assertType<Exact<DataTypeOf<typeof families.cash>, CashType>>()

        const cashSum = families.cash.add(families.cash)
        assertType<Exact<DataTypeOf<typeof cashSum>, CashType>>()
        families.cash.modulo(families.cash)
        // @ts-expect-error an additive number is not multiplied
        expect(() => families.cash.multiply(families.cash)).toThrow(TypeError)
        // @ts-expect-error nor rounded: its operations don't add digits
        expect(() => families.cash.round()).toThrow(TypeError)
        // @ts-expect-error a data type of the user works only with itself
        families.cash.add(families.scaled)
        families.scaled.multiply(families.scaled)
        // @ts-expect-error a multipliable number is not divided
        expect(() => families.scaled.divide(families.scaled)).toThrow(TypeError)
        families.quantity.multiply(families.quantity)
        // @ts-expect-error an integer is not divided
        expect(() => families.quantity.divide(families.quantity)).toThrow(TypeError)
        // @ts-expect-error nor rounded
        expect(() => families.quantity.round()).toThrow(TypeError)
        const priceRounded = families.price.roundn(2)
        assertType<Exact<DataTypeOf<typeof priceRounded>, UnitPriceType>>()
        const priceCeil = families.price.ceil()
        assertType<Exact<DataTypeOf<typeof priceCeil>, UnitPriceType>>()
        const priceRoot = families.price.sqrt()
        assertType<Exact<DataTypeOf<typeof priceRoot>, DoubleType>>()
        // @ts-expect-error an exact decimal is not divided
        expect(() => families.price.divide(families.price)).toThrow(TypeError)
        families.share.divide(families.share)
        // @ts-expect-error a divisible number has no floating point functions
        expect(() => families.share.sqrt()).toThrow(TypeError)
        const fractionRoot = families.fraction.sqrt()
        assertType<Exact<DataTypeOf<typeof fractionRoot>, FractionType>>()
        families.fraction.divide(families.fraction).floor()
        // @ts-expect-error a bigint is not rounded
        expect(() => anInt.asBigint().round()).toThrow(TypeError)
        families.tag.equals('a')
        // @ts-expect-error a value compared for equality has no order
        expect(() => families.tag.lessThan('a')).toThrow(TypeError)
        families.version.lessThan('1.0')
        // The sum of a number of the user is of its data type; what isn't a number is not summed
        const cashTotal = conn.sum(families.cash)
        assertType<Exact<DataTypeOf<typeof cashTotal>, CashType>>()
        assertType<Exact<OptionalityOf<typeof cashTotal>, 'optional'>>()
        const fractionAverage = conn.average(families.fraction)
        assertType<Exact<DataTypeOf<typeof fractionAverage>, DoubleType>>()
        // @ts-expect-error a value compared for equality is not summed
        conn.sum(families.tag)
        // @ts-expect-error nor a value with an order
        conn.sum(families.version)
        expect(CashType.is(cashTotal)).toBe(true)
    })

    test('a-method-of-a-data-type-of-the-user-takes-the-value-source-itself', () => {
        // Inside the class, `this` is the value source the method is called on: it is an operand of its own data type
        abstract class StockType extends IntegersType<number, 'Stock'> {
            static override readonly type = 'Stock'
            atLeastItself() {
                return this.minValue(this)
            }
            doubled() {
                return this.add(this)
            }
            squared() {
                return this.multiply(this)
            }
            sameAsItself() {
                return this.equals(this)
            }
            betweenItself() {
                return this.between(this, this)
            }
            orItself() {
                return this.valueWhenNull(this)
            }
            plusADouble() {
                // @ts-expect-error a data type of the user works only with itself, also inside its class
                return this.add(this.const(1.5, 'double'))
            }
        }
        abstract class GaugeType extends RealsType<number, 'Gauge'> {
            static override readonly type = 'Gauge'
            halved() {
                return this.divide(this.add(this))
            }
            plusAnInt() {
                // @ts-expect-error nor an int
                return this.add(this.const(1, 'int'))
            }
        }
        class TStock extends Table<DBConnection, 'TStock'> {
            stock = this.column('stock', StockType)
            reserved = this.optionalColumn('reserved', StockType)
            gauge = this.column('gauge', GaugeType)
            constructor() {
                super('stock')
            }
        }
        const tStock = new TStock()
        type SS = SourceOf<typeof tStock.stock>
        const atLeastItself = tStock.stock.atLeastItself()
        assertType<Exact<typeof atLeastItself, ValueSource<SS, StockType, 'required'>>>()
        const doubled = tStock.reserved.doubled()
        assertType<Exact<typeof doubled, ValueSource<SS, StockType, 'optional'>>>()
        const squared = tStock.stock.squared()
        assertType<Exact<typeof squared, ValueSource<SS, StockType, 'required'>>>()
        const sameAsItself = tStock.reserved.sameAsItself()
        assertType<Exact<typeof sameAsItself, ValueSource<SS, BooleanType, 'optional'>>>()
        const betweenItself = tStock.stock.betweenItself()
        assertType<Exact<typeof betweenItself, ValueSource<SS, BooleanType, 'required'>>>()
        const orItself = tStock.reserved.orItself()
        assertType<Exact<typeof orItself, ValueSource<SS, StockType, 'optional'>>>()
        const halved = tStock.gauge.halved()
        assertType<Exact<typeof halved, ValueSource<SS, GaugeType, 'required'>>>()
        // Outside the class the receiver is still the only value source of its type it takes besides another of its data type
        // @ts-expect-error a value source of another table is not the receiver nor of its data type
        tStock.stock.minValue(tFirst.anInt)
    })

    test('a-dynamic-condition-gives-each-column-the-filter-of-its-data-type', () => {
        abstract class RefType extends UuidsType<string, 'Ref'> {
            static override readonly type = 'Ref'
        }
        abstract class TagType extends EqualableType<string, 'Tag'> {
            static override readonly type = 'Tag'
        }
        abstract class VersionType extends ComparableType<string, 'Version'> {
            static override readonly type = 'Version'
        }
        type ProbeFilter = DynamicCondition<{ id: 'int'; total: MoneyType; tag: TagType; ref: RefType; nested: { version: VersionType } }>
        assertType<Exact<NonNullable<ProbeFilter['id']>, FilterOf<IntType>>>()
        assertType<Exact<NonNullable<ProbeFilter['total']>, FilterOf<ComparableType<Money, string>>>>()
        assertType<Exact<NonNullable<ProbeFilter['tag']>, FilterOf<EqualableType<string, string>>>>()
        assertType<Exact<NonNullable<ProbeFilter['ref']>, FilterOf<UuidsType<string, string>>>>()
        assertType<Exact<NonNullable<NonNullable<ProbeFilter['nested']>['version']>, FilterOf<ComparableType<string, string>>>>()
        // @ts-expect-error a tuple of version 1 is not a column of a definition
        type ProbeFilterWithTuple = DynamicCondition<{ total: ['customInt', Money] }>
        type ProbeFilterOfVersion1 = DynamicConditionOfVersion1<{
            total: ['customInt', Money]
            state: ['enum', Status]
            nested: { at: ['customLocalDate', Date] }
        }>
        assertType<Exact<NonNullable<ProbeFilterOfVersion1['total']>, FilterOf<ComparableType<Money, string>>>>()
        assertType<Exact<NonNullable<ProbeFilterOfVersion1['state']>, FilterOf<EqualableType<Status, string>>>>()
        assertType<Exact<NonNullable<NonNullable<ProbeFilterOfVersion1['nested']>['at']>, FilterOf<ComparableType<Date, string>>>>()
        type ProbeModelFilter = DynamicConditionForModel<{ total: Money; state: Status }>
        assertType<Exact<NonNullable<ProbeModelFilter['total']>, FilterOf<ComparableType<Money, string>>>>()
        assertType<Exact<NonNullable<ProbeModelFilter['state']>, FilterOf<EqualableType<Status, string>>>>()
        const filter: ProbeFilter = { total: { greaterThan: 1 as Money }, nested: { version: { lessThan: '2' } } }
        const withTuple: ProbeFilterWithTuple = {}
        expect([filter, withTuple].length).toBe(2)
    })

    test('an-optionality-of-type-any-gives-the-optionality-it-means', () => {
        // A value source typed any reaches the optionality as any: an operation with it is optional, whichever operand
        // it is, as a value of an unknown optionality can be null
        assertType<Exact<CombinedOptionality<any, 'required'>, 'optional'>>()
        assertType<Exact<CombinedOptionality<'required', any>, 'optional'>>()
        assertType<Exact<CombinedOptionality<any, any>, 'optional'>>()
        const anyText: ValueSource<S1, StringType, any> = aString
        const anyConcatRequired = anyText.concatIgnoringNull(aString)
        assertType<Exact<OptionalityOf<typeof anyConcatRequired>, 'optional'>>()
        const requiredConcatAny = aString.concatIgnoringNull(anyText)
        assertType<Exact<OptionalityOf<typeof requiredConcatAny>, 'optional'>>()
        // The two queries of a compound select agree on a column of an unknown optionality, whatever the other one is
        conn.selectFrom(tFirst)
            .select({ text: anyText })
            .union(conn.selectFrom(tSecond).select({ text: optionalString }))
        conn.selectFrom(tSecond)
            .select({ text: optionalString })
            .union(conn.selectFrom(tFirst).select({ text: anyText }))
        // The other optionalities are not taken as any
        assertType<Exact<CombinedOptionality<'required', 'required'>, 'required'>>()
        assertType<Exact<CombinedOptionality<'requiredInOptionalObject', 'required'>, 'requiredInOptionalObject'>>()
        const optionalConcatRequired = optionalString.concatIgnoringNull(aString)
        assertType<Exact<OptionalityOf<typeof optionalConcatRequired>, 'required'>>()
        // A required column of a compound select is required in both queries
        conn.selectFrom(tFirst)
            .select({ text: aString })
            // @ts-expect-error an optional column where the other query has a required one
            .union(conn.selectFrom(tSecond).select({ text: optionalString }))
        const requiredCompound = conn
            .selectFrom(tFirst)
            .select({ text: aString })
            .union(conn.selectFrom(tFirst).select({ text: aString }))
            .forUseInQueryAs('c')
        assertType<Exact<OptionalityOf<typeof requiredCompound.text>, 'required'>>()
        expect(conn.selectFrom(requiredCompound).select({ text: requiredCompound.text }).query()).toBe(
            'with c as (select a_string as text from first union select a_string as text from first) select text as text from c',
        )
    })
})
