import type { IWithView } from '../tables/ITableOrView.js'
import type { WithData, WithValuesData } from './SqlBuilder.js'

export function hasWithData(value: any): value is WithData {
    if (value && value.__name && (value.__selectData || value.__values)) {
        return true
    } else {
        return false
    }
}

/** Whether a `with` is values (it has rows) and not the `with` of a select */
export function isWithValuesData(withData: WithData): withData is WithValuesData {
    return (withData as WithValuesData).__values !== undefined
}

export function getWithData(withView: IWithView<any>): WithData {
    return withView as any
}

