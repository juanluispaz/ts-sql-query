import type { SelectColumnSql, SqlBuildContext } from './SqlBuildContext.js'
import { RawFragmentImpl } from '../nodes/RawFragmentImpl.js'
import type { OrderByMode } from '../expressions/select.js'
import type {
    SqlBuilder,
    SelectData,
    PlainSelectData,
    CompoundSelectData,
    WithQueryData,
    CompoundOperator,
    JoinData,
    QueryColumns,
    FlatQueryColumns,
    WithSelectData,
    WithValuesData,
    OrderByEntry,
} from './SqlBuilder.js'
import { getWithData, withDataOf, isWithValuesData } from './queryData.js'
import { flattenQueryColumns, getQueryColumn, hasAggregationQueryColumns, isUsableValue } from '../tables/queryColumns.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import { DefaultPart } from '../nodes/Default.js'
import { type DBColumn, getColumnOfObject } from '../tables/Column.js'
import { columnPathsOf } from '../tables/columnPaths.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { CustomBooleanTypeAdapter } from '../typeAdapters/TypeAdapter.js'
import { asDBColumnValueSource, ColumnNode } from '../nodes/column.js'
import { asNodeValueSource, ValueSourceNode, nodeOf } from '../nodes/ValueSourceNode.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { TsSqlError, TsSqlProcessingError } from '../errors/TsSqlError.js'
import { SqlOperation0Node } from '../nodes/operations.js'
import type { AggregateValueAsArrayNode } from '../nodes/aggregatedArrays.js'
import type { AnyValueSource, AggregatedArrayColumnsObject } from '../typeSystem/valueSource.js'
import { isBooleanValueSource, isStringValueSource } from '../typeSystem/sqlFamilyQuestions.js'
import { isUuidTextValueSource } from './uuidTextSql.js'
import { classOf, adaptedTypeClassOf, typeAdapterOfValueSource } from '../nodes/adaptedTypeClass.js'
import { isDurationClass, isUuidTextClass, isZonedDateTimeClass } from '../typeSystem/familyQuestions.js'
import { registeredDataType } from '../typeSystem/dataTypeRegistry.js'
import { ValuesImpl, tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { AbstractTemporalSqlBuilder } from './AbstractTemporalSqlBuilder.js'
import { SqlPart, operandOf } from '../nodes/queryPart.js'
import { impl } from '../nodes/impl.js'
import type { ConnectionConfiguration } from '../queryRunners/QueryRunner.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { propertyOf } from '../objects/plainObjects.js'

function isIntersectOperator(operator: CompoundOperator): boolean {
    return operator === 'intersect' || operator === 'intersectAll'
}

/**
 * The name of the column of the select that is the value source given, or the text of the same uuid (`asString()` of
 * the same value source); undefined when there is none
 */
function selectColumnNameOf(columns: QueryColumns, valueSource: AnyValueSource, prefix: string): string | undefined {
    for (const property in columns) {
        const column = columns[property]
        if (!isUsableValue(column, columns)) {
            continue
        }
        const name = prefix ? prefix + '.' + property : property
        if (isValueSource(column)) {
            if (column === valueSource || isTextOfTheSameUuid(column, valueSource)) {
                return name
            }
        } else {
            const result = selectColumnNameOf(column, valueSource, name)
            if (result !== undefined) {
                return result
            }
        }
    }
    return undefined
}

function isTextOfTheSameUuid(a: AnyValueSource, b: AnyValueSource): boolean {
    if (!isUuidTextClass(classOf(a)) || !isUuidTextClass(classOf(b))) {
        return false
    }
    const nodeA = nodeOf(a)
    const nodeB = nodeOf(b)
    return (
        nodeA instanceof SqlOperation0Node &&
        nodeB instanceof SqlOperation0Node &&
        nodeA.operation === '_asString' &&
        nodeB.operation === '_asString' &&
        nodeA.receiver === nodeB.receiver
    )
}

/** The column of that name is the text of a uuid in every arm of the query */
function isUuidTextInEveryArm(select: SelectData, name: string): boolean {
    if (select.type === 'compound') {
        return isUuidTextInEveryArm(select.firstQuery, name) && isUuidTextInEveryArm(select.secondQuery, name)
    }
    return isUuidTextValueSource(getQueryColumn(select.columns, name))
}

/** The flattened columns of each arm of a compound query, in order */
function collectFlatColumnsOfArms(select: SelectData, arms: FlatQueryColumns[]): void {
    if (select.type === 'compound') {
        collectFlatColumnsOfArms(select.firstQuery, arms)
        collectFlatColumnsOfArms(select.secondQuery, arms)
    } else {
        const columns: FlatQueryColumns = {}
        flattenQueryColumns(select.columns, columns, '')
        arms.push(columns)
    }
}

/** An entry of an order by as an operand: the column it names written where it is used, again in each place (see _appendOrderByColumnForExpression) */
class OrderByEntryOperand extends SqlPart {
    readonly entry: OrderByEntry
    readonly query: SelectData
    constructor(entry: OrderByEntry, query: SelectData) {
        super()
        this.entry = entry
        this.query = query
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext): string {
        return sqlBuilder._appendOrderByColumnForExpression(this.entry, this.query, context)
    }
}

export abstract class AbstractSelectSqlBuilder<CONFIG extends ConnectionConfiguration = ConnectionConfiguration> extends AbstractTemporalSqlBuilder<CONFIG> {
    protected _buildWith(withData: WithQueryData, context: SqlBuildContext): string {
        let withs = withData.withs
        if (context.withGenerated) {
            if (context.generateExternalWith) {
                const allWiths = withData.withs
                withs = []
                for (let i = 0, length = allWiths.length; i < length; i++) {
                    const value = allWiths[i]!
                    if (tableOrViewImplOf(value).hasExternalDependencies) {
                        withs.push(value)
                    }
                }
                context.generateExternalWith = false
            } else {
                return ''
            }
        } else {
            context.withGenerated = true
        }

        if (withs.length <= 0) {
            context.withGeneratedFinished = true
            return ''
        }
        let result = ''
        let recursive = false
        for (let i = 0, length = withs.length; i < length; i++) {
            const withView = getWithData(withs[i]!)
            if (isWithValuesData(withView)) {
                const values = this._buildWithValues(withView, context)
                if (values) {
                    if (result) {
                        result += ', '
                    }
                    result += values
                }
                continue
            }
            const customization = withView.selectData.customization
            if (result) {
                result += ', '
            }
            result += this._escape(this._tableOrViewName(withView, context), false)
            result += this._appendWithColumns(withView, context)
            result += ' as '
            if (customization && customization.beforeWithQuery) {
                result += this._appendRawFragment(customization.beforeWithQuery, context) + ' '
            }
            result += '('
            result += this._buildSelect(withView.selectData, context)
            result += ')'
            if (customization && customization.afterWithQuery) {
                result += ' ' + this._appendRawFragment(customization.afterWithQuery, context)
            }
            recursive = recursive || !!withView.recursive
        }
        context.withGeneratedFinished = true
        return this._appendWithKeyword(recursive) + ' ' + result + ' '
    }
    protected _buildWithValues(withValues: WithValuesData, context: SqlBuildContext) {
        let result = this._escape(withValues.name, false)
        let columns = ''
        const columnNames = columnPathsOf(withValues.tableOrView)
        for (let i = 0, length = columnNames.length; i < length; i++) {
            const columnName = columnNames[i]!
            const column = getColumnOfObject(withValues.tableOrView, columnName)
            if (!column) {
                continue
            }
            if (columns) {
                columns += ', '
            }
            const nodeColumn = asDBColumnValueSource(column)
            columns += this._appendColumnAlias(nodeColumn[impl].name, context)
        }
        result += '(' + columns + ')'
        result += ' as (values '

        const values = withValues.values
        let valuesSql = ''
        for (let i = 0, length = values.length; i < length; i++) {
            if (valuesSql) {
                valuesSql += ', '
            }
            const value = values[i]!
            let valueSql = ''
            const columnNames = columnPathsOf(withValues.tableOrView)
            for (let j = 0, length = columnNames.length; j < length; j++) {
                const columnName = columnNames[j]!
                const column = getColumnOfObject(withValues.tableOrView, columnName)
                if (!column) {
                    continue
                }
                if (valueSql) {
                    valueSql += ', '
                }
                valueSql += this._appendSetValue(columnName, i, column, propertyOf(value, columnName), context)
            }
            valuesSql += this._withValuesRowConstructorKeyword() + '(' + valueSql + ')'
        }
        result += valuesSql
        result += ')'
        return result
    }
    protected _withValuesRowConstructorKeyword(): string {
        return ''
    }
    protected _appendWithColumns(_withData: WithSelectData, _context: SqlBuildContext): string {
        return ''
    }
    protected _appendWithKeyword(recursive: boolean): string {
        if (recursive) {
            return 'with recursive'
        }
        return 'with'
    }
    _inlineSelectAsValue(query: SelectData, context: SqlBuildContext): string {
        const result = '(' + this._buildInlineSelect(query, context) + ')'
        return result
    }
    _inlineSelectAsValueForCondition(query: SelectData, context: SqlBuildContext): string {
        const result = '(' + this._buildInlineSelect(query, context) + ')'
        return result
    }
    _buildInlineSelect(query: SelectData, context: SqlBuildContext): string {
        const oldWithGeneratedFinished = context.withGeneratedFinished
        const oldGenerateExternalWith = context.generateExternalWith
        // The and / or of the inner where belong to the inner query: an or around
        // `exists(select … where a and b)` must not see them as its own operand's
        const oldResultingOperation = context.resultingOperation
        context.generateExternalWith = true
        context.withGeneratedFinished = false
        const result = this._buildSelectWithColumnsInfo(query, context, {}, false)
        context.withGeneratedFinished = oldWithGeneratedFinished
        context.generateExternalWith = oldGenerateExternalWith
        context.resultingOperation = oldResultingOperation
        return result
    }
    _buildSelect(query: SelectData, context: SqlBuildContext): string {
        this._ensureRootQuery(query, context)
        const isOutermostQuery = this._isCurrentRootQuery(query, context)
        const result = this._buildSelectWithColumnsInfo(query, context, {}, isOutermostQuery)
        this._resetRootQuery(query, context)
        return result
    }
    private _appendCompoundOperator(compoundOperator: CompoundOperator, _context: SqlBuildContext): string {
        switch (compoundOperator) {
            case 'union':
                return ' union '
            case 'unionAll':
                return ' union all '
            case 'intersect':
                return ' intersect '
            case 'intersectAll':
                return ' intersect all '
            case 'except':
            case 'minus':
                return ' ' + this._exceptKeyword() + ' '
            case 'exceptAll':
            case 'minusAll':
                return ' ' + this._exceptKeyword() + ' all '
            default:
                throw new TsSqlProcessingError(
                    { reason: 'INTERNAL', internalErrorType: 'invalid compound operator', operator: compoundOperator },
                    'Invalid compound operator: ' + valueForMessage(compoundOperator),
                )
        }
    }
    protected _exceptKeyword(): string {
        return 'except'
    }
    // The operators compose as the code reads, which no database does: README.md, "Compound selects"
    protected _compoundOperandNeedsGrouping(operand: SelectData, position: 'first' | 'second', operator: CompoundOperator): boolean {
        if (operand.type !== 'compound') {
            return false
        }
        if (position === 'second') {
            return true
        }
        return this._compoundIntersectHasPrecedence() && isIntersectOperator(operator) && !isIntersectOperator(operand.compoundOperator)
    }
    protected _compoundIntersectHasPrecedence(): boolean {
        return true
    }
    protected _buildSelectWithColumnsInfoForCompound(
        query: SelectData,
        context: SqlBuildContext,
        columnsForInsert: { [name: string]: DBColumn | undefined },
        isOutermostQuery: boolean,
        needsGrouping: boolean,
    ): string {
        const result = this._buildSelectWithColumnsInfo(query, context, columnsForInsert, isOutermostQuery)
        if (needsGrouping || query.limit !== undefined || query.offset !== undefined || this._hasOrderBy(query)) {
            return this._wrapCompoundArm(result, context)
        }
        return result
    }
    /** An arm of a compound query that must be read apart: it orders, limits, or goes before another operator */
    protected _wrapCompoundArm(arm: string, _context: SqlBuildContext): string {
        return '(' + arm + ')'
    }
    /** The query has an order by: its entries or a customization of the order by */
    protected _hasOrderBy(query: SelectData): boolean {
        return !!(query.orderBy || query.customization?.beforeOrderByItems || query.customization?.afterOrderByItems)
    }
    protected _buildFromJoins(
        tables: AnyTableOrView[] | undefined,
        joins: JoinData[] | undefined,
        requiredTablesOrViews: Set<AnyTableOrView> | undefined,
        context: SqlBuildContext,
    ): string {
        let fromJoins = ''

        if (tables && tables.length > 0) {
            let requireComma = false
            for (let i = 0, length = tables.length; i < length; i++) {
                if (requireComma) {
                    fromJoins += ', '
                }
                fromJoins += this._appendTableOrViewName(tables[i]!, context)
                requireComma = true
            }
        }

        if (!joins || joins.length <= 0) {
            return fromJoins
        }

        for (let i = 0, length = joins.length; i < length; i++) {
            const join = joins[i]!

            if (join.optional) {
                if (!requiredTablesOrViews!.has(join.tableOrView)) {
                    continue
                }
            }

            switch (join.joinType) {
                case 'join':
                    fromJoins += ' join '
                    break
                case 'innerJoin':
                    fromJoins += ' inner join '
                    break
                case 'leftJoin':
                    fromJoins += ' left join '
                    break
                case 'leftOuterJoin':
                    fromJoins += ' left outer join '
                    break
                default:
                    throw new TsSqlProcessingError(
                        { reason: 'INTERNAL', internalErrorType: 'invalid join type', joinType: join.joinType },
                        'Invalid join type: ' + valueForMessage(join.joinType),
                    )
            }
            fromJoins += this._appendTableOrViewName(join.tableOrView, context)
            // A dynamic condition can end up empty (`dynamicOn()` without conditions, or only IfValue conditions
            // without value): it means no restriction, but most databases require the ON clause
            const onCondition = join.on ? this._appendConditionSql(join.on, context, false) : ''
            const joinedWith = onCondition ? undefined : withDataOf(join.tableOrView)
            if (joinedWith && !isWithValuesData(joinedWith) && joinedWith.ignoreWith) {
                // The join with the recursive query (the view built by recursiveUnion*) is what links each level
                // with the previous one. Without it every row of the table joins every row of the previous level:
                // union returns every row of the table, and union all never ends (or the database aborts it)
                throw new TsSqlProcessingError({ reason: 'MISSING_RECURSIVE_CONDITION' }, 'No join condition with the recursive query generated')
            }
            fromJoins += ' on ' + (onCondition || this._trueValueForCondition())
        }

        return fromJoins
    }
    protected _appendGroupBySelectColumn(_entry: AnyValueSource, selectColumn: SelectColumnSql, _context: SqlBuildContext, _isOutermostQuery: boolean): string {
        // A group by entry named by its column of the select (`groupBy('level')`): not by its alias, which the database
        // resolves against the columns of the from first (README.md, "A plain select"). The databases whose placeholders
        // can be repeated override it
        if (selectColumn.paramsStart === selectColumn.paramsEnd) {
            return selectColumn.sql
        }
        return this._appendGroupByPosition(selectColumn)
    }
    _appendSelectColumnReference(column: AnyValueSource, context: SqlBuildContext): string {
        // A column of the select the having refers to (having(columns => ...))
        const selectColumn = context.selectColumnsSql?.get(column)
        if (!selectColumn) {
            return this._appendSql(nodeOf(column), context, false)
        }
        return this._appendSelectColumnReferenceSql(selectColumn, context)
    }
    _appendSelectColumnReferenceForCondition(column: AnyValueSource, context: SqlBuildContext): string {
        // A boolean column of the select used as a condition of the having: the value the select list writes is
        // a condition too
        return this._appendSelectColumnReference(column, context)
    }
    protected _appendSelectColumnReferenceSql(selectColumn: SelectColumnSql, _context: SqlBuildContext): string {
        // The same SQL as the select list, with the same parameters: the same expression for the database
        return selectColumn.sql
    }
    private _appendGroupByPosition(selectColumn: SelectColumnSql): string {
        return '' + selectColumn.position
    }
    protected _buildSelectGroupBy(
        query: PlainSelectData,
        context: SqlBuildContext,
        isOutermostQuery: boolean,
        selectColumnsSql?: Map<AnyValueSource, SelectColumnSql>,
    ): string {
        const groupBy = query.groupBy
        if (groupBy.length <= 0) {
            return ''
        }
        let result = ' group by '
        for (let i = 0, length = groupBy.length; i < length; i++) {
            if (i > 0) {
                result += ', '
            }
            const entry = groupBy[i]!
            // Only an entry the user named by its select column refers to that column; an expression is written as is
            const selectColumn = query.groupByColumnNames?.has(entry) ? selectColumnsSql?.get(entry) : undefined
            if (selectColumn) {
                result += this._appendGroupBySelectColumn(entry, selectColumn, context, isOutermostQuery)
            } else {
                result += this._appendSelectColumn(entry, context, undefined, isOutermostQuery)
            }
        }
        return result
    }
    /** The two queries of a compound query joined by its operator, without its order by and its limit */
    protected _buildCompoundCore(
        query: CompoundSelectData,
        context: SqlBuildContext,
        columnsForInsert: { [name: string]: DBColumn | undefined },
        isOutermostQuery: boolean,
    ): string {
        if (this._uuidTextKeepsTheUuidType()) {
            const uuidTexts = this._uuidTextsMixedWithOtherTexts(query)
            if (uuidTexts) {
                const previous = context.uuidTextsAsText
                if (previous) {
                    for (const value of previous) {
                        uuidTexts.add(value)
                    }
                }
                context.uuidTextsAsText = uuidTexts
                try {
                    return this._buildCompoundCoreArms(query, context, columnsForInsert, isOutermostQuery)
                } finally {
                    context.uuidTextsAsText = previous
                }
            }
        }
        return this._buildCompoundCoreArms(query, context, columnsForInsert, isOutermostQuery)
    }
    /**
     * The text of a uuid received in a column of the result (`asString()`) is lowered by the library: the database
     * gives it in upper case (SQL Server)
     */
    _lowerCaseUuidTextReceived(): boolean {
        return false
    }
    /** The uuid texts of the columns of the arms of a compound query where another arm has a text that isn't a uuid */
    private _uuidTextsMixedWithOtherTexts(query: CompoundSelectData): Set<AnyValueSource> | undefined {
        const arms: FlatQueryColumns[] = []
        collectFlatColumnsOfArms(query, arms)
        let result: Set<AnyValueSource> | undefined
        for (const name in arms[0]) {
            let uuidText = false
            let otherText = false
            for (let i = 0, length = arms.length; i < length; i++) {
                const value = arms[i]![name]
                if (value) {
                    if (isUuidTextValueSource(value)) {
                        uuidText = true
                    } else {
                        otherText = true
                    }
                }
            }
            if (uuidText && otherText) {
                for (let i = 0, length = arms.length; i < length; i++) {
                    const value = arms[i]![name]
                    if (value && isUuidTextValueSource(value)) {
                        if (!result) {
                            result = new Set()
                        }
                        result.add(value)
                    }
                }
            }
        }
        return result
    }
    private _buildCompoundCoreArms(
        query: CompoundSelectData,
        context: SqlBuildContext,
        columnsForInsert: { [name: string]: DBColumn | undefined },
        isOutermostQuery: boolean,
    ): string {
        let compoundCore = ''
        compoundCore += this._buildSelectWithColumnsInfoForCompound(
            query.firstQuery,
            context,
            columnsForInsert,
            isOutermostQuery,
            this._compoundOperandNeedsGrouping(query.firstQuery, 'first', query.compoundOperator),
        )
        compoundCore += this._appendCompoundOperator(query.compoundOperator, context)
        compoundCore += this._buildSelectWithColumnsInfoForCompound(
            query.secondQuery,
            context,
            columnsForInsert,
            isOutermostQuery,
            this._compoundOperandNeedsGrouping(query.secondQuery, 'second', query.compoundOperator),
        )
        return compoundCore
    }
    protected _buildSelectWithColumnsInfo(
        query: SelectData,
        context: SqlBuildContext,
        columnsForInsert: { [name: string]: DBColumn | undefined },
        isOutermostQuery: boolean,
    ): string {
        const oldSafeTableOrView = context.safeTableOrView
        const oldWithGenerated = context.withGenerated
        const oldWithGeneratedFinished = context.withGeneratedFinished
        const oldAggregateArrayWrapped = context.aggregateArrayWrapped
        // A select inside the order by of a wrapper orders by its own columns, not by the aliases of the wrapper
        const oldOrderByOnWrapper = context.orderByOnWrapper
        context.orderByOnWrapper = false
        const oldNamesResultColumns = context.namesResultColumns
        context.namesResultColumns = isOutermostQuery

        const customization = query.customization
        const needAggregateArrayWrapper = this._needsAggregateArrayWrapper(query, context)
        const aggregateId = needAggregateArrayWrapper ? context.generateUnique() : 0

        if (query.type === 'compound') {
            this._setSafeTableOrView(context, undefined)

            let selectQuery = ''

            if (needAggregateArrayWrapper) {
                selectQuery += this._appendAggregateArrayWrapperBegin(query, context, aggregateId)
                context.aggregateArrayWrapped = true
            }

            if (customization && customization.beforeQuery) {
                selectQuery += this._appendRawFragment(customization.beforeQuery, context) + ' '
            }

            selectQuery += this._buildWith(query, context)

            const emitOrderBy = !query.asInlineAggregatedArrayValue || !this._supportOrderByWhenAggregateArray() || context.aggregateArrayWrapped
            // The columns of the outermost compound are converted over a query that wraps it, never in its arms
            const conversionWrap = isOutermostQuery && !context.resultConversionDeferred && this._needsResultConversionWrap(query, context)
            const wrapCompoundOrderBy = (emitOrderBy && this._needsCompoundOrderByWrap(query)) || conversionWrap

            const oldResultConversionDeferred = context.resultConversionDeferred
            const oldResultConversionWithAllColumns = context.resultConversionWithAllColumns
            if (conversionWrap) {
                context.resultConversionDeferred = true
                context.resultConversionWithAllColumns = this._hasCustomizedColumns(query)
            }
            const compoundCore = this._buildCompoundCore(query, context, columnsForInsert, isOutermostQuery)
            context.resultConversionDeferred = oldResultConversionDeferred

            if (wrapCompoundOrderBy) {
                const wrapperAlias = 'o_' + context.generateUnique() + '_'
                selectQuery +=
                    'select ' +
                    (conversionWrap ? this._appendResultConversionWrapperColumns(query, context, wrapperAlias) : '*') +
                    ' from (' +
                    compoundCore +
                    ')'
                selectQuery += this._supportTableAliasWithAs() ? ' as ' + wrapperAlias : ' ' + wrapperAlias
                if (emitOrderBy) {
                    const oldSafeTableOrViewInOrderBy = context.safeTableOrView
                    const oldResultConversionWrapperAlias = context.resultConversionWrapperAlias
                    const oldOrderByOnWrapper = context.orderByOnWrapper
                    this._setSafeTableOrView(context, undefined)
                    context.resultConversionWrapperAlias = conversionWrap ? wrapperAlias : undefined
                    context.orderByOnWrapper = true
                    selectQuery += this._buildSelectOrderBy(query, context)
                    context.orderByOnWrapper = oldOrderByOnWrapper
                    context.resultConversionWrapperAlias = oldResultConversionWrapperAlias
                    this._setSafeTableOrView(context, oldSafeTableOrViewInOrderBy)
                }
            } else {
                selectQuery += compoundCore
                if (emitOrderBy) {
                    const oldSafeTableOrViewInOrderBy = context.safeTableOrView
                    this._setSafeTableOrView(context, undefined)
                    selectQuery += this._buildSelectOrderBy(query, context)
                    this._setSafeTableOrView(context, oldSafeTableOrViewInOrderBy)
                }
            }
            context.resultConversionWithAllColumns = oldResultConversionWithAllColumns
            if (!query.asInlineAggregatedArrayValue || !this._supportLimitWhenAggregateArray() || context.aggregateArrayWrapped) {
                selectQuery += this._buildSelectLimitOffset(query, context)
            }

            selectQuery += this._buildSelectAsAggregatedArray(query, context)

            if (customization && customization.afterQuery) {
                selectQuery += ' ' + this._appendRawFragment(customization.afterQuery, context)
            }

            if (needAggregateArrayWrapper) {
                selectQuery += this._appendAggregateArrayWrapperEnd(query, context, aggregateId)
            }

            this._setSafeTableOrView(context, oldSafeTableOrView)
            context.withGenerated = oldWithGenerated
            context.withGeneratedFinished = oldWithGeneratedFinished
            context.aggregateArrayWrapped = oldAggregateArrayWrapped
            context.orderByOnWrapper = oldOrderByOnWrapper
            context.namesResultColumns = oldNamesResultColumns
            return selectQuery
        }

        // Inside a subquery the fake names (the columns pre-projected into the `_old_` subquery of an update) apply
        // only to the outer tables the subquery references, the ones it declares in subSelectUsing; its own tables
        // keep their names.
        const subSelectUsing = query.subSelectUsing
        const oldFakeNameOf = context.fakeNamesOf
        if (oldFakeNameOf) {
            if (subSelectUsing) {
                const newFakeNameOf = new Set<AnyTableOrView>()
                for (let i = 0, length = subSelectUsing.length; i < length; i++) {
                    const v = subSelectUsing[i]!
                    if (oldFakeNameOf.has(v)) {
                        newFakeNameOf.add(v)
                    }
                }
                if (newFakeNameOf.size > 0) {
                    context.fakeNamesOf = newFakeNameOf
                } else {
                    context.fakeNamesOf = undefined
                }
            } else {
                context.fakeNamesOf = undefined
            }
        }

        const tables = query.tablesOrViews
        const tablesLength = tables.length
        const joins = query.joins

        const requiredTablesOrViews = query.requiredTablesOrViews
        let hasJoins = false
        for (let i = 0, length = joins.length; i < length; i++) {
            const join = joins[i]!

            if (join.optional) {
                if (!requiredTablesOrViews!.has(join.tableOrView)) {
                    continue
                }
            }
            hasJoins = true
            break
        }

        if (tablesLength === 1 && !hasJoins) {
            this._setSafeTableOrView(context, tables[0])
        } else {
            this._setSafeTableOrView(context, undefined)
        }

        let selectQuery = ''

        if (needAggregateArrayWrapper) {
            selectQuery += this._appendAggregateArrayWrapperBegin(query, context, aggregateId)
            context.aggregateArrayWrapped = true
        }

        if (customization && customization.beforeQuery) {
            selectQuery += this._appendRawFragment(customization.beforeQuery, context) + ' '
        }

        selectQuery += this._buildWith(query, context)
        const selectStart = selectQuery.length
        selectQuery += 'select '

        if (customization && customization.afterSelectKeyword) {
            selectQuery += this._appendRawFragment(customization.afterSelectKeyword, context) + ' '
        }

        const columns: FlatQueryColumns = {}
        flattenQueryColumns(query.columns, columns, '')

        // The distinct of an aggregated array whose values are converted, applied to the values: see
        // `_getDistinctAggregatedArrayToWrap`
        const distinctAggregatedArray = this._getDistinctAggregatedArrayToWrap(query, columns)

        if (query.distinct || distinctAggregatedArray) {
            selectQuery += 'distinct '
        }

        if (customization && customization.beforeColumns) {
            selectQuery += this._appendRawFragment(customization.beforeColumns, context) + ' '
        }

        // An order by written over a query that wraps the select; the columns of the outermost select are converted
        // there when they can't be converted in the select itself
        const emitOrderBy = !query.asInlineAggregatedArrayValue || !this._supportOrderByWhenAggregateArray() || context.aggregateArrayWrapped
        const distinctConversionWrap = isOutermostQuery && !needAggregateArrayWrapper && this._needsDistinctConversionWrap(query, columns, context)
        const conversionOnWrapper =
            distinctConversionWrap ||
            (isOutermostQuery &&
                !context.resultConversionDeferred &&
                this._hasConvertedResultColumn(columns, context) &&
                emitOrderBy &&
                !needAggregateArrayWrapper &&
                this._needsSelectOrderByWrap(query, context))
        const convertColumns = isOutermostQuery && !conversionOnWrapper && !context.resultConversionDeferred
        const oldResultConversionWithAllColumns = context.resultConversionWithAllColumns
        if (conversionOnWrapper) {
            context.resultConversionWithAllColumns = this._hasCustomizedColumns(query)
        }
        // The columns the query that wraps this select converts, when it passes on every column, have another alias here
        const innerAliases = isOutermostQuery && !convertColumns && context.resultConversionWithAllColumns

        // The columns of the select are the values of the JSON of an aggregated array
        const selectOfAggregatedArrayValues = !isOutermostQuery && this._isSelectOfAggregatedArrayValues(query)
        // The SQL of each column of the select, for the group by, the having, the distinct and the order by that refer to it
        const selectColumnsSql =
            query.groupBy.length > 0 || query.having || query.distinct || (query.orderBy && query.orderBy.length > 0)
                ? new Map<AnyValueSource, SelectColumnSql>()
                : undefined
        if (distinctAggregatedArray) {
            selectQuery += this._appendDistinctAggregatedArrayValues(distinctAggregatedArray.aggregatedArrayColumns, context)
        } else if (needAggregateArrayWrapper || !this._needsAggregateArrayColumnsTransformation(query, context)) {
            let requireComma = false
            let position = 0
            for (const property in columns) {
                if (requireComma) {
                    selectQuery += ', '
                }
                position++
                const columnForInsert = columnsForInsert[property]
                const paramsStart = context.params.length
                const columnSql = this._appendSelectColumn(columns[property]!, context, columnForInsert, isOutermostQuery)
                if (selectColumnsSql && !columnForInsert) {
                    selectColumnsSql.set(columns[property]!, { sql: columnSql, name: property, position, paramsStart, paramsEnd: context.params.length })
                }
                if (convertColumns && !columnForInsert) {
                    selectQuery += this._appendResultColumnProjection(columns[property]!, columnSql, context)
                } else if (selectOfAggregatedArrayValues) {
                    selectQuery += this._appendAggregatedArrayValueProjection(columns[property]!, columnSql, context)
                } else {
                    selectQuery += columnSql
                }
                if (property) {
                    if (innerAliases && !columnForInsert && this._isConvertedResultColumn(columns[property]!, context)) {
                        selectQuery += ' as ' + this._appendColumnAlias(this._resultConversionInnerAlias(property), context)
                    } else if (isOutermostQuery) {
                        selectQuery += ' as ' + this._appendResultColumnAlias(position - 1, property, context)
                    } else {
                        selectQuery += ' as ' + this._appendColumnAlias(property, context)
                    }
                }
                requireComma = true
            }
        } else {
            let aggregatedArrayColumns
            if (query.oneColumn) {
                aggregatedArrayColumns = query.columns['result']
                if (!aggregatedArrayColumns) {
                    throw new TsSqlProcessingError(
                        { reason: 'INTERNAL', internalErrorType: 'invalid result column' },
                        'Result column for a select one column not found',
                    )
                }
            } else {
                aggregatedArrayColumns = query.columns
            }
            selectQuery += this._appendAggregateArrayColumns(aggregatedArrayColumns, false, context, query)
        }

        if (tablesLength <= 0) {
            selectQuery += this._fromNoTable()
        } else {
            selectQuery += ' from '
            selectQuery += this._buildFromJoins(tables, joins, query.requiredTablesOrViews, context)
        }

        const where = query.where
        if (where) {
            const whereCondition = this._appendConditionSql(where, context, false)
            if (whereCondition) {
                selectQuery += ' where ' + whereCondition
            }
        }

        // Oracle recursive
        const startWith = query.startWith
        if (startWith) {
            const startWithCondition = this._appendConditionSql(startWith, context, false)
            if (startWithCondition) {
                selectQuery += ' start with ' + startWithCondition
            }
        }

        // Oracle recursive
        const connectBy = query.connectBy
        if (connectBy) {
            const connectByCondition = this._appendConditionSql(connectBy, context, false)
            if (!connectByCondition) {
                // Every part of the condition was an IfValue without value. There is no condition with the same
                // meaning: always true walks without end, always false returns only the start rows, and dropping
                // the hierarchical clauses returns every row
                throw new TsSqlProcessingError({ reason: 'MISSING_RECURSIVE_CONDITION' }, 'No connect by condition generated for the hierarchical query')
            } else {
                if (query.connectByNoCycle) {
                    selectQuery += ' connect by nocycle ' + connectByCondition
                } else {
                    selectQuery += ' connect by ' + connectByCondition
                }
            }
        }

        selectQuery += this._buildSelectGroupBy(query, context, isOutermostQuery, selectColumnsSql)

        const having = query.having
        if (having) {
            const oldSelectColumnsSql = context.selectColumnsSql
            context.selectColumnsSql = selectColumnsSql
            const havingCondition = this._appendHavingCondition(having, context)
            context.selectColumnsSql = oldSelectColumnsSql
            if (havingCondition) {
                selectQuery += ' having ' + havingCondition
            }
        }

        if (customization && customization.customWindow) {
            selectQuery += ' window '
            selectQuery += this._appendRawFragment(customization.customWindow, context)
        }

        if (distinctAggregatedArray) {
            // The aggregate over the distinct values, which it converts
            const aggregateId = context.generateUnique()
            const wrapperAlias = 'a_' + aggregateId + '_'
            const property = distinctAggregatedArray.property
            let aggregate = this._appendAggregateArrayWrappedColumns(distinctAggregatedArray.aggregatedArrayColumns, context, aggregateId)
            if (isOutermostQuery) {
                aggregate = this._finalizeAggregatedArrayResult(aggregate)
                if (convertColumns) {
                    aggregate = this._appendResultColumnProjection(columns[property]!, aggregate, context)
                }
            }
            if (property) {
                aggregate += ' as ' + (isOutermostQuery ? this._appendResultColumnAliasOf(property, context) : this._appendColumnAlias(property, context))
            }
            selectQuery =
                selectQuery.substring(0, selectStart) +
                'select ' +
                aggregate +
                ' from (' +
                selectQuery.substring(selectStart) +
                ')' +
                (this._supportTableAliasWithAs() ? ' as ' : ' ') +
                wrapperAlias
        }

        if (emitOrderBy) {
            const oldSafeTableOrViewInOrderBy = context.safeTableOrView
            const oldOrderBySafeTableOrView = context.orderBySafeTableOrView
            const oldSelectColumnsSql = context.selectColumnsSql
            this._setSafeTableOrView(context, undefined)
            context.orderBySafeTableOrView = oldSafeTableOrViewInOrderBy
            context.selectColumnsSql = selectColumnsSql
            // Inside the wrapper of an aggregated array the wrapper converts nothing, but a distinct select still orders only
            // by what it selects
            if (
                distinctConversionWrap ||
                ((!needAggregateArrayWrapper || this._distinctOrdersOnlyBySelectedExpressions()) && this._needsSelectOrderByWrap(query, context))
            ) {
                // The order by can't be written over the select, or the distinct must compare the values: the select is
                // wrapped, and the order by is written over the query that wraps it, where the columns of the select are
                // the columns of the from
                const wrapperAlias = 'o_' + context.generateUnique() + '_'
                selectQuery =
                    selectQuery.substring(0, selectStart) +
                    'select ' +
                    (conversionOnWrapper ? this._appendResultConversionWrapperColumns(query, context, wrapperAlias) : '*') +
                    ' from (' +
                    selectQuery.substring(selectStart) +
                    ')'
                selectQuery += this._supportTableAliasWithAs() ? ' as ' + wrapperAlias : ' ' + wrapperAlias
                const oldOrderByOnWrapper = context.orderByOnWrapper
                const oldResultConversionWrapperAlias = context.resultConversionWrapperAlias
                context.orderByOnWrapper = true
                context.resultConversionWrapperAlias = conversionOnWrapper ? wrapperAlias : undefined
                selectQuery += this._buildSelectOrderBy(query, context)
                context.resultConversionWrapperAlias = oldResultConversionWrapperAlias
                context.orderByOnWrapper = oldOrderByOnWrapper
            } else {
                selectQuery += this._buildSelectOrderBy(query, context)
            }
            context.selectColumnsSql = oldSelectColumnsSql
            context.orderBySafeTableOrView = oldOrderBySafeTableOrView
            this._setSafeTableOrView(context, oldSafeTableOrViewInOrderBy)
        }
        context.resultConversionWithAllColumns = oldResultConversionWithAllColumns
        if (!query.asInlineAggregatedArrayValue || !this._supportLimitWhenAggregateArray() || context.aggregateArrayWrapped) {
            selectQuery += this._buildSelectLimitOffset(query, context)
        }

        selectQuery += this._buildSelectAsAggregatedArray(query, context)

        if (customization && customization.afterQuery) {
            selectQuery += ' ' + this._appendRawFragment(customization.afterQuery, context)
        }

        if (needAggregateArrayWrapper) {
            selectQuery += this._appendAggregateArrayWrapperEnd(query, context, aggregateId)
        }

        this._setSafeTableOrView(context, oldSafeTableOrView)
        context.fakeNamesOf = oldFakeNameOf
        context.withGenerated = oldWithGenerated
        context.withGeneratedFinished = oldWithGeneratedFinished
        context.aggregateArrayWrapped = oldAggregateArrayWrapped
        context.orderByOnWrapper = oldOrderByOnWrapper
        context.namesResultColumns = oldNamesResultColumns
        return selectQuery
    }
    protected _appendSelectColumn(value: AnyValueSource, context: SqlBuildContext, columnForInsert: DBColumn | undefined, isOutermostQuery: boolean): string {
        if (columnForInsert) {
            const sql = this._appendCustomBooleanRemapForColumnIfRequired(columnForInsert, nodeOf(value), context, false)
            if (sql) {
                return sql
            }
        }
        const sql = this._appendColumnValue(value, context, isOutermostQuery)
        if (context.uuidTextsAsText?.has(value)) {
            return this._appendUuidTextAsText(sql)
        }
        return sql
    }
    protected _buildSelectOrderBy(query: SelectData, context: SqlBuildContext): string {
        const customization = query.customization
        let orderByColumns = ''
        if (customization && customization.beforeOrderByItems) {
            orderByColumns += this._appendRawFragment(customization.beforeOrderByItems, context)
        }

        const orderBy = query.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                if (orderByColumns) {
                    orderByColumns += ', '
                }
                orderByColumns += this._appendOrderByEntry(orderBy[i]!, query, context)
            }
        }

        return this._completeSelectOrderBy(orderByColumns, query, context)
    }
    /**
     * The order by clause from the items already written (the customization that goes before them and the entries):
     * it adds the customization that goes after them
     */
    private _completeSelectOrderBy(orderByColumns: string, query: SelectData, context: SqlBuildContext): string {
        const customization = query.customization
        if (customization && customization.afterOrderByItems) {
            if (orderByColumns) {
                orderByColumns += ', '
            }
            orderByColumns += this._appendRawFragment(customization.afterOrderByItems, context)
        }

        if (!orderByColumns) {
            return ''
        }
        if (query.orderingSiblingsOnly) {
            // Oracle recursive
            return ' order siblings by ' + orderByColumns
        } else {
            return ' order by ' + orderByColumns
        }
    }
    private _appendOrderByEntry(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const entryExpression = entry.expression
        if (context.orderByOnWrapper && query.type === 'plain' && isValueSource(entryExpression)) {
            // Over the query that wraps the select only its columns are visible: a value source of the select is its column
            const name = selectColumnNameOf(query.columns, entryExpression, '')
            if (name !== undefined) {
                entry = { expression: name, order: entry.order }
            }
        }
        const ownTerms = this._appendOrderByEntryTerms(entry, query, context)
        if (ownTerms !== undefined) {
            return ownTerms
        }
        const order = entry.order
        if (!order) {
            return this._appendOrderByColumnAlias(entry, query, context)
        }
        if (!this._supportOrderByNullsFirstLast()) {
            return this._appendOrderByEntryEmulatingNulls(entry, order, false, query, context)
        }
        switch (order) {
            case 'asc':
            case 'desc':
            case 'asc nulls first':
            case 'asc nulls last':
            case 'desc nulls first':
            case 'desc nulls last':
                return this._appendOrderByColumnAlias(entry, query, context) + ' ' + order
            case 'insensitive':
            case 'asc insensitive':
            case 'desc insensitive':
            case 'asc nulls first insensitive':
            case 'asc nulls last insensitive':
            case 'desc nulls first insensitive':
            case 'desc nulls last insensitive': {
                let sqlOrder = order.substring(0, order.length - 12)
                if (sqlOrder) {
                    sqlOrder = ' ' + sqlOrder
                }
                return this._appendOrderByColumnAliasInsensitive(entry, query, context) + sqlOrder
            }
            default:
                throw new TsSqlProcessingError(
                    { reason: 'INVALID_ORDER_BY_ORDERING', column: this._appendOrderByColumnAlias(entry, query, context), ordering: order },
                    'Invalid order by: ' + valueForMessage(order),
                )
        }
    }
    protected _supportOrderByNullsFirstLast(): boolean {
        return true
    }
    /**
     * The terms of the order by for one entry with an ordering, where the database has no `nulls first` /
     * `nulls last`: the order the database gives the nulls by default is written as a plain `asc` / `desc`, and the
     * other one with a term before the column that puts the nulls on the other side (`_appendOrderByNullsTerm`)
     */
    protected _appendOrderByEntryEmulatingNulls(
        entry: OrderByEntry,
        order: OrderByMode,
        asExpression: boolean,
        query: SelectData,
        context: SqlBuildContext,
    ): string {
        switch (order) {
            case 'asc':
            case 'asc nulls first':
                return this._appendOrderByEmulatedColumn(entry, asExpression, query, context) + ' asc'
            case 'desc':
            case 'desc nulls last':
                return this._appendOrderByEmulatedColumn(entry, asExpression, query, context) + ' desc'
            case 'asc nulls last': {
                const nullsTerm = this._appendOrderByEmulatedNullsTerm(entry, ' is null', asExpression, query, context)
                return nullsTerm + ', ' + this._appendOrderByEmulatedColumn(entry, asExpression, query, context) + ' asc'
            }
            case 'desc nulls first': {
                const nullsTerm = this._appendOrderByEmulatedNullsTerm(entry, ' is not null', asExpression, query, context)
                return nullsTerm + ', ' + this._appendOrderByEmulatedColumn(entry, asExpression, query, context) + ' desc'
            }
            case 'insensitive':
                return this._appendOrderByEmulatedColumnInsensitive(entry, asExpression, query, context)
            case 'asc insensitive':
            case 'asc nulls first insensitive':
                return this._appendOrderByEmulatedColumnInsensitive(entry, asExpression, query, context) + ' asc'
            case 'desc insensitive':
            case 'desc nulls last insensitive':
                return this._appendOrderByEmulatedColumnInsensitive(entry, asExpression, query, context) + ' desc'
            case 'asc nulls last insensitive': {
                // Only the sort term is folded: the null check is a boolean, lowercasing it would be pointless work
                const nullsTerm = this._appendOrderByEmulatedNullsTerm(entry, ' is null', asExpression, query, context)
                return nullsTerm + ', ' + this._appendOrderByEmulatedColumnInsensitive(entry, asExpression, query, context) + ' asc'
            }
            case 'desc nulls first insensitive': {
                const nullsTerm = this._appendOrderByEmulatedNullsTerm(entry, ' is not null', asExpression, query, context)
                return nullsTerm + ', ' + this._appendOrderByEmulatedColumnInsensitive(entry, asExpression, query, context) + ' desc'
            }
            default:
                throw new TsSqlProcessingError(
                    { reason: 'INVALID_ORDER_BY_ORDERING', column: this._appendOrderByColumnAlias(entry, query, context), ordering: order },
                    'Invalid order by: ' + valueForMessage(order),
                )
        }
    }
    private _appendOrderByEmulatedColumn(entry: OrderByEntry, asExpression: boolean, query: SelectData, context: SqlBuildContext): string {
        return asExpression ? this._appendOrderByColumnExpression(entry, query, context) : this._appendOrderByColumnAlias(entry, query, context)
    }
    protected _appendOrderByEmulatedColumnInsensitive(entry: OrderByEntry, _asExpression: boolean, query: SelectData, context: SqlBuildContext): string {
        return this._appendOrderByColumnAliasInsensitive(entry, query, context)
    }
    private _appendOrderByEmulatedNullsTerm(
        entry: OrderByEntry,
        nullCheck: string,
        asExpression: boolean,
        query: SelectData,
        context: SqlBuildContext,
    ): string {
        // Whether the text of a uuid is null doesn't need it as a text
        const previousUuidTextAsText = context.orderByUuidTextAsText
        context.orderByUuidTextAsText = true
        try {
            return asExpression
                ? this._appendOrderByColumnExpression(entry, query, context) + nullCheck
                : this._appendOrderByNullsTerm(entry, nullCheck, query, context)
        } finally {
            context.orderByUuidTextAsText = previousUuidTextAsText
        }
    }
    /**
     * The term that puts the nulls of an entry on the other side where the database has no `nulls first` /
     * `nulls last`: the column with the null check (` is null` or ` is not null`), whose false sorts first
     */
    protected _appendOrderByNullsTerm(entry: OrderByEntry, nullCheck: string, query: SelectData, context: SqlBuildContext): string {
        return this._appendOrderByColumnForExpression(entry, query, context) + nullCheck
    }
    /**
     * The terms of the order by for an entry that a dialect orders by several expressions of its own, with the
     * ordering of the entry already applied to each of them; undefined to order it by one expression, as usual
     */
    protected _appendOrderByEntryTerms(_entry: OrderByEntry, _query: SelectData, _context: SqlBuildContext): string | undefined {
        return undefined
    }
    /**
     * The order by names a column of the select that is converted in the outermost query
     * (`_isConvertedResultColumn`)
     */
    private _isConvertedOrderByAlias(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): boolean {
        const expression = entry.expression
        if (typeof expression !== 'string') {
            return false
        }
        const column = getQueryColumn(query.columns, expression)
        return !!column && this._isConvertedResultColumn(column, context)
    }
    protected _appendOrderByColumnAlias(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        if (!context.orderByZonedAsInstant && this._isZonedTextOrderByEntry(entry, query)) {
            // Ordered by its instant, as Temporal's compare (its text orders by its wall clock)
            context.orderByZonedAsInstant = true
            try {
                return this._zonedToInstant(context, new OrderByEntryOperand(entry, query))
            } finally {
                context.orderByZonedAsInstant = false
            }
        }
        if (!context.orderByUuidTextAsText && this._isUuidTextOrderByEntry(entry, query, context.uuidTextsAsText)) {
            // The database would order the uuid, not its text
            context.orderByUuidTextAsText = true
            try {
                return this._appendUuidTextAsText(this._appendOrderByColumnForExpression(entry, query, context))
            } finally {
                context.orderByUuidTextAsText = false
            }
        }
        const wrapperAlias = context.resultConversionWrapperAlias
        const expression = entry.expression
        if (wrapperAlias && typeof expression === 'string' && this._isConvertedOrderByAlias(entry, query, context)) {
            // Over the query that wraps the select, the column of the wrapped query, not the converted one
            return (
                wrapperAlias +
                '.' +
                (context.resultConversionWithAllColumns
                    ? this._appendColumnAlias(this._resultConversionInnerAlias(expression), context)
                    : this._appendResultColumnAliasOf(expression, context))
            )
        }
        if (!wrapperAlias && this._isOrderByAliasNeedingTheValue(entry, query, context)) {
            if (query.type === 'plain' && !context.orderByOnWrapper && !context.resultConversionDeferred && this._isCurrentRootQuery(query, context)) {
                // The expression of the column before converting it. An expression with parameters is written as the select
                // list writes it, with the same parameters; otherwise it is written qualified, because a bare column with
                // the name of the alias would be the alias
                const selectColumn = this._getOrderBySelectColumnWithParams(entry, query, context)
                if (selectColumn) {
                    return this._appendOrderBySelectColumnWithParams(selectColumn, entry, query, context)
                }
                return this._appendOrderByColumnExpression(entry, query, context)
            }
        }
        const columns = query.columns
        if (typeof expression === 'string') {
            const column = getQueryColumn(columns, expression)
            if (!column) {
                throw new TsSqlProcessingError(
                    { reason: 'ORDER_BY_COLUMN_NOT_IN_SELECT', column: expression },
                    'Column ' + valueForMessage(expression) + ' included in the order by not found in the select clause',
                )
            }
            return context.namesResultColumns ? this._appendResultColumnAliasOf(expression, context) : this._appendColumnAlias(expression, context)
        } else if (isValueSource(expression)) {
            const result = this._appendSql(nodeOf(expression), context, false)
            return result
        } else {
            const result = this._appendRawFragment(expression, context)
            return result
        }
    }
    private _appendOrderByColumnAliasInsensitive(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        const stringColumn = this._isStringOrderByColumn(entry, query)
        if (!stringColumn || collation === '') {
            // Non-string column, or the engine handles case-insensitivity by
            // its default collation: the insensitive term renders nothing
            // extra, so a bare alias reference is enough.
            return this._appendOrderByColumnAlias(entry, query, context)
        }
        // The insensitive term wraps the column in an expression (`lower(...)` or `<col> collate <name>`), which gives
        // the text of a uuid as a text
        const previousUuidTextAsText = context.orderByUuidTextAsText
        context.orderByUuidTextAsText = true
        let wrapped: string
        try {
            wrapped = this._appendOrderByColumnForExpression(entry, query, context)
        } finally {
            context.orderByUuidTextAsText = previousUuidTextAsText
        }
        if (collation) {
            return this._appendInsensitiveOrderByCollateReceiver(wrapped, entry, query) + ' collate ' + this._collationName(collation)
        }
        return 'lower(' + wrapped + ')'
    }
    /** What the `collate` of an insensitive order by is applied to (see README.md, "The order by and its wrappers") */
    protected _appendInsensitiveOrderByCollateReceiver(wrapped: string, _entry: OrderByEntry, _query: SelectData): string {
        return wrapped
    }
    /**
     * See README.md, "The order by and its wrappers". The column of the select is written so even when no declared
     * column has the name of the alias: the library doesn't know every column of the tables
     */
    _appendOrderByColumnForExpression(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const expression = entry.expression
        if (typeof expression !== 'string' || query.type === 'compound' || context.orderByOnWrapper || this._supportOrderByColumnAliasInExpression()) {
            // An expression is written as it is; in the order by of a compound query, or of the query that wraps the
            // select, the aliases are the columns of the from
            return this._appendOrderByColumnAlias(entry, query, context)
        }
        const selectColumn = this._getOrderBySelectColumnWithParams(entry, query, context)
        if (selectColumn) {
            return this._appendOrderBySelectColumnWithParams(selectColumn, entry, query, context)
        }
        return this._appendOrderByColumnSourceAsInSelect(entry, query, context)
    }
    /**
     * The column of the select an order-by entry names, when its SQL carries parameters: written again, the expression
     * would get new parameters, and the database wouldn't take it as the one the query is grouped by.
     */
    protected _getOrderBySelectColumnWithParams(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): SelectColumnSql | undefined {
        const expression = entry.expression
        if (typeof expression !== 'string') {
            return undefined
        }
        const column = getQueryColumn(query.columns, expression)
        if (!column) {
            return undefined
        }
        const selectColumn = context.selectColumnsSql?.get(column)
        if (!selectColumn || selectColumn.paramsStart === selectColumn.paramsEnd) {
            return undefined
        }
        return selectColumn
    }
    protected _appendOrderBySelectColumnWithParams(selectColumn: SelectColumnSql, _entry: OrderByEntry, _query: SelectData, _context: SqlBuildContext): string {
        // The same SQL as the select list, with the same parameters: the same expression for the database
        return selectColumn.sql
    }
    /** See README.md, "The order by and its wrappers" */
    protected _needsSelectOrderByWrap(query: SelectData, context: SqlBuildContext): boolean {
        if (query.type !== 'plain' || !query.distinct || !query.orderBy) {
            return false
        }
        // A distinct select can only order by what it selects, and the converted column is another value that doesn't
        // order like it: the order by goes over a query that wraps the select, which converts the columns
        if (
            !context.resultConversionDeferred &&
            this._isCurrentRootQuery(query, context) &&
            this._hasOrderByAliasNeedingTheValue(query.orderBy, query, context)
        ) {
            return true
        }
        return this._distinctOrdersOnlyBySelectedExpressions() && this._hasDistinctOrderByTermInExpression(query, query.orderBy, context)
    }
    /**
     * The database orders a distinct select only by the expressions it selects: a term of the order by that wraps a
     * column of the select in an expression (see README.md, "The order by and its wrappers") is rejected
     */
    protected _distinctOrdersOnlyBySelectedExpressions(): boolean {
        return false
    }
    /**
     * The order by of a distinct select wraps a column of the select in an expression, and each entry is a column of
     * the select (by its name, or the same value source), so it can be written over a query that wraps the select
     */
    private _hasDistinctOrderByTermInExpression(query: PlainSelectData, orderBy: readonly OrderByEntry[], context: SqlBuildContext): boolean {
        const customization = query.customization
        if (customization && (customization.beforeOrderByItems || customization.afterOrderByItems)) {
            // A raw fragment can refer to the columns of the tables, which aren't visible over the wrapping query
            return false
        }
        let result = false
        for (let i = 0, length = orderBy.length; i < length; i++) {
            const entry = orderBy[i]!
            const expression = entry.expression
            let column: AnyValueSource | undefined
            if (typeof expression === 'string') {
                column = getQueryColumn(query.columns, expression)
            } else if (isValueSource(expression)) {
                const name = selectColumnNameOf(query.columns, expression, '')
                column = name === undefined ? undefined : getQueryColumn(query.columns, name)
            }
            if (!column) {
                // A raw fragment or an expression that isn't a column of the select refers to the tables
                return false
            }
            if (this._isOrderByTermInExpression(column, entry.order, context)) {
                result = true
            }
        }
        return result
    }
    /** The ordering of a column of the select wraps it in an expression: the text of a uuid, insensitive, nulls emulated */
    private _isOrderByTermInExpression(column: AnyValueSource, order: OrderByMode | null | undefined, context: SqlBuildContext): boolean {
        if (this._uuidTextKeepsTheUuidType() && isUuidTextClass(classOf(column)) && !context.uuidTextsAsText?.has(column)) {
            return true
        }
        if (!order) {
            return false
        }
        if (order.endsWith('insensitive') && this.connectionConfiguration.insensitiveCollation !== '' && isStringValueSource(asNodeValueSource(column))) {
            return true
        }
        if (this._supportOrderByNullsFirstLast()) {
            return false
        }
        return order.startsWith('asc nulls last') || order.startsWith('desc nulls first')
    }
    protected _appendHavingCondition(having: ValueSourceNode, context: SqlBuildContext): string {
        return this._appendConditionSql(having, context, false)
    }
    /** The column an order-by entry names, written as the select list writes it (see `orderBySafeTableOrView` in README.md) */
    protected _appendOrderByColumnSourceAsInSelect(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const oldSafeTableOrView = context.safeTableOrView
        this._setSafeTableOrView(context, context.orderBySafeTableOrView)
        const result = this._appendOrderByColumnExpression(entry, query, context)
        this._setSafeTableOrView(context, oldSafeTableOrView)
        return result
    }
    protected _appendOrderByColumnExpression(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        if (!context.orderByUuidTextAsText && this._isUuidTextOrderByEntry(entry, query, context.uuidTextsAsText)) {
            context.orderByUuidTextAsText = true
            try {
                return this._appendUuidTextAsText(this._appendOrderByColumnExpression(entry, query, context))
            } finally {
                context.orderByUuidTextAsText = false
            }
        }
        const expression = entry.expression
        if (typeof expression === 'string') {
            const column = getQueryColumn(query.columns, expression)
            if (!column) {
                throw new TsSqlProcessingError(
                    { reason: 'ORDER_BY_COLUMN_NOT_IN_SELECT', column: expression },
                    'Column ' + valueForMessage(expression) + ' included in the order by not found in the select clause',
                )
            }
            return this._appendSql(nodeOf(column), context, false)
        } else if (isValueSource(expression)) {
            return this._appendSql(nodeOf(expression), context, false)
        } else {
            return this._appendRawFragment(expression, context)
        }
    }
    protected _isStringOrderByColumn(entry: OrderByEntry, query: SelectData): boolean {
        const expression = entry.expression
        const columns = query.columns
        if (typeof expression === 'string') {
            const column = getQueryColumn(columns, expression)
            if (!column) {
                throw new TsSqlProcessingError(
                    { reason: 'ORDER_BY_COLUMN_NOT_IN_SELECT', column: expression },
                    'Column ' + valueForMessage(expression) + ' included in the order by not found in the select clause',
                )
            }
            return isStringValueSource(asNodeValueSource(column))
        } else if (isValueSource(expression)) {
            return isStringValueSource(asNodeValueSource(expression))
        } else {
            return false
        }
    }
    /** The database takes an alias of the select inside an expression of the order by (see README.md, "The order by and its wrappers") */
    protected _supportOrderByColumnAliasInExpression(): boolean {
        return true
    }
    protected _supportFunctionInCompoundOrderBy(): boolean {
        return false
    }
    protected _supportCollateInCompoundOrderBy(): boolean {
        return false
    }
    private _needsCompoundInsensitiveOrderByWrap(query: SelectData): boolean {
        if (query.type !== 'compound') {
            return false
        }
        const orderBy = query.orderBy
        if (!orderBy) {
            return false
        }
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation === '') {
            return false // the insensitive term is ignored entirely, nothing renders as an expression
        }
        for (let i = 0, length = orderBy.length; i < length; i++) {
            const entry = orderBy[i]!
            const order = entry.order
            if (!order || !order.includes('insensitive')) {
                continue
            }
            if (!this._isStringOrderByColumn(entry, query)) {
                continue // the insensitive term is ignored for non-string columns, renders as a plain alias
            }
            if (collation) {
                if (!this._supportCollateInCompoundOrderBy()) {
                    return true
                }
            } else if (!this._supportFunctionInCompoundOrderBy()) {
                return true
            }
        }
        return false
    }
    private _needsCompoundExpressionOrderByWrap(query: SelectData): boolean {
        if (query.type !== 'compound') {
            return false
        }
        const orderBy = query.orderBy
        if (!orderBy) {
            return false
        }
        if (this._supportFunctionInCompoundOrderBy()) {
            return false // the lenient engines accept the expression inline, no wrapper needed
        }
        for (let i = 0, length = orderBy.length; i < length; i++) {
            const entry = orderBy[i]!
            const expression = entry.expression
            if (isValueSource(expression)) {
                return true
            }
            if (expression instanceof RawFragmentImpl && expression[impl].params.length > 0) {
                return true
            }
        }
        return false
    }
    protected _needsCompoundNullsEmulationOrderByWrap(_query: SelectData): boolean {
        return false
    }
    /** See README.md, "The order by and its wrappers" */
    protected _needsCompoundOrderByWrap(query: SelectData): boolean {
        return (
            this._needsCompoundInsensitiveOrderByWrap(query) ||
            this._needsCompoundExpressionOrderByWrap(query) ||
            this._needsCompoundNullsEmulationOrderByWrap(query) ||
            this._needsCompoundZonedOrderByWrap(query) ||
            this._needsCompoundUuidTextOrderByWrap(query)
        )
    }
    /** A compound query can only order by its columns: the text of a uuid is ordered as a text over a query that wraps it */
    private _needsCompoundUuidTextOrderByWrap(query: SelectData): boolean {
        const orderBy = query.orderBy
        if (query.type !== 'compound' || !orderBy || this._supportFunctionInCompoundOrderBy()) {
            return false
        }
        for (let i = 0, length = orderBy.length; i < length; i++) {
            if (this._isUuidTextOrderByEntry(orderBy[i]!, query, undefined)) {
                return true
            }
        }
        return false
    }
    /**
     * The order by names the text of a uuid that keeps the type of the uuid (_uuidTextKeepsTheUuidType): the database
     * would order it as a uuid. A column of a compound query is one when it is in every arm; a column already converted
     * to a text (`uuidTextsAsText`) isn't.
     */
    private _isUuidTextOrderByEntry(entry: OrderByEntry, query: SelectData, uuidTextsAsText: Set<AnyValueSource> | undefined): boolean {
        if (!this._uuidTextKeepsTheUuidType()) {
            return false
        }
        const expression = entry.expression
        if (typeof expression !== 'string') {
            // In a distinct select that can't be ordered over a wrapper, only the expression as it is is in the select
            return isUuidTextValueSource(expression) && !(query.type === 'plain' && query.distinct && this._distinctOrdersOnlyBySelectedExpressions())
        }
        if (query.type === 'compound') {
            return isUuidTextInEveryArm(query, expression)
        }
        const column = getQueryColumn(query.columns, expression)
        return column !== undefined && isUuidTextValueSource(column) && !uuidTextsAsText?.has(column)
    }
    /** A compound query can only order by its columns: a zoned date and time kept as text is ordered by its instant over a query that wraps it */
    private _needsCompoundZonedOrderByWrap(query: SelectData): boolean {
        const orderBy = query.orderBy
        if (query.type !== 'compound' || !orderBy) {
            return false
        }
        for (let i = 0, length = orderBy.length; i < length; i++) {
            if (this._isZonedTextOrderByEntry(orderBy[i]!, query)) {
                return true
            }
        }
        return false
    }
    /** The order by names a zoned date and time kept as text (see _zonedKeptAsText) */
    private _isZonedTextOrderByEntry(entry: OrderByEntry, query: SelectData): boolean {
        if (!this._zonedKeptAsText()) {
            return false
        }
        const expression = entry.expression
        const column = typeof expression === 'string' ? getQueryColumn(query.columns, expression) : expression
        return isValueSource(column) && isZonedDateTimeClass(classOf(asNodeValueSource(column)))
    }
    protected _buildSelectLimitOffset(query: SelectData, context: SqlBuildContext): string {
        let result = ''

        const offset = query.offset
        if (offset !== null && offset !== undefined) {
            result += ' offset ' + this._appendValue(offset, context, registeredDataType('int'), false) + ' rows'
        }
        const limit = query.limit
        if (limit !== null && limit !== undefined) {
            if (!result && !this._supportFetchWithoutOffset()) {
                result += ' offset 0 rows'
            }
            result += ' fetch next ' + this._appendValue(limit, context, registeredDataType('int'), false) + ' rows only'
        }

        if (!result && this._needsOffsetToOrderSubquery() && this._hasOrderBy(query) && !this._isCurrentRootQuery(query, context)) {
            result += ' offset 0 rows'
        }
        return result
    }
    protected _supportFetchWithoutOffset(): boolean {
        return true
    }
    protected _needsOffsetToOrderSubquery(): boolean {
        return false
    }
    /** Whether the `with` of an insert is written before `insert into`; with `false` (MariaDB, MySQL, Oracle) the select of the insert writes it ([README](./README.md#with)) */
    protected _usesInsertSupportWith(): boolean {
        return true
    }
    private _appendCustomBooleanRemapForColumnIfRequired(column: DBColumn, value: unknown, context: SqlBuildContext, forceTypeCast: boolean): string | null {
        const nodeColumn = asDBColumnValueSource(column)
        const columnTypeAdapter = typeAdapterOfValueSource(nodeColumn)

        if (!isBooleanValueSource(nodeColumn)) {
            return null // non-boolean
        }

        if (value instanceof DefaultPart) {
            return null // the DEFAULT sentinel is a column-level keyword, not a boolean value — let _appendValue emit it via _default(...)
        }

        if (columnTypeAdapter instanceof CustomBooleanTypeAdapter) {
            if (value instanceof ColumnNode) {
                const nodeValue = value.column()
                const valueTypeAdapter = typeAdapterOfValueSource(nodeValue)

                if (valueTypeAdapter instanceof CustomBooleanTypeAdapter) {
                    if (columnTypeAdapter.trueValue === valueTypeAdapter.trueValue && columnTypeAdapter.falseValue === valueTypeAdapter.falseValue) {
                        return this._appendRawColumnName(value.column(), context) // same boolean as column
                    }

                    if (nodeColumn[impl].optionalType === 'required') {
                        return (
                            'case when ' +
                            this._appendRawColumnName(value.column(), context) +
                            ' = ' +
                            this._appendLiteralValue(valueTypeAdapter.trueValue, context) +
                            ' then ' +
                            this._appendLiteralValue(columnTypeAdapter.trueValue, context) +
                            ' else ' +
                            this._appendLiteralValue(columnTypeAdapter.falseValue, context) +
                            ' end'
                        )
                    } else {
                        // A value that is neither its true nor its false value is false, as a where sees it; null stays null
                        return (
                            'case when ' +
                            this._appendRawColumnName(value.column(), context) +
                            ' = ' +
                            this._appendLiteralValue(valueTypeAdapter.trueValue, context) +
                            ' then ' +
                            this._appendLiteralValue(columnTypeAdapter.trueValue, context) +
                            ' when ' +
                            this._appendRawColumnName(value.column(), context) +
                            ' <> ' +
                            this._appendLiteralValue(valueTypeAdapter.trueValue, context) +
                            ' then ' +
                            this._appendLiteralValue(columnTypeAdapter.falseValue, context) +
                            ' end'
                        )
                    }
                } else {
                    if (nodeColumn[impl].optionalType === 'required') {
                        return (
                            'case when ' +
                            this._appendConditionValue(value, context, adaptedTypeClassOf(classOf(nodeColumn), columnTypeAdapter), forceTypeCast) +
                            ' then ' +
                            this._appendLiteralValue(columnTypeAdapter.trueValue, context) +
                            ' else ' +
                            this._appendLiteralValue(columnTypeAdapter.falseValue, context) +
                            ' end'
                        )
                    } else {
                        return (
                            'case ' +
                            this._appendCustomBooleanCaseOperand(value, context, adaptedTypeClassOf(classOf(nodeColumn), columnTypeAdapter), forceTypeCast) +
                            ' when ' +
                            this._true(context) +
                            ' then ' +
                            this._appendLiteralValue(columnTypeAdapter.trueValue, context) +
                            ' when ' +
                            this._false(context) +
                            ' then ' +
                            this._appendLiteralValue(columnTypeAdapter.falseValue, context) +
                            ' else null end'
                        )
                    }
                }
            } else if (value instanceof ValueSourceNode) {
                if (nodeColumn[impl].optionalType === 'required') {
                    return (
                        'case when ' +
                        this._appendConditionValue(value, context, adaptedTypeClassOf(classOf(nodeColumn), columnTypeAdapter), forceTypeCast) +
                        ' then ' +
                        this._appendLiteralValue(columnTypeAdapter.trueValue, context) +
                        ' else ' +
                        this._appendLiteralValue(columnTypeAdapter.falseValue, context) +
                        ' end'
                    )
                } else {
                    return (
                        'case when ' +
                        this._appendConditionValue(value, context, adaptedTypeClassOf(classOf(nodeColumn), columnTypeAdapter), forceTypeCast) +
                        ' then ' +
                        this._appendLiteralValue(columnTypeAdapter.trueValue, context) +
                        ' when not ' +
                        this._appendConditionValueParenthesis(value, context, adaptedTypeClassOf(classOf(nodeColumn), columnTypeAdapter), forceTypeCast) +
                        ' then ' +
                        this._appendLiteralValue(columnTypeAdapter.falseValue, context) +
                        ' else null end'
                    )
                }
            } else {
                const literalForceTypeCast = forceTypeCast || this._forceTypeCastOfCustomBooleanLiteral()
                if (nodeColumn[impl].optionalType === 'required') {
                    return (
                        'case when ' +
                        this._appendConditionValue(value, context, adaptedTypeClassOf(classOf(nodeColumn), columnTypeAdapter), literalForceTypeCast) +
                        ' then ' +
                        this._appendLiteralValue(columnTypeAdapter.trueValue, context) +
                        ' else ' +
                        this._appendLiteralValue(columnTypeAdapter.falseValue, context) +
                        ' end'
                    )
                } else {
                    return (
                        'case ' +
                        this._appendCustomBooleanCaseOperand(value, context, adaptedTypeClassOf(classOf(nodeColumn), columnTypeAdapter), literalForceTypeCast) +
                        ' when ' +
                        this._true(context) +
                        ' then ' +
                        this._appendLiteralValue(columnTypeAdapter.trueValue, context) +
                        ' when ' +
                        this._false(context) +
                        ' then ' +
                        this._appendLiteralValue(columnTypeAdapter.falseValue, context) +
                        ' else null end'
                    )
                }
            }
        }

        return null
    }
    /** The boolean compared in `case <boolean> when true then … when false then … else null end`, which remaps it to an optional custom boolean column */
    protected _appendCustomBooleanCaseOperand(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this._appendValue(value, context, typeClass, forceTypeCast)
    }
    /** A boolean that isn't a value source, remapped to a custom boolean column, is sent with its type cast */
    protected _forceTypeCastOfCustomBooleanLiteral(): boolean {
        return false
    }
    /**
     * The value of a property in a set or in a row of a `Values`: an invalid value tells the
     * table, the property, and the row when there are several, as the values received from the database do.
     */
    protected _appendSetValue(
        columnPath: string,
        rowIndex: number | undefined,
        column: DBColumn,
        value: unknown,
        context: SqlBuildContext,
        forceTypeCast: boolean = false,
    ): string {
        try {
            // The value is the user's, in a set or a row: classified here, where the SQL builder reads it
            return this._appendValueForColumn(column, operandOf(value), context, forceTypeCast)
        } catch (e) {
            if (e instanceof TsSqlError && e.errorReason.reason === 'INVALID_VALUE_TO_SEND_TO_DATABASE') {
                e.errorReason.columnPath = columnPath
                e.errorReason.rowIndex = rowIndex
                // The name in the database of the table, view or values the value goes to, as a database error names it
                e.errorReason.tableName = tableOrViewImplOf(asDBColumnValueSource(column)[impl].tableOrView).name
            }
            throw e
        }
    }
    protected _appendValueForColumn(column: DBColumn, value: unknown, context: SqlBuildContext, forceTypeCast: boolean): string {
        const sql = this._appendCustomBooleanRemapForColumnIfRequired(column, value, context, forceTypeCast)
        if (sql) {
            return sql
        }
        const nodeColumn = asDBColumnValueSource(column)
        if (value instanceof ValueSourceNode && isDurationClass(classOf(nodeColumn)) && isDurationClass(classOf(value.valueSource))) {
            // A duration of the query kept another way than the column keeps it: in the way of the column
            const columnText = this._isDurationKeptAsText(nodeOf(nodeColumn))
            const duration: SqlPart = value
            if (columnText !== this._isDurationKeptAsText(duration)) {
                return columnText ? this._durationIntervalAsText(context, duration) : this._durationTextAsInterval(context, duration, nodeOf(nodeColumn))
            }
        }
        // A value given for a column of a table takes the type of the column, not the one of its parameter: its parameter
        // is marked so (isValueForColumn in the context of the parameter), which a query runner may use not to cast it
        if (value instanceof SqlPart || tableOrViewImplOf(nodeColumn[impl].tableOrView) instanceof ValuesImpl) {
            return this._appendValue(value, context, classOf(nodeColumn), forceTypeCast)
        }
        const oldAssigningValueToColumn = context.assigningValueToColumn
        context.assigningValueToColumn = true
        try {
            return this._appendValue(value, context, classOf(nodeColumn), forceTypeCast)
        } finally {
            context.assigningValueToColumn = oldAssigningValueToColumn
        }
    }
    _aggregateValueAsArray(node: AggregateValueAsArrayNode, context: SqlBuildContext): string {
        const aggregatedArrayColumns = node.aggregatedArray.columns
        const aggregatedArrayDistinct = node.distinct
        return this._appendAggregateArrayColumns(aggregatedArrayColumns, aggregatedArrayDistinct, context, undefined)
    }
    /**
     * The columns of the select are the values of the JSON of an aggregated array, as the database writes them in the
     * JSON (SQL Server's `for json path`): each one is written as `_appendAggregatedArrayValueProjection` converts it
     */
    protected _isSelectOfAggregatedArrayValues(_query: SelectData): boolean {
        return false
    }
    protected _needsAggregateArrayColumnsTransformation(query: SelectData, _context: SqlBuildContext): boolean {
        return !!query.asInlineAggregatedArrayValue
    }
    protected _supportOrderByWhenAggregateArray(): boolean {
        return false
    }
    protected _supportLimitWhenAggregateArray(): boolean {
        return false
    }
    /**
     * Whether the database builds the array of an inline select of aggregates without the wrapping select: with the
     * constructor of an array of one value (`json_build_array`, `json_array`) around the row of the select, which
     * gives the same as the aggregate of the array over that one row, with one select less, and which, unlike the
     * wrapping select, can refer to the tables of the outer query on MariaDB (and MySQL before 8.0.14)
     */
    protected _supportAggregateArrayOfOneRow(): boolean {
        return true
    }
    /**
     * An inline select used as an aggregated array whose columns are aggregates of the select, without group by,
     * having, distinct, order by, limit or offset: it gives exactly one row, as it is
     */
    private _isAggregateArrayOfOneRow(query: SelectData, _context: SqlBuildContext): boolean {
        if (!this._supportAggregateArrayOfOneRow() || !query.asInlineAggregatedArrayValue || query.type !== 'plain') {
            return false
        }
        if (query.distinct || query.groupBy.length > 0 || query.having) {
            return false
        }
        if (this._hasOrderBy(query) || query.limit !== undefined || query.offset !== undefined) {
            return false
        }
        return hasAggregationQueryColumns(query.columns, this.discoveryOfThisQueryOnly)
    }
    /** The function that builds the array of an inline select: the aggregate, or the array of the values given for a select of one row */
    private _aggregateArrayFunction(query: SelectData | undefined, context: SqlBuildContext): string {
        return query && this._isAggregateArrayOfOneRow(query, context) ? this._jsonArrayFunction() : this._jsonArrayAggregateFunction()
    }
    protected _needsAggregateArrayWrapper(query: SelectData, _context: SqlBuildContext): boolean {
        if (!query.asInlineAggregatedArrayValue) {
            return false
        }
        if (query.type === 'compound') {
            return true
        }
        if (query.distinct) {
            return true
        }
        if (query.groupBy.length > 0) {
            return true
        }
        if (query.having) {
            return true
        }
        // A select of aggregates without group by: written inside the aggregate of the array, its aggregates would be
        // nested, which no database accepts. When it gives its one row as it is, the array is built from that row
        // without the wrapping select (see _isAggregateArrayOfOneRow)
        if (hasAggregationQueryColumns(query.columns, this.discoveryOfThisQueryOnly)) {
            return !this._isAggregateArrayOfOneRow(query, _context)
        }
        if (!this._supportOrderByWhenAggregateArray()) {
            if (this._hasOrderBy(query)) {
                return true
            }
        }
        if (!this._supportLimitWhenAggregateArray()) {
            if (query.limit !== undefined) {
                return true
            }
            if (query.offset !== undefined) {
                return true
            }
        }
        return false
    }
    protected _buildSelectAsAggregatedArray(_query: SelectData, _context: SqlBuildContext): string {
        return ''
    }
    protected _appendAggregateArrayWrapperBegin(query: SelectData, context: SqlBuildContext, aggregateId: number): string {
        let aggregatedArrayColumns
        if (query.oneColumn) {
            aggregatedArrayColumns = query.columns['result']
            if (!aggregatedArrayColumns) {
                throw new TsSqlProcessingError(
                    { reason: 'INTERNAL', internalErrorType: 'invalid result column' },
                    'Result column for a select one column not found',
                )
            }
        } else {
            aggregatedArrayColumns = query.columns
        }
        return 'select ' + this._appendAggregateArrayWrappedColumns(aggregatedArrayColumns, context, aggregateId) + ' from ('
    }
    protected _appendAggregateArrayWrapperEnd(_query: SelectData, _context: SqlBuildContext, aggregateId: number): string {
        let result = ')'
        if (this._supportTableAliasWithAs()) {
            result += ' as '
        } else {
            result += ' '
        }
        result += 'a_' + aggregateId + '_'
        return result
    }
    protected _appendAggregateArrayColumns(
        aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource,
        aggregatedArrayDistinct: boolean,
        context: SqlBuildContext,
        query: SelectData | undefined,
    ): string {
        const distinct = aggregatedArrayDistinct ? 'distinct ' : ''
        let result = this._aggregateArrayFunction(query, context) + '(' + distinct
        if (isValueSource(aggregatedArrayColumns)) {
            result += this._appendAggregatedArrayValueProjection(
                aggregatedArrayColumns,
                this._appendAggregateArrayValue(aggregatedArrayColumns, aggregatedArrayDistinct, context),
                context,
            )
        } else {
            const columns: FlatQueryColumns = {}
            flattenQueryColumns(aggregatedArrayColumns, columns, '')

            const separator = this._jsonObjectKeyValueSeparator()
            let object = ''
            for (const prop in columns) {
                if (object) {
                    object += ', '
                }
                const column = columns[prop]!
                object +=
                    this._appendUnsafeLiteralValue(prop, context) +
                    separator +
                    this._appendAggregatedArrayValueProjection(column, this._appendAggregateArrayValue(column, aggregatedArrayDistinct, context), context)
            }

            result += this._jsonObjectFunction(aggregatedArrayDistinct) + '(' + object + ')'
        }
        return result + this._appendAggregateArrayClauses(query, context) + ')'
    }
    protected _appendAggregateArrayWrappedColumns(
        aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource,
        context: SqlBuildContext,
        aggregateId: number,
    ): string {
        if (isValueSource(aggregatedArrayColumns)) {
            return (
                this._jsonArrayAggregateFunction() +
                '(' +
                this._appendAggregatedArrayValueProjection(
                    aggregatedArrayColumns,
                    this._aggregateArrayWrappedValue(aggregatedArrayColumns, 'a_' + aggregateId + '_.result'),
                    context,
                ) +
                ')'
            )
        } else {
            const columns: FlatQueryColumns = {}
            flattenQueryColumns(aggregatedArrayColumns, columns, '')

            const separator = this._jsonObjectKeyValueSeparator()
            let result = ''
            for (const prop in columns) {
                if (result) {
                    result += ', '
                }
                const column = columns[prop]!
                result +=
                    this._appendUnsafeLiteralValue(prop, context) +
                    separator +
                    this._appendAggregatedArrayValueProjection(
                        column,
                        this._aggregateArrayWrappedValue(column, 'a_' + aggregateId + '_.' + this._escape(prop, true)),
                        context,
                    )
            }

            return this._jsonArrayAggregateFunction() + '(' + this._jsonObjectFunction(false) + '(' + result + '))'
        }
    }
    protected _jsonArrayAggregateFunction(): string {
        return 'json_agg'
    }
    protected _jsonArrayFunction(): string {
        return 'json_build_array'
    }
    /** The function that builds a JSON object with the keys and values given, as an element of an aggregated array that has distinct elements or not */
    protected _jsonObjectFunction(_distinct: boolean): string {
        return 'json_build_object'
    }
    protected _jsonObjectKeyValueSeparator(): string {
        return ', '
    }
    /** A value of an aggregated array as the aggregate takes it, before converting it for the JSON; the array has distinct elements or not */
    protected _appendAggregateArrayValue(value: AnyValueSource, _distinct: boolean, context: SqlBuildContext): string {
        return this._appendSql(this._typedOperand(nodeOf(value), undefined), context, false)
    }
    /** A value of an aggregated array read from the select of the values it wraps (sql, its column there), before converting it for the JSON */
    protected _aggregateArrayWrappedValue(_value: AnyValueSource, sql: string): string {
        return sql
    }
    /** The clauses of the select of an aggregated array written inside its aggregate, after the values (its order by, its limit) */
    protected _appendAggregateArrayClauses(_query: SelectData | undefined, _context: SqlBuildContext): string {
        return ''
    }
}
