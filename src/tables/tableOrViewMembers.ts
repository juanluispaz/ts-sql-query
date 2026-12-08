import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { AnyForUseInLeftJoin, AnyTableOrView } from './TableOrViewLike.js'
import type { AnyTypeClass } from '../typeSystem/base.js'
import type { AnyValueSource, OptionalType } from '../typeSystem/valueSource.js'
import { impl } from '../nodes/impl.js'
import { setColumnsForLeftJoin } from './leftJoinColumns.js'
import { FragmentQueryBuilder } from '../nodes/fragmentBuilders.js'
import { type DBColumnValueSource, newDBColumn } from '../nodes/column.js'
import { createValueSourceFromBuilder } from '../nodes/fragments.js'
import type { NodeValueSource } from '../nodes/ValueSourceNode.js'
import { dataTypeClassFrom } from '../typeSystem/dataTypeClasses.js'
import { adaptedTypeClassOf } from '../nodes/adaptedTypeClass.js'
import type { TableOrViewRoot } from './TableOrViewRoot.js'
import { tableOrViewImplOf } from './TableOrViewImpl.js'

/**
 * A new instance of the class of the table or view, with no alias: its constructor, the user's, declares the columns
 * again, now of the copy
 */
export function newInstanceOf(tableOrView: object): TableOrViewRoot {
    return new (tableOrView.constructor as new () => TableOrViewRoot)()
}

/**
 * The table or view a source of a left join is at run time: `forUseInLeftJoin` gives a copy of it, whose type keeps it
 * out of the other joins
 */
export function tableOrViewOfLeftJoin(source: AnyForUseInLeftJoin): AnyTableOrView {
    return source as unknown as AnyTableOrView
}

/**
 * `as`: the copy, with the alias, and the customization of the table or view it was made from, as the type its method
 * computes from `this` (AliasedTableOrView), which names no class: the copy is of the class of the original
 */
export function aliasedCopy<COPY extends AnyTableOrView>(tableOrView: object, copy: TableOrViewRoot, as: string): COPY {
    copy[impl].as = as
    tableOrViewImplOf(tableOrView).customizationApply?.(copy)
    return copy as unknown as COPY
}

/**
 * `forUseInLeftJoin` and `forUseInLeftJoinAs`: the copy, with the alias, every column optional, and the customization
 * of the table or view it was made from, as the type its method computes from `this` (AsForUseInLeftJoin,
 * AsAliasedForUseInLeftJoin), which names no class: the copy is of the class of the original
 */
export function leftJoinCopy<COPY extends AnyForUseInLeftJoin>(tableOrView: object, copy: TableOrViewRoot, as: string): COPY {
    const copyImpl = copy[impl]
    copyImpl.as = as
    copyImpl.forUseInLeftJoin = true
    setColumnsForLeftJoin(copy)
    tableOrViewImplOf(tableOrView).customizationApply?.(copy)
    return copy as unknown as COPY
}

/**
 * `forUseInLeftJoin`: what `forUseInLeftJoinAs('')` gives, which a subclass of the user can override, as the type its
 * method computes from `this` (AsForUseInLeftJoin), the same copy without the alias in its type
 */
export function leftJoinCopyWithoutAlias<COPY extends AnyForUseInLeftJoin>(copy: AnyForUseInLeftJoin): COPY {
    return copy as COPY
}

/** A column of the table, view or values, of the data type given by its name or its class, with its type adapter */
export function declaredColumn(tableOrView: AnyTableOrView, name: string, type: string | AnyTypeClass, adapter: TypeAdapter | undefined): DBColumnValueSource {
    return newDBColumn(adaptedTypeClassOf(dataTypeClassFrom(type), adapter), tableOrView, name)
}

/** `virtualColumnFromFragment` and `optionalVirtualColumnFromFragment` */
export function virtualColumnOfFragment(
    type: string | AnyTypeClass,
    fn: (fragment: never) => AnyValueSource,
    optionalType: OptionalType,
    adapter: TypeAdapter | undefined,
): NodeValueSource {
    const typeClass = dataTypeClassFrom(type)
    return createValueSourceFromBuilder(fragmentFunctionOf(fn), new FragmentQueryBuilder(typeClass, optionalType, adapter), typeClass, optionalType, adapter)
}

/**
 * The function of a virtual column as it is called: the user writes it against the public fragment expression of its
 * overload, which at run time is a FragmentQueryBuilder
 */
function fragmentFunctionOf(fn: (fragment: never) => AnyValueSource): (fragment: FragmentQueryBuilder) => AnyValueSource {
    return fn as (fragment: FragmentQueryBuilder) => AnyValueSource
}
