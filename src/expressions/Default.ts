import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import { type } from '../vocabulary/symbols.js'
import { SqlPart } from '../nodes/queryPart.js'

export interface Default {
    [type]: 'default'
}

export class DefaultImpl extends SqlPart implements Default {
    declare [type]: 'default'
    __toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._default(context)
    }
}

