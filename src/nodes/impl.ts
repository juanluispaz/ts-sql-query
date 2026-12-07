/** The key under which an object of the library the user holds keeps its state: see src/CONVENTIONS.md §2 */
export const impl: unique symbol = Symbol('ts-sql-query.impl')

/** An object of the library with its state under `[impl]`; public types never declare it */
export interface HasImpl<I> {
    readonly [impl]: I
}

/**
 * A run-time root as the class a public class extends without TypeScript seeing it (CONVENTIONS §2.8): the public type
 * of a table, view, values or data type doesn't show the root, nor its `[impl]`
 */
export function rootHiddenFromTypeScript<CONSTRUCTOR extends abstract new (...args: never[]) => object>(
    root: abstract new (...args: never[]) => object,
): CONSTRUCTOR {
    return root as unknown as CONSTRUCTOR
}
