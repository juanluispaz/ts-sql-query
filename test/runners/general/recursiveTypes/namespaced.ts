// The fixture of RecursiveTypes.test.ts: a cycle of aliases through a namespace imported (m.T), with namespacedBack.ts
import type * as back from './namespacedBack.js'

export type ByNamespace<T> = T extends readonly (infer E)[] ? back.Back<E> : T
