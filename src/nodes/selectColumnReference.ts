import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import type { Discovery, OperationName } from './queryPart.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import { ReceiverNode, type NodeValueSource, newValueSourceLike } from './ValueSourceNode.js'
import { impl } from './impl.js'

/**
 * The reference to a column of a select, used in its having: the same SQL with the same parameters, or its alias where
 * the database requires it, written as the select list writes it (a value, also when the column is a condition). It
 * reaches what the column reaches, and is of its class
 */
export class SelectColumnReferenceNode extends ReceiverNode {
    constructor(column: NodeValueSource) {
        const columnNode = column[impl]
        super(columnNode.optionalType, column)
        this.isAggregate = columnNode.isAggregate
        this.aggregatedArray = columnNode.aggregatedArray
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder.appendSelectColumnReference(this.receiver.valueSource, context)
    }
    override toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder.appendSelectColumnReferenceForCondition(this.receiver.valueSource, context)
    }
    override operationName(): OperationName | undefined {
        return this.receiver.operationName()
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (discovery.columnsOfTheSelect !== undefined) {
            return // the column of the select is a column of the derived table
        }
        this.receiver.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
    override isAllowed(discovery: Discovery): boolean {
        if (discovery.columnsOfTheSelect === 'insideASelect') {
            return false
        }
        return this.receiver.isAllowed(discovery)
    }
    override isConstValue(): boolean {
        return this.receiver.isConstValue()
    }
    override getConstValue(): unknown {
        return this.receiver.getConstValue()
    }
}

/** The reference to the column of a select given, used in its having */
export function newSelectColumnReference(column: NodeValueSource): NodeValueSource {
    return newValueSourceLike(column, new SelectColumnReferenceNode(column))
}
