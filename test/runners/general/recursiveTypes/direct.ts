// The fixture of RecursiveTypes.test.ts: a type alias that refers to itself by its name
export type Direct<T> = { readonly [K in keyof T]: Direct<T[K]> }
