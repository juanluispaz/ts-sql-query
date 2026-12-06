import { __classOf, __computedClassOf, __unadaptedClassOf } from './adaptedTypeClass.js'
import { computedType } from '../vocabulary/symbols.js'
import { impl } from './impl.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { type NodeValueSource, ValueSourceNode } from './ValueSourceNode.js'
import type { AnyType } from '../typeSystem/base.js'

/** How a value source is created from the class of its data type, which extends ValueSourceRoot at run time */
export type ValueSourceConstructor = new (node: ValueSourceNode) => NodeValueSource

/**
 * The class of the data type of a value source computed from this one: its own class, or the one its class says in
 * `static [computedType]` (the text of a uuid gives a text)
 */
export function __typeClassOf(valueSource: AnyType | NodeValueSource): DataTypeClass {
    const typeClass = __sameTypeClassOf(valueSource)
    return (typeClass as { readonly [computedType]?: DataTypeClass })[computedType] ?? typeClass
}

/**
 * The class of a value computed from the value source, in the data type of a value computed from it (see __typeClassOf):
 * the conversions of its type adapter, without its SQL data type (see __computedClassOf)
 */
export function __computedTypeClassOf(valueSource: AnyType | NodeValueSource): DataTypeClass {
    return __computedClassOf(valueSource, __typeClassOf(valueSource))
}

/**
 * The class of the data type of a value source, for a value source that keeps its SQL (`allowWhen`, `asOptional`, ...),
 * without its type adapter (the one created gets its own)
 */
export function __sameTypeClassOf(valueSource: AnyType | NodeValueSource): DataTypeClass {
    // A value without a node is not a value source, and has no class of a data type (the raw fragment of a table has a
    // node: its class is ValueSourceRoot)
    if ((valueSource as Partial<NodeValueSource>)[impl] instanceof ValueSourceNode) {
        return __unadaptedClassOf(__classOf(valueSource))
    }
    throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'unexpected value' }, 'The value source has no class of a data type')
}
