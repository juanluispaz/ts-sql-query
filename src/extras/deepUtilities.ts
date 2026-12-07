import type { TerminalValue } from '../vocabulary/objectTypes.js'
import { isObjectLike, propertyOf } from '../objects/plainObjects.js'

/**
 * Union of every legal dotted path of `MODEL` (the deep analogue of `keyof MODEL`).
 *
 * For `{ id: number; org?: { id: number; name: string } }` it yields
 * `'id' | 'org' | 'org.id' | 'org.name'`. The paths go up to 5 levels deep, the deepest
 * nesting of a complex projection, built level by level with no recursion, so a model that
 * refers to itself gives its paths up to that depth.
 */
export type DeepPickPaths<MODEL> = DeepPickPaths1<MODEL>
type DeepPickPaths1<MODEL> =
    NonNullable<MODEL> extends TerminalValue
        ? never
        : {
              [K in keyof NonNullable<MODEL> & string]: NonNullable<NonNullable<MODEL>[K]> extends TerminalValue
                  ? K
                  : K | `${K}.${DeepPickPaths2<NonNullable<NonNullable<MODEL>[K]>> & string}`
          }[keyof NonNullable<MODEL> & string]
type DeepPickPaths2<MODEL> =
    NonNullable<MODEL> extends TerminalValue
        ? never
        : {
              [K in keyof NonNullable<MODEL> & string]: NonNullable<NonNullable<MODEL>[K]> extends TerminalValue
                  ? K
                  : K | `${K}.${DeepPickPaths3<NonNullable<NonNullable<MODEL>[K]>> & string}`
          }[keyof NonNullable<MODEL> & string]
type DeepPickPaths3<MODEL> =
    NonNullable<MODEL> extends TerminalValue
        ? never
        : {
              [K in keyof NonNullable<MODEL> & string]: NonNullable<NonNullable<MODEL>[K]> extends TerminalValue
                  ? K
                  : K | `${K}.${DeepPickPaths4<NonNullable<NonNullable<MODEL>[K]>> & string}`
          }[keyof NonNullable<MODEL> & string]
type DeepPickPaths4<MODEL> =
    NonNullable<MODEL> extends TerminalValue
        ? never
        : {
              [K in keyof NonNullable<MODEL> & string]: NonNullable<NonNullable<MODEL>[K]> extends TerminalValue
                  ? K
                  : K | `${K}.${DeepPickPaths5<NonNullable<NonNullable<MODEL>[K]>> & string}`
          }[keyof NonNullable<MODEL> & string]
type DeepPickPaths5<MODEL> =
    NonNullable<MODEL> extends TerminalValue
        ? never
        : {
              [K in keyof NonNullable<MODEL> & string]: NonNullable<NonNullable<MODEL>[K]> extends TerminalValue ? K : K
          }[keyof NonNullable<MODEL> & string]

// What a nested path can't narrow: the null a property may hold
type DeepNullOf<MODEL, K extends keyof MODEL> = Extract<MODEL[K], null>

type DeepPickHead<PATH extends string> = PATH extends `${infer HEAD}.${string}` ? HEAD : PATH
type DeepPickTail<PATH extends string, KEY extends string> = PATH extends `${KEY}.${infer REST}` ? REST : never

/**
 * The nested shape of `MODEL` keeping only the selected dotted `PATHS` (the deep
 * analogue of `Pick<MODEL, KEYS>`). Selecting a whole object (`'org'`) keeps it intact;
 * selecting a leaf (`'org.name'`) narrows the inner object. Top-level optionality of
 * `MODEL` is preserved, exactly like `Pick`.
 */
export type DeepPick<MODEL, PATHS extends string> = DeepPick1<MODEL, PATHS>
type DeepPick1<MODEL, PATHS extends string> = {
    [K in keyof MODEL as K extends string ? (K extends DeepPickHead<PATHS> ? K : never) : never]: [DeepPickTail<PATHS, Extract<K, string>>] extends [never]
        ? MODEL[K]
        : Extract<K, string> extends PATHS
          ? MODEL[K]
          : DeepPick2<NonNullable<MODEL[K]>, DeepPickTail<PATHS, Extract<K, string>>> | DeepNullOf<MODEL, K>
}
type DeepPick2<MODEL, PATHS extends string> = {
    [K in keyof MODEL as K extends string ? (K extends DeepPickHead<PATHS> ? K : never) : never]: [DeepPickTail<PATHS, Extract<K, string>>] extends [never]
        ? MODEL[K]
        : Extract<K, string> extends PATHS
          ? MODEL[K]
          : DeepPick3<NonNullable<MODEL[K]>, DeepPickTail<PATHS, Extract<K, string>>> | DeepNullOf<MODEL, K>
}
type DeepPick3<MODEL, PATHS extends string> = {
    [K in keyof MODEL as K extends string ? (K extends DeepPickHead<PATHS> ? K : never) : never]: [DeepPickTail<PATHS, Extract<K, string>>] extends [never]
        ? MODEL[K]
        : Extract<K, string> extends PATHS
          ? MODEL[K]
          : DeepPick4<NonNullable<MODEL[K]>, DeepPickTail<PATHS, Extract<K, string>>> | DeepNullOf<MODEL, K>
}
type DeepPick4<MODEL, PATHS extends string> = {
    [K in keyof MODEL as K extends string ? (K extends DeepPickHead<PATHS> ? K : never) : never]: [DeepPickTail<PATHS, Extract<K, string>>] extends [never]
        ? MODEL[K]
        : Extract<K, string> extends PATHS
          ? MODEL[K]
          : DeepPick5<NonNullable<MODEL[K]>, DeepPickTail<PATHS, Extract<K, string>>> | DeepNullOf<MODEL, K>
}
type DeepPick5<MODEL, PATHS extends string> = {
    [K in keyof MODEL as K extends string ? (K extends DeepPickHead<PATHS> ? K : never) : never]: [DeepPickTail<PATHS, Extract<K, string>>] extends [never]
        ? MODEL[K]
        : Extract<K, string> extends PATHS
          ? MODEL[K]
          : MODEL[K]
}

type DeepOmitWholeKeys<PATHS extends string> = PATHS extends `${string}.${string}` ? never : PATHS

/**
 * The nested shape of `MODEL` with the selected dotted `PATHS` removed (the deep
 * analogue of `Omit<MODEL, KEYS>`). Omitting a whole object (`'org'`) drops it entirely;
 * omitting a leaf (`'org.name'`) keeps the inner object and removes only that property.
 * Top-level optionality of `MODEL` is preserved, exactly like `Omit`.
 */
export type DeepOmit<MODEL, PATHS extends string> = DeepOmit1<MODEL, PATHS>
type DeepOmit1<MODEL, PATHS extends string> = {
    [K in keyof MODEL as Extract<K, string> extends DeepOmitWholeKeys<PATHS> ? never : K]: [DeepPickTail<PATHS, Extract<K, string>>] extends [never]
        ? MODEL[K]
        : DeepOmit2<NonNullable<MODEL[K]>, DeepPickTail<PATHS, Extract<K, string>>> | DeepNullOf<MODEL, K>
}
type DeepOmit2<MODEL, PATHS extends string> = {
    [K in keyof MODEL as Extract<K, string> extends DeepOmitWholeKeys<PATHS> ? never : K]: [DeepPickTail<PATHS, Extract<K, string>>] extends [never]
        ? MODEL[K]
        : DeepOmit3<NonNullable<MODEL[K]>, DeepPickTail<PATHS, Extract<K, string>>> | DeepNullOf<MODEL, K>
}
type DeepOmit3<MODEL, PATHS extends string> = {
    [K in keyof MODEL as Extract<K, string> extends DeepOmitWholeKeys<PATHS> ? never : K]: [DeepPickTail<PATHS, Extract<K, string>>] extends [never]
        ? MODEL[K]
        : DeepOmit4<NonNullable<MODEL[K]>, DeepPickTail<PATHS, Extract<K, string>>> | DeepNullOf<MODEL, K>
}
type DeepOmit4<MODEL, PATHS extends string> = {
    [K in keyof MODEL as Extract<K, string> extends DeepOmitWholeKeys<PATHS> ? never : K]: [DeepPickTail<PATHS, Extract<K, string>>] extends [never]
        ? MODEL[K]
        : DeepOmit5<NonNullable<MODEL[K]>, DeepPickTail<PATHS, Extract<K, string>>> | DeepNullOf<MODEL, K>
}
type DeepOmit5<MODEL, PATHS extends string> = {
    [K in keyof MODEL as Extract<K, string> extends DeepOmitWholeKeys<PATHS> ? never : K]: [DeepPickTail<PATHS, Extract<K, string>>] extends [never]
        ? MODEL[K]
        : MODEL[K]
}

/**
 * Returns a new object keeping only the properties of `obj` selected by `paths` (dotted
 * paths into nested objects, e.g. `'org.name'`). Intermediate objects are created as
 * needed; an intermediate value that is `null` is kept, and a path through an `undefined`
 * or absent one is skipped.
 */
export function deepPick<TYPE extends object, PATHS extends DeepPickPaths<TYPE>>(obj: TYPE, paths: readonly PATHS[]): DeepPick<TYPE, PATHS> {
    if (!obj) {
        return obj
    }
    const result: Record<string, unknown> = {}
    if (!paths) {
        return deepPickedAs(result)
    }

    for (let i = 0, length = paths.length; i < length; i++) {
        const path = paths[i]!
        if (isUnderAnotherPath(path, paths)) {
            continue
        }
        const segments = path.split('.')
        let src: unknown = obj
        let dst = result
        let reachable = true

        for (let s = 0, last = segments.length - 1; s < last; s++) {
            const segment = segments[s]!
            src = propertyOf(src, segment)
            if (src === undefined || src === null) {
                if (src === null) {
                    dst[segment] = null
                }
                reachable = false
                break
            }
            if (!Object.hasOwn(dst, segment)) {
                dst[segment] = {}
            }
            const next = dst[segment]
            if (!isPropertyBag(next)) {
                reachable = false
                break
            }
            dst = next
        }

        if (!reachable) {
            continue
        }

        const leaf = segments[segments.length - 1]!
        if (isObjectLike(src) && leaf in src) {
            dst[leaf] = propertyOf(src, leaf)
        }
    }

    return deepPickedAs(result)
}

/**
 * Whether another of the paths leads to an object that holds this path: that one is picked whole, so this one adds
 * nothing (and following it would write in the object picked, which is the user's)
 */
function isUnderAnotherPath(path: string, paths: readonly string[]): boolean {
    for (let i = 0, length = paths.length; i < length; i++) {
        const other = paths[i]!
        if (other.length < path.length && path[other.length] === '.' && path.startsWith(other)) {
            return true
        }
    }
    return false
}

/**
 * Returns a shallow copy of `obj` with the properties selected by `paths` removed (dotted
 * paths into nested objects, e.g. `'org.name'`). Omitting a bare key drops it whole;
 * omitting a dotted path keeps the intermediate object (copied, never mutated) and removes
 * only the leaf. Values not touched by any path are copied by reference.
 */
export function deepOmit<TYPE extends object, PATHS extends DeepPickPaths<TYPE>>(obj: TYPE, paths: readonly PATHS[]): DeepOmit<TYPE, PATHS> {
    if (!obj) {
        return obj
    }
    return deepPickedAs(omitPaths(obj, paths))
}

function omitPaths(obj: object, paths: readonly string[] | undefined): Record<string, unknown> {
    const wholeKeys: Record<string, true> = Object.create(null)
    const deeperTails: Record<string, string[]> = Object.create(null)
    if (paths) {
        for (let i = 0, length = paths.length; i < length; i++) {
            const path = paths[i]!
            const dot = path.indexOf('.')
            if (dot < 0) {
                wholeKeys[path] = true
            } else {
                const head = path.slice(0, dot)
                const tail = path.slice(dot + 1)
                let tails = deeperTails[head]
                if (tails === undefined) {
                    tails = []
                    deeperTails[head] = tails
                }
                tails.push(tail)
            }
        }
    }

    const result: Record<string, unknown> = {}
    for (const key in obj) {
        if (key in wholeKeys) {
            continue
        }
        const value = propertyOf(obj, key)
        const tails = deeperTails[key]
        if (tails !== undefined && isObjectLike(value)) {
            result[key] = omitPaths(value, tails)
        } else {
            result[key] = value
        }
    }
    return result
}

/** Whether the value is an object, whose properties can be read and written by their names */
function isPropertyBag(value: unknown): value is Record<string, unknown> {
    return isObjectLike(value)
}

/**
 * The object built by `deepPick` or `deepOmit` as the type computed from the type of the object and the paths: the
 * paths are followed at run time, and the type of the result only for TypeScript
 */
function deepPickedAs<T>(picked: Record<string, unknown>): T {
    return picked as unknown as T
}
