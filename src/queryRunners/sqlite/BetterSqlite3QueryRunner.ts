import type { DatabaseType, PromiseProvider } from '../QueryRunner.js'
import type { Database } from 'better-sqlite3'
import { AbstractSqliteStatementQueryRunner, type SqliteRunResult } from './AbstractSqliteQueryRunner.js'
import { TsSqlError, type TsSqlErrorReason } from "../../TsSqlError.js"
import { unsupportedDatabaseError } from '../AbstractQueryRunner.js'
import { getBetterSqlite3ErrorReason, isBetterSqlite3Error } from './errorMappers/BetterSqlite3ErrorMapper.js'
import { queryRunnerParamBindings } from '../../utils/queryRunnerParams.js'
import { sqliteFunctionListQuery, sqliteFunctionsToRegister } from '../../utils/sqlite/sqliteFunctions.js'
import type { SqliteFunctionsOptions } from '../../connections/SqliteConfiguration.js'
import { sqliteDriverParams } from '../../utils/sqlite/sqliteParamTypes.js'
import type { DataTypeClass } from '../../TypeAdapter.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

/** The options of BetterSqlite3QueryRunner */
export interface BetterSqlite3QueryRunnerConfig {
    /**
     * The provider of the promises, like `SynchronousPromise`, to run the queries without deferring; the global
     * `Promise` by default
     */
    promise?: PromiseProvider
    /** The connection is in a transaction that something else began, and that something else ends: none begins on it */
    forUseInTransaction?: boolean | undefined
}

/**
 * The query runner of SQLite through `better-sqlite3`, over a `Database`. The driver is synchronous: with
 * `SynchronousPromise` as the promise provider, the whole query runs without deferring (see `sync`).
 */
export class BetterSqlite3QueryRunner extends AbstractSqliteStatementQueryRunner<Database> {
    constructor(connection: Database, config?: BetterSqlite3QueryRunnerConfig) {
        super(connection, config)
    }

    useDatabase(database: DatabaseType): void {
        if (database !== 'sqlite') {
            throw unsupportedDatabaseError(database, 'BetterSqlite3QueryRunner', 'sqlite')
        }
    }

    protected queryRows(query: string, params: any[]): any[] {
        return this.connection.prepare(query).all(this.bindParams(params))
    }
    protected runStatement(query: string, params: any[]): SqliteRunResult {
        return this.connection.prepare(query).run(this.bindParams(params))
    }
    /** SQLite leaves autocommit mode while a transaction is open */
    protected override isTransactionOpenInTheDatabase(_error: unknown): boolean {
        return this.connection.inTransaction
    }
    addParam(params: any[], value: any, type: DataTypeName | DataTypeClass | undefined): string {
        // The same binding MockQueryRunner uses to imitate this query runner
        return queryRunnerParamBindings.BetterSqlite3QueryRunner(params, value, type)
    }
    /**
     * The params as better-sqlite3 binds them: an array binds only the anonymous `?` parameters, so the numbered `?NNN`
     * placeholders this runner emits are bound from an object keyed by their number; a boolean goes as 1 or 0.
     */
    protected bindParams(params: any[]): Record<number, any> {
        const driverParams = sqliteDriverParams(params)
        const result: Record<number, any> = {}
        for (let i = 0, length = driverParams.length; i < length; i++) {
            result[i + 1] = driverParams[i]
        }
        return result
    }
    override getErrorReason(error: unknown): TsSqlErrorReason {
        return BetterSqlite3QueryRunner.getErrorReason(error)
    }
    override isSqlError(error: unknown): boolean {
        return BetterSqlite3QueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown): TsSqlErrorReason {
        if (error instanceof TsSqlError) {
            return error.errorReason
        }
        return getBetterSqlite3ErrorReason(error)
    }

    static isSqlError(error: unknown): boolean {
        return error instanceof TsSqlError || isBetterSqlite3Error(error)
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
export function registerSqliteFunctions(db: Database, options?: SqliteFunctionsOptions): void {
    const toRegister = sqliteFunctionsToRegister(() => db.prepare(sqliteFunctionListQuery).all(), options)
    for (const sqlFunction of toRegister.scalar) {
        const fn = sqlFunction.fn
        // better-sqlite3 gives a blob back from a Buffer, and takes the number of arguments from the length of the function
        const wrapped = (...args: unknown[]) => {
            const result = fn(...args)
            return result instanceof Uint8Array && !Buffer.isBuffer(result) ? Buffer.from(result.buffer, result.byteOffset, result.byteLength) : result
        }
        Object.defineProperty(wrapped, 'length', { value: sqlFunction.arity })
        db.function(sqlFunction.name, { deterministic: sqlFunction.deterministic }, wrapped)
    }
    for (const sqlFunction of toRegister.aggregate) {
        const inverse = sqlFunction.inverse
        db.aggregate<any>(sqlFunction.name, {
            deterministic: true,
            start: null,
            step: sqlFunction.step,
            ...(inverse ? { inverse: inverse } : {}),
            result: sqlFunction.result,
        })
    }
}
