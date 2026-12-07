import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation, AggregateFunctions0, AggregateFunctions1, AggregateFunctions1or2 } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, WithViewLike } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { OptionalType } from '../typeSystem/valueSource.js'
import { ValueSourceNode, newValueSource } from './ValueSourceNode.js'
import { type Discovery, QueryPart, operandOf } from './queryPart.js'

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
        return sqlBuilder[this.operation](context)
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
}

export function newAggregateFunctions0ValueSource(operation: keyof AggregateFunctions0, typeClass: DataTypeClass, optionalType: OptionalType): any {
    return newValueSource(typeClass, new AggregateFunctions0Node(optionalType, operation))
}

/** An aggregate function of a value: `count`, `sum`, `max`, ... */
class AggregateFunctions1Node extends ValueSourceNode {
    readonly operation: keyof AggregateFunctions1
    readonly value: any
    readonly valuePart: QueryPart | undefined

    constructor(optionalType: OptionalType, operation: keyof AggregateFunctions1, value: any) {
        super(optionalType)
        this.operation = operation
        this.value = operandOf(value)
        this.valuePart = this.value instanceof QueryPart ? this.value : undefined
    }
    override hasAggregation(_discovery: Discovery): boolean {
        return true
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[this.operation](context, sqlBuilder._typedOperand(this.value, this.operation))
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
    override addWiths(discovery: Discovery, withs: Array<WithViewLike<any>>): void {
        this.valuePart?.addWiths(discovery, withs)
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        this.valuePart?.registerTableOrView(discovery, requiredTablesOrViews)
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (discovery.outsideAggregates) {
            return // its columns are inside the aggregate
        }
        this.valuePart?.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return this.valuePart?.getOldValues(discovery)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return this.valuePart?.getValuesForInsert(discovery)
    }
    override isAllowed(discovery: Discovery): boolean {
        return this.valuePart === undefined || this.valuePart.isAllowed(discovery)
    }
}

export function newAggregateFunctions1ValueSource(operation: keyof AggregateFunctions1, value: any, typeClass: DataTypeClass, optionalType: OptionalType): any {
    return newValueSource(typeClass, new AggregateFunctions1Node(optionalType, operation, value))
}

/** `stringConcat`, with its optional separator */
class AggregateFunctions1or2Node extends ValueSourceNode {
    readonly operation: keyof AggregateFunctions1or2
    readonly separator: string | undefined
    readonly value: any
    readonly valuePart: QueryPart | undefined

    constructor(optionalType: OptionalType, operation: keyof AggregateFunctions1or2, separator: string | undefined, value: any) {
        super(optionalType)
        this.operation = operation
        this.separator = separator
        this.value = operandOf(value)
        this.valuePart = this.value instanceof QueryPart ? this.value : undefined
    }
    override hasAggregation(_discovery: Discovery): boolean {
        return true
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[this.operation](context, this.separator, this.value)
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
    override addWiths(discovery: Discovery, withs: Array<WithViewLike<any>>): void {
        this.valuePart?.addWiths(discovery, withs)
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        this.valuePart?.registerTableOrView(discovery, requiredTablesOrViews)
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (discovery.outsideAggregates) {
            return // its columns are inside the aggregate
        }
        this.valuePart?.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return this.valuePart?.getOldValues(discovery)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return this.valuePart?.getValuesForInsert(discovery)
    }
    override isAllowed(discovery: Discovery): boolean {
        return this.valuePart === undefined || this.valuePart.isAllowed(discovery)
    }
}

export function newAggregateFunctions1or2ValueSource(
    operation: keyof AggregateFunctions1or2,
    separator: string | undefined,
    value: any,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): any {
    return newValueSource(typeClass, new AggregateFunctions1or2Node(optionalType, operation, separator, value))
}
