import type { SelectColumnSql, SqlBuildContext } from '../SqlBuildContext.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { AnyTableOrView } from '../../tables/TableOrViewLike.js'
import { AbstractMySqlMariaDBSqlBuilder } from './AbstractMySqlMariaDBSqlBuilder.js'
import type { InsertData, PlainSelectData, SelectData, WithQueryData } from '../SqlBuilder.js'
import { withDataOf, isWithValuesData } from '../queryData.js'
import { getQueryColumn } from '../../tables/queryColumns.js'
import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import type { DBColumn } from '../../tables/Column.js'
import { isMySqlReservedWord } from './mySqlReservedWords.js'
import { sqlFamilyOf, isUuidValueSource } from '../../typeSystem/sqlFamilyQuestions.js'
import type { AnyValueSource } from '../../typeSystem/valueSource.js'
import { asDBColumnValueSource } from '../../nodes/column.js'
import { asNodeValueSource, nodeOf, ValueSourceNode } from '../../nodes/ValueSourceNode.js'
import { tableOrViewImplOf } from '../../tables/TableOrViewImpl.js'
import { aggregatesOrSelects, registerRequiredColumnOf, type SqlPart } from '../../nodes/queryPart.js'
import { isValueSource } from '../../nodes/valueSourceRoot.js'
import { isLocalTimeClass, isPlainTimeClass } from '../../typeSystem/familyQuestions.js'
import { isColumn } from '../../nodes/nodeQuestions.js'
import type { database } from '../../vocabulary/marks.js'
import type { ConnectionConfiguration } from '../../queryRunners/QueryRunner.js'

/** What the connection of MySQL gives its SQL builder */
interface MySqlSqlBuilderConfiguration extends ConnectionConfiguration {
    readonly uuidStrategy?: 'string' | 'string as sent' | 'binary'
}

export class MySqlSqlBuilder extends AbstractMySqlMariaDBSqlBuilder<MySqlSqlBuilderConfiguration> {
    declare [database]: 'mySql'
    /**
     * The withs that refer to the outer query written by the selects around the one being written, when one of them is
     * recursive: the selects inside don't write them again (README.md, "`with`")
     */
    private withsWrittenAbove: AnyTableOrView[] | undefined
    /** The construction that wrote a `stringConcat` whose select hasn't written its hint yet (selectHint) */
    private stringConcatWrittenIn: SqlBuildContext | undefined

    constructor() {
        super()
        this.withsWrittenAbove = undefined
        this.stringConcatWrittenIn = undefined
    }
    override stringConcat(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        const result = super.stringConcat(context, separator, value)
        this.stringConcatWrittenIn = context
        return result
    }
    override stringConcatDistinct(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        const result = super.stringConcatDistinct(context, separator, value)
        this.stringConcatWrittenIn = context
        return result
    }
    /**
     * `group_concat` cuts its text at `group_concat_max_len`, 1024 bytes by default, with only a warning: the hint raises
     * it in this statement, from MySQL 8.0 (in any select of it). The database reads only the first comment after the
     * keyword, so a select with a customization there, which may be a hint of the user, is left as it is
     */
    protected override selectHint(query: PlainSelectData, context: SqlBuildContext): string | undefined {
        if (
            this.stringConcatWrittenIn !== context ||
            this.connectionConfiguration.compatibilityVersion < 8_000_000 ||
            query.customization?.afterSelectKeyword
        ) {
            return undefined
        }
        this.stringConcatWrittenIn = undefined
        return '/*+ SET_VAR(group_concat_max_len=4294967295) */'
    }
    // MySQL 8.0.17 added DOUBLE (and FLOAT / REAL) as cast targets.
    protected override supportCastAsDouble(): boolean {
        return this.connectionConfiguration.compatibilityVersion >= 8_000_017
    }
    // `true` alone in a group by or an order by is the first column before 8.0 (measured on 5.7.44; not on 8.0.46 nor 9)
    protected override booleanLiteralIsAPosition(): boolean {
        return this.connectionConfiguration.compatibilityVersion < 8_000_000
    }
    override inList(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.losesTheTimesOfAnIn(value, typeClass)) {
            return this.timesOfAnIn(context, valueSource, value, typeClass, ' = ', ' or ') ?? this.falseValueForCondition()
        }
        return super.inList(context, valueSource, value, typeClass)
    }
    override notInList(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.losesTheTimesOfAnIn(value, typeClass)) {
            return this.timesOfAnIn(context, valueSource, value, typeClass, ' <> ', ' and ') ?? this.trueValueForCondition()
        }
        return super.notInList(context, valueSource, value, typeClass)
    }
    /** MySQL 8.0 doesn't find a time in a list of a prepared statement, nor a value in a list with a select */
    private losesTheTimesOfAnIn(value: unknown, typeClass: DataTypeClass): boolean {
        if (!Array.isArray(value) || value.length < 2 || !(isLocalTimeClass(typeClass) || isPlainTimeClass(typeClass))) {
            return false
        }
        const compatibilityVersion = this.connectionConfiguration.compatibilityVersion
        return compatibilityVersion >= 8_000_000 && compatibilityVersion < 9_000_000
    }
    /** The list of an `in` compared element by element; undefined when it is empty */
    private timesOfAnIn(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        typeClass: DataTypeClass,
        comparison: string,
        operator: string,
    ): string | undefined {
        const elements = this.operandOfIn(value, typeClass)
        if (!Array.isArray(elements) || elements.length <= 0) {
            return undefined
        }
        let result = ''
        for (let i = 0, length = elements.length; i < length; i++) {
            result +=
                (i > 0 ? operator : '') +
                this.appendSqlParenthesis(valueSource, context, false) +
                comparison +
                this.appendValueOperandParenthesis(elements[i], context, typeClass)
        }
        return '(' + result + ')'
    }
    // MySQL 5.7 rejects a where without a from
    protected override fromNoTableBeforeWhere(): string {
        return this.connectionConfiguration.compatibilityVersion < 8_000_000 ? ' from dual' : ''
    }
    protected getUuidStrategy(): 'string' | 'binary' {
        // 'string as sent' stores a uuid as 'string' does; only the connection reads it otherwise
        const strategy = this.connectionConfiguration.uuidStrategy
        return strategy === 'string as sent' ? 'string' : strategy || 'binary'
    }
    override isReservedKeyword(word: string): boolean {
        return isMySqlReservedWord(word)
    }
    protected override withValuesRowConstructorKeyword(): string {
        // A table value constructor needs `row(...)`: a bare `values (a, b)` is a parse error
        return 'row'
    }
    protected override buildInsertReturning(_query: InsertData, context: SqlBuildContext): string {
        this.setContainsInsertReturningClause(context, false)
        return ''
    }
    protected override appendRawColumnNameForValuesForInsert(column: DBColumn, context: SqlBuildContext): string {
        // MySQL 8.0.19 adds a row alias to insert … on duplicate key update (`as _new_`), and 8.0.20 deprecates values(col)
        if (this.connectionConfiguration.compatibilityVersion >= 8_000_019) {
            const nodeColumn = asDBColumnValueSource(column)
            return this.escape(this.updateNewAlias(), true) + '.' + this.escapedColumnName(nodeColumn)
        }
        return super.appendRawColumnNameForValuesForInsert(column, context)
    }
    protected override buildInsertOnConflictBeforeReturning(query: InsertData, context: SqlBuildContext): string {
        if (this.connectionConfiguration.compatibilityVersion < 8_000_019) {
            return super.buildInsertOnConflictBeforeReturning(query, context)
        }

        if (query.from && !query.valuesForInsert) {
            // MySQL accepts the row alias only after `values (...)`, never after a select (a parse error): no alias, as on
            // MariaDB. When the set reads the row proposed, buildInsertSelectSource makes the select a derived table `_new_`
            return super.buildInsertOnConflictBeforeReturning(query, context)
        }

        // With the row alias in scope, the target and `_new_` are both visible in the set, so an unqualified column is
        // ambiguous (ER_NON_UNIQ_ERROR, 1052): the columns of the target are qualified with its name (forceAliasFor)
        const oldForceAliasFor = context.forceAliasFor
        const oldForceAliasAs = context.forceAliasAs
        context.forceAliasFor = query.table
        context.forceAliasAs = tableOrViewImplOf(query.table).name
        const result = super.buildInsertOnConflictBeforeReturning(query, context)
        context.forceAliasFor = oldForceAliasFor
        context.forceAliasAs = oldForceAliasAs

        if (!result) {
            return result
        }
        if (query.from) {
            return result // `_new_` is the derived table of buildInsertSelectSource
        }
        // The row alias must sit between the VALUES clause and ON DUPLICATE KEY UPDATE
        return ' as ' + this.escape(this.updateNewAlias(), true) + result
    }
    protected override buildInsertSelectSource(
        query: InsertData,
        from: SelectData,
        columns: string,
        context: SqlBuildContext,
        columnsForInsert: { [name: string]: DBColumn | undefined },
    ): string {
        const select = super.buildInsertSelectSource(query, from, columns, context, columnsForInsert)
        if (this.connectionConfiguration.compatibilityVersion < 8_000_019 || !query.valuesForInsert) {
            return select
        }
        return 'select * from (' + select + ') as ' + this.escape(this.updateNewAlias(), true) + ' (' + columns + ')'
    }
    protected override appendParam(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (sqlFamilyOf(typeClass) === 'uuid' && this.getUuidStrategy() === 'binary') {
            return 'uuid_to_bin(' + super.appendParam(value, context, typeClass, forceTypeCast) + ')'
        }
        return super.appendParam(value, context, typeClass, forceTypeCast)
    }
    protected override appendColumnValue(value: AnyValueSource, context: SqlBuildContext, isOutermostQuery: boolean): string {
        if (isOutermostQuery && this.getUuidStrategy() === 'binary') {
            if (isUuidValueSource(asNodeValueSource(value))) {
                return 'bin_to_uuid(' + this.appendSql(nodeOf(value), context, false) + ')'
            }
        }
        return super.appendColumnValue(value, context, isOutermostQuery)
    }
    override asString(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.getUuidStrategy() === 'string') {
            return this.appendSql(valueSource, context, false)
        }
        return 'bin_to_uuid(' + this.appendSql(valueSource, context, false) + ')'
    }
    // MySQL 5.7 reads it as an aggregate of that select when it is the column of a select of an in
    protected override supportAggregateOfTheOuterSelectInASelect(): boolean {
        return this.connectionConfiguration.compatibilityVersion >= 8_000_000
    }
    // regexp_replace came with MySQL 8.0
    protected override supportReplaceAllEmptyFind(): boolean {
        return this.connectionConfiguration.compatibilityVersion >= 8_000_000
    }
    protected override regexpReplacementFirstGroup(): string {
        return '$1'
    }
    /** See README.md, "`replaceAll` with an empty text to look for": a parameter without a value has the character set binary */
    protected override appendRegexpTextToEscape(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        const sql = this.appendValue(value, context, typeClass, forceTypeCast)
        if (value instanceof ValueSourceNode && value.isConstValue() && !this.isValue(value.getConstValue())) {
            return "concat('', " + sql + ')'
        }
        return sql
    }
    protected override escapeRegexpReplacementText(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        // MySQL's regexp_replace (ICU) takes both `$` and `\` as metacharacters of the replacement: both are escaped
        if (typeof value === 'string') {
            return this.appendValue(value.replace(/[\\$]/g, '\\$&'), context, typeClass, forceTypeCast)
        }
        // The backslash first, so the backslash added for `$` is not doubled again
        return 'replace(' + super.escapeRegexpReplacementText(value, context, typeClass, forceTypeCast) + ", '$', '" + this.literalBackslash() + "$')"
    }
    protected override appendAggregateArrayValue(value: AnyValueSource, distinct: boolean, context: SqlBuildContext): string {
        if (isUuidValueSource(asNodeValueSource(value)) && this.getUuidStrategy() === 'binary') {
            return 'bin_to_uuid(' + super.appendAggregateArrayValue(value, distinct, context) + ')'
        }
        return super.appendAggregateArrayValue(value, distinct, context)
    }
    protected override aggregateArrayWrappedValue(value: AnyValueSource, sql: string): string {
        if (isUuidValueSource(asNodeValueSource(value)) && this.getUuidStrategy() === 'binary') {
            return 'bin_to_uuid(' + sql + ')'
        }
        return sql
    }

    // MySQL evaluates once a recursive with that refers to a query two levels up, for the first row of that query
    override writesRecursiveWithsNearTheQueryTheyReferTo(): boolean {
        return this.connectionConfiguration.compatibilityVersion >= 8_000_000
    }
    protected override buildWith(withData: WithQueryData, context: SqlBuildContext): string {
        if (this.connectionConfiguration.compatibilityVersion < 8_000_000) {
            // Before 8.0 MySQL has no with: each one is written inline where it is used
            return ''
        }
        const withs = withData.withs
        for (let i = 0, length = withs.length; i < length; i++) {
            if (tableOrViewImplOf(withs[i]!).hasExternalDependencies) {
                return this.buildWithThatRefersToTheOuterQuery(withData, context)
            }
        }
        return super.buildWith(withData, context)
    }
    /**
     * A with that refers to the outer query is written by a select whose outer tables are all the ones it refers to,
     * and only once: the highest one, when it is recursive (a select that holds it carries it in its withs)
     */
    private buildWithThatRefersToTheOuterQuery(withData: WithQueryData, context: SqlBuildContext): string {
        const writtenAbove = this.withsWrittenAbove
        const outerTablesOrViews = withData.outerTablesOrViews
        const allWiths = withData.withs
        const withs: AnyTableOrView[] = []
        let written: AnyTableOrView[] | undefined = undefined
        let recursive = false
        for (let i = 0, length = allWiths.length; i < length; i++) {
            const withView = allWiths[i]!
            const withViewImpl = tableOrViewImplOf(withView)
            if (withViewImpl.hasExternalDependencies) {
                if ((writtenAbove && writtenAbove.includes(withView)) || !refersOnlyTo(withViewImpl.outerTablesOrViewsOfItsSelect(), outerTablesOrViews)) {
                    continue
                }
                recursive = recursive || withViewImpl.isRecursiveWithOfTheOuterQuery()
                written ??= []
                written.push(withView)
            }
            withs.push(withView)
        }
        const writesTheOnesOfTheOuterQuery = context.withGenerated && context.generateExternalWith
        const result = super.buildWith({ withs }, context)
        if (recursive && written && writesTheOnesOfTheOuterQuery) {
            this.withsWrittenAbove = writtenAbove ? writtenAbove.concat(written) : written
        }
        return result
    }
    override buildInlineSelect(query: SelectData, context: SqlBuildContext): string {
        const outerTablesOrViews = query.outerTablesOrViews
        if (!outerTablesOrViews || outerTablesOrViews.length <= 0) {
            return super.buildInlineSelect(query, context)
        }
        const writtenAbove = this.withsWrittenAbove
        try {
            return super.buildInlineSelect(query, context)
        } finally {
            this.withsWrittenAbove = writtenAbove
        }
    }
    /** A recursive with that refers to the outer query goes before the wrapper of an aggregated array, not inside it */
    protected override appendAggregateArrayWrapperBegin(query: SelectData, context: SqlBuildContext, aggregateId: number): string {
        const withs = query.withs
        for (let i = 0, length = withs.length; i < length; i++) {
            if (tableOrViewImplOf(withs[i]!).isRecursiveWithOfTheOuterQuery()) {
                const withSql = this.buildWith(query, context)
                return withSql + super.appendAggregateArrayWrapperBegin(query, context, aggregateId)
            }
        }
        return super.appendAggregateArrayWrapperBegin(query, context, aggregateId)
    }
    protected override appendTableOrViewNameForFrom(table: AnyTableOrView, context: SqlBuildContext): string {
        if (this.connectionConfiguration.compatibilityVersion < 8_000_000) {
            const withData = withDataOf(table)
            if (withData) {
                if (!isWithValuesData(withData)) {
                    if (withData.recursive) {
                        throw new TsSqlProcessingError({ reason: 'UNSUPPORTED_QUERY' }, 'Recursive queries are not supported in MySql compatibility mode')
                    }
                    return '(' + this.buildSelect(withData.selectData, context) + ')'
                } else {
                    throw new TsSqlProcessingError({ reason: 'UNSUPPORTED_QUERY' }, 'Values are not supported in MySql compatibility mode')
                }
            }
        }
        return super.appendTableOrViewNameForFrom(table, context)
    }
    protected override appendTableOrViewNoAliasForFrom(table: AnyTableOrView, context: SqlBuildContext): string {
        if (this.connectionConfiguration.compatibilityVersion < 8_000_000) {
            // The with name must be used as alias
            if (withDataOf(table)) {
                return this.tableOrViewName(tableOrViewImplOf(table), context)
            }
        }

        return super.appendTableOrViewNoAliasForFrom(table, context)
    }
    protected override needsSelectOrderByWrap(query: SelectData, context: SqlBuildContext): boolean {
        // A column of the select the query is grouped by, used inside an expression of the order by (the emulation of
        // nulls, an insensitive order), when MySQL doesn't take what is written there as the grouped one (1055,
        // ER_WRONG_FIELD_WITH_GROUP): grouped by its position (its SQL carries parameters, or it has a select), or a
        // grouped expression that reads a column not grouped as it is. Written as its alias, MySQL takes a column of the
        // from with the same name before it. Over a query that wraps the select, the alias is the only column with that
        // name (see ALIASES.md)
        if (super.needsSelectOrderByWrap(query, context)) {
            return true
        }
        if (query.type !== 'plain') {
            return false
        }
        const orderBy = query.orderBy
        const selectColumnsSql = context.selectColumnsSql
        if (!orderBy || !selectColumnsSql || query.groupBy.length <= 0) {
            return false
        }
        const customization = query.customization
        if (customization && (customization.beforeOrderByItems || customization.afterOrderByItems)) {
            // A raw fragment can refer to the columns of the tables, which aren't visible over the wrapping query
            return false
        }
        let result = false
        for (let i = 0, length = orderBy.length; i < length; i++) {
            const entry = orderBy[i]!
            const expression = entry.expression
            let column: AnyValueSource | undefined
            if (typeof expression === 'string') {
                column = getQueryColumn(query.columns, expression)
            } else if (isValueSource(expression) && selectColumnsSql.has(expression)) {
                column = expression
            } else {
                // An expression can refer to the columns of the tables, which aren't visible over the wrapping query
                return false
            }
            if (!column || result || !this.isOrderByColumnInExpression(entry, query)) {
                continue
            }
            if (!query.groupBy.includes(column)) {
                continue
            }
            result = this.isGroupedByItsPosition(column, selectColumnsSql) || this.readsAColumnNotGroupedAsItIs(column, query)
        }
        return result
    }
    /** A column of the select with a select is grouped by its position, also by its name: its SQL again isn't the same for MySQL (1055) */
    protected override appendGroupBySelectColumn(
        entry: AnyValueSource,
        selectColumn: SelectColumnSql,
        context: SqlBuildContext,
        isOutermostQuery: boolean,
    ): string {
        if (selectColumn.paramsStart === selectColumn.paramsEnd && !isColumn(entry) && this.hasASelect(entry)) {
            return this.appendGroupByPosition(selectColumn)
        }
        return super.appendGroupBySelectColumn(entry, selectColumn, context, isOutermostQuery)
    }
    private isGroupedByItsPosition(column: AnyValueSource, selectColumnsSql: Map<AnyValueSource, SelectColumnSql>): boolean {
        const selectColumn = selectColumnsSql.get(column)
        return selectColumn !== undefined && (selectColumn.paramsStart !== selectColumn.paramsEnd || (!isColumn(column) && this.hasASelect(column)))
    }
    private hasASelect(value: AnyValueSource): boolean {
        return nodeOf(value).contains(this, aggregatesOrSelects)
    }
    /** The value reads, outside its aggregates, a column of the tables of the select that isn't a term of the group by as it is */
    private readsAColumnNotGroupedAsItIs(value: AnyValueSource, query: PlainSelectData): boolean {
        if (isColumn(value)) {
            return false
        }
        const tablesOrViews = new Set<AnyTableOrView>(query.tablesOrViews)
        const joins = query.joins
        for (let i = 0, length = joins.length; i < length; i++) {
            tablesOrViews.add(joins[i]!.tableOrView)
        }
        const columns = new Set<DBColumn>()
        registerRequiredColumnOf(value, this, columns, tablesOrViews, 'outsideAggregates')
        const groupBy = query.groupBy
        for (const column of columns) {
            if (!groupBy.includes(column)) {
                return true
            }
        }
        return false
    }
    protected override setSafeTableOrView(context: SqlBuildContext, tableOrView: AnyTableOrView | undefined): void {
        if (this.connectionConfiguration.compatibilityVersion < 8_000_000) {
            // The inline query alias (from the with) always requires explicit name
            if (withDataOf(tableOrView)) {
                super.setSafeTableOrView(context, undefined)
                return
            }
        }
        super.setSafeTableOrView(context, tableOrView)
    }
    /**
     * From MySQL 8.0.19 a text with an offset is converted from it to the zone of the session, the zone of the database
     * (UTC), so the cast of the text gives the wall clock in UTC of its instant; before it, the offset is ignored and the
     * instant is computed (see AbstractMySqlMariaDBSqlBuilder)
     */
    protected override zonedTextUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.connectionConfiguration.compatibilityVersion >= 8_000_019) {
            return 'cast(' + this.mySqlZonedTextDateTime(context, valueSource) + ' as datetime(6))'
        }
        return super.zonedTextUtc(context, valueSource)
    }
}

/** Whether the tables a with refers to are all among outerTablesOrViews */
function refersOnlyTo(tablesOrViews: readonly AnyTableOrView[] | undefined, outerTablesOrViews: readonly AnyTableOrView[] | undefined): boolean {
    if (!tablesOrViews || !outerTablesOrViews) {
        return false
    }
    for (let i = 0, length = tablesOrViews.length; i < length; i++) {
        if (!outerTablesOrViews.includes(tablesOrViews[i]!)) {
            return false
        }
    }
    return true
}
