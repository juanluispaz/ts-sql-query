import type { WithViewLike } from './TableOrViewLike.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { AliasedTableOrView, AsAliasedForUseInLeftJoin, AsForUseInLeftJoin } from './tableOrViewTypes.js'
import type { SelectData, SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import type { QueryPart } from '../nodes/queryPart.js'
import { createColumnsFrom } from './columnsFrom.js'
import type { source, sourceKind } from '../vocabulary/marks.js'
import { aliasedCopy, leftJoinCopy, leftJoinCopyWithoutAlias } from './tableOrViewMembers.js'
import { TableOrViewRoot } from './TableOrViewRoot.js'
import { WithSelectImpl } from './TableOrViewImpl.js'
import { impl } from '../nodes/impl.js'

/** A `with` of a select (`forUseInQueryAs`): a TableOrViewRoot with the select it writes */
export class WithViewImpl extends TableOrViewRoot implements WithViewLike<NSource> {
    /** For TypeScript only */
    declare [source]: NSource
    declare [sourceKind]: 'with'
    declare readonly [impl]: WithSelectImpl

    constructor(sqlBuilder: SqlBuilder, name: string, selectData: SelectData & QueryPart) {
        super(new WithSelectImpl(sqlBuilder, name, selectData))
        createColumnsFrom(sqlBuilder.discovery, selectData.columns, this, this, true)
    }

    /**
     * A copy of the with, without an alias yet, for `aliasedCopy` and `leftJoinCopy`, which give it the alias and the
     * customization; the query writes the with of the original
     */
    private static copyOf(withView: WithViewImpl): WithViewImpl {
        const original = withView[impl]
        const copy = new WithViewImpl(original.sqlBuilder, original.name, original.selectData)
        const copyImpl = copy[impl]
        copyImpl.generatedName = original.generatedName
        copyImpl.originalWith = original
        return copy
    }

    as<ALIAS extends string>(as: ALIAS): AliasedTableOrView<this, ALIAS> {
        return aliasedCopy(this, WithViewImpl.copyOf(this), as)
    }
    forUseInLeftJoin(): AsForUseInLeftJoin<this> {
        return leftJoinCopyWithoutAlias(this.forUseInLeftJoinAs(''))
    }
    forUseInLeftJoinAs<ALIAS extends string>(as: ALIAS): AsAliasedForUseInLeftJoin<this, ALIAS> {
        return leftJoinCopy(this, WithViewImpl.copyOf(this), as)
    }
}
