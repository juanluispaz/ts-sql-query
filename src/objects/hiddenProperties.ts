/**
 * What the library keeps under a symbol of its own on an object that isn't of the library (a SQL data type, a type
 * adapter, a query runner, the connection of a driver, a class): a cache or a mark (CONVENTIONS §4.3). Its type is the
 * one the module of the symbol keeps there, which the type of the object doesn't declare; undefined when nothing is kept.
 * Read as JavaScript reads it (its own or of its prototype): where a prototype could mislead, the caller asks
 * Object.hasOwn first.
 */
export function hiddenOf<T>(holder: object, key: symbol): T | undefined {
    return (holder as { readonly [key: symbol]: T | undefined })[key]
}
