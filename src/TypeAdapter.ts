import { oracleDateParam } from './utils/oracle/oracleParamMetadata.js'
import type { ConnectionConfiguration, DatabaseType } from './queryRunners/QueryRunner.js'
import { TsSqlProcessingError } from './TsSqlError.js'
import { __temporalFieldsOf } from './typeSystem/dataTypes.js'
import type { DataTypeName } from './typeSystem/dataTypeNames.js'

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

/** What a type adapter reads of the class of a data type (`StringType`, `MoneyType`): its type name and its SQL data type */
export interface DataTypeClass {
    /**
     * The type name of the data type (`'int'`, `'Money'`): the static `type` of its class, which a class of the user
     * says by convention; when it doesn't, the name of the class (`MoneyType`)
     */
    readonly type: string
    /**
     * The type in the database of the values of the data type, when the column doesn't say a more precise one (see
     * `SqlDataType`); undefined for a data type whose values only the user knows (an enum, a type of the user that extends `EqualableType`)
     */
    readonly sqlDataType?: SqlDataType | undefined
}

/**
 * What a method of a type adapter receives of the value it works on and of the query. A value has two types:
 * - the original type, the one declared in the library (`column('day', ReleaseDayType)`,
 *   `const(1, 'int')`), which never changes;
 * - the requested type, the one the value is communicated to the query runner and the database with: by default the
 *   original one. A type adapter can request another (`setRequestedType`), and the next one in the chain, and the
 *   conversion of the library, decide by the type requested.
 */
export interface TypeAdapterContext {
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
     * Requests a type of the value in the database, like the one of the type the value is converted to: the query
     * runner receives it with the parameter (in `transformValueToDB`) or with the column of the result (in
     * `transformProjection`); undefined requests none
     */
    setRequestedSqlDataType(sqlDataType: SqlDataType | undefined): void
    /** Requests the original type of the value in the database again */
    resetRequestedSqlDataType(): void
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
 * The name of the type in each database, as it is written there, like `{ sqlServer: 'datetime2(3)', oracle:
 * 'TIMESTAMP(3)' }`
 */
export type SqlDataTypeNative = { readonly [database in DatabaseType]?: string | undefined }

/** What every family of a SQL data type can say */
export interface SqlDataTypeCommon {
    /**
     * The name of the type in each database, as it is written there: the connection of a database uses its name as it
     * is; a database without one works from the family and its properties
     */
    readonly native?: SqlDataTypeNative | undefined
    /** The name of the domain the type is defined by, when it is one; the family is the type the domain is over */
    readonly domain?: string | undefined
}

/** An exact number: an integer (`scale` 0, and `bytes` of its storage when it is one) or a decimal */
export interface ExactNumericSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: an exact number */
    readonly family: 'exact numeric'
    /**
     * The number of decimal digits of the value; undefined is not stated: an integer has the ones of its `bytes`, and a
     * decimal is without a limit (PostgreSQL `numeric`, Oracle `NUMBER`)
     */
    readonly precision?: number | undefined
    /**
     * The decimal digits after the point: 0 for an integer; negative on PostgreSQL and Oracle, where `numeric(5, -2)`
     * keeps multiples of 100. Undefined is not stated
     */
    readonly scale?: number | undefined
    /** Without negative values (MySQL and MariaDB `unsigned`, SQL Server `tinyint`); undefined is signed */
    readonly unsigned?: boolean | undefined
    /** The bytes of an integer: 1 (tinyint), 2 (smallint), 3 (mediumint), 4 (integer), 8 (bigint) */
    readonly bytes?: 1 | 2 | 3 | 4 | 8 | undefined
}
/** A floating point number; `precision` in binary digits: 24 single, 53 double */
export interface ApproximateNumericSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a floating point number */
    readonly family: 'approximate numeric'
    /** The binary digits of the number: 24 single, 53 double; undefined gives a double */
    readonly precision?: number | undefined
}
/**
 * A boolean; where the database has no type for it, the connection keeps it in another (on Oracle a `NUMBER(1)` or a
 * `BOOLEAN`, as its `booleanStorage` says)
 */
export interface BooleanSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a boolean */
    readonly family: 'boolean'
}
/** A text: `length` undefined is without a limit or the maximum of the database */
export interface CharacterStringSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a text */
    readonly family: 'character string'
    /** The maximum length of the text, in `lengthUnit`; undefined is without a limit or the maximum of the database */
    readonly length?: number | undefined
    /**
     * What `length` counts: `'characters'` or `'octets'` (bytes); undefined is not stated, the default of the database
     * (Oracle `VARCHAR2(50)` without `CHAR` or `BYTE`)
     */
    readonly lengthUnit?: 'characters' | 'octets' | undefined
    /** A text of fixed length (`char`), not of variable length (`varchar`); undefined is of variable length */
    readonly fixed?: boolean | undefined
    /** A national character type (SQL Server `nvarchar`, Oracle `NVARCHAR2`); undefined is not stated */
    readonly national?: boolean | undefined
    /**
     * A large object of text (Oracle `CLOB`, SQL Server `varchar(max)`, MySQL and MariaDB `text`); undefined is not
     * one
     */
    readonly largeObject?: boolean | undefined
    /** The character set of the text, by its name in the database */
    readonly characterSet?: string | undefined
    /** The collation of the text, by its name in the database */
    readonly collation?: string | undefined
}
/** A sequence of bytes */
export interface BinaryStringSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a sequence of bytes */
    readonly family: 'binary string'
    /** The maximum length in bytes; undefined is without a limit or the maximum of the database */
    readonly length?: number | undefined
    /** Of fixed length (`binary`), not of variable length (`varbinary`); undefined is of variable length */
    readonly fixed?: boolean | undefined
    /** A large object (a `BLOB`, SQL Server `varbinary(max)`); undefined is not one */
    readonly largeObject?: boolean | undefined
    /** A file outside the database (Oracle `BFILE`) */
    readonly external?: boolean | undefined
}
/**
 * A date, a time of the day, a date and time, or a year. `precision` is the digits of the fraction of the seconds.
 * `timeZone` says how the column keeps the zone: `'none'`, a wall clock as it is; `'session'`, converted in and out
 * with the zone of the session; `'instant'`, one normalized instant; `'kept'`, each value with its zone
 */
export interface DatetimeSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a date, a time or both */
    readonly family: 'datetime'
    /**
     * What the value holds: `'date'` a date, `'time'` a time of the day, `'timestamp'` a date and time, `'year'` a year
     * (MySQL and MariaDB `YEAR`)
     */
    readonly fields: 'date' | 'time' | 'timestamp' | 'year'
    /** The digits of the fraction of the seconds (0 for an Oracle `DATE`); undefined is the default of the database */
    readonly precision?: number | undefined
    /**
     * How the column keeps the zone: `'none'`, a wall clock as it is (PostgreSQL `timestamp`, MySQL `DATETIME`, SQL
     * Server `datetime2`); `'session'`, converted in and out with the zone of the session (MySQL and MariaDB
     * `TIMESTAMP`, Oracle `TIMESTAMP WITH LOCAL TIME ZONE`); `'instant'`, one normalized instant (PostgreSQL
     * `timestamptz`); `'kept'`, each value with its zone (SQL Server `datetimeoffset`, Oracle `TIMESTAMP WITH TIME
     * ZONE`). Undefined is not stated: where the library needs the date and time of a value, it writes the conversion
     * a column with zone needs; `'none'` lets it write the column as it is
     */
    readonly timeZone?: 'none' | 'session' | 'instant' | 'kept' | undefined
}
/** The fields of an interval, as the SQL standard names them */
export type IntervalSqlDataTypeFields = 'year' | 'month' | 'day' | 'hour' | 'minute' | 'second' | 'year to month'
    | 'day to hour' | 'day to minute' | 'day to second' | 'hour to minute' | 'hour to second' | 'minute to second'

/** A span of time, by the fields it counts (PostgreSQL `interval`, Oracle `INTERVAL DAY TO SECOND`) */
export interface IntervalSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: an interval */
    readonly family: 'interval'
    /** Undefined: every field (PostgreSQL `interval`) */
    readonly fields?: IntervalSqlDataTypeFields | undefined
    /** The digits of the fraction of the seconds; undefined is the default of the database */
    readonly precision?: number | undefined
}
/**
 * A uuid; where the database has no type for it, the connection keeps it in another, as its `uuidStrategy` says (a
 * `char(36)` or a `binary(16)` on MySQL and MariaDB, a `RAW(16)` on Oracle, a `TEXT` or a `BLOB` on SQLite)
 */
export interface UuidSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a uuid */
    readonly family: 'uuid'
}
/** A document of the database; a description only: the library has no data type for it */
export interface DocumentSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a document */
    readonly family: 'document'
    /** `'json'` a JSON, `'jsonb'` PostgreSQL's binary JSON, `'xml'` an XML, `'jsonpath'` PostgreSQL's JSON path */
    readonly format: 'json' | 'jsonb' | 'xml' | 'jsonpath'
}
/** A spatial value: a geometry, a geography, a geometric type of PostgreSQL or a raster */
export interface SpatialSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a spatial value */
    readonly family: 'spatial'
    /** `'planar'` is PostgreSQL's geometric types (`point`, `box`, …), without a reference system */
    readonly model: 'geometry' | 'geography' | 'planar' | 'raster'
    /** Like `'point'`, `'polygon'`, `'multipolygon'` */
    readonly subtype?: string | undefined
    /** The id of the spatial reference system of the values; undefined is not stated */
    readonly srid?: number | undefined
}
/** A network address (PostgreSQL `inet`, `cidr`, `macaddr`, `macaddr8`; MariaDB `INET4`, `INET6`) */
export interface NetworkAddressSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a network address */
    readonly family: 'network address'
    /** `'inet'` an IP address, `'cidr'` an IP network, `'macaddr'` a MAC address of 6 bytes, `'macaddr8'` of 8 bytes */
    readonly kind: 'inet' | 'cidr' | 'macaddr' | 'macaddr8'
    /** The version of IP of an address: 4 or 6 (MariaDB `INET4`, `INET6`); undefined is either */
    readonly ipFamily?: 4 | 6 | undefined
}
/** A sequence of bits (PostgreSQL `bit` and `bit varying`, MySQL and MariaDB `BIT`) */
export interface BitStringSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a sequence of bits */
    readonly family: 'bit string'
    /** The number of bits; undefined is without a limit */
    readonly length?: number | undefined
    /** Of fixed length (`bit`), not of variable length (`bit varying`); undefined is of variable length */
    readonly fixed?: boolean | undefined
}
/** One text of a list the type declares, or several of them at once (MySQL and MariaDB `SET`) */
export interface EnumerationSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: an enumeration */
    readonly family: 'enumeration'
    /** The texts the type takes, in the order it declares them; undefined is not stated */
    readonly values?: readonly string[] | undefined
    /** The name of the type, when the database names it (PostgreSQL) */
    readonly name?: string | undefined
    /** Several values at once (MySQL and MariaDB `SET`) */
    readonly multiple?: boolean | undefined
}
/** A collection of values of another type: an array, a multiset, a range, a multirange or a map */
export interface CollectionSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a collection */
    readonly family: 'collection'
    /**
     * `'array'` an array (PostgreSQL `int4[]`), `'multiset'` a multiset, `'range'` a range of values (PostgreSQL
     * `int4range`), `'multirange'` several ranges (PostgreSQL 14 or later), `'map'` texts by key (PostgreSQL `hstore`)
     */
    readonly kind: 'array' | 'multiset' | 'range' | 'multirange' | 'map'
    /** The SQL data type of its elements (of the bounds of a range, of the values of a map); undefined is not stated */
    readonly of?: SqlDataType | undefined
    /** The maximum number of elements; undefined is not stated */
    readonly cardinality?: number | undefined
}
/** A vector of numbers (pgvector on PostgreSQL, `VECTOR` on MySQL, MariaDB, SQL Server and Oracle) */
export interface VectorSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a vector */
    readonly family: 'vector'
    /** The number of elements of the vector; undefined is not stated (Oracle `VECTOR(*)`) */
    readonly dimensions?: number | undefined
    /**
     * The type of each element: `'float32'` a single floating point number, `'float16'` a half, `'float64'` a double,
     * `'int8'` an integer of one byte, `'binary'` a bit; undefined is not stated
     */
    readonly element?: 'float32' | 'float16' | 'float64' | 'int8' | 'binary' | undefined
    /**
     * `'dense'` keeps every element, `'sparse'` only those that aren't zero (pgvector `sparsevec`, Oracle `SPARSE`);
     * undefined is dense
     */
    readonly storage?: 'dense' | 'sparse' | undefined
}
/** An amount of money (PostgreSQL `money`, SQL Server `money` and `smallmoney`) */
export interface MoneySqlDataType extends SqlDataTypeCommon {
    /** The family of the type: an amount of money */
    readonly family: 'money'
    /** The decimal digits after the point (4 on SQL Server); undefined is not stated */
    readonly scale?: number | undefined
}
/** A value of the full text search of PostgreSQL */
export interface TextSearchSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a value of the full text search */
    readonly family: 'text search'
    /** `'document'` a document prepared for the search (`tsvector`), `'query'` a search in it (`tsquery`) */
    readonly kind: 'document' | 'query'
}
/** Where a row is stored: `'physical'` (PostgreSQL `tid`, Oracle `ROWID`), `'universal'` (Oracle `UROWID`) */
export interface RowLocatorSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: where a row is stored */
    readonly family: 'row locator'
    /** `'physical'` (PostgreSQL `tid`, Oracle `ROWID`) or `'universal'` (Oracle `UROWID`) */
    readonly kind: 'physical' | 'universal'
}
/** A number the database changes at each change of the row (SQL Server `rowversion`) */
export interface RowVersionSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: the version of a row */
    readonly family: 'row version'
}
/** A value of any type (SQL Server `sql_variant`, Oracle `ANYDATA`, SQLite `ANY`) */
export interface VariantSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a value of any type */
    readonly family: 'variant'
}
/** A position in a hierarchy (SQL Server `hierarchyid`, PostgreSQL `ltree`) */
export interface HierarchySqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a position in a hierarchy */
    readonly family: 'hierarchy'
}
/** An internal type of the engine (PostgreSQL `oid` and its `reg*` aliases, `xid`, `xid8`, `cid`, `pg_lsn`, `pg_snapshot`) */
export interface SystemSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: an internal type of the engine */
    readonly family: 'system'
    /** The internal type, by its name in PostgreSQL (`'oid'` also for its `reg*` aliases) */
    readonly kind: 'oid' | 'xid' | 'xid8' | 'cid' | 'pg_lsn' | 'pg_snapshot' | 'txid_snapshot'
}
/** A composite type of PostgreSQL, an object type of Oracle (`reference` for a `REF` to it) */
export interface StructuredSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: a composite or an object type */
    readonly family: 'structured'
    /** The name of the type in the database */
    readonly name: string
    /** A reference to an object of the type (Oracle `REF`), not the object; undefined is the object */
    readonly reference?: boolean | undefined
}
/** A type of an extension or of the user that no other family describes */
export interface UserDefinedSqlDataType extends SqlDataTypeCommon {
    /** The family of the type: one no other family describes */
    readonly family: 'user-defined'
    /** The name of the type, as the database writes it */
    readonly name: string
}

/**
 * The type a value has in the database: its family, with the properties that refine it (precision, scale, length,
 * fractional seconds, …). A type adapter carries it (`withSqlDataType`), and the library and the query runner use it
 * to write the query and to send each parameter with the type of the database, where it gives a better query; the
 * connection of each database converts it from and to its own names (`sqlDataTypeFrom`, `nativeSqlDataTypeOf`)
 */
export type SqlDataType = ExactNumericSqlDataType | ApproximateNumericSqlDataType | BooleanSqlDataType
    | CharacterStringSqlDataType | BinaryStringSqlDataType | DatetimeSqlDataType | IntervalSqlDataType | UuidSqlDataType
    | DocumentSqlDataType | SpatialSqlDataType | NetworkAddressSqlDataType | BitStringSqlDataType
    | EnumerationSqlDataType | CollectionSqlDataType | VectorSqlDataType | MoneySqlDataType | TextSearchSqlDataType
    | RowLocatorSqlDataType | RowVersionSqlDataType | VariantSqlDataType | HierarchySqlDataType | SystemSqlDataType
    | StructuredSqlDataType | UserDefinedSqlDataType

/**
 * Converts the values of a column, or of a value given to `const`, `arg`, …, between JavaScript and the database: the
 * first step of the chain when a value is sent and the last when it is read; `next` is the rest of the chain, the
 * conversion of the library. `transformPlaceholder` and `transformProjection` are optional.
 */
export interface TypeAdapter {
    /**
     * The type the value has in the database (see `SqlDataType`): the query runner receives it with each parameter
     * converted with this adapter, and with each column of the result; set it with `withSqlDataType`
     */
    readonly sqlDataType?: SqlDataType | undefined
    /** Converts a value read from the database; `next.transformValueFromDB(...)` applies the conversion of the library */
    transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown
    /**
     * Converts a value before it is sent to the database; `next.transformValueToDB(...)` applies the conversion of the
     * library. In `context` the adapter can request the type the value is sent with (`setRequestedType`), decide
     * whether the database receives the type of the parameter (`forceTypeCast`) and keep, for the query runner, what it
     * knows of the parameter (`setMetadata`)
     */
    transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown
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
    /** Converts the value read as the library does */
    transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown {
        return next.transformValueFromDB(value, context)
    }
    /** Converts the value to send as the library does */
    transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown {
        return next.transformValueToDB(value, context)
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
        throw new TsSqlProcessingError({ reason: 'INVALID_CONFIGURATION', name: 'sqlDataType', value: sqlDataType }, 'The type adapter already says another SQL data type (' + JSON.stringify(current) + '): give each column a new instance of its type adapter')
    }
    (adapter as { sqlDataType?: SqlDataType | undefined }).sqlDataType = sqlDataType
    return adapter as TypeAdapter & { readonly sqlDataType: SqlDataType }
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

    /** Converts the value read as the library does: the SQL already gives a boolean */
    transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown {
        return next.transformValueFromDB(value, context)
    }

    /**
     * Converts the value to send as the library does: it is sent as a boolean, and the SQL turns it into the value
     * the column stores
     */
    transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown {
        return next.transformValueToDB(value, context)
    }
}

/**
 * Declares a `localDateTime` or a `localTime` column that Oracle stores in a `DATE`, which holds the date and the time
 * to the second. Oracle's `extract` reads a `DATE` as a date without time (ORA-30076 for the hour, the minute and the
 * second) and `to_char` has no fraction of a second for it (ORA-01821), so the methods that read the time
 * (`getHours`, `getMinutes`, `getSeconds`, `getMilliseconds`) write the column, or a value made from it (`max`, `min`,
 * `nullIfValue`, an inline select), as `cast(<column> as timestamp)`, the same digits with the fraction at zero, and
 * `getTime` counts the `DATE` itself. `valueWhenNull` with a value of another type writes
 * `nvl(cast(<column> as timestamp), …)`, a TIMESTAMP; of two of them, it stays a `DATE`. Everywhere else the column
 * is written as it is. The values sent and received are not changed. On a column of any other type it does nothing.
 */
export class OracleDateAsTimestampTypeAdapter implements TypeAdapter {

    /** Converts the value read as the library does: the adapter doesn't change the values received */
    transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown {
        return next.transformValueFromDB(value, context)
    }

    /**
     * Marks a parameter of the column sent as a localDateTime or a localTime as one of a DATE: the query runner sends a
     * value without a fraction of a second as a DATE, so an index of the column can be used, and one with a fraction
     * as a TIMESTAMP, which keeps it in the comparison. The value isn't changed
     */
    transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown {
        const result = next.transformValueToDB(value, context)
        if (__temporalFieldsOf(context.requestedType) === 'timestamp' || __temporalFieldsOf(context.requestedType) === 'time') {
            context.setMetadata(oracleDateParam, true)
        }
        return result
    }
}

/**
 * Asks the query runner to give the database the type of each parameter of the column or the value it is used with,
 * in every position, as the library does in the positions where PostgreSQL can't work out the type of a parameter: the
 * query runner writes a cast in the placeholder, like `$1::int4`, or sends the parameter with its type when the driver
 * can.
 */
export class ForceTypeCast implements TypeAdapter {

    /** Converts the value read as the library does */
    transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown {
        return next.transformValueFromDB(value, context)
    }

    /**
     * Sets `forceTypeCast` in the context, so the database receives the type of the parameter, and converts the value
     * as the library does
     */
    transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown {
        context.forceTypeCast = true
        return next.transformValueToDB(value, context)
    }
}
