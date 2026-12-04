import { SqlBuildContext } from '../internal/SqlBuildContext.js'
import type { QueryColumns, SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import { connectionClassIdOf, keepNativeSqlDataType, keptNativeSqlDataType } from '../utils/sqlDataTypeNames.js'
import type { InsertExpression } from '../expressions/insert.js'
import type { UpdateExpression } from '../expressions/update.js'
import type { DeleteExpression } from '../expressions/delete.js'
import type { NoTableOrViewRequired, ITableOrView, ITable, SameDB, HasSource, ForUseInLeftJoin, AnyTableOrView } from '../utils/ITableOrView.js'
import type { SelectExpression, SelectExpressionFromNoTable, SelectGroupByCheck, SubSelectExpression } from '../expressions/select.js'
import type { DataTypeClass, ProjectionOutput, SqlDataType, TypeAdapter, DefaultTypeAdapter, TypeAdapterPlaceholderContext, TypeAdapterProjectionContext, TypeAdapterValueFromDBContext, TypeAdapterValueToDBContext } from '../TypeAdapter.js'
import type { QueryRunner } from '../queryRunners/QueryRunner.js'
import type { IConnection } from '../utils/IConnection.js'
import type { FragmentBuilder0, FragmentBuilder1, FragmentBuilder2, FragmentBuilder3, FragmentBuilder4, FragmentBuilder5, FragmentBuilder0IfValue, FragmentBuilder1IfValue, FragmentBuilder2IfValue, FragmentBuilder3IfValue, FragmentBuilder4IfValue, FragmentBuilder5IfValue, FragmentBuilderMaybeOptional0, FragmentBuilderMaybeOptional1, FragmentBuilderMaybeOptional2, FragmentBuilderMaybeOptional3, FragmentBuilderMaybeOptional4, FragmentBuilderMaybeOptional5 } from '../expressions/fragment.js'
import { InsertQueryBuilder } from '../queryBuilders/InsertQueryBuilder.js'
import { UpdateQueryBuilder } from '../queryBuilders/UpdateQueryBuilder.js'
import { DeleteQueryBuilder } from '../queryBuilders/DeleteQueryBuilder.js'
import { __createAggregateFunction0, __createAggregateFunction1, __createAggregateFunction1or2, __createAggregateValueAsArray, __createConst, __createFunctionCall, __createIfValueAlwaysNoop, __createRawFragment, __createStatic0, __createStatic1, __createStaticBoolean, __createTableOrViewRawFragment, __asNodeValueSource } from '../typeSystem/valueSourceFactory.js'
import { SelectQueryBuilder } from '../queryBuilders/SelectQueryBuilder.js'
import { TsSqlError, TsSqlProcessingError, TsSqlQueryExecutionError, QueryExecutionSource } from '../TsSqlError.js'
import { FragmentQueryBuilder, FragmentFunctionBuilder, FragmentFunctionBuilderIfValue, FragmentFunctionBuilderMaybeOptional } from '../queryBuilders/FragmentQueryBuilder.js'
import { connection, source, transactionIsolationLevel, valueType } from '../utils/symbols.js'
import { callDeferredFunctions, callDeferredFunctionsStoppingOnError, isPromise } from '../utils/PromiseUtils.js'
import type { DynamicConditionExtension, DynamicConditionExpression, Filterable } from '../expressions/dynamicConditionUsingFilters.js'
import { DynamicConditionBuilder } from '../queryBuilders/DynamicConditionBuilder.js'
import type { RawFragment } from '../utils/RawFragment.js'
import type { CustomizedTableOrView } from '../utils/tableOrViewUtils.js'
import { __setQueryMetadata, __unnamedResultColumn } from '../queryBuilders/AbstractQueryBuilder.js'
import type { NAggregate, NDB, NNoTableOrViewRequired, NNotNestedAggregate, NSource, NWithDB } from '../utils/sourceName.js'
import type { DataToProject, GetDataToProjectSource } from '../complexProjections/dataToProject.js'
import type { ResultObjectValuesForAggregatedArray } from '../complexProjections/resultWithOptionalsAsUndefined.js'
import type { ResultObjectValuesProjectedAsNullableForAggregatedArray } from '../complexProjections/resultWithOptionalsAsNull.js'
import { __isAggregatedArrayClass, __isBigintClass, __isBooleanClass, __isDoubleClass, __isDnumDecimalClass, __isEnumClass, __valuesOfEnumClass, __isExactDecimalClass, __isScaledBigIntClass, __scaleOfScaledBigIntClass, __isIntClass, __isLocalDateClass, __isLocalDateTimeClass, __isLocalTimeClass, __isPlainDateClass, __isPlainMonthDayClass, __isPlainYearMonthClass, __isPlainDateTimeClass, __isPlainTimeClass, __isStringClass, __isDurationClass, __isInstantClass, __isUuidClass, __isZonedDateTimeClass } from '../typeSystem/dataTypeQuestions.js'
import { __durationSqlDataTypeOf } from '../typeSystem/dataTypes.js'
import { parseUtcDateTimeText } from '../utils/utcDateTimeText.js'
import type { CombinedOptionalityOfUnion, OptionalType } from '../typeSystem/valueSource.js'
import type { AnyValueSource, IExecutableDeleteQuery, IExecutableInsertQuery, IExecutableSelectQuery, IExecutableUpdateQuery, ValueSourceOf, TypedValueSource } from '../typeSystem/valueSource.js'
import type { DataTypeName, DataTypeOfName, DataTypeValueOfName, DataTypeValueSourceOfName, DataTypeFragmentOfName } from '../typeSystem/dataTypeNames.js'
import { DoubleType, IntType } from '../typeSystem/number.js'
import type { IAnyAdditiveValueSource } from '../typeSystem/numeric.js'
import type { IAnyComparableValueSource } from '../typeSystem/comparable.js'
import type { AggregatedArrayProjectableAsNullableType, AggregatedArrayType } from '../typeSystem/aggregatedArrays.js'
import { Argument } from '../typeSystem/arguments.js'
import type { AnyTypeClass, IValueSource, IValueWithType, OptionalityOf, RemapValueSourceTypeWithOptionalType, SourceOf, TypeClass, ValueSource, ValueTypeOf } from '../typeSystem/base.js'
import type { NullableType } from '../typeSystem/nullable.js'
import { type AlwaysIfValueSource, type IfValueSource, BooleanConditionType, BooleanType } from '../typeSystem/logical.js'
import type { FragmentExpression } from '../typeSystem/fragments.js'
import { LocalDateTimeType, LocalTimeType, LocalDateType } from '../typeSystem/localDates.js'
import { __temporal, type IntOfQuery, type TemporalDurationLike, type TemporalDurationLikeOfQuery, type TemporalPlainDateTime } from '../typeSystem/temporal.js'
import { PlainDateTimeType, PlainDateType, PlainTimeType } from '../typeSystem/plainDates.js'
import { InstantType, __instantFromEpoch } from '../typeSystem/instants.js'
import { parseInstantText, parsePlainDateTimeText, parseStoredZonedDateTimeText, parseZonedDateTimeText, plainDateTimeOfUtcDate, zonedDateTimeText } from '../utils/plainDateTimeText.js'
import { durationIsoText, durationOfArgument, durationOfReceivedValue, isDurationValue } from '../utils/durationValues.js'
import { DurationType, __durationArgument } from '../typeSystem/durations.js'
import { durationFieldNames } from '../nodes/durationOfFields.js'
import { isValueSource } from '../nodes/NodeStrategy.js'
import { dayOfStoredYearMonthsOf, yearOfStoredMonthDaysOf } from '../utils/temporalReference.js'
import type { NumberType } from '../typeSystem/number.js'
import type { BigintType } from '../typeSystem/bigint.js'
import type { StringDecimalType } from '../typeSystem/decimals.js'
import type { StringType } from '../typeSystem/strings.js'
import { __dataTypeClassFrom } from '../typeSystem/dataTypeClasses.js'
// Registers the data types of the library (the only module with side effects)
import '../typeSystem/registerDataTypes.js'
import { __typeClassOf } from '../typeSystem/valueSourceFactory.js'
import { __adaptedTypeClassOf, __keptClassOf, __computedClassOf } from '../nodes/adaptedTypeClass.js'
import { NextTypeAdapter } from '../internal/TypeAdapterContextImpl.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'
import { __inCreation } from '../utils/inCreation.js'
import { decimalsOfSqlDataType, dnumOfText, exactDecimalTextWithDecimals, isDnumValue, scaledDigitsOfText, textOfDnum, textOfScaledDigits } from '../utils/exactDecimalValues.js'

// The texts of a number read from or sent to the database, and of an identifier that needs no quotes
const integerText = /^(-?\d+)$/
const integerTextWithZeroFraction = /^-?\d+(\.0+)?$/
const zeroFraction = /\.0+$/
const doubleText = /^(-?(\d+(\.\d+)?|\.\d+)([eE][-+]?\d+)?|NaN|-?Infinity)$/
const decimalText = /^-?(\d+(\.\d+)?|\.\d+)$/
const plainIdentifier = /^[a-zA-Z_][a-zA-Z0-9_]*$/

export abstract class AbstractConnection<DB extends NDB> implements IConnection<DB> {
    [connection]!: DB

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
        this.defaultTypeAdapter = this as any // transform protected methods to public
        sqlBuilder._defaultTypeAdapter = this.defaultTypeAdapter
        sqlBuilder._nextTypeAdapter = new NextTypeAdapter(this.defaultTypeAdapter)
        this.__sqlBuilder = sqlBuilder
        this.queryRunner = queryRunner
        sqlBuilder._queryRunner = queryRunner
        sqlBuilder._connectionConfiguration = this as any // transform protected methods to public
    }

    private beforeCommit?: Array<() => void | Promise<void>> | null | undefined
    private onCommit?: Array<() => void | Promise<void>> | null | undefined
    private onRollback?: Array<() => void | Promise<void>> | null | undefined
    private transactionMetadata?: Map<unknown, unknown> | undefined
    private beforeCommitStack?: Array<Array<() => void | Promise<void>> | null | undefined> | undefined
    private onCommitStack?: Array<Array<() => void | Promise<void>> | null | undefined> | undefined
    private onRollbackStack?: Array<Array<() => void | Promise<void>> | null | undefined> | undefined
    private transactionMetadataStack?: Array<Map<unknown, unknown> | undefined> | undefined

    private pushTransactionStack() {
        // A null list is the one being executed (its functions are running): a transaction begun from one of them
        // saves it too, so it gets its own lists and the null is restored when it ends
        if (this.onCommit !== undefined || this.onCommitStack || this.onRollback !== undefined || this.onRollbackStack || this.beforeCommit !== undefined || this.beforeCommitStack || this.transactionMetadata || this.transactionMetadataStack) {
            if (!this.beforeCommitStack) {
                this.beforeCommitStack = []
            }
            this.beforeCommitStack.push(this.beforeCommit)
            this.beforeCommit = undefined

            if (!this.onCommitStack) {
                this.onCommitStack = []
            }
            this.onCommitStack.push(this.onCommit)
            this.onCommit = undefined

            if (!this.onRollbackStack) {
                this.onRollbackStack = []
            }
            this.onRollbackStack.push(this.onRollback)
            this.onRollback = undefined

            if (!this.transactionMetadataStack) {
                this.transactionMetadataStack = []
            }
            this.transactionMetadataStack.push(this.transactionMetadata || undefined)
            this.transactionMetadata = undefined
        }
    }

    private popTransactionStack() {
        if (this.beforeCommitStack) {
            this.beforeCommit = this.beforeCommitStack.pop()
            if (this.beforeCommitStack.length <= 0) {
                this.beforeCommitStack = undefined
            }
        } else {
            this.beforeCommit = undefined
        }
        if (this.onCommitStack) {
            this.onCommit = this.onCommitStack.pop()
            if (this.onCommitStack.length <= 0) {
                this.onCommitStack = undefined
            }
        } else {
            this.onCommit = undefined
        }
        if (this.onRollbackStack) {
            this.onRollback = this.onRollbackStack.pop()
            if (this.onRollbackStack.length <= 0) {
                this.onRollbackStack = undefined
            }
        } else {
            this.onRollback = undefined
        }
        if (this.transactionMetadataStack) {
            this.transactionMetadata = this.transactionMetadataStack.pop()
            if (this.transactionMetadataStack.length <= 0) {
                this.transactionMetadataStack = undefined
            }
        } else {
            this.transactionMetadata = undefined
        }
    }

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
        if (!this.isTransactionActive()) {
            throw new TsSqlProcessingError( { reason: 'NOT_IN_TRANSACTION' }, 'There is no open transaction')
        }
        if (this.onRollback === null) {
            throw new TsSqlProcessingError( { reason: 'NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED' }, 'You cannot call executeBeforeNextCommit inside an executeAfterNextRollback')
        }
        if (this.onCommit === null) {
            throw new TsSqlProcessingError( { reason: 'NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED' }, 'You cannot call executeBeforeNextCommit inside an executeAfterNextCommit')
        }
        if (this.beforeCommit === null) {
            throw new TsSqlProcessingError( { reason: 'NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED' }, 'You cannot call executeBeforeNextCommit inside an executeBeforeNextCommit')
        }
        if (!this.beforeCommit) {
            this.beforeCommit = []
        }
        this.beforeCommit.push(fn)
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
        if (!this.isTransactionActive()) {
            throw new TsSqlProcessingError( { reason: 'NOT_IN_TRANSACTION' }, 'There is no open transaction')
        }
        if (this.onRollback === null) {
            throw new TsSqlProcessingError( { reason: 'NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED' }, 'You cannot call executeAfterNextCommit inside an executeAfterNextRollback')
        }
        if (this.onCommit === null) {
            throw new TsSqlProcessingError( { reason: 'NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED' }, 'You cannot call executeAfterNextCommit inside an executeAfterNextCommit')
        }
        if (!this.onCommit) {
            this.onCommit = []
        }
        this.onCommit.push(fn)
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
        if (!this.isTransactionActive()) {
            throw new TsSqlProcessingError( { reason: 'NOT_IN_TRANSACTION' }, 'There is no open transaction')
        }
        if (this.onRollback === null) {
            throw new TsSqlProcessingError( { reason: 'NESTED_DEFERRING_IN_TRANSACTION_NOT_SUPPORTED' }, 'You cannot call executeAfterNextRollback inside an executeAfterNextRollback')
        }
        if (!this.onRollback) {
            this.onRollback = []
        }
        this.onRollback.push(fn)
    }

    /**
     * A map that belongs to the transaction that is running, to share values between the code that runs in it: it
     * starts empty when the transaction begins and is discarded when it ends. It throws when there is no transaction
     * open (`NOT_IN_TRANSACTION`)
     */
    getTransactionMetadata(): Map<unknown, unknown> {
        if (!this.isTransactionActive()) {
            throw new TsSqlProcessingError( { reason: 'NOT_IN_TRANSACTION' }, 'There is no open transaction')
        }
        if (!this.transactionMetadata) {
            this.transactionMetadata = new Map()
        }
        return this.transactionMetadata
    }

    /**
     * Runs the function in a transaction: it begins the transaction, commits it when the function finishes and resolves
     * with the value the function returned; when the function or the commit fails, it rolls the transaction back and
     * rejects with the error. Await every query inside the function. The isolation level is one made by
     * `isolationLevel` of this connection. While another transaction is open it rejects
     * (`NESTED_TRANSACTION_NOT_SUPPORTED`), unless the query runner allows nested transactions
     */
    transaction<T>(fn: () => T | Promise<T>, isolationLevel?: TransactionIsolationLevel<DB>): Promise<T> {
        const source = new QueryExecutionSource('Transaction executed at')
        if (this.isTransactionActive() && !this.queryRunner.nestedTransactionsSupported) {
            return this.queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, { reason: 'NESTED_TRANSACTION_NOT_SUPPORTED' }, 'Nested transactions not supported'))
        }
        const opts: any = isolationLevel || []
        const executionParams = __setQueryMetadata(source, opts, this.__sqlBuilder, [])
        try {
            return this.queryRunner.executeInTransaction<T>(() => {
                this.pushTransactionStack()
                try {
                    const result = this.queryRunner.createResolvedPromise(fn())
                    return result.then((fnResult) => {
                        const beforeCommit = this.beforeCommit
                        this.beforeCommit = null
                        return callDeferredFunctionsStoppingOnError('before next commit', beforeCommit, fnResult, source)
                    }).catch( (e) => {
                        if (e instanceof TsSqlQueryExecutionError) {
                            throw e.attachTransactionSource(source)
                        } else if (this.queryRunner.isSqlError(e)) {
                            throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e).attachTransactionSource(source)
                        } else {
                            throw e
                        }
                    })
                } catch (e) {
                    // A body that throws SYNCHRONOUSLY (a non-async callback) must still
                    // leave through a REJECTED PROMISE, never through a synchronous throw:
                    // `executeInTransaction`'s contract is `fn: () => Promise<T>` and every
                    // query runner calls `fn()` bare, so a synchronous throw escapes past
                    // the rollback (managed runners) or past the cleanup that clears the
                    // driver's transaction handle (postgres.js / bun), leaving the
                    // transaction open — the next one then fails as a nested transaction.
                    // Rejecting instead routes this body through the very same path an
                    // async body's rejection takes, including `popTransactionStack()` at
                    // the tail of the chain below.
                    let error
                    if (e instanceof TsSqlQueryExecutionError) {
                        error = e.attachTransactionSource(source)
                    } else if (this.queryRunner.isSqlError(e)) {
                        error = new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e).attachTransactionSource(source)
                    } else {
                        error = e
                    }
                    return this.queryRunner.createRejectedPromise<T>(error)
                }
            }, this.queryRunner, executionParams).then((result) => {
                const onCommit = this.onCommit
                this.onCommit = null
                return callDeferredFunctions<T>('after next commit', onCommit, result, source)
            }, (e) => {
                let throwError
                if (e instanceof TsSqlQueryExecutionError) {
                    throwError = e.attachTransactionSource(source)
                } else if (this.queryRunner.isSqlError(e)) {
                    throwError = new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e).attachTransactionSource(source)
                } else {
                    throwError = e
                }
                const onRollback = this.onRollback
                this.onRollback = null
                return callDeferredFunctions<any>('after next rollback', onRollback, undefined, source, e, throwError)
            }).then((result) => {
                // Not `.finally`: it swallows rejections on synchronous-promise (fluffynuts/synchronous-promise#53).
                this.popTransactionStack()
                return result
            }, (e) => {
                this.popTransactionStack()
                throw e
            })
        } catch (e) {
            if (e instanceof TsSqlQueryExecutionError) {
                return this.queryRunner.createRejectedPromise(e.attachTransactionSource(source))
            } else if (this.queryRunner.isSqlError(e)) {
                return this.queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e).attachTransactionSource(source))
            } else {
                return this.queryRunner.createRejectedPromise(e)
            }
        }
    }

    /**
     * Begins a transaction, which `commit()` or `rollback()` ends: nothing rolls it back for you. The isolation level
     * is one made by `isolationLevel` of this connection. It rejects while another transaction is open
     * (`NESTED_TRANSACTION_NOT_SUPPORTED`, unless the query runner allows nested transactions), and with a query runner
     * that only manages a transaction with `transaction(fn)` (`LOW_LEVEL_TRANSACTION_NOT_SUPPORTED`)
     */
    beginTransaction(isolationLevel?: TransactionIsolationLevel<DB>): Promise<void> {
        const source = new QueryExecutionSource('Query executed at')
        if (!this.queryRunner.lowLevelTransactionManagementSupported) {
            return this.queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, { reason: 'LOW_LEVEL_TRANSACTION_NOT_SUPPORTED' }, 'This query runner only supports a transaction with connection.transaction(fn)'))
        }
        if (this.isTransactionActive() && !this.queryRunner.nestedTransactionsSupported) {
            return this.queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, { reason: 'NESTED_TRANSACTION_NOT_SUPPORTED' }, 'Nested transactions not supported'))
        }
        const opts: any = isolationLevel || []
        const executionParams = __setQueryMetadata(source, opts, this.__sqlBuilder, [])
        try {
            return this.queryRunner.executeBeginTransaction(executionParams).then((result) => {
                this.pushTransactionStack()
                return result
            }, (e) => {
                if (e instanceof TsSqlQueryExecutionError) {
                    throw e.attachTransactionSource(source)
                } else if (this.queryRunner.isSqlError(e)) {
                    throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e).attachTransactionSource(source)
                } else {
                    throw e
                }
            })
        } catch (e) {
            if (e instanceof TsSqlQueryExecutionError) {
                return this.queryRunner.createRejectedPromise(e.attachTransactionSource(source))
            } else if (this.queryRunner.isSqlError(e)) {
                return this.queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e).attachTransactionSource(source))
            } else {
                return this.queryRunner.createRejectedPromise(e)
            }
        }
    }
    /**
     * Commits the open transaction: the functions of `executeBeforeNextCommit` run first (when one fails, the
     * transaction is rolled back and the commit rejects with its error), and the ones of `executeAfterNextCommit`
     * after. A commit that fails leaves the transaction open. It rejects when there is no transaction open
     * (`NOT_IN_TRANSACTION`)
     */
    commit(): Promise<void> {
        const source = new QueryExecutionSource('Query executed at')
        if (!this.isTransactionActive()) {
            return this.queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, { reason: 'NOT_IN_TRANSACTION' }, 'There is no open transaction'))
        }
        const opts: any = []
        const executionParams = __setQueryMetadata(source, opts, this.__sqlBuilder, [])
        // A commit that fails leaves the transaction open, but once it's done the transaction has ended, even when a function of after next commit fails
        let committed = false
        const popWhenCommitted = (e: unknown) => {
            if (committed) {
                this.popTransactionStack()
            }
            throw e
        }
        try {
            const beforeCommit = this.beforeCommit
            if (beforeCommit) {
                this.beforeCommit = null
                let result
                try {
                    result = callDeferredFunctionsStoppingOnError('before next commit', beforeCommit, undefined, source)
                } catch (e) {
                    return this.__rollbackAfterFailedBeforeCommit(e)
                }
                if (isPromise(result)) {
                    return result.catch((e) => this.__rollbackAfterFailedBeforeCommit(e)).then(() => {
                        try {
                            return this.queryRunner.executeCommit(executionParams).then(() => {
                                committed = true
                                const onCommit = this.onCommit
                                this.onCommit = null
                                return callDeferredFunctions('after next commit', onCommit, undefined, source)
                            }, (e) => {
                                // Transaction only closed when commit successful, in case of error there is still an open transaction
                                // No rollback yet, then no executeAfterNextRollback will be executed
                                if (e instanceof TsSqlQueryExecutionError) {
                                    throw e
                                } else if (this.queryRunner.isSqlError(e)) {
                                    throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
                                } else {
                                    throw e
                                }
                            })
                        } catch (e) {
                            if (e instanceof TsSqlQueryExecutionError) {
                                throw e
                            } else if (this.queryRunner.isSqlError(e)) {
                                throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
                            } else {
                                throw e
                            }
                        }
                    }).then(() => {
                        this.popTransactionStack()
                    }, popWhenCommitted)
                }
            }
            return this.queryRunner.executeCommit(executionParams).then(() => {
                committed = true
                const onCommit = this.onCommit
                this.onCommit = null
                return callDeferredFunctions('after next commit', onCommit, undefined, source)
            }, (e) => {
                // Transaction only closed when commit successful, in case of error there is still an open transaction
                // No rollback yet, then no executeAfterNextRollback will be executed
                if (e instanceof TsSqlQueryExecutionError) {
                    throw e
                } else if (this.queryRunner.isSqlError(e)) {
                    throw new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
                } else {
                    throw e
                }
            }).then(() => {
                this.popTransactionStack()
            }, popWhenCommitted)
        } catch (e) {
            if (e instanceof TsSqlQueryExecutionError) {
                return this.queryRunner.createRejectedPromise(e)
            } else if (this.queryRunner.isSqlError(e)) {
                return this.queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e))
            } else {
                return this.queryRunner.createRejectedPromise(e)
            }
        }
    }
    /**
     * A function of before next commit is part of the transaction, so when it fails the
     * transaction is rolled back, as `transaction(fn)` does.
     */
    private __rollbackAfterFailedBeforeCommit(error: unknown): Promise<void> {
        return this.rollback().then(() => {
            throw error
        }, (rollbackError) => {
            // SynchronousPromise also calls this function when the one above throws the error
            if (rollbackError !== error && error instanceof TsSqlQueryExecutionError) {
                if (rollbackError instanceof TsSqlQueryExecutionError && rollbackError.errorReason.reason === 'ERROR_EXECUTING_DEFERRED_IN_TRANSACTION') {
                    error.attachAdditionalError(rollbackError, 'after next rollback')
                } else {
                    error.attachRollbackError(rollbackError)
                }
            }
            throw error
        })
    }
    /**
     * Rolls back the open transaction, and then runs the functions of `executeAfterNextRollback`. It rejects when there
     * is no transaction open (`NOT_IN_TRANSACTION`)
     */
    rollback(): Promise<void> {
        const source = new QueryExecutionSource('Query executed at')
        if (!this.isTransactionActive()) {
            return this.queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, { reason: 'NOT_IN_TRANSACTION' }, 'There is no open transaction'))
        }
        const opts: any = []
        const executionParams = __setQueryMetadata(source, opts, this.__sqlBuilder, [])
        try {
            return this.queryRunner.executeRollback(executionParams).then(() => {
                const onRollback = this.onRollback
                this.onRollback = null
                return callDeferredFunctions('after next rollback', onRollback, undefined, source)
            }, (e) => {
                let throwError
                if (e instanceof TsSqlQueryExecutionError) {
                    throwError = e
                } else if (this.queryRunner.isSqlError(e)) {
                    throwError = new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e)
                } else {
                    throwError = e
                }
                const onRollback = this.onRollback
                this.onRollback = null
                return callDeferredFunctions('after next rollback', onRollback, undefined, source, e, throwError)
            }).then((result) => {
                // Not `.finally`: it swallows rejections on synchronous-promise (fluffynuts/synchronous-promise#53).
                this.popTransactionStack()
                return result
            }, (e) => {
                this.popTransactionStack()
                throw e
            })
        } catch (e) {
            if (e instanceof TsSqlQueryExecutionError) {
                return this.queryRunner.createRejectedPromise(e)
            } else if (this.queryRunner.isSqlError(e)) {
                return this.queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, this.__sqlBuilder._queryRunner.getErrorReason(e), e))
            } else {
                return this.queryRunner.createRejectedPromise(e)
            }
        }
    }
    /** Whether a transaction is open in this connection, as its query runner says */
    isTransactionActive(): boolean {
        return this.queryRunner.isTransactionActive()
    }

    /** Starts an insert into the table. Each method of the query returns a new query */
    insertInto<T extends ITable<any>>(table: T & SameDB<DB>): InsertExpression<T, NoTableOrViewRequired<DB> | T> {
        return new InsertQueryBuilder(this.__sqlBuilder, table) as any
    }
    /**
     * Starts an update of the table. It needs a `where`: without one it doesn't compile, and a `where` that ends up
     * empty (its conditions had no value) rejects when executed (`MISSING_WHERE`); `updateAllowingNoWhere` changes
     * every row. Each method of the query returns a new query
     */
    update<T extends ITable<any>>(table: T & SameDB<DB>): UpdateExpression<T, NoTableOrViewRequired<DB> | T, undefined, 'where required', 'no sets', 'no from or join'> {
        return new UpdateQueryBuilder(this.__sqlBuilder, table, false) as any
    }
    /**
     * Starts an update of the table that may have no `where`: without one, it changes every row. Each method of the
     * query returns a new query
     */
    updateAllowingNoWhere<T extends ITable<any>>(table: T & SameDB<DB>): UpdateExpression<T, NoTableOrViewRequired<DB> | T, undefined, 'where optional', 'no sets', 'no from or join'> {
        return new UpdateQueryBuilder(this.__sqlBuilder, table, true) as any
    }
    /**
     * Starts a delete from the table. It needs a `where`: without one it doesn't compile, and a `where` that ends up
     * empty (its conditions had no value) rejects when executed (`MISSING_WHERE`); `deleteAllowingNoWhereFrom` deletes
     * every row. Each method of the query returns a new query
     */
    deleteFrom<T extends ITable<any>>(table: T & SameDB<DB>): DeleteExpression<T, NoTableOrViewRequired<DB> | T, 'where required', 'no using or join'> {
        return new DeleteQueryBuilder(this.__sqlBuilder, table, false) as any
    }
    /**
     * Starts a delete from the table that may have no `where`: without one, it deletes every row. Each method of the
     * query returns a new query
     */
    deleteAllowingNoWhereFrom<T extends ITable<any>>(table: T & SameDB<DB>): DeleteExpression<T, NoTableOrViewRequired<DB> | T, 'where optional', 'no using or join'> {
        return new DeleteQueryBuilder(this.__sqlBuilder, table, true) as any
    }
    /** Starts a select from the table or view; the joins add more. Each method of the query returns a new query */
    selectFrom<T extends ITableOrView<any>>(table: T & SameDB<DB>): SelectExpression<T, NoTableOrViewRequired<DB>, never, undefined, undefined> {
        return new SelectQueryBuilder(this.__sqlBuilder, [table], false) as any // cast to any to improve typescript performace
    }
    /**
     * Starts a `select distinct` from the table or view: the rows of the result without duplicates. Each method of the
     * query returns a new query
     */
    selectDistinctFrom<T extends ITableOrView<any>>(table: T & SameDB<DB>): SelectExpression<T, NoTableOrViewRequired<DB>, 'distinct', undefined, undefined> {
        return new SelectQueryBuilder(this.__sqlBuilder, [table], true) as any // cast to any to improve typescript performace
    }
    /**
     * Starts a select without a table, of values that need none, like `currentDate()`. Each method of the query returns
     * a new query
     */
    selectFromNoTable(): SelectExpressionFromNoTable<NoTableOrViewRequired<DB>> {
        return new SelectQueryBuilder(this.__sqlBuilder, [], false) as any // cast to any to improve typescript performace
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
        const result = new SelectQueryBuilder(this.__sqlBuilder, [], false)
        result.__subSelectUsing = tables
        return result as any // cast to any to improve typescript performace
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
        const result = new SelectQueryBuilder(this.__sqlBuilder, [], true)
        result.__subSelectUsing = tables
        return result as any // cast to any to improve typescript performace
    }

    // `default()` is declared on each concrete connection whose dialect
    // accepts the DEFAULT keyword as a value expression in INSERT VALUES /
    // UPDATE SET / ON CONFLICT DO UPDATE SET (PostgreSQL, MariaDB, MySQL,
    // Oracle, SQL Server, NoopDB). It is absent on SqliteConnection:
    // SQLite's grammar rejects DEFAULT in those positions (it is only
    // allowed in CREATE TABLE / ALTER TABLE column definitions — see
    // https://www.sqlite.org/lang_insert.html). Omit the column from the
    // insert/update instead; SQLite will apply the DDL default
    // automatically. The implementation is duplicated rather than declared
    // here as `protected` so that on SqliteConnection callers get a clean
    // "Property 'default' does not exist on type ..." TS error instead of
    // the confusing "Property 'default' is protected ..." that a
    // visibility-narrowed inherited method would produce.

    /** The number π, a double */
    pi(): ValueSource<NNoTableOrViewRequired<DB>, DoubleType, 'required'>
    pi(): any {
        return __createStatic0('_pi', DoubleType, 'required')
    }
    /** A random double from 0 to 1, 1 excluded */
    random(): ValueSource<NNoTableOrViewRequired<DB>, DoubleType, 'required'>
    random(): any {
        return __createStatic0('_random', DoubleType, 'required')
    }
    /**
     * The date of today in the database, a localDate. On SQLite, with a strategy of dates that isn't `localdate`, the
     * day in UTC unless `sqliteRunsInApplicationTimeZone`
     */
    currentDate(): ValueSource<NNoTableOrViewRequired<DB>, LocalDateType, 'required'>
    currentDate(): any {
        return __createStatic0('_currentDate', LocalDateType, 'required')
    }
    /** The time of the day now in the database, a localTime */
    currentTime(): ValueSource<NNoTableOrViewRequired<DB>, LocalTimeType, 'required'>
    currentTime(): any {
        return __createStatic0('_currentTime', LocalTimeType, 'required')
    }
    /** The date and time of now in the database, a localDateTime: the same as `currentTimestamp()` */
    currentDateTime(): ValueSource<NNoTableOrViewRequired<DB>, LocalDateTimeType, 'required'>
    currentDateTime(): any {
        return __createStatic0('_currentTimestamp', LocalDateTimeType, 'required')
    }
    /** The date and time of now in the database, a localDateTime: the same as `currentDateTime()` */
    currentTimestamp(): ValueSource<NNoTableOrViewRequired<DB>, LocalDateTimeType, 'required'>
    currentTimestamp(): any {
        return __createStatic0('_currentTimestamp', LocalDateTimeType, 'required')
    }
    /** The date of today in the database, as a Temporal.PlainDate: what `currentDate()` gives, as a plainDate */
    currentPlainDate(): ValueSource<NNoTableOrViewRequired<DB>, PlainDateType, 'required'>
    currentPlainDate(): any {
        return __createStatic0('_currentDate', PlainDateType, 'required')
    }
    /** The time of now in the database, as a Temporal.PlainTime: what `currentTime()` gives, as a plainTime */
    currentPlainTime(): ValueSource<NNoTableOrViewRequired<DB>, PlainTimeType, 'required'>
    currentPlainTime(): any {
        return __createStatic0('_currentTime', PlainTimeType, 'required')
    }
    /**
     * The date and time of now in the database, as a Temporal.PlainDateTime: what `currentDateTime()` gives, as a
     * plainDateTime, in the zone of the database
     */
    currentPlainDateTime(): ValueSource<NNoTableOrViewRequired<DB>, PlainDateTimeType, 'required'>
    currentPlainDateTime(): any {
        return __createStatic0('_currentPlainDateTime', PlainDateTimeType, 'required')
    }
    /**
     * The instant of now in the database, as a Temporal.Instant: Temporal's `Temporal.Now.instant()`, with the digits of
     * the fraction of a second the database gives
     */
    currentInstant(): ValueSource<NNoTableOrViewRequired<DB>, InstantType, 'required'>
    currentInstant(): any {
        return __createStatic0('_currentInstant', InstantType, 'required')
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
        return this.const(value as any, 'duration')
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
    const<TYPE extends NullableType<any>>(value: ValueTypeOf<TYPE>, type: TypeClass<TYPE>, adapter?: TypeAdapter): ValueSource<NNoTableOrViewRequired<DB>, TYPE, 'required'>
    const(value: any, type: string | AnyTypeClass, adapter?: TypeAdapter): any { // Returns any to avoid: Type instantiation is excessively deep and possibly infinite.ts(2589)
        return __createConst(value, __adaptedTypeClassOf(__dataTypeClassFrom(type), adapter), 'required')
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
    optionalConst<TYPE extends NullableType<any>>(value: ValueTypeOf<TYPE> | null | undefined, type: TypeClass<TYPE>, adapter?: TypeAdapter): ValueSource<NNoTableOrViewRequired<DB>, TYPE, 'optional'>
    optionalConst(value: any, type: string | AnyTypeClass, adapter?: TypeAdapter): any { // Returns any to avoid: Type instantiation is excessively deep and possibly infinite.ts(2589)
        return __createConst(value, __adaptedTypeClassOf(__dataTypeClassFrom(type), adapter), 'optional')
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
        return __createStatic1('_exists', select, BooleanConditionType, 'required')
    }
    /**
     * Whether the select returns no row (`not exists`): its columns don't matter. Usually a select started with
     * `subSelectUsing`, which refers to the row of the outer query
     */
    notExists<SELECT extends IExecutableSelectQuery<any, any, any> & SameDB<DB>>(select: SELECT & SelectGroupByCheck<SELECT>): ValueSource<SELECT[typeof source], BooleanType, 'required'> {
        return __createStatic1('_notExists', select, BooleanConditionType, 'required')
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
            return this.__rejectExecution(source, e, query)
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
    protected executeFunction<TYPE extends NullableType<any>>(functionName: string, params: readonly ValueSourceOf<NNoTableOrViewRequired<DB>>[], returnType: TypeClass<TYPE>, required: 'required', adapter?: TypeAdapter): Promise<ValueTypeOf<TYPE>>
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
    protected executeFunction<TYPE extends NullableType<any>>(functionName: string, params: readonly ValueSourceOf<NNoTableOrViewRequired<DB>>[], returnType: TypeClass<TYPE>, required: 'optional', adapter?: TypeAdapter): Promise<ValueTypeOf<TYPE> | null>
    protected executeFunction(functionName: string, params: readonly ValueSourceOf<NNoTableOrViewRequired<DB>>[], returnType: string | AnyTypeClass, required: string, adapter?: TypeAdapter): Promise<any> {
        const source = new QueryExecutionSource('Query executed at')
        let query: string | undefined
        try {
            const typeClass = __dataTypeClassFrom(returnType)
            const type = typeClass.type
            const functionCall = __createFunctionCall(functionName, params as readonly AnyValueSource[], __adaptedTypeClassOf(typeClass, adapter), required === 'optional' ? 'optional' : 'required')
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
            return this.__rejectExecution(source, e, query)
        }
    }

    /**
     * Same rule as the execute methods of the query builders: the failure goes through the
     * promise, and an error that isn't of the library while building the call comes from
     * the code of the application, so it arrives as it is.
     */
    private __rejectExecution(source: QueryExecutionSource, error: unknown, query: string | undefined): Promise<any> {
        const queryRunner = this.__sqlBuilder._queryRunner
        if (query === undefined && !(error instanceof TsSqlError)) {
            return queryRunner.createRejectedPromise(error)
        }
        return queryRunner.createRejectedPromise(new TsSqlQueryExecutionError(source, queryRunner.getErrorReason(error), error))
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
    fragmentWithType<TYPE extends NullableType<any>>(type: TypeClass<TYPE>, required: 'required', adapter?: TypeAdapter): FragmentExpression<NNoTableOrViewRequired<DB>, TYPE, 'required'>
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
    fragmentWithType<TYPE extends NullableType<any>>(type: TypeClass<TYPE>, required: 'optional', adapter?: TypeAdapter): FragmentExpression<NNoTableOrViewRequired<DB>, TYPE, 'optional'>
    fragmentWithType(type: string | AnyTypeClass, required: string, adapter?: TypeAdapter): any {
        return new FragmentQueryBuilder(__dataTypeClassFrom(type), required as any, adapter)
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
    protected arg<TYPE extends NullableType<any>>(type: TypeClass<TYPE>, required: 'required', adapter?: TypeAdapter): Argument<TYPE, 'required', 'combined'>
    /**
     * An argument of a fragment built with `buildFragmentWithArgs*`, of the data type given: it takes a value, sent as
     * a parameter, or a value source of that type, like a column. A `'required'` one doesn't take null or undefined
     */
    protected arg<TYPE extends DataTypeName>(type: TYPE, required: 'optional', adapter?: TypeAdapter): Argument<DataTypeOfName<TYPE>, 'optional', 'combined'>
    /**
     * An argument of a fragment built with `buildFragmentWithArgs*`, of the data type given: it takes a value, sent as
     * a parameter, or a value source of that type, like a column. A `'required'` one doesn't take null or undefined
     */
    protected arg<TYPE extends NullableType<any>>(type: TypeClass<TYPE>, required: 'optional', adapter?: TypeAdapter): Argument<TYPE, 'optional', 'combined'>
    protected arg(type: string | AnyTypeClass, required: string, adapter?: TypeAdapter): any {
        return new Argument(__dataTypeClassFrom(type), required as any, 'combined', adapter)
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
    protected valueArg<TYPE extends NullableType<any>>(type: TypeClass<TYPE>, required: 'required', adapter?: TypeAdapter): Argument<TYPE, 'required', 'value'>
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
    protected valueArg<TYPE extends NullableType<any>>(type: TypeClass<TYPE>, required: 'optional', adapter?: TypeAdapter): Argument<TYPE, 'optional', 'value'>
    protected valueArg(type: string | AnyTypeClass, required: string, adapter?: TypeAdapter): any {
        return new Argument(__dataTypeClassFrom(type), required as any, 'value', adapter)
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
    aggregateFragmentWithType<TYPE extends NullableType<any>>(type: TypeClass<TYPE>, required: 'required', adapter?: TypeAdapter): FragmentExpression<NNoTableOrViewRequired<DB>, TYPE, 'required', NAggregate<DB>>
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
    aggregateFragmentWithType<TYPE extends NullableType<any>>(type: TypeClass<TYPE>, required: 'optional', adapter?: TypeAdapter): FragmentExpression<NNoTableOrViewRequired<DB>, TYPE, 'optional', NAggregate<DB>>
    aggregateFragmentWithType(type: string | AnyTypeClass, required: string, adapter?: TypeAdapter): any {
        return new FragmentQueryBuilder(__dataTypeClassFrom(type), required as any, adapter, true)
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
        return __createRawFragment(sql, params)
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
                const p = __inCreation(__asTableOrViewRoot(target))
                p.__template = fn(table, alias, ...params)
                p.__customizationName = name
                p.__customizationApply = apply
            }
            const as = __asTableOrViewRoot(tableOrView).__as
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

    // Agregate functions
    /** `count(*)`: the number of rows, the ones with nulls too. An int, 0 without rows */
    countAll(): ValueSource<NNoTableOrViewRequired<DB> | NAggregate<DB>, IntType, 'required'> {
        return __createAggregateFunction0('_countAll', IntType, 'required')
    }
    /** `count(value)`: the number of rows where the value isn't null. An int, 0 without rows */
    count<SOURCE extends NSource>(value: ValueSourceOf<SOURCE> & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>): ValueSource<SOURCE | NAggregate<DB>, IntType, 'required'> {
        return __createAggregateFunction1('_count', value, IntType, 'required')
    }
    /** `count(distinct value)`: the number of different values, null not counted. An int, 0 without rows */
    countDistinct<SOURCE extends NSource>(value: ValueSourceOf<SOURCE> & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>): ValueSource<SOURCE | NAggregate<DB>, IntType, 'required'> {
        return __createAggregateFunction1('_countDistinct', value, IntType, 'required')
    }
    /**
     * `max(value)`: the highest value, of the data type of the value. Optional: no value without rows or with only
     * nulls
     */
    max<TYPE extends IAnyComparableValueSource<any>>(value: TYPE & SameDB<DB> & NNotNestedAggregate<TYPE[typeof source], DB>): RemapValueSourceTypeWithOptionalType<TYPE[typeof source] | NAggregate<DB>, TYPE, 'optional'> {
        const nodeValue = __asNodeValueSource(value)
        return (__createAggregateFunction1('_max', value, __keptClassOf(nodeValue, __typeClassOf(nodeValue)), 'optional')) as any
    }
    /**
     * `min(value)`: the lowest value, of the data type of the value. Optional: no value without rows or with only nulls
     */
    min<TYPE extends IAnyComparableValueSource<any>>(value: TYPE & SameDB<DB> & NNotNestedAggregate<TYPE[typeof source], DB>): RemapValueSourceTypeWithOptionalType<TYPE[typeof source] | NAggregate<DB>, TYPE, 'optional'> {
        const nodeValue = __asNodeValueSource(value)
        return (__createAggregateFunction1('_min', value, __keptClassOf(nodeValue, __typeClassOf(nodeValue)), 'optional')) as any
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
        return __createAggregateFunction1('_sum', value, __computedClassOf(nodeValue, __typeClassOf(nodeValue)), 'optional')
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
        return __createAggregateFunction1('_sumDistinct', value, __computedClassOf(nodeValue, __typeClassOf(nodeValue)), 'optional')
    }
    // `AVG` is conceptually a fractional operation: averaging any set of
    // numerics may yield a non-integer scalar. Every supported engine
    // except SQL Server reflects that (PostgreSQL → numeric, MariaDB /
    // MySQL → decimal, Oracle → NUMBER, SQLite → real); SQL Server is
    // the lone outlier and truncates `AVG(int)` back to int by
    // historical SQL convention. The library exposes the conceptual
    // semantics: `average(...)` / `averageDistinct(...)` always return
    // `ValueSource<..., NumberType, 'optional'>` (TS `number`, runtime
    // `'double'`) regardless of the input value-type, and SQL Server
    // emits a cast inside `_average` / `_averageDistinct` so the engine
    // also returns a fractional scalar — homogenising behaviour across
    // every dialect.
    /**
     * `avg(value)`: the average of the values, the nulls not counted. A double, also for an integer or an exact
     * decimal, which is cast so the average keeps its fraction. Optional: no value without rows or with only nulls
     */
    average<SOURCE extends NSource>(value: (IValueSource<SOURCE, NumberType, any> | IValueSource<SOURCE, BigintType, any> | IValueSource<SOURCE, StringDecimalType, any> | IAnyAdditiveValueSource<SOURCE>) & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>): ValueSource<SOURCE | NAggregate<DB>, DoubleType, 'optional'>
    average(value: ValueSourceOf<any>): ValueSourceOf<any> {
        return __createAggregateFunction1('_average', value, DoubleType, 'optional')
    }
    /**
     * `avg(distinct value)`: the average of the different values. A double, also for an integer or an exact decimal,
     * which is cast so the average keeps its fraction. Optional: no value without rows or with only nulls
     */
    averageDistinct<SOURCE extends NSource>(value: (IValueSource<SOURCE, NumberType, any> | IValueSource<SOURCE, BigintType, any> | IValueSource<SOURCE, StringDecimalType, any> | IAnyAdditiveValueSource<SOURCE>) & SameDB<DB> & NNotNestedAggregate<SOURCE, DB>): ValueSource<SOURCE | NAggregate<DB>, DoubleType, 'optional'>
    averageDistinct(value: ValueSourceOf<any>): ValueSourceOf<any> {
        return __createAggregateFunction1('_averageDistinct', value, DoubleType, 'optional')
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
        return __createAggregateFunction1or2('_stringConcat', separator, value, __typeClassOf(nodeValue), 'optional')
    }
    // `stringConcatDistinct` is declared on each concrete connection whose
    // dialect accepts DISTINCT inside its string-aggregation function (PG,
    // MariaDB, MySQL, SQLite, Oracle, NoopDB) so the property is absent on
    // SqlServerConnection, whose STRING_AGG rejects DISTINCT entirely. See
    // each `<DB>Connection.ts` for the per-dialect declaration.

    /**
     * An array of objects for each group, one for each row, with the properties given: the database builds it as JSON
     * and each value is read as its data type. Without values, an empty array, unless `asOptionalNonEmptyArray()` or
     * `asRequiredInOptionalObject()` says otherwise. It can't go inside another aggregate
     */
    aggregateAsArray<COLUMNS extends AggregatedArrayColumns<DB>>(columns: COLUMNS & NNotNestedAggregate<SourceOfAggregatedArray<COLUMNS>, DB>): ValueSource<SourceOfAggregatedArray<COLUMNS> | NAggregate<DB>, AggregatedArrayProjectableAsNullableType<Array<{ [P in keyof ResultObjectValuesForAggregatedArray<COLUMNS>]: ResultObjectValuesForAggregatedArray<COLUMNS>[P] }>, Array<{ [P in keyof ResultObjectValuesProjectedAsNullableForAggregatedArray<COLUMNS>]: ResultObjectValuesProjectedAsNullableForAggregatedArray<COLUMNS>[P] }>>, 'required'> {
        return __createAggregateValueAsArray(columns as QueryColumns, 'InnerResultObject', 'required', false)
    }
    /**
     * An array of the values of each group, one for each row: the database builds it as JSON and each value is read as
     * its data type. Without values, an empty array, unless `asOptionalNonEmptyArray()` or
     * `asRequiredInOptionalObject()` says otherwise. It can't go inside another aggregate
     */
    aggregateAsArrayOfOneColumn<VALUE extends TypedValueSource<any, any, any>>(value: VALUE & NNotNestedAggregate<VALUE[typeof source], DB>): ValueSource<VALUE[typeof source] | NAggregate<DB>, AggregatedArrayType<Array<VALUE[typeof valueType]>>, 'required'> {
        return __createAggregateValueAsArray(value, 'InnerResultObject', 'required', false)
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
     * The scale of the values of a class of the scaled bigints, the one of its SQL data type: a class that doesn't say
     * one (a class of yours of the family without its SQL data type) has no values to convert
     */
    private __scaleOfScaledBigInt(typeClass: DataTypeClass): number {
        const scale = __scaleOfScaledBigIntClass(typeClass)
        if (scale === undefined) {
            throw new TsSqlProcessingError({ reason: 'INVALID_CONFIGURATION', name: 'sqlDataType', value: typeClass.sqlDataType }, 'The data type ' + typeClass.type + ' of the family of the scaled bigints says no scale of its values in its SQL data type: give its class a static sqlDataType like { family: \'exact numeric\', scale: 2 }')
        }
        return scale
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
        const type = context.requestedType.type
        if (value === undefined) {
            return null
        }
        if (value === null) {
            return null
        }
        if (value === '' && !this.allowEmptyString) {
            return null
        }
        if (__isEnumClass(context.requestedType)) {
            return this.__enumValueReceived(value, context.requestedType)
        }
        if (__isBooleanClass(context.requestedType)) {
            if (typeof value === 'boolean') {
                return value
            }
            if (typeof value === 'number') {
                return !!value
            }
            if (typeof value === 'bigint') {
                return !!value
            }
            if (typeof value === 'string') {
                // Engines without a native boolean type store it as 0/1, and
                // some drivers (notably oracledb) hand a numeric column back
                // as a string to preserve precision — exactly as the `int`
                // case below already accommodates. Accept a numeric string
                // the same way the `number` branch does (`!!value`).
                if (integerText.test(value)) {
                    return !!(+value)
                }
                // A boolean as text, in any case: PostgreSQL writes 't' and 'f' (a driver that hands the text,
                // or a mock that imitates it), Oracle 'TRUE' and 'FALSE' (the RETURNING of a BOOLEAN column)
                const lowerCase = value.toLowerCase()
                if (lowerCase === 't' || lowerCase === 'true') {
                    return true
                }
                if (lowerCase === 'f' || lowerCase === 'false') {
                    return false
                }
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid boolean value received from the db: ' + String(value))
        }
        if (__isIntClass(context.requestedType)) {
            if (typeof value === 'number') {
                if (!Number.isInteger(value)) {
                    throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid int value received from the db: ' + String(value))
                }
                // An integer beyond the safe range arrived as a rounded JavaScript number:
                // the exact value is already gone. Refuse it the same way the string/bigint
                // arms below do, so every route reaches the same verdict (homogeneous read).
                if (!Number.isSafeInteger(value)) {
                    throw new TsSqlProcessingError({ reason: 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE', value, typeName: type }, 'Precision lost reading an int value from the db: the driver returned ' + value + ' as a rounded JavaScript number outside the safe integer range. Read the column as bigint, or enable the driver big-integer mode.')
                }
                return value
            }
            if (typeof value === 'string') {
                // Accept a trailing `.0` (SQLite serialises an integer *expression* such as
                // `priority + 1` as `3.0` in a JSON aggregate — the lossless parser keeps
                // that as the string `"3.0"`, and the `number` arm above already treats an
                // integral float as an int via `Number.isInteger`, so the string arm matches).
                if (!integerTextWithZeroFraction.test(value)) {
                    throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid int value received from the db: ' + String(value))
                }
                const result = +value
                if (!Number.isSafeInteger(result)) {
                    throw new TsSqlProcessingError({ reason: 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE', value, typeName: type }, 'Precision lost reading an int value from the db: ' + value + ' exceeds the JavaScript safe integer range. Read the column as bigint.')
                }
                return result
            }
            if (typeof value === 'bigint') {
                const result = Number(value)
                if (!Number.isSafeInteger(result)) {
                    throw new TsSqlProcessingError({ reason: 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE', value, typeName: type }, 'Precision lost reading an int value from the db: the bigint ' + value + ' exceeds the JavaScript safe integer range. Read the column as bigint.')
                }
                return result
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid int value received from the db: ' + String(value))
        }
        if (__isBigintClass(context.requestedType)) {
            if (typeof value === 'number') {
                if (!Number.isInteger(value)) {
                    throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid bigint value received from the db: ' + String(value))
                }
                // A number that is an integer but not a SAFE integer has already lost
                // precision before it reached here: the driver handed the value over as a
                // rounded JavaScript number (its big-integer / fetch-as-string mode is off),
                // or a bigint travelled through a JSON aggregate as a bare JSON number that
                // JSON.parse rounded (the emission side quotes bigint leaves precisely so the
                // aggregate path never hits this). `BigInt(value)` would mint a
                // clean but WRONG bigint; throw instead so no route corrupts silently.
                if (!Number.isSafeInteger(value)) {
                    throw new TsSqlProcessingError({ reason: 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE', value, typeName: type }, 'Precision lost reading a bigint value from the db: the driver returned ' + value + ' as a rounded JavaScript number outside the safe integer range. Enable the driver big-integer / fetch-as-string mode so the value arrives exactly.')
                }
                return BigInt(value)
            }
            if (typeof value === 'string') {
                // Strip a trailing `.0+` (fractional zeros only) before parsing, symmetric to
                // the `int` arm: `BigInt('4.0')` throws, so a `bigint` leaf an engine serialises
                // with a REAL-affinity suffix (SQLite renders an integer-valued REAL expression
                // as `4.0` inside a JSON aggregate) would otherwise be refused. A genuine
                // fractional part (`4.5`) leaves the string untouched and still fails `BigInt`,
                // so it throws — an integer type is not fractional.
                try {
                    return BigInt(value.replace(zeroFraction, ''))
                } catch {
                    throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid bigint value received from the db: ' + String(value))
                }
            }
            if (typeof value === 'bigint') {
                return value
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid int value received from the db: ' + String(value))
        }
        if (__isDoubleClass(context.requestedType)) {
            if (typeof value === 'number') {
                return value
            }
            if (typeof value === 'string') {
                // Accept scientific notation and the leading-dot form (`.5`). Scientific is how
                // a lossless float→text arrives: SQL Server's `convert(nvarchar, x, 3)` — the
                // only lossless float conversion, used by the compat JSON-aggregate fallback —
                // emits e.g. `1.2345678900000000e+002`, which travels back as a JSON number and
                // is restored exactly by the lossless parser. The leading-dot form
                // is defensive for a scalar number a driver may render without a leading zero.
                // `+value` parses every accepted form back to the exact double.
                if (!doubleText.test(value)) {
                    throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid double value received from the db: ' + String(value))
                }
                const result = +value
                return result
            }
            if (typeof value === 'bigint') {
                return Number(value)
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid double value received from the db: ' + String(value))
        }
        if (__isScaledBigIntClass(context.requestedType)) {
            const scale = this.__scaleOfScaledBigInt(context.requestedType)
            // The value of a scaled bigint is the integer of its digits at the scale of its data type: the decimals
            // the database gives don't matter, only that the value keeps every digit
            let text: string
            if (typeof value === 'string' && decimalText.test(value)) {
                text = value.startsWith('.') ? '0' + value : value.startsWith('-.') ? '-0' + value.substring(1) : value
            } else if (typeof value === 'bigint') {
                text = '' + value
            } else if (isDnumValue(value)) {
                text = textOfDnum(value)
            } else if (typeof value === 'number') {
                throw new TsSqlProcessingError({ reason: 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE', value, typeName: type }, 'Precision lost reading a decimal value from the db: the driver returned ' + value + ' as a JavaScript number')
            } else {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid decimal value received from the db: ' + String(value))
            }
            const digits = scaledDigitsOfText(text, scale)
            if (digits === undefined) {
                throw new TsSqlProcessingError({ reason: 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE', value, typeName: type }, 'Precision lost reading a decimal value from the db: ' + text + ' has a digit beyond the scale ' + scale + ' of ' + type)
            }
            return digits
        }
        if (__isExactDecimalClass(context.requestedType)) {
            let text: string
            if (typeof value === 'string') {
                // The text the database gives keeps its digits, and its decimals when the database keeps them (`1.50`);
                // the query runner adds the zeros at its end when the driver says the decimals and the text doesn't
                // have them (Oracle). A number without the zero before the point (`.5`, as Oracle writes it) gets it
                if (!decimalText.test(value)) {
                    throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid decimal value received from the db: ' + String(value))
                }
                if (value.startsWith('.')) {
                    text = '0' + value
                } else if (value.startsWith('-.')) {
                    text = '-0' + value.substring(1)
                } else {
                    text = value
                }
            } else if (typeof value === 'number') {
                // The driver gave a JavaScript number: the digits beyond its precision, and the scale, are already
                // lost, and nothing tells which
                throw new TsSqlProcessingError({ reason: 'PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE', value, typeName: type }, 'Precision lost reading a decimal value from the db: the driver returned ' + value + ' as a JavaScript number')
            } else if (typeof value === 'bigint') {
                text = '' + value
            } else if (isDnumValue(value)) {
                text = textOfDnum(value)
            } else {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid decimal value received from the db: ' + String(value))
            }
            // The decimals of the value are the ones the database gives; where it doesn't give them, the ones the SQL
            // data type says (the scale of a `numeric(18, 4)`), and without them, the ones of the value received. A
            // digit other than a zero beyond them is never removed
            if (this.__exactDecimalTextLacksTheDecimalsOfTheDatabase(context.output)) {
                const decimals = decimalsOfSqlDataType(context.requestedSqlDataType)
                if (decimals !== undefined) {
                    text = exactDecimalTextWithDecimals(text, decimals)
                }
            }
            if (__isDnumDecimalClass(context.requestedType)) {
                return dnumOfText(text)
            }
            return text
        }
        if (__isStringClass(context.requestedType)) {
            if (typeof value === 'string') {
                return value
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid string value received from the db: ' + String(value))
        }
        if (__isUuidClass(context.requestedType)) {
            if (typeof value === 'string') {
                return this.__normalizeUuidText(value)
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid uuid value received from the db: ' + String(value))
        }
        if (__isLocalDateClass(context.requestedType)) {
            // Every value in the database is in UTC: the day of a Date received is the one of its UTC getters, and
            // a text is read as UTC (or as its instant, when it has an offset). Some engines write a date with a
            // time (Oracle's DATE inside a JSON aggregate is "2024-01-15T00:00:00"): only its day is kept.
            // A localDate has no time-of-day. If it were pinned at UTC midnight the CALENDAR DATE would shift when
            // the value is read in another timezone (00:00Z is the previous day everywhere west of UTC), so the
            // decoded Date is at 10:00 UTC: a buffer that preserves the intended day across every inhabited offset
            // (UTC-10..+13; only the effectively-uninhabited +14/-11/-12 would still roll over). The plainDate data
            // type, which has no time of day, needs no such offset.
            const received = this.__receivedDate(value)
            if (!received) {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid localDate value received from the db: ' + String(value))
            }
            const result: any = new Date(0)
            result.setUTCFullYear(received.getUTCFullYear(), received.getUTCMonth(), received.getUTCDate())
            result.setUTCHours(10) // date-stability offset (see the note above)
            result.___type___ = 'localDate'
            return result
        }
        if (__isLocalTimeClass(context.requestedType)) {
            // The time of a Date received is the one of its UTC getters, and a text is read as UTC (or as its
            // instant, when it has an offset). Some engines write a time with a date (Oracle's TIMESTAMP inside a
            // JSON aggregate is "1970-01-01T09:15:00"): only its time is kept, on 1970-01-01.
            const received = this.__receivedDate(value)
            if (!received) {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid localTime value received from the db: ' + String(value))
            }
            // With a databaseTimeZone other than UTC the database gives the instant of the time on the day of the
            // dateToConvertTimesBetweenZones: that day gives it its offset, and the Date keeps it
            const result: any = this.isDatabaseOutsideUtc() ? new Date(received.getTime()) : new Date(Date.UTC(1970, 0, 1, received.getUTCHours(), received.getUTCMinutes(), received.getUTCSeconds(), received.getUTCMilliseconds()))
            result.___type___ = 'localTime'
            return result
        }
        if (__isLocalDateTimeClass(context.requestedType)) {
            // A Date received is kept: the query runner gives the UTC digits of a value without zone in its UTC
            // getters, and the instant of a zoned one. A text is read as UTC, or as its instant when it has an offset.
            const received = this.__receivedDate(value)
            if (!received) {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid localDateTime value received from the db: ' + String(value))
            }
            (received as any).___type___ = 'localDateTime'
            return received
        }
        if (__isPlainDateClass(context.requestedType)) {
            // The day of a PlainDateTime or of a text with a time (Oracle's DATE inside a JSON aggregate is
            // "2024-01-15T00:00:00"), as the day of a localDate
            const temporal = __temporal(type)
            if (value instanceof temporal.PlainDate) {
                return value
            }
            const received = value instanceof temporal.PlainDateTime ? value : this.__receivedPlainDateTime(value, type)
            if (!received) {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid plainDate value received from the db: ' + String(value))
            }
            return received.toPlainDate()
        }
        if (__isPlainYearMonthClass(context.requestedType) || __isPlainMonthDayClass(context.requestedType)) {
            // Kept in a date: the month of its year, or the day of its month, on any day or year, with the reference of
            // Temporal (as Temporal's from takes a date)
            const temporal = __temporal(type)
            const yearMonth = __isPlainYearMonthClass(context.requestedType)
            if (value instanceof (yearMonth ? temporal.PlainYearMonth : temporal.PlainMonthDay)) {
                return value
            }
            const date = value instanceof temporal.PlainDate ? value : value instanceof temporal.PlainDateTime ? value.toPlainDate() : this.__receivedPlainDateTime(value, type)?.toPlainDate()
            if (!date) {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid ' + type + ' value received from the db: ' + String(value))
            }
            return yearMonth ? date.toPlainYearMonth() : date.toPlainMonthDay()
        }
        if (__isPlainTimeClass(context.requestedType)) {
            // The time of a PlainDateTime or of a text with a date (Oracle's TIMESTAMP inside a JSON aggregate is
            // "1970-01-01T09:15:00"), as the time of a localTime
            const temporal = __temporal(type)
            if (value instanceof temporal.PlainTime) {
                return value
            }
            const received = value instanceof temporal.PlainDateTime ? value : this.__receivedPlainDateTime(value, type)
            if (!received) {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid plainTime value received from the db: ' + String(value))
            }
            return received.toPlainTime()
        }
        if (__isPlainDateTimeClass(context.requestedType)) {
            const temporal = __temporal(type)
            if (value instanceof temporal.PlainDateTime) {
                return value
            }
            const received = value instanceof temporal.PlainDate ? value.toPlainDateTime() : this.__receivedPlainDateTime(value, type)
            if (!received) {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid plainDateTime value received from the db: ' + String(value))
            }
            return received
        }
        if (__isInstantClass(context.requestedType)) {
            // Its text with all the digits of its fraction of a second: with an offset it is that instant, without one
            // the wall clock of the zone of the database; or a valid Date, from a driver that gives one, its instant
            const temporal = __temporal(type)
            if (value instanceof temporal.Instant) {
                return value
            }
            const received = value instanceof Date ? (isNaN(value.getTime()) ? undefined : temporal.Instant.fromEpochMilliseconds(value.getTime())) : typeof value === 'string' ? parseInstantText(value, this.databaseTimeZone, type) : undefined
            if (!received) {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid instant value received from the db: ' + String(value))
            }
            return received
        }
        if (__isZonedDateTimeClass(context.requestedType)) {
            // Its instant followed by its zone in brackets, the text the database writes of it (see parseZonedDateTimeText),
            // or on a database that keeps it as text, the RFC 9557 text kept (see parseStoredZonedDateTimeText)
            if (value instanceof __temporal(type).ZonedDateTime) {
                return value
            }
            const received = typeof value !== 'string' ? undefined : this.__sqlBuilder._zonedKeptAsText() ? parseStoredZonedDateTimeText(value, type) : parseZonedDateTimeText(value, type)
            if (!received) {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid zonedDateTime value received from the db: ' + String(value))
            }
            return received
        }
        if (__isDurationClass(context.requestedType)) {
            // Its ISO text, the text of a PostgreSQL interval, an interval of oracledb or the number of its
            // microseconds, whatever the storage: a duration whose fields mix signs (PostgreSQL's `-1 days +02:03:00`)
            // can't be a Temporal.Duration
            const received = durationOfReceivedValue(value, type)
            if (!received) {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'Invalid duration value received from the db: ' + String(value))
            }
            return received
        }
        if (__isAggregatedArrayClass(context.requestedType)) {
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: type }, 'This would not happened, something went wrong handling aggregate arrays coming from the database')
        }
        return value
    }
    /**
     * The value of an enumeration received from the database: one of its values, also when the database gives it in
     * another form, as the text of a number of the list (a number in JSON, an integer some drivers give as text); any
     * value when its class says any value goes (values null)
     */
    private __enumValueReceived(value: unknown, typeClass: DataTypeClass): unknown {
        const values = __valuesOfEnumClass(typeClass)
        if (values === null || values.includes(value)) {
            return value
        }
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') {
            const text = String(value)
            for (let i = 0, length = values.length; i < length; i++) {
                const enumValue = values[i]
                if ((typeof enumValue === 'string' || typeof enumValue === 'number' || typeof enumValue === 'bigint') && String(enumValue) === text) {
                    return enumValue
                }
            }
        }
        throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_RECEIVED_FROM_DATABASE', value, typeName: typeClass.type }, 'Invalid ' + typeClass.type + ' value received from the db, not one of the values of the enumeration: ' + String(value))
    }
    /**
     * The Date of a localDate, a localTime or a localDateTime received from the database: a valid Date as it is, a text
     * read as UTC, or as its instant when it has an offset (see parseUtcDateTimeText); undefined for anything else
     */
    private __receivedDate(value: unknown): Date | undefined {
        if (value instanceof Date) {
            return isNaN(value.getTime()) ? undefined : value
        }
        if (typeof value === 'string') {
            return parseUtcDateTimeText(value)
        }
        return undefined
    }
    /**
     * The PlainDateTime of a plainDate, a plainTime or a plainDateTime received from the database: a text with all the
     * digits of its fraction of a second, the digits of the zone of the database when it has an offset (see
     * parsePlainDateTimeText), or a valid Date, from a driver that gives one, by its UTC getters; undefined for anything
     * else
     */
    private __receivedPlainDateTime(value: unknown, typeName: string): TemporalPlainDateTime | undefined {
        if (value instanceof Date) {
            return isNaN(value.getTime()) ? undefined : plainDateTimeOfUtcDate(value, typeName)
        }
        if (typeof value === 'string') {
            return parsePlainDateTimeText(value, this.databaseTimeZone, typeName)
        }
        return undefined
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
        const type = context.requestedType.type
        if (value === undefined) {
            return null
        }
        if (value === null) {
            return null
        }
        if (value === '' && !this.allowEmptyString) {
            return null
        }
        if (__isEnumClass(context.requestedType)) {
            const values = __valuesOfEnumClass(context.requestedType)
            if (values !== null && !values.includes(value)) {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid ' + type + ' value to send to the db, not one of the values of the enumeration: ' + String(value))
            }
            return value
        }
        if (__isBooleanClass(context.requestedType)) {
            if (typeof value === 'boolean') {
                return value
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid boolean value to send to the db: ' + String(value))
        }
        if (__isIntClass(context.requestedType)) {
            if (typeof value === 'number') {
                if (!Number.isInteger(value)) {
                    throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid int value to send to the db: ' + String(value))
                }
                return value
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid int value to send to the db: ' + String(value))
        }
        if (__isBigintClass(context.requestedType)) {
            if (typeof value === 'bigint') {
                return value
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid int value to send to the db: ' + String(value))
        }
        if (__isDoubleClass(context.requestedType)) {
            if (typeof value === 'number') {
                return value
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid double value to send to the db: ' + String(value))
        }
        if (__isScaledBigIntClass(context.requestedType)) {
            const scale = this.__scaleOfScaledBigInt(context.requestedType)
            // A scaled bigint is sent as the text of its decimal, at the scale of its data type (`12345n` with the
            // scale 2 is `123.45`)
            if (typeof value === 'bigint') {
                return textOfScaledDigits(value, scale)
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid scaled bigint value to send to the db: ' + String(value))
        }
        if (__isDnumDecimalClass(context.requestedType)) {
            // A dnum is sent as its text, with all its decimals (`[1250n, 2]` is `12.50`), as any exact decimal
            if (isDnumValue(value)) {
                return textOfDnum(value)
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid dnum decimal value to send to the db: ' + String(value))
        }
        if (__isExactDecimalClass(context.requestedType)) {
            // A decimal is sent as its text, with a point as the decimal separator and without an exponent, so every
            // database reads it with all its digits
            if (typeof value === 'string') {
                if (!decimalText.test(value)) {
                    throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid decimal value to send to the db: ' + String(value))
                }
                return value
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid decimal value to send to the db: ' + String(value))
        }
        if (__isStringClass(context.requestedType)) {
            if (typeof value === 'string') {
                return value
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid string value to send to the db: ' + String(value))
        }
        if (__isUuidClass(context.requestedType)) {
            if (typeof value === 'string') {
                return this.__normalizeUuidText(value)
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid uuid value to send to the db: ' + String(value))
        }
        if (__isLocalDateClass(context.requestedType)) {
            if (value instanceof Date && !isNaN(value.getTime())) {
                return value
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid localDate value to send to the db: ' + String(value))
        }
        if (__isLocalTimeClass(context.requestedType)) {
            if (value instanceof Date && !isNaN(value.getTime())) {
                if (this.isDatabaseOutsideUtc()) {
                    // With a databaseTimeZone other than UTC a localTime is the instant of a time on its own day, as it
                    // is read (on the dateToConvertTimesBetweenZones): that day gives the offset the database converts it with
                    return new Date(value.getTime())
                }
                // The time of a localTime is the one of its UTC getters, whatever the zone of the process, on
                // 1970-01-01 UTC: the day the value is read back on. Each query runner sends it in the form its
                // driver needs (a text, a TIME, a TIMESTAMP).
                return new Date(Date.UTC(1970, 0, 1, value.getUTCHours(), value.getUTCMinutes(), value.getUTCSeconds(), value.getUTCMilliseconds()))
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid localTime value to send to the db: ' + String(value))
        }
        if (__isLocalDateTimeClass(context.requestedType)) {
            if (value instanceof Date && !isNaN(value.getTime())) {
                return value
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid localDateTime value to send to the db: ' + String(value))
        }
        if (__isPlainDateClass(context.requestedType)) {
            // A Temporal value is sent as it is: each query runner gives its driver the form it needs
            if (value instanceof __temporal(type).PlainDate) {
                return value
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid plainDate value to send to the db: ' + String(value))
        }
        if (__isPlainYearMonthClass(context.requestedType) || __isPlainMonthDayClass(context.requestedType)) {
            // Stored in the date of the day of a month of a year (dayOfStoredYearMonths), or of the year of a day of a
            // month (yearOfStoredMonthDays). A Temporal.PlainDate, which each query runner gives its driver as a date
            const temporal = __temporal(type)
            if (__isPlainYearMonthClass(context.requestedType) && value instanceof temporal.PlainYearMonth) {
                return value.toPlainDate({ day: dayOfStoredYearMonthsOf(this.dayOfStoredYearMonths) })
            }
            if (__isPlainMonthDayClass(context.requestedType) && value instanceof temporal.PlainMonthDay) {
                return value.toPlainDate({ year: yearOfStoredMonthDaysOf(this.yearOfStoredMonthDays) })
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid ' + type + ' value to send to the db: ' + String(value))
        }
        if (__isPlainTimeClass(context.requestedType)) {
            if (value instanceof __temporal(type).PlainTime) {
                return value
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid plainTime value to send to the db: ' + String(value))
        }
        if (__isPlainDateTimeClass(context.requestedType)) {
            if (value instanceof __temporal(type).PlainDateTime) {
                return value
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid plainDateTime value to send to the db: ' + String(value))
        }
        if (__isInstantClass(context.requestedType)) {
            if (value instanceof __temporal(type).Instant) {
                return value
            }
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid instant value to send to the db: ' + String(value))
        }
        if (__isZonedDateTimeClass(context.requestedType)) {
            if (!(value instanceof __temporal(type).ZonedDateTime)) {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid zonedDateTime value to send to the db: ' + String(value))
            }
            if (this.__sqlBuilder._zonedKeptAsText()) {
                return zonedDateTimeText(value)
            }
            if (!this.__sqlBuilder._supportZonedDateTimes()) {
                return this.__sqlBuilder._zonedDateTimeUnsupported()
            }
            return value
        }
        if (__isDurationClass(context.requestedType)) {
            if (!isDurationValue(value)) {
                throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'Invalid duration value to send to the db: ' + String(value))
            }
            if (!this.isDurationKeptAsInterval(__durationSqlDataTypeOf(context.requestedSqlDataType, context.requestedType))) {
                return durationIsoText(value, this.durationFractionDigits())
            }
            // An interval of the database: each query runner gives its driver the form it needs
            return value
        }
        if (__isAggregatedArrayClass(context.requestedType)) {
            throw new TsSqlProcessingError({ reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: type }, 'This would not happened, something went wrong handling aggregate arrays, aggregated arrays cannot be sent to the database')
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
     * column declared `"plan"`, `` `plan` `` or `[plan]`); otherwise quoted when it is a reserved word or has a space, or,
     * when `strict`, when it isn't made only of letters, digits and underscores. `allowReservedKeyword` keeps a reserved word as it is: the name
     * of a function or a procedure called with executeFunction or executeProcedure, which quoted would no longer be the
     * built-in one of that name (SQL Server reads `[upper](@0)` as a function of the user without its schema)
     */
    protected escape(identifier: string, strict: boolean, allowReservedKeyword?: boolean): string {
        if (this.__sqlBuilder._isQuotedIdentifier(identifier)) {
            // Already quoted by the user, the way the database quotes one: written as it is
            return identifier
        }
        if (strict && !plainIdentifier.test(identifier)) {
            return this.forceAsIdentifier(identifier)
        }
        if ((!allowReservedKeyword && this.isReservedKeyword(identifier)) || identifier.indexOf(' ') >= 0) {
            return this.forceAsIdentifier(identifier)
        }
        return identifier
    }

}

/** What a `${...}` of `rawFragment` takes: a value source, or a query, of the database of the connection */
export type RawFragmentArg<T extends NSource, DB extends NDB> = HasSource<T> & SameDB<DB> & (AnyValueSource | IExecutableSelectQuery<any, any, any> | IExecutableInsertQuery<any, any> | IExecutableUpdateQuery<any, any> | IExecutableDeleteQuery<any, any>)

/** An isolation level built by a connection: only that connection accepts it */
export interface TransactionIsolationLevel<DB extends NDB = NDB> {
    [transactionIsolationLevel]: DB
}

// Exposed for use by the concrete connection subclasses whose dialect
// accepts DISTINCT inside JSON-array aggregates (PG, MariaDB, SQLite,
// NoopDB) — they declare `aggregateAsArrayDistinct` /
// `aggregateAsArrayOfOneColumnDistinct` themselves so the property is
// absent on MySQL / Oracle / SQL Server connections.
/** The properties of the objects of `aggregateAsArray`: value sources, nested objects of them, or tables and views */
export type AggregatedArrayColumns<DB extends NDB> = DataToProject<NWithDB<DB>>
/** The tables and views the properties of `aggregateAsArray` use */
export type SourceOfAggregatedArray<TYPE> = GetDataToProjectSource<TYPE>
