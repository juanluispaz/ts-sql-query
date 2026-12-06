import { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, JoinData } from '../sqlBuilders/SqlBuilder.js'
import { hasAggregationQueryColumns, isAllowedQueryColumns } from '../tables/queryColumns.js'
import type { AnyTableOrView, ForUseInLeftJoin, ITable, IWithView } from '../tables/ITableOrView.js'
import type { DeleteExpression, ExecutableDelete, DeleteCustomization, ComposableCustomizableExecutableDelete, ExecutableDeleteReturning, CustomizableExecutableDeleteProjectableAsNullable } from '../expressions/delete.js'
import { TsSqlQueryExecutionError, QueryExecutionSource } from '../errors/TsSqlError.js'
import { from, resultType, source, type, using } from '../vocabulary/symbols.js'
import { type QueryCopyConstructor, __setQueryMetadata, __resultColumnsOf, facadeConstructorOf } from './AbstractQueryBuilder.js'
import { AbstractMutationQueryBuilder, MutationData } from './AbstractMutationQueryBuilder.js'
import { __addJoin, __addOnToLastJoin, __addWithsOfJoins, __joinsAreAllowed, __joinsHaveAggregation } from './joins.js'
import type { ILogicalValueSource } from '../typeSystem/base.js'
import { type AlwaysIfValueSource, asAlwaysIfValueSource } from '../typeSystem/logical.js'
import { __asNodeValueSource } from '../nodes/NodeStrategy.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { type Discovery, __addWiths, __hasAggregation, __isAllowed } from '../nodes/queryPart.js'
import { impl } from '../nodes/impl.js'

/** The data of a delete */
export class DeleteData extends MutationData {
    __table: ITable<any>
    __where?: AlwaysIfValueSource<any, any> | undefined
    __allowNoWhere: boolean
    __withs: Array<IWithView<any>> = []
    __customization?: DeleteCustomization<any, any> | undefined
    __using?: Array<AnyTableOrView> | undefined
    __joins?: Array<JoinData> | undefined

    __oneColumn?: boolean | undefined

    constructor(sqlBuilder: SqlBuilder, table: ITable<any>, allowNoWhere: boolean) {
        super(sqlBuilder)
        this.__table = table
        this.__allowNoWhere = allowNoWhere
    }

    buildQuery(): string {
        if (this.query) {
            return this.query
        }
        this.__generateWiths()
        this.query = this.sqlBuilder._buildDelete(this, new SqlBuildContext(this.params = []))
        return this.query
    }

    override toSql(_sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        this.__generateWiths()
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
        this.__table = source.__table
        this.__where = source.__where
        this.__allowNoWhere = source.__allowNoWhere
        this.__withs = []
        this.__customization = source.__customization
        this.__using = source.__using
        this.__joins = source.__joins
        this.__oneColumn = source.__oneColumn
    } as unknown as QueryCopyConstructor<DeleteData>
    static {
        DeleteData.Copy.prototype = DeleteData.prototype
    }


    override __generateWiths(): void {
        if (this.withsGenerated) {
            return
        }
        this.withsGenerated = true
        const sqlBuilder = this.sqlBuilder
        const withs = this.__withs
        __addWiths(this.__table, sqlBuilder.discovery, withs)
        const using = this.__using
        if (using) {
            for (let i = 0, length = using.length; i < length; i++) {
                __addWiths(using[i], sqlBuilder.discovery, withs)
            }
        }
        __addWithsOfJoins(this.__joins, sqlBuilder.discovery, withs)
        __addWiths(this.__where, sqlBuilder.discovery, withs)
        this.registerTableOrViewWithOfColumns(this.columns, withs)
        const customization = this.__customization
        if (customization) {
            __addWiths(customization.beforeQuery, sqlBuilder.discovery, withs)
            __addWiths(customization.afterDeleteKeyword, sqlBuilder.discovery, withs)
            __addWiths(customization.afterQuery, sqlBuilder.discovery, withs)
        }
    }
    override isAllowed(discovery: Discovery): boolean {
        let result = tableOrViewImplOf(this.__table).isAllowed(discovery)
        if (!result) {
            return false
        }
        const using = this.__using
        if (using) {
            for (let i = 0, length = using.length; i < length; i++) {
                result = tableOrViewImplOf(using[i]!).isAllowed(discovery)
                if (!result) {
                    return false
                }
            }
        }
        if (!__joinsAreAllowed(this.__joins, discovery)) {
            return false
        }
        if (this.__where) {
            result = __asNodeValueSource(this.__where).__isAllowed(discovery)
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
        if (this.__customization) {
            result = __isAllowed(this.__customization.beforeQuery, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.afterDeleteKeyword, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.afterQuery, discovery)
            if (!result) {
                return false
            }
        }

        return true
    }
    override hasAggregation(discovery: Discovery): boolean {
        if (__joinsHaveAggregation(this.__joins, discovery)) {
            return true
        }
        if (this.__where && __asNodeValueSource(this.__where).__hasAggregation(discovery)) {
            return true
        }
        if (this.columns && hasAggregationQueryColumns(this.columns, discovery)) {
            return true
        }
        if (this.__customization) {
            if (__hasAggregation(this.__customization.beforeQuery, discovery)) {
                return true
            }
            if (__hasAggregation(this.__customization.afterDeleteKeyword, discovery)) {
                return true
            }
            if (__hasAggregation(this.__customization.afterQuery, discovery)) {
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
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, [], this[impl].__customization)
            let result = this[impl].sqlBuilder._queryRunner.executeQuery('delete', this[impl].query, executionParams).catch((e) => {
                throw new TsSqlQueryExecutionError(source, this[impl].sqlBuilder._queryRunner.getErrorReason(e), e)
            })
            if (min !== undefined || max !== undefined) {
                result = result.then((count) => {
                    this[impl].checkRowCount(source, count, min, max, 'delete', 'deleted')
                    return count
                })
            }
            return result
        } catch (e) {
            return this[impl].rejectExecution(source, e)
        }
    }
    executeDeleteNoneOrOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, __resultColumnsOf(this[impl].columns, this[impl].sqlBuilder), this[impl].__customization)
            return this[impl].executeOneRow(source, executionParams, this[impl].__oneColumn, 'deleteReturningOneColumnOneRow', 'deleteReturningOneRow', false)
        } catch (e) {
            return this[impl].rejectExecution(source, e)
        }
    }
    executeDeleteOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, __resultColumnsOf(this[impl].columns, this[impl].sqlBuilder), this[impl].__customization)
            return this[impl].executeOneRow(source, executionParams, this[impl].__oneColumn, 'deleteReturningOneColumnOneRow', 'deleteReturningOneRow', true)
        } catch (e) {
            return this[impl].rejectExecution(source, e)
        }
    }
    executeDeleteMany(min?: number, max?: number): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, __resultColumnsOf(this[impl].columns, this[impl].sqlBuilder), this[impl].__customization)
            let result = this[impl].executeManyRows(source, executionParams, this[impl].__oneColumn, 'deleteReturningOneColumnManyRows', 'deleteReturningManyRows')
            if (min !== undefined || max !== undefined) {
                result = result.then((rows) => {
                    this[impl].checkRowCount(source, rows.length, min, max, 'delete', 'deleted')
                    return rows
                })
            }
            return result
        } catch (e) {
            return this[impl].rejectExecution(source, e)
        }
    }

    where(condition: ILogicalValueSource<any, any>): any {
        const result = this[impl].derive()
        const where = asAlwaysIfValueSource(condition)
        result.__where = result.__where ? result.__where.and(where) : where
        return new DeleteQueryBuilderOf(result)
    }

    using(table: AnyTableOrView): any {
        const result = this[impl].derive()
        const tables = result.__using ? result.__using.slice() : []
        tables.push(table)
        result.__using = tables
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
