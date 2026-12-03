import type { SqlBuildContext } from '../internal/SqlBuildContext.js'
import type { ITable, IWithView, HasIsValue, AnyTableOrView } from '../utils/ITableOrView.js'
import { __aggregationOfThisQueryOnly } from '../utils/ITableOrView.js'
import type { DefaultTypeAdapter, ProjectionOutput, DataTypeClass } from '../TypeAdapter.js'
import type { OrderByMode, SelectCustomization } from '../expressions/select.js'
import type { DBColumn } from '../utils/Column.js'
import type { QueryRunner } from '../queryRunners/QueryRunner.js'
import type { ConnectionConfiguration } from '../queryRunners/QueryRunner.js'
import type { UpdateCustomization } from '../expressions/update.js'
import type { DeleteCustomization } from '../expressions/delete.js'
import type { InsertCustomization } from '../expressions/insert.js'
import type { isSelectQueryObject } from '../utils/symbols.js'
import { __isTableOrView } from '../internal/TableOrViewRoot.js'
import type { RawFragment } from '../utils/RawFragment.js'
import { TsSqlProcessingError } from '../TsSqlError.js'
import type { QueryParamContextImpl } from '../internal/QueryContextImpl.js'
import type { TypeAdapterContextImpl } from '../internal/TypeAdapterContextImpl.js'
import type { AnyValueSource, IExecutableDeleteQuery, IExecutableInsertQuery, IExecutableSelectQuery, IExecutableUpdateQuery } from '../typeSystem/valueSource.js'
import type { AggregatedArrayType } from '../typeSystem/aggregatedArrays.js'
import type { IValueSource } from '../typeSystem/base.js'
import type { AlwaysIfValueSource } from '../typeSystem/logical.js'
import type { NumberType } from '../typeSystem/number.js'
import { __asNodeValueSource, isValueSource } from '../typeSystem/valueSourceFactory.js'

export type QueryColumns = { [property: string]: AnyValueSource | QueryColumns }
export type FlatQueryColumns = { [property: string]: AnyValueSource }

export function getQueryColumn(columns: QueryColumns, prop: string): AnyValueSource | undefined {
    const propName = prop as string
    let valueSource = columns[propName]
    if (valueSource) {
        if (isValueSource(valueSource)) {
            return valueSource
        } else {
            return undefined
        }
    }

    const route = propName.split('.')
    valueSource = columns
    for (let i = 0, length = route.length; valueSource && i < length; i++) {
        if (isValueSource(valueSource)) {
            return undefined
        }
        const currentProp = route[i]!
        valueSource = valueSource[currentProp]
    }
    if (isValueSource(valueSource)) {
        return valueSource
    } else {
        return undefined
    }
}

export function flattenQueryColumns(columns: QueryColumns, target: FlatQueryColumns, prefix: string) {
    for (let prop in columns) {
        const column = columns[prop]!
        if (!isUsableValue(prop, column, columns)) {
            continue
        }
        if (isValueSource(column)) {
            const name = prefix + prop
            if (target[name]) {
                throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'repeated column', columnPath: name }, "The column '" + name + "' appears twice in the result of the query: a property whose name contains a dot is the same result column as the property it names inside a nested object (`{ 'a.b': ... }` and `{ a: { b: ... } }` are both 'a.b'); rename one of them")
            }
            target[name] = column
        } else {
            flattenQueryColumns(column, target, prefix + prop + '.')
        }
    }
}

export function isAllowedQueryColumns(columns: QueryColumns, sqlBuilder: HasIsValue) {
    for (let prop in columns) {
        const column = columns[prop]!
        if (!isUsableValue(prop, column, columns)) {
            continue
        }
        if (isValueSource(column)) {
            const result = __asNodeValueSource(column).__isAllowed(sqlBuilder)
            if (!result) {
                return false
            }
        } else {
            const result = isAllowedQueryColumns(column, sqlBuilder)
            if (!result) {
                return false
            }
        }
    }
    return true
}

export function hasAggregationQueryColumns(columns: QueryColumns, sqlBuilder: HasIsValue): boolean {
    for (let prop in columns) {
        const column = columns[prop]!
        if (!isUsableValue(prop, column, columns)) {
            continue
        }
        if (isValueSource(column)) {
            if (__asNodeValueSource(column).__hasAggregation(sqlBuilder)) {
                return true
            }
        } else {
            if (hasAggregationQueryColumns(column, sqlBuilder)) {
                return true
            }
        }
    }
    return false
}

/** Whether a column of the select is an aggregate of the select itself, not only of a subquery inside it */
export function hasAggregationOfThisQueryColumns(columns: QueryColumns, sqlBuilder: HasIsValue): boolean {
    return hasAggregationQueryColumns(columns, __aggregationOfThisQueryOnly(sqlBuilder))
}

export function isUsableValue(prop: string, value: any, _columns: QueryColumns) {
    if (prop.startsWith('__')) {
        return false
    }
    if (!value) {
        return false
    }
    if (typeof value !== 'object') {
        return false
    }
    if (isValueSource(value)) {
        return true
    }
    if (__isTableOrView(value)) {
        return true
    }
    return value.constructor === Object // Plain object
}

/** A `with` of a select */
export interface WithSelectData {
    __name: string
    __as?: string | undefined
    __selectData: SelectData
    __recursive?: boolean | undefined
    // The view of the recursive query used inside its own recursive member
    __ignoreWith?: boolean | undefined
}

/** Values, written as a `with` */
export interface WithValuesData {
    __name: string
    __as?: string | undefined
    __values: any[]
    __getTableOrView(): AnyTableOrView
}

export type WithData = WithSelectData | WithValuesData

export function hasWithData(value: any): value is WithData {
    if (value && value.__name && (value.__selectData || value.__values)) {
        return true
    } else {
        return false
    }
}

/** Whether a `with` is values (it has rows) and not the `with` of a select */
export function isWithValuesData(withData: WithData): withData is WithValuesData {
    return (withData as WithValuesData).__values !== undefined
}

export function getWithData(withView: IWithView<any>): WithData {
    return withView as any
}

export interface JoinData {
    __joinType: 'join' | 'innerJoin' | 'leftJoin' | 'leftOuterJoin'
    __tableOrView: AnyTableOrView
    __on?: AlwaysIfValueSource<any, any> | undefined
    __optional?: boolean | undefined
}

export interface WithQueryData {
    __withs: Array<IWithView<any>>
    __customization?: SelectCustomization<any> | undefined
    __subSelectUsing?: Array<AnyTableOrView> | undefined
}

export type OrderByEntry = {
    expression: string | AnyValueSource | RawFragment<any>
    order: OrderByMode | null | undefined
}

export type SelectData = PlainSelectData | CompoundSelectData

export interface PlainSelectData extends WithQueryData {
    [isSelectQueryObject]: true
    __type: 'plain'
    __distinct: boolean
    __columns: QueryColumns
    __oneColumn: boolean
    __tablesOrViews: Array<AnyTableOrView>
    __joins: Array<JoinData>
    __where?: AlwaysIfValueSource<any, any> | undefined
    __startWith?: AlwaysIfValueSource<any, any> | undefined // Oracle
    __connectBy?: AlwaysIfValueSource<any, any> | undefined // Oracle
    __connectByNoCycle?: boolean | undefined // Oracle
    __having?: AlwaysIfValueSource<any, any> | undefined
    __groupBy:  Array<AnyValueSource>
    /** The group by entries the user named by their select column name (`groupBy('alias')`) */
    __groupByColumnNames?: Set<AnyValueSource> | undefined
    // The columns of the select the having refers to (having(columns => ...))
    __havingColumnNames?: Set<AnyValueSource> | undefined
    __orderBy?: OrderByEntry[] | undefined
    __orderingSiblingsOnly?: boolean | undefined // Oracle
    __limit?: number | IValueSource<any, NumberType, any> | undefined
    __offset?: number | IValueSource<any, NumberType, any> | undefined
    __requiredTablesOrViews?: Set<AnyTableOrView> | undefined
    __asInlineAggregatedArrayValue?: boolean | undefined
}

export type CompoundOperator = 'union' | 'unionAll' | 'intersect' | 'intersectAll' | 'except' | 'exceptAll' | 'minus' | 'minusAll'

export interface CompoundSelectData extends WithQueryData {
    [isSelectQueryObject]: true
    __type: 'compound'
    __firstQuery: SelectData
    __compoundOperator: CompoundOperator
    __secondQuery: SelectData
    __columns: QueryColumns
    __oneColumn: boolean
    __orderBy?: OrderByEntry[] | undefined
    __orderingSiblingsOnly?: boolean | undefined // Oracle
    __limit?: number | IValueSource<any, NumberType, any> | undefined
    __offset?: number | IValueSource<any, NumberType, any> | undefined
    __asInlineAggregatedArrayValue?: boolean | undefined
}

export interface InsertData extends WithQueryData {
    __table: ITable<any>
    __shape?: { [property: string] : string } | undefined
    __sets: { [property: string]: any }
    __multiple?: { [property: string]: any }[] | undefined
    __idColumn?: DBColumn | undefined
    __from?: SelectData | undefined
    __customization?: InsertCustomization<any, any> | undefined
    __columns?: QueryColumns | undefined
    __onConflictOnConstraint?: RawFragment<any> | undefined
    __onConflictOnColumns?: AnyValueSource[] | undefined
    __onConflictOnColumnsWhere?: AlwaysIfValueSource<any, any> | undefined
    __onConflictDoNothing?: boolean | undefined
    __onConflictUpdateShape?: { [property: string] : string } | undefined
    __onConflictUpdateSets?: { [property: string]: any } | undefined
    __onConflictUpdateWhere?: AlwaysIfValueSource<any, any> | undefined
    // Pseudo-table tracking — twin of `UpdateData.__oldValues`. Holds the
    // `valuesForInsert()` pseudo-table (the `excluded` / `_new_` / `VALUES()`
    // row) when the `on conflict do update` set/where references it; populated by
    // `InsertQueryBuilder` walking those clauses through `__getValuesForInsert`.
    // Purpose: let the builder EXCLUDE this pseudo-table from any table listing it
    // derives from the query, exactly as `_extractAdditionalRequiredTablesForUpdate`
    // drops `__oldValues` from the emulated `update ... from`.
    //
    // WRITE-ONLY BY DESIGN (do not flag as dead): unlike UPDATE — whose
    // `update ... from` emulation has to list the real tables involved — no INSERT
    // build path derives such a listing yet, because the `excluded` / `_new_` /
    // `VALUES()` pseudo-tables are implicit in each dialect's `on conflict` syntax.
    // The reference SQL comes solely from the boolean flag on the table clone
    // (`TableOf.__valuesForInsert` → `AbstractSqlBuilder._appendRawColumnName`), not
    // from this field. It is kept populated for symmetry with `__oldValues` and so a
    // future insert-side table listing can filter it out without re-deriving it.
    __valuesForInsert?: AnyTableOrView | undefined
}

export interface UpdateData extends WithQueryData {
    __table: ITable<any>
    __shape?: { [property: string] : DBColumn | string } | undefined
    __sets: { [property: string] : any}
    __where?: AlwaysIfValueSource<any, any> | undefined
    __allowNoWhere: boolean
    __customization?: UpdateCustomization<any, any> | undefined
    __columns?: QueryColumns | undefined
    // Pseudo-table tracking — the CONSUMED twin of `InsertData.__valuesForInsert`.
    // Holds the `oldValues()` pseudo-table referenced by this update, so the builder
    // can EXCLUDE it from any table listing it derives from the query. Consumed by
    // `_extractAdditionalRequiredTablesForUpdate`, which collects the real tables the
    // set/columns reference to add to the emulated `update ... from` and then drops
    // both the target (`__table`) and this pseudo-table (`result.delete(query.__oldValues)`).
    __oldValues?: AnyTableOrView | undefined
    __froms?: Array<AnyTableOrView> | undefined
    __joins?: Array<JoinData> | undefined
}

export interface DeleteData extends WithQueryData {
    __table: ITable<any>,
    __where?: AlwaysIfValueSource<any, any> | undefined
    __allowNoWhere: boolean
    __customization?: DeleteCustomization<any, any> | undefined
    __columns?: QueryColumns | undefined
    __using?: Array<AnyTableOrView> | undefined
    __joins?: Array<JoinData> | undefined
}

/**
 * What the value sources, the fragments and the query builders can ask of the SQL builder of the connection: the SQL of
 * each operation (SqlOperation) and of each query, and what they need to build them. It isn't the full shape of
 * AbstractSqlBuilder: a method the SQL builder only calls on itself, or that a dialect overrides for itself, stays out;
 * a method goes here when an expression or a query builder has to call it.
 */
export interface SqlBuilder extends SqlOperation {
    _defaultTypeAdapter: DefaultTypeAdapter
    _nextTypeAdapter: DefaultTypeAdapter
    /** The context the type adapters receive: the one of the construction, or the one of the SQL builder */
    _typeAdapterContextOf(context?: SqlBuildContext | undefined): TypeAdapterContextImpl
    /**
     * Writes in `into` the type of the value the converted SQL of the value gives for output (the one its
     * transformProjection requests), or the original one when it isn't converted
     */
    _resolveRequestedTypeOfProjection(value: AnyValueSource, output: ProjectionOutput, into: QueryParamContextImpl): void
    /**
     * Prepares the context for the transformValueFromDB of the value, read where it leaves the database in output, or
     * as it is without output
     */
    _prepareTypeAdapterReadContext(value: AnyValueSource, output: ProjectionOutput | undefined): TypeAdapterContextImpl
    _queryRunner: QueryRunner
    _connectionConfiguration: ConnectionConfiguration
    _checkConnectionConfiguration(): void
    /** Whether the database keeps a time zone with each value and computes with its rules: a zonedDateTime */
    _supportZonedDateTimes(): boolean
    _zonedKeptAsText(): boolean
    /** The error of a zonedDateTime on a database without zones */
    _zonedDateTimeUnsupported(): never
    _isValue(value: any): boolean
    _lowerCaseUuidTextReceived(): boolean
    _resultColumnKey(name: string): string
    _isReservedKeyword(word: string): boolean
    _forceAsIdentifier(identifier: string): string
    _isQuotedIdentifier(identifier: string): boolean
    _appendColumnName(column: DBColumn, context: SqlBuildContext): string
    _appendColumnNameForCondition(column: DBColumn, context: SqlBuildContext): string
    _buildSelect(query: SelectData, context: SqlBuildContext): string
    _buildInlineSelect(query: SelectData, context: SqlBuildContext): string
    _buildInsertDefaultValues(query: InsertData, context: SqlBuildContext): string
    _buildInsert(query: InsertData, context: SqlBuildContext): string
    _buildInsertFromSelect(query: InsertData, context: SqlBuildContext): string
    _buildInsertMultiple(query: InsertData, context: SqlBuildContext): string
    _isInsertOnConflictUpdateSetEmpty(query: InsertData): boolean
    _buildUpdate(query: UpdateData, context: SqlBuildContext): string
    _buildDelete(query: DeleteData, context: SqlBuildContext): string
    _typedOperand<T>(operand: T, otherOperands: any[], operation?: string): T
    _appendSelectColumnReference(column: AnyValueSource, context: SqlBuildContext): string
    _appendSelectColumnReferenceForCondition(column: AnyValueSource, context: SqlBuildContext): string
    _typedConst(context: SqlBuildContext, value: any, typeClass: DataTypeClass): string
    _typedConstForCondition(context: SqlBuildContext, value: any, typeClass: DataTypeClass): string
    _buildCallProcedure(context: SqlBuildContext, procedureName: string, procedureParams: readonly AnyValueSource[]): string
    _buildCallFunction(context: SqlBuildContext, functionCall: AnyValueSource): string
    _appendFunctionCall(context: SqlBuildContext, functionName: string, functionParams: readonly AnyValueSource[]): string

    _rawFragment(context: SqlBuildContext, sql: TemplateStringsArray, sqlParams: Array<AnyValueSource | IExecutableSelectQuery<any, any, any> | IExecutableInsertQuery<any, any> | IExecutableUpdateQuery<any, any> | IExecutableDeleteQuery<any, any>>): string
    _rawFragmentTableName(context: SqlBuildContext, tableOrView: AnyTableOrView): string
    _rawFragmentTableAlias(context: SqlBuildContext, tableOrView: AnyTableOrView): string

    _inlineSelectAsValue(query: SelectData, context: SqlBuildContext): string
    _inlineSelectAsValueForCondition(query: SelectData, context: SqlBuildContext): string
    _aggregateValueAsArray(valueSource: IValueSource<any, AggregatedArrayType<any>, any>, context: SqlBuildContext): string
}

export interface ToSql {
    __toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string
    __toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string
}

export function hasToSql(value: any): value is ToSql {
    if (value === undefined || value === null) {
        return false
    }
    if (typeof value === 'object') {
        return typeof value.__toSql === 'function'
    }
    return false
}

export interface HasOperation {
    readonly __operation: keyof SqlOperation
}

export function operationOf(value: any): keyof SqlOperation | null {
    if (value === undefined || value === null) {
        return null
    }
    if (typeof value.__operation === 'string') {
        return value.__operation as keyof SqlOperation
    }
    return null
}

export interface SqlComparator0 {
    _isNull(context: SqlBuildContext, valueSource: ToSql): string
    _isNotNull(context: SqlBuildContext, valueSource: ToSql): string
}

export interface SqlComparator1 {
    _equals(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _notEquals(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _is(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _isNot(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _equalsInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _notEqualsInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _lessThan(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _greaterThan(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _lessOrEqual(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _greaterOrEqual(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _in(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _notIn(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _like(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _notLike(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _likeInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _notLikeInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _startsWith(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _notStartsWith(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _endsWith(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _notEndsWith(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _startsWithInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _notStartsWithInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _endsWithInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _notEndsWithInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _contains(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _notContains(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _containsInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _notContainsInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
}

export interface SqlComparator2 {
    _between(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string
    _notBetween(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string
}

export interface SqlFunctionStatic0 {
    _pi(context: SqlBuildContext): string
    _random(context: SqlBuildContext): string
    _currentDate(context: SqlBuildContext): string
    _currentTime(context: SqlBuildContext): string
    _currentTimestamp(context: SqlBuildContext): string
    _currentPlainDateTime(context: SqlBuildContext): string
    _currentInstant(context: SqlBuildContext): string
    _default(context: SqlBuildContext): string
    _true(context: SqlBuildContext): string
    _false(context: SqlBuildContext): string
    _trueForCondition(context: SqlBuildContext): string
    _falseForCondition(context: SqlBuildContext): string
}

export interface SqlFunctionStatic1 {
    _const(context: SqlBuildContext, value: any, typeClass: DataTypeClass, forceTypeCast: boolean): string
    _constForCondition(context: SqlBuildContext, value: any, typeClass: DataTypeClass, forceTypeCast: boolean): string
    _exists(context: SqlBuildContext, value: any, typeClass: DataTypeClass, forceTypeCast: boolean): string
    _notExists(context: SqlBuildContext, value: any, typeClass: DataTypeClass, forceTypeCast: boolean): string
}

export interface SqlBoolean0 {
    // Boolean
    _negate(context: SqlBuildContext, valueSource: ToSql): string
}

export interface SqlFunction0 {
    // String
    _toLowerCase(context: SqlBuildContext, valueSource: ToSql): string
    _toUpperCase(context: SqlBuildContext, valueSource: ToSql): string
    _length(context: SqlBuildContext, valueSource: ToSql): string
    _trim(context: SqlBuildContext, valueSource: ToSql): string
    _trimLeft(context: SqlBuildContext, valueSource: ToSql): string
    _trimRight(context: SqlBuildContext, valueSource: ToSql): string
    _reverse(context: SqlBuildContext, valueSource: ToSql): string
    // Number functions
    _asDouble(context: SqlBuildContext, valueSource: ToSql): string
    _asInt(context: SqlBuildContext, valueSource: ToSql): string
    _asBigint(context: SqlBuildContext, valueSource: ToSql): string
    _abs(context: SqlBuildContext, valueSource: ToSql): string
    _ceil(context: SqlBuildContext, valueSource: ToSql): string
    _floor(context: SqlBuildContext, valueSource: ToSql): string
    _round(context: SqlBuildContext, valueSource: ToSql): string
    _exp(context: SqlBuildContext, valueSource: ToSql): string
    _ln(context: SqlBuildContext, valueSource: ToSql): string
    _log10(context: SqlBuildContext, valueSource: ToSql): string
    _sqrt(context: SqlBuildContext, valueSource: ToSql): string
    _cbrt(context: SqlBuildContext, valueSource: ToSql): string
    _sign(context: SqlBuildContext, valueSource: ToSql): string
    // Trigonometric Functions
    _acos(context: SqlBuildContext, valueSource: ToSql): string
    _asin(context: SqlBuildContext, valueSource: ToSql): string
    _atan(context: SqlBuildContext, valueSource: ToSql): string
    _cos(context: SqlBuildContext, valueSource: ToSql): string
    _cot(context: SqlBuildContext, valueSource: ToSql): string
    _sin(context: SqlBuildContext, valueSource: ToSql): string
    _tan(context: SqlBuildContext, valueSource: ToSql): string
    // Date Functions
    _day(context: SqlBuildContext, valueSource: ToSql): string
    _epochMilliseconds(context: SqlBuildContext, valueSource: ToSql): string
    _year(context: SqlBuildContext, valueSource: ToSql): string
    _monthFromZero(context: SqlBuildContext, valueSource: ToSql): string
    _dayOfWeekFromSunday(context: SqlBuildContext, valueSource: ToSql): string
    _hour(context: SqlBuildContext, valueSource: ToSql): string
    _minute(context: SqlBuildContext, valueSource: ToSql): string
    _second(context: SqlBuildContext, valueSource: ToSql): string
    _millisecond(context: SqlBuildContext, valueSource: ToSql): string
    // Date functions with the semantics of Temporal (plainDate, plainTime, plainDateTime)
    _month(context: SqlBuildContext, valueSource: ToSql): string
    _dayOfWeek(context: SqlBuildContext, valueSource: ToSql): string
    _dayOfYear(context: SqlBuildContext, valueSource: ToSql): string
    _microsecond(context: SqlBuildContext, valueSource: ToSql): string
    // A duration: its sign, negated, its absolute value, with the semantics of Temporal
    _durationSign(context: SqlBuildContext, valueSource: ToSql): string
    _durationNegated(context: SqlBuildContext, valueSource: ToSql): string
    _durationAbs(context: SqlBuildContext, valueSource: ToSql): string
    _toPlainDate(context: SqlBuildContext, valueSource: ToSql): string
    _toPlainTime(context: SqlBuildContext, valueSource: ToSql): string
    _toPlainDateTime(context: SqlBuildContext, valueSource: ToSql): string
    // A month of a year and a day of a month (plainYearMonth, plainMonthDay), kept in a date: the code of its month, and
    // a date taken to them
    _monthCode(context: SqlBuildContext, valueSource: ToSql): string
    // The facts of the calendar of the date of a value (Temporal's daysInMonth, daysInYear, inLeapYear, monthsInYear)
    _daysInMonthOf(context: SqlBuildContext, valueSource: ToSql): string
    _daysInYearOf(context: SqlBuildContext, valueSource: ToSql): string
    _inLeapYearOf(context: SqlBuildContext, valueSource: ToSql): string
    _monthsInYearOf(context: SqlBuildContext, valueSource: ToSql): string
    _toPlainYearMonth(context: SqlBuildContext, valueSource: ToSql): string
    _toPlainMonthDay(context: SqlBuildContext, valueSource: ToSql): string
    // An instant: its nanoseconds since the epoch, and its date and time in the zone of the database; and back
    _epochNanoseconds(context: SqlBuildContext, valueSource: ToSql): string
    _instantToPlainDateTime(context: SqlBuildContext, valueSource: ToSql): string
    _toInstant(context: SqlBuildContext, valueSource: ToSql): string
    // The arithmetic of an instant, on its wall clock in UTC
    _instantInUtc(context: SqlBuildContext, valueSource: ToSql): string
    // The instant of an integer of milliseconds or nanoseconds since the epoch
    _instantFromEpochMilliseconds(context: SqlBuildContext, valueSource: ToSql): string
    _instantFromEpochNanoseconds(context: SqlBuildContext, valueSource: ToSql): string
    // A zoned date and time: its instant, its wall clock, the name and the offset of its zone
    _zonedToInstant(context: SqlBuildContext, valueSource: ToSql): string
    _zonedToPlainDateTime(context: SqlBuildContext, valueSource: ToSql): string
    _zonedTimeZoneId(context: SqlBuildContext, valueSource: ToSql): string
    _zonedOffset(context: SqlBuildContext, valueSource: ToSql): string
    _zonedOffsetNanoseconds(context: SqlBuildContext, valueSource: ToSql): string
    // The arithmetic of a zoned date and time: its wall clock in UTC (its instant), the hours of its day
    _zonedInUtc(context: SqlBuildContext, valueSource: ToSql): string
    _zonedHoursInDay(context: SqlBuildContext, valueSource: ToSql): string
    // A zoned date and time where a computation of its wall clock refers to it (see _zonedOfWallClockIn)
    _zonedOperandReference(context: SqlBuildContext, valueSource: ToSql): string
    // A value with a Date as the Temporal value kept in the same column, and back: a localDate as a plainDate, a
    // localTime as a plainTime; a Temporal value as the one with a Date
    _toTemporalValue(context: SqlBuildContext, valueSource: ToSql): string
    _toDateValue(context: SqlBuildContext, valueSource: ToSql): string
    // Uuid
    _asString(context: SqlBuildContext, valueSource: ToSql): string
    // Oracle recursive
    _prior(context: SqlBuildContext, valueSource: ToSql): string
}

export interface SqlBoolean1 {
    // Boolean
    _and(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _or(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
}

export interface SqlFunction1 {
    _valueWhenNull(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _nullIfValue(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    // String
    _concat(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _concatIgnoringNull(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _substrToEnd(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _substringToEnd(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    // Number
    _power(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _logn(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _roundn(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _minimumBetweenTwoValues(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _maximumBetweenTwoValues(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    // Number operators
    _add(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _subtract(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _multiply(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _divide(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _modulo(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string // %
    // Trigonometric Functions
    _atan2(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    // Date functions with the semantics of Temporal: a date at a time of the day
    _toPlainDateTimeAt(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    // A field of a duration as Temporal reads it (years, months, ... nanoseconds)
    _durationField(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _durationAdd(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _durationSubtract(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    // A duration of fields of the query written by itself (only the operations that add it take one)
    _durationOfFields(context: SqlBuildContext, valueSource: ToSql): string
    // A date, a time or a date and time plus or minus a duration, with the semantics of Temporal
    _addDuration(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _subtractDuration(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    // A date, a time or a date and time with the fields given, with the semantics of Temporal's with
    _withFields(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _yearMonthWith(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _yearMonthWithRejecting(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _monthDayWith(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _monthDayWithRejecting(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    // The same rejecting a day the month hasn't (Temporal's overflow 'reject') as an error of the query
    _addDurationRejecting(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _subtractDurationRejecting(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _withFieldsRejecting(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    // A time or a date and time rounded, with the semantics of Temporal's round
    _roundTemporal(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    // The arithmetic of an instant, on its wall clock in UTC (the receiver)
    _roundInstant(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _instantToZoned(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _instantAddDuration(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _instantSubtractDuration(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    // The arithmetic of a zoned date and time, with the semantics of Temporal
    _zonedAddDuration(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _zonedSubtractDuration(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _zonedAddDurationRejecting(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _zonedSubtractDurationRejecting(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
    _zonedRoundToDay(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string
}
// avg, count, max, median, min,
// greatest, least
// regexp_count, remainder
export interface SqlFunction2 {
    // String
    _substr(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string
    _substring(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string
    // The duration between two dates, times or dates and times, with the semantics of Temporal's until and since
    _until(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string
    _plainDateTimeToZoned(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string
    // A wall clock (the receiver) in the zone of a zoned date and time, as Temporal interprets it (see ZonedInterpretation)
    _zonedOfWallClockIn(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string
    // The duration between two zoned dates and times in days or larger units, with the semantics of Temporal
    _zonedUntil(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string
    _zonedSince(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string
    _since(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string
    _durationTotal(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string
    _replaceAll(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string
    _replaceAllInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string
}

export interface SqlSequenceOperation {
    _nextSequenceValue(context: SqlBuildContext, sequenceName: string, typeClass: DataTypeClass): string
    _currentSequenceValue(context: SqlBuildContext, sequenceName: string, typeClass: DataTypeClass): string
}

export interface SqlFragmentOperation {
    _fragment(context: SqlBuildContext, sql: TemplateStringsArray, sqlParams: AnyValueSource[]): string
}

export interface AggregateFunctions0 {
    _countAll(context: SqlBuildContext): string
}

export interface AggregateFunctions1 {
    _count(context: SqlBuildContext, value: any): string
    _countDistinct(context: SqlBuildContext, value: any): string
    _max(context: SqlBuildContext, value: any): string
    _min(context: SqlBuildContext, value: any): string
    _sum(context: SqlBuildContext, value: any): string
    _sumDistinct(context: SqlBuildContext, value: any): string
    _average(context: SqlBuildContext, value: any): string
    _averageDistinct(context: SqlBuildContext, value: any): string
    _anyValue(context: SqlBuildContext, value: any): string
}

export interface AggregateFunctions1or2 {
    _stringConcat(context: SqlBuildContext, separator: string | undefined, value: any): string
    _stringConcatDistinct(context: SqlBuildContext, separator: string | undefined, value: any): string
}

export interface SqlOperationStatic0 extends SqlFunctionStatic0 {
}

export interface SqlOperationStatic1 extends SqlFunctionStatic1 {
}

export interface SqlOperation0 extends SqlComparator0, SqlBoolean0, SqlFunction0 {
}

export interface SqlOperation1 extends SqlComparator1, SqlBoolean1, SqlFunction1 {
}

export interface SqlOperation2 extends SqlComparator2, SqlFunction2 {
}

export interface SqlOperation extends SqlOperationStatic0, SqlOperationStatic1, SqlOperation0, SqlOperation1, SqlOperation2, SqlSequenceOperation, SqlFragmentOperation, AggregateFunctions0, AggregateFunctions1, AggregateFunctions1or2 {
    _collate(context: SqlBuildContext, valueSource: ToSql, collation: string): string
    _inlineSelectAsValue(query: SelectData, context: SqlBuildContext): string
    _asNullValue(context: SqlBuildContext, typeClass: DataTypeClass): string
}
