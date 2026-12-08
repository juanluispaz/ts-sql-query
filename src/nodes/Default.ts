import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import type { sourceKind } from '../vocabulary/marks.js'
import { impl } from './impl.js'
import { LibraryObject, SqlPart } from './queryPart.js'

export interface Default {
    [sourceKind]: 'default'
}

/** The `[impl]` of `Default`: the keyword `default` of the database, one part shared by every `Default` */
export class DefaultPart extends SqlPart {
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder.defaultKeyword(context)
    }
}

const defaultPart = new DefaultPart()

/** `Default`, the value of a column in an insert or an update that the database fills: one object shared */
export class DefaultImpl extends LibraryObject implements Default {
    declare [sourceKind]: 'default'
    declare readonly [impl]: DefaultPart

    constructor() {
        super()
        this[impl] = defaultPart
    }
}

/** The `Default` every connection returns */
export const defaultObject: Default = new DefaultImpl()
