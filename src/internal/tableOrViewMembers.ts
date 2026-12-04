import type { TypeAdapter } from '../TypeAdapter.js'
import type { AnyTableOrView } from '../utils/ITableOrView.js'
import type { AnyTypeClass } from '../typeSystem/base.js'
import type { AnyValueSource, OptionalType } from '../typeSystem/valueSource.js'
import type { InCreation } from '../utils/inCreation.js'
import { __inCreation } from '../utils/inCreation.js'
import { __setColumnsForLeftJoin } from '../utils/leftJoinUtils.js'
import { FragmentQueryBuilder } from '../queryBuilders/FragmentQueryBuilder.js'
import { __createDBColumn, __createValueSourceFromBuilder } from '../typeSystem/valueSourceFactory.js'
import { __dataTypeClassFrom } from '../typeSystem/dataTypeClasses.js'
import { __adaptedTypeClassOf } from '../nodes/adaptedTypeClass.js'
import { type TableOrViewRoot, __asTableOrViewRoot } from './TableOrViewRoot.js'

/*
 * What the methods of Table, View and Values do, shared: each class declares its methods, because their overloads and
 * types are its own, and calls these functions.
 */

/**
 * A new instance of the class of the table or view, with no alias: its constructor, the user's, declares the columns
 * again, now of the copy
 */
export function __newInstanceOf(tableOrView: object): InCreation<TableOrViewRoot> {
    return __inCreation(__asTableOrViewRoot(new ((tableOrView as any).constructor)()))
}

/** `as`: the copy, with the alias, and the customization of the table or view it was made from */
export function __aliasedCopy(tableOrView: object, copy: InCreation<TableOrViewRoot>, as: string): any {
    copy.__as = as
    __asTableOrViewRoot(tableOrView).__customizationApply?.(copy)
    return copy
}

/**
 * `forUseInLeftJoinAs`: the copy, with the alias, every column optional, and the customization of the table or view it
 * was made from
 */
export function __leftJoinCopy(tableOrView: object, copy: InCreation<TableOrViewRoot>, as: string): any {
    copy.__as = as
    copy.__forUseInLeftJoin = true
    __setColumnsForLeftJoin(copy as any)
    __asTableOrViewRoot(tableOrView).__customizationApply?.(copy)
    return copy
}

/** A column of the table, view or values, of the data type given by its name or its class, with its type adapter */
export function __declaredColumn(tableOrView: AnyTableOrView, name: string, type: string | AnyTypeClass, adapter: TypeAdapter | undefined): any {
    return __createDBColumn(tableOrView, name, __adaptedTypeClassOf(__dataTypeClassFrom(type), adapter))
}

/** `virtualColumnFromFragment` and `optionalVirtualColumnFromFragment` */
export function __virtualColumnFromFragment(type: string | AnyTypeClass, fn: (fragment: any) => AnyValueSource, optionalType: OptionalType, adapter: TypeAdapter | undefined): any {
    const typeClass = __dataTypeClassFrom(type)
    return __createValueSourceFromBuilder(fn, new FragmentQueryBuilder(typeClass, optionalType, adapter), typeClass, optionalType, adapter)
}
