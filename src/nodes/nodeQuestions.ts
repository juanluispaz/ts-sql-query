import type { DBColumn } from '../tables/Column.js'
import { type AggregateValueAsArrayValueSource, AggregateValueAsArrayNode } from './aggregatedArrays.js'
import { IfValueAlwaysNoopNode } from './ifValue.js'
import type { NodeValueSource } from './ValueSourceNode.js'
import { ValueSourceRoot } from './valueSourceRoot.js'
import { ColumnNode } from './column.js'
import { impl } from './impl.js'

// Whether a value the user holds is a value source made by one node; a part the SQL builder receives is asked its class

/** Whether the value source is the condition that is always ignored (the start of a dynamic condition) */
export function __isIfValueAlwaysNoop(value: unknown): value is NodeValueSource {
    return value instanceof ValueSourceRoot && value[impl] instanceof IfValueAlwaysNoopNode
}

/** Whether the value is a column of a table, a view or values */
export function __isColumn(value: unknown): value is DBColumn {
    return value instanceof ValueSourceRoot && value[impl] instanceof ColumnNode
}

/** Whether the value source is an aggregate as array (`aggregateAsArray`, `aggregateAsArrayOfOneColumn`, …) */
export function __isAggregateValueAsArray(value: unknown): value is AggregateValueAsArrayValueSource {
    return value instanceof ValueSourceRoot && value[impl] instanceof AggregateValueAsArrayNode
}
