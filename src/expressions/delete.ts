import type { ForUseInLeftJoin, TableOrViewLike, MaybeRefersToOuterSources, WithoutOuterSources } from '../tables/TableOrViewLike.js'
import type { HasSource, OfDB, OfSameDB } from '../vocabulary/sources.js'
import type { RawFragment } from '../nodes/RawFragment.js'
import type { NNoTableOrViewRequiredFrom, NSource } from '../vocabulary/sourceName.js'
import type { source, from, using, queryState, resultType } from '../vocabulary/marks.js'
import type { DataToProject } from '../complexProjections/dataToProject.js'
import type { ResultObjectValuesProjectedAsNullable } from '../complexProjections/resultWithOptionalsAsNull.js'
import type { ResultObjectValues } from '../complexProjections/resultWithOptionalsAsUndefined.js'
import type { AnyValueSource, ExecutableDeleteQueryLike, ValueSourceOf, ValueSourceValueTypeForResult } from '../typeSystem/valueSource.js'
import type { LogicalValueSourceLike } from '../typeSystem/base.js'
import type { CompileError, NeedsWhere, NotOnThisDatabase } from '../vocabulary/compileErrors.js'

export interface DeleteCustomization<USING extends HasSource<any>> {
    /** Raw SQL right after the `delete` keyword, for a hint or a modifier of your database */
    afterDeleteKeyword?: RawFragment<USING[typeof source]>
    /** Raw SQL at the beginning of the query */
    beforeQuery?: RawFragment<USING[typeof source]>
    /** Raw SQL at the end of the query */
    afterQuery?: RawFragment<USING[typeof source]>
    /**
     * A name for the execution of the query: a query runner reads it in the context of the query, `context.executionName`.
     * It doesn't change the SQL
     */
    queryExecutionName?: string
    /**
     * Any data for the execution of the query: a query runner reads it as
     * `context.executionMetadata`. It doesn't change the SQL
     */
    queryExecutionMetadata?: unknown
}

export interface DeleteExpressionBase<TABLE extends HasSource<any>, USING extends HasSource<any>> {
    [from]: TABLE
    [using]: USING
}

export interface ExecutableDelete<TABLE extends HasSource<any>, USING extends HasSource<any>>
    extends DeleteExpressionBase<TABLE, USING>, ExecutableDeleteQueryLike<NNoTableOrViewRequiredFrom<TABLE[typeof source]>, number> {
    /**
     * Executes the delete and gives the number of deleted rows. With `min` or `max`, the promise is rejected when the
     * number is lower (`MINIMUM_ROWS_NOT_REACHED`) or greater (`MAXIMUM_ROWS_EXCEEDED`); the database has already
     * deleted the rows: inside a transaction, a rollback undoes it
     */
    executeDelete(min?: number, max?: number): Promise<number>
    /** The SQL of the query, as it is sent to the database, with the placeholders of its parameters */
    query(): string
    /** The values of the parameters of the query, in the order of their placeholders in `query()` */
    params(): unknown[]
}

/*
 * Whether the delete has its where: `deleteFrom` requires one before it can be executed, `deleteAllowingNoWhereFrom`
 * doesn't. `where` can be called several times; the conditions are joined with `and`.
 */
export type DeleteWhereState = 'where required' | 'where given' | 'where optional'

/*
 * The other tables of the delete, in the order the SQL writes them: the tables of `using`, separated by commas, and then
 * the joins. A join binds only to the table written right before it, so it can't follow several tables of `using` (its
 * `on` couldn't refer to the first ones), and a table of `using` can't follow a join. `on` goes right after its join, and
 * can be called several times; the conditions are joined with `and`.
 */
export type DeleteFromState = 'no using or join' | 'one using' | 'several using' | 'join open' | 'joins'

/**
 * A delete as it is built. Each method returns a new query and leaves the one it is called on as it was, so a query can
 * be refined in several ways from the same starting point.
 */
export interface DeleteExpression<
    TABLE extends HasSource<any>,
    USING extends HasSource<any>,
    WHERE extends DeleteWhereState,
    FROM extends DeleteFromState,
> extends DeleteExpressionBase<TABLE, USING> {
    // What makes it a delete ready to execute, which a fragment can contain, once it has its where
    [source]: NNoTableOrViewRequiredFrom<TABLE[typeof source]>
    [queryState]: WHERE extends 'where required' ? 'DeleteQueryWithoutWhere' : 'ExecutableDeleteQuery'
    [resultType]: number

    /**
     * Adds a table or view to read in the delete, `using <table>`, like the `from` of a select: the condition that
     * relates it goes in the `where`. Only the rows of the table of `deleteFrom` are deleted. Called again, it adds
     * another table; the tables of `using` go before the joins
     */
    using: UsingFn<TABLE, USING, WHERE, FROM>
    /**
     * Adds a table or view joined to the delete, `join <table>`, with its condition in the `on` that follows. Only the
     * rows of the table of `deleteFrom` are deleted
     */
    join: JoinFn<TABLE, USING, WHERE, FROM>
    /**
     * Adds a table or view joined to the delete, `inner join <table>`, with its condition in the `on` that follows.
     * Only the rows of the table of `deleteFrom` are deleted
     */
    innerJoin: JoinFn<TABLE, USING, WHERE, FROM>
    /**
     * Adds a table or view joined to the delete, `left join <table>`, with its condition in the `on` that follows; it
     * receives the table after `forUseInLeftJoin()`, whose columns can be null. Only the rows of the table of
     * `deleteFrom` are deleted
     */
    leftJoin: LeftJoinFn<TABLE, USING, WHERE, FROM>
    /**
     * Adds a table or view joined to the delete, `left outer join <table>`, with its condition in the `on` that
     * follows; it receives the table after `forUseInLeftJoin()`, whose columns can be null. Only the rows of the table
     * of `deleteFrom` are deleted
     */
    leftOuterJoin: LeftJoinFn<TABLE, USING, WHERE, FROM>
    /**
     * The condition of the join written right before. Called several times, the conditions are joined with `and`. A
     * condition without a value (of an `*IfValue` method, `onlyWhen` or `ignoreWhen`) is left out
     */
    on: OnFn<TABLE, USING, WHERE, FROM>
    /**
     * Adds a condition to the `where` of the delete. Called several times, the conditions are joined with `and`. A
     * condition without a value (of an `*IfValue` method, `onlyWhen` or `ignoreWhen`) is left out
     */
    where(condition: LogicalValueSourceLike<USING[typeof source], any>): DeleteExpression<TABLE, USING, 'where given', CloseJoin<FROM>>

    /**
     * Executes the delete and gives the number of deleted rows. With `min` or `max`, the promise is rejected when the
     * number is lower (`MINIMUM_ROWS_NOT_REACHED`) or greater (`MAXIMUM_ROWS_EXCEEDED`); the database has already
     * deleted the rows: inside a transaction, a rollback undoes it
     */
    executeDelete: WhereFirst<TABLE, WHERE, 'executeDelete', (min?: number, max?: number) => Promise<number>>
    /** The SQL of the query, as it is sent to the database, with the placeholders of its parameters */
    query: WhereFirst<TABLE, WHERE, 'query', () => string>
    /** The values of the parameters of the query, in the order of their placeholders in `query()` */
    params: WhereFirst<TABLE, WHERE, 'params', () => unknown[]>
    /**
     * Raw SQL in fixed positions of the delete (hooks), and a name and data for its execution: for what has no method,
     * like a hint. Called once, with all the hooks in the same object
     */
    customizeQuery: WhereFirst<TABLE, WHERE, 'customizeQuery', (customization: DeleteCustomization<USING>) => ExecutableDelete<TABLE, USING>>
    /**
     * The values of the deleted rows to return, `returning ...`: an object whose properties are the values, as in a
     * select. The delete is executed then with `executeDeleteNoneOrOne`, `executeDeleteOne` or `executeDeleteMany`
     */
    returning: WhereFirst<TABLE, WHERE, 'returning', ReturningFnType<TABLE, USING>>
    /**
     * The value of the deleted rows to return, `returning ...`, as a single value instead of an object. The delete is
     * executed then with `executeDeleteNoneOrOne`, `executeDeleteOne` or `executeDeleteMany`
     */
    returningOneColumn: WhereFirst<TABLE, WHERE, 'returningOneColumn', ReturningOneColumnFnType<TABLE, USING>>
}

type WhereFirst<TABLE extends HasSource<any>, WHERE extends DeleteWhereState, WHAT extends string, FN> = WHERE extends 'where required'
    ? NeedsWhere<TABLE, WHAT, 'delete'>
    : FN

type CloseJoin<FROM extends DeleteFromState> = FROM extends 'join open' ? 'joins' : FROM

type UsingFn<TABLE extends HasSource<any>, USING extends HasSource<any>, WHERE extends DeleteWhereState, FROM extends DeleteFromState> =
    TABLE extends OfDB<'postgreSql' | 'sqlServer' | 'mariaDB' | 'mySql' | 'oracle'>
        ? FROM extends 'join open' | 'joins'
            ? CompileError<'using after a join is not available: write the tables of using before the joins'>
            : <T2 extends TableOrViewLike<any>, OUTER extends NSource = never>(
                  table: T2 & OfSameDB<TABLE> & MaybeRefersToOuterSources<OUTER> & WithoutOuterSources<OUTER, 'The using of a delete'>,
              ) => DeleteExpression<TABLE, USING | T2, WHERE, FROM extends 'no using or join' ? 'one using' : 'several using'>
        : NotOnThisDatabase<
              TABLE,
              'using in a delete',
              'MariaDB, MySQL, Oracle, PostgreSQL and SQL Server',
              'Refer to the other table with a subquery in the where'
          >

type JoinFn<
    TABLE extends HasSource<any>,
    USING extends HasSource<any>,
    WHERE extends DeleteWhereState,
    FROM extends DeleteFromState,
> = FROM extends 'several using'
    ? CompileError<'a join after several tables of using is not available: it would bind only to the last one; write the condition in the where'>
    : FROM extends 'no using or join'
      ? // Right after the table of the delete, only MariaDB and MySQL write a join; after a table of using, every
        // database with using does
        TABLE extends OfDB<'mariaDB' | 'mySql'>
          ? <T2 extends TableOrViewLike<any>, OUTER extends NSource = never>(
                table: T2 & OfSameDB<TABLE> & MaybeRefersToOuterSources<OUTER> & WithoutOuterSources<OUTER, 'A join of a delete'>,
            ) => DeleteExpression<TABLE, USING | T2, WHERE, 'join open'>
          : DeleteJoinNotAvailable<TABLE>
      : <T2 extends TableOrViewLike<any>, OUTER extends NSource = never>(
            table: T2 & OfSameDB<TABLE> & MaybeRefersToOuterSources<OUTER> & WithoutOuterSources<OUTER, 'A join of a delete'>,
        ) => DeleteExpression<TABLE, USING | T2, WHERE, 'join open'>

type LeftJoinFn<
    TABLE extends HasSource<any>,
    USING extends HasSource<any>,
    WHERE extends DeleteWhereState,
    FROM extends DeleteFromState,
> = FROM extends 'several using'
    ? CompileError<'a join after several tables of using is not available: it would bind only to the last one; write the condition in the where'>
    : FROM extends 'no using or join'
      ? // Right after the table of the delete, only MariaDB and MySQL write a join; after a table of using, every
        // database with using does
        TABLE extends OfDB<'mariaDB' | 'mySql'>
          ? <T2 extends ForUseInLeftJoin<any>, OUTER extends NSource = never>(
                source: T2 & OfSameDB<TABLE> & MaybeRefersToOuterSources<OUTER> & WithoutOuterSources<OUTER, 'A join of a delete'>,
            ) => DeleteExpression<TABLE, USING | T2, WHERE, 'join open'>
          : DeleteJoinNotAvailable<TABLE>
      : <T2 extends ForUseInLeftJoin<any>, OUTER extends NSource = never>(
            source: T2 & OfSameDB<TABLE> & MaybeRefersToOuterSources<OUTER> & WithoutOuterSources<OUTER, 'A join of a delete'>,
        ) => DeleteExpression<TABLE, USING | T2, WHERE, 'join open'>

type OnFn<TABLE extends HasSource<any>, USING extends HasSource<any>, WHERE extends DeleteWhereState, FROM extends DeleteFromState> = FROM extends 'join open'
    ? (condition: LogicalValueSourceLike<USING[typeof source], any>) => DeleteExpression<TABLE, USING, WHERE, 'join open'>
    : CompileError<'on goes right after its join: join(...).on(...)'>

// Only MariaDB and MySQL write a join right after the table of the delete; the others take the other tables with
// using(...), and the joins after it (SQLite has neither)
type DeleteJoinNotAvailable<TABLE extends HasSource<any>> =
    TABLE extends OfDB<'sqlite'>
        ? NotOnThisDatabase<TABLE, 'join in a delete', 'MariaDB and MySQL', 'Refer to the other table with a subquery in the where'>
        : NotOnThisDatabase<
              TABLE,
              'join right after the table of a delete',
              'MariaDB and MySQL',
              'Add the other table with using(...), and join after it if needed'
          >

export interface ExecutableDeleteReturning<TABLE extends HasSource<any>, USING extends HasSource<any>, COLUMNS, RESULT>
    extends DeleteExpressionBase<TABLE, USING>, ExecutableDeleteQueryLike<NNoTableOrViewRequiredFrom<TABLE[typeof source]>, RESULT> {
    /**
     * Executes the delete and gives the returned row, or `null` when no row was deleted. More than one row rejects the
     * promise (`MORE_THAN_ONE_ROW`), after the database has deleted them
     */
    executeDeleteNoneOrOne(): Promise<(COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] }) | null>
    /**
     * Executes the delete and gives the returned row. No row rejects the promise (`NO_RESULT`), and more than one too
     * (`MORE_THAN_ONE_ROW`), after the database has deleted them
     */
    executeDeleteOne(): Promise<COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] }>
    /**
     * Executes the delete and gives the returned rows, an empty array when none was deleted. With `min` or `max`, the
     * promise is rejected when the number of rows is lower (`MINIMUM_ROWS_NOT_REACHED`) or greater
     * (`MAXIMUM_ROWS_EXCEEDED`); the database has already deleted the rows: inside a transaction, a rollback brings
     * them back
     */
    executeDeleteMany(min?: number, max?: number): Promise<(COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[]>

    /** The SQL of the query, as it is sent to the database, with the placeholders of its parameters */
    query(): string
    /** The values of the parameters of the query, in the order of their placeholders in `query()` */
    params(): unknown[]
}

export interface ComposableCustomizableExecutableDelete<
    TABLE extends HasSource<any>,
    USING extends HasSource<any>,
    COLUMNS,
    RESULT,
> extends ExecutableDeleteReturning<TABLE, USING, COLUMNS, RESULT> {
    /**
     * Raw SQL in fixed positions of the delete (hooks), and a name and data for its execution: for what has no method,
     * like a hint. Called once, with all the hooks in the same object
     */
    customizeQuery(customization: DeleteCustomization<USING>): ExecutableDeleteReturning<TABLE, USING, COLUMNS, RESULT>
}

export interface CustomizableExecutableDeleteProjectableAsNullable<
    TABLE extends HasSource<any>,
    USING extends HasSource<any>,
    COLUMNS,
> extends ComposableCustomizableExecutableDelete<TABLE, USING, COLUMNS, ResultObjectValues<COLUMNS>> {
    /**
     * The optional values of the returned rows as properties that are always present, with `null` when there is no
     * value, instead of properties that are missing
     */
    projectingOptionalValuesAsNullable(): ComposableCustomizableExecutableDelete<TABLE, USING, COLUMNS, ResultObjectValuesProjectedAsNullable<COLUMNS>>
}

type ReturningFnType<TABLE extends HasSource<any>, USING extends HasSource<any>> =
    TABLE extends OfDB<'postgreSql' | 'sqlServer' | 'oracle'>
        ? <COLUMNS extends DeleteReturningColumns<USING[typeof source]>>(
              columns: COLUMNS,
          ) => CustomizableExecutableDeleteProjectableAsNullable<TABLE, USING, COLUMNS>
        : TABLE extends OfDB<'mariaDB'>
          ? USING[typeof source] extends TABLE[typeof source] | NNoTableOrViewRequiredFrom<TABLE[typeof source]>
              ? <COLUMNS extends DeleteReturningColumns<USING[typeof source]>>(
                    columns: COLUMNS,
                ) => CustomizableExecutableDeleteProjectableAsNullable<TABLE, USING, COLUMNS>
              : NotOnThisDatabase<TABLE, 'returning in a delete with using', 'Oracle, PostgreSQL, SQLite and SQL Server'>
          : TABLE extends OfDB<'sqlite'>
            ? <COLUMNS extends DeleteReturningColumns<TABLE[typeof source] | NNoTableOrViewRequiredFrom<TABLE[typeof source]>>>(
                  columns: COLUMNS,
              ) => CustomizableExecutableDeleteProjectableAsNullable<TABLE, USING, COLUMNS>
            : NotOnThisDatabase<TABLE, 'returning in a delete', 'MariaDB, Oracle, PostgreSQL, SQLite and SQL Server'>

type ReturningOneColumnFnType<TABLE extends HasSource<any>, USING extends HasSource<any>> =
    TABLE extends OfDB<'postgreSql' | 'sqlServer' | 'oracle'>
        ? <COLUMN extends ValueSourceOf<USING[typeof source]>>(
              column: COLUMN,
          ) => ComposableCustomizableExecutableDelete<TABLE, USING, COLUMN, ValueSourceValueTypeForResult<COLUMN>>
        : TABLE extends OfDB<'mariaDB'>
          ? USING[typeof source] extends TABLE[typeof source] | NNoTableOrViewRequiredFrom<TABLE[typeof source]>
              ? <COLUMN extends ValueSourceOf<USING[typeof source]>>(
                    column: COLUMN,
                ) => ComposableCustomizableExecutableDelete<TABLE, USING, COLUMN, ValueSourceValueTypeForResult<COLUMN>>
              : NotOnThisDatabase<TABLE, 'returningOneColumn in a delete with using', 'Oracle, PostgreSQL, SQLite and SQL Server'>
          : TABLE extends OfDB<'sqlite'>
            ? <COLUMN extends ValueSourceOf<TABLE[typeof source] | NNoTableOrViewRequiredFrom<TABLE[typeof source]>>>(
                  column: COLUMN,
              ) => ComposableCustomizableExecutableDelete<TABLE, USING, COLUMN, ValueSourceValueTypeForResult<COLUMN>>
            : NotOnThisDatabase<TABLE, 'returningOneColumn in a delete', 'MariaDB, Oracle, PostgreSQL, SQLite and SQL Server'>

export type DeleteReturningColumns<SOURCE extends NSource> = DataToProject<SOURCE>
