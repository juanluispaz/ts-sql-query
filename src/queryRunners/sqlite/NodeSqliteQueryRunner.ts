import type { DatabaseType } from '../QueryRunner.js'
import type { QueryContext } from '../QueryContext.js'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { AbstractSqliteStatementQueryRunner, type SqliteQueryRunnerOptions, type SqliteRunResult } from './AbstractSqliteQueryRunner.js'
import { TsSqlError, TsSqlProcessingError } from '../../errors/TsSqlError.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { assertDatabase } from '../AbstractQueryRunner.js'
import { getNodeSqliteErrorReason, isNodeSqliteError } from './errorMappers/NodeSqliteErrorMapper.js'
import { queryRunnerParamBindings } from '../queryRunnerParams.js'
import { sqliteFunctionListQuery, sqliteFunctionsToRegister } from './functions/sqliteFunctions.js'
import type { SqliteFunctionsOptions } from '../../connections/sqlite/SqliteConfiguration.js'
import { sqliteDriverParams } from './sqliteParamTypes.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

/** The options of NodeSqliteQueryRunner */
export interface NodeSqliteQueryRunnerConfig extends SqliteQueryRunnerOptions {}

/**
 * The query runner of SQLite through `node:sqlite`, over a `DatabaseSync`. The driver is synchronous: with
 * `SynchronousPromise` as the promise provider, the whole query runs without deferring (see `sync`).
 */
export class NodeSqliteQueryRunner extends AbstractSqliteStatementQueryRunner<DatabaseSync> {
    constructor(connection: DatabaseSync, config?: NodeSqliteQueryRunnerConfig) {
        super(connection, config)
    }

    useDatabase(database: DatabaseType): void {
        assertDatabase(database, 'sqlite', 'NodeSqliteQueryRunner')
    }

    protected queryRows(query: string, params: readonly unknown[]): unknown[] {
        const statement = this.connection.prepare(query)
        // A database opened with returnArrays gives each row as an array: the library reads each column by its name.
        // Per statement, so the database keeps it for its own (setReturnArrays exists since Node 22.16 and 24)
        statement.setReturnArrays?.(false)
        return statement.all(...nodeSqliteParams(params))
    }
    protected runStatement(query: string, params: readonly unknown[]): SqliteRunResult {
        return this.connection.prepare(query).run(...nodeSqliteParams(params))
    }
    /** SQLite leaves autocommit mode while a transaction is open */
    protected override isTransactionOpenInTheDatabase(_error: unknown): boolean {
        return this.connection.isTransaction
    }
    addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return queryRunnerParamBindings.NodeSqliteQueryRunner(params, value, type, context)
    }
    override getErrorReason(error: unknown): TsSqlErrorReason {
        return NodeSqliteQueryRunner.getErrorReason(error)
    }
    override isSqlError(error: unknown): boolean {
        return NodeSqliteQueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown): TsSqlErrorReason {
        if (error instanceof TsSqlError) {
            return error.errorReason
        }
        return getNodeSqliteErrorReason(error)
    }

    static isSqlError(error: unknown): boolean {
        return error instanceof TsSqlError || isNodeSqliteError(error)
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
 *
 * It needs the function and aggregate methods of node:sqlite (Node 22.16 or later, 24, 26).
 */
export function registerSqliteFunctions(db: DatabaseSync, options?: SqliteFunctionsOptions): void {
    if (typeof db.function !== 'function' || typeof db.aggregate !== 'function') {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_CONFIGURATION', name: 'db', value: db },
            "registerSqliteFunctions needs the function and aggregate methods of node:sqlite, which this version of Node doesn't have",
        )
    }
    const toRegister = sqliteFunctionsToRegister(() => db.prepare(sqliteFunctionListQuery).all(), options)
    for (let i = 0, length = toRegister.scalar.length; i < length; i++) {
        const sqlFunction = toRegister.scalar[i]!
        db.function(sqlFunction.name, { deterministic: sqlFunction.deterministic }, sqlFunction.fn)
    }
    for (let i = 0, length = toRegister.aggregate.length; i < length; i++) {
        const sqlFunction = toRegister.aggregate[i]!
        // The types of node:sqlite declare the state a value of SQLite, and it keeps any value: each function has its own
        db.aggregate<any>(sqlFunction.name, {
            deterministic: true,
            start: null,
            step: sqlFunction.step,
            inverse: sqlFunction.inverse,
            result: sqlFunction.result,
        })
    }
}

/**
 * The params as node:sqlite receives them (sqliteDriverParams), as the values its types declare: they are the values the
 * connection hands, and node:sqlite rejects, with its own error, one it can't bind
 */
function nodeSqliteParams(params: readonly unknown[]): SQLInputValue[] {
    return sqliteDriverParams(params) as SQLInputValue[]
}
