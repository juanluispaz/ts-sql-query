import type { TsSqlErrorReason } from '../../../errors/TsSqlErrorReason.js'
import { getPostgresEngineErrorReason, isPostgresSqlState } from './PostgresErrorMapper.js'

/**
 * An error PGlite raises with the fields of a PostgreSQL error: the SQLSTATE in `code`, and the schema, table, column,
 * data type and constraint it is about.
 */
type PgLiteDatabaseError = Error & {
    code?: string | undefined
    severity?: string | undefined
    detail?: string | undefined
    hint?: string | undefined
    position?: string | undefined
    internalPosition?: string | undefined
    internalQuery?: string | undefined
    where?: string | undefined
    schema?: string | undefined
    table?: string | undefined
    column?: string | undefined
    dataType?: string | undefined
    constraint?: string | undefined
    file?: string | undefined
    line?: string | undefined
    routine?: string | undefined
}

/**
 * Gives the `TsSqlErrorReason` of an error raised through PGlite: the engine's, mapped with
 * `getPostgresEngineErrorReason`, when it has a SQLSTATE, otherwise the one of the driver's message; `UNKNOWN` when it
 * isn't an error of that driver.
 */
export function getPgLiteErrorReason(error: unknown): TsSqlErrorReason {
    if (!isPgLiteError(error)) {
        return { reason: 'UNKNOWN' }
    }
    if (isPgLiteDatabaseError(error)) {
        return getPostgresEngineErrorReason({
            sqlState: error.code,
            databaseErrorNumber: error.code,
            message: error.message,
            schemaName: error.schema,
            tableName: error.table,
            columnName: error.column,
            typeName: error.dataType,
            constraintName: error.constraint,
        })
    }
    return getPgLiteDriverErrorReason(error) || { reason: 'UNKNOWN' }
}

/**
 * Tells whether the error comes from PGlite: an `Error` with a SQLSTATE in `code`, or an `Error` or a text whose
 * message is one PGlite raises.
 */
export function isPgLiteError(error: unknown): error is PgLiteDatabaseError | Error | string {
    return isPgLiteDatabaseError(error) || !!getPgLiteDriverErrorReason(error)
}

/** Tells whether the error is an `Error` whose `code` is a PostgreSQL SQLSTATE. */
function isPgLiteDatabaseError(error: unknown): error is PgLiteDatabaseError {
    if (!(error instanceof Error)) {
        return false
    }
    const code = 'code' in error ? error.code : undefined
    return isPostgresSqlState(code)
}

/**
 * Gives the reason of an error PGlite raises itself, recognised by its message (closed database, invalid input, closed
 * transaction, files, configuration, the options of a live query, internal errors); `undefined` when the message isn't
 * one of them.
 */
function getPgLiteDriverErrorReason(error: unknown): TsSqlErrorReason | undefined {
    const message = getPgLiteErrorMessage(error)
    if (!message) {
        return undefined
    }
    const databaseErrorMessage = message

    if (message === 'PGlite is closing' || message === 'PGlite is closed') {
        return { reason: 'SQL_CONNECTION_ERROR', databaseErrorMessage, errorType: 'connection lost' }
    }

    const invalidInput = /^Invalid input for (string|boolean|date|bytea) type$/.exec(message)
    if (invalidInput) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorMessage, errorType: 'invalid value', typeName: invalidInput[1] }
    }

    if (message === 'Transaction is closed') {
        return { reason: 'TRANSACTION_ERROR', databaseErrorMessage, transactionErrorType: 'invalid state' }
    }

    if (message === 'No /dev/blob File or Blob provided to read from') {
        return { reason: 'SQL_IO_ERROR', databaseErrorMessage, ioErrorType: 'read' }
    }
    if (message === 'No /dev/blob File or Blob provided to llseek') {
        return { reason: 'SQL_IO_ERROR', databaseErrorMessage, ioErrorType: 'seek' }
    }
    if (message.startsWith('Extension bundle not found: ')) {
        return { reason: 'SQL_IO_ERROR', databaseErrorMessage, ioErrorType: 'file not found' }
    }

    if (message === 'Compression not supported in this environment' || message === 'Unsupported environment for decompression') {
        return { reason: 'SQL_FEATURE_NOT_SUPPORTED', databaseErrorMessage }
    }

    if (
        message === 'Invalid dataDir, must be a valid path' ||
        message.startsWith('Invalid FS bundle size: ') ||
        message.startsWith('Unknown package: ') ||
        message === 'Database already exists, cannot load from tarball' ||
        message.startsWith('INITDB failed to initialize: ') ||
        message.startsWith('Bad substitution: ')
    ) {
        return { reason: 'SQL_CONFIGURATION_ERROR', databaseErrorMessage, configurationErrorType: 'runtime parameter' }
    }

    if (message === 'offset and limit must be provided together') {
        return { reason: 'SQL_INVALID_PARAMETER', databaseErrorMessage, parameterErrorType: 'wrong count' }
    }
    if (message === 'offset and limit must be numbers') {
        return { reason: 'SQL_INVALID_PARAMETER', databaseErrorMessage, parameterErrorType: 'invalid type' }
    }
    if (message === 'offset and limit cannot be provided for non-windowed queries') {
        return { reason: 'SQL_INVALID_PARAMETER', databaseErrorMessage, parameterErrorType: 'invalid binding' }
    }
    if (message === 'key is required for changes queries' || message === 'key is required for incremental queries') {
        return { reason: 'SQL_INVALID_PARAMETER', databaseErrorMessage, parameterErrorType: 'missing' }
    }
    if (message === 'Live query is no longer active and cannot be subscribed to') {
        return { reason: 'SQL_INTERNAL_ERROR', databaseErrorMessage, errorType: 'api misuse' }
    }

    if (
        message === 'Unhandled cmd' ||
        message === 'Assertion failed' ||
        message === 'PGlite single mode already running' ||
        message === 'PGlite failed to initialize properly' ||
        message.startsWith('Unknown authenticationOk message type ') ||
        message.startsWith('Unhandled pclose ') ||
        message.startsWith('Unexpected popen mode value ') ||
        message.startsWith('Cannot process startup packet + ')
    ) {
        return { reason: 'SQL_INTERNAL_ERROR', databaseErrorMessage, errorType: 'engine internal' }
    }

    return undefined
}

/**
 * Gives the message of the error: the `message` of an `Error`, the text itself when the error is a string, otherwise
 * `undefined`.
 */
function getPgLiteErrorMessage(error: unknown): string | undefined {
    if (error instanceof Error) {
        return error.message
    }
    return typeof error === 'string' ? error : undefined
}
