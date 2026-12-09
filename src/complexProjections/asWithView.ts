import type { Expand, UsableKeyOf } from '../vocabulary/objectTypes.js'
import type { NCustomizeAs, NSource, NWithAlias, NWithColumnSource } from '../vocabulary/sourceName.js'
import type { AnyValueSource, ValueSourceOfOptionality } from '../typeSystem/valueSource.js'
import type { RemapValueSourceTypeWithOptionalType, ValueSource, ValueSourceOfType } from '../typeSystem/base.js'

// The columns of a with (`forUseInQueryAs`): each keeps its optionality and has, as its source, the with followed by
// the source it comes from. See README.md, "The columns of a with view"

export type ColumnsForWithView<WITH extends NSource, COLUMNS> = Expand<{
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined ? WithColumn<WITH, COLUMNS[K]> : ColumnsForWithView2<WITH, COLUMNS[K]>
}>

type ColumnsForWithView2<WITH extends NSource, COLUMNS> = Expand<{
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined ? WithColumn<WITH, COLUMNS[K]> : ColumnsForWithView3<WITH, COLUMNS[K]>
}>

type ColumnsForWithView3<WITH extends NSource, COLUMNS> = Expand<{
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined ? WithColumn<WITH, COLUMNS[K]> : ColumnsForWithView4<WITH, COLUMNS[K]>
}>

type ColumnsForWithView4<WITH extends NSource, COLUMNS> = Expand<{
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined ? WithColumn<WITH, COLUMNS[K]> : ColumnsForWithView5<WITH, COLUMNS[K]>
}>

type ColumnsForWithView5<WITH extends NSource, COLUMNS> = Expand<{
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined ? WithColumn<WITH, COLUMNS[K]> : COLUMNS[K]
}>

// See README.md, "The run-time twins"
type WithColumn<WITH extends NSource, COLUMN> =
    COLUMN extends ValueSourceOfType<infer SOURCE, infer TYPE, infer OPTIONAL_TYPE> ? ValueSource<NWithColumnSource<WITH, SOURCE>, TYPE, OPTIONAL_TYPE> : never

// The columns of the view a recursive select gives to its recursive part: its rows come from the recursive part, not
// from the joins of the first one, so a column is required or optional, with the view as its source

export type ColumnsForRecursiveView<SOURCE extends NSource, COLUMNS> = COLUMNS extends AnyValueSource
    ? Expand<{ result: RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS, OptionalTypeForRecursiveView<COLUMNS>> }>
    : Expand<{
          [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined
              ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForRecursiveView<COLUMNS[K]>>
              : ColumnsForRecursiveView2<SOURCE, COLUMNS[K]>
      }>

type ColumnsForRecursiveView2<SOURCE extends NSource, COLUMNS> = Expand<{
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForRecursiveView<COLUMNS[K]>>
        : ColumnsForRecursiveView3<SOURCE, COLUMNS[K]>
}>

type ColumnsForRecursiveView3<SOURCE extends NSource, COLUMNS> = Expand<{
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForRecursiveView<COLUMNS[K]>>
        : ColumnsForRecursiveView4<SOURCE, COLUMNS[K]>
}>

type ColumnsForRecursiveView4<SOURCE extends NSource, COLUMNS> = Expand<{
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForRecursiveView<COLUMNS[K]>>
        : ColumnsForRecursiveView5<SOURCE, COLUMNS[K]>
}>

type ColumnsForRecursiveView5<SOURCE extends NSource, COLUMNS> = Expand<{
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForRecursiveView<COLUMNS[K]>>
        : COLUMNS[K]
}>

// See README.md, "The run-time twins"
type OptionalTypeForRecursiveView<TYPE> =
    TYPE extends ValueSourceOfOptionality<infer OPTIONAL_TYPE> ? ('required' extends OPTIONAL_TYPE ? 'required' : 'requiredOutsideRow' extends OPTIONAL_TYPE ? 'required' : 'optional') : never

// The columns of a with for a left join (`forUseInLeftJoin`, `forUseInLeftJoinAs`): the with is their only source, as
// for a table; a required column is required only when the join finds the row, every other column is optional

export type ColumnsForWithLeftJoin<SOURCE extends NSource, COLUMNS> = {
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWithLeftJoin<COLUMNS[K]>>
        : ColumnsForWithLeftJoin2<SOURCE, COLUMNS[K]>
}

type ColumnsForWithLeftJoin2<SOURCE extends NSource, COLUMNS> = {
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWithLeftJoin<COLUMNS[K]>>
        : ColumnsForWithLeftJoin3<SOURCE, COLUMNS[K]>
}

type ColumnsForWithLeftJoin3<SOURCE extends NSource, COLUMNS> = {
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWithLeftJoin<COLUMNS[K]>>
        : ColumnsForWithLeftJoin4<SOURCE, COLUMNS[K]>
}

type ColumnsForWithLeftJoin4<SOURCE extends NSource, COLUMNS> = {
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWithLeftJoin<COLUMNS[K]>>
        : ColumnsForWithLeftJoin5<SOURCE, COLUMNS[K]>
}

type ColumnsForWithLeftJoin5<SOURCE extends NSource, COLUMNS> = {
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWithLeftJoin<COLUMNS[K]>>
        : COLUMNS[K]
}

// See README.md, "The run-time twins"
type OptionalTypeForWithLeftJoin<TYPE> =
    TYPE extends ValueSourceOfOptionality<infer OPTIONAL_TYPE> ? ('required' extends OPTIONAL_TYPE ? 'originallyRequired' : 'requiredOutsideRow' extends OPTIONAL_TYPE ? 'originallyRequired' : 'optional') : never

// The columns of a copy of a with: an alias (`as`) or a customization (`createTableOrViewCustomization`). Each column
// keeps its optionality, and its source changes as the source of the with does

export type ColumnsForWithCopy<COPY extends WithCopy, COLUMNS> = {
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined ? WithCopyColumn<COPY, COLUMNS[K]> : ColumnsForWithCopy2<COPY, COLUMNS[K]>
}

type ColumnsForWithCopy2<COPY extends WithCopy, COLUMNS> = {
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined ? WithCopyColumn<COPY, COLUMNS[K]> : ColumnsForWithCopy3<COPY, COLUMNS[K]>
}

type ColumnsForWithCopy3<COPY extends WithCopy, COLUMNS> = {
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined ? WithCopyColumn<COPY, COLUMNS[K]> : ColumnsForWithCopy4<COPY, COLUMNS[K]>
}

type ColumnsForWithCopy4<COPY extends WithCopy, COLUMNS> = {
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined ? WithCopyColumn<COPY, COLUMNS[K]> : ColumnsForWithCopy5<COPY, COLUMNS[K]>
}

type ColumnsForWithCopy5<COPY extends WithCopy, COLUMNS> = {
    [K in UsableKeyOf<COLUMNS>]: COLUMNS[K] extends AnyValueSource | undefined ? WithCopyColumn<COPY, COLUMNS[K]> : COLUMNS[K]
}

/** A copy of a with: its alias, or the name of its customization */
type WithCopy = { alias: string } | { customization: string }

/** The source of a copy of a with, or of a column of it */
type NWithCopy<COPY extends WithCopy, SOURCE extends NSource> = COPY extends { alias: infer ALIAS extends string }
    ? NWithAlias<SOURCE, ALIAS>
    : COPY extends { customization: infer NAME extends string }
      ? NCustomizeAs<SOURCE, NAME>
      : never

type WithCopyColumn<COPY extends WithCopy, COLUMN> =
    COLUMN extends ValueSourceOfType<infer SOURCE, infer TYPE, infer OPTIONAL_TYPE> ? ValueSource<NWithCopy<COPY, SOURCE>, TYPE, OPTIONAL_TYPE> : never
