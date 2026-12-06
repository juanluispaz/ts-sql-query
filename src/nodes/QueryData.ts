import type { QueryColumns, SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import { isUsableValue, isUsableValueSource } from '../tables/queryColumns.js'
import type { DBColumn } from '../tables/Column.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import { type QueryExecutionSource, TsSqlError, TsSqlProcessingError, TsSqlQueryExecutionError } from '../errors/TsSqlError.js'
import type { QueryRunner } from '../queryRunners/QueryRunner.js'
import type { ProjectionOutput } from '../typeAdapters/TypeAdapter.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import { __classOf, __unadaptedClassOf, __typeAdapterOf } from './adaptedTypeClass.js'
import { __isUuidTextClass } from '../typeSystem/familyQuestions.js'
import { BooleanConditionType, BooleanType } from '../typeSystem/logical.js'
import { DoubleType, IntType } from '../typeSystem/number.js'
import { LocalDateTimeType, LocalDateType, LocalTimeType } from '../typeSystem/localDates.js'
import { PlainDateTimeType, PlainDateType, PlainTimeType } from '../typeSystem/plainDates.js'
import { PlainMonthDayType, PlainYearMonthType } from '../typeSystem/plainYearMonths.js'
import { DurationType } from '../typeSystem/durations.js'
import { InstantType } from '../typeSystem/instants.js'
import { ZonedDateTimeType } from '../typeSystem/zonedDateTimes.js'
import { libraryConversionFromDB } from '../vocabulary/symbols.js'
import { __valueSourceTypeNameOf } from '../typeSystem/sqlFamilyQuestions.js'
import { __asNodeValueSource, type AggregatedArrayShape } from './NodeStrategy.js'
import { isValueSource } from './valueSourceRoot.js'
import { allValuesFromSameLeftJoin } from '../tables/columnsFrom.js'
import { QueryPart } from './queryPart.js'
import { impl } from './impl.js'

type OneRowQueryType = 'selectOneRow' | 'insertReturningOneRow' | 'updateReturningOneRow' | 'deleteReturningOneRow'
type OneColumnOneRowQueryType = 'selectOneColumnOneRow' | 'insertReturningOneColumnOneRow' | 'updateReturningOneColumnOneRow' | 'deleteReturningOneColumnOneRow'
type ManyRowsQueryType = 'selectManyRows' | 'insertReturningManyRows' | 'updateReturningManyRows' | 'deleteReturningManyRows'
type OneColumnManyRowsQueryType = 'selectOneColumnManyRows' | 'insertReturningOneColumnManyRows' | 'updateReturningOneColumnManyRows' | 'deleteReturningOneColumnManyRows'

/**
 * The data of a query: what a statement keeps, which its SQL builder reads, and the execution and the reading of its
 * rows. The query the user holds is a facade over it (see queryBuilders/README.md, "A query is immutable")
 */
export abstract class QueryData extends QueryPart {
    sqlBuilder: SqlBuilder
    columns: QueryColumns | undefined
    projectOptionalValuesAsNullable: boolean | undefined
    query: string
    /** Created when the SQL is written, the only time the SQL builder adds parameters to it */
    params: any[] | undefined
    withsGenerated: boolean

    constructor(sqlBuilder: SqlBuilder) {
        super()
        this.sqlBuilder = sqlBuilder
        this.columns = undefined
        this.projectOptionalValuesAsNullable = undefined
        this.query = ''
        this.params = undefined
        this.withsGenerated = false
    }

    /** A copy to be changed by a method of the query: see queryBuilders/README.md, "A query is immutable" */
    abstract derive(): this

    abstract toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string

    toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this.toSql(sqlBuilder, context, forceTypeCast)
    }

    // See queryBuilders/README.md, "Executing a query and reading its rows"
    rejectExecution(source: QueryExecutionSource, error: unknown, query: string = this.query): Promise<any> {
        return rejectedExecution(this.sqlBuilder._queryRunner, source, error, query)
    }

    /**
     * Executes the query that gives at most one row: the value of its only column (`oneColumn`), or the object of the
     * row. Without a row it gives null, or a NO_RESULT error when the row is required.
     */
    executeOneRow(source: QueryExecutionSource, executionParams: any[], oneColumn: boolean | undefined, oneColumnQueryType: OneColumnOneRowQueryType, rowQueryType: OneRowQueryType, required: boolean): Promise<any> {
        if (oneColumn) {
            return this.sqlBuilder._queryRunner.executeQuery(oneColumnQueryType, this.query, executionParams).then((value) => {
                const valueSource = this.columns!['result']!
                if (!isValueSource(valueSource)) {
                    throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'invalid result column' }, 'The result column must be a ValueSource')
                }
                if (value === undefined) {
                    if (required) {
                        throw new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
                    }
                    return null
                }
                return this.transformOneColumnValue(valueSource, value, ++readNumber)
            }).catch((e) => {
                throw new TsSqlQueryExecutionError(source, this.sqlBuilder._queryRunner.getErrorReason(e), e)
            })
        }
        return this.sqlBuilder._queryRunner.executeQuery(rowQueryType, this.query, executionParams).then((row) => {
            if (row) {
                return this.transformRow(row, ++readNumber)
            }
            if (required) {
                throw new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
            }
            return null
        }).catch((e) => {
            throw new TsSqlQueryExecutionError(source, this.sqlBuilder._queryRunner.getErrorReason(e), e)
        })
    }

    /** Executes the query that gives many rows: the value of its only column of each one (`oneColumn`), or their objects */
    executeManyRows(source: QueryExecutionSource, executionParams: any[], oneColumn: boolean | undefined, oneColumnQueryType: OneColumnManyRowsQueryType, rowsQueryType: ManyRowsQueryType): Promise<any[]> {
        if (oneColumn) {
            return this.sqlBuilder._queryRunner.executeQuery(oneColumnQueryType, this.query, executionParams).then((values) => {
                const valueSource = this.columns!['result']!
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
                    output[i] = this.transformOneColumnValue(valueSource, value, read, i)
                }
                return output
            }).catch((e) => {
                throw new TsSqlQueryExecutionError(source, this.sqlBuilder._queryRunner.getErrorReason(e), e)
            })
        }
        return this.sqlBuilder._queryRunner.executeQuery(rowsQueryType, this.query, executionParams).then((rows) => {
            const read = ++readNumber
            const length = rows.length
            const output = new Array(length)
            for (let index = 0; index < length; index++) {
                output[index] = this.transformRow(rows[index], read, index)
            }
            return output
        }).catch((e) => {
            throw new TsSqlQueryExecutionError(source, this.sqlBuilder._queryRunner.getErrorReason(e), e)
        })
    }

    /** `operation` and `done` are the verb and its participle in the messages: `'insert'`, `'inserted'` */
    checkRowCount(source: QueryExecutionSource, count: number, min: number | undefined, max: number | undefined, operation: string, done: string): void {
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
    transformValueFromDB(valueSource: AnyValueSource, value: any, output: ProjectionOutput | undefined, columnPrefix: string, column: string | undefined, index?: number, count?: boolean) {
        const nodeValueSource = __asNodeValueSource(valueSource)
        if (__isUuidTextClass(__classOf(valueSource)) && typeof value === 'string' && this.sqlBuilder._lowerCaseUuidTextReceived()) {
            // The text of a uuid, which the database gives in upper case
            value = value.toLowerCase()
        }
        let result
        try {
            const adapterContext = this.sqlBuilder._prepareTypeAdapterReadContext(valueSource, output)
            result = this.sqlBuilder._nextTypeAdapter.transformValueFromDB(value, adapterContext)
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
        if (nodeValueSource[impl].optionalType === 'required') {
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
    private transformRow(row: any, read: number, index?: number): any {
        const columns = this.columns!
        return this.transformRootObject(!!this.projectOptionalValuesAsNullable, '', columns, row, 'resultColumn', read, index)
    }

    /**
     * The value of the only column of a query that selects or returns one column: an aggregated array goes through the
     * same handling it gets as a property of an object (its JSON parsed, and each element transformed)
     */
    private transformOneColumnValue(valueSource: AnyValueSource, value: any, read: number, index?: number): any {
        const nodeValueSource = __asNodeValueSource(valueSource)
        if (nodeValueSource[impl].aggregatedArray?.columns) {
            return this.transformAggregatedArray(!!nodeValueSource[impl].aggregatedArray?.projectingOptionalValuesAsNullable, '', valueSource, value, read, index)
        }
        return this.transformValueFromDB(valueSource, value, 'resultColumn', '', undefined, index)
    }
    /** The object of a row, or of an element of an aggregated array (output aggregatedArrayValue) */
    private transformRootObject(projectOptionalValuesAsNullable: boolean, errorPrefix: string, columns: QueryColumns, row: any, output: ProjectionOutput, read: number, index?: number): any {
        const result: any = {}
        for (let prop in columns) {
            const valueSource = columns[prop]!
            let transformed
            if (isUsableValueSource(valueSource)) {
                const value = prop in row ? row[prop] : row[this.sqlBuilder._resultColumnKey(prop)]
                const nodeValueSource = __asNodeValueSource(valueSource)
                if (nodeValueSource[impl].aggregatedArray?.columns) {
                    transformed = this.transformAggregatedArray(!!nodeValueSource[impl].aggregatedArray?.projectingOptionalValuesAsNullable, errorPrefix + prop, valueSource, value, read, index)
                } else {
                    transformed = this.transformValueFromDB(valueSource, value, output, errorPrefix, prop, index)
                }
            } else if (isUsableValue(valueSource, columns)) {
                transformed = this.transformProjectedObject(projectOptionalValuesAsNullable, errorPrefix, prop + '.', valueSource, row, output, read, index)
            } else {
                continue
            }
            if (transformed !== undefined && transformed !== null) {
                result[prop] = transformed
            } else if (projectOptionalValuesAsNullable) {
                result[prop] = null
            }
        }
        return result
    }

    private transformAggregatedArray(projectOptionalValuesAsNullable: boolean, errorPrefix: string, valueSource: AnyValueSource, value: any, read: number, index?: number): any {
        const nodeValueSource = __asNodeValueSource(valueSource)
        if (value === null || value === undefined) {
            if (nodeValueSource[impl].optionalType === 'required') {
                return []
            } else {
                return null
            }
        }

        let json = value
        if (typeof value === 'string') {
            try {
                json = connectionConvertsFromDB(this.sqlBuilder) || needsTheTextOfItsNumbers(nodeValueSource[impl].aggregatedArray!) ? parseJsonPreservingNumbers(value) : JSON.parse(value)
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
            if (nodeValueSource[impl].optionalType === 'required') {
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

        const columns = nodeValueSource[impl].aggregatedArray!.columns
        const result: any[] = []

        if (isValueSource(columns)) {
            const nodeColumn = __asNodeValueSource(columns)
            if (nodeColumn[impl].aggregatedArray?.columns) {
                for (let i = 0, length = json.length; i < length; i++) {
                    const resultValue = this.transformAggregatedArray(!!nodeColumn[impl].aggregatedArray?.projectingOptionalValuesAsNullable, errorPrefix + '[' + i + ']', columns, json[i], read, index)
                    if (resultValue === null || resultValue === undefined) {
                        continue
                    }
                    result.push(resultValue)
                }
            } else {
                for (let i = 0, length = json.length; i < length; i++) {
                    const resultValue = this.transformValueFromDB(columns, json[i], 'aggregatedArrayValue', '', errorPrefix + '[' + i + ']', index)
                    if (resultValue === null || resultValue === undefined) {
                        continue
                    }
                    result.push(resultValue)
                }
            }
        } else if (nodeValueSource[impl].aggregatedArray?.mode === 'ResultObject') {
            for (let i = 0, length = json.length; i < length; i++) {
                let row = json[i]
                const resultObject = this.transformRootObject(!!nodeValueSource[impl].aggregatedArray?.projectingOptionalValuesAsNullable, errorPrefix + '[' + i + '].', columns, row, 'aggregatedArrayValue', read, index)
                if (resultObject === null || resultObject === undefined) {
                    continue
                }
                result.push(resultObject)
            }
        } else {
            for (let i = 0, length = json.length; i < length; i++) {
                const row = json[i]
                const resultObject = this.transformProjectedObject(projectOptionalValuesAsNullable, errorPrefix + '[' + i + '].', '', columns, row, 'aggregatedArrayValue', read, index)
                if (resultObject === null || resultObject === undefined) {
                    continue
                }
                result.push(resultObject)
            }
        }

        if (result.length <= 0) {
            if (nodeValueSource[impl].optionalType === 'required') {
                return []
            } else {
                return null
            }
        }

        return result
    }

    private transformProjectedObject(projectOptionalValuesAsNullable: boolean, errorPrefix: string, pathPrefix: string, columns: QueryColumns, row: any, output: ProjectionOutput, read: number, index?: number): any {
        // The rules of ../complexProjections/projectionRules.ts; see queryBuilders/README.md, "Reading the result"
        const result: any = {}
        let keepObject = false
        let containsRequiredInOptionalObject = false
        let requiredInOptionalObjectHaveValue = true
        let originallyRequiredHaveValue = true

        const info = projectedObjectInfoOf(columns, pathPrefix, this.sqlBuilder, read)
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
                if (nodeValueSource[impl].aggregatedArray?.columns) {
                    transformed = this.transformAggregatedArray(!!nodeValueSource[impl].aggregatedArray?.projectingOptionalValuesAsNullable, propName, valueSource, value, read, index)
                } else {
                    transformed = this.transformValueFromDB(valueSource, value, output, errorPrefix, propName, index)
                }

                if (nodeValueSource[impl].optionalType === 'requiredInOptionalObject') {
                    containsRequiredInOptionalObject = true
                    if (transformed === undefined || transformed === null) {
                        requiredInOptionalObjectHaveValue = false
                    }
                } else if (nodeValueSource[impl].optionalType === 'originallyRequired') {
                    if (transformed === undefined || transformed === null) {
                        originallyRequiredHaveValue = false
                    }
                }
            } else {
                transformed = this.transformProjectedObject(projectOptionalValuesAsNullable, errorPrefix, paths[p]!, valueSource, row, output, read, index)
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

    getOldValueOfColumns(columns: QueryColumns | undefined): AnyTableOrView | undefined {
        for (const property in columns) {
            const column = columns[property]!
            if (isUsableValueSource(column)) {
                const oldValues = __asNodeValueSource(column).__getOldValues(this.sqlBuilder.discovery)
                if (oldValues) {
                    return oldValues
                }
            } else if (isUsableValue(column, columns)) {
                const oldValues = this.getOldValueOfColumns(column)
                if (oldValues) {
                    return oldValues
                }
            }
        }
        return undefined
    }

    getValuesForInsertOfColumns(columns: { [property: string]: any } | undefined): AnyTableOrView | undefined {
        for (const property in columns) {
            const column = columns[property]!
            if (isValueSource(column)) {
                const oldValues = __asNodeValueSource(column).__getValuesForInsert(this.sqlBuilder.discovery)
                if (oldValues) {
                    return oldValues
                }
            }
        }
        return undefined
    }

    registerTableOrViewOfColumns(columns: QueryColumns | undefined, requiredTablesOrViews: Set<AnyTableOrView>) {
        for (const property in columns) {
            const column = columns[property]!
            if (isUsableValueSource(column)) {
                __asNodeValueSource(column).__registerTableOrView(this.sqlBuilder.discovery, requiredTablesOrViews)
            } else if (isUsableValue(column, columns)) {
                this.registerTableOrViewOfColumns(column, requiredTablesOrViews)
            }
        }
    }

    registerTableOrViewWithOfColumns(columns: QueryColumns | undefined, withs: IWithView<any>[]) {
        for (const property in columns) {
            const column = columns[property]!
            if (isUsableValueSource(column)) {
                __asNodeValueSource(column).__addWiths(this.sqlBuilder.discovery, withs)
            } else if (isUsableValue(column, columns)) {
                this.registerTableOrViewWithOfColumns(column, withs)
            }
        }
    }

    registerRequiredColumnOfColumns(columns: QueryColumns | undefined, requiredColumns: Set<DBColumn>, newOnly: Set<AnyTableOrView>) {
        for (const property in columns) {
            const column = columns[property]!
            if (isUsableValueSource(column)) {
                __asNodeValueSource(column).__registerRequiredColumn(this.sqlBuilder.discovery, requiredColumns, newOnly)
            } else if (isUsableValue(column, columns)) {
                this.registerRequiredColumnOfColumns(column, requiredColumns, newOnly)
            }
        }
    }

}

// See queryBuilders/README.md, "Reading the result" (the analysis of a nested object, once per reading)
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
        if (!isUsableValue(valueSource, columns)) {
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
        allFromSameLeftJoin: allValuesFromSameLeftJoin(sqlBuilder.discovery, columns)
    }
    if (hasKept) {
        holder[projectedObjectInfoKey] = result
    } else if (Object.isExtensible(columns)) {
        Object.defineProperty(columns, projectedObjectInfoKey, { value: result, writable: true })
    }
    return result
}

// See queryBuilders/README.md, "Reading the result"
function parseJsonPreservingNumbers(text: string): any {
    return JSON.parse(text, numberAsItsSource)
}

function numberAsItsSource(_key: string, value: unknown, context?: { source?: string }): unknown {
    if (typeof value === 'number' && typeof context?.source === 'string') {
        return context.source
    }
    return value
}

// Whether an aggregated array is parsed keeping the text of its numbers: see queryBuilders/README.md, "parseJsonPreservingNumbers"
function needsTheTextOfItsNumbers(aggregatedArray: AggregatedArrayShape): boolean {
    let result = aggregatedArray.needsTheTextOfItsNumbers
    if (result === undefined) {
        const columns = aggregatedArray.columns
        result = isValueSource(columns) ? valueNeedsTheTextOfItsNumber(columns) : objectNeedsTheTextOfItsNumbers(columns)
        aggregatedArray.needsTheTextOfItsNumbers = result
    }
    return result
}

function objectNeedsTheTextOfItsNumbers(columns: QueryColumns): boolean {
    for (const prop in columns) {
        const column = columns[prop]
        if (!isUsableValue(column, columns)) {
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
    const aggregatedArray = nodeValueSource[impl].aggregatedArray
    if (aggregatedArray) {
        return needsTheTextOfItsNumbers(aggregatedArray)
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


// See queryBuilders/README.md, "Executing a query and reading its rows": the query has SQL when it isn't empty
export function rejectedExecution(queryRunner: QueryRunner, source: QueryExecutionSource, error: unknown, query: string | undefined): Promise<any> {
    if (!query && !(error instanceof TsSqlError)) {
        return queryRunner.createRejectedPromise(error)
    }
    return queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, queryRunner.getErrorReason(error), error))
}
