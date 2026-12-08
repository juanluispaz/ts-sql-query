import { TsSqlError, TsSqlProcessingError } from '../../errors/TsSqlError.js'
import type { QueryContext, QueryParam } from '../QueryContext.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { assertDatabase } from '../AbstractQueryRunner.js'
import { AbstractReservingSqlQueryRunner, changedRowsOf, rowsOfOneStatement } from '../AbstractReservingSqlQueryRunner.js'
import { nothing } from '../ManagedTransactionQueryRunner.js'
import { PostgresTransactionOutcome, checkPostgresCommit } from './postgresTransactionOutcome.js'
import type { BeginTransactionOpts, DatabaseType } from '../QueryRunner.js'
import type postgres from 'postgres'
import type { Sql, ReservedSql, TransactionSql, Parameter } from 'postgres'
import { getPostgresJsErrorReason, isPostgresJsError } from './errorMappers/PostgresJsErrorMapper.js'
import { plainTemporalResultColumns } from '../plainTemporalValues.js'
import { isPostgreSqlZonedParam, postgreSqlDriverParams, postgreSqlParamType, postgreSqlParamTypeOfSqlDataType } from './postgreSqlParamTypes.js'
import { queryRunnerParamBindings } from '../queryRunnerParams.js'
import { isProcessInUtc, rejectSessionNotInDatabaseZone, type SessionTimeZone } from '../processTimeZone.js'
import { postgreSqlOptionsTimeZone } from './postgreSqlSessionTimeZone.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'
import { isObjectLike } from '../../objects/plainObjects.js'
import { postgresJsSettingSent } from './postgresJsSettings.js'
import { getGivenSqlConnection } from '../givenSqlConnection.js'

/** The options of PostgresQueryRunner */
export interface PostgresQueryRunnerConfig {
    /**
     * The type a parameter is sent with, in every position, for a type the library doesn't know, like one of an
     * extension: the oid of the PostgreSQL type, or the parameter itself, like `sql.typed(value, oid)` or a type declared
     * in the `types` option of postgres.js; undefined to send it as the library does. It receives what the library knows
     * of the parameter (its type, its SQL data type, ...) and the value as it would be sent. A localDateTime or a
     * localTime of a database outside UTC is always sent as a timestamptz.
     */
    driverTypeOf?: ((param: QueryParam, value: unknown) => number | Parameter<unknown> | undefined) | undefined
}

/**
 * The query runner of PostgreSQL through postgres.js, over a `Sql`, a reserved connection or a transaction of
 * postgres.js.
 */
export class PostgresQueryRunner extends AbstractReservingSqlQueryRunner<Sql | TransactionSql | ReservedSql, Sql, TransactionSql, ReservedSql> {
    database: DatabaseType
    private readonly config?: PostgresQueryRunnerConfig | undefined
    /** The zone the configuration of postgres.js gives the session, checked for each query */
    private readonly sessionTimeZone: SessionTimeZone | undefined

    /** connection: the client of a pool, a connection reserved from it, or a transaction begun with it */
    constructor(connection: Sql | TransactionSql | ReservedSql, config?: PostgresQueryRunnerConfig) {
        super(connection, isPostgresJsPoolSql(connection) ? connection : undefined, isPostgresJsReservedSql(connection) ? connection : undefined)
        requirePostgresJsOptions(connection)
        this.sessionTimeZone = postgresJsSessionTimeZone(connection)
        this.database = 'postgreSql'
        this.config = config
    }
    protected override createTransactionOutcome(): PostgresTransactionOutcome {
        return new PostgresTransactionOutcome()
    }
    useDatabase(database: DatabaseType): void {
        assertDatabase(database, 'postgreSql', 'PostgresQueryRunner')
    }
    getCurrentNativeConnection(): TransactionSql | ReservedSql | undefined {
        return this.transaction || this.lowLevelTransaction
    }
    /**
     * The params as they are given to postgres.js: a parameter driverTypeOf gives a type is sent with it, and one whose type the database must receive (forceTypeCast) with the oid of its PostgreSQL
     * type, so the SQL needs no cast; the other params go untyped. A localDateTime or a localTime of a database outside
     * UTC goes as a timestamptz, whatever type is declared for it. A date or time goes as the text of
     * postgreSqlDriverParams. The params of the query are not changed: postgres.js only reads them, and its types declare
     * the values of its own types, which the values of the params are (or the values of a type the user registered in
     * postgres.js)
     */
    private driverParams(sql: Sql | TransactionSql | ReservedSql, params: readonly unknown[], context: QueryContext): postgres.ParameterOrJSON<never>[] {
        const driverTypeOf = this.config?.driverTypeOf
        const values = postgreSqlDriverParams(params, context)
        let result: unknown[] | undefined = values === params ? undefined : values
        for (let i = 0, length = params.length; i < length; i++) {
            const value = values[i]
            const param = context.getParam(i)
            // A value of a database outside UTC goes as a timestamptz, whatever type is declared for it
            const zoned = isPostgreSqlZonedParam(context, i)
            const declared = !zoned && driverTypeOf && param ? driverTypeOf(param, value) : undefined
            let typed: Parameter<unknown> | undefined
            if (typeof declared === 'number') {
                typed = sql.typed(value, declared)
            } else if (declared !== undefined) {
                typed = declared
            } else if (param?.forceTypeCast || zoned) {
                // The oid of its SQL data type, when it has a fixed one, or the one of its type. A text typed as a json or
                // a jsonb would be serialized by postgres.js as a JSON string, not as the document it is
                let ofSqlDataType = zoned ? undefined : postgreSqlParamTypeOfSqlDataType(context, i)?.oid
                if ((ofSqlDataType === 114 || ofSqlDataType === 3802) && typeof value === 'string') {
                    ofSqlDataType = undefined
                }
                const oid = ofSqlDataType ?? postgreSqlParamType(param?.requestedType, value, zoned)?.oid
                if (oid !== undefined) {
                    typed = sql.typed(value, oid)
                }
            }
            if (typed !== undefined) {
                if (!result) {
                    result = values.slice()
                }
                result[i] = typed
            }
        }
        return (result ?? values) as postgres.ParameterOrJSON<never>[]
    }
    private executeUnsafe<RESULT>(query: string, params: readonly unknown[], context: QueryContext, getResult: (result: unknown[]) => RESULT): Promise<RESULT> {
        const rejected = this.rejectWhenRolledBackByTheDatabase()
        if (rejected) {
            return rejected
        }
        const sql = this.getSql()
        let driverParams
        try {
            driverParams = this.driverParams(sql, params, context)
        } catch (error) {
            // driverTypeOf failed: nothing was sent
            return this.createRejectedPromise(error)
        }
        const plainTemporalColumns = plainTemporalResultColumns(context)
        if (plainTemporalColumns) {
            // A query with a Temporal value without zone among its result columns is read as the text of each value
            // (raw), which keeps all the digits of its fraction of a second: the parser of each column gives the
            // others what postgres.js would
            return sql
                .unsafe(query, driverParams)
                .raw()
                .then((result) => getResult(rowsOfRawResult(rowsOfOneStatement(result), plainTemporalColumns)), this.statementOfTheTransactionFailed)
        }
        // then is called to ensure the query is executed
        return sql.unsafe(query, driverParams).then(getResult, this.statementOfTheTransactionFailed)
    }
    protected executeQueryReturning(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown[]> {
        return rejectSessionNotInDatabaseZone(this.sessionTimeZone, context) || this.executeUnsafe(query, params, context, rowsOfOneStatement)
    }
    protected executeMutation(query: string, params: readonly unknown[], context: QueryContext): Promise<number> {
        return rejectSessionNotInDatabaseZone(this.sessionTimeZone, context) || this.executeUnsafe(query, params, context, changedRowsOf)
    }
    /** Without the count, which a statement that isn't an insert, an update or a delete may not give (a select) */
    protected override executeWithoutCount(query: string, params: readonly unknown[], context: QueryContext): Promise<void> {
        return rejectSessionNotInDatabaseZone(this.sessionTimeZone, context) || this.executeUnsafe(query, params, context, nothing)
    }
    protected override checkCommit(command: unknown): void {
        checkPostgresCommit(this.transactionOutcome, command)
    }
    /**
     * Only a connection already reserved for a transaction begun with executeBeginTransaction is looked at, not a
     * transaction of executeInTransaction that began meanwhile
     */
    protected override isOtherTransactionBegun(): boolean {
        return !!this.lowLevelTransaction
    }
    addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return queryRunnerParamBindings.PostgresQueryRunner(params, value, type, context)
    }
    protected driverName(): string {
        return 'postgres.js'
    }
    protected releaseReservedConnection(reserved: ReservedSql): void {
        reserved.release()
    }
    /** The name in the messages of executeInTransaction is always PostgresQueryRunner, also in a subclass */
    protected override nameInTransactionErrors(): string {
        return 'PostgresQueryRunner'
    }
    // The driver begins and commits a transaction by itself, in the function it receives. On a reserved connection it
    // can't (a reserved connection of postgres.js can't begin()), and the transaction is begun and committed on it with
    // SQL, through executeBeginTransaction and executeCommit.
    protected override driverBeginsTheTransaction(): boolean {
        return this.givenConnection !== 'reserved'
    }
    // The callback gives any, as postgres.js unwraps the array a transaction gives (UnwrapPromiseArray)
    protected beginNativeTransaction<T>(
        _opts: BeginTransactionOpts,
        options: string | undefined,
        callback: (transaction: TransactionSql) => Promise<any>,
    ): Promise<T> {
        // Only a pool begins: a transaction given can't begin inside it, and a reserved connection begins with SQL
        const pool = this.pool
        if (pool === undefined) {
            return this.createRejectedPromise(
                new TsSqlProcessingError(
                    { reason: 'NESTED_TRANSACTION_NOT_SUPPORTED' },
                    "PostgresQueryRunner wasn't created with the client of a pool of postgres.js, and only it begins a transaction",
                ),
            )
        }
        if (options) {
            return pool.begin(options, callback) as Promise<T>
        } else {
            return pool.begin(callback) as Promise<T>
        }
    }
    override getErrorReason(error: unknown): TsSqlErrorReason {
        return PostgresQueryRunner.getErrorReason(error)
    }
    override isSqlError(error: unknown): boolean {
        return PostgresQueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown): TsSqlErrorReason {
        if (error instanceof TsSqlError) {
            return error.errorReason
        }
        return getPostgresJsErrorReason(error)
    }

    static isSqlError(error: unknown): boolean {
        return error instanceof TsSqlError || isPostgresJsError(error)
    }
}

const transformDirections = ['column', 'value', 'row'] as const

/** Whether the `Sql` of postgres.js is the client of a pool (getGivenSqlConnection): neither reserved nor a transaction */
function isPostgresJsPoolSql(sql: Sql | TransactionSql | ReservedSql): sql is Sql {
    return getGivenSqlConnection(sql) === 'pool'
}

/** Whether the `Sql` of postgres.js is a connection the caller reserved (getGivenSqlConnection): it has `release` */
function isPostgresJsReservedSql(sql: Sql | TransactionSql | ReservedSql): sql is ReservedSql {
    return getGivenSqlConnection(sql) === 'reserved'
}

/**
 * What postgres.js must not do with the values of the library, which can't be undone per query; read from the options
 * of the client (a transaction or a reserved connection doesn't expose them). Thrown when the query runner is created.
 * - A transform of the results (`transform.column.from`, `value.from`, `row.from`, or `postgres.camel`...): it renames
 *   the columns the library reads by their name, or changes their values.
 * - `infer: true`, when the process doesn't run in UTC: with it postgres.js reads a `timestamp` with the zone of the
 *   process, and the values in the database are in UTC.
 */
function requirePostgresJsOptions(connection: unknown): void {
    const options = isObjectLike(connection) && 'options' in connection ? connection.options : undefined
    const transform = isObjectLike(options) && 'transform' in options ? options.transform : undefined
    for (let i = 0, length = transformDirections.length; i < length; i++) {
        const name = transformDirections[i]!
        const direction: unknown = isObjectLike(transform) ? Reflect.get(transform, name) : undefined
        const from = isObjectLike(direction) && 'from' in direction ? direction.from : undefined
        if (from) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_CONFIGURATION', name: 'transform', value: transform },
                'PostgresQueryRunner requires a postgres.js client without a transform of the results (transform.' +
                    name +
                    '.from): the library reads each column by its name, with its value as the database gives it',
            )
        }
    }
    if (isObjectLike(options) && 'infer' in options && options.infer === true && !isProcessInUtc()) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_CONFIGURATION', name: 'infer', value: true },
            'PostgresQueryRunner requires a postgres.js client without infer: true when the process does not run in UTC: with it postgres.js reads a timestamp with the zone of the process, and the date and time values are in UTC',
        )
    }
}

/**
 * The zone postgres.js gives the session (see rejectSessionNotInDatabaseZone): it sends the entries of `connection`
 * (with the parameters of the URL that aren't its own options) as settings of the session when it connects; the names
 * of the settings in any case, and `options` as the command-line options of the server (-c TimeZone=…). The last one
 * that sets it; undefined when none does. A setting postgres.js doesn't send (a falsy value) sets nothing.
 */
function postgresJsSessionTimeZone(connection: unknown): SessionTimeZone | undefined {
    const options = isObjectLike(connection) && 'options' in connection ? connection.options : undefined
    const connectionSettings = isObjectLike(options) && 'connection' in options ? options.connection : undefined
    let session: SessionTimeZone | undefined
    if (isObjectLike(connectionSettings)) {
        const keys = Object.keys(connectionSettings)
        for (let i = 0, length = keys.length; i < length; i++) {
            const key = keys[i]!
            const value: unknown = Reflect.get(connectionSettings, key)
            const name = key.toLowerCase()
            const timeZone =
                name === 'timezone' ? postgresJsSettingSent(value) : name === 'options' ? postgreSqlOptionsTimeZone(postgresJsSettingSent(value)) : undefined
            if (timeZone !== undefined) {
                session = {
                    queryRunner: 'PostgresQueryRunner',
                    timeZone,
                    name: 'connection',
                    value: connectionSettings,
                    origin: "postgres.js's connection." + key,
                }
            }
        }
    }
    return session
}

/** The decoder of the text of a raw value */
const utf8 = new TextDecoder()

/** What rowsOfRawResult reads of a result read raw, as postgres.js gives it: the text of each value of each row */
interface RawResult extends ReadonlyArray<readonly (Uint8Array | null | undefined)[]> {
    readonly columns?: readonly { readonly name: string; readonly parser?: ((text: string) => unknown) | null | undefined }[] | undefined
    readonly count: unknown
}

/** The rows of a result read raw, with the count of a mutation */
type RawResultRows = Record<string, unknown>[] & { count?: unknown }

/**
 * The rows of a result read raw (the text of each value, as a Buffer, in an array per row), as postgres.js gives them
 * otherwise: an object per row with each column by its name, parsed by the parser postgres.js has for its type, except
 * the Temporal values without zone, which stay their text. The count of a mutation is kept.
 */
function rowsOfRawResult(result: RawResult, plainTemporalColumns: string[]): RawResultRows {
    const columns = result.columns ?? []
    const columnsLength = columns.length
    // Whether each column is parsed, or stays its text
    const parsed: boolean[] = new Array(columnsLength)
    for (let i = 0; i < columnsLength; i++) {
        const column = columns[i]!
        parsed[i] = !!column.parser && !plainTemporalColumns.includes(column.name)
    }
    const rowsLength = result.length
    const rows: RawResultRows = new Array(rowsLength)
    for (let r = 0; r < rowsLength; r++) {
        const raw = result[r]!
        const row: Record<string, unknown> = {}
        for (let i = 0; i < columnsLength; i++) {
            const column = columns[i]!
            const value = raw[i]
            if (value === null || value === undefined) {
                row[column.name] = null
                continue
            }
            const text = utf8.decode(value)
            row[column.name] = parsed[i] ? column.parser!(text) : text
        }
        rows[r] = row
    }
    rows.count = result.count
    return rows
}
