import type { DatabaseType, QueryRunner } from '../QueryRunner.js'
import type { QueryContext } from '../QueryContext.js'
import type { Connection } from 'oracledb'
import { OracleDBQueryRunner, type OracleDBQueryRunnerConfig } from './OracleDBQueryRunner.js'
import { AbstractPoolQueryRunner, ignoreReleaseFailure } from '../AbstractPoolQueryRunner.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { oracleOutParam } from '../queryRunnerParams.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

/**
 * The base of the query runners of Oracle through `oracledb` over a pool: each query takes a connection of the pool
 * (getConnection) and runs on an OracleDBQueryRunner over it, and a transaction keeps one until it ends.
 */
export abstract class AbstractOracleDBPoolQueryRunner extends AbstractPoolQueryRunner {
    readonly database: DatabaseType
    private readonly config?: OracleDBQueryRunnerConfig | undefined

    constructor(config: OracleDBQueryRunnerConfig | undefined) {
        super()
        this.database = 'oracle'
        this.config = config
    }

    override getCurrentNativeConnection(): Connection | undefined {
        return super.getCurrentNativeConnection() as Connection | undefined
    }
    override addOutParam(params: unknown[], name: string, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return oracleOutParam(params, name, type, context)
    }
    /** Takes a connection of the pool */
    protected abstract getConnection(): Promise<Connection>
    protected createQueryRunner(): Promise<QueryRunner> {
        return this.getConnection().then((connection) => new OracleDBQueryRunner(connection, this.config))
    }
    protected releaseQueryRunner(queryRunner: QueryRunner): void {
        ;(queryRunner.getNativeRunner() as Connection).close().catch(ignoreReleaseFailure)
    }

    override getErrorReason(error: unknown): TsSqlErrorReason {
        return OracleDBQueryRunner.getErrorReason(error)
    }
    override isSqlError(error: unknown): boolean {
        return OracleDBQueryRunner.isSqlError(error)
    }
}
