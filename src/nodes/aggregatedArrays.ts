import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, WithViewLike } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { AnyValueSource, OptionalType, AggregatedArrayColumnsObject, AggregatedArrayMode } from '../typeSystem/valueSource.js'
import { ValueSourceNode, AggregatedArrayShape, type NodeValueSource, type ValueSourceOf, asNodeValueSource, newValueSource } from './ValueSourceNode.js'
import { isValueSource } from './valueSourceRoot.js'
import { sameTypeClassOf } from './dataTypeClassOf.js'
import { addInlineQueryWiths, type InlineSelectData } from './inlineSelect.js'
import { classOf } from './adaptedTypeClass.js'
import type { Discovery } from './queryPart.js'
import { impl } from './impl.js'

/**
 * What an aggregate as array and its null have: the shape of its elements, and its guard of `allowWhen` /
 * `disallowWhen`, which throws its error when it is not allowed. As for any other value, the guard stays when its
 * optionality changes, and another `allowWhen` that allows doesn't lift it; one that doesn't allow is checked first
 */
abstract class AggregatedArrayBaseNode extends ValueSourceNode {
    declare aggregatedArray: AggregatedArrayShape
    /** The error of the guard that doesn't allow it; undefined when it is allowed */
    notAllowedError: Error | undefined

    constructor(optionalType: OptionalType, aggregatedArray: AggregatedArrayShape) {
        super(optionalType)
        this.notAllowedError = undefined
        this.aggregatedArray = aggregatedArray
    }
    override isAllowed(discovery: Discovery): boolean {
        if (this.notAllowedError !== undefined) {
            return false
        }
        return this.isAllowedWhenAllowed(discovery)
    }
    protected isAllowedWhenAllowed(_discovery: Discovery): boolean {
        return true
    }
    /** A value source of the class given with a copy of this node, of the optionality given */
    protected derived(typeClass: DataTypeClass, optionalType: OptionalType, projectingOptionalValuesAsNullable: boolean | undefined): NodeValueSource {
        let aggregatedArray = this.aggregatedArray
        if (aggregatedArray.projectingOptionalValuesAsNullable !== projectingOptionalValuesAsNullable) {
            aggregatedArray = new AggregatedArrayShape(aggregatedArray.columns, aggregatedArray.mode, projectingOptionalValuesAsNullable)
        }
        const copy = this.copyWith(optionalType, aggregatedArray)
        copy.isAggregate = this.isAggregate
        copy.notAllowedError = this.notAllowedError
        return newValueSource(typeClass, copy)
    }
    /** A node of the same class with the same fields of its own, the optionality and the shape given */
    protected abstract copyWith(optionalType: OptionalType, aggregatedArray: AggregatedArrayShape): AggregatedArrayBaseNode
    override withOptionalType(optionalType: OptionalType): NodeValueSource {
        return this.derived(sameTypeClassOf(this.valueSource), optionalType, this.aggregatedArray.projectingOptionalValuesAsNullable)
    }
    override asRequiredInOptionalObject(): NodeValueSource {
        return this.derived(sameTypeClassOf(this.valueSource), 'requiredInOptionalObject', this.aggregatedArray.projectingOptionalValuesAsNullable)
    }
    override allowWhen(allowed: boolean, error: Error): NodeValueSource {
        const result = this.derived(sameTypeClassOf(this.valueSource), this.optionalType, this.aggregatedArray.projectingOptionalValuesAsNullable)
        const node = result[impl] as AggregatedArrayBaseNode
        if (!allowed) {
            node.notAllowedError = error
        }
        return result
    }
    override projectingOptionalValuesAsNullable(): NodeValueSource {
        if (this.aggregatedArray.projectingOptionalValuesAsNullable) {
            return this.valueSource
        }
        return this.derived(classOf(this.valueSource), this.optionalType, true)
    }
}

/** A select used as an aggregated array */
class AggregateSelectNode extends AggregatedArrayBaseNode {
    readonly selectData: InlineSelectData

    constructor(optionalType: OptionalType, aggregatedArray: AggregatedArrayShape, selectData: InlineSelectData) {
        super(optionalType, aggregatedArray)
        this.selectData = selectData
    }
    protected copyWith(optionalType: OptionalType, aggregatedArray: AggregatedArrayShape): AggregateSelectNode {
        return new AggregateSelectNode(optionalType, aggregatedArray, this.selectData)
    }
    // An aggregate (its null, below, is not), of the rows of its own select
    override hasAggregation(discovery: Discovery): boolean {
        return !discovery.thisQueryOnly
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        if (this.notAllowedError !== undefined) {
            throw this.notAllowedError
        }
        return sqlBuilder._inlineSelectAsValue(this.selectData, context)
    }
    override toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._inlineSelectAsValueForCondition(this.selectData, context)
    }
    override operationName(): keyof SqlOperation {
        return '_inlineSelectAsValue'
    }
    override addWiths(discovery: Discovery, withs: WithViewLike<any>[]): void {
        addInlineQueryWiths(discovery, withs, this.selectData)
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        this.selectData.registerTableOrView(discovery, requiredTablesOrViews)
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        this.selectData.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return this.selectData.getOldValues(discovery)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return this.selectData.getValuesForInsert(discovery)
    }
    protected override isAllowedWhenAllowed(discovery: Discovery): boolean {
        return this.selectData.isAllowed(discovery)
    }
    override asNull(): NodeValueSource {
        return newValueSource(
            sameTypeClassOf(this.valueSource),
            new NullAggregatedArrayNode('optional', nullShapeOf(this.aggregatedArray), '_inlineSelectAsValue'),
        )
    }
}

/** A select used as an aggregated array, of the class of its data type */
export function newAggregateSelectValueSource(
    typeClass: DataTypeClass,
    selectData: InlineSelectData,
    aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource,
    aggregatedArrayMode: AggregatedArrayMode,
    optionalType: OptionalType,
): NodeValueSource {
    return newValueSource(
        typeClass,
        new AggregateSelectNode(optionalType, new AggregatedArrayShape(aggregatedArrayColumns, aggregatedArrayMode, undefined), selectData),
    )
}

/** What the aggregated columns of an aggregate function reach, each of them */
function aggregatedColumnsAddWiths(
    discovery: Discovery,
    withs: WithViewLike<any>[],
    aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource | null | undefined,
): void {
    if (!aggregatedArrayColumns) {
        return
    } else if (isValueSource(aggregatedArrayColumns)) {
        asNodeValueSource(aggregatedArrayColumns)[impl].addWiths(discovery, withs)
    } else {
        for (const prop in aggregatedArrayColumns) {
            aggregatedColumnsAddWiths(discovery, withs, aggregatedArrayColumns[prop])
        }
    }
}

function aggregatedColumnsRegisterTableOrView(
    discovery: Discovery,
    requiredTablesOrViews: Set<AnyTableOrView>,
    aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource | null | undefined,
): void {
    if (!aggregatedArrayColumns) {
        return
    } else if (isValueSource(aggregatedArrayColumns)) {
        asNodeValueSource(aggregatedArrayColumns)[impl].registerTableOrView(discovery, requiredTablesOrViews)
    } else {
        for (const prop in aggregatedArrayColumns) {
            aggregatedColumnsRegisterTableOrView(discovery, requiredTablesOrViews, aggregatedArrayColumns[prop])
        }
    }
}

function aggregatedColumnsRegisterRequiredColumn(
    discovery: Discovery,
    requiredColumns: Set<DBColumn>,
    onlyForTablesOrViews: Set<AnyTableOrView>,
    aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource | null | undefined,
): void {
    if (!aggregatedArrayColumns) {
        return
    } else if (isValueSource(aggregatedArrayColumns)) {
        asNodeValueSource(aggregatedArrayColumns)[impl].registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    } else {
        for (const prop in aggregatedArrayColumns) {
            aggregatedColumnsRegisterRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews, aggregatedArrayColumns[prop])
        }
    }
}

function aggregatedColumnsGetOldValues(
    discovery: Discovery,
    aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource | null | undefined,
): AnyTableOrView | undefined {
    if (!aggregatedArrayColumns) {
        return undefined
    } else if (isValueSource(aggregatedArrayColumns)) {
        return asNodeValueSource(aggregatedArrayColumns)[impl].getOldValues(discovery)
    } else {
        for (const prop in aggregatedArrayColumns) {
            const result = aggregatedColumnsGetOldValues(discovery, aggregatedArrayColumns[prop])
            if (result) {
                return result
            }
        }
        return undefined
    }
}

function aggregatedColumnsGetValuesForInsert(
    discovery: Discovery,
    aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource | null | undefined,
): AnyTableOrView | undefined {
    if (!aggregatedArrayColumns) {
        return undefined
    } else if (isValueSource(aggregatedArrayColumns)) {
        return asNodeValueSource(aggregatedArrayColumns)[impl].getValuesForInsert(discovery)
    } else {
        for (const prop in aggregatedArrayColumns) {
            const result = aggregatedColumnsGetValuesForInsert(discovery, aggregatedArrayColumns[prop])
            if (result) {
                return result
            }
        }
        return undefined
    }
}

function aggregatedColumnsIsAllowed(discovery: Discovery, aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource | null | undefined): boolean {
    if (!aggregatedArrayColumns) {
        return true
    } else if (isValueSource(aggregatedArrayColumns)) {
        return asNodeValueSource(aggregatedArrayColumns)[impl].isAllowed(discovery)
    } else {
        for (const prop in aggregatedArrayColumns) {
            if (!aggregatedColumnsIsAllowed(discovery, aggregatedArrayColumns[prop])) {
                return false
            }
        }
        return true
    }
}

/** An aggregate function of the database that gives an array */
export class AggregateValueAsArrayNode extends AggregatedArrayBaseNode {
    readonly distinct: boolean

    constructor(optionalType: OptionalType, aggregatedArray: AggregatedArrayShape, distinct: boolean) {
        super(optionalType, aggregatedArray)
        this.distinct = distinct
    }
    protected copyWith(optionalType: OptionalType, aggregatedArray: AggregatedArrayShape): AggregateValueAsArrayNode {
        return new AggregateValueAsArrayNode(optionalType, aggregatedArray, this.distinct)
    }
    // An aggregate function (its null, below, is not)
    override hasAggregation(_discovery: Discovery): boolean {
        return true
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        if (this.notAllowedError !== undefined) {
            throw this.notAllowedError
        }
        // The SQL builder types it as the value source its users see
        return sqlBuilder._aggregateValueAsArray(this, context)
    }
    override operationName(): keyof SqlOperation {
        return '_aggregateValueAsArray' as keyof SqlOperation
    }
    override addWiths(discovery: Discovery, withs: WithViewLike<any>[]): void {
        aggregatedColumnsAddWiths(discovery, withs, this.aggregatedArray.columns)
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        aggregatedColumnsRegisterTableOrView(discovery, requiredTablesOrViews, this.aggregatedArray.columns)
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (discovery.outsideAggregates) {
            return // its columns are inside the aggregate
        }
        aggregatedColumnsRegisterRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews, this.aggregatedArray.columns)
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return aggregatedColumnsGetOldValues(discovery, this.aggregatedArray.columns)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return aggregatedColumnsGetValuesForInsert(discovery, this.aggregatedArray.columns)
    }
    protected override isAllowedWhenAllowed(discovery: Discovery): boolean {
        return aggregatedColumnsIsAllowed(discovery, this.aggregatedArray.columns)
    }
    override asNull(): NodeValueSource {
        return newValueSource(
            sameTypeClassOf(this.valueSource),
            new NullAggregatedArrayNode('optional', nullShapeOf(this.aggregatedArray), '_aggregateValueAsArray'),
        )
    }
}

export type AggregateValueAsArrayValueSource = ValueSourceOf<AggregateValueAsArrayNode>

/** An aggregate function of the database that gives an array, of the class of its data type */
/**
 * The columns given to `aggregateAsArray`, an object of value sources and groups of them, a table or a view, as the
 * object of columns the node walks: a table or a view is walked by its properties as the object of its columns
 */
export function aggregatedArrayColumnsOf(columns: object): AggregatedArrayColumnsObject {
    return columns as AggregatedArrayColumnsObject
}

export function newAggregateValueAsArrayValueSource(
    typeClass: DataTypeClass,
    aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource,
    aggregatedArrayMode: AggregatedArrayMode,
    optionalType: OptionalType,
    distinct: boolean,
): NodeValueSource {
    return newValueSource(
        typeClass,
        new AggregateValueAsArrayNode(optionalType, new AggregatedArrayShape(aggregatedArrayColumns, aggregatedArrayMode, undefined), distinct),
    )
}

/** The null that replaces an aggregate as array: it reaches nothing */
class NullAggregatedArrayNode extends AggregatedArrayBaseNode {
    /** The operation of the aggregate it replaces */
    readonly operation: '_inlineSelectAsValue' | '_aggregateValueAsArray'

    constructor(optionalType: OptionalType, aggregatedArray: AggregatedArrayShape, operation: '_inlineSelectAsValue' | '_aggregateValueAsArray') {
        super(optionalType, aggregatedArray)
        this.operation = operation
    }
    protected copyWith(optionalType: OptionalType, aggregatedArray: AggregatedArrayShape): NullAggregatedArrayNode {
        return new NullAggregatedArrayNode(optionalType, aggregatedArray, this.operation)
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        if (this.notAllowedError !== undefined) {
            throw this.notAllowedError
        }
        return sqlBuilder._asNullValue(context, classOf(this.valueSource))
    }
    override operationName(): keyof SqlOperation {
        return this.operation as keyof SqlOperation
    }
    protected override derived(
        typeClass: DataTypeClass,
        optionalType: OptionalType,
        _projectingOptionalValuesAsNullable: boolean | undefined,
    ): NodeValueSource {
        return super.derived(typeClass, optionalType, undefined)
    }
    override asNull(): NodeValueSource {
        return newValueSource(sameTypeClassOf(this.valueSource), new NullAggregatedArrayNode('optional', this.aggregatedArray, this.operation))
    }
    override projectingOptionalValuesAsNullable(): NodeValueSource {
        return this.valueSource
    }
}

function nullShapeOf(aggregatedArray: AggregatedArrayShape): AggregatedArrayShape {
    return new AggregatedArrayShape(aggregatedArray.columns, aggregatedArray.mode, undefined)
}
