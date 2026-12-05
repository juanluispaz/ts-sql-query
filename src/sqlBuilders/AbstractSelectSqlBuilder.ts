import type { SelectColumnSql, SqlBuildContext } from '../internal/SqlBuildContext.js'
import { RawFragmentImpl } from '../internal/RawFragmentImpl.js'
import type { OrderByMode } from '../expressions/select.js'
import type { ToSql, SqlBuilder, SelectData, PlainSelectData, CompoundSelectData, WithQueryData, CompoundOperator, JoinData, QueryColumns, FlatQueryColumns, WithSelectData, WithValuesData, OrderByEntry } from './SqlBuilder.js'
import { hasToSql, getWithData, hasWithData, isWithValuesData } from './queryData.js'
import { flattenQueryColumns, getQueryColumn, hasAggregationOfThisQueryColumns, isUsableValue } from './queryColumns.js'
import type { AnyTableOrView } from '../utils/ITableOrView.js'
import { DefaultImpl } from '../expressions/Default.js'
import { type DBColumn, __getColumnOfObject } from '../utils/Column.js'
import { __columnPathsOf } from '../utils/columnPaths.js'
import { type DataTypeClass, CustomBooleanTypeAdapter } from '../TypeAdapter.js'
import { __isColumn, __asDBColumnValueSource, __asNodeValueSource, isValueSource } from '../typeSystem/valueSourceFactory.js'
import { TsSqlError, TsSqlProcessingError } from '../TsSqlError.js'
import type { SqlOperation0ValueSource } from '../nodes/operations.js'
import { type AnyValueSource, type __AggregatedArrayColumns, __isBooleanValueSource, __isStringValueSource } from '../typeSystem/valueSource.js'
import type { AggregatedArrayType } from '../typeSystem/aggregatedArrays.js'
import type { ILogicalValueSource, IValueSource } from '../typeSystem/base.js'
import { UuidTextType } from '../typeSystem/uuidText.js'
import { __classOf, __adaptedTypeClassOf } from '../nodes/adaptedTypeClass.js'
import { __isDurationClass, __isZonedDateTimeClass } from '../typeSystem/dataTypeQuestions.js'
import { __registeredDataType } from '../typeSystem/dataTypeRegistry.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'
import { AbstractTemporalSqlBuilder } from './AbstractTemporalSqlBuilder.js'
import type { AbstractSqlBuilder } from './AbstractSqlBuilder.js'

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
        if (!isUsableValue(property, column, columns)) {
            continue
        }
        const name = prefix ? prefix + '.' + property : property
        if (isValueSource(column)) {
            if (column === valueSource || isTextOfTheSameUuid(column, valueSource)) {
                return name
            }
        } else {
            const result = selectColumnNameOf(column as QueryColumns, valueSource, name)
            if (result !== undefined) {
                return result
            }
        }
    }
    return undefined
}

function isTextOfTheSameUuid(a: AnyValueSource, b: AnyValueSource): boolean {
    if (!(a instanceof UuidTextType) || !(b instanceof UuidTextType)) {
        return false
    }
    const nodeA = __asNodeValueSource(a) as Partial<SqlOperation0ValueSource>
    const nodeB = __asNodeValueSource(b) as Partial<SqlOperation0ValueSource>
    return nodeA.__operation === '_asString' && nodeB.__operation === '_asString' && nodeA.__valueSource === nodeB.__valueSource
}

/** The column of that name is the text of a uuid in every arm of the query */
function isUuidTextInEveryArm(select: SelectData, name: string): boolean {
    if (select.__type === 'compound') {
        return isUuidTextInEveryArm(select.__firstQuery, name) && isUuidTextInEveryArm(select.__secondQuery, name)
    }
    return getQueryColumn(select.__columns, name) instanceof UuidTextType
}

/** The flattened columns of each arm of a compound query, in order */
function collectFlatColumnsOfArms(select: SelectData, arms: FlatQueryColumns[]): void {
    if (select.__type === 'compound') {
        collectFlatColumnsOfArms(select.__firstQuery, arms)
        collectFlatColumnsOfArms(select.__secondQuery, arms)
    } else {
        const columns: FlatQueryColumns = {}
        flattenQueryColumns(select.__columns, columns, '')
        arms.push(columns)
    }
}

/** An entry of an order by as an operand: the column it names written where it is used, again in each place (see _appendOrderByColumnForExpression) */
class OrderByEntryOperand implements ToSql {
    readonly entry: OrderByEntry
    readonly query: SelectData
    constructor(entry: OrderByEntry, query: SelectData) {
        this.entry = entry
        this.query = query
    }
    __toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext): string {
        return (sqlBuilder as AbstractSqlBuilder)._appendOrderByColumnForExpression(this.entry, this.query, context)
    }
    __toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext): string {
        return this.__toSql(sqlBuilder, context)
    }
}

export abstract class AbstractSelectSqlBuilder extends AbstractTemporalSqlBuilder {
    _buildWith(withData: WithQueryData, context: SqlBuildContext): string {
        let withs = withData.__withs
        if (context.withGenerated) {
            if (context.generateExternalWith) {
                const allWiths = withData.__withs
                withs = []
                for (let i = 0, length = allWiths.length; i < length; i++) {
                    const value = allWiths[i]!
                    if (__asTableOrViewRoot(value).__hasExternalDependencies) {
                        withs.push(value)
                    }
                }
                context.generateExternalWith = false
            } else {
                return ''
            }
        } else {
            withs = withData.__withs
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
            const customization = withView.__selectData.__customization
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
            result += this._buildSelect(withView.__selectData, context)
            result += ')'
            if (customization && customization.afterWithQuery) {
                result += ' ' + this._appendRawFragment(customization.afterWithQuery, context)
            }
            recursive = recursive || !!withView.__recursive
        }
        context.withGeneratedFinished = true
        return this._appendWithKeyword(recursive) + ' ' + result + ' '
    }
    _buildWithValues(withValues: WithValuesData, context: SqlBuildContext) {
        let result = this._escape(withValues.__name, false)
        let columns = ''
        const columnNames = __columnPathsOf(withValues.__getTableOrView())
        for (let i = 0, length = columnNames.length; i < length; i++) {
            const columnName = columnNames[i]!
            const column = __getColumnOfObject(withValues.__getTableOrView(), columnName)
            if (!column) {
                continue
            }
            if (columns) {
                columns += ', '
            }
            const nodeColumn = __asDBColumnValueSource(column)
            columns += this._appendColumnAlias(nodeColumn.__name, context)
        }
        result += '(' + columns + ')'
        result += ' as (values '

        const values = withValues.__values
        let valuesSql = ''
        for (let i = 0, length = values.length; i < length; i++) {
            if (valuesSql) {
                valuesSql += ', '
            }
            const value = values[i]!
            let valueSql = ''
            const columnNames = __columnPathsOf(withValues.__getTableOrView())
            for (let j = 0, length = columnNames.length; j < length; j++) {
                const columnName = columnNames[j]!
                const column = __getColumnOfObject(withValues.__getTableOrView(), columnName)
                if (!column) {
                    continue
                }
                if (valueSql) {
                    valueSql += ', '
                }
                valueSql += this._appendSetValue(columnName, i, column, value[columnName], context)
            }
            valuesSql += this._withValuesRowConstructorKeyword() + '(' + valueSql + ')'
        }
        result += valuesSql
        result += ')'
        return result
    }
    _withValuesRowConstructorKeyword(): string {
        return ''
    }
    _appendWithColumns(_withData: WithSelectData, _context: SqlBuildContext): string {
        return ''
    }
    _appendWithKeyword(recursive: boolean): string {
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
    _appendCompoundOperator(compoundOperator: CompoundOperator, _context: SqlBuildContext): string {
        switch(compoundOperator) {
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
                throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'invalid compound operator', operator: compoundOperator }, 'Invalid compound operator: ' + compoundOperator)
        }
    }
    /** The keyword of `except` (and of `minus`) */
    _exceptKeyword(): string {
        return 'except'
    }
    /*
     * The operators compose as they are written in the code: a.union(b).intersect(c) is (a union b) intersect c, and
     * a.except(b.union(c)) is a except (b union c). The SQL must say the same, because the database doesn't read a chain
     * that way: most of them do intersect first, and all of them read it from left to right after that.
     */
    _compoundOperandNeedsGrouping(operand: SelectData, position: 'first' | 'second', operator: CompoundOperator): boolean {
        if (operand.__type !== 'compound') {
            return false
        }
        if (position === 'second') {
            return true
        }
        return this._compoundIntersectHasPrecedence() && isIntersectOperator(operator) && !isIntersectOperator(operand.__compoundOperator)
    }
    _compoundIntersectHasPrecedence(): boolean {
        return true
    }
    _buildSelectWithColumnsInfoForCompound(query: SelectData, context: SqlBuildContext, columnsForInsert: { [name: string]: DBColumn | undefined }, isOutermostQuery: boolean, needsGrouping: boolean): string {
        const result = this._buildSelectWithColumnsInfo(query, context, columnsForInsert, isOutermostQuery)
        if (needsGrouping || query.__limit !== undefined || query.__offset !== undefined || this._hasOrderBy(query)) {
            return this._wrapCompoundArm(result, context)
        }
        return result
    }
    /** An arm of a compound query that must be read apart: it orders, limits, or goes before another operator */
    _wrapCompoundArm(arm: string, _context: SqlBuildContext): string {
        return '(' + arm + ')'
    }
    /** The query has an order by: its entries or a customization of the order by */
    _hasOrderBy(query: SelectData): boolean {
        return !!(query.__orderBy || query.__customization?.beforeOrderByItems || query.__customization?.afterOrderByItems)
    }
    _buildFromJoins(tables: AnyTableOrView[] | undefined, joins: JoinData[] | undefined, requiredTablesOrViews: Set<AnyTableOrView> | undefined, context: SqlBuildContext): string {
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

            if (join.__optional) {
                if (!requiredTablesOrViews!.has(join.__tableOrView)) {
                    continue
                }
            }

            switch (join.__joinType) {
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
                    throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'invalid join type', joinType: join.__joinType }, 'Invalid join type: ' + join.__joinType)
            }
            fromJoins += this._appendTableOrViewName(join.__tableOrView, context)
            // A dynamic condition can end up empty (`dynamicOn()` without conditions, or only IfValue conditions
            // without value): it means no restriction, but most databases require the ON clause
            const onCondition = join.__on ? this._appendCondition(join.__on, context) : ''
            const joinedTableOrView = join.__tableOrView
            if (!onCondition && hasWithData(joinedTableOrView) && !isWithValuesData(joinedTableOrView) && joinedTableOrView.__ignoreWith) {
                // The join with the recursive query (the view built by recursiveUnion*) is what links each level
                // with the previous one. Without it every row of the table joins every row of the previous level:
                // union returns every row of the table, and union all never ends (or the database aborts it)
                throw new TsSqlProcessingError({ reason: 'MISSING_RECURSIVE_CONDITION' }, 'No join condition with the recursive query generated')
            }
            fromJoins += ' on ' + (onCondition || this._trueValueForCondition())
        }

        return fromJoins
    }
    _appendGroupBySelectColumn(_entry: AnyValueSource, selectColumn: SelectColumnSql, _context: SqlBuildContext, _isOutermostQuery: boolean): string {
        // A group by entry the user named by its column of the select list (`groupBy('level')`). The alias is not
        // safe: a name in a group by is resolved against the columns of the from first, so it can end up grouping by
        // a column the query doesn't know about. The select list's SQL is the same expression while it has no
        // parameters; with parameters, these databases take each placeholder as a different parameter
        // (`priority + ?` / `priority + ?`), so the position in the select list is used. The databases whose
        // placeholders can be repeated override it to reuse the select list's SQL with the same parameters.
        if (selectColumn.paramsStart === selectColumn.paramsEnd) {
            return selectColumn.sql
        }
        return this._appendGroupByPosition(selectColumn)
    }
    _appendSelectColumnReference(column: AnyValueSource, context: SqlBuildContext): string {
        // A column of the select the having refers to (having(columns => ...))
        const selectColumn = context.selectColumnsSql?.get(column)
        if (!selectColumn) {
            return this._appendSql(column, context, false)
        }
        return this._appendSelectColumnReferenceSql(selectColumn, context)
    }
    _appendSelectColumnReferenceForCondition(column: AnyValueSource, context: SqlBuildContext): string {
        // A boolean column of the select used as a condition of the having: the value the select list writes is
        // a condition too
        return this._appendSelectColumnReference(column, context)
    }
    _appendSelectColumnReferenceSql(selectColumn: SelectColumnSql, _context: SqlBuildContext): string {
        // The same SQL as the select list, with the same parameters: the same expression for the database
        return selectColumn.sql
    }
    _appendGroupByPosition(selectColumn: SelectColumnSql): string {
        return '' + selectColumn.position
    }
    _buildSelectGroupBy(query: PlainSelectData, context: SqlBuildContext, isOutermostQuery: boolean, selectColumnsSql?: Map<AnyValueSource, SelectColumnSql> | undefined): string {
        const groupBy = query.__groupBy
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
            const selectColumn = query.__groupByColumnNames?.has(entry) ? selectColumnsSql?.get(entry) : undefined
            if (selectColumn) {
                result += this._appendGroupBySelectColumn(entry, selectColumn, context, isOutermostQuery)
            } else {
                result += this._appendSelectColumn(entry, context, undefined, isOutermostQuery)
            }
        }
        return result
    }
    /** The two queries of a compound query joined by its operator, without its order by and its limit */
    _buildCompoundCore(query: CompoundSelectData, context: SqlBuildContext, columnsForInsert: { [name: string]: DBColumn | undefined }, isOutermostQuery: boolean): string {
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
    /** The text of a uuid written as a text where it meets a text that isn't a uuid (_uuidTextKeepsTheUuidType) */
    _appendUuidTextAsText(sql: string): string {
        return sql
    }
    /** The uuid texts of the columns of the arms of a compound query where another arm has a text that isn't a uuid */
    _uuidTextsMixedWithOtherTexts(query: CompoundSelectData): Set<AnyValueSource> | undefined {
        const arms: FlatQueryColumns[] = []
        collectFlatColumnsOfArms(query, arms)
        let result: Set<AnyValueSource> | undefined
        for (const name in arms[0]) {
            let uuidText = false
            let otherText = false
            for (let i = 0, length = arms.length; i < length; i++) {
                const value = arms[i]![name]
                if (value) {
                    if (value instanceof UuidTextType) {
                        uuidText = true
                    } else {
                        otherText = true
                    }
                }
            }
            if (uuidText && otherText) {
                for (let i = 0, length = arms.length; i < length; i++) {
                    const value = arms[i]![name]
                    if (value instanceof UuidTextType) {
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
    _buildCompoundCoreArms(query: CompoundSelectData, context: SqlBuildContext, columnsForInsert: { [name: string]: DBColumn | undefined }, isOutermostQuery: boolean): string {
        let compoundCore = ''
        compoundCore += this._buildSelectWithColumnsInfoForCompound(query.__firstQuery, context, columnsForInsert, isOutermostQuery, this._compoundOperandNeedsGrouping(query.__firstQuery, 'first', query.__compoundOperator))
        compoundCore += this._appendCompoundOperator(query.__compoundOperator, context)
        compoundCore += this._buildSelectWithColumnsInfoForCompound(query.__secondQuery, context, columnsForInsert, isOutermostQuery, this._compoundOperandNeedsGrouping(query.__secondQuery, 'second', query.__compoundOperator))
        return compoundCore
    }
    _buildSelectWithColumnsInfo(query: SelectData, context: SqlBuildContext, columnsForInsert: { [name: string]: DBColumn | undefined }, isOutermostQuery: boolean): string {
        const oldSafeTableOrView = context.safeTableOrView
        const oldWithGenerated = context.withGenerated
        const oldWithGeneratedFinished = context.withGeneratedFinished
        const oldAggregateArrayWrapped = context.aggregateArrayWrapped
        // A select inside the order by of a wrapper orders by its own columns, not by the aliases of the wrapper
        const oldOrderByOnWrapper = context.orderByOnWrapper
        context.orderByOnWrapper = false

        const customization = query.__customization
        const needAggregateArrayWrapper = this._needAggregateArrayWrapper(query, context)
        const aggregateId = needAggregateArrayWrapper ? context.generateUnique() : 0

        if (query.__type === 'compound') {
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

            const emitOrderBy = !query.__asInlineAggregatedArrayValue || !this._supportOrderByWhenAggregateArray() || context.aggregateArrayWrapped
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
                selectQuery += 'select ' + (conversionWrap ? this._appendResultConversionWrapperColumns(query, context, wrapperAlias) : '*') + ' from (' + compoundCore + ')'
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
            if (!query.__asInlineAggregatedArrayValue || !this._supportLimitWhenAggregateArray() || context.aggregateArrayWrapped) {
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
            return selectQuery
        }

        // Inside a subquery the fake names (the columns pre-projected into the `_old_` subquery of an update) apply
        // only to the outer tables the subquery references, the ones it declares in subSelectUsing; its own tables
        // keep their names.
        const subSelectUsing = query.__subSelectUsing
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

        const tables = query.__tablesOrViews
        const tablesLength = tables.length
        const joins = query.__joins

        const requiredTablesOrViews = query.__requiredTablesOrViews
        let hasJoins = false
        for (let i = 0, length = joins.length; i < length; i++) {
            const join = joins[i]!

            if (join.__optional) {
                if (!requiredTablesOrViews!.has(join.__tableOrView)) {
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
        flattenQueryColumns(query.__columns, columns, '')

        // The distinct of an aggregated array whose values are converted, applied to the values: see
        // `_getDistinctAggregatedArrayToWrap`
        const distinctAggregatedArray = this._getDistinctAggregatedArrayToWrap(query, columns)

        if (query.__distinct || distinctAggregatedArray) {
            selectQuery += 'distinct '
        }

        if (customization && customization.beforeColumns) {
            selectQuery += this._appendRawFragment(customization.beforeColumns, context) + ' '
        }

        // An order by written over a query that wraps the select; the columns of the outermost select are converted
        // there when they can't be converted in the select itself
        const emitOrderBy = !query.__asInlineAggregatedArrayValue || !this._supportOrderByWhenAggregateArray() || context.aggregateArrayWrapped
        const distinctConversionWrap = isOutermostQuery && !needAggregateArrayWrapper && this._needsDistinctConversionWrap(query, columns, context)
        const conversionOnWrapper = distinctConversionWrap || (isOutermostQuery && !context.resultConversionDeferred && this._hasConvertedResultColumn(columns, context) && emitOrderBy && !needAggregateArrayWrapper && this._needsSelectOrderByWrap(query, context))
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
        const selectColumnsSql = query.__groupBy.length > 0 || query.__having || query.__distinct || (query.__orderBy && query.__orderBy.length > 0) ? new Map<AnyValueSource, SelectColumnSql>() : undefined
        if (distinctAggregatedArray) {
            selectQuery += this._appendDistinctAggregatedArrayValues(distinctAggregatedArray.__aggregatedArrayColumns, context)
        } else if (needAggregateArrayWrapper || !this._needAggregateArrayColumnsTransformation(query, context)) {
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
                    const alias = innerAliases && !columnForInsert && this._isConvertedResultColumn(columns[property]!, context) ? this._resultConversionInnerAlias(property) : property
                    selectQuery += ' as ' + this._appendColumnAlias(alias, context)
                }
                requireComma = true
            }
        } else {
            let aggregatedArrayColumns
            if (query.__oneColumn) {
                aggregatedArrayColumns = query.__columns['result']
                if (!aggregatedArrayColumns) {
                    throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'invalid result column' }, 'Result column for a select one column not found')
                }
            } else {
                aggregatedArrayColumns = query.__columns
            }
            selectQuery += this._appendAggregateArrayColumns(aggregatedArrayColumns, false, context, query)
        }

        if (tablesLength <= 0) {
            selectQuery += this._fromNoTable()
        } else {
            selectQuery += ' from '
            selectQuery += this._buildFromJoins(tables, joins, query.__requiredTablesOrViews, context)
        }

        const where = query.__where
        if (where) {
            const whereCondition = this._appendCondition(where, context)
            if (whereCondition) {
                selectQuery += ' where ' + whereCondition
            }
        }

        // Oracle recursive
        const startWith = query.__startWith
        if (startWith) {
            const startWithCondition = this._appendCondition(startWith, context)
            if (startWithCondition) {
                selectQuery += ' start with ' + startWithCondition
            }
        }

        // Oracle recursive
        const connectBy = query.__connectBy
        if (connectBy) {
            const connectByCondition = this._appendCondition(connectBy, context)
            if (!connectByCondition) {
                // Every part of the condition was an IfValue without value. There is no condition with the same
                // meaning: always true walks without end, always false returns only the start rows, and dropping
                // the hierarchical clauses returns every row
                throw new TsSqlProcessingError({ reason: 'MISSING_RECURSIVE_CONDITION' }, 'No connect by condition generated for the hierarchical query')
            } else {
                if (query.__connectByNoCycle) {
                    selectQuery += ' connect by nocycle ' + connectByCondition
                } else {
                    selectQuery += ' connect by ' + connectByCondition
                }
            }
        }

        selectQuery += this._buildSelectGroupBy(query, context, isOutermostQuery, selectColumnsSql)

        const having = query.__having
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
            let aggregate = this._appendAggregateArrayWrappedColumns(distinctAggregatedArray.__aggregatedArrayColumns, context, aggregateId)
            if (isOutermostQuery) {
                aggregate = this._finalizeAggregatedArrayResult(aggregate)
                if (convertColumns) {
                    aggregate = this._appendResultColumnProjection(columns[property]!, aggregate, context)
                }
            }
            if (property) {
                aggregate += ' as ' + this._appendColumnAlias(property, context)
            }
            selectQuery = selectQuery.substring(0, selectStart) + 'select ' + aggregate + ' from (' + selectQuery.substring(selectStart) + ')' + (this._supportTableAliasWithAs() ? ' as ' : ' ') + wrapperAlias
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
            if (distinctConversionWrap || ((!needAggregateArrayWrapper || this._distinctOrdersOnlyBySelectedExpressions()) && this._needsSelectOrderByWrap(query, context))) {
                // The order by can't be written over the select, or the distinct must compare the values: the select is
                // wrapped, and the order by is written over the query that wraps it, where the columns of the select are
                // the columns of the from
                const wrapperAlias = 'o_' + context.generateUnique() + '_'
                selectQuery = selectQuery.substring(0, selectStart) + 'select ' + (conversionOnWrapper ? this._appendResultConversionWrapperColumns(query, context, wrapperAlias) : '*') + ' from (' + selectQuery.substring(selectStart) + ')'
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
        if (!query.__asInlineAggregatedArrayValue || !this._supportLimitWhenAggregateArray() || context.aggregateArrayWrapped) {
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
        return selectQuery
    }
    _appendSelectColumn(value: AnyValueSource, context: SqlBuildContext, columnForInsert: DBColumn | undefined, isOutermostQuery: boolean): string {
        if (columnForInsert) {
            const sql = this._appendCustomBooleanRemapForColumnIfRequired(columnForInsert, value, context, false)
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
    _buildSelectOrderBy(query: SelectData, context: SqlBuildContext): string {
        const customization = query.__customization
        let orderByColumns = ''
        if (customization && customization.beforeOrderByItems) {
            orderByColumns += this._appendRawFragment(customization.beforeOrderByItems, context)
        }

        const orderBy = query.__orderBy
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
    _completeSelectOrderBy(orderByColumns: string, query: SelectData, context: SqlBuildContext): string {
        const customization = query.__customization
        if (customization && customization.afterOrderByItems) {
            if (orderByColumns) {
                orderByColumns += ', '
            }
            orderByColumns += this._appendRawFragment(customization.afterOrderByItems, context)
        }

        if (!orderByColumns) {
            return ''
        }
        if (query.__orderingSiblingsOnly) {
            // Oracle recursive
            return ' order siblings by ' + orderByColumns
        } else {
            return ' order by ' + orderByColumns
        }
    }
    /** The terms of the order by for one entry, with its ordering */
    _appendOrderByEntry(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const entryExpression = entry.expression
        if (context.orderByOnWrapper && query.__type === 'plain' && isValueSource(entryExpression)) {
            // Over the query that wraps the select only its columns are visible: a value source of the select is its column
            const name = selectColumnNameOf(query.__columns, entryExpression, '')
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
            case 'desc nulls last' :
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
                throw new TsSqlProcessingError({ reason: 'INVALID_ORDER_BY_ORDERING', column: this._appendOrderByColumnAlias(entry, query, context), ordering: order }, 'Invalid order by: ' + order)
        }
    }
    /** The database writes `nulls first` / `nulls last` in the order by */
    _supportOrderByNullsFirstLast(): boolean {
        return true
    }
    /**
     * The terms of the order by for one entry with an ordering, where the database has no `nulls first` /
     * `nulls last`: the order the database gives the nulls by default is written as a plain `asc` / `desc`, and the
     * other one with a term before the column that puts the nulls on the other side (`_appendOrderByNullsTerm`)
     */
    _appendOrderByEntryEmulatingNulls(entry: OrderByEntry, order: OrderByMode, asExpression: boolean, query: SelectData, context: SqlBuildContext): string {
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
                throw new TsSqlProcessingError({ reason: 'INVALID_ORDER_BY_ORDERING', column: this._appendOrderByColumnAlias(entry, query, context), ordering: order }, 'Invalid order by: ' + order)
        }
    }
    _appendOrderByEmulatedColumn(entry: OrderByEntry, asExpression: boolean, query: SelectData, context: SqlBuildContext): string {
        return asExpression ? this._appendOrderByColumnExpression(entry, query, context) : this._appendOrderByColumnAlias(entry, query, context)
    }
    _appendOrderByEmulatedColumnInsensitive(entry: OrderByEntry, _asExpression: boolean, query: SelectData, context: SqlBuildContext): string {
        return this._appendOrderByColumnAliasInsensitive(entry, query, context)
    }
    _appendOrderByEmulatedNullsTerm(entry: OrderByEntry, nullCheck: string, asExpression: boolean, query: SelectData, context: SqlBuildContext): string {
        // Whether the text of a uuid is null doesn't need it as a text
        const previousUuidTextAsText = context.orderByUuidTextAsText
        context.orderByUuidTextAsText = true
        try {
            return asExpression ? this._appendOrderByColumnExpression(entry, query, context) + nullCheck : this._appendOrderByNullsTerm(entry, nullCheck, query, context)
        } finally {
            context.orderByUuidTextAsText = previousUuidTextAsText
        }
    }
    /**
     * The term that puts the nulls of an entry on the other side where the database has no `nulls first` /
     * `nulls last`: the column with the null check (` is null` or ` is not null`), whose false sorts first
     */
    _appendOrderByNullsTerm(entry: OrderByEntry, nullCheck: string, query: SelectData, context: SqlBuildContext): string {
        return this._appendOrderByColumnForExpression(entry, query, context) + nullCheck
    }
    /**
     * The terms of the order by for an entry that a dialect orders by several expressions of its own, with the
     * ordering of the entry already applied to each of them; undefined to order it by one expression, as usual
     */
    _appendOrderByEntryTerms(_entry: OrderByEntry, _query: SelectData, _context: SqlBuildContext): string | undefined {
        return undefined
    }
    /**
     * The order by names a column of the select that is converted in the outermost query
     * (`_isConvertedResultColumn`)
     */
    _isConvertedOrderByAlias(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): boolean {
        const expression = entry.expression
        if (typeof expression !== 'string') {
            return false
        }
        const column = getQueryColumn(query.__columns, expression)
        return !!column && this._isConvertedResultColumn(column, context)
    }
    _appendOrderByColumnAlias(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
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
        if (wrapperAlias && this._isConvertedOrderByAlias(entry, query, context)) {
            // Over the query that wraps the select, the column of the wrapped query, not the converted one
            const name = entry.expression as string
            return wrapperAlias + '.' + this._appendColumnAlias(context.resultConversionWithAllColumns ? this._resultConversionInnerAlias(name) : name, context)
        }
        if (!wrapperAlias && this._isOrderByAliasNeedingTheValue(entry, query, context)) {
            if (query.__type === 'plain' && !context.orderByOnWrapper && !context.resultConversionDeferred && this._isCurrentRootQuery(query, context)) {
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
        const expression = entry.expression
        const columns = query.__columns
        if (typeof expression === 'string') {
            const column = getQueryColumn(columns, expression)
            if (!column) {
                throw new TsSqlProcessingError({ reason: 'ORDER_BY_COLUMN_NOT_IN_SELECT', column: expression }, 'Column ' + expression + ' included in the order by not found in the select clause')
            }
            return this._appendColumnAlias(expression, context)
        } else if (isValueSource(expression)) {
            const result = this._appendSql(expression, context, false)
            return result
        } else {
            const result = this._appendRawFragment(expression, context)
            return result
        }
    }
    _appendOrderByColumnAliasInsensitive(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const collation = this._connectionConfiguration.insensitiveCollation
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
    _appendInsensitiveOrderByCollateReceiver(wrapped: string, _entry: OrderByEntry, _query: SelectData): string {
        return wrapped
    }
    /**
     * The column an order-by entry names, written where the ordering wraps it in an expression: `lower(...)`, a
     * `collate`, or the null check that emulates `nulls first` / `nulls last`. A bare alias is resolved to the column
     * of the select everywhere, but inside an expression it isn't on every database: PostgreSQL and SQL Server don't
     * see the aliases there, and MySQL, MariaDB and SQLite take a column of the from with the same name before the
     * alias. On those databases the column of the select is written as the select list writes it: the names in it are
     * columns of the from, which these databases resolve first. The library doesn't know every column of the tables
     * (only the declared ones), so it is written that way even when no declared column has the name of the alias.
     */
    _appendOrderByColumnForExpression(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const expression = entry.expression
        if (typeof expression !== 'string' || query.__type === 'compound' || context.orderByOnWrapper || this._supportOrderByColumnAliasInExpression()) {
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
    _getOrderBySelectColumnWithParams(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): SelectColumnSql | undefined {
        const expression = entry.expression
        if (typeof expression !== 'string') {
            return undefined
        }
        const column = getQueryColumn(query.__columns, expression)
        if (!column) {
            return undefined
        }
        const selectColumn = context.selectColumnsSql?.get(column)
        if (!selectColumn || selectColumn.paramsStart === selectColumn.paramsEnd) {
            return undefined
        }
        return selectColumn
    }
    _appendOrderBySelectColumnWithParams(selectColumn: SelectColumnSql, _entry: OrderByEntry, _query: SelectData, _context: SqlBuildContext): string {
        // The same SQL as the select list, with the same parameters: the same expression for the database
        return selectColumn.sql
    }
    /**
     * Whether the order by must be written over a query that wraps the select (`select * from (<select>) order by
     * ...`), because no way of writing it over the select itself is right
     */
    _needsSelectOrderByWrap(query: SelectData, context: SqlBuildContext): boolean {
        if (query.__type !== 'plain' || !query.__distinct || !query.__orderBy) {
            return false
        }
        // A distinct select can only order by what it selects, and the converted column is another value that doesn't
        // order like it: the order by goes over a query that wraps the select, which converts the columns
        if (!context.resultConversionDeferred && this._isCurrentRootQuery(query, context) && this._hasOrderByAliasNeedingTheValue(query.__orderBy, query, context)) {
            return true
        }
        return this._distinctOrdersOnlyBySelectedExpressions() && this._hasDistinctOrderByTermInExpression(query, context)
    }
    /**
     * The database orders a distinct select only by the expressions it selects: a term of the order by that wraps a
     * column of the select in an expression (see README.md, "The order by and its wrappers") is rejected
     */
    _distinctOrdersOnlyBySelectedExpressions(): boolean {
        return false
    }
    /**
     * The order by of a distinct select wraps a column of the select in an expression, and each entry is a column of
     * the select (by its name, or the same value source), so it can be written over a query that wraps the select
     */
    _hasDistinctOrderByTermInExpression(query: PlainSelectData, context: SqlBuildContext): boolean {
        const customization = query.__customization
        if (customization && (customization.beforeOrderByItems || customization.afterOrderByItems)) {
            // A raw fragment can refer to the columns of the tables, which aren't visible over the wrapping query
            return false
        }
        const orderBy = query.__orderBy!
        let result = false
        for (let i = 0, length = orderBy.length; i < length; i++) {
            const entry = orderBy[i]!
            const expression = entry.expression
            let column: AnyValueSource | undefined
            if (typeof expression === 'string') {
                column = getQueryColumn(query.__columns, expression)
            } else if (isValueSource(expression)) {
                const name = selectColumnNameOf(query.__columns, expression, '')
                column = name === undefined ? undefined : getQueryColumn(query.__columns, name)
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
    _isOrderByTermInExpression(column: AnyValueSource, order: OrderByMode | null | undefined, context: SqlBuildContext): boolean {
        if (this._uuidTextKeepsTheUuidType() && column instanceof UuidTextType && !context.uuidTextsAsText?.has(column)) {
            return true
        }
        if (!order) {
            return false
        }
        if (order.endsWith('insensitive') && this._connectionConfiguration.insensitiveCollation !== '' && __isStringValueSource(__asNodeValueSource(column))) {
            return true
        }
        if (this._supportOrderByNullsFirstLast()) {
            return false
        }
        return order.startsWith('asc nulls last') || order.startsWith('desc nulls first')
    }
    _appendHavingCondition(having: ILogicalValueSource<any, any>, context: SqlBuildContext): string {
        return this._appendCondition(having, context)
    }
    /** The column an order-by entry names, written as the select list writes it (see `orderBySafeTableOrView` in README.md) */
    _appendOrderByColumnSourceAsInSelect(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const oldSafeTableOrView = context.safeTableOrView
        this._setSafeTableOrView(context, context.orderBySafeTableOrView)
        const result = this._appendOrderByColumnExpression(entry, query, context)
        this._setSafeTableOrView(context, oldSafeTableOrView)
        return result
    }
    _appendOrderByColumnExpression(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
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
            const column = getQueryColumn(query.__columns, expression)
            if (!column) {
                throw new TsSqlProcessingError({ reason: 'ORDER_BY_COLUMN_NOT_IN_SELECT', column: expression }, 'Column ' + expression + ' included in the order by not found in the select clause')
            }
            return this._appendSql(column, context, false)
        } else if (isValueSource(expression)) {
            return this._appendSql(expression, context, false)
        } else {
            return this._appendRawFragment(expression, context)
        }
    }
    _isStringOrderByColumn(entry: OrderByEntry, query: SelectData): boolean {
        const expression = entry.expression
        const columns = query.__columns
        if (typeof expression === 'string') {
            const column = getQueryColumn(columns, expression)
            if (!column) {
                throw new TsSqlProcessingError({ reason: 'ORDER_BY_COLUMN_NOT_IN_SELECT', column: expression }, 'Column ' + expression + ' included in the order by not found in the select clause')
            }
            return __isStringValueSource(__asNodeValueSource(column))
        } else if (isValueSource(expression)) {
            return __isStringValueSource(__asNodeValueSource(expression))
        } else {
            return false
        }
    }
    /** The database takes an alias of the select inside an expression of the order by (see README.md, "The order by and its wrappers") */
    _supportOrderByColumnAliasInExpression(): boolean {
        return true
    }
    /** The database accepts a function or an expression in the order by of a compound select */
    _supportFunctionInCompoundOrderBy(): boolean {
        return false
    }
    /** The database accepts `<column> collate <name>` in the order by of a compound select */
    _supportCollateInCompoundOrderBy(): boolean {
        return false
    }
    _needsCompoundInsensitiveOrderByWrap(query: SelectData): boolean {
        if (query.__type !== 'compound') {
            return false
        }
        const orderBy = query.__orderBy
        if (!orderBy) {
            return false
        }
        const collation = this._connectionConfiguration.insensitiveCollation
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
    _needsCompoundExpressionOrderByWrap(query: SelectData): boolean {
        if (query.__type !== 'compound') {
            return false
        }
        const orderBy = query.__orderBy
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
            if (expression instanceof RawFragmentImpl && expression.__params.length > 0) {
                return true
            }
        }
        return false
    }
    _needsCompoundNullsEmulationOrderByWrap(_query: SelectData): boolean {
        return false
    }
    /** See README.md, "The order by and its wrappers" */
    _needsCompoundOrderByWrap(query: SelectData): boolean {
        return this._needsCompoundInsensitiveOrderByWrap(query) || this._needsCompoundExpressionOrderByWrap(query) || this._needsCompoundNullsEmulationOrderByWrap(query) || this._needsCompoundZonedOrderByWrap(query) || this._needsCompoundUuidTextOrderByWrap(query)
    }
    /** A compound query can only order by its columns: the text of a uuid is ordered as a text over a query that wraps it */
    _needsCompoundUuidTextOrderByWrap(query: SelectData): boolean {
        const orderBy = query.__orderBy
        if (query.__type !== 'compound' || !orderBy || this._supportFunctionInCompoundOrderBy()) {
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
    _isUuidTextOrderByEntry(entry: OrderByEntry, query: SelectData, uuidTextsAsText: Set<AnyValueSource> | undefined): boolean {
        if (!this._uuidTextKeepsTheUuidType()) {
            return false
        }
        const expression = entry.expression
        if (typeof expression !== 'string') {
            // In a distinct select that can't be ordered over a wrapper, only the expression as it is is in the select
            return expression instanceof UuidTextType && !(query.__type === 'plain' && query.__distinct && this._distinctOrdersOnlyBySelectedExpressions())
        }
        if (query.__type === 'compound') {
            return isUuidTextInEveryArm(query, expression)
        }
        const column = getQueryColumn(query.__columns, expression)
        return column instanceof UuidTextType && !uuidTextsAsText?.has(column)
    }
    /** A compound query can only order by its columns: a zoned date and time kept as text is ordered by its instant over a query that wraps it */
    _needsCompoundZonedOrderByWrap(query: SelectData): boolean {
        const orderBy = query.__orderBy
        if (query.__type !== 'compound' || !orderBy) {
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
    _isZonedTextOrderByEntry(entry: OrderByEntry, query: SelectData): boolean {
        if (!this._zonedKeptAsText()) {
            return false
        }
        const expression = entry.expression
        const column = typeof expression === 'string' ? getQueryColumn(query.__columns, expression) : expression
        return isValueSource(column) && __isZonedDateTimeClass(__classOf(__asNodeValueSource(column as AnyValueSource)))
    }
    _buildSelectLimitOffset(query: SelectData, context: SqlBuildContext): string {
        let result = ''

        const offset = query.__offset
        if (offset !== null && offset !== undefined) {
            result += ' offset ' + this._appendValue(offset, context, __registeredDataType('int'), false) + ' rows'
        }
        const limit = query.__limit
        if (limit !== null && limit !== undefined) {
            if (!result && !this._supportFetchWithoutOffset()) {
                result += ' offset 0 rows'
            }
            result += ' fetch next ' + this._appendValue(limit, context, __registeredDataType('int'), false) + ' rows only'
        }

        if (!result && this._needsOffsetToOrderSubquery() && this._hasOrderBy(query) && !this._isCurrentRootQuery(query, context)) {
            result += ' offset 0 rows'
        }
        return result
    }
    /** The database accepts `fetch next` without an `offset` before it */
    _supportFetchWithoutOffset(): boolean {
        return true
    }
    /** An order by in a select that isn't the root query is honoured only with a row-limiting clause: a noop `offset 0 rows` is written */
    _needsOffsetToOrderSubquery(): boolean {
        return false
    }
    /** Whether the `with` of an insert is written before `insert into`; with `false` (MariaDB, MySQL, Oracle) the select of the insert writes it ([README](./README.md#with)) */
    _useInsertSupportWith(): boolean {
        return true
    }
    _appendCustomBooleanRemapForColumnIfRequired(column: DBColumn, value: any, context: SqlBuildContext, forceTypeCast: boolean): string | null {
        const nodeColumn = __asDBColumnValueSource(column)
        const columnTypeAdapter = nodeColumn.__typeAdapter

        if (!__isBooleanValueSource(nodeColumn)) {
            return null // non-boolean
        }

        if (value instanceof DefaultImpl) {
            return null // the DEFAULT sentinel is a column-level keyword, not a boolean value — let _appendValue emit it via _default(...)
        }

        if (columnTypeAdapter instanceof CustomBooleanTypeAdapter) {
            if (__isColumn(value)) {
                const nodeValue = __asDBColumnValueSource(value)
                const valueTypeAdapter = nodeValue.__typeAdapter

                if (valueTypeAdapter instanceof CustomBooleanTypeAdapter) {
                    if (columnTypeAdapter.trueValue === valueTypeAdapter.trueValue && columnTypeAdapter.falseValue === valueTypeAdapter.falseValue) {
                        return this._appendRawColumnName(value, context) // same boolean as column
                    }

                    if (nodeColumn.__optionalType === 'required') {
                        // remapped
                        return 'case when ' + this._appendRawColumnName(value, context) + ' = ' + this._appendLiteralValue(valueTypeAdapter.trueValue, context) + ' then ' + this._appendLiteralValue(columnTypeAdapter.trueValue, context) + ' else ' + this._appendLiteralValue(columnTypeAdapter.falseValue, context) + ' end'
                    } else {
                        // remapped
                        // A value that is neither its true nor its false value is false, as a where sees it; null stays null
                        return 'case when ' + this._appendRawColumnName(value, context) + ' = ' + this._appendLiteralValue(valueTypeAdapter.trueValue, context) + ' then ' + this._appendLiteralValue(columnTypeAdapter.trueValue, context) + ' when ' + this._appendRawColumnName(value, context) + ' <> ' + this._appendLiteralValue(valueTypeAdapter.trueValue, context) + ' then ' + this._appendLiteralValue(columnTypeAdapter.falseValue, context) + ' end'
                    }
                } else {
                    if (nodeColumn.__optionalType === 'required') {
                        // remapped
                        return 'case when ' + this._appendConditionValue(value, context, __adaptedTypeClassOf(__classOf(nodeColumn), columnTypeAdapter), forceTypeCast) + ' then ' + this._appendLiteralValue(columnTypeAdapter.trueValue, context) + ' else ' + this._appendLiteralValue(columnTypeAdapter.falseValue, context) + ' end'
                    } else {
                        // remapped
                        return 'case ' + this._appendCustomBooleanCaseOperand(value, context, __adaptedTypeClassOf(__classOf(nodeColumn), columnTypeAdapter), forceTypeCast) + ' when ' + this._true(context) + ' then ' + this._appendLiteralValue(columnTypeAdapter.trueValue, context) + ' when ' + this._false(context) + ' then ' + this._appendLiteralValue(columnTypeAdapter.falseValue, context) + ' else null end'
                    }
                }
            } else if (isValueSource(value)) {
                // There are some boolean expressions involved
                if (nodeColumn.__optionalType === 'required') {
                    // remapped
                    return 'case when ' + this._appendConditionValue(value, context, __adaptedTypeClassOf(__classOf(nodeColumn), columnTypeAdapter), forceTypeCast) + ' then ' + this._appendLiteralValue(columnTypeAdapter.trueValue, context) + ' else ' + this._appendLiteralValue(columnTypeAdapter.falseValue, context) + ' end'
                } else {
                    // remapped
                    return 'case when ' + this._appendConditionValue(value, context, __adaptedTypeClassOf(__classOf(nodeColumn), columnTypeAdapter), forceTypeCast) + ' then ' + this._appendLiteralValue(columnTypeAdapter.trueValue, context) + ' when not ' + this._appendConditionValueParenthesis(value, context, __adaptedTypeClassOf(__classOf(nodeColumn), columnTypeAdapter), forceTypeCast) + ' then ' + this._appendLiteralValue(columnTypeAdapter.falseValue, context) + ' else null end'
                }
            } else {
                const literalForceTypeCast = forceTypeCast || this._forceTypeCastOfCustomBooleanLiteral()
                if (nodeColumn.__optionalType === 'required') {
                    // remapped
                    return 'case when ' + this._appendConditionValue(value, context, __adaptedTypeClassOf(__classOf(nodeColumn), columnTypeAdapter), literalForceTypeCast) + ' then ' + this._appendLiteralValue(columnTypeAdapter.trueValue, context) + ' else ' + this._appendLiteralValue(columnTypeAdapter.falseValue, context) + ' end'
                } else {
                    // remapped
                    return 'case ' + this._appendCustomBooleanCaseOperand(value, context, __adaptedTypeClassOf(__classOf(nodeColumn), columnTypeAdapter), literalForceTypeCast) + ' when ' + this._true(context) + ' then ' + this._appendLiteralValue(columnTypeAdapter.trueValue, context) + ' when ' + this._false(context) + ' then ' + this._appendLiteralValue(columnTypeAdapter.falseValue, context) + ' else null end'
                }
            }
        }

        // if value is column and its type adapter is CustomBooleanTypeAdapter append value will be required to normalize value
        // if not it is same boolean, nothing to transform here
        return null
    }
    /** The boolean compared in `case <boolean> when true then … when false then … else null end`, which remaps it to an optional custom boolean column */
    _appendCustomBooleanCaseOperand(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this._appendValue(value, context, typeClass, forceTypeCast)
    }
    /** A boolean that isn't a value source, remapped to a custom boolean column, is sent with its type cast */
    _forceTypeCastOfCustomBooleanLiteral(): boolean {
        return false
    }
    /**
     * The value of a property in a set or in a row of a `Values`: an invalid value tells the
     * table, the property, and the row when there are several, as the values received from the database do.
     */
    _appendSetValue(columnPath: string, rowIndex: number | undefined, column: DBColumn, value: any, context: SqlBuildContext, forceTypeCast: boolean = false): string {
        try {
            return this._appendValueForColumn(column, value, context, forceTypeCast)
        } catch (e) {
            if (e instanceof TsSqlError && e.errorReason.reason === 'INVALID_VALUE_TO_SEND_TO_DATABASE') {
                e.errorReason.columnPath = columnPath
                e.errorReason.rowIndex = rowIndex
                // The name in the database of the table, view or values the value goes to, as a database error names it
                e.errorReason.tableName = __asTableOrViewRoot(__asDBColumnValueSource(column).__tableOrView).__name
            }
            throw e
        }
    }
    _appendValueForColumn(column: DBColumn, value: any, context: SqlBuildContext, forceTypeCast: boolean): string {
        const sql = this._appendCustomBooleanRemapForColumnIfRequired(column, value, context, forceTypeCast)
        if (sql) {
            return sql
        }
        const nodeColumn = __asDBColumnValueSource(column)
        if (isValueSource(value) && __isDurationClass(__classOf(nodeColumn)) && __isDurationClass(__classOf(__asNodeValueSource(value)))) {
            // A duration of the query kept another way than the column keeps it: in the way of the column
            const columnText = this._isDurationKeptAsText(nodeColumn)
            const duration: ToSql = __asNodeValueSource(value)
            if (columnText !== this._isDurationKeptAsText(duration)) {
                return columnText ? this._durationIntervalAsText(context, duration) : this._durationTextAsInterval(context, duration, nodeColumn)
            }
        }
        // A value given for a column of a table takes the type of the column, not the one of its parameter: its parameter
        // is marked so (isValueForColumn in the context of the parameter), which a query runner may use not to cast it
        if (hasToSql(value) || hasWithData(nodeColumn.__tableOrView) && isWithValuesData(nodeColumn.__tableOrView)) {
            return this._appendValue(value, context, __classOf(nodeColumn), forceTypeCast)
        }
        const oldAssigningValueToColumn = context.assigningValueToColumn
        context.assigningValueToColumn = true
        try {
            return this._appendValue(value, context, __classOf(nodeColumn), forceTypeCast)
        } finally {
            context.assigningValueToColumn = oldAssigningValueToColumn
        }
    }
    _aggregateValueAsArray(valueSource: IValueSource<any, AggregatedArrayType<any>, any>, context: SqlBuildContext): string {
        const nodeValueSource = __asNodeValueSource(valueSource)
        const aggregatedArrayColumns = nodeValueSource.__aggregatedArrayColumns!
        const aggregatedArrayDistinct = nodeValueSource.__aggregatedArrayDistinct!
        return this._appendAggregateArrayColumns(aggregatedArrayColumns, aggregatedArrayDistinct, context, undefined)
    }
    /**
     * The columns of the select are the values of the JSON of an aggregated array, as the database writes them in the
     * JSON (SQL Server's `for json path`): each one is written as `_appendAggregatedArrayValueProjection` converts it
     */
    _isSelectOfAggregatedArrayValues(_query: SelectData): boolean {
        return false
    }
    _needAggregateArrayColumnsTransformation(query: SelectData, _context: SqlBuildContext): boolean {
        return !!query.__asInlineAggregatedArrayValue
    }
    _supportOrderByWhenAggregateArray(): boolean {
        return false
    }
    _supportLimitWhenAggregateArray(): boolean {
        return false
    }
    /**
     * Whether the database builds the array of an inline select of aggregates without the wrapping select: with the
     * constructor of an array of one value (`json_build_array`, `json_array`) around the row of the select, which
     * gives the same as the aggregate of the array over that one row, with one select less, and which, unlike the
     * wrapping select, can refer to the tables of the outer query on MariaDB (and MySQL before 8.0.14)
     */
    _supportAggregateArrayOfOneRow(): boolean {
        return true
    }
    /**
     * An inline select used as an aggregated array whose columns are aggregates of the select, without group by,
     * having, distinct, order by, limit or offset: it gives exactly one row, as it is
     */
    _isAggregateArrayOfOneRow(query: SelectData, _context: SqlBuildContext): boolean {
        if (!this._supportAggregateArrayOfOneRow() || !query.__asInlineAggregatedArrayValue || query.__type !== 'plain') {
            return false
        }
        if (query.__distinct || query.__groupBy.length > 0 || query.__having) {
            return false
        }
        if (this._hasOrderBy(query) || query.__limit !== undefined || query.__offset !== undefined) {
            return false
        }
        return hasAggregationOfThisQueryColumns(query.__columns, this)
    }
    /** The function that builds the array of an inline select: the aggregate, or the array of the values given for a select of one row */
    _aggregateArrayFunction(query: SelectData | undefined, context: SqlBuildContext): string {
        return query && this._isAggregateArrayOfOneRow(query, context) ? this._jsonArrayFunction() : this._jsonArrayAggregateFunction()
    }
    _needAggregateArrayWrapper(query: SelectData, _context: SqlBuildContext): boolean {
        if (!query.__asInlineAggregatedArrayValue) {
            return false
        }
        if (query.__type === 'compound') {
            return true
        }
        if (query.__distinct) {
            return true
        }
        if (query.__groupBy.length > 0) {
            return true
        }
        if (query.__having) {
            return true
        }
        // A select of aggregates without group by: written inside the aggregate of the array, its aggregates would be
        // nested, which no database accepts. When it gives its one row as it is, the array is built from that row
        // without the wrapping select (see _isAggregateArrayOfOneRow)
        if (hasAggregationOfThisQueryColumns(query.__columns, this)) {
            return !this._isAggregateArrayOfOneRow(query, _context)
        }
        if (!this._supportOrderByWhenAggregateArray()) {
            if (this._hasOrderBy(query)) {
                return true
            }
        }
        if (!this._supportLimitWhenAggregateArray()) {
            if (query.__limit !== undefined) {
                return true
            }
            if (query.__offset !== undefined) {
                return true
            }
        }
        return false
    }
    _buildSelectAsAggregatedArray(_query: SelectData, _context: SqlBuildContext): string {
        return ''
    }
    _appendAggregateArrayWrapperBegin(query: SelectData, context: SqlBuildContext, aggregateId: number): string {
        let aggregatedArrayColumns
        if (query.__oneColumn) {
            aggregatedArrayColumns = query.__columns['result']
            if (!aggregatedArrayColumns) {
                throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'invalid result column' }, 'Result column for a select one column not found')
            }
        } else {
            aggregatedArrayColumns = query.__columns
        }
        return 'select ' +  this._appendAggregateArrayWrappedColumns(aggregatedArrayColumns, context, aggregateId) + ' from ('
    }
    _appendAggregateArrayWrapperEnd(_query: SelectData, _context: SqlBuildContext, aggregateId: number): string {
        let result =  ')'
        if (this._supportTableAliasWithAs()) {
            result += ' as '
        } else {
            result += ' '
        }
        result += 'a_' + aggregateId + '_'
        return result
    }
    _appendAggregateArrayColumns(aggregatedArrayColumns: __AggregatedArrayColumns | AnyValueSource, aggregatedArrayDistinct: boolean, context: SqlBuildContext, query: SelectData | undefined): string {
        const distinct = aggregatedArrayDistinct ? 'distinct ' : ''
        let result = this._aggregateArrayFunction(query, context) + '(' + distinct
        if (isValueSource(aggregatedArrayColumns)) {
            result += this._appendAggregatedArrayValueProjection(aggregatedArrayColumns, this._appendAggregateArrayValue(aggregatedArrayColumns, aggregatedArrayDistinct, context), context)
        } else {
            const columns: FlatQueryColumns = {}
            flattenQueryColumns(aggregatedArrayColumns, columns, '')

            const separator = this._jsonObjectKeyValueSeparator()
            let object = ''
            for (let prop in columns) {
                if (object) {
                    object += ', '
                }
                const column = columns[prop]!
                object += "'" + prop + "'" + separator + this._appendAggregatedArrayValueProjection(column, this._appendAggregateArrayValue(column, aggregatedArrayDistinct, context), context)
            }

            result += this._jsonObjectFunction(aggregatedArrayDistinct) + '(' + object + ')'
        }
        return result + this._appendAggregateArrayClauses(query, context) + ')'
    }
    _appendAggregateArrayWrappedColumns(aggregatedArrayColumns: __AggregatedArrayColumns | AnyValueSource, context: SqlBuildContext, aggregateId: number): string {
        if (isValueSource(aggregatedArrayColumns)) {
            return this._jsonArrayAggregateFunction() + '(' + this._appendAggregatedArrayValueProjection(aggregatedArrayColumns, this._aggregateArrayWrappedValue(aggregatedArrayColumns, 'a_' + aggregateId + '_.result'), context) + ')'
        } else {
            const columns: FlatQueryColumns = {}
            flattenQueryColumns(aggregatedArrayColumns, columns, '')

            const separator = this._jsonObjectKeyValueSeparator()
            let result = ''
            for (let prop in columns) {
                if (result) {
                    result += ', '
                }
                const column = columns[prop]!
                result += "'" + prop + "'" + separator + this._appendAggregatedArrayValueProjection(column, this._aggregateArrayWrappedValue(column, 'a_' + aggregateId + '_.' + this._escape(prop, true)), context)
            }

            return this._jsonArrayAggregateFunction() + '(' + this._jsonObjectFunction(false) + '(' + result + '))'
        }
    }
    /** The aggregate function that builds a JSON array with a value of each row */
    _jsonArrayAggregateFunction(): string {
        return 'json_agg'
    }
    /** The function that builds a JSON array with the values given */
    _jsonArrayFunction(): string {
        return 'json_build_array'
    }
    /** The function that builds a JSON object with the keys and values given, as an element of an aggregated array that has distinct elements or not */
    _jsonObjectFunction(_distinct: boolean): string {
        return 'json_build_object'
    }
    /** What goes between a key and its value in the arguments of the function that builds a JSON object */
    _jsonObjectKeyValueSeparator(): string {
        return ', '
    }
    /** A value of an aggregated array as the aggregate takes it, before converting it for the JSON; the array has distinct elements or not */
    _appendAggregateArrayValue(value: AnyValueSource, _distinct: boolean, context: SqlBuildContext): string {
        return this._appendSql(this._typedOperand(value, undefined), context, false)
    }
    /** A value of an aggregated array read from the select of the values it wraps (sql, its column there), before converting it for the JSON */
    _aggregateArrayWrappedValue(_value: AnyValueSource, sql: string): string {
        return sql
    }
    /** The clauses of the select of an aggregated array written inside its aggregate, after the values (its order by, its limit) */
    _appendAggregateArrayClauses(_query: SelectData | undefined, _context: SqlBuildContext): string {
        return ''
    }
}
