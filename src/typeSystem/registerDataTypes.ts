import { __registerDataType, __registerDataTypeOfPatternName, __registerInternalDataType } from './dataTypeRegistry.js'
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

__registerDataType('boolean', BooleanType)
// The boolean of a condition (only for the run time): what the comparisons give
__registerInternalDataType('condition', BooleanConditionType)
__registerDataType('int', IntType)
__registerDataType('bigint', BigintType)
__registerDataType('double', DoubleType)
__registerDataType('stringDecimal', StringDecimalType)
__registerDataType('dnumDecimal', DnumDecimalType)
__registerDataType('string', StringType)
__registerDataType('uuid', UuidType)
__registerDataType('localDate', LocalDateType)
__registerDataType('localTime', LocalTimeType)
__registerDataType('localDateTime', LocalDateTimeType)
__registerDataType('plainDate', PlainDateType)
__registerDataType('plainTime', PlainTimeType)
__registerDataType('plainDateTime', PlainDateTimeType)
__registerDataType('plainYearMonth', PlainYearMonthType)
__registerDataType('plainMonthDay', PlainMonthDayType)
__registerDataType('duration', DurationType)
__registerDataType('instant', InstantType)
__registerDataType('zonedDateTime', ZonedDateTimeType)
// The scaled bigints of every scale, by the name of their data type: 'ScaledBigInt<2>' is ScaledBigIntType.of(2), made
// once for each scale when it is first asked for (ScaledBigIntType.of)
__registerDataTypeOfPatternName((name: string) => {
    const match = /^ScaledBigInt<(0|[1-9][0-9]*)>$/.exec(name)
    if (!match) {
        return undefined
    }
    const scale = Number(match[1])
    return Number.isSafeInteger(scale) ? ScaledBigIntType.of<number>(scale) : undefined
})
