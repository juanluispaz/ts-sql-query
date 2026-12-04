import { SqlBuildContext } from '../internal/SqlBuildContext.js'
import { __getColumnOfObject } from '../utils/Column.js'
import type { JoinData, QueryColumns, SqlBuilder, ToSql, UpdateData } from '../sqlBuilders/SqlBuilder.js'
import { hasAggregationQueryColumns, isAllowedQueryColumns } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, ForUseInLeftJoin, IQueryDataDiscovery, HasIsValue, ITable, IWithView } from '../utils/ITableOrView.js'
import { __hasAggregation, __isAllowed } from '../utils/ITableOrView.js'
import type { UpdateExpression, ExecutableUpdate, UpdateCustomization, ExecutableUpdateReturning, CustomizableExecutableUpdateReturning, CustomizableExecutableUpdateProjectableAsNullable, UpdateReturningColumns } from '../expressions/update.js'
import { TsSqlQueryExecutionError, QueryExecutionSource, TsSqlProcessingError } from '../TsSqlError.js'
import { from, resultType, source, type, using } from '../utils/symbols.js'
import { __addWiths } from '../utils/ITableOrView.js'
import { __setQueryMetadata, AbstractQueryBuilder, type QueryCopyConstructor, __resultColumnsOf } from './AbstractQueryBuilder.js'
import type { DBColumn } from '../utils/Column.js'
import { __expandColumnNames, __flattenSets, __flattenShape, __tableWithColumnPaths } from '../utils/columnPaths.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { ILogicalValueSource } from '../typeSystem/base.js'
import type { AlwaysIfValueSource } from '../typeSystem/logical.js'
import { asAlwaysIfValueSource } from '../typeSystem/logical.js'
import { __isColumn, __asNodeValueSource, isValueSource } from '../typeSystem/valueSourceFactory.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'

export class UpdateQueryBuilder extends AbstractQueryBuilder implements IQueryDataDiscovery, ToSql, UpdateData, UpdateExpression<any, any, any, any, any, any>, ExecutableUpdate<any, any>, ExecutableUpdateReturning<any, any, any, any>, CustomizableExecutableUpdateReturning<any, any, any, any>, CustomizableExecutableUpdateProjectableAsNullable<any, any, any> {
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
                    if (min !== undefined && count < min) {
                        throw new TsSqlQueryExecutionError(source, {reason: 'MINIMUM_ROWS_NOT_REACHED', count, min }, "The update operation didn't update the minimum of " + min + " row(s)")
                    }
                    if (max !== undefined && count > max) {
                        throw new TsSqlQueryExecutionError(source, {reason: 'MAXIMUM_ROWS_EXCEEDED', count, max }, "The update operation updated more than the maximum of " + max + " row(s)")
                    }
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

            let result
            if (this.__oneColumn) {
                result = this.__sqlBuilder._queryRunner.executeQuery('updateReturningOneColumnOneRow', this.__query, executionParams).then((value) => {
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
                result = this.__sqlBuilder._queryRunner.executeQuery('updateReturningOneRow', this.__query, executionParams).then((row) => {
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
            let result
            if (this.__oneColumn) {
                result = this.__sqlBuilder._queryRunner.executeQuery('updateReturningOneColumnOneRow', this.__query, executionParams).then((value) => {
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
                result = this.__sqlBuilder._queryRunner.executeQuery('updateReturningOneRow', this.__query, executionParams).then((row) => {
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
    executeUpdateMany(min?: number, max?: number): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, __resultColumnsOf(this.__columns, this.__sqlBuilder), this.__customization)
            let result
            if (!this.__hasColumnsToSet()) {
                // Nothing to update, nothing to set: resolve [] without touching the
                // database. The `min`/`max` guard below still runs against the count of 0.
                result = this.__sqlBuilder._queryRunner.createResolvedPromise([])
            } else if (this.__oneColumn) {
                result = this.__sqlBuilder._queryRunner.executeQuery('updateReturningOneColumnManyRows', this.__query, executionParams).then((values) => {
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
                result = this.__sqlBuilder._queryRunner.executeQuery('updateReturningManyRows', this.__query, executionParams).then((rows) => {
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
                        throw new TsSqlQueryExecutionError(source, {reason: 'MINIMUM_ROWS_NOT_REACHED', count, min }, "The update operation didn't update the minimum of " + min + " row(s)")
                    }
                    if (max !== undefined && count > max) {
                        throw new TsSqlQueryExecutionError(source, {reason: 'MAXIMUM_ROWS_EXCEEDED', count, max }, "The update operation updated more than the maximum of " + max + " row(s)")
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
        if (this.__query) {
            return this.__query
        }
        this.__generateWiths()
        this.__query = this.__sqlBuilder._buildUpdate(this, new SqlBuildContext(this.__params))
        return this.__query
    }
    params(): any[] {
        if (!this.__query) {
            this.query()
        }
        return this.__params
    }

    __toSql(_sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        this.__generateWiths()
        return this.__sqlBuilder._buildUpdate(this, context)
    }
    __toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this.__toSql(sqlBuilder, context, forceTypeCast)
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
    set(columns: any): any {
        columns = this.__flattenColumns(columns)
        if (!columns) {
            return this
        }

        const shape = this.__shape
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            const value = columns[property]
            sets[property] = value
        }
        return result
    }
    setIfValue(columns: any): any {
        columns = this.__flattenColumns(columns)
        if (!columns) {
            return this
        }

        const shape = this.__shape
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            const value = columns[property]
            if (!this.__sqlBuilder._isValue(value)) {
                continue
            }
            sets[property] = value
        }
        return result
    }
    setIfSet(columns: any): any {
        columns = this.__flattenColumns(columns)
        if (!columns) {
            return this
        }

        const shape = this.__shape
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            if (!(property in sets)) {
                continue
            }
            const value = columns[property]
            sets[property] = value
        }
        return result
    }
    setIfSetIfValue(columns: any): any {
        columns = this.__flattenColumns(columns)
        if (!columns) {
            return this
        }

        const shape = this.__shape
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            if (!(property in sets)) {
                continue
            }
            const value = columns[property]
            if (!this.__sqlBuilder._isValue(value)) {
                continue
            }
            sets[property] = value
        }
        return result
    }
    setIfNotSet(columns: any): any {
        columns = this.__flattenColumns(columns)
        if (!columns) {
            return this
        }

        const shape = this.__shape
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            if (property in sets) {
                continue
            }
            const value = columns[property]
            sets[property] = value
        }
        return result
    }
    setIfNotSetIfValue(columns: any): any {
        columns = this.__flattenColumns(columns)
        if (!columns) {
            return this
        }

        const shape = this.__shape
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            if (property in sets) {
                continue
            }
            const value = columns[property]
            if (!this.__sqlBuilder._isValue(value)) {
                continue
            }
            sets[property] = value
        }
        return result
    }
    ignoreIfSet(...columns: any[]): any {
        columns = this.__expandColumns(columns)
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        for (let i = 0, length = columns.length; i < length; i++) {
            let column = columns[i]
            delete sets[column]
        }
        return result
    }
    keepOnly(...columns: any[]): any {
        columns = this.__expandColumns(columns)
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        const allow: any = {}
        for (let i = 0, length = columns.length; i < length; i++) {
            let column = columns[i]
            allow[column] = true
        }
        const properties = Object.getOwnPropertyNames(sets)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (!allow[property]) {
                delete sets[property]
            }
        }
        return result
    }

    setIfHasValue(columns: any): any {
        columns = this.__flattenColumns(columns)
        if (!columns) {
            return this
        }

        const shape = this.__shape
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            if (!this.__sqlBuilder._isValue(sets[property])) {
                continue
            }
            const value = columns[property]
            sets[property] = value
        }
        return result
    }
    setIfHasValueIfValue(columns: any): any {
        columns = this.__flattenColumns(columns)
        if (!columns) {
            return this
        }

        const shape = this.__shape
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            if (!this.__sqlBuilder._isValue(sets[property])) {
                continue
            }
            const value = columns[property]
            if (!this.__sqlBuilder._isValue(value)) {
                continue
            }
            sets[property] = value
        }
        return result
    }
    setIfHasNoValue(columns: any): any {
        columns = this.__flattenColumns(columns)
        if (!columns) {
            return this
        }

        const shape = this.__shape
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            if (this.__sqlBuilder._isValue(sets[property])) {
                continue
            }
            const value = columns[property]
            sets[property] = value
        }
        return result
    }
    setIfHasNoValueIfValue(columns: any): any {
        columns = this.__flattenColumns(columns)
        if (!columns) {
            return this
        }

        const shape = this.__shape
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            if (this.__sqlBuilder._isValue(sets[property])) {
                continue
            }
            const value = columns[property]
            if (!this.__sqlBuilder._isValue(value)) {
                continue
            }
            sets[property] = value
        }
        return result
    }
    ignoreIfHasValue(...columns: any[]): any {
        columns = this.__expandColumns(columns)
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        for (let i = 0, length = columns.length; i < length; i++) {
            let column = columns[i]
            if (!this.__sqlBuilder._isValue(sets[column])) {
                continue
            }
            delete sets[column]
        }
        return result
    }
    ignoreIfHasNoValue(...columns: any[]): any {
        columns = this.__expandColumns(columns)
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        for (let i = 0, length = columns.length; i < length; i++) {
            let column = columns[i]
            if (this.__sqlBuilder._isValue(sets[column])) {
                continue
            }
            delete sets[column]
        }
        return result
    }
    ignoreAnySetWithNoValue(): any {
        const result = this.__derive()
        result.__finishJoin()
        const sets = result.__sets = __copySets(this.__sets)
        const properties = Object.getOwnPropertyNames(sets)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (this.__sqlBuilder._isValue(sets[property])) {
                continue
            }
            delete sets[property]
        }
        return result
    }

    disallowIfSet(error: string | Error, ...columns: any[]): any {
        columns = this.__expandColumns(columns)
        let sets = this.__sets
        for (let i = 0, length = columns.length; i < length; i++) {
            let column = columns[i]
            if (column in sets) {
                if (typeof error === 'string') {
                    error = new TsSqlProcessingError({ reason: 'DISALLOWED_BY_QUERY_RULE', message: error, disallowedProperty: column }, error)
                }
                (error as any)['disallowedProperty'] = column
                throw error
            }
        }
        return this
    }
    disallowIfNotSet(error: string | Error, ...columns: any[]): any {
        columns = this.__expandColumns(columns)
        let sets = this.__sets
        for (let i = 0, length = columns.length; i < length; i++) {
            let column = columns[i]
            if (!(column in sets)) {
                if (typeof error === 'string') {
                    error = new TsSqlProcessingError({ reason: 'DISALLOWED_BY_QUERY_RULE', message: error, disallowedProperty: column }, error)
                }
                (error as any)['disallowedProperty'] = column
                throw error
            }
        }
        return this
    }
    disallowIfValue(error: string | Error, ...columns: any[]): any {
        columns = this.__expandColumns(columns)
        let sets = this.__sets
        for (let i = 0, length = columns.length; i < length; i++) {
            let column = columns[i]
            if (this.__sqlBuilder._isValue(sets[column])) {
                if (typeof error === 'string') {
                    error = new TsSqlProcessingError({ reason: 'DISALLOWED_BY_QUERY_RULE', message: error, disallowedProperty: column }, error)
                }
                (error as any)['disallowedProperty'] = column
                throw error
            }
        }
        return this
    }
    disallowIfNoValue(error: string | Error, ...columns: any[]): any {
        columns = this.__expandColumns(columns)
        let sets = this.__sets
        for (let i = 0, length = columns.length; i < length; i++) {
            let column = columns[i]
            if (!this.__sqlBuilder._isValue(sets[column])) {
                if (typeof error === 'string') {
                    error = new TsSqlProcessingError({ reason: 'DISALLOWED_BY_QUERY_RULE', message: error, disallowedProperty: column }, error)
                }
                (error as any)['disallowedProperty'] = column
                throw error
            }
        }
        return this
    }
    disallowAnyOtherSet(error: string | Error, ...columns: any[]): any {
        columns = this.__expandColumns(columns)
        let sets = this.__sets
        const allowed: any = {}
        for (let i = 0, length = columns.length; i < length; i++) {
            let column = columns[i]
            allowed[column] = true
        }
        const shape: any = this.__shape || __tableWithColumnPaths(this.__table)
        const properties = Object.getOwnPropertyNames(sets)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (!(property in shape)) {
                // This is not a property that will be included in the update
                // Ignoring it allows more complex operations
                continue
            }
            
            if (!allowed[property]) {
                if (typeof error === 'string') {
                    error = new TsSqlProcessingError({ reason: 'DISALLOWED_BY_QUERY_RULE', message: error, disallowedProperty: property }, error)
                }
                (error as any)['disallowedProperty'] = property
                throw error
            }
        }
        return this
    }

    setWhen(when: boolean, columns: any): any {
        if (when) {
            return this.set(columns)
        }
        return this
    }
    setIfValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfValue(columns)
        }
        return this
    }
    setIfSetWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfSet(columns)
        }
        return this
    }
    setIfSetIfValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfSetIfValue(columns)
        }
        return this
    }
    setIfNotSetWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfNotSet(columns)
        }
        return this
    }
    setIfNotSetIfValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfNotSetIfValue(columns)
        }
        return this
    }
    ignoreIfSetWhen(when: boolean, ...columns: any[]): any {
        if (when) {
            return this.ignoreIfSet(...columns)
        }
        return this
    }
    keepOnlyWhen(when: boolean, ...columns: any[]): any {
        if (when) {
            return this.keepOnly(...columns)
        }
        return this
    }

    setIfHasValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfHasValue(columns)
        }
        return this
    }
    setIfHasValueIfValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfHasValueIfValue(columns)
        }
        return this
    }
    setIfHasNoValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfHasNoValue(columns)
        }
        return this
    }
    setIfHasNoValueIfValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfHasNoValueIfValue(columns)
        }
        return this
    }
    ignoreIfHasValueWhen(when: boolean, ...columns: any[]): any {
        if (when) {
            return this.ignoreIfHasValue(...columns)
        }
        return this
    }
    ignoreIfHasNoValueWhen(when: boolean, ...columns: any[]): any {
        if (when) {
            return this.ignoreIfHasNoValue(...columns)
        }
        return this
    }
    ignoreAnySetWithNoValueWhen(when: boolean): any {
        if (when) {
            return this.ignoreAnySetWithNoValue()
        }
        return this
    }

    disallowIfSetWhen(when: boolean, error: string | Error, ...columns: any[]): any {
        if (when) {
            return this.disallowIfSet(error, ...columns)
        }
        return this
    }
    disallowIfNotSetWhen(when: boolean, error: string | Error, ...columns: any[]): any {
        if (when) {
            return this.disallowIfNotSet(error, ...columns)
        }
        return this
    }
    disallowIfValueWhen(when: boolean, error: string | Error, ...columns: any[]): any {
        if (when) {
            return this.disallowIfValue(error, ...columns)
        }
        return this
    }
    disallowIfNoValueWhen(when: boolean, error: string | Error, ...columns: any[]): any {
        if (when) {
            return this.disallowIfNoValue(error, ...columns)
        }
        return this
    }
    disallowAnyOtherSetWhen(when: boolean, error: string | Error, ...columns: any[]): any {
        if (when) {
            return this.disallowAnyOtherSet(error, ...columns)
        }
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

// A copy of the values to set, for a method that changes them: the object is shared with the queries derived from the
// same one, so it is replaced, never changed in place
function __copySets(sets: { [property: string] : any }): { [property: string] : any } {
    return Object.assign({}, sets)
}
