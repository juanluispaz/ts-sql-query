import type { DBColumn } from '../tables/Column.js'
import { type AggregateValueAsArrayValueSource, AggregateValueAsArrayNode } from './aggregatedArrays.js'
import { type SqlOperationConstValueSource, ConstNode } from './constants.js'
import { type FragmentValueSource, FragmentNode } from './fragments.js'
import { type SqlOperation1ValueSourceIfValueOrIgnore, SqlOperation1IfValueNode, IfValueAlwaysNoopNode } from './ifValue.js'
import { type InlineSelectValueSource, InlineSelectNode } from './inlineSelect.js'
import { type SqlOperation1ValueSource, SqlOperation1Node } from './operations.js'
import { TableOrViewRawFragmentNode } from './tableOrViewRawFragment.js'
import type { NodeValueSource } from './NodeStrategy.js'
import { ValueSourceRoot } from './valueSourceRoot.js'
import { ColumnNode } from './column.js'
import { impl } from './impl.js'

// Whether a value is a value source made by one node: the rest of the library asks these, never the class of the node

/** Whether the value source is the condition that is always ignored (the start of a dynamic condition) */
export function __isIfValueAlwaysNoop(value: unknown): value is NodeValueSource {
    return value instanceof ValueSourceRoot && value[impl] instanceof IfValueAlwaysNoopNode
}

/** An operation of one operand, applied always or only when the operand has a value */
export type __Operation1ValueSource = SqlOperation1ValueSource | SqlOperation1ValueSourceIfValueOrIgnore

/** Whether the value source is an operation of one operand that is always applied */
export function __isOperation1(value: unknown): value is SqlOperation1ValueSource {
    return value instanceof ValueSourceRoot && value[impl] instanceof SqlOperation1Node
}

/** Whether the value source is an operation of one operand that is ignored when the operand has no value */
export function __isOperation1IfValueOrIgnore(value: unknown): value is SqlOperation1ValueSourceIfValueOrIgnore {
    if (!(value instanceof ValueSourceRoot)) {
        return false
    }
    const node = value[impl]
    return node instanceof SqlOperation1IfValueNode && node.receiverWhenNoValue
}

/** Whether the value is a column of a table, a view or values */
export function __isColumn(value: unknown): value is DBColumn {
    return value instanceof ValueSourceRoot && value[impl] instanceof ColumnNode
}

export function __isConst(value: unknown): value is SqlOperationConstValueSource {
    return value instanceof ValueSourceRoot && value[impl] instanceof ConstNode
}

/** Whether the value source is a select used as a value */
export function __isInlineSelect(value: unknown): value is InlineSelectValueSource {
    return value instanceof ValueSourceRoot && value[impl] instanceof InlineSelectNode
}

export function __isFragment(value: unknown): value is FragmentValueSource {
    return value instanceof ValueSourceRoot && value[impl] instanceof FragmentNode
}

/** Whether the value source is the name or the alias of a table or view in a raw fragment */
export function __isTableOrViewRawFragment(value: unknown): value is NodeValueSource {
    return value instanceof ValueSourceRoot && value[impl] instanceof TableOrViewRawFragmentNode
}

/** Whether the value source is an aggregate as array (`aggregateAsArray`, `aggregateAsArrayOfOneColumn`, …) */
export function __isAggregateValueAsArray(value: unknown): value is AggregateValueAsArrayValueSource {
    return value instanceof ValueSourceRoot && value[impl] instanceof AggregateValueAsArrayNode
}
