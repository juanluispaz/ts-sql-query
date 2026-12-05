import type { QueryColumns, SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import { flattenQueryColumns, getQueryColumn, isUsableValue } from '../sqlBuilders/queryColumns.js'
import type { FlatQueryColumns } from '../sqlBuilders/SqlBuilder.js'
import type { DBColumn } from '../utils/Column.js'
import type { AnyTableOrView, IWithView } from '../utils/ITableOrView.js'
import { __registerRequiredColumn } from '../utils/queryDataDiscovery.js'
import type { QueryExecutionSource } from '../TsSqlError.js'
import { TsSqlError, TsSqlProcessingError, TsSqlQueryExecutionError } from '../TsSqlError.js'
import { paramsForExecution, QueryParamContextImpl, queryContextOf } from '../internal/QueryContextImpl.js'
import type { QueryResultColumn } from '../queryRunners/QueryRunner.js'
import type { ProjectionOutput } from '../TypeAdapter.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import { UuidTextType } from '../typeSystem/uuidText.js'
import { __classOf, __unadaptedClassOf, __sqlDataTypeOf } from '../nodes/adaptedTypeClass.js'
import { __valueSourceTypeNameOf } from '../typeSystem/dataTypes.js'
import { __asNodeValueSource, isValueSource } from '../typeSystem/valueSourceFactory.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'

/**
 * The function that makes the copy of a query (`__derive`), called with `new`: its prototype is the one of the class of
 * the query
 */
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
    __projectOptionalValuesAsNullable?: boolean | undefined

    // cache
    __query = ''
    __params: any[] = []
    __withsGenerated = false

    constructor(sqlBuilder: SqlBuilder) {
        this.__sqlBuilder = sqlBuilder
    }

    /**
     * A copy of this query for a method to change: a query is immutable, each method returns a new one and leaves the
     * one it is called on as it was, so the same query can be the starting point of several. The copy shares the
     * arrays and objects of this one: a method replaces the one it changes with a new one, never changes it in place.
     * The rendering cache isn't shared.
     *
     * Each class of query makes it with a `QueryCopyConstructor` of its own, next to the class, which writes every field
     * of the class, those of the classes it extends included, in the order they are created: a field added to a class
     * goes in the copy constructor of each class that has it. A generic copy (`Object.assign`, a loop over the keys)
     * leaves an object with this many fields in dictionary mode on V8, which makes the copy and every later read of a
     * field several times slower; written by name in the body of a constructor, the fields go inside the object, with
     * no array of properties to grow.
     */
    abstract __derive(): this

    /**
     * An execute method reports every failure through the promise it returns, so a caller
     * handles them in one place. A query that can't be built ends here, as does a runner
     * that throws instead of rejecting. It uses the runner's promise, because the runners
     * for synchronous databases only work with their own.
     *
     * While building the query, an error that isn't of the library comes from the code of
     * the application, like the error given to `allowWhen` or a `transformValueToDB` of its
     * own, and it arrives as it is. The query only has a value once it is built.
     */
    __rejectExecution(source: QueryExecutionSource, error: unknown, query: string = this.__query): Promise<any> {
        const queryRunner = this.__sqlBuilder._queryRunner
        if (!query && !(error instanceof TsSqlError)) {
            return queryRunner.createRejectedPromise(error)
        }
        return queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, queryRunner.getErrorReason(error), error))
    }

    /**
     * Executes the query that gives at most one row: the value of its only column (`oneColumn`), or the object of the
     * row. Without a row it gives null, or a NO_RESULT error when the row is required.
     */
    __executeOneRow(source: QueryExecutionSource, executionParams: any[], oneColumn: boolean | undefined, oneColumnQueryType: OneColumnOneRowQueryType, rowQueryType: OneRowQueryType, required: boolean): Promise<any> {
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
    __executeManyRows(source: QueryExecutionSource, executionParams: any[], oneColumn: boolean | undefined, oneColumnQueryType: OneColumnManyRowsQueryType, rowsQueryType: ManyRowsQueryType): Promise<any[]> {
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
    __checkRowCount(source: QueryExecutionSource, count: number, min: number | undefined, max: number | undefined, operation: string, done: string): void {
        if (min !== undefined && count < min) {
            throw new TsSqlQueryExecutionError(source, { reason: 'MINIMUM_ROWS_NOT_REACHED', count, min }, "The " + operation + " operation didn't " + operation + " the minimum of " + min + " row(s)")
        }
        if (max !== undefined && count > max) {
            throw new TsSqlQueryExecutionError(source, { reason: 'MAXIMUM_ROWS_EXCEEDED', count, max }, "The " + operation + " operation " + done + " more than the maximum of " + max + " row(s)")
        }
    }

    __isValue<T>(value: T): value is NonNullable<T> {
        return this.__sqlBuilder._isValue(value)
    }

    /**
     * The value read from the database, converted by the transformValueFromDB of its type adapter or of the connection:
     * read where it leaves the database in output (its requested type is the one its transformProjection requests), or
     * without output, as it is
     */
    __transformValueFromDB(valueSource: AnyValueSource, value: any, output: ProjectionOutput | undefined, column?: string, index?: number, count?: boolean) {
        const nodeValueSource = __asNodeValueSource(valueSource)
        if (valueSource instanceof UuidTextType && typeof value === 'string' && this.__sqlBuilder._lowerCaseUuidTextReceived()) {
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
                    e.errorReason.columnPath = column
                }
                throw e
            } else {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: __valueSourceTypeNameOf(nodeValueSource), rowIndex: index, columnPath: column }, e)
            }
        }
        if (result !== null && result !== undefined) {
            return result
        }
        if (nodeValueSource.__optionalType === 'required') {
            let errorMessage = 'Expected a value as result'
            if (column !== undefined) {
                errorMessage += ' of the column `' + column + '`'
            }
            if (index !== undefined) {
                errorMessage += ' at index `' + index + '`'
            }
            if (count) {
                errorMessage += ' of the count number of rows query'
            }
            errorMessage += ', but null or undefined value was found'
            throw new TsSqlProcessingError({ reason: 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE', value: result, typeName: __valueSourceTypeNameOf(nodeValueSource), rowIndex: index, columnPath: column }, errorMessage)
        }
        return result
    }

    /** `read` is the number of the reading of the result of an execution, taken from `readNumber` when it starts */
    __transformRow(row: any, read: number, index?: number): any {
        const columns = this.__columns!
        return this.__transformRootObject(!!this.__projectOptionalValuesAsNullable, '', columns, row, 'resultColumn', read, index)
    }

    /**
     * The value of the only column of a query that selects or returns one column: an aggregated array goes through the
     * same handling it gets as a property of an object (its JSON parsed, and each element transformed)
     */
    __transformOneColumnValue(valueSource: AnyValueSource, value: any, read: number, index?: number): any {
        const nodeValueSource = __asNodeValueSource(valueSource)
        if (nodeValueSource.__aggregatedArrayColumns) {
            return this.__transformAggregatedArray(!!nodeValueSource.__aggregatedProjectingOptionalValuesAsNullable, '', valueSource, value, read, index)
        }
        return this.__transformValueFromDB(valueSource, value, 'resultColumn', undefined, index)
    }
    /** The object of a row, or of an element of an aggregated array (output aggregatedArrayValue) */
    __transformRootObject(projectOptionalValuesAsNullable: boolean, errorPrefix: string, columns: QueryColumns, row: any, output: ProjectionOutput, read: number, index?: number): any {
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
                    transformed = this.__transformValueFromDB(valueSource, value, output, errorPrefix + prop, index)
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

    __transformAggregatedArray(projectOptionalValuesAsNullable: boolean, errorPrefix: string, valueSource: AnyValueSource, value: any, read: number, index?: number): any {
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
                json = parseJsonPreservingNumbers(value)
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
                    const resultValue = this.__transformValueFromDB(columns, json[i], 'aggregatedArrayValue', errorPrefix + '[' + i + ']', index)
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

    __transformProjectedObject(projectOptionalValuesAsNullable: boolean, errorPrefix: string, pathPrefix: string, columns: QueryColumns, row: any, output: ProjectionOutput, read: number, index?: number): any {
        const result: any = {}
        let keepObject = false
        // Rule 1
        let containsRequiredInOptionalObject = false
        let requiredInOptionalObjectHaveValue = true
        // Rule 2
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
                    transformed = this.__transformValueFromDB(valueSource, value, output, errorPrefix + propName, index)
                }

                if (nodeValueSource.__optionalType === 'requiredInOptionalObject') {
                    // For rule 1
                    containsRequiredInOptionalObject = true
                    if (transformed === undefined || transformed === null) {
                        requiredInOptionalObjectHaveValue = false
                    }
                } else if (nodeValueSource.__optionalType === 'originallyRequired') {
                    // For rule 2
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

        // General rule
        if (!keepObject) {
            return undefined
        }

        // Rule 1
        if (containsRequiredInOptionalObject && !requiredInOptionalObjectHaveValue) {
            return undefined
        }

        // Rule 2
        if (info.allFromSameLeftJoin && !originallyRequiredHaveValue) {
            return undefined
        }

        // No need to verify rule 3 due if there is no value an error is thrown
        // Rule 4 covered in the general rule

        return result
    }

    __getOldValueOfColumns(columns: QueryColumns | undefined): AnyTableOrView | undefined {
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

    __getValuesForInsertOfColumns(columns: { [property: string]: any } | undefined): AnyTableOrView | undefined {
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

    __registerTableOrViewOfColumns(columns: QueryColumns | undefined, requiredTablesOrViews: Set<AnyTableOrView>) {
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

    __registerTableOrViewWithOfColumns(columns: QueryColumns | undefined, withs: IWithView<any>[]) {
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

    __registerRequiredColumnOfColumns(columns: QueryColumns | undefined, requiredColumns: Set<DBColumn>, newOnly: Set<AnyTableOrView>) {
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

    __getColumnFromColumnsObject(prop: string): AnyValueSource | undefined {
        return getQueryColumn(this.__columns!, prop)
    }

    __getColumnNameFromColumnsObjectLowerCase(prop: string| number | symbol): string | undefined {
        let columns = this.__columns!
        const propName = (prop as string).toLowerCase()

        let map: { [columnNameInLowerCase: string]: string | undefined } = {}
        for (const property in columns) {
            if (!isUsableValue(property, columns[property], columns)) {
                continue
            }
            map[property.toLowerCase()] = property
        }

        let realProp = map[propName]
        if (realProp) {
            let valueSource = columns[realProp]
            if (isValueSource(valueSource)) {
                return realProp
            } else {
                return undefined
            }
        }

        const route = propName.split('.')
        let valueSource: QueryColumns | AnyValueSource | undefined = columns
        let path = ''
        for (let i = 0, length = route.length; valueSource && i < length; i++) {
            const currentProp = route[i]!
            realProp = map[currentProp]
            if (!realProp) {
                return undefined
            }
            valueSource = valueSource[realProp]
            if (path) {
                path = path + '.' + realProp
            } else {
                path = realProp
            }

            if (isValueSource(valueSource)) {
                if (i === length - 1) {
                    return path
                } else {
                    return undefined
                }
            }

            map = {}
            for (const property in valueSource) {
                if (!isUsableValue(property, valueSource[property], valueSource)) {
                    continue
                }
                map[property.toLowerCase()] = property
            }
        }
        return undefined
    }
}

/**
 * What reading an object of a projection needs that depends only on the projection, the SQL builder that reads it and
 * where the object is in the row, the same for every row of a reading
 */
interface ProjectedObjectInfo {
    read: number
    pathPrefix: string
    /** The properties of the object to read, in its order */
    props: string[]
    /** Of each property, its path in the row (pathPrefix + prop); of an inner object, the prefix of the paths of its properties */
    paths: string[]
    /** Of each property with a value, the key of its column in the row */
    keys: string[]
    /** Of each property with a value, its path split in properties, to read it from nested objects */
    parts: string[][]
    /** Rule 2: every value of the object comes from the same left join, so a missing originally required value means no object */
    allFromSameLeftJoin: boolean
}

/** Where an object of a projection keeps its info once computed: in the object itself, hidden (not enumerable, under a symbol) */
const projectedObjectInfoKey: unique symbol = Symbol('projectedObjectInfo')

/**
 * The number of the last reading of the result of an execution: the info of an object is valid only during the reading
 * that computed it, because the user can change the object between two executions
 */
let readNumber = 0

/**
 * The info of an object of a projection, computed on its first row of a reading and kept in the object. An object that
 * is read in another reading or in another place of the row computes it again; one that can't be extended (frozen)
 * computes it on every row.
 */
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

    let firstRequiredTables = new Set<AnyTableOrView>()
    let alwaysSameRequiredTablesSize : undefined | boolean = undefined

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

        // A leaf with no required table (e.g. a `connection.const()`) is
        // a no-table source. The type-level rule 2
        // (AllFromSameLeftJoinWithOriginallyRequired) absorbs no-table
        // leaves via NNoTableOrViewRequiredFrom — they don't disqualify
        // the "all from the same left join" detection — so they must be
        // ignored here too. Counting the const's empty required-tables
        // set as a size mismatch would wrongly disable the rule-2 drop,
        // keeping the object alive on a join miss (const present, the
        // left-join leaf absent) in violation of its required-when-present
        // type.
        let valueSourceRequiredTables = new Set<AnyTableOrView>()
        __asNodeValueSource(valueSource).__registerTableOrView(sqlBuilder, valueSourceRequiredTables)
        if (valueSourceRequiredTables.size > 1) {
            // Rule 2 requires every field to come from the *same single*
            // outer (left) join. A single leaf that itself depends on more
            // than one table — e.g. a value combining columns of two
            // different left joins with an operator — cannot come from a
            // single left join, so it disqualifies rule 2. This mirrors the
            // type-level AllFromSameLeftJoinWithOriginallyRequired, which is
            // false as soon as a field's source spans two joins. Without
            // this, a size-2 leaf reaching this point first (nothing yet to
            // compare its size against) would leave alwaysSameRequiredTablesSize
            // true and wrongly drop an object the type marks as required
            // (e.g. one anchored by a no-table const).
            alwaysSameRequiredTablesSize = false
        } else if (valueSourceRequiredTables.size > 0) {
            if (alwaysSameRequiredTablesSize === undefined) {
                firstRequiredTables = valueSourceRequiredTables
                alwaysSameRequiredTablesSize = true
            } else if (alwaysSameRequiredTablesSize) {
                const initialSize = firstRequiredTables.size
                if (initialSize !== valueSourceRequiredTables.size) {
                    alwaysSameRequiredTablesSize = false
                } else {
                    for (const table of valueSourceRequiredTables) {
                        firstRequiredTables.add(table)
                    }
                    if (initialSize !== firstRequiredTables.size) {
                        alwaysSameRequiredTablesSize = false
                    }
                }
            }
        }
    }

    let onlyOuterJoin = true
    for (const table of firstRequiredTables) {
        if (!__asTableOrViewRoot(table).__forUseInLeftJoin) {
            onlyOuterJoin = false
        }
    }
    if (firstRequiredTables.size <= 0) {
        onlyOuterJoin = false
    }

    const result: ProjectedObjectInfo = {
        read,
        pathPrefix,
        props,
        paths,
        keys,
        parts,
        allFromSameLeftJoin: !!alwaysSameRequiredTablesSize && onlyOuterJoin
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
    // The SQL data type of the column, and the one its transformProjection requests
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

/**
 * Parse an aggregated-array JSON document **without losing numeric precision**.
 *
 * `JSON.parse` decodes every number token as an IEEE-754 double, so a `bigint` past 2^53
 * (`9007199254740993` → `…992`) is corrupted, and a plain reviver can't help because it only
 * sees the *already-rounded* `value`. The ES2023 reviver's third argument fixes exactly this:
 * `context.source` is the **raw source text** of each primitive, so returning it for a number
 * hands the marshaller the exact original digits as a string. The library then decodes each
 * leaf by its known type, and every numeric arm (`bigint` → `BigInt(str)`, `int` / `double`
 * → `+str`) already accepts a string, so the digits survive the round-trip. Everything else
 * (strings, booleans, `null`, structure) is untouched. Available on every runtime this library
 * targets (Node >= 22, Bun); the `context.source` guard degrades to the plain (rounding) parse
 * rather than throwing on a hypothetical runtime without it.
 *
 * This is deliberately a JS-side fix: the database already builds correct JSON, the loss is
 * purely the parse. The one value it cannot recover is one the connector already decoded into
 * a JS number for us (node-postgres / mysql2 / mariadb decode a `json` column before we see
 * it) — those dialects cast the aggregate to text in the SqlBuilder so the raw string reaches
 * here (see `_finalizeAggregatedArrayResult`).
 */
export function parseJsonPreservingNumbers(text: string): any {
    return JSON.parse(text, numberAsItsSource)
}

/** The reviver of parseJsonPreservingNumbers: a number is replaced by its source text */
function numberAsItsSource(_key: string, value: unknown, context?: { source?: string }): unknown {
    if (typeof value === 'number' && typeof context?.source === 'string') {
        return context.source
    }
    return value
}