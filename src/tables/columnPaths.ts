import { isTableOrView } from './TableOrViewRoot.js'
import { impl } from '../nodes/impl.js'
import { isColumn } from '../nodes/nodeQuestions.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { isTemporalValue } from '../values/temporal/temporal.js'
import { emptyDictionary, isObjectLike, propertyOf } from '../objects/plainObjects.js'
import type { DBColumn } from './Column.js'

/*
 * The columns of a table, view or values can be grouped in objects:
 *
 *     coords = { lat: this.column('coords_lat', 'double'), lng: this.column('coords_lng', 'double') }
 *
 * The query builders and the SQL builders work with flat names: a column in a group is named by its path, 'coords.lat',
 * the same name a nested property of a select has. These helpers translate between both forms. A table is not always
 * made only of columns (it can have any other property), and the value of a column can be an object too (a type of the user
 * with a json value), so it's always the definition, never the value, that says what is a group.
 * What is a group, and its depth, is the same the types say: see "The run-time twins" in src/complexProjections/README.md.
 */

/** How many groups a column can be nested in */
const maxGroupDepth = 4

/** Whether the value can be a group of columns: an object (not a function) that isn't a column, a table, an array or a date */
export function isColumnsGroupCandidate(value: unknown): value is object {
    if (!isObjectLike(value) || typeof value === 'function') {
        return false
    }
    if (isValueSource(value) || isTableOrView(value) || Array.isArray(value) || value instanceof Date || isTemporalValue(value)) {
        return false
    }
    return true
}

function hasValueSourceInside(value: object, levels: number): boolean {
    for (const property in value) {
        const inner = propertyOf(value, property)
        if (isValueSource(inner)) {
            return true
        }
        if (levels > 1 && isColumnsGroupCandidate(inner) && hasValueSourceInside(inner, levels - 1)) {
            return true
        }
    }
    return false
}

export function isColumnsGroup(value: unknown): boolean {
    return isColumnsGroupCandidate(value) && hasValueSourceInside(value, maxGroupDepth)
}

export interface ColumnsInfo {
    paths: string[]
    // Every group, with the paths of all the columns it has, at any depth
    groups: Map<string, string[]>
}

/**
 * Where a shape, an object of the user, keeps its columns info once computed: in the object itself, hidden (not
 * enumerable, under a symbol). A table, a view or values keeps it in its `[impl]`
 */
const columnsInfoOfShapeKey: unique symbol = Symbol('ts-sql-query.columnsInfoOfShapeKey')

/** The columns info kept in the object under that key, not inherited */
function keptColumnsInfo(object: object, key: symbol): ColumnsInfo | undefined {
    return Object.hasOwn(object, key) ? (object as { [key: symbol]: ColumnsInfo })[key] : undefined
}

/** Keeps the columns info in the object under that key; an object that can't be extended (frozen) keeps nothing */
function keepColumnsInfo(object: object, key: symbol, info: ColumnsInfo): void {
    if (Object.isExtensible(object)) {
        Object.defineProperty(object, key, { value: info })
    }
}

function collectColumnPaths(container: object, prefix: string, depth: number, target: string[]): void {
    for (const property in container) {
        const value = propertyOf(container, property)
        if (isColumn(value)) {
            target.push(prefix + property)
        } else if (depth < maxGroupDepth && isColumnsGroupCandidate(value)) {
            collectColumnPaths(value, prefix + property + '.', depth + 1, target)
        }
    }
}

function infoFromPaths(paths: string[]): ColumnsInfo {
    const groups = new Map<string, string[]>()
    for (let i = 0, length = paths.length; i < length; i++) {
        const path = paths[i]!
        let dot = path.indexOf('.')
        while (dot >= 0) {
            const group = path.substring(0, dot)
            const leafs = groups.get(group)
            if (leafs) {
                leafs.push(path)
            } else {
                groups.set(group, [path])
            }
            dot = path.indexOf('.', dot + 1)
        }
    }
    return { paths, groups }
}

function columnsInfoOf(table: object): ColumnsInfo {
    if (!isTableOrView(table)) {
        return computedColumnsInfoOf(table)
    }
    const tableOrViewImpl = table[impl]
    let result = tableOrViewImpl.columnsInfo
    if (!result) {
        result = computedColumnsInfoOf(table)
        tableOrViewImpl.columnsInfo = result
    }
    return result
}

function computedColumnsInfoOf(table: object): ColumnsInfo {
    const paths: string[] = []
    collectColumnPaths(table, '', 0, paths)
    return infoFromPaths(paths)
}

function shapeInfoOf(shape: object): ColumnsInfo {
    let result = keptColumnsInfo(shape, columnsInfoOfShapeKey)
    if (!result) {
        result = infoFromPaths(Object.getOwnPropertyNames(shape))
        keepColumnsInfo(shape, columnsInfoOfShapeKey, result)
    }
    return result
}

/** The names of the columns of a table, view or values; the ones in a group by its path. */
export function columnPathsOf(table: object): string[] {
    return columnsInfoOf(table).paths
}

/**
 * The object to ask `name in …` when the shape is not set: it answers for each column of the table, by its name or the
 * path of a column in a group, and for each group.
 */
export function tableWithColumnPaths(table: object): object {
    const result = emptyDictionary<true>()
    const info = columnsInfoOf(table)
    const paths = info.paths
    for (let i = 0, length = paths.length; i < length; i++) {
        result[paths[i]!] = true
    }
    for (const group of info.groups.keys()) {
        result[group] = true
    }
    return result
}

function flattenInto(info: ColumnsInfo, values: object, prefix: string, target: Record<string, unknown>): void {
    const properties = Object.getOwnPropertyNames(values)
    for (let i = 0, length = properties.length; i < length; i++) {
        const path = prefix + properties[i]!
        const value = propertyOf(values, properties[i]!)
        const leafs = info.groups.get(path)
        if (!leafs) {
            target[path] = value
        } else if (value === null || value === undefined) {
            // A group without value is every one of its columns without value
            for (let j = 0, length = leafs.length; j < length; j++) {
                target[leafs[j]!] = value
            }
        } else if (typeof value === 'object') {
            flattenInto(info, value, path + '.', target)
        } else {
            target[path] = value // Additional property, as any other in the object that is not a column
        }
    }
}

function flatten<VALUES>(info: ColumnsInfo, values: VALUES): VALUES | Record<string, unknown> {
    if (info.groups.size === 0 || !isObjectLike(values) || typeof values === 'function') {
        return values
    }
    const properties = Object.getOwnPropertyNames(values)
    let hasGroup = false
    for (let i = 0, length = properties.length; i < length; i++) {
        if (info.groups.has(properties[i]!)) {
            hasGroup = true
            break
        }
    }
    if (!hasGroup) {
        return values
    }
    const result: Record<string, unknown> = {}
    flattenInto(info, values, '', result)
    return result
}

/** The values of a set, with the columns in a group by its path. When there is a shape, it says what is a group. */
export function flattenSets<VALUES>(table: object, shape: object | undefined, values: VALUES): VALUES | Record<string, unknown> {
    return flatten(shape ? shapeInfoOf(shape) : columnsInfoOf(table), values)
}

/** The names received by methods like ignoreIfSet or keepOnly: the name of a group is all of its columns. */
export function expandColumnNames(table: object, shape: object | undefined, names: readonly string[]): readonly string[] {
    const info = shape ? shapeInfoOf(shape) : columnsInfoOf(table)
    if (info.groups.size === 0) {
        return names
    }
    const result: string[] = []
    for (let i = 0, length = names.length; i < length; i++) {
        const leafs = info.groups.get(names[i]!)
        if (leafs) {
            result.push(...leafs)
        } else {
            result.push(names[i]!)
        }
    }
    return result
}

function flattenShapeInto(shape: object, prefix: string, target: Record<string, unknown>): void {
    const properties = Object.getOwnPropertyNames(shape)
    for (let i = 0, length = properties.length; i < length; i++) {
        const property = properties[i]!
        const value = propertyOf(shape, property)
        if (isColumnsGroupCandidate(value) && !isColumn(value)) {
            flattenShapeInto(value, prefix + property + '.', target)
        } else {
            target[prefix + property] = value
        }
    }
}

/**
 * A shape with groups, with the properties in a group by its path. The shape is the one the user gives to shapedAs or
 * extendShape, whose types check that its values are names of columns (or columns, in an update)
 */
export function flattenShape<VALUE extends string | DBColumn>(shape: object): { [property: string]: VALUE } {
    if (!shape) {
        return shape
    }
    let flat = shape
    const properties = Object.getOwnPropertyNames(shape)
    for (let i = 0, length = properties.length; i < length; i++) {
        if (isColumnsGroupCandidate(propertyOf(shape, properties[i]!))) {
            const result: Record<string, unknown> = {}
            flattenShapeInto(shape, '', result)
            flat = result
            break
        }
    }
    return flat as { [property: string]: VALUE }
}
