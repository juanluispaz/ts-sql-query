import type { DatabaseType } from '../queryRunners/QueryRunner.js'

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
export type IntervalSqlDataTypeFields =
    | 'year'
    | 'month'
    | 'day'
    | 'hour'
    | 'minute'
    | 'second'
    | 'year to month'
    | 'day to hour'
    | 'day to minute'
    | 'day to second'
    | 'hour to minute'
    | 'hour to second'
    | 'minute to second'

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
export type SqlDataType =
    | ExactNumericSqlDataType
    | ApproximateNumericSqlDataType
    | BooleanSqlDataType
    | CharacterStringSqlDataType
    | BinaryStringSqlDataType
    | DatetimeSqlDataType
    | IntervalSqlDataType
    | UuidSqlDataType
    | DocumentSqlDataType
    | SpatialSqlDataType
    | NetworkAddressSqlDataType
    | BitStringSqlDataType
    | EnumerationSqlDataType
    | CollectionSqlDataType
    | VectorSqlDataType
    | MoneySqlDataType
    | TextSearchSqlDataType
    | RowLocatorSqlDataType
    | RowVersionSqlDataType
    | VariantSqlDataType
    | HierarchySqlDataType
    | SystemSqlDataType
    | StructuredSqlDataType
    | UserDefinedSqlDataType
