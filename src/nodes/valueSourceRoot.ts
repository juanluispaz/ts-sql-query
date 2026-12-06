import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import type { DBColumn } from '../tables/Column.js'
import type { isValueSourceObject } from '../vocabulary/symbols.js'
import type { AnyType } from '../typeSystem/base.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { AnyValueSource, OptionalType } from '../typeSystem/valueSource.js'
import { type NodeValueSource, __asNodeValueSource, __keepAggregatedArrayShape } from './NodeStrategy.js'
import { __newAllowWhenValueSource } from './allowWhen.js'
import { __newNullValueSource } from './constants.js'
import { __sameTypeClassOf, __typeClassOf, type ValueSourceConstructor } from './dataTypeClassOf.js'
import { __newNoopValueSource } from './operations.js'
import { typeAdapterOfClass, __keptClassOf } from './adaptedTypeClass.js'
import { type Discovery, type NodeStrategy, SqlPart } from './queryPart.js'
import { __newTableOrViewRawFragment } from './tableOrViewRawFragment.js'

/** What every value source has at run time: see README.md, "The root: `ValueSourceRoot`" */
export class ValueSourceRoot extends SqlPart implements NodeValueSource {
    /** The mark of a value source for TypeScript (AnyValueSource); nothing at run time */
    declare readonly [isValueSourceObject]: true
    readonly __optionalType: OptionalType

    constructor(optionalType: OptionalType) {
        super()
        this.__optionalType = optionalType
    }
    /** The type adapter of this value source: the one of its class (see adaptedTypeClass.ts) */
    get __typeAdapter(): TypeAdapter | undefined {
        return (this.constructor as { [typeAdapterOfClass]?: TypeAdapter | undefined })[typeAdapterOfClass]
    }
    declare readonly __node: NodeStrategy<any>
    __toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this.__node.__toSql(this, sqlBuilder, context, forceTypeCast)
    }
    override __toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this.__node.__toSqlForCondition(this, sqlBuilder, context, forceTypeCast)
    }
    override __addWiths(discovery: Discovery, withs: Array<IWithView<any>>): void {
        this.__node.__addWiths(this, discovery, withs)
    }
    override __registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        this.__node.__registerTableOrView(this, discovery, requiredTablesOrViews)
    }
    override __registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        this.__node.__registerRequiredColumn(this, discovery, requiredColumns, onlyForTablesOrViews)
    }
    override __getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return this.__node.__getOldValues(this, discovery)
    }
    override __getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return this.__node.__getValuesForInsert(this, discovery)
    }
    override __isAllowed(discovery: Discovery): boolean {
        return this.__node.__isAllowed(this, discovery)
    }
    override __hasAggregation(discovery: Discovery): boolean {
        return this.__node.__hasAggregation(this, discovery)
    }
    isConstValue(): boolean {
        return this.__node.isConstValue(this)
    }
    getConstValue(): any {
        return this.__node.getConstValue(this)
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
    const nodeAllowWhen = vs.__node.allowWhen
    if (nodeAllowWhen) {
        return nodeAllowWhen(vs, allowed, processedError)
    }
    return __newAllowWhenValueSource(allowed, processedError, vs, __keptClassOf(vs, __sameTypeClassOf(vs)))
}

/** What `asRequiredInOptionalObject` gives, for every data type that has it (the nullable ones, the aggregated arrays) */
export function __asRequiredInOptionalObjectOf(valueSource: AnyType): any {
    const vs = __asNodeValueSource(valueSource)
    const nodeAsRequiredInOptionalObject = vs.__node.asRequiredInOptionalObject
    if (nodeAsRequiredInOptionalObject) {
        return nodeAsRequiredInOptionalObject(vs)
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
        const nodeAsNull = vs.__node.asNull
        return nodeAsNull ? nodeAsNull(vs) : __newNullValueSource(__keptClassOf(vs, __typeClassOf(vs)), 'optional')
    }
}

/** What `ignoreWhenAsNull` gives, for every data type that has it (the nullable ones, the aggregated arrays) */
export function __ignoreWhenAsNullOf(valueSource: AnyType, when: boolean): any {
    const vs = __asNodeValueSource(valueSource)
    if (when) {
        const nodeAsNull = vs.__node.asNull
        return nodeAsNull ? nodeAsNull(vs) : __newNullValueSource(__keptClassOf(vs, __typeClassOf(vs)), 'optional')
    } else {
        return vs
    }
}

/** The name or the alias of a table or a view in a raw fragment: a value source without a data type, an instance of ValueSourceRoot itself */
export function __createTableOrViewRawFragment(tableOrView: AnyTableOrView, operation: '_rawFragmentTableName' | '_rawFragmentTableAlias'): any {
    return __newTableOrViewRawFragment(ValueSourceRoot as unknown as ValueSourceConstructor, tableOrView, operation)
}
