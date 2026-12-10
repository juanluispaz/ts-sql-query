import type { SqlBuilderForWalks } from '../sqlBuilders/SqlBuilder.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { AnyValueSource, OptionalType, AggregatedArrayColumnsObject, AggregatedArrayMode } from '../typeSystem/valueSource.js'
import type { AnyType, LogicalOperand } from '../typeSystem/base.js'
import type { ValueSourceConstructor } from './dataTypeClassOf.js'
import { impl } from './impl.js'
import { SqlPart, type Search, type TablesOfTheWalk, type ColumnsOfTheWalk, type ReferencesToTheSelect } from './queryPart.js'

/** A value source at run time: see README.md, "A value source for TypeScript and at run time" */
export interface NodeValueSource extends AnyValueSource {
    readonly [impl]: ValueSourceNode
    isConstValue(): boolean
    getConstValue(): unknown
}

/** A value source whose node is of the class given */
export type ValueSourceOf<NODE extends ValueSourceNode> = NodeValueSource & { readonly [impl]: NODE }

/** The shape of the elements of an aggregated array, which the result reads */
export type AggregatedArrayShape = {
    readonly columns: AggregatedArrayColumnsObject | AnyValueSource
    readonly mode: AggregatedArrayMode
    readonly projectingOptionalValuesAsNullable: boolean | undefined
    /** Whether a number of its elements is read from its text: computed the first time the result reads it */
    needsTheTextOfItsNumbers: boolean | undefined
}

/** A shape of the elements of an aggregated array, with every field in the same order */
export function aggregatedArrayShape(
    columns: AggregatedArrayColumnsObject | AnyValueSource,
    mode: AggregatedArrayMode,
    projectingOptionalValuesAsNullable: boolean | undefined,
): AggregatedArrayShape {
    return { columns, mode, projectingOptionalValuesAsNullable, needsTheTextOfItsNumbers: undefined }
}

/**
 * The state of a value source and how it is written and what it reaches: the `[impl]` of the value source, see
 * README.md, "The node is the state of a value source"
 */
export abstract class ValueSourceNode extends SqlPart {
    /** The value source of this node: the value source sets it when it is created with it */
    valueSource: NodeValueSource
    optionalType: OptionalType
    /** Only on a value source the user declared an aggregate (an aggregate fragment, the result of a function of aggregate fragments) */
    isAggregate: boolean
    /** Only on an aggregated array (and on what keeps one: `allowWhen`, the column of a `with`, ...) */
    aggregatedArray: AggregatedArrayShape | undefined

    constructor(optionalType: OptionalType) {
        super()
        this.valueSource = undefined!
        this.optionalType = optionalType
        this.isAggregate = false
        this.aggregatedArray = undefined
    }

    override contains(_sqlBuilder: SqlBuilderForWalks, _search: Search): boolean {
        return this.isAggregate
    }
    /**
     * Whether it is an aggregate that writes the same value as the other node, another one (an aggregate function with
     * the same operation of the same value): the derived table of a having gives it once (see
     * src/sqlBuilders/GROUPING.md, "The having over a derived table")
     */
    isTheSameAggregateAs(_other: ValueSourceNode): boolean {
        return false
    }
    isConstValue(): boolean {
        return false
    }
    getConstValue(): unknown {
        throw new TsSqlProcessingError({ reason: 'EXPRESSION_IS_NOT_CONST' }, 'You are trying to access to the const value when the expression is not const')
    }
    /**
     * Whether it is a `valueWhenNull('')`, whose empty text can reach the database as null: asked to know whether its
     * SQL can give null, and to explain a null read where a value was expected
     */
    isValueWhenNullOfEmptyText(): boolean {
        return false
    }

    // The hooks of the methods of a value source that depend on its node: undefined is the general form, which the
    // method makes (see README.md, "What a node does")

    valueWhenNoValue(_value: unknown): unknown {
        return undefined
    }
    asRequiredInOptionalObject(): NodeValueSource | undefined {
        return undefined
    }
    withOptionalType(_optionalType: OptionalType): NodeValueSource | undefined {
        return undefined
    }
    asNull(): NodeValueSource | undefined {
        return undefined
    }
    allowWhen(_allowed: boolean, _error: Error): NodeValueSource | undefined {
        return undefined
    }
    projectingOptionalValuesAsNullable(): NodeValueSource | undefined {
        return undefined
    }
}

/**
 * In the walks of a having written over a derived table that find the aggregates of the select
 * (`aggregatesOfTheSelectFound` of the SQL builder), an aggregate registers itself there, once, when it is one of the
 * select: outside the selects of the having any aggregate; inside one, an aggregate that reads some table, and only
 * tables of the select (`onlyForTablesOrViews` there), which the database would read as an aggregate of that select,
 * also in `aggregatesOfTheSelectFoundInsideASelect`. See src/sqlBuilders/GROUPING.md, "The having over a derived table"
 */
export function registerAggregateOfTheSelect(
    node: ValueSourceNode,
    sqlBuilder: SqlBuilderForWalks,
    onlyForTablesOrViews: Set<AnyTableOrView>,
    columnsOfTheWalk: ColumnsOfTheWalk,
): void {
    if (columnsOfTheWalk === 'all' || columnsOfTheWalk === 'outsideAggregates' || columnsOfTheWalk === 'aggregatesOfTheSelectInsideASelect') {
        return
    }
    if (columnsOfTheWalk !== 'havingOverADerivedTable') {
        const tablesOrViews = new Set<AnyTableOrView>()
        node.registerTableOrView(sqlBuilder, tablesOrViews, 'asWritten')
        if (tablesOrViews.size <= 0) {
            return
        }
        for (const tableOrView of tablesOrViews) {
            if (!onlyForTablesOrViews.has(tableOrView)) {
                return
            }
        }
    }
    const aggregates = sqlBuilder.aggregatesOfTheSelectFound()
    if (!aggregates.includes(node)) {
        aggregates.push(node)
    }
    if (columnsOfTheWalk === 'havingOverADerivedTableInsideASelect') {
        const insideASelect = sqlBuilder.aggregatesOfTheSelectFoundInsideASelect()
        if (!insideASelect.includes(node)) {
            insideASelect.push(node)
        }
    }
}

/**
 * A node that wraps another value source, its receiver: it reaches what its receiver reaches. It keeps the node of its
 * receiver, which the walks ask; the SQL builder receives its value source (`receiver.valueSource`)
 */
export abstract class ReceiverNode extends ValueSourceNode {
    readonly receiver: ValueSourceNode

    constructor(optionalType: OptionalType, receiver: NodeValueSource) {
        super(optionalType)
        this.receiver = receiver[impl]
    }

    override addWiths(sqlBuilder: SqlBuilderForWalks, withs: Array<AnyTableOrView>): void {
        this.receiver.addWiths(sqlBuilder, withs)
    }
    override registerTableOrView(sqlBuilder: SqlBuilderForWalks, requiredTablesOrViews: Set<AnyTableOrView>, tablesOfTheWalk: TablesOfTheWalk): void {
        this.receiver.registerTableOrView(sqlBuilder, requiredTablesOrViews, tablesOfTheWalk)
    }
    override registerRequiredColumn(
        sqlBuilder: SqlBuilderForWalks,
        requiredColumns: Set<DBColumn>,
        onlyForTablesOrViews: Set<AnyTableOrView>,
        columnsOfTheWalk: ColumnsOfTheWalk,
    ): void {
        this.receiver.registerRequiredColumn(sqlBuilder, requiredColumns, onlyForTablesOrViews, columnsOfTheWalk)
    }
    override getOldValues(sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return this.receiver.getOldValues(sqlBuilder)
    }
    override getValuesForInsert(sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return this.receiver.getValuesForInsert(sqlBuilder)
    }
    override isAllowed(sqlBuilder: SqlBuilderForWalks, referencesToTheSelect: ReferencesToTheSelect): boolean {
        return this.receiver.isAllowed(sqlBuilder, referencesToTheSelect)
    }
    override contains(sqlBuilder: SqlBuilderForWalks, search: Search): boolean {
        return this.receiver.contains(sqlBuilder, search)
    }
}

export function asNodeValueSource(valueSource: AnyValueSource | LogicalOperand | AnyType | NodeValueSource): NodeValueSource {
    return valueSource as unknown as NodeValueSource
}

/**
 * A value source the library made, as the public type its caller declares: the inverse of asNodeValueSource. The public
 * type is computed from the data type and the source, which the run-time value source doesn't carry (README.md, "A
 * value source for TypeScript and at run time")
 */
export function asPublicValueSource<VS extends AnyValueSource | LogicalOperand | AnyType>(valueSource: NodeValueSource): VS {
    return valueSource as unknown as VS
}

/** The node of a value source of the public types, of a condition or of `this` in a method of a class */
export function nodeOf(valueSource: AnyValueSource | LogicalOperand | AnyType | NodeValueSource): ValueSourceNode {
    return (valueSource as unknown as NodeValueSource)[impl]
}

/** The nodes of the value sources given, in a new array */
export function nodesOf(valueSources: readonly (AnyValueSource | NodeValueSource)[]): ValueSourceNode[] {
    const result: ValueSourceNode[] = []
    for (let i = 0, length = valueSources.length; i < length; i++) {
        result.push(nodeOf(valueSources[i]!))
    }
    return result
}

/** The value source of the class given (with its type adapter, if any) with the node given */
export function newValueSource<NODE extends ValueSourceNode>(typeClass: DataTypeClass, node: NODE): ValueSourceOf<NODE> {
    return new (typeClass as unknown as ValueSourceConstructor)(node) as ValueSourceOf<NODE>
}

/**
 * A copy of a node of any class, for a value source of the same class that changes one of its fields: only for the
 * result of the function of a fragment, which can be any node; a node copied on a known path is copied by its
 * constructor (see README.md, "Rules")
 */
export function copyOfNode<NODE extends ValueSourceNode>(node: NODE): NODE {
    return Object.assign(Object.create(Reflect.getPrototypeOf(node)) as NODE, node)
}

/** A value source of the same class as the one given, with the node given */
export function newValueSourceLike<NODE extends ValueSourceNode>(valueSource: NodeValueSource, node: NODE): ValueSourceOf<NODE> {
    return new (valueSource.constructor as ValueSourceConstructor)(node) as ValueSourceOf<NODE>
}

export function keepAggregatedArrayShape(valueSource: NodeValueSource, source: NodeValueSource): void {
    const aggregatedArray = source[impl].aggregatedArray
    if (aggregatedArray) {
        valueSource[impl].aggregatedArray = aggregatedArray
    }
}
