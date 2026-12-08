import type { SqlBuildContext } from './SqlBuildContext.js'
import type { TableLike, AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DefaultTypeAdapter, ProjectionOutput } from '../typeAdapters/TypeAdapter.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { OrderByMode, SelectCustomization } from '../expressions/select.js'
import type { DBColumn } from '../tables/Column.js'
import type { QueryRunner, ConnectionConfiguration } from '../queryRunners/QueryRunner.js'
import type { UpdateCustomization } from '../expressions/update.js'
import type { DeleteCustomization } from '../expressions/delete.js'
import type { InsertCustomization } from '../expressions/insert.js'
import type { RawFragment } from '../nodes/RawFragment.js'
import type { QueryResultColumnImpl, QueryValueImpl, ResultColumnAliasWriter } from '../queryRunners/QueryContextImpl.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { Discovery, SqlPart } from '../nodes/queryPart.js'
import type { AggregateValueAsArrayNode } from '../nodes/aggregatedArrays.js'
import type { ValueSourceNode } from '../nodes/ValueSourceNode.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { HasSource } from '../vocabulary/sources.js'
import type { ZonedDisambiguation, ZonedInterpretation } from '../typeSystem/temporalOptions/zonedOptions.js'
import type { DurationTotalDate, DurationTotalUnit } from '../typeSystem/temporalOptions/durationTotal.js'
import type { DurationFieldName } from '../nodes/durationOfFields.js'

/**
 * The option an operation reached by its name receives as its last operand, by the name of the operation: its factory
 * writes it with this type, and the SQL builder reads it with operationOptionOf (temporalSql.ts)
 */
export interface SqlOperationOptions {
    _zonedOfWallClockIn: ZonedInterpretation
    _plainDateTimeToZoned: ZonedDisambiguation
    _durationField: DurationFieldName
    _durationTotal: DurationTotalUnit
}

/** The first operand of an operation reached by its name when it is given and isn't a part (see SqlOperationOptions) */
export interface SqlOperationValues {
    _durationTotal: DurationTotalDate
}

export type QueryColumns = { [property: string]: AnyValueSource | QueryColumns }
export type FlatQueryColumns = { [property: string]: AnyValueSource }

/** A `with` of a select */
export interface WithSelectData {
    readonly name: string
    readonly as: string | undefined
    readonly generatedName: boolean
    readonly selectData: SelectData
    readonly recursive: boolean
    // The view of the recursive query used inside its own recursive member
    readonly ignoreWith: boolean
}

/** Values, written as a `with` */
export interface WithValuesData {
    readonly name: string
    readonly as: string | undefined
    readonly values: object[]
    /** The values the user holds, with their columns */
    readonly tableOrView: AnyTableOrView
}

export type WithData = WithSelectData | WithValuesData

export interface JoinData {
    joinType: 'join' | 'innerJoin' | 'leftJoin' | 'leftOuterJoin'
    tableOrView: AnyTableOrView
    on?: ValueSourceNode | undefined
    optional?: boolean | undefined
}

export interface WithQueryData {
    withs: Array<AnyTableOrView>
    customization?: SelectCustomization<HasSource<NSource>> | undefined
    subSelectUsing?: Array<AnyTableOrView> | undefined
}

export type OrderByEntry = {
    expression: string | AnyValueSource | RawFragment<NSource>
    order: OrderByMode | null | undefined
}

export type SelectData = PlainSelectData | CompoundSelectData

export interface PlainSelectData extends WithQueryData {
    readonly type: 'plain'
    distinct: boolean
    columns: QueryColumns
    oneColumn: boolean
    tablesOrViews: Array<AnyTableOrView>
    joins: Array<JoinData>
    where?: ValueSourceNode | undefined
    startWith?: ValueSourceNode | undefined // Oracle
    connectBy?: ValueSourceNode | undefined // Oracle
    connectByNoCycle?: boolean | undefined // Oracle
    having?: ValueSourceNode | undefined
    groupBy: Array<AnyValueSource>
    /** The group by entries the user named by their select column name (`groupBy('alias')`) */
    groupByColumnNames?: Set<AnyValueSource> | undefined
    // The columns of the select the having refers to (having(columns => ...))
    havingColumnNames?: Set<AnyValueSource> | undefined
    orderBy?: OrderByEntry[] | undefined
    orderingSiblingsOnly?: boolean | undefined // Oracle
    limit?: number | SqlPart | undefined
    offset?: number | SqlPart | undefined
    requiredTablesOrViews?: Set<AnyTableOrView> | undefined
    asInlineAggregatedArrayValue?: boolean | undefined
}

export type CompoundOperator = 'union' | 'unionAll' | 'intersect' | 'intersectAll' | 'except' | 'exceptAll' | 'minus' | 'minusAll'

export interface CompoundSelectData extends WithQueryData {
    readonly type: 'compound'
    firstQuery: SelectData
    compoundOperator: CompoundOperator
    secondQuery: SelectData
    columns: QueryColumns
    oneColumn: boolean
    orderBy?: OrderByEntry[] | undefined
    orderingSiblingsOnly?: boolean | undefined // Oracle
    limit?: number | SqlPart | undefined
    offset?: number | SqlPart | undefined
    asInlineAggregatedArrayValue?: boolean | undefined
}

export interface InsertData extends WithQueryData {
    table: TableLike<NSource>
    shape?: { [property: string]: string } | undefined
    sets: { [property: string]: unknown }
    multiple?: { [property: string]: unknown }[] | undefined
    idColumn?: DBColumn | undefined
    from?: SelectData | undefined
    customization?: InsertCustomization<HasSource<NSource>, HasSource<NSource>> | undefined
    columns?: QueryColumns | undefined
    onConflictOnConstraint?: RawFragment<NSource> | undefined
    onConflictOnColumns?: AnyValueSource[] | undefined
    onConflictOnColumnsWhere?: ValueSourceNode | undefined
    onConflictDoNothing?: boolean | undefined
    onConflictUpdateShape?: { [property: string]: string } | undefined
    onConflictUpdateSets?: { [property: string]: unknown } | undefined
    onConflictUpdateWhere?: ValueSourceNode | undefined
    // The `valuesForInsert()` table, when the on conflict reads it (see README.md, "Insert")
    valuesForInsert?: AnyTableOrView | undefined
}

export interface UpdateData extends WithQueryData {
    table: TableLike<NSource>
    shape?: { [property: string]: DBColumn | string } | undefined
    sets: { [property: string]: unknown }
    where?: ValueSourceNode | undefined
    allowNoWhere: boolean
    customization?: UpdateCustomization<HasSource<NSource>, HasSource<NSource>> | undefined
    columns?: QueryColumns | undefined
    // The `oldValues()` table the update reads: never one of the other tables of its from
    oldValues?: AnyTableOrView | undefined
    froms?: Array<AnyTableOrView> | undefined
    joins?: Array<JoinData> | undefined
}

export interface DeleteData extends WithQueryData {
    table: TableLike<NSource>
    where?: ValueSourceNode | undefined
    allowNoWhere: boolean
    customization?: DeleteCustomization<HasSource<NSource>, HasSource<NSource>> | undefined
    columns?: QueryColumns | undefined
    using?: Array<AnyTableOrView> | undefined
    joins?: Array<JoinData> | undefined
}

/**
 * What the rest of the library calls of the SQL builder, in groups by who calls them (README.md, "The hierarchy, and
 * how a connection gets its builder", and "The boundary")
 */
export interface SqlBuilder
    extends
        SqlOperation,
        SqlBuilderForQueryBuilders,
        SqlBuilderForNodes,
        SqlBuilderForConnections,
        SqlBuilderWiring,
        SqlBuilderForItsParts,
        ResultColumnAliasWriter {}

/** What the query builders call: the SQL of a whole query, and the columns of its result and how they are read */
export interface SqlBuilderForQueryBuilders {
    buildSelect(query: SelectData, context: SqlBuildContext): string
    buildInlineSelect(query: SelectData, context: SqlBuildContext): string
    buildInsertDefaultValues(query: InsertData, context: SqlBuildContext): string
    buildInsert(query: InsertData, context: SqlBuildContext): string
    buildInsertFromSelect(query: InsertData, context: SqlBuildContext): string
    buildInsertMultiple(query: InsertData, context: SqlBuildContext): string
    isInsertOnConflictUpdateSetEmpty(query: InsertData): boolean
    buildUpdate(query: UpdateData, context: SqlBuildContext): string
    buildDelete(query: DeleteData, context: SqlBuildContext): string
    checkConnectionConfiguration(): void
    lowerCaseUuidTextReceived(): boolean
    resultColumnKey(name: string): string
    /**
     * Declares in the context of the construction the columns of the result of the outermost query that projects these
     * columns (none without them), each with what the library knows of it and the alias addResultColumn of the query
     * runner gives it, which the SQL builder then writes wherever it writes that column of the result
     */
    declareResultColumns(columns: QueryColumns | undefined, context: SqlBuildContext): void
    /**
     * Resolves the column of the result of the value with the transformProjection of its type adapter or of the
     * connection, pointed at the column: the type and the SQL data type it requests, and what it keeps of the column
     * (setMetadata)
     */
    resolveResultColumn(value: AnyValueSource, column: QueryResultColumnImpl): void
    /**
     * The value read from the database, converted by the transformValueFromDB of its type adapter or of the connection:
     * read where it leaves the database in output, or as it is without output; read with what its column of the
     * result, when given, already resolved
     */
    transformValueFromDB(value: unknown, valueSource: AnyValueSource, output: ProjectionOutput | undefined, column?: QueryResultColumnImpl): unknown
}

/** What the nodes call to write themselves, besides the operations (SqlOperation) */
export interface SqlBuilderForNodes {
    appendColumnName(column: DBColumn, context: SqlBuildContext): string
    appendColumnNameForCondition(column: DBColumn, context: SqlBuildContext): string
    appendSelectColumnReference(column: AnyValueSource, context: SqlBuildContext): string
    appendSelectColumnReferenceForCondition(column: AnyValueSource, context: SqlBuildContext): string
    appendFunctionCall(context: SqlBuildContext, functionName: string, functionParams: readonly SqlPart[]): string
    typedConst(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string
    typedConstForCondition(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string
    typedOperand(operand: SqlPart, operation: keyof SqlOperation | undefined, otherOperand?: unknown, otherOperand2?: unknown): SqlPart
    rawFragment(context: SqlBuildContext, sql: TemplateStringsArray, sqlParams: readonly SqlPart[]): string
    rawFragmentTableName(context: SqlBuildContext, tableOrView: AnyTableOrView): string
    rawFragmentTableAlias(context: SqlBuildContext, tableOrView: AnyTableOrView): string
    inlineSelectAsValueForCondition(query: SelectData, context: SqlBuildContext): string
    aggregateValueAsArray(node: AggregateValueAsArrayNode, context: SqlBuildContext): string
    isValue(value: unknown): boolean
}

/** What the connection asks of the dialect: the calls of procedures and functions, its names and its time zones */
export interface SqlBuilderForConnections {
    buildCallProcedure(context: SqlBuildContext, procedureName: string, procedureParams: readonly AnyValueSource[]): string
    buildCallFunction(context: SqlBuildContext, functionCall: AnyValueSource): string
    isReservedKeyword(word: string): boolean
    forceAsIdentifier(identifier: string): string
    isQuotedIdentifier(identifier: string): boolean
    isNameWrittenAsItIs(identifier: string): boolean
    isPlainIdentifier(identifier: string): boolean
    isDatabaseOutsideUtc(): boolean
    /** Whether the database keeps a time zone with each value and computes with its rules: a zonedDateTime */
    supportZonedDateTimes(): boolean
    zonedKeptAsText(): boolean
    /** The error of a zonedDateTime on a database without zones */
    zonedDateTimeUnsupported(): never
}

/** What the connection gives its SQL builder when it creates it, and what the query builders read of it */
export interface SqlBuilderWiring {
    defaultTypeAdapter: DefaultTypeAdapter
    nextTypeAdapter: DefaultTypeAdapter
    queryRunner: QueryRunner
    connectionConfiguration: ConnectionConfiguration
    /** The small id of the class of the connection, the index of what is kept per class of connection */
    connectionClassId: number
    /** The class of the connection escapes with the library's escape, isReservedKeyword and forceAsIdentifier: the escaped names are kept */
    keepsEscapedNames: boolean
    /** What a walk of the discovery receives: the plain one, and the two that ask for less (see nodes/queryPart.ts) */
    readonly discovery: Discovery
    readonly discoveryOfThisQueryOnly: Discovery
    readonly discoveryOutsideAggregates: Discovery
}

/** What only the parts the SQL builder creates itself call, which receive it as a SqlBuilder (src/sqlBuilders/) */
export interface SqlBuilderForItsParts {
    appendSql(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string
    /** The column an entry of the order by names, written where an expression uses it */
    appendOrderByColumnForExpression(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string
    /** The text of a uuid written as text where it meets another text */
    appendUuidTextAsText(sql: string): string
    /**
     * Writes in `into` the type of the value the converted SQL of the value gives for output (the one its
     * transformProjection requests), or the original one when it isn't converted
     */
    resolveRequestedTypeOfProjection(value: AnyValueSource, output: ProjectionOutput, into: QueryValueImpl): void
}

export interface SqlComparator0 {
    _isNull(context: SqlBuildContext, valueSource: SqlPart): string
    _isNotNull(context: SqlBuildContext, valueSource: SqlPart): string
}

export interface SqlComparator1 {
    _equals(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _notEquals(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _is(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _isNot(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _equalsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _notEqualsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _lessThan(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _greaterThan(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _lessOrEqual(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _greaterOrEqual(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _in(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _notIn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _like(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _notLike(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _likeInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _notLikeInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _startsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _notStartsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _endsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _notEndsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _startsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _notStartsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _endsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _notEndsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _contains(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _notContains(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _containsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _notContainsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
}

export interface SqlComparator2 {
    _between(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
    _notBetween(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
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
    _const(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string
    _constForCondition(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string
    _exists(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string
    _notExists(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string
}

export interface SqlBoolean0 {
    // Boolean
    _negate(context: SqlBuildContext, valueSource: SqlPart): string
}

export interface SqlFunction0 {
    // String
    _toLowerCase(context: SqlBuildContext, valueSource: SqlPart): string
    _toUpperCase(context: SqlBuildContext, valueSource: SqlPart): string
    _length(context: SqlBuildContext, valueSource: SqlPart): string
    _trim(context: SqlBuildContext, valueSource: SqlPart): string
    _trimLeft(context: SqlBuildContext, valueSource: SqlPart): string
    _trimRight(context: SqlBuildContext, valueSource: SqlPart): string
    _reverse(context: SqlBuildContext, valueSource: SqlPart): string
    // Number functions
    _asDouble(context: SqlBuildContext, valueSource: SqlPart): string
    _asInt(context: SqlBuildContext, valueSource: SqlPart): string
    _asBigint(context: SqlBuildContext, valueSource: SqlPart): string
    _abs(context: SqlBuildContext, valueSource: SqlPart): string
    _ceil(context: SqlBuildContext, valueSource: SqlPart): string
    _floor(context: SqlBuildContext, valueSource: SqlPart): string
    _round(context: SqlBuildContext, valueSource: SqlPart): string
    _exp(context: SqlBuildContext, valueSource: SqlPart): string
    _ln(context: SqlBuildContext, valueSource: SqlPart): string
    _log10(context: SqlBuildContext, valueSource: SqlPart): string
    _sqrt(context: SqlBuildContext, valueSource: SqlPart): string
    _cbrt(context: SqlBuildContext, valueSource: SqlPart): string
    _sign(context: SqlBuildContext, valueSource: SqlPart): string
    // Trigonometric Functions
    _acos(context: SqlBuildContext, valueSource: SqlPart): string
    _asin(context: SqlBuildContext, valueSource: SqlPart): string
    _atan(context: SqlBuildContext, valueSource: SqlPart): string
    _cos(context: SqlBuildContext, valueSource: SqlPart): string
    _cot(context: SqlBuildContext, valueSource: SqlPart): string
    _sin(context: SqlBuildContext, valueSource: SqlPart): string
    _tan(context: SqlBuildContext, valueSource: SqlPart): string
    // Date Functions
    _day(context: SqlBuildContext, valueSource: SqlPart): string
    _epochMilliseconds(context: SqlBuildContext, valueSource: SqlPart): string
    _year(context: SqlBuildContext, valueSource: SqlPart): string
    _monthFromZero(context: SqlBuildContext, valueSource: SqlPart): string
    _dayOfWeekFromSunday(context: SqlBuildContext, valueSource: SqlPart): string
    _hour(context: SqlBuildContext, valueSource: SqlPart): string
    _minute(context: SqlBuildContext, valueSource: SqlPart): string
    _second(context: SqlBuildContext, valueSource: SqlPart): string
    _millisecond(context: SqlBuildContext, valueSource: SqlPart): string
    // Date functions with the semantics of Temporal (plainDate, plainTime, plainDateTime)
    _month(context: SqlBuildContext, valueSource: SqlPart): string
    _dayOfWeek(context: SqlBuildContext, valueSource: SqlPart): string
    _dayOfYear(context: SqlBuildContext, valueSource: SqlPart): string
    _microsecond(context: SqlBuildContext, valueSource: SqlPart): string
    // A duration: its sign, negated, its absolute value, with the semantics of Temporal
    _durationSign(context: SqlBuildContext, valueSource: SqlPart): string
    _durationNegated(context: SqlBuildContext, valueSource: SqlPart): string
    _durationAbs(context: SqlBuildContext, valueSource: SqlPart): string
    _toPlainDate(context: SqlBuildContext, valueSource: SqlPart): string
    _toPlainTime(context: SqlBuildContext, valueSource: SqlPart): string
    _toPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string
    // A month of a year and a day of a month (plainYearMonth, plainMonthDay), kept in a date: the code of its month, and
    // a date taken to them
    _monthCode(context: SqlBuildContext, valueSource: SqlPart): string
    // The facts of the calendar of the date of a value (Temporal's daysInMonth, daysInYear, inLeapYear, monthsInYear)
    _daysInMonthOf(context: SqlBuildContext, valueSource: SqlPart): string
    _daysInYearOf(context: SqlBuildContext, valueSource: SqlPart): string
    _inLeapYearOf(context: SqlBuildContext, valueSource: SqlPart): string
    _monthsInYearOf(context: SqlBuildContext, valueSource: SqlPart): string
    _toPlainYearMonth(context: SqlBuildContext, valueSource: SqlPart): string
    _toPlainMonthDay(context: SqlBuildContext, valueSource: SqlPart): string
    // An instant: its nanoseconds since the epoch, and its date and time in the zone of the database; and back
    _epochNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string
    _instantToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string
    _toInstant(context: SqlBuildContext, valueSource: SqlPart): string
    // The arithmetic of an instant, on its wall clock in UTC
    _instantInUtc(context: SqlBuildContext, valueSource: SqlPart): string
    // The instant of an integer of milliseconds or nanoseconds since the epoch
    _instantFromEpochMilliseconds(context: SqlBuildContext, valueSource: SqlPart): string
    _instantFromEpochNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string
    // A zoned date and time: its instant, its wall clock, the name and the offset of its zone
    _zonedToInstant(context: SqlBuildContext, valueSource: SqlPart): string
    _zonedToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string
    _zonedTimeZoneId(context: SqlBuildContext, valueSource: SqlPart): string
    _zonedOffset(context: SqlBuildContext, valueSource: SqlPart): string
    _zonedOffsetNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string
    // The arithmetic of a zoned date and time: its wall clock in UTC (its instant), the hours of its day
    _zonedInUtc(context: SqlBuildContext, valueSource: SqlPart): string
    _zonedHoursInDay(context: SqlBuildContext, valueSource: SqlPart): string
    // A zoned date and time where a computation of its wall clock refers to it (see _zonedOfWallClockIn)
    _zonedOperandReference(context: SqlBuildContext, valueSource: SqlPart): string
    // A value with a Date as the Temporal value kept in the same column, and back: a localDate as a plainDate, a
    // localTime as a plainTime; a Temporal value as the one with a Date
    _toTemporalValue(context: SqlBuildContext, valueSource: SqlPart): string
    _toDateValue(context: SqlBuildContext, valueSource: SqlPart): string
    // Uuid
    _asString(context: SqlBuildContext, valueSource: SqlPart): string
    // Oracle recursive
    _prior(context: SqlBuildContext, valueSource: SqlPart): string
}

export interface SqlBoolean1 {
    // Boolean
    _and(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _or(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
}

export interface SqlFunction1 {
    _valueWhenNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _nullIfValue(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // String
    _concat(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _concatIgnoringNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _substrToEnd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _substringToEnd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // Number
    _power(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _logn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _roundn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _minimumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _maximumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // Number operators
    _add(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _subtract(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _multiply(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _divide(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _modulo(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string // %
    // Trigonometric Functions
    _atan2(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // Date functions with the semantics of Temporal: a date at a time of the day
    _toPlainDateTimeAt(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // A field of a duration as Temporal reads it (years, months, ... nanoseconds)
    _durationField(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _durationAdd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _durationSubtract(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // A duration of fields of the query written by itself (only the operations that add it take one)
    _durationOfFields(context: SqlBuildContext, valueSource: SqlPart): string
    // A date, a time or a date and time plus or minus a duration, with the semantics of Temporal
    _addDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _subtractDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // A date, a time or a date and time with the fields given, with the semantics of Temporal's with
    _withFields(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _yearMonthWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _yearMonthWithRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _monthDayWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _monthDayWithRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // The same rejecting a day the month hasn't (Temporal's overflow 'reject') as an error of the query
    _addDurationRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _subtractDurationRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _withFieldsRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // A time or a date and time rounded, with the semantics of Temporal's round
    _roundTemporal(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // The arithmetic of an instant, on its wall clock in UTC (the receiver)
    _roundInstant(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _instantToZoned(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _instantAddDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _instantSubtractDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // The arithmetic of a zoned date and time, with the semantics of Temporal
    _zonedAddDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _zonedSubtractDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _zonedAddDurationRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _zonedSubtractDurationRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    _zonedRoundToDay(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
}
export interface SqlFunction2 {
    // String
    _substr(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
    _substring(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
    _plainDateTimeToZoned(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
    _durationTotal(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
    _replaceAll(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
    _replaceAllInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
}

export interface SqlSequenceOperation {
    _nextSequenceValue(context: SqlBuildContext, sequenceName: string, typeClass: DataTypeClass): string
    _currentSequenceValue(context: SqlBuildContext, sequenceName: string, typeClass: DataTypeClass): string
}

export interface SqlFragmentOperation {
    _fragment(context: SqlBuildContext, sql: TemplateStringsArray, sqlParams: readonly SqlPart[]): string
}

export interface AggregateFunctions0 {
    _countAll(context: SqlBuildContext): string
}

export interface AggregateFunctions1 {
    _count(context: SqlBuildContext, value: SqlPart): string
    _countDistinct(context: SqlBuildContext, value: SqlPart): string
    _max(context: SqlBuildContext, value: SqlPart): string
    _min(context: SqlBuildContext, value: SqlPart): string
    _sum(context: SqlBuildContext, value: SqlPart): string
    _sumDistinct(context: SqlBuildContext, value: SqlPart): string
    _average(context: SqlBuildContext, value: SqlPart): string
    _averageDistinct(context: SqlBuildContext, value: SqlPart): string
    _anyValue(context: SqlBuildContext, value: SqlPart): string
}

export interface AggregateFunctions1or2 {
    _stringConcat(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string
    _stringConcatDistinct(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string
}

export interface SqlOperationStatic0 extends SqlFunctionStatic0 {}

export interface SqlOperationStatic1 extends SqlFunctionStatic1 {}

export interface SqlOperation0 extends SqlComparator0, SqlBoolean0, SqlFunction0 {}

export interface SqlOperation1 extends SqlComparator1, SqlBoolean1, SqlFunction1 {}

export interface SqlOperation2 extends SqlComparator2, SqlFunction2 {}

/** The functions of two operands whose first one is always a value source, received as its node (SqlOperationOfPart2Node) */
export interface SqlOperationOfPart2 {
    // The duration between two dates, times or dates and times, with the semantics of Temporal's until and since
    _until(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, typeClass: DataTypeClass): string
    _since(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, typeClass: DataTypeClass): string
    // The duration between two zoned dates and times in days or larger units, with the semantics of Temporal
    _zonedUntil(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, typeClass: DataTypeClass): string
    _zonedSince(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, typeClass: DataTypeClass): string
    // A wall clock (the receiver) in the zone of a zoned date and time, as Temporal interprets it (see ZonedInterpretation)
    _zonedOfWallClockIn(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, typeClass: DataTypeClass): string
}

export interface SqlOperation
    extends
        SqlOperationStatic0,
        SqlOperationStatic1,
        SqlOperation0,
        SqlOperation1,
        SqlOperation2,
        SqlOperationOfPart2,
        SqlSequenceOperation,
        SqlFragmentOperation,
        AggregateFunctions0,
        AggregateFunctions1,
        AggregateFunctions1or2 {
    _collate(context: SqlBuildContext, valueSource: SqlPart, collation: string): string
    _inlineSelectAsValue(query: SelectData, context: SqlBuildContext): string
    _asNullValue(context: SqlBuildContext, typeClass: DataTypeClass): string
}
