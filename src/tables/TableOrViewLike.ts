import type { NDB, NGetDBFrom, NNoTableOrViewRequired, NSource } from '../vocabulary/sourceName.js'
import type { HasSource } from '../vocabulary/sources.js'
import type { connection, isTableOrViewObject, source, type } from '../vocabulary/symbols.js'

export interface AnyTableOrView {
    [isTableOrViewObject]: true
}

export interface TableOrViewLike<SOURCE extends NSource> extends AnyTableOrView, HasSource<SOURCE> {
}

export interface TableLike<SOURCE extends NSource> extends TableOrViewLike<SOURCE> {
    [type]: 'table'
}

export interface ViewLike<SOURCE extends NSource> extends TableOrViewLike<SOURCE> {
    [type]: 'view'
}

export interface ValuesLike<SOURCE extends NSource> extends TableOrViewLike<SOURCE> {
    [type]: 'values'
}

export interface WithViewLike<SOURCE extends NSource> extends TableOrViewLike<SOURCE> {
    [type]: 'with'
}

export interface TableOrViewAliasLike<SOURCE extends NSource> extends TableOrViewLike<SOURCE> {
    [type]: 'tableOrViewAlias'
}

export interface NoTableOrViewRequired<DB extends NDB> extends ViewLike<NNoTableOrViewRequired<DB>> {
}

export type NoTableOrViewRequiredOfSameDB<SOURCE extends HasSource<any>> = NoTableOrViewRequired<NGetDBFrom<SOURCE[typeof source]>>

export interface OldValues<SOURCE extends NSource> extends HasSource<SOURCE> {
    [type]: 'oldValues'
}

export interface ValuesForInsert<SOURCE extends NSource> extends HasSource<SOURCE> {
    [type]: 'valuesForInsert'
}

export interface AnyForUseInLeftJoin {
    [type]: 'forUseInLeftJoin'
}

export interface ForUseInLeftJoin<SOURCE extends NSource> extends AnyForUseInLeftJoin, HasSource<SOURCE> {
}

export interface ResolvedShape<SOURCE extends NSource> extends HasSource<SOURCE> {
    [type]: 'resolvedShape'
}

/** What a table, a view or values reads of its connection */
export interface ConnectionLike<DB extends NDB> {
    [connection]: DB
}
