import { asNodeValueSource } from '../nodes/ValueSourceNode.js'
import { newAggregateFunctions1ValueSource, newAggregateFunctions1or2ValueSource } from '../nodes/aggregateFunctions.js'
import { newAggregateValueAsArrayValueSource } from '../nodes/aggregatedArrays.js'
import { typeClassOf } from '../nodes/dataTypeClassOf.js'
import { keptClassOf } from '../nodes/adaptedTypeClass.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { AnyType, LogicalOperand, AnyTypeClass } from '../typeSystem/base.js'
import type { QueryColumns } from '../sqlBuilders/SqlBuilder.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import { dataTypeClassFrom } from '../typeSystem/dataTypeClasses.js'
import { SequenceQueryBuilder } from '../queryBuilders/SequenceQueryBuilder.js'
import { AggregatedArrayProjectableAsNullableType } from '../typeSystem/aggregatedArrays.js'

// The bodies of the members only some connections have: see README.md, "The members only some databases offer"

/**
 * The body of `stringConcatDistinct`: a text made of texts, so its data type is the one of the value without its type
 * adapter, as `stringConcat`
 */
export function stringConcatDistinctOf(value: AnyValueSource | LogicalOperand | AnyType, separator: string | undefined): any {
    return newAggregateFunctions1or2ValueSource('_stringConcatDistinct', separator, value, typeClassOf(asNodeValueSource(value)), 'optional')
}

/** The body of `aggregateAsArrayDistinct`: `aggregateAsArray` with each different object once */
export function aggregateAsArrayDistinctOf(columns: object): any {
    return newAggregateValueAsArrayValueSource(AggregatedArrayProjectableAsNullableType, columns as QueryColumns, 'InnerResultObject', 'required', true)
}

/** The body of `aggregateAsArrayOfOneColumnDistinct`: `aggregateAsArrayOfOneColumn` with each different value once */
export function aggregateAsArrayOfOneColumnDistinctOf(value: AnyValueSource): any {
    return newAggregateValueAsArrayValueSource(AggregatedArrayProjectableAsNullableType, value, 'InnerResultObject', 'required', true)
}

/** The body of `anyValue`: one of the values of the group, so it keeps the data type of the value, as `max` */
export function anyValueOf(value: AnyValueSource | LogicalOperand | AnyType): any {
    const nodeValue = asNodeValueSource(value)
    return newAggregateFunctions1ValueSource('_anyValue', value, keptClassOf(nodeValue, typeClassOf(nodeValue)), 'optional')
}

/**
 * The body of `isolationLevel`: the level and the access mode as the transaction statements read them, `[level]`,
 * `[level, accessMode]` or `[undefined, accessMode]`
 */
export function beginTransactionOptsOf(level: string, accessMode: string | undefined): any {
    if (level === 'read write' || level === 'read only') {
        return [undefined, level]
    }
    if (accessMode) {
        return [level, accessMode]
    }
    return [level]
}

/** The body of `sequence`: a sequence of the database with the class of the data type of its values */
export function sequenceOf(name: string, type: string | AnyTypeClass, adapter: TypeAdapter | undefined): any {
    return new SequenceQueryBuilder(name, dataTypeClassFrom(type), adapter)
}
