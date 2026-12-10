import { isTableOrView } from './TableOrViewRoot.js'
import { isColumnsGroup } from './columnPaths.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import { asNodeValueSource } from '../nodes/ValueSourceNode.js'
import { impl } from '../nodes/impl.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import type { FlatQueryColumns, QueryColumns, SqlBuilderForWalks } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView } from './TableOrViewLike.js'
import type { DBColumn } from './Column.js'
import type { Search, TablesOfTheWalk, ColumnsOfTheWalk, ReferencesToTheSelect } from '../nodes/queryPart.js'
import { isPlainObject } from '../objects/plainObjects.js'

export function getQueryColumn(columns: QueryColumns, prop: string): AnyValueSource | undefined {
    const propName = prop
    let valueSource = columns[propName]
    if (valueSource) {
        if (isValueSource(valueSource)) {
            return valueSource
        } else {
            return undefined
        }
    }

    const route = propName.split('.')
    valueSource = columns
    for (let i = 0, length = route.length; valueSource && i < length; i++) {
        if (isValueSource(valueSource)) {
            return undefined
        }
        const currentProp = route[i]!
        valueSource = valueSource[currentProp]
    }
    if (isValueSource(valueSource)) {
        return valueSource
    } else {
        return undefined
    }
}

export function flattenQueryColumns(columns: QueryColumns, target: FlatQueryColumns, prefix: string) {
    for (const prop in columns) {
        const column = columns[prop]!
        if (isUsableValueSource(column)) {
            const name = prefix + prop
            if (Object.hasOwn(target, name)) {
                throw new TsSqlProcessingError(
                    { reason: 'INTERNAL', internalErrorType: 'repeated column', columnPath: name },
                    "The column '" +
                        name +
                        "' appears twice in the result of the query: a property whose name contains a dot is the same result column as the property it names inside a nested object (`{ 'a.b': ... }` and `{ a: { b: ... } }` are both 'a.b'); rename one of them",
                )
            }
            target[name] = column
        } else if (isUsableValue(column, columns)) {
            flattenQueryColumns(column, target, prefix + prop + '.')
        }
    }
}

/** The position, from 1, of a column of the select in the select list (the order of `flattenQueryColumns`), or 0 when it isn't there */
export function queryColumnPosition(columns: QueryColumns, name: string): number {
    const result = queryColumnPositionFrom(columns, name, '', 0)
    return result > 0 ? result : 0
}

// The position of the column when it is found; otherwise, minus the number of columns walked
function queryColumnPositionFrom(columns: QueryColumns, name: string, prefix: string, walked: number): number {
    for (const prop in columns) {
        const column = columns[prop]!
        if (isUsableValueSource(column)) {
            walked++
            if (prefix + prop === name) {
                return walked
            }
        } else if (isUsableValue(column, columns)) {
            const result = queryColumnPositionFrom(column, name, prefix + prop + '.', walked)
            if (result > 0) {
                return result
            }
            walked = -result
        }
    }
    return -walked
}

export function isAllowedQueryColumns(columns: QueryColumns, sqlBuilder: SqlBuilderForWalks, referencesToTheSelect: ReferencesToTheSelect) {
    for (const prop in columns) {
        const column = columns[prop]!
        if (isUsableValueSource(column)) {
            const result = asNodeValueSource(column)[impl].isAllowed(sqlBuilder, referencesToTheSelect)
            if (!result) {
                return false
            }
        } else if (isUsableValue(column, columns)) {
            const result = isAllowedQueryColumns(column, sqlBuilder, referencesToTheSelect)
            if (!result) {
                return false
            }
        }
    }
    return true
}

export function queryColumnsContain(columns: QueryColumns, sqlBuilder: SqlBuilderForWalks, search: Search): boolean {
    for (const prop in columns) {
        const column = columns[prop]!
        if (isUsableValueSource(column)) {
            if (asNodeValueSource(column)[impl].contains(sqlBuilder, search)) {
                return true
            }
        } else if (isUsableValue(column, columns)) {
            if (queryColumnsContain(column, sqlBuilder, search)) {
                return true
            }
        }
    }
    return false
}

/** The property is a value source of the projection: the usable values of `isUsableValue` that are value sources */
export function isUsableValueSource(value: unknown): value is AnyValueSource {
    return isValueSource(value)
}

/** An object whose properties are columns, groups of columns or objects of a projection: a table or view, a group, a projection */
export type ColumnsObject = { readonly [property: string]: unknown }

export function isUsableValue(value: unknown, columns: object): value is AnyValueSource | ColumnsObject {
    if (!value) {
        return false
    }
    if (typeof value !== 'object') {
        return false
    }
    if (isValueSource(value)) {
        return true
    }
    if (isTableOrView(value)) {
        return true
    }
    if (isPlainObject(value) && !isTableOrView(columns)) {
        return true // An object of a projection, which can hold a table
    }
    return isColumnsGroup(value)
}

// The walks over the columns of a query: its projection or its returning

export function getOldValueOfColumns(sqlBuilder: SqlBuilderForWalks, columns: QueryColumns | undefined): AnyTableOrView | undefined {
    for (const property in columns) {
        const column = columns[property]!
        if (isUsableValueSource(column)) {
            const oldValues = asNodeValueSource(column)[impl].getOldValues(sqlBuilder)
            if (oldValues) {
                return oldValues
            }
        } else if (isUsableValue(column, columns)) {
            const oldValues = getOldValueOfColumns(sqlBuilder, column)
            if (oldValues) {
                return oldValues
            }
        }
    }
    return undefined
}

export function getValuesForInsertOfColumns(
    sqlBuilder: SqlBuilderForWalks,
    columns: { readonly [property: string]: unknown } | undefined,
): AnyTableOrView | undefined {
    for (const property in columns) {
        const column = columns[property]
        if (isValueSource(column)) {
            const oldValues = asNodeValueSource(column)[impl].getValuesForInsert(sqlBuilder)
            if (oldValues) {
                return oldValues
            }
        }
    }
    return undefined
}

export function registerTableOrViewOfColumns(
    sqlBuilder: SqlBuilderForWalks,
    columns: QueryColumns | undefined,
    requiredTablesOrViews: Set<AnyTableOrView>,
    tablesOfTheWalk: TablesOfTheWalk,
) {
    for (const property in columns) {
        const column = columns[property]!
        if (isUsableValueSource(column)) {
            asNodeValueSource(column)[impl].registerTableOrView(sqlBuilder, requiredTablesOrViews, tablesOfTheWalk)
        } else if (isUsableValue(column, columns)) {
            registerTableOrViewOfColumns(sqlBuilder, column, requiredTablesOrViews, tablesOfTheWalk)
        }
    }
}

export function addWithsOfColumns(sqlBuilder: SqlBuilderForWalks, columns: QueryColumns | undefined, withs: AnyTableOrView[]) {
    for (const property in columns) {
        const column = columns[property]!
        if (isUsableValueSource(column)) {
            asNodeValueSource(column)[impl].addWiths(sqlBuilder, withs)
        } else if (isUsableValue(column, columns)) {
            addWithsOfColumns(sqlBuilder, column, withs)
        }
    }
}

export function registerRequiredColumnOfColumns(
    sqlBuilder: SqlBuilderForWalks,
    columns: QueryColumns | undefined,
    requiredColumns: Set<DBColumn>,
    newOnly: Set<AnyTableOrView>,
    columnsOfTheWalk: ColumnsOfTheWalk,
) {
    for (const property in columns) {
        const column = columns[property]!
        if (isUsableValueSource(column)) {
            asNodeValueSource(column)[impl].registerRequiredColumn(sqlBuilder, requiredColumns, newOnly, columnsOfTheWalk)
        } else if (isUsableValue(column, columns)) {
            registerRequiredColumnOfColumns(sqlBuilder, column, requiredColumns, newOnly, columnsOfTheWalk)
        }
    }
}
