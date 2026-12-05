import type { DatabaseType, QueryRunner } from '../QueryRunner.js'
import type { Connection } from 'oracledb'
import { OracleDBQueryRunner, type OracleDBQueryRunnerConfig } from './OracleDBQueryRunner.js'
import { AbstractPoolQueryRunner, ignoreReleaseFailure } from '../AbstractPoolQueryRunner.js'
import type { TsSqlErrorReason } from '../../TsSqlError.js'
import { oracleOutParam } from '../../utils/queryRunnerParams.js'
import type { DataTypeClass } from '../../TypeAdapter.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

/**
 * The base of the query runners of Oracle through `oracledb` over a pool: each query takes a connection of the pool
 * (getConnection) and runs on an OracleDBQueryRunner over it, and a transaction keeps one until it ends.
 */
export abstract class AbstractOracleDBPoolQueryRunner extends AbstractPoolQueryRunner {
    readonly database: DatabaseType
    private config?: OracleDBQueryRunnerConfig | undefined

    constructor(config: OracleDBQueryRunnerConfig | undefined) {
        super()
        this.database = 'oracle'
        this.config = config
    }

    override getCurrentNativeConnection(): Connection | undefined {
        return super.getCurrentNativeConnection() as Connection | undefined
    }
    override addOutParam(params: any[], name: string, type: DataTypeName | DataTypeClass | undefined): string {
        // The same function MockQueryRunner uses to imitate this query runner
        return oracleOutParam(params, name, type)
    }
    /** Takes a connection of the pool */
    protected abstract getConnection(): Promise<Connection>
    protected createQueryRunner(): Promise<QueryRunner> {
        return this.getConnection().then(connection => new OracleDBQueryRunner(connection, this.config))
    }
    protected releaseQueryRunner(queryRunner: QueryRunner): void {
        (queryRunner.getNativeRunner() as Connection).close().catch(ignoreReleaseFailure)
    }

    override getErrorReason(error: unknown): TsSqlErrorReason {
        return OracleDBQueryRunner.getErrorReason(error)
    }
    override isSqlError(error: unknown): boolean {
        return OracleDBQueryRunner.isSqlError(error)
    }
}
