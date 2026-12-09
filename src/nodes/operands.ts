import { type OptionalType, mergeOptional, keepOutsideRow } from '../typeSystem/valueSource.js'
import { selectDataOf } from './inlineSelect.js'
import { type NodeValueSource, nodeOf } from './ValueSourceNode.js'
import { isValueSource } from './valueSourceRoot.js'
import type { AnyType } from '../typeSystem/base.js'
import type { SelectData } from '../sqlBuilders/SqlBuilder.js'
import { classOf } from './adaptedTypeClass.js'
import { isDoubleTypeClass } from '../typeSystem/familyQuestions.js'

// The optionality of the result of an operation from those of its operands, at run time: the counterpart of
// CombinedOptionality and MergeRequired of typeSystem/valueSource.ts. A value given as a JavaScript value is never
// null, so only an operand that is a value source can make the result optional.

function mergeRequired(op1: OptionalType, op2: OptionalType): OptionalType {
    // The dual of `mergeOptional`: keep the MORE strict option. See `MergeRequired` in
    // typeSystem/valueSource.ts for why an operation that reads NULL as the empty string merges
    // this way.
    if (op1 === 'requiredOutsideRow' || op2 === 'requiredOutsideRow') {
        return 'requiredOutsideRow'
    }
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
export function getRequiredType2(a: AnyType | NodeValueSource, b: unknown): OptionalType {
    if (isValueSource(b)) {
        return mergeRequired(nodeOf(a).optionalType, nodeOf(b).optionalType)
    }
    if (b === null || b === undefined) {
        return nodeOf(a).optionalType
    }
    // A constant of the language is never NULL, so it alone makes the result always present.
    return keepOutsideRow(nodeOf(a).optionalType)
}

/** The optionality of a value never null of the receiver with one operand (`is`, `isNot`): see `KeepOutsideRow` */
export function keepOutsideRowOf(a: AnyType | NodeValueSource, b: unknown): OptionalType {
    return keepOutsideRow(nodeOf(a).optionalType, isValueSource(b) ? nodeOf(b).optionalType : undefined)
}

/** The optionality of an operation of the receiver with one operand */
export function getOptionalType2(a: AnyType | NodeValueSource, b: unknown): OptionalType {
    if (isValueSource(b)) {
        return mergeOptional(nodeOf(a).optionalType, nodeOf(b).optionalType)
    }
    return nodeOf(a).optionalType
}

/** The optionality of `in` / `notIn`: the one of the receiver, merged with the one of the column of a select, or of a value source given */
export function getOptionalTypeOfIn(a: AnyType | NodeValueSource, b: unknown): OptionalType {
    // A subquery on an optional column can return a NULL, and `<x> in (1, NULL)` is NULL, not false, when no
    // element matches, as the declared type says.
    const selectData = selectDataOf(b)
    if (selectData) {
        let select: SelectData = selectData
        while (select.type === 'compound') {
            select = select.firstQuery
        }
        const column = select.columns['result']
        if (isValueSource(column)) {
            // A value of the group of the select is not about a row of the query that has the in
            const columnOptionalType = nodeOf(column).optionalType
            return mergeOptional(nodeOf(a).optionalType, columnOptionalType === 'requiredOutsideRow' ? 'required' : columnOptionalType)
        }
    }
    return getOptionalType2(a, b)
}

/** The optionality of an operation of the receiver with a list of operands */
export function getOptionalTypeN(a: AnyType | NodeValueSource, values: readonly unknown[]): OptionalType {
    // The operand of inN / notInN is the array of the varargs, not a value source: each element that is a value source
    // can be null, and `<x> in (1, <null>)` is null when no element matches, as the declared type says
    let result = nodeOf(a).optionalType
    for (let i = 0, length = values.length; i < length; i++) {
        const value = values[i]
        if (isValueSource(value)) {
            result = mergeOptional(result, nodeOf(value).optionalType)
        }
    }
    return result
}

/** The optionality of an operation of the receiver with two operands */
export function getOptionalType3(a: AnyType | NodeValueSource, b: unknown, c: unknown): OptionalType {
    let result = nodeOf(a).optionalType
    if (isValueSource(b)) {
        result = mergeOptional(result, nodeOf(b).optionalType)
    }
    if (isValueSource(c)) {
        result = mergeOptional(result, nodeOf(c).optionalType)
    }
    return result
}

/**
 * Whether an int with the operand given (of an operation, or the fallback of a null) gives a double: a value source of
 * the double of the library, or a number given as a value with a fraction (TypeScript can't tell 2 from 2.5, the value
 * decides)
 */
export function intOperandIsDouble(value: unknown): boolean {
    if (isValueSource(value)) {
        return isDoubleTypeClass(classOf(value))
    }
    return typeof value === 'number' && !Number.isInteger(value)
}
