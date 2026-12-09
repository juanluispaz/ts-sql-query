import type { QueryColumns, SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import { isUsableValue, isUsableValueSource } from '../tables/queryColumns.js'
import { libraryQueryContextOf, QueryContextImpl, QueryResultColumnImpl } from '../queryRunners/QueryContextImpl.js'
import type { QueryContext } from '../queryRunners/QueryContext.js'
import type { QueryRunner } from '../queryRunners/QueryRunner.js'
import { type AnyValueSource, isRequiredOptionality } from '../typeSystem/valueSource.js'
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
        const promise = data.sqlBuilder.queryRunner.executeQuery(oneColumnQueryType, data.query, data.params, context).then((value) => {
            const valueSource = resultColumnOf(data)
            if (value === undefined) {
                if (required) {
                    throw noResult()
                }
                return null
            }
            return transformOneColumnValue(data, valueSource, value, arrayReadingOf(valueSource, data.sqlBuilder))
        })
        return withExecutionError(promise, data, source)
    }
    const promise = data.sqlBuilder.queryRunner.executeQuery(rowQueryType, data.query, data.params, context).then((row) => {
        if (row) {
            return transformRow(data, row, rootReadingOf(data.columns!, data.sqlBuilder))
        }
        if (required) {
            throw noResult()
        }
        return null
    })
    return withExecutionError(promise, data, source)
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
        const promise = data.sqlBuilder.queryRunner.executeQuery(oneColumnQueryType, data.query, data.params, context).then((values) => {
            const valueSource = resultColumnOf(data)
            const reading = arrayReadingOf(valueSource, data.sqlBuilder)
            const length = values.length
            const output: unknown[] = new Array(length)
            for (let i = 0; i < length; i++) {
                let value = values[i]
                if (value === undefined) {
                    value = null
                }
                output[i] = transformOneColumnValue(data, valueSource, value, reading, i)
            }
            return output
        })
        return withExecutionError(promise, data, source)
    }
    const promise = data.sqlBuilder.queryRunner.executeQuery(rowsQueryType, data.query, data.params, context).then((rows) => {
        const reading = rootReadingOf(data.columns!, data.sqlBuilder)
        const length = rows.length
        const output: unknown[] = new Array(length)
        for (let index = 0; index < length; index++) {
            output[index] = transformRow(data, rows[index], reading, index)
        }
        return output
    })
    return withExecutionError(promise, data, source)
}

/** The only column of a query of one column */
function resultColumnOf(data: QueryData): AnyValueSource {
    const valueSource = data.columns!['result']!
    if (!isValueSource(valueSource)) {
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'invalid result column' }, 'The result column must be a ValueSource')
    }
    return valueSource
}

function noResult(): TsSqlProcessingError {
    return new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
}

/** The promise of the reading of an execution, with its error as an error of the execution of the query */
function withExecutionError<T>(promise: Promise<T>, data: QueryData, source: QueryExecutionSource): Promise<T> {
    return promise.catch((e: unknown) => {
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
 * without output, as it is. The path of its column, for the errors, is `columnPrefix + column`, with `[element]` for
 * an element of an aggregated array, written only when there is an error. A required value without a value rejects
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
    element?: number,
): unknown {
    const result = valueReadFromDB(data, valueSource, value, output, columnPrefix, column, index, resultColumn, element)
    if (result !== null && result !== undefined) {
        return result
    }
    const nodeValueSource = asNodeValueSource(valueSource)
    if (isRequiredOptionality(nodeValueSource[impl].optionalType)) {
        throw mandatoryValueNotReceived(data, nodeValueSource, result, columnPrefix, column, index, count, element)
    }
    return result
}

/** The value read from the database, as `transformValueFromDB`, without checking that a required value has one */
function valueReadFromDB(
    data: QueryData,
    valueSource: AnyValueSource,
    value: unknown,
    output: ProjectionOutput | undefined,
    columnPrefix: string,
    column: string | undefined,
    index: number | undefined,
    resultColumn: QueryResultColumnImpl | undefined,
    element: number | undefined,
): unknown {
    if (isUuidTextClass(classOf(valueSource)) && typeof value === 'string' && data.sqlBuilder.lowerCaseUuidTextReceived()) {
        // The text of a uuid, which the database gives in upper case
        value = value.toLowerCase()
    }
    try {
        return data.sqlBuilder.transformValueFromDB(value, valueSource, output, resultColumn)
    } catch (e) {
        if (e instanceof TsSqlError) {
            if (
                e.errorReason.reason === 'INVALID_VALUE_RECEIVED_FROM_DATABASE' ||
                e.errorReason.reason === 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE' ||
                e.errorReason.reason === 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE'
            ) {
                e.errorReason.rowIndex = index
                e.errorReason.columnPath = columnPathOf(columnPrefix, column, element)
            }
            throw e
        } else {
            throw new TsSqlProcessingError(
                {
                    reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE',
                    value,
                    typeName: valueSourceTypeNameOf(asNodeValueSource(valueSource)),
                    rowIndex: index,
                    columnPath: columnPathOf(columnPrefix, column, element),
                },
                e,
            )
        }
    }
}

/** The path of a column for an error: `columnPrefix + column`, with `[element]` for an element of an aggregated array */
function columnPathOf(columnPrefix: string, column: string | undefined, element: number | undefined): string | undefined {
    if (column === undefined) {
        return undefined
    }
    return element === undefined ? columnPrefix + column : columnPrefix + column + '[' + element + ']'
}

/** A required value read without a value */
function mandatoryValueNotReceived(
    data: QueryData,
    nodeValueSource: NodeValueSource,
    result: unknown,
    columnPrefix: string,
    column: string | undefined,
    index: number | undefined,
    count: boolean | undefined,
    element: number | undefined,
): TsSqlProcessingError {
    const columnPath = columnPathOf(columnPrefix, column, element)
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
    if (data.sqlBuilder.isValueWhenNullOfNullText(nodeValueSource[impl])) {
        if (!data.sqlBuilder.connectionConfiguration.allowEmptyString) {
            errorMessage += ". valueWhenNull('') gives no value on a connection without allowEmptyString: an empty text is no value there"
        } else if (data.sqlBuilder.isEmptyTextNullInTheDatabase()) {
            errorMessage += ". valueWhenNull('') gives no value on this database: an empty text is null there, also with allowEmptyString"
        } else {
            errorMessage += ". valueWhenNull('') gives no value: the conversion of its data type sends the empty text as null"
        }
    }
    return new TsSqlProcessingError(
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

function transformRow(data: QueryData, row: unknown, reading: RootReading, index?: number): Record<string, unknown> {
    if (!isRow(row)) {
        throw invalidRow(row, index)
    }
    const queryContext = data.queryContext
    const resultColumns = queryContext ? libraryQueryContextOf(queryContext) : undefined
    return transformRootObject(data, !!data.projectOptionalValuesAsNullable, '', data.columns!, reading, row, 'resultColumn', index, resultColumns, undefined)
}

/**
 * The value of the only column of a query that selects or returns one column: an aggregated array goes through the
 * same handling it gets as a property of an object (its JSON parsed, and each element transformed)
 */
function transformOneColumnValue(data: QueryData, valueSource: AnyValueSource, value: unknown, reading: ArrayReading | undefined, index?: number): unknown {
    if (reading !== undefined) {
        return transformAggregatedArray(data, '', '', valueSource, reading, value, index, false)
    }
    const queryContext = data.queryContext
    const column = queryContext ? libraryQueryContextOf(queryContext).declaredResultColumn(0) : undefined
    return transformValueFromDB(data, valueSource, value, 'resultColumn', '', undefined, index, undefined, column)
}

/**
 * The object of a row, or of an element of an aggregated array (output aggregatedArrayValue). A required value without
 * a value rejects, or, with deferredTo, waits there (see transformProjectedObject)
 */
function transformRootObject(
    data: QueryData,
    projectOptionalValuesAsNullable: boolean,
    errorPrefix: string,
    columns: QueryColumns,
    reading: RootReading,
    row: Row,
    output: ProjectionOutput,
    index: number | undefined,
    resultColumns: QueryContextImpl | undefined,
    deferredTo: MissingRequired | undefined,
): Record<string, unknown> {
    const result: Record<string, unknown> = {}
    let nextColumn = 0
    let nestedIndex = 0
    let valueIndex = 0
    for (const prop in columns) {
        const valueSource = columns[prop]!
        let transformed
        if (isUsableValueSource(valueSource)) {
            const value = prop in row ? row[prop] : row[data.sqlBuilder.resultColumnKey(prop)]
            const column = resultColumns?.declaredResultColumn(nextColumn++)
            const arrayReading = reading.arrays[valueIndex++]
            if (arrayReading !== undefined) {
                transformed = transformAggregatedArray(data, errorPrefix, prop, valueSource, arrayReading, value, index, deferredTo !== undefined)
                if (deferredTo !== undefined) {
                    takeMissingRequired(deferredTo, arrayReading, '')
                }
            } else if (deferredTo !== undefined) {
                transformed = valueReadFromDB(data, valueSource, value, output, errorPrefix, prop, index, column, undefined)
                deferIfMissingRequired(deferredTo, valueSource, transformed, errorPrefix, prop, undefined)
            } else {
                transformed = transformValueFromDB(data, valueSource, value, output, errorPrefix, prop, index, undefined, column)
            }
        } else if (isUsableValue(valueSource, columns)) {
            const nested = reading.nested[nestedIndex++]!
            transformed = transformProjectedObject(
                data,
                projectOptionalValuesAsNullable,
                errorPrefix,
                nested,
                valueSource,
                row,
                output,
                index,
                resultColumns,
                nextColumn,
            )
            if (deferredTo !== undefined) {
                takeMissingRequired(deferredTo, nested, errorPrefix)
            } else {
                rejectMissingRequired(data, nested, errorPrefix, index)
            }
            nextColumn += nested.columnCount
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

/** An aggregated array without elements: `[]` when it is required, null otherwise */
function emptyAggregatedArray(valueSource: NodeValueSource): unknown[] | null {
    return isRequiredOptionality(valueSource[impl].optionalType) ? [] : null
}

/**
 * The elements of an aggregated array, whose path is `columnPrefix + column`. The path of an element of values is
 * written only for an error (its index goes apart); an element that is an object or an array writes its own path, the
 * prefix of what is inside it. A required value without a value in an element rejects, or, when deferred (the array is a value
 * of an object of the projection, whose rules may leave it out), the first one waits in reading, with its path from
 * columnPrefix on, for its caller (see transformProjectedObject)
 */
function transformAggregatedArray(
    data: QueryData,
    columnPrefix: string,
    column: string,
    valueSource: AnyValueSource,
    reading: ArrayReading,
    value: unknown,
    index: number | undefined,
    deferred: boolean,
): unknown[] | null {
    const nodeValueSource = asNodeValueSource(valueSource)
    if (value === null || value === undefined) {
        return emptyAggregatedArray(nodeValueSource)
    }
    const aggregatedArray = nodeValueSource[impl].aggregatedArray!

    let json: unknown = value
    if (typeof value === 'string') {
        try {
            json =
                connectionConvertsFromDB(data.sqlBuilder) || needsTheTextOfItsNumbers(aggregatedArray) ? parseJsonPreservingNumbers(value) : JSON.parse(value)
        } catch (e) {
            throw invalidJson(value, nodeValueSource, columnPrefix + column, index, valueForMessage(e) + '. JSON: ' + valueForMessage(value))
        }
    }

    if (json === null || json === undefined) {
        return emptyAggregatedArray(nodeValueSource)
    }
    if (!Array.isArray(json)) {
        throw invalidJson(value, nodeValueSource, columnPrefix + column, index, 'An array were expected')
    }

    const elements: readonly unknown[] = json
    const columns = aggregatedArray.columns
    const projectOptionalValuesAsNullable = !!aggregatedArray.projectingOptionalValuesAsNullable
    const result: unknown[] = []

    if (isValueSource(columns)) {
        const elementReading = reading.element
        for (let i = 0, length = elements.length; i < length; i++) {
            let resultValue
            if (elementReading !== undefined) {
                resultValue = transformAggregatedArray(data, columnPrefix, column + '[' + i + ']', columns, elementReading, elements[i], index, deferred)
                if (deferred) {
                    takeMissingRequired(reading, elementReading, '')
                }
            } else if (deferred) {
                resultValue = valueReadFromDB(data, columns, elements[i], 'aggregatedArrayValue', columnPrefix, column, index, undefined, i)
                deferIfMissingRequired(reading, columns, resultValue, columnPrefix, column, i)
            } else {
                resultValue = transformValueFromDB(data, columns, elements[i], 'aggregatedArrayValue', columnPrefix, column, index, undefined, undefined, i)
            }
            if (resultValue === null || resultValue === undefined) {
                continue
            }
            result.push(resultValue)
        }
    } else if (reading.object !== undefined) {
        const objectReading = reading.object
        const path = columnPrefix + column
        for (let i = 0, length = elements.length; i < length; i++) {
            const row = elements[i]
            if (!isRow(row)) {
                throw invalidJson(value, nodeValueSource, path, index, 'An object were expected as the element ' + i + ' of the array')
            }
            const elementPrefix = path + '[' + i + '].'
            const resultObject = transformProjectedObject(
                data,
                projectOptionalValuesAsNullable,
                elementPrefix,
                objectReading,
                columns,
                row,
                'aggregatedArrayValue',
                index,
                undefined,
                0,
            )
            if (deferred) {
                takeMissingRequired(reading, objectReading, elementPrefix)
            } else {
                rejectMissingRequired(data, objectReading, elementPrefix, index)
            }
            if (resultObject === undefined) {
                continue
            }
            result.push(resultObject)
        }
    } else if (reading.root !== undefined) {
        // mode ResultObject
        const rootReading = reading.root
        const path = columnPrefix + column
        for (let i = 0, length = elements.length; i < length; i++) {
            const row = elements[i]
            if (!isRow(row)) {
                throw invalidJson(value, nodeValueSource, path, index, 'An object were expected as the element ' + i + ' of the array')
            }
            result.push(
                transformRootObject(
                    data,
                    projectOptionalValuesAsNullable,
                    path + '[' + i + '].',
                    columns,
                    rootReading,
                    row,
                    'aggregatedArrayValue',
                    index,
                    undefined,
                    deferred ? reading : undefined,
                ),
            )
        }
    }

    if (result.length <= 0) {
        return emptyAggregatedArray(nodeValueSource)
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

/** A required leaf without a value in an object the rules keep, or in an object nested in it that they keep: it rejects */
function rejectMissingRequired(data: QueryData, reading: MissingRequired, errorPrefix: string, index: number | undefined): void {
    const missingRequired = reading.missingRequired
    if (missingRequired !== undefined) {
        reading.missingRequired = undefined
        throw mandatoryValueNotReceived(
            data,
            missingRequired,
            reading.missingRequiredValue,
            errorPrefix,
            reading.missingRequiredPath,
            index,
            undefined,
            undefined,
        )
    }
}

/** The missing value of from goes to to, its path after pathPrefix, when to has none yet; from is left without it */
function takeMissingRequired(to: MissingRequired, from: MissingRequired, pathPrefix: string): void {
    if (from.missingRequired === undefined) {
        return
    }
    if (to.missingRequired === undefined) {
        to.missingRequired = from.missingRequired
        to.missingRequiredPath = pathPrefix + (from.missingRequiredPath ?? '')
        to.missingRequiredValue = from.missingRequiredValue
    }
    from.missingRequired = undefined
}

/**
 * A required value read without a value waits in to, at pathPrefix + pathEnd and `[element]` for an element of an
 * aggregated array (built only then), when to has none yet
 */
function deferIfMissingRequired(
    to: MissingRequired,
    valueSource: AnyValueSource,
    value: unknown,
    pathPrefix: string,
    pathEnd: string,
    element: number | undefined,
): void {
    if (value !== null && value !== undefined) {
        return
    }
    const nodeValueSource = asNodeValueSource(valueSource)
    if (to.missingRequired === undefined && isRequiredOptionality(nodeValueSource[impl].optionalType)) {
        to.missingRequired = nodeValueSource
        to.missingRequiredPath = element === undefined ? pathPrefix + pathEnd : pathPrefix + pathEnd + '[' + element + ']'
        to.missingRequiredValue = value
    }
}

/**
 * The object of the projection, or undefined when the rules leave it out. A required leaf without a value doesn't
 * reject here: the first one of an object the rules keep, its nested objects included, stays in its reading, and the
 * caller of the outermost object rejects with it (rejectMissingRequired), so an object the rules of an outer object
 * leave out rejects nothing
 */
function transformProjectedObject(
    data: QueryData,
    projectOptionalValuesAsNullable: boolean,
    errorPrefix: string,
    reading: ObjectReading,
    columns: QueryColumns,
    row: Row,
    output: ProjectionOutput,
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
    let missingRequired: NodeValueSource | undefined
    let missingRequiredPath: string | undefined
    let missingRequiredValue: unknown

    const props = reading.props
    const paths = reading.paths
    const firstColumns = reading.firstColumns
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
                const propKey = reading.keys[p]!
                if (propKey in row) {
                    value = row[propKey]
                } else {
                    value = row
                    const parts = reading.parts[p]!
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
            const arrayReading = reading.arrays[p]
            if (arrayReading !== undefined) {
                transformed = transformAggregatedArray(data, errorPrefix, propName, valueSource, arrayReading, value, index, true)
                if (arrayReading.missingRequired !== undefined) {
                    if (missingRequired === undefined) {
                        missingRequired = arrayReading.missingRequired
                        // The path of the array starts with errorPrefix; the ones the object keeps are from its own on
                        missingRequiredPath = arrayReading.missingRequiredPath?.substring(errorPrefix.length)
                        missingRequiredValue = arrayReading.missingRequiredValue
                    }
                    arrayReading.missingRequired = undefined
                }
            } else {
                transformed = valueReadFromDB(
                    data,
                    valueSource,
                    value,
                    output,
                    errorPrefix,
                    propName,
                    index,
                    resultColumns?.declaredResultColumn(propFirstColumn),
                    undefined,
                )
                if (
                    (transformed === null || transformed === undefined) &&
                    missingRequired === undefined &&
                    isRequiredOptionality(nodeValueSource[impl].optionalType)
                ) {
                    missingRequired = nodeValueSource
                    missingRequiredPath = propName
                    missingRequiredValue = transformed
                }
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
            const nestedReading = reading.nested[nestedIndex++]!
            transformed = transformProjectedObject(
                data,
                projectOptionalValuesAsNullable,
                errorPrefix,
                nestedReading,
                valueSource,
                row,
                output,
                index,
                resultColumns,
                propFirstColumn,
            )
            if (nestedReading.missingRequired !== undefined) {
                if (missingRequired === undefined) {
                    missingRequired = nestedReading.missingRequired
                    missingRequiredPath = nestedReading.missingRequiredPath
                    missingRequiredValue = nestedReading.missingRequiredValue
                }
                nestedReading.missingRequired = undefined
            }
        }
        if (transformed !== undefined && transformed !== null) {
            keepObject = true
            result[prop] = transformed
        } else if (projectOptionalValuesAsNullable) {
            result[prop] = null
        }
    }

    if (containsRequiredInOptionalObject) {
        if (!requiredInOptionalObjectHaveValue) {
            return undefined
        }
    } else if (reading.allFromSameLeftJoin && !originallyRequiredHaveValue) {
        return undefined
    }

    if (missingRequired !== undefined) {
        reading.missingRequired = missingRequired
        reading.missingRequiredPath = missingRequiredPath
        reading.missingRequiredValue = missingRequiredValue
    }

    if (!keepObject) {
        return undefined
    }

    return result
}

// How the rows of an execution are read: computed once, when its reading starts, from the projection as it is then
// (see README.md, "Reading the result")

/** The reading of the root object of a row, or of an element of an aggregated array of mode ResultObject */
interface RootReading {
    /** The reading of each property that is a nested object, in the order of the properties */
    readonly nested: ObjectReading[]
    /**
     * The reading of each property that is a value source, in the order of the properties: undefined (or past its end)
     * but for an aggregated array
     */
    readonly arrays: (ArrayReading | undefined)[]
}

/**
 * The first required leaf without a value read in an object the rules keep (or in an aggregated array of a value of an
 * object), until its caller takes it: the path is from the errorPrefix of that caller on
 */
interface MissingRequired {
    missingRequired: NodeValueSource | undefined
    missingRequiredPath: string | undefined
    missingRequiredValue: unknown
}

/** The reading of a nested object of the projection, or of an element of an aggregated array of objects */
interface ObjectReading extends MissingRequired {
    readonly props: string[]
    readonly paths: string[]
    readonly keys: string[]
    readonly parts: string[][]
    /** The index of the first column of the result of each property, from the first one of the object */
    readonly firstColumns: number[]
    /** The reading of each property that is a nested object, in the order of props */
    readonly nested: ObjectReading[]
    /** The reading of each property that is an aggregated array, by the index of the property; undefined for the others */
    readonly arrays: (ArrayReading | undefined)[]
    /** The number of columns of the result of the object, its nested objects included */
    readonly columnCount: number
    readonly allFromSameLeftJoin: boolean
}

/** The reading of the elements of an aggregated array: only one of the three is given, or none for values */
interface ArrayReading extends MissingRequired {
    /** Each element is an aggregated array */
    readonly element: ArrayReading | undefined
    /** Each element is an object read as a root (mode ResultObject) */
    readonly root: RootReading | undefined
    /** Each element is an object of the projection */
    readonly object: ObjectReading | undefined
}

/** The reading of a root without nested objects nor aggregated arrays, the most frequent: one for all */
const flatRootReading: RootReading = { nested: [], arrays: [] }

function rootReadingOf(columns: QueryColumns, sqlBuilder: SqlBuilder): RootReading {
    let nested: ObjectReading[] | undefined
    let arrays: (ArrayReading | undefined)[] | undefined
    let valueIndex = 0
    for (const prop in columns) {
        const valueSource = columns[prop]!
        if (isUsableValueSource(valueSource)) {
            const arrayReading = arrayReadingOf(valueSource, sqlBuilder)
            if (arrayReading !== undefined) {
                if (arrays === undefined) {
                    arrays = new Array<ArrayReading | undefined>(valueIndex)
                }
                arrays[valueIndex] = arrayReading
            }
            valueIndex++
        } else if (isUsableValue(valueSource, columns)) {
            if (nested === undefined) {
                nested = []
            }
            nested.push(objectReadingOf(valueSource, prop + '.', sqlBuilder))
        }
    }
    if (nested === undefined && arrays === undefined) {
        return flatRootReading
    }
    return { nested: nested ?? flatRootReading.nested, arrays: arrays ?? flatRootReading.arrays }
}

/** The reading of the elements of a value source that is an aggregated array; undefined for any other value */
function arrayReadingOf(valueSource: AnyValueSource, sqlBuilder: SqlBuilder): ArrayReading | undefined {
    const aggregatedArray = asNodeValueSource(valueSource)[impl].aggregatedArray
    const columns = aggregatedArray?.columns
    if (!columns) {
        return undefined
    }
    if (isValueSource(columns)) {
        return arrayReading(arrayReadingOf(columns, sqlBuilder), undefined, undefined)
    }
    if (aggregatedArray.mode === 'ResultObject') {
        return arrayReading(undefined, rootReadingOf(columns, sqlBuilder), undefined)
    }
    return arrayReading(undefined, undefined, objectReadingOf(columns, '', sqlBuilder))
}

function arrayReading(element: ArrayReading | undefined, root: RootReading | undefined, object: ObjectReading | undefined): ArrayReading {
    return { element, root, object, missingRequired: undefined, missingRequiredPath: undefined, missingRequiredValue: undefined }
}

function objectReadingOf(columns: QueryColumns, pathPrefix: string, sqlBuilder: SqlBuilder): ObjectReading {
    const props: string[] = []
    const paths: string[] = []
    const keys: string[] = []
    const parts: string[][] = []
    const firstColumns: number[] = []
    const nested: ObjectReading[] = []
    const arrays: (ArrayReading | undefined)[] = []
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
            arrays.push(undefined)
            const nestedReading = objectReadingOf(valueSource, nestedPrefix, sqlBuilder)
            nested.push(nestedReading)
            columnCount += nestedReading.columnCount
            continue
        }
        columnCount++
        paths.push(propName)
        keys.push(sqlBuilder.resultColumnKey(propName))
        parts.push(propName.split('.'))
        arrays.push(arrayReadingOf(valueSource, sqlBuilder))
    }

    return {
        props,
        paths,
        keys,
        parts,
        firstColumns,
        nested,
        arrays,
        columnCount,
        allFromSameLeftJoin: allValuesFromSameLeftJoin(sqlBuilder.discoveryOfOrigins, columns),
        missingRequired: undefined,
        missingRequiredPath: undefined,
        missingRequiredValue: undefined,
    }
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
