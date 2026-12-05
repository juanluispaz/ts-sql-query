/*
 * Hidden properties: a value kept under a symbol in an object, out of a listing, a spread and JSON.stringify. The context
 * of a query (internal/QueryContextImpl.ts) is kept this way on its params; the error mappers keep what they read of an
 * error this way on it.
 */

/** Keeps a value under that key in the object, as a hidden property: out of a listing, a spread and JSON.stringify */
export function setMetadata(target: object, key: symbol, value: unknown): void {
    Object.defineProperty(target, key, { value, writable: true, enumerable: false, configurable: true })
}
