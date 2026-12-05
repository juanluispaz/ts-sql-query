import type { IWithView } from '../utils/ITableOrView.js'
import type { SqlOperation, ToSql, WithData, WithValuesData } from './SqlBuilder.js'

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

export function hasToSql(value: any): value is ToSql {
    if (value === undefined || value === null) {
        return false
    }
    if (typeof value === 'object') {
        return typeof value.__toSql === 'function'
    }
    return false
}

export function operationOf(value: any): keyof SqlOperation | null {
    if (value === undefined || value === null) {
        return null
    }
    if (typeof value.__operation === 'string') {
        return value.__operation as keyof SqlOperation
    }
    return null
}
