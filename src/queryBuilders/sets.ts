import type { HasIsValue } from '../utils/ITableOrView.js'
import { TsSqlProcessingError } from '../TsSqlError.js'

/*
 * The values to set of an insert or an update, and what its `set*`, `setForAll*`, `ignore*`, `keepOnly` and
 * `disallow*` methods do with them. A method says what it does with a mode, the sum of the flags below: one about the
 * new value (`IF_VALUE`) and at most one about the value already set for the column (the others).
 */

/** The new value is set only when it is a value */
export const IF_VALUE = 1
/** Only a column already set */
export const IF_SET = 2
/** Only a column not set */
export const IF_NOT_SET = 4
/** Only a column already set with a value */
export const IF_HAS_VALUE = 8
/** Only a column not set, or set with no value */
export const IF_HAS_NO_VALUE = 16

type Sets = { [property: string]: any }

/**
 * A copy of the values to set, for a method that changes them: the object is shared with the queries derived from the
 * same one, so it is replaced, never changed in place
 */
export function __copySets(sets: Sets): Sets {
    return Object.assign({}, sets)
}

/** Whether the value already set for the column is the one the mode asks for */
function currentValueMatches(sqlBuilder: HasIsValue, sets: Sets, property: string, mode: number): boolean {
    if (mode & IF_SET) {
        return property in sets
    }
    if (mode & IF_NOT_SET) {
        return !(property in sets)
    }
    if (mode & IF_HAS_VALUE) {
        return sqlBuilder._isValue(sets[property])
    }
    if (mode & IF_HAS_NO_VALUE) {
        return !sqlBuilder._isValue(sets[property])
    }
    return true
}

/** Sets in `sets` the values of `columns` the mode accepts, skipping a property out of the shape, when there is one */
export function __applySets(sqlBuilder: HasIsValue, sets: Sets, shape: Sets | undefined, columns: Sets, mode: number): void {
    const properties = Object.getOwnPropertyNames(columns)
    for (let i = 0, length = properties.length; i < length; i++) {
        const property = properties[i]!
        if (shape && !(property in shape)) {
            // property not in the shape
            continue
        }
        if (!currentValueMatches(sqlBuilder, sets, property, mode)) {
            continue
        }
        const value = columns[property]
        if ((mode & IF_VALUE) && !sqlBuilder._isValue(value)) {
            continue
        }
        sets[property] = value
    }
}

/** `__applySets` on every row, each one looking at its own values for the mode */
export function __applySetsForAll(sqlBuilder: HasIsValue, rows: Sets[], shape: Sets | undefined, columns: Sets, mode: number): void {
    const properties = Object.getOwnPropertyNames(columns)
    for (let i = 0, length = properties.length; i < length; i++) {
        const property = properties[i]!
        if (shape && !(property in shape)) {
            // property not in the shape
            continue
        }
        const value = columns[property]
        if ((mode & IF_VALUE) && !sqlBuilder._isValue(value)) {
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
export function __ignoreSets(sqlBuilder: HasIsValue, sets: Sets, columns: any[], mode: number): void {
    for (let i = 0, length = columns.length; i < length; i++) {
        const column = columns[i]
        if (!currentValueMatches(sqlBuilder, sets, column, mode)) {
            continue
        }
        delete sets[column]
    }
}

/** The columns listed, as the properties of an object, to ask whether one is listed */
export function __listedColumns(columns: any[]): Sets {
    const listed: Sets = {}
    for (let i = 0, length = columns.length; i < length; i++) {
        listed[columns[i]] = true
    }
    return listed
}

/**
 * Removes from `sets` every column not in `kept` (all of them without it) whose value is the one the mode asks for:
 * `keepOnly` and `ignoreAnySetWithNoValue`
 */
export function __keepOnlySets(sqlBuilder: HasIsValue, sets: Sets, kept: Sets | undefined, mode: number): void {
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
export function __disallowSets(sqlBuilder: HasIsValue, error: string | Error, sets: Sets, columns: any[], mode: number, rowIndex: number | undefined): void {
    for (let i = 0, length = columns.length; i < length; i++) {
        const column = columns[i]
        if (currentValueMatches(sqlBuilder, sets, column, mode)) {
            throwDisallowed(error, column, rowIndex)
        }
    }
}

/**
 * Throws the error of `disallowAnyOtherSet` for the first column set that isn't allowed; a property out of the shape
 * isn't a column of the query, and it is skipped
 */
export function __disallowOtherSets(error: string | Error, sets: Sets, shape: Sets, allowed: Sets, rowIndex: number | undefined): void {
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
        (error as any)['disallowedProperty'] = property
        throw error
    }
    if (typeof error === 'string') {
        error = new TsSqlProcessingError({ reason: 'DISALLOWED_BY_QUERY_RULE', message: error, disallowedProperty: property, disallowedRowIndex: rowIndex }, error)
    }
    (error as any)['disallowedProperty'] = property;
    (error as any)['disallowedIndex'] = rowIndex
    throw error
}
