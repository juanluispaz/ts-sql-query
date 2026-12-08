import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { valueSource } from '../vocabulary/marks.js'
import type { AnyType } from '../typeSystem/base.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { type NodeValueSource, type ValueSourceNode, asNodeValueSource, keepAggregatedArrayShape } from './ValueSourceNode.js'
import { impl } from './impl.js'
import { newAllowWhenValueSource } from './allowWhen.js'
import { newNullValueSource } from './constants.js'
import { sameTypeClassOf, typeClassOf } from './dataTypeClassOf.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { newNoopValueSource } from './operations.js'
import { keptClassOf } from './adaptedTypeClass.js'
import { LibraryObject } from './queryPart.js'
import { newTableOrViewRawFragment, type TableOrViewRawFragmentOperation } from './tableOrViewRawFragment.js'

/** What every value source has at run time: see README.md, "The root: `ValueSourceRoot`" */
export class ValueSourceRoot extends LibraryObject implements NodeValueSource {
    /** The mark of a value source for TypeScript (AnyValueSource); nothing at run time */
    declare readonly [valueSource]: true
    declare readonly [impl]: ValueSourceNode

    constructor(node: ValueSourceNode) {
        super()
        this[impl] = node
        node.valueSource = this
    }
    isConstValue(): boolean {
        return this[impl].isConstValue()
    }
    getConstValue(): unknown {
        return this[impl].getConstValue()
    }
    allowWhen(when: boolean, error: string | Error): NodeValueSource {
        return allowWhenOf(this, when, error, 'allowWhen')
    }
    disallowWhen(when: boolean, error: string | Error): NodeValueSource {
        return allowWhenOf(this, !when, error, 'disallowWhen')
    }
}

/** The value is a value source: an object of the library, recognised by its class (see src/CONVENTIONS.md, section 1) */
export function isValueSource(value: unknown): value is AnyValueSource {
    return value instanceof ValueSourceRoot
}

function allowWhenOf(vs: ValueSourceRoot, allowed: boolean, error: string | Error, functionName: 'allowWhen' | 'disallowWhen'): NodeValueSource {
    const processedError = typeof error === 'string' ? new TsSqlProcessingError({ reason: 'DISALLOWED', message: error, functionName }, error) : error
    return vs[impl].allowWhen(allowed, processedError) ?? newAllowWhenValueSource(allowed, processedError, vs, keptClassOf(vs, sameTypeClassOf(vs)))
}

/** What `asRequiredInOptionalObject` gives, for every data type that has it (the nullable ones, the aggregated arrays) */
export function asRequiredInOptionalObjectOf(valueSource: AnyType): NodeValueSource {
    const vs = asNodeValueSource(valueSource)
    const nodeResult = vs[impl].asRequiredInOptionalObject()
    if (nodeResult) {
        return nodeResult
    }
    const result = newNoopValueSource(vs, keptClassOf(vs, sameTypeClassOf(vs)), 'requiredInOptionalObject')
    keepAggregatedArrayShape(result, vs)
    return result
}

/** What `onlyWhenOrNull` gives, for every data type that has it (the nullable ones, the aggregated arrays) */
export function onlyWhenOrNullOf(valueSource: AnyType, when: boolean): NodeValueSource {
    const vs = asNodeValueSource(valueSource)
    if (when) {
        return vs
    } else {
        return vs[impl].asNull() ?? newNullValueSource(keptClassOf(vs, typeClassOf(vs)), 'optional')
    }
}

/** What `ignoreWhenAsNull` gives, for every data type that has it (the nullable ones, the aggregated arrays) */
export function ignoreWhenAsNullOf(valueSource: AnyType, when: boolean): NodeValueSource {
    const vs = asNodeValueSource(valueSource)
    if (when) {
        return vs[impl].asNull() ?? newNullValueSource(keptClassOf(vs, typeClassOf(vs)), 'optional')
    } else {
        return vs
    }
}

/** The name or the alias of a table or a view in a raw fragment: a value source without a data type, an instance of ValueSourceRoot itself */
export function createTableOrViewRawFragment(tableOrView: AnyTableOrView, operation: TableOrViewRawFragmentOperation): NodeValueSource {
    return newTableOrViewRawFragment(ValueSourceRoot as unknown as DataTypeClass, tableOrView, operation)
}
