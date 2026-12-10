import type { AnyResolvedShape, ForUseInLeftJoin, TableOrViewLike, MaybeRefersToOuterSources, WithoutOuterSources } from '../tables/TableOrViewLike.js'
import type { HasSource, OfDB, OfSameDB } from '../vocabulary/sources.js'
import type { RawFragment } from '../nodes/RawFragment.js'
import type { from, source, using, queryState, resultType } from '../vocabulary/marks.js'
import type {
    InputOfColumn,
    InputOfOptionalColumn,
    PartialInputOfGroup,
    ShapeOfColumns,
    UpdateValuesOfGroup,
    ColumnPathsOf,
    ColumnsKeyOf,
    OptionalColumnsForSetOf,
    RequiredColumnsForSetOf,
} from '../complexProjections/columnGroups.js'
import type { ColumnsForSetOf, ColumnsForSetOfWithShape, ResolveShape } from '../tables/tableOrViewTypes.js'
import type { WritableDBColumn } from '../tables/Column.js'
import type { NNoTableOrViewRequiredFrom, NOldValuesFrom, NSource } from '../vocabulary/sourceName.js'
import type { DataToProject } from '../complexProjections/dataToProject.js'
import type { ResultObjectValuesProjectedAsNullable } from '../complexProjections/resultWithOptionalsAsNull.js'
import type { ResultObjectValues } from '../complexProjections/resultWithOptionalsAsUndefined.js'
import type {
    AnyValueSource,
    ExecutableUpdateQueryLike,
    ValueSourceOf,
    ValueSourceValueType,
    ValueSourceValueTypeForResult,
} from '../typeSystem/valueSource.js'
import type { LogicalValueSourceLike } from '../typeSystem/base.js'
import type { CompileError, CompileErrorInThisState, NotOnThisDatabase } from '../vocabulary/compileErrors.js'

export interface UpdateCustomization<USING extends HasSource<any>> {
    /** Raw SQL right after the `update` keyword, for a hint or a modifier of your database */
    afterUpdateKeyword?: RawFragment<USING[typeof source]>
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

export interface UpdateExpressionBase<TABLE extends HasSource<any>, USING extends HasSource<any>> {
    [from]: TABLE
    [using]: USING
}

export interface ExecutableUpdate<TABLE extends HasSource<any>, USING extends HasSource<any>>
    extends UpdateExpressionBase<TABLE, USING>, ExecutableUpdateQueryLike<NNoTableOrViewRequiredFrom<TABLE[typeof source]>, number> {
    /**
     * Executes the update and gives the number of updated rows. With `min` or `max`, the promise is rejected when the
     * number is lower (`MINIMUM_ROWS_NOT_REACHED`) or greater (`MAXIMUM_ROWS_EXCEEDED`); the database has already
     * updated the rows: inside a transaction, a rollback undoes it
     */
    executeUpdate(min?: number, max?: number): Promise<number>
    /** The SQL of the query, as it is sent to the database, with the placeholders of its parameters */
    query(): string
    /** The values of the parameters of the query, in the order of their placeholders in `query()` */
    params(): unknown[]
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
export interface UpdateExpression<
    TABLE extends HasSource<any>,
    USING extends HasSource<any>,
    SHAPE,
    WHERE extends UpdateWhereState,
    SETS extends UpdateSetsState,
    FROM extends UpdateFromState,
> extends UpdateExpressionBase<TABLE, USING> {
    // What makes it an update ready to execute, which a fragment can contain, once it has its values and its where
    [source]: NNoTableOrViewRequiredFrom<TABLE[typeof source]>
    [queryState]: [SETS, WHERE] extends ['sets', 'where given' | 'where optional'] ? 'ExecutableUpdateQuery' : 'UpdateQueryNotReady'
    [resultType]: number

    /**
     * The shape of the values to update: an object with, for each property of the values, the column where it is
     * written (its name, the path of a column in a group, or the column itself). After it, the values and the methods
     * that manipulate them use the names of the shape, and a property outside the shape is ignored. Given once, before
     * the values
     */
    shapedAs: SHAPE extends AnyResolvedShape
        ? CompileError<'shapedAs gives the shape once: add to it with extendShape(...)'>
        : SETS extends 'sets'
          ? CompileError<'shapedAs goes before the values: call it before set(...)'>
          : <NEW_SHAPE extends UpdateShape<TABLE, USING>>(
                shape: NEW_SHAPE,
            ) => UpdateExpression<TABLE, USING, ResolveShape<TABLE, NEW_SHAPE>, WHERE, SETS, CloseJoin<FROM>>
    /**
     * Adds properties to the shape given with `shapedAs`. A property of the shape can't change: trying it throws an
     * error with the reason `INVALID_SHAPE_OVERRIDE`. A `set` called before it left out the properties the shape didn't
     * have yet
     */
    extendShape: SHAPE extends AnyResolvedShape
        ? <EXTEND_SHAPE extends UpdateShape<TABLE, USING>>(
              shape: EXTEND_SHAPE,
          ) => UpdateExpression<TABLE, USING, SHAPE & ResolveShape<TABLE, EXTEND_SHAPE>, WHERE, SETS, CloseJoin<FROM>>
        : CompileError<'extendShape adds to a shape: give it first with shapedAs(...)'>
    /**
     * Starts the values to update, empty, to add them with the other methods; with `columns`, as `set`. If no column is
     * set when the update is executed, no query is sent: `executeUpdate` gives 0, and `executeUpdateOne` rejects with
     * `NO_COLUMN_SETS`
     */
    dynamicSet(): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /**
     * Starts the values to update, empty, to add them with the other methods; with `columns`, as `set`. If no column is
     * set when the update is executed, no query is sent: `executeUpdate` gives 0, and `executeUpdateOne` rejects with
     * `NO_COLUMN_SETS`
     */
    dynamicSet(columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /**
     * Sets the values to update: an object with the value of each column, by its name, or by its name in the shape
     * after `shapedAs`. Called again, the values are added to the previous ones, and the last value of a column stays
     */
    set(columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /**
     * As `set`, but leaves out each value that is missing: null, undefined, an empty string (unless the connection
     * allows empty strings) or an empty array
     */
    setIfValue(columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /** As `set`, but only for the columns already set, whatever their value */
    setIfSet(columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /**
     * As `setIfSet`, but leaves out each value that is missing: null, undefined, an empty string (unless the connection
     * allows empty strings) or an empty array
     */
    setIfSetIfValue(columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /** As `set`, but only for the columns not set yet */
    setIfNotSet(columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /**
     * As `setIfNotSet`, but leaves out each value that is missing: null, undefined, an empty string (unless the
     * connection allows empty strings) or an empty array
     */
    setIfNotSetIfValue(columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /** Takes the listed columns out of the values to update */
    ignoreIfSet(...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** Keeps only the listed columns in the values to update, and takes out the others */
    keepOnly(...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /**
     * As `set`, but only for the columns already set with a value. A value is missing when it is null, undefined, an
     * empty string (unless the connection allows empty strings) or an empty array
     */
    setIfHasValue(columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /**
     * As `setIfHasValue`, but leaves out each value that is missing: null, undefined, an empty string (unless the
     * connection allows empty strings) or an empty array
     */
    setIfHasValueIfValue(columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /**
     * As `set`, but only for the columns not set, or set with a missing value. A value is missing when it is null,
     * undefined, an empty string (unless the connection allows empty strings) or an empty array
     */
    setIfHasNoValue(columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /**
     * As `setIfHasNoValue`, but leaves out each value that is missing: null, undefined, an empty string (unless the
     * connection allows empty strings) or an empty array
     */
    setIfHasNoValueIfValue(columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /**
     * Takes out of the values to update the listed columns set with a value. A value is missing when it is null,
     * undefined, an empty string (unless the connection allows empty strings) or an empty array
     */
    ignoreIfHasValue(...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /**
     * Takes out of the values to update the listed columns set with a missing value. A value is missing when it is
     * null, undefined, an empty string (unless the connection allows empty strings) or an empty array
     */
    ignoreIfHasNoValue(...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /**
     * Takes out of the values to update every column set with a missing value. A value is missing when it is null,
     * undefined, an empty string (unless the connection allows empty strings) or an empty array
     */
    ignoreAnySetWithNoValue(): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /**
     * Throws an error when it is called, so the query is never executed, if one of the listed columns is set. It checks
     * the values set so far. The error is the one given, or one with the reason `DISALLOWED_BY_QUERY_RULE` and the
     * message given; either way, `disallowedProperty` has the column
     */
    disallowIfSet(errorMessage: string, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /**
     * Throws an error when it is called, so the query is never executed, if one of the listed columns is set. It checks
     * the values set so far. The error is the one given, or one with the reason `DISALLOWED_BY_QUERY_RULE` and the
     * message given; either way, `disallowedProperty` has the column
     */
    disallowIfSet(error: Error, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /**
     * Throws an error when it is called, so the query is never executed, if one of the listed columns is not set. It
     * checks the values set so far. The error is the one given, or one with the reason `DISALLOWED_BY_QUERY_RULE` and
     * the message given; either way, `disallowedProperty` has the column
     */
    disallowIfNotSet(errorMessage: string, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /**
     * Throws an error when it is called, so the query is never executed, if one of the listed columns is not set. It
     * checks the values set so far. The error is the one given, or one with the reason `DISALLOWED_BY_QUERY_RULE` and
     * the message given; either way, `disallowedProperty` has the column
     */
    disallowIfNotSet(error: Error, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /**
     * Throws an error when it is called, so the query is never executed, if one of the listed columns is set with a
     * value. It checks the values set so far. The error is the one given, or one with the reason
     * `DISALLOWED_BY_QUERY_RULE` and the message given; either way, `disallowedProperty` has the column. A value is
     * missing when it is null, undefined, an empty string (unless the connection allows empty strings) or an empty
     * array
     */
    disallowIfValue(errorMessage: string, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /**
     * Throws an error when it is called, so the query is never executed, if one of the listed columns is set with a
     * value. It checks the values set so far. The error is the one given, or one with the reason
     * `DISALLOWED_BY_QUERY_RULE` and the message given; either way, `disallowedProperty` has the column. A value is
     * missing when it is null, undefined, an empty string (unless the connection allows empty strings) or an empty
     * array
     */
    disallowIfValue(error: Error, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /**
     * Throws an error when it is called, so the query is never executed, if one of the listed columns is not set, or
     * set with a missing value. It checks the values set so far. The error is the one given, or one with the reason
     * `DISALLOWED_BY_QUERY_RULE` and the message given; either way, `disallowedProperty` has the column. A value is
     * missing when it is null, undefined, an empty string (unless the connection allows empty strings) or an empty
     * array
     */
    disallowIfNoValue(
        errorMessage: string,
        ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]
    ): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /**
     * Throws an error when it is called, so the query is never executed, if one of the listed columns is not set, or
     * set with a missing value. It checks the values set so far. The error is the one given, or one with the reason
     * `DISALLOWED_BY_QUERY_RULE` and the message given; either way, `disallowedProperty` has the column. A value is
     * missing when it is null, undefined, an empty string (unless the connection allows empty strings) or an empty
     * array
     */
    disallowIfNoValue(error: Error, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /**
     * Throws an error when it is called, so the query is never executed, if a column that is not listed is set. It
     * checks the values set so far. The error is the one given, or one with the reason `DISALLOWED_BY_QUERY_RULE` and
     * the message given; either way, `disallowedProperty` has the column
     */
    disallowAnyOtherSet(
        errorMessage: string,
        ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]
    ): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /**
     * Throws an error when it is called, so the query is never executed, if a column that is not listed is set. It
     * checks the values set so far. The error is the one given, or one with the reason `DISALLOWED_BY_QUERY_RULE` and
     * the message given; either way, `disallowedProperty` has the column
     */
    disallowAnyOtherSet(error: Error, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** As `set`, only when `when` is true; when it is false, the query stays as it is */
    setWhen(when: boolean, columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /** As `setIfValue`, only when `when` is true; when it is false, the query stays as it is */
    setIfValueWhen(when: boolean, columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /** As `setIfSet`, only when `when` is true; when it is false, the query stays as it is */
    setIfSetWhen(when: boolean, columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /** As `setIfSetIfValue`, only when `when` is true; when it is false, the query stays as it is */
    setIfSetIfValueWhen(when: boolean, columns: OptionalUpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /** As `setIfNotSet`, only when `when` is true; when it is false, the query stays as it is */
    setIfNotSetWhen(when: boolean, columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /** As `setIfNotSetIfValue`, only when `when` is true; when it is false, the query stays as it is */
    setIfNotSetIfValueWhen(
        when: boolean,
        columns: OptionalUpdateSets<TABLE, USING, SHAPE>,
    ): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /** As `ignoreIfSet`, only when `when` is true; when it is false, the query stays as it is */
    ignoreIfSetWhen(when: boolean, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** As `keepOnly`, only when `when` is true; when it is false, the query stays as it is */
    keepOnlyWhen(when: boolean, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** As `setIfHasValue`, only when `when` is true; when it is false, the query stays as it is */
    setIfHasValueWhen(when: boolean, columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /** As `setIfHasValueIfValue`, only when `when` is true; when it is false, the query stays as it is */
    setIfHasValueIfValueWhen(
        when: boolean,
        columns: OptionalUpdateSets<TABLE, USING, SHAPE>,
    ): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /** As `setIfHasNoValue`, only when `when` is true; when it is false, the query stays as it is */
    setIfHasNoValueWhen(when: boolean, columns: UpdateSets<TABLE, USING, SHAPE>): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /** As `setIfHasNoValueIfValue`, only when `when` is true; when it is false, the query stays as it is */
    setIfHasNoValueIfValueWhen(
        when: boolean,
        columns: OptionalUpdateSets<TABLE, USING, SHAPE>,
    ): UpdateExpression<TABLE, USING, SHAPE, WHERE, 'sets', CloseJoin<FROM>>
    /** As `ignoreIfHasValue`, only when `when` is true; when it is false, the query stays as it is */
    ignoreIfHasValueWhen(when: boolean, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** As `ignoreIfHasNoValue`, only when `when` is true; when it is false, the query stays as it is */
    ignoreIfHasNoValueWhen(when: boolean, ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** As `ignoreAnySetWithNoValue`, only when `when` is true; when it is false, the query stays as it is */
    ignoreAnySetWithNoValueWhen(when: boolean): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** As `disallowIfSet`, only when `when` is true; when it is false, the query stays as it is */
    disallowIfSetWhen(
        when: boolean,
        errorMessage: string,
        ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]
    ): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** As `disallowIfSet`, only when `when` is true; when it is false, the query stays as it is */
    disallowIfSetWhen(
        when: boolean,
        error: Error,
        ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]
    ): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** As `disallowIfNotSet`, only when `when` is true; when it is false, the query stays as it is */
    disallowIfNotSetWhen(
        when: boolean,
        errorMessage: string,
        ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]
    ): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** As `disallowIfNotSet`, only when `when` is true; when it is false, the query stays as it is */
    disallowIfNotSetWhen(
        when: boolean,
        error: Error,
        ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]
    ): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** As `disallowIfValue`, only when `when` is true; when it is false, the query stays as it is */
    disallowIfValueWhen(
        when: boolean,
        errorMessage: string,
        ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]
    ): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** As `disallowIfValue`, only when `when` is true; when it is false, the query stays as it is */
    disallowIfValueWhen(
        when: boolean,
        error: Error,
        ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]
    ): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** As `disallowIfNoValue`, only when `when` is true; when it is false, the query stays as it is */
    disallowIfNoValueWhen(
        when: boolean,
        errorMessage: string,
        ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]
    ): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** As `disallowIfNoValue`, only when `when` is true; when it is false, the query stays as it is */
    disallowIfNoValueWhen(
        when: boolean,
        error: Error,
        ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]
    ): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** As `disallowAnyOtherSet`, only when `when` is true; when it is false, the query stays as it is */
    disallowAnyOtherSetWhen(
        when: boolean,
        errorMessage: string,
        ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]
    ): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>
    /** As `disallowAnyOtherSet`, only when `when` is true; when it is false, the query stays as it is */
    disallowAnyOtherSetWhen(
        when: boolean,
        error: Error,
        ...columns: UpdateColumnsForSet<TABLE, SHAPE>[]
    ): UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, CloseJoin<FROM>>

    /**
     * Adds a table or view to read in the update, `from <table>`, like the `from` of a select: the condition that
     * relates it goes in the `where`. Only the table of `update` is updated. Called again, it adds another table; the
     * tables of `from` go before the joins
     */
    from: FromFn<TABLE, USING, SHAPE, WHERE, SETS, FROM>
    /**
     * Adds a table or view joined to the update, `join <table>`, with its condition in the `on` that follows. Only the
     * table of `update` is updated
     */
    join: JoinFn<TABLE, USING, SHAPE, WHERE, SETS, FROM>
    /**
     * Adds a table or view joined to the update, `inner join <table>`, with its condition in the `on` that follows.
     * Only the table of `update` is updated
     */
    innerJoin: JoinFn<TABLE, USING, SHAPE, WHERE, SETS, FROM>
    /**
     * Adds a table or view joined to the update, `left join <table>`, with its condition in the `on` that follows; it
     * receives the table after `forUseInLeftJoin()`, whose columns can be null. Only the table of `update` is updated
     */
    leftJoin: LeftJoinFn<TABLE, USING, SHAPE, WHERE, SETS, FROM>
    /**
     * Adds a table or view joined to the update, `left outer join <table>`, with its condition in the `on` that
     * follows; it receives the table after `forUseInLeftJoin()`, whose columns can be null. Only the table of `update`
     * is updated
     */
    leftOuterJoin: LeftJoinFn<TABLE, USING, SHAPE, WHERE, SETS, FROM>
    /**
     * The condition of the join written right before. Called several times, the conditions are joined with `and`. A
     * condition without a value (of an `*IfValue` method, `onlyWhen` or `ignoreWhen`) is left out
     */
    on: OnFn<TABLE, USING, SHAPE, WHERE, SETS, FROM>
    /**
     * Adds a condition to the `where` of the update. Called several times, the conditions are joined with `and`. A
     * condition without a value (of an `*IfValue` method, `onlyWhen` or `ignoreWhen`) is left out
     */
    where(condition: LogicalValueSourceLike<USING[typeof source], any>): UpdateExpression<TABLE, USING, SHAPE, 'where given', SETS, CloseJoin<FROM>>

    /**
     * Executes the update and gives the number of updated rows. With `min` or `max`, the promise is rejected when the
     * number is lower (`MINIMUM_ROWS_NOT_REACHED`) or greater (`MAXIMUM_ROWS_EXCEEDED`); the database has already
     * updated the rows: inside a transaction, a rollback undoes it
     */
    executeUpdate: Ready<TABLE, WHERE, SETS, 'executeUpdate', (min?: number, max?: number) => Promise<number>>
    /** The SQL of the query, as it is sent to the database, with the placeholders of its parameters */
    query: Ready<TABLE, WHERE, SETS, 'query', () => string>
    /** The values of the parameters of the query, in the order of their placeholders in `query()` */
    params: Ready<TABLE, WHERE, SETS, 'params', () => unknown[]>
    /**
     * Raw SQL in fixed positions of the update (hooks), and a name and data for its execution: for what has no method,
     * like a hint. Called once, with all the hooks in the same object
     */
    customizeQuery: Ready<TABLE, WHERE, SETS, 'customizeQuery', (customization: UpdateCustomization<USING>) => ExecutableUpdate<TABLE, USING>>
    /**
     * The values of the updated rows to return, `returning ...`: an object whose properties are the values, as in a
     * select. The update is executed then with `executeUpdateNoneOrOne`, `executeUpdateOne` or `executeUpdateMany` With
     * `oldValues()` of the table, a value can be the one the row had before the update
     */
    returning: Ready<TABLE, WHERE, SETS, 'returning', ReturningFnType<TABLE, USING>>
    /**
     * The value of the updated rows to return, `returning ...`, as a single value instead of an object. The update is
     * executed then with `executeUpdateNoneOrOne`, `executeUpdateOne` or `executeUpdateMany` With `oldValues()` of the
     * table, the value can be the one the row had before the update
     */
    returningOneColumn: Ready<TABLE, WHERE, SETS, 'returningOneColumn', ReturningOneColumnFnType<TABLE, USING>>
}

type UpdateColumnsForSet<TABLE extends HasSource<any>, SHAPE> = SHAPE extends AnyResolvedShape ? ColumnsForSetOfWithShape<TABLE, SHAPE> : ColumnsForSetOf<TABLE>

type Ready<TABLE extends HasSource<any>, WHERE extends UpdateWhereState, SETS extends UpdateSetsState, WHAT extends string, FN> = [SETS, WHERE] extends [
    'sets',
    'where given' | 'where optional',
]
    ? FN
    : CompileErrorInThisState<
          TABLE,
          | (SETS extends 'no sets' ? `${WHAT} needs the values to set first: call set(...)` : never)
          | (WHERE extends 'where required'
                ? `${WHAT} needs a where first: add where(...), or start with updateAllowingNoWhere(...) to update every row`
                : never)
      >

type CloseJoin<FROM extends UpdateFromState> = FROM extends 'join open' ? 'joins' : FROM

type FromFn<
    TABLE extends HasSource<any>,
    USING extends HasSource<any>,
    SHAPE,
    WHERE extends UpdateWhereState,
    SETS extends UpdateSetsState,
    FROM extends UpdateFromState,
> = FROM extends 'join open' | 'joins'
    ? CompileError<'from after a join is not available: write the tables of from before the joins'>
    : <T2 extends TableOrViewLike<any>, OUTER extends NSource = never>(
          table: T2 & OfSameDB<TABLE> & MaybeRefersToOuterSources<OUTER> & WithoutOuterSources<OUTER, 'The from of an update'>,
      ) => UpdateExpression<TABLE, USING | T2, SHAPE, WHERE, SETS, FROM extends 'no from or join' ? 'one from' : 'several from'>

type JoinFn<
    TABLE extends HasSource<any>,
    USING extends HasSource<any>,
    SHAPE,
    WHERE extends UpdateWhereState,
    SETS extends UpdateSetsState,
    FROM extends UpdateFromState,
> = FROM extends 'several from'
    ? CompileError<'a join after several tables of from is not available: it would bind only to the last one; write the condition in the where'>
    : FROM extends 'no from or join'
      ? // Right after the table of the update, only MariaDB and MySQL write a join; after a table of from, every
        // database does
        TABLE extends OfDB<'mariaDB' | 'mySql'>
          ? <T2 extends TableOrViewLike<any>, OUTER extends NSource = never>(
                table: T2 & OfSameDB<TABLE> & MaybeRefersToOuterSources<OUTER> & WithoutOuterSources<OUTER, 'A join of an update'>,
            ) => UpdateExpression<TABLE, USING | T2, SHAPE, WHERE, SETS, 'join open'>
          : UpdateJoinNotAvailable<TABLE>
      : <T2 extends TableOrViewLike<any>, OUTER extends NSource = never>(
            table: T2 & OfSameDB<TABLE> & MaybeRefersToOuterSources<OUTER> & WithoutOuterSources<OUTER, 'A join of an update'>,
        ) => UpdateExpression<TABLE, USING | T2, SHAPE, WHERE, SETS, 'join open'>

type LeftJoinFn<
    TABLE extends HasSource<any>,
    USING extends HasSource<any>,
    SHAPE,
    WHERE extends UpdateWhereState,
    SETS extends UpdateSetsState,
    FROM extends UpdateFromState,
> = FROM extends 'several from'
    ? CompileError<'a join after several tables of from is not available: it would bind only to the last one; write the condition in the where'>
    : FROM extends 'no from or join'
      ? TABLE extends OfDB<'mariaDB' | 'mySql'>
          ? <T2 extends ForUseInLeftJoin<any>, OUTER extends NSource = never>(
                source: T2 & OfSameDB<TABLE> & MaybeRefersToOuterSources<OUTER> & WithoutOuterSources<OUTER, 'A join of an update'>,
            ) => UpdateExpression<TABLE, USING | T2, SHAPE, WHERE, SETS, 'join open'>
          : UpdateJoinNotAvailable<TABLE>
      : <T2 extends ForUseInLeftJoin<any>, OUTER extends NSource = never>(
            source: T2 & OfSameDB<TABLE> & MaybeRefersToOuterSources<OUTER> & WithoutOuterSources<OUTER, 'A join of an update'>,
        ) => UpdateExpression<TABLE, USING | T2, SHAPE, WHERE, SETS, 'join open'>

type OnFn<
    TABLE extends HasSource<any>,
    USING extends HasSource<any>,
    SHAPE,
    WHERE extends UpdateWhereState,
    SETS extends UpdateSetsState,
    FROM extends UpdateFromState,
> = FROM extends 'join open'
    ? (condition: LogicalValueSourceLike<USING[typeof source], any>) => UpdateExpression<TABLE, USING, SHAPE, WHERE, SETS, 'join open'>
    : CompileError<'on goes right after its join: join(...).on(...)'>

// Only MariaDB and MySQL write a join right after the table of the update; the others take the other tables with
// from(...), and the joins after it
type UpdateJoinNotAvailable<TABLE extends HasSource<any>> = NotOnThisDatabase<
    TABLE,
    'join right after the table of an update',
    'MariaDB and MySQL',
    'Add the other table with from(...), and join after it if needed'
>

export type UpdateSets<TABLE extends HasSource<any>, USING extends HasSource<any>, SHAPE> = UpdateSetsContent<TABLE, USING[typeof source], SHAPE>
export type UpdateSetsContent<CONTAINER, ALLOWING extends NSource, SHAPE> = SHAPE extends AnyResolvedShape
    ? {
          [P in RequiredColumnsForSetOf<SHAPE>]?: InputTypeOfColumnAllowing<SHAPE, P, ALLOWING>
      } & {
          [P in OptionalColumnsForSetOf<SHAPE>]?: InputTypeOfOptionalColumnAllowing<SHAPE, P, ALLOWING>
      }
    : {
          [P in RequiredColumnsForSetOf<CONTAINER>]?: InputTypeOfColumnAllowing<CONTAINER, P, ALLOWING>
      } & {
          [P in OptionalColumnsForSetOf<CONTAINER>]?: InputTypeOfOptionalColumnAllowing<CONTAINER, P, ALLOWING>
      }

type UpdateValueOf<COLUMN> = COLUMN extends AnyValueSource ? ValueSourceValueType<COLUMN> : UpdateValuesOfGroup<COLUMN>

export type UpdateValues<CONTAINER, SHAPE> = SHAPE extends AnyResolvedShape
    ? {
          [P in RequiredColumnsForSetOf<SHAPE>]?: UpdateValueOf<SHAPE[P]>
      } & {
          [P in OptionalColumnsForSetOf<SHAPE>]?: UpdateValueOf<SHAPE[P]>
      }
    : {
          [P in RequiredColumnsForSetOf<CONTAINER>]?: UpdateValueOf<CONTAINER[P]>
      } & {
          [P in OptionalColumnsForSetOf<CONTAINER>]?: UpdateValueOf<CONTAINER[P]>
      }

export type UpdateShape<TABLE extends HasSource<any>, USING extends HasSource<any>> =
    TABLE extends OfDB<'mariaDB' | 'mySql'>
        ? ShapeOfColumns<(ValueSourceOf<USING[typeof source]> & WritableDBColumn) | ColumnPathsOf<TABLE>>
        : ShapeOfColumns<(ValueSourceOf<TABLE[typeof source]> & WritableDBColumn) | ColumnPathsOf<TABLE>>

export type OptionalUpdateSets<TABLE extends HasSource<any>, USING extends HasSource<any>, SHAPE> = OptionalUpdateSetsContent<
    TABLE,
    USING[typeof source],
    SHAPE
>
export type OptionalUpdateSetsContent<TABLE, ALLOWING extends NSource, SHAPE> = SHAPE extends AnyResolvedShape
    ? {
          [P in RequiredColumnsForSetOf<SHAPE>]?: InputTypeOfColumnAllowing<SHAPE, P, ALLOWING, 'ifValue'> | null | undefined
      } & {
          [P in OptionalColumnsForSetOf<SHAPE>]?: InputTypeOfOptionalColumnAllowing<SHAPE, P, ALLOWING, 'ifValue'> | null | undefined
      }
    : {
          [P in RequiredColumnsForSetOf<TABLE>]?: InputTypeOfColumnAllowing<TABLE, P, ALLOWING, 'ifValue'> | null | undefined
      } & {
          [P in OptionalColumnsForSetOf<TABLE>]?: InputTypeOfOptionalColumnAllowing<TABLE, P, ALLOWING, 'ifValue'> | null | undefined
      }

type InputTypeOfColumnAllowing<CONTAINER, K extends ColumnsKeyOf<CONTAINER>, ALLOWING extends NSource, MODE = 'value'> = CONTAINER[K] extends AnyValueSource
    ? InputOfColumn<CONTAINER[K], ALLOWING>
    : PartialInputOfGroup<CONTAINER[K], ALLOWING, MODE extends 'ifValue' ? null | undefined : never>

type InputTypeOfOptionalColumnAllowing<
    CONTAINER,
    K extends ColumnsKeyOf<CONTAINER>,
    ALLOWING extends NSource,
    MODE = 'value',
> = CONTAINER[K] extends AnyValueSource
    ? InputOfOptionalColumn<CONTAINER[K], ALLOWING>
    : PartialInputOfGroup<CONTAINER[K], ALLOWING, MODE extends 'ifValue' ? null | undefined : never> | null | undefined

export interface ExecutableUpdateReturning<TABLE extends HasSource<any>, USING extends HasSource<any>, COLUMNS, RESULT>
    extends UpdateExpressionBase<TABLE, USING>, ExecutableUpdateQueryLike<NNoTableOrViewRequiredFrom<TABLE[typeof source]>, RESULT> {
    /**
     * Executes the update and gives the returned row, or `null` when no row was updated. More than one row rejects the
     * promise (`MORE_THAN_ONE_ROW`), after the database has updated them
     */
    executeUpdateNoneOrOne(): Promise<(COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] }) | null>
    /**
     * Executes the update and gives the returned row. No row rejects the promise (`NO_RESULT`), and more than one too
     * (`MORE_THAN_ONE_ROW`), after the database has updated them
     */
    executeUpdateOne(): Promise<COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] }>
    /**
     * Executes the update and gives the returned rows, an empty array when none was updated. With `min` or `max`, the
     * promise is rejected when the number of rows is lower (`MINIMUM_ROWS_NOT_REACHED`) or greater
     * (`MAXIMUM_ROWS_EXCEEDED`); the database has already updated the rows: inside a transaction, a rollback undoes it
     */
    executeUpdateMany(min?: number, max?: number): Promise<(COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[]>

    /** The SQL of the query, as it is sent to the database, with the placeholders of its parameters */
    query(): string
    /** The values of the parameters of the query, in the order of their placeholders in `query()` */
    params(): unknown[]
}

export interface CustomizableExecutableUpdateReturning<
    TABLE extends HasSource<any>,
    USING extends HasSource<any>,
    COLUMNS,
    RESULT,
> extends ExecutableUpdateReturning<TABLE, USING, COLUMNS, RESULT> {
    /**
     * Raw SQL in fixed positions of the update (hooks), and a name and data for its execution: for what has no method,
     * like a hint. Called once, with all the hooks in the same object
     */
    customizeQuery(customization: UpdateCustomization<USING>): ExecutableUpdateReturning<TABLE, USING, COLUMNS, RESULT>
}

export interface CustomizableExecutableUpdateProjectableAsNullable<
    TABLE extends HasSource<any>,
    USING extends HasSource<any>,
    COLUMNS,
> extends CustomizableExecutableUpdateReturning<TABLE, USING, COLUMNS, ResultObjectValues<COLUMNS>> {
    /**
     * The optional values of the returned rows as properties that are always present, with `null` when there is no
     * value, instead of properties that are missing
     */
    projectingOptionalValuesAsNullable(): CustomizableExecutableUpdateReturning<TABLE, USING, COLUMNS, ResultObjectValuesProjectedAsNullable<COLUMNS>>
}

type ReturningFnType<TABLE extends HasSource<any>, USING extends HasSource<any>> =
    TABLE extends OfDB<'postgreSql' | 'sqlServer' | 'oracle'>
        ? <COLUMNS extends UpdateReturningColumns<USING[typeof source] | NOldValuesFrom<TABLE[typeof source]>>>(
              columns: COLUMNS,
          ) => CustomizableExecutableUpdateProjectableAsNullable<TABLE, USING, COLUMNS>
        : TABLE extends OfDB<'mariaDB'>
          ? USING[typeof source] extends TABLE[typeof source] | NNoTableOrViewRequiredFrom<TABLE[typeof source]>
              ? <COLUMNS extends UpdateReturningColumns<USING[typeof source] | NOldValuesFrom<TABLE[typeof source]>>>(
                    columns: COLUMNS,
                ) => CustomizableExecutableUpdateProjectableAsNullable<TABLE, USING, COLUMNS>
              : NotOnThisDatabase<TABLE, 'returning in an update with from', 'Oracle, PostgreSQL, SQLite and SQL Server'>
          : TABLE extends OfDB<'sqlite'>
            ? <COLUMNS extends UpdateReturningColumns<TABLE[typeof source] | NNoTableOrViewRequiredFrom<TABLE[typeof source]>>>(
                  columns: COLUMNS,
              ) => CustomizableExecutableUpdateProjectableAsNullable<TABLE, USING, COLUMNS>
            : NotOnThisDatabase<TABLE, 'returning in an update', 'MariaDB, Oracle, PostgreSQL, SQLite and SQL Server'>

type ReturningOneColumnFnType<TABLE extends HasSource<any>, USING extends HasSource<any>> =
    TABLE extends OfDB<'postgreSql' | 'sqlServer' | 'oracle'>
        ? <COLUMN extends ValueSourceOf<USING[typeof source] | NOldValuesFrom<TABLE[typeof source]>>>(
              column: COLUMN,
          ) => CustomizableExecutableUpdateReturning<TABLE, USING, COLUMN, ValueSourceValueTypeForResult<COLUMN>>
        : TABLE extends OfDB<'mariaDB'>
          ? USING[typeof source] extends TABLE[typeof source] | NNoTableOrViewRequiredFrom<TABLE[typeof source]>
              ? <COLUMN extends ValueSourceOf<USING[typeof source] | NOldValuesFrom<TABLE[typeof source]>>>(
                    column: COLUMN,
                ) => CustomizableExecutableUpdateReturning<TABLE, USING, COLUMN, ValueSourceValueTypeForResult<COLUMN>>
              : NotOnThisDatabase<TABLE, 'returningOneColumn in an update with from', 'Oracle, PostgreSQL, SQLite and SQL Server'>
          : TABLE extends OfDB<'sqlite'>
            ? <COLUMN extends ValueSourceOf<TABLE[typeof source] | NNoTableOrViewRequiredFrom<TABLE[typeof source]>>>(
                  column: COLUMN,
              ) => CustomizableExecutableUpdateReturning<TABLE, USING, COLUMN, ValueSourceValueTypeForResult<COLUMN>>
            : NotOnThisDatabase<TABLE, 'returningOneColumn in an update', 'MariaDB, Oracle, PostgreSQL, SQLite and SQL Server'>

export type UpdateReturningColumns<SOURCE extends NSource> = DataToProject<SOURCE>
