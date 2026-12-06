import { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, JoinData, SelectData, CompoundOperator, QueryColumns, OrderByEntry, FlatQueryColumns } from '../sqlBuilders/SqlBuilder.js'
import { flattenQueryColumns, getQueryColumn, hasAggregationQueryColumns, isAllowedQueryColumns, isUsableValue, registerRequiredColumnOfColumns, registerTableOrViewOfColumns, registerTableOrViewWithOfColumns } from '../tables/queryColumns.js'
import type { SelectExpression, SelectColumns, OrderByMode, ICompoundableSelect, SelectCustomization, CompoundSelectExpression, SubSelectExpression, ConnectByExpression } from '../expressions/select.js'
import type { AnyTableOrView, ForUseInLeftJoin, IWithView } from '../tables/ITableOrView.js'
import { TsSqlQueryExecutionError, QueryExecutionSource, TsSqlProcessingError } from '../errors/TsSqlError.js'
import { __newAggregateFunctions0ValueSource } from '../nodes/aggregateFunctions.js'
import { __newAggregateSelectValueSource } from '../nodes/aggregatedArrays.js'
import { __newInlineSelectValueSource } from '../nodes/inlineSelect.js'
import { __priorOf } from '../nodes/operations.js'
import { createColumnsFrom, projectedColumnClassOf } from '../tables/columnsFrom.js'
import { AggregatedArrayProjectableAsNullableType } from '../typeSystem/aggregatedArrays.js'
import { __registeredDataType } from '../typeSystem/dataTypeRegistry.js'
import { __asNodeValueSource } from '../nodes/NodeStrategy.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { columnsType, resultType, type, compoundableColumns, missingGroupBy, recursivePartShape, source, from, using } from '../vocabulary/symbols.js'
import { WithViewImpl } from '../tables/WithViewImpl.js'
import { View } from '../tables/View.js'
import { AbstractQueryBuilder, type QueryCopyConstructor, __setQueryMetadata, __resultColumnsOf, facadeConstructorOf, executeManyRows, executeOneRow, rejectExecution, transformValueFromDB } from './AbstractQueryBuilder.js'
import { SelectQueryData } from '../nodes/QueryData.js'
import type { DBColumn } from '../tables/Column.js'
import type { AnyValueSource, IExecutableSelectQuery } from '../typeSystem/valueSource.js'
import type { ILogicalValueSource, IValueSource } from '../typeSystem/base.js'
import { type AlwaysIfValueSource, type BooleanType, asAlwaysIfValueSource } from '../typeSystem/logical.js'
import { type NumberType, IntType } from '../typeSystem/number.js'
import { __adaptedTypeClassOf } from '../nodes/adaptedTypeClass.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { type HasImpl, impl } from '../nodes/impl.js'
import { __addJoin, __addOnToLastJoin, __joinsAreAllowed, __joinsHaveAggregation } from './joins.js'
import { type Discovery, __getOldValues, __getValuesForInsert, __hasAggregation, __isAllowed, __registerRequiredColumn, __registerTableOrView, __addWiths } from '../nodes/queryPart.js'
import { __newSelectColumnReference } from '../nodes/selectColumnReference.js'

/** The data of a select and of a compound select */
export abstract class AbstractSelectData extends SelectQueryData {
    override columns: QueryColumns = {}
    orderBy?: OrderByEntry[] | undefined
    orderingSiblingsOnly?: boolean | undefined // Oracle
    limit?: number | IValueSource<any, NumberType, any> | undefined
    offset?: number | IValueSource<any, NumberType, any> | undefined
    withs: Array<IWithView<any>> = []
    customization?: SelectCustomization<any> | undefined

    oneColumn = false
    requiredResult?: boolean | undefined


    subSelectUsing?: AnyTableOrView[] | undefined

    asInlineAggregatedArrayValue?: boolean | undefined

    constructor(sqlBuilder: SqlBuilder) {
        super(sqlBuilder)
    }

    buildQuery(): string {
        if (this.query) {
            return this.query
        }
        this.query = this.sqlBuilder._buildSelect(this.asSelectData(), new SqlBuildContext(this.params = []))
        return this.query
    }
    executeSelectOneRow(source: QueryExecutionSource, required: boolean): Promise<any> {
        try {
            this.buildQuery()
            const executionParams = __setQueryMetadata(source, this.params!, this.sqlBuilder, __resultColumnsOf(this.columns, this.sqlBuilder), this.customization)
            return executeOneRow(this, source, executionParams, this.oneColumn, 'selectOneColumnOneRow', 'selectOneRow', required)
        } catch (e) {
            return rejectExecution(this, source, e)
        }
    }
    executeSelectMany(source: QueryExecutionSource): Promise<any> {
        try {
            this.buildQuery()
            const executionParams = __setQueryMetadata(source, this.params!, this.sqlBuilder, __resultColumnsOf(this.columns, this.sqlBuilder), this.customization)
            return executeManyRows(this, source, executionParams, this.oneColumn, 'selectOneColumnManyRows', 'selectManyRows')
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
            const countCustomization = {...customization}
            delete countCustomization.beforeOrderByItems
            delete countCustomization.afterOrderByItems
            data.customization = countCustomization
        }
    }

    executeSelectCount(source: QueryExecutionSource): Promise<any> {
        let query = ''
        try {
            const countAll = __newAggregateFunctions0ValueSource('_countAll', __adaptedTypeClassOf(IntType, undefined), 'required')
            const params: any[] = []
            query = this.buildSelectCount(countAll, new SqlBuildContext(params))
            const executionParams = __setQueryMetadata(source, params, this.sqlBuilder, __resultColumnsOf({ '': countAll }, this.sqlBuilder), this.customization, true)
            return this.sqlBuilder._queryRunner.executeQuery('selectOneColumnOneRow', query, executionParams).then((value) => {
                return transformValueFromDB(this, countAll, value, 'resultColumn', '', undefined, undefined, true)
            }).catch((e) => {
                throw new TsSqlQueryExecutionError(source, this.sqlBuilder._queryRunner.getErrorReason(e), e)
            })
        } catch (e) {
            return rejectExecution(this, source, e, query)
        }
    }

    isValue<T>(value: T): value is NonNullable<T> {
        return this.sqlBuilder._isValue(value)
    }

    getColumnFromColumnsObject(prop: string): AnyValueSource | undefined {
        return getQueryColumn(this.columns, prop)
    }

    getColumnNameFromColumnsObjectLowerCase(prop: string| number | symbol): string | undefined {
        const columns = this.columns
        const propName = (prop as string).toLowerCase()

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
            valueSource = (valueSource as QueryColumns)[realProp]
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
    addOrderBy(column: any, mode?: OrderByMode) {
        this.orderBy!.push({expression: column, order: mode || null})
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
            throw new TsSqlProcessingError({ reason: 'ORDER_BY_COLUMN_NOT_IN_SELECT', column }, 'The column "' + column + '" is not part of the select clause')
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
            throw new TsSqlProcessingError({ reason: 'INVALID_ORDER_BY_ORDERING', column, ordering }, 'Unknown ordering clause "' + ordering + '" in the order by related to the column "' + column + '"')
        }
    }

    /** The data of the compound select of this one with another: the select of the user, or the recursive part of a recursive select */
    compound(compoundOperator: CompoundOperator, select: ICompoundableSelect<any, any, any> | AbstractSelectData): CompoundSelectData {
        const other = select instanceof AbstractSelectData ? select : (select as unknown as HasImpl<AbstractSelectData>)[impl]
        const result = new CompoundSelectData(this.sqlBuilder, this.asSelectData(), compoundOperator, other.asSelectData())
        result.projectOptionalValuesAsNullable = this.projectOptionalValuesAsNullable
        return result
    }

    override addWiths(discovery: Discovery, withs: Array<IWithView<any>>): void {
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
        __registerRequiredColumn(this.orderBy, discovery, requiredColumns, newOnly)
        __registerRequiredColumn(this.limit, discovery, requiredColumns, newOnly)
        __registerRequiredColumn(this.offset, discovery, requiredColumns, newOnly)

        const customization = this.customization
        if (customization) {
            __registerRequiredColumn(customization.beforeWithQuery, discovery, requiredColumns, newOnly)
            __registerRequiredColumn(customization.beforeQuery, discovery, requiredColumns, newOnly)
            __registerRequiredColumn(customization.afterSelectKeyword, discovery, requiredColumns, newOnly)
            __registerRequiredColumn(customization.beforeColumns, discovery, requiredColumns, newOnly)
            __registerRequiredColumn(customization.customWindow, discovery, requiredColumns, newOnly)
            __registerRequiredColumn(customization.beforeOrderByItems, discovery, requiredColumns, newOnly)
            __registerRequiredColumn(customization.afterOrderByItems, discovery, requiredColumns, newOnly)
            __registerRequiredColumn(customization.afterQuery, discovery, requiredColumns, newOnly)
            __registerRequiredColumn(customization.afterWithQuery, discovery, requiredColumns, newOnly)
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
        return sqlBuilder._buildInlineSelect(this.asSelectData(), context)
    }
}

abstract class AbstractSelect<DATA extends AbstractSelectData = AbstractSelectData> extends AbstractQueryBuilder<DATA> implements IExecutableSelectQuery<any, any, any> {
    declare [source]: any
    declare [from]: any
    declare [using]: any
    declare [type]: any
    declare [compoundableColumns]: any
    declare [missingGroupBy]: any
    declare [recursivePartShape]: any

    declare [resultType]: any
    declare [columnsType]: any
    query(): string {
        return this[impl].buildQuery()
    }
    params(): any[] {
        const data = this[impl]
        if (!data.query) {
            data.buildQuery()
        }
        return data.params!
    }

    executeSelectNoneOrOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        return this[impl].executeSelectOneRow(source, false)
    }
    executeSelectOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        return this[impl].executeSelectOneRow(source, true)
    }
    executeSelectMany(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        return this[impl].executeSelectMany(source)
    }
    executeSelectPage(extras?: any) {
        const source = new QueryExecutionSource('Query executed at')

        if (extras && (extras.count !== undefined && extras.count !== null)) {
            if (extras.data) {
                return this[impl].sqlBuilder._queryRunner.createResolvedPromise({...extras, data: extras.data, count: extras.count})
            }
            return this[impl].executeSelectMany(source).then((data) => {
                return {...extras, data, count: extras.count}
            })
        }
        if (extras && extras.data) {
            return this[impl].executeSelectCount(source).then((count) => {
                return {...extras, data: extras.data, count}
            })
        }

        const getDataFn = () => {
            return this[impl].executeSelectMany(source)
        }

        const getCountFn = () => {
            return this[impl].executeSelectCount(source)
        }

        return this[impl].sqlBuilder._queryRunner.executeCombined(getDataFn, getCountFn).then(([data, count]) => {
            return {...extras, data, count}
        })
    }

    orderBy(column: any, mode?: OrderByMode): any {
        if (typeof column === 'string' && !this[impl].getColumnFromColumnsObject(column)) {
            throw new TsSqlProcessingError({ reason: 'ORDER_BY_COLUMN_NOT_IN_SELECT', column }, 'The column "' + column + '" is not part of the select clause')
        }
        const result = this[impl].derive()
        result.orderBy = this[impl].orderBy ? this[impl].orderBy.slice() : []
        result.addOrderBy(column, mode)
        return this.facadeOf(result)
    }
    orderByFromString(orderBy: string): any {
        const result = this[impl].derive()
        result.orderBy = this[impl].orderBy ? this[impl].orderBy.slice() : []
        const split = orderBy.trim().toLowerCase().replace(/\s+/g, ' ').split(/\s*,\s*/)
        for (let i = 0, length = split.length; i < length; i++) {
            result.addOrderByClauseFromString(split[i]!)
        }
        return this.facadeOf(result)
    }
    orderByFromStringIfValue(orderBy: string | null | undefined): any {
        if (this[impl].isValue(orderBy)) {
            return this.orderByFromString(orderBy)
        } else {
            return this.facadeOf(this[impl].derive())
        }
    }
    orderingSiblingsOnly(): any {
        const result = this[impl].derive()
        result.orderingSiblingsOnly = true
        return this.facadeOf(result)
    }
    limit(limit: number | IValueSource<any, NumberType, any>): any {
        const result = this[impl].derive()
        result.limit = limit
        return this.facadeOf(result)
    }
    limitIfValue(limit: number | null | undefined): any {
        if (this[impl].isValue(limit)) {
            return this.limit(limit)
        } else {
            return this.facadeOf(this[impl].derive())
        }
    }
    offset(offset: number | IValueSource<any, NumberType, any>): any {
        const result = this[impl].derive()
        result.offset = offset
        return this.facadeOf(result)
    }
    offsetIfValue(offset: number | null | undefined): any {
        if (this[impl].isValue(offset)) {
            return this.offset(offset)
        } else {
            return this.facadeOf(this[impl].derive())
        }
    }

    union(select: ICompoundableSelect<any, any, any>): any {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('union', select))
    }
    unionAll(select: ICompoundableSelect<any, any, any>): any {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('unionAll', select))
    }
    intersect(select: ICompoundableSelect<any, any, any>): any {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('intersect', select))
    }
    intersectAll(select: ICompoundableSelect<any, any, any>): any {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('intersectAll', select))
    }
    except(select: ICompoundableSelect<any, any, any>): any {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('except', select))
    }
    exceptAll(select: ICompoundableSelect<any, any, any>): any {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('exceptAll', select))
    }
    minus(select: ICompoundableSelect<any, any, any>): any {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('minus', select))
    }
    minusAll(select: ICompoundableSelect<any, any, any>): any {
        return new CompoundSelectQueryBuilderOf(this[impl].compound('minusAll', select))
    }

    forUseInQueryAs(as: string): any {
        return new WithViewImpl(this[impl].sqlBuilder, as, this[impl].asSelectData())
    }

    forUseAsInlineQueryValue(): any {
        const selectData = this[impl].asSelectData()
        // The data type of its one column (any other select is rejected when it is built)
        const result = selectData.oneColumn ? selectData.columns['result'] : undefined
        const nodeResult = result && isValueSource(result) ? __asNodeValueSource(result) : undefined
        return __newInlineSelectValueSource(selectData, !!this[impl].requiredResult, nodeResult ? projectedColumnClassOf(nodeResult) : __registeredDataType('boolean'))
    }

    forUseAsInlineAggregatedArrayValue(): any {
        const selectData = this[impl].asSelectData().derive()
        selectData.asInlineAggregatedArrayValue = true
        let aggregatedArrayColumns
        if (this[impl].oneColumn) {
            aggregatedArrayColumns = this[impl].columns['result']!
        } else {
            aggregatedArrayColumns = this[impl].columns
        }
        const result = __newAggregateSelectValueSource(AggregatedArrayProjectableAsNullableType, selectData.asSelectData(), aggregatedArrayColumns, 'ResultObject', 'required')
        if (this[impl].projectOptionalValuesAsNullable) {
            return result.projectingOptionalValuesAsNullable()
        } else {
            return result
        }
    }

    customizeQuery(customization: SelectCustomization<any>): any {
        const result = this[impl].derive()
        result.customization = customization
        return this.facadeOf(result)
    }
}

let lastRecursiveSelect = 0

/**
 * The source of the columns of every compound select: a view without a name that no query writes nor compares, made the
 * first time a compound select is built
 */
let compoundColumnsSource: AnyTableOrView | undefined

/** The data of a select */
export class PlainSelectData extends AbstractSelectData {
    type: 'plain' = 'plain'
    distinct: boolean
    tablesOrViews: Array<AnyTableOrView>
    joins: Array<JoinData> = []
    where?: AlwaysIfValueSource<any, any> | undefined
    startWith?: AlwaysIfValueSource<any, any> | undefined // Oracle
    connectBy?: AlwaysIfValueSource<any, any> | undefined // Oracle
    connectByNoCycle?: boolean | undefined // Oracle
    having?: AlwaysIfValueSource<any, any> | undefined
    groupBy:  Array<AnyValueSource> = []
    groupByColumnNames?: Set<AnyValueSource> | undefined
    havingColumnNames?: Set<AnyValueSource> | undefined
    requiredTablesOrViews?: Set<AnyTableOrView> | undefined

    hasOptionalJoin = false

    // See README.md, "Building the SQL" (the recursive select)
    recursiveAnchor?: PlainSelectData | undefined
    recursiveFn?: ((view: any) => any) | undefined
    recursiveOn?: boolean | undefined
    recursiveUnionAll?: boolean | undefined
    recursiveSelect?: PlainSelectData | undefined

    constructor(sqlBuilder: SqlBuilder, tables: Array<AnyTableOrView>, distinct: boolean) {
        super(sqlBuilder)
        this.tablesOrViews = tables
        this.distinct = distinct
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
        this.params = undefined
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
        this.type = source.type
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
            __registerRequiredColumn(tablesOrViews[i], discovery, requiredColumns, onlyForTablesOrViews)
        }
        const joins = this.joins
        for (let i = 0, length = joins.length; i < length; i++) {
            const join = joins[i]!
            __registerRequiredColumn(join.tableOrView, discovery, requiredColumns, onlyForTablesOrViews)
            __registerRequiredColumn(join.on, discovery, requiredColumns, onlyForTablesOrViews)
        }
        __registerRequiredColumn(this.where, discovery, requiredColumns, onlyForTablesOrViews)
        __registerRequiredColumn(this.startWith, discovery, requiredColumns, onlyForTablesOrViews)
        __registerRequiredColumn(this.connectBy, discovery, requiredColumns, onlyForTablesOrViews)
        __registerRequiredColumn(this.having, discovery, requiredColumns, onlyForTablesOrViews)
        
        const groupBy = this.groupBy
        for (let i = 0, length = groupBy.length; i < length; i++) {
            __registerRequiredColumn(groupBy[i], discovery, requiredColumns, onlyForTablesOrViews)
        }
    }

    override buildSelectCount(countAll: AnyValueSource, context: SqlBuildContext): string {
        if (this.recursiveAnchor) {
            return (this.asSelectData() as PlainSelectData).buildSelectCount(countAll, context)
        }

        if (this.distinct || this.groupBy.length > 0 || this.customization || this.connectBy || hasAggregationQueryColumns(this.columns, this.sqlBuilder.discovery)) {
            // An aggregate without group by gives one row whatever the rows of the table are, and a connect by decides
            // which rows there are: the count must be of the rows of the select, not of the table.
            this.asSelectData() // See README.md, "Building the SQL"
            const data = this.derive()
            data.withs = this.withs
            data.withsGenerated = true
            data.requiredTablesOrViews = this.requiredTablesOrViews
            this.dropPaginationForCount(data)

            const withView = new WithViewImpl(this.sqlBuilder, 'result_for_count', data)
            const withs: Array<IWithView<any>> = []
            withView[impl].addWiths(this.sqlBuilder.discovery, withs)

            const selectCountData = new PlainSelectData(this.sqlBuilder, [withView], false)
            selectCountData.columns = { '': countAll }
            selectCountData.oneColumn = true
            selectCountData.withs = withs
            selectCountData.withsGenerated = true
            selectCountData.subSelectUsing = this.subSelectUsing
            selectCountData.requiredTablesOrViews = this.requiredTablesOrViews
            return this.sqlBuilder._buildSelect(selectCountData, context)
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
        return this.sqlBuilder._buildSelect(selectCountData, context)
    }
    join(joinType: JoinData['joinType'], tableOrView: AnyTableOrView, optional: boolean): any {
        const result = __addJoin(this, joinType, tableOrView, optional)
        if (optional) {
            result.hasOptionalJoin = true
        }
        return result
    }
    createSelectColumnReferences(columns: QueryColumns): any {
        // Each column of the select, referred to as a column of the select when it is written in the having (the
        // same SQL with the same parameters, or its alias where the database requires it)
        const result: any = {}
        for (const property in columns) {
            const column = columns[property]
            if (isValueSource(column)) {
                result[property] = __newSelectColumnReference(__asNodeValueSource(column))
                if (!this.havingColumnNames) {
                    this.havingColumnNames = new Set()
                }
                this.havingColumnNames.add(column)
            } else if (column && typeof column === 'object') {
                result[property] = this.createSelectColumnReferences(column as QueryColumns)
            }
        }
        return result
    }

    /** The recursive part of recursiveUnionOn: the first part joined with the recursive view on the condition */
    static recursivePartOn(anchor: PlainSelectData, view: WithViewImpl, on: IValueSource<any, BooleanType, any>): any {
        const result = new PlainSelectData(anchor.sqlBuilder, anchor.tablesOrViews, false)
        result.columns = anchor.columns
        result.joins = anchor.joins.concat({
            joinType: 'join',
            tableOrView: view,
            on: asAlwaysIfValueSource(on)
        })
        result.subSelectUsing = anchor.subSelectUsing
        result.projectOptionalValuesAsNullable = anchor.projectOptionalValuesAsNullable
        return result
    }
    recursive(fn: (view: any) => any, on: boolean, unionAll: boolean): any {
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
    buildRecursive(): { internalView: WithViewImpl, view: WithViewImpl, outer: PlainSelectData } {
        const sqlBuilder = this.sqlBuilder
        let anchor = this.recursiveAnchor!
        if (anchor.customization) {
            anchor = anchor.derive()
            anchor.customization = undefined
        }
        const name = 'recursive_select_' + (++lastRecursiveSelect)
        const internalView = new WithViewImpl(sqlBuilder, name, anchor)
        const internalViewImpl = internalView[impl]
        internalViewImpl.generatedName = true
        internalViewImpl.ignoreWith = true
        let recursivePart
        if (this.recursiveOn) {
            recursivePart = PlainSelectData.recursivePartOn(anchor, internalView, this.recursiveFn!(internalView))
        } else {
            recursivePart = this.recursiveFn!(internalView)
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
        for (let columnName in currentColumns) {
            columns[columnName] = (view as any)[columnName]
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
            const { beforeWithQuery, afterWithQuery, queryExecutionName: _queryExecutionName, queryExecutionMetadata: _queryExecutionMetadata, ...outerCustomization } = customization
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
            __asNodeValueSource(where)[impl].registerTableOrView(this.sqlBuilder.discovery, requiredTableOrView)
        }
        const startWith = this.startWith
        if (startWith) {
            __asNodeValueSource(startWith)[impl].registerTableOrView(this.sqlBuilder.discovery, requiredTableOrView)
        }
        const connectBy = this.connectBy
        if (connectBy) {
            __asNodeValueSource(connectBy)[impl].registerTableOrView(this.sqlBuilder.discovery, requiredTableOrView)
        }
        const groupBy = this.groupBy
        for (let i = 0, length = groupBy.length; i < length; i++) {
            const value = groupBy[i]!
            __asNodeValueSource(value)[impl].registerTableOrView(this.sqlBuilder.discovery, requiredTableOrView)
        }
        const having = this.having
        if (having) {
            __asNodeValueSource(having)[impl].registerTableOrView(this.sqlBuilder.discovery, requiredTableOrView)
        }
        const orderBy = this.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const expression = orderBy[i]!.expression
                if (typeof expression !== 'string') { // A name is a column of the select, already registered
                    __registerTableOrView(expression, this.sqlBuilder.discovery, requiredTableOrView)
                }
            }
        }

        const joins = this.joins
        for (let i = 0, length = joins.length; i < length; i++) {
            const join = joins[i]!
            const on = join.on
            if (!join.optional && on) {
                __asNodeValueSource(on)[impl].registerTableOrView(this.sqlBuilder.discovery, requiredTableOrView)
            }
        }

        const customization = this.customization
        if (customization) {
            __registerTableOrView(customization.beforeWithQuery, this.sqlBuilder.discovery, requiredTableOrView)
            __registerTableOrView(customization.beforeQuery, this.sqlBuilder.discovery, requiredTableOrView)
            __registerTableOrView(customization.afterSelectKeyword, this.sqlBuilder.discovery,requiredTableOrView)
            __registerTableOrView(customization.beforeColumns, this.sqlBuilder.discovery, requiredTableOrView)
            __registerTableOrView(customization.customWindow, this.sqlBuilder.discovery, requiredTableOrView)
            __registerTableOrView(customization.beforeOrderByItems, this.sqlBuilder.discovery, requiredTableOrView)
            __registerTableOrView(customization.afterOrderByItems, this.sqlBuilder.discovery, requiredTableOrView)
            __registerTableOrView(customization.afterQuery, this.sqlBuilder.discovery, requiredTableOrView)
            __registerTableOrView(customization.afterWithQuery, this.sqlBuilder.discovery, requiredTableOrView)
        }

        let registeredCount = requiredTableOrView.size
        let updatedCount = requiredTableOrView.size

        let whileIterationCount = 0
        do {
            if (whileIterationCount > 1000) {
                throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'unable to discover optional joins' }, 'Unable to discover all optional joins, it is taking too many iterations')
            }
            registeredCount = updatedCount
            for (let i = 0, length = joins.length; i < length; i++) {
                const join = joins[i]!
                const on = join.on
                if (join.optional && on && requiredTableOrView.has(join.tableOrView)) {
                    __asNodeValueSource(on)[impl].registerTableOrView(this.sqlBuilder.discovery, requiredTableOrView)
                }
            }
            updatedCount = requiredTableOrView.size
            whileIterationCount++
        } while (registeredCount !== updatedCount)

        return requiredTableOrView
    }
    generateWiths(discovery: Discovery, withs: Array<IWithView<any>>): void {
        const tablesOrViews = this.tablesOrViews
        for (let i = 0, length = tablesOrViews.length; i < length; i++) {
            __addWiths(tablesOrViews[i], discovery, withs)
        }
        registerTableOrViewWithOfColumns(this.sqlBuilder.discovery, this.columns, withs)
        const joins = this.joins
        const requiredTablesOrViews = this.requiredTablesOrViews
        for (let i = 0, length = joins.length; i < length; i++) {
            const join = joins[i]!
            if (join.optional && !requiredTablesOrViews!.has(join.tableOrView)) {
                continue
            }
            __addWiths(join.tableOrView, discovery, withs)
            __addWiths(join.on, discovery, withs)
        }
        __addWiths(this.where, discovery, withs)
        __addWiths(this.startWith, discovery, withs)
        __addWiths(this.connectBy, discovery, withs)
        const groupBy = this.groupBy
        for (let i = 0, length = groupBy.length; i < length; i++) {
            __addWiths(groupBy[i], discovery, withs)
        }
        __addWiths(this.having, discovery, withs)
        const orderBy = this.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                __addWiths(orderBy[i]!.expression, discovery, withs)
            }
        }
        __addWiths(this.limit, discovery, withs)
        __addWiths(this.offset, discovery, withs)
        const customization = this.customization
        if (customization) {
            __addWiths(customization.beforeWithQuery, discovery, withs)
            __addWiths(customization.beforeQuery, discovery, withs)
            __addWiths(customization.afterSelectKeyword, discovery, withs)
            __addWiths(customization.beforeColumns, discovery, withs)
            __addWiths(customization.customWindow, discovery, withs)
            __addWiths(customization.beforeOrderByItems, discovery, withs)
            __addWiths(customization.afterOrderByItems, discovery, withs)
            __addWiths(customization.afterQuery, discovery, withs)
            __addWiths(customization.afterWithQuery, discovery, withs)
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
        if (!__joinsAreAllowed(this.joins, discovery)) {
            return false
        }
        if (this.where) {
            result = __asNodeValueSource(this.where)[impl].isAllowed(discovery)
            if (!result) {
                return false
            }
        }
        if (this.startWith) {
            result = __asNodeValueSource(this.startWith)[impl].isAllowed(discovery)
            if (!result) {
                return false
            }
        }
        if (this.connectBy) {
            result = __asNodeValueSource(this.connectBy)[impl].isAllowed(discovery)
            if (!result) {
                return false
            }
        }
        if (this.having) {
            result = __asNodeValueSource(this.having)[impl].isAllowed(discovery)
            if (!result) {
                return false
            }
        }
        const groupBy = this.groupBy
        if (groupBy) {
            for (let i = 0, length = groupBy.length; i < length; i++) {
                result = __asNodeValueSource(groupBy[i]!)[impl].isAllowed(discovery)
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
                    result = __isAllowed(entry.expression, discovery)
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
        result = __isAllowed(this.limit, discovery)
        if (!result) {
            return false
        }
        result = __isAllowed(this.offset, discovery)
        if (!result) {
            return false
        }
        if (this.customization) {
            result = __isAllowed(this.customization.beforeWithQuery, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.beforeQuery, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.afterSelectKeyword, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.beforeColumns, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.customWindow, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.beforeOrderByItems, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.afterOrderByItems, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.afterQuery, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.afterWithQuery, discovery)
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
        if (__joinsHaveAggregation(this.joins, discovery)) {
            return true
        }
        if (this.where && __asNodeValueSource(this.where)[impl].hasAggregation(discovery)) {
            return true
        }
        if (this.startWith && __asNodeValueSource(this.startWith)[impl].hasAggregation(discovery)) {
            return true
        }
        if (this.connectBy && __asNodeValueSource(this.connectBy)[impl].hasAggregation(discovery)) {
            return true
        }
        if (this.having && __asNodeValueSource(this.having)[impl].hasAggregation(discovery)) {
            return true
        }
        const groupBy = this.groupBy
        if (groupBy) {
            for (let i = 0, length = groupBy.length; i < length; i++) {
                if (__asNodeValueSource(groupBy[i]!)[impl].hasAggregation(discovery)) {
                    return true
                }
            }
        }
        const orderBy = this.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const entry = orderBy[i]!
                if (typeof entry.expression !== 'string' && __hasAggregation(entry.expression, discovery)) {
                    return true
                }
            }
        }
        if (this.columns && hasAggregationQueryColumns(this.columns, discovery)) {
            return true
        }
        if (__hasAggregation(this.limit, discovery) || __hasAggregation(this.offset, discovery)) {
            return true
        }
        const c = this.customization
        if (c) {
            if (__hasAggregation(c.beforeWithQuery, discovery)) { return true }
            if (__hasAggregation(c.beforeQuery, discovery)) { return true }
            if (__hasAggregation(c.afterSelectKeyword, discovery)) { return true }
            if (__hasAggregation(c.beforeColumns, discovery)) { return true }
            if (__hasAggregation(c.customWindow, discovery)) { return true }
            if (__hasAggregation(c.beforeOrderByItems, discovery)) { return true }
            if (__hasAggregation(c.afterOrderByItems, discovery)) { return true }
            if (__hasAggregation(c.afterQuery, discovery)) { return true }
            if (__hasAggregation(c.afterWithQuery, discovery)) { return true }
        }
        return false
    }
}

export class SelectQueryBuilder extends AbstractSelect<PlainSelectData> implements SelectExpression<any, any, any, any, any>, SubSelectExpression<any, any>, ConnectByExpression<any, any, any, any, any> {
    protected facadeOf(data: PlainSelectData): this {
        return new SelectQueryBuilderOf(data) as this
    }

    select(columns: SelectColumns<any>): any { // any to avoid deep errors
        const result = this[impl].derive()
        result.columns = columns as QueryColumns
        return new SelectQueryBuilderOf(result)
    }
    selectOneColumn(column: AnyValueSource): any {
        const result = this[impl].derive()
        result.oneColumn = true
        result.columns = { 'result': column }
        return new SelectQueryBuilderOf(result)
    }
    selectCountAll(): any {
        const result = this[impl].derive()
        result.requiredResult = true
        result.oneColumn = true
        result.columns = { 'result': __newAggregateFunctions0ValueSource('_countAll', __adaptedTypeClassOf(IntType, undefined), 'required') }
        return new SelectQueryBuilderOf(result)
    }
    from(table: AnyTableOrView): any {
        const result = this[impl].derive()
        result.tablesOrViews = this[impl].tablesOrViews.concat(table)
        return new SelectQueryBuilderOf(result)
    }
    join(table: AnyTableOrView): any {
        return new SelectQueryBuilderOf(this[impl].join('join', table, false))
    }
    innerJoin(table: AnyTableOrView): any {
        return new SelectQueryBuilderOf(this[impl].join('innerJoin', table, false))
    }
    leftJoin(source: ForUseInLeftJoin<any>): any {
        return new SelectQueryBuilderOf(this[impl].join('leftJoin', source as any, false))
    }
    leftOuterJoin(source: ForUseInLeftJoin<any>): any {
        return new SelectQueryBuilderOf(this[impl].join('leftOuterJoin', source as any, false))
    }
    optionalJoin(table: AnyTableOrView): any {
        return new SelectQueryBuilderOf(this[impl].join('join', table, true))
    }
    optionalInnerJoin(table: AnyTableOrView): any {
        return new SelectQueryBuilderOf(this[impl].join('innerJoin', table, true))
    }
    optionalLeftJoin(source: ForUseInLeftJoin<any>): any {
        return new SelectQueryBuilderOf(this[impl].join('leftJoin', source as any, true))
    }
    optionalLeftOuterJoin(source: ForUseInLeftJoin<any>): any {
        return new SelectQueryBuilderOf(this[impl].join('leftOuterJoin', source as any, true))
    }
    on(condition: ILogicalValueSource<any, any>): any {
        return new SelectQueryBuilderOf(__addOnToLastJoin(this[impl], condition))
    }
    where(condition: ILogicalValueSource<any, any>): any {
        const result = this[impl].derive()
        const where = asAlwaysIfValueSource(condition)
        result.where = this[impl].where ? this[impl].where.and(where) : where
        return new SelectQueryBuilderOf(result)
    }
    having(condition: ILogicalValueSource<any, any> | ((columns: any) => ILogicalValueSource<any, any>)): any {
        const result = this[impl].derive()
        if (typeof condition === 'function') {
            if (this[impl].havingColumnNames) {
                result.havingColumnNames = new Set(this[impl].havingColumnNames)
            }
            condition = condition(result.createSelectColumnReferences(this[impl].columns))
        }
        const having = asAlwaysIfValueSource(condition)
        result.having = this[impl].having ? this[impl].having.and(having) : having
        return new SelectQueryBuilderOf(result)
    }
    groupBy(...columns: Array<string | AnyValueSource>): any {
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
                    throw new TsSqlProcessingError({ reason: 'GROUP_BY_COLUMN_NOT_IN_SELECT', column }, 'The column "' + column + '" is not part of the select clause')
                }
                groupBy.push(valueSource)
                if (groupByColumnNames === this[impl].groupByColumnNames) {
                    groupByColumnNames = groupByColumnNames ? new Set(groupByColumnNames) : new Set()
                }
                groupByColumnNames!.add(valueSource)
            }
        }
        result.groupBy = groupBy
        result.groupByColumnNames = groupByColumnNames
        return new SelectQueryBuilderOf(result)
    }
    // The library never adds columns to a group by the user wrote (not even those PostgreSQL accepts because the
    // primary key of their table is grouped, which SQL Server and Oracle reject): this method is the explicit way to
    // group by every non-aggregated column of the select on every database
    groupByNonAggregatedColumns(): any {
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
            if (__hasAggregation(valueSource, this[impl].sqlBuilder.discoveryOfThisQueryOnly)) {
                if (!tablesOfTheQuery) {
                    tablesOfTheQuery = new Set(this[impl].tablesOrViews)
                    const joins = this[impl].joins
                    for (let i = 0, length = joins.length; i < length; i++) {
                        tablesOfTheQuery.add(joins[i]!.tableOrView)
                    }
                }
                const columnsOutsideAggregates = new Set<DBColumn>()
                __registerRequiredColumn(valueSource, this[impl].sqlBuilder.discoveryOutsideAggregates, columnsOutsideAggregates, tablesOfTheQuery)
                for (const column of columnsOutsideAggregates) {
                    if (!groupBy.includes(column as any)) {
                        groupBy.push(column as any)
                    }
                }
                continue
            }
            if (__hasAggregation(valueSource, this[impl].sqlBuilder.discovery)) {
                continue // a subquery that aggregates its own rows
            }
            const tablesOrViews = new Set<AnyTableOrView>()
            __registerTableOrView(valueSource, this[impl].sqlBuilder.discovery, tablesOrViews)
            if (tablesOrViews.size <= 0) {
                continue
            }
            if (!groupBy.includes(valueSource)) {
                groupBy.push(valueSource)
            }
            if (groupByColumnNames === this[impl].groupByColumnNames) {
                groupByColumnNames = groupByColumnNames ? new Set(groupByColumnNames) : new Set()
            }
            groupByColumnNames!.add(valueSource)
        }
        result.groupBy = groupBy
        result.groupByColumnNames = groupByColumnNames
        return new SelectQueryBuilderOf(result)
    }
    startWith(condition: ILogicalValueSource<any, any>): any {
        const result = this[impl].derive()
        result.startWith = asAlwaysIfValueSource(condition)
        return new SelectQueryBuilderOf(result)
    }
    connectBy(condition: (prior: (column: AnyValueSource) => any) => IValueSource<any, BooleanType, any>): any {
        const result = this[impl].derive()
        result.connectBy = asAlwaysIfValueSource(condition(__priorOf))
        return new SelectQueryBuilderOf(result)
    }
    connectByNoCycle(condition: (prior: (column: AnyValueSource) => any) => IValueSource<any, BooleanType, any>): any {
        const result = this[impl].derive()
        result.connectBy = asAlwaysIfValueSource(condition(__priorOf))
        result.connectByNoCycle = true
        return new SelectQueryBuilderOf(result)
    }

    recursiveUnion(fn: (view: any) => ICompoundableSelect<any, any, any>): any {
        return new SelectQueryBuilderOf(this[impl].recursive(fn, false, false))
    }
    recursiveUnionAll(fn: (view: any) => ICompoundableSelect<any, any, any>): any {
        return new SelectQueryBuilderOf(this[impl].recursive(fn, false, true))
    }
    recursiveUnionOn(fn: (view: any) => IValueSource<any, BooleanType, any>): any {
        return new SelectQueryBuilderOf(this[impl].recursive(fn, true, false))
    }
    recursiveUnionAllOn(fn: (view: any) => IValueSource<any, BooleanType, any>): any {
        return new SelectQueryBuilderOf(this[impl].recursive(fn, true, true))
    }

    override forUseInQueryAs(as: string): any {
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
            !!outerSelect.orderBy
            || outerSelect.limit !== undefined
            || outerSelect.offset !== undefined
            || !!outerSelect.orderingSiblingsOnly
            || (!!outerCustomization && (outerCustomization.beforeOrderByItems !== undefined || outerCustomization.afterOrderByItems !== undefined))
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
    type: 'compound' = 'compound'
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

        createColumnsFrom(this.sqlBuilder.discovery, firstQuery.columns, this.columns, compoundColumnsSource ??= new View(''), false)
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
        this.params = undefined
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
        this.type = source.type
        this.firstQuery = source.firstQuery
        this.compoundOperator = source.compoundOperator
        this.secondQuery = source.secondQuery
    } as unknown as QueryCopyConstructor<CompoundSelectData>
    static {
        CompoundSelectData.Copy.prototype = CompoundSelectData.prototype
    }

    override registerRequiredColumnInSelect(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        __registerRequiredColumn(this.firstQuery, discovery, requiredColumns, onlyForTablesOrViews)
        __registerRequiredColumn(this.secondQuery, discovery, requiredColumns, onlyForTablesOrViews)
    }

    override buildSelectCount(countAll: AnyValueSource, context: SqlBuildContext): string {
        this.asSelectData()
        const data = this.derive()
        data.withs = this.withs
        data.withsGenerated = true
        this.dropPaginationForCount(data)

        const withView = new WithViewImpl(this.sqlBuilder, 'result_for_count', data)
        const withs: Array<IWithView<any>> = []
        withView[impl].addWiths(this.sqlBuilder.discovery, withs)

        const selectCountData = new PlainSelectData(this.sqlBuilder, [withView], false)
        selectCountData.columns = { '': countAll }
        selectCountData.oneColumn = true
        selectCountData.withs = withs
        selectCountData.withsGenerated = true
        selectCountData.subSelectUsing = this.subSelectUsing
        return this.sqlBuilder._buildSelect(selectCountData, context)
    }
    override asSelectData(): SelectData & AbstractSelectData {
        if (!this.withsGenerated) {
            this.withsGenerated = true
            this.generateWiths(this.sqlBuilder.discovery, this.withs)
        }
        return this
    }
    generateWiths(discovery: Discovery, withs: Array<IWithView<any>>): void {
        const firstQueryWiths = this.firstQuery.withs
        for (let i = 0, length = firstQueryWiths.length; i < length; i++) {
            __addWiths(firstQueryWiths[i], discovery, withs)
        }
        const secondQueryWiths = this.secondQuery.withs
        for (let i = 0, length = secondQueryWiths.length; i < length; i++) {
            __addWiths(secondQueryWiths[i], discovery, withs)
        }
        const orderBy = this.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                __addWiths(orderBy[i]!.expression, discovery, withs)
            }
        }
        __addWiths(this.limit, discovery, withs)
        __addWiths(this.offset, discovery, withs)
        const customization = this.customization
        if (customization) {
            __addWiths(customization.beforeWithQuery, discovery, withs)
            __addWiths(customization.beforeQuery, discovery, withs)
            __addWiths(customization.afterSelectKeyword, discovery, withs)
            __addWiths(customization.beforeColumns, discovery, withs)
            __addWiths(customization.customWindow, discovery, withs)
            __addWiths(customization.beforeOrderByItems, discovery, withs)
            __addWiths(customization.afterOrderByItems, discovery, withs)
            __addWiths(customization.afterQuery, discovery, withs)
            __addWiths(customization.afterWithQuery, discovery, withs)
        }
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return super.getOldValues(discovery) || __getOldValues(this.firstQuery, discovery) || __getOldValues(this.secondQuery, discovery)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return super.getValuesForInsert(discovery) || __getValuesForInsert(this.firstQuery, discovery) || __getValuesForInsert(this.secondQuery, discovery)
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
        result = __isAllowed(this.firstQuery, discovery)
        if (!result) {
            return false
        }
        result = __isAllowed(this.secondQuery, discovery)
        if (!result) {
            return false
        }
        const orderBy = this.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const entry = orderBy[i]!
                if (typeof entry.expression !== 'string') {
                    result = __isAllowed(entry.expression, discovery)
                    if (!result) {
                        return false
                    }
                }
            }
        }
        result = __isAllowed(this.limit, discovery)
        if (!result) {
            return false
        }
        result = __isAllowed(this.offset, discovery)
        if (!result) {
            return false
        }
        if (this.customization) {
            result = __isAllowed(this.customization.beforeWithQuery, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.beforeQuery, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.afterSelectKeyword, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.beforeColumns, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.customWindow, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.beforeOrderByItems, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.afterOrderByItems, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.afterQuery, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.customization.afterWithQuery, discovery)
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
        if (__hasAggregation(this.firstQuery, discovery) || __hasAggregation(this.secondQuery, discovery)) {
            return true
        }
        const orderBy = this.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const entry = orderBy[i]!
                if (typeof entry.expression !== 'string' && __hasAggregation(entry.expression, discovery)) {
                    return true
                }
            }
        }
        if (__hasAggregation(this.limit, discovery) || __hasAggregation(this.offset, discovery)) {
            return true
        }
        const c = this.customization
        if (c) {
            if (__hasAggregation(c.beforeWithQuery, discovery)) { return true }
            if (__hasAggregation(c.beforeQuery, discovery)) { return true }
            if (__hasAggregation(c.afterSelectKeyword, discovery)) { return true }
            if (__hasAggregation(c.beforeColumns, discovery)) { return true }
            if (__hasAggregation(c.customWindow, discovery)) { return true }
            if (__hasAggregation(c.beforeOrderByItems, discovery)) { return true }
            if (__hasAggregation(c.afterOrderByItems, discovery)) { return true }
            if (__hasAggregation(c.afterQuery, discovery)) { return true }
            if (__hasAggregation(c.afterWithQuery, discovery)) { return true }
        }
        return false
    }
}

class CompoundSelectQueryBuilder extends AbstractSelect<CompoundSelectData> implements Omit<CompoundSelectExpression<any, any, any, any>, 'where' | 'select' | 'join' | 'groupBy' | 'having'> {
    protected facadeOf(data: CompoundSelectData): this {
        return new CompoundSelectQueryBuilderOf(data) as this
    }
}

const CompoundSelectQueryBuilderOf = facadeConstructorOf<CompoundSelectData, CompoundSelectQueryBuilder>(CompoundSelectQueryBuilder)

/** The usable property of the object with the given name in lower case; with several, the last one */
function usablePropertyInLowerCase(object: any, nameInLowerCase: string): string | undefined {
    let result: string | undefined
    for (const property in object) {
        if (isUsableValue(object[property], object) && property.toLowerCase() === nameInLowerCase) {
            result = property
        }
    }
    return result
}
