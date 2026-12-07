import type { NDB, NGetDBFrom, NNoTableOrViewRequired, NSource } from '../vocabulary/sourceName.js'
import type { HasSource } from '../vocabulary/sources.js'
import type { connection, tableOrView, source, sourceKind } from '../vocabulary/marks.js'

export interface AnyTableOrView {
    [tableOrView]: true
}

export interface TableOrViewLike<SOURCE extends NSource> extends AnyTableOrView, HasSource<SOURCE> {}

export interface TableLike<SOURCE extends NSource> extends TableOrViewLike<SOURCE> {
    [sourceKind]: 'table'
}

export interface ViewLike<SOURCE extends NSource> extends TableOrViewLike<SOURCE> {
    [sourceKind]: 'view'
}

export interface ValuesLike<SOURCE extends NSource> extends TableOrViewLike<SOURCE> {
    [sourceKind]: 'values'
}

export interface WithViewLike<SOURCE extends NSource> extends TableOrViewLike<SOURCE> {
    [sourceKind]: 'with'
}

export interface TableOrViewAliasLike<SOURCE extends NSource> extends TableOrViewLike<SOURCE> {
    [sourceKind]: 'tableOrViewAlias'
}

export interface NoTableOrViewRequired<DB extends NDB> extends ViewLike<NNoTableOrViewRequired<DB>> {}

export type NoTableOrViewRequiredOfSameDB<SOURCE extends HasSource<any>> = NoTableOrViewRequired<NGetDBFrom<SOURCE[typeof source]>>

export interface OldValues<SOURCE extends NSource> extends HasSource<SOURCE> {
    [sourceKind]: 'oldValues'
}

export interface ValuesForInsert<SOURCE extends NSource> extends HasSource<SOURCE> {
    [sourceKind]: 'valuesForInsert'
}

export interface AnyForUseInLeftJoin {
    [sourceKind]: 'forUseInLeftJoin'
}

export interface ForUseInLeftJoin<SOURCE extends NSource> extends AnyForUseInLeftJoin, HasSource<SOURCE> {}

export interface AnyResolvedShape {
    [sourceKind]: 'resolvedShape'
}

export interface ResolvedShape<SOURCE extends NSource> extends AnyResolvedShape, HasSource<SOURCE> {}

/** What a table, a view or values reads of its connection */
export interface ConnectionLike<DB extends NDB> {
    [connection]: DB
}
