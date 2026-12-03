import type { NDB, NDBWithType, NDbType, NGetDBFrom, NNoTableOrViewRequired, NSource, NWithSameDB } from './sourceName.js'
import type { isTableOrViewObject, source, type } from './symbols.js'
import type { DBColumn } from './Column.js'

export interface HasSource</*in|out*/ SOURCE extends NSource> {
    [source]: SOURCE
}

export interface OfDB</*in|out*/ DB_TYPE extends NDbType> {
    [source]: NDBWithType<DB_TYPE>
}

export interface OfSameDB</*in|out*/ SOURCE extends HasSource<any>> {
    [source]: NWithSameDB<SOURCE[typeof source]>
}

export interface SameDB</*in|out*/ DB extends NDB> {
    [source]: NWithSameDB<DB>
}

export interface AnyTableOrView {
    [isTableOrViewObject]: true
}

export interface ITableOrView</*in|out*/ SOURCE extends NSource> extends AnyTableOrView, HasSource<SOURCE> {
}

export interface HasIsValue {
    _isValue(value: any): boolean
}

export interface IQueryDataDiscovery {
    __addWiths(sqlBuilder: HasIsValue, withs: Array<IWithView<any>>): void
    __registerTableOrView(sqlBuilder: HasIsValue, requiredTablesOrViews: Set<AnyTableOrView>): void
    __registerRequiredColumn(sqlBuilder: HasIsValue, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void
    __getOldValues(sqlBuilder: HasIsValue): AnyTableOrView | undefined
    __getValuesForInsert(sqlBuilder: HasIsValue): AnyTableOrView | undefined
    __isAllowed(sqlBuilder: HasIsValue): boolean
    __hasAggregation(sqlBuilder: HasIsValue): boolean
}

export function __addWiths(value: any, sqlBuilder: HasIsValue, withs: Array<IWithView<any>>): void {
    if (value === undefined || value === null) {
        return
    }
    if (typeof value === 'object' && typeof value.__addWiths === 'function') {
        (value as IQueryDataDiscovery).__addWiths(sqlBuilder, withs)
    }
}

export function __registerTableOrView(value: any, sqlBuilder: HasIsValue, requiredTablesOrViews: Set<AnyTableOrView>): void {
    if (value === undefined || value === null) {
        return
    }
    if (typeof value === 'object' && typeof value.__registerTableOrView === 'function') {
        (value as IQueryDataDiscovery).__registerTableOrView(sqlBuilder, requiredTablesOrViews)
    }
}

export function __registerRequiredColumn(value: any, sqlBuilder: HasIsValue, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
    if (value === undefined || value === null) {
        return
    }
    if (typeof value === 'object' && typeof value.__registerRequiredColumn === 'function') {
        (value as IQueryDataDiscovery).__registerRequiredColumn(sqlBuilder, requiredColumns, onlyForTablesOrViews)
    }
}

export function __getOldValues(value: any, sqlBuilder: HasIsValue): AnyTableOrView | undefined {
    if (value === undefined || value === null) {
        return undefined
    }
    if (typeof value === 'object' && typeof value.__getOldValues === 'function') {
        return (value as IQueryDataDiscovery).__getOldValues(sqlBuilder)
    }
    return undefined
}

export function __getValuesForInsert(value: any, sqlBuilder: HasIsValue): AnyTableOrView | undefined {
    if (value === undefined || value === null) {
        return undefined
    }
    if (typeof value === 'object' && typeof value.__getValuesForInsert === 'function') {
        return (value as IQueryDataDiscovery).__getValuesForInsert(sqlBuilder)
    }
    return undefined
}

export function __isAllowed(value: any, sqlBuilder: HasIsValue): boolean {
    if (value === undefined || value === null) {
        return true
    }
    if (typeof value === 'object' && typeof value.__isAllowed === 'function') {
        return (value as IQueryDataDiscovery).__isAllowed(sqlBuilder)
    }
    return true
}

/** The mark of the SQL builder that asks __hasAggregation for the aggregates of the query itself, not of its subqueries */
const aggregationOfThisQueryOnly: unique symbol = Symbol('aggregationOfThisQueryOnly')

/**
 * The SQL builder to give __hasAggregation to learn whether the query itself aggregates: a subquery inside it (an
 * inline select, an inline aggregated array) aggregates its own rows, not those of the query. Made once per SQL
 * builder, which it inherits from.
 */
export function __aggregationOfThisQueryOnly(sqlBuilder: HasIsValue): HasIsValue {
    return markedSqlBuilder(sqlBuilder, aggregationOfThisQueryOnly)
}

/** Whether __hasAggregation is asked only for the aggregates of the query itself (see __aggregationOfThisQueryOnly) */
export function __isAggregationOfThisQueryOnly(sqlBuilder: HasIsValue): boolean {
    return (sqlBuilder as any)[aggregationOfThisQueryOnly] === sqlBuilder
}

/** The mark of the SQL builder that asks __registerRequiredColumn for the columns outside the aggregates */
const columnsOutsideAggregates: unique symbol = Symbol('columnsOutsideAggregates')

/**
 * The SQL builder to give __registerRequiredColumn to learn the columns of a value that are outside its aggregates
 * (the ones a group by must have when the value mixes them with an aggregate): an aggregate registers none. Made once
 * per SQL builder, which it inherits from.
 */
export function __columnsOutsideAggregates(sqlBuilder: HasIsValue): HasIsValue {
    return markedSqlBuilder(sqlBuilder, columnsOutsideAggregates)
}

/** Whether __registerRequiredColumn is asked for the columns outside the aggregates (see __columnsOutsideAggregates) */
export function __isColumnsOutsideAggregates(sqlBuilder: HasIsValue): boolean {
    return (sqlBuilder as any)[columnsOutsideAggregates] === sqlBuilder
}

// The SQL builder marked with MARK, which inherits from it, kept on it under MARK
function markedSqlBuilder(sqlBuilder: HasIsValue, mark: symbol): HasIsValue {
    let result: HasIsValue | undefined = (sqlBuilder as any)[mark]
    if (!result) {
        result = Object.create(sqlBuilder) as HasIsValue
        Object.defineProperty(result, mark, { value: result, enumerable: false })
        Object.defineProperty(sqlBuilder, mark, { value: result, enumerable: false })
    }
    return result
}

export function __hasAggregation(value: any, sqlBuilder: HasIsValue): boolean {
    if (value === undefined || value === null) {
        return false
    }
    if (typeof value === 'object' && typeof value.__hasAggregation === 'function') {
        return (value as IQueryDataDiscovery).__hasAggregation(sqlBuilder)
    }
    return false
}

export interface ITable</*in|out*/ SOURCE extends NSource> extends ITableOrView<SOURCE> {
    [type]: 'table'
}

export interface IView</*in|out*/ SOURCE extends NSource> extends ITableOrView<SOURCE> {
    [type]: 'view'
}

export interface IValues</*in|out*/ SOURCE extends NSource> extends ITableOrView<SOURCE> {
    [type]: 'values'
}

export interface IWithView</*in|out*/ SOURCE extends NSource> extends ITableOrView<SOURCE> {
    [type]: 'with'
}

export interface ITableOrViewAlias</*in|out*/ SOURCE extends NSource> extends ITableOrView<SOURCE> {
    [type]: 'tableOrViewAlias'
}

export interface NoTableOrViewRequired</*in|out*/ DB extends NDB> extends IView<NNoTableOrViewRequired<DB>> {
}

export type NoTableOrViewRequiredOfSameDB<SOURCE extends HasSource<any>> = NoTableOrViewRequired<NGetDBFrom<SOURCE[typeof source]>>

export interface OldValues</*in|out*/ SOURCE extends NSource> extends HasSource<SOURCE> {
    [type]: 'oldValues'
}

export interface ValuesForInsert</*in|out*/ SOURCE extends NSource> extends HasSource<SOURCE> {
    [type]: 'valuesForInsert'
}

export interface AnyForUseInLeftJoin {
    [type]: 'forUseInLeftJoin'
}

export interface ForUseInLeftJoin</*in|out*/ SOURCE extends NSource> extends AnyForUseInLeftJoin, HasSource<SOURCE> {
}

export interface ResolvedShape</*in|out*/ SOURCE extends NSource> extends HasSource<SOURCE> {
    [type]: 'resolvedShape'
}

export interface IRawFragment</*in|out*/ SOURCE extends NSource> extends HasSource<SOURCE> {
    [type]: 'rawFragment'
}