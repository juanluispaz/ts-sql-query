import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { ValueSourceNode, type NodeValueSource, newValueSource, newValueSourceLike } from './ValueSourceNode.js'
import type { Discovery } from './queryPart.js'

/**
 * The name or the alias of a table or view in a raw fragment: the only value source without a data type, an instance
 * of ValueSourceRoot itself. It reaches nothing, and keeps being one when it is guarded by `allowWhen` /
 * `disallowWhen`: its SQL throws when it is not allowed
 */
export class TableOrViewRawFragmentNode extends ValueSourceNode {
    readonly tableOrView: AnyTableOrView
    readonly operation: '_rawFragmentTableName' | '_rawFragmentTableAlias'
    readonly allowed: boolean
    readonly error: Error | undefined

    constructor(tableOrView: AnyTableOrView, operation: '_rawFragmentTableName' | '_rawFragmentTableAlias', allowed: boolean, error: Error | undefined) {
        super('required')
        this.tableOrView = tableOrView
        this.operation = operation
        this.allowed = allowed
        this.error = error
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        if (!this.allowed) {
            throw this.error!
        }
        return sqlBuilder[this.operation](context, this.tableOrView)
    }
    override operationName(): keyof SqlOperation {
        return this.operation as keyof SqlOperation
    }
    override isAllowed(_discovery: Discovery): boolean {
        return this.allowed
    }
    override allowWhen(allowed: boolean, error: Error): NodeValueSource {
        return newValueSourceLike(this.valueSource, new TableOrViewRawFragmentNode(this.tableOrView, this.operation, allowed, error))
    }
}

/** The name or the alias of a table or view; `rootClass` is ValueSourceRoot, which the factory gives */
export function newTableOrViewRawFragment(
    rootClass: DataTypeClass,
    tableOrView: AnyTableOrView,
    operation: '_rawFragmentTableName' | '_rawFragmentTableAlias',
): NodeValueSource {
    return newValueSource(rootClass, new TableOrViewRawFragmentNode(tableOrView, operation, true, undefined))
}
