import { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SelectData } from '../sqlBuilders/SqlBuilder.js'
import { hasAggregationQueryColumns, isAllowedQueryColumns, getValuesForInsertOfColumns, registerTableOrViewWithOfColumns } from '../tables/queryColumns.js'
import type { AnyTableOrView, TableLike, WithViewLike } from '../tables/TableOrViewLike.js'
import type { InsertCustomization } from '../expressions/insert.js'
import { type DBColumn, getColumnOfObject } from '../tables/Column.js'
import { columnPathsOf, expandColumnNames, flattenSets, flattenShape, tableWithColumnPaths } from '../tables/columnPaths.js'
import { TsSqlError, TsSqlQueryExecutionError, QueryExecutionSource, TsSqlProcessingError } from '../errors/TsSqlError.js'
import {
    type QueryCopyConstructor,
    executionContextOf,
    resultColumnsOf,
    unnamedResultColumn,
    facadeConstructorOf,
    checkRowCount,
    executeManyRows,
    executeOneRow,
    rejectExecution,
} from './AbstractQueryBuilder.js'
import { AbstractSetsQueryBuilder, MutationData } from './AbstractMutationQueryBuilder.js'
import {
    applySets,
    applySetsForAll,
    copySets,
    disallowOtherSets,
    disallowSets,
    ignoreSets,
    keepOnlySets,
    listedColumns,
    IF_HAS_NO_VALUE,
    IF_HAS_VALUE,
    IF_NOT_SET,
    IF_SET,
    IF_VALUE,
} from './sets.js'
import type { RawFragment } from '../nodes/RawFragment.js'
import type { AnyValueSource, ExecutableSelectQueryLike } from '../typeSystem/valueSource.js'
import type { LogicalValueSourceLike } from '../typeSystem/base.js'
import { andConditionNode } from '../typeSystem/logical.js'
import { isColumn } from '../nodes/nodeQuestions.js'
import { asDBColumnValueSource } from '../nodes/column.js'
import type { ValueSourceNode } from '../nodes/ValueSourceNode.js'
import { valueSourceTypeNameOf } from '../typeSystem/sqlFamilyQuestions.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { type Discovery, hasAggregationIn, isAllowedIn, addWithsOf } from '../nodes/queryPart.js'
import { impl } from '../nodes/impl.js'
import { selectDataOf } from '../nodes/inlineSelect.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { noParamsWritten } from '../nodes/QueryData.js'

/** The data of an insert */
export class InsertData extends MutationData {
    table: TableLike<any>
    shape?: { [property: string]: string } | undefined
    sets: { [property: string]: any }
    multiple?: { [property: string]: any }[] | undefined
    isMultiple: boolean
    idColumn?: DBColumn | undefined
    from?: SelectData | undefined
    withs: Array<WithViewLike<any>>
    customization?: InsertCustomization<any, any> | undefined
    onConflictOnConstraint?: RawFragment<any> | undefined
    onConflictOnColumns?: AnyValueSource[] | undefined
    onConflictOnColumnsWhere?: ValueSourceNode | undefined
    onConflictDoNothing?: boolean | undefined
    onConflictUpdateShape?: { [property: string]: string } | undefined
    onConflictUpdateSets?: { [property: string]: any } | undefined
    onConflictUpdateWhere?: ValueSourceNode | undefined
    valuesForInsert?: AnyTableOrView | undefined

    oneColumn?: boolean | undefined

    constructor(sqlBuilder: SqlBuilder, table: TableLike<any>) {
        super(sqlBuilder)
        this.table = table
        this.shape = undefined
        this.sets = {}
        this.multiple = undefined
        this.isMultiple = false
        this.idColumn = undefined
        this.from = undefined
        this.withs = []
        this.customization = undefined
        this.onConflictOnConstraint = undefined
        this.onConflictOnColumns = undefined
        this.onConflictOnColumnsWhere = undefined
        this.onConflictDoNothing = undefined
        this.onConflictUpdateShape = undefined
        this.onConflictUpdateSets = undefined
        this.onConflictUpdateWhere = undefined
        this.valuesForInsert = undefined
        this.oneColumn = undefined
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
        this.params = noParamsWritten
        this.queryContext = undefined
        this.withsGenerated = false
        this.table = source.table
        this.shape = source.shape
        this.sets = source.sets
        this.multiple = source.multiple
        this.isMultiple = source.isMultiple
        this.idColumn = source.idColumn
        this.from = source.from
        this.withs = []
        this.customization = source.customization
        this.onConflictOnConstraint = source.onConflictOnConstraint
        this.onConflictOnColumns = source.onConflictOnColumns
        this.onConflictOnColumnsWhere = source.onConflictOnColumnsWhere
        this.onConflictDoNothing = source.onConflictDoNothing
        this.onConflictUpdateShape = source.onConflictUpdateShape
        this.onConflictUpdateSets = source.onConflictUpdateSets
        this.onConflictUpdateWhere = source.onConflictUpdateWhere
        this.valuesForInsert = source.valuesForInsert
        this.oneColumn = source.oneColumn
    } as unknown as QueryCopyConstructor<InsertData>
    static {
        InsertData.Copy.prototype = InsertData.prototype
    }
    readInsertedId(idColumn: DBColumn, value: any, rowIndex: number | undefined): any {
        try {
            const adapterContext = this.sqlBuilder._prepareTypeAdapterReadContext(idColumn, undefined)
            return this.sqlBuilder.nextTypeAdapter.transformValueFromDB(value, adapterContext)
        } catch (e) {
            if (e instanceof TsSqlError) {
                if (rowIndex !== undefined) {
                    const reason = e.errorReason.reason
                    if (
                        reason === 'INVALID_VALUE_RECEIVED_FROM_DATABASE' ||
                        reason === 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE' ||
                        reason === 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE'
                    ) {
                        e.errorReason.rowIndex = rowIndex
                    }
                }
                throw e
            }
            const typeName = valueSourceTypeNameOf(asDBColumnValueSource(idColumn))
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

        this.generateWiths()
        const context = new SqlBuildContext((this.params = []))
        if (this.from) {
            this.query = this.sqlBuilder._buildInsertFromSelect(this, context)
        } else if (this.multiple) {
            this.query = this.sqlBuilder._buildInsertMultiple(this, context)
        } else if (this.sets === DEFAULT_VALUES) {
            this.query = this.sqlBuilder._buildInsertDefaultValues(this, context)
        } else {
            this.query = this.sqlBuilder._buildInsert(this, context)
        }
        this.queryContext = context.queryContext
        return this.query
    }

    override toSql(_sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        this.generateWiths()
        if (this.from) {
            return this.sqlBuilder._buildInsertFromSelect(this, context)
        } else if (this.multiple) {
            return this.sqlBuilder._buildInsertMultiple(this, context)
        } else if (this.sets === DEFAULT_VALUES) {
            return this.sqlBuilder._buildInsertDefaultValues(this, context)
        } else {
            return this.sqlBuilder._buildInsert(this, context)
        }
    }
    flattenColumns(columns: any): any {
        return flattenSets(this.table, this.onConflictUpdateSets ? this.onConflictUpdateShape : this.shape, columns)
    }
    expandColumns(columns: any[]): any[] {
        return expandColumnNames(this.table, this.onConflictUpdateSets ? this.onConflictUpdateShape : this.shape, columns)
    }
    getSetsForMultipleInsert(): { [property: string]: any }[] {
        const multiple = this.multiple
        if (!multiple) {
            const newSets = copySets(this.sets)
            this.sets = newSets
            return [newSets]
        }

        const result: { [property: string]: any }[] = []
        for (let i = 0, length = multiple.length; i < length; i++) {
            result.push(copySets(multiple[i]!))
        }
        this.multiple = result
        return result
    }
    setColumns(columns: any, mode: number): any {
        const result = this.derive()
        columns = result.flattenColumns(columns)
        if (!columns) {
            return result
        }

        const onConflictUpdateSets = result.onConflictUpdateSets
        if (onConflictUpdateSets) {
            const sets = (result.onConflictUpdateSets = copySets(onConflictUpdateSets))
            result.valuesForInsert = result.valuesForInsert || getValuesForInsertOfColumns(result.sqlBuilder.discovery, columns)
            applySets(result.sqlBuilder.discovery, sets, result.onConflictUpdateShape, columns, mode)
        } else {
            const sets = (result.sets = copySets(result.sets))
            applySets(result.sqlBuilder.discovery, sets, result.shape, columns, mode)
        }
        return result
    }
    ignoreColumns(columns: any[], mode: number): any {
        const result = this.derive()
        columns = result.expandColumns(columns)
        const sqlBuilder = result.sqlBuilder
        const onConflictUpdateSets = result.onConflictUpdateSets
        if (onConflictUpdateSets) {
            ignoreSets(sqlBuilder.discovery, (result.onConflictUpdateSets = copySets(onConflictUpdateSets)), columns, mode)
        } else if (result.multiple) {
            const multiple = result.getSetsForMultipleInsert()
            for (let j = 0, length = multiple.length; j < length; j++) {
                ignoreSets(sqlBuilder.discovery, multiple[j]!, columns, mode)
            }
        } else {
            ignoreSets(sqlBuilder.discovery, (result.sets = copySets(result.sets)), columns, mode)
        }
        return result
    }
    keepOnlyColumns(columns: any[] | undefined, mode: number): any {
        const result = this.derive()
        const kept = columns ? listedColumns(result.expandColumns(columns)) : undefined
        const sqlBuilder = result.sqlBuilder
        const onConflictUpdateSets = result.onConflictUpdateSets
        if (onConflictUpdateSets) {
            keepOnlySets(sqlBuilder.discovery, (result.onConflictUpdateSets = copySets(onConflictUpdateSets)), kept, mode)
        } else if (result.multiple) {
            const multiple = result.getSetsForMultipleInsert()
            for (let j = 0, length = multiple.length; j < length; j++) {
                keepOnlySets(sqlBuilder.discovery, multiple[j]!, kept, mode)
            }
        } else {
            keepOnlySets(sqlBuilder.discovery, (result.sets = copySets(result.sets)), kept, mode)
        }
        return result
    }
    setColumnsForAll(columns: any, mode: number): any {
        const result = this.derive()
        columns = result.flattenColumns(columns)
        if (!columns) {
            return result
        }
        applySetsForAll(result.sqlBuilder.discovery, result.getSetsForMultipleInsert(), result.shape, columns, mode)
        return result
    }
    disallowColumns(error: string | Error, columns: any[], mode: number): any {
        columns = this.expandColumns(columns)
        const sqlBuilder = this.sqlBuilder
        const multiple = this.multiple
        if (this.onConflictUpdateSets) {
            disallowSets(sqlBuilder.discovery, error, this.onConflictUpdateSets, columns, mode, undefined)
        } else if (multiple) {
            for (let j = 0, length = multiple.length; j < length; j++) {
                disallowSets(sqlBuilder.discovery, error, multiple[j]!, columns, mode, j)
            }
        } else {
            disallowSets(sqlBuilder.discovery, error, this.sets, columns, mode, undefined)
        }
        return this
    }
    doUpdateDynamicSet(columns: any): any {
        const result = this.derive()
        columns = result.flattenColumns(columns)
        if (columns) {
            return result.setOnConflictUpdate(columns, 0)
        }
        if (result.onConflictUpdateSets) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }
        result.onConflictUpdateSets = {}
        if (result.shape) {
            result.onConflictUpdateShape = result.shape
        }
        return result
    }
    doUpdateSet(columns: any, mode: number): any {
        const result = this.derive()
        columns = result.flattenColumns(columns)
        if (!columns) {
            return result
        }
        return result.setOnConflictUpdate(columns, mode)
    }
    setOnConflictUpdate(columns: any, mode: number): this {
        if (this.onConflictUpdateSets) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }

        const sets = (this.onConflictUpdateSets = {})
        const shape = this.shape
        if (shape) {
            this.onConflictUpdateShape = shape
        }
        applySets(this.sqlBuilder.discovery, sets, shape, columns, mode)
        this.valuesForInsert = this.valuesForInsert || getValuesForInsertOfColumns(this.sqlBuilder.discovery, columns)
        return this
    }

    override generateWiths(): void {
        if (this.withsGenerated) {
            return
        }
        this.withsGenerated = true
        const sqlBuilder = this.sqlBuilder
        const withs = this.withs
        addWithsOf(this.table, sqlBuilder.discovery, withs)
        addWithsOf(this.from, sqlBuilder.discovery, withs)
        const sets = this.sets
        for (const prop in sets) {
            addWithsOf(sets[prop], sqlBuilder.discovery, withs)
        }
        const multiple = this.multiple
        if (multiple) {
            for (let i = 0, length = multiple.length; i < length; i++) {
                const row = multiple[i]!
                for (const prop in row) {
                    addWithsOf(row[prop], sqlBuilder.discovery, withs)
                }
            }
        }
        registerTableOrViewWithOfColumns(this.sqlBuilder.discovery, this.columns, withs)
        addWithsOf(this.onConflictOnConstraint, sqlBuilder.discovery, withs)
        const onConflictOnColumns = this.onConflictOnColumns
        if (onConflictOnColumns) {
            for (let i = 0, length = onConflictOnColumns.length; i < length; i++) {
                addWithsOf(onConflictOnColumns[i], sqlBuilder.discovery, withs)
            }
        }
        addWithsOf(this.onConflictOnColumnsWhere, sqlBuilder.discovery, withs)
        const onConflictUpdateSets = this.onConflictUpdateSets
        if (onConflictUpdateSets) {
            for (const prop in onConflictUpdateSets) {
                addWithsOf(onConflictUpdateSets[prop], sqlBuilder.discovery, withs)
            }
        }
        addWithsOf(this.onConflictUpdateWhere, sqlBuilder.discovery, withs)
        const customization = this.customization
        if (customization) {
            addWithsOf(customization.beforeQuery, sqlBuilder.discovery, withs)
            addWithsOf(customization.afterInsertKeyword, sqlBuilder.discovery, withs)
            addWithsOf(customization.afterQuery, sqlBuilder.discovery, withs)
        }
    }
    override isAllowed(discovery: Discovery): boolean {
        let result = tableOrViewImplOf(this.table).isAllowed(discovery)
        if (!result) {
            return false
        }
        result = isAllowedIn(this.from, discovery)
        if (!result) {
            return false
        }
        const sets = this.sets
        for (const prop in sets) {
            const set = sets[prop]!
            const result = isAllowedIn(set, discovery)
            if (!result) {
                return false
            }
        }
        const multiple = this.multiple
        if (multiple) {
            for (let i = 0, length = multiple.length; i < length; i++) {
                const sets = multiple[i]!
                for (const prop in sets) {
                    const set = sets[prop]!
                    const result = isAllowedIn(set, discovery)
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
        result = isAllowedIn(this.onConflictOnConstraint, discovery)
        if (!result) {
            return false
        }
        const onConflictOnColumns = this.onConflictOnColumns
        if (onConflictOnColumns) {
            // A list, not a single value source: `isAllowedIn` asks the part of one object, and an
            // array has none, so it would always answer `true`. Mirrors `addWithsOf`.
            for (let i = 0, length = onConflictOnColumns.length; i < length; i++) {
                result = isAllowedIn(onConflictOnColumns[i], discovery)
                if (!result) {
                    return false
                }
            }
        }
        result = isAllowedIn(this.onConflictOnColumnsWhere, discovery)
        if (!result) {
            return false
        }
        const updateSets = this.onConflictUpdateSets
        if (updateSets) {
            for (const prop in updateSets) {
                const set = updateSets[prop]!
                const result = isAllowedIn(set, discovery)
                if (!result) {
                    return false
                }
            }
        }
        result = isAllowedIn(this.onConflictUpdateWhere, discovery)
        if (!result) {
            return false
        }
        if (this.customization) {
            result = isAllowedIn(this.customization.beforeQuery, discovery)
            if (!result) {
                return false
            }
            result = isAllowedIn(this.customization.afterInsertKeyword, discovery)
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
        if (hasAggregationIn(this.from, discovery)) {
            return true
        }
        const sets = this.sets
        for (const prop in sets) {
            if (hasAggregationIn(sets[prop], discovery)) {
                return true
            }
        }
        const multiple = this.multiple
        if (multiple) {
            for (let i = 0, length = multiple.length; i < length; i++) {
                const multipleSets = multiple[i]!
                for (const prop in multipleSets) {
                    if (hasAggregationIn(multipleSets[prop], discovery)) {
                        return true
                    }
                }
            }
        }
        if (this.columns && hasAggregationQueryColumns(this.columns, discovery)) {
            return true
        }
        if (hasAggregationIn(this.onConflictOnConstraint, discovery)) {
            return true
        }
        const onConflictOnColumns = this.onConflictOnColumns
        if (onConflictOnColumns) {
            // A list, not a single value source; see the same walk in `isAllowed`.
            for (let i = 0, length = onConflictOnColumns.length; i < length; i++) {
                if (hasAggregationIn(onConflictOnColumns[i], discovery)) {
                    return true
                }
            }
        }
        if (hasAggregationIn(this.onConflictOnColumnsWhere, discovery)) {
            return true
        }
        const updateSets = this.onConflictUpdateSets
        if (updateSets) {
            for (const prop in updateSets) {
                if (hasAggregationIn(updateSets[prop], discovery)) {
                    return true
                }
            }
        }
        if (hasAggregationIn(this.onConflictUpdateWhere, discovery)) {
            return true
        }
        if (this.customization) {
            if (hasAggregationIn(this.customization.beforeQuery, discovery)) {
                return true
            }
            if (hasAggregationIn(this.customization.afterInsertKeyword, discovery)) {
                return true
            }
            if (hasAggregationIn(this.customization.afterQuery, discovery)) {
                return true
            }
        }
        return false
    }
}

/** The insert: it serves every state of the interfaces of `expressions/insert.ts` (README.md, "A statement and its states") */
export class InsertQueryBuilder extends AbstractSetsQueryBuilder<InsertData> {
    protected facadeOf(data: InsertData): InsertQueryBuilder {
        return new InsertQueryBuilderOf(data)
    }

    executeInsert(min?: number, max?: number): Promise<unknown> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionContext = executionContextOf(
                source,
                this[impl].queryContext,
                this[impl].sqlBuilder,
                this[impl].idColumn ? unnamedResultColumn(this[impl].idColumn) : [],
                this[impl].customization,
            )
            const idColumn = this[impl].idColumn
            const multiple = this[impl].multiple
            let result
            const returningLastInsertedId = !!idColumn
            if (multiple && multiple.length <= 0) {
                // See README.md, "Executing a query and reading its rows" (nothing to send)
                if (idColumn) {
                    result = this[impl].sqlBuilder.queryRunner.createResolvedPromise([])
                } else {
                    result = this[impl].sqlBuilder.queryRunner.createResolvedPromise(0)
                }
            } else if (!idColumn) {
                result = this[impl].sqlBuilder.queryRunner.executeQuery('insert', this[impl].query, this[impl].params, executionContext).catch((e: unknown) => {
                    throw new TsSqlQueryExecutionError(source, this[impl].sqlBuilder.queryRunner.getErrorReason(e), e)
                })
            } else if (!multiple && !this[impl].from) {
                result = this[impl].sqlBuilder.queryRunner
                    .executeQuery('insertReturningLastInsertedId', this[impl].query, this[impl].params, executionContext)
                    .then((value) => {
                        if (value === undefined) {
                            value = null
                        }
                        const nodeIdColumn = asDBColumnValueSource(idColumn)
                        const result = this[impl].readInsertedId(idColumn, value, undefined)
                        if (
                            !this[impl].onConflictDoNothing &&
                            !this[impl].onConflictUpdateWhere &&
                            !this[impl].sqlBuilder._isInsertOnConflictUpdateSetEmpty(this[impl])
                        ) {
                            if (result === undefined) {
                                throw new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
                            } else if (result === null) {
                                throw new TsSqlProcessingError(
                                    { reason: 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE', value: result, typeName: valueSourceTypeNameOf(nodeIdColumn) },
                                    'Expected a value as result of the insert returning last inserted id, but null value was found',
                                )
                            }
                        }
                        if (this[impl].isMultiple) {
                            return [result]
                        } else {
                            return result
                        }
                    })
                    .catch((e: unknown) => {
                        throw new TsSqlQueryExecutionError(source, this[impl].sqlBuilder.queryRunner.getErrorReason(e), e)
                    })
            } else {
                result = this[impl].sqlBuilder.queryRunner
                    .executeQuery('insertReturningMultipleLastInsertedId', this[impl].query, this[impl].params, executionContext)
                    .then((rows) => {
                        const nodeIdColumn = asDBColumnValueSource(idColumn)
                        const length = rows.length
                        const output = new Array(length)
                        for (let index = 0; index < length; index++) {
                            const result = this[impl].readInsertedId(idColumn, rows[index], index)
                            if (result === null || result === undefined) {
                                throw new TsSqlProcessingError(
                                    {
                                        reason: 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE',
                                        value: result,
                                        typeName: valueSourceTypeNameOf(nodeIdColumn),
                                        rowIndex: index,
                                    },
                                    'Expected a value as result of the insert returning last inserted id, but null or undefined value was found',
                                )
                            }
                            output[index] = result
                        }
                        return output
                    })
                    .catch((e: unknown) => {
                        throw new TsSqlQueryExecutionError(source, this[impl].sqlBuilder.queryRunner.getErrorReason(e), e)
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
                    checkRowCount(source, count, min, max, 'insert', 'inserted')
                    return result
                })
            }
            return result
        } catch (e) {
            return rejectExecution(this[impl], source, e)
        }
    }
    executeInsertNoneOrOne(): Promise<unknown> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionContext = executionContextOf(
                source,
                this[impl].queryContext,
                this[impl].sqlBuilder,
                resultColumnsOf(this[impl].columns, this[impl].sqlBuilder),
                this[impl].customization,
            )
            const multiple = this[impl].multiple
            if (multiple && multiple.length <= 0) {
                return this[impl].sqlBuilder.queryRunner.createResolvedPromise(null)
            }
            return executeOneRow(this[impl], source, executionContext, this[impl].oneColumn, 'insertReturningOneColumnOneRow', 'insertReturningOneRow', false)
        } catch (e) {
            return rejectExecution(this[impl], source, e)
        }
    }
    executeInsertOne(): Promise<unknown> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionContext = executionContextOf(
                source,
                this[impl].queryContext,
                this[impl].sqlBuilder,
                resultColumnsOf(this[impl].columns, this[impl].sqlBuilder),
                this[impl].customization,
            )
            const multiple = this[impl].multiple
            if (multiple && multiple.length <= 0) {
                const noResult = new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
                return this[impl].sqlBuilder.queryRunner.createRejectedPromise(
                    new TsSqlQueryExecutionError(source, this[impl].sqlBuilder.queryRunner.getErrorReason(noResult), noResult),
                )
            }
            return executeOneRow(this[impl], source, executionContext, this[impl].oneColumn, 'insertReturningOneColumnOneRow', 'insertReturningOneRow', true)
        } catch (e) {
            return rejectExecution(this[impl], source, e)
        }
    }
    executeInsertMany(min?: number, max?: number): Promise<unknown[]> {
        const source = new QueryExecutionSource('Query executed at')
        try {
            this.query()
            const executionContext = executionContextOf(
                source,
                this[impl].queryContext,
                this[impl].sqlBuilder,
                resultColumnsOf(this[impl].columns, this[impl].sqlBuilder),
                this[impl].customization,
            )
            const multiple = this[impl].multiple
            let result
            if (multiple && multiple.length <= 0) {
                result = this[impl].sqlBuilder.queryRunner.createResolvedPromise<any[]>([])
            } else {
                result = executeManyRows(
                    this[impl],
                    source,
                    executionContext,
                    this[impl].oneColumn,
                    'insertReturningOneColumnManyRows',
                    'insertReturningManyRows',
                )
            }
            if (min !== undefined || max !== undefined) {
                result = result.then((rows) => {
                    checkRowCount(source, rows.length, min, max, 'insert', 'inserted')
                    return rows
                })
            }
            return result
        } catch (e) {
            return rejectExecution(this[impl], source, e)
        }
    }
    shapedAs(shape: object): InsertQueryBuilder {
        const result = this[impl].derive()
        result.shape = flattenShape(shape)
        return new InsertQueryBuilderOf(result)
    }
    extendShape(shape: object): InsertQueryBuilder {
        const result = this[impl].derive()
        const extendShape: { [property: string]: string } = flattenShape(shape)
        let currentShape
        if (result.onConflictUpdateSets) {
            currentShape = result.onConflictUpdateShape
        } else {
            currentShape = result.shape
        }
        if (!currentShape) {
            if (result.onConflictUpdateSets) {
                result.onConflictUpdateShape = extendShape
            } else {
                result.shape = extendShape
            }
            return new InsertQueryBuilderOf(result)
        }
        const properties = Object.getOwnPropertyNames(extendShape)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            const value = extendShape[property]
            // It will review only the properties that can be used as shape, skipping the other one to allow more complex usages
            if (typeof value === 'string' || isColumn(value)) {
                const currentShapeValue = currentShape[property]
                if (typeof currentShapeValue === 'string' || isColumn(currentShapeValue)) {
                    throw new TsSqlProcessingError(
                        { reason: 'INVALID_SHAPE_OVERRIDE', property },
                        'You cannot override the previously defined shape property with name ' + property,
                    )
                }
            }
        }
        currentShape = { ...currentShape, ...extendShape }
        if (result.onConflictUpdateSets) {
            result.onConflictUpdateShape = currentShape
        } else {
            result.shape = currentShape
        }
        return new InsertQueryBuilderOf(result)
    }
    dynamicSet(columns?: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumns(columns, 0))
    }
    override set(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumns(columns, 0))
    }
    override setIfValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumns(columns, IF_VALUE))
    }
    override setIfSet(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumns(columns, IF_SET))
    }
    override setIfSetIfValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumns(columns, IF_SET | IF_VALUE))
    }
    override setIfNotSet(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumns(columns, IF_NOT_SET))
    }
    override setIfNotSetIfValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumns(columns, IF_NOT_SET | IF_VALUE))
    }
    override ignoreIfSet(...columns: string[]): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].ignoreColumns(columns, 0))
    }
    override keepOnly(...columns: string[]): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].keepOnlyColumns(columns, 0))
    }

    override setIfHasValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumns(columns, IF_HAS_VALUE))
    }
    override setIfHasValueIfValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumns(columns, IF_HAS_VALUE | IF_VALUE))
    }
    override setIfHasNoValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumns(columns, IF_HAS_NO_VALUE))
    }
    override setIfHasNoValueIfValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumns(columns, IF_HAS_NO_VALUE | IF_VALUE))
    }
    override ignoreIfHasValue(...columns: string[]): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].ignoreColumns(columns, IF_HAS_VALUE))
    }
    override ignoreIfHasNoValue(...columns: string[]): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].ignoreColumns(columns, IF_HAS_NO_VALUE))
    }
    override ignoreAnySetWithNoValue(): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].keepOnlyColumns(undefined, IF_HAS_NO_VALUE))
    }

    setForAll(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumnsForAll(columns, 0))
    }
    setForAllIfValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumnsForAll(columns, IF_VALUE))
    }
    setForAllIfSet(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumnsForAll(columns, IF_SET))
    }
    setForAllIfSetIfValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumnsForAll(columns, IF_SET | IF_VALUE))
    }
    setForAllIfNotSet(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumnsForAll(columns, IF_NOT_SET))
    }
    setForAllIfNotSetIfValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumnsForAll(columns, IF_NOT_SET | IF_VALUE))
    }

    setForAllIfHasValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumnsForAll(columns, IF_HAS_VALUE))
    }
    setForAllIfHasValueIfValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumnsForAll(columns, IF_HAS_VALUE | IF_VALUE))
    }
    setForAllIfHasNoValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumnsForAll(columns, IF_HAS_NO_VALUE))
    }
    setForAllIfHasNoValueIfValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].setColumnsForAll(columns, IF_HAS_NO_VALUE | IF_VALUE))
    }

    override disallowIfSet(error: string | Error, ...columns: string[]): InsertQueryBuilder {
        this[impl].disallowColumns(error, columns, IF_SET)
        return this
    }
    override disallowIfNotSet(error: string | Error, ...columns: string[]): InsertQueryBuilder {
        this[impl].disallowColumns(error, columns, IF_NOT_SET)
        return this
    }
    override disallowIfValue(error: string | Error, ...columns: string[]): InsertQueryBuilder {
        this[impl].disallowColumns(error, columns, IF_HAS_VALUE)
        return this
    }
    override disallowIfNoValue(error: string | Error, ...columns: string[]): InsertQueryBuilder {
        this[impl].disallowColumns(error, columns, IF_HAS_NO_VALUE)
        return this
    }
    override disallowAnyOtherSet(error: string | Error, ...columns: string[]): InsertQueryBuilder {
        const allowed = listedColumns(this[impl].expandColumns(columns))
        const multiple = this[impl].multiple
        if (this[impl].onConflictUpdateSets) {
            disallowOtherSets(
                error,
                this[impl].onConflictUpdateSets,
                this[impl].onConflictUpdateShape || tableWithColumnPaths(this[impl].table),
                allowed,
                undefined,
            )
        } else if (multiple) {
            const shape = this[impl].shape || tableWithColumnPaths(this[impl].table)
            for (let j = 0, length = multiple.length; j < length; j++) {
                disallowOtherSets(error, multiple[j]!, shape, allowed, j)
            }
        } else {
            disallowOtherSets(error, this[impl].sets, this[impl].shape || tableWithColumnPaths(this[impl].table), allowed, undefined)
        }
        return this
    }

    setForAllWhen(when: boolean, columns: object): InsertQueryBuilder {
        if (when) {
            return this.setForAll(columns)
        }
        return this
    }
    setForAllIfValueWhen(when: boolean, columns: object): InsertQueryBuilder {
        if (when) {
            return this.setForAllIfValue(columns)
        }
        return this
    }
    setForAllIfSetWhen(when: boolean, columns: object): InsertQueryBuilder {
        if (when) {
            return this.setForAllIfSet(columns)
        }
        return this
    }
    setForAllIfSetIfValueWhen(when: boolean, columns: object): InsertQueryBuilder {
        if (when) {
            return this.setForAllIfSetIfValue(columns)
        }
        return this
    }
    setForAllIfNotSetWhen(when: boolean, columns: object): InsertQueryBuilder {
        if (when) {
            return this.setForAllIfNotSet(columns)
        }
        return this
    }
    setForAllIfNotSetIfValueWhen(when: boolean, columns: object): InsertQueryBuilder {
        if (when) {
            return this.setForAllIfNotSetIfValue(columns)
        }
        return this
    }

    setForAllIfHasValueWhen(when: boolean, columns: object): InsertQueryBuilder {
        if (when) {
            return this.setForAllIfHasValue(columns)
        }
        return this
    }
    setForAllIfHasValueIfValueWhen(when: boolean, columns: object): InsertQueryBuilder {
        if (when) {
            return this.setForAllIfHasValueIfValue(columns)
        }
        return this
    }
    setForAllIfHasNoValueWhen(when: boolean, columns: object): InsertQueryBuilder {
        if (when) {
            return this.setForAllIfHasNoValue(columns)
        }
        return this
    }
    setForAllIfHasNoValueIfValueWhen(when: boolean, columns: object): InsertQueryBuilder {
        if (when) {
            return this.setForAllIfHasNoValueIfValue(columns)
        }
        return this
    }

    values(columns: object): InsertQueryBuilder {
        if (!Array.isArray(columns)) {
            return new InsertQueryBuilderOf(this[impl].setColumns(columns, 0))
        }
        if (columns.length === 1) {
            const result = this[impl].setColumns(columns[0], 0)
            result.isMultiple = true
            return new InsertQueryBuilderOf(result)
        }
        const result = this[impl].derive()
        result.isMultiple = true
        const length = columns.length
        const multiple = new Array(length)
        for (let i = 0; i < length; i++) {
            multiple[i] = result.flattenColumns(columns[i])
        }
        result.multiple = multiple
        return new InsertQueryBuilderOf(result)
    }
    dynamicValues(columns: object): InsertQueryBuilder {
        return this.values(columns)
    }
    from(select: ExecutableSelectQueryLike<any, any, any>): InsertQueryBuilder {
        const from = selectDataOf(select)
        if (!from) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: select, typeName: 'select' },
                'Invalid query to insert from, which must be a select: ' + valueForMessage(select),
            )
        }
        const result = this[impl].derive()
        result.from = from
        return new InsertQueryBuilderOf(result)
    }

    defaultValues(): InsertQueryBuilder {
        const result = this[impl].derive()
        result.sets = DEFAULT_VALUES
        return new InsertQueryBuilderOf(result)
    }

    returningLastInsertedId(): InsertQueryBuilder {
        const result = this[impl].derive()
        const table = result.table
        const columnNames = columnPathsOf(table)
        for (let i = 0, length = columnNames.length; i < length; i++) {
            const columnName = columnNames[i]!
            const column = getColumnOfObject(table, columnName)
            if (!column) {
                continue
            }
            const nodeColumn = asDBColumnValueSource(column)
            if (!nodeColumn[impl].isAutogeneratedPrimaryKey) {
                continue
            }
            if (result.idColumn) {
                throw new TsSqlProcessingError(
                    { reason: 'NO_AUTOGENERATED_ID_COLUMN_FOUND' },
                    'To call returningLastInsertedId() the table must define only one autogenerated primary key column',
                )
            }
            result.idColumn = column
        }
        if (!result.idColumn) {
            throw new TsSqlProcessingError(
                { reason: 'NO_AUTOGENERATED_ID_COLUMN_FOUND' },
                'To call returningLastInsertedId() the table must define one autogenerated primary key column',
            )
        }
        return new InsertQueryBuilderOf(result)
    }

    onConflictDoNothing(): InsertQueryBuilder {
        const result = this[impl].derive()
        result.onConflictDoNothing = true
        return new InsertQueryBuilderOf(result)
    }
    onConflictDoUpdateDynamicSet(columns?: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].doUpdateDynamicSet(columns))
    }
    onConflictDoUpdateSet(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].doUpdateSet(columns, 0))
    }
    onConflictDoUpdateSetIfValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].doUpdateSet(columns, IF_VALUE))
    }
    onConflictOn(...columns: AnyValueSource[]): InsertQueryBuilder {
        const result = this[impl].derive()
        if (result.onConflictOnColumns) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }
        result.onConflictOnColumns = columns
        return new InsertQueryBuilderOf(result)
    }
    onConflictOnConstraint(constraint: RawFragment<any>): InsertQueryBuilder {
        const result = this[impl].derive()
        if (result.onConflictOnConstraint) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }
        result.onConflictOnConstraint = constraint
        return new InsertQueryBuilderOf(result)
    }

    doNothing(): InsertQueryBuilder {
        const result = this[impl].derive()
        result.onConflictDoNothing = true
        return new InsertQueryBuilderOf(result)
    }
    doUpdateDynamicSet(columns?: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].doUpdateDynamicSet(columns))
    }
    doUpdateSet(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].doUpdateSet(columns, 0))
    }
    doUpdateSetIfValue(columns: object): InsertQueryBuilder {
        return new InsertQueryBuilderOf(this[impl].doUpdateSet(columns, IF_VALUE))
    }

    where(condition: LogicalValueSourceLike<any, any>): InsertQueryBuilder {
        const result = this[impl].derive()
        if (result.onConflictUpdateSets) {
            const where = andConditionNode(undefined, condition)!
            result.onConflictUpdateWhere = andConditionNode(result.onConflictUpdateWhere, condition)
            result.valuesForInsert = result.valuesForInsert || where.getValuesForInsert(result.sqlBuilder.discovery)
        } else if (result.onConflictOnColumns) {
            result.onConflictOnColumnsWhere = andConditionNode(result.onConflictOnColumnsWhere, condition)
        } else {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
        }
        return new InsertQueryBuilderOf(result)
    }
}

export const InsertQueryBuilderOf = facadeConstructorOf<InsertData, InsertQueryBuilder>(InsertQueryBuilder)

const DEFAULT_VALUES = {}
