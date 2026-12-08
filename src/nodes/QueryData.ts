import type { QueryColumns, SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import { SqlPart } from './queryPart.js'
import type { QueryContext } from '../queryRunners/QueryContext.js'

/**
 * The data of a query: what a statement keeps, which its SQL builder reads. The query the user holds is a facade over
 * it (see queryBuilders/README.md, "A query is immutable"). This module imports nothing at run time but the protocol:
 * the layer of the nodes asks whether a value is a select (inlineSelect.ts), and the execution and the reading of the
 * rows, which need the data types, are functions of queryBuilders/AbstractQueryBuilder.ts
 */
/** The parameters of a query whose SQL isn't written yet: shared, and nothing is added to it */
export const noParamsWritten: unknown[] = []

export abstract class QueryData extends SqlPart {
    sqlBuilder: SqlBuilder
    columns: QueryColumns | undefined
    projectOptionalValuesAsNullable: boolean | undefined
    query: string
    /**
     * The parameters of its SQL: created when the SQL is written, the only time the SQL builder adds parameters to it;
     * until then `noParamsWritten`
     */
    params: unknown[]
    /**
     * The context of the query its SQL was written with: what the construction of the SQL wrote of its parameters, for
     * each execution (created with the params)
     */
    queryContext: QueryContext | undefined
    withsGenerated: boolean

    constructor(sqlBuilder: SqlBuilder) {
        super()
        this.sqlBuilder = sqlBuilder
        this.columns = undefined
        this.projectOptionalValuesAsNullable = undefined
        this.query = ''
        this.params = noParamsWritten
        this.queryContext = undefined
        this.withsGenerated = false
    }

    /** A copy to be changed by a method of the query: see queryBuilders/README.md, "A query is immutable" */
    abstract derive(): this
}

/**
 * The base of the data of a select and of a compound select: a select is recognised by this class (`selectDataOf` of
 * inlineSelect.ts), in this layer, which can't import the classes of the query builders
 */
export abstract class SelectQueryData extends QueryData {}
