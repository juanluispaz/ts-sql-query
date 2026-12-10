import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation, SqlOperationStatic0, SqlOperationStatic1, SqlSequenceOperation, SqlBuilderForWalks } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { AnyValueSource, OptionalType } from '../typeSystem/valueSource.js'
import { ValueSourceNode, type NodeValueSource, type ValueSourceOf, asNodeValueSource, newValueSource, newValueSourceLike } from './ValueSourceNode.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { classOf } from './adaptedTypeClass.js'
import { impl } from './impl.js'
import { registeredDataType } from '../typeSystem/dataTypeRegistry.js'
import { QueryPart, operandOf, type Search, type TablesOfTheWalk, type ColumnsOfTheWalk, type ReferencesToTheSelect } from './queryPart.js'
import { addInlineQueryWiths, selectDataOf } from './inlineSelect.js'

/** A function or a constant of the database without operands (`currentDate`, ...) */
class SqlOperationStatic0Node extends ValueSourceNode {
    readonly operation: keyof SqlOperationStatic0

    constructor(optionalType: OptionalType, operation: keyof SqlOperationStatic0) {
        super(optionalType)
        this.operation = operation
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[this.operation](context)
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
}

export function newSqlOperationStatic0ValueSource(operation: keyof SqlOperationStatic0, typeClass: DataTypeClass, optionalType: OptionalType): NodeValueSource {
    return newValueSource(typeClass, new SqlOperationStatic0Node(optionalType, operation))
}

/** `true` or `false`: a value, and a condition where a condition goes */
class SqlOperationStaticBooleanNode extends ValueSourceNode {
    readonly operation: 'trueLiteral' | 'falseLiteral'

    constructor(operation: 'trueLiteral' | 'falseLiteral') {
        super('required')
        this.operation = operation
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[this.operation](context)
    }
    override toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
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

/** A function of the database of one value, without a receiver */
class SqlOperationStatic1Node extends ValueSourceNode {
    readonly operation: keyof SqlOperationStatic1
    readonly value: unknown
    readonly valuePart: QueryPart | undefined

    constructor(optionalType: OptionalType, operation: keyof SqlOperationStatic1, value: unknown) {
        super(optionalType)
        this.operation = operation
        this.value = operandOf(value)
        this.valuePart = this.value instanceof QueryPart ? this.value : undefined
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return sqlBuilder[this.operation](context, this.value, classOf(this.valueSource), forceTypeCast)
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
    override addWiths(sqlBuilder: SqlBuilderForWalks, withs: Array<AnyTableOrView>): void {
        const selectData = selectDataOf(this.value)
        if (selectData) {
            addInlineQueryWiths(sqlBuilder, withs, selectData)
        } else {
            this.valuePart?.addWiths(sqlBuilder, withs)
        }
    }
    override registerTableOrView(sqlBuilder: SqlBuilderForWalks, requiredTablesOrViews: Set<AnyTableOrView>, tablesOfTheWalk: TablesOfTheWalk): void {
        this.valuePart?.registerTableOrView(sqlBuilder, requiredTablesOrViews, tablesOfTheWalk)
    }
    override registerRequiredColumn(
        sqlBuilder: SqlBuilderForWalks,
        requiredColumns: Set<DBColumn>,
        onlyForTablesOrViews: Set<AnyTableOrView>,
        columnsOfTheWalk: ColumnsOfTheWalk,
    ): void {
        this.valuePart?.registerRequiredColumn(sqlBuilder, requiredColumns, onlyForTablesOrViews, columnsOfTheWalk)
    }
    override getOldValues(sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return this.valuePart?.getOldValues(sqlBuilder)
    }
    override getValuesForInsert(sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return this.valuePart?.getValuesForInsert(sqlBuilder)
    }
    override isAllowed(sqlBuilder: SqlBuilderForWalks, referencesToTheSelect: ReferencesToTheSelect): boolean {
        return this.valuePart === undefined || this.valuePart.isAllowed(sqlBuilder, referencesToTheSelect)
    }
    override contains(sqlBuilder: SqlBuilderForWalks, search: Search): boolean {
        return this.valuePart !== undefined && this.valuePart.contains(sqlBuilder, search)
    }
}

export function newSqlOperationStatic1ValueSource(
    operation: keyof SqlOperationStatic1,
    value: unknown,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): NodeValueSource {
    return newValueSource(typeClass, new SqlOperationStatic1Node(optionalType, operation, value))
}

/**
 * A value of JavaScript sent as a parameter: the only nodes that hold the constant (`isConstNode`; the reference to a
 * const column of the select, in its having, answers `isConstValue` too, but writes that column), and the only ones that
 * can ask for the type of their parameter (`forceTypeCast`, set on a copy when the const is an operand nothing else
 * gives a type to: see SqlBuilder.typedOperand)
 */
abstract class ConstBaseNode extends ValueSourceNode {
    readonly value: unknown
    readonly valuePart: QueryPart | undefined
    forceTypeCast: boolean

    constructor(optionalType: OptionalType, value: unknown, forceTypeCast: boolean) {
        super(optionalType)
        this.value = operandOf(value)
        this.valuePart = this.value instanceof QueryPart ? this.value : undefined
        this.forceTypeCast = forceTypeCast
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (this.forceTypeCast) {
            return sqlBuilder.typedConstant(context, this.value, classOf(this.valueSource))
        }
        return sqlBuilder.constant(context, this.value, classOf(this.valueSource), forceTypeCast)
    }
    override toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (this.forceTypeCast) {
            return sqlBuilder.typedConstantForCondition(context, this.value, classOf(this.valueSource))
        }
        return sqlBuilder.constantForCondition(context, this.value, classOf(this.valueSource), forceTypeCast)
    }
    override operationName(): keyof SqlOperation {
        return 'constant'
    }
    override dataTypeOfItsParameter(): DataTypeClass | undefined {
        return this.valuePart === undefined ? classOf(this.valueSource) : undefined
    }
    override isConstValue(): boolean {
        return true
    }
    override getConstValue(): unknown {
        return this.value
    }
    override addWiths(sqlBuilder: SqlBuilderForWalks, withs: Array<AnyTableOrView>): void {
        this.valuePart?.addWiths(sqlBuilder, withs)
    }
    override registerTableOrView(sqlBuilder: SqlBuilderForWalks, requiredTablesOrViews: Set<AnyTableOrView>, tablesOfTheWalk: TablesOfTheWalk): void {
        this.valuePart?.registerTableOrView(sqlBuilder, requiredTablesOrViews, tablesOfTheWalk)
    }
    override registerRequiredColumn(
        sqlBuilder: SqlBuilderForWalks,
        requiredColumns: Set<DBColumn>,
        onlyForTablesOrViews: Set<AnyTableOrView>,
        columnsOfTheWalk: ColumnsOfTheWalk,
    ): void {
        this.valuePart?.registerRequiredColumn(sqlBuilder, requiredColumns, onlyForTablesOrViews, columnsOfTheWalk)
    }
    override getOldValues(sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return this.valuePart?.getOldValues(sqlBuilder)
    }
    override getValuesForInsert(sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return this.valuePart?.getValuesForInsert(sqlBuilder)
    }
    override isAllowed(sqlBuilder: SqlBuilderForWalks, referencesToTheSelect: ReferencesToTheSelect): boolean {
        return this.valuePart === undefined || this.valuePart.isAllowed(sqlBuilder, referencesToTheSelect)
    }
    override contains(sqlBuilder: SqlBuilderForWalks, search: Search): boolean {
        return this.valuePart !== undefined && this.valuePart.contains(sqlBuilder, search)
    }
    /** The same const written with its type */
    abstract typedCopy(): ConstBaseNode
}

/** A value of JavaScript sent as a parameter */
export class ConstNode extends ConstBaseNode {
    typedCopy(): ConstNode {
        const copy = new ConstNode(this.optionalType, this.value, true)
        copy.isAggregate = this.isAggregate
        copy.aggregatedArray = this.aggregatedArray
        return copy
    }
}

export type SqlOperationConstValueSource = ValueSourceOf<ConstNode>

export function newSqlOperationConstValueSource(value: unknown, typeClass: DataTypeClass, optionalType: OptionalType): SqlOperationConstValueSource {
    return newValueSource(typeClass, new ConstNode(optionalType, value, false))
}

/**
 * A const written once and its placeholder repeated wherever the SQL writes it again (a computation of dates that needs
 * its parts several times), on a database whose parameters are numbered: the first time it is written the SQL is kept
 */
class ReusedConstNode extends ConstBaseNode {
    /** Shared with the copies made of it (a copy written with its type, ...) */
    readonly reused: { sql: string | undefined }

    constructor(optionalType: OptionalType, value: unknown, forceTypeCast: boolean, reused: { sql: string | undefined }) {
        super(optionalType, value, forceTypeCast)
        this.reused = reused
    }
    typedCopy(): ReusedConstNode {
        const copy = new ReusedConstNode(this.optionalType, this.value, true, this.reused)
        copy.isAggregate = this.isAggregate
        copy.aggregatedArray = this.aggregatedArray
        return copy
    }
    override toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (this.reused.sql === undefined) {
            this.reused.sql = super.toSql(sqlBuilder, context, forceTypeCast)
        }
        return this.reused.sql
    }
}

/** The const, written with its type when typed, whose SQL is written once and then repeated (see ReusedConstNode) */
export function reusedConstOf(valueSource: AnyValueSource, typed: boolean): AnyValueSource {
    const vs = asNodeValueSource(valueSource)
    const node = constNodeOf(vs)
    return newValueSourceLike(vs, new ReusedConstNode(node.optionalType, node.value, typed || node.forceTypeCast, { sql: undefined }))
}

/** The const written with its type: a copy, which keeps the SQL a reused const shares */
export function typedConstOf(valueSource: NodeValueSource): NodeValueSource {
    return newValueSourceLike(valueSource, constNodeOf(valueSource).typedCopy())
}

/**
 * Whether a part is the node of a const, which holds its value: not the reference to a const column of the select, used
 * in its having, which answers `isConstValue` too but is written as that column
 */
export function isConstNode(part: unknown): boolean {
    return part instanceof ConstBaseNode
}

/** Whether a part is the node of a const of a value of JavaScript, written as its parameter (not of a part of a query) */
export function isConstOfAValue(part: unknown): boolean {
    return part instanceof ConstBaseNode && part.valuePart === undefined
}

/** The node of a const its caller made or recognised with isConstNode; another node is an error of the library */
function constNodeOf(valueSource: NodeValueSource): ConstBaseNode {
    const node = valueSource[impl]
    if (!(node instanceof ConstBaseNode)) {
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'unexpected value' }, 'The value source is not a const')
    }
    return node
}

/** The next or the current value of a sequence */
class SequenceNode extends ValueSourceNode {
    readonly operation: keyof SqlSequenceOperation
    readonly sequenceName: string

    constructor(optionalType: OptionalType, operation: keyof SqlSequenceOperation, sequenceName: string) {
        super(optionalType)
        this.operation = operation
        this.sequenceName = sequenceName
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[this.operation](context, this.sequenceName, classOf(this.valueSource))
    }
    override operationName(): keyof SqlOperation {
        return this.operation
    }
}

export function newSequenceValueSource(
    operation: keyof SqlSequenceOperation,
    sequenceName: string,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): NodeValueSource {
    return newValueSource(typeClass, new SequenceNode(optionalType, operation, sequenceName))
}

/** The null of a data type (`onlyWhenOrNull`, `ignoreWhenAsNull`): it reaches nothing */
class NullNode extends ValueSourceNode {
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder.asNullValue(context, classOf(this.valueSource))
    }
    override operationName(): keyof SqlOperation {
        return 'asNullValue'
    }
}

export function newNullValueSource(typeClass: DataTypeClass, optionalType: OptionalType): NodeValueSource {
    return newValueSource(typeClass, new NullNode(optionalType))
}

/** `true` or `false`, written as a condition where a condition goes */
export function createStaticBoolean(operation: 'trueLiteral' | 'falseLiteral'): NodeValueSource {
    return newValueSource(registeredDataType('boolean'), new SqlOperationStaticBooleanNode(operation))
}
