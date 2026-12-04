import { __asNodeValueSource, __createAggregateFunction1, __createAggregateFunction1or2, __typeClassOf } from '../typeSystem/valueSourceFactory.js'
import { __keptClassOf } from '../nodes/adaptedTypeClass.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { AnyType, ILogicalValue } from '../typeSystem/base.js'

/*
 * The bodies of the members that only the connections of some databases have. Each of those connections declares the
 * member itself, with its signatures and its JSDoc, so the member doesn't exist on a connection whose database doesn't
 * offer it (a call is a "Property ... does not exist" error, not a "Property ... is protected" one); the
 * implementation, which is the same on every database that offers it, is here.
 */

/**
 * The body of `stringConcatDistinct`: a text made of texts, so its data type is the one of the value without its type
 * adapter, as `stringConcat`
 */
export function __stringConcatDistinct(value: AnyValueSource | ILogicalValue | AnyType, separator: string | undefined): any {
    return __createAggregateFunction1or2('_stringConcatDistinct', separator, value, __typeClassOf(__asNodeValueSource(value)), 'optional')
}

/** The body of `anyValue`: one of the values of the group, so it keeps the data type of the value, as `max` */
export function __anyValue(value: AnyValueSource | ILogicalValue | AnyType): any {
    const nodeValue = __asNodeValueSource(value)
    return __createAggregateFunction1('_anyValue', value, __keptClassOf(nodeValue, __typeClassOf(nodeValue)), 'optional')
}

/**
 * The body of `isolationLevel`: the level and the access mode as the transaction statements read them, `[level]`,
 * `[level, accessMode]` or `[undefined, accessMode]`
 */
export function __isolationLevel(level: string, accessMode: string | undefined): any {
    if (level === 'read write' || level === 'read only') {
        return [undefined, level]
    }
    if (accessMode) {
        return [level, accessMode]
    }
    return [level]
}
