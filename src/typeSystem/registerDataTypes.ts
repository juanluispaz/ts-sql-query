import { registerDataTypeNamed, registerDataTypeOfPatternName, registerInternalDataType } from './dataTypeRegistry.js'
import { BooleanConditionType, BooleanType } from './logical.js'
import { DoubleType, IntType } from './number.js'
import { BigintType } from './bigint.js'
import { DnumDecimalType, StringDecimalType } from './decimals.js'
import { StringType } from './strings.js'
import { UuidType } from './uuids.js'
import { LocalDateTimeType, LocalDateType, LocalTimeType } from './localDates.js'
import { PlainDateTimeType, PlainDateType, PlainTimeType } from './plainDates.js'
import { PlainMonthDayType, PlainYearMonthType } from './plainYearMonths.js'
import { DurationType } from './durations.js'
import { InstantType } from './instants.js'
import { ZonedDateTimeType } from './zonedDateTimes.js'
import { ScaledBigIntType } from './scaledBigInts.js'

// The only module of the library with side effects (README.md, "The registry"): don't add another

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
