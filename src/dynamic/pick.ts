import type { DataToProjectOfAny } from '../complexProjections/dataToProject.js'
import type { PickablePaths, PickWithOthersAsOptionals, PickingAsBooleanObjectMap, PickMandatoryOnly } from '../complexProjections/picking.js'
import type { ResultObjectValues } from '../complexProjections/resultWithOptionalsAsUndefined.js'
import type { ResultObjectValuesProjectedAsNullable } from '../complexProjections/resultWithOptionalsAsNull.js'
import type { Expand } from '../vocabulary/objectTypes.js'
import type { DeepPick } from '../extras/deepUtilities.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { emptyDictionary, isObjectLike, propertyOf } from '../objects/plainObjects.js'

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
export type PickValuesPathWithAllProperties<COLUMNS extends Pickable, PICKED extends DynamicPickPaths<COLUMNS>> = Expand<
    ResultObjectValues<PickWithOthersAsOptionals<COLUMNS, PICKED>>
>

/**
 * Like `PickValuesPath`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is a required
 * property that can be `null`, instead of an optional property
 */
export type PickValuesPathProjectedAsNullable<COLUMNS extends Pickable, PICKED extends DynamicPickPaths<COLUMNS>> = Expand<
    ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<COLUMNS, PICKED>>
>
/**
 * Like `PickValuesPathWithAllProperties`, for a query with `projectingOptionalValuesAsNullable()`: an optional value
 * that was picked is a required property that can be `null`; what wasn't picked stays optional
 */
export type PickValuesPathWithAllPropertiesProjectedAsNullable<COLUMNS extends Pickable, PICKED extends DynamicPickPaths<COLUMNS>> = Expand<
    ResultObjectValuesProjectedAsNullable<PickWithOthersAsOptionals<COLUMNS, PICKED>>
>

// The bridges of the result of expandTypeFromDynamicPickPaths: see README.md, "The bridges of expandTypeFromDynamicPickPaths"
type FlatPickValues<COLUMNS extends Pickable, PICKED extends string> = Pick<ResultObjectValues<COLUMNS>, PICKED & keyof ResultObjectValues<COLUMNS>>
type FlatPickValuesProjectedAsNullable<COLUMNS extends Pickable, PICKED extends string> = Pick<
    ResultObjectValuesProjectedAsNullable<COLUMNS>,
    PICKED & keyof ResultObjectValuesProjectedAsNullable<COLUMNS>
>

// The rows expandTypeFromDynamicPickPaths accepts: see README.md, "The rows expandTypeFromDynamicPickPaths accepts"
type RowOfThePick<ROW, PICKED_ROW, MANDATORY_IN_ROW> = object & {
    [K in keyof ROW]: K extends keyof PICKED_ROW
        ? Exclude<PICKED_ROW[K], undefined>
        : K extends number
          ? FieldsOfThePick<ROW[K], PICKED_ROW, MANDATORY_IN_ROW>
          : ROW[K]
} & RowOfASelectOfDynamicPickPaths<FieldsMissingIn<ROW, PICKED_ROW>> &
    (number extends keyof ROW ? unknown : MANDATORY_IN_ROW)
type FieldsOfThePick<ROW, PICKED_ROW, MANDATORY_IN_ROW> = {
    [K in keyof ROW]: K extends keyof PICKED_ROW ? Exclude<PICKED_ROW[K], undefined> : ROW[K]
} & RowOfASelectOfDynamicPickPaths<FieldsMissingIn<ROW, PICKED_ROW>> &
    MANDATORY_IN_ROW
// The names of the next two are what an error shows
type RowOfASelectOfDynamicPickPaths<FIELDS extends PropertyKey> = { [K in FIELDS]: unknown }
type PassItAsMandatoryToDynamicPickPathsToo<NAMES extends PropertyKey> = { [K in NAMES]: unknown }
type FieldsMissingIn<ROW, PICKED_ROW> = number extends keyof ROW ? never : Exclude<keyof PICKED_ROW & string, keyof ROW>
type RowOfDynamicPickPaths<ROW, TYPE extends Pickable, MANDATORY> = RowOfThePick<
    ROW,
    ResultObjectValues<PickWithOthersAsOptionals<TYPE, never>>,
    MandatoryInTheRow<MANDATORY & KeysRequiredIn<ResultObjectValues<TYPE>>>
>
type RowOfDynamicPickPathsProjectedAsNullable<ROW, TYPE extends Pickable, MANDATORY> = RowOfThePick<
    ROW,
    ResultObjectValuesProjectedAsNullable<PickWithOthersAsOptionals<TYPE, never>>,
    MandatoryInTheRow<MANDATORY & KeysRequiredIn<ResultObjectValues<TYPE>>>
>
type MandatoryInTheRow<NAMES extends PropertyKey> = [NAMES] extends [never] ? unknown : PassItAsMandatoryToDynamicPickPathsToo<NAMES>
type KeysRequiredIn<ROW> = { [K in keyof ROW]-?: {} extends Pick<ROW, K> ? never : K }[keyof ROW]

/**
 * A new object with the properties of the available fields marked `true` in the second argument; for a nested object,
 * `{ company: true }` keeps all of it and `{ company: { name: true } }` one property. Only `true` picks, and a name not
 * in the map is ignored. The optional third argument lists what is always included: required in the result type, the
 * rest optional. With nothing picked or included, the select has no columns and the database rejects it
 */
export function dynamicPick<TYPE extends Pickable, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(
    obj: TYPE,
    pick: DynamicPick<TYPE>,
    mandatory?: readonly MANDATORY[],
): PickWithOthersAsOptionals<TYPE, MANDATORY> {
    const required: Record<string, true> = emptyDictionary()

    if (mandatory) {
        for (let i = 0, length = mandatory.length; i < length; i++) {
            required[mandatory[i]!] = true
        }
    }

    const result: Record<string, unknown> = {}
    for (const prop in obj) {
        const value = propertyOf(obj, prop)
        if (!value) {
            // Do nothing
        } else if (prop in required) {
            result[prop] = value
        } else {
            const isRequired = propertyOf(pick, prop)
            if (isRequired === true) {
                result[prop] = value
            } else if (!isValueSource(value) && isObjectLike(value)) {
                const content = internalDynamicPick(value, isRequired, required, prop)
                if (content !== undefined) {
                    result[prop] = content
                }
            }
        }
    }
    return pickedAs(result)
}

function internalDynamicPick(o: object, p: unknown, required: Readonly<Record<string, true>>, prefix: string): Record<string, unknown> | undefined {
    const result: Record<string, unknown> = {}
    let hasContent = false

    for (const prop in o) {
        const value = propertyOf(o, prop)
        if (!value) {
            // Do nothing
        } else if (prefix + '.' + prop in required) {
            hasContent = true
            result[prop] = value
        } else {
            const isRequired = propertyOf(p, prop)
            if (isRequired === true) {
                hasContent = true
                result[prop] = value
            } else if (!isValueSource(value) && isObjectLike(value)) {
                const content = internalDynamicPick(value, isRequired, required, prefix + '.' + prop)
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
export function dynamicPickPaths<TYPE extends Pickable, MANDATORY extends PickablePaths<NoInfer<TYPE>> = never>(
    obj: TYPE,
    pick: readonly DynamicPickPaths<TYPE>[],
    mandatory?: readonly MANDATORY[],
): PickWithOthersAsOptionals<TYPE, MANDATORY> {
    const required: Record<string, true> = emptyDictionary()

    if (mandatory) {
        for (let i = 0, length = mandatory.length; i < length; i++) {
            required[mandatory[i]!] = true
        }
    }

    if (pick) {
        for (let i = 0, length = pick.length; i < length; i++) {
            required[pick[i]!] = true
        }
    }

    const result: Record<string, unknown> = {}
    for (const prop in obj) {
        const value = propertyOf(obj, prop)
        if (!value) {
            // Do nothing
        } else if (prop in required) {
            result[prop] = value
        } else if (!isValueSource(value) && isObjectLike(value)) {
            const content = internalDynamicPickPaths(value, required, prop)
            if (content !== undefined) {
                result[prop] = content
            }
        }
    }
    return pickedAs(result)
}

function internalDynamicPickPaths(o: object, required: Readonly<Record<string, true>>, prefix: string): Record<string, unknown> | undefined {
    const result: Record<string, unknown> = {}
    let hasContent = false

    for (const prop in o) {
        const value = propertyOf(o, prop)
        if (!value) {
            // Do nothing
        } else if (prefix + '.' + prop in required) {
            hasContent = true
            result[prop] = value
        } else if (!isValueSource(value) && isObjectLike(value)) {
            const content = internalDynamicPickPaths(value, required, prefix + '.' + prop)
            if (content !== undefined) {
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

/**
 * The object picked by `dynamicPick` or `dynamicPickPaths` as the type computed from the available fields and the
 * mandatory ones: what is picked is known at run time, and the type, with the rest optional, only for TypeScript
 */
function pickedAs<T>(picked: Record<string, unknown>): T {
    return picked as unknown as T
}

/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends { data: readonly RowOfDynamicPickPaths<RESULT['data'][number], TYPE, MANDATORY>[]; count: number },
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT,
    mandatory?: readonly MANDATORY[],
): Omit<RESULT, 'data'> & {
    data: (Expand<RESULT['data'][number] & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
        FlatPickValues<TYPE, PICK | MANDATORY> &
        DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[]
}
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends { data: readonly RowOfDynamicPickPaths<RESULT['data'][number], TYPE, MANDATORY>[]; count: number },
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT | null,
    mandatory?: readonly MANDATORY[],
):
    | (Omit<RESULT, 'data'> & {
          data: (Expand<RESULT['data'][number] & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
              FlatPickValues<TYPE, PICK | MANDATORY> &
              DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[]
      })
    | null
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends { data: readonly RowOfDynamicPickPaths<RESULT['data'][number], TYPE, MANDATORY>[]; count: number },
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Omit<RESULT, 'data'> & {
          data: (Expand<RESULT['data'][number] & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
              FlatPickValues<TYPE, PICK | MANDATORY> &
              DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[]
      })
    | undefined
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends { data: readonly RowOfDynamicPickPaths<RESULT['data'][number], TYPE, MANDATORY>[]; count: number },
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT | null | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Omit<RESULT, 'data'> & {
          data: (Expand<RESULT['data'][number] & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
              FlatPickValues<TYPE, PICK | MANDATORY> &
              DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[]
      })
    | null
    | undefined
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPaths<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[],
    mandatory?: readonly MANDATORY[],
): (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
    FlatPickValues<TYPE, PICK | MANDATORY> &
    DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[]
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPaths<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[] | null,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValues<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[]
    | null
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPaths<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[] | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValues<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[]
    | undefined
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPaths<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[] | null | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValues<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[]
    | null
    | undefined
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends
        | Expand<ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>>
        | Expand<ResultObjectValues<PickWithOthersAsOptionals<TYPE, PICK | MANDATORY>>>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[],
    mandatory?: readonly MANDATORY[],
): (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
    FlatPickValues<TYPE, PICK | MANDATORY> &
    DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[]
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends
        | Expand<ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>>
        | Expand<ResultObjectValues<PickWithOthersAsOptionals<TYPE, PICK | MANDATORY>>>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[] | null,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValues<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[]
    | null
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends
        | Expand<ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>>
        | Expand<ResultObjectValues<PickWithOthersAsOptionals<TYPE, PICK | MANDATORY>>>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[] | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValues<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[]
    | undefined
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends
        | Expand<ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>>
        | Expand<ResultObjectValues<PickWithOthersAsOptionals<TYPE, PICK | MANDATORY>>>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[] | null | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValues<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)[]
    | null
    | undefined
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPaths<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT,
    mandatory?: readonly MANDATORY[],
): Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
    FlatPickValues<TYPE, PICK | MANDATORY> &
    DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPaths<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT | null,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValues<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)
    | null
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPaths<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValues<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)
    | undefined
/**
 * Gives the result of a query with `dynamicPickPaths` the type of what was picked, so a function with the names as a
 * type parameter can return it as `PickValuesPath`, `Pick` or `DeepPick` of them, without a cast. The arguments: the
 * available fields, the names picked, the result (the rows of `executeSelectMany`, the row of `executeSelectOne`, the
 * row or `null` of `executeSelectNoneOrOne`, or the page of `executeSelectPage`, whose `data` gets the type) and,
 * optional, the names always included. The result must come from a select of what `dynamicPickPaths` picked from the
 * same fields: rows without one of the fields (each one can be optional, as in the rows of the pick), or with another
 * type, don't compile, and other columns selected next to the pick are kept. An array of rows typed as the pick of the
 * names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them) compiles too. A required field of the
 * first level in the names always included must be required in the rows too, as `dynamicPickPaths` gives it when it
 * receives it as mandatory. At run time it returns the result as it is
 */
export function expandTypeFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPaths<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT | null | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValues<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValues<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValues<TYPE>, PICK | MANDATORY>)
    | null
    | undefined
export function expandTypeFromDynamicPickPaths(_obj: unknown, _pick: unknown, result: unknown, _mandatory?: unknown): unknown {
    return result
}

/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends { data: readonly RowOfDynamicPickPathsProjectedAsNullable<RESULT['data'][number], TYPE, MANDATORY>[]; count: number },
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT,
    mandatory?: readonly MANDATORY[],
): Omit<RESULT, 'data'> & {
    data: (Expand<RESULT['data'][number] & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
        FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
        DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[]
}
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends { data: readonly RowOfDynamicPickPathsProjectedAsNullable<RESULT['data'][number], TYPE, MANDATORY>[]; count: number },
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT | null,
    mandatory?: readonly MANDATORY[],
):
    | (Omit<RESULT, 'data'> & {
          data: (Expand<RESULT['data'][number] & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
              FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
              DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[]
      })
    | null
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends { data: readonly RowOfDynamicPickPathsProjectedAsNullable<RESULT['data'][number], TYPE, MANDATORY>[]; count: number },
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Omit<RESULT, 'data'> & {
          data: (Expand<RESULT['data'][number] & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
              FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
              DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[]
      })
    | undefined
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends { data: readonly RowOfDynamicPickPathsProjectedAsNullable<RESULT['data'][number], TYPE, MANDATORY>[]; count: number },
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT | null | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Omit<RESULT, 'data'> & {
          data: (Expand<RESULT['data'][number] & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
              FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
              DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[]
      })
    | null
    | undefined
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPathsProjectedAsNullable<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[],
    mandatory?: readonly MANDATORY[],
): (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
    FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
    DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[]
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPathsProjectedAsNullable<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[] | null,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[]
    | null
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPathsProjectedAsNullable<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[] | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[]
    | undefined
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPathsProjectedAsNullable<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[] | null | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[]
    | null
    | undefined
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends
        | Expand<ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>>
        | Expand<ResultObjectValuesProjectedAsNullable<PickWithOthersAsOptionals<TYPE, PICK | MANDATORY>>>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[],
    mandatory?: readonly MANDATORY[],
): (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
    FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
    DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[]
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends
        | Expand<ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>>
        | Expand<ResultObjectValuesProjectedAsNullable<PickWithOthersAsOptionals<TYPE, PICK | MANDATORY>>>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[] | null,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[]
    | null
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends
        | Expand<ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>>
        | Expand<ResultObjectValuesProjectedAsNullable<PickWithOthersAsOptionals<TYPE, PICK | MANDATORY>>>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[] | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[]
    | undefined
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends
        | Expand<ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>>
        | Expand<ResultObjectValuesProjectedAsNullable<PickWithOthersAsOptionals<TYPE, PICK | MANDATORY>>>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: readonly RESULT[] | null | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)[]
    | null
    | undefined
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPathsProjectedAsNullable<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT,
    mandatory?: readonly MANDATORY[],
): Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
    FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
    DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPathsProjectedAsNullable<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT | null,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)
    | null
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPathsProjectedAsNullable<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)
    | undefined
/**
 * Like `expandTypeFromDynamicPickPaths`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is
 * a required property that can be `null`, and the result can be returned as `PickValuesPathProjectedAsNullable`. The
 * result must come from a select of what `dynamicPickPaths` picked from the same fields, or be an array of rows typed
 * as the pick of the names passed, as in `expandTypeFromDynamicPickPaths`. At run time it returns the result as it is
 */
export function expandTypeProjectedAsNullableFromDynamicPickPaths<
    TYPE extends Pickable,
    PICK extends DynamicPickPaths<NoInfer<TYPE>>,
    RESULT extends RowOfDynamicPickPathsProjectedAsNullable<RESULT, TYPE, MANDATORY>,
    MANDATORY extends PickablePaths<NoInfer<TYPE>> = never,
>(
    obj: TYPE,
    pick: readonly PICK[],
    result: RESULT | null | undefined,
    mandatory?: readonly MANDATORY[],
):
    | (Expand<RESULT & ResultObjectValuesProjectedAsNullable<PickMandatoryOnly<TYPE, PICK | MANDATORY>>> &
          FlatPickValuesProjectedAsNullable<TYPE, PICK | MANDATORY> &
          DeepPick<ResultObjectValuesProjectedAsNullable<TYPE>, PICK | MANDATORY>)
    | null
    | undefined
export function expandTypeProjectedAsNullableFromDynamicPickPaths(_obj: unknown, _pick: unknown, result: unknown, _mandatory?: unknown): unknown {
    return result
}
