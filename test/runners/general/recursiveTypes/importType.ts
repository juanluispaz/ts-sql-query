// The fixture of RecursiveTypes.test.ts: a type alias that refers to itself through import('./m.js').T
export type ByImportType<T> = { readonly [K in keyof T]: import('./importType.js').ByImportType<T[K]> }
