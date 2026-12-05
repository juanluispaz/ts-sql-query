import { SqlBuildContext } from '../internal/SqlBuildContext.js'
import { __getColumnOfObject } from '../utils/Column.js'
import type { JoinData, QueryColumns, SqlBuilder, ToSql, UpdateData } from '../sqlBuilders/SqlBuilder.js'
import { hasAggregationQueryColumns, isAllowedQueryColumns } from '../sqlBuilders/queryColumns.js'
import type { AnyTableOrView, ForUseInLeftJoin, IQueryDataDiscovery, HasIsValue, ITable, IWithView } from '../utils/ITableOrView.js'
import { __hasAggregation, __isAllowed } from '../utils/queryDataDiscovery.js'
import type { UpdateExpression, ExecutableUpdate, UpdateCustomization, ExecutableUpdateReturning, CustomizableExecutableUpdateReturning, CustomizableExecutableUpdateProjectableAsNullable, UpdateReturningColumns } from '../expressions/update.js'
import { TsSqlQueryExecutionError, QueryExecutionSource, TsSqlProcessingError } from '../TsSqlError.js'
import { from, resultType, source, type, using } from '../utils/symbols.js'
import { __addWiths } from '../utils/queryDataDiscovery.js'
import { __setQueryMetadata, type QueryCopyConstructor, __resultColumnsOf } from './AbstractQueryBuilder.js'
import { AbstractSetsQueryBuilder } from './AbstractMutationQueryBuilder.js'
import { __applySets, __copySets, __disallowOtherSets, __disallowSets, __ignoreSets, __keepOnlySets, __listedColumns, IF_HAS_NO_VALUE, IF_HAS_VALUE, IF_NOT_SET, IF_SET, IF_VALUE } from './sets.js'
import type { DBColumn } from '../utils/Column.js'
import { __expandColumnNames, __flattenSets, __flattenShape, __tableWithColumnPaths } from '../utils/columnPaths.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { ILogicalValueSource } from '../typeSystem/base.js'
import type { AlwaysIfValueSource } from '../typeSystem/logical.js'
import { asAlwaysIfValueSource } from '../typeSystem/logical.js'
import { __isColumn, __asNodeValueSource } from '../typeSystem/valueSourceFactory.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'

export class UpdateQueryBuilder extends AbstractSetsQueryBuilder implements IQueryDataDiscovery, ToSql, UpdateData, UpdateExpression<any, any, any, any, any, any>, ExecutableUpdate<any, any>, ExecutableUpdateReturning<any, any, any, any>, CustomizableExecutableUpdateReturning<any, any, any, any>, CustomizableExecutableUpdateProjectableAsNullable<any, any, any> {
    declare [source]: any
    declare [from]: any
    declare [using]: any
    declare [type]: any
    declare [resultType]: any

    __table: ITable<any>
    __shape?: { [property: string] : DBColumn | string } | undefined
    __sets: { [property: string] : any} = {}
    __where?: AlwaysIfValueSource<any, any> | undefined
    __allowNoWhere: boolean
    __withs: Array<IWithView<any>> = []
    __customization?: UpdateCustomization<any, any> | undefined
    //__columns?: QueryColumns // declared at AbstractQueryBuilder
    __oldValues?: AnyTableOrView | undefined
    __froms?: Array<AnyTableOrView> | undefined
    __joins?: Array<JoinData> | undefined

    __oneColumn?: boolean | undefined
    __lastJoin?: JoinData | undefined

    constructor(sqlBuilder: SqlBuilder, table: ITable<any>, allowNoWhere: boolean) {
        super(sqlBuilder)
        this.__table = table
        this.__allowNoWhere = allowNoWhere
    }

    executeUpdate(min?: number, max?: number): Promise<number> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, [], this.__customization)
            let result: Promise<number>
            if (!this.__hasColumnsToSet()) {
                // Nothing to update, nothing to set: resolve 0 without touching the
                // database. The `min`/`max` guard below still runs against the count of 0.
                result = this.__sqlBuilder._queryRunner.createResolvedPromise(0)
            } else {
                result = this.__sqlBuilder._queryRunner.executeQuery('update', this.__query, executionParams).catch((e) => {
                    throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
                })
            }

            if (min !== undefined || max !== undefined) {
                result = result.then((count) => {
                    this.__checkRowCount(source, count, min, max, 'update', 'updated')
                    return count
                })
            }
            return result
        } catch (e) {
            return this.__rejectExecution(source, e)
        }
    }
    executeUpdateNoneOrOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, __resultColumnsOf(this.__columns, this.__sqlBuilder), this.__customization)
            if (!this.__hasColumnsToSet()) {
                // Nothing to update, nothing to set
                return this.__sqlBuilder._queryRunner.createResolvedPromise(null)
            }
            return this.__executeOneRow(source, executionParams, this.__oneColumn, 'updateReturningOneColumnOneRow', 'updateReturningOneRow', false)
        } catch (e) {
            return this.__rejectExecution(source, e)
        }
    }
    executeUpdateOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, __resultColumnsOf(this.__columns, this.__sqlBuilder), this.__customization)
            if (!this.__hasColumnsToSet()) {
                // Nothing to update, nothing to set
                return this.__sqlBuilder._queryRunner.createResolvedPromise(null).then(() => {
                    throw new TsSqlQueryExecutionError(source, {reason: 'NO_COLUMN_SETS' }, 'No values to update due no sets')
                })
            }
            return this.__executeOneRow(source, executionParams, this.__oneColumn, 'updateReturningOneColumnOneRow', 'updateReturningOneRow', true)
        } catch (e) {
            return this.__rejectExecution(source, e)
        }
    }
    executeUpdateMany(min?: number, max?: number): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, __resultColumnsOf(this.__columns, this.__sqlBuilder), this.__customization)
            let result
            if (!this.__hasColumnsToSet()) {
                // Nothing to update, nothing to set: resolve [] without touching the
                // database. The `min`/`max` guard below still runs against the count of 0.
                result = this.__sqlBuilder._queryRunner.createResolvedPromise([] as any[])
            } else {
                result = this.__executeManyRows(source, executionParams, this.__oneColumn, 'updateReturningOneColumnManyRows', 'updateReturningManyRows')
            }

            if (min !== undefined || max !== undefined) {
                result = result.then((rows) => {
                    this.__checkRowCount(source, rows.length, min, max, 'update', 'updated')
                    return rows
                })
            }
            return result
        } catch (e) {
            return this.__rejectExecution(source, e)
        }
    }
    override query(): string {
        if (this.__query) {
            return this.__query
        }
        this.__generateWiths()
        this.__query = this.__sqlBuilder._buildUpdate(this, new SqlBuildContext(this.__params))
        return this.__query
    }

    override __toSql(_sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        this.__generateWiths()
        return this.__sqlBuilder._buildUpdate(this, context)
    }

    __hasColumnsToSet(): boolean {
        const shape = this.__shape
        const properties = Object.getOwnPropertyNames(this.__sets)
        if (shape) {
            return properties.length > 0
        }
        // The object can have other properties, that aren't part of the query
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
    override __derive(): this {
        return new UpdateQueryBuilderCopy(this) as this
    }

    shapedAs(shape: any): any {
        const result = this.__derive()
        result.__finishJoin()
        result.__shape = __flattenShape(shape)
        return result
    }
    extendShape(shape: any): any {
        const result = this.__derive()
        result.__finishJoin()
        shape = __flattenShape(shape)
        const currentShape = this.__shape
        if (!currentShape) {
            result.__shape = shape
            return result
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
        return result
    }
    dynamicSet(columns?: any): any {
        columns = this.__flattenColumns(columns)
        if (columns) {
            return this.set(columns)
        }
        const result = this.__derive()
        result.__finishJoin()
        return result
    }
    override set(columns: any): any {
        return this.__setColumns(columns, 0)
    }
    override setIfValue(columns: any): any {
        return this.__setColumns(columns, IF_VALUE)
    }
    override setIfSet(columns: any): any {
        return this.__setColumns(columns, IF_SET)
    }
    override setIfSetIfValue(columns: any): any {
        return this.__setColumns(columns, IF_SET | IF_VALUE)
    }
    override setIfNotSet(columns: any): any {
        return this.__setColumns(columns, IF_NOT_SET)
    }
    override setIfNotSetIfValue(columns: any): any {
        return this.__setColumns(columns, IF_NOT_SET | IF_VALUE)
    }
    override ignoreIfSet(...columns: any[]): any {
        return this.__ignoreColumns(columns, 0)
    }
    override keepOnly(...columns: any[]): any {
        columns = this.__expandColumns(columns)
        return this.__keepOnlyColumns(__listedColumns(columns), 0)
    }

    override setIfHasValue(columns: any): any {
        return this.__setColumns(columns, IF_HAS_VALUE)
    }
    override setIfHasValueIfValue(columns: any): any {
        return this.__setColumns(columns, IF_HAS_VALUE | IF_VALUE)
    }
    override setIfHasNoValue(columns: any): any {
        return this.__setColumns(columns, IF_HAS_NO_VALUE)
    }
    override setIfHasNoValueIfValue(columns: any): any {
        return this.__setColumns(columns, IF_HAS_NO_VALUE | IF_VALUE)
    }
    override ignoreIfHasValue(...columns: any[]): any {
        return this.__ignoreColumns(columns, IF_HAS_VALUE)
    }
    override ignoreIfHasNoValue(...columns: any[]): any {
        return this.__ignoreColumns(columns, IF_HAS_NO_VALUE)
    }
    override ignoreAnySetWithNoValue(): any {
        return this.__keepOnlyColumns(undefined, IF_HAS_NO_VALUE)
    }
    __setColumns(columns: any, mode: number): any {
        columns = this.__flattenColumns(columns)
        if (!columns) {
            return this
        }
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        __applySets(this.__sqlBuilder, sets, this.__shape, columns, mode)
        return result
    }
    __ignoreColumns(columns: any[], mode: number): any {
        columns = this.__expandColumns(columns)
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        __ignoreSets(this.__sqlBuilder, sets, columns, mode)
        return result
    }
    __keepOnlyColumns(kept: { [column: string]: any } | undefined, mode: number): any {
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        __keepOnlySets(this.__sqlBuilder, sets, kept, mode)
        return result
    }

    override disallowIfSet(error: string | Error, ...columns: any[]): any {
        __disallowSets(this.__sqlBuilder, error, this.__sets, this.__expandColumns(columns), IF_SET, undefined)
        return this
    }
    override disallowIfNotSet(error: string | Error, ...columns: any[]): any {
        __disallowSets(this.__sqlBuilder, error, this.__sets, this.__expandColumns(columns), IF_NOT_SET, undefined)
        return this
    }
    override disallowIfValue(error: string | Error, ...columns: any[]): any {
        __disallowSets(this.__sqlBuilder, error, this.__sets, this.__expandColumns(columns), IF_HAS_VALUE, undefined)
        return this
    }
    override disallowIfNoValue(error: string | Error, ...columns: any[]): any {
        __disallowSets(this.__sqlBuilder, error, this.__sets, this.__expandColumns(columns), IF_HAS_NO_VALUE, undefined)
        return this
    }
    override disallowAnyOtherSet(error: string | Error, ...columns: any[]): any {
        const allowed = __listedColumns(this.__expandColumns(columns))
        const shape: any = this.__shape || __tableWithColumnPaths(this.__table)
        __disallowOtherSets(error, this.__sets, shape, allowed, undefined)
        return this
    }

    where(condition: ILogicalValueSource<any, any>): any {
        const result = this.__derive()
        result.__finishJoin()
        const where = asAlwaysIfValueSource(condition)
        result.__where = result.__where ? result.__where.and(where) : where
        return result
    }

    from(table: AnyTableOrView): any {
        const result = this.__derive()
        result.__finishJoin()
        const tables = result.__froms ? result.__froms.slice() : []
        tables.push(table)
        result.__froms = tables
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

    customizeQuery(customization: UpdateCustomization<any, any>): any {
        const result = this.__derive()
        result.__finishJoin()
        result.__customization = customization
        return result
    }

    returning(columns: UpdateReturningColumns<any>): any {
        const result = this.__derive()
        result.__finishJoin()
        result.__columns = columns as QueryColumns
        result.__oldValues = this.__getOldValueOfColumns(columns as QueryColumns)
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
        result.__oldValues = __asNodeValueSource(column).__getOldValues(this.__sqlBuilder)
        return result
    }

    __generateWiths(): void {
        this.__finishJoin()
        if (this.__withsGenerated) {
            return
        }
        this.__withsGenerated = true
        const sqlBuilder = this.__sqlBuilder
        const withs = this.__withs
        __addWiths(this.__table, sqlBuilder, withs)
        const sets = this.__sets
        for (let prop in sets) {
            __addWiths(sets[prop], sqlBuilder, withs)
        }
        const froms = this.__froms
        if (froms) {
            for (let i = 0, length = froms.length; i < length; i++) {
                __addWiths(froms[i], sqlBuilder, withs)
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
            __addWiths(customization.afterUpdateKeyword, sqlBuilder, withs)
            __addWiths(customization.afterQuery, sqlBuilder, withs)
        }
    }
    __addWiths(sqlBuilder: HasIsValue, withs: Array<IWithView<any>>): void {
        this.__generateWiths()
        const withViews = this.__withs
        for (let i = 0, length = withViews.length; i < length; i++) {
            const withView = withViews[i]!
            __asTableOrViewRoot(withView).__addWiths(sqlBuilder, withs)
        }
    }
    __isAllowed(sqlBuilder: HasIsValue): boolean {
        let result = __asTableOrViewRoot(this.__table).__isAllowed(sqlBuilder)
        if (!result) {
            return false
        }
        const sets = this.__sets
        for (let prop in sets) {
            const set = sets[prop]!
            const result = __isAllowed(set, sqlBuilder)
            if (!result) {
                return false
            }
        }
        const from = this.__froms
        if (from) {
            for (let i = 0, length = from.length; i < length; i++) {
                result = __asTableOrViewRoot(from[i]!).__isAllowed(sqlBuilder)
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
            result = __isAllowed(this.__customization.afterUpdateKeyword, sqlBuilder)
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
        // Mirrors `__isAllowed`, skipping the tables (which never carry an
        // aggregate): the set values, join conditions, where, returning
        // columns and customization fragments are the value-source clauses.
        const sets = this.__sets
        for (let prop in sets) {
            if (__hasAggregation(sets[prop]!, sqlBuilder)) {
                return true
            }
        }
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
            if (__hasAggregation(this.__customization.afterUpdateKeyword, sqlBuilder)) {
                return true
            }
            if (__hasAggregation(this.__customization.afterQuery, sqlBuilder)) {
                return true
            }
        }
        return false
    }
}

const UpdateQueryBuilderCopy = function UpdateQueryBuilderCopy(this: UpdateQueryBuilder, source: UpdateQueryBuilder) {
    this.__sqlBuilder = source.__sqlBuilder
    this.__columns = source.__columns
    this.__projectOptionalValuesAsNullable = source.__projectOptionalValuesAsNullable
    this.__query = ''
    this.__params = []
    this.__withsGenerated = false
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
    this.__lastJoin = source.__lastJoin
} as unknown as QueryCopyConstructor<UpdateQueryBuilder>
UpdateQueryBuilderCopy.prototype = UpdateQueryBuilder.prototype
