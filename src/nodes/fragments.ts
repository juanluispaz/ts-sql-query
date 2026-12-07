import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlOperation } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, WithViewLike } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import type { FragmentQueryBuilder } from './fragmentBuilders.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { AnyValueSource, OptionalType } from '../typeSystem/valueSource.js'
import { ValueSourceNode, type NodeValueSource, type ValueSourceOf, newValueSource, nodesOf } from './ValueSourceNode.js'
import { adaptedTypeClassOf } from './adaptedTypeClass.js'
import { internalDataType, registeredDataType } from '../typeSystem/dataTypeRegistry.js'
import { valueSourceTypeNameOf } from '../typeSystem/sqlFamilyQuestions.js'
import { sqlPartOf, queryPartOf, isAllowedIn, hasAggregationIn, type Discovery } from './queryPart.js'

/** A fragment of SQL with the value sources it embeds; an aggregate fragment says it in `isAggregate` */
export class FragmentNode extends ValueSourceNode {
    readonly sql: TemplateStringsArray
    readonly sqlParams: ValueSourceNode[]

    constructor(optionalType: OptionalType, sql: TemplateStringsArray, sqlParams: readonly AnyValueSource[]) {
        super(optionalType)
        this.sql = sql
        this.sqlParams = nodesOf(sqlParams)
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._fragment(context, this.sql, this.sqlParams)
    }
    override operationName(): keyof SqlOperation {
        return '_fragment'
    }
    override addWiths(discovery: Discovery, withs: Array<WithViewLike<any>>): void {
        const sqlParams = this.sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = sqlParams[i]!
            value.addWiths(discovery, withs)
        }
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        const sqlParams = this.sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = sqlParams[i]!
            value.registerTableOrView(discovery, requiredTablesOrViews)
        }
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (this.isAggregate && discovery.outsideAggregates) {
            return // its columns are inside the aggregate
        }
        const sqlParams = this.sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = sqlParams[i]!
            value.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
        }
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        const sqlParams = this.sqlParams
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const value = sqlParams[i]!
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
            const value = sqlParams[i]!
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
            const value = sqlParams[i]!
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
            const value = sqlParams[i]!
            if (value.hasAggregation(discovery)) {
                return true
            }
        }
        return false
    }
}

export type FragmentValueSource = ValueSourceOf<FragmentNode>

function newFragmentValueSource(
    sql: TemplateStringsArray,
    sqlParams: AnyValueSource[],
    typeClass: DataTypeClass,
    optionalType: OptionalType,
    isAggregate?: boolean,
): FragmentValueSource {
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
    readonly functionParams: readonly ValueSourceNode[]

    constructor(optionalType: OptionalType, functionName: string, functionParams: readonly AnyValueSource[]) {
        super(optionalType)
        this.functionName = functionName
        this.functionParams = nodesOf(functionParams)
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._appendFunctionCall(context, this.functionName, this.functionParams)
    }
}

export function newFunctionCallValueSource(
    functionName: string,
    functionParams: readonly AnyValueSource[],
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): NodeValueSource {
    return newValueSource(typeClass, new FunctionCallNode(optionalType, functionName, functionParams))
}

/** A virtual column made with a fragment: its builder runs the first time the column is written, so it can use the
 * columns declared after it in the table */
class ValueSourceFromBuilderNode extends ValueSourceNode {
    readonly builder: (fragmentBuilder: FragmentQueryBuilder) => AnyValueSource
    readonly fragmentBuilder: FragmentQueryBuilder
    builderOutput: AnyValueSource | undefined

    constructor(optionalType: OptionalType, builder: (fragmentBuilder: FragmentQueryBuilder) => AnyValueSource, fragmentBuilder: FragmentQueryBuilder) {
        super(optionalType)
        this.builder = builder
        this.fragmentBuilder = fragmentBuilder
        this.builderOutput = undefined
    }
    /** What the builder of a virtual column gives, built the first time it is asked */
    private output(): AnyValueSource {
        if (!this.builderOutput) {
            this.builderOutput = this.builder(this.fragmentBuilder)
        }
        return this.builderOutput
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        const part = sqlPartOf(this.output())
        if (!part) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_SQL_FRAGMENT_RETURN_TYPE', typeName: valueSourceTypeNameOf(this.valueSource) },
                'The result of value from fragment functions is no a valid sql element',
            )
        }
        return part.toSql(sqlBuilder, context, forceTypeCast)
    }
    override addWiths(discovery: Discovery, withs: Array<WithViewLike<any>>): void {
        queryPartOf(this.output())?.addWiths(discovery, withs)
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        queryPartOf(this.output())?.registerTableOrView(discovery, requiredTablesOrViews)
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        queryPartOf(this.output())?.registerRequiredColumn(discovery, requiredColumns, onlyForTablesOrViews)
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        return queryPartOf(this.output())?.getOldValues(discovery)
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        return queryPartOf(this.output())?.getValuesForInsert(discovery)
    }
    override isAllowed(discovery: Discovery): boolean {
        return isAllowedIn(this.output(), discovery)
    }
    override hasAggregation(discovery: Discovery): boolean {
        return hasAggregationIn(this.output(), discovery)
    }
}

function newValueSourceFromBuilder(
    builder: (fragmentBuilder: FragmentQueryBuilder) => AnyValueSource,
    fragmentBuilder: FragmentQueryBuilder,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
): NodeValueSource {
    return newValueSource(typeClass, new ValueSourceFromBuilderNode(optionalType, builder, fragmentBuilder))
}

/** The SQL of a fragment of a boolean, and of a virtual column made with one, is a condition */
function conditionIfBoolean(typeClass: DataTypeClass): DataTypeClass {
    return typeClass === registeredDataType('boolean') ? internalDataType('condition') : typeClass
}

/** A fragment of SQL with the class of its data type carrying its type adapter */
export function createFragment(
    sql: TemplateStringsArray,
    sqlParams: AnyValueSource[],
    typeClass: DataTypeClass,
    optionalType: OptionalType,
    typeAdapter: TypeAdapter | undefined,
    isAggregate: boolean | undefined,
): NodeValueSource {
    return newFragmentValueSource(sql, sqlParams, adaptedTypeClassOf(conditionIfBoolean(typeClass), typeAdapter), optionalType, isAggregate)
}

/** A virtual column made with a fragment: its builder runs the first time the column is written, so it can use the columns declared after it */
export function createValueSourceFromBuilder(
    builder: (fragmentBuilder: FragmentQueryBuilder) => AnyValueSource,
    fragmentBuilder: FragmentQueryBuilder,
    typeClass: DataTypeClass,
    optionalType: OptionalType,
    typeAdapter: TypeAdapter | undefined,
): NodeValueSource {
    return newValueSourceFromBuilder(builder, fragmentBuilder, adaptedTypeClassOf(conditionIfBoolean(typeClass), typeAdapter), optionalType)
}
