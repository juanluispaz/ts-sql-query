import type { BeginTransactionOpts, CommitOpts, DatabaseType, QueryResultColumn, RollbackOpts } from '../QueryRunner.js'
import oracleDb, { type Connection, type DbType, type ExecuteOptions, type FetchTypeResponse, type Metadata, type Result, type BindParameters } from 'oracledb'
import { DelegatedSetTransactionQueryRunner } from '../DelegatedSetTransactionQueryRunner.js'
import { lastStatementIsASelectError, nothing } from '../ManagedTransactionQueryRunner.js'
import { TsSqlError, TsSqlProcessingError } from '../../errors/TsSqlError.js'
import type { TsSqlErrorReason } from '../../errors/TsSqlErrorReason.js'
import { assertDatabase } from '../AbstractQueryRunner.js'
import { getOracleDBErrorReason, isOracleDBError } from './errorMappers/OracleDBErrorMapper.js'
import { isProcessInUtc, rejectSessionNotInDatabaseZone, type SessionTimeZone } from '../processTimeZone.js'
import { oracleSessionTimeZone } from './oracleSessionTimeZone.js'
import { oracleOutParam, queryRunnerParamBindings } from '../queryRunnerParams.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { SqlDataType } from '../../sqlDataTypes/SqlDataType.js'
import { sqlDataTypeDescribes, temporalFieldsOf, typeSqlDataTypeOf } from '../../typeSystem/sqlFamilyQuestions.js'
import {
    isOracleDoubleBeyondNumber,
    isOracleObjectValueParam,
    isOracleOutBindParam,
    isOracleZonedParam,
    oraclePlainTemporalFormOfParam,
    oracleTemporalBind,
} from './oracleParamTypes.js'
import { durationIsoTextWithoutWeeks, isDurationValue } from '../../values/temporal/durationValues.js'
import { decimalsOfSqlDataType, exactDecimalTextWithDecimals } from '../../values/exactDecimalValues.js'
import { isPlainTemporalClass } from '../plainTemporalValues.js'
import { isInstantClass, isZonedDateTimeClass } from '../../typeSystem/familyQuestions.js'
import { oracleDateParam } from './oracleParamMetadata.js'
import type { QueryContext, QueryParam } from '../QueryContext.js'
import type { DataTypeName } from '../../typeSystem/dataTypeNames.js'
import { isObjectLike, propertyOf } from '../../objects/plainObjects.js'

/** The options of OracleDBQueryRunner */
export interface OracleDBQueryRunnerConfig {
    /** The connection is in a transaction that something else manages, and that something else ends: the statements don't commit, and none begins, commits or rolls back through this query runner */
    forUseInTransaction?: boolean | undefined
    /**
     * The DbType of oracledb a parameter is bound with, also a RETURNING OUT bind, for a type the library doesn't bind
     * as you need, like `oracledb.DB_TYPE_NVARCHAR`; or an object with that DbType and the maxSize, in bytes, of a RETURNING
     * OUT bind; undefined to bind it as the library does. It receives what the library knows of the parameter (its type,
     * its SQL data type, ...) and the value, undefined for a RETURNING OUT bind.
     */
    driverTypeOf?: ((param: QueryParam, value: unknown) => DbType | OracleDBBindType | undefined) | undefined
    /**
     * The maxSize, in bytes, of a RETURNING OUT bind of a text: the longest text a RETURNING of the library can give
     * (oracledb gives 200 bytes, and fails with NJS-016 beyond it). By default 32767, the longest VARCHAR2.
     */
    returningMaxSize?: number | undefined
}

/** The DbType a parameter of a type name is bound with, and the maxSize, in bytes, of a RETURNING OUT bind of it */
export interface OracleDBBindType {
    /** The DbType of oracledb, like `oracledb.DB_TYPE_CLOB` */
    readonly type: DbType
    /** The maxSize, in bytes, of a RETURNING OUT bind of the type name */
    readonly maxSize?: number | undefined
}

/** The longest VARCHAR2, in bytes, the maxSize of a RETURNING OUT bind of a text by default */
const defaultReturningMaxSize = 32767
/** A name of a type of oracledb written in the comment of the binds (dbTypeCode) */
const typeNamePattern = /^[A-Za-z0-9_$#.]+$/

/**
 * The query runner of Oracle through `oracledb`, over a `Connection`. Oracle runs every statement in a transaction:
 * outside one begun through the library (and without forUseInTransaction), each statement is committed when it ends.
 */
export class OracleDBQueryRunner extends DelegatedSetTransactionQueryRunner {
    readonly database: DatabaseType
    /** The `Connection` of oracledb the query runner was created with */
    readonly connection: Connection
    private readonly config?: OracleDBQueryRunnerConfig | undefined
    /** The zone oracledb gives the session (ORA_SDTZ, or the offset of the process), checked for each query */
    private readonly sessionTimeZone: SessionTimeZone | undefined

    constructor(connection: Connection, config?: OracleDBQueryRunnerConfig) {
        super()
        this.sessionTimeZone = oracleSessionTimeZone('OracleDBQueryRunner')
        this.connection = connection
        this.database = 'oracle'
        this.config = config
    }

    useDatabase(database: DatabaseType): void {
        assertDatabase(database, 'oracle', 'OracleDBQueryRunner')
    }

    getNativeRunner(): Connection {
        return this.connection
    }

    getCurrentNativeConnection(): Connection | undefined {
        return this.isTransactionActive() ? this.connection : undefined
    }

    execute<RESULT>(fn: (connection: unknown) => Promise<RESULT>): Promise<RESULT> {
        return fn(this.connection)
    }

    protected executeQueryReturning(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown[]> {
        const rejected = rejectSessionNotInDatabaseZone(this.sessionTimeZone, context)
        if (rejected) {
            return rejected
        }
        const options: ExecuteOptions = {
            outFormat: oracleDb.OUT_FORMAT_OBJECT,
            autoCommit: this.autoCommit(),
            // Every row, whatever oracledb.maxRows says
            maxRows: 0,
            fetchTypeHandler: this.fetchTypeHandlerFor(context),
        }
        return this.executeWithBinds(query, params.length, this.bindParams(params, context), options).then(rowsOf)
    }
    /**
     * The fetch type handler of an execution of the library, which replaces the global one of oracledb
     * (`oracledb.fetchTypeHandler`) and, answering for every column, its `fetchAsString` and `fetchAsBuffer` too, so the
     * values are received as the library reads them whatever oracledb was configured with:
     * - a column expected as an exact decimal, a bigint or an integer of the user wider than a number is fetched as text, with all
     *   its digits (oracledb gives a NUMBER as a JavaScript number, which loses digits and the scale). The column is the
     *   one with the name expected, or the only column of a query that returns one value without a name. Oracle writes
     *   the text of a NUMBER without the zeros at the end of its decimals (`1.5` in a NUMBER(10, 2)): they are added up
     *   to the decimals the database says (the scale of a NUMBER(10, 2) column, `1.50`) or, where it doesn't say them
     *   (a computed value), up to the ones the SQL data type of the column says;
     * - a DATE or a TIMESTAMP is the Date whose UTC getters are its digits, the values in the database being in UTC:
     *   oracledb builds it with the zone of the process, and the converter takes its local getters back (see
     *   utcDateOfLocalGetters);
     * - a CLOB or an NCLOB is fetched as text, and a BLOB as a Buffer, not as a Lob to read;
     * - every other column as oracledb gives its type (undefined, oracledb's own processing, for a column without one).
     */
    protected fetchTypeHandlerFor(
        context: QueryContext,
    ): (metadata: Metadata<unknown>, rowsetMetaData: ReadonlyArray<Metadata<unknown>>) => FetchTypeResponse | undefined {
        const columns = context.resultColumns
        let unnamed = false
        let unnamedDecimals: number | undefined
        // The columns read as text, by name, with the decimals their SQL data type says
        let names: Map<string, number | undefined> | undefined
        if (columns) {
            for (let i = 0, length = columns.length; i < length; i++) {
                const column = columns[i]!
                const sqlDataType = sqlDataTypeOfColumn(column)
                if (!isReadAsText(sqlDataType)) {
                    continue
                }
                if (column.name) {
                    ;(names ??= new Map<string, number | undefined>()).set(column.name, decimalsOfSqlDataType(sqlDataType))
                } else {
                    unnamed = true
                    unnamedDecimals = decimalsOfSqlDataType(sqlDataType)
                }
            }
        }
        if (!unnamed && !names) {
            return oracleFetchTypeHandler
        }
        return (metadata, rowsetMetaData) => {
            if (names?.has(metadata.name)) {
                return textFetchTypeOf(metadata, names.get(metadata.name))
            }
            if (unnamed && rowsetMetaData.length === 1) {
                return textFetchTypeOf(metadata, unnamedDecimals)
            }
            return oracleFetchTypeHandler(metadata)
        }
    }
    protected executeMutation(query: string, params: readonly unknown[], context: QueryContext): Promise<number> {
        const rejected = rejectSessionNotInDatabaseZone(this.sessionTimeZone, context)
        if (rejected) {
            return rejected
        }
        const executed = this.executeWithBinds(query, params.length, this.bindParams(params, context), { autoCommit: this.autoCommit() })
        // A multi-row INSERT is executed as an anonymous PL/SQL block, for
        // which Oracle doesn't populate rowsAffected; the SqlBuilder recorded
        // the affected-row count instead (see OracleSqlBuilder._buildInsertMultiple).
        const forced = this.getForcedAffectedRowCount(context)
        if (forced !== undefined) {
            return executed.then(() => forced)
        }
        return executed.then(rowsAffectedOf)
    }
    /** Without the count, which a statement that isn't an insert, an update or a delete may not give (a select) */
    protected override executeWithoutCount(query: string, params: readonly unknown[], context: QueryContext): Promise<void> {
        const rejected = rejectSessionNotInDatabaseZone(this.sessionTimeZone, context)
        if (rejected) {
            return rejected
        }
        return this.executeWithBinds(query, params.length, this.bindParams(params, context), { autoCommit: this.autoCommit() }).then(nothing)
    }
    protected override executeMutationReturning(query: string, params: readonly unknown[], context: QueryContext): Promise<unknown[]> {
        const rejected = rejectSessionNotInDatabaseZone(this.sessionTimeZone, context)
        if (rejected) {
            return rejected
        }
        const binds = this.bindParams(params, context, true)
        return this.executeWithBinds(query, params.length, binds, { autoCommit: this.autoCommit() }).then((result) => {
            const outBinds = result.outBinds
            if (!hasLobs(outBinds)) {
                // The usual case: nothing to read, no promise nor copy of the OUT binds
                return this.processOutBinds(params, context, outBinds)
            }
            return readLobsOfOutBinds(outBinds).then((read) => this.processOutBinds(params, context, read))
        })
    }
    /**
     * A procedure is called in PL/SQL, which has a BOOLEAN type on every version of Oracle: a boolean parameter,
     * that OracleConnection hands as 1 or 0, is bound as a BOOLEAN (a NUMBER is refused for a BOOLEAN
     * parameter with PLS-00306).
     */
    protected override executeProcedure(query: string, params: readonly unknown[], context: QueryContext): Promise<void> {
        const rejected = rejectSessionNotInDatabaseZone(this.sessionTimeZone, context)
        if (rejected) {
            return rejected
        }
        return this.executeWithBinds(query, params.length, this.bindParams(params, context, false, true), { autoCommit: this.autoCommit() }).then(nothing)
    }
    /**
     * Executes the query with the binds of its params (bindParams), with the comment of their types at its end (see
     * withBindsComment). The binds are the values the library made for oracledb, which its types declare one by one
     */
    private executeWithBinds(query: string, length: number, binds: Record<string, unknown>, options: ExecuteOptions): Promise<Result<unknown>> {
        return this.connection.execute(withBindsComment(query, binds, length), binds as BindParameters, options)
    }
    /**
     * The params as oracledb binds them by name: the placeholders this runner emits are named after the index of their
     * value (`:0`, `:1`, …), and binding by name gives every occurrence of a placeholder the same value, so the same
     * placeholder can be repeated in the query (an array binds one value per occurrence, in the order of the text).
     * A parameter driverTypeOf gives a DbType is bound with it. With resolveOutBinds, a
     * RETURNING OUT bind also gets the DbType of its column. An object that is a value of a data type of the user
     * without a conversion is given as `{ val: value }`, so oracledb never reads one (a JSON with `dir` or `type`) as a
     * descriptor (isOracleObjectValueParam); any other parameter, like one of SQL written by hand, goes as it is, also a
     * descriptor of oracledb. The params of the query are not changed.
     */
    protected bindParams(
        params: readonly unknown[],
        context: QueryContext,
        resolveOutBinds: boolean = false,
        procedure: boolean = false,
    ): Record<string, unknown> {
        const driverTypeOf = this.config?.driverTypeOf
        // With booleanStorage 'boolean' (Oracle 23ai) a boolean is bound as a BOOLEAN, as in a procedure
        const nativeBoolean = context.connectionConfiguration?.booleanStorage === 'boolean'
        const result: Record<string, unknown> = {}
        // oracledb writes a date or a timestamp with the zone the process has when it binds
        const processInUtc = isProcessInUtc()
        for (let i = 0, length = params.length; i < length; i++) {
            const value = params[i]
            const param = context.getParam(i)
            const requestedType = param?.requestedType
            const outBind = resolveOutBinds && isOracleOutBindParam(params, context, i)
            const declaredBind = driverTypeOf && param ? driverTypeOf(param, outBind ? undefined : value) : undefined
            const declared = isOracleDBBindType(declaredBind) ? declaredBind.type : declaredBind
            if (outBind) {
                // Each RETURNING OUT bind keeps the type of its column (addOutParam)
                // A date or a time is returned as a timestamp with time zone: Oracle converts the value of a date or a
                // timestamp column with the zone of the session (the zone of the database, see oracleSessionTimeZone), and oracledb
                // gives it as its instant, where it builds a date or a timestamp with the zone of the process
                // A text of a column its SQL data type says (withSqlDataType) is a large object is returned as a CLOB
                // (a VARCHAR2 can't hold it, ORA-22835), and one of a known length in a buffer of that length
                // A Temporal value without zone and an instant are returned as the text its RETURNING writes (to_char), and a duration
                // as the text of its interval: both without a type, as a string
                const sqlDataType =
                    param?.requestedSqlDataType?.family === 'character string' && sqlDataTypeDescribes(param.requestedSqlDataType, requestedType)
                        ? param.requestedSqlDataType
                        : undefined
                const lob = sqlDataType?.largeObject ? (sqlDataType.national ? oracleDb.DB_TYPE_NCLOB : oracleDb.DB_TYPE_CLOB) : undefined
                const dbType =
                    declared ??
                    lob ??
                    (isPlainTemporalClass(requestedType) ||
                    (requestedType !== undefined && (isInstantClass(requestedType) || isZonedDateTimeClass(requestedType)))
                        ? undefined
                        : temporalFieldsOf(requestedType) !== undefined
                          ? oracleDb.DB_TYPE_TIMESTAMP_TZ
                          : this.oracleDbType(requestedType, nativeBoolean))
                // A text, or a value received as one, is returned in a buffer of maxSize bytes; a character of a text
                // is up to 4 bytes (AL32UTF8)
                const lengthBytes =
                    sqlDataType?.length !== undefined && !sqlDataType.largeObject
                        ? sqlDataType.lengthUnit === 'octets'
                            ? sqlDataType.length
                            : sqlDataType.length * 4
                        : undefined
                const maxSize =
                    (isOracleDBBindType(declaredBind) ? declaredBind.maxSize : undefined) ??
                    lengthBytes ??
                    this.config?.returningMaxSize ??
                    defaultReturningMaxSize
                // The bind descriptor of oracledb the OUT bind is (addOutParam, or one written by hand)
                const descriptor = isObjectLike(value) ? value : {}
                if (dbType === undefined || (dbType === oracleDb.DB_TYPE_NUMBER && declared === undefined)) {
                    // Without a type, oracledb returns an OUT value as a string; a number, with all its digits
                    result[i] = { ...descriptor, maxSize }
                } else if (dbType === oracleDb.DB_TYPE_TIMESTAMP_TZ && declared === undefined) {
                    result[i] = { ...descriptor, type: dbType }
                } else {
                    result[i] = { ...descriptor, type: dbType, maxSize }
                }
                continue
            }
            if (declared !== undefined) {
                result[i] = { val: value, type: declared }
                continue
            }
            if (
                (procedure || nativeBoolean) &&
                typeSqlDataTypeOf(requestedType)?.family === 'boolean' &&
                (value === 1 || value === 0 || value === null || value === undefined || typeof value === 'boolean')
            ) {
                result[i] = { val: value === null || value === undefined ? null : !!value, type: oracleDb.DB_TYPE_BOOLEAN }
                continue
            }
            if (isOracleDoubleBeyondNumber(value, requestedType)) {
                result[i] = { val: value, type: oracleDb.DB_TYPE_BINARY_DOUBLE }
                continue
            }
            // A localDateTime or a localTime of a database outside UTC goes as a TIMESTAMP WITH LOCAL TIME ZONE, which
            // Oracle converts with its session (the zone of the database); oracledb writes it from the UTC of the Date
            // and the offset of DBTIMEZONE, whatever the zone of the process (NJS-201 when DBTIMEZONE is a region)
            if (value instanceof Date && !isNaN(value.getTime()) && isOracleZonedParam(context, i)) {
                result[i] = { val: value, type: oracleDb.DB_TYPE_TIMESTAMP_LTZ }
                continue
            }
            // A duration is bound as its ISO 8601 text, which its placeholder converts to an interval (Oracle has no weeks)
            if (isDurationValue(value)) {
                result[i] = durationIsoTextWithoutWeeks(value, false)
                continue
            }
            // A Temporal value without zone is bound as its text, which its placeholder converts (see oraclePlaceholder)
            const plain = oraclePlainTemporalFormOfParam(context, i, value)
            if (plain) {
                result[i] = plain.text
                continue
            }
            // A localDate is bound as a date, a localTime or a localDateTime as a timestamp, with their UTC digits
            const temporal = oracleTemporalBind(value, requestedType, processInUtc, param?.getMetadata(oracleDateParam) === true)
            if (temporal) {
                result[i] = { val: temporal.val, type: temporal.type === 'date' ? oracleDb.DB_TYPE_DATE : oracleDb.DB_TYPE_TIMESTAMP }
                continue
            }
            // An object of a JSON column (its SQL data type, withSqlDataType) is bound as a JSON: without a type oracledb
            // rejects an object (NJS-044)
            if (isObjectLike(value) && !(value instanceof Date) && !(value instanceof Uint8Array) && isJsonSqlDataTypeOf(param)) {
                result[i] = { val: value, type: oracleDb.DB_TYPE_JSON }
                continue
            }
            if (value === null || value === undefined) {
                // oracledb binds a null without a type Oracle can use where nothing else gives it one: a row of a
                // union (ORA-01790) or a `case :0 when 1` (ORA-00932). A null of a number, a date or a time is bound
                // with its type: a DATE for a parameter of a DATE column (oracleDateParam).
                const type = param?.getMetadata(oracleDateParam) === true ? oracleDb.DB_TYPE_DATE : this.oracleDbType(requestedType, nativeBoolean)
                if (type !== undefined) {
                    result[i] = { val: null, type: type }
                    continue
                }
            }
            result[i] = isOracleObjectValueParam(context, i, value) ? { val: value } : value
        }
        return result
    }
    // The oracledb DbType of a value of each type, the one oracledb gives the values the library sends: a number
    // or a bigint is a NUMBER, a boolean is sent as a number (see OracleConnection), and a Date is a TIMESTAMP, also
    // for a localDate and a localTime (Oracle has no TIME type). A text has no DbType here: it's how oracledb binds a
    // null.
    private oracleDbType(requestedType: DataTypeClass | undefined, nativeBoolean: boolean): DbType | undefined {
        switch (typeSqlDataTypeOf(requestedType)?.family) {
            case 'boolean':
                return nativeBoolean ? oracleDb.DB_TYPE_BOOLEAN : oracleDb.DB_TYPE_NUMBER
            case 'exact numeric':
            case 'approximate numeric':
                return oracleDb.DB_TYPE_NUMBER
            default:
                return temporalFieldsOf(requestedType) !== undefined ? oracleDb.DB_TYPE_TIMESTAMP : undefined
        }
    }
    /**
     * Oracle always runs statements inside a transaction, and oracledb doesn't commit it unless asked (its autoCommit
     * defaults to false): outside a transaction begun through ts-sql-query, each statement is committed, as on every
     * other database; inside one, only commit() does. With forUseInTransaction the commit belongs to what manages the
     * transaction.
     */
    private autoCommit(): boolean {
        return !this.isTransactionActive() && !this.config?.forUseInTransaction
    }
    protected override isForUseInTransaction(): boolean {
        return !!this.config?.forUseInTransaction
    }
    protected override doSetTransaction(sql: string, _opts: BeginTransactionOpts, _context: QueryContext): Promise<void> {
        // SET TRANSACTION opens the transaction it configures, so it must not be committed
        return this.connection.execute(sql, [], { autoCommit: false }).then(nothing)
    }
    protected beginTransactionInTheDriver(_opts: BeginTransactionOpts, _context: QueryContext): Promise<void> {
        // Oracle begins the transaction by itself with the first statement; the level and the access mode, when given,
        // are set by the query doSetTransaction executes
        return this.createResolvedPromise(undefined)
    }
    protected doCommit(_opts: CommitOpts, _context: QueryContext): Promise<void> {
        return this.connection.commit()
    }
    protected doRollback(_opts: RollbackOpts, _context: QueryContext): Promise<void> {
        return this.connection.rollback()
    }
    protected override validateInTransaction(): boolean {
        // Oracle is always in a transaction (it begins one by itself with the first statement), so whether one is open
        // isn't validated; with forUseInTransaction the transaction of the connection is not this query runner's to
        // commit or roll back
        return !!this.config?.forUseInTransaction
    }
    addParam(params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return queryRunnerParamBindings.OracleDBQueryRunner(params, value, type, context)
    }
    override addOutParam(params: unknown[], name: string, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        return oracleOutParam(params, name, type, context)
    }
    /**
     * The rows of a returning from the OUT binds oracledb gives, keyed by the index of each param; no rows without OUT
     * binds
     */
    protected processOutBinds(params: readonly unknown[], context: QueryContext, outBinds: unknown): Record<string, unknown>[] {
        if (!outBinds) {
            return []
        }
        if (typeof outBinds !== 'object' || Array.isArray(outBinds)) {
            // Bound by name, oracledb returns the OUT binds as an object keyed by their name (the index of the param)
            throw new TsSqlProcessingError(
                { reason: 'INTERNAL', internalErrorType: 'invalid out binds returned', value: outBinds },
                'Invalid outBinds returned by the database',
            )
        }

        const rows: Record<string, unknown>[][] = []
        let current: Record<string, unknown>[] = []
        rows.push(current)
        for (let i = 0, length = params.length; i < length; i++) {
            const param = params[i]
            if (!isObjectLike(param) || !isOracleOutBindParam(params, context, i)) {
                continue
            }
            const as = propertyOf(param, 'as')
            const name = typeof as === 'string' ? as : ''
            let value = propertyOf(outBinds, String(i))
            const decimals = decimalsOfOutBind(context, name)
            if (decimals !== undefined) {
                if (Array.isArray(value)) {
                    for (let j = 0, length2 = value.length; j < length2; j++) {
                        value[j] = textWithDecimals(value[j], decimals)
                    }
                } else {
                    value = textWithDecimals(value, decimals)
                }
            }

            const first = current[0]
            if (first !== undefined && name in first) {
                current = []
                rows.push(current)
            }

            if (!Array.isArray(value)) {
                let row = current[0]
                if (row === undefined) {
                    row = {}
                    current.push(row)
                }
                row[name] = value
                continue
            }

            for (let j = 0, length2 = value.length; j < length2; j++) {
                let row = current[j]
                if (row === undefined) {
                    row = {}
                    current[j] = row
                }
                row[name] = value[j]
            }
        }

        if (rows.length === 1) {
            return rows[0]!
        }
        const result: Record<string, unknown>[] = []
        for (let i = 0, length = rows.length; i < length; i++) {
            const value = rows[i]!
            for (let j = 0, length2 = value.length; j < length2; j++) {
                result.push(value[j]!)
            }
        }
        return result
    }

    override getErrorReason(error: unknown): TsSqlErrorReason {
        return OracleDBQueryRunner.getErrorReason(error)
    }
    override isSqlError(error: unknown): boolean {
        return OracleDBQueryRunner.isSqlError(error)
    }

    static getErrorReason(error: unknown): TsSqlErrorReason {
        if (error instanceof TsSqlError) {
            return error.errorReason
        }
        return getOracleDBErrorReason(error)
    }

    static isSqlError(error: unknown): boolean {
        return error instanceof TsSqlError || isOracleDBError(error)
    }
}

/**
 * The text a statement is executed with: the text of the query, with a comment of the types of its IN binds when it has
 * any (`binds: tn500` in a comment at the end). oracledb keeps each statement in its statement cache by its text, with the types of the
 * binds and of the columns of the result of its first execution, and executes it again with them: a later execution with
 * binds of other types would read a text with the type of a number (ORA-01722) or give a number as a text, when a
 * column takes the type of a bind (`select :0 as "result" from dual`). With the comment, each combination of types of the
 * binds is a statement of its own in the cache. A letter for each bind (see bindCode), followed by the times it repeats
 * when it does three or more times; the OUT binds of a returning don't count, they have their type
 */
function withBindsComment(query: string, binds: Readonly<Record<string, unknown>>, length: number): string {
    let signature = ''
    let previous = ''
    let times = 0
    for (let i = 0; i < length; i++) {
        const code = bindCode(binds[i])
        if (code === '') {
            continue
        }
        if (code === previous) {
            times++
            continue
        }
        signature += repeated(previous, times)
        previous = code
        times = 1
    }
    signature += repeated(previous, times)
    return signature === '' ? query : query + ' /* binds: ' + signature + ' */'
}

/** The letter of a bind the times it repeats: itself once or twice, and followed by the times from three */
function repeated(code: string, times: number): string {
    return times >= 3 ? code + times : times === 2 ? code + code : times === 1 ? code : ''
}

/**
 * The letter of a bind, by the type oracledb binds it with: the one it is given, or the one it infers from the value
 * (see valueCode); empty for an OUT bind. An object with `val` or `dir` is a bind descriptor, one bindParams made or one
 * of SQL written by hand
 */
function bindCode(bind: unknown): string {
    if (!isObjectLike(bind) || bind instanceof Date || bind instanceof Uint8Array || !('val' in bind || 'dir' in bind)) {
        return valueCode(bind)
    }
    if ('dir' in bind && bind.dir === oracleDb.BIND_OUT) {
        return ''
    }
    const type = 'type' in bind ? bind.type : undefined
    return type === undefined ? valueCode('val' in bind ? bind.val : undefined) : dbTypeCode(type)
}

/**
 * The letter of a value, by the type oracledb infers from it: a number `n`, a text `t`, a date `d`, a boolean `b`, a
 * binary `x`, any other object `j`, a null `-`
 */
function valueCode(value: unknown): string {
    if (value === null || value === undefined) {
        return '-'
    }
    switch (typeof value) {
        case 'number':
        case 'bigint':
            return 'n'
        case 'string':
            return 't'
        case 'boolean':
            return 'b'
        default:
            break
    }
    if (value instanceof Date) {
        return 'd'
    }
    if (value instanceof Uint8Array) {
        return 'x'
    }
    return 'j'
}

/**
 * The code of a type a bind is given with: a letter for each type the library gives; for any other, in brackets, its
 * number, or its name when it is a text of the letters, digits and `_$#.` of a name of Oracle (a type of object,
 * `HR.ADDRESS`), or else `~` and a hash of its text (a class of an object of oracledb, whose text has its name), so two
 * types are two statements in the cache: nothing of the type that isn't validated reaches the text of the statement
 */
function dbTypeCode(type: unknown): string {
    switch (type) {
        case oracleDb.DB_TYPE_NUMBER:
            return 'n'
        case oracleDb.DB_TYPE_BINARY_DOUBLE:
            return 'f'
        case oracleDb.DB_TYPE_VARCHAR:
            return 't'
        case oracleDb.DB_TYPE_NVARCHAR:
            return 'T'
        case oracleDb.DB_TYPE_CLOB:
            return 'c'
        case oracleDb.DB_TYPE_NCLOB:
            return 'C'
        case oracleDb.DB_TYPE_DATE:
            return 'a'
        case oracleDb.DB_TYPE_TIMESTAMP:
            return 'd'
        case oracleDb.DB_TYPE_TIMESTAMP_TZ:
            return 'z'
        case oracleDb.DB_TYPE_TIMESTAMP_LTZ:
            return 'l'
        case oracleDb.DB_TYPE_BOOLEAN:
            return 'b'
        case oracleDb.DB_TYPE_JSON:
            return 'j'
        case oracleDb.DB_TYPE_RAW:
            return 'x'
        case oracleDb.DB_TYPE_BLOB:
            return 'B'
    }
    const num: unknown = isObjectLike(type) ? ('num' in type ? type.num : undefined) : type
    if (typeof num === 'number' && Number.isInteger(num)) {
        return '[' + num + ']'
    }
    if (typeof type === 'string' && typeNamePattern.test(type)) {
        return '[' + type + ']'
    }
    let text: string
    try {
        text = String(type)
    } catch {
        return '?'
    }
    return '[~' + textHash(text) + ']'
}

/** A short hash of a text (FNV-1a of 32 bits of its UTF-16 code units), the same in every process */
function textHash(text: string): string {
    let hash = 0x811c9dc5
    for (let i = 0, length = text.length; i < length; i++) {
        hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
    }
    return (hash >>> 0).toString(36)
}

/** Whether what driverTypeOf gives is a DbType with a maxSize, and not a DbType alone */
function isOracleDBBindType(value: DbType | OracleDBBindType | undefined): value is OracleDBBindType {
    return isObjectLike(value) && 'type' in value && !('num' in value)
}

/** Whether an OUT bind, or a value of an OUT bind of several rows, is a Lob that must be read */
function hasLobs(outBinds: unknown): outBinds is object {
    if (!isObjectLike(outBinds) || Array.isArray(outBinds)) {
        return false
    }
    for (const key in outBinds) {
        const value = propertyOf(outBinds, key)
        if (isLob(value)) {
            return true
        }
        if (Array.isArray(value)) {
            for (let i = 0, length = value.length; i < length; i++) {
                if (isLob(value[i])) {
                    return true
                }
            }
        }
    }
    return false
}

/**
 * The OUT binds with each Lob read as its value (a text or a Buffer), in a copy: a RETURNING OUT bind declared a CLOB,
 * an NCLOB or a BLOB (given by driverTypeOf, or by the SQL data type of its column) gives a Lob, for a value of any length.
 * Called only when hasLobs says there is one
 */
function readLobsOfOutBinds(outBinds: object): Promise<Readonly<Record<string, unknown>>> {
    const reads: Promise<void>[] = []
    const result: Record<string, unknown> = { ...outBinds }
    const keys = Object.keys(result)
    for (let i = 0, length = keys.length; i < length; i++) {
        const key = keys[i]!
        const value = result[key]
        if (isLob(value)) {
            reads.push(
                value.getData().then((data: unknown) => {
                    result[key] = data
                }),
            )
        } else if (Array.isArray(value) && value.some(isLob)) {
            const values = value.slice()
            result[key] = values
            for (let index = 0, length = values.length; index < length; index++) {
                const item = values[index]
                if (isLob(item)) {
                    reads.push(
                        item.getData().then((data: unknown) => {
                            values[index] = data
                        }),
                    )
                }
            }
        }
    }
    return Promise.all(reads).then(() => result)
}

/** The rows of the result of a query */
function rowsOf(result: Result<unknown>): unknown[] {
    return result.rows || []
}

/**
 * The number of rows a statement changed; 0 for a block of PL/SQL, which gives none. A select rejects: it ran, and it
 * changes no rows (oracledb gives the metadata of its columns)
 */
function rowsAffectedOf(result: Result<unknown>): number {
    if (result.metaData) {
        throw lastStatementIsASelectError()
    }
    return result.rowsAffected || 0
}

/** Whether the value is a Lob of oracledb, read with getData */
function isLob(value: unknown): value is { getData(): Promise<unknown> } {
    // A Lob of oracledb (its class isn't in its types)
    return isObjectLike(value) && 'getData' in value && typeof value.getData === 'function'
}

/**
 * Whether a column of that SQL data type is fetched as text, with all its digits: an exact number that isn't an integer
 * of 4 bytes or less (a decimal, a bigint, an integer of more digits), which oracledb would give as a JavaScript number
 */
function isReadAsText(sqlDataType: SqlDataType | undefined): boolean {
    return sqlDataType?.family === 'exact numeric' && !(sqlDataType.scale === 0 && sqlDataType.bytes !== undefined && sqlDataType.bytes <= 4)
}

/**
 * The Date whose UTC getters are the local getters of the one oracledb built for a DATE or a TIMESTAMP, which has the
 * digits stored in its local getters (it is built with the zone of the process): the values in the database are in
 * UTC. Exact, except for a stored time that doesn't exist in the zone of the process (the hour a change to summer time
 * skips), which oracledb has already moved, and a year below 100, that oracledb builds as 19xx.
 */
function utcDateOfLocalGetters(value: unknown): unknown {
    if (!(value instanceof Date)) {
        return value
    }
    const result = new Date(0)
    result.setUTCFullYear(value.getFullYear(), value.getMonth(), value.getDate())
    result.setUTCHours(value.getHours(), value.getMinutes(), value.getSeconds(), value.getMilliseconds())
    return result
}

/** The SQL data type a column of the result is read with: the one requested for it, or the one of its type */
function sqlDataTypeOfColumn(column: QueryResultColumn): SqlDataType | undefined {
    const declared = column.requestedSqlDataType
    return declared !== undefined && sqlDataTypeDescribes(declared, column.requestedType) ? declared : typeSqlDataTypeOf(column.requestedType)
}

/**
 * The fetch type of a column expected as text (see fetchTypeHandlerFor). Its text gets the zeros at the end of its
 * decimals that Oracle doesn't write, up to the decimals the database says: the scale of a NUMBER(10, 2); a NUMBER
 * without a precision (a computed value) doesn't say them, and then they are the ones its SQL data type says
 */
function textFetchTypeOf(metadata: Metadata<unknown>, decimalsOfSqlDataType: number | undefined): FetchTypeResponse {
    const precision = metadata.precision
    const scale = metadata.scale
    // A NUMBER(p, s) says its scale, from -84 (a negative one has no decimals: NUMBER(5, -2) keeps multiples of 100); a
    // FLOAT says -127, and a NUMBER without a precision (a computed value) says nothing
    const decimals =
        metadata.dbType === oracleDb.DB_TYPE_NUMBER &&
        precision !== undefined &&
        precision > 0 &&
        scale !== undefined &&
        Number.isSafeInteger(scale) &&
        scale > -127
            ? Math.max(scale, 0)
            : decimalsOfSqlDataType
    if (decimals !== undefined && decimals > 0) {
        return { type: oracleDb.DB_TYPE_VARCHAR, converter: decimalsTextConverterOf(decimals) }
    }
    return { type: oracleDb.DB_TYPE_VARCHAR }
}

/** The converters of the text of a number with decimals, by the number of decimals: one for each, created the first time */
const decimalsTextConverters: Array<((value: unknown) => unknown) | undefined> = []

/** The converter that gives the text of a number those decimals (`.5` with 2 is `.50`) */
function decimalsTextConverterOf(decimals: number): (value: unknown) => unknown {
    let converter = decimalsTextConverters[decimals]
    if (!converter) {
        converter = (value: unknown): unknown => textWithDecimals(value, decimals)
        decimalsTextConverters[decimals] = converter
    }
    return converter
}

/** The text of an exact decimal with those decimals, as exactDecimalTextWithDecimals; any other value as it is */
function textWithDecimals(value: unknown, decimals: number): unknown {
    return typeof value === 'string' && /^-?(\d+(\.\d+)?|\.\d+)$/.test(value) ? exactDecimalTextWithDecimals(value, decimals) : value
}

/**
 * The decimals of the value of a RETURNING OUT bind of that column: an OUT bind doesn't say the scale of its column, so
 * they are the ones its SQL data type says, for a column read as text; undefined when there are none to add
 */
function decimalsOfOutBind(queryContext: QueryContext | undefined, name: string): number | undefined {
    const column = queryContext?.getResultColumn(name)
    if (!column) {
        return undefined
    }
    const sqlDataType = sqlDataTypeOfColumn(column)
    if (!isReadAsText(sqlDataType)) {
        return undefined
    }
    const decimals = decimalsOfSqlDataType(sqlDataType)
    return decimals !== undefined && decimals > 0 ? decimals : undefined
}

/** The fetch type of every column that is not expected as text (see fetchTypeHandlerFor) */
function oracleFetchTypeHandler(metadata: Metadata<unknown>): FetchTypeResponse | undefined {
    const dbType = metadata.dbType
    switch (dbType) {
        case oracleDb.DB_TYPE_DATE:
        case oracleDb.DB_TYPE_TIMESTAMP:
            return { type: dbType, converter: utcDateOfLocalGetters }
        case oracleDb.DB_TYPE_CLOB:
        case oracleDb.DB_TYPE_NCLOB:
            return { type: oracleDb.STRING }
        case oracleDb.DB_TYPE_BLOB:
            return { type: oracleDb.BUFFER }
        default:
            return dbType === undefined ? undefined : { type: dbType }
    }
}

/** Whether the SQL data type requested for the parameter is a JSON document that describes its value */
function isJsonSqlDataTypeOf(param: QueryParam | undefined): boolean {
    const sqlDataType = param?.requestedSqlDataType
    return (
        param !== undefined &&
        sqlDataType !== undefined &&
        sqlDataType.family === 'document' &&
        sqlDataType.format === 'json' &&
        sqlDataTypeDescribes(sqlDataType, param.requestedType)
    )
}
