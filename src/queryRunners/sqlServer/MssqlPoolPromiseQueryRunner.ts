import type { BeginTransactionOpts, DatabaseType, QueryRunner } from '../QueryRunner.js'
import type { QueryContext } from '../QueryContext.js'
import type { ConnectionPool, Transaction } from 'mssql'
import { MssqlPoolQueryRunner, sqlServerTransactionAccessMode, type MssqlPoolQueryRunnerConfig } from './MssqlPoolQueryRunner.js'
import { AbstractPoolQueryRunner } from '../AbstractPoolQueryRunner.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { assertDatabase } from '../AbstractQueryRunner.js'
import { queryRunnerParamBindings } from '../queryRunnerParams.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

/** The options of MssqlPoolPromiseQueryRunner */
export interface MssqlPoolPromiseQueryRunnerConfig {
    /** See MssqlPoolQueryRunnerConfig */
    driverTypeOf?: MssqlPoolQueryRunnerConfig['driverTypeOf']
}

/**
 * The query runner of SQL Server through `mssql`, over the promise of a `ConnectionPool` (what `connect()` returns):
 * each query runs on a MssqlPoolQueryRunner over the pool once it's connected.
 */
export class MssqlPoolPromiseQueryRunner extends AbstractPoolQueryRunner {
    readonly database: DatabaseType
    /** The promise of the `ConnectionPool` of mssql the query runner was created with */
    readonly promisePool: Promise<ConnectionPool>
    private readonly config?: MssqlPoolPromiseQueryRunnerConfig | undefined
    /** The query runner over the pool, created by the first query and used again outside a transaction */
    private keptQueryRunner?: MssqlPoolQueryRunner | undefined

    constructor(promisePool: Promise<ConnectionPool>, config?: MssqlPoolPromiseQueryRunnerConfig) {
        super()
        this.promisePool = promisePool
        this.database = 'sqlServer'
        this.config = config
    }

    useDatabase(database: DatabaseType): void {
        assertDatabase(database, 'sqlServer', 'MssqlPoolPromiseQueryRunner')
    }
    getNativeRunner(): Promise<ConnectionPool> {
        return this.promisePool
    }
    override getCurrentNativeConnection(): Transaction | undefined {
        return super.getCurrentNativeConnection() as Transaction | undefined
    }
    addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return queryRunnerParamBindings.MssqlPoolPromiseQueryRunner(params, value, type, context)
    }
    /** SQL Server has no access mode for a transaction */
    protected override getTransactionAccessMode(opts: BeginTransactionOpts): string | undefined {
        return sqlServerTransactionAccessMode(this.database, opts)
    }
    protected createQueryRunner(): Promise<QueryRunner> {
        return this.promisePool.then(this.queryRunnerOfPool)
    }
    /** The query runner over the pool of an earlier query, when it has no transaction, or a new one */
    private readonly queryRunnerOfPool = (pool: ConnectionPool): QueryRunner => {
        const kept = this.keptQueryRunner
        if (kept !== undefined && kept.pool === pool && !kept.isTransactionActive()) {
            return kept
        }
        const queryRunner = new MssqlPoolQueryRunner(pool, this.config)
        this.keptQueryRunner = queryRunner
        return queryRunner
    }
    protected releaseQueryRunner(_queryRunner: QueryRunner): void {}

    override getErrorReason(error: unknown): TsSqlErrorReason {
        return MssqlPoolQueryRunner.getErrorReason(error)
    }
    override isSqlError(error: unknown): boolean {
        return MssqlPoolQueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown): TsSqlErrorReason {
        return MssqlPoolQueryRunner.getErrorReason(error)
    }
    static isSqlError(error: unknown): boolean {
        return MssqlPoolQueryRunner.isSqlError(error)
    }
}
