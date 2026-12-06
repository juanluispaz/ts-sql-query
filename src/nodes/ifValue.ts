import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation1, SqlOperation2 } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import type { DBColumn } from '../tables/Column.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { OptionalType } from '../typeSystem/valueSource.js'
import { valueSourceNode, receiverValueSourceNode, type NodeValueSource, __newValueSource } from './NodeStrategy.js'
import { sqlOperation1ValueSourceNode, sqlOperation2ValueSourceNode, sqlOperationInValueSourceNode } from './operations.js'
import type { AnyType } from '../typeSystem/base.js'
import { __internalDataType } from '../typeSystem/dataTypeRegistry.js'
import type { ToSql, HasOperation, Discovery, NodeStrategy } from './queryPart.js'

/** The value source of an operation that disappears without a value (`*IfValue`): the fields of its operation */
interface IfValueOperation extends NodeValueSource {
    __valueSource: NodeValueSource
    __value: any
    __value2?: any
}

/**
 * The node of an operation that disappears when an operand is not a value (`*IfValue`): the node of the operation when
 * its operands are values (`discovery.isValue`, decided when the SQL is written, as `allowEmptyString` only the
 * connection knows); without one, the neutral (it writes nothing and reaches nothing) or its receiver (it is written and
 * reaches as the receiver). Without a value an operation reaches only what it writes. See "The operations that
 * disappear without a value" in src/typeSystem/README.md
 */
function ifValueNode<VS extends IfValueOperation>(node: NodeStrategy<VS>, whenNoValue: 'neutral' | 'receiver', operands: 1 | 2): NodeStrategy<VS> {
    const hasValue = (vs: VS, discovery: Discovery) => discovery.isValue(vs.__value) && (operands === 1 || discovery.isValue(vs.__value2))
    const receiver = whenNoValue === 'receiver'
    return {
        ...node,
        __toSql(vs, sqlBuilder, context, forceTypeCast) {
            if (hasValue(vs, sqlBuilder.discovery)) {
                return node.__toSql(vs, sqlBuilder, context, forceTypeCast)
            }
            return receiver ? vs.__valueSource.__toSql(sqlBuilder, context, forceTypeCast) : ''
        },
        __addWiths(vs, discovery, withs) {
            if (hasValue(vs, discovery)) {
                node.__addWiths(vs, discovery, withs)
            } else if (receiver) {
                vs.__valueSource.__addWiths(discovery, withs)
            }
        },
        __registerTableOrView(vs, discovery, requiredTablesOrViews) {
            if (hasValue(vs, discovery)) {
                node.__registerTableOrView(vs, discovery, requiredTablesOrViews)
            } else if (receiver) {
                vs.__valueSource.__registerTableOrView(discovery, requiredTablesOrViews)
            }
        },
        __registerRequiredColumn(vs, discovery, requiredColumns, onlyForTablesOrViews) {
            if (hasValue(vs, discovery)) {
                node.__registerRequiredColumn(vs, discovery, requiredColumns, onlyForTablesOrViews)
            } else if (receiver) {
                vs.__valueSource.__registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
            }
        },
        __getOldValues(vs, discovery) {
            if (hasValue(vs, discovery)) {
                return node.__getOldValues(vs, discovery)
            }
            return receiver ? vs.__valueSource.__getOldValues(discovery) : undefined
        },
        __getValuesForInsert(vs, discovery) {
            if (hasValue(vs, discovery)) {
                return node.__getValuesForInsert(vs, discovery)
            }
            return receiver ? vs.__valueSource.__getValuesForInsert(discovery) : undefined
        },
        __isAllowed(vs, discovery) {
            if (hasValue(vs, discovery)) {
                return node.__isAllowed(vs, discovery)
            }
            return receiver ? vs.__valueSource.__isAllowed(discovery) : true
        },
        __hasAggregation(vs, discovery) {
            if (hasValue(vs, discovery)) {
                return node.__hasAggregation(vs, discovery)
            }
            return receiver ? vs.__valueSource.__hasAggregation(discovery) : false
        },
    }
}

/** A condition that becomes `true` or `false` when it is the neutral (`trueWhenNoValue`, `falseWhenNoValue`) */
interface BooleanValueWhenNoValueValueSource extends NodeValueSource, HasOperation {
    readonly __valueSource: NodeValueSource
    readonly __operation: '_true' | '_false'
}

const booleanValueWhenNoValueValueSourceNode: NodeStrategy<BooleanValueWhenNoValueValueSource> = {
    ...receiverValueSourceNode,
    __toSql(vs: BooleanValueWhenNoValueValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        const sql = vs.__valueSource.__toSql(sqlBuilder, context, forceTypeCast)
        if (sql) {
            return sql
        }

        // No value
        return sqlBuilder[vs.__operation](context)
    },
    __toSqlForCondition(vs: BooleanValueWhenNoValueValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        const sql = vs.__valueSource.__toSql(sqlBuilder, context, forceTypeCast)
        if (sql) {
            return sql
        }

        // No value
        if (vs.__operation === '_true') {
            return sqlBuilder._trueForCondition(context)
        } else {
            return sqlBuilder._falseForCondition(context)
        }
    },
}

export function __newBooleanValueWhenNoValueValueSource(operation: '_true' | '_false', valueSource: AnyType | NodeValueSource, typeClass: DataTypeClass, optionalType: OptionalType): BooleanValueWhenNoValueValueSource {
    const vs = __newValueSource<BooleanValueWhenNoValueValueSource>(typeClass, optionalType, booleanValueWhenNoValueValueSourceNode)

    vs.__valueSource = valueSource as NodeValueSource
    vs.__operation = operation
    return vs
}

/** A condition replaced by another one when it is the neutral (`valueWhenNoValue`) */
interface ValueWhenNoValueValueSource extends NodeValueSource {
    readonly __valueSource: NodeValueSource
    readonly __valueWhenNoValue: NodeValueSource & ToSql
}

const valueWhenNoValueValueSourceNode: NodeStrategy<ValueWhenNoValueValueSource> = {
    ...valueSourceNode,
    __toSql(vs: ValueWhenNoValueValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        const sql = vs.__valueSource.__toSql(sqlBuilder, context, forceTypeCast)
        if (sql) {
            return sql
        }

        // No value
        return vs.__valueWhenNoValue.__toSql(sqlBuilder, context, forceTypeCast)
    },
    __toSqlForCondition(vs: ValueWhenNoValueValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        const sql = vs.__valueSource.__toSql(sqlBuilder, context, forceTypeCast)
        if (sql) {
            return sql
        }

        // No value
        return vs.__valueWhenNoValue.__toSqlForCondition(sqlBuilder, context, forceTypeCast)
    },
    __addWiths(vs: ValueWhenNoValueValueSource, discovery: Discovery, withs: Array<IWithView<any>>): void {
        vs.__valueSource.__addWiths(discovery, withs)
        vs.__valueWhenNoValue.__addWiths(discovery, withs)
    },
    __registerTableOrView(vs: ValueWhenNoValueValueSource, discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        vs.__valueSource.__registerTableOrView(discovery, requiredTablesOrViews)
        vs.__valueWhenNoValue.__registerTableOrView(discovery, requiredTablesOrViews)
    },
    __registerRequiredColumn(vs: ValueWhenNoValueValueSource, discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        vs.__valueSource.__registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        vs.__valueWhenNoValue.__registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    },
    __getOldValues(vs: ValueWhenNoValueValueSource, discovery: Discovery): AnyTableOrView | undefined {
        return vs.__valueSource.__getOldValues(discovery) || vs.__valueWhenNoValue.__getOldValues(discovery)
    },
    __getValuesForInsert(vs: ValueWhenNoValueValueSource, discovery: Discovery): AnyTableOrView | undefined {
        return vs.__valueSource.__getValuesForInsert(discovery) || vs.__valueWhenNoValue.__getValuesForInsert(discovery)
    },
    __isAllowed(vs: ValueWhenNoValueValueSource, discovery: Discovery): boolean {
        return vs.__valueSource.__isAllowed(discovery) && vs.__valueWhenNoValue.__isAllowed(discovery)
    },
    __hasAggregation(vs: ValueWhenNoValueValueSource, discovery: Discovery): boolean {
        return vs.__valueSource.__hasAggregation(discovery) || vs.__valueWhenNoValue.__hasAggregation(discovery)
    },
}

export function __newValueWhenNoValueValueSource(valueWhenNoValue: NodeValueSource & ToSql, valueSource: AnyType | NodeValueSource, typeClass: DataTypeClass, optionalType: OptionalType): ValueWhenNoValueValueSource {
    const vs = __newValueSource<ValueWhenNoValueValueSource>(typeClass, optionalType, valueWhenNoValueValueSourceNode)

    vs.__valueSource = valueSource as NodeValueSource
    vs.__valueWhenNoValue = valueWhenNoValue
    return vs
}

/** An operation of one operand that becomes the neutral without a value (`equalsIfValue`, `containsIfValue`, ...) */
interface SqlOperation1ValueSourceIfValueOrNoop extends NodeValueSource, HasOperation {
    readonly __valueSource: NodeValueSource
    readonly __operation: keyof SqlOperation1
    readonly __value: any
}

const sqlOperation1ValueSourceIfValueOrNoopNode: NodeStrategy<SqlOperation1ValueSourceIfValueOrNoop> = ifValueNode(sqlOperation1ValueSourceNode, 'neutral', 1)

export function __newSqlOperation1ValueSourceIfValueOrNoop(operation: keyof SqlOperation1, valueSource: AnyType | NodeValueSource, value: any, typeClass: DataTypeClass, optionalType: OptionalType): SqlOperation1ValueSourceIfValueOrNoop {
    const vs = __newValueSource<SqlOperation1ValueSourceIfValueOrNoop>(typeClass, optionalType, sqlOperation1ValueSourceIfValueOrNoopNode)

    vs.__valueSource = valueSource as NodeValueSource
    vs.__operation = operation
    vs.__value = value
    return vs
}

/** `inIfValue` / `notInIfValue`: the neutral without a value */
interface SqlOperationInValueSourceIfValueOrNoop extends NodeValueSource, HasOperation {
    readonly __valueSource: NodeValueSource
    readonly __operation: '_in' | '_notIn'
    readonly __value: any
}

const sqlOperationInValueSourceIfValueOrNoopNode: NodeStrategy<SqlOperationInValueSourceIfValueOrNoop> = ifValueNode(sqlOperationInValueSourceNode, 'neutral', 1)

export function __newSqlOperationInValueSourceIfValueOrNoop(operation: '_in' | '_notIn', valueSource: AnyType | NodeValueSource, value: any, typeClass: DataTypeClass, optionalType: OptionalType): SqlOperationInValueSourceIfValueOrNoop {
    const vs = __newValueSource<SqlOperationInValueSourceIfValueOrNoop>(typeClass, optionalType, sqlOperationInValueSourceIfValueOrNoopNode)

    vs.__valueSource = valueSource as NodeValueSource
    vs.__operation = operation
    vs.__value = value
    return vs
}

/** The neutral itself: no condition (`noValueBoolean()`, the start of a dynamic condition) */
export interface SqlOperationValueSourceIfValueAlwaysNoop extends NodeValueSource {
}

/**
 * The neutral condition (no condition): written as an empty SQL, which whoever composes conditions skips (`_and`, `_or`,
 * the where); it reaches nothing. See "The operations that disappear without a value" in src/typeSystem/README.md
 */
export const sqlOperationValueSourceIfValueAlwaysNoopNode: NodeStrategy<SqlOperationValueSourceIfValueAlwaysNoop> = {
    ...valueSourceNode,
    valueWhenNoValue(vs: SqlOperationValueSourceIfValueAlwaysNoop, value: any): any {
        // The neutral has no value of its own, so valueWhenNoValue gives the value placed in its stead; a bare true or false
        // is not an expression, and becomes the constant condition (the neutral is a BooleanConditionType, which has them)
        if (value === true) return (vs as any).trueWhenNoValue()
        if (value === false) return (vs as any).falseWhenNoValue()
        return value
    },
    __toSql(_vs: SqlOperationValueSourceIfValueAlwaysNoop, _sqlBuilder: SqlBuilder, _context: SqlBuildContext, _forceTypeCast: boolean): string {
        return ''
    },
}

/**
 * The optional type is the one of the boolean expression that was neutralised; the neutral is one more
 * possibility added to that boolean (true / false / null / neutral), it doesn't replace it, then neutralising it
 * must not drop the null that boolean admitted. When there is no previous boolean expression (the neutral used as
 * the initial value of a dynamic boolean expression), no null is possible yet, and 'required' (the identity of the
 * optional type merge) is the one that steps aside as soon as a real expression joins the expression.
 *
 * It has no default on purpose: each caller says which of the two cases it is, because a default would drop the
 * optional type of the neutralised expression without anyone noticing.
 */
export function __newSqlOperationValueSourceIfValueAlwaysNoop(typeClass: DataTypeClass, optionalType: OptionalType): SqlOperationValueSourceIfValueAlwaysNoop {
    const vs = __newValueSource<SqlOperationValueSourceIfValueAlwaysNoop>(typeClass, optionalType, sqlOperationValueSourceIfValueAlwaysNoopNode)
    return vs
}

/** An operation of one operand that gives its receiver unchanged without a value (`concatIfValue`, ...) */
export interface SqlOperation1ValueSourceIfValueOrIgnore extends NodeValueSource, HasOperation {
    readonly __valueSource: NodeValueSource
    readonly __operation: keyof SqlOperation1
    readonly __value: any
}

export const sqlOperation1ValueSourceIfValueOrIgnoreNode: NodeStrategy<SqlOperation1ValueSourceIfValueOrIgnore> = ifValueNode(sqlOperation1ValueSourceNode, 'receiver', 1)

export function __newSqlOperation1ValueSourceIfValueOrIgnore(operation: keyof SqlOperation1, valueSource: AnyType | NodeValueSource, value: any, typeClass: DataTypeClass, optionalType: OptionalType): SqlOperation1ValueSourceIfValueOrIgnore {
    const vs = __newValueSource<SqlOperation1ValueSourceIfValueOrIgnore>(typeClass, optionalType, sqlOperation1ValueSourceIfValueOrIgnoreNode)

    vs.__valueSource = valueSource as NodeValueSource
    vs.__operation = operation
    vs.__value = value
    return vs
}

/** An operation of two operands that gives its receiver unchanged without a value (`replaceAllIfValue`, ...) */
interface SqlOperation2ValueSourceIfValueOrIgnore extends NodeValueSource, HasOperation {
    readonly __valueSource: NodeValueSource
    readonly __operation: keyof SqlOperation2
    readonly __value: any
    readonly __value2: any
}

const sqlOperation2ValueSourceIfValueOrIgnoreNode: NodeStrategy<SqlOperation2ValueSourceIfValueOrIgnore> = ifValueNode(sqlOperation2ValueSourceNode, 'receiver', 2)

export function __newSqlOperation2ValueSourceIfValueOrIgnore(operation: keyof SqlOperation2, valueSource: AnyType | NodeValueSource, value: any, value2: any, typeClass: DataTypeClass, optionalType: OptionalType): SqlOperation2ValueSourceIfValueOrIgnore {
    const vs = __newValueSource<SqlOperation2ValueSourceIfValueOrIgnore>(typeClass, optionalType, sqlOperation2ValueSourceIfValueOrIgnoreNode)

    vs.__valueSource = valueSource as NodeValueSource
    vs.__operation = operation
    vs.__value = value
    vs.__value2 = value2
    return vs
}

/** The neutral condition (no condition): the start of a dynamic condition */
export function __createIfValueAlwaysNoop(optionalType: OptionalType): any {
    return __newSqlOperationValueSourceIfValueAlwaysNoop(__internalDataType('condition'), optionalType)
}
