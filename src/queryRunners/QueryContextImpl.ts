import type { QueryContext, QueryParamContext } from './QueryContext.js'
import type { QueryExecutionSource } from '../errors/TsSqlError.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import type { ConnectionConfiguration, FunctionExecutingQueryInformation, QueryResultColumn } from './QueryRunner.js'

const queryContextKey: unique symbol = Symbol('ts-sql-query.queryContextKey')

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

    constructor() {
        this.executionName = undefined
        this.executionMetadata = undefined
        this.executionSource = undefined
        this.isSelectPageCount = false
        this.resultColumns = undefined
        this.connectionConfiguration = undefined
        this.params = []
        this.containsInsertReturningClause = undefined
        this.containsMutationReturningClause = undefined
        this.forcedAffectedRowCount = undefined
        this.metadata = undefined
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
    getParam(index: number): QueryParamContextImpl | undefined {
        return this.params[index]
    }
    /**
     * Gives the context of the query built, with these params, to the copy of the params of one execution of the query
     * (paramsForExecution): what the construction of the query wrote, the same; what each execution sets, its own
     */
    copyBuiltTo(context: QueryContextImpl): void {
        context.containsInsertReturningClause = this.containsInsertReturningClause
        context.containsMutationReturningClause = this.containsMutationReturningClause
        context.forcedAffectedRowCount = this.forcedAffectedRowCount
        context.metadata = this.metadata
        for (let i = 0, length = this.params.length; i < length; i++) {
            context.params[i] = this.params[i]
        }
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

export const emptyQueryContext: QueryContext = new QueryContextImpl()

export function existingQueryContextOf(params: readonly unknown[] | null | undefined): QueryContextImpl | undefined {
    return params ? (params as { [queryContextKey]?: QueryContextImpl })[queryContextKey] : undefined
}

export function queryContextOf(params: any[]): QueryContextImpl {
    let result = existingQueryContextOf(params)
    if (!result) {
        result = new QueryContextImpl()
        Object.defineProperty(params, queryContextKey, { value: result, writable: false, enumerable: false, configurable: true })
    }
    return result
}

/**
 * Params without values that keep what is hidden under a symbol on the ones given (the context of the query, and what a
 * wrapper of the user put there): the commit and the rollback of a transaction run with `executeInTransaction` have no
 * params of their own, as when the user commits by hand, and keep what rides on the params of its begin
 */
export function noParamsWithTheHiddenPropertiesOf(params: any[]): [] {
    const result: [] = []
    const keys = Object.getOwnPropertySymbols(params)
    for (let i = 0, length = keys.length; i < length; i++) {
        const key = keys[i]!
        Object.defineProperty(result, key, Object.getOwnPropertyDescriptor(params, key)!)
    }
    return result
}

export function queryParamContextOf(params: any[], index: number): QueryParamContextImpl {
    return queryContextOf(params).paramAt(index)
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

export function existingParamContextOf(params: any[] | null | undefined, index: number): QueryParamContextImpl | undefined {
    return existingQueryContextOf(params)?.getParam(index)
}

/**
 * A copy of the params of a query for one of its executions, with a context of its own: a query can be executed again
 * before an execution ends, and each one must keep where it was executed
 */
export function paramsForExecution(params: any[]): any[] {
    const result = params.slice()
    const executionContext = queryContextOf(result)
    existingQueryContextOf(params)?.copyBuiltTo(executionContext)
    return result
}
