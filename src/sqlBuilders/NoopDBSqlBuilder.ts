import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { SqlBuildContext } from './SqlBuildContext.js'
import { AbstractSqlBuilder } from './AbstractSqlBuilder.js'

export class NoopDBSqlBuilder extends AbstractSqlBuilder {
    declare noopDB: true

    protected override _appendParam(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return super._appendParam(value, context, typeClass, forceTypeCast) + ':' + typeClass.type
    }
}
