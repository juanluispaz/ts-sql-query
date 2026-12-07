import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, WithViewLike } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { mergeOptional, type OptionalType } from '../typeSystem/valueSource.js'
import { ValueSourceNode, type NodeValueSource, asNodeValueSource, newValueSource } from './ValueSourceNode.js'
import { impl } from './impl.js'
import { isValueSource } from './valueSourceRoot.js'
import {
    type Discovery,
    SqlPart,
    operandOf,
    addWithsOf,
    oldValuesOf,
    valuesForInsertOf,
    hasAggregationIn,
    isAllowedIn,
    registerRequiredColumnOf,
    registerTableOrViewOf,
} from './queryPart.js'

/** The names of the fields of a duration, from the largest */
export const durationFieldNames = ['years', 'months', 'weeks', 'days', 'hours', 'minutes', 'seconds', 'milliseconds', 'microseconds', 'nanoseconds'] as const

export type DurationFieldName = (typeof durationFieldNames)[number]

/** The names of the fields that `with` of a value without zone puts in place of its own */
const withFieldNames = ['year', 'month', 'day', 'hour', 'minute', 'second', 'millisecond', 'microsecond', 'nanosecond'] as const

/** The fields of a duration given: a number, a value source, or nothing */
export type DurationFieldsGiven = { readonly [NAME in DurationFieldName]?: unknown }

/** Fields of the query: of a duration, or of a with */
class DurationOfFieldsNode extends ValueSourceNode {
    readonly durationFields: DurationFieldsGiven
    /** The names of its fields: durationFieldNames or withFieldNames */
    readonly fieldNames: readonly string[]

    /** The fields are the user's object: the node keeps a copy with each field classified (`operandOf`) */
    constructor(optionalType: OptionalType, durationFields: DurationFieldsGiven, fieldNames: readonly string[]) {
        super(optionalType)
        const given = durationFields as Record<string, unknown>
        const fields: Record<string, unknown> = {}
        for (let i = 0, length = fieldNames.length; i < length; i++) {
            const name = fieldNames[i]!
            if (name in given) {
                const operand = operandOf(given[name])
                if (fieldNames === durationFieldNames && operand !== undefined && typeof operand !== 'number' && !(operand instanceof SqlPart)) {
                    throw unexpectedDurationField(operand)
                }
                fields[name] = operand
            }
        }
        this.durationFields = fields
        this.fieldNames = fieldNames
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._durationOfFields(context, this)
    }
    override addWiths(discovery: Discovery, withs: Array<WithViewLike<any>>): void {
        const fields = this.durationFields as Record<string, unknown>
        const names = this.fieldNames
        for (let i = 0, length = names.length; i < length; i++) {
            addWithsOf(fields[names[i]!], discovery, withs)
        }
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        const fields = this.durationFields as Record<string, unknown>
        const names = this.fieldNames
        for (let i = 0, length = names.length; i < length; i++) {
            registerTableOrViewOf(fields[names[i]!], discovery, requiredTablesOrViews)
        }
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        const fields = this.durationFields as Record<string, unknown>
        const names = this.fieldNames
        for (let i = 0, length = names.length; i < length; i++) {
            registerRequiredColumnOf(fields[names[i]!], discovery, requiredColumns, onlyForTablesOrViews)
        }
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        const fields = this.durationFields as Record<string, unknown>
        const names = this.fieldNames
        for (let i = 0, length = names.length; i < length; i++) {
            const result = oldValuesOf(fields[names[i]!], discovery)
            if (result) {
                return result
            }
        }
        return undefined
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        const fields = this.durationFields as Record<string, unknown>
        const names = this.fieldNames
        for (let i = 0, length = names.length; i < length; i++) {
            const result = valuesForInsertOf(fields[names[i]!], discovery)
            if (result) {
                return result
            }
        }
        return undefined
    }
    override isAllowed(discovery: Discovery): boolean {
        const fields = this.durationFields as Record<string, unknown>
        const names = this.fieldNames
        for (let i = 0, length = names.length; i < length; i++) {
            if (!isAllowedIn(fields[names[i]!], discovery)) {
                return false
            }
        }
        return true
    }
    override hasAggregation(discovery: Discovery): boolean {
        const fields = this.durationFields as Record<string, unknown>
        const names = this.fieldNames
        for (let i = 0, length = names.length; i < length; i++) {
            if (hasAggregationIn(fields[names[i]!], discovery)) {
                return true
            }
        }
        return false
    }
}

export function hasDurationFieldOfTheQuery(fields: DurationFieldsGiven): boolean {
    for (let i = 0, length = durationFieldNames.length; i < length; i++) {
        if (isValueSource(fields[durationFieldNames[i]!])) {
            return true
        }
    }
    return false
}

/**
 * The duration of the fields given (checked by the caller), of the class given (a duration): optional when a field of
 * the query is
 */
export function newDurationOfFieldsValueSource(fields: DurationFieldsGiven, typeClass: DataTypeClass): NodeValueSource {
    return newFieldsOfQuery(fields, typeClass, durationFieldNames)
}

/**
 * The fields of a with given (checked by the caller), some of them of the query, as an operand of the class given (the
 * one of the value): optional when a field of the query is
 */
export function newWithFieldsValueSource(fields: object, typeClass: DataTypeClass): NodeValueSource {
    return newFieldsOfQuery(fields, typeClass, withFieldNames)
}

export function hasWithFieldOfTheQuery(fields: object): boolean {
    for (let i = 0, length = withFieldNames.length; i < length; i++) {
        if (isValueSource((fields as Record<string, unknown>)[withFieldNames[i]!])) {
            return true
        }
    }
    return false
}

function newFieldsOfQuery(fields: DurationFieldsGiven, typeClass: DataTypeClass, names: readonly string[]): NodeValueSource {
    let optionalType: OptionalType = 'required'
    for (let i = 0, length = names.length; i < length; i++) {
        const field = (fields as Record<string, unknown>)[names[i]!]
        if (isValueSource(field)) {
            optionalType = mergeOptional(optionalType, asNodeValueSource(field)[impl].optionalType)
        }
    }
    return newValueSource(typeClass, new DurationOfFieldsNode(optionalType, fields, names))
}

/**
 * The error of a field of a duration of fields of the query that is neither a number, nor a part of the query, nor
 * absent: durationArgument, the one that creates such a duration, rejects any other value first, so only a new path that
 * creates it without that check reaches it, where the SQL would otherwise take the field for 0
 */
export function unexpectedDurationField(field: unknown): TsSqlProcessingError {
    return new TsSqlProcessingError(
        { reason: 'INTERNAL', internalErrorType: 'unexpected value' },
        'A field of a duration that is neither a number nor a value of the query: ' + valueForMessage(field),
    )
}

/** The fields of a duration with fields of the query, or undefined for another value */
export function durationFieldsOf(operand: unknown): DurationFieldsGiven | undefined {
    return operand instanceof DurationOfFieldsNode && operand.fieldNames === durationFieldNames ? operand.durationFields : undefined
}

/** The fields of a with with fields of the query, or undefined for another value */
export function withFieldsOf(operand: unknown): object | undefined {
    return operand instanceof DurationOfFieldsNode && operand.fieldNames === withFieldNames ? operand.durationFields : undefined
}
