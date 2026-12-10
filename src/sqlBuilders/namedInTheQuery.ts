import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'

/** Whether the query refers to the table or view with that name (in lower case): its alias, or its name, also after its schema */
export function isNamedInTheQuery(tableOrView: AnyTableOrView, name: string): boolean {
    const tableOrViewImpl = tableOrViewImplOf(tableOrView)
    const visibleName = (tableOrViewImpl.as || tableOrViewImpl.name).toLowerCase()
    return visibleName.substring(visibleName.lastIndexOf('.') + 1) === name
}
