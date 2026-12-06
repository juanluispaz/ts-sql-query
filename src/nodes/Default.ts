import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import { type } from '../vocabulary/symbols.js'
import { impl } from './impl.js'
import { QueryPart, SqlPart } from './queryPart.js'

export interface Default {
    [type]: 'default'
}

/** The `[impl]` of `Default`: the keyword `default` of the database, one part shared by every `Default` */
export class DefaultPart extends QueryPart {
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._default(context)
    }
}

const defaultPart = new DefaultPart()

/** `Default`, the value of a column in an insert or an update that the database fills: one object shared */
export class DefaultImpl extends SqlPart implements Default {
    declare [type]: 'default'
    declare readonly [impl]: DefaultPart

    constructor() {
        super()
        this[impl] = defaultPart
    }
    __toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this[impl].toSql(sqlBuilder, context, forceTypeCast)
    }
}

/** The `Default` every connection returns */
export const defaultObject: Default = new DefaultImpl()
