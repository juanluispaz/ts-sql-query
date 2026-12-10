import type { TsSqlDatabaseErrorNumber, TsSqlErrorReason } from '../../../errors/TsSqlErrorReason.js'
import type { DatabaseType } from '../../QueryRunner.js'
import {
    getMySqlMariaDBEngineErrorReason,
    getMySqlMariaDBErrorCodeName,
    getMySqlMariaDBErrorNumberFromCode,
    isMySqlMariaDBEngineError,
} from './MySqlMariaDBErrorMapper.js'
import { reversedMap, withDatabaseErrorNumber, type TsSqlErrorReasonWithNumber } from '../../errorMappers/errorReasonUtils.js'

/**
 * An error raised through the mariadb driver: an `Error` that may carry the error number, a code (the name of the error
 * or a Node error code), the SQLSTATE and the message of the server.
 */
type SqlError = Error & {
    errno?: number | undefined
    code?: string | undefined
    sqlState?: string | undefined
    sqlMessage?: string | undefined
}

const MARIADB_DRIVER_ERROR_CODE_NUMBERS = new Map<string, number>([
    ['ER_CONNECTION_ALREADY_CLOSED', 45001],
    ['ER_MYSQL_CHANGE_USER_BUG', 45003],
    ['ER_CMD_NOT_EXECUTED_DESTROYED', 45004],
    ['ER_NULL_CHAR_ESCAPEID', 45005],
    ['ER_NULL_ESCAPEID', 45006],
    ['ER_NOT_IMPLEMENTED_FORMAT', 45007],
    ['ER_NODE_NOT_SUPPORTED_TLS', 45008],
    ['ER_SOCKET_UNEXPECTED_CLOSE', 45009],
    ['ER_UNEXPECTED_PACKET', 45011],
    ['ER_CONNECTION_TIMEOUT', 45012],
    ['ER_CMD_CONNECTION_CLOSED', 45013],
    ['ER_CHANGE_USER_BAD_PACKET', 45014],
    ['ER_PING_BAD_PACKET', 45015],
    ['ER_MISSING_PARAMETER', 45016],
    ['ER_PARAMETER_UNDEFINED', 45017],
    ['ER_PLACEHOLDER_UNDEFINED', 45018],
    ['ER_SOCKET', 45019],
    ['ER_EOF_EXPECTED', 45020],
    ['ER_LOCAL_INFILE_DISABLED', 45021],
    ['ER_LOCAL_INFILE_NOT_READABLE', 45022],
    ['ER_SERVER_SSL_DISABLED', 45023],
    ['ER_AUTHENTICATION_BAD_PACKET', 45024],
    ['ER_AUTHENTICATION_PLUGIN_NOT_SUPPORTED', 45025],
    ['ER_SOCKET_TIMEOUT', 45026],
    ['ER_POOL_ALREADY_CLOSED', 45027],
    ['ER_GET_CONNECTION_TIMEOUT', 45028],
    ['ER_SETTING_SESSION_ERROR', 45029],
    ['ER_INITIAL_SQL_ERROR', 45030],
    ['ER_BATCH_WITH_NO_VALUES', 45031],
    ['ER_RESET_BAD_PACKET', 45032],
    ['ER_WRONG_IANA_TIMEZONE', 45033],
    ['ER_LOCAL_INFILE_WRONG_FILENAME', 45034],
    ['ER_ADD_CONNECTION_CLOSED_POOL', 45035],
    ['ER_WRONG_AUTO_TIMEZONE', 45036],
    ['ER_CLOSING_POOL', 45037],
    ['ER_TIMEOUT_NOT_SUPPORTED', 45038],
    ['ER_INITIAL_TIMEOUT_ERROR', 45039],
    ['ER_DUPLICATE_FIELD', 45040],
    ['ER_PING_TIMEOUT', 45042],
    ['ER_BAD_PARAMETER_VALUE', 45043],
    ['ER_CANNOT_RETRIEVE_RSA_KEY', 45044],
    ['ER_MINIMUM_NODE_VERSION_REQUIRED', 45045],
    ['ER_MAX_ALLOWED_PACKET', 45046],
    ['ER_NOT_SUPPORTED_AUTH_PLUGIN', 45047],
    ['ER_COMPRESSION_NOT_SUPPORTED', 45048],
    ['ER_UNDEFINED_SQL', 45049],
    ['ER_PARSING_PRECISION', 45050],
    ['ER_PREPARE_CLOSED', 45051],
    ['ER_MISSING_SQL_PARAMETER', 45052],
    ['ER_MISSING_SQL_FILE', 45053],
    ['ER_SQL_FILE_ERROR', 45054],
    ['ER_MISSING_DATABASE_PARAMETER', 45055],
    ['ER_SELF_SIGNED', 45056],
    ['ER_SELF_SIGNED_NO_PWD', 45057],
    ['ER_PRIVATE_FIELDS_USE', 45058],
    ['ER_TLS_IDENTITY_ERROR', 45059],
    ['ER_POOL_NOT_INITIALIZED', 45060],
    ['ER_POOL_NO_CONNECTION', 45061],
    ['ER_SELF_SIGNED_BAD_PLUGIN', 45062],
    ['ER_SELF_SIGNED_SHA256', 45063],
    ['ER_CLEAR_PASSWORD_WITHOUT_SSL', 45064],
    ['ER_MAX_ALLOWED_COLUMNS', 45065],
])

const MARIADB_DRIVER_ERROR_NUMBER_CODES = reversedMap(MARIADB_DRIVER_ERROR_CODE_NUMBERS)

const MARIADB_NETWORK_ERROR_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'ECONNABORTED'])

const MARIADB_TIMEOUT_ERROR_CODES = new Set(['ETIMEDOUT', 'ESOCKETTIMEDOUT'])

const MARIADB_TLS_CONFIGURATION_ERROR_CODES = new Set([
    'ERR_TLS_CERT_ALTNAME_INVALID',
    'DEPTH_ZERO_SELF_SIGNED_CERT',
    'SELF_SIGNED_CERT_IN_CHAIN',
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    'CERT_HAS_EXPIRED',
])

/**
 * Gives the `TsSqlErrorReason` of an error raised through the mariadb driver (`database` picks the names and numbers of
 * the error codes of MySQL or MariaDB); `UNKNOWN` when it isn't an error of that driver.
 */
export function getMariaDBErrorReason(error: unknown, database: DatabaseType): TsSqlErrorReason {
    if (!isMariaDBError(error)) {
        return { reason: 'UNKNOWN' }
    }
    return getMariaDBDriverOrEngineErrorReason(error, database)
}

/**
 * Tells whether the error comes from the mariadb driver: an `Error` from the server, with a code or number of the
 * driver, with a Node error code of the network, a timeout or TLS, or with a message the driver raises.
 */
export function isMariaDBError(error: unknown): error is SqlError {
    return (
        !!error &&
        error instanceof Error &&
        (isMySqlMariaDBEngineError(error) || isMariaDBKnownDriverError(error) || isMariaDBNodeError(error) || isMariaDBDriverMessage(error.message || ''))
    )
}

/**
 * Gives the reason of an error of the mariadb driver: the driver's when its code or message is known, otherwise the
 * engine's, mapped with `getMySqlMariaDBEngineErrorReason`; with the number of the error added. A timeout getting a
 * connection of the pool whose cause is an error of the driver gives the reason of that cause, the reason the
 * connection couldn't be opened.
 */
function getMariaDBDriverOrEngineErrorReason(error: SqlError, database: DatabaseType): TsSqlErrorReason {
    // The pool reports a connection it could not open as a timeout getting one;
    // the reason the connection failed (a wrong password, a refused port) is its cause
    const cause = 'cause' in error ? error.cause : undefined
    if (getMariaDBStringCode(error) === 'ER_GET_CONNECTION_TIMEOUT' && cause !== error && isMariaDBError(cause)) {
        return getMariaDBDriverOrEngineErrorReason(cause, database)
    }
    const message = error.sqlMessage || error.message || ''

    const reason =
        getKnownMariaDBDriverErrorReason(error, message, database) ||
        getMySqlMariaDBEngineErrorReason({
            database,
            errno: error.errno,
            code: getMariaDBEngineErrorCode(error, database),
            sqlState: error.sqlState,
            databaseErrorCode: getMariaDBDatabaseErrorCode(error, database),
            databaseErrorNumber: getMariaDBDatabaseErrorNumber(error, database),
            message,
        })

    return withDatabaseErrorNumber(reason, getMariaDBDatabaseErrorNumber(error, database))
}

/**
 * Gives the reason of an error the mariadb driver raises itself, recognised by its code of the driver (pool,
 * connection, TLS, authentication, parameters, identifiers, files, session configuration, features, protocol), or else
 * by a Node error code or its message; `undefined` when they aren't one of them.
 */
function getKnownMariaDBDriverErrorReason(error: SqlError, message: string, database: DatabaseType): TsSqlErrorReasonWithNumber | undefined {
    const code = getMariaDBStringCode(error)
    const driverCode = getMariaDBDriverErrorCode(error)
    const databaseErrorCode = getMariaDBDatabaseErrorCode(error, database)
    const databaseErrorMessage = message || undefined

    switch (driverCode) {
        case 'ER_POOL_ALREADY_CLOSED':
        case 'ER_ADD_CONNECTION_CLOSED_POOL':
        case 'ER_CLOSING_POOL':
        case 'ER_POOL_NOT_INITIALIZED':
            return { reason: 'SQL_CONNECTION_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'pool error' }
        case 'ER_POOL_NO_CONNECTION':
            return { reason: 'SQL_CONNECTION_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'temporarily unavailable' }
        case 'ER_GET_CONNECTION_TIMEOUT':
            return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'pool' }

        case 'ER_CONNECTION_TIMEOUT':
        case 'ER_SOCKET_TIMEOUT':
        case 'ER_PING_TIMEOUT':
            return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'connection' }
        case 'ER_CONNECTION_ALREADY_CLOSED':
        case 'ER_CMD_NOT_EXECUTED_DESTROYED':
        case 'ER_SOCKET_UNEXPECTED_CLOSE':
        case 'ER_CMD_CONNECTION_CLOSED':
        case 'ER_SOCKET':
            return { reason: 'SQL_CONNECTION_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'connection lost' }
        case 'ER_SERVER_SSL_DISABLED':
        case 'ER_CLEAR_PASSWORD_WITHOUT_SSL':
        case 'ER_SELF_SIGNED':
        case 'ER_SELF_SIGNED_NO_PWD':
        case 'ER_TLS_IDENTITY_ERROR':
            return { reason: 'SQL_CONNECTION_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'invalid connection configuration' }

        case 'ER_AUTHENTICATION_BAD_PACKET':
        case 'ER_AUTHENTICATION_PLUGIN_NOT_SUPPORTED':
        case 'ER_CANNOT_RETRIEVE_RSA_KEY':
        case 'ER_NOT_SUPPORTED_AUTH_PLUGIN':
        case 'ER_SELF_SIGNED_BAD_PLUGIN':
        case 'ER_SELF_SIGNED_SHA256':
            return { reason: 'SQL_AUTHENTICATION_ERROR', databaseErrorCode, databaseErrorMessage }

        case 'ER_MISSING_PARAMETER':
        case 'ER_PARAMETER_UNDEFINED':
        case 'ER_PLACEHOLDER_UNDEFINED':
        case 'ER_BATCH_WITH_NO_VALUES':
        case 'ER_BAD_PARAMETER_VALUE':
        case 'ER_UNDEFINED_SQL':
        case 'ER_MISSING_SQL_PARAMETER':
        case 'ER_MISSING_DATABASE_PARAMETER':
            return { reason: 'SQL_INVALID_PARAMETER', databaseErrorCode, databaseErrorMessage, ...getMariaDBInvalidParameterDetails(driverCode, message) }

        case 'ER_NULL_CHAR_ESCAPEID':
        case 'ER_NULL_ESCAPEID':
        case 'ER_PRIVATE_FIELDS_USE':
            return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'invalid identifier' }
        case 'ER_DUPLICATE_FIELD':
            return {
                reason: 'SQL_AMBIGUOUS_IDENTIFIER',
                databaseErrorCode,
                databaseErrorMessage,
                identifier: extractMariaDBQuotedName(message),
                identifierErrorType: 'duplicate',
            }
        case 'ER_PREPARE_CLOSED':
            return {
                reason: 'SQL_OBJECT_STATE_ERROR',
                databaseErrorCode,
                databaseErrorMessage,
                objectType: 'prepared statement',
                objectStateErrorType: 'invalid state',
            }

        case 'ER_LOCAL_INFILE_NOT_READABLE':
        case 'ER_SQL_FILE_ERROR':
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'read' }
        case 'ER_MISSING_SQL_FILE':
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'file not found' }
        case 'ER_LOCAL_INFILE_WRONG_FILENAME':
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'access' }
        case 'ER_LOCAL_INFILE_DISABLED':
            return { reason: 'SQL_PERMISSION_DENIED', databaseErrorCode, databaseErrorMessage }

        case 'ER_SETTING_SESSION_ERROR':
        case 'ER_INITIAL_SQL_ERROR':
        case 'ER_WRONG_IANA_TIMEZONE':
        case 'ER_WRONG_AUTO_TIMEZONE':
        case 'ER_INITIAL_TIMEOUT_ERROR':
            return { reason: 'SQL_CONFIGURATION_ERROR', databaseErrorCode, databaseErrorMessage, configurationErrorType: 'runtime parameter' }

        case 'ER_NOT_IMPLEMENTED_FORMAT':
        case 'ER_NODE_NOT_SUPPORTED_TLS':
        case 'ER_MYSQL_CHANGE_USER_BUG':
        case 'ER_TIMEOUT_NOT_SUPPORTED':
        case 'ER_MINIMUM_NODE_VERSION_REQUIRED':
        case 'ER_COMPRESSION_NOT_SUPPORTED':
            return { reason: 'SQL_FEATURE_NOT_SUPPORTED', databaseErrorCode, databaseErrorMessage }

        case 'ER_PARSING_PRECISION':
            return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'out of range' }
        case 'ER_MAX_ALLOWED_PACKET': {
            // "query size (16777217) is >= to max_allowed_packet (16777216)": the limit is in bytes
            const maximum = /max_allowed_packet \((\d+)\)/i.exec(databaseErrorMessage || '')
            return {
                reason: 'SQL_RESOURCE_LIMIT_REACHED',
                databaseErrorCode,
                databaseErrorMessage,
                resourceType: 'statement length',
                limit: maximum ? Number(maximum[1]) : undefined,
            }
        }

        case 'ER_MAX_ALLOWED_COLUMNS': {
            // "Server announced 5000 columns, exceeding maxAllowedColumns (4096)": the limit is the option of the
            // connection; without it, the server announced a column count below 1, a packet the driver can't read
            const maximum = /maxAllowedColumns \((\d+)\)/.exec(databaseErrorMessage || '')
            if (!maximum) {
                return { reason: 'SQL_INTERNAL_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'engine internal' }
            }
            return {
                reason: 'SQL_RESOURCE_LIMIT_REACHED',
                databaseErrorCode,
                databaseErrorMessage,
                resourceType: 'statement elements',
                limit: Number(maximum[1]),
            }
        }

        case 'ER_UNEXPECTED_PACKET':
        case 'ER_CHANGE_USER_BAD_PACKET':
        case 'ER_PING_BAD_PACKET':
        case 'ER_RESET_BAD_PACKET':
        case 'ER_EOF_EXPECTED':
            // a packet from the server the driver didn't expect: not something the caller did
            return { reason: 'SQL_INTERNAL_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'engine internal' }
        default:
            break
    }

    if (
        message === 'pool is closed' ||
        message === 'pool is already closed' ||
        message === 'Cannot add request to pool, pool is closed' ||
        message === 'pool is ending, connection request aborted'
    ) {
        return { reason: 'SQL_CONNECTION_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'pool error' }
    }
    if (isMariaDBNetworkErrorCode(code)) {
        return { reason: 'SQL_CONNECTION_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'connection lost' }
    }
    if (isMariaDBTimeoutErrorCode(code)) {
        return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'connection' }
    }
    if (isMariaDBTlsConfigurationErrorCode(code) || isMariaDBInvalidConnectionConfigurationMessage(message)) {
        return { reason: 'SQL_CONNECTION_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'invalid connection configuration' }
    }
    if (isMariaDBPlainDriverFeatureNotSupportedMessage(message)) {
        return { reason: 'SQL_FEATURE_NOT_SUPPORTED', databaseErrorCode, databaseErrorMessage }
    }

    return undefined
}

/** Tells whether the error has a code or a number of the mariadb driver. */
function isMariaDBKnownDriverError(error: SqlError): boolean {
    const driverCode = getMariaDBDriverErrorCode(error)
    return !!driverCode
}

/** Tells whether the code of the error is a Node error code of the network, of a timeout or of a TLS certificate. */
function isMariaDBNodeError(error: SqlError): boolean {
    const code = getMariaDBStringCode(error)
    return isMariaDBNetworkErrorCode(code) || isMariaDBTimeoutErrorCode(code) || isMariaDBTlsConfigurationErrorCode(code)
}

/**
 * Tells whether the message is one the mariadb driver raises without a code: a closed pool, an invalid configuration or
 * a command the server doesn't permit.
 */
function isMariaDBDriverMessage(message: string): boolean {
    return (
        message === 'pool is closed' ||
        message === 'pool is already closed' ||
        message === 'Cannot add request to pool, pool is closed' ||
        message === 'pool is ending, connection request aborted' ||
        isMariaDBInvalidConnectionConfigurationMessage(message) ||
        isMariaDBPlainDriverFeatureNotSupportedMessage(message)
    )
}

/**
 * Gives the `code` of the error; on MySQL, for an error of the engine with a number, the name MySQL gives that number
 * (see `getMySqlNameOfMariaDBError`).
 */
function getMariaDBEngineErrorCode(error: SqlError, database: DatabaseType): string | undefined {
    const mySqlErrorNumber = getMariaDBEngineErrorNumberOnMySql(error, database)
    if (mySqlErrorNumber !== undefined) {
        return getMySqlNameOfMariaDBError(mySqlErrorNumber)
    }
    return getMariaDBStringCode(error)
}

/**
 * Gives the number of the error when the engine is MySQL and the number is one of the engine, not of the driver;
 * `undefined` otherwise.
 */
function getMariaDBEngineErrorNumberOnMySql(error: SqlError, database: DatabaseType): number | undefined {
    if (database !== 'mySql') {
        return undefined
    }
    const errorNumber = getMariaDBPositiveErrorNumber(error)
    return errorNumber !== undefined && !isMariaDBDriverErrorNumber(errorNumber) ? errorNumber : undefined
}

/**
 * Tells whether the number is one the mariadb driver gives its own errors: it takes every number between 45001 and
 * 45999 as its own, also one a later version adds and the table of the driver's codes doesn't have yet.
 */
function isMariaDBDriverErrorNumber(errorNumber: number): boolean {
    return errorNumber > 45000 && errorNumber < 46000
}

/**
 * Gives the name MySQL gives the number of the error, or `undefined` when MySQL has no error with that number. The
 * mariadb driver names a number with the catalog of MariaDB, where the numbers MySQL added after the fork can be another
 * error (4025 is ER_INNODB_AUTOEXTEND_SIZE_OUT_OF_RANGE on MySQL and a failed check constraint on MariaDB).
 */
function getMySqlNameOfMariaDBError(errorNumber: number): string | undefined {
    return getMySqlMariaDBErrorCodeName(errorNumber, 'mySql')
}

/**
 * Gives the code reported as `databaseErrorCode`: on MySQL, for an error of the engine with a number, the name MySQL
 * gives it; for a code, the name the database gives to the number of the code, or the code itself; without a code, the
 * name of the error number on the database.
 */
function getMariaDBDatabaseErrorCode(error: SqlError, database: DatabaseType): string | undefined {
    const mySqlErrorNumber = getMariaDBEngineErrorNumberOnMySql(error, database)
    if (mySqlErrorNumber !== undefined) {
        return getMySqlNameOfMariaDBError(mySqlErrorNumber)
    }
    const code = getMariaDBStringCode(error)
    if (code) {
        return getMySqlMariaDBErrorCodeName(getMySqlMariaDBErrorNumberFromCode(code, database), database) ?? code
    }
    const errorNumber = getMariaDBPositiveErrorNumber(error)
    return getMySqlMariaDBErrorCodeName(errorNumber, database)
}

/**
 * Gives the number reported as `databaseErrorNumber`: the error number, otherwise the number of the code of the driver
 * or of the database, otherwise the SQLSTATE.
 */
function getMariaDBDatabaseErrorNumber(error: SqlError, database: DatabaseType): TsSqlDatabaseErrorNumber | undefined {
    const code = getMariaDBStringCode(error)
    return (
        getMariaDBPositiveErrorNumber(error) ??
        (code ? MARIADB_DRIVER_ERROR_CODE_NUMBERS.get(code) : undefined) ??
        getMySqlMariaDBErrorNumberFromCode(code, database) ??
        error.sqlState
    )
}

/** Gives the `errno` of the error when it is a positive number, otherwise `undefined`. */
function getMariaDBPositiveErrorNumber(error: SqlError): number | undefined {
    return typeof error.errno === 'number' && error.errno > 0 ? error.errno : undefined
}

/** Gives the `code` of the error when it is a text, otherwise `undefined`. */
function getMariaDBStringCode(error: SqlError): string | undefined {
    return typeof error.code === 'string' ? error.code : undefined
}

/**
 * Gives the code of the driver of the error: its `code` when it is one of the driver, otherwise the code of its error
 * number when that number is one of the driver; `undefined` otherwise.
 */
function getMariaDBDriverErrorCode(error: SqlError): string | undefined {
    const code = getMariaDBStringCode(error)
    if (code && MARIADB_DRIVER_ERROR_CODE_NUMBERS.has(code)) {
        return code
    }

    const errorNumber = getMariaDBPositiveErrorNumber(error)
    return errorNumber !== undefined ? MARIADB_DRIVER_ERROR_NUMBER_CODES.get(errorNumber) : undefined
}

/**
 * Tells whether the code is a code of Node for a connection refused, reset, aborted or a host that can't be reached.
 */
function isMariaDBNetworkErrorCode(code: string | undefined): boolean {
    return !!code && MARIADB_NETWORK_ERROR_CODES.has(code)
}

/** Tells whether the code is a code of Node for a timeout of the connection. */
function isMariaDBTimeoutErrorCode(code: string | undefined): boolean {
    return !!code && MARIADB_TIMEOUT_ERROR_CODES.has(code)
}

/**
 * Tells whether the code is one Node gives for a TLS certificate that can't be verified (expired, self-signed, wrong
 * name).
 */
function isMariaDBTlsConfigurationErrorCode(code: string | undefined): boolean {
    return !!code && MARIADB_TLS_CONFIGURATION_ERROR_CODES.has(code)
}

/**
 * Gives the details of an invalid parameter from the code of the driver and the message: `invalid value`, or `missing`
 * with the name of the parameter when the code or the message gives it.
 */
function getMariaDBInvalidParameterDetails(
    code: string,
    message: string,
): {
    parameterErrorType?: 'missing' | 'invalid value' | undefined
    parameterName?: string | undefined
} {
    if (code === 'ER_BAD_PARAMETER_VALUE') {
        return { parameterErrorType: 'invalid value' }
    }
    if (code === 'ER_UNDEFINED_SQL') {
        return { parameterErrorType: 'missing', parameterName: 'sql' }
    }
    if (code === 'ER_MISSING_SQL_PARAMETER') {
        return { parameterErrorType: 'missing', parameterName: 'file' }
    }
    if (code === 'ER_MISSING_DATABASE_PARAMETER') {
        return { parameterErrorType: 'missing', parameterName: 'database' }
    }
    const placeholderName = /^Placeholder '([^']+)' is not defined$/.exec(message)
    if (placeholderName) {
        return { parameterErrorType: 'missing', parameterName: placeholderName[1] }
    }
    const namedParameter = /^Parameter named ([^\s]+) is not set/.exec(message)
    if (namedParameter) {
        return { parameterErrorType: 'missing', parameterName: namedParameter[1] }
    }
    return { parameterErrorType: 'missing' }
}

/**
 * Gives the first name of the message between backticks, else between single quotes, else between double quotes;
 * `undefined` when there is none.
 */
function extractMariaDBQuotedName(message: string): string | undefined {
    const backtick = /`([^`]+)`/.exec(message)
    if (backtick) {
        return backtick[1]
    }
    const singleQuoted = /(^|[^A-Za-z])'([^']+)'(?![A-Za-z])/.exec(message)
    if (singleQuoted) {
        return singleQuoted[2]
    }
    const doubleQuoted = /"([^"]+)"/.exec(message)
    if (doubleQuoted) {
        return doubleQuoted[1]
    }
    return undefined
}

/**
 * Tells whether the message is one the mariadb driver raises for an invalid option of the connection: charset,
 * collation, `maxAllowedPacket` or `connectAttributes`.
 */
function isMariaDBInvalidConnectionConfigurationMessage(message: string): boolean {
    return (
        /^Unknown charset '[^']+'$/.test(message) ||
        /^Unknown collation '[^']+'/.test(message) ||
        /^maxAllowedPacket must be an integer\. was '.+'$/.test(message) ||
        message.startsWith('Failed to parse connectAttributes as JSON: ')
    )
}

/** Tells whether the message says that the server doesn't permit the reset command. */
function isMariaDBPlainDriverFeatureNotSupportedMessage(message: string): boolean {
    return message.startsWith('Reset command not permitted for server ')
}
