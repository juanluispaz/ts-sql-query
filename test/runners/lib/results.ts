// What a query runner gives, which the runner level doesn't type (unknown): a test reads it through these functions,
// which fail the test when the value isn't of the shape the test expects.

/** The row a query runner gave: an object, keyed by the name of each column */
export function rowOf(value: unknown): { readonly [column: string]: unknown } {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new Error('Not a row: ' + String(value))
    }
    return Object.fromEntries(Object.entries(value))
}

/** The text a query runner gave as the value of a column */
export function textOf(value: unknown): string {
    if (typeof value !== 'string') {
        throw new Error('Not a text: ' + String(value))
    }
    return value
}
