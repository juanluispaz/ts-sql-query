import type { NAggregate, NConnection, NNotNestedAggregate, NSource, NNoTableOrViewRequired } from '../../vocabulary/sourceName.js'
import { asPublicValueSource } from '../../nodes/ValueSourceNode.js'
import type { SqlDataType } from '../../sqlDataTypes/SqlDataType.js'
import type { TypeAdapter } from '../../typeAdapters/TypeAdapter.js'
import { mySqlMariaDBSqlDataTypeFrom, mySqlMariaDBNativeSqlDataTypeOf } from './mySqlMariaDBSqlDataTypes.js'
import type { QueryRunner } from '../../queryRunners/QueryRunner.js'
import { MariaDBSqlBuilder } from '../../sqlBuilders/mySqlMariaDB/MariaDBSqlBuilder.js'
import type { TransactionIsolationLevel } from '../Connection.js'
import { AbstractConnection, type AggregatedArrayColumns, type SourceOfAggregatedArray } from '../AbstractConnection.js'
import { ConnectionImpl } from '../ConnectionImpl.js'
import type { ResultObjectValuesForAggregatedArray } from '../../complexProjections/resultWithOptionalsAsUndefined.js'
import type { ResultObjectValuesProjectedAsNullableForAggregatedArray } from '../../complexProjections/resultWithOptionalsAsNull.js'
import type { source, valueType } from '../../vocabulary/marks.js'
import {
    aggregateAsArrayDistinctOf,
    aggregateAsArrayOfOneColumnDistinctOf,
    beginTransactionOptsOf,
    stringConcatDistinctOf,
    sequenceOf,
} from '../connectionMembers.js'
import type { SameDB } from '../../vocabulary/sources.js'
import { type Default, defaultObject } from '../../nodes/Default.js'
import type { AnyValueSource, TypedValueSource } from '../../typeSystem/valueSource.js'
import type { AggregatedArrayProjectableAsNullableType, AggregatedArrayType } from '../../typeSystem/aggregatedArrays.js'
import type { ValueSourceLike, ValueSource, AnyTypeClass, TypeClass } from '../../typeSystem/base.js'
import type { StringType } from '../../typeSystem/strings.js'
import type { Sequence } from '../../expressions/sequence.js'
import type { DataTypeName, DataTypeValueSourceOfName } from '../../typeSystem/dataTypeNames.js'
import type { AnyNullableType } from '../../typeSystem/nullable.js'

export abstract class MariaDBConnection<NAME extends string> extends AbstractConnection<NConnection<'mariaDB', NAME>> {
    /**
     * The SQL data type of a type of MariaDB, written as the `COLUMN_TYPE` of `information_schema.columns` (`decimal(18,4) unsigned`, `varchar(20)`, `uuid`, `inet6`), aliases
     * accepted, with that name as its native one: for `withSqlDataType`, or a generator that reads the catalogue
     */
    override sqlDataTypeFrom(nativeName: string): SqlDataType {
        return mySqlMariaDBSqlDataTypeFrom(nativeName, 'mariaDB')
    }
    /**
     * The type of MariaDB for a SQL data type: its native name of MariaDB when it has one, otherwise from its family and
     * its properties; undefined when MariaDB can't hold it (never another type)
     */
    protected override buildNativeSqlDataTypeOf(sqlDataType: SqlDataType): string | undefined {
        return mySqlMariaDBNativeSqlDataTypeOf(sqlDataType, 'mariaDB', this.compatibilityVersion, this.uuidStrategy)
    }

    /**
     * How a uuid is stored: `'uuid'` (the default), the native `UUID` type of MariaDB 10.7 or later; `'string'`, a text
     * column like `CHAR(36)`, whose uuids are sent and read in lower case; or `'string as sent'`, a text column whose
     * uuids are sent and read in the case they have. With `'uuid'` (and a `compatibilityVersion` of 10.7 or later) the
     * text of a uuid (`asString()`) is written `cast(... as char(36))` where it meets another text (`valueWhenNull`, a
     * column of a compound select, a fragment), because MariaDB gives NULL for a text that isn't a uuid mixed with a
     * `UUID`; everywhere else it is written as it is
     */
    protected uuidStrategy: 'string' | 'string as sent' | 'uuid' = 'uuid'

    /**
     * Minimum MariaDB version the generated SQL must support, encoded as
     * `major * 1_000_000 + minor * 1_000 + patch` (e.g. `10_005_000` for
     * MariaDB 10.5.0, `10_003_003` for MariaDB 10.3.3, `13_000_001` for
     * MariaDB 13.0.1). Defaults to `Number.POSITIVE_INFINITY` (latest).
     *
     * Recognised breakpoints:
     * - `>= 13_000_001`: column references on a table-or-view returned by
     *   `.oldValues()` are emitted as `OLD_VALUE(col)` inside `UPDATE ... RETURNING`
     *   (added in MariaDB 13.0.1 via MDEV-5092). Bare column references on the
     *   updated table continue to mean the post-update value inside `RETURNING`,
     *   so a single statement can return both old and new values. Note: MariaDB
     *   only supports `RETURNING` on single-table `UPDATE`s; referencing old
     *   values of joined tables is not supported by the engine.
     * - `>= 10_005_000`: the `RETURNING` clause (supported on `INSERT` and
     *   `DELETE` since MariaDB 10.5) is emitted on `INSERT` to retrieve the
     *   last inserted id directly from the statement. Below this breakpoint,
     *   the last inserted id reported by the underlying connector after the
     *   query execution is used instead.
     * - `>= 10_003_003`: the `VALUE(col)` function (added in MariaDB 10.3.3 as
     *   part of MDEV-12172, renaming `VALUES(col)` to avoid the clash with the
     *   standard Table Value Constructors syntax introduced in the same
     *   release) is emitted inside `ON DUPLICATE KEY UPDATE` to reference the
     *   values being inserted. Below this breakpoint the legacy `VALUES(col)`
     *   name is emitted instead. The 10.3 line went GA at 10.3.7, so every
     *   stable 10.3 release is past this breakpoint.
     *
     * Note: `SEQUENCE` support was added in MariaDB 10.3.0 (MDEV-10139). The
     * `sequence(...)` builder and `autogeneratedPrimaryKeyBySequence(...)`
     * emit `NEXTVAL(seq)` / `LASTVAL(seq)`; both fail at the server on older
     * versions, so don't expose sequences when targeting MariaDB < 10.3.
     */
    declare protected compatibilityVersion: number

    /**
     * Use MariaDB's native, platform-dependent `round(<double>)` when applying
     * `.round()` / `.roundn(n)` to a `DOUBLE` expression (most commonly anything
     * that flows through `.divide(...)` or `.asDouble()`, which the SqlBuilder
     * casts to `DOUBLE`).
     *
     * Per the MariaDB manual, `ROUND()` over an exact-value number (DECIMAL)
     * breaks ties by rounding **away from zero** (so `round(0.5) → 1`), while over
     * an approximate-value number (DOUBLE) the result depends on the C library,
     * which rounds half to even on the usual platforms (so `round(0.5) → 0` and
     * `round(2.5) → 2`). ts-sql-query rounds away from zero on every dialect, so
     * by default the library casts the operand of `.round()` back to an exact type
     * to make the behavior portable and predictable across dialects.
     *
     * Setting this flag to `true` opts out of the cast: the result of `.round()`
     * then follows whatever `round(<double>)` does on the underlying C library.
     * Use it when you want MariaDB's native semantics — typically because the
     * application is single-dialect and prefers the IEEE 754 round-to-even
     * tie-breaking common on modern systems, or because existing queries depend
     * on it.
     */
    protected usePlatformDependentRound: boolean = false
    /**
     * Whether the functions of the library are in the database (its file of SQL, tsq-functions.sql): `'installed'` or
     * `'not installed'` (the default). The ones a query always needs, of durations, are called anyway. With them
     * installed the library also calls `tsq_zoned_wall` and `tsq_zoned_utc`, which read the date and time and the instant
     * of the text of a zoned date and time writing the text once, `tsq_round_to`, which rounds writing the value once,
     * `tsq_duration_sum`, `tsq_duration_total_of`, `tsq_duration_round_of`, `tsq_duration_negated` the functions that
     * add a duration of the query to a value, `tsq_utc_of_epoch` and `tsq_date_with`, which take a duration or a date whole;
     * without them, the query writes them inline.
     */
    protected libraryFunctions: 'installed' | 'not installed' = 'not installed'
    /**
     * MariaDB computes the assignments of the set of an update from left to right, and each one reads the value an
     * earlier assignment already wrote (`set a = b, b = a` leaves both equal), while the other databases read the row as
     * it was before the update. ts-sql-query makes MariaDB give the same rows: it reorders the assignments, or reads the
     * columns involved with their value before the update.
     *
     * Set this flag to `true` when the session already computes them with the row before the update, because its
     * `sql_mode` has `SIMULTANEOUS_ASSIGNMENT` (MariaDB 10.3.5+): the set is then written as it is given.
     */
    protected useSimultaneousAssignment: boolean = false

    /** A connection to MariaDB that sends its queries through the query runner given */
    constructor(queryRunner: QueryRunner, sqlBuilder = new MariaDBSqlBuilder()) {
        super(queryRunner, sqlBuilder, MariaDBConnectionImpl)
        queryRunner.useDatabase('mariaDB')
    }

    /**
     * A sequence of the database, with its name and the data type of its values, declared as a property of the
     * connection: `nextValue()` and `currentValue()` give a value to use in a query, like the value of a column in an
     * insert
     */
    protected sequence<TYPE extends DataTypeName>(
        name: string,
        type: TYPE,
        adapter?: TypeAdapter,
    ): Sequence<DataTypeValueSourceOfName<TYPE, NNoTableOrViewRequired<NConnection<'mariaDB', NAME>>, 'required'>>
    /**
     * A sequence of the database, with its name and the data type of its values, declared as a property of the
     * connection: `nextValue()` and `currentValue()` give a value to use in a query, like the value of a column in an
     * insert
     */
    protected sequence<TYPE extends AnyNullableType>(
        name: string,
        type: TypeClass<TYPE>,
        adapter?: TypeAdapter,
    ): Sequence<ValueSource<NNoTableOrViewRequired<NConnection<'mariaDB', NAME>>, TYPE, 'required'>>
    protected sequence<_T>(name: string, type: string | AnyTypeClass, adapter?: TypeAdapter): unknown {
        return sequenceOf(name, type, adapter)
    }

    /**
     * As `aggregateAsArray`, with each different object once: two objects are the same when all their properties are
     */
    aggregateAsArrayDistinct<COLUMNS extends AggregatedArrayColumns<NConnection<'mariaDB', NAME>>>(
        columns: COLUMNS & NNotNestedAggregate<SourceOfAggregatedArray<COLUMNS>, NConnection<'mariaDB', NAME>>,
    ): ValueSource<
        SourceOfAggregatedArray<COLUMNS> | NAggregate<NConnection<'mariaDB', NAME>>,
        AggregatedArrayProjectableAsNullableType<
            Array<{ [P in keyof ResultObjectValuesForAggregatedArray<COLUMNS>]: ResultObjectValuesForAggregatedArray<COLUMNS>[P] }>,
            Array<{
                [
                    P in keyof ResultObjectValuesProjectedAsNullableForAggregatedArray<COLUMNS>
                ]: ResultObjectValuesProjectedAsNullableForAggregatedArray<COLUMNS>[P]
            }>
        >,
        'required'
    > {
        return asPublicValueSource(aggregateAsArrayDistinctOf(columns))
    }
    /** As `aggregateAsArrayOfOneColumn`, with each different value once */
    aggregateAsArrayOfOneColumnDistinct<VALUE extends TypedValueSource<any, any, any>>(
        value: VALUE & NNotNestedAggregate<VALUE[typeof source], NConnection<'mariaDB', NAME>>,
    ): ValueSource<VALUE[typeof source] | NAggregate<NConnection<'mariaDB', NAME>>, AggregatedArrayType<Array<VALUE[typeof valueType]>>, 'required'> {
        return asPublicValueSource(aggregateAsArrayOfOneColumnDistinctOf(value))
    }
    /**
     * As `stringConcat`, with each different text once: the texts of the group joined in one, with the separator given
     * (`','` by default; `''` joins them with nothing between), in any order. Optional: no value without rows
     */
    stringConcatDistinct<SOURCE extends NSource>(
        value: ValueSourceLike<SOURCE, StringType, any> & SameDB<NConnection<'mariaDB', NAME>> & NNotNestedAggregate<SOURCE, NConnection<'mariaDB', NAME>>,
    ): ValueSource<SOURCE | NAggregate<NConnection<'mariaDB', NAME>>, StringType, 'optional'>
    /**
     * As `stringConcat`, with each different text once: the texts of the group joined in one, with the separator given
     * (`','` by default; `''` joins them with nothing between), in any order. Optional: no value without rows
     */
    stringConcatDistinct<SOURCE extends NSource>(
        value: ValueSourceLike<SOURCE, StringType, any> & SameDB<NConnection<'mariaDB', NAME>> & NNotNestedAggregate<SOURCE, NConnection<'mariaDB', NAME>>,
        separator: string,
    ): ValueSource<SOURCE | NAggregate<NConnection<'mariaDB', NAME>>, StringType, 'optional'>
    stringConcatDistinct(value: AnyValueSource, separator?: string): unknown {
        return stringConcatDistinctOf(value, separator)
    }

    /**
     * The `default` keyword as the value of a column in an insert or an update: the database puts the default of the
     * column
     */
    default(): Default {
        return defaultObject
    }

    /**
     * An isolation level for `transaction` and `beginTransaction`, named as the SQL standard does, with an optional
     * access mode (`'read write'`, the default, or `'read only'`), or only the access mode. `'snapshot'` is MariaDB's
     * `REPEATABLE READ`, its default; until MariaDB 11.6.2, or with `innodb_snapshot_isolation` off, a write isn't
     * refused when the row changed after the snapshot
     */
    isolationLevel(
        level: 'read uncommitted' | 'read committed' | 'snapshot' | 'serializable',
        accessMode?: 'read write' | 'read only',
    ): TransactionIsolationLevel<NConnection<'mariaDB', NAME>>
    /**
     * An isolation level for `transaction` and `beginTransaction`, named as the SQL standard does, with an optional
     * access mode (`'read write'`, the default, or `'read only'`), or only the access mode. `'snapshot'` is MariaDB's
     * `REPEATABLE READ`, its default; until MariaDB 11.6.2, or with `innodb_snapshot_isolation` off, a write isn't
     * refused when the row changed after the snapshot
     */
    isolationLevel(accessMode: 'read write' | 'read only'): TransactionIsolationLevel<NConnection<'mariaDB', NAME>>
    isolationLevel(
        level: 'read uncommitted' | 'read committed' | 'snapshot' | 'serializable' | 'read write' | 'read only',
        accessMode?: 'read write' | 'read only',
    ): TransactionIsolationLevel<NConnection<'mariaDB', NAME>> {
        return beginTransactionOptsOf(level, accessMode)
    }
}

/** The state of a connection to MariaDB */
class MariaDBConnectionImpl extends ConnectionImpl {
    override normalizeUuidText(value: string): string {
        // A uuid in a text column is written and read in lower case, as the other strategies and databases give it;
        // 'string as sent' keeps the text as it is
        return this.configuration.uuidStrategy === 'string' ? value.toLowerCase() : value
    }
}
