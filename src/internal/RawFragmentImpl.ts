import type { SqlBuildContext } from './SqlBuildContext.js'
import type { SqlBuilder, ToSql } from '../sqlBuilders/SqlBuilder.js'
import type { DBColumn } from '../utils/Column.js'
import type { AnyTableOrView, IQueryDataDiscovery, HasIsValue, IWithView } from '../utils/ITableOrView.js'
import { __addWiths, __getOldValues, __getValuesForInsert, __hasAggregation, __isAllowed, __registerRequiredColumn, __registerTableOrView } from '../utils/queryDataDiscovery.js'
import type { RawFragment } from '../utils/RawFragment.js'
import { source, type } from '../utils/symbols.js'
import type { AnyValueSource, IExecutableDeleteQuery, IExecutableInsertQuery, IExecutableSelectQuery, IExecutableUpdateQuery } from '../typeSystem/valueSource.js'

export class RawFragmentImpl implements RawFragment<any>, IQueryDataDiscovery, ToSql {
    declare [type]: "rawFragment"
    declare [source]: any

    private __template: TemplateStringsArray
    __params: Array<AnyValueSource | IExecutableSelectQuery<any, any, any> | IExecutableInsertQuery<any, any> | IExecutableUpdateQuery<any, any> | IExecutableDeleteQuery<any, any>>

    constructor(template: TemplateStringsArray, params: Array<AnyValueSource | IExecutableSelectQuery<any, any, any> | IExecutableInsertQuery<any, any> | IExecutableUpdateQuery<any, any> | IExecutableDeleteQuery<any, any>>) {
        this.__template = template
        this.__params = params
    }
    __toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._rawFragment(context, this.__template, this.__params)
    }
    __toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this.__toSql(sqlBuilder, context, forceTypeCast)
    }

    __addWiths(sqlBuilder: HasIsValue, withs: Array<IWithView<any>>): void {
        const params = this.__params
        for (let i = 0, length = params.length; i < length; i++) {
            __addWiths(params[i], sqlBuilder, withs)
        }
    }
    __registerTableOrView(sqlBuilder: HasIsValue, requiredTablesOrViews: Set<AnyTableOrView>): void {
        const params = this.__params
        for (let i = 0, length = params.length; i < length; i++) {
            __registerTableOrView(params[i], sqlBuilder, requiredTablesOrViews)
        }
    }
    __registerRequiredColumn(sqlBuilder: HasIsValue, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        const params = this.__params
        for (let i = 0, length = params.length; i < length; i++) {
            __registerRequiredColumn(params[i], sqlBuilder, requiredColumns, onlyForTablesOrViews)
        }
    }
    __getOldValues(sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        const params = this.__params
        for (let i = 0, length = params.length; i < length; i++) {
            const result = __getOldValues(params[i], sqlBuilder)
            if (result) {
                return result
            }
        }
        return undefined
    }
    __getValuesForInsert(sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        const params = this.__params
        for (let i = 0, length = params.length; i < length; i++) {
            const result = __getValuesForInsert(params[i], sqlBuilder)
            if (result) {
                return result
            }
        }
        return undefined
    }
    __isAllowed(sqlBuilder: HasIsValue): boolean {
        const params = this.__params
        for (let i = 0, length = params.length; i < length; i++) {
            const result = __isAllowed(params[i], sqlBuilder)
            if (!result) {
                return false
            }
        }
        return true
    }
    __hasAggregation(sqlBuilder: HasIsValue): boolean {
        const params = this.__params
        for (let i = 0, length = params.length; i < length; i++) {
            if (__hasAggregation(params[i], sqlBuilder)) {
                return true
            }
        }
        return false
    }
}
