import type { SqlBuildContext } from '../internal/SqlBuildContext.js'
import type { SqlBuilder, ToSql } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, HasIsValue, IQueryDataDiscovery, IWithView } from '../utils/ITableOrView.js'
import type { DBColumn } from '../utils/Column.js'
import { TsSqlProcessingError } from '../TsSqlError.js'
import type { DataTypeClass, TypeAdapter } from '../TypeAdapter.js'
import type { AnyValueSource, OptionalType, __AggregatedArrayColumns, __AggregatedArrayMode } from '../typeSystem/valueSource.js'
import type { AnyType, ILogicalValue } from '../typeSystem/base.js'
import type { ValueSourceConstructor } from './dataTypeClassOf.js'
import type { InCreation } from '../utils/inCreation.js'

// A value source is written only while it is created (see src/utils/inCreation.ts)
export { type InCreation, __inCreation } from '../utils/inCreation.js'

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

export function isValueSource(value: any): value is AnyValueSource {
    return typeof value === 'object' && value !== null && value.__node !== undefined
}

/** One object for each kind of node, without state: see README.md, "A node is a strategy" */
export interface NodeStrategy<VS extends NodeValueSource> {
    __toSql(vs: VS, sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string
    __toSqlForCondition(vs: VS, sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string
    __addWiths(vs: VS, sqlBuilder: HasIsValue, withs: Array<IWithView<any>>): void
    __registerTableOrView(vs: VS, sqlBuilder: HasIsValue, requiredTablesOrViews: Set<AnyTableOrView>): void
    __registerRequiredColumn(vs: VS, sqlBuilder: HasIsValue, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void
    __getOldValues(vs: VS, sqlBuilder: HasIsValue): AnyTableOrView | undefined
    __getValuesForInsert(vs: VS, sqlBuilder: HasIsValue): AnyTableOrView | undefined
    __isAllowed(vs: VS, sqlBuilder: HasIsValue): boolean
    __hasAggregation(vs: VS, sqlBuilder: HasIsValue): boolean
    isConstValue(vs: VS): boolean
    getConstValue(vs: VS): any
    valueWhenNoValue?(vs: VS, value: any): any
    asRequiredInOptionalObject?(vs: VS): any
    withOptionalType?(vs: VS, optionalType: OptionalType): any
    asNull?(vs: VS): any
    allowWhen?(vs: VS, allowed: boolean, error: Error): any
    projectingOptionalValuesAsNullable?(vs: VS): any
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

export interface ReceiverValueSource extends NodeValueSource {
    readonly __valueSource: NodeValueSource
}

export const receiverValueSourceNode: Omit<NodeStrategy<ReceiverValueSource>, '__toSql'> = {
    ...valueSourceNode,
    __addWiths(vs, sqlBuilder, withs) {
        vs.__valueSource.__addWiths(sqlBuilder, withs)
    },
    __registerTableOrView(vs, sqlBuilder, requiredTablesOrViews) {
        vs.__valueSource.__registerTableOrView(sqlBuilder, requiredTablesOrViews)
    },
    __registerRequiredColumn(vs, sqlBuilder, requiredColumns, onlyForTablesOrViews) {
        vs.__valueSource.__registerRequiredColumn(sqlBuilder, requiredColumns, onlyForTablesOrViews)
    },
    __getOldValues(vs, sqlBuilder) {
        return vs.__valueSource.__getOldValues(sqlBuilder)
    },
    __getValuesForInsert(vs, sqlBuilder) {
        return vs.__valueSource.__getValuesForInsert(sqlBuilder)
    },
    __isAllowed(vs, sqlBuilder) {
        return vs.__valueSource.__isAllowed(sqlBuilder)
    },
    __hasAggregation(vs, sqlBuilder) {
        return vs.__valueSource.__hasAggregation(sqlBuilder)
    },
}
