import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation, SqlOperation1, SqlOperation2, SqlFunction0, SqlComparator0, SqlBoolean0 } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import type { DBColumn } from '../tables/Column.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { AnyValueSource, OptionalType } from '../typeSystem/valueSource.js'
import { ValueSourceNode, ReceiverNode, type NodeValueSource, type ValueSourceOf, newValueSource, __asNodeValueSource } from './NodeStrategy.js'
import { __typeClassOf } from './dataTypeClassOf.js'
import { impl } from './impl.js'
import { __addInlineQueryWiths, selectDataOf } from './inlineSelect.js'
import { getOptionalType2 } from './operands.js'
import { __classOf, __isComputedTextClass, __keptClassOf, __unadaptedClassOf } from './adaptedTypeClass.js'
import type { AnyType } from '../typeSystem/base.js'
import { type Discovery, __getOldValues, __getValuesForInsert, __hasAggregation, __isAllowed, __registerRequiredColumn, __registerTableOrView, __addWiths, QueryPart, operandOf, operandsOf } from './queryPart.js'

/**
 * The class the values given to an operation are converted with: the one of its result when it is of the data type of
 * the receiver (a value computed from it, or one of its values: the result says whether it keeps the type adapter and
 * its SQL data type), and the one of the receiver otherwise (a value compared with a column takes the column's)
 */
function argumentClassOf(node: ValueSourceNode, receiver: NodeValueSource, operation: string): DataTypeClass {
    if (scalarOperations.has(operation)) {
        // A number without a unit (a factor, a divisor, a number of decimals, an exponent, a base): the data type of
        // the receiver (the SQL builder decides by it), without its type adapter
        return __unadaptedClassOf(__classOf(receiver))
    }
    const result = __classOf(node.valueSource)
    const receiverClass = __classOf(receiver)
    if (__unadaptedClassOf(result) !== __unadaptedClassOf(receiverClass)) {
        return receiverClass
    }
    // A text given to an operation that gives a large object or a national text is a plain text
    return __isComputedTextClass(result) ? __unadaptedClassOf(result) : result
}

/** The operations whose value is a number without a unit, not a value of the data type of the receiver */
const scalarOperations = new Set(['_multiply', '_divide', '_roundn', '_power', '_logn', '_atan2'])

/** The column of the previous row in a hierarchical query (`connect by prior` of Oracle) */
export function __priorOf(valueSource: AnyValueSource | AnyType | NodeValueSource): any {
    const vs = __asNodeValueSource(valueSource)
    return __newSqlOperation0ValueSource('_prior', vs, __keptClassOf(vs, __typeClassOf(vs)), vs[impl].optionalType)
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

function __newSqlOperation0ValueSource(operation: keyof SqlFunction0 | keyof SqlBoolean0, valueSource: AnyType | NodeValueSource, typeClass: DataTypeClass, optionalType: OptionalType): SqlOperation0ValueSource {
    return newValueSource(typeClass, new SqlOperation0Node(optionalType, valueSource as NodeValueSource, operation))
}

/** The receiver with a collation */
class SqlOperationCollateNode extends ReceiverNode {
    readonly collation: string

    constructor(optionalType: OptionalType, receiver: NodeValueSource, collation: string) {
        super(optionalType, receiver)
        this.collation = collation
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._collate(context, this.receiver, this.collation)
    }
    override operationName(): keyof SqlOperation {
        return '_collate'
    }
}

export function __newSqlOperationCollateValueSource(valueSource: AnyType | NodeValueSource, collation: string, typeClass: DataTypeClass, optionalType: OptionalType): NodeValueSource {
    return newValueSource(typeClass, new SqlOperationCollateNode(optionalType, valueSource as NodeValueSource, collation))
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

export function __newSqlOperationIsNullValueSource(operation: keyof SqlComparator0, valueSource: AnyType | NodeValueSource, typeClass: DataTypeClass, optionalType: OptionalType): NodeValueSource {
    return newValueSource(typeClass, new SqlOperationIsNullNode(optionalType, valueSource as NodeValueSource, operation))
}

/** What an operation of the receiver with one operand is and reaches, applied always or only when the operand has a value */
export abstract class SqlOperation1BaseNode extends ReceiverNode {
    readonly operation: keyof SqlOperation1
    readonly value: any
    readonly valuePart: QueryPart | undefined

    constructor(optionalType: OptionalType, receiver: NodeValueSource, operation: keyof SqlOperation1, value: any) {
        super(optionalType, receiver)
        this.operation = operation
        this.value = operandOf(value)
        this.valuePart = this.value instanceof QueryPart ? this.value : undefined
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[this.operation](context, sqlBuilder._typedOperand(this.receiver, this.operation, this.value), this.value, argumentClassOf(this, this.receiver.valueSource, this.operation))
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
    override addWiths(discovery: Discovery, withs: Array<IWithView<any>>): void {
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

/** A function or an operator of the receiver with one operand (equals, add, concat, valueWhenNull, is, ...); the flattening of a concat recognises it (`__isOperation1`) */
export class SqlOperation1Node extends SqlOperation1BaseNode {
}

export type SqlOperation1ValueSource = ValueSourceOf<SqlOperation1Node>

export function __newSqlOperation1ValueSource(operation: keyof SqlOperation1, valueSource: AnyType | NodeValueSource, value: any, typeClass: DataTypeClass, optionalType: OptionalType): SqlOperation1ValueSource {
    return newValueSource(typeClass, new SqlOperation1Node(optionalType, valueSource as NodeValueSource, operation, value))
}

/** What `in` / `notIn` with a list, a value source or a select is and reaches, applied always or only with a value */
export abstract class SqlOperationInBaseNode extends ReceiverNode {
    readonly operation: '_in' | '_notIn'
    readonly value: any

    constructor(optionalType: OptionalType, receiver: NodeValueSource, operation: '_in' | '_notIn', value: any) {
        super(optionalType, receiver)
        this.operation = operation
        this.value = Array.isArray(value) ? operandsOf(value) : operandOf(value)
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[this.operation](context, sqlBuilder._typedOperand(this.receiver, this.operation, this.value), this.value, argumentClassOf(this, this.receiver.valueSource, this.operation))
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
    override addWiths(discovery: Discovery, withs: Array<IWithView<any>>): void {
        this.receiver.addWiths(discovery, withs)
        const values = this.value
        if (Array.isArray(values)) {
            for (let i = 0, length = values.length; i < length; i++) {
                __addWiths(values[i], discovery, withs)
            }
        } else {
            const selectData = selectDataOf(values)
            if (selectData) {
                __addInlineQueryWiths(discovery, withs, selectData)
            } else {
                __addWiths(values, discovery, withs)
            }
        }
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        this.receiver.registerTableOrView(discovery, requiredTablesOrViews)
        const values = this.value
        if (Array.isArray(values)) {
            for (let i = 0, length = values.length; i < length; i++) {
                __registerTableOrView(values[i], discovery, requiredTablesOrViews)
            }
        } else {
            __registerTableOrView(values, discovery, requiredTablesOrViews)
        }
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        this.receiver.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        const values = this.value
        if (Array.isArray(values)) {
            for (let i = 0, length = values.length; i < length; i++) {
                __registerRequiredColumn(values[i], discovery, requiredColumns, onlyForTablesOrViews)
            }
        } else {
            __registerRequiredColumn(values, discovery, requiredColumns, onlyForTablesOrViews)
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
                result = __getOldValues(values[i], discovery)
                if (result) {
                    return result
                }
            }
        } else {
            return __getOldValues(values, discovery)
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
                result = __getValuesForInsert(values[i], discovery)
                if (result) {
                    return result
                }
            }
        } else {
            return __getValuesForInsert(values, discovery)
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
                result = __isAllowed(values[i], discovery)
                if (!result) {
                    return false
                }
            }
        } else {
            return __isAllowed(values, discovery)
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
                if (__hasAggregation(values[i], discovery)) {
                    return true
                }
            }
            return false
        }
        return __hasAggregation(values, discovery)
    }
}

/** `in` / `notIn` with a list, a value source or a select */
class SqlOperationInNode extends SqlOperationInBaseNode {
}

export function __newSqlOperationInValueSource(operation: '_in' | '_notIn', valueSource: AnyType | NodeValueSource, value: any, typeClass: DataTypeClass, optionalType: OptionalType): NodeValueSource {
    return newValueSource(typeClass, new SqlOperationInNode(optionalType, valueSource as NodeValueSource, operation, value))
}

/** What a function of the receiver with two operands is and reaches, applied always or only when the operands have a value */
export abstract class SqlOperation2BaseNode extends ReceiverNode {
    readonly operation: keyof SqlOperation2
    readonly value: any
    readonly value2: any
    readonly valuePart: QueryPart | undefined
    readonly value2Part: QueryPart | undefined

    constructor(optionalType: OptionalType, receiver: NodeValueSource, operation: keyof SqlOperation2, value: any, value2: any) {
        super(optionalType, receiver)
        this.operation = operation
        this.value = operandOf(value)
        this.value2 = operandOf(value2)
        this.valuePart = this.value instanceof QueryPart ? this.value : undefined
        this.value2Part = this.value2 instanceof QueryPart ? this.value2 : undefined
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[this.operation](context, sqlBuilder._typedOperand(this.receiver, this.operation, this.value, this.value2), this.value, this.value2, argumentClassOf(this, this.receiver.valueSource, this.operation))
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
    override addWiths(discovery: Discovery, withs: Array<IWithView<any>>): void {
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
        return this.receiver.isAllowed(discovery) && (this.valuePart === undefined || this.valuePart.isAllowed(discovery)) && (this.value2Part === undefined || this.value2Part.isAllowed(discovery))
    }
    override hasAggregation(discovery: Discovery): boolean {
        return this.receiver.hasAggregation(discovery) || (this.valuePart !== undefined && this.valuePart.hasAggregation(discovery)) || (this.value2Part !== undefined && this.value2Part.hasAggregation(discovery))
    }
}

/** A function of the receiver with two operands (between, substr, replaceAll, ...) */
export class SqlOperation2Node extends SqlOperation2BaseNode {
}

export type SqlOperation2ValueSource = ValueSourceOf<SqlOperation2Node>

export function __newSqlOperation2ValueSource(operation: keyof SqlOperation2, valueSource: AnyType | NodeValueSource, value: any, value2: any, typeClass: DataTypeClass, optionalType: OptionalType): SqlOperation2ValueSource {
    return newValueSource(typeClass, new SqlOperation2Node(optionalType, valueSource as NodeValueSource, operation, value, value2))
}

/** The SQL of the receiver as it is, with another optionality or class */
export class NoopNode extends ReceiverNode {
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this.receiver.toSql(sqlBuilder, context, forceTypeCast)
    }
}

export function __newNoopValueSource(valueSource: AnyType | NodeValueSource, typeClass: DataTypeClass, optionalType: OptionalType): NodeValueSource {
    return newValueSource(typeClass, new NoopNode(optionalType, valueSource as NodeValueSource))
}

/** An operation of the value source alone, whose result has the class given (with its type adapter, if any) */
export function __operation0(valueSource: AnyType | AnyValueSource, operation: keyof SqlFunction0 | keyof SqlBoolean0, typeClass: DataTypeClass): any {
    const vs = __asNodeValueSource(valueSource)
    return __newSqlOperation0ValueSource(operation, vs, typeClass, vs[impl].optionalType)
}

/** An operation of the value source with a value, whose result has the class given (with its type adapter, if any) */
export function __operation1(valueSource: AnyType | AnyValueSource, operation: keyof SqlOperation1, value: any, typeClass: DataTypeClass): any {
    const vs = __asNodeValueSource(valueSource)
    return __newSqlOperation1ValueSource(operation, vs, value, typeClass, getOptionalType2(vs, value))
}
