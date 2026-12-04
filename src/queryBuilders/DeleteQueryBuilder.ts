import { SqlBuildContext } from '../internal/SqlBuildContext.js'
import type { SqlBuilder, DeleteData, JoinData, ToSql, QueryColumns } from '../sqlBuilders/SqlBuilder.js'
import { hasAggregationQueryColumns, isAllowedQueryColumns } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, ForUseInLeftJoin, IQueryDataDiscovery, HasIsValue, ITable, IWithView } from '../utils/ITableOrView.js'
import { __addWiths, __hasAggregation, __isAllowed } from '../utils/ITableOrView.js'
import type { DeleteExpression, ExecutableDelete, DeleteCustomization, ComposableCustomizableExecutableDelete, ExecutableDeleteReturning, CustomizableExecutableDeleteProjectableAsNullable, DeleteReturningColumns } from '../expressions/delete.js'
import { TsSqlQueryExecutionError, QueryExecutionSource, TsSqlProcessingError } from '../TsSqlError.js'
import { from, resultType, source, type, using } from '../utils/symbols.js'
import { AbstractQueryBuilder, type QueryCopyConstructor, __setQueryMetadata, __resultColumnsOf } from './AbstractQueryBuilder.js'
import type { DBColumn } from '../utils/Column.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { ILogicalValueSource } from '../typeSystem/base.js'
import type { AlwaysIfValueSource } from '../typeSystem/logical.js'
import { asAlwaysIfValueSource } from '../typeSystem/logical.js'
import { __asNodeValueSource, isValueSource } from '../typeSystem/valueSourceFactory.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'

export class DeleteQueryBuilder extends AbstractQueryBuilder implements IQueryDataDiscovery, ToSql, DeleteData, DeleteExpression<any, any, any, any>, ExecutableDelete<any, any>, ComposableCustomizableExecutableDelete<any, any, any, any>, ExecutableDeleteReturning<any, any, any, any>, CustomizableExecutableDeleteProjectableAsNullable<any, any, any> {
    declare [source]: any
    declare [from]: any
    declare [using]: any
    declare [type]: any
    declare [resultType]: any

    __table: ITable<any>
    __where?: AlwaysIfValueSource<any, any> | undefined
    __allowNoWhere: boolean
    __withs: Array<IWithView<any>> = []
    __customization?: DeleteCustomization<any, any> | undefined
    //__columns?: QueryColumns // declared at AbstractQueryBuilder
    __using?: Array<AnyTableOrView> | undefined
    __joins?: Array<JoinData> | undefined

    __oneColumn?: boolean | undefined
    __lastJoin?: JoinData | undefined

    constructor(sqlBuilder: SqlBuilder, table: ITable<any>, allowNoWhere: boolean) {
        super(sqlBuilder)
        this.__table = table
        this.__allowNoWhere = allowNoWhere
    }

    executeDelete(min?: number, max?: number): Promise<number> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, [], this.__customization)
            let result = this.__sqlBuilder._queryRunner.executeQuery('delete', this.__query, executionParams).catch((e) => {
                throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
            })
            if (min !== undefined || max !== undefined) {
                result = result.then((count) => {
                    if (min !== undefined && count < min) {
                        throw new TsSqlQueryExecutionError(source, {reason: 'MINIMUM_ROWS_NOT_REACHED', count, min }, "The delete operation didn't delete the minimum of " + min + " row(s)")
                    }
                    if (max !== undefined && count > max) {
                        throw new TsSqlQueryExecutionError(source, {reason: 'MAXIMUM_ROWS_EXCEEDED', count, max }, "The delete operation deleted more than the maximum of " + max + " row(s)")
                    }
                    return count
                })
            }
            return result
        } catch (e) {
            return this.__rejectExecution(source, e)
        }
    }
    executeDeleteNoneOrOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, __resultColumnsOf(this.__columns, this.__sqlBuilder), this.__customization)
            let result
            if (this.__oneColumn) {
                result = this.__sqlBuilder._queryRunner.executeQuery('deleteReturningOneColumnOneRow', this.__query, executionParams).then((value) => {
                    const valueSource = this.__columns!['result']!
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
                result = this.__sqlBuilder._queryRunner.executeQuery('deleteReturningOneRow', this.__query, executionParams).then((row) => {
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
    executeDeleteOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, __resultColumnsOf(this.__columns, this.__sqlBuilder), this.__customization)
            let result
            if (this.__oneColumn) {
                result = this.__sqlBuilder._queryRunner.executeQuery('deleteReturningOneColumnOneRow', this.__query, executionParams).then((value) => {
                    const valueSource = this.__columns!['result']!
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
                result = this.__sqlBuilder._queryRunner.executeQuery('deleteReturningOneRow', this.__query, executionParams).then((row) => {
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
    executeDeleteMany(min?: number, max?: number): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, __resultColumnsOf(this.__columns, this.__sqlBuilder), this.__customization)
            let result
            if (this.__oneColumn) {
                result = this.__sqlBuilder._queryRunner.executeQuery('deleteReturningOneColumnManyRows', this.__query, executionParams).then((values) => {
                    const valueSource = this.__columns!['result']!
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
                result = this.__sqlBuilder._queryRunner.executeQuery('deleteReturningManyRows', this.__query, executionParams).then((rows) => {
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
            if (min !== undefined || max !== undefined) {
                result = result.then((rows) => {
                    const count = rows.length
                    if (min !== undefined && count < min) {
                        throw new TsSqlQueryExecutionError(source, { reason: 'MINIMUM_ROWS_NOT_REACHED', count, min }, "The delete operation didn't delete the minimum of " + min + " row(s)")
                    }
                    if (max !== undefined && count > max) {
                        throw new TsSqlQueryExecutionError(source, { reason: 'MAXIMUM_ROWS_EXCEEDED', count, max }, "The delete operation deleted more than the maximum of " + max + " row(s)")
                    }
                    return rows
                })
            }
            return result
        } catch (e) {
            return this.__rejectExecution(source, e)
        }
    }
    query(): string {
        this.__finishJoin()
        if (this.__query) {
            return this.__query
        }
        this.__generateWiths()
        this.__query = this.__sqlBuilder._buildDelete(this, new SqlBuildContext(this.__params))
        return this.__query
    }
    params(): any[] {
        this.__finishJoin()
        if (!this.__query) {
            this.query()
        }
        return this.__params
    }

    __toSql(_sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        this.__finishJoin()
        this.__generateWiths()
        return this.__sqlBuilder._buildDelete(this, context)
    }
    __toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this.__toSql(sqlBuilder, context, forceTypeCast)
    }

    override __derive(): this {
        return new DeleteQueryBuilderCopy(this) as this
    }

    where(condition: ILogicalValueSource<any, any>): any {
        const result = this.__derive()
        result.__finishJoin()
        const where = asAlwaysIfValueSource(condition)
        result.__where = result.__where ? result.__where.and(where) : where
        return result
    }

    using(table: AnyTableOrView): any {
        const result = this.__derive()
        result.__finishJoin()
        const tables = result.__using ? result.__using.slice() : []
        tables.push(table)
        result.__using = tables
        return result
    }
    join(table: AnyTableOrView): any {
        return this.__join('join', table)
    }
    innerJoin(table: AnyTableOrView): any {
        return this.__join('innerJoin', table)
    }
    leftJoin(source: ForUseInLeftJoin<any>): any {
        return this.__join('leftJoin', source as any)
    }
    leftOuterJoin(source: ForUseInLeftJoin<any>): any {
        return this.__join('leftOuterJoin', source as any)
    }
    __join(joinType: JoinData['__joinType'], table: AnyTableOrView): any {
        const result = this.__derive()
        result.__finishJoin()
        result.__lastJoin = {
            __joinType: joinType,
            __tableOrView: table
        }
        return result
    }
    on(condition: ILogicalValueSource<any, any>): any {
        const lastJoin = this.__lastJoin
        if (!lastJoin) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }
        const result = this.__derive()
        const on = asAlwaysIfValueSource(condition)
        result.__lastJoin = {
            __joinType: lastJoin.__joinType,
            __tableOrView: lastJoin.__tableOrView,
            __on: lastJoin.__on ? lastJoin.__on.and(on) : on
        }
        return result
    }
    // Moves the join being written to the list of joins; the list is replaced, never changed, because other queries
    // derived from the same one share it
    __finishJoin() {
        const lastJoin = this.__lastJoin
        if (lastJoin) {
            const joins = this.__joins ? this.__joins.slice() : []
            joins.push(lastJoin)
            this.__joins = joins
            this.__lastJoin = undefined
        }
    }

    customizeQuery(customization: DeleteCustomization<any, any>): any {
        const result = this.__derive()
        result.__finishJoin()
        result.__customization = customization
        return result
    }

    returning(columns: DeleteReturningColumns<any>): any {
        const result = this.__derive()
        result.__finishJoin()
        result.__columns = columns as QueryColumns
        return result
    }
    projectingOptionalValuesAsNullable(): any {
        const result = this.__derive()
        result.__projectOptionalValuesAsNullable = true
        return result
    }

    returningOneColumn(column: AnyValueSource): any {
        const result = this.__derive()
        result.__finishJoin()
        result.__oneColumn = true
        result.__columns = { 'result': column }
        return result
    }

    __generateWiths(): void {
        if (this.__withsGenerated) {
            return
        }
        this.__withsGenerated = true
        const sqlBuilder = this.__sqlBuilder
        const withs = this.__withs
        __addWiths(this.__table, sqlBuilder, withs)
        const using = this.__using
        if (using) {
            for (let i = 0, length = using.length; i < length; i++) {
                __addWiths(using[i], sqlBuilder, withs)
            }
        }
        const joins = this.__joins
        if (joins) {
            for (let i = 0, length = joins.length; i < length; i++) {
                const join = joins[i]!
                __addWiths(join.__tableOrView, sqlBuilder, withs)
                __addWiths(join.__on, sqlBuilder, withs)
            }
        }
        __addWiths(this.__where, sqlBuilder, withs)
        this.__registerTableOrViewWithOfColumns(this.__columns, withs)
        const customization = this.__customization
        if (customization) {
            __addWiths(customization.beforeQuery, sqlBuilder, withs)
            __addWiths(customization.afterDeleteKeyword, sqlBuilder, withs)
            __addWiths(customization.afterQuery, sqlBuilder, withs)
        }
    }
    __addWiths(sqlBuilder: HasIsValue, withs: Array<IWithView<any>>): void {
        this.__finishJoin()
        this.__generateWiths()
        const withViews = this.__withs
        for (let i = 0, length = withViews.length; i < length; i++) {
            const withView = withViews[i]!
            __asTableOrViewRoot(withView).__addWiths(sqlBuilder, withs)
        }
    }
    __registerTableOrView(_sqlBuilder: HasIsValue, _requiredTablesOrViews: Set<AnyTableOrView>): void {
        // do nothing because it is not possible to add external dependency
    }
    __registerRequiredColumn(_sqlBuilder: HasIsValue, _requiredColumns: Set<DBColumn>, _onlyForTablesOrViews: Set<AnyTableOrView>): void {
        // do nothing because it is not possible to add external dependency
    }
    __getOldValues(_sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        // old values fake table is not possible to be used here
        return undefined
    }
    __getValuesForInsert(_sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        // values for insert fake table is not possible to be used here
        return undefined
    }
    __isAllowed(sqlBuilder: HasIsValue): boolean {
        let result = __asTableOrViewRoot(this.__table).__isAllowed(sqlBuilder)
        if (!result) {
            return false
        }
        const using = this.__using
        if (using) {
            for (let i = 0, length = using.length; i < length; i++) {
                result = __asTableOrViewRoot(using[i]!).__isAllowed(sqlBuilder)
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
        if (this.__columns) {
            result = isAllowedQueryColumns(this.__columns, sqlBuilder)
            if (!result) {
                return false
            }
        }
        if (this.__customization) {
            result = __isAllowed(this.__customization.beforeQuery, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.afterDeleteKeyword, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.afterQuery, sqlBuilder)
            if (!result) {
                return false
            }
        }

        return true
    }
    __hasAggregation(sqlBuilder: HasIsValue): boolean {
        // Mirrors `__isAllowed`, but tables never carry an aggregate, so only
        // the value-source-bearing clauses are walked (join conditions, where,
        // returning columns, customization fragments).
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
        if (this.__columns && hasAggregationQueryColumns(this.__columns, sqlBuilder)) {
            return true
        }
        if (this.__customization) {
            if (__hasAggregation(this.__customization.beforeQuery, sqlBuilder)) {
                return true
            }
            if (__hasAggregation(this.__customization.afterDeleteKeyword, sqlBuilder)) {
                return true
            }
            if (__hasAggregation(this.__customization.afterQuery, sqlBuilder)) {
                return true
            }
        }
        return false
    }
}

const DeleteQueryBuilderCopy = function DeleteQueryBuilderCopy(this: DeleteQueryBuilder, source: DeleteQueryBuilder) {
    this.__sqlBuilder = source.__sqlBuilder
    this.__columns = source.__columns
    this.__projectOptionalValuesAsNullable = source.__projectOptionalValuesAsNullable
    this.__query = ''
    this.__params = []
    this.__withsGenerated = false
    this.__table = source.__table
    this.__where = source.__where
    this.__allowNoWhere = source.__allowNoWhere
    this.__withs = []
    this.__customization = source.__customization
    this.__using = source.__using
    this.__joins = source.__joins
    this.__oneColumn = source.__oneColumn
    this.__lastJoin = source.__lastJoin
} as unknown as QueryCopyConstructor<DeleteQueryBuilder>
DeleteQueryBuilderCopy.prototype = DeleteQueryBuilder.prototype