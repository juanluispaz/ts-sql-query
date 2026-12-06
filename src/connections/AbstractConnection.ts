import { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { QueryColumns, SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import { connectionClassIdOf, keepNativeSqlDataType, keptNativeSqlDataType } from '../sqlDataTypes/sqlDataTypeNames.js'
import type { InsertExpression } from '../expressions/insert.js'
import type { UpdateExpression } from '../expressions/update.js'
import type { DeleteExpression } from '../expressions/delete.js'
import type { NoTableOrViewRequired, ITableOrView, ITable, ForUseInLeftJoin, AnyTableOrView, IConnection } from '../tables/ITableOrView.js'
import type { SameDB, HasSource } from '../vocabulary/sources.js'
import type { SelectExpression, SelectExpressionFromNoTable, SelectGroupByCheck, SubSelectExpression } from '../expressions/select.js'
import type { ProjectionOutput, TypeAdapter, DefaultTypeAdapter, TypeAdapterPlaceholderContext, TypeAdapterProjectionContext, TypeAdapterValueFromDBContext, TypeAdapterValueToDBContext } from '../typeAdapters/TypeAdapter.js'
import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import type { QueryRunner } from '../queryRunners/QueryRunner.js'
import type { FragmentBuilder0, FragmentBuilder1, FragmentBuilder2, FragmentBuilder3, FragmentBuilder4, FragmentBuilder5, FragmentBuilder0IfValue, FragmentBuilder1IfValue, FragmentBuilder2IfValue, FragmentBuilder3IfValue, FragmentBuilder4IfValue, FragmentBuilder5IfValue, FragmentBuilderMaybeOptional0, FragmentBuilderMaybeOptional1, FragmentBuilderMaybeOptional2, FragmentBuilderMaybeOptional3, FragmentBuilderMaybeOptional4, FragmentBuilderMaybeOptional5 } from '../expressions/fragment.js'
import { InsertData, InsertQueryBuilderOf } from '../queryBuilders/InsertQueryBuilder.js'
import { UpdateData, UpdateQueryBuilderOf } from '../queryBuilders/UpdateQueryBuilder.js'
import { DeleteData, DeleteQueryBuilderOf } from '../queryBuilders/DeleteQueryBuilder.js'
import { __newAggregateFunctions0ValueSource, __newAggregateFunctions1ValueSource, __newAggregateFunctions1or2ValueSource } from '../nodes/aggregateFunctions.js'
import { __newAggregateValueAsArrayValueSource } from '../nodes/aggregatedArrays.js'
import { __newSqlOperationConstValueSource, __newSqlOperationStatic0ValueSource, __newSqlOperationStatic1ValueSource, __createStaticBoolean } from '../nodes/constants.js'
import { __newFunctionCallValueSource } from '../nodes/fragments.js'
import { __createIfValueAlwaysNoop } from '../nodes/ifValue.js'
import { RawFragmentImpl } from '../nodes/RawFragmentImpl.js'
import { __createTableOrViewRawFragment, isValueSource } from '../nodes/valueSourceRoot.js'
import { __asNodeValueSource } from '../nodes/NodeStrategy.js'
import { __typeClassOf, __computedTypeClassOf } from '../nodes/dataTypeClassOf.js'
import { PlainSelectData, SelectQueryBuilderOf } from '../queryBuilders/SelectQueryBuilder.js'
import { TsSqlError, TsSqlProcessingError, TsSqlQueryExecutionError, QueryExecutionSource } from '../errors/TsSqlError.js'
import { FragmentQueryBuilder, FragmentFunctionBuilder, FragmentFunctionBuilderIfValue, FragmentFunctionBuilderMaybeOptional } from '../nodes/fragmentBuilders.js'
import { connection, source, valueType } from '../vocabulary/symbols.js'
import type { TransactionIsolationLevel } from './Connection.js'
import type { DynamicConditionExtension, DynamicConditionExpression, Filterable } from '../expressions/dynamicConditionUsingFilters.js'
import { DynamicConditionBuilder } from '../queryBuilders/DynamicConditionBuilder.js'
import type { RawFragment } from '../nodes/RawFragment.js'
import type { CustomizedTableOrView } from '../tables/tableOrViewTypes.js'
import { __setQueryMetadata, __unnamedResultColumn } from '../queryBuilders/AbstractQueryBuilder.js'
import { rejectedExecution } from '../nodes/QueryData.js'
import type { NAggregate, NDB, NNoTableOrViewRequired, NNotNestedAggregate, NSource, NWithDB } from '../vocabulary/sourceName.js'
import type { DataToProject, GetDataToProjectSource } from '../complexProjections/dataToProject.js'
import type { ResultObjectValuesForAggregatedArray } from '../complexProjections/resultWithOptionalsAsUndefined.js'
import type { ResultObjectValuesProjectedAsNullableForAggregatedArray } from '../complexProjections/resultWithOptionalsAsNull.js'
import { __isAggregatedArrayClass, __isBigintClass, __isBooleanClass, __isDoubleClass, __isDnumDecimalClass, __isEnumClass, __isExactDecimalClass, __isScaledBigIntClass, __isIntClass, __isLocalDateClass, __isLocalDateTimeClass, __isLocalTimeClass, __isPlainDateClass, __isPlainMonthDayClass, __isPlainYearMonthClass, __isPlainDateTimeClass, __isPlainTimeClass, __isStringClass, __isDurationClass, __isInstantClass, __isUuidClass, __isZonedDateTimeClass } from '../typeSystem/familyQuestions.js'
import { __durationSqlDataTypeOf } from '../typeSystem/sqlFamilyQuestions.js'
import type { CombinedOptionalityOfUnion, OptionalType, AnyValueSource, IExecutableDeleteQuery, IExecutableInsertQuery, IExecutableSelectQuery, IExecutableUpdateQuery, ValueSourceOf, TypedValueSource, IntOfQuery } from '../typeSystem/valueSource.js'
import type { DataTypeName, DataTypeOfName, DataTypeValueOfName, DataTypeValueSourceOfName, DataTypeFragmentOfName } from '../typeSystem/dataTypeNames.js'
import { DoubleType, IntType, type NumberType } from '../typeSystem/number.js'
import type { IAnyAdditiveValueSource } from '../typeSystem/numeric.js'
import type { IAnyComparableValueSource } from '../typeSystem/comparable.js'
import { AggregatedArrayProjectableAsNullableType, type AggregatedArrayType } from '../typeSystem/aggregatedArrays.js'
import { Argument } from '../typeSystem/arguments.js'
import type { AnyTypeClass, IValueSource, IValueWithType, OptionalityOf, RemapValueSourceTypeWithOptionalType, SourceOf, TypeClass, ValueSource, ValueTypeOf } from '../typeSystem/base.js'
import type { AnyNullableType } from '../typeSystem/nullable.js'
import { type AlwaysIfValueSource, type IfValueSource, BooleanConditionType, BooleanType } from '../typeSystem/logical.js'
import type { FragmentExpression } from '../typeSystem/fragments.js'
import { LocalDateTimeType, LocalTimeType, LocalDateType } from '../typeSystem/localDates.js'
import type { TemporalDurationLike, TemporalDurationLikeOfQuery } from '../values/temporal/temporal.js'
import { PlainDateTimeType, PlainDateType, PlainTimeType } from '../typeSystem/plainDates.js'
import { InstantType, __instantFromEpoch } from '../typeSystem/instants.js'
import { durationIsoText, durationOfArgument, isDurationValue } from '../values/temporal/durationValues.js'
import { DurationType, __durationArgument } from '../typeSystem/durations.js'
import { durationFieldNames } from '../nodes/durationOfFields.js'
import type { BigintType } from '../typeSystem/bigint.js'
import type { StringDecimalType } from '../typeSystem/decimals.js'
import type { StringType } from '../typeSystem/strings.js'
import { __dataTypeClassFrom } from '../typeSystem/dataTypeClasses.js'
// Registers the data types of the library (the only module with side effects)
import '../typeSystem/registerDataTypes.js'
import { __adaptedTypeClassOf, __keptClassOf } from '../nodes/adaptedTypeClass.js'
import { NextTypeAdapter } from '../sqlBuilders/TypeAdapterContextImpl.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { TransactionState } from './transactionState.js'
import { bigintFromDB, booleanFromDB, doubleFromDB, durationFromDB, enumValueReceived, exactDecimalFromDB, instantFromDB, intFromDB, localDateFromDB, localDateTimeFromDB, localTimeFromDB, plainDateFromDB, plainDateTimeFromDB, plainTimeFromDB, plainYearMonthOrMonthDayFromDB, scaledBigIntFromDB, scaleOfScaledBigInt, stringFromDB, zonedDateTimeFromDB } from './valuesFromDB.js'
import { bigintToDB, booleanToDB, dnumDecimalToDB, doubleToDB, enumToDB, exactDecimalToDB, instantToDB, intToDB, localDateTimeToDB, localDateToDB, localTimeToDB, plainDateTimeToDB, plainDateToDB, plainTimeToDB, plainYearMonthOrMonthDayToDB, scaledBigIntToDB, stringToDB, zonedDateTimeToDB } from './valuesToDB.js'

export abstract class AbstractConnection<DB extends NDB> implements IConnection<DB> {
    declare [connection]: DB

    protected __sqlBuilder: SqlBuilder
    /**
     * Whether an empty string is a value. By default (`false`) it is treated as no value: a `''` sent goes as null, a
     * `''` read is no value, and the methods ending in `IfValue` leave out their condition or column for it. Oracle
     * stores null for `''` whatever this property says
     */
    protected allowEmptyString: boolean = false
    /** Whether the database keeps a duration in an interval of its own (PostgreSQL, Oracle) */
    protected hasNativeDurations(): boolean {
        return false
    }
    /**
     * Whether a duration is kept in an interval of the database: on PostgreSQL and Oracle, unless the SQL data type of
     * its column is a text. Otherwise it is kept as its ISO 8601 text, the text of Temporal
     */
    protected isDurationKeptAsInterval(sqlDataType: SqlDataType | undefined): boolean {
        return this.hasNativeDurations() && sqlDataType?.family !== 'character string'
    }
    /**
     * The collation of the insensitive operations (`equalsInsensitive`, `containsInsensitive`, the `insensitive` order,
     * ...). Unset (the default), they compare with `lower(...)` on both sides (on PostgreSQL, the ones of `like`, as
     * `containsInsensitive`, with `ilike`); a name adds `collate <name>`, which can also ignore accents; `''` writes the
     * bare operation, for a column or a database that already ignores case
     */
    protected insensitiveCollation?: string | undefined
    /**
     * Minimum database version the generated SQL must support, encoded as a single
     * integer that packs `major.minor.patch` using three digits for each part
     * (zero-padded on the left): `major * 1_000_000 + minor * 1_000 + patch`. The
     * numeric separator underscore is recommended for readability — e.g.
     * `10_005_000` for MariaDB 10.5, `3_029_000` for SQLite 3.29, `8_000_019` for
     * MySQL 8.0.19. Patch precision matters because some engines (notably MySQL
     * before 8.0.34) added new dialect features in patch releases.
     *
     * The default `Number.POSITIVE_INFINITY` means "latest" — every supported
     * dialect feature is emitted. Lower values progressively turn off features
     * introduced after that version. Each database-specific connection documents
     * the breakpoints it recognises; you may still set any version number you
     * like (your real database version), even one we don't recognise as a
     * breakpoint — it simply behaves the same as the nearest recognised lower
     * breakpoint.
     */
    protected compatibilityVersion: number = Number.POSITIVE_INFINITY

    /**
     * The SQL data type of a type of the database of this connection, as its catalogue writes it, aliases accepted, with
     * that name as its native one: for `withSqlDataType`, or a program that reads the catalogue. A name the connection
     * doesn't know gives a user-defined type
     */
    sqlDataTypeFrom(nativeName: string): SqlDataType {
        return { family: 'user-defined', name: nativeName.trim() }
    }
    /**
     * The type of the database of this connection for a SQL data type: its native name of this database when it has
     * one, otherwise from its family and its properties, for the version and the strategies of the connection;
     * undefined when the database can't hold it (never another type). Built once for each class of connection and kept
     * in the SQL data type: override `buildNativeSqlDataTypeOf` to change it
     */
    nativeSqlDataTypeOf(sqlDataType: SqlDataType): string | undefined {
        const connectionClassId = connectionClassIdOf(this)
        const kept = keptNativeSqlDataType(sqlDataType, connectionClassId)
        if (kept !== undefined) {
            return kept === null ? undefined : kept
        }
        const native = this.buildNativeSqlDataTypeOf(sqlDataType)
        keepNativeSqlDataType(sqlDataType, connectionClassId, native)
        return native
    }
    /** Builds what nativeSqlDataTypeOf gives (see it); called once for each SQL data type and class of connection */
    protected buildNativeSqlDataTypeOf(_sqlDataType: SqlDataType): string | undefined {
        return undefined
    }
    /**
     * The zone of the database, an IANA name like `'Europe/Madrid'`: the zone of its data, in which it gives its current
     * date and time. A localDateTime or a localTime stored without zone is a wall clock of this zone, and the session of
     * the connection must be in it. `'UTC'` by default. Another zone is supported on PostgreSQL and Oracle, where the
     * database completes the zone of those values with its session; MariaDB, MySQL, SQL Server and SQLite reject it.
     */
    protected databaseTimeZone: string = 'UTC'
    /**
     * With a databaseTimeZone other than UTC, the date a time of the day (a localTime) is converted between the zone of
     * the database and UTC with, which gives it the offset of that date: a date `'YYYY-MM-DD'` (`'1972-01-01'` by
     * default) or `'today'`, the current date of the database. The Date read keeps that date
     */
    protected dateToConvertTimesBetweenZones: string = '1972-01-01'
    /**
     * The day of the date a month of a year (plainYearMonth) is stored in: 1 to 28, a day every month has. 1 by
     * default, the one of Temporal. A date read is accepted on any day
     */
    protected dayOfStoredYearMonths: number = 1
    /**
     * The year of the date a day of a month (plainMonthDay) is stored in: a leap year, that has February 29. 1972 by
     * default, the one of Temporal. A date read is accepted in any year
     */
    protected yearOfStoredMonthDays: number = 1972
    /** Whether the databaseTimeZone isn't UTC */
    protected isDatabaseOutsideUtc(): boolean {
        return this.__sqlBuilder._isDatabaseOutsideUtc()
    }
    /** The query runner the connection was created with: the one that sends every query of the connection to the database */
    readonly queryRunner: QueryRunner
    /**
     * The conversions of the connection, without any type adapter: its `transformValueToDB`, `transformValueFromDB`,
     * `transformPlaceholder` and `transformProjection`
     */
    readonly defaultTypeAdapter: DefaultTypeAdapter

    /** A connection that sends its queries through the query runner given, written by the SQL builder given */
    constructor(queryRunner: QueryRunner, sqlBuilder: SqlBuilder) {
        this.defaultTypeAdapter = this as any
        sqlBuilder._defaultTypeAdapter = this.defaultTypeAdapter
        sqlBuilder._nextTypeAdapter = new NextTypeAdapter(this.defaultTypeAdapter)
        this.__sqlBuilder = sqlBuilder
        this.queryRunner = queryRunner
        sqlBuilder._queryRunner = queryRunner
        sqlBuilder._connectionConfiguration = this as any
        sqlBuilder._connectionClassId = connectionClassIdOf(this)
        // An override of these can depend on the instance: see src/sqlBuilders/README.md, "The escaped names, kept"
        sqlBuilder._keepsEscapedNames = this.escape === AbstractConnection.prototype.escape
            && this.isReservedKeyword === AbstractConnection.prototype.isReservedKeyword
            && this.forceAsIdentifier === AbstractConnection.prototype.forceAsIdentifier
        this.__transaction = new TransactionState(this, queryRunner, sqlBuilder)
    }

    private readonly __transaction: TransactionState

    /**
     * Runs the function just before the commit of the transaction that is running, inside it: its queries are committed
     * with the rest, and when it fails the transaction is rolled back and the commit rejects with its error. The
     * functions run in the order they were registered. It throws when there is no transaction open
     * (`NOT_IN_TRANSACTION`), and inside a function of `executeBeforeNextCommit`, `executeAfterNextCommit` or
     * `executeAfterNextRollback` (`NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED`)
     */
    executeBeforeNextCommit(fn: ()=> void): void
    /**
     * Runs the function just before the commit of the transaction that is running, inside it: its queries are committed
     * with the rest, and when it fails the transaction is rolled back and the commit rejects with its error. The
     * functions run in the order they were registered. It throws when there is no transaction open
     * (`NOT_IN_TRANSACTION`), and inside a function of `executeBeforeNextCommit`, `executeAfterNextCommit` or
     * `executeAfterNextRollback` (`NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED`)
     */
    executeBeforeNextCommit(fn: ()=> Promise<void>): void
    executeBeforeNextCommit(fn: ()=> void | Promise<void>): void {
        this.__transaction.executeBeforeNextCommit(fn)
    }

    /**
     * Runs the function after the commit of the transaction that is running, outside any transaction: the changes are
     * already saved, so when it fails nothing is undone, the next functions still run, and the commit (or
     * `transaction`) rejects with its error. The functions run in the order they were registered. It throws when there
     * is no transaction open (`NOT_IN_TRANSACTION`), and inside a function of `executeAfterNextCommit` or
     * `executeAfterNextRollback` (`NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED`)
     */
    executeAfterNextCommit(fn: ()=> void): void
    /**
     * Runs the function after the commit of the transaction that is running, outside any transaction: the changes are
     * already saved, so when it fails nothing is undone, the next functions still run, and the commit (or
     * `transaction`) rejects with its error. The functions run in the order they were registered. It throws when there
     * is no transaction open (`NOT_IN_TRANSACTION`), and inside a function of `executeAfterNextCommit` or
     * `executeAfterNextRollback` (`NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED`)
     */
    executeAfterNextCommit(fn: ()=> Promise<void>): void
    executeAfterNextCommit(fn: ()=> void | Promise<void>): void {
        this.__transaction.executeAfterNextCommit(fn)
    }

    /**
     * Runs the function after the rollback of the transaction that is running, outside any transaction: to undo what
     * the database can't, like a file uploaded during the transaction. When it fails, the next functions still run, and
     * its error is attached to the one that caused the rollback. It throws when there is no transaction open
     * (`NOT_IN_TRANSACTION`), and inside a function of `executeAfterNextRollback`
     * (`NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED`)
     */
    executeAfterNextRollback(fn: ()=> void): void
    /**
     * Runs the function after the rollback of the transaction that is running, outside any transaction: to undo what
     * the database can't, like a file uploaded during the transaction. When it fails, the next functions still run, and
     * its error is attached to the one that caused the rollback. It throws when there is no transaction open
     * (`NOT_IN_TRANSACTION`), and inside a function of `executeAfterNextRollback`
     * (`NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED`)
     */
    executeAfterNextRollback(fn: ()=> Promise<void>): void
    executeAfterNextRollback(fn: ()=> void | Promise<void>): void {
        this.__transaction.executeAfterNextRollback(fn)
    }

    /**
     * A map that belongs to the transaction that is running, to share values between the code that runs in it: it
     * starts empty when the transaction begins and is discarded when it ends. It throws when there is no transaction
     * open (`NOT_IN_TRANSACTION`)
     */
    getTransactionMetadata(): Map<unknown, unknown> {
        return this.__transaction.getTransactionMetadata()
    }

    /**
     * Runs the function in a transaction: it begins the transaction, commits it when the function finishes and resolves
     * with the value the function returned; when the function or the commit fails, it rolls the transaction back and
     * rejects with the error. Await every query inside the function. The isolation level is one made by
     * `isolationLevel` of this connection. While another transaction is open it rejects
     * (`NESTED_TRANSACTION_NOT_SUPPORTED`), unless the query runner allows nested transactions
     */
    transaction<T>(fn: () => T | Promise<T>, isolationLevel?: TransactionIsolationLevel<DB>): Promise<T> {
        return this.__transaction.transaction(new QueryExecutionSource('Transaction executed at'), fn, isolationLevel)
    }

    /**
     * Begins a transaction, which `commit()` or `rollback()` ends: nothing rolls it back for you. The isolation level
     * is one made by `isolationLevel` of this connection. It rejects while another transaction is open
     * (`NESTED_TRANSACTION_NOT_SUPPORTED`, unless the query runner allows nested transactions), and with a query runner
     * that only manages a transaction with `transaction(fn)` (`LOW_LEVEL_TRANSACTION_NOT_SUPPORTED`)
     */
    beginTransaction(isolationLevel?: TransactionIsolationLevel<DB>): Promise<void> {
        return this.__transaction.beginTransaction(new QueryExecutionSource('Query executed at'), isolationLevel)
    }
    /**
     * Commits the open transaction: the functions of `executeBeforeNextCommit` run first (when one fails, the
     * transaction is rolled back and the commit rejects with its error), and the ones of `executeAfterNextCommit`
     * after. A commit that fails leaves the transaction open. It rejects when there is no transaction open
     * (`NOT_IN_TRANSACTION`)
     */
    commit(): Promise<void> {
        return this.__transaction.commit(new QueryExecutionSource('Query executed at'))
    }
    /**
     * Rolls back the open transaction, and then runs the functions of `executeAfterNextRollback`. It rejects when there
     * is no transaction open (`NOT_IN_TRANSACTION`)
     */
    rollback(): Promise<void> {
        return this.__transaction.rollback(new QueryExecutionSource('Query executed at'))
    }
    /** Whether a transaction is open in this connection, as its query runner says */
    isTransactionActive(): boolean {
        return this.queryRunner.isTransactionActive()
    }

    /** Starts an insert into the table. Each method of the query returns a new query */
    insertInto<T extends ITable<any>>(table: T & SameDB<DB>): InsertExpression<T, NoTableOrViewRequired<DB> | T> {
        return new InsertQueryBuilderOf(new InsertData(this.__sqlBuilder, table)) as any
    }
    /**
     * Starts an update of the table. It needs a `where`: without one it doesn't compile, and a `where` that ends up
     * empty (its conditions had no value) rejects when executed (`MISSING_WHERE`); `updateAllowingNoWhere` changes
     * every row. Each method of the query returns a new query
     */
    update<T extends ITable<any>>(table: T & SameDB<DB>): UpdateExpression<T, NoTableOrViewRequired<DB> | T, undefined, 'where required', 'no sets', 'no from or join'> {
        return new UpdateQueryBuilderOf(new UpdateData(this.__sqlBuilder, table, false)) as any
    }
    /**
     * Starts an update of the table that may have no `where`: without one, it changes every row. Each method of the
     * query returns a new query
     */
    updateAllowingNoWhere<T extends ITable<any>>(table: T & SameDB<DB>): UpdateExpression<T, NoTableOrViewRequired<DB> | T, undefined, 'where optional', 'no sets', 'no from or join'> {
        return new UpdateQueryBuilderOf(new UpdateData(this.__sqlBuilder, table, true)) as any
    }
    /**
     * Starts a delete from the table. It needs a `where`: without one it doesn't compile, and a `where` that ends up
     * empty (its conditions had no value) rejects when executed (`MISSING_WHERE`); `deleteAllowingNoWhereFrom` deletes
     * every row. Each method of the query returns a new query
     */
    deleteFrom<T extends ITable<any>>(table: T & SameDB<DB>): DeleteExpression<T, NoTableOrViewRequired<DB> | T, 'where required', 'no using or join'> {
        return new DeleteQueryBuilderOf(new DeleteData(this.__sqlBuilder, table, false)) as any
    }
    /**
     * Starts a delete from the table that may have no `where`: without one, it deletes every row. Each method of the
     * query returns a new query
     */
    deleteAllowingNoWhereFrom<T extends ITable<any>>(table: T & SameDB<DB>): DeleteExpression<T, NoTableOrViewRequired<DB> | T, 'where optional', 'no using or join'> {
        return new DeleteQueryBuilderOf(new DeleteData(this.__sqlBuilder, table, true)) as any
    }
    /** Starts a select from the table or view; the joins add more. Each method of the query returns a new query */
    selectFrom<T extends ITableOrView<any>>(table: T & SameDB<DB>): SelectExpression<T, NoTableOrViewRequired<DB>, never, undefined, undefined> {
        return new SelectQueryBuilderOf(new PlainSelectData(this.__sqlBuilder, [table], false)) as any // cast to any to improve typescript performace
    }
    /**
     * Starts a `select distinct` from the table or view: the rows of the result without duplicates. Each method of the
     * query returns a new query
     */
    selectDistinctFrom<T extends ITableOrView<any>>(table: T & SameDB<DB>): SelectExpression<T, NoTableOrViewRequired<DB>, 'distinct', undefined, undefined> {
        return new SelectQueryBuilderOf(new PlainSelectData(this.__sqlBuilder, [table], true)) as any // cast to any to improve typescript performace
    }
    /**
     * Starts a select without a table, of values that need none, like `currentDate()`. Each method of the query returns
     * a new query
     */
    selectFromNoTable(): SelectExpressionFromNoTable<NoTableOrViewRequired<DB>> {
        return new SelectQueryBuilderOf(new PlainSelectData(this.__sqlBuilder, [], false)) as any // cast to any to improve typescript performace
    }
    /**
     * Starts a select used inside another query that refers to the tables or views of the outer query given (up to
     * five; also a table prepared with `forUseInLeftJoin`, or a CTE): they don't go to its `from`, which `from` writes.
     * It compiles only inside a query that has those tables, and it can't be executed on its own
     */
    subSelectUsing<T extends ITableOrView<any> | ForUseInLeftJoin<any>>(table: T & SameDB<DB>): SubSelectExpression<T | NoTableOrViewRequired<DB>, never>
    /**
     * Starts a select used inside another query that refers to the tables or views of the outer query given (up to
     * five; also a table prepared with `forUseInLeftJoin`, or a CTE): they don't go to its `from`, which `from` writes.
     * It compiles only inside a query that has those tables, and it can't be executed on its own
     */
    subSelectUsing<T1 extends ITableOrView<any> | ForUseInLeftJoin<any>, T2 extends ITableOrView<any> | ForUseInLeftJoin<any>>(table1: T1 & SameDB<DB>, table2: T2 & SameDB<DB>): SubSelectExpression<T1 | T2 | NoTableOrViewRequired<DB>, never>
    /**
     * Starts a select used inside another query that refers to the tables or views of the outer query given (up to
     * five; also a table prepared with `forUseInLeftJoin`, or a CTE): they don't go to its `from`, which `from` writes.
     * It compiles only inside a query that has those tables, and it can't be executed on its own
     */
    subSelectUsing<T1 extends ITableOrView<any> | ForUseInLeftJoin<any>, T2 extends ITableOrView<any> | ForUseInLeftJoin<any>, T3 extends ITableOrView<any> | ForUseInLeftJoin<any>>(table1: T1 & SameDB<DB>, table2: T2 & SameDB<DB>, table3: T3 & SameDB<DB>): SubSelectExpression<T1 | T2 | T3 | NoTableOrViewRequired<DB>, never>
    /**
     * Starts a select used inside another query that refers to the tables or views of the outer query given (up to
     * five; also a table prepared with `forUseInLeftJoin`, or a CTE): they don't go to its `from`, which `from` writes.
     * It compiles only inside a query that has those tables, and it can't be executed on its own
     */
    subSelectUsing<T1 extends ITableOrView<any> | ForUseInLeftJoin<any>, T2 extends ITableOrView<any> | ForUseInLeftJoin<any>, T3 extends ITableOrView<any> | ForUseInLeftJoin<any>, T4 extends ITableOrView<any> | ForUseInLeftJoin<any>>(table1: T1 & SameDB<DB>, table2: T2 & SameDB<DB>, table3: T3 & SameDB<DB>, table4: T4 & SameDB<DB>): SubSelectExpression<T1 | T2 | T3 | T4 | NoTableOrViewRequired<DB>, never>
    /**
     * Starts a select used inside another query that refers to the tables or views of the outer query given (up to
     * five; also a table prepared with `forUseInLeftJoin`, or a CTE): they don't go to its `from`, which `from` writes.
     * It compiles only inside a query that has those tables, and it can't be executed on its own
     */
    subSelectUsing<T1 extends ITableOrView<any> | ForUseInLeftJoin<any>, T2 extends ITableOrView<any> | ForUseInLeftJoin<any>, T3 extends ITableOrView<any> | ForUseInLeftJoin<any>, T4 extends ITableOrView<any> | ForUseInLeftJoin<any>, T5 extends ITableOrView<any> | ForUseInLeftJoin<any>>(table1: T1 & SameDB<DB>, table2: T2 & SameDB<DB>, table3: T3 & SameDB<DB>, table4: T4 & SameDB<DB>, table5: T5 & SameDB<DB>): SubSelectExpression<T1 | T2 | T3 | T4 | T5 | NoTableOrViewRequired<DB>, never>
    subSelectUsing(...tables: any[]): SubSelectExpression<any, never> {
        const data = new PlainSelectData(this.__sqlBuilder, [], false)
        data.__subSelectUsing = tables
        return new SelectQueryBuilderOf(data) as any // cast to any to improve typescript performace
    }
    /**
     * As `subSelectUsing`, with `select distinct`: a select used inside another query that refers to the tables or
     * views of the outer query given (up to five), without duplicated rows
     */
    subSelectDistinctUsing<T extends ITableOrView<any> | ForUseInLeftJoin<any>>(table: T & SameDB<DB>): SubSelectExpression<T | NoTableOrViewRequired<DB>, 'distinct'>
    /**
     * As `subSelectUsing`, with `select distinct`: a select used inside another query that refers to the tables or
     * views of the outer query given (up to five), without duplicated rows
     */
    subSelectDistinctUsing<T1 extends ITableOrView<any> | ForUseInLeftJoin<any>, T2 extends ITableOrView<any> | ForUseInLeftJoin<any>>(table1: T1 & SameDB<DB>, table2: T2 & SameDB<DB>): SubSelectExpression<T1 | T2 | NoTableOrViewRequired<DB>, 'distinct'>
    /**
     * As `subSelectUsing`, with `select distinct`: a select used inside another query that refers to the tables or
     * views of the outer query given (up to five), without duplicated rows
     */
    subSelectDistinctUsing<T1 extends ITableOrView<any> | ForUseInLeftJoin<any>, T2 extends ITableOrView<any> | ForUseInLeftJoin<any>, T3 extends ITableOrView<any> | ForUseInLeftJoin<any>>(table1: T1 & SameDB<DB>, table2: T2 & SameDB<DB>, table3: T3 & SameDB<DB>): SubSelectExpression<T1 | T2 | T3 | NoTableOrViewRequired<DB>, 'distinct'>
    /**
     * As `subSelectUsing`, with `select distinct`: a select used inside another query that refers to the tables or
     * views of the outer query given (up to five), without duplicated rows
     */
    subSelectDistinctUsing<T1 extends ITableOrView<any> | ForUseInLeftJoin<any>, T2 extends ITableOrView<any> | ForUseInLeftJoin<any>, T3 extends ITableOrView<any> | ForUseInLeftJoin<any>, T4 extends ITableOrView<any> | ForUseInLeftJoin<any>>(table1: T1 & SameDB<DB>, table2: T2 & SameDB<DB>, table3: T3 & SameDB<DB>, table4: T4 & SameDB<DB>): SubSelectExpression<T1 | T2 | T3 | T4 | NoTableOrViewRequired<DB>, 'distinct'>
    /**
     * As `subSelectUsing`, with `select distinct`: a select used inside another query that refers to the tables or
     * views of the outer query given (up to five), without duplicated rows
     */
    subSelectDistinctUsing<T1 extends ITableOrView<any> | ForUseInLeftJoin<any>, T2 extends ITableOrView<any> | ForUseInLeftJoin<any>, T3 extends ITableOrView<any> | ForUseInLeftJoin<any>, T4 extends ITableOrView<any> | ForUseInLeftJoin<any>, T5 extends ITableOrView<any> | ForUseInLeftJoin<any>>(table1: T1 & SameDB<DB>, table2: T2 & SameDB<DB>, table3: T3 & SameDB<DB>, table4: T4 & SameDB<DB>, table5: T5 & SameDB<DB>): SubSelectExpression<T1 | T2 | T3 | T4 | T5 | NoTableOrViewRequired<DB>, 'distinct'>
    subSelectDistinctUsing(...tables: any[]): SubSelectExpression<any, 'distinct'> {
        const data = new PlainSelectData(this.__sqlBuilder, [], true)
        data.__subSelectUsing = tables
        return new SelectQueryBuilderOf(data) as any // cast to any to improve typescript performace
    }

    // `default`: see README.md, "The members only some databases offer"

    /** The number π, a double */
    pi(): ValueSource<NNoTableOrViewRequired<DB>, DoubleType, 'required'>
    pi(): any {
        return __newSqlOperationStatic0ValueSource('_pi', DoubleType, 'required')
    }
    /** A random double from 0 to 1, 1 excluded */
    random(): ValueSource<NNoTableOrViewRequired<DB>, DoubleType, 'required'>
    random(): any {
        return __newSqlOperationStatic0ValueSource('_random', DoubleType, 'required')
    }
    /**
     * The date of today in the database, a localDate. On SQLite, with a strategy of dates that isn't `localdate`, the
     * day in UTC unless `sqliteRunsInApplicationTimeZone`
     */
    currentDate(): ValueSource<NNoTableOrViewRequired<DB>, LocalDateType, 'required'>
    currentDate(): any {
        return __newSqlOperationStatic0ValueSource('_currentDate', LocalDateType, 'required')
    }
    /** The time of the day now in the database, a localTime */
    currentTime(): ValueSource<NNoTableOrViewRequired<DB>, LocalTimeType, 'required'>
    currentTime(): any {
        return __newSqlOperationStatic0ValueSource('_currentTime', LocalTimeType, 'required')
    }
    /** The date and time of now in the database, a localDateTime: the same as `currentTimestamp()` */
    currentDateTime(): ValueSource<NNoTableOrViewRequired<DB>, LocalDateTimeType, 'required'>
    currentDateTime(): any {
        return __newSqlOperationStatic0ValueSource('_currentTimestamp', LocalDateTimeType, 'required')
    }
    /** The date and time of now in the database, a localDateTime: the same as `currentDateTime()` */
    currentTimestamp(): ValueSource<NNoTableOrViewRequired<DB>, LocalDateTimeType, 'required'>
    currentTimestamp(): any {
        return __newSqlOperationStatic0ValueSource('_currentTimestamp', LocalDateTimeType, 'required')
    }
    /** The date of today in the database, as a Temporal.PlainDate: what `currentDate()` gives, as a plainDate */
    currentPlainDate(): ValueSource<NNoTableOrViewRequired<DB>, PlainDateType, 'required'>
    currentPlainDate(): any {
        return __newSqlOperationStatic0ValueSource('_currentDate', PlainDateType, 'required')
    }
    /** The time of now in the database, as a Temporal.PlainTime: what `currentTime()` gives, as a plainTime */
    currentPlainTime(): ValueSource<NNoTableOrViewRequired<DB>, PlainTimeType, 'required'>
    currentPlainTime(): any {
        return __newSqlOperationStatic0ValueSource('_currentTime', PlainTimeType, 'required')
    }
    /**
     * The date and time of now in the database, as a Temporal.PlainDateTime: what `currentDateTime()` gives, as a
     * plainDateTime, in the zone of the database
     */
    currentPlainDateTime(): ValueSource<NNoTableOrViewRequired<DB>, PlainDateTimeType, 'required'>
    currentPlainDateTime(): any {
        return __newSqlOperationStatic0ValueSource('_currentPlainDateTime', PlainDateTimeType, 'required')
    }
    /**
     * The instant of now in the database, as a Temporal.Instant: Temporal's `Temporal.Now.instant()`, with the digits of
     * the fraction of a second the database gives
     */
    currentInstant(): ValueSource<NNoTableOrViewRequired<DB>, InstantType, 'required'>
    currentInstant(): any {
        return __newSqlOperationStatic0ValueSource('_currentInstant', InstantType, 'required')
    }
    /** The duration of the fields given, as Temporal's `Temporal.Duration.from`: integers with one sign, sent as a value */
    duration(fields: TemporalDurationLike): ValueSource<NNoTableOrViewRequired<DB>, DurationType, 'required'>
    /**
     * The duration of the fields given, as Temporal's `Temporal.Duration.from`, where a field is an integer or an int of
     * the query, like a column (`{ days: tInvoice.graceDays }`): the database writes it as it keeps a duration (its ISO
     * 8601 text, as Temporal's toString, or its interval), and the query fails, as Temporal throws, for a row where the
     * fields have different signs. It has the sources of its fields, and is optional when one of them is
     */
    duration<SOURCE2 extends NSource, OPTIONAL_TYPE2 extends OptionalType>(fields: TemporalDurationLikeOfQuery<IntOfQuery<SOURCE2, OPTIONAL_TYPE2>>): ValueSource<NNoTableOrViewRequired<DB> | SOURCE2, DurationType, CombinedOptionalityOfUnion<OPTIONAL_TYPE2>>
    duration(fields: unknown): any {
        const argument = __durationArgument(fields, durationFieldNames)
        if (isValueSource(argument)) {
            return argument
        }
        const value = durationOfArgument(fields, 'duration')
        if (!value) {
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: fields, typeName: 'duration' }, 'Invalid fields of a duration: ' + JSON.stringify(fields))
        }
        return this.const(value, 'duration')
    }
    /**
     * The instant of the milliseconds since 1970-01-01T00:00Z given, as Temporal's `Temporal.Instant.fromEpochMilliseconds`:
     * a number is the Temporal.Instant sent as a value
     */
    instantFromEpochMilliseconds(epochMilliseconds: number): ValueSource<NNoTableOrViewRequired<DB>, InstantType, 'required'>
    /**
     * The instant of the milliseconds since 1970-01-01T00:00Z of an int or a bigint, as Temporal's
     * `Temporal.Instant.fromEpochMilliseconds`, computed by the database
     */
    instantFromEpochMilliseconds<VALUE extends IValueWithType<'type:int:number:'> | IValueWithType<'type:bigint:'>>(epochMilliseconds: VALUE): ValueSource<SourceOf<VALUE>, InstantType, OptionalityOf<VALUE>>
    instantFromEpochMilliseconds(epochMilliseconds: unknown): any {
        return __instantFromEpoch(epochMilliseconds, '_instantFromEpochMilliseconds')
    }
    /**
     * The instant of the nanoseconds since 1970-01-01T00:00Z given, as Temporal's `Temporal.Instant.fromEpochNanoseconds`:
     * a bigint is the Temporal.Instant sent as a value
     */
    instantFromEpochNanoseconds(epochNanoseconds: bigint): ValueSource<NNoTableOrViewRequired<DB>, InstantType, 'required'>
    /**
     * The instant of the nanoseconds since 1970-01-01T00:00Z of a bigint or an int, as Temporal's
     * `Temporal.Instant.fromEpochNanoseconds`, computed by the database with the digits it keeps
     */
    instantFromEpochNanoseconds<VALUE extends IValueWithType<'type:bigint:'> | IValueWithType<'type:int:number:'>>(epochNanoseconds: VALUE): ValueSource<SourceOf<VALUE>, InstantType, OptionalityOf<VALUE>>
    instantFromEpochNanoseconds(epochNanoseconds: unknown): any {
        return __instantFromEpoch(epochNanoseconds, '_instantFromEpochNanoseconds')
    }

    /**
     * A value given from JavaScript, sent as a parameter, of the data type given (by its name or its class), converted
     * by the type adapter given. It can't be null or undefined: `optionalConst` takes them
     */
    const<TYPE extends DataTypeName>(value: DataTypeValueOfName<TYPE>, type: TYPE, adapter?: TypeAdapter): DataTypeValueSourceOfName<TYPE, NNoTableOrViewRequired<DB>, 'required'>
    /**
     * A value given from JavaScript, sent as a parameter, of the data type given (by its name or its class), converted
     * by the type adapter given. It can't be null or undefined: `optionalConst` takes them
     */
    const<TYPE extends AnyNullableType>(value: ValueTypeOf<TYPE>, type: TypeClass<TYPE>, adapter?: TypeAdapter): ValueSource<NNoTableOrViewRequired<DB>, TYPE, 'required'>
    const(value: any, type: string | AnyTypeClass, adapter?: TypeAdapter): any { // Returns any to avoid: Type instantiation is excessively deep and possibly infinite.ts(2589)
        return __newSqlOperationConstValueSource(value, __adaptedTypeClassOf(__dataTypeClassFrom(type), adapter), 'required')
    }

    /**
     * As `const`, a value given from JavaScript that can be null or undefined, sent as a parameter (null for both): the
     * value source is optional
     */
    optionalConst<TYPE extends DataTypeName>(value: DataTypeValueOfName<TYPE> | null | undefined, type: TYPE, adapter?: TypeAdapter): DataTypeValueSourceOfName<TYPE, NNoTableOrViewRequired<DB>, 'optional'>
    /**
     * As `const`, a value given from JavaScript that can be null or undefined, sent as a parameter (null for both): the
     * value source is optional
     */
    optionalConst<TYPE extends AnyNullableType>(value: ValueTypeOf<TYPE> | null | undefined, type: TypeClass<TYPE>, adapter?: TypeAdapter): ValueSource<NNoTableOrViewRequired<DB>, TYPE, 'optional'>
    optionalConst(value: any, type: string | AnyTypeClass, adapter?: TypeAdapter): any { // Returns any to avoid: Type instantiation is excessively deep and possibly infinite.ts(2589)
        return __newSqlOperationConstValueSource(value, __adaptedTypeClassOf(__dataTypeClassFrom(type), adapter), 'optional')
    }

    /** The boolean `true` */
    true(): ValueSource<NNoTableOrViewRequired<DB>, BooleanType, 'required'> {
        return __createStaticBoolean('_true')
    }
    /** The boolean `false` */
    false(): ValueSource<NNoTableOrViewRequired<DB>, BooleanType, 'required'> {
        return __createStaticBoolean('_false')
    }
    /**
     * Whether the select returns at least one row (`exists`): its columns don't matter. Usually a select started with
     * `subSelectUsing`, which refers to the row of the outer query
     */
    exists<SELECT extends IExecutableSelectQuery<any, any, any> & SameDB<DB>>(select: SELECT & SelectGroupByCheck<SELECT>): ValueSource<SELECT[typeof source], BooleanType, 'required'> {
        // `EXISTS(...)` / `NOT EXISTS(...)` are already SQL predicates in
        // every dialect — they don't need the boolean-to-int wrapping that
        // Oracle/SQL Server otherwise apply to boolean value sources
        // (e.g. `(exists(...) = 1)`, which SQL Server rejects as a syntax
        // error). Marking the result as a condition-only boolean keeps the
        // wrap from kicking in inside `where`/`and`/`or`.
        return __newSqlOperationStatic1ValueSource('_exists', select, BooleanConditionType, 'required')
    }
    /**
     * Whether the select returns no row (`not exists`): its columns don't matter. Usually a select started with
     * `subSelectUsing`, which refers to the row of the outer query
     */
    notExists<SELECT extends IExecutableSelectQuery<any, any, any> & SameDB<DB>>(select: SELECT & SelectGroupByCheck<SELECT>): ValueSource<SELECT[typeof source], BooleanType, 'required'> {
        return __newSqlOperationStatic1ValueSource('_notExists', select, BooleanConditionType, 'required')
    }

    /**
     * Calls the stored procedure with the parameters given, value sources like `this.const(...)`, and resolves with
     * nothing; any failure rejects the promise. A name that is a reserved word is written as it is. SQLite has no
     * stored procedures: the database rejects the statement
     */
    protected executeProcedure(procedureName: string, params: readonly ValueSourceOf<NNoTableOrViewRequired<DB>>[]): Promise<void> {
        const source = new QueryExecutionSource('Query executed at')
        let query: string | undefined
        try {
            const queryParams: any[] = []
            query = this.__sqlBuilder._buildCallProcedure(new SqlBuildContext(queryParams), procedureName, params)
            const executionParams = __setQueryMetadata(source, queryParams, this.__sqlBuilder, [])
            return this.__sqlBuilder._queryRunner.executeQuery('executeProcedure', query, executionParams).catch((e) => {
                throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
            })
        } catch (e) {
            return rejectedExecution(this.__sqlBuilder._queryRunner, source, e, query)
        }
    }

    /**
     * Calls the function of the database with the parameters given, value sources like `this.const(...)`, in a select
     * of its own, and resolves with its result, read as a value of the data type given. With `'required'` a null result
     * rejects (`MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE`); with `'optional'` it resolves with null. A name that is a
     * reserved word is written as it is. On SQLite the function exists only when it is registered in the driver
     */
    protected executeFunction<TYPE extends DataTypeName>(functionName: string, params: readonly ValueSourceOf<NNoTableOrViewRequired<DB>>[], returnType: TYPE, required: 'required', adapter?: TypeAdapter): Promise<DataTypeValueOfName<TYPE>>
    /**
     * Calls the function of the database with the parameters given, value sources like `this.const(...)`, in a select
     * of its own, and resolves with its result, read as a value of the data type given. With `'required'` a null result
     * rejects (`MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE`); with `'optional'` it resolves with null. A name that is a
     * reserved word is written as it is. On SQLite the function exists only when it is registered in the driver
     */
    protected executeFunction<TYPE extends AnyNullableType>(functionName: string, params: readonly ValueSourceOf<NNoTableOrViewRequired<DB>>[], returnType: TypeClass<TYPE>, required: 'required', adapter?: TypeAdapter): Promise<ValueTypeOf<TYPE>>
    /**
     * Calls the function of the database with the parameters given, value sources like `this.const(...)`, in a select
     * of its own, and resolves with its result, read as a value of the data type given. With `'required'` a null result
     * rejects (`MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE`); with `'optional'` it resolves with null. A name that is a
     * reserved word is written as it is. On SQLite the function exists only when it is registered in the driver
     */
    protected executeFunction<TYPE extends DataTypeName>(functionName: string, params: readonly ValueSourceOf<NNoTableOrViewRequired<DB>>[], returnType: TYPE, required: 'optional', adapter?: TypeAdapter): Promise<DataTypeValueOfName<TYPE> | null>
    /**
     * Calls the function of the database with the parameters given, value sources like `this.const(...)`, in a select
     * of its own, and resolves with its result, read as a value of the data type given. With `'required'` a null result
     * rejects (`MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE`); with `'optional'` it resolves with null. A name that is a
     * reserved word is written as it is. On SQLite the function exists only when it is registered in the driver
     */
    protected executeFunction<TYPE extends AnyNullableType>(functionName: string, params: readonly ValueSourceOf<NNoTableOrViewRequired<DB>>[], returnType: TypeClass<TYPE>, required: 'optional', adapter?: TypeAdapter): Promise<ValueTypeOf<TYPE> | null>
    protected executeFunction(functionName: string, params: readonly ValueSourceOf<NNoTableOrViewRequired<DB>>[], returnType: string | AnyTypeClass, required: string, adapter?: TypeAdapter): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        let query: string | undefined
        try {
            const typeClass = __dataTypeClassFrom(returnType)
            const type = typeClass.type
            const functionCall = __newFunctionCallValueSource(functionName, params as readonly AnyValueSource[], __adaptedTypeClassOf(typeClass, adapter), required === 'optional' ? 'optional' : 'required')
            const queryParams: any[] = []
            query = this.__sqlBuilder._buildCallFunction(new SqlBuildContext(queryParams), functionCall)
            const executionParams = __setQueryMetadata(source, queryParams, this.__sqlBuilder, __unnamedResultColumn(functionCall, this.__sqlBuilder))
            return this.__sqlBuilder._queryRunner.executeQuery('executeFunction', query, executionParams).then((value) => {
                let result
                try {
                    const adapterContext = this.__sqlBuilder._prepareTypeAdapterReadContext(functionCall, 'resultColumn')
                    result = this.__sqlBuilder._nextTypeAdapter.transformValueFromDB(value, adapterContext)
                } catch(e) {
                    if (e instanceof TsSqlError) {
                        throw e
                    } else {
                        throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, e)
                    }
                }
                if (value === undefined) {
                    throw new TsSqlProcessingError({ reason: 'NO_RESULT' }, 'No result returned by the database')
                }
                if (result === null && required !== 'optional') {
                    throw new TsSqlProcessingError({ reason: 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE', value: result, typeName: type }, 'Expected a value as result of the function `' + functionName + '`, but null or undefined value was found')
                }
                return result
            }).catch((e) => {
                throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
            })
        } catch (e) {
            return rejectedExecution(this.__sqlBuilder._queryRunner, source, e, query)
        }
    }

    /**
     * Starts a fragment of SQL of the data type given (by its name or its class), required or optional, converted by
     * the type adapter given: its `sql` template writes the SQL, where a value in `${...}` goes as a parameter and a
     * value source as its SQL
     */
    fragmentWithType<TYPE extends DataTypeName>(type: TYPE, required: 'required', adapter?: TypeAdapter): DataTypeFragmentOfName<TYPE, NNoTableOrViewRequired<DB>, 'required'>
    /**
     * Starts a fragment of SQL of the data type given (by its name or its class), required or optional, converted by
     * the type adapter given: its `sql` template writes the SQL, where a value in `${...}` goes as a parameter and a
     * value source as its SQL
     */
    fragmentWithType<TYPE extends AnyNullableType>(type: TypeClass<TYPE>, required: 'required', adapter?: TypeAdapter): FragmentExpression<NNoTableOrViewRequired<DB>, TYPE, 'required'>
    /**
     * Starts a fragment of SQL of the data type given (by its name or its class), required or optional, converted by
     * the type adapter given: its `sql` template writes the SQL, where a value in `${...}` goes as a parameter and a
     * value source as its SQL
     */
    fragmentWithType<TYPE extends DataTypeName>(type: TYPE, required: 'optional', adapter?: TypeAdapter): DataTypeFragmentOfName<TYPE, NNoTableOrViewRequired<DB>, 'optional'>
    /**
     * Starts a fragment of SQL of the data type given (by its name or its class), required or optional, converted by
     * the type adapter given: its `sql` template writes the SQL, where a value in `${...}` goes as a parameter and a
     * value source as its SQL
     */
    fragmentWithType<TYPE extends AnyNullableType>(type: TypeClass<TYPE>, required: 'optional', adapter?: TypeAdapter): FragmentExpression<NNoTableOrViewRequired<DB>, TYPE, 'optional'>
    fragmentWithType(type: string | AnyTypeClass, required: 'required' | 'optional', adapter?: TypeAdapter): any {
        return new FragmentQueryBuilder(__dataTypeClassFrom(type), required, adapter)
    }

    /**
     * An argument of a fragment built with `buildFragmentWithArgs*`, of the data type given: it takes a value, sent as
     * a parameter, or a value source of that type, like a column. A `'required'` one doesn't take null or undefined
     */
    protected arg<TYPE extends DataTypeName>(type: TYPE, required: 'required', adapter?: TypeAdapter): Argument<DataTypeOfName<TYPE>, 'required', 'combined'>
    /**
     * An argument of a fragment built with `buildFragmentWithArgs*`, of the data type given: it takes a value, sent as
     * a parameter, or a value source of that type, like a column. A `'required'` one doesn't take null or undefined
     */
    protected arg<TYPE extends AnyNullableType>(type: TypeClass<TYPE>, required: 'required', adapter?: TypeAdapter): Argument<TYPE, 'required', 'combined'>
    /**
     * An argument of a fragment built with `buildFragmentWithArgs*`, of the data type given: it takes a value, sent as
     * a parameter, or a value source of that type, like a column. A `'required'` one doesn't take null or undefined
     */
    protected arg<TYPE extends DataTypeName>(type: TYPE, required: 'optional', adapter?: TypeAdapter): Argument<DataTypeOfName<TYPE>, 'optional', 'combined'>
    /**
     * An argument of a fragment built with `buildFragmentWithArgs*`, of the data type given: it takes a value, sent as
     * a parameter, or a value source of that type, like a column. A `'required'` one doesn't take null or undefined
     */
    protected arg<TYPE extends AnyNullableType>(type: TypeClass<TYPE>, required: 'optional', adapter?: TypeAdapter): Argument<TYPE, 'optional', 'combined'>
    protected arg(type: string | AnyTypeClass, required: 'required' | 'optional', adapter?: TypeAdapter): any {
        return new Argument(__dataTypeClassFrom(type), required, 'combined', adapter)
    }

    /**
     * An argument of a fragment built with `buildFragmentWithArgs*`, of the data type given, that takes only a value,
     * sent as a parameter, not a value source. An optional one without a value leaves out a fragment of
     * `buildFragmentWithArgsIfValue`
     */
    protected valueArg<TYPE extends DataTypeName>(type: TYPE, required: 'required', adapter?: TypeAdapter): Argument<DataTypeOfName<TYPE>, 'required', 'value'>
    /**
     * An argument of a fragment built with `buildFragmentWithArgs*`, of the data type given, that takes only a value,
     * sent as a parameter, not a value source. An optional one without a value leaves out a fragment of
     * `buildFragmentWithArgsIfValue`
     */
    protected valueArg<TYPE extends AnyNullableType>(type: TypeClass<TYPE>, required: 'required', adapter?: TypeAdapter): Argument<TYPE, 'required', 'value'>
    /**
     * An argument of a fragment built with `buildFragmentWithArgs*`, of the data type given, that takes only a value,
     * sent as a parameter, not a value source. An optional one without a value leaves out a fragment of
     * `buildFragmentWithArgsIfValue`
     */
    protected valueArg<TYPE extends DataTypeName>(type: TYPE, required: 'optional', adapter?: TypeAdapter): Argument<DataTypeOfName<TYPE>, 'optional', 'value'>
    /**
     * An argument of a fragment built with `buildFragmentWithArgs*`, of the data type given, that takes only a value,
     * sent as a parameter, not a value source. An optional one without a value leaves out a fragment of
     * `buildFragmentWithArgsIfValue`
     */
    protected valueArg<TYPE extends AnyNullableType>(type: TypeClass<TYPE>, required: 'optional', adapter?: TypeAdapter): Argument<TYPE, 'optional', 'value'>
    protected valueArg(type: string | AnyTypeClass, required: 'required' | 'optional', adapter?: TypeAdapter): any {
        return new Argument(__dataTypeClassFrom(type), required, 'value', adapter)
    }

    /**
     * Builds a fragment to reuse, with the arguments given (made with `arg` or `valueArg`, up to five): `as` receives a
     * function that gets each argument as a value source and returns the fragment (`fragmentWithType(...).sql`), and
     * gives a function to call with the arguments
     */
    protected buildFragmentWithArgs(): FragmentBuilder0<NNoTableOrViewRequired<DB>>
    /**
     * Builds a fragment to reuse, with the arguments given (made with `arg` or `valueArg`, up to five): `as` receives a
     * function that gets each argument as a value source and returns the fragment (`fragmentWithType(...).sql`), and
     * gives a function to call with the arguments
     */
    protected buildFragmentWithArgs<A1 extends Argument<any, any, any>>(a1: A1): FragmentBuilder1<NNoTableOrViewRequired<DB>, A1>
    /**
     * Builds a fragment to reuse, with the arguments given (made with `arg` or `valueArg`, up to five): `as` receives a
     * function that gets each argument as a value source and returns the fragment (`fragmentWithType(...).sql`), and
     * gives a function to call with the arguments
     */
    protected buildFragmentWithArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>>(a1: A1, a2: A2): FragmentBuilder2<NNoTableOrViewRequired<DB>, A1, A2>
    /**
     * Builds a fragment to reuse, with the arguments given (made with `arg` or `valueArg`, up to five): `as` receives a
     * function that gets each argument as a value source and returns the fragment (`fragmentWithType(...).sql`), and
     * gives a function to call with the arguments
     */
    protected buildFragmentWithArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3): FragmentBuilder3<NNoTableOrViewRequired<DB>, A1, A2, A3>
    /**
     * Builds a fragment to reuse, with the arguments given (made with `arg` or `valueArg`, up to five): `as` receives a
     * function that gets each argument as a value source and returns the fragment (`fragmentWithType(...).sql`), and
     * gives a function to call with the arguments
     */
    protected buildFragmentWithArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>, A4 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3, a4: A4): FragmentBuilder4<NNoTableOrViewRequired<DB>, A1, A2, A3, A4>
    /**
     * Builds a fragment to reuse, with the arguments given (made with `arg` or `valueArg`, up to five): `as` receives a
     * function that gets each argument as a value source and returns the fragment (`fragmentWithType(...).sql`), and
     * gives a function to call with the arguments
     */
    protected buildFragmentWithArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>, A4 extends Argument<any, any, any>, A5 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3, a4: A4, a5: A5): FragmentBuilder5<NNoTableOrViewRequired<DB>, A1, A2, A3, A4, A5>
    protected buildFragmentWithArgs(...args: Argument<any, any, any>[]): any {
        return new FragmentFunctionBuilder(args)
    }

    /**
     * As `buildFragmentWithArgs`, for a condition that is left out of the query, as the methods ending in `IfValue` do,
     * when an optional `valueArg` has no value: null, undefined, an empty array, or an empty string (unless
     * `allowEmptyString`); `0` is a value. An `arg` is never left out: a null in it is sent
     */
    protected buildFragmentWithArgsIfValue(): FragmentBuilder0IfValue<NNoTableOrViewRequired<DB>>
    /**
     * As `buildFragmentWithArgs`, for a condition that is left out of the query, as the methods ending in `IfValue` do,
     * when an optional `valueArg` has no value: null, undefined, an empty array, or an empty string (unless
     * `allowEmptyString`); `0` is a value. An `arg` is never left out: a null in it is sent
     */
    protected buildFragmentWithArgsIfValue<A1 extends Argument<any, any, any>>(a1: A1): FragmentBuilder1IfValue<NNoTableOrViewRequired<DB>, A1>
    /**
     * As `buildFragmentWithArgs`, for a condition that is left out of the query, as the methods ending in `IfValue` do,
     * when an optional `valueArg` has no value: null, undefined, an empty array, or an empty string (unless
     * `allowEmptyString`); `0` is a value. An `arg` is never left out: a null in it is sent
     */
    protected buildFragmentWithArgsIfValue<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>>(a1: A1, a2: A2): FragmentBuilder2IfValue<NNoTableOrViewRequired<DB>, A1, A2>
    /**
     * As `buildFragmentWithArgs`, for a condition that is left out of the query, as the methods ending in `IfValue` do,
     * when an optional `valueArg` has no value: null, undefined, an empty array, or an empty string (unless
     * `allowEmptyString`); `0` is a value. An `arg` is never left out: a null in it is sent
     */
    protected buildFragmentWithArgsIfValue<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3): FragmentBuilder3IfValue<NNoTableOrViewRequired<DB>, A1, A2, A3>
    /**
     * As `buildFragmentWithArgs`, for a condition that is left out of the query, as the methods ending in `IfValue` do,
     * when an optional `valueArg` has no value: null, undefined, an empty array, or an empty string (unless
     * `allowEmptyString`); `0` is a value. An `arg` is never left out: a null in it is sent
     */
    protected buildFragmentWithArgsIfValue<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>, A4 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3, a4: A4): FragmentBuilder4IfValue<NNoTableOrViewRequired<DB>, A1, A2, A3, A4>
    /**
     * As `buildFragmentWithArgs`, for a condition that is left out of the query, as the methods ending in `IfValue` do,
     * when an optional `valueArg` has no value: null, undefined, an empty array, or an empty string (unless
     * `allowEmptyString`); `0` is a value. An `arg` is never left out: a null in it is sent
     */
    protected buildFragmentWithArgsIfValue<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>, A4 extends Argument<any, any, any>, A5 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3, a4: A4, a5: A5): FragmentBuilder5IfValue<NNoTableOrViewRequired<DB>, A1, A2, A3, A4, A5>
    protected buildFragmentWithArgsIfValue(...args: Argument<any, any, any>[]): any {
        return new FragmentFunctionBuilderIfValue(this as any, args) // make this protected fields as public
    }

    /**
     * As `buildFragmentWithArgs`, for a fragment whose result is optional only when an argument is: an optional value
     * source, or a value that is null or undefined; otherwise it is required. Declare optional each argument that can
     * be, and the fragment too
     */
    protected buildFragmentWithMaybeOptionalArgs(): FragmentBuilderMaybeOptional0<NNoTableOrViewRequired<DB>>
    /**
     * As `buildFragmentWithArgs`, for a fragment whose result is optional only when an argument is: an optional value
     * source, or a value that is null or undefined; otherwise it is required. Declare optional each argument that can
     * be, and the fragment too
     */
    protected buildFragmentWithMaybeOptionalArgs<A1 extends Argument<any, any, any>>(a1: A1): FragmentBuilderMaybeOptional1<NNoTableOrViewRequired<DB>, A1>
    /**
     * As `buildFragmentWithArgs`, for a fragment whose result is optional only when an argument is: an optional value
     * source, or a value that is null or undefined; otherwise it is required. Declare optional each argument that can
     * be, and the fragment too
     */
    protected buildFragmentWithMaybeOptionalArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>>(a1: A1, a2: A2): FragmentBuilderMaybeOptional2<NNoTableOrViewRequired<DB>, A1, A2>
    /**
     * As `buildFragmentWithArgs`, for a fragment whose result is optional only when an argument is: an optional value
     * source, or a value that is null or undefined; otherwise it is required. Declare optional each argument that can
     * be, and the fragment too
     */
    protected buildFragmentWithMaybeOptionalArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3): FragmentBuilderMaybeOptional3<NNoTableOrViewRequired<DB>, A1, A2, A3>
    /**
     * As `buildFragmentWithArgs`, for a fragment whose result is optional only when an argument is: an optional value
     * source, or a value that is null or undefined; otherwise it is required. Declare optional each argument that can
     * be, and the fragment too
     */
    protected buildFragmentWithMaybeOptionalArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>, A4 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3, a4: A4): FragmentBuilderMaybeOptional4<NNoTableOrViewRequired<DB>, A1, A2, A3, A4>
    /**
     * As `buildFragmentWithArgs`, for a fragment whose result is optional only when an argument is: an optional value
     * source, or a value that is null or undefined; otherwise it is required. Declare optional each argument that can
     * be, and the fragment too
     */
    protected buildFragmentWithMaybeOptionalArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>, A4 extends Argument<any, any, any>, A5 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3, a4: A4, a5: A5): FragmentBuilderMaybeOptional5<NNoTableOrViewRequired<DB>, A1, A2, A3, A4, A5>
    protected buildFragmentWithMaybeOptionalArgs(...args: Argument<any, any, any>[]): any {
        return new FragmentFunctionBuilderMaybeOptional(this as any, args)
    }

    // --- Aggregate fragment variants ---
    // Same shape as the non-aggregate fragment builders, but the produced
    // value source carries the aggregate marker (NAggregate<DB> in its source
    // + __isAggregate at runtime), so a custom aggregate written as a fragment
    // is rejected outside aggregate-legal clauses, just like a built-in aggregate.
    /**
     * As `fragmentWithType`, for a fragment that is an aggregate: as `count` or `sum`, it doesn't compile in a `where`,
     * a `group by` or the `on` of a join, and `executeSelectPage` and `groupByNonAggregatedColumns` treat it as an
     * aggregate
     */
    aggregateFragmentWithType<TYPE extends DataTypeName>(type: TYPE, required: 'required', adapter?: TypeAdapter): DataTypeFragmentOfName<TYPE, NNoTableOrViewRequired<DB>, 'required', NAggregate<DB>>
    /**
     * As `fragmentWithType`, for a fragment that is an aggregate: as `count` or `sum`, it doesn't compile in a `where`,
     * a `group by` or the `on` of a join, and `executeSelectPage` and `groupByNonAggregatedColumns` treat it as an
     * aggregate
     */
    aggregateFragmentWithType<TYPE extends AnyNullableType>(type: TypeClass<TYPE>, required: 'required', adapter?: TypeAdapter): FragmentExpression<NNoTableOrViewRequired<DB>, TYPE, 'required', NAggregate<DB>>
    /**
     * As `fragmentWithType`, for a fragment that is an aggregate: as `count` or `sum`, it doesn't compile in a `where`,
     * a `group by` or the `on` of a join, and `executeSelectPage` and `groupByNonAggregatedColumns` treat it as an
     * aggregate
     */
    aggregateFragmentWithType<TYPE extends DataTypeName>(type: TYPE, required: 'optional', adapter?: TypeAdapter): DataTypeFragmentOfName<TYPE, NNoTableOrViewRequired<DB>, 'optional', NAggregate<DB>>
    /**
     * As `fragmentWithType`, for a fragment that is an aggregate: as `count` or `sum`, it doesn't compile in a `where`,
     * a `group by` or the `on` of a join, and `executeSelectPage` and `groupByNonAggregatedColumns` treat it as an
     * aggregate
     */
    aggregateFragmentWithType<TYPE extends AnyNullableType>(type: TypeClass<TYPE>, required: 'optional', adapter?: TypeAdapter): FragmentExpression<NNoTableOrViewRequired<DB>, TYPE, 'optional', NAggregate<DB>>
    aggregateFragmentWithType(type: string | AnyTypeClass, required: 'required' | 'optional', adapter?: TypeAdapter): any {
        return new FragmentQueryBuilder(__dataTypeClassFrom(type), required, adapter, true)
    }

    /** As `buildFragmentWithArgs`, for a fragment that is an aggregate (see `aggregateFragmentWithType`) */
    protected buildAggregateFragmentWithArgs(): FragmentBuilder0<NNoTableOrViewRequired<DB>, NAggregate<DB>>
    /** As `buildFragmentWithArgs`, for a fragment that is an aggregate (see `aggregateFragmentWithType`) */
    protected buildAggregateFragmentWithArgs<A1 extends Argument<any, any, any>>(a1: A1): FragmentBuilder1<NNoTableOrViewRequired<DB>, A1, NAggregate<DB>>
    /** As `buildFragmentWithArgs`, for a fragment that is an aggregate (see `aggregateFragmentWithType`) */
    protected buildAggregateFragmentWithArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>>(a1: A1, a2: A2): FragmentBuilder2<NNoTableOrViewRequired<DB>, A1, A2, NAggregate<DB>>
    /** As `buildFragmentWithArgs`, for a fragment that is an aggregate (see `aggregateFragmentWithType`) */
    protected buildAggregateFragmentWithArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3): FragmentBuilder3<NNoTableOrViewRequired<DB>, A1, A2, A3, NAggregate<DB>>
    /** As `buildFragmentWithArgs`, for a fragment that is an aggregate (see `aggregateFragmentWithType`) */
    protected buildAggregateFragmentWithArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>, A4 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3, a4: A4): FragmentBuilder4<NNoTableOrViewRequired<DB>, A1, A2, A3, A4, NAggregate<DB>>
    /** As `buildFragmentWithArgs`, for a fragment that is an aggregate (see `aggregateFragmentWithType`) */
    protected buildAggregateFragmentWithArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>, A4 extends Argument<any, any, any>, A5 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3, a4: A4, a5: A5): FragmentBuilder5<NNoTableOrViewRequired<DB>, A1, A2, A3, A4, A5, NAggregate<DB>>
    protected buildAggregateFragmentWithArgs(...args: Argument<any, any, any>[]): any {
        return new FragmentFunctionBuilder(args, true)
    }

    /** As `buildFragmentWithArgsIfValue`, for a fragment that is an aggregate (see `aggregateFragmentWithType`) */
    protected buildAggregateFragmentWithArgsIfValue(): FragmentBuilder0IfValue<NNoTableOrViewRequired<DB>, NAggregate<DB>>
    /** As `buildFragmentWithArgsIfValue`, for a fragment that is an aggregate (see `aggregateFragmentWithType`) */
    protected buildAggregateFragmentWithArgsIfValue<A1 extends Argument<any, any, any>>(a1: A1): FragmentBuilder1IfValue<NNoTableOrViewRequired<DB>, A1, NAggregate<DB>>
    /** As `buildFragmentWithArgsIfValue`, for a fragment that is an aggregate (see `aggregateFragmentWithType`) */
    protected buildAggregateFragmentWithArgsIfValue<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>>(a1: A1, a2: A2): FragmentBuilder2IfValue<NNoTableOrViewRequired<DB>, A1, A2, NAggregate<DB>>
    /** As `buildFragmentWithArgsIfValue`, for a fragment that is an aggregate (see `aggregateFragmentWithType`) */
    protected buildAggregateFragmentWithArgsIfValue<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3): FragmentBuilder3IfValue<NNoTableOrViewRequired<DB>, A1, A2, A3, NAggregate<DB>>
    /** As `buildFragmentWithArgsIfValue`, for a fragment that is an aggregate (see `aggregateFragmentWithType`) */
    protected buildAggregateFragmentWithArgsIfValue<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>, A4 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3, a4: A4): FragmentBuilder4IfValue<NNoTableOrViewRequired<DB>, A1, A2, A3, A4, NAggregate<DB>>
    /** As `buildFragmentWithArgsIfValue`, for a fragment that is an aggregate (see `aggregateFragmentWithType`) */
    protected buildAggregateFragmentWithArgsIfValue<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>, A4 extends Argument<any, any, any>, A5 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3, a4: A4, a5: A5): FragmentBuilder5IfValue<NNoTableOrViewRequired<DB>, A1, A2, A3, A4, A5, NAggregate<DB>>
    protected buildAggregateFragmentWithArgsIfValue(...args: Argument<any, any, any>[]): any {
        return new FragmentFunctionBuilderIfValue(this as any, args, true) // make this protected fields as public
    }

    /**
     * As `buildFragmentWithMaybeOptionalArgs`, for a fragment that is an aggregate (see `aggregateFragmentWithType`)
     */
    protected buildAggregateFragmentWithMaybeOptionalArgs(): FragmentBuilderMaybeOptional0<NNoTableOrViewRequired<DB>, NAggregate<DB>>
    /**
     * As `buildFragmentWithMaybeOptionalArgs`, for a fragment that is an aggregate (see `aggregateFragmentWithType`)
     */
    protected buildAggregateFragmentWithMaybeOptionalArgs<A1 extends Argument<any, any, any>>(a1: A1): FragmentBuilderMaybeOptional1<NNoTableOrViewRequired<DB>, A1, NAggregate<DB>>
    /**
     * As `buildFragmentWithMaybeOptionalArgs`, for a fragment that is an aggregate (see `aggregateFragmentWithType`)
     */
    protected buildAggregateFragmentWithMaybeOptionalArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>>(a1: A1, a2: A2): FragmentBuilderMaybeOptional2<NNoTableOrViewRequired<DB>, A1, A2, NAggregate<DB>>
    /**
     * As `buildFragmentWithMaybeOptionalArgs`, for a fragment that is an aggregate (see `aggregateFragmentWithType`)
     */
    protected buildAggregateFragmentWithMaybeOptionalArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3): FragmentBuilderMaybeOptional3<NNoTableOrViewRequired<DB>, A1, A2, A3, NAggregate<DB>>
    /**
     * As `buildFragmentWithMaybeOptionalArgs`, for a fragment that is an aggregate (see `aggregateFragmentWithType`)
     */
    protected buildAggregateFragmentWithMaybeOptionalArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>, A4 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3, a4: A4): FragmentBuilderMaybeOptional4<NNoTableOrViewRequired<DB>, A1, A2, A3, A4, NAggregate<DB>>
    /**
     * As `buildFragmentWithMaybeOptionalArgs`, for a fragment that is an aggregate (see `aggregateFragmentWithType`)
     */
    protected buildAggregateFragmentWithMaybeOptionalArgs<A1 extends Argument<any, any, any>, A2 extends Argument<any, any, any>, A3 extends Argument<any, any, any>, A4 extends Argument<any, any, any>, A5 extends Argument<any, any, any>>(a1: A1, a2: A2, a3: A3, a4: A4, a5: A5): FragmentBuilderMaybeOptional5<NNoTableOrViewRequired<DB>, A1, A2, A3, A4, A5, NAggregate<DB>>
    protected buildAggregateFragmentWithMaybeOptionalArgs(...args: Argument<any, any, any>[]): any {
        return new FragmentFunctionBuilderMaybeOptional(this as any, args, true)
    }

    /**
     * A piece of SQL without a data type, written as a template: a value source in `${...}` goes as its SQL, and a
     * query (a select, or an insert, an update or a delete where the database accepts it) with its SQL and its
     * parameters. It can't be selected or compared: it goes in an order by, the hooks of `customizeQuery`, a table
     * customization or `onConflictOnConstraint`
     */
    rawFragment(sql: TemplateStringsArray): RawFragment<NNoTableOrViewRequired<DB>>
    /**
     * A piece of SQL without a data type, written as a template: a value source in `${...}` goes as its SQL, and a
     * query (a select, or an insert, an update or a delete where the database accepts it) with its SQL and its
     * parameters. It can't be selected or compared: it goes in an order by, the hooks of `customizeQuery`, a table
     * customization or `onConflictOnConstraint`
     */
    rawFragment<T1 extends NSource>(sql: TemplateStringsArray, p1: RawFragmentArg<T1, DB>): RawFragment<T1>
    /**
     * A piece of SQL without a data type, written as a template: a value source in `${...}` goes as its SQL, and a
     * query (a select, or an insert, an update or a delete where the database accepts it) with its SQL and its
     * parameters. It can't be selected or compared: it goes in an order by, the hooks of `customizeQuery`, a table
     * customization or `onConflictOnConstraint`
     */
    rawFragment<T1 extends NSource, T2 extends NSource>(sql: TemplateStringsArray, p1: RawFragmentArg<T1, DB>, p2: RawFragmentArg<T2, DB>): RawFragment<T1 | T2>
    /**
     * A piece of SQL without a data type, written as a template: a value source in `${...}` goes as its SQL, and a
     * query (a select, or an insert, an update or a delete where the database accepts it) with its SQL and its
     * parameters. It can't be selected or compared: it goes in an order by, the hooks of `customizeQuery`, a table
     * customization or `onConflictOnConstraint`
     */
    rawFragment<T1 extends NSource, T2 extends NSource, T3 extends NSource>(sql: TemplateStringsArray, p1: RawFragmentArg<T1, DB>, p2: RawFragmentArg<T2, DB>, p3: RawFragmentArg<T3, DB>): RawFragment<T1 | T2 | T3>
    /**
     * A piece of SQL without a data type, written as a template: a value source in `${...}` goes as its SQL, and a
     * query (a select, or an insert, an update or a delete where the database accepts it) with its SQL and its
     * parameters. It can't be selected or compared: it goes in an order by, the hooks of `customizeQuery`, a table
     * customization or `onConflictOnConstraint`
     */
    rawFragment<T1 extends NSource, T2 extends NSource, T3 extends NSource, T4 extends NSource>(sql: TemplateStringsArray, p1: RawFragmentArg<T1, DB>, p2: RawFragmentArg<T2, DB>, p3: RawFragmentArg<T3, DB>, p4: RawFragmentArg<T4, DB>): RawFragment<T1 | T2 | T3 | T4>
    /**
     * A piece of SQL without a data type, written as a template: a value source in `${...}` goes as its SQL, and a
     * query (a select, or an insert, an update or a delete where the database accepts it) with its SQL and its
     * parameters. It can't be selected or compared: it goes in an order by, the hooks of `customizeQuery`, a table
     * customization or `onConflictOnConstraint`
     */
    rawFragment<T1 extends NSource, T2 extends NSource, T3 extends NSource, T4 extends NSource, T5 extends NSource>(sql: TemplateStringsArray, p1: RawFragmentArg<T1, DB>, p2: RawFragmentArg<T2, DB>, p3: RawFragmentArg<T3, DB>, p4: RawFragmentArg<T4, DB>, p5: RawFragmentArg<T5, DB>): RawFragment<T1 | T2 | T3 | T4 | T5>
    /**
     * A piece of SQL without a data type, written as a template: a value source in `${...}` goes as its SQL, and a
     * query (a select, or an insert, an update or a delete where the database accepts it) with its SQL and its
     * parameters. It can't be selected or compared: it goes in an order by, the hooks of `customizeQuery`, a table
     * customization or `onConflictOnConstraint`
     */
    rawFragment<T1 extends NSource, T2 extends NSource, T3 extends NSource, T4 extends NSource, T5 extends NSource, T6 extends NSource>(sql: TemplateStringsArray, p1: RawFragmentArg<T1, DB>, p2: RawFragmentArg<T2, DB>, p3: RawFragmentArg<T3, DB>, p4: RawFragmentArg<T4, DB>, p5: RawFragmentArg<T5, DB>, p6: RawFragmentArg<T6, DB>): RawFragment<T1 | T2 | T3 | T4 | T5 | T6>
    /**
     * A piece of SQL without a data type, written as a template: a value source in `${...}` goes as its SQL, and a
     * query (a select, or an insert, an update or a delete where the database accepts it) with its SQL and its
     * parameters. It can't be selected or compared: it goes in an order by, the hooks of `customizeQuery`, a table
     * customization or `onConflictOnConstraint`
     */
    rawFragment<T1 extends NSource, T2 extends NSource, T3 extends NSource, T4 extends NSource, T5 extends NSource, T6 extends NSource, T7 extends NSource>(sql: TemplateStringsArray, p1: RawFragmentArg<T1, DB>, p2: RawFragmentArg<T2, DB>, p3: RawFragmentArg<T3, DB>, p4: RawFragmentArg<T4, DB>, p5: RawFragmentArg<T5, DB>, p6: RawFragmentArg<T6, DB>, p7: RawFragmentArg<T7, DB>): RawFragment<T1 | T2 | T3 | T4 | T5 | T6 | T7>
    /**
     * A piece of SQL without a data type, written as a template: a value source in `${...}` goes as its SQL, and a
     * query (a select, or an insert, an update or a delete where the database accepts it) with its SQL and its
     * parameters. It can't be selected or compared: it goes in an order by, the hooks of `customizeQuery`, a table
     * customization or `onConflictOnConstraint`
     */
    rawFragment<T extends NSource>(sql: TemplateStringsArray, ...p: Array<RawFragmentArg<T, DB>>): RawFragment<T>
    rawFragment(sql: TemplateStringsArray, ...params: any): RawFragment<any> {
        return new RawFragmentImpl(sql, params)
    }

    /**
     * Creates a function that customizes how a table or view is written in the `from`, like the clause of a temporal
     * table: the function given receives the name of the table and its alias, as value sources, and up to five
     * arguments of yours, and returns the raw fragment to write. The function created receives the table or view, a
     * name for the customization and those arguments
     */
    protected createTableOrViewCustomization(fn: (table: ValueSourceOf<NNoTableOrViewRequired<DB>>, alias: ValueSourceOf<NNoTableOrViewRequired<DB>>) => RawFragment<NNoTableOrViewRequired<DB>>): (<T extends ITableOrView<any>, NAME extends string>(tableOrView: T & SameDB<DB>, name: NAME) => CustomizedTableOrView<T, NAME>)
    /**
     * Creates a function that customizes how a table or view is written in the `from`, like the clause of a temporal
     * table: the function given receives the name of the table and its alias, as value sources, and up to five
     * arguments of yours, and returns the raw fragment to write. The function created receives the table or view, a
     * name for the customization and those arguments
     */
    protected createTableOrViewCustomization<P1>(fn: (table: ValueSourceOf<NNoTableOrViewRequired<DB>>, alias: ValueSourceOf<NNoTableOrViewRequired<DB>>, p1: P1) => RawFragment<NNoTableOrViewRequired<DB>>): (<T extends ITableOrView<any>, NAME extends string>(tableOrView: T & SameDB<DB>, name: NAME, p1: P1) => CustomizedTableOrView<T, NAME>)
    /**
     * Creates a function that customizes how a table or view is written in the `from`, like the clause of a temporal
     * table: the function given receives the name of the table and its alias, as value sources, and up to five
     * arguments of yours, and returns the raw fragment to write. The function created receives the table or view, a
     * name for the customization and those arguments
     */
    protected createTableOrViewCustomization<P1, P2>(fn: (table: ValueSourceOf<NNoTableOrViewRequired<DB>>, alias: ValueSourceOf<NNoTableOrViewRequired<DB>>, p1: P1, p2: P2) => RawFragment<NNoTableOrViewRequired<DB>>): (<T extends ITableOrView<any>, NAME extends string>(tableOrView: T & SameDB<DB>, name: NAME, p1: P1, p2: P2) => CustomizedTableOrView<T, NAME>)
    /**
     * Creates a function that customizes how a table or view is written in the `from`, like the clause of a temporal
     * table: the function given receives the name of the table and its alias, as value sources, and up to five
     * arguments of yours, and returns the raw fragment to write. The function created receives the table or view, a
     * name for the customization and those arguments
     */
    protected createTableOrViewCustomization<P1, P2, P3>(fn: (table: ValueSourceOf<NNoTableOrViewRequired<DB>>, alias: ValueSourceOf<NNoTableOrViewRequired<DB>>, p1: P1, p2: P2, p3: P3) => RawFragment<NNoTableOrViewRequired<DB>>): (<T extends ITableOrView<any>, NAME extends string>(tableOrView: T & SameDB<DB>, name: NAME, p1: P1, p2: P2, p3: P3) => CustomizedTableOrView<T, NAME>)
    /**
     * Creates a function that customizes how a table or view is written in the `from`, like the clause of a temporal
     * table: the function given receives the name of the table and its alias, as value sources, and up to five
     * arguments of yours, and returns the raw fragment to write. The function created receives the table or view, a
     * name for the customization and those arguments
     */
    protected createTableOrViewCustomization<P1, P2, P3, P4>(fn: (table: ValueSourceOf<NNoTableOrViewRequired<DB>>, alias: ValueSourceOf<NNoTableOrViewRequired<DB>>, p1: P1, p2: P2, p3: P3, p4: P4) => RawFragment<NNoTableOrViewRequired<DB>>): (<T extends ITableOrView<any>, NAME extends string>(tableOrView: T & SameDB<DB>, name: NAME, p1: P1, p2: P2, p3: P3, p4: P4) => CustomizedTableOrView<T, NAME>)
    /**
     * Creates a function that customizes how a table or view is written in the `from`, like the clause of a temporal
     * table: the function given receives the name of the table and its alias, as value sources, and up to five
     * arguments of yours, and returns the raw fragment to write. The function created receives the table or view, a
     * name for the customization and those arguments
     */
    protected createTableOrViewCustomization<P1, P2, P3, P4, P5>(fn: (table: ValueSourceOf<NNoTableOrViewRequired<DB>>, alias: ValueSourceOf<NNoTableOrViewRequired<DB>>, p1: P1, p2: P2, p3: P3, p4: P4, p5: P5) => RawFragment<NNoTableOrViewRequired<DB>>): (<T extends ITableOrView<any>, NAME extends string>(tableOrView: T & SameDB<DB>, name: NAME, p1: P1, p2: P2, p3: P3, p4: P4, p5: P5) => CustomizedTableOrView<T, NAME>)
    protected createTableOrViewCustomization(fn: (table: ValueSourceOf<NNoTableOrViewRequired<DB>>, alias: ValueSourceOf<NNoTableOrViewRequired<DB>>, ...params: any[]) => RawFragment<NNoTableOrViewRequired<DB>>): (<T extends ITableOrView<any>, NAME extends string>(tableOrView: T, name: NAME, ...params: any[]) => CustomizedTableOrView<T, NAME>) {
        return (tableOrView: ITableOrView<any>, name: string, ...params: any[]) => {
            // `apply` (re)builds the customization template bound to a specific
            // table/view instance. It is stashed on the result so that when the
            // wrapper is later re-aliased or made left-joinable (`as(...)` /
            // `forUseInLeftJoinAs(...)` clone into a fresh instance), the clone can
            // re-bind the template — and its embedded name/alias fragments — to
            // itself instead of keeping the alias frozen at customization time.
            const apply = (target: AnyTableOrView) => {
                const table = __createTableOrViewRawFragment(target, '_rawFragmentTableName')
                const alias = __createTableOrViewRawFragment(target, '_rawFragmentTableAlias')
                // The target is a copy being created (`as`, `forUseInLeftJoinAs`)
                const targetImpl = tableOrViewImplOf(target)
                targetImpl.template = fn(table, alias, ...params)
                targetImpl.customizationName = name
                targetImpl.customizationApply = apply
            }
            const as = tableOrViewImplOf(tableOrView).as
            const result = (tableOrView as any).as(as)
            apply(result)
            return result as any
        }
    }

    /**
     * The neutral boolean: no condition. An `and`, an `or`, a `where` or an `on` leaves it out; it is what the methods
     * ending in `IfValue` give without a value
     */
    noValueBoolean(): IfValueSource<NNoTableOrViewRequired<DB>, 'required'> {
        return __createIfValueAlwaysNoop('required')
    }

    /**
     * A neutral boolean (no condition) to build a condition in a variable with your own `if`s, with the tables or views
     * given (up to five): each `and` and `or` gives a new condition of the same type, to assign to the variable. For a
     * `where` or the `on` of a join; it doesn't take aggregates, which `dynamicHavingExpressionUsing` does
     */
    dynamicBooleanExpressionUsing<SOURCE extends NSource>(table: (ITableOrView<SOURCE> | ForUseInLeftJoin<SOURCE>) & SameDB<DB>): AlwaysIfValueSource<SOURCE | NNoTableOrViewRequired<DB>, any>
    /**
     * A neutral boolean (no condition) to build a condition in a variable with your own `if`s, with the tables or views
     * given (up to five): each `and` and `or` gives a new condition of the same type, to assign to the variable. For a
     * `where` or the `on` of a join; it doesn't take aggregates, which `dynamicHavingExpressionUsing` does
     */
    dynamicBooleanExpressionUsing<S1 extends NSource, S2 extends NSource>(table1: (ITableOrView<S1> | ForUseInLeftJoin<S1>) & SameDB<DB>, table2: (ITableOrView<S2> | ForUseInLeftJoin<S2>) & SameDB<DB>): AlwaysIfValueSource<S1 | S2 | NNoTableOrViewRequired<DB>, any>
    /**
     * A neutral boolean (no condition) to build a condition in a variable with your own `if`s, with the tables or views
     * given (up to five): each `and` and `or` gives a new condition of the same type, to assign to the variable. For a
     * `where` or the `on` of a join; it doesn't take aggregates, which `dynamicHavingExpressionUsing` does
     */
    dynamicBooleanExpressionUsing<S1 extends NSource, S2 extends NSource, S3 extends NSource>(table1: (ITableOrView<S1> | ForUseInLeftJoin<S1>) & SameDB<DB>, table2: (ITableOrView<S2> | ForUseInLeftJoin<S2>) & SameDB<DB>, table3: (ITableOrView<S3> | ForUseInLeftJoin<S3>) & SameDB<DB>): AlwaysIfValueSource<S1 | S2 | S3 | NNoTableOrViewRequired<DB>, any>
    /**
     * A neutral boolean (no condition) to build a condition in a variable with your own `if`s, with the tables or views
     * given (up to five): each `and` and `or` gives a new condition of the same type, to assign to the variable. For a
     * `where` or the `on` of a join; it doesn't take aggregates, which `dynamicHavingExpressionUsing` does
     */
    dynamicBooleanExpressionUsing<S1 extends NSource, S2 extends NSource, S3 extends NSource, S4 extends NSource>(table1: (ITableOrView<S1> | ForUseInLeftJoin<S1>) & SameDB<DB>, table2: (ITableOrView<S2> | ForUseInLeftJoin<S2>) & SameDB<DB>, table3: (ITableOrView<S3> | ForUseInLeftJoin<S3>) & SameDB<DB>, table4: (ITableOrView<S4> | ForUseInLeftJoin<S4>) & SameDB<DB>): AlwaysIfValueSource<S1 | S2 | S3 | S4 | NNoTableOrViewRequired<DB>, any>
    /**
     * A neutral boolean (no condition) to build a condition in a variable with your own `if`s, with the tables or views
     * given (up to five): each `and` and `or` gives a new condition of the same type, to assign to the variable. For a
     * `where` or the `on` of a join; it doesn't take aggregates, which `dynamicHavingExpressionUsing` does
     */
    dynamicBooleanExpressionUsing<S1 extends NSource, S2 extends NSource, S3 extends NSource, S4 extends NSource, S5 extends NSource>(table1: (ITableOrView<S1> | ForUseInLeftJoin<S1>) & SameDB<DB>, table2: (ITableOrView<S2> | ForUseInLeftJoin<S2>) & SameDB<DB>, table3: (ITableOrView<S3> | ForUseInLeftJoin<S3>) & SameDB<DB>, table4: (ITableOrView<S4> | ForUseInLeftJoin<S4>) & SameDB<DB>, table5: (ITableOrView<S5> | ForUseInLeftJoin<S5>) & SameDB<DB>): AlwaysIfValueSource<S1 | S2 | S3 | S4 | S5 | NNoTableOrViewRequired<DB>, any>
    dynamicBooleanExpressionUsing(..._tables: any[]): AlwaysIfValueSource<any, any> {
        return __createIfValueAlwaysNoop('required')
    }

    // A condition built in a variable for a having: like dynamicBooleanExpressionUsing, and it also accepts aggregates,
    // which keep it out of a where and of an on
    /**
     * As `dynamicBooleanExpressionUsing`, for the condition of a `having`: it also takes aggregates, so it goes only to
     * a `having`
     */
    dynamicHavingExpressionUsing<SOURCE extends NSource>(table: (ITableOrView<SOURCE> | ForUseInLeftJoin<SOURCE>) & SameDB<DB>): AlwaysIfValueSource<SOURCE | NNoTableOrViewRequired<DB> | NAggregate<DB>, any>
    /**
     * As `dynamicBooleanExpressionUsing`, for the condition of a `having`: it also takes aggregates, so it goes only to
     * a `having`
     */
    dynamicHavingExpressionUsing<S1 extends NSource, S2 extends NSource>(table1: (ITableOrView<S1> | ForUseInLeftJoin<S1>) & SameDB<DB>, table2: (ITableOrView<S2> | ForUseInLeftJoin<S2>) & SameDB<DB>): AlwaysIfValueSource<S1 | S2 | NNoTableOrViewRequired<DB> | NAggregate<DB>, any>
    /**
     * As `dynamicBooleanExpressionUsing`, for the condition of a `having`: it also takes aggregates, so it goes only to
     * a `having`
     */
    dynamicHavingExpressionUsing<S1 extends NSource, S2 extends NSource, S3 extends NSource>(table1: (ITableOrView<S1> | ForUseInLeftJoin<S1>) & SameDB<DB>, table2: (ITableOrView<S2> | ForUseInLeftJoin<S2>) & SameDB<DB>, table3: (ITableOrView<S3> | ForUseInLeftJoin<S3>) & SameDB<DB>): AlwaysIfValueSource<S1 | S2 | S3 | NNoTableOrViewRequired<DB> | NAggregate<DB>, any>
    /**
     * As `dynamicBooleanExpressionUsing`, for the condition of a `having`: it also takes aggregates, so it goes only to
     * a `having`
     */
    dynamicHavingExpressionUsing<S1 extends NSource, S2 extends NSource, S3 extends NSource, S4 extends NSource>(table1: (ITableOrView<S1> | ForUseInLeftJoin<S1>) & SameDB<DB>, table2: (ITableOrView<S2> | ForUseInLeftJoin<S2>) & SameDB<DB>, table3: (ITableOrView<S3> | ForUseInLeftJoin<S3>) & SameDB<DB>, table4: (ITableOrView<S4> | ForUseInLeftJoin<S4>) & SameDB<DB>): AlwaysIfValueSource<S1 | S2 | S3 | S4 | NNoTableOrViewRequired<DB> | NAggregate<DB>, any>
    /**
     * As `dynamicBooleanExpressionUsing`, for the condition of a `having`: it also takes aggregates, so it goes only to
     * a `having`
     */
    dynamicHavingExpressionUsing<S1 extends NSource, S2 extends NSource, S3 extends NSource, S4 extends NSource, S5 extends NSource>(table1: (ITableOrView<S1> | ForUseInLeftJoin<S1>) & SameDB<DB>, table2: (ITableOrView<S2> | ForUseInLeftJoin<S2>) & SameDB<DB>, table3: (ITableOrView<S3> | ForUseInLeftJoin<S3>) & SameDB<DB>, table4: (ITableOrView<S4> | ForUseInLeftJoin<S4>) & SameDB<DB>, table5: (ITableOrView<S5> | ForUseInLeftJoin<S5>) & SameDB<DB>): AlwaysIfValueSource<S1 | S2 | S3 | S4 | S5 | NNoTableOrViewRequired<DB> | NAggregate<DB>, any>
    dynamicHavingExpressionUsing(..._tables: any[]): AlwaysIfValueSource<any, any> {
        return __createIfValueAlwaysNoop('required')
    }

    /** `count(*)`: the number of rows, the ones with nulls too. An int, 0 without rows */
    countAll(): ValueSource<NNoTableOrViewRequired<DB> | NAggregate<DB>, IntType, 'required'> {
        return __newAggregateFunctions0ValueSource('_countAll', IntType, 'required')
    }
    /** `count(value)`: the number of rows where the value isn't null. An int, 0 without rows */
    count<SOURCE extends NSource>(value: ValueSourceOf<SOURCE> & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>): ValueSource<SOURCE | NAggregate<DB>, IntType, 'required'> {
        return __newAggregateFunctions1ValueSource('_count', value, IntType, 'required')
    }
    /** `count(distinct value)`: the number of different values, null not counted. An int, 0 without rows */
    countDistinct<SOURCE extends NSource>(value: ValueSourceOf<SOURCE> & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>): ValueSource<SOURCE | NAggregate<DB>, IntType, 'required'> {
        return __newAggregateFunctions1ValueSource('_countDistinct', value, IntType, 'required')
    }
    /**
     * `max(value)`: the highest value, of the data type of the value. Optional: no value without rows or with only
     * nulls
     */
    max<TYPE extends IAnyComparableValueSource<any>>(value: TYPE & SameDB<DB> & NNotNestedAggregate<TYPE[typeof source], DB>): RemapValueSourceTypeWithOptionalType<TYPE[typeof source] | NAggregate<DB>, TYPE, 'optional'> {
        const nodeValue = __asNodeValueSource(value)
        return (__newAggregateFunctions1ValueSource('_max', value, __keptClassOf(nodeValue, __typeClassOf(nodeValue)), 'optional'))
    }
    /**
     * `min(value)`: the lowest value, of the data type of the value. Optional: no value without rows or with only nulls
     */
    min<TYPE extends IAnyComparableValueSource<any>>(value: TYPE & SameDB<DB> & NNotNestedAggregate<TYPE[typeof source], DB>): RemapValueSourceTypeWithOptionalType<TYPE[typeof source] | NAggregate<DB>, TYPE, 'optional'> {
        const nodeValue = __asNodeValueSource(value)
        return (__newAggregateFunctions1ValueSource('_min', value, __keptClassOf(nodeValue, __typeClassOf(nodeValue)), 'optional'))
    }
    /**
     * `sum(value)`: the sum of the values; a number gives a number, a bigint a bigint, a stringDecimal a stringDecimal,
     * and a number of yours its data type. Optional: no value without rows or with only nulls
     */
    sum<SOURCE extends NSource>(value: IValueSource<SOURCE, NumberType, any> & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>): ValueSource<SOURCE | NAggregate<DB>, NumberType, 'optional'>
    /**
     * `sum(value)`: the sum of the values; a number gives a number, a bigint a bigint, a stringDecimal a stringDecimal,
     * and a number of yours its data type. Optional: no value without rows or with only nulls
     */
    sum<SOURCE extends NSource>(value: IValueSource<SOURCE, BigintType, any> & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>): ValueSource<SOURCE | NAggregate<DB>, BigintType, 'optional'>
    /**
     * `sum(value)`: the sum of the values; a number gives a number, a bigint a bigint, a stringDecimal a stringDecimal,
     * and a number of yours its data type. Optional: no value without rows or with only nulls
     */
    sum<SOURCE extends NSource>(value: IValueSource<SOURCE, StringDecimalType, any> & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>): ValueSource<SOURCE | NAggregate<DB>, StringDecimalType, 'optional'>
    /**
     * `sum(value)`: the sum of the values; a number gives a number, a bigint a bigint, a stringDecimal a stringDecimal,
     * and a number of yours its data type. Optional: no value without rows or with only nulls
     */
    sum<TYPE extends IAnyAdditiveValueSource<any>>(value: TYPE & SameDB<DB> & NNotNestedAggregate<TYPE[typeof source], DB>): RemapValueSourceTypeWithOptionalType<TYPE[typeof source] | NAggregate<DB>, TYPE, 'optional'>
    sum(value: ValueSourceOf<any>): ValueSourceOf<any> {
        const nodeValue = __asNodeValueSource(value)
        return __newAggregateFunctions1ValueSource('_sum', value, __computedTypeClassOf(nodeValue), 'optional')
    }
    /**
     * `sum(distinct value)`: the sum of the different values; a number gives a number, a bigint a bigint, a
     * stringDecimal a stringDecimal, and a number of yours its data type. Optional: no value without rows or with only
     * nulls
     */
    sumDistinct<SOURCE extends NSource>(value: IValueSource<SOURCE, NumberType, any> & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>): ValueSource<SOURCE | NAggregate<DB>, NumberType, 'optional'>
    /**
     * `sum(distinct value)`: the sum of the different values; a number gives a number, a bigint a bigint, a
     * stringDecimal a stringDecimal, and a number of yours its data type. Optional: no value without rows or with only
     * nulls
     */
    sumDistinct<SOURCE extends NSource>(value: IValueSource<SOURCE, BigintType, any> & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>): ValueSource<SOURCE | NAggregate<DB>, BigintType, 'optional'>
    /**
     * `sum(distinct value)`: the sum of the different values; a number gives a number, a bigint a bigint, a
     * stringDecimal a stringDecimal, and a number of yours its data type. Optional: no value without rows or with only
     * nulls
     */
    sumDistinct<SOURCE extends NSource>(value: IValueSource<SOURCE, StringDecimalType, any> & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>): ValueSource<SOURCE | NAggregate<DB>, StringDecimalType, 'optional'>
    /**
     * `sum(distinct value)`: the sum of the different values; a number gives a number, a bigint a bigint, a
     * stringDecimal a stringDecimal, and a number of yours its data type. Optional: no value without rows or with only
     * nulls
     */
    sumDistinct<TYPE extends IAnyAdditiveValueSource<any>>(value: TYPE & SameDB<DB> & NNotNestedAggregate<TYPE[typeof source], DB>): RemapValueSourceTypeWithOptionalType<TYPE[typeof source] | NAggregate<DB>, TYPE, 'optional'>
    sumDistinct(value: ValueSourceOf<any>): ValueSourceOf<any> {
        const nodeValue = __asNodeValueSource(value)
        return __newAggregateFunctions1ValueSource('_sumDistinct', value, __computedTypeClassOf(nodeValue), 'optional')
    }
    /**
     * `avg(value)`: the average of the values, the nulls not counted. A double, also for an integer or an exact
     * decimal, which is cast so the average keeps its fraction. Optional: no value without rows or with only nulls
     */
    average<SOURCE extends NSource>(value: (IValueSource<SOURCE, NumberType, any> | IValueSource<SOURCE, BigintType, any> | IValueSource<SOURCE, StringDecimalType, any> | IAnyAdditiveValueSource<SOURCE>) & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>): ValueSource<SOURCE | NAggregate<DB>, DoubleType, 'optional'>
    average(value: ValueSourceOf<any>): ValueSourceOf<any> {
        return __newAggregateFunctions1ValueSource('_average', value, DoubleType, 'optional')
    }
    /**
     * `avg(distinct value)`: the average of the different values. A double, also for an integer or an exact decimal,
     * which is cast so the average keeps its fraction. Optional: no value without rows or with only nulls
     */
    averageDistinct<SOURCE extends NSource>(value: (IValueSource<SOURCE, NumberType, any> | IValueSource<SOURCE, BigintType, any> | IValueSource<SOURCE, StringDecimalType, any> | IAnyAdditiveValueSource<SOURCE>) & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>): ValueSource<SOURCE | NAggregate<DB>, DoubleType, 'optional'>
    averageDistinct(value: ValueSourceOf<any>): ValueSourceOf<any> {
        return __newAggregateFunctions1ValueSource('_averageDistinct', value, DoubleType, 'optional')
    }
    /**
     * The texts of the group joined in one, with the separator given (`','` by default; `''` joins them with nothing
     * between), in any order: the `group_concat`, `string_agg` or `listagg` of each database. Optional: no value
     * without rows
     */
    stringConcat<SOURCE extends NSource>(value: IValueSource<SOURCE, StringType, any> & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>): ValueSource<SOURCE | NAggregate<DB>, StringType, 'optional'>
    /**
     * The texts of the group joined in one, with the separator given (`','` by default; `''` joins them with nothing
     * between), in any order: the `group_concat`, `string_agg` or `listagg` of each database. Optional: no value
     * without rows
     */
    stringConcat<SOURCE extends NSource>(value: IValueSource<SOURCE, StringType, any> & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>, separator: string): ValueSource<SOURCE | NAggregate<DB>, StringType, 'optional'>
    stringConcat(value: ValueSourceOf<any>, separator?: string): ValueSourceOf<any> {
        const nodeValue = __asNodeValueSource(value)
        return __newAggregateFunctions1or2ValueSource('_stringConcat', separator, value, __typeClassOf(nodeValue), 'optional')
    }
    // `stringConcatDistinct`: see README.md, "The members only some databases offer"

    /**
     * An array of objects for each group, one for each row, with the properties given: the database builds it as JSON
     * and each value is read as its data type. Without values, an empty array, unless `asOptionalNonEmptyArray()` or
     * `asRequiredInOptionalObject()` says otherwise. It can't go inside another aggregate
     */
    aggregateAsArray<COLUMNS extends AggregatedArrayColumns<DB>>(columns: COLUMNS & NNotNestedAggregate<SourceOfAggregatedArray<COLUMNS>, DB>): ValueSource<SourceOfAggregatedArray<COLUMNS> | NAggregate<DB>, AggregatedArrayProjectableAsNullableType<Array<{ [P in keyof ResultObjectValuesForAggregatedArray<COLUMNS>]: ResultObjectValuesForAggregatedArray<COLUMNS>[P] }>, Array<{ [P in keyof ResultObjectValuesProjectedAsNullableForAggregatedArray<COLUMNS>]: ResultObjectValuesProjectedAsNullableForAggregatedArray<COLUMNS>[P] }>>, 'required'> {
        return __newAggregateValueAsArrayValueSource(AggregatedArrayProjectableAsNullableType, columns as QueryColumns, 'InnerResultObject', 'required', false)
    }
    /**
     * An array of the values of each group, one for each row: the database builds it as JSON and each value is read as
     * its data type. Without values, an empty array, unless `asOptionalNonEmptyArray()` or
     * `asRequiredInOptionalObject()` says otherwise. It can't go inside another aggregate
     */
    aggregateAsArrayOfOneColumn<VALUE extends TypedValueSource<any, any, any>>(value: VALUE & NNotNestedAggregate<VALUE[typeof source], DB>): ValueSource<VALUE[typeof source] | NAggregate<DB>, AggregatedArrayType<Array<VALUE[typeof valueType]>>, 'required'> {
        return __newAggregateValueAsArrayValueSource(AggregatedArrayProjectableAsNullableType, value, 'InnerResultObject', 'required', false)
    }

    /**
     * Prepares a condition from a filter given at run time, like one received in a request: the definition maps each
     * name of the filter to the column or expression it refers to, and the extension adds rules of yours, functions
     * that receive the value of the filter and return a condition. `withValues(filter)` gives the condition
     */
    dynamicConditionFor<DEFINITION extends Filterable>(definition: DEFINITION): DynamicConditionExpression<DEFINITION, never>
    /**
     * Prepares a condition from a filter given at run time, like one received in a request: the definition maps each
     * name of the filter to the column or expression it refers to, and the extension adds rules of yours, functions
     * that receive the value of the filter and return a condition. `withValues(filter)` gives the condition
     */
    dynamicConditionFor<DEFINITION extends Filterable, EXTENSION extends DynamicConditionExtension>(definition: DEFINITION, extension: EXTENSION): DynamicConditionExpression<DEFINITION, EXTENSION>
    dynamicConditionFor(definition: Filterable, extension?: any): any {
        return new DynamicConditionBuilder(this.__sqlBuilder, definition, extension)
    }

    /**
     * The text of a uuid sent to or received from the database. A database that keeps the text of a uuid as it is
     * (a uuid strategy that stores it in a text column) writes it in lower case, as the others give it.
     */
    protected __normalizeUuidText(value: string): string {
        return value
    }
    /**
     * Whether the text of an exact decimal received from that output lacks the decimals the database gives the value,
     * so the ones of its SQL data type complete it: the database writes them in the text (MariaDB, MySQL, PostgreSQL,
     * SQL Server)
     */
    protected __exactDecimalTextLacksTheDecimalsOfTheDatabase(_output: ProjectionOutput): boolean {
        return false
    }
    /**
     * Converts a value received from the database as the type requested for it in the context (`requestedType`): null
     * and undefined give null, and so does an empty string unless `allowEmptyString`. An invalid value of a type the
     * library converts throws (`INVALID_VALUE_RECEIVED_FROM_DATABASE`), and so does an int that doesn't fit a JavaScript
     * number exactly (`PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE`); a value of any other type is returned as it is.
     * Override it to convert a type of yours in every column, and call `super` for the rest
     */
    protected transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext): unknown {
        const requestedType = context.requestedType
        const type = requestedType.type
        if (value == null) {
            return null
        }
        if (value === '' && !this.allowEmptyString) {
            return null
        }
        if (__isEnumClass(requestedType)) {
            return enumValueReceived(value, requestedType)
        }
        if (__isBooleanClass(requestedType)) {
            return booleanFromDB(value, type)
        }
        if (__isIntClass(requestedType)) {
            return intFromDB(value, type)
        }
        if (__isBigintClass(requestedType)) {
            return bigintFromDB(value, type)
        }
        if (__isDoubleClass(requestedType)) {
            return doubleFromDB(value, type)
        }
        if (__isScaledBigIntClass(requestedType)) {
            return scaledBigIntFromDB(value, type, scaleOfScaledBigInt(requestedType))
        }
        if (__isExactDecimalClass(requestedType)) {
            return exactDecimalFromDB(value, requestedType, type, context, this.__exactDecimalTextLacksTheDecimalsOfTheDatabase(context.output))
        }
        if (__isStringClass(requestedType)) {
            return stringFromDB(value, type)
        }
        if (__isUuidClass(requestedType)) {
            if (typeof value === 'string') {
                return this.__normalizeUuidText(value)
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid uuid value received from the db: ' + String(value))
        }
        if (__isLocalDateClass(requestedType)) {
            return localDateFromDB(value, type)
        }
        if (__isLocalTimeClass(requestedType)) {
            return localTimeFromDB(value, type, this.isDatabaseOutsideUtc())
        }
        if (__isLocalDateTimeClass(requestedType)) {
            return localDateTimeFromDB(value, type)
        }
        if (__isPlainDateClass(requestedType)) {
            return plainDateFromDB(value, type, this.databaseTimeZone)
        }
        if (__isPlainYearMonthClass(requestedType) || __isPlainMonthDayClass(requestedType)) {
            return plainYearMonthOrMonthDayFromDB(value, requestedType, type, this.databaseTimeZone)
        }
        if (__isPlainTimeClass(requestedType)) {
            return plainTimeFromDB(value, type, this.databaseTimeZone)
        }
        if (__isPlainDateTimeClass(requestedType)) {
            return plainDateTimeFromDB(value, type, this.databaseTimeZone)
        }
        if (__isInstantClass(requestedType)) {
            return instantFromDB(value, type, this.databaseTimeZone)
        }
        if (__isZonedDateTimeClass(requestedType)) {
            return zonedDateTimeFromDB(value, type, this.__sqlBuilder)
        }
        if (__isDurationClass(requestedType)) {
            return durationFromDB(value, type)
        }
        if (__isAggregatedArrayClass(requestedType)) {
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'This should not happen: something went wrong handling aggregate arrays coming from the database')
        }
        return value
    }
    /**
     * Converts a value sent to the database as the type requested for it in the context (`requestedType`, by default the
     * original one, `originalType`): null and undefined give null, and so does an empty string unless
     * `allowEmptyString`. An invalid value of a type the library converts throws (`INVALID_VALUE_TO_SEND_TO_DATABASE`),
     * and a value of any other type is sent as it is. In the context, `forceTypeCast` says whether the database must
     * receive the type of the parameter, and `setMetadata` keeps what the query runner reads of it. Override it to
     * convert a type of yours in every column, and call `super` for the rest
     */
    protected transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext): unknown {
        const requestedType = context.requestedType
        const type = requestedType.type
        if (value == null) {
            return null
        }
        if (value === '' && !this.allowEmptyString) {
            return null
        }
        if (__isEnumClass(requestedType)) {
            return enumToDB(value, requestedType, type)
        }
        if (__isBooleanClass(requestedType)) {
            return booleanToDB(value, type)
        }
        if (__isIntClass(requestedType)) {
            return intToDB(value, type)
        }
        if (__isBigintClass(requestedType)) {
            return bigintToDB(value, type)
        }
        if (__isDoubleClass(requestedType)) {
            return doubleToDB(value, type)
        }
        if (__isScaledBigIntClass(requestedType)) {
            return scaledBigIntToDB(value, type, scaleOfScaledBigInt(requestedType))
        }
        if (__isDnumDecimalClass(requestedType)) {
            return dnumDecimalToDB(value, type)
        }
        if (__isExactDecimalClass(requestedType)) {
            return exactDecimalToDB(value, type)
        }
        if (__isStringClass(requestedType)) {
            return stringToDB(value, type)
        }
        if (__isUuidClass(requestedType)) {
            if (typeof value === 'string') {
                return this.__normalizeUuidText(value)
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid uuid value to send to the db: ' + String(value))
        }
        if (__isLocalDateClass(requestedType)) {
            return localDateToDB(value, type)
        }
        if (__isLocalTimeClass(requestedType)) {
            return localTimeToDB(value, type, this.isDatabaseOutsideUtc())
        }
        if (__isLocalDateTimeClass(requestedType)) {
            return localDateTimeToDB(value, type)
        }
        if (__isPlainDateClass(requestedType)) {
            return plainDateToDB(value, type)
        }
        if (__isPlainYearMonthClass(requestedType) || __isPlainMonthDayClass(requestedType)) {
            return plainYearMonthOrMonthDayToDB(value, requestedType, type, this.dayOfStoredYearMonths, this.yearOfStoredMonthDays)
        }
        if (__isPlainTimeClass(requestedType)) {
            return plainTimeToDB(value, type)
        }
        if (__isPlainDateTimeClass(requestedType)) {
            return plainDateTimeToDB(value, type)
        }
        if (__isInstantClass(requestedType)) {
            return instantToDB(value, type)
        }
        if (__isZonedDateTimeClass(requestedType)) {
            return zonedDateTimeToDB(value, type, this.__sqlBuilder)
        }
        if (__isDurationClass(requestedType)) {
            if (!isDurationValue(value)) {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid duration value to send to the db: ' + String(value))
            }
            if (!this.isDurationKeptAsInterval(__durationSqlDataTypeOf(context.requestedSqlDataType, requestedType))) {
                return durationIsoText(value, this.durationFractionDigits())
            }
            // An interval of the database: each query runner gives its driver the form it needs
            return value
        }
        if (__isAggregatedArrayClass(requestedType)) {
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'This should not happen: something went wrong handling aggregate arrays, aggregated arrays cannot be sent to the database')
        }
        return value
    }

    /**
     * The digits of the fraction of a second (0 to 9) a duration keeps where it is stored as its ISO 8601 text, the
     * storage the library emulates where the database has no type for it: the ones beyond are truncated, as Temporal's
     * `toString({ fractionalSecondDigits, roundingMode: 'trunc' })` does. All of them by default; fewer take less space,
     * like 3 for milliseconds. A duration a query computes keeps the digits of the database
     */
    protected getDurationFractionDigits(): number {
        return 9
    }

    /** The digits of getDurationFractionDigits, checked */
    private durationFractionDigits(): number {
        const digits = this.getDurationFractionDigits()
        if (!Number.isInteger(digits) || digits < 0 || digits > 9) {
            throw new TsSqlProcessingError({ reason: 'INVALID_CONFIGURATION', name: 'getDurationFractionDigits', value: digits }, 'getDurationFractionDigits must give an integer from 0 to 9, not ' + String(digits))
        }
        return digits
    }

    /**
     * Writes the placeholder of a parameter in the SQL, as the type requested for it in the context: as it is, by
     * default. Override it to change it for a type, like writing a cast, and call `super` for the rest
     */
    protected transformPlaceholder(placeholder: string, _context: TypeAdapterPlaceholderContext): string {
        return placeholder
    }

    /**
     * The SQL of a value as it leaves the database, as the type requested for it in the context: the SQL it receives,
     * unless the connection of a database converts it (SQL Server writes a decimal of a column of the result as its text;
     * PostgreSQL and Oracle with a database outside UTC write a localDateTime or a localTime with its zone). In the
     * context, `comparison` says how the SQL returned compares with the value: `'value'` (the default), `'equality'`,
     * `'columnEquality'` or `'none'`. Override it to convert a type of yours in every column, and call `super` for the rest
     */
    protected transformProjection(sql: string, _context: TypeAdapterProjectionContext): string {
        return sql
    }

    /**
     * Whether the word is a reserved keyword of the database, quoted when it is used as an identifier: override it to
     * add the words of your version of the database or of an extension
     */
    protected isReservedKeyword(word: string): boolean {
        return this.__sqlBuilder._isReservedKeyword(word)

    }
    /** The identifier quoted the way the database quotes one (`"name"`, `` `name` `` or `[name]`) */
    protected forceAsIdentifier(identifier: string): string {
        return this.__sqlBuilder._forceAsIdentifier(identifier)
    }
    /**
     * The identifier written in the SQL: as it is when it is already quoted the way the database quotes one (a table or a
     * column declared `"plan"`, `` `plan` `` or `[plan]`, or a name of several parts with one of them quoted, like
     * `"s"."T"` or `dbo.[Order]`); otherwise quoted when it is a reserved word, or, when `strict`, when it isn't made only
     * of letters, digits and underscores, or, when not `strict`, when it has a character the database doesn't accept in a
     * name without quotes (a space, a quote, a parenthesis, a `#` on MySQL...). `allowReservedKeyword` keeps a reserved word as it is: the name
     * of a function or a procedure called with executeFunction or executeProcedure, which quoted would no longer be the
     * built-in one of that name (SQL Server reads `[upper](@0)` as a function of the user without its schema)
     */
    protected escape(identifier: string, strict: boolean, allowReservedKeyword?: boolean): string {
        if (this.__sqlBuilder._isQuotedIdentifier(identifier)) {
            // Already quoted by the user, the way the database quotes one: written as it is
            return identifier
        }
        if (strict) {
            if (!this.__sqlBuilder._isPlainIdentifier(identifier)) {
                return this.forceAsIdentifier(identifier)
            }
        } else if (!this.__sqlBuilder._isNameWrittenAsItIs(identifier)) {
            return this.forceAsIdentifier(identifier)
        }
        if (!allowReservedKeyword && this.isReservedKeyword(identifier)) {
            return this.forceAsIdentifier(identifier)
        }
        return identifier
    }

}

/** What a `${...}` of `rawFragment` takes: a value source, or a query, of the database of the connection */
export type RawFragmentArg<T extends NSource, DB extends NDB> = HasSource<T> & SameDB<DB> & (AnyValueSource | IExecutableSelectQuery<any, any, any> | IExecutableInsertQuery<any, any> | IExecutableUpdateQuery<any, any> | IExecutableDeleteQuery<any, any>)

/** The properties of the objects of `aggregateAsArray`: value sources, nested objects of them, or tables and views */
export type AggregatedArrayColumns<DB extends NDB> = DataToProject<NWithDB<DB>>
/** The tables and views the properties of `aggregateAsArray` use */
export type SourceOfAggregatedArray<TYPE> = GetDataToProjectSource<TYPE>
