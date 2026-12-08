import type { DatabaseType } from '../QueryRunner.js'
import type { QueryContext } from '../QueryContext.js'
import type { Connection } from 'oracledb'
import { OracleDBQueryRunner, type OracleDBQueryRunnerConfig } from './OracleDBQueryRunner.js'
import { AbstractPoolQueryRunner, ignoreReleaseFailure } from '../AbstractPoolQueryRunner.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { oracleOutParam } from '../queryRunnerParams.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'
import { getOracleDBErrorReason, isOracleDBError } from './errorMappers/OracleDBErrorMapper.js'

/**
 * The base of the query runners of Oracle through `oracledb` over a pool: each query takes a connection of the pool
 * (getConnection) and runs on an OracleDBQueryRunner over it, and a transaction keeps one until it ends.
 */
export abstract class AbstractOracleDBPoolQueryRunner extends AbstractPoolQueryRunner<Connection, OracleDBQueryRunner> {
    readonly database: DatabaseType
    private readonly config?: OracleDBQueryRunnerConfig | undefined

    constructor(config: OracleDBQueryRunnerConfig | undefined) {
        super()
        this.database = 'oracle'
        this.config = config
    }

    override getCurrentNativeConnection(): Connection | undefined {
        return this.transactionConnection()
    }
    override addOutParam(params: unknown[], name: string, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return oracleOutParam(params, name, type, context)
    }
    protected queryRunnerOf(connection: Connection): OracleDBQueryRunner {
        return new OracleDBQueryRunner(connection, this.config)
    }
    protected releaseConnection(connection: Connection): void {
        connection.close().catch(ignoreReleaseFailure)
    }

    protected override errorReasonOfDriver(error: unknown): TsSqlErrorReason {
        return getOracleDBErrorReason(error)
    }
    protected override isErrorOfDriver(error: unknown): boolean {
        return isOracleDBError(error)
    }
}
