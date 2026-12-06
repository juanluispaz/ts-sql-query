import type { AnyTableOrView, IWithView } from './ITableOrView.js'
import type { DBColumn } from './Column.js'
import type { isTableOrViewObject } from '../vocabulary/symbols.js'
import { impl } from '../nodes/impl.js'
import { type Discovery, LibraryObject } from '../nodes/queryPart.js'
import { TableOrViewImpl } from './TableOrViewImpl.js'

/**
 * A table, a view, values or a `with` at run time: its state is under `[impl]`, and its own properties are only the
 * columns and the groups of the user; see README.md, "What a source is at run time"
 */
export abstract class TableOrViewRoot extends LibraryObject {
    /** The mark of a table or view for TypeScript (AnyTableOrView); nothing at run time */
    declare readonly [isTableOrViewObject]: true
    declare readonly [impl]: TableOrViewImpl

    constructor(nameOrImpl: string | TableOrViewImpl) {
        super()
        const tableOrViewImpl = typeof nameOrImpl === 'string' ? new TableOrViewImpl(nameOrImpl) : nameOrImpl
        tableOrViewImpl.tableOrView = this
        // Not enumerable: a spread of a table copies only its columns
        Object.defineProperty(this, impl, { value: tableOrViewImpl })
    }

    override __addWiths(discovery: Discovery, withs: Array<IWithView<any>>): void {
        this[impl].addWiths(discovery, withs)
    }
    override __registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        this[impl].registerTableOrView(discovery, requiredTablesOrViews)
    }
    override __registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        this[impl].registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
    override __getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return this[impl].getOldValues(discovery)
    }
    override __getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return this[impl].getValuesForInsert(discovery)
    }
    override __isAllowed(discovery: Discovery): boolean {
        return this[impl].isAllowed(discovery)
    }
    override __hasAggregation(discovery: Discovery): boolean {
        return this[impl].hasAggregation(discovery)
    }
}

export function __isTableOrView(value: unknown): value is TableOrViewRoot {
    return value instanceof TableOrViewRoot
}

/** The class of a public table, view or values extends TableOrViewRoot without TypeScript seeing it */
export const TableOrViewRuntime = TableOrViewRoot as unknown as abstract new (name: string) => object
