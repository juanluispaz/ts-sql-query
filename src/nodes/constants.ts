import type { SqlBuildContext } from '../internal/SqlBuildContext.js'
import type { SqlBuilder, SqlOperationStatic0, SqlOperationStatic1, HasOperation, SqlSequenceOperation } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, HasIsValue, IWithView } from '../utils/ITableOrView.js'
import { __getOldValues, __getValuesForInsert, __hasAggregation, __isAllowed, __registerRequiredColumn, __registerTableOrView } from '../utils/queryDataDiscovery.js'
import { __addWiths } from '../utils/queryDataDiscovery.js'
import type { DBColumn } from '../utils/Column.js'
import type { DataTypeClass } from '../TypeAdapter.js'
import type { AnyValueSource, OptionalType } from '../typeSystem/valueSource.js'
import { type NodeStrategy, valueSourceNode, type NodeValueSource, type InCreation } from './NodeStrategy.js'
import { type ValueSourceConstructor } from './dataTypeClassOf.js'
import { __classOf } from './adaptedTypeClass.js'

// The nodes of a value source without a receiver: a constant, a function or a value of the database without one, a
// sequence, and the null of a data type.

/** A function or a constant of the database without operands (`currentDate`, ...) */
export interface SqlOperationStatic0ValueSource extends NodeValueSource, HasOperation {
    readonly __operation: keyof SqlOperationStatic0
}

export const sqlOperationStatic0ValueSourceNode: NodeStrategy<SqlOperationStatic0ValueSource> = {
    ...valueSourceNode,
    __toSql(vs: SqlOperationStatic0ValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[vs.__operation](context)
    },
}

export function __newSqlOperationStatic0ValueSource(operation: keyof SqlOperationStatic0, typeClass: DataTypeClass, optionalType: OptionalType): SqlOperationStatic0ValueSource {
    const vs = new (typeClass as unknown as ValueSourceConstructor)(optionalType) as InCreation<SqlOperationStatic0ValueSource>
    vs.__node = sqlOperationStatic0ValueSourceNode

    vs.__operation = operation
    return vs
}

/** `true` or `false`: a value, and a condition where a condition goes */
export interface SqlOperationStaticBooleanValueSource extends NodeValueSource, HasOperation {
    readonly __operation: keyof SqlOperationStatic0
}

export const sqlOperationStaticBooleanValueSourceNode: NodeStrategy<SqlOperationStaticBooleanValueSource> = {
    ...valueSourceNode,
    __toSql(vs: SqlOperationStaticBooleanValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[vs.__operation](context)
    },
    __toSqlForCondition(vs: SqlOperationStaticBooleanValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        if (vs.__operation === '_true') {
            return sqlBuilder._trueForCondition(context)
        } else {
            return sqlBuilder._falseForCondition(context)
        }
    },
}

export function __newSqlOperationStaticBooleanValueSource(operation: '_true' | '_false', typeClass: DataTypeClass): SqlOperationStaticBooleanValueSource {
    const vs = new (typeClass as unknown as ValueSourceConstructor)('required') as InCreation<SqlOperationStaticBooleanValueSource>
    vs.__node = sqlOperationStaticBooleanValueSourceNode

    vs.__operation = operation
    return vs
}

/** A function of the database of one value, without a receiver */
export interface SqlOperationStatic1ValueSource extends NodeValueSource, HasOperation {
    readonly __operation: keyof SqlOperationStatic1
    readonly __value: any
}

export const sqlOperationStatic1ValueSourceNode: NodeStrategy<SqlOperationStatic1ValueSource> = {
    ...valueSourceNode,
    __toSql(vs: SqlOperationStatic1ValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        return sqlBuilder[vs.__operation](context, vs.__value, __classOf(vs), forceTypeCast)
    },
    __addWiths(vs: SqlOperationStatic1ValueSource, sqlBuilder: HasIsValue, withs: Array<IWithView<any>>): void {
        __addWiths(vs.__value, sqlBuilder, withs)
    },
    __registerTableOrView(vs: SqlOperationStatic1ValueSource, sqlBuilder: HasIsValue, requiredTablesOrViews: Set<AnyTableOrView>): void {
        __registerTableOrView(vs.__value, sqlBuilder, requiredTablesOrViews)
    },
    __registerRequiredColumn(vs: SqlOperationStatic1ValueSource, sqlBuilder: HasIsValue, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        __registerRequiredColumn(vs.__value, sqlBuilder, requiredColumns, onlyForTablesOrViews)
    },
    __getOldValues(vs: SqlOperationStatic1ValueSource, sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        return __getOldValues(vs.__value, sqlBuilder)
    },
    __getValuesForInsert(vs: SqlOperationStatic1ValueSource, sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        return __getValuesForInsert(vs.__value, sqlBuilder)
    },
    __isAllowed(vs: SqlOperationStatic1ValueSource, sqlBuilder: HasIsValue): boolean {
        return __isAllowed(vs.__value, sqlBuilder)
    },
    __hasAggregation(vs: SqlOperationStatic1ValueSource, sqlBuilder: HasIsValue): boolean {
        return __hasAggregation(vs.__value, sqlBuilder)
    },
}

export function __newSqlOperationStatic1ValueSource(operation: keyof SqlOperationStatic1, value: any, typeClass: DataTypeClass, optionalType: OptionalType): SqlOperationStatic1ValueSource {
    const vs = new (typeClass as unknown as ValueSourceConstructor)(optionalType) as InCreation<SqlOperationStatic1ValueSource>
    vs.__node = sqlOperationStatic1ValueSourceNode

    vs.__operation = operation
    vs.__value = value
    return vs
}

/** A value of JavaScript sent as a parameter: the only node that is a constant (`isConstValue`), and the only one that can ask for the type of its parameter (`__forceTypeCast`) */
export interface SqlOperationConstValueSource extends NodeValueSource, HasOperation {
    readonly __operation: keyof SqlOperationStatic1
    readonly __value: any
    // Set on a copy (see SqlBuilder._typedOperand) when the const is an operand nothing else gives a type to
    readonly __forceTypeCast?: boolean | undefined
}

export const sqlOperationConstValueSourceNode: NodeStrategy<SqlOperationConstValueSource> = {
    ...valueSourceNode,
    __toSql(vs: SqlOperationConstValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (vs.__forceTypeCast) {
            return sqlBuilder._typedConst(context, vs.__value, __classOf(vs))
        }
        return sqlBuilder._const(context, vs.__value, __classOf(vs), forceTypeCast)
    },
    __toSqlForCondition(vs: SqlOperationConstValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (vs.__forceTypeCast) {
            return sqlBuilder._typedConstForCondition(context, vs.__value, __classOf(vs))
        }
        return sqlBuilder._constForCondition(context, vs.__value, __classOf(vs), forceTypeCast)
    },
    isConstValue(_vs: SqlOperationConstValueSource): boolean {
        return true
    },
    getConstValue(vs: SqlOperationConstValueSource): any {
        return vs.__value
    },
    __addWiths(vs: SqlOperationConstValueSource, sqlBuilder: HasIsValue,withs: Array<IWithView<any>>): void {
        __addWiths(vs.__value, sqlBuilder, withs)
    },
    __registerTableOrView(vs: SqlOperationConstValueSource, sqlBuilder: HasIsValue, requiredTablesOrViews: Set<AnyTableOrView>): void {
        __registerTableOrView(vs.__value, sqlBuilder, requiredTablesOrViews)
    },
    __registerRequiredColumn(vs: SqlOperationConstValueSource, sqlBuilder: HasIsValue, requiredColumns: Set<DBColumn>, onlyForTablesOrViews: Set<AnyTableOrView>): void {
        __registerRequiredColumn(vs.__value, sqlBuilder, requiredColumns, onlyForTablesOrViews)
    },
    __getOldValues(vs: SqlOperationConstValueSource, sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        return __getOldValues(vs.__value, sqlBuilder)
    },
    __getValuesForInsert(vs: SqlOperationConstValueSource, sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        return __getValuesForInsert(vs.__value, sqlBuilder)
    },
    __isAllowed(vs: SqlOperationConstValueSource, sqlBuilder: HasIsValue): boolean {
        return __isAllowed(vs.__value, sqlBuilder)
    },
    __hasAggregation(vs: SqlOperationConstValueSource, sqlBuilder: HasIsValue): boolean {
        return __hasAggregation(vs.__value, sqlBuilder)
    },
}

export function __newSqlOperationConstValueSource(value: any, typeClass: DataTypeClass, optionalType: OptionalType): SqlOperationConstValueSource {
    const vs = new (typeClass as unknown as ValueSourceConstructor)(optionalType) as InCreation<SqlOperationConstValueSource>
    vs.__node = sqlOperationConstValueSourceNode

    vs.__operation = '_const'
    vs.__value = value
    return vs
}

/**
 * A const written once and its placeholder repeated wherever the SQL writes it again (a computation of dates that needs
 * its parts several times), on a database whose parameters are numbered: the first time it is written the SQL is kept
 */
interface ReusedConstValueSource extends SqlOperationConstValueSource {
    /** Shared with the copies made of it (a copy written with its type, ...) */
    readonly __reused: { sql: string | undefined }
}

const reusedConstValueSourceNode: NodeStrategy<ReusedConstValueSource> = {
    ...sqlOperationConstValueSourceNode,
    __toSql(vs: ReusedConstValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (vs.__reused.sql === undefined) {
            vs.__reused.sql = sqlOperationConstValueSourceNode.__toSql(vs, sqlBuilder, context, forceTypeCast)
        }
        return vs.__reused.sql
    },
}

/** The const, written with its type when typed, whose SQL is written once and then repeated (see ReusedConstValueSource) */
export function __reusedConstOf(valueSource: AnyValueSource, typed: boolean): AnyValueSource {
    const reused = Object.create(valueSource as object) as InCreation<ReusedConstValueSource>
    reused.__node = reusedConstValueSourceNode
    reused.__reused = { sql: undefined }
    if (typed) {
        reused.__forceTypeCast = true
    }
    return reused as unknown as AnyValueSource
}

/** The next or the current value of a sequence */
export interface SequenceValueSource extends NodeValueSource {
    readonly __operation: keyof SqlSequenceOperation
    readonly __sequenceName: string
}

export const sequenceValueSourceNode: NodeStrategy<SequenceValueSource> = {
    ...valueSourceNode,
    __toSql(vs: SequenceValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder[vs.__operation](context, vs.__sequenceName, vs.constructor as unknown as DataTypeClass)
    },
}

export function __newSequenceValueSource(operation: keyof SqlSequenceOperation, sequenceName: string, typeClass: DataTypeClass, optionalType: OptionalType): SequenceValueSource {
    const vs = new (typeClass as unknown as ValueSourceConstructor)(optionalType) as InCreation<SequenceValueSource>
    vs.__node = sequenceValueSourceNode

    vs.__operation = operation
    vs.__sequenceName = sequenceName
    return vs
}

/** The null of a data type (`onlyWhenOrNull`, `ignoreWhenAsNull`): it reaches nothing */
export interface NullValueSource extends NodeValueSource, HasOperation {
    readonly __operation: '_asNullValue'
}

export const nullValueSourceNode: NodeStrategy<NullValueSource> = {
    ...valueSourceNode,
    __toSql(vs: NullValueSource, sqlBuilder: SqlBuilder, context: SqlBuildContext, _forceTypeCast: boolean): string {
        return sqlBuilder._asNullValue(context, __classOf(vs))
    },
    __isAllowed(_vs: NullValueSource, _sqlBuilder: HasIsValue): boolean {
        return true
    },
}

export function __newNullValueSource(typeClass: DataTypeClass, optionalType: OptionalType): NullValueSource {
    const vs = new (typeClass as unknown as ValueSourceConstructor)(optionalType) as InCreation<NullValueSource>
    vs.__node = nullValueSourceNode
    vs.__operation = '_asNullValue'
    return vs
}
