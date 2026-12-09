import type {
    ColumnNamesOf,
    ColumnsGroupKeyOf,
    ColumnsKeyOf,
    OptionalColumnsForSetOf,
    RequiredColumnsForSetOf,
    RequiredColumnPathsOf,
    ResolveShapeContent,
    ShapeValuesOf,
} from '../complexProjections/columnGroups.js'
import type {
    TableLike,
    TableOrViewLike,
    ViewLike,
    WithViewLike,
    ValuesLike,
    ResolvedShape,
    OldValues,
    ValuesForInsert,
    ForUseInLeftJoin,
    TableOrViewAliasLike,
    OuterSourceNamesOf,
    OuterSourcesMark,
} from './TableOrViewLike.js'
import type { HasSource } from '../vocabulary/sources.js'
import type { source } from '../vocabulary/marks.js'
import type { WritableDBPrimaryKeyColumnWithDefaultValue } from './Column.js'
import type {
    NAlias,
    NAnyWith,
    NAsLeftJoin,
    NCustomizeAs,
    NGetDBFrom,
    NGetNameFrom,
    NOldValues,
    NSource,
    NValuesForInsert,
    NWithAlias,
    NWithAsLeftJoin,
} from '../vocabulary/sourceName.js'
import type { ColumnsForAlias } from '../complexProjections/tableAlias.js'
import type { ColumnsForLeftJoin } from '../complexProjections/asLeftJoin.js'
import type { ColumnsForWithCopy, ColumnsForWithLeftJoin } from '../complexProjections/asWithView.js'
import type { AnyValueSource, ValueSourceValueType } from '../typeSystem/valueSource.js'
import type { RemapValueSourceType } from '../typeSystem/base.js'

// The required keys left without value when these names are ignored: its group, when it's a required column in a group
export type RequiredKeysOfNames<T, NAMES> = (NAMES extends `${infer GROUP}.${string}` ? (NAMES extends RequiredColumnPathsOf<T> ? GROUP : never) : NAMES) &
    RequiredColumnsForSetOf<T>

// The required keys with a value when these names have it; a group has it when all its required columns do
export type RequiredKeysCoveredByNames<T, NAMES> =
    | NAMES
    | {
          [K in RequiredColumnsForSetOf<T> & ColumnsGroupKeyOf<T>]-?: [Exclude<`${K}.${RequiredColumnPathsOf<T[K]>}`, NAMES>] extends [never] ? K : never
      }[RequiredColumnsForSetOf<T> & ColumnsGroupKeyOf<T>]

export type RequiredKeysCoveredByNamesWithShape<TABLE, SHAPE, NAMES> =
    SHAPE extends ResolvedShape<any> ? RequiredKeysCoveredByNames<SHAPE, NAMES> : RequiredKeysCoveredByNames<TABLE, NAMES>

export type RequiredKeysOfNamesWithShape<TABLE, SHAPE, NAMES> =
    SHAPE extends ResolvedShape<any> ? RequiredKeysOfNames<SHAPE, NAMES> : RequiredKeysOfNames<TABLE, NAMES>

export type RequiredKeysCoveredByShape<TABLE, SHAPE> = RequiredKeysCoveredByNames<TABLE, ShapeValuesOf<SHAPE>>

type ValueSourcesKeyOf<T> = { [K in keyof T]-?: T[K] extends AnyValueSource ? K : never }[keyof T]

export type AsOldValues<T extends TableOrViewLike<any>> = ColumnsForAlias<NOldValues<NGetDBFrom<T[typeof source]>, NGetNameFrom<T[typeof source]>>, T> &
    OldValues<NOldValues<NGetDBFrom<T[typeof source]>, NGetNameFrom<T[typeof source]>>>
export type AsValuesForInsert<T extends TableOrViewLike<any>> = ColumnsForAlias<
    NValuesForInsert<NGetDBFrom<T[typeof source]>, NGetNameFrom<T[typeof source]>>,
    T
> &
    ValuesForInsert<NValuesForInsert<NGetDBFrom<T[typeof source]>, NGetNameFrom<T[typeof source]>>>
export type AliasedTableOrView<T extends TableOrViewLike<any>, ALIAS extends string> = ColumnsForAlias<NAlias<T[typeof source], ALIAS>, T> &
    TableOrViewAliasLike<NAlias<T[typeof source], ALIAS>>

export type AsForUseInLeftJoin<T extends TableOrViewLike<any>> = ColumnsForLeftJoin<NAsLeftJoin<T[typeof source]>, T> &
    ForUseInLeftJoin<NAsLeftJoin<T[typeof source]>>
export type AsAliasedForUseInLeftJoin<T extends TableOrViewLike<any>, ALIAS extends string> = ColumnsForLeftJoin<
    NAlias<NAsLeftJoin<T[typeof source]>, ALIAS>,
    T
> &
    ForUseInLeftJoin<NAlias<NAsLeftJoin<T[typeof source]>, ALIAS>>

// The source is the type parameter `S` inferred at the call of `fromRef`, never `REF[source]`: `NGetDBFrom` can't
// resolve that indexed access on a generic ref, and a table or a view taken as a parameter wouldn't compile.
export type FromRefBySource<T extends TableOrViewLike<any>, S extends NSource> = {
    [K in ValueSourcesKeyOf<T>]: RemapValueSourceType<S, T[K]>
} & ColumnsForAlias<S, Pick<T, ColumnsGroupKeyOf<T>>> &
    TableOrViewLike<S>
export type FromRefBySourceLeftJoin<T extends TableOrViewLike<any>, S extends NSource> = ColumnsForLeftJoin<
    S,
    Pick<T, ValueSourcesKeyOf<T> | ColumnsGroupKeyOf<T>>
> &
    ForUseInLeftJoin<S>

type AddAliasMethods<T extends TableOrViewLike<any>> = T & {
    as<ALIAS extends string>(as: ALIAS): AliasedTableOrView<T, ALIAS>
    forUseInLeftJoin(): AsForUseInLeftJoin<T>
    forUseInLeftJoinAs<ALIAS extends string>(as: ALIAS): AsAliasedForUseInLeftJoin<T, ALIAS>
}

/**
 * A with (`forUseInQueryAs`): its columns, already remapped with ColumnsForWithView so the type is readable, and the
 * source of the with, which has the with and the source of each column. Its alias and its customization keep where
 * each column comes from; a left join of it has the with as the only source of its columns, as a table has. OUTER are
 * the sources of the outer query its select refers to, which it and its copies keep in their mark
 */
export type WithView<SOURCE extends NSource, COLUMNS, OUTER extends NSource = never> = COLUMNS &
    WithViewLike<SOURCE> &
    OuterSourcesMark<OUTER> & {
        as<ALIAS extends string>(
            as: ALIAS,
        ): ColumnsForWithCopy<{ alias: ALIAS }, COLUMNS> & TableOrViewAliasLike<NWithAlias<SOURCE, ALIAS>> & OuterSourcesMark<OUTER>
        forUseInLeftJoin(): ColumnsForWithLeftJoin<NWithAsLeftJoin<SOURCE>, COLUMNS> & ForUseInLeftJoin<NWithAsLeftJoin<SOURCE>> & OuterSourcesMark<OUTER>
        forUseInLeftJoinAs<ALIAS extends string>(
            as: ALIAS,
        ): ColumnsForWithLeftJoin<NAlias<NWithAsLeftJoin<SOURCE>, ALIAS>, COLUMNS> &
            ForUseInLeftJoin<NAlias<NWithAsLeftJoin<SOURCE>, ALIAS>> &
            OuterSourcesMark<OUTER>
    }

/** The view a recursive select gives to its recursive part: COLUMNS already remapped with ColumnsForRecursiveView */
export type RecursiveWithView<SOURCE extends NSource, COLUMNS> = AddAliasMethods<COLUMNS & WithViewLike<SOURCE>>

type CustomizedTableOrViewType<T extends TableOrViewLike<any>, SOURCE extends NSource> =
    T extends TableOrViewAliasLike<any>
        ? TableOrViewAliasLike<SOURCE>
        : T extends TableLike<any>
          ? TableLike<SOURCE>
          : T extends ViewLike<any>
            ? ViewLike<SOURCE>
            : T extends WithViewLike<any>
              ? WithViewLike<SOURCE>
              : T extends ValuesLike<any>
                ? ValuesLike<SOURCE>
                : never

type CustomizedTableOrViewNoAliasable<T extends TableOrViewLike<any>, SOURCE extends string> = ColumnsForAlias<SOURCE, T> & CustomizedTableOrViewType<T, SOURCE>

// A with, or an alias of it, keeps where each column comes from
type CustomizedWithNoAliasable<T extends TableOrViewLike<NSource>, CUSTOMIZATION_NAME extends string> = ColumnsForWithCopy<
    { customization: CUSTOMIZATION_NAME },
    T
> &
    CustomizedTableOrViewType<T, NCustomizeAs<T[typeof source], CUSTOMIZATION_NAME>> &
    OuterSourcesMark<OuterSourceNamesOf<T>>

export type CustomizedTableOrView<T extends TableOrViewLike<any>, CUSTOMIZATION_NAME extends string> = (T[typeof source] extends NAnyWith
    ? T extends WithViewLike<NSource>
        ? WithView<NCustomizeAs<T[typeof source], CUSTOMIZATION_NAME>, ColumnsForWithCopy<{ customization: CUSTOMIZATION_NAME }, T>, OuterSourceNamesOf<T>>
        : CustomizedWithNoAliasable<T, CUSTOMIZATION_NAME>
    : T extends { as(as: any): any }
      ? AddAliasMethods<CustomizedTableOrViewNoAliasable<T, NCustomizeAs<T[typeof source], CUSTOMIZATION_NAME>>>
      : CustomizedTableOrViewNoAliasable<T, NCustomizeAs<T[typeof source], CUSTOMIZATION_NAME>>) & {
    /* added to avoid typescript expansion type, generating better error messages */
}

export type AutogeneratedPrimaryKeyColumnsTypesOf<T> =
    | AutogeneratedPrimaryKeyOf<T>
    | {
          [K in ColumnsGroupKeyOf<T>]-?:
              | AutogeneratedPrimaryKeyOf<T[K]>
              | { [K2 in ColumnsGroupKeyOf<T[K]>]-?: AutogeneratedPrimaryKeyOf<T[K][K2]> }[ColumnsGroupKeyOf<T[K]>]
      }[ColumnsGroupKeyOf<T>]
type AutogeneratedPrimaryKeyOf<T> = {
    [K in ColumnsKeyOf<T>]-?: T[K] extends WritableDBPrimaryKeyColumnWithDefaultValue ? ValueSourceValueType<T[K]> : never
}[ColumnsKeyOf<T>]

export type ColumnsForSetOfWithShape<TABLE, SHAPE> = SHAPE extends ResolvedShape<any> ? ColumnsForSetOf<SHAPE> : ColumnsForSetOf<TABLE>

export type ColumnsForSetOf<TYPE> = ColumnNamesOf<TYPE>

export type RequiredColumnsForSetOfWithShape<TABLE, SHAPE> = SHAPE extends ResolvedShape<any> ? RequiredColumnsForSetOf<SHAPE> : RequiredColumnsForSetOf<TABLE>

export type OptionalColumnsForSetOfWithShape<TABLE, SHAPE> = SHAPE extends ResolvedShape<any> ? OptionalColumnsForSetOf<SHAPE> : OptionalColumnsForSetOf<TABLE>

export type ResolveShape<T extends HasSource<any>, SHAPE extends {}> = ResolveShapeContent<T, SHAPE> & ResolvedShape<T[typeof source]>
