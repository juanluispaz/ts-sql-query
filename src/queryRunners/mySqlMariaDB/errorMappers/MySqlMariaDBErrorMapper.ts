import type { TsSqlDatabaseErrorCode, TsSqlDatabaseErrorNumber } from '../../../errors/TsSqlErrorReason.js'
import type { DatabaseType } from '../../QueryRunner.js'
import { withDatabaseErrorNumber, type TsSqlErrorReasonWithNumber } from '../../errorMappers/errorReasonUtils.js'
import * as ErrorCodes from './MySqlMariaDBErrorCodes.js'

// MySQL and MariaDB reuse numeric ranges with different meanings. Keep these
// engine-specific numeric sets gated by the selected database, but still honor an
// explicit driver-provided symbol when the driver is known to emit one.
const MYSQL_EXTERNAL_DATA_SOURCE_ERROR_NUMBERS = new Set([2022, 2023])
const MYSQL_DATA_TRUNCATED_ERROR_NUMBERS = new Set([2032])
const MYSQL_COLLATION_NOT_FOUND_ERROR_NUMBERS = new Set([28, 1273])
const MYSQL_OBJECT_NOT_FOUND_EXTRA_ERROR_NUMBERS = new Set([3548, 3902])
const MYSQL_OBJECT_ALREADY_EXISTS_EXTRA_ERROR_NUMBERS = new Set([3712])
const MYSQL_DEPENDENT_OBJECTS_STILL_EXIST_ERROR_NUMBERS = new Set([3716])
// Numbers both engines name differently that still mean the same error: a spelling
// MySQL kept (ER_KEY_DOES_NOT_EXITS) or a name one of them revised.
const MYSQL_MARIADB_RENAMED_ERROR_NUMBERS = new Set([1072, 1176, 1252, 1506, 1507, 1796, 1826])
// ER_QUERY_TIMEOUT: MAX_EXECUTION_TIME / max_execution_time exceeded (MariaDB has its own, in MARIADB_STATEMENT_TIMEOUT_ERROR_NUMBERS).
const MYSQL_STATEMENT_TIMEOUT_ERROR_NUMBERS = new Set([3024])
// The ICU regular-expression errors that mean the pattern itself is invalid
// (the others are engine limits: buffer, stack, time, pattern size).
const MYSQL_INVALID_REGULAR_EXPRESSION_ERROR_NUMBERS = new Set([3688, 3689, 3691, 3692, 3693, 3694, 3695, 3696, 3697, 3887, 3900])
// SIGNAL / RESIGNAL without an own MYSQL_ERRNO: an exception user code raised.
const MYSQL_SIGNAL_ERROR_NUMBERS = new Set([1643, 1644])

/** An error raised by MySQL or MariaDB, as the mapper of a driver hands it to `getMySqlMariaDBEngineErrorReason`. */
interface MySqlMariaDBEngineError {
    /**
     * The engine of the connection, MySQL or MariaDB; it decides which catalog of errors names the number. When absent,
     * a number or a name is read only where the catalogs of both engines don't disagree.
     */
    database?: DatabaseType | undefined
    /** The error number; when absent or not positive, it is looked up from `code`. */
    errno?: number | undefined
    /** The name of the error (`ER_DUP_ENTRY`), or its number as text, as the driver gives it. */
    code?: string | undefined
    /** The SQLSTATE of the error; it decides the reason when the number doesn't. */
    sqlState?: string | undefined
    /** The database error code to report in the reason; when absent, the name of the error is used. */
    databaseErrorCode?: TsSqlDatabaseErrorCode | undefined
    /**
     * The database error number to report in the reason; when absent, the error number or, without one, the SQLSTATE.
     */
    databaseErrorNumber?: TsSqlDatabaseErrorNumber | undefined
    /**
     * The message of the error; the names of tables, columns and keys are read from it, and the reason too when nothing
     * else decides it.
     */
    message?: string | undefined
}

/**
 * Gives the reason of an error raised by MySQL or MariaDB. It tries, in order, the error number, the SQLSTATE, the name
 * of the error, the message, and a fallback by the range of the number or the prefix of the name; `SQL_UNKNOWN` when
 * none decides.
 */
export function getMySqlMariaDBEngineErrorReason(error: MySqlMariaDBEngineError): TsSqlErrorReasonWithNumber {
    const code = error.code || ''
    const sqlState = error.sqlState || ''
    const message = error.message || ''
    const databaseErrorMessage = message || undefined
    const errorNumber = getMySqlMariaDBErrorNumber(error.errno, code, error.database)
    const databaseErrorCode = error.databaseErrorCode ?? getMySqlMariaDBDatabaseErrorCode(error, errorNumber)
    const databaseErrorNumber = error.databaseErrorNumber ?? getMySqlMariaDBDatabaseErrorNumber(error, errorNumber)
    const reasonCode = code || (typeof databaseErrorCode === 'string' ? databaseErrorCode : '')

    const reason = getMySqlMariaDBErrorReasonFromNumber(errorNumber, reasonCode, error.database, databaseErrorCode, databaseErrorMessage, message) ||
        getMySqlMariaDBErrorReasonFromSqlState(sqlState, databaseErrorCode, databaseErrorMessage, message) ||
        getMySqlMariaDBErrorReasonFromSymbol(reasonCode, databaseErrorCode, databaseErrorMessage, message) ||
        getMySqlMariaDBErrorReasonFromMessage(message, databaseErrorCode, databaseErrorMessage) ||
        getMySqlMariaDBKnownErrorFallbackReason(errorNumber, reasonCode, error.database, databaseErrorCode, databaseErrorMessage) || {
            reason: 'SQL_UNKNOWN',
            databaseErrorCode,
            databaseErrorMessage,
        }

    return withDatabaseErrorNumber(reason, databaseErrorNumber)
}

/**
 * Gives the reason of the error number, or `undefined` when there is no number or it isn't one handled. A number in a
 * group of `MySqlMariaDBErrorCodes` counts only when it means that on the engine of the connection (see
 * `hasMySqlSemanticErrorNumber` and `hasMariaDBSemanticErrorNumber`).
 */
function getMySqlMariaDBErrorReasonFromNumber(
    errorNumber: number | undefined,
    code: string,
    database: DatabaseType | undefined,
    databaseErrorCode: TsSqlDatabaseErrorCode | undefined,
    databaseErrorMessage: string | undefined,
    message: string,
): TsSqlErrorReasonWithNumber | undefined {
    if (typeof errorNumber !== 'number') {
        return undefined
    }

    const upperCode = code.toUpperCase()
    const mariaDBSymbolReason = getMariaDBSpecificSymbolReasonFromNumber(upperCode, databaseErrorCode, databaseErrorMessage, message)
    if (mariaDBSymbolReason) {
        return mariaDBSymbolReason
    }

    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_DUPLICATE_CONSTRAINT_ERROR_NUMBERS, database, code, 'unique')) {
        return { reason: 'SQL_CONSTRAINT_VIOLATED', databaseErrorCode, databaseErrorMessage, constraintType: 'unique', ...extractUniqueKeyNames(message) }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_NOT_NULL_CONSTRAINT_ERROR_NUMBERS, database, code, 'not_null')) {
        return {
            reason: 'SQL_CONSTRAINT_VIOLATED',
            databaseErrorCode,
            databaseErrorMessage,
            constraintType: 'not null',
            columnName: extractQuotedName(message),
            tableName: extractMessageTableName(message),
        }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_FOREIGN_KEY_CONSTRAINT_ERROR_NUMBERS, database, code, 'foreign_key')) {
        return {
            reason: 'SQL_CONSTRAINT_VIOLATED',
            databaseErrorCode,
            databaseErrorMessage,
            constraintType: 'foreign key',
            constraintName: extractKeyName(message),
            tableName: extractConstraintTableName(message),
            columnName: extractForeignKeyColumnName(message),
        }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_CHECK_CONSTRAINT_ERROR_NUMBERS, database, code, 'check')) {
        return {
            reason: 'SQL_CONSTRAINT_VIOLATED',
            databaseErrorCode,
            databaseErrorMessage,
            constraintType: 'check',
            constraintName: extractKeyName(message),
            tableName: extractCheckTableName(message),
        }
    }
    if (errorNumber === 1215) {
        return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'invalid definition' }
    }

    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_INVALID_VALUE_TOO_LONG_ERROR_NUMBERS, database, code, 'too_long')) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'too long', columnName: extractValueColumnName(message) }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_INVALID_VALUE_OUT_OF_RANGE_ERROR_NUMBERS, database, code, 'out_of_range')) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'out of range', columnName: extractValueColumnName(message) }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_INVALID_JSON_ERROR_NUMBERS, database, code, 'invalid_json')) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'invalid json', columnName: extractQuotedName(message) }
    }
    if (hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_INVALID_ENCODING_ERROR_NUMBERS, database, code, 'invalid_encoding')) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'invalid encoding', columnName: extractQuotedName(message) }
    }
    if (hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_INVALID_FORMAT_ERROR_NUMBERS, database, code, 'invalid_format')) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'invalid format', columnName: extractQuotedName(message) }
    }
    if (hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_INVALID_VALUE_ERROR_NUMBERS, database, code, 'invalid_value')) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'invalid value', columnName: extractQuotedName(message) }
    }
    if (hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_SEQUENCE_LIMIT_ERROR_NUMBERS, database, code, 'sequence_limit')) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'sequence limit' }
    }
    if (errorNumber === 1138 || errorNumber === 1263) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'null not allowed', columnName: extractQuotedName(message) }
    }
    if (
        errorNumber === 1265 ||
        errorNumber === 1292 ||
        errorNumber === 1366 ||
        errorNumber === 1367 ||
        errorNumber === 1411 ||
        errorNumber === 1416 ||
        hasMySqlSemanticErrorNumber(errorNumber, MYSQL_DATA_TRUNCATED_ERROR_NUMBERS, database, code, 'invalid_value')
    ) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'invalid value', columnName: extractValueColumnName(message) }
    }
    if (
        errorNumber === 1139 ||
        hasMySqlSemanticErrorNumber(errorNumber, MYSQL_INVALID_REGULAR_EXPRESSION_ERROR_NUMBERS, database, code, 'invalid_regular_expression')
    ) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'invalid regular expression' }
    }

    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_DATABASE_NOT_FOUND_ERROR_NUMBERS, database, code, 'object_not_found')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'database', objectName: extractQuotedName(message) }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_TABLE_NOT_FOUND_ERROR_NUMBERS, database, code, 'object_not_found')) {
        return {
            reason: 'SQL_OBJECT_NOT_FOUND',
            databaseErrorCode,
            databaseErrorMessage,
            objectType: 'table or view',
            objectName: extractQuotedName(message),
            tableName: extractQuotedName(message),
        }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_COLUMN_NOT_FOUND_ERROR_NUMBERS, database, code, 'object_not_found')) {
        return {
            reason: 'SQL_OBJECT_NOT_FOUND',
            databaseErrorCode,
            databaseErrorMessage,
            objectType: 'column',
            columnName: extractQuotedName(message),
            objectName: extractQuotedName(message),
        }
    }
    if (errorNumber === 1305 && /^SAVEPOINT /i.test(message)) {
        // ER_SP_DOES_NOT_EXIST also reports a missing savepoint
        return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'invalid savepoint' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_ROUTINE_NOT_FOUND_ERROR_NUMBERS, database, code, 'object_not_found')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'routine', objectName: extractQuotedName(message) }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_INDEX_NOT_FOUND_ERROR_NUMBERS, database, code, 'object_not_found')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'index', objectName: extractQuotedName(message) }
    }
    if (hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_ROLE_NOT_FOUND_ERROR_NUMBERS, database, code, 'object_not_found')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'role', objectName: extractQuotedName(message) }
    }
    if (hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_SEQUENCE_NOT_FOUND_ERROR_NUMBERS, database, code, 'object_not_found')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'sequence', objectName: extractQuotedName(message) }
    }
    if (hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_TRIGGER_NOT_FOUND_ERROR_NUMBERS, database, code, 'object_not_found')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'trigger', objectName: extractQuotedName(message) }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, MYSQL_COLLATION_NOT_FOUND_ERROR_NUMBERS, database, code, 'object_not_found')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'collation', objectName: extractQuotedName(message) }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, MYSQL_OBJECT_NOT_FOUND_EXTRA_ERROR_NUMBERS, database, code, 'object_not_found')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectName: extractQuotedName(message) }
    }

    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_DATABASE_ALREADY_EXISTS_ERROR_NUMBERS, database, code, 'object_already_exists')) {
        return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectType: 'database', objectName: extractQuotedName(message) }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_TABLE_ALREADY_EXISTS_ERROR_NUMBERS, database, code, 'object_already_exists')) {
        return {
            reason: 'SQL_OBJECT_ALREADY_EXISTS',
            databaseErrorCode,
            databaseErrorMessage,
            objectType: 'table or view',
            objectName: extractQuotedName(message),
            tableName: extractQuotedName(message),
        }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_COLUMN_ALREADY_EXISTS_ERROR_NUMBERS, database, code, 'object_already_exists')) {
        return {
            reason: 'SQL_OBJECT_ALREADY_EXISTS',
            databaseErrorCode,
            databaseErrorMessage,
            objectType: 'column',
            columnName: extractQuotedName(message),
            objectName: extractQuotedName(message),
        }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_ROUTINE_ALREADY_EXISTS_ERROR_NUMBERS, database, code, 'object_already_exists')) {
        return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectType: 'routine', objectName: extractQuotedName(message) }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_INDEX_ALREADY_EXISTS_ERROR_NUMBERS, database, code, 'object_already_exists')) {
        return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectType: 'index', objectName: extractQuotedName(message) }
    }
    if (hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_OBJECT_ALREADY_EXISTS_ERROR_NUMBERS, database, code, 'object_already_exists')) {
        return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectName: extractQuotedName(message) }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, MYSQL_OBJECT_ALREADY_EXISTS_EXTRA_ERROR_NUMBERS, database, code, 'object_already_exists')) {
        return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectName: extractQuotedName(message) }
    }

    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_AMBIGUOUS_IDENTIFIER_ERROR_NUMBERS, database, code, 'ambiguous_identifier')) {
        return {
            reason: 'SQL_AMBIGUOUS_IDENTIFIER',
            databaseErrorCode,
            databaseErrorMessage,
            identifier: extractQuotedName(message),
            identifierType: errorNumber === 1066 ? 'alias' : 'column',
            identifierErrorType: errorNumber === 1066 ? 'duplicate' : 'ambiguous',
        }
    }
    if (hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_DUPLICATE_IDENTIFIER_ERROR_NUMBERS, database, code, 'ambiguous_identifier')) {
        return {
            reason: 'SQL_AMBIGUOUS_IDENTIFIER',
            databaseErrorCode,
            databaseErrorMessage,
            identifier: extractQuotedName(message),
            identifierErrorType: 'duplicate',
        }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_SYNTAX_ERROR_NUMBERS, database, code, 'syntax')) {
        return { reason: 'SQL_SYNTAX_ERROR', databaseErrorCode, databaseErrorMessage }
    }
    if (errorNumber === 1365) {
        return { reason: 'SQL_DIVISION_BY_ZERO', databaseErrorCode, databaseErrorMessage }
    }
    if (
        errorNumber === 1172 ||
        errorNumber === 1222 ||
        errorNumber === 1241 ||
        errorNumber === 1242 ||
        errorNumber === 1058 ||
        errorNumber === 1136 ||
        hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_CARDINALITY_ERROR_NUMBERS, database, code, 'cardinality')
    ) {
        return { reason: 'SQL_CARDINALITY_VIOLATION', databaseErrorCode, databaseErrorMessage }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_INVALID_PARAMETER_ERROR_NUMBERS, database, code, 'invalid_parameter')) {
        return { reason: 'SQL_INVALID_PARAMETER', databaseErrorCode, databaseErrorMessage, ...getInvalidParameterDetailsFromMessage(message) }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, MYSQL_SIGNAL_ERROR_NUMBERS, database, code, 'routine')) {
        return { reason: 'SQL_USER_DEFINED_ERROR', databaseErrorCode, databaseErrorMessage }
    }
    if (hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_ROUTINE_ERROR_NUMBERS, database, code, 'routine')) {
        return { reason: 'SQL_ROUTINE_ERROR', databaseErrorCode, databaseErrorMessage }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_PERMISSION_DENIED_ERROR_NUMBERS, database, code, 'permission')) {
        return { reason: 'SQL_PERMISSION_DENIED', databaseErrorCode, databaseErrorMessage }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_AUTHENTICATION_ERROR_NUMBERS, database, code, 'authentication')) {
        return { reason: 'SQL_AUTHENTICATION_ERROR', databaseErrorCode, databaseErrorMessage }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_AUTHORIZATION_ERROR_NUMBERS, database, code, 'authorization')) {
        return { reason: 'SQL_AUTHORIZATION_ERROR', databaseErrorCode, databaseErrorMessage }
    }
    if (
        hasMySqlSemanticErrorNumber(errorNumber, MYSQL_EXTERNAL_DATA_SOURCE_ERROR_NUMBERS, database, code, 'external_data_source') ||
        hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_EXTERNAL_DATA_SOURCE_ERROR_NUMBERS, database, code, 'external_data_source')
    ) {
        return { reason: 'SQL_EXTERNAL_DATA_SOURCE_ERROR', databaseErrorCode, databaseErrorMessage }
    }
    if (
        hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_STATEMENT_TIMEOUT_ERROR_NUMBERS, database, code, 'timeout') ||
        hasMySqlSemanticErrorNumber(errorNumber, MYSQL_STATEMENT_TIMEOUT_ERROR_NUMBERS, database, code, 'timeout')
    ) {
        return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'statement' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_CONNECTION_TIMEOUT_ERROR_NUMBERS, database, code, 'timeout')) {
        return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'connection' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_CONNECTION_ERROR_NUMBERS, database, code, 'connection')) {
        return { reason: 'SQL_CONNECTION_ERROR', databaseErrorCode, databaseErrorMessage, errorType: getConnectionErrorTypeFromNumber(errorNumber) }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_RESOURCE_CONNECTION_ERROR_NUMBERS, database, code, 'resource_connections')) {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'connections' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_RESOURCE_MEMORY_ERROR_NUMBERS, database, code, 'resource_memory')) {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'memory' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_RESOURCE_DISK_ERROR_NUMBERS, database, code, 'resource_disk')) {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'disk' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_RESOURCE_LIMIT_ERROR_NUMBERS, database, code, 'resource_limit')) {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_RESOURCE_PARAMETERS_ERROR_NUMBERS, database, code, 'resource_parameters')) {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'parameters' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_RESOURCE_STATEMENT_ELEMENTS_ERROR_NUMBERS, database, code, 'resource_statement_elements')) {
        return {
            reason: 'SQL_RESOURCE_LIMIT_REACHED',
            databaseErrorCode,
            databaseErrorMessage,
            resourceType: 'statement elements',
            limit: extractMySqlLimit(message),
        }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_RESOURCE_STATEMENT_LENGTH_ERROR_NUMBERS, database, code, 'resource_statement_length')) {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'statement length' }
    }
    if (
        hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_RESOURCE_STATEMENT_COMPLEXITY_ERROR_NUMBERS, database, code, 'resource_statement_complexity')
    ) {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'statement complexity' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_IO_READ_ERROR_NUMBERS, database, code, 'io_read')) {
        return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'read' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_IO_WRITE_ERROR_NUMBERS, database, code, 'io_write')) {
        return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'write' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_IO_CLOSE_ERROR_NUMBERS, database, code, 'io_close')) {
        return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'close' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_IO_DELETE_ERROR_NUMBERS, database, code, 'io_delete')) {
        return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'delete' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_IO_LOCK_ERROR_NUMBERS, database, code, 'io_lock')) {
        return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'lock' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_IO_UNLOCK_ERROR_NUMBERS, database, code, 'io_unlock')) {
        return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'unlock' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_IO_FILE_STAT_ERROR_NUMBERS, database, code, 'io_file_stat')) {
        return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'file stat' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_IO_FILE_NOT_FOUND_ERROR_NUMBERS, database, code, 'io_file_not_found')) {
        return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'file not found' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_IO_ACCESS_ERROR_NUMBERS, database, code, 'io_access')) {
        return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'access' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_IO_FSYNC_ERROR_NUMBERS, database, code, 'io_fsync')) {
        return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'fsync' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_IO_SEEK_ERROR_NUMBERS, database, code, 'io_seek')) {
        return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'seek' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_IO_PATH_ERROR_NUMBERS, database, code, 'io_path')) {
        return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'path' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_CONFIGURATION_ERROR_NUMBERS, database, code, 'configuration')) {
        return { reason: 'SQL_CONFIGURATION_ERROR', databaseErrorCode, databaseErrorMessage, configurationErrorType: 'runtime parameter' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_DATABASE_CORRUPTED_ERROR_NUMBERS, database, code, 'database_corrupted')) {
        return { reason: 'SQL_DATABASE_CORRUPTED', databaseErrorCode, databaseErrorMessage, corruptionType: getCorruptionTypeFromNumber(errorNumber) }
    }
    if (hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_SEQUENCE_CORRUPTED_ERROR_NUMBERS, database, code, 'sequence_corrupted')) {
        return { reason: 'SQL_DATABASE_CORRUPTED', databaseErrorCode, databaseErrorMessage, corruptionType: 'sequence' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_READ_ONLY_ERROR_NUMBERS, database, code, 'read_only')) {
        return { reason: 'SQL_READ_ONLY_VIOLATION', databaseErrorCode, databaseErrorMessage }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_FEATURE_NOT_SUPPORTED_ERROR_NUMBERS, database, code, 'feature_not_supported')) {
        return { reason: 'SQL_FEATURE_NOT_SUPPORTED', databaseErrorCode, databaseErrorMessage }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_INVALID_DEFINITION_ERROR_NUMBERS, database, code, 'invalid_definition')) {
        return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'invalid definition' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_INVALID_REFERENCE_ERROR_NUMBERS, database, code, 'invalid_reference')) {
        return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'invalid reference' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_INVALID_GROUPING_ERROR_NUMBERS, database, code, 'invalid_grouping')) {
        return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'invalid grouping' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_INVALID_IDENTIFIER_ERROR_NUMBERS, database, code, 'invalid_identifier')) {
        return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'invalid identifier' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_INVALID_STATEMENT_CONTEXT_ERROR_NUMBERS, database, code, 'invalid_statement_context')) {
        return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'invalid statement context' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_TRANSACTION_DEADLOCK_ERROR_NUMBERS, database, code, 'transaction_deadlock')) {
        return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'deadlock' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_TRANSACTION_TIMEOUT_ERROR_NUMBERS, database, code, 'transaction_timeout')) {
        return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'lock' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_TRANSACTION_ACTIVE_ERROR_NUMBERS, database, code, 'transaction_active')) {
        return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'active transaction' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_TRANSACTION_ROLLBACK_ERROR_NUMBERS, database, code, 'transaction_rollback')) {
        return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'transaction rolled back' }
    }
    if (
        hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_TRANSACTION_OUTCOME_UNKNOWN_ERROR_NUMBERS, database, code, 'transaction_outcome_unknown')
    ) {
        return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'outcome unknown' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_CURSOR_INVALID_STATE_ERROR_NUMBERS, database, code, 'cursor_invalid_state')) {
        return { reason: 'SQL_OBJECT_STATE_ERROR', databaseErrorCode, databaseErrorMessage, objectType: 'cursor', objectStateErrorType: 'invalid state' }
    }
    if (hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_WRONG_OBJECT_TYPE_ERROR_NUMBERS, database, code, 'wrong_object_type')) {
        return {
            reason: 'SQL_OBJECT_STATE_ERROR',
            databaseErrorCode,
            databaseErrorMessage,
            objectType: getWrongObjectTypeFromNumber(errorNumber),
            objectName: extractQuotedName(message),
            objectStateErrorType: 'wrong object type',
        }
    }
    if (hasMariaDBSemanticErrorNumber(errorNumber, ErrorCodes.MARIADB_OBJECT_INVALID_STATE_ERROR_NUMBERS, database, code, 'object_invalid_state')) {
        return {
            reason: 'SQL_OBJECT_STATE_ERROR',
            databaseErrorCode,
            databaseErrorMessage,
            objectName: extractQuotedName(message),
            objectStateErrorType: 'invalid state',
        }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, ErrorCodes.MYSQL_API_MISUSE_ERROR_NUMBERS, database, code, 'api_misuse')) {
        return { reason: 'SQL_INTERNAL_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'api misuse' }
    }
    if (errorNumber === 1317) {
        return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'cancelled' }
    }
    if (hasMySqlSemanticErrorNumber(errorNumber, MYSQL_DEPENDENT_OBJECTS_STILL_EXIST_ERROR_NUMBERS, database, code, 'object_invalid_state')) {
        return { reason: 'SQL_OBJECT_STATE_ERROR', databaseErrorCode, databaseErrorMessage, objectStateErrorType: 'dependent objects still exist' }
    }

    return undefined
}

/** The meaning of a group of error numbers, used to check that the name of an error fits the group it is found in. */
type SemanticErrorCategory =
    | 'ambiguous_identifier'
    | 'api_misuse'
    | 'authentication'
    | 'authorization'
    | 'cardinality'
    | 'check'
    | 'configuration'
    | 'connection'
    | 'cursor_invalid_state'
    | 'database_corrupted'
    | 'external_data_source'
    | 'feature_not_supported'
    | 'foreign_key'
    | 'invalid_definition'
    | 'invalid_encoding'
    | 'invalid_format'
    | 'invalid_grouping'
    | 'invalid_identifier'
    | 'invalid_json'
    | 'invalid_parameter'
    | 'invalid_regular_expression'
    | 'invalid_reference'
    | 'invalid_statement_context'
    | 'invalid_value'
    | 'io_access'
    | 'io_close'
    | 'io_delete'
    | 'io_file_not_found'
    | 'io_file_stat'
    | 'io_fsync'
    | 'io_lock'
    | 'io_path'
    | 'io_read'
    | 'io_seek'
    | 'io_unlock'
    | 'io_write'
    | 'not_null'
    | 'object_already_exists'
    | 'object_invalid_state'
    | 'object_not_found'
    | 'out_of_range'
    | 'permission'
    | 'read_only'
    | 'resource_connections'
    | 'resource_disk'
    | 'resource_limit'
    | 'resource_parameters'
    | 'resource_statement_elements'
    | 'resource_statement_length'
    | 'resource_statement_complexity'
    | 'resource_memory'
    | 'routine'
    | 'sequence_corrupted'
    | 'sequence_limit'
    | 'syntax'
    | 'timeout'
    | 'too_long'
    | 'transaction_active'
    | 'transaction_deadlock'
    | 'transaction_outcome_unknown'
    | 'transaction_rollback'
    | 'transaction_timeout'
    | 'unique'
    | 'wrong_object_type'

/**
 * Whether the error number belongs to the group of numbers given with the meaning of the group. It does when the name
 * of the error given fits the category; otherwise, without the engine, when the number has a single name among the
 * catalogs of both engines; with the engine, when the number has a name on that engine and, if both engines use the
 * number for different errors, that name fits the category.
 */
function hasMySqlSemanticErrorNumber(
    errorNumber: number,
    errorNumbers: Set<number>,
    database: DatabaseType | undefined,
    code: string,
    category: SemanticErrorCategory,
): boolean {
    if (!errorNumbers.has(errorNumber)) {
        return false
    }
    if (isCodeCompatibleWithSemanticCategory(code, category)) {
        return true
    }
    if (!database) {
        return getMySqlMariaDBErrorCodeName(errorNumber) !== undefined
    }

    const activeCode = getMySqlMariaDBErrorCodeName(errorNumber, database)
    if (!activeCode) {
        return false
    }
    if (!isCollidingErrorNumber(errorNumber)) {
        return true
    }
    return isCodeCompatibleWithSemanticCategory(activeCode, category)
}

/**
 * Whether the error number belongs to a group of numbers of MariaDB with the meaning of the group. On MariaDB it does
 * when MariaDB names the number or the name of the error given fits the category; on MySQL, only when both engines give
 * the number the same name; without the engine, when the name given fits the category or the number has a single name
 * among the catalogs of both engines.
 */
function hasMariaDBSemanticErrorNumber(
    errorNumber: number,
    errorNumbers: Set<number>,
    database: DatabaseType | undefined,
    code: string,
    category: SemanticErrorCategory,
): boolean {
    if (!errorNumbers.has(errorNumber)) {
        return false
    }
    if (database === 'mariaDB') {
        return getMySqlMariaDBErrorCodeName(errorNumber, 'mariaDB') !== undefined || isCodeCompatibleWithSemanticCategory(code, category)
    }
    if (database === 'mySql') {
        const mySqlCode = getMySqlMariaDBErrorCodeName(errorNumber, 'mySql')
        const mariaDBCode = getMySqlMariaDBErrorCodeName(errorNumber, 'mariaDB')
        return !!mySqlCode && mySqlCode === mariaDBCode
    }
    if (isCodeCompatibleWithSemanticCategory(code, category)) {
        return true
    }
    return getMySqlMariaDBErrorCodeName(errorNumber) !== undefined
}

/**
 * Whether MySQL and MariaDB give the number different names, so it may be a different error on each; the numbers in
 * `MYSQL_MARIADB_RENAMED_ERROR_NUMBERS`, renamed but with the same meaning, don't count.
 */
function isCollidingErrorNumber(errorNumber: number): boolean {
    if (MYSQL_MARIADB_RENAMED_ERROR_NUMBERS.has(errorNumber)) {
        return false
    }
    const mySqlCode = getMySqlMariaDBErrorCodeName(errorNumber, 'mySql')
    const mariaDBCode = getMySqlMariaDBErrorCodeName(errorNumber, 'mariaDB')
    return !!mySqlCode && !!mariaDBCode && mySqlCode !== mariaDBCode
}

/**
 * Whether the name of an error has a word that fits the category (`DUP` or `UNIQUE` for `unique`); `false` for an empty
 * name.
 */
function isCodeCompatibleWithSemanticCategory(code: string, category: SemanticErrorCategory): boolean {
    const upperCode = code.toUpperCase()
    if (!upperCode) {
        return false
    }

    switch (category) {
        case 'ambiguous_identifier':
            return upperCode.includes('AMBIGUOUS') || upperCode.includes('DUP') || upperCode.includes('DUPLICATE')
        case 'api_misuse':
            return upperCode.startsWith('CR_') || upperCode.includes('COMMAND') || upperCode.includes('PACKET') || upperCode.includes('SYNC')
        case 'authentication':
            return upperCode.includes('AUTH') || upperCode.includes('PASSWORD') || upperCode.includes('USER_IS_BLOCKED')
        case 'authorization':
        case 'permission':
            return (
                upperCode.includes('ACCESS_DENIED') ||
                upperCode.includes('PRIVILEGE') ||
                upperCode.includes('PERMISSION') ||
                upperCode.includes('ACCOUNT_HAS_BEEN_LOCKED') ||
                upperCode.includes('LOAD_INFILE_CAPABILITY_DISABLED')
            )
        case 'cardinality':
            return (
                upperCode.includes('CARDINALITY') ||
                upperCode.includes('WRONG_NUMBER') ||
                upperCode.includes('WRONG_LIST') ||
                upperCode.includes('COL_WRONG_LIST')
            )
        case 'check':
            return upperCode.includes('CHECK_CONSTRAINT') || upperCode.includes('CONSTRAINT_FAILED')
        case 'configuration':
            return (
                upperCode.includes('CONFIG') ||
                upperCode.includes('VARIABLE') ||
                upperCode.includes('OPTION') ||
                upperCode.includes('PERSIST') ||
                upperCode.includes('CF_') ||
                upperCode.includes('TRANSPORT')
            )
        case 'connection':
            return (
                upperCode.includes('CONNECTION') ||
                upperCode.includes('CONNECT') ||
                upperCode.includes('SOCKET') ||
                upperCode.includes('HANDSHAKE') ||
                upperCode.includes('SERVER_LOST') ||
                upperCode.includes('SERVER_GONE') ||
                upperCode.includes('NET_READ') ||
                upperCode.includes('NET_WRITE')
            )
        case 'cursor_invalid_state':
            return upperCode.includes('CURSOR')
        case 'database_corrupted':
            return upperCode.includes('CORRUPT') || upperCode.includes('INCONSISTENCY') || upperCode.includes('METADATA')
        case 'external_data_source':
            return (
                upperCode.includes('REPLICA') ||
                upperCode.includes('SOURCE') ||
                upperCode.includes('SLAVE') ||
                upperCode.includes('MASTER') ||
                upperCode.includes('GTID') ||
                upperCode.includes('RPL') ||
                upperCode.includes('BINLOG') ||
                upperCode.includes('GROUP_REPLICATION') ||
                upperCode.startsWith('CR_PROBE_')
            )
        case 'feature_not_supported':
            return (
                upperCode.includes('NOT_SUPPORTED') ||
                upperCode.includes('UNSUPPORTED') ||
                upperCode.includes('NOT_IMPLEMENTED') ||
                upperCode.includes('DISABLED') ||
                upperCode.includes('PROHIBITED')
            )
        case 'foreign_key':
            return upperCode.includes('FOREIGN') || upperCode.includes('REFERENCED')
        case 'invalid_definition':
            return (
                upperCode.includes('DEFAULT') ||
                upperCode.includes('DEFINITION') ||
                upperCode.includes('WINDOW') ||
                upperCode.includes('FRAME') ||
                upperCode.includes('PARTITION') ||
                upperCode.includes('PERIOD') ||
                upperCode.includes('VERS') ||
                upperCode.includes('PRIMARY_KEY') ||
                upperCode.includes('RECURSIVE') ||
                upperCode.includes('NTILE') ||
                upperCode.includes('TABLE_NO_PRIMARY_KEY')
            )
        case 'invalid_encoding':
            return upperCode.includes('ENCODING') || upperCode.includes('CHARSET') || upperCode.includes('COLLATION')
        case 'invalid_format':
            return (
                upperCode.includes('FORMAT') ||
                upperCode.includes('SFORMAT') ||
                upperCode.includes('COMPRESSION_METHOD') ||
                upperCode.includes('TIMESTAMP_FORMAT')
            )
        case 'invalid_grouping':
            return upperCode.includes('GROUP') || upperCode.includes('SUM_FUNC') || upperCode.includes('WINDOW_FUNC')
        case 'invalid_identifier':
            return (
                upperCode.includes('IDENT') ||
                upperCode.includes('VARIABLE') ||
                upperCode.includes('STRUCTURED') ||
                upperCode.includes('FIELD') ||
                upperCode.includes('COLUMN')
            )
        case 'invalid_json':
            return upperCode.includes('JSON') || upperCode.includes('GEOJSON')
        case 'invalid_regular_expression':
            return upperCode.includes('REGEXP')
        case 'invalid_parameter':
            return (
                upperCode.includes('PARAM') ||
                upperCode.includes('ARGUMENT') ||
                upperCode.includes('PLACEHOLDER') ||
                upperCode.includes('BIND') ||
                upperCode.includes('COUNT') ||
                upperCode.includes('BAD_REPLICA_UNTIL_COND') ||
                upperCode.includes('BAD_SLAVE_UNTIL_COND')
            )
        case 'invalid_reference':
            return (
                upperCode.includes('REF') ||
                upperCode.includes('REFERENCE') ||
                upperCode.includes('RECURSIVE') ||
                upperCode.includes('UNINIT') ||
                upperCode.includes('NOT_EMPTY')
            )
        case 'invalid_statement_context':
            return (
                upperCode.includes('CONTEXT') ||
                upperCode.includes('COMMAND') ||
                upperCode.includes('PLACEMENT') ||
                upperCode.includes('NOT_ALLOWED') ||
                upperCode.includes('ONLY_ONCE') ||
                upperCode.includes('NEED_REBUILD')
            )
        case 'invalid_value':
            return (
                upperCode.includes('VALUE') ||
                upperCode.includes('WRONG') ||
                upperCode.includes('ILLEGAL') ||
                upperCode.includes('ARGUMENT') ||
                upperCode.includes('TYPE') ||
                upperCode.includes('TRUNCATED') ||
                upperCode.includes('PARAMETER_DATA') ||
                upperCode.includes('KEYS_OUT_OF_ORDER') ||
                upperCode.includes('OVERLAPPING_KEYS') ||
                upperCode.includes('TTL') ||
                upperCode.includes('GIS') ||
                upperCode.includes('GEOMETRY')
            )
        case 'io_access':
            return upperCode.includes('ACCESS')
        case 'io_close':
            return upperCode.includes('CLOSE')
        case 'io_delete':
            return upperCode.includes('DELETE') || upperCode.includes('REMOVE')
        case 'io_file_not_found':
            return upperCode.includes('FILE') && (upperCode.includes('NOT_FOUND') || upperCode.includes('MISSING') || upperCode.includes('NO_SUCH'))
        case 'io_file_stat':
            return upperCode.includes('STAT')
        case 'io_fsync':
            return upperCode.includes('FSYNC')
        case 'io_lock':
            return upperCode.includes('LOCK')
        case 'io_path':
            return upperCode.includes('PATH') || upperCode.includes('DIR')
        case 'io_read':
            return hasSymbolWord(upperCode, 'READ')
        case 'io_seek':
            return upperCode.includes('SEEK')
        case 'io_unlock':
            return upperCode.includes('UNLOCK')
        case 'io_write':
            return hasSymbolWord(upperCode, 'WRITE')
        case 'not_null':
            return upperCode.includes('NOT_NULL') || upperCode.includes('NULL_TO_NOTNULL')
        case 'object_already_exists':
            return (
                upperCode.includes('ALREADY_EXISTS') ||
                upperCode.includes('CREATE_EXISTS') ||
                upperCode.includes('TABLE_EXISTS') ||
                upperCode.includes('PLUGIN_INSTALLED')
            )
        case 'object_invalid_state':
            return (
                upperCode.includes('ALREADY') ||
                upperCode.includes('ACTIVE') ||
                upperCode.includes('NOT_RUNNING') ||
                upperCode.includes('WRONG_STAGE') ||
                upperCode.includes('SEQUENCE_ACCESS') ||
                upperCode.includes('CANT_MODIFY')
            )
        case 'object_not_found':
            return isObjectNotFoundSymbol(upperCode)
        case 'out_of_range':
            return (
                upperCode.includes('OUT_OF_RANGE') ||
                upperCode.includes('OVERFLOW') ||
                upperCode.includes('TOO_BIG') ||
                upperCode.includes('INVALID_LATITUDE') ||
                upperCode.includes('INVALID_LONGITUDE') ||
                upperCode.includes('INVALID_HEIGHT') ||
                upperCode.includes('INVALID_SCALING') ||
                upperCode.includes('INVALID_ZONE') ||
                upperCode.includes('PART_WRONG_VALUE')
            )
        case 'read_only':
            return upperCode.includes('READ_ONLY') || upperCode.includes('READONLY')
        case 'resource_connections':
            return upperCode.includes('CONNECTION') || upperCode.includes('TOO_MANY_USER_CONNECTIONS')
        case 'resource_disk':
            return upperCode.includes('DISK') || upperCode.includes('FILE_FULL') || upperCode.includes('INDEX_FILE_FULL')
        case 'resource_limit':
            return (
                upperCode.includes('TOO_MANY') ||
                upperCode.includes('LIMIT') ||
                upperCode.includes('EXCEEDS') ||
                upperCode.includes('TOO_BIG') ||
                upperCode.includes('TOO_LARGE')
            )
        case 'resource_parameters':
            return upperCode.includes('MANY_PARAM')
        case 'resource_statement_elements':
            return upperCode.includes('TOO_MANY')
        case 'resource_statement_length':
            return upperCode.includes('TOO_LONG') || upperCode.includes('TOO_LARGE') || upperCode.includes('TOO_BIG')
        case 'resource_statement_complexity':
            return upperCode.includes('NESTING') || upperCode.includes('STACK_OVERRUN')
        case 'resource_memory':
            return upperCode.includes('MEMORY') || upperCode.includes('OUT_OF_MEMORY')
        case 'routine':
            return (
                upperCode.includes('ROUTINE') ||
                upperCode.includes('FUNCTION') ||
                upperCode.includes('STD_LOGIC') ||
                upperCode.includes('STD_RUNTIME') ||
                upperCode.includes('EVALUATING_EXPRESSION') ||
                upperCode.includes('CALCULATING_DEFAULT_VALUE') ||
                upperCode.includes('SFORMAT')
            )
        case 'sequence_corrupted':
            return upperCode.includes('SEQUENCE_INVALID')
        case 'sequence_limit':
            return upperCode.includes('SEQUENCE_RUN_OUT')
        case 'syntax':
            return upperCode.includes('SYNTAX') || upperCode.includes('PARSE')
        case 'timeout':
        case 'transaction_timeout':
            return upperCode.includes('TIMEOUT') || upperCode.includes('TIMEDOUT') || upperCode.includes('INTERRUPTED')
        case 'too_long':
            return upperCode.includes('TOO_LONG') || upperCode.includes('LENGTH') || upperCode.includes('OVERLONG') || upperCode.includes('MAX_SIZE')
        case 'transaction_active':
            return upperCode.includes('TRANSACTION') || upperCode.includes('CONSISTENT_SNAPSHOT') || upperCode.includes('SKIP_REPLICATION')
        case 'transaction_deadlock':
            return upperCode.includes('DEADLOCK')
        case 'transaction_outcome_unknown':
            return upperCode.includes('OUTCOME') || upperCode.includes('UNKNOWN')
        case 'transaction_rollback':
            return upperCode.includes('ROLLBACK') || upperCode.includes('ROLLED_BACK')
        case 'unique':
            return upperCode.includes('DUP') || upperCode.includes('UNIQUE')
        case 'wrong_object_type':
            return upperCode.includes('NOT_SEQUENCE') || upperCode.includes('IT_IS_A_VIEW') || upperCode.includes('VERS_NOT_VERSIONED')
    }
    return false
}

/**
 * Gives the reason of the names of errors of MariaDB handled one by one, before the groups of numbers, or `undefined`
 * for the others.
 */
function getMariaDBSpecificSymbolReasonFromNumber(
    upperCode: string,
    databaseErrorCode: TsSqlDatabaseErrorCode | undefined,
    databaseErrorMessage: string | undefined,
    message: string,
): TsSqlErrorReasonWithNumber | undefined {
    switch (upperCode) {
        case 'ER_CHECKREAD':
            // The row changed since the snapshot of the transaction was taken (innodb_snapshot_isolation)
            return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'serialization failure' }
        case 'ER_CONSTRAINT_FAILED':
            return {
                reason: 'SQL_CONSTRAINT_VIOLATED',
                databaseErrorCode,
                databaseErrorMessage,
                constraintType: 'check',
                constraintName: extractKeyName(message),
                tableName: extractCheckTableName(message),
            }
        case 'ER_INNODB_AUTOEXTEND_SIZE_OUT_OF_RANGE':
            return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'out of range' }
        case 'ER_NOT_AGGREGATE_FUNCTION':
        case 'ER_INVALID_AGGREGATE_FUNCTION':
            return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'invalid statement context' }
        case 'ER_VERS_NOT_VERSIONED':
            return {
                reason: 'SQL_OBJECT_STATE_ERROR',
                databaseErrorCode,
                databaseErrorMessage,
                objectType: 'table',
                objectName: extractQuotedName(message),
                objectStateErrorType: 'wrong object type',
            }
        case 'ER_MISSING':
            return { reason: 'SQL_INVALID_PARAMETER', databaseErrorCode, databaseErrorMessage, parameterErrorType: 'missing' }
        case 'ER_VERS_PERIOD_COLUMNS':
            return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'invalid definition' }
    }

    return undefined
}

/**
 * Gives the reason of the SQLSTATE, the codes handled one by one first and then their class (the first two characters),
 * or `undefined` when there is none, it is the generic `HY000`, or it isn't handled.
 */
function getMySqlMariaDBErrorReasonFromSqlState(
    sqlState: string,
    databaseErrorCode: TsSqlDatabaseErrorCode | undefined,
    databaseErrorMessage: string | undefined,
    message: string,
): TsSqlErrorReasonWithNumber | undefined {
    if (!sqlState || sqlState === 'HY000') {
        return undefined
    }

    switch (sqlState) {
        case '45000':
            // unhandled user-defined exception: SIGNAL with an MYSQL_ERRNO of its own
            return { reason: 'SQL_USER_DEFINED_ERROR', databaseErrorCode, databaseErrorMessage }
        case '01000':
        case '01S00':
        case '01S01':
        case '02000':
            return { reason: 'SQL_INTERNAL_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'engine internal' }
        case '0A000':
            return { reason: 'SQL_FEATURE_NOT_SUPPORTED', databaseErrorCode, databaseErrorMessage }
        case '0K000':
        case '0Z002':
            return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'invalid statement context' }
        case '20000':
            return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'case not found' }
        case '22001':
            return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'too long', columnName: extractQuotedName(message) }
        case '22003':
        case '22008':
        case '2201E':
        case '22S02':
        case '22S03':
            return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'out of range' }
        case '22004':
            return {
                reason: 'SQL_INVALID_VALUE',
                databaseErrorCode,
                databaseErrorMessage,
                errorType: 'null not allowed',
                columnName: extractQuotedName(message),
            }
        case '22007':
            return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'invalid format' }
        case '22012':
            return { reason: 'SQL_DIVISION_BY_ZERO', databaseErrorCode, databaseErrorMessage }
        case '22018':
        case '22032':
            return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'invalid json', columnName: extractQuotedName(message) }
        case '22023':
        case '22034':
        case '22035':
        case '2203F':
        case '22S00':
        case '22S01':
        case '22S04':
        case '22S05':
        case 'SR000':
        case 'SR002':
        case 'SR003':
        case 'SR006':
        case 'SU001':
            return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'invalid value' }
        case '23000':
            return getConstraintReasonFromMessage(message, databaseErrorCode, databaseErrorMessage)
        case '24000':
            return { reason: 'SQL_OBJECT_STATE_ERROR', databaseErrorCode, databaseErrorMessage, objectType: 'cursor', objectStateErrorType: 'invalid state' }
        case '25000':
        case '25001':
            return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'active transaction' }
        case '25006':
            return { reason: 'SQL_READ_ONLY_VIOLATION', databaseErrorCode, databaseErrorMessage }
        case '2F003':
        case '2F005':
            return { reason: 'SQL_ROUTINE_ERROR', databaseErrorCode, databaseErrorMessage }
        case '35000':
            return { reason: 'SQL_INVALID_PARAMETER', databaseErrorCode, databaseErrorMessage, parameterErrorType: 'invalid index' }
        case '3D000':
        case '42Y07':
            return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'database', objectName: extractQuotedName(message) }
        case '40000':
            return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'transaction rolled back' }
        case '40001':
            return message.toLowerCase().includes('deadlock')
                ? { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'deadlock' }
                : { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'serialization failure' }
        case '42000':
            return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage }
        case '42S01':
            return {
                reason: 'SQL_OBJECT_ALREADY_EXISTS',
                databaseErrorCode,
                databaseErrorMessage,
                objectType: 'table or view',
                objectName: extractQuotedName(message),
                tableName: extractQuotedName(message),
            }
        case '42S02':
            return {
                reason: 'SQL_OBJECT_NOT_FOUND',
                databaseErrorCode,
                databaseErrorMessage,
                objectType: 'table or view',
                objectName: extractQuotedName(message),
                tableName: extractQuotedName(message),
            }
        case '42S12':
            return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'index', objectName: extractQuotedName(message) }
        case '42S21':
            return {
                reason: 'SQL_OBJECT_ALREADY_EXISTS',
                databaseErrorCode,
                databaseErrorMessage,
                objectType: 'column',
                columnName: extractQuotedName(message),
                objectName: extractQuotedName(message),
            }
        case '42S22':
            return {
                reason: 'SQL_OBJECT_NOT_FOUND',
                databaseErrorCode,
                databaseErrorMessage,
                objectType: 'column',
                columnName: extractQuotedName(message),
                objectName: extractQuotedName(message),
            }
        case '70100':
            return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'cancelled' }
        case 'HY001':
            return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'memory' }
        case 'SR001':
            return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectName: extractQuotedName(message) }
        case 'SR004':
            return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectName: extractQuotedName(message) }
        case 'SR005':
            return { reason: 'SQL_OBJECT_STATE_ERROR', databaseErrorCode, databaseErrorMessage, objectStateErrorType: 'dependent objects still exist' }
        case 'XA100':
            return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'transaction rolled back' }
        case 'XA102':
            return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'deadlock' }
        case 'XA106':
            return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'transaction' }
        case 'XAE03':
        case 'XAE07':
        case 'XAE09':
            return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'invalid state' }
        case 'XAE04':
        case 'XAE05':
        case 'XAE08':
            return { reason: 'SQL_INVALID_PARAMETER', databaseErrorCode, databaseErrorMessage, parameterErrorType: 'invalid value' }
    }

    if (sqlState.startsWith('08')) {
        return { reason: 'SQL_CONNECTION_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'connection lost' }
    }
    if (sqlState.startsWith('21')) {
        return { reason: 'SQL_CARDINALITY_VIOLATION', databaseErrorCode, databaseErrorMessage }
    }
    if (sqlState.startsWith('22')) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'invalid value' }
    }
    if (sqlState.startsWith('23')) {
        return getConstraintReasonFromMessage(message, databaseErrorCode, databaseErrorMessage)
    }
    if (sqlState.startsWith('28')) {
        return { reason: 'SQL_AUTHENTICATION_ERROR', databaseErrorCode, databaseErrorMessage }
    }
    if (sqlState.startsWith('42')) {
        return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage }
    }

    return undefined
}

/**
 * Gives the reason from the words of the name of an `ER_` error, or `undefined` when the name doesn't start with `ER_`
 * or none of its words is known.
 */
function getMySqlMariaDBErrorReasonFromSymbol(
    code: string,
    databaseErrorCode: TsSqlDatabaseErrorCode | undefined,
    databaseErrorMessage: string | undefined,
    message: string,
): TsSqlErrorReasonWithNumber | undefined {
    if (!code) {
        return undefined
    }

    const upperCode = code.toUpperCase()
    if (!upperCode.startsWith('ER_')) {
        return undefined
    }

    if (upperCode.includes('DUP') || upperCode.includes('UNIQUE')) {
        return { reason: 'SQL_CONSTRAINT_VIOLATED', databaseErrorCode, databaseErrorMessage, constraintType: 'unique', ...extractUniqueKeyNames(message) }
    }
    if (upperCode.includes('FOREIGN') || upperCode.includes('REFERENCED')) {
        return {
            reason: 'SQL_CONSTRAINT_VIOLATED',
            databaseErrorCode,
            databaseErrorMessage,
            constraintType: 'foreign key',
            constraintName: extractKeyName(message),
            tableName: extractConstraintTableName(message),
            columnName: extractForeignKeyColumnName(message),
        }
    }
    if (upperCode.includes('CHECK_CONSTRAINT') || upperCode.includes('CONSTRAINT_FAILED')) {
        return {
            reason: 'SQL_CONSTRAINT_VIOLATED',
            databaseErrorCode,
            databaseErrorMessage,
            constraintType: 'check',
            constraintName: extractKeyName(message),
            tableName: extractCheckTableName(message),
        }
    }
    if (upperCode.includes('SEQUENCE_RUN_OUT')) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'sequence limit' }
    }
    if (upperCode.includes('NOT_SEQUENCE') || upperCode.includes('IT_IS_A_VIEW')) {
        return {
            reason: 'SQL_OBJECT_STATE_ERROR',
            databaseErrorCode,
            databaseErrorMessage,
            objectStateErrorType: 'wrong object type',
            objectName: extractQuotedName(message),
        }
    }
    if (isObjectNotFoundSymbol(upperCode)) {
        return getObjectNotFoundFromSymbol(upperCode, databaseErrorCode, databaseErrorMessage, message)
    }
    if (upperCode.includes('ALREADY_EXISTS') || upperCode.includes('CREATE_EXISTS') || upperCode.includes('TABLE_EXISTS')) {
        return getObjectAlreadyExistsFromSymbol(upperCode, databaseErrorCode, databaseErrorMessage, message)
    }
    if (upperCode.includes('ACCESS_DENIED') || upperCode.includes('AUTH')) {
        return upperCode.includes('AUTH')
            ? { reason: 'SQL_AUTHENTICATION_ERROR', databaseErrorCode, databaseErrorMessage }
            : { reason: 'SQL_PERMISSION_DENIED', databaseErrorCode, databaseErrorMessage }
    }
    if (upperCode.includes('TIMEOUT') || upperCode.includes('INTERRUPTED') || upperCode.includes('CANCELED')) {
        return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: upperCode.includes('LOCK') ? 'lock' : 'connection' }
    }
    if (upperCode.includes('READ_ONLY') || upperCode.includes('READONLY')) {
        return { reason: 'SQL_READ_ONLY_VIOLATION', databaseErrorCode, databaseErrorMessage }
    }
    if (upperCode.includes('OUT_OF_MEMORY') || upperCode.includes('OUTOFMEMORY')) {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'memory' }
    }
    if (upperCode.includes('DISK_FULL') || upperCode.includes('FILE_FULL')) {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'disk' }
    }
    if (
        upperCode.includes('CONNECTION') ||
        upperCode.includes('SOCKET') ||
        upperCode.includes('HANDSHAKE') ||
        upperCode.includes('SERVER_LOST') ||
        upperCode.includes('SERVER_GONE')
    ) {
        return { reason: 'SQL_CONNECTION_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'connection lost' }
    }
    if (upperCode.includes('SYNTAX') || upperCode.includes('PARSE')) {
        return { reason: 'SQL_SYNTAX_ERROR', databaseErrorCode, databaseErrorMessage }
    }
    if (upperCode.includes('NOT_SUPPORTED') || upperCode.includes('NOT_IMPLEMENTED')) {
        return { reason: 'SQL_FEATURE_NOT_SUPPORTED', databaseErrorCode, databaseErrorMessage }
    }

    return undefined
}

/** Gives the reason from known texts of the message, or `undefined` when there is no message or none is in it. */
function getMySqlMariaDBErrorReasonFromMessage(
    message: string,
    databaseErrorCode: TsSqlDatabaseErrorCode | undefined,
    databaseErrorMessage: string | undefined,
): TsSqlErrorReasonWithNumber | undefined {
    const lower = message.toLowerCase()
    if (!lower) {
        return undefined
    }

    if (lower.includes('duplicate entry') || lower.includes('duplicate key') || lower.includes('unique constraint')) {
        return { reason: 'SQL_CONSTRAINT_VIOLATED', databaseErrorCode, databaseErrorMessage, constraintType: 'unique', ...extractUniqueKeyNames(message) }
    }
    if (lower.includes('foreign key constraint')) {
        return {
            reason: 'SQL_CONSTRAINT_VIOLATED',
            databaseErrorCode,
            databaseErrorMessage,
            constraintType: 'foreign key',
            constraintName: extractKeyName(message),
            tableName: extractConstraintTableName(message),
            columnName: extractForeignKeyColumnName(message),
        }
    }
    if (lower.includes('cannot be null') || lower.includes('not null')) {
        return {
            reason: 'SQL_CONSTRAINT_VIOLATED',
            databaseErrorCode,
            databaseErrorMessage,
            constraintType: 'not null',
            columnName: extractQuotedName(message),
            tableName: extractMessageTableName(message),
        }
    }
    if (lower.includes('check constraint')) {
        return {
            reason: 'SQL_CONSTRAINT_VIOLATED',
            databaseErrorCode,
            databaseErrorMessage,
            constraintType: 'check',
            constraintName: extractKeyName(message),
            tableName: extractCheckTableName(message),
        }
    }
    if (lower.includes('unknown database') || lower.includes('no database selected')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'database', objectName: extractQuotedName(message) }
    }
    if (lower.includes('table') && (lower.includes("doesn't exist") || lower.includes('unknown table'))) {
        return {
            reason: 'SQL_OBJECT_NOT_FOUND',
            databaseErrorCode,
            databaseErrorMessage,
            objectType: 'table or view',
            objectName: extractQuotedName(message),
            tableName: extractQuotedName(message),
        }
    }
    if (lower.includes('unknown column')) {
        return {
            reason: 'SQL_OBJECT_NOT_FOUND',
            databaseErrorCode,
            databaseErrorMessage,
            objectType: 'column',
            columnName: extractQuotedName(message),
            objectName: extractQuotedName(message),
        }
    }
    if (lower.includes('already exists')) {
        return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectName: extractQuotedName(message) }
    }
    if (lower.includes('ambiguous')) {
        return {
            reason: 'SQL_AMBIGUOUS_IDENTIFIER',
            databaseErrorCode,
            databaseErrorMessage,
            identifier: extractQuotedName(message),
            identifierErrorType: 'ambiguous',
        }
    }
    if (lower.includes('syntax')) {
        return { reason: 'SQL_SYNTAX_ERROR', databaseErrorCode, databaseErrorMessage }
    }
    if (lower.includes('division by 0') || lower.includes('division by zero')) {
        return { reason: 'SQL_DIVISION_BY_ZERO', databaseErrorCode, databaseErrorMessage }
    }
    if (lower.includes('out of range')) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'out of range' }
    }
    if (lower.includes('data too long') || lower.includes('too long')) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'too long', columnName: extractQuotedName(message) }
    }
    if (lower.includes('invalid json')) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'invalid json', columnName: extractQuotedName(message) }
    }
    if (lower.includes('access denied')) {
        return lower.includes('using password')
            ? { reason: 'SQL_AUTHENTICATION_ERROR', databaseErrorCode, databaseErrorMessage }
            : { reason: 'SQL_PERMISSION_DENIED', databaseErrorCode, databaseErrorMessage }
    }
    if (lower.includes('deadlock')) {
        return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'deadlock' }
    }
    if (lower.includes('lock wait timeout')) {
        return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'lock' }
    }
    if (lower.includes('query execution was interrupted')) {
        return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'cancelled' }
    }
    if (lower.includes('read only') || lower.includes('read-only')) {
        return { reason: 'SQL_READ_ONLY_VIOLATION', databaseErrorCode, databaseErrorMessage }
    }
    if (lower.includes('out of memory')) {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'memory' }
    }
    if (lower.includes('disk is full') || (lower.includes('table') && lower.includes(' is full'))) {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'disk' }
    }
    if (lower.includes('too many connections')) {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'connections' }
    }
    if (lower.includes('lost connection') || lower.includes('server has gone away') || lower.includes("can't connect") || lower.includes('bad handshake')) {
        return { reason: 'SQL_CONNECTION_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'connection lost' }
    }
    if (lower.includes('not supported') || lower.includes('not implemented')) {
        return { reason: 'SQL_FEATURE_NOT_SUPPORTED', databaseErrorCode, databaseErrorMessage }
    }

    return undefined
}

/**
 * Gives a reason for an error known by its range of numbers or the prefix of its name (`CR_` of the client, `EE_` of
 * the system, `ER_` of the server), after nothing more precise decided; `undefined` for a bare number the catalog of
 * the engine doesn't have, or for an error of no known range or prefix.
 */
function getMySqlMariaDBKnownErrorFallbackReason(
    errorNumber: number | undefined,
    code: string,
    database: DatabaseType | undefined,
    databaseErrorCode: TsSqlDatabaseErrorCode | undefined,
    databaseErrorMessage: string | undefined,
): TsSqlErrorReasonWithNumber | undefined {
    const upperCode = code.toUpperCase()

    // A naked errno that does not exist in the active catalog is just an
    // unknown native number for this database, not a reason to borrow semantics
    // from the other MySQL-family engine.
    if (!upperCode && database && typeof errorNumber === 'number' && !getMySqlMariaDBErrorCodeName(errorNumber, database)) {
        return undefined
    }

    if (upperCode.startsWith('CR_PROBE_')) {
        return { reason: 'SQL_EXTERNAL_DATA_SOURCE_ERROR', databaseErrorCode, databaseErrorMessage }
    }
    if (upperCode === 'CR_UNKNOWN_ERROR' || errorNumber === 2000) {
        return { reason: 'SQL_UNKNOWN', databaseErrorCode, databaseErrorMessage }
    }
    if (upperCode.startsWith('CR_') || isInRange(errorNumber, 2000, 2999)) {
        return { reason: 'SQL_INTERNAL_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'api misuse' }
    }
    if (upperCode.startsWith('EE_') || isInRange(errorNumber, 1, 999)) {
        return { reason: 'SQL_INTERNAL_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'engine internal' }
    }
    if (upperCode.startsWith('ER_') || upperCode.startsWith('MY-') || isInRange(errorNumber, 1000, 5999)) {
        if (upperCode.includes('WARN') || upperCode.includes('NOTE') || upperCode.includes('INFO')) {
            return { reason: 'SQL_INTERNAL_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'engine internal' }
        }
        if (
            upperCode.includes('REPLICA') ||
            upperCode.includes('SOURCE') ||
            upperCode.includes('SLAVE') ||
            upperCode.includes('MASTER') ||
            upperCode.includes('GTID') ||
            upperCode.includes('RPL') ||
            upperCode.includes('BINLOG') ||
            upperCode.includes('GROUP_REPLICATION')
        ) {
            return { reason: 'SQL_EXTERNAL_DATA_SOURCE_ERROR', databaseErrorCode, databaseErrorMessage }
        }
        if (upperCode.includes('LOCK')) {
            return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'lock' }
        }
        if (
            upperCode.includes('FILE') ||
            upperCode.includes('DIR') ||
            hasSymbolWord(upperCode, 'READ') ||
            hasSymbolWord(upperCode, 'WRITE') ||
            hasSymbolWord(upperCode, 'OPEN')
        ) {
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'unknown' }
        }
        if (
            upperCode.includes('WRONG') ||
            upperCode.includes('BAD') ||
            upperCode.includes('INVALID') ||
            upperCode.includes('ILLEGAL') ||
            upperCode.includes('CANT') ||
            upperCode.includes('MISSING')
        ) {
            return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage }
        }
        return { reason: 'SQL_INTERNAL_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'engine internal' }
    }

    return undefined
}

/**
 * Whether the value is an `Error` raised by MySQL or MariaDB: it has a positive error number, a SQLSTATE, or a code
 * with the shape of an error of these engines.
 */
export function isMySqlMariaDBEngineError(error: unknown): error is MySqlMariaDBEngineError & Error {
    if (!(error instanceof Error)) {
        return false
    }
    return (
        ('errno' in error && typeof error.errno === 'number' && error.errno > 0) ||
        ('sqlState' in error && typeof error.sqlState === 'string') ||
        ('code' in error && isMySqlMariaDBEngineErrorCode(error.code))
    )
}

/**
 * Whether the value is a code with the shape of an error of MySQL or MariaDB: a name starting with `ER_`, `CR_` or
 * `EE_`, a `MY-` identifier, a number as text, or a name in the catalogs.
 */
export function isMySqlMariaDBEngineErrorCode(code: unknown): code is string {
    if (typeof code !== 'string') {
        return false
    }
    const normalizedCode = code.toUpperCase()
    return (
        normalizedCode.startsWith('ER_') ||
        normalizedCode.startsWith('CR_') ||
        normalizedCode.startsWith('EE_') ||
        /^MY-0*\d+$/.test(normalizedCode) ||
        /^\d+$/.test(normalizedCode) ||
        ErrorCodes.MYSQL_MARIADB_ERROR_CODE_NUMBERS.has(normalizedCode)
    )
}

/**
 * Gives the name of the error with that number on the engine given or, without one, its name when the number has a
 * single name among the catalogs of both engines; `undefined` when there is no number or no such name.
 */
export function getMySqlMariaDBErrorCodeName(errorNumber: number | undefined, database?: DatabaseType): string | undefined {
    if (typeof errorNumber !== 'number') {
        return undefined
    }
    return getErrorNumberCodes(database).get(errorNumber)
}

/**
 * Gives the number of the error with that name on the engine given, from a `MY-` identifier, or from a number as text;
 * `undefined` when it can't tell.
 */
export function getMySqlMariaDBErrorNumberFromCode(code: string | undefined, database?: DatabaseType): number | undefined {
    return getMySqlMariaDBErrorNumber(undefined, code || '', database)
}

/**
 * Gives the error number: the positive number given or, without it, the number of the name in the catalog of the
 * engine, the number of a `MY-` identifier, or the code itself when it is a number as text.
 */
function getMySqlMariaDBErrorNumber(errno: number | undefined, code: string, database?: DatabaseType): number | undefined {
    if (typeof errno === 'number' && errno > 0) {
        return errno
    }
    if (!code) {
        return undefined
    }
    const normalizedCode = code.toUpperCase()
    const mappedNumber = getErrorCodeNumbers(database).get(normalizedCode)
    if (mappedNumber !== undefined) {
        return mappedNumber
    }
    const myErrorNumber = /^MY-0*(\d+)$/.exec(normalizedCode)
    if (myErrorNumber) {
        return Number(myErrorNumber[1])
    }
    if (/^\d+$/.test(normalizedCode)) {
        return Number(normalizedCode)
    }
    return undefined
}

/**
 * Gives the catalog from names to numbers of the engine or, when the engine isn't known, the one of the names with a
 * single number among both engines.
 */
function getErrorCodeNumbers(database?: DatabaseType): Map<string, number> {
    switch (database) {
        case 'mySql':
            return ErrorCodes.MYSQL_ERROR_CODE_NUMBERS
        case 'mariaDB':
            return ErrorCodes.MARIADB_ERROR_CODE_NUMBERS
        default:
            return ErrorCodes.MYSQL_MARIADB_UNAMBIGUOUS_ERROR_CODE_NUMBERS
    }
}

/**
 * Gives the catalog from numbers to names of the engine or, when the engine isn't known, the one of the numbers with a
 * single name among both engines.
 */
function getErrorNumberCodes(database?: DatabaseType): Map<number, string> {
    switch (database) {
        case 'mySql':
            return ErrorCodes.MYSQL_ERROR_NUMBER_CODES
        case 'mariaDB':
            return ErrorCodes.MARIADB_ERROR_NUMBER_CODES
        default:
            return ErrorCodes.MYSQL_MARIADB_ERROR_NUMBER_CODES
    }
}

/**
 * Gives the limit the message of a resource error names, or `undefined` when it names none. The form read: "Too many
 * tables; MySQL can only use 61 tables in a join".
 */
function extractMySqlLimit(message: string): number | undefined {
    const limit = /can only use (\d+)/i.exec(message)
    return limit ? Number(limit[1]) : undefined
}

/** Whether the value is a number between the minimum and the maximum, both included. */
function isInRange(value: number | undefined, min: number, max: number): boolean {
    return typeof value === 'number' && value >= min && value <= max
}

/** Whether the word is one of the words of the name of the error, separated by underscores. */
function hasSymbolWord(code: string, word: string): boolean {
    return code === word || code.includes('_' + word + '_') || code.endsWith('_' + word) || code.startsWith(word + '_')
}

/**
 * Whether the name of the error says an object wasn't found: it says no such, not found, does not exist or drop exists,
 * or it says unknown together with a type of object.
 */
function isObjectNotFoundSymbol(code: string): boolean {
    if (code.includes('NO_SUCH') || code.includes('NOT_FOUND') || code.includes('DOES_NOT_EXIST') || code.includes('DROP_EXISTS')) {
        return true
    }
    if (!code.includes('UNKNOWN')) {
        return false
    }
    return (
        code.includes('DB') ||
        code.includes('DATABASE') ||
        code.includes('TABLE') ||
        code.includes('ROLE') ||
        code.includes('SEQUENCE') ||
        code.includes('TRG') ||
        code.includes('TRIGGER') ||
        code.includes('FIELD') ||
        code.includes('COLUMN') ||
        code.includes('PROC') ||
        code.includes('ROUTINE') ||
        code.includes('SP_') ||
        code.includes('FUNCTION') ||
        code.includes('UDF') ||
        code.includes('KEY') ||
        code.includes('INDEX') ||
        code.includes('COLLATION')
    )
}

/**
 * Gives the type of connection error of the number: an invalid connection configuration, a server temporarily
 * unavailable, or a connection lost for the others.
 */
function getConnectionErrorTypeFromNumber(errorNumber: number): 'connection lost' | 'temporarily unavailable' | 'invalid connection configuration' {
    switch (errorNumber) {
        case 1042:
        case 2005:
        case 2019:
        case 2026:
        case 2059:
        case 2064:
        case 2066:
        case 2070:
        case 2074:
        case 2075:
            return 'invalid connection configuration'
        case 1040:
        case 1129:
        case 3032:
            return 'temporarily unavailable'
        default:
            return 'connection lost'
    }
}

/** Gives what is corrupted for the number: an index, the database file, or the checksum for the others. */
function getCorruptionTypeFromNumber(errorNumber: number): 'database file' | 'index' | 'sequence' | 'virtual table' | 'filesystem' | 'checksum' {
    switch (errorNumber) {
        case 1034:
        case 1035:
        case 1712:
            return 'index'
        case 1033:
        case 1194:
        case 1195:
        case 1244:
            return 'database file'
        default:
            return 'checksum'
    }
}

/**
 * Gives the type of object an error of the wrong type of object is about: a sequence for 4089 and 4090, a table or view
 * for the others.
 */
function getWrongObjectTypeFromNumber(errorNumber: number): 'table or view' | 'sequence' {
    switch (errorNumber) {
        case 4089:
        case 4090:
            return 'sequence'
        default:
            return 'table or view'
    }
}

/**
 * Gives the details of an error about the parameters from its message: the type of error and, when the message says
 * them, the number of parameters expected and received; `invalid value` when the message says nothing known.
 */
function getInvalidParameterDetailsFromMessage(message: string): {
    parameterErrorType?:
        | 'missing'
        | 'too many'
        | 'wrong count'
        | 'invalid name'
        | 'invalid index'
        | 'invalid type'
        | 'invalid value'
        | 'invalid binding'
        | 'not bindable'
        | 'already bound'
        | undefined
    expectedParameterCount?: number | undefined
    actualParameterCount?: number | undefined
} {
    const lower = message.toLowerCase()
    const countMatch = /expected\s+(\d+),\s+got\s+(\d+)/i.exec(message)
    if (countMatch) {
        return { parameterErrorType: 'wrong count', expectedParameterCount: Number(countMatch[1]), actualParameterCount: Number(countMatch[2]) }
    }
    if (lower.includes('parameter count') || lower.includes('number of arguments') || lower.includes('wrong no of args')) {
        return { parameterErrorType: 'wrong count' }
    }
    if (lower.includes('not bound') || lower.includes('no data supplied')) {
        return { parameterErrorType: 'missing' }
    }
    if (lower.includes('invalid parameter number') || lower.includes('condition number')) {
        return { parameterErrorType: 'invalid index' }
    }
    if (lower.includes('unsupported buffer type') || lower.includes('incorrect argument type')) {
        return { parameterErrorType: 'invalid type' }
    }
    if (lower.includes('duplicate parameter') || lower.includes('used twice')) {
        return { parameterErrorType: 'already bound' }
    }
    return { parameterErrorType: 'invalid value' }
}

/**
 * Gives the reason of a constraint error from its message (the SQLSTATE class 23): a foreign key, a not null, a check,
 * an ambiguous identifier or a unique constraint, with the names the message carries; a constraint of no type
 * otherwise.
 */
function getConstraintReasonFromMessage(
    message: string,
    databaseErrorCode: TsSqlDatabaseErrorCode | undefined,
    databaseErrorMessage: string | undefined,
): TsSqlErrorReasonWithNumber {
    const lower = message.toLowerCase()
    if (lower.includes('foreign key')) {
        return {
            reason: 'SQL_CONSTRAINT_VIOLATED',
            databaseErrorCode,
            databaseErrorMessage,
            constraintType: 'foreign key',
            constraintName: extractKeyName(message),
            tableName: extractConstraintTableName(message),
            columnName: extractForeignKeyColumnName(message),
        }
    }
    if (lower.includes('cannot be null') || lower.includes('not null')) {
        return {
            reason: 'SQL_CONSTRAINT_VIOLATED',
            databaseErrorCode,
            databaseErrorMessage,
            constraintType: 'not null',
            columnName: extractQuotedName(message),
            tableName: extractMessageTableName(message),
        }
    }
    if (lower.includes('check constraint')) {
        return {
            reason: 'SQL_CONSTRAINT_VIOLATED',
            databaseErrorCode,
            databaseErrorMessage,
            constraintType: 'check',
            constraintName: extractKeyName(message),
            tableName: extractCheckTableName(message),
        }
    }
    if (lower.includes('ambiguous')) {
        return {
            reason: 'SQL_AMBIGUOUS_IDENTIFIER',
            databaseErrorCode,
            databaseErrorMessage,
            identifier: extractQuotedName(message),
            identifierErrorType: 'ambiguous',
        }
    }
    if (lower.includes('duplicate') || lower.includes('unique')) {
        return { reason: 'SQL_CONSTRAINT_VIOLATED', databaseErrorCode, databaseErrorMessage, constraintType: 'unique', ...extractUniqueKeyNames(message) }
    }
    return { reason: 'SQL_CONSTRAINT_VIOLATED', databaseErrorCode, databaseErrorMessage }
}

/**
 * Gives the `SQL_OBJECT_NOT_FOUND` reason with the type of object the name of the error says, and the name of the
 * object read from the message.
 */
function getObjectNotFoundFromSymbol(
    code: string,
    databaseErrorCode: TsSqlDatabaseErrorCode | undefined,
    databaseErrorMessage: string | undefined,
    message: string,
): TsSqlErrorReasonWithNumber {
    if (code.includes('DB') || code.includes('DATABASE')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'database', objectName: extractQuotedName(message) }
    }
    if (code.includes('TABLE')) {
        return {
            reason: 'SQL_OBJECT_NOT_FOUND',
            databaseErrorCode,
            databaseErrorMessage,
            objectType: 'table or view',
            objectName: extractQuotedName(message),
            tableName: extractQuotedName(message),
        }
    }
    if (code.includes('ROLE')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'role', objectName: extractQuotedName(message) }
    }
    if (code.includes('SEQUENCE')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'sequence', objectName: extractQuotedName(message) }
    }
    if (code.includes('TRG') || code.includes('TRIGGER')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'trigger', objectName: extractQuotedName(message) }
    }
    if (code.includes('FIELD') || code.includes('COLUMN')) {
        return {
            reason: 'SQL_OBJECT_NOT_FOUND',
            databaseErrorCode,
            databaseErrorMessage,
            objectType: 'column',
            columnName: extractQuotedName(message),
            objectName: extractQuotedName(message),
        }
    }
    if (code.includes('PROC') || code.includes('ROUTINE') || code.includes('SP_') || code.includes('FUNCTION') || code.includes('UDF')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'routine', objectName: extractQuotedName(message) }
    }
    if (code.includes('KEY') || code.includes('INDEX')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'index', objectName: extractQuotedName(message) }
    }
    return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectName: extractQuotedName(message) }
}

/**
 * Gives the `SQL_OBJECT_ALREADY_EXISTS` reason with the type of object the name of the error says, and the name of the
 * object read from the message.
 */
function getObjectAlreadyExistsFromSymbol(
    code: string,
    databaseErrorCode: TsSqlDatabaseErrorCode | undefined,
    databaseErrorMessage: string | undefined,
    message: string,
): TsSqlErrorReasonWithNumber {
    if (code.includes('DB') || code.includes('DATABASE')) {
        return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectType: 'database', objectName: extractQuotedName(message) }
    }
    if (code.includes('TABLE')) {
        return {
            reason: 'SQL_OBJECT_ALREADY_EXISTS',
            databaseErrorCode,
            databaseErrorMessage,
            objectType: 'table or view',
            objectName: extractQuotedName(message),
            tableName: extractQuotedName(message),
        }
    }
    if (code.includes('SEQUENCE')) {
        return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectType: 'sequence', objectName: extractQuotedName(message) }
    }
    if (code.includes('TRG') || code.includes('TRIGGER')) {
        return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectType: 'trigger', objectName: extractQuotedName(message) }
    }
    if (code.includes('FIELD') || code.includes('COLUMN')) {
        return {
            reason: 'SQL_OBJECT_ALREADY_EXISTS',
            databaseErrorCode,
            databaseErrorMessage,
            objectType: 'column',
            columnName: extractQuotedName(message),
            objectName: extractQuotedName(message),
        }
    }
    if (code.includes('PROC') || code.includes('ROUTINE') || code.includes('SP_') || code.includes('FUNCTION') || code.includes('UDF')) {
        return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectType: 'routine', objectName: extractQuotedName(message) }
    }
    if (code.includes('KEY') || code.includes('INDEX')) {
        return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectType: 'index', objectName: extractQuotedName(message) }
    }
    return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectName: extractQuotedName(message) }
}

/**
 * Gives the database error code: the code of the error, turned into its name when it is a number as text that has one;
 * without a code, the name of the error number.
 */
function getMySqlMariaDBDatabaseErrorCode(error: MySqlMariaDBEngineError, errorNumber: number | undefined): TsSqlDatabaseErrorCode | undefined {
    const code = error.code || undefined
    if (code) {
        if (/^\d+$/.test(code)) {
            return getMySqlMariaDBErrorCodeName(Number(code), error.database) ?? code
        }
        return code
    }
    return getMySqlMariaDBErrorCodeName(errorNumber, error.database)
}

/** Gives the database error number: the error number or, without one, the SQLSTATE. */
function getMySqlMariaDBDatabaseErrorNumber(error: MySqlMariaDBEngineError, errorNumber: number | undefined): TsSqlDatabaseErrorNumber | undefined {
    return errorNumber ?? (error.sqlState || undefined)
}

/**
 * Gives the first name of the message between backticks, single quotes or double quotes, tried in that order; a single
 * quote inside a word doesn't count. `undefined` when there is none.
 */
function extractQuotedName(message: string): string | undefined {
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
 * The column of a value error: "... for column 'amount' at row 1" (MySQL) or
 * "... for column `db`.`table`.`amount` at row 1" (MariaDB).
 */
function extractValueColumnName(message: string): string | undefined {
    const match = /for column (?:[`'"][^`'"]+[`'"]\.)*[`'"]([^`'"]+)[`'"]/i.exec(message)
    if (match) {
        return match[1]
    }
    return extractQuotedName(message)
}

/**
 * The key and table of a duplicate-key error. Since 8.0.19 MySQL names the key
 * with its table ("for key 'rt_probe.PRIMARY'"); MariaDB names the key alone.
 */
function extractUniqueKeyNames(message: string): { constraintName: string | undefined; tableName: string | undefined } {
    const tableQualified = /for key '([^'.]+)\.([^']+)'/.exec(message)
    if (tableQualified) {
        return { constraintName: tableQualified[2], tableName: tableQualified[1] }
    }
    return { constraintName: extractKeyName(message), tableName: extractMessageTableName(message) }
}

/**
 * Gives the name of the key or constraint in the message: quoted after `for key` or after `constraint`; otherwise, the
 * first quoted name.
 */
function extractKeyName(message: string): string | undefined {
    const match = /for key ['`"]([^'"`]+)['`"]/.exec(message)
    if (match) {
        return match[1]
    }
    const constraintMatch = /constraint [`'"]([^`'"]+)[`'"]/i.exec(message)
    if (constraintMatch) {
        return constraintMatch[1]
    }
    return extractQuotedName(message)
}

/**
 * Gives the name of the table in the message: the second part of a name like `db`.`table`, or the quoted name after
 * `table`; `undefined` when there is none.
 */
function extractMessageTableName(message: string): string | undefined {
    const backtickQualified = /`[^`]+`\.`([^`]+)`/.exec(message)
    if (backtickQualified) {
        return backtickQualified[1]
    }
    const quotedTable = /table ['`"]([^'"`]+)['`"]/i.exec(message)
    if (quotedTable) {
        return quotedTable[1]
    }
    return undefined
}

/** Gives the name of the table of a foreign key error, as `extractMessageTableName`. */
function extractConstraintTableName(message: string): string | undefined {
    return extractMessageTableName(message)
}

/**
 * Gives the name of the table of a check constraint error: the table of `failed for db.table`, or the one
 * `extractMessageTableName` gives.
 */
function extractCheckTableName(message: string): string | undefined {
    const match = /failed for [`'"][^`'"]+[`'"]\.[`'"]([^`'"]+)[`'"]/i.exec(message)
    if (match) {
        return match[1]
    }
    return extractMessageTableName(message)
}

/** Gives the quoted column in `FOREIGN KEY (column)` of the message, or `undefined` when there is none. */
function extractForeignKeyColumnName(message: string): string | undefined {
    const match = /foreign key\s*\([`'"]([^`'"]+)[`'"]\)/i.exec(message)
    if (match) {
        return match[1]
    }
    return undefined
}
