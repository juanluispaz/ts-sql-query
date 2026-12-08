import type { DatabaseType } from '../QueryRunner.js'
import type { QueryContext } from '../QueryContext.js'
import type { ClientBase, CustomTypesConfig, QueryResult } from 'pg'
import { SqlTransactionQueryRunner } from '../SqlTransactionQueryRunner.js'
import { lastStatementIsASelectError, nothing, severalStatementsReadError } from '../ManagedTransactionQueryRunner.js'
import { PostgresTransactionOutcome, checkPostgresCommit } from './postgresTransactionOutcome.js'
import { TsSqlError } from '../../errors/TsSqlError.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { assertDatabase } from '../AbstractQueryRunner.js'
import { getPgErrorReason, isPgError } from './errorMappers/PgErrorMapper.js'
import { paramsReadByTheDriver, queryRunnerParamBindings } from '../queryRunnerParams.js'
import { parseUtcDateTimeTextOrKeepIt } from './postgreSqlDateTimeText.js'
import { pgSessionTimeZone, requirePgTextMode } from './pgConfiguration.js'
import { rejectSessionNotInDatabaseZone, type SessionTimeZone } from '../processTimeZone.js'
import { postgreSqlDriverParams } from './postgreSqlParamTypes.js'
import { plainTemporalResultColumns } from '../plainTemporalValues.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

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
    /** The client of pg the query runner was created with */
    readonly connection: ClientBase
    private readonly config?: PgQueryRunnerConfig | undefined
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
    protected override createTransactionOutcome(): PostgresTransactionOutcome {
        return new PostgresTransactionOutcome()
    }

    useDatabase(database: DatabaseType): void {
        assertDatabase(database, 'postgreSql', 'PgQueryRunner')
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

    protected executeQueryReturning(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown[]> {
        return (
            this.rejectWhenRolledBackByTheDatabase() ||
            rejectSessionNotInDatabaseZone(this.sessionTimeZone, context) ||
            this.connection
                .query({
                    text: query,
                    values: postgreSqlDriverParams(params, context),
                    types: plainTemporalResultColumns(context) ? this.plainTemporalTypes : this.types,
                })
                .then(rowsOf, this.statementOfTheTransactionFailed)
        )
    }
    protected executeMutation(query: string, params: readonly unknown[], context: QueryContext): Promise<number> {
        return this.executeStatement(query, params, context, rowCountOf)
    }
    /** Without the count, which a statement that isn't an insert, an update or a delete may not give (a select) */
    protected override executeWithoutCount(query: string, params: readonly unknown[], context: QueryContext): Promise<void> {
        return this.executeStatement(query, params, context, nothing)
    }
    private executeStatement<RESULT>(
        query: string,
        params: readonly unknown[],
        context: QueryContext,
        resultOf: (result: QueryResult | QueryResult[]) => RESULT,
    ): Promise<RESULT> {
        return (
            this.rejectWhenRolledBackByTheDatabase() ||
            rejectSessionNotInDatabaseZone(this.sessionTimeZone, context) ||
            this.connection
                .query({ text: query, values: postgreSqlDriverParams(params, context), types: this.types })
                .then(resultOf, this.statementOfTheTransactionFailed)
        )
    }
    protected override executeCommitQuery(query: string, params: readonly unknown[], _context: QueryContext): Promise<void> {
        return this.connection.query(query, paramsReadByTheDriver(params)).then((result) => {
            checkPostgresCommit(this.transactionOutcome, result.command)
        })
    }
    protected override isForUseInTransaction(): boolean {
        return !!this.config?.forUseInTransaction
    }
    addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return queryRunnerParamBindings.PgQueryRunner(params, value, type, context)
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
        return connection.getTypeParser(oid, format)
    }
    return { getTypeParser: getTypeParser as CustomTypesConfig['getTypeParser'] }
}

/** The text of a value, as the database gives it */
function keepText(text: string): string {
    return text
}

/**
 * The rows of the result of a query. SQL of several statements without params (written by hand) goes by the simple
 * protocol, which gives the result of each one: it rejects, once it ran
 */
function rowsOf(result: QueryResult | QueryResult[]): unknown[] {
    if (Array.isArray(result)) {
        throw severalStatementsReadError()
    }
    return result.rows
}

/**
 * The number of rows a statement changed; 0 for a statement whose command tag has no number (a create table). SQL of
 * several statements without params (written by hand) goes by the simple protocol, which gives the result of each one:
 * the count is the one of the last statement. A last statement that is a select rejects: the statements ran, and its
 * count is the number of its rows, not of changed rows
 */
function rowCountOf(result: QueryResult | QueryResult[]): number {
    const last = Array.isArray(result) ? result[result.length - 1] : result
    if (last?.command === 'SELECT') {
        throw lastStatementIsASelectError()
    }
    return last?.rowCount || 0
}
