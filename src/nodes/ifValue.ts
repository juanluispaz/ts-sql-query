import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation, SqlOperation1, SqlOperation2 } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { OptionalType } from '../typeSystem/valueSource.js'
import {
    ValueSourceNode,
    ReceiverNode,
    type NodeValueSource,
    type ValueSourceOf,
    asPublicValueSource,
    asNodeValueSource,
    newValueSource,
} from './ValueSourceNode.js'
import { SqlOperation1BaseNode, SqlOperation2BaseNode, SqlOperationInBaseNode } from './operations.js'
import type { AnyType } from '../typeSystem/base.js'
import { internalDataType } from '../typeSystem/dataTypeRegistry.js'
import type { Discovery } from './queryPart.js'
import type { BooleanConditionType } from '../typeSystem/logical.js'
import { impl } from './impl.js'

// The operations that disappear when an operand is not a value (`*IfValue`): the operation when its operands are values
// (`discovery.isValue`, decided when the SQL is written, as `allowEmptyString` only the connection knows); without one,
// the neutral (it writes nothing and reaches nothing) or its receiver (it is written and reaches as the receiver).
// Without a value an operation reaches only what it writes. See "The operations that disappear without a value" in
// src/typeSystem/README.md

/**
 * An operation of one operand that becomes the neutral without a value (`equalsIfValue`, `containsIfValue`, ...), or
 * that gives its receiver unchanged without a value (`concatIfValue`, ...)
 */
export class SqlOperation1IfValueNode extends SqlOperation1BaseNode {
    /** Without a value it is its receiver; otherwise the neutral */
    readonly receiverWhenNoValue: boolean

    constructor(optionalType: OptionalType, receiver: NodeValueSource, operation: keyof SqlOperation1, value: unknown, receiverWhenNoValue: boolean) {
        super(optionalType, receiver, operation, value)
        this.receiverWhenNoValue = receiverWhenNoValue
    }
    private hasValue(discovery: Discovery): boolean {
        return discovery.isValue(this.value)
    }
    override toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (this.hasValue(sqlBuilder.discovery)) {
            return super.toSql(sqlBuilder, context, forceTypeCast)
        }
        return this.receiverWhenNoValue ? this.receiver.toSql(sqlBuilder, context, forceTypeCast) : ''
    }
    override addWiths(discovery: Discovery, withs: Array<AnyTableOrView>): void {
        if (this.hasValue(discovery)) {
            super.addWiths(discovery, withs)
        } else if (this.receiverWhenNoValue) {
            this.receiver.addWiths(discovery, withs)
        }
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        if (this.hasValue(discovery)) {
            super.registerTableOrView(discovery, requiredTablesOrViews)
        } else if (this.receiverWhenNoValue) {
            this.receiver.registerTableOrView(discovery, requiredTablesOrViews)
        }
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (this.hasValue(discovery)) {
            super.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        } else if (this.receiverWhenNoValue) {
            this.receiver.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        }
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        if (this.hasValue(discovery)) {
            return super.getOldValues(discovery)
        }
        return this.receiverWhenNoValue ? this.receiver.getOldValues(discovery) : undefined
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        if (this.hasValue(discovery)) {
            return super.getValuesForInsert(discovery)
        }
        return this.receiverWhenNoValue ? this.receiver.getValuesForInsert(discovery) : undefined
    }
    override isAllowed(discovery: Discovery): boolean {
        if (this.hasValue(discovery)) {
            return super.isAllowed(discovery)
        }
        return this.receiverWhenNoValue ? this.receiver.isAllowed(discovery) : true
    }
    override hasAggregation(discovery: Discovery): boolean {
        if (this.hasValue(discovery)) {
            return super.hasAggregation(discovery)
        }
        return this.receiverWhenNoValue ? this.receiver.hasAggregation(discovery) : false
    }
}

export type SqlOperation1ValueSourceIfValueOrIgnore = ValueSourceOf<SqlOperation1IfValueNode>

export function newSqlOperation1ValueSourceIfValueOrNoop(
    operation: keyof SqlOperation1,
    valueSource: AnyType | NodeValueSource,
    value: unknown,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): NodeValueSource {
    return newValueSource(typeClass, new SqlOperation1IfValueNode(optionalType, asNodeValueSource(valueSource), operation, value, false))
}

export function newSqlOperation1ValueSourceIfValueOrIgnore(
    operation: keyof SqlOperation1,
    valueSource: AnyType | NodeValueSource,
    value: unknown,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): SqlOperation1ValueSourceIfValueOrIgnore {
    return newValueSource(typeClass, new SqlOperation1IfValueNode(optionalType, asNodeValueSource(valueSource), operation, value, true))
}

/** `inIfValue` / `notInIfValue`: the neutral without a value */
class SqlOperationInIfValueNode extends SqlOperationInBaseNode {
    private hasValue(discovery: Discovery): boolean {
        return discovery.isValue(this.value)
    }
    override toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (this.hasValue(sqlBuilder.discovery)) {
            return super.toSql(sqlBuilder, context, forceTypeCast)
        }
        return ''
    }
    override addWiths(discovery: Discovery, withs: Array<AnyTableOrView>): void {
        if (this.hasValue(discovery)) {
            super.addWiths(discovery, withs)
        }
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        if (this.hasValue(discovery)) {
            super.registerTableOrView(discovery, requiredTablesOrViews)
        }
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (this.hasValue(discovery)) {
            super.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        }
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        if (this.hasValue(discovery)) {
            return super.getOldValues(discovery)
        }
        return undefined
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        if (this.hasValue(discovery)) {
            return super.getValuesForInsert(discovery)
        }
        return undefined
    }
    override isAllowed(discovery: Discovery): boolean {
        if (this.hasValue(discovery)) {
            return super.isAllowed(discovery)
        }
        return true
    }
    override hasAggregation(discovery: Discovery): boolean {
        if (this.hasValue(discovery)) {
            return super.hasAggregation(discovery)
        }
        return false
    }
}

export function newSqlOperationInValueSourceIfValueOrNoop(
    operation: 'inList' | 'notInList',
    valueSource: AnyType | NodeValueSource,
    value: unknown,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): NodeValueSource {
    return newValueSource(typeClass, new SqlOperationInIfValueNode(optionalType, asNodeValueSource(valueSource), operation, value))
}

/** An operation of two operands that gives its receiver unchanged without a value (`replaceAllIfValue`, ...) */
class SqlOperation2IfValueNode extends SqlOperation2BaseNode {
    private hasValue(discovery: Discovery): boolean {
        return discovery.isValue(this.value) && discovery.isValue(this.value2)
    }
    override toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (this.hasValue(sqlBuilder.discovery)) {
            return super.toSql(sqlBuilder, context, forceTypeCast)
        }
        return this.receiver.toSql(sqlBuilder, context, forceTypeCast)
    }
    override addWiths(discovery: Discovery, withs: Array<AnyTableOrView>): void {
        if (this.hasValue(discovery)) {
            super.addWiths(discovery, withs)
        } else {
            this.receiver.addWiths(discovery, withs)
        }
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        if (this.hasValue(discovery)) {
            super.registerTableOrView(discovery, requiredTablesOrViews)
        } else {
            this.receiver.registerTableOrView(discovery, requiredTablesOrViews)
        }
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (this.hasValue(discovery)) {
            super.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        } else {
            this.receiver.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        }
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        if (this.hasValue(discovery)) {
            return super.getOldValues(discovery)
        }
        return this.receiver.getOldValues(discovery)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        if (this.hasValue(discovery)) {
            return super.getValuesForInsert(discovery)
        }
        return this.receiver.getValuesForInsert(discovery)
    }
    override isAllowed(discovery: Discovery): boolean {
        if (this.hasValue(discovery)) {
            return super.isAllowed(discovery)
        }
        return this.receiver.isAllowed(discovery)
    }
    override hasAggregation(discovery: Discovery): boolean {
        if (this.hasValue(discovery)) {
            return super.hasAggregation(discovery)
        }
        return this.receiver.hasAggregation(discovery)
    }
}

export function newSqlOperation2ValueSourceIfValueOrIgnore(
    operation: keyof SqlOperation2,
    valueSource: AnyType | NodeValueSource,
    value: unknown,
    value2: unknown,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): NodeValueSource {
    return newValueSource(typeClass, new SqlOperation2IfValueNode(optionalType, asNodeValueSource(valueSource), operation, value, value2))
}

/** A condition that becomes `true` or `false` when it is the neutral (`trueWhenNoValue`, `falseWhenNoValue`) */
class BooleanValueWhenNoValueNode extends ReceiverNode {
    readonly operation: 'trueLiteral' | 'falseLiteral'

    constructor(optionalType: OptionalType, receiver: NodeValueSource, operation: 'trueLiteral' | 'falseLiteral') {
        super(optionalType, receiver)
        this.operation = operation
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        const sql = this.receiver.toSql(sqlBuilder, context, forceTypeCast)
        if (sql) {
            return sql
        }

        // No value
        return sqlBuilder[this.operation](context)
    }
    override toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        const sql = this.receiver.toSql(sqlBuilder, context, forceTypeCast)
        if (sql) {
            return sql
        }

        // No value
        if (this.operation === 'trueLiteral') {
            return sqlBuilder.trueLiteralForCondition(context)
        } else {
            return sqlBuilder.falseLiteralForCondition(context)
        }
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
}

export function newBooleanValueWhenNoValueValueSource(
    operation: 'trueLiteral' | 'falseLiteral',
    valueSource: AnyType | NodeValueSource,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): NodeValueSource {
    return newValueSource(typeClass, new BooleanValueWhenNoValueNode(optionalType, asNodeValueSource(valueSource), operation))
}

/** A condition replaced by another one when it is the neutral (`valueWhenNoValue`) */
class ValueWhenNoValueNode extends ReceiverNode {
    readonly valueWhenNoValueNode: ValueSourceNode

    constructor(optionalType: OptionalType, receiver: NodeValueSource, valueWhenNoValue: NodeValueSource) {
        super(optionalType, receiver)
        this.valueWhenNoValueNode = valueWhenNoValue[impl]
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        const sql = this.receiver.toSql(sqlBuilder, context, forceTypeCast)
        if (sql) {
            return sql
        }

        // No value
        return this.valueWhenNoValueNode.toSql(sqlBuilder, context, forceTypeCast)
    }
    override toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        const sql = this.receiver.toSql(sqlBuilder, context, forceTypeCast)
        if (sql) {
            return sql
        }

        // No value
        return this.valueWhenNoValueNode.toSqlForCondition(sqlBuilder, context, forceTypeCast)
    }
    override addWiths(discovery: Discovery, withs: Array<AnyTableOrView>): void {
        this.receiver.addWiths(discovery, withs)
        this.valueWhenNoValueNode.addWiths(discovery, withs)
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        this.receiver.registerTableOrView(discovery, requiredTablesOrViews)
        this.valueWhenNoValueNode.registerTableOrView(discovery, requiredTablesOrViews)
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        this.receiver.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        this.valueWhenNoValueNode.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return this.receiver.getOldValues(discovery) || this.valueWhenNoValueNode.getOldValues(discovery)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return this.receiver.getValuesForInsert(discovery) || this.valueWhenNoValueNode.getValuesForInsert(discovery)
    }
    override isAllowed(discovery: Discovery): boolean {
        return this.receiver.isAllowed(discovery) && this.valueWhenNoValueNode.isAllowed(discovery)
    }
    override hasAggregation(discovery: Discovery): boolean {
        return this.receiver.hasAggregation(discovery) || this.valueWhenNoValueNode.hasAggregation(discovery)
    }
}

export function newValueWhenNoValueValueSource(
    valueWhenNoValue: NodeValueSource,
    valueSource: AnyType | NodeValueSource,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): NodeValueSource {
    return newValueSource(typeClass, new ValueWhenNoValueNode(optionalType, asNodeValueSource(valueSource), valueWhenNoValue))
}

/**
 * The neutral condition (no condition): written as an empty SQL, which whoever composes conditions skips (`and`, `or`,
 * the where); it reaches nothing. See "The operations that disappear without a value" in src/typeSystem/README.md
 */
export class IfValueAlwaysNoopNode extends ValueSourceNode {
    override valueWhenNoValue(value: unknown): unknown {
        // The neutral has no value of its own, so valueWhenNoValue gives the value placed in its stead; a bare true or false
        // is not an expression, and becomes the constant condition (the neutral is a BooleanConditionType, which has them)
        if (value === true) return asPublicValueSource<BooleanConditionType>(this.valueSource).trueWhenNoValue()
        if (value === false) return asPublicValueSource<BooleanConditionType>(this.valueSource).falseWhenNoValue()
        return value
    }
    toSql(_sqlBuilder: SqlBuilder, _context: SqlBuildContext, _forceTypeCast: boolean): string {
        return ''
    }
}

/** The neutral condition of each optional type, made the first time it is asked: it has no state, so one serves every use */
const neutralConditions: { [OPTIONAL_TYPE in OptionalType]?: NodeValueSource } = {}

/**
 * The neutral condition (no condition): the start of a dynamic condition, and what `onlyWhen` and `ignoreWhen` give.
 * The optional type is the one of the boolean expression that was neutralised; the neutral is one more possibility
 * added to that boolean (true / false / null / neutral), it doesn't replace it, then neutralising it must not drop the
 * null that boolean admitted. When there is no previous boolean expression (the neutral used as the initial value of a
 * dynamic boolean expression), no null is possible yet, and 'required' (the identity of the optional type merge) is the
 * one that steps aside as soon as a real expression joins the expression. It has no default on purpose: each caller
 * says which of the two cases it is, because a default would drop the optional type of the neutralised expression
 * without anyone noticing.
 */
export function createIfValueAlwaysNoop(optionalType: OptionalType): NodeValueSource {
    return (neutralConditions[optionalType] ??= newValueSource(internalDataType('condition'), new IfValueAlwaysNoopNode(optionalType)))
}
