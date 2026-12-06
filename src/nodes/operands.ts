import { type OptionalType, __mergeOptional } from '../typeSystem/valueSource.js'
import { selectDataOf } from './inlineSelect.js'
import { type NodeValueSource, __asNodeValueSource } from './NodeStrategy.js'
import { isValueSource } from './valueSourceRoot.js'
import type { AnyType } from '../typeSystem/base.js'
import { impl } from './impl.js'

// The optionality of the result of an operation from those of its operands, at run time: the counterpart of
// CombinedOptionality and MergeRequired of typeSystem/valueSource.ts. A value given as a JavaScript value is never
// null, so only an operand that is a value source can make the result optional.

function mergeRequired(op1: OptionalType, op2: OptionalType): OptionalType {
    // The dual of `__mergeOptional`: keep the MORE strict option. See `MergeRequired` in
    // typeSystem/valueSource.ts for why an operation that reads NULL as the empty string merges
    // this way.
    if (op1 === 'required' || op2 === 'required') {
        return 'required'
    }
    if (op1 === 'requiredInOptionalObject' || op2 === 'requiredInOptionalObject') {
        return 'requiredInOptionalObject'
    }
    if (op1 === 'originallyRequired' || op2 === 'originallyRequired') {
        return 'originallyRequired'
    }
    return 'optional'
}

/** The optionality of an operation that reads a null operand as the empty string (concatIgnoringNull): the more strict of the two; a JavaScript value makes it required */
export function getRequiredType2(a: AnyType | NodeValueSource, b: any): OptionalType {
    if (isValueSource(b)) {
        return mergeRequired((a as NodeValueSource)[impl].optionalType, __asNodeValueSource(b)[impl].optionalType)
    }
    if (b == null) {
        return (a as NodeValueSource)[impl].optionalType
    }
    // A constant of the language is never NULL, so it alone makes the result always present.
    return 'required'
}

/** The optionality of an operation of the receiver with one operand */
export function getOptionalType2(a: AnyType | NodeValueSource, b: any): OptionalType {
    if (isValueSource(b)) {
        return __mergeOptional((a as NodeValueSource)[impl].optionalType, __asNodeValueSource(b)[impl].optionalType)
    }
    return (a as NodeValueSource)[impl].optionalType
}

/** The optionality of `in` / `notIn`: the one of the receiver, merged with the one of the column of a select, or of a value source given */
export function getOptionalTypeOfIn(a: AnyType | NodeValueSource, b: any): OptionalType {
    // A subquery on an optional column can return a NULL, and `<x> in (1, NULL)` is NULL, not false, when no
    // element matches, as the declared type says.
    const selectData = selectDataOf(b)
    if (selectData) {
        let select: any = selectData
        while (select.__type === 'compound') {
            select = select.__firstQuery
        }
        const column = select.columns?.['result']
        if (isValueSource(column)) {
            return __mergeOptional((a as NodeValueSource)[impl].optionalType, __asNodeValueSource(column)[impl].optionalType)
        }
    }
    return getOptionalType2(a, b)
}

/** The optionality of an operation of the receiver with a list of operands */
export function getOptionalTypeN(a: AnyType | NodeValueSource, values: any[]): OptionalType {
    // The operand of inN / notInN is the array of the varargs, not a value source: each element that is a value source
    // can be null, and `<x> in (1, <null>)` is null when no element matches, as the declared type says
    let result = (a as NodeValueSource)[impl].optionalType
    for (let i = 0, length = values.length; i < length; i++) {
        const value = values[i]
        if (isValueSource(value)) {
            result = __mergeOptional(result, __asNodeValueSource(value)[impl].optionalType)
        }
    }
    return result
}

/** The optionality of an operation of the receiver with two operands */
export function getOptionalType3(a: AnyType | NodeValueSource, b: any, c: any): OptionalType {
    let result = (a as NodeValueSource)[impl].optionalType
    if (isValueSource(b)) {
        result = __mergeOptional(result, __asNodeValueSource(b)[impl].optionalType)
    }
    if (isValueSource(c)) {
        result = __mergeOptional(result, __asNodeValueSource(c)[impl].optionalType)
    }
    return result
}

/**
 * Whether an int with the operand given (of an operation, or the fallback of a null) gives a double: a value source of
 * the double class given, or a number given as a value with a fraction (TypeScript can't tell 2 from 2.5, the value
 * decides). The caller gives the class because the type system can't always import it (see nullable.ts)
 */
export function __intOperandIsDouble(value: unknown, doubleClass: abstract new (...args: any) => unknown): boolean {
    if (isValueSource(value)) {
        return value instanceof doubleClass
    }
    return typeof value === 'number' && !Number.isInteger(value)
}
