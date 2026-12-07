import type { CharacterStringSqlDataType, SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import { isObjectLike } from '../objects/plainObjects.js'
import { ValueSourceNode } from './ValueSourceNode.js'
import type { SqlPart } from './queryPart.js'

/** The class a subclass that carries a type adapter extends: the class of the data type without the adapter */
export const unadaptedClass: unique symbol = Symbol('ts-sql-query.unadaptedClass')

/** The type adapter of an adapted class */
const typeAdapterOfClassKey: unique symbol = Symbol('ts-sql-query.typeAdapterOfClassKey')
/** Whether an adapted class says the SQL data type of its adapter (a computed value has only its conversions) */
const keepsSqlDataTypeKey: unique symbol = Symbol('ts-sql-query.keepsSqlDataTypeKey')
/** The number given to a class of a data type, to index the subclasses kept in an adapter */
const classIdKey: unique symbol = Symbol('ts-sql-query.classIdKey')
/** The subclasses an adapter made, by the number of the class they extend */
const adaptedClassesKey: unique symbol = Symbol('ts-sql-query.adaptedClassesKey')

let lastClassId = 0

interface AdaptableClass {
    [typeAdapterOfClassKey]?: TypeAdapter | undefined
    [keepsSqlDataTypeKey]?: boolean | undefined
    [unadaptedClass]?: DataTypeClass | undefined
    [classIdKey]?: number | undefined
}

interface AdapterWithClasses {
    [adaptedClassesKey]?: Array<DataTypeClass | undefined> | undefined
}

export function unadaptedClassOf(typeClass: DataTypeClass): DataTypeClass {
    return (typeClass as AdaptableClass)[unadaptedClass] ?? typeClass
}

/**
 * The class of a value source of that data type with that type adapter (the class itself without an adapter). With
 * `withSqlDataType` false, the class has the conversions of the adapter but not its SQL data type: a value computed
 * from a column is not a value of that column
 */
export function adaptedTypeClassOf(typeClass: DataTypeClass, typeAdapter: TypeAdapter | undefined, withSqlDataType: boolean = true): DataTypeClass {
    const base = unadaptedClassOf(typeClass)
    if (!typeAdapter) {
        return base
    }
    const baseClass = base as AdaptableClass
    // Own property: a class inherits the statics of the class it extends
    let id = Object.hasOwn(baseClass, classIdKey) ? baseClass[classIdKey]! : undefined
    if (id === undefined) {
        id = ++lastClassId
        Object.defineProperty(baseClass, classIdKey, { value: id })
    }
    const adapter = typeAdapter as AdapterWithClasses
    let classes = adapter[adaptedClassesKey]
    // Two classes for each class and adapter: with the SQL data type of the adapter, and without it
    const index = withSqlDataType ? id * 2 : id * 2 + 1
    const existing = classes?.[index]
    if (existing) {
        return existing
    }
    const adapted = createAdaptedClass(base, typeAdapter, withSqlDataType)
    if (!classes) {
        // An adapter that can't take a property (a frozen object of the user) can't keep its subclasses: one is
        // created on each call
        if (!Object.isExtensible(adapter)) {
            return adapted
        }
        classes = []
        Object.defineProperty(adapter, adaptedClassesKey, { value: classes })
    }
    classes[index] = adapted
    return adapted
}

function createAdaptedClass(base: DataTypeClass, typeAdapter: TypeAdapter, withSqlDataType: boolean): DataTypeClass {
    // It only carries the adapter: the chain of the conversions applies it (NextTypeAdapter)
    const Base = base as unknown as abstract new () => object
    const adapted = class extends Base {} as unknown as AdaptableClass
    Object.defineProperty(adapted, 'name', { value: (base as unknown as { name: string }).name })
    Object.defineProperty(adapted, typeAdapterOfClassKey, { value: typeAdapter })
    Object.defineProperty(adapted, unadaptedClass, { value: base })
    Object.defineProperty(adapted, keepsSqlDataTypeKey, { value: withSqlDataType })
    return adapted as unknown as DataTypeClass
}

/** The class of a value source the user holds; a part (with `toSql`) is not one: its class is its node's `valueSource` */
export function classOf(valueSource: object & { readonly toSql?: never }): DataTypeClass {
    return valueSource.constructor as unknown as DataTypeClass
}

export function typeAdapterOf(typeClass: DataTypeClass): TypeAdapter | undefined {
    return (typeClass as AdaptableClass)[typeAdapterOfClassKey]
}

/** The type adapter of a value source: the one of its class */
export function typeAdapterOfValueSource(valueSource: object): TypeAdapter | undefined {
    return (valueSource.constructor as AdaptableClass)[typeAdapterOfClassKey]
}

/** The SQL data type a class of a data type says: the one of its type adapter, unless it is a computed value */
export function sqlDataTypeOf(typeClass: DataTypeClass): SqlDataType | undefined {
    const adaptable = typeClass as AdaptableClass
    return adaptable[keepsSqlDataTypeKey] ? adaptable[typeAdapterOfClassKey]?.sqlDataType : undefined
}

/** The class of a part when it is a node of a value source; undefined for an operand the SQL builder wraps */
export function classOfPart(part: SqlPart): DataTypeClass | undefined {
    return part instanceof ValueSourceNode ? classOf(part.valueSource) : undefined
}

/** The SQL data type the class of a part says, when the part is a node of a value source (see classOfPart) */
export function sqlDataTypeOfPart(part: SqlPart): SqlDataType | undefined {
    return part instanceof ValueSourceNode ? sqlDataTypeOf(classOf(part.valueSource)) : undefined
}

/**
 * The class of a value whose value is the one of the value source given, in the data type given (nullIfValue,
 * valueWhenNull, max, a no-op, ...): its type adapter as it has it, with its SQL data type if it has it
 */
export function keptClassOf(valueSource: object, typeClass: DataTypeClass): DataTypeClass {
    const adaptable = valueSource.constructor as AdaptableClass
    return adaptedTypeClassOf(typeClass, adaptable[typeAdapterOfClassKey], adaptable[keepsSqlDataTypeKey] ?? true)
}

/**
 * The class of a value computed from the value source given, of the same data type (add, concat, sum, ...): the
 * conversions of its type adapter, without its SQL data type
 */
export function computedClassOf(valueSource: object, typeClass: DataTypeClass): DataTypeClass {
    return adaptedTypeClassOf(typeClass, (valueSource.constructor as AdaptableClass)[typeAdapterOfClassKey], false)
}

/**
 * The class of a text computed from texts (concat, replace, substr, trim, ...): a large object when one of them is, and a
 * national text when one of them is, as Oracle, SQL Server, MySQL and MariaDB give it; without a length, which each
 * database computes its own way. Without either, the class of the data type: a text computed from a column is not a
 * value of that column. The operands that aren't value sources (a text given to the operation) count as plain texts
 */
export function computedTextClassOf(typeClass: DataTypeClass, receiver: object, operand?: unknown, operand2?: unknown): DataTypeClass {
    const largeObject = isLargeObjectText(receiver) || isLargeObjectText(operand) || isLargeObjectText(operand2)
    const national = isNationalText(receiver) || isNationalText(operand) || isNationalText(operand2)
    if (!largeObject && !national) {
        return typeClass
    }
    const index = (largeObject ? 1 : 0) + (national ? 2 : 0)
    let adapter = computedTextAdapters[index]
    if (!adapter) {
        const sqlDataType: SqlDataType =
            largeObject && national
                ? { family: 'character string', largeObject: true, national: true }
                : largeObject
                  ? { family: 'character string', largeObject: true }
                  : { family: 'character string', national: true }
        adapter = computedTextAdapters[index] = new ComputedTextAdapter(sqlDataType)
    }
    return adaptedTypeClassOf(typeClass, adapter)
}

/** Whether the class is the one of a computed text that says it is a large object or a national text */
export function isComputedTextClass(typeClass: DataTypeClass): boolean {
    return (typeClass as AdaptableClass)[typeAdapterOfClassKey] instanceof ComputedTextAdapter
}

/**
 * The class of a value whose SQL is a date and time declared without zone (see the SQL builder's
 * _isDeclaredWithoutZone), in another data type of the same value (a localDateTime as an instant, an instant as its date
 * and time): with that declaration, so the operations on it write it as it is too; the class of the data type otherwise.
 * Without the type adapter of the value, whose conversions are of its own data type
 */
export function wallClockClassOf(valueSource: object, typeClass: DataTypeClass): DataTypeClass {
    const sqlDataType = sqlDataTypeOf(classOf(valueSource))
    if (sqlDataType?.family !== 'datetime' || sqlDataType.fields !== 'timestamp' || sqlDataType.timeZone !== 'none') {
        return typeClass
    }
    const precision = sqlDataType.precision
    // By its digits of the fraction of a second, 0 to 9, or unknown (10)
    const index = precision === undefined ? 10 : precision
    if (!Number.isInteger(index) || index < 0 || index > 10) {
        return typeClass
    }
    let adapter = wallClockAdapters[index]
    if (!adapter) {
        adapter = wallClockAdapters[index] = new WallClockAdapter({ family: 'datetime', fields: 'timestamp', precision, timeZone: 'none' })
    }
    return adaptedTypeClassOf(typeClass, adapter)
}

/** The adapters of the dates and times declared without zone, by their digits of the fraction of a second (10: unknown) */
const wallClockAdapters: Array<WallClockAdapter | undefined> = []

/** The SQL data type of a date and time without zone, without conversions */
class WallClockAdapter implements TypeAdapter {
    readonly sqlDataType: SqlDataType
    constructor(sqlDataType: SqlDataType) {
        this.sqlDataType = sqlDataType
    }
}

/** The adapters of the computed texts, by large object (1) and national (2): created the first time each is needed */
const computedTextAdapters: Array<ComputedTextAdapter | undefined> = []

/** The SQL data type of a computed text, without conversions */
class ComputedTextAdapter implements TypeAdapter {
    readonly sqlDataType: SqlDataType
    constructor(sqlDataType: SqlDataType) {
        this.sqlDataType = sqlDataType
    }
}

function textSqlDataTypeOf(value: unknown): CharacterStringSqlDataType | undefined {
    if (!isObjectLike(value)) {
        return undefined
    }
    const sqlDataType = sqlDataTypeOf(classOf(value))
    return sqlDataType?.family === 'character string' ? sqlDataType : undefined
}

function isLargeObjectText(value: unknown): boolean {
    return textSqlDataTypeOf(value)?.largeObject === true
}

function isNationalText(value: unknown): boolean {
    return textSqlDataTypeOf(value)?.national === true
}
