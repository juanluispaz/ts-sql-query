import type { ConnectionConfiguration, DatabaseType } from './QueryRunner.js'
import type { QueryRunnerName } from './MockQueryRunner.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../typeSystem/dataTypeNames.js'
import { libraryQueryContextOf } from './QueryContextImpl.js'
import type { QueryContext, QueryParamContext } from './QueryContext.js'
import { dataTypeClassFrom } from '../typeSystem/dataTypeClasses.js'
import {
    isAggregatedArrayClass,
    isBigintClass,
    isBooleanClass,
    isDnumDecimalClass,
    isDoubleClass,
    isDurationClass,
    isEnumClass,
    isExactDecimalClass,
    isInstantClass,
    isIntClass,
    isLocalDateClass,
    isLocalDateTimeClass,
    isLocalTimeClass,
    isPlainDateClass,
    isPlainDateTimeClass,
    isPlainMonthDayClass,
    isPlainTimeClass,
    isPlainYearMonthClass,
    isScaledBigIntClass,
    isStringClass,
    isUuidClass,
    isZonedDateTimeClass,
} from '../typeSystem/familyQuestions.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { checkOracleParam, markOracleZonedParam, oraclePlaceholder } from './oracle/oracleParamTypes.js'
import { oracleOutBindParam } from './oracle/oracleParamMetadata.js'
import { bunSqlMySqlSendsAsText, mySqlMariaDBPlaceholder } from './mySqlMariaDB/mySqlMariaDBParamTypes.js'
import {
    isPostgreSqlZonedParam,
    markPostgreSqlZonedParam,
    postgreSqlParamTypeOfSqlDataType,
    postgreSqlPlaceholder,
    postgreSqlZonedTimeCast,
} from './postgreSql/postgreSqlParamTypes.js'
import { sqlServerPlaceholder } from './sqlServer/sqlServerParamTypes.js'
import { valueForMessage } from '../errors/valueForMessage.js'

/**
 * Adds the parameter to the params and returns its placeholder, as a query runner does in addParam: the type it is
 * sent with and forceTypeCast are in its context in the query, written by the library before; a parameter added by
 * hand gets the type given (paramContextWithType)
 */
export type ParamBinding = (params: unknown[], value: unknown, type: DataTypeName | DataTypeClass | undefined, context: QueryContext) => string

/** What marks a parameter: the context of the type adapters pointed at it, or the context of a parameter added by hand */
export interface MarkableParam {
    readonly requestedType: DataTypeClass | undefined
    setMetadata(key: symbol, value: unknown): void
}

/**
 * The context of the parameter at that index, as the query runner reads it: the one the library wrote before adding
 * it, or, for a parameter added by hand (SQL written by the user, with a context of createQueryContext), one with the
 * type given as its original and requested type, so the query runner treats it as a value of that type; none without a
 * type (the query runner works the type out from the value), nor in a context the user implemented, which the library
 * only reads
 */
function paramContextWithType(
    context: QueryContext,
    index: number,
    type: DataTypeName | DataTypeClass | undefined,
    mark?: (param: MarkableParam, configuration: ConnectionConfiguration | undefined) => void,
): QueryParamContext | undefined {
    const existing = context.getParam(index)
    if (existing || type === undefined) {
        return existing
    }
    const libraryContext = libraryQueryContextOf(context)
    if (!libraryContext) {
        return undefined
    }
    const result = libraryContext.paramAt(index)
    result.setOriginalType(dataTypeClassFrom(type))
    if (mark) {
        mark(result, context.connectionConfiguration)
    }
    return result
}

/**
 * Whether the parameter at that index is a value of a data type of the user without a conversion, in a query the
 * library builds: its context has a requested type of no family the connection converts (the ones
 * transformValueToDB of AbstractConnection converts). A parameter without that context (one of SQL written by hand
 * with the query runner) is not, whatever its value. Only such a value is kept by the query runners from being read by
 * the driver as something else than a value (CONTRACT.md §2.4); any other parameter goes as it always went
 */
export function isUnconvertedValueOfUser(context: QueryContext, index: number): boolean {
    const requestedType = context.getParam(index)?.requestedType
    if (requestedType === undefined) {
        return false
    }
    return !(
        isEnumClass(requestedType) ||
        isBooleanClass(requestedType) ||
        isIntClass(requestedType) ||
        isBigintClass(requestedType) ||
        isDoubleClass(requestedType) ||
        isScaledBigIntClass(requestedType) ||
        isDnumDecimalClass(requestedType) ||
        isExactDecimalClass(requestedType) ||
        isStringClass(requestedType) ||
        isUuidClass(requestedType) ||
        isLocalDateClass(requestedType) ||
        isLocalTimeClass(requestedType) ||
        isLocalDateTimeClass(requestedType) ||
        isPlainDateClass(requestedType) ||
        isPlainYearMonthClass(requestedType) ||
        isPlainMonthDayClass(requestedType) ||
        isPlainTimeClass(requestedType) ||
        isPlainDateTimeClass(requestedType) ||
        isInstantClass(requestedType) ||
        isZonedDateTimeClass(requestedType) ||
        isDurationClass(requestedType) ||
        isAggregatedArrayClass(requestedType)
    )
}

function add(params: unknown[], value: unknown): number {
    const index = params.length
    params.push(value)
    return index
}

/** SQLite: a boolean stays a boolean in the params; the query runners whose driver rejects it give it as 1 or 0 */
const sqlite: ParamBinding = (params, value, type, context) => {
    paramContextWithType(context, params.length, type)
    return '?' + (add(params, value) + 1)
}
/**
 * sqlite-wasm binds a number that is an integer as a 64-bit integer, so one beyond that range would wrap without an
 * error (1e20 → 7766279631452241920): its text converted to a real keeps the value
 */
const sqliteWasm: ParamBinding = (params, value, type, context) => {
    paramContextWithType(context, params.length, type)
    if (typeof value === 'number' && Number.isInteger(value) && (value >= 2 ** 63 || value < -(2 ** 63))) {
        return 'cast(?' + (add(params, String(value)) + 1) + ' as real)'
    }
    return '?' + (add(params, value) + 1)
}
/** pg and Bun SQL can't send a parameter with its type: the type goes as a cast in the placeholder */
const postgreSqlCast: ParamBinding = (params, value, type, context) => {
    // A localDateTime or a localTime of a database outside UTC, marked before it is added, goes with its type, a
    // timestamptz
    const param = paramContextWithType(context, params.length, type, markPostgreSqlZonedParam)
    const zoned = isPostgreSqlZonedParam(context, params.length)
    const index = add(params, value)
    const forced = !!param?.forceTypeCast
    return postgreSqlPlaceholder(
        index,
        value,
        param?.requestedType,
        forced,
        zoned,
        forced && !zoned ? postgreSqlParamTypeOfSqlDataType(context, index) : undefined,
    )
}
/** postgres.js and PGlite send the parameter with its type: the placeholder needs no cast */
const postgreSqlTyped: ParamBinding = (params, value, type, context) => {
    // A localDateTime or a localTime of a database outside UTC goes with its type, a timestamptz
    const param = paramContextWithType(context, params.length, type, markPostgreSqlZonedParam)
    const zoned = isPostgreSqlZonedParam(context, params.length)
    return '$' + (add(params, value) + 1) + postgreSqlZonedTimeCast(param?.requestedType, zoned)
}
const mySql: ParamBinding = (params, value, type, context) => {
    const param = paramContextWithType(context, params.length, type)
    const placeholder = mySqlMariaDBPlaceholder('?', context, params.length, value, param?.requestedType)
    add(params, value)
    return placeholder
}
/** Bun SQL sends a bigint beyond 64 bits as its text (bunSqlMySqlDriverParams): its placeholder is the one of an exact number sent as text */
const bunSqlMySql: ParamBinding = (params, value, type, context) => {
    const param = paramContextWithType(context, params.length, type)
    const placeholder = mySqlMariaDBPlaceholder('?', context, params.length, bunSqlMySqlSendsAsText(value) ? value.toString() : value, param?.requestedType)
    add(params, value)
    return placeholder
}
const sqlServer: ParamBinding = (params, value, type, context) => {
    const param = paramContextWithType(context, params.length, type)
    const placeholder = sqlServerPlaceholder('@' + params.length, context, params.length, value, param?.requestedType)
    add(params, value)
    return placeholder
}
const oracle: ParamBinding = (params, value, type, context) => {
    const param = paramContextWithType(context, params.length, type, markOracleZonedParam)
    checkOracleParam(params.length, value, param?.requestedType)
    // A localDateTime or a localTime of a database outside UTC, marked before it is added, is cast
    // to the type of the column where it isn't the value of one
    const placeholder = oraclePlaceholder(':' + params.length, context, params.length, value)
    add(params, value)
    return placeholder
}

/**
 * Adds an out parameter of Oracle (a RETURNING ... INTO), as its query runners and MockQueryRunner imitating them do in
 * addOutParam: an OUT bind (oracledb's BIND_OUT, 3003) named after the property it fills, and its placeholder; its type
 * is in its context, written by the library before, or the type given for one added by hand, and its context marks it as
 * an OUT bind of the library (oracleOutBindParam)
 */
export function oracleOutParam(params: unknown[], name: string, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
    const index = params.length
    paramContextWithType(context, index, type)
    libraryQueryContextOf(context)?.paramAt(index).setMetadata(oracleOutBindParam, true)
    if (name) {
        params.push({ dir: 3003 /*oracledb.BIND_OUT*/, as: name })
    } else {
        params.push({ dir: 3003 /*oracledb.BIND_OUT*/ })
    }
    return ':' + index
}

/** The way each query runner of the library that talks to a database adds a parameter */
export const queryRunnerParamBindings: { readonly [name in QueryRunnerName]: ParamBinding } = {
    BetterSqlite3QueryRunner: sqlite,
    BunSqliteQueryRunner: sqlite,
    NodeSqliteQueryRunner: sqlite,
    BunSqlSqliteQueryRunner: sqlite,
    Sqlite3WasmOO1QueryRunner: sqliteWasm,
    PgQueryRunner: postgreSqlCast,
    PgPoolQueryRunner: postgreSqlCast,
    BunSqlPostgresQueryRunner: postgreSqlCast,
    PostgresQueryRunner: postgreSqlTyped,
    PgLiteQueryRunner: postgreSqlTyped,
    MySql2QueryRunner: mySql,
    MySql2PoolQueryRunner: mySql,
    MariaDBQueryRunner: mySql,
    MariaDBPoolQueryRunner: mySql,
    BunSqlMySqlQueryRunner: bunSqlMySql,
    MssqlPoolQueryRunner: sqlServer,
    MssqlPoolPromiseQueryRunner: sqlServer,
    OracleDBQueryRunner: oracle,
    OracleDBPoolQueryRunner: oracle,
    OracleDBPoolPromiseQueryRunner: oracle,
}

/** The databases each query runner of the library talks to, the default one first */
export const queryRunnerDatabases: { readonly [name in QueryRunnerName]: readonly [DatabaseType, ...DatabaseType[]] } = {
    BetterSqlite3QueryRunner: ['sqlite'],
    BunSqliteQueryRunner: ['sqlite'],
    NodeSqliteQueryRunner: ['sqlite'],
    BunSqlSqliteQueryRunner: ['sqlite'],
    Sqlite3WasmOO1QueryRunner: ['sqlite'],
    PgQueryRunner: ['postgreSql'],
    PgPoolQueryRunner: ['postgreSql'],
    BunSqlPostgresQueryRunner: ['postgreSql'],
    PostgresQueryRunner: ['postgreSql'],
    PgLiteQueryRunner: ['postgreSql'],
    MySql2QueryRunner: ['mySql', 'mariaDB'],
    MySql2PoolQueryRunner: ['mySql', 'mariaDB'],
    MariaDBQueryRunner: ['mariaDB', 'mySql'],
    MariaDBPoolQueryRunner: ['mariaDB', 'mySql'],
    BunSqlMySqlQueryRunner: ['mySql', 'mariaDB'],
    MssqlPoolQueryRunner: ['sqlServer'],
    MssqlPoolPromiseQueryRunner: ['sqlServer'],
    OracleDBQueryRunner: ['oracle'],
    OracleDBPoolQueryRunner: ['oracle'],
    OracleDBPoolPromiseQueryRunner: ['oracle'],
}

/**
 * The way a query runner that imitates a database without a driver (MockQueryRunner, NoopQueryRunner) adds a
 * parameter: the placeholder of the database, with the rules every query runner of that database applies, and the
 * cast pg writes on PostgreSQL
 */
export function databaseParamBinding(database: DatabaseType): ParamBinding {
    switch (database) {
        case 'mariaDB':
        case 'mySql':
            return mySql
        case 'oracle':
            return oracle
        case 'postgreSql':
            return postgreSqlCast
        case 'sqlite':
            return sqlite
        case 'sqlServer':
            return sqlServer
        default:
            throw new TsSqlProcessingError({ reason: 'UNSUPPORTED_DATABASE', database }, 'Unknown database ' + valueForMessage(database))
    }
}

/**
 * The params of a query as a driver receives them, whose types declare a mutable array: the drivers only read them
 * (pg, mysql2, mariadb's query, oracledb, sqlite-wasm and PGlite keep them in the query they build or read each one),
 * so the params of the query, shared by all its executions, are given as they are, never copied
 */
export function paramsReadByTheDriver(params: readonly unknown[]): unknown[] {
    return params as unknown[]
}
