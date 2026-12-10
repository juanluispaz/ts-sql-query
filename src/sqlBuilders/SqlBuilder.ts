import type { GeneratedNameRole } from '../tables/generatedNames.js'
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
import type { SqlPart } from '../nodes/queryPart.js'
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
    zonedOfWallClockIn: ZonedInterpretation
    plainDateTimeToZoned: ZonedDisambiguation
    durationField: DurationFieldName
    durationTotal: DurationTotalUnit
}

/** The first operand of an operation reached by its name when it is given and isn't a part (see SqlOperationOptions) */
export interface SqlOperationValues {
    durationTotal: DurationTotalDate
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
    outerTablesOrViews?: Array<AnyTableOrView> | undefined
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
    customization?: InsertCustomization<HasSource<NSource>> | undefined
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
    customization?: UpdateCustomization<HasSource<NSource>> | undefined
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
    customization?: DeleteCustomization<HasSource<NSource>> | undefined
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
        SqlBuilderForWalks,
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
    isValueWhenNullOfNullText(value: ValueSourceNode): boolean
    isEmptyTextNullInTheDatabase(): boolean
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
    columnWritesAComparisonAsCondition(column: DBColumn): boolean
    appendSelectColumnReference(column: AnyValueSource, context: SqlBuildContext): string
    appendSelectColumnReferenceForCondition(column: AnyValueSource, context: SqlBuildContext): string
    /**
     * An aggregate of the select written over the derived table of its having: the column of the derived table that
     * gives it; undefined anywhere else
     */
    aggregateOverTheDerivedTable(node: ValueSourceNode, context: SqlBuildContext): string | undefined
    appendFunctionCall(context: SqlBuildContext, functionName: string, functionParams: readonly SqlPart[]): string
    /** A boolean as its value: a condition as a `case` where it isn't a value */
    booleanAsValue(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string
    typedConstant(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string
    typedConstantForCondition(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string
    typedOperand(operand: SqlPart, operation: keyof SqlOperation | undefined, otherOperand?: unknown, otherOperand2?: unknown): SqlPart
    /** A fragment that is an aggregate, with its values */
    aggregateFragment(context: SqlBuildContext, sql: TemplateStringsArray, sqlParams: readonly SqlPart[]): string
    rawFragment(context: SqlBuildContext, sql: TemplateStringsArray, sqlParams: readonly SqlPart[]): string
    rawFragmentTableName(context: SqlBuildContext, tableOrView: AnyTableOrView): string
    rawFragmentTableAlias(context: SqlBuildContext, tableOrView: AnyTableOrView): string
    inlineSelectAsValueForCondition(query: SelectData, context: SqlBuildContext): string
    aggregateValueAsArray(node: AggregateValueAsArrayNode, context: SqlBuildContext): string
    /**
     * A recursive with that refers to the outer query is written in the highest select that still has those tables as
     * outer ones, not inside the select that reads it: the selects that hold it carry it in their withs (see README.md,
     * "`with`")
     */
    writesRecursiveWithsNearTheQueryTheyReferTo(): boolean
}

/** What the walks of a query read of its SQL builder (nodes/README.md, "The walks") */
export interface SqlBuilderForWalks {
    /** Whether a value counts as given, which the `*IfValue` operations and the `set…IfValue` of a statement ask */
    isValue(value: unknown): boolean
    /** Whether the operand of an `inIfValue` counts as given: a list, when one of its elements does */
    isValueForIn(value: unknown): boolean
    /**
     * Where the walks of a having written over a derived table register the aggregates of the select they find; whoever
     * walks reads them and empties it (GROUPING.md, "The having over a derived table")
     */
    aggregatesOfTheSelectFound(): ValueSourceNode[]
    /** The ones of `aggregatesOfTheSelectFound` found inside a select of the having, emptied by whoever walks too */
    aggregatesOfTheSelectFoundInsideASelect(): ValueSourceNode[]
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
}

/** What only the parts the SQL builder creates itself call, which receive it as a SqlBuilder (src/sqlBuilders/) */
export interface SqlBuilderForItsParts {
    appendSql(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string
    /** A name of the library, as the query writes it (see generatedName of `tables/generatedNames.ts`) */
    generatedName(role: GeneratedNameRole): string
    /** A new name of the library in the query, with its number, as the query writes it */
    newGeneratedName(role: GeneratedNameRole, context: SqlBuildContext): string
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
    isNull(context: SqlBuildContext, valueSource: SqlPart): string
    isNotNull(context: SqlBuildContext, valueSource: SqlPart): string
}

export interface SqlComparator1 {
    equals(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    notEquals(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    is(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    isNot(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    equalsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    notEqualsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    lessThan(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    greaterThan(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    lessOrEqual(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    greaterOrEqual(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    inList(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    notInList(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    like(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    notLike(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    likeInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    notLikeInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    startsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    notStartsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    endsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    notEndsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    startsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    notStartsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    endsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    notEndsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    contains(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    notContains(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    containsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    notContainsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
}

export interface SqlComparator2 {
    between(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
    notBetween(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
}

export interface SqlOperationStatic0 {
    pi(context: SqlBuildContext): string
    random(context: SqlBuildContext): string
    currentDate(context: SqlBuildContext): string
    currentTime(context: SqlBuildContext): string
    currentTimestamp(context: SqlBuildContext): string
    currentPlainTime(context: SqlBuildContext): string
    currentPlainDateTime(context: SqlBuildContext): string
    currentInstant(context: SqlBuildContext): string
    defaultKeyword(context: SqlBuildContext): string
    trueLiteral(context: SqlBuildContext): string
    falseLiteral(context: SqlBuildContext): string
    trueLiteralForCondition(context: SqlBuildContext): string
    falseLiteralForCondition(context: SqlBuildContext): string
}

export interface SqlOperationStatic1 {
    constant(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string
    constantForCondition(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string
    exists(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string
    notExists(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string
}

export interface SqlBoolean0 {
    // Boolean
    negate(context: SqlBuildContext, valueSource: SqlPart): string
}

export interface SqlFunction0 {
    // String
    toLowerCase(context: SqlBuildContext, valueSource: SqlPart): string
    toUpperCase(context: SqlBuildContext, valueSource: SqlPart): string
    length(context: SqlBuildContext, valueSource: SqlPart): string
    trim(context: SqlBuildContext, valueSource: SqlPart): string
    trimLeft(context: SqlBuildContext, valueSource: SqlPart): string
    trimRight(context: SqlBuildContext, valueSource: SqlPart): string
    reverse(context: SqlBuildContext, valueSource: SqlPart): string
    // Number functions
    asDouble(context: SqlBuildContext, valueSource: SqlPart): string
    asInt(context: SqlBuildContext, valueSource: SqlPart): string
    asBigint(context: SqlBuildContext, valueSource: SqlPart): string
    abs(context: SqlBuildContext, valueSource: SqlPart): string
    ceil(context: SqlBuildContext, valueSource: SqlPart): string
    floor(context: SqlBuildContext, valueSource: SqlPart): string
    round(context: SqlBuildContext, valueSource: SqlPart): string
    exp(context: SqlBuildContext, valueSource: SqlPart): string
    ln(context: SqlBuildContext, valueSource: SqlPart): string
    log10(context: SqlBuildContext, valueSource: SqlPart): string
    sqrt(context: SqlBuildContext, valueSource: SqlPart): string
    cbrt(context: SqlBuildContext, valueSource: SqlPart): string
    sign(context: SqlBuildContext, valueSource: SqlPart): string
    // Trigonometric Functions
    acos(context: SqlBuildContext, valueSource: SqlPart): string
    asin(context: SqlBuildContext, valueSource: SqlPart): string
    atan(context: SqlBuildContext, valueSource: SqlPart): string
    cos(context: SqlBuildContext, valueSource: SqlPart): string
    cot(context: SqlBuildContext, valueSource: SqlPart): string
    sin(context: SqlBuildContext, valueSource: SqlPart): string
    tan(context: SqlBuildContext, valueSource: SqlPart): string
    // Date Functions
    day(context: SqlBuildContext, valueSource: SqlPart): string
    epochMilliseconds(context: SqlBuildContext, valueSource: SqlPart): string
    year(context: SqlBuildContext, valueSource: SqlPart): string
    monthFromZero(context: SqlBuildContext, valueSource: SqlPart): string
    dayOfWeekFromSunday(context: SqlBuildContext, valueSource: SqlPart): string
    hour(context: SqlBuildContext, valueSource: SqlPart): string
    minute(context: SqlBuildContext, valueSource: SqlPart): string
    second(context: SqlBuildContext, valueSource: SqlPart): string
    millisecond(context: SqlBuildContext, valueSource: SqlPart): string
    // Date functions with the semantics of Temporal (plainDate, plainTime, plainDateTime)
    month(context: SqlBuildContext, valueSource: SqlPart): string
    dayOfWeek(context: SqlBuildContext, valueSource: SqlPart): string
    dayOfYear(context: SqlBuildContext, valueSource: SqlPart): string
    microsecond(context: SqlBuildContext, valueSource: SqlPart): string
    // A duration: its sign, negated, its absolute value, with the semantics of Temporal
    durationSign(context: SqlBuildContext, valueSource: SqlPart): string
    durationNegated(context: SqlBuildContext, valueSource: SqlPart): string
    durationAbs(context: SqlBuildContext, valueSource: SqlPart): string
    toPlainDate(context: SqlBuildContext, valueSource: SqlPart): string
    toPlainTime(context: SqlBuildContext, valueSource: SqlPart): string
    toPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string
    // A month of a year and a day of a month (plainYearMonth, plainMonthDay), kept in a date: the code of its month, and
    // a date taken to them
    monthCode(context: SqlBuildContext, valueSource: SqlPart): string
    // The facts of the calendar of the date of a value (Temporal's daysInMonth, daysInYear, inLeapYear, monthsInYear)
    daysInMonthOf(context: SqlBuildContext, valueSource: SqlPart): string
    daysInYearOf(context: SqlBuildContext, valueSource: SqlPart): string
    inLeapYearOf(context: SqlBuildContext, valueSource: SqlPart): string
    monthsInYearOf(context: SqlBuildContext, valueSource: SqlPart): string
    toPlainYearMonth(context: SqlBuildContext, valueSource: SqlPart): string
    toPlainMonthDay(context: SqlBuildContext, valueSource: SqlPart): string
    // An instant: its nanoseconds since the epoch, and its date and time in the zone of the database; and back
    epochNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string
    instantToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string
    toInstant(context: SqlBuildContext, valueSource: SqlPart): string
    // The arithmetic of an instant, on its wall clock in UTC
    instantInUtc(context: SqlBuildContext, valueSource: SqlPart): string
    // The instant of an integer of milliseconds or nanoseconds since the epoch
    instantFromEpochMilliseconds(context: SqlBuildContext, valueSource: SqlPart): string
    instantFromEpochNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string
    // A zoned date and time: its instant, its wall clock, the name and the offset of its zone
    zonedToInstant(context: SqlBuildContext, valueSource: SqlPart): string
    zonedToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string
    zonedTimeZoneId(context: SqlBuildContext, valueSource: SqlPart): string
    zonedOffset(context: SqlBuildContext, valueSource: SqlPart): string
    zonedOffsetNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string
    // The arithmetic of a zoned date and time: its wall clock in UTC (its instant), the hours of its day
    zonedInUtc(context: SqlBuildContext, valueSource: SqlPart): string
    zonedHoursInDay(context: SqlBuildContext, valueSource: SqlPart): string
    // A zoned date and time where a computation of its wall clock refers to it (see zonedOfWallClockIn)
    zonedOperandReference(context: SqlBuildContext, valueSource: SqlPart): string
    // A value with a Date as the Temporal value kept in the same column, and back: a localDate as a plainDate, a
    // localTime as a plainTime; a Temporal value as the one with a Date
    toTemporalValue(context: SqlBuildContext, valueSource: SqlPart): string
    toDateValue(context: SqlBuildContext, valueSource: SqlPart): string
    // Uuid
    asString(context: SqlBuildContext, valueSource: SqlPart): string
    // Oracle recursive
    prior(context: SqlBuildContext, valueSource: SqlPart): string
}

export interface SqlBoolean1 {
    // Boolean
    and(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    or(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
}

export interface SqlFunction1 {
    valueWhenNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    nullIfValue(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // String
    concat(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    concatIgnoringNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    substrToEnd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    substringToEnd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // Number
    power(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    logn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    roundn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    minimumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    maximumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // Number operators
    add(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    subtract(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    multiply(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    divide(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    modulo(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string // %
    // Trigonometric Functions
    atan2(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // Date functions with the semantics of Temporal: a date at a time of the day
    toPlainDateTimeAt(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // A field of a duration as Temporal reads it (years, months, ... nanoseconds)
    durationField(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    durationAdd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    durationSubtract(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // A duration of fields of the query written by itself (only the operations that add it take one)
    durationOfFields(context: SqlBuildContext, valueSource: SqlPart): string
    // A date, a time or a date and time plus or minus a duration, with the semantics of Temporal
    addDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    subtractDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // A date, a time or a date and time with the fields given, with the semantics of Temporal's with
    withFields(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    yearMonthWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    yearMonthWithRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    monthDayWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    monthDayWithRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // The same rejecting a day the month hasn't (Temporal's overflow 'reject') as an error of the query
    addDurationRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    subtractDurationRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    withFieldsRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // A time or a date and time rounded, with the semantics of Temporal's round
    roundTemporal(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // The arithmetic of an instant, on its wall clock in UTC (the receiver)
    roundInstant(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    instantToZoned(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    instantAddDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    instantSubtractDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    // The arithmetic of a zoned date and time, with the semantics of Temporal
    zonedAddDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    zonedSubtractDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    zonedAddDurationRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    zonedSubtractDurationRejecting(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
    zonedRoundToDay(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string
}
export interface SqlFunction2 {
    // String
    substr(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
    substring(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
    plainDateTimeToZoned(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
    durationTotal(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
    replaceAll(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
    replaceAllInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string
}

export interface SqlSequenceOperation {
    nextSequenceValue(context: SqlBuildContext, sequenceName: string, typeClass: DataTypeClass): string
    currentSequenceValue(context: SqlBuildContext, sequenceName: string, typeClass: DataTypeClass): string
}

export interface SqlFragmentOperation {
    fragment(context: SqlBuildContext, sql: TemplateStringsArray, sqlParams: readonly SqlPart[]): string
}

export interface AggregateFunctions0 {
    countAll(context: SqlBuildContext): string
}

export interface AggregateFunctions1 {
    count(context: SqlBuildContext, value: SqlPart): string
    countDistinct(context: SqlBuildContext, value: SqlPart): string
    max(context: SqlBuildContext, value: SqlPart): string
    min(context: SqlBuildContext, value: SqlPart): string
    sum(context: SqlBuildContext, value: SqlPart): string
    sumDistinct(context: SqlBuildContext, value: SqlPart): string
    average(context: SqlBuildContext, value: SqlPart): string
    averageDistinct(context: SqlBuildContext, value: SqlPart): string
    anyValue(context: SqlBuildContext, value: SqlPart): string
}

export interface AggregateFunctions1or2 {
    stringConcat(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string
    stringConcatDistinct(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string
}

export interface SqlOperation0 extends SqlComparator0, SqlBoolean0, SqlFunction0 {}

export interface SqlOperation1 extends SqlComparator1, SqlBoolean1, SqlFunction1 {}

export interface SqlOperation2 extends SqlComparator2, SqlFunction2 {}

/** The functions of two operands whose first one is always a value source, received as its node (SqlOperationOfPart2Node) */
export interface SqlOperationOfPart2 {
    // The duration between two dates, times or dates and times, with the semantics of Temporal's until and since
    until(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, typeClass: DataTypeClass): string
    since(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, typeClass: DataTypeClass): string
    // The duration between two zoned dates and times in days or larger units, with the semantics of Temporal
    zonedUntil(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, typeClass: DataTypeClass): string
    zonedSince(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, typeClass: DataTypeClass): string
    // A wall clock (the receiver) in the zone of a zoned date and time, as Temporal interprets it (see ZonedInterpretation)
    zonedOfWallClockIn(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, typeClass: DataTypeClass): string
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
    collate(context: SqlBuildContext, valueSource: SqlPart, collation: string): string
    inlineSelectAsValue(query: SelectData, context: SqlBuildContext): string
    asNullValue(context: SqlBuildContext, typeClass: DataTypeClass): string
}
