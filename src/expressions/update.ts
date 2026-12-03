import type { ForUseInLeftJoin, HasSource, IRawFragment, ITableOrView, OfDB, OfSameDB, ResolvedShape } from '../utils/ITableOrView.js'
import type { from, source, using, type, resultType } from '../utils/symbols.js'
import type { InputOfColumn, InputOfOptionalColumn, PartialInputOfGroup, ShapeOfColumns, UpdateValuesOfGroup } from '../complexProjections/columnGroups.js'
import type { ColumnPathsOf, ColumnsForSetOf, ColumnsForSetOfWithShape, ColumnsKeyOf, OptionalColumnsForSetOf, RequiredColumnsForSetOf, ResolveShape } from '../utils/tableOrViewUtils.js'
import type { WritableDBColumn } from '../utils/Column.js'
import type { NNoTableOrViewRequiredFrom, NOldValuesFrom, NSource } from '../utils/sourceName.js'
import type { DataToProject } from '../complexProjections/dataToProject.js'
import type { ResultObjectValuesProjectedAsNullable } from '../complexProjections/resultWithOptionalsAsNull.js'
import type { ResultObjectValues } from '../complexProjections/resultWithOptionalsAsUndefined.js'
import type { AnyValueSource, IExecutableUpdateQuery, ValueSourceOf, ValueSourceValueType, ValueSourceValueTypeForResult } from '../typeSystem/valueSource.js'
import type { ILogicalValueSource } from '../typeSystem/base.js'
import type { CompileError, CompileErrorInThisState, NotOnThisDatabase } from '../utils/compileErrors.js'

export interface UpdateCustomization</*in|out*/ _TABLE extends HasSource<any>, /*in|out*/ USING extends HasSource<any>> {
    afterUpdateKeyword?: IRawFragment<USING[typeof source]>
    beforeQuery?: IRawFragment<USING[typeof source]>
    afterQuery?: IRawFragment<USING[typeof source]>
    queryExecutionName?: string
    queryExecutionMetadata?: any
}

export interface UpdateExpressionBase</*in|out*/ TABLE extends HasSource<any>, /*in|out*/ USING extends HasSource<any>> {
    [from]: TABLE
    [using]: USING
}

export interface ExecutableUpdate</*in|out*/ TABLE extends HasSource<any>, /*in|out*/ USING extends HasSource<any>> extends UpdateExpressionBase<TABLE, USING>, IExecutableUpdateQuery<NNoTableOrViewRequiredFrom<TABLE[typeof source]>, number> {
    executeUpdate(min?: number, max?: number): Promise<number>
    query(): string
    params(): any[]
}

export interface CustomizableExecutableUpdate</*in|out*/ TABLE extends HasSource<any>, /*in|out*/ USING extends HasSource<any>> extends ExecutableUpdate<TABLE, USING> {
    customizeQuery(customization: UpdateCustomization<TABLE, USING>): ExecutableUpdate<TABLE, USING>
}

/*
 * Whether the update has its where: `update` requires one before it can be executed, `updateAllowingNoWhere` doesn't.
 * `where` can be called several times; the conditions are joined with `and`.
 */
export type UpdateWhereState = 'where required' | 'where given' | 'where optional'

/* Whether the update has the values to set, without which it can't be executed */
export type UpdateSetsState = 'no sets' | 'sets'

/*
 * The other tables of the update, in the order the SQL writes them: the tables of `from`, separated by commas, and then
 * the joins. A join binds only to the table written right before it, so it can't follow several tables of `from` (its
 * `on` couldn't refer to the first ones), and a table of `from` can't follow a join. `on` goes right after its join, and
 * can be called several times; the conditions are joined with `and`.
 */
export type UpdateFromState = 'no from or join' | 'one from' | 'several from' | 'join open' | 'joins'

/**
 * An update as it is built. Each method returns a new query and leaves the one it is called on as it was, so a query
 * can be refined in several ways from the same starting point. SHAPE is the shape given with shapedAs, or undefined.
 */
export interface UpdateExpression</*in|out*/ TABLE extends HasSource<any>, /*in|out*/ USING extends HasSource<any>, /*in|out*/ SHAPE, /*in|out*/ WHERE extends UpdateWhereState, /*in|out*/ SETS extends UpdateSetsState, /*in|out*/ FROM extends UpdateFromState> extends UpdateExpressionBase<TABLE, USING> {
    // What makes it an update ready to execute, which a fragment can contain, once it has its values and its where
    [source]: NNoTableOrViewRequiredFrom<TABLE[typeof source]>
    [type]: [SETS, WHERE] extends ['sets', 'where given' | 'where optional'] ? 'ExecutableUpdateQuery' : 'UpdateQueryNotReady'
    [resultType]: number

    shapedAs: SHAPE extends ResolvedShape<any>
        ? CompileError<'shapedAs gives the shape once: add to it with extendShape(...)'>
        : SETS extends 'sets'
        ? CompileError<'shapedAs goes before the values: call it before set(...)'>
        : <NEW_SHAPE extends UpdateShape<TABLE, USING>>(shape: NEW_SHAPE) => UpdateExpression<TABLE, USING, ResolveShape<TABLE, NEW_SHAPE>, WHERE, SETS, CloseJoin<FROM>>
    extendShape: SHAPE extends ResolvedShape<any>
        ? <EXTEND_SHAPE extends UpdateShape<TABLE, USING>>(shape: EXTEND_SHAPE) => UpdateExpression<TABLE, USING, SHAPE & ResolveShape<TABLE, EXTEND_SHAPE>, WHERE, SETS, CloseJoin<FROM>>
        : CompileError<'extendShape adds to a shape: give it first with shapedAs(...)'>
    dynamicSet(): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    dynamicSet(columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    set(columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfValue(columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfSet(columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfSetIfValue(columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfNotSet(columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfNotSetIfValue(columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    ignoreIfSet(...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    keepOnly(...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    setIfHasValue(columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfHasValueIfValue(columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfHasNoValue(columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfHasNoValueIfValue(columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    ignoreIfHasValue(...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    ignoreIfHasNoValue(...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    ignoreAnySetWithNoValue(): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfSet(errorMessage: string, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfSet(error: Error, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfNotSet(errorMessage: string, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfNotSet(error: Error, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfValue(errorMessage: string, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfValue(error: Error, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfNoValue(errorMessage: string, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfNoValue(error: Error, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowAnyOtherSet(errorMessage: string, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowAnyOtherSet(error: Error, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    setWhen(when: boolean, columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfValueWhen(when: boolean, columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfSetWhen(when: boolean, columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfSetIfValueWhen(when: boolean, columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfNotSetWhen(when: boolean, columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfNotSetIfValueWhen(when: boolean, columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    ignoreIfSetWhen(when: boolean, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    keepOnlyWhen(when: boolean, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    setIfHasValueWhen(when: boolean, columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfHasValueIfValueWhen(when: boolean, columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfHasNoValueWhen(when: boolean, columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    setIfHasNoValueIfValueWhen(when: boolean, columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    ignoreIfHasValueWhen(when: boolean, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    ignoreIfHasNoValueWhen(when: boolean, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    ignoreAnySetWithNoValueWhen(when: boolean): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfSetWhen(when: boolean, errorMessage: string, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfSetWhen(when: boolean, error: Error, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfNotSetWhen(when: boolean, errorMessage: string, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfNotSetWhen(when: boolean, error: Error, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfValueWhen(when: boolean, errorMessage: string, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfValueWhen(when: boolean, error: Error, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfNoValueWhen(when: boolean, errorMessage: string, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowIfNoValueWhen(when: boolean, error: Error, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowAnyOtherSetWhen(when: boolean, errorMessage: string, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    disallowAnyOtherSetWhen(when: boolean, error: Error, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>

    from: FromFn<TABLE, USING, SHAPE, WHERE, SETS, FROM>
    join: JoinFn<TABLE, USING, SHAPE, WHERE, SETS, FROM>
    innerJoin: JoinFn<TABLE, USING, SHAPE, WHERE, SETS, FROM>
    leftJoin: LeftJoinFn<TABLE, USING, SHAPE, WHERE, SETS, FROM>
    leftOuterJoin: LeftJoinFn<TABLE, USING, SHAPE, WHERE, SETS, FROM>
    on: OnFn<TABLE, USING, SHAPE, WHERE, SETS, FROM>
    where(condition: ILogicalValueSource<USING[typeof source], any>): UpdateExpression<TABLE, USING, SHAPE, 'where given', SETS, CloseJoin<FROM>>

    executeUpdate: Ready<TABLE, WHERE, SETS, 'executeUpdate', (min?: number, max?: number) => Promise<number>>
    query: Ready<TABLE, WHERE, SETS, 'query', () => string>
    params: Ready<TABLE, WHERE, SETS, 'params', () => any[]>
    customizeQuery: Ready<TABLE, WHERE, SETS, 'customizeQuery', (customization: UpdateCustomization<TABLE, USING>) => ExecutableUpdate<TABLE, USING>>
    returning: Ready<TABLE, WHERE, SETS, 'returning', ReturningFnType<TABLE, USING>>
    returningOneColumn: Ready<TABLE, WHERE, SETS, 'returningOneColumn', ReturningOneColumnFnType<TABLE, USING>>
}

type UpdateColumnsForSet<TABLE extends HasSource<any>, SHAPE> = SHAPE extends ResolvedShape<any> ? ColumnsForSetOfWithShape<TABLE, SHAPE> : ColumnsForSetOf<TABLE>

// An update can be executed once it has the values to set and its where (or doesn't need one); the message names what is
// missing
type Ready<TABLE extends HasSource<any>, WHERE extends UpdateWhereState, SETS extends UpdateSetsState, WHAT extends string, FN> =
    [SETS, WHERE] extends ['sets', 'where given' | 'where optional'] ? FN
    : CompileErrorInThisState<TABLE,
        | (SETS extends 'no sets' ? `${WHAT} needs the values to set first: call set(...)` : never)
        | (WHERE extends 'where required' ? `${WHAT} needs a where first: add where(...), or start with updateAllowingNoWhere(...) to update every row` : never)
    >

type CloseJoin<FROM extends UpdateFromState> = FROM extends 'join open' ? 'joins' : FROM

type FromFn<TABLE extends HasSource<any>, USING extends HasSource<any>, SHAPE, WHERE extends UpdateWhereState, SETS extends UpdateSetsState, FROM extends UpdateFromState> =
    FROM extends 'join open' | 'joins'
    ? CompileError<'from after a join is not available: write the tables of from before the joins'>
    : <T2 extends ITableOrView<any>>(table: T2 & OfSameDB<TABLE>) => UpdateExpression<TABLE, USING | T2, SHAPE, WHERE, SETS, FROM extends 'no from or join' ? 'one from' : 'several from'>

type JoinFn<TABLE extends HasSource<any>, USING extends HasSource<any>, SHAPE, WHERE extends UpdateWhereState, SETS extends UpdateSetsState, FROM extends UpdateFromState> =
    FROM extends 'several from'
    ? CompileError<'a join after several tables of from is not available: it would bind only to the last one; write the condition in the where'>
    : FROM extends 'no from or join'
    ? (
        // Right after the table of the update, only MariaDB and MySQL write a join; after a table of from, every
        // database does
        TABLE extends OfDB<'noopDB' | 'mariaDB' | 'mySql'>
        ? <T2 extends ITableOrView<any>>(table: T2 & OfSameDB<TABLE>) => UpdateExpression<TABLE, USING | T2, SHAPE, WHERE, SETS, 'join open'>
        : UpdateJoinNotAvailable<TABLE>
    )
    : <T2 extends ITableOrView<any>>(table: T2 & OfSameDB<TABLE>) => UpdateExpression<TABLE, USING | T2, SHAPE, WHERE, SETS, 'join open'>

type LeftJoinFn<TABLE extends HasSource<any>, USING extends HasSource<any>, SHAPE, WHERE extends UpdateWhereState, SETS extends UpdateSetsState, FROM extends UpdateFromState> =
    FROM extends 'several from'
    ? CompileError<'a join after several tables of from is not available: it would bind only to the last one; write the condition in the where'>
    : FROM extends 'no from or join'
    ? (
        TABLE extends OfDB<'noopDB' | 'mariaDB' | 'mySql'>
        ? <T2 extends ForUseInLeftJoin<any>>(source: T2 & OfSameDB<TABLE>) => UpdateExpression<TABLE, USING | T2, SHAPE, WHERE, SETS, 'join open'>
        : UpdateJoinNotAvailable<TABLE>
    )
    : <T2 extends ForUseInLeftJoin<any>>(source: T2 & OfSameDB<TABLE>) => UpdateExpression<TABLE, USING | T2, SHAPE, WHERE, SETS, 'join open'>

type OnFn<TABLE extends HasSource<any>, USING extends HasSource<any>, SHAPE, WHERE extends UpdateWhereState, SETS extends UpdateSetsState, FROM extends UpdateFromState> =
    FROM extends 'join open'
    ? (condition: ILogicalValueSource<USING[typeof source], any>) => UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, 'join open'>
    : CompileError<'on goes right after its join: join(...).on(...)'>

// Only MariaDB and MySQL write a join right after the table of the update; the others take the other tables with
// from(...), and the joins after it
type UpdateJoinNotAvailable<TABLE extends HasSource<any>> =
    NotOnThisDatabase<TABLE, 'join right after the table of an update', 'MariaDB and MySQL', 'Add the other table with from(...), and join after it if needed'>

export type UpdateSets<TABLE extends HasSource<any>, USING extends HasSource<any>, SHAPE> = UpdateSetsContent<TABLE, USING[typeof source], SHAPE>
export type UpdateSetsContent<CONTAINER, ALLOWING extends NSource, SHAPE> = 
    SHAPE extends ResolvedShape<any>
    ? (
        {
            [P in RequiredColumnsForSetOf<SHAPE>]?: InputTypeOfColumnAllowing<SHAPE, P, ALLOWING>
        } & {
            [P in OptionalColumnsForSetOf<SHAPE >]?: InputTypeOfOptionalColumnAllowing<SHAPE, P, ALLOWING>
        }
    ): (
        {
            [P in RequiredColumnsForSetOf<CONTAINER>]?: InputTypeOfColumnAllowing<CONTAINER, P, ALLOWING>
        } & {
            [P in OptionalColumnsForSetOf<CONTAINER>]?: InputTypeOfOptionalColumnAllowing<CONTAINER, P, ALLOWING>
        }
    )

type UpdateValueOf<COLUMN> = COLUMN extends AnyValueSource ? ValueSourceValueType<COLUMN> : UpdateValuesOfGroup<COLUMN>

export type UpdateValues<CONTAINER, SHAPE> = 
    SHAPE extends ResolvedShape<any> 
    ? (
        {
            [P in RequiredColumnsForSetOf<SHAPE>]?: UpdateValueOf<SHAPE[P]>
        } & {
            [P in OptionalColumnsForSetOf<SHAPE>]?: UpdateValueOf<SHAPE[P]>
        }
    ): (
        {
            [P in RequiredColumnsForSetOf<CONTAINER>]?: UpdateValueOf<CONTAINER[P]>
        } & {
            [P in OptionalColumnsForSetOf<CONTAINER>]?: UpdateValueOf<CONTAINER[P]>
        }
    )

export type UpdateShape<TABLE extends HasSource<any>, USING extends HasSource<any>> = 
    TABLE extends OfDB<'noopDB' | 'mariaDB' | 'mySql'>
    ? ShapeOfColumns<ValueSourceOf<USING[typeof source]> & WritableDBColumn | ColumnPathsOf<TABLE>>
    : ShapeOfColumns<ValueSourceOf<TABLE[typeof source]> & WritableDBColumn | ColumnPathsOf<TABLE>>

export type OptionalUpdateSets<TABLE extends HasSource<any>, USING extends HasSource<any>, SHAPE> = OptionalUpdateSetsContent<TABLE, USING[typeof source], SHAPE>
type OptionalUpdateSetsContent<TABLE, ALLOWING extends NSource, SHAPE> = 
    SHAPE extends ResolvedShape<any>
    ? (
        {
            [P in RequiredColumnsForSetOf<SHAPE>]?: InputTypeOfColumnAllowing<SHAPE, P, ALLOWING, 'ifValue'> | null | undefined
        } & {
            [P in OptionalColumnsForSetOf<SHAPE>]?: InputTypeOfOptionalColumnAllowing<SHAPE, P, ALLOWING, 'ifValue'> | null | undefined
        }
    ) : (
        {
            [P in RequiredColumnsForSetOf<TABLE>]?: InputTypeOfColumnAllowing<TABLE, P, ALLOWING, 'ifValue'> | null | undefined
        } & {
            [P in OptionalColumnsForSetOf<TABLE>]?: InputTypeOfOptionalColumnAllowing<TABLE, P, ALLOWING, 'ifValue'> | null | undefined
        }
    )

type InputTypeOfColumnAllowing<CONTAINER, K extends ColumnsKeyOf<CONTAINER>, ALLOWING extends NSource, MODE = 'value'> =
    CONTAINER[K] extends AnyValueSource
    ? InputOfColumn<CONTAINER[K], ALLOWING>
    : PartialInputOfGroup<CONTAINER[K], ALLOWING, MODE extends 'ifValue' ? null | undefined : never>

type InputTypeOfOptionalColumnAllowing<CONTAINER, K extends ColumnsKeyOf<CONTAINER>, ALLOWING extends NSource, MODE = 'value'> =
    CONTAINER[K] extends AnyValueSource
    ? InputOfOptionalColumn<CONTAINER[K], ALLOWING>
    : PartialInputOfGroup<CONTAINER[K], ALLOWING, MODE extends 'ifValue' ? null | undefined : never> | null | undefined


export interface ExecutableUpdateReturning</*in|out*/ TABLE extends HasSource<any>, /*in|out*/ USING extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT> extends UpdateExpressionBase<TABLE, USING>, IExecutableUpdateQuery<NNoTableOrViewRequiredFrom<TABLE[typeof source]>, RESULT> {
    executeUpdateNoneOrOne(): Promise<( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] }) | null>
    executeUpdateOne(): Promise<( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })>
    executeUpdateMany(min?: number, max?: number): Promise<( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[]>

    query(): string
    params(): any[]
}

export interface CustomizableExecutableUpdateReturning</*in|out*/ TABLE extends HasSource<any>, /*in|out*/ USING extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT> extends ExecutableUpdateReturning<TABLE, USING, COLUMNS, RESULT> {
    customizeQuery(customization: UpdateCustomization<TABLE, USING>): ExecutableUpdateReturning<TABLE, USING, COLUMNS, RESULT>
}

export interface CustomizableExecutableUpdateProjectableAsNullable</*in|out*/ TABLE extends HasSource<any>, /*in|out*/ USING extends HasSource<any>, /*in|out*/ COLUMNS> extends CustomizableExecutableUpdateReturning<TABLE, USING, COLUMNS, ResultObjectValues<COLUMNS>> {
    projectingOptionalValuesAsNullable(): CustomizableExecutableUpdateReturning<TABLE, USING, COLUMNS, ResultObjectValuesProjectedAsNullable<COLUMNS>>
}

type ReturningFnType<TABLE extends HasSource<any>, USING extends HasSource<any>> =
    TABLE extends OfDB<'noopDB' | 'postgreSql' | 'sqlServer' | 'oracle' | 'mariaDB'>
    ? <COLUMNS extends UpdateReturningColumns<USING[typeof source] | NOldValuesFrom<TABLE[typeof source]>>>(columns: COLUMNS) => CustomizableExecutableUpdateProjectableAsNullable<TABLE, USING, COLUMNS>
    : TABLE extends OfDB<'sqlite'>
    ? <COLUMNS extends UpdateReturningColumns<TABLE[typeof source] | NNoTableOrViewRequiredFrom<TABLE[typeof source]>>>(columns: COLUMNS) => CustomizableExecutableUpdateProjectableAsNullable<TABLE, USING, COLUMNS>
    : NotOnThisDatabase<TABLE, 'returning in an update', 'MariaDB, Oracle, PostgreSQL, SQLite and SQL Server'>

type ReturningOneColumnFnType<TABLE extends HasSource<any>, USING extends HasSource<any>> =
    TABLE extends OfDB<'noopDB' | 'postgreSql' | 'sqlServer' | 'oracle' | 'mariaDB'>
    ? <COLUMN extends ValueSourceOf<USING[typeof source] | NOldValuesFrom<TABLE[typeof source]>>>(column: COLUMN) => CustomizableExecutableUpdateReturning<TABLE, USING, COLUMN, ValueSourceValueTypeForResult<COLUMN>>
    : TABLE  extends OfDB<'sqlite'>
    ? <COLUMN extends ValueSourceOf<TABLE[typeof source] | NNoTableOrViewRequiredFrom<TABLE[typeof source]>> | NOldValuesFrom<TABLE[typeof source]>>(column: COLUMN) => CustomizableExecutableUpdateReturning<TABLE, USING, COLUMN, ValueSourceValueTypeForResult<COLUMN>>
    : NotOnThisDatabase<TABLE, 'returningOneColumn in an update', 'MariaDB, Oracle, PostgreSQL, SQLite and SQL Server'>

export type UpdateReturningColumns</*in|out*/ SOURCE extends NSource> = DataToProject<SOURCE>
