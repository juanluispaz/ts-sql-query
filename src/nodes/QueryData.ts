import type { QueryColumns, SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import { QueryPart } from './queryPart.js'

/**
 * The data of a query: what a statement keeps, which its SQL builder reads. The query the user holds is a facade over
 * it (see queryBuilders/README.md, "A query is immutable"). This module imports nothing at run time but the protocol:
 * the layer of the nodes asks whether a value is a select (inlineSelect.ts), and the execution and the reading of the
 * rows, which need the data types, are functions of queryBuilders/AbstractQueryBuilder.ts
 */
export abstract class QueryData extends QueryPart {
    sqlBuilder: SqlBuilder
    columns: QueryColumns | undefined
    projectOptionalValuesAsNullable: boolean | undefined
    query: string
    /** Created when the SQL is written, the only time the SQL builder adds parameters to it */
    params: any[] | undefined
    withsGenerated: boolean

    constructor(sqlBuilder: SqlBuilder) {
        super()
        this.sqlBuilder = sqlBuilder
        this.columns = undefined
        this.projectOptionalValuesAsNullable = undefined
        this.query = ''
        this.params = undefined
        this.withsGenerated = false
    }

    /** A copy to be changed by a method of the query: see queryBuilders/README.md, "A query is immutable" */
    abstract derive(): this

    abstract toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string

    toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this.toSql(sqlBuilder, context, forceTypeCast)
    }
}

/**
 * The base of the data of a select and of a compound select: a select is recognised by this class (`selectDataOf` of
 * inlineSelect.ts), in this layer, which can't import the classes of the query builders
 */
export abstract class SelectQueryData extends QueryData {
}
