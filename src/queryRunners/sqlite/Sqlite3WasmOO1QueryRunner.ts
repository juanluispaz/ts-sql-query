import type { DatabaseType } from '../QueryRunner.js'
import type { QueryContext } from '../QueryContext.js'
import type { BindingSpec, Database, Sqlite3Static, SqlValue } from '@sqlite.org/sqlite-wasm'
import { AbstractSqliteQueryRunner, type SqliteQueryRunnerOptions } from './AbstractSqliteQueryRunner.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { assertDatabase } from '../AbstractQueryRunner.js'
import { getSqlite3WasmOO1ErrorReason, isSqlite3WasmOO1Error } from './errorMappers/Sqlite3WasmOO1ErrorMapper.js'
import { queryRunnerParamBindings } from '../queryRunnerParams.js'
import { sqliteFunctionListQuery, sqliteFunctionsToRegister } from './functions/sqliteFunctions.js'
import type { SqliteFunctionsOptions } from '../../connections/sqlite/SqliteConfiguration.js'
import { sqliteDriverParams } from './sqliteParamTypes.js'
import { hasSeveralSqliteStatements, severalSqliteStatementsReadError } from './sqliteStatements.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

/** The options of Sqlite3WasmOO1QueryRunner */
export interface Sqlite3WasmOO1QueryRunnerConfig extends SqliteQueryRunnerOptions {}

/**
 * The query runner of SQLite through the OO1 API of the official WebAssembly build (`@sqlite.org/sqlite-wasm`),
 * over a `Database`. The driver is synchronous: with `SynchronousPromise` as the promise provider, the whole query runs
 * without deferring (see `sync`).
 */
export class Sqlite3WasmOO1QueryRunner extends AbstractSqliteQueryRunner<Database> {
    constructor(connection: Database, config?: Sqlite3WasmOO1QueryRunnerConfig) {
        super(connection, config)
    }

    useDatabase(database: DatabaseType): void {
        assertDatabase(database, 'sqlite', 'Sqlite3WasmOO1QueryRunner')
    }

    protected executeQueryReturning(query: string, params: readonly unknown[], _context: QueryContext): Promise<unknown[]> {
        // selectObjects runs every statement and gives the rows of the first one
        if (hasSeveralSqliteStatements(query)) {
            return this.createRejectedPromise(severalSqliteStatementsReadError('Sqlite3WasmOO1QueryRunner'))
        }
        const rejected = this.rejectWhenRolledBackByTheDatabase()
        if (rejected) {
            return rejected
        }
        try {
            const rows = this.connection.selectObjects(query, sqliteWasmParams(params))
            return this.promise.resolve(rows)
        } catch (e) {
            return this.statementOfTheTransactionFailed(e)
        }
    }
    protected executeMutation(query: string, params: readonly unknown[], _context: QueryContext): Promise<number> {
        const rejected = this.rejectWhenRolledBackByTheDatabase()
        if (rejected) {
            return rejected
        }
        try {
            this.connection.exec({ sql: query, bind: sqliteWasmParams(params) })
            return this.promise.resolve(this.connection.changes())
        } catch (e) {
            return this.statementOfTheTransactionFailed(e)
        }
    }
    protected override executeInsertReturningLastInsertedId(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown> {
        if (this.containsInsertReturningClause(context)) {
            return super.executeInsertReturningLastInsertedId(query, params, context)
        }
        const rejected = this.rejectWhenRolledBackByTheDatabase()
        if (rejected) {
            return rejected
        }
        try {
            // Of an insert written by hand, the driver says whether it gives rows
            if (this.containsInsertReturningClause(context) === undefined && this.givesRows(query)) {
                return super.executeInsertReturningLastInsertedId(query, params, context)
            }
            this.connection.exec({ sql: query, bind: sqliteWasmParams(params) })
            // A suppressed `on conflict do nothing` inserts no row; `last_insert_rowid()`
            // then still holds the previous statement's id, so fall back to null (the
            // same absence the RETURNING path reports) when nothing was inserted.
            if (this.connection.changes() === 0) {
                return this.promise.resolve(null)
            }
            // An insert without returning: the library builds one only for a compatibilityVersion below SQLite 3.35
            // (older than any build of sqlite-wasm), or the caller hands one to the query runner. The Database gives
            // the id of the inserted row no other way (sqlite3_last_insert_rowid lives on the module, which it doesn't
            // reach), and the engine runs in the same thread, so this query adds no round trip to a server
            const id = this.connection.selectValue('select last_insert_rowid()')
            return this.promise.resolve(id)
        } catch (e) {
            return this.statementOfTheTransactionFailed(e)
        }
    }
    private givesRows(query: string): boolean {
        const statement = this.connection.prepare(query)
        try {
            return statement.columnCount > 0
        } finally {
            statement.finalize()
        }
    }
    addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return queryRunnerParamBindings.Sqlite3WasmOO1QueryRunner(params, value, type, context)
    }
    protected override errorReasonOfDriver(error: unknown): TsSqlErrorReason {
        return getSqlite3WasmOO1ErrorReason(error)
    }
    protected override isErrorOfDriver(error: unknown): boolean {
        return isSqlite3WasmOO1Error(error)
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
 * The functions are also marked innocuous (they have no side effects), so a database with trusted_schema off still
 * uses them in its schema. sqlite3 is the module the database was created with: an aggregate keeps its state in the
 * aggregate context of SQLite.
 */
export function registerSqliteFunctions(db: Database, sqlite3: Sqlite3Static, options?: SqliteFunctionsOptions): void {
    const toRegister = sqliteFunctionsToRegister(() => db.selectObjects(sqliteFunctionListQuery), options)
    for (let i = 0, length = toRegister.scalar.length; i < length; i++) {
        const sqlFunction = toRegister.scalar[i]!
        const fn = sqlFunction.fn
        db.createFunction(sqlFunction.name, (_ctxPtr: number, ...args: SqlValue[]) => fn(...args), {
            arity: sqlFunction.arity,
            deterministic: sqlFunction.deterministic,
            innocuous: sqlFunction.deterministic,
        })
    }
    for (let i = 0, length = toRegister.aggregate.length; i < length; i++) {
        const sqlFunction = toRegister.aggregate[i]!
        // The state of each aggregation, by the address of its aggregate context
        const states = new Map<number, unknown>()
        const stateKey = (ctxPtr: number, create: boolean) => Number(sqlite3.capi.sqlite3_js_aggregate_context(ctxPtr, create ? 1 : 0))
        const step = sqlFunction.step
        const inverse = sqlFunction.inverse
        const result = sqlFunction.result
        const options = {
            name: sqlFunction.name,
            arity: sqlFunction.arity,
            deterministic: true,
            innocuous: true,
            xStep: (ctxPtr: number, value: SqlValue) => {
                const key = stateKey(ctxPtr, true)
                states.set(key, step(states.get(key) ?? null, value))
            },
            xFinal: (ctxPtr: number): SqlValue => {
                // Without rows SQLite gives no aggregate context, and the state is null
                const key = stateKey(ctxPtr, false)
                const state = key ? (states.get(key) ?? null) : null
                states.delete(key)
                return result(state)
            },
        }
        if (inverse) {
            db.createFunction({
                ...options,
                xValue: (ctxPtr: number): SqlValue => {
                    const key = stateKey(ctxPtr, false)
                    return result(key ? (states.get(key) ?? null) : null)
                },
                xInverse: (ctxPtr: number, value: SqlValue) => {
                    const key = stateKey(ctxPtr, true)
                    states.set(key, inverse(states.get(key) ?? null, value))
                },
            })
        } else {
            db.createFunction(options)
        }
    }
}

/**
 * The params as sqlite-wasm binds them (sqliteDriverParams), as the values its types declare: they are the values the
 * connection hands, and sqlite-wasm rejects, with its own error, one it can't bind
 */
function sqliteWasmParams(params: readonly unknown[]): BindingSpec {
    return sqliteDriverParams(params) as BindingSpec
}
