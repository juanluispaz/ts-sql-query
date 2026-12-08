import type { QueryContext, QueryParam } from './QueryContext.js'
import type { QueryExecutionSource } from '../errors/TsSqlError.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import type { ConnectionConfiguration, FunctionExecutingQueryInformation, QueryResultColumn } from './QueryRunner.js'
import type { madeByTheLibrary } from '../vocabulary/marks.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { valueForMessage } from '../errors/valueForMessage.js'

/**
 * The types of a value a type adapter converts: of a parameter, which the query runner reads, or the own state of the
 * context of the type adapters
 */
export class QueryValueImpl {
    originalType: DataTypeClass | undefined
    requestedType: DataTypeClass | undefined
    originalSqlDataType: SqlDataType | undefined
    requestedSqlDataType: SqlDataType | undefined
    /** What the type adapters kept of the value, under a symbol of their own */
    private metadata: Map<symbol, unknown> | undefined

    constructor() {
        this.originalType = undefined
        this.requestedType = undefined
        this.originalSqlDataType = undefined
        this.requestedSqlDataType = undefined
        this.metadata = undefined
    }

    /** Sets the original type of the value, which is also the one requested until a type adapter requests another */
    setOriginalType(type: DataTypeClass): void {
        this.originalType = type
        this.requestedType = type
    }
    /** Sets the original SQL data type of the value, which is also the one requested until an adapter requests another */
    setOriginalSqlDataType(sqlDataType: SqlDataType | undefined): void {
        this.originalSqlDataType = sqlDataType
        this.requestedSqlDataType = sqlDataType
    }
    getMetadata(key: symbol): unknown {
        return this.metadata?.get(key)
    }
    setMetadata(key: symbol, value: unknown): void {
        let metadata = this.metadata
        if (!metadata) {
            metadata = new Map()
            this.metadata = metadata
        }
        metadata.set(key, value)
    }
}

/** What the library knows of a parameter; what the library writes for its own query runners has a key of its own */
export class QueryParamImpl extends QueryValueImpl implements QueryParam {
    declare readonly [madeByTheLibrary]: true
    forceTypeCast: boolean | undefined
    isValueForColumn: boolean

    constructor() {
        super()
        this.forceTypeCast = undefined
        this.isValueForColumn = false
    }
}

/**
 * A column of the result of a query: what the library knows of it before it gives it to addResultColumn (its path, its
 * types, what the type adapter of its value kept of it), and its name, the key in the row, which addResultColumn gives
 * it
 */
export class QueryResultColumnImpl implements QueryResultColumn {
    declare readonly [madeByTheLibrary]: true
    name: string
    path: string
    originalType: DataTypeClass
    requestedType: DataTypeClass
    originalSqlDataType: SqlDataType | undefined
    requestedSqlDataType: SqlDataType | undefined
    // Not enumerable, so a copy or a log of a column (`{ ...column }`) shows only what the user reads of it; defined
    // the first time an adapter keeps something: in the constructor it made build.select-simple 5 to 8 % slower
    declare private readonly metadata: Map<symbol, unknown> | undefined

    constructor(path: string, originalType: DataTypeClass) {
        this.name = ''
        this.path = path
        this.originalType = originalType
        this.requestedType = originalType
        this.originalSqlDataType = undefined
        this.requestedSqlDataType = undefined
    }

    /** Sets the SQL data types of the column */
    setSqlDataTypes(originalSqlDataType: SqlDataType | undefined, requestedSqlDataType: SqlDataType | undefined): void {
        this.originalSqlDataType = originalSqlDataType
        this.requestedSqlDataType = requestedSqlDataType
    }
    getMetadata(key: symbol): unknown {
        return this.metadata?.get(key)
    }
    setMetadata(key: symbol, value: unknown): void {
        let metadata = this.metadata
        if (!metadata) {
            metadata = new Map()
            Object.defineProperty(this, 'metadata', { value: metadata })
        }
        metadata.set(key, value)
    }
}

/**
 * What writes the alias of a column of the result as the library writes it in a query it builds: the SQL builder of the
 * connection, for the queries it builds and the contexts of SQL written by hand that the connection creates
 */
export interface ResultColumnAliasWriter {
    resultColumnAlias(name: string): string
}

/**
 * The context of a query: what its query runner reads (QueryContext), and what the library writes for its own query
 * runners (the fields below it)
 */
export class QueryContextImpl implements QueryContext {
    declare readonly [madeByTheLibrary]: true
    executionName: string | undefined
    executionMetadata: unknown
    executionSource: QueryExecutionSource | undefined
    isSelectPageCount: boolean
    resultColumns: readonly QueryResultColumnImpl[] | undefined
    connectionConfiguration: ConnectionConfiguration
    private readonly params: (QueryParamImpl | undefined)[]

    /** The query has an insert with a returning clause (the SQL builder writes it, the query runner reads it) */
    containsInsertReturningClause: boolean | undefined
    /** The query has an insert, update or delete with a returning clause, or false when it has none */
    containsMutationReturningClause: boolean | undefined
    /** The number of affected rows the query runner gives, whatever the database says */
    forcedAffectedRowCount: number | undefined

    /** What the type adapters kept of the query, under a symbol of their own */
    private metadata: Map<symbol, unknown> | undefined
    /** The columns of the result this context declares, the array of resultColumns; undefined until the first one */
    private declaredColumns: QueryResultColumnImpl[] | undefined
    /** How many of declaredColumns addResultColumn gave a name */
    private namedColumns: number
    /** The SQL builder that writes the alias of a column of the result, when the library knows the connection */
    resultColumnAliasWriter: ResultColumnAliasWriter | undefined

    /**
     * An empty context; with the context of the construction of a query, the context of one of its executions: what the
     * construction wrote is shared (the contexts of its params, the metadata of the type adapters), what each execution
     * sets is its own. A query can be executed again before an execution ends, and each one keeps where it was executed
     */
    constructor(connectionConfiguration: ConnectionConfiguration, built?: QueryContextImpl) {
        this.executionName = undefined
        this.executionMetadata = undefined
        this.executionSource = undefined
        this.isSelectPageCount = false
        this.resultColumns = built?.resultColumns
        this.connectionConfiguration = connectionConfiguration
        this.params = built ? built.params : []
        this.containsInsertReturningClause = built?.containsInsertReturningClause
        this.containsMutationReturningClause = built?.containsMutationReturningClause
        this.forcedAffectedRowCount = built?.forcedAffectedRowCount
        this.metadata = built?.metadata
        this.declaredColumns = undefined
        this.namedColumns = 0
        this.resultColumnAliasWriter = undefined
    }

    getMetadata(key: symbol): unknown {
        return this.metadata?.get(key)
    }
    setMetadata(key: symbol, value: unknown): void {
        let metadata = this.metadata
        if (!metadata) {
            metadata = new Map()
            this.metadata = metadata
        }
        metadata.set(key, value)
    }
    get executionStack(): string | undefined {
        return this.executionSource?.stack
    }
    get functionExecutingQuery(): FunctionExecutingQueryInformation | undefined {
        return functionExecutingQueryOf(this.executionStack)
    }
    getResultColumn(name: string): QueryResultColumnImpl | undefined {
        const resultColumns = this.resultColumns
        if (resultColumns) {
            for (let i = 0, length = resultColumns.length; i < length; i++) {
                const column = resultColumns[i]!
                if (column.name === name) {
                    return column
                }
            }
        }
        return undefined
    }
    /**
     * Starts the columns of the result of a query the library builds: none until it declares them, each with
     * resultColumnAt and then addResultColumn of the query runner
     */
    startResultColumns(): readonly QueryResultColumnImpl[] {
        const columns: QueryResultColumnImpl[] = []
        this.declaredColumns = columns
        this.resultColumns = columns
        this.namedColumns = 0
        return columns
    }
    /**
     * The column of the result at that index, created with its path and its original type when the library declares it,
     * before it gives it to addResultColumn, as paramAt before addParam
     */
    resultColumnAt(index: number, path: string, originalType: DataTypeClass): QueryResultColumnImpl {
        let columns = this.declaredColumns
        if (!columns) {
            columns = []
            this.declaredColumns = columns
            this.resultColumns = columns
            this.namedColumns = 0
        }
        let result = columns[index]
        if (!result) {
            result = new QueryResultColumnImpl(path, originalType)
            columns[index] = result
        }
        return result
    }
    /** The column of the result at that index that the library declared, or undefined */
    declaredResultColumn(index: number): QueryResultColumnImpl | undefined {
        return this.declaredColumns?.[index]
    }
    /**
     * Gives its name to the next column of the result (addResultColumn of a query runner): the one the library declared
     * before, or, for SQL written by hand, a new one with the type given as its original and requested type and the
     * name as its path; nothing for one of SQL written by hand without a type
     */
    addResultColumn(name: string, type: DataTypeClass | undefined): void {
        let columns = this.declaredColumns
        const index = this.namedColumns
        let column = columns?.[index]
        if (!column) {
            if (type === undefined) {
                return
            }
            if (!columns) {
                // The columns of a context that has some it doesn't own (an execution of a query of the library) go on its own array
                const existing = this.resultColumns
                columns = existing ? existing.slice() : []
                this.declaredColumns = columns
                this.resultColumns = columns
            }
            column = new QueryResultColumnImpl(name, type)
            columns.push(column)
            this.namedColumns = columns.length
        } else {
            this.namedColumns = index + 1
        }
        column.name = name
    }
    getParam(index: number): QueryParamImpl | undefined {
        return this.params[index]
    }
    paramAt(index: number): QueryParamImpl {
        let result = this.params[index]
        if (!result) {
            result = new QueryParamImpl()
            this.params[index] = result
        }
        return result
    }
}

/**
 * The context of the library behind a context a query runner received, to read what the library writes only for its
 * own query runners, or to write the type of a parameter added by hand. Only the library makes a context: anything
 * else (from JavaScript, or through a cast) is rejected
 */
export function libraryQueryContextOf(context: QueryContext): QueryContextImpl {
    if (!(context instanceof QueryContextImpl)) {
        throw contextNotOfTheLibrary(context, 'queryContext')
    }
    return context
}

/** The error of a context the library didn't make, where it receives one of its own */
export function contextNotOfTheLibrary(context: unknown, typeName: string): TsSqlProcessingError {
    return new TsSqlProcessingError(
        { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: context, typeName },
        'Invalid context, which only the library makes: ' + valueForMessage(context),
    )
}

/** In a stack, the function and the place of the first frame below the library (the third line) */
const lineRegex = /^.+?\n.+?\n\s+?at(?: async)? (.+?)(?: (?:\((.+?)\)))?$/m
/** The file, line and position of a place of a frame of a stack */
const fileRegex = /^(.+?)(?::(\d+?)(?::(\d+?))?)?$/

/** The function, file, line and position of the first frame of the stack below the library, or undefined */
function functionExecutingQueryOf(stack: string | undefined): FunctionExecutingQueryInformation | undefined {
    if (!stack) {
        return undefined
    }
    const lineMatch = stack.match(lineRegex)
    if (!lineMatch) {
        return undefined
    }
    let functionName = lineMatch[1]
    if (!functionName) {
        return undefined
    }
    let file = lineMatch[2]
    if (!file) {
        file = functionName
        functionName = undefined
    }
    if (functionName === '<anonymous>') {
        functionName = undefined
    }
    if (file === '<anonymous>') {
        return undefined
    }
    const fileMatch = file.match(fileRegex)
    if (!fileMatch) {
        return { functionName }
    }
    return {
        functionName,
        fileName: fileMatch[1],
        lineNumber: fileMatch[2],
        positionNumber: fileMatch[3],
    }
}
