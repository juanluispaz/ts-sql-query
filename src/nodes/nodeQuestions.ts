import type { DBColumn } from '../tables/Column.js'
import { type AggregateValueAsArrayValueSource, type AllowWhenAggregateValueAsArrayValueSource, __isAggregateValueAsArrayNode, __isAllowWhenAggregateValueAsArrayNode } from './aggregatedArrays.js'
import { type SqlOperationConstValueSource, sqlOperationConstValueSourceNode } from './constants.js'
import { type FragmentValueSource, fragmentValueSourceNode } from './fragments.js'
import { type SqlOperation1ValueSourceIfValueOrIgnore, type SqlOperationValueSourceIfValueAlwaysNoop, sqlOperation1ValueSourceIfValueOrIgnoreNode, sqlOperationValueSourceIfValueAlwaysNoopNode } from './ifValue.js'
import { type InlineSelectValueSource, inlineSelectValueSourceNode } from './inlineSelect.js'
import { type SqlOperation1ValueSource, sqlOperation1ValueSourceNode } from './operations.js'
import { __isTableOrViewRawFragmentNode, type TableOrViewRawFragmentValueSource } from './tableOrViewRawFragment.js'
import { ValueSourceRoot } from './valueSourceRoot.js'
import { dbColumnNode } from './column.js'

// Whether a value is a value source made by one node: the rest of the library asks these, never the field of the node

/** Whether the value source is the condition that is always ignored (the start of a dynamic condition) */
export function __isIfValueAlwaysNoop(value: unknown): value is SqlOperationValueSourceIfValueAlwaysNoop {
    return value instanceof ValueSourceRoot && value.__node === sqlOperationValueSourceIfValueAlwaysNoopNode
}

/** An operation of one operand, applied always or only when the operand has a value */
export type __Operation1ValueSource = SqlOperation1ValueSource | SqlOperation1ValueSourceIfValueOrIgnore

/** Whether the value source is an operation of one operand that is always applied */
export function __isOperation1(value: unknown): value is SqlOperation1ValueSource {
    return value instanceof ValueSourceRoot && value.__node === sqlOperation1ValueSourceNode
}

/** Whether the value source is an operation of one operand that is ignored when the operand has no value */
export function __isOperation1IfValueOrIgnore(value: unknown): value is SqlOperation1ValueSourceIfValueOrIgnore {
    return value instanceof ValueSourceRoot && value.__node === sqlOperation1ValueSourceIfValueOrIgnoreNode
}

/** Whether the value is a column of a table, a view or values */
export function __isColumn(value: unknown): value is DBColumn {
    return value instanceof ValueSourceRoot && value.__node === dbColumnNode
}

export function __isConst(value: unknown): value is SqlOperationConstValueSource {
    return value instanceof ValueSourceRoot && value.__node === sqlOperationConstValueSourceNode
}

/** Whether the value source is a select used as a value */
export function __isInlineSelect(value: unknown): value is InlineSelectValueSource {
    return value instanceof ValueSourceRoot && value.__node === inlineSelectValueSourceNode
}

export function __isFragment(value: unknown): value is FragmentValueSource {
    return value instanceof ValueSourceRoot && value.__node === fragmentValueSourceNode
}

/** Whether the value source is the name or the alias of a table or view in a raw fragment */
export function __isTableOrViewRawFragment(value: unknown): value is TableOrViewRawFragmentValueSource {
    return value instanceof ValueSourceRoot && __isTableOrViewRawFragmentNode(value)
}

/** Whether the value source is an aggregate as array (`aggregateAsArray`, `aggregateAsArrayOfOneColumn`, …) */
export function __isAggregateValueAsArray(value: unknown): value is AggregateValueAsArrayValueSource {
    return value instanceof ValueSourceRoot && __isAggregateValueAsArrayNode(value)
}

/** Whether the value source is an aggregate as array guarded by `allowWhen` / `disallowWhen` */
export function __isAllowWhenAggregateValueAsArray(value: unknown): value is AllowWhenAggregateValueAsArrayValueSource {
    return value instanceof ValueSourceRoot && __isAllowWhenAggregateValueAsArrayNode(value)
}
