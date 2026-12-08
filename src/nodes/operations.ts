import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type {
    SqlBuilder,
    SqlOperation,
    SqlOperation1,
    SqlOperation2,
    SqlOperationOfPart2,
    SqlFunction0,
    SqlComparator0,
    SqlBoolean0,
} from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { AnyValueSource, OptionalType } from '../typeSystem/valueSource.js'
import { type ValueSourceNode, ReceiverNode, type NodeValueSource, type ValueSourceOf, newValueSource, asNodeValueSource } from './ValueSourceNode.js'
import { typeClassOf } from './dataTypeClassOf.js'
import { impl } from './impl.js'
import { addInlineQueryWiths, selectDataOf } from './inlineSelect.js'
import { getOptionalType2 } from './operands.js'
import { classOf, isComputedTextClass, keptClassOf, unadaptedClassOf } from './adaptedTypeClass.js'
import type { AnyType } from '../typeSystem/base.js'
import {
    type Discovery,
    oldValuesOf,
    valuesForInsertOf,
    hasAggregationIn,
    isAllowedIn,
    registerRequiredColumnOf,
    registerTableOrViewOf,
    addWithsOf,
    QueryPart,
    operandOf,
    operandsOf,
} from './queryPart.js'

/**
 * The class the values given to an operation are converted with: the one of its result when it is of the data type of
 * the receiver (a value computed from it, or one of its values: the result says whether it keeps the type adapter and
 * its SQL data type), and the one of the receiver otherwise (a value compared with a column takes the column's)
 */
function argumentClassOf(node: ValueSourceNode, receiver: NodeValueSource, operation: keyof SqlOperation): DataTypeClass {
    if (scalarOperations.has(operation)) {
        // A number without a unit (a factor, a divisor, a number of decimals, an exponent, a base): the data type of
        // the receiver (the SQL builder decides by it), without its type adapter
        return unadaptedClassOf(classOf(receiver))
    }
    const result = classOf(node.valueSource)
    const receiverClass = classOf(receiver)
    if (unadaptedClassOf(result) !== unadaptedClassOf(receiverClass)) {
        return receiverClass
    }
    // A text given to an operation that gives a large object or a national text is a plain text
    return isComputedTextClass(result) ? unadaptedClassOf(result) : result
}

/** The operations whose value is a number without a unit, not a value of the data type of the receiver */
const scalarOperations = new Set<keyof SqlOperation>(['multiply', 'divide', 'roundn', 'power', 'logn', 'atan2'])

/** The column of the previous row in a hierarchical query (`connect by prior` of Oracle) */
export function priorOf(valueSource: AnyValueSource | AnyType | NodeValueSource): NodeValueSource {
    const vs = asNodeValueSource(valueSource)
    return newSqlOperation0ValueSource('prior', vs, keptClassOf(vs, typeClassOf(vs)), vs[impl].optionalType)
}

/** A function or an operator of the receiver alone (abs, length, negate, ...) */
export class SqlOperation0Node extends ReceiverNode {
    readonly operation: keyof SqlFunction0 | keyof SqlBoolean0

    constructor(optionalType: OptionalType, receiver: NodeValueSource, operation: keyof SqlFunction0 | keyof SqlBoolean0) {
        super(optionalType, receiver)
        this.operation = operation
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[this.operation](context, this.receiver)
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
}

export type SqlOperation0ValueSource = ValueSourceOf<SqlOperation0Node>

function newSqlOperation0ValueSource(
    operation: keyof SqlFunction0 | keyof SqlBoolean0,
    valueSource: AnyType | NodeValueSource,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): SqlOperation0ValueSource {
    return newValueSource(typeClass, new SqlOperation0Node(optionalType, asNodeValueSource(valueSource), operation))
}

/** The receiver with a collation */
class SqlOperationCollateNode extends ReceiverNode {
    readonly collation: string

    constructor(optionalType: OptionalType, receiver: NodeValueSource, collation: string) {
        super(optionalType, receiver)
        this.collation = collation
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder.collate(context, this.receiver, this.collation)
    }
    override operationName(): keyof SqlOperation {
        return 'collate'
    }
}

export function newSqlOperationCollateValueSource(
    valueSource: AnyType | NodeValueSource,
    collation: string,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): NodeValueSource {
    return newValueSource(typeClass, new SqlOperationCollateNode(optionalType, asNodeValueSource(valueSource), collation))
}

/** `isNull` / `isNotNull` of the receiver */
class SqlOperationIsNullNode extends ReceiverNode {
    readonly operation: keyof SqlComparator0

    constructor(optionalType: OptionalType, receiver: NodeValueSource, operation: keyof SqlComparator0) {
        super(optionalType, receiver)
        this.operation = operation
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[this.operation](context, this.receiver)
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
}

export function newSqlOperationIsNullValueSource(
    operation: keyof SqlComparator0,
    valueSource: AnyType | NodeValueSource,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): NodeValueSource {
    return newValueSource(typeClass, new SqlOperationIsNullNode(optionalType, asNodeValueSource(valueSource), operation))
}

/** What an operation of the receiver with one operand is and reaches, applied always or only when the operand has a value */
export abstract class SqlOperation1BaseNode extends ReceiverNode {
    readonly operation: keyof SqlOperation1
    readonly value: unknown
    readonly valuePart: QueryPart | undefined

    constructor(optionalType: OptionalType, receiver: NodeValueSource, operation: keyof SqlOperation1, value: unknown) {
        super(optionalType, receiver)
        this.operation = operation
        this.value = operandOf(value)
        this.valuePart = this.value instanceof QueryPart ? this.value : undefined
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[this.operation](
            context,
            sqlBuilder.typedOperand(this.receiver, this.operation, this.value),
            this.value,
            argumentClassOf(this, this.receiver.valueSource, this.operation),
        )
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
    override addWiths(discovery: Discovery, withs: Array<AnyTableOrView>): void {
        this.receiver.addWiths(discovery, withs)
        this.valuePart?.addWiths(discovery, withs)
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        this.receiver.registerTableOrView(discovery, requiredTablesOrViews)
        this.valuePart?.registerTableOrView(discovery, requiredTablesOrViews)
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        this.receiver.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        this.valuePart?.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return this.receiver.getOldValues(discovery) || this.valuePart?.getOldValues(discovery)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return this.receiver.getValuesForInsert(discovery) || this.valuePart?.getValuesForInsert(discovery)
    }
    override isAllowed(discovery: Discovery): boolean {
        return this.receiver.isAllowed(discovery) && (this.valuePart === undefined || this.valuePart.isAllowed(discovery))
    }
    override hasAggregation(discovery: Discovery): boolean {
        return this.receiver.hasAggregation(discovery) || (this.valuePart !== undefined && this.valuePart.hasAggregation(discovery))
    }
}

/** A function or an operator of the receiver with one operand (equals, add, concat, valueWhenNull, is, ...); the flattening of a concat recognises it by its class */
export class SqlOperation1Node extends SqlOperation1BaseNode {}

export type SqlOperation1ValueSource = ValueSourceOf<SqlOperation1Node>

export function newSqlOperation1ValueSource(
    operation: keyof SqlOperation1,
    valueSource: AnyType | NodeValueSource,
    value: unknown,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): SqlOperation1ValueSource {
    return newValueSource(typeClass, new SqlOperation1Node(optionalType, asNodeValueSource(valueSource), operation, value))
}

/** What `in` / `notIn` with a list, a value source or a select is and reaches, applied always or only with a value */
export abstract class SqlOperationInBaseNode extends ReceiverNode {
    readonly operation: 'inList' | 'notInList'
    readonly value: unknown

    constructor(optionalType: OptionalType, receiver: NodeValueSource, operation: 'inList' | 'notInList', value: unknown) {
        super(optionalType, receiver)
        this.operation = operation
        this.value = Array.isArray(value) ? operandsOf(value) : operandOf(value)
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[this.operation](
            context,
            sqlBuilder.typedOperand(this.receiver, this.operation, this.value),
            this.value,
            argumentClassOf(this, this.receiver.valueSource, this.operation),
        )
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
    override addWiths(discovery: Discovery, withs: Array<AnyTableOrView>): void {
        this.receiver.addWiths(discovery, withs)
        const values = this.value
        if (Array.isArray(values)) {
            for (let i = 0, length = values.length; i < length; i++) {
                addWithsOf(values[i], discovery, withs)
            }
        } else {
            const selectData = selectDataOf(values)
            if (selectData) {
                addInlineQueryWiths(discovery, withs, selectData)
            } else {
                addWithsOf(values, discovery, withs)
            }
        }
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        this.receiver.registerTableOrView(discovery, requiredTablesOrViews)
        const values = this.value
        if (Array.isArray(values)) {
            for (let i = 0, length = values.length; i < length; i++) {
                registerTableOrViewOf(values[i], discovery, requiredTablesOrViews)
            }
        } else {
            registerTableOrViewOf(values, discovery, requiredTablesOrViews)
        }
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        this.receiver.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        const values = this.value
        if (Array.isArray(values)) {
            for (let i = 0, length = values.length; i < length; i++) {
                registerRequiredColumnOf(values[i], discovery, requiredColumns, onlyForTablesOrViews)
            }
        } else {
            registerRequiredColumnOf(values, discovery, requiredColumns, onlyForTablesOrViews)
        }
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        let result = this.receiver.getOldValues(discovery)
        if (result) {
            return result
        }
        const values = this.value
        if (Array.isArray(values)) {
            for (let i = 0, length = values.length; i < length; i++) {
                result = oldValuesOf(values[i], discovery)
                if (result) {
                    return result
                }
            }
        } else {
            return oldValuesOf(values, discovery)
        }
        return undefined
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        let result = this.receiver.getValuesForInsert(discovery)
        if (result) {
            return result
        }
        const values = this.value
        if (Array.isArray(values)) {
            for (let i = 0, length = values.length; i < length; i++) {
                result = valuesForInsertOf(values[i], discovery)
                if (result) {
                    return result
                }
            }
        } else {
            return valuesForInsertOf(values, discovery)
        }
        return undefined
    }
    override isAllowed(discovery: Discovery): boolean {
        let result = this.receiver.isAllowed(discovery)
        if (!result) {
            return false
        }
        const values = this.value
        if (Array.isArray(values)) {
            for (let i = 0, length = values.length; i < length; i++) {
                result = isAllowedIn(values[i], discovery)
                if (!result) {
                    return false
                }
            }
        } else {
            return isAllowedIn(values, discovery)
        }
        return true
    }
    override hasAggregation(discovery: Discovery): boolean {
        if (this.receiver.hasAggregation(discovery)) {
            return true
        }
        const values = this.value
        if (Array.isArray(values)) {
            for (let i = 0, length = values.length; i < length; i++) {
                if (hasAggregationIn(values[i], discovery)) {
                    return true
                }
            }
            return false
        }
        return hasAggregationIn(values, discovery)
    }
}

/** `in` / `notIn` with a list, a value source or a select */
class SqlOperationInNode extends SqlOperationInBaseNode {}

export function newSqlOperationInValueSource(
    operation: 'inList' | 'notInList',
    valueSource: AnyType | NodeValueSource,
    value: unknown,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): NodeValueSource {
    return newValueSource(typeClass, new SqlOperationInNode(optionalType, asNodeValueSource(valueSource), operation, value))
}

/** What a function of the receiver with two operands is and reaches, applied always or only when the operands have a value */
/** A node of a receiver and two operands: it reaches what its receiver and the parts of its operands reach */
abstract class TwoOperandsNode extends ReceiverNode {
    readonly valuePart: QueryPart | undefined
    readonly value2Part: QueryPart | undefined

    constructor(optionalType: OptionalType, receiver: NodeValueSource, valuePart: QueryPart | undefined, value2Part: QueryPart | undefined) {
        super(optionalType, receiver)
        this.valuePart = valuePart
        this.value2Part = value2Part
    }
    override addWiths(discovery: Discovery, withs: Array<AnyTableOrView>): void {
        this.receiver.addWiths(discovery, withs)
        this.valuePart?.addWiths(discovery, withs)
        this.value2Part?.addWiths(discovery, withs)
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        this.receiver.registerTableOrView(discovery, requiredTablesOrViews)
        this.valuePart?.registerTableOrView(discovery, requiredTablesOrViews)
        this.value2Part?.registerTableOrView(discovery, requiredTablesOrViews)
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        this.receiver.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        this.valuePart?.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        this.value2Part?.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return this.receiver.getOldValues(discovery) || this.valuePart?.getOldValues(discovery) || this.value2Part?.getOldValues(discovery)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return this.receiver.getValuesForInsert(discovery) || this.valuePart?.getValuesForInsert(discovery) || this.value2Part?.getValuesForInsert(discovery)
    }
    override isAllowed(discovery: Discovery): boolean {
        return (
            this.receiver.isAllowed(discovery) &&
            (this.valuePart === undefined || this.valuePart.isAllowed(discovery)) &&
            (this.value2Part === undefined || this.value2Part.isAllowed(discovery))
        )
    }
    override hasAggregation(discovery: Discovery): boolean {
        return (
            this.receiver.hasAggregation(discovery) ||
            (this.valuePart !== undefined && this.valuePart.hasAggregation(discovery)) ||
            (this.value2Part !== undefined && this.value2Part.hasAggregation(discovery))
        )
    }
}

export abstract class SqlOperation2BaseNode extends TwoOperandsNode {
    readonly operation: keyof SqlOperation2
    readonly value: unknown
    readonly value2: unknown

    constructor(optionalType: OptionalType, receiver: NodeValueSource, operation: keyof SqlOperation2, value: unknown, value2: unknown) {
        const operand = operandOf(value)
        const operand2 = operandOf(value2)
        super(optionalType, receiver, operand instanceof QueryPart ? operand : undefined, operand2 instanceof QueryPart ? operand2 : undefined)
        this.operation = operation
        this.value = operand
        this.value2 = operand2
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[this.operation](
            context,
            sqlBuilder.typedOperand(this.receiver, this.operation, this.value, this.value2),
            this.value,
            this.value2,
            argumentClassOf(this, this.receiver.valueSource, this.operation),
        )
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
}

/** A function of the receiver with two operands (between, substr, replaceAll, ...) */
export class SqlOperation2Node extends SqlOperation2BaseNode {}

export type SqlOperation2ValueSource = ValueSourceOf<SqlOperation2Node>

export function newSqlOperation2ValueSource(
    operation: keyof SqlOperation2,
    valueSource: AnyType | NodeValueSource,
    value: unknown,
    value2: unknown,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): SqlOperation2ValueSource {
    return newValueSource(typeClass, new SqlOperation2Node(optionalType, asNodeValueSource(valueSource), operation, value, value2))
}

/**
 * A function of the receiver with two operands whose first one is always a value source (the other value of a
 * difference, the zoned date and time a wall clock refers to), which the SQL builder receives as its node, and whose
 * second one is an option
 */
export class SqlOperationOfPart2Node extends TwoOperandsNode {
    readonly operation: keyof SqlOperationOfPart2
    readonly value: ValueSourceNode
    readonly value2: unknown

    constructor(optionalType: OptionalType, receiver: NodeValueSource, operation: keyof SqlOperationOfPart2, value: NodeValueSource, value2: unknown) {
        const operand = value[impl]
        const operand2 = operandOf(value2)
        super(optionalType, receiver, operand, operand2 instanceof QueryPart ? operand2 : undefined)
        this.operation = operation
        this.value = operand
        this.value2 = operand2
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[this.operation](
            context,
            sqlBuilder.typedOperand(this.receiver, this.operation, this.value, this.value2),
            this.value,
            this.value2,
            argumentClassOf(this, this.receiver.valueSource, this.operation),
        )
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
}

export function newSqlOperationOfPart2ValueSource(
    operation: keyof SqlOperationOfPart2,
    valueSource: AnyType | NodeValueSource,
    value: AnyType | AnyValueSource | NodeValueSource,
    value2: unknown,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): ValueSourceOf<SqlOperationOfPart2Node> {
    return newValueSource(typeClass, new SqlOperationOfPart2Node(optionalType, asNodeValueSource(valueSource), operation, asNodeValueSource(value), value2))
}

/** The SQL of the receiver as it is, with another optionality or class */
export class NoopNode extends ReceiverNode {
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this.receiver.toSql(sqlBuilder, context, forceTypeCast)
    }
}

export function newNoopValueSource(valueSource: AnyType | NodeValueSource, typeClass: DataTypeClass, optionalType: OptionalType): NodeValueSource {
    return newValueSource(typeClass, new NoopNode(optionalType, asNodeValueSource(valueSource)))
}

/** An operation of the value source alone, whose result has the class given (with its type adapter, if any) */
export function operation0(
    valueSource: AnyType | AnyValueSource | NodeValueSource,
    operation: keyof SqlFunction0 | keyof SqlBoolean0,
    typeClass: DataTypeClass,
): NodeValueSource {
    const vs = asNodeValueSource(valueSource)
    return newSqlOperation0ValueSource(operation, vs, typeClass, vs[impl].optionalType)
}

/** An operation of the value source with a value, whose result has the class given (with its type adapter, if any) */
export function operation1(valueSource: AnyType | AnyValueSource, operation: keyof SqlOperation1, value: unknown, typeClass: DataTypeClass): NodeValueSource {
    const vs = asNodeValueSource(valueSource)
    return newSqlOperation1ValueSource(operation, vs, value, typeClass, getOptionalType2(vs, value))
}
