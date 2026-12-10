import type { DataTypeClass } from './dataTypeClass.js'
import { sameTypeClassOf } from '../nodes/dataTypeClassOf.js'
import { conditionDataType, registeredDataType, unknownDataType } from './dataTypeRegistry.js'
import { unadaptedClassOf } from '../nodes/adaptedTypeClass.js'
import type { NodeValueSource } from '../nodes/ValueSourceNode.js'

/** The class a method that takes a data type gets: the class itself, or the class of a built-in data type by its name */
export function dataTypeClassFrom(type: string | DataTypeClass): DataTypeClass {
    if (typeof type === 'string') {
        return registeredDataType(type)
    }
    if (typeof type !== 'function') {
        // From JavaScript, or a class that a cycle of imports leaves undefined
        throw unknownDataType(type)
    }
    return type
}

/**
 * The class of the data type of a value source as a select projects it, for a value source that is a projected column
 * (a column of a `with` or of a compound select, a select used as a value): its class (the text of a uuid is still the
 * uuid), but the boolean of a condition is projected as a boolean value
 */
export function projectedTypeClassOf(valueSource: NodeValueSource): DataTypeClass {
    const typeClass = sameTypeClassOf(valueSource)
    return typeClass === conditionDataType() ? registeredDataType('boolean') : typeClass
}

/**
 * The class a value given to an operation of a value source of this data type is sent with, when it is not the data
 * type of the value source (the fraction compared with an int is a double): a static of the class, with the value, which
 * gives undefined when the value is of the data type. For a value of the data type (`equals`, `valueWhenNull`, ...):
 */
export const valueOperandClass: unique symbol = Symbol('ts-sql-query.valueOperandClass')
/** For a number given to an arithmetic operation (`add`, `minValue`, `power`, the decimals of `roundn`, ...): */
export const arithmeticOperandClass: unique symbol = Symbol('ts-sql-query.arithmeticOperandClass')

/** The data type class with the operand class hooks */
interface OperandClassHooks {
    [valueOperandClass]?: (value: unknown) => DataTypeClass | undefined
    [arithmeticOperandClass]?: (value: unknown) => DataTypeClass | undefined
}

/**
 * The class a value of the data type given to an operation (`equals`, `in`, `between`, `valueWhenNull`, ...) is sent
 * with: the class given, with its type adapter (a value compared with a column takes the SQL data type of the column),
 * unless the data type says another one for that value (a fraction compared with an int is a double)
 */
export function valueOperandClassOf(typeClass: DataTypeClass, value: unknown): DataTypeClass {
    const hooks = unadaptedClassOf(typeClass) as OperandClassHooks
    return hooks[valueOperandClass]?.(value) ?? typeClass
}

/**
 * The class a value given to an arithmetic operation (`add`, `minValue`, `power`, the decimals of `roundn`, ...) is
 * sent with: the class given, with its type adapter, unless the data type says another one for that value (a number of
 * JavaScript given to an exact decimal is an int or a double)
 */
export function arithmeticOperandClassOf(typeClass: DataTypeClass, value: unknown): DataTypeClass {
    const hooks = unadaptedClassOf(typeClass) as OperandClassHooks
    return hooks[arithmeticOperandClass]?.(value) ?? typeClass
}
