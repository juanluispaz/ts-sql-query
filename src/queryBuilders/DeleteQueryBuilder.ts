import { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, JoinData } from '../sqlBuilders/SqlBuilder.js'
import { hasAggregationQueryColumns, isAllowedQueryColumns, registerTableOrViewWithOfColumns } from '../tables/queryColumns.js'
import type { AnyTableOrView, ForUseInLeftJoin, ITable, IWithView } from '../tables/ITableOrView.js'
import type { DeleteExpression, ExecutableDelete, DeleteCustomization, ComposableCustomizableExecutableDelete, ExecutableDeleteReturning, CustomizableExecutableDeleteProjectableAsNullable } from '../expressions/delete.js'
import { TsSqlQueryExecutionError, QueryExecutionSource } from '../errors/TsSqlError.js'
import { from, resultType, source, type, using } from '../vocabulary/symbols.js'
import { type QueryCopyConstructor, __setQueryMetadata, __resultColumnsOf, facadeConstructorOf, checkRowCount, executeManyRows, executeOneRow, rejectExecution } from './AbstractQueryBuilder.js'
import { AbstractMutationQueryBuilder, MutationData } from './AbstractMutationQueryBuilder.js'
import { __addJoin, __addOnToLastJoin, __addWithsOfJoins, __joinsAreAllowed, __joinsHaveAggregation } from './joins.js'
import type { ILogicalValueSource } from '../typeSystem/base.js'
import { type AlwaysIfValueSource, asAlwaysIfValueSource } from '../typeSystem/logical.js'
import { __asNodeValueSource } from '../nodes/ValueSourceNode.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { type Discovery, addWithsOf, hasAggregationIn, isAllowedIn } from '../nodes/queryPart.js'
import { impl } from '../nodes/impl.js'

/** The data of a delete */
export class DeleteData extends MutationData {
    table: ITable<any>
    where?: AlwaysIfValueSource<any, any> | undefined
    allowNoWhere: boolean
    withs: Array<IWithView<any>> = []
    customization?: DeleteCustomization<any, any> | undefined
    using?: Array<AnyTableOrView> | undefined
    joins?: Array<JoinData> | undefined

    oneColumn?: boolean | undefined

    constructor(sqlBuilder: SqlBuilder, table: ITable<any>, allowNoWhere: boolean) {
        super(sqlBuilder)
        this.table = table
        this.allowNoWhere = allowNoWhere
    }

    buildQuery(): string {
        if (this.query) {
            return this.query
        }
        this.generateWiths()
        this.query = this.sqlBuilder._buildDelete(this, new SqlBuildContext(this.params = []))
        return this.query
    }

    override toSql(_sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        this.generateWiths()
        return this.sqlBuilder._buildDelete(this, context)
    }

    override derive(): this {
        return new DeleteData.Copy(this) as this
    }

    /** The copy constructor of `derive`: see "A query is immutable" in the README of this folder */
    private static readonly Copy = function DeleteDataCopy(this: DeleteData, source: DeleteData) {
        this.sqlBuilder = source.sqlBuilder
        this.columns = source.columns
        this.projectOptionalValuesAsNullable = source.projectOptionalValuesAsNullable
        this.query = ''
        this.params = undefined
        this.withsGenerated = false
        this.table = source.table
        this.where = source.where
        this.allowNoWhere = source.allowNoWhere
        this.withs = []
        this.customization = source.customization
        this.using = source.using
        this.joins = source.joins
        this.oneColumn = source.oneColumn
    } as unknown as QueryCopyConstructor<DeleteData>
    static {
        DeleteData.Copy.prototype = DeleteData.prototype
    }


    override generateWiths(): void {
        if (this.withsGenerated) {
            return
        }
        this.withsGenerated = true
        const sqlBuilder = this.sqlBuilder
        const withs = this.withs
        addWithsOf(this.table, sqlBuilder.discovery, withs)
        const using = this.using
        if (using) {
            for (let i = 0, length = using.length; i < length; i++) {
                addWithsOf(using[i], sqlBuilder.discovery, withs)
            }
        }
        __addWithsOfJoins(this.joins, sqlBuilder.discovery, withs)
        addWithsOf(this.where, sqlBuilder.discovery, withs)
        registerTableOrViewWithOfColumns(this.sqlBuilder.discovery, this.columns, withs)
        const customization = this.customization
        if (customization) {
            addWithsOf(customization.beforeQuery, sqlBuilder.discovery, withs)
            addWithsOf(customization.afterDeleteKeyword, sqlBuilder.discovery, withs)
            addWithsOf(customization.afterQuery, sqlBuilder.discovery, withs)
        }
    }
    override isAllowed(discovery: Discovery): boolean {
        let result = tableOrViewImplOf(this.table).isAllowed(discovery)
        if (!result) {
            return false
        }
        const using = this.using
        if (using) {
            for (let i = 0, length = using.length; i < length; i++) {
                result = tableOrViewImplOf(using[i]!).isAllowed(discovery)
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
        if (this.columns) {
            result = isAllowedQueryColumns(this.columns, discovery)
            if (!result) {
                return false
            }
        }
        if (this.customization) {
            result = isAllowedIn(this.customization.beforeQuery, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.afterDeleteKeyword, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.afterQuery, discovery)
            if (!result) {
                return false
            }
        }

        return true
    }
    override hasAggregation(discovery: Discovery): boolean {
        if (__joinsHaveAggregation(this.joins, discovery)) {
            return true
        }
        if (this.where && __asNodeValueSource(this.where)[impl].hasAggregation(discovery)) {
            return true
        }
        if (this.columns && hasAggregationQueryColumns(this.columns, discovery)) {
            return true
        }
        if (this.customization) {
            if (hasAggregationIn(this.customization.beforeQuery, discovery)) {
                return true
            }
            if (hasAggregationIn(this.customization.afterDeleteKeyword, discovery)) {
                return true
            }
            if (hasAggregationIn(this.customization.afterQuery, discovery)) {
                return true
            }
        }
        return false
    }
}

export class DeleteQueryBuilder extends AbstractMutationQueryBuilder<DeleteData> implements DeleteExpression<any, any, any, any>, ExecutableDelete<any, any>, ComposableCustomizableExecutableDelete<any, any, any, any>, ExecutableDeleteReturning<any, any, any, any>, CustomizableExecutableDeleteProjectableAsNullable<any, any, any> {
    declare [source]: any
    declare [from]: any
    declare [using]: any
    declare [type]: any
    declare [resultType]: any

    protected facadeOf(data: DeleteData): this {
        return new DeleteQueryBuilderOf(data) as this
    }

    executeDelete(min?: number, max?: number): Promise<number> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, [], this[impl].customization)
            let result = this[impl].sqlBuilder._queryRunner.executeQuery('delete', this[impl].query, executionParams).catch((e) => {
                throw new TsSqlQueryExecutionError(source, this[impl].sqlBuilder._queryRunner.getErrorReason(e), e)
            })
            if (min !== undefined || max !== undefined) {
                result = result.then((count) => {
                    checkRowCount(source, count, min, max, 'delete', 'deleted')
                    return count
                })
            }
            return result
        } catch (e) {
            return rejectExecution(this[impl], source, e)
        }
    }
    executeDeleteNoneOrOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, __resultColumnsOf(this[impl].columns, this[impl].sqlBuilder), this[impl].customization)
            return executeOneRow(this[impl], source, executionParams, this[impl].oneColumn, 'deleteReturningOneColumnOneRow', 'deleteReturningOneRow', false)
        } catch (e) {
            return rejectExecution(this[impl], source, e)
        }
    }
    executeDeleteOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, __resultColumnsOf(this[impl].columns, this[impl].sqlBuilder), this[impl].customization)
            return executeOneRow(this[impl], source, executionParams, this[impl].oneColumn, 'deleteReturningOneColumnOneRow', 'deleteReturningOneRow', true)
        } catch (e) {
            return rejectExecution(this[impl], source, e)
        }
    }
    executeDeleteMany(min?: number, max?: number): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, __resultColumnsOf(this[impl].columns, this[impl].sqlBuilder), this[impl].customization)
            let result = executeManyRows(this[impl], source, executionParams, this[impl].oneColumn, 'deleteReturningOneColumnManyRows', 'deleteReturningManyRows')
            if (min !== undefined || max !== undefined) {
                result = result.then((rows) => {
                    checkRowCount(source, rows.length, min, max, 'delete', 'deleted')
                    return rows
                })
            }
            return result
        } catch (e) {
            return rejectExecution(this[impl], source, e)
        }
    }

    where(condition: ILogicalValueSource<any, any>): any {
        const result = this[impl].derive()
        const where = asAlwaysIfValueSource(condition)
        result.where = result.where ? result.where.and(where) : where
        return new DeleteQueryBuilderOf(result)
    }

    using(table: AnyTableOrView): any {
        const result = this[impl].derive()
        const tables = result.using ? result.using.slice() : []
        tables.push(table)
        result.using = tables
        return new DeleteQueryBuilderOf(result)
    }
    join(table: AnyTableOrView): any {
        return new DeleteQueryBuilderOf(__addJoin(this[impl], 'join', table))
    }
    innerJoin(table: AnyTableOrView): any {
        return new DeleteQueryBuilderOf(__addJoin(this[impl], 'innerJoin', table))
    }
    leftJoin(source: ForUseInLeftJoin<any>): any {
        return new DeleteQueryBuilderOf(__addJoin(this[impl], 'leftJoin', source as any))
    }
    leftOuterJoin(source: ForUseInLeftJoin<any>): any {
        return new DeleteQueryBuilderOf(__addJoin(this[impl], 'leftOuterJoin', source as any))
    }
    on(condition: ILogicalValueSource<any, any>): any {
        return new DeleteQueryBuilderOf(__addOnToLastJoin(this[impl], condition))
    }
}

export const DeleteQueryBuilderOf = facadeConstructorOf<DeleteData, DeleteQueryBuilder>(DeleteQueryBuilder)
