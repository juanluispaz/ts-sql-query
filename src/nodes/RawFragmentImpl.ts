import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import type { DBColumn } from '../tables/Column.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import type { RawFragment } from './RawFragment.js'
import { source, type } from '../vocabulary/symbols.js'
import type { AnyValueSource, IExecutableDeleteQuery, IExecutableInsertQuery, IExecutableSelectQuery, IExecutableUpdateQuery } from '../typeSystem/valueSource.js'
import { impl } from './impl.js'
import { type Discovery, QueryPart, SqlPart, __addWiths, __getOldValues, __getValuesForInsert, __hasAggregation, __isAllowed, __registerRequiredColumn, __registerTableOrView } from './queryPart.js'

export type RawFragmentParam = AnyValueSource | IExecutableSelectQuery<any, any, any> | IExecutableInsertQuery<any, any> | IExecutableUpdateQuery<any, any> | IExecutableDeleteQuery<any, any>

/** The `[impl]` of a raw fragment: its template and its parameters, which the SQL builder writes */
export class RawFragmentPart extends QueryPart {
    readonly template: TemplateStringsArray
    readonly params: Array<RawFragmentParam>

    constructor(template: TemplateStringsArray, params: Array<RawFragmentParam>) {
        super()
        this.template = template
        this.params = params
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._rawFragment(context, this.template, this.params)
    }

    override addWiths(discovery: Discovery, withs: Array<IWithView<any>>): void {
        const params = this.params
        for (let i = 0, length = params.length; i < length; i++) {
            __addWiths(params[i], discovery, withs)
        }
    }
    override registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        const params = this.params
        for (let i = 0, length = params.length; i < length; i++) {
            __registerTableOrView(params[i], discovery, requiredTablesOrViews)
        }
    }
    override registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        const params = this.params
        for (let i = 0, length = params.length; i < length; i++) {
            __registerRequiredColumn(params[i], discovery, requiredColumns, onlyForTablesOrViews)
        }
    }
    override getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        const params = this.params
        for (let i = 0, length = params.length; i < length; i++) {
            const result = __getOldValues(params[i], discovery)
            if (result) {
                return result
            }
        }
        return undefined
    }
    override getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        const params = this.params
        for (let i = 0, length = params.length; i < length; i++) {
            const result = __getValuesForInsert(params[i], discovery)
            if (result) {
                return result
            }
        }
        return undefined
    }
    override isAllowed(discovery: Discovery): boolean {
        const params = this.params
        for (let i = 0, length = params.length; i < length; i++) {
            if (!__isAllowed(params[i], discovery)) {
                return false
            }
        }
        return true
    }
    override hasAggregation(discovery: Discovery): boolean {
        const params = this.params
        for (let i = 0, length = params.length; i < length; i++) {
            if (__hasAggregation(params[i], discovery)) {
                return true
            }
        }
        return false
    }
}

/** The raw fragment the user holds (`connection.rawFragment`), its state under `[impl]` */
export class RawFragmentImpl extends SqlPart implements RawFragment<any> {
    declare [type]: "rawFragment"
    declare [source]: any
    declare readonly [impl]: RawFragmentPart

    constructor(template: TemplateStringsArray, params: Array<RawFragmentParam>) {
        super()
        this[impl] = new RawFragmentPart(template, params)
    }
    __toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this[impl].toSql(sqlBuilder, context, forceTypeCast)
    }
}
