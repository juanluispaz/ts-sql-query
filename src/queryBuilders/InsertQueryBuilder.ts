import { SqlBuildContext } from '../internal/SqlBuildContext.js'
import type { SqlBuilder, InsertData, SelectData, ToSql, QueryColumns } from '../sqlBuilders/SqlBuilder.js'
import { hasAggregationQueryColumns, isAllowedQueryColumns } from '../sqlBuilders/queryColumns.js'
import type { AnyTableOrView, IQueryDataDiscovery, HasIsValue, ITable, IWithView } from '../utils/ITableOrView.js'
import { __hasAggregation, __isAllowed } from '../utils/queryDataDiscovery.js'
import type { InsertCustomization, InsertExpression, ExecutableInsert, ExecutableInsertReturning, CustomizableExecutableMultipleInsert, CustomizableExecutableInsertFromSelect, CustomizableExecutableInsertReturningLastInsertedId, CustomizableExecutableSimpleInsert, ComposableCustomizableExecutableInsert, ExecutableInsertReturningLastInsertedId, InsertReturningColumns, CustomizableExecutableInsert, OnConflictDoMultipleInsert, InsertOnConflictSetsExpression, OnConflictOnColumnWhere, CustomizableExecutableInsertFromSelectOnConflict, CustomizableExecutableSimpleInsertOnConflict, CustomizableExecutableInsertDefaultValues, OnConflictDoSimpleInsert, CustomizableExecutableMultipleInsertOnConflict, CustomizableExecutableInsertFromSelectOnConflictOptional, CustomizableExecutableSimpleInsertOnConflictOptional, CustomizableExecutableMultipleInsertOnConflictOptional, ShapedInsertOnConflictSetsExpression, ComposableCustomizableExecutableInsertProjectableAsNullable, ComposableCustomizableExecutableInsertOptionalProjectableAsNullable, OnConflictDoInsertFromSelect, InsertValuesExpression, InsertRowsExpression, OnConflictDoUpdateWhere } from '../expressions/insert.js'
import type { DBColumn } from '../utils/Column.js'
import { __columnPathsOf, __expandColumnNames, __flattenSets, __flattenShape, __tableWithColumnPaths } from '../utils/columnPaths.js'
import { __getColumnOfObject } from '../utils/Column.js'
import { TsSqlError, TsSqlQueryExecutionError, QueryExecutionSource, TsSqlProcessingError } from '../TsSqlError.js'
import { from, resultType, source, type, using } from '../utils/symbols.js'
import { __addWiths } from '../utils/queryDataDiscovery.js'
import { type QueryCopyConstructor, __setQueryMetadata, __resultColumnsOf, __unnamedResultColumn } from './AbstractQueryBuilder.js'
import { AbstractSetsQueryBuilder } from './AbstractMutationQueryBuilder.js'
import { __applySets, __applySetsForAll, __copySets, __disallowOtherSets, __disallowSets, __ignoreSets, __keepOnlySets, __listedColumns, IF_HAS_NO_VALUE, IF_HAS_VALUE, IF_NOT_SET, IF_SET, IF_VALUE } from './sets.js'
import type { RawFragment } from '../utils/RawFragment.js'
import type { AnyValueSource, IExecutableSelectQuery } from '../typeSystem/valueSource.js'
import type { ILogicalValueSource } from '../typeSystem/base.js'
import type { AlwaysIfValueSource } from '../typeSystem/logical.js'
import { asAlwaysIfValueSource } from '../typeSystem/logical.js'
import { __isColumn, __asDBColumnValueSource, __asNodeValueSource } from '../typeSystem/valueSourceFactory.js'
import { __valueSourceTypeNameOf } from '../typeSystem/dataTypes.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'

export class InsertQueryBuilder extends AbstractSetsQueryBuilder implements IQueryDataDiscovery, ToSql, InsertData, InsertExpression<any, any, any, any>, ExecutableInsertReturningLastInsertedId<any, any, any>, ExecutableInsert<any, any>, CustomizableExecutableMultipleInsert<any, any, any>, CustomizableExecutableInsertFromSelect<any, any, any>, CustomizableExecutableInsertReturningLastInsertedId<any, any, any>, CustomizableExecutableSimpleInsert<any, any, any>, ComposableCustomizableExecutableInsert<any, any, any, any>, ExecutableInsertReturning<any, any, any, any>, CustomizableExecutableInsert<any, any>, OnConflictDoMultipleInsert<any, any, any>, InsertOnConflictSetsExpression<any, any, any, any>, ShapedInsertOnConflictSetsExpression<any, any, any, any, any>, OnConflictOnColumnWhere<any, any, any>, CustomizableExecutableInsertFromSelectOnConflict<any, any>, CustomizableExecutableSimpleInsertOnConflict<any, any>, CustomizableExecutableInsertDefaultValues<any, any>, OnConflictDoSimpleInsert<any, any, any>, CustomizableExecutableMultipleInsertOnConflict<any, any>, CustomizableExecutableInsertFromSelectOnConflictOptional<any, any>, CustomizableExecutableSimpleInsertOnConflictOptional<any, any>, CustomizableExecutableMultipleInsertOnConflictOptional<any, any>, ComposableCustomizableExecutableInsertProjectableAsNullable<any, any, any>, ComposableCustomizableExecutableInsertOptionalProjectableAsNullable<any, any, any>, OnConflictDoInsertFromSelect<any, any, any>, InsertValuesExpression<any, any, any, any, any>, InsertRowsExpression<any, any, any, any, any>, OnConflictDoUpdateWhere<any, any, any> {
    declare [source]: any
    declare [from]: any
    declare [using]: any
    declare [type]: any
    declare [resultType]: any

    __table: ITable<any>
    __shape?: { [property: string] : string } | undefined
    __sets: { [property: string]: any } = {}
    __multiple?: { [property: string]: any }[] | undefined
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
                    this.__checkRowCount(source, count, min, max, 'insert', 'inserted')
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
            if (multiple && multiple.length <= 0) {
                // Empty batch (`values([])`): no row to insert, so no row is returned.
                // Resolve `null` (the "none" case) instead of dispatching the empty SQL
                // string `_buildInsertMultiple` produces, which every driver rejects.
                return this.__sqlBuilder._queryRunner.createResolvedPromise(null)
            }
            return this.__executeOneRow(source, executionParams, this.__oneColumn, 'insertReturningOneColumnOneRow', 'insertReturningOneRow', false)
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
            if (multiple && multiple.length <= 0) {
                // Empty batch (`values([])`): no row to insert, so no row is returned.
                // `executeInsertOne` requires exactly one row, so reject with NO_RESULT
                // (as when the database returns no row) instead of dispatching the empty SQL
                // string `_buildInsertMultiple` produces, which every driver rejects.
                const noResult = new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
                return this.__sqlBuilder._queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(noResult), noResult))
            }
            return this.__executeOneRow(source, executionParams, this.__oneColumn, 'insertReturningOneColumnOneRow', 'insertReturningOneRow', true)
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
                result = this.__sqlBuilder._queryRunner.createResolvedPromise([] as any[])
            } else {
                result = this.__executeManyRows(source, executionParams, this.__oneColumn, 'insertReturningOneColumnManyRows', 'insertReturningManyRows')
            }
            if (min !== undefined || max !== undefined) {
                result = result.then((rows) => {
                    this.__checkRowCount(source, rows.length, min, max, 'insert', 'inserted')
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

    override __toSql(_sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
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
    // The rows of the insert, copied for a method that changes them: the values of one row, or the rows of a multiple
    // insert, are shared with the queries derived from the same one
    __getSetsForMultipleInsert(): { [property: string]: any }[] {
        const multiple = this.__multiple
        if (!multiple) {
            const newSets = __copySets(this.__sets)
            this.__sets = newSets
            return [newSets]
        }

        const result : { [property: string]: any }[] = []
        for (let i = 0, length = multiple.length; i < length; i++) {
            result.push(__copySets(multiple[i]!))
        }
        this.__multiple = result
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
        return this.__keepOnlyColumns(columns, 0)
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
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        const onConflictUpdateSets = result.__onConflictUpdateSets
        if (onConflictUpdateSets) {
            const sets = result.__onConflictUpdateSets = __copySets(onConflictUpdateSets)
            result.__valuesForInsert = result.__valuesForInsert || result.__getValuesForInsertOfColumns(columns)
            __applySets(result.__sqlBuilder, sets, result.__onConflictUpdateShape, columns, mode)
        } else {
            const sets = result.__sets = __copySets(result.__sets)
            __applySets(result.__sqlBuilder, sets, result.__shape, columns, mode)
        }
        return result
    }
    __ignoreColumns(columns: any[], mode: number): any {
        const result = this.__derive()
        columns = result.__expandColumns(columns)
        const sqlBuilder = result.__sqlBuilder
        const onConflictUpdateSets = result.__onConflictUpdateSets
        if (onConflictUpdateSets) {
            __ignoreSets(sqlBuilder, result.__onConflictUpdateSets = __copySets(onConflictUpdateSets), columns, mode)
        } else if (result.__multiple) {
            const multiple = result.__getSetsForMultipleInsert()
            for (let j = 0, length = multiple.length; j < length; j++) {
                __ignoreSets(sqlBuilder, multiple[j]!, columns, mode)
            }
        } else {
            __ignoreSets(sqlBuilder, result.__sets = __copySets(result.__sets), columns, mode)
        }
        return result
    }
    // Without columns, it keeps none: every column is removed when its value is the one the mode asks for
    __keepOnlyColumns(columns: any[] | undefined, mode: number): any {
        const result = this.__derive()
        const kept = columns ? __listedColumns(result.__expandColumns(columns)) : undefined
        const sqlBuilder = result.__sqlBuilder
        const onConflictUpdateSets = result.__onConflictUpdateSets
        if (onConflictUpdateSets) {
            __keepOnlySets(sqlBuilder, result.__onConflictUpdateSets = __copySets(onConflictUpdateSets), kept, mode)
        } else if (result.__multiple) {
            const multiple = result.__getSetsForMultipleInsert()
            for (let j = 0, length = multiple.length; j < length; j++) {
                __keepOnlySets(sqlBuilder, multiple[j]!, kept, mode)
            }
        } else {
            __keepOnlySets(sqlBuilder, result.__sets = __copySets(result.__sets), kept, mode)
        }
        return result
    }


    setForAll(columns: any): any {
        return this.__setColumnsForAll(columns, 0)
    }
    setForAllIfValue(columns: any): any {
        return this.__setColumnsForAll(columns, IF_VALUE)
    }
    setForAllIfSet(columns: any): any {
        return this.__setColumnsForAll(columns, IF_SET)
    }
    setForAllIfSetIfValue(columns: any): any {
        return this.__setColumnsForAll(columns, IF_SET | IF_VALUE)
    }
    setForAllIfNotSet(columns: any): any {
        return this.__setColumnsForAll(columns, IF_NOT_SET)
    }
    setForAllIfNotSetIfValue(columns: any): any {
        return this.__setColumnsForAll(columns, IF_NOT_SET | IF_VALUE)
    }

    setForAllIfHasValue(columns: any): any {
        return this.__setColumnsForAll(columns, IF_HAS_VALUE)
    }
    setForAllIfHasValueIfValue(columns: any): any {
        return this.__setColumnsForAll(columns, IF_HAS_VALUE | IF_VALUE)
    }
    setForAllIfHasNoValue(columns: any): any {
        return this.__setColumnsForAll(columns, IF_HAS_NO_VALUE)
    }
    setForAllIfHasNoValueIfValue(columns: any): any {
        return this.__setColumnsForAll(columns, IF_HAS_NO_VALUE | IF_VALUE)
    }
    __setColumnsForAll(columns: any, mode: number): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }
        __applySetsForAll(result.__sqlBuilder, result.__getSetsForMultipleInsert(), result.__shape, columns, mode)
        return result
    }

    override disallowIfSet(error: string | Error, ...columns: any[]): any {
        return this.__disallowColumns(error, columns, IF_SET)
    }
    override disallowIfNotSet(error: string | Error, ...columns: any[]): any {
        return this.__disallowColumns(error, columns, IF_NOT_SET)
    }
    override disallowIfValue(error: string | Error, ...columns: any[]): any {
        return this.__disallowColumns(error, columns, IF_HAS_VALUE)
    }
    override disallowIfNoValue(error: string | Error, ...columns: any[]): any {
        return this.__disallowColumns(error, columns, IF_HAS_NO_VALUE)
    }
    __disallowColumns(error: string | Error, columns: any[], mode: number): any {
        columns = this.__expandColumns(columns)
        const sqlBuilder = this.__sqlBuilder
        const multiple = this.__multiple
        if (this.__onConflictUpdateSets) {
            __disallowSets(sqlBuilder, error, this.__onConflictUpdateSets, columns, mode, undefined)
        } else if (multiple) {
            for (let j = 0, length = multiple.length; j < length; j++) {
                __disallowSets(sqlBuilder, error, multiple[j]!, columns, mode, j)
            }
        } else {
            __disallowSets(sqlBuilder, error, this.__sets, columns, mode, undefined)
        }
        return this
    }
    override disallowAnyOtherSet(error: string | Error, ...columns: any[]): any {
        const allowed = __listedColumns(this.__expandColumns(columns))
        const multiple = this.__multiple
        if (this.__onConflictUpdateSets) {
            __disallowOtherSets(error, this.__onConflictUpdateSets, this.__onConflictUpdateShape || __tableWithColumnPaths(this.__table), allowed, undefined)
        } else if (multiple) {
            const shape = this.__shape || __tableWithColumnPaths(this.__table)
            for (let j = 0, length = multiple.length; j < length; j++) {
                __disallowOtherSets(error, multiple[j]!, shape, allowed, j)
            }
        } else {
            __disallowOtherSets(error, this.__sets, this.__shape || __tableWithColumnPaths(this.__table), allowed, undefined)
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
        return this.__doUpdateDynamicSet(columns)
    }
    onConflictDoUpdateSet(columns: any): any {
        return this.__doUpdateSet(columns, 0)
    }
    onConflictDoUpdateSetIfValue(columns: any): any {
        return this.__doUpdateSet(columns, IF_VALUE)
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
        return this.__doUpdateDynamicSet(columns)
    }
    doUpdateSet(columns: any): any {
        return this.__doUpdateSet(columns, 0)
    }
    doUpdateSetIfValue(columns: any): any {
        return this.__doUpdateSet(columns, IF_VALUE)
    }
    __doUpdateDynamicSet(columns: any): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (columns) {
            return result.__doUpdateSet(columns, 0)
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
    __doUpdateSet(columns: any, mode: number): any {
        const result = this.__derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        if (result.__onConflictUpdateSets) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }

        const sets = result.__onConflictUpdateSets = {}
        const shape = result.__shape
        if (shape) {
            result.__onConflictUpdateShape = shape
        }
        __applySets(result.__sqlBuilder, sets, shape, columns, mode)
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
    this.__sqlBuilder = source.__sqlBuilder
    this.__columns = source.__columns
    this.__projectOptionalValuesAsNullable = source.__projectOptionalValuesAsNullable
    this.__query = ''
    this.__params = []
    this.__withsGenerated = false
    this.__table = source.__table
    this.__shape = source.__shape
    this.__sets = source.__sets
    this.__multiple = source.__multiple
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
    this.__onConflictUpdateSets = source.__onConflictUpdateSets
    this.__onConflictUpdateWhere = source.__onConflictUpdateWhere
    this.__valuesForInsert = source.__valuesForInsert
    this.__oneColumn = source.__oneColumn
} as unknown as QueryCopyConstructor<InsertQueryBuilder>
InsertQueryBuilderCopy.prototype = InsertQueryBuilder.prototype

const DEFAULT_VALUES = {}
