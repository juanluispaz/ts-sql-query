import type { NDB, NDBWithType, NDBType, NGetDBFrom, NNoTableOrViewRequired, NSource, NWithSameDB } from './sourceName.js'
import type { isTableOrViewObject, source, type } from './symbols.js'

export interface HasSource<SOURCE extends NSource> {
    [source]: SOURCE
}

export interface OfDB<DB_TYPE extends NDBType> {
    [source]: NDBWithType<DB_TYPE>
}

export interface OfSameDB<SOURCE extends HasSource<any>> {
    [source]: NWithSameDB<SOURCE[typeof source]>
}

export interface SameDB<DB extends NDB> {
    [source]: NWithSameDB<DB>
}

export interface AnyTableOrView {
    [isTableOrViewObject]: true
}

export interface ITableOrView<SOURCE extends NSource> extends AnyTableOrView, HasSource<SOURCE> {
}

export interface ITable<SOURCE extends NSource> extends ITableOrView<SOURCE> {
    [type]: 'table'
}

export interface IView<SOURCE extends NSource> extends ITableOrView<SOURCE> {
    [type]: 'view'
}

export interface IValues<SOURCE extends NSource> extends ITableOrView<SOURCE> {
    [type]: 'values'
}

export interface IWithView<SOURCE extends NSource> extends ITableOrView<SOURCE> {
    [type]: 'with'
}

export interface ITableOrViewAlias<SOURCE extends NSource> extends ITableOrView<SOURCE> {
    [type]: 'tableOrViewAlias'
}

export interface NoTableOrViewRequired<DB extends NDB> extends IView<NNoTableOrViewRequired<DB>> {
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

export interface IRawFragment<SOURCE extends NSource> extends HasSource<SOURCE> {
    [type]: 'rawFragment'
}