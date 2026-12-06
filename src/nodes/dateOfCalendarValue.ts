import { isValueSource } from './valueSourceRoot.js'
import { type NodeValueSource, ReceiverNode } from './ValueSourceNode.js'
import { impl } from './impl.js'

/**
 * The date a month of a year or a day of a month was taken from with toPlainYearMonth or toPlainMonthDay, which has the
 * same year, month and day as that value, instead of the date of its reference computed from it; the value otherwise
 */
export function __dateOfCalendarValue<T>(valueSource: T): T {
    if (!isValueSource(valueSource)) {
        return valueSource
    }
    const node = (valueSource as unknown as NodeValueSource)[impl]
    const operation = node.operationName()
    if ((operation === '_toPlainYearMonth' || operation === '_toPlainMonthDay') && node instanceof ReceiverNode) {
        return node.receiver.valueSource as unknown as T
    }
    return valueSource
}

/** `__dateOfCalendarValue` of an operand the SQL builder receives: a part, or a value */
export function __dateOfCalendarPart<T>(operand: T): T {
    if (operand instanceof ReceiverNode) {
        const operation = operand.operationName()
        if (operation === '_toPlainYearMonth' || operation === '_toPlainMonthDay') {
            return operand.receiver as unknown as T
        }
    }
    return operand
}
