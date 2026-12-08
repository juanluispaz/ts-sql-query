/// <reference types="bun-types" preserve="true" />
import { TsSqlError, TsSqlProcessingError } from '../../errors/TsSqlError.js'
import type { QueryContext } from '../QueryContext.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { unsupportedDatabaseError } from '../AbstractQueryRunner.js'
import { AbstractBunSqlQueryRunner } from '../AbstractBunSqlQueryRunner.js'
import type { BeginTransactionOpts, DatabaseType } from '../QueryRunner.js'
import type { SQL, TransactionSQL } from 'bun'
import { getBunSqlMySqlErrorReason, isBunSqlMySqlAnyError } from './errorMappers/BunSqlMySqlErrorMapper.js'
import { isTransactionOpenAfterMySqlMariaDBError } from './mySqlMariaDBTransactionRollback.js'
import { queryRunnerParamBindings } from '../queryRunnerParams.js'
import { bunSqlMySqlDriverParams } from './mySqlMariaDBParamTypes.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'
import { propertyOf } from '../../objects/plainObjects.js'

/** The options of BunSqlMySqlQueryRunner */
export interface BunSqlMySqlQueryRunnerConfig {
    /** The database: 'mySql' by default */
    database?: 'mariaDB' | 'mySql' | undefined
}

/**
 * The query runner of MySQL and MariaDB through Bun SQL, over a `SQL` created with the `mysql` or `mariadb` adapter
 * and `foundRows: true`.
 */
export class BunSqlMySqlQueryRunner extends AbstractBunSqlQueryRunner {
    constructor(connection: SQL, config: BunSqlMySqlQueryRunnerConfig = {}) {
        super(connection, config.database || 'mySql')
        const adapter = connection.options.adapter
        if (!(adapter === 'mysql' || adapter === 'mariadb')) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_CONFIGURATION', name: 'adapter', value: adapter },
                'BunSqlMySqlQueryRunner only supports Bun.SQL connections using the mysql or mariadb adapter',
            )
        }
        // Without foundRows an UPDATE counts only the rows whose values changed, not the rows it matched,
        // so the update count (and the min/max checks of executeUpdate) would be wrong.
        const foundRows = connection.options.foundRows
        if (foundRows !== true) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_CONFIGURATION', name: 'foundRows', value: foundRows },
                'BunSqlMySqlQueryRunner requires a Bun.SQL connection created with foundRows: true (or ?foundRows=true in the connection URL)',
            )
        }
    }
    override useDatabase(database: DatabaseType): void {
        if (database !== 'mySql' && database !== 'mariaDB') {
            throw unsupportedDatabaseError(database, 'BunSqlMySqlQueryRunner', 'mySql or mariaDB')
        }
        this.currentDatabase = database
    }
    protected override executeMutation(query: string, params: readonly unknown[], context: QueryContext): Promise<number> {
        const sql = this.getSql()
        return (
            this.rejectWhenRolledBackByTheDatabase() ||
            sql.unsafe(query, this.driverParams(params, context)).then(affectedRowsOf, this.statementOfTheTransactionFailed)
        )
    }
    protected override executeInsertReturningLastInsertedId(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown> {
        if (this.containsInsertReturningClause(query, context)) {
            return super.executeInsertReturningLastInsertedId(query, params, context)
        }

        const sql = this.getSql()
        return (
            this.rejectWhenRolledBackByTheDatabase() ||
            sql.unsafe(query, this.driverParams(params, context)).then(insertIdOf, this.statementOfTheTransactionFailed)
        )
    }
    protected override isTransactionOpenInTheDatabase(error: unknown): boolean | undefined {
        return isTransactionOpenAfterMySqlMariaDBError(this.getErrorReason(error))
    }
    protected override driverParams(params: readonly unknown[], context: QueryContext): readonly unknown[] {
        return bunSqlMySqlDriverParams(params, context)
    }
    override addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return queryRunnerParamBindings.BunSqlMySqlQueryRunner(params, value, type, context)
    }
    protected override createBeginTransactionOptions(opts: BeginTransactionOpts): string | undefined {
        // MySQL/MariaDB only accept the access mode in START TRANSACTION; the isolation
        // level is set beforehand on the same connection (see beginNativeTransaction).
        this.getTransactionLevel(opts)
        return this.getTransactionAccessMode(opts)
    }
    protected override beginNativeTransaction<T>(
        opts: BeginTransactionOpts,
        options: string | undefined,
        callback: (transaction: TransactionSQL) => Promise<T>,
    ): Promise<T> {
        const level = this.getTransactionLevel(opts)
        if (!level) {
            return super.beginNativeTransaction(opts, options, callback)
        }
        // SET TRANSACTION applies only to the next transaction started on that connection,
        // so the level must be set on the connection the transaction then runs on.
        return this.connection.reserve().then((reserved) => {
            return reserved
                .unsafe('set transaction isolation level ' + level)
                .then(() => {
                    return options ? reserved.begin(options, callback) : reserved.begin(callback)
                })
                .finally(() => {
                    this.releaseReservedConnection(reserved)
                })
        })
    }
    protected override createBeginTransactionQuery(opts: BeginTransactionOpts): string {
        const level = this.getTransactionLevel(opts)
        const accessMode = this.getTransactionAccessMode(opts)
        let sql = ''
        if (level) {
            sql += 'set transaction isolation level ' + level + '; '
        }
        sql += 'start transaction'
        if (accessMode) {
            sql += ' ' + accessMode
        }
        return sql
    }
    override getErrorReason(error: unknown): TsSqlErrorReason {
        return BunSqlMySqlQueryRunner.getErrorReason(error, this.database)
    }
    override isSqlError(error: unknown): boolean {
        return BunSqlMySqlQueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown, database?: DatabaseType): TsSqlErrorReason {
        if (error instanceof TsSqlError) {
            return error.errorReason
        }
        return getBunSqlMySqlErrorReason(error, database)
    }

    static isSqlError(error: unknown): boolean {
        return error instanceof TsSqlError || isBunSqlMySqlAnyError(error)
    }
}

/** The number of rows a statement changed */
function affectedRowsOf(result: unknown): number {
    const affectedRows = propertyOf(result, 'affectedRows')
    return typeof affectedRows === 'number' ? affectedRows : 0
}

/**
 * The id the insert generated, or null when it inserted no row: a suppressed `insert ignore` reports insert id 0 (null
 * is the same absence the RETURNING path reports)
 */
function insertIdOf(result: unknown): unknown {
    return propertyOf(result, 'affectedRows') === 0 ? null : propertyOf(result, 'lastInsertRowid')
}
