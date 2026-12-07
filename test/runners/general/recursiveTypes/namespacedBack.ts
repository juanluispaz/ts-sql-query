// The fixture of RecursiveTypes.test.ts: the other half of the cycle of namespaced.ts
import type * as namespaced from './namespaced.js'

export type Back<T> = readonly namespaced.ByNamespace<T>[]
