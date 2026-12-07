import type { DatabaseType, QueryRunner } from '../QueryRunner.js'
import type { QueryContext } from '../QueryContext.js'
import type { Pool, PoolClient } from 'pg'
import { PgQueryRunner } from './PgQueryRunner.js'
import { requirePgTextMode } from './pgConfiguration.js'
import { AbstractPoolQueryRunner, keepQueryRunnerOn, queryRunnerKeptOn } from '../AbstractPoolQueryRunner.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { assertDatabase } from '../AbstractQueryRunner.js'
import { queryRunnerParamBindings } from '../queryRunnerParams.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

/** The options of PgPoolQueryRunner */
export interface PgPoolQueryRunnerConfig {
    /** Accept a transaction begun inside another one; rejected with `NESTED_TRANSACTION_NOT_SUPPORTED` by default */
    allowNestedTransactions?: boolean | undefined
}

/**
 * The query runner of PostgreSQL through `pg`, over a `Pool`: each query takes a client of the pool, and a
 * transaction keeps one until it ends.
 */
export class PgPoolQueryRunner extends AbstractPoolQueryRunner {
    readonly database: DatabaseType
    /** The `Pool` of pg the query runner was created with */
    readonly pool: Pool
    private readonly config?: PgPoolQueryRunnerConfig | undefined

    constructor(pool: Pool, config?: PgPoolQueryRunnerConfig) {
        super()
        requirePgTextMode(pool, 'PgPoolQueryRunner')
        this.pool = pool
        this.database = 'postgreSql'
        this.config = config
    }

    useDatabase(database: DatabaseType): void {
        assertDatabase(database, 'postgreSql', 'PgPoolQueryRunner')
    }
    getNativeRunner(): Pool {
        return this.pool
    }
    override getCurrentNativeConnection(): PoolClient | undefined {
        return super.getCurrentNativeConnection() as PoolClient | undefined
    }
    addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return queryRunnerParamBindings.PgPoolQueryRunner(params, value, type, context)
    }
    protected createQueryRunner(): Promise<QueryRunner> {
        return this.pool.connect().then(this.queryRunnerOfClient)
    }
    /**
     * The query runner over a client of the pool: the one kept on the client from an earlier query when it has no
     * transaction left and the same nesting of transactions, or a new one, kept on it for the next query
     */
    private readonly queryRunnerOfClient = (connection: PoolClient): QueryRunner => {
        const kept = queryRunnerKeptOn(connection)
        if (kept instanceof PgQueryRunner && !kept.isTransactionActive() && kept.nestedTransactionsSupported === this.nestedTransactionsSupported) {
            return kept
        }
        let queryRunner
        try {
            queryRunner = new PgQueryRunner(connection, this.config)
        } catch (error) {
            // A client the pool gives in the binary mode (pg.defaults.binary) is given back
            connection.release()
            throw error
        }
        keepQueryRunnerOn(connection, queryRunner)
        return queryRunner
    }
    protected releaseQueryRunner(queryRunner: QueryRunner): void {
        ;(queryRunner.getNativeRunner() as PoolClient).release()
    }
    override get nestedTransactionsSupported(): boolean {
        return !!this.config?.allowNestedTransactions
    }

    override getErrorReason(error: unknown): TsSqlErrorReason {
        return PgQueryRunner.getErrorReason(error)
    }
    override isSqlError(error: unknown): boolean {
        return PgQueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown): TsSqlErrorReason {
        return PgQueryRunner.getErrorReason(error)
    }
    static isSqlError(error: unknown): boolean {
        return PgQueryRunner.isSqlError(error)
    }
}
