import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { AnyTableOrView } from './ITableOrView.js'
import type { AnyTypeClass } from '../typeSystem/base.js'
import type { AnyValueSource, OptionalType } from '../typeSystem/valueSource.js'
import { impl } from '../nodes/impl.js'
import { __setColumnsForLeftJoin } from './leftJoinColumns.js'
import { FragmentQueryBuilder } from '../nodes/fragmentBuilders.js'
import { __newDBColumn } from '../nodes/column.js'
import { __createValueSourceFromBuilder } from '../nodes/fragments.js'
import { __dataTypeClassFrom } from '../typeSystem/dataTypeClasses.js'
import { __adaptedTypeClassOf } from '../nodes/adaptedTypeClass.js'
import type { TableOrViewRoot } from './TableOrViewRoot.js'
import { tableOrViewImplOf } from './TableOrViewImpl.js'

/**
 * A new instance of the class of the table or view, with no alias: its constructor, the user's, declares the columns
 * again, now of the copy
 */
export function __newInstanceOf(tableOrView: object): TableOrViewRoot {
    return new (tableOrView.constructor as new () => TableOrViewRoot)()
}

/** `as`: the copy, with the alias, and the customization of the table or view it was made from */
export function __aliasedCopy(tableOrView: object, copy: TableOrViewRoot, as: string): any {
    copy[impl].as = as
    tableOrViewImplOf(tableOrView).customizationApply?.(copy)
    return copy
}

/**
 * `forUseInLeftJoinAs`: the copy, with the alias, every column optional, and the customization of the table or view it
 * was made from
 */
export function __leftJoinCopy(tableOrView: object, copy: TableOrViewRoot, as: string): any {
    const copyImpl = copy[impl]
    copyImpl.as = as
    copyImpl.forUseInLeftJoin = true
    __setColumnsForLeftJoin(copy as any)
    tableOrViewImplOf(tableOrView).customizationApply?.(copy)
    return copy
}

/** A column of the table, view or values, of the data type given by its name or its class, with its type adapter */
export function __declaredColumn(tableOrView: AnyTableOrView, name: string, type: string | AnyTypeClass, adapter: TypeAdapter | undefined): any {
    return __newDBColumn(__adaptedTypeClassOf(__dataTypeClassFrom(type), adapter), tableOrView, name)
}

/** `virtualColumnFromFragment` and `optionalVirtualColumnFromFragment` */
export function __virtualColumnFromFragment(type: string | AnyTypeClass, fn: (fragment: any) => AnyValueSource, optionalType: OptionalType, adapter: TypeAdapter | undefined): any {
    const typeClass = __dataTypeClassFrom(type)
    return __createValueSourceFromBuilder(fn, new FragmentQueryBuilder(typeClass, optionalType, adapter), typeClass, optionalType, adapter)
}
