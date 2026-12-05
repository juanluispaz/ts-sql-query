import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import type { DBColumn } from '../tables/Column.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import type { RawFragment } from './RawFragment.js'
import { source, type } from '../vocabulary/symbols.js'
import type { AnyValueSource, IExecutableDeleteQuery, IExecutableInsertQuery, IExecutableSelectQuery, IExecutableUpdateQuery } from '../typeSystem/valueSource.js'
import { type Discovery, SqlPart, __addWiths, __getOldValues, __getValuesForInsert, __hasAggregation, __isAllowed, __registerRequiredColumn, __registerTableOrView } from './queryPart.js'

export class RawFragmentImpl extends SqlPart implements RawFragment<any> {
    declare [type]: "rawFragment"
    declare [source]: any

    private __template: TemplateStringsArray
    __params: Array<AnyValueSource | IExecutableSelectQuery<any, any, any> | IExecutableInsertQuery<any, any> | IExecutableUpdateQuery<any, any> | IExecutableDeleteQuery<any, any>>

    constructor(template: TemplateStringsArray, params: Array<AnyValueSource | IExecutableSelectQuery<any, any, any> | IExecutableInsertQuery<any, any> | IExecutableUpdateQuery<any, any> | IExecutableDeleteQuery<any, any>>) {
        super()
        this.__template = template
        this.__params = params
    }
    __toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._rawFragment(context, this.__template, this.__params)
    }

    override __addWiths(discovery: Discovery, withs: Array<IWithView<any>>): void {
        const params = this.__params
        for (let i = 0, length = params.length; i < length; i++) {
            __addWiths(params[i], discovery, withs)
        }
    }
    override __registerTableOrView(discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        const params = this.__params
        for (let i = 0, length = params.length; i < length; i++) {
            __registerTableOrView(params[i], discovery, requiredTablesOrViews)
        }
    }
    override __registerRequiredColumn(discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        const params = this.__params
        for (let i = 0, length = params.length; i < length; i++) {
            __registerRequiredColumn(params[i], discovery, requiredColumns, onlyForTablesOrViews)
        }
    }
    override __getOldValues(discovery: Discovery): AnyTableOrView | undefined {
        const params = this.__params
        for (let i = 0, length = params.length; i < length; i++) {
            const result = __getOldValues(params[i], discovery)
            if (result) {
                return result
            }
        }
        return undefined
    }
    override __getValuesForInsert(discovery: Discovery): AnyTableOrView | undefined {
        const params = this.__params
        for (let i = 0, length = params.length; i < length; i++) {
            const result = __getValuesForInsert(params[i], discovery)
            if (result) {
                return result
            }
        }
        return undefined
    }
    override __isAllowed(discovery: Discovery): boolean {
        const params = this.__params
        for (let i = 0, length = params.length; i < length; i++) {
            const result = __isAllowed(params[i], discovery)
            if (!result) {
                return false
            }
        }
        return true
    }
    override __hasAggregation(discovery: Discovery): boolean {
        const params = this.__params
        for (let i = 0, length = params.length; i < length; i++) {
            if (__hasAggregation(params[i], discovery)) {
                return true
            }
        }
        return false
    }
}
