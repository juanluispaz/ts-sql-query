import { generatedName } from '../tables/generatedNames.js'
import { isRequiredOptionality } from '../typeSystem/valueSource.js'
import type { HavingOverADerivedTable, SelectColumnSql, SqlBuildContext } from './SqlBuildContext.js'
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
import { flattenQueryColumns, getQueryColumn, queryColumnsContain, isUsableValue } from '../tables/queryColumns.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import { DefaultPart } from '../nodes/Default.js'
import { type DBColumn, getColumnOfObject } from '../tables/Column.js'
import { columnPathsOf } from '../tables/columnPaths.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { CustomBooleanTypeAdapter } from '../typeAdapters/TypeAdapter.js'
import { asDBColumnValueSource, ColumnNode } from '../nodes/column.js'
import { asNodeValueSource, ValueSourceNode, nodeOf } from '../nodes/ValueSourceNode.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { isColumn } from '../nodes/nodeQuestions.js'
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
import { SqlPart, aggregatesAlsoInsideSelects, aggregatesOfThisQuery, operandOf, registerRequiredColumnOf } from '../nodes/queryPart.js'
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

/** The tables and views of the from and the joins of a select */
function tablesOrViewsOfTheSelect(query: PlainSelectData): Set<AnyTableOrView> {
    const result = new Set<AnyTableOrView>()
    const tables = query.tablesOrViews
    for (let i = 0, length = tables.length; i < length; i++) {
        result.add(tables[i]!)
    }
    const joins = query.joins
    for (let i = 0, length = joins.length; i < length; i++) {
        result.add(joins[i]!.tableOrView)
    }
    return result
}

/** The name over the derived table of a value it gives (a value of its order by, an aggregate of its having) */
function valueOverTheDerivedTable(derivedTable: HavingOverADerivedTable, node: ValueSourceNode): string | undefined {
    const index = derivedTable.values.indexOf(node)
    return index < 0 ? undefined : derivedTable.valueNames[index]
}

/** The name over the derived table of the same aggregate, already given: a column of the select, or one of its own */
function nameOfTheSameAggregate(derivedTable: HavingOverADerivedTable, aggregate: ValueSourceNode): string | undefined {
    for (const [column, selectColumn] of derivedTable.selectColumnsSql) {
        const node = nodeOf(column)
        if (selectColumn.alias !== undefined && (node === aggregate || node.isTheSameAggregateAs(aggregate))) {
            return derivedTable.alias + '.' + selectColumn.alias
        }
    }
    const values = derivedTable.values
    for (let i = 0, length = values.length; i < length; i++) {
        if (values[i]!.isTheSameAggregateAs(aggregate)) {
            return derivedTable.valueNames[i]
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
        nodeA.operation === 'asString' &&
        nodeB.operation === 'asString' &&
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

/** An entry of an order by as an operand: the column it names written where it is used, again in each place (see appendOrderByColumnForExpression) */
class OrderByEntryOperand extends SqlPart {
    readonly entry: OrderByEntry
    readonly query: SelectData
    constructor(entry: OrderByEntry, query: SelectData) {
        super()
        this.entry = entry
        this.query = query
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext): string {
        return sqlBuilder.appendOrderByColumnForExpression(this.entry, this.query, context)
    }
}

export abstract class AbstractSelectSqlBuilder<CONFIG extends ConnectionConfiguration = ConnectionConfiguration> extends AbstractTemporalSqlBuilder<CONFIG> {
    protected buildWith(withData: WithQueryData, context: SqlBuildContext): string {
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
                const values = this.buildWithValues(withView, context)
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
            result += this.escape(this.tableOrViewName(withView, context), false)
            result += this.appendWithColumns(withView, context)
            result += ' as '
            if (customization && customization.beforeWithQuery) {
                result += this.appendRawFragment(customization.beforeWithQuery, context) + ' '
            }
            result += '('
            result += this.buildSelect(withView.selectData, context)
            result += ')'
            if (customization && customization.afterWithQuery) {
                result += ' ' + this.appendRawFragment(customization.afterWithQuery, context)
            }
            recursive = recursive || !!withView.recursive
        }
        context.withGeneratedFinished = true
        return this.appendWithKeyword(recursive) + ' ' + result + ' '
    }
    protected buildWithValues(withValues: WithValuesData, context: SqlBuildContext) {
        let result = this.escape(withValues.name, false)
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
            columns += this.appendColumnAlias(nodeColumn[impl].name, context)
        }
        result += '(' + columns + ')'
        const asSelects = this.writesValuesAsSelects()
        result += asSelects ? ' as (' : ' as (values '

        const values = withValues.values
        let valuesSql = ''
        for (let i = 0, length = values.length; i < length; i++) {
            if (valuesSql) {
                valuesSql += asSelects ? ' union all ' : ', '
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
                valueSql += this.appendSetValue(columnName, i, column, propertyOf(value, columnName), context)
            }
            valuesSql += asSelects ? 'select ' + valueSql + this.fromNoTable() : this.withValuesRowConstructorKeyword() + '(' + valueSql + ')'
        }
        result += valuesSql
        result += ')'
        return result
    }
    writesRecursiveWithsNearTheQueryTheyReferTo(): boolean {
        return false
    }
    /** Whether a `Values` is written with a select for each row, where `values (...)` isn't or loses its parameters */
    protected writesValuesAsSelects(): boolean {
        return false
    }
    protected withValuesRowConstructorKeyword(): string {
        return ''
    }
    protected appendWithColumns(_withData: WithSelectData, _context: SqlBuildContext): string {
        return ''
    }
    protected appendWithKeyword(recursive: boolean): string {
        if (recursive) {
            return 'with recursive'
        }
        return 'with'
    }
    inlineSelectAsValue(query: SelectData, context: SqlBuildContext): string {
        const result = '(' + this.buildInlineSelect(query, context) + ')'
        return result
    }
    inlineSelectAsValueForCondition(query: SelectData, context: SqlBuildContext): string {
        const result = '(' + this.buildInlineSelect(query, context) + ')'
        return result
    }
    buildInlineSelect(query: SelectData, context: SqlBuildContext): string {
        const oldWithGeneratedFinished = context.withGeneratedFinished
        const oldGenerateExternalWith = context.generateExternalWith
        // The and / or of the inner where belong to the inner query: an or around
        // `exists(select … where a and b)` must not see them as its own operand's
        const oldResultingOperation = context.resultingOperation
        context.generateExternalWith = true
        context.withGeneratedFinished = false
        // A select of a having written over a derived table (aggregateOverTheDerivedTable)
        const derivedTable = context.havingOverADerivedTable
        const oldWritingInsideASelect = derivedTable !== undefined && derivedTable.writingInsideASelect
        if (derivedTable !== undefined) {
            derivedTable.writingInsideASelect = true
        }
        const result = this.buildSelectWithColumnsInfo(query, context, {}, false)
        if (derivedTable !== undefined) {
            derivedTable.writingInsideASelect = oldWritingInsideASelect
        }
        context.withGeneratedFinished = oldWithGeneratedFinished
        context.generateExternalWith = oldGenerateExternalWith
        context.resultingOperation = oldResultingOperation
        return result
    }
    buildSelect(query: SelectData, context: SqlBuildContext): string {
        this.ensureRootQuery(query, context)
        const isOutermostQuery = this.isCurrentRootQuery(query, context)
        const result = this.buildSelectWithColumnsInfo(query, context, {}, isOutermostQuery)
        this.resetRootQuery(query, context)
        return result
    }
    private appendCompoundOperator(compoundOperator: CompoundOperator, _context: SqlBuildContext): string {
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
                return ' ' + this.exceptKeyword() + ' '
            case 'exceptAll':
            case 'minusAll':
                return ' ' + this.exceptKeyword() + ' all '
            default:
                throw new TsSqlProcessingError(
                    { reason: 'INTERNAL', internalErrorType: 'invalid compound operator', operator: compoundOperator },
                    'Invalid compound operator: ' + valueForMessage(compoundOperator),
                )
        }
    }
    protected exceptKeyword(): string {
        return 'except'
    }
    // The operators compose as the code reads, which no database does: README.md, "Compound selects"
    protected compoundOperandNeedsGrouping(operand: SelectData, position: 'first' | 'second', operator: CompoundOperator): boolean {
        if (operand.type !== 'compound') {
            return false
        }
        if (position === 'second') {
            return true
        }
        return this.compoundIntersectHasPrecedence() && isIntersectOperator(operator) && !isIntersectOperator(operand.compoundOperator)
    }
    protected compoundIntersectHasPrecedence(): boolean {
        return true
    }
    protected buildSelectWithColumnsInfoForCompound(
        query: SelectData,
        context: SqlBuildContext,
        columnsForInsert: { [name: string]: DBColumn | undefined },
        isOutermostQuery: boolean,
        needsGrouping: boolean,
    ): string {
        const result = this.buildSelectWithColumnsInfo(query, context, columnsForInsert, isOutermostQuery)
        if (needsGrouping || query.limit !== undefined || query.offset !== undefined || this.hasOrderBy(query)) {
            return this.wrapCompoundArm(result, context)
        }
        return result
    }
    /** An arm of a compound query that must be read apart: it orders, limits, or goes before another operator */
    protected wrapCompoundArm(arm: string, _context: SqlBuildContext): string {
        return '(' + arm + ')'
    }
    /** The query has an order by: its entries or a customization of the order by */
    protected hasOrderBy(query: SelectData): boolean {
        return !!(query.orderBy || query.customization?.beforeOrderByItems || query.customization?.afterOrderByItems)
    }
    protected buildFromJoins(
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
                fromJoins += this.appendTableOrViewName(tables[i]!, context)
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
            fromJoins += this.appendTableOrViewName(join.tableOrView, context)
            // A dynamic condition can end up empty (`dynamicOn()` without conditions, or only IfValue conditions
            // without value): it means no restriction, but most databases require the ON clause
            const onCondition = join.on ? this.appendConditionSql(join.on, context, false) : ''
            const joinedWith = onCondition ? undefined : withDataOf(join.tableOrView)
            if (joinedWith && !isWithValuesData(joinedWith) && joinedWith.ignoreWith) {
                // The join with the recursive query (the view built by recursiveUnion*) is what links each level
                // with the previous one. Without it every row of the table joins every row of the previous level:
                // union returns every row of the table, and union all never ends (or the database aborts it)
                throw new TsSqlProcessingError({ reason: 'MISSING_RECURSIVE_CONDITION' }, 'No join condition with the recursive query generated')
            }
            fromJoins += ' on ' + (onCondition || this.trueValueForCondition())
        }

        return fromJoins
    }
    protected appendGroupBySelectColumn(_entry: AnyValueSource, selectColumn: SelectColumnSql, _context: SqlBuildContext, _isOutermostQuery: boolean): string {
        // A group by entry named by its column of the select (`groupBy('level')`): not by its alias, which the database
        // resolves against the columns of the from first (README.md, "A plain select"). The databases whose placeholders
        // can be repeated override it
        if (selectColumn.paramsStart === selectColumn.paramsEnd) {
            return selectColumn.sql
        }
        return this.appendGroupByPosition(selectColumn)
    }
    appendSelectColumnReference(column: AnyValueSource, context: SqlBuildContext): string {
        // A column of the select the having refers to (having(columns => ...))
        const overTheDerivedTable = this.selectColumnOverTheDerivedTable(column, context)
        if (overTheDerivedTable !== undefined) {
            return overTheDerivedTable
        }
        const selectColumn = context.selectColumnsSql?.get(column)
        if (!selectColumn) {
            return this.appendSql(nodeOf(column), context, false)
        }
        return this.appendSelectColumnReferenceSql(selectColumn, context)
    }
    appendSelectColumnReferenceForCondition(column: AnyValueSource, context: SqlBuildContext): string {
        // A column of the select written where a condition goes: a boolean of the having, or any value of a fragment,
        // which writes each of its values that way. The value the select list writes is a condition too
        return this.appendSelectColumnReference(column, context)
    }
    protected appendSelectColumnReferenceSql(selectColumn: SelectColumnSql, _context: SqlBuildContext): string {
        // The same SQL as the select list, with the same parameters: the same expression for the database
        return selectColumn.sql
    }
    /** The alias the select list wrote for that column, under that name */
    private selectColumnAliasOf(column: AnyValueSource, name: string, context: SqlBuildContext): string | undefined {
        const selectColumn = context.selectColumnsSql?.get(column)
        return selectColumn && selectColumn.name === name ? selectColumn.alias : undefined
    }
    protected appendGroupByPosition(selectColumn: SelectColumnSql): string {
        return '' + selectColumn.position
    }
    /**
     * A select whose having reads a column of the select inside a select, or, on a database that reads it as an aggregate
     * of that select, an aggregate of the select inside a select, is written over a derived table: see GROUPING.md, "The
     * having over a derived table"
     */
    private needsHavingOverADerivedTable(query: PlainSelectData, having: ValueSourceNode, columns: FlatQueryColumns): boolean {
        const needed =
            (query.havingColumnNames !== undefined && !having.isAllowed(this, 'notAllowedInsideASelect')) ||
            (!this.supportAggregateOfTheOuterSelectInASelect() && this.hasAnAggregateOfTheSelectInsideASelect(having))
        if (!needed) {
            return false
        }
        for (const property in columns) {
            if (!property) {
                // A column without an alias can't be read from the derived table
                return false
            }
        }
        return true
    }
    /**
     * Whether the database reads an aggregate of the tables of a select, written inside a select of its having, as an
     * aggregate of the outer select (see GROUPING.md, "The having over a derived table")
     */
    protected supportAggregateOfTheOuterSelectInASelect(): boolean {
        return true
    }
    private newHavingOverADerivedTable(
        query: PlainSelectData,
        having: ValueSourceNode | undefined,
        columnsOverIt: Set<AnyValueSource> | undefined,
        context: SqlBuildContext,
    ): HavingOverADerivedTable {
        return {
            alias: this.newGeneratedName('grouped', context),
            query,
            having,
            columnsOverIt,
            valuesToWrite: [],
            requiredColumns: new Set(),
            tablesOrViews: tablesOrViewsOfTheSelect(query),
            selectColumnsSql: new Map(),
            columns: [],
            values: [],
            valueNames: [],
            aggregatesInsideASelect: [],
            writingInsideASelect: false,
            valueColumns: 0,
            outer: context.havingOverADerivedTable,
        }
    }
    /**
     * The columns of the select, and the values of its order by, with an aggregate of the select inside a select, on a
     * database that reads it as an aggregate of that select: they are written over a derived table (see GROUPING.md, "The
     * having over a derived table")
     */
    private columnsWithAnAggregateOfTheSelectInsideASelect(query: PlainSelectData, columns: FlatQueryColumns): Set<AnyValueSource> | undefined {
        if (query.groupBy.length <= 0 && query.having === undefined) {
            // Without a group by, a select with a column of its tables doesn't aggregate: an aggregate of it in a select
            // inside would make the query invalid, not give other rows
            for (const property in columns) {
                const column = columns[property]!
                if (isColumn(column) && !query.outerTablesOrViews?.includes(asDBColumnValueSource(column)[impl].tableOrView)) {
                    return undefined
                }
            }
        }
        let result: Set<AnyValueSource> | undefined = undefined
        let withoutAlias = false
        for (const property in columns) {
            const column = columns[property]!
            if (
                !isColumn(column) &&
                nodeOf(column).contains(this, aggregatesAlsoInsideSelects) &&
                this.hasAnAggregateOfTheSelectInsideASelect(nodeOf(column))
            ) {
                ;(result ??= new Set()).add(column)
            }
            withoutAlias = withoutAlias || !property
        }
        const orderBy = query.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const expression = orderBy[i]!.expression
                if (
                    isValueSource(expression) &&
                    !isColumn(expression) &&
                    nodeOf(expression).contains(this, aggregatesAlsoInsideSelects) &&
                    this.hasAnAggregateOfTheSelectInsideASelect(nodeOf(expression))
                ) {
                    ;(result ??= new Set()).add(expression)
                }
            }
        }
        // A column without an alias can't be read from the derived table
        return withoutAlias ? undefined : result
    }
    /**
     * The columns of the select written over its derived table, before the derived table is written (the parameters of
     * the columns written over it come first): what the derived table gives for them is decided here, and written by
     * appendValuesOfTheDerivedTable
     */
    private appendColumnsOfTheSelectOverItsDerivedTable(
        query: PlainSelectData,
        columns: FlatQueryColumns,
        columnsOverIt: Set<AnyValueSource>,
        columnsForInsert: { [name: string]: DBColumn | undefined },
        derivedTable: HavingOverADerivedTable,
        convertsResultColumns: boolean,
        isOutermostQuery: boolean,
        innerAliases: boolean,
        context: SqlBuildContext,
    ): string {
        const values = derivedTable.values
        const orderBy = query.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const expression = orderBy[i]!.expression
                if (
                    !isValueSource(expression) ||
                    columnsOverIt.has(expression) ||
                    values.includes(nodeOf(expression)) ||
                    selectColumnNameOf(query.columns, expression, '') !== undefined
                ) {
                    continue
                }
                this.newValueOfTheDerivedTable(nodeOf(expression), derivedTable, context)
            }
        }
        const aggregates = this.aggregatesOfTheSelectInTheHaving(derivedTable, derivedTable.requiredColumns, columnsOverIt)
        for (let i = 0, length = aggregates.length; i < length; i++) {
            const aggregate = aggregates[i]!
            if (values.includes(aggregate)) {
                continue
            }
            const name = this.nameOfTheSameAggregateInTheSelect(
                columns,
                columnsOverIt,
                columnsForInsert,
                aggregate,
                derivedTable,
                isOutermostQuery,
                innerAliases,
                context,
            )
            if (name !== undefined) {
                values.push(aggregate)
                derivedTable.valueNames.push(name)
                continue
            }
            this.newValueOfTheDerivedTable(aggregate, derivedTable, context)
        }

        let result = ''
        let position = 0
        for (const property in columns) {
            position++
            const column = columns[property]!
            const columnForInsert = columnsForInsert[property]
            const alias = this.aliasOfTheSelectColumn(column, property, position, columnForInsert, isOutermostQuery, innerAliases, context)
            let sql = columnsOverIt.has(column)
                ? this.appendOverTheDerivedTable(derivedTable, undefined, column, isOutermostQuery, context)
                : derivedTable.alias + '.' + alias
            if (convertsResultColumns && !columnForInsert) {
                sql = this.appendResultColumnProjection(column, sql, context)
            }
            result += (result ? ', ' : '') + sql + ' as ' + alias
        }
        return result
    }
    /** The name over the derived table of a column of the select it gives that is the same aggregate */
    private nameOfTheSameAggregateInTheSelect(
        columns: FlatQueryColumns,
        columnsOverIt: Set<AnyValueSource>,
        columnsForInsert: { [name: string]: DBColumn | undefined },
        aggregate: ValueSourceNode,
        derivedTable: HavingOverADerivedTable,
        isOutermostQuery: boolean,
        innerAliases: boolean,
        context: SqlBuildContext,
    ): string | undefined {
        let position = 0
        for (const property in columns) {
            position++
            const column = columns[property]!
            const node = nodeOf(column)
            if (!columnsOverIt.has(column) && (node === aggregate || node.isTheSameAggregateAs(aggregate))) {
                return (
                    derivedTable.alias +
                    '.' +
                    this.aliasOfTheSelectColumn(column, property, position, columnsForInsert[property], isOutermostQuery, innerAliases, context)
                )
            }
        }
        const values = derivedTable.values
        for (let i = 0, length = values.length; i < length; i++) {
            if (values[i]!.isTheSameAggregateAs(aggregate)) {
                return derivedTable.valueNames[i]
            }
        }
        return undefined
    }
    /** The alias of a column of the select, in the select list */
    private aliasOfTheSelectColumn(
        column: AnyValueSource,
        property: string,
        position: number,
        columnForInsert: DBColumn | undefined,
        isOutermostQuery: boolean,
        innerAliases: boolean,
        context: SqlBuildContext,
    ): string {
        if (innerAliases && !columnForInsert && this.isConvertedResultColumn(column, context)) {
            return this.appendColumnAlias(this.resultConversionInnerAlias(property), context)
        } else if (isOutermostQuery) {
            return this.appendResultColumnAlias(position - 1, property, context)
        }
        return this.appendColumnAlias(property, context)
    }
    /** The start of the select over the derived table: the select keyword, its customization and the distinct */
    private appendSelectStartOverTheDerivedTable(query: PlainSelectData, context: SqlBuildContext): string {
        const customization = query.customization
        let result = 'select '
        if (customization && customization.afterSelectKeyword) {
            result += this.appendRawFragment(customization.afterSelectKeyword, context) + ' '
        }
        if (query.distinct) {
            result += 'distinct '
        }
        if (customization && customization.beforeColumns) {
            result += this.appendRawFragment(customization.beforeColumns, context) + ' '
        }
        return result
    }
    /**
     * The columns the derived table gives besides the columns of the select: each value of the order by that isn't a
     * column of the select, each aggregate of the select in the having that isn't one either, and each column of the
     * tables of the select the having reads outside its aggregates
     */
    private appendValuesOfTheDerivedTable(
        query: PlainSelectData,
        derivedTable: HavingOverADerivedTable,
        requireComma: boolean,
        context: SqlBuildContext,
    ): string {
        let result = ''
        if (derivedTable.columnsOverIt !== undefined) {
            // Decided by appendColumnsOfTheSelectOverItsDerivedTable
            const valuesToWrite = derivedTable.valuesToWrite
            for (let i = 0, length = valuesToWrite.length; i < length; i++) {
                const { value, alias } = valuesToWrite[i]!
                result += (result || requireComma ? ', ' : '') + this.appendSelectColumn(value.valueSource, context, undefined, false) + ' as ' + alias
            }
            for (const column of derivedTable.requiredColumns) {
                result += (result || requireComma ? ', ' : '') + this.appendSql(nodeOf(column), context, false) + ' as ' + this.fakeColumnName(column, context)
            }
            return result
        }
        const values = derivedTable.values
        const valueNames = derivedTable.valueNames
        const orderBy = query.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const expression = orderBy[i]!.expression
                if (!isValueSource(expression) || values.includes(nodeOf(expression)) || selectColumnNameOf(query.columns, expression, '') !== undefined) {
                    continue
                }
                result += this.appendValueOfTheDerivedTable(nodeOf(expression), derivedTable, context)
            }
        }
        const requiredColumns = new Set<DBColumn>()
        const aggregates = this.aggregatesOfTheSelectInTheHaving(derivedTable, requiredColumns, undefined)
        for (let i = 0, length = aggregates.length; i < length; i++) {
            const aggregate = aggregates[i]!
            if (values.includes(aggregate)) {
                continue
            }
            // The same aggregate written again is the same column: one of the select, or one the derived table gives
            const name = nameOfTheSameAggregate(derivedTable, aggregate)
            if (name !== undefined) {
                values.push(aggregate)
                valueNames.push(name)
                continue
            }
            result += this.appendValueOfTheDerivedTable(aggregate, derivedTable, context)
        }
        for (const column of requiredColumns) {
            result += ', ' + this.appendSql(nodeOf(column), context, false) + ' as ' + this.fakeColumnName(column, context)
        }
        return result
    }
    /**
     * The aggregates of the select the having of the derived table reads, and the columns written over it: the walk with
     * `'havingOverADerivedTable'`, which also fills the columns of the tables of the select they read outside the
     * aggregates and keeps in the derived table the aggregates found inside a select (`aggregatesInsideASelect`). Read
     * before anything is written: a select written below walks its own having with the same lists
     */
    private aggregatesOfTheSelectInTheHaving(
        derivedTable: HavingOverADerivedTable,
        requiredColumns: Set<DBColumn>,
        columnsOverIt: Set<AnyValueSource> | undefined,
    ): ValueSourceNode[] {
        const found = this.aggregatesOfTheSelectFound()
        const foundInsideASelect = this.aggregatesOfTheSelectFoundInsideASelect()
        // What a walk that threw left
        found.length = 0
        foundInsideASelect.length = 0
        try {
            registerRequiredColumnOf(derivedTable.having, this, requiredColumns, derivedTable.tablesOrViews, 'havingOverADerivedTable')
            if (columnsOverIt !== undefined) {
                for (const column of columnsOverIt) {
                    registerRequiredColumnOf(column, this, requiredColumns, derivedTable.tablesOrViews, 'havingOverADerivedTable')
                }
            }
            const aggregatesInsideASelect = derivedTable.aggregatesInsideASelect
            for (let i = 0, length = foundInsideASelect.length; i < length; i++) {
                aggregatesInsideASelect.push(foundInsideASelect[i]!)
            }
            return found.slice()
        } finally {
            found.length = 0
            foundInsideASelect.length = 0
        }
    }
    /** A value the derived table gives as a column of its own, `_value_N_` */
    private appendValueOfTheDerivedTable(value: ValueSourceNode, derivedTable: HavingOverADerivedTable, context: SqlBuildContext): string {
        const alias = this.newValueOfTheDerivedTable(value, derivedTable, context)
        return ', ' + this.appendSelectColumn(value.valueSource, context, undefined, false) + ' as ' + alias
    }
    /** The name of a value the derived table gives as a column of its own, `_value_N_`, to be written in it */
    private newValueOfTheDerivedTable(value: ValueSourceNode, derivedTable: HavingOverADerivedTable, context: SqlBuildContext): string {
        const alias = this.appendColumnAlias(generatedName('value', derivedTable.valueColumns + 1), context)
        derivedTable.valueColumns++
        derivedTable.values.push(value)
        derivedTable.valueNames.push(derivedTable.alias + '.' + alias)
        derivedTable.valuesToWrite.push({ value, alias })
        return alias
    }
    aggregateOverTheDerivedTable(node: ValueSourceNode, context: SqlBuildContext): string | undefined {
        for (let derivedTable = context.havingOverADerivedTable; derivedTable !== undefined; derivedTable = derivedTable.outer) {
            if (derivedTable.writingInsideASelect && !derivedTable.aggregatesInsideASelect.includes(node)) {
                // Inside a select, the same aggregate the derived table gives may be an aggregate of that select
                continue
            }
            const name = valueOverTheDerivedTable(derivedTable, node)
            if (name !== undefined) {
                return name
            }
        }
        return undefined
    }
    /** The columns of the select read from its derived table, converted when the select is the outermost query */
    private appendColumnsOverTheDerivedTable(
        columns: FlatQueryColumns,
        columnsForInsert: { [name: string]: DBColumn | undefined },
        derivedTable: HavingOverADerivedTable,
        convertsResultColumns: boolean,
        selectOfAggregatedArrayValues: boolean,
        context: SqlBuildContext,
    ): string {
        const columnsOfTheDerivedTable = derivedTable.columns
        let result = ''
        for (let i = 0, length = columnsOfTheDerivedTable.length; i < length; i++) {
            const { property, alias } = columnsOfTheDerivedTable[i]!
            let sql = derivedTable.alias + '.' + alias
            const column = columns[property]
            if (convertsResultColumns && column && !columnsForInsert[property]) {
                sql = this.appendResultColumnProjection(column, sql, context)
            } else if (selectOfAggregatedArrayValues && column) {
                sql = this.appendAggregatedArrayValueProjection(column, sql, context)
            }
            result += (result ? ', ' : '') + sql + ' as ' + alias
        }
        return result
    }
    /** The having written as the where over the derived table */
    private appendWhereOverTheDerivedTable(derivedTable: HavingOverADerivedTable, context: SqlBuildContext): string {
        const having = derivedTable.having
        if (having === undefined) {
            return ''
        }
        const condition = this.appendOverTheDerivedTable(derivedTable, having, undefined, false, context)
        return condition ? ' where ' + condition : ''
    }
    /** The having, as a condition, or a column of the select or a value of its order by, written over the derived table */
    private appendOverTheDerivedTable(
        derivedTable: HavingOverADerivedTable,
        having: ValueSourceNode | undefined,
        column: AnyValueSource | undefined,
        isOutermostQuery: boolean,
        context: SqlBuildContext,
    ): string {
        const oldSafeTableOrView = context.safeTableOrView
        const oldSelectColumnsSql = context.selectColumnsSql
        const oldFakeNamesOf = context.fakeNamesOf
        const oldHavingOverADerivedTable = context.havingOverADerivedTable
        this.setSafeTableOrView(context, undefined)
        context.selectColumnsSql = derivedTable.selectColumnsSql
        context.havingOverADerivedTable = derivedTable
        const fakeNamesOf = new Set(derivedTable.tablesOrViews)
        if (oldFakeNamesOf) {
            for (const tableOrView of oldFakeNamesOf) {
                fakeNamesOf.add(tableOrView)
            }
        }
        context.fakeNamesOf = fakeNamesOf
        let result = ''
        if (column !== undefined) {
            result = this.appendSelectColumn(column, context, undefined, isOutermostQuery)
        } else if (having !== undefined) {
            result = this.appendConditionSql(having, context, false)
        }
        context.fakeNamesOf = oldFakeNamesOf
        context.havingOverADerivedTable = oldHavingOverADerivedTable
        context.selectColumnsSql = oldSelectColumnsSql
        this.setSafeTableOrView(context, oldSafeTableOrView)
        return result
    }
    /** The order by written over the derived table, where the columns of the select, and its values, are its columns */
    private appendOrderByOverTheDerivedTable(
        query: PlainSelectData,
        derivedTable: HavingOverADerivedTable,
        convertsResultColumns: boolean,
        context: SqlBuildContext,
    ): string {
        const oldOrderByOnWrapper = context.orderByOnWrapper
        const oldResultConversionWrapperAlias = context.resultConversionWrapperAlias
        const oldHavingOverADerivedTable = context.havingOverADerivedTable
        context.orderByOnWrapper = true
        context.resultConversionWrapperAlias = convertsResultColumns ? derivedTable.alias : undefined
        context.havingOverADerivedTable = derivedTable
        const result = this.buildSelectOrderBy(query, context)
        context.havingOverADerivedTable = oldHavingOverADerivedTable
        context.resultConversionWrapperAlias = oldResultConversionWrapperAlias
        context.orderByOnWrapper = oldOrderByOnWrapper
        return result
    }
    /** A column of a select written over a derived table, in its where or in a select inside it: its column there */
    protected selectColumnOverTheDerivedTable(column: AnyValueSource, context: SqlBuildContext): string | undefined {
        for (let derivedTable = context.havingOverADerivedTable; derivedTable !== undefined; derivedTable = derivedTable.outer) {
            const selectColumn = derivedTable.selectColumnsSql.get(column)
            if (selectColumn !== undefined) {
                return derivedTable.alias + '.' + selectColumn.alias
            }
        }
        return undefined
    }
    protected buildSelectGroupBy(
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
            const entry = groupBy[i]!
            if (i > 0) {
                result += ', '
            }
            const selectColumn = selectColumnsSql?.get(entry)
            if (selectColumn) {
                result += this.appendGroupBySelectColumn(entry, selectColumn, context, isOutermostQuery)
            } else {
                result += this.appendValueTerm(this.appendSelectColumn(entry, context, undefined, isOutermostQuery), nodeOf(entry), context)
            }
        }
        return result
    }
    /** The two queries of a compound query joined by its operator, without its order by and its limit */
    protected buildCompoundCore(
        query: CompoundSelectData,
        context: SqlBuildContext,
        columnsForInsert: { [name: string]: DBColumn | undefined },
        isOutermostQuery: boolean,
    ): string {
        if (this.uuidTextKeepsTheUuidType()) {
            const uuidTexts = this.uuidTextsMixedWithOtherTexts(query)
            if (uuidTexts) {
                const previous = context.uuidTextsAsText
                if (previous) {
                    for (const value of previous) {
                        uuidTexts.add(value)
                    }
                }
                context.uuidTextsAsText = uuidTexts
                try {
                    return this.buildCompoundCoreArms(query, context, columnsForInsert, isOutermostQuery)
                } finally {
                    context.uuidTextsAsText = previous
                }
            }
        }
        return this.buildCompoundCoreArms(query, context, columnsForInsert, isOutermostQuery)
    }
    /**
     * The text of a uuid received in a column of the result (`asString()`) is lowered by the library: the database
     * gives it in upper case (SQL Server)
     */
    lowerCaseUuidTextReceived(): boolean {
        return false
    }
    /** The uuid texts of the columns of the arms of a compound query where another arm has a text that isn't a uuid */
    private uuidTextsMixedWithOtherTexts(query: CompoundSelectData): Set<AnyValueSource> | undefined {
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
    private buildCompoundCoreArms(
        query: CompoundSelectData,
        context: SqlBuildContext,
        columnsForInsert: { [name: string]: DBColumn | undefined },
        isOutermostQuery: boolean,
    ): string {
        let compoundCore = ''
        compoundCore += this.buildSelectWithColumnsInfoForCompound(
            query.firstQuery,
            context,
            columnsForInsert,
            isOutermostQuery,
            this.compoundOperandNeedsGrouping(query.firstQuery, 'first', query.compoundOperator),
        )
        compoundCore += this.appendCompoundOperator(query.compoundOperator, context)
        compoundCore += this.buildSelectWithColumnsInfoForCompound(
            query.secondQuery,
            context,
            columnsForInsert,
            isOutermostQuery,
            this.compoundOperandNeedsGrouping(query.secondQuery, 'second', query.compoundOperator),
        )
        return compoundCore
    }
    protected buildSelectWithColumnsInfo(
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
        const needAggregateArrayWrapper = this.needsAggregateArrayWrapper(query, context)
        const arrayAlias = needAggregateArrayWrapper ? this.newGeneratedName('array', context) : ''

        if (query.type === 'compound') {
            this.setSafeTableOrView(context, undefined)

            let selectQuery = ''

            if (needAggregateArrayWrapper) {
                selectQuery += this.appendAggregateArrayWrapperBegin(query, context, arrayAlias)
                context.aggregateArrayWrapped = true
            }

            if (customization && customization.beforeQuery) {
                selectQuery += this.appendRawFragment(customization.beforeQuery, context) + ' '
            }

            selectQuery += this.buildWith(query, context)

            const emitOrderBy = !query.asInlineAggregatedArrayValue || !this.supportOrderByWhenAggregateArray() || context.aggregateArrayWrapped
            // The columns of the outermost compound are converted over a query that wraps it, never in its arms
            const conversionWrap = isOutermostQuery && !context.resultConversionDeferred && this.needsResultConversionWrap(query, context)
            const wrapCompoundOrderBy = (emitOrderBy && this.needsCompoundOrderByWrap(query)) || conversionWrap

            const oldResultConversionDeferred = context.resultConversionDeferred
            const oldResultConversionWithAllColumns = context.resultConversionWithAllColumns
            if (conversionWrap) {
                context.resultConversionDeferred = true
                context.resultConversionWithAllColumns = this.hasCustomizedColumns(query)
            }
            const compoundCore = this.buildCompoundCore(query, context, columnsForInsert, isOutermostQuery)
            context.resultConversionDeferred = oldResultConversionDeferred

            if (wrapCompoundOrderBy) {
                const wrapperAlias = this.newGeneratedName('sorted', context)
                selectQuery +=
                    'select ' +
                    (conversionWrap ? this.appendResultConversionWrapperColumns(query, context, wrapperAlias) : '*') +
                    ' from (' +
                    compoundCore +
                    ')'
                selectQuery += this.supportTableAliasWithAs() ? ' as ' + wrapperAlias : ' ' + wrapperAlias
                if (emitOrderBy) {
                    const oldSafeTableOrViewInOrderBy = context.safeTableOrView
                    const oldResultConversionWrapperAlias = context.resultConversionWrapperAlias
                    const oldOrderByOnWrapper = context.orderByOnWrapper
                    this.setSafeTableOrView(context, undefined)
                    context.resultConversionWrapperAlias = conversionWrap ? wrapperAlias : undefined
                    context.orderByOnWrapper = true
                    selectQuery += this.buildSelectOrderBy(query, context)
                    context.orderByOnWrapper = oldOrderByOnWrapper
                    context.resultConversionWrapperAlias = oldResultConversionWrapperAlias
                    this.setSafeTableOrView(context, oldSafeTableOrViewInOrderBy)
                }
            } else {
                selectQuery += compoundCore
                if (emitOrderBy) {
                    const oldSafeTableOrViewInOrderBy = context.safeTableOrView
                    this.setSafeTableOrView(context, undefined)
                    selectQuery += this.buildSelectOrderBy(query, context)
                    this.setSafeTableOrView(context, oldSafeTableOrViewInOrderBy)
                }
            }
            context.resultConversionWithAllColumns = oldResultConversionWithAllColumns
            if (!query.asInlineAggregatedArrayValue || !this.supportLimitWhenAggregateArray() || context.aggregateArrayWrapped) {
                selectQuery += this.buildSelectLimitOffset(query, context)
            }

            selectQuery += this.buildSelectAsAggregatedArray(query, context)

            if (customization && customization.afterQuery) {
                selectQuery += ' ' + this.appendRawFragment(customization.afterQuery, context)
            }

            if (needAggregateArrayWrapper) {
                selectQuery += this.appendAggregateArrayWrapperEnd(query, context, arrayAlias)
            }

            this.setSafeTableOrView(context, oldSafeTableOrView)
            context.withGenerated = oldWithGenerated
            context.withGeneratedFinished = oldWithGeneratedFinished
            context.aggregateArrayWrapped = oldAggregateArrayWrapped
            context.orderByOnWrapper = oldOrderByOnWrapper
            context.namesResultColumns = oldNamesResultColumns
            return selectQuery
        }

        // Inside a subquery the fake names (the columns pre-projected into the `_old_` subquery of an update) apply
        // only to the outer tables the subquery references, the ones of its outerTablesOrViews; its own tables
        // keep their names.
        const outerTablesOrViews = query.outerTablesOrViews
        const oldFakeNameOf = context.fakeNamesOf
        if (oldFakeNameOf) {
            if (outerTablesOrViews) {
                const newFakeNameOf = new Set<AnyTableOrView>()
                for (let i = 0, length = outerTablesOrViews.length; i < length; i++) {
                    const v = outerTablesOrViews[i]!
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
            this.setSafeTableOrView(context, tables[0])
        } else {
            this.setSafeTableOrView(context, undefined)
        }

        let selectQuery = ''

        if (needAggregateArrayWrapper) {
            selectQuery += this.appendAggregateArrayWrapperBegin(query, context, arrayAlias)
            context.aggregateArrayWrapped = true
        }

        if (customization && customization.beforeQuery) {
            selectQuery += this.appendRawFragment(customization.beforeQuery, context) + ' '
        }

        selectQuery += this.buildWith(query, context)
        const selectStart = selectQuery.length
        selectQuery += 'select '

        const columns: FlatQueryColumns = {}
        flattenQueryColumns(query.columns, columns, '')

        // The distinct of an aggregated array whose values are converted, applied to the values: see
        // `getDistinctAggregatedArrayToWrap`
        const distinctAggregatedArray = this.getDistinctAggregatedArrayToWrap(query, columns)
        // The columns of the select are the values of the JSON of an aggregated array
        const selectOfAggregatedArrayValues = !isOutermostQuery && this.isSelectOfAggregatedArrayValues(query)
        // A having that reads a column of the select inside a select, or a column of the select with an aggregate of the
        // select inside a select on the databases that read it as one of that select: the select is written over a
        // derived table. Inside the wrapper of an aggregated array the select writes its columns as any select does; a
        // select of the values of an aggregated array writes them over its derived table
        const supportAggregateOfTheOuterSelectInASelect = this.supportAggregateOfTheOuterSelectInASelect()
        const derivedTableAllowed =
            (query.having !== undefined || !supportAggregateOfTheOuterSelectInASelect) &&
            !distinctAggregatedArray &&
            (needAggregateArrayWrapper || selectOfAggregatedArrayValues || !this.needsAggregateArrayColumnsTransformation(query, context))
        const columnsOverTheDerivedTable =
            derivedTableAllowed && !supportAggregateOfTheOuterSelectInASelect ? this.columnsWithAnAggregateOfTheSelectInsideASelect(query, columns) : undefined
        const derivedTable =
            columnsOverTheDerivedTable !== undefined ||
            (derivedTableAllowed &&
                query.having &&
                (query.havingColumnNames !== undefined || !supportAggregateOfTheOuterSelectInASelect) &&
                this.needsHavingOverADerivedTable(query, query.having, columns))
                ? this.newHavingOverADerivedTable(query, query.having, columnsOverTheDerivedTable, context)
                : undefined

        // Over a derived table these go in the select the user reads, around it
        const outerSelectStart = derivedTable ? this.appendSelectStartOverTheDerivedTable(query, context) : ''

        if (!derivedTable && customization && customization.afterSelectKeyword) {
            selectQuery += this.appendRawFragment(customization.afterSelectKeyword, context) + ' '
        }

        if ((query.distinct && !derivedTable) || distinctAggregatedArray) {
            selectQuery += 'distinct '
        }

        if (!derivedTable && customization && customization.beforeColumns) {
            selectQuery += this.appendRawFragment(customization.beforeColumns, context) + ' '
        }

        // An order by written over a query that wraps the select; the columns of the outermost select are converted
        // there when they can't be converted in the select itself
        const emitOrderBy = !query.asInlineAggregatedArrayValue || !this.supportOrderByWhenAggregateArray() || context.aggregateArrayWrapped
        const distinctConversionWrap =
            !derivedTable && isOutermostQuery && !needAggregateArrayWrapper && this.needsDistinctConversionWrap(query, columns, context)
        const conversionOnWrapper =
            distinctConversionWrap ||
            (!derivedTable &&
                isOutermostQuery &&
                !context.resultConversionDeferred &&
                this.hasConvertedResultColumn(columns, context) &&
                emitOrderBy &&
                !needAggregateArrayWrapper &&
                this.needsSelectOrderByWrap(query, context))
        const convertsResultColumns = isOutermostQuery && !conversionOnWrapper && !context.resultConversionDeferred
        // Over a derived table the select the user reads converts them
        const convertColumns = convertsResultColumns && !derivedTable
        const oldResultConversionWithAllColumns = context.resultConversionWithAllColumns
        if (conversionOnWrapper) {
            context.resultConversionWithAllColumns = this.hasCustomizedColumns(query)
        }
        // The columns the query that wraps this select converts, when it passes on every column, have another alias here
        const innerAliases = isOutermostQuery && !convertsResultColumns && context.resultConversionWithAllColumns
        // The columns written over the derived table come first in the text, before the derived table
        const columnsOverTheDerivedTableSql =
            derivedTable !== undefined && columnsOverTheDerivedTable !== undefined
                ? this.appendColumnsOfTheSelectOverItsDerivedTable(
                      query,
                      columns,
                      columnsOverTheDerivedTable,
                      columnsForInsert,
                      derivedTable,
                      convertsResultColumns,
                      isOutermostQuery,
                      innerAliases,
                      context,
                  )
                : undefined
        // The SQL of each column of the select, for the group by, the having, the distinct and the order by that refer to it
        const selectColumnsSql = derivedTable
            ? derivedTable.selectColumnsSql
            : query.groupBy.length > 0 || query.having || query.distinct || (query.orderBy && query.orderBy.length > 0)
              ? new Map<AnyValueSource, SelectColumnSql>()
              : undefined
        if (distinctAggregatedArray) {
            selectQuery += this.appendDistinctAggregatedArrayValues(distinctAggregatedArray.aggregatedArrayColumns, context)
        } else if (needAggregateArrayWrapper || !this.needsAggregateArrayColumnsTransformation(query, context)) {
            let requireComma = false
            let position = 0
            // The position of the column in this select list: a column written over the derived table isn't in it
            let positionInTheList = 0
            for (const property in columns) {
                position++
                if (columnsOverTheDerivedTable !== undefined && columnsOverTheDerivedTable.has(columns[property]!)) {
                    continue
                }
                if (requireComma) {
                    selectQuery += ', '
                }
                positionInTheList++
                const columnForInsert = columnsForInsert[property]
                const paramsStart = context.params.length
                const columnSql = this.appendSelectColumn(columns[property]!, context, columnForInsert, isOutermostQuery)
                const paramsEnd = context.params.length
                if (convertColumns && !columnForInsert) {
                    selectQuery += this.appendResultColumnProjection(columns[property]!, columnSql, context)
                } else if (selectOfAggregatedArrayValues && !derivedTable) {
                    selectQuery += this.appendAggregatedArrayValueProjection(columns[property]!, columnSql, context)
                } else {
                    selectQuery += columnSql
                }
                let alias: string | undefined
                if (property) {
                    // The rule of aliasOfTheSelectColumn, written here: the call measured 2 % on build.select-simple
                    if (innerAliases && !columnForInsert && this.isConvertedResultColumn(columns[property]!, context)) {
                        alias = this.appendColumnAlias(this.resultConversionInnerAlias(property), context)
                    } else if (isOutermostQuery) {
                        alias = this.appendResultColumnAlias(position - 1, property, context)
                    } else {
                        alias = this.appendColumnAlias(property, context)
                    }
                    selectQuery += ' as ' + alias
                    if (derivedTable) {
                        derivedTable.columns.push({ property, alias })
                    }
                }
                if (selectColumnsSql && (!columnForInsert || (derivedTable && !isBooleanValueSource(asNodeValueSource(columns[property]!))))) {
                    // Over a derived table a column for an insert is its column too, when its SQL is its value (a
                    // boolean is written for the boolean of the column)
                    selectColumnsSql.set(columns[property]!, { sql: columnSql, name: property, alias, position: positionInTheList, paramsStart, paramsEnd })
                }
                requireComma = true
            }
            if (derivedTable) {
                selectQuery += this.appendValuesOfTheDerivedTable(query, derivedTable, requireComma, context)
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
            selectQuery += this.appendAggregateArrayColumns(aggregatedArrayColumns, false, context, query)
        }

        if (tablesLength <= 0) {
            selectQuery += this.fromNoTable()
        } else {
            selectQuery += ' from '
            selectQuery += this.buildFromJoins(tables, joins, query.requiredTablesOrViews, context)
        }

        const where = query.where
        if (where) {
            const whereCondition = this.appendConditionSql(where, context, false)
            if (whereCondition) {
                selectQuery += (tablesLength <= 0 ? this.fromNoTableBeforeWhere() : '') + ' where ' + whereCondition
            }
        }

        // Oracle recursive
        const startWith = query.startWith
        if (startWith) {
            const startWithCondition = this.appendConditionSql(startWith, context, false)
            if (startWithCondition) {
                selectQuery += ' start with ' + startWithCondition
            }
        }

        // Oracle recursive
        const connectBy = query.connectBy
        if (connectBy) {
            const connectByCondition = this.appendConditionSql(connectBy, context, false)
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

        selectQuery += this.buildSelectGroupBy(query, context, isOutermostQuery, selectColumnsSql)

        const having = query.having
        if (derivedTable) {
            if (customization && customization.customWindow) {
                selectQuery += ' window '
                selectQuery += this.appendRawFragment(customization.customWindow, context)
            }
            selectQuery =
                selectQuery.substring(0, selectStart) +
                outerSelectStart +
                (columnsOverTheDerivedTableSql ??
                    this.appendColumnsOverTheDerivedTable(
                        columns,
                        columnsForInsert,
                        derivedTable,
                        convertsResultColumns,
                        selectOfAggregatedArrayValues,
                        context,
                    )) +
                ' from (' +
                selectQuery.substring(selectStart) +
                ')' +
                (this.supportTableAliasWithAs() ? ' as ' : ' ') +
                derivedTable.alias +
                this.appendWhereOverTheDerivedTable(derivedTable, context)
        } else if (having) {
            const oldSelectColumnsSql = context.selectColumnsSql
            context.selectColumnsSql = selectColumnsSql
            const havingCondition = this.appendHavingCondition(having, context)
            context.selectColumnsSql = oldSelectColumnsSql
            if (havingCondition) {
                selectQuery += ' having ' + havingCondition
            }
        }

        if (!derivedTable && customization && customization.customWindow) {
            selectQuery += ' window '
            selectQuery += this.appendRawFragment(customization.customWindow, context)
        }

        if (distinctAggregatedArray) {
            // The aggregate over the distinct values, which it converts
            const wrapperAlias = this.newGeneratedName('array', context)
            const property = distinctAggregatedArray.property
            let aggregate = this.appendAggregateArrayWrappedColumns(distinctAggregatedArray.aggregatedArrayColumns, context, wrapperAlias)
            if (isOutermostQuery) {
                aggregate = this.finalizeAggregatedArrayResult(aggregate)
                if (convertColumns) {
                    aggregate = this.appendResultColumnProjection(columns[property]!, aggregate, context)
                }
            }
            if (property) {
                aggregate += ' as ' + (isOutermostQuery ? this.appendResultColumnAliasOf(property, context) : this.appendColumnAlias(property, context))
            }
            selectQuery =
                selectQuery.substring(0, selectStart) +
                'select ' +
                aggregate +
                ' from (' +
                selectQuery.substring(selectStart) +
                ')' +
                (this.supportTableAliasWithAs() ? ' as ' : ' ') +
                wrapperAlias
        }

        if (emitOrderBy) {
            const oldSafeTableOrViewInOrderBy = context.safeTableOrView
            const oldOrderBySafeTableOrView = context.orderBySafeTableOrView
            const oldSelectColumnsSql = context.selectColumnsSql
            this.setSafeTableOrView(context, undefined)
            context.orderBySafeTableOrView = oldSafeTableOrViewInOrderBy
            context.selectColumnsSql = selectColumnsSql
            // Inside the wrapper of an aggregated array the wrapper converts nothing, but a distinct select still orders only
            // by what it selects
            if (derivedTable) {
                selectQuery += this.appendOrderByOverTheDerivedTable(query, derivedTable, convertsResultColumns, context)
            } else if (
                distinctConversionWrap ||
                ((!needAggregateArrayWrapper || this.distinctOrdersOnlyBySelectedExpressions()) && this.needsSelectOrderByWrap(query, context))
            ) {
                // The order by can't be written over the select, or the distinct must compare the values: the select is
                // wrapped, and the order by is written over the query that wraps it, where the columns of the select are
                // the columns of the from
                const wrapperAlias = this.newGeneratedName('sorted', context)
                selectQuery =
                    selectQuery.substring(0, selectStart) +
                    'select ' +
                    (conversionOnWrapper ? this.appendResultConversionWrapperColumns(query, context, wrapperAlias) : '*') +
                    ' from (' +
                    selectQuery.substring(selectStart) +
                    ')'
                selectQuery += this.supportTableAliasWithAs() ? ' as ' + wrapperAlias : ' ' + wrapperAlias
                const oldOrderByOnWrapper = context.orderByOnWrapper
                const oldResultConversionWrapperAlias = context.resultConversionWrapperAlias
                context.orderByOnWrapper = true
                context.resultConversionWrapperAlias = conversionOnWrapper ? wrapperAlias : undefined
                selectQuery += this.buildSelectOrderBy(query, context)
                context.resultConversionWrapperAlias = oldResultConversionWrapperAlias
                context.orderByOnWrapper = oldOrderByOnWrapper
            } else {
                selectQuery += this.buildSelectOrderBy(query, context)
            }
            context.selectColumnsSql = oldSelectColumnsSql
            context.orderBySafeTableOrView = oldOrderBySafeTableOrView
            this.setSafeTableOrView(context, oldSafeTableOrViewInOrderBy)
        }
        const hint = this.selectHint(query, context)
        if (hint !== undefined) {
            // After the keyword of the select just written: the only place where the database reads it
            const afterSelectKeyword = selectStart + 'select '.length
            selectQuery = selectQuery.substring(0, afterSelectKeyword) + hint + ' ' + selectQuery.substring(afterSelectKeyword)
        }
        context.resultConversionWithAllColumns = oldResultConversionWithAllColumns
        if (!query.asInlineAggregatedArrayValue || !this.supportLimitWhenAggregateArray() || context.aggregateArrayWrapped) {
            selectQuery += this.buildSelectLimitOffset(query, context)
        }

        selectQuery += this.buildSelectAsAggregatedArray(query, context)

        if (customization && customization.afterQuery) {
            selectQuery += ' ' + this.appendRawFragment(customization.afterQuery, context)
        }

        if (needAggregateArrayWrapper) {
            selectQuery += this.appendAggregateArrayWrapperEnd(query, context, arrayAlias)
        }

        this.setSafeTableOrView(context, oldSafeTableOrView)
        context.fakeNamesOf = oldFakeNameOf
        context.withGenerated = oldWithGenerated
        context.withGeneratedFinished = oldWithGeneratedFinished
        context.aggregateArrayWrapped = oldAggregateArrayWrapped
        context.orderByOnWrapper = oldOrderByOnWrapper
        context.namesResultColumns = oldNamesResultColumns
        return selectQuery
    }
    /** A hint the select just written needs, after its keyword (MySQL) */
    protected selectHint(_query: PlainSelectData, _context: SqlBuildContext): string | undefined {
        return undefined
    }
    protected appendSelectColumn(value: AnyValueSource, context: SqlBuildContext, columnForInsert: DBColumn | undefined, isOutermostQuery: boolean): string {
        if (columnForInsert) {
            const sql = this.appendCustomBooleanRemapForColumnIfRequired(columnForInsert, nodeOf(value), context, false)
            if (sql) {
                return sql
            }
        }
        const sql = this.appendColumnValue(value, context, isOutermostQuery)
        if (context.uuidTextsAsText?.has(value)) {
            return this.appendUuidTextAsText(sql)
        }
        return sql
    }
    protected buildSelectOrderBy(query: SelectData, context: SqlBuildContext): string {
        const customization = query.customization
        let orderByColumns = ''
        if (customization && customization.beforeOrderByItems) {
            orderByColumns += this.appendRawFragment(customization.beforeOrderByItems, context)
        }

        const orderBy = query.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                if (orderByColumns) {
                    orderByColumns += ', '
                }
                orderByColumns += this.appendOrderByEntry(orderBy[i]!, query, context)
            }
        }

        return this.completeSelectOrderBy(orderByColumns, query, context)
    }
    /**
     * The order by clause from the items already written (the customization that goes before them and the entries):
     * it adds the customization that goes after them
     */
    private completeSelectOrderBy(orderByColumns: string, query: SelectData, context: SqlBuildContext): string {
        const customization = query.customization
        if (customization && customization.afterOrderByItems) {
            if (orderByColumns) {
                orderByColumns += ', '
            }
            orderByColumns += this.appendRawFragment(customization.afterOrderByItems, context)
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
    private appendOrderByEntry(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const entryExpression = entry.expression
        if (context.orderByOnWrapper && query.type === 'plain' && isValueSource(entryExpression)) {
            // Over the query that wraps the select only its columns are visible: a value source of the select is its column
            const name = selectColumnNameOf(query.columns, entryExpression, '')
            if (name !== undefined) {
                entry = { expression: name, order: entry.order }
            }
        } else if (query.type === 'plain' && query.groupBy.length > 0 && isValueSource(entryExpression)) {
            // A term of the group by with parameters, a value of the select given again, is ordered by the name of its
            // column: written again it wouldn't be the expression of the group by
            const selectColumn = context.selectColumnsSql?.get(entryExpression)
            if (selectColumn && selectColumn.paramsStart !== selectColumn.paramsEnd && query.groupBy.includes(entryExpression)) {
                entry = { expression: selectColumn.name, order: entry.order }
            }
        }
        const ownTerms = this.appendOrderByEntryTerms(entry, query, context)
        if (ownTerms !== undefined) {
            return ownTerms
        }
        const order = entry.order
        if (!order) {
            return this.appendOrderByColumnAlias(entry, query, context)
        }
        if (!this.supportOrderByNullsFirstLast()) {
            return this.appendOrderByEntryEmulatingNulls(entry, order, false, query, context)
        }
        switch (order) {
            case 'asc':
            case 'desc':
            case 'asc nulls first':
            case 'asc nulls last':
            case 'desc nulls first':
            case 'desc nulls last':
                return this.appendOrderByColumnAlias(entry, query, context) + ' ' + order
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
                return this.appendOrderByColumnAliasInsensitive(entry, query, context) + sqlOrder
            }
            default:
                throw new TsSqlProcessingError(
                    { reason: 'INVALID_ORDER_BY_ORDERING', column: this.appendOrderByColumnAlias(entry, query, context), ordering: order },
                    'Invalid order by: ' + valueForMessage(order),
                )
        }
    }
    protected supportOrderByNullsFirstLast(): boolean {
        return true
    }
    /**
     * The terms of the order by for one entry with an ordering, where the database has no `nulls first` /
     * `nulls last`: the order the database gives the nulls by default is written as a plain `asc` / `desc`, and the
     * other one with a term before the column that puts the nulls on the other side (`appendOrderByNullsTerm`)
     */
    protected appendOrderByEntryEmulatingNulls(
        entry: OrderByEntry,
        order: OrderByMode,
        asExpression: boolean,
        query: SelectData,
        context: SqlBuildContext,
    ): string {
        switch (order) {
            case 'asc':
            case 'asc nulls first':
                return this.appendOrderByEmulatedColumn(entry, asExpression, query, context) + ' asc'
            case 'desc':
            case 'desc nulls last':
                return this.appendOrderByEmulatedColumn(entry, asExpression, query, context) + ' desc'
            case 'asc nulls last': {
                const nullsTerm = this.appendOrderByEmulatedNullsTerm(entry, ' is null', asExpression, query, context)
                return nullsTerm + ', ' + this.appendOrderByEmulatedColumn(entry, asExpression, query, context) + ' asc'
            }
            case 'desc nulls first': {
                const nullsTerm = this.appendOrderByEmulatedNullsTerm(entry, ' is not null', asExpression, query, context)
                return nullsTerm + ', ' + this.appendOrderByEmulatedColumn(entry, asExpression, query, context) + ' desc'
            }
            case 'insensitive':
                return this.appendOrderByEmulatedColumnInsensitive(entry, asExpression, query, context)
            case 'asc insensitive':
            case 'asc nulls first insensitive':
                return this.appendOrderByEmulatedColumnInsensitive(entry, asExpression, query, context) + ' asc'
            case 'desc insensitive':
            case 'desc nulls last insensitive':
                return this.appendOrderByEmulatedColumnInsensitive(entry, asExpression, query, context) + ' desc'
            case 'asc nulls last insensitive': {
                // Only the sort term is folded: the null check is a boolean, lowercasing it would be pointless work
                const nullsTerm = this.appendOrderByEmulatedNullsTerm(entry, ' is null', asExpression, query, context)
                return nullsTerm + ', ' + this.appendOrderByEmulatedColumnInsensitive(entry, asExpression, query, context) + ' asc'
            }
            case 'desc nulls first insensitive': {
                const nullsTerm = this.appendOrderByEmulatedNullsTerm(entry, ' is not null', asExpression, query, context)
                return nullsTerm + ', ' + this.appendOrderByEmulatedColumnInsensitive(entry, asExpression, query, context) + ' desc'
            }
            default:
                throw new TsSqlProcessingError(
                    { reason: 'INVALID_ORDER_BY_ORDERING', column: this.appendOrderByColumnAlias(entry, query, context), ordering: order },
                    'Invalid order by: ' + valueForMessage(order),
                )
        }
    }
    private appendOrderByEmulatedColumn(entry: OrderByEntry, asExpression: boolean, query: SelectData, context: SqlBuildContext): string {
        return asExpression ? this.appendOrderByColumnExpression(entry, query, context) : this.appendOrderByColumnAlias(entry, query, context)
    }
    protected appendOrderByEmulatedColumnInsensitive(entry: OrderByEntry, _asExpression: boolean, query: SelectData, context: SqlBuildContext): string {
        return this.appendOrderByColumnAliasInsensitive(entry, query, context)
    }
    private appendOrderByEmulatedNullsTerm(entry: OrderByEntry, nullCheck: string, asExpression: boolean, query: SelectData, context: SqlBuildContext): string {
        // Whether the text of a uuid is null doesn't need it as a text
        const previous = context.orderByEntryWrittenAs
        context.orderByEntryWrittenAs = 'uuidTextAsText'
        try {
            return asExpression
                ? this.appendOrderByColumnExpression(entry, query, context) + nullCheck
                : this.appendOrderByNullsTerm(entry, nullCheck, query, context)
        } finally {
            context.orderByEntryWrittenAs = previous
        }
    }
    /**
     * The term that puts the nulls of an entry on the other side where the database has no `nulls first` /
     * `nulls last`: the column with the null check (` is null` or ` is not null`), whose false sorts first
     */
    protected appendOrderByNullsTerm(entry: OrderByEntry, nullCheck: string, query: SelectData, context: SqlBuildContext): string {
        return this.appendOrderByColumnForExpression(entry, query, context) + nullCheck
    }
    /**
     * The terms of the order by for an entry that a dialect orders by several expressions of its own, with the
     * ordering of the entry already applied to each of them; undefined to order it by one expression, as usual
     */
    protected appendOrderByEntryTerms(_entry: OrderByEntry, _query: SelectData, _context: SqlBuildContext): string | undefined {
        return undefined
    }
    /**
     * The order by names a column of the select that is converted in the outermost query
     * (`isConvertedResultColumn`)
     */
    private isConvertedOrderByAlias(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): boolean {
        const expression = entry.expression
        if (typeof expression !== 'string') {
            return false
        }
        const column = getQueryColumn(query.columns, expression)
        return !!column && this.isConvertedResultColumn(column, context)
    }
    protected appendOrderByColumnAlias(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const writtenAs = context.orderByEntryWrittenAs
        if (writtenAs !== 'zonedAsInstant' && this.isZonedTextOrderByEntry(entry, query)) {
            // Ordered by its instant, as Temporal's compare (its text orders by its wall clock)
            context.orderByEntryWrittenAs = 'zonedAsInstant'
            try {
                return this.zonedToInstant(context, new OrderByEntryOperand(entry, query))
            } finally {
                context.orderByEntryWrittenAs = writtenAs
            }
        }
        if (writtenAs !== 'uuidTextAsText' && this.isUuidTextOrderByEntry(entry, query, context.uuidTextsAsText)) {
            // The database would order the uuid, not its text
            context.orderByEntryWrittenAs = 'uuidTextAsText'
            try {
                return this.appendUuidTextAsText(this.appendOrderByColumnForExpression(entry, query, context))
            } finally {
                context.orderByEntryWrittenAs = writtenAs
            }
        }
        const wrapperAlias = context.resultConversionWrapperAlias
        const expression = entry.expression
        if (wrapperAlias && typeof expression === 'string' && this.isConvertedOrderByAlias(entry, query, context)) {
            // Over the query that wraps the select, the column of the wrapped query, not the converted one
            return (
                wrapperAlias +
                '.' +
                (context.resultConversionWithAllColumns
                    ? this.appendColumnAlias(this.resultConversionInnerAlias(expression), context)
                    : this.appendResultColumnAliasOf(expression, context))
            )
        }
        if (!wrapperAlias && this.isOrderByAliasNeedingTheValue(entry, query, context)) {
            if (query.type === 'plain' && !context.orderByOnWrapper && !context.resultConversionDeferred && this.isCurrentRootQuery(query, context)) {
                // The expression of the column before converting it. An expression with parameters is written as the select
                // list writes it, with the same parameters; otherwise it is written qualified, because a bare column with
                // the name of the alias would be the alias
                const selectColumn = this.getOrderBySelectColumnWithParams(entry, query, context)
                if (selectColumn) {
                    return this.appendOrderBySelectColumnWithParams(selectColumn, entry, query, context)
                }
                return this.appendOrderByColumnExpression(entry, query, context)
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
            if (query.type === 'plain') {
                const alias = this.selectColumnAliasOf(column, expression, context)
                if (alias !== undefined) {
                    return alias
                }
            }
            return context.namesResultColumns ? this.appendResultColumnAliasOf(expression, context) : this.appendColumnAlias(expression, context)
        } else if (isValueSource(expression)) {
            if (context.orderByOnWrapper) {
                const derivedTable = context.havingOverADerivedTable
                if (derivedTable && derivedTable.query === query) {
                    if (derivedTable.columnsOverIt?.has(expression)) {
                        return this.appendOverTheDerivedTable(derivedTable, undefined, expression, false, context)
                    }
                    const name = valueOverTheDerivedTable(derivedTable, nodeOf(expression))
                    if (name !== undefined) {
                        return name
                    }
                }
            }
            const node = nodeOf(expression)
            return this.appendValueTerm(this.appendSql(node, context, false), node, context)
        } else {
            const part = this.rawFragmentPartOf(expression)
            return this.appendValueTerm(this.appendSql(part, context, false), part.onlyValue() ?? part, context)
        }
    }
    private appendOrderByColumnAliasInsensitive(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        const stringColumn = this.isStringOrderByColumn(entry, query)
        if (!stringColumn || collation === '') {
            // Non-string column, or the engine handles case-insensitivity by
            // its default collation: the insensitive term renders nothing
            // extra, so a bare alias reference is enough.
            return this.appendOrderByColumnAlias(entry, query, context)
        }
        // The insensitive term wraps the column in an expression (`lower(...)` or `<col> collate <name>`), which gives
        // the text of a uuid as a text
        const previous = context.orderByEntryWrittenAs
        context.orderByEntryWrittenAs = 'uuidTextAsText'
        let wrapped: string
        try {
            wrapped = this.appendOrderByColumnForExpression(entry, query, context)
        } finally {
            context.orderByEntryWrittenAs = previous
        }
        if (collation) {
            return this.appendInsensitiveOrderByCollateReceiver(wrapped, entry, query) + ' collate ' + this.appendCollationName(collation)
        }
        return 'lower(' + wrapped + ')'
    }
    /** What the `collate` of an insensitive order by is applied to (see README.md, "The order by and its wrappers") */
    protected appendInsensitiveOrderByCollateReceiver(wrapped: string, _entry: OrderByEntry, _query: SelectData): string {
        return wrapped
    }
    /**
     * See README.md, "The order by and its wrappers". The column of the select is written so even when no declared
     * column has the name of the alias: the library doesn't know every column of the tables
     */
    appendOrderByColumnForExpression(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const expression = entry.expression
        if (typeof expression !== 'string' || query.type === 'compound' || context.orderByOnWrapper || this.supportOrderByColumnAliasInExpression()) {
            // An expression is written as it is; in the order by of a compound query, or of the query that wraps the
            // select, the aliases are the columns of the from
            return this.appendOrderByColumnAlias(entry, query, context)
        }
        const selectColumn = this.getOrderBySelectColumnWithParams(entry, query, context)
        if (selectColumn) {
            return this.appendOrderBySelectColumnWithParams(selectColumn, entry, query, context)
        }
        return this.appendOrderByColumnSourceAsInSelect(entry, query, context)
    }
    /**
     * The column of the select an order-by entry names, when its SQL carries parameters: written again, the expression
     * would get new parameters, and the database wouldn't take it as the one the query is grouped by.
     */
    protected getOrderBySelectColumnWithParams(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): SelectColumnSql | undefined {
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
    protected appendOrderBySelectColumnWithParams(selectColumn: SelectColumnSql, _entry: OrderByEntry, _query: SelectData, _context: SqlBuildContext): string {
        // The same SQL as the select list, with the same parameters: the same expression for the database
        return selectColumn.sql
    }
    /** See README.md, "The order by and its wrappers" */
    protected needsSelectOrderByWrap(query: SelectData, context: SqlBuildContext): boolean {
        if (query.type !== 'plain' || !query.distinct || !query.orderBy) {
            return false
        }
        // A distinct select can only order by what it selects, and the converted column is another value that doesn't
        // order like it: the order by goes over a query that wraps the select, which converts the columns
        if (
            !context.resultConversionDeferred &&
            this.isCurrentRootQuery(query, context) &&
            this.hasOrderByAliasNeedingTheValue(query.orderBy, query, context)
        ) {
            return true
        }
        return this.distinctOrdersOnlyBySelectedExpressions() && this.hasDistinctOrderByTermInExpression(query, query.orderBy, context)
    }
    /**
     * The database orders a distinct select only by the expressions it selects: a term of the order by that wraps a
     * column of the select in an expression (see README.md, "The order by and its wrappers") is rejected
     */
    protected distinctOrdersOnlyBySelectedExpressions(): boolean {
        return false
    }
    /**
     * The order by of a distinct select wraps a column of the select in an expression, and each entry is a column of
     * the select (by its name, or the same value source), so it can be written over a query that wraps the select
     */
    private hasDistinctOrderByTermInExpression(query: PlainSelectData, orderBy: readonly OrderByEntry[], context: SqlBuildContext): boolean {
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
            if (this.isOrderByTermInExpression(column, entry.order, context)) {
                result = true
            }
        }
        return result
    }
    /** The ordering of a column of the select wraps it in an expression: the text of a uuid, insensitive, nulls emulated */
    private isOrderByTermInExpression(column: AnyValueSource, order: OrderByMode | null | undefined, context: SqlBuildContext): boolean {
        if (this.uuidTextKeepsTheUuidType() && isUuidTextClass(classOf(column)) && !context.uuidTextsAsText?.has(column)) {
            return true
        }
        if (!order) {
            return false
        }
        if (order.endsWith('insensitive') && this.connectionConfiguration.insensitiveCollation !== '' && isStringValueSource(asNodeValueSource(column))) {
            return true
        }
        if (this.supportOrderByNullsFirstLast()) {
            return false
        }
        return order.startsWith('asc nulls last') || order.startsWith('desc nulls first')
    }
    protected appendHavingCondition(having: ValueSourceNode, context: SqlBuildContext): string {
        return this.appendConditionSql(having, context, false)
    }
    /** The column an order-by entry names, written as the select list writes it (see `orderBySafeTableOrView` in README.md) */
    protected appendOrderByColumnSourceAsInSelect(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const oldSafeTableOrView = context.safeTableOrView
        this.setSafeTableOrView(context, context.orderBySafeTableOrView)
        const result = this.appendOrderByColumnExpression(entry, query, context)
        this.setSafeTableOrView(context, oldSafeTableOrView)
        return result
    }
    protected appendOrderByColumnExpression(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const writtenAs = context.orderByEntryWrittenAs
        if (writtenAs !== 'uuidTextAsText' && this.isUuidTextOrderByEntry(entry, query, context.uuidTextsAsText)) {
            context.orderByEntryWrittenAs = 'uuidTextAsText'
            try {
                return this.appendUuidTextAsText(this.appendOrderByColumnExpression(entry, query, context))
            } finally {
                context.orderByEntryWrittenAs = writtenAs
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
            return this.appendSql(nodeOf(column), context, false)
        } else if (isValueSource(expression)) {
            return this.appendSql(nodeOf(expression), context, false)
        } else {
            return this.appendRawFragment(expression, context)
        }
    }
    protected isStringOrderByColumn(entry: OrderByEntry, query: SelectData): boolean {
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
    /**
     * A term of the group by or of the order by given as a value, not as a name of the select: `term` is what it writes
     * (the value of a raw fragment that is only `${x}`). See GROUPING.md, "A value alone in the group by or the order by"
     */
    protected appendValueTerm(sql: string, term: SqlPart, _context: SqlBuildContext): string {
        const operation = term.operationName()
        if ((operation === 'trueLiteral' || operation === 'falseLiteral') && this.booleanLiteralIsAPosition()) {
            return sql + ' + 0'
        }
        return sql
    }
    /**
     * The literal of a boolean alone in the group by or the order by is the position of a column of the select (a number
     * 1 / 0, or `true` / `false` on MariaDB and MySQL before 8.0): see GROUPING.md, "A value alone in the group by or the
     * order by"
     */
    protected booleanLiteralIsAPosition(): boolean {
        return false
    }
    /** The database takes an alias of the select inside an expression of the order by (see README.md, "The order by and its wrappers") */
    protected supportOrderByColumnAliasInExpression(): boolean {
        return true
    }
    protected supportFunctionInCompoundOrderBy(): boolean {
        return false
    }
    protected supportCollateInCompoundOrderBy(): boolean {
        return false
    }
    private needsCompoundInsensitiveOrderByWrap(query: SelectData): boolean {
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
            if (!this.isStringOrderByColumn(entry, query)) {
                continue // the insensitive term is ignored for non-string columns, renders as a plain alias
            }
            if (collation) {
                if (!this.supportCollateInCompoundOrderBy()) {
                    return true
                }
            } else if (!this.supportFunctionInCompoundOrderBy()) {
                return true
            }
        }
        return false
    }
    private needsCompoundExpressionOrderByWrap(query: SelectData): boolean {
        if (query.type !== 'compound') {
            return false
        }
        const orderBy = query.orderBy
        if (!orderBy) {
            return false
        }
        if (this.supportFunctionInCompoundOrderBy()) {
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
    protected needsCompoundNullsEmulationOrderByWrap(_query: SelectData): boolean {
        return false
    }
    /** See README.md, "The order by and its wrappers" */
    protected needsCompoundOrderByWrap(query: SelectData): boolean {
        return (
            this.needsCompoundInsensitiveOrderByWrap(query) ||
            this.needsCompoundExpressionOrderByWrap(query) ||
            this.needsCompoundNullsEmulationOrderByWrap(query) ||
            this.needsCompoundZonedOrderByWrap(query) ||
            this.needsCompoundUuidTextOrderByWrap(query)
        )
    }
    /** A compound query can only order by its columns: the text of a uuid is ordered as a text over a query that wraps it */
    private needsCompoundUuidTextOrderByWrap(query: SelectData): boolean {
        const orderBy = query.orderBy
        if (query.type !== 'compound' || !orderBy || this.supportFunctionInCompoundOrderBy()) {
            return false
        }
        for (let i = 0, length = orderBy.length; i < length; i++) {
            if (this.isUuidTextOrderByEntry(orderBy[i]!, query, undefined)) {
                return true
            }
        }
        return false
    }
    /**
     * The order by names the text of a uuid that keeps the type of the uuid (uuidTextKeepsTheUuidType): the database
     * would order it as a uuid. A column of a compound query is one when it is in every arm; a column already converted
     * to a text (`uuidTextsAsText`) isn't.
     */
    private isUuidTextOrderByEntry(entry: OrderByEntry, query: SelectData, uuidTextsAsText: Set<AnyValueSource> | undefined): boolean {
        if (!this.uuidTextKeepsTheUuidType()) {
            return false
        }
        const expression = entry.expression
        if (typeof expression !== 'string') {
            // In a distinct select that can't be ordered over a wrapper, only the expression as it is is in the select
            return isUuidTextValueSource(expression) && !(query.type === 'plain' && query.distinct && this.distinctOrdersOnlyBySelectedExpressions())
        }
        if (query.type === 'compound') {
            return isUuidTextInEveryArm(query, expression)
        }
        const column = getQueryColumn(query.columns, expression)
        return column !== undefined && isUuidTextValueSource(column) && !uuidTextsAsText?.has(column)
    }
    /** A compound query can only order by its columns: a zoned date and time kept as text is ordered by its instant over a query that wraps it */
    private needsCompoundZonedOrderByWrap(query: SelectData): boolean {
        const orderBy = query.orderBy
        if (query.type !== 'compound' || !orderBy) {
            return false
        }
        for (let i = 0, length = orderBy.length; i < length; i++) {
            if (this.isZonedTextOrderByEntry(orderBy[i]!, query)) {
                return true
            }
        }
        return false
    }
    /** The order by names a zoned date and time kept as text (see zonedKeptAsText) */
    private isZonedTextOrderByEntry(entry: OrderByEntry, query: SelectData): boolean {
        if (!this.zonedKeptAsText()) {
            return false
        }
        const expression = entry.expression
        const column = typeof expression === 'string' ? getQueryColumn(query.columns, expression) : expression
        return isValueSource(column) && isZonedDateTimeClass(classOf(asNodeValueSource(column)))
    }
    protected buildSelectLimitOffset(query: SelectData, context: SqlBuildContext): string {
        let result = ''

        const offset = query.offset
        if (offset !== null && offset !== undefined) {
            result += ' offset ' + this.appendValue(offset, context, registeredDataType('int'), false) + ' rows'
        }
        const limit = query.limit
        if (limit !== null && limit !== undefined) {
            if (!result && !this.supportFetchWithoutOffset()) {
                result += ' offset 0 rows'
            }
            result += ' fetch next ' + this.appendValue(limit, context, registeredDataType('int'), false) + ' rows only'
        }

        if (!result && this.needsOffsetToOrderSubquery() && this.hasOrderBy(query) && !this.isCurrentRootQuery(query, context)) {
            result += ' offset 0 rows'
        }
        return result
    }
    protected supportFetchWithoutOffset(): boolean {
        return true
    }
    protected needsOffsetToOrderSubquery(): boolean {
        return false
    }
    /** Whether the `with` of an insert is written before `insert into`; with `false` (MariaDB, MySQL, Oracle) the select of the insert writes it ([README](./README.md#with)) */
    protected usesInsertSupportWith(): boolean {
        return true
    }
    private appendCustomBooleanRemapForColumnIfRequired(column: DBColumn, value: unknown, context: SqlBuildContext, forceTypeCast: boolean): string | null {
        const nodeColumn = asDBColumnValueSource(column)
        const columnTypeAdapter = typeAdapterOfValueSource(nodeColumn)

        if (!isBooleanValueSource(nodeColumn)) {
            return null // non-boolean
        }

        if (value instanceof DefaultPart) {
            return null // the DEFAULT sentinel is a column-level keyword, not a boolean value — let appendValue emit it via defaultKeyword(...)
        }

        if (columnTypeAdapter instanceof CustomBooleanTypeAdapter) {
            if (value instanceof ColumnNode) {
                const nodeValue = value.column()
                const valueTypeAdapter = typeAdapterOfValueSource(nodeValue)

                if (valueTypeAdapter instanceof CustomBooleanTypeAdapter) {
                    if (columnTypeAdapter.trueValue === valueTypeAdapter.trueValue && columnTypeAdapter.falseValue === valueTypeAdapter.falseValue) {
                        return this.appendRawColumnName(value.column(), context) // same boolean as column
                    }

                    if (isRequiredOptionality(nodeColumn[impl].optionalType)) {
                        return (
                            'case when ' +
                            this.appendRawColumnName(value.column(), context) +
                            ' = ' +
                            this.appendLiteralValue(valueTypeAdapter.trueValue, context) +
                            ' then ' +
                            this.appendLiteralValue(columnTypeAdapter.trueValue, context) +
                            ' else ' +
                            this.appendLiteralValue(columnTypeAdapter.falseValue, context) +
                            ' end'
                        )
                    } else {
                        // A value that is neither its true nor its false value is false, as a where sees it; null stays null
                        return (
                            'case when ' +
                            this.appendRawColumnName(value.column(), context) +
                            ' = ' +
                            this.appendLiteralValue(valueTypeAdapter.trueValue, context) +
                            ' then ' +
                            this.appendLiteralValue(columnTypeAdapter.trueValue, context) +
                            ' when ' +
                            this.appendRawColumnName(value.column(), context) +
                            ' <> ' +
                            this.appendLiteralValue(valueTypeAdapter.trueValue, context) +
                            ' then ' +
                            this.appendLiteralValue(columnTypeAdapter.falseValue, context) +
                            ' end'
                        )
                    }
                } else {
                    if (isRequiredOptionality(nodeColumn[impl].optionalType)) {
                        return (
                            'case when ' +
                            this.appendConditionValue(value, context, adaptedTypeClassOf(classOf(nodeColumn), columnTypeAdapter), forceTypeCast) +
                            ' then ' +
                            this.appendLiteralValue(columnTypeAdapter.trueValue, context) +
                            ' else ' +
                            this.appendLiteralValue(columnTypeAdapter.falseValue, context) +
                            ' end'
                        )
                    } else {
                        return (
                            'case ' +
                            this.appendCustomBooleanCaseOperand(value, context, adaptedTypeClassOf(classOf(nodeColumn), columnTypeAdapter), forceTypeCast) +
                            ' when ' +
                            this.trueLiteral(context) +
                            ' then ' +
                            this.appendLiteralValue(columnTypeAdapter.trueValue, context) +
                            ' when ' +
                            this.falseLiteral(context) +
                            ' then ' +
                            this.appendLiteralValue(columnTypeAdapter.falseValue, context) +
                            ' else null end'
                        )
                    }
                }
            } else if (value instanceof ValueSourceNode) {
                if (isRequiredOptionality(nodeColumn[impl].optionalType)) {
                    return (
                        'case when ' +
                        this.appendConditionValue(value, context, adaptedTypeClassOf(classOf(nodeColumn), columnTypeAdapter), forceTypeCast) +
                        ' then ' +
                        this.appendLiteralValue(columnTypeAdapter.trueValue, context) +
                        ' else ' +
                        this.appendLiteralValue(columnTypeAdapter.falseValue, context) +
                        ' end'
                    )
                } else {
                    return (
                        'case when ' +
                        this.appendConditionValue(value, context, adaptedTypeClassOf(classOf(nodeColumn), columnTypeAdapter), forceTypeCast) +
                        ' then ' +
                        this.appendLiteralValue(columnTypeAdapter.trueValue, context) +
                        ' when not ' +
                        this.appendConditionValueParenthesis(value, context, adaptedTypeClassOf(classOf(nodeColumn), columnTypeAdapter), forceTypeCast) +
                        ' then ' +
                        this.appendLiteralValue(columnTypeAdapter.falseValue, context) +
                        ' else null end'
                    )
                }
            } else {
                const literalForceTypeCast = forceTypeCast || this.forceTypeCastOfCustomBooleanLiteral()
                if (isRequiredOptionality(nodeColumn[impl].optionalType)) {
                    return (
                        'case when ' +
                        this.appendConditionValue(value, context, adaptedTypeClassOf(classOf(nodeColumn), columnTypeAdapter), literalForceTypeCast) +
                        ' then ' +
                        this.appendLiteralValue(columnTypeAdapter.trueValue, context) +
                        ' else ' +
                        this.appendLiteralValue(columnTypeAdapter.falseValue, context) +
                        ' end'
                    )
                } else {
                    return (
                        'case ' +
                        this.appendCustomBooleanCaseOperand(value, context, adaptedTypeClassOf(classOf(nodeColumn), columnTypeAdapter), literalForceTypeCast) +
                        ' when ' +
                        this.trueLiteral(context) +
                        ' then ' +
                        this.appendLiteralValue(columnTypeAdapter.trueValue, context) +
                        ' when ' +
                        this.falseLiteral(context) +
                        ' then ' +
                        this.appendLiteralValue(columnTypeAdapter.falseValue, context) +
                        ' else null end'
                    )
                }
            }
        }

        return null
    }
    /** The boolean compared in `case <boolean> when true then … when false then … else null end`, which remaps it to an optional custom boolean column */
    protected appendCustomBooleanCaseOperand(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this.appendValue(value, context, typeClass, forceTypeCast)
    }
    /** A boolean that isn't a value source, remapped to a custom boolean column, is sent with its type cast */
    protected forceTypeCastOfCustomBooleanLiteral(): boolean {
        return false
    }
    /**
     * The value of a property in a set or in a row of a `Values`: an invalid value tells the
     * table, the property, and the row when there are several, as the values received from the database do.
     */
    protected appendSetValue(
        columnPath: string,
        rowIndex: number | undefined,
        column: DBColumn,
        value: unknown,
        context: SqlBuildContext,
        forceTypeCast: boolean = false,
    ): string {
        try {
            // The value is the user's, in a set or a row: classified here, where the SQL builder reads it
            return this.appendValueForColumn(column, operandOf(value), context, forceTypeCast)
        } catch (e) {
            if (e instanceof TsSqlError && e.errorReason.reason === 'INVALID_VALUE_TO_SEND_TO_DATABASE' && e.errorReason.columnPath === undefined) {
                e.errorReason.columnPath = columnPath
                e.errorReason.rowIndex = rowIndex
                // What is read in a log says the column, and which row
                e.message += ' (column ' + columnPath + (rowIndex === undefined ? '' : ' of the row at index ' + rowIndex) + ')'
                // The name in the database of the table, view or values the value goes to, as a database error names it
                e.errorReason.tableName = tableOrViewImplOf(asDBColumnValueSource(column)[impl].tableOrView).name
            }
            throw e
        }
    }
    protected appendValueForColumn(column: DBColumn, value: unknown, context: SqlBuildContext, forceTypeCast: boolean): string {
        const sql = this.appendCustomBooleanRemapForColumnIfRequired(column, value, context, forceTypeCast)
        if (sql) {
            return sql
        }
        const nodeColumn = asDBColumnValueSource(column)
        if (value instanceof ValueSourceNode && isDurationClass(classOf(nodeColumn)) && isDurationClass(classOf(value.valueSource))) {
            // A duration of the query kept another way than the column keeps it: in the way of the column
            const columnText = this.isDurationKeptAsText(nodeOf(nodeColumn))
            const duration: SqlPart = value
            if (columnText !== this.isDurationKeptAsText(duration)) {
                return columnText ? this.durationIntervalAsText(context, duration) : this.durationTextAsInterval(context, duration, nodeOf(nodeColumn))
            }
        }
        // A value given for a column of a table takes the type of the column, not the one of its parameter: its parameter
        // is marked so (isValueForColumn in the context of the parameter), which a query runner may use not to cast it
        if (value instanceof SqlPart || tableOrViewImplOf(nodeColumn[impl].tableOrView) instanceof ValuesImpl) {
            return this.appendValue(value, context, classOf(nodeColumn), forceTypeCast)
        }
        const oldAssigningValueToColumn = context.assigningValueToColumn
        context.assigningValueToColumn = true
        try {
            return this.appendValue(value, context, classOf(nodeColumn), forceTypeCast)
        } finally {
            context.assigningValueToColumn = oldAssigningValueToColumn
        }
    }
    aggregateValueAsArray(node: AggregateValueAsArrayNode, context: SqlBuildContext): string {
        const aggregatedArrayColumns = node.aggregatedArray.columns
        const aggregatedArrayDistinct = node.distinct
        return this.appendAggregateArrayColumns(aggregatedArrayColumns, aggregatedArrayDistinct, context, undefined)
    }
    /**
     * The columns of the select are the values of the JSON of an aggregated array, as the database writes them in the
     * JSON (SQL Server's `for json path`): each one is written as `appendAggregatedArrayValueProjection` converts it
     */
    protected isSelectOfAggregatedArrayValues(_query: SelectData): boolean {
        return false
    }
    protected needsAggregateArrayColumnsTransformation(query: SelectData, _context: SqlBuildContext): boolean {
        return !!query.asInlineAggregatedArrayValue
    }
    protected supportOrderByWhenAggregateArray(): boolean {
        return false
    }
    protected supportLimitWhenAggregateArray(): boolean {
        return false
    }
    /**
     * Whether the database builds the array of an inline select of aggregates without the wrapping select: with the
     * constructor of an array of one value (`json_build_array`, `json_array`) around the row of the select, which
     * gives the same as the aggregate of the array over that one row, with one select less, and which, unlike the
     * wrapping select, can refer to the tables of the outer query on MariaDB (and MySQL before 8.0.14)
     */
    protected supportAggregateArrayOfOneRow(): boolean {
        return true
    }
    /**
     * An inline select used as an aggregated array whose columns are aggregates of the select, without group by,
     * having, distinct, order by, limit or offset: it gives exactly one row, as it is
     */
    private isAggregateArrayOfOneRow(query: SelectData, _context: SqlBuildContext): boolean {
        if (!this.supportAggregateArrayOfOneRow() || !query.asInlineAggregatedArrayValue || query.type !== 'plain') {
            return false
        }
        if (query.distinct || query.groupBy.length > 0 || query.having) {
            return false
        }
        if (this.hasOrderBy(query) || query.limit !== undefined || query.offset !== undefined) {
            return false
        }
        return queryColumnsContain(query.columns, this, aggregatesOfThisQuery)
    }
    /** The function that builds the array of an inline select: the aggregate, or the array of the values given for a select of one row */
    private aggregateArrayFunction(query: SelectData | undefined, context: SqlBuildContext): string {
        return query && this.isAggregateArrayOfOneRow(query, context) ? this.jsonArrayFunction() : this.jsonArrayAggregateFunction()
    }
    protected needsAggregateArrayWrapper(query: SelectData, _context: SqlBuildContext): boolean {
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
        // without the wrapping select (see isAggregateArrayOfOneRow)
        if (queryColumnsContain(query.columns, this, aggregatesOfThisQuery)) {
            return !this.isAggregateArrayOfOneRow(query, _context)
        }
        if (!this.supportOrderByWhenAggregateArray()) {
            if (this.hasOrderBy(query)) {
                return true
            }
        }
        if (!this.supportLimitWhenAggregateArray()) {
            if (query.limit !== undefined) {
                return true
            }
            if (query.offset !== undefined) {
                return true
            }
        }
        return false
    }
    protected buildSelectAsAggregatedArray(_query: SelectData, _context: SqlBuildContext): string {
        return ''
    }
    protected appendAggregateArrayWrapperBegin(query: SelectData, context: SqlBuildContext, arrayAlias: string): string {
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
        return 'select ' + this.appendAggregateArrayWrappedColumns(aggregatedArrayColumns, context, arrayAlias) + ' from ('
    }
    protected appendAggregateArrayWrapperEnd(_query: SelectData, _context: SqlBuildContext, arrayAlias: string): string {
        let result = ')'
        if (this.supportTableAliasWithAs()) {
            result += ' as '
        } else {
            result += ' '
        }
        result += arrayAlias
        return result
    }
    protected appendAggregateArrayColumns(
        aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource,
        aggregatedArrayDistinct: boolean,
        context: SqlBuildContext,
        query: SelectData | undefined,
    ): string {
        const distinct = aggregatedArrayDistinct ? 'distinct ' : ''
        let result = this.aggregateArrayFunction(query, context) + '(' + distinct
        if (isValueSource(aggregatedArrayColumns)) {
            result += this.appendAggregatedArrayValueProjection(
                aggregatedArrayColumns,
                this.appendAggregateArrayValue(aggregatedArrayColumns, aggregatedArrayDistinct, context),
                context,
            )
            return result + this.appendAggregateArrayClauses(query, context) + this.appendAggregateArrayOfValuesOnNull(aggregatedArrayColumns) + ')'
        } else {
            const columns: FlatQueryColumns = {}
            flattenQueryColumns(aggregatedArrayColumns, columns, '')

            const separator = this.jsonObjectKeyValueSeparator()
            let object = ''
            for (const prop in columns) {
                if (object) {
                    object += ', '
                }
                const column = columns[prop]!
                object +=
                    this.appendUnsafeLiteralValue(prop, context) +
                    separator +
                    this.appendAggregatedArrayValueProjection(column, this.appendAggregateArrayValue(column, aggregatedArrayDistinct, context), context)
            }

            result += this.jsonObjectFunction(aggregatedArrayDistinct) + '(' + object + ')'
        }
        return result + this.appendAggregateArrayClauses(query, context) + ')'
    }
    protected appendAggregateArrayWrappedColumns(
        aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource,
        context: SqlBuildContext,
        arrayAlias: string,
    ): string {
        if (isValueSource(aggregatedArrayColumns)) {
            return (
                this.jsonArrayAggregateFunction() +
                '(' +
                this.appendAggregatedArrayValueProjection(
                    aggregatedArrayColumns,
                    this.aggregateArrayWrappedValue(aggregatedArrayColumns, arrayAlias + '.result'),
                    context,
                    true,
                ) +
                this.appendAggregateArrayOfValuesOnNull(aggregatedArrayColumns) +
                ')'
            )
        } else {
            const columns: FlatQueryColumns = {}
            flattenQueryColumns(aggregatedArrayColumns, columns, '')

            const separator = this.jsonObjectKeyValueSeparator()
            let result = ''
            for (const prop in columns) {
                if (result) {
                    result += ', '
                }
                const column = columns[prop]!
                result +=
                    this.appendUnsafeLiteralValue(prop, context) +
                    separator +
                    this.appendAggregatedArrayValueProjection(
                        column,
                        this.aggregateArrayWrappedValue(column, arrayAlias + '.' + this.escape(prop, true)),
                        context,
                        true,
                    )
            }

            return this.jsonArrayAggregateFunction() + '(' + this.jsonObjectFunction(false) + '(' + result + '))'
        }
    }
    protected jsonArrayAggregateFunction(): string {
        return 'json_agg'
    }
    protected jsonArrayFunction(): string {
        return 'json_build_array'
    }
    /** The function that builds a JSON object with the keys and values given, as an element of an aggregated array that has distinct elements or not */
    protected jsonObjectFunction(_distinct: boolean): string {
        return 'json_build_object'
    }
    protected jsonObjectKeyValueSeparator(): string {
        return ', '
    }
    /** A value of an aggregated array as the aggregate takes it, before converting it for the JSON; the array has distinct elements or not */
    protected appendAggregateArrayValue(value: AnyValueSource, _distinct: boolean, context: SqlBuildContext): string {
        return this.appendSql(this.typedOperand(nodeOf(value), undefined), context, false)
    }
    /** A value of an aggregated array read from the select of the values it wraps (sql, its column there), before converting it for the JSON */
    protected aggregateArrayWrappedValue(_value: AnyValueSource, sql: string): string {
        return sql
    }
    /** The clauses of the select of an aggregated array written inside its aggregate, after the values (its order by, its limit) */
    protected appendAggregateArrayClauses(_query: SelectData | undefined, _context: SqlBuildContext): string {
        return ''
    }
    /**
     * What goes last inside the function that builds an aggregated array of values, after its clauses: on a database
     * that leaves a null value out of the array by default, what keeps the null of a required value, so reading it
     * rejects as on the other databases
     */
    protected appendAggregateArrayOfValuesOnNull(_value: AnyValueSource): string {
        return ''
    }
}
