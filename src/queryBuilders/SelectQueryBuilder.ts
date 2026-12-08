import { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, JoinData, SelectData, CompoundOperator, QueryColumns, OrderByEntry, FlatQueryColumns } from '../sqlBuilders/SqlBuilder.js'
import {
    flattenQueryColumns,
    getQueryColumn,
    hasAggregationQueryColumns,
    isAllowedQueryColumns,
    isUsableValue,
    registerRequiredColumnOfColumns,
    registerTableOrViewOfColumns,
    registerTableOrViewWithOfColumns,
} from '../tables/queryColumns.js'
import type { SelectColumns, OrderByMode, CompoundableSelectLike, SelectCustomization } from '../expressions/select.js'
import type { AnyTableOrView, AnyForUseInLeftJoin } from '../tables/TableOrViewLike.js'
import { tableOrViewOfLeftJoin } from '../tables/tableOrViewMembers.js'
import { TsSqlQueryExecutionError, QueryExecutionSource, TsSqlProcessingError } from '../errors/TsSqlError.js'
import { newAggregateFunctions0ValueSource } from '../nodes/aggregateFunctions.js'
import { newAggregateSelectValueSource } from '../nodes/aggregatedArrays.js'
import { newInlineSelectValueSource, selectDataOf } from '../nodes/inlineSelect.js'
import { priorOf } from '../nodes/operations.js'
import { createColumnsFrom, projectedColumnClassOf } from '../tables/columnsFrom.js'
import { AggregatedArrayProjectableAsNullableType } from '../typeSystem/aggregatedArrays.js'
import { registeredDataType } from '../typeSystem/dataTypeRegistry.js'
import { asNodeValueSource, asPublicValueSource, nodeOf, type NodeValueSource, type ValueSourceNode } from '../nodes/ValueSourceNode.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { WithViewImpl } from '../tables/WithViewImpl.js'
import { View } from '../tables/View.js'
import {
    AbstractQueryBuilder,
    type QueryCopyConstructor,
    executionContextOf,
    unnamedResultColumn,
    facadeConstructorOf,
    executeManyRows,
    executeOneRow,
    rejectExecution,
    transformValueFromDB,
} from './AbstractQueryBuilder.js'
import { SelectQueryData, noParamsWritten } from '../nodes/QueryData.js'
import type { DBColumn } from '../tables/Column.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { LogicalOperand, ValueSourceLike } from '../typeSystem/base.js'
import { type BooleanType, andConditionNode } from '../typeSystem/logical.js'
import { IntType } from '../typeSystem/number.js'
import { adaptedTypeClassOf } from '../nodes/adaptedTypeClass.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { impl } from '../nodes/impl.js'
import { addJoin, addOnToLastJoin, joinsAreAllowed, joinsHaveAggregation } from './joins.js'
import {
    type Discovery,
    type SqlPart,
    operandOf,
    oldValuesOf,
    valuesForInsertOf,
    hasAggregationIn,
    isAllowedIn,
    registerRequiredColumnOf,
    registerTableOrViewOf,
    addWithsOf,
} from '../nodes/queryPart.js'
import { newSelectColumnReference } from '../nodes/selectColumnReference.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { isObjectLike, propertyOf } from '../objects/plainObjects.js'

/** The data of a select and of a compound select */
export abstract class AbstractSelectData extends SelectQueryData {
    declare columns: QueryColumns
    orderBy?: OrderByEntry[] | undefined
    orderingSiblingsOnly?: boolean | undefined // Oracle
    limit?: number | SqlPart | undefined
    offset?: number | SqlPart | undefined
    withs: Array<AnyTableOrView>
    customization?: SelectCustomization<any> | undefined

    oneColumn: boolean
    requiredResult?: boolean | undefined

    subSelectUsing?: AnyTableOrView[] | undefined

    asInlineAggregatedArrayValue?: boolean | undefined

    constructor(sqlBuilder: SqlBuilder) {
        super(sqlBuilder)
        this.columns = {}
        this.orderBy = undefined
        this.orderingSiblingsOnly = undefined
        this.limit = undefined
        this.offset = undefined
        this.withs = []
        this.customization = undefined
        this.oneColumn = false
        this.requiredResult = undefined
        this.subSelectUsing = undefined
        this.asInlineAggregatedArrayValue = undefined
    }

    buildQuery(): string {
        if (this.query) {
            return this.query
        }
        const context = new SqlBuildContext((this.params = []), this.sqlBuilder.connectionConfiguration)
        this.sqlBuilder.declareResultColumns(this.columns, context)
        this.query = this.sqlBuilder.buildSelect(this.asSelectData(), context)
        this.queryContext = context.queryContext
        return this.query
    }
    executeSelectOneRow(source: QueryExecutionSource, required: boolean): Promise<unknown> {
        try {
            this.buildQuery()
            const executionContext = executionContextOf(source, this.queryContext, this.sqlBuilder, undefined, this.customization)
            return executeOneRow(this, source, executionContext, this.oneColumn, 'selectOneColumnOneRow', 'selectOneRow', required)
        } catch (e) {
            return rejectExecution(this, source, e)
        }
    }
    executeSelectMany(source: QueryExecutionSource): Promise<unknown[]> {
        try {
            this.buildQuery()
            const executionContext = executionContextOf(source, this.queryContext, this.sqlBuilder, undefined, this.customization)
            return executeManyRows(this, source, executionContext, this.oneColumn, 'selectOneColumnManyRows', 'selectManyRows')
        } catch (e) {
            return rejectExecution(this, source, e)
        }
    }
    abstract buildSelectCount(countAll: AnyValueSource, context: SqlBuildContext): string
    /**
     * Strips from a copy of the select data everything that only describes the page, so
     * what remains is the same query counting every matching row.
     *
     * `limit` / `offset` pick the page. The ordering doesn't: a `count(*)` is the same
     * whatever order the rows come in, so it is pure cost — Oracle plans the sort at 15x
     * the count's own cost and spills it to temp, and SQL Server sorts every row too. It
     * takes the `beforeOrderByItems` / `afterOrderByItems` hooks with it: they are content
     * for an ORDER BY clause the count doesn't have. Every other `customizeQuery` hook
     * stays — `beforeQuery` / `afterQuery` decorate the statement itself, which the count
     * is as much as the page is.
     */
    dropPaginationForCount(data: AbstractSelectData): void {
        data.limit = undefined
        data.offset = undefined
        data.orderBy = undefined
        const customization = data.customization
        if (customization && (customization.beforeOrderByItems || customization.afterOrderByItems)) {
            const countCustomization = { ...customization }
            delete countCustomization.beforeOrderByItems
            delete countCustomization.afterOrderByItems
            data.customization = countCustomization
        }
    }

    executeSelectCount(source: QueryExecutionSource): Promise<unknown> {
        let query = ''
        try {
            const countAll = newAggregateFunctions0ValueSource('countAll', adaptedTypeClassOf(IntType, undefined), 'required')
            const params: unknown[] = []
            const buildContext = new SqlBuildContext(params, this.sqlBuilder.connectionConfiguration)
            query = this.buildSelectCount(countAll, buildContext)
            const executionContext = executionContextOf(
                source,
                buildContext.queryContext,
                this.sqlBuilder,
                unnamedResultColumn(countAll, this.sqlBuilder),
                this.customization,
                true,
            )
            return this.sqlBuilder.queryRunner
                .executeQuery('selectOneColumnOneRow', query, params, executionContext)
                .then((value) => {
                    return transformValueFromDB(this, countAll, value, 'resultColumn', '', undefined, undefined, true)
                })
                .catch((e: unknown) => {
                    throw new TsSqlQueryExecutionError(source, this.sqlBuilder.queryRunner.getErrorReason(e), e)
                })
        } catch (e) {
            return rejectExecution(this, source, e, query)
        }
    }

    isValue<T>(value: T): value is NonNullable<T> {
        return this.sqlBuilder.isValue(value)
    }

    getColumnFromColumnsObject(prop: string): AnyValueSource | undefined {
        return getQueryColumn(this.columns, prop)
    }

    getColumnNameFromColumnsObjectLowerCase(prop: string): string | undefined {
        const columns = this.columns
        const propName = prop.toLowerCase()

        let realProp = usablePropertyInLowerCase(columns, propName)
        if (realProp) {
            if (isValueSource(columns[realProp])) {
                return realProp
            } else {
                return undefined
            }
        }

        const route = propName.split('.')
        let valueSource: QueryColumns | AnyValueSource | undefined = columns
        let path = ''
        for (let i = 0, length = route.length; valueSource && i < length; i++) {
            realProp = usablePropertyInLowerCase(valueSource, route[i]!)
            if (!realProp) {
                return undefined
            }
            valueSource = valueSource[realProp]
            if (path) {
                path = path + '.' + realProp
            } else {
                path = realProp
            }

            if (isValueSource(valueSource)) {
                if (i === length - 1) {
                    return path
                } else {
                    return undefined
                }
            }
        }
        return undefined
    }
    addOrderBy(column: OrderByEntry['expression'], mode?: OrderByMode) {
        const entry = { expression: column, order: mode || null }
        if (this.orderBy) {
            this.orderBy.push(entry)
        } else {
            this.orderBy = [entry]
        }
    }
    addOrderByClauseFromString(clause: string): void {
        const separatorIndex = clause.indexOf(' ')
        let column
        let ordering
        if (separatorIndex < 0) {
            column = clause
            ordering = null
        } else {
            column = clause.substring(0, separatorIndex)
            ordering = clause.substring(separatorIndex + 1)
        }
        const realColumnName = this.getColumnNameFromColumnsObjectLowerCase(column)
        if (!realColumnName) {
            throw new TsSqlProcessingError(
                { reason: 'ORDER_BY_COLUMN_NOT_IN_SELECT', column },
                'The column "' + valueForMessage(column) + '" is not part of the select clause',
            )
        }
        if (ordering === 'asc') {
            this.addOrderBy(realColumnName, 'asc')
        } else if (ordering === 'desc') {
            this.addOrderBy(realColumnName, 'desc')
        } else if (ordering === 'asc nulls first') {
            this.addOrderBy(realColumnName, 'asc nulls first')
        } else if (ordering === 'desc nulls first') {
            this.addOrderBy(realColumnName, 'desc nulls first')
        } else if (ordering === 'asc nulls last') {
            this.addOrderBy(realColumnName, 'asc nulls last')
        } else if (ordering === 'desc nulls last') {
            this.addOrderBy(realColumnName, 'desc nulls last')
        } else if (ordering === 'insensitive') {
            this.addOrderBy(realColumnName, 'insensitive')
        } else if (ordering === 'asc insensitive') {
            this.addOrderBy(realColumnName, 'asc insensitive')
        } else if (ordering === 'desc insensitive') {
            this.addOrderBy(realColumnName, 'desc insensitive')
        } else if (ordering === 'asc nulls first insensitive') {
            this.addOrderBy(realColumnName, 'asc nulls first insensitive')
        } else if (ordering === 'desc nulls first insensitive') {
            this.addOrderBy(realColumnName, 'desc nulls first insensitive')
        } else if (ordering === 'asc nulls last insensitive') {
            this.addOrderBy(realColumnName, 'asc nulls last insensitive')
        } else if (ordering === 'desc nulls last insensitive') {
            this.addOrderBy(realColumnName, 'desc nulls last insensitive')
        } else if (!ordering) {
            this.addOrderBy(realColumnName)
        } else {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_ORDER_BY_ORDERING', column, ordering },
                'Unknown ordering clause "' + valueForMessage(ordering) + '" in the order by related to the column "' + valueForMessage(column) + '"',
            )
        }
    }

    /** The data of the compound select of this one with another: the select of the user, or the recursive part of a recursive select */
    compound(compoundOperator: CompoundOperator, select: unknown): CompoundSelectData {
        const other = selectDataOf(select)
        if (!(other instanceof AbstractSelectData)) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: select, typeName: 'select' },
                'Invalid query to compound with, which must be a select: ' + valueForMessage(select),
            )
        }
        const result = new CompoundSelectData(this.sqlBuilder, this.asSelectData(), compoundOperator, other.asSelectData())
        result.projectOptionalValuesAsNullable = this.projectOptionalValuesAsNullable
        return result
    }

    override addWiths(discovery: Discovery, withs: Array<AnyTableOrView>): void {
        const data = this.asSelectData()
        const withViews = data.withs
        for (let i = 0, length = withViews.length; i < length; i++) {
            const withView = withViews[i]!
            tableOrViewImplOf(withView).addWiths(discovery, withs)
        }
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        const subSelectUsing = this.subSelectUsing
        if (!subSelectUsing) {
            return
        }
        for (let i = 0, length = subSelectUsing.length; i < length; i++) {
            const tableOrView = subSelectUsing[i]!
            tableOrViewImplOf(tableOrView).registerTableOrView(discovery, requiredTablesOrViews)
        }
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        const subSelectUsing = this.subSelectUsing
        if (!subSelectUsing) {
            return
        }
        const newOnly = new Set<AnyTableOrView>()
        for (let i = 0, length = subSelectUsing.length; i < length; i++) {
            const tableOrView = subSelectUsing[i]!
            if (onlyForTablesOrViews.has(tableOrView)) {
                newOnly.add(tableOrView)
            }
        }
        if (newOnly.size <= 0) {
            return
        }

        registerRequiredColumnOfColumns(this.sqlBuilder.discovery, this.columns, requiredColumns, newOnly)
        registerRequiredColumnOf(this.orderBy, discovery, requiredColumns, newOnly)
        registerRequiredColumnOf(this.limit, discovery, requiredColumns, newOnly)
        registerRequiredColumnOf(this.offset, discovery, requiredColumns, newOnly)

        const customization = this.customization
        if (customization) {
            registerRequiredColumnOf(customization.beforeWithQuery, discovery, requiredColumns, newOnly)
            registerRequiredColumnOf(customization.beforeQuery, discovery, requiredColumns, newOnly)
            registerRequiredColumnOf(customization.afterSelectKeyword, discovery, requiredColumns, newOnly)
            registerRequiredColumnOf(customization.beforeColumns, discovery, requiredColumns, newOnly)
            registerRequiredColumnOf(customization.customWindow, discovery, requiredColumns, newOnly)
            registerRequiredColumnOf(customization.beforeOrderByItems, discovery, requiredColumns, newOnly)
            registerRequiredColumnOf(customization.afterOrderByItems, discovery, requiredColumns, newOnly)
            registerRequiredColumnOf(customization.afterQuery, discovery, requiredColumns, newOnly)
            registerRequiredColumnOf(customization.afterWithQuery, discovery, requiredColumns, newOnly)
        }

        this.registerRequiredColumnInSelect(discovery, requiredColumns, newOnly)
    }
    abstract registerRequiredColumnInSelect(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        const subSelectUsing = this.subSelectUsing
        if (!subSelectUsing) {
            return undefined
        }
        for (let i = 0, length = subSelectUsing.length; i < length; i++) {
            const tableOrView = subSelectUsing[i]!
            const result = tableOrViewImplOf(tableOrView).getOldValues(discovery)
            if (result) {
                return result
            }
        }
        return undefined
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        const subSelectUsing = this.subSelectUsing
        if (!subSelectUsing) {
            return undefined
        }
        for (let i = 0, length = subSelectUsing.length; i < length; i++) {
            const tableOrView = subSelectUsing[i]!
            const result = tableOrViewImplOf(tableOrView).getValuesForInsert(discovery)
            if (result) {
                return result
            }
        }
        return undefined
    }
    abstract override isAllowed(discovery: Discovery): boolean
    abstract override hasAggregation(discovery: Discovery): boolean

    abstract asSelectData(): SelectData & AbstractSelectData
    override toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder.buildInlineSelect(this.asSelectData(), context)
    }
}

/** What a select and a compound select share (README.md, "A statement and its states") */
abstract class AbstractSelect<DATA extends AbstractSelectData = AbstractSelectData> extends AbstractQueryBuilder<DATA> {
    protected abstract override facadeOf(data: DATA): AbstractSelect<DATA>

    query(): string {
        return this[impl].buildQuery()
    }
    params(): unknown[] {
        const data = this[impl]
        if (!data.query) {
            data.buildQuery()
        }
        return data.params
    }

    executeSelectNoneOrOne(): Promise<unknown> {
        const source = new QueryExecutionSource('Query executed at')
        return this[impl].executeSelectOneRow(source, false)
    }
    executeSelectOne(): Promise<unknown> {
        const source = new QueryExecutionSource('Query executed at')
        return this[impl].executeSelectOneRow(source, true)
    }
    executeSelectMany(): Promise<unknown[]> {
        const source = new QueryExecutionSource('Query executed at')
        return this[impl].executeSelectMany(source)
    }
    executeSelectPage(extras?: SelectPageExtras) {
        const source = new QueryExecutionSource('Query executed at')

        if (extras && extras.count !== undefined && extras.count !== null) {
            if (extras.data) {
                return this[impl].sqlBuilder.queryRunner.createResolvedPromise({ ...extras, data: extras.data, count: extras.count })
            }
            return this[impl].executeSelectMany(source).then((data) => {
                return { ...extras, data, count: extras.count }
            })
        }
        if (extras && extras.data) {
            return this[impl].executeSelectCount(source).then((count) => {
                return { ...extras, data: extras.data, count }
            })
        }

        const getDataFn = () => {
            return this[impl].executeSelectMany(source)
        }

        const getCountFn = () => {
            return this[impl].executeSelectCount(source)
        }

        return this[impl].sqlBuilder.queryRunner.executeCombined(getDataFn, getCountFn).then(([data, count]) => {
            return { ...extras, data, count }
        })
    }

    orderBy(column: OrderByEntry['expression'], mode?: OrderByMode): AbstractSelect<DATA> {
        if (typeof column === 'string' && !this[impl].getColumnFromColumnsObject(column)) {
            throw new TsSqlProcessingError(
                { reason: 'ORDER_BY_COLUMN_NOT_IN_SELECT', column },
                'The column "' + valueForMessage(column) + '" is not part of the select clause',
            )
        }
        const result = this[impl].derive()
        if (isValueSource(column) && nodeOf(column).isConstValue()) {
            // A constant doesn't change the order, and MariaDB and MySQL would read an integer sent there as the
            // position of a column of the select (mysql2 and mariadb write the value in the SQL)
            return this.facadeOf(result)
        }
        result.orderBy = this[impl].orderBy ? this[impl].orderBy.slice() : []
        result.addOrderBy(column, mode)
        return this.facadeOf(result)
    }
    orderByFromString(orderBy: string): AbstractSelect<DATA> {
        const result = this[impl].derive()
        result.orderBy = this[impl].orderBy ? this[impl].orderBy.slice() : []
        const split = orderBy
            .trim()
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .split(/\s*,\s*/)
        for (let i = 0, length = split.length; i < length; i++) {
            result.addOrderByClauseFromString(split[i]!)
        }
        return this.facadeOf(result)
    }
    orderByFromStringIfValue(orderBy: string | null | undefined): AbstractSelect<DATA> {
        if (this[impl].isValue(orderBy)) {
            return this.orderByFromString(orderBy)
        } else {
            return this.facadeOf(this[impl].derive())
        }
    }
    orderingSiblingsOnly(): AbstractSelect<DATA> {
        const result = this[impl].derive()
        result.orderingSiblingsOnly = true
        return this.facadeOf(result)
    }
    limit(limit: unknown): AbstractSelect<DATA> {
        const result = this[impl].derive()
        result.limit = operandOf(limit) as number | SqlPart
        return this.facadeOf(result)
    }
    limitIfValue(limit: number | null | undefined): AbstractSelect<DATA> {
        if (this[impl].isValue(limit)) {
            return this.limit(limit)
        } else {
            return this.facadeOf(this[impl].derive())
        }
    }
    offset(offset: unknown): AbstractSelect<DATA> {
        const result = this[impl].derive()
        result.offset = operandOf(offset) as number | SqlPart
        return this.facadeOf(result)
    }
    offsetIfValue(offset: number | null | undefined): AbstractSelect<DATA> {
        if (this[impl].isValue(offset)) {
            return this.offset(offset)
        } else {
            return this.facadeOf(this[impl].derive())
        }
    }

    union(select: CompoundableSelectLike<any, any, any>): CompoundSelectQueryBuilder {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('union', select))
    }
    unionAll(select: CompoundableSelectLike<any, any, any>): CompoundSelectQueryBuilder {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('unionAll', select))
    }
    intersect(select: CompoundableSelectLike<any, any, any>): CompoundSelectQueryBuilder {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('intersect', select))
    }
    intersectAll(select: CompoundableSelectLike<any, any, any>): CompoundSelectQueryBuilder {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('intersectAll', select))
    }
    except(select: CompoundableSelectLike<any, any, any>): CompoundSelectQueryBuilder {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('except', select))
    }
    exceptAll(select: CompoundableSelectLike<any, any, any>): CompoundSelectQueryBuilder {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('exceptAll', select))
    }
    minus(select: CompoundableSelectLike<any, any, any>): CompoundSelectQueryBuilder {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('minus', select))
    }
    minusAll(select: CompoundableSelectLike<any, any, any>): CompoundSelectQueryBuilder {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('minusAll', select))
    }

    forUseInQueryAs(as: string): WithViewImpl {
        return new WithViewImpl(this[impl].sqlBuilder, as, this[impl].asSelectData())
    }

    forUseAsInlineQueryValue(): NodeValueSource {
        const selectData = this[impl].asSelectData()
        // The data type of its one column (any other select is rejected when it is built)
        const result = selectData.oneColumn ? selectData.columns['result'] : undefined
        const nodeResult = result && isValueSource(result) ? asNodeValueSource(result) : undefined
        return newInlineSelectValueSource(
            selectData,
            !!this[impl].requiredResult,
            nodeResult ? projectedColumnClassOf(nodeResult) : registeredDataType('boolean'),
        )
    }

    forUseAsInlineAggregatedArrayValue(): unknown {
        const selectData = this[impl].asSelectData().derive()
        selectData.asInlineAggregatedArrayValue = true
        let aggregatedArrayColumns
        if (this[impl].oneColumn) {
            aggregatedArrayColumns = this[impl].columns['result']!
        } else {
            aggregatedArrayColumns = this[impl].columns
        }
        const result = asPublicValueSource<AggregatedArrayProjectableAsNullableType<any, any>>(
            newAggregateSelectValueSource(
                AggregatedArrayProjectableAsNullableType,
                selectData.asSelectData(),
                aggregatedArrayColumns,
                'ResultObject',
                'required',
            ),
        )
        if (this[impl].projectOptionalValuesAsNullable) {
            return result.projectingOptionalValuesAsNullable()
        } else {
            return result
        }
    }

    customizeQuery(customization: SelectCustomization<any>): AbstractSelect<DATA> {
        const result = this[impl].derive()
        result.customization = customization
        return this.facadeOf(result)
    }
}

/** What a page can be given beforehand: its rows, its count, or both (then nothing is executed) */
interface SelectPageExtras {
    readonly data?: unknown
    readonly count?: unknown
}

let lastRecursiveSelect = 0

/**
 * The source of the columns of every compound select: a view without a name that no query writes nor compares, made the
 * first time a compound select is built
 */
let compoundColumnsSource: AnyTableOrView | undefined

/** The data of a select */
export class PlainSelectData extends AbstractSelectData {
    get type(): 'plain' {
        return 'plain'
    }
    distinct: boolean
    tablesOrViews: Array<AnyTableOrView>
    joins: Array<JoinData>
    where?: ValueSourceNode | undefined
    startWith?: ValueSourceNode | undefined // Oracle
    connectBy?: ValueSourceNode | undefined // Oracle
    connectByNoCycle?: boolean | undefined // Oracle
    having?: ValueSourceNode | undefined
    groupBy: Array<AnyValueSource>
    groupByColumnNames?: Set<AnyValueSource> | undefined
    havingColumnNames?: Set<AnyValueSource> | undefined
    requiredTablesOrViews?: Set<AnyTableOrView> | undefined

    hasOptionalJoin: boolean

    // See README.md, "Building the SQL" (the recursive select)
    recursiveAnchor?: PlainSelectData | undefined
    recursiveFn?: ((view: WithViewImpl) => unknown) | undefined
    recursiveOn?: boolean | undefined
    recursiveUnionAll?: boolean | undefined
    recursiveSelect?: PlainSelectData | undefined

    constructor(sqlBuilder: SqlBuilder, tables: Array<AnyTableOrView>, distinct: boolean) {
        super(sqlBuilder)
        this.distinct = distinct
        this.tablesOrViews = tables
        this.joins = []
        this.where = undefined
        this.startWith = undefined
        this.connectBy = undefined
        this.connectByNoCycle = undefined
        this.having = undefined
        this.groupBy = []
        this.groupByColumnNames = undefined
        this.havingColumnNames = undefined
        this.requiredTablesOrViews = undefined
        this.hasOptionalJoin = false
        this.recursiveAnchor = undefined
        this.recursiveFn = undefined
        this.recursiveOn = undefined
        this.recursiveUnionAll = undefined
        this.recursiveSelect = undefined
    }

    override derive(): this {
        return new PlainSelectData.Copy(this) as this
    }

    /** The copy constructor of `derive`: see "A query is immutable" in the README of this folder */
    private static readonly Copy = function PlainSelectDataCopy(this: PlainSelectData, source: PlainSelectData) {
        this.sqlBuilder = source.sqlBuilder
        this.columns = source.columns
        this.projectOptionalValuesAsNullable = source.projectOptionalValuesAsNullable
        this.query = ''
        this.params = noParamsWritten
        this.queryContext = undefined
        this.withsGenerated = false
        this.orderBy = source.orderBy
        this.orderingSiblingsOnly = source.orderingSiblingsOnly
        this.limit = source.limit
        this.offset = source.offset
        this.withs = []
        this.customization = source.customization
        this.oneColumn = source.oneColumn
        this.requiredResult = source.requiredResult
        this.subSelectUsing = source.subSelectUsing
        this.asInlineAggregatedArrayValue = source.asInlineAggregatedArrayValue
        this.distinct = source.distinct
        this.tablesOrViews = source.tablesOrViews
        this.joins = source.joins
        this.where = source.where
        this.startWith = source.startWith
        this.connectBy = source.connectBy
        this.connectByNoCycle = source.connectByNoCycle
        this.having = source.having
        this.groupBy = source.groupBy
        this.groupByColumnNames = source.groupByColumnNames
        this.havingColumnNames = source.havingColumnNames
        this.requiredTablesOrViews = undefined
        this.hasOptionalJoin = source.hasOptionalJoin
        this.recursiveAnchor = source.recursiveAnchor
        this.recursiveFn = source.recursiveFn
        this.recursiveOn = source.recursiveOn
        this.recursiveUnionAll = source.recursiveUnionAll
        this.recursiveSelect = undefined
    } as unknown as QueryCopyConstructor<PlainSelectData>
    static {
        PlainSelectData.Copy.prototype = PlainSelectData.prototype
    }

    override registerRequiredColumnInSelect(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        const tablesOrViews = this.tablesOrViews
        for (let i = 0, length = tablesOrViews.length; i < length; i++) {
            registerRequiredColumnOf(tablesOrViews[i], discovery, requiredColumns, onlyForTablesOrViews)
        }
        const joins = this.joins
        for (let i = 0, length = joins.length; i < length; i++) {
            const join = joins[i]!
            registerRequiredColumnOf(join.tableOrView, discovery, requiredColumns, onlyForTablesOrViews)
            registerRequiredColumnOf(join.on, discovery, requiredColumns, onlyForTablesOrViews)
        }
        registerRequiredColumnOf(this.where, discovery, requiredColumns, onlyForTablesOrViews)
        registerRequiredColumnOf(this.startWith, discovery, requiredColumns, onlyForTablesOrViews)
        registerRequiredColumnOf(this.connectBy, discovery, requiredColumns, onlyForTablesOrViews)
        registerRequiredColumnOf(this.having, discovery, requiredColumns, onlyForTablesOrViews)

        const groupBy = this.groupBy
        for (let i = 0, length = groupBy.length; i < length; i++) {
            registerRequiredColumnOf(groupBy[i], discovery, requiredColumns, onlyForTablesOrViews)
        }
    }

    override buildSelectCount(countAll: AnyValueSource, context: SqlBuildContext): string {
        if (this.recursiveAnchor) {
            return this.asSelectData().buildSelectCount(countAll, context)
        }

        if (
            this.distinct ||
            this.groupBy.length > 0 ||
            this.customization ||
            this.connectBy ||
            hasAggregationQueryColumns(this.columns, this.sqlBuilder.discovery)
        ) {
            // An aggregate without group by gives one row whatever the rows of the table are, and a connect by decides
            // which rows there are: the count must be of the rows of the select, not of the table.
            this.asSelectData() // See README.md, "Building the SQL"
            const data = this.derive()
            data.withs = this.withs
            data.withsGenerated = true
            data.requiredTablesOrViews = this.requiredTablesOrViews
            this.dropPaginationForCount(data)

            const withView = new WithViewImpl(this.sqlBuilder, 'result_for_count', data)
            const withs: Array<AnyTableOrView> = []
            withView[impl].addWiths(this.sqlBuilder.discovery, withs)

            const selectCountData = new PlainSelectData(this.sqlBuilder, [withView], false)
            selectCountData.columns = { '': countAll }
            selectCountData.oneColumn = true
            selectCountData.withs = withs
            selectCountData.withsGenerated = true
            selectCountData.subSelectUsing = this.subSelectUsing
            selectCountData.requiredTablesOrViews = this.requiredTablesOrViews
            return this.sqlBuilder.buildSelect(selectCountData, context)
        }

        this.asSelectData() // See README.md, "Building the SQL"
        const selectCountData = new PlainSelectData(this.sqlBuilder, this.tablesOrViews, false)
        selectCountData.columns = { '': countAll }
        selectCountData.oneColumn = true
        selectCountData.joins = this.joins
        selectCountData.where = this.where
        selectCountData.withs = this.withs
        selectCountData.withsGenerated = true
        selectCountData.subSelectUsing = this.subSelectUsing
        selectCountData.requiredTablesOrViews = this.requiredTablesOrViews
        return this.sqlBuilder.buildSelect(selectCountData, context)
    }
    join(joinType: JoinData['joinType'], tableOrView: AnyTableOrView, optional: boolean): this {
        const result = addJoin(this, joinType, tableOrView, optional)
        if (optional) {
            result.hasOptionalJoin = true
        }
        return result
    }
    createSelectColumnReferences(columns: QueryColumns): QueryColumns {
        // Each column of the select, referred to as a column of the select when it is written in the having (the
        // same SQL with the same parameters, or its alias where the database requires it)
        const result: QueryColumns = {}
        for (const property in columns) {
            const column = columns[property]
            if (isValueSource(column)) {
                result[property] = newSelectColumnReference(asNodeValueSource(column))
                if (!this.havingColumnNames) {
                    this.havingColumnNames = new Set()
                }
                this.havingColumnNames.add(column)
            } else if (isObjectLike(column)) {
                result[property] = this.createSelectColumnReferences(column)
            }
        }
        return result
    }

    /** The recursive part of recursiveUnionOn: the first part joined with the recursive view on the condition */
    static recursivePartOn(anchor: PlainSelectData, view: WithViewImpl, on: ValueSourceNode): PlainSelectData {
        const result = new PlainSelectData(anchor.sqlBuilder, anchor.tablesOrViews, false)
        result.columns = anchor.columns
        result.joins = anchor.joins.concat({
            joinType: 'join',
            tableOrView: view,
            on,
        })
        result.subSelectUsing = anchor.subSelectUsing
        result.projectOptionalValuesAsNullable = anchor.projectOptionalValuesAsNullable
        return result
    }
    recursive(fn: (view: WithViewImpl) => unknown, on: boolean, unionAll: boolean): this {
        const result = this.derive()
        result.recursiveAnchor = this
        result.recursiveFn = fn
        result.recursiveOn = on
        result.recursiveUnionAll = unionAll
        // See README.md, "Building the SQL" (the recursive select)
        result.orderBy = undefined
        result.orderingSiblingsOnly = undefined
        result.limit = undefined
        result.offset = undefined
        return result
    }
    buildRecursive(): { internalView: WithViewImpl; view: WithViewImpl; outer: PlainSelectData } {
        const sqlBuilder = this.sqlBuilder
        let anchor = this.recursiveAnchor!
        if (anchor.customization) {
            anchor = anchor.derive()
            anchor.customization = undefined
        }
        const name = 'recursive_select_' + ++lastRecursiveSelect
        const internalView = new WithViewImpl(sqlBuilder, name, anchor)
        const internalViewImpl = internalView[impl]
        internalViewImpl.generatedName = true
        internalViewImpl.ignoreWith = true
        // The select or the condition the function of the user gives, recognised by its class (compound checks a select)
        let recursivePart: unknown = this.recursiveFn!(internalView)
        if (this.recursiveOn) {
            if (!isValueSource(recursivePart)) {
                throw new TsSqlProcessingError(
                    { reason: 'INTERNAL', internalErrorType: 'invalid value source' },
                    'The condition is not a value source of the library',
                )
            }
            recursivePart = PlainSelectData.recursivePartOn(anchor, internalView, nodeOf(recursivePart))
        }
        let cteBody: CompoundSelectData
        if (this.recursiveUnionAll) {
            cteBody = anchor.compound('unionAll', recursivePart)
        } else {
            cteBody = anchor.compound('union', recursivePart)
        }
        const view = new WithViewImpl(sqlBuilder, name, cteBody)
        const viewImpl = view[impl]
        viewImpl.generatedName = true
        viewImpl.recursive = true

        const outer = new PlainSelectData(sqlBuilder, [view], false)
        const columns = outer.columns
        const currentColumns = this.columns
        for (const columnName in currentColumns) {
            columns[columnName] = view[columnName] as QueryColumns[string]
        }
        outer.oneColumn = this.oneColumn
        outer.subSelectUsing = this.subSelectUsing
        outer.projectOptionalValuesAsNullable = this.projectOptionalValuesAsNullable
        outer.orderBy = this.orderBy
        outer.orderingSiblingsOnly = this.orderingSiblingsOnly
        outer.limit = this.limit
        outer.offset = this.offset

        const customization = this.customization
        if (customization) {
            const {
                beforeWithQuery,
                afterWithQuery,
                queryExecutionName: _queryExecutionName,
                queryExecutionMetadata: _queryExecutionMetadata,
                ...outerCustomization
            } = customization
            outer.customization = outerCustomization
            if (beforeWithQuery !== undefined || afterWithQuery !== undefined) {
                const withCustomization: SelectCustomization<any> = {}
                if (beforeWithQuery !== undefined) {
                    withCustomization.beforeWithQuery = beforeWithQuery
                }
                if (afterWithQuery !== undefined) {
                    withCustomization.afterWithQuery = afterWithQuery
                }
                cteBody.customization = withCustomization
            }
        }

        outer.asSelectData() // See README.md, "Building the SQL"
        return { internalView, view, outer }
    }

    override asSelectData(): SelectData & AbstractSelectData {
        if (this.recursiveAnchor) {
            let recursiveSelect = this.recursiveSelect
            if (!recursiveSelect) {
                recursiveSelect = this.buildRecursive().outer
                this.recursiveSelect = recursiveSelect
            }
            return recursiveSelect
        }
        if (this.hasOptionalJoin && !this.requiredTablesOrViews) {
            this.requiredTablesOrViews = this.generateRequiredTableOrView()
        }
        if (!this.withsGenerated) {
            this.withsGenerated = true
            this.generateWiths(this.sqlBuilder.discovery, this.withs)
        }
        return this
    }
    generateRequiredTableOrView(): Set<AnyTableOrView> {
        const requiredTableOrView = new Set<AnyTableOrView>()

        registerTableOrViewOfColumns(this.sqlBuilder.discovery, this.columns, requiredTableOrView)
        const where = this.where
        if (where) {
            where.registerTableOrView(this.sqlBuilder.discovery, requiredTableOrView)
        }
        const startWith = this.startWith
        if (startWith) {
            startWith.registerTableOrView(this.sqlBuilder.discovery, requiredTableOrView)
        }
        const connectBy = this.connectBy
        if (connectBy) {
            connectBy.registerTableOrView(this.sqlBuilder.discovery, requiredTableOrView)
        }
        const groupBy = this.groupBy
        for (let i = 0, length = groupBy.length; i < length; i++) {
            const value = groupBy[i]!
            asNodeValueSource(value)[impl].registerTableOrView(this.sqlBuilder.discovery, requiredTableOrView)
        }
        const having = this.having
        if (having) {
            having.registerTableOrView(this.sqlBuilder.discovery, requiredTableOrView)
        }
        const orderBy = this.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const expression = orderBy[i]!.expression
                if (typeof expression !== 'string') {
                    // A name is a column of the select, already registered
                    registerTableOrViewOf(expression, this.sqlBuilder.discovery, requiredTableOrView)
                }
            }
        }

        const joins = this.joins
        for (let i = 0, length = joins.length; i < length; i++) {
            const join = joins[i]!
            const on = join.on
            if (!join.optional && on) {
                on.registerTableOrView(this.sqlBuilder.discovery, requiredTableOrView)
            }
        }

        const customization = this.customization
        if (customization) {
            registerTableOrViewOf(customization.beforeWithQuery, this.sqlBuilder.discovery, requiredTableOrView)
            registerTableOrViewOf(customization.beforeQuery, this.sqlBuilder.discovery, requiredTableOrView)
            registerTableOrViewOf(customization.afterSelectKeyword, this.sqlBuilder.discovery, requiredTableOrView)
            registerTableOrViewOf(customization.beforeColumns, this.sqlBuilder.discovery, requiredTableOrView)
            registerTableOrViewOf(customization.customWindow, this.sqlBuilder.discovery, requiredTableOrView)
            registerTableOrViewOf(customization.beforeOrderByItems, this.sqlBuilder.discovery, requiredTableOrView)
            registerTableOrViewOf(customization.afterOrderByItems, this.sqlBuilder.discovery, requiredTableOrView)
            registerTableOrViewOf(customization.afterQuery, this.sqlBuilder.discovery, requiredTableOrView)
            registerTableOrViewOf(customization.afterWithQuery, this.sqlBuilder.discovery, requiredTableOrView)
        }

        let registeredCount: number
        let updatedCount = requiredTableOrView.size

        let whileIterationCount = 0
        do {
            if (whileIterationCount > 1000) {
                throw new TsSqlProcessingError(
                    { reason: 'INTERNAL', internalErrorType: 'unable to discover optional joins' },
                    'Unable to discover all optional joins, it is taking too many iterations',
                )
            }
            registeredCount = updatedCount
            for (let i = 0, length = joins.length; i < length; i++) {
                const join = joins[i]!
                const on = join.on
                if (join.optional && on && requiredTableOrView.has(join.tableOrView)) {
                    on.registerTableOrView(this.sqlBuilder.discovery, requiredTableOrView)
                }
            }
            updatedCount = requiredTableOrView.size
            whileIterationCount++
        } while (registeredCount !== updatedCount)

        return requiredTableOrView
    }
    generateWiths(discovery: Discovery, withs: Array<AnyTableOrView>): void {
        const tablesOrViews = this.tablesOrViews
        for (let i = 0, length = tablesOrViews.length; i < length; i++) {
            addWithsOf(tablesOrViews[i], discovery, withs)
        }
        registerTableOrViewWithOfColumns(this.sqlBuilder.discovery, this.columns, withs)
        const joins = this.joins
        const requiredTablesOrViews = this.requiredTablesOrViews
        for (let i = 0, length = joins.length; i < length; i++) {
            const join = joins[i]!
            if (join.optional && !requiredTablesOrViews!.has(join.tableOrView)) {
                continue
            }
            addWithsOf(join.tableOrView, discovery, withs)
            addWithsOf(join.on, discovery, withs)
        }
        addWithsOf(this.where, discovery, withs)
        addWithsOf(this.startWith, discovery, withs)
        addWithsOf(this.connectBy, discovery, withs)
        const groupBy = this.groupBy
        for (let i = 0, length = groupBy.length; i < length; i++) {
            addWithsOf(groupBy[i], discovery, withs)
        }
        addWithsOf(this.having, discovery, withs)
        const orderBy = this.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                addWithsOf(orderBy[i]!.expression, discovery, withs)
            }
        }
        addWithsOf(this.limit, discovery, withs)
        addWithsOf(this.offset, discovery, withs)
        const customization = this.customization
        if (customization) {
            addWithsOf(customization.beforeWithQuery, discovery, withs)
            addWithsOf(customization.beforeQuery, discovery, withs)
            addWithsOf(customization.afterSelectKeyword, discovery, withs)
            addWithsOf(customization.beforeColumns, discovery, withs)
            addWithsOf(customization.customWindow, discovery, withs)
            addWithsOf(customization.beforeOrderByItems, discovery, withs)
            addWithsOf(customization.afterOrderByItems, discovery, withs)
            addWithsOf(customization.afterQuery, discovery, withs)
            addWithsOf(customization.afterWithQuery, discovery, withs)
        }
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        let result = super.getOldValues(discovery)
        if (result) {
            return result
        }
        const tablesOrViews = this.tablesOrViews
        for (let i = 0, length = tablesOrViews.length; i < length; i++) {
            const tableOrView = tablesOrViews[i]!
            result = tableOrViewImplOf(tableOrView).getOldValues(discovery)
            if (result) {
                return result
            }
        }
        return undefined
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        let result = super.getValuesForInsert(discovery)
        if (result) {
            return result
        }
        const tablesOrViews = this.tablesOrViews
        for (let i = 0, length = tablesOrViews.length; i < length; i++) {
            const tableOrView = tablesOrViews[i]!
            result = tableOrViewImplOf(tableOrView).getValuesForInsert(discovery)
            if (result) {
                return result
            }
        }
        return undefined
    }
    isAllowed(discovery: Discovery): boolean {
        let result: boolean
        const subSelectUsing = this.subSelectUsing
        if (subSelectUsing) {
            for (let i = 0, length = subSelectUsing.length; i < length; i++) {
                result = tableOrViewImplOf(subSelectUsing[i]!).isAllowed(discovery)
                if (!result) {
                    return false
                }
            }
        }
        const tablesOrViews = this.tablesOrViews
        if (tablesOrViews) {
            for (let i = 0, length = tablesOrViews.length; i < length; i++) {
                result = tableOrViewImplOf(tablesOrViews[i]!).isAllowed(discovery)
                if (!result) {
                    return false
                }
            }
        }
        if (!joinsAreAllowed(this.joins, discovery)) {
            return false
        }
        if (this.where) {
            result = this.where.isAllowed(discovery)
            if (!result) {
                return false
            }
        }
        if (this.startWith) {
            result = this.startWith.isAllowed(discovery)
            if (!result) {
                return false
            }
        }
        if (this.connectBy) {
            result = this.connectBy.isAllowed(discovery)
            if (!result) {
                return false
            }
        }
        if (this.having) {
            result = this.having.isAllowed(discovery)
            if (!result) {
                return false
            }
        }
        const groupBy = this.groupBy
        if (groupBy) {
            for (let i = 0, length = groupBy.length; i < length; i++) {
                result = asNodeValueSource(groupBy[i]!)[impl].isAllowed(discovery)
                if (!result) {
                    return false
                }
            }
        }
        const orderBy = this.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const entry = orderBy[i]!
                if (typeof entry.expression !== 'string') {
                    result = isAllowedIn(entry.expression, discovery)
                    if (!result) {
                        return false
                    }
                }
            }
        }
        if (this.columns) {
            result = isAllowedQueryColumns(this.columns, discovery)
            if (!result) {
                return false
            }
        }
        result = isAllowedIn(this.limit, discovery)
        if (!result) {
            return false
        }
        result = isAllowedIn(this.offset, discovery)
        if (!result) {
            return false
        }
        if (this.customization) {
            result = isAllowedIn(this.customization.beforeWithQuery, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.beforeQuery, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.afterSelectKeyword, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.beforeColumns, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.customWindow, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.beforeOrderByItems, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.afterOrderByItems, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.afterQuery, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.afterWithQuery, discovery)
            if (!result) {
                return false
            }
        }

        return true
    }
    hasAggregation(discovery: Discovery): boolean {
        if (discovery.thisQueryOnly) {
            return false // a select used inside another one aggregates its own rows
        }
        if (joinsHaveAggregation(this.joins, discovery)) {
            return true
        }
        if (this.where && this.where.hasAggregation(discovery)) {
            return true
        }
        if (this.startWith && this.startWith.hasAggregation(discovery)) {
            return true
        }
        if (this.connectBy && this.connectBy.hasAggregation(discovery)) {
            return true
        }
        if (this.having && this.having.hasAggregation(discovery)) {
            return true
        }
        const groupBy = this.groupBy
        if (groupBy) {
            for (let i = 0, length = groupBy.length; i < length; i++) {
                if (asNodeValueSource(groupBy[i]!)[impl].hasAggregation(discovery)) {
                    return true
                }
            }
        }
        const orderBy = this.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const entry = orderBy[i]!
                if (typeof entry.expression !== 'string' && hasAggregationIn(entry.expression, discovery)) {
                    return true
                }
            }
        }
        if (this.columns && hasAggregationQueryColumns(this.columns, discovery)) {
            return true
        }
        if (hasAggregationIn(this.limit, discovery) || hasAggregationIn(this.offset, discovery)) {
            return true
        }
        const c = this.customization
        if (c) {
            if (hasAggregationIn(c.beforeWithQuery, discovery)) {
                return true
            }
            if (hasAggregationIn(c.beforeQuery, discovery)) {
                return true
            }
            if (hasAggregationIn(c.afterSelectKeyword, discovery)) {
                return true
            }
            if (hasAggregationIn(c.beforeColumns, discovery)) {
                return true
            }
            if (hasAggregationIn(c.customWindow, discovery)) {
                return true
            }
            if (hasAggregationIn(c.beforeOrderByItems, discovery)) {
                return true
            }
            if (hasAggregationIn(c.afterOrderByItems, discovery)) {
                return true
            }
            if (hasAggregationIn(c.afterQuery, discovery)) {
                return true
            }
            if (hasAggregationIn(c.afterWithQuery, discovery)) {
                return true
            }
        }
        return false
    }
}

/**
 * The select: it serves every state of the interfaces of `expressions/select.ts` (README.md, "A statement and its
 * states")
 */
export class SelectQueryBuilder extends AbstractSelect<PlainSelectData> {
    protected facadeOf(data: PlainSelectData): SelectQueryBuilder {
        return new SelectQueryBuilderOf(data)
    }

    select(columns: SelectColumns<any>): SelectQueryBuilder {
        const result = this[impl].derive()
        result.columns = columns as QueryColumns
        return new SelectQueryBuilderOf(result)
    }
    selectOneColumn(column: AnyValueSource): SelectQueryBuilder {
        const result = this[impl].derive()
        result.oneColumn = true
        result.columns = { result: column }
        return new SelectQueryBuilderOf(result)
    }
    selectCountAll(): SelectQueryBuilder {
        const result = this[impl].derive()
        result.requiredResult = true
        result.oneColumn = true
        result.columns = { result: newAggregateFunctions0ValueSource('countAll', adaptedTypeClassOf(IntType, undefined), 'required') }
        return new SelectQueryBuilderOf(result)
    }
    from(table: AnyTableOrView): SelectQueryBuilder {
        const result = this[impl].derive()
        result.tablesOrViews = this[impl].tablesOrViews.concat(table)
        return new SelectQueryBuilderOf(result)
    }
    join(table: AnyTableOrView): SelectQueryBuilder {
        return new SelectQueryBuilderOf(this[impl].join('join', table, false))
    }
    innerJoin(table: AnyTableOrView): SelectQueryBuilder {
        return new SelectQueryBuilderOf(this[impl].join('innerJoin', table, false))
    }
    leftJoin(source: AnyForUseInLeftJoin): SelectQueryBuilder {
        return new SelectQueryBuilderOf(this[impl].join('leftJoin', tableOrViewOfLeftJoin(source), false))
    }
    leftOuterJoin(source: AnyForUseInLeftJoin): SelectQueryBuilder {
        return new SelectQueryBuilderOf(this[impl].join('leftOuterJoin', tableOrViewOfLeftJoin(source), false))
    }
    optionalJoin(table: AnyTableOrView): SelectQueryBuilder {
        return new SelectQueryBuilderOf(this[impl].join('join', table, true))
    }
    optionalInnerJoin(table: AnyTableOrView): SelectQueryBuilder {
        return new SelectQueryBuilderOf(this[impl].join('innerJoin', table, true))
    }
    optionalLeftJoin(source: AnyForUseInLeftJoin): SelectQueryBuilder {
        return new SelectQueryBuilderOf(this[impl].join('leftJoin', tableOrViewOfLeftJoin(source), true))
    }
    optionalLeftOuterJoin(source: AnyForUseInLeftJoin): SelectQueryBuilder {
        return new SelectQueryBuilderOf(this[impl].join('leftOuterJoin', tableOrViewOfLeftJoin(source), true))
    }
    on(condition: LogicalOperand): SelectQueryBuilder {
        return new SelectQueryBuilderOf(addOnToLastJoin(this[impl], condition))
    }
    where(condition: LogicalOperand): SelectQueryBuilder {
        const result = this[impl].derive()
        result.where = andConditionNode(this[impl].where, condition)
        return new SelectQueryBuilderOf(result)
    }
    having(condition: LogicalOperand | ((columns: any) => LogicalOperand)): SelectQueryBuilder {
        const result = this[impl].derive()
        if (typeof condition === 'function') {
            if (this[impl].havingColumnNames) {
                result.havingColumnNames = new Set(this[impl].havingColumnNames)
            }
            condition = condition(result.createSelectColumnReferences(this[impl].columns))
        }
        result.having = andConditionNode(this[impl].having, condition)
        return new SelectQueryBuilderOf(result)
    }
    groupBy(...columns: Array<string | AnyValueSource>): SelectQueryBuilder {
        const result = this[impl].derive()
        const groupBy = this[impl].groupBy.slice()
        let groupByColumnNames = this[impl].groupByColumnNames
        for (let i = 0, length = columns.length; i < length; i++) {
            const column = columns[i]!
            if (isValueSource(column)) {
                groupBy.push(column)
            } else {
                const valueSource = this[impl].getColumnFromColumnsObject(column)
                if (!valueSource) {
                    throw new TsSqlProcessingError(
                        { reason: 'GROUP_BY_COLUMN_NOT_IN_SELECT', column },
                        'The column "' + valueForMessage(column) + '" is not part of the select clause',
                    )
                }
                groupBy.push(valueSource)
                if (groupByColumnNames === undefined || groupByColumnNames === this[impl].groupByColumnNames) {
                    groupByColumnNames = new Set(groupByColumnNames)
                }
                groupByColumnNames.add(valueSource)
            }
        }
        result.groupBy = groupBy
        result.groupByColumnNames = groupByColumnNames
        return new SelectQueryBuilderOf(result)
    }
    // The library never adds columns to a group by the user wrote (not even those PostgreSQL accepts because the
    // primary key of their table is grouped, which SQL Server and Oracle reject): this method is the explicit way to
    // group by every non-aggregated column of the select on every database
    groupByNonAggregatedColumns(): SelectQueryBuilder {
        const result = this[impl].derive()
        const groupBy = this[impl].groupBy.slice()
        let groupByColumnNames = this[impl].groupByColumnNames
        // Every column of the select that is not an aggregate and refers to a table or view (a constant needs no
        // grouping), referred to as a column of the select like groupBy('<name>'). A column that mixes an aggregate
        // with columns outside it (`company_id + count(id)`) groups those columns, as the database requires
        const columns: FlatQueryColumns = {}
        flattenQueryColumns(this[impl].columns, columns, '')
        let tablesOfTheQuery: Set<AnyTableOrView> | undefined
        for (const property in columns) {
            const valueSource = columns[property]!
            if (hasAggregationIn(valueSource, this[impl].sqlBuilder.discoveryOfThisQueryOnly)) {
                if (!tablesOfTheQuery) {
                    tablesOfTheQuery = new Set(this[impl].tablesOrViews)
                    const joins = this[impl].joins
                    for (let i = 0, length = joins.length; i < length; i++) {
                        tablesOfTheQuery.add(joins[i]!.tableOrView)
                    }
                }
                const columnsOutsideAggregates = new Set<DBColumn>()
                registerRequiredColumnOf(valueSource, this[impl].sqlBuilder.discoveryOutsideAggregates, columnsOutsideAggregates, tablesOfTheQuery)
                for (const column of columnsOutsideAggregates) {
                    if (!groupBy.includes(column)) {
                        groupBy.push(column)
                    }
                }
                continue
            }
            if (hasAggregationIn(valueSource, this[impl].sqlBuilder.discovery)) {
                continue // a subquery that aggregates its own rows
            }
            const tablesOrViews = new Set<AnyTableOrView>()
            registerTableOrViewOf(valueSource, this[impl].sqlBuilder.discovery, tablesOrViews)
            if (tablesOrViews.size <= 0) {
                continue
            }
            if (!groupBy.includes(valueSource)) {
                groupBy.push(valueSource)
            }
            if (groupByColumnNames === undefined || groupByColumnNames === this[impl].groupByColumnNames) {
                groupByColumnNames = new Set(groupByColumnNames)
            }
            groupByColumnNames.add(valueSource)
        }
        result.groupBy = groupBy
        result.groupByColumnNames = groupByColumnNames
        return new SelectQueryBuilderOf(result)
    }
    startWith(condition: LogicalOperand): SelectQueryBuilder {
        const result = this[impl].derive()
        result.startWith = andConditionNode(undefined, condition)
        return new SelectQueryBuilderOf(result)
    }
    connectBy(condition: (prior: (column: AnyValueSource) => any) => ValueSourceLike<any, BooleanType, any>): SelectQueryBuilder {
        const result = this[impl].derive()
        result.connectBy = andConditionNode(undefined, condition(priorOf))
        return new SelectQueryBuilderOf(result)
    }
    connectByNoCycle(condition: (prior: (column: AnyValueSource) => any) => ValueSourceLike<any, BooleanType, any>): SelectQueryBuilder {
        const result = this[impl].derive()
        result.connectBy = andConditionNode(undefined, condition(priorOf))
        result.connectByNoCycle = true
        return new SelectQueryBuilderOf(result)
    }

    recursiveUnion(fn: (view: any) => CompoundableSelectLike<any, any, any>): SelectQueryBuilder {
        return new SelectQueryBuilderOf(this[impl].recursive(fn, false, false))
    }
    recursiveUnionAll(fn: (view: any) => CompoundableSelectLike<any, any, any>): SelectQueryBuilder {
        return new SelectQueryBuilderOf(this[impl].recursive(fn, false, true))
    }
    recursiveUnionOn(fn: (view: any) => ValueSourceLike<any, BooleanType, any>): SelectQueryBuilder {
        return new SelectQueryBuilderOf(this[impl].recursive(fn, true, false))
    }
    recursiveUnionAllOn(fn: (view: any) => ValueSourceLike<any, BooleanType, any>): SelectQueryBuilder {
        return new SelectQueryBuilderOf(this[impl].recursive(fn, true, true))
    }

    override forUseInQueryAs(as: string): WithViewImpl {
        if (!this[impl].recursiveAnchor) {
            return super.forUseInQueryAs(as)
        }
        const { internalView: recursiveInternalView, view: recursiveView, outer: outerSelect } = this[impl].buildRecursive()
        const outerCustomization = outerSelect.customization
        // The outer-select SQL hooks and the ORDER BY / LIMIT / OFFSET belong to the outer `select ... from <cte>`,
        // which only exists when the recursive query is executed directly. Consumed as a CTE that outer projection is
        // discarded — the consuming query supplies it — so re-home the hooks that have a place on the compound
        // anchor∪recursive CTE body: `beforeQuery` / `afterQuery` bracket the union, mirroring the non-recursive CTE
        // path. The projection-only hooks `afterSelectKeyword` / `beforeColumns` / `customWindow` customize a plain
        // SELECT clause the compound body does not have, so they are dropped here — but when ORDER BY / LIMIT / OFFSET
        // force a wrapping `<as> as (select ... from <recursive-member> order by ...)`, that wrapping select IS a plain
        // SELECT carrying the projection, so they are re-homed onto it in the ordering branch below (they still apply
        // when the query is executed directly). This is an explicit allow-list on purpose: it keeps any current or
        // future projection-only hook from silently landing on a body that cannot emit it. See
        // docs/queries/sql-fragments.md § Customizing a select.
        if (outerCustomization) {
            const cteBody = recursiveView[impl].selectData
            const cteBodyCustomization: SelectCustomization<any> = { ...cteBody.customization }
            if (outerCustomization.beforeQuery !== undefined) {
                cteBodyCustomization.beforeQuery = outerCustomization.beforeQuery
            }
            if (outerCustomization.afterQuery !== undefined) {
                cteBodyCustomization.afterQuery = outerCustomization.afterQuery
            }
            cteBody.customization = cteBodyCustomization
        }
        // The ORDER BY / LIMIT / OFFSET and the ORDER BY hooks (`beforeOrderByItems` / `afterOrderByItems`) order and
        // page the recursive RESULT, not the consuming query — they belong to `as`. They cannot fold into the
        // recursive term (`... union all ... order by ... limit ...` is rejected by every engine), so when present
        // expose the result through a wrapping CTE `<as> as (select ... from <recursive-member> order by ... limit ...
        // offset ...)`, keeping the recursive member under its generated name. `outerSelect` already IS that
        // `select ... from <recursive-member>` carrying the ordering/paging; keep the ORDER BY hooks and the
        // projection-only hooks (`afterSelectKeyword` / `beforeColumns` / `customWindow`) on it — the wrapping select
        // is a plain SELECT that can emit them — and drop the rest (`beforeQuery` / `afterQuery` went to the CTE body),
        // then use it as the wrapping CTE body.
        const outerHasOrderingOrPaging =
            !!outerSelect.orderBy ||
            outerSelect.limit !== undefined ||
            outerSelect.offset !== undefined ||
            !!outerSelect.orderingSiblingsOnly ||
            (!!outerCustomization && (outerCustomization.beforeOrderByItems !== undefined || outerCustomization.afterOrderByItems !== undefined))
        if (outerHasOrderingOrPaging) {
            let wrapCustomization: SelectCustomization<any> | undefined
            if (outerCustomization) {
                wrapCustomization = {}
                if (outerCustomization.afterSelectKeyword !== undefined) {
                    wrapCustomization.afterSelectKeyword = outerCustomization.afterSelectKeyword
                }
                if (outerCustomization.beforeColumns !== undefined) {
                    wrapCustomization.beforeColumns = outerCustomization.beforeColumns
                }
                if (outerCustomization.customWindow !== undefined) {
                    wrapCustomization.customWindow = outerCustomization.customWindow
                }
                if (outerCustomization.beforeOrderByItems !== undefined) {
                    wrapCustomization.beforeOrderByItems = outerCustomization.beforeOrderByItems
                }
                if (outerCustomization.afterOrderByItems !== undefined) {
                    wrapCustomization.afterOrderByItems = outerCustomization.afterOrderByItems
                }
            }
            outerSelect.customization = wrapCustomization
            return new WithViewImpl(this[impl].sqlBuilder, as, outerSelect)
        }
        // No outer ordering / paging: the recursive member IS the CTE `as`. Its views are finished now that the select
        // has its name, which the recursive member, built before, uses too
        const recursiveViewImpl = recursiveView[impl]
        recursiveViewImpl.name = as
        recursiveViewImpl.generatedName = false
        const recursiveInternalViewImpl = recursiveInternalView[impl]
        recursiveInternalViewImpl.name = as
        recursiveInternalViewImpl.generatedName = false
        return recursiveView
    }
}

export const SelectQueryBuilderOf = facadeConstructorOf<PlainSelectData, SelectQueryBuilder>(SelectQueryBuilder)

/** The data of a compound select */
export class CompoundSelectData extends AbstractSelectData {
    get type(): 'compound' {
        return 'compound'
    }
    firstQuery: SelectData
    compoundOperator: CompoundOperator
    secondQuery: SelectData

    constructor(sqlBuilder: SqlBuilder, firstQuery: SelectData, compoundOperator: CompoundOperator, secondQuery: SelectData) {
        super(sqlBuilder)
        this.firstQuery = firstQuery
        this.compoundOperator = compoundOperator
        this.secondQuery = secondQuery
        this.oneColumn = firstQuery.oneColumn

        if (firstQuery.subSelectUsing && secondQuery.subSelectUsing) {
            const subSelectUsing: Array<AnyTableOrView> = []
            const firstSubSelectUsing = firstQuery.subSelectUsing
            for (let i = 0, length = firstSubSelectUsing.length; i < length; i++) {
                const value = firstSubSelectUsing[i]!
                if (!subSelectUsing.includes(value)) {
                    subSelectUsing.push(value)
                }
            }
            const secondSubSelectUsing = secondQuery.subSelectUsing
            for (let i = 0, length = secondSubSelectUsing.length; i < length; i++) {
                const value = secondSubSelectUsing[i]!
                if (!subSelectUsing.includes(value)) {
                    subSelectUsing.push(value)
                }
            }
            this.subSelectUsing = subSelectUsing
        } else {
            this.subSelectUsing = firstQuery.subSelectUsing || secondQuery.subSelectUsing
            if (this.subSelectUsing) {
                this.subSelectUsing = this.subSelectUsing.concat()
            }
        }

        createColumnsFrom(this.sqlBuilder.discovery, firstQuery.columns, this.columns, (compoundColumnsSource ??= new View('')), false)
    }

    override derive(): this {
        return new CompoundSelectData.Copy(this) as this
    }

    /** The copy constructor of `derive`: see "A query is immutable" in the README of this folder */
    private static readonly Copy = function CompoundSelectDataCopy(this: CompoundSelectData, source: CompoundSelectData) {
        this.sqlBuilder = source.sqlBuilder
        this.columns = source.columns
        this.projectOptionalValuesAsNullable = source.projectOptionalValuesAsNullable
        this.query = ''
        this.params = noParamsWritten
        this.queryContext = undefined
        this.withsGenerated = false
        this.orderBy = source.orderBy
        this.orderingSiblingsOnly = source.orderingSiblingsOnly
        this.limit = source.limit
        this.offset = source.offset
        this.withs = []
        this.customization = source.customization
        this.oneColumn = source.oneColumn
        this.requiredResult = source.requiredResult
        this.subSelectUsing = source.subSelectUsing
        this.asInlineAggregatedArrayValue = source.asInlineAggregatedArrayValue
        this.firstQuery = source.firstQuery
        this.compoundOperator = source.compoundOperator
        this.secondQuery = source.secondQuery
    } as unknown as QueryCopyConstructor<CompoundSelectData>
    static {
        CompoundSelectData.Copy.prototype = CompoundSelectData.prototype
    }

    override registerRequiredColumnInSelect(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        registerRequiredColumnOf(this.firstQuery, discovery, requiredColumns, onlyForTablesOrViews)
        registerRequiredColumnOf(this.secondQuery, discovery, requiredColumns, onlyForTablesOrViews)
    }

    override buildSelectCount(countAll: AnyValueSource, context: SqlBuildContext): string {
        this.asSelectData()
        const data = this.derive()
        data.withs = this.withs
        data.withsGenerated = true
        this.dropPaginationForCount(data)

        const withView = new WithViewImpl(this.sqlBuilder, 'result_for_count', data)
        const withs: Array<AnyTableOrView> = []
        withView[impl].addWiths(this.sqlBuilder.discovery, withs)

        const selectCountData = new PlainSelectData(this.sqlBuilder, [withView], false)
        selectCountData.columns = { '': countAll }
        selectCountData.oneColumn = true
        selectCountData.withs = withs
        selectCountData.withsGenerated = true
        selectCountData.subSelectUsing = this.subSelectUsing
        return this.sqlBuilder.buildSelect(selectCountData, context)
    }
    override asSelectData(): SelectData & AbstractSelectData {
        if (!this.withsGenerated) {
            this.withsGenerated = true
            this.generateWiths(this.sqlBuilder.discovery, this.withs)
        }
        return this
    }
    generateWiths(discovery: Discovery, withs: Array<AnyTableOrView>): void {
        const firstQueryWiths = this.firstQuery.withs
        for (let i = 0, length = firstQueryWiths.length; i < length; i++) {
            addWithsOf(firstQueryWiths[i], discovery, withs)
        }
        const secondQueryWiths = this.secondQuery.withs
        for (let i = 0, length = secondQueryWiths.length; i < length; i++) {
            addWithsOf(secondQueryWiths[i], discovery, withs)
        }
        const orderBy = this.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                addWithsOf(orderBy[i]!.expression, discovery, withs)
            }
        }
        addWithsOf(this.limit, discovery, withs)
        addWithsOf(this.offset, discovery, withs)
        const customization = this.customization
        if (customization) {
            addWithsOf(customization.beforeWithQuery, discovery, withs)
            addWithsOf(customization.beforeQuery, discovery, withs)
            addWithsOf(customization.afterSelectKeyword, discovery, withs)
            addWithsOf(customization.beforeColumns, discovery, withs)
            addWithsOf(customization.customWindow, discovery, withs)
            addWithsOf(customization.beforeOrderByItems, discovery, withs)
            addWithsOf(customization.afterOrderByItems, discovery, withs)
            addWithsOf(customization.afterQuery, discovery, withs)
            addWithsOf(customization.afterWithQuery, discovery, withs)
        }
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return super.getOldValues(discovery) || oldValuesOf(this.firstQuery, discovery) || oldValuesOf(this.secondQuery, discovery)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return super.getValuesForInsert(discovery) || valuesForInsertOf(this.firstQuery, discovery) || valuesForInsertOf(this.secondQuery, discovery)
    }
    isAllowed(discovery: Discovery): boolean {
        let result: boolean
        const subSelectUsing = this.subSelectUsing
        if (subSelectUsing) {
            for (let i = 0, length = subSelectUsing.length; i < length; i++) {
                result = tableOrViewImplOf(subSelectUsing[i]!).isAllowed(discovery)
                if (!result) {
                    return false
                }
            }
        }
        result = isAllowedIn(this.firstQuery, discovery)
        if (!result) {
            return false
        }
        result = isAllowedIn(this.secondQuery, discovery)
        if (!result) {
            return false
        }
        const orderBy = this.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const entry = orderBy[i]!
                if (typeof entry.expression !== 'string') {
                    result = isAllowedIn(entry.expression, discovery)
                    if (!result) {
                        return false
                    }
                }
            }
        }
        result = isAllowedIn(this.limit, discovery)
        if (!result) {
            return false
        }
        result = isAllowedIn(this.offset, discovery)
        if (!result) {
            return false
        }
        if (this.customization) {
            result = isAllowedIn(this.customization.beforeWithQuery, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.beforeQuery, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.afterSelectKeyword, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.beforeColumns, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.customWindow, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.beforeOrderByItems, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.afterOrderByItems, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.afterQuery, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.afterWithQuery, discovery)
            if (!result) {
                return false
            }
        }

        return true
    }
    hasAggregation(discovery: Discovery): boolean {
        if (discovery.thisQueryOnly) {
            return false // a select used inside another one aggregates its own rows
        }
        if (hasAggregationIn(this.firstQuery, discovery) || hasAggregationIn(this.secondQuery, discovery)) {
            return true
        }
        const orderBy = this.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const entry = orderBy[i]!
                if (typeof entry.expression !== 'string' && hasAggregationIn(entry.expression, discovery)) {
                    return true
                }
            }
        }
        if (hasAggregationIn(this.limit, discovery) || hasAggregationIn(this.offset, discovery)) {
            return true
        }
        const c = this.customization
        if (c) {
            if (hasAggregationIn(c.beforeWithQuery, discovery)) {
                return true
            }
            if (hasAggregationIn(c.beforeQuery, discovery)) {
                return true
            }
            if (hasAggregationIn(c.afterSelectKeyword, discovery)) {
                return true
            }
            if (hasAggregationIn(c.beforeColumns, discovery)) {
                return true
            }
            if (hasAggregationIn(c.customWindow, discovery)) {
                return true
            }
            if (hasAggregationIn(c.beforeOrderByItems, discovery)) {
                return true
            }
            if (hasAggregationIn(c.afterOrderByItems, discovery)) {
                return true
            }
            if (hasAggregationIn(c.afterQuery, discovery)) {
                return true
            }
            if (hasAggregationIn(c.afterWithQuery, discovery)) {
                return true
            }
        }
        return false
    }
}

/** A compound select: it serves every state of `CompoundSelectExpression` but what only a plain select has */
export class CompoundSelectQueryBuilder extends AbstractSelect<CompoundSelectData> {
    protected facadeOf(data: CompoundSelectData): CompoundSelectQueryBuilder {
        return new CompoundSelectQueryBuilderOf(data)
    }
}

const CompoundSelectQueryBuilderOf = facadeConstructorOf<CompoundSelectData, CompoundSelectQueryBuilder>(CompoundSelectQueryBuilder)

/** The usable property of the object with the given name in lower case; with several, the last one */
function usablePropertyInLowerCase(object: object, nameInLowerCase: string): string | undefined {
    let result: string | undefined
    for (const property in object) {
        if (isUsableValue(propertyOf(object, property), object) && property.toLowerCase() === nameInLowerCase) {
            result = property
        }
    }
    return result
}
