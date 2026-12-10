import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlBuilderForNodes } from '../sqlBuilders/SqlBuilder.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { BooleanType } from '../typeSystem/logical.js'
import type { OperationName, SqlPart } from './queryPart.js'
import { impl } from './impl.js'
import { NoopNode } from './operations.js'
import { ReceiverNode, newValueSource, type NodeValueSource } from './ValueSourceNode.js'

/**
 * A boolean written as its value (`booleanAsValue` of the connection). Its class is the one of a boolean value, not the
 * one of a condition, so the SQL builder makes a condition of it as of any other value
 */
class BooleanAsValueNode extends ReceiverNode {
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return sqlBuilder.booleanAsValue(this.receiver, context, forceTypeCast)
    }
    override operationName(): OperationName | undefined {
        return this.receiver.operationName()
    }
    override dataTypeOfItsParameter(): DataTypeClass | undefined {
        return this.receiver.dataTypeOfItsParameter()
    }
    override writesAComparison(sqlBuilder: Pick<SqlBuilderForNodes, 'columnWritesAComparisonAsCondition'>): boolean {
        return this.receiver.writesAComparison(sqlBuilder)
    }
}

export function newBooleanAsValueSource(value: NodeValueSource): NodeValueSource {
    return newValueSource(BooleanType, new BooleanAsValueNode(value[impl].optionalType, value))
}

/** The boolean a value of a fragment asks to write as its value; undefined for any other value */
export function booleanWrittenAsValue(value: SqlPart): SqlPart | undefined {
    let part = value
    while (part instanceof NoopNode) {
        part = part.receiver
    }
    return part instanceof BooleanAsValueNode ? part.receiver : undefined
}
