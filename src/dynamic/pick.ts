import type { DataToProjectOfAny } from '../complexProjections/dataToProject.js'
import type { PickablePaths, PickWitOthersAsOptionals, PickingAsBooleanObjectMap, PickMandatoryOnly } from '../complexProjections/picking.js'
import type { ResultObjectValues } from '../complexProjections/resultWithOptionalsAsUndefined.js'
import type { ResultObjectValuesProjectedAsNullable } from '../complexProjections/resultWithOptionalsAsNull.js'
import type { Expand } from '../utils/objectUtils.js'
import type { DeepPick } from '../extras/deepUtilities.js'
import { isValueSource } from '../typeSystem/valueSourceFactory.js'

/**
 * What a map of available fields of a dynamic pick must be: an object whose values are columns, expressions, or nested
 * objects of them
 */
export type Pickable = DataToProjectOfAny
/**
 * The type of what `dynamicPick` receives: each property an optional `boolean`, and a nested object `true` for all of
 * it or an object with its shape, like `{ firstName: true, company: { name: true } }`. The properties in `MANDATORY`,
 * always included, aren't offered
 */
export type DynamicPick<TYPE extends Pickable, MANDATORY extends PickablePaths<TYPE> = never> = Expand<PickingAsBooleanObjectMap<TYPE, MANDATORY>>
/**
 * The type of one name that `dynamicPickPaths` receives: the name of each property and each nested object, and the path
 * of what is inside them, like `'company' | 'company.name'`. The paths in `MANDATORY`, always included, aren't offered
 */
export type DynamicPickPaths<TYPE extends Pickable, MANDATORY extends PickablePaths<TYPE> = never> = Expand<Exclude<PickablePaths<TYPE>, MANDATORY>>

/*
 * Result type (not projected as nullable)
 */
/**
 * The type of a row with only what was picked (`PICKED`, the names of `DynamicPickPaths`): a property not picked isn't
 * in the type, and an optional value is an optional property. With `projectingOptionalValuesAsNullable()`, use
 * `PickValuesPathProjectedAsNullable`
 */
export type PickValuesPath<COLUMNS extends Pickable, PICKED extends DynamicPickPaths<COLUMNS>> = Expand<ResultObjectValues<PickMandatoryOnly<COLUMNS, PICKED>>>
/**
 * The type of a row with what was picked (`PICKED`, the names of `DynamicPickPaths`), and every other property
 * optional, as the result of a select with a pick has them. With `projectingOptionalValuesAsNullable()`, use
 * `PickValuesPathWithAllPropertiesProjectedAsNullable`
 */
export type PickValuesPathWithAllProperties<COLUMNS extends Pickable, PICKED extends DynamicPickPaths<COLUMNS>> = Expand<ResultObjectValues<PickWitOthersAsOptionals<COLUMNS, PICKED>>>

/*
 * Result type (projected as nullable)
 */
/**
 * Like `PickValuesPath`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is a required
 * property that can be `null`, instead of an optional property
 */
export type PickValuesPathProjectedAsNullable<COLUMNS extends Pickable, PICKED extends DynamicPickPaths<COLUMNS>> = Expand<ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<COLUMNS, PICKED>>>
/**
 * Like `PickValuesPathWithAllProperties`, for a query with `projectingOptionalValuesAsNullable()`: an optional value
 * that was picked is a required property that can be `null`; what wasn't picked stays optional
 */
export type PickValuesPathWithAllPropertiesProjectedAsNullable<COLUMNS extends Pickable, PICKED extends DynamicPickPaths<COLUMNS>> = Expand<ResultObjectValuesProjectedAsNullable<PickWitOthersAsOptionals<COLUMNS, PICKED>>>

/*
 * Flat (top-level) picked properties keyed DIRECTLY on the requested key set — the bridge
 * to a built-in `Pick<Model, K>`. `FlatPickValues` keys on `K` itself, which is exactly the
 * shape TypeScript relates to a hand-written `Pick<Model, K>` over a generic `K`. (The
 * `DeepPick` bridge below iterates `keyof` of the source instead, so it serves the nested
 * `DeepPick<Model, PATHS>` annotation but is NOT interchangeable with this for built-in
 * `Pick`.) Nested paths are not top-level keys, so they contribute nothing here.
 */
type FlatPickValues<COLUMNS extends Pickable, PICKED extends string> = Pick<ResultObjectValues<COLUMNS>, PICKED & keyof ResultObjectValues<COLUMNS>>
type FlatPickValuesProjectedAsNullable<COLUMNS extends Pickable, PICKED extends string> = Pick<ResultObjectValuesProjectedAsNullable<COLUMNS>, PICKED & keyof ResultObjectValuesProjectedAsNullable<COLUMNS>>

/**
 * A new object with the properties of the available fields marked `true` in the second argument; for a nested object,
 * `{ company: true }` keeps all of it and `{ company: { name: true } }` one property. Only `true` picks, and a name not
 * in the map is ignored. The optional third argument lists what is always included: required in the result type, the
 * rest optional. With nothing picked or included, the select has no columns and the database rejects it
 */
export function dynamicPick<TYPE extends Pickable, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: DynamicPick<TYPE>, mandatory?: readonly MANDATORY[]): PickWitOthersAsOptionals<TYPE, MANDATORY> {
    const result: any = {}
    const required: any = Object.create(null)

    if (mandatory) {
        for (let i = 0, length = mandatory.length; i < length; i++) {
            required[mandatory[i]] = true
        }
    }

    const o: any = obj
    const p: any = pick || {}

    for (let prop in o) {
        if (!o[prop]) {
            // Do nothing
        } else if (prop in required) {
            result[prop] = o[prop]
        } else {
            const isRequired = p[prop]
            if (isRequired === true) {
                result[prop] = o[prop]
            } else if (!isValueSource(o[prop])) {
                const content = internalDynamicPick(o[prop], isRequired && typeof isRequired === 'object' ? isRequired : {}, required, prop)
                if (content !== undefined) {
                    result[prop] = content
                }
            }
        }
    }
    return result
}

function internalDynamicPick(o: any, p: any, required: any, prefix: string): any {
    const result: any = {}
    let hasContent = false

    for (let prop in o) {
        if (!o[prop]) {
            // Do nothing
        } else if ((prefix + '.' + prop) in required) {
            hasContent = true
            result[prop] = o[prop]
        } else {
            const isRequired = p[prop]
            if (isRequired === true) {
                hasContent = true
                result[prop] = o[prop]
            } else if (!isValueSource(o[prop])) {
                const content = internalDynamicPick(o[prop], isRequired && typeof isRequired === 'object' ? isRequired : {}, required, prefix + '.' + prop)
                if (content !== undefined) {
                    hasContent = true
                    result[prop] = content
                }
            }
        }
    }

    if (!hasContent) {
        return undefined
    }
    return result
}

/**
 * A new object with the properties of the available fields named in the list of the second argument; for a nested
 * object, `'company'` keeps all of it and `'company.name'` one property. A name not in the map is ignored. The optional
 * third argument lists what is always included: required in the result type, the rest optional. With nothing picked or
 * included, the select has no columns and the database rejects it
 */
export function dynamicPickPaths<TYPE extends Pickable, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly DynamicPickPaths<TYPE>[], mandatory?: readonly MANDATORY[]): PickWitOthersAsOptionals<TYPE, MANDATORY> {
    const result: any = {}
    const required: any = Object.create(null)

    if (mandatory) {
        for (let i = 0, length = mandatory.length; i < length; i++) {
            required[mandatory[i]] = true
        }
    }

    if (pick) {
        for (let i = 0, length = pick.length; i < length; i++) {
            required[pick[i]] = true
        }
    }

    const o: any = obj

    for (let prop in o) {
        if (!o[prop]) {
            // Do nothing
        } else if (prop in required) {
            result[prop] = o[prop]
        } else if (!isValueSource(o[prop])) {
            const content = internalDynamicPickPaths(o[prop], required, prop)
            if (content !== undefined)  {
                result[prop] = content
            }
        }
    }
    return result
}

function internalDynamicPickPaths(o: any, required: any, prefix: string): any {
    const result: any = {}
    let hasContent = false

    for (let prop in o) {
        if (!o[prop]) {
            // Do nothing
        } else if ((prefix + '.' + prop) in required) {
            hasContent = true
            result[prop] = o[prop]
        } else if (!isValueSource(o[prop])) {
            const content = internalDynamicPickPaths(o[prop], required, prefix + '.' + prop)
            if (content !== undefined)  {
                hasContent = true
                result[prop] = content
            }
        }
    }

    if (!hasContent) {
        return undefined
    }
    return result
}

/*
 * Each overload returns its structural result — `Expand<RESULT & ResultObjectValues<...>>`,
 * which is what `PickValuesPath` exposes — INTERSECTED with two bridge terms. The structural
 * result alone is not assignable to a hand-written pick of a business model while the picked
 * keys are still a generic type parameter: its key set is computed through mapped/conditional
 * types, so TypeScript cannot reduce it. The two bridges restore assignability over a generic
 * key/path set, each targeting a different caller annotation:
 *   - `FlatPickValues<TYPE, PICK | MANDATORY>` keys directly ON the requested keys, the shape
 *     TypeScript relates to a built-in `Pick<Model, K>` (flat, top-level keys).
 *   - `DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>` is covariant in its first type
 *     argument, so it relates to a caller's `DeepPick<Model, PATHS>` (nested, dotted paths).
 * Both bridges must stay OUTSIDE the `Expand<...>` wrapper: `Expand` re-keys on `keyof` of its
 * argument, which is generic-deferred here, and that would erase the direct keying. They are NOT
 * interchangeable (`FlatPickValues` iterates the requested keys; `DeepPick` iterates the source
 * keys), so both are needed. `PickValuesPath` and the other documented result-type aliases stay
 * purely structural — the bridges live only on the inferred return type.
 */
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends { data: any[], count: number }, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT, mandatory?: readonly MANDATORY[]): Omit<RESULT, 'data'> & { data: (Expand<RESULT['data'][number] & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValues<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[] }
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends { data: any[], count: number }, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT | null, mandatory?: readonly MANDATORY[]): Omit<RESULT, 'data'> & { data: (Expand<RESULT['data'][number] & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValues<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[] } | null
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends { data: any[], count: number }, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT | undefined, mandatory?: readonly MANDATORY[]): Omit<RESULT, 'data'> & { data: (Expand<RESULT['data'][number] & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValues<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[] } | undefined
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends { data: any[], count: number }, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT | null | undefined, mandatory?: readonly MANDATORY[]): Omit<RESULT, 'data'> & { data: (Expand<RESULT['data'][number] & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValues<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[] } | null | undefined
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT[], mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValues<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[]
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT[] | null, mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValues<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[] | null
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT[] | undefined, mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValues<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[] | undefined
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT[] | null | undefined, mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValues<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[] | null | undefined
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT, mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValues<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT | null, mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValues<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>) | null
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT | undefined, mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValues<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>) | undefined
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT | null | undefined, mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValues<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>) | null | undefined
export function expandTypeFromDynamicPickPaths(_obj: any, _pick: any, result: any, _mandatory?: any): any {
    return result
}

/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. At run
 * time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends { data: any[], count: number }, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT, mandatory?: readonly MANDATORY[]): Omit<RESULT, 'data'> & { data: (Expand<RESULT['data'][number] & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[] }
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. At run
 * time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends { data: any[], count: number }, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT | null, mandatory?: readonly MANDATORY[]): Omit<RESULT, 'data'> & { data: (Expand<RESULT['data'][number] & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[] } | null
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. At run
 * time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends { data: any[], count: number }, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT | undefined, mandatory?: readonly MANDATORY[]): Omit<RESULT, 'data'> & { data: (Expand<RESULT['data'][number] & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[] } | undefined
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. At run
 * time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends { data: any[], count: number }, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT | null | undefined, mandatory?: readonly MANDATORY[]): Omit<RESULT, 'data'> & { data: (Expand<RESULT['data'][number] & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[] } | null | undefined
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. At run
 * time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT[], mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[]
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. At run
 * time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT[] | null, mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[] | null
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. At run
 * time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT[] | undefined, mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[] | undefined
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. At run
 * time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT[] | null | undefined, mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[] | null | undefined
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. At run
 * time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT, mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. At run
 * time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT | null, mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>) | null
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. At run
 * time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT | undefined, mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>) | undefined
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. At run
 * time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<TYPE extends Pickable, PICK extends DynamicPickPaths<NoInfer<TYPE>>, RESULT extends {}, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(obj: TYPE, pick: readonly PICK[], result: RESULT | null | undefined, mandatory?: readonly MANDATORY[]): (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> & FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> & DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>) | null | undefined
export function expandTypeProjectedAsNullableFromDynamicPickPaths(_obj: any, _pick: any, result: any, _mandatory?: any): any {
    return result
}
