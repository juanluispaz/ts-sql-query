import type { BeginTransactionOpts, CommitOpts, DatabaseType, RollbackOpts } from '../QueryRunner.js'
import type { QueryContext } from '../QueryContext.js'
import mssql, { type ConnectionPool, type IResult, type ISqlType, type ISqlTypeFactory, type Request, type Transaction } from 'mssql'
import { ManagedTransactionQueryRunner, nothing, severalStatementsReadError } from '../ManagedTransactionQueryRunner.js'
import { TsSqlError, TsSqlProcessingError } from '../../errors/TsSqlError.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { assertDatabase } from '../AbstractQueryRunner.js'
import { getMssqlErrorReason, isMssqlError } from './errorMappers/MssqlErrorMapper.js'
import { isProcessInUtc } from '../processTimeZone.js'
import { queryRunnerParamBindings } from '../queryRunnerParams.js'
import { isPlainTemporalValue, plainTemporalResultColumns } from '../plainTemporalValues.js'
import { isInstantValue } from '../../values/temporal/instantValues.js'
import { sqlServerTemporalDate, sqlServerTemporalText } from './sqlServerParamTypes.js'
import { temporalIfAvailable } from '../../values/temporal/temporal.js'
import { sqlDataTypeDescribes, typeSqlDataTypeOf } from '../../typeSystem/sqlFamilyQuestions.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'
import type { QueryParam } from '../QueryContext.js'
import { isObjectLike, propertyOf } from '../../objects/plainObjects.js'
import { valueForMessage } from '../../errors/valueForMessage.js'

const { TYPES, ISOLATION_LEVEL } = mssql

const isolationLevelWords: { [level: number]: string } = {
    [ISOLATION_LEVEL.READ_UNCOMMITTED]: 'read uncommitted',
    [ISOLATION_LEVEL.READ_COMMITTED]: 'read committed',
    [ISOLATION_LEVEL.REPEATABLE_READ]: 'repeatable read',
    [ISOLATION_LEVEL.SERIALIZABLE]: 'serializable',
    [ISOLATION_LEVEL.SNAPSHOT]: 'snapshot',
}

/** The options of MssqlPoolQueryRunner */
export interface MssqlPoolQueryRunnerConfig {
    /**
     * The type of mssql a parameter is bound with, for a type the library doesn't bind as you need, like `TYPES.Xml` or
     * `TYPES.Money`: a type factory, or a type with its arguments; undefined to bind it as the library does. It receives
     * what the library knows of the parameter (its type, its SQL data type, ...) and the value.
     */
    driverTypeOf?: ((param: QueryParam, value: unknown) => ISqlTypeFactory | ISqlType | undefined) | undefined
}

/**
 * The query runner of SQL Server through `mssql`, over a `ConnectionPool`, or over a `Transaction` begun with it that
 * something else commits or rolls back. Outside a transaction the queries run on the pool; a transaction runs on a
 * `Transaction` of mssql, which keeps a connection of the pool until it ends.
 */
export class MssqlPoolQueryRunner extends ManagedTransactionQueryRunner {
    readonly database: DatabaseType
    /** The `ConnectionPool` of mssql the query runner was created with, or the `Transaction` it was created with */
    readonly pool: ConnectionPool | Transaction
    /** The `Transaction` of mssql of the current transaction, until it ends */
    transaction?: Transaction | undefined
    private readonly config?: MssqlPoolQueryRunnerConfig | undefined

    /** pool: the pool, or a transaction begun with it, which something else commits or rolls back */
    constructor(pool: ConnectionPool | Transaction, config?: MssqlPoolQueryRunnerConfig) {
        super()
        const options = tediousOptionsOf(pool)
        if (!isProcessInUtc() && options && 'useUTC' in options && options.useUTC === false) {
            // With useUTC false, tedious writes and reads a date and time with the local getters, and the date and
            // time values are in UTC (a Transaction gives the configuration of its pool)
            throw new TsSqlProcessingError(
                { reason: 'INVALID_CONFIGURATION', name: 'useUTC', value: false },
                'MssqlPoolQueryRunner requires a pool without useUTC: false (true is the default of tedious) when the process does not run in UTC: the date and time values are in UTC',
            )
        }
        const textsize = options && 'textsize' in options ? options.textsize : undefined
        if (typeof textsize === 'number' && textsize < 2147483647) {
            // tedious sets the TEXTSIZE of each connection: a text of a max type beyond it is cut without an error
            throw new TsSqlProcessingError(
                { reason: 'INVALID_CONFIGURATION', name: 'textsize', value: textsize },
                'MssqlPoolQueryRunner requires a pool without a textsize below the default of tedious (2147483647): a longer text of a varchar(max), nvarchar(max) or varbinary(max) value would be cut without an error',
            )
        }
        const camelCaseColumns = options && 'camelCaseColumns' in options ? options.camelCaseColumns : undefined
        const columnNameReplacer = options && 'columnNameReplacer' in options ? options.columnNameReplacer : undefined
        if (camelCaseColumns === true || columnNameReplacer) {
            // tedious renames the columns of the results, which the library reads by their name
            const name = camelCaseColumns === true ? 'camelCaseColumns' : 'columnNameReplacer'
            throw new TsSqlProcessingError(
                { reason: 'INVALID_CONFIGURATION', name, value: camelCaseColumns === true ? camelCaseColumns : columnNameReplacer },
                'MssqlPoolQueryRunner requires a pool without ' +
                    name +
                    ': tedious renames with it the columns of the results, and the library reads each column by its name',
            )
        }
        this.pool = pool
        this.database = 'sqlServer'
        this.config = config
        this.restoreIsolationLevel = false
        this.transactionConnection = undefined
    }

    useDatabase(database: DatabaseType): void {
        assertDatabase(database, 'sqlServer', 'MssqlPoolQueryRunner')
    }

    getNativeRunner(): ConnectionPool | Transaction {
        return this.pool
    }

    getCurrentNativeConnection(): Transaction | undefined {
        return this.transaction
    }

    execute<RESULT>(fn: (connection: unknown) => Promise<RESULT>): Promise<RESULT> {
        // Outside a transaction, the pool: mssql doesn't reserve one of its connections but for a transaction
        return fn(this.transaction || this.pool)
    }

    protected executeQueryReturning(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown[]> {
        const rejected = this.rejectWhenRolledBackByTheDatabase()
        if (rejected) {
            return rejected
        }
        const req = this.request()
        for (let i = 0, length = params.length; i < length; i++) {
            const type = this.getInputType(params, context, i)
            req.input('' + i, type, driverValueOf(type, params[i]))
        }
        const plainTemporalColumns = plainTemporalResultColumns(context)
        if (plainTemporalColumns) {
            return req.query(query).then((result: IResult<Record<string, unknown>>) => {
                const recordset = recordsetOf(result)
                // A Temporal value without zone is read as its text, with the digits below the millisecond that
                // tedious keeps apart
                for (let i = 0, length = recordset.length; i < length; i++) {
                    const row = recordset[i]!
                    for (let j = 0, columnsLength = plainTemporalColumns.length; j < columnsLength; j++) {
                        const name = plainTemporalColumns[j]!
                        row[name] = sqlServerTemporalText(row[name])
                    }
                }
                return recordset
            }, this.statementOfTheTransactionFailed)
        }
        return req.query(query).then(recordsetOf, this.statementOfTheTransactionFailed)
    }
    protected executeMutation(query: string, params: readonly unknown[], context: QueryContext): Promise<number> {
        return this.executeStatement(query, params, context, rowsAffectedOf)
    }
    /** Without NOCOUNT's check: a procedure, a change of the schema or a configuration doesn't report a count */
    protected override executeWithoutCount(query: string, params: readonly unknown[], context: QueryContext): Promise<void> {
        return this.executeStatement(query, params, context, nothing)
    }
    private executeStatement<RESULT>(
        query: string,
        params: readonly unknown[],
        context: QueryContext,
        resultOf: (result: IResult<unknown>) => RESULT,
    ): Promise<RESULT> {
        const rejected = this.rejectWhenRolledBackByTheDatabase()
        if (rejected) {
            return rejected
        }
        const req = this.request()
        for (let i = 0, length = params.length; i < length; i++) {
            const type = this.getInputType(params, context, i)
            req.input('' + i, type, driverValueOf(type, params[i]))
        }
        return req.query(query).then(resultOf, this.statementOfTheTransactionFailed)
    }
    /** The aborted rollback of mssql (see doBeginTransaction) already said whether the server rolled the transaction back */
    protected override isTransactionOpenInTheDatabase(_error: unknown): boolean | undefined {
        return this.transactionOutcome.isRolledBackByTheDatabase() ? false : undefined
    }
    protected doBeginTransaction(opts: BeginTransactionOpts, _context: QueryContext): Promise<void> {
        const pool = this.pool
        if (!('transaction' in pool) || typeof pool.transaction !== 'function') {
            return this.rejectBeginInsideAManagedTransaction()
        }
        sqlServerTransactionAccessMode(this.database, opts)
        const level = this.getTransactionLevel(opts)

        let isolationLevel: number | undefined
        if (!level) {
            isolationLevel = undefined
        } else if (level === 'read uncommitted') {
            isolationLevel = ISOLATION_LEVEL.READ_UNCOMMITTED
        } else if (level === 'read committed') {
            isolationLevel = ISOLATION_LEVEL.READ_COMMITTED
        } else if (level === 'repeatable read') {
            isolationLevel = ISOLATION_LEVEL.REPEATABLE_READ
        } else if (level === 'snapshot') {
            isolationLevel = ISOLATION_LEVEL.SNAPSHOT
        } else if (level === 'serializable') {
            isolationLevel = ISOLATION_LEVEL.SERIALIZABLE
        } else {
            throw new TsSqlProcessingError(
                { reason: 'TRANSACTION_LEVEL_NOT_SUPPORTED', transactionLevel: level },
                this.database + " doesn't support the transactions level: " + valueForMessage(level),
            )
        }

        const transaction = pool.transaction()
        this.transaction = transaction
        // SQL Server keeps a transaction's isolation level on the session after the transaction ends, so the pooled
        // connection would run every later query outside a transaction at that level; it is put back before the
        // transaction ends (see restoreConnectionIsolationLevel).
        this.restoreIsolationLevel = isolationLevel !== undefined && isolationLevel !== this.connectionIsolationLevel()
        return (isolationLevel === undefined ? transaction.begin() : transaction.begin(isolationLevel)).then(
            () => {
                // A deadlock victim, or an error that dooms the transaction (a failed conversion, any error with
                // XACT_ABORT ON): the server rolls the transaction back by itself, and mssql tells it with an aborted
                // rollback
                transaction.on('rollback', (aborted: boolean) => {
                    if (aborted && this.transaction === transaction) {
                        this.transactionOutcome.rolledBackByTheDatabase()
                    }
                })
                if (this.restoreIsolationLevel) {
                    this.watchTransactionConnection(transaction)
                }
            },
            (error: unknown) => {
                if (this.transaction === transaction) {
                    this.transaction = undefined
                    this.restoreIsolationLevel = false
                    this.transactionConnection = undefined
                }
                throw error
            },
        )
    }
    protected doCommit(_opts: CommitOpts, _context: QueryContext): Promise<void> {
        const transaction = this.transaction!
        return this.restoreConnectionIsolationLevel(transaction)
            .then(() => transaction.commit())
            .then(() => {
                this.transaction = undefined
            })
    }
    protected doRollback(_opts: RollbackOpts, _context: QueryContext): Promise<void> {
        const transaction = this.transaction!
        return this.restoreConnectionIsolationLevel(transaction)
            .then(() => transaction.rollback())
            .finally(() => {
                this.transaction = undefined
                this.transactionOutcome.transactionEnded()
            })
    }
    /** mssql already gave the connection back to the pool (flagged as broken when its isolation level had to be put back, see watchTransactionConnection) */
    protected override rollbackAlreadyDoneByTheDatabase(): void {
        this.transaction = undefined
        this.restoreIsolationLevel = false
        this.transactionConnection = undefined
    }
    private restoreIsolationLevel: boolean
    /** The tedious connection of the current transaction, when its isolation level has to be put back. */
    private transactionConnection: { hasError?: boolean | undefined } | undefined
    /**
     * The isolation level a connection of the pool runs at outside a transaction: tedious' connectionIsolationLevel
     * option, READ COMMITTED by default.
     */
    protected connectionIsolationLevel(): number {
        const options = tediousOptionsOf(this.pool)
        const level = options && 'connectionIsolationLevel' in options ? options.connectionIsolationLevel : undefined
        return typeof level === 'number' ? level : ISOLATION_LEVEL.READ_COMMITTED
    }
    /**
     * When the level can't be put back — the server rolled the transaction back by itself (a deadlock victim, or an
     * error that dooms it), and mssql handed the connection back to the pool right away; or the SET failed — the
     * connection would serve later queries at the transaction's level. It is flagged as broken instead, the same flag
     * mssql sets on a failed socket, so the pool closes it rather than lending it out again. Relies on mssql internals
     * (`_acquiredConnection` / `hasError`, watched by a test in test/runners/sqlserver); when they are missing nothing
     * is flagged.
     */
    private watchTransactionConnection(transaction: Transaction): void {
        const acquired = propertyOf(transaction, '_acquiredConnection')
        if (!isObjectLike(acquired)) {
            this.transactionConnection = undefined
            return
        }
        const nativeConnection: { hasError?: boolean | undefined } = acquired
        this.transactionConnection = nativeConnection
        transaction.on('rollback', (aborted: boolean) => {
            if (aborted) {
                nativeConnection.hasError = true
            }
        })
    }
    /** Never rejects: when the level can't be put back the connection is discarded, and the transaction still ends. */
    private restoreConnectionIsolationLevel(transaction: Transaction): Promise<void> {
        if (!this.restoreIsolationLevel) {
            return Promise.resolve()
        }
        this.restoreIsolationLevel = false
        const nativeConnection = this.transactionConnection
        this.transactionConnection = undefined
        const words = isolationLevelWords[this.connectionIsolationLevel()] ?? 'read committed'
        // As a batch: run through sp_executesql (what query() does) a SET only lasts until the call returns
        return transaction
            .request()
            .batch('set transaction isolation level ' + words)
            .then(
                () => undefined,
                () => {
                    if (nativeConnection) {
                        nativeConnection.hasError = true
                    }
                },
            )
    }
    override isTransactionActive(): boolean {
        return !!this.transaction
    }
    addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return queryRunnerParamBindings.MssqlPoolQueryRunner(params, value, type, context)
    }
    override getErrorReason(error: unknown): TsSqlErrorReason {
        return MssqlPoolQueryRunner.getErrorReason(error)
    }
    override isSqlError(error: unknown): boolean {
        return MssqlPoolQueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown): TsSqlErrorReason {
        if (error instanceof TsSqlError) {
            return error.errorReason
        }
        return getMssqlErrorReason(error)
    }

    static isSqlError(error: unknown): boolean {
        return error instanceof TsSqlError || isMssqlError(error)
    }

    /** A request of mssql for a statement: on the transaction when there is one, on the pool otherwise */
    protected request(): Request {
        const request = this.transaction ? this.transaction.request() : this.pool.request()
        // The rows as objects whatever the pool was configured with (arrayRowMode): the library reads each column by
        // its name
        request.arrayRowMode = false
        return request
    }

    // The type the parameter is bound with: the one driverTypeOf gives, or the one of its SQL data type or of getType
    private getInputType(params: readonly unknown[], context: QueryContext, index: number): ISqlType {
        const driverTypeOf = this.config?.driverTypeOf
        const param = context.getParam(index)
        const declared = driverTypeOf && param ? driverTypeOf(param, params[index]) : undefined
        if (declared) {
            if (typeof declared === 'function') {
                // A type factory, like TYPES.NVarChar
                return { type: declared }
            }
            if (isSqlTypeWithArguments(declared)) {
                return declared
            }
            // The types of mssql declare a type factory as an empty interface, which any value but null and undefined
            // satisfies
            throw new TsSqlProcessingError(
                { reason: 'INVALID_CONFIGURATION', name: 'driverTypeOf', value: declared },
                'driverTypeOf gave ' +
                    valueForMessage(declared) +
                    ' for the parameter ' +
                    index +
                    ': give a type of mssql, a type factory like TYPES.NVarChar or a type with its arguments like TYPES.Decimal(18, 4), or undefined',
            )
        }
        return this.getTypeOfSqlDataType(params, context, index) ?? { type: this.getType(params, context, index) }
    }

    /**
     * The type of the parameter from the SQL data type requested for it, when it describes the value
     * (`sqlDataTypeDescribes`), where it gives a better query than the type of its data type; undefined otherwise:
     * - A text of a column that isn't national (a varchar or a char) goes as a varchar: compared as a nvarchar, SQL
     *   Server converts the column, and with a SQL collation it reads its whole index. Only for an ASCII text, the same in
     *   every code page: tedious writes a varchar in the code page of the database, and a character it lacks becomes
     *   `?`, also for a column of a UTF-8 collation (measured on SQL Server 2025: '中文' stored as '??'). Its length is
     *   the one of the column, or max when the text is longer.
     * - A date and time of a `datetime` or a `smalldatetime` column goes as one: compared with a datetime2, SQL Server
     *   converts the column with its exact fraction of 1/300 of a second, and an equality doesn't find a value with
     *   milliseconds (measured on SQL Server 2025: `.003` and `.123` not found as a datetime2, found as a datetime).
     */
    private getTypeOfSqlDataType(params: readonly unknown[], context: QueryContext, index: number): ISqlType | undefined {
        const param = context.getParam(index)
        const sqlDataType = param?.requestedSqlDataType
        if (param === undefined || sqlDataType === undefined || !sqlDataTypeDescribes(sqlDataType, param.requestedType)) {
            return undefined
        }
        const value: unknown = params[index]
        if (sqlDataType.family === 'character string') {
            if (sqlDataType.national !== false || typeof value !== 'string' || !/^[\x00-\x7f]*$/.test(value)) {
                return undefined
            }
            const length = sqlDataType.length
            return TYPES.VarChar(length !== undefined && !sqlDataType.largeObject && value.length <= length ? length : mssql.MAX)
        }
        if (
            sqlDataType.family === 'datetime' &&
            sqlDataType.fields === 'timestamp' &&
            (value instanceof Date || value === null || isPlainTemporalValue(value) || isInstantValue(value))
        ) {
            const native = context.connectionConfiguration?.nativeSqlDataTypeOf(sqlDataType)
            if (native === 'datetime') {
                return { type: TYPES.DateTime }
            }
            if (native === 'smalldatetime') {
                return { type: TYPES.SmallDateTime }
            }
        }
        return undefined
    }

    /**
     * The type of mssql the parameter at the index is bound with, from the type requested for it and its SQL data type
     */
    protected getType(params: readonly unknown[], context: QueryContext, index: number): ISqlTypeFactory {
        // The requested type of the parameter decides the type it is bound with, by the SQL data type of the type; a
        // parameter added without one, like one of a query written by hand, gets a type inferred from its value
        const param = context.getParam(index)
        const requestedType = param?.requestedType
        if (!requestedType?.type) {
            return this.inferType(params[index])
        }
        const sqlDataType = typeSqlDataTypeOf(requestedType)
        switch (sqlDataType?.family) {
            case 'boolean':
                return TYPES.Bit
            case 'exact numeric':
                if (sqlDataType.scale === 0 && sqlDataType.bytes !== undefined) {
                    return sqlDataType.bytes <= 4 ? TYPES.Int : TYPES.BigInt
                }
                // TYPES.Decimal converts the value to a JavaScript number before sending it, which loses digits
                return TYPES.NVarChar
            case 'approximate numeric':
                return TYPES.Float
            case 'character string':
                return TYPES.NVarChar
            case 'uuid':
                return TYPES.UniqueIdentifier
            case 'datetime':
                if (sqlDataType.fields === 'date') {
                    return TYPES.Date
                }
                if (sqlDataType.fields === 'time') {
                    return TYPES.Time
                }
                if (sqlDataType.fields === 'timestamp') {
                    // A zoned date and time is kept as its RFC 9557 text: the connection hands that text
                    return sqlDataType.timeZone === 'kept' && typeof params[index] === 'string' ? TYPES.NVarChar : TYPES.DateTime2
                }
                break
            default:
        }
        // Any other type is one without a SQL data type (an enum, an EqualableType or a ComparableType of the user): what it holds is
        // only known by the user. A text goes as text, whatever it looks like: '1.2' on a text column can't be sent as
        // a number.
        return this.inferCustomType(params[index])
    }

    /**
     * The type of mssql of a value of a type of the user whose meaning only the user knows: a text as an NVarChar,
     * otherwise inferred from the value
     */
    protected inferCustomType(value: unknown): ISqlTypeFactory {
        if (typeof value === 'string' || (Array.isArray(value) && typeof value[0] === 'string')) {
            return TYPES.NVarChar
        }
        return this.inferType(value)
    }

    /**
     * The type of mssql for a value without a requested type, like a parameter of a query written by hand, inferred
     * from the value
     */
    protected inferType(value: unknown): ISqlTypeFactory {
        // Inspired by: https://github.com/Hypermediaisobar-admin/node-any-db-mssql/blob/master/index.js
        if (value === null || value === undefined) {
            // A typed NULL: mssql has no TYPES.Null, and tedious can't send a Variant
            return TYPES.NVarChar
        } else if (typeof value === 'number') {
            if (Number.isSafeInteger(value)) {
                return TYPES.Int
            } else {
                return TYPES.Float
            }
        } else if (typeof value === 'bigint') {
            return TYPES.BigInt
        } else if (typeof value === 'boolean') {
            return TYPES.Bit
        } else if (Array.isArray(value)) {
            return value.length > 0 ? this.inferType(value[0]) : TYPES.NVarChar
        } else if (value instanceof Date) {
            return TYPES.DateTime2
        } else if (isPlainTemporalValue(value)) {
            // A Temporal value without zone: a PlainDate, a PlainTime or a PlainDateTime
            const temporal = temporalIfAvailable()!
            return value instanceof temporal.PlainDate ? TYPES.Date : value instanceof temporal.PlainTime ? TYPES.Time : TYPES.DateTime2
        } else if (isInstantValue(value)) {
            // An instant, as the wall clock of its instant in UTC (see sqlServerTemporalDate)
            return TYPES.DateTime2
        } else if (typeof value === 'string') {
            if (/^-?\d+$/.test(value)) {
                if (value.length > 9) {
                    return TYPES.BigInt
                } else {
                    return TYPES.Int
                }
            } else if (/^-?\d+\.\d+$/.test(value)) {
                return TYPES.Float
            } else if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
                return TYPES.Date
            } else if (/^\d{2}:\d{2}(?::\d{2})?(?:\+\d{4})?$/.test(value)) {
                // tedious binds only a Date as TIME; SQL Server converts the text where a time is expected
                return TYPES.NVarChar
            } else if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(value)) {
                return TYPES.DateTime2
            } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value)) {
                return TYPES.DateTime2
            } else if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:[+-]\d{2}:\d{2}|Z)?$/.test(value)) {
                return TYPES.DateTimeOffset
            } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[+-]\d{2}:\d{2}|Z)?$/.test(value)) {
                return TYPES.DateTimeOffset
            } else if (/^([a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}|00000000-0000-0000-0000-000000000000)$/i.test(value)) {
                return TYPES.UniqueIdentifier
            } else {
                return TYPES.NVarChar
            }
        }
        return TYPES.VarBinary
    }
}

/**
 * The value the driver receives for a parameter bound with that type: a number or a bigint bound as a text (an exact
 * number that isn't an integer of a fixed size, see getType) goes as its text, which the driver requires and which
 * keeps every digit. Made when the query is executed: the params of the query keep the value the connection handed
 */
function driverValueOf(type: ISqlType, value: unknown): unknown {
    if ((typeof value === 'bigint' || typeof value === 'number') && type.type === TYPES.NVarChar) {
        return String(value)
    }
    // A Temporal value without zone goes as the Date tedious binds with all its digits
    return sqlServerTemporalDate(value) ?? value
}

/** Whether what driverTypeOf gives is a type of mssql with its arguments, like TYPES.Decimal(18, 4): an object with its type factory */
function isSqlTypeWithArguments(declared: ISqlTypeFactory | ISqlType): declared is ISqlType {
    return isObjectLike(declared) && 'type' in declared && typeof declared.type === 'function'
}

/**
 * The rows of the result of a query. SQL of several statements gives a set of rows for each select: it rejects, once it
 * ran (a statement without rows gives no set, so it can't be told after or before the select)
 */
function recordsetOf<ROW>(result: IResult<ROW>): ROW[] {
    const recordsets: unknown = result.recordsets
    if (Array.isArray(recordsets) && recordsets.length > 1) {
        throw severalStatementsReadError()
    }
    return result.recordset || []
}

/** The number of rows a statement changed */
function rowsAffectedOf(result: IResult<unknown>): number {
    // mssql gives the count of each statement that reports one: those of a trigger come before the one that fired it
    const rowsAffected = result.rowsAffected
    const count = rowsAffected[rowsAffected.length - 1]
    if (count === undefined) {
        // Under SET NOCOUNT ON no statement reports a count, which only the result shows
        throw new TsSqlProcessingError(
            { reason: 'INVALID_CONFIGURATION', name: 'NOCOUNT', value: 'on' },
            'The statement was executed, but SQL Server reported no number of changed rows because NOCOUNT is on (a set nocount on in the same batch, in the session or in the user options of the server): run the statements of the library with NOCOUNT off (set nocount off)',
        )
    }
    return count
}

/** SQL Server has no access mode for a transaction: undefined without one, and it throws for any */
export function sqlServerTransactionAccessMode(database: DatabaseType, opts: BeginTransactionOpts): undefined {
    const accessMode = opts[1]
    if (accessMode) {
        throw new TsSqlProcessingError(
            { reason: 'TRANSACTION_ACCESS_MODE_NOT_SUPPORTED', accessMode },
            database + " doesn't support the transactions access mode: " + valueForMessage(accessMode),
        )
    }
    return undefined
}

/** The options of tedious in the configuration of the pool, which a Transaction gives from its pool (@types/mssql doesn't declare it) */
function tediousOptionsOf(pool: object): object | undefined {
    const config: unknown = 'config' in pool ? pool.config : undefined
    const options: unknown = isObjectLike(config) && 'options' in config ? config.options : undefined
    return isObjectLike(options) ? options : undefined
}
