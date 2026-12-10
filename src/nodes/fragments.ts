import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, SqlBuilderForNodes, SqlBuilderForWalks } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import type { FragmentQueryBuilder } from './fragmentBuilders.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { AnyValueSource, OptionalType } from '../typeSystem/valueSource.js'
import { ValueSourceNode, type NodeValueSource, type ValueSourceOf, newValueSource, nodesOf, registerAggregateOfTheSelect } from './ValueSourceNode.js'
import { adaptedTypeClassOf } from './adaptedTypeClass.js'
import { conditionDataType, registeredDataType } from '../typeSystem/dataTypeRegistry.js'
import { valueSourceTypeNameOf } from '../typeSystem/sqlFamilyQuestions.js'
import {
    sqlPartOf,
    queryPartOf,
    isAllowedIn,
    containsIn,
    addWithsOfAll,
    registerTableOrViewOfAll,
    registerRequiredColumnOfAll,
    oldValuesOfAny,
    valuesForInsertOfAny,
    isAllowedInAll,
    containsInAny,
    type OperationName,
    type Search,
    type TablesOfTheWalk,
    type ColumnsOfTheWalk,
    type ReferencesToTheSelect,
} from './queryPart.js'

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
        if (this.isAggregate) {
            const overTheDerivedTable = sqlBuilder.aggregateOverTheDerivedTable(this, context)
            if (overTheDerivedTable !== undefined) {
                return overTheDerivedTable
            }
            return sqlBuilder.aggregateFragment(context, this.sql, this.sqlParams)
        }
        return sqlBuilder.fragment(context, this.sql, this.sqlParams)
    }
    // A fragment that is only one value (`${x}`, the shape of its template) writes the SQL of that value
    override operationName(): OperationName | undefined {
        const value = this.onlyValue()
        return value === undefined ? 'fragment' : value.operationName()
    }
    override dataTypeOfItsParameter(): DataTypeClass | undefined {
        return this.onlyValue()?.dataTypeOfItsParameter()
    }
    override writesAComparisonAsCondition(sqlBuilder: Pick<SqlBuilderForNodes, 'columnWritesAComparisonAsCondition'>): boolean {
        const value = this.onlyValue()
        return value !== undefined && value.writesAComparisonAsCondition(sqlBuilder)
    }
    override writesAComparison(sqlBuilder: Pick<SqlBuilderForNodes, 'columnWritesAComparisonAsCondition'>): boolean {
        return this.writesAComparisonAsCondition(sqlBuilder)
    }
    private onlyValue(): ValueSourceNode | undefined {
        const sql = this.sql
        return sql.length === 2 && sql[0] === '' && sql[1] === '' ? this.sqlParams[0] : undefined
    }
    override addWiths(sqlBuilder: SqlBuilderForWalks, withs: Array<AnyTableOrView>): void {
        addWithsOfAll(this.sqlParams, sqlBuilder, withs)
    }
    override registerTableOrView(sqlBuilder: SqlBuilderForWalks, requiredTablesOrViews: Set<AnyTableOrView>, tablesOfTheWalk: TablesOfTheWalk): void {
        registerTableOrViewOfAll(this.sqlParams, sqlBuilder, requiredTablesOrViews, tablesOfTheWalk)
    }
    override registerRequiredColumn(
        sqlBuilder: SqlBuilderForWalks,
        requiredColumns: Set<DBColumn>,
        onlyForTablesOrViews: Set<AnyTableOrView>,
        columnsOfTheWalk: ColumnsOfTheWalk,
    ): void {
        if (this.isAggregate && columnsOfTheWalk !== 'all') {
            registerAggregateOfTheSelect(this, sqlBuilder, onlyForTablesOrViews, columnsOfTheWalk)
            return // its columns are inside the aggregate
        }
        registerRequiredColumnOfAll(this.sqlParams, sqlBuilder, requiredColumns, onlyForTablesOrViews, columnsOfTheWalk)
    }
    override getOldValues(sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return oldValuesOfAny(this.sqlParams, sqlBuilder)
    }
    override getValuesForInsert(sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return valuesForInsertOfAny(this.sqlParams, sqlBuilder)
    }
    override isAllowed(sqlBuilder: SqlBuilderForWalks, referencesToTheSelect: ReferencesToTheSelect): boolean {
        return isAllowedInAll(this.sqlParams, sqlBuilder, referencesToTheSelect)
    }
    override contains(sqlBuilder: SqlBuilderForWalks, search: Search): boolean {
        // an aggregate fragment is an aggregate whatever its parameters are
        return this.isAggregate || containsInAny(this.sqlParams, sqlBuilder, search)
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
        return sqlBuilder.appendFunctionCall(context, this.functionName, this.functionParams)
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
    override addWiths(sqlBuilder: SqlBuilderForWalks, withs: Array<AnyTableOrView>): void {
        queryPartOf(this.output())?.addWiths(sqlBuilder, withs)
    }
    override registerTableOrView(sqlBuilder: SqlBuilderForWalks, requiredTablesOrViews: Set<AnyTableOrView>, tablesOfTheWalk: TablesOfTheWalk): void {
        queryPartOf(this.output())?.registerTableOrView(sqlBuilder, requiredTablesOrViews, tablesOfTheWalk)
    }
    override registerRequiredColumn(
        sqlBuilder: SqlBuilderForWalks,
        requiredColumns: Set<DBColumn>,
        onlyForTablesOrViews: Set<AnyTableOrView>,
        columnsOfTheWalk: ColumnsOfTheWalk,
    ): void {
        queryPartOf(this.output())?.registerRequiredColumn(sqlBuilder, requiredColumns, onlyForTablesOrViews, columnsOfTheWalk)
    }
    override getOldValues(sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return queryPartOf(this.output())?.getOldValues(sqlBuilder)
    }
    override getValuesForInsert(sqlBuilder: SqlBuilderForWalks): AnyTableOrView | undefined {
        return queryPartOf(this.output())?.getValuesForInsert(sqlBuilder)
    }
    override isAllowed(sqlBuilder: SqlBuilderForWalks, referencesToTheSelect: ReferencesToTheSelect): boolean {
        return isAllowedIn(this.output(), sqlBuilder, referencesToTheSelect)
    }
    override contains(sqlBuilder: SqlBuilderForWalks, search: Search): boolean {
        return containsIn(this.output(), sqlBuilder, search)
    }
    override operationName(): OperationName | undefined {
        return sqlPartOf(this.output())?.operationName()
    }
    override dataTypeOfItsParameter(): DataTypeClass | undefined {
        return sqlPartOf(this.output())?.dataTypeOfItsParameter()
    }
    override writesAComparison(sqlBuilder: Pick<SqlBuilderForNodes, 'columnWritesAComparisonAsCondition'>): boolean {
        return sqlPartOf(this.output())?.writesAComparison(sqlBuilder) === true
    }
    override writesAComparisonAsCondition(sqlBuilder: Pick<SqlBuilderForNodes, 'columnWritesAComparisonAsCondition'>): boolean {
        return this.writesAComparison(sqlBuilder)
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
    return typeClass === registeredDataType('boolean') ? conditionDataType() : typeClass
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
