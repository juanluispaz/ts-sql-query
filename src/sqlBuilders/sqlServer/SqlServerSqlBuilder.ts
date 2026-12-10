import { isRequiredOptionality } from '../../typeSystem/valueSource.js'
import { durationFieldsOf } from '../../nodes/durationOfFields.js'
import type { PlainTemporalConstantFields } from '../../typeSystem/temporalOptions/plainTemporalFields.js'
import type { SelectColumnSql, SqlBuildContext } from '../SqlBuildContext.js'
import { sqlServerOperationsThatNeedParenthesis } from './sqlServerOperationsThatNeedParenthesis.js'
import type { SelectData, JoinData, InsertData, DeleteData, UpdateData, FlatQueryColumns, QueryColumns, WithValuesData, OrderByEntry } from '../SqlBuilder.js'
import { flattenQueryColumns, getQueryColumn } from '../../tables/queryColumns.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import { CustomBooleanTypeAdapter } from '../../typeAdapters/TypeAdapter.js'
import { AbstractSqlBuilder } from '../AbstractSqlBuilder.js'
import { endOfQuotedNamePart } from '../AbstractSqlBuilderCore.js'
import { ZonedTextInstantOperand, zonedTextInstantValue, type PlainTemporalDifferenceSql } from '../temporalSql.js'
import { type DBColumn, getColumnOfObject } from '../../tables/Column.js'
import { columnPathsOf } from '../../tables/columnPaths.js'
import type { AnyTableOrView, TableLike } from '../../tables/TableOrViewLike.js'
import type { NSource } from '../../vocabulary/sourceName.js'
import { isSqlServerReservedWord } from './sqlServerReservedWords.js'
import {
    isJsonDocumentSql,
    sqlDataTypeDescribes,
    sqlFamilyOf,
    temporalFieldsOf,
    isBooleanValueSource,
    isLocalDateTimeValueSource,
    isUuidValueSource,
} from '../../typeSystem/sqlFamilyQuestions.js'
import type { AnyValueSource, AggregatedArrayColumnsObject } from '../../typeSystem/valueSource.js'
import { isUuidText } from '../uuidTextSql.js'
import { isColumn, isCondition } from '../../nodes/nodeQuestions.js'
import { asDBColumnValueSource, ColumnNode } from '../../nodes/column.js'
import { asNodeValueSource, ValueSourceNode, nodeOf } from '../../nodes/ValueSourceNode.js'
import { isValueSource } from '../../nodes/valueSourceRoot.js'
import { classOf, sqlDataTypeOf, sqlDataTypeOfPart, typeAdapterOfValueSource } from '../../nodes/adaptedTypeClass.js'
import { isZeroDuration } from '../../values/temporal/durationValues.js'
import { registeredDataType } from '../../typeSystem/dataTypeRegistry.js'
import { isUuidTextClass, isZonedDateTimeClass } from '../../typeSystem/familyQuestions.js'
import { arithmeticOperandClassOf } from '../../typeSystem/dataTypeClasses.js'
import { tableOrViewImplOf } from '../../tables/TableOrViewImpl.js'
import { impl } from '../../nodes/impl.js'
import { SqlPart } from '../../nodes/queryPart.js'
import {
    type GroupByTermsInApply,
    appendOuterApplies,
    columnOfTheTermInApply,
    groupByTermsInApplyOf,
    isBooleanPart,
    termsInApplySeenFrom,
} from '../groupByTermsInApply.js'
import type { database } from '../../vocabulary/marks.js'
import { propertyOf } from '../../objects/plainObjects.js'

// A run of the characters of a name without quotes, with the dots between the parts of a name: `$`, the `#` of a
// temporary table (`#tmp`, `##global`) and the `@` of a variable (`@table`)
const unquotedNameRun = /[\p{L}\p{M}\p{N}_$#@.]+/uy
const collationName = /^[\p{L}\p{N}_$#]+$/u

export class SqlServerSqlBuilder extends AbstractSqlBuilder {
    declare [database]: 'sqlServer'
    /** The terms of the group by of the select being written that go in an outer apply (README.md, "A select in the group by") */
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
        // "Cannot use an aggregate or a subquery in an expression used for the group by list"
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
        const result = super.buildFromJoins(tables, joins, requiredTablesOrViews, context) + appendOuterApplies(terms, this, context, '', ' as ')
        this.groupByTermsInApply = terms
        return result
    }
    protected override parenthesisedOperations() {
        return sqlServerOperationsThatNeedParenthesis
    }
    protected override appendGroupBySelectColumn(
        _entry: AnyValueSource,
        selectColumn: SelectColumnSql,
        _context: SqlBuildContext,
        _isOutermostQuery: boolean,
    ): string {
        // No alias nor position in a group by: the same SQL, with the same named parameters
        return selectColumn.sql
    }
    protected override appendRawColumnName(column: DBColumn, context: SqlBuildContext): string {
        const nodeColumn = asDBColumnValueSource(column)
        const tableOrView = nodeColumn[impl].tableOrView
        if (tableOrViewImplOf(tableOrView).oldValues) {
            return 'deleted.' + this.escapedColumnName(nodeColumn)
        }
        return super.appendRawColumnName(column, context)
    }
    protected override identifierOpenQuote(): string {
        return '['
    }
    protected override identifierCloseQuote(): string {
        return ']'
    }
    // With QUOTED_IDENTIFIER on (the default) `"` quotes a name too
    protected override endOfQuotedNamePartOfDialect(identifier: string, i: number, alternativeQuotes: boolean): number {
        const end = super.endOfQuotedNamePartOfDialect(identifier, i, alternativeQuotes)
        if (end >= 0 || !alternativeQuotes) {
            return end
        }
        return endOfQuotedNamePart(identifier, i, '"', '"')
    }
    override isReservedKeyword(word: string): boolean {
        return isSqlServerReservedWord(word)
    }
    protected override unquotedNameRunPattern(): RegExp {
        return unquotedNameRun
    }
    protected override unquotedCollationName(): RegExp {
        return collationName
    }
    override nextSequenceValue(_context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass) {
        return 'next value for ' + this.escape(sequenceName, false)
    }
    override currentSequenceValue(_context: SqlBuildContext, sequenceName: string, typeClass: DataTypeClass): string {
        // SQL Server has no `currval`: the catalog gives the current value as a `sql_variant`, which SQL Server doesn't
        // convert implicitly ("Implicit conversion from data type sql_variant to int is not allowed"): it is cast to the
        // data type the sequence was declared with
        return "cast((select current_value from sys.sequences where name = '" + sequenceName + "') as " + this.sqlServerSequenceValueType(typeClass) + ')'
    }
    private sqlServerSequenceValueType(typeClass: DataTypeClass): string {
        // The data type of its values, by its SQL data type: an integer of up to 4 bytes is an int, a floating point
        // number a float. A SQL Server sequence is always integer-typed, so every other declaration reads a bigint: the
        // only width that cannot overflow the value
        const sqlDataType = typeClass.sqlDataType
        if (sqlDataType?.family === 'exact numeric' && sqlDataType.scale === 0 && sqlDataType.bytes !== undefined && sqlDataType.bytes <= 4) {
            return 'int'
        }
        if (sqlDataType?.family === 'approximate numeric') {
            return 'float'
        }
        return 'bigint'
    }
    protected override trueValue(): string {
        return 'convert(bit, 1)'
    }
    protected override falseValue(): string {
        return 'convert(bit, 0)'
    }
    protected override trueValueForCondition(): string {
        return '(1=1)'
    }
    protected override falseValueForCondition(): string {
        return '(0=1)'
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
                return 'cast(case when ' + super.appendConditionSql(condition, context, forceTypeCast) + ' then 1 else 0 end as bit)'
            } else {
                return (
                    'cast(case when ' +
                    super.appendConditionSql(condition, context, forceTypeCast) +
                    ' then 1 when not ' +
                    super.appendConditionSqlParenthesis(condition, context, forceTypeCast) +
                    ' then 0 else null end as bit)'
                )
            }
        }
        return super.appendSql(value, context, forceTypeCast)
    }
    /** A condition that isn't a column is written as a value with a `case` */
    private conditionWrittenAsACase(value: SqlPart): ValueSourceNode | undefined {
        if (value instanceof ValueSourceNode && !(value instanceof ColumnNode) && isCondition(value.valueSource)) {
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
        // The select list writes a boolean as a value (1 / 0), and the having must refer to that same expression
        // (the grouped one): it is compared with 1 to make it a condition, like appendConditionSql does with a
        // boolean value. Only a reference to a column gets here: appendConditionSql handles the other ones
        return '(' + this.appendSelectColumnReference(column, context) + ' = 1)'
    }
    protected override appendConditionSql(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (this.groupByTermsInApply !== undefined) {
            const column = columnOfTheTermInApply(this.groupByTermsInApply, value)
            if (column !== undefined) {
                // A fragment writes each of its values as a condition: only a boolean is one, a bit in the outer apply
                return isBooleanPart(value) ? '(' + column + ' = 1)' : column
            }
        }
        if (value instanceof ValueSourceNode && !(value instanceof ColumnNode)) {
            const nodeValueSource = value.valueSource
            if (isBooleanValueSource(nodeValueSource) && !isCondition(nodeValueSource) && !value.writesAComparisonAsCondition(this)) {
                // A bit used as a condition gets its `= 1` once here, over its value form (`appendSql`): the condition
                // form of a const or a param is already `(@0 = 1)`, and `((@0 = 1) = 1)` is rejected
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
    private isUuid(value: unknown): boolean {
        if (value instanceof ValueSourceNode) {
            const nodeValue = value.valueSource
            if (isUuidValueSource(nodeValue) || isUuidTextClass(classOf(nodeValue))) {
                return true
            }
        }
        return false
    }
    protected override uuidTextKeepsTheUuidType(): boolean {
        return true
    }
    override appendUuidTextAsText(sql: string): string {
        return this.uuidAsText(sql)
    }
    /**
     * The text of a uniqueidentifier that leaves the database as text (projected, concatenated, cut...) or is compared
     * as a text. SQL Server writes it in upper case: it is lowered, as the other databases give it, unless
     * `useUpperCaseUuid`. Where the case can't matter (the length, `lower`, `upper`, a comparison with an insensitive
     * collation) `appendSqlMaybeUuid` converts it without `lower`.
     */
    private uuidAsText(sql: string): string {
        if (this.connectionConfiguration.useUpperCaseUuid) {
            return 'convert(nvarchar(36), ' + sql + ')'
        }
        return 'lower(convert(nvarchar(36), ' + sql + '))'
    }
    override lowerCaseUuidTextReceived(): boolean {
        return !this.connectionConfiguration.useUpperCaseUuid
    }
    private appendSqlMaybeUuidText(value: SqlPart, context: SqlBuildContext): string {
        if (this.isUuid(value)) {
            return this.uuidAsText(this.appendSql(value, context, false))
        }
        return this.appendSql(value, context, false)
    }
    private appendSqlMaybeUuidTextParenthesis(value: SqlPart, context: SqlBuildContext): string {
        if (this.isUuid(value)) {
            return this.uuidAsText(this.appendSql(value, context, false))
        }
        return this.appendSqlParenthesis(value, context, false)
    }
    private appendValueMaybeUuidTextParenthesis(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        if (this.isUuid(value)) {
            return this.uuidAsText(this.appendValue(value, context, typeClass, false))
        }
        return this.appendValueParenthesis(value, context, typeClass, false)
    }
    private appendSqlMaybeUuid(value: SqlPart, context: SqlBuildContext): string {
        if (this.isUuid(value)) {
            return 'convert(nvarchar(36), ' + this.appendSql(value, context, false) + ')'
        } else {
            return this.appendSql(value, context, false)
        }
    }
    private appendSqlMaybeUuidParenthesis(value: SqlPart, context: SqlBuildContext): string {
        // SQL Server rejects `collate` on a `uniqueidentifier` ("Expression type uniqueidentifier is invalid for COLLATE
        // clause"): a uuid receiver is converted to nvarchar(36) first; `convert(...)` needs no parenthesis before it
        if (this.isUuid(value)) {
            return 'convert(nvarchar(36), ' + this.appendSql(value, context, false) + ')'
        }
        return this.appendSqlParenthesis(value, context, false)
    }
    private appendValueMaybeUuidParenthesis(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        // Same as `appendSqlMaybeUuidParenthesis`, but for a value operand that may be a raw
        // literal (routed through `appendValue`) rather than a `SqlPart`.
        if (this.isUuid(value)) {
            return 'convert(nvarchar(36), ' + this.appendValue(value, context, typeClass, false) + ')'
        }
        return this.appendValueParenthesis(value, context, typeClass, false)
    }
    protected override appendConditionParam(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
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
    override appendColumnName(column: DBColumn, context: SqlBuildContext): string {
        const nodeColumn = asDBColumnValueSource(column)
        const typeAdapter = typeAdapterOfValueSource(nodeColumn)
        if (isBooleanValueSource(nodeColumn)) {
            if (typeAdapter instanceof CustomBooleanTypeAdapter) {
                if (isRequiredOptionality(nodeColumn[impl].optionalType)) {
                    return (
                        'cast(case when ' +
                        this.appendRawColumnName(column, context) +
                        ' = ' +
                        this.appendLiteralValue(typeAdapter.trueValue, context) +
                        ' then 1 else 0 end as bit)'
                    )
                } else {
                    // A value that is neither its true nor its false value is false, as a where sees it; null stays null
                    return (
                        'cast(case when ' +
                        this.appendRawColumnName(column, context) +
                        ' = ' +
                        this.appendLiteralValue(typeAdapter.trueValue, context) +
                        ' then 1 when ' +
                        this.appendRawColumnName(column, context) +
                        ' <> ' +
                        this.appendLiteralValue(typeAdapter.trueValue, context) +
                        ' then 0 end as bit)'
                    )
                }
            }
        }

        return this.appendRawColumnName(column, context)
    }
    /** A boolean column is a bit: as a condition it is its comparison (`appendColumnNameForCondition`) */
    override columnWritesAComparisonAsCondition(column: DBColumn): boolean {
        return isBooleanValueSource(asDBColumnValueSource(column))
    }
    override appendColumnNameForCondition(column: DBColumn, context: SqlBuildContext): string {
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
    // No `inlineSelectAsValueForCondition` override: `appendConditionSql` adds the `= 1` of a boolean select once, and
    // another one here gives `((<select>) = 1) = 1`, which SQL Server rejects (error 102)
    protected override appendWithKeyword(_recursive: boolean): string {
        // SQL Server doesn't take the recursive keyword
        return 'with'
    }
    protected override buildWithValues(withValues: WithValuesData, context: SqlBuildContext) {
        let result = this.escape(withValues.name, false)
        result += ' as (select * from (values '

        const values = withValues.values
        let valuesSql = ''
        for (let i = 0, length = values.length; i < length; i++) {
            if (valuesSql) {
                valuesSql += ', '
            }
            const value = values[i]!
            let valueSql = ''
            const columnNames = columnPathsOf(withValues.tableOrView)
            for (let j = 0, length = columnNames.length; j < length; j++) {
                const columnName = columnNames[j]!
                const column = getColumnOfObject(withValues.tableOrView, columnName)
                if (!column) {
                    continue
                }
                if (valueSql) {
                    valueSql += ', '
                }
                valueSql += this.appendSetValue(columnName, i, column, propertyOf(value, columnName), context)
            }
            valuesSql += '(' + valueSql + ')'
        }
        result += valuesSql
        result += ') as '
        result += this.escape(withValues.name, false)

        let columns = ''
        const columnNames = columnPathsOf(withValues.tableOrView)
        for (let i = 0, length = columnNames.length; i < length; i++) {
            const columnName = columnNames[i]!
            const column = getColumnOfObject(withValues.tableOrView, columnName)
            if (!column) {
                continue
            }
            if (columns) {
                columns += ', '
            }
            const nodeColumn = asDBColumnValueSource(column)
            columns += this.appendColumnAlias(nodeColumn[impl].name, context)
        }
        result += '(' + columns + ')'
        result += ')'

        return result
    }
    protected override wrapCompoundArm(arm: string, context: SqlBuildContext): string {
        return 'select * from (' + arm + ') _t_' + context.generateUnique() + '_'
    }
    protected override buildSelectOrderBy(query: SelectData, context: SqlBuildContext): string {
        const result = super.buildSelectOrderBy(query, context)
        if (result || query.orderBy) {
            return result
        }

        const limit = query.limit
        const offset = query.offset
        if ((offset !== null && offset !== undefined) || (limit !== null && limit !== undefined)) {
            // Add fake order by to allow a limit and offset without order by
            const columns: FlatQueryColumns = {}
            flattenQueryColumns(query.columns, columns, '')

            let index = 0
            for (const property in columns) {
                index++
                const column = columns[property]
                if (isColumn(column)) {
                    if (asDBColumnValueSource(column)[impl].isPrimaryKey) {
                        return ' order by ' + index
                    }
                }
            }
            return ' order by 1'
        }
        return ''
    }
    protected override supportOrderByNullsFirstLast(): boolean {
        return false
    }
    protected override appendOrderByNullsTerm(entry: OrderByEntry, nullCheck: string, query: SelectData, context: SqlBuildContext): string {
        return 'iif(' + this.appendOrderByNullCheckOperand(entry, query, context) + nullCheck + ', 1, 0)'
    }
    protected override supportFetchWithoutOffset(): boolean {
        return false
    }
    protected override needsOffsetToOrderSubquery(): boolean {
        // An order by in a derived table, a subquery or a CTE is rejected without top, offset or for xml (error 1033)
        return true
    }
    protected override appendOrderByColumnExpression(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        // T-SQL does not resolve SELECT aliases inside scalar functions in
        // ORDER BY (only as bare references). When the entry is an alias
        // name, emit the underlying column expression instead.
        const expression = entry.expression
        if (typeof expression === 'string') {
            const column = getQueryColumn(query.columns, expression)
            if (!column) {
                return this.appendOrderByColumnAlias(entry, query, context)
            }
            return this.appendSql(nodeOf(column), context, false)
        }
        return this.appendOrderByColumnAlias(entry, query, context)
    }
    protected override distinctOrdersOnlyBySelectedExpressions(): boolean {
        // Error 145: ORDER BY items must appear in the select list if SELECT DISTINCT is specified
        return true
    }
    protected override supportOrderByColumnAliasInExpression(): boolean {
        // A name inside an order by expression is a column of the from, never an alias: `lower(<alias>)` is error 207
        return false
    }
    /**
     * The operand of the `iif(<operand> is null, …)` term of the nulls emulation: on a plain select the column of the
     * alias (a function in the order by can't refer to an alias of the select); over a wrapper (a compound, or
     * `needsSelectOrderByWrap`) the alias, the only name there
     */
    private appendOrderByNullCheckOperand(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        if (query.type === 'compound' || context.orderByOnWrapper) {
            return this.appendOrderByColumnAlias(entry, query, context)
        }
        const selectColumn = this.getOrderBySelectColumnWithParams(entry, query, context)
        if (selectColumn) {
            return this.appendOrderBySelectColumnWithParams(selectColumn, entry, query, context)
        }
        return this.appendOrderByColumnExpression(entry, query, context)
    }
    protected override needsCompoundNullsEmulationOrderByWrap(query: SelectData): boolean {
        // The `iif(<col> is null, …)` of the nulls emulation is rejected in the order by of a compound (Msg 104): the
        // compound goes over a wrapper
        if (query.type !== 'compound') {
            return false
        }
        const orderBy = query.orderBy
        if (!orderBy) {
            return false
        }
        for (let i = 0, length = orderBy.length; i < length; i++) {
            const entry = orderBy[i]!
            const order = entry.order
            if (
                order === 'asc nulls last' ||
                order === 'desc nulls first' ||
                order === 'asc nulls last insensitive' ||
                order === 'desc nulls first insensitive'
            ) {
                return true
            }
        }
        return false
    }
    protected override buildInsertOutput(query: InsertData, context: SqlBuildContext): string {
        const idColumn = query.idColumn
        if (idColumn) {
            this.setContainsInsertReturningClause(context, true)
            return ' output inserted.' + this.appendSql(nodeOf(idColumn), context, false)
        }

        const result = this.buildQueryOutput(query.columns, query.table, 'inserted', context)
        this.setContainsInsertReturningClause(context, !!result)
        return result
    }
    protected override buildInsertReturning(_query: InsertData, _context: SqlBuildContext): string {
        return ''
    }
    protected override usesUpdateOldValueInFrom(): boolean {
        return false
    }
    protected override buildUpdateOutput(query: UpdateData, context: SqlBuildContext): string {
        return this.buildQueryOutput(query.columns, query.table, 'inserted', context)
    }
    protected override buildUpdateReturning(_query: UpdateData, _context: SqlBuildContext): string {
        return ''
    }
    protected override buildDeleteUsing(query: DeleteData, context: SqlBuildContext): string {
        const result = this.buildFromJoins(query.using, query.joins, undefined, context)
        if (result) {
            return ' from ' + result
        }
        return ''
    }
    protected override buildDeleteOutput(query: DeleteData, context: SqlBuildContext): string {
        return this.buildQueryOutput(query.columns, query.table, 'deleted', context)
    }
    private buildQueryOutput(queryColumns: QueryColumns | undefined, table: TableLike<NSource>, alias: string, context: SqlBuildContext): string {
        if (!queryColumns) {
            return ''
        }
        const columns: FlatQueryColumns = {}
        flattenQueryColumns(queryColumns, columns, '')

        const oldForceAliasFor = context.forceAliasFor
        const oldForceAliasAs = context.forceAliasAs

        context.forceAliasFor = table
        context.forceAliasAs = alias

        let requireComma = false
        let result = ''
        let index = 0
        for (const property in columns) {
            if (requireComma) {
                result += ', '
            }
            result += this.appendResultColumnProjection(columns[property]!, this.appendSql(nodeOf(columns[property]!), context, false), context)
            if (property) {
                result += ' as ' + this.appendResultColumnAlias(index, property, context)
            }
            index++
            requireComma = true
        }

        context.forceAliasFor = oldForceAliasFor
        context.forceAliasAs = oldForceAliasAs
        if (!result) {
            return ''
        }
        return ' output ' + result
    }
    protected override buildDeleteReturning(_query: DeleteData, _context: SqlBuildContext): string {
        return ''
    }
    override isNull(context: SqlBuildContext, valueSource: SqlPart): string {
        if (valueSource instanceof ColumnNode) {
            // The null state lives in the stored column, not in the 0/1 expression a
            // CustomBooleanTypeAdapter column remaps to (which is never null for a
            // required adapter), so the null check must read the raw column name.
            return this.appendRawColumnName(valueSource.column(), context) + ' is null'
        } else if (valueSource instanceof ValueSourceNode) {
            const nodeValueSource = valueSource.valueSource
            if (isCondition(nodeValueSource)) {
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
    private generalIsNull(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string {
        if (value instanceof SqlPart) {
            return this.isNull(context, value)
        }
        return this.appendValueParenthesis(value, context, typeClass, false) + ' is null'
    }
    override isNotNull(context: SqlBuildContext, valueSource: SqlPart): string {
        if (valueSource instanceof ColumnNode) {
            return this.appendRawColumnName(valueSource.column(), context) + ' is not null'
        } else if (valueSource instanceof ValueSourceNode) {
            const nodeValueSource = valueSource.valueSource
            if (isCondition(nodeValueSource)) {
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
    private generalIsNotNull(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string {
        if (value instanceof SqlPart) {
            return this.isNotNull(context, value)
        }
        return this.appendValueParenthesis(value, context, typeClass, false) + ' is not null'
    }
    override is(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isZonedTextComparison(typeClass)) {
            return this.is(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        const valueIsNull = this.isNullWhenSent(value, typeClass)
        const valueSourceIsNull = this.isNullWhenSent(valueSource, typeClass)
        const valueIsOptional = this.isOptionalValue(value)
        const valueSourceIsOptional = this.isOptionalValue(valueSource)

        if (valueIsNull) {
            return this.isNull(context, valueSource)
        }
        if (valueSourceIsNull) {
            // The value is null: the value source must be null too
            return this.generalIsNull(context, value, typeClass)
        }

        if (valueSourceIsOptional && valueIsOptional) {
            return (
                'case when (' +
                this.equals(context, valueSource, value, typeClass) +
                ') or (' +
                this.isNull(context, valueSource) +
                ' and ' +
                this.generalIsNull(context, value, typeClass) +
                ') then 1 else 0 end = 1'
            )
        } else if (valueSourceIsOptional || valueIsOptional) {
            return 'case when ' + this.equals(context, valueSource, value, typeClass) + ' then 1 else 0 end = 1'
        } else {
            return this.equals(context, valueSource, value, typeClass)
        }
    }
    override isNot(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isZonedTextComparison(typeClass)) {
            return this.isNot(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        const valueIsNull = this.isNullWhenSent(value, typeClass)
        const valueSourceIsNull = this.isNullWhenSent(valueSource, typeClass)
        const valueIsOptional = this.isOptionalValue(value)
        const valueSourceIsOptional = this.isOptionalValue(valueSource)

        if (valueIsNull) {
            return this.isNotNull(context, valueSource)
        }
        if (valueSourceIsNull) {
            // The value is null: the value source must be null too
            return this.generalIsNotNull(context, value, typeClass)
        }

        if (valueSourceIsOptional && valueIsOptional) {
            return (
                'not (case when (' +
                this.equals(context, valueSource, value, typeClass) +
                ') or (' +
                this.isNull(context, valueSource) +
                ' and ' +
                this.generalIsNull(context, value, typeClass) +
                ') then 1 else 0 end = 1)'
            )
        } else if (valueSourceIsOptional || valueIsOptional) {
            return 'not (case when ' + this.equals(context, valueSource, value, typeClass) + ' then 1 else 0 end = 1)'
        } else {
            return this.notEquals(context, valueSource, value, typeClass)
        }
    }
    override valueWhenNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // `coalesce`, not `isnull`: `isnull(a, b)` has the type of its first argument and truncates the fallback to it
        // (`isnull(varchar(3) null, 'abcdef')` is 'abc'); `coalesce` has the type of the widest operand, as on the other
        // databases. It evaluates its first argument twice, the receiver, almost always a column
        let result = 'coalesce('
        if (isUuidText(valueSource)) {
            result += this.uuidAsText(this.appendSql(valueSource, context, false))
        } else {
            result += this.appendSql(valueSource, context, false)
        }
        result += ', '
        if (isUuidText(value)) {
            result += this.uuidAsText(this.appendValueOperand(value, context, typeClass))
        } else {
            result += this.appendValueOperand(value, context, typeClass)
        }
        result += ')'
        return result
    }
    // A uniqueidentifier compared with a text converts the text to a uniqueidentifier, which fails for one that isn't a uuid
    override nullIfValue(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const receiverIsUuidText = isUuidText(valueSource)
        const valueIsUuidText = isUuidText(value)
        if (!receiverIsUuidText && !valueIsUuidText) {
            return super.nullIfValue(context, valueSource, value, typeClass)
        }
        let result = 'nullif('
        if (receiverIsUuidText) {
            result += this.uuidAsText(this.appendSql(valueSource, context, false))
        } else {
            result += this.appendSql(valueSource, context, false)
        }
        result += ', '
        if (valueIsUuidText) {
            result += this.uuidAsText(this.appendValueOperand(value, context, typeClass))
        } else {
            result += this.appendValueOperand(value, context, typeClass)
        }
        result += ')'
        return result
    }
    protected override escapeLikeWildcard(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (typeof value === 'string') {
            let text = value
            text = text.replaceAll('[', '[[]')
            text = text.replaceAll('%', '[%]')
            text = text.replaceAll('_', '[_]')
            return this.appendValue(text, context, typeClass, forceTypeCast)
        } else {
            return 'replace(replace(replace(' + this.appendValue(value, context, typeClass, forceTypeCast) + ", '[', '[[]'), '%', '[%]'), '_', '[_]')"
        }
    }
    protected override replaceText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        // SQL Server's `REPLACE` follows the collation, so on a case-insensitive one `replaceAll` would replace the other
        // case too: `replaceCollation` (binary by default) is forced on the operands of the match, and the result goes
        // back to `DATABASE_DEFAULT` so it doesn't leak. An empty `replaceCollation` writes the native `replace`
        const collation = this.connectionConfiguration.replaceCollation
        if (!collation) {
            return this.replaceTextWithTheCollationOfTheDatabase(context, valueSource, value, value2, typeClass)
        }
        return (
            'replace(' +
            this.appendSqlMaybeUuidTextParenthesis(valueSource, context) +
            ' collate ' +
            this.appendCollationName(collation) +
            ', ' +
            this.appendReplaceFindMaybeUuidText(value, context, typeClass) +
            ' collate ' +
            this.appendCollationName(collation) +
            ', ' +
            this.appendReplaceOperand(value2, context, typeClass) +
            ') collate DATABASE_DEFAULT'
        )
    }
    protected override replaceTextInsensitive(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        value2: unknown,
        typeClass: DataTypeClass,
    ): string {
        // With `insensitiveCollation` it is forced (accents too with a `_CI_AI` one) and the result goes back to
        // `DATABASE_DEFAULT`; without it the bare `replace` takes the default collation, case-insensitive on a standard
        // SQL Server
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            return (
                'replace(' +
                this.appendSqlMaybeUuidTextParenthesis(valueSource, context) +
                ' collate ' +
                this.appendCollationName(collation) +
                ', ' +
                this.appendReplaceFindMaybeUuidText(value, context, typeClass) +
                ' collate ' +
                this.appendCollationName(collation) +
                ', ' +
                this.appendReplaceOperand(value2, context, typeClass) +
                ') collate DATABASE_DEFAULT'
            )
        }
        return this.replaceTextWithTheCollationOfTheDatabase(context, valueSource, value, value2, typeClass)
    }
    private replaceTextWithTheCollationOfTheDatabase(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        value2: unknown,
        typeClass: DataTypeClass,
    ): string {
        return (
            'replace(' +
            this.appendSqlMaybeUuidText(valueSource, context) +
            ', ' +
            this.appendReplaceOperand(value, context, typeClass) +
            ', ' +
            this.appendReplaceOperand(value2, context, typeClass) +
            ')'
        )
    }
    // A uuid in a replace leaves the database as its text, so it is written as its text (lower case unless useUpperCaseUuid)
    protected override appendReplaceOperand(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        if (this.isUuid(value)) {
            return this.uuidAsText(this.appendValue(value, context, typeClass, false))
        }
        return super.appendReplaceOperand(value, context, typeClass)
    }
    protected override appendRegexpTextToEscape(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (this.isUuid(value)) {
            return this.uuidAsText(this.appendValue(value, context, typeClass, forceTypeCast))
        }
        return super.appendRegexpTextToEscape(value, context, typeClass, forceTypeCast)
    }
    private appendReplaceFindMaybeUuidText(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return "''"
        }
        return this.appendValueMaybeUuidTextParenthesis(value, context, typeClass)
    }
    // regexp_replace came with SQL Server 2025; an empty pattern gives the text as it is, `(?:)` matches at every position
    protected override supportReplaceAllEmptyFind(): boolean {
        return this.connectionConfiguration.compatibilityVersion >= 17_000_000
    }
    protected override replaceAllEmptyFind(context: SqlBuildContext, valueSource: SqlPart, value2: unknown, typeClass: DataTypeClass): string {
        return (
            'regexp_replace(' +
            this.appendSqlMaybeUuidText(valueSource, context) +
            ", '(?:)', " +
            this.escapeRegexpReplacement(value2, context, typeClass, false) +
            ')'
        )
    }
    // len and a comparison with an empty text ignore the spaces at the end
    protected override emptyTextCondition(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string | undefined {
        return 'datalength(' + this.appendValue(value, context, typeClass, false) + ') = 0'
    }
    // T-SQL concatenates with `+`, not `||`; the insensitive affix predicates are overridden below for a uuid receiver
    protected override likePatternStartingWith(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const term = this.escapeLikeWildcard(value, context, typeClass, false)
        return fold ? 'lower(' + term + " + '%')" : '(' + term + " + '%')"
    }
    protected override likePatternEndingWith(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const term = this.escapeLikeWildcard(value, context, typeClass, false)
        return fold ? "lower('%' + " + term + ')' : "('%' + " + term + ')'
    }
    protected override likePatternContaining(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const term = this.escapeLikeWildcard(value, context, typeClass, false)
        return fold ? "lower('%' + " + term + " + '%')" : "('%' + " + term + " + '%')"
    }
    // A uuid receiver of the six affix-insensitive predicates below: SQL Server rejects `collate` on a bare
    // `uniqueidentifier`, so with `insensitiveCollation` it is converted to nvarchar(36) first; without it, a
    // `uniqueidentifier like <nvarchar>` converts it implicitly
    protected override startsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (this.isUuid(valueSource)) {
            if (collation) {
                return (
                    this.appendSqlMaybeUuidParenthesis(valueSource, context) +
                    ' like (' +
                    this.escapeLikeWildcard(value, context, typeClass, false) +
                    " + '%') collate " +
                    this.appendCollationName(collation)
                )
            }
            return this.appendSqlParenthesis(valueSource, context, false) + ' like (' + this.escapeLikeWildcard(value, context, typeClass, false) + " + '%')"
        }
        if (collation) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                ' like (' +
                this.escapeLikeWildcard(value, context, typeClass, false) +
                " + '%') collate " +
                this.appendCollationName(collation)
            )
        } else if (collation === '') {
            return this.appendSqlParenthesis(valueSource, context, false) + ' like (' + this.escapeLikeWildcard(value, context, typeClass, false) + " + '%')"
        } else {
            return (
                'lower(' + this.appendSql(valueSource, context, false) + ') like lower(' + this.escapeLikeWildcard(value, context, typeClass, false) + " + '%')"
            )
        }
    }
    protected override notStartsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (this.isUuid(valueSource)) {
            if (collation) {
                return (
                    this.appendSqlMaybeUuidParenthesis(valueSource, context) +
                    ' not like (' +
                    this.escapeLikeWildcard(value, context, typeClass, false) +
                    " + '%') collate " +
                    this.appendCollationName(collation)
                )
            }
            return (
                this.appendSqlParenthesis(valueSource, context, false) + ' not like (' + this.escapeLikeWildcard(value, context, typeClass, false) + " + '%')"
            )
        }
        if (collation) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                ' not like (' +
                this.escapeLikeWildcard(value, context, typeClass, false) +
                " + '%') collate " +
                this.appendCollationName(collation)
            )
        } else if (collation === '') {
            return (
                this.appendSqlParenthesis(valueSource, context, false) + ' not like (' + this.escapeLikeWildcard(value, context, typeClass, false) + " + '%')"
            )
        } else {
            return (
                'lower(' +
                this.appendSql(valueSource, context, false) +
                ') not like lower(' +
                this.escapeLikeWildcard(value, context, typeClass, false) +
                " + '%')"
            )
        }
    }
    protected override endsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (this.isUuid(valueSource)) {
            if (collation) {
                return (
                    this.appendSqlMaybeUuidParenthesis(valueSource, context) +
                    " like ('%' + " +
                    this.escapeLikeWildcard(value, context, typeClass, false) +
                    ') collate ' +
                    this.appendCollationName(collation)
                )
            }
            return this.appendSqlParenthesis(valueSource, context, false) + " like ('%' + " + this.escapeLikeWildcard(value, context, typeClass, false) + ')'
        }
        if (collation) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                " like ('%' + " +
                this.escapeLikeWildcard(value, context, typeClass, false) +
                ') collate ' +
                this.appendCollationName(collation)
            )
        } else if (collation === '') {
            return this.appendSqlParenthesis(valueSource, context, false) + " like ('%' + " + this.escapeLikeWildcard(value, context, typeClass, false) + ')'
        } else {
            return (
                'lower(' + this.appendSql(valueSource, context, false) + ") like lower('%' + " + this.escapeLikeWildcard(value, context, typeClass, false) + ')'
            )
        }
    }
    protected override notEndsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (this.isUuid(valueSource)) {
            if (collation) {
                return (
                    this.appendSqlMaybeUuidParenthesis(valueSource, context) +
                    " not like ('%' + " +
                    this.escapeLikeWildcard(value, context, typeClass, false) +
                    ') collate ' +
                    this.appendCollationName(collation)
                )
            }
            return (
                this.appendSqlParenthesis(valueSource, context, false) + " not like ('%' + " + this.escapeLikeWildcard(value, context, typeClass, false) + ')'
            )
        }
        if (collation) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                " not like ('%' + " +
                this.escapeLikeWildcard(value, context, typeClass, false) +
                ') collate ' +
                this.appendCollationName(collation)
            )
        } else if (collation === '') {
            return (
                this.appendSqlParenthesis(valueSource, context, false) + " not like ('%' + " + this.escapeLikeWildcard(value, context, typeClass, false) + ')'
            )
        } else {
            return (
                'lower(' +
                this.appendSql(valueSource, context, false) +
                ") not like lower('%' + " +
                this.escapeLikeWildcard(value, context, typeClass, false) +
                ')'
            )
        }
    }
    protected override containsInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (this.isUuid(valueSource)) {
            if (collation) {
                return (
                    this.appendSqlMaybeUuidParenthesis(valueSource, context) +
                    " like ('%' + " +
                    this.escapeLikeWildcard(value, context, typeClass, false) +
                    " + '%') collate " +
                    this.appendCollationName(collation)
                )
            }
            return (
                this.appendSqlParenthesis(valueSource, context, false) + " like ('%' + " + this.escapeLikeWildcard(value, context, typeClass, false) + " + '%')"
            )
        }
        if (collation) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                " like ('%' + " +
                this.escapeLikeWildcard(value, context, typeClass, false) +
                " + '%') collate " +
                this.appendCollationName(collation)
            )
        } else if (collation === '') {
            return (
                this.appendSqlParenthesis(valueSource, context, false) + " like ('%' + " + this.escapeLikeWildcard(value, context, typeClass, false) + " + '%')"
            )
        } else {
            return (
                'lower(' +
                this.appendSql(valueSource, context, false) +
                ") like lower('%' + " +
                this.escapeLikeWildcard(value, context, typeClass, false) +
                " + '%')"
            )
        }
    }
    protected override notContainsInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (this.isUuid(valueSource)) {
            if (collation) {
                return (
                    this.appendSqlMaybeUuidParenthesis(valueSource, context) +
                    " not like ('%' + " +
                    this.escapeLikeWildcard(value, context, typeClass, false) +
                    " + '%') collate " +
                    this.appendCollationName(collation)
                )
            }
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                " not like ('%' + " +
                this.escapeLikeWildcard(value, context, typeClass, false) +
                " + '%')"
            )
        }
        if (collation) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                " not like ('%' + " +
                this.escapeLikeWildcard(value, context, typeClass, false) +
                " + '%') collate " +
                this.appendCollationName(collation)
            )
        } else if (collation === '') {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                " not like ('%' + " +
                this.escapeLikeWildcard(value, context, typeClass, false) +
                " + '%')"
            )
        } else {
            return (
                'lower(' +
                this.appendSql(valueSource, context, false) +
                ") not like lower('%' + " +
                this.escapeLikeWildcard(value, context, typeClass, false) +
                " + '%')"
            )
        }
    }
    // A forced `collate` on a `uniqueidentifier` is rejected, so a possible uuid operand is converted to nvarchar(36)
    // first. The four insensitive comparisons below put the `collate` on their value, so a uuid value
    // (`uuid.asString()`) goes through `appendValueMaybeUuidParenthesis`; the left operand has none. `lower(...)` and
    // like accept a uniqueidentifier, so the arms without a collation are the base's
    override equalsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation !== undefined && this.uuidTextComparedAsText(valueSource, value, false)) {
            return (
                this.appendSqlMaybeUuidParenthesis(valueSource, context) +
                ' = ' +
                this.appendValueMaybeUuidParenthesis(value, context, typeClass) +
                (collation ? ' collate ' + this.appendCollationName(collation) : '')
            )
        }
        if (collation) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                ' = ' +
                this.appendValueMaybeUuidParenthesis(value, context, typeClass) +
                ' collate ' +
                this.appendCollationName(collation)
            )
        }
        return super.equalsInsensitive(context, valueSource, value, typeClass)
    }
    override notEqualsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation !== undefined && this.uuidTextComparedAsText(valueSource, value, false)) {
            return (
                this.appendSqlMaybeUuidParenthesis(valueSource, context) +
                ' <> ' +
                this.appendValueMaybeUuidParenthesis(value, context, typeClass) +
                (collation ? ' collate ' + this.appendCollationName(collation) : '')
            )
        }
        if (collation) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                ' <> ' +
                this.appendValueMaybeUuidParenthesis(value, context, typeClass) +
                ' collate ' +
                this.appendCollationName(collation)
            )
        }
        return super.notEqualsInsensitive(context, valueSource, value, typeClass)
    }
    override likeInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                ' like ' +
                this.appendValueMaybeUuidParenthesis(value, context, typeClass) +
                ' collate ' +
                this.appendCollationName(collation) +
                this.likeEscape()
            )
        }
        return super.likeInsensitive(context, valueSource, value, typeClass)
    }
    override notLikeInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                ' not like ' +
                this.appendValueMaybeUuidParenthesis(value, context, typeClass) +
                ' collate ' +
                this.appendCollationName(collation) +
                this.likeEscape()
            )
        }
        return super.notLikeInsensitive(context, valueSource, value, typeClass)
    }
    // A uuid receiver of `collate` is converted first (`appendSqlMaybeUuidParenthesis`, the base's parenthesis otherwise)
    override collate(context: SqlBuildContext, valueSource: SqlPart, collation: string): string {
        return this.appendSqlMaybeUuidTextParenthesis(valueSource, context) + ' collate ' + this.appendCollationName(collation)
    }
    // The forced `collate` an insensitive `orderBy` applies to a projected `uuid.asString()`
    // alias hits the same rejection; convert the (already-rendered) receiver when the ordered
    // column is a uuid.
    protected override appendInsensitiveOrderByCollateReceiver(wrapped: string, entry: OrderByEntry, query: SelectData): string {
        if (this.isUuidOrderByColumn(entry, query)) {
            return 'convert(nvarchar(36), ' + wrapped + ')'
        }
        return wrapped
    }
    private isUuidOrderByColumn(entry: OrderByEntry, query: SelectData): boolean {
        const expression = entry.expression
        if (typeof expression === 'string') {
            const column = getQueryColumn(query.columns, expression)
            if (!column) {
                return false
            }
            return this.isUuid(nodeOf(column))
        } else if (isValueSource(expression)) {
            return this.isUuid(nodeOf(expression))
        } else {
            return false
        }
    }
    override trim(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'trim(' + this.appendSqlMaybeUuidText(valueSource, context) + ')'
    }
    override trimLeft(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'ltrim(' + this.appendSqlMaybeUuidText(valueSource, context) + ')'
    }
    override trimRight(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'rtrim(' + this.appendSqlMaybeUuidText(valueSource, context) + ')'
    }
    override toLowerCase(context: SqlBuildContext, valueSource: SqlPart): string {
        // A uuid receiver is a `uniqueidentifier`, which a string function rejects: converted to nvarchar first, as in
        // `trim`, `substring` and `stringConcat`
        return 'lower(' + this.appendSqlMaybeUuid(valueSource, context) + ')'
    }
    override toUpperCase(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'upper(' + this.appendSqlMaybeUuid(valueSource, context) + ')'
    }
    override reverse(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'reverse(' + this.appendSqlMaybeUuidText(valueSource, context) + ')'
    }
    override currentDate(): string {
        if (this.connectionConfiguration.compatibilityVersion >= 17_000_000) {
            return 'current_date'
        }
        return 'cast(getdate() as date)'
    }
    override currentTime(): string {
        return 'convert(time, current_timestamp)'
    }
    override currentInstant(): string {
        // The UTC date and time of now, a datetime2(7), whatever the zone of the operating system
        return 'sysutcdatetime()'
    }
    override random(): string {
        // rand() without a seed is computed once for the whole query; a new seed for each row gives a value for each one
        return 'rand(checksum(newid()))'
    }
    protected override appendCastAsDouble(sql: string): string {
        return 'cast(' + sql + ' as float)'
    }
    protected override appendCastAsInteger(sql: string): string {
        return 'cast(' + sql + ' as bigint)'
    }
    override modulo(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.moduloRequiresFloatHandling(typeClass, value)) {
            // T-SQL's `%` rejects float operands, and there is no `mod(...)`: both operands are cast to numeric.
            // Integer operands keep the plain `%` below
            return (
                'cast(' +
                this.appendSql(valueSource, context, false) +
                ' as numeric(38, 16)) % cast(' +
                this.appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value)) +
                ' as numeric(38, 16))'
            )
        }
        return super.modulo(context, valueSource, value, typeClass)
    }
    override concat(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        let result = ''
        if (this.isUuid(valueSource)) {
            result += this.uuidAsText(this.appendSql(valueSource, context, false))
        } else if (this.isEmptyTextKnownWhenTheQueryIsBuilt(valueSource)) {
            result += "''"
        } else {
            result += this.appendSqlParenthesisExcluding(valueSource, context, 'concat', false)
        }
        result += ' + '
        if (this.isUuid(value)) {
            result += this.uuidAsText(this.appendValue(value, context, typeClass, false))
        } else if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            result += "''"
        } else {
            result += this.appendValueParenthesisExcluding(value, context, typeClass, 'concat', false)
        }
        return result
    }
    /**
     * T-SQL's `concat(...)` is this operation: it reads a NULL argument as the empty string, so no
     * operand needs neutralising. It is binary because the build-time NULL check above already
     * removed the operands that contribute nothing, and `concat` here "requires 2 to 254 arguments".
     */
    protected override appendConcatIgnoringNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        let left: string
        if (this.isUuid(valueSource)) {
            left = this.uuidAsText(this.appendSql(valueSource, context, false))
        } else if (this.isEmptyTextKnownWhenTheQueryIsBuilt(valueSource)) {
            left = "''"
        } else {
            left = this.appendSqlParenthesisExcluding(valueSource, context, 'concatIgnoringNull', false)
        }
        let right: string
        if (this.isUuid(value)) {
            right = this.uuidAsText(this.appendValue(value, context, typeClass, false))
        } else if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            right = "''"
        } else {
            right = this.appendValueParenthesisExcluding(value, context, typeClass, 'concatIgnoringNull', false)
        }
        return 'concat(' + left + ', ' + right + ')'
    }
    override length(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.connectionConfiguration.excludeTrailingBlanksInLength) {
            // `excludeTrailingBlanksInLength`: the native `len(x)`, which excludes the trailing blanks (see the flag on
            // SqlServerConnection), without the edge of the form below at the maximum length of the column
            return 'len(' + this.appendSqlMaybeUuid(valueSource, context) + ')'
        }
        // `len()` excludes the trailing blanks (`len('Draft  ')` is 5), where `.length()` counts them as JavaScript: a
        // character appended makes them interior, and `- 1` takes it off (`datalength()` counts bytes). A null stays
        // null. `+` of two non-`max` types cuts the text at 8000 (4000 for nvarchar): the character is a `max` one,
        // unless the text is known to be shorter
        const character = this.isTextShorterThanItsMaximum(valueSource) ? "'.'" : "cast('.' as varchar(max))"
        return 'len(' + this.appendSqlMaybeUuid(valueSource, context) + ' + ' + character + ') - 1'
    }
    /** A uuid, a constant, or a column that declares its length, under the maximum of a text that isn't `max` */
    private isTextShorterThanItsMaximum(value: SqlPart): boolean {
        if (this.isUuid(value)) {
            return true
        }
        if (!(value instanceof ValueSourceNode)) {
            return false
        }
        if (value.isConstValue()) {
            const text: unknown = value.valueSource.getConstValue()
            return typeof text === 'string' && text.length < 4000
        }
        const sqlDataType = isColumn(value.valueSource) ? sqlDataTypeOfPart(value) : undefined
        return sqlDataType?.family === 'character string' && sqlDataType.length !== undefined && sqlDataType.length < 4000
    }
    override ceil(context: SqlBuildContext, valueSource: SqlPart): string {
        // T-SQL spells the ceiling function `CEILING`, not `CEIL`.
        return 'ceiling(' + this.appendSql(valueSource, context, false) + ')'
    }
    override round(context: SqlBuildContext, valueSource: SqlPart): string {
        // T-SQL's ROUND requires the length (decimals) argument; the
        // single-arg form `round(x)` is rejected.
        return 'round(' + this.appendSql(valueSource, context, false) + ', 0)'
    }
    protected override cbrtRadicand(context: SqlBuildContext, valueSource: SqlPart): string {
        // T-SQL's POWER returns the data type of the first argument, so
        // `power(int, float)` truncates to int. Cast the radicand to float
        // so the cube-root emulation returns a fractional result.
        return this.appendCastAsDouble('abs(' + this.appendSql(valueSource, context, false) + ')')
    }
    override power(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // T-SQL's POWER has the type of its first argument: `power(2, 0.5)` is 1 and `power(50000, 2)` overflows. An
        // integer base is cast to float, as in cbrtRadicand; a floating base needs no cast
        let base = this.appendSql(valueSource, context, false)
        if (sqlFamilyOf(typeClass) !== 'approximate numeric') {
            base = this.appendCastAsDouble(base)
        }
        return (
            'power(' +
            base +
            ', ' +
            this.appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    override ln(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'log(' + this.appendSql(valueSource, context, false) + ')'
    }
    override log10(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'log10(' + this.appendSql(valueSource, context, false) + ')'
    }
    override logn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // SQL Server's LOG is `LOG(value, base)` — value first — unlike every other backend.
        return (
            'log(' +
            this.appendSql(valueSource, context, false) +
            ', ' +
            this.appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    override atan2(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            'atn2(' +
            this.appendSql(valueSource, context, false) +
            ', ' +
            this.appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    override minimumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // maxValue(x), the smaller of the two: `least` and the `iif` emulation ignore a null operand, against the type
        // the library declares, so the base wraps them to give null (also fixing the order of the operands of the iif).
        // With libraryFunctions, tsq_least_strict
        return this.minAndMaxValueBetweenTwoValuesPoisoningNull(
            context,
            valueSource,
            value,
            typeClass,
            this.libraryFunctionsInstalled() ? 'dbo.tsq_least_strict' : undefined,
            'least',
        )
    }
    override maximumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // minValue(x), the larger of the two: as _maxValue. With libraryFunctions, tsq_greatest_strict
        return this.minAndMaxValueBetweenTwoValuesPoisoningNull(
            context,
            valueSource,
            value,
            typeClass,
            this.libraryFunctionsInstalled() ? 'dbo.tsq_greatest_strict' : undefined,
            'greatest',
        )
    }
    protected override minAndMaxValueSelection(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        argumentClass: DataTypeClass,
        functionName: string,
        argumentNeedsTypeCast: boolean,
    ): string {
        if (this.connectionConfiguration.compatibilityVersion >= 16_000_000) {
            // SQL Server 2022+ has least and greatest
            return super.minAndMaxValueSelection(context, valueSource, value, argumentClass, functionName, argumentNeedsTypeCast)
        }
        // Below SQL Server 2022 `least` / `greatest` do not exist, so emulate them with
        // `iif`. The comparison follows the function: `least` keeps the smaller (`<`),
        // `greatest` the larger (`>`).
        const operator = functionName === 'least' ? '<' : '>'
        return (
            'iif(' +
            this.appendSql(valueSource, context, false) +
            ' ' +
            operator +
            ' ' +
            this.appendValue(value, context, argumentClass, false) +
            ', ' +
            this.appendSql(valueSource, context, false) +
            ', ' +
            this.appendValue(value, context, argumentClass, false) +
            ')'
        )
    }
    override day(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(day, ' + this.appendDateTimeInUtc(context, valueSource) + ')'
    }
    override epochMilliseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        return "datediff_big(millisecond, '1970-01-01 00:00:00', " + this.appendSql(valueSource, context, false) + ')'
    }
    override epochNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        // The microseconds since the epoch and the nanoseconds below them (SQL Server keeps hundreds of them), as a
        // bigint, which tedious gives as its text: a decimal would arrive as a rounded number. Beyond its 64 bits
        // (before 1678, after 2262) SQL Server fails with an arithmetic overflow
        const value = this.appendSql(valueSource, context, false)
        return "datediff_big(microsecond, '1970-01-01 00:00:00', " + value + ') * 1000 + datepart(nanosecond, ' + value + ') % 1000'
    }
    override instantInUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.isDeclaredWithoutZone(valueSource)) {
            // Its arithmetic keeps every digit Temporal has in a datetime2(7): a datetime, a smalldatetime or a datetime2
            // of fewer digits is converted to it first
            const sqlDataType = sqlDataTypeOfPart(valueSource)
            const sql = this.appendSql(valueSource, context, false)
            return sqlDataType?.family === 'datetime' && sqlDataType.precision === 7 ? sql : 'cast(' + sql + ' as datetime2)'
        }
        return this.instantToPlainDateTime(context, valueSource)
    }
    override instantToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        // A value declared without zone is its own wall clock (a datetime stays one: converted to a datetime2 it would
        // compare unequal to the column it was taken from)
        if (this.isDateTime2InUtc(valueSource) || this.isDeclaredWithoutZone(valueSource)) {
            return this.appendSql(valueSource, context, false)
        }
        // The database is in UTC: the wall clock in UTC, of a datetimeoffset too, whatever offset it was stored with
        return 'cast(' + this.appendDateTimeInUtc(context, valueSource) + ' as datetime2)'
    }
    /**
     * Whether the value is a datetime2 of a wall clock in UTC the query computes: an instant computed by the library
     * (rounded, plus or minus a duration, of an epoch, of a zoned date and time), the wall clock in UTC of an instant, or
     * a date at a time of the day.
     * A column, a parameter or any other value of an instant may be a datetimeoffset, taken to UTC where it is used
     */
    private isDateTime2InUtc(valueSource: SqlPart): boolean {
        if (!(valueSource instanceof ValueSourceNode)) {
            return false
        }
        switch (valueSource.operationName()) {
            case 'instantToPlainDateTime':
            case 'instantInUtc':
            case 'roundInstant':
            case 'instantAddDuration':
            case 'instantSubtractDuration':
            case 'instantFromEpochMilliseconds':
            case 'instantFromEpochNanoseconds':
            case 'zonedToInstant':
            // A date at a time of the day: a datetime2 of a value without zone
            case 'toPlainDateTime':
            case 'toPlainDateTimeAt':
                return true
            default:
                return false
        }
    }
    override year(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(year, ' + this.appendDateTimeInUtc(context, valueSource) + ')'
    }
    override month(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(month, ' + this.appendDateTimeInUtc(context, valueSource) + ')'
    }
    override daysInMonthOf(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'day(eomonth(' + this.appendDateTimeInUtc(context, valueSource) + '))'
    }
    override monthCode(context: SqlBuildContext, valueSource: SqlPart): string {
        return "concat('M', right(concat('0', datepart(month, " + this.appendDateTimeInUtc(context, valueSource) + ')), 2))'
    }
    override dayOfWeek(context: SqlBuildContext, valueSource: SqlPart): string {
        // 1 Monday to 7 Sunday whatever the session says the week starts on (see dayOfWeekFromSunday)
        return '(datepart(weekday, ' + this.appendDateTimeInUtc(context, valueSource) + ') + @@datefirst + 5) % 7 + 1'
    }
    override dayOfYear(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(dayofyear, ' + this.appendDateTimeInUtc(context, valueSource) + ')'
    }
    override microsecond(context: SqlBuildContext, valueSource: SqlPart): string {
        // `datepart(microsecond, …)` gives the microseconds of the second; Temporal's, the ones of the millisecond
        return 'datepart(microsecond, ' + this.appendSql(valueSource, context, false) + ') % 1000'
    }
    override toPlainDate(context: SqlBuildContext, valueSource: SqlPart): string {
        // The date of a datetimeoffset in UTC, as it is read (see appendDateTimeInUtc)
        return 'cast(' + this.appendDateTimeInUtc(context, valueSource) + ' as date)'
    }
    override toPlainTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(' + this.appendDateTimeInUtc(context, valueSource) + ' as time)'
    }
    override toPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(' + this.appendSql(valueSource, context, false) + ' as datetime2)'
    }
    /** SQL Server has no type for a duration: it is kept as its ISO 8601 text */
    protected override supportNativeDurations(): boolean {
        return false
    }
    protected override durationPartFunctionName(): string {
        // A function of the user is called with its schema
        return 'dbo.tsq_duration_part'
    }
    protected override truncatedDivision(dividend: string, divisor: string): string {
        // The division of integers truncates toward zero
        return dividend + ' / ' + divisor
    }
    /**
     * `dateadd` adds the months keeping the day in the month (Jan 31 plus a month is Feb 29), then the days, the
     * seconds and the nanoseconds, as Temporal does; a time goes round at midnight. dateadd takes an int: the days of
     * the seconds are added as days. dateadd takes no nanoseconds on a datetime or a smalldatetime: a value that isn't
     * known to be a datetime2 (a parameter is one) is taken to a datetime2, which keeps its fraction, to add them
     */
    protected override plusDurationFunction(fields: 'date' | 'time' | 'timestamp' | 'instant', duration: SqlPart): string | undefined {
        // A duration kept as its text, added to a date and time or an instant: its parts read once by the function
        if (!this.isDurationKeptAsText(duration)) {
            return undefined
        }
        return fields === 'timestamp' ? 'dbo.tsq_datetime_plus_duration' : fields === 'instant' ? 'dbo.tsq_instant_plus_duration' : undefined
    }
    protected override appendWithDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass, sign: 1 | -1): string {
        const fields = this.temporalFieldsOfDurationOperation(typeClass)
        let result = this.appendSql(valueSource, context, false)
        let months: string | undefined
        let days: string | undefined
        let seconds: string | undefined
        let nanoseconds: string | undefined
        if (!(value instanceof ValueSourceNode)) {
            const constant = this.constantDurationParts(value, typeClass, fields, sign)
            if (isZeroDuration(constant)) {
                return result
            }
            const int = registeredDataType('int')
            const wholeDays = constant.days + Math.trunc(constant.seconds / 86400)
            const restOfSeconds = constant.seconds % 86400
            months = constant.months === 0 ? undefined : this.appendValue(constant.months, context, int, false)
            days = wholeDays === 0 ? undefined : this.appendValue(wholeDays, context, int, false)
            seconds = restOfSeconds === 0 ? undefined : this.appendValue(restOfSeconds, context, int, false)
            nanoseconds = constant.nanoseconds === 0 ? undefined : this.appendValue(constant.nanoseconds, context, int, false)
        } else {
            const duration = value
            if (durationFieldsOf(duration)) {
                const hasSeconds = this.durationHasPart(duration, 'S')
                if (fields !== 'time') {
                    months = this.durationHasPart(duration, 'M') ? this.signedDurationTextPart(context, duration, 'M', sign) : undefined
                    // dateadd takes an int: the whole days of the time are added as days
                    days = this.signedDurationOfFieldsWholeDays(context, duration, sign)
                }
                if (fields !== 'date') {
                    seconds = hasSeconds ? this.signedDurationTextPart(context, duration, 'S', sign) + ' % 86400' : undefined
                    nanoseconds = this.durationHasPart(duration, 'N') ? this.signedDurationTextPart(context, duration, 'N', sign) : undefined
                }
            } else {
                if (fields !== 'time') {
                    months = this.signedDurationTextPart(context, duration, 'M', sign)
                    days =
                        '(' +
                        this.signedDurationTextPart(context, duration, 'D', sign) +
                        ' + ' +
                        this.signedDurationTextPart(context, duration, 'S', sign) +
                        ' / 86400)'
                }
                if (fields !== 'date') {
                    seconds = this.signedDurationTextPart(context, duration, 'S', sign) + ' % 86400'
                    nanoseconds = this.signedDurationTextPart(context, duration, 'N', sign)
                }
            }
        }
        if (months !== undefined) {
            result = 'dateadd(month, ' + months + ', ' + result + ')'
        }
        if (days !== undefined) {
            result = 'dateadd(day, ' + days + ', ' + result + ')'
        }
        if (seconds !== undefined) {
            result = 'dateadd(second, ' + seconds + ', ' + result + ')'
        }
        if (nanoseconds !== undefined) {
            if (fields === 'timestamp' && !this.isConstOperand(valueSource) && this.nativeSqlDataTypeOfOperand(valueSource)?.startsWith('datetime2') !== true) {
                result = 'cast(' + result + ' as datetime2)'
            }
            result = 'dateadd(nanosecond, ' + nanoseconds + ', ' + result + ')'
        }
        return result
    }
    protected override integerPart(sql: string): string {
        return sql
    }
    protected override leastOf(value: string, other: string): string {
        // least came in SQL Server 2022
        return 'case when ' + value + ' < ' + other + ' then ' + value + ' else ' + other + ' end'
    }
    protected override greatestOf(value: string, other: string): string {
        // greatest came in SQL Server 2022
        return 'case when ' + value + ' > ' + other + ' then ' + value + ' else ' + other + ' end'
    }
    /*
     * A zoned date and time is kept as its RFC 9557 text (see zonedKeptAsText): the text before its zone is a
     * datetimeoffset (style 127, with an offset or a Z; its fraction kept to 7 digits)
     */
    /** The total of a difference is long here: halfEven writes it once (see AbstractTemporalSqlBuilder) */
    protected override differenceHalfEvenOverTotalOnce(): boolean {
        return true
    }
    override zonedKeptAsText(): boolean {
        return true
    }
    /** The date and time with its offset of the text of a zoned date and time, a datetimeoffset */
    private sqlServerZonedTextDateTimeOffset(context: SqlBuildContext, valueSource: SqlPart): string {
        return (
            'convert(datetimeoffset(7), left(' +
            this.appendSql(valueSource, context, false) +
            ", charindex('[', " +
            this.appendSql(valueSource, context, false) +
            ') - 1), 127)'
        )
    }
    protected override zonedTextUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(switchoffset(' + this.sqlServerZonedTextDateTimeOffset(context, valueSource) + ', 0) as datetime2(7))'
    }
    protected override zonedTextWall(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(' + this.sqlServerZonedTextDateTimeOffset(context, valueSource) + ' as datetime2(7))'
    }
    protected override zonedTextZone(context: SqlBuildContext, valueSource: SqlPart): string {
        return (
            'substring(' +
            this.appendSql(valueSource, context, false) +
            ", charindex('[', " +
            this.appendSql(valueSource, context, false) +
            ') + 1, len(' +
            this.appendSql(valueSource, context, false) +
            ") - charindex('[', " +
            this.appendSql(valueSource, context, false) +
            ') - 1)'
        )
    }
    protected override zonedTextOffset(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datename(tzoffset, ' + this.sqlServerZonedTextDateTimeOffset(context, valueSource) + ')'
    }
    protected override zonedTextOffsetNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        return '(datepart(tzoffset, ' + this.sqlServerZonedTextDateTimeOffset(context, valueSource) + ') * cast(60000000000 as bigint))'
    }
    protected override zonedTextMinOrMax(kind: 'min' | 'max', context: SqlBuildContext, value: SqlPart): string {
        // The instant in UTC with its 7 digits (style 121), 27 characters, orders as the instants do
        return (
            'substring(' +
            kind +
            '(convert(varchar(27), ' +
            this.zonedTextUtc(context, value) +
            ', 121) + ' +
            this.appendSql(value, context, false) +
            '), 28, 200)'
        )
    }
    protected override daysInMonth(_context: SqlBuildContext, year: string, month: string): string {
        return 'day(eomonth(datefromparts(' + year + ', ' + month + ', 1)))'
    }
    protected override datePlusMonths(context: SqlBuildContext, valueSource: SqlPart, months: string): string {
        return 'dateadd(month, ' + months + ', ' + this.appendSql(valueSource, context, false) + ')'
    }
    protected override makeDate(_context: SqlBuildContext, year: string, month: string, day: string): string {
        return 'datefromparts(' + year + ', ' + month + ', ' + day + ')'
    }
    protected override nanosecondOfSecond(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(nanosecond, ' + this.appendSql(valueSource, context, false) + ')'
    }
    protected override makeTime(_context: SqlBuildContext, hour: string, minute: string, second: string, nanoseconds: string): string {
        // The fraction in hundreds of nanoseconds, the digits a time(7) keeps
        return 'timefromparts(' + hour + ', ' + minute + ', ' + second + ', ' + nanoseconds + ' / 100, 7)'
    }
    protected override makeTimestamp(
        _context: SqlBuildContext,
        year: string,
        month: string,
        day: string,
        hour: string,
        minute: string,
        second: string,
        nanoseconds: string,
    ): string {
        return 'datetime2fromparts(' + year + ', ' + month + ', ' + day + ', ' + hour + ', ' + minute + ', ' + second + ', ' + nanoseconds + ' / 100, 7)'
    }
    protected override bigintLiteral(value: bigint): string {
        // A literal beyond an int is a numeric, whose division keeps a fraction
        return value > 2147483647n ? 'cast(' + value + ' as bigint)' : String(value)
    }
    /** In decimals: the nanoseconds of more than 292 years overflow a bigint, an error */
    protected override nanosecondsOfDatabaseTicks(ticks: string, tick: bigint): string {
        return '(cast(' + ticks + ' as decimal(38)) * ' + tick + ')'
    }
    protected override differenceDivision(d: PlainTemporalDifferenceSql, dividend: string, divisor: string): string {
        // In nanoseconds, a division of decimals, which keeps a fraction: truncated
        return d.inNanoseconds ? 'round(' + dividend + ' / ' + divisor + ', 0, 1)' : this.truncatedDivision(dividend, divisor)
    }
    /** Of dates and times, in decimals: the nanoseconds of more than 292 years overflow a bigint, an error */
    protected override nanosecondsOfDifference(ticks: string, d: PlainTemporalDifferenceSql): string {
        return d.fields === 'timestamp' ? 'cast(' + ticks + ' as decimal(38)) * ' + d.tick : super.nanosecondsOfDifference(ticks, d)
    }
    protected override withWholeTime(
        context: SqlBuildContext,
        valueSource: SqlPart,
        given: PlainTemporalConstantFields,
        _fields: 'time' | 'timestamp',
    ): string {
        return 'dateadd(second, ' + this.withSeconds(context, valueSource, given) + ', ' + this.appendSql(valueSource, context, false) + ')'
    }
    protected override durationTextFunctionName(): string {
        // A function of the user is called with its schema
        return 'dbo.tsq_duration_text'
    }
    protected override textFirstCharacter(text: string): string {
        return 'substring(' + text + ', 1, 1)'
    }
    protected override textFromSecondCharacter(text: string): string {
        return 'substring(' + text + ', 2, 100)'
    }
    protected override textWithMinus(text: string): string {
        return "'-' + " + text
    }
    protected override durationAddFunctionName(): string {
        return 'dbo.tsq_duration_add'
    }
    protected override durationTotalFunctionName(): string {
        return 'dbo.tsq_duration_total'
    }
    protected override durationSumFunctionName(): string {
        return 'dbo.tsq_duration_sum'
    }
    protected override durationTotalOfFunctionName(): string {
        return 'dbo.tsq_duration_total_of'
    }
    protected override roundToFunction(value: string, step: string, mode: string): string {
        // A function of the user is called with its schema
        return 'dbo.tsq_round_to(' + value + ', ' + step + ", '" + mode + "')"
    }
    protected override dayInMonthOrErrorSql(context: SqlBuildContext, valueSource: SqlPart, months: string): string {
        return 'dbo.tsq_day_in_month_or_error(' + this.appendSql(valueSource, context, this.isConstOperand(valueSource)) + ', ' + months + ')'
    }
    protected override utcOfEpochFunctionName(): string | undefined {
        return 'dbo.tsq_utc_of_epoch'
    }
    protected override dateWithFunction(context: SqlBuildContext, valueSource: SqlPart, fields: string): string {
        return 'dbo.tsq_date_with(' + this.appendSql(valueSource, context, this.isConstOperand(valueSource)) + ', ' + fields + ')'
    }
    protected override durationNegatedFunctionName(): string {
        return 'dbo.tsq_duration_negated'
    }
    protected override durationRoundOfFunctionName(): string {
        return 'dbo.tsq_duration_round_of'
    }
    /** A step of hundreds of nanoseconds, the ticks SQL Server keeps; a step of nanoseconds is rounded inline */
    protected override dateTimeRoundFunctionName(tick: bigint): string | undefined {
        return tick === 100n ? 'dbo.tsq_datetime_round' : undefined
    }
    protected override durationRoundOfOperand(context: SqlBuildContext, valueSource: SqlPart): string {
        // Its date and time in UTC, as its parts are given (see appendDateTimeInUtc)
        const operand = super.durationRoundOfOperand(context, valueSource)
        return this.mayHaveAnOffset(valueSource) ? 'switchoffset(' + operand + ", '+00:00')" : operand
    }
    protected override durationRoundFunctionName(): string {
        return 'dbo.tsq_duration_round'
    }
    protected override daysBetween(_context: SqlBuildContext, to: string, from: string): string {
        return 'datediff(day, ' + from + ', ' + to + ')'
    }
    protected override addDaysToDate(_context: SqlBuildContext, date: string, days: string): string {
        return 'dateadd(day, ' + days + ', ' + date + ')'
    }
    // The time of the day and the date of a value, in UTC as its other parts (see appendDateTimeInUtc)
    protected override nanosecondsSinceMidnight(context: SqlBuildContext, valueSource: SqlPart): string {
        return "datediff_big(nanosecond, cast('00:00' as time), cast(" + this.appendDateTimeInUtc(context, valueSource) + ' as time))'
    }
    protected override dateOfValue(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(' + this.appendDateTimeInUtc(context, valueSource) + ' as date)'
    }
    protected override timeOfNanoseconds(_context: SqlBuildContext, nanoseconds: string): string {
        return 'dateadd(nanosecond, (' + nanoseconds + ') % 1000000000, dateadd(second, (' + nanoseconds + ") / 1000000000 % 86400, cast('00:00' as time(7))))"
    }
    protected override dateTimeOfNanoseconds(_context: SqlBuildContext, date: string, nanoseconds: string): string {
        return 'dateadd(nanosecond, (' + nanoseconds + ') % 1000000000, dateadd(second, (' + nanoseconds + ') / 1000000000, cast(' + date + ' as datetime2)))'
    }
    /** A time(7) and a datetime2(7) keep 100 nanoseconds */
    protected override temporalTick(): bigint {
        return 100n
    }
    protected override differenceTotal(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        if (this.libraryFunctionsInstalled() && d.fields === 'timestamp') {
            // The days of the dates and the time of the times of the day, each value written once
            return 'dbo.tsq_ticks_between(' + this.dateTimeFunctionOperand(context, d.one) + ', ' + this.dateTimeFunctionOperand(context, d.two) + ')'
        }
        return super.differenceTotal(context, d)
    }
    protected override differenceTime(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        // The nanoseconds from one time of the day to the other, less than a day: a bigint
        return (
            '(datediff_big(nanosecond, cast(' +
            this.appendDateTimeInUtc(context, d.one) +
            ' as time), cast(' +
            this.appendDateTimeInUtc(context, d.two) +
            ' as time)) / 100)'
        )
    }
    /** A date and time as a function of the library takes it whole, a datetime2: in UTC, as its parts (see appendDateTimeInUtc) */
    protected override dateTimeFunctionOperand(context: SqlBuildContext, valueSource: SqlPart): string {
        return this.appendDateTimeInUtc(context, valueSource)
    }
    protected override ticksSinceMidnight(context: SqlBuildContext, valueSource: SqlPart): string {
        return "(datediff_big(nanosecond, cast('00:00' as time), cast(" + this.appendDateTimeInUtc(context, valueSource) + ' as time)) / 100)'
    }
    protected override timeOfDatabaseTicks(_context: SqlBuildContext, ticks: string): string {
        if (this.libraryFunctionsInstalled()) {
            return 'dbo.tsq_time_of_ticks(' + ticks + ')'
        }
        return 'dateadd(nanosecond, (' + ticks + ') % 10000000 * 100, dateadd(second, (' + ticks + ") / 10000000 % 86400, cast('00:00' as time(7))))"
    }
    protected override dateTimeOfDatabaseTicks(_context: SqlBuildContext, date: string, ticks: string): string {
        if (this.libraryFunctionsInstalled()) {
            return 'dbo.tsq_datetime_of_ticks(' + date + ', ' + ticks + ')'
        }
        return 'dateadd(nanosecond, (' + ticks + ') % 10000000 * 100, dateadd(second, (' + ticks + ') / 10000000, cast(' + date + ' as datetime2)))'
    }
    protected override validDayOrError(_context: SqlBuildContext, year: string, month: string, day: string): string {
        return 'day(datefromparts(' + year + ', ' + month + ', ' + day + '))'
    }
    protected override shiftDays(_context: SqlBuildContext, value: string, days: string): string {
        return 'dateadd(day, ' + days + ', ' + value + ')'
    }
    protected override valueOrErrorWhen(context: SqlBuildContext, value: string, condition: string, fields: 'date' | 'time' | 'timestamp'): string {
        if (fields !== 'time') {
            return super.valueOrErrorWhen(context, value, condition, fields)
        }
        // dateadd takes no days on a time: no second
        const day = 'case when ' + condition + ' then 29 else 28 end'
        return 'dateadd(second, ' + this.validDayOrError(context, '2001', '2', day) + ' - 28, ' + value + ')'
    }
    protected override epochDate(): string {
        return "cast('1970-01-01' as date)"
    }
    /** The type of the database of an operand, by the SQL data type of its column (withSqlDataType), if it says it */
    private nativeSqlDataTypeOfOperand(operand: SqlPart): string | undefined {
        const sqlDataType = operand instanceof ValueSourceNode ? sqlDataTypeOf(classOf(operand.valueSource)) : undefined
        return sqlDataType === undefined ? undefined : this.connectionConfiguration.nativeSqlDataTypeOf(sqlDataType)
    }
    override toPlainDateTimeAt(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        // A time as a datetime2 is on 1900-01-01 (the day 0): the days from it to the date are added to it
        return (
            'dateadd(day, datediff(day, 0, ' +
            this.appendSql(valueSource, context, false) +
            '), cast(' +
            this.appendPlainTimeOperand(context, value) +
            ' as datetime2))'
        )
    }
    override monthFromZero(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(month, ' + this.appendDateTimeInUtc(context, valueSource) + ') - 1'
    }
    override dayOfWeekFromSunday(context: SqlBuildContext, valueSource: SqlPart): string {
        // `getDay()` gives 0 for Sunday as JavaScript; `datepart(weekday, …)` counts from `SET DATEFIRST`, which `SET
        // LANGUAGE` changes: rebased on `@@DATEFIRST`
        return '(datepart(weekday, ' + this.appendDateTimeInUtc(context, valueSource) + ') + @@datefirst - 1) % 7'
    }
    override hour(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(hour, ' + this.appendDateTimeInUtc(context, valueSource) + ')'
    }
    override minute(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(minute, ' + this.appendDateTimeInUtc(context, valueSource) + ')'
    }
    /**
     * The value of a getter of a part that an offset changes. A localDateTime may be held in a datetimeoffset, whose
     * datepart gives the parts of the offset it was stored with: switchoffset to +00:00 gives the parts of its instant,
     * as the getUTC… methods of the Date read. A datetime2, datetime or smalldatetime is converted with +00:00, no zone
     * of a session (SQL Server has none) takes part, and the digits stay. A localDate or a localTime has no offset, and
     * the seconds and milliseconds don't depend on one (offsets are whole minutes): they are written as they are
     */
    private appendDateTimeInUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.mayHaveAnOffset(valueSource)) {
            return 'switchoffset(' + this.appendSql(valueSource, context, false) + ", '+00:00')"
        }
        return this.appendSql(valueSource, context, false)
    }
    /**
     * Whether a value of a date and time may be a datetimeoffset, taken to UTC where it is used: not an instant the query
     * computes, nor the date and time of an instant, which are already a datetime2 of the wall clock in UTC, nor a value
     * sent, which is sent in UTC, nor a column declared without zone (a datetime2, a datetime, a smalldatetime)
     */
    private mayHaveAnOffset(valueSource: SqlPart): boolean {
        if (!(valueSource instanceof ValueSourceNode)) {
            return false
        }
        const nodeValueSource = valueSource.valueSource
        return (
            isLocalDateTimeValueSource(nodeValueSource) &&
            !nodeValueSource.isConstValue() &&
            !this.isDateTime2InUtc(valueSource) &&
            !this.isDeclaredWithoutZone(valueSource)
        )
    }
    override second(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(second, ' + this.appendSql(valueSource, context, false) + ')'
    }
    override millisecond(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(millisecond, ' + this.appendSql(valueSource, context, false) + ')'
    }
    override buildCallProcedure(context: SqlBuildContext, functionName: string, functionParams: readonly AnyValueSource[]): string {
        let result = 'exec ' + this.escape(functionName, false, true)
        for (let i = 0, length = functionParams.length; i < length; i++) {
            result += (i === 0 ? ' ' : ', ') + this.appendSql(nodeOf(functionParams[i]!), context, false)
        }

        return result
    }
    override stringConcat(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        // STRING_AGG rejects an NVARCHAR(MAX) separator, the type mssql sends a string with: the separator is a literal
        if (separator === undefined || separator === null) {
            return 'string_agg(' + this.appendSqlMaybeUuidText(value, context) + ", ',')"
        } else if (separator === '') {
            return 'string_agg(' + this.appendSqlMaybeUuidText(value, context) + ", '')"
        } else {
            return 'string_agg(' + this.appendSqlMaybeUuidText(value, context) + ', ' + this.appendUnsafeLiteralValue(separator, context) + ')'
        }
    }
    override stringConcatDistinct(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return 'string_agg(distinct ' + this.appendSqlMaybeUuidText(value, context) + ", ',')"
        } else if (separator === '') {
            return 'string_agg(distinct ' + this.appendSqlMaybeUuidText(value, context) + ", '')"
        } else {
            return 'string_agg(distinct ' + this.appendSqlMaybeUuidText(value, context) + ', ' + this.appendUnsafeLiteralValue(separator, context) + ')'
        }
    }
    protected override appendSubstrText(valueSource: SqlPart, context: SqlBuildContext): string {
        return this.appendSqlMaybeUuidText(valueSource, context)
    }
    // A negative count of a substring or a left is an error
    protected override appendSubstrCount(count: unknown, context: SqlBuildContext): string {
        return this.appendSubstrCountNotNegative(count, context)
    }
    protected override appendSubstrFrom(context: SqlBuildContext, valueSource: SqlPart, start: unknown, count: unknown): string {
        const toEnd = this.connectionConfiguration.compatibilityVersion >= 17_000_000 ? ')' : ', 2147483647)'
        return (
            'substring(' +
            this.appendSubstrText(valueSource, context) +
            ', ' +
            this.appendIndexParenthesis(start, context) +
            ' + 1' +
            (count === undefined ? toEnd : ', ' + this.appendSubstrCount(count, context) + ')')
        )
    }
    // A start before the text takes the part of the count that is in it
    private substringOfIndexes(context: SqlBuildContext, valueSource: SqlPart, start: unknown, end: unknown): string {
        return (
            'substring(' +
            this.appendSubstrText(valueSource, context) +
            ', case when ' +
            this.appendIndexParenthesis(start, context) +
            ' < ' +
            this.appendIndexParenthesis(end, context) +
            ' then ' +
            this.appendIndex(start, context) +
            ' else ' +
            this.appendIndex(end, context) +
            ' end + 1, abs(' +
            this.appendIndexParenthesis(start, context) +
            ' - ' +
            this.appendIndexParenthesis(end, context) +
            '))'
        )
    }
    override substrToEnd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        value = this.knownIndexOf(value)
        if (this.isValueOfTheQuery(value)) {
            return this.substrComputed(context, valueSource, value, undefined)
        }
        if (typeof value === 'number' && value < 0) {
            // `substring()` has no negative-start semantics at all on this dialect — it just
            // reads a negative start as 1. `right()` is exactly `String.prototype.substr`'s
            // negative start, out-of-range clamp included, and it needs no version gate.
            return this.rightOf(this.appendSqlMaybeUuidText(valueSource, context), value, context)
        }
        if (this.connectionConfiguration.compatibilityVersion >= 17_000_000) {
            if (typeof value === 'number') {
                return (
                    'substring(' +
                    this.appendSqlMaybeUuidText(valueSource, context) +
                    ', ' +
                    this.appendValue(value + 1, context, registeredDataType('int'), false) +
                    ')'
                )
            } else {
                return (
                    'substring(' +
                    this.appendSqlMaybeUuidText(valueSource, context) +
                    ', ' +
                    this.appendValueParenthesis(value, context, registeredDataType('int'), false) +
                    ' + 1)'
                )
            }
        }
        // Before 2025 `substring()` has no form of 2 arguments: "to the end" is a max-int length. `len(x) - value` would
        // drop the trailing blanks (len ignores them) and go negative past the end, which SQL Server rejects
        if (typeof value === 'number') {
            return (
                'substring(' +
                this.appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this.appendValue(value + 1, context, registeredDataType('int'), false) +
                ', 2147483647)'
            )
        } else {
            return (
                'substring(' +
                this.appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this.appendValueParenthesis(value, context, registeredDataType('int'), false) +
                ' + 1, 2147483647)'
            )
        }
    }
    override substringToEnd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        // `String.prototype.substring` clamps a negative index to 0 rather than counting from
        // the end, so the clamp lands before the `+ 1` and the SQL is a plain start-of-string.
        value = this.knownIndexOf(value)
        if (typeof value === 'number' && value < 0) {
            value = 0
        }
        if (this.connectionConfiguration.compatibilityVersion >= 17_000_000) {
            if (typeof value === 'number') {
                return (
                    'substring(' +
                    this.appendSqlMaybeUuidText(valueSource, context) +
                    ', ' +
                    this.appendValue(value + 1, context, registeredDataType('int'), false) +
                    ')'
                )
            } else {
                return (
                    'substring(' +
                    this.appendSqlMaybeUuidText(valueSource, context) +
                    ', ' +
                    this.appendValueParenthesis(value, context, registeredDataType('int'), false) +
                    ' + 1)'
                )
            }
        }
        // Before 2025 `substring()` has no form of 2 arguments: "to the end" is a max-int length. `len(x) - value` would
        // drop the trailing blanks (len ignores them) and go negative past the end, which SQL Server rejects
        if (typeof value === 'number') {
            return (
                'substring(' +
                this.appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this.appendValue(value + 1, context, registeredDataType('int'), false) +
                ', 2147483647)'
            )
        } else {
            return (
                'substring(' +
                this.appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this.appendValueParenthesis(value, context, registeredDataType('int'), false) +
                ' + 1, 2147483647)'
            )
        }
    }
    override substr(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, _typeClass: DataTypeClass): string {
        value = this.knownIndexOf(value)
        value2 = this.clampSubstrCount(value2)
        if (this.isValueOfTheQuery(value)) {
            return this.substrComputed(context, valueSource, value, value2)
        }
        if (typeof value === 'number' && value < 0) {
            return (
                'left(' + this.rightOf(this.appendSqlMaybeUuidText(valueSource, context), value, context) + ', ' + this.appendSubstrCount(value2, context) + ')'
            )
        }
        if (typeof value === 'number') {
            return (
                'substring(' +
                this.appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this.appendValue(value + 1, context, registeredDataType('int'), false) +
                ', ' +
                this.appendSubstrCount(value2, context) +
                ')'
            )
        } else {
            return (
                'substring(' +
                this.appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this.appendValueParenthesis(value, context, registeredDataType('int'), false) +
                ' + 1, ' +
                this.appendValue(value2, context, registeredDataType('int'), false) +
                ')'
            )
        }
    }
    override substring(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, _typeClass: DataTypeClass): string {
        value = this.knownIndexOf(value)
        value2 = this.knownIndexOf(value2)
        if (typeof value === 'number' && typeof value2 === 'number') {
            // `String.prototype.substring` clamps both indexes to 0 and SWAPS them when
            // start > end, so `substring(2, 0)` is a legal call meaning `substring(0, 2)`.
            const [start, end] = this.clampAndOrderSubstringBounds(value, value2)
            return (
                'substring(' +
                this.appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this.appendValue(start + 1, context, registeredDataType('int'), false) +
                ', ' +
                this.appendValue(end - start, context, registeredDataType('int'), false) +
                ')'
            )
        }
        if (this.isValueOfTheQuery(value) || this.isValueOfTheQuery(value2)) {
            value = typeof value === 'number' && value < 0 ? 0 : value
            value2 = typeof value2 === 'number' && value2 < 0 ? 0 : value2
            if (value === 0 || value2 === 0) {
                // From the start to the other one, whichever it is
                return (
                    'substring(' + this.appendSubstrText(valueSource, context) + ', 1, ' + this.appendSubstrCount(value === 0 ? value2 : value, context) + ')'
                )
            }
            return this.substringOfIndexes(context, valueSource, value, value2)
        }
        // A constant null
        return (
            'substring(' +
            this.appendSqlMaybeUuidText(valueSource, context) +
            ', ' +
            this.appendValueParenthesis(value, context, registeredDataType('int'), false) +
            ' + 1, ' +
            this.appendValue(value2, context, registeredDataType('int'), false) +
            ' - ' +
            this.appendValue(value, context, registeredDataType('int'), false) +
            ')'
        )
    }
    // SQL Server truncates a fractional scale of round, and its round always takes the scale
    protected override roundnTruncatesTheScale(): boolean {
        return true
    }
    protected override appendRoundToInteger(sql: string): string {
        return 'round(' + sql + ', 0)'
    }
    /**
     * The inline aggregated array of a select of objects is the select itself with `for json path`, whose columns are
     * the leaves, converted in place (`isSelectOfAggregatedArrayValues`). A converted leaf can't be one of its columns
     * when the select would compare or order the converted value instead of the value: a leaf whose conversion doesn't
     * compare like the value (`needsTheValueOfAggregatedArrayValueToCompare`), or one whose conversion doesn't order
     * like the value (`needsTheValueOfAggregatedArrayValueToOrder`) named by the order by. The leaves are then written
     * by the library, over the select wrapped when it needs it
     */
    private isForJsonPathAggregatedArray(query: SelectData): boolean {
        return !!query.asInlineAggregatedArrayValue && !query.oneColumn && query.type === 'plain' && !this.hasAggregatedArrayValueNeedingTheValue(query)
    }
    private hasAggregatedArrayValueNeedingTheValue(query: SelectData): boolean {
        const columns: FlatQueryColumns = {}
        flattenQueryColumns(query.columns, columns, '')
        for (const property in columns) {
            if (this.needsTheValueOfAggregatedArrayValueToCompare(columns[property]!)) {
                return true
            }
        }
        const orderBy = query.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const entry = orderBy[i]!
                const column = typeof entry.expression === 'string' ? columns[entry.expression] : undefined
                if (column && this.needsTheValueOfAggregatedArrayValueToOrder(column)) {
                    return true
                }
            }
        }
        return false
    }
    protected override isSelectOfAggregatedArrayValues(query: SelectData): boolean {
        return this.isForJsonPathAggregatedArray(query)
    }
    protected override buildSelectAsAggregatedArray(query: SelectData, _context: SqlBuildContext): string {
        if (this.isForJsonPathAggregatedArray(query)) {
            return ' for json path'
        }
        return ''
    }
    protected override needsAggregateArrayColumnsTransformation(query: SelectData, _context: SqlBuildContext): boolean {
        if (!query.asInlineAggregatedArrayValue) {
            return false
        }
        return !this.isForJsonPathAggregatedArray(query)
    }
    // Its object is already built with `for json path`, without a wrapping select
    protected override supportAggregateArrayOfOneRow(): boolean {
        return false
    }
    protected override needsAggregateArrayWrapper(query: SelectData, context: SqlBuildContext): boolean {
        if (this.isForJsonPathAggregatedArray(query)) {
            return false
        }
        return super.needsAggregateArrayWrapper(query, context)
    }
    protected override appendAggregateArrayWrapperBegin(query: SelectData, context: SqlBuildContext, aggregateId: number): string {
        if (query.type === 'compound' && !query.oneColumn) {
            const columns = query.columns
            let requireComma = false
            let result = ''
            for (const property in columns) {
                if (requireComma) {
                    result += ', '
                }
                // Over the compound, whose arms compare the values: a converted leaf is a text, a string for FOR JSON
                const column = columns[property]!
                const leaf = 'a_' + aggregateId + '_.' + this.escape(property, true)
                result += isValueSource(column) ? this.appendAggregatedArrayValueProjection(column, leaf, context, true) : leaf
                if (property) {
                    result += ' as ' + this.appendColumnAlias(property, context)
                }
                requireComma = true
            }
            return 'select ' + result + ' from ('
        }
        return super.appendAggregateArrayWrapperBegin(query, context, aggregateId)
    }
    protected override appendAggregateArrayWrapperEnd(query: SelectData, context: SqlBuildContext, aggregateId: number): string {
        if (query.type === 'compound' && !query.oneColumn) {
            let result = ')'
            if (this.supportTableAliasWithAs()) {
                result += ' as '
            } else {
                result += ' '
            }
            result += 'a_' + aggregateId + '_'
            if (query.orderBy && query.orderBy.length > 0) {
                // The order by of the compound, inside the derived table, chooses the rows of its offset and fetch, but
                // doesn't order the select that reads it: the JSON is written in the order of this select
                const oldSafeTableOrView = context.safeTableOrView
                const oldOrderByOnWrapper = context.orderByOnWrapper
                this.setSafeTableOrView(context, undefined)
                context.orderByOnWrapper = true
                result += this.buildSelectOrderBy(query, context)
                context.orderByOnWrapper = oldOrderByOnWrapper
                this.setSafeTableOrView(context, oldSafeTableOrView)
            }
            result += ' for json path'
            return result
        }
        return super.appendAggregateArrayWrapperEnd(query, context, aggregateId)
    }
    private usesJsonAggregatesWhenPossible(): boolean {
        return this.connectionConfiguration.compatibilityVersion >= 17_000_000
    }
    protected override appendAggregateArrayColumns(
        aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource,
        aggregatedArrayDistinct: boolean,
        context: SqlBuildContext,
        _query: SelectData | undefined,
    ): string {
        if (this.usesJsonAggregatesWhenPossible() && !aggregatedArrayDistinct) {
            if (isValueSource(aggregatedArrayColumns)) {
                return (
                    'json_arrayagg(' +
                    this.appendAggregatedArrayValueProjection(aggregatedArrayColumns, this.appendSql(nodeOf(aggregatedArrayColumns), context, false), context) +
                    ' null on null)'
                )
            }
            const columns: FlatQueryColumns = {}
            flattenQueryColumns(aggregatedArrayColumns, columns, '')
            let jsonObject = ''
            for (const prop in columns) {
                if (jsonObject) {
                    jsonObject += ', '
                }
                jsonObject +=
                    this.appendUnsafeLiteralValue(prop, context) +
                    ':' +
                    this.appendAggregatedArrayValueProjection(columns[prop]!, this.appendSql(nodeOf(columns[prop]!), context, false), context)
            }
            return 'json_arrayagg(json_object(' + jsonObject + '))'
        }
        // STRING_AGG and JSON_ARRAYAGG take no DISTINCT on SQL Server: it is written anyway, and the database gives the
        // error (the library doesn't pre-empt it)
        const distinct = aggregatedArrayDistinct ? 'distinct ' : ''
        if (isValueSource(aggregatedArrayColumns)) {
            return "concat('[', string_agg(" + distinct + this.appendJsonValueForAggregate(aggregatedArrayColumns, context) + ", ','), ']')"
        } else {
            const columns: FlatQueryColumns = {}
            flattenQueryColumns(aggregatedArrayColumns, columns, '')

            let result = ''
            for (const prop in columns) {
                if (result) {
                    result +=
                        ', ' +
                        this.appendUnsafeLiteralValue(', ' + JSON.stringify(prop) + ': ', context) +
                        ', ' +
                        this.appendJsonValueForAggregate(columns[prop]!, context)
                } else {
                    result +=
                        this.appendUnsafeLiteralValue(JSON.stringify(prop) + ': ', context) + ', ' + this.appendJsonValueForAggregate(columns[prop]!, context)
                }
            }

            return `concat('[', string_agg(` + distinct + `concat('{', ` + result + `, '}'), ','), ']')`
        }
    }
    private appendJsonValueForAggregate(valueSource: AnyValueSource, context: SqlBuildContext): string {
        return this.appendJsonValue(valueSource, this.appendSql(nodeOf(valueSource), context, false), context)
    }
    /** A leaf of the JSON written by the library, as JSON text: `sql` is the value */
    private appendJsonValue(valueSource: AnyValueSource, sql: string, context: SqlBuildContext): string {
        const nodeValueSource = asNodeValueSource(valueSource)
        // What the value is, by the SQL data type of its data type
        const typeClass = classOf(nodeValueSource)
        const sqlDataType = typeClass.sqlDataType
        const family = sqlDataType?.family
        // The one declared (the column's), which says a money
        const declaredSqlDataType = sqlDataTypeOf(typeClass)

        let result: string

        const converted = this.isConvertedAggregatedArrayValue(valueSource) ? this.appendAggregatedArrayValueProjection(valueSource, sql, context) : undefined
        const adapterContext = this.typeAdapterContextOf(undefined)
        if (converted !== undefined && adapterContext.projectsAJsonNumber && sqlFamilyOf(adapterContext.requestedType) === 'approximate numeric') {
            // The text of every digit of a float the connection gives (style 3) is a JSON number: written as it is. A type
            // adapter that converts it to another type says so with the type it requests, and its text goes as a string
            result = converted
        } else if (converted !== undefined) {
            // The text of the type adapter (or of the connection), as a JSON string
            result = 'convert(nvarchar(max), ' + converted + ')'
            result = 'string_escape(' + result + ", 'json')"
            result = `'"' + ` + result + ` + '"'`
        } else if (
            declaredSqlDataType?.family === 'money' &&
            (family === 'exact numeric' || family === 'approximate numeric') &&
            sqlDataTypeDescribes(declaredSqlDataType, typeClass)
        ) {
            // A money with its 4 decimals (style 2; without a style, SQL Server writes 2): as a text for an exact
            // number, as a JSON number for a double
            result = family === 'exact numeric' ? `'"' + convert(nvarchar(41), ` + sql + `, 2) + '"'` : 'convert(nvarchar(41), ' + sql + ', 2)'
        } else if (
            family === 'boolean' ||
            (family === 'exact numeric' && sqlDataType.scale === 0 && sqlDataType.bytes !== undefined && sqlDataType.bytes <= 4)
        ) {
            // A number leaf is converted with room for any decimal(38): 38 digits, the sign, the point and a leading
            // zero. The length-less convert defaults to nvarchar(30), and a number of the user mapped to a wide
            // decimal column overflows it
            result = 'convert(nvarchar(41), ' + sql + ')'
        } else if (family === 'approximate numeric') {
            // A convert of a float without a style keeps 6 significant digits; style 3 gives it back exactly, in
            // scientific notation, a valid JSON number
            result = 'convert(nvarchar(41), ' + sql + ', 3)'
        } else if (family === 'exact numeric') {
            // An exact number wider than a number of JavaScript (a bigint, a decimal) goes as its text, every digit
            result = `'"' + convert(nvarchar(41), ` + sql + `) + '"'`
        } else if (family === 'uuid') {
            // A uniqueidentifier's text form is 36 chars; the length-less
            // convert defaults to nvarchar(30) and overflows. nvarchar(36)
            // matches the upper-cased representation native FOR JSON emits.
            result = `'"' + convert(nvarchar(36), ` + sql + `) + '"'`
        } else if (family === 'character string' || isJsonDocumentSql(typeClass) || isZonedDateTimeClass(typeClass)) {
            // A zoned date and time is kept as its RFC 9557 text
            // Strings are unbounded; the length-less convert defaults to
            // nvarchar(30) and truncates. nvarchar(max) preserves the value.
            result = 'convert(nvarchar(max), ' + sql + ')'
            result = 'string_escape(' + result + ", 'json')"
            result = `'"' + ` + result + ` + '"'`
        } else if (temporalFieldsOf(typeClass) !== undefined) {
            result = 'convert(nvarchar, ' + sql + ', 127)'
            result = `'"' + ` + result + ` + '"'`
        } else {
            result = 'convert(nvarchar(max), ' + sql + ')'
            result = 'string_escape(' + result + ", 'json')"
            result = `'"' + ` + result + ` + '"'`
        }

        if (this.isOptionalValue(nodeValueSource[impl])) {
            result = `isnull(` + result + `, 'null')`
        }

        return result
    }
    protected override appendAggregateArrayWrappedColumns(
        aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource,
        context: SqlBuildContext,
        aggregateId: number,
    ): string {
        if (this.usesJsonAggregatesWhenPossible()) {
            if (isValueSource(aggregatedArrayColumns)) {
                return (
                    'json_arrayagg(' +
                    this.appendAggregatedArrayValueProjection(aggregatedArrayColumns, 'a_' + aggregateId + '_.' + this.escape('result', true), context, true) +
                    ' null on null)'
                )
            }
            const columns: FlatQueryColumns = {}
            flattenQueryColumns(aggregatedArrayColumns, columns, '')
            let jsonObject = ''
            for (const prop in columns) {
                if (jsonObject) {
                    jsonObject += ', '
                }
                jsonObject +=
                    this.appendUnsafeLiteralValue(prop, context) +
                    ':' +
                    this.appendAggregatedArrayValueProjection(columns[prop]!, 'a_' + aggregateId + '_.' + this.escape(prop, true), context, true)
            }
            return 'json_arrayagg(json_object(' + jsonObject + '))'
        }
        if (isValueSource(aggregatedArrayColumns)) {
            return "concat('[', string_agg(" + this.appendJsonValueForWrappedAggregate('result', aggregatedArrayColumns, context, aggregateId) + ", ','), ']')"
        } else {
            const columns: FlatQueryColumns = {}
            flattenQueryColumns(aggregatedArrayColumns, columns, '')

            let result = ''
            for (const prop in columns) {
                if (result) {
                    result +=
                        ', ' +
                        this.appendUnsafeLiteralValue(', ' + JSON.stringify(prop) + ': ', context) +
                        ', ' +
                        this.appendJsonValueForWrappedAggregate(prop, columns[prop]!, context, aggregateId)
                } else {
                    result +=
                        this.appendUnsafeLiteralValue(JSON.stringify(prop) + ': ', context) +
                        ', ' +
                        this.appendJsonValueForWrappedAggregate(prop, columns[prop]!, context, aggregateId)
                }
            }

            return `concat('[', string_agg(concat('{', ` + result + `, '}'), ','), ']')`
        }
    }
    private appendJsonValueForWrappedAggregate(prop: string, valueSource: AnyValueSource, context: SqlBuildContext, aggregateId: number): string {
        return this.appendJsonValue(valueSource, 'a_' + aggregateId + '_.' + this.escape(prop, true), context)
    }
    protected override appendFragmentParam(value: SqlPart, context: SqlBuildContext): string {
        if (isUuidText(value)) {
            // The SQL around it is the user's: the text of the uuid is written as it leaves the database
            return this.uuidAsText(this.appendConditionSql(value, context, false))
        }
        return this.appendConditionSql(value, context, false)
    }
    protected override appendRawFragmentParam(value: SqlPart, context: SqlBuildContext): string {
        if (isUuidText(value)) {
            return this.uuidAsText(this.appendSql(value, context, false))
        }
        return this.appendSql(value, context, false)
    }
}
