import { isObjectLike, isPlainObject, propertyOf } from '../objects/plainObjects.js'

/**
 * The value written for the message of an error: a text as it is; a number, a bigint, a boolean, null or undefined as
 * JavaScript writes them; a plain object or an array as its JSON; another object by its own `toString` (a `Date`, a
 * Temporal value), else by the name of its class, never `[object Object]`. What is longer than 100 characters (code
 * points, not UTF-16 units) is cut there, followed by `…` and its length: `aaa… (2000 characters)`. It never throws: an
 * object whose `toString`, getters or proxy traps throw is written by the name of its class, or as `an object`
 */
export function valueForMessage(value: unknown): string {
    if (typeof value === 'string') {
        return shortenedForMessage(value)
    }
    if (!isObjectLike(value)) {
        return shortenedForMessage(String(value))
    }
    try {
        return shortenedForMessage(textOfObject(value))
    } catch {
        return shortenedForMessage(classNameOf(value))
    }
}

function textOfObject(value: object): string {
    if (typeof value === 'function') {
        const name: unknown = value.name
        return 'function ' + (typeof name === 'string' && name ? name : '(anonymous)')
    }
    if (Array.isArray(value) || isPlainObject(value)) {
        try {
            const json: unknown = JSON.stringify(value, jsonOfBigint)
            if (typeof json === 'string') {
                return json
            }
        } catch {
            // A cycle, or a toJSON or a getter that throws: what follows says what it is
        }
    }
    const toString = propertyOf(value, 'toString')
    if (typeof toString === 'function' && toString !== Object.prototype.toString && toString !== Array.prototype.toString) {
        const text: unknown = Reflect.apply(toString, value, [])
        if (typeof text === 'string') {
            return text
        }
    }
    return classNameOf(value)
}

function classNameOf(value: object): string {
    try {
        const constructor = propertyOf(value, 'constructor')
        const className: unknown = typeof constructor === 'function' ? constructor.name : ''
        if (typeof className === 'string' && className) {
            return 'an object of the class ' + className
        }
    } catch {
        // A revoked proxy or a constructor getter that throws: nothing says more than the last resort
    }
    return 'an object'
}

const MAXIMUM_LENGTH_IN_MESSAGE = 100

function shortenedForMessage(text: string): string {
    if (text.length <= MAXIMUM_LENGTH_IN_MESSAGE) {
        return text
    }
    let end = -1
    let characters = 0
    for (let i = 0, length = text.length; i < length; i++) {
        if (characters === MAXIMUM_LENGTH_IN_MESSAGE) {
            end = i
        }
        const code = text.charCodeAt(i)
        if (code >= 0xd800 && code <= 0xdbff && i + 1 < length) {
            const next = text.charCodeAt(i + 1)
            if (next >= 0xdc00 && next <= 0xdfff) {
                i++
            }
        }
        characters++
    }
    if (end < 0) {
        return text
    }
    return text.slice(0, end) + '… (' + characters + ' characters)'
}

function jsonOfBigint(_key: string, value: unknown): unknown {
    return typeof value === 'bigint' ? value.toString() : value
}
