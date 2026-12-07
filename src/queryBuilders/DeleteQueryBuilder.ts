import { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, JoinData } from '../sqlBuilders/SqlBuilder.js'
import { hasAggregationQueryColumns, isAllowedQueryColumns, registerTableOrViewWithOfColumns } from '../tables/queryColumns.js'
import type { AnyTableOrView, ForUseInLeftJoin, TableLike, WithViewLike } from '../tables/TableOrViewLike.js'
import { tableOrViewOfLeftJoin } from '../tables/tableOrViewMembers.js'
import type {
    DeleteExpression,
    ExecutableDelete,
    DeleteCustomization,
    ComposableCustomizableExecutableDelete,
    ExecutableDeleteReturning,
    CustomizableExecutableDeleteProjectableAsNullable,
} from '../expressions/delete.js'
import { TsSqlQueryExecutionError, QueryExecutionSource } from '../errors/TsSqlError.js'
import type { from, resultType, source, queryState, using } from '../vocabulary/marks.js'
import {
    type QueryCopyConstructor,
    executionParamsOf,
    resultColumnsOf,
    facadeConstructorOf,
    checkRowCount,
    executeManyRows,
    executeOneRow,
    rejectExecution,
} from './AbstractQueryBuilder.js'
import { AbstractMutationQueryBuilder, MutationData } from './AbstractMutationQueryBuilder.js'
import { addJoin, addOnToLastJoin, addWithsOfJoins, joinsAreAllowed, joinsHaveAggregation } from './joins.js'
import type { LogicalValueSourceLike } from '../typeSystem/base.js'
import { andConditionNode } from '../typeSystem/logical.js'
import type { ValueSourceNode } from '../nodes/ValueSourceNode.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { type Discovery, addWithsOf, hasAggregationIn, isAllowedIn } from '../nodes/queryPart.js'
import { impl } from '../nodes/impl.js'
import { noParamsWritten } from '../nodes/QueryData.js'

/** The data of a delete */
export class DeleteData extends MutationData {
    table: TableLike<any>
    where?: ValueSourceNode | undefined
    allowNoWhere: boolean
    withs: Array<WithViewLike<any>>
    customization?: DeleteCustomization<any, any> | undefined
    using?: Array<AnyTableOrView> | undefined
    joins?: Array<JoinData> | undefined

    oneColumn?: boolean | undefined

    constructor(sqlBuilder: SqlBuilder, table: TableLike<any>, allowNoWhere: boolean) {
        super(sqlBuilder)
        this.table = table
        this.where = undefined
        this.allowNoWhere = allowNoWhere
        this.withs = []
        this.customization = undefined
        this.using = undefined
        this.joins = undefined
        this.oneColumn = undefined
    }

    buildQuery(): string {
        if (this.query) {
            return this.query
        }
        this.generateWiths()
        this.query = this.sqlBuilder._buildDelete(this, new SqlBuildContext((this.params = [])))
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
        this.params = noParamsWritten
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
        addWithsOfJoins(this.joins, sqlBuilder.discovery, withs)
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
        if (!joinsAreAllowed(this.joins, discovery)) {
            return false
        }
        if (this.where) {
            result = this.where.isAllowed(discovery)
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
        if (joinsHaveAggregation(this.joins, discovery)) {
            return true
        }
        if (this.where && this.where.hasAggregation(discovery)) {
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

export class DeleteQueryBuilder
    extends AbstractMutationQueryBuilder<DeleteData>
    implements
        DeleteExpression<any, any, any, any>,
        ExecutableDelete<any, any>,
        ComposableCustomizableExecutableDelete<any, any, any, any>,
        ExecutableDeleteReturning<any, any, any, any>,
        CustomizableExecutableDeleteProjectableAsNullable<any, any, any>
{
    declare [source]: any
    declare [from]: any
    declare [using]: any
    declare [queryState]: any
    declare [resultType]: any

    protected facadeOf(data: DeleteData): this {
        return new DeleteQueryBuilderOf(data) as this
    }

    executeDelete(min?: number, max?: number): Promise<number> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = executionParamsOf(source, this[impl].params, this[impl].sqlBuilder, [], this[impl].customization)
            let result = this[impl].sqlBuilder.queryRunner.executeQuery('delete', this[impl].query, executionParams).catch((e: unknown) => {
                throw new TsSqlQueryExecutionError(source, this[impl].sqlBuilder.queryRunner.getErrorReason(e), e)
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
            const executionParams = executionParamsOf(
                source,
                this[impl].params,
                this[impl].sqlBuilder,
                resultColumnsOf(this[impl].columns, this[impl].sqlBuilder),
                this[impl].customization,
            )
            return executeOneRow(this[impl], source, executionParams, this[impl].oneColumn, 'deleteReturningOneColumnOneRow', 'deleteReturningOneRow', false)
        } catch (e) {
            return rejectExecution(this[impl], source, e)
        }
    }
    executeDeleteOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = executionParamsOf(
                source,
                this[impl].params,
                this[impl].sqlBuilder,
                resultColumnsOf(this[impl].columns, this[impl].sqlBuilder),
                this[impl].customization,
            )
            return executeOneRow(this[impl], source, executionParams, this[impl].oneColumn, 'deleteReturningOneColumnOneRow', 'deleteReturningOneRow', true)
        } catch (e) {
            return rejectExecution(this[impl], source, e)
        }
    }
    executeDeleteMany(min?: number, max?: number): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = executionParamsOf(
                source,
                this[impl].params,
                this[impl].sqlBuilder,
                resultColumnsOf(this[impl].columns, this[impl].sqlBuilder),
                this[impl].customization,
            )
            let result = executeManyRows(
                this[impl],
                source,
                executionParams,
                this[impl].oneColumn,
                'deleteReturningOneColumnManyRows',
                'deleteReturningManyRows',
            )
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

    where(condition: LogicalValueSourceLike<any, any>): any {
        const result = this[impl].derive()
        result.where = andConditionNode(result.where, condition)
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
        return new DeleteQueryBuilderOf(addJoin(this[impl], 'join', table))
    }
    innerJoin(table: AnyTableOrView): any {
        return new DeleteQueryBuilderOf(addJoin(this[impl], 'innerJoin', table))
    }
    leftJoin(source: ForUseInLeftJoin<any>): any {
        return new DeleteQueryBuilderOf(addJoin(this[impl], 'leftJoin', tableOrViewOfLeftJoin(source)))
    }
    leftOuterJoin(source: ForUseInLeftJoin<any>): any {
        return new DeleteQueryBuilderOf(addJoin(this[impl], 'leftOuterJoin', tableOrViewOfLeftJoin(source)))
    }
    on(condition: LogicalValueSourceLike<any, any>): any {
        return new DeleteQueryBuilderOf(addOnToLastJoin(this[impl], condition))
    }
}

export const DeleteQueryBuilderOf = facadeConstructorOf<DeleteData, DeleteQueryBuilder>(DeleteQueryBuilder)
