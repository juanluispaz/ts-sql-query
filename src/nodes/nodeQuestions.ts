import type { DBColumn } from '../tables/Column.js'
import { type AggregateValueAsArrayValueSource, AggregateValueAsArrayNode } from './aggregatedArrays.js'
import { IfValueAlwaysNoopNode } from './ifValue.js'
import type { NodeValueSource } from './ValueSourceNode.js'
import { ValueSourceRoot } from './valueSourceRoot.js'
import { ColumnNode } from './column.js'
import { impl } from './impl.js'
import { SelectColumnReferenceNode } from './selectColumnReference.js'
import { classOf } from './adaptedTypeClass.js'
import { isBooleanConditionClass } from '../typeSystem/familyQuestions.js'

// Whether a value the user holds is a value source made by one node; a part the SQL builder receives is asked its class

/** Whether the value source is the condition that is always ignored (the start of a dynamic condition) */
export function isIfValueAlwaysNoop(value: unknown): value is NodeValueSource {
    return value instanceof ValueSourceRoot && value[impl] instanceof IfValueAlwaysNoopNode
}

/** Whether the value is a column of a table, a view or values */
export function isColumn(value: unknown): value is DBColumn {
    return value instanceof ValueSourceRoot && value[impl] instanceof ColumnNode
}

/** Whether the value source is an aggregate as array (`aggregateAsArray`, `aggregateAsArrayOfOneColumn`, …) */
export function isAggregateValueAsArray(value: unknown): value is AggregateValueAsArrayValueSource {
    return value instanceof ValueSourceRoot && value[impl] instanceof AggregateValueAsArrayNode
}

/** Whether the value is the reference to a column of a select, used in its having */
export function isSelectColumnReference(value: unknown): boolean {
    return value instanceof ValueSourceRoot && value[impl] instanceof SelectColumnReferenceNode
}

/**
 * Whether the value source is written as a condition: the boolean of a condition, but not the reference to a column of
 * a select that is one (the select list writes it as a value)
 */
export function isCondition(valueSource: object): boolean {
    return isBooleanConditionClass(classOf(valueSource)) && !isSelectColumnReference(valueSource)
}
