import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlBuilderForNodes, SqlBuilderForWalks } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { ValueSourceNode, type NodeValueSource, newValueSource, newValueSourceLike } from './ValueSourceNode.js'
import type { OperationName, ReferencesToTheSelect } from './queryPart.js'

/** The operation of the SQL builder that writes the name or the alias of a table or view in a raw fragment */
export type TableOrViewRawFragmentOperation = keyof Pick<SqlBuilderForNodes, 'rawFragmentTableName' | 'rawFragmentTableAlias'>

/**
 * The name or the alias of a table or view in a raw fragment: the only value source without a data type, an instance
 * of ValueSourceRoot itself. It reaches nothing, and keeps being one when it is guarded by `allowWhen` /
 * `disallowWhen`: its SQL throws when it is not allowed
 */
export class TableOrViewRawFragmentNode extends ValueSourceNode {
    readonly tableOrView: AnyTableOrView
    readonly operation: TableOrViewRawFragmentOperation
    /** The error of `allowWhen` / `disallowWhen` when it doesn't allow it; undefined when it is allowed */
    readonly notAllowedError: Error | undefined

    constructor(tableOrView: AnyTableOrView, operation: TableOrViewRawFragmentOperation, notAllowedError: Error | undefined) {
        super('required')
        this.tableOrView = tableOrView
        this.operation = operation
        this.notAllowedError = notAllowedError
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        if (this.notAllowedError !== undefined) {
            throw this.notAllowedError
        }
        return sqlBuilder[this.operation](context, this.tableOrView)
    }
    override operationName(): OperationName {
        return this.operation
    }
    override isAllowed(_sqlBuilder: SqlBuilderForWalks, _referencesToTheSelect: ReferencesToTheSelect): boolean {
        return this.notAllowedError === undefined
    }
    override allowWhen(allowed: boolean, error: Error): NodeValueSource {
        return newValueSourceLike(this.valueSource, new TableOrViewRawFragmentNode(this.tableOrView, this.operation, allowed ? undefined : error))
    }
}

/** The name or the alias of a table or view; `rootClass` is ValueSourceRoot, which the factory gives */
export function newTableOrViewRawFragment(rootClass: DataTypeClass, tableOrView: AnyTableOrView, operation: TableOrViewRawFragmentOperation): NodeValueSource {
    return newValueSource(rootClass, new TableOrViewRawFragmentNode(tableOrView, operation, undefined))
}
