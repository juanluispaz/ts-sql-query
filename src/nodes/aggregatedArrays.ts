import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { AnyValueSource, OptionalType, AggregatedArrayColumnsObject, AggregatedArrayMode } from '../typeSystem/valueSource.js'
import { ValueSourceNode, AggregatedArrayShape, type NodeValueSource, type ValueSourceOf, asNodeValueSource, newValueSource } from './ValueSourceNode.js'
import { isValueSource } from './valueSourceRoot.js'
import { sameTypeClassOf } from './dataTypeClassOf.js'
import { addInlineQueryWiths, type InlineSelectData } from './inlineSelect.js'
import { classOf } from './adaptedTypeClass.js'
import {
    type Discovery,
    type OperationName,
    addWithsOfAll,
    registerTableOrViewOfAll,
    registerRequiredColumnOfAll,
    oldValuesOfAny,
    valuesForInsertOfAny,
    isAllowedInAll,
} from './queryPart.js'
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
    protected derived(
        typeClass: DataTypeClass,
        optionalType: OptionalType,
        projectingOptionalValuesAsNullable: boolean | undefined,
    ): ValueSourceOf<AggregatedArrayBaseNode> {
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
        const node = result[impl]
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
        return sqlBuilder.inlineSelectAsValue(this.selectData, context)
    }
    override toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder.inlineSelectAsValueForCondition(this.selectData, context)
    }
    override operationName(): keyof SqlOperation {
        return 'inlineSelectAsValue'
    }
    override addWiths(discovery: Discovery, withs: AnyTableOrView[]): void {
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
            new NullAggregatedArrayNode('optional', nullShapeOf(this.aggregatedArray), 'inlineSelectAsValue'),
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

/** The nodes of the columns of an aggregate function, in the order of its properties: what it reaches */
function nodesOfAggregatedColumns(aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource): ValueSourceNode[] {
    const nodes: ValueSourceNode[] = []
    addNodesOfAggregatedColumns(nodes, aggregatedArrayColumns)
    return nodes
}

function addNodesOfAggregatedColumns(nodes: ValueSourceNode[], aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource | null | undefined): void {
    if (!aggregatedArrayColumns) {
        return
    } else if (isValueSource(aggregatedArrayColumns)) {
        nodes.push(asNodeValueSource(aggregatedArrayColumns)[impl])
    } else {
        for (const prop in aggregatedArrayColumns) {
            addNodesOfAggregatedColumns(nodes, aggregatedArrayColumns[prop])
        }
    }
}

/** An aggregate function of the database that gives an array */
export class AggregateValueAsArrayNode extends AggregatedArrayBaseNode {
    readonly distinct: boolean
    /** The nodes of its columns, the ones of `aggregatedArray.columns`: what it reaches */
    readonly columnNodes: readonly ValueSourceNode[]

    constructor(optionalType: OptionalType, aggregatedArray: AggregatedArrayShape, distinct: boolean, columnNodes: readonly ValueSourceNode[]) {
        super(optionalType, aggregatedArray)
        this.distinct = distinct
        this.columnNodes = columnNodes
    }
    protected copyWith(optionalType: OptionalType, aggregatedArray: AggregatedArrayShape): AggregateValueAsArrayNode {
        return new AggregateValueAsArrayNode(optionalType, aggregatedArray, this.distinct, this.columnNodes)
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
        return sqlBuilder.aggregateValueAsArray(this, context)
    }
    override operationName(): OperationName {
        return 'aggregateValueAsArray'
    }
    override addWiths(discovery: Discovery, withs: AnyTableOrView[]): void {
        addWithsOfAll(this.columnNodes, discovery, withs)
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        registerTableOrViewOfAll(this.columnNodes, discovery, requiredTablesOrViews)
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (discovery.outsideAggregates) {
            return // its columns are inside the aggregate
        }
        registerRequiredColumnOfAll(this.columnNodes, discovery, requiredColumns, onlyForTablesOrViews)
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return oldValuesOfAny(this.columnNodes, discovery)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return valuesForInsertOfAny(this.columnNodes, discovery)
    }
    protected override isAllowedWhenAllowed(discovery: Discovery): boolean {
        return isAllowedInAll(this.columnNodes, discovery)
    }
    override asNull(): NodeValueSource {
        return newValueSource(
            sameTypeClassOf(this.valueSource),
            new NullAggregatedArrayNode('optional', nullShapeOf(this.aggregatedArray), 'aggregateValueAsArray'),
        )
    }
}

export type AggregateValueAsArrayValueSource = ValueSourceOf<AggregateValueAsArrayNode>

/**
 * The columns given to `aggregateAsArray`, an object of value sources and groups of them, a table or a view, as the
 * object of columns the node walks: a table or a view is walked by its properties as the object of its columns
 */
export function aggregatedArrayColumnsOf(columns: object): AggregatedArrayColumnsObject {
    return columns as AggregatedArrayColumnsObject
}

/** An aggregate function of the database that gives an array, of the class of its data type */
export function newAggregateValueAsArrayValueSource(
    typeClass: DataTypeClass,
    aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource,
    aggregatedArrayMode: AggregatedArrayMode,
    optionalType: OptionalType,
    distinct: boolean,
): NodeValueSource {
    return newValueSource(
        typeClass,
        new AggregateValueAsArrayNode(
            optionalType,
            new AggregatedArrayShape(aggregatedArrayColumns, aggregatedArrayMode, undefined),
            distinct,
            nodesOfAggregatedColumns(aggregatedArrayColumns),
        ),
    )
}

/** The null that replaces an aggregate as array: it reaches nothing */
class NullAggregatedArrayNode extends AggregatedArrayBaseNode {
    /** The operation of the aggregate it replaces */
    readonly operation: 'inlineSelectAsValue' | 'aggregateValueAsArray'

    constructor(optionalType: OptionalType, aggregatedArray: AggregatedArrayShape, operation: 'inlineSelectAsValue' | 'aggregateValueAsArray') {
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
        return sqlBuilder.asNullValue(context, classOf(this.valueSource))
    }
    override operationName(): OperationName {
        return this.operation
    }
    protected override derived(
        typeClass: DataTypeClass,
        optionalType: OptionalType,
        _projectingOptionalValuesAsNullable: boolean | undefined,
    ): ValueSourceOf<AggregatedArrayBaseNode> {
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
