import { isObjectLike, isPlainObject, propertyOf } from '../values/plainObjects.js'

/**
 * The value written for the message of an error: a text as it is; a number, a bigint, a boolean, null or undefined as
 * JavaScript writes them; a plain object or an array as its JSON; another object by its own `toString` (a `Date`, a
 * Temporal value), else by the name of its class, never `[object Object]`. What is longer than 100 characters is cut
 * there, followed by `…` and its length: `aaa… (2000 characters)`
 */
export function valueForMessage(value: unknown): string {
    if (typeof value === 'string') {
        return shortenedForMessage(value)
    }
    if (typeof value === 'function') {
        return shortenedForMessage('function ' + (value.name || '(anonymous)'))
    }
    if (!isObjectLike(value)) {
        return shortenedForMessage(String(value))
    }
    if (Array.isArray(value) || isPlainObject(value)) {
        try {
            const json: unknown = JSON.stringify(value, jsonOfBigint)
            if (typeof json === 'string') {
                return shortenedForMessage(json)
            }
        } catch {
            // A cycle: the name of its class says what it is
        }
    }
    const toString = propertyOf(value, 'toString')
    if (typeof toString === 'function' && toString !== Object.prototype.toString && toString !== Array.prototype.toString) {
        const text: unknown = Reflect.apply(toString, value, [])
        if (typeof text === 'string') {
            return shortenedForMessage(text)
        }
    }
    const constructor = propertyOf(value, 'constructor')
    const className = typeof constructor === 'function' ? constructor.name : ''
    return shortenedForMessage(className ? 'an object of the class ' + className : 'an object')
}

const MAXIMUM_LENGTH_IN_MESSAGE = 100

function shortenedForMessage(text: string): string {
    if (text.length <= MAXIMUM_LENGTH_IN_MESSAGE) {
        return text
    }
    let end = MAXIMUM_LENGTH_IN_MESSAGE
    const lastCode = text.charCodeAt(end - 1)
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
        // Half of a character outside the basic plane: cut before it
        end--
    }
    return text.slice(0, end) + '… (' + text.length + ' characters)'
}

function jsonOfBigint(_key: string, value: unknown): unknown {
    return typeof value === 'bigint' ? value.toString() : value
}
