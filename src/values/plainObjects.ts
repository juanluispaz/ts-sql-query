/** Whether the value is an object or a function, which can have properties: what a driver or the user gives */
export function isObjectLike(value: unknown): value is object {
    return (typeof value === 'object' && value !== null) || typeof value === 'function'
}

/**
 * The property of the value given by a driver or the user, read as JavaScript reads it (its own or of its prototype);
 * undefined when the value isn't an object or a function
 */
export function propertyOf(value: unknown, name: string): unknown {
    return isObjectLike(value) ? Reflect.get(value, name) : undefined
}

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
