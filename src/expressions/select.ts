import type {
    ForUseInLeftJoin,
    TableOrViewLike,
    NoTableOrViewRequired,
    MaybeRefersToOuterSources,
    OuterSourcesOf,
    OuterSourcesRequired,
} from '../tables/TableOrViewLike.js'
import type { HasSource, OfDB, OfSameDB } from '../vocabulary/sources.js'
import type { RawFragment } from '../nodes/RawFragment.js'
import type { RecursiveWithView, WithView } from '../tables/tableOrViewTypes.js'
import type { resultType, compoundableColumns, valueType, source, queryState, columnsType, missingGroupBy, recursivePartShape } from '../vocabulary/marks.js'
import type {
    NNoTableOrViewRequired,
    NGetDBFrom,
    NWithoutConstant,
    NIsConstant,
    NAnyNoTableOrViewRequired,
    NNoTableOrViewRequiredFrom,
    NRecursiveFrom,
    NSource,
    NSourceAllowingAggregate,
    NWithColumnSource,
    NWithFrom,
    NWithSameDB,
} from '../vocabulary/sourceName.js'
import type { DataToProject, GetDataToProjectSource, NonAggregatedColumnNames, RequiredColumnNames } from '../complexProjections/dataToProject.js'
import type { ResultObjectValuesProjectedAsNullable } from '../complexProjections/resultWithOptionalsAsNull.js'
import type { ResultObjectValues } from '../complexProjections/resultWithOptionalsAsUndefined.js'
import type { ColumnsForCompound } from '../complexProjections/compound.js'
import type { ColumnsForRecursiveView, ColumnsForWithView } from '../complexProjections/asWithView.js'
import type {
    ValueSource,
    LogicalValueSourceLike,
    ValueSourceLike,
    RemapValueSourceLikeType,
    RemapValueSourceType,
    RemapValueSourceTypeWithOptionalType,
} from '../typeSystem/base.js'
import type { IntType } from '../typeSystem/number.js'
import type { ConstIntegerValueSourceLike, IntegerValueSourceLike } from '../typeSystem/numeric.js'
import type { AnyValueSource, ExecutableSelectQueryLike, ValueSourceOf, ValueSourceValueTypeForResult, TypedValueSource } from '../typeSystem/valueSource.js'
import type { AggregatedArrayType } from '../typeSystem/aggregatedArrays.js'
import type { BooleanType } from '../typeSystem/logical.js'
import type { CompileError, NotOnThisDatabase } from '../vocabulary/compileErrors.js'

export type OrderByMode =
    | 'asc'
    | 'desc'
    | 'asc nulls first'
    | 'asc nulls last'
    | 'desc nulls first'
    | 'desc nulls last'
    | 'insensitive'
    | 'asc insensitive'
    | 'desc insensitive'
    | 'asc nulls first insensitive'
    | 'asc nulls last insensitive'
    | 'desc nulls first insensitive'
    | 'desc nulls last insensitive'

/** The customization of a select; SCOPE is what its fragments can refer to */
export interface SelectCustomization<SCOPE extends HasSource<any>> {
    /** Raw SQL right after the `select` keyword, before the `distinct`: for a hint or a modifier, never a column */
    afterSelectKeyword?: RawFragment<SCOPE[typeof source]>
    /** Raw SQL before the columns, after the `distinct`: for a hint or a modifier, never a column */
    beforeColumns?: RawFragment<SCOPE[typeof source]>
    /** A `window` clause; the library writes the `window` keyword */
    customWindow?: RawFragment<SCOPE[typeof source]>
    /** An item of the `order by`, before the items of `orderBy` */
    beforeOrderByItems?: RawFragment<SCOPE[typeof source]>
    /** An item of the `order by`, after the items of `orderBy` */
    afterOrderByItems?: RawFragment<SCOPE[typeof source]>
    /** Raw SQL at the beginning of the query, before the `with` */
    beforeQuery?: RawFragment<SCOPE[typeof source]>
    /** Raw SQL at the end of the query, after the `limit` and the `offset` */
    afterQuery?: RawFragment<SCOPE[typeof source]>
    /** When the select is used as a view of a `with` (`forUseInQueryAs`), raw SQL before its opening parenthesis */
    beforeWithQuery?: RawFragment<SCOPE[typeof source]>
    /** When the select is used as a view of a `with` (`forUseInQueryAs`), raw SQL after its closing parenthesis */
    afterWithQuery?: RawFragment<SCOPE[typeof source]>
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

/** The customization of a compound select; SCOPE is what its fragments can refer to */
export interface CompoundSelectCustomization<SCOPE extends HasSource<any>> {
    /** Raw SQL at the beginning of the compound select */
    beforeQuery?: RawFragment<SCOPE[typeof source]>
    /** Raw SQL at the end of the compound select */
    afterQuery?: RawFragment<SCOPE[typeof source]>
    /** When the select is used as a view of a `with` (`forUseInQueryAs`), raw SQL before its opening parenthesis */
    beforeWithQuery?: RawFragment<SCOPE[typeof source]>
    /** When the select is used as a view of a `with` (`forUseInQueryAs`), raw SQL after its closing parenthesis */
    afterWithQuery?: RawFragment<SCOPE[typeof source]>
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

/*
 * The clauses a select has, in the hover of the query:
 * - 'distinct': started with selectDistinctFrom or subSelectDistinctUsing
 * - 'several from', 'join', 'join open': the tables; 'join open' while the last join can still take its on
 * - 'where', 'connect by', 'select', 'group by', 'having', 'order by', 'ordering siblings', 'limit', 'offset',
 *   'customized' (customizeQuery), 'nullable optionals' (projectingOptionalValuesAsNullable): the clauses written
 * - 'required result': the column of selectCountAll, which always has a value
 * - 'recursive': after recursiveUnion*; what follows applies to the recursive query
 * - 'compound': a union, intersect, except or minus
 */
export type SelectClause =
    | 'distinct'
    | 'several from'
    | 'join'
    | 'join open'
    | 'where'
    | 'connect by'
    | 'select'
    | 'group by'
    | 'having'
    | 'order by'
    | 'ordering siblings'
    | 'limit'
    | 'offset'
    | 'customized'
    | 'nullable optionals'
    | 'required result'
    | 'recursive'
    | 'compound'

// The clauses of the tables: from and join go before any other
type TableClause = 'distinct' | 'several from' | 'join' | 'join open'

// What a select refers to: FROM and REQUIRED (see README.md, "A statement as interfaces")
type ScopeOf<FROM extends HasSource<any>, REQUIRED extends HasSource<any>> = FROM[typeof source] | REQUIRED[typeof source]
// Whether the select refers to tables of the outer query (a select of subSelectUsing, or one that reads a with of it)
type IsSubselect<REQUIRED extends HasSource<any>> = [REQUIRED[typeof source]] extends [NAnyNoTableOrViewRequired] ? false : true

// Gate, and why IsAny isn't written with `1 & CLAUSES`: see README.md, "A statement as interfaces"
type Gate<CLAUSES, MESSAGE extends string, MEMBER> = IsAny<CLAUSES> extends true ? any : [MESSAGE] extends [never] ? MEMBER : CompileError<MESSAGE>
type IsAny<CLAUSES> = boolean extends (CLAUSES extends never ? true : false) ? true : false
type First<A extends string, B extends string> = [A] extends [never] ? B : A

/**
 * What limit and offset take besides a number: an integer of the query of no table that is never null. On MySQL and
 * MariaDB, only one given with `const`: their limit takes a number or a parameter, never an expression nor a subquery
 */
type LimitValueSource<REQUIRED extends HasSource<any>> = [REQUIRED] extends [OfDB<'mySql' | 'mariaDB'>]
    ? ConstIntegerValueSourceLike<NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>>
    : IntegerValueSourceLike<NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>>
type NeedsColumns<CLAUSES, WHAT extends string> = 'select' extends CLAUSES
    ? never
    : `${WHAT} needs the columns first: add select(...), selectOneColumn(...) or selectCountAll()`
type Once<CLAUSES, CLAUSE extends SelectClause, WHAT extends string> = CLAUSE extends CLAUSES ? `${WHAT} is already in the query: it is given once` : never
type NotAfterRecursive<CLAUSES, WHAT extends string> = 'recursive' extends CLAUSES
    ? `${WHAT} after recursiveUnion is not available: what follows recursiveUnion applies to the recursive query; write it before recursiveUnion(...)`
    : never
type TablesFirst<CLAUSES, WHAT extends string> = [Exclude<CLAUSES, TableClause>] extends [never]
    ? never
    : `${WHAT} goes with the tables, before the other clauses: write it right after selectFrom(...) or its joins`
type NotOnSubselect<REQUIRED extends HasSource<any>, WHAT extends string> =
    IsSubselect<REQUIRED> extends false
        ? never
        : `${WHAT} is not available on a select that refers to tables of the outer query (a select of subSelectUsing, or one that reads a with of it): use it inside that query`

// The check of the group by: see README.md, "A statement as interfaces"
type SelectColumnKind<SOURCE, CONSTANTS> = [Extract<SOURCE, `${string}/aggregate/`>] extends [never]
    ? [Exclude<SOURCE, `${string}/noTableOrViewRequired/${string}` | CONSTANTS>] extends [never]
        ? never
        : 'notAggregated'
    : 'aggregate'
type SelectColumnsKinds<COLUMNS, CONSTANTS = never> = unknown extends COLUMNS
    ? never // a column typed any can't be told apart
    : COLUMNS extends HasSource<infer SOURCE>
      ? SelectColumnKind<SOURCE, CONSTANTS>
      : COLUMNS extends object
        ? { [K in keyof COLUMNS]-?: SelectColumnsKinds2<Exclude<COLUMNS[K], undefined>, CONSTANTS> }[keyof COLUMNS]
        : never
type SelectColumnsKinds2<COLUMNS, CONSTANTS> = unknown extends COLUMNS
    ? never
    : COLUMNS extends HasSource<infer SOURCE>
      ? SelectColumnKind<SOURCE, CONSTANTS>
      : COLUMNS extends object
        ? { [K in keyof COLUMNS]-?: SelectColumnsKinds3<Exclude<COLUMNS[K], undefined>, CONSTANTS> }[keyof COLUMNS]
        : never
type SelectColumnsKinds3<COLUMNS, CONSTANTS> = unknown extends COLUMNS
    ? never
    : COLUMNS extends HasSource<infer SOURCE>
      ? SelectColumnKind<SOURCE, CONSTANTS>
      : COLUMNS extends object
        ? { [K in keyof COLUMNS]-?: SelectColumnsKinds4<Exclude<COLUMNS[K], undefined>, CONSTANTS> }[keyof COLUMNS]
        : never
type SelectColumnsKinds4<COLUMNS, CONSTANTS> = unknown extends COLUMNS
    ? never
    : COLUMNS extends HasSource<infer SOURCE>
      ? SelectColumnKind<SOURCE, CONSTANTS>
      : COLUMNS extends object
        ? { [K in keyof COLUMNS]-?: SelectColumnsKinds5<Exclude<COLUMNS[K], undefined>, CONSTANTS> }[keyof COLUMNS]
        : never
type SelectColumnsKinds5<COLUMNS, CONSTANTS> = unknown extends COLUMNS
    ? never
    : COLUMNS extends HasSource<infer SOURCE>
      ? SelectColumnKind<SOURCE, CONSTANTS>
      : COLUMNS extends object
        ? { [K in keyof COLUMNS]-?: SelectColumnsKindOfValue<Exclude<COLUMNS[K], undefined>, CONSTANTS> }[keyof COLUMNS]
        : never
type SelectColumnsKindOfValue<COLUMNS, CONSTANTS> = unknown extends COLUMNS
    ? never
    : COLUMNS extends HasSource<infer SOURCE>
      ? SelectColumnKind<SOURCE, CONSTANTS>
      : never
type MissingGroupBy<COLUMNS, CLAUSES, CONSTANTS = never> = 'group by' extends CLAUSES
    ? false
    : 'compound' extends CLAUSES
      ? false // its first select was checked when the compound was made
      : 'aggregate' extends SelectColumnsKinds<COLUMNS, CONSTANTS>
        ? 'notAggregated' extends SelectColumnsKinds<COLUMNS, CONSTANTS>
            ? true
            : false
        : false
type GroupByCheck<COLUMNS, CLAUSES, CONSTANTS = never> =
    MissingGroupBy<COLUMNS, CLAUSES, CONSTANTS> extends true
        ? CompileError<'The select has an aggregate and other columns that are not aggregated: group them with groupByNonAggregatedColumns() or groupBy(...)'>
        : unknown

/**
 * The same check for a select received by another query (an arm of a compound select, exists, an insert from a
 * select), on the argument: `select: SELECT & SelectGroupByCheck<SELECT>`. Deferred with a generic table, as the
 * check of the this.
 */
export type SelectGroupByCheck<SELECT> = SELECT extends { [missingGroupBy]: true }
    ? CompileError<'The select has an aggregate and other columns that are not aggregated: group them with groupByNonAggregatedColumns() or groupBy(...)'>
    : unknown

type SelectQueryMark<CLAUSES, REQUIRED extends HasSource<NSource>> =
    IsAny<CLAUSES> extends true
        ? any
        : 'select' extends CLAUSES
          ? 'recursive' extends CLAUSES
              ? RecursiveSelectQueryMark<REQUIRED>
              : 'ExecutableSelectQuery'
          : 'SelectWithoutColumns'

// The with of a select that refers to the tables of the outer query is written inside that query: SQL Server has no with
// inside a query, and Oracle and MariaDB don't let it refer to the outer query. So a recursive select that refers to
// them, or a compound select whose first select is one, is no select another query can take there (exists, in, a
// compound, a fragment), and forUseAsInlineQueryValue and forUseAsInlineAggregatedArrayValue reject such a select
// there (forUseInQueryAs rejects there any select that refers to the outer query, recursive or not)
type RecursiveSelectQueryMark<REQUIRED extends HasSource<NSource>> = [REQUIRED] extends [OfDB<'sqlServer' | 'oracle' | 'mariaDB'>]
    ? IsSubselect<REQUIRED> extends true
        ? 'A recursive select that refers to tables of the outer query is not available inside another query on MariaDB, Oracle and SQL Server; it is on MySQL, PostgreSQL and SQLite'
        : 'ExecutableSelectQuery'
    : 'ExecutableSelectQuery'

type ExecutableSelectColumns<COLUMNS> = COLUMNS extends AnyValueSource
    ? RemapValueSourceLikeType<any, COLUMNS>
    : {
          [P in keyof COLUMNS]: RemapValueSourceLikeType<any, COLUMNS[P]>
      }

/** A select that can be another arm of a union, intersect, except or minus of a select of SOURCE */
export interface CompoundableSelectLike<SOURCE extends NSource, COLUMNS, RESULT> extends ExecutableSelectQueryLike<
    SOURCE,
    ExecutableSelectColumns<COLUMNS>,
    RESULT
> {
    // A mapped type in place, not the alias: see README.md, "CompoundableSelectLike and the mark of the columns"
    [compoundableColumns]: (input: { [K in keyof ColumnsForCompound<any, COLUMNS>]: ColumnsForCompound<any, COLUMNS>[K] }) => {
        [K in keyof ColumnsForCompound<any, COLUMNS>]: ColumnsForCompound<any, COLUMNS>[K]
    }
}

/**
 * A select as it is built. Each method returns a new query and leaves the one it is called on as it was, so a query can
 * be refined in several ways from the same starting point.
 *
 * The tables go first (from, join, and on right after its join); the other clauses follow in any order, where, having
 * and on joined with `and` when they are given several times. A union, intersect, except or minus gives a
 * CompoundSelectExpression, and what follows recursiveUnion applies to the recursive query.
 */
export interface SelectExpression<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> {
    [source]: NWithoutConstant<REQUIRED[typeof source]>
    [queryState]: SelectQueryMark<CLAUSES, REQUIRED>
    // Whether the select needs a group by it doesn't have: read where the select is used inside another query
    [missingGroupBy]: MissingGroupBy<COLUMNS, CLAUSES, REQUIRED[typeof source]>
    // What the recursive part of a recursive select can't have, read when the select is that part
    [recursivePartShape]: RecursivePartShape<CLAUSES, COLUMNS>
    [resultType]: RESULT
    [columnsType]: ExecutableSelectColumns<COLUMNS>
    // A mapped type in place, not the alias: see README.md, "CompoundableSelectLike and the mark of the columns"
    [compoundableColumns]: (input: { [K in keyof ColumnsForCompound<any, COLUMNS>]: ColumnsForCompound<any, COLUMNS>[K] }) => {
        [K in keyof ColumnsForCompound<any, COLUMNS>]: ColumnsForCompound<any, COLUMNS>[K]
    }

    /**
     * Adds another table or view to the `from`, separated by a comma: the condition that relates it goes in the
     * `where`. The tables go before the other clauses, and the tables of `from` before the joins
     */
    from: FromFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>
    /**
     * Adds a table or view joined to the query, `join <table>`, with its condition in the `on` that follows: a row is
     * kept only when it has a matching row in the table
     */
    join: JoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'join'>
    /**
     * Adds a table or view joined to the query, `inner join <table>`, with its condition in the `on` that follows: a
     * row is kept only when it has a matching row in the table
     */
    innerJoin: JoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'innerJoin'>
    /**
     * Adds a table or view joined to the query, `left join <table>`, with its condition in the `on` that follows: a row
     * without a matching row in the table is kept, with nulls in its columns. It receives the table after
     * `forUseInLeftJoin()`, whose columns can be null
     */
    leftJoin: LeftJoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'leftJoin'>
    /**
     * Adds a table or view joined to the query, `left outer join <table>`, with its condition in the `on` that follows:
     * a row without a matching row in the table is kept, with nulls in its columns. It receives the table after
     * `forUseInLeftJoin()`, whose columns can be null
     */
    leftOuterJoin: LeftJoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'leftOuterJoin'>
    /**
     * As `join`, but the join is written only when the query uses the table: one of its columns is selected, or it is
     * in a condition that wasn't left out because it had no value. Leaving out an inner join also keeps the rows it
     * would drop
     */
    optionalJoin: JoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'optionalJoin'>
    /**
     * As `innerJoin`, but the join is written only when the query uses the table: one of its columns is selected, or it
     * is in a condition that wasn't left out because it had no value. Leaving out an inner join also keeps the rows it
     * would drop
     */
    optionalInnerJoin: JoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'optionalInnerJoin'>
    /**
     * As `leftJoin`, but the join is written only when the query uses the table: one of its columns is selected, or it
     * is in a condition that wasn't left out because it had no value
     */
    optionalLeftJoin: LeftJoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'optionalLeftJoin'>
    /**
     * As `leftOuterJoin`, but the join is written only when the query uses the table: one of its columns is selected,
     * or it is in a condition that wasn't left out because it had no value
     */
    optionalLeftOuterJoin: LeftJoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'optionalLeftOuterJoin'>
    /**
     * The condition of the join written right before. Called several times, the conditions are joined with `and`. A
     * condition without a value (of an `*IfValue` method, `onlyWhen` or `ignoreWhen`) is left out
     */
    on: OnFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>

    /**
     * Adds a condition to the `where`: only the rows that meet it are read. Called several times, the conditions are
     * joined with `and`. A condition without a value (of an `*IfValue` method, `onlyWhen` or `ignoreWhen`) is left out
     */
    where: Gate<
        CLAUSES,
        NotAfterRecursive<CLAUSES, 'where'>,
        (
            condition: LogicalValueSourceLike<ScopeOf<FROM, REQUIRED>, any>,
        ) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'where', RESULT, COLUMNS>
    >
    /**
     * Oracle's hierarchical query: the condition of the starting rows, `start with ...`, before its `connectBy`.
     * Without it, every row is a starting row
     */
    startWith: StartWithFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>
    /**
     * Oracle's hierarchical query: the condition that links a row with the previous level, `connect by ...`. The
     * function receives `prior`, which gives the column of the row of the previous level
     */
    connectBy: ConnectByFn<'connectBy', FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>
    /**
     * As `connectBy`, `connect by nocycle ...`, for data that can have a cycle: it doesn't follow the row that closes
     * the cycle, where `connectBy` makes Oracle raise an error
     */
    connectByNoCycle: ConnectByFn<'connectByNoCycle', FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>

    /**
     * The columns of the result: an object whose properties are the values to return (columns, expressions, aggregates,
     * or objects of them). Written once
     */
    select: Gate<
        CLAUSES,
        First<NotAfterRecursive<CLAUSES, 'select'>, Once<CLAUSES, 'select', 'select'>>,
        <COLUMNS2 extends SelectColumns<NSourceAllowingAggregate<ScopeOf<FROM, REQUIRED>>>>(
            columns: COLUMNS2,
        ) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'select', ResultObjectValues<COLUMNS2>, COLUMNS2>
    >
    /** The only column of the result: each row is that value, not an object. Written once */
    selectOneColumn: Gate<
        CLAUSES,
        First<NotAfterRecursive<CLAUSES, 'selectOneColumn'>, Once<CLAUSES, 'select', 'select'>>,
        <COLUMN extends ValueSourceOf<NSourceAllowingAggregate<ScopeOf<FROM, REQUIRED>>>>(
            column: COLUMN,
        ) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'select', ValueSourceValueTypeForResult<COLUMN>, COLUMN>
    >
    /** The number of rows, `count(*)`, as the only column of the result; it always has a value. Written once */
    selectCountAll: Gate<
        CLAUSES,
        First<NotAfterRecursive<CLAUSES, 'selectCountAll'>, Once<CLAUSES, 'select', 'select'>>,
        () => SelectExpression<
            FROM,
            REQUIRED,
            Exclude<CLAUSES, 'join open'> | 'select' | 'required result',
            number,
            ValueSource<NNoTableOrViewRequired<NGetDBFrom<REQUIRED[typeof source]>>, IntType, 'required'>
        >
    >

    /**
     * Adds columns to the `group by`: the rows with the same values in them form one row of the result, where the other
     * columns must be aggregated. It receives names of the columns of the select or values. Called several times, the
     * columns are added
     */
    groupBy: Gate<CLAUSES, NotAfterRecursive<CLAUSES, 'groupBy'>, GroupByFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * Groups by every column of the select that isn't an aggregate, and the part outside the aggregate of a column that
     * mixes both, leaving out the ones already grouped
     */
    groupByNonAggregatedColumns: Gate<
        CLAUSES,
        First<NotAfterRecursive<CLAUSES, 'groupByNonAggregatedColumns'>, NeedsColumns<CLAUSES, 'groupByNonAggregatedColumns'>>,
        () => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'group by', RESULT, COLUMNS>
    >
    /**
     * Adds a condition to the `having`: it chooses the rows after grouping, so it can use aggregates. After a
     * `groupBy`. Called several times, the conditions are joined with `and`. A condition without a value (of an
     * `*IfValue` method, `onlyWhen` or `ignoreWhen`) is left out
     */
    having: Gate<
        CLAUSES,
        First<
            NotAfterRecursive<CLAUSES, 'having'>,
            'group by' extends CLAUSES ? never : 'having needs a group by first: add groupBy(...) or groupByNonAggregatedColumns()'
        >,
        HavingFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>
    >

    /**
     * Adds an item to the `order by`: the name of a property of the select, a value, or a raw fragment, with the order
     * mode (ascending by default; `nulls first` or `last`, `insensitive`). Called several times, the items are added in
     * that order
     */
    orderBy: Gate<CLAUSES, never, OrderByFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * The `order by` from a text, as it comes in a request: with the syntax of an SQL `order by` and the names of the
     * properties of the select, like `'lastName desc, firstName insensitive'`. A name that isn't a property of the
     * select is rejected, so the text never becomes SQL
     */
    orderByFromString: Gate<
        CLAUSES,
        NeedsColumns<CLAUSES, 'orderByFromString'>,
        (orderBy: string) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'order by', RESULT, COLUMNS>
    >
    /**
     * As `orderByFromString`, but null, undefined or an empty string (unless the connection allows empty strings) add
     * no order
     */
    orderByFromStringIfValue: Gate<
        CLAUSES,
        NeedsColumns<CLAUSES, 'orderByFromStringIfValue'>,
        (orderBy: string | null | undefined) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'order by', RESULT, COLUMNS>
    >
    /**
     * Oracle's hierarchical query: the `orderBy` orders only the rows with the same parent, `order siblings by`, and
     * keeps each row below its parent. After an `orderBy`
     */
    orderingSiblingsOnly: OrderingSiblingsOnlyFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>
    /**
     * Returns at most that number of rows. It applies after the order: without an `orderBy`, the database decides which
     * rows. A number, or an integer of the query that refers to no table and is never null (a `const`, an operation of
     * them, a subquery that doesn't refer to this query); MySQL and MariaDB take only a number or a `const`. Written
     * once
     */
    limit: Gate<
        CLAUSES,
        Once<CLAUSES, 'limit', 'limit'>,
        (limit: number | LimitValueSource<REQUIRED>) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'limit', RESULT, COLUMNS>
    >
    /** As `limit`, but null or undefined add no limit. Written once, counting `limit` */
    limitIfValue: Gate<
        CLAUSES,
        Once<CLAUSES, 'limit', 'limit'>,
        (limit: number | null | undefined) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'limit', RESULT, COLUMNS>
    >
    /**
     * Skips that number of rows. It applies after the order: without an `orderBy`, the database decides which rows. It
     * doesn't need a `limit`. A number, or an integer of the query that refers to no table and is never null (a
     * `const`, an operation of them, a subquery that doesn't refer to this query); MySQL and MariaDB take only a number
     * or a `const`. Written once
     */
    offset: Gate<
        CLAUSES,
        Once<CLAUSES, 'offset', 'offset'>,
        (offset: number | LimitValueSource<REQUIRED>) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'offset', RESULT, COLUMNS>
    >
    /** As `offset`, but null or undefined add no offset. Written once, counting `offset` */
    offsetIfValue: Gate<
        CLAUSES,
        Once<CLAUSES, 'offset', 'offset'>,
        (offset: number | null | undefined) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'offset', RESULT, COLUMNS>
    >
    /**
     * Raw SQL in fixed positions of the select (hooks), and a name and data for its execution: for what has no method,
     * like a hint or `for update`. Written once, with all the hooks in the same object
     */
    customizeQuery: Gate<
        CLAUSES,
        First<NeedsColumns<CLAUSES, 'customizeQuery'>, Once<CLAUSES, 'customized', 'customizeQuery'>>,
        (
            customization: SelectCustomization<HasSource<ScopeOf<FROM, REQUIRED>>>,
        ) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'customized', RESULT, COLUMNS>
    >
    /**
     * The optional values of the rows as properties that are always present, with `null` when there is no value,
     * instead of properties that are missing. Written once
     */
    projectingOptionalValuesAsNullable: Gate<
        CLAUSES,
        First<
            NeedsColumns<CLAUSES, 'projectingOptionalValuesAsNullable'>,
            First<Once<CLAUSES, 'nullable optionals', 'projectingOptionalValuesAsNullable'>, NamedColumns<COLUMNS, 'projectingOptionalValuesAsNullable'>>
        >,
        () => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'nullable optionals', ResultObjectValuesProjectedAsNullable<COLUMNS>, COLUMNS>
    >

    /**
     * The rows of both selects, without duplicates: `union`. Two rows are the same when all their columns are, two
     * nulls included. The selects need the same columns; what follows applies to the whole compound select
     */
    union: Gate<CLAUSES, ArmMessage<CLAUSES, 'union'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * The rows of both selects, all of them: `union all`. Two rows are the same when all their columns are, two nulls
     * included. The selects need the same columns; what follows applies to the whole compound select
     */
    unionAll: Gate<CLAUSES, ArmMessage<CLAUSES, 'unionAll'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * The rows that are in both selects, without duplicates: `intersect`. Two rows are the same when all their columns
     * are, two nulls included. The selects need the same columns; what follows applies to the whole compound select
     */
    intersect: Gate<CLAUSES, ArmMessage<CLAUSES, 'intersect'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * The rows that are in both selects, as many times as they are in both: `intersect all`. Two rows are the same when
     * all their columns are, two nulls included. The selects need the same columns; what follows applies to the whole
     * compound select
     */
    intersectAll: Gate<CLAUSES, ArmMessage<CLAUSES, 'intersectAll'>, CompoundAllFn<'intersectAll', REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * The rows of the first select that aren't in the second one, without duplicates: `except`. Two rows are the same
     * when all their columns are, two nulls included. The selects need the same columns; what follows applies to the
     * whole compound select
     */
    except: Gate<CLAUSES, ArmMessage<CLAUSES, 'except'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * The rows of the first select, each one removed as many times as it is in the second one: `except all`. Two rows
     * are the same when all their columns are, two nulls included. The selects need the same columns; what follows
     * applies to the whole compound select
     */
    exceptAll: Gate<CLAUSES, ArmMessage<CLAUSES, 'exceptAll'>, CompoundAllFn<'exceptAll', REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * Another name for `except`: the rows of the first select that aren't in the second one, without duplicates. Two
     * rows are the same when all their columns are, two nulls included. The selects need the same columns; what follows
     * applies to the whole compound select
     */
    minus: Gate<CLAUSES, ArmMessage<CLAUSES, 'minus'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * Another name for `exceptAll`: the rows of the first select, each one removed as many times as it is in the second
     * one. Two rows are the same when all their columns are, two nulls included. The selects need the same columns;
     * what follows applies to the whole compound select
     */
    minusAll: Gate<CLAUSES, ArmMessage<CLAUSES, 'minusAll'>, CompoundAllFn<'minusAll', REQUIRED, CLAUSES, RESULT, COLUMNS>>

    /**
     * A recursive select: this select gives the starting rows, and the function, which receives a view with the rows
     * found in the previous step, returns the select that repeats, joined with that view; it repeats until a step finds
     * no new rows. It discards a row already found (`union`), which walks a graph or data with a cycle. What follows
     * applies to the whole result
     */
    recursiveUnion: Gate<CLAUSES, RecursiveMessage<CLAUSES, 'recursiveUnion'>, RecursiveUnionFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * A recursive select: this select gives the starting rows, and the function, which receives a view with the rows
     * found in the previous step, returns the select that repeats, joined with that view; it repeats until a step finds
     * no rows. It keeps the rows found more than once (`union all`). What follows applies to the whole result
     */
    recursiveUnionAll: Gate<CLAUSES, RecursiveMessage<CLAUSES, 'recursiveUnionAll'>, RecursiveUnionAllFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * A recursive select: this select gives the starting rows, and the function, which receives a view with the rows
     * found in the previous step, returns only the join condition: the part that repeats is this select, with its
     * columns, tables and joins but not its `where`, joined with that view. It discards a row already found (`union`),
     * which walks a graph or data with a cycle. What follows applies to the whole result
     */
    recursiveUnionOn: Gate<CLAUSES, RecursiveOnMessage<CLAUSES, COLUMNS, 'recursiveUnionOn'>, RecursiveUnionOnFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * A recursive select: this select gives the starting rows, and the function, which receives a view with the rows
     * found in the previous step, returns only the join condition: the part that repeats is this select, with its
     * columns, tables and joins but not its `where`, joined with that view. It keeps the rows found more than once
     * (`union all`). What follows applies to the whole result
     */
    recursiveUnionAllOn: Gate<
        CLAUSES,
        RecursiveOnMessage<CLAUSES, COLUMNS, 'recursiveUnionAllOn'>,
        RecursiveUnionAllOnFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>
    >

    /**
     * This select as a view with that name, for the `from` or a join of another query: it is written in a `with` of
     * that query
     */
    forUseInQueryAs: Gate<CLAUSES, NeedsColumns<CLAUSES, 'forUseInQueryAs'>, ForUseInQueryAs<REQUIRED, CLAUSES, COLUMNS>>
    /**
     * This select of one column as a value of another query, a subquery in parentheses: in its columns, a condition or
     * an `orderBy`. Without rows the value is null, so it is optional, except a `selectCountAll`
     */
    forUseAsInlineQueryValue: Gate<CLAUSES, NeedsColumns<CLAUSES, 'forUseAsInlineQueryValue'>, ForUseAsInlineQueryValue<REQUIRED, CLAUSES, COLUMNS>>
    /**
     * This select as an array value of another query: an element for each row, an object, or the value with
     * `selectOneColumn`; an empty array when there are no rows
     */
    forUseAsInlineAggregatedArrayValue: Gate<
        CLAUSES,
        NeedsColumns<CLAUSES, 'forUseAsInlineAggregatedArrayValue'>,
        ForUseAsInlineAggregatedArrayValue<REQUIRED, CLAUSES, COLUMNS>
    >

    // The results are written out in place: see README.md, "Invariants and traps"
    /**
     * Executes the select and gives its row, or `null` when there is none. More than one row rejects the promise
     * (`MORE_THAN_ONE_ROW`)
     */
    executeSelectNoneOrOne: Gate<
        CLAUSES,
        ExecuteMessage<REQUIRED, CLAUSES, 'executeSelectNoneOrOne'>,
        (
            this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED[typeof source]>,
        ) => Promise<(COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] }) | null>
    >
    /**
     * Executes the select and gives its row. No row rejects the promise (`NO_RESULT`), and more than one too
     * (`MORE_THAN_ONE_ROW`)
     */
    executeSelectOne: Gate<
        CLAUSES,
        ExecuteMessage<REQUIRED, CLAUSES, 'executeSelectOne'>,
        (this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED[typeof source]>) => Promise<COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] }>
    >
    /** Executes the select and gives its rows, an empty array when there is none */
    executeSelectMany: Gate<
        CLAUSES,
        ExecuteMessage<REQUIRED, CLAUSES, 'executeSelectMany'>,
        (
            this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED[typeof source]>,
        ) => Promise<(COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[]>
    >
    /**
     * Sends two queries and gives `{ data, count }`: the rows of the page, with the `limit` and `offset`, and the
     * number of rows without them. With `extras`, their properties are added to the result, and a `data` or a `count`
     * given is used instead of sending its query
     */
    executeSelectPage: Gate<
        CLAUSES,
        ExecuteMessage<REQUIRED, CLAUSES, 'executeSelectPage'>,
        ExecuteSelectPageFn<COLUMNS, RESULT, GroupByCheck<COLUMNS, CLAUSES, REQUIRED[typeof source]>>
    >

    /** The SQL of the query, as it is sent to the database, with the placeholders of its parameters */
    query: Gate<CLAUSES, NeedsColumns<CLAUSES, 'query'>, () => string>
    /** The values of the parameters of the query, in the order of their placeholders in `query()` */
    params: Gate<CLAUSES, NeedsColumns<CLAUSES, 'params'>, () => unknown[]>
}

/**
 * A select of subSelectUsing before its from: it refers to the tables of the outer query given to subSelectUsing
 */
export interface SubSelectExpression<REQUIRED extends HasSource<any>, CLAUSES extends SelectClause> {
    /**
     * The table or view of the `from` of this select, which can also refer to the tables of the outer query given to
     * `subSelectUsing`
     */
    from<T extends TableOrViewLike<any>, OUTER extends NSource = never>(
        table: T & OfSameDB<REQUIRED> & MaybeRefersToOuterSources<OUTER>,
    ): SelectExpression<T, REQUIRED | OuterSourcesRequired<OUTER>, CLAUSES, undefined, undefined>
}

/**
 * A union, intersect, except or minus, as it is built. What follows it applies to the whole compound select. Each
 * method returns a new query and leaves the one it is called on as it was.
 *
 * DB carries the database (the values that need no table), REQUIRED the tables of the outer query the arms of a
 * select of subSelectUsing refer to.
 */
export interface CompoundSelectExpression<REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> {
    [source]: NWithoutConstant<REQUIRED[typeof source]>
    [queryState]: 'recursive' extends CLAUSES ? RecursiveSelectQueryMark<REQUIRED> : 'ExecutableSelectQuery'
    [missingGroupBy]: false
    [recursivePartShape]: { aggregates: false; clauses: CLAUSES }
    [resultType]: RESULT
    [columnsType]: ExecutableSelectColumns<COLUMNS>
    // A mapped type in place, not the alias: see README.md, "CompoundableSelectLike and the mark of the columns"
    [compoundableColumns]: (input: { [K in keyof ColumnsForCompound<any, COLUMNS>]: ColumnsForCompound<any, COLUMNS>[K] }) => {
        [K in keyof ColumnsForCompound<any, COLUMNS>]: ColumnsForCompound<any, COLUMNS>[K]
    }

    /**
     * Not available after a union, intersect, except or minus: it would apply to the whole compound select; add it to
     * each select
     */
    where: CompileErrorOnCompound<CLAUSES, 'where'>
    /**
     * Not available after a union, intersect, except or minus: it would apply to the whole compound select; add it to
     * each select
     */
    select: CompileErrorOnCompound<CLAUSES, 'select'>
    /**
     * Not available after a union, intersect, except or minus: it would apply to the whole compound select; add it to
     * each select
     */
    join: CompileErrorOnCompound<CLAUSES, 'join'>
    /**
     * Not available after a union, intersect, except or minus: it would apply to the whole compound select; add it to
     * each select
     */
    groupBy: CompileErrorOnCompound<CLAUSES, 'groupBy'>
    /**
     * Not available after a union, intersect, except or minus: it would apply to the whole compound select; add it to
     * each select
     */
    having: CompileErrorOnCompound<CLAUSES, 'having'>

    /**
     * Adds an item to the `order by`: the name of a property of the select, a value that does not use the tables of the
     * selects, or a raw fragment, with the order mode (ascending by default; `nulls first` or `last`, `insensitive`).
     * Called several times, the items are added in that order. It applies to the whole compound select
     */
    orderBy: Gate<CLAUSES, never, CompoundOrderByFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * The `order by` from a text, as it comes in a request: with the syntax of an SQL `order by` and the names of the
     * properties of the select, like `'lastName desc, firstName insensitive'`. A name that isn't a property of the
     * select is rejected, so the text never becomes SQL
     */
    orderByFromString: Gate<CLAUSES, never, (orderBy: string) => CompoundSelectExpression<REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>>
    /**
     * As `orderByFromString`, but null, undefined or an empty string (unless the connection allows empty strings) add
     * no order
     */
    orderByFromStringIfValue: Gate<
        CLAUSES,
        never,
        (orderBy: string | null | undefined) => CompoundSelectExpression<REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>
    >
    /**
     * Returns at most that number of rows. It applies after the order: without an `orderBy`, the database decides which
     * rows. A number, or an integer of the query that refers to no table and is never null (a `const`, an operation of
     * them, a subquery that doesn't refer to this query); MySQL and MariaDB take only a number or a `const`. Written
     * once. It applies to the whole compound select
     */
    limit: Gate<
        CLAUSES,
        Once<CLAUSES, 'limit', 'limit'>,
        (limit: number | LimitValueSource<REQUIRED>) => CompoundSelectExpression<REQUIRED, CLAUSES | 'limit', RESULT, COLUMNS>
    >
    /** As `limit`, but null or undefined add no limit. Written once, counting `limit` */
    limitIfValue: Gate<
        CLAUSES,
        Once<CLAUSES, 'limit', 'limit'>,
        (limit: number | null | undefined) => CompoundSelectExpression<REQUIRED, CLAUSES | 'limit', RESULT, COLUMNS>
    >
    /**
     * Skips that number of rows. It applies after the order: without an `orderBy`, the database decides which rows. It
     * doesn't need a `limit`. A number, or an integer of the query that refers to no table and is never null (a
     * `const`, an operation of them, a subquery that doesn't refer to this query); MySQL and MariaDB take only a number
     * or a `const`. Written once. It applies to the whole compound select
     */
    offset: Gate<
        CLAUSES,
        Once<CLAUSES, 'offset', 'offset'>,
        (offset: number | LimitValueSource<REQUIRED>) => CompoundSelectExpression<REQUIRED, CLAUSES | 'offset', RESULT, COLUMNS>
    >
    /** As `offset`, but null or undefined add no offset. Written once, counting `offset` */
    offsetIfValue: Gate<
        CLAUSES,
        Once<CLAUSES, 'offset', 'offset'>,
        (offset: number | null | undefined) => CompoundSelectExpression<REQUIRED, CLAUSES | 'offset', RESULT, COLUMNS>
    >
    /**
     * Raw SQL in fixed positions of the compound select (hooks), and a name and data for its execution. Written once,
     * with all the hooks in the same object; to customize a select inside it, call `customizeQuery` on that select
     * before combining it
     */
    customizeQuery: Gate<
        CLAUSES,
        Once<CLAUSES, 'customized', 'customizeQuery'>,
        (customization: CompoundSelectCustomization<REQUIRED>) => CompoundSelectExpression<REQUIRED, CLAUSES | 'customized', RESULT, COLUMNS>
    >
    /**
     * The optional values of the rows as properties that are always present, with `null` when there is no value,
     * instead of properties that are missing. Written once
     */
    projectingOptionalValuesAsNullable: Gate<
        CLAUSES,
        First<Once<CLAUSES, 'nullable optionals', 'projectingOptionalValuesAsNullable'>, NamedColumns<COLUMNS, 'projectingOptionalValuesAsNullable'>>,
        () => CompoundSelectExpression<REQUIRED, CLAUSES | 'nullable optionals', ResultObjectValuesProjectedAsNullable<COLUMNS>, COLUMNS>
    >
    // No orderingSiblingsOnly here: Oracle allows ORDER SIBLINGS BY only in the hierarchical query itself, not in a
    // compound query that contains it (ORA-30929)

    /**
     * The rows of both selects, without duplicates: `union`. Two rows are the same when all their columns are, two
     * nulls included. The selects need the same columns; what follows applies to the whole compound select. Before the
     * `orderBy`, `limit`, `offset` and `customizeQuery` of the compound
     */
    union: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'union'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * The rows of both selects, all of them: `union all`. Two rows are the same when all their columns are, two nulls
     * included. The selects need the same columns; what follows applies to the whole compound select. Before the
     * `orderBy`, `limit`, `offset` and `customizeQuery` of the compound
     */
    unionAll: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'unionAll'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * The rows that are in both selects, without duplicates: `intersect`. Two rows are the same when all their columns
     * are, two nulls included. The selects need the same columns; what follows applies to the whole compound select.
     * Before the `orderBy`, `limit`, `offset` and `customizeQuery` of the compound
     */
    intersect: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'intersect'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * The rows that are in both selects, as many times as they are in both: `intersect all`. Two rows are the same when
     * all their columns are, two nulls included. The selects need the same columns; what follows applies to the whole
     * compound select. Before the `orderBy`, `limit`, `offset` and `customizeQuery` of the compound
     */
    intersectAll: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'intersectAll'>, CompoundAllFn<'intersectAll', REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * The rows of the first select that aren't in the second one, without duplicates: `except`. Two rows are the same
     * when all their columns are, two nulls included. The selects need the same columns; what follows applies to the
     * whole compound select. Before the `orderBy`, `limit`, `offset` and `customizeQuery` of the compound
     */
    except: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'except'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * The rows of the first select, each one removed as many times as it is in the second one: `except all`. Two rows
     * are the same when all their columns are, two nulls included. The selects need the same columns; what follows
     * applies to the whole compound select. Before the `orderBy`, `limit`, `offset` and `customizeQuery` of the
     * compound
     */
    exceptAll: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'exceptAll'>, CompoundAllFn<'exceptAll', REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * Another name for `except`: the rows of the first select that aren't in the second one, without duplicates. Two
     * rows are the same when all their columns are, two nulls included. The selects need the same columns; what follows
     * applies to the whole compound select. Before the `orderBy`, `limit`, `offset` and `customizeQuery` of the
     * compound
     */
    minus: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'minus'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    /**
     * Another name for `exceptAll`: the rows of the first select, each one removed as many times as it is in the second
     * one. Two rows are the same when all their columns are, two nulls included. The selects need the same columns;
     * what follows applies to the whole compound select. Before the `orderBy`, `limit`, `offset` and `customizeQuery`
     * of the compound
     */
    minusAll: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'minusAll'>, CompoundAllFn<'minusAll', REQUIRED, CLAUSES, RESULT, COLUMNS>>

    /**
     * This select as a view with that name, for the `from` or a join of another query: it is written in a `with` of
     * that query
     */
    forUseInQueryAs: Gate<CLAUSES, never, ForUseInQueryAs<REQUIRED, CLAUSES, COLUMNS>>
    /**
     * This select of one column as a value of another query, a subquery in parentheses: in its columns, a condition or
     * an `orderBy`. Without rows the value is null, so it is optional, except a `selectCountAll`
     */
    forUseAsInlineQueryValue: Gate<CLAUSES, never, ForUseAsInlineQueryValue<REQUIRED, CLAUSES, COLUMNS>>
    /**
     * This select as an array value of another query: an element for each row, an object, or the value with
     * `selectOneColumn`; an empty array when there are no rows
     */
    forUseAsInlineAggregatedArrayValue: Gate<CLAUSES, never, ForUseAsInlineAggregatedArrayValue<REQUIRED, CLAUSES, COLUMNS>>

    // The results are written out in place: see README.md, "Invariants and traps"
    /**
     * Executes the select and gives its row, or `null` when there is none. More than one row rejects the promise
     * (`MORE_THAN_ONE_ROW`)
     */
    executeSelectNoneOrOne: Gate<
        CLAUSES,
        NotOnSubselect<REQUIRED, 'executeSelectNoneOrOne'>,
        () => Promise<(COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] }) | null>
    >
    /**
     * Executes the select and gives its row. No row rejects the promise (`NO_RESULT`), and more than one too
     * (`MORE_THAN_ONE_ROW`)
     */
    executeSelectOne: Gate<
        CLAUSES,
        NotOnSubselect<REQUIRED, 'executeSelectOne'>,
        () => Promise<COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] }>
    >
    /** Executes the select and gives its rows, an empty array when there is none */
    executeSelectMany: Gate<
        CLAUSES,
        NotOnSubselect<REQUIRED, 'executeSelectMany'>,
        () => Promise<(COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[]>
    >
    /**
     * Sends two queries and gives `{ data, count }`: the rows of the page, with the `limit` and `offset`, and the
     * number of rows without them. With `extras`, their properties are added to the result, and a `data` or a `count`
     * given is used instead of sending its query
     */
    executeSelectPage: Gate<CLAUSES, NotOnSubselect<REQUIRED, 'executeSelectPage'>, ExecuteSelectPageFn<COLUMNS, RESULT, unknown>>

    /** The SQL of the query, as it is sent to the database, with the placeholders of its parameters */
    query(): string
    /** The values of the parameters of the query, in the order of their placeholders in `query()` */
    params(): unknown[]
}

export type SelectColumns<SOURCE extends NSource> = DataToProject<SOURCE>

type ExecuteMessage<REQUIRED extends HasSource<any>, CLAUSES, WHAT extends string> = First<NeedsColumns<CLAUSES, WHAT>, NotOnSubselect<REQUIRED, WHAT>>

type ExecuteSelectPageFn<COLUMNS, RESULT, THIS> = {
    /**
     * Sends two queries and gives `{ data, count }`: the rows of the page, with the `limit` and `offset`, and the
     * number of rows without them. With `extras`, their properties are added to the result, and a `data` or a `count`
     * given is used instead of sending its query
     */
    (this: THIS): Promise<{ data: (COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[]; count: number }>
    /**
     * Sends two queries and gives `{ data, count }`: the rows of the page, with the `limit` and `offset`, and the
     * number of rows without them. With `extras`, their properties are added to the result, and a `data` or a `count`
     * given is used instead of sending its query
     */
    <EXTRAS extends {}>(
        this: THIS,
        extras: EXTRAS & { data?: (COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[]; count?: number },
    ): Promise<{ [Q in keyof SelectPageWithExtras<COLUMNS, RESULT, EXTRAS>]: SelectPageWithExtras<COLUMNS, RESULT, EXTRAS>[Q] }>
}

type SelectPageWithExtras<COLUMNS, RESULT, EXTRAS> = {
    data: (COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[]
    count: number
} & Omit<EXTRAS, 'data' | 'count'>

type NamedColumns<COLUMNS, WHAT extends string> = COLUMNS extends AnyValueSource
    ? `${WHAT} needs a select of named columns: write select({ ... }) instead of selectOneColumn(...) or selectCountAll()`
    : never

type CompileErrorOnCompound<CLAUSES, WHAT extends string> = Gate<
    CLAUSES,
    `${WHAT} after a union, intersect, except or minus is not available: it would apply to the compound select; add it to each select`,
    never
>

// --- The tables

type NoTableMessage<FROM extends HasSource<any>, WHAT extends string> = [FROM] extends [never]
    ? `${WHAT} is not available on selectFromNoTable: start with selectFrom(...)`
    : never

type FromFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = Gate<
    CLAUSES,
    First<
        NoTableMessage<FROM, 'from'>,
        First<
            NotAfterRecursive<CLAUSES, 'from'>,
            First<
                'join' extends CLAUSES ? 'from after a join is not available: write the tables of from before the joins' : never,
                TablesFirst<CLAUSES, 'from'>
            >
        >
    >,
    <T2 extends TableOrViewLike<any>, OUTER extends NSource = never>(
        table: T2 & OfSameDB<REQUIRED> & MaybeRefersToOuterSources<OUTER>,
    ) => SelectExpression<FROM | T2, REQUIRED | OuterSourcesRequired<OUTER>, CLAUSES | 'several from', RESULT, COLUMNS>
>

type JoinMessage<FROM extends HasSource<any>, CLAUSES, WHAT extends string> = First<
    NoTableMessage<FROM, WHAT>,
    First<
        NotAfterRecursive<CLAUSES, WHAT>,
        First<
            'several from' extends CLAUSES
                ? `${WHAT} after several tables of from is not available: it would bind only to the last one; write the condition in the where`
                : never,
            TablesFirst<CLAUSES, WHAT>
        >
    >
>

type JoinFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS, WHAT extends string> = Gate<
    CLAUSES,
    JoinMessage<FROM, CLAUSES, WHAT>,
    <T2 extends TableOrViewLike<any>, OUTER extends NSource = never>(
        table: T2 & OfSameDB<REQUIRED> & MaybeRefersToOuterSources<OUTER>,
    ) => SelectExpression<FROM | T2, REQUIRED | OuterSourcesRequired<OUTER>, CLAUSES | 'join' | 'join open', RESULT, COLUMNS>
>

type LeftJoinFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS, WHAT extends string> = Gate<
    CLAUSES,
    JoinMessage<FROM, CLAUSES, WHAT>,
    <T2 extends ForUseInLeftJoin<any>, OUTER extends NSource = never>(
        source: T2 & OfSameDB<REQUIRED> & MaybeRefersToOuterSources<OUTER>,
    ) => SelectExpression<FROM | T2, REQUIRED | OuterSourcesRequired<OUTER>, CLAUSES | 'join' | 'join open', RESULT, COLUMNS>
>

type OnFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = Gate<
    CLAUSES,
    'join open' extends CLAUSES ? never : 'on goes right after its join: join(...).on(...)',
    (condition: LogicalValueSourceLike<ScopeOf<FROM, REQUIRED>, any>) => SelectExpression<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>
>

// --- Group by, having and order by

// A constant in the group by or the order by: see README.md, "A constant in the group by or the order by"
type ConstantTermCheck<TERM extends NSource, WHAT extends string> =
    NIsConstant<TERM> extends true ? CompileError<`${WHAT} of a constant adds nothing: its value is the same in every row`> : unknown
type ConstantTermsCheck<TERMS extends readonly unknown[], WHAT extends string> = true extends {
    [K in keyof TERMS]: TERMS[K] extends ValueSourceOf<infer TERM> ? NIsConstant<TERM> : false
}[number]
    ? CompileError<`${WHAT} of a constant adds nothing: its value is the same in every row`>
    : unknown

type GroupByFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = 'select' extends CLAUSES
    ? /**
       * Adds columns to the `group by`: the rows with the same values in them form one row of the result, where the
       * other columns must be aggregated. It receives names of the columns of the select or values. Called several
       * times, the columns are added
       */
      <TERMS extends Array<NonAggregatedColumnNames<COLUMNS> | ValueSourceOf<ScopeOf<FROM, REQUIRED>>>>(
          ...columns: TERMS & ConstantTermsCheck<TERMS, 'groupBy'>
      ) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'group by', RESULT, COLUMNS>
    : <TERMS extends ValueSourceOf<ScopeOf<FROM, REQUIRED>>[]>(
          ...columns: TERMS & ConstantTermsCheck<TERMS, 'groupBy'>
      ) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'group by', RESULT, COLUMNS>

type HavingFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = 'select' extends CLAUSES
    ? {
          /**
           * Adds a condition to the `having`: it chooses the rows after grouping, so it can use aggregates. After a
           * `groupBy`. Called several times, the conditions are joined with `and`. A condition without a value (of an
           * `*IfValue` method, `onlyWhen` or `ignoreWhen`) is left out
           */
          (
              condition: LogicalValueSourceLike<NSourceAllowingAggregate<ScopeOf<FROM, REQUIRED>>, any>,
          ): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'having', RESULT, COLUMNS>
          /**
           * Adds a condition to the `having`: it chooses the rows after grouping, so it can use aggregates. After a
           * `groupBy`. Called several times, the conditions are joined with `and`. A condition without a value (of an
           * `*IfValue` method, `onlyWhen` or `ignoreWhen`) is left out
           */
          (
              condition: (columns: COLUMNS) => LogicalValueSourceLike<NSourceAllowingAggregate<ScopeOf<FROM, REQUIRED>>, any>,
          ): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'having', RESULT, COLUMNS>
      }
    : (
          condition: LogicalValueSourceLike<NSourceAllowingAggregate<ScopeOf<FROM, REQUIRED>>, any>,
      ) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'having', RESULT, COLUMNS>

/*
 * A recursive-union result is a `select ... from <cte>`: its ORDER BY runs against the CTE output, and the anchor
 * tables are out of scope there (just like a compound query's ORDER BY). So after `recursiveUnion*` the value-source /
 * raw-fragment `orderBy` overloads accept only no-table expressions — a table-bound term (`tIssue.id`) would render
 * `order by issue.id` against a table absent from the outer FROM and every engine rejects it. The column-name
 * (`orderBy('id')`) and `orderByFromString*` forms stay valid (they resolve to the output alias).
 */
type OrderByFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = 'recursive' extends CLAUSES
    ? {
          /**
           * Adds an item to the `order by`: the name of a property of the select, a value, or a raw fragment, with the
           * order mode (ascending by default; `nulls first` or `last`, `insensitive`). Called several times, the items
           * are added in that order
           */
          (column: RequiredColumnNames<COLUMNS>, mode?: OrderByMode): SelectExpression<FROM, REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>
          /**
           * Adds an item to the `order by`: the name of a property of the select, a value, or a raw fragment, with the
           * order mode (ascending by default; `nulls first` or `last`, `insensitive`). Called several times, the items
           * are added in that order
           */
          (
              column: RawFragment<NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>>,
              mode?: OrderByMode,
          ): SelectExpression<FROM, REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>
          /**
           * Adds an item to the `order by`: the name of a property of the select, a value, or a raw fragment, with the
           * order mode (ascending by default; `nulls first` or `last`, `insensitive`). Called several times, the items
           * are added in that order
           */
          <TERM extends NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>>(
              column: ValueSourceOf<TERM> & ConstantTermCheck<TERM, 'orderBy'>,
              mode?: OrderByMode,
          ): SelectExpression<FROM, REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>
      }
    : 'select' extends CLAUSES
      ? {
            /**
             * Adds an item to the `order by`: the name of a property of the select, a value, or a raw fragment, with the
             * order mode (ascending by default; `nulls first` or `last`, `insensitive`). Called several times, the items
             * are added in that order
             */
            (
                column: RequiredColumnNames<COLUMNS>,
                mode?: OrderByMode,
            ): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'order by', RESULT, COLUMNS>
            /**
             * Adds an item to the `order by`: the name of a property of the select, a value, or a raw fragment, with the
             * order mode (ascending by default; `nulls first` or `last`, `insensitive`). Called several times, the items
             * are added in that order
             */
            (
                column: RawFragment<ScopeOf<FROM, REQUIRED>>,
                mode?: OrderByMode,
            ): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'order by', RESULT, COLUMNS>
            /**
             * Adds an item to the `order by`: the name of a property of the select, a value, or a raw fragment, with the
             * order mode (ascending by default; `nulls first` or `last`, `insensitive`). Called several times, the items
             * are added in that order
             */
            <TERM extends NSourceAllowingAggregate<ScopeOf<FROM, REQUIRED>>>(
                column: ValueSourceOf<TERM> & ConstantTermCheck<TERM, 'orderBy'>,
                mode?: OrderByMode,
            ): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'order by', RESULT, COLUMNS>
        }
      : {
            /**
             * Adds an item to the `order by`: the name of a property of the select, a value, or a raw fragment, with the
             * order mode (ascending by default; `nulls first` or `last`, `insensitive`). Called several times, the items
             * are added in that order
             */
            (
                column: RawFragment<ScopeOf<FROM, REQUIRED>>,
                mode?: OrderByMode,
            ): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'order by', RESULT, COLUMNS>
            /**
             * Adds an item to the `order by`: the name of a property of the select, a value, or a raw fragment, with the
             * order mode (ascending by default; `nulls first` or `last`, `insensitive`). Called several times, the items
             * are added in that order
             */
            <TERM extends NSourceAllowingAggregate<ScopeOf<FROM, REQUIRED>>>(
                column: ValueSourceOf<TERM> & ConstantTermCheck<TERM, 'orderBy'>,
                mode?: OrderByMode,
            ): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'order by', RESULT, COLUMNS>
        }

type CompoundOrderByFn<REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = {
    /**
     * Adds an item to the `order by`: the name of a property of the select, a value that does not use the tables of the
     * selects, or a raw fragment, with the order mode (ascending by default; `nulls first` or `last`, `insensitive`).
     * Called several times, the items are added in that order. It applies to the whole compound select
     */
    (column: RequiredColumnNames<COLUMNS>, mode?: OrderByMode): CompoundSelectExpression<REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>
    /**
     * Adds an item to the `order by`: the name of a property of the select, a value that does not use the tables of the
     * selects, or a raw fragment, with the order mode (ascending by default; `nulls first` or `last`, `insensitive`).
     * Called several times, the items are added in that order. It applies to the whole compound select
     */
    (column: RawFragment<REQUIRED[typeof source]>, mode?: OrderByMode): CompoundSelectExpression<REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>
    /**
     * Adds an item to the `order by`: the name of a property of the select, a value that does not use the tables of the
     * selects, or a raw fragment, with the order mode (ascending by default; `nulls first` or `last`, `insensitive`).
     * Called several times, the items are added in that order. It applies to the whole compound select
     */
    <TERM extends REQUIRED[typeof source]>(
        column: ValueSourceOf<TERM> & ConstantTermCheck<TERM, 'orderBy'>,
        mode?: OrderByMode,
    ): CompoundSelectExpression<REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>
}

// --- Hierarchical queries (Oracle)

type HierarchicalQueryHint = 'For a hierarchical query, use a recursive union: recursiveUnionAll(...) or recursiveUnionAllOn(...)'

type StartWithFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = Gate<
    CLAUSES,
    First<
        NotAfterRecursive<CLAUSES, 'startWith'>,
        'connect by' extends CLAUSES ? 'startWith goes right before its connectBy: startWith(...).connectBy(...)' : never
    >,
    [REQUIRED] extends [OfDB<'oracle'>]
        ? (condition: LogicalValueSourceLike<ScopeOf<FROM, REQUIRED>, any>) => ConnectByExpression<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>
        : NotOnThisDatabase<REQUIRED, 'startWith', 'Oracle', HierarchicalQueryHint>
>

/** A select with its start with, waiting for its connect by */
export interface ConnectByExpression<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> {
    /**
     * Oracle's hierarchical query: the condition that links a row with the previous level, `connect by ...`. The
     * function receives `prior`, which gives the column of the row of the previous level
     */
    connectBy(
        condition: (
            prior: <COLUMN extends ValueSourceOf<ScopeOf<FROM, REQUIRED>>>(column: COLUMN) => COLUMN,
        ) => ValueSourceLike<ScopeOf<FROM, REQUIRED>, BooleanType, any>,
    ): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'connect by', RESULT, COLUMNS>
    /**
     * As `connectBy`, `connect by nocycle ...`, for data that can have a cycle: it doesn't follow the row that closes
     * the cycle, where `connectBy` makes Oracle raise an error
     */
    connectByNoCycle(
        condition: (
            prior: <COLUMN extends ValueSourceOf<ScopeOf<FROM, REQUIRED>>>(column: COLUMN) => COLUMN,
        ) => ValueSourceLike<ScopeOf<FROM, REQUIRED>, BooleanType, any>,
    ): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'connect by', RESULT, COLUMNS>
}

type ConnectByFn<WHAT extends string, FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = Gate<
    CLAUSES,
    First<NotAfterRecursive<CLAUSES, WHAT>, Once<CLAUSES, 'connect by', WHAT>>,
    [REQUIRED] extends [OfDB<'oracle'>]
        ? (
              condition: (
                  prior: <COLUMN extends ValueSourceOf<ScopeOf<FROM, REQUIRED>>>(column: COLUMN) => COLUMN,
              ) => ValueSourceLike<ScopeOf<FROM, REQUIRED>, BooleanType, any>,
          ) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'connect by', RESULT, COLUMNS>
        : NotOnThisDatabase<REQUIRED, WHAT, 'Oracle', HierarchicalQueryHint>
>

type OrderingSiblingsOnlyFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = Gate<
    CLAUSES,
    never,
    [REQUIRED] extends [OfDB<'oracle'>]
        ? 'connect by' extends CLAUSES
            ? 'order by' extends CLAUSES
                ? () => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'ordering siblings', RESULT, COLUMNS>
                : CompileError<'orderingSiblingsOnly goes after the orderBy(...) it applies to'>
            : CompileError<'orderingSiblingsOnly orders the rows of a hierarchical query: call connectBy(...) or connectByNoCycle(...) before'>
        : NotOnThisDatabase<REQUIRED, 'orderingSiblingsOnly', 'Oracle'>
>

// --- Compound selects

type ArmMessage<CLAUSES, WHAT extends string> = NeedsColumns<CLAUSES, WHAT>

type CompoundAfterOrdering<CLAUSES, WHAT extends string> = [Extract<CLAUSES, 'order by' | 'limit' | 'offset' | 'customized'>] extends [never]
    ? never
    : `${WHAT} after orderBy, limit, offset or customizeQuery of a compound select is not available: they apply to the final compound select; write them at its end`

// What a compound select keeps of its first arm: 'recursive' only when that arm refers to the outer query, the only case
// RecursiveSelectQueryMark reads it (a recursive arm that doesn't refer to it writes its with at the top of the query)
type CompoundClauses<CLAUSES, REQUIRED extends HasSource<NSource>> =
    | Extract<CLAUSES, 'required result' | 'nullable optionals'>
    | (IsSubselect<REQUIRED> extends true ? Extract<CLAUSES, 'recursive'> : never)
    | 'compound'

/*
 * The second select of a compound select, or the recursive part of a recursive select, can refer to other tables of the
 * outer query than the first select: the result refers to the tables of both
 */
type RequiredOfBoth<REQUIRED, SELECT extends HasSource<NSource>> = REQUIRED | OuterSourcesRequired<OuterSourcesOf<SELECT[typeof source]>>

// The first select is checked here (a compound select keeps nothing of its group by); the next ones aren't
type CompoundFn<REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = <
    SELECT extends CompoundableSelectLike<NWithSameDB<REQUIRED[typeof source]>, COLUMNS, RESULT>,
>(
    this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED[typeof source]>,
    select: SELECT & SelectGroupByCheck<SELECT>,
) => CompoundSelectExpression<RequiredOfBoth<REQUIRED, SELECT>, CompoundClauses<CLAUSES, REQUIRED>, RESULT, COLUMNS>

type CompoundAllFn<WHAT extends string, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = [REQUIRED] extends [
    OfDB<'mariaDB' | 'mySql' | 'postgreSql' | 'oracle'>,
]
    ? CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>
    : NotOnThisDatabase<REQUIRED, WHAT, 'MariaDB, MySQL, Oracle and PostgreSQL'>

// --- Recursive selects

/*
 * The databases that accept `UNION` as the compound operator between the anchor and recursive members of a recursive
 * CTE. Oracle and SQL Server only allow `UNION ALL` there (ORA-32040 / "Incorrect syntax near 'UNION'").
 */
type RECURSIVE_UNION_DBS = 'mariaDB' | 'mySql' | 'postgreSql' | 'sqlite'

// A select has one recursive part: a second one would make its first part recursive too
type RecursiveMessage<CLAUSES, WHAT extends string> = First<
    NeedsColumns<CLAUSES, WHAT>,
    'recursive' extends CLAUSES ? `${WHAT} can't follow another recursive union: a select has one recursive part` : never
>

/*
 * The recursive part of a recursive select can't have an aggregate on any database; a group by (and so a having) only
 * on MariaDB and PostgreSQL; distinct only on MariaDB, PostgreSQL and SQLite. Checked on the select the function
 * returns, and for recursiveUnionOn, which repeats the columns of the select in its recursive part, on those columns.
 */
type RecursivePartShape<CLAUSES, COLUMNS> = { aggregates: 'aggregate' extends SelectColumnsKinds<COLUMNS> ? true : false; clauses: CLAUSES }
type RecursivePartCheck<SELECT, REQUIRED extends HasSource<any>> = SELECT extends { [recursivePartShape]: { aggregates: true } }
    ? CompileError<'The recursive part of a recursive select has an aggregate, which no database accepts there'>
    : SELECT extends { [recursivePartShape]: { clauses: infer C } }
      ? 'group by' extends C
          ? [REQUIRED] extends [OfDB<'mariaDB' | 'postgreSql'>]
              ? unknown
              : NotOnThisDatabase<REQUIRED, 'a group by in the recursive part of a recursive select', 'MariaDB and PostgreSQL'>
          : 'distinct' extends C
            ? [REQUIRED] extends [OfDB<'mariaDB' | 'postgreSql' | 'sqlite'>]
                ? unknown
                : NotOnThisDatabase<REQUIRED, 'a select distinct as the recursive part of a recursive select', 'MariaDB, PostgreSQL and SQLite'>
            : unknown
      : unknown
type RecursiveOnMessage<CLAUSES, COLUMNS, WHAT extends string> = First<
    RecursiveMessage<CLAUSES, WHAT>,
    'aggregate' extends SelectColumnsKinds<COLUMNS>
        ? `${WHAT} repeats the columns of the select in the recursive part, where no database accepts an aggregate: use recursiveUnion(...) or recursiveUnionAll(...) with a recursive part of its own`
        : never
>

// What follows recursiveUnion orders and pages the recursive query, not its first part
type RecursiveClauses<CLAUSES> = Exclude<CLAUSES, 'join open' | 'order by' | 'ordering siblings' | 'limit' | 'offset'> | 'recursive'

type RecursiveView<REQUIRED extends HasSource<any>, COLUMNS> = RecursiveWithView<
    NRecursiveFrom<REQUIRED[typeof source]>,
    ColumnsForRecursiveView<NRecursiveFrom<REQUIRED[typeof source]>, COLUMNS>
>

type RecursiveUnionFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = [REQUIRED] extends [
    OfDB<RECURSIVE_UNION_DBS>,
]
    ? <SELECT extends CompoundableSelectLike<NWithSameDB<REQUIRED[typeof source]>, COLUMNS, RESULT>>(
          fn: (view: RecursiveView<REQUIRED, COLUMNS>) => SELECT & RecursivePartCheck<SELECT, REQUIRED>,
      ) => SelectExpression<FROM, RequiredOfBoth<REQUIRED, SELECT>, RecursiveClauses<CLAUSES>, RESULT, COLUMNS>
    : NotOnThisDatabase<
          REQUIRED,
          'recursiveUnion',
          'MariaDB, MySQL, PostgreSQL and SQLite',
          'Oracle and SQL Server take only union all in a recursive query: use recursiveUnionAll(...)'
      >

type RecursiveUnionOnFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = [REQUIRED] extends [
    OfDB<RECURSIVE_UNION_DBS>,
]
    ? (
          fn: (view: RecursiveView<REQUIRED, COLUMNS>) => ValueSourceLike<NRecursiveFrom<REQUIRED[typeof source]> | ScopeOf<FROM, REQUIRED>, BooleanType, any>,
      ) => SelectExpression<FROM, REQUIRED, RecursiveClauses<CLAUSES>, RESULT, COLUMNS>
    : NotOnThisDatabase<
          REQUIRED,
          'recursiveUnionOn',
          'MariaDB, MySQL, PostgreSQL and SQLite',
          'Oracle and SQL Server take only union all in a recursive query: use recursiveUnionAllOn(...)'
      >

type RecursiveUnionAllFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = <
    SELECT extends CompoundableSelectLike<NWithSameDB<REQUIRED[typeof source]>, COLUMNS, RESULT>,
>(
    fn: (view: RecursiveView<REQUIRED, COLUMNS>) => SELECT & RecursivePartCheck<SELECT, REQUIRED>,
) => SelectExpression<FROM, RequiredOfBoth<REQUIRED, SELECT>, RecursiveClauses<CLAUSES>, RESULT, COLUMNS>

type RecursiveUnionAllOnFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = (
    fn: (view: RecursiveView<REQUIRED, COLUMNS>) => ValueSourceLike<NRecursiveFrom<REQUIRED[typeof source]> | ScopeOf<FROM, REQUIRED>, BooleanType, any>,
) => SelectExpression<FROM, REQUIRED, RecursiveClauses<CLAUSES>, RESULT, COLUMNS>

// --- Using a select inside another query

// REQUIRED has the database of the select and the tables of the outer query it refers to
type ForUseInQueryAs<REQUIRED extends HasSource<any>, CLAUSES, COLUMNS> = [COLUMNS] extends [AnyValueSource]
    ? CompileError<'forUseInQueryAs needs a select of named columns: write select({ ... }) instead of selectOneColumn(...) or selectCountAll()'>
    : [REQUIRED] extends [OfDB<'sqlServer' | 'oracle' | 'mariaDB'>]
      ? IsSubselect<REQUIRED> extends false
          ? <ALIAS extends string>(
                this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED[typeof source]>,
                as: ALIAS,
            ) => ForUseInQueryAsView<NWithFrom<REQUIRED[typeof source], ALIAS>, COLUMNS, never>
          : NotOnThisDatabase<REQUIRED, 'forUseInQueryAs of a select that refers to tables of the outer query', 'MySQL, PostgreSQL and SQLite'>
      : <ALIAS extends string>(
            this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED[typeof source]>,
            as: ALIAS,
        ) => ForUseInQueryAsView<NWithFrom<REQUIRED[typeof source], ALIAS>, COLUMNS, OuterSourcesOf<REQUIRED[typeof source]>>

// The source of the with has the with and the source of each column (see complexProjections/README.md, "The columns of
// a with view"); OUTER are the tables of the outer query its select refers to, kept in its mark
type ForUseInQueryAsView<WITH extends NSource, COLUMNS, OUTER extends NSource> = WithView<
    WITH | NWithColumnSource<WITH, GetDataToProjectSource<COLUMNS>>,
    ColumnsForWithView<WITH, COLUMNS>,
    OUTER
>

type ForUseAsInlineQueryValue<REQUIRED extends HasSource<NSource>, CLAUSES, COLUMNS> = COLUMNS extends AnyValueSource
    ? 'recursive' extends CLAUSES
        ? RecursiveSelectQueryMark<REQUIRED> extends 'ExecutableSelectQuery'
            ? ForUseAsInlineQueryValueFn<NWithoutConstant<REQUIRED[typeof source]>, CLAUSES, COLUMNS>
            : NotOnThisDatabase<
                  REQUIRED,
                  'forUseAsInlineQueryValue of a recursive select that refers to tables of the outer query',
                  'MySQL, PostgreSQL and SQLite'
              >
        : ForUseAsInlineQueryValueFn<NWithoutConstant<REQUIRED[typeof source]>, CLAUSES, COLUMNS>
    : CompileError<'forUseAsInlineQueryValue needs a select of one column: use selectOneColumn(...)'>

type ForUseAsInlineQueryValueFn<REQUIRED extends NSource, CLAUSES, COLUMNS extends AnyValueSource> = 'required result' extends CLAUSES
    ? () => RemapValueSourceType<REQUIRED, COLUMNS>
    : () => RemapValueSourceTypeWithOptionalType<REQUIRED, COLUMNS, 'optional'>

type ForUseAsInlineAggregatedArrayValue<REQUIRED extends HasSource<NSource>, CLAUSES, COLUMNS> = 'recursive' extends CLAUSES
    ? RecursiveSelectQueryMark<REQUIRED> extends 'ExecutableSelectQuery'
        ? ForUseAsInlineAggregatedArrayValueOnTheDatabase<REQUIRED, CLAUSES, COLUMNS>
        : NotOnThisDatabase<
              REQUIRED,
              'forUseAsInlineAggregatedArrayValue of a recursive select that refers to tables of the outer query',
              'MySQL, PostgreSQL and SQLite'
          >
    : ForUseAsInlineAggregatedArrayValueOnTheDatabase<REQUIRED, CLAUSES, COLUMNS>

type ForUseAsInlineAggregatedArrayValueOnTheDatabase<REQUIRED extends HasSource<NSource>, CLAUSES, COLUMNS> = [REQUIRED] extends [
    OfDB<'sqlServer' | 'oracle' | 'mariaDB'>,
]
    ? IsSubselect<REQUIRED> extends false
        ? ForUseAsInlineAggregatedArrayValueFn<NWithoutConstant<REQUIRED[typeof source]>, CLAUSES, COLUMNS>
        : REQUIRED extends OfDB<'sqlServer' | 'oracle'>
          ? ForUseAsInlineAggregatedArrayValueFn<NWithoutConstant<REQUIRED[typeof source]>, CLAUSES, COLUMNS>
          : // Only in MariaDB: the from of a query inside another can't refer to the tables of the outer query
            'compound' extends CLAUSES
            ? NotOnThisDatabase<
                  REQUIRED,
                  'forUseAsInlineAggregatedArrayValue of a compound select that refers to tables of the outer query',
                  'MySQL, Oracle, PostgreSQL, SQLite and SQL Server'
              >
            : 'group by' extends CLAUSES
              ? NotOnThisDatabase<
                    REQUIRED,
                    'forUseAsInlineAggregatedArrayValue of a select with group by that refers to tables of the outer query',
                    'MySQL, Oracle, PostgreSQL, SQLite and SQL Server'
                >
              : 'distinct' extends CLAUSES
                ? NotOnThisDatabase<
                      REQUIRED,
                      'forUseAsInlineAggregatedArrayValue of a select distinct that refers to tables of the outer query',
                      'MySQL, Oracle, PostgreSQL, SQLite and SQL Server'
                  >
                : ForUseAsInlineAggregatedArrayValueFn<NWithoutConstant<REQUIRED[typeof source]>, CLAUSES, COLUMNS>
    : ForUseAsInlineAggregatedArrayValueFn<NWithoutConstant<REQUIRED[typeof source]>, CLAUSES, COLUMNS>

type ForUseAsInlineAggregatedArrayValueFn<REQUIRED extends NSource, CLAUSES, COLUMNS> =
    COLUMNS extends TypedValueSource<any, any, any>
        ? (this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED>) => ValueSource<REQUIRED, AggregatedArrayType<Array<COLUMNS[typeof valueType]>>, 'required'>
        : // The plain result types, not the ...ForAggregatedArray ones: see README.md, "The inline aggregated array"
          'nullable optionals' extends CLAUSES
          ? (
                this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED>,
            ) => ValueSource<
                REQUIRED,
                AggregatedArrayType<Array<{ [P in keyof ResultObjectValuesProjectedAsNullable<COLUMNS>]: ResultObjectValuesProjectedAsNullable<COLUMNS>[P] }>>,
                'required'
            >
          : (
                this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED>,
            ) => ValueSource<REQUIRED, AggregatedArrayType<Array<{ [P in keyof ResultObjectValues<COLUMNS>]: ResultObjectValues<COLUMNS>[P] }>>, 'required'>

/** The select a connection starts with selectFromNoTable */
export type SelectExpressionFromNoTable<DB extends NoTableOrViewRequired<any>> = SelectExpression<never, DB, never, undefined, undefined>
