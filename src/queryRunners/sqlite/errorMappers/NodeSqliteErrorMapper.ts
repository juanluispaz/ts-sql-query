import type { TsSqlDatabaseErrorCode, TsSqlDatabaseErrorNumber, TsSqlErrorReason } from '../../../errors/TsSqlErrorReason.js'
import { getSqliteEngineErrorReason, getSqliteErrorCodeName } from './SqliteErrorMapper.js'
import { isObjectLike } from '../../../objects/plainObjects.js'

/**
 * An error raised through `node:sqlite`: an `Error` that may carry the Node error `code`, and the SQLite result code
 * (`errcode`) and its text (`errstr`).
 */
type NodeSqliteError = Error & {
    code?: string | undefined
    errcode?: number | undefined
    errstr?: string | undefined
}
/**
 * An error of `node:sqlite` that carries the SQLite result code of the engine: an `ERR_SQLITE_` code with a numeric
 * `errcode`.
 */
type NodeSqliteEngineError = NodeSqliteError & {
    code: string
    errcode: number
}

/**
 * Gives the `TsSqlErrorReason` of an error raised through `node:sqlite`; `UNKNOWN` when it isn't an error of that
 * driver.
 */
export function getNodeSqliteErrorReason(error: unknown): TsSqlErrorReason {
    if (!isNodeSqliteError(error)) {
        return { reason: 'UNKNOWN' }
    }
    return getNodeSqliteDriverOrEngineErrorReason(error)
}

/**
 * Tells whether the error comes from `node:sqlite`: an `Error` with an `ERR_SQLITE_` code, or whose code and message
 * are ones the driver raises.
 */
export function isNodeSqliteError(error: unknown): error is NodeSqliteError {
    if (!(error instanceof Error)) {
        return false
    }
    if (isNodeSqliteEngineError(error)) {
        return true
    }
    if (isNodeSqliteCodedError(error)) {
        return true
    }
    return !!getNodeSqliteDriverErrorReason(error)
}

/**
 * Gives the reason of an error of `node:sqlite`: the engine's when it carries a SQLite result code, otherwise the one
 * of the driver's code and message, or `SQL_UNKNOWN` with the error code when they aren't known.
 */
function getNodeSqliteDriverOrEngineErrorReason(error: NodeSqliteError): TsSqlErrorReason {
    if (isNodeSqliteEngineError(error)) {
        return getNodeSqliteEngineErrorReason(error)
    }
    const driverReason = getNodeSqliteDriverErrorReason(error)
    if (driverReason) {
        return driverReason
    }
    const databaseErrorMessage = error.message || undefined
    return {
        reason: 'SQL_UNKNOWN',
        databaseErrorCode: getNodeSqliteDatabaseErrorCode(error),
        databaseErrorMessage,
    }
}

/**
 * Gives the reason of an error that carries the SQLite result code, mapping the name of the code, its number and the
 * message with `getSqliteEngineErrorReason`.
 */
function getNodeSqliteEngineErrorReason(error: NodeSqliteEngineError): TsSqlErrorReason {
    const sqliteCode = getNodeSqliteSqliteErrorCode(error)
    return getSqliteEngineErrorReason({
        code: sqliteCode,
        databaseErrorCode: sqliteCode || getNodeSqliteDatabaseErrorCode(error),
        databaseErrorNumber: getNodeSqliteDatabaseErrorNumber(error),
        message: error.message,
    })
}

/**
 * Gives the reason of an error `node:sqlite` raises itself, recognised by its Node error code and its message (closed
 * database, finalized statement, parameters, values out of range, configuration, misuse of the API, extensions,
 * memory); `undefined` when they aren't one of them. An integer too large for a JavaScript number gives
 * `PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE`.
 */
function getNodeSqliteDriverErrorReason(error: NodeSqliteError): TsSqlErrorReason | undefined {
    const message = error.message || ''
    const normalizedMessage = normalizeMessage(message)
    const upper = normalizedMessage.toUpperCase()
    const code = error.code
    const databaseErrorCode = getNodeSqliteDatabaseErrorCode(error)
    const databaseErrorMessage = message || undefined

    if (!normalizedMessage) {
        if (code === 'ERR_MEMORY_ALLOCATION_FAILED') {
            return { reason: 'SQL_RESOURCE_LIMIT_REACHED', resourceType: 'memory', databaseErrorCode }
        }
        return undefined
    }

    if (code === 'ERR_INVALID_STATE') {
        if (upper.includes('DATABASE IS NOT OPEN')) {
            return { reason: 'SQL_CONNECTION_ERROR', errorType: 'connection lost', databaseErrorCode, databaseErrorMessage }
        }
        if (upper.includes('STATEMENT HAS BEEN FINALIZED')) {
            return {
                reason: 'SQL_OBJECT_STATE_ERROR',
                objectType: 'prepared statement',
                objectStateErrorType: 'invalid state',
                databaseErrorCode,
                databaseErrorMessage,
            }
        }
        if (upper.includes('ITERATOR WAS INVALIDATED')) {
            return { reason: 'SQL_OBJECT_STATE_ERROR', objectType: 'cursor', objectStateErrorType: 'invalid state', databaseErrorCode, databaseErrorMessage }
        }
        if (upper.includes('DATABASE IS ALREADY OPEN')) {
            return { reason: 'SQL_OBJECT_STATE_ERROR', objectType: 'database', objectStateErrorType: 'invalid state', databaseErrorCode, databaseErrorMessage }
        }
        if (upper.includes('SESSION IS NOT OPEN')) {
            return { reason: 'SQL_INTERNAL_ERROR', errorType: 'api misuse', databaseErrorCode, databaseErrorMessage }
        }
        if (upper.startsWith('UNKNOWN NAMED PARAMETER ')) {
            return {
                reason: 'SQL_INVALID_PARAMETER',
                parameterErrorType: 'invalid name',
                parameterName: extractSingleQuotedName(message),
                databaseErrorCode,
                databaseErrorMessage,
            }
        }
        if (upper.startsWith('CANNOT CREATE BARE NAMED PARAMETER ')) {
            return {
                reason: 'SQL_AMBIGUOUS_IDENTIFIER',
                identifier: extractSingleQuotedName(message),
                identifierType: 'parameter',
                identifierErrorType: 'ambiguous',
                databaseErrorCode,
                databaseErrorMessage,
            }
        }
        if (upper.includes('CANNOT GET NAME OF COLUMN')) {
            return { reason: 'SQL_INTERNAL_ERROR', errorType: 'engine internal', databaseErrorCode, databaseErrorMessage }
        }
        if (upper.includes('EXTENSION LOADING IS NOT ALLOWED') || upper.includes('CANNOT ENABLE EXTENSION LOADING')) {
            return { reason: 'SQL_CONFIGURATION_ERROR', configurationErrorType: 'runtime parameter', databaseErrorCode, databaseErrorMessage }
        }
    }

    if (code === 'ERR_INVALID_ARG_TYPE' && /^Provided value cannot be bound to SQLite parameter \d+\.$/.test(normalizedMessage)) {
        return {
            reason: 'SQL_INVALID_PARAMETER',
            parameterErrorType: 'invalid type',
            parameterIndex: extractParameterIndex(message),
            databaseErrorCode,
            databaseErrorMessage,
        }
    }
    if (code === 'ERR_INVALID_ARG_VALUE' && upper === 'BIGINT VALUE IS TOO LARGE TO BIND.') {
        return { reason: 'SQL_INVALID_VALUE', errorType: 'out of range', databaseErrorCode, databaseErrorMessage }
    }
    if (code === 'ERR_OUT_OF_RANGE') {
        if (isNodeSqliteConfigurationMessage(normalizedMessage)) {
            return { reason: 'SQL_CONFIGURATION_ERROR', configurationErrorType: 'runtime parameter', databaseErrorCode, databaseErrorMessage }
        }
        if (upper.includes('TOO LARGE TO BE REPRESENTED AS A JAVASCRIPT NUMBER')) {
            // node:sqlite's default reader (readBigInts off) refuses to hand back an integer
            // beyond the safe range rather than rounding it — the same precision loss the value
            // marshaller detects on drivers that round, reported with the same reason so a read
            // past 2^53 surfaces uniformly across every connector. typeName is unknown at this
            // layer (the failing column type never reached the marshaller).
            return { reason: 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE', value: extractOutOfRangeValue(message), typeName: '' }
        }
        if (upper.includes('OUT OF RANGE')) {
            return { reason: 'SQL_INVALID_VALUE', errorType: 'out of range', databaseErrorCode, databaseErrorMessage }
        }
    }
    if ((code === 'ERR_INVALID_ARG_TYPE' || code === 'ERR_INVALID_ARG_VALUE') && isNodeSqliteConfigurationMessage(normalizedMessage)) {
        return { reason: 'SQL_CONFIGURATION_ERROR', configurationErrorType: 'runtime parameter', databaseErrorCode, databaseErrorMessage }
    }
    if (code === 'ERR_INVALID_URL_SCHEME') {
        return { reason: 'SQL_CONNECTION_ERROR', errorType: 'invalid connection configuration', databaseErrorCode, databaseErrorMessage }
    }
    if (code === 'ERR_INVALID_ARG_TYPE' && isNodeSqliteInvalidConnectionMessage(normalizedMessage)) {
        return { reason: 'SQL_CONNECTION_ERROR', errorType: 'invalid connection configuration', databaseErrorCode, databaseErrorMessage }
    }
    if ((code === 'ERR_INVALID_ARG_TYPE' || code === 'ERR_INVALID_ARG_VALUE') && isNodeSqliteApiMisuseMessage(normalizedMessage)) {
        return { reason: 'SQL_INTERNAL_ERROR', errorType: 'api misuse', databaseErrorCode, databaseErrorMessage }
    }
    if (
        (code === 'ERR_CONSTRUCT_CALL_REQUIRED' && upper === 'CANNOT CALL CONSTRUCTOR WITHOUT `NEW`') ||
        (code === 'ERR_ILLEGAL_CONSTRUCTOR' && upper === 'ILLEGAL CONSTRUCTOR')
    ) {
        return { reason: 'SQL_INTERNAL_ERROR', errorType: 'api misuse', databaseErrorCode, databaseErrorMessage }
    }
    if (code === 'ERR_SQLITE_ERROR') {
        if (upper === 'EXPANDED SQL TEXT WOULD EXCEED CONFIGURED LIMITS') {
            return { reason: 'SQL_RESOURCE_LIMIT_REACHED', resourceType: 'statement length', databaseErrorCode, databaseErrorMessage }
        }
        if (upper === 'FAILED TO CREATE SQLTAGSTORE' || upper === 'FAILED TO CREATE STATEMENTSYNC') {
            return { reason: 'SQL_INTERNAL_ERROR', errorType: 'engine internal', databaseErrorCode, databaseErrorMessage }
        }
    }
    if (code === 'ERR_LOAD_SQLITE_EXTENSION') {
        if (upper.includes('PERMISSION MODEL IS ENABLED')) {
            return { reason: 'SQL_PERMISSION_DENIED', databaseErrorCode, databaseErrorMessage }
        }
        if (upper.includes('SQLITE_OMIT_LOAD_EXTENSION')) {
            // this SQLite build can't load extensions at all
            return { reason: 'SQL_FEATURE_NOT_SUPPORTED', databaseErrorCode, databaseErrorMessage }
        }
        return { reason: 'SQL_EXTERNAL_DATA_SOURCE_ERROR', databaseErrorCode, databaseErrorMessage }
    }
    if (code === 'ERR_MEMORY_ALLOCATION_FAILED') {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', resourceType: 'memory', databaseErrorCode, databaseErrorMessage }
    }
    if (upper === 'AUTHORIZER CALLBACK MUST RETURN AN INTEGER AUTHORIZATION CODE' || upper === 'AUTHORIZER CALLBACK RETURNED A INVALID AUTHORIZATION CODE') {
        return { reason: 'SQL_INTERNAL_ERROR', errorType: 'api misuse', databaseErrorCode, databaseErrorMessage }
    }

    return undefined
}

/**
 * Tells whether the error carries the SQLite result code of the engine: a numeric `errcode` and an `ERR_SQLITE_` code.
 */
function isNodeSqliteEngineError(error: unknown): error is NodeSqliteEngineError {
    return (
        isObjectLike(error) &&
        'errcode' in error &&
        typeof error.errcode === 'number' &&
        'code' in error &&
        typeof error.code === 'string' &&
        error.code.startsWith('ERR_SQLITE_')
    )
}

/** Tells whether the error has an `ERR_SQLITE_` code, with or without a SQLite result code. */
function isNodeSqliteCodedError(error: NodeSqliteError): boolean {
    return typeof error.code === 'string' && error.code.startsWith('ERR_SQLITE_')
}

/**
 * Gives the name of the SQLite result code (`SQLITE_...`) of the error's `errcode`, or `undefined` when it has none.
 */
function getNodeSqliteSqliteErrorCode(error: NodeSqliteError): string | undefined {
    return typeof error.errcode === 'number' ? getSqliteErrorCodeName(error.errcode) : undefined
}

/**
 * Gives the code reported as `databaseErrorCode`: the name of the SQLite result code, otherwise the Node error code.
 */
function getNodeSqliteDatabaseErrorCode(error: NodeSqliteError): TsSqlDatabaseErrorCode | undefined {
    return getNodeSqliteSqliteErrorCode(error) || error.code
}

/** Gives the SQLite result code number of the error (its `errcode`), or `undefined` when it has none. */
function getNodeSqliteDatabaseErrorNumber(error: NodeSqliteError): TsSqlDatabaseErrorNumber | undefined {
    return typeof error.errcode === 'number' ? error.errcode : undefined
}

/** Collapses each run of white space of the message into one space and trims it. */
function normalizeMessage(message: string): string {
    return message.replace(/\s+/g, ' ').trim()
}

/**
 * Tells whether the message is one `node:sqlite` raises for an invalid limit or an invalid option of the database or of
 * one of its methods.
 */
function isNodeSqliteConfigurationMessage(message: string): boolean {
    return (
        message === 'Limit value must be a non-negative integer or Infinity.' ||
        message === 'Limit value must be non-negative.' ||
        /^The "options(?:\.(?:open|readOnly|enableForeignKeyConstraints|enableDoubleQuotedStringLiterals|allowExtension|timeout|readBigInts|returnArrays|allowBareNamedParameters|allowUnknownNamedParameters|defensive|limits(?:\.[^"]+)?|useBigIntArguments|varargs|deterministic|directOnly|inverse|table|db|dbName|start|step|rate|source|target|progress|onConflict|filter))?" argument must be (?:a |an )?.+\.$/.test(
            message,
        )
    )
}

/** Tells whether the message is the one `node:sqlite` raises for an invalid path of the database. */
function isNodeSqliteInvalidConnectionMessage(message: string): boolean {
    return message === 'The "path" argument must be a string, Uint8Array, or URL without null bytes.'
}

/**
 * Tells whether the message is one `node:sqlite` raises for an argument of a wrong data type or a method called on the
 * wrong object.
 */
function isNodeSqliteApiMisuseMessage(message: string): boolean {
    switch (message) {
        case 'The "path" argument must be a string.':
        case 'The "sql" argument must be a string.':
        case 'The "name" argument must be a string.':
        case 'The "function" argument must be a function.':
        case 'The "dbName" argument must be a string.':
        case 'The "buffer" argument must be a Uint8Array.':
        case 'The "buffer" argument must not be empty.':
        case 'The "sourceDb" argument must be an object.':
        case 'The "changeset" argument must be a Uint8Array.':
        case 'The "allow" argument must be a boolean.':
        case 'The "active" argument must be a boolean.':
        case 'The "callback" argument must be a function or null.':
        case 'The "allowBareNamedParameters" argument must be a boolean.':
        case 'The "enabled" argument must be a boolean.':
        case 'The "readBigInts" argument must be a boolean.':
        case 'The "returnArrays" argument must be a boolean.':
        case 'This method can only be called on SQLTagStore instances.':
        case 'First argument must be an array of strings (template literal).':
        case 'Template literal parts must be strings.':
            return true
    }
    return false
}

/** Gives the first text between single quotes in the message, or `undefined` when there is none. */
function extractSingleQuotedName(message: string): string | undefined {
    const match = /'([^']+)'/.exec(message)
    return match?.[1]
}

/** Gives the number that follows the word `parameter` in the message, or `undefined` when there is none. */
function extractParameterIndex(message: string): number | undefined {
    const match = /parameter\s+(\d+)/i.exec(message)
    if (!match?.[1]) {
        return undefined
    }
    const index = Number(match[1])
    return Number.isFinite(index) ? index : undefined
}

/** Gives the integer at the end of the message, after a colon, as text, or `undefined` when there is none. */
function extractOutOfRangeValue(message: string): string | undefined {
    // "Value is too large to be represented as a JavaScript number: 9007199254740993"
    // — kept as a string so the digits beyond 2^53 survive (a JS number would round them).
    const match = /:\s*(-?\d+)\s*$/.exec(message)
    return match?.[1]
}
