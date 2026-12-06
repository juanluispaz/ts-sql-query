import type { BeginTransactionOpts, CommitOpts, ExecutableQueryType, QueryRunner, RollbackOpts } from '../queryRunners/QueryRunner.js'
import { NoopDBSqlBuilder } from '../sqlBuilders/NoopDBSqlBuilder.js'
import { NoopQueryRunner } from '../queryRunners/NoopQueryRunner.js'
import { AbstractConnection, type AggregatedArrayColumns, type SourceOfAggregatedArray } from './AbstractConnection.js'
import { ChainedQueryRunner } from '../queryRunners/ChainedQueryRunner.js'
import type { TransactionIsolationLevel } from './Connection.js'
import type { NAggregate, NConnection, NNotNestedAggregate, NSource, NNoTableOrViewRequired } from '../vocabulary/sourceName.js'
import type { ResultObjectValuesForAggregatedArray } from '../complexProjections/resultWithOptionalsAsUndefined.js'
import type { ResultObjectValuesProjectedAsNullableForAggregatedArray } from '../complexProjections/resultWithOptionalsAsNull.js'
import type { source, valueType } from '../vocabulary/marks.js'
import { aggregateAsArrayDistinctOf, aggregateAsArrayOfOneColumnDistinctOf, anyValueOf, beginTransactionOptsOf, stringConcatDistinctOf, sequenceOf } from './connectionMembers.js'
import type { SameDB } from '../vocabulary/sources.js'
import { type Default, defaultObject } from '../nodes/Default.js'
import type { ValueSourceOf, TypedValueSource } from '../typeSystem/valueSource.js'
import type { AggregatedArrayProjectableAsNullableType, AggregatedArrayType } from '../typeSystem/aggregatedArrays.js'
import type { ValueSourceLike, RemapValueSourceTypeWithOptionalType, ValueSource, AnyTypeClass, TypeClass } from '../typeSystem/base.js'
import type { StringType } from '../typeSystem/strings.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { Sequence } from '../expressions/sequence.js'
import type { DataTypeName, DataTypeValueSourceOfName } from '../typeSystem/dataTypeNames.js'
import type { AnyNullableType } from '../typeSystem/nullable.js'

export abstract class NoopDBConnection<NAME extends string> extends AbstractConnection<NConnection<'noopDB', NAME>> {

    /**
     * A connection to no database, that sends its queries through the query runner given (a `NoopQueryRunner` by
     * default), keeping the last one and its parameters
     */
    constructor(queryRunner: QueryRunner = new NoopQueryRunner(), sqlBuilder = new NoopDBSqlBuilder()) {
        super(new NoopInterceptQueryRunner(queryRunner), sqlBuilder)
        queryRunner.useDatabase('noopDB')
    }

    /**
     * A sequence of the database, with its name and the data type of its values, declared as a property of the
     * connection: `nextValue()` and `currentValue()` give a value to use in a query, like the value of a column in an
     * insert
     */
    protected sequence<TYPE extends DataTypeName>(name: string, type: TYPE, adapter?: TypeAdapter): Sequence<DataTypeValueSourceOfName<TYPE, NNoTableOrViewRequired<NConnection<'noopDB', NAME>>, 'required'>>
    /**
     * A sequence of the database, with its name and the data type of its values, declared as a property of the
     * connection: `nextValue()` and `currentValue()` give a value to use in a query, like the value of a column in an
     * insert
     */
    protected sequence<TYPE extends AnyNullableType>(name: string, type: TypeClass<TYPE>, adapter?: TypeAdapter): Sequence<ValueSource<NNoTableOrViewRequired<NConnection<'noopDB', NAME>>, TYPE, 'required'>>
    protected sequence<_T>(name: string, type: string | AnyTypeClass, adapter?: TypeAdapter): Sequence<any> {
        return sequenceOf(name, type, adapter)
    }

    /**
     * As `aggregateAsArray`, with each different object once: two objects are the same when all their properties are
     */
    aggregateAsArrayDistinct<COLUMNS extends AggregatedArrayColumns<NConnection<'noopDB', NAME>>>(columns: COLUMNS & NNotNestedAggregate<SourceOfAggregatedArray<COLUMNS>, NConnection<'noopDB', NAME>>): ValueSource<SourceOfAggregatedArray<COLUMNS> | NAggregate<NConnection<'noopDB', NAME>>, AggregatedArrayProjectableAsNullableType<Array<{ [P in keyof ResultObjectValuesForAggregatedArray<COLUMNS>]: ResultObjectValuesForAggregatedArray<COLUMNS>[P] }>, Array<{ [P in keyof ResultObjectValuesProjectedAsNullableForAggregatedArray<COLUMNS>]: ResultObjectValuesProjectedAsNullableForAggregatedArray<COLUMNS>[P] }>>, 'required'> {
        return aggregateAsArrayDistinctOf(columns)
    }
    /** As `aggregateAsArrayOfOneColumn`, with each different value once */
    aggregateAsArrayOfOneColumnDistinct<VALUE extends TypedValueSource<any, any, any>>(value: VALUE & NNotNestedAggregate<VALUE[typeof source], NConnection<'noopDB', NAME>>): ValueSource<VALUE[typeof source] | NAggregate<NConnection<'noopDB', NAME>>, AggregatedArrayType<Array<VALUE[typeof valueType]>>, 'required'> {
        return aggregateAsArrayOfOneColumnDistinctOf(value)
    }
    /**
     * As `stringConcat`, with each different text once: the texts of the group joined in one, with the separator given
     * (`','` by default; `''` joins them with nothing between), in any order. Optional: no value without rows
     */
    stringConcatDistinct<SOURCE extends NSource>(value: ValueSourceLike<SOURCE, StringType, any> & SameDB<NConnection<'noopDB', NAME>> & NNotNestedAggregate<SOURCE, NConnection<'noopDB', NAME>>): ValueSource<SOURCE | NAggregate<NConnection<'noopDB', NAME>>, StringType, 'optional'>
    /**
     * As `stringConcat`, with each different text once: the texts of the group joined in one, with the separator given
     * (`','` by default; `''` joins them with nothing between), in any order. Optional: no value without rows
     */
    stringConcatDistinct<SOURCE extends NSource>(value: ValueSourceLike<SOURCE, StringType, any> & SameDB<NConnection<'noopDB', NAME>> & NNotNestedAggregate<SOURCE, NConnection<'noopDB', NAME>>, separator: string): ValueSource<SOURCE | NAggregate<NConnection<'noopDB', NAME>>, StringType, 'optional'>
    stringConcatDistinct(value: ValueSourceOf<any>, separator?: string): ValueSourceOf<any> {
        return stringConcatDistinctOf(value, separator)
    }

    /**
     * `any_value(value)`: any value of the group, for a column that isn't in the group by, of the data type of the
     * value. Optional: when some rows of the group have null, the result can be null even if others have a value
     */
    anyValue<TYPE extends TypedValueSource<any, any, any>>(value: TYPE & SameDB<NConnection<'noopDB', NAME>> & NNotNestedAggregate<TYPE[typeof source], NConnection<'noopDB', NAME>>): RemapValueSourceTypeWithOptionalType<TYPE[typeof source] | NAggregate<NConnection<'noopDB', NAME>>, TYPE, 'optional'> {
        return anyValueOf(value)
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
     * access mode (`'read write'` or `'read only'`), or only the access mode
     */
    isolationLevel(level: 'read uncommitted' | 'read committed' | 'repeatable read' | 'snapshot' | 'serializable', accessMode?: 'read write' | 'read only'): TransactionIsolationLevel<NConnection<'noopDB', NAME>>
    /**
     * An isolation level for `transaction` and `beginTransaction`, named as the SQL standard does, with an optional
     * access mode (`'read write'` or `'read only'`), or only the access mode
     */
    isolationLevel(accessMode: 'read write' | 'read only'): TransactionIsolationLevel<NConnection<'noopDB', NAME>>
    isolationLevel(level: 'read uncommitted' | 'read committed' | 'repeatable read' | 'snapshot' | 'serializable' | 'read write' | 'read only', accessMode?: 'read write' | 'read only'): TransactionIsolationLevel<NConnection<'noopDB', NAME>> {
        return beginTransactionOptsOf(level, accessMode)
    }
}

/** Keeps the last query and its params, the statements of a transaction included, before passing them on */
class NoopInterceptQueryRunner<T extends QueryRunner> extends ChainedQueryRunner<T> {
    lastQuery: string = ''
    lastParams: any[] = []

    override executeQuery(queryType: ExecutableQueryType, query: string, params: any[]): Promise<any> {
        this.lastQuery = query
        this.lastParams = params
        return this.queryRunner.executeQuery(queryType, query, params)
    }
    override executeBeginTransaction(opts: BeginTransactionOpts = []): Promise<void> {
        this.lastQuery = 'begin transaction'
        this.lastParams = opts
        return this.queryRunner.executeBeginTransaction(opts)
    }
    override executeCommit(opts: CommitOpts = []): Promise<void> {
        this.lastQuery = 'commit'
        this.lastParams = opts
        return this.queryRunner.executeCommit(opts)
    }
    override executeRollback(opts: RollbackOpts = []): Promise<void> {
        this.lastQuery = 'rollback'
        this.lastParams = opts
        return this.queryRunner.executeRollback(opts)
    }
}
