import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SelectData } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import { isSelectQueryObject } from '../vocabulary/symbols.js'
import type { DBColumn } from '../tables/Column.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { DataTypeClass } from '../typeAdapters/TypeAdapter.js'
import { valueSourceNode, type NodeValueSource, __asNodeValueSource, __keepAggregatedArrayShape, __newValueSource } from './NodeStrategy.js'
import { isValueSource } from './valueSourceRoot.js'
import { __asTableOrViewRoot } from '../tables/TableOrViewRoot.js'
import { type HasOperation, type IQueryDataDiscovery, type Discovery, SqlPart, __getOldValues, __getValuesForInsert, __hasAggregation, __isAllowed, __registerRequiredColumn, __registerTableOrView, __addWiths, type NodeStrategy } from './queryPart.js'

/** What a select used as a value, or as the operand of an `in`, gives the node: the data of the select, which says its SQL and what it reaches */
export type InlineSelectData = SelectData & IQueryDataDiscovery

/** A select of one column used as a value */
export interface InlineSelectValueSource extends NodeValueSource, HasOperation {
    readonly __operation: '_inlineSelectAsValue'
    readonly __selectData: InlineSelectData
}

export const inlineSelectValueSourceNode: NodeStrategy<InlineSelectValueSource> = {
    ...valueSourceNode,
    __toSql(vs: InlineSelectValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._inlineSelectAsValue(vs.__selectData, context)
    },
    __toSqlForCondition(vs: InlineSelectValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._inlineSelectAsValueForCondition(vs.__selectData, context)
    },
    __addWiths(vs: InlineSelectValueSource, discovery: Discovery, withs: IWithView<any>[]): void {
        __addInlineQueryWiths(discovery, withs, vs.__selectData)
    },
    __registerTableOrView(vs: InlineSelectValueSource, discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        vs.__selectData.__registerTableOrView(discovery, requiredTablesOrViews)
    },
    __registerRequiredColumn(vs: InlineSelectValueSource, discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        vs.__selectData.__registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    },
    __getOldValues(vs: InlineSelectValueSource, discovery: Discovery): AnyTableOrView | undefined {
        return vs.__selectData.__getOldValues(discovery)
    },
    __getValuesForInsert(vs: InlineSelectValueSource, discovery: Discovery): AnyTableOrView | undefined {
        return vs.__selectData.__getValuesForInsert(discovery)
    },
    __isAllowed(vs: InlineSelectValueSource, discovery: Discovery): boolean {
        return vs.__selectData.__isAllowed(discovery)
    },
    __hasAggregation(vs: InlineSelectValueSource, discovery: Discovery): boolean {
        if (discovery.thisQueryOnly) {
            return false // it aggregates its own rows
        }
        return vs.__selectData.__hasAggregation(discovery)
    },
}

export function __newInlineSelectValueSource(selectData: InlineSelectData, required: boolean, typeClass: DataTypeClass): InlineSelectValueSource {
    const vs = __newValueSource<InlineSelectValueSource>(typeClass, required ? 'required' : 'optional', inlineSelectValueSourceNode)
    // A select of one column used as a value is that column: an aggregated array keeps its shape
    __keepAggregatedArrayShape(vs, resultColumnOfInlineSelect(selectData))
    vs.__operation = '_inlineSelectAsValue'

    vs.__selectData = selectData
    return vs
}

/**
 * The withs a select used as a value brings to the query that holds it: the ones it uses, except the ones it takes from
 * the outer query (subSelectUsing), the ones already there, and the ones that depend on the outer query
 * (__hasExternalDependencies), which stay inside the select
 */
export function __addInlineQueryWiths(discovery: Discovery, withs: IWithView<any>[], selectData: InlineSelectData): void {
    const withViews: IWithView<any>[] = []
    const subSelectUsing = selectData.__subSelectUsing || []
    selectData.__addWiths(discovery, withViews)
    for (let i = 0, length = withViews.length; i < length; i++) {
        const withView = withViews[i]!
        if (subSelectUsing.includes(withView)) {
            continue
        }
        if (withs.includes(withView)) {
            continue
        }
        const withViewRoot = __asTableOrViewRoot(withView)
        if (withViewRoot.__hasExternalDependencies) {
            continue
        }
        withViewRoot.__addWiths(discovery, withs)
    }
}

/**
 * Whether a value is a select (the data of one): the operand of an `in` can be one. Only an object of the library is
 * asked for its mark: SqlPart and not the class of the queries, whose module loads the data types, which load this one
 */
export function isSelectQuery(value: unknown): value is InlineSelectData {
    return value instanceof SqlPart && (value as { readonly [isSelectQueryObject]?: true })[isSelectQueryObject] === true
}

function resultColumnOfInlineSelect(selectData: SelectData): NodeValueSource {
    if (selectData.__asInlineAggregatedArrayValue) {
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'unexpected value' }, 'Unexpected inline aggregated array value')
    } else if (selectData.__oneColumn) {
        const result = selectData.__columns['result']
        if (!isValueSource(result)) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'invalid result column' }, 'Result column for a select one column not found')
        }
        return __asNodeValueSource(result)
    } else {
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'unexpected value' }, 'Unexpected inline select')
    }
}
