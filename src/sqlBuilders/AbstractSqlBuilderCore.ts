import type { SqlBuildContext } from './SqlBuildContext.js'
import { TypeAdapterContextImpl } from './TypeAdapterContextImpl.js'
import type { QueryResultColumnImpl, QueryValueImpl } from '../queryRunners/QueryContextImpl.js'
import { operationsThatNeedParenthesis, type OperationsThatNeedParenthesis } from './operationsThatNeedParenthesis.js'
import type { DeleteData, InsertData, UpdateData, SelectData, SqlOperation, FlatQueryColumns, OrderByEntry, QueryColumns } from './SqlBuilder.js'
import { flattenQueryColumns, getQueryColumn } from '../tables/queryColumns.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DBColumn } from '../tables/Column.js'
import { type DefaultTypeAdapter, type ProjectionComparison, type ProjectionOutput, CustomBooleanTypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { ConnectionConfiguration, QueryRunner } from '../queryRunners/QueryRunner.js'
import { isAggregateValueAsArray } from '../nodes/nodeQuestions.js'
import { asDBColumnValueSource, type DBColumnValueSource } from '../nodes/column.js'
import { type ValueSourceNode, asNodeValueSource, nodeOf } from '../nodes/ValueSourceNode.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import type { RawFragment } from '../nodes/RawFragment.js'
import type { RawFragmentPart } from '../nodes/RawFragmentImpl.js'
import { TsSqlError } from '../errors/TsSqlError.js'
import { isJsonDocumentSql, isBooleanValueSource } from '../typeSystem/sqlFamilyQuestions.js'
import type { AnyValueSource, AggregatedArrayColumnsObject } from '../typeSystem/valueSource.js'
import type { NSource } from '../vocabulary/sourceName.js'
import { classOf, unadaptedClassOf, sqlDataTypeOf, typeAdapterOfValueSource } from '../nodes/adaptedTypeClass.js'
import { type TableOrViewImpl, tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { Discovery, SqlPart, registerRequiredColumnOf } from '../nodes/queryPart.js'
import { impl } from '../nodes/impl.js'

// The text of an identifier that needs no quotes, when the escape is strict
const plainIdentifier = /^[a-zA-Z_][a-zA-Z0-9_]*$/

// A run of the characters of a name that MariaDB and MySQL accept without quotes, with the dots between the parts of
// a name: `#` would start a comment there
const unquotedNameRun = /[\p{L}\p{M}\p{N}_$.]+/uy

/**
 * Where the part of a name quoted with `open` and `close` that starts at `i` ends (the index after its closing quote,
 * doubled inside), or -1 when no such part, with something inside, starts there
 */
export function endOfQuotedNamePart(identifier: string, i: number, open: string, close: string): number {
    if (identifier[i] !== open) {
        return -1
    }
    let end = identifier.indexOf(close, i + 1)
    while (end >= 0 && identifier[end + 1] === close) {
        end = identifier.indexOf(close, end + 2)
    }
    if (end < 0 || end === i + 1) {
        return -1
    }
    return end + 1
}

/** The adapter of a boolean column stored with other values, whose condition is the comparison with its true value */
function customBooleanTypeAdapterOf(column: DBColumn): CustomBooleanTypeAdapter | undefined {
    const nodeColumn = asDBColumnValueSource(column)
    if (!isBooleanValueSource(nodeColumn)) {
        return undefined
    }
    const typeAdapter = typeAdapterOfValueSource(nodeColumn)
    return typeAdapter instanceof CustomBooleanTypeAdapter ? typeAdapter : undefined
}

export abstract class AbstractSqlBuilderCore<CONFIG extends ConnectionConfiguration = ConnectionConfiguration> {
    defaultTypeAdapter!: DefaultTypeAdapter
    /** The next a type adapter receives: the type adapter of the requested type, if any, and then the connection */
    nextTypeAdapter!: DefaultTypeAdapter
    queryRunner!: QueryRunner
    connectionConfiguration!: CONFIG
    connectionClassId!: number
    keepsEscapedNames!: boolean
    readonly discovery: Discovery
    readonly discoveryOfThisQueryOnly: Discovery
    readonly discoveryOutsideAggregates: Discovery
    readonly discoveryOfOrigins: Discovery
    /** What the walks of a having that refers to the columns of its select receive, made the first time one is needed */
    private discoveryOfTheColumnsOfTheSelect: Discovery | undefined
    /** What the walk that looks for an aggregate of the select inside a select of the having receives, made the first time */
    private discoveryOfTheAggregatesInsideASelect: Discovery | undefined
    /** Where the walks of a having register the aggregates of the select, emptied after each one (Discovery.aggregatesOfTheSelect) */
    private aggregatesOfTheSelect: ValueSourceNode[] | undefined
    /** The ones of aggregatesOfTheSelect found inside a select of the having (aggregatesOfTheSelectFoundInsideASelect) */
    private aggregatesOfTheSelectInsideASelect: ValueSourceNode[] | undefined
    /**
     * What the walk of hasAnAggregateOfTheSelectInsideASelect receives: no table (always empty), and the columns it fills,
     * emptied after each one
     */
    private noTablesOrViews: Set<AnyTableOrView> | undefined
    private columnsOfTheHavingWalk: Set<DBColumn> | undefined
    /** The context of the type adapters for what is not part of a construction (see typeAdapterContextOf) */
    private typeAdapterContext: TypeAdapterContextImpl | undefined
    /** The context of the type adapters for a value read from the database (see transformValueFromDB) */
    private typeAdapterReadContext: TypeAdapterContextImpl | undefined
    /** A value is being read with typeAdapterReadContext */
    private readingValue: boolean

    constructor() {
        this.discovery = new Discovery(this, false, false, false, undefined, undefined, false, false)
        this.discoveryOfThisQueryOnly = new Discovery(this, true, false, false, undefined, undefined, false, false)
        this.discoveryOutsideAggregates = new Discovery(this, false, true, false, undefined, undefined, false, false)
        this.discoveryOfOrigins = new Discovery(this, false, false, true, undefined, undefined, false, false)
        this.discoveryOfTheColumnsOfTheSelect = undefined
        this.discoveryOfTheAggregatesInsideASelect = undefined
        this.aggregatesOfTheSelect = undefined
        this.aggregatesOfTheSelectInsideASelect = undefined
        this.noTablesOrViews = undefined
        this.columnsOfTheHavingWalk = undefined
        this.typeAdapterContext = undefined
        this.typeAdapterReadContext = undefined
        this.readingValue = false
    }
    /**
     * The discovery of the walks of a having written over a derived table: outside the aggregates, with the one of the
     * inside of a select (see nodes/queryPart.ts, Discovery.columnsOfTheSelect), and registering the aggregates of the
     * select (aggregatesOfTheSelectFound)
     */
    protected discoveryOfTheHaving(): Discovery {
        let result = this.discoveryOfTheColumnsOfTheSelect
        if (result === undefined) {
            const aggregates = this.aggregatesOfTheSelectFound()
            const inside = new Discovery(this, false, true, false, 'insideASelect', aggregates, false, false)
            result = new Discovery(this, false, true, false, inside, aggregates, false, false)
            this.discoveryOfTheColumnsOfTheSelect = result
        }
        return result
    }
    /** The discovery of the walk that looks for an aggregate of the select inside a select of the having: only there it registers them */
    private discoveryOfTheAggregatesOfTheSelectInsideASelect(): Discovery {
        let result = this.discoveryOfTheAggregatesInsideASelect
        if (result === undefined) {
            const inside = new Discovery(this, false, true, false, 'insideASelect', this.aggregatesOfTheSelectFound(), true, false)
            result = new Discovery(this, false, true, false, inside, undefined, true, false)
            this.discoveryOfTheAggregatesInsideASelect = result
        }
        return result
    }
    /**
     * Whether the having has, inside a select, an aggregate of the select: one that reads some table, and only tables the
     * select inside refers to outside it (see README.md, "The having over a derived table"). It runs on each select with a
     * having on the databases that need it: the walk starts with no table (`Discovery.everyOuterTableOrView`), and what
     * it fills is kept by the SQL builder and emptied after each walk (without a try, which made it slower)
     */
    protected hasAnAggregateOfTheSelectInsideASelect(having: SqlPart): boolean {
        const aggregates = this.aggregatesOfTheSelectFound()
        const columns = (this.columnsOfTheHavingWalk ??= new Set())
        if (aggregates.length > 0 || columns.size > 0) {
            // What a walk that threw left
            aggregates.length = 0
            columns.clear()
        }
        registerRequiredColumnOf(having, this.discoveryOfTheAggregatesOfTheSelectInsideASelect(), columns, (this.noTablesOrViews ??= new Set()))
        const result = aggregates.length > 0
        if (result) {
            aggregates.length = 0
        }
        if (columns.size > 0) {
            columns.clear()
        }
        return result
    }
    /** Where the walks of a having register the aggregates of the select; whoever walks reads them and empties it */
    protected aggregatesOfTheSelectFound(): ValueSourceNode[] {
        return (this.aggregatesOfTheSelect ??= [])
    }
    aggregatesOfTheSelectFoundInsideASelect(): ValueSourceNode[] {
        return (this.aggregatesOfTheSelectInsideASelect ??= [])
    }
    protected parenthesisedOperations(): OperationsThatNeedParenthesis {
        return operationsThatNeedParenthesis
    }
    /** The name of a table or view as it is written in the query (a generated name gets the one it has there) */
    protected tableOrViewName(tableOrViewImpl: { readonly name: string; readonly generatedName: boolean }, context: SqlBuildContext): string {
        return tableOrViewImpl.generatedName ? context.generatedNameOf(tableOrViewImpl.name) : tableOrViewImpl.name
    }
    /** Sets the table or view whose columns are written without its name; a dialect may refuse one */
    protected setSafeTableOrView(context: SqlBuildContext, tableOrView: AnyTableOrView | undefined): void {
        context.safeTableOrView = tableOrView
    }
    /** The alias, in the wrapped select, of a column the wrapper converts when it passes on every column */
    protected resultConversionInnerAlias(property: string): string {
        return property + '_tsq_raw'
    }
    /** The column is converted in the outermost query (`appendResultColumnProjection` changes it) */
    protected isConvertedResultColumn(value: AnyValueSource, context: SqlBuildContext): boolean {
        return this.appendResultColumnProjection(value, '', context) !== ''
    }
    /**
     * The column is converted in the outermost query, and its converted SQL doesn't compare like the value
     * (its `comparison` is `'none'`): where the query compares it, it must use the value, not the converted SQL
     */
    private needsTheValueOfResultColumnToCompare(value: AnyValueSource, context: SqlBuildContext): boolean {
        return this.isConvertedResultColumn(value, context) && this.projectionComparison(value, 'resultColumn') === 'none'
    }
    /**
     * The column is converted in the outermost query, and its converted SQL doesn't compare like the value of another
     * column or expression (its `comparison` is `'columnEquality'` or `'none'`): where the query compares it with
     * other values, like the arms of a compound query, it must use the value
     */
    private needsTheValueOfResultColumnToCompareAcrossColumns(value: AnyValueSource, context: SqlBuildContext): boolean {
        if (!this.isConvertedResultColumn(value, context)) {
            return false
        }
        const comparison = this.projectionComparison(value, 'resultColumn')
        return comparison === 'none' || comparison === 'columnEquality'
    }
    /**
     * The column is converted in the outermost query, and its converted SQL doesn't order like the value
     * (its `comparison` isn't `'value'`): where the query orders it, it must use the value, not the converted SQL
     */
    private needsTheValueOfResultColumnToOrder(value: AnyValueSource, context: SqlBuildContext): boolean {
        return this.isConvertedResultColumn(value, context) && this.projectionComparison(value, 'resultColumn') !== 'value'
    }
    /** A select of the query, or of one of its compound queries, adds columns of its own (`beforeColumns`) */
    protected hasCustomizedColumns(query: SelectData): boolean {
        if (query.type === 'compound') {
            return this.hasCustomizedColumns(query.firstQuery) || this.hasCustomizedColumns(query.secondQuery)
        }
        return !!query.customization?.beforeColumns
    }
    // Read in the query runner
    protected setContainsInsertReturningClause(context: SqlBuildContext, value: boolean | undefined): void {
        context.queryContext.containsInsertReturningClause = value
    }
    // Read in the query runner. False when the returning of the outermost mutation is empty (`returning({})`): the
    // runner executes it as a plain mutation, because a statement without rows through the path that reads rows is
    // rejected by strict drivers (better-sqlite3) and answered with a result header by others (mysql2, mariadb)
    protected setContainsMutationReturningClause(context: SqlBuildContext, value: boolean | undefined): void {
        context.queryContext.containsMutationReturningClause = value
    }
    // Read in the query runner, which gives it instead of the count of the driver: a count known while the query is
    // built that the driver doesn't give (see README.md, "Insert": Oracle's multi-row insert)
    protected setForcedAffectedRowCount(context: SqlBuildContext, value: number | undefined): void {
        context.queryContext.forcedAffectedRowCount = value
    }
    protected ensureRootQuery(query: SelectData | InsertData | UpdateData | DeleteData, context: SqlBuildContext) {
        if (!context.rootQuery) {
            context.rootQuery = query
        }
    }
    protected isCurrentRootQuery(query: SelectData | InsertData | UpdateData | DeleteData, context: SqlBuildContext) {
        return context.rootQuery === query
    }
    protected resetRootQuery(query: SelectData | InsertData | UpdateData | DeleteData, context: SqlBuildContext) {
        if (context.rootQuery === query) {
            context.rootQuery = undefined
        }
    }
    isValue(value: unknown): boolean {
        if (value === null || value === undefined) {
            return false
        }
        if (!this.connectionConfiguration.allowEmptyString && value === '') {
            return false
        }
        if (Array.isArray(value) && value.length <= 0) {
            return false
        }
        return true
    }
    isReservedKeyword(_word: string): boolean {
        return false
    }
    protected identifierOpenQuote(): string {
        return '"'
    }
    protected identifierCloseQuote(): string {
        return '"'
    }
    /** The identifier quoted the way the database quotes one, with the closing quote doubled inside */
    forceAsIdentifier(identifier: string): string {
        const close = this.identifierCloseQuote()
        if (identifier.includes(close)) {
            identifier = identifier.replaceAll(close, close + close)
        }
        return this.identifierOpenQuote() + identifier + close
    }
    /**
     * The identifier is already quoted the way the database quotes one (`"plan"`, or a name of several parts like
     * `"s"."T"` or `dbo.[Order]`): it is written as it is
     */
    isQuotedIdentifier(identifier: string): boolean {
        if (!identifier.includes(this.identifierOpenQuote())) {
            return false
        }
        return this.nameParts(identifier, false) === 2
    }
    /**
     * The name (of a table, a function, a sequence...) can be written as it is: made of characters the databases accept
     * without quotes, or of parts quoted well with any quotes the database reads as the quotes of a name
     */
    isNameWrittenAsItIs(identifier: string): boolean {
        return this.nameParts(identifier, true) !== 0
    }
    /**
     * 0 when the identifier isn't a sequence of parts without quotes and parts quoted well; 1 when it is, without quoted
     * parts; 2 with some. `alternativeQuotes` also takes the quotes of a name the database reads besides its own;
     * without them (a column, an alias) a quoted part is only next to a dot or an end of the name
     */
    private nameParts(identifier: string, alternativeQuotes: boolean): 0 | 1 | 2 {
        const unquotedRun = this.unquotedNameRunPattern()
        let result: 0 | 1 | 2 = 0
        let i = 0
        const length = identifier.length
        while (i < length) {
            const end = this.endOfQuotedNamePartOfDialect(identifier, i, alternativeQuotes)
            if (end >= 0) {
                if (!alternativeQuotes && ((i > 0 && identifier[i - 1] !== '.') || (end < length && identifier[end] !== '.'))) {
                    return 0
                }
                result = 2
                i = end
                continue
            }
            unquotedRun.lastIndex = i
            if (!unquotedRun.test(identifier)) {
                return 0
            }
            i = unquotedRun.lastIndex
            if (result === 0) {
                result = 1
            }
        }
        return result
    }
    /** The identifier needs no quotes when the escape is strict (a column, an alias): letters, digits and underscores */
    isPlainIdentifier(identifier: string): boolean {
        return plainIdentifier.test(identifier)
    }
    /**
     * A sticky expression that matches a run of the characters the database accepts in a name without quotes, with the
     * dots between the parts of a name (see README.md, "No text ends early")
     */
    protected unquotedNameRunPattern(): RegExp {
        return unquotedNameRun
    }
    /**
     * The index after the part of a name quoted well that starts at `i`, or -1 when none starts there. Besides the quotes
     * of `forceAsIdentifier`, `alternativeQuotes` takes those the database also reads as the quotes of a name, where no
     * text inside can be read otherwise (see README.md, "No text ends early")
     */
    protected endOfQuotedNamePartOfDialect(identifier: string, i: number, _alternativeQuotes: boolean): number {
        return endOfQuotedNamePart(identifier, i, this.identifierOpenQuote(), this.identifierCloseQuote())
    }
    /**
     * The name of an identifier without the quotes of the database, to compose another identifier with it (the alias
     * `<table>__<column>` of the old values of an update): `"plan"` is `plan`, `[s].[t]` is `s.t`
     */
    private identifierWithoutQuotes(identifier: string): string {
        const open = this.identifierOpenQuote()
        const close = this.identifierCloseQuote()
        let result = identifier.replaceAll(open, '')
        if (close !== open) {
            result = result.replaceAll(close, '')
        }
        return result
    }
    protected escape(identifier: string, strict: boolean, allowReservedKeyword?: boolean): string {
        return this.connectionConfiguration.escape(identifier, strict, allowReservedKeyword)
    }
    /** The name of the column escaped (strict), kept on the column */
    protected escapedColumnName(column: DBColumnValueSource): string {
        const node = column[impl]
        if (!this.keepsEscapedNames) {
            return this.escape(node.name, true)
        }
        let kept = node.escapedNames
        if (kept === undefined) {
            kept = []
            node.escapedNames = kept
        }
        return this.keptEscape(kept, node.name, true)
    }
    /** The alias of the table or view escaped (strict), kept in its `[impl]` */
    private escapedTableOrViewAlias(tableOrViewImpl: TableOrViewImpl, as: string): string {
        if (!this.keepsEscapedNames) {
            return this.escape(as, true)
        }
        let kept = tableOrViewImpl.escapedAliases
        if (kept === undefined) {
            kept = []
            tableOrViewImpl.escapedAliases = kept
        }
        return this.keptEscape(kept, as, true)
    }
    /**
     * The name of the table or view as it is written in the query, escaped; kept in its `[impl]` unless it is a
     * generated name
     */
    protected escapedTableOrViewName(tableOrViewImpl: TableOrViewImpl, context: SqlBuildContext): string {
        if (tableOrViewImpl.generatedName) {
            return this.escape(context.generatedNameOf(tableOrViewImpl.name), false)
        }
        if (!this.keepsEscapedNames) {
            return this.escape(tableOrViewImpl.name, false)
        }
        let kept = tableOrViewImpl.escapedNames
        if (kept === undefined) {
            kept = []
            tableOrViewImpl.escapedNames = kept
        }
        return this.keptEscape(kept, tableOrViewImpl.name, false)
    }
    /** The name escaped for the class of this connection, kept in `kept` (indexed by the id of the class) the first time */
    private keptEscape(kept: (string | undefined)[], name: string, strict: boolean): string {
        const connectionClassId = this.connectionClassId
        let escaped = kept[connectionClassId]
        if (escaped === undefined) {
            escaped = this.escape(name, strict)
            kept[connectionClassId] = escaped
        }
        return escaped
    }
    protected needsParenthesis(value: SqlPart): boolean {
        const operation = value.operationName()
        if (!operation) {
            return false
        }
        if (this.parenthesisedOperations()[operation]) {
            return true
        }
        return false
    }
    /** The SQL of the value as a condition needs parentheses as an operand: its operation, or a comparison it writes */
    protected conditionNeedsParenthesis(value: SqlPart): boolean {
        return this.needsParenthesis(value) || value.writesAComparisonAsCondition(this)
    }
    /** The SQL of the value needs parentheses as an operand: its operation, or a comparison it writes */
    protected valueNeedsParenthesis(value: SqlPart): boolean {
        return this.needsParenthesis(value) || value.writesAComparison(this)
    }
    /**
     * The value is a condition written as a value with a `case`, which delimits itself (Oracle without its boolean, SQL
     * Server): it needs no parentheses as an operand
     */
    protected writesAConditionAsACase(_value: SqlPart): boolean {
        return false
    }
    protected needsParenthesisExcluding(value: SqlPart, excluding: keyof SqlOperation): boolean {
        const operation = value.operationName()
        if (!operation) {
            return false
        }
        if (operation === excluding) {
            return false
        }
        if (this.parenthesisedOperations()[operation]) {
            return true
        }
        return false
    }
    appendColumnName(column: DBColumn, context: SqlBuildContext): string {
        const typeAdapter = customBooleanTypeAdapterOf(column)
        if (typeAdapter !== undefined) {
            return '(' + this.appendRawColumnName(column, context) + ' = ' + this.appendLiteralValue(typeAdapter.trueValue, context) + ')'
        }
        return this.appendRawColumnName(column, context)
    }
    appendColumnNameForCondition(column: DBColumn, context: SqlBuildContext): string {
        const typeAdapter = customBooleanTypeAdapterOf(column)
        if (typeAdapter !== undefined) {
            return this.appendRawColumnName(column, context) + ' = ' + this.appendLiteralValue(typeAdapter.trueValue, context)
        }
        return this.appendRawColumnName(column, context)
    }
    /** The column as a condition (`appendColumnNameForCondition`) is a comparison without parentheses */
    columnWritesAComparisonAsCondition(column: DBColumn): boolean {
        return customBooleanTypeAdapterOf(column) !== undefined
    }
    protected appendRawColumnName(column: DBColumn, context: SqlBuildContext): string {
        const nodeColumn = asDBColumnValueSource(column)
        const tableOrView = nodeColumn[impl].tableOrView
        const tableOrViewImpl = tableOrViewImplOf(tableOrView)

        const forceAliasFor = context.forceAliasFor
        const forceAliasAs = context.forceAliasAs
        const fakeNamesOf = context.fakeNamesOf

        if (tableOrViewImpl.valuesForInsert) {
            return this.appendRawColumnNameForValuesForInsert(column, context)
        }

        if (forceAliasFor === tableOrView && forceAliasAs) {
            return this.escape(forceAliasAs, true) + '.' + this.escapedColumnName(nodeColumn)
        }

        if (fakeNamesOf && fakeNamesOf.has(tableOrView)) {
            return this.escape(this.fakeNamesAlias(tableOrView, context), true) + '.' + this.fakeColumnName(column, context)
        }

        if (tableOrViewImpl.as) {
            return this.escapedTableOrViewAlias(tableOrViewImpl, tableOrViewImpl.as) + '.' + this.escapedColumnName(nodeColumn)
        } else if (context.safeTableOrView === tableOrView) {
            return this.escapedColumnName(nodeColumn)
        } else {
            return this.escapedTableOrViewName(tableOrViewImpl, context) + '.' + this.escapedColumnName(nodeColumn)
        }
    }
    /**
     * The name of a column of a table as a column of the subquery that gives it with the columns of other tables (the
     * `_old_` of an update, the derived table of a having): `<alias or name of the table>__<column>`
     */
    protected fakeColumnName(column: DBColumn, context: SqlBuildContext): string {
        const nodeColumn = asDBColumnValueSource(column)
        const tableOrViewImpl = tableOrViewImplOf(nodeColumn[impl].tableOrView)
        const tableName = tableOrViewImpl.as || this.tableOrViewName(tableOrViewImpl, context)
        return this.escape(this.identifierWithoutQuotes(tableName + '__' + nodeColumn[impl].name), true)
    }
    /** The alias of the subquery that gives the columns of a table of `fakeNamesOf`: the derived table of a having, or `_old_` */
    private fakeNamesAlias(tableOrView: AnyTableOrView, context: SqlBuildContext): string {
        for (let derivedTable = context.havingOverADerivedTable; derivedTable !== undefined; derivedTable = derivedTable.outer) {
            if (derivedTable.tablesOrViews.has(tableOrView)) {
                return derivedTable.alias
            }
        }
        return '_old_'
    }
    protected appendRawColumnNameForValuesForInsert(column: DBColumn, _context: SqlBuildContext): string {
        const nodeColumn = asDBColumnValueSource(column)
        return 'excluded.' + this.escapedColumnName(nodeColumn)
    }
    /** Writes a value of the declaration (the values of a `CustomBooleanTypeAdapter`) as a literal */
    protected appendLiteralValue(value: number | string, context: SqlBuildContext) {
        if (typeof value === 'number') {
            return '' + value
        } else {
            return this.appendUnsafeLiteralValue(value, context)
        }
    }
    /** Writes the text as a literal with its quotes (and backslashes where they escape) doubled */
    protected appendUnsafeLiteralValue(value: string, _context: SqlBuildContext) {
        return "'" + value.replaceAll('\\', this.literalBackslash()).replaceAll("'", "''") + "'"
    }
    /** How a backslash is written inside a string literal of the SQL */
    protected literalBackslash(): string {
        return '\\'
    }
    protected getTableOrViewVisibleName(table: AnyTableOrView): string {
        const t = tableOrViewImplOf(table)
        let result = this.escape(t.name, false)
        if (t.as) {
            result += ' as ' + this.escape(t.as, true)
        }
        if (t.customizationName) {
            result += ' (customization name: ' + t.customizationName + ')'
        }
        return result
    }
    protected supportTableAliasWithAs(): boolean {
        return true
    }
    protected appendTableOrViewName(table: AnyTableOrView, context: SqlBuildContext): string {
        const t = tableOrViewImplOf(table)
        if (t.template) {
            return this.appendRawFragment(t.template, context)
        }

        const forceAliasFor = context.forceAliasFor
        const forceAliasAs = context.forceAliasAs

        let result = this.appendTableOrViewNameForFrom(table, context)
        if (forceAliasFor === table && forceAliasAs) {
            if (this.supportTableAliasWithAs()) {
                result += ' as '
            } else {
                result += ' '
            }
            result += this.escape(forceAliasAs, true)
        } else if (t.as) {
            if (this.supportTableAliasWithAs()) {
                result += ' as '
            } else {
                result += ' '
            }
            result += this.escapedTableOrViewAlias(t, t.as)
        } else {
            const alias = this.appendTableOrViewNoAliasForFrom(table, context)
            if (alias) {
                if (this.supportTableAliasWithAs()) {
                    result += ' as '
                } else {
                    result += ' '
                }
                result += alias
            }
        }
        return result
    }
    protected appendTableOrViewNameForFrom(table: AnyTableOrView, context: SqlBuildContext): string {
        const t = tableOrViewImplOf(table)
        return this.escapedTableOrViewName(t, context)
    }
    protected appendTableOrViewNoAliasForFrom(_table: AnyTableOrView, _context: SqlBuildContext): string {
        return ''
    }
    // The three hand the SQL builder itself to a part: written by the last link, the one that is a SqlBuilder
    // (README.md, "The chain of the base")
    protected abstract appendRawFragment(rawFragment: RawFragment<NSource>, context: SqlBuildContext): string
    protected abstract rawFragmentPartOf(rawFragment: RawFragment<NSource>): RawFragmentPart
    abstract appendSql(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string
    protected abstract appendConditionSql(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string
    protected appendSqlParenthesis(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (this.operandNeedsParenthesis(value)) {
            return '(' + this.appendSql(value, context, forceTypeCast) + ')'
        }
        return this.appendSql(value, context, forceTypeCast)
    }
    /** Whether appendSqlParenthesis writes the value between parentheses: its node says it, never its SQL */
    protected operandNeedsParenthesis(value: SqlPart): boolean {
        return this.valueNeedsParenthesis(value) && !this.writesAConditionAsACase(value)
    }
    protected appendSqlParenthesisExcluding(value: SqlPart, context: SqlBuildContext, excluding: keyof SqlOperation, forceTypeCast: boolean): string {
        if ((this.needsParenthesisExcluding(value, excluding) || value.writesAComparison(this)) && !this.writesAConditionAsACase(value)) {
            return '(' + this.appendSql(value, context, forceTypeCast) + ')'
        }
        return this.appendSql(value, context, forceTypeCast)
    }
    protected appendSpreadValue(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (value instanceof SqlPart) {
            return '(' + this.appendSql(value, context, forceTypeCast) + ')'
        }
        if (Array.isArray(value)) {
            if (value.length <= 0) {
                return '()'
            }

            let arrayResult = '(' + this.appendValue(value[0], context, typeClass, forceTypeCast)

            for (let i = 1, length = value.length; i < length; i++) {
                arrayResult += ', ' + this.appendValue(value[i], context, typeClass, forceTypeCast)
            }
            return arrayResult + ')'
        }
        const adaptedValue = this.transformParamToDB(value, typeClass, context, forceTypeCast)
        return '(' + this.appendParam(adaptedValue, context, typeClass, forceTypeCast) + ')'
    }
    protected appendValue(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (value instanceof SqlPart) {
            return this.appendSql(value, context, forceTypeCast)
        }
        const adaptedValue = this.transformParamToDB(value, typeClass, context, forceTypeCast)
        return this.appendParam(adaptedValue, context, typeClass, forceTypeCast)
    }
    protected appendValueParenthesis(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (value instanceof SqlPart) {
            return this.appendSqlParenthesis(value, context, forceTypeCast)
        }
        const adaptedValue = this.transformParamToDB(value, typeClass, context, forceTypeCast)
        return this.appendParam(adaptedValue, context, typeClass, forceTypeCast)
    }
    protected appendValueParenthesisExcluding(
        value: unknown,
        context: SqlBuildContext,
        typeClass: DataTypeClass,
        excluding: keyof SqlOperation,
        forceTypeCast: boolean,
    ): string {
        if (value instanceof SqlPart) {
            return this.appendSqlParenthesisExcluding(value, context, excluding, forceTypeCast)
        }
        const adaptedValue = this.transformParamToDB(value, typeClass, context, forceTypeCast)
        return this.appendParam(adaptedValue, context, typeClass, forceTypeCast)
    }
    protected appendConditionSqlParenthesis(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (this.conditionNeedsParenthesis(value)) {
            return '(' + this.appendConditionSql(value, context, forceTypeCast) + ')'
        }
        return this.appendConditionSql(value, context, forceTypeCast)
    }
    protected appendConditionValue(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (value instanceof SqlPart) {
            return this.appendConditionSql(value, context, forceTypeCast)
        }
        const adaptedValue = this.transformParamToDB(value, typeClass, context, forceTypeCast)
        return this.appendConditionParam(adaptedValue, context, typeClass, forceTypeCast)
    }
    protected appendConditionValueParenthesis(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (value instanceof SqlPart) {
            return this.appendConditionSqlParenthesis(value, context, forceTypeCast)
        }
        const adaptedValue = this.transformParamToDB(value, typeClass, context, forceTypeCast)
        return this.appendConditionParam(adaptedValue, context, typeClass, forceTypeCast)
    }
    /**
     * The value as it is sent to the database (the transformValueToDB of its type adapter, or of the connection). With
     * the context of a construction, the value is the next parameter: the context of the type adapter points at it,
     * with forceTypeCast, and what the adapter writes applies to it; without one, the value is only looked at
     */
    protected transformParamToDB(value: unknown, typeClass: DataTypeClass, context?: SqlBuildContext, forceTypeCast: boolean = false): unknown {
        const adapterContext = this.typeAdapterContextOf(context)
        if (context) {
            const index = context.params.length
            adapterContext.prepareParam(context.queryContext.paramAt(index), index, forceTypeCast, typeClass, sqlDataTypeOf(typeClass))
        } else {
            adapterContext.prepareParam(undefined, undefined, forceTypeCast, typeClass, sqlDataTypeOf(typeClass))
        }
        try {
            return this.nextTypeAdapter.transformValueToDB(value, adapterContext)
        } catch (e) {
            // The value would be the next parameter: an invalid one tells which of them it is
            if (context && e instanceof TsSqlError && e.errorReason.reason === 'INVALID_VALUE_TO_SEND_TO_DATABASE' && e.errorReason.paramIndex === undefined) {
                e.errorReason.paramIndex = context.params.length
            }
            throw e
        }
    }
    /**
     * The context the type adapters receive: the one of the construction, or the one of the SQL builder for what is
     * not part of one (a value only looked at, a projection, a value read)
     */
    protected typeAdapterContextOf(context?: SqlBuildContext): TypeAdapterContextImpl {
        if (context) {
            let result = context.typeAdapterContext
            if (!result) {
                result = new TypeAdapterContextImpl(this.connectionConfiguration, context.queryContext)
                context.typeAdapterContext = result
            }
            return result
        }
        let result = this.typeAdapterContext
        if (!result) {
            result = new TypeAdapterContextImpl(this.connectionConfiguration)
            this.typeAdapterContext = result
        }
        return result
    }
    /**
     * The value read from the database, converted by the transformValueFromDB of its type adapter or of the connection:
     * read where it leaves the database in output (its requested type is the one its transformProjection requests), or,
     * without output, as it is (its requested type is the original one); read with what its column of the result, when
     * given, already resolved. See README.md, "The context of the type adapters", for the context of the reading
     */
    transformValueFromDB(value: unknown, valueSource: AnyValueSource, output: ProjectionOutput | undefined, column?: QueryResultColumnImpl): unknown {
        if (this.readingValue) {
            return this.transformValueFromDBWith(new TypeAdapterContextImpl(this.connectionConfiguration), value, valueSource, output, column)
        }
        let context = this.typeAdapterReadContext
        if (!context) {
            context = new TypeAdapterContextImpl(this.connectionConfiguration)
            this.typeAdapterReadContext = context
        }
        this.readingValue = true
        try {
            return this.transformValueFromDBWith(context, value, valueSource, output, column)
        } finally {
            this.readingValue = false
        }
    }
    private transformValueFromDBWith(
        context: TypeAdapterContextImpl,
        value: unknown,
        valueSource: AnyValueSource,
        output: ProjectionOutput | undefined,
        column: QueryResultColumnImpl | undefined,
    ): unknown {
        const typeClass = classOf(asNodeValueSource(valueSource))
        context.prepareRead(typeClass, sqlDataTypeOf(typeClass), output ? this : undefined, valueSource, output ?? 'resultColumn', column)
        return this.nextTypeAdapter.transformValueFromDB(value, context)
    }
    protected appendParam(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        // What the library knows of the parameter, for the query runner. Its value was transformed with the context of
        // the type adapter pointing at it, which then holds the type requested for it and whether the database receives
        // its type (forceTypeCast), which the type adapter can change, and what the adapter kept of it; a value added
        // without that is prepared here with its type and the forceTypeCast of the position
        const index = context.params.length
        const paramContext = context.queryContext.paramAt(index)
        const adapterContext = this.typeAdapterContextOf(context)
        if (adapterContext.index !== index) {
            adapterContext.prepareParam(paramContext, index, forceTypeCast, typeClass, sqlDataTypeOf(typeClass))
        }
        if (context.assigningValueToColumn) {
            paramContext.isValueForColumn = true
        }
        // The query runner writes the type of the parameter in the placeholder, or sends it with the parameter, when
        // forceTypeCast; it reads the rest from the context of the parameter
        let placeholder = this.queryRunner.addParam(context.params, value, paramContext.requestedType, context.queryContext)
        adapterContext.valueSentToDB = value
        adapterContext.startPlaceholder(typeClass)
        placeholder = this.nextTypeAdapter.transformPlaceholder(placeholder, adapterContext)
        adapterContext.clearParam()
        return placeholder
    }
    /**
     * Adds an out parameter of the query that receives the value, with what the library knows of it for the query
     * runner: the original type of the value, and as the type requested, the one the transformProjection of the value
     * requests for output, or without output (the value isn't converted) the original one
     */
    protected addOutParam(context: SqlBuildContext, name: string, value: AnyValueSource, output: ProjectionOutput | undefined): string {
        const paramContext = context.queryContext.paramAt(context.params.length)
        const nodeValueSource = asNodeValueSource(value)
        paramContext.setOriginalType(unadaptedClassOf(classOf(nodeValueSource)))
        // The SQL data type of the column; the requested one, the one its transformProjection requests
        paramContext.setOriginalSqlDataType(sqlDataTypeOf(classOf(nodeValueSource)))
        if (output) {
            this.resolveRequestedTypeOfProjection(value, output, paramContext)
        }
        paramContext.forceTypeCast = false
        return this.queryRunner.addOutParam(context.params, name, paramContext.requestedType, context.queryContext)
    }
    protected appendConditionParam(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this.appendParam(value, context, typeClass, forceTypeCast)
    }
    protected appendColumnAlias(name: string, context: SqlBuildContext): string {
        if (!this.quoteColumnAliasToKeepItsCase()) {
            return this.escape(name, true)
        }
        if (this.isQuotedIdentifier(name)) {
            // Already quoted by the user, the way the database quotes one
            return name
        }
        if (!context.withGeneratedFinished || context.aggregateArrayWrapped) {
            // Not quoted in the with clause, nor in the query that wraps an aggregated array
            return this.escape(name, true)
        }
        return this.appendColumnAliasKeepingItsCase(name)
    }
    /**
     * The alias of a column of the select list (or the returning) of the outermost query, at that index: the one
     * addResultColumn gave it (see README.md, "The aliases of the result columns")
     */
    protected appendResultColumnAlias(index: number, name: string, context: SqlBuildContext): string {
        const declared = this.writesTheDeclaredAlias(name, context) ? context.resultColumnAliasAt(index, name) : undefined
        return declared ?? this.appendColumnAlias(name, context)
    }
    /** The alias of a column of the result of the outermost query referred to by its name, like in its order by */
    protected appendResultColumnAliasOf(name: string, context: SqlBuildContext): string {
        const declared = this.writesTheDeclaredAlias(name, context) ? context.resultColumnAliasOf(name) : undefined
        return declared ?? this.appendColumnAlias(name, context)
    }
    /** Not in a with clause, nor in the query that wraps an aggregated array, nor a name the user already quoted */
    private writesTheDeclaredAlias(name: string, context: SqlBuildContext): boolean {
        return context.withGeneratedFinished && !context.aggregateArrayWrapped && !(this.quoteColumnAliasToKeepItsCase() && this.isQuotedIdentifier(name))
    }
    resultColumnAlias(name: string): string {
        if (!this.quoteColumnAliasToKeepItsCase()) {
            return this.escape(name, true)
        }
        if (this.isQuotedIdentifier(name)) {
            return name
        }
        return this.appendColumnAliasKeepingItsCase(name)
    }
    declareResultColumns(columns: QueryColumns | undefined, context: SqlBuildContext): void {
        const queryContext = context.queryContext
        const declared = queryContext.startResultColumns()
        queryContext.resultColumnAliasWriter = this
        if (!columns) {
            return
        }
        const flat: FlatQueryColumns = {}
        flattenQueryColumns(columns, flat, '')
        const aliases: string[] = []
        let index = 0
        for (const path in flat) {
            const valueSource = flat[path]!
            const column = queryContext.resultColumnAt(index, path, unadaptedClassOf(classOf(asNodeValueSource(valueSource))))
            this.resolveResultColumn(valueSource, column)
            aliases.push(this.queryRunner.addResultColumn(this.resultColumnKey(path), column.requestedType, queryContext))
            index++
        }
        context.resultColumns = declared
        context.resultColumnAliases = aliases
    }
    /** The database changes the case of an alias that isn't quoted (PostgreSQL lowers it, Oracle uppers it) */
    protected quoteColumnAliasToKeepItsCase(): boolean {
        return false
    }
    /** The alias of a column, written to keep its case (see `quoteColumnAliasToKeepItsCase`) */
    protected appendColumnAliasKeepingItsCase(name: string): string {
        return this.forceAsIdentifier(name)
    }
    // The key of a column in a row returned by the database, for the databases that don't keep the whole alias
    resultColumnKey(name: string): string {
        return name
    }
    protected appendColumnValue(value: AnyValueSource, context: SqlBuildContext, isOutermostQuery: boolean): string {
        const sql = this.appendSql(nodeOf(value), context, false)
        // See README.md, "Aggregated arrays"
        if (isOutermostQuery && isValueSource(value) && isJsonDocumentSql(classOf(asNodeValueSource(value)))) {
            return this.finalizeAggregatedArrayResult(sql)
        }
        return sql
    }
    protected finalizeAggregatedArrayResult(sql: string): string {
        return sql
    }
    /**
     * A column of the result of the outermost query (also of the returning of an insert, an update or a delete), as it
     * leaves the database: the `transformProjection` of the type adapter of the value, or the conversion of the library.
     * The column keeps its SQL in the group by, the having and the order by, which compare and order the value, not its
     * converted form.
     */
    protected appendResultColumnProjection(value: AnyValueSource, sql: string, context: SqlBuildContext): string {
        if (!isValueSource(value)) {
            return sql
        }
        return this.appendResultColumnProjectionOfValueSource(value, sql, context)
    }
    /** `appendResultColumnProjection` of a value already known to be a value source */
    protected appendResultColumnProjectionOfValueSource(value: AnyValueSource, sql: string, context: SqlBuildContext): string {
        return this.appendValueSourceProjection(value, sql, 'resultColumn', sql ? context : undefined)
    }
    /**
     * A value inside the JSON of an aggregated array, as the JSON function of the database receives it: the
     * `transformProjection` of the type adapter of the value, or the conversion of the library. A converted value is
     * the SQL of a value of any type the JSON function takes, whose text transformValueFromDB receives (as a string in
     * the JSON SQL Server's library writes). The leaf of an aggregated array is written
     * outside the select whose distinct, order by and limit compare and order the value: in the aggregate over the
     * wrapped select (`a_N_.<prop>`), or in an aggregate without them (MariaDB orders inside the aggregate by the
     * expression of the column, not by the leaf). `ofWrapper` says the value is read from the select it wraps (`a_N_`).
     */
    protected appendAggregatedArrayValueProjection(value: AnyValueSource, sql: string, context?: SqlBuildContext, _ofWrapper?: boolean): string {
        return this.appendValueProjection(value, sql, 'aggregatedArrayValue', context)
    }
    /** The value inside the JSON of an aggregated array is converted (`appendAggregatedArrayValueProjection` changes it) */
    protected isConvertedAggregatedArrayValue(value: AnyValueSource): boolean {
        return this.appendAggregatedArrayValueProjection(value, '') !== ''
    }
    /**
     * The value inside the JSON of an aggregated array is converted, and its converted SQL doesn't compare like the
     * value (its `comparison` is `'none'`)
     */
    protected needsTheValueOfAggregatedArrayValueToCompare(value: AnyValueSource): boolean {
        return this.isConvertedAggregatedArrayValue(value) && this.projectionComparison(value, 'aggregatedArrayValue') === 'none'
    }
    /**
     * The value inside the JSON of an aggregated array is converted, and its converted SQL doesn't order like the
     * value (its `comparison` isn't `'value'`)
     */
    protected needsTheValueOfAggregatedArrayValueToOrder(value: AnyValueSource): boolean {
        return this.isConvertedAggregatedArrayValue(value) && this.projectionComparison(value, 'aggregatedArrayValue') !== 'value'
    }
    /**
     * How the SQL of `appendValueProjection` compares with the value, as the `transformProjection` of the type adapter
     * of the value, or of the connection, says in its context for `output`
     */
    private projectionComparison(value: AnyValueSource, output: ProjectionOutput): ProjectionComparison {
        if (!isValueSource(value)) {
            return 'value'
        }
        this.appendValueProjection(value, '', output)
        return this.typeAdapterContextOf(undefined).comparison
    }
    /**
     * Writes in `into` the type of the value the SQL of `appendValueProjection` gives for `output`: the one its
     * `transformProjection` requests when it converts the value, otherwise the original one; and the SQL data type it
     * requests, also when it doesn't convert the SQL
     */
    resolveRequestedTypeOfProjection(value: AnyValueSource, output: ProjectionOutput, into: QueryValueImpl): void {
        const adapterContext = this.typeAdapterContextOf(undefined)
        if (this.appendValueProjection(value, '', output) === '') {
            into.requestedType = into.originalType
            into.requestedSqlDataType = adapterContext.requestedSqlDataType
        } else {
            adapterContext.copyRequestedTypeTo(into)
        }
    }
    resolveResultColumn(value: AnyValueSource, column: QueryResultColumnImpl): void {
        const nodeValueSource = asNodeValueSource(value)
        const adapterContext = this.typeAdapterContextOf(undefined)
        const sqlDataType = sqlDataTypeOf(classOf(nodeValueSource))
        adapterContext.prepareProjection(classOf(nodeValueSource), sqlDataType, 'resultColumn', undefined, column)
        // Not converted, the value leaves the database as its original type
        column.requestedType = this.nextTypeAdapter.transformProjection('', adapterContext) === '' ? column.originalType : adapterContext.requestedType
        column.setSqlDataTypes(sqlDataType, adapterContext.requestedSqlDataType)
        adapterContext.clearParam()
    }
    /**
     * The `transformProjection` of the type adapter of the value, or of the connection, for `output`; its context then
     * holds what it says of the SQL it returns (how it compares, the type of the value it gives). With the context of
     * the construction of a query, what the transformation keeps of the query goes to its context; without it (a call
     * only to learn what the transformation says), it is discarded
     */
    private appendValueProjection(value: AnyValueSource, sql: string, output: ProjectionOutput, context?: SqlBuildContext): string {
        if (!isValueSource(value)) {
            return sql
        }
        return this.appendValueSourceProjection(value, sql, output, context)
    }
    /** `appendValueProjection` of a value already known to be a value source */
    private appendValueSourceProjection(value: AnyValueSource, sql: string, output: ProjectionOutput, context?: SqlBuildContext): string {
        const adapterContext = this.typeAdapterContextOf(undefined)
        const nodeValueSource = asNodeValueSource(value)
        adapterContext.prepareProjection(classOf(nodeValueSource), sqlDataTypeOf(classOf(nodeValueSource)), output, context?.queryContext)
        return this.nextTypeAdapter.transformProjection(sql, adapterContext)
    }
    /**
     * The outermost query must be wrapped in a select that converts its columns (`appendResultColumnProjection`),
     * because the conversion can't be written in the query itself: in the arms of a compound, a conversion would
     * change how the rows are compared, and the order by of the alias of a column would order the converted value.
     * True when a column of the query is converted and its conversion doesn't compare like the value of the other arm
     * (`needsTheValueOfResultColumnToCompareAcrossColumns`), or the order by names a column whose conversion doesn't
     * order like the value (`isOrderByAliasNeedingTheValue`); any other conversion is written in the query itself.
     */
    protected needsResultConversionWrap(query: SelectData, context: SqlBuildContext): boolean {
        const queryColumns = query.columns
        if (!queryColumns) {
            return false
        }
        const columns: FlatQueryColumns = {}
        flattenQueryColumns(queryColumns, columns, '')
        for (const property in columns) {
            if (this.needsTheValueOfResultColumnToCompareAcrossColumns(columns[property]!, context)) {
                return true
            }
        }
        const orderBy = query.orderBy
        if (orderBy) {
            return this.hasOrderByAliasNeedingTheValue(orderBy, query, context)
        }
        return false
    }
    /** A column of the query, given flattened, is converted in the outermost query (`isConvertedResultColumn`) */
    protected hasConvertedResultColumn(columns: FlatQueryColumns, context: SqlBuildContext): boolean {
        for (const property in columns) {
            if (this.isConvertedResultColumn(columns[property]!, context)) {
                return true
            }
        }
        return false
    }
    /**
     * A distinct select must be wrapped in a select that converts its columns: the distinct of the select itself would
     * compare the converted SQL of a column whose conversion doesn't compare like the value
     * (`needsTheValueOfResultColumnToCompare`, a distinct compares the values of each column with each other, so
     * `'columnEquality'` doesn't need it), or order by the converted SQL of a column named by the order by whose
     * conversion doesn't order like the value (`isOrderByAliasNeedingTheValue`). The distinct is applied to the values,
     * and the wrapper converts them.
     */
    protected needsDistinctConversionWrap(query: SelectData, columns: FlatQueryColumns, context: SqlBuildContext): boolean {
        if (
            query.type !== 'plain' ||
            !query.distinct ||
            query.asInlineAggregatedArrayValue ||
            context.resultConversionDeferred ||
            !this.isCurrentRootQuery(query, context)
        ) {
            return false
        }
        for (const property in columns) {
            if (this.needsTheValueOfResultColumnToCompare(columns[property]!, context)) {
                return true
            }
        }
        const orderBy = query.orderBy
        if (orderBy) {
            return this.hasOrderByAliasNeedingTheValue(orderBy, query, context)
        }
        return false
    }
    /**
     * The distinct of `aggregateAsArrayDistinct` and `aggregateAsArrayOfOneColumnDistinct` is inside the JSON function
     * of the database, which compares what goes in the JSON: a value converted by a conversion that doesn't compare
     * like the value (`needsTheValueOfAggregatedArrayValueToCompare`) would be compared as its converted SQL. When the
     * aggregate is the only column of a select that isn't grouped (one row, over every row of the from), the select is
     * written as the aggregate, without the distinct, over a select of the distinct values
     * (`select json_agg(<converted a_N_.result>) from (select distinct <value> as result from ...) a_N_`). Undefined
     * when that isn't the case, and the distinct stays inside the aggregate.
     */
    protected getDistinctAggregatedArrayToWrap(
        query: SelectData,
        columns: FlatQueryColumns,
    ): { property: string; aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource } | undefined {
        if (query.type !== 'plain' || query.asInlineAggregatedArrayValue || query.groupBy.length > 0 || query.having || query.orderBy) {
            return undefined
        }
        const customization = query.customization
        if (
            customization &&
            (customization.afterSelectKeyword ||
                customization.beforeColumns ||
                customization.customWindow ||
                customization.beforeOrderByItems ||
                customization.afterOrderByItems)
        ) {
            return undefined
        }
        let property: string | undefined
        for (const name in columns) {
            if (property !== undefined) {
                return undefined
            }
            property = name
        }
        if (property === undefined) {
            return undefined
        }
        const column = columns[property]
        if (!isAggregateValueAsArray(column)) {
            return undefined
        }
        const node = column[impl]
        if (!node.distinct || node.notAllowedError !== undefined) {
            return undefined
        }
        const aggregatedArrayColumns = node.aggregatedArray.columns
        const values: FlatQueryColumns = {}
        if (isValueSource(aggregatedArrayColumns)) {
            values['result'] = aggregatedArrayColumns
        } else {
            flattenQueryColumns(aggregatedArrayColumns, values, '')
        }
        for (const name in values) {
            if (this.needsTheValueOfAggregatedArrayValueToCompare(values[name]!)) {
                return { property, aggregatedArrayColumns }
            }
        }
        return undefined
    }
    /** The columns of the select of the distinct values of an aggregated array (`getDistinctAggregatedArrayToWrap`) */
    protected appendDistinctAggregatedArrayValues(aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource, context: SqlBuildContext): string {
        if (isValueSource(aggregatedArrayColumns)) {
            return this.appendColumnValue(aggregatedArrayColumns, context, false) + ' as ' + this.appendColumnAlias('result', context)
        }
        const values: FlatQueryColumns = {}
        flattenQueryColumns(aggregatedArrayColumns, values, '')
        let result = ''
        for (const name in values) {
            if (result) {
                result += ', '
            }
            result += this.appendColumnValue(values[name]!, context, false) + ' as ' + this.appendColumnAlias(name, context)
        }
        return result
    }
    /**
     * The columns of the select that wraps a query to convert them (`needsResultConversionWrap`), read from the
     * wrapped query, whose alias is `wrapperAlias`.
     */
    protected appendResultConversionWrapperColumns(query: SelectData, context: SqlBuildContext, wrapperAlias: string): string {
        const columns: FlatQueryColumns = {}
        flattenQueryColumns(query.columns, columns, '')
        const withAllColumns = context.resultConversionWithAllColumns
        let result = ''
        let index = 0
        for (const property in columns) {
            const alias = this.appendResultColumnAlias(index++, property, context)
            if (withAllColumns) {
                if (this.isConvertedResultColumn(columns[property]!, context)) {
                    result +=
                        (result ? ', ' : '') +
                        this.appendResultColumnProjection(
                            columns[property]!,
                            wrapperAlias + '.' + this.appendColumnAlias(this.resultConversionInnerAlias(property), context),
                            context,
                        ) +
                        ' as ' +
                        alias
                }
                continue
            }
            if (result) {
                result += ', '
            }
            result += this.appendResultColumnProjection(columns[property]!, wrapperAlias + '.' + alias, context) + ' as ' + alias
        }
        if (withAllColumns) {
            result += (result ? ', ' : '') + wrapperAlias + '.*'
        }
        return result
    }
    protected fromNoTable() {
        return ''
    }
    /** An entry of the order by needs the value of the column it names (`isOrderByAliasNeedingTheValue`) */
    protected hasOrderByAliasNeedingTheValue(orderBy: OrderByEntry[], query: SelectData, context: SqlBuildContext): boolean {
        for (let i = 0, length = orderBy.length; i < length; i++) {
            if (this.isOrderByAliasNeedingTheValue(orderBy[i]!, query, context)) {
                return true
            }
        }
        return false
    }
    /**
     * The order by names a column of the select that is converted in the outermost query, and its conversion doesn't
     * order like the value (`needsTheValueOfResultColumnToOrder`): a bare alias would order by the converted value
     */
    protected isOrderByAliasNeedingTheValue(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): boolean {
        const expression = entry.expression
        if (typeof expression !== 'string') {
            return false
        }
        const column = getQueryColumn(query.columns, expression)
        return !!column && this.needsTheValueOfResultColumnToOrder(column, context)
    }
}
