import type { HasIsValue, IWithView } from '../utils/ITableOrView.js'
import type { AliasedTableOrView, AsAliasedForUseInLeftJoin, AsForUseInLeftJoin } from '../utils/tableOrViewUtils.js'
import type { SelectData, SqlBuilder, WithSelectData } from '../sqlBuilders/SqlBuilder.js'
import { createColumnsFrom } from '../typeSystem/valueSourceFactory.js'
import type { source, type } from '../utils/symbols.js'
import { __setColumnsForLeftJoin } from '../utils/leftJoinUtils.js'
import { TableOrViewRoot, __asTableOrViewRoot } from './TableOrViewRoot.js'
import { __inCreation } from '../utils/inCreation.js'

/** A `with` of a select (`forUseInQueryAs`): a TableOrViewRoot with the select it writes */
export class WithViewImpl extends TableOrViewRoot implements IWithView<any>, WithSelectData {
    /** For TypeScript only: its source and its kind */
    declare [source]: any
    declare [type]: 'with'

    readonly __sqlBuilder: SqlBuilder
    readonly __selectData: SelectData
    /** The `with` a copy (`as`, `forUseInLeftJoinAs`) was made from: the one the query writes */
    private declare __originalWith?: WithViewImpl | undefined
    /** The view of a recursive select used inside its own recursive member: it writes no `with` of its own */
    declare readonly __ignoreWith?: boolean | undefined
    declare readonly __recursive?: boolean | undefined

    constructor(sqlBuilder: SqlBuilder, name: string, selectData: SelectData) {
        super(name)
        this.__sqlBuilder = sqlBuilder
        this.__selectData = selectData
        if (selectData.__subSelectUsing) {
            __inCreation(this).__hasExternalDependencies = selectData.__subSelectUsing.length > 0
        }

        const columns = selectData.__columns
        createColumnsFrom(sqlBuilder, columns, this as any, this, true)
    }

    /** A copy of a with view under another alias; the query writes the with of the original */
    private static __copyOf(withView: WithViewImpl, as: string) {
        const copy = new WithViewImpl(withView.__sqlBuilder, withView.__name, withView.__selectData)
        const result = __inCreation(copy)
        if (withView.__generatedName !== undefined) {
            result.__generatedName = withView.__generatedName
        }
        result.__as = as
        copy.__originalWith = withView
        return result
    }

    as<ALIAS extends string>(as: ALIAS): AliasedTableOrView<this, ALIAS> {
        return WithViewImpl.__copyOf(this, as) as any
    }
    forUseInLeftJoin(): AsForUseInLeftJoin<this> {
        return this.forUseInLeftJoinAs('') as any
    }
    forUseInLeftJoinAs<ALIAS extends string>(as: ALIAS): AsAliasedForUseInLeftJoin<this, ALIAS> {
        const result = WithViewImpl.__copyOf(this, as)
        result.__forUseInLeftJoin = true
        __setColumnsForLeftJoin(result as any)
        return result as any
    }
    override __addWiths(sqlBuilder: HasIsValue, withs: Array<IWithView<any>>): void {
        if (this.__ignoreWith) {
            return
        }

        if (this.__originalWith) {
            this.__originalWith.__addWiths(sqlBuilder, withs)
        } else if (!withs.includes(this as any)) {
            const withViews = this.__selectData.__withs
            for (let i = 0, length = withViews.length; i < length; i++) {
                const withView = withViews[i]!
                __asTableOrViewRoot(withView).__addWiths(sqlBuilder, withs)
            }
            withs.push(this as any)
        }
        super.__addWiths(sqlBuilder, withs)
    }
    override __isAllowed(sqlBuilder: HasIsValue): boolean {
        // The with writes its select, so a gate inside it applies to the with. SelectData doesn't declare this method:
        // the select of a with is a select query builder, except the with of the count of executeSelectPage, which
        // gets a copy of the data, without methods, and that nothing asks this.
        return (this.__selectData as unknown as { __isAllowed(sqlBuilder: HasIsValue): boolean }).__isAllowed(sqlBuilder)
    }
    override __hasAggregation(sqlBuilder: HasIsValue): boolean {
        // As __isAllowed: an aggregate inside the select of the with is one of the with.
        return (this.__selectData as unknown as { __hasAggregation(sqlBuilder: HasIsValue): boolean }).__hasAggregation(sqlBuilder)
    }
}
