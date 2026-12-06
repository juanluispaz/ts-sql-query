import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import type { DBColumn } from '../tables/Column.js'
import type { FragmentQueryBuilder } from './fragmentBuilders.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { AnyValueSource, OptionalType } from '../typeSystem/valueSource.js'
import { ValueSourceNode, type NodeValueSource, type ValueSourceOf, __asNodeValueSource, newValueSource } from './NodeStrategy.js'
import { __adaptedTypeClassOf } from './adaptedTypeClass.js'
import { __internalDataType, __registeredDataType } from '../typeSystem/dataTypeRegistry.js'
import { __valueSourceTypeNameOf } from '../typeSystem/sqlFamilyQuestions.js'
import { hasToSql, type Discovery } from './queryPart.js'
import { impl } from './impl.js'

/** A fragment of SQL with the value sources it embeds; an aggregate fragment says it in `isAggregate` */
export class FragmentNode extends ValueSourceNode {
    readonly sql: TemplateStringsArray
    readonly sqlParams: AnyValueSource[]

    constructor(optionalType: OptionalType, sql: TemplateStringsArray, sqlParams: AnyValueSource[]) {
        super(optionalType)
        this.sql = sql
        this.sqlParams = sqlParams
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._fragment(context, this.sql, this.sqlParams)
    }
    override operationName(): keyof SqlOperation {
        return '_fragment'
    }
    override addWiths(discovery: Discovery, withs: Array<IWithView<any>>): void {
        const sqlParams = this.sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = (sqlParams[i] as unknown as NodeValueSource)[impl]
            value.addWiths(discovery, withs)
        }
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        const sqlParams = this.sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = (sqlParams[i] as unknown as NodeValueSource)[impl]
            value.registerTableOrView(discovery, requiredTablesOrViews)
        }
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (this.isAggregate && discovery.outsideAggregates) {
            return // its columns are inside the aggregate
        }
        const sqlParams = this.sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = (sqlParams[i] as unknown as NodeValueSource)[impl]
            value.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        }
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        const sqlParams = this.sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = (sqlParams[i] as unknown as NodeValueSource)[impl]
            const result = value.getOldValues(discovery)
            if (result) {
                return result
            }
        }
        return undefined
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        const sqlParams = this.sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = (sqlParams[i] as unknown as NodeValueSource)[impl]
            const result = value.getValuesForInsert(discovery)
            if (result) {
                return result
            }
        }
        return undefined
    }
    override isAllowed(discovery: Discovery): boolean {
        const sqlParams = this.sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = (sqlParams[i] as unknown as NodeValueSource)[impl]
            const result = value.isAllowed(discovery)
            if (!result) {
                return false
            }
        }
        return true
    }
    override hasAggregation(discovery: Discovery): boolean {
        // A fragment can itself be an aggregate (built via the aggregate
        // fragment variants) on top of (possibly) aggregating its params.
        if (this.isAggregate) {
            return true
        }
        const sqlParams = this.sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = (sqlParams[i] as unknown as NodeValueSource)[impl]
            if (value.hasAggregation(discovery)) {
                return true
            }
        }
        return false
    }
}

export type FragmentValueSource = ValueSourceOf<FragmentNode>

export function __newFragmentValueSource(sql: TemplateStringsArray, sqlParams: AnyValueSource[], typeClass: DataTypeClass, optionalType: OptionalType, isAggregate?: boolean): FragmentValueSource {
    const node = new FragmentNode(optionalType, sql, sqlParams)
    if (isAggregate) {
        node.isAggregate = true
    }
    return newValueSource(typeClass, node)
}

/**
 * The call of a function of the database whose result `executeFunction` reads: it is selected as any other value of a
 * select, so the result is converted by its type as a column is (like the uuid of a database that stores it in binary)
 */
class FunctionCallNode extends ValueSourceNode {
    readonly functionName: string
    readonly functionParams: readonly AnyValueSource[]

    constructor(optionalType: OptionalType, functionName: string, functionParams: readonly AnyValueSource[]) {
        super(optionalType)
        this.functionName = functionName
        this.functionParams = functionParams
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._appendFunctionCall(context, this.functionName, this.functionParams)
    }
}

export function __newFunctionCallValueSource(functionName: string, functionParams: readonly AnyValueSource[], typeClass: DataTypeClass, optionalType: OptionalType): any {
    return newValueSource(typeClass, new FunctionCallNode(optionalType, functionName, functionParams))
}

/** A virtual column made with a fragment: its builder runs the first time the column is written, so it can use the
 * columns declared after it in the table */
class ValueSourceFromBuilderNode extends ValueSourceNode {
    readonly builder: (fragmentBuilder: FragmentQueryBuilder) => AnyValueSource
    readonly fragmentBuilder: FragmentQueryBuilder
    builderOutput: AnyValueSource | undefined = undefined

    constructor(optionalType: OptionalType, builder: (fragmentBuilder: FragmentQueryBuilder) => AnyValueSource, fragmentBuilder: FragmentQueryBuilder) {
        super(optionalType)
        this.builder = builder
        this.fragmentBuilder = fragmentBuilder
    }
    /** What the builder of a virtual column gives, built the first time it is asked */
    private output(): AnyValueSource {
        if (!this.builderOutput) {
            this.builderOutput = this.builder(this.fragmentBuilder)
        }
        return this.builderOutput
    }
    private nodeOutput(): NodeValueSource {
        return __asNodeValueSource(this.output())
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        const builderOutput = this.output()
        if (!hasToSql(builderOutput)) {
            throw new TsSqlProcessingError({ reason: 'INVALID_SQL_FRAGMENT_RETURN_TYPE', typeName: __valueSourceTypeNameOf(this.valueSource) }, 'The result of value from fragment functions is no a valid sql element')
        }
        return builderOutput.__toSql(sqlBuilder, context, forceTypeCast)
    }
    override addWiths(discovery: Discovery, withs: Array<IWithView<any>>): void {
        this.nodeOutput().__addWiths(discovery, withs)
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        this.nodeOutput().__registerTableOrView(discovery, requiredTablesOrViews)
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        this.nodeOutput().__registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return this.nodeOutput().__getOldValues(discovery)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return this.nodeOutput().__getValuesForInsert(discovery)
    }
    override isAllowed(discovery: Discovery): boolean {
        return this.nodeOutput().__isAllowed(discovery)
    }
    override hasAggregation(discovery: Discovery): boolean {
        return this.nodeOutput().__hasAggregation(discovery)
    }
}

export function __newValueSourceFromBuilder(builder: (fragmentBuilder: FragmentQueryBuilder) => AnyValueSource, fragmentBuilder: FragmentQueryBuilder, typeClass: DataTypeClass, optionalType: OptionalType): NodeValueSource {
    return newValueSource(typeClass, new ValueSourceFromBuilderNode(optionalType, builder, fragmentBuilder))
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
