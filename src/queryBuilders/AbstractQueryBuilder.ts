import type { QueryColumns, SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import { flattenQueryColumns, getQueryColumn, isUsableValue } from '../sqlBuilders/SqlBuilder.js'
import type { FlatQueryColumns } from '../sqlBuilders/SqlBuilder.js'
import type { DBColumn } from '../utils/Column.js'
import type { AnyTableOrView, IWithView } from '../utils/ITableOrView.js'
import { __registerRequiredColumn } from '../utils/ITableOrView.js'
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

export class AbstractQueryBuilder {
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
     */
    __derive(): this {
        const result: this = Object.assign(Object.create(Object.getPrototypeOf(this)), this)
        result.__query = ''
        result.__params = []
        result.__withsGenerated = false
        return result
    }

    /**
     * Drop the cached rendering of the statement, so the next `query()` builds it again.
     * Every method that mutates the builder must call this.
     *
     * The whole render cache goes, not just the SQL text:
     * - `__params` is the output of that same rendering; keeping it would append the new
     *   render's parameters *after* the previous one's, shifting every placeholder index.
     * - `__withsGenerated` latches the first time the withs are collected, and a value
     *   staged after that first rendering can introduce a CTE that wasn't in the set back
     *   then; keeping it latched rebuilds a statement that *references* the new CTE while
     *   the `with` clause declaring it is missing, and the engine rejects it. Re-running
     *   the collection is safe: every `__addWiths` implementation guards against pushing
     *   the same view twice.
     */
    __invalidateQuery(): void {
        this.__query = ''
        this.__params = []
        this.__withsGenerated = false
    }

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

    __transformRow(row: any, index?: number): any {
        const columns = this.__columns!
        return this.__transformRootObject(!!this.__projectOptionalValuesAsNullable, '', columns, row, 'resultColumn', index)
    }

    /**
     * The value of the only column of a query that selects or returns one column: an aggregated array goes through the
     * same handling it gets as a property of an object (its JSON parsed, and each element transformed)
     */
    __transformOneColumnValue(valueSource: AnyValueSource, value: any, index?: number): any {
        const nodeValueSource = __asNodeValueSource(valueSource)
        if (nodeValueSource.__aggregatedArrayColumns) {
            return this.__transformAggregatedArray(!!nodeValueSource.__aggregatedProjectingOptionalValuesAsNullable, '', valueSource, value, index)
        }
        return this.__transformValueFromDB(valueSource, value, 'resultColumn', undefined, index)
    }
    /** The object of a row, or of an element of an aggregated array (output aggregatedArrayValue) */
    __transformRootObject(projectOptionalValuesAsNullable: boolean, errorPrefix: string, columns: QueryColumns, row: any, output: ProjectionOutput, index?: number): any {
        const result: any = {}
        for (let prop in columns) {
            const valueSource = columns[prop]!
            let value = prop in row ? row[prop] : row[this.__sqlBuilder._resultColumnKey(prop)]
            let transformed 
            if (!isUsableValue(prop, valueSource, columns)) {
                continue
            }
            if (isValueSource(valueSource)) {
                const nodeValueSource = __asNodeValueSource(valueSource)
                if (nodeValueSource.__aggregatedArrayColumns) {
                    transformed = this.__transformAggregatedArray(!!nodeValueSource.__aggregatedProjectingOptionalValuesAsNullable, errorPrefix + prop, valueSource, value, index)
                } else {
                    transformed = this.__transformValueFromDB(valueSource, value, output, errorPrefix + prop, index)
                }
            } else {
                transformed = this.__transformProjectedObject(projectOptionalValuesAsNullable, errorPrefix, prop + '.', valueSource, row, output, index)
            }
            if (transformed !== undefined && transformed !== null) {
                result[prop] = transformed
            } else if (projectOptionalValuesAsNullable) {
                result[prop] = null
            }
        }
        return result
    }

    __transformAggregatedArray(projectOptionalValuesAsNullable: boolean, errorPrefix: string, valueSource: AnyValueSource, value: any, index?: number): any {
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
                for (let i = 0, lenght = json.length; i < lenght; i++) {
                    const resultValue = this.__transformAggregatedArray(!!nodeColumn.__aggregatedProjectingOptionalValuesAsNullable, errorPrefix + '[' + i + ']', columns, json[i], index)
                    if (resultValue === null || resultValue === undefined) {
                        continue
                    }
                    result.push(resultValue)
                }
            } else {
                for (let i = 0, lenght = json.length; i < lenght; i++) {
                    const resultValue = this.__transformValueFromDB(columns, json[i], 'aggregatedArrayValue', errorPrefix + '[' + i + ']', index)
                    if (resultValue === null || resultValue === undefined) {
                        continue
                    }
                    result.push(resultValue)
                }
            }
        } else if (nodeValueSource.__aggregatedArrayMode === 'ResultObject') {
            for (let i = 0, lenght = json.length; i < lenght; i++) {
                let row = json[i]
                const resultObject = this.__transformRootObject(!!nodeValueSource.__aggregatedProjectingOptionalValuesAsNullable, errorPrefix + '[' + i + '].', columns, row, 'aggregatedArrayValue', index)
                if (resultObject === null || resultObject === undefined) {
                    continue
                }
                result.push(resultObject)
            }
        } else {
            for (let i = 0, lenght = json.length; i < lenght; i++) {
                const row = json[i]
                const resultObject = this.__transformProjectedObject(projectOptionalValuesAsNullable, errorPrefix + '[' + i + '].', '', columns, row, 'aggregatedArrayValue', index)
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

    __transformProjectedObject(projectOptionalValuesAsNullable: boolean, errorPrefix: string, pathPrefix: string, columns: QueryColumns, row: any, output: ProjectionOutput, index?: number): any {
        const result: any = {}
        let keepObject = false
        // Rule 1
        let containsRequiredInOptionalObject = false
        let requiredInOptionalObjectHaveValue = true
        // Rule 2
        let firstRequiredTables = new Set<AnyTableOrView>()
        let alwaysSameRequiredTablesSize : undefined | boolean = undefined
        let originallyRequiredHaveValue = true

        for (let prop in columns) {
            const valueSource = columns[prop]!
            if (!isUsableValue(prop, valueSource, columns)) {
                continue
            }
            const propName = pathPrefix + prop
            let value 
            const propKey = this.__sqlBuilder._resultColumnKey(propName)
            if (propName in row) {
                value = row[propName]
            } else if (propKey in row) {
                value = row[propKey]
            } else {
                value = row
                const parts = propName.split('.')
                for (let i = 0, length = parts.length; i < length; i++) {
                    if (value) {
                        value = value[parts[i]!]
                    }
                }
            }
            let transformed 
            if (isValueSource(valueSource)) {
                const nodeValueSource = __asNodeValueSource(valueSource)
                if (nodeValueSource.__aggregatedArrayColumns) {
                    transformed = this.__transformAggregatedArray(!!nodeValueSource.__aggregatedProjectingOptionalValuesAsNullable, propName, valueSource, value, index)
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

                // For rule 2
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
                nodeValueSource.__registerTableOrView(this.__sqlBuilder, valueSourceRequiredTables)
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
            } else {
                transformed = this.__transformProjectedObject(projectOptionalValuesAsNullable, errorPrefix, propName + '.', valueSource, row, output, index)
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
        let onlyOuterJoin = true
        for (const table of firstRequiredTables) {
            if (!__asTableOrViewRoot(table).__forUseInLeftJoin) {
                onlyOuterJoin = false
            }
        }
        if (firstRequiredTables.size <= 0) {
            onlyOuterJoin = false
        }
        if (alwaysSameRequiredTablesSize && onlyOuterJoin && !originallyRequiredHaveValue) {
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

    __registerRequiredColumnOfColmns(columns: QueryColumns | undefined, requiredColumns: Set<DBColumn>, newOnly: Set<AnyTableOrView>) {
        for (const property in columns) {
            const column = columns[property]!
            if (!isUsableValue(property, column, columns)) {
                continue
            }
            if (isValueSource(column)) {
                __asNodeValueSource(column).__registerRequiredColumn(this.__sqlBuilder, requiredColumns, newOnly)
            } else {
                this.__registerRequiredColumnOfColmns(column, requiredColumns, newOnly)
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
    return JSON.parse(text, (_key: string, value: unknown, context?: { source?: string }): unknown => {
        if (typeof value === 'number' && typeof context?.source === 'string') {
            return context.source
        }
        return value
    })
}