// Compile-time negative tests for the data types a family makes with `of` on the sqlserver dialect: a type for a specific
// use, of its type name and what its family needs (the values of an enumeration, the scale of a scaled bigint); a data
// type (IntType, ScaledBigIntType of a scale) has no `of` of a family. These never execute any SQL: `validate:tests`
// (tsc) rejects each `@ts-expect-error` line.

import { test, expect } from '../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../lib/assertType.js'
import { DBConnection } from '../domain/connection.js'
import {
    AdditiveType, ArithmeticType, BigintType, BooleanType, ComparableType, DecimalsType, DivisibleType, DnumDecimalsType, DnumDecimalType, DoubleType,
    DurationsType, DurationType, EnumType, EqualableType, InstantsType, InstantType, IntegersType, IntType, LocalDatesType, LocalDateTimesType,
    LocalDateType, LocalTimesType, MultipliableType, PlainDatesType, PlainDateTimesType, PlainDateType, PlainMonthDaysType, PlainMonthDayType,
    PlainTimesType, PlainYearMonthsType, PlainYearMonthType, RealsType, ScaledBigIntsType, ScaledBigIntType, StringDecimalType, StringType, UuidsType,
    UuidType, ZonedDateTimesType, ZonedDateTimeType, type Dnum, type EnumTypeClass, type ScaledBigInt, type ScaledBigIntTypeClass, Table,
    type DataTypeOf, type DataTypeOfClass,
} from '#ts-sql-query'

type Activity = 'coding' | 'review' | 'meeting'
type Units = number & { readonly __units: unique symbol }
type Price = ScaledBigInt<2> & { readonly __price: unique symbol }

const tWorklog = new class TWorklog extends Table<DBConnection, 'TWorklog'> {
    id       = this.primaryKey('id', 'int')
    // Rule: the values of an enumeration give its type.
    activity = this.column('activity', EnumType.of('WorklogActivity', ['coding', 'review', 'meeting']))
    // Rule: null says, explicitly, that any value goes; the type is the one given.
    anyActivity = this.optionalColumn('activity', EnumType.of<Activity, 'AnyActivity'>('AnyActivity', null))
    minutes  = this.optionalColumn('minutes', IntegersType.of<Units, 'Units'>('Units'))
    price    = this.optionalColumn('billed_amount', ScaledBigIntsType.of<Price, 'Price'>('Price', 2))
    constructor() { super('issue_worklog') }
}()
const activityValue = tWorklog.activity.equals('review')
// @ts-expect-error a value that isn't one of the values of the enumeration
const otherActivity = tWorklog.activity.equals('sleeping')
const anyActivityValue = tWorklog.anyActivity.equals('meeting')
const unitsValue = tWorklog.minutes.equals(5 as Units)
// @ts-expect-error a plain number isn't a Units
const plainNumber = tWorklog.minutes.equals(5)

// Rule: the of of each family gives the data type of that family, of the type and the type name given.
type Code = string & { readonly __code: unique symbol }
type Amount = Dnum & { readonly __amount: unique symbol }
const equalableOf = EqualableType.of<Code, 'Code'>('Code')
assertType<Exact<typeof equalableOf, DataTypeOfClass<EqualableType<Code, 'Code'>>>>()
const comparableOf = ComparableType.of<Code, 'Code'>('Code')
assertType<Exact<typeof comparableOf, DataTypeOfClass<ComparableType<Code, 'Code'>>>>()
const arithmeticOf = ArithmeticType.of<Units, 'Units'>('Units')
assertType<Exact<typeof arithmeticOf, DataTypeOfClass<ArithmeticType<Units, 'Units'>>>>()
const additiveOf = AdditiveType.of<Units, 'Units'>('Units')
assertType<Exact<typeof additiveOf, DataTypeOfClass<AdditiveType<Units, 'Units'>>>>()
const multipliableOf = MultipliableType.of<Units, 'Units'>('Units')
assertType<Exact<typeof multipliableOf, DataTypeOfClass<MultipliableType<Units, 'Units'>>>>()
const integersOf = IntegersType.of<Units, 'Units'>('Units')
assertType<Exact<typeof integersOf, DataTypeOfClass<IntegersType<Units, 'Units'>>>>()
const divisibleOf = DivisibleType.of<Units, 'Units'>('Units')
assertType<Exact<typeof divisibleOf, DataTypeOfClass<DivisibleType<Units, 'Units'>>>>()
const realsOf = RealsType.of<Units, 'Units'>('Units')
assertType<Exact<typeof realsOf, DataTypeOfClass<RealsType<Units, 'Units'>>>>()
const decimalsOf = DecimalsType.of<Code, 'Code'>('Code')
assertType<Exact<typeof decimalsOf, DataTypeOfClass<DecimalsType<Code, 'Code'>>>>()
const dnumDecimalsOf = DnumDecimalsType.of<Amount, 'Amount'>('Amount')
assertType<Exact<typeof dnumDecimalsOf, DataTypeOfClass<DnumDecimalsType<Amount, 'Amount'>>>>()
const scaledBigIntsOf = ScaledBigIntsType.of<Price, 'Price'>('Price', 2)
assertType<Exact<typeof scaledBigIntsOf, DataTypeOfClass<ScaledBigIntsType<Price, 'Price'>>>>()
const uuidsOf = UuidsType.of<Code, 'Code'>('Code')
assertType<Exact<typeof uuidsOf, DataTypeOfClass<UuidsType<Code, 'Code'>>>>()
const localDatesOf = LocalDatesType.of<Date, 'Day'>('Day')
assertType<Exact<typeof localDatesOf, DataTypeOfClass<LocalDatesType<Date, 'Day'>>>>()
const localTimesOf = LocalTimesType.of<Date, 'Day'>('Day')
assertType<Exact<typeof localTimesOf, DataTypeOfClass<LocalTimesType<Date, 'Day'>>>>()
const localDateTimesOf = LocalDateTimesType.of<Date, 'Day'>('Day')
assertType<Exact<typeof localDateTimesOf, DataTypeOfClass<LocalDateTimesType<Date, 'Day'>>>>()
const plainDatesOf = PlainDatesType.of<Code, 'Code'>('Code')
assertType<Exact<typeof plainDatesOf, DataTypeOfClass<PlainDatesType<Code, 'Code'>>>>()
const plainTimesOf = PlainTimesType.of<Code, 'Code'>('Code')
assertType<Exact<typeof plainTimesOf, DataTypeOfClass<PlainTimesType<Code, 'Code'>>>>()
const plainDateTimesOf = PlainDateTimesType.of<Code, 'Code'>('Code')
assertType<Exact<typeof plainDateTimesOf, DataTypeOfClass<PlainDateTimesType<Code, 'Code'>>>>()
const plainYearMonthsOf = PlainYearMonthsType.of<Code, 'Code'>('Code')
assertType<Exact<typeof plainYearMonthsOf, DataTypeOfClass<PlainYearMonthsType<Code, 'Code'>>>>()
const plainMonthDaysOf = PlainMonthDaysType.of<Code, 'Code'>('Code')
assertType<Exact<typeof plainMonthDaysOf, DataTypeOfClass<PlainMonthDaysType<Code, 'Code'>>>>()
const durationsOf = DurationsType.of<Code, 'Code'>('Code')
assertType<Exact<typeof durationsOf, DataTypeOfClass<DurationsType<Code, 'Code'>>>>()
const instantsOf = InstantsType.of<Code, 'Code'>('Code')
assertType<Exact<typeof instantsOf, DataTypeOfClass<InstantsType<Code, 'Code'>>>>()
const zonedDateTimesOf = ZonedDateTimesType.of<Code, 'Code'>('Code')
assertType<Exact<typeof zonedDateTimesOf, DataTypeOfClass<ZonedDateTimesType<Code, 'Code'>>>>()
const enumOf = EnumType.of('Mood', ['calm', 'busy'])
assertType<Exact<typeof enumOf, EnumTypeClass<'calm' | 'busy', 'Mood'>>>()
const scaleOf = ScaledBigIntType.of(2)
assertType<Exact<typeof scaleOf, ScaledBigIntTypeClass<2>>>()

// Rule: a class of yours extends its family and is the data type of its columns.
abstract class CodeType extends EqualableType<Code, 'Code'> { static override readonly type = 'Code' }
abstract class AmountType extends DnumDecimalsType<Amount, 'Amount'> { static override readonly type = 'Amount' }
abstract class PriceType extends ScaledBigIntsType<Price, 'Price'> { static override readonly type = 'Price'; static override readonly sqlDataType = { family: 'exact numeric', scale: 2 } as const }
abstract class UnitsType extends IntegersType<Units, 'Units'> { static override readonly type = 'Units' }
abstract class MoodType extends EnumType<'calm' | 'busy', 'Mood'> { static override readonly type = 'Mood'; static override readonly values = ['calm', 'busy'] as const }
const tOwnTypes = new class TOwnTypes extends Table<DBConnection, 'TOwnTypes'> {
    code   = this.column('code', CodeType)
    amount = this.column('amount', AmountType)
    price  = this.column('price', PriceType)
    units  = this.column('units', UnitsType)
    mood   = this.column('mood', MoodType)
    constructor() { super('own_types') }
}()
assertType<Exact<DataTypeOf<typeof tOwnTypes.code>, CodeType>>()
assertType<Exact<DataTypeOf<typeof tOwnTypes.amount>, AmountType>>()
assertType<Exact<DataTypeOf<typeof tOwnTypes.price>, PriceType>>()
assertType<Exact<DataTypeOf<typeof tOwnTypes.units>, UnitsType>>()
assertType<Exact<DataTypeOf<typeof tOwnTypes.mood>, MoodType>>()

// Rule: the values of an enumeration are required: null for any value, never left out (functions never called).
// @ts-expect-error the values are left out
const withoutValues = () => EnumType.of<Activity, 'Activity'>('Activity')
// @ts-expect-error undefined isn't null: it doesn't say that any value goes
const undefinedValues = () => EnumType.of<Activity, 'Activity'>('Activity', undefined)
// @ts-expect-error a value of the list that isn't of the type given
const valueOutside = () => EnumType.of<Activity, 'Activity'>('Activity', ['coding', 'sleeping'])
// The values of the class made can be read
const valuesOfTheEnum = EnumType.of('WorklogActivity', ['coding', 'review', 'meeting']).values
assertType<Exact<typeof valuesOfTheEnum, readonly ('coding' | 'review' | 'meeting')[] | null>>()

// Rule: a family without options takes only its type name; a scaled bigint takes its scale (functions never called).
// @ts-expect-error an integer has no options
const integerWithOption = () => IntegersType.of<Units, 'Units'>('Units', 2)
// @ts-expect-error a scaled bigint of yours says its scale
const scaledWithoutScale = () => ScaledBigIntsType.of<Price, 'Price'>('Price')

// Rule: a data type has no of of a family (functions never called).
// @ts-expect-error IntType is a data type, not a family
const ofOfInt = () => IntType.of('Units')
// @ts-expect-error StringType is a data type, not a family
const ofOfString = () => StringType.of('Code')
// @ts-expect-error the of of the scaled bigint of a scale takes only its scale
const ofOfScaled = () => ScaledBigIntType.of('Price', 2)
const ofScale = ScaledBigIntType.of(2)
// @ts-expect-error a decimal of the library is a data type
const ofOfStringDecimal = () => StringDecimalType.of('Code')
// @ts-expect-error a dnum decimal of the library is a data type
const ofOfDnumDecimal = () => DnumDecimalType.of('Code')
// @ts-expect-error BooleanType is a data type
const ofOfBoolean = () => BooleanType.of('B')
// @ts-expect-error DoubleType is a data type
const ofOfDouble = () => DoubleType.of('D')
// @ts-expect-error BigintType is a data type
const ofOfBigint = () => BigintType.of('I')
// @ts-expect-error UuidType is a data type
const ofOfUuid = () => UuidType.of('U')
// @ts-expect-error LocalDateType is a data type
const ofOfLocalDate = () => LocalDateType.of('L')
// @ts-expect-error PlainDateType is a data type
const ofOfPlainDate = () => PlainDateType.of('P')
// @ts-expect-error PlainYearMonthType is a data type
const ofOfPlainYearMonth = () => PlainYearMonthType.of('Y')
// @ts-expect-error PlainMonthDayType is a data type
const ofOfPlainMonthDay = () => PlainMonthDayType.of('M')
// @ts-expect-error DurationType is a data type
const ofOfDuration = () => DurationType.of('D')
// @ts-expect-error InstantType is a data type
const ofOfInstant = () => InstantType.of('I')
// @ts-expect-error ZonedDateTimeType is a data type
const ofOfZonedDateTime = () => ZonedDateTimeType.of('Z')
// A class of yours that extends a data type of the library inherits that it has no of
abstract class OwnIntType extends IntType {}
// @ts-expect-error OwnIntType extends IntType, a data type
const ofOfOwnInt = () => OwnIntType.of('Units')

// Rule: a dnum decimal of yours is a Dnum; a scaled bigint of yours says its scale, also without the types given; a family without options takes none (functions never called).
// @ts-expect-error a string isn't a Dnum
const dnumOfString = () => DnumDecimalsType.of<string, 'Code'>('Code')
// @ts-expect-error the scale is left out
const scaledWithoutScaleInferred = () => ScaledBigIntsType.of('Price')
// @ts-expect-error a dnum decimal has no options
const dnumWithOption = () => DnumDecimalsType.of('Amount', 2)

// Rule: the data type of a column is one whose value can be null; a condition ignored without a value (of
// equalsIfValue) isn't one (functions never called).
const minutesIfValue = tWorklog.minutes.equalsIfValue(5 as Units)
declare const IfConditionType: DataTypeOfClass<DataTypeOf<typeof minutesIfValue>>
const conditionAsColumn = () => new class TCondition extends Table<DBConnection, 'TCondition'> {
    // @ts-expect-error a condition isn't the data type of a column
    flag = this.column('flag', IfConditionType)
    // @ts-expect-error nor of an optional column
    optionalFlag = this.optionalColumn('optional_flag', IfConditionType)
    constructor() { super('condition') }
}()

test('compile-time-only', () => {
    void [activityValue, otherActivity, anyActivityValue, unitsValue, plainNumber, withoutValues, undefinedValues, valueOutside, integerWithOption, scaledWithoutScale, ofOfInt, ofOfString, ofOfScaled, ofScale, ofOfStringDecimal, ofOfDnumDecimal, ofOfBoolean, ofOfDouble, ofOfBigint, ofOfUuid, ofOfLocalDate, ofOfPlainDate, ofOfPlainYearMonth, ofOfPlainMonthDay, ofOfDuration, ofOfInstant, ofOfZonedDateTime, ofOfOwnInt, dnumOfString, scaledWithoutScaleInferred, dnumWithOption, conditionAsColumn]
    expect(true).toBe(true)
})
