import type { ConnectionConfiguration } from '../queryRunners/QueryRunner.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { DataTypeName } from '../typeSystem/dataTypeNames.js'
import type { madeByTheLibrary } from '../vocabulary/marks.js'

/**
 * Where a value leaves the database, given to `transformProjection`: `'resultColumn'` is a column of the result of the
 * query (a column of the outermost select, of the returning of an insert, an update or a delete, or the value of a
 * function called with `executeFunction`).
 * `'aggregatedArrayValue'` is a value inside the JSON of an aggregated array (`aggregateAsArray`,
 * `aggregateAsArrayOfOneColumn`, a select used as an aggregated array): the SQL there is of a value the JSON function
 * of the database takes, of any type, and `transformValueFromDB` receives its text (a number too, with all its
 * digits); on SQL Server before 2025, whose JSON the library writes, a converted value goes in it as a string.
 */
export type ProjectionOutput = 'resultColumn' | 'aggregatedArrayValue'

/**
 * How the SQL that `transformProjection` returns for a value compares with the value, said in its context (`comparison`):
 * `'value'` compares and orders like the value (equal values give equal SQL, different values give different SQL, and
 * the SQL orders as the values do); `'equality'` compares like the value but orders otherwise; `'columnEquality'`
 * compares like the value only among the values of the same column (two equal values of two columns or expressions can
 * give different SQL, like two decimals of different scales) and orders otherwise; `'none'` neither compares nor orders
 * like the value (two different values can give the same SQL, or two equal values different SQL).
 */
export type ProjectionComparison = 'value' | 'equality' | 'columnEquality' | 'none'

/**
 * What a method of a type adapter receives of the value it works on and of the query. A value has two types:
 * - the original type, the one declared in the library (`column('day', ReleaseDayType)`,
 *   `const(1, 'int')`), which never changes;
 * - the requested type, the one the value is communicated to the query runner and the database with: by default the
 *   original one. A type adapter can request another (`setRequestedType`), and the next one in the chain, and the
 *   conversion of the library, decide by the type requested.
 *
 * Only the library makes a context, so an adapter is tested through a query, with a `MockQueryRunner`.
 */
export interface TypeAdapterContext {
    readonly [madeByTheLibrary]: true
    /** The configuration of the connection of the query */
    readonly connectionConfiguration: ConnectionConfiguration
    /** The original type of the value, its class (`IntType`, `ReleaseDayType`), as declared in its column; it never changes */
    readonly originalType: DataTypeClass
    /** The type requested for the value, its class; by default the original one */
    readonly requestedType: DataTypeClass
    /**
     * The original type of the value in the database (see `SqlDataType`): the one the type adapter says
     * (`withSqlDataType`), undefined when it says none; it never changes
     */
    readonly originalSqlDataType: SqlDataType | undefined
    /** The type of the value in the database requested for it; by default the original one */
    readonly requestedSqlDataType: SqlDataType | undefined
}

/**
 * The context of `transformValueToDB`: the parameter the value will be sent in. What the adapter writes in it applies
 * to that parameter; when the library transforms a value only to look at it (and adds no parameter), it is discarded.
 * The requested type is the type the value is sent with: the query runner receives it.
 */
export interface TypeAdapterValueToDBContext extends TypeAdapterContext {
    /**
     * Requests a type, by the name of a built-in one or by its class, like `setRequestedType('string')` or
     * `setRequestedType(ReleaseDayType)`: the next type adapter and the conversion of the library decide by it. It can
     * be called again
     */
    setRequestedType(type: DataTypeName | DataTypeClass): void
    /**
     * Requests a type with a type adapter: when this adapter calls `next`, the value goes through that adapter, and
     * then through the conversion of the library (once; not the adapter already converting the value)
     */
    setRequestedType(type: DataTypeName | DataTypeClass, typeAdapter: TypeAdapter): void
    /** Requests the original type again */
    resetRequestedType(): void
    /**
     * Requests a type of the value in the database, like the one of the type the value is converted to: the query
     * runner receives it with the parameter (in `transformValueToDB`) or with the column of the result (in
     * `transformProjection`); undefined requests none
     */
    setRequestedSqlDataType(sqlDataType: SqlDataType | undefined): void
    /** Requests the original type of the value in the database again */
    resetRequestedSqlDataType(): void
    /**
     * Whether the database must receive the type of the parameter (the query runner writes a cast in the placeholder,
     * or sends the parameter with its type): it comes with what the library decided for the position where the
     * parameter is written, and the adapter can change it
     */
    forceTypeCast: boolean
    /**
     * Keeps a value for the parameter, under a symbol of the adapter's own, so it can't collide; the query runner reads
     * it in the context of the query (`getParam(index)?.getMetadata(key)`). It isn't a parameter and isn't sent
     */
    setMetadata(key: symbol, value: unknown): void
    /** What was kept for the parameter under that key, or undefined */
    getMetadata(key: symbol): unknown
    /**
     * Keeps a value for the query, under a symbol of the adapter's own, so it can't collide; the query runner reads it
     * in the context of the query (`getMetadata(key)`). Discarded when the library calls the transform only to look at
     * the value or at what it says
     */
    setQueryMetadata(key: symbol, value: unknown): void
    /** What was kept for the query under that key, or undefined */
    getQueryMetadata(key: symbol): unknown
}

/** The context of `transformPlaceholder`: the parameter already added, whose placeholder the adapter receives */
export interface TypeAdapterPlaceholderContext extends TypeAdapterContext {
    /** The index of the parameter in the params; undefined when the placeholder is the literal `null`, not a parameter */
    readonly index: number | undefined
    /** The value sent in the parameter, as `transformValueToDB` gave it; null for the literal `null` */
    readonly valueSentToDB: unknown
    /** Whether the database receives the type of the parameter (decided before the placeholder was written) */
    readonly forceTypeCast: boolean
    /** Keeps a value for the parameter, as in `transformValueToDB`; nothing when there is no parameter */
    setMetadata(key: symbol, value: unknown): void
    /** What was kept for the parameter under that key, or undefined */
    getMetadata(key: symbol): unknown
    /**
     * Keeps a value for the query, under a symbol of the adapter's own, so it can't collide; the query runner reads it
     * in the context of the query (`getMetadata(key)`). Discarded when the library calls the transform only to look at
     * the value or at what it says
     */
    setQueryMetadata(key: symbol, value: unknown): void
    /** What was kept for the query under that key, or undefined */
    getQueryMetadata(key: symbol): unknown
}

/**
 * The context of `transformProjection`: what the adapter says of the SQL it returns. `transformProjection` may be
 * called with an empty `sql` to learn whether it converts the value; it must write the same whatever the `sql`. The
 * requested type is the type of the value the SQL returned gives, which the query runner receives; it is read only
 * when the SQL is converted.
 */
export interface TypeAdapterProjectionContext extends TypeAdapterContext {
    /**
     * Requests a type, by the name of a built-in one or by its class, like `setRequestedType('string')` or
     * `setRequestedType(ReleaseDayType)`: the next type adapter and the conversion of the library decide by it. It can
     * be called again
     */
    setRequestedType(type: DataTypeName | DataTypeClass): void
    /**
     * Requests a type with a type adapter: when this adapter calls `next`, the value goes through that adapter, and
     * then through the conversion of the library (once; not the adapter already converting the value)
     */
    setRequestedType(type: DataTypeName | DataTypeClass, typeAdapter: TypeAdapter): void
    /** Requests the original type again */
    resetRequestedType(): void
    /**
     * Requests a type of the value in the database, like the one of the type the value is converted to: the query
     * runner receives it with the parameter (in `transformValueToDB`) or with the column of the result (in
     * `transformProjection`); undefined requests none
     */
    setRequestedSqlDataType(sqlDataType: SqlDataType | undefined): void
    /** Requests the original type of the value in the database again */
    resetRequestedSqlDataType(): void
    /** Where the value leaves the database (see `ProjectionOutput`) */
    readonly output: ProjectionOutput
    /**
     * How the SQL returned compares with the value (see `ProjectionComparison`), `'value'` unless the adapter or the
     * connection says otherwise; it is read only when the SQL is converted
     */
    comparison: ProjectionComparison
    /**
     * Keeps a value for the column of the result, under a symbol of the adapter's own, so it can't collide; the query
     * runner reads it in the context of the query (`getResultColumn(name)?.getMetadata?.(key)`), and `transformValueFromDB`
     * in its context (`getMetadata(key)`). It is kept from the call that resolves the column, which the library makes
     * with an empty `sql`, so the adapter writes the same whatever the `sql`; discarded in a call only to learn how the
     * SQL compares, and for a value inside an aggregated array, which isn't a column of the result
     */
    setMetadata(key: symbol, value: unknown): void
    /** What was kept for the column under that key, or undefined */
    getMetadata(key: symbol): unknown
    /**
     * Keeps a value for the query, under a symbol of the adapter's own, so it can't collide; the query runner reads it
     * in the context of the query (`getMetadata(key)`). Discarded when the library calls the transform only to look at
     * the value or at what it says
     */
    setQueryMetadata(key: symbol, value: unknown): void
    /** What was kept for the query under that key, or undefined */
    getQueryMetadata(key: symbol): unknown
}

/**
 * The context of `transformValueFromDB`: the requested type is the type of the value received, the one
 * `transformProjection` requested (by default the original one). An adapter that converts the value to another type
 * requests that one before calling the next, which converts the value by it.
 */
export interface TypeAdapterValueFromDBContext extends TypeAdapterContext {
    /** Where the value left the database: a column of the result, or a value inside an aggregated array */
    readonly output: ProjectionOutput
    /**
     * Requests a type, by the name of a built-in one or by its class, like `setRequestedType('string')` or
     * `setRequestedType(ReleaseDayType)`: the next type adapter and the conversion of the library decide by it. It can
     * be called again
     */
    setRequestedType(type: DataTypeName | DataTypeClass): void
    /**
     * Requests a type with a type adapter: when this adapter calls `next`, the value goes through that adapter, and
     * then through the conversion of the library (once; not the adapter already converting the value)
     */
    setRequestedType(type: DataTypeName | DataTypeClass, typeAdapter: TypeAdapter): void
    /** Requests the original type again */
    resetRequestedType(): void
    /**
     * Requests a type of the value in the database, like the one of the type the value is converted to, for the next
     * steps of the conversion of the value read; undefined requests none
     */
    setRequestedSqlDataType(sqlDataType: SqlDataType | undefined): void
    /** Requests the original type of the value in the database again */
    resetRequestedSqlDataType(): void
    /**
     * What the type adapter of the value kept for its column of the result under that key, in its
     * `transformProjection` (`setMetadata`), or undefined; undefined for a value inside an aggregated array
     */
    getMetadata(key: symbol): unknown
}

/**
 * The rest of the chain of a conversion, which a type adapter receives as `next`: the conversion of the library (the
 * class of the data type and the connection). Each method takes the same context the adapter received.
 */
export interface DefaultTypeAdapter {
    /** Converts the value received as the requested type */
    transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext): unknown
    /** Converts the value to send as the requested type */
    transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext): unknown
    /**
     * The placeholder of the parameter, with the conversion of the library for the requested type: the one it
     * receives, unless the class of the data type or the connection changes it
     */
    transformPlaceholder(placeholder: string, context: TypeAdapterPlaceholderContext): string
    /**
     * The SQL of a value as it leaves the database, with the conversion of the library for the requested type: SQL
     * Server writes a decimal of a column of the result as its text (`convert(nvarchar(41), <sql>)`, comparing as
     * `'columnEquality'`); PostgreSQL and Oracle with a database outside UTC write a localDateTime or a localTime with
     * its zone; every other value keeps the SQL it receives
     */
    transformProjection(sql: string, context: TypeAdapterProjectionContext): string
}

/**
 * Converts the values of a column, or of a value given to `const`, `arg`, …, between JavaScript and the database: the
 * first step of the chain when a value is sent and the last when it is read; `next` is the rest of the chain, the
 * conversion of the library. Every method is optional: a value goes through the ones the adapter has, and where one is
 * missing the rest of the chain does its work.
 */
export interface TypeAdapter {
    /**
     * The type the value has in the database (see `SqlDataType`): the query runner receives it with each parameter
     * converted with this adapter, and with each column of the result; set it with `withSqlDataType`
     */
    readonly sqlDataType?: SqlDataType | undefined
    /** Converts a value read from the database; `next.transformValueFromDB(...)` applies the conversion of the library */
    transformValueFromDB?(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown
    /**
     * Converts a value before it is sent to the database; `next.transformValueToDB(...)` applies the conversion of the
     * library. In `context` the adapter can request the type the value is sent with (`setRequestedType`), decide
     * whether the database receives the type of the parameter (`forceTypeCast`) and keep, for the query runner, what it
     * knows of the parameter (`setMetadata`)
     */
    transformValueToDB?(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown
    /** The placeholder of the parameter, as the query runner wrote it, with the cast when there is one */
    transformPlaceholder?(placeholder: string, context: TypeAdapterPlaceholderContext, next: DefaultTypeAdapter): string
    /**
     * The SQL of a value as it leaves the database, the pair of `transformValueFromDB`, which reads what it gives:
     * `sql` is the value as the library writes it, and the SQL returned is what the database returns in
     * `context.output`. `next.transformProjection(...)` applies the conversion of the library. The value keeps its SQL
     * everywhere else in the query: the arms of a compound query compare the values, the order by of a column of the
     * select orders by the value, the distinct, the order by and the limit of a select used as an aggregated array
     * compare and order the values, and a subquery, a `with`, the group by and the having use the value. It only writes
     * SQL: it adds no parameter, and when it doesn't convert the value it returns the SQL it receives (an empty `sql`
     * gives an empty text). In `context` the adapter says which type of value the SQL gives (`setRequestedType`) and
     * how it compares with the value (`comparison`), the same whatever the `sql` it receives:
     * - `'value'` (the default): it compares and orders like the value; the converted SQL is written in place and
     *   nothing else changes in the query.
     * - `'equality'`: equal values give equal SQL and different values different SQL, but it orders otherwise (a
     *   DD/MM/YYYY text of a date); the order by of the column orders by the value, a distinct or a compound select
     *   ordered by it is wrapped and converted over the wrapper, and the select of an aggregated array ordered by it
     *   orders the values.
     * - `'columnEquality'`: as `'equality'`, but only among the values of the same column: two equal values of two
     *   columns or expressions can give different SQL (the text of a decimal, `1.5` in a `decimal(10, 1)` and `1.50` in
     *   a `decimal(10, 2)`); besides the above, a compound query, whose arms compare values of different columns, is
     *   wrapped and converted over the wrapper. A distinct compares the values of one column, so it isn't wrapped.
     * - `'none'`: it neither compares nor orders like the value (a MM/YYYY text of a date, the text of a date and time
     *   with its offset); besides the above, a distinct select is wrapped and converted over the wrapper, and the
     *   distinct of an aggregated array is applied to the values before converting them, where the database allows it.
     */
    transformProjection?(sql: string, context: TypeAdapterProjectionContext, next: DefaultTypeAdapter): string
}

/** A type adapter that only says the type of the value in the database; everything else is done by the library */
class SqlDataTypeAdapter implements TypeAdapter {
    /** The type of the value in the database */
    readonly sqlDataType: SqlDataType
    constructor(sqlDataType: SqlDataType) {
        this.sqlDataType = sqlDataType
    }
}

/**
 * Gives the type of the value in the database to a type adapter, like
 * `withSqlDataType(typesConnection.sqlDataTypeFrom('numeric(18,4)'))`, with a connection of yours that executes
 * nothing (a `NoExecutionQueryRunner`): without an adapter it creates one that only says it; with one, it sets it on
 * that instance, a new one for each column (as `new` in place gives it), and returns it. An adapter that already says
 * another type (an instance given to two columns) is rejected with `INVALID_CONFIGURATION`.
 */
export function withSqlDataType(sqlDataType: SqlDataType): TypeAdapter & { readonly sqlDataType: SqlDataType }
/**
 * Gives the type of the value in the database to a type adapter, like
 * `withSqlDataType(typesConnection.sqlDataTypeFrom('numeric(18,4)'))`, with a connection of yours that executes
 * nothing (a `NoExecutionQueryRunner`): without an adapter it creates one that only says it; with one, it sets it on
 * that instance, a new one for each column (as `new` in place gives it), and returns it. An adapter that already says
 * another type (an instance given to two columns) is rejected with `INVALID_CONFIGURATION`.
 */
export function withSqlDataType<ADAPTER extends TypeAdapter>(sqlDataType: SqlDataType, adapter: ADAPTER): ADAPTER & { readonly sqlDataType: SqlDataType }
export function withSqlDataType(sqlDataType: SqlDataType, adapter?: TypeAdapter): TypeAdapter & { readonly sqlDataType: SqlDataType } {
    if (!adapter) {
        return new SqlDataTypeAdapter(sqlDataType)
    }
    const current = adapter.sqlDataType
    if (current !== undefined && current !== sqlDataType && JSON.stringify(current) !== JSON.stringify(sqlDataType)) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_CONFIGURATION', name: 'sqlDataType', value: sqlDataType },
            'The type adapter already says another SQL data type (' + JSON.stringify(current) + '): give each column a new instance of its type adapter',
        )
    }
    return Object.assign(adapter, { sqlDataType })
}

/**
 * Declares a `boolean` column that the database stores with values of the user instead of its booleans, like `'Y'` and
 * `'N'`, given as the third argument of the column: the code works with a `boolean`, and the library converts in the
 * SQL itself. A value sent becomes the true or the false value, and the column read or used as a condition is
 * compared with the true value; it also works when the column is compared with or given another boolean column that
 * stores its values otherwise.
 */
export class CustomBooleanTypeAdapter implements TypeAdapter {
    /** The value the column stores for `true` */
    readonly trueValue: number | string
    /** The value the column stores for `false` */
    readonly falseValue: number | string
    /** The type of the column in the database, when it is given with `withSqlDataType` */
    declare readonly sqlDataType?: SqlDataType | undefined

    /**
     * A boolean column stored with these values, both numbers or both strings: the one of `true` and the one of
     * `false`, like `new CustomBooleanTypeAdapter('Y', 'N')`
     */
    constructor(trueValue: number, falseValue: number)
    /**
     * A boolean column stored with these values, both numbers or both strings: the one of `true` and the one of
     * `false`, like `new CustomBooleanTypeAdapter('Y', 'N')`
     */
    constructor(trueValue: string, falseValue: string)
    constructor(trueValue: number | string, falseValue: number | string) {
        this.trueValue = trueValue
        this.falseValue = falseValue
    }
}

/**
 * Asks the query runner to give the database the type of each parameter of the column or the value it is used with,
 * in every position, as the library does in the positions where PostgreSQL can't work out the type of a parameter: the
 * query runner writes a cast in the placeholder, like `$1::int4`, or sends the parameter with its type when the driver
 * can.
 */
export class ForceTypeCast implements TypeAdapter {
    /**
     * Sets `forceTypeCast` in the context, so the database receives the type of the parameter, and converts the value
     * as the library does
     */
    transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown {
        context.forceTypeCast = true
        return next.transformValueToDB(value, context)
    }
}
