import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation, AggregateFunctions0, AggregateFunctions1, AggregateFunctions1or2 } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { AnyValueSource, OptionalType } from '../typeSystem/valueSource.js'
import type { AnyType, LogicalOperand } from '../typeSystem/base.js'
import { type NodeValueSource, ValueSourceNode, newValueSource, nodeOf, registerAggregateOfTheSelect } from './ValueSourceNode.js'
import type { Discovery } from './queryPart.js'

/** An aggregate function without a value: `count(*)` */
class AggregateFunctions0Node extends ValueSourceNode {
    readonly operation: keyof AggregateFunctions0

    constructor(optionalType: OptionalType, operation: keyof AggregateFunctions0) {
        super(optionalType)
        this.operation = operation
    }
    override hasAggregation(_discovery: Discovery): boolean {
        return true
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        const overTheDerivedTable = sqlBuilder.aggregateOverTheDerivedTable(this, context)
        if (overTheDerivedTable !== undefined) {
            return overTheDerivedTable
        }
        return sqlBuilder[this.operation](context)
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
    override isTheSameAggregateAs(other: ValueSourceNode): boolean {
        return other instanceof AggregateFunctions0Node && other.operation === this.operation
    }
    override registerRequiredColumn(discovery: Discovery, _requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (discovery.outsideAggregates) {
            registerAggregateOfTheSelect(this, discovery, onlyForTablesOrViews)
        }
    }
}

export function newAggregateFunctions0ValueSource(operation: keyof AggregateFunctions0, typeClass: DataTypeClass, optionalType: OptionalType): NodeValueSource {
    return newValueSource(typeClass, new AggregateFunctions0Node(optionalType, operation))
}

/** An aggregate function of a value: `count`, `sum`, `max`, ... */
class AggregateFunctions1Node extends ValueSourceNode {
    readonly operation: keyof AggregateFunctions1
    readonly value: ValueSourceNode

    constructor(optionalType: OptionalType, operation: keyof AggregateFunctions1, value: AnyValueSource | LogicalOperand | AnyType) {
        super(optionalType)
        this.operation = operation
        this.value = nodeOf(value)
    }
    override hasAggregation(_discovery: Discovery): boolean {
        return true
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        const overTheDerivedTable = sqlBuilder.aggregateOverTheDerivedTable(this, context)
        if (overTheDerivedTable !== undefined) {
            return overTheDerivedTable
        }
        return sqlBuilder[this.operation](context, sqlBuilder.typedOperand(this.value, this.operation))
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
    override isTheSameAggregateAs(other: ValueSourceNode): boolean {
        return other instanceof AggregateFunctions1Node && other.operation === this.operation && other.value === this.value
    }
    override addWiths(discovery: Discovery, withs: Array<AnyTableOrView>): void {
        this.value.addWiths(discovery, withs)
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        this.value.registerTableOrView(discovery, requiredTablesOrViews)
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (discovery.outsideAggregates) {
            registerAggregateOfTheSelect(this, discovery, onlyForTablesOrViews)
            return // its columns are inside the aggregate
        }
        this.value.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return this.value.getOldValues(discovery)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return this.value.getValuesForInsert(discovery)
    }
    override isAllowed(discovery: Discovery): boolean {
        return this.value.isAllowed(discovery)
    }
}

export function newAggregateFunctions1ValueSource(
    operation: keyof AggregateFunctions1,
    value: AnyValueSource | LogicalOperand | AnyType,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): NodeValueSource {
    return newValueSource(typeClass, new AggregateFunctions1Node(optionalType, operation, value))
}

/** `stringConcat`, with its optional separator */
class AggregateFunctions1or2Node extends ValueSourceNode {
    readonly operation: keyof AggregateFunctions1or2
    readonly separator: string | undefined
    readonly value: ValueSourceNode

    constructor(
        optionalType: OptionalType,
        operation: keyof AggregateFunctions1or2,
        separator: string | undefined,
        value: AnyValueSource | LogicalOperand | AnyType,
    ) {
        super(optionalType)
        this.operation = operation
        this.separator = separator
        this.value = nodeOf(value)
    }
    override hasAggregation(_discovery: Discovery): boolean {
        return true
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        const overTheDerivedTable = sqlBuilder.aggregateOverTheDerivedTable(this, context)
        if (overTheDerivedTable !== undefined) {
            return overTheDerivedTable
        }
        return sqlBuilder[this.operation](context, this.separator, this.value)
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
    override isTheSameAggregateAs(other: ValueSourceNode): boolean {
        return (
            other instanceof AggregateFunctions1or2Node &&
            other.operation === this.operation &&
            other.separator === this.separator &&
            other.value === this.value
        )
    }
    override addWiths(discovery: Discovery, withs: Array<AnyTableOrView>): void {
        this.value.addWiths(discovery, withs)
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        this.value.registerTableOrView(discovery, requiredTablesOrViews)
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (discovery.outsideAggregates) {
            registerAggregateOfTheSelect(this, discovery, onlyForTablesOrViews)
            return // its columns are inside the aggregate
        }
        this.value.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return this.value.getOldValues(discovery)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return this.value.getValuesForInsert(discovery)
    }
    override isAllowed(discovery: Discovery): boolean {
        return this.value.isAllowed(discovery)
    }
}

export function newAggregateFunctions1or2ValueSource(
    operation: keyof AggregateFunctions1or2,
    separator: string | undefined,
    value: AnyValueSource | LogicalOperand | AnyType,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): NodeValueSource {
    return newValueSource(typeClass, new AggregateFunctions1or2Node(optionalType, operation, separator, value))
}
