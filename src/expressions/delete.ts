import type { ForUseInLeftJoin, HasSource, IRawFragment, ITableOrView, OfDB, OfSameDB } from '../utils/ITableOrView.js'
import type { NNoTableOrViewRequiredFrom, NSource } from '../utils/sourceName.js'
import type { source, from, using, type, resultType } from '../utils/symbols.js'
import type { DataToProject } from '../complexProjections/dataToProject.js'
import type { ResultObjectValuesProjectedAsNullable } from '../complexProjections/resultWithOptionalsAsNull.js'
import type { ResultObjectValues } from '../complexProjections/resultWithOptionalsAsUndefined.js'
import type { AnyValueSource, IExecutableDeleteQuery, ValueSourceOf, ValueSourceValueTypeForResult } from '../typeSystem/valueSource.js'
import type { ILogicalValueSource } from '../typeSystem/base.js'
import type { CompileError, NeedsWhere, NotOnThisDatabase } from '../utils/compileErrors.js'

export interface DeleteCustomization</*in|out*/ _TABLE extends HasSource<any>, /*in|out*/ USING extends HasSource<any>> {
    afterDeleteKeyword?: IRawFragment<USING[typeof source]>
    beforeQuery?: IRawFragment<USING[typeof source]>
    afterQuery?: IRawFragment<USING[typeof source]>
    queryExecutionName?: string
    queryExecutionMetadata?: any
}

export interface DeleteExpressionBase</*in|out*/ TABLE extends HasSource<any>, /*in|out*/ USING extends HasSource<any>> {
    [from]: TABLE
    [using]: USING
}

export interface ExecutableDelete</*in|out*/ TABLE extends HasSource<any>, /*in|out*/ USING extends HasSource<any>> extends DeleteExpressionBase<TABLE, USING>, IExecutableDeleteQuery<NNoTableOrViewRequiredFrom<TABLE[typeof source]>, number> {
    executeDelete(min?: number, max?: number): Promise<number>
    query(): string
    params(): any[]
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
export interface DeleteExpression</*in|out*/ TABLE extends HasSource<any>, /*in|out*/ USING extends HasSource<any>, /*in|out*/ WHERE extends DeleteWhereState, /*in|out*/ FROM extends DeleteFromState> extends DeleteExpressionBase<TABLE, USING> {
    // What makes it a delete ready to execute, which a fragment can contain, once it has its where
    [source]: NNoTableOrViewRequiredFrom<TABLE[typeof source]>
    [type]: WHERE extends 'where required' ? 'DeleteQueryWithoutWhere' : 'ExecutableDeleteQuery'
    [resultType]: number

    using: UsingFn<TABLE, USING, WHERE, FROM>
    join: JoinFn<TABLE, USING, WHERE, FROM>
    innerJoin: JoinFn<TABLE, USING, WHERE, FROM>
    leftJoin: LeftJoinFn<TABLE, USING, WHERE, FROM>
    leftOuterJoin: LeftJoinFn<TABLE, USING, WHERE, FROM>
    on: OnFn<TABLE, USING, WHERE, FROM>
    where(condition: ILogicalValueSource<USING[typeof source], any>): DeleteExpression<TABLE, USING, 'where given', CloseJoin<FROM>>

    executeDelete: WhereFirst<TABLE, WHERE, 'executeDelete', (min?: number, max?: number) => Promise<number>>
    query: WhereFirst<TABLE, WHERE, 'query', () => string>
    params: WhereFirst<TABLE, WHERE, 'params', () => any[]>
    customizeQuery: WhereFirst<TABLE, WHERE, 'customizeQuery', (customization: DeleteCustomization<TABLE, USING>) => ExecutableDelete<TABLE, USING>>
    returning: WhereFirst<TABLE, WHERE, 'returning', ReturningFnType<TABLE, USING>>
    returningOneColumn: WhereFirst<TABLE, WHERE, 'returningOneColumn', ReturningOneColumnFnType<TABLE, USING>>
}

type WhereFirst<TABLE extends HasSource<any>, WHERE extends DeleteWhereState, WHAT extends string, FN> =
    WHERE extends 'where required' ? NeedsWhere<TABLE, WHAT, 'delete'> : FN

type CloseJoin<FROM extends DeleteFromState> = FROM extends 'join open' ? 'joins' : FROM

type UsingFn<TABLE extends HasSource<any>, USING extends HasSource<any>, WHERE extends DeleteWhereState, FROM extends DeleteFromState> =
    TABLE extends OfDB<'noopDB' | 'postgreSql' | 'sqlServer' | 'mariaDB' | 'mySql' | 'oracle'>
    ? (
        FROM extends 'join open' | 'joins'
        ? CompileError<'using after a join is not available: write the tables of using before the joins'>
        : <T2 extends ITableOrView<any>>(table: T2 & OfSameDB<TABLE>) => DeleteExpression<TABLE, USING | T2, WHERE, FROM extends 'no using or join' ? 'one using' : 'several using'>
    )
    : NotOnThisDatabase<TABLE, 'using in a delete', 'MariaDB, MySQL, Oracle, PostgreSQL and SQL Server', 'Refer to the other table with a subquery in the where'>

type JoinFn<TABLE extends HasSource<any>, USING extends HasSource<any>, WHERE extends DeleteWhereState, FROM extends DeleteFromState> =
    FROM extends 'several using'
    ? CompileError<'a join after several tables of using is not available: it would bind only to the last one; write the condition in the where'>
    : FROM extends 'no using or join'
    ? (
        // Right after the table of the delete, only MariaDB and MySQL write a join; after a table of using, every
        // database with using does
        TABLE extends OfDB<'noopDB' | 'mariaDB' | 'mySql'>
        ? <T2 extends ITableOrView<any>>(table: T2 & OfSameDB<TABLE>) => DeleteExpression<TABLE, USING | T2, WHERE, 'join open'>
        : DeleteJoinNotAvailable<TABLE>
    )
    : <T2 extends ITableOrView<any>>(table: T2 & OfSameDB<TABLE>) => DeleteExpression<TABLE, USING | T2, WHERE, 'join open'>

type LeftJoinFn<TABLE extends HasSource<any>, USING extends HasSource<any>, WHERE extends DeleteWhereState, FROM extends DeleteFromState> =
    FROM extends 'several using'
    ? CompileError<'a join after several tables of using is not available: it would bind only to the last one; write the condition in the where'>
    : FROM extends 'no using or join'
    ? (
        // Right after the table of the delete, only MariaDB and MySQL write a join; after a table of using, every
        // database with using does
        TABLE extends OfDB<'noopDB' | 'mariaDB' | 'mySql'>
        ? <T2 extends ForUseInLeftJoin<any>>(source: T2 & OfSameDB<TABLE>) => DeleteExpression<TABLE, USING | T2, WHERE, 'join open'>
        : DeleteJoinNotAvailable<TABLE>
    )
    : <T2 extends ForUseInLeftJoin<any>>(source: T2 & OfSameDB<TABLE>) => DeleteExpression<TABLE, USING | T2, WHERE, 'join open'>

type OnFn<TABLE extends HasSource<any>, USING extends HasSource<any>, WHERE extends DeleteWhereState, FROM extends DeleteFromState> =
    FROM extends 'join open'
    ? (condition: ILogicalValueSource<USING[typeof source], any>) => DeleteExpression<TABLE, USING, WHERE, 'join open'>
    : CompileError<'on goes right after its join: join(...).on(...)'>

// Only MariaDB and MySQL write a join right after the table of the delete; the others take the other tables with
// using(...), and the joins after it (SQLite has neither)
type DeleteJoinNotAvailable<TABLE extends HasSource<any>> =
    TABLE extends OfDB<'sqlite'>
    ? NotOnThisDatabase<TABLE, 'join in a delete', 'MariaDB and MySQL', 'Refer to the other table with a subquery in the where'>
    : NotOnThisDatabase<TABLE, 'join right after the table of a delete', 'MariaDB and MySQL', 'Add the other table with using(...), and join after it if needed'>

export interface ExecutableDeleteReturning</*in|out*/ TABLE extends HasSource<any>, /*in|out*/ USING extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT> extends DeleteExpressionBase<TABLE, USING>, IExecutableDeleteQuery<NNoTableOrViewRequiredFrom<TABLE[typeof source]>, RESULT> {
    executeDeleteNoneOrOne(): Promise<( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] }) | null>
    executeDeleteOne(): Promise<( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })>
    executeDeleteMany(min?: number, max?: number): Promise<( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[]>

    query(): string
    params(): any[]
}

export interface ComposableCustomizableExecutableDelete</*in|out*/ TABLE extends HasSource<any>, /*in|out*/ USING extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT> extends ExecutableDeleteReturning<TABLE, USING, COLUMNS, RESULT> {
    customizeQuery(customization: DeleteCustomization<TABLE, USING>): ExecutableDeleteReturning<TABLE, USING, COLUMNS, RESULT>
}

export interface CustomizableExecutableDeleteProjectableAsNullable</*in|out*/ TABLE extends HasSource<any>, /*in|out*/ USING extends HasSource<any>, /*in|out*/ COLUMNS> extends ComposableCustomizableExecutableDelete<TABLE, USING, COLUMNS, ResultObjectValues<COLUMNS>> {
    projectingOptionalValuesAsNullable(): ComposableCustomizableExecutableDelete<TABLE, USING, COLUMNS, ResultObjectValuesProjectedAsNullable<COLUMNS>>
}

type ReturningFnType<TABLE extends HasSource<any>, USING extends HasSource<any>> =
    TABLE extends OfDB<'noopDB' | 'postgreSql' | 'sqlServer' | 'mariaDB' | 'oracle'>
    ? <COLUMNS extends DeleteReturningColumns<USING[typeof source]>>(columns: COLUMNS) => CustomizableExecutableDeleteProjectableAsNullable<TABLE, USING, COLUMNS>
    : TABLE extends OfDB<'sqlite'>
    ? <COLUMNS extends DeleteReturningColumns<TABLE[typeof source] | NNoTableOrViewRequiredFrom<TABLE[typeof source]>>>(columns: COLUMNS) => CustomizableExecutableDeleteProjectableAsNullable<TABLE, USING, COLUMNS>
    : NotOnThisDatabase<TABLE, 'returning in a delete', 'MariaDB, Oracle, PostgreSQL, SQLite and SQL Server'>

type ReturningOneColumnFnType<TABLE extends HasSource<any>, USING extends HasSource<any>> =
    TABLE extends OfDB<'noopDB' | 'postgreSql' | 'sqlServer' | 'mariaDB' | 'oracle'>
    ? <COLUMN extends ValueSourceOf<USING[typeof source]>>(column: COLUMN) => ComposableCustomizableExecutableDelete<TABLE, USING, COLUMN, ValueSourceValueTypeForResult<COLUMN>>
    : TABLE  extends OfDB<'sqlite'>
    ? <COLUMN extends ValueSourceOf<TABLE[typeof source] | NNoTableOrViewRequiredFrom<TABLE[typeof source]>>>(column: COLUMN) => ComposableCustomizableExecutableDelete<TABLE, USING, COLUMN, ValueSourceValueTypeForResult<COLUMN>>
    : NotOnThisDatabase<TABLE, 'returningOneColumn in a delete', 'MariaDB, Oracle, PostgreSQL, SQLite and SQL Server'>

export type DeleteReturningColumns</*in|out*/ SOURCE extends NSource> = DataToProject<SOURCE>