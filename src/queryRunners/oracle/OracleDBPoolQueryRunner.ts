import type { DatabaseType } from '../QueryRunner.js'
import type { Pool, Connection } from 'oracledb'
import { OracleDBQueryRunner, type OracleDBQueryRunnerConfig } from './OracleDBQueryRunner.js'
import { AbstractOracleDBPoolQueryRunner } from './AbstractOracleDBPoolQueryRunner.js'
import type { TsSqlErrorReason } from '../../TsSqlError.js'
import { unsupportedDatabaseError } from '../AbstractQueryRunner.js'
import { queryRunnerParamBindings } from '../../utils/queryRunnerParams.js'
import type { DataTypeClass } from '../../TypeAdapter.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

/** The options of OracleDBPoolQueryRunner, the ones of OracleDBQueryRunner that apply to a pool */
export interface OracleDBPoolQueryRunnerConfig {
    /** See OracleDBQueryRunnerConfig */
    driverTypeOf?: OracleDBQueryRunnerConfig['driverTypeOf']
    /** See OracleDBQueryRunnerConfig */
    returningMaxSize?: OracleDBQueryRunnerConfig['returningMaxSize']
}

/**
 * The query runner of Oracle through `oracledb`, over a `Pool`: each query takes a connection of the pool, and a
 * transaction keeps one until it ends.
 */
export class OracleDBPoolQueryRunner extends AbstractOracleDBPoolQueryRunner {
    /** The `Pool` of oracledb the query runner was created with */
    readonly pool: Pool

    constructor(pool: Pool, config?: OracleDBPoolQueryRunnerConfig) {
        super(config)
        this.pool = pool
    }

    useDatabase(database: DatabaseType): void {
        if (database !== 'oracle') {
            throw unsupportedDatabaseError(database, 'OracleDBPoolQueryRunner', 'oracle')
        }
    }
    getNativeRunner(): Pool {
        return this.pool
    }
    addParam(params: any[], value: any, type: DataTypeName | DataTypeClass | undefined): string {
        // The same binding MockQueryRunner uses to imitate this query runner
        return queryRunnerParamBindings.OracleDBPoolQueryRunner(params, value, type)
    }
    protected getConnection(): Promise<Connection> {
        return this.pool.getConnection()
    }

    static getErrorReason(error: unknown): TsSqlErrorReason {
        return OracleDBQueryRunner.getErrorReason(error)
    }
    static isSqlError(error: unknown): boolean {
        return OracleDBQueryRunner.isSqlError(error)
    }
}
