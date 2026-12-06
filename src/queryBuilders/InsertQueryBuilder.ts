import { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SelectData } from '../sqlBuilders/SqlBuilder.js'
import { hasAggregationQueryColumns, isAllowedQueryColumns } from '../tables/queryColumns.js'
import type { AnyTableOrView, ITable, IWithView } from '../tables/ITableOrView.js'
import type { InsertCustomization, InsertExpression, ExecutableInsert, ExecutableInsertReturning, CustomizableExecutableMultipleInsert, CustomizableExecutableInsertFromSelect, CustomizableExecutableInsertReturningLastInsertedId, CustomizableExecutableSimpleInsert, ComposableCustomizableExecutableInsert, ExecutableInsertReturningLastInsertedId, CustomizableExecutableInsert, OnConflictDoMultipleInsert, InsertOnConflictSetsExpression, OnConflictOnColumnWhere, CustomizableExecutableInsertFromSelectOnConflict, CustomizableExecutableSimpleInsertOnConflict, CustomizableExecutableInsertDefaultValues, OnConflictDoSimpleInsert, CustomizableExecutableMultipleInsertOnConflict, CustomizableExecutableInsertFromSelectOnConflictOptional, CustomizableExecutableSimpleInsertOnConflictOptional, CustomizableExecutableMultipleInsertOnConflictOptional, ShapedInsertOnConflictSetsExpression, ComposableCustomizableExecutableInsertProjectableAsNullable, ComposableCustomizableExecutableInsertOptionalProjectableAsNullable, OnConflictDoInsertFromSelect, InsertValuesExpression, InsertRowsExpression, OnConflictDoUpdateWhere } from '../expressions/insert.js'
import { type DBColumn, __getColumnOfObject } from '../tables/Column.js'
import { __columnPathsOf, __expandColumnNames, __flattenSets, __flattenShape, __tableWithColumnPaths } from '../tables/columnPaths.js'
import { TsSqlError, TsSqlQueryExecutionError, QueryExecutionSource, TsSqlProcessingError } from '../errors/TsSqlError.js'
import { from, resultType, source, type, using } from '../vocabulary/symbols.js'
import { type QueryCopyConstructor, __setQueryMetadata, __resultColumnsOf, __unnamedResultColumn, facadeConstructorOf } from './AbstractQueryBuilder.js'
import { AbstractSetsQueryBuilder, MutationData } from './AbstractMutationQueryBuilder.js'
import { __applySets, __applySetsForAll, __copySets, __disallowOtherSets, __disallowSets, __ignoreSets, __keepOnlySets, __listedColumns, IF_HAS_NO_VALUE, IF_HAS_VALUE, IF_NOT_SET, IF_SET, IF_VALUE } from './sets.js'
import type { RawFragment } from '../nodes/RawFragment.js'
import type { AnyValueSource, IExecutableSelectQuery } from '../typeSystem/valueSource.js'
import type { ILogicalValueSource } from '../typeSystem/base.js'
import { type AlwaysIfValueSource, asAlwaysIfValueSource } from '../typeSystem/logical.js'
import { __isColumn } from '../nodes/nodeQuestions.js'
import { __asDBColumnValueSource } from '../nodes/column.js'
import { __asNodeValueSource } from '../nodes/NodeStrategy.js'
import { __valueSourceTypeNameOf } from '../typeSystem/sqlFamilyQuestions.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { type Discovery, __hasAggregation, __isAllowed, __addWiths } from '../nodes/queryPart.js'
import { type HasImpl, impl } from '../nodes/impl.js'

/** The data of an insert */
export class InsertData extends MutationData {
    __table: ITable<any>
    __shape?: { [property: string] : string } | undefined
    __sets: { [property: string]: any } = {}
    __multiple?: { [property: string]: any }[] | undefined
    __isMultiple: boolean = false
    __idColumn?: DBColumn | undefined
    __from?: SelectData | undefined
    __withs: Array<IWithView<any>> = []
    __customization?: InsertCustomization<any, any> | undefined
    __onConflictOnConstraint?: RawFragment<any> | undefined
    __onConflictOnColumns?: AnyValueSource[] | undefined
    __onConflictOnColumnsWhere?: AlwaysIfValueSource<any, any> | undefined
    __onConflictDoNothing?: boolean | undefined
    __onConflictUpdateShape?: { [property: string] : string } | undefined
    __onConflictUpdateSets?: { [property: string]: any } | undefined
    __onConflictUpdateWhere?: AlwaysIfValueSource<any, any> | undefined
    __valuesForInsert?: AnyTableOrView | undefined

    __oneColumn?: boolean | undefined

    constructor(sqlBuilder: SqlBuilder, table: ITable<any>) {
        super(sqlBuilder)
        this.__table = table
    }

    override derive(): this {
        return new InsertData.Copy(this) as this
    }

    /** The copy constructor of `derive`: see "A query is immutable" in the README of this folder */
    private static readonly Copy = function InsertDataCopy(this: InsertData, source: InsertData) {
        this.sqlBuilder = source.sqlBuilder
        this.columns = source.columns
        this.projectOptionalValuesAsNullable = source.projectOptionalValuesAsNullable
        this.query = ''
        this.params = undefined
        this.withsGenerated = false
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
    } as unknown as QueryCopyConstructor<InsertData>
    static {
        InsertData.Copy.prototype = InsertData.prototype
    }
    __readInsertedId(idColumn: DBColumn, value: any, rowIndex: number | undefined): any {
        try {
            const adapterContext = this.sqlBuilder._prepareTypeAdapterReadContext(idColumn, undefined)
            return this.sqlBuilder._nextTypeAdapter.transformValueFromDB(value, adapterContext)
        } catch(e) {
            if (e instanceof TsSqlError) {
                if (rowIndex !== undefined) {
                    const reason = e.errorReason.reason
                    if (reason === 'INVALID_VALUE_RECEIVED_FROM_DATABASE' || reason === 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE' || reason === 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE') {
                        e.errorReason.rowIndex = rowIndex
                    }
                }
                throw e
            }
            const typeName = __valueSourceTypeNameOf(__asDBColumnValueSource(idColumn))
            if (rowIndex === undefined) {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName }, e)
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName, rowIndex }, e)
        }
    }

    buildQuery(): string {
        if (this.query) {
            return this.query
        }

        this.__generateWiths()
        if (this.__from) {
            this.query = this.sqlBuilder._buildInsertFromSelect(this, new SqlBuildContext(this.params = []))
        } else if (this.__multiple) {
            this.query = this.sqlBuilder._buildInsertMultiple(this, new SqlBuildContext(this.params = []))
        } else if (this.__sets === DEFAULT_VALUES) {
            this.query = this.sqlBuilder._buildInsertDefaultValues(this, new SqlBuildContext(this.params = []))
        } else {
            this.query = this.sqlBuilder._buildInsert(this, new SqlBuildContext(this.params = []))
        }
        return this.query
    }

    override toSql(_sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        this.__generateWiths()
        if (this.__from) {
            return this.sqlBuilder._buildInsertFromSelect(this, context)
        } else if (this.__multiple) {
            return this.sqlBuilder._buildInsertMultiple(this, context)
        } else if (this.__sets === DEFAULT_VALUES) {
            return this.sqlBuilder._buildInsertDefaultValues(this, context)
        } else {
            return this.sqlBuilder._buildInsert(this, context)
        }
    }
    __flattenColumns(columns: any): any {
        return __flattenSets(this.__table, this.__onConflictUpdateSets ? this.__onConflictUpdateShape : this.__shape, columns)
    }
    __expandColumns(columns: any[]): any[] {
        return __expandColumnNames(this.__table, this.__onConflictUpdateSets ? this.__onConflictUpdateShape : this.__shape, columns)
    }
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
    __setColumns(columns: any, mode: number): any {
        const result = this.derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }

        const onConflictUpdateSets = result.__onConflictUpdateSets
        if (onConflictUpdateSets) {
            const sets = result.__onConflictUpdateSets = __copySets(onConflictUpdateSets)
            result.__valuesForInsert = result.__valuesForInsert || result.getValuesForInsertOfColumns(columns)
            __applySets(result.sqlBuilder.discovery, sets, result.__onConflictUpdateShape, columns, mode)
        } else {
            const sets = result.__sets = __copySets(result.__sets)
            __applySets(result.sqlBuilder.discovery, sets, result.__shape, columns, mode)
        }
        return result
    }
    __ignoreColumns(columns: any[], mode: number): any {
        const result = this.derive()
        columns = result.__expandColumns(columns)
        const sqlBuilder = result.sqlBuilder
        const onConflictUpdateSets = result.__onConflictUpdateSets
        if (onConflictUpdateSets) {
            __ignoreSets(sqlBuilder.discovery, result.__onConflictUpdateSets = __copySets(onConflictUpdateSets), columns, mode)
        } else if (result.__multiple) {
            const multiple = result.__getSetsForMultipleInsert()
            for (let j = 0, length = multiple.length; j < length; j++) {
                __ignoreSets(sqlBuilder.discovery, multiple[j]!, columns, mode)
            }
        } else {
            __ignoreSets(sqlBuilder.discovery, result.__sets = __copySets(result.__sets), columns, mode)
        }
        return result
    }
    __keepOnlyColumns(columns: any[] | undefined, mode: number): any {
        const result = this.derive()
        const kept = columns ? __listedColumns(result.__expandColumns(columns)) : undefined
        const sqlBuilder = result.sqlBuilder
        const onConflictUpdateSets = result.__onConflictUpdateSets
        if (onConflictUpdateSets) {
            __keepOnlySets(sqlBuilder.discovery, result.__onConflictUpdateSets = __copySets(onConflictUpdateSets), kept, mode)
        } else if (result.__multiple) {
            const multiple = result.__getSetsForMultipleInsert()
            for (let j = 0, length = multiple.length; j < length; j++) {
                __keepOnlySets(sqlBuilder.discovery, multiple[j]!, kept, mode)
            }
        } else {
            __keepOnlySets(sqlBuilder.discovery, result.__sets = __copySets(result.__sets), kept, mode)
        }
        return result
    }
    __setColumnsForAll(columns: any, mode: number): any {
        const result = this.derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }
        __applySetsForAll(result.sqlBuilder.discovery, result.__getSetsForMultipleInsert(), result.__shape, columns, mode)
        return result
    }
    __disallowColumns(error: string | Error, columns: any[], mode: number): any {
        columns = this.__expandColumns(columns)
        const sqlBuilder = this.sqlBuilder
        const multiple = this.__multiple
        if (this.__onConflictUpdateSets) {
            __disallowSets(sqlBuilder.discovery, error, this.__onConflictUpdateSets, columns, mode, undefined)
        } else if (multiple) {
            for (let j = 0, length = multiple.length; j < length; j++) {
                __disallowSets(sqlBuilder.discovery, error, multiple[j]!, columns, mode, j)
            }
        } else {
            __disallowSets(sqlBuilder.discovery, error, this.__sets, columns, mode, undefined)
        }
        return this
    }
    __doUpdateDynamicSet(columns: any): any {
        const result = this.derive()
        columns = result.__flattenColumns(columns)
        if (columns) {
            return result.__setOnConflictUpdate(columns, 0)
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
        const result = this.derive()
        columns = result.__flattenColumns(columns)
        if (!columns) {
            return result
        }
        return result.__setOnConflictUpdate(columns, mode)
    }
    __setOnConflictUpdate(columns: any, mode: number): this {
        if (this.__onConflictUpdateSets) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }

        const sets = this.__onConflictUpdateSets = {}
        const shape = this.__shape
        if (shape) {
            this.__onConflictUpdateShape = shape
        }
        __applySets(this.sqlBuilder.discovery, sets, shape, columns, mode)
        this.__valuesForInsert = this.__valuesForInsert || this.getValuesForInsertOfColumns(columns)
        return this
    }

    override __generateWiths(): void {
        if (this.withsGenerated) {
            return
        }
        this.withsGenerated = true
        const sqlBuilder = this.sqlBuilder
        const withs = this.__withs
        __addWiths(this.__table, sqlBuilder.discovery, withs)
        __addWiths(this.__from, sqlBuilder.discovery, withs)
        const sets = this.__sets
        for (let prop in sets) {
            __addWiths(sets[prop], sqlBuilder.discovery, withs)
        }
        const multiple = this.__multiple
        if (multiple) {
            for (let i = 0, length = multiple.length; i < length; i++) {
                const row = multiple[i]!
                for (let prop in row) {
                    __addWiths(row[prop], sqlBuilder.discovery, withs)
                }
            }
        }
        this.registerTableOrViewWithOfColumns(this.columns, withs)
        __addWiths(this.__onConflictOnConstraint, sqlBuilder.discovery, withs)
        const onConflictOnColumns = this.__onConflictOnColumns
        if (onConflictOnColumns) {
            for (let i = 0, length = onConflictOnColumns.length; i < length; i++) {
                __addWiths(onConflictOnColumns[i], sqlBuilder.discovery, withs)
            }
        }
        __addWiths(this.__onConflictOnColumnsWhere, sqlBuilder.discovery, withs)
        const onConflictUpdateSets = this.__onConflictUpdateSets
        if (onConflictUpdateSets) {
            for (let prop in onConflictUpdateSets) {
                __addWiths(onConflictUpdateSets[prop], sqlBuilder.discovery, withs)
            }
        }
        __addWiths(this.__onConflictUpdateWhere, sqlBuilder.discovery, withs)
        const customization = this.__customization
        if (customization) {
            __addWiths(customization.beforeQuery, sqlBuilder.discovery, withs)
            __addWiths(customization.afterInsertKeyword, sqlBuilder.discovery, withs)
            __addWiths(customization.afterQuery, sqlBuilder.discovery, withs)
        }
    }
    override isAllowed(discovery: Discovery): boolean {
        let result = tableOrViewImplOf(this.__table).isAllowed(discovery)
        if (!result) {
            return false
        }
        result = __isAllowed(this.__from, discovery)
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
        const multiple = this.__multiple
        if (multiple) {
            for (let i = 0, length = multiple.length; i < length; i++) {
                const sets = multiple[i]!
                for (let prop in sets) {
                    const set = sets[prop]!
                    const result = __isAllowed(set, discovery)
                    if (!result) {
                        return false
                    }
                }
            }
        }
        if (this.columns) {
            result = isAllowedQueryColumns(this.columns, discovery)
            if (!result) {
                return false
            }
        }
        result = __isAllowed(this.__onConflictOnConstraint, discovery)
        if (!result) {
            return false
        }
        const onConflictOnColumns = this.__onConflictOnColumns
        if (onConflictOnColumns) {
            // A list, not a single value source: `__isAllowed` duck-types one object, so
            // handing it the array would always fall through to `true`. Mirrors `__addWiths`.
            for (let i = 0, length = onConflictOnColumns.length; i < length; i++) {
                result = __isAllowed(onConflictOnColumns[i], discovery)
                if (!result) {
                    return false
                }
            }
        }
        result = __isAllowed(this.__onConflictOnColumnsWhere, discovery)
        if (!result) {
            return false
        }
        const updateSets = this.__onConflictUpdateSets
        if (updateSets) {
            for (let prop in updateSets) {
                const set = updateSets[prop]!
                const result = __isAllowed(set, discovery)
                if (!result) {
                    return false
                }
            }
        }
        result = __isAllowed(this.__onConflictUpdateWhere, discovery)
        if (!result) {
            return false
        }
        if (this.__customization) {
            result = __isAllowed(this.__customization.beforeQuery, discovery)
            if (!result) {
                return false
            }
            result = __isAllowed(this.__customization.afterInsertKeyword, discovery)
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
        if (__hasAggregation(this.__from, discovery)) {
            return true
        }
        const sets = this.__sets
        for (let prop in sets) {
            if (__hasAggregation(sets[prop]!, discovery)) {
                return true
            }
        }
        const multiple = this.__multiple
        if (multiple) {
            for (let i = 0, length = multiple.length; i < length; i++) {
                const multipleSets = multiple[i]!
                for (let prop in multipleSets) {
                    if (__hasAggregation(multipleSets[prop]!, discovery)) {
                        return true
                    }
                }
            }
        }
        if (this.columns && hasAggregationQueryColumns(this.columns, discovery)) {
            return true
        }
        if (__hasAggregation(this.__onConflictOnConstraint, discovery)) {
            return true
        }
        const onConflictOnColumns = this.__onConflictOnColumns
        if (onConflictOnColumns) {
            // A list, not a single value source; see the same walk in `__isAllowed`.
            for (let i = 0, length = onConflictOnColumns.length; i < length; i++) {
                if (__hasAggregation(onConflictOnColumns[i], discovery)) {
                    return true
                }
            }
        }
        if (__hasAggregation(this.__onConflictOnColumnsWhere, discovery)) {
            return true
        }
        const updateSets = this.__onConflictUpdateSets
        if (updateSets) {
            for (let prop in updateSets) {
                if (__hasAggregation(updateSets[prop]!, discovery)) {
                    return true
                }
            }
        }
        if (__hasAggregation(this.__onConflictUpdateWhere, discovery)) {
            return true
        }
        if (this.__customization) {
            if (__hasAggregation(this.__customization.beforeQuery, discovery)) {
                return true
            }
            if (__hasAggregation(this.__customization.afterInsertKeyword, discovery)) {
                return true
            }
            if (__hasAggregation(this.__customization.afterQuery, discovery)) {
                return true
            }
        }
        return false
    }
}

export class InsertQueryBuilder extends AbstractSetsQueryBuilder<InsertData> implements InsertExpression<any, any, any, any>, ExecutableInsertReturningLastInsertedId<any, any, any>, ExecutableInsert<any, any>, CustomizableExecutableMultipleInsert<any, any, any>, CustomizableExecutableInsertFromSelect<any, any, any>, CustomizableExecutableInsertReturningLastInsertedId<any, any, any>, CustomizableExecutableSimpleInsert<any, any, any>, ComposableCustomizableExecutableInsert<any, any, any, any>, ExecutableInsertReturning<any, any, any, any>, CustomizableExecutableInsert<any, any>, OnConflictDoMultipleInsert<any, any, any>, InsertOnConflictSetsExpression<any, any, any, any>, ShapedInsertOnConflictSetsExpression<any, any, any, any, any>, OnConflictOnColumnWhere<any, any, any>, CustomizableExecutableInsertFromSelectOnConflict<any, any>, CustomizableExecutableSimpleInsertOnConflict<any, any>, CustomizableExecutableInsertDefaultValues<any, any>, OnConflictDoSimpleInsert<any, any, any>, CustomizableExecutableMultipleInsertOnConflict<any, any>, CustomizableExecutableInsertFromSelectOnConflictOptional<any, any>, CustomizableExecutableSimpleInsertOnConflictOptional<any, any>, CustomizableExecutableMultipleInsertOnConflictOptional<any, any>, ComposableCustomizableExecutableInsertProjectableAsNullable<any, any, any>, ComposableCustomizableExecutableInsertOptionalProjectableAsNullable<any, any, any>, OnConflictDoInsertFromSelect<any, any, any>, InsertValuesExpression<any, any, any, any, any>, InsertRowsExpression<any, any, any, any, any>, OnConflictDoUpdateWhere<any, any, any> {
    declare [source]: any
    declare [from]: any
    declare [using]: any
    declare [type]: any
    declare [resultType]: any

    protected facadeOf(data: InsertData): this {
        return new InsertQueryBuilderOf(data) as this
    }

    executeInsert(min?: number, max?: number): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, this[impl].__idColumn ? __unnamedResultColumn(this[impl].__idColumn) : [], this[impl].__customization)
            const idColumn = this[impl].__idColumn
            const multiple = this[impl].__multiple
            let result
            let returningLastInsertedId = !!idColumn
            if (multiple && multiple.length <= 0) {
                // See README.md, "Executing a query and reading its rows" (nothing to send)
                if (idColumn) {
                    result = this[impl].sqlBuilder._queryRunner.createResolvedPromise([])
                } else {
                    result = this[impl].sqlBuilder._queryRunner.createResolvedPromise(0)
                }
            } else if (!idColumn) {
                result = this[impl].sqlBuilder._queryRunner.executeQuery('insert', this[impl].query, executionParams).catch((e) => {
                    throw new TsSqlQueryExecutionError(source, this[impl].sqlBuilder._queryRunner.getErrorReason(e), e)
                })
            } else if (!multiple && !this[impl].__from) {
                result = this[impl].sqlBuilder._queryRunner.executeQuery('insertReturningLastInsertedId', this[impl].query, executionParams).then((value) => {
                    if (value === undefined) {
                        value = null
                    }
                    const nodeIdColumn = __asDBColumnValueSource(idColumn)
                    const result = this[impl].__readInsertedId(idColumn, value, undefined)
                    if (!this[impl].__onConflictDoNothing && !this[impl].__onConflictUpdateWhere && !this[impl].sqlBuilder._isInsertOnConflictUpdateSetEmpty(this[impl])) {
                        if (result === undefined) {
                            throw new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
                        } else if (result === null) {
                            throw new TsSqlProcessingError({ reason: 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE', value: result, typeName: __valueSourceTypeNameOf(nodeIdColumn) }, 'Expected a value as result of the insert returning last inserted id, but null value was found')
                        }
                    }
                    if (this[impl].__isMultiple) {
                        return [result]
                    } else {
                        return result
                    }
                }).catch((e) => {
                    throw new TsSqlQueryExecutionError(source, this[impl].sqlBuilder._queryRunner.getErrorReason(e), e)
                })
            } else {
                result = this[impl].sqlBuilder._queryRunner.executeQuery('insertReturningMultipleLastInsertedId', this[impl].query, executionParams).then((rows) => {
                    const nodeIdColumn = __asDBColumnValueSource(idColumn)
                    const length = rows.length
                    const output = new Array(length)
                    for (let index = 0; index < length; index++) {
                        const result = this[impl].__readInsertedId(idColumn, rows[index], index)
                        if (result === null || result === undefined) {
                            throw new TsSqlProcessingError({ reason: 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE', value: result, typeName: __valueSourceTypeNameOf(nodeIdColumn), rowIndex: index }, 'Expected a value as result of the insert returning last inserted id, but null or undefined value was found')
                        }
                        output[index] = result
                    }
                    return output
                }).catch((e) => {
                    throw new TsSqlQueryExecutionError(source, this[impl].sqlBuilder._queryRunner.getErrorReason(e), e)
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
                    this[impl].checkRowCount(source, count, min, max, 'insert', 'inserted')
                    return result
                })
            }
            return result
        } catch (e) {
            return this[impl].rejectExecution(source, e)
        }
    }
    executeInsertNoneOrOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, __resultColumnsOf(this[impl].columns, this[impl].sqlBuilder), this[impl].__customization)
            const multiple = this[impl].__multiple
            if (multiple && multiple.length <= 0) {
                return this[impl].sqlBuilder._queryRunner.createResolvedPromise(null)
            }
            return this[impl].executeOneRow(source, executionParams, this[impl].__oneColumn, 'insertReturningOneColumnOneRow', 'insertReturningOneRow', false)
        } catch (e) {
            return this[impl].rejectExecution(source, e)
        }
    }
    executeInsertOne(): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, __resultColumnsOf(this[impl].columns, this[impl].sqlBuilder), this[impl].__customization)
            const multiple = this[impl].__multiple
            if (multiple && multiple.length <= 0) {
                const noResult = new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
                return this[impl].sqlBuilder._queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, this[impl].sqlBuilder._queryRunner.getErrorReason(noResult), noResult))
            }
            return this[impl].executeOneRow(source, executionParams, this[impl].__oneColumn, 'insertReturningOneColumnOneRow', 'insertReturningOneRow', true)
        } catch (e) {
            return this[impl].rejectExecution(source, e)
        }
    }
    executeInsertMany(min?: number, max?: number): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionParams = __setQueryMetadata(source, this[impl].params!, this[impl].sqlBuilder, __resultColumnsOf(this[impl].columns, this[impl].sqlBuilder), this[impl].__customization)
            const multiple = this[impl].__multiple
            let result
            if (multiple && multiple.length <= 0) {
                result = this[impl].sqlBuilder._queryRunner.createResolvedPromise<any[]>([])
            } else {
                result = this[impl].executeManyRows(source, executionParams, this[impl].__oneColumn, 'insertReturningOneColumnManyRows', 'insertReturningManyRows')
            }
            if (min !== undefined || max !== undefined) {
                result = result.then((rows) => {
                    this[impl].checkRowCount(source, rows.length, min, max, 'insert', 'inserted')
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
        return new InsertQueryBuilderOf(result)
    }
    extendShape(extendShape: any): any {
        const result = this[impl].derive()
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
            return new InsertQueryBuilderOf(result)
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
        return new InsertQueryBuilderOf(result)
    }
    dynamicSet(columns?: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumns(columns, 0))
    }
    override set(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumns(columns, 0))
    }
    override setIfValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumns(columns, IF_VALUE))
    }
    override setIfSet(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumns(columns, IF_SET))
    }
    override setIfSetIfValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumns(columns, IF_SET | IF_VALUE))
    }
    override setIfNotSet(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumns(columns, IF_NOT_SET))
    }
    override setIfNotSetIfValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumns(columns, IF_NOT_SET | IF_VALUE))
    }
    override ignoreIfSet(...columns: any[]): any {
        return new InsertQueryBuilderOf(this[impl].__ignoreColumns(columns, 0))
    }
    override keepOnly(...columns: any[]): any {
        return new InsertQueryBuilderOf(this[impl].__keepOnlyColumns(columns, 0))
    }

    override setIfHasValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumns(columns, IF_HAS_VALUE))
    }
    override setIfHasValueIfValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumns(columns, IF_HAS_VALUE | IF_VALUE))
    }
    override setIfHasNoValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumns(columns, IF_HAS_NO_VALUE))
    }
    override setIfHasNoValueIfValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumns(columns, IF_HAS_NO_VALUE | IF_VALUE))
    }
    override ignoreIfHasValue(...columns: any[]): any {
        return new InsertQueryBuilderOf(this[impl].__ignoreColumns(columns, IF_HAS_VALUE))
    }
    override ignoreIfHasNoValue(...columns: any[]): any {
        return new InsertQueryBuilderOf(this[impl].__ignoreColumns(columns, IF_HAS_NO_VALUE))
    }
    override ignoreAnySetWithNoValue(): any {
        return new InsertQueryBuilderOf(this[impl].__keepOnlyColumns(undefined, IF_HAS_NO_VALUE))
    }


    setForAll(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumnsForAll(columns, 0))
    }
    setForAllIfValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumnsForAll(columns, IF_VALUE))
    }
    setForAllIfSet(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumnsForAll(columns, IF_SET))
    }
    setForAllIfSetIfValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumnsForAll(columns, IF_SET | IF_VALUE))
    }
    setForAllIfNotSet(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumnsForAll(columns, IF_NOT_SET))
    }
    setForAllIfNotSetIfValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumnsForAll(columns, IF_NOT_SET | IF_VALUE))
    }

    setForAllIfHasValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumnsForAll(columns, IF_HAS_VALUE))
    }
    setForAllIfHasValueIfValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumnsForAll(columns, IF_HAS_VALUE | IF_VALUE))
    }
    setForAllIfHasNoValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumnsForAll(columns, IF_HAS_NO_VALUE))
    }
    setForAllIfHasNoValueIfValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__setColumnsForAll(columns, IF_HAS_NO_VALUE | IF_VALUE))
    }

    override disallowIfSet(error: string | Error, ...columns: any[]): any {
        this[impl].__disallowColumns(error, columns, IF_SET)
        return this
    }
    override disallowIfNotSet(error: string | Error, ...columns: any[]): any {
        this[impl].__disallowColumns(error, columns, IF_NOT_SET)
        return this
    }
    override disallowIfValue(error: string | Error, ...columns: any[]): any {
        this[impl].__disallowColumns(error, columns, IF_HAS_VALUE)
        return this
    }
    override disallowIfNoValue(error: string | Error, ...columns: any[]): any {
        this[impl].__disallowColumns(error, columns, IF_HAS_NO_VALUE)
        return this
    }
    override disallowAnyOtherSet(error: string | Error, ...columns: any[]): any {
        const allowed = __listedColumns(this[impl].__expandColumns(columns))
        const multiple = this[impl].__multiple
        if (this[impl].__onConflictUpdateSets) {
            __disallowOtherSets(error, this[impl].__onConflictUpdateSets, this[impl].__onConflictUpdateShape || __tableWithColumnPaths(this[impl].__table), allowed, undefined)
        } else if (multiple) {
            const shape = this[impl].__shape || __tableWithColumnPaths(this[impl].__table)
            for (let j = 0, length = multiple.length; j < length; j++) {
                __disallowOtherSets(error, multiple[j]!, shape, allowed, j)
            }
        } else {
            __disallowOtherSets(error, this[impl].__sets, this[impl].__shape || __tableWithColumnPaths(this[impl].__table), allowed, undefined)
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
        if (!Array.isArray(columns)) {
            return new InsertQueryBuilderOf(this[impl].__setColumns(columns, 0))
        }
        if (columns.length == 1) {
            const result = this[impl].__setColumns(columns[0], 0)
            result.__isMultiple = true
            return new InsertQueryBuilderOf(result)
        }
        const result = this[impl].derive()
        result.__isMultiple = true
        const length = columns.length
        const multiple = new Array(length)
        for (let i = 0; i < length; i++) {
            multiple[i] = result.__flattenColumns(columns[i])
        }
        result.__multiple = multiple
        return new InsertQueryBuilderOf(result)
    }
    dynamicValues(columns: any): any {
        return this.values(columns)
    }
    from(select: IExecutableSelectQuery<any, any, any>): any {
        const result = this[impl].derive()
        result.__from = (select as unknown as HasImpl<SelectData>)[impl]
        return new InsertQueryBuilderOf(result)
    }

    defaultValues(): any {
        const result = this[impl].derive()
        result.__sets = DEFAULT_VALUES
        return new InsertQueryBuilderOf(result)
    }

    returningLastInsertedId(): any {
        const result = this[impl].derive()
        const table = result.__table
        const columnNames = __columnPathsOf(table)
        for (let i = 0, length = columnNames.length; i < length; i++) {
            const columnName = columnNames[i]!
            const column = __getColumnOfObject(table, columnName)
            if (!column) {
                continue
            }
            const nodeColumn = __asDBColumnValueSource(column)
            if (!nodeColumn[impl].isAutogeneratedPrimaryKey) {
                continue
            }
            if (result.__idColumn) {
                throw new TsSqlProcessingError({ reason: 'NO_AUTOGENERATED_ID_COLUMN_FOUND' }, 'To call returningLastInsertedId() the table must define only one autogenerated primary key column')
            }
            result.__idColumn = column
        }
        if (!result.__idColumn) {
            throw new TsSqlProcessingError({ reason: 'NO_AUTOGENERATED_ID_COLUMN_FOUND' }, 'To call returningLastInsertedId() the table must define one autogenerated primary key column')
        }
        return new InsertQueryBuilderOf(result)
    }

    onConflictDoNothing(): any {
        const result = this[impl].derive()
        result.__onConflictDoNothing = true
        return new InsertQueryBuilderOf(result)
    }
    onConflictDoUpdateDynamicSet(columns?: any): any {
        return new InsertQueryBuilderOf(this[impl].__doUpdateDynamicSet(columns))
    }
    onConflictDoUpdateSet(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__doUpdateSet(columns, 0))
    }
    onConflictDoUpdateSetIfValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__doUpdateSet(columns, IF_VALUE))
    }
    onConflictOn(...columns: AnyValueSource[]): any {
        const result = this[impl].derive()
        if (result.__onConflictOnColumns) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }
        result.__onConflictOnColumns = columns
        return new InsertQueryBuilderOf(result)
    }
    onConflictOnConstraint(constraint: RawFragment<any>): any {
        const result = this[impl].derive()
        if (result.__onConflictOnConstraint) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }
        result.__onConflictOnConstraint = constraint
        return new InsertQueryBuilderOf(result)
    }

    doNothing(): any {
        const result = this[impl].derive()
        result.__onConflictDoNothing = true
        return new InsertQueryBuilderOf(result)
    }
    doUpdateDynamicSet(columns?: any): any {
        return new InsertQueryBuilderOf(this[impl].__doUpdateDynamicSet(columns))
    }
    doUpdateSet(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__doUpdateSet(columns, 0))
    }
    doUpdateSetIfValue(columns: any): any {
        return new InsertQueryBuilderOf(this[impl].__doUpdateSet(columns, IF_VALUE))
    }


    where(condition: ILogicalValueSource<any, any>): any {
        const result = this[impl].derive()
        const where = asAlwaysIfValueSource(condition)
        if (result.__onConflictUpdateSets) {
            const current = result.__onConflictUpdateWhere
            result.__onConflictUpdateWhere = current ? current.and(where) : where
            const nodeCondition = __asNodeValueSource(condition)
            result.__valuesForInsert = result.__valuesForInsert || nodeCondition.__getValuesForInsert(result.sqlBuilder.discovery)
        } else if (result.__onConflictOnColumns) {
            const current = result.__onConflictOnColumnsWhere
            result.__onConflictOnColumnsWhere = current ? current.and(where) : where
        } else {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }
        return new InsertQueryBuilderOf(result)
    }
}

export const InsertQueryBuilderOf = facadeConstructorOf<InsertData, InsertQueryBuilder>(InsertQueryBuilder)

const DEFAULT_VALUES = {}
