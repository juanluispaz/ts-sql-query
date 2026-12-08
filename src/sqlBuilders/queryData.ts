import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { WithData, WithValuesData } from './SqlBuilder.js'
import { impl } from '../nodes/impl.js'
import { TableOrViewRoot } from '../tables/TableOrViewRoot.js'
import { ValuesImpl, WithSelectImpl } from '../tables/TableOrViewImpl.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'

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

export function getWithData(withView: AnyTableOrView): WithData {
    const withData = withDataOf(withView)
    if (withData === undefined) {
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'A with that is neither a select nor values')
    }
    return withData
}
