import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation, SelectData } from '../sqlBuilders/SqlBuilder.js'
import type { OptionalType } from '../typeSystem/valueSource.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import { isSelectQueryObject } from '../vocabulary/symbols.js'
import type { DBColumn } from '../tables/Column.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { ValueSourceNode, type NodeValueSource, type ValueSourceOf, __asNodeValueSource, __keepAggregatedArrayShape, newValueSource } from './NodeStrategy.js'
import { isValueSource } from './valueSourceRoot.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { type Discovery, LibraryObject, QueryPart } from './queryPart.js'
import { impl } from './impl.js'

/** What a select used as a value, or as the operand of an `in`, gives the node: the data of the select, which says its SQL and what it reaches */
export type InlineSelectData = SelectData & QueryPart

/** A select of one column used as a value */
export class InlineSelectNode extends ValueSourceNode {
    readonly selectData: InlineSelectData

    constructor(optionalType: OptionalType, selectData: InlineSelectData) {
        super(optionalType)
        this.selectData = selectData
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._inlineSelectAsValue(this.selectData, context)
    }
    override toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._inlineSelectAsValueForCondition(this.selectData, context)
    }
    override operationName(): keyof SqlOperation {
        return '_inlineSelectAsValue'
    }
    override addWiths(discovery: Discovery, withs: IWithView<any>[]): void {
        __addInlineQueryWiths(discovery, withs, this.selectData)
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        this.selectData.registerTableOrView(discovery, requiredTablesOrViews)
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        this.selectData.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return this.selectData.getOldValues(discovery)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return this.selectData.getValuesForInsert(discovery)
    }
    override isAllowed(discovery: Discovery): boolean {
        return this.selectData.isAllowed(discovery)
    }
    override hasAggregation(discovery: Discovery): boolean {
        if (discovery.thisQueryOnly) {
            return false // it aggregates its own rows
        }
        return this.selectData.hasAggregation(discovery)
    }
}

export type InlineSelectValueSource = ValueSourceOf<InlineSelectNode>

export function __newInlineSelectValueSource(selectData: InlineSelectData, required: boolean, typeClass: DataTypeClass): any {
    const vs = newValueSource(typeClass, new InlineSelectNode(required ? 'required' : 'optional', selectData))
    // A select of one column used as a value is that column: an aggregated array keeps its shape
    __keepAggregatedArrayShape(vs, resultColumnOfInlineSelect(selectData))
    return vs
}

/**
 * The withs a select used as a value brings to the query that holds it: the ones it uses, except the ones it takes from
 * the outer query (subSelectUsing), the ones already there, and the ones that depend on the outer query
 * (hasExternalDependencies of its `[impl]`), which stay inside the select
 */
export function __addInlineQueryWiths(discovery: Discovery, withs: IWithView<any>[], selectData: InlineSelectData): void {
    const withViews: IWithView<any>[] = []
    const subSelectUsing = selectData.__subSelectUsing || []
    selectData.addWiths(discovery, withViews)
    for (let i = 0, length = withViews.length; i < length; i++) {
        const withView = withViews[i]!
        if (subSelectUsing.includes(withView)) {
            continue
        }
        if (withs.includes(withView)) {
            continue
        }
        const withViewImpl = tableOrViewImplOf(withView)
        if (withViewImpl.hasExternalDependencies) {
            continue
        }
        withViewImpl.addWiths(discovery, withs)
    }
}

/**
 * The data of a select, when the value is a select (the query the user holds, or its data): the operand of an `in` can
 * be one. Only a part of the library is asked for its mark: QueryPart and not the class of the queries, whose module
 * loads the data types, which load this one
 */
export function selectDataOf(value: unknown): InlineSelectData | undefined {
    const part = value instanceof LibraryObject ? (value as { readonly [impl]?: unknown })[impl] : value
    if (part instanceof QueryPart && (part as { readonly [isSelectQueryObject]?: true })[isSelectQueryObject] === true) {
        return part as InlineSelectData
    }
    return undefined
}

function resultColumnOfInlineSelect(selectData: SelectData): NodeValueSource {
    if (selectData.__asInlineAggregatedArrayValue) {
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'unexpected value' }, 'Unexpected inline aggregated array value')
    } else if (selectData.__oneColumn) {
        const result = selectData.columns['result']
        if (!isValueSource(result)) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'invalid result column' }, 'Result column for a select one column not found')
        }
        return __asNodeValueSource(result)
    } else {
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'unexpected value' }, 'Unexpected inline select')
    }
}
