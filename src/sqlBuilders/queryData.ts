import type { WithViewLike } from '../tables/TableOrViewLike.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { WithData, WithValuesData } from './SqlBuilder.js'
import { impl } from '../nodes/impl.js'
import { TableOrViewRoot } from '../tables/TableOrViewRoot.js'
import { ValuesImpl, WithSelectImpl, tableOrViewImplOf } from '../tables/TableOrViewImpl.js'

/** What a `with` (of a select or of values) writes, when the value is one; undefined for anything else */
export function withDataOf(value: unknown): WithData | undefined {
    if (value instanceof TableOrViewRoot) {
        const tableOrViewImpl = value[impl]
        if (tableOrViewImpl instanceof WithSelectImpl || tableOrViewImpl instanceof ValuesImpl) {
            return tableOrViewImpl
        }
    }
    return undefined
}

/** Whether a `with` is values (it has rows) and not the `with` of a select */
export function isWithValuesData(withData: WithData): withData is WithValuesData {
    return withData instanceof ValuesImpl
}

export function getWithData(withView: WithViewLike<NSource>): WithData {
    return tableOrViewImplOf(withView) as WithSelectImpl | ValuesImpl
}
