import type { BeginTransactionOpts, CommitOpts, DatabaseType, RollbackOpts } from './QueryRunner.js'
import type { Connection, QueryError, ResultSetHeader, RowDataPacket } from 'mysql2'
import { DelegatedSetTransactionQueryRunner } from './DelegatedSetTransactionQueryRunner.js'
import { TsSqlError, TsSqlProcessingError, type TsSqlErrorReason } from '../TsSqlError.js'
import { getMySql2ErrorReason, isMySql2Error } from './connectorErrorMappers/MySql2ErrorMapper.js'
import { isTransactionOpenAfterMySqlMariaDBError } from '../utils/mySqlMariaDB/mySqlMariaDBTransactionRollback.js'
import { queryRunnerParamBindings } from '../utils/queryRunnerParams.js'
import { mySqlMariaDBDriverParams } from '../utils/mySqlMariaDB/mySqlMariaDBParamTypes.js'
import type { DataTypeClass } from '../TypeAdapter.js'
import { existingQueryContextOf } from '../internal/QueryContextImpl.js'
import { __isDoubleClass } from '../typeSystem/dataTypeQuestions.js'
import type { DataTypeName } from '../typeSystem/dataTypeNames.js'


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

    private config: MySql2QueryRunnerConfig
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
            throw new TsSqlProcessingError({ reason: 'UNSUPPORTED_DATABASE', database }, 'Unsupported database: ' + database + '. MySql2QueryRunner only supports mySql or mariaDB databases')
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

    protected executeQueryReturning(query: string, params: any[]): Promise<any[]> {
        return this.rejectWhenRolledBackByTheDatabase() || new Promise<any[]>((resolve, reject) => {
            this.connection.query(mySql2QueryOptions(query, this.typeCastAlways || hasDoubleResultColumn(params)), mySqlMariaDBDriverParams(params), (error: QueryError | null, results: RowDataPacket[]) => {
                if (error) {
                    reject(error)
                } else {
                    resolve(results)
                }
            })
        }).catch(this.statementOfTheTransactionFailed)
    }
    protected executeMutation(query: string, params: any[]): Promise<number> {
        return this.rejectWhenRolledBackByTheDatabase() || new Promise<number>((resolve, reject) => {
            this.connection.query(mySql2QueryOptions(query, this.typeCastAlways), mySqlMariaDBDriverParams(params), (error: QueryError | null, results: ResultSetHeader) => {
                if (error) {
                    reject(error)
                } else {
                    resolve(results.affectedRows)
                }
            })
        }).catch(this.statementOfTheTransactionFailed)
    }
    protected override executeInsertReturningLastInsertedId(query: string, params: any[]): Promise<any> {
        if (this.containsInsertReturningClause(query, params)) {
            return super.executeInsertReturningLastInsertedId(query, params)
        }
        
        return this.rejectWhenRolledBackByTheDatabase() || new Promise((resolve, reject) => {
            this.connection.query(mySql2QueryOptions(query, this.typeCastAlways), mySqlMariaDBDriverParams(params), (error: QueryError | null, results: ResultSetHeader) => {
                if (error) {
                    reject(error)
                } else {
                    // A suppressed `insert ignore` inserts no row and reports insert id 0: fall back to null (the
                    // same absence the RETURNING path reports) when nothing was inserted.
                    resolve(results.affectedRows === 0 ? null : results.insertId)
                }
            })
        }).catch(this.statementOfTheTransactionFailed)
    }
    protected override isTransactionOpenInTheDatabase(error: unknown): boolean | undefined {
        return isTransactionOpenAfterMySqlMariaDBError(this.getErrorReason(error))
    }
    override executeBeginTransaction(opts?: BeginTransactionOpts): Promise<void> {
        if (this.config.forUseInTransaction) {
            return this.rejectBeginInsideAManagedTransaction()
        }
        return super.executeBeginTransaction(opts)
    }
    protected beginTransactionInTheDriver(_opts: BeginTransactionOpts): Promise<void> {
        return new Promise((resolve, reject) => {
            this.connection.beginTransaction((error: QueryError | null) => {
                if (error) {
                    reject(error)
                } else {
                    resolve(undefined)
                }
            })
        })
    }
    protected doCommit(_opts: CommitOpts): Promise<void> {
        return new Promise((resolve, reject) => {
            this.connection.commit((error: QueryError | null) => {
                if (error) {
                    reject(error)
                } else {
                    resolve(undefined)
                }
            })
        })
    }
    protected doRollback(_opts: RollbackOpts): Promise<void> {
        return new Promise((resolve, reject) => {
            this.connection.rollback((error: QueryError | null) => {
                if (error) {
                    reject(error)
                } else {
                    resolve(undefined)
                }
            })
        })
    }
    addParam(params: any[], value: any, type: DataTypeName | DataTypeClass | undefined): string {
        // The same binding MockQueryRunner uses to imitate this query runner
        return queryRunnerParamBindings.MySql2QueryRunner(params, value, type)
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
    readonly typeCast?: (field: { type: string, string(encoding?: string): string | null }, next: () => unknown) => unknown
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
    const config = (connection as { config?: { typeCast?: unknown, decimalNumbers?: unknown } }).config
    return typeof config?.typeCast === 'function' || config?.typeCast === false || config?.decimalNumbers === true
}

/**
 * The typeCast given with the query when the connection has one that would change the values, or the result has a
 * double: a DECIMAL as its text, a DOUBLE and a FLOAT read from their text with the parser of JavaScript (mysql2 reads a
 * short one digit by digit, which can give the double next to the one MySQL sent: 982.3500870738889 is read as
 * 982.3500870738887), the rest as mysql2 does
 */
function mySql2TypeCast(field: { type: string, string(encoding?: string): string | null }, next: () => unknown): unknown {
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
function hasDoubleResultColumn(params: any[]): boolean {
    const columns = existingQueryContextOf(params)?.resultColumns
    if (!columns) {
        return false
    }
    for (let i = 0, length = columns.length; i < length; i++) {
        const requestedType = columns[i]!.requestedType
        if (requestedType !== undefined && __isDoubleClass(requestedType)) {
            return true
        }
    }
    return false
}
