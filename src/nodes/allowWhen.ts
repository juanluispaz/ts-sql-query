import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlBuilderForNodes, SqlBuilderForWalks } from '../sqlBuilders/SqlBuilder.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { ReceiverNode, type NodeValueSource, keepAggregatedArrayShape, newValueSource } from './ValueSourceNode.js'
import type { OperationName, ReferencesToTheSelect } from './queryPart.js'
import { impl } from './impl.js'

/** A value source guarded by `allowWhen` / `disallowWhen`: its SQL throws its error when it isn't allowed */
export class AllowWhenNode extends ReceiverNode {
    readonly allowed: boolean
    readonly error: Error

    constructor(receiver: NodeValueSource, allowed: boolean, error: Error) {
        super(receiver[impl].optionalType, receiver)
        this.allowed = allowed
        this.error = error
    }
    // A value source that is not allowed throws its error when its SQL is written: every composite (a select used as a
    // value, a fragment, an aggregate, a with, the clauses of a query) writes its parts through their toSql, so the
    // error reaches the query wherever the value source is. isAllowed answers the same question without throwing; no
    // execution asks it, it exists for the introspection of a built query, and it must reach everything toSql writes.
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (!this.allowed) {
            throw this.error
        }
        return this.receiver.toSql(sqlBuilder, context, forceTypeCast)
    }
    override toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (!this.allowed) {
            throw this.error
        }
        return this.receiver.toSqlForCondition(sqlBuilder, context, forceTypeCast)
    }
    override operationName(): OperationName | undefined {
        return this.receiver.operationName()
    }
    override dataTypeOfItsParameter(): DataTypeClass | undefined {
        return this.receiver.dataTypeOfItsParameter()
    }
    override writesAComparisonAsCondition(sqlBuilder: Pick<SqlBuilderForNodes, 'columnWritesAComparisonAsCondition'>): boolean {
        return this.receiver.writesAComparisonAsCondition(sqlBuilder)
    }
    override writesAComparison(sqlBuilder: Pick<SqlBuilderForNodes, 'columnWritesAComparisonAsCondition'>): boolean {
        return this.receiver.writesAComparison(sqlBuilder)
    }
    override isAllowed(sqlBuilder: SqlBuilderForWalks, referencesToTheSelect: ReferencesToTheSelect): boolean {
        if (!this.allowed) {
            return false
        }
        return this.receiver.isAllowed(sqlBuilder, referencesToTheSelect)
    }
    // contains is the receiver's: a disallowed expression still contains its aggregate
}

export function newAllowWhenValueSource(allowed: boolean, error: Error, valueSource: NodeValueSource, typeClass: DataTypeClass): NodeValueSource {
    const vs = newValueSource(typeClass, new AllowWhenNode(valueSource, allowed, error))
    // The result reads the shape of an aggregated array from the value source it finds in the columns: an aggregated
    // array guarded by `allowWhen` (a select of one aggregated column used as a value, then `allowWhen`) keeps it
    keepAggregatedArrayShape(vs, valueSource)
    return vs
}
