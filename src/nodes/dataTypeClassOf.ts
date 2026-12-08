import { classOf, computedClassOf, unadaptedClassOf } from './adaptedTypeClass.js'
import { operandOf } from './queryPart.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { type NodeValueSource, ValueSourceNode } from './ValueSourceNode.js'
import type { AnyType } from '../typeSystem/base.js'
import { hiddenOf } from '../objects/hiddenProperties.js'

/**
 * The class a value source computed from one of this data type gets, when it is not the same (the text of a uuid gives a
 * text): a static of the class
 */
export const computedType: unique symbol = Symbol('ts-sql-query.computedType')

/** How a value source is created from the class of its data type, which extends ValueSourceRoot at run time */
export type ValueSourceConstructor = new (node: ValueSourceNode) => NodeValueSource

/**
 * The class of the data type of a value source computed from this one: its own class, or the one its class says in
 * `static [computedType]` (the text of a uuid gives a text)
 */
export function typeClassOf(valueSource: AnyType | NodeValueSource): DataTypeClass {
    const typeClass = sameTypeClassOf(valueSource)
    return hiddenOf<DataTypeClass>(typeClass, computedType) ?? typeClass
}

/**
 * The class of a value computed from the value source, in the data type of a value computed from it (see typeClassOf):
 * the conversions of its type adapter, without its SQL data type (see computedClassOf)
 */
export function computedTypeClassOf(valueSource: AnyType | NodeValueSource): DataTypeClass {
    return computedClassOf(valueSource, typeClassOf(valueSource))
}

/**
 * The class of the data type of a value source, for a value source that keeps its SQL (`allowWhen`, `asOptional`, ...),
 * without its type adapter (the one created gets its own)
 */
export function sameTypeClassOf(valueSource: AnyType | NodeValueSource): DataTypeClass {
    // A value without a node is not a value source, and has no class of a data type (the raw fragment of a table has a
    // node: its class is ValueSourceRoot)
    if (operandOf(valueSource) instanceof ValueSourceNode) {
        return unadaptedClassOf(classOf(valueSource))
    }
    throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'unexpected value' }, 'The value source has no class of a data type')
}
