import { SqlBuildContext } from '../internal/SqlBuildContext.js'
import type { SqlBuilder, JoinData, ToSql, SelectData, CompoundOperator, CompoundSelectData, PlainSelectData, QueryColumns, OrderByEntry, FlatQueryColumns } from '../sqlBuilders/SqlBuilder.js'
import { flattenQueryColumns, hasAggregationQueryColumns, isAllowedQueryColumns } from '../sqlBuilders/SqlBuilder.js'
import type { SelectExpression, SelectColumns, OrderByMode, ICompoundableSelect, SelectCustomization, CompoundSelectExpression, SubSelectExpression, ConnectByExpression } from '../expressions/select.js'
import type { AnyTableOrView, ForUseInLeftJoin, IQueryDataDiscovery, HasIsValue, IWithView } from '../utils/ITableOrView.js'
import { __aggregationOfThisQueryOnly, __columnsOutsideAggregates, __getOldValues, __getValuesForInsert, __hasAggregation, __isAggregationOfThisQueryOnly, __isAllowed, __registerRequiredColumn, __registerTableOrView } from '../utils/ITableOrView.js'
import { __addWiths } from '../utils/ITableOrView.js'
import { TsSqlQueryExecutionError, QueryExecutionSource, TsSqlProcessingError } from '../TsSqlError.js'
import { __createAggregateFunction0, __createAggregateSelect, __createInlineSelect, __priorOf, createColumnsFrom, __asNodeValueSource, isValueSource } from '../typeSystem/valueSourceFactory.js'
import { columnsType, resultType, type, compoundableColumns, missingGroupBy, recursivePartShape, isSelectQueryObject, source, from, using } from '../utils/symbols.js'
import { WithViewImpl } from '../internal/WithViewImpl.js'
import { View } from '../View.js'
import { AbstractQueryBuilder, type QueryCopyConstructor, __setQueryMetadata, __resultColumnsOf } from './AbstractQueryBuilder.js'
import type { DBColumn } from '../utils/Column.js'
import type { AnyValueSource, IExecutableSelectQuery } from '../typeSystem/valueSource.js'
import type { ILogicalValueSource, IValueSource } from '../typeSystem/base.js'
import type { AlwaysIfValueSource, BooleanType } from '../typeSystem/logical.js'
import { asAlwaysIfValueSource } from '../typeSystem/logical.js'
import { type NumberType, IntType } from '../typeSystem/number.js'
import { __adaptedTypeClassOf } from '../nodes/adaptedTypeClass.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'
import { __inCreation } from '../utils/inCreation.js'

abstract class AbstractSelect extends AbstractQueryBuilder implements ToSql, IQueryDataDiscovery, IExecutableSelectQuery<any, any, any> {
    declare [source]: any
    declare [from]: any
    declare [using]: any
    declare [type]: any
    declare [compoundableColumns]: any
    declare [missingGroupBy]: any
    declare [recursivePartShape]: any

    declare [resultType]: any
    declare [columnsType]: any

    [isSelectQueryObject]: true = true

    override __columns: QueryColumns = {}
    __orderBy?: OrderByEntry[] | undefined
    __orderingSiblingsOnly?: boolean | undefined // Oracle
    __limit?: number | IValueSource<any, NumberType, any> | undefined
    __offset?: number | IValueSource<any, NumberType, any> | undefined
    __withs: Array<IWithView<any>> = []
    __customization?: SelectCustomization<any> | undefined

    __oneColumn = false
    __requiredResult?: boolean | undefined


    __subSelectUsing?: AnyTableOrView[] | undefined

    __asInlineAggregatedArrayValue?: boolean | undefined

    constructor(sqlBuilder: SqlBuilder) {
        super(sqlBuilder)
    }

    query(): string {
        if (this.__query) {
            return this.__query
        }
        this.__query = this.__sqlBuilder._buildSelect(this.__asSelectData(), new SqlBuildContext(this.__params))
        return this.__query
    }
    params(): any[] {
        if (!this.__query) {
            this.query()
        }
        return this.__params
    }

    executeSelectNoneOrOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, __resultColumnsOf(this.__columns, this.__sqlBuilder), this.__customization)
            let result
            if (this.__oneColumn) {
                result = this.__sqlBuilder._queryRunner.executeQuery('selectOneColumnOneRow', this.__query, executionParams).then((value) => {
                    const valueSource = this.__columns['result']!
                    if (!isValueSource(valueSource)) {
                        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'invalid result column' }, 'The result column must be a ValueSource')
                    }
                    if (value === undefined) {
                        return null
                    }
                    return this.__transformOneColumnValue(valueSource, value)
                }).catch((e) => {
                    throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
                })
            } else {
                result = this.__sqlBuilder._queryRunner.executeQuery('selectOneRow', this.__query, executionParams).then((row) => {
                    if (row) {
                        return this.__transformRow(row)
                    } else {
                        return null
                    }
                }).catch((e) => {
                    throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
                })
            }
            return result
        } catch (e) {
            return this.__rejectExecution(source, e)
        }
    }
    executeSelectOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, __resultColumnsOf(this.__columns, this.__sqlBuilder), this.__customization)
            let result
            if (this.__oneColumn) {
                result = this.__sqlBuilder._queryRunner.executeQuery('selectOneColumnOneRow', this.__query, executionParams).then((value) => {
                    const valueSource = this.__columns['result']!
                    if (!isValueSource(valueSource)) {
                        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'invalid result column' }, 'The result column must be a ValueSource')
                    }
                    if (value === undefined) {
                        throw new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
                    }
                    return this.__transformOneColumnValue(valueSource, value)
                }).catch((e) => {
                    throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
                })
            } else {
                result = this.__sqlBuilder._queryRunner.executeQuery('selectOneRow', this.__query, executionParams).then((row) => {
                    if (row) {
                        return this.__transformRow(row)
                    } else {
                        throw new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
                    }
                }).catch((e) => {
                    throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
                })
            }
            return result
        } catch (e) {
            return this.__rejectExecution(source, e)
        }
    }
    __executeSelectMany(source: QueryExecutionSource): Promise<any> {
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, __resultColumnsOf(this.__columns, this.__sqlBuilder), this.__customization)
            let result
            if (this.__oneColumn) {
                result = this.__sqlBuilder._queryRunner.executeQuery('selectOneColumnManyRows', this.__query, executionParams).then((values) => {
                    const valueSource = this.__columns['result']!
                    if (!isValueSource(valueSource)) {
                        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'invalid result column' }, 'The result column must be a ValueSource')
                    }

                    const length = values.length
                    const output = new Array(length)
                    for (let i = 0; i < length; i++) {
                        let value = values[i]
                        if (value === undefined) {
                            value = null
                        }
                        output[i] = this.__transformOneColumnValue(valueSource, value, i)
                    }
                    return output
                }).catch((e) => {
                    throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
                })
            } else {
                result = this.__sqlBuilder._queryRunner.executeQuery('selectManyRows', this.__query, executionParams).then((rows) => {
                    const length = rows.length
                    const output = new Array(length)
                    for (let index = 0; index < length; index++) {
                        output[index] = this.__transformRow(rows[index], index)
                    }
                    return output
                }).catch((e) => {
                    throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
                })
            }
            return result
        } catch (e) {
            return this.__rejectExecution(source, e)
        }
    }
    executeSelectMany(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        return this.__executeSelectMany(source)
    }
    abstract __buildSelectCount(countAll: AnyValueSource, context: SqlBuildContext): string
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
    __dropPaginationForCount(data: SelectData): void {
        delete data.__limit
        delete data.__offset
        delete data.__orderBy
        const customization = data.__customization
        if (customization && (customization.beforeOrderByItems || customization.afterOrderByItems)) {
            const countCustomization = {...customization}
            delete countCustomization.beforeOrderByItems
            delete countCustomization.afterOrderByItems
            data.__customization = countCustomization
        }
    }

    __executeSelectCount(source: QueryExecutionSource): Promise<any> {
        let query = ''
        try {
            const countAll = __createAggregateFunction0('_countAll', __adaptedTypeClassOf(IntType, undefined), 'required')
            const params: any[] = []
            query = this.__buildSelectCount(countAll, new SqlBuildContext(params))
            const executionParams = __setQueryMetadata(source, params, this.__sqlBuilder, __resultColumnsOf({ '': countAll }, this.__sqlBuilder), this.__customization, true)
            return this.__sqlBuilder._queryRunner.executeQuery('selectOneColumnOneRow', query, executionParams).then((value) => {
                return this.__transformValueFromDB(countAll, value, 'resultColumn', undefined, undefined, true)
            }).catch((e) => {
                throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
            })
        } catch (e) {
            return this.__rejectExecution(source, e, query)
        }
    }
    executeSelectPage(extras?: any) {
        const source = new QueryExecutionSource('Query executed at')

        if (extras && (extras.count !== undefined && extras.count !== null)) {
            if (extras.data) {
                return this.__sqlBuilder._queryRunner.createResolvedPromise({...extras, data: extras.data, count: extras.count})
            }
            return this.__executeSelectMany(source).then((data) => {
                return {...extras, data, count: extras.count}
            })
        }
        if (extras && extras.data) {
            return this.__executeSelectCount(source).then((count) => {
                return {...extras, data: extras.data, count}
            })
        }

        const getDataFn = () => {
            return this.__executeSelectMany(source)
        }

        const getCountFn = () => {
            return this.__executeSelectCount(source)
        }

        return this.__sqlBuilder._queryRunner.executeCombined(getDataFn, getCountFn).then(([data, count]) => {
            return {...extras, data, count}
        })
    }

    projectingOptionalValuesAsNullable(): any {
        const result = this.__derive()
        result.__projectOptionalValuesAsNullable = true
        return result
    }

    orderBy(column: any, mode?: OrderByMode): any {
        if (typeof column === 'string' && !this.__getColumnFromColumnsObject(column)) {
            throw new TsSqlProcessingError({ reason: 'ORDER_BY_COLUMN_NOT_IN_SELECT', column }, 'The column "' + column + '" is not part of the select clause')
        }
        const result = this.__derive()
        result.__orderBy = this.__orderBy ? this.__orderBy.slice() : []
        result.__addOrderBy(column, mode)
        return result
    }
    // Adds to the order by of a query just derived, which has its own copy of it
    __addOrderBy(column: any, mode?: OrderByMode) {
        this.__orderBy!.push({expression: column, order: mode || null})
    }
    orderByFromString(orderBy: string): any {
        const result = this.__derive()
        result.__orderBy = this.__orderBy ? this.__orderBy.slice() : []
        const split = orderBy.trim().toLowerCase().replace(/\s+/g, ' ').split(/\s*,\s*/)
        for (let i = 0, length = split.length; i < length; i++) {
            result.__addOrderByClauseFromString(split[i]!)
        }
        return result
    }
    orderByFromStringIfValue(orderBy: string | null | undefined): any {
        if (this.__isValue(orderBy)) {
            return this.orderByFromString(orderBy)
        } else {
            return this.__derive()
        }
    }
    __addOrderByClauseFromString(clause: string): void {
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
        const realColumnName = this.__getColumnNameFromColumnsObjectLowerCase(column)
        if (!realColumnName) {
            throw new TsSqlProcessingError({ reason: 'ORDER_BY_COLUMN_NOT_IN_SELECT', column }, 'The column "' + column + '" is not part of the select clause')
        }
        if (ordering === 'asc') {
            this.__addOrderBy(realColumnName, 'asc')
        } else if (ordering === 'desc') {
            this.__addOrderBy(realColumnName, 'desc')
        } else if (ordering === 'asc nulls first') {
            this.__addOrderBy(realColumnName, 'asc nulls first')
        } else if (ordering === 'desc nulls first') {
            this.__addOrderBy(realColumnName, 'desc nulls first')
        } else if (ordering === 'asc nulls last') {
            this.__addOrderBy(realColumnName, 'asc nulls last')
        } else if (ordering === 'desc nulls last') {
            this.__addOrderBy(realColumnName, 'desc nulls last')
        } else if (ordering === 'insensitive') {
            this.__addOrderBy(realColumnName, 'insensitive')
        } else if (ordering === 'asc insensitive') {
            this.__addOrderBy(realColumnName, 'asc insensitive')
        } else if (ordering === 'desc insensitive') {
            this.__addOrderBy(realColumnName, 'desc insensitive')
        } else if (ordering === 'asc nulls first insensitive') {
            this.__addOrderBy(realColumnName, 'asc nulls first insensitive')
        } else if (ordering === 'desc nulls first insensitive') {
            this.__addOrderBy(realColumnName, 'desc nulls first insensitive')
        } else if (ordering === 'asc nulls last insensitive') {
            this.__addOrderBy(realColumnName, 'asc nulls last insensitive')
        } else if (ordering === 'desc nulls last insensitive') {
            this.__addOrderBy(realColumnName, 'desc nulls last insensitive')
        } else if (!ordering) {
            this.__addOrderBy(realColumnName)
        } else {
            throw new TsSqlProcessingError({ reason: 'INVALID_ORDER_BY_ORDERING', column, ordering }, 'Unknown ordering clause "' + ordering + '" in the order by related to the column "' + column + '"')
        }
    }
    orderingSiblingsOnly(): any {
        const result = this.__derive()
        result.__orderingSiblingsOnly = true
        return result
    }
    limit(limit: number | IValueSource<any, NumberType, any>): any {
        const result = this.__derive()
        result.__limit = limit
        return result
    }
    limitIfValue(limit: number | null | undefined): any {
        if (this.__isValue(limit)) {
            return this.limit(limit)
        } else {
            return this.__derive()
        }
    }
    offset(offset: number | IValueSource<any, NumberType, any>): any {
        const result = this.__derive()
        result.__offset = offset
        return result
    }
    offsetIfValue(offset: number | null | undefined): any {
        if (this.__isValue(offset)) {
            return this.offset(offset)
        } else {
            return this.__derive()
        }
    }

    /**
     * The compound of this select and the given one; the subSelectUsing of both is merged, without repetitions, by the
     * constructor of the compound
     */
    __compound(compoundOperator: CompoundOperator, select: ICompoundableSelect<any, any, any>): CompoundSelectQueryBuilder {
        const result = new CompoundSelectQueryBuilder(this.__sqlBuilder, this.__asSelectData(), compoundOperator, this.__compoundableAsSelectData(select))
        // The compound's rows keep the `projectingOptionalValuesAsNullable()` of the first select, as its type does:
        // `union` and the other operators keep the projected result and the 'projectingOptionalValuesAsNullable'
        // marker of the type, for the rows and for `forUseAsInlineAggregatedArrayValue()`; without it the null leaves
        // would be dropped. Both selects must have the same projection to type-check.
        result.__projectOptionalValuesAsNullable = this.__projectOptionalValuesAsNullable
        return result
    }

    union(select: ICompoundableSelect<any, any, any>): any {
        return this.__compound('union', select)
    }
    unionAll(select: ICompoundableSelect<any, any, any>): any {
        return this.__compound('unionAll', select)
    }
    intersect(select: ICompoundableSelect<any, any, any>): any {
        return this.__compound('intersect', select)
    }
    intersectAll(select: ICompoundableSelect<any, any, any>): any {
        return this.__compound('intersectAll', select)
    }
    except(select: ICompoundableSelect<any, any, any>): any {
        return this.__compound('except', select)
    }
    exceptAll(select: ICompoundableSelect<any, any, any>): any {
        return this.__compound('exceptAll', select)
    }
    minus(select: ICompoundableSelect<any, any, any>): any {
        return this.__compound('minus', select)
    }
    minusAll(select: ICompoundableSelect<any, any, any>): any {
        return this.__compound('minusAll', select)
    }

    __compoundableAsSelectData(select: ICompoundableSelect<any, any, any>): SelectData {
        return (select as any as AbstractSelect).__asSelectData()
    }

    __addWiths(sqlBuilder: HasIsValue, withs: Array<IWithView<any>>): void {
        const data = this.__asSelectData()
        const withViews = data.__withs
        for (let i = 0, length = withViews.length; i < length; i++) {
            const withView = withViews[i]!
            __asTableOrViewRoot(withView).__addWiths(sqlBuilder, withs)
        }
    }
    __registerTableOrView(sqlBuilder: HasIsValue, requiredTablesOrViews: Set<AnyTableOrView>): void {
        const subSelectUsing = this.__subSelectUsing
        if (!subSelectUsing) {
            return
        }
        for (let i = 0, length = subSelectUsing.length; i < length; i++) {
            const tableOrView = subSelectUsing[i]!
            __asTableOrViewRoot(tableOrView).__registerTableOrView(sqlBuilder, requiredTablesOrViews)
        }
    }
    __registerRequiredColumn(sqlBuilder: HasIsValue, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        const subSelectUsing = this.__subSelectUsing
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

        this.__registerRequiredColumnOfColumns(this.__columns, requiredColumns, newOnly)
        __registerRequiredColumn(this.__orderBy, sqlBuilder, requiredColumns, newOnly)
        __registerRequiredColumn(this.__limit, sqlBuilder, requiredColumns, newOnly)
        __registerRequiredColumn(this.__offset, sqlBuilder, requiredColumns, newOnly)

        const customization = this.__customization
        if (customization) {
            __registerRequiredColumn(customization.beforeWithQuery, sqlBuilder, requiredColumns, newOnly)
            __registerRequiredColumn(customization.beforeQuery, sqlBuilder, requiredColumns, newOnly)
            __registerRequiredColumn(customization.afterSelectKeyword, sqlBuilder, requiredColumns, newOnly)
            __registerRequiredColumn(customization.beforeColumns, sqlBuilder, requiredColumns, newOnly)
            __registerRequiredColumn(customization.customWindow, sqlBuilder, requiredColumns, newOnly)
            __registerRequiredColumn(customization.beforeOrderByItems, sqlBuilder, requiredColumns, newOnly)
            __registerRequiredColumn(customization.afterOrderByItems, sqlBuilder, requiredColumns, newOnly)
            __registerRequiredColumn(customization.afterQuery, sqlBuilder, requiredColumns, newOnly)
            __registerRequiredColumn(customization.afterWithQuery, sqlBuilder, requiredColumns, newOnly)
        }

        this.__registerRequiredColumnInSelect(sqlBuilder, requiredColumns, newOnly)
    }
    abstract __registerRequiredColumnInSelect(sqlBuilder: HasIsValue, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void
    __getOldValues(sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        const subSelectUsing = this.__subSelectUsing
        if (!subSelectUsing) {
            return undefined
        }
        for (let i = 0, length = subSelectUsing.length; i < length; i++) {
            const tableOrView = subSelectUsing[i]!
            const result = __asTableOrViewRoot(tableOrView).__getOldValues(sqlBuilder)
            if (result) {
                return result
            }
        }
        return undefined
    }
    __getValuesForInsert(sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        const subSelectUsing = this.__subSelectUsing
        if (!subSelectUsing) {
            return undefined
        }
        for (let i = 0, length = subSelectUsing.length; i < length; i++) {
            const tableOrView = subSelectUsing[i]!
            const result = __asTableOrViewRoot(tableOrView).__getValuesForInsert(sqlBuilder)
            if (result) {
                return result
            }
        }
        return undefined
    }
    abstract __isAllowed(sqlBuilder: HasIsValue): boolean
    abstract __hasAggregation(sqlBuilder: HasIsValue): boolean

    abstract __asSelectData(): SelectData & AbstractSelect
    __toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._buildInlineSelect(this.__asSelectData(), context)
    }
    __toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._buildInlineSelect(this.__asSelectData(), context)
    }

    forUseInQueryAs(as: string): any {
        return new WithViewImpl(this.__sqlBuilder, as, this.__asSelectData()) as any
    }

    forUseAsInlineQueryValue(): any {
        return __createInlineSelect(this.__asSelectData() as any, !!this.__requiredResult)
    }

    forUseAsInlineAggregatedArrayValue(): any {
        // Marked on a copy of the data, so the select itself can still be used as it is
        const selectData = this.__asSelectData().__derive()
        selectData.__asInlineAggregatedArrayValue = true
        let aggregatedArrayColumns
        if (this.__oneColumn) {
            aggregatedArrayColumns = this.__columns['result']!
        } else {
            aggregatedArrayColumns = this.__columns
        }
        const result = __createAggregateSelect(selectData.__asSelectData() as any, aggregatedArrayColumns, 'ResultObject', 'required')
        if (this.__projectOptionalValuesAsNullable) {
            return result.projectingOptionalValuesAsNullable()
        } else {
            return result
        }
    }

    customizeQuery(customization: SelectCustomization<any>): any {
        const result = this.__derive()
        result.__customization = customization
        return result
    }
}

/** The number of the last recursive select defined, for a name unique among them all */
let lastRecursiveSelect = 0

/** The recursive part of recursiveUnionOn: the first part joined with the recursive view on the condition */
function __recursivePartOn(anchor: SelectQueryBuilder, view: WithViewImpl, on: IValueSource<any, BooleanType, any>): any {
    const result = new SelectQueryBuilder(anchor.__sqlBuilder, anchor.__tablesOrViews, false)
    result.__columns = anchor.__columns
    result.__joins = anchor.__joins.concat({
        __joinType: 'join',
        __tableOrView: view,
        __on: asAlwaysIfValueSource(on)
    })
    result.__subSelectUsing = anchor.__subSelectUsing
    result.__projectOptionalValuesAsNullable = anchor.__projectOptionalValuesAsNullable
    return result
}

export class SelectQueryBuilder extends AbstractSelect implements ToSql, PlainSelectData, SelectExpression<any, any, any, any, any>, SubSelectExpression<any, any>, ConnectByExpression<any, any, any, any, any> {
    __type: 'plain' = 'plain'
    __distinct: boolean
    __tablesOrViews: Array<AnyTableOrView>
    __joins: Array<JoinData> = []
    __where?: AlwaysIfValueSource<any, any> | undefined
    __startWith?: AlwaysIfValueSource<any, any> | undefined // Oracle
    __connectBy?: AlwaysIfValueSource<any, any> | undefined // Oracle
    __connectByNoCycle?: boolean | undefined // Oracle
    __having?: AlwaysIfValueSource<any, any> | undefined
    __groupBy:  Array<AnyValueSource> = []
    __groupByColumnNames?: Set<AnyValueSource> | undefined
    __havingColumnNames?: Set<AnyValueSource> | undefined
    __requiredTablesOrViews?: Set<AnyTableOrView> | undefined

    __hasOptionalJoin = false

    /*
     * A recursive select (after recursiveUnion*): its first part, the select it was called on, and how its recursive
     * part is made. Its own order by, limit, offset and customization are those of the recursive query. The views
     * and selects that write it are made for each query (__buildRecursive): a query derived from it, or used with
     * forUseInQueryAs, has its own.
     */
    __recursiveAnchor?: SelectQueryBuilder | undefined
    __recursiveFn?: ((view: any) => any) | undefined
    __recursiveOn?: boolean | undefined
    __recursiveUnionAll?: boolean | undefined
    // The select that writes the recursive query, made the first time it is needed
    __recursiveSelect?: SelectQueryBuilder | undefined

    constructor(sqlBuilder: SqlBuilder, tables: Array<AnyTableOrView>, distinct: boolean) {
        super(sqlBuilder)
        this.__tablesOrViews = tables
        this.__distinct = distinct
    }

    override __derive(): this {
        return new SelectQueryBuilderCopy(this) as this
    }

    __registerRequiredColumnInSelect(sqlBuilder: HasIsValue, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        const tablesOrViews = this.__tablesOrViews
        for (let i = 0, length = tablesOrViews.length; i < length; i++) {
            __registerRequiredColumn(tablesOrViews[i], sqlBuilder, requiredColumns, onlyForTablesOrViews)
        }
        const joins = this.__joins
        for (let i = 0, length = joins.length; i < length; i++) {
            const join = joins[i]!
            __registerRequiredColumn(join.__tableOrView, sqlBuilder, requiredColumns, onlyForTablesOrViews)
            __registerRequiredColumn(join.__on, sqlBuilder, requiredColumns, onlyForTablesOrViews)
        }
        __registerRequiredColumn(this.__where, sqlBuilder, requiredColumns, onlyForTablesOrViews)
        __registerRequiredColumn(this.__startWith, sqlBuilder, requiredColumns, onlyForTablesOrViews)
        __registerRequiredColumn(this.__connectBy, sqlBuilder, requiredColumns, onlyForTablesOrViews)
        __registerRequiredColumn(this.__having, sqlBuilder, requiredColumns, onlyForTablesOrViews)
        
        const groupBy = this.__groupBy
        for (let i = 0, length = groupBy.length; i < length; i++) {
            __registerRequiredColumn(groupBy[i], sqlBuilder, requiredColumns, onlyForTablesOrViews)
        }
    }

    __buildSelectCount(countAll: AnyValueSource, context: SqlBuildContext): string {
        if (this.__recursiveAnchor) {
            return (this.__asSelectData() as SelectQueryBuilder).__buildSelectCount(countAll, context)
        }

        if (this.__distinct || this.__groupBy.length > 0 || this.__customization || this.__connectBy || hasAggregationQueryColumns(this.__columns, this.__sqlBuilder)) {
            // An aggregate without group by gives one row whatever the rows of the table are, and a connect by decides
            // which rows there are: the count must be of the rows of the select, not of the table.
            // A `customizeQuery` on a plain (non-distinct, non-grouped) select must
            // still decorate the count query, so route it through the same CTE
            // wrapper the distinct/grouped/compound paths use: the copied data
            // carries `__customization`, so `beforeQuery`/`afterQuery` (and the
            // other statement-level hooks) ride on the wrapped inner query instead
            // of being dropped from the plain `select count(*) from <table>` form.
            const data = {...this.__asSelectData()} // Ensure any missing initialization and create a copy of the data
            this.__dropPaginationForCount(data)

            const withView = new WithViewImpl(this.__sqlBuilder, 'result_for_count', data)
            const withs: Array<IWithView<any>> = []
            withView.__addWiths(this.__sqlBuilder, withs)
            
            const selectCountData: PlainSelectData = {
                [isSelectQueryObject]: true,
                __type: 'plain',
                __distinct: false,
                __columns: { '': countAll },
                __oneColumn: true,
                __tablesOrViews: [withView],
                __joins: [],
                __where: undefined,
                __groupBy: [],
                __withs: withs,
                __subSelectUsing: this.__subSelectUsing,
                __requiredTablesOrViews: this.__requiredTablesOrViews
            }
            return this.__sqlBuilder._buildSelect(selectCountData, context)
        }

        this.__asSelectData() // Ensure any missing initialization
        const selectCountData: PlainSelectData = {
            [isSelectQueryObject]: true,
            __type: 'plain',
            __distinct: false,
            __columns: { '': countAll },
            __oneColumn: true,
            __tablesOrViews: this.__tablesOrViews,
            __joins: this.__joins,
            __where: this.__where,
            __groupBy: [],
            __withs: this.__withs,
            __subSelectUsing: this.__subSelectUsing,
            __requiredTablesOrViews: this.__requiredTablesOrViews
        }
        return this.__sqlBuilder._buildSelect(selectCountData, context)
    }

    select(columns: SelectColumns<any>): any { // any to avoid deep errors
        const result = this.__derive()
        result.__columns = columns as QueryColumns
        return result
    }
    selectOneColumn(column: AnyValueSource): any {
        const result = this.__derive()
        result.__oneColumn = true
        result.__columns = { 'result': column }
        return result
    }
    selectCountAll(): any {
        const result = this.__derive()
        result.__requiredResult = true
        result.__oneColumn = true
        result.__columns = { 'result': __createAggregateFunction0('_countAll', __adaptedTypeClassOf(IntType, undefined), 'required') }
        return result
    }
    from(table: AnyTableOrView): any {
        const result = this.__derive()
        result.__tablesOrViews = this.__tablesOrViews.concat(table)
        return result
    }
    join(table: AnyTableOrView): any {
        return this.__join('join', table, false)
    }
    innerJoin(table: AnyTableOrView): any {
        return this.__join('innerJoin', table, false)
    }
    leftJoin(source: ForUseInLeftJoin<any>): any {
        return this.__join('leftJoin', source as any, false)
    }
    leftOuterJoin(source: ForUseInLeftJoin<any>): any {
        return this.__join('leftOuterJoin', source as any, false)
    }
    optionalJoin(table: AnyTableOrView): any {
        return this.__join('join', table, true)
    }
    optionalInnerJoin(table: AnyTableOrView): any {
        return this.__join('innerJoin', table, true)
    }
    optionalLeftJoin(source: ForUseInLeftJoin<any>): any {
        return this.__join('leftJoin', source as any, true)
    }
    optionalLeftOuterJoin(source: ForUseInLeftJoin<any>): any {
        return this.__join('leftOuterJoin', source as any, true)
    }
    __join(joinType: JoinData['__joinType'], tableOrView: AnyTableOrView, optional: boolean): any {
        const result = this.__derive()
        const join: JoinData = {
            __joinType: joinType,
            __tableOrView: tableOrView
        }
        if (optional) {
            join.__optional = true
            result.__hasOptionalJoin = true
        }
        result.__joins = this.__joins.concat(join)
        return result
    }
    on(condition: ILogicalValueSource<any, any>): any {
        const joins = this.__joins
        const last = joins.length - 1
        const join = joins[last]
        if (!join) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }
        const on = asAlwaysIfValueSource(condition)
        const result = this.__derive()
        const joinWithOn: JoinData = {
            __joinType: join.__joinType,
            __tableOrView: join.__tableOrView,
            __on: join.__on ? join.__on.and(on) : on
        }
        if (join.__optional) {
            joinWithOn.__optional = true
        }
        const newJoins = joins.slice()
        newJoins[last] = joinWithOn
        result.__joins = newJoins
        return result
    }
    where(condition: ILogicalValueSource<any, any>): any {
        const result = this.__derive()
        const where = asAlwaysIfValueSource(condition)
        result.__where = this.__where ? this.__where.and(where) : where
        return result
    }
    having(condition: ILogicalValueSource<any, any> | ((columns: any) => ILogicalValueSource<any, any>)): any {
        const result = this.__derive()
        if (typeof condition === 'function') {
            if (this.__havingColumnNames) {
                result.__havingColumnNames = new Set(this.__havingColumnNames)
            }
            condition = condition(result.__createSelectColumnReferences(this.__columns))
        }
        const having = asAlwaysIfValueSource(condition)
        result.__having = this.__having ? this.__having.and(having) : having
        return result
    }
    // Registers the columns it refers to in the having of a query just derived, which has its own copy of them
    __createSelectColumnReferences(columns: QueryColumns): any {
        // Each column of the select, referred to as a column of the select when it is written in the having (the
        // same SQL with the same parameters, or its alias where the database requires it)
        const result: any = {}
        for (const property in columns) {
            const column = columns[property]
            if (isValueSource(column)) {
                const reference = Object.create(column)
                reference.__toSql = (sqlBuilder: SqlBuilder, context: SqlBuildContext) => sqlBuilder._appendSelectColumnReference(column, context)
                reference.__toSqlForCondition = (sqlBuilder: SqlBuilder, context: SqlBuildContext) => sqlBuilder._appendSelectColumnReferenceForCondition(column, context)
                // Written as the select list writes it: a value, also when the column is a condition (__isCondition)
                reference.__selectColumnReference = column
                result[property] = reference
                if (!this.__havingColumnNames) {
                    this.__havingColumnNames = new Set()
                }
                this.__havingColumnNames.add(column)
            } else if (column && typeof column === 'object') {
                result[property] = this.__createSelectColumnReferences(column as QueryColumns)
            }
        }
        return result
    }
    groupBy(...columns: Array<string | AnyValueSource>): any {
        const result = this.__derive()
        const groupBy = this.__groupBy.slice()
        let groupByColumnNames = this.__groupByColumnNames
        for (let i = 0, length = columns.length; i < length; i++) {
            const column = columns[i]!
            if (isValueSource(column)) {
                groupBy.push(column)
            } else {
                const valueSource = this.__getColumnFromColumnsObject(column)
                if (!valueSource) {
                    throw new TsSqlProcessingError({ reason: 'GROUP_BY_COLUMN_NOT_IN_SELECT', column }, 'The column "' + column + '" is not part of the select clause')
                }
                groupBy.push(valueSource)
                if (groupByColumnNames === this.__groupByColumnNames) {
                    groupByColumnNames = groupByColumnNames ? new Set(groupByColumnNames) : new Set()
                }
                groupByColumnNames!.add(valueSource)
            }
        }
        result.__groupBy = groupBy
        result.__groupByColumnNames = groupByColumnNames
        return result
    }
    // The library never adds columns to a group by the user wrote (not even those PostgreSQL accepts because the
    // primary key of their table is grouped, which SQL Server and Oracle reject): this method is the explicit way to
    // group by every non-aggregated column of the select on every database
    groupByNonAggregatedColumns(): any {
        const result = this.__derive()
        const groupBy = this.__groupBy.slice()
        let groupByColumnNames = this.__groupByColumnNames
        // Every column of the select that is not an aggregate and refers to a table or view (a constant needs no
        // grouping), referred to as a column of the select like groupBy('<name>'). A column that mixes an aggregate
        // with columns outside it (`company_id + count(id)`) groups those columns, as the database requires
        const columns: FlatQueryColumns = {}
        flattenQueryColumns(this.__columns, columns, '')
        let tablesOfTheQuery: Set<AnyTableOrView> | undefined
        for (const property in columns) {
            const valueSource = columns[property]!
            if (__hasAggregation(valueSource, __aggregationOfThisQueryOnly(this.__sqlBuilder))) {
                if (!tablesOfTheQuery) {
                    tablesOfTheQuery = new Set(this.__tablesOrViews)
                    const joins = this.__joins
                    for (let i = 0, length = joins.length; i < length; i++) {
                        tablesOfTheQuery.add(joins[i]!.__tableOrView)
                    }
                }
                const columnsOutsideAggregates = new Set<DBColumn>()
                __registerRequiredColumn(valueSource, __columnsOutsideAggregates(this.__sqlBuilder), columnsOutsideAggregates, tablesOfTheQuery)
                for (const column of columnsOutsideAggregates) {
                    if (!groupBy.includes(column as any)) {
                        groupBy.push(column as any)
                    }
                }
                continue
            }
            if (__hasAggregation(valueSource, this.__sqlBuilder)) {
                continue // a subquery that aggregates its own rows, as before
            }
            const tablesOrViews = new Set<AnyTableOrView>()
            __registerTableOrView(valueSource, this.__sqlBuilder, tablesOrViews)
            if (tablesOrViews.size <= 0) {
                continue
            }
            if (!groupBy.includes(valueSource)) {
                groupBy.push(valueSource)
            }
            if (groupByColumnNames === this.__groupByColumnNames) {
                groupByColumnNames = groupByColumnNames ? new Set(groupByColumnNames) : new Set()
            }
            groupByColumnNames!.add(valueSource)
        }
        result.__groupBy = groupBy
        result.__groupByColumnNames = groupByColumnNames
        return result
    }
    startWith(condition: ILogicalValueSource<any, any>): any {
        const result = this.__derive()
        result.__startWith = asAlwaysIfValueSource(condition)
        return result
    }
    connectBy(condition: (prior: (column: AnyValueSource) => any) => IValueSource<any, BooleanType, any>): any {
        const result = this.__derive()
        result.__connectBy = asAlwaysIfValueSource(condition(__priorOf))
        return result
    }
    connectByNoCycle(condition: (prior: (column: AnyValueSource) => any) => IValueSource<any, BooleanType, any>): any {
        const result = this.__derive()
        result.__connectBy = asAlwaysIfValueSource(condition(__priorOf))
        result.__connectByNoCycle = true
        return result
    }

    recursiveUnion(fn: (view: any) => ICompoundableSelect<any, any, any>): any {
        return this.__recursive(fn, false, false)
    }
    recursiveUnionAll(fn: (view: any) => ICompoundableSelect<any, any, any>): any {
        return this.__recursive(fn, false, true)
    }
    recursiveUnionOn(fn: (view: any) => IValueSource<any, BooleanType, any>): any {
        return this.__recursive(fn, true, false)
    }
    recursiveUnionAllOn(fn: (view: any) => IValueSource<any, BooleanType, any>): any {
        return this.__recursive(fn, true, true)
    }
    __recursive(fn: (view: any) => any, on: boolean, unionAll: boolean): any {
        const result = this.__derive()
        result.__recursiveAnchor = this
        result.__recursiveFn = fn
        result.__recursiveOn = on
        result.__recursiveUnionAll = unionAll
        // The order by, limit and offset given before are of the first part; the ones given from now on, of the
        // recursive query. A customization given before applies to the whole recursive query.
        result.__orderBy = undefined
        result.__orderingSiblingsOnly = undefined
        result.__limit = undefined
        result.__offset = undefined
        return result
    }
    /**
     * Makes the views and the selects that write this recursive select:
     *   [beforeQuery] with recursive <cte> as [beforeWithQuery] (<first part> union[ all] <recursive part>) [afterWithQuery] select ... from <cte> [afterQuery]
     * The customization of the recursive select applies to that whole statement, not to its first part: it is split
     * between the cte body (beforeWithQuery / afterWithQuery) and the outer select (the remaining SQL hooks), and its
     * queryExecutionName / queryExecutionMetadata stay on this builder, whose execute methods read them.
     */
    __buildRecursive(): { internalView: WithViewImpl, view: WithViewImpl, outer: SelectQueryBuilder } {
        const sqlBuilder = this.__sqlBuilder
        let anchor = this.__recursiveAnchor!
        if (anchor.__customization) {
            anchor = anchor.__derive()
            anchor.__customization = undefined
        }
        // Unique among every recursive select; each query writes it with a number of its own (generatedNameOf)
        const name = 'recursive_select_' + (++lastRecursiveSelect)
        const internalView = __inCreation(new WithViewImpl(sqlBuilder, name, anchor as any))
        internalView.__generatedName = true
        internalView.__ignoreWith = true
        let recursivePart
        if (this.__recursiveOn) {
            recursivePart = __recursivePartOn(anchor, internalView, this.__recursiveFn!(internalView))
        } else {
            recursivePart = this.__recursiveFn!(internalView)
        }
        let cteBody: CompoundSelectQueryBuilder
        if (this.__recursiveUnionAll) {
            cteBody = anchor.unionAll(recursivePart)
        } else {
            cteBody = anchor.union(recursivePart)
        }
        const view = __inCreation(new WithViewImpl(sqlBuilder, name, cteBody))
        view.__generatedName = true
        view.__recursive = true

        const outer = new SelectQueryBuilder(sqlBuilder, [view], false)
        const columns = outer.__columns
        const currentColumns = this.__columns
        for (let columnName in currentColumns) {
            columns[columnName] = (view as any)[columnName]
        }
        outer.__oneColumn = this.__oneColumn
        outer.__subSelectUsing = this.__subSelectUsing
        outer.__projectOptionalValuesAsNullable = this.__projectOptionalValuesAsNullable
        outer.__orderBy = this.__orderBy
        outer.__orderingSiblingsOnly = this.__orderingSiblingsOnly
        outer.__limit = this.__limit
        outer.__offset = this.__offset

        const customization = this.__customization
        if (customization) {
            const { beforeWithQuery, afterWithQuery, queryExecutionName: _queryExecutionName, queryExecutionMetadata: _queryExecutionMetadata, ...outerCustomization } = customization
            outer.__customization = outerCustomization
            if (beforeWithQuery !== undefined || afterWithQuery !== undefined) {
                const withCustomization: SelectCustomization<any> = {}
                if (beforeWithQuery !== undefined) {
                    withCustomization.beforeWithQuery = beforeWithQuery
                }
                if (afterWithQuery !== undefined) {
                    withCustomization.afterWithQuery = afterWithQuery
                }
                cteBody.__customization = withCustomization
            }
        }

        outer.__asSelectData() // __asSelectData is important here to detect the required tables
        return { internalView, view, outer }
    }

    override forUseInQueryAs(as: string): any {
        if (!this.__recursiveAnchor) {
            return super.forUseInQueryAs(as)
        }
        // Made for this use only: the views get the name `as`
        const { internalView: recursiveInternalView, view: recursiveView, outer: outerSelect } = this.__buildRecursive()
        const outerCustomization = outerSelect.__customization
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
            const cteBody = recursiveView.__selectData
            const cteBodyCustomization: SelectCustomization<any> = { ...cteBody.__customization }
            if (outerCustomization.beforeQuery !== undefined) {
                cteBodyCustomization.beforeQuery = outerCustomization.beforeQuery
            }
            if (outerCustomization.afterQuery !== undefined) {
                cteBodyCustomization.afterQuery = outerCustomization.afterQuery
            }
            cteBody.__customization = cteBodyCustomization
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
            !!outerSelect.__orderBy
            || outerSelect.__limit !== undefined
            || outerSelect.__offset !== undefined
            || !!outerSelect.__orderingSiblingsOnly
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
            outerSelect.__customization = wrapCustomization
            return new WithViewImpl(this.__sqlBuilder, as, outerSelect) as any
        }
        // No outer ordering / paging: the recursive member IS the CTE `as`. Its views are finished now that the select
        // has its name, which the recursive member, built before, uses too
        __inCreation(recursiveView).__name = as
        __inCreation(recursiveView).__generatedName = false
        __inCreation(recursiveInternalView).__name = as
        __inCreation(recursiveInternalView).__generatedName = false
        return recursiveView as any
    }

    __asSelectData(): SelectData & AbstractSelect {
        if (this.__recursiveAnchor) {
            let recursiveSelect = this.__recursiveSelect
            if (!recursiveSelect) {
                recursiveSelect = this.__buildRecursive().outer
                this.__recursiveSelect = recursiveSelect
            }
            return recursiveSelect
        }
        if (this.__hasOptionalJoin && !this.__requiredTablesOrViews) {
            this.__requiredTablesOrViews = this.__generateRequiredTableOrView()
        }
        if (!this.__withsGenerated) {
            this.__withsGenerated = true
            this.__generateWiths(this.__sqlBuilder, this.__withs)
        }
        return this
    }
    __generateRequiredTableOrView(): Set<AnyTableOrView> {
        const requiredTableOrView = new Set<AnyTableOrView>()

        this.__registerTableOrViewOfColumns(this.__columns, requiredTableOrView)
        const where = this.__where
        if (where) {
            __asNodeValueSource(where).__registerTableOrView(this.__sqlBuilder, requiredTableOrView)
        }
        const startWith = this.__startWith
        if (startWith) {
            __asNodeValueSource(startWith).__registerTableOrView(this.__sqlBuilder, requiredTableOrView)
        }
        const connectBy = this.__connectBy
        if (connectBy) {
            __asNodeValueSource(connectBy).__registerTableOrView(this.__sqlBuilder, requiredTableOrView)
        }
        const groupBy = this.__groupBy
        for (let i = 0, length = groupBy.length; i < length; i++) {
            const value = groupBy[i]!
            __asNodeValueSource(value).__registerTableOrView(this.__sqlBuilder, requiredTableOrView)
        }
        const having = this.__having
        if (having) {
            __asNodeValueSource(having).__registerTableOrView(this.__sqlBuilder, requiredTableOrView)
        }
        const orderBy = this.__orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const expression = orderBy[i]!.expression
                if (typeof expression !== 'string') { // A name is a column of the select, already registered
                    __registerTableOrView(expression, this.__sqlBuilder, requiredTableOrView)
                }
            }
        }

        const joins = this.__joins
        for (let i = 0, length = joins.length; i < length; i++) {
            const join = joins[i]!
            const on = join.__on
            if (!join.__optional && on) {
                __asNodeValueSource(on).__registerTableOrView(this.__sqlBuilder, requiredTableOrView)
            }
        }

        const customization = this.__customization
        if (customization) {
            __registerTableOrView(customization.beforeWithQuery, this.__sqlBuilder, requiredTableOrView)
            __registerTableOrView(customization.beforeQuery, this.__sqlBuilder, requiredTableOrView)
            __registerTableOrView(customization.afterSelectKeyword, this.__sqlBuilder,requiredTableOrView)
            __registerTableOrView(customization.beforeColumns, this.__sqlBuilder, requiredTableOrView)
            __registerTableOrView(customization.customWindow, this.__sqlBuilder, requiredTableOrView)
            __registerTableOrView(customization.beforeOrderByItems, this.__sqlBuilder, requiredTableOrView)
            __registerTableOrView(customization.afterOrderByItems, this.__sqlBuilder, requiredTableOrView)
            __registerTableOrView(customization.afterQuery, this.__sqlBuilder, requiredTableOrView)
            __registerTableOrView(customization.afterWithQuery, this.__sqlBuilder, requiredTableOrView)
        }

        let registeredCount = requiredTableOrView.size
        let updatedCount = requiredTableOrView.size

        let whileIterationCount = 0
        do {
            if (whileIterationCount > 1000) {
                throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'unable to discover optional joins' }, 'Unable to discover all optional joins, it is taking so much iterations')
            }
            registeredCount = updatedCount
            for (let i = 0, length = joins.length; i < length; i++) {
                const join = joins[i]!
                const on = join.__on
                if (join.__optional && on && requiredTableOrView.has(join.__tableOrView)) {
                    __asNodeValueSource(on).__registerTableOrView(this.__sqlBuilder, requiredTableOrView)
                }
            }
            updatedCount = requiredTableOrView.size
            whileIterationCount++
        } while (registeredCount !== updatedCount)

        return requiredTableOrView
    }
    __generateWiths(sqlBuilder: HasIsValue, withs: Array<IWithView<any>>): void {
        const tablesOrViews = this.__tablesOrViews
        for (let i = 0, length = tablesOrViews.length; i < length; i++) {
            __addWiths(tablesOrViews[i], sqlBuilder, withs)
        }
        this.__registerTableOrViewWithOfColumns(this.__columns, withs)
        const joins = this.__joins
        const requiredTablesOrViews = this.__requiredTablesOrViews
        for (let i = 0, length = joins.length; i < length; i++) {
            const join = joins[i]!
            if (join.__optional && !requiredTablesOrViews!.has(join.__tableOrView)) {
                continue
            }
            __addWiths(join.__tableOrView, sqlBuilder, withs)
            __addWiths(join.__on, sqlBuilder, withs)
        }
        __addWiths(this.__where, sqlBuilder, withs)
        __addWiths(this.__startWith, sqlBuilder, withs)
        __addWiths(this.__connectBy, sqlBuilder, withs)
        const groupBy = this.__groupBy
        for (let i = 0, length = groupBy.length; i < length; i++) {
            __addWiths(groupBy[i], sqlBuilder, withs)
        }
        __addWiths(this.__having, sqlBuilder, withs)
        const orderBy = this.__orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                __addWiths(orderBy[i]!.expression, sqlBuilder, withs)
            }
        }
        __addWiths(this.__limit, sqlBuilder, withs)
        __addWiths(this.__offset, sqlBuilder, withs)
        const customization = this.__customization
        if (customization) {
            __addWiths(customization.beforeWithQuery, sqlBuilder, withs)
            __addWiths(customization.beforeQuery, sqlBuilder, withs)
            __addWiths(customization.afterSelectKeyword, sqlBuilder, withs)
            __addWiths(customization.beforeColumns, sqlBuilder, withs)
            __addWiths(customization.customWindow, sqlBuilder, withs)
            __addWiths(customization.beforeOrderByItems, sqlBuilder, withs)
            __addWiths(customization.afterOrderByItems, sqlBuilder, withs)
            __addWiths(customization.afterQuery, sqlBuilder, withs)
            __addWiths(customization.afterWithQuery, sqlBuilder, withs)
        }
    }
    override __getOldValues(sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        let result = super.__getOldValues(this.__sqlBuilder)
        if (result) {
            return result
        }
        const tablesOrViews = this.__tablesOrViews
        for (let i = 0, length = tablesOrViews.length; i < length; i++) {
            const tableOrView = tablesOrViews[i]!
            result = __asTableOrViewRoot(tableOrView).__getOldValues(sqlBuilder)
            if (result) {
                return result
            }
        }
        return undefined
    }
    override __getValuesForInsert(sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        let result = super.__getValuesForInsert(sqlBuilder)
        if (result) {
            return result
        }
        const tablesOrViews = this.__tablesOrViews
        for (let i = 0, length = tablesOrViews.length; i < length; i++) {
            const tableOrView = tablesOrViews[i]!
            result = __asTableOrViewRoot(tableOrView).__getValuesForInsert(sqlBuilder)
            if (result) {
                return result
            }
        }
        return undefined
    }
    __isAllowed(sqlBuilder: HasIsValue): boolean {
        let result: boolean
        const subSelectUsing = this.__subSelectUsing
        if (subSelectUsing) {
            for (let i = 0, length = subSelectUsing.length; i < length; i++) {
                result = __asTableOrViewRoot(subSelectUsing[i]!).__isAllowed(sqlBuilder)
                if (!result) {
                    return false
                }
            }
        }
        const tablesOrViews = this.__tablesOrViews
        if (tablesOrViews) {
            for (let i = 0, length = tablesOrViews.length; i < length; i++) {
                result = __asTableOrViewRoot(tablesOrViews[i]!).__isAllowed(sqlBuilder)
                if (!result) {
                    return false
                }
            }
        }
        const joins = this.__joins
        if (joins) {
            for (let i = 0, length = joins.length; i < length; i++) {
                const join = joins[i]!
                result = __asTableOrViewRoot(join.__tableOrView).__isAllowed(sqlBuilder)
                if (!result) {
                    return false
                }
                if (join.__on) {
                    result = __asNodeValueSource(join.__on).__isAllowed(sqlBuilder)
                    if (!result) {
                        return false
                    }
                }
            }
        }
        if (this.__where) {
            result = __asNodeValueSource(this.__where).__isAllowed(sqlBuilder)
            if (!result) {
                return false
            }
        }
        if (this.__startWith) {
            result = __asNodeValueSource(this.__startWith).__isAllowed(sqlBuilder)
            if (!result) {
                return false
            }
        }
        if (this.__connectBy) {
            result = __asNodeValueSource(this.__connectBy).__isAllowed(sqlBuilder)
            if (!result) {
                return false
            }
        }
        if (this.__having) {
            result = __asNodeValueSource(this.__having).__isAllowed(sqlBuilder)
            if (!result) {
                return false
            }
        }
        const groupBy = this.__groupBy
        if (groupBy) {
            for (let i = 0, length = groupBy.length; i < length; i++) {
                result = __asNodeValueSource(groupBy[i]!).__isAllowed(sqlBuilder)
                if (!result) {
                    return false
                }
            }
        }
        const orderBy = this.__orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const entry = orderBy[i]!
                if (typeof entry.expression !== 'string') {
                    // expression is AnyValueSource | RawFragment<any>; the
                    // generic `__isAllowed` helper duck-types both.
                    result = __isAllowed(entry.expression, sqlBuilder)
                    if (!result) {
                        return false
                    }
                }
            }
        }
        if (this.__columns) {
            result = isAllowedQueryColumns(this.__columns, sqlBuilder)
            if (!result) {
                return false
            }
        }
        result = __isAllowed(this.__limit, sqlBuilder)
        if (!result) {
            return false
        }
        result = __isAllowed(this.__offset, sqlBuilder)
        if (!result) {
            return false
        }
        if (this.__customization) {
            result = __isAllowed(this.__customization.beforeWithQuery, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.beforeQuery, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.afterSelectKeyword, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.beforeColumns, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.customWindow, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.beforeOrderByItems, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.afterOrderByItems, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.afterQuery, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.afterWithQuery, sqlBuilder)
            if (!result) {
                return false
            }
        }

        return true
    }
    __hasAggregation(sqlBuilder: HasIsValue): boolean {
        if (__isAggregationOfThisQueryOnly(sqlBuilder)) {
            return false // a select used inside another one aggregates its own rows
        }
        // Mirrors `__isAllowed`, skipping the tables/views (which never carry
        // an aggregate). Walks join conditions, where, start with, connect by, having, group by, order
        // by, projected columns, limit/offset and customization fragments,
        // recursing into subqueries so an aggregate at any depth is reported.
        const joins = this.__joins
        if (joins) {
            for (let i = 0, length = joins.length; i < length; i++) {
                const join = joins[i]!
                if (join.__on && __asNodeValueSource(join.__on).__hasAggregation(sqlBuilder)) {
                    return true
                }
            }
        }
        if (this.__where && __asNodeValueSource(this.__where).__hasAggregation(sqlBuilder)) {
            return true
        }
        if (this.__startWith && __asNodeValueSource(this.__startWith).__hasAggregation(sqlBuilder)) {
            return true
        }
        if (this.__connectBy && __asNodeValueSource(this.__connectBy).__hasAggregation(sqlBuilder)) {
            return true
        }
        if (this.__having && __asNodeValueSource(this.__having).__hasAggregation(sqlBuilder)) {
            return true
        }
        const groupBy = this.__groupBy
        if (groupBy) {
            for (let i = 0, length = groupBy.length; i < length; i++) {
                if (__asNodeValueSource(groupBy[i]!).__hasAggregation(sqlBuilder)) {
                    return true
                }
            }
        }
        const orderBy = this.__orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const entry = orderBy[i]!
                if (typeof entry.expression !== 'string' && __hasAggregation(entry.expression, sqlBuilder)) {
                    return true
                }
            }
        }
        if (this.__columns && hasAggregationQueryColumns(this.__columns, sqlBuilder)) {
            return true
        }
        if (__hasAggregation(this.__limit, sqlBuilder) || __hasAggregation(this.__offset, sqlBuilder)) {
            return true
        }
        const c = this.__customization
        if (c) {
            if (__hasAggregation(c.beforeWithQuery, sqlBuilder)) { return true }
            if (__hasAggregation(c.beforeQuery, sqlBuilder)) { return true }
            if (__hasAggregation(c.afterSelectKeyword, sqlBuilder)) { return true }
            if (__hasAggregation(c.beforeColumns, sqlBuilder)) { return true }
            if (__hasAggregation(c.customWindow, sqlBuilder)) { return true }
            if (__hasAggregation(c.beforeOrderByItems, sqlBuilder)) { return true }
            if (__hasAggregation(c.afterOrderByItems, sqlBuilder)) { return true }
            if (__hasAggregation(c.afterQuery, sqlBuilder)) { return true }
            if (__hasAggregation(c.afterWithQuery, sqlBuilder)) { return true }
        }
        return false
    }
}

const SelectQueryBuilderCopy = function SelectQueryBuilderCopy(this: SelectQueryBuilder, source: SelectQueryBuilder) {
    this.__sqlBuilder = source.__sqlBuilder
    this.__columns = source.__columns
    this.__projectOptionalValuesAsNullable = source.__projectOptionalValuesAsNullable
    this.__query = ''
    this.__params = []
    this.__withsGenerated = false
    this[isSelectQueryObject] = true
    this.__orderBy = source.__orderBy
    this.__orderingSiblingsOnly = source.__orderingSiblingsOnly
    this.__limit = source.__limit
    this.__offset = source.__offset
    this.__withs = []
    this.__customization = source.__customization
    this.__oneColumn = source.__oneColumn
    this.__requiredResult = source.__requiredResult
    this.__subSelectUsing = source.__subSelectUsing
    this.__asInlineAggregatedArrayValue = source.__asInlineAggregatedArrayValue
    this.__type = source.__type
    this.__distinct = source.__distinct
    this.__tablesOrViews = source.__tablesOrViews
    this.__joins = source.__joins
    this.__where = source.__where
    this.__startWith = source.__startWith
    this.__connectBy = source.__connectBy
    this.__connectByNoCycle = source.__connectByNoCycle
    this.__having = source.__having
    this.__groupBy = source.__groupBy
    this.__groupByColumnNames = source.__groupByColumnNames
    this.__havingColumnNames = source.__havingColumnNames
    this.__requiredTablesOrViews = undefined
    this.__hasOptionalJoin = source.__hasOptionalJoin
    this.__recursiveAnchor = source.__recursiveAnchor
    this.__recursiveFn = source.__recursiveFn
    this.__recursiveOn = source.__recursiveOn
    this.__recursiveUnionAll = source.__recursiveUnionAll
    this.__recursiveSelect = undefined
} as unknown as QueryCopyConstructor<SelectQueryBuilder>
SelectQueryBuilderCopy.prototype = SelectQueryBuilder.prototype

export class CompoundSelectQueryBuilder extends AbstractSelect implements ToSql, CompoundSelectData, Omit<CompoundSelectExpression<any, any, any, any>, 'where' | 'select' | 'join' | 'groupBy' | 'having'> {
    __type: 'compound' = 'compound'
    __firstQuery: SelectData
    __compoundOperator: CompoundOperator
    __secondQuery: SelectData

    constructor(sqlBuilder: SqlBuilder, firstQuery: SelectData, compoundOperator: CompoundOperator, secondQuery: SelectData) {
        super(sqlBuilder)
        this.__firstQuery = firstQuery
        this.__compoundOperator = compoundOperator
        this.__secondQuery = secondQuery
        this.__oneColumn = firstQuery.__oneColumn

        if (firstQuery.__subSelectUsing && secondQuery.__subSelectUsing) {
            const subSelectUsing: Array<AnyTableOrView> = []
            const firstSubSelectUsing = firstQuery.__subSelectUsing
            for (let i = 0, length = firstSubSelectUsing.length; i < length; i++) {
                const value = firstSubSelectUsing[i]!
                if (!subSelectUsing.includes(value)) {
                    subSelectUsing.push(value)
                }
            }
            const secondSubSelectUsing = secondQuery.__subSelectUsing
            for (let i = 0, length = secondSubSelectUsing.length; i < length; i++) {
                const value = secondSubSelectUsing[i]!
                if (!subSelectUsing.includes(value)) {
                    subSelectUsing.push(value)
                }
            }
            this.__subSelectUsing = subSelectUsing
        } else {
            this.__subSelectUsing = firstQuery.__subSelectUsing || secondQuery.__subSelectUsing
            if (this.__subSelectUsing) {
                this.__subSelectUsing = this.__subSelectUsing.concat()
            }
        }

        createColumnsFrom(this.__sqlBuilder, firstQuery.__columns, this.__columns, new View(''), false)
    }

    override __derive(): this {
        return new CompoundSelectQueryBuilderCopy(this) as this
    }

    __registerRequiredColumnInSelect(sqlBuilder: HasIsValue, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        __registerRequiredColumn(this.__firstQuery, sqlBuilder, requiredColumns, onlyForTablesOrViews)
        __registerRequiredColumn(this.__secondQuery, sqlBuilder, requiredColumns, onlyForTablesOrViews)
    }

    __buildSelectCount(countAll: AnyValueSource, context: SqlBuildContext): string {
        const data = {...this.__asSelectData()} // Ensure any missing initialization and create a copy of the data
        this.__dropPaginationForCount(data)

        const withView = new WithViewImpl(this.__sqlBuilder, 'result_for_count', data)
        const withs: Array<IWithView<any>> = []
        withView.__addWiths(this.__sqlBuilder, withs)
        
        const selectCountData: PlainSelectData = {
            [isSelectQueryObject]: true,
            __type: 'plain',
            __distinct: false,
            __columns: { '': countAll },
            __oneColumn: true,
            __tablesOrViews: [withView],
            __joins: [],
            __where: undefined,
            __groupBy: [],
            __withs: withs,
            __subSelectUsing: this.__subSelectUsing
        }
        return this.__sqlBuilder._buildSelect(selectCountData, context)
    }
    __asSelectData(): SelectData & AbstractSelect {
        if (!this.__withsGenerated) {
            this.__withsGenerated = true
            this.__generateWiths(this.__sqlBuilder, this.__withs)
        }
        return this
    }
    __generateWiths(sqlBuilder: HasIsValue, withs: Array<IWithView<any>>): void {
        const firstQueryWiths = this.__firstQuery.__withs
        for (let i = 0, length = firstQueryWiths.length; i < length; i++) {
            __addWiths(firstQueryWiths[i], sqlBuilder, withs)
        }
        const secondQueryWiths = this.__secondQuery.__withs
        for (let i = 0, length = secondQueryWiths.length; i < length; i++) {
            __addWiths(secondQueryWiths[i], sqlBuilder, withs)
        }
        const orderBy = this.__orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                __addWiths(orderBy[i]!.expression, sqlBuilder, withs)
            }
        }
        __addWiths(this.__limit, sqlBuilder, withs)
        __addWiths(this.__offset, sqlBuilder, withs)
        const customization = this.__customization
        if (customization) {
            __addWiths(customization.beforeWithQuery, sqlBuilder, withs)
            __addWiths(customization.beforeQuery, sqlBuilder, withs)
            __addWiths(customization.afterSelectKeyword, sqlBuilder, withs)
            __addWiths(customization.beforeColumns, sqlBuilder, withs)
            __addWiths(customization.customWindow, sqlBuilder, withs)
            __addWiths(customization.beforeOrderByItems, sqlBuilder, withs)
            __addWiths(customization.afterOrderByItems, sqlBuilder, withs)
            __addWiths(customization.afterQuery, sqlBuilder, withs)
            __addWiths(customization.afterWithQuery, sqlBuilder, withs)
        }
    }
    override __getOldValues(sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        return super.__getOldValues(sqlBuilder) || __getOldValues(this.__firstQuery, sqlBuilder) || __getOldValues(this.__secondQuery, sqlBuilder)
    }
    override __getValuesForInsert(sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        return super.__getValuesForInsert(sqlBuilder) || __getValuesForInsert(this.__firstQuery, sqlBuilder) || __getValuesForInsert(this.__secondQuery, sqlBuilder)
    }
    __isAllowed(sqlBuilder: HasIsValue): boolean {
        let result: boolean
        const subSelectUsing = this.__subSelectUsing
        if (subSelectUsing) {
            for (let i = 0, length = subSelectUsing.length; i < length; i++) {
                result = __asTableOrViewRoot(subSelectUsing[i]!).__isAllowed(sqlBuilder)
                if (!result) {
                    return false
                }
            }
        }
        result = __isAllowed(this.__firstQuery, sqlBuilder)
        if (!result) {
            return false
        }
        result = __isAllowed(this.__secondQuery, sqlBuilder)
        if (!result) {
            return false
        }
        const orderBy = this.__orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const entry = orderBy[i]!
                if (typeof entry.expression !== 'string') {
                    // expression is AnyValueSource | RawFragment<any>; the
                    // generic `__isAllowed` helper duck-types both.
                    result = __isAllowed(entry.expression, sqlBuilder)
                    if (!result) {
                        return false
                    }
                }
            }
        }
        result = __isAllowed(this.__limit, sqlBuilder)
        if (!result) {
            return false
        }
        result = __isAllowed(this.__offset, sqlBuilder)
        if (!result) {
            return false
        }
        if (this.__customization) {
            result = __isAllowed(this.__customization.beforeWithQuery, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.beforeQuery, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.afterSelectKeyword, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.beforeColumns, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.customWindow, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.beforeOrderByItems, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.afterOrderByItems, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.afterQuery, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.afterWithQuery, sqlBuilder)
            if (!result) {
                return false
            }
        }

        return true
    }
    __hasAggregation(sqlBuilder: HasIsValue): boolean {
        if (__isAggregationOfThisQueryOnly(sqlBuilder)) {
            return false // a select used inside another one aggregates its own rows
        }
        // Mirrors `__isAllowed`: a compound select aggregates when either
        // member query (or an order-by / customization expression) does.
        if (__hasAggregation(this.__firstQuery, sqlBuilder) || __hasAggregation(this.__secondQuery, sqlBuilder)) {
            return true
        }
        const orderBy = this.__orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const entry = orderBy[i]!
                if (typeof entry.expression !== 'string' && __hasAggregation(entry.expression, sqlBuilder)) {
                    return true
                }
            }
        }
        if (__hasAggregation(this.__limit, sqlBuilder) || __hasAggregation(this.__offset, sqlBuilder)) {
            return true
        }
        const c = this.__customization
        if (c) {
            if (__hasAggregation(c.beforeWithQuery, sqlBuilder)) { return true }
            if (__hasAggregation(c.beforeQuery, sqlBuilder)) { return true }
            if (__hasAggregation(c.afterSelectKeyword, sqlBuilder)) { return true }
            if (__hasAggregation(c.beforeColumns, sqlBuilder)) { return true }
            if (__hasAggregation(c.customWindow, sqlBuilder)) { return true }
            if (__hasAggregation(c.beforeOrderByItems, sqlBuilder)) { return true }
            if (__hasAggregation(c.afterOrderByItems, sqlBuilder)) { return true }
            if (__hasAggregation(c.afterQuery, sqlBuilder)) { return true }
            if (__hasAggregation(c.afterWithQuery, sqlBuilder)) { return true }
        }
        return false
    }
}

const CompoundSelectQueryBuilderCopy = function CompoundSelectQueryBuilderCopy(this: CompoundSelectQueryBuilder, source: CompoundSelectQueryBuilder) {
    this.__sqlBuilder = source.__sqlBuilder
    this.__columns = source.__columns
    this.__projectOptionalValuesAsNullable = source.__projectOptionalValuesAsNullable
    this.__query = ''
    this.__params = []
    this.__withsGenerated = false
    this[isSelectQueryObject] = true
    this.__orderBy = source.__orderBy
    this.__orderingSiblingsOnly = source.__orderingSiblingsOnly
    this.__limit = source.__limit
    this.__offset = source.__offset
    this.__withs = []
    this.__customization = source.__customization
    this.__oneColumn = source.__oneColumn
    this.__requiredResult = source.__requiredResult
    this.__subSelectUsing = source.__subSelectUsing
    this.__asInlineAggregatedArrayValue = source.__asInlineAggregatedArrayValue
    this.__type = source.__type
    this.__firstQuery = source.__firstQuery
    this.__compoundOperator = source.__compoundOperator
    this.__secondQuery = source.__secondQuery
} as unknown as QueryCopyConstructor<CompoundSelectQueryBuilder>
CompoundSelectQueryBuilderCopy.prototype = CompoundSelectQueryBuilder.prototype