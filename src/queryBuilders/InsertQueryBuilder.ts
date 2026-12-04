import { SqlBuildContext } from '../internal/SqlBuildContext.js'
import type { SqlBuilder, InsertData, SelectData, ToSql, QueryColumns } from '../sqlBuilders/SqlBuilder.js'
import { hasAggregationQueryColumns, isAllowedQueryColumns } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, IQueryDataDiscovery, HasIsValue, ITable, IWithView } from '../utils/ITableOrView.js'
import { __hasAggregation, __isAllowed } from '../utils/ITableOrView.js'
import type { InsertCustomization, InsertExpression, ExecutableInsert, ExecutableInsertReturning, CustomizableExecutableMultipleInsert, CustomizableExecutableInsertFromSelect, CustomizableExecutableInsertReturningLastInsertedId, CustomizableExecutableSimpleInsert, ComposableCustomizableExecutableInsert, ExecutableInsertReturningLastInsertedId, InsertReturningColumns, CustomizableExecutableInsert, OnConflictDoMultipleInsert, InsertOnConflictSetsExpression, OnConflictOnColumnWhere, CustomizableExecutableInsertFromSelectOnConflict, CustomizableExecutableSimpleInsertOnConflict, CustomizableExecutableInsertDefaultValues, OnConflictDoSimpleInsert, CustomizableExecutableMultipleInsertOnConflict, CustomizableExecutableInsertFromSelectOnConflictOptional, CustomizableExecutableSimpleInsertOnConflictOptional, CustomizableExecutableMultipleInsertOnConflictOptional, ShapedInsertOnConflictSetsExpression, ComposableCustomizableExecutableInsertProjectableAsNullable, ComposableCustomizableExecutableInsertOptionalProjectableAsNullable, OnConflictDoInsertFromSelect, InsertValuesExpression, InsertRowsExpression, OnConflictDoUpdateWhere } from '../expressions/insert.js'
import type { DBColumn } from '../utils/Column.js'
import { __columnPathsOf, __expandColumnNames, __flattenSets, __flattenShape, __tableWithColumnPaths } from '../utils/columnPaths.js'
import { __getColumnOfObject } from '../utils/Column.js'
import { TsSqlError, TsSqlQueryExecutionError, QueryExecutionSource, TsSqlProcessingError } from '../TsSqlError.js'
import { from, resultType, source, type, using } from '../utils/symbols.js'
import { __addWiths } from '../utils/ITableOrView.js'
import { AbstractQueryBuilder, type QueryCopyConstructor, __setQueryMetadata, __resultColumnsOf, __unnamedResultColumn } from './AbstractQueryBuilder.js'
import type { RawFragment } from '../utils/RawFragment.js'
import type { AnyValueSource, IExecutableSelectQuery } from '../typeSystem/valueSource.js'
import type { ILogicalValueSource } from '../typeSystem/base.js'
import type { AlwaysIfValueSource } from '../typeSystem/logical.js'
import { asAlwaysIfValueSource } from '../typeSystem/logical.js'
import { __isColumn, __asDBColumnValueSource, __asNodeValueSource, isValueSource } from '../typeSystem/valueSourceFactory.js'
import { __valueSourceTypeNameOf } from '../typeSystem/dataTypes.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'

export class InsertQueryBuilder extends AbstractQueryBuilder implements IQueryDataDiscovery, ToSql, InsertData, InsertExpression<any, any, any, any>, ExecutableInsertReturningLastInsertedId<any, any, any>, ExecutableInsert<any, any>, CustomizableExecutableMultipleInsert<any, any, any>, CustomizableExecutableInsertFromSelect<any, any, any>, CustomizableExecutableInsertReturningLastInsertedId<any, any, any>, CustomizableExecutableSimpleInsert<any, any, any>, ComposableCustomizableExecutableInsert<any, any, any, any>, ExecutableInsertReturning<any, any, any, any>, CustomizableExecutableInsert<any, any>, OnConflictDoMultipleInsert<any, any, any>, InsertOnConflictSetsExpression<any, any, any, any>, ShapedInsertOnConflictSetsExpression<any, any, any, any, any>, OnConflictOnColumnWhere<any, any, any>, CustomizableExecutableInsertFromSelectOnConflict<any, any>, CustomizableExecutableSimpleInsertOnConflict<any, any>, CustomizableExecutableInsertDefaultValues<any, any>, OnConflictDoSimpleInsert<any, any, any>, CustomizableExecutableMultipleInsertOnConflict<any, any>, CustomizableExecutableInsertFromSelectOnConflictOptional<any, any>, CustomizableExecutableSimpleInsertOnConflictOptional<any, any>, CustomizableExecutableMultipleInsertOnConflictOptional<any, any>, ComposableCustomizableExecutableInsertProjectableAsNullable<any, any, any>, ComposableCustomizableExecutableInsertOptionalProjectableAsNullable<any, any, any>, OnConflictDoInsertFromSelect<any, any, any>, InsertValuesExpression<any, any, any, any, any>, InsertRowsExpression<any, any, any, any, any>, OnConflictDoUpdateWhere<any, any, any> {
    declare [source]: any
    declare [from]: any
    declare [using]: any
    declare [type]: any
    declare [resultType]: any

    __table: ITable<any>
    __shape?: { [property: string] : string } | undefined
    __sets: { [property: string]: any } = {}
    __multiple?: { [property: string]: any }[] | undefined
    __multipleAlreadyCopied?: boolean | undefined
    __isMultiple: boolean = false
    __idColumn?: DBColumn | undefined
    __from?: SelectData | undefined
    __withs: Array<IWithView<any>> = []
    __customization?: InsertCustomization<any, any> | undefined
    //__columns?: QueryColumns // declared at AbstractQueryBuilder
    __onConflictOnConstraint?: RawFragment<any> | undefined
    __onConflictOnColumns?: AnyValueSource[] | undefined
    __onConflictOnColumnsWhere?: AlwaysIfValueSource<any, any> | undefined
    __onConflictDoNothing?: boolean | undefined
    __onConflictUpdateShape?: { [property: string] : string } | undefined
    __onConflictUpdateSets?: { [property: string]: any } | undefined
    __onConflictUpdateWhere?: AlwaysIfValueSource<any, any> | undefined
    // The `valuesForInsert()` pseudo-table referenced by the `on conflict do update`
    // set/where; MySQL reads it to know whether the insert needs its row alias
    // (`as _new_`) to refer to the values of the row.
    __valuesForInsert?: AnyTableOrView | undefined

    __oneColumn?: boolean | undefined

    constructor(sqlBuilder: SqlBuilder, table: ITable<any>) {
        super(sqlBuilder)
        this.__table = table
    }

    override __derive(): this {
        return new InsertQueryBuilderCopy(this) as this
    }

    executeInsert(min?: number, max?: number): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, this.__idColumn ? __unnamedResultColumn(this.__idColumn) : [], this.__customization)
            const idColumn = this.__idColumn
            const multiple = this.__multiple
            let result
            let returningLastInsertedId = !!idColumn
            if (multiple && multiple.length <= 0) {
                // Empty batch (`values([])`): no row to insert, so no row is returned.
                // Resolve `[]`/`0` instead of dispatching the empty SQL string
                // `_buildInsertMultiple` produces, which every driver rejects. The
                // `min`/`max` guards below still run against the resulting count of 0.
                if (idColumn) {
                    result = this.__sqlBuilder._queryRunner.createResolvedPromise([])
                } else {
                    result = this.__sqlBuilder._queryRunner.createResolvedPromise(0)
                }
            } else if (!idColumn) {
                result = this.__sqlBuilder._queryRunner.executeQuery('insert', this.__query, executionParams).catch((e) => {
                    throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
                })
            } else if (!multiple && !this.__from) {
                result = this.__sqlBuilder._queryRunner.executeQuery('insertReturningLastInsertedId', this.__query, executionParams).then((value) => {
                    if (value === undefined) {
                        value = null
                    }
                    const nodeIdColumn = __asDBColumnValueSource(idColumn)
                    let result
                    try {
                        // The id is read as it is: its SQL isn't converted
                        const adapterContext = this.__sqlBuilder._prepareTypeAdapterReadContext(idColumn, undefined)
                        result = this.__sqlBuilder._nextTypeAdapter.transformValueFromDB(value, adapterContext)
                    } catch(e) {
                        if (e instanceof TsSqlError) {
                            throw e
                        } else {
                            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: __valueSourceTypeNameOf(nodeIdColumn) }, e)
                        }
                    }
                    // Without a conflict to skip the row, an id is always returned: a do nothing, a where of the
                    // update or an update left with no column (sent as a do nothing) give null for a skipped row
                    if (!this.__onConflictDoNothing && !this.__onConflictUpdateWhere && !this.__sqlBuilder._isInsertOnConflictUpdateSetEmpty(this)) {
                        if (result === undefined) {
                            throw new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
                        } else if (result === null) {
                            throw new TsSqlProcessingError({ reason: 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE', value: result, typeName: __valueSourceTypeNameOf(nodeIdColumn) }, 'Expected a value as result of the insert returning last inserted id, but null value was found')
                        }
                    }
                    if (this.__isMultiple) {
                        return [result]
                    } else {
                        return result
                    }
                }).catch((e) => {
                    throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
                })
            } else {
                result = this.__sqlBuilder._queryRunner.executeQuery('insertReturningMultipleLastInsertedId', this.__query, executionParams).then((rows) => {
                    const nodeIdColumn = __asDBColumnValueSource(idColumn)
                    const idType = __valueSourceTypeNameOf(nodeIdColumn)
                    const defaultTypeAdapter = this.__sqlBuilder._nextTypeAdapter
                    const length = rows.length
                    const output = new Array(length)
                    for (let index = 0; index < length; index++) {
                        const row = rows[index]
                        let result
                        try {
                            result = defaultTypeAdapter.transformValueFromDB(row, this.__sqlBuilder._prepareTypeAdapterReadContext(idColumn, undefined))
                        } catch(e) {
                            if (e instanceof TsSqlError) {
                                if (e.errorReason.reason === 'INVALID_VALUE_RECEIVED_FROM_DATABASE' || e.errorReason.reason === 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE' || e.errorReason.reason === 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE') {
                                    e.errorReason.rowIndex = index
                                }
                                throw e
                            } else {
                                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value: row, typeName: idType, rowIndex: index }, e)
                            }
                        }
                        if (result === null || result === undefined) {
                            throw new TsSqlProcessingError({ reason: 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE', value: result, typeName: __valueSourceTypeNameOf(nodeIdColumn), rowIndex: index }, 'Expected a value as result of the insert returning last inserted id, but null or undefined value was found')
                        }
                        output[index] = result
                    }
                    return output
                }).catch((e) => {
                    throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
                })
            }
            if (min !== undefined || max !== undefined) {
                result = result.then((result: any) => {
                    let count: number
                    if (Array.isArray(result)) {
                        count = result.length
                    } else if (returningLastInsertedId) {
                        if (result === null || result === undefined) {
                            count = 0
                        } else {
                            count = 1
                        }
                    } else {
                        count = result
                    }
                    if (min !== undefined && count < min) {
                        throw new TsSqlQueryExecutionError(source, {reason: 'MINIMUM_ROWS_NOT_REACHED', count, min }, "The insert operation didn't insert the minimum of " + min + " row(s)")
                    }
                    if (max !== undefined && count > max) {
                        throw new TsSqlQueryExecutionError(source, {reason: 'MAXIMUM_ROWS_EXCEEDED', count, max }, "The insert operation inserted more than the maximum of " + max + " row(s)")
                    }
                    return result
                })
            }
            return result
        } catch (e) {
            return this.__rejectExecution(source, e)
        }
    }
    executeInsertNoneOrOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, __resultColumnsOf(this.__columns, this.__sqlBuilder), this.__customization)
            const multiple = this.__multiple
            let result
            if (multiple && multiple.length <= 0) {
                // Empty batch (`values([])`): no row to insert, so no row is returned.
                // Resolve `null` (the "none" case) instead of dispatching the empty SQL
                // string `_buildInsertMultiple` produces, which every driver rejects.
                result = this.__sqlBuilder._queryRunner.createResolvedPromise(null)
            } else if (this.__oneColumn) {
                result = this.__sqlBuilder._queryRunner.executeQuery('insertReturningOneColumnOneRow', this.__query, executionParams).then((value) => {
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
                result = this.__sqlBuilder._queryRunner.executeQuery('insertReturningOneRow', this.__query, executionParams).then((row) => {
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
    executeInsertOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, __resultColumnsOf(this.__columns, this.__sqlBuilder), this.__customization)
            const multiple = this.__multiple
            let result
            if (multiple && multiple.length <= 0) {
                // Empty batch (`values([])`): no row to insert, so no row is returned.
                // `executeInsertOne` requires exactly one row, so reject with NO_RESULT
                // (as the no-row branch below does) instead of dispatching the empty SQL
                // string `_buildInsertMultiple` produces, which every driver rejects.
                const noResult = new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
                result = this.__sqlBuilder._queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(noResult), noResult))
            } else if (this.__oneColumn) {
                result = this.__sqlBuilder._queryRunner.executeQuery('insertReturningOneColumnOneRow', this.__query, executionParams).then((value) => {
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
                result = this.__sqlBuilder._queryRunner.executeQuery('insertReturningOneRow', this.__query, executionParams).then((row) => {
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
    executeInsertMany(min?: number, max?: number): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this.__params, this.__sqlBuilder, __resultColumnsOf(this.__columns, this.__sqlBuilder), this.__customization)
            const multiple = this.__multiple
            let result
            if (multiple && multiple.length <= 0) {
                // Empty batch (`values([])`): no row to insert, so no row is returned.
                // Resolve `[]` instead of dispatching the empty SQL string
                // `_buildInsertMultiple` produces, which every driver rejects. The
                // `min`/`max` guards below still run against the resulting count of 0.
                result = this.__sqlBuilder._queryRunner.createResolvedPromise([])
            } else if (this.__oneColumn) {
                result = this.__sqlBuilder._queryRunner.executeQuery('insertReturningOneColumnManyRows', this.__query, executionParams).then((values) => {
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
                result = this.__sqlBuilder._queryRunner.executeQuery('insertReturningManyRows', this.__query, executionParams).then((rows) => {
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
                        throw new TsSqlQueryExecutionError(source, {reason: 'MINIMUM_ROWS_NOT_REACHED', count, min }, "The insert operation didn't insert the minimum of " + min + " row(s)")
                    }
                    if (max !== undefined && count > max) {
                        throw new TsSqlQueryExecutionError(source, {reason: 'MAXIMUM_ROWS_EXCEEDED', count, max }, "The insert operation inserted more than the maximum of " + max + " row(s)")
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
        if (this.__from) {
            this.__query = this.__sqlBuilder._buildInsertFromSelect(this, new SqlBuildContext(this.__params))
        } else if (this.__multiple) {
            this.__query = this.__sqlBuilder._buildInsertMultiple(this, new SqlBuildContext(this.__params))
        } else if (this.__sets === DEFAULT_VALUES) {
            this.__query = this.__sqlBuilder._buildInsertDefaultValues(this, new SqlBuildContext(this.__params))
        } else {
            this.__query = this.__sqlBuilder._buildInsert(this, new SqlBuildContext(this.__params))
        }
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
        if (this.__from) {
            return this.__sqlBuilder._buildInsertFromSelect(this, context)
        } else if (this.__multiple) {
            return this.__sqlBuilder._buildInsertMultiple(this, context)
        } else if (this.__sets === DEFAULT_VALUES) {
            return this.__sqlBuilder._buildInsertDefaultValues(this, context)
        } else {
            return this.__sqlBuilder._buildInsert(this, context)
        }
    }
    __toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this.__toSql(sqlBuilder, context, forceTypeCast)
    }
    __flattenColumns(columns: any): any {
        return __flattenSets(this.__table, this.__onConflictUpdateSets ? this.__onConflictUpdateShape : this.__shape, columns)
    }
    __expandColumns(columns: any[]): any[] {
        return __expandColumnNames(this.__table, this.__onConflictUpdateSets ? this.__onConflictUpdateShape : this.__shape, columns)
    }
    shapedAs(shape: any): any {
        const result = this.__derive()
        result.__shape = __flattenShape(shape)
        return result
    }
    extendShape(extendShape: any): any {
        const result = this.__derive()
        extendShape = __flattenShape(extendShape)
        let shape
        if (result.__onConflictUpdateSets) {
            shape = result.__onConflictUpdateShape
        } else {
            shape = result.__shape
        }
        if (!shape) {
            if (result.__onConflictUpdateSets) {
                result.__onConflictUpdateShape = extendShape
            } else {
                result.__shape = extendShape
            }
            return result
        }
        const properties = Object.getOwnPropertyNames(extendShape)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            const value = extendShape[property]
            // It will review only the properties that can be used as shape, skipping the other one to allow more complex usages
            if (typeof value === 'string' || __isColumn(value)) {
                const currentShapeValue = shape[property]
                if (typeof currentShapeValue === 'string' || __isColumn(currentShapeValue)) {
                    throw new TsSqlProcessingError({ reason: 'INVALID_SHAPE_OVERRIDE', property }, 'You cannot override the previously defined shape property with name ' + property)
                }
            }
        }
        shape = { ...shape, ...extendShape }
        if (result.__onConflictUpdateSets) {
            result.__onConflictUpdateShape = shape
        } else {
            result.__shape = shape
        }
        return result
    }
    dynamicSet(columns?: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (columns) {
            return result.set(columns)
        }
        return result
    }
    __getSetsForMultipleInsert(): { [property: string]: any }[] {
        const multiple = this.__multiple
        const sets = this.__sets
        if (this.__multipleAlreadyCopied) {
            return multiple || [sets]
        }
        if (!multiple) {
            const newSets = {...sets}
            const result = [newSets]
            this.__sets = newSets
            this.__multipleAlreadyCopied = true
            return result
        }

        const result : { [property: string]: any }[] = []
        for (let i = 0, length = multiple.length; i < length; i++) {
            result.push({...multiple[i]})
        }
        this.__multiple = result
        this.__multipleAlreadyCopied = true
        return result
    }
    set(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        let sets
        let shape
        if (result.__onConflictUpdateSets) {
            sets = result.__onConflictUpdateSets
            shape = result.__onConflictUpdateShape
            result.__valuesForInsert = result.__valuesForInsert || result.__getValuesForInsertOfColumns(columns)
        } else {
            sets = result.__sets
            shape = result.__shape
        }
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
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        let sets
        let shape
        if (result.__onConflictUpdateSets) {
            sets = result.__onConflictUpdateSets
            shape = result.__onConflictUpdateShape
            result.__valuesForInsert = result.__valuesForInsert || result.__getValuesForInsertOfColumns(columns)
        } else {
            sets = result.__sets
            shape = result.__shape
        }
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            const value = columns[property]
            if (!result.__sqlBuilder._isValue(value)) {
                continue
            }
            sets[property] = value
        }
        return result
    }
    setIfSet(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        let sets
        let shape
        if (result.__onConflictUpdateSets) {
            sets = result.__onConflictUpdateSets
            shape = result.__onConflictUpdateShape
            result.__valuesForInsert = result.__valuesForInsert || result.__getValuesForInsertOfColumns(columns)
        } else {
            sets = result.__sets
            shape = result.__shape
        }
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
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        let sets
        let shape
        if (result.__onConflictUpdateSets) {
            sets = result.__onConflictUpdateSets
            shape = result.__onConflictUpdateShape
            result.__valuesForInsert = result.__valuesForInsert || result.__getValuesForInsertOfColumns(columns)
        } else {
            sets = result.__sets
            shape = result.__shape
        }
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
            if (!result.__sqlBuilder._isValue(value)) {
                continue
            }
            sets[property] = value
        }
        return result
    }
    setIfNotSet(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        let sets
        let shape
        if (result.__onConflictUpdateSets) {
            sets = result.__onConflictUpdateSets
            shape = result.__onConflictUpdateShape
            result.__valuesForInsert = result.__valuesForInsert || result.__getValuesForInsertOfColumns(columns)
        } else {
            sets = result.__sets
            shape = result.__shape
        }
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
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        let sets
        let shape
        if (result.__onConflictUpdateSets) {
            sets = result.__onConflictUpdateSets
            shape = result.__onConflictUpdateShape
            result.__valuesForInsert = result.__valuesForInsert || result.__getValuesForInsertOfColumns(columns)
        } else {
            sets = result.__sets
            shape = result.__shape
        }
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
            if (!result.__sqlBuilder._isValue(value)) {
                continue
            }
            sets[property] = value
        }
        return result
    }
    ignoreIfSet(...columns: any[]): any {
        const result = this.__derive()
        columns = result.__expandColumns(columns)
        let sets
        if (result.__onConflictUpdateSets) {
            sets = result.__onConflictUpdateSets
        } else if (result.__multiple) {
            const multiple = result.__getSetsForMultipleInsert()
            for (let j = 0, length = multiple.length; j < length; j++) {
                const item = multiple[j]!
                for (let i = 0, length = columns.length; i < length; i++) {
                    let column = columns[i]
                    delete item[column]
                }
            }
            return result
        } else {
            sets = result.__sets
        }
        for (let i = 0, length = columns.length; i < length; i++) {
            let column = columns[i]
            delete sets[column]
        }
        return result
    }
    keepOnly(...columns: any[]): any {
        const result = this.__derive()
        columns = result.__expandColumns(columns)
        let sets
        if (result.__onConflictUpdateSets) {
            sets = result.__onConflictUpdateSets
        } else if (result.__multiple) {
            const multiple = result.__getSetsForMultipleInsert()
            const allow: any = {}
            for (let i = 0, length = columns.length; i < length; i++) {
                let column = columns[i]
                allow[column] = true
            }
            for (let j = 0, length = multiple.length; j < length; j++) {
                const item = multiple[j]!
                const properties = Object.getOwnPropertyNames(item)
                for (let i = 0, length = properties.length; i < length; i++) {
                    const property = properties[i]!
                    if (!allow[property]) {
                        delete item[property]
                    }
                }
            }
            return result
        } else {
            sets = result.__sets
        }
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
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        let sets
        let shape
        if (result.__onConflictUpdateSets) {
            sets = result.__onConflictUpdateSets
            shape = result.__onConflictUpdateShape
            result.__valuesForInsert = result.__valuesForInsert || result.__getValuesForInsertOfColumns(columns)
        } else {
            sets = result.__sets
            shape = result.__shape
        }
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            if (!result.__sqlBuilder._isValue(sets[property])) {
                continue
            }
            const value = columns[property]
            sets[property] = value
        }
        return result
    }
    setIfHasValueIfValue(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        let sets
        let shape
        if (result.__onConflictUpdateSets) {
            sets = result.__onConflictUpdateSets
            shape = result.__onConflictUpdateShape
            result.__valuesForInsert = result.__valuesForInsert || result.__getValuesForInsertOfColumns(columns)
        } else {
            sets = result.__sets
            shape = result.__shape
        }
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            if (!result.__sqlBuilder._isValue(sets[property])) {
                continue
            }
            const value = columns[property]
            if (!result.__sqlBuilder._isValue(value)) {
                continue
            }
            sets[property] = value
        }
        return result
    }
    setIfHasNoValue(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        let sets
        let shape
        if (result.__onConflictUpdateSets) {
            sets = result.__onConflictUpdateSets
            shape = result.__onConflictUpdateShape
            result.__valuesForInsert = result.__valuesForInsert || result.__getValuesForInsertOfColumns(columns)
        } else {
            sets = result.__sets
            shape = result.__shape
        }
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            if (result.__sqlBuilder._isValue(sets[property])) {
                continue
            }
            const value = columns[property]
            sets[property] = value
        }
        return result
    }
    setIfHasNoValueIfValue(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        let sets
        let shape
        if (result.__onConflictUpdateSets) {
            sets = result.__onConflictUpdateSets
            shape = result.__onConflictUpdateShape
            result.__valuesForInsert = result.__valuesForInsert || result.__getValuesForInsertOfColumns(columns)
        } else {
            sets = result.__sets
            shape = result.__shape
        }
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            if (result.__sqlBuilder._isValue(sets[property])) {
                continue
            }
            const value = columns[property]
            if (!result.__sqlBuilder._isValue(value)) {
                continue
            }
            sets[property] = value
        }
        return result
    }
    ignoreIfHasValue(...columns: any[]): any {
        const result = this.__derive()
        columns = result.__expandColumns(columns)
        let sets
        if (result.__onConflictUpdateSets) {
            sets = result.__onConflictUpdateSets
        } else if (result.__multiple) {
            const multiple = result.__getSetsForMultipleInsert()
            for (let j = 0, length = multiple.length; j < length; j++) {
                const item = multiple[j]!
                for (let i = 0, length = columns.length; i < length; i++) {
                    let column = columns[i]
                    if (!result.__sqlBuilder._isValue(item[column])) {
                        continue
                    }
                    delete item[column]
                }
            }
            return result
        } else {
            sets = result.__sets
        }
        for (let i = 0, length = columns.length; i < length; i++) {
            let column = columns[i]
            if (!result.__sqlBuilder._isValue(sets[column])) {
                continue
            }
            delete sets[column]
        }
        return result
    }
    ignoreIfHasNoValue(...columns: any[]): any {
        const result = this.__derive()
        columns = result.__expandColumns(columns)
        let sets
        if (result.__onConflictUpdateSets) {
            sets = result.__onConflictUpdateSets
        } else if (result.__multiple) {
            const multiple = result.__getSetsForMultipleInsert()
            for (let j = 0, length = multiple.length; j < length; j++) {
                const item = multiple[j]!
                for (let i = 0, length = columns.length; i < length; i++) {
                    let column = columns[i]
                    if (result.__sqlBuilder._isValue(item[column])) {
                        continue
                    }
                    delete item[column]
                }
            }
            return result
        } else {
            sets = result.__sets
        }
        for (let i = 0, length = columns.length; i < length; i++) {
            let column = columns[i]
            if (result.__sqlBuilder._isValue(sets[column])) {
                continue
            }
            delete sets[column]
        }
        return result
    }
    ignoreAnySetWithNoValue(): any {
        const result = this.__derive()
        let sets
        if (result.__onConflictUpdateSets) {
            sets = result.__onConflictUpdateSets
        } else if (result.__multiple) {
            const multiple = result.__getSetsForMultipleInsert()
            for (let j = 0, length = multiple.length; j < length; j++) {
                const item = multiple[j]!
                const properties = Object.getOwnPropertyNames(item)
                for (let i = 0, length = properties.length; i < length; i++) {
                    const property = properties[i]!
                    if (result.__sqlBuilder._isValue(item[property])) {
                        continue
                    }
                    delete item[property]
                }
            }
            return result
        } else {
            sets = result.__sets
        }
        const properties = Object.getOwnPropertyNames(sets)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (result.__sqlBuilder._isValue(sets[property])) {
                continue
            }
            delete sets[property]
        }
        return result
    }


    setForAll(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        const sets = result.__getSetsForMultipleInsert()
        const shape = result.__shape
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            const value = columns[property]
            for (let j = 0, length = sets.length; j < length; j++) {
                sets[j]![property] = value
            }
        }
        return result
    }
    setForAllIfValue(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        const sets = result.__getSetsForMultipleInsert()
        const shape = result.__shape
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            const value = columns[property]
            if (!result.__sqlBuilder._isValue(value)) {
                continue
            }
            for (let j = 0, length = sets.length; j < length; j++) {
                const item = sets[j]!
                item[property] = value
            }
        }
        return result
    }
    setForAllIfSet(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        const sets = result.__getSetsForMultipleInsert()
        const shape = result.__shape
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            const value = columns[property]
            for (let j = 0, length = sets.length; j < length; j++) {
                const item = sets[j]!
                if (!(property in item)) {
                    continue
                }
                item[property] = value
            }
        }
        return result
    }
    setForAllIfSetIfValue(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        const sets = result.__getSetsForMultipleInsert()
        const shape = result.__shape
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            const value = columns[property]
            if (!result.__sqlBuilder._isValue(value)) {
                continue
            }
            for (let j = 0, length = sets.length; j < length; j++) {
                const item = sets[j]!
                if (!(property in item)) {
                    continue
                }
                item[property] = value
            }
        }
        return result
    }
    setForAllIfNotSet(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        const sets = result.__getSetsForMultipleInsert()
        const shape = result.__shape
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            const value = columns[property]
            for (let j = 0, length = sets.length; j < length; j++) {
                const item = sets[j]!
                if (property in item) {
                    continue
                }
                item[property] = value
            }
        }
        return result
    }
    setForAllIfNotSetIfValue(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        const sets = result.__getSetsForMultipleInsert()
        const shape = result.__shape
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            const value = columns[property]
            if (!result.__sqlBuilder._isValue(value)) {
                continue
            }
            for (let j = 0, length = sets.length; j < length; j++) {
                const item = sets[j]!
                if (property in item) {
                    continue
                }
                item[property] = value
            }
        }
        return result
    }

    setForAllIfHasValue(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        const sets = result.__getSetsForMultipleInsert()
        const shape = result.__shape
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            const value = columns[property]
            for (let j = 0, length = sets.length; j < length; j++) {
                const item = sets[j]!
                if (!result.__sqlBuilder._isValue(item[property])) {
                    continue
                }
                item[property] = value
            }
        }
        return result
    }
    setForAllIfHasValueIfValue(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        const sets = result.__getSetsForMultipleInsert()
        const shape = result.__shape
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            const value = columns[property]
            if (!result.__sqlBuilder._isValue(value)) {
                continue
            }
            for (let j = 0, length = sets.length; j < length; j++) {
                const item = sets[j]!
                if (!result.__sqlBuilder._isValue(item[property])) {
                    continue
                }
                item[property] = value
            }
        }
        return result
    }
    setForAllIfHasNoValue(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        const sets = result.__getSetsForMultipleInsert()
        const shape = result.__shape
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            const value = columns[property]
            for (let j = 0, length = sets.length; j < length; j++) {
                const item = sets[j]!
                if (result.__sqlBuilder._isValue(item[property])) {
                    continue
                }
                item[property] = value
            }
        }
        return result
    }
    setForAllIfHasNoValueIfValue(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        const sets = result.__getSetsForMultipleInsert()
        const shape = result.__shape
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            const value = columns[property]
            if (!result.__sqlBuilder._isValue(value)) {
                continue
            }
            for (let j = 0, length = sets.length; j < length; j++) {
                const item = sets[j]!
                if (result.__sqlBuilder._isValue(item[property])) {
                    continue
                }
                item[property] = value
            }
        }
        return result
    }

    disallowIfSet(error: string | Error, ...columns: any[]): any {
        columns = this.__expandColumns(columns)

        let sets
        if (this.__onConflictUpdateSets) {
            sets = this.__onConflictUpdateSets
        } else if (this.__multiple) {
            const multiple = this.__multiple
            for (let j = 0, length = multiple.length; j < length; j++) {
                const item = multiple[j]!
                for (let i = 0, length = columns.length; i < length; i++) {
                    let column = columns[i]
                    if (column in item) {
                        if (typeof error === 'string') {
                            error = new TsSqlProcessingError({ reason: 'DISALLOWED_BY_QUERY_RULE', message: error, disallowedProperty: column, disallowedRowIndex: j }, error)
                        }
                        (error as any)['disallowedProperty'] = column;
                        (error as any)['disallowedIndex'] = j
                        throw error
                    }
                }
            }
            return this
        } else {
            sets = this.__sets
        }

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

        let sets
        if (this.__onConflictUpdateSets) {
            sets = this.__onConflictUpdateSets
        } else if (this.__multiple) {
            const multiple = this.__multiple
            for (let j = 0, length = multiple.length; j < length; j++) {
                const item = multiple[j]!
                for (let i = 0, length = columns.length; i < length; i++) {
                    let column = columns[i]
                    if (!(column in item)) {
                        if (typeof error === 'string') {
                            error = new TsSqlProcessingError({ reason: 'DISALLOWED_BY_QUERY_RULE', message: error, disallowedProperty: column, disallowedRowIndex: j }, error)
                        }
                        (error as any)['disallowedProperty'] = column;
                        (error as any)['disallowedIndex'] = j
                        throw error
                    }
                }
            }
            return this
        } else {
            sets = this.__sets
        }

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

        let sets
        if (this.__onConflictUpdateSets) {
            sets = this.__onConflictUpdateSets
        } else if (this.__multiple) {
            const multiple = this.__multiple
            for (let j = 0, length = multiple.length; j < length; j++) {
                const item = multiple[j]!
                for (let i = 0, length = columns.length; i < length; i++) {
                    let column = columns[i]
                    if (this.__sqlBuilder._isValue(item[column])) {
                        if (typeof error === 'string') {
                            error = new TsSqlProcessingError({ reason: 'DISALLOWED_BY_QUERY_RULE', message: error, disallowedProperty: column, disallowedRowIndex: j }, error)
                        }
                        (error as any)['disallowedProperty'] = column;
                        (error as any)['disallowedIndex'] = j
                        throw error
                    }
                }
            }
            return this
        } else {
            sets = this.__sets
        }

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

        let sets
        if (this.__onConflictUpdateSets) {
            sets = this.__onConflictUpdateSets
        } else if (this.__multiple) {
            const multiple = this.__multiple
            for (let j = 0, length = multiple.length; j < length; j++) {
                const item = multiple[j]!
                for (let i = 0, length = columns.length; i < length; i++) {
                    let column = columns[i]
                    if (!this.__sqlBuilder._isValue(item[column])) {
                        if (typeof error === 'string') {
                            error = new TsSqlProcessingError({ reason: 'DISALLOWED_BY_QUERY_RULE', message: error, disallowedProperty: column, disallowedRowIndex: j }, error)
                        }
                        (error as any)['disallowedProperty'] = column;
                        (error as any)['disallowedIndex'] = j
                        throw error
                    }
                }
            }
            return this
        } else {
            sets = this.__sets
        }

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
        const allowed: any = {}
        for (let i = 0, length = columns.length; i < length; i++) {
            let column = columns[i]
            allowed[column] = true
        }

        let shape: any
        let sets
        if (this.__onConflictUpdateSets) {
            sets = this.__onConflictUpdateSets
            shape = this.__onConflictUpdateShape || __tableWithColumnPaths(this.__table)
        } else if (this.__multiple) {
            shape = this.__shape || __tableWithColumnPaths(this.__table)
            const multiple = this.__multiple
            for (let j = 0, length = multiple.length; j < length; j++) {
                const item = multiple[j]!
                const properties = Object.getOwnPropertyNames(item)
                for (let i = 0, length = properties.length; i < length; i++) {
                    const property = properties[i]!
                    if (!(property in shape)) {
                        // This is not a property that will be included in the update
                        // Ignoring it allows more complex operations
                        continue
                    }
                    
                    if (!allowed[property]) {
                        if (typeof error === 'string') {
                            error = new TsSqlProcessingError({ reason: 'DISALLOWED_BY_QUERY_RULE', message: error, disallowedProperty: property, disallowedRowIndex: j }, error)
                        }
                        (error as any)['disallowedProperty'] = property;
                        (error as any)['disallowedIndex'] = j
                        throw error
                    }
                }
            }
            return this
        } else {
            shape = this.__shape || __tableWithColumnPaths(this.__table)
            sets = this.__sets
        }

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

    setForAllWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setForAll(columns)
        }
        return this
    }
    setForAllIfValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setForAllIfValue(columns)
        }
        return this
    }
    setForAllIfSetWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setForAllIfSet(columns)
        }
        return this
    }
    setForAllIfSetIfValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setForAllIfSetIfValue(columns)
        }
        return this
    }
    setForAllIfNotSetWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setForAllIfNotSet(columns)
        }
        return this
    }
    setForAllIfNotSetIfValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setForAllIfNotSetIfValue(columns)
        }
        return this
    }

    setForAllIfHasValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setForAllIfHasValue(columns)
        }
        return this
    }
    setForAllIfHasValueIfValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setForAllIfHasValueIfValue(columns)
        }
        return this
    }
    setForAllIfHasNoValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setForAllIfHasNoValue(columns)
        }
        return this
    }
    setForAllIfHasNoValueIfValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setForAllIfHasNoValueIfValue(columns)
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

    values(columns: any): any {
        const result = this.__derive()
        if (Array.isArray(columns)) {
            result.__isMultiple = true
            if (columns.length == 1) {
                return result.set(columns[0])
            }
            result.__multiple = columns.map(row => result.__flattenColumns(row))
            return result
        } else {
            return result.set(columns)
        }
    }
    dynamicValues(columns: any): any {
        const result = this.__derive()
        return result.values(columns)
    }
    from(select: IExecutableSelectQuery<any, any, any>): any {
        const result = this.__derive()
        result.__from = select as any as SelectData
        return result
    }

    customizeQuery(customization: InsertCustomization<any, any>): any {
        const result = this.__derive()
        result.__customization = customization
        return result
    }

    defaultValues(): any {
        const result = this.__derive()
        result.__sets = DEFAULT_VALUES
        return result
    }

    returningLastInsertedId(): any {
        const result = this.__derive()
        const table = result.__table
        for (const columnName of __columnPathsOf(table)) {
            const column = __getColumnOfObject(table, columnName)
            if (!column) {
                continue
            }
            const nodeColumn = __asDBColumnValueSource(column)
            if (!nodeColumn.__isAutogeneratedPrimaryKey) {
                continue
            }
            if (result.__idColumn) {
                throw new TsSqlProcessingError({ reason: 'NO_AUTOGENERATED_ID_COLUMN_FOUND' }, 'In order to call executeInsertReturningLastInsertedId method the table must have defined only one autogenerated primary key column')
            }
            result.__idColumn = column
        }
        if (!result.__idColumn) {
            throw new TsSqlProcessingError({ reason: 'NO_AUTOGENERATED_ID_COLUMN_FOUND' }, 'In order to call executeInsertReturningLastInsertedId method the table must have defined one autogenerated primary key column')
        }
        return result
    }
    
    returning(columns: InsertReturningColumns<any>): any {
        const result = this.__derive()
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
        result.__oneColumn = true
        result.__columns = { 'result': column }
        return result
    }

    onConflictDoNothing(): any {
        const result = this.__derive()
        result.__onConflictDoNothing = true
        return result
    }
    onConflictDoUpdateDynamicSet(columns?: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (columns) {
            return result.onConflictDoUpdateSet(columns)
        }
        if (result.__onConflictUpdateSets) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }
        result.__onConflictUpdateSets = {}
        if (result.__shape) {
            result.__onConflictUpdateShape = result.__shape
        }
        return result
    }
    onConflictDoUpdateSet(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        if (result.__onConflictUpdateSets) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }

        result.__onConflictUpdateSets = {}
        const shape = result.__shape
        if (shape) {
            result.__onConflictUpdateShape = shape
        }
        let sets = result.__onConflictUpdateSets!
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
        result.__valuesForInsert = result.__valuesForInsert || result.__getValuesForInsertOfColumns(columns)
        return result
    }
    onConflictDoUpdateSetIfValue(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        if (result.__onConflictUpdateSets) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }

        result.__onConflictUpdateSets = {}
        const shape = result.__shape
        if (shape) {
            result.__onConflictUpdateShape = shape
        }
        let sets = result.__onConflictUpdateSets!
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            const value = columns[property]
            if (!result.__sqlBuilder._isValue(value)) {
                continue
            }
            sets[property] = value
        }
        result.__valuesForInsert = result.__valuesForInsert || result.__getValuesForInsertOfColumns(columns)
        return result
    }
    onConflictOn(...columns: AnyValueSource[]): any {
        const result = this.__derive()
        if (result.__onConflictOnColumns) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }
        result.__onConflictOnColumns = columns
        return result
    }
    onConflictOnConstraint(constraint: RawFragment<any>): any {
        const result = this.__derive()
        if (result.__onConflictOnConstraint) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }
        result.__onConflictOnConstraint = constraint
        return result
    }

    doNothing(): any {
        const result = this.__derive()
        result.__onConflictDoNothing = true
        return result
    }
    doUpdateDynamicSet(columns?: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (columns) {
            return result.doUpdateSet(columns)
        }
        if (result.__onConflictUpdateSets) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }
        result.__onConflictUpdateSets = {}
        if (result.__shape) {
            result.__onConflictUpdateShape = result.__shape
        }
        return result
    }
    doUpdateSet(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        if (result.__onConflictUpdateSets) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }

        result.__onConflictUpdateSets = {}
        const shape = result.__shape
        if (shape) {
            result.__onConflictUpdateShape = shape
        }
        let sets = result.__onConflictUpdateSets!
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
        result.__valuesForInsert = result.__valuesForInsert || result.__getValuesForInsertOfColumns(columns)
        return result
    }
    doUpdateSetIfValue(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        if (result.__onConflictUpdateSets) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }

        result.__onConflictUpdateSets = {}
        const shape = result.__shape
        if (shape) {
            result.__onConflictUpdateShape = shape
        }
        let sets = result.__onConflictUpdateSets!
        const properties = Object.getOwnPropertyNames(columns)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in shape)) {
                // property not in the shape
                continue
            }
            const value = columns[property]
            if (!result.__sqlBuilder._isValue(value)) {
                continue
            }
            sets[property] = value
        }
        result.__valuesForInsert = result.__valuesForInsert || result.__getValuesForInsertOfColumns(columns)
        return result
    }


    where(condition: ILogicalValueSource<any, any>): any {
        const result = this.__derive()
        const where = asAlwaysIfValueSource(condition)
        if (result.__onConflictUpdateSets) {
            const current = result.__onConflictUpdateWhere
            result.__onConflictUpdateWhere = current ? current.and(where) : where
            const nodeCondition = __asNodeValueSource(condition)
            result.__valuesForInsert = result.__valuesForInsert || nodeCondition.__getValuesForInsert(result.__sqlBuilder)
        } else if (result.__onConflictOnColumns) {
            const current = result.__onConflictOnColumnsWhere
            result.__onConflictOnColumnsWhere = current ? current.and(where) : where
        } else {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }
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
        __addWiths(this.__from, sqlBuilder, withs)
        const sets = this.__sets
        for (let prop in sets) {
            __addWiths(sets[prop], sqlBuilder, withs)
        }
        const multiple = this.__multiple
        if (multiple) {
            for (let i = 0, length = multiple.length; i < length; i++) {
                const row = multiple[i]!
                for (let prop in row) {
                    __addWiths(row[prop], sqlBuilder, withs)
                }
            }
        }
        this.__registerTableOrViewWithOfColumns(this.__columns, withs)
        __addWiths(this.__onConflictOnConstraint, sqlBuilder, withs)
        const onConflictOnColumns = this.__onConflictOnColumns
        if (onConflictOnColumns) {
            for (let i = 0, length = onConflictOnColumns.length; i < length; i++) {
                __addWiths(onConflictOnColumns[i], sqlBuilder, withs)
            }
        }
        __addWiths(this.__onConflictOnColumnsWhere, sqlBuilder, withs)
        const onConflictUpdateSets = this.__onConflictUpdateSets
        if (onConflictUpdateSets) {
            for (let prop in onConflictUpdateSets) {
                __addWiths(onConflictUpdateSets[prop], sqlBuilder, withs)
            }
        }
        __addWiths(this.__onConflictUpdateWhere, sqlBuilder, withs)
        const customization = this.__customization
        if (customization) {
            __addWiths(customization.beforeQuery, sqlBuilder, withs)
            __addWiths(customization.afterInsertKeyword, sqlBuilder, withs)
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
        result = __isAllowed(this.__from, sqlBuilder)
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
        const multiple = this.__multiple
        if (multiple) {
            for (let i = 0, length = multiple.length; i < length; i++) {
                const sets = multiple[i]!
                for (let prop in sets) {
                    const set = sets[prop]!
                    const result = __isAllowed(set, sqlBuilder)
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
        result = __isAllowed(this.__onConflictOnConstraint, sqlBuilder)
        if (!result) {
            return false
        }
        const onConflictOnColumns = this.__onConflictOnColumns
        if (onConflictOnColumns) {
            // A list, not a single value source: `__isAllowed` duck-types one object, so
            // handing it the array would always fall through to `true`. Mirrors `__addWiths`.
            for (let i = 0, length = onConflictOnColumns.length; i < length; i++) {
                result = __isAllowed(onConflictOnColumns[i], sqlBuilder)
                if (!result) {
                    return false
                }
            }
        }
        result = __isAllowed(this.__onConflictOnColumnsWhere, sqlBuilder)
        if (!result) {
            return false
        }
        const updateSets = this.__onConflictUpdateSets
        if (updateSets) {
            for (let prop in updateSets) {
                const set = updateSets[prop]!
                const result = __isAllowed(set, sqlBuilder)
                if (!result) {
                    return false
                }
            }
        }
        result = __isAllowed(this.__onConflictUpdateWhere, sqlBuilder)
        if (!result) {
            return false
        }
        if (this.__customization) {
            result = __isAllowed(this.__customization.beforeQuery, sqlBuilder)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.afterInsertKeyword, sqlBuilder)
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
        // Mirrors `__isAllowed`, skipping the target table. The insert source
        // (`__from`, possibly a select), the set values, the on-conflict
        // expressions, the returning columns and the customization fragments
        // are the value-source-bearing clauses.
        if (__hasAggregation(this.__from, sqlBuilder)) {
            return true
        }
        const sets = this.__sets
        for (let prop in sets) {
            if (__hasAggregation(sets[prop]!, sqlBuilder)) {
                return true
            }
        }
        const multiple = this.__multiple
        if (multiple) {
            for (let i = 0, length = multiple.length; i < length; i++) {
                const multipleSets = multiple[i]!
                for (let prop in multipleSets) {
                    if (__hasAggregation(multipleSets[prop]!, sqlBuilder)) {
                        return true
                    }
                }
            }
        }
        if (this.__columns && hasAggregationQueryColumns(this.__columns, sqlBuilder)) {
            return true
        }
        if (__hasAggregation(this.__onConflictOnConstraint, sqlBuilder)) {
            return true
        }
        const onConflictOnColumns = this.__onConflictOnColumns
        if (onConflictOnColumns) {
            // A list, not a single value source; see the same walk in `__isAllowed`.
            for (let i = 0, length = onConflictOnColumns.length; i < length; i++) {
                if (__hasAggregation(onConflictOnColumns[i], sqlBuilder)) {
                    return true
                }
            }
        }
        if (__hasAggregation(this.__onConflictOnColumnsWhere, sqlBuilder)) {
            return true
        }
        const updateSets = this.__onConflictUpdateSets
        if (updateSets) {
            for (let prop in updateSets) {
                if (__hasAggregation(updateSets[prop]!, sqlBuilder)) {
                    return true
                }
            }
        }
        if (__hasAggregation(this.__onConflictUpdateWhere, sqlBuilder)) {
            return true
        }
        if (this.__customization) {
            if (__hasAggregation(this.__customization.beforeQuery, sqlBuilder)) {
                return true
            }
            if (__hasAggregation(this.__customization.afterInsertKeyword, sqlBuilder)) {
                return true
            }
            if (__hasAggregation(this.__customization.afterQuery, sqlBuilder)) {
                return true
            }
        }
        return false
    }
}

const InsertQueryBuilderCopy = function InsertQueryBuilderCopy(this: InsertQueryBuilder, source: InsertQueryBuilder) {
    // The values of one row and of the update of the conflict are copied, so the methods change them in place; the
    // rows of a multiple insert are shared until a method changes them, which copies them first
    const sets = source.__sets
    const onConflictUpdateSets = source.__onConflictUpdateSets
    this.__sqlBuilder = source.__sqlBuilder
    this.__columns = source.__columns
    this.__projectOptionalValuesAsNullable = source.__projectOptionalValuesAsNullable
    this.__query = ''
    this.__params = []
    this.__withsGenerated = false
    this.__table = source.__table
    this.__shape = source.__shape
    this.__sets = sets !== DEFAULT_VALUES ? Object.assign({}, sets) : sets
    this.__multiple = source.__multiple
    this.__multipleAlreadyCopied = false
    this.__isMultiple = source.__isMultiple
    this.__idColumn = source.__idColumn
    this.__from = source.__from
    this.__withs = []
    this.__customization = source.__customization
    this.__onConflictOnConstraint = source.__onConflictOnConstraint
    this.__onConflictOnColumns = source.__onConflictOnColumns
    this.__onConflictOnColumnsWhere = source.__onConflictOnColumnsWhere
    this.__onConflictDoNothing = source.__onConflictDoNothing
    this.__onConflictUpdateShape = source.__onConflictUpdateShape
    this.__onConflictUpdateSets = onConflictUpdateSets ? Object.assign({}, onConflictUpdateSets) : onConflictUpdateSets
    this.__onConflictUpdateWhere = source.__onConflictUpdateWhere
    this.__valuesForInsert = source.__valuesForInsert
    this.__oneColumn = source.__oneColumn
} as unknown as QueryCopyConstructor<InsertQueryBuilder>
InsertQueryBuilderCopy.prototype = InsertQueryBuilder.prototype

const DEFAULT_VALUES = {}
