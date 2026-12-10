import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation, SelectData, SqlBuilderForWalks } from '../sqlBuilders/SqlBuilder.js'
import type { OptionalType } from '../typeSystem/valueSource.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { ValueSourceNode, type NodeValueSource, type ValueSourceOf, asNodeValueSource, keepAggregatedArrayShape, newValueSource } from './ValueSourceNode.js'
import { isValueSource } from './valueSourceRoot.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { operandOf, type Search, type TablesOfTheWalk, type ColumnsOfTheWalk, type ReferencesToTheSelect } from './queryPart.js'
import { SelectQueryData } from './QueryData.js'

/** What a select used as a value, or as the operand of an `in`, gives the node: the data of the select, which says its SQL and what it reaches */
export type InlineSelectData = SelectData & SelectQueryData

/** A select of one column used as a value */
export class InlineSelectNode extends ValueSourceNode {
    readonly selectData: InlineSelectData

    constructor(optionalType: OptionalType, selectData: InlineSelectData) {
        super(optionalType)
        this.selectData = selectData
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder.inlineSelectAsValue(this.selectData, context)
    }
    override toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder.inlineSelectAsValueForCondition(this.selectData, context)
    }
    override operationName(): keyof SqlOperation {
        return 'inlineSelectAsValue'
    }
    override addWiths(sqlBuilder: SqlBuilderForWalks, withs: AnyTableOrView[]): void {
        addInlineQueryWiths(sqlBuilder, withs, this.selectData)
    }
    override registerTableOrView(sqlBuilder: SqlBuilderForWalks, requiredTablesOrViews: Set<AnyTableOrView>, tablesOfTheWalk: TablesOfTheWalk): void {
        this.selectData.registerTableOrView(sqlBuilder, requiredTablesOrViews, tablesOfTheWalk)
    }
    override registerRequiredColumn(
        sqlBuilder: SqlBuilderForWalks,
        requiredColumns: Set<DBColumn>,
        onlyForTablesOrViews: Set<AnyTableOrView>,
        columnsOfTheWalk: ColumnsOfTheWalk,
    ): void {
        this.selectData.registerRequiredColumn(sqlBuilder, requiredColumns, onlyForTablesOrViews, columnsOfTheWalk)
    }
    override getOldValues(sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return this.selectData.getOldValues(sqlBuilder)
    }
    override getValuesForInsert(sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return this.selectData.getValuesForInsert(sqlBuilder)
    }
    override isAllowed(sqlBuilder: SqlBuilderForWalks, referencesToTheSelect: ReferencesToTheSelect): boolean {
        return this.selectData.isAllowed(sqlBuilder, referencesToTheSelect)
    }
    override contains(sqlBuilder: SqlBuilderForWalks, search: Search): boolean {
        if (search.selects === 'skip') {
            return false // it aggregates its own rows
        }
        return this.selectData.contains(sqlBuilder, search)
    }
}

export type InlineSelectValueSource = ValueSourceOf<InlineSelectNode>

export function newInlineSelectValueSource(selectData: InlineSelectData, required: boolean, typeClass: DataTypeClass): NodeValueSource {
    const vs = newValueSource(typeClass, new InlineSelectNode(required ? 'required' : 'optional', selectData))
    // A select of one column used as a value is that column: an aggregated array keeps its shape
    keepAggregatedArrayShape(vs, resultColumnOfInlineSelect(selectData))
    return vs
}

/**
 * The withs a select used as a value brings to the query that holds it: the ones it uses, except the ones it takes from
 * the outer query (outerTablesOrViews), the ones already there, and the ones that depend on the outer query
 * (hasExternalDependencies of its `[impl]`), which stay inside the select; but a recursive one, with the withs it reads,
 * where the SQL builder writes it near the query it refers to (sqlBuilders/README.md, "`with`")
 */
export function addInlineQueryWiths(sqlBuilder: SqlBuilderForWalks, withs: AnyTableOrView[], selectData: InlineSelectData): void {
    const withViews: AnyTableOrView[] = []
    const outerTablesOrViews = selectData.outerTablesOrViews || []
    selectData.addWiths(sqlBuilder, withViews)
    for (let i = 0, length = withViews.length; i < length; i++) {
        const withView = withViews[i]!
        if (outerTablesOrViews.includes(withView)) {
            continue
        }
        if (withs.includes(withView)) {
            continue
        }
        const withViewImpl = tableOrViewImplOf(withView)
        if (
            withViewImpl.hasExternalDependencies &&
            !(withViewImpl.isRecursiveWithOfTheOuterQuery() && selectData.sqlBuilder.writesRecursiveWithsNearTheQueryTheyReferTo())
        ) {
            continue
        }
        withViewImpl.addWiths(sqlBuilder, withs)
    }
}

/**
 * The data of a select, when the value is a select (the query the user holds, or its data): the operand of an `in` can
 * be one. The only spelling of the question "is it a select?" (see src/CONVENTIONS.md, section 5)
 */
export function selectDataOf(value: unknown): InlineSelectData | undefined {
    const part = operandOf(value)
    if (part instanceof SelectQueryData) {
        return part as unknown as InlineSelectData
    }
    return undefined
}

function resultColumnOfInlineSelect(selectData: SelectData): NodeValueSource {
    if (selectData.asInlineAggregatedArrayValue) {
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'unexpected value' }, 'Unexpected inline aggregated array value')
    } else if (selectData.oneColumn) {
        const result = selectData.columns['result']
        if (!isValueSource(result)) {
            throw new TsSqlProcessingError(
                { reason: 'INTERNAL', internalErrorType: 'invalid result column' },
                'Result column for a select one column not found',
            )
        }
        return asNodeValueSource(result)
    } else {
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'unexpected value' }, 'Unexpected inline select')
    }
}
