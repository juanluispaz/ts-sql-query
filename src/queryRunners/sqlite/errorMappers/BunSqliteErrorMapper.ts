import { propertyOf } from '../../../objects/plainObjects.js'
import type { TsSqlErrorReason } from '../../../errors/TsSqlErrorReason.js'
import { getSqliteEngineErrorReason, getSqliteErrorCodeNumber } from './SqliteErrorMapper.js'

/** An error of bun:sqlite (its `SQLiteError` class), with the SQLite result code */
interface BunSqliteError extends Error {
    readonly errno: number
    readonly code?: string | undefined
}

/**
 * Gives the `TsSqlErrorReason` of an error raised through `bun:sqlite`; `UNKNOWN` when it isn't an error of that
 * driver.
 */
export function getBunSqliteErrorReason(error: unknown): TsSqlErrorReason {
    if (isBunSqliteEngineError(error)) {
        return getBunSqliteEngineErrorReason(error)
    }
    if (isBunSqliteDriverError(error)) {
        return getBunSqliteDriverErrorReason(error)
    }
    return { reason: 'UNKNOWN' }
}

/**
 * Tells whether the error comes from `bun:sqlite`: a `SQLiteError`, or an `Error` whose message is one the driver
 * raises.
 */
export function isBunSqliteError(error: unknown): boolean {
    return isBunSqliteEngineError(error) || isBunSqliteDriverError(error)
}

/**
 * Gives the reason of a `SQLiteError`, mapping its SQLite result code, number and message with
 * `getSqliteEngineErrorReason`.
 */
function getBunSqliteEngineErrorReason(error: BunSqliteError): TsSqlErrorReason {
    return getSqliteEngineErrorReason({ code: error.code, databaseErrorNumber: getBunSqliteErrorNumber(error), message: error.message })
}

/**
 * Gives the SQLite result code number of the error: its `errno` when it is a positive number, otherwise the number of
 * its `code`.
 */
function getBunSqliteErrorNumber(error: BunSqliteError): number | undefined {
    const errno = 'errno' in error ? error.errno : undefined
    if (typeof errno === 'number' && errno > 0) {
        return errno
    }
    return getSqliteErrorCodeNumber(error.code)
}

/**
 * Gives the reason of an error `bun:sqlite` raises itself, or `SQL_UNKNOWN` with its message when the message isn't
 * known.
 */
function getBunSqliteDriverErrorReason(error: Error): TsSqlErrorReason {
    return getKnownBunSqliteDriverErrorReason(error) || { reason: 'SQL_UNKNOWN', databaseErrorMessage: error.message || undefined }
}

/**
 * Gives the reason of an error `bun:sqlite` raises itself, recognised by its message in upper case (configuration,
 * closed database, locked database, misuse of the API, parameters, values out of range, memory); `undefined` when the
 * message isn't one of them. The messages about the parameters are mapped with `getSqliteEngineErrorReason`.
 */
function getKnownBunSqliteDriverErrorReason(error: Error): TsSqlErrorReason | undefined {
    const message = error.message || ''
    const databaseErrorMessage = message || undefined
    const upper = message.toUpperCase()

    if (upper.includes('CANNOT OPEN AN ANONYMOUS DATABASE IN READ-ONLY MODE')) {
        return { reason: 'SQL_CONNECTION_ERROR', errorType: 'invalid connection configuration', databaseErrorMessage }
    }
    if (upper.includes('MISSPELLED OPTION "READONLY" SHOULD BE "READONLY"')) {
        return { reason: 'SQL_CONNECTION_ERROR', errorType: 'invalid connection configuration', databaseErrorMessage }
    }
    if (upper.includes("EXPECTED 'FILENAME' TO BE A STRING")) {
        return { reason: 'SQL_CONNECTION_ERROR', errorType: 'invalid connection configuration', databaseErrorMessage }
    }

    if (upper.includes('CANNOT USE A CLOSED DATABASE') || upper.includes('DATABASE HAS CLOSED') || upper.includes("CAN'T DO THIS ON A CLOSED DATABASE")) {
        return { reason: 'SQL_CONNECTION_ERROR', errorType: 'connection lost', databaseErrorMessage }
    }
    if (upper === 'DATABASE IS LOCKED') {
        return { reason: 'SQL_TIMEOUT', timeoutType: 'database file busy', databaseErrorMessage }
    }

    if (upper === 'STATEMENT HAS FINALIZED') {
        return { reason: 'SQL_INTERNAL_ERROR', errorType: 'api misuse', databaseErrorMessage }
    }
    if (upper.includes('INVALID DATABASE HANDLE')) {
        return { reason: 'SQL_INTERNAL_ERROR', errorType: 'api misuse', databaseErrorMessage }
    }
    if (
        upper === 'EXPECTED SQL STRING' ||
        upper.includes("SQL STRING MUSTN'T BE BLANK") ||
        upper.includes('SQL QUERY CANNOT BE EMPTY') ||
        upper.includes('QUERY CONTAINED NO VALID SQL STATEMENT') ||
        upper.includes('INVALID SQL STATEMENT')
    ) {
        return { reason: 'SQL_INTERNAL_ERROR', errorType: 'api misuse', databaseErrorMessage }
    }

    if (upper.startsWith('SQLITE QUERY EXPECTED ') && upper.includes(' VALUES, RECEIVED ')) {
        return getSqliteEngineErrorReason({ message })
    }
    if (upper.startsWith('MISSING PARAMETER "')) {
        return getSqliteEngineErrorReason({ message })
    }
    if (upper.includes('EXPECTED BINDINGS TO BE AN OBJECT OR ARRAY')) {
        return getSqliteEngineErrorReason({ message })
    }
    if (upper.includes('EXPECTED OBJECT OR ARRAY')) {
        return getSqliteEngineErrorReason({ message })
    }
    if (upper === 'EXPECTED ARRAY') {
        return getSqliteEngineErrorReason({ message })
    }
    if (upper.includes('BINDING EXPECTED STRING, TYPEDARRAY, BOOLEAN, NUMBER, BIGINT OR NULL')) {
        return getSqliteEngineErrorReason({ message })
    }
    if (upper === 'EXPECTED STRING') {
        return getSqliteEngineErrorReason({ message })
    }

    if (upper.startsWith('BIGINT VALUE ') && upper.includes(' IS OUT OF RANGE')) {
        return { reason: 'SQL_INVALID_VALUE', errorType: 'out of range', databaseErrorMessage }
    }
    if (upper.includes('OUT OF MEMORY') || upper.includes('FAILED TO ALLOCATE MEMORY')) {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', resourceType: 'memory', databaseErrorMessage }
    }

    return undefined
}

/** Tells whether the error is an `Error` whose message is one `bun:sqlite` raises itself. */
function isBunSqliteDriverError(error: unknown): error is Error {
    if (!(error instanceof Error)) {
        return false
    }
    return !!getKnownBunSqliteDriverErrorReason(error)
}

/**
 * Tells whether the error is a `SQLiteError` of `bun:sqlite`, which carries the SQLite result code. Its class is read
 * from the module when the error is mapped: only the runner of bun:sqlite, which runs on Bun, maps one
 */
function isBunSqliteEngineError(error: unknown): error is BunSqliteError {
    const errorClass = propertyOf(process.getBuiltinModule('bun:sqlite'), 'SQLiteError')
    return typeof errorClass === 'function' && error instanceof errorClass
}
