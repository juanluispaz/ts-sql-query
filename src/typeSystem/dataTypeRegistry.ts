import type { DataTypeClass } from './dataTypeClass.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { AnyNullableType } from './nullable.js'
import type { TypeClass } from './base.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { emptyDictionary } from '../objects/plainObjects.js'

/** The class of each data type, by its type name: the built-in ones and the ones the user registers */
const dataTypes: { [name: string]: DataTypeClass | undefined } = emptyDictionary()

/**
 * Registers a data type of yours by the type name of its class (its `static type`), so a column, a constant, a fragment
 * or an argument can be given that name instead of the class; declare it in `DataTypes` too, so TypeScript knows it.
 * Registering the same class again does nothing; another class with a type name already registered (one of the
 * library, like `int`, too) is an error, as a class without a type name of its own.
 */
export function registerDataType<TYPE extends AnyNullableType>(dataType: TypeClass<TYPE>): void
export function registerDataType(dataType: DataTypeClass): void {
    const value: unknown = dataType
    if (typeof value !== 'function' || !Object.hasOwn(value, 'type') || typeof dataType.type !== 'string' || !dataType.type) {
        const className = typeof value === 'function' ? value.name : String(value)
        throw new TsSqlProcessingError(
            { reason: 'DATA_TYPE_WITHOUT_TYPE_NAME', className },
            'The data type ' + className + ' has no type name of its own (its static type) to register it by',
        )
    }
    registerDataTypeNamed(dataType.type, dataType)
}

/**
 * Registers the class of a data type by its type name; another class already registered with that name, or with a name
 * of a pattern of the library (`'ScaledBigInt<2>'`), is an error
 */
export function registerDataTypeNamed(name: string, dataType: DataTypeClass): void {
    const registered = dataTypes[name] ?? dataTypeOfPatternName?.(name)
    if (registered === dataType) {
        return
    }
    if (registered) {
        throw new TsSqlProcessingError(
            { reason: 'DATA_TYPE_ALREADY_REGISTERED', typeName: name },
            'Another data type is already registered with the type name ' + valueForMessage(name),
        )
    }
    dataTypes[name] = dataType
}

/**
 * The data types known by a name of a pattern, as the scaled bigints of every scale (`'ScaledBigInt<2>'`), given by the
 * module that registers the data types of the library: the class of the name, or undefined when it isn't one of them
 */
let dataTypeOfPatternName: ((name: string) => DataTypeClass | undefined) | undefined

/** Says how to find the data type of a name of a pattern (see dataTypeOfPatternName); only registerDataTypes calls it */
export function registerDataTypeOfPatternName(resolver: (name: string) => DataTypeClass | undefined): void {
    dataTypeOfPatternName = resolver
}

/** The class of the data type registered with that type name; a name nobody registered is an error */
export function registeredDataType(name: string): DataTypeClass {
    const result = dataTypes[name] ?? dataTypeOfPatternName?.(name)
    if (!result) {
        throw unknownDataType(name)
    }
    return result
}

/** The error of a data type given by a name nobody registered, or by something that is neither a name nor a class */
export function unknownDataType(type: unknown): TsSqlProcessingError {
    return new TsSqlProcessingError(
        { reason: 'UNKNOWN_DATA_TYPE', typeName: typeof type === 'string' ? type : undefined },
        'Unknown data type: ' +
            valueForMessage(type) +
            '; a data type of yours is given by its class, or by its type name once registered with registerDataType',
    )
}

/** The class of the boolean of a condition (BooleanConditionType), a data type only the run time knows: no type name */
let conditionType: DataTypeClass | undefined

/** Registers the class of the boolean of a condition; only registerDataTypes calls it */
export function registerConditionDataType(dataType: DataTypeClass): void {
    if (conditionType) {
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'The data type of a condition is already registered')
    }
    conditionType = dataType
}

/** The class of the boolean of a condition, the data type of what a comparison gives */
export function conditionDataType(): DataTypeClass {
    if (!conditionType) {
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'unexpected value' }, 'The data type of a condition is not registered')
    }
    return conditionType
}
