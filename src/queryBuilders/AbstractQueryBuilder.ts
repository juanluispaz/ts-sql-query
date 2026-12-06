import type { QueryColumns, SqlBuilder, FlatQueryColumns } from '../sqlBuilders/SqlBuilder.js'
import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import { flattenQueryColumns } from '../tables/queryColumns.js'
import type { DBColumn } from '../tables/Column.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import { paramsForExecution, QueryParamContextImpl, queryContextOf } from '../queryRunners/QueryContextImpl.js'
import type { QueryResultColumn } from '../queryRunners/QueryRunner.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import { __classOf, __unadaptedClassOf, __sqlDataTypeOf } from '../nodes/adaptedTypeClass.js'
import { __asNodeValueSource } from '../nodes/NodeStrategy.js'
import { type Discovery, SqlPart } from '../nodes/queryPart.js'
import type { QueryData } from '../nodes/QueryData.js'
import { impl } from '../nodes/impl.js'

// See README.md, "`derive` and the copy constructors"
export interface QueryCopyConstructor<T> {
    new (source: T): T
    prototype: T
}

/**
 * The query the user holds: its public methods over its data, kept under `[impl]` (see README.md, "A query is
 * immutable"). It answers the protocol of the parts of a query through its data
 */
export abstract class AbstractQueryBuilder<DATA extends QueryData = QueryData> extends SqlPart {
    declare readonly [impl]: DATA

    /** A query of this class over the data given, for a method shared by several classes of query */
    protected abstract facadeOf(data: DATA): this

    projectingOptionalValuesAsNullable(): any {
        const result = this[impl].derive()
        result.projectOptionalValuesAsNullable = true
        return this.facadeOf(result)
    }

    __toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this[impl].toSql(sqlBuilder, context, forceTypeCast)
    }
    override __toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this[impl].toSqlForCondition(sqlBuilder, context, forceTypeCast)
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
}

/**
 * The constructor of the queries of a class, over their data: a query is created only with it, and gets the prototype
 * of its class without running the constructors of the classes it extends, which have nothing to do (see README.md,
 * "A query is immutable")
 */
export function facadeConstructorOf<DATA extends QueryData, QUERY extends AbstractQueryBuilder<DATA>>(queryClass: { prototype: QUERY }): new (data: DATA) => QUERY {
    const constructor = function QueryOf(this: { [impl]: DATA }, data: DATA) {
        this[impl] = data
    } as unknown as new (data: DATA) => QUERY
    constructor.prototype = queryClass.prototype
    return constructor
}

/**
 * The columns of the result of a query that projects these columns, in the order the SQL builder writes them (the same
 * flattening), each under the key the query builder reads it from the row; none when there are no columns.
 */
export function __resultColumnsOf(columns: QueryColumns | undefined, sqlBuilder: SqlBuilder): QueryResultColumn[] {
    const result: QueryResultColumn[] = []
    if (!columns) {
        return result
    }
    const flat: FlatQueryColumns = {}
    flattenQueryColumns(columns, flat, '')
    const types = new QueryParamContextImpl()
    for (const path in flat) {
        const valueSource = flat[path]!
        result.push(resultColumnOf(sqlBuilder._resultColumnKey(path), path, valueSource, sqlBuilder, types))
    }
    return result
}

/**
 * The only column of the result of a query that returns a single value without an alias (a function, the id of an
 * inserted row). Its value is converted (transformProjection) when the SQL builder that writes it is given: the value
 * of a function, not the id of an inserted row.
 */
export function __unnamedResultColumn(valueSource: AnyValueSource, projectedBy?: SqlBuilder): QueryResultColumn[] {
    return [resultColumnOf('', '', valueSource, projectedBy, new QueryParamContextImpl())]
}

/**
 * A column of the result of the query: its original type, and the one the transformProjection of the value requests,
 * when the SQL builder that writes it is given (resolved in `types`)
 */
function resultColumnOf(name: string, path: string, valueSource: AnyValueSource, projectedBy: SqlBuilder | undefined, types: QueryParamContextImpl): QueryResultColumn {
    const nodeValueSource = __asNodeValueSource(valueSource)
    types.setOriginalType(__unadaptedClassOf(__classOf(nodeValueSource)))
    if (projectedBy) {
        projectedBy._resolveRequestedTypeOfProjection(valueSource, 'resultColumn', types)
    }
    const originalSqlDataType = __sqlDataTypeOf(__classOf(nodeValueSource))
    const requestedSqlDataType = projectedBy ? types.requestedSqlDataType : originalSqlDataType
    if (originalSqlDataType === undefined && requestedSqlDataType === undefined) {
        return { name, path, originalType: types.originalType!, requestedType: types.requestedType! }
    }
    return { name, path, originalType: types.originalType!, requestedType: types.requestedType!, originalSqlDataType, requestedSqlDataType }
}

/**
 * The params of one execution of the query: a copy of its params with the context of the query, where the query runner
 * reads where it was executed, the name and metadata the user gave it, the columns of its result, and the
 * configuration of the connection. The query is executed with these params.
 */
export function __setQueryMetadata<PARAMS extends any[]>(source: Error, params: PARAMS, sqlBuilder: SqlBuilder, resultColumns: readonly QueryResultColumn[], queryMetadata?: {queryExecutionName?: string,  queryExecutionMetadata?: any} | undefined, isSelectPageCountQuery?: boolean): PARAMS {
    sqlBuilder._checkConnectionConfiguration()
    const executionParams = paramsForExecution(params) as PARAMS
    const queryContext = queryContextOf(executionParams)
    queryContext.executionSource = source
    queryContext.resultColumns = resultColumns
    queryContext.connectionConfiguration = sqlBuilder._connectionConfiguration
    queryContext.executionName = queryMetadata?.queryExecutionName
    queryContext.executionMetadata = queryMetadata?.queryExecutionMetadata
    queryContext.isSelectPageCount = !!isSelectPageCountQuery
    return executionParams
}
