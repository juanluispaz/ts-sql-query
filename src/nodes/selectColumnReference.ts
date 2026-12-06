import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation } from '../sqlBuilders/SqlBuilder.js'
import { ReceiverNode, type NodeValueSource, newValueSourceLike } from './NodeStrategy.js'
import { ValueSourceRoot } from './valueSourceRoot.js'
import { impl } from './impl.js'

/**
 * The reference to a column of a select, used in its having: the same SQL with the same parameters, or its alias where
 * the database requires it, written as the select list writes it (a value, also when the column is a condition). It
 * reaches what the column reaches, and is of its class
 */
class SelectColumnReferenceNode extends ReceiverNode {
    constructor(column: NodeValueSource) {
        const columnNode = column[impl]
        super(columnNode.optionalType, column)
        this.isAggregate = columnNode.isAggregate
        this.aggregatedArray = columnNode.aggregatedArray
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._appendSelectColumnReference(this.receiver, context)
    }
    override toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._appendSelectColumnReferenceForCondition(this.receiver, context)
    }
    override operationName(): keyof SqlOperation | undefined {
        return this.receiver[impl].operationName()
    }
    override isConstValue(): boolean {
        return this.receiver[impl].isConstValue()
    }
    override getConstValue(): any {
        return this.receiver[impl].getConstValue()
    }
}

/** The reference to the column of a select given, used in its having */
export function __newSelectColumnReference(column: NodeValueSource): NodeValueSource {
    return newValueSourceLike(column, new SelectColumnReferenceNode(column))
}

/** Whether the value is the reference to a column of a select, used in its having */
export function __isSelectColumnReference(value: unknown): boolean {
    return value instanceof ValueSourceRoot && value[impl] instanceof SelectColumnReferenceNode
}
