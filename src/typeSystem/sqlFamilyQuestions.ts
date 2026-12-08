import type { DataTypeClass } from './dataTypeClass.js'
import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import { classOf } from '../nodes/adaptedTypeClass.js'
import type { NodeValueSource } from '../nodes/ValueSourceNode.js'

/** The type name of the data type of a value source, for the messages of the errors */
export function valueSourceTypeNameOf(valueSource: object): string {
    return classOf(valueSource).type
}

/**
 * The SQL data type a data type gives its values: the `sqlDataType` of its class; undefined for one whose values only
 * the user knows (an enum, a type of the user that only it knows)
 */
export function typeSqlDataTypeOf(typeClass: DataTypeClass | undefined): SqlDataType | undefined {
    return typeClass?.sqlDataType
}

/**
 * The SQL data type a duration is kept in: the one declared for it (its column, or the one requested for it), or the
 * one of its data type (a class of the user can say a text with `static sqlDataType`)
 */
export function durationSqlDataTypeOf(declared: SqlDataType | undefined, typeClass: DataTypeClass | undefined): SqlDataType | undefined {
    return declared ?? typeSqlDataTypeOf(typeClass)
}

/**
 * Whether a SQL data type declared for a value (the one of its column, or one requested for it) describes a value of
 * that requested type, comparing it with the SQL data type of the type: the same family, for a boolean, a uuid, a date,
 * a time and a timestamp (by its fields); any number or a money, for a number; any family but a number, a boolean, a
 * date or a time, and a binary, for a text; any, for a type without one (an enum, a type of the user that only it knows). One that doesn't is
 * how the database keeps a value it emulates (the char(36) of a uuid, the NUMBER(1) of a boolean), or the one of a
 * value sent as another type: it says nothing of the value sent
 */
export function sqlDataTypeDescribes(declared: SqlDataType, requestedType: DataTypeClass | undefined): boolean {
    const ofType = requestedType?.sqlDataType
    if (ofType === undefined) {
        return true
    }
    const family = declared.family
    switch (ofType.family) {
        case 'exact numeric':
        case 'approximate numeric':
            return family === 'exact numeric' || family === 'approximate numeric' || family === 'money'
        case 'character string':
            return family !== 'boolean' && family !== 'exact numeric' && family !== 'approximate numeric' && family !== 'datetime' && family !== 'binary string'
        case 'datetime':
            return family === 'datetime' && declared.fields === ofType.fields
        default:
            return family === ofType.family
    }
}

/**
 * The fields of the date or time of a data type, by the SQL data type of its class: `'date'` for a localDate or a
 * plainDate (a plainYearMonth and a plainMonthDay too, kept as a date), `'time'` for a localTime or a plainTime,
 * `'timestamp'` for a localDateTime, a plainDateTime, an instant or a zonedDateTime; undefined for any other
 */
export function temporalFieldsOf(typeClass: DataTypeClass | undefined): 'date' | 'time' | 'timestamp' | undefined {
    const sqlDataType = typeClass?.sqlDataType
    if (sqlDataType === undefined || sqlDataType.family !== 'datetime' || sqlDataType.fields === 'year') {
        return undefined
    }
    return sqlDataType.fields
}

/**
 * The SQL data type a value is sent or read with: the one declared for it (its column, or the one requested for it) when
 * it describes the value of its data type (sqlDataTypeDescribes), otherwise the one of its data type
 */
export function describedSqlDataTypeOf(declared: SqlDataType | undefined, typeClass: DataTypeClass | undefined): SqlDataType | undefined {
    return declared !== undefined && sqlDataTypeDescribes(declared, typeClass) ? declared : typeSqlDataTypeOf(typeClass)
}

/** The family of the SQL data type of a data type (its class); undefined for one without it (an enum, a type of the user that only it knows) */
export function sqlFamilyOf(typeClass: DataTypeClass | undefined): SqlDataType['family'] | undefined {
    return typeClass?.sqlDataType?.family
}

/**
 * Whether a data type is an exact number that isn't an integer of a fixed size, by its SQL data type: a decimal, or an
 * integer of more digits than a bigint. Its value is kept as text where a number of JavaScript would lose digits
 */
export function isExactDecimalSql(typeClass: DataTypeClass | undefined): boolean {
    const sqlDataType = typeClass?.sqlDataType
    return sqlDataType?.family === 'exact numeric' && !(sqlDataType.scale === 0 && sqlDataType.bytes !== undefined)
}

/** Whether a data type is an integer, by its SQL data type: an exact number without decimals */
export function isIntegerSql(typeClass: DataTypeClass | undefined): boolean {
    const sqlDataType = typeClass?.sqlDataType
    return sqlDataType?.family === 'exact numeric' && sqlDataType.scale === 0
}

/**
 * Whether the integers of a data type, by its SQL data type, fit in a number of JavaScript without losing digits (up
 * to 6 bytes, or 15 digits): an integer that doesn't (8 bytes, more digits, a precision without limit) is a bigint
 */
export function fitsInANumberSql(typeClass: DataTypeClass | undefined): boolean {
    const sqlDataType = typeClass?.sqlDataType
    if (sqlDataType?.family !== 'exact numeric') {
        return true
    }
    if (sqlDataType.bytes !== undefined) {
        return sqlDataType.bytes <= 6
    }
    // The digits of a number of a negative scale are its precision and its zeros at the end: a numeric(15, -5) has 20
    const scale = sqlDataType.scale
    return sqlDataType.precision !== undefined && sqlDataType.precision - (scale !== undefined && scale < 0 ? scale : 0) <= 15
}

/** Whether a data type is a JSON document, by its SQL data type: an aggregated array */
export function isJsonDocumentSql(typeClass: DataTypeClass | undefined): boolean {
    const sqlDataType = typeClass?.sqlDataType
    return sqlDataType?.family === 'document' && sqlDataType.format === 'json'
}

// A date, a time or a timestamp is so whatever its data type: a Date or a value of Temporal of those fields, an
// instant and a zonedDateTime too (a timestamp)

/** Whether the value source holds a boolean, by the SQL data type of its class */
export function isBooleanValueSource(nodeValueSource: NodeValueSource): boolean {
    return sqlFamilyOf(classOf(nodeValueSource)) === 'boolean'
}

/** Whether the value source holds a uuid, by the SQL data type of its class */
export function isUuidValueSource(nodeValueSource: NodeValueSource): boolean {
    return sqlFamilyOf(classOf(nodeValueSource)) === 'uuid'
}

/** Whether the value source holds a text, by the SQL data type of its class */
export function isStringValueSource(nodeValueSource: NodeValueSource): boolean {
    return sqlFamilyOf(classOf(nodeValueSource)) === 'character string'
}

/** Whether the value source holds a date without time, by the SQL data type of its class */
export function isLocalDateValueSource(nodeValueSource: NodeValueSource): boolean {
    return temporalFieldsOf(classOf(nodeValueSource)) === 'date'
}

/** Whether the value source holds a time without date, by the SQL data type of its class */
export function isLocalTimeValueSource(nodeValueSource: NodeValueSource): boolean {
    return temporalFieldsOf(classOf(nodeValueSource)) === 'time'
}

/** Whether the value source holds a date with time, by the SQL data type of its class */
export function isLocalDateTimeValueSource(nodeValueSource: NodeValueSource): boolean {
    return temporalFieldsOf(classOf(nodeValueSource)) === 'timestamp'
}
