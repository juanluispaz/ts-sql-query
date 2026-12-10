import type { TsSqlDatabaseErrorCode, TsSqlDatabaseErrorNumber } from '../../../errors/TsSqlErrorReason.js'
import type { DatabaseType } from '../../QueryRunner.js'
import { withDatabaseErrorNumber, type TsSqlErrorReasonWithNumber } from '../../errorMappers/errorReasonUtils.js'
import * as ErrorCodes from './MySqlMariaDBErrorCodes.js'
import { MARIADB_ERROR_NUMBER_MEANINGS } from './MariaDBErrorNumbers.js'
import { MYSQL_ERROR_NUMBER_MEANINGS } from './MySqlErrorNumbers.js'
import type { MySqlMariaDBErrorNumberMeaning } from './MySqlMariaDBErrorNumbers.js'

/** An error raised by MySQL or MariaDB, as the mapper of a driver hands it to `getMySqlMariaDBEngineErrorReason`. */
interface MySqlMariaDBEngineError {
    /**
     * The engine of the connection, MySQL or MariaDB; it decides what the number means and which catalog of errors names
     * it.
     */
    database: DatabaseType
    /** The error number; when absent or not positive, it is looked up from `code`. */
    errno?: number | undefined
    /**
     * The name of the error (`ER_DUP_ENTRY`), or its number as text; for an error of the engine with a number, the name
     * the catalog of the engine of the connection gives it.
     */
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

    const reason = getMySqlMariaDBErrorReasonFromNumber(errorNumber, error.database, databaseErrorCode, databaseErrorMessage, message) ||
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
 * Gives the reason of the error number, or `undefined` when there is no number or it means nothing handled on the
 * engine of the connection. The number is read only with the table of that engine (`MYSQL_ERROR_NUMBER_MEANINGS`,
 * `MARIADB_ERROR_NUMBER_MEANINGS`): the name the driver gives comes from the catalog of the driver, which can be the
 * one of the other engine.
 */
function getMySqlMariaDBErrorReasonFromNumber(
    errorNumber: number | undefined,
    database: DatabaseType,
    databaseErrorCode: TsSqlDatabaseErrorCode | undefined,
    databaseErrorMessage: string | undefined,
    message: string,
): TsSqlErrorReasonWithNumber | undefined {
    if (typeof errorNumber !== 'number') {
        return undefined
    }

    switch (getErrorNumberMeanings(database).get(errorNumber)) {
        case undefined:
            return undefined
        case 'unique':
            return { reason: 'SQL_CONSTRAINT_VIOLATED', databaseErrorCode, databaseErrorMessage, constraintType: 'unique', ...extractUniqueKeyNames(message) }
        case 'not null':
            return {
                reason: 'SQL_CONSTRAINT_VIOLATED',
                databaseErrorCode,
                databaseErrorMessage,
                constraintType: 'not null',
                columnName: extractQuotedName(message),
                tableName: extractMessageTableName(message),
            }
        case 'foreign key':
            return {
                reason: 'SQL_CONSTRAINT_VIOLATED',
                databaseErrorCode,
                databaseErrorMessage,
                constraintType: 'foreign key',
                constraintName: extractKeyName(message),
                tableName: extractConstraintTableName(message),
                columnName: extractForeignKeyColumnName(message),
            }
        case 'check':
            return {
                reason: 'SQL_CONSTRAINT_VIOLATED',
                databaseErrorCode,
                databaseErrorMessage,
                constraintType: 'check',
                constraintName: extractKeyName(message),
                tableName: extractCheckTableName(message),
            }
        case 'too long':
            return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'too long', columnName: extractValueColumnName(message) }
        case 'out of range':
            return {
                reason: 'SQL_INVALID_VALUE',
                databaseErrorCode,
                databaseErrorMessage,
                errorType: 'out of range',
                columnName: extractValueColumnName(message),
            }
        case 'invalid json':
            return {
                reason: 'SQL_INVALID_VALUE',
                databaseErrorCode,
                databaseErrorMessage,
                errorType: 'invalid json',
                columnName: extractValueColumnName(message),
            }
        case 'invalid encoding':
            return {
                reason: 'SQL_INVALID_VALUE',
                databaseErrorCode,
                databaseErrorMessage,
                errorType: 'invalid encoding',
                columnName: extractValueColumnName(message),
            }
        case 'invalid format':
            return {
                reason: 'SQL_INVALID_VALUE',
                databaseErrorCode,
                databaseErrorMessage,
                errorType: 'invalid format',
                columnName: extractValueColumnName(message),
            }
        case 'invalid file format':
            return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'invalid format' }
        case 'invalid value':
            return {
                reason: 'SQL_INVALID_VALUE',
                databaseErrorCode,
                databaseErrorMessage,
                errorType: 'invalid value',
                columnName: extractValueColumnName(message),
            }
        case 'invalid value for column':
            return {
                reason: 'SQL_INVALID_VALUE',
                databaseErrorCode,
                databaseErrorMessage,
                errorType: 'invalid value',
                columnName: extractValueColumnName(message),
            }
        case 'invalid regular expression':
            return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'invalid regular expression' }
        case 'null not allowed':
            return {
                reason: 'SQL_INVALID_VALUE',
                databaseErrorCode,
                databaseErrorMessage,
                errorType: 'null not allowed',
                columnName: extractValueColumnName(message),
            }
        case 'sequence limit':
            return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'sequence limit' }
        case 'database not found':
            return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'database', objectName: extractQuotedName(message) }
        case 'table not found':
            return {
                reason: 'SQL_OBJECT_NOT_FOUND',
                databaseErrorCode,
                databaseErrorMessage,
                objectType: 'table or view',
                objectName: extractQuotedName(message),
                tableName: extractQuotedName(message),
            }
        case 'column not found':
            return {
                reason: 'SQL_OBJECT_NOT_FOUND',
                databaseErrorCode,
                databaseErrorMessage,
                objectType: 'column',
                columnName: extractColumnName(message),
                objectName: extractColumnName(message),
            }
        case 'routine not found':
            if (errorNumber === 1305 && /^SAVEPOINT /i.test(message)) {
                // ER_SP_DOES_NOT_EXIST also reports a missing savepoint
                return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'invalid savepoint' }
            }
            return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'routine', objectName: extractQuotedName(message) }
        case 'index not found':
            return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'index', objectName: extractQuotedName(message) }
        case 'role not found':
            return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'role', objectName: extractQuotedName(message) }
        case 'sequence not found':
            return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'sequence', objectName: extractQuotedName(message) }
        case 'trigger not found':
            return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'trigger', objectName: extractQuotedName(message) }
        case 'collation not found':
            return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'collation', objectName: extractQuotedName(message) }
        case 'object not found':
            return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectName: extractQuotedName(message) }
        case 'database already exists':
            return {
                reason: 'SQL_OBJECT_ALREADY_EXISTS',
                databaseErrorCode,
                databaseErrorMessage,
                objectType: 'database',
                objectName: extractQuotedName(message),
            }
        case 'table already exists':
            return {
                reason: 'SQL_OBJECT_ALREADY_EXISTS',
                databaseErrorCode,
                databaseErrorMessage,
                objectType: 'table or view',
                objectName: extractQuotedName(message),
                tableName: extractQuotedName(message),
            }
        case 'column already exists':
            return {
                reason: 'SQL_OBJECT_ALREADY_EXISTS',
                databaseErrorCode,
                databaseErrorMessage,
                objectType: 'column',
                columnName: extractQuotedName(message),
                objectName: extractQuotedName(message),
            }
        case 'routine already exists':
            return {
                reason: 'SQL_OBJECT_ALREADY_EXISTS',
                databaseErrorCode,
                databaseErrorMessage,
                objectType: 'routine',
                objectName: extractQuotedName(message),
            }
        case 'trigger already exists':
            return {
                reason: 'SQL_OBJECT_ALREADY_EXISTS',
                databaseErrorCode,
                databaseErrorMessage,
                objectType: 'trigger',
                objectName: extractUnqualifiedName(message),
            }
        case 'index already exists':
            return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectType: 'index', objectName: extractQuotedName(message) }
        case 'object already exists':
            return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectName: extractQuotedName(message) }
        case 'ambiguous identifier':
            return {
                reason: 'SQL_AMBIGUOUS_IDENTIFIER',
                databaseErrorCode,
                databaseErrorMessage,
                identifier: extractQuotedName(message),
                identifierType: errorNumber === 1066 ? 'alias' : 'column',
                identifierErrorType: errorNumber === 1066 ? 'duplicate' : 'ambiguous',
            }
        case 'duplicate identifier':
            return {
                reason: 'SQL_AMBIGUOUS_IDENTIFIER',
                databaseErrorCode,
                databaseErrorMessage,
                identifier: extractQuotedName(message),
                identifierErrorType: 'duplicate',
            }
        case 'syntax':
            return { reason: 'SQL_SYNTAX_ERROR', databaseErrorCode, databaseErrorMessage }
        case 'division by zero':
            return { reason: 'SQL_DIVISION_BY_ZERO', databaseErrorCode, databaseErrorMessage }
        case 'cardinality':
            return { reason: 'SQL_CARDINALITY_VIOLATION', databaseErrorCode, databaseErrorMessage }
        case 'invalid parameter':
            return { reason: 'SQL_INVALID_PARAMETER', databaseErrorCode, databaseErrorMessage, ...getInvalidParameterDetailsFromMessage(message) }
        case 'missing parameter':
            return { reason: 'SQL_INVALID_PARAMETER', databaseErrorCode, databaseErrorMessage, parameterErrorType: 'missing' }
        case 'user defined':
            return { reason: 'SQL_USER_DEFINED_ERROR', databaseErrorCode, databaseErrorMessage }
        case 'routine':
            return { reason: 'SQL_ROUTINE_ERROR', databaseErrorCode, databaseErrorMessage }
        case 'permission denied':
            return { reason: 'SQL_PERMISSION_DENIED', databaseErrorCode, databaseErrorMessage }
        case 'authentication':
            return { reason: 'SQL_AUTHENTICATION_ERROR', databaseErrorCode, databaseErrorMessage }
        case 'account locked':
            return { reason: 'SQL_AUTHENTICATION_ERROR', databaseErrorCode, databaseErrorMessage, authenticationErrorType: 'account locked' }
        case 'authorization':
            return { reason: 'SQL_AUTHORIZATION_ERROR', databaseErrorCode, databaseErrorMessage }
        case 'external data source':
            return { reason: 'SQL_EXTERNAL_DATA_SOURCE_ERROR', databaseErrorCode, databaseErrorMessage }
        case 'statement timeout':
            return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'statement' }
        case 'connection timeout':
            return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'connection' }
        case 'cancelled':
            return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'cancelled' }
        case 'connection':
            return { reason: 'SQL_CONNECTION_ERROR', databaseErrorCode, databaseErrorMessage, errorType: getConnectionErrorTypeFromNumber(errorNumber) }
        case 'too many connections':
            return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'connections' }
        case 'out of memory':
            return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'memory' }
        case 'disk full':
            return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'disk' }
        case 'resource limit':
            return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage }
        case 'too many parameters':
            return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'parameters' }
        case 'too many statement elements':
            return {
                reason: 'SQL_RESOURCE_LIMIT_REACHED',
                databaseErrorCode,
                databaseErrorMessage,
                resourceType: 'statement elements',
                limit: extractMySqlLimit(message),
            }
        case 'statement too long':
            return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'statement length' }
        case 'statement too complex':
            return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'statement complexity' }
        case 'io read':
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'read' }
        case 'io write':
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'write' }
        case 'io close':
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'close' }
        case 'io delete':
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'delete' }
        case 'io lock':
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'lock' }
        case 'io unlock':
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'unlock' }
        case 'io file stat':
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'file stat' }
        case 'io file not found':
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'file not found' }
        case 'io access':
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'access' }
        case 'io fsync':
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'fsync' }
        case 'io seek':
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'seek' }
        case 'io path':
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'path' }
        case 'configuration':
            return { reason: 'SQL_CONFIGURATION_ERROR', databaseErrorCode, databaseErrorMessage, configurationErrorType: 'runtime parameter' }
        case 'database corrupted':
            return { reason: 'SQL_DATABASE_CORRUPTED', databaseErrorCode, databaseErrorMessage, corruptionType: getCorruptionTypeFromNumber(errorNumber) }
        case 'sequence corrupted':
            return { reason: 'SQL_DATABASE_CORRUPTED', databaseErrorCode, databaseErrorMessage, corruptionType: 'sequence' }
        case 'read only':
            return { reason: 'SQL_READ_ONLY_VIOLATION', databaseErrorCode, databaseErrorMessage }
        case 'feature not supported':
            return { reason: 'SQL_FEATURE_NOT_SUPPORTED', databaseErrorCode, databaseErrorMessage }
        case 'invalid definition':
            return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'invalid definition' }
        case 'invalid reference':
            return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'invalid reference' }
        case 'invalid grouping':
            return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'invalid grouping' }
        case 'invalid identifier':
            return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'invalid identifier' }
        case 'invalid statement context':
            return { reason: 'SQL_INVALID_SQL_STATEMENT', databaseErrorCode, databaseErrorMessage, statementErrorType: 'invalid statement context' }
        case 'deadlock':
            return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'deadlock' }
        case 'lock timeout':
            return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'lock' }
        case 'serialization failure':
            // The row changed since the snapshot of the transaction was taken (innodb_snapshot_isolation of MariaDB)
            return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'serialization failure' }
        case 'active transaction':
            return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'active transaction' }
        case 'transaction rolled back':
            return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'transaction rolled back' }
        case 'transaction outcome unknown':
            return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'outcome unknown' }
        case 'unsupported transaction operation':
            return { reason: 'TRANSACTION_ERROR', databaseErrorCode, databaseErrorMessage, transactionErrorType: 'unsupported operation' }
        case 'cursor invalid state':
            return { reason: 'SQL_OBJECT_STATE_ERROR', databaseErrorCode, databaseErrorMessage, objectType: 'cursor', objectStateErrorType: 'invalid state' }
        case 'wrong object type':
            return {
                reason: 'SQL_OBJECT_STATE_ERROR',
                databaseErrorCode,
                databaseErrorMessage,
                objectType: getWrongObjectTypeFromNumber(errorNumber),
                objectName: extractQuotedName(message),
                objectStateErrorType: 'wrong object type',
            }
        case 'object invalid state':
            return {
                reason: 'SQL_OBJECT_STATE_ERROR',
                databaseErrorCode,
                databaseErrorMessage,
                objectName: extractQuotedName(message),
                objectStateErrorType: 'invalid state',
            }
        case 'object in use':
            return { reason: 'SQL_OBJECT_STATE_ERROR', databaseErrorCode, databaseErrorMessage, objectStateErrorType: 'object in use' }
        case 'dependent objects still exist':
            return { reason: 'SQL_OBJECT_STATE_ERROR', databaseErrorCode, databaseErrorMessage, objectStateErrorType: 'dependent objects still exist' }
        case 'engine internal':
            return { reason: 'SQL_INTERNAL_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'engine internal' }
        case 'api misuse':
            return { reason: 'SQL_INTERNAL_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'api misuse' }
    }
}

/** Gives the table from the error numbers to their meaning on the engine: MariaDB's on MariaDB, otherwise MySQL's. */
function getErrorNumberMeanings(database: DatabaseType): Map<number, MySqlMariaDBErrorNumberMeaning> {
    return database === 'mariaDB' ? MARIADB_ERROR_NUMBER_MEANINGS : MYSQL_ERROR_NUMBER_MEANINGS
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
            return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'too long', columnName: extractValueColumnName(message) }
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
            return {
                reason: 'SQL_INVALID_VALUE',
                databaseErrorCode,
                databaseErrorMessage,
                errorType: 'invalid json',
                columnName: extractValueColumnName(message),
            }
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

    if (hasSymbolWord(upperCode, 'DUP') || hasSymbolWord(upperCode, 'DUPLICATE_KEY') || hasSymbolWord(upperCode, 'UNIQUE')) {
        return { reason: 'SQL_CONSTRAINT_VIOLATED', databaseErrorCode, databaseErrorMessage, constraintType: 'unique', ...extractUniqueKeyNames(message) }
    }
    if (hasSymbolWord(upperCode, 'FOREIGN') || hasSymbolWord(upperCode, 'REFERENCED')) {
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
    if (hasSymbolWord(upperCode, 'CHECK_CONSTRAINT') || hasSymbolWord(upperCode, 'CONSTRAINT_FAILED')) {
        return {
            reason: 'SQL_CONSTRAINT_VIOLATED',
            databaseErrorCode,
            databaseErrorMessage,
            constraintType: 'check',
            constraintName: extractKeyName(message),
            tableName: extractCheckTableName(message),
        }
    }
    if (hasSymbolWord(upperCode, 'SEQUENCE_RUN_OUT')) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'sequence limit' }
    }
    if (hasSymbolWord(upperCode, 'NOT_SEQUENCE') || hasSymbolWord(upperCode, 'NOT_SEQUENCE2') || hasSymbolWord(upperCode, 'IT_IS_A_VIEW')) {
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
    if (hasSymbolWord(upperCode, 'ALREADY_EXISTS') || hasSymbolWord(upperCode, 'CREATE_EXISTS') || hasSymbolWord(upperCode, 'TABLE_EXISTS')) {
        return getObjectAlreadyExistsFromSymbol(upperCode, databaseErrorCode, databaseErrorMessage, message)
    }
    if (hasSymbolWord(upperCode, 'ACCESS_DENIED') || hasSymbolWord(upperCode, 'AUTH') || hasSymbolWord(upperCode, 'AUTHENTICATION')) {
        return hasSymbolWord(upperCode, 'AUTH') || hasSymbolWord(upperCode, 'AUTHENTICATION')
            ? { reason: 'SQL_AUTHENTICATION_ERROR', databaseErrorCode, databaseErrorMessage }
            : { reason: 'SQL_PERMISSION_DENIED', databaseErrorCode, databaseErrorMessage }
    }
    if (hasSymbolWord(upperCode, 'TIMEOUT') || hasSymbolWord(upperCode, 'INTERRUPTED') || hasSymbolWord(upperCode, 'CANCELED')) {
        return {
            reason: 'SQL_TIMEOUT',
            databaseErrorCode,
            databaseErrorMessage,
            timeoutType: hasSymbolWord(upperCode, 'LOCK') || hasSymbolWord(upperCode, 'LOCKING') ? 'lock' : 'connection',
        }
    }
    if (hasSymbolWord(upperCode, 'READ_ONLY') || hasSymbolWord(upperCode, 'READONLY')) {
        return { reason: 'SQL_READ_ONLY_VIOLATION', databaseErrorCode, databaseErrorMessage }
    }
    if (hasSymbolWord(upperCode, 'OUT_OF_MEMORY') || hasSymbolWord(upperCode, 'OUTOFMEMORY')) {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'memory' }
    }
    if (hasSymbolWord(upperCode, 'DISK_FULL') || hasSymbolWord(upperCode, 'FILE_FULL')) {
        return { reason: 'SQL_RESOURCE_LIMIT_REACHED', databaseErrorCode, databaseErrorMessage, resourceType: 'disk' }
    }
    if (
        hasSymbolWord(upperCode, 'CONNECTION') ||
        hasSymbolWord(upperCode, 'SOCKET') ||
        hasSymbolWord(upperCode, 'HANDSHAKE') ||
        hasSymbolWord(upperCode, 'SERVER_LOST') ||
        hasSymbolWord(upperCode, 'SERVER_GONE')
    ) {
        return { reason: 'SQL_CONNECTION_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'connection lost' }
    }
    if (hasSymbolWord(upperCode, 'SYNTAX') || hasSymbolWord(upperCode, 'PARSE')) {
        return { reason: 'SQL_SYNTAX_ERROR', databaseErrorCode, databaseErrorMessage }
    }
    if (hasSymbolWord(upperCode, 'NOT_SUPPORTED') || hasSymbolWord(upperCode, 'NOT_IMPLEMENTED')) {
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
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'too long', columnName: extractValueColumnName(message) }
    }
    if (lower.includes('invalid json')) {
        return { reason: 'SQL_INVALID_VALUE', databaseErrorCode, databaseErrorMessage, errorType: 'invalid json', columnName: extractValueColumnName(message) }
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
    database: DatabaseType,
    databaseErrorCode: TsSqlDatabaseErrorCode | undefined,
    databaseErrorMessage: string | undefined,
): TsSqlErrorReasonWithNumber | undefined {
    const upperCode = code.toUpperCase()

    // A naked errno that does not exist in the active catalog is just an
    // unknown native number for this database, not a reason to borrow semantics
    // from the other MySQL-family engine.
    if (!upperCode && typeof errorNumber === 'number' && !getMySqlMariaDBErrorCodeName(errorNumber, database)) {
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
        if (hasSymbolWord(upperCode, 'WARN') || hasSymbolWord(upperCode, 'NOTE') || hasSymbolWord(upperCode, 'INFO')) {
            return { reason: 'SQL_INTERNAL_ERROR', databaseErrorCode, databaseErrorMessage, errorType: 'engine internal' }
        }
        if (
            hasSymbolWord(upperCode, 'REPLICA') ||
            hasSymbolWord(upperCode, 'REPLICATION') ||
            hasSymbolWord(upperCode, 'REPLICATE') ||
            hasSymbolWord(upperCode, 'SOURCE') ||
            hasSymbolWord(upperCode, 'SLAVE') ||
            hasSymbolWord(upperCode, 'MASTER') ||
            hasSymbolWord(upperCode, 'GTID') ||
            hasSymbolWord(upperCode, 'GTIDS') ||
            hasSymbolWord(upperCode, 'RPL') ||
            hasSymbolWord(upperCode, 'BINLOG') ||
            hasSymbolWord(upperCode, 'GROUP_REPLICATION')
        ) {
            return { reason: 'SQL_EXTERNAL_DATA_SOURCE_ERROR', databaseErrorCode, databaseErrorMessage }
        }
        if (hasSymbolWord(upperCode, 'LOCK')) {
            return { reason: 'SQL_TIMEOUT', databaseErrorCode, databaseErrorMessage, timeoutType: 'lock' }
        }
        if (
            hasSymbolWord(upperCode, 'FILE') ||
            hasSymbolWord(upperCode, 'FILES') ||
            hasSymbolWord(upperCode, 'DIR') ||
            hasSymbolWord(upperCode, 'DIRECTORY') ||
            hasSymbolWord(upperCode, 'READ') ||
            hasSymbolWord(upperCode, 'WRITE') ||
            hasSymbolWord(upperCode, 'OPEN')
        ) {
            return { reason: 'SQL_IO_ERROR', databaseErrorCode, databaseErrorMessage, ioErrorType: 'unknown' }
        }
        if (
            hasSymbolWord(upperCode, 'WRONG') ||
            hasSymbolWord(upperCode, 'BAD') ||
            hasSymbolWord(upperCode, 'INVALID') ||
            hasSymbolWord(upperCode, 'ILLEGAL') ||
            hasSymbolWord(upperCode, 'CANT') ||
            hasSymbolWord(upperCode, 'MISSING')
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
export function isMySqlMariaDBEngineError(error: unknown): error is Omit<MySqlMariaDBEngineError, 'database'> & Error {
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
 * Gives the name of the error with that number on the engine given; `undefined` when there is no number or the catalog
 * of the engine has no single name for it.
 */
export function getMySqlMariaDBErrorCodeName(errorNumber: number | undefined, database: DatabaseType): string | undefined {
    if (typeof errorNumber !== 'number') {
        return undefined
    }
    return getErrorNumberCodes(database).get(errorNumber)
}

/**
 * Gives the number of the error with that name on the engine given, from a `MY-` identifier, or from a number as text;
 * `undefined` when it can't tell.
 */
export function getMySqlMariaDBErrorNumberFromCode(code: string | undefined, database: DatabaseType): number | undefined {
    return getMySqlMariaDBErrorNumber(undefined, code || '', database)
}

/**
 * Gives the error number: the positive number given or, without it, the number of the name in the catalog of the
 * engine, the number of a `MY-` identifier, or the code itself when it is a number as text.
 */
function getMySqlMariaDBErrorNumber(errno: number | undefined, code: string, database: DatabaseType): number | undefined {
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

/** Gives the catalog from names to numbers of the engine: MariaDB's on MariaDB, otherwise MySQL's. */
function getErrorCodeNumbers(database: DatabaseType): Map<string, number> {
    return database === 'mariaDB' ? ErrorCodes.MARIADB_ERROR_CODE_NUMBERS : ErrorCodes.MYSQL_ERROR_CODE_NUMBERS
}

/** Gives the catalog from numbers to names of the engine: MariaDB's on MariaDB, otherwise MySQL's. */
function getErrorNumberCodes(database: DatabaseType): Map<number, string> {
    return database === 'mariaDB' ? ErrorCodes.MARIADB_ERROR_NUMBER_CODES : ErrorCodes.MYSQL_ERROR_NUMBER_CODES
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

/** The character code of `_`, which separates the words of the name of an error. */
const UNDERSCORE = 95

/**
 * Whether the word, or the words joined by underscores, are whole words of the name of the error, which separates its
 * words by underscores: `LOCK` is a word of `ER_LOCK_WAIT_TIMEOUT`, not of `ER_BLOCK_SIZE`.
 */
function hasSymbolWord(code: string, word: string): boolean {
    const wordLength = word.length
    let index = code.indexOf(word)
    while (index >= 0) {
        const end = index + wordLength
        if ((index === 0 || code.charCodeAt(index - 1) === UNDERSCORE) && (end === code.length || code.charCodeAt(end) === UNDERSCORE)) {
            return true
        }
        index = code.indexOf(word, index + 1)
    }
    return false
}

/**
 * Whether the name of the error says an object wasn't found: it says no such, not found, does not exist or drop exists,
 * or it says unknown together with a type of object.
 */
function isObjectNotFoundSymbol(code: string): boolean {
    if (
        hasSymbolWord(code, 'NO_SUCH') ||
        hasSymbolWord(code, 'NOT_FOUND') ||
        hasSymbolWord(code, 'DOES_NOT_EXIST') ||
        hasSymbolWord(code, 'DOES_NOT_EXISTS') ||
        hasSymbolWord(code, 'DROP_EXISTS')
    ) {
        return true
    }
    if (!hasSymbolWord(code, 'UNKNOWN')) {
        return false
    }
    return (
        hasSymbolWord(code, 'DB') ||
        hasSymbolWord(code, 'DATABASE') ||
        hasSymbolWord(code, 'TABLE') ||
        hasSymbolWord(code, 'ROLE') ||
        hasSymbolWord(code, 'SEQUENCE') ||
        hasSymbolWord(code, 'SEQUENCES') ||
        hasSymbolWord(code, 'TRG') ||
        hasSymbolWord(code, 'TRIGGER') ||
        hasSymbolWord(code, 'FIELD') ||
        hasSymbolWord(code, 'COLUMN') ||
        hasSymbolWord(code, 'PROC') ||
        hasSymbolWord(code, 'ROUTINE') ||
        hasSymbolWord(code, 'SP') ||
        hasSymbolWord(code, 'FUNCTION') ||
        hasSymbolWord(code, 'UDF') ||
        hasSymbolWord(code, 'KEY') ||
        hasSymbolWord(code, 'INDEX') ||
        hasSymbolWord(code, 'COLLATION')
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
        case 1340:
        case 1341:
        case 1342:
        case 1343:
        case 1344:
            return 'database file'
        default:
            return 'checksum'
    }
}

/**
 * Gives the type of object an error of the wrong type of object is about: a sequence for 4089 and 4090, a table for
 * 4124 (not system-versioned), a table or view for the others.
 */
function getWrongObjectTypeFromNumber(errorNumber: number): 'table or view' | 'table' | 'sequence' {
    switch (errorNumber) {
        case 4089:
        case 4090:
            return 'sequence'
        case 4124:
            return 'table'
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
    if (hasSymbolWord(code, 'DB') || hasSymbolWord(code, 'DATABASE')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'database', objectName: extractQuotedName(message) }
    }
    if (hasSymbolWord(code, 'TABLE')) {
        return {
            reason: 'SQL_OBJECT_NOT_FOUND',
            databaseErrorCode,
            databaseErrorMessage,
            objectType: 'table or view',
            objectName: extractQuotedName(message),
            tableName: extractQuotedName(message),
        }
    }
    if (hasSymbolWord(code, 'ROLE')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'role', objectName: extractQuotedName(message) }
    }
    if (hasSymbolWord(code, 'SEQUENCE') || hasSymbolWord(code, 'SEQUENCES')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'sequence', objectName: extractQuotedName(message) }
    }
    if (hasSymbolWord(code, 'TRG') || hasSymbolWord(code, 'TRIGGER')) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'trigger', objectName: extractQuotedName(message) }
    }
    if (hasSymbolWord(code, 'FIELD') || hasSymbolWord(code, 'COLUMN')) {
        return {
            reason: 'SQL_OBJECT_NOT_FOUND',
            databaseErrorCode,
            databaseErrorMessage,
            objectType: 'column',
            columnName: extractQuotedName(message),
            objectName: extractQuotedName(message),
        }
    }
    if (
        hasSymbolWord(code, 'PROC') ||
        hasSymbolWord(code, 'ROUTINE') ||
        hasSymbolWord(code, 'SP') ||
        hasSymbolWord(code, 'FUNCTION') ||
        hasSymbolWord(code, 'UDF')
    ) {
        return { reason: 'SQL_OBJECT_NOT_FOUND', databaseErrorCode, databaseErrorMessage, objectType: 'routine', objectName: extractQuotedName(message) }
    }
    if (hasSymbolWord(code, 'KEY') || hasSymbolWord(code, 'INDEX')) {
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
    if (hasSymbolWord(code, 'DB') || hasSymbolWord(code, 'DATABASE')) {
        return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectType: 'database', objectName: extractQuotedName(message) }
    }
    if (hasSymbolWord(code, 'TABLE')) {
        return {
            reason: 'SQL_OBJECT_ALREADY_EXISTS',
            databaseErrorCode,
            databaseErrorMessage,
            objectType: 'table or view',
            objectName: extractQuotedName(message),
            tableName: extractQuotedName(message),
        }
    }
    if (hasSymbolWord(code, 'SEQUENCE')) {
        return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectType: 'sequence', objectName: extractQuotedName(message) }
    }
    if (hasSymbolWord(code, 'TRG') || hasSymbolWord(code, 'TRIGGER')) {
        return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectType: 'trigger', objectName: extractQuotedName(message) }
    }
    if (hasSymbolWord(code, 'FIELD') || hasSymbolWord(code, 'COLUMN')) {
        return {
            reason: 'SQL_OBJECT_ALREADY_EXISTS',
            databaseErrorCode,
            databaseErrorMessage,
            objectType: 'column',
            columnName: extractQuotedName(message),
            objectName: extractQuotedName(message),
        }
    }
    if (
        hasSymbolWord(code, 'PROC') ||
        hasSymbolWord(code, 'ROUTINE') ||
        hasSymbolWord(code, 'SP') ||
        hasSymbolWord(code, 'FUNCTION') ||
        hasSymbolWord(code, 'UDF')
    ) {
        return { reason: 'SQL_OBJECT_ALREADY_EXISTS', databaseErrorCode, databaseErrorMessage, objectType: 'routine', objectName: extractQuotedName(message) }
    }
    if (hasSymbolWord(code, 'KEY') || hasSymbolWord(code, 'INDEX')) {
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
 * Gives the name quoted after `column` in the message, or the first quoted name when there is none: "Unknown column 'x'
 * in 'field list'", "Check constraint 'c' refers to non-existing column 'x'.".
 */
function extractColumnName(message: string): string | undefined {
    const match = /column [`'"]([^`'"]+)[`'"]/i.exec(message)
    if (match) {
        return match[1]
    }
    return extractQuotedName(message)
}

/**
 * Gives the last part of the first quoted name of the message qualified by another, `'schema'.'trigger'`, or the first
 * quoted name when it isn't qualified.
 */
function extractUnqualifiedName(message: string): string | undefined {
    const qualified = /'[^']+'\.'([^']+)'/.exec(message)
    if (qualified) {
        return qualified[1]
    }
    return extractQuotedName(message)
}

/**
 * The column of a value error, when the message says it: "... for column 'amount' at row 1" (MySQL), "... for column
 * `db`.`table`.`amount` at row 1" (MariaDB). Another quoted name is of something else (a function, a variable, a value). The value comes
 * before its column in the message, so a value with the text "column 'x'" is not taken for it.
 */
function extractValueColumnName(message: string): string | undefined {
    const match =
        /\bfor column (?:[`'"][^`'"]+[`'"]\.)*[`'"]([^`'"]+)[`'"]/i.exec(message) ?? /\bcolumn (?:[`'"][^`'"]+[`'"]\.)*[`'"]([^`'"]+)[`'"]/i.exec(message)
    return match?.[1]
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
