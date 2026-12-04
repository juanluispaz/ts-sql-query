import type { BeginTransactionOpts, DatabaseType } from './QueryRunner.js'
import type { ClientBase, CustomTypesConfig, QueryResult } from 'pg'
import { SqlTransactionQueryRunner } from './SqlTransactionQueryRunner.js'
import { PostgresTransactionOutcome } from '../utils/postgreSql/postgresTransactionOutcome.js'
import { TsSqlError, TsSqlProcessingError, type TsSqlErrorReason } from '../TsSqlError.js'
import { getPgErrorReason, isPgError } from './connectorErrorMappers/PgErrorMapper.js'
import { queryRunnerParamBindings } from '../utils/queryRunnerParams.js'
import { parseUtcDateTimeTextOrKeepIt } from '../utils/utcDateTimeText.js'
import { pgSessionTimeZone, requirePgTextMode } from '../utils/postgreSql/pgConfiguration.js'
import { rejectSessionNotInDatabaseZone, type SessionTimeZone } from '../utils/processTimeZone.js'
import { postgreSqlDriverParams } from '../utils/postgreSql/postgreSqlParamTypes.js'
import { plainTemporalResultColumns } from '../utils/plainTemporalValues.js'
import type { DataTypeClass } from '../TypeAdapter.js'
import type { DataTypeName } from '../typeSystem/dataTypeNames.js'

/** The options of PgQueryRunner */
export interface PgQueryRunnerConfig {
    /** Accept a transaction begun inside another one; rejected with `NESTED_TRANSACTION_NOT_SUPPORTED` by default */
    allowNestedTransactions?: boolean | undefined
    /** The connection is in a transaction that something else began, and that something else ends: none begins on it */
    forUseInTransaction?: boolean | undefined
}

/**
 * The query runner of PostgreSQL through `pg`, over a client (a `Client`, or a `PoolClient` taken from a pool).
 */
export class PgQueryRunner extends SqlTransactionQueryRunner {
    readonly database: DatabaseType
    protected override readonly transactionOutcome = new PostgresTransactionOutcome()
    /** The client of pg the query runner was created with */
    readonly connection: ClientBase
    private config?: PgQueryRunnerConfig | undefined
    /** The parsers of the values received, given to every query of the library (see pgQueryTypes) */
    private readonly types: CustomTypesConfig
    /** The parsers of a query with a Temporal value without zone among its result columns (see pgQueryTypes) */
    private readonly plainTemporalTypes: CustomTypesConfig
    /** The zone the options of pg give the session, checked for each query */
    private readonly sessionTimeZone: SessionTimeZone | undefined

    constructor(connection: ClientBase, config?: PgQueryRunnerConfig) {
        super()
        requirePgTextMode(connection, 'PgQueryRunner')
        this.sessionTimeZone = pgSessionTimeZone(connection, 'PgQueryRunner')
        this.connection = connection
        this.types = pgQueryTypes(connection, false)
        this.plainTemporalTypes = pgQueryTypes(connection, true)
        this.database = 'postgreSql'
        this.config = config
    }

    useDatabase(database: DatabaseType): void {
        if (database !== 'postgreSql') {
            throw new TsSqlProcessingError({ reason: 'UNSUPPORTED_DATABASE', database }, 'Unsupported database: ' + database + '. PgQueryRunner only supports postgreSql databases')
        }
    }

    getNativeRunner(): ClientBase {
        return this.connection
    }

    getCurrentNativeConnection(): ClientBase | undefined {
        return this.isTransactionActive() ? this.connection : undefined
    }

    execute<RESULT>(fn: (connection: unknown) => Promise<RESULT>): Promise<RESULT> {
        return fn(this.connection)
    }

    protected executeQueryReturning(query: string, params: any[]): Promise<any[]> {
        return this.rejectWhenRolledBackByTheDatabase() || rejectSessionNotInDatabaseZone(this.sessionTimeZone, params) || this.connection.query({ text: query, values: postgreSqlDriverParams(params), types: plainTemporalResultColumns(params) ? this.plainTemporalTypes : this.types }).then(rowsOf, this.statementOfTheTransactionFailed)
    }
    protected executeMutation(query: string, params: any[]): Promise<number> {
        return this.rejectWhenRolledBackByTheDatabase() || rejectSessionNotInDatabaseZone(this.sessionTimeZone, params) || this.connection.query({ text: query, values: postgreSqlDriverParams(params), types: this.types }).then(rowCountOf, this.statementOfTheTransactionFailed)
    }
    protected override executeCommitQuery(query: string, params: any[]): Promise<number> {
        return this.connection.query(query, params).then((result) => {
            this.transactionOutcome.checkCommit(result.command)
            return 0
        })
    }
    override executeBeginTransaction(opts?: BeginTransactionOpts): Promise<void> {
        if (this.config?.forUseInTransaction) {
            return this.rejectBeginInsideAManagedTransaction()
        }
        return super.executeBeginTransaction(opts)
    }
    addParam(params: any[], value: any, type: DataTypeName | DataTypeClass | undefined): string {
        // The same binding MockQueryRunner uses to imitate this query runner
        return queryRunnerParamBindings.PgQueryRunner(params, value, type)
    }
    override get nestedTransactionsSupported(): boolean {
        return !!this.config?.allowNestedTransactions
    }
    override getErrorReason(error: unknown): TsSqlErrorReason {
        return PgQueryRunner.getErrorReason(error)
    }
    override isSqlError(error: unknown): boolean {
        return PgQueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown): TsSqlErrorReason {
        if (error instanceof TsSqlError) {
            return error.errorReason
        }
        return getPgErrorReason(error)
    }

    static isSqlError(error: unknown): boolean {
        return error instanceof TsSqlError || isPgError(error)
    }

}

/**
 * The parsers pg uses for the values of a query of the library: a `date` (1082) and a `timestamp` (1114) are the Date
 * whose UTC getters are their digits, the values in the database being in UTC (the parsers of pg build that Date with
 * the zone of the process); every other type is parsed as the client parses it, with the parsers the user registered.
 * In a query with a Temporal value without zone among its result columns (`asText`), a `date`, a `time` (1083), a
 * `timestamp`, a `timestamptz` (1184) and an `interval` (1186) are their text, with all their digits, which the connection reads, also for a
 * localDate, a localTime or a localDateTime, the same way the parser above does.
 */
function pgQueryTypes(connection: ClientBase, asText: boolean): CustomTypesConfig {
    const getTypeParser = (oid: number, format?: 'text' | 'binary'): any => {
        if (asText && (oid === 1082 || oid === 1083 || oid === 1114 || oid === 1184 || oid === 1186) && format !== 'binary') {
            return keepText
        }
        if ((oid === 1082 || oid === 1114) && format !== 'binary') {
            return parseUtcDateTimeTextOrKeepIt
        }
        return connection.getTypeParser(oid, format as any)
    }
    return { getTypeParser: getTypeParser as CustomTypesConfig['getTypeParser'] }
}

/** The text of a value, as the database gives it */
function keepText(text: string): string {
    return text
}

/** The rows of the result of a query */
function rowsOf(result: QueryResult): any[] {
    return result.rows
}

/** The number of rows a statement changed */
function rowCountOf(result: QueryResult): number {
    return result.rowCount || 0
}
