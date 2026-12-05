import type { DatabaseType } from '../QueryRunner.js'
import type { Pool, Connection } from 'oracledb'
import { OracleDBQueryRunner, type OracleDBQueryRunnerConfig } from './OracleDBQueryRunner.js'
import { AbstractOracleDBPoolQueryRunner } from './AbstractOracleDBPoolQueryRunner.js'
import type { TsSqlErrorReason } from '../../TsSqlError.js'
import { unsupportedDatabaseError } from '../AbstractQueryRunner.js'
import { queryRunnerParamBindings } from '../../utils/queryRunnerParams.js'
import type { DataTypeClass } from '../../TypeAdapter.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

/** The options of OracleDBPoolPromiseQueryRunner, the ones of OracleDBQueryRunner that apply to a pool */
export interface OracleDBPoolPromiseQueryRunnerConfig {
    /** See OracleDBQueryRunnerConfig */
    driverTypeOf?: OracleDBQueryRunnerConfig['driverTypeOf']
    /** See OracleDBQueryRunnerConfig */
    returningMaxSize?: OracleDBQueryRunnerConfig['returningMaxSize']
}

/**
 * The query runner of Oracle through `oracledb`, over the promise of a `Pool` (what `createPool()` returns): each
 * query takes a connection of the pool, and a transaction keeps one until it ends.
 */
export class OracleDBPoolPromiseQueryRunner extends AbstractOracleDBPoolQueryRunner {
    /** The promise of the `Pool` of oracledb the query runner was created with */
    readonly promisePool: Promise<Pool>

    constructor(promisePool: Promise<Pool>, config?: OracleDBPoolPromiseQueryRunnerConfig) {
        super(config)
        this.promisePool = promisePool
    }

    useDatabase(database: DatabaseType): void {
        if (database !== 'oracle') {
            throw unsupportedDatabaseError(database, 'OracleDBPoolPromiseQueryRunner', 'oracle')
        }
    }
    getNativeRunner(): Promise<Pool> {
        return this.promisePool
    }
    addParam(params: any[], value: any, type: DataTypeName | DataTypeClass | undefined): string {
        // The same binding MockQueryRunner uses to imitate this query runner
        return queryRunnerParamBindings.OracleDBPoolPromiseQueryRunner(params, value, type)
    }
    protected getConnection(): Promise<Connection> {
        return this.promisePool.then(pool => pool.getConnection())
    }

    static getErrorReason(error: unknown): TsSqlErrorReason {
        return OracleDBQueryRunner.getErrorReason(error)
    }
    static isSqlError(error: unknown): boolean {
        return OracleDBQueryRunner.isSqlError(error)
    }
}
