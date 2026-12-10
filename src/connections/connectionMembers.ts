import { asNodeValueSource, type NodeValueSource } from '../nodes/ValueSourceNode.js'
import { newAggregateFunctions1ValueSource, newAggregateFunctions1or2ValueSource } from '../nodes/aggregateFunctions.js'
import { newBooleanAsValueSource } from '../nodes/booleanAsValue.js'
import { aggregatedArrayColumnsOf, newAggregateValueAsArrayValueSource } from '../nodes/aggregatedArrays.js'
import { typeClassOf } from '../nodes/dataTypeClassOf.js'
import { keptClassOf } from '../nodes/adaptedTypeClass.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { AnyType, LogicalOperand, AnyTypeClass } from '../typeSystem/base.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { BeginTransactionOpts } from '../queryRunners/QueryRunner.js'
import type { TransactionIsolationLevel } from './Connection.js'
import type { NDB } from '../vocabulary/sourceName.js'
import { dataTypeClassFrom } from '../typeSystem/dataTypeClasses.js'
import { SequenceQueryBuilder } from '../queryBuilders/SequenceQueryBuilder.js'
import { AggregatedArrayProjectableAsNullableType } from '../typeSystem/aggregatedArrays.js'

// The bodies of the members only some connections have: see README.md, "The members only some databases offer"

/**
 * The body of `stringConcatDistinct`: a text made of texts, so its data type is the one of the value without its type
 * adapter, as `stringConcat`
 */
export function stringConcatDistinctOf(value: AnyValueSource | LogicalOperand | AnyType, separator: string | undefined): NodeValueSource {
    return newAggregateFunctions1or2ValueSource('stringConcatDistinct', separator, value, typeClassOf(asNodeValueSource(value)), 'optional')
}

/** The body of `aggregateAsArrayDistinct`: `aggregateAsArray` with each different object once */
export function aggregateAsArrayDistinctOf(columns: object): NodeValueSource {
    return newAggregateValueAsArrayValueSource(
        AggregatedArrayProjectableAsNullableType,
        aggregatedArrayColumnsOf(columns),
        'InnerResultObject',
        'requiredOutsideRow',
        true,
    )
}

/** The body of `aggregateAsArrayOfOneColumnDistinct`: `aggregateAsArrayOfOneColumn` with each different value once */
export function aggregateAsArrayOfOneColumnDistinctOf(value: AnyValueSource): NodeValueSource {
    return newAggregateValueAsArrayValueSource(AggregatedArrayProjectableAsNullableType, value, 'InnerResultObject', 'requiredOutsideRow', true)
}

/** The body of `anyValue`: one of the values of the group, so it keeps the data type of the value, as `max` */
export function anyValueOf(value: AnyValueSource | LogicalOperand | AnyType): NodeValueSource {
    const nodeValue = asNodeValueSource(value)
    return newAggregateFunctions1ValueSource('anyValue', value, keptClassOf(nodeValue, typeClassOf(nodeValue)), 'optional')
}

/** The body of `booleanAsValue`: the boolean written in a fragment as its value, not as a condition */
export function booleanAsValueOf(value: AnyValueSource | LogicalOperand | AnyType): NodeValueSource {
    return newBooleanAsValueSource(asNodeValueSource(value))
}

/**
 * The body of `isolationLevel`: the level and the access mode as the transaction statements read them, `[level]`,
 * `[level, accessMode]` or `[undefined, accessMode]`
 */
export function beginTransactionOptsOf<DB extends NDB>(
    level: NonNullable<BeginTransactionOpts[0]> | NonNullable<BeginTransactionOpts[1]>,
    accessMode: BeginTransactionOpts[1],
): TransactionIsolationLevel<DB> {
    if (level === 'read write' || level === 'read only') {
        return isolationLevelOf([undefined, level])
    }
    if (accessMode) {
        return isolationLevelOf([level, accessMode])
    }
    return isolationLevelOf([level])
}

/** The options of the transaction statements as the isolation level of a connection, a mark only for TypeScript */
function isolationLevelOf<DB extends NDB>(opts: BeginTransactionOpts): TransactionIsolationLevel<DB> {
    return opts as unknown as TransactionIsolationLevel<DB>
}

/** The isolation level of a connection as the options of the transaction statements it is at run time */
export function beginTransactionOptsOfLevel(level: TransactionIsolationLevel | undefined): BeginTransactionOpts {
    if (!level) {
        return []
    }
    return level as unknown as BeginTransactionOpts
}

/** The body of `sequence`: a sequence of the database with the class of the data type of its values */
export function sequenceOf(name: string, type: string | AnyTypeClass, adapter: TypeAdapter | undefined): SequenceQueryBuilder {
    return new SequenceQueryBuilder(name, dataTypeClassFrom(type), adapter)
}
