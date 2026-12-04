import type { BeginTransactionOpts, DatabaseType } from './QueryRunner.js'
import type { PGlite, QueryOptions, Results, Transaction } from '@electric-sql/pglite'
import { SqlTransactionQueryRunner } from './SqlTransactionQueryRunner.js'
import { nothing } from './ManagedTransactionQueryRunner.js'
import { PostgresTransactionOutcome } from '../utils/postgreSql/postgresTransactionOutcome.js'
import { TsSqlError, TsSqlProcessingError, type TsSqlErrorReason } from '../TsSqlError.js'
import { getPgLiteErrorReason, isPgLiteError } from './connectorErrorMappers/PgLiteErrorMapper.js'
import { plainTemporalResultColumns } from '../utils/plainTemporalValues.js'
import { isPostgreSqlZonedParam, postgreSqlDriverParams, postgreSqlParamType, postgreSqlParamTypeOfSqlDataType } from '../utils/postgreSql/postgreSqlParamTypes.js'
import { queryRunnerParamBindings } from '../utils/queryRunnerParams.js'
import { parseUtcDateTimeTextOrKeepIt } from '../utils/utcDateTimeText.js'
import { existingParamContextOf } from '../internal/QueryContextImpl.js'
import type { DataTypeClass } from '../TypeAdapter.js'
import type { DataTypeName } from '../typeSystem/dataTypeNames.js'
import type { QueryParamContext } from '../QueryContext.js'

/** The options of PgLiteQueryRunner */
export interface PgLiteQueryRunnerConfig {
    /** Accept a transaction begun inside another one; rejected with `NESTED_TRANSACTION_NOT_SUPPORTED` by default */
    allowNestedTransactions?: boolean | undefined
    /**
     * The oid of the PostgreSQL type a parameter is sent with, in every position, for a type the library doesn't know,
     * like one of an extension; undefined to send it as the library does. It receives what the library knows of the
     * parameter (its type, its SQL data type, ...) and the value. A localDateTime or a localTime of a database outside UTC
     * is always sent as a timestamptz.
     */
    driverTypeOf?: ((param: QueryParamContext, value: unknown) => number | undefined) | undefined
    /** The connection is in a transaction that something else began, and that something else ends: none begins on it */
    forUseInTransaction?: boolean | undefined
}

/**
 * The query runner of PostgreSQL through PGlite, over a `PGlite` database, or over a `Transaction` of PGlite that
 * something else ends.
 */
export class PgLiteQueryRunner extends SqlTransactionQueryRunner {
    readonly database: DatabaseType
    protected override readonly transactionOutcome = new PostgresTransactionOutcome()
    /** The `PGlite` database, or the `Transaction` of PGlite, the query runner was created with */
    readonly connection: PGlite
    private config?: PgLiteQueryRunnerConfig | undefined

    /** connection: the database, or the transaction of db.transaction(...), the only one that can run a statement inside it */
    constructor(connection: PGlite | Transaction, config?: PgLiteQueryRunnerConfig) {
        super()
        // Only a database is asked to begin (see executeBeginTransaction)
        this.connection = connection as PGlite
        this.database = 'postgreSql'
        this.config = config
    }

    useDatabase(database: DatabaseType): void {
        if (database !== 'postgreSql') {
            throw new TsSqlProcessingError({ reason: 'UNSUPPORTED_DATABASE', database }, 'Unsupported database: ' + database + '. PgLiteQueryRunner only supports postgreSql databases')
        }
    }

    getNativeRunner(): PGlite {
        return this.connection
    }

    getCurrentNativeConnection(): PGlite | undefined {
        return this.isTransactionActive() ? this.connection : undefined
    }

    execute<RESULT>(fn: (connection: unknown) => Promise<RESULT>): Promise<RESULT> {
        return fn(this.connection)
    }

    /**
     * The query options: the parsers of the values received (see pgLiteParsers), and the types of the params, when one
     * has a type: a parameter driverTypeOf gives an oid is sent with it, and one whose type the
     * database must receive (forceTypeCast) with the oid of its PostgreSQL type, so the SQL needs no cast; the other
     * params go untyped (0). A localDateTime or a localTime of a database outside UTC goes as a timestamptz, whatever
     * type is declared for it.
     */
    private queryOptions(params: any[]): QueryOptions {
        const driverTypeOf = this.config?.driverTypeOf
        let paramTypes: number[] | undefined = undefined
        for (let i = 0, length = params.length; i < length; i++) {
            const param = existingParamContextOf(params, i)
            // A value of a database outside UTC goes as a timestamptz, whatever type is declared for it
            const zoned = isPostgreSqlZonedParam(params, i)
            let oid = !zoned && driverTypeOf && param ? driverTypeOf(param, params[i]) : undefined
            if (oid === undefined && (param?.forceTypeCast || zoned)) {
                // The oid of its SQL data type, when it has a fixed one, or the one of its type
                oid = (zoned ? undefined : postgreSqlParamTypeOfSqlDataType(params, i)?.oid) ?? postgreSqlParamType(param?.requestedType, params[i], zoned)?.oid
            }
            if (oid !== undefined) {
                if (!paramTypes) {
                    paramTypes = new Array(length).fill(0)
                }
                paramTypes[i] = oid
            }
        }
        const parsers = plainTemporalResultColumns(params) ? pgLitePlainTemporalParsers : pgLiteParsers
        return paramTypes ? { parsers, paramTypes } : parsers === pgLiteParsers ? pgLiteQueryOptions : pgLitePlainTemporalQueryOptions
    }
    protected executeQueryReturning(query: string, params: any[]): Promise<any[]> {
        return this.rejectWhenRolledBackByTheDatabase() || this.connection.query(query, postgreSqlDriverParams(params), this.queryOptions(params)).then(rowsOf, this.statementOfTheTransactionFailed)
    }
    protected override executeDatabaseSchemaModification(query: string, params: any[]): Promise<void> {
        // A script of several statements, without params, runs whole with exec: a query with the extended protocol
        // rejects more than one
        if (params.length > 0) {
            return super.executeDatabaseSchemaModification(query, params)
        }
        return this.rejectWhenRolledBackByTheDatabase() || this.connection.exec(query).then(nothing, this.statementOfTheTransactionFailed)
    }
    protected executeMutation(query: string, params: any[]): Promise<number> {
        return this.rejectWhenRolledBackByTheDatabase() || this.connection.query(query, postgreSqlDriverParams(params), this.queryOptions(params)).then(affectedRowsOf, this.statementOfTheTransactionFailed)
    }
    protected override executeCommitQuery(query: string, params: any[]): Promise<number> {
        return this.connection.query(query, params).then((result) => {
            this.transactionOutcome.checkCommit(result.command)
            return 0
        })
    }
    override executeBeginTransaction(opts?: BeginTransactionOpts): Promise<void> {
        if (this.config?.forUseInTransaction || typeof this.connection.transaction !== 'function') {
            return this.rejectBeginInsideAManagedTransaction()
        }
        return super.executeBeginTransaction(opts)
    }
    addParam(params: any[], value: any, type: DataTypeName | DataTypeClass | undefined): string {
        // The same binding MockQueryRunner uses to imitate this query runner
        return queryRunnerParamBindings.PgLiteQueryRunner(params, value, type)
    }
    override get nestedTransactionsSupported(): boolean {
        return !!this.config?.allowNestedTransactions
    }
    override getErrorReason(error: unknown): TsSqlErrorReason {
        return PgLiteQueryRunner.getErrorReason(error)
    }
    override isSqlError(error: unknown): boolean {
        return PgLiteQueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown): TsSqlErrorReason {
        if (error instanceof TsSqlError) {
            return error.errorReason
        }
        return getPgLiteErrorReason(error)
    }

    static isSqlError(error: unknown): boolean {
        return error instanceof TsSqlError || isPgLiteError(error)
    }

}

/**
 * The parsers PGlite uses for the values of a query of the library, over the ones of the database (PGlite merges them
 * per type): a `date` (1082) and a `timestamp` (1114) are the Date whose UTC getters are their digits, the values in the
 * database being in UTC (PGlite reads a timestamp with the zone of the process, and a year below 100 as 19xx), and a
 * `time` (1083) is its text, whatever parser the database was given for these types.
 */
const pgLiteParsers: NonNullable<QueryOptions['parsers']> = {
    1082: parseUtcDateTimeTextOrKeepIt,
    1083: keepText,
    1114: parseUtcDateTimeTextOrKeepIt,
}
const pgLiteQueryOptions: QueryOptions = { parsers: pgLiteParsers }
/**
 * The parsers of a query with a Temporal value without zone among its result columns: a `date`, a `time`, a
 * `timestamp` and a `timestamptz` (1184) are their text, with all their digits, which the connection reads, also for a
 * localDate, a localTime or a localDateTime, the same way the parsers above do
 */
const pgLitePlainTemporalParsers: NonNullable<QueryOptions['parsers']> = {
    1082: keepText,
    1083: keepText,
    1114: keepText,
    1184: keepText,
    1186: keepText,
}
const pgLitePlainTemporalQueryOptions: QueryOptions = { parsers: pgLitePlainTemporalParsers }

/** The text of a value, as the database gives it */
function keepText(text: string): string {
    return text
}

/** The rows of the result of a query */
function rowsOf(result: Results<unknown>): any[] {
    return result.rows
}

/** The number of rows a statement changed */
function affectedRowsOf(result: Results<unknown>): number {
    return result.affectedRows || 0
}
