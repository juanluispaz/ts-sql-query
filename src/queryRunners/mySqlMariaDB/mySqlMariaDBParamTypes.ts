import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import { exactDecimalDigitsOf, rejectExactDecimalParam } from '../../values/exactDecimalParams.js'
import { temporalFieldsOf, typeSqlDataTypeOf } from '../../typeSystem/sqlFamilyQuestions.js'
import { utcDateText, utcTimeText } from '../../values/utcDateTimeText.js'
import { plainTemporalText } from '../plainTemporalValues.js'
import { instantUtcDateTime } from '../../values/temporal/instantValues.js'
import type { QueryContext } from '../QueryContext.js'
import { isUnconvertedValueOfUser, paramsReadByTheDriver } from '../queryRunnerParams.js'
import { isPlainObject } from '../../objects/plainObjects.js'

/**
 * The placeholder of a parameter on MySQL and MariaDB, for every query runner of them. An exact number sent as its
 * text (a stringDecimal, a decimal of the user) is sent as text, and the database computes with a text in double precision, and compares it in double precision in an `in` or
 * a `between`: it is cast to a decimal with the digits of the value, except as the value of a column, whose type it
 * takes. A value beyond the widest decimal of the database (65 digits, 30 of them decimals) is rejected: the cast
 * would give 999…9 without an error, and without it the database would compute in double precision; no column can
 * hold it. Call it before adding the parameter at that index.
 */
export function mySqlMariaDBPlaceholder(
    placeholder: string,
    context: QueryContext,
    index: number,
    value: unknown,
    requestedType: DataTypeClass | undefined,
): string {
    if (typeSqlDataTypeOf(requestedType)?.family !== 'exact numeric') {
        return placeholder
    }
    const digits = exactDecimalDigitsOf(value)
    if (!digits) {
        return placeholder
    }
    if (digits.precision > 65 || digits.scale > 30) {
        rejectExactDecimalParam(value, requestedType?.type ?? '', index, 'decimal(65, 30)')
    }
    if (context.getParam(index)?.isValueForColumn === true) {
        return placeholder
    }
    return 'cast(' + placeholder + ' as decimal(' + digits.precision + ', ' + digits.scale + '))'
}

/**
 * The value a parameter is given to the driver as on MySQL and MariaDB, for every query runner of them: a localDate, a localTime or a
 * localDateTime that is a Date goes as the text of its UTC getters, so the database gets the same value whatever the
 * zone of the process (the drivers write a Date with the local getters): `YYYY-MM-DD`, `HH:MM:SS.mmm` and
 * `YYYY-MM-DD HH:MM:SS.mmm`, with a space and without an offset, the form every version reads in every position (MySQL
 * 5.7 and MariaDB reject an offset, and all of them a `Z`). A date sent as a date also compares equal to a `date`
 * column, which the text of a whole date and time doesn't. Any other value is sent as it is.
 */
function mySqlMariaDBParamValue(value: unknown, requestedType: DataTypeClass | undefined): unknown {
    if (!(value instanceof Date) || isNaN(value.getTime())) {
        return value
    }
    const fields = temporalFieldsOf(requestedType)
    if (fields === 'date') {
        return utcDateText(value)
    }
    if (fields === 'time') {
        return utcTimeText(value)
    }
    if (fields === 'timestamp') {
        return utcDateText(value) + ' ' + utcTimeText(value)
    }
    return value
}

/**
 * Whether the parameter at that index is sent as its JSON text: an array or a plain object that is a value of a data
 * type of the user without a conversion in a query the library builds (isUnconvertedValueOfUser), like a JSON. The
 * drivers would write an array as a list of values (`'a', 'b'`, which changes the shape of the SQL) and an object as
 * `'[object Object]'` (mysql2), or read it as GeoJSON (mariadb). A parameter of SQL written by hand goes as it is: there
 * a list is the way of these drivers to write the values of an `in (?)`
 */
function isSentAsJson(context: QueryContext, index: number, value: unknown): value is object {
    if (!Array.isArray(value) && !isPlainObject(value)) {
        return false
    }
    return isUnconvertedValueOfUser(context, index)
}

/**
 * The params as the drivers of MySQL and MariaDB receive them (see mySqlMariaDBParamValue, and isSentAsJson), from the
 * type of each parameter kept in the params. The params of the query keep the value the connection handed; a copy is
 * returned when a value changes.
 */
export function mySqlMariaDBDriverParams(params: readonly unknown[], context: QueryContext): unknown[] {
    let result: unknown[] | undefined = undefined
    for (let i = 0, length = params.length; i < length; i++) {
        const value = params[i]
        if (isSentAsJson(context, i, value)) {
            if (!result) {
                result = params.slice()
            }
            result[i] = JSON.stringify(value)
            continue
        }
        const param = context.getParam(i)
        const requestedType = param?.requestedType
        // A Temporal value without zone goes as its text, with all the digits of its fraction of a second; an instant
        // as the text of its wall clock in UTC
        const plainText = plainTemporalText(value) ?? plainTemporalText(instantUtcDateTime(value))
        if (plainText === undefined && (!(value instanceof Date) || requestedType === undefined)) {
            continue
        }
        if (!result) {
            result = params.slice()
        }
        result[i] = plainText ?? mySqlMariaDBParamValue(value, requestedType)
    }
    return result ?? paramsReadByTheDriver(params)
}

/**
 * Whether Bun SQL can't bind a value as an integer of MySQL and MariaDB: a bigint beyond a signed or an unsigned 64-bit
 * integer, like one of 30 digits. It goes as its text, and is cast to a decimal where the database would compute with it
 * in double precision (mySqlMariaDBPlaceholder), as any exact number sent as text.
 */
export function bunSqlMySqlSendsAsText(value: unknown): value is bigint {
    return typeof value === 'bigint' && (value < -9223372036854775808n || value > 18446744073709551615n)
}

/** The params as Bun SQL receives them on MySQL and MariaDB: those of mySqlMariaDBDriverParams, a bigint it can't bind as its text */
export function bunSqlMySqlDriverParams(params: readonly unknown[], context: QueryContext): unknown[] {
    const driverParams = mySqlMariaDBDriverParams(params, context)
    let result: unknown[] | undefined = undefined
    for (let i = 0, length = driverParams.length; i < length; i++) {
        const value = driverParams[i]
        if (bunSqlMySqlSendsAsText(value)) {
            if (!result) {
                // A copy only when mySqlMariaDBDriverParams gave the params themselves
                result = driverParams === params ? driverParams.slice() : driverParams
            }
            result[i] = value.toString()
        }
    }
    return result ?? driverParams
}
