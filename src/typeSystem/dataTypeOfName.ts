import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { emptyDictionary, isPlainObject, propertyOf } from '../objects/plainObjects.js'

/**
 * The statics a family gives the class `of` makes for its options (the values of an enum, the scale of a scaled bigint):
 * a static of the family
 */
export const ofStatics: unique symbol = Symbol('ts-sql-query.ofStatics')
/**
 * The family `of` makes the data types of, a static of each family whose value is the family itself: a class of the user
 * inherits the one of the family it extends, and a data type of the library and a class `of` makes have none (README.md)
 */
export const ofFamily: unique symbol = Symbol('ts-sql-query.ofFamily')
/** The classes made on a family, by their type name */
const typesOfNameKey: unique symbol = Symbol('ts-sql-query.typesOfNameKey')

/**
 * The statics of a family as the classes of the library that extend it see them: all but its `of`, which each family
 * declares for itself and a data type doesn't have (README.md)
 */
export type WithoutOf<FAMILY> = Omit<FAMILY, 'of'>

/** The statics a family gives the class `of` makes for the options given, by their names */
export type OfStatics = { readonly [name: string]: unknown }

/** A family as `of` sees it: a class that may say the statics of its options and keeps the classes made on it */
export interface OfFamily {
    readonly name: string
    readonly type: string
    readonly [ofFamily]: OfFamily | undefined
    [ofStatics](options: readonly unknown[]): OfStatics | undefined
    [typesOfNameKey]?: { [typeName: string]: Function | undefined }
}

/**
 * The class of the data type of that type name on the family of the class `of` is called on (the family itself, or the
 * one a class of the user extends), made the first time
 */
export function dataTypeOfName(dataType: OfFamily, typeName: unknown, options: readonly unknown[]): Function {
    const family = dataType[ofFamily]
    if (!family) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_CONFIGURATION', name: 'of', value: dataType.type },
            'of makes a data type of a family; ' + dataType.type + ' is already a data type',
        )
    }
    if (typeof typeName !== 'string' || !typeName) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_CONFIGURATION', name: 'typeName', value: typeName },
            'Invalid type name of a data type of ' + family.name + ': ' + valueForMessage(typeName),
        )
    }
    const statics = family[ofStatics](options)
    let types = Object.hasOwn(family, typesOfNameKey) ? family[typesOfNameKey] : undefined
    if (!types) {
        types = emptyDictionary<Function | undefined>()
        Object.defineProperty(family, typesOfNameKey, { value: types })
    }
    const made = types[typeName]
    if (made) {
        if (!sameStatics(made, statics)) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_CONFIGURATION', name: 'typeName', value: typeName },
                'Another data type of ' + family.name + ' was made with the type name ' + typeName + ' and other options',
            )
        }
        return made
    }
    const base = family as unknown as abstract new () => object
    const type: string = typeName
    abstract class DataTypeOfName extends base {
        static readonly type: string = type
        static readonly [ofFamily]: OfFamily | undefined = undefined
    }
    if (statics) {
        for (const name in statics) {
            Object.defineProperty(DataTypeOfName, name, { value: statics[name], enumerable: true })
        }
    }
    types[typeName] = DataTypeOfName
    return DataTypeOfName
}

/** Whether the class made has the statics given: the same values, or arrays and objects of the same values */
function sameStatics(made: Function, statics: OfStatics | undefined): boolean {
    if (!statics) {
        return true
    }
    for (const name in statics) {
        if (!sameValue(propertyOf(made, name), statics[name])) {
            return false
        }
    }
    return true
}

/** Whether two values of a static are the same: equal, or arrays or plain objects of equal values */
function sameValue(a: unknown, b: unknown): boolean {
    if (a === b) {
        return true
    }
    if (Array.isArray(a) && Array.isArray(b)) {
        if (a.length !== b.length) {
            return false
        }
        for (let i = 0, length = a.length; i < length; i++) {
            if (a[i] !== b[i]) {
                return false
            }
        }
        return true
    }
    if (isPlainObject(a) && isPlainObject(b)) {
        const keysOfA = Object.keys(a)
        if (keysOfA.length !== Object.keys(b).length) {
            return false
        }
        for (let i = 0, length = keysOfA.length; i < length; i++) {
            const key = keysOfA[i]!
            if (propertyOf(a, key) !== propertyOf(b, key)) {
                return false
            }
        }
        return true
    }
    return false
}
