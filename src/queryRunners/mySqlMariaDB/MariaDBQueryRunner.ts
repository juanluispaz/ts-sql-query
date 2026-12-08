import type { BeginTransactionOpts, CommitOpts, DatabaseType, RollbackOpts } from '../QueryRunner.js'
import type { QueryContext } from '../QueryContext.js'
import type { Connection, QueryOptions } from 'mariadb'
import { DelegatedSetTransactionQueryRunner } from '../DelegatedSetTransactionQueryRunner.js'
import { nothing } from '../ManagedTransactionQueryRunner.js'
import { TsSqlError } from '../../errors/TsSqlError.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { unsupportedDatabaseError } from '../AbstractQueryRunner.js'
import { getMariaDBErrorReason, isMariaDBError } from './errorMappers/MariaDBErrorMapper.js'
import { isTransactionOpenAfterMySqlMariaDBError } from './mySqlMariaDBTransactionRollback.js'
import { queryRunnerParamBindings } from '../queryRunnerParams.js'
import { mySqlMariaDBDriverParams } from './mySqlMariaDBParamTypes.js'
import { mySqlMariaDBAffectedRowsOf, mySqlMariaDBInsertIdOf, mySqlMariaDBRowsOf } from './mySqlMariaDBResults.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

/**
 * The query the mariadb connector is given, with the options of every query of the library, which replace the ones of
 * the connection, so the values are received as the library reads them whatever the connection was configured with:
 * - `dateStrings`: a DATE, a DATETIME and a TIMESTAMP as their text, which the library reads as UTC (the connector
 *   builds a Date from the zone of the process or of `timezone`), with the microseconds;
 * - `supportBigNumbers: false`, `bigIntAsNumber: false`, `decimalAsNumber: false` and `insertIdAsNumber: false`: a
 *   BIGINT and the id of an inserted row as a bigint, and a DECIMAL as its text, all exact (with supportBigNumbers the
 *   connector gives a BIGINT and the id as text, exact too, but a bigint is what the library always received; without
 *   it bigNumberStrings has no effect);
 * - `rowsAsArray: false`, `metaAsArray: false`, `nestTables: false`: the rows as objects with a key per column,
 *   the library reads each column by its name;
 * - `typeCast: undefined`: no function of the user changes the values (the connector skips a typeCast that is not
 *   set, and its typing doesn't admit undefined).
 */
function mariaDBQueryOptions(sql: string): QueryOptions {
    return {
        dateStrings: true,
        supportBigNumbers: false,
        bigIntAsNumber: false,
        decimalAsNumber: false,
        insertIdAsNumber: false,
        rowsAsArray: false,
        metaAsArray: false,
        nestTables: false,
        typeCast: undefined,
        sql,
    } as unknown as QueryOptions
}

/** The id the insert generated, as mariadb gives it (insertId, a bigint), or null when it inserted no row */
function mariaDBInsertIdOf(result: unknown): unknown {
    return mySqlMariaDBInsertIdOf(result, 'insertId')
}

/** The options of MariaDBQueryRunner */
export interface MariaDBQueryRunnerConfig {
    /** The database: 'mariaDB' by default; the connection sets its own when it receives the query runner */
    database?: 'mariaDB' | 'mySql' | undefined
    /** The connection is in a transaction that something else began, and that something else ends: none begins on it */
    forUseInTransaction?: boolean | undefined
}

/**
 * The query runner of MariaDB and MySQL through the driver `mariadb`, over a `Connection`.
 */
export class MariaDBQueryRunner extends DelegatedSetTransactionQueryRunner {
    private currentDatabase: DatabaseType
    /** The `Connection` of mariadb the query runner was created with */
    readonly connection: Connection

    private readonly config: MariaDBQueryRunnerConfig

    constructor(connection: Connection, config: MariaDBQueryRunnerConfig = {}) {
        super()
        this.connection = connection
        this.config = config
        this.currentDatabase = config.database || 'mariaDB'
    }

    /** The database the SQL is written for: MySQL or MariaDB, the one of the connection */
    get database(): DatabaseType {
        return this.currentDatabase
    }

    useDatabase(database: DatabaseType): void {
        if (database !== 'mariaDB' && database !== 'mySql') {
            throw unsupportedDatabaseError(database, 'MariaDBQueryRunner', 'mariaDB or mySql')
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
        return (
            this.rejectWhenRolledBackByTheDatabase() ||
            this.connection
                .query(mariaDBQueryOptions(query), mySqlMariaDBDriverParams(params, context))
                .then(mySqlMariaDBRowsOf<unknown[]>, this.statementOfTheTransactionFailed)
        )
    }
    protected executeMutation(query: string, params: readonly unknown[], context: QueryContext): Promise<number> {
        return (
            this.rejectWhenRolledBackByTheDatabase() ||
            this.connection
                .query(mariaDBQueryOptions(query), mySqlMariaDBDriverParams(params, context))
                .then(mySqlMariaDBAffectedRowsOf, this.statementOfTheTransactionFailed)
        )
    }
    /** Without the count, which a statement that isn't an insert, an update or a delete may not give (a select) */
    protected override executeWithoutCount(query: string, params: readonly unknown[], context: QueryContext): Promise<void> {
        return (
            this.rejectWhenRolledBackByTheDatabase() ||
            this.connection.query(mariaDBQueryOptions(query), mySqlMariaDBDriverParams(params, context)).then(nothing, this.statementOfTheTransactionFailed)
        )
    }
    protected override executeInsertReturningLastInsertedId(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown> {
        if (this.containsInsertReturningClause(query, context)) {
            return super.executeInsertReturningLastInsertedId(query, params, context)
        }

        return (
            this.rejectWhenRolledBackByTheDatabase() ||
            this.connection
                .query(mariaDBQueryOptions(query), mySqlMariaDBDriverParams(params, context))
                .then(mariaDBInsertIdOf, this.statementOfTheTransactionFailed)
        )
    }
    protected override isTransactionOpenInTheDatabase(error: unknown): boolean | undefined {
        return isTransactionOpenAfterMySqlMariaDBError(this.getErrorReason(error))
    }
    protected override isForUseInTransaction(): boolean {
        return !!this.config.forUseInTransaction
    }
    protected beginTransactionInTheDriver(_opts: BeginTransactionOpts, _context: QueryContext): Promise<void> {
        return this.connection.beginTransaction()
    }
    protected doCommit(_opts: CommitOpts, _context: QueryContext): Promise<void> {
        return this.connection.commit()
    }
    protected doRollback(_opts: RollbackOpts, _context: QueryContext): Promise<void> {
        return this.connection.rollback()
    }
    addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return queryRunnerParamBindings.MariaDBQueryRunner(params, value, type, context)
    }
    override getErrorReason(error: unknown): TsSqlErrorReason {
        return MariaDBQueryRunner.getErrorReason(error, this.database)
    }
    override isSqlError(error: unknown): boolean {
        return MariaDBQueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown, database?: DatabaseType): TsSqlErrorReason {
        if (error instanceof TsSqlError) {
            return error.errorReason
        }
        return getMariaDBErrorReason(error, database)
    }

    static isSqlError(error: unknown): boolean {
        return error instanceof TsSqlError || isMariaDBError(error)
    }
}
