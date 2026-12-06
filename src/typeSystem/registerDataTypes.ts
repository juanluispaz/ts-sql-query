import { registerDataTypeNamed, registerDataTypeOfPatternName, registerInternalDataType } from './dataTypeRegistry.js'
import { registerFamilyClasses } from './familyQuestions.js'
import { BooleanConditionType, BooleanType } from './logical.js'
import { DoubleType, IntType } from './number.js'
import { IntegersType, RealsType } from './numeric.js'
import { BigintType } from './bigint.js'
import { DecimalsType, DnumDecimalsType, DnumDecimalType, StringDecimalType } from './decimals.js'
import { StringType } from './strings.js'
import { UuidsType, UuidType } from './uuids.js'
import { UuidTextType } from './uuidText.js'
import { LocalDatesType, LocalDateTimesType, LocalDateTimeType, LocalDateType, LocalTimesType, LocalTimeType } from './localDates.js'
import { PlainDatesType, PlainDateTimesType, PlainDateTimeType, PlainDateType, PlainTimesType, PlainTimeType } from './plainDates.js'
import { PlainMonthDaysType, PlainMonthDayType, PlainYearMonthsType, PlainYearMonthType } from './plainYearMonths.js'
import { DurationsType, DurationType } from './durations.js'
import { InstantsType, InstantType } from './instants.js'
import { ZonedDateTimesType, ZonedDateTimeType } from './zonedDateTimes.js'
import { ScaledBigIntsType, ScaledBigIntType } from './scaledBigInts.js'
import { AggregatedArraysType } from './aggregatedArrays.js'
import { EnumType } from './enum.js'

// The only module of the library with side effects (README.md, "The registry"): don't add another

registerFamilyClasses({
    boolean: BooleanType,
    int: IntType,
    integers: IntegersType,
    double: DoubleType,
    reals: RealsType,
    decimals: DecimalsType,
    scaledBigInts: ScaledBigIntsType,
    enum: EnumType,
    dnumDecimals: DnumDecimalsType,
    string: StringType,
    uuids: UuidsType,
    localDates: LocalDatesType,
    localTimes: LocalTimesType,
    localDateTimes: LocalDateTimesType,
    plainDates: PlainDatesType,
    plainTimes: PlainTimesType,
    plainDateTimes: PlainDateTimesType,
    plainYearMonths: PlainYearMonthsType,
    plainMonthDays: PlainMonthDaysType,
    durations: DurationsType,
    instants: InstantsType,
    zonedDateTimes: ZonedDateTimesType,
    aggregatedArrays: AggregatedArraysType,
    booleanConditions: BooleanConditionType,
    uuidTexts: UuidTextType,
})

registerDataTypeNamed('boolean', BooleanType)
// The boolean of a condition (only for the run time): what the comparisons give
registerInternalDataType('condition', BooleanConditionType)
registerDataTypeNamed('int', IntType)
registerDataTypeNamed('bigint', BigintType)
registerDataTypeNamed('double', DoubleType)
registerDataTypeNamed('stringDecimal', StringDecimalType)
registerDataTypeNamed('dnumDecimal', DnumDecimalType)
registerDataTypeNamed('string', StringType)
registerDataTypeNamed('uuid', UuidType)
registerDataTypeNamed('localDate', LocalDateType)
registerDataTypeNamed('localTime', LocalTimeType)
registerDataTypeNamed('localDateTime', LocalDateTimeType)
registerDataTypeNamed('plainDate', PlainDateType)
registerDataTypeNamed('plainTime', PlainTimeType)
registerDataTypeNamed('plainDateTime', PlainDateTimeType)
registerDataTypeNamed('plainYearMonth', PlainYearMonthType)
registerDataTypeNamed('plainMonthDay', PlainMonthDayType)
registerDataTypeNamed('duration', DurationType)
registerDataTypeNamed('instant', InstantType)
registerDataTypeNamed('zonedDateTime', ZonedDateTimeType)
// The scaled bigints of every scale, by the name of their data type: 'ScaledBigInt<2>' is ScaledBigIntType.of(2), made
// once for each scale when it is first asked for (ScaledBigIntType.of)
registerDataTypeOfPatternName((name: string) => {
    const match = /^ScaledBigInt<(0|[1-9][0-9]*)>$/.exec(name)
    if (!match) {
        return undefined
    }
    const scale = Number(match[1])
    return Number.isSafeInteger(scale) ? ScaledBigIntType.of<number>(scale) : undefined
})
