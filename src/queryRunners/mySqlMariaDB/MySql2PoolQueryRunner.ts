import type { DatabaseType, QueryRunner } from '../QueryRunner.js'
import type { QueryContext } from '../QueryContext.js'
import type { Pool, PoolConnection } from 'mysql2'
import { MySql2QueryRunner, type MySql2QueryRunnerConfig } from './MySql2QueryRunner.js'
import { AbstractPoolQueryRunner, keepQueryRunnerOn, queryRunnerKeptOn } from '../AbstractPoolQueryRunner.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { unsupportedDatabaseError } from '../AbstractQueryRunner.js'
import { queryRunnerParamBindings } from '../queryRunnerParams.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

/** The options of MySql2PoolQueryRunner */
export interface MySql2PoolQueryRunnerConfig {
    /** The database: 'mySql' by default */
    database?: 'mariaDB' | 'mySql' | undefined
}

/**
 * The query runner of MySQL and MariaDB through `mysql2`, over a `Pool`: each query takes a connection of the pool,
 * and a transaction keeps one until it ends.
 */
export class MySql2PoolQueryRunner extends AbstractPoolQueryRunner {
    private currentDatabase: 'mariaDB' | 'mySql'
    /** The options of the MySql2QueryRunner of each connection taken from the pool: the database of this query runner */
    private queryRunnerConfig: MySql2QueryRunnerConfig
    /** The `Pool` of mysql2 the query runner was created with */
    readonly pool: Pool

    constructor(pool: Pool, config: MySql2PoolQueryRunnerConfig = {}) {
        super()
        this.pool = pool
        this.currentDatabase = config.database || 'mySql'
        this.queryRunnerConfig = { database: this.currentDatabase }
    }

    /** The database the SQL is written for: MySQL or MariaDB, the one of the connection */
    get database(): DatabaseType {
        return this.currentDatabase
    }

    useDatabase(database: DatabaseType): void {
        if (database !== 'mariaDB' && database !== 'mySql') {
            throw unsupportedDatabaseError(database, 'MySql2PoolQueryRunner', 'mySql or mariaDB')
        } else {
            this.currentDatabase = database
            this.queryRunnerConfig = { database }
        }
    }
    getNativeRunner(): unknown {
        return this.pool
    }
    override getCurrentNativeConnection(): PoolConnection | undefined {
        return super.getCurrentNativeConnection() as PoolConnection | undefined
    }
    addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return queryRunnerParamBindings.MySql2PoolQueryRunner(params, value, type, context)
    }
    protected createQueryRunner(): Promise<QueryRunner> {
        return new Promise((resolve, reject) => {
            this.pool.getConnection((error, mysql2Connection) => {
                if (error) {
                    reject(error)
                } else {
                    resolve(this.queryRunnerOfConnection(mysql2Connection))
                }
            })
        })
    }
    /**
     * The query runner over a connection of the pool: the one kept on the connection from an earlier query when it has
     * no transaction left and the same database, or a new one, kept on it for the next query
     */
    private queryRunnerOfConnection(connection: PoolConnection): QueryRunner {
        const kept = queryRunnerKeptOn(connection)
        if (kept instanceof MySql2QueryRunner && !kept.isTransactionActive() && kept.database === this.currentDatabase) {
            return kept
        }
        const queryRunner = new MySql2QueryRunner(connection, this.queryRunnerConfig)
        keepQueryRunnerOn(connection, queryRunner)
        return queryRunner
    }
    protected releaseQueryRunner(queryRunner: QueryRunner): void {
        ;(queryRunner.getNativeRunner() as PoolConnection).release()
    }

    override getErrorReason(error: unknown): TsSqlErrorReason {
        return MySql2QueryRunner.getErrorReason(error, this.database)
    }
    override isSqlError(error: unknown): boolean {
        return MySql2QueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown, database?: DatabaseType): TsSqlErrorReason {
        return MySql2QueryRunner.getErrorReason(error, database)
    }
    static isSqlError(error: unknown): boolean {
        return MySql2QueryRunner.isSqlError(error)
    }
}
