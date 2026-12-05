import type { HasIsValue } from '../utils/ITableOrView.js'
import { __aggregationOfThisQueryOnly } from '../utils/queryDataDiscovery.js'
import { __isTableOrView } from '../internal/TableOrViewRoot.js'
import { __isColumnsGroup } from '../utils/columnPaths.js'
import { TsSqlProcessingError } from '../TsSqlError.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import { __asNodeValueSource, isValueSource } from '../typeSystem/valueSourceFactory.js'
import type { FlatQueryColumns, QueryColumns } from './SqlBuilder.js'

export function getQueryColumn(columns: QueryColumns, prop: string): AnyValueSource | undefined {
    const propName = prop as string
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
    for (let prop in columns) {
        const column = columns[prop]!
        if (!isUsableValue(prop, column, columns)) {
            continue
        }
        if (isValueSource(column)) {
            const name = prefix + prop
            if (Object.hasOwn(target, name)) {
                throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'repeated column', columnPath: name }, "The column '" + name + "' appears twice in the result of the query: a property whose name contains a dot is the same result column as the property it names inside a nested object (`{ 'a.b': ... }` and `{ a: { b: ... } }` are both 'a.b'); rename one of them")
            }
            target[name] = column
        } else {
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
    for (let prop in columns) {
        const column = columns[prop]!
        if (!isUsableValue(prop, column, columns)) {
            continue
        }
        if (isValueSource(column)) {
            walked++
            if (prefix + prop === name) {
                return walked
            }
        } else {
            const result = queryColumnPositionFrom(column, name, prefix + prop + '.', walked)
            if (result > 0) {
                return result
            }
            walked = -result
        }
    }
    return -walked
}

export function isAllowedQueryColumns(columns: QueryColumns, sqlBuilder: HasIsValue) {
    for (let prop in columns) {
        const column = columns[prop]!
        if (!isUsableValue(prop, column, columns)) {
            continue
        }
        if (isValueSource(column)) {
            const result = __asNodeValueSource(column).__isAllowed(sqlBuilder)
            if (!result) {
                return false
            }
        } else {
            const result = isAllowedQueryColumns(column, sqlBuilder)
            if (!result) {
                return false
            }
        }
    }
    return true
}

export function hasAggregationQueryColumns(columns: QueryColumns, sqlBuilder: HasIsValue): boolean {
    for (let prop in columns) {
        const column = columns[prop]!
        if (!isUsableValue(prop, column, columns)) {
            continue
        }
        if (isValueSource(column)) {
            if (__asNodeValueSource(column).__hasAggregation(sqlBuilder)) {
                return true
            }
        } else {
            if (hasAggregationQueryColumns(column, sqlBuilder)) {
                return true
            }
        }
    }
    return false
}

/** Whether a column of the select is an aggregate of the select itself, not only of a subquery inside it */
export function hasAggregationOfThisQueryColumns(columns: QueryColumns, sqlBuilder: HasIsValue): boolean {
    return hasAggregationQueryColumns(columns, __aggregationOfThisQueryOnly(sqlBuilder))
}

export function isUsableValue(prop: string, value: any, columns: QueryColumns) {
    if (prop.startsWith('__')) {
        return false
    }
    if (!value) {
        return false
    }
    if (typeof value !== 'object') {
        return false
    }
    if (isValueSource(value)) {
        return true
    }
    if (__isTableOrView(value)) {
        return true
    }
    if (value.constructor === Object && !__isTableOrView(columns)) {
        return true // An object of a projection, which can hold a table
    }
    return __isColumnsGroup(value)
}
