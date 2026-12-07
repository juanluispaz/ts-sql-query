import { paramsReadByTheDriver } from '../queryRunnerParams.js'

/**
 * A param as better-sqlite3, node:sqlite and sqlite-wasm receive it: they reject a JavaScript boolean, so it goes as 1
 * or 0, the value SQLite stores for it (bun:sqlite and Bun SQL bind a boolean as 1 or 0 themselves)
 */
function sqliteDriverValue(value: unknown): unknown {
    return typeof value === 'boolean' ? Number(value) : value
}

/**
 * The params as better-sqlite3, node:sqlite and sqlite-wasm receive them (sqliteDriverValue). The params of the query
 * keep the value the connection handed; a copy is returned when a value changes.
 */
export function sqliteDriverParams(params: readonly unknown[]): unknown[] {
    let result: unknown[] | undefined = undefined
    for (let i = 0, length = params.length; i < length; i++) {
        const value = params[i]
        const driverValue = sqliteDriverValue(value)
        if (driverValue === value) {
            continue
        }
        if (!result) {
            result = params.slice()
        }
        result[i] = driverValue
    }
    return result ?? paramsReadByTheDriver(params)
}

/** The params as sqliteDriverParams gives them, in an object keyed by their number from 1 */
export function sqliteDriverParamsByNumber(params: readonly unknown[]): Record<number, unknown> {
    const result: Record<number, unknown> = {}
    for (let i = 0, length = params.length; i < length; i++) {
        result[i + 1] = sqliteDriverValue(params[i])
    }
    return result
}
