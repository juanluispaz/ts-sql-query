import type { DatabaseType } from '../QueryRunner.js'
import {
    AbstractSqliteStatementQueryRunner,
    type SqliteExecConnection,
    type SqliteQueryRunnerOptions,
    type SqliteRunResult,
} from './AbstractSqliteQueryRunner.js'
import { TsSqlError } from '../../errors/TsSqlError.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { assertDatabase } from '../AbstractQueryRunner.js'
import { getBunSqliteErrorReason, isBunSqliteError } from './errorMappers/BunSqliteErrorMapper.js'
import { queryRunnerParamBindings } from '../queryRunnerParams.js'
import { sqliteFunctionListQuery, sqliteFunctionsToRegister } from './functions/sqliteFunctions.js'
import type { SqliteFunctionsOptions } from '../../connections/sqlite/SqliteConfiguration.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

// What the query runner uses of bun:sqlite, declared here instead of imported from the types of Bun: those declare the
// globals of Bun for the whole program of the library, which runs on Node too (src/queryRunners/README.md)

/** A statement prepared by a `Database` of bun:sqlite */
export interface BunSqliteStatement {
    all(...params: unknown[]): unknown[]
    run(...params: unknown[]): SqliteRunResult
}

/** A `Database` of bun:sqlite */
export interface BunSqliteDatabase extends SqliteExecConnection {
    readonly inTransaction: boolean
    prepare(query: string): BunSqliteStatement
    query(query: string): BunSqliteStatement
    function(name: string, options: { readonly deterministic: boolean }, fn: (...args: unknown[]) => unknown): unknown
    aggregate(name: string, options: BunSqliteAggregateOptions): unknown
}

/** An aggregate function as `aggregate` of a `Database` of bun:sqlite registers it */
export interface BunSqliteAggregateOptions {
    readonly deterministic: boolean
    readonly start: null
    readonly step: (state: unknown, value: unknown) => unknown
    readonly inverse?: ((state: unknown, value: unknown) => unknown) | undefined
    readonly result: (state: unknown) => BunSqliteFunctionResult
}

/** What a function registered in bun:sqlite gives back */
export type BunSqliteFunctionResult = string | number | bigint | boolean | null | undefined

/** The options of BunSqliteQueryRunner */
export interface BunSqliteQueryRunnerConfig extends SqliteQueryRunnerOptions {}

/**
 * The query runner of SQLite through `bun:sqlite`, over a `Database`. The driver is synchronous: with
 * `SynchronousPromise` as the promise provider, the whole query runs without deferring (see `sync`).
 */
export class BunSqliteQueryRunner extends AbstractSqliteStatementQueryRunner<BunSqliteDatabase> {
    constructor(connection: BunSqliteDatabase, config?: BunSqliteQueryRunnerConfig) {
        super(connection, config)
    }

    useDatabase(database: DatabaseType): void {
        assertDatabase(database, 'sqlite', 'BunSqliteQueryRunner')
    }

    protected queryRows(query: string, params: any[]): any[] {
        return this.connection.prepare(query).all(...params)
    }
    protected runStatement(query: string, params: any[]): SqliteRunResult {
        return this.connection.prepare(query).run(...params)
    }
    /** SQLite leaves autocommit mode while a transaction is open */
    protected override isTransactionOpenInTheDatabase(_error: unknown): boolean {
        return this.connection.inTransaction
    }
    addParam(params: any[], value: any, type: DataTypeName | DataTypeClass | undefined): string {
        return queryRunnerParamBindings.BunSqliteQueryRunner(params, value, type)
    }
    override getErrorReason(error: unknown): TsSqlErrorReason {
        return BunSqliteQueryRunner.getErrorReason(error)
    }
    override isSqlError(error: unknown): boolean {
        return BunSqliteQueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown): TsSqlErrorReason {
        if (error instanceof TsSqlError) {
            return error.errorReason
        }
        return getBunSqliteErrorReason(error)
    }

    static isSqlError(error: unknown): boolean {
        return error instanceof TsSqlError || isBunSqliteError(error)
    }
}

/**
 * Registers on the database the SQL functions the library may write on SQLite, so they are always available: the
 * functions of SQLite's decimal extension and the library's own ones (tsq_) the decimal strategies of
 * SqliteConnection write, uuid, uuid_str and uuid_blob for the uuid strategy 'uuid-extension' (uuid() generates a
 * version 7 UUID), tsq_ci_replace (for replaceAllInsensitive), tsq_round_to (for a rounding), tsq_duration_sum,
 * tsq_duration_total_of and tsq_duration_round_of (for durations given whole) and tsq_zoned_wall (for a zoned date and
 * time kept as its text), with libraryFunctions = 'installed'. Every function but uuid() is registered as
 * deterministic, so it can be used in an index on an expression. A decimal function or a tsq_ci_replace the
 * database already has with the same name and number of arguments (a loaded extension, like SQLite's decimal
 * extension, or one you registered before) is left as it is: the call reads the functions of the database (pragma
 * function_list) once, before registering. The uuid functions are always registered, replacing the ones the database
 * has (the uuid extension some platforms ship generates version 4 UUIDs). options.skip names functions not to register,
 * also to keep the uuid functions the database has.
 */
export function registerSqliteFunctions(db: BunSqliteDatabase, options?: SqliteFunctionsOptions): void {
    const toRegister = sqliteFunctionsToRegister(() => db.query(sqliteFunctionListQuery).all(), options)
    for (let i = 0, length = toRegister.scalar.length; i < length; i++) {
        const sqlFunction = toRegister.scalar[i]!
        db.function(sqlFunction.name, { deterministic: sqlFunction.deterministic }, sqlFunction.fn)
    }
    for (let i = 0, length = toRegister.aggregate.length; i < length; i++) {
        const sqlFunction = toRegister.aggregate[i]!
        db.aggregate(sqlFunction.name, {
            deterministic: true,
            start: null,
            step: sqlFunction.step,
            inverse: sqlFunction.inverse,
            result: sqlFunction.result as (state: unknown) => BunSqliteFunctionResult,
        })
    }
}
