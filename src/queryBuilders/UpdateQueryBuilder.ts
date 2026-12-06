import { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import { __getColumnOfObject, type DBColumn } from '../tables/Column.js'
import type { JoinData, QueryColumns, SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import { hasAggregationQueryColumns, isAllowedQueryColumns, getOldValueOfColumns, registerTableOrViewWithOfColumns } from '../tables/queryColumns.js'
import type { AnyTableOrView, ForUseInLeftJoin, ITable, IWithView } from '../tables/ITableOrView.js'
import type { UpdateExpression, ExecutableUpdate, UpdateCustomization, ExecutableUpdateReturning, CustomizableExecutableUpdateReturning, CustomizableExecutableUpdateProjectableAsNullable, UpdateReturningColumns } from '../expressions/update.js'
import { TsSqlQueryExecutionError, QueryExecutionSource, TsSqlProcessingError } from '../errors/TsSqlError.js'
import { from, resultType, source, type, using } from '../vocabulary/symbols.js'
import { __setQueryMetadata, type QueryCopyConstructor, __resultColumnsOf, facadeConstructorOf, checkRowCount, executeManyRows, executeOneRow, rejectExecution } from './AbstractQueryBuilder.js'
import { AbstractSetsQueryBuilder, MutationData } from './AbstractMutationQueryBuilder.js'
import { __addJoin, __addOnToLastJoin, __addWithsOfJoins, __joinsAreAllowed, __joinsHaveAggregation } from './joins.js'
import { __applySets, __copySets, __disallowOtherSets, __disallowSets, __ignoreSets, __keepOnlySets, __listedColumns, IF_HAS_NO_VALUE, IF_HAS_VALUE, IF_NOT_SET, IF_SET, IF_VALUE } from './sets.js'
import { __expandColumnNames, __flattenSets, __flattenShape, __tableWithColumnPaths } from '../tables/columnPaths.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { ILogicalValueSource } from '../typeSystem/base.js'
import { type AlwaysIfValueSource, asAlwaysIfValueSource } from '../typeSystem/logical.js'
import { __isColumn } from '../nodes/nodeQuestions.js'
import { __asNodeValueSource } from '../nodes/ValueSourceNode.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { type Discovery, hasAggregationIn, isAllowedIn, addWithsOf } from '../nodes/queryPart.js'
import { impl } from '../nodes/impl.js'

/** The data of an update */
export class UpdateData extends MutationData {
    table: ITable<any>
    shape?: { [property: string] : DBColumn | string } | undefined
    sets: { [property: string] : any} = {}
    where?: AlwaysIfValueSource<any, any> | undefined
    allowNoWhere: boolean
    withs: Array<IWithView<any>> = []
    customization?: UpdateCustomization<any, any> | undefined
    oldValues?: AnyTableOrView | undefined
    froms?: Array<AnyTableOrView> | undefined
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
        this.query = this.sqlBuilder._buildUpdate(this, new SqlBuildContext(this.params = []))
        return this.query
    }

    override toSql(_sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        this.generateWiths()
        return this.sqlBuilder._buildUpdate(this, context)
    }

    hasColumnsToSet(): boolean {
        const shape = this.shape
        const properties = Object.getOwnPropertyNames(this.sets)
        if (shape) {
            return properties.length > 0
        }
        for (let i = 0, length = properties.length; i < length; i++) {
            if (__getColumnOfObject(this.table, properties[i]!)) {
                return true
            }
        }
        return false
    }
    flattenColumns(columns: any): any {
        return __flattenSets(this.table, this.shape, columns)
    }
    expandColumns(columns: any[]): any[] {
        return __expandColumnNames(this.table, this.shape, columns)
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
        this.table = source.table
        this.shape = source.shape
        this.sets = source.sets
        this.where = source.where
        this.allowNoWhere = source.allowNoWhere
        this.withs = []
        this.customization = source.customization
        this.oldValues = source.oldValues
        this.froms = source.froms
        this.joins = source.joins
        this.oneColumn = source.oneColumn
    } as unknown as QueryCopyConstructor<UpdateData>
    static {
        UpdateData.Copy.prototype = UpdateData.prototype
    }
    setColumns(columns: any, mode: number): any {
        columns = this.flattenColumns(columns)
        if (!columns) {
            return this
        }
        return this.setFlattenedColumns(columns, mode)
    }
    setFlattenedColumns(columns: any, mode: number): any {
        const result = this.derive()
        const sets = result.sets = __copySets(this.sets)
        __applySets(this.sqlBuilder.discovery, sets, this.shape, columns, mode)
        return result
    }
    ignoreColumns(columns: any[], mode: number): any {
        columns = this.expandColumns(columns)
        const result = this.derive()
        const sets = result.sets = __copySets(this.sets)
        __ignoreSets(this.sqlBuilder.discovery, sets, columns, mode)
        return result
    }
    keepOnlyColumns(kept: { [column: string]: any } | undefined, mode: number): any {
        const result = this.derive()
        const sets = result.sets = __copySets(this.sets)
        __keepOnlySets(this.sqlBuilder.discovery, sets, kept, mode)
        return result
    }

    override generateWiths(): void {
        if (this.withsGenerated) {
            return
        }
        this.withsGenerated = true
        const sqlBuilder = this.sqlBuilder
        const withs = this.withs
        addWithsOf(this.table, sqlBuilder.discovery, withs)
        const sets = this.sets
        for (let prop in sets) {
            addWithsOf(sets[prop], sqlBuilder.discovery, withs)
        }
        const froms = this.froms
        if (froms) {
            for (let i = 0, length = froms.length; i < length; i++) {
                addWithsOf(froms[i], sqlBuilder.discovery, withs)
            }
        }
        __addWithsOfJoins(this.joins, sqlBuilder.discovery, withs)
        addWithsOf(this.where, sqlBuilder.discovery, withs)
        registerTableOrViewWithOfColumns(this.sqlBuilder.discovery, this.columns, withs)
        const customization = this.customization
        if (customization) {
            addWithsOf(customization.beforeQuery, sqlBuilder.discovery, withs)
            addWithsOf(customization.afterUpdateKeyword, sqlBuilder.discovery, withs)
            addWithsOf(customization.afterQuery, sqlBuilder.discovery, withs)
        }
    }
    override isAllowed(discovery: Discovery): boolean {
        let result = tableOrViewImplOf(this.table).isAllowed(discovery)
        if (!result) {
            return false
        }
        const sets = this.sets
        for (let prop in sets) {
            const set = sets[prop]!
            const result = isAllowedIn(set, discovery)
            if (!result) {
                return false
            }
        }
        const from = this.froms
        if (from) {
            for (let i = 0, length = from.length; i < length; i++) {
                result = tableOrViewImplOf(from[i]!).isAllowed(discovery)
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
            result = isAllowedIn(this.customization.afterUpdateKeyword, discovery)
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
        const sets = this.sets
        for (let prop in sets) {
            if (hasAggregationIn(sets[prop]!, discovery)) {
                return true
            }
        }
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
            if (hasAggregationIn(this.customization.afterUpdateKeyword, discovery)) {
                return true
            }
            if (hasAggregationIn(this.customization.afterQuery, discovery)) {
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
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, [], this[impl].customization)
            let result: Promise<number>
            if (!this[impl].hasColumnsToSet()) {
                // See README.md, "Executing a query and reading its rows" (nothing to send)
                result = this[impl].sqlBuilder._queryRunner.createResolvedPromise(0)
            } else {
                result = this[impl].sqlBuilder._queryRunner.executeQuery('update', this[impl].query, executionParams).catch((e) => {
                    throw new TsSqlQueryExecutionError(source, this[impl].sqlBuilder._queryRunner.getErrorReason(e), e)
                })
            }

            if (min !== undefined || max !== undefined) {
                result = result.then((count) => {
                    checkRowCount(source, count, min, max, 'update', 'updated')
                    return count
                })
            }
            return result
        } catch (e) {
            return rejectExecution(this[impl], source, e)
        }
    }
    executeUpdateNoneOrOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, __resultColumnsOf(this[impl].columns, this[impl].sqlBuilder), this[impl].customization)
            if (!this[impl].hasColumnsToSet()) {
                return this[impl].sqlBuilder._queryRunner.createResolvedPromise(null)
            }
            return executeOneRow(this[impl], source, executionParams, this[impl].oneColumn, 'updateReturningOneColumnOneRow', 'updateReturningOneRow', false)
        } catch (e) {
            return rejectExecution(this[impl], source, e)
        }
    }
    executeUpdateOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, __resultColumnsOf(this[impl].columns, this[impl].sqlBuilder), this[impl].customization)
            if (!this[impl].hasColumnsToSet()) {
                return this[impl].sqlBuilder._queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, {reason: 'NO_COLUMN_SETS' }, 'No values to update because no column is set'))
            }
            return executeOneRow(this[impl], source, executionParams, this[impl].oneColumn, 'updateReturningOneColumnOneRow', 'updateReturningOneRow', true)
        } catch (e) {
            return rejectExecution(this[impl], source, e)
        }
    }
    executeUpdateMany(min?: number, max?: number): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, __resultColumnsOf(this[impl].columns, this[impl].sqlBuilder), this[impl].customization)
            let result
            if (!this[impl].hasColumnsToSet()) {
                result = this[impl].sqlBuilder._queryRunner.createResolvedPromise<any[]>([])
            } else {
                result = executeManyRows(this[impl], source, executionParams, this[impl].oneColumn, 'updateReturningOneColumnManyRows', 'updateReturningManyRows')
            }

            if (min !== undefined || max !== undefined) {
                result = result.then((rows) => {
                    checkRowCount(source, rows.length, min, max, 'update', 'updated')
                    return rows
                })
            }
            return result
        } catch (e) {
            return rejectExecution(this[impl], source, e)
        }
    }

    shapedAs(shape: any): any {
        const result = this[impl].derive()
        result.shape = __flattenShape(shape)
        return new UpdateQueryBuilderOf(result)
    }
    extendShape(shape: any): any {
        const result = this[impl].derive()
        shape = __flattenShape(shape)
        const currentShape = this[impl].shape
        if (!currentShape) {
            result.shape = shape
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
        result.shape = { ...currentShape, ...shape }
        return new UpdateQueryBuilderOf(result)
    }
    dynamicSet(columns?: any): any {
        columns = this[impl].flattenColumns(columns)
        if (columns) {
            return new UpdateQueryBuilderOf(this[impl].setFlattenedColumns(columns, 0))
        }
        return new UpdateQueryBuilderOf(this[impl].derive())
    }
    override set(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].setColumns(columns, 0))
    }
    override setIfValue(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].setColumns(columns, IF_VALUE))
    }
    override setIfSet(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].setColumns(columns, IF_SET))
    }
    override setIfSetIfValue(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].setColumns(columns, IF_SET | IF_VALUE))
    }
    override setIfNotSet(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].setColumns(columns, IF_NOT_SET))
    }
    override setIfNotSetIfValue(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].setColumns(columns, IF_NOT_SET | IF_VALUE))
    }
    override ignoreIfSet(...columns: any[]): any {
        return new UpdateQueryBuilderOf(this[impl].ignoreColumns(columns, 0))
    }
    override keepOnly(...columns: any[]): any {
        columns = this[impl].expandColumns(columns)
        return new UpdateQueryBuilderOf(this[impl].keepOnlyColumns(__listedColumns(columns), 0))
    }

    override setIfHasValue(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].setColumns(columns, IF_HAS_VALUE))
    }
    override setIfHasValueIfValue(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].setColumns(columns, IF_HAS_VALUE | IF_VALUE))
    }
    override setIfHasNoValue(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].setColumns(columns, IF_HAS_NO_VALUE))
    }
    override setIfHasNoValueIfValue(columns: any): any {
        return new UpdateQueryBuilderOf(this[impl].setColumns(columns, IF_HAS_NO_VALUE | IF_VALUE))
    }
    override ignoreIfHasValue(...columns: any[]): any {
        return new UpdateQueryBuilderOf(this[impl].ignoreColumns(columns, IF_HAS_VALUE))
    }
    override ignoreIfHasNoValue(...columns: any[]): any {
        return new UpdateQueryBuilderOf(this[impl].ignoreColumns(columns, IF_HAS_NO_VALUE))
    }
    override ignoreAnySetWithNoValue(): any {
        return new UpdateQueryBuilderOf(this[impl].keepOnlyColumns(undefined, IF_HAS_NO_VALUE))
    }

    override disallowIfSet(error: string | Error, ...columns: any[]): any {
        __disallowSets(this[impl].sqlBuilder.discovery, error, this[impl].sets, this[impl].expandColumns(columns), IF_SET, undefined)
        return this
    }
    override disallowIfNotSet(error: string | Error, ...columns: any[]): any {
        __disallowSets(this[impl].sqlBuilder.discovery, error, this[impl].sets, this[impl].expandColumns(columns), IF_NOT_SET, undefined)
        return this
    }
    override disallowIfValue(error: string | Error, ...columns: any[]): any {
        __disallowSets(this[impl].sqlBuilder.discovery, error, this[impl].sets, this[impl].expandColumns(columns), IF_HAS_VALUE, undefined)
        return this
    }
    override disallowIfNoValue(error: string | Error, ...columns: any[]): any {
        __disallowSets(this[impl].sqlBuilder.discovery, error, this[impl].sets, this[impl].expandColumns(columns), IF_HAS_NO_VALUE, undefined)
        return this
    }
    override disallowAnyOtherSet(error: string | Error, ...columns: any[]): any {
        const allowed = __listedColumns(this[impl].expandColumns(columns))
        const shape: any = this[impl].shape || __tableWithColumnPaths(this[impl].table)
        __disallowOtherSets(error, this[impl].sets, shape, allowed, undefined)
        return this
    }

    where(condition: ILogicalValueSource<any, any>): any {
        const result = this[impl].derive()
        const where = asAlwaysIfValueSource(condition)
        result.where = result.where ? result.where.and(where) : where
        return new UpdateQueryBuilderOf(result)
    }

    from(table: AnyTableOrView): any {
        const result = this[impl].derive()
        const tables = result.froms ? result.froms.slice() : []
        tables.push(table)
        result.froms = tables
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
        result[impl].oldValues = getOldValueOfColumns(this[impl].sqlBuilder.discovery, columns as QueryColumns)
        return result
    }

    override returningOneColumn(column: AnyValueSource): any {
        const result = super.returningOneColumn(column)
        result[impl].oldValues = __asNodeValueSource(column)[impl].getOldValues(this[impl].sqlBuilder.discovery)
        return result
    }
}

export const UpdateQueryBuilderOf = facadeConstructorOf<UpdateData, UpdateQueryBuilder>(UpdateQueryBuilder)
