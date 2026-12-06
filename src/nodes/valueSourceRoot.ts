import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation } from '../sqlBuilders/SqlBuilder.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import type { DBColumn } from '../tables/Column.js'
import type { isValueSourceObject } from '../vocabulary/symbols.js'
import type { AnyType } from '../typeSystem/base.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { type NodeValueSource, type ValueSourceNode, __asNodeValueSource, __keepAggregatedArrayShape } from './NodeStrategy.js'
import { impl } from './impl.js'
import { __newAllowWhenValueSource } from './allowWhen.js'
import { __newNullValueSource } from './constants.js'
import { __sameTypeClassOf, __typeClassOf } from './dataTypeClassOf.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { __newNoopValueSource } from './operations.js'
import { typeAdapterOfClass, __keptClassOf } from './adaptedTypeClass.js'
import { type Discovery, SqlPart } from './queryPart.js'
import { __newTableOrViewRawFragment } from './tableOrViewRawFragment.js'

/** What every value source has at run time: see README.md, "The root: `ValueSourceRoot`" */
export class ValueSourceRoot extends SqlPart implements NodeValueSource {
    /** The mark of a value source for TypeScript (AnyValueSource); nothing at run time */
    declare readonly [isValueSourceObject]: true
    declare readonly [impl]: ValueSourceNode

    constructor(node: ValueSourceNode) {
        super()
        this[impl] = node
        node.valueSource = this
    }
    /** The type adapter of this value source: the one of its class (see adaptedTypeClass.ts) */
    get __typeAdapter(): TypeAdapter | undefined {
        return (this.constructor as { [typeAdapterOfClass]?: TypeAdapter | undefined })[typeAdapterOfClass]
    }
    __toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this[impl].toSql(sqlBuilder, context, forceTypeCast)
    }
    override __toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this[impl].toSqlForCondition(sqlBuilder, context, forceTypeCast)
    }
    override __operationName(): keyof SqlOperation | undefined {
        return this[impl].operationName()
    }
    override __addWiths(discovery: Discovery, withs: Array<IWithView<any>>): void {
        this[impl].addWiths(discovery, withs)
    }
    override __registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        this[impl].registerTableOrView(discovery, requiredTablesOrViews)
    }
    override __registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        this[impl].registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
    override __getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return this[impl].getOldValues(discovery)
    }
    override __getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return this[impl].getValuesForInsert(discovery)
    }
    override __isAllowed(discovery: Discovery): boolean {
        return this[impl].isAllowed(discovery)
    }
    override __hasAggregation(discovery: Discovery): boolean {
        return this[impl].hasAggregation(discovery)
    }
    isConstValue(): boolean {
        return this[impl].isConstValue()
    }
    getConstValue(): any {
        return this[impl].getConstValue()
    }
    allowWhen(when: boolean, error: string | Error): any {
        return allowWhenOf(this, when, error, 'allowWhen')
    }
    disallowWhen(when: boolean, error: string | Error): any {
        return allowWhenOf(this, !when, error, 'disallowWhen')
    }
}

/** The value is a value source: an object of the library, recognised by its class (see src/CONVENTIONS.md, section 1) */
export function isValueSource(value: unknown): value is AnyValueSource {
    return value instanceof ValueSourceRoot
}

function allowWhenOf(vs: ValueSourceRoot, allowed: boolean, error: string | Error, functionName: 'allowWhen' | 'disallowWhen'): any {
    const processedError = typeof error === 'string' ? new TsSqlProcessingError({ reason: 'DISALLOWED', message: error, functionName }, error) : error
    return vs[impl].allowWhen(allowed, processedError) ?? __newAllowWhenValueSource(allowed, processedError, vs, __keptClassOf(vs, __sameTypeClassOf(vs)))
}

/** What `asRequiredInOptionalObject` gives, for every data type that has it (the nullable ones, the aggregated arrays) */
export function __asRequiredInOptionalObjectOf(valueSource: AnyType): any {
    const vs = __asNodeValueSource(valueSource)
    const nodeResult = vs[impl].asRequiredInOptionalObject()
    if (nodeResult) {
        return nodeResult
    }
    const result = __newNoopValueSource(vs, __keptClassOf(vs, __sameTypeClassOf(vs)), 'requiredInOptionalObject')
    __keepAggregatedArrayShape(result, vs)
    return result
}

/** What `onlyWhenOrNull` gives, for every data type that has it (the nullable ones, the aggregated arrays) */
export function __onlyWhenOrNullOf(valueSource: AnyType, when: boolean): any {
    const vs = __asNodeValueSource(valueSource)
    if (when) {
        return vs
    } else {
        return vs[impl].asNull() ?? __newNullValueSource(__keptClassOf(vs, __typeClassOf(vs)), 'optional')
    }
}

/** What `ignoreWhenAsNull` gives, for every data type that has it (the nullable ones, the aggregated arrays) */
export function __ignoreWhenAsNullOf(valueSource: AnyType, when: boolean): any {
    const vs = __asNodeValueSource(valueSource)
    if (when) {
        return vs[impl].asNull() ?? __newNullValueSource(__keptClassOf(vs, __typeClassOf(vs)), 'optional')
    } else {
        return vs
    }
}

/** The name or the alias of a table or a view in a raw fragment: a value source without a data type, an instance of ValueSourceRoot itself */
export function __createTableOrViewRawFragment(tableOrView: AnyTableOrView, operation: '_rawFragmentTableName' | '_rawFragmentTableAlias'): any {
    return __newTableOrViewRawFragment(ValueSourceRoot as unknown as DataTypeClass, tableOrView, operation)
}
