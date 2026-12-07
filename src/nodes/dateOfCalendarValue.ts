import type { AnyType } from '../typeSystem/base.js'
import { impl } from './impl.js'
import type { SqlPart } from './queryPart.js'
import { type NodeValueSource, ReceiverNode, asNodeValueSource } from './ValueSourceNode.js'

/**
 * The date a month of a year or a day of a month was taken from with toPlainYearMonth or toPlainMonthDay, which has the
 * same year, month and day as that value, instead of the date of its reference computed from it; the value otherwise
 */
export function dateOfCalendarValue(valueSource: AnyType): NodeValueSource {
    const nodeValueSource = asNodeValueSource(valueSource)
    const node = nodeValueSource[impl]
    const operation = node.operationName()
    if ((operation === '_toPlainYearMonth' || operation === '_toPlainMonthDay') && node instanceof ReceiverNode) {
        return node.receiver.valueSource
    }
    return nodeValueSource
}

/** `dateOfCalendarValue` of an operand the SQL builder receives */
export function dateOfCalendarPart(operand: SqlPart): SqlPart {
    if (operand instanceof ReceiverNode) {
        const operation = operand.operationName()
        if (operation === '_toPlainYearMonth' || operation === '_toPlainMonthDay') {
            return operand.receiver
        }
    }
    return operand
}
