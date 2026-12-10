import type { SqlBuilderForWalks } from '../sqlBuilders/SqlBuilder.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { isObjectLike } from '../objects/plainObjects.js'

// See README.md, "The values to set (`sets.ts`)"

export const IF_VALUE = 1
export const IF_SET = 2
export const IF_NOT_SET = 4
export const IF_HAS_VALUE = 8
export const IF_HAS_NO_VALUE = 16

export type Sets = { [property: string]: unknown }

/** Whether the values given to set (an object of the user, or the result of flattening it) can be read as sets */
export function isSets(values: unknown): values is Sets {
    return isObjectLike(values)
}

export function copySets(sets: Sets): Sets {
    return Object.assign({}, sets)
}

/** Whether the value already set for the column is the one the mode asks for */
function currentValueMatches(sqlBuilder: SqlBuilderForWalks, sets: Sets, property: string, mode: number): boolean {
    if (mode & IF_SET) {
        return property in sets
    }
    if (mode & IF_NOT_SET) {
        return !(property in sets)
    }
    if (mode & IF_HAS_VALUE) {
        return sqlBuilder.isValue(sets[property])
    }
    if (mode & IF_HAS_NO_VALUE) {
        return !sqlBuilder.isValue(sets[property])
    }
    return true
}

/** Sets in `sets` the values of `columns` the mode accepts, skipping a property out of the shape, when there is one */
export function applySets(sqlBuilder: SqlBuilderForWalks, sets: Sets, shape: object | undefined, columns: Sets, mode: number): void {
    const properties = Object.getOwnPropertyNames(columns)
    for (let i = 0, length = properties.length; i < length; i++) {
        const property = properties[i]!
        if (shape && !(property in shape)) {
            continue
        }
        if (!currentValueMatches(sqlBuilder, sets, property, mode)) {
            continue
        }
        const value = columns[property]
        if (mode & IF_VALUE && !sqlBuilder.isValue(value)) {
            continue
        }
        sets[property] = value
    }
}

/** `applySets` on every row, each one looking at its own values for the mode */
export function applySetsForAll(sqlBuilder: SqlBuilderForWalks, rows: Sets[], shape: object | undefined, columns: Sets, mode: number): void {
    const properties = Object.getOwnPropertyNames(columns)
    for (let i = 0, length = properties.length; i < length; i++) {
        const property = properties[i]!
        if (shape && !(property in shape)) {
            continue
        }
        const value = columns[property]
        if (mode & IF_VALUE && !sqlBuilder.isValue(value)) {
            continue
        }
        for (let j = 0, rowsLength = rows.length; j < rowsLength; j++) {
            const row = rows[j]!
            if (!currentValueMatches(sqlBuilder, row, property, mode)) {
                continue
            }
            row[property] = value
        }
    }
}

/** Removes from `sets` the columns listed whose value is the one the mode asks for */
export function ignoreSets(sqlBuilder: SqlBuilderForWalks, sets: Sets, columns: readonly string[], mode: number): void {
    for (let i = 0, length = columns.length; i < length; i++) {
        const column = columns[i]!
        if (!currentValueMatches(sqlBuilder, sets, column, mode)) {
            continue
        }
        delete sets[column]
    }
}

/** The columns listed, as the properties of an object, to ask whether one is listed */
export function listedColumns(columns: readonly string[]): Sets {
    const listed: Sets = {}
    for (let i = 0, length = columns.length; i < length; i++) {
        listed[columns[i]!] = true
    }
    return listed
}

/**
 * Removes from `sets` every column not in `kept` (all of them without it) whose value is the one the mode asks for:
 * `keepOnly` and `ignoreAnySetWithNoValue`
 */
export function keepOnlySets(sqlBuilder: SqlBuilderForWalks, sets: Sets, kept: Sets | undefined, mode: number): void {
    const properties = Object.getOwnPropertyNames(sets)
    for (let i = 0, length = properties.length; i < length; i++) {
        const property = properties[i]!
        if (kept && kept[property]) {
            continue
        }
        if (!currentValueMatches(sqlBuilder, sets, property, mode)) {
            continue
        }
        delete sets[property]
    }
}

/**
 * Throws the error of a `disallow*` method for the first column listed whose value is the one the mode asks for; with
 * the index of the row in a multiple insert
 */
export function disallowSets(
    sqlBuilder: SqlBuilderForWalks,
    error: string | Error,
    sets: Sets,
    columns: readonly string[],
    mode: number,
    rowIndex: number | undefined,
): void {
    for (let i = 0, length = columns.length; i < length; i++) {
        const column = columns[i]!
        if (currentValueMatches(sqlBuilder, sets, column, mode)) {
            throwDisallowed(error, column, rowIndex)
        }
    }
}

/**
 * Throws the error of `disallowAnyOtherSet` for the first column set that isn't allowed; a property out of the shape
 * isn't a column of the query, and it is skipped
 */
export function disallowOtherSets(error: string | Error, sets: Sets, shape: object, allowed: Sets, rowIndex: number | undefined): void {
    const properties = Object.getOwnPropertyNames(sets)
    for (let i = 0, length = properties.length; i < length; i++) {
        const property = properties[i]!
        if (!(property in shape)) {
            continue
        }
        if (!allowed[property]) {
            throwDisallowed(error, property, rowIndex)
        }
    }
}

function throwDisallowed(error: string | Error, property: string, rowIndex: number | undefined): never {
    if (rowIndex === undefined) {
        if (typeof error === 'string') {
            error = new TsSqlProcessingError({ reason: 'DISALLOWED_BY_QUERY_RULE', message: error, disallowedProperty: property }, error)
        }
        throw Object.assign(error, { disallowedProperty: property })
    }
    if (typeof error === 'string') {
        error = new TsSqlProcessingError(
            { reason: 'DISALLOWED_BY_QUERY_RULE', message: error, disallowedProperty: property, disallowedRowIndex: rowIndex },
            error,
        )
    }
    throw Object.assign(error, { disallowedProperty: property, disallowedIndex: rowIndex })
}
