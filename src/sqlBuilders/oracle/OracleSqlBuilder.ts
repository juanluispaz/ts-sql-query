import { generatedName } from '../../tables/generatedNames.js'
import { isRequiredOptionality } from '../../typeSystem/valueSource.js'
import { durationFieldsOf } from '../../nodes/durationOfFields.js'
import { dateOfStoredTimesOf } from '../../values/temporal/temporalReference.js'
import type { PlainTemporalConstantFields } from '../../typeSystem/temporalOptions/plainTemporalFields.js'
import type { SelectColumnSql, SqlBuildContext } from '../SqlBuildContext.js'
import { oracleOperationsThatNeedParenthesis } from './oracleOperationsThatNeedParenthesis.js'
import type {
    InsertData,
    SelectData,
    JoinData,
    QueryColumns,
    FlatQueryColumns,
    WithSelectData,
    OrderByEntry,
    SqlOperation,
    UpdateData,
    DeleteData,
} from '../SqlBuilder.js'
import { flattenQueryColumns, queryColumnPosition } from '../../tables/queryColumns.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import { CustomBooleanTypeAdapter } from '../../typeAdapters/TypeAdapter.js'
import { OracleDateAsTimestampTypeAdapter } from './OracleDateAsTimestampTypeAdapter.js'
import { AbstractSqlBuilder } from '../AbstractSqlBuilder.js'
import { durationComputedFrom, operationOptionOf, type PlainTemporalDifferenceSql, type ZonedDurationPartsSql } from '../temporalSql.js'
import type { DurationFieldName } from '../../nodes/durationOfFields.js'
import type { ZonedDisambiguation } from '../../typeSystem/temporalOptions/zonedOptions.js'
import { expectPlainTemporalRoundingMode } from '../../typeSystem/temporalOptions/plainTemporalRounding.js'
import { type DBColumn, getColumnOfObject } from '../../tables/Column.js'
import { columnPathsOf } from '../../tables/columnPaths.js'
import { isColumn, isCondition } from '../../nodes/nodeQuestions.js'
import { asDBColumnValueSource, ColumnNode } from '../../nodes/column.js'
import { NoopNode, type SqlOperation1BaseNode } from '../../nodes/operations.js'
import { asNodeValueSource, ReceiverNode, ValueSourceNode, nodeOf } from '../../nodes/ValueSourceNode.js'
import { isValueSource } from '../../nodes/valueSourceRoot.js'
import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import {
    durationSqlDataTypeOf,
    sqlFamilyOf,
    temporalFieldsOf,
    isBooleanValueSource,
    isLocalDateTimeValueSource,
    isLocalTimeValueSource,
    isUuidValueSource,
} from '../../typeSystem/sqlFamilyQuestions.js'
import { isOracleReservedWord } from './oracleReservedWords.js'
import type { AnyValueSource } from '../../typeSystem/valueSource.js'
import { classOf, classOfPart, sqlDataTypeOf, sqlDataTypeOfPart, typeAdapterOfValueSource } from '../../nodes/adaptedTypeClass.js'
import { isZeroDuration } from '../../values/temporal/durationValues.js'
import { oracleUtcOfInstantOfUtc } from './oracleInstantSql.js'
import { plainTemporalDifferenceOf } from '../../typeSystem/temporalOptions/plainTemporalDifference.js'
import { isPlainTemporalClass } from '../../queryRunners/plainTemporalValues.js'
import { registeredDataType } from '../../typeSystem/dataTypeRegistry.js'
import { isAggregatedArrayClass, isPlainDateTimeClass, isStringClass, isZonedDateTimeClass } from '../../typeSystem/familyQuestions.js'
import { isZonedDateTimeValue } from '../../values/temporal/instantValues.js'
import { zonedDateTimeText } from '../../values/temporal/plainDateTimeText.js'
import { arithmeticOperandClassOf } from '../../typeSystem/dataTypeClasses.js'
import { tableOrViewImplOf } from '../../tables/TableOrViewImpl.js'
import type { AnyTableOrView } from '../../tables/TableOrViewLike.js'
import { SqlPart } from '../../nodes/queryPart.js'
import {
    type GroupByTermsInApply,
    appendOuterApplies,
    columnOfTheTermInApply,
    groupByTermsInApplyOf,
    isBooleanPart,
    termsInApplySeenFrom,
} from '../groupByTermsInApply.js'
import { impl } from '../../nodes/impl.js'
import { ConstNode } from '../../nodes/constants.js'
import type { database } from '../../vocabulary/marks.js'
import type { ConnectionConfiguration } from '../../queryRunners/QueryRunner.js'
import { valueForMessage } from '../../errors/valueForMessage.js'

// A run of the characters of a name without quotes, with the dots between the parts of a name: `$` and `#`
// (`V$SESSION`, `T#1`) and the `@` of a database link (`emp@remote`). Each part starts with a letter (see plainIdentifier)
const unquotedNameRun = /(?:\p{L}[\p{L}\p{M}\p{N}_$#]*|[.@])+/uy
const collationName = /^[\p{L}\p{N}_$#]+$/u
// A name without quotes starts with a letter: `_x` is rejected (ORA-00911)
const plainIdentifier = /^[a-zA-Z][a-zA-Z0-9_]*$/

/** What the connection of Oracle gives its SQL builder */
interface OracleSqlBuilderConfiguration extends ConnectionConfiguration {
    readonly uuidStrategy?: 'string' | 'string as sent' | 'custom-functions' | 'built-in'
}

export class OracleSqlBuilder extends AbstractSqlBuilder<OracleSqlBuilderConfiguration> {
    // Oracle truncates a fractional scale of round
    protected override roundnTruncatesTheScale(): boolean {
        return true
    }
    declare [database]: 'oracle'
    /** The terms of the group by of the select being written that go in an outer apply (GROUPING.md, "A select in the group by") */
    private groupByTermsInApply: GroupByTermsInApply | undefined

    constructor() {
        super()
        this.groupByTermsInApply = undefined
    }
    protected override buildSelectWithColumnsInfo(
        query: SelectData,
        context: SqlBuildContext,
        columnsForInsert: { [name: string]: DBColumn | undefined },
        isOutermostQuery: boolean,
    ): string {
        // ORA-22818: subquery expressions not allowed here
        const around = this.groupByTermsInApply
        if (query.type === 'compound' || (query.groupBy.length <= 0 && around === undefined)) {
            return super.buildSelectWithColumnsInfo(query, context, columnsForInsert, isOutermostQuery)
        }
        const outer = around && termsInApplySeenFrom(around, query, this)
        const terms = groupByTermsInApplyOf(query, this, outer, context) ?? outer
        if (terms === around) {
            return super.buildSelectWithColumnsInfo(query, context, columnsForInsert, isOutermostQuery)
        }
        this.groupByTermsInApply = terms
        try {
            return super.buildSelectWithColumnsInfo(query, context, columnsForInsert, isOutermostQuery)
        } finally {
            this.groupByTermsInApply = around
        }
    }
    protected override buildFromJoins(
        tables: AnyTableOrView[] | undefined,
        joins: JoinData[] | undefined,
        requiredTablesOrViews: Set<AnyTableOrView> | undefined,
        context: SqlBuildContext,
    ): string {
        const terms = this.groupByTermsInApply
        if (terms === undefined || tables !== terms.query.tablesOrViews) {
            return super.buildFromJoins(tables, joins, requiredTablesOrViews, context)
        }
        // The from of the select with the outer applies: there, and in them, the terms are written as they are
        this.groupByTermsInApply = terms.outer
        const result = super.buildFromJoins(tables, joins, requiredTablesOrViews, context) + appendOuterApplies(terms, this, context, ' from dual', ' ')
        this.groupByTermsInApply = terms
        return result
    }
    protected override parenthesisedOperations() {
        return oracleOperationsThatNeedParenthesis
    }

    override cot(context: SqlBuildContext, valueSource: SqlPart): string {
        // Oracle has no COT (ORA-00904)
        return '1 / tan(' + this.appendSql(valueSource, context, false) + ')'
    }

    protected override appendGroupBySelectColumn(
        _entry: AnyValueSource,
        selectColumn: SelectColumnSql,
        _context: SqlBuildContext,
        _isOutermostQuery: boolean,
    ): string {
        // Neither the alias (resolved against the columns of the from first) nor the position (it needs
        // group_by_position_enabled) are safe: the same SQL as the select list, with the same placeholders (bound by
        // name, every occurrence takes the same value), is the same expression for Oracle
        return selectColumn.sql
    }
    protected override usesInsertSupportWith(): boolean {
        return false
    }
    /** Oracle before 23 has no from in an update nor using in a delete */
    private changesTheRowsOfASelect(others: readonly AnyTableOrView[] | undefined, joins: readonly JoinData[] | undefined): boolean {
        if (this.connectionConfiguration.compatibilityVersion >= 23_000_000) {
            return false
        }
        return (others !== undefined && others.length > 0) || (joins !== undefined && joins.length > 0)
    }
    /** The rows of the table of an update or a delete, with the other tables it reads */
    private rowsOfTheTable(
        table: AnyTableOrView,
        others: readonly AnyTableOrView[] | undefined,
        joins: JoinData[] | undefined,
        context: SqlBuildContext,
    ): string {
        return this.buildFromJoins(others ? [table, ...others] : [table], joins, undefined, context)
    }
    private rowidOf(table: AnyTableOrView, context: SqlBuildContext): string {
        const tableImpl = tableOrViewImplOf(table)
        return (tableImpl.as ? this.escapedTableOrViewAlias(tableImpl, tableImpl.as) : this.escapedTableOrViewName(tableImpl, context)) + '.rowid'
    }
    protected override buildDeleteUsing(query: DeleteData, context: SqlBuildContext): string {
        if (!this.changesTheRowsOfASelect(query.using, query.joins)) {
            return super.buildDeleteUsing(query, context)
        }
        return ' where rowid in (select ' + this.rowidOf(query.table, context) + ' from ' + this.rowsOfTheTable(query.table, query.using, query.joins, context)
    }
    protected override buildDeleteAfterWhere(query: DeleteData): string {
        return this.changesTheRowsOfASelect(query.using, query.joins) ? ')' : ''
    }
    override buildUpdate(query: UpdateData, context: SqlBuildContext): string {
        if (this.changesTheRowsOfASelect(query.froms, query.joins)) {
            return this.buildUpdateAsMerge(query, context)
        }
        return super.buildUpdate(query, context)
    }
    /** An update with from as a merge of the table with the select of its rows and of the values that come from the other tables */
    private buildUpdateAsMerge(query: UpdateData, context: SqlBuildContext): string {
        this.ensureRootQuery(query, context)
        const oldSafeTableOrView = context.safeTableOrView
        const oldFakeNameOf = context.fakeNamesOf
        context.fakeNamesOf = undefined
        this.setSafeTableOrView(context, undefined)

        const table = query.table
        const customization = query.customization
        const rowid = this.rowidOf(table, context)
        const alias = this.newGeneratedName('merge', context)
        let result = ''
        if (customization && customization.beforeQuery) {
            result += this.appendRawFragment(customization.beforeQuery, context) + ' '
        }
        result += 'merge '
        if (customization && customization.afterUpdateKeyword) {
            result += this.appendRawFragment(customization.afterUpdateKeyword, context) + ' '
        }
        result +=
            'into ' +
            this.appendTableOrViewName(table, context) +
            ' using (' +
            this.buildWith(query, context) +
            'select ' +
            rowid +
            ' as ' +
            this.generatedName('rowid')
        const assignments = this.updateAssignmentsOf(query)
        // The parameters go in the order of the text: the ones of the select first
        for (let i = 0, length = assignments.length; i < length; i++) {
            const { property, column, value } = assignments[i]!
            if (isValueSource(value)) {
                result += ', ' + this.appendSetValue(property, undefined, column, value, context) + ' as ' + this.escape(generatedName('value', i + 1), true)
            }
        }
        result += ' from ' + this.rowsOfTheTable(table, query.froms, query.joins, context)
        const whereCondition = query.where ? this.appendConditionSql(query.where, context, false) : ''
        if (whereCondition) {
            result += ' where ' + whereCondition
        } else if (!query.allowNoWhere) {
            throw new TsSqlProcessingError({ reason: 'MISSING_WHERE' }, 'No where defined for the update operation')
        }
        result += ') ' + alias + ' on (' + rowid + ' = ' + alias + '.' + this.generatedName('rowid') + ') when matched then update set '
        for (let i = 0, length = assignments.length; i < length; i++) {
            const { property, column, value } = assignments[i]!
            result += (i > 0 ? ', ' : '') + this.appendColumnNameForUpdate(column, context) + ' = '
            result += isValueSource(value)
                ? alias + '.' + this.escape(generatedName('value', i + 1), true)
                : this.appendSetValue(property, undefined, column, value, context)
        }
        result += this.buildUpdateReturning(query, context)
        if (customization && customization.afterQuery) {
            result += ' ' + this.appendRawFragment(customization.afterQuery, context)
        }
        this.setSafeTableOrView(context, oldSafeTableOrView)
        context.fakeNamesOf = oldFakeNameOf
        this.resetRootQuery(query, context)
        return result
    }
    // In an `update … from` (Oracle 23ai), a column of the set whose name is also a column of another table of the from
    // is `ORA-00918: column ambiguously specified`, where the other databases take the target: with a from or joins
    // (no safe table) it is qualified with the target or its alias
    protected override appendColumnNameForUpdate(column: DBColumn, context: SqlBuildContext) {
        const nodeColumn = asDBColumnValueSource(column)
        if (context.safeTableOrView === undefined) {
            const tableOrView = nodeColumn[impl].tableOrView
            const tableOrViewImpl = tableOrViewImplOf(tableOrView)
            const qualifier = tableOrViewImpl.as ? this.escape(tableOrViewImpl.as, true) : this.escapedTableOrViewName(tableOrViewImpl, context)
            return qualifier + '.' + this.escapedColumnName(nodeColumn)
        }
        return this.escapedColumnName(nodeColumn)
    }
    /** The function of the library that concatenates giving null for a null operand, with libraryFunctions installed */
    private oracleConcatFunction(): string | undefined {
        return this.libraryFunctionsInstalled() ? 'tsq_string_util.concat_strict' : undefined
    }
    protected getUuidStrategy(): 'string' | 'custom-functions' | 'built-in' {
        // 'string as sent' stores a uuid as 'string' does; only the connection reads it otherwise
        const strategy = this.connectionConfiguration.uuidStrategy
        return strategy === 'string as sent' ? 'string' : strategy || 'built-in'
    }
    /**
     * The functions that convert a uuid to its RAW(16) and back: Oracle's own UUID_TO_RAW and RAW_TO_UUID (from 23.9,
     * version 4 uuids only) with 'built-in', the ones of the library with 'custom-functions' (any version, any Oracle)
     */
    private uuidToRawFunction(): string {
        return this.getUuidStrategy() === 'custom-functions' ? 'tsq_uuid_to_raw' : 'uuid_to_raw'
    }
    private rawToUuidFunction(): string {
        return this.getUuidStrategy() === 'custom-functions' ? 'tsq_raw_to_uuid' : 'raw_to_uuid'
    }
    private uuidUsesRawFunctions(): boolean {
        const strategy = this.getUuidStrategy()
        return strategy === 'custom-functions' || strategy === 'built-in'
    }
    // `concat` and null: OPERATIONS.md, "Oracle: `concat` and null"
    protected override needsParenthesis(value: SqlPart): boolean {
        if (this.oracleConcatFunction() && value.operationName() === 'concat') {
            return false
        }
        return super.needsParenthesis(value)
    }
    protected override needsParenthesisExcluding(value: SqlPart, excluding: keyof SqlOperation): boolean {
        if (this.oracleConcatFunction() && value.operationName() === 'concat') {
            return false
        }
        return super.needsParenthesisExcluding(value, excluding)
    }
    protected override concatSql(left: string, right: string): string {
        const concatFunction = this.oracleConcatFunction()
        if (concatFunction) {
            return concatFunction + '(' + left + ', ' + right + ')'
        }
        return super.concatSql(left, right)
    }
    override concat(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // An empty text is null here: written, it would poison the concatenation of the other modes. It adds nothing.
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this.appendSqlParenthesisExcluding(valueSource, context, 'concat', false)
        }
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(valueSource)) {
            return this.appendValueParenthesisExcluding(value, context, typeClass, 'concat', false)
        }
        const configuration = this.connectionConfiguration
        if (this.oracleConcatFunction() || configuration.ignoreNullInConcat) {
            return super.concat(context, valueSource, value, typeClass)
        }
        if (this.concatChainIsNull(valueSource, value, false)) {
            // The chain already holds a null: the concatenation is null
            return this.asNullValue(context, typeClass)
        }
        const nullCheck = this.appendConcatNullCheck(context, valueSource, value, false)
        if (!nullCheck) {
            return super.concat(context, valueSource, value, typeClass)
        }
        return 'case when ' + nullCheck + ' then null else ' + (this.concatChainSql(context, valueSource, value, false, typeClass) || "''") + ' end'
    }
    private concatChainIsNull(valueSource: SqlPart, value: unknown, dropValue: boolean): boolean {
        if (this.isConcatOfOneOperand(valueSource)) {
            if (this.concatChainIsNull(valueSource.receiver, valueSource.value, this.concatChainDropsValue(valueSource))) {
                return true
            }
        } else if (this.isNullValue(valueSource)) {
            return true
        }
        if (dropValue) {
            return false
        }
        if (this.isConcatOfOneOperand(value)) {
            return this.concatChainIsNull(value.receiver, value.value, this.concatChainDropsValue(value))
        }
        return this.isNullValue(value)
    }
    private appendConcatNullCheck(context: SqlBuildContext, valueSource: SqlPart, value: unknown, dropValue: boolean): string {
        let left: string
        if (this.isConcatOfOneOperand(valueSource)) {
            left = this.appendConcatNullCheck(context, valueSource.receiver, valueSource.value, this.concatChainDropsValue(valueSource))
        } else if (this.canBeNullWhenTheQueryRuns(valueSource)) {
            left = this.isNull(context, valueSource)
        } else {
            left = ''
        }
        if (dropValue) {
            return left
        }
        let right: string
        if (this.isConcatOfOneOperand(value)) {
            right = this.appendConcatNullCheck(context, value.receiver, value.value, this.concatChainDropsValue(value))
        } else if (value instanceof SqlPart && this.canBeNullWhenTheQueryRuns(value)) {
            right = this.isNull(context, value)
        } else {
            right = ''
        }
        if (!left) {
            return right
        }
        if (!right) {
            return left
        }
        return left + ' or ' + right
    }
    private concatChainSql(context: SqlBuildContext, valueSource: SqlPart, value: unknown, dropValue: boolean, typeClass: DataTypeClass): string {
        let left: string
        if (this.isConcatOfOneOperand(valueSource)) {
            left = this.concatChainSql(context, valueSource.receiver, valueSource.value, this.concatChainDropsValue(valueSource), typeClass)
        } else if (this.isEmptyTextKnownWhenTheQueryIsBuilt(valueSource)) {
            left = ''
        } else {
            left = this.appendSqlParenthesisExcluding(valueSource, context, 'concat', false)
        }
        if (dropValue) {
            return left
        }
        let right: string
        if (this.isConcatOfOneOperand(value)) {
            right = this.concatChainSql(context, value.receiver, value.value, this.concatChainDropsValue(value), typeClass)
        } else {
            // The receiver of a concatenation is always a node, which has a class: typeClass, the class of the whole
            // concatenation, is there only for the type of classOfPart and is never used
            right = this.appendValueParenthesisExcluding(value, context, classOfPart(valueSource) ?? typeClass, 'concat', false)
        }
        if (!left) {
            return right
        }
        if (!right) {
            return left
        }
        return this.concatSql(left, right)
    }
    private concatChainDropsValue(node: SqlOperation1BaseNode): boolean {
        return this.concatIgnoresItsOperand(node) || this.isEmptyTextKnownWhenTheQueryIsBuilt(node.value)
    }
    /**
     * Oracle's `||` already ignores a null operand: the base form without its `coalesce` ('' is null here anyway)
     */
    protected override appendConcatIgnoringNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const left = this.isEmptyTextKnownWhenTheQueryIsBuilt(valueSource)
            ? "''"
            : this.appendSqlParenthesisExcluding(valueSource, context, 'concatIgnoringNull', false)
        const right = this.isEmptyTextKnownWhenTheQueryIsBuilt(value)
            ? "''"
            : this.appendValueParenthesisExcluding(value, context, typeClass, 'concatIgnoringNull', false)
        return left + ' || ' + right
    }
    protected override likePatternStartingWith(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const concatFunction = this.oracleConcatFunction()
        if (concatFunction) {
            const term = this.escapeLikeWildcard(value, context, typeClass, false)
            const sql = concatFunction + '(' + term + ", '%')"
            return fold ? 'lower(' + sql + ')' : sql
        }
        if (this.connectionConfiguration.ignoreNullInConcat || !this.isOptionalValue(value)) {
            return super.likePatternStartingWith(context, value, typeClass, fold)
        }
        return this.poisonAffixPattern(context, value, typeClass, fold, '', " || '%'")
    }
    protected override likePatternEndingWith(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const concatFunction = this.oracleConcatFunction()
        if (concatFunction) {
            const term = this.escapeLikeWildcard(value, context, typeClass, false)
            const sql = concatFunction + "('%', " + term + ')'
            return fold ? 'lower(' + sql + ')' : sql
        }
        if (this.connectionConfiguration.ignoreNullInConcat || !this.isOptionalValue(value)) {
            return super.likePatternEndingWith(context, value, typeClass, fold)
        }
        return this.poisonAffixPattern(context, value, typeClass, fold, "'%' || ", '')
    }
    protected override likePatternContaining(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const concatFunction = this.oracleConcatFunction()
        if (concatFunction) {
            // The function is binary, so gluing both wildcards nests: `f(f('%', term), '%')`.
            const term = this.escapeLikeWildcard(value, context, typeClass, false)
            const sql = concatFunction + '(' + concatFunction + "('%', " + term + "), '%')"
            return fold ? 'lower(' + sql + ')' : sql
        }
        if (this.connectionConfiguration.ignoreNullInConcat || !this.isOptionalValue(value)) {
            return super.likePatternContaining(context, value, typeClass, fold)
        }
        return this.poisonAffixPattern(context, value, typeClass, fold, "'%' || ", " || '%'")
    }
    private poisonAffixPattern(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean, before: string, after: string): string {
        const check = this.escapeLikeWildcard(value, context, typeClass, false)
        const term = this.escapeLikeWildcard(value, context, typeClass, false)
        const sql = 'case when ' + check + ' is null then null else ' + before + term + after + ' end'
        return fold ? 'lower(' + sql + ')' : '(' + sql + ')'
    }
    protected override replaceText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        // Oracle's `REPLACE` follows the collation of the session, so on a case-insensitive one (`NLS_COMP=LINGUISTIC`
        // and a CI sort) `replaceAll` would replace the other case too: `replaceCollation` (binary by default) is forced
        // on the operands of the match, and the result goes back to `USING_NLS_COMP`. An empty `replaceCollation` writes
        // the native `replace`
        const collation = this.connectionConfiguration.replaceCollation
        if (!collation) {
            return super.replaceText(context, valueSource, value, value2, typeClass)
        }
        return (
            'replace(' +
            this.appendSqlParenthesis(valueSource, context, false) +
            ' collate ' +
            this.appendCollationName(collation) +
            ', ' +
            this.appendReplaceFind(value, context, typeClass) +
            ' collate ' +
            this.appendCollationName(collation) +
            ', ' +
            this.appendReplaceOperand(value2, context, typeClass) +
            ') collate USING_NLS_COMP'
        )
    }
    protected override replaceTextInsensitive(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        value2: unknown,
        typeClass: DataTypeClass,
    ): string {
        // A CI collation is forced on the operands of the match: `insensitiveCollation`, or else
        // `replaceInsensitiveCollation` (`BINARY_CI` by default: Oracle's default is case-sensitive). `''` in either
        // writes the bare `replace`, with the collation of the session. The result goes back to `USING_NLS_COMP`
        let collation = this.connectionConfiguration.insensitiveCollation
        if (collation === undefined) {
            collation = this.connectionConfiguration.replaceInsensitiveCollation
        }
        if (!collation) {
            return super.replaceText(context, valueSource, value, value2, typeClass)
        }
        return (
            'replace(' +
            this.appendSqlParenthesis(valueSource, context, false) +
            ' collate ' +
            this.appendCollationName(collation) +
            ', ' +
            this.appendReplaceFind(value, context, typeClass) +
            ' collate ' +
            this.appendCollationName(collation) +
            ', ' +
            this.appendReplaceOperand(value2, context, typeClass) +
            ') collate USING_NLS_COMP'
        )
    }
    private appendReplaceFind(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return "''"
        }
        return this.appendValueParenthesis(value, context, typeClass, false)
    }
    /**
     * Oracle's replace gives the text for a null text to look for, and deletes each match for a null replacement (a null
     * text is an empty one there). By default (`ignoreNullInConcat` false) a null of the text to look for or of the
     * replacement gives null, as on the other databases: a `case` checks the ones that can be null when the query runs.
     * Not a function of the library: it would lose the collation forced on the operands.
     */
    protected override replaceAllOrEmptyFind(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        value2: unknown,
        typeClass: DataTypeClass,
        insensitive: boolean,
    ): string {
        if (this.connectionConfiguration.ignoreNullInConcat) {
            return super.replaceAllOrEmptyFind(context, valueSource, value, value2, typeClass, insensitive)
        }
        if (this.isNullValue(value) || this.isNullValue(value2)) {
            return this.asNullValue(context, typeClass)
        }
        let nullCheck = ''
        if (value instanceof SqlPart && this.canBeNullWhenTheQueryRuns(value)) {
            nullCheck = this.isNull(context, value)
        }
        if (value2 instanceof SqlPart && this.canBeNullWhenTheQueryRuns(value2)) {
            const check = this.isNull(context, value2)
            nullCheck = nullCheck ? nullCheck + ' or ' + check : check
        }
        const sql = super.replaceAllOrEmptyFind(context, valueSource, value, value2, typeClass, insensitive)
        if (!nullCheck) {
            return sql
        }
        return 'case when ' + nullCheck + ' then null else ' + sql + ' end'
    }
    protected override supportReplaceAllEmptyFind(): boolean {
        return true
    }
    // An empty pattern is null, as an empty text; `()` matches at every position, also at the start and at the end
    protected override replaceAllEmptyFind(context: SqlBuildContext, valueSource: SqlPart, value2: unknown, typeClass: DataTypeClass): string {
        return (
            'regexp_replace(' + this.appendSql(valueSource, context, false) + ", '()', " + this.escapeRegexpReplacement(value2, context, typeClass, false) + ')'
        )
    }
    // An empty text is null: a text of the query that is empty can't be told from a null one
    protected override emptyTextCondition(_context: SqlBuildContext, _value: unknown, _typeClass: DataTypeClass): string | undefined {
        return undefined
    }
    override isReservedKeyword(word: string): boolean {
        return isOracleReservedWord(word)
    }
    override isPlainIdentifier(identifier: string): boolean {
        return plainIdentifier.test(identifier)
    }
    protected override unquotedNameRunPattern(): RegExp {
        return unquotedNameRun
    }
    protected override unquotedCollationName(): RegExp {
        return collationName
    }
    override nextSequenceValue(_context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass) {
        return this.escape(sequenceName, false) + '.nextval'
    }
    override currentSequenceValue(_context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass): string {
        return this.escape(sequenceName, false) + '.currval'
    }
    protected override fromNoTable(): string {
        return ' from dual'
    }
    protected override supportTableAliasWithAs(): boolean {
        return false
    }
    protected override supportAggregateOfTheOuterSelectInASelect(): boolean {
        // Oracle reads it in the select list of a select inside another one as an aggregate of that select
        return false
    }
    protected override trueValue(): string {
        return '1'
    }
    protected override falseValue(): string {
        return '0'
    }
    protected override trueValueForCondition(): string {
        return '(1=1)'
    }
    protected override falseValueForCondition(): string {
        return '(0=1)'
    }
    // Oracle's LIKE has no default escape character, so the `\`-escaped wildcards
    // produced by `escapeLikeWildcard` need an explicit `escape '\'` clause.
    protected override likeEscape(): string {
        return " escape '\\'"
    }
    /**
     * The booleans are stored as Oracle's BOOLEAN (`booleanStorage: 'boolean'`, Oracle 23ai): they are written as in the
     * SQL standard, like the base builder does; otherwise a boolean is a number 1 / 0
     */
    private nativeBoolean(): boolean {
        return this.connectionConfiguration.booleanStorage === 'boolean'
    }
    override trueLiteral(context: SqlBuildContext): string {
        return this.nativeBoolean() ? 'true' : super.trueLiteral(context)
    }
    override falseLiteral(context: SqlBuildContext): string {
        return this.nativeBoolean() ? 'false' : super.falseLiteral(context)
    }
    protected override booleanLiteralIsAPosition(): boolean {
        return !this.nativeBoolean()
    }
    override appendSql(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (this.groupByTermsInApply !== undefined) {
            const column = columnOfTheTermInApply(this.groupByTermsInApply, value)
            if (column !== undefined) {
                return column
            }
        }
        const condition = this.conditionWrittenAsACase(value)
        if (condition !== undefined) {
            if (isRequiredOptionality(condition.optionalType)) {
                return 'case when ' + super.appendConditionSql(condition, context, forceTypeCast) + ' then 1 else 0 end'
            } else {
                return (
                    'case when ' +
                    super.appendConditionSql(condition, context, forceTypeCast) +
                    ' then 1 when not ' +
                    super.appendConditionSqlParenthesis(condition, context, forceTypeCast) +
                    ' then 0 else null end'
                )
            }
        }
        return super.appendSql(value, context, forceTypeCast)
    }
    /** Without the boolean of Oracle, a condition that isn't a column is written as a value with a `case` */
    private conditionWrittenAsACase(value: SqlPart): ValueSourceNode | undefined {
        if (!this.nativeBoolean() && value instanceof ValueSourceNode && !(value instanceof ColumnNode) && isCondition(value.valueSource)) {
            return value
        }
        return undefined
    }
    protected override writesAConditionAsACase(value: SqlPart): boolean {
        return this.conditionWrittenAsACase(value) !== undefined
    }
    override appendSelectColumnReferenceForCondition(column: AnyValueSource, context: SqlBuildContext): string {
        if (!isBooleanValueSource(asNodeValueSource(column))) {
            // A fragment writes each of its values as a condition: only a boolean is one
            return this.appendSelectColumnReference(column, context)
        }
        if (this.nativeBoolean()) {
            if (isColumn(column) && !(typeAdapterOfValueSource(asDBColumnValueSource(column)) instanceof CustomBooleanTypeAdapter)) {
                // A BOOLEAN column of the table is a condition by itself
                return super.appendSelectColumnReferenceForCondition(column, context)
            }
            // A boolean expression of the select (a custom boolean column is one too) is read by Oracle in the having
            // as a condition over the columns it uses, which aren't grouped (ORA-00979): compared with true it is the
            // grouped value
            return '((' + this.appendSelectColumnReference(column, context) + ') = true)'
        }
        // The select list writes a boolean as a value (1 / 0), and the having must refer to that same expression
        // (the grouped one): it is compared with 1 to make it a condition, like appendConditionSql does with a
        // boolean value. Only a reference to a column gets here: appendConditionSql handles the other ones
        return '(' + this.appendSelectColumnReference(column, context) + ' = 1)'
    }
    protected override appendConditionSql(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (this.groupByTermsInApply !== undefined) {
            const column = columnOfTheTermInApply(this.groupByTermsInApply, value)
            if (column !== undefined) {
                // A fragment writes each of its values as a condition: only a boolean is one, in the outer apply the
                // boolean of Oracle or a number 1 / 0
                return isBooleanPart(value) && !this.nativeBoolean() ? '(' + column + ' = 1)' : column
            }
        }
        if (!this.nativeBoolean() && value instanceof ValueSourceNode && !(value instanceof ColumnNode)) {
            const nodeValueSource = value.valueSource
            if (isBooleanValueSource(nodeValueSource) && !isCondition(nodeValueSource) && !value.writesAComparisonAsCondition(this)) {
                // A boolean used as a condition is a 1 / 0 number: it gets its `= 1` once here, over its value form
                // (`appendSql`): the condition form of a const or a param is already `(:0 = 1)`
                const sql = this.appendSql(value, context, forceTypeCast)
                if (!sql) {
                    return sql
                } else if (value.operationName() === 'trueLiteral') {
                    return this.trueValueForCondition()
                } else if (value.operationName() === 'falseLiteral') {
                    return this.falseValueForCondition()
                } else {
                    return '(' + sql + ' = 1)'
                }
            }
        }
        return super.appendConditionSql(value, context, forceTypeCast)
    }
    protected override appendConditionParam(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (this.nativeBoolean()) {
            return super.appendConditionParam(value, context, typeClass, forceTypeCast)
        }
        if (sqlFamilyOf(typeClass) === 'boolean') {
            if (value instanceof ColumnNode) {
                const typeAdapter = typeAdapterOfValueSource(value.column())
                if (typeAdapter instanceof CustomBooleanTypeAdapter) {
                    return '(' + this.appendRawColumnName(value.column(), context) + ' = ' + this.appendLiteralValue(typeAdapter.trueValue, context) + ')'
                }
            }
            return '(' + this.appendParam(value, context, typeClass, forceTypeCast) + ' = 1)'
        }
        return this.appendParam(value, context, typeClass, forceTypeCast)
    }
    /**
     * A column of a zoned date and time whose SQL data type is a text keeps its RFC 9557 text, the one of Temporal's
     * toString (a TIMESTAMP WITH TIME ZONE keeps it otherwise)
     */
    private isOracleZonedTextColumn(column: DBColumn): boolean {
        const typeClass = classOf(asDBColumnValueSource(column))
        return isZonedDateTimeClass(typeClass) && sqlDataTypeOf(typeClass)?.family === 'character string'
    }
    /**
     * The value of a column of a zoned date and time kept as its text: of a value, the text of Temporal's toString; of a
     * value computed in the query, its wall clock with its offset and its zone in brackets (the region in capitals)
     */
    protected override appendValueForColumn(column: DBColumn, value: unknown, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (!this.isOracleZonedTextColumn(column)) {
            return super.appendValueForColumn(column, value, context, forceTypeCast)
        }
        if (isZonedDateTimeValue(value)) {
            return this.appendValue(zonedDateTimeText(value), context, registeredDataType('string'), forceTypeCast)
        }
        if (!(value instanceof ValueSourceNode)) {
            return super.appendValueForColumn(column, value, context, forceTypeCast)
        }
        return 'to_char(' + this.appendSql(value, context, false) + ', \'YYYY-MM-DD"T"HH24:MI:SS.FF9TZH:TZM"["TZR"]"\', \'NLS_DATE_LANGUAGE=AMERICAN\')'
    }
    /** The total of a difference is long here: halfEven writes it once (see AbstractTemporalSqlBuilder) */
    protected override differenceHalfEvenOverTotalOnce(): boolean {
        return true
    }
    override appendColumnName(column: DBColumn, context: SqlBuildContext): string {
        if (this.isOracleZonedTextColumn(column)) {
            // In the query, the TIMESTAMP WITH TIME ZONE of its text in its zone (a Z is the offset +00:00)
            const raw = this.appendRawColumnName(column, context)
            if (this.libraryFunctionsInstalled()) {
                return 'tsq_zoned_of_text(' + raw + ')'
            }
            const text = 'replace(' + raw + ", 'Z[', '+00:00[')"
            return (
                '(to_timestamp_tz(substr(' +
                text +
                ', 1, instr(' +
                text +
                ", '[') - 1), 'YYYY-MM-DD\"T\"HH24:MI:SS.FFTZH:TZM') at time zone substr(" +
                text +
                ', instr(' +
                text +
                ", '[') + 1, length(" +
                text +
                ') - instr(' +
                text +
                ", '[') - 1))"
            )
        }
        if (this.nativeBoolean()) {
            return super.appendColumnName(column, context)
        }
        const nodeColumn = asDBColumnValueSource(column)
        const typeAdapter = typeAdapterOfValueSource(nodeColumn)
        if (isBooleanValueSource(nodeColumn)) {
            if (typeAdapter instanceof CustomBooleanTypeAdapter) {
                if (isRequiredOptionality(nodeColumn[impl].optionalType)) {
                    return (
                        'case when ' +
                        this.appendRawColumnName(column, context) +
                        ' = ' +
                        this.appendLiteralValue(typeAdapter.trueValue, context) +
                        ' then 1 else 0 end'
                    )
                } else {
                    // A value that is neither its true nor its false value is false, as a where sees it; null stays null
                    return (
                        'case when ' +
                        this.appendRawColumnName(column, context) +
                        ' = ' +
                        this.appendLiteralValue(typeAdapter.trueValue, context) +
                        ' then 1 when ' +
                        this.appendRawColumnName(column, context) +
                        ' <> ' +
                        this.appendLiteralValue(typeAdapter.trueValue, context) +
                        ' then 0 end'
                    )
                }
            }
        }

        return this.appendRawColumnName(column, context)
    }
    /** Without the boolean of Oracle, a boolean column is a number: as a condition it is its comparison */
    override columnWritesAComparisonAsCondition(column: DBColumn): boolean {
        if (this.nativeBoolean()) {
            return super.columnWritesAComparisonAsCondition(column)
        }
        return isBooleanValueSource(asDBColumnValueSource(column))
    }
    override appendColumnNameForCondition(column: DBColumn, context: SqlBuildContext): string {
        if (this.nativeBoolean()) {
            return super.appendColumnNameForCondition(column, context)
        }
        const nodeColumn = asDBColumnValueSource(column)
        const typeAdapter = typeAdapterOfValueSource(nodeColumn)
        if (isBooleanValueSource(nodeColumn)) {
            if (typeAdapter instanceof CustomBooleanTypeAdapter) {
                return this.appendRawColumnName(column, context) + ' = ' + this.appendLiteralValue(typeAdapter.trueValue, context)
            } else {
                return this.appendRawColumnName(column, context) + ' = 1'
            }
        }

        return this.appendRawColumnName(column, context)
    }
    override inlineSelectAsValueForCondition(query: SelectData, context: SqlBuildContext): string {
        if (!this.nativeBoolean() && query.oneColumn) {
            const columns = query.columns
            for (const prop in columns) {
                const column = columns[prop]
                if (isValueSource(column) && isBooleanValueSource(asNodeValueSource(column))) {
                    return '((' + this.buildInlineSelect(query, context) + ') = 1)'
                }
                break
            }
        }
        return super.inlineSelectAsValueForCondition(query, context)
    }
    // The values table came with Oracle 23.4
    protected override writesValuesAsSelects(): boolean {
        return this.connectionConfiguration.compatibilityVersion < 23_004_000
    }
    protected override appendWithColumns(withData: WithSelectData, context: SqlBuildContext): string {
        if (withData.selectData.type === 'plain') {
            return ''
        }

        const columns: FlatQueryColumns = {}
        flattenQueryColumns(withData.selectData.columns, columns, '')

        let result = ''
        for (const property in columns) {
            if (result) {
                result += ', '
            }
            result += this.appendColumnAlias(property, context)
        }

        return '(' + result + ')'
    }
    protected override appendWithKeyword(_recursive: boolean): string {
        // Oracle doesn't take the recursive keyword
        return 'with'
    }
    protected override quoteColumnAliasToKeepItsCase(): boolean {
        return true
    }
    protected override appendParam(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (sqlFamilyOf(typeClass) === 'uuid' && this.uuidUsesRawFunctions()) {
            return this.uuidToRawFunction() + '(' + super.appendParam(value, context, typeClass, forceTypeCast) + ')'
        }
        return super.appendParam(value, context, typeClass, forceTypeCast)
    }
    protected override appendColumnValue(value: AnyValueSource, context: SqlBuildContext, isOutermostQuery: boolean): string {
        if (isOutermostQuery && this.uuidUsesRawFunctions()) {
            if (isUuidValueSource(asNodeValueSource(value))) {
                return this.rawToUuidFunction() + '(' + this.appendSql(nodeOf(value), context, false) + ')'
            }
        }
        return this.appendSql(nodeOf(value), context, false)
    }
    override asString(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.getUuidStrategy() === 'string') {
            return this.appendSql(valueSource, context, false)
        }
        return this.rawToUuidFunction() + '(' + this.appendSql(valueSource, context, false) + ')'
    }
    protected override exceptKeyword(): string {
        return 'minus'
    }
    protected override compoundIntersectHasPrecedence(): boolean {
        // Reads a chain of compound operators from left to right
        return false
    }
    protected override wrapCompoundArm(arm: string, _context: SqlBuildContext): string {
        return 'select * from (' + arm + ')'
    }
    protected override appendOrderByColumnAlias(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const expression = entry.expression
        if (query.type === 'compound' && !context.orderByOnWrapper && typeof expression === 'string' && !this.hasCustomizedColumns(query)) {
            // A compound query is ordered by the position of the column; the columns a customization adds come
            // before, and move the position of every column
            const position = queryColumnPosition(query.columns, expression)
            if (position > 0) {
                return position + ''
            }
        }
        return super.appendOrderByColumnAlias(entry, query, context)
    }
    protected override needsOffsetToOrderSubquery(): boolean {
        // A bare order by in a subquery of an expression (a scalar subquery, the list of an in) is an ORA-00907 (measured
        // on 23.26; a derived table or a with accepts it, and the offset is written there too)
        return true
    }
    override buildInsertMultiple(query: InsertData, context: SqlBuildContext): string {
        const multiple = query.multiple
        if (!multiple) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'expecting insert of multiple values' }, 'Expected a multiple insert')
        }
        if (multiple.length <= 0) {
            return ''
        }

        this.ensureRootQuery(query, context)
        const oldSafeTableOrView = context.safeTableOrView
        const oldFakeNameOf = context.fakeNamesOf
        context.fakeNamesOf = undefined
        const customization = query.customization
        this.setSafeTableOrView(context, query.table)

        let insertQuery = ''
        if (this.usesInsertSupportWith()) {
            insertQuery += this.buildWith(query, context)
        }
        insertQuery += 'begin '

        const columnsInShape = this.columnsOfInsertShape(query)
        for (let i = 0, length = multiple.length; i < length; i++) {
            if (customization && customization.beforeQuery) {
                insertQuery += this.appendRawFragment(customization.beforeQuery, context) + ' '
            }
            insertQuery += this.buildInsertInto(query, context)
            insertQuery += this.buildInsertColumnsAndValues(query, multiple[i]!, i, columnsInShape, context)
            insertQuery += this.buildInsertEnd(query, context)
            insertQuery += '; '
        }

        this.setSafeTableOrView(context, oldSafeTableOrView)
        context.fakeNamesOf = oldFakeNameOf
        this.resetRootQuery(query, context)

        insertQuery += 'end;'

        // See README.md, "Insert"
        this.setForcedAffectedRowCount(context, multiple.length)

        return insertQuery
    }
    override buildInsertDefaultValues(query: InsertData, context: SqlBuildContext): string {
        this.ensureRootQuery(query, context)
        const oldSafeTableOrView = context.safeTableOrView
        const oldFakeNameOf = context.fakeNamesOf
        context.fakeNamesOf = undefined

        const table = query.table
        this.setSafeTableOrView(context, table)

        let insertQuery = this.buildInsertStart(query, context)

        let columns = ''
        const columnNames = columnPathsOf(table)
        for (let i = 0, length = columnNames.length; i < length; i++) {
            const columnName = columnNames[i]!
            const column = getColumnOfObject(table, columnName)
            if (!column) {
                continue
            }

            if (columns) {
                columns += ', '
            }

            columns += this.appendRawColumnName(column, context)
        }

        insertQuery += ' (' + columns + ')'
        insertQuery += this.buildInsertOutput(query, context)

        let values = ''
        for (let i = 0, length = columnNames.length; i < length; i++) {
            const columnName = columnNames[i]!
            const column = getColumnOfObject(table, columnName)
            if (!column) {
                continue
            }

            if (values) {
                values += ', '
            }

            const nodeColumn = asDBColumnValueSource(column)
            if (nodeColumn[impl].sequenceName) {
                values += this.nextSequenceValue(context, nodeColumn[impl].sequenceName, classOf(nodeColumn))
            } else {
                values += 'default'
            }
        }

        insertQuery += ' values (' + values + ')'
        insertQuery += this.buildInsertEnd(query, context)

        this.setSafeTableOrView(context, oldSafeTableOrView)
        context.fakeNamesOf = oldFakeNameOf
        this.resetRootQuery(query, context)
        return insertQuery
    }
    protected override buildInsertReturning(query: InsertData, context: SqlBuildContext): string {
        const idColumn = query.idColumn
        if (idColumn) {
            this.setContainsInsertReturningClause(context, true)
            const idColumnSql = this.appendSql(nodeOf(idColumn), context, false)
            const placeholder = this.addOutParam(context, '', idColumn, undefined) // Empty name for the out params, no special name is requiered
            return ' returning ' + idColumnSql + ' into ' + placeholder
        }

        const result = this.buildQueryReturning(query.columns, context)
        this.setContainsInsertReturningClause(context, !!result)
        return result
    }
    protected override buildQueryReturning(queryColumns: QueryColumns | undefined, context: SqlBuildContext): string {
        if (!queryColumns) {
            return ''
        }
        const columns: FlatQueryColumns = {}
        flattenQueryColumns(queryColumns, columns, '')

        let requireComma = false
        let result = ''
        for (const property in columns) {
            if (requireComma) {
                result += ', '
            }
            const column = columns[property]!
            const sql = this.appendSql(nodeOf(column), context, false)
            result += this.appendResultColumnProjection(column, sql, context)
            requireComma = true
        }
        if (result) {
            result += ' into '
        }
        requireComma = false
        for (const property in columns) {
            if (requireComma) {
                result += ', '
            }
            const column = columns[property]!
            // The OUT bind receives the value the converted SQL gives: of the type its transformProjection requests, or of
            // the type of the column
            const placeholder = this.addOutParam(context, property, column, 'resultColumn')
            result += placeholder
            requireComma = true
        }
        if (!result) {
            return ''
        }
        return ' returning ' + result
    }
    override isNull(context: SqlBuildContext, valueSource: SqlPart): string {
        if (valueSource instanceof ColumnNode) {
            // The null state lives in the stored column, not in the 0/1 expression a
            // CustomBooleanTypeAdapter column remaps to (which is never null for a
            // required adapter), so the null check must read the raw column name.
            return this.appendRawColumnName(valueSource.column(), context) + ' is null'
        } else if (valueSource instanceof ValueSourceNode) {
            const nodeValueSource = valueSource.valueSource
            if (isCondition(nodeValueSource) && !this.nativeBoolean()) {
                if (isRequiredOptionality(valueSource.optionalType)) {
                    return this.falseValueForCondition()
                } else {
                    // A boolean value (0 or 1 of a column) used as a condition
                    return (
                        '(case when ' +
                        this.appendConditionSql(valueSource, context, false) +
                        ' then 0 when not ' +
                        this.appendConditionSqlParenthesis(valueSource, context, false) +
                        ' then 0 else 1 end = 1)'
                    )
                }
            }
        }
        return super.isNull(context, valueSource)
    }
    override isNotNull(context: SqlBuildContext, valueSource: SqlPart): string {
        if (valueSource instanceof ColumnNode) {
            return this.appendRawColumnName(valueSource.column(), context) + ' is not null'
        } else if (valueSource instanceof ValueSourceNode) {
            const nodeValueSource = valueSource.valueSource
            if (isCondition(nodeValueSource) && !this.nativeBoolean()) {
                if (isRequiredOptionality(valueSource.optionalType)) {
                    return this.trueValueForCondition()
                } else {
                    // A boolean value (0 or 1 of a column) used as a condition
                    return (
                        '(case when ' +
                        this.appendConditionSql(valueSource, context, false) +
                        ' then 1 when not ' +
                        this.appendConditionSqlParenthesis(valueSource, context, false) +
                        ' then 1 else 0 end = 1)'
                    )
                }
            }
        }
        return super.isNotNull(context, valueSource)
    }
    /**
     * A localDateTime or a localTime that Oracle holds in a DATE: a column declared with an
     * OracleDateAsTimestampTypeAdapter, or a value made from it that keeps the adapter (max, min, nullIfValue, an
     * inline select). A DATE holds the time, but `extract` reads it as a date without time (ORA-30076) and `to_char`
     * has no fraction of a second for it (ORA-01821): only the getters of the time need it as a timestamp, and
     * valueWhenNull, which turns it into one. Everywhere else it is written as it is, read the same as a TIMESTAMP.
     */
    private isDateReadAsTimestamp(value: unknown): boolean {
        if (!(value instanceof ValueSourceNode)) {
            return false
        }
        const nodeValueSource = value.valueSource
        return (
            typeAdapterOfValueSource(nodeValueSource) instanceof OracleDateAsTimestampTypeAdapter &&
            (isLocalDateTimeValueSource(nodeValueSource) || isLocalTimeValueSource(nodeValueSource))
        )
    }
    // An empty text is null in Oracle, also with allowEmptyString
    protected override isNullSent(sent: unknown): boolean {
        return sent === null || sent === undefined || sent === ''
    }
    override is(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const sameBooleanColumns = this.sameBooleanColumnsComparison(context, valueSource, value, 'decode(', ', ', ', 1, 0 ) = 1')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return (
            'decode(' +
            this.appendSqlParenthesis(valueSource, context, false) +
            ', ' +
            this.appendValueOperandParenthesis(value, context, typeClass) +
            ', 1, 0 ) = 1'
        )
    }
    override isNot(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const sameBooleanColumns = this.sameBooleanColumnsComparison(context, valueSource, value, 'decode(', ', ', ', 1, 0 ) = 0')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return (
            'decode(' +
            this.appendSqlParenthesis(valueSource, context, false) +
            ', ' +
            this.appendValueOperandParenthesis(value, context, typeClass) +
            ', 1, 0 ) = 0'
        )
    }
    override random(_context: SqlBuildContext): string {
        // Inside a select of its own it is computed once for the whole query
        return 'dbms_random.value'
    }
    override pi(_context: SqlBuildContext): string {
        // Oracle has no `PI()` function; `ACOS(-1)` yields the mathematical
        // constant π via the inverse cosine identity.
        return 'acos(-1)'
    }
    override currentDate(_context: SqlBuildContext): string {
        return 'trunc(current_timestamp)'
    }
    override currentPlainDateTime(_context: SqlBuildContext): string {
        // A TIMESTAMP, the wall clock of the session (the zone of the database), as a plainDateTime is: compared with a
        // TIMESTAMP column without converting the column to a timestamp with time zone
        return 'localtimestamp'
    }
    override currentInstant(_context: SqlBuildContext): string {
        // A timestamp with time zone, its instant whatever the zone of the session
        return 'systimestamp'
    }
    /**
     * The date a time of the day is stored on (dateOfStoredTimes of the connection, 1972-01-01 by default), a TIMESTAMP:
     * Oracle has no type of a time alone
     */
    private oracleDateOfStoredTimes(): string {
        return "timestamp '" + dateOfStoredTimesOf(this.connectionConfiguration.dateOfStoredTimes) + " 00:00:00'"
    }
    override currentTime(_context: SqlBuildContext): string {
        // Oracle has no type of a time alone: a localTime is kept on dateOfStoredTimes, and the current time is put on
        // that day, so it compares with a localTime only by the time of the day (`localtimestamp` carries today)
        return this.oracleDateOfStoredTimes() + ' + (localtimestamp - trunc(localtimestamp))'
    }
    override valueWhenNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isDateReadAsTimestamp(valueSource) && !this.isDateReadAsTimestamp(value)) {
            // nvl has the type of its first operand: a DATE read as a timestamp with something else makes it a
            // TIMESTAMP, so the result needs nothing more (it doesn't keep the adapter). A first operand of another
            // type already decides it, and two of them stay a DATE that keeps the adapter
            return 'nvl(cast(' + this.appendSql(valueSource, context, false) + ' as timestamp), ' + this.appendValueOperand(value, context, typeClass) + ')'
        }
        return 'nvl(' + this.appendSql(valueSource, context, false) + ', ' + this.appendValueOperand(value, context, typeClass) + ')'
    }
    override divide(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // Oracle divides in NUMBER, exact to 38 significant digits, more than a double: a cast to float would lose them
        return (
            this.appendSqlParenthesis(valueSource, context, false) +
            ' / ' +
            this.appendValueParenthesis(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value))
        )
    }
    override modulo(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // Oracle does not accept `a % b`; the `%` token is a syntax error.
        // Use the built-in MOD(a, b) function instead.
        return (
            'mod(' +
            this.appendSql(valueSource, context, false) +
            ', ' +
            this.appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    protected override appendCastAsDouble(sql: string): string {
        return 'cast(' + sql + ' as float)'
    }
    protected override appendCastAsInteger(sql: string): string {
        // Oracle has no bigint; NUMBER(38) is its 64 bits (and wider) integer type.
        return 'cast(' + sql + ' as number(38))'
    }
    override log10(context: SqlBuildContext, valueSource: SqlPart): string {
        // Oracle's LOG signature is LOG(base, value), so the base 10 goes first.
        return 'log(10, ' + this.appendSql(valueSource, context, false) + ')'
    }
    override day(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(day from ' + (this.appendZonedUtcTimestamp(context, valueSource) ?? this.appendSql(valueSource, context, false)) + ')'
    }
    protected override supportDatabaseOutsideUtc(): boolean {
        return true
    }
    /**
     * With a databaseTimeZone other than UTC, a localDateTime or a localTime for the date functions: a TIMESTAMP with the
     * digits of the UTC of its instant, which the database completes with its session (see oracleZonedValueSql), so they
     * keep giving the parts in UTC. Undefined in UTC, or for a value of another type
     */
    private appendZonedUtcTimestamp(context: SqlBuildContext, valueSource: SqlPart): string | undefined {
        if (!this.isDatabaseOutsideUtc() || !(valueSource instanceof ValueSourceNode)) {
            return undefined
        }
        const nodeValueSource = valueSource.valueSource
        const zoned = oracleZonedValueSql(
            this.appendSql(valueSource, context, false),
            classOf(nodeValueSource),
            this.connectionConfiguration.dateToConvertTimesBetweenZones,
        )
        return zoned ? 'sys_extract_utc(' + zoned + ')' : undefined
    }
    // Oracle counts a negative start from the end like JS, but answers '' once the start runs
    // past the beginning of the string, where JS clamps it and returns the whole string.
    // `greatest(start, -length(x))` is that clamp, and it costs one extra reference to the
    // receiver — the only way to express it here: Oracle has no `right()`, its 2-argument
    // `substr` does not clamp (so the tail cannot be taken first and sliced), and
    // `regexp_substr(x, '.{1,n}$')` — which would reference the receiver once — anchors `$`
    // BEFORE a trailing newline, silently truncating any value that ends in one.
    //
    // A start of -1 needs no clamp at all: an Oracle string that is not NULL has at least one
    // character (the empty string IS NULL here), so `greatest(-1, -length(x))` is always -1.
    private substrNegativeStart(context: SqlBuildContext, valueSource: SqlPart, value: number): string {
        if (value === -1) {
            return this.appendSql(valueSource, context, false) + ', ' + this.appendValue(value, context, registeredDataType('int'), false)
        }
        return (
            this.appendSql(valueSource, context, false) +
            ', greatest(' +
            this.appendValue(value, context, registeredDataType('int'), false) +
            ', -length(' +
            this.appendSql(valueSource, context, false) +
            '))'
        )
    }
    protected override substrComputed(context: SqlBuildContext, valueSource: SqlPart, start: unknown, count: unknown): string {
        return (
            'substr(' +
            this.appendSubstrText(valueSource, context) +
            ', case when ' +
            this.appendIndexParenthesis(start, context) +
            ' < 0 then greatest(' +
            this.appendIndex(start, context) +
            ', -length(' +
            this.appendSubstrText(valueSource, context) +
            ')) else ' +
            this.appendIndexParenthesis(start, context) +
            ' + 1 end' +
            (count === undefined ? ')' : ', ' + this.appendSubstrCount(count, context) + ')')
        )
    }
    override substrToEnd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        value = this.knownIndexOf(value)
        if (typeof value === 'number' && value < 0) {
            return 'substr(' + this.substrNegativeStart(context, valueSource, value) + ')'
        }
        return super.substrToEnd(context, valueSource, value, typeClass)
    }
    override substr(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        value = this.knownIndexOf(value)
        value2 = this.clampSubstrCount(value2)
        if (typeof value === 'number' && value < 0) {
            return (
                'substr(' +
                this.substrNegativeStart(context, valueSource, value) +
                ', ' +
                this.appendValue(value2, context, registeredDataType('int'), false) +
                ')'
            )
        }
        return super.substr(context, valueSource, value, value2, typeClass)
    }
    override epochMilliseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        const zoned = this.appendZonedUtcTimestamp(context, valueSource)
        if (zoned) {
            return '(trunc(' + zoned + ") - date '1970-01-01') * 86400000 + to_number(to_char(" + zoned + ", 'SSSSSFF3'))"
        }
        if (this.isDateReadAsTimestamp(valueSource)) {
            // A DATE has no fraction of a second: the day count is the whole time. A value made from the column may
            // not be a DATE (nullif with a timestamp gives a TIMESTAMP, and a TIMESTAMP minus a DATE is an interval)
            // The difference of two DATEs is a decimal number of days, inexact for a second (1/86400): rounded to seconds
            const date =
                valueSource instanceof ColumnNode
                    ? this.appendSql(valueSource, context, false)
                    : 'cast(' + this.appendSql(valueSource, context, false) + ' as date)'
            return 'round((' + date + " - date '1970-01-01') * 86400) * 1000"
        }
        // Whole days from trunc, the seconds since midnight and the milliseconds from 'SSSSSFF3' (FF3 truncates, like a
        // Date): the time of day is always forward, so it is exact before 1970 too
        const utc = this.appendUtcTimestamp(context, valueSource)
        return '(trunc(' + utc + ") - date '1970-01-01') * 86400000 + to_number(to_char(" + utc + ", 'SSSSSFF3'))"
    }
    override epochNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        // Its wall clock in UTC with all its digits (a value without zone, a DATE too, is completed with the zone of the
        // session): the whole days, the seconds since midnight and the nanoseconds ('SSSSSFF9'), always forward
        const utc = this.oracleDeclaredUtcWallClock(context, valueSource) ?? this.oracleUtcOf(this.appendSql(valueSource, context, false))
        return '(trunc(' + utc + ") - date '1970-01-01') * 86400000000000 + to_number(to_char(" + utc + ", 'SSSSSFF9'))"
    }
    override instantInUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        return this.oracleDeclaredUtcWallClock(context, valueSource) ?? this.oracleUtcOf(this.appendSql(valueSource, context, false))
    }
    /**
     * A value declared without zone (see isDeclaredWithoutZone), its wall clock as a timestamp: the value itself, and a
     * DATE (no fraction of a second) as a timestamp, whose parts extract and to_char read
     */
    private oracleDeclaredWallClock(context: SqlBuildContext, valueSource: SqlPart): string {
        const sql = this.appendSql(valueSource, context, false)
        const sqlDataType = sqlDataTypeOfPart(valueSource)
        return sqlDataType?.family === 'datetime' && sqlDataType.precision === 0 ? 'cast(' + sql + ' as timestamp(9))' : sql
    }
    /** The wall clock in UTC of a value declared without zone of a database in UTC (see oracleDeclaredWallClock); undefined otherwise */
    private oracleDeclaredUtcWallClock(context: SqlBuildContext, valueSource: SqlPart): string | undefined {
        return !this.isDatabaseOutsideUtc() && this.isDeclaredWithoutZone(valueSource) ? this.oracleDeclaredWallClock(context, valueSource) : undefined
    }
    /**
     * The date and time in UTC of the SQL of an instant: of one the query computed in UTC, that date and time (see
     * oracleUtcOfInstantOfUtc); otherwise its timestamp with time zone in UTC (a value without zone, a DATE too, is
     * completed with the zone of the session)
     */
    private oracleUtcOf(sql: string): string {
        return oracleUtcOfInstantOfUtc(sql) ?? 'sys_extract_utc(cast(' + sql + ' as timestamp(9) with time zone))'
    }
    /** Oracle keeps nanoseconds: the step is in them */
    protected override dateTimeRoundFunctionName(_tick: bigint): string | undefined {
        return 'tsq_datetime_round'
    }
    protected override instantOfUtc(_context: SqlBuildContext, sql: string): string {
        return 'from_tz(' + sql + ", '+00:00')"
    }
    override supportZonedDateTimes(): boolean {
        return true
    }
    /** A zoned date and time is a TIMESTAMP WITH TIME ZONE with its region: its instant as it is */
    override zonedToInstant(context: SqlBuildContext, valueSource: SqlPart): string {
        return this.appendSqlParenthesis(valueSource, context, false)
    }
    /** Its wall clock, in its zone: a TIMESTAMP WITH TIME ZONE cast to a TIMESTAMP keeps its date and time */
    override zonedToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(' + this.appendSqlParenthesis(valueSource, context, false) + ' as timestamp(9))'
    }
    /**
     * The name of its zone: Oracle writes a region in capitals (`EUROPE/MADRID`), its name as Temporal writes it is in
     * V$TIMEZONE_NAMES (readable by every user); an offset (`+05:30`) is as Oracle writes it
     */
    override zonedTimeZoneId(context: SqlBuildContext, valueSource: SqlPart): string {
        const region = 'to_char(' + this.appendSqlParenthesis(valueSource, context, false) + ", 'TZR')"
        return 'coalesce((select min(tzname) from v$timezone_names where upper(tzname) = ' + region + '), ' + region + ')'
    }
    override zonedOffset(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'to_char(' + this.appendSqlParenthesis(valueSource, context, false) + ", 'TZH:TZM')"
    }
    override zonedOffsetNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        const value = this.appendSqlParenthesis(valueSource, context, false)
        return '(extract(timezone_hour from ' + value + ') * 3600 + extract(timezone_minute from ' + value + ') * 60) * 1000000000'
    }
    /** The instant (its wall clock in UTC) in the zone given: the zone keeps its rules, its offset is the one of the instant */
    override instantToZoned(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        return 'from_tz(' + this.instantInUtc(context, valueSource) + ", '+00:00') at time zone " + this.oracleTimeZoneSql(context, value)
    }
    override zonedInUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'sys_extract_utc(' + this.appendSql(valueSource, context, false) + ')'
    }
    /** The zone of a zoned date and time, as `at time zone` takes it: its region (in capitals) or its offset */
    protected override zonedZoneOf(_context: SqlBuildContext, _zoned: SqlPart, sql: string): string {
        return 'to_char(' + sql + ", 'TZR')"
    }
    protected override zonedUtcOf(sql: string): string {
        return 'sys_extract_utc(' + sql + ')'
    }
    /** Oracle merges a view into the query that uses it, unless it reads rownum */
    protected override zonedComputedOnceFence(): string {
        return ' where rownum = 1'
    }
    protected override zonedWallOf(sql: string, _zone: string): string {
        return 'cast(' + sql + ' as timestamp(9))'
    }
    protected override zonedWallClockOfPlain(sql: string): string {
        return 'cast(' + sql + ' as timestamp(9))'
    }
    protected override zonedWallOfUtc(utc: string, zone: string): string {
        return 'cast((from_tz(' + utc + ", '+00:00') at time zone " + zone + ') as timestamp(9))'
    }
    /** The instant (its wall clock in UTC) in a zone, a TIMESTAMP WITH TIME ZONE whose zone is it */
    protected override zonedOfUtc(utc: string, zone: string): string {
        return 'from_tz(' + utc + ", '+00:00') at time zone " + zone
    }
    protected override zonedSecondsInterval(seconds: string): string {
        return 'numtodsinterval(' + seconds + ", 'second')"
    }
    protected override zonedMidnightOf(wall: string, nextDay: boolean): string {
        return 'cast(trunc(' + wall + ')' + (nextDay ? ' + 1' : '') + ' as timestamp(9))'
    }
    /** A time zone where Oracle takes it, after `at time zone`, which accepts no bind (see oracleTimeZoneSql) */
    protected override zonedTimeZoneSql(context: SqlBuildContext, value: unknown): string {
        return this.oracleTimeZoneSql(context, value)
    }
    /**
     * A wall clock plus the months (the day kept in the month, or the query failing when the month hasn't it, with
     * reject) and the days of the date of a duration: add_months of its day (see appendKeepingTheDay), its time of the day
     * added back
     */
    protected override zonedWallPlusDate(
        context: SqlBuildContext,
        wall: string,
        months: string | undefined,
        days: string | undefined,
        reject: boolean,
    ): string {
        let added = wall
        if (months !== undefined) {
            added = 'cast(' + this.appendKeepingTheDay('trunc(' + wall + ')', months) + ' as timestamp(9)) + (' + wall + ' - trunc(' + wall + '))'
            if (reject) {
                // The day of the value in the month reached, checked, minus the day of the value: no day
                const monthIndex = '(extract(year from ' + wall + ') * 12 + extract(month from ' + wall + ') - 1 + ' + months + ')'
                const checkedDay = this.validDayOrError(
                    context,
                    this.truncatedDivision(monthIndex, '12'),
                    this.integerRemainder(monthIndex, '12') + ' + 1',
                    'extract(day from ' + wall + ')',
                )
                added = this.shiftDays(context, added, '(' + checkedDay + ' - extract(day from ' + wall + '))')
            }
        }
        if (days !== undefined) {
            added += ' + numtodsinterval(' + days + ", 'day')"
        }
        return '(' + added + ')'
    }
    /**
     * The parts of a duration (multiplied by sign) a zoned date and time adds (see ZonedDurationPartsSql): an interval of
     * days to seconds of Oracle has whole days and its time; one of years to months only months
     */
    protected override zonedDurationParts(context: SqlBuildContext, value: unknown, sign: 1 | -1): ZonedDurationPartsSql | undefined {
        if (!(value instanceof ValueSourceNode)) {
            const parts = this.constantDurationParts(value, registeredDataType('zonedDateTime'), 'timestamp', sign)
            if (isZeroDuration(parts)) {
                return undefined
            }
            const int = registeredDataType('int')
            let seconds: string | undefined
            if (parts.seconds !== 0 || parts.nanoseconds !== 0) {
                seconds = this.appendValue(BigInt(parts.seconds), context, registeredDataType('bigint'), false)
                if (parts.nanoseconds !== 0) {
                    seconds += ' + ' + this.appendValue(parts.nanoseconds, context, int, false) + ' / 1000000000'
                }
                seconds = 'numtodsinterval(' + seconds + ", 'second')"
            }
            return {
                months: parts.months === 0 ? undefined : this.appendValue(parts.months, context, int, false),
                days: parts.days === 0 ? undefined : this.appendValue(parts.days, context, int, false),
                seconds,
                hasDate: undefined,
            }
        }
        const duration: SqlPart = value
        if (durationFieldsOf(duration)) {
            const parts = this.zonedDurationOfFieldsParts(context, duration, sign)
            const time =
                parts.seconds === undefined
                    ? parts.nanoseconds === undefined
                        ? undefined
                        : parts.nanoseconds + ' / 1000000000'
                    : parts.nanoseconds === undefined
                      ? parts.seconds
                      : parts.seconds + ' + ' + parts.nanoseconds + ' / 1000000000'
            if (parts.months === undefined && parts.days === undefined && time === undefined) {
                return undefined
            }
            return {
                months: parts.months,
                days: parts.days,
                seconds: time === undefined ? undefined : 'numtodsinterval(' + time + ", 'second')",
                hasDate: parts.hasDate,
            }
        }
        const sql = this.isComputedZonedOperand(duration) ? this.zonedOperandColumn('duration') : this.appendSql(duration, context, false)
        const negative = sign < 0 ? '-' : ''
        if (this.isDurationKeptAsText(duration)) {
            const months = this.durationPartFunctionName() + '(' + sql + ", 'M')"
            const days = this.durationPartFunctionName() + '(' + sql + ", 'D')"
            const seconds =
                'numtodsinterval(' +
                negative +
                this.durationPartFunctionName() +
                '(' +
                sql +
                ", 'S') + " +
                negative +
                this.durationPartFunctionName() +
                '(' +
                sql +
                ", 'N') / 1000000000, 'second')"
            return { months: negative + months, days: negative + days, seconds, hasDate: months + ' <> 0 or ' + days + ' <> 0' }
        }
        const interval = this.isComputedZonedOperand(duration) ? sql : this.appendDurationOperand(context, duration)
        if (this.isYearToMonthDuration(duration)) {
            // Only months: always a date (no months adds nothing to the wall clock, taken back to the same instant)
            return {
                months: negative + '(extract(year from ' + interval + ') * 12 + extract(month from ' + interval + '))',
                days: undefined,
                seconds: undefined,
                hasDate: undefined,
            }
        }
        const days = negative + 'extract(day from ' + interval + ')'
        const seconds = '(' + interval + ' - numtodsinterval(extract(day from ' + interval + "), 'day'))" + (sign < 0 ? ' * -1' : '')
        return { months: undefined, days, seconds, hasDate: 'extract(day from ' + interval + ') <> 0' }
    }
    /*
     * A wall clock taken to its zone: Oracle's own from_tz, which takes the later instant of a wall clock the zone repeats,
     * as Temporal's 'later' (Temporal's 'compatible' takes the earlier one), and fails for one it skips (ORA-01878); with
     * the functions of the library (libraryFunctions), tsq_zoned_of_wall, as Temporal disambiguates it. The SQL is the
     * TIMESTAMP WITH TIME ZONE in its zone
     */
    /** Whether the functions of the library that compute as Temporal are in the database (`libraryFunctions`) */
    private oracleTemporalFunctions(): boolean {
        return this.libraryFunctionsInstalled()
    }
    /**
     * The instant of a wall clock (a TIMESTAMP) in a zone (as `at time zone` takes it), with Temporal's disambiguation, or
     * Oracle's without the functions of the library; with a preferred offset (its text, like '+02:00'), the wall clock with
     * it when the zone gives it back with it ('prefer' of Temporal's option offset)
     */
    private oracleInstantOfWall(wall: string, zone: string, disambiguation: ZonedDisambiguation, preferredOffset: string | undefined): string {
        if (this.oracleTemporalFunctions()) {
            return (
                'tsq_zoned_of_wall(' + wall + ', ' + zone + ", '" + disambiguation + "'" + (preferredOffset === undefined ? '' : ', ' + preferredOffset) + ')'
            )
        }
        if (disambiguation === 'earlier' || disambiguation === 'reject') {
            throw new TsSqlProcessingError(
                { reason: 'UNSUPPORTED_QUERY' },
                "Oracle takes a wall clock its zone repeats as the later instant, and fails for one it skips: the disambiguation '" +
                    disambiguation +
                    "' needs the functions of the library (libraryFunctions: 'installed')",
            )
        }
        if (preferredOffset === undefined) {
            return 'from_tz(' + wall + ', ' + zone + ')'
        }
        // The wall clock is used three times: computed once (it is the cast of zonedWallClockOfPlain)
        const w = this.generatedName('wall') + '.' + this.generatedName('value')
        const withOffset = '(from_tz(' + w + ', ' + preferredOffset + ') at time zone ' + zone + ')'
        const sql = 'case when cast(' + withOffset + ' as timestamp(9)) = ' + w + ' then ' + withOffset + ' else from_tz(' + w + ', ' + zone + ') end'
        return (
            '(select ' +
            sql +
            ' from (select ' +
            wall +
            ' as ' +
            this.generatedName('value') +
            ' from dual' +
            this.zonedComputedOnceFence() +
            ') ' +
            this.generatedName('wall') +
            ')'
        )
    }
    /** The instant of the start of the day of a zoned date and time in its zone, or of the next day: its midnight, as 'compatible' takes it */
    private oracleStartOfDay(zoned: string, zone: string, nextDay: boolean): string {
        return this.oracleInstantOfWall(this.zonedMidnightOf(this.zonedWallOf(zoned, zone), nextDay), zone, 'compatible', undefined)
    }
    override plainDateTimeToZoned(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, _typeClass: DataTypeClass): string {
        const wall = this.zonedWallClockOfPlain(this.appendSql(valueSource, context, false))
        const zone = this.isComputedZonedOperand(value) ? this.zonedOperandColumn('id') : this.zonedTimeZoneSql(context, value)
        return this.zonedComputedOnce(
            context,
            this.oracleInstantOfWall(wall, zone, operationOptionOf('plainDateTimeToZoned', value2), undefined),
            undefined,
            'wall',
            value,
            'id',
        )
    }
    override zonedOfWallClockIn(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, typeClass: DataTypeClass): string {
        const interpretation = operationOptionOf('zonedOfWallClockIn', value2)
        if (interpretation.offset === 'use' || interpretation.offset === 'reject') {
            // The wall clock with the offset, without a disambiguation
            return super.zonedOfWallClockIn(context, valueSource, value, value2, typeClass)
        }
        const zoned = this.zonedOperandSql(context, value, 'zoned')
        const zone = this.zonedZoneOf(context, value, zoned)
        const wall = this.zonedWallClockOfPlain(this.appendSql(valueSource, context, false))
        let offset: string | undefined
        if (interpretation.offset === 'prefer') {
            offset =
                interpretation.offsetNanoseconds === undefined
                    ? 'to_char(' + zoned + ", 'TZH:TZM')"
                    : "'" + oracleOffsetText(interpretation.offsetNanoseconds) + "'"
        }
        return this.zonedComputedOnce(context, this.oracleInstantOfWall(wall, zone, interpretation.disambiguation, offset), value, 'zoned')
    }
    /**
     * A zoned date and time plus a duration (multiplied by sign), as Temporal adds it: its years, months, weeks and days
     * to its wall clock (the day kept in the month, or the query failing when the month hasn't it, with reject), taken
     * back to its zone; then its time to that instant
     */
    protected override appendZonedWithDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, sign: 1 | -1, reject: boolean): string {
        const parts = this.zonedDurationParts(context, value, sign)
        if (!parts) {
            return this.appendSql(valueSource, context, this.typesTemporalConsts())
        }
        if (this.libraryFunctionsInstalled() && (parts.months !== undefined || parts.days !== undefined)) {
            // The function of the library adds the months and the days to the wall clock in its zone and takes it back
            // to the zone, writing the value once; the value itself without them; then the time to that instant
            const added =
                'tsq_zoned_plus_date(' +
                this.appendSql(valueSource, context, false) +
                ', ' +
                (parts.months ?? '0') +
                ', ' +
                (parts.days ?? '0') +
                ', ' +
                (reject ? '1' : '0') +
                ')'
            return this.zonedComputedOnce(
                context,
                parts.seconds === undefined ? added : '(' + added + ' + ' + parts.seconds + ')',
                undefined,
                'zoned',
                value,
                'duration',
            )
        }
        const zoned = this.zonedOperandSql(context, valueSource, 'zoned')
        const zone = this.zonedZoneOf(context, valueSource, zoned)
        let result = zoned
        if (parts.months !== undefined || parts.days !== undefined) {
            const added = this.zonedWallPlusDate(context, this.zonedWallOf(zoned, zone), parts.months, parts.days, reject)
            const rezoned = this.oracleInstantOfWall(added, zone, 'compatible', undefined)
            result = parts.hasDate === undefined ? rezoned : '(case when ' + parts.hasDate + ' then ' + rezoned + ' else ' + zoned + ' end)'
        }
        if (parts.seconds !== undefined) {
            result = '(' + result + ' + ' + parts.seconds + ')'
        }
        return this.zonedComputedOnce(context, result, valueSource, 'zoned', value, 'duration')
    }
    /** The hours from the start of its day to the start of the next one, in its zone: Temporal's `hoursInDay` */
    override zonedHoursInDay(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.libraryFunctionsInstalled()) {
            return 'tsq_zoned_hours_in_day(' + this.appendSql(valueSource, context, false) + ')'
        }
        const zoned = this.zonedOperandSql(context, valueSource, 'zoned')
        const zone = this.zonedZoneOf(context, valueSource, zoned)
        // The instants in UTC as DATEs: their difference is in days (a day is whole seconds long)
        const hours =
            '(cast(sys_extract_utc(' +
            this.oracleStartOfDay(zoned, zone, true) +
            ') as date) - cast(sys_extract_utc(' +
            this.oracleStartOfDay(zoned, zone, false) +
            ') as date)) * 24'
        return this.zonedComputedOnce(context, hours, valueSource, 'zoned')
    }
    /** Rounded to a day, as Temporal's `round('day')`: the start of its day or of the next one in its zone, the nearer one by the length of the day */
    override zonedRoundToDay(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        const mode = expectPlainTemporalRoundingMode(value)
        if (this.libraryFunctionsInstalled()) {
            return 'tsq_zoned_round_day(' + this.appendSql(valueSource, context, false) + ", '" + mode + "')"
        }
        const zoned = this.zonedOperandSql(context, valueSource, 'zoned')
        const zone = this.zonedZoneOf(context, valueSource, zoned)
        const start = this.oracleStartOfDay(zoned, zone, false)
        let rounded: string
        switch (mode) {
            case 'trunc':
                rounded = start
                break
            case 'ceil':
                rounded = '(case when ' + zoned + ' = ' + start + ' then ' + start + ' else ' + this.oracleStartOfDay(zoned, zone, true) + ' end)'
                break
            default: {
                // halfTrunc, and halfEven, whose even multiple is the start of the day (no day from it), take the start at the half
                const end = this.oracleStartOfDay(zoned, zone, true)
                const comparison = mode === 'halfExpand' ? ' >= ' : ' > '
                rounded =
                    '(case when (' + zoned + ' - ' + start + ') * 2' + comparison + '(' + end + ' - ' + start + ') then ' + end + ' else ' + start + ' end)'
            }
        }
        return this.zonedComputedOnce(context, rounded, valueSource, 'zoned')
    }
    /**
     * The duration from one zoned date and time to another in days or larger units, as Temporal's `until` (or `since`),
     * with the function of the library tsq_zoned_until: the days of the calendar in their zone, which must be the same,
     * with the length each day has there (23 or 25 hours where the zone changes its offset), rounded as Temporal rounds
     */
    override zonedUntil(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, _typeClass: DataTypeClass): string {
        return this.oracleZonedDifference(context, valueSource, value, value2, false)
    }
    override zonedSince(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, _typeClass: DataTypeClass): string {
        return this.oracleZonedDifference(context, valueSource, value, value2, true)
    }
    private oracleZonedDifference(context: SqlBuildContext, valueSource: SqlPart, other: SqlPart, options: unknown, since: boolean): string {
        const difference = plainTemporalDifferenceOf(options, 'timestamp', since, 'hour')
        if (!difference) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: options, typeName: 'duration' },
                'Invalid options of ' + (since ? 'since' : 'until') + ': ' + valueForMessage(options),
            )
        }
        const result = 'tsq_zoned_until(' + this.appendSql(valueSource, context, false) + ', ' + this.appendSql(other, context, false) + ', '
        return (
            result +
            "'" +
            difference.largestUnit +
            "', '" +
            difference.smallestUnit +
            "', " +
            difference.increment +
            ", '" +
            difference.mode +
            "', " +
            (difference.negated ? '-1' : '1') +
            ')'
        )
    }
    /**
     * A time zone where Oracle takes it, after `at time zone`, which accepts no bind: a text (a value, which Temporal
     * checked where it was given, or a const of text, which nobody checks and Oracle rejects if it doesn't know it) is
     * written as it is; a value source as it is
     */
    private oracleTimeZoneSql(context: SqlBuildContext, value: unknown): string {
        const zone: unknown = value instanceof ConstNode ? value.value : value
        if (typeof zone === 'string') {
            return "'" + zone.replaceAll("'", "''") + "'"
        }
        if (value instanceof SqlPart) {
            return this.appendValue(value, context, registeredDataType('string'), false)
        }
        return this.invalidTimeZone(zone)
    }
    /** The projection of a plainDateTime casts its value to a timestamp, unless the SQL of its operation already is one */
    protected override appendResultColumnProjectionOfValueSource(value: AnyValueSource, sql: string, context: SqlBuildContext): string {
        if (
            sql === '' ||
            !isPlainDateTimeClass(classOf(value)) ||
            typeAdapterOfValueSource(value)?.transformProjection !== undefined ||
            !this.writesATimestamp(nodeOf(value))
        ) {
            return super.appendResultColumnProjectionOfValueSource(value, sql, context)
        }
        const adapterContext = this.typeAdapterContextOf(undefined)
        adapterContext.setProjectedSqlForm('timestamp')
        const result = super.appendResultColumnProjectionOfValueSource(value, sql, context)
        adapterContext.setProjectedSqlForm(undefined)
        return result
    }
    /** Whether the SQL of the node is a TIMESTAMP: the current date and time, or a cast to one */
    private writesATimestamp(valueNode: ValueSourceNode): boolean {
        let node = valueNode
        while (node instanceof NoopNode) {
            node = node.receiver
        }
        switch (node.operationName()) {
            case 'currentPlainDateTime':
            case 'toPlainDateTime':
            case 'zonedToPlainDateTime':
                return true
            case 'instantToPlainDateTime': {
                // Of a value declared without zone, only a DATE is cast (see oracleDeclaredWallClock)
                const receiver = node instanceof ReceiverNode ? node.receiver : undefined
                if (receiver === undefined || !this.isDeclaredWithoutZone(receiver)) {
                    return receiver !== undefined
                }
                const sqlDataType = sqlDataTypeOfPart(receiver)
                return sqlDataType?.family === 'datetime' && sqlDataType.precision === 0
            }
            default:
                return false
        }
    }
    override instantToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.isDeclaredWithoutZone(valueSource)) {
            // It is the wall clock of the zone of the database
            return this.oracleDeclaredWallClock(context, valueSource)
        }
        // The wall clock of the session (the zone of the database), with all its digits: a value without zone, a DATE
        // too, is completed with it first (`at local` rejects a DATE, ORA-30084)
        return 'cast(cast(' + this.appendSql(valueSource, context, false) + ' as timestamp(9) with time zone) at local as timestamp(9))'
    }
    override year(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(year from ' + (this.appendZonedUtcTimestamp(context, valueSource) ?? this.appendSql(valueSource, context, false)) + ')'
    }
    override monthFromZero(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(month from ' + (this.appendZonedUtcTimestamp(context, valueSource) ?? this.appendSql(valueSource, context, false)) + ') - 1'
    }
    override dayOfWeekFromSunday(context: SqlBuildContext, valueSource: SqlPart): string {
        // https://riptutorial.com/oracle/example/31649/getting-the-day-of-the-week
        const day = this.appendValueForTheDay(context, valueSource)
        return 'mod(trunc(' + day + ') - trunc(' + day + ", 'IW') + 1, 7)"
    }
    /**
     * The value whose day a date function reads: trunc and to_char of a value with zone give the day of the zone it
     * was stored with, so a localDateTime is taken to the UTC digits of its instant first. A date, a DATE read as a
     * timestamp and a Temporal value without zone have no zone
     */
    private appendValueForTheDay(context: SqlBuildContext, valueSource: SqlPart): string {
        // A Temporal value without zone has no instant: its day is the one of its digits, as it is read
        if (valueSource instanceof ValueSourceNode && isPlainTemporalClass(classOf(valueSource.valueSource))) {
            return this.appendSql(valueSource, context, false)
        }
        return (
            this.appendZonedUtcTimestamp(context, valueSource) ??
            (valueSource instanceof ValueSourceNode && isLocalDateTimeValueSource(valueSource.valueSource) && !this.isDateReadAsTimestamp(valueSource)
                ? this.appendUtcTimestamp(context, valueSource)
                : this.appendSql(valueSource, context, false))
        )
    }
    override month(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(month from ' + (this.appendZonedUtcTimestamp(context, valueSource) ?? this.appendSql(valueSource, context, false)) + ')'
    }
    override daysInMonthOf(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(day from last_day(' + this.appendSql(valueSource, context, false) + '))'
    }
    override monthCode(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'to_char(' + this.appendSql(valueSource, context, false) + ', \'"M"MM\')'
    }
    override toPlainMonthDay(context: SqlBuildContext, valueSource: SqlPart): string {
        // Its month and day in the reference year: a text of numbers, read with a format of numbers (no setting of the
        // session takes part)
        return "to_date('" + this.yearOfStoredMonthDays() + "' || to_char(" + this.appendSql(valueSource, context, false) + ", 'MMDD'), 'YYYYMMDD')"
    }
    protected override durationRoundOfMonthOperand(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'trunc(' + this.appendSql(valueSource, context, this.isConstOperand(valueSource)) + ", 'MM')"
    }
    override toPlainYearMonth(context: SqlBuildContext, valueSource: SqlPart): string {
        // The first day of its month, and the days to the reference day
        const day = this.dayOfStoredYearMonths()
        return 'trunc(' + this.appendSql(valueSource, context, false) + ", 'MM')" + (day === 1 ? '' : ' + ' + (day - 1))
    }
    override dayOfWeek(context: SqlBuildContext, valueSource: SqlPart): string {
        // The days since the Monday of its ISO week, 'IW': 1 Monday to 7 Sunday, whatever the territory of the session
        const day = this.appendValueForTheDay(context, valueSource)
        return 'trunc(' + day + ') - trunc(' + day + ", 'IW') + 1"
    }
    override dayOfYear(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'to_number(to_char(' + this.appendValueForTheDay(context, valueSource) + ", 'DDD'))"
    }
    override microsecond(context: SqlBuildContext, valueSource: SqlPart): string {
        // The microseconds of the second ('FF6'); Temporal's are the ones of the millisecond
        return 'mod(to_number(to_char(' + this.appendTimestampForTimeGetter(context, valueSource) + ", 'FF6')), 1000)"
    }
    override toPlainDate(context: SqlBuildContext, valueSource: SqlPart): string {
        // trunc of a DATE or a TIMESTAMP is the DATE of its day
        return 'trunc(' + this.appendSql(valueSource, context, false) + ')'
    }
    override toPlainTime(context: SqlBuildContext, valueSource: SqlPart): string {
        // Oracle has no TIME type: a time of the day is a TIMESTAMP on dateOfStoredTimes, the time since the start of its day
        // added to it
        const value = this.appendSqlParenthesis(valueSource, context, false)
        return this.oracleDateOfStoredTimes() + ' + (' + value + ' - trunc(' + value + '))'
    }
    override toPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(' + this.appendSql(valueSource, context, false) + ' as timestamp(9))'
    }
    /**
     * A date, a time or a date and time plus a duration (multiplied by sign), as Temporal adds it: the months keeping
     * the day in the month (add_months gives the last day of the month to the last day of another: Feb 29 plus a month
     * is Mar 31 for it, Mar 29 for Temporal, so the days it moves past the day of the value are taken back), then the
     * days and the time; a time goes round at midnight
     */
    protected override appendWithDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass, sign: 1 | -1): string {
        const fields = this.temporalFieldsOfDurationOperation(typeClass)
        let months: string | undefined
        let days: string | undefined
        // The seconds with their fraction
        let seconds: string | undefined
        const negative = sign < 0 ? '-' : ''
        if (!(value instanceof ValueSourceNode)) {
            const constant = this.constantDurationParts(value, typeClass, fields, sign)
            if (isZeroDuration(constant)) {
                return this.appendSql(valueSource, context, false)
            }
            const int = registeredDataType('int')
            months = constant.months === 0 ? undefined : this.appendValue(constant.months, context, int, false)
            days = constant.days === 0 ? undefined : this.appendValue(constant.days, context, int, false)
            if (constant.seconds !== 0 || constant.nanoseconds !== 0) {
                seconds = this.appendValue(BigInt(constant.seconds), context, registeredDataType('bigint'), false)
                if (constant.nanoseconds !== 0) {
                    seconds += ' + ' + this.appendValue(constant.nanoseconds, context, int, false) + ' / 1000000000'
                }
            }
        } else {
            const duration = value
            if (durationFieldsOf(duration)) {
                const hasSeconds = this.durationHasPart(duration, 'S')
                if (fields !== 'time') {
                    months = this.durationHasPart(duration, 'M') ? this.signedDurationTextPart(context, duration, 'M', sign) : undefined
                }
                if (fields === 'date') {
                    days = this.signedDurationOfFieldsWholeDays(context, duration, sign)
                } else {
                    if (fields === 'timestamp') {
                        days = this.durationHasPart(duration, 'D') ? this.signedDurationTextPart(context, duration, 'D', sign) : undefined
                    }
                    const secondsPart = hasSeconds ? this.signedDurationTextPart(context, duration, 'S', sign) : undefined
                    const fraction = this.durationHasPart(duration, 'N')
                        ? this.signedDurationTextPart(context, duration, 'N', sign) + ' / 1000000000'
                        : undefined
                    seconds = secondsPart === undefined ? fraction : fraction === undefined ? secondsPart : '(' + secondsPart + ' + ' + fraction + ')'
                }
                if (months === undefined && days === undefined && seconds === undefined) {
                    return this.appendSql(valueSource, context, false)
                }
            } else if (this.isDurationKeptAsText(duration)) {
                if (fields !== 'time') {
                    months = this.signedDurationTextPart(context, duration, 'M', sign)
                    days = this.signedDurationTextPart(context, duration, 'D', sign)
                }
                if (fields === 'date') {
                    days = '(' + days + ' + ' + this.truncatedDivision(this.signedDurationTextPart(context, duration, 'S', sign), '86400') + ')'
                } else {
                    seconds =
                        '(' +
                        this.signedDurationTextPart(context, duration, 'S', sign) +
                        ' + ' +
                        this.signedDurationTextPart(context, duration, 'N', sign) +
                        ' / 1000000000)'
                }
            } else if (this.isYearToMonthDuration(duration)) {
                if (fields === 'time') {
                    return this.appendSql(valueSource, context, false)
                }
                const interval = this.appendDurationOperand(context, duration)
                months = negative + '(extract(year from ' + interval + ') * 12 + extract(month from ' + interval + '))'
            } else {
                const interval = this.appendDurationOperand(context, duration)
                if (fields === 'timestamp') {
                    // A TIMESTAMP plus an interval of days to seconds adds its days and its time
                    return this.appendSqlParenthesis(valueSource, context, false) + (sign < 0 ? ' - ' : ' + ') + interval
                }
                if (fields === 'date') {
                    // Its hours are less than a day: the time adds no whole day
                    days = negative + 'extract(day from ' + interval + ')'
                } else {
                    seconds =
                        negative +
                        '(extract(day from ' +
                        interval +
                        ') * 86400 + extract(hour from ' +
                        interval +
                        ') * 3600 + extract(minute from ' +
                        interval +
                        ') * 60 + extract(second from ' +
                        interval +
                        '))'
                }
            }
        }
        if (fields === 'time') {
            // The seconds of the day, with their fraction, plus the ones of the duration, modulo a day
            const secondsOfTheDay = this.nanosecondsSinceMidnight(context, valueSource) + ' / 1000000000'
            const ofTheDay = !(value instanceof ValueSourceNode)
                ? // Less than a day, either way
                  'mod(' + secondsOfTheDay + ' + ' + seconds + ' + 86400, 86400)'
                : 'mod(mod(' + secondsOfTheDay + ' + ' + seconds + ', 86400) + 86400, 86400)'
            return this.oracleDateOfStoredTimes() + ' + numtodsinterval(' + ofTheDay + ", 'second')"
        }
        let result: string
        if (fields === 'date') {
            result =
                months === undefined
                    ? this.appendSqlParenthesis(valueSource, context, false)
                    : this.appendKeepingTheDay(this.appendSql(valueSource, context, false), months)
            return days === undefined ? result : result + ' + ' + days
        }
        if (months === undefined) {
            result = this.appendSqlParenthesis(valueSource, context, false)
        } else {
            // The months added to its day, and its time of the day added back
            const value = this.appendSql(valueSource, context, false)
            result =
                'cast(' +
                this.appendKeepingTheDay('trunc(' + value + ')', months) +
                ' as timestamp(9)) + (cast(' +
                value +
                ' as timestamp(9)) - trunc(' +
                value +
                '))'
        }
        if (days !== undefined) {
            result += ' + numtodsinterval(' + days + ", 'day')"
        }
        if (seconds !== undefined) {
            result += ' + numtodsinterval(' + seconds + ", 'second')"
        }
        return result
    }
    protected override truncatedDivision(dividend: string, divisor: string): string {
        // A division of numbers keeps the fraction
        return 'trunc(' + dividend + ' / ' + divisor + ')'
    }
    protected override integerPart(sql: string): string {
        return sql
    }
    protected override integerRemainder(dividend: string, divisor: string): string {
        return 'mod(' + dividend + ', ' + divisor + ')'
    }
    protected override daysInMonth(context: SqlBuildContext, year: string, month: string): string {
        return 'extract(day from last_day(' + this.makeDate(context, year, month, '1') + '))'
    }
    protected override datePlusMonths(context: SqlBuildContext, valueSource: SqlPart, months: string): string {
        return 'add_months(' + this.appendSql(valueSource, context, false) + ', ' + months + ')'
    }
    protected override makeDate(_context: SqlBuildContext, year: string, month: string, day: string): string {
        // The months and days from January 1st of the year 1: no text, so no format of the session takes part
        return "(add_months(date '0001-01-01', (" + year + ' - 1) * 12 + ' + month + ' - 1) + ' + day + ' - 1)'
    }
    protected override nanosecondOfSecond(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'to_number(to_char(' + this.appendTimestampForTimeGetter(context, valueSource) + ", 'FF9'))"
    }
    protected override makeTime(_context: SqlBuildContext, hour: string, minute: string, second: string, nanoseconds: string): string {
        // Oracle has no TIME type: a time of the day is a TIMESTAMP on dateOfStoredTimes
        return this.oracleDateOfStoredTimes() + ' + numtodsinterval(' + oracleSecondsOfTheDay(hour, minute, second, nanoseconds) + ", 'second')"
    }
    protected override makeTimestamp(
        context: SqlBuildContext,
        year: string,
        month: string,
        day: string,
        hour: string,
        minute: string,
        second: string,
        nanoseconds: string,
    ): string {
        return (
            'cast(' +
            this.makeDate(context, year, month, day) +
            ' as timestamp(9)) + numtodsinterval(' +
            oracleSecondsOfTheDay(hour, minute, second, nanoseconds) +
            ", 'second')"
        )
    }
    /**
     * Oracle's intervals keep days to seconds or years to months, not both: a difference is its ISO 8601 text, as where
     * there is no interval
     */
    protected override isDurationKeptAsText(valueSource: SqlPart): boolean {
        // A duration of fields of the query is its text, as a difference: an interval keeps days to seconds or years to months
        return isDifference(valueSource) || durationFieldsOf(valueSource) !== undefined || super.isDurationKeptAsText(valueSource)
    }
    protected override appendDurationOperand(context: SqlBuildContext, duration: SqlPart): string {
        const sql = super.appendDurationOperand(context, duration)
        // A null is sent without type, and Oracle reads the fields of an interval alone
        return this.isNullValue(duration) ? 'to_dsinterval(' + sql + ')' : sql
    }
    protected override durationHasDaysSql(context: SqlBuildContext, duration: SqlPart): string {
        if (this.isDurationKeptAsText(duration)) {
            return super.durationHasDaysSql(context, duration)
        }
        // An interval of days to seconds has days and no months; one of years to months has years and months
        const interval = this.appendDurationOperand(context, duration)
        if (this.isYearToMonthDuration(duration)) {
            return 'extract(year from ' + interval + ') <> 0 or extract(month from ' + interval + ') <> 0'
        }
        return 'extract(day from ' + interval + ') <> 0'
    }
    protected override durationHasUnitsBelowMonthsSql(context: SqlBuildContext, duration: SqlPart): string | undefined {
        if (this.isDurationKeptAsText(duration)) {
            return super.durationHasUnitsBelowMonthsSql(context, duration)
        }
        if (this.isYearToMonthDuration(duration)) {
            // An interval of years to months has nothing else
            return undefined
        }
        return this.appendDurationOperand(context, duration) + " <> interval '0' second"
    }
    protected override bigintOfInteger(sql: string): string {
        // A number has every digit
        return sql
    }
    /**
     * A field of an interval of Oracle: one of days to seconds keeps days and a time with nanoseconds, one of years to
     * months years and months; the others are zero (null for a null interval)
     */
    protected override intervalField(context: SqlBuildContext, valueSource: SqlPart, field: DurationFieldName): string {
        const interval = this.appendSqlParenthesis(valueSource, context, false)
        const yearToMonth = this.isYearToMonthDuration(valueSource)
        switch ((field === 'years' || field === 'months') === yearToMonth ? field : 'zero') {
            case 'years':
            case 'months':
            case 'days':
            case 'hours':
            case 'minutes':
                return 'extract(' + field.slice(0, -1) + ' from ' + interval + ')'
            case 'seconds':
                return 'trunc(extract(second from ' + interval + '))'
            case 'milliseconds':
                return 'mod(trunc(extract(second from ' + interval + ') * 1000), 1000)'
            case 'microseconds':
                return 'mod(trunc(extract(second from ' + interval + ') * 1000000), 1000)'
            case 'nanoseconds':
                return 'mod(trunc(extract(second from ' + interval + ') * 1000000000), 1000)'
            default:
                return 'case when ' + interval + ' is not null then 0 end'
        }
    }
    protected override isDurationSumKeptAsText(): boolean {
        // As a difference, the text Temporal writes: an interval of days to seconds would write PT25H as 1 day 1 hour
        return true
    }
    protected override plusDurationFunction(fields: 'date' | 'time' | 'timestamp' | 'instant', duration: SqlPart): string | undefined {
        // An interval of days to seconds added to a time or an instant, which take its parts or check them: read once by
        // the function
        if (this.isDurationKeptAsText(duration) || this.isYearToMonthDuration(duration)) {
            return undefined
        }
        return fields === 'time' ? 'tsq_time_plus_duration' : fields === 'instant' ? 'tsq_instant_plus_duration' : undefined
    }
    protected override plusDurationExtraArguments(fields: 'date' | 'time' | 'timestamp' | 'instant'): string {
        // A time is kept on the date of the stored times
        return fields === 'time' ? ', ' + this.oracleDateOfStoredTimes() : ''
    }
    protected override durationOperandForFunction(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.isDurationKeptAsText(valueSource)) {
            return super.durationOperandForFunction(context, valueSource)
        }
        // An interval as its ISO 8601 text
        return (this.isYearToMonthDuration(valueSource) ? 'tsq_ym_interval_text(' : 'tsq_ds_interval_text(') + this.appendSql(valueSource, context, false) + ')'
    }
    protected override durationIntervalAsText(context: SqlBuildContext, valueSource: SqlPart): string {
        // The text of the fields of the interval, each with the sign of the duration, by tsq_duration_text, which every
        // query of durations needs (tsq_ds_interval_text is one of the optional functions)
        const interval = this.appendSqlParenthesis(valueSource, context, false)
        if (this.isYearToMonthDuration(valueSource)) {
            return 'tsq_duration_text(extract(year from ' + interval + '), extract(month from ' + interval + "), 0, 0, 0, 0, 0, 'second')"
        }
        return (
            'tsq_duration_text(0, 0, 0, extract(day from ' +
            interval +
            '), extract(hour from ' +
            interval +
            '), extract(minute from ' +
            interval +
            '), extract(second from ' +
            interval +
            ") * 1000000000, 'second')"
        )
    }
    protected override durationTextAsInterval(context: SqlBuildContext, valueSource: SqlPart, column: SqlPart): string {
        // The interval of its parts the column keeps; the query fails, as the value would be rejected, when it has others,
        // or, for a duration of fields of the query, when they have different signs, as Temporal throws
        const fields = durationFieldsOf(valueSource)
        let condition: string
        let interval: string
        if (this.isYearToMonthDuration(column)) {
            condition = this.durationPartsCondition(context, valueSource, 'D', 'S', 'N')
            interval = 'numtoyminterval(' + this.durationTextPart(context, valueSource, 'M') + ", 'month')"
        } else {
            condition = this.durationPartsCondition(context, valueSource, 'M', undefined, undefined)
            const days = this.durationHasPart(valueSource, 'D') ? 'numtodsinterval(' + this.durationTextPart(context, valueSource, 'D') + ", 'day')" : undefined
            const hasSeconds = this.durationHasPart(valueSource, 'S')
            const hasNanoseconds = this.durationHasPart(valueSource, 'N')
            const seconds =
                hasSeconds || hasNanoseconds
                    ? 'numtodsinterval(' +
                      (hasSeconds ? this.durationTextPart(context, valueSource, 'S') : '') +
                      (hasSeconds && hasNanoseconds ? ' + ' : '') +
                      (hasNanoseconds ? this.durationTextPart(context, valueSource, 'N') + ' / 1000000000' : '') +
                      ", 'second')"
                    : undefined
            interval = days === undefined ? (seconds ?? "numtodsinterval(0, 'second')") : seconds === undefined ? days : days + ' + ' + seconds
        }
        const sign = fields ? this.signOfDurationFieldsCondition(context, fields) : undefined
        if (sign !== undefined) {
            condition = condition === '' ? sign : '(' + condition + ') or (' + sign + ')'
        }
        return condition === '' ? interval : this.anyValueOrErrorWhen(context, interval, condition)
    }
    /** The condition that a duration has a part that isn't 0 of the ones given (the ones its fields give, for fields of the query) */
    private durationPartsCondition(
        context: SqlBuildContext,
        valueSource: SqlPart,
        a: 'M' | 'D' | 'S' | 'N',
        b: 'M' | 'D' | 'S' | 'N' | undefined,
        c: 'M' | 'D' | 'S' | 'N' | undefined,
    ): string {
        let condition = ''
        if (this.durationHasPart(valueSource, a)) {
            condition += this.durationTextPart(context, valueSource, a) + ' <> 0'
        }
        if (b !== undefined && this.durationHasPart(valueSource, b)) {
            condition += (condition === '' ? '' : ' or ') + this.durationTextPart(context, valueSource, b) + ' <> 0'
        }
        if (c !== undefined && this.durationHasPart(valueSource, c)) {
            condition += (condition === '' ? '' : ' or ') + this.durationTextPart(context, valueSource, c) + ' <> 0'
        }
        return condition
    }
    protected override durationPartsForSum(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.isDurationKeptAsText(valueSource)) {
            return super.durationPartsForSum(context, valueSource)
        }
        const interval = this.appendSqlParenthesis(valueSource, context, false)
        if (this.isYearToMonthDuration(valueSource)) {
            return 'case when extract(year from ' + interval + ') <> 0 or extract(month from ' + interval + ') <> 0 then 1 else 10 end, 0, 0, 0'
        }
        const fraction = 'mod(abs(extract(second from ' + interval + ')) * 1000000000, 1000000000)'
        let result =
            'case when extract(day from ' +
            interval +
            ') <> 0 then 3 when extract(hour from ' +
            interval +
            ') <> 0 then 4 when extract(minute from ' +
            interval +
            ') <> 0 then 5'
        result +=
            ' when trunc(extract(second from ' +
            interval +
            ')) <> 0 then 6 when ' +
            fraction +
            ' >= 1000000 then 7 when ' +
            fraction +
            ' >= 1000 then 8 when ' +
            fraction +
            ' <> 0 then 9 else 10 end, '
        result +=
            'extract(day from ' +
            interval +
            '), extract(hour from ' +
            interval +
            ') * 3600 + extract(minute from ' +
            interval +
            ') * 60 + trunc(extract(second from ' +
            interval +
            ')), '
        return result + 'mod(extract(second from ' + interval + ') * 1000000000, 1000000000)'
    }
    protected override durationPartsForTotal(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.isDurationKeptAsText(valueSource)) {
            return super.durationPartsForTotal(context, valueSource)
        }
        const interval = this.appendSqlParenthesis(valueSource, context, false)
        if (this.isYearToMonthDuration(valueSource)) {
            return 'extract(year from ' + interval + ') * 12 + extract(month from ' + interval + '), 0, 0, 0, 0'
        }
        const result =
            '0, 0, extract(day from ' +
            interval +
            '), extract(hour from ' +
            interval +
            ') * 3600 + extract(minute from ' +
            interval +
            ') * 60 + trunc(extract(second from ' +
            interval +
            ')), '
        return result + 'mod(extract(second from ' + interval + ') * 1000000000, 1000000000)'
    }
    override durationSign(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.isDurationKeptAsText(valueSource)) {
            return super.durationSign(context, valueSource)
        }
        if (this.isYearToMonthDuration(valueSource)) {
            return (
                'sign(extract(year from ' +
                this.appendSqlParenthesis(valueSource, context, false) +
                ') * 12 + extract(month from ' +
                this.appendSqlParenthesis(valueSource, context, false) +
                '))'
            )
        }
        return (
            'sign(extract(day from ' +
            this.appendSqlParenthesis(valueSource, context, false) +
            ') * 86400 + extract(hour from ' +
            this.appendSqlParenthesis(valueSource, context, false) +
            ') * 3600 + extract(minute from ' +
            this.appendSqlParenthesis(valueSource, context, false) +
            ') * 60 + extract(second from ' +
            this.appendSqlParenthesis(valueSource, context, false) +
            '))'
        )
    }
    override durationAbs(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.isDurationKeptAsText(valueSource)) {
            return super.durationAbs(context, valueSource)
        }
        const interval = this.appendSqlParenthesis(valueSource, context, false)
        const zero = this.isYearToMonthDuration(valueSource) ? "numtoyminterval(0, 'month')" : "numtodsinterval(0, 'second')"
        return 'case when ' + interval + ' < ' + zero + ' then ' + interval + ' * -1 else ' + interval + ' end'
    }
    override durationNegated(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.isDurationKeptAsText(valueSource)) {
            return super.durationNegated(context, valueSource)
        }
        // Oracle has no minus of an interval: an interval times -1
        return '(' + this.appendSqlParenthesis(valueSource, context, false) + ' * -1)'
    }
    protected override differenceTotal(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        if (this.libraryFunctionsInstalled() && d.fields === 'timestamp') {
            // The days of the dates and the nanoseconds of the times of the day, each value written once
            return 'tsq_nanoseconds_between(' + this.appendSql(d.one, context, false) + ', ' + this.appendSql(d.two, context, false) + ')'
        }
        return super.differenceTotal(context, d)
    }
    protected override nanosecondsSinceMidnight(context: SqlBuildContext, valueSource: SqlPart): string {
        // The seconds since midnight followed by the nine digits of the fraction: the nanoseconds, a number of digits
        return 'to_number(to_char(' + this.appendTimestampForTimeGetter(context, valueSource) + ", 'SSSSSFF9'))"
    }
    protected override withWholeTime(
        context: SqlBuildContext,
        valueSource: SqlPart,
        given: PlainTemporalConstantFields,
        _fields: 'time' | 'timestamp',
    ): string {
        return this.appendSqlParenthesis(valueSource, context, false) + ' + numtodsinterval(' + this.withSeconds(context, valueSource, given) + ", 'second')"
    }
    protected override dateOfValue(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'trunc(' + this.appendSql(valueSource, context, false) + ')'
    }
    protected override timeOfNanoseconds(_context: SqlBuildContext, nanoseconds: string): string {
        return this.oracleDateOfStoredTimes() + ' + numtodsinterval(mod(' + nanoseconds + ", 86400000000000) / 1000000000, 'second')"
    }
    protected override dateTimeOfNanoseconds(_context: SqlBuildContext, date: string, nanoseconds: string): string {
        return 'cast(' + date + ' as timestamp(9)) + numtodsinterval((' + nanoseconds + ") / 1000000000, 'second')"
    }
    protected override validDayOrError(_context: SqlBuildContext, year: string, month: string, day: string): string {
        // A text of numbers, read with a format of numbers: no setting of the session takes part
        return 'extract(day from to_date((' + year + ") || '-' || (" + month + ") || '-' || (" + day + "), 'YYYY-MM-DD'))"
    }
    protected override shiftDays(_context: SqlBuildContext, value: string, days: string): string {
        return value + ' + numtodsinterval(' + days + ", 'day')"
    }
    protected override hasDurationMonths(value: unknown, typeClass: DataTypeClass, fields: 'date' | 'time' | 'timestamp', sign: 1 | -1): boolean {
        // An interval of days to seconds has no months
        if (value instanceof ValueSourceNode && !this.isDurationKeptAsText(value) && !this.isYearToMonthDuration(value)) {
            return false
        }
        return super.hasDurationMonths(value, typeClass, fields, sign)
    }
    /** add_months of a DATE, its day kept in the month as Temporal keeps it: the days it moves past the day of the value taken back */
    private appendKeepingTheDay(date: string, months: string): string {
        const added = 'add_months(' + date + ', ' + months + ')'
        return '(' + added + ' - greatest(0, extract(day from ' + added + ') - extract(day from ' + date + ')))'
    }
    /** Whether a duration value source is an interval of years to months (its SQL data type says it) */
    private isYearToMonthDuration(valueSource: SqlPart): boolean {
        const from = durationComputedFrom(valueSource)
        if (from) {
            return this.isYearToMonthDuration(from)
        }
        const typeClass = classOfPart(valueSource)
        const sqlDataType = durationSqlDataTypeOf(typeClass === undefined ? undefined : sqlDataTypeOf(typeClass), typeClass)
        return sqlDataType?.family === 'interval' && sqlDataType.fields === 'year to month'
    }
    override toPlainDateTimeAt(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        // The time of the day (a TIMESTAMP on dateOfStoredTimes, written once) as the interval since the start of its day
        return (
            'cast(' +
            this.appendSql(valueSource, context, false) +
            " as timestamp(9)) + to_dsinterval('0 ' || to_char(cast(" +
            this.appendPlainTimeOperand(context, value) +
            " as timestamp(9)), 'HH24:MI:SS.FF9'))"
        )
    }
    /**
     * The value as a TIMESTAMP with the UTC digits of its instant: the epoch without zone plus the interval from it. A
     * DATE or a TIMESTAMP has no zone and none takes part; a value with zone (an offset, a region, or a local time zone)
     * is compared with the epoch in the session zone, the zone of the database (see oracleSessionTimeZone), which gives its instant
     */
    private appendUtcTimestamp(context: SqlBuildContext, valueSource: SqlPart): string {
        const declared = this.oracleDeclaredUtcWallClock(context, valueSource)
        if (declared !== undefined) {
            return declared
        }
        const sql = this.appendSql(valueSource, context, false)
        // An instant the query computed in UTC is that date and time (see oracleUtcOfInstantOfUtc)
        return oracleUtcOfInstantOfUtc(sql) ?? "timestamp '1970-01-01 00:00:00' + (" + sql + " - timestamp '1970-01-01 00:00:00')"
    }
    override hour(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(hour from ' + this.appendTimestampForTimeGetter(context, valueSource) + ')'
    }
    override minute(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(minute from ' + this.appendTimestampForTimeGetter(context, valueSource) + ')'
    }
    override second(context: SqlBuildContext, valueSource: SqlPart): string {
        const zoned = this.appendZonedUtcTimestamp(context, valueSource)
        if (zoned) {
            return 'trunc(extract(second from ' + zoned + '))'
        }
        if (this.isDateReadAsTimestamp(valueSource)) {
            // A DATE has no fraction of a second to truncate
            return 'extract(second from ' + this.appendTimestampForTimeGetter(context, valueSource) + ')'
        }
        return 'trunc(extract(second from ' + this.appendSql(valueSource, context, false) + '))'
    }
    override millisecond(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'to_number(to_char(' + this.appendTimestampForTimeGetter(context, valueSource) + ", 'FF3'))"
    }
    /** The value for `extract` of the time or `to_char` of the fraction: a DATE column read as a timestamp is cast */
    private appendTimestampForTimeGetter(context: SqlBuildContext, valueSource: SqlPart): string {
        const zoned = this.appendZonedUtcTimestamp(context, valueSource)
        if (zoned) {
            return zoned
        }
        if (this.isDateReadAsTimestamp(valueSource)) {
            return 'cast(' + this.appendSql(valueSource, context, false) + ' as timestamp)'
        }
        return this.appendSql(valueSource, context, false)
    }
    override buildCallProcedure(context: SqlBuildContext, procedureName: string, procedureParams: readonly AnyValueSource[]): string {
        let result = 'begin ' + this.escape(procedureName, false, true) + '('
        for (let i = 0, length = procedureParams.length; i < length; i++) {
            result += (i > 0 ? ', ' : '') + this.appendSql(nodeOf(procedureParams[i]!), context, false)
        }

        return result + '); end;'
    }
    override buildCallFunction(context: SqlBuildContext, functionCall: AnyValueSource): string {
        return super.buildCallFunction(context, functionCall) + ' from dual'
    }
    override stringConcat(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return 'listagg(' + this.appendSql(value, context, false) + ", ',') within group (order by " + this.appendSql(value, context, false) + ')'
        } else if (separator === '') {
            return 'listagg(' + this.appendSql(value, context, false) + ') within group (order by ' + this.appendSql(value, context, false) + ')'
        } else {
            return (
                'listagg(' +
                this.appendSql(value, context, false) +
                ', ' +
                this.appendValue(separator, context, registeredDataType('string'), false) +
                ') within group (order by ' +
                this.appendSql(value, context, false) +
                ')'
            )
        }
    }
    override stringConcatDistinct(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return 'listagg(distinct ' + this.appendSql(value, context, false) + ", ',') within group (order by " + this.appendSql(value, context, false) + ')'
        } else if (separator === '') {
            return 'listagg(distinct ' + this.appendSql(value, context, false) + ') within group (order by ' + this.appendSql(value, context, false) + ')'
        } else {
            return (
                'listagg(distinct ' +
                this.appendSql(value, context, false) +
                ', ' +
                this.appendValue(separator, context, registeredDataType('string'), false) +
                ') within group (order by ' +
                this.appendSql(value, context, false) +
                ')'
            )
        }
    }
    protected override jsonArrayAggregateFunction(): string {
        return 'json_arrayagg'
    }
    protected override jsonArrayFunction(): string {
        return 'json_array'
    }
    protected override jsonObjectFunction(_distinct: boolean): string {
        return 'json_object'
    }
    protected override jsonObjectKeyValueSeparator(): string {
        return ' value '
    }
    protected override appendAggregateArrayValue(value: AnyValueSource, _distinct: boolean, context: SqlBuildContext): string {
        if (isUuidValueSource(asNodeValueSource(value)) && this.uuidUsesRawFunctions()) {
            return this.rawToUuidFunction() + '(' + this.appendSql(nodeOf(value), context, false) + ')'
        }
        return this.appendSql(nodeOf(value), context, false)
    }
    protected override appendAggregateArrayOfValuesOnNull(value: AnyValueSource): string {
        // json_arrayagg and json_array leave a null out (absent on null by default), and a required text is null when it
        // is empty, as a required array of an inline query without rows is: only those need their null kept
        const node = asNodeValueSource(value)[impl]
        if (!isRequiredOptionality(node.optionalType)) {
            return ''
        }
        const typeClass = classOf(value)
        return isStringClass(typeClass) || isAggregatedArrayClass(typeClass) || this.isValueWhenNullOfNullText(node) ? ' null on null' : ''
    }
    protected override aggregateArrayWrappedValue(value: AnyValueSource, sql: string): string {
        if (isUuidValueSource(asNodeValueSource(value)) && this.uuidUsesRawFunctions()) {
            return this.rawToUuidFunction() + '(' + sql + ')'
        }
        return sql
    }
}

/**
 * The instant of a localDateTime, a localTime or an instant of a database outside UTC, as a timestamp with time zone the database
 * completes with the zone of its session (the zone of the database): `cast(<sql> as timestamp with time zone)`; a
 * localTime on the day of the dateToConvertTimesBetweenZones, replacing the day it is stored with (Oracle has no type of a
 * time alone): `cast(timestamp '1972-01-01 00:00:00' + (<sql> - trunc(<sql>)) as timestamp with time zone)`, or the
 * current date of the session for `'today'`. A wall clock the zone skips gives ORA-01878. Undefined for any other type.
 */
export function oracleZonedValueSql(sql: string, typeClass: DataTypeClass, dateToConvertTimesBetweenZones: string | undefined): string | undefined {
    if (isPlainTemporalClass(typeClass)) {
        // A Temporal value without zone is a wall clock: nothing completes it
        return undefined
    }
    const fields = temporalFieldsOf(typeClass)
    if (fields === 'timestamp') {
        return 'cast(' + sql + ' as timestamp with time zone)'
    }
    if (fields === 'time') {
        const day =
            dateToConvertTimesBetweenZones === 'today'
                ? 'cast(trunc(localtimestamp) as timestamp)'
                : "timestamp '" + (dateToConvertTimesBetweenZones ?? '1972-01-01') + " 00:00:00'"
        return 'cast(' + day + ' + (' + sql + ' - trunc(' + sql + ')) as timestamp with time zone)'
    }
    return undefined
}

/** The seconds since midnight of a time of its parts, with their fraction */
function oracleSecondsOfTheDay(hour: string, minute: string, second: string, nanoseconds: string): string {
    return hour + ' * 3600 + ' + minute + ' * 60 + ' + second + (nanoseconds === '0' ? '' : ' + ' + nanoseconds + ' / 1000000000')
}

/** Whether a value source is a difference of two dates or times (until, since), which Oracle writes as text */
function isDifference(valueSource: SqlPart): boolean {
    if (!(valueSource instanceof ValueSourceNode)) {
        return false
    }
    const operation = valueSource.operationName()
    return operation === 'until' || operation === 'since' || operation === 'zonedUntil' || operation === 'zonedSince'
}

/** An offset of nanoseconds as Oracle writes it: its sign, its hours and its minutes (`+05:30`) */
function oracleOffsetText(nanoseconds: bigint): string {
    const minutes = (nanoseconds < 0n ? -nanoseconds : nanoseconds) / 60000000000n
    return (nanoseconds < 0n ? '-' : '+') + String(minutes / 60n).padStart(2, '0') + ':' + String(minutes % 60n).padStart(2, '0')
}
