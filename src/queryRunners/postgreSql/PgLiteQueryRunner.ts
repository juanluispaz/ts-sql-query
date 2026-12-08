import type { DatabaseType } from '../QueryRunner.js'
import type { QueryContext, QueryParam } from '../QueryContext.js'
import type { PGlite, QueryOptions, Results, Transaction } from '@electric-sql/pglite'
import { SqlTransactionQueryRunner } from '../SqlTransactionQueryRunner.js'
import { nothing } from '../ManagedTransactionQueryRunner.js'
import { PostgresTransactionOutcome, checkPostgresCommit } from './postgresTransactionOutcome.js'
import { TsSqlError } from '../../errors/TsSqlError.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { assertDatabase } from '../AbstractQueryRunner.js'
import { getPgLiteErrorReason, isPgLiteError } from './errorMappers/PgLiteErrorMapper.js'
import { plainTemporalResultColumns } from '../plainTemporalValues.js'
import { isPostgreSqlZonedParam, postgreSqlDriverParams, postgreSqlParamType, postgreSqlParamTypeOfSqlDataType } from './postgreSqlParamTypes.js'
import { paramsReadByTheDriver, queryRunnerParamBindings } from '../queryRunnerParams.js'
import { parseUtcDateTimeTextOrKeepIt } from './postgreSqlDateTimeText.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'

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
    driverTypeOf?: ((param: QueryParam, value: unknown) => number | undefined) | undefined
    /** The connection is in a transaction that something else began, and that something else ends: none begins on it */
    forUseInTransaction?: boolean | undefined
}

/**
 * The query runner of PostgreSQL through PGlite, over a `PGlite` database, or over a `Transaction` of PGlite that
 * something else ends.
 */
export class PgLiteQueryRunner extends SqlTransactionQueryRunner {
    readonly database: DatabaseType
    /** The `PGlite` database, or the `Transaction` of PGlite, the query runner was created with */
    readonly connection: PGlite | Transaction
    private readonly config?: PgLiteQueryRunnerConfig | undefined

    /** connection: the database, or the transaction of db.transaction(...), the only one that can run a statement inside it */
    constructor(connection: PGlite | Transaction, config?: PgLiteQueryRunnerConfig) {
        super()
        this.connection = connection
        this.database = 'postgreSql'
        this.config = config
    }
    protected override createTransactionOutcome(): PostgresTransactionOutcome {
        return new PostgresTransactionOutcome()
    }

    useDatabase(database: DatabaseType): void {
        assertDatabase(database, 'postgreSql', 'PgLiteQueryRunner')
    }

    getNativeRunner(): PGlite | Transaction {
        return this.connection
    }

    getCurrentNativeConnection(): PGlite | Transaction | undefined {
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
    private queryOptions(params: readonly unknown[], context: QueryContext): QueryOptions {
        const driverTypeOf = this.config?.driverTypeOf
        let paramTypes: number[] | undefined = undefined
        for (let i = 0, length = params.length; i < length; i++) {
            const param = context.getParam(i)
            // A value of a database outside UTC goes as a timestamptz, whatever type is declared for it
            const zoned = isPostgreSqlZonedParam(context, i)
            let oid = !zoned && driverTypeOf && param ? driverTypeOf(param, params[i]) : undefined
            if (oid === undefined && (param?.forceTypeCast || zoned)) {
                // The oid of its SQL data type, when it has a fixed one, or the one of its type
                oid =
                    (zoned ? undefined : postgreSqlParamTypeOfSqlDataType(context, i)?.oid) ?? postgreSqlParamType(param?.requestedType, params[i], zoned)?.oid
            }
            if (oid !== undefined) {
                if (!paramTypes) {
                    paramTypes = new Array(length).fill(0)
                }
                paramTypes[i] = oid
            }
        }
        const parsers = plainTemporalResultColumns(context) ? pgLitePlainTemporalParsers : pgLiteParsers
        return paramTypes ? { parsers, paramTypes } : parsers === pgLiteParsers ? pgLiteQueryOptions : pgLitePlainTemporalQueryOptions
    }
    protected executeQueryReturning(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown[]> {
        return (
            this.rejectWhenRolledBackByTheDatabase() ||
            this.connection
                .query(query, postgreSqlDriverParams(params, context), this.queryOptions(params, context))
                .then(rowsOf, this.statementOfTheTransactionFailed)
        )
    }
    protected override executeDatabaseSchemaModification(query: string, params: readonly unknown[], context: QueryContext): Promise<void> {
        // A script of several statements, without params, runs whole with exec: a query with the extended protocol
        // rejects more than one
        if (params.length > 0) {
            return super.executeDatabaseSchemaModification(query, params, context)
        }
        return this.rejectWhenRolledBackByTheDatabase() || this.connection.exec(query).then(nothing, this.statementOfTheTransactionFailed)
    }
    protected executeMutation(query: string, params: readonly unknown[], context: QueryContext): Promise<number> {
        return this.executeStatement(query, params, context, affectedRowsOf)
    }
    /** Without the count, which a statement that isn't an insert, an update or a delete may not give (a select) */
    protected override executeWithoutCount(query: string, params: readonly unknown[], context: QueryContext): Promise<void> {
        return this.executeStatement(query, params, context, nothing)
    }
    private executeStatement<RESULT>(
        query: string,
        params: readonly unknown[],
        context: QueryContext,
        resultOf: (result: Results<unknown>) => RESULT,
    ): Promise<RESULT> {
        return (
            this.rejectWhenRolledBackByTheDatabase() ||
            this.connection
                .query(query, postgreSqlDriverParams(params, context), this.queryOptions(params, context))
                .then(resultOf, this.statementOfTheTransactionFailed)
        )
    }
    protected override executeCommitQuery(query: string, params: readonly unknown[], _context: QueryContext): Promise<void> {
        return this.connection.query(query, paramsReadByTheDriver(params)).then((result) => {
            checkPostgresCommit(this.transactionOutcome, result.command)
        })
    }
    protected override isForUseInTransaction(): boolean {
        // A Transaction of PGlite can't begin another one: only a database (PGlite) has transaction
        return !!this.config?.forUseInTransaction || !('transaction' in this.connection) || typeof this.connection.transaction !== 'function'
    }
    addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return queryRunnerParamBindings.PgLiteQueryRunner(params, value, type, context)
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
function rowsOf(result: Results<unknown>): unknown[] {
    return result.rows
}

/**
 * The number of rows of the statement, as PostgreSQL's command tag gives it (rowCount): the rows an insert, an update or
 * a delete changed, the rows a `create table as` created, or the rows of a select; 0 for a statement whose command tag
 * has no number (a create table). affectedRows counts only an insert, an update, a delete, a merge and a copy: it is
 * the count of a PGlite older than rowCount
 */
function affectedRowsOf(result: Results<unknown>): number {
    return result.rowCount ?? (result.affectedRows || 0)
}
