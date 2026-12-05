import type { SqlBuildContext } from '../sqlBuilders/SqlBuildContext.js'
import type { SqlBuilder, AggregateFunctions0, AggregateFunctions1, AggregateFunctions1or2 } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import type { DBColumn } from '../tables/Column.js'
import type { DataTypeClass } from '../typeAdapters/TypeAdapter.js'
import type { OptionalType } from '../typeSystem/valueSource.js'
import { valueSourceNode, type NodeValueSource, __newValueSource } from './NodeStrategy.js'
import { type HasOperation, type Discovery, __getOldValues, __getValuesForInsert, __hasAggregation, __isAllowed, __registerRequiredColumn, __registerTableOrView, __addWiths, type NodeStrategy } from './queryPart.js'

/** An aggregate function without a value: `count(*)` */
interface AggregateFunctions0ValueSource extends NodeValueSource, HasOperation {
    readonly __operation: keyof AggregateFunctions0
}

const aggregateFunctions0ValueSourceNode: NodeStrategy<AggregateFunctions0ValueSource> = {
    ...valueSourceNode,
    __hasAggregation() {
        return true
    },
    __toSql(vs: AggregateFunctions0ValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[vs.__operation](context)
    },
}

export function __newAggregateFunctions0ValueSource(operation: keyof AggregateFunctions0, typeClass: DataTypeClass, optionalType: OptionalType): AggregateFunctions0ValueSource {
    const vs = __newValueSource<AggregateFunctions0ValueSource>(typeClass, optionalType, aggregateFunctions0ValueSourceNode)

    vs.__operation = operation
    return vs
}

/** An aggregate function of a value: `count`, `sum`, `max`, ... */
interface AggregateFunctions1ValueSource extends NodeValueSource, HasOperation {
    readonly __operation: keyof AggregateFunctions1
    readonly __value: any
}

const aggregateFunctions1ValueSourceNode: NodeStrategy<AggregateFunctions1ValueSource> = {
    ...valueSourceNode,
    __hasAggregation() {
        return true
    },
    __toSql(vs: AggregateFunctions1ValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[vs.__operation](context, sqlBuilder._typedOperand(vs.__value, vs.__operation))
    },
    __addWiths(vs: AggregateFunctions1ValueSource, discovery: Discovery, withs: Array<IWithView<any>>): void {
        __addWiths(vs.__value, discovery, withs)
    },
    __registerTableOrView(vs: AggregateFunctions1ValueSource, discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        __registerTableOrView(vs.__value, discovery, requiredTablesOrViews)
    },
    __registerRequiredColumn(vs: AggregateFunctions1ValueSource, discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (discovery.outsideAggregates) {
            return // its columns are inside the aggregate
        }
        __registerRequiredColumn(vs.__value, discovery, requiredColumns, onlyForTablesOrViews)
    },
    __getOldValues(vs: AggregateFunctions1ValueSource, discovery: Discovery): AnyTableOrView | undefined {
        return __getOldValues(vs.__value, discovery)
    },
    __getValuesForInsert(vs: AggregateFunctions1ValueSource, discovery: Discovery): AnyTableOrView | undefined {
        return __getValuesForInsert(vs.__value, discovery)
    },
    __isAllowed(vs: AggregateFunctions1ValueSource, discovery: Discovery): boolean {
        return __isAllowed(vs.__value, discovery)
    },
}

export function __newAggregateFunctions1ValueSource(operation: keyof AggregateFunctions1, value: any, typeClass: DataTypeClass, optionalType: OptionalType): AggregateFunctions1ValueSource {
    const vs = __newValueSource<AggregateFunctions1ValueSource>(typeClass, optionalType, aggregateFunctions1ValueSourceNode)

    vs.__operation = operation
    vs.__value = value
    return vs
}

/** `stringConcat`, with its optional separator */
interface AggregateFunctions1or2ValueSource extends NodeValueSource, HasOperation {
    readonly __operation: keyof AggregateFunctions1or2
    readonly __value: any
    readonly __separator: string | undefined
}

const aggregateFunctions1or2ValueSourceNode: NodeStrategy<AggregateFunctions1or2ValueSource> = {
    ...valueSourceNode,
    __hasAggregation() {
        return true
    },
    __toSql(vs: AggregateFunctions1or2ValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[vs.__operation](context, vs.__separator, vs.__value)
    },
    __addWiths(vs: AggregateFunctions1or2ValueSource, discovery: Discovery, withs: Array<IWithView<any>>): void {
        __addWiths(vs.__value, discovery, withs)
    },
    __registerTableOrView(vs: AggregateFunctions1or2ValueSource, discovery: Discovery, requiredTablesOrViews: Set<AnyTableOrView>): void {
        __registerTableOrView(vs.__value, discovery, requiredTablesOrViews)
    },
    __registerRequiredColumn(vs: AggregateFunctions1or2ValueSource, discovery: Discovery, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        if (discovery.outsideAggregates) {
            return // its columns are inside the aggregate
        }
        __registerRequiredColumn(vs.__value, discovery, requiredColumns, onlyForTablesOrViews)
    },
    __getOldValues(vs: AggregateFunctions1or2ValueSource, discovery: Discovery): AnyTableOrView | undefined {
        return __getOldValues(vs.__value, discovery)
    },
    __getValuesForInsert(vs: AggregateFunctions1or2ValueSource, discovery: Discovery): AnyTableOrView | undefined {
        return __getValuesForInsert(vs.__value, discovery)
    },
    __isAllowed(vs: AggregateFunctions1or2ValueSource, discovery: Discovery): boolean {
        return __isAllowed(vs.__value, discovery)
    },
}

export function __newAggregateFunctions1or2ValueSource(operation: keyof AggregateFunctions1or2, separator: string | undefined, value: any, typeClass: DataTypeClass, optionalType: OptionalType): AggregateFunctions1or2ValueSource {
    const vs = __newValueSource<AggregateFunctions1or2ValueSource>(typeClass, optionalType, aggregateFunctions1or2ValueSourceNode)

    vs.__operation = operation
    vs.__separator = separator
    vs.__value = value
    return vs
}
