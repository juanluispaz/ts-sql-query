import type { BeginTransactionOpts, CommitOpts, DatabaseType, RollbackOpts } from '../QueryRunner.js'
import type { QueryContext } from '../QueryContext.js'
import type { Connection, QueryError, QueryResult, RowDataPacket } from 'mysql2'
import { DelegatedSetTransactionQueryRunner } from '../DelegatedSetTransactionQueryRunner.js'
import { nothing } from '../ManagedTransactionQueryRunner.js'
import { TsSqlError } from '../../errors/TsSqlError.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { unsupportedDatabaseError } from '../AbstractQueryRunner.js'
import { getMySql2ErrorReason, isMySql2Error } from './errorMappers/MySql2ErrorMapper.js'
import { isTransactionOpenAfterMySqlMariaDBError } from './mySqlMariaDBTransactionRollback.js'
import { queryRunnerParamBindings } from '../queryRunnerParams.js'
import { mySqlMariaDBDriverParams } from './mySqlMariaDBParamTypes.js'
import { mySqlMariaDBAffectedRowsOf, mySqlMariaDBInsertIdOf, mySqlMariaDBRowsOf } from './mySqlMariaDBResults.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import { isDoubleClass } from '../../typeSystem/familyQuestions.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'
import { isObjectLike } from '../../objects/plainObjects.js'

/** The options of MySql2QueryRunner */
export interface MySql2QueryRunnerConfig {
    /** The database: 'mySql' by default; the connection sets its own when it receives the query runner */
    database?: 'mariaDB' | 'mySql' | undefined
    /** The connection is in a transaction that something else began, and that something else ends: none begins on it */
    forUseInTransaction?: boolean | undefined
}

/**
 * The query runner of MySQL and MariaDB through `mysql2`, over a `Connection`.
 */
export class MySql2QueryRunner extends DelegatedSetTransactionQueryRunner {
    private currentDatabase: DatabaseType
    /** The `Connection` of mysql2 the query runner was created with */
    readonly connection: Connection

    private readonly config: MySql2QueryRunnerConfig
    /** Whether every query of the library is given the typeCast of the library (see mySql2QueryOptions) */
    private readonly typeCastAlways: boolean

    constructor(connection: Connection, config: MySql2QueryRunnerConfig = {}) {
        super()
        this.connection = connection
        this.typeCastAlways = isTypeCastAlwaysNeeded(connection)
        this.config = config
        this.currentDatabase = config.database || 'mySql'
    }

    /** The database the SQL is written for: MySQL or MariaDB, the one of the connection */
    get database(): DatabaseType {
        return this.currentDatabase
    }

    useDatabase(database: DatabaseType): void {
        if (database !== 'mariaDB' && database !== 'mySql') {
            throw unsupportedDatabaseError(database, 'MySql2QueryRunner', 'mySql or mariaDB')
        } else {
            this.currentDatabase = database
        }
    }

    getNativeRunner(): Connection {
        return this.connection
    }

    getCurrentNativeConnection(): Connection | undefined {
        return this.isTransactionActive() ? this.connection : undefined
    }

    execute<RESULT>(fn: (connection: unknown) => Promise<RESULT>): Promise<RESULT> {
        return fn(this.connection)
    }

    protected executeQueryReturning(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown[]> {
        return this.query(query, params, context, this.typeCastAlways || hasDoubleResultColumn(context), mySqlMariaDBRowsOf<RowDataPacket[]>)
    }
    protected executeMutation(query: string, params: readonly unknown[], context: QueryContext): Promise<number> {
        return this.query(query, params, context, this.typeCastAlways, mySqlMariaDBAffectedRowsOf)
    }
    /** Without the count, which a statement that isn't an insert, an update or a delete may not give (a select) */
    protected override executeWithoutCount(query: string, params: readonly unknown[], context: QueryContext): Promise<void> {
        return this.query(query, params, context, this.typeCastAlways, nothing)
    }
    protected override executeInsertReturningLastInsertedId(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown> {
        if (this.containsInsertReturningClause(query, context)) {
            return super.executeInsertReturningLastInsertedId(query, params, context)
        }
        return this.query(query, params, context, this.typeCastAlways, mySql2InsertIdOf)
    }
    private query<T, RESULT extends QueryResult>(
        query: string,
        params: readonly unknown[],
        context: QueryContext,
        typeCast: boolean,
        resultOf: (results: RESULT) => T,
    ): Promise<T> {
        return (
            this.rejectWhenRolledBackByTheDatabase() ||
            new Promise<RESULT>((resolve, reject) => {
                this.connection.query<RESULT>(
                    mySql2QueryOptions(query, typeCast),
                    mySqlMariaDBDriverParams(params, context),
                    (error: QueryError | null, results: RESULT) => {
                        if (error) {
                            reject(error)
                        } else {
                            resolve(results)
                        }
                    },
                )
            }).then(resultOf, this.statementOfTheTransactionFailed)
        )
    }
    protected override isTransactionOpenInTheDatabase(error: unknown): boolean | undefined {
        return isTransactionOpenAfterMySqlMariaDBError(this.getErrorReason(error))
    }
    protected override isForUseInTransaction(): boolean {
        return !!this.config.forUseInTransaction
    }
    protected beginTransactionInTheDriver(_opts: BeginTransactionOpts, _context: QueryContext): Promise<void> {
        return callTransactionMethod(this.connection, 'beginTransaction')
    }
    protected doCommit(_opts: CommitOpts, _context: QueryContext): Promise<void> {
        return callTransactionMethod(this.connection, 'commit')
    }
    protected doRollback(_opts: RollbackOpts, _context: QueryContext): Promise<void> {
        return callTransactionMethod(this.connection, 'rollback')
    }
    addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return queryRunnerParamBindings.MySql2QueryRunner(params, value, type, context)
    }
    override getErrorReason(error: unknown): TsSqlErrorReason {
        return MySql2QueryRunner.getErrorReason(error, this.database)
    }
    override isSqlError(error: unknown): boolean {
        return MySql2QueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown, database?: DatabaseType): TsSqlErrorReason {
        if (error instanceof TsSqlError) {
            return error.errorReason
        }
        return getMySql2ErrorReason(error, database)
    }

    static isSqlError(error: unknown): boolean {
        return error instanceof TsSqlError || isMySql2Error(error)
    }
}

function mySql2InsertIdOf(result: unknown): unknown {
    return mySqlMariaDBInsertIdOf(result, 'insertId')
}

function callTransactionMethod(connection: Connection, method: 'beginTransaction' | 'commit' | 'rollback'): Promise<void> {
    return new Promise((resolve, reject) => {
        connection[method]((error: QueryError | null) => {
            if (error) {
                reject(error)
            } else {
                resolve(undefined)
            }
        })
    })
}

/** The query mysql2 is given, with the options of every query of the library (see mySql2QueryOptions) */
interface MySql2QueryOptions {
    /** A DATE, a DATETIME and a TIMESTAMP as their text */
    readonly dateStrings: true
    /** A BIGINT and a DECIMAL beyond the safe integers kept exact */
    readonly supportBigNumbers: true
    /** A BIGINT and a DECIMAL always as their text */
    readonly bigNumberStrings: true
    /** The rows as objects: the library reads each column by its name */
    readonly rowsAsArray: false
    /**
     * Only when the connection has a typeCast of its own, typeCast false or decimalNumbers, or the result of the query
     * has a double: a DECIMAL as its text, a DOUBLE and a FLOAT read from their text, and every other value as mysql2
     * reads it with these options
     */
    readonly typeCast?: (field: { type: string; string(encoding?: string): string | null }, next: () => unknown) => unknown
    /** The SQL of the query */
    readonly sql: string
}

/**
 * The query mysql2 is given, with the options of every query of the library, over the ones of the connection, so the
 * values are received as the library reads them whatever the connection was configured with:
 * - `dateStrings`: a DATE, a DATETIME and a TIMESTAMP as their text, which the library reads as UTC (mysql2 builds a
 *   Date from the zone of the process or of `timezone`), with the microseconds;
 * - `supportBigNumbers` and `bigNumberStrings`: a BIGINT and a DECIMAL as their exact text;
 * - `rowsAsArray: false`: the rows as objects, the library reads each column by its name;
 * - a `typeCast` only when the connection has one of its own, `typeCast: false` (every value as a Buffer) or
 *   `decimalNumbers` (which mysql2 reads only from the connection, see isTypeCastAlwaysNeeded): a typeCast given with
 *   the query replaces the one of the connection, and this one reads a DECIMAL as its text, a DOUBLE and a FLOAT from
 *   their text, and every other value as mysql2 does with the options above (`next`). A query whose result has a
 *   double gets it too (see hasDoubleResultColumn).
 */
function mySql2QueryOptions(sql: string, typeCast: boolean): MySql2QueryOptions {
    if (typeCast) {
        return { dateStrings: true, supportBigNumbers: true, bigNumberStrings: true, rowsAsArray: false, typeCast: mySql2TypeCast, sql }
    }
    return { dateStrings: true, supportBigNumbers: true, bigNumberStrings: true, rowsAsArray: false, sql }
}

/**
 * Whether the connection has a typeCast of its own, `typeCast: false` or `decimalNumbers`, which would change the
 * values: every query of the library is given the typeCast of the library, which replaces the one of the connection
 */
function isTypeCastAlwaysNeeded(connection: Connection): boolean {
    const config: unknown = 'config' in connection ? connection.config : undefined
    if (!isObjectLike(config)) {
        return false
    }
    const typeCast = 'typeCast' in config ? config.typeCast : undefined
    return typeof typeCast === 'function' || typeCast === false || ('decimalNumbers' in config && config.decimalNumbers === true)
}

/**
 * The typeCast given with the query when the connection has one that would change the values, or the result has a
 * double: a DECIMAL as its text, a DOUBLE and a FLOAT read from their text with the parser of JavaScript (mysql2 reads a
 * short one digit by digit, which can give the double next to the one MySQL sent: 982.3500870738889 is read as
 * 982.3500870738887), the rest as mysql2 does
 */
function mySql2TypeCast(field: { type: string; string(encoding?: string): string | null }, next: () => unknown): unknown {
    if (field.type === 'NEWDECIMAL' || field.type === 'DECIMAL') {
        return field.string('ascii')
    }
    if (field.type === 'DOUBLE' || field.type === 'FLOAT') {
        const text = field.string('ascii')
        return text === null ? null : Number.parseFloat(text)
    }
    return next()
}

/** Whether the result of a query of the library has a column read as a double (its typeCast reads it whole) */
function hasDoubleResultColumn(context: QueryContext): boolean {
    const columns = context.resultColumns
    if (!columns) {
        return false
    }
    for (let i = 0, length = columns.length; i < length; i++) {
        const requestedType = columns[i]!.requestedType
        if (requestedType !== undefined && isDoubleClass(requestedType)) {
            return true
        }
    }
    return false
}
