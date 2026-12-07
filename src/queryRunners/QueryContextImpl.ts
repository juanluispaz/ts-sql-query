import type { QueryContext, QueryParamContext } from './QueryContext.js'
import type { QueryExecutionSource } from '../errors/TsSqlError.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import type { ConnectionConfiguration, FunctionExecutingQueryInformation, QueryResultColumn } from './QueryRunner.js'

/** What the library knows of a parameter; what the library writes for its own query runners has a key of its own */
export class QueryParamContextImpl implements QueryParamContext {
    originalType: DataTypeClass | undefined
    requestedType: DataTypeClass | undefined
    forceTypeCast: boolean | undefined
    isValueForColumn: boolean
    originalSqlDataType: SqlDataType | undefined
    requestedSqlDataType: SqlDataType | undefined
    private metadata: Map<symbol, unknown> | undefined

    constructor() {
        this.originalType = undefined
        this.requestedType = undefined
        this.forceTypeCast = undefined
        this.isValueForColumn = false
        this.originalSqlDataType = undefined
        this.requestedSqlDataType = undefined
        this.metadata = undefined
    }

    /** Sets the original type of the parameter, which is also the one requested until a type adapter requests another */
    setOriginalType(type: DataTypeClass): void {
        this.originalType = type
        this.requestedType = type
    }
    /** Sets the original SQL data type of the parameter, which is also the one requested until an adapter requests another */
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

/**
 * The context of a query: what its query runner reads (QueryContext), and what the library writes for its own query
 * runners (the fields below it)
 */
export class QueryContextImpl implements QueryContext {
    executionName: string | undefined
    executionMetadata: unknown
    executionSource: QueryExecutionSource | undefined
    isSelectPageCount: boolean
    resultColumns: readonly QueryResultColumn[] | undefined
    connectionConfiguration: ConnectionConfiguration | undefined
    private readonly params: (QueryParamContextImpl | undefined)[]

    /** The query has an insert with a returning clause (the SQL builder writes it, the query runner reads it) */
    containsInsertReturningClause: boolean | undefined
    /** The query has an insert, update or delete with a returning clause, or false when it has none */
    containsMutationReturningClause: boolean | undefined
    /** The number of affected rows the query runner gives, whatever the database says */
    forcedAffectedRowCount: number | undefined

    /** What the type adapters kept of the query, under a symbol of their own */
    private metadata: Map<symbol, unknown> | undefined

    /**
     * An empty context; with the context of the construction of a query, the context of one of its executions: what the
     * construction wrote is shared (the contexts of its params, the metadata of the type adapters), what each execution
     * sets is its own. A query can be executed again before an execution ends, and each one keeps where it was executed
     */
    constructor(built?: QueryContextImpl) {
        this.executionName = undefined
        this.executionMetadata = undefined
        this.executionSource = undefined
        this.isSelectPageCount = false
        this.resultColumns = undefined
        this.connectionConfiguration = undefined
        this.params = built ? built.params : []
        this.containsInsertReturningClause = built?.containsInsertReturningClause
        this.containsMutationReturningClause = built?.containsMutationReturningClause
        this.forcedAffectedRowCount = built?.forcedAffectedRowCount
        this.metadata = built?.metadata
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
    getResultColumn(name: string): QueryResultColumn | undefined {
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
    /** Adds a column at the end of the columns of the result (SQL written by hand, through addResultColumn) */
    addResultColumn(column: QueryResultColumn): void {
        const resultColumns = this.resultColumns
        this.resultColumns = resultColumns ? resultColumns.concat(column) : [column]
    }
    getParam(index: number): QueryParamContextImpl | undefined {
        return this.params[index]
    }
    paramAt(index: number): QueryParamContextImpl {
        let result = this.params[index]
        if (!result) {
            result = new QueryParamContextImpl()
            this.params[index] = result
        }
        return result
    }
}

/**
 * The context of the library behind a context a query runner received, to read what the library writes only for its
 * own query runners, or to write the type of a parameter added by hand; undefined for a context the user implemented
 */
export function libraryQueryContextOf(context: QueryContext): QueryContextImpl | undefined {
    return context instanceof QueryContextImpl ? context : undefined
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
