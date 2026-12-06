import { __asNodeValueSource } from '../nodes/ValueSourceNode.js'
import { __newAggregateFunctions1ValueSource, __newAggregateFunctions1or2ValueSource } from '../nodes/aggregateFunctions.js'
import { __newAggregateValueAsArrayValueSource } from '../nodes/aggregatedArrays.js'
import { __typeClassOf } from '../nodes/dataTypeClassOf.js'
import { __keptClassOf } from '../nodes/adaptedTypeClass.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { AnyType, ILogicalValue, AnyTypeClass } from '../typeSystem/base.js'
import type { QueryColumns } from '../sqlBuilders/SqlBuilder.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import { __dataTypeClassFrom } from '../typeSystem/dataTypeClasses.js'
import { SequenceQueryBuilder } from '../queryBuilders/SequenceQueryBuilder.js'
import { AggregatedArrayProjectableAsNullableType } from '../typeSystem/aggregatedArrays.js'

// The bodies of the members only some connections have: see README.md, "The members only some databases offer"

/**
 * The body of `stringConcatDistinct`: a text made of texts, so its data type is the one of the value without its type
 * adapter, as `stringConcat`
 */
export function __stringConcatDistinct(value: AnyValueSource | ILogicalValue | AnyType, separator: string | undefined): any {
    return __newAggregateFunctions1or2ValueSource('_stringConcatDistinct', separator, value, __typeClassOf(__asNodeValueSource(value)), 'optional')
}

/** The body of `aggregateAsArrayDistinct`: `aggregateAsArray` with each different object once */
export function __aggregateAsArrayDistinct(columns: object): any {
    return __newAggregateValueAsArrayValueSource(AggregatedArrayProjectableAsNullableType, columns as QueryColumns, 'InnerResultObject', 'required', true)
}

/** The body of `aggregateAsArrayOfOneColumnDistinct`: `aggregateAsArrayOfOneColumn` with each different value once */
export function __aggregateAsArrayOfOneColumnDistinct(value: AnyValueSource): any {
    return __newAggregateValueAsArrayValueSource(AggregatedArrayProjectableAsNullableType, value, 'InnerResultObject', 'required', true)
}

/** The body of `anyValue`: one of the values of the group, so it keeps the data type of the value, as `max` */
export function __anyValue(value: AnyValueSource | ILogicalValue | AnyType): any {
    const nodeValue = __asNodeValueSource(value)
    return __newAggregateFunctions1ValueSource('_anyValue', value, __keptClassOf(nodeValue, __typeClassOf(nodeValue)), 'optional')
}

/**
 * The body of `isolationLevel`: the level and the access mode as the transaction statements read them, `[level]`,
 * `[level, accessMode]` or `[undefined, accessMode]`
 */
export function __isolationLevel(level: string, accessMode: string | undefined): any {
    if (level === 'read write' || level === 'read only') {
        return [undefined, level]
    }
    if (accessMode) {
        return [level, accessMode]
    }
    return [level]
}

/** The body of `sequence`: a sequence of the database with the class of the data type of its values */
export function __sequence(name: string, type: string | AnyTypeClass, adapter: TypeAdapter | undefined): any {
    return new SequenceQueryBuilder(name, __dataTypeClassFrom(type), adapter)
}
