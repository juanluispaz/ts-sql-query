/** Whether the value is an object or a function, which can have properties: what a driver or the user gives */
export function isObjectLike<T>(value: T): value is T & object {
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
 * An object without a prototype and without properties, to fill as a dictionary: no key answers in it but the ones
 * written (not `constructor` nor `toString` of Object.prototype). Without entries it is a dictionary of any type
 */
export function emptyDictionary<T>(): { [key: string]: T } {
    return Object.create(null) as { [key: string]: T }
}

/**
 * Whether the value is a plain object, like a row, a group of columns or the operators of a filter: an object whose
 * prototype is Object.prototype or null (`{}`, `Object.create(null)`). It reads only the prototype of the value, never
 * one of its properties
 */
export function isPlainObject(value: unknown): value is object {
    if (!isObjectLike(value)) {
        return false
    }
    const prototype: unknown = Object.getPrototypeOf(value)
    return prototype === Object.prototype || prototype === null
}
