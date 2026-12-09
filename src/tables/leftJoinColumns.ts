import { isRequiredOptionality } from '../typeSystem/valueSource.js'
import { isUsableValue, type ColumnsObject } from './queryColumns.js'
import { asNodeValueSource } from '../nodes/ValueSourceNode.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { impl } from '../nodes/impl.js'

export function setColumnsForLeftJoin(columns: ColumnsObject): void {
    for (const prop in columns) {
        const column = columns[prop]
        if (!isUsableValue(column, columns)) {
            continue
        }
        if (isValueSource(column)) {
            const nodeColumn = asNodeValueSource(column)
            if (isRequiredOptionality(nodeColumn[impl].optionalType)) {
                // The columns of a copy of the table being created
                nodeColumn[impl].optionalType = 'originallyRequired'
            }
        } else {
            setColumnsForLeftJoin(column)
        }
    }
}
