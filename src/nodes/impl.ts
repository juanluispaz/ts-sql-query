/** The key under which an object of the library the user holds keeps its state: see src/CONVENTIONS.md §2 */
export const impl: unique symbol = Symbol('ts-sql-query.impl')

/** An object of the library with its state under `[impl]`; public types never declare it */
export interface HasImpl<I> {
    readonly [impl]: I
}
