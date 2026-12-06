import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { SqlBuildContext } from './SqlBuildContext.js'
import { AbstractSqlBuilder } from './AbstractSqlBuilder.js'
import type { database } from '../vocabulary/marks.js'

export class NoopDBSqlBuilder extends AbstractSqlBuilder {
    declare [database]: 'noopDB'

    protected override _appendParam(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return super._appendParam(value, context, typeClass, forceTypeCast) + ':' + typeClass.type
    }
}
