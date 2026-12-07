import { TsSqlError, TsSqlProcessingError } from '../../errors/TsSqlError.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { assertDatabase } from '../AbstractQueryRunner.js'
import { AbstractReservingSqlQueryRunner, countOf, resultItself } from '../AbstractReservingSqlQueryRunner.js'
import { PostgresTransactionOutcome } from './postgresTransactionOutcome.js'
import type { BeginTransactionOpts, DatabaseType } from '../QueryRunner.js'
import type { Sql, ReservedSql, TransactionSql, Parameter } from 'postgres'
import { getPostgresJsErrorReason, isPostgresJsError } from './errorMappers/PostgresJsErrorMapper.js'
import { plainTemporalResultColumns } from '../plainTemporalValues.js'
import { isPostgreSqlZonedParam, postgreSqlDriverParams, postgreSqlParamType, postgreSqlParamTypeOfSqlDataType } from './postgreSqlParamTypes.js'
import { queryRunnerParamBindings } from '../queryRunnerParams.js'
import { isProcessInUtc, rejectSessionNotInDatabaseZone, type SessionTimeZone } from '../processTimeZone.js'
import { postgreSqlOptionsTimeZone } from './postgreSqlSessionTimeZone.js'
import { existingParamContextOf } from '../QueryContextImpl.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'
import type { QueryParamContext } from '../QueryContext.js'
import { isObjectLike } from '../../values/plainObjects.js'

/** The options of PostgresQueryRunner */
export interface PostgresQueryRunnerConfig {
    /**
     * The type a parameter is sent with, in every position, for a type the library doesn't know, like one of an
     * extension: the oid of the PostgreSQL type, or the parameter itself, like `sql.typed(value, oid)` or a type declared
     * in the `types` option of postgres.js; undefined to send it as the library does. It receives what the library knows
     * of the parameter (its type, its SQL data type, ...) and the value as it would be sent. A localDateTime or a
     * localTime of a database outside UTC is always sent as a timestamptz.
     */
    driverTypeOf?: ((param: QueryParamContext, value: unknown) => number | Parameter<any> | undefined) | undefined
}

/**
 * The query runner of PostgreSQL through postgres.js, over a `Sql`, a reserved connection or a transaction of
 * postgres.js.
 */
export class PostgresQueryRunner extends AbstractReservingSqlQueryRunner<Sql, TransactionSql, ReservedSql> {
    database: DatabaseType
    declare protected readonly transactionOutcome: PostgresTransactionOutcome
    private config?: PostgresQueryRunnerConfig | undefined
    /** The zone the configuration of postgres.js gives the session, checked for each query */
    private readonly sessionTimeZone: SessionTimeZone | undefined

    /** connection: the client of a pool, a connection reserved from it, or a transaction begun with it */
    constructor(connection: Sql | TransactionSql | ReservedSql, config?: PostgresQueryRunnerConfig) {
        // Only a pool client is asked to reserve or begin (see givenConnection)
        super(connection as Sql)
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
     * postgreSqlDriverParams. The params of the query are not changed.
     */
    private driverParams(sql: Sql | TransactionSql | ReservedSql, params: any[]): any[] {
        const driverTypeOf = this.config?.driverTypeOf
        const values = postgreSqlDriverParams(params)
        let result: any[] | undefined = values === params ? undefined : values
        for (let i = 0, length = params.length; i < length; i++) {
            const value = values[i]
            const param = existingParamContextOf(params, i)
            // A value of a database outside UTC goes as a timestamptz, whatever type is declared for it
            const zoned = isPostgreSqlZonedParam(params, i)
            const declared = !zoned && driverTypeOf && param ? driverTypeOf(param, value) : undefined
            let typed: Parameter<any> | undefined
            if (typeof declared === 'number') {
                typed = sql.typed(value, declared)
            } else if (declared !== undefined) {
                typed = declared
            } else if (param?.forceTypeCast || zoned) {
                // The oid of its SQL data type, when it has a fixed one, or the one of its type. A text typed as a json or
                // a jsonb would be serialized by postgres.js as a JSON string, not as the document it is
                let ofSqlDataType = zoned ? undefined : postgreSqlParamTypeOfSqlDataType(params, i)?.oid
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
        return result ?? params
    }
    private executeUnsafe<RESULT>(query: string, params: any[], getResult: (result: any) => RESULT): Promise<RESULT> {
        const rejected = this.rejectWhenRolledBackByTheDatabase()
        if (rejected) {
            return rejected
        }
        const sql = this.getSql()
        let driverParams
        try {
            driverParams = this.driverParams(sql, params)
        } catch (error) {
            // driverTypeOf failed: nothing was sent
            return this.createRejectedPromise(error)
        }
        const plainTemporalColumns = plainTemporalResultColumns(params)
        if (plainTemporalColumns) {
            // A query with a Temporal value without zone among its result columns is read as the text of each value
            // (raw), which keeps all the digits of its fraction of a second: the parser of each column gives the
            // others what postgres.js would
            return sql
                .unsafe(query, driverParams)
                .raw()
                .then((result) => getResult(rowsOfRawResult(result, plainTemporalColumns)), this.statementOfTheTransactionFailed)
        }
        // then is called to ensure the query is executed
        return sql.unsafe(query, driverParams).then(getResult, this.statementOfTheTransactionFailed)
    }
    protected executeQueryReturning(query: string, params: any[]): Promise<any[]> {
        return rejectSessionNotInDatabaseZone(this.sessionTimeZone, params) || this.executeUnsafe(query, params, resultItself)
    }
    protected executeMutation(query: string, params: any[]): Promise<number> {
        return rejectSessionNotInDatabaseZone(this.sessionTimeZone, params) || this.executeUnsafe(query, params, countOf)
    }
    protected override checkCommit(command: unknown): void {
        this.transactionOutcome.checkCommit(command)
    }
    /**
     * Only a connection already reserved for a transaction begun with executeBeginTransaction is looked at, not a
     * transaction of executeInTransaction that began meanwhile
     */
    protected override isOtherTransactionBegun(): boolean {
        return !!this.lowLevelTransaction
    }
    addParam(params: any[], value: any, type: DataTypeName | DataTypeClass | undefined): string {
        return queryRunnerParamBindings.PostgresQueryRunner(params, value, type)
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
        if (options) {
            return this.connection.begin(options, callback) as Promise<T>
        } else {
            return this.connection.begin(callback) as Promise<T>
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
 * that sets it; undefined when none does.
 */
function postgresJsSessionTimeZone(connection: unknown): SessionTimeZone | undefined {
    const options = isObjectLike(connection) && 'options' in connection ? connection.options : undefined
    const connectionSettings = isObjectLike(options) && 'connection' in options ? options.connection : undefined
    let session: SessionTimeZone | undefined
    if (connectionSettings && typeof connectionSettings === 'object') {
        const keys = Object.keys(connectionSettings)
        for (let i = 0, length = keys.length; i < length; i++) {
            const key = keys[i]!
            const value: unknown = Reflect.get(connectionSettings, key)
            const name = key.toLowerCase()
            const timeZone =
                name === 'timezone'
                    ? value === undefined || value === null
                        ? undefined
                        : String(value as unknown)
                    : name === 'options'
                      ? postgreSqlOptionsTimeZone(value)
                      : undefined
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

/**
 * The rows of a result read raw (the text of each value, as a Buffer, in an array per row), as postgres.js gives them
 * otherwise: an object per row with each column by its name, parsed by the parser postgres.js has for its type, except
 * the Temporal values without zone, which stay their text. The count of a mutation is kept.
 */
function rowsOfRawResult(result: any, plainTemporalColumns: string[]): any {
    const columns: { name: string; parser?: ((text: string) => unknown) | null | undefined }[] = result.columns ?? []
    const columnsLength = columns.length
    // Whether each column is parsed, or stays its text
    const parsed: boolean[] = new Array(columnsLength)
    for (let i = 0; i < columnsLength; i++) {
        const column = columns[i]!
        parsed[i] = !!column.parser && !plainTemporalColumns.includes(column.name)
    }
    const raws = result as unknown[][]
    const rowsLength = raws.length
    const rows: any = new Array(rowsLength)
    for (let r = 0; r < rowsLength; r++) {
        const raw = raws[r]!
        const row: any = {}
        for (let i = 0; i < columnsLength; i++) {
            const column = columns[i]!
            const value = raw[i]
            if (value === null || value === undefined) {
                row[column.name] = null
                continue
            }
            const text = utf8.decode(value as Uint8Array)
            row[column.name] = parsed[i] ? column.parser!(text) : text
        }
        rows[r] = row
    }
    rows.count = result.count
    return rows
}
