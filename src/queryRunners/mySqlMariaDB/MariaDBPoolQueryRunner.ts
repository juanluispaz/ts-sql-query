import type { DatabaseType } from '../QueryRunner.js'
import type { QueryContext } from '../QueryContext.js'
import type { Pool, PoolConnection } from 'mariadb'
import { MariaDBQueryRunner, type MariaDBQueryRunnerConfig } from './MariaDBQueryRunner.js'
import { AbstractPoolQueryRunner, ignoreReleaseFailure } from '../AbstractPoolQueryRunner.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { unsupportedDatabaseError } from '../AbstractQueryRunner.js'
import { queryRunnerParamBindings } from '../queryRunnerParams.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

/** The options of MariaDBPoolQueryRunner */
export interface MariaDBPoolQueryRunnerConfig {
    /** The database: 'mariaDB' by default */
    database?: 'mariaDB' | 'mySql' | undefined
}

/**
 * The query runner of MariaDB and MySQL through the driver `mariadb`, over a `Pool`: each query takes a connection of
 * the pool, and a transaction keeps one until it ends.
 */
export class MariaDBPoolQueryRunner extends AbstractPoolQueryRunner<PoolConnection, MariaDBQueryRunner> {
    private currentDatabase: 'mariaDB' | 'mySql'
    /** The options of the MariaDBQueryRunner of each connection taken from the pool: the database of this query runner */
    private queryRunnerConfig: MariaDBQueryRunnerConfig
    /** The `Pool` of mariadb the query runner was created with */
    readonly pool: Pool

    constructor(pool: Pool, config: MariaDBPoolQueryRunnerConfig = {}) {
        super()
        this.pool = pool
        this.currentDatabase = config.database || 'mariaDB'
        this.queryRunnerConfig = { database: this.currentDatabase }
    }

    /** The database the SQL is written for: MySQL or MariaDB, the one of the connection */
    get database(): DatabaseType {
        return this.currentDatabase
    }

    useDatabase(database: DatabaseType): void {
        if (database !== 'mariaDB' && database !== 'mySql') {
            throw unsupportedDatabaseError(database, 'MariaDBPoolQueryRunner', 'mariaDB or mySql')
        } else {
            this.currentDatabase = database
            this.queryRunnerConfig = { database }
        }
    }
    getNativeRunner(): unknown {
        return this.pool
    }
    override getCurrentNativeConnection(): PoolConnection | undefined {
        return this.transactionConnection()
    }
    addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return queryRunnerParamBindings.MariaDBPoolQueryRunner(params, value, type, context)
    }
    protected getConnection(): Promise<PoolConnection> {
        return this.pool.getConnection()
    }
    protected queryRunnerOf(connection: PoolConnection): MariaDBQueryRunner {
        return new MariaDBQueryRunner(connection, this.queryRunnerConfig)
    }
    protected releaseConnection(connection: PoolConnection): void {
        connection.release().catch(ignoreReleaseFailure)
    }

    override getErrorReason(error: unknown): TsSqlErrorReason {
        return MariaDBQueryRunner.getErrorReason(error, this.database)
    }
    override isSqlError(error: unknown): boolean {
        return MariaDBQueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown, database?: DatabaseType): TsSqlErrorReason {
        return MariaDBQueryRunner.getErrorReason(error, database)
    }
    static isSqlError(error: unknown): boolean {
        return MariaDBQueryRunner.isSqlError(error)
    }
}
