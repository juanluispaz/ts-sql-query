import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { AnyValueSource, OptionalType, __AggregatedArrayColumns, __AggregatedArrayMode } from '../typeSystem/valueSource.js'
import type { AnyType, ILogicalValue } from '../typeSystem/base.js'
import type { ValueSourceConstructor } from './dataTypeClassOf.js'
import type { InCreation } from './inCreation.js'
import type { ToSql, IQueryDataDiscovery, NodeStrategy } from './queryPart.js'

// A value source is written only while it is created (see src/nodes/inCreation.ts)
export { type InCreation, __inCreation } from './inCreation.js'

/** A value source at run time: see README.md, "A value source for TypeScript and at run time" */
export interface NodeValueSource extends AnyValueSource, IQueryDataDiscovery, ToSql {
    readonly __node: NodeStrategy<any>
    readonly __optionalType: OptionalType
    readonly __typeAdapter: TypeAdapter | undefined
    /**
     * Only on a value source the user declared an aggregate (an aggregate fragment, the result of a function of
     * aggregate fragments): the aggregates of the library say it in their node (`__hasAggregation`)
     */
    readonly __isAggregate?: boolean | undefined
    /**
     * Only on an aggregated array (and on what keeps one: `allowWhen`, the column of a `with`, ...): the shape of its
     * elements, which the result reads
     */
    readonly __aggregatedArrayColumns?: __AggregatedArrayColumns | AnyValueSource | undefined
    readonly __aggregatedArrayMode?: __AggregatedArrayMode | undefined
    readonly __aggregatedProjectingOptionalValuesAsNullable?: boolean | undefined
    /** Only on an aggregate function that gives an array (`aggregateAsArray`, ...) */
    readonly __aggregatedArrayDistinct?: boolean | undefined

    isConstValue(): boolean
    getConstValue(): any
}

export function __asNodeValueSource(valueSource: AnyValueSource | ILogicalValue | AnyType): NodeValueSource {
    return valueSource as unknown as NodeValueSource
}

export function __newValueSource<VS extends NodeValueSource>(typeClass: DataTypeClass, optionalType: OptionalType, node: NodeStrategy<VS>): InCreation<VS> {
    const vs = new (typeClass as unknown as ValueSourceConstructor)(optionalType) as InCreation<VS>
    vs.__node = node
    return vs
}

export function __copyOfValueSource<VS extends NodeValueSource>(valueSource: VS): InCreation<VS> {
    const copy = Object.create(Object.getPrototypeOf(valueSource))
    Object.assign(copy, valueSource)
    return copy
}

export function __keepAggregatedArrayShape(valueSource: InCreation<NodeValueSource>, source: NodeValueSource): void {
    if (source.__aggregatedArrayColumns) {
        valueSource.__aggregatedArrayColumns = source.__aggregatedArrayColumns
        valueSource.__aggregatedArrayMode = source.__aggregatedArrayMode
        valueSource.__aggregatedProjectingOptionalValuesAsNullable = source.__aggregatedProjectingOptionalValuesAsNullable
    }
}

export const valueSourceNode: Omit<NodeStrategy<NodeValueSource>, '__toSql'> = {
    __toSqlForCondition(vs, sqlBuilder, context, forceTypeCast) {
        return vs.__node.__toSql(vs, sqlBuilder, context, forceTypeCast)
    },
    __addWiths() {},
    __registerTableOrView() {},
    __registerRequiredColumn() {},
    __getOldValues() {
        return undefined
    },
    __getValuesForInsert() {
        return undefined
    },
    __isAllowed() {
        return true
    },
    __hasAggregation(vs) {
        return vs.__isAggregate === true
    },
    isConstValue() {
        return false
    },
    getConstValue() {
        throw new TsSqlProcessingError({ reason: 'EXPRESSION_IS_NOT_CONST' }, 'You are trying to access to the const value when the expression is not const')
    },
}

interface ReceiverValueSource extends NodeValueSource {
    readonly __valueSource: NodeValueSource
}

export const receiverValueSourceNode: Omit<NodeStrategy<ReceiverValueSource>, '__toSql'> = {
    ...valueSourceNode,
    __addWiths(vs, discovery, withs) {
        vs.__valueSource.__addWiths(discovery, withs)
    },
    __registerTableOrView(vs, discovery, requiredTablesOrViews) {
        vs.__valueSource.__registerTableOrView(discovery, requiredTablesOrViews)
    },
    __registerRequiredColumn(vs, discovery, requiredColumns, onlyForTablesOrViews) {
        vs.__valueSource.__registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    },
    __getOldValues(vs, discovery) {
        return vs.__valueSource.__getOldValues(discovery)
    },
    __getValuesForInsert(vs, discovery) {
        return vs.__valueSource.__getValuesForInsert(discovery)
    },
    __isAllowed(vs, discovery) {
        return vs.__valueSource.__isAllowed(discovery)
    },
    __hasAggregation(vs, discovery) {
        return vs.__valueSource.__hasAggregation(discovery)
    },
}
