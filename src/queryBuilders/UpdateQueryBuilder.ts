import { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import { __getColumnOfObject, type DBColumn } from '../tables/Column.js'
import type { JoinData, QueryColumns, SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import { hasAggregationQueryColumns, isAllowedQueryColumns } from '../tables/queryColumns.js'
import type { AnyTableOrView, ForUseInLeftJoin, ITable, IWithView } from '../tables/ITableOrView.js'
import type { UpdateExpression, ExecutableUpdate, UpdateCustomization, ExecutableUpdateReturning, CustomizableExecutableUpdateReturning, CustomizableExecutableUpdateProjectableAsNullable, UpdateReturningColumns } from '../expressions/update.js'
import { TsSqlQueryExecutionError, QueryExecutionSource, TsSqlProcessingError } from '../errors/TsSqlError.js'
import { from, resultType, source, type, using } from '../vocabulary/symbols.js'
import { __setQueryMetadata, type QueryCopyConstructor, __resultColumnsOf, facadeConstructorOf } from './AbstractQueryBuilder.js'
import { AbstractSetsQueryBuilder, MutationData } from './AbstractMutationQueryBuilder.js'
import { __addJoin, __addOnToLastJoin, __addWithsOfJoins, __joinsAreAllowed, __joinsHaveAggregation } from './joins.js'
import { __applySets, __copySets, __disallowOtherSets, __disallowSets, __ignoreSets, __keepOnlySets, __listedColumns, IF_HAS_NO_VALUE, IF_HAS_VALUE, IF_NOT_SET, IF_SET, IF_VALUE } from './sets.js'
import { __expandColumnNames, __flattenSets, __flattenShape, __tableWithColumnPaths } from '../tables/columnPaths.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { ILogicalValueSource } from '../typeSystem/base.js'
import { type AlwaysIfValueSource, asAlwaysIfValueSource } from '../typeSystem/logical.js'
import { __isColumn } from '../nodes/nodeQuestions.js'
import { __asNodeValueSource } from '../nodes/NodeStrategy.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { type Discovery, __hasAggregation, __isAllowed, __addWiths } from '../nodes/queryPart.js'
import { impl } from '../nodes/impl.js'

/** The data of an update */
export class UpdateData extends MutationData {
    __table: ITable<any>
    __shape?: { [property: string] : DBColumn | string } | undefined
    __sets: { [property: string] : any} = {}
    __where?: AlwaysIfValueSource<any, any> | undefined
    __allowNoWhere: boolean
    __withs: Array<IWithView<any>> = []
    __customization?: UpdateCustomization<any, any> | undefined
    __oldValues?: AnyTableOrView | undefined
    __froms?: Array<AnyTableOrView> | undefined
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
        this.query = this.sqlBuilder._buildUpdate(this, new SqlBuildContext(this.params = []))
        return this.query
    }

    override toSql(_sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        this.__generateWiths()
        return this.sqlBuilder._buildUpdate(this, context)
    }

    __hasColumnsToSet(): boolean {
        const shape = this.__shape
        const properties = Object.getOwnPropertyNames(this.__sets)
        if (shape) {
            return properties.length > 0
        }
        for (let i = 0, length = properties.length; i < length; i++) {
            if (__getColumnOfObject(this.__table, properties[i]!)) {
                return true
            }
        }
        return false
    }
    __flattenColumns(columns: any): any {
        return __flattenSets(this.__table, this.__shape, columns)
    }
    __expandColumns(columns: any[]): any[] {
        return __expandColumnNames(this.__table, this.__shape, columns)
    }
    override derive(): this {
        return new UpdateData.Copy(this) as this
    }

    /** The copy constructor of `derive`: see "A query is immutable" in the README of this folder */
    private static readonly Copy = function UpdateDataCopy(this: UpdateData, source: UpdateData) {
        this.sqlBuilder = source.sqlBuilder
        this.columns = source.columns
        this.projectOptionalValuesAsNullable = source.projectOptionalValuesAsNullable
        this.query = ''
        this.params = undefined
        this.withsGenerated = false
        this.__table = source.__table
        this.__shape = source.__shape
        this.__sets = source.__sets
        this.__where = source.__where
        this.__allowNoWhere = source.__allowNoWhere
        this.__withs = []
        this.__customization = source.__customization
        this.__oldValues = source.__oldValues
        this.__froms = source.__froms
        this.__joins = source.__joins
        this.__oneColumn = source.__oneColumn
    } as unknown as QueryCopyConstructor<UpdateData>
    static {
        UpdateData.Copy.prototype = UpdateData.prototype
    }
    __setColumns(columns: any, mode: number): any {
        columns = this.__flattenColumns(columns)
        if (!columns) {
            return this
        }
        return this.__setFlattenedColumns(columns, mode)
    }
    __setFlattenedColumns(columns: any, mode: number): any {
        const result = this.derive()
        const sets = result.__sets = __copySets(this.__sets)
        __applySets(this.sqlBuilder.discovery, sets, this.__shape, columns, mode)
        return result
    }
    __ignoreColumns(columns: any[], mode: number): any {
        columns = this.__expandColumns(columns)
        const result = this.derive()
        const sets = result.__sets = __copySets(this.__sets)
        __ignoreSets(this.sqlBuilder.discovery, sets, columns, mode)
        return result
    }
    __keepOnlyColumns(kept: { [column: string]: any } | undefined, mode: number): any {
        const result = this.derive()
        const sets = result.__sets = __copySets(this.__sets)
        __keepOnlySets(this.sqlBuilder.discovery, sets, kept, mode)
        return result
    }

    override __generateWiths(): void {
        if (this.withsGenerated) {
            return
        }
        this.withsGenerated = true
        const sqlBuilder = this.sqlBuilder
        const withs = this.__withs
        __addWiths(this.__table, sqlBuilder.discovery, withs)
        const sets = this.__sets
        for (let prop in sets) {
            __addWiths(sets[prop], sqlBuilder.discovery, withs)
        }
        const froms = this.__froms
        if (froms) {
            for (let i = 0, length = froms.length; i < length; i++) {
                __addWiths(froms[i], sqlBuilder.discovery, withs)
            }
        }
        __addWithsOfJoins(this.__joins, sqlBuilder.discovery, withs)
        __addWiths(this.__where, sqlBuilder.discovery, withs)
        this.registerTableOrViewWithOfColumns(this.columns, withs)
        const customization = this.__customization
        if (customization) {
            __addWiths(customization.beforeQuery, sqlBuilder.discovery, withs)
            __addWiths(customization.afterUpdateKeyword, sqlBuilder.discovery, withs)
            __addWiths(customization.afterQuery, sqlBuilder.discovery, withs)
        }
    }
    override isAllowed(discovery: Discovery): boolean {
        let result = tableOrViewImplOf(this.__table).isAllowed(discovery)
        if (!result) {
            return false
        }
        const sets = this.__sets
        for (let prop in sets) {
            const set = sets[prop]!
            const result = __isAllowed(set, discovery)
            if (!result) {
                return false
            }
        }
        const from = this.__froms
        if (from) {
            for (let i = 0, length = from.length; i < length; i++) {
                result = tableOrViewImplOf(from[i]!).isAllowed(discovery)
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
            result = __isAllowed(this.__customization.afterUpdateKeyword, discovery)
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
        const sets = this.__sets
        for (let prop in sets) {
            if (__hasAggregation(sets[prop]!, discovery)) {
                return true
            }
        }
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
            if (__hasAggregation(this.__customization.afterUpdateKeyword, discovery)) {
                return true
            }
            if (__hasAggregation(this.__customization.afterQuery, discovery)) {
                return true
            }
        }
        return false
    }
}

export class UpdateQueryBuilder extends AbstractSetsQueryBuilder<UpdateData> implements UpdateExpression<any, any, any, any, any, any>, ExecutableUpdate<any, any>, ExecutableUpdateReturning<any, any, any, any>, CustomizableExecutableUpdateReturning<any, any, any, any>, CustomizableExecutableUpdateProjectableAsNullable<any, any, any> {
    declare [source]: any
    declare [from]: any
    declare [using]: any
    declare [type]: any
    declare [resultType]: any

    protected facadeOf(data: UpdateData): this {
        return new UpdateQueryBuilderOf(data) as this
    }

    executeUpdate(min?: number, max?: number): Promise<number> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, [], this[impl].__customization)
            let result: Promise<number>
            if (!this[impl].__hasColumnsToSet()) {
                // See README.md, "Executing a query and reading its rows" (nothing to send)
                result = this[impl].sqlBuilder._queryRunner.createResolvedPromise(0)
            } else {
                result = this[impl].sqlBuilder._queryRunner.executeQuery('update', this[impl].query, executionParams).catch((e) => {
                    throw new TsSqlQueryExecutionError(source, this[impl].sqlBuilder._queryRunner.getErrorReason(e), e)
                })
            }

            if (min !== undefined || max !== undefined) {
                result = result.then((count) => {
                    this[impl].checkRowCount(source, count, min, max, 'update', 'updated')
                    return count
                })
            }
            return result
        } catch (e) {
            return this[impl].rejectExecution(source, e)
        }
    }
    executeUpdateNoneOrOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, __resultColumnsOf(this[impl].columns, this[impl].sqlBuilder), this[impl].__customization)
            if (!this[impl].__hasColumnsToSet()) {
                return this[impl].sqlBuilder._queryRunner.createResolvedPromise(null)
            }
            return this[impl].executeOneRow(source, executionParams, this[impl].__oneColumn, 'updateReturningOneColumnOneRow', 'updateReturningOneRow', false)
        } catch (e) {
            return this[impl].rejectExecution(source, e)
        }
    }
    executeUpdateOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, __resultColumnsOf(this[impl].columns, this[impl].sqlBuilder), this[impl].__customization)
            if (!this[impl].__hasColumnsToSet()) {
                return this[impl].sqlBuilder._queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, {reason: 'NO_COLUMN_SETS' }, 'No values to update because no column is set'))
            }
            return this[impl].executeOneRow(source, executionParams, this[impl].__oneColumn, 'updateReturningOneColumnOneRow', 'updateReturningOneRow', true)
        } catch (e) {
            return this[impl].rejectExecution(source, e)
        }
    }
    executeUpdateMany(min?: number, max?: number): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, __resultColumnsOf(this[impl].columns, this[impl].sqlBuilder), this[impl].__customization)
            let result
            if (!this[impl].__hasColumnsToSet()) {
                result = this[impl].sqlBuilder._queryRunner.createResolvedPromise<any[]>([])
            } else {
                result = this[impl].executeManyRows(source, executionParams, this[impl].__oneColumn, 'updateReturningOneColumnManyRows', 'updateReturningManyRows')
            }

            if (min !== undefined || max !== undefined) {
                result = result.then((rows) => {
                    this[impl].checkRowCount(source, rows.length, min, max, 'update', 'updated')
                    return rows
                })
            }
            return result
        } catch (e) {
            return this[impl].rejectExecution(source, e)
        }
    }

    shapedAs(shape: any): any {
        const result = this[impl].derive()
        result.__shape = __flattenShape(shape)
        return new UpdateQueryBuilderOf(result)
    }
    extendShape(shape: any): any {
        const result = this[impl].derive()
        shape = __flattenShape(shape)
        const currentShape = this[impl].__shape
        if (!currentShape) {
            result.__shape = shape
            return new UpdateQueryBuilderOf(result)
        }
        const properties = Object.getOwnPropertyNames(shape)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            const value = shape[property]
            // It will review only the properties that can be used as shape, skipping the other one to allow more complex usages
            if (typeof value === 'string' || __isColumn(value)) {
                const currentShapeValue = currentShape[property]
                if (typeof currentShapeValue === 'string' || __isColumn(currentShapeValue)) {
                    throw new TsSqlProcessingError({ reason: 'INVALID_SHAPE_OVERRIDE', property }, 'You cannot override the previously defined shape property with name ' + property)
                }
            }
        }
        result.__shape = { ...currentShape, ...shape }
        return new UpdateQueryBuilderOf(result)
    }
    dynamicSet(columns?: any): any {
        columns = this[impl].__flattenColumns(columns)
        if (columns) {
            return new UpdateQueryBuilderOf(this[impl].__setFlattenedColumns(columns, 0))
        }
        return new UpdateQueryBuilderOf(this[impl].derive())
    }
    override set(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].__setColumns(columns, 0))
    }
    override setIfValue(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].__setColumns(columns, IF_VALUE))
    }
    override setIfSet(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].__setColumns(columns, IF_SET))
    }
    override setIfSetIfValue(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].__setColumns(columns, IF_SET | IF_VALUE))
    }
    override setIfNotSet(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].__setColumns(columns, IF_NOT_SET))
    }
    override setIfNotSetIfValue(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].__setColumns(columns, IF_NOT_SET | IF_VALUE))
    }
    override ignoreIfSet(...columns: any[]): any {
        return new UpdateQueryBuilderOf(this[impl].__ignoreColumns(columns, 0))
    }
    override keepOnly(...columns: any[]): any {
        columns = this[impl].__expandColumns(columns)
        return new UpdateQueryBuilderOf(this[impl].__keepOnlyColumns(__listedColumns(columns), 0))
    }

    override setIfHasValue(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].__setColumns(columns, IF_HAS_VALUE))
    }
    override setIfHasValueIfValue(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].__setColumns(columns, IF_HAS_VALUE | IF_VALUE))
    }
    override setIfHasNoValue(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].__setColumns(columns, IF_HAS_NO_VALUE))
    }
    override setIfHasNoValueIfValue(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].__setColumns(columns, IF_HAS_NO_VALUE | IF_VALUE))
    }
    override ignoreIfHasValue(...columns: any[]): any {
        return new UpdateQueryBuilderOf(this[impl].__ignoreColumns(columns, IF_HAS_VALUE))
    }
    override ignoreIfHasNoValue(...columns: any[]): any {
        return new UpdateQueryBuilderOf(this[impl].__ignoreColumns(columns, IF_HAS_NO_VALUE))
    }
    override ignoreAnySetWithNoValue(): any {
        return new UpdateQueryBuilderOf(this[impl].__keepOnlyColumns(undefined, IF_HAS_NO_VALUE))
    }

    override disallowIfSet(error: string | Error, ...columns: any[]): any {
        __disallowSets(this[impl].sqlBuilder.discovery, error, this[impl].__sets, this[impl].__expandColumns(columns), IF_SET, undefined)
        return this
    }
    override disallowIfNotSet(error: string | Error, ...columns: any[]): any {
        __disallowSets(this[impl].sqlBuilder.discovery, error, this[impl].__sets, this[impl].__expandColumns(columns), IF_NOT_SET, undefined)
        return this
    }
    override disallowIfValue(error: string | Error, ...columns: any[]): any {
        __disallowSets(this[impl].sqlBuilder.discovery, error, this[impl].__sets, this[impl].__expandColumns(columns), IF_HAS_VALUE, undefined)
        return this
    }
    override disallowIfNoValue(error: string | Error, ...columns: any[]): any {
        __disallowSets(this[impl].sqlBuilder.discovery, error, this[impl].__sets, this[impl].__expandColumns(columns), IF_HAS_NO_VALUE, undefined)
        return this
    }
    override disallowAnyOtherSet(error: string | Error, ...columns: any[]): any {
        const allowed = __listedColumns(this[impl].__expandColumns(columns))
        const shape: any = this[impl].__shape || __tableWithColumnPaths(this[impl].__table)
        __disallowOtherSets(error, this[impl].__sets, shape, allowed, undefined)
        return this
    }

    where(condition: ILogicalValueSource<any, any>): any {
        const result = this[impl].derive()
        const where = asAlwaysIfValueSource(condition)
        result.__where = result.__where ? result.__where.and(where) : where
        return new UpdateQueryBuilderOf(result)
    }

    from(table: AnyTableOrView): any {
        const result = this[impl].derive()
        const tables = result.__froms ? result.__froms.slice() : []
        tables.push(table)
        result.__froms = tables
        return new UpdateQueryBuilderOf(result)
    }
    join(table: AnyTableOrView): any {
        return new UpdateQueryBuilderOf(__addJoin(this[impl], 'join', table))
    }
    innerJoin(table: AnyTableOrView): any {
        return new UpdateQueryBuilderOf(__addJoin(this[impl], 'innerJoin', table))
    }
    leftJoin(source: ForUseInLeftJoin<any>): any {
        return new UpdateQueryBuilderOf(__addJoin(this[impl], 'leftJoin', source as any))
    }
    leftOuterJoin(source: ForUseInLeftJoin<any>): any {
        return new UpdateQueryBuilderOf(__addJoin(this[impl], 'leftOuterJoin', source as any))
    }
    on(condition: ILogicalValueSource<any, any>): any {
        return new UpdateQueryBuilderOf(__addOnToLastJoin(this[impl], condition))
    }

    override returning(columns: UpdateReturningColumns<any>): any {
        const result = super.returning(columns)
        result[impl].__oldValues = this[impl].getOldValueOfColumns(columns as QueryColumns)
        return result
    }

    override returningOneColumn(column: AnyValueSource): any {
        const result = super.returningOneColumn(column)
        result[impl].__oldValues = __asNodeValueSource(column).__getOldValues(this[impl].sqlBuilder.discovery)
        return result
    }
}

export const UpdateQueryBuilderOf = facadeConstructorOf<UpdateData, UpdateQueryBuilder>(UpdateQueryBuilder)
