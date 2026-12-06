import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlFragmentOperation } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import type { DBColumn } from '../tables/Column.js'
import type { FragmentQueryBuilder } from './fragmentBuilders.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { AnyValueSource, OptionalType } from '../typeSystem/valueSource.js'
import { valueSourceNode, type NodeValueSource, __asNodeValueSource, __newValueSource } from './NodeStrategy.js'
import { __adaptedTypeClassOf } from './adaptedTypeClass.js'
import { __internalDataType, __registeredDataType } from '../typeSystem/dataTypeRegistry.js'
import { __valueSourceTypeNameOf } from '../typeSystem/sqlFamilyQuestions.js'
import { hasToSql, type Discovery, __getOldValues, __getValuesForInsert, __hasAggregation, __isAllowed, __registerRequiredColumn, __registerTableOrView, __addWiths, type NodeStrategy } from './queryPart.js'

/** A fragment of SQL with the value sources it embeds; an aggregate fragment says it in `__isAggregate` */
export interface FragmentValueSource extends NodeValueSource {
    readonly __operation: keyof SqlFragmentOperation
    readonly __sql: TemplateStringsArray
    readonly __sqlParams: AnyValueSource[]
}

export const fragmentValueSourceNode: NodeStrategy<FragmentValueSource> = {
    ...valueSourceNode,
    __toSql(vs: FragmentValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._fragment(context, vs.__sql, vs.__sqlParams)
    },
    __addWiths(vs: FragmentValueSource, discovery: Discovery, withs: Array<IWithView<any>>): void {
        const sqlParams = vs.__sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = __asNodeValueSource(sqlParams[i]!)
            value.__addWiths(discovery, withs)
        }
    },
    __registerTableOrView(vs: FragmentValueSource, discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        const sqlParams = vs.__sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = __asNodeValueSource(sqlParams[i]!)
            value.__registerTableOrView(discovery, requiredTablesOrViews)
        }
    },
    __registerRequiredColumn(vs: FragmentValueSource, discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (vs.__isAggregate && discovery.outsideAggregates) {
            return // its columns are inside the aggregate
        }
        const sqlParams = vs.__sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = __asNodeValueSource(sqlParams[i]!)
            value.__registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        }
    },
    __getOldValues(vs: FragmentValueSource, discovery: Discovery): AnyTableOrView | undefined {
        const sqlParams = vs.__sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = __asNodeValueSource(sqlParams[i]!)
            const result = value.__getOldValues(discovery)
            if (result) {
                return result
            }
        }
        return undefined
    },
    __getValuesForInsert(vs: FragmentValueSource, discovery: Discovery): AnyTableOrView | undefined {
        const sqlParams = vs.__sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = __asNodeValueSource(sqlParams[i]!)
            const result = value.__getValuesForInsert(discovery)
            if (result) {
                return result
            }
        }
        return undefined
    },
    __isAllowed(vs: FragmentValueSource, discovery: Discovery): boolean {
        const sqlParams = vs.__sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = __asNodeValueSource(sqlParams[i]!)
            const result = value.__isAllowed(discovery)
            if (!result) {
                return false
            }
        }
        return true
    },
    __hasAggregation(vs: FragmentValueSource, discovery: Discovery): boolean {
        // A fragment can itself be an aggregate (built via the aggregate
        // fragment variants) on top of (possibly) aggregating its params.
        if (vs.__isAggregate) {
            return true
        }
        const sqlParams = vs.__sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = __asNodeValueSource(sqlParams[i]!)
            if (value.__hasAggregation(discovery)) {
                return true
            }
        }
        return false
    },
}

export function __newFragmentValueSource(sql: TemplateStringsArray, sqlParams: AnyValueSource[], typeClass: DataTypeClass, optionalType: OptionalType, isAggregate?: boolean): FragmentValueSource {
    const vs = __newValueSource<FragmentValueSource>(typeClass, optionalType, fragmentValueSourceNode)
    vs.__operation = '_fragment' // Needed to detect if parenthesis is required

    vs.__sql = sql
    vs.__sqlParams = sqlParams
    if (isAggregate) {
        vs.__isAggregate = true
    }
    return vs
}

/**
 * The call of a function of the database whose result `executeFunction` reads: it is selected as any other value of a
 * select, so the result is converted by its type as a column is (like the uuid of a database that stores it in binary)
 */
interface FunctionCallValueSource extends NodeValueSource {
    readonly __functionName: string
    readonly __functionParams: readonly AnyValueSource[]
}

const functionCallValueSourceNode: NodeStrategy<FunctionCallValueSource> = {
    ...valueSourceNode,
    __toSql(vs: FunctionCallValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._appendFunctionCall(context, vs.__functionName, vs.__functionParams)
    },
}

export function __newFunctionCallValueSource(functionName: string, functionParams: readonly AnyValueSource[], typeClass: DataTypeClass, optionalType: OptionalType): any {
    const vs = __newValueSource<FunctionCallValueSource>(typeClass, optionalType, functionCallValueSourceNode)

    vs.__functionName = functionName
    vs.__functionParams = functionParams
    return vs
}

/** What the builder of a virtual column gives, built the first time it is asked */
function __builderOutputOf(vs: ValueSourceFromBuilder): AnyValueSource {
    if (!vs.__builderOutput) {
        vs.__builderOutput = vs.__builder(vs.__fragmentBuilder)
    }
    return vs.__builderOutput
}

function __builderOutputPrivateOf(vs: ValueSourceFromBuilder): NodeValueSource {
    return __asNodeValueSource(__builderOutputOf(vs))
}

/** A virtual column made with a fragment: its builder runs the first time the column is written, so it can use the
 * columns declared after it in the table */
interface ValueSourceFromBuilder extends NodeValueSource {
    __builder: (fragmentBuilder: FragmentQueryBuilder) => AnyValueSource
    __fragmentBuilder: FragmentQueryBuilder
    __builderOutput?: AnyValueSource | undefined 
}

const valueSourceFromBuilderNode: NodeStrategy<ValueSourceFromBuilder> = {
    ...valueSourceNode,
    __toSql(vs: ValueSourceFromBuilder, sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        const builderOutput = __builderOutputOf(vs)
        if (!hasToSql(builderOutput)) {
            throw new TsSqlProcessingError({ reason: 'INVALID_SQL_FRAGMENT_RETURN_TYPE', typeName: __valueSourceTypeNameOf(vs) }, 'The result of value from fragment functions is no a valid sql element')
        }
        return builderOutput.__toSql(sqlBuilder, context, forceTypeCast)
    },
    __addWiths(vs: ValueSourceFromBuilder, discovery: Discovery, withs: Array<IWithView<any>>): void {
        __builderOutputPrivateOf(vs).__addWiths(discovery, withs)
    },
    __registerTableOrView(vs: ValueSourceFromBuilder, discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        __builderOutputPrivateOf(vs).__registerTableOrView(discovery, requiredTablesOrViews)
    },
    __registerRequiredColumn(vs: ValueSourceFromBuilder, discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        __builderOutputPrivateOf(vs).__registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    },
    __getOldValues(vs: ValueSourceFromBuilder, discovery: Discovery): AnyTableOrView | undefined {
        return __builderOutputPrivateOf(vs).__getOldValues(discovery)
    },
    __getValuesForInsert(vs: ValueSourceFromBuilder, discovery: Discovery): AnyTableOrView | undefined {
        return __builderOutputPrivateOf(vs).__getValuesForInsert(discovery)
    },
    __isAllowed(vs: ValueSourceFromBuilder, discovery: Discovery): boolean {
        return __builderOutputPrivateOf(vs).__isAllowed(discovery)
    },
    __hasAggregation(vs: ValueSourceFromBuilder, discovery: Discovery): boolean {
        return __builderOutputPrivateOf(vs).__hasAggregation(discovery)
    },
}

export function __newValueSourceFromBuilder(builder: (fragmentBuilder: FragmentQueryBuilder) => AnyValueSource, fragmentBuilder: FragmentQueryBuilder, typeClass: DataTypeClass, optionalType: OptionalType): ValueSourceFromBuilder {
    const vs = __newValueSource<ValueSourceFromBuilder>(typeClass, optionalType, valueSourceFromBuilderNode)
    vs.__builder = builder
    vs.__fragmentBuilder = fragmentBuilder
    return vs
}

/** The SQL of a fragment of a boolean, and of a virtual column made with one, is a condition */
function conditionIfBoolean(typeClass: DataTypeClass): DataTypeClass {
    return typeClass === __registeredDataType('boolean') ? __internalDataType('condition') : typeClass
}

/** A fragment of SQL with the class of its data type carrying its type adapter */
export function __createFragment(sql: TemplateStringsArray, sqlParams: AnyValueSource[], typeClass: DataTypeClass, optionalType: OptionalType, typeAdapter: TypeAdapter | undefined, isAggregate: boolean | undefined): any {
    return __newFragmentValueSource(sql, sqlParams, __adaptedTypeClassOf(conditionIfBoolean(typeClass), typeAdapter), optionalType, isAggregate)
}

/** A virtual column made with a fragment: its builder runs the first time the column is written, so it can use the columns declared after it */
export function __createValueSourceFromBuilder(builder: (fragmentBuilder: FragmentQueryBuilder) => AnyValueSource, fragmentBuilder: FragmentQueryBuilder, typeClass: DataTypeClass, optionalType: OptionalType, typeAdapter: TypeAdapter | undefined): any {
    return __newValueSourceFromBuilder(builder, fragmentBuilder, __adaptedTypeClassOf(conditionIfBoolean(typeClass), typeAdapter), optionalType)
}
