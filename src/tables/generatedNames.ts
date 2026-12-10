/**
 * What a name the library writes in a query is for: the word of the name. An alias of a table: `old`, `new` and
 * `target` (the row before an update, the one proposed, the target of an upsert), `sorted` (a select wrapped to order
 * or convert it), `array` (one wrapped to aggregate its rows), `grouped` (the derived table of a having), `compound` (an
 * arm of a compound select), `apply` (an outer apply of a term of the group by), `merge` (the rows of an update written
 * as a merge), `recursive` and `count` (the `with` of a recursive select and of the count of a page), `list` (the
 * select of an in), `replaced` (a text replaced step by step), `zone`, `wall`, `ticks` and `offset` (a date and time
 * computed once). A column: the others
 */
export type GeneratedNameRole =
    | 'old'
    | 'new'
    | 'target'
    | 'values_for_insert'
    | 'sorted'
    | 'array'
    | 'grouped'
    | 'compound'
    | 'apply'
    | 'merge'
    | 'recursive'
    | 'count'
    | 'list'
    | 'replaced'
    | 'zone'
    | 'wall'
    | 'ticks'
    | 'offset'
    | 'value'
    | 'zoned'
    | 'duration'
    | 'id'
    | 'rowid'
    | 'seconds'
    | 'text'
    | 'find'
    | 'replacement'
    | 'result'

/**
 * A name the library writes in a query: `_old_`, or `_sorted_2_` when the query may have several (the number comes from
 * `newGeneratedName` of `SqlBuildContext`). Every name of the library is made here, so no name of the user without an
 * underscore at both ends is one
 */
export function generatedName(role: GeneratedNameRole, number?: number): string {
    return number === undefined ? '_' + role + '_' : '_' + role + '_' + number + '_'
}

/** The name of a column of the subquery that gives the columns of several tables: `_issue__title_` */
export function generatedColumnName(tableName: string, columnName: string): string {
    return '_' + tableName + '__' + columnName + '_'
}

/** The name, in a wrapped select, of the value of a column that the wrapper converts: `_raw_title_` */
export function generatedRawColumnName(property: string): string {
    return '_raw_' + property + '_'
}
