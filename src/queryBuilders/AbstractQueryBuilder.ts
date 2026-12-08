import type { QueryColumns, SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import { isUsableValue, isUsableValueSource } from '../tables/queryColumns.js'
import { libraryQueryContextOf, QueryContextImpl, QueryResultColumnImpl } from '../queryRunners/QueryContextImpl.js'
import type { QueryContext } from '../queryRunners/QueryContext.js'
import type { QueryRunner } from '../queryRunners/QueryRunner.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import { classOf, unadaptedClassOf, sqlDataTypeOf, typeAdapterOf } from '../nodes/adaptedTypeClass.js'
import { asNodeValueSource, type AggregatedArrayShape, type NodeValueSource } from '../nodes/ValueSourceNode.js'
import { isObjectLike } from '../objects/plainObjects.js'
import { type QueryExecutionSource, TsSqlError, TsSqlProcessingError, TsSqlQueryExecutionError } from '../errors/TsSqlError.js'
import type { ProjectionOutput } from '../typeAdapters/TypeAdapter.js'
import { isUuidTextClass } from '../typeSystem/familyQuestions.js'
import { BooleanConditionType, BooleanType } from '../typeSystem/logical.js'
import { DoubleType, IntType } from '../typeSystem/number.js'
import { LocalDateTimeType, LocalDateType, LocalTimeType } from '../typeSystem/localDates.js'
import { PlainDateTimeType, PlainDateType, PlainTimeType } from '../typeSystem/plainDates.js'
import { PlainMonthDayType, PlainYearMonthType } from '../typeSystem/plainYearMonths.js'
import { DurationType } from '../typeSystem/durations.js'
import { InstantType } from '../typeSystem/instants.js'
import { ZonedDateTimeType } from '../typeSystem/zonedDateTimes.js'
import { valueSourceTypeNameOf } from '../typeSystem/sqlFamilyQuestions.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { allValuesFromSameLeftJoin } from '../tables/columnsFrom.js'
import { LibraryObject } from '../nodes/queryPart.js'
import type { QueryData } from '../nodes/QueryData.js'
import { impl } from '../nodes/impl.js'
import { valueForMessage } from '../errors/valueForMessage.js'

// See README.md, "`derive` and the copy constructors"
export interface QueryCopyConstructor<T> {
    new (source: T): T
    prototype: T
}

/**
 * The query the user holds: its public methods over its data, kept under `[impl]` (see README.md, "A query is
 * immutable"). Its data is its part
 */
export abstract class AbstractQueryBuilder<DATA extends QueryData = QueryData> extends LibraryObject {
    declare readonly [impl]: DATA

    /** A query of this class over the data given, for a method shared by several classes of query */
    protected abstract facadeOf(data: DATA): AbstractQueryBuilder<DATA>

    projectingOptionalValuesAsNullable(): AbstractQueryBuilder<DATA> {
        const result = this[impl].derive()
        result.projectOptionalValuesAsNullable = true
        return this.facadeOf(result)
    }
}

/**
 * A new query as the interface of the state its factory declares (the state is inferred from the return type of the
 * factory). The class serves every state of its interfaces, which a state can't show (the members the state doesn't
 * allow are compile errors): undistributed/statementConformance.ts checks that it does (README.md, "A statement and its states")
 */
export function startedIn<STATE>(query: AbstractQueryBuilder): STATE {
    return query as unknown as STATE
}

/**
 * The constructor of the queries of a class, over their data: a query is created only with it, and gets the prototype
 * of its class without running the constructors of the classes it extends, which have nothing to do (see README.md,
 * "A query is immutable")
 */
export function facadeConstructorOf<DATA extends QueryData, QUERY extends AbstractQueryBuilder<DATA>>(queryClass: {
    prototype: QUERY
}): new (data: DATA) => QUERY {
    const constructor = function QueryOf(this: { [impl]: DATA }, data: DATA) {
        this[impl] = data
    } as unknown as new (data: DATA) => QUERY
    constructor.prototype = queryClass.prototype
    return constructor
}

/**
 * The only column of the result of a query that returns a single value without an alias (a function, the id of an
 * inserted row). Its value is converted (transformProjection) when the SQL builder that writes it is given: the value
 * of a function, not the id of an inserted row.
 */
export function unnamedResultColumn(valueSource: AnyValueSource, projectedBy?: SqlBuilder): QueryResultColumnImpl[] {
    const valueClass = classOf(asNodeValueSource(valueSource))
    const result = new QueryResultColumnImpl('', unadaptedClassOf(valueClass))
    if (projectedBy) {
        projectedBy.resolveResultColumn(valueSource, result)
    } else {
        const sqlDataType = sqlDataTypeOf(valueClass)
        result.setSqlDataTypes(sqlDataType, sqlDataType)
    }
    return [result]
}

/**
 * The context of one execution of the query, built from the context of its construction (`built`, none for a statement
 * of a transaction): where it was executed, the name and metadata the user gave it, the columns of its result, and the
 * configuration of the connection. The query is executed with its params and this context. Without resultColumns, the
 * columns are the ones the construction declared (`declareResultColumns` of the SQL builder).
 */
export function executionContextOf(
    source: Error,
    built: QueryContext | undefined,
    sqlBuilder: SqlBuilder,
    resultColumns: readonly QueryResultColumnImpl[] | undefined,
    queryMetadata?: { queryExecutionName?: string; queryExecutionMetadata?: unknown },
    isSelectPageCountQuery?: boolean,
): QueryContextImpl {
    sqlBuilder.checkConnectionConfiguration()
    const queryContext = new QueryContextImpl(sqlBuilder.connectionConfiguration, built ? libraryQueryContextOf(built) : undefined)
    queryContext.executionSource = source
    queryContext.resultColumnAliasWriter = sqlBuilder
    if (resultColumns) {
        queryContext.resultColumns = resultColumns
    }
    queryContext.executionName = queryMetadata?.queryExecutionName
    queryContext.executionMetadata = queryMetadata?.queryExecutionMetadata
    queryContext.isSelectPageCount = !!isSelectPageCountQuery
    return queryContext
}

type OneRowQueryType = 'selectOneRow' | 'insertReturningOneRow' | 'updateReturningOneRow' | 'deleteReturningOneRow'
type OneColumnOneRowQueryType = 'selectOneColumnOneRow' | 'insertReturningOneColumnOneRow' | 'updateReturningOneColumnOneRow' | 'deleteReturningOneColumnOneRow'
type ManyRowsQueryType = 'selectManyRows' | 'insertReturningManyRows' | 'updateReturningManyRows' | 'deleteReturningManyRows'
type OneColumnManyRowsQueryType =
    | 'selectOneColumnManyRows'
    | 'insertReturningOneColumnManyRows'
    | 'updateReturningOneColumnManyRows'
    | 'deleteReturningOneColumnManyRows'

// See README.md, "Executing a query and reading its rows": the execution of a query that returns rows and the reading of
// its result, over the data of the query

// See README.md, "Executing a query and reading its rows"
export function rejectExecution(data: QueryData, source: QueryExecutionSource, error: unknown, query: string = data.query): Promise<never> {
    return rejectedExecution(data.sqlBuilder.queryRunner, source, error, query)
}

/**
 * Executes the query that gives at most one row: the value of its only column (`oneColumn`), or the object of the
 * row. Without a row it gives null, or a NO_RESULT error when the row is required.
 */
export function executeOneRow(
    data: QueryData,
    source: QueryExecutionSource,
    context: QueryContext,
    oneColumn: boolean | undefined,
    oneColumnQueryType: OneColumnOneRowQueryType,
    rowQueryType: OneRowQueryType,
    required: boolean,
): Promise<unknown> {
    if (oneColumn) {
        return data.sqlBuilder.queryRunner
            .executeQuery(oneColumnQueryType, data.query, data.params, context)
            .then((value) => {
                const valueSource = data.columns!['result']!
                if (!isValueSource(valueSource)) {
                    throw new TsSqlProcessingError(
                        { reason: 'INTERNAL', internalErrorType: 'invalid result column' },
                        'The result column must be a ValueSource',
                    )
                }
                if (value === undefined) {
                    if (required) {
                        throw new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
                    }
                    return null
                }
                return transformOneColumnValue(data, valueSource, value, ++readNumber)
            })
            .catch((e: unknown) => {
                throw new TsSqlQueryExecutionError(source, data.sqlBuilder.queryRunner.getErrorReason(e), e)
            })
    }
    return data.sqlBuilder.queryRunner
        .executeQuery(rowQueryType, data.query, data.params, context)
        .then((row) => {
            if (row) {
                return transformRow(data, row, ++readNumber)
            }
            if (required) {
                throw new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
            }
            return null
        })
        .catch((e: unknown) => {
            throw new TsSqlQueryExecutionError(source, data.sqlBuilder.queryRunner.getErrorReason(e), e)
        })
}

/** Executes the query that gives many rows: the value of its only column of each one (`oneColumn`), or their objects */
export function executeManyRows(
    data: QueryData,
    source: QueryExecutionSource,
    context: QueryContext,
    oneColumn: boolean | undefined,
    oneColumnQueryType: OneColumnManyRowsQueryType,
    rowsQueryType: ManyRowsQueryType,
): Promise<unknown[]> {
    if (oneColumn) {
        return data.sqlBuilder.queryRunner
            .executeQuery(oneColumnQueryType, data.query, data.params, context)
            .then((values) => {
                const valueSource = data.columns!['result']!
                if (!isValueSource(valueSource)) {
                    throw new TsSqlProcessingError(
                        { reason: 'INTERNAL', internalErrorType: 'invalid result column' },
                        'The result column must be a ValueSource',
                    )
                }

                const read = ++readNumber
                const length = values.length
                const output: unknown[] = new Array(length)
                for (let i = 0; i < length; i++) {
                    let value = values[i]
                    if (value === undefined) {
                        value = null
                    }
                    output[i] = transformOneColumnValue(data, valueSource, value, read, i)
                }
                return output
            })
            .catch((e: unknown) => {
                throw new TsSqlQueryExecutionError(source, data.sqlBuilder.queryRunner.getErrorReason(e), e)
            })
    }
    return data.sqlBuilder.queryRunner
        .executeQuery(rowsQueryType, data.query, data.params, context)
        .then((rows) => {
            const read = ++readNumber
            const length = rows.length
            const output: unknown[] = new Array(length)
            for (let index = 0; index < length; index++) {
                output[index] = transformRow(data, rows[index], read, index)
            }
            return output
        })
        .catch((e: unknown) => {
            throw new TsSqlQueryExecutionError(source, data.sqlBuilder.queryRunner.getErrorReason(e), e)
        })
}

/** `operation` and `done` are the verb and its participle in the messages: `'insert'`, `'inserted'` */
export function checkRowCount(
    source: QueryExecutionSource,
    count: number,
    min: number | undefined,
    max: number | undefined,
    operation: string,
    done: string,
): void {
    if (min !== undefined && count < min) {
        throw new TsSqlQueryExecutionError(
            source,
            { reason: 'MINIMUM_ROWS_NOT_REACHED', count, min },
            'The ' + operation + " operation didn't " + operation + ' the minimum of ' + min + ' row(s)',
        )
    }
    if (max !== undefined && count > max) {
        throw new TsSqlQueryExecutionError(
            source,
            { reason: 'MAXIMUM_ROWS_EXCEEDED', count, max },
            'The ' + operation + ' operation ' + done + ' more than the maximum of ' + max + ' row(s)',
        )
    }
}

/**
 * The value read from the database, converted by the transformValueFromDB of its type adapter or of the connection:
 * read where it leaves the database in output (its requested type is the one its transformProjection requests), or
 * without output, as it is. The path of its column, for the errors, is `columnPrefix + column`, written only when
 * there is an error
 */
export function transformValueFromDB(
    data: QueryData,
    valueSource: AnyValueSource,
    value: unknown,
    output: ProjectionOutput | undefined,
    columnPrefix: string,
    column: string | undefined,
    index?: number,
    count?: boolean,
    resultColumn?: QueryResultColumnImpl,
): unknown {
    const nodeValueSource = asNodeValueSource(valueSource)
    if (isUuidTextClass(classOf(valueSource)) && typeof value === 'string' && data.sqlBuilder.lowerCaseUuidTextReceived()) {
        // The text of a uuid, which the database gives in upper case
        value = value.toLowerCase()
    }
    let result
    try {
        result = data.sqlBuilder.transformValueFromDB(value, valueSource, output, resultColumn)
    } catch (e) {
        if (e instanceof TsSqlError) {
            if (
                e.errorReason.reason === 'INVALID_VALUE_RECEIVED_FROM_DATABASE' ||
                e.errorReason.reason === 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE' ||
                e.errorReason.reason === 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE'
            ) {
                e.errorReason.rowIndex = index
                e.errorReason.columnPath = column === undefined ? undefined : columnPrefix + column
            }
            throw e
        } else {
            throw new TsSqlProcessingError(
                {
                    reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE',
                    value,
                    typeName: valueSourceTypeNameOf(nodeValueSource),
                    rowIndex: index,
                    columnPath: column === undefined ? undefined : columnPrefix + column,
                },
                e,
            )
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
        throw new TsSqlProcessingError(
            {
                reason: 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE',
                value: result,
                typeName: valueSourceTypeNameOf(nodeValueSource),
                rowIndex: index,
                columnPath,
            },
            errorMessage,
        )
    }
    return result
}

/** `read` is the number of the reading of the result of an execution, taken from `readNumber` when it starts */
function transformRow(data: QueryData, row: unknown, read: number, index?: number): Record<string, unknown> {
    if (!isRow(row)) {
        throw invalidRow(row, index)
    }
    const columns = data.columns!
    const queryContext = data.queryContext
    const resultColumns = queryContext ? libraryQueryContextOf(queryContext) : undefined
    return transformRootObject(data, !!data.projectOptionalValuesAsNullable, '', columns, row, 'resultColumn', read, index, resultColumns)
}

/**
 * The value of the only column of a query that selects or returns one column: an aggregated array goes through the
 * same handling it gets as a property of an object (its JSON parsed, and each element transformed)
 */
function transformOneColumnValue(data: QueryData, valueSource: AnyValueSource, value: unknown, read: number, index?: number): unknown {
    const nodeValueSource = asNodeValueSource(valueSource)
    if (nodeValueSource[impl].aggregatedArray?.columns) {
        return transformAggregatedArray(data, !!nodeValueSource[impl].aggregatedArray?.projectingOptionalValuesAsNullable, '', valueSource, value, read, index)
    }
    const queryContext = data.queryContext
    const column = queryContext ? libraryQueryContextOf(queryContext).declaredResultColumn(0) : undefined
    return transformValueFromDB(data, valueSource, value, 'resultColumn', '', undefined, index, undefined, column)
}

/** The object of a row, or of an element of an aggregated array (output aggregatedArrayValue) */
function transformRootObject(
    data: QueryData,
    projectOptionalValuesAsNullable: boolean,
    errorPrefix: string,
    columns: QueryColumns,
    row: Row,
    output: ProjectionOutput,
    read: number,
    index: number | undefined,
    resultColumns: QueryContextImpl | undefined,
): Record<string, unknown> {
    const result: Record<string, unknown> = {}
    let nextColumn = 0
    for (const prop in columns) {
        const valueSource = columns[prop]!
        let transformed
        if (isUsableValueSource(valueSource)) {
            const value = prop in row ? row[prop] : row[data.sqlBuilder.resultColumnKey(prop)]
            const nodeValueSource = asNodeValueSource(valueSource)
            const column = resultColumns?.declaredResultColumn(nextColumn++)
            if (nodeValueSource[impl].aggregatedArray?.columns) {
                transformed = transformAggregatedArray(
                    data,
                    !!nodeValueSource[impl].aggregatedArray?.projectingOptionalValuesAsNullable,
                    errorPrefix + prop,
                    valueSource,
                    value,
                    read,
                    index,
                )
            } else {
                transformed = transformValueFromDB(data, valueSource, value, output, errorPrefix, prop, index, undefined, column)
            }
        } else if (isUsableValue(valueSource, columns)) {
            const info = projectedObjectInfoOf(valueSource, prop + '.', data.sqlBuilder, read)
            transformed = transformProjectedObject(
                data,
                projectOptionalValuesAsNullable,
                errorPrefix,
                info,
                valueSource,
                row,
                output,
                read,
                index,
                resultColumns,
                nextColumn,
            )
            nextColumn += info.columnCount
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

function transformAggregatedArray(
    data: QueryData,
    projectOptionalValuesAsNullable: boolean,
    errorPrefix: string,
    valueSource: AnyValueSource,
    value: unknown,
    read: number,
    index?: number,
): unknown[] | null {
    const nodeValueSource = asNodeValueSource(valueSource)
    if (value === null || value === undefined) {
        if (nodeValueSource[impl].optionalType === 'required') {
            return []
        } else {
            return null
        }
    }

    let json: unknown = value
    if (typeof value === 'string') {
        try {
            json =
                connectionConvertsFromDB(data.sqlBuilder) || needsTheTextOfItsNumbers(nodeValueSource[impl].aggregatedArray!)
                    ? parseJsonPreservingNumbers(value)
                    : JSON.parse(value)
        } catch (e) {
            let errorMessage = 'Invalid JSON string coming from the database for the column `' + errorPrefix + '`'
            if (index !== undefined) {
                errorMessage += ' at index `' + index + '`'
            }
            errorMessage += '. ' + valueForMessage(e) + '. JSON: ' + valueForMessage(value)
            throw new TsSqlProcessingError(
                {
                    reason: 'INVALID_JSON_RECEIVED_FROM_DATABASE',
                    value: value,
                    typeName: valueSourceTypeNameOf(nodeValueSource),
                    rowIndex: index,
                    columnPath: errorPrefix,
                },
                errorMessage,
            )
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
        throw invalidJson(value, nodeValueSource, errorPrefix, index, 'An array were expected')
    }

    const elements: readonly unknown[] = json
    const columns = nodeValueSource[impl].aggregatedArray!.columns
    const result: unknown[] = []

    if (isValueSource(columns)) {
        const nodeColumn = asNodeValueSource(columns)
        if (nodeColumn[impl].aggregatedArray?.columns) {
            for (let i = 0, length = elements.length; i < length; i++) {
                const resultValue = transformAggregatedArray(
                    data,
                    !!nodeColumn[impl].aggregatedArray?.projectingOptionalValuesAsNullable,
                    errorPrefix + '[' + i + ']',
                    columns,
                    elements[i],
                    read,
                    index,
                )
                if (resultValue === null || resultValue === undefined) {
                    continue
                }
                result.push(resultValue)
            }
        } else {
            for (let i = 0, length = elements.length; i < length; i++) {
                const resultValue = transformValueFromDB(data, columns, elements[i], 'aggregatedArrayValue', '', errorPrefix + '[' + i + ']', index)
                if (resultValue === null || resultValue === undefined) {
                    continue
                }
                result.push(resultValue)
            }
        }
    } else if (nodeValueSource[impl].aggregatedArray?.mode === 'ResultObject') {
        for (let i = 0, length = elements.length; i < length; i++) {
            const row = elements[i]
            if (!isRow(row)) {
                throw invalidJson(value, nodeValueSource, errorPrefix, index, 'An object were expected as the element ' + i + ' of the array')
            }
            const resultObject = transformRootObject(
                data,
                !!nodeValueSource[impl].aggregatedArray?.projectingOptionalValuesAsNullable,
                errorPrefix + '[' + i + '].',
                columns,
                row,
                'aggregatedArrayValue',
                read,
                index,
                undefined,
            )
            if (resultObject === null || resultObject === undefined) {
                continue
            }
            result.push(resultObject)
        }
    } else {
        const info = projectedObjectInfoOf(columns, '', data.sqlBuilder, read)
        for (let i = 0, length = elements.length; i < length; i++) {
            const row = elements[i]
            if (!isRow(row)) {
                throw invalidJson(value, nodeValueSource, errorPrefix, index, 'An object were expected as the element ' + i + ' of the array')
            }
            const resultObject = transformProjectedObject(
                data,
                projectOptionalValuesAsNullable,
                errorPrefix + '[' + i + '].',
                info,
                columns,
                row,
                'aggregatedArrayValue',
                read,
                index,
                undefined,
                0,
            )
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

/** The JSON of an aggregated array that doesn't have the shape its value source says: `expected` says what it lacks */
function invalidJson(value: unknown, valueSource: NodeValueSource, errorPrefix: string, index: number | undefined, expected: string): TsSqlProcessingError {
    let errorMessage = 'Invalid JSON string coming from the database for the column `' + errorPrefix + '`'
    if (index !== undefined) {
        errorMessage += ' at index `' + index + '`'
    }
    errorMessage += '. ' + expected
    return new TsSqlProcessingError(
        {
            reason: 'INVALID_JSON_RECEIVED_FROM_DATABASE',
            value: value,
            typeName: valueSourceTypeNameOf(valueSource),
            rowIndex: index,
            columnPath: errorPrefix,
        },
        errorMessage,
    )
}

/** A row as the result reads it: an object whose columns are read by their name */
type Row = { readonly [column: string]: unknown }

/** Whether what the query runner (or the JSON of an aggregated array) gives as a row is an object */
function isRow(row: unknown): row is Row {
    return isObjectLike(row)
}

/** A row of the result that isn't an object: no column can be read from it */
function invalidRow(row: unknown, index: number | undefined): TsSqlProcessingError {
    return new TsSqlProcessingError(
        { reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value: row, typeName: 'row', rowIndex: index },
        'Invalid row received from the database, which must be an object: ' + valueForMessage(row),
    )
}

function transformProjectedObject(
    data: QueryData,
    projectOptionalValuesAsNullable: boolean,
    errorPrefix: string,
    info: ProjectedObjectInfo,
    columns: QueryColumns,
    row: Row,
    output: ProjectionOutput,
    read: number,
    index: number | undefined,
    resultColumns: QueryContextImpl | undefined,
    firstColumn: number,
): Record<string, unknown> | undefined {
    // The rules of ../complexProjections/projectionRules.ts; see queryBuilders/README.md, "Reading the result"
    const result: Record<string, unknown> = {}
    let keepObject = false
    let containsRequiredInOptionalObject = false
    let requiredInOptionalObjectHaveValue = true
    let originallyRequiredHaveValue = true

    const props = info.props
    const paths = info.paths
    const firstColumns = info.firstColumns
    let nestedIndex = 0
    for (let p = 0, propsLength = props.length; p < propsLength; p++) {
        const prop = props[p]!
        const valueSource = columns[prop]!
        const propFirstColumn = firstColumn + firstColumns[p]!
        let transformed
        if (isValueSource(valueSource)) {
            const propName = paths[p]!
            let value: unknown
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
                        if (isRow(value)) {
                            value = value[parts[i]!]
                        } else if (value !== null && value !== undefined) {
                            // A value that isn't an object has no property (a 0 or a false too): left as it is, the leaf
                            // would read the value of its parent. A null parent leaves the leaf null
                            value = undefined
                        }
                    }
                }
            }
            const nodeValueSource = asNodeValueSource(valueSource)
            const column = resultColumns?.declaredResultColumn(propFirstColumn)
            if (nodeValueSource[impl].aggregatedArray?.columns) {
                transformed = transformAggregatedArray(
                    data,
                    !!nodeValueSource[impl].aggregatedArray?.projectingOptionalValuesAsNullable,
                    propName,
                    valueSource,
                    value,
                    read,
                    index,
                )
            } else {
                transformed = transformValueFromDB(data, valueSource, value, output, errorPrefix, propName, index, undefined, column)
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
            transformed = transformProjectedObject(
                data,
                projectOptionalValuesAsNullable,
                errorPrefix,
                info.nested[nestedIndex++]!,
                valueSource,
                row,
                output,
                read,
                index,
                resultColumns,
                propFirstColumn,
            )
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

// See README.md, "Reading the result" (the analysis of a nested object, once per reading)
interface ProjectedObjectInfo {
    read: number
    pathPrefix: string
    props: string[]
    paths: string[]
    keys: string[]
    parts: string[][]
    /** The index of the first column of the result of each property, from the first one of the object */
    firstColumns: number[]
    /** The analysis of each property that is a nested object, in the order of props */
    nested: ProjectedObjectInfo[]
    /** The number of columns of the result of the object, its nested objects included */
    columnCount: number
    allFromSameLeftJoin: boolean
}

const projectedObjectInfoKey: unique symbol = Symbol('ts-sql-query.projectedObjectInfoKey')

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
    const firstColumns: number[] = []
    const nested: ProjectedObjectInfo[] = []
    let columnCount = 0

    for (const prop in columns) {
        const valueSource = columns[prop]!
        if (!isUsableValue(valueSource, columns)) {
            continue
        }
        const propName = pathPrefix + prop
        props.push(prop)
        firstColumns.push(columnCount)
        if (!isValueSource(valueSource)) {
            const nestedPrefix = propName + '.'
            paths.push(nestedPrefix)
            keys.push('')
            parts.push([])
            const nestedInfo = projectedObjectInfoOf(valueSource, nestedPrefix, sqlBuilder, read)
            nested.push(nestedInfo)
            columnCount += nestedInfo.columnCount
            continue
        }
        columnCount++
        paths.push(propName)
        keys.push(sqlBuilder.resultColumnKey(propName))
        parts.push(propName.split('.'))
    }

    const result: ProjectedObjectInfo = {
        read,
        pathPrefix,
        props,
        paths,
        keys,
        parts,
        firstColumns,
        nested,
        columnCount,
        allFromSameLeftJoin: allValuesFromSameLeftJoin(sqlBuilder.discovery, columns),
    }
    if (hasKept) {
        holder[projectedObjectInfoKey] = result
    } else if (Object.isExtensible(columns)) {
        Object.defineProperty(columns, projectedObjectInfoKey, { value: result, writable: true })
    }
    return result
}

// See README.md, "Reading the result"
function parseJsonPreservingNumbers(text: string): unknown {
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
        if (isValueSource(column) ? valueNeedsTheTextOfItsNumber(column) : objectNeedsTheTextOfItsNumbers(column)) {
            return true
        }
    }
    return false
}

function valueNeedsTheTextOfItsNumber(valueSource: AnyValueSource): boolean {
    const nodeValueSource = asNodeValueSource(valueSource)
    const aggregatedArray = nodeValueSource[impl].aggregatedArray
    if (aggregatedArray) {
        return needsTheTextOfItsNumbers(aggregatedArray)
    }
    const typeClass = classOf(nodeValueSource)
    if (typeAdapterOf(typeClass)?.transformValueFromDB !== undefined) {
        return true
    }
    const unadapted = unadaptedClassOf(typeClass)
    return !(
        unadapted === IntType ||
        unadapted === DoubleType ||
        unadapted === BooleanType ||
        unadapted === BooleanConditionType ||
        unadapted === LocalDateType ||
        unadapted === LocalTimeType ||
        unadapted === LocalDateTimeType ||
        unadapted === PlainDateType ||
        unadapted === PlainTimeType ||
        unadapted === PlainDateTimeType ||
        unadapted === PlainYearMonthType ||
        unadapted === PlainMonthDayType ||
        unadapted === DurationType ||
        unadapted === InstantType ||
        unadapted === ZonedDateTimeType
    )
}

// Whether the class of the connection overrides transformValueFromDB, by the id of the class of the connection
const convertsFromDBByConnectionClass: Array<boolean | undefined> = []

function connectionConvertsFromDB(sqlBuilder: SqlBuilder): boolean {
    const connectionClassId = sqlBuilder.connectionClassId
    let result = convertsFromDBByConnectionClass[connectionClassId]
    if (result === undefined) {
        result = convertsFromDBByConnectionClass[connectionClassId] = overridesTransformValueFromDB(sqlBuilder.defaultTypeAdapter)
    }
    return result
}

/**
 * A static of a connection of the library that overrides transformValueFromDB (SqliteConnection): its conversion is the
 * library's, not the user's (see README.md, "parseJsonPreservingNumbers")
 */
export const libraryConversionFromDB: unique symbol = Symbol('ts-sql-query.libraryConversionFromDB')

function overridesTransformValueFromDB(connection: object): boolean {
    let prototype: object | null = Reflect.getPrototypeOf(connection)
    while (prototype !== null && !Object.hasOwn(prototype, 'transformValueFromDB')) {
        prototype = Reflect.getPrototypeOf(prototype)
    }
    if (prototype === null) {
        return true
    }
    // Without one above it, it is the one of AbstractConnection, the base of every connection
    const parent: object | null = Reflect.getPrototypeOf(prototype)
    if (parent === null || !('transformValueFromDB' in parent)) {
        return false
    }
    return !Object.hasOwn(prototype.constructor, libraryConversionFromDB)
}

// See README.md, "Executing a query and reading its rows": the query has SQL when it isn't empty
export function rejectedExecution(queryRunner: QueryRunner, source: QueryExecutionSource, error: unknown, query: string | undefined): Promise<never> {
    if (!query && !(error instanceof TsSqlError)) {
        return queryRunner.createRejectedPromise(error)
    }
    return queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, queryRunner.getErrorReason(error), error))
}
