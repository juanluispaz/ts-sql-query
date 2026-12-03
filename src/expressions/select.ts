import type { ForUseInLeftJoin, HasSource, IRawFragment, ITableOrView, NoTableOrViewRequiredOfSameDB, OfDB, OfSameDB } from '../utils/ITableOrView.js'
import type { WithView } from '../utils/tableOrViewUtils.js'
import type { resultType, compoundableColumns, valueType, from, using, source, selectColumnsType } from '../utils/symbols.js'
import type { NAnyNoTableOrViewRequired, NDbType, NNoTableOrViewRequiredFrom, NRecursiveFrom, NSource, NSourceAllowingAggregate, NWithFrom } from '../utils/sourceName.js'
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

export interface SelectCustomization</*in|out*/ FROM extends HasSource<any>, /*in|out*/ _REQUIRED extends HasSource<any>> {
    afterSelectKeyword?: IRawFragment<FROM[typeof source]>
    beforeColumns?: IRawFragment<FROM[typeof source]>
    customWindow?: IRawFragment<FROM[typeof source]>
    beforeOrderByItems?: IRawFragment<FROM[typeof source]>
    afterOrderByItems?: IRawFragment<FROM[typeof source]>
    beforeQuery?: IRawFragment<FROM[typeof source]>
    afterQuery?: IRawFragment<FROM[typeof source]>
    beforeWithQuery?: IRawFragment<FROM[typeof source]>
    afterWithQuery?: IRawFragment<FROM[typeof source]>
    queryExecutionName?: string
    queryExecutionMetadata?: any
}

export interface CompoundSelectCustomization</*in|out*/ FROM extends HasSource<any>, /*in|out*/ _REQUIRED extends HasSource<any>> {
    beforeQuery?: IRawFragment<FROM[typeof source]>
    afterQuery?: IRawFragment<FROM[typeof source]>
    beforeWithQuery?: IRawFragment<FROM[typeof source]>
    afterWithQuery?: IRawFragment<FROM[typeof source]>
    queryExecutionName?: string
    queryExecutionMetadata?: any
}

export interface NotSubselectUsing {
    [using]: HasSource<NAnyNoTableOrViewRequired>
}

export interface SelectExpressionBase</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>> {
    [from]: FROM
    [using]: REQUIRED
}

export interface ICompoundableSelect</*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT> extends IExecutableSelectQuery<REQUIRED[typeof source], ExecutableSelectColumns<COLUMNS>, RESULT> {
    // Written as a mapped type, not as the alias itself, so the arms are compared column by column: compared as two
    // instantiations of the alias, an arm with an extra column was taken as compatible
    [compoundableColumns]: (input: { [K in keyof ColumnsForCompound<any, COLUMNS>]: ColumnsForCompound<any, COLUMNS>[K] }) => { [K in keyof ColumnsForCompound<any, COLUMNS>]: ColumnsForCompound<any, COLUMNS>[K] }
    [using]: REQUIRED
}

type ExecutableSelectColumns<COLUMNS> = 
    COLUMNS extends AnyValueSource
    ? RemapIValueSourceType<any, COLUMNS>
    : {
        [P in keyof COLUMNS]: RemapIValueSourceType<any, COLUMNS[P]>
    }

/*
 * A select that has an aggregate among its columns and no group by must have every other column aggregated too (a
 * constant aside): a column of the select that refers to a table or view and is not an aggregate would need the
 * group by. The aggregate functions carry the aggregate source (NAggregate) and a constant carries only the
 * no-table-or-view-required one.
 */
type SelectColumnKind<SOURCE> =
    [Extract<SOURCE, `${string}/aggregate/`>] extends [never]
    ? ([Exclude<SOURCE, `${string}/noTableOrViewRequired/`>] extends [never] ? never : 'notAggregated')
    : 'aggregate'
type SelectColumnsKinds<COLUMNS> =
    0 extends (1 & COLUMNS) ? never // a column typed any can't be told apart
    : COLUMNS extends HasSource<infer SOURCE> ? SelectColumnKind<SOURCE>
    : COLUMNS extends object ? { [K in keyof COLUMNS]-?: SelectColumnsKinds<Exclude<COLUMNS[K], undefined>> }[keyof COLUMNS]
    : never
type MissingGroupBy<COLUMNS, FEATURES> =
    'groupBy' extends FEATURES ? false
    : 'aggregate' extends SelectColumnsKinds<COLUMNS> ? ('notAggregated' extends SelectColumnsKinds<COLUMNS> ? true : false)
    : false
export interface SelectWithAnAggregateNeedsTheGroupBy {
    'The select has an aggregate and other columns that are not aggregated: group them with groupByNonAggregatedColumns() or groupBy(...)': never
}
type GroupByCheck<COLUMNS, FEATURES> = MissingGroupBy<COLUMNS, FEATURES> extends true ? SelectWithAnAggregateNeedsTheGroupBy : unknown

export interface ExecutableSelect</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES = any> extends SelectExpressionBase<FROM, REQUIRED> {
    [selectColumnsType]: COLUMNS
    [resultType]: RESULT
    /*
     * Results of execute methods returns an anonymous type with a exact copy of the result
     * to allow see easily the type when you over (with the mouse) the variable with the
     * result
     *
     * Please, don't remove it or put in a type declaration
     */
    executeSelectNoneOrOne(this: NotSubselectUsing & GroupByCheck<COLUMNS, FEATURES>): Promise<( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] }) | null>
    executeSelectOne(this: NotSubselectUsing & GroupByCheck<COLUMNS, FEATURES>): Promise<( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })>
    executeSelectMany(this: NotSubselectUsing & GroupByCheck<COLUMNS, FEATURES>): Promise<( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[]>

    executeSelectPage(this: NotSubselectUsing & GroupByCheck<COLUMNS, FEATURES>): Promise<{ data: ( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[], count: number }>
    executeSelectPage<EXTRAS extends {}>(this: NotSubselectUsing & GroupByCheck<COLUMNS, FEATURES>, extras: EXTRAS & { data?: ( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[], count?: number }): Promise<{ [Q in keyof SelectPageWithExtras<COLUMNS, RESULT, EXTRAS>]: SelectPageWithExtras<COLUMNS, RESULT, EXTRAS>[Q] }>

    query(): string
    params(): any[]
}

export interface WithableExecutableSelect</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends ExecutableSelect<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>, ICompoundableSelect<REQUIRED, COLUMNS, RESULT> {
    forUseInQueryAs: ForUseInQueryAs<FROM, REQUIRED, COLUMNS, FEATURES>
    forUseAsInlineQueryValue: ForUseAsInlineQueryValue<FROM, REQUIRED, COLUMNS, FEATURES>
    forUseAsInlineAggregatedArrayValue: ForUseAsInlineAggregatedArrayValue<FROM, REQUIRED, COLUMNS, FEATURES>
}

export interface WithableExecutableSelectWithoutWhere</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends ExecutableSelect<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>, ICompoundableSelect<REQUIRED, COLUMNS, RESULT> {
    forUseInQueryAs: ForUseInQueryAs<FROM, REQUIRED, COLUMNS, FEATURES>
    forUseAsInlineQueryValue: ForUseAsInlineQueryValue<FROM, REQUIRED, COLUMNS, FEATURES>
    forUseAsInlineAggregatedArrayValue: ForUseAsInlineAggregatedArrayValue<FROM, REQUIRED, COLUMNS, FEATURES>
}

export interface CompoundedCustomizableExecutableSelect</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends WithableExecutableSelect<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    customizeQuery(customization: CompoundSelectCustomization<FROM, REQUIRED>): WithableExecutableSelect<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface CompoundedOffsetExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundedCustomizableExecutableSelect<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    offset(offset: number): CompoundedCustomizableExecutableSelect<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    offsetIfValue(offset: number | null | undefined): CompoundedCustomizableExecutableSelect<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface CompoundedLimitExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundedCustomizableExecutableSelect<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    limit(limit: number): CompoundedOffsetExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    limitIfValue(limit: number | null | undefined): CompoundedOffsetExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface CompoundedOrderByExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundedLimitExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    orderBy(column: RequiredColumnNames<COLUMNS>, mode?: OrderByMode): CompoundedOrderedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderBy(column: ValueSourceOf<NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>>, mode?: OrderByMode): CompoundedOrderedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderBy(column: IRawFragment<NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>>, mode?: OrderByMode): CompoundedOrderedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderByFromString(orderBy: string): CompoundedOrderedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderByFromStringIfValue(orderBy: string | null | undefined): CompoundedOrderedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

// No orderingSiblingsOnly here: Oracle allows ORDER SIBLINGS BY only in the hierarchical query itself, not in a
// compound query that contains it (ORA-30929)
export interface CompoundedOrderedExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundedOrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
}

export interface CompoundableExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends WithableExecutableSelect<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    union<SELECT extends ICompoundableSelect<REQUIRED, COLUMNS, RESULT>>(select: SELECT): CompoundedExecutableSelectExpressionProjectableAsNullable<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    unionAll<SELECT extends ICompoundableSelect<REQUIRED, COLUMNS, RESULT>>(select: SELECT): CompoundedExecutableSelectExpressionProjectableAsNullable<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    intersect: CompoundFunction<'noopDB' | 'mariaDB' | 'mySql' | 'postgreSql' | 'sqlite' | 'sqlServer' | 'oracle', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    intersectAll: CompoundAllFunction<'intersectAll', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    except: CompoundFunction<'noopDB' | 'mariaDB' | 'mySql' | 'postgreSql' | 'sqlite' | 'sqlServer' | 'oracle', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    exceptAll: CompoundAllFunction<'exceptAll', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    minus: CompoundFunction<'noopDB' | 'mariaDB' | 'mySql' | 'postgreSql' | 'sqlite' | 'sqlServer' | 'oracle', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    minusAll: CompoundAllFunction<'minusAll', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>

    recursiveUnion: RecursiveUnionFn<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    recursiveUnionAll: RecursiveUnionAllFn<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    recursiveUnionOn: RecursiveUnionOnFn<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    recursiveUnionAllOn: RecursiveUnionAllOnFn<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface CompoundableExecutableSelectExpressionWithoutWhere</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends WithableExecutableSelectWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    union<SELECT extends ICompoundableSelect<REQUIRED, COLUMNS, RESULT>>(select: SELECT): CompoundedExecutableSelectExpressionProjectableAsNullable<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    unionAll<SELECT extends ICompoundableSelect<REQUIRED, COLUMNS, RESULT>>(select: SELECT): CompoundedExecutableSelectExpressionProjectableAsNullable<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    intersect: CompoundFunction<'noopDB' | 'mariaDB' | 'mySql' | 'postgreSql' | 'sqlite' | 'sqlServer' | 'oracle', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    intersectAll: CompoundAllFunction<'intersectAll', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    except: CompoundFunction<'noopDB' | 'mariaDB' | 'mySql' | 'postgreSql' | 'sqlite' | 'sqlServer' | 'oracle', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    exceptAll: CompoundAllFunction<'exceptAll', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    minus: CompoundFunction<'noopDB' | 'mariaDB' | 'mySql' | 'postgreSql' | 'sqlite' | 'sqlServer' | 'oracle', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    minusAll: CompoundAllFunction<'minusAll', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>

    recursiveUnion: RecursiveUnionFn<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    recursiveUnionAll: RecursiveUnionAllFn<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    recursiveUnionOn: RecursiveUnionOnFn<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    recursiveUnionAllOn: RecursiveUnionAllOnFn<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface WhereableCompoundableExecutableSelectExpressionWithoutWhere</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundableExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    dynamicWhere(): DynamicWhereLastCompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    where(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereLastCompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface DynamicWhereLastCompoundableCustomizableExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends WithableExecutableSelect<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    and(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereLastCompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    or(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereLastCompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface CompoundableCustomizableExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    customizeQuery(customization: SelectCustomization<FROM, REQUIRED>): CompoundableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface CompoundableCustomizableExecutableSelectExpressionWitoutWhere</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundableExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    customizeQuery(customization: SelectCustomization<FROM, REQUIRED>): WhereableCompoundableExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface OffsetExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    offset(offset: number): CompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    offsetIfValue(offset: number | null | undefined): CompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}
export interface LimitExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    limit(limit: number): OffsetExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    limitIfValue(limit: number | null | undefined): OffsetExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface OrderByExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends LimitExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    orderBy(column: RequiredColumnNames<COLUMNS>, mode?: OrderByMode): OrderedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderBy(column: OrderByRecursiveAwareValueSource<FROM, REQUIRED, FEATURES>, mode?: OrderByMode): OrderedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderBy(column: OrderByRecursiveAwareRawFragment<FROM, REQUIRED, FEATURES>, mode?: OrderByMode): OrderedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderByFromString(orderBy: string): OrderedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderByFromStringIfValue(orderBy: string | null | undefined): OrderedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface OrderByExecutableSelectExpressionProjectableAsNullable</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends OrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    projectingOptionalValuesAsNullable(): OrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, ResultObjectValuesProjectedAsNullable<COLUMNS>, FEATURES | 'projectingOptionalValuesAsNullable'>
}

export interface OrderedExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends OrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    orderingSiblingsOnly: OrderingSiblingsOnlyFnType<REQUIRED, FEATURES, LimitExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>>
}

export interface CompoundedExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundedOrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    union<SELECT extends ICompoundableSelect<REQUIRED, COLUMNS, RESULT>>(select: SELECT): CompoundedExecutableSelectExpressionProjectableAsNullable<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    unionAll<SELECT extends ICompoundableSelect<REQUIRED, COLUMNS, RESULT>>(select: SELECT): CompoundedExecutableSelectExpressionProjectableAsNullable<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    intersect: CompoundFunction<'noopDB' | 'mariaDB' | 'mySql' | 'postgreSql' | 'sqlite' | 'sqlServer' | 'oracle', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    intersectAll: CompoundAllFunction<'intersectAll', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    except: CompoundFunction<'noopDB' | 'mariaDB' | 'mySql' | 'postgreSql' | 'sqlite' | 'sqlServer' | 'oracle', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    exceptAll: CompoundAllFunction<'exceptAll', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    minus: CompoundFunction<'noopDB' | 'mariaDB' | 'mySql' | 'postgreSql' | 'sqlite' | 'sqlServer' | 'oracle', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
    minusAll: CompoundAllFunction<'minusAll', FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'compound'>
}

export interface CompoundedExecutableSelectExpressionProjectableAsNullable</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    projectingOptionalValuesAsNullable(): CompoundedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, ResultObjectValuesProjectedAsNullable<COLUMNS>, FEATURES | 'projectingOptionalValuesAsNullable'>
}

export interface OrderableExecutableSelectExpressionWithoutWhere</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundableCustomizableExecutableSelectExpressionWitoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    orderBy(column: RequiredColumnNames<COLUMNS>, mode?: OrderByMode): OrderedExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderBy(column: ValueSourceOf<NSourceAllowingAggregate<FROM[typeof source]>>, mode?: OrderByMode): OrderedExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderBy(column: IRawFragment<FROM[typeof source]>, mode?: OrderByMode): OrderedExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderByFromString(orderBy: string): OrderedExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderByFromStringIfValue(orderBy: string | null | undefined): OrderedExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>

    limit(limit: number): OffsetExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    limitIfValue(limit: number | null | undefined): OffsetExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface LimitExecutableSelectExpressionWithoutWhere</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundableCustomizableExecutableSelectExpressionWitoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    dynamicWhere(): DynamicWhereLimitExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    where(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereLimitExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    
    limit(limit: number): OffsetExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    limitIfValue(limit: number | null | undefined): OffsetExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface OrderByExecutableSelectExpressionWithoutWhere</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends LimitExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    orderBy(column: RequiredColumnNames<COLUMNS>, mode?: OrderByMode): OrderedExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderBy(column: ValueSourceOf<NSourceAllowingAggregate<FROM[typeof source]>>, mode?: OrderByMode): OrderedExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderBy(column: IRawFragment<FROM[typeof source]>, mode?: OrderByMode): OrderedExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderByFromString(orderBy: string): OrderedExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    orderByFromStringIfValue(orderBy: string | null | undefined): OrderedExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface OrderedExecutableSelectExpressionWithoutWhere</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends OrderByExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    orderingSiblingsOnly: OrderingSiblingsOnlyFnType<REQUIRED, FEATURES, LimitExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>>
}

export interface OffsetExecutableSelectExpressionWithoutWhere</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundableCustomizableExecutableSelectExpressionWitoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    offset(offset: number): CompoundableCustomizableExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    offsetIfValue(offset: number | null | undefined): CompoundableCustomizableExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>

    dynamicWhere(): DynamicWhereCompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    where(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereCompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface CompoundableCustomizableExpressionWithoutWhere</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundableCustomizableExecutableSelectExpressionWitoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    dynamicWhere(): DynamicWhereCompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    where(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereCompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface DynamicWhereLimitExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    and(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereLimitExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    or(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereLimitExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>

    limit(limit: number): OffsetExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    limitIfValue(limit: number | null | undefined): OffsetExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface DynamicWhereCompoundableCustomizableExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends CompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    and(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereCompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    or(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereCompoundableCustomizableExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface RecursivelyConnectedExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends OrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    groupBy(...columns: NonAggregatedColumnNames<COLUMNS>[]): GroupByOrderByHavingExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'groupBy'>
    groupBy(...columns: ValueSourceOf<FROM[typeof source]>[]): GroupByOrderByHavingExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'groupBy'>
    groupByNonAggregatedColumns(): GroupByOrderByHavingExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'groupBy'>
}

export interface GroupByOrderByExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends RecursivelyConnectedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    startWith: StartWithFnType<FROM, REQUIRED, RecursivelyConnectedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'connectBy'>>
    connectBy: ConnectByFnType<'connectBy', FROM, REQUIRED, RecursivelyConnectedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'connectBy'>>
    connectByNoCycle: ConnectByFnType<'connectByNoCycle', FROM, REQUIRED, RecursivelyConnectedExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'connectBy'>>
}

export interface GroupByOrderByExecutableSelectExpressionProjectableAsNullable</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends GroupByOrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    projectingOptionalValuesAsNullable(): GroupByOrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, ResultObjectValuesProjectedAsNullable<COLUMNS>, FEATURES | 'projectingOptionalValuesAsNullable'>
}

export interface GroupByOrderByHavingExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends OrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    groupBy(...columns: NonAggregatedColumnNames<COLUMNS>[]): GroupByOrderByHavingExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'groupBy'>
    groupBy(...columns: ValueSourceOf<FROM[typeof source]>[]): GroupByOrderByHavingExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'groupBy'>
    groupByNonAggregatedColumns(): GroupByOrderByHavingExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'groupBy'>

    dynamicHaving(): DynamicHavingExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    having(condition: ILogicalValueSource<NSourceAllowingAggregate<FROM[typeof source]>, any>): DynamicHavingExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    having(condition: (columns: COLUMNS) => ILogicalValueSource<NSourceAllowingAggregate<FROM[typeof source]>, any>): DynamicHavingExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface DynamicHavingExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends OrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    and(condition: ILogicalValueSource<NSourceAllowingAggregate<FROM[typeof source]>, any>): DynamicHavingExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    or(condition: ILogicalValueSource<NSourceAllowingAggregate<FROM[typeof source]>, any>): DynamicHavingExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface GroupByOrderHavingByExpressionWithoutSelect</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ FEATURES> extends SelectExpressionBase<FROM, REQUIRED> {
    groupBy(...columns: ValueSourceOf<FROM[typeof source]>[]): GroupByOrderHavingByExpressionWithoutSelect<FROM, REQUIRED, FEATURES | 'groupBy'>

    dynamicHaving(): DynamicHavingExpressionWithoutSelect<FROM, REQUIRED, FEATURES>
    having(condition: ILogicalValueSource<NSourceAllowingAggregate<FROM[typeof source]>, any>): DynamicHavingExpressionWithoutSelect<FROM, REQUIRED, FEATURES>

    dynamicWhere(): DynamicWhereSelectExpressionWithoutSelect<FROM, REQUIRED, FEATURES>
    where(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereSelectExpressionWithoutSelect<FROM, REQUIRED, FEATURES>

    select<COLUMNS extends SelectColumns<NSourceAllowingAggregate<FROM[typeof source]>>>(columns: COLUMNS): WhereableExecutableSelectExpressionWithGroupByProjectableAsNullable<FROM, REQUIRED, COLUMNS, ResultObjectValues<COLUMNS>, FEATURES>
    selectOneColumn<COLUMN extends ValueSourceOf<NSourceAllowingAggregate<FROM[typeof source]>>>(column: COLUMN): WhereableExecutableSelectExpressionWithGroupBy<FROM, REQUIRED, COLUMN, ValueSourceValueTypeForResult<COLUMN>, FEATURES>
    selectCountAll(): WhereableExecutableSelectExpressionWithGroupBy<FROM, REQUIRED, ValueSource<NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>, IntType, 'required'>, number, FEATURES | 'requiredResult'>
}

export interface DynamicHavingExpressionWithoutSelect</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ FEATURES> extends SelectExpressionBase<FROM, REQUIRED> {
    and(condition: ILogicalValueSource<NSourceAllowingAggregate<FROM[typeof source]>, any>): DynamicHavingExpressionWithoutSelect<FROM, REQUIRED, FEATURES>
    or(condition: ILogicalValueSource<NSourceAllowingAggregate<FROM[typeof source]>, any>): DynamicHavingExpressionWithoutSelect<FROM, REQUIRED, FEATURES>

    dynamicWhere(): DynamicWhereSelectExpressionWithoutSelect<FROM, REQUIRED, FEATURES>
    where(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereSelectExpressionWithoutSelect<FROM, REQUIRED, FEATURES>

    select<COLUMNS extends SelectColumns<NSourceAllowingAggregate<FROM[typeof source]>>>(columns: COLUMNS): WhereableExecutableSelectExpressionWithGroupByProjectableAsNullable<FROM, REQUIRED, COLUMNS, ResultObjectValues<COLUMNS>, FEATURES>
    selectOneColumn<COLUMN extends ValueSourceOf<NSourceAllowingAggregate<FROM[typeof source]>>>(column: COLUMN): WhereableExecutableSelectExpressionWithGroupBy<FROM, REQUIRED, COLUMN, ValueSourceValueTypeForResult<COLUMN>, FEATURES>
    selectCountAll(): WhereableExecutableSelectExpressionWithGroupBy<FROM, REQUIRED, ValueSource<NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>, IntType, 'required'>, number, FEATURES | 'requiredResult'>
}

export interface DynamicWhereSelectExpressionWithoutSelect</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ FEATURES> extends SelectExpressionBase<FROM, REQUIRED> {
    and(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereSelectExpressionWithoutSelect<FROM, REQUIRED, FEATURES>
    or(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereSelectExpressionWithoutSelect<FROM, REQUIRED, FEATURES>

    select<COLUMNS extends SelectColumns<NSourceAllowingAggregate<FROM[typeof source]>>>(columns: COLUMNS): OrderByExecutableSelectExpressionProjectableAsNullable<FROM, REQUIRED, COLUMNS, ResultObjectValues<COLUMNS>, FEATURES>
    selectOneColumn<COLUMN extends ValueSourceOf<NSourceAllowingAggregate<FROM[typeof source]>>>(column: COLUMN): OrderByExecutableSelectExpression<FROM, REQUIRED, COLUMN, ValueSourceValueTypeForResult<COLUMN>, FEATURES>
    selectCountAll(): OrderByExecutableSelectExpression<FROM, REQUIRED, ValueSource<NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>, IntType, 'required'>, number, FEATURES| 'requiredResult'>
}

export interface RecursivelyConnectedExpressionWithoutSelect</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ FEATURES> extends SelectExpressionBase<FROM, REQUIRED> {
    groupBy(...columns: ValueSourceOf<FROM[typeof source]>[]): GroupByOrderHavingByExpressionWithoutSelect<FROM, REQUIRED, FEATURES | 'groupBy'>

    select<COLUMNS extends SelectColumns<NSourceAllowingAggregate<FROM[typeof source]>>>(columns: COLUMNS): GroupByOrderByExecutableSelectExpressionProjectableAsNullable<FROM, REQUIRED, COLUMNS, ResultObjectValues<COLUMNS>, FEATURES>
    selectOneColumn<COLUMN extends ValueSourceOf<NSourceAllowingAggregate<FROM[typeof source]>>>(column: COLUMN): GroupByOrderByExecutableSelectExpression<FROM, REQUIRED, COLUMN, ValueSourceValueTypeForResult<COLUMN>, FEATURES>
    selectCountAll(): GroupByOrderByExecutableSelectExpression<FROM, REQUIRED, ValueSource<NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>, IntType, 'required'>, number, FEATURES | 'requiredResult'>
}

export interface DynamicWhereExpressionWithoutSelect</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ FEATURES> extends RecursivelyConnectedExpressionWithoutSelect<FROM, REQUIRED, FEATURES> {
    and(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereExpressionWithoutSelect<FROM, REQUIRED, FEATURES>
    or(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereExpressionWithoutSelect<FROM, REQUIRED, FEATURES>

    startWith: StartWithFnType<FROM, REQUIRED, RecursivelyConnectedExpressionWithoutSelect<FROM, REQUIRED, FEATURES | 'connectBy'>>
    connectBy: ConnectByFnType<'connectBy', FROM, REQUIRED, RecursivelyConnectedExpressionWithoutSelect<FROM, REQUIRED, FEATURES | 'connectBy'>>
    connectByNoCycle: ConnectByFnType<'connectByNoCycle', FROM, REQUIRED, RecursivelyConnectedExpressionWithoutSelect<FROM, REQUIRED, FEATURES | 'connectBy'>>
}

export interface DynamicWhereExecutableSelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends GroupByOrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    and(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    or(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface WhereableExecutableSelectExpressionWithGroupBy</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends OrderableExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    dynamicWhere(): DynamicWhereExecutableSelectExpressionWithGroupBy<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    where(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereExecutableSelectExpressionWithGroupBy<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface WhereableExecutableSelectExpressionWithGroupByProjectableAsNullable</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends WhereableExecutableSelectExpressionWithGroupBy<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    projectingOptionalValuesAsNullable(): WhereableExecutableSelectExpressionWithGroupBy<FROM, REQUIRED, COLUMNS, ResultObjectValuesProjectedAsNullable<COLUMNS>, FEATURES | 'projectingOptionalValuesAsNullable'>
}

export interface DynamicWhereExecutableSelectExpressionWithGroupBy</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends OrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    and(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereExecutableSelectExpressionWithGroupBy<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    or(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereExecutableSelectExpressionWithGroupBy<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface GroupByOrderByHavingExecutableSelectExpressionWithoutWhere</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends WhereableExecutableSelectExpressionWithGroupBy<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    groupBy(...columns: NonAggregatedColumnNames<COLUMNS>[]): GroupByOrderByHavingExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'groupBy'>
    groupBy(...columns: ValueSourceOf<FROM[typeof source]>[]): GroupByOrderByHavingExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'groupBy'>
    groupByNonAggregatedColumns(): GroupByOrderByHavingExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'groupBy'>

    dynamicHaving(): DynamicHavingExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    having(condition: ILogicalValueSource<NSourceAllowingAggregate<FROM[typeof source]>, any>): DynamicHavingExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    having(condition: (columns: COLUMNS) => ILogicalValueSource<NSourceAllowingAggregate<FROM[typeof source]>, any>): DynamicHavingExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface DynamicHavingExecutableSelectExpressionWithoutWhere</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends WhereableExecutableSelectExpressionWithGroupBy<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    and(condition: ILogicalValueSource<NSourceAllowingAggregate<FROM[typeof source]>, any>): DynamicHavingExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    or(condition: ILogicalValueSource<NSourceAllowingAggregate<FROM[typeof source]>, any>): DynamicHavingExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface RecursivelyConnectedExecutableSelectExpressionWithoutWhere</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends OrderableExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    groupBy(...columns: NonAggregatedColumnNames<COLUMNS>[]): GroupByOrderByHavingExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'groupBy'>
    groupBy(...columns: ValueSourceOf<FROM[typeof source]>[]): GroupByOrderByHavingExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'groupBy'>
    groupByNonAggregatedColumns(): GroupByOrderByHavingExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'groupBy'>
    
    dynamicWhere(): DynamicWhereExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    where(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
}

export interface ExecutableSelectExpressionWithoutWhere</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends RecursivelyConnectedExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    startWith: StartWithFnType<FROM, REQUIRED, RecursivelyConnectedExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'connectBy'>>
    connectBy: ConnectByFnType<'connectBy', FROM, REQUIRED, RecursivelyConnectedExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'connectBy'>>
    connectByNoCycle: ConnectByFnType<'connectByNoCycle', FROM, REQUIRED, RecursivelyConnectedExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'connectBy'>>
}

export interface ExecutableSelectExpressionWithoutWhereProjectableAsNullable</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ COLUMNS, /*in|out*/ RESULT, /*in|out*/ FEATURES> extends ExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, RESULT, FEATURES> {
    projectingOptionalValuesAsNullable(): ExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMNS, ResultObjectValuesProjectedAsNullable<COLUMNS>, FEATURES | 'projectingOptionalValuesAsNullable'>
}

export interface RecursivelyConnectedSelectWhereExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ FEATURES> extends SelectExpressionBase<FROM, REQUIRED> {
    select<COLUMNS extends SelectColumns<NSourceAllowingAggregate<FROM[typeof source]>>>(columns: COLUMNS): ExecutableSelectExpressionWithoutWhereProjectableAsNullable<FROM, REQUIRED, COLUMNS, ResultObjectValues<COLUMNS>, FEATURES>
    selectOneColumn<COLUMN extends ValueSourceOf<NSourceAllowingAggregate<FROM[typeof source]>>>(column: COLUMN): ExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, COLUMN, ValueSourceValueTypeForResult<COLUMN>, FEATURES>
    selectCountAll(): ExecutableSelectExpressionWithoutWhere<FROM, REQUIRED, ValueSource<NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>, IntType, 'required'>, number, FEATURES| 'requiredResult'>
    dynamicWhere(): DynamicWhereExpressionWithoutSelect<FROM, REQUIRED, FEATURES>
    where(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicWhereExpressionWithoutSelect<FROM, REQUIRED, FEATURES>
    groupBy(...columns: ValueSourceOf<FROM[typeof source]>[]): GroupByOrderHavingByExpressionWithoutSelect<FROM, REQUIRED, FEATURES | 'groupBy'>
}

export interface SelectWhereExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ FEATURES> extends RecursivelyConnectedSelectWhereExpression<FROM, REQUIRED, FEATURES> {
    startWith: StartWithFnType<FROM, REQUIRED, RecursivelyConnectedSelectWhereExpression<FROM, REQUIRED, FEATURES | 'connectBy'>>
    connectBy: ConnectByFnType<'connectBy', FROM, REQUIRED, RecursivelyConnectedSelectWhereExpression<FROM, REQUIRED, FEATURES | 'connectBy'>>
    connectByNoCycle: ConnectByFnType<'connectByNoCycle', FROM, REQUIRED, RecursivelyConnectedSelectWhereExpression<FROM, REQUIRED, FEATURES | 'connectBy'>>
}

export interface SelectWhereJoinExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ FEATURES> extends SelectWhereExpression<FROM, REQUIRED, FEATURES> {
    join<T2 extends ITableOrView<any>>(table: T2 & OfSameDB<REQUIRED>): OnExpression<FROM | T2, REQUIRED, FEATURES>
    innerJoin<T2 extends ITableOrView<any>>(table: T2 & OfSameDB<REQUIRED>): OnExpression<FROM | T2, REQUIRED, FEATURES>
    leftJoin<T2 extends ForUseInLeftJoin<any>>(source: T2 & OfSameDB<REQUIRED>): OnExpression<FROM | T2, REQUIRED, FEATURES>
    leftOuterJoin<T2 extends ForUseInLeftJoin<any>>(source: T2 & OfSameDB<REQUIRED>): OnExpression<FROM | T2, REQUIRED, FEATURES>
    optionalJoin<T2 extends ITableOrView<any>>(table: T2 & OfSameDB<REQUIRED>): OnExpression<FROM | T2, REQUIRED, FEATURES>
    optionalInnerJoin<T2 extends ITableOrView<any>>(table: T2 & OfSameDB<REQUIRED>): OnExpression<FROM | T2, REQUIRED, FEATURES>
    optionalLeftJoin<T2 extends ForUseInLeftJoin<any>>(source: T2 & OfSameDB<REQUIRED>): OnExpression<FROM | T2, REQUIRED, FEATURES>
    optionalLeftOuterJoin<T2 extends ForUseInLeftJoin<any>>(source: T2 & OfSameDB<REQUIRED>): OnExpression<FROM | T2, REQUIRED, FEATURES>
}

export interface DynamicOnExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ FEATURES> extends SelectWhereJoinExpression<FROM, REQUIRED, FEATURES> {
    and(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicOnExpression<FROM, REQUIRED, FEATURES>
    or(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicOnExpression<FROM, REQUIRED, FEATURES>
}

export interface OnExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ FEATURES> extends SelectWhereJoinExpression<FROM, REQUIRED, FEATURES> {
    dynamicOn(): DynamicOnExpression<FROM, REQUIRED, FEATURES>
    on(condition: ILogicalValueSource<FROM[typeof source], any>): DynamicOnExpression<FROM, REQUIRED, FEATURES>
}

export interface SelectExpressionWithoutJoin</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ FEATURES> extends SelectWhereExpression<FROM, REQUIRED, FEATURES> {
    from<T2 extends ITableOrView<any>>(table: T2 & OfSameDB<REQUIRED>): SelectExpressionWithoutJoin<FROM | T2, REQUIRED, FEATURES>
}

export interface SelectExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ FEATURES> extends SelectWhereJoinExpression<FROM, REQUIRED, FEATURES> {
    from<T2 extends ITableOrView<any>>(table: T2 & OfSameDB<REQUIRED>): SelectExpressionWithoutJoin<FROM | T2, REQUIRED, FEATURES>
}

export interface SelectExpressionSubquery</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ FEATURES> extends SelectExpressionBase<FROM, REQUIRED> {
    from<T extends ITableOrView<any>>(table: T & OfSameDB<REQUIRED>): SelectExpression<FROM | T, REQUIRED, FEATURES>
}

export interface SelectExpressionFromNoTable</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ FEATURES> extends SelectWhereExpression<FROM, REQUIRED, FEATURES> {
}

export type SelectColumns<SOURCE extends NSource> = DataToProject<SOURCE>

type SelectPageWithExtras<COLUMNS, RESULT, EXTRAS> = { data: ( COLUMNS extends AnyValueSource ? RESULT : { [P in keyof RESULT]: RESULT[P] })[], count: number } & Omit<EXTRAS, 'data' | 'count'>

type ForUseInQueryAs<_FROM extends HasSource<any>, REQUIRED extends HasSource<any>, COLUMNS, FEATURES> =
    unknown extends REQUIRED ? <ALIAS extends string>(this: GroupByCheck<COLUMNS, FEATURES>, as: ALIAS) => WithView<NWithFrom<REQUIRED[typeof source], ALIAS>, ColumnsForWithView<NWithFrom<REQUIRED[typeof source], ALIAS>, COLUMNS>> // this is the case when the arguments are of type any
    : [COLUMNS] extends [undefined]
    ? CompileError<'forUseInQueryAs needs a select with columns'>
    : [COLUMNS] extends [AnyValueSource]
    ? CompileError<'forUseInQueryAs needs a select of named columns: write select({ ... }) instead of selectOneColumn(...) or selectCountAll()'>
    : [REQUIRED] extends [OfDB<'sqlServer' | 'oracle' | 'mariaDB'>]
    ? (
        [REQUIRED] extends [NoTableOrViewRequiredOfSameDB<REQUIRED>]
        ? <ALIAS extends string>(this: GroupByCheck<COLUMNS, FEATURES>, as: ALIAS) => WithView<NWithFrom<REQUIRED[typeof source], ALIAS>, ColumnsForWithView<NWithFrom<REQUIRED[typeof source], ALIAS>, COLUMNS>>
        // SQL Server has no with inside a query, and in Oracle and MariaDB the with can't refer to the tables of the outer query
        : NotOnThisDatabase<REQUIRED, 'forUseInQueryAs of a select that refers to tables of the outer query', 'MySQL, PostgreSQL and SQLite'>
    ) : <ALIAS extends string>(this: GroupByCheck<COLUMNS, FEATURES>, as: ALIAS) => WithView<NWithFrom<REQUIRED[typeof source], ALIAS>, ColumnsForWithView<NWithFrom<REQUIRED[typeof source], ALIAS>, COLUMNS>>

type ForUseAsInlineQueryValue<_FROM extends HasSource<any>, REQUIRED extends HasSource<any>, COLUMNS, FEATURES> =
    COLUMNS extends AnyValueSource
    ? (
        'requiredResult' extends FEATURES
        ? () => RemapValueSourceType<REQUIRED[typeof source], COLUMNS>
        : () => RemapValueSourceTypeWithOptionalType<REQUIRED[typeof source], COLUMNS, 'optional'> 
    ) : CompileError<'forUseAsInlineQueryValue needs a select of one column: use selectOneColumn(...)'>

type ForUseAsInlineAggregatedArrayValue<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, COLUMNS, FEATURES> =
    [REQUIRED] extends [OfDB<'sqlServer' | 'oracle' | 'mariaDB'>]
    ? (
        [REQUIRED] extends [NoTableOrViewRequiredOfSameDB<REQUIRED>]
        ? ForUseAsInlineAggregatedArrayValueFn<FROM, REQUIRED, COLUMNS, FEATURES>
        : 'recursive' extends FEATURES
        // SQL Server has no with inside a query, and in Oracle and MariaDB the with can't refer to the tables of the outer query
        ? NotOnThisDatabase<REQUIRED, 'forUseAsInlineAggregatedArrayValue of a recursive select that refers to tables of the outer query', 'MySQL, PostgreSQL and SQLite'>
        : REQUIRED extends OfDB<'sqlServer' | 'oracle'>
        ? ForUseAsInlineAggregatedArrayValueFn<FROM, REQUIRED, COLUMNS, FEATURES>
        // Only in MariaDB: the from of a query inside another can't refer to the tables of the outer query
        : 'compound' extends FEATURES
        ? NotOnThisDatabase<REQUIRED, 'forUseAsInlineAggregatedArrayValue of a compound select that refers to tables of the outer query', 'MySQL, Oracle, PostgreSQL, SQLite and SQL Server'>
        : 'groupBy' extends FEATURES
        ? NotOnThisDatabase<REQUIRED, 'forUseAsInlineAggregatedArrayValue of a select with group by that refers to tables of the outer query', 'MySQL, Oracle, PostgreSQL, SQLite and SQL Server'>
        : 'distinct' extends FEATURES
        ? NotOnThisDatabase<REQUIRED, 'forUseAsInlineAggregatedArrayValue of a select distinct that refers to tables of the outer query', 'MySQL, Oracle, PostgreSQL, SQLite and SQL Server'>
        : ForUseAsInlineAggregatedArrayValueFn<FROM, REQUIRED, COLUMNS, FEATURES>
    ) : ForUseAsInlineAggregatedArrayValueFn<FROM, REQUIRED, COLUMNS, FEATURES>

type ForUseAsInlineAggregatedArrayValueFn<_FROM extends HasSource<any>, REQUIRED extends HasSource<any>, COLUMNS, FEATURES> =
    COLUMNS extends TypedValueSource<any, any, any>
    ? (this: GroupByCheck<COLUMNS, FEATURES>) => ValueSource<REQUIRED[typeof source], AggregatedArrayType<Array<COLUMNS[typeof valueType]>>, 'required'>
    // When `projectingOptionalValuesAsNullable()` was called on the select, the runtime honours the flag
    // for the inline aggregated array too (SelectQueryBuilder.forUseAsInlineAggregatedArrayValue) and emits
    // each optional leaf present-as-null. Unlike `connection.aggregateAsArray(...)` — whose runtime DROPS a
    // whole element when a rule-1 gate / rule-2 left-join leaf is null — the inline runtime is NON-DROPPING
    // (`__transformRootObject`, AbstractQueryBuilder): it keeps the element and writes the null leaf present-as-null.
    // So it uses the plain `ResultObjectValuesProjectedAsNullable` (a rule-1/rule-2 element-top leaf → `T | null`),
    // mirroring the default branch's plain `ResultObjectValues`, NOT the `...ForAggregatedArray` variant (which
    // types those leaves non-null and is correct only for the dropping `aggregateAsArray` runtime).
    : 'projectingOptionalValuesAsNullable' extends FEATURES
    ? (this: GroupByCheck<COLUMNS, FEATURES>) => ValueSource<REQUIRED[typeof source], AggregatedArrayType<Array<{ [P in keyof ResultObjectValuesProjectedAsNullable<COLUMNS>]: ResultObjectValuesProjectedAsNullable<COLUMNS>[P] }>>, 'required'>
    : (this: GroupByCheck<COLUMNS, FEATURES>) => ValueSource<REQUIRED[typeof source], AggregatedArrayType<Array<{ [P in keyof ResultObjectValues<COLUMNS>]: ResultObjectValues<COLUMNS>[P] }>>, 'required'>

type CompoundAllFunction<WHAT extends string, FROM extends HasSource<any>, REQUIRED extends HasSource<any>, COLUMNS, RESULT, FEATURES> =
    [REQUIRED] extends [OfDB<'noopDB' | 'mariaDB' | 'mySql' | 'postgreSql' | 'oracle'>]
    ? <SELECT extends ICompoundableSelect<REQUIRED, COLUMNS, RESULT>>(select: SELECT) => CompoundedExecutableSelectExpressionProjectableAsNullable<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    : NotOnThisDatabase<REQUIRED, WHAT, 'MariaDB, MySQL, Oracle and PostgreSQL'>

type CompoundFunction<SUPPORTED_DB extends NDbType, FROM extends HasSource<any>, REQUIRED extends HasSource<any>, COLUMNS, RESULT, FEATURES> =
    [REQUIRED] extends [OfDB<SUPPORTED_DB>]
    ? <SELECT extends ICompoundableSelect<REQUIRED, COLUMNS, RESULT>>(select: SELECT) => CompoundedExecutableSelectExpressionProjectableAsNullable<FROM, REQUIRED, COLUMNS, RESULT, FEATURES>
    : never

// `RECURSIVE_UNION_DBS` is the set of databases that accept `UNION` as the
// compound operator between the anchor and recursive members of a recursive
// CTE. Oracle and SQL Server only allow `UNION ALL` there (ORA-32040 /
// "Incorrect syntax near 'UNION'") so `.recursiveUnion` and
// `.recursiveUnionOn` are typed as `never` against those dialects — the
// user must reach for `.recursiveUnionAll` / `.recursiveUnionAllOn` instead.
type RECURSIVE_UNION_DBS = 'noopDB' | 'mariaDB' | 'mySql' | 'postgreSql' | 'sqlite'

// A select has one recursive part: the types of a second one are never, because its first part would be recursive too
type IsRecursive<FEATURES> = 0 extends (1 & FEATURES) ? false : 'recursive' extends FEATURES ? true : false

type RecursiveUnionFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, COLUMNS, RESULT, FEATURES> =
    IsRecursive<FEATURES> extends true ? CompileError<'recursiveUnion can\'t follow another recursive union: a select has one recursive part'>
    : [REQUIRED] extends [OfDB<RECURSIVE_UNION_DBS>]
        ? <SELECT extends ICompoundableSelect<REQUIRED, COLUMNS, RESULT>>(fn: (view: WithView<NRecursiveFrom<REQUIRED[typeof source]>, ColumnsForWithView<NRecursiveFrom<REQUIRED[typeof source]>, COLUMNS>>) => SELECT) => OrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'recursive'>
        : NotOnThisDatabase<REQUIRED, 'recursiveUnion', 'MariaDB, MySQL, PostgreSQL and SQLite', 'Oracle and SQL Server take only union all in a recursive query: use recursiveUnionAll(...)'>

type RecursiveUnionOnFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, COLUMNS, RESULT, FEATURES> =
    IsRecursive<FEATURES> extends true ? CompileError<'recursiveUnionOn can\'t follow another recursive union: a select has one recursive part'>
    : [REQUIRED] extends [OfDB<RECURSIVE_UNION_DBS>]
        ? (fn: (view: WithView<NRecursiveFrom<REQUIRED[typeof source]>, ColumnsForWithView<NRecursiveFrom<REQUIRED[typeof source]>, COLUMNS>>) => IValueSource<NRecursiveFrom<REQUIRED[typeof source]> | FROM[typeof source], BooleanType, any>) => OrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'recursive'>
        : NotOnThisDatabase<REQUIRED, 'recursiveUnionOn', 'MariaDB, MySQL, PostgreSQL and SQLite', 'Oracle and SQL Server take only union all in a recursive query: use recursiveUnionAllOn(...)'>

type RecursiveUnionAllFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, COLUMNS, RESULT, FEATURES> =
    IsRecursive<FEATURES> extends true ? CompileError<'recursiveUnionAll can\'t follow another recursive union: a select has one recursive part'>
    : <SELECT extends ICompoundableSelect<REQUIRED, COLUMNS, RESULT>>(fn: (view: WithView<NRecursiveFrom<REQUIRED[typeof source]>, ColumnsForWithView<NRecursiveFrom<REQUIRED[typeof source]>, COLUMNS>>) => SELECT) => OrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'recursive'>

type RecursiveUnionAllOnFn<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, COLUMNS, RESULT, FEATURES> =
    IsRecursive<FEATURES> extends true ? CompileError<'recursiveUnionAllOn can\'t follow another recursive union: a select has one recursive part'>
    : (fn: (view: WithView<NRecursiveFrom<REQUIRED[typeof source]>, ColumnsForWithView<NRecursiveFrom<REQUIRED[typeof source]>, COLUMNS>>) => IValueSource<NRecursiveFrom<REQUIRED[typeof source]> | FROM[typeof source], BooleanType, any>) => OrderByExecutableSelectExpression<FROM, REQUIRED, COLUMNS, RESULT, FEATURES | 'recursive'>

type StartWithFnType<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, NEXT> =
    [REQUIRED] extends [OfDB<'noopDB' | 'oracle'>]
        ? StartWithFn<FROM, REQUIRED, NEXT>
        : NotOnThisDatabase<REQUIRED, 'startWith', 'Oracle', HierarchicalQueryHint>

export interface StartWithFn</*in|out*/ FROM extends HasSource<any>, /*in|out*/ REQUIRED extends HasSource<any>, /*in|out*/ NEXT> {
    (condition: ILogicalValueSource<FROM[typeof source], any>): ConnectByExpression<FROM, REQUIRED, NEXT>
}

export interface ConnectByExpression</*in|out*/ FROM extends HasSource<any>, /*in|out*/ _REQUIRED extends HasSource<any>, NEXT> {
    connectBy(condition: (prior: <COLUMN extends ValueSourceOf<FROM[typeof source]>>(column: COLUMN) => COLUMN) => IValueSource<FROM[typeof source], BooleanType, any>): NEXT
    connectByNoCycle(condition: (prior: <COLUMN extends ValueSourceOf<FROM[typeof source]>>(column: COLUMN) => COLUMN) => IValueSource<FROM[typeof source], BooleanType, any>): NEXT
}

type ConnectByFnType<WHAT extends string, FROM extends HasSource<any>, REQUIRED extends HasSource<any>, NEXT> =
    [REQUIRED] extends [OfDB<'noopDB' | 'oracle'>]
        ? (condition: (prior: <COLUMN extends ValueSourceOf<FROM[typeof source]>>(column: COLUMN) => COLUMN) => IValueSource<FROM[typeof source], BooleanType, any>) => NEXT
        : NotOnThisDatabase<REQUIRED, WHAT, 'Oracle', HierarchicalQueryHint>

type OrderingSiblingsOnlyFnType<REQUIRED extends HasSource<any>, FEATURES, NEXT> =
    'connectBy' extends FEATURES
        ? () => NEXT
        : [REQUIRED] extends [OfDB<'noopDB' | 'oracle'>]
        ? CompileError<'orderingSiblingsOnly orders the rows of a hierarchical query: call connectBy(...) or connectByNoCycle(...) before'>
        : NotOnThisDatabase<REQUIRED, 'orderingSiblingsOnly', 'Oracle'>

type HierarchicalQueryHint = 'For a hierarchical query, use a recursive union: recursiveUnionAll(...) or recursiveUnionAllOn(...)'

// A recursive-union result is a `select ... from <cte>`: its ORDER BY runs
// against the CTE output, and the anchor tables are out of scope there (just
// like a compound query's ORDER BY). So once `recursiveUnion*` adds the
// `'recursive'` feature, the value-source / raw-fragment `orderBy` overloads
// must accept only no-table expressions — a table-bound term (`tIssue.id`)
// would render `order by issue.id` against a table absent from the outer FROM
// and every engine rejects it. The column-name (`orderBy('id')`) and
// `orderByFromString*` forms stay valid (they resolve to the output alias). A
// non-recursive select keeps the full FROM-scoped overload.
type OrderByRecursiveAwareValueSource<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, FEATURES> =
    'recursive' extends FEATURES
        ? ValueSourceOf<NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>>
        : ValueSourceOf<NSourceAllowingAggregate<FROM[typeof source]>>

type OrderByRecursiveAwareRawFragment<FROM extends HasSource<any>, REQUIRED extends HasSource<any>, FEATURES> =
    'recursive' extends FEATURES
        ? IRawFragment<NNoTableOrViewRequiredFrom<REQUIRED[typeof source]>>
        : IRawFragment<FROM[typeof source]>
