/// <reference types="bun-types" />

import { TsSqlError, TsSqlProcessingError } from '../../errors/TsSqlError.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { AbstractBunSqlQueryRunner } from '../AbstractBunSqlQueryRunner.js'
import type { SQL } from 'bun'
import { PostgresTransactionOutcome } from './postgresTransactionOutcome.js'
import { getBunSqlPostgresErrorReason, isBunSqlPostgresError } from './errorMappers/BunSqlPostgresErrorMapper.js'
import { queryRunnerParamBindings } from '../queryRunnerParams.js'
import { postgreSqlDriverParams } from './postgreSqlParamTypes.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

/**
 * The query runner of PostgreSQL through Bun SQL, over a `SQL` created with the `postgres` adapter.
 */
export class BunSqlPostgresQueryRunner extends AbstractBunSqlQueryRunner {
    declare protected readonly transactionOutcome: PostgresTransactionOutcome

    constructor(connection: SQL) {
        super(connection, 'postgreSql')
        const adapter = connection.options.adapter
        if (!(adapter === undefined || adapter === 'postgres')) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_CONFIGURATION', name: 'adapter', value: adapter },
                'BunSqlPostgresQueryRunner only supports Bun.SQL connections using the postgres adapter',
            )
        }
    }
    protected override createTransactionOutcome(): PostgresTransactionOutcome {
        return new PostgresTransactionOutcome()
    }
    protected override driverParams(params: any[]): any[] {
        return postgreSqlDriverParams(params)
    }
    override addParam(params: any[], value: any, type: DataTypeName | DataTypeClass | undefined): string {
        return queryRunnerParamBindings.BunSqlPostgresQueryRunner(params, value, type)
    }
    protected override checkCommit(command: unknown): void {
        this.transactionOutcome.checkCommit(command)
    }
    override getErrorReason(error: unknown): TsSqlErrorReason {
        return BunSqlPostgresQueryRunner.getErrorReason(error)
    }
    override isSqlError(error: unknown): boolean {
        return BunSqlPostgresQueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown): TsSqlErrorReason {
        if (error instanceof TsSqlError) {
            return error.errorReason
        }
        return getBunSqlPostgresErrorReason(error)
    }

    static isSqlError(error: unknown): boolean {
        return error instanceof TsSqlError || isBunSqlPostgresError(error)
    }
}
