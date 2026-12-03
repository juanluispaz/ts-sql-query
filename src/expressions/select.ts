import type { ForUseInLeftJoin, HasSource, IRawFragment, ITableOrView, NoTableOrViewRequired, OfDB, OfSameDB } from '../utils/ITableOrView.js'
import type { WithView } from '../utils/tableOrViewUtils.js'
import type { resultType, compoundableColumns, valueType, source, type, columnsType, missingGroupBy, recursivePartShape } from '../utils/symbols.js'
import type { NAnyNoTableOrViewRequired, NNoTableOrViewRequiredFrom, NRecursiveFrom, NSource, NSourceAllowingAggregate, NWithFrom } from '../utils/sourceName.js'
import type { DataToProject, NonAggregatedColumnNames, RequiredColumnNames } from '../complexProjections/dataToProject.js'
import type { ResultObjectValuesProjectedAsNullable } from '../complexProjections/resultWithOptionalsAsNull.js'
import type { ResultObjectValues } from '../complexProjections/resultWithOptionalsAsUndefined.js'
import type { ColumnsForCompound } from '../complexProjections/compound.js'
import type { ColumnsForWithView } from '../complexProjections/asWithView.js'
import type { ValueSource } from '../typeSystem/base.js'
import type { IntType } from '../typeSystem/number.js'
import type { AnyValueSource, IExecutableSelectQuery, ValueSourceOf, ValueSourceValueTypeForResult, TypedValueSource } from '../typeSystem/valueSource.js'
import type { AggregatedArrayType } from '../typeSystem/aggregatedArrays.js'
import type { ILogicalValueSource, IValueSource, RemapIValueSourceType, RemapValueSourceType, RemapValueSourceTypeWithOptionalType } from '../typeSystem/base.js'
import type { BooleanType } from '../typeSystem/logical.js'
import type { CompileError, NotOnThisDatabase } from '../utils/compileErrors.js'

export type OrderByMode = 'asc' | 'desc' | 'asc nulls first' | 'asc nulls last' | 'desc nulls first' | 'desc nulls last' | 'insensitive' |
                          'asc insensitive' | 'desc insensitive' | 'asc nulls first insensitive' | 'asc nulls last insensitive' |
                          'desc nulls first insensitive' | 'desc nulls last insensitive'

/** The customization of a select; SCOPE is what its fragments can refer to */
export interface SelectCustomization</*in|out*/ SCOPE extends HasSource<any>> {
    afterSelectKeyword?: IRawFragment<SCOPE[typeof source]>
    beforeColumns?: IRawFragment<SCOPE[typeof source]>
    customWindow?: IRawFragment<SCOPE[typeof source]>
    beforeOrderByItems?: IRawFragment<SCOPE[typeof source]>
    afterOrderByItems?: IRawFragment<SCOPE[typeof source]>
    beforeQuery?: IRawFragment<SCOPE[typeof source]>
    afterQuery?: IRawFragment<SCOPE[typeof source]>
    beforeWithQuery?: IRawFragment<SCOPE[typeof source]>
    afterWithQuery?: IRawFragment<SCOPE[typeof source]>
    queryExecutionName?: string
    queryExecutionMetadata?: any
}

/** The customization of a compound select; SCOPE is what its fragments can refer to */
export interface CompoundSelectCustomization</*in|out*/ SCOPE extends HasSource<any>> {
    beforeQuery?: IRawFragment<SCOPE[typeof source]>
    afterQuery?: IRawFragment<SCOPE[typeof source]>
    beforeWithQuery?: IRawFragment<SCOPE[typeof source]>
    afterWithQuery?: IRawFragment<SCOPE[typeof source]>
    queryExecutionName?: string
    queryExecutionMetadata?: any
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
export type SelectClause = 'distinct' | 'several from' | 'join' | 'join open' | 'where' | 'connect by' | 'select' | 'group by' | 'having' |
    'order by' | 'ordering siblings' | 'limit' | 'offset' | 'customized' | 'nullable optionals' | 'required result' | 'recursive' | 'compound'

// The clauses of the tables: from and join go before any other
type TableClause = 'distinct' | 'several from' | 'join' | 'join open'

/*
 * FROM are the tables of the from and the joins; REQUIRED, what the select requires from the query that contains it:
 * the values that need no table of its database (NoTableOrViewRequired, which carries the database, also when the
 * tables are generic) and, in a select of subSelectUsing, the tables of the outer query. What a select refers to is
 * FROM and REQUIRED.
 */
type ScopeOf<FROM extends HasSource<any>, REQUIRED extends HasSource<any>> = FROM[typeof source] | REQUIRED[typeof source]
// Whether the select refers to tables of the outer query (a select of subSelectUsing)
type IsSubselect<REQUIRED extends HasSource<any>> = [REQUIRED[typeof source]] extends [NAnyNoTableOrViewRequired] ? false : true

/*
 * A member the query has in its state; when the query isn't in that state, MESSAGE (a union of strings, never when it
 * is) says why. `any` when the interface is instantiated with `any` (the class that implements it).
 */
type Gate<CLAUSES, MESSAGE extends string, MEMBER> = IsAny<CLAUSES> extends true ? any : [MESSAGE] extends [never] ? MEMBER : CompileError<MESSAGE>
// Whether CLAUSES is any; written without `1 & CLAUSES`, which is never for a type constrained to strings
type IsAny<CLAUSES> = boolean extends (CLAUSES extends never ? true : false) ? true : false
// The first message that applies
type First<A extends string, B extends string> = [A] extends [never] ? B : A

type NeedsColumns<CLAUSES, WHAT extends string> = 'select' extends CLAUSES ? never : `${WHAT} needs the columns first: add select(...), selectOneColumn(...) or selectCountAll()`
type Once<CLAUSES, CLAUSE extends SelectClause, WHAT extends string> = CLAUSE extends CLAUSES ? `${WHAT} is already in the query: it is given once` : never
type NotAfterRecursive<CLAUSES, WHAT extends string> = 'recursive' extends CLAUSES ? `${WHAT} after recursiveUnion is not available: what follows recursiveUnion applies to the recursive query; write it before recursiveUnion(...)` : never
type TablesFirst<CLAUSES, WHAT extends string> = [Exclude<CLAUSES, TableClause>] extends [never] ? never : `${WHAT} goes with the tables, before the other clauses: write it right after selectFrom(...) or its joins`
type NotOnSubselect<REQUIRED extends HasSource<any>, WHAT extends string> = IsSubselect<REQUIRED> extends false ? never : `${WHAT} is not available on a select of subSelectUsing: it refers to tables of the outer query; use it inside that query`

/*
 * A select that has an aggregate among its columns and no group by must have every other column aggregated too (a
 * constant aside): a column of the select that refers to a table or view and is not an aggregate would need the
 * group by. The aggregate functions carry the aggregate source (NAggregate) and a constant carries only the
 * no-table-or-view-required one.
 */
type SelectColumnKind<SOURCE, CONSTANTS> =
    [Extract<SOURCE, `${string}/aggregate/`>] extends [never]
    ? ([Exclude<SOURCE, `${string}/noTableOrViewRequired/` | CONSTANTS>] extends [never] ? never : 'notAggregated')
    : 'aggregate'
// CONSTANTS: the sources that have one value for each group, like the tables of the outer query in a select of
// subSelectUsing
type SelectColumnsKinds<COLUMNS, CONSTANTS = never> =
    0 extends (1 & COLUMNS) ? never // a column typed any can't be told apart
    : COLUMNS extends HasSource<infer SOURCE> ? SelectColumnKind<SOURCE, CONSTANTS>
    : COLUMNS extends object ? { [K in keyof COLUMNS]-?: SelectColumnsKinds<Exclude<COLUMNS[K], undefined>, CONSTANTS> }[keyof COLUMNS]
    : never
type MissingGroupBy<COLUMNS, CLAUSES, CONSTANTS = never> =
    'group by' extends CLAUSES ? false
    : 'compound' extends CLAUSES ? false // its first select was checked when the compound was made
    : 'aggregate' extends SelectColumnsKinds<COLUMNS, CONSTANTS> ? ('notAggregated' extends SelectColumnsKinds<COLUMNS, CONSTANTS> ? true : false)
    : false
/*
 * Checked on the `this` of the methods that run or use the select, not as the type of the member: with a generic table
 * (a function that receives the table) the check is deferred, and a deferred `this` still lets the method be called
 */
type GroupByCheck<COLUMNS, CLAUSES, CONSTANTS = never> = MissingGroupBy<COLUMNS, CLAUSES, CONSTANTS> extends true ? CompileError<'The select has an aggregate and other columns that are not aggregated: group them with groupByNonAggregatedColumns() or groupBy(...)'> : unknown

/**
 * The same check for a select received by another query (an arm of a compound select, exists, an insert from a
 * select), on the argument: `select: SELECT & SelectGroupByCheck<SELECT>`. Deferred with a generic table, as the
 * check of the this.
 */
export type SelectGroupByCheck<SELECT> = SELECT extends { [missingGroupBy]: true } ? CompileError<'The select has an aggregate and other columns that are not aggregated: group them with groupByNonAggregatedColumns() or groupBy(...)'> : unknown

// What makes it a select that can be used as a query (in exists, in, a fragment, an insert from a select or another
// arm of a union): a select with its columns
type SelectQueryMark<CLAUSES> =
    IsAny<CLAUSES> extends true ? any
    : 'select' extends CLAUSES ? 'ExecutableSelectQuery'
    : 'SelectWithoutColumns'

type ExecutableSelectColumns<COLUMNS> =
    COLUMNS extends AnyValueSource
    ? RemapIValueSourceType<any, COLUMNS>
    : {
        [P in keyof COLUMNS]: RemapIValueSourceType<any, COLUMNS[P]>
    }


/** A select that can be another arm of a union, intersect, except or minus of a select of SOURCE */
export interface ICompoundableSelect</*in|out*/ SOURCE extends NSource, /*in|out*/ COLUMNS, /*in|out*/ RESULT> extends IExecutableSelectQuery<SOURCE, ExecutableSelectColumns<COLUMNS>, RESULT> {
    // Written as a mapped type, not through an alias, so the arms are compared column by column: compared as two
    // instantiations of an alias, an arm with an extra column was taken as compatible
    [compoundableColumns]: (input: { [K in keyof ColumnsForCompound<any, COLUMNS>]: ColumnsForCompound<any, COLUMNS>[K] }) => { [K in keyof ColumnsForCompound<any, COLUMNS>]: ColumnsForCompound<any, COLUMNS>[K] }
}

/**
 * A select as it is built. Each method returns a new query and leaves the one it is called on as it was, so a query can
 * be refined in several ways from the same starting point.
 *
 * The tables go first (from, join, and on right after its join); the other clauses follow in any order, where, having
 * and on joined with `and` when they are given several times. A union, intersect, except or minus gives a
 * CompoundSelectExpression, and what follows recursiveUnion applies to the recursive query.
 */
export interface SelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ CLAUSES extends SelectClause, /*in|out*/ RESULT, /*in|out*/ COLUMNS> {
    [source]: REQUIRED[typeof source]
    [type]: SelectQueryMark<CLAUSES>
    // Whether the select needs a group by it doesn't have: read where the select is used inside another query
    [missingGroupBy]: MissingGroupBy<COLUMNS, CLAUSES, REQUIRED[typeof source]>
    // What the recursive part of a recursive select can't have, read when the select is that part
    [recursivePartShape]: RecursivePartShape<CLAUSES, COLUMNS>
    [resultType]: RESULT
    [columnsType]: ExecutableSelectColumns<COLUMNS>
    // Written as a mapped type, not through an alias, so the arms are compared column by column: compared as two
    // instantiations of an alias, an arm with an extra column was taken as compatible
    [compoundableColumns]: (input: { [K in keyof ColumnsForCompound<any, COLUMNS>]: ColumnsForCompound<any, COLUMNS>[K] }) => { [K in keyof ColumnsForCompound<any, COLUMNS>]: ColumnsForCompound<any, COLUMNS>[K] }

    from: FromFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>
    join: JoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'join'>
    innerJoin: JoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'innerJoin'>
    leftJoin: LeftJoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'leftJoin'>
    leftOuterJoin: LeftJoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'leftOuterJoin'>
    optionalJoin: JoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'optionalJoin'>
    optionalInnerJoin: JoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'optionalInnerJoin'>
    optionalLeftJoin: LeftJoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'optionalLeftJoin'>
    optionalLeftOuterJoin: LeftJoinFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS, 'optionalLeftOuterJoin'>
    on: OnFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>

    where: Gate<CLAUSES, NotAfterRecursive<CLAUSES, 'where'>,
        (condition: ILogicalValueSource<ScopeOf<FROM, REQUIRED>, any>) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'where', RESULT, COLUMNS>>
    startWith: StartWithFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>
    connectBy: ConnectByFn<'connectBy', FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>
    connectByNoCycle: ConnectByFn<'connectByNoCycle', FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>

    select: Gate<CLAUSES, First<NotAfterRecursive<CLAUSES, 'select'>, Once<CLAUSES, 'select', 'select'>>,
        <COLUMNS2 extends SelectColumns<NSourceAllowingAggregate<ScopeOf<FROM, REQUIRED>>>>(columns: COLUMNS2) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'select', ResultObjectValues<COLUMNS2>, COLUMNS2>>
    selectOneColumn: Gate<CLAUSES, First<NotAfterRecursive<CLAUSES, 'selectOneColumn'>, Once<CLAUSES, 'select', 'select'>>,
        <COLUMN extends ValueSourceOf<NSourceAllowingAggregate<ScopeOf<FROM, REQUIRED>>>>(column: COLUMN) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'select', ValueSourceValueTypeForResult<COLUMN>, COLUMN>>
    selectCountAll: Gate<CLAUSES, First<NotAfterRecursive<CLAUSES, 'selectCountAll'>, Once<CLAUSES, 'select', 'select'>>,
        () => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'select' | 'required result', number, ValueSource<NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>, IntType, 'required'>>>

    groupBy: Gate<CLAUSES, NotAfterRecursive<CLAUSES, 'groupBy'>, GroupByFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>>
    groupByNonAggregatedColumns: Gate<CLAUSES, First<NotAfterRecursive<CLAUSES, 'groupByNonAggregatedColumns'>, NeedsColumns<CLAUSES, 'groupByNonAggregatedColumns'>>,
        () => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'group by', RESULT, COLUMNS>>
    having: Gate<CLAUSES, First<NotAfterRecursive<CLAUSES, 'having'>, 'group by' extends CLAUSES ? never : 'having needs a group by first: add groupBy(...) or groupByNonAggregatedColumns()'>,
        HavingFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>>

    orderBy: Gate<CLAUSES, never, OrderByFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>>
    orderByFromString: Gate<CLAUSES, NeedsColumns<CLAUSES, 'orderByFromString'>,
        (orderBy: string) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'order by', RESULT, COLUMNS>>
    orderByFromStringIfValue: Gate<CLAUSES, NeedsColumns<CLAUSES, 'orderByFromStringIfValue'>,
        (orderBy: string | null | undefined) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'order by', RESULT, COLUMNS>>
    orderingSiblingsOnly: OrderingSiblingsOnlyFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>
    limit: Gate<CLAUSES, Once<CLAUSES, 'limit', 'limit'>,
        (limit: number) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'limit', RESULT, COLUMNS>>
    limitIfValue: Gate<CLAUSES, Once<CLAUSES, 'limit', 'limit'>,
        (limit: number | null | undefined) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'limit', RESULT, COLUMNS>>
    offset: Gate<CLAUSES, Once<CLAUSES, 'offset', 'offset'>,
        (offset: number) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'offset', RESULT, COLUMNS>>
    offsetIfValue: Gate<CLAUSES, Once<CLAUSES, 'offset', 'offset'>,
        (offset: number | null | undefined) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'offset', RESULT, COLUMNS>>
    customizeQuery: Gate<CLAUSES, First<NeedsColumns<CLAUSES, 'customizeQuery'>, Once<CLAUSES, 'customized', 'customizeQuery'>>,
        (customization: SelectCustomization<HasSource<ScopeOf<FROM, REQUIRED>>>) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'customized', RESULT, COLUMNS>>
    projectingOptionalValuesAsNullable: Gate<CLAUSES, First<NeedsColumns<CLAUSES, 'projectingOptionalValuesAsNullable'>, First<Once<CLAUSES, 'nullable optionals', 'projectingOptionalValuesAsNullable'>, NamedColumns<COLUMNS, 'projectingOptionalValuesAsNullable'>>>,
        () => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'nullable optionals', ResultObjectValuesProjectedAsNullable<COLUMNS>, COLUMNS>>

    union: Gate<CLAUSES, ArmMessage<CLAUSES, 'union'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    unionAll: Gate<CLAUSES, ArmMessage<CLAUSES, 'unionAll'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    intersect: Gate<CLAUSES, ArmMessage<CLAUSES, 'intersect'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    intersectAll: Gate<CLAUSES, ArmMessage<CLAUSES, 'intersectAll'>, CompoundAllFn<'intersectAll', REQUIRED, CLAUSES, RESULT, COLUMNS>>
    except: Gate<CLAUSES, ArmMessage<CLAUSES, 'except'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    exceptAll: Gate<CLAUSES, ArmMessage<CLAUSES, 'exceptAll'>, CompoundAllFn<'exceptAll', REQUIRED, CLAUSES, RESULT, COLUMNS>>
    minus: Gate<CLAUSES, ArmMessage<CLAUSES, 'minus'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    minusAll: Gate<CLAUSES, ArmMessage<CLAUSES, 'minusAll'>, CompoundAllFn<'minusAll', REQUIRED, CLAUSES, RESULT, COLUMNS>>

    recursiveUnion: Gate<CLAUSES, RecursiveMessage<CLAUSES, 'recursiveUnion'>, RecursiveUnionFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>>
    recursiveUnionAll: Gate<CLAUSES, RecursiveMessage<CLAUSES, 'recursiveUnionAll'>, RecursiveUnionAllFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>>
    recursiveUnionOn: Gate<CLAUSES, RecursiveOnMessage<CLAUSES, COLUMNS, 'recursiveUnionOn'>, RecursiveUnionOnFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>>
    recursiveUnionAllOn: Gate<CLAUSES, RecursiveOnMessage<CLAUSES, COLUMNS, 'recursiveUnionAllOn'>, RecursiveUnionAllOnFn<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>>

    forUseInQueryAs: Gate<CLAUSES, NeedsColumns<CLAUSES, 'forUseInQueryAs'>, ForUseInQueryAs<REQUIRED, CLAUSES, COLUMNS>>
    forUseAsInlineQueryValue: Gate<CLAUSES, NeedsColumns<CLAUSES, 'forUseAsInlineQueryValue'>, ForUseAsInlineQueryValue<REQUIRED[typeof source], CLAUSES, COLUMNS>>
    forUseAsInlineAggregatedArrayValue: Gate<CLAUSES, NeedsColumns<CLAUSES, 'forUseAsInlineAggregatedArrayValue'>, ForUseAsInlineAggregatedArrayValue<REQUIRED, CLAUSES, COLUMNS>>

    /*
     * Results of execute methods returns an anonymous type with a exact copy of the result
     * to allow see easily the type when you over (with the mouse) the variable with the
     * result
     *
     * Please, don't remove it or put in a type declaration
     */
    executeSelectNoneOrOne: Gate<CLAUSES, ExecuteMessage<REQUIRED, CLAUSES, 'executeSelectNoneOrOne'>,
        (this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED[typeof source]>) => Promise<( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] }) | null>>
    executeSelectOne: Gate<CLAUSES, ExecuteMessage<REQUIRED, CLAUSES, 'executeSelectOne'>,
        (this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED[typeof source]>) => Promise<( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })>>
    executeSelectMany: Gate<CLAUSES, ExecuteMessage<REQUIRED, CLAUSES, 'executeSelectMany'>,
        (this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED[typeof source]>) => Promise<( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[]>>
    executeSelectPage: Gate<CLAUSES, ExecuteMessage<REQUIRED, CLAUSES, 'executeSelectPage'>, ExecuteSelectPageFn<COLUMNS, RESULT, GroupByCheck<COLUMNS, CLAUSES, REQUIRED[typeof source]>>>

    query: Gate<CLAUSES, NeedsColumns<CLAUSES, 'query'>, () => string>
    params: Gate<CLAUSES, NeedsColumns<CLAUSES, 'params'>, () => any[]>
}

/**
 * A select of subSelectUsing before its from: it refers to the tables of the outer query given to subSelectUsing
 */
export interface SubSelectExpression</*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ CLAUSES extends SelectClause> {
    from<T extends ITableOrView<any>>(table: T & OfSameDB<REQUIRED>): SelectExpression<T, REQUIRED, CLAUSES, undefined, undefined>
}

/**
 * A union, intersect, except or minus, as it is built. What follows it applies to the whole compound select. Each
 * method returns a new query and leaves the one it is called on as it was.
 *
 * DB carries the database (the values that need no table), REQUIRED the tables of the outer query the arms of a
 * select of subSelectUsing refer to.
 */
export interface CompoundSelectExpression</*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ CLAUSES extends SelectClause, /*in|out*/ RESULT, /*in|out*/ COLUMNS> {
    [source]: REQUIRED[typeof source]
    [type]: 'ExecutableSelectQuery'
    [missingGroupBy]: false
    [recursivePartShape]: { aggregates: false, clauses: CLAUSES }
    [resultType]: RESULT
    [columnsType]: ExecutableSelectColumns<COLUMNS>
    // Written as a mapped type, not through an alias, so the arms are compared column by column: compared as two
    // instantiations of an alias, an arm with an extra column was taken as compatible
    [compoundableColumns]: (input: { [K in keyof ColumnsForCompound<any, COLUMNS>]: ColumnsForCompound<any, COLUMNS>[K] }) => { [K in keyof ColumnsForCompound<any, COLUMNS>]: ColumnsForCompound<any, COLUMNS>[K] }

    where: CompileErrorOnCompound<CLAUSES, 'where'>
    select: CompileErrorOnCompound<CLAUSES, 'select'>
    join: CompileErrorOnCompound<CLAUSES, 'join'>
    groupBy: CompileErrorOnCompound<CLAUSES, 'groupBy'>
    having: CompileErrorOnCompound<CLAUSES, 'having'>

    orderBy: Gate<CLAUSES, never, CompoundOrderByFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    orderByFromString: Gate<CLAUSES, never,
        (orderBy: string) => CompoundSelectExpression<REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>>
    orderByFromStringIfValue: Gate<CLAUSES, never,
        (orderBy: string | null | undefined) => CompoundSelectExpression<REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>>
    limit: Gate<CLAUSES, Once<CLAUSES, 'limit', 'limit'>,
        (limit: number) => CompoundSelectExpression<REQUIRED, CLAUSES | 'limit', RESULT, COLUMNS>>
    limitIfValue: Gate<CLAUSES, Once<CLAUSES, 'limit', 'limit'>,
        (limit: number | null | undefined) => CompoundSelectExpression<REQUIRED, CLAUSES | 'limit', RESULT, COLUMNS>>
    offset: Gate<CLAUSES, Once<CLAUSES, 'offset', 'offset'>,
        (offset: number) => CompoundSelectExpression<REQUIRED, CLAUSES | 'offset', RESULT, COLUMNS>>
    offsetIfValue: Gate<CLAUSES, Once<CLAUSES, 'offset', 'offset'>,
        (offset: number | null | undefined) => CompoundSelectExpression<REQUIRED, CLAUSES | 'offset', RESULT, COLUMNS>>
    customizeQuery: Gate<CLAUSES, Once<CLAUSES, 'customized', 'customizeQuery'>,
        (customization: CompoundSelectCustomization<REQUIRED>) => CompoundSelectExpression<REQUIRED, CLAUSES | 'customized', RESULT, COLUMNS>>
    projectingOptionalValuesAsNullable: Gate<CLAUSES, First<Once<CLAUSES, 'nullable optionals', 'projectingOptionalValuesAsNullable'>, NamedColumns<COLUMNS, 'projectingOptionalValuesAsNullable'>>,
        () => CompoundSelectExpression<REQUIRED, CLAUSES | 'nullable optionals', ResultObjectValuesProjectedAsNullable<COLUMNS>, COLUMNS>>
    // No orderingSiblingsOnly here: Oracle allows ORDER SIBLINGS BY only in the hierarchical query itself, not in a
    // compound query that contains it (ORA-30929)

    union: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'union'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    unionAll: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'unionAll'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    intersect: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'intersect'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    intersectAll: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'intersectAll'>, CompoundAllFn<'intersectAll', REQUIRED, CLAUSES, RESULT, COLUMNS>>
    except: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'except'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    exceptAll: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'exceptAll'>, CompoundAllFn<'exceptAll', REQUIRED, CLAUSES, RESULT, COLUMNS>>
    minus: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'minus'>, CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>>
    minusAll: Gate<CLAUSES, CompoundAfterOrdering<CLAUSES, 'minusAll'>, CompoundAllFn<'minusAll', REQUIRED, CLAUSES, RESULT, COLUMNS>>

    forUseInQueryAs: Gate<CLAUSES, never, ForUseInQueryAs<REQUIRED, CLAUSES, COLUMNS>>
    forUseAsInlineQueryValue: Gate<CLAUSES, never, ForUseAsInlineQueryValue<REQUIRED[typeof source], CLAUSES, COLUMNS>>
    forUseAsInlineAggregatedArrayValue: Gate<CLAUSES, never, ForUseAsInlineAggregatedArrayValue<REQUIRED, CLAUSES, COLUMNS>>

    /*
     * Results of execute methods returns an anonymous type with a exact copy of the result
     * to allow see easily the type when you over (with the mouse) the variable with the
     * result
     *
     * Please, don't remove it or put in a type declaration
     */
    executeSelectNoneOrOne: Gate<CLAUSES, NotOnSubselect<REQUIRED, 'executeSelectNoneOrOne'>,
        () => Promise<( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] }) | null>>
    executeSelectOne: Gate<CLAUSES, NotOnSubselect<REQUIRED, 'executeSelectOne'>,
        () => Promise<( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })>>
    executeSelectMany: Gate<CLAUSES, NotOnSubselect<REQUIRED, 'executeSelectMany'>,
        () => Promise<( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[]>>
    executeSelectPage: Gate<CLAUSES, NotOnSubselect<REQUIRED, 'executeSelectPage'>, ExecuteSelectPageFn<COLUMNS, RESULT, unknown>>

    query(): string
    params(): any[]
}

export type SelectColumns<SOURCE extends NSource> = DataToProject<SOURCE>

type ExecuteMessage<REQUIRED extends HasSource<any>, CLAUSES, WHAT extends string> =
    First<NeedsColumns<CLAUSES, WHAT>, NotOnSubselect<REQUIRED, WHAT>>

type ExecuteSelectPageFn<COLUMNS, RESULT, THIS> = {
    (this: THIS): Promise<{ data: ( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[], count: number }>
    <EXTRAS extends {}>(this: THIS, extras: EXTRAS & { data?: ( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[], count?: number }): Promise<{ [Q in keyof SelectPageWithExtras<COLUMNS, RESULT, EXTRAS>]: SelectPageWithExtras<COLUMNS, RESULT, EXTRAS>[Q] }>
}

type SelectPageWithExtras<COLUMNS, RESULT, EXTRAS> = { data: ( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[], count: number } & Omit<EXTRAS, 'data' | 'count'>

type NamedColumns<COLUMNS, WHAT extends string> = COLUMNS extends AnyValueSource ? `${WHAT} needs a select of named columns: write select({ ... }) instead of selectOneColumn(...) or selectCountAll()` : never

type CompileErrorOnCompound<CLAUSES, WHAT extends string> = Gate<CLAUSES, `${WHAT} after a union, intersect, except or minus is not available: it would apply to the compound select; add it to each select`, never>

// --- The tables

type NoTableMessage<FROM extends HasSource<any>, WHAT extends string> = [FROM] extends [never] ? `${WHAT} is not available on selectFromNoTable: start with selectFrom(...)` : never

type FromFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> =
    Gate<CLAUSES,
        First<NoTableMessage<FROM, 'from'>, First<NotAfterRecursive<CLAUSES, 'from'>, First<'join' extends CLAUSES ? 'from after a join is not available: write the tables of from before the joins' : never, TablesFirst<CLAUSES, 'from'>>>>,
        <T2 extends ITableOrView<any>>(table: T2 & OfSameDB<REQUIRED>) => SelectExpression<FROM | T2, REQUIRED, CLAUSES | 'several from', RESULT, COLUMNS>
    >

type JoinMessage<FROM extends HasSource<any>, CLAUSES, WHAT extends string> =
    First<NoTableMessage<FROM, WHAT>, First<NotAfterRecursive<CLAUSES, WHAT>, First<'several from' extends CLAUSES ? `${WHAT} after several tables of from is not available: it would bind only to the last one; write the condition in the where` : never, TablesFirst<CLAUSES, WHAT>>>>

type JoinFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS, WHAT extends string> =
    Gate<CLAUSES, JoinMessage<FROM, CLAUSES, WHAT>,
        <T2 extends ITableOrView<any>>(table: T2 & OfSameDB<REQUIRED>) => SelectExpression<FROM | T2, REQUIRED, CLAUSES | 'join' | 'join open', RESULT, COLUMNS>
    >

type LeftJoinFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS, WHAT extends string> =
    Gate<CLAUSES, JoinMessage<FROM, CLAUSES, WHAT>,
        <T2 extends ForUseInLeftJoin<any>>(source: T2 & OfSameDB<REQUIRED>) => SelectExpression<FROM | T2, REQUIRED, CLAUSES | 'join' | 'join open', RESULT, COLUMNS>
    >

type OnFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> =
    Gate<CLAUSES, 'join open' extends CLAUSES ? never : 'on goes right after its join: join(...).on(...)',
        (condition: ILogicalValueSource<ScopeOf<FROM, REQUIRED>, any>) => SelectExpression<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>
    >

// --- Group by, having and order by

type GroupByFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> =
    'select' extends CLAUSES
    ? {
        (...columns: NonAggregatedColumnNames<COLUMNS>[]): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'group by', RESULT, COLUMNS>
        (...columns: ValueSourceOf<ScopeOf<FROM, REQUIRED>>[]): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'group by', RESULT, COLUMNS>
    }
    : (...columns: ValueSourceOf<ScopeOf<FROM, REQUIRED>>[]) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'group by', RESULT, COLUMNS>

type HavingFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> =
    'select' extends CLAUSES
    ? {
        (condition: ILogicalValueSource<NSourceAllowingAggregate<ScopeOf<FROM, REQUIRED>>, any>): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'having', RESULT, COLUMNS>
        (condition: (columns: COLUMNS) => ILogicalValueSource<NSourceAllowingAggregate<ScopeOf<FROM, REQUIRED>>, any>): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'having', RESULT, COLUMNS>
    }
    : (condition: ILogicalValueSource<NSourceAllowingAggregate<ScopeOf<FROM, REQUIRED>>, any>) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'having', RESULT, COLUMNS>

/*
 * A recursive-union result is a `select ... from <cte>`: its ORDER BY runs against the CTE output, and the anchor
 * tables are out of scope there (just like a compound query's ORDER BY). So after `recursiveUnion*` the value-source /
 * raw-fragment `orderBy` overloads accept only no-table expressions — a table-bound term (`tIssue.id`) would render
 * `order by issue.id` against a table absent from the outer FROM and every engine rejects it. The column-name
 * (`orderBy('id')`) and `orderByFromString*` forms stay valid (they resolve to the output alias).
 */
type OrderByFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> =
    'recursive' extends CLAUSES
    ? {
        (column: RequiredColumnNames<COLUMNS>, mode?: OrderByMode): SelectExpression<FROM, REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>
        (column: ValueSourceOf<NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>>, mode?: OrderByMode): SelectExpression<FROM, REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>
        (column: IRawFragment<NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>>, mode?: OrderByMode): SelectExpression<FROM, REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>
    }
    : 'select' extends CLAUSES
    ? {
        (column: RequiredColumnNames<COLUMNS>, mode?: OrderByMode): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'order by', RESULT, COLUMNS>
        (column: ValueSourceOf<NSourceAllowingAggregate<ScopeOf<FROM, REQUIRED>>>, mode?: OrderByMode): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'order by', RESULT, COLUMNS>
        (column: IRawFragment<ScopeOf<FROM, REQUIRED>>, mode?: OrderByMode): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'order by', RESULT, COLUMNS>
    }
    : {
        (column: ValueSourceOf<NSourceAllowingAggregate<ScopeOf<FROM, REQUIRED>>>, mode?: OrderByMode): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'order by', RESULT, COLUMNS>
        (column: IRawFragment<ScopeOf<FROM, REQUIRED>>, mode?: OrderByMode): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'order by', RESULT, COLUMNS>
    }

type CompoundOrderByFn<REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> = {
    (column: RequiredColumnNames<COLUMNS>, mode?: OrderByMode): CompoundSelectExpression<REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>
    (column: ValueSourceOf<REQUIRED[typeof source]>, mode?: OrderByMode): CompoundSelectExpression<REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>
    (column: IRawFragment<REQUIRED[typeof source]>, mode?: OrderByMode): CompoundSelectExpression<REQUIRED, CLAUSES | 'order by', RESULT, COLUMNS>
}

// --- Hierarchical queries (Oracle)

type HierarchicalQueryHint = 'For a hierarchical query, use a recursive union: recursiveUnionAll(...) or recursiveUnionAllOn(...)'

type StartWithFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> =
    Gate<CLAUSES, First<NotAfterRecursive<CLAUSES, 'startWith'>, 'connect by' extends CLAUSES ? 'startWith goes right before its connectBy: startWith(...).connectBy(...)' : never>,
        [REQUIRED] extends [OfDB<'noopDB' | 'oracle'>]
        ? (condition: ILogicalValueSource<ScopeOf<FROM, REQUIRED>, any>) => ConnectByExpression<FROM, REQUIRED, CLAUSES, RESULT, COLUMNS>
        : NotOnThisDatabase<REQUIRED, 'startWith', 'Oracle', HierarchicalQueryHint>
    >

/** A select with its start with, waiting for its connect by */
export interface ConnectByExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ CLAUSES extends SelectClause, /*in|out*/ RESULT, /*in|out*/ COLUMNS> {
    connectBy(condition: (prior: <COLUMN extends ValueSourceOf<ScopeOf<FROM, REQUIRED>>>(column: COLUMN) => COLUMN) => IValueSource<ScopeOf<FROM, REQUIRED>, BooleanType, any>): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'connect by', RESULT, COLUMNS>
    connectByNoCycle(condition: (prior: <COLUMN extends ValueSourceOf<ScopeOf<FROM, REQUIRED>>>(column: COLUMN) => COLUMN) => IValueSource<ScopeOf<FROM, REQUIRED>, BooleanType, any>): SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'connect by', RESULT, COLUMNS>
}

type ConnectByFn<WHAT extends string, FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> =
    Gate<CLAUSES, First<NotAfterRecursive<CLAUSES, WHAT>, Once<CLAUSES, 'connect by', WHAT>>,
        [REQUIRED] extends [OfDB<'noopDB' | 'oracle'>]
        ? (condition: (prior: <COLUMN extends ValueSourceOf<ScopeOf<FROM, REQUIRED>>>(column: COLUMN) => COLUMN) => IValueSource<ScopeOf<FROM, REQUIRED>, BooleanType, any>) => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'connect by', RESULT, COLUMNS>
        : NotOnThisDatabase<REQUIRED, WHAT, 'Oracle', HierarchicalQueryHint>
    >

type OrderingSiblingsOnlyFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> =
    Gate<CLAUSES, never,
        [REQUIRED] extends [OfDB<'noopDB' | 'oracle'>]
        ? (
            'connect by' extends CLAUSES
            ? (
                'order by' extends CLAUSES
                ? () => SelectExpression<FROM, REQUIRED, Exclude<CLAUSES, 'join open'> | 'ordering siblings', RESULT, COLUMNS>
                : CompileError<'orderingSiblingsOnly goes after the orderBy(...) it applies to'>
            )
            : CompileError<'orderingSiblingsOnly orders the rows of a hierarchical query: call connectBy(...) or connectByNoCycle(...) before'>
        )
        : NotOnThisDatabase<REQUIRED, 'orderingSiblingsOnly', 'Oracle'>
    >

// --- Compound selects

type ArmMessage<CLAUSES, WHAT extends string> = NeedsColumns<CLAUSES, WHAT>

type CompoundAfterOrdering<CLAUSES, WHAT extends string> =
    [Extract<CLAUSES, 'order by' | 'limit' | 'offset' | 'customized'>] extends [never] ? never
    : `${WHAT} after orderBy, limit, offset or customizeQuery of a compound select is not available: they apply to the final compound select; write them at its end`

// What a compound select keeps of its first arm
type CompoundClauses<CLAUSES> = Extract<CLAUSES, 'required result' | 'recursive' | 'nullable optionals'> | 'compound'

// The group by of the other arms, checked on the argument
type CompoundFn<REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> =
    // The first select is checked here (a compound select keeps nothing of its group by); the next ones aren't
    <SELECT extends ICompoundableSelect<REQUIRED[typeof source], COLUMNS, RESULT>>(this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED[typeof source]>, select: SELECT & SelectGroupByCheck<SELECT>) => CompoundSelectExpression<REQUIRED, CompoundClauses<CLAUSES>, RESULT, COLUMNS>

type CompoundAllFn<WHAT extends string, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> =
    [REQUIRED] extends [OfDB<'noopDB' | 'mariaDB' | 'mySql' | 'postgreSql' | 'oracle'>]
    ? CompoundFn<REQUIRED, CLAUSES, RESULT, COLUMNS>
    : NotOnThisDatabase<REQUIRED, WHAT, 'MariaDB, MySQL, Oracle and PostgreSQL'>

// --- Recursive selects

/*
 * The databases that accept `UNION` as the compound operator between the anchor and recursive members of a recursive
 * CTE. Oracle and SQL Server only allow `UNION ALL` there (ORA-32040 / "Incorrect syntax near 'UNION'").
 */
type RECURSIVE_UNION_DBS = 'noopDB' | 'mariaDB' | 'mySql' | 'postgreSql' | 'sqlite'

// A select has one recursive part: a second one would make its first part recursive too
type RecursiveMessage<CLAUSES, WHAT extends string> =
    First<NeedsColumns<CLAUSES, WHAT>, 'recursive' extends CLAUSES ? `${WHAT} can't follow another recursive union: a select has one recursive part` : never>

/*
 * The recursive part of a recursive select can't have an aggregate on any database; a group by (and so a having) only
 * on MariaDB and PostgreSQL; distinct only on MariaDB, PostgreSQL and SQLite. Checked on the select the function
 * returns, and for recursiveUnionOn, which repeats the columns of the select in its recursive part, on those columns.
 */
type RecursivePartShape<CLAUSES, COLUMNS> = { aggregates: 'aggregate' extends SelectColumnsKinds<COLUMNS> ? true : false, clauses: CLAUSES }
type RecursivePartCheck<SELECT, REQUIRED extends HasSource<any>> =
    SELECT extends { [recursivePartShape]: { aggregates: true } }
    ? CompileError<'The recursive part of a recursive select has an aggregate, which no database accepts there'>
    : SELECT extends { [recursivePartShape]: { clauses: infer C } }
    ? (
        'group by' extends C
        ? ([REQUIRED] extends [OfDB<'noopDB' | 'mariaDB' | 'postgreSql'>] ? unknown : NotOnThisDatabase<REQUIRED, 'a group by in the recursive part of a recursive select', 'MariaDB and PostgreSQL'>)
        : 'distinct' extends C
        ? ([REQUIRED] extends [OfDB<'noopDB' | 'mariaDB' | 'postgreSql' | 'sqlite'>] ? unknown : NotOnThisDatabase<REQUIRED, 'a select distinct as the recursive part of a recursive select', 'MariaDB, PostgreSQL and SQLite'>)
        : unknown
    )
    : unknown
type RecursiveOnMessage<CLAUSES, COLUMNS, WHAT extends string> =
    First<RecursiveMessage<CLAUSES, WHAT>, 'aggregate' extends SelectColumnsKinds<COLUMNS> ? `${WHAT} repeats the columns of the select in the recursive part, where no database accepts an aggregate: use recursiveUnion(...) or recursiveUnionAll(...) with a recursive part of its own` : never>

// What follows recursiveUnion orders and pages the recursive query, not its first part
type RecursiveClauses<CLAUSES> = Exclude<CLAUSES, 'join open' | 'order by' | 'ordering siblings' | 'limit' | 'offset'> | 'recursive'

type RecursiveView<REQUIRED extends HasSource<any>, COLUMNS> = WithView<NRecursiveFrom<REQUIRED[typeof source]>, ColumnsForWithView<NRecursiveFrom<REQUIRED[typeof source]>, COLUMNS>>

type RecursiveUnionFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> =
    [REQUIRED] extends [OfDB<RECURSIVE_UNION_DBS>]
    ? <SELECT extends ICompoundableSelect<REQUIRED[typeof source], COLUMNS, RESULT>>(fn: (view: RecursiveView<REQUIRED, COLUMNS>) => SELECT & RecursivePartCheck<SELECT, REQUIRED>) => SelectExpression<FROM, REQUIRED, RecursiveClauses<CLAUSES>, RESULT, COLUMNS>
    : NotOnThisDatabase<REQUIRED, 'recursiveUnion', 'MariaDB, MySQL, PostgreSQL and SQLite', 'Oracle and SQL Server take only union all in a recursive query: use recursiveUnionAll(...)'>

type RecursiveUnionOnFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> =
    [REQUIRED] extends [OfDB<RECURSIVE_UNION_DBS>]
    ? (fn: (view: RecursiveView<REQUIRED, COLUMNS>) => IValueSource<NRecursiveFrom<REQUIRED[typeof source]> | ScopeOf<FROM, REQUIRED>, BooleanType, any>) => SelectExpression<FROM, REQUIRED, RecursiveClauses<CLAUSES>, RESULT, COLUMNS>
    : NotOnThisDatabase<REQUIRED, 'recursiveUnionOn', 'MariaDB, MySQL, PostgreSQL and SQLite', 'Oracle and SQL Server take only union all in a recursive query: use recursiveUnionAllOn(...)'>

type RecursiveUnionAllFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> =
    <SELECT extends ICompoundableSelect<REQUIRED[typeof source], COLUMNS, RESULT>>(fn: (view: RecursiveView<REQUIRED, COLUMNS>) => SELECT & RecursivePartCheck<SELECT, REQUIRED>) => SelectExpression<FROM, REQUIRED, RecursiveClauses<CLAUSES>, RESULT, COLUMNS>

type RecursiveUnionAllOnFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, CLAUSES extends SelectClause, RESULT, COLUMNS> =
    (fn: (view: RecursiveView<REQUIRED, COLUMNS>) => IValueSource<NRecursiveFrom<REQUIRED[typeof source]> | ScopeOf<FROM, REQUIRED>, BooleanType, any>) => SelectExpression<FROM, REQUIRED, RecursiveClauses<CLAUSES>, RESULT, COLUMNS>

// --- Using a select inside another query

// REQUIRED has the database of the select and the tables of the outer query it refers to
type ForUseInQueryAs<REQUIRED extends HasSource<any>, CLAUSES, COLUMNS> =
    [COLUMNS] extends [AnyValueSource]
    ? CompileError<'forUseInQueryAs needs a select of named columns: write select({ ... }) instead of selectOneColumn(...) or selectCountAll()'>
    : [REQUIRED] extends [OfDB<'sqlServer' | 'oracle' | 'mariaDB'>]
    ? (
        IsSubselect<REQUIRED> extends false
        ? <ALIAS extends string>(this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED[typeof source]>, as: ALIAS) => WithView<NWithFrom<REQUIRED[typeof source], ALIAS>, ColumnsForWithView<NWithFrom<REQUIRED[typeof source], ALIAS>, COLUMNS>>
        // SQL Server has no with inside a query, and in Oracle and MariaDB the with can't refer to the tables of the outer query
        : NotOnThisDatabase<REQUIRED, 'forUseInQueryAs of a select that refers to tables of the outer query', 'MySQL, PostgreSQL and SQLite'>
    ) : <ALIAS extends string>(this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED[typeof source]>, as: ALIAS) => WithView<NWithFrom<REQUIRED[typeof source], ALIAS>, ColumnsForWithView<NWithFrom<REQUIRED[typeof source], ALIAS>, COLUMNS>>

type ForUseAsInlineQueryValue<REQUIRED extends NSource, CLAUSES, COLUMNS> =
    COLUMNS extends AnyValueSource
    ? (
        'required result' extends CLAUSES
        ? () => RemapValueSourceType<REQUIRED, COLUMNS>
        : () => RemapValueSourceTypeWithOptionalType<REQUIRED, COLUMNS, 'optional'> 
    ) : CompileError<'forUseAsInlineQueryValue needs a select of one column: use selectOneColumn(...)'>

type ForUseAsInlineAggregatedArrayValue<REQUIRED extends HasSource<any>, CLAUSES, COLUMNS> =
    [REQUIRED] extends [OfDB<'sqlServer' | 'oracle' | 'mariaDB'>]
    ? (
        IsSubselect<REQUIRED> extends false
        ? ForUseAsInlineAggregatedArrayValueFn<REQUIRED[typeof source], CLAUSES, COLUMNS>
        : 'recursive' extends CLAUSES
        // SQL Server has no with inside a query, and in Oracle and MariaDB the with can't refer to the tables of the outer query
        ? NotOnThisDatabase<REQUIRED, 'forUseAsInlineAggregatedArrayValue of a recursive select that refers to tables of the outer query', 'MySQL, PostgreSQL and SQLite'>
        : REQUIRED extends OfDB<'sqlServer' | 'oracle'>
        ? ForUseAsInlineAggregatedArrayValueFn<REQUIRED[typeof source], CLAUSES, COLUMNS>
        // Only in MariaDB: the from of a query inside another can't refer to the tables of the outer query
        : 'compound' extends CLAUSES
        ? NotOnThisDatabase<REQUIRED, 'forUseAsInlineAggregatedArrayValue of a compound select that refers to tables of the outer query', 'MySQL, Oracle, PostgreSQL, SQLite and SQL Server'>
        : 'group by' extends CLAUSES
        ? NotOnThisDatabase<REQUIRED, 'forUseAsInlineAggregatedArrayValue of a select with group by that refers to tables of the outer query', 'MySQL, Oracle, PostgreSQL, SQLite and SQL Server'>
        : 'distinct' extends CLAUSES
        ? NotOnThisDatabase<REQUIRED, 'forUseAsInlineAggregatedArrayValue of a select distinct that refers to tables of the outer query', 'MySQL, Oracle, PostgreSQL, SQLite and SQL Server'>
        // Its aggregates go in a select of its own, like a group by, which can't refer to the tables of the outer query
        : 'aggregate' extends SelectColumnsKinds<COLUMNS>
        ? NotOnThisDatabase<REQUIRED, 'forUseAsInlineAggregatedArrayValue of a select of aggregates that refers to tables of the outer query', 'MySQL, Oracle, PostgreSQL, SQLite and SQL Server'>
        : ForUseAsInlineAggregatedArrayValueFn<REQUIRED[typeof source], CLAUSES, COLUMNS>
    ) : ForUseAsInlineAggregatedArrayValueFn<REQUIRED[typeof source], CLAUSES, COLUMNS>

type ForUseAsInlineAggregatedArrayValueFn<REQUIRED extends NSource, CLAUSES, COLUMNS> =
    COLUMNS extends TypedValueSource<any, any, any>
    ? (this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED>) => ValueSource<REQUIRED, AggregatedArrayType<Array<COLUMNS[typeof valueType]>>, 'required'>
    // When `projectingOptionalValuesAsNullable()` was called on the select, the runtime honours the flag for the
    // inline aggregated array too and emits each optional leaf present-as-null. Unlike
    // `connection.aggregateAsArray(...)` — whose runtime DROPS a whole element when a rule-1 gate / rule-2 left-join
    // leaf is null — the inline runtime is NON-DROPPING: it keeps the element and writes the null leaf present-as-null.
    // So it uses the plain `ResultObjectValuesProjectedAsNullable` (a rule-1/rule-2 element-top leaf → `T | null`),
    // mirroring the default branch's plain `ResultObjectValues`, NOT the `...ForAggregatedArray` variant (which types
    // those leaves non-null and is correct only for the dropping `aggregateAsArray` runtime).
    : 'nullable optionals' extends CLAUSES
    ? (this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED>) => ValueSource<REQUIRED, AggregatedArrayType<Array<{ [P in keyof ResultObjectValuesProjectedAsNullable<COLUMNS>]: ResultObjectValuesProjectedAsNullable<COLUMNS>[P] }>>, 'required'>
    : (this: GroupByCheck<COLUMNS, CLAUSES, REQUIRED>) => ValueSource<REQUIRED, AggregatedArrayType<Array<{ [P in keyof ResultObjectValues<COLUMNS>]: ResultObjectValues<COLUMNS>[P] }>>, 'required'>

/** The select a connection starts with selectFromNoTable */
export type SelectExpressionFromNoTable<DB extends NoTableOrViewRequired<any>> = SelectExpression<never, DB, never, undefined, undefined>
