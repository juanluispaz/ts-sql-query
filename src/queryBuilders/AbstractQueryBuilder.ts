import type { QueryColumns, SqlBuilder, FlatQueryColumns } from '../sqlBuilders/SqlBuilder.js'
import type { SqlBuildContext } from '../internal/SqlBuildContext.js'
import { flattenQueryColumns, isUsableValue } from '../sqlBuilders/queryColumns.js'
import type { DBColumn } from '../utils/Column.js'
import type { AnyTableOrView, IWithView } from '../utils/ITableOrView.js'
import { __registerRequiredColumn } from '../utils/queryDataDiscovery.js'
import { type QueryExecutionSource, TsSqlError, TsSqlProcessingError, TsSqlQueryExecutionError } from '../TsSqlError.js'
import { paramsForExecution, QueryParamContextImpl, queryContextOf } from '../internal/QueryContextImpl.js'
import type { QueryResultColumn, QueryRunner } from '../queryRunners/QueryRunner.js'
import type { ProjectionOutput } from '../TypeAdapter.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import { __classOf, __unadaptedClassOf, __sqlDataTypeOf, __typeAdapterOf } from '../nodes/adaptedTypeClass.js'
import { __isUuidTextClass } from '../typeSystem/dataTypeQuestions.js'
import { BooleanConditionType, BooleanType } from '../typeSystem/logical.js'
import { DoubleType, IntType } from '../typeSystem/number.js'
import { LocalDateTimeType, LocalDateType, LocalTimeType } from '../typeSystem/localDates.js'
import { PlainDateTimeType, PlainDateType, PlainTimeType } from '../typeSystem/plainDates.js'
import { PlainMonthDayType, PlainYearMonthType } from '../typeSystem/plainYearMonths.js'
import { DurationType } from '../typeSystem/durations.js'
import { InstantType } from '../typeSystem/instants.js'
import { ZonedDateTimeType } from '../typeSystem/zonedDateTimes.js'
import { libraryConversionFromDB } from '../utils/symbols.js'
import { __valueSourceTypeNameOf } from '../typeSystem/dataTypes.js'
import { __asNodeValueSource, isValueSource } from '../typeSystem/valueSourceFactory.js'
import { allValuesFromSameLeftJoin } from '../internal/columnsFrom.js'

// See README.md, "`__derive` and the copy constructors"
export interface QueryCopyConstructor<T> {
    new (source: T): T
    prototype: T
}

type OneRowQueryType = 'selectOneRow' | 'insertReturningOneRow' | 'updateReturningOneRow' | 'deleteReturningOneRow'
type OneColumnOneRowQueryType = 'selectOneColumnOneRow' | 'insertReturningOneColumnOneRow' | 'updateReturningOneColumnOneRow' | 'deleteReturningOneColumnOneRow'
type ManyRowsQueryType = 'selectManyRows' | 'insertReturningManyRows' | 'updateReturningManyRows' | 'deleteReturningManyRows'
type OneColumnManyRowsQueryType = 'selectOneColumnManyRows' | 'insertReturningOneColumnManyRows' | 'updateReturningOneColumnManyRows' | 'deleteReturningOneColumnManyRows'

export abstract class AbstractQueryBuilder {
    __sqlBuilder: SqlBuilder
    __columns?: QueryColumns | undefined
    protected __projectOptionalValuesAsNullable?: boolean | undefined

    protected __query = ''
    protected __params: any[] = []
    protected __withsGenerated = false

    constructor(sqlBuilder: SqlBuilder) {
        this.__sqlBuilder = sqlBuilder
    }

    // See README.md, "A query is immutable"
    abstract __derive(): this

    abstract __toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string

    __toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this.__toSql(sqlBuilder, context, forceTypeCast)
    }

    projectingOptionalValuesAsNullable(): any {
        const result = this.__derive()
        result.__projectOptionalValuesAsNullable = true
        return result
    }

    // See README.md, "Executing a query and reading its rows"
    protected __rejectExecution(source: QueryExecutionSource, error: unknown, query: string = this.__query): Promise<any> {
        return __rejectedExecution(this.__sqlBuilder._queryRunner, source, error, query)
    }

    /**
     * Executes the query that gives at most one row: the value of its only column (`oneColumn`), or the object of the
     * row. Without a row it gives null, or a NO_RESULT error when the row is required.
     */
    protected __executeOneRow(source: QueryExecutionSource, executionParams: any[], oneColumn: boolean | undefined, oneColumnQueryType: OneColumnOneRowQueryType, rowQueryType: OneRowQueryType, required: boolean): Promise<any> {
        if (oneColumn) {
            return this.__sqlBuilder._queryRunner.executeQuery(oneColumnQueryType, this.__query, executionParams).then((value) => {
                const valueSource = this.__columns!['result']!
                if (!isValueSource(valueSource)) {
                    throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'invalid result column' }, 'The result column must be a ValueSource')
                }
                if (value === undefined) {
                    if (required) {
                        throw new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
                    }
                    return null
                }
                return this.__transformOneColumnValue(valueSource, value, ++readNumber)
            }).catch((e) => {
                throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
            })
        }
        return this.__sqlBuilder._queryRunner.executeQuery(rowQueryType, this.__query, executionParams).then((row) => {
            if (row) {
                return this.__transformRow(row, ++readNumber)
            }
            if (required) {
                throw new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
            }
            return null
        }).catch((e) => {
            throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
        })
    }

    /** Executes the query that gives many rows: the value of its only column of each one (`oneColumn`), or their objects */
    protected __executeManyRows(source: QueryExecutionSource, executionParams: any[], oneColumn: boolean | undefined, oneColumnQueryType: OneColumnManyRowsQueryType, rowsQueryType: ManyRowsQueryType): Promise<any[]> {
        if (oneColumn) {
            return this.__sqlBuilder._queryRunner.executeQuery(oneColumnQueryType, this.__query, executionParams).then((values) => {
                const valueSource = this.__columns!['result']!
                if (!isValueSource(valueSource)) {
                    throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'invalid result column' }, 'The result column must be a ValueSource')
                }

                const read = ++readNumber
                const length = values.length
                const output = new Array(length)
                for (let i = 0; i < length; i++) {
                    let value = values[i]
                    if (value === undefined) {
                        value = null
                    }
                    output[i] = this.__transformOneColumnValue(valueSource, value, read, i)
                }
                return output
            }).catch((e) => {
                throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
            })
        }
        return this.__sqlBuilder._queryRunner.executeQuery(rowsQueryType, this.__query, executionParams).then((rows) => {
            const read = ++readNumber
            const length = rows.length
            const output = new Array(length)
            for (let index = 0; index < length; index++) {
                output[index] = this.__transformRow(rows[index], read, index)
            }
            return output
        }).catch((e) => {
            throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
        })
    }

    /** `operation` and `done` are the verb and its participle in the messages: `'insert'`, `'inserted'` */
    protected __checkRowCount(source: QueryExecutionSource, count: number, min: number | undefined, max: number | undefined, operation: string, done: string): void {
        if (min !== undefined && count < min) {
            throw new TsSqlQueryExecutionError(source, { reason: 'MINIMUM_ROWS_NOT_REACHED', count, min }, "The " + operation + " operation didn't " + operation + " the minimum of " + min + " row(s)")
        }
        if (max !== undefined && count > max) {
            throw new TsSqlQueryExecutionError(source, { reason: 'MAXIMUM_ROWS_EXCEEDED', count, max }, "The " + operation + " operation " + done + " more than the maximum of " + max + " row(s)")
        }
    }

    /**
     * The value read from the database, converted by the transformValueFromDB of its type adapter or of the connection:
     * read where it leaves the database in output (its requested type is the one its transformProjection requests), or
     * without output, as it is. The path of its column, for the errors, is `columnPrefix + column`, written only when
     * there is an error
     */
    protected __transformValueFromDB(valueSource: AnyValueSource, value: any, output: ProjectionOutput | undefined, columnPrefix: string, column: string | undefined, index?: number, count?: boolean) {
        const nodeValueSource = __asNodeValueSource(valueSource)
        if (__isUuidTextClass(__classOf(valueSource)) && typeof value === 'string' && this.__sqlBuilder._lowerCaseUuidTextReceived()) {
            // The text of a uuid, which the database gives in upper case
            value = value.toLowerCase()
        }
        let result
        try {
            const adapterContext = this.__sqlBuilder._prepareTypeAdapterReadContext(valueSource, output)
            result = this.__sqlBuilder._nextTypeAdapter.transformValueFromDB(value, adapterContext)
        } catch(e) {
            if (e instanceof TsSqlError) {
                if (e.errorReason.reason === 'INVALID_VALUE_RECEIVED_FROM_DATABASE' || e.errorReason.reason === 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE' || e.errorReason.reason === 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE') {
                    e.errorReason.rowIndex = index
                    e.errorReason.columnPath = column === undefined ? undefined : columnPrefix + column
                }
                throw e
            } else {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: __valueSourceTypeNameOf(nodeValueSource), rowIndex: index, columnPath: column === undefined ? undefined : columnPrefix + column }, e)
            }
        }
        if (result !== null && result !== undefined) {
            return result
        }
        if (nodeValueSource.__optionalType === 'required') {
            const columnPath = column === undefined ? undefined : columnPrefix + column
            let errorMessage = 'Expected a value as result'
            if (columnPath !== undefined) {
                errorMessage += ' of the column `' + columnPath + '`'
            }
            if (index !== undefined) {
                errorMessage += ' at index `' + index + '`'
            }
            if (count) {
                errorMessage += ' of the count number of rows query'
            }
            errorMessage += ', but null or undefined value was found'
            throw new TsSqlProcessingError({ reason: 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE', value: result, typeName: __valueSourceTypeNameOf(nodeValueSource), rowIndex: index, columnPath }, errorMessage)
        }
        return result
    }

    /** `read` is the number of the reading of the result of an execution, taken from `readNumber` when it starts */
    private __transformRow(row: any, read: number, index?: number): any {
        const columns = this.__columns!
        return this.__transformRootObject(!!this.__projectOptionalValuesAsNullable, '', columns, row, 'resultColumn', read, index)
    }

    /**
     * The value of the only column of a query that selects or returns one column: an aggregated array goes through the
     * same handling it gets as a property of an object (its JSON parsed, and each element transformed)
     */
    private __transformOneColumnValue(valueSource: AnyValueSource, value: any, read: number, index?: number): any {
        const nodeValueSource = __asNodeValueSource(valueSource)
        if (nodeValueSource.__aggregatedArrayColumns) {
            return this.__transformAggregatedArray(!!nodeValueSource.__aggregatedProjectingOptionalValuesAsNullable, '', valueSource, value, read, index)
        }
        return this.__transformValueFromDB(valueSource, value, 'resultColumn', '', undefined, index)
    }
    /** The object of a row, or of an element of an aggregated array (output aggregatedArrayValue) */
    private __transformRootObject(projectOptionalValuesAsNullable: boolean, errorPrefix: string, columns: QueryColumns, row: any, output: ProjectionOutput, read: number, index?: number): any {
        const result: any = {}
        for (let prop in columns) {
            const valueSource = columns[prop]!
            let transformed
            if (!isUsableValue(prop, valueSource, columns)) {
                continue
            }
            if (isValueSource(valueSource)) {
                const value = prop in row ? row[prop] : row[this.__sqlBuilder._resultColumnKey(prop)]
                const nodeValueSource = __asNodeValueSource(valueSource)
                if (nodeValueSource.__aggregatedArrayColumns) {
                    transformed = this.__transformAggregatedArray(!!nodeValueSource.__aggregatedProjectingOptionalValuesAsNullable, errorPrefix + prop, valueSource, value, read, index)
                } else {
                    transformed = this.__transformValueFromDB(valueSource, value, output, errorPrefix, prop, index)
                }
            } else {
                transformed = this.__transformProjectedObject(projectOptionalValuesAsNullable, errorPrefix, prop + '.', valueSource, row, output, read, index)
            }
            if (transformed !== undefined && transformed !== null) {
                result[prop] = transformed
            } else if (projectOptionalValuesAsNullable) {
                result[prop] = null
            }
        }
        return result
    }

    private __transformAggregatedArray(projectOptionalValuesAsNullable: boolean, errorPrefix: string, valueSource: AnyValueSource, value: any, read: number, index?: number): any {
        const nodeValueSource = __asNodeValueSource(valueSource)
        if (value === null || value === undefined) {
            if (nodeValueSource.__optionalType === 'required') {
                return []
            } else {
                return null
            }
        }

        let json = value
        if (typeof value === 'string') {
            try {
                json = connectionConvertsFromDB(this.__sqlBuilder) || needsTheTextOfItsNumbers(nodeValueSource) ? parseJsonPreservingNumbers(value) : JSON.parse(value)
            } catch (e) {
                let errorMessage = 'Invalid JSON string coming from the database for the column `' + errorPrefix + '`'
                if (index !== undefined) {
                    errorMessage += ' at index `' + index + '`'
                }
                errorMessage += '. ' + e + '. JSON: ' + value
                throw new TsSqlProcessingError({ reason: 'INVALID_JSON_RECEIVED_FROM_DATABASE', value: value, typeName: __valueSourceTypeNameOf(nodeValueSource), rowIndex: index, columnPath: errorPrefix }, errorMessage)
            }
        }

        if (json === null || json === undefined) {
            if (nodeValueSource.__optionalType === 'required') {
                return []
            } else {
                return null
            }
        }
        if (!Array.isArray(json)) {
            let errorMessage = 'Invalid JSON string coming from the database for the column `' + errorPrefix + '`'
            if (index !== undefined) {
                errorMessage += ' at index `' + index + '`'
            }
            errorMessage += '. An array were expected'
            throw new TsSqlProcessingError({ reason: 'INVALID_JSON_RECEIVED_FROM_DATABASE', value: value, typeName: __valueSourceTypeNameOf(nodeValueSource), rowIndex: index, columnPath: errorPrefix }, errorMessage)
        }

        const columns = nodeValueSource.__aggregatedArrayColumns!
        const result: any[] = []

        if (isValueSource(columns)) {
            const nodeColumn = __asNodeValueSource(columns)
            if (nodeColumn.__aggregatedArrayColumns) {
                for (let i = 0, length = json.length; i < length; i++) {
                    const resultValue = this.__transformAggregatedArray(!!nodeColumn.__aggregatedProjectingOptionalValuesAsNullable, errorPrefix + '[' + i + ']', columns, json[i], read, index)
                    if (resultValue === null || resultValue === undefined) {
                        continue
                    }
                    result.push(resultValue)
                }
            } else {
                for (let i = 0, length = json.length; i < length; i++) {
                    const resultValue = this.__transformValueFromDB(columns, json[i], 'aggregatedArrayValue', '', errorPrefix + '[' + i + ']', index)
                    if (resultValue === null || resultValue === undefined) {
                        continue
                    }
                    result.push(resultValue)
                }
            }
        } else if (nodeValueSource.__aggregatedArrayMode === 'ResultObject') {
            for (let i = 0, length = json.length; i < length; i++) {
                let row = json[i]
                const resultObject = this.__transformRootObject(!!nodeValueSource.__aggregatedProjectingOptionalValuesAsNullable, errorPrefix + '[' + i + '].', columns, row, 'aggregatedArrayValue', read, index)
                if (resultObject === null || resultObject === undefined) {
                    continue
                }
                result.push(resultObject)
            }
        } else {
            for (let i = 0, length = json.length; i < length; i++) {
                const row = json[i]
                const resultObject = this.__transformProjectedObject(projectOptionalValuesAsNullable, errorPrefix + '[' + i + '].', '', columns, row, 'aggregatedArrayValue', read, index)
                if (resultObject === null || resultObject === undefined) {
                    continue
                }
                result.push(resultObject)
            }
        }

        if (result.length <= 0) {
            if (nodeValueSource.__optionalType === 'required') {
                return []
            } else {
                return null
            }
        }

        return result
    }

    private __transformProjectedObject(projectOptionalValuesAsNullable: boolean, errorPrefix: string, pathPrefix: string, columns: QueryColumns, row: any, output: ProjectionOutput, read: number, index?: number): any {
        // The rules of ../complexProjections/projectionRules.ts; see README.md, "Reading the result"
        const result: any = {}
        let keepObject = false
        let containsRequiredInOptionalObject = false
        let requiredInOptionalObjectHaveValue = true
        let originallyRequiredHaveValue = true

        const info = projectedObjectInfoOf(columns, pathPrefix, this.__sqlBuilder, read)
        const props = info.props
        const paths = info.paths
        for (let p = 0, propsLength = props.length; p < propsLength; p++) {
            const prop = props[p]!
            const valueSource = columns[prop]!
            let transformed
            if (isValueSource(valueSource)) {
                const propName = paths[p]!
                let value
                if (propName in row) {
                    value = row[propName]
                } else {
                    const propKey = info.keys[p]!
                    if (propKey in row) {
                        value = row[propKey]
                    } else {
                        value = row
                        const parts = info.parts[p]!
                        for (let i = 0, length = parts.length; i < length; i++) {
                            if (value) {
                                value = value[parts[i]!]
                            }
                        }
                    }
                }
                const nodeValueSource = __asNodeValueSource(valueSource)
                if (nodeValueSource.__aggregatedArrayColumns) {
                    transformed = this.__transformAggregatedArray(!!nodeValueSource.__aggregatedProjectingOptionalValuesAsNullable, propName, valueSource, value, read, index)
                } else {
                    transformed = this.__transformValueFromDB(valueSource, value, output, errorPrefix, propName, index)
                }

                if (nodeValueSource.__optionalType === 'requiredInOptionalObject') {
                    containsRequiredInOptionalObject = true
                    if (transformed === undefined || transformed === null) {
                        requiredInOptionalObjectHaveValue = false
                    }
                } else if (nodeValueSource.__optionalType === 'originallyRequired') {
                    if (transformed === undefined || transformed === null) {
                        originallyRequiredHaveValue = false
                    }
                }
            } else {
                transformed = this.__transformProjectedObject(projectOptionalValuesAsNullable, errorPrefix, paths[p]!, valueSource, row, output, read, index)
            }
            if (transformed !== undefined && transformed !== null) {
                keepObject = true
                result[prop] = transformed
            } else if (projectOptionalValuesAsNullable) {
                result[prop] = null
            }
        }

        if (!keepObject) {
            return undefined
        }

        if (containsRequiredInOptionalObject) {
            if (!requiredInOptionalObjectHaveValue) {
                return undefined
            }
        } else if (info.allFromSameLeftJoin && !originallyRequiredHaveValue) {
            return undefined
        }

        return result
    }

    protected __getOldValueOfColumns(columns: QueryColumns | undefined): AnyTableOrView | undefined {
        for (const property in columns) {
            const column = columns[property]!
            if (!isUsableValue(property, column, columns)) {
                continue
            }
            if (isValueSource(column)) {
                const oldValues = __asNodeValueSource(column).__getOldValues(this.__sqlBuilder)
                if (oldValues) {
                    return oldValues
                }
            } else {
                const oldValues = this.__getOldValueOfColumns(column)
                if (oldValues) {
                    return oldValues
                }
            }
        }
        return undefined
    }

    protected __getValuesForInsertOfColumns(columns: { [property: string]: any } | undefined): AnyTableOrView | undefined {
        for (const property in columns) {
            const column = columns[property]!
            if (isValueSource(column)) {
                const oldValues = __asNodeValueSource(column).__getValuesForInsert(this.__sqlBuilder)
                if (oldValues) {
                    return oldValues
                }
            }
        }
        return undefined
    }

    protected __registerTableOrViewOfColumns(columns: QueryColumns | undefined, requiredTablesOrViews: Set<AnyTableOrView>) {
        for (const property in columns) {
            const column = columns[property]!
            if (!isUsableValue(property, column, columns)) {
                continue
            }
            if (isValueSource(column)) {
                __asNodeValueSource(column).__registerTableOrView(this.__sqlBuilder, requiredTablesOrViews)
            } else {
                this.__registerTableOrViewOfColumns(column, requiredTablesOrViews)
            }
        }
    }

    protected __registerTableOrViewWithOfColumns(columns: QueryColumns | undefined, withs: IWithView<any>[]) {
        for (const property in columns) {
            const column = columns[property]!
            if (!isUsableValue(property, column, columns)) {
                continue
            }
            if (isValueSource(column)) {
                __asNodeValueSource(column).__addWiths(this.__sqlBuilder, withs)
            } else {
                this.__registerTableOrViewWithOfColumns(column, withs)
            }
        }
    }

    protected __registerRequiredColumnOfColumns(columns: QueryColumns | undefined, requiredColumns: Set<DBColumn>, newOnly: Set<AnyTableOrView>) {
        for (const property in columns) {
            const column = columns[property]!
            if (!isUsableValue(property, column, columns)) {
                continue
            }
            if (isValueSource(column)) {
                __asNodeValueSource(column).__registerRequiredColumn(this.__sqlBuilder, requiredColumns, newOnly)
            } else {
                this.__registerRequiredColumnOfColumns(column, requiredColumns, newOnly)
            }
        }
    }

}

// See README.md, "Reading the result" (the analysis of a nested object, once per reading)
interface ProjectedObjectInfo {
    read: number
    pathPrefix: string
    props: string[]
    paths: string[]
    keys: string[]
    parts: string[][]
    allFromSameLeftJoin: boolean
}

const projectedObjectInfoKey: unique symbol = Symbol('projectedObjectInfo')

let readNumber = 0

function projectedObjectInfoOf(columns: QueryColumns, pathPrefix: string, sqlBuilder: SqlBuilder, read: number): ProjectedObjectInfo {
    const holder = columns as unknown as { [projectedObjectInfoKey]?: ProjectedObjectInfo }
    const hasKept = Object.hasOwn(columns, projectedObjectInfoKey)
    if (hasKept) {
        const kept = holder[projectedObjectInfoKey]!
        if (kept.read === read && kept.pathPrefix === pathPrefix) {
            return kept
        }
    }

    const props: string[] = []
    const paths: string[] = []
    const keys: string[] = []
    const parts: string[][] = []

    for (let prop in columns) {
        const valueSource = columns[prop]!
        if (!isUsableValue(prop, valueSource, columns)) {
            continue
        }
        const propName = pathPrefix + prop
        props.push(prop)
        if (!isValueSource(valueSource)) {
            paths.push(propName + '.')
            keys.push('')
            parts.push([])
            continue
        }
        paths.push(propName)
        keys.push(sqlBuilder._resultColumnKey(propName))
        parts.push(propName.split('.'))
    }

    const result: ProjectedObjectInfo = {
        read,
        pathPrefix,
        props,
        paths,
        keys,
        parts,
        allFromSameLeftJoin: allValuesFromSameLeftJoin(sqlBuilder, columns)
    }
    if (hasKept) {
        holder[projectedObjectInfoKey] = result
    } else if (Object.isExtensible(columns)) {
        Object.defineProperty(columns, projectedObjectInfoKey, { value: result, writable: true })
    }
    return result
}

/**
 * The columns of the result of a query that projects these columns, in the order the SQL builder writes them (the same
 * flattening), each under the key the query builder reads it from the row; none when there are no columns.
 */
export function __resultColumnsOf(columns: QueryColumns | undefined, sqlBuilder: SqlBuilder): QueryResultColumn[] {
    const result: QueryResultColumn[] = []
    if (!columns) {
        return result
    }
    const flat: FlatQueryColumns = {}
    flattenQueryColumns(columns, flat, '')
    const types = new QueryParamContextImpl()
    for (const path in flat) {
        const valueSource = flat[path]!
        result.push(resultColumnOf(sqlBuilder._resultColumnKey(path), path, valueSource, sqlBuilder, types))
    }
    return result
}

/**
 * The only column of the result of a query that returns a single value without an alias (a function, the id of an
 * inserted row). Its value is converted (transformProjection) when the SQL builder that writes it is given: the value
 * of a function, not the id of an inserted row.
 */
export function __unnamedResultColumn(valueSource: AnyValueSource, projectedBy?: SqlBuilder): QueryResultColumn[] {
    return [resultColumnOf('', '', valueSource, projectedBy, new QueryParamContextImpl())]
}

/**
 * A column of the result of the query: its original type, and the one the transformProjection of the value requests,
 * when the SQL builder that writes it is given (resolved in `types`)
 */
function resultColumnOf(name: string, path: string, valueSource: AnyValueSource, projectedBy: SqlBuilder | undefined, types: QueryParamContextImpl): QueryResultColumn {
    const nodeValueSource = __asNodeValueSource(valueSource)
    types.setOriginalType(__unadaptedClassOf(__classOf(nodeValueSource)))
    if (projectedBy) {
        projectedBy._resolveRequestedTypeOfProjection(valueSource, 'resultColumn', types)
    }
    const originalSqlDataType = __sqlDataTypeOf(__classOf(nodeValueSource))
    const requestedSqlDataType = projectedBy ? types.requestedSqlDataType : originalSqlDataType
    if (originalSqlDataType === undefined && requestedSqlDataType === undefined) {
        return { name, path, originalType: types.originalType!, requestedType: types.requestedType! }
    }
    return { name, path, originalType: types.originalType!, requestedType: types.requestedType!, originalSqlDataType, requestedSqlDataType }
}

/**
 * The params of one execution of the query: a copy of its params with the context of the query, where the query runner
 * reads where it was executed, the name and metadata the user gave it, the columns of its result, and the
 * configuration of the connection. The query is executed with these params.
 */
export function __setQueryMetadata<PARAMS extends any[]>(source: Error, params: PARAMS, sqlBuilder: SqlBuilder, resultColumns: readonly QueryResultColumn[], queryMetadata?: {queryExecutionName?: string,  queryExecutionMetadata?: any} | undefined, isSelectPageCountQuery?: boolean): PARAMS {
    sqlBuilder._checkConnectionConfiguration()
    const executionParams = paramsForExecution(params) as PARAMS
    const queryContext = queryContextOf(executionParams)
    queryContext.executionSource = source
    queryContext.resultColumns = resultColumns
    queryContext.connectionConfiguration = sqlBuilder._connectionConfiguration
    queryContext.executionName = queryMetadata?.queryExecutionName
    queryContext.executionMetadata = queryMetadata?.queryExecutionMetadata
    queryContext.isSelectPageCount = !!isSelectPageCountQuery
    return executionParams
}

// See README.md, "Executing a query and reading its rows": the query has SQL when it isn't empty
export function __rejectedExecution(queryRunner: QueryRunner, source: QueryExecutionSource, error: unknown, query: string | undefined): Promise<any> {
    if (!query && !(error instanceof TsSqlError)) {
        return queryRunner.createRejectedPromise(error)
    }
    return queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, queryRunner.getErrorReason(error), error))
}

// See README.md, "Reading the result"
function parseJsonPreservingNumbers(text: string): any {
    return JSON.parse(text, numberAsItsSource)
}

function numberAsItsSource(_key: string, value: unknown, context?: { source?: string }): unknown {
    if (typeof value === 'number' && typeof context?.source === 'string') {
        return context.source
    }
    return value
}

// Whether an aggregated array is parsed keeping the text of its numbers: see README.md, "parseJsonPreservingNumbers"
const needsTheTextOfItsNumbersKey: unique symbol = Symbol('needsTheTextOfItsNumbers')

function needsTheTextOfItsNumbers(aggregatedArray: object): boolean {
    if (Object.hasOwn(aggregatedArray, needsTheTextOfItsNumbersKey)) {
        return (aggregatedArray as { [needsTheTextOfItsNumbersKey]: boolean })[needsTheTextOfItsNumbersKey]
    }
    const columns = __asNodeValueSource(aggregatedArray as AnyValueSource).__aggregatedArrayColumns!
    const result = isValueSource(columns) ? valueNeedsTheTextOfItsNumber(columns) : objectNeedsTheTextOfItsNumbers(columns)
    if (Object.isExtensible(aggregatedArray)) {
        Object.defineProperty(aggregatedArray, needsTheTextOfItsNumbersKey, { value: result })
    }
    return result
}

function objectNeedsTheTextOfItsNumbers(columns: QueryColumns): boolean {
    for (const prop in columns) {
        const column = columns[prop]
        if (!isUsableValue(prop, column, columns)) {
            continue
        }
        if (isValueSource(column) ? valueNeedsTheTextOfItsNumber(column) : objectNeedsTheTextOfItsNumbers(column as QueryColumns)) {
            return true
        }
    }
    return false
}

function valueNeedsTheTextOfItsNumber(valueSource: AnyValueSource): boolean {
    const nodeValueSource = __asNodeValueSource(valueSource)
    if (nodeValueSource.__aggregatedArrayColumns) {
        return needsTheTextOfItsNumbers(nodeValueSource)
    }
    const typeClass = __classOf(nodeValueSource)
    if (__typeAdapterOf(typeClass)?.transformValueFromDB !== undefined) {
        return true
    }
    const unadapted = __unadaptedClassOf(typeClass)
    return !(unadapted === IntType || unadapted === DoubleType || unadapted === BooleanType || unadapted === BooleanConditionType
        || unadapted === LocalDateType || unadapted === LocalTimeType || unadapted === LocalDateTimeType
        || unadapted === PlainDateType || unadapted === PlainTimeType || unadapted === PlainDateTimeType
        || unadapted === PlainYearMonthType || unadapted === PlainMonthDayType || unadapted === DurationType
        || unadapted === InstantType || unadapted === ZonedDateTimeType)
}

// Whether the class of the connection overrides transformValueFromDB, by the id of the class of the connection
const convertsFromDBByConnectionClass: Array<boolean | undefined> = []

function connectionConvertsFromDB(sqlBuilder: SqlBuilder): boolean {
    const connectionClassId = sqlBuilder._connectionClassId
    let result = convertsFromDBByConnectionClass[connectionClassId]
    if (result === undefined) {
        result = convertsFromDBByConnectionClass[connectionClassId] = overridesTransformValueFromDB(sqlBuilder._defaultTypeAdapter)
    }
    return result
}

function overridesTransformValueFromDB(connection: object): boolean {
    let prototype: object | null = Object.getPrototypeOf(connection)
    while (prototype !== null && !Object.hasOwn(prototype, 'transformValueFromDB')) {
        prototype = Object.getPrototypeOf(prototype)
    }
    if (prototype === null) {
        return true
    }
    // Without one above it, it is the one of AbstractConnection, the base of every connection
    const parent: object | null = Object.getPrototypeOf(prototype)
    if (parent === null || !('transformValueFromDB' in parent)) {
        return false
    }
    return !Object.hasOwn((prototype as { constructor: object }).constructor, libraryConversionFromDB)
}
