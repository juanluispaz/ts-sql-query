/**
 * Whether the value is a plain object, like a row, a group of columns or the operators of a filter: an object whose
 * prototype is Object.prototype or null (`{}`, `Object.create(null)`). It reads only the prototype of the value, never
 * one of its properties
 */
export function isPlainObject(value: unknown): value is object {
    if (value === null || typeof value !== 'object') {
        return false
    }
    const prototype: unknown = Object.getPrototypeOf(value)
    return prototype === Object.prototype || prototype === null
}
