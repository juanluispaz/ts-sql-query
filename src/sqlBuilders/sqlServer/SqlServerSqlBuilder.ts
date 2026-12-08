import { durationFieldsOf } from '../../nodes/durationOfFields.js'
import type { PlainTemporalConstantFields } from '../../typeSystem/temporalOptions/plainTemporalFields.js'
import type { SelectColumnSql, SqlBuildContext } from '../SqlBuildContext.js'
import { sqlServerOperationsThatNeedParenthesis } from './sqlServerOperationsThatNeedParenthesis.js'
import type { SelectData, InsertData, DeleteData, UpdateData, FlatQueryColumns, QueryColumns, WithValuesData, OrderByEntry } from '../SqlBuilder.js'
import { flattenQueryColumns, getQueryColumn } from '../../tables/queryColumns.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import { CustomBooleanTypeAdapter } from '../../typeAdapters/TypeAdapter.js'
import { AbstractSqlBuilder } from '../AbstractSqlBuilder.js'
import { endOfQuotedNamePart } from '../AbstractSqlBuilderCore.js'
import { ZonedTextInstantOperand, zonedTextInstantValue, type PlainTemporalDifferenceSql } from '../temporalSql.js'
import { type DBColumn, getColumnOfObject } from '../../tables/Column.js'
import { columnPathsOf } from '../../tables/columnPaths.js'
import type { TableLike } from '../../tables/TableOrViewLike.js'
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
import type { database } from '../../vocabulary/marks.js'
import { propertyOf } from '../../objects/plainObjects.js'

// A run of the characters of a name without quotes, with the dots between the parts of a name: `$`, the `#` of a
// temporary table (`#tmp`, `##global`) and the `@` of a variable (`@table`)
const unquotedNameRun = /[\p{L}\p{M}\p{N}_$#@.]+/uy
const collationName = /^[\p{L}\p{N}_$#]+$/u

export class SqlServerSqlBuilder extends AbstractSqlBuilder {
    declare [database]: 'sqlServer'
    protected override _operationsThatNeedParenthesis() {
        return sqlServerOperationsThatNeedParenthesis
    }
    protected override _appendGroupBySelectColumn(
        _entry: AnyValueSource,
        selectColumn: SelectColumnSql,
        _context: SqlBuildContext,
        _isOutermostQuery: boolean,
    ): string {
        // No alias nor position in a group by: the same SQL, with the same named parameters
        return selectColumn.sql
    }
    protected override _appendRawColumnName(column: DBColumn, context: SqlBuildContext): string {
        const nodeColumn = asDBColumnValueSource(column)
        const tableOrView = nodeColumn[impl].tableOrView
        if (tableOrViewImplOf(tableOrView).oldValues) {
            return 'deleted.' + this._escapedColumnName(nodeColumn)
        }
        return super._appendRawColumnName(column, context)
    }
    protected override _identifierOpenQuote(): string {
        return '['
    }
    protected override _identifierCloseQuote(): string {
        return ']'
    }
    // With QUOTED_IDENTIFIER on (the default) `"` quotes a name too
    protected override _endOfQuotedNamePart(identifier: string, i: number, alternativeQuotes: boolean): number {
        const end = super._endOfQuotedNamePart(identifier, i, alternativeQuotes)
        if (end >= 0 || !alternativeQuotes) {
            return end
        }
        return endOfQuotedNamePart(identifier, i, '"', '"')
    }
    override _isReservedKeyword(word: string): boolean {
        return isSqlServerReservedWord(word)
    }
    protected override _unquotedNameRun(): RegExp {
        return unquotedNameRun
    }
    protected override _unquotedCollationName(): RegExp {
        return collationName
    }
    override _nextSequenceValue(_context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass) {
        return 'next value for ' + this._escape(sequenceName, false)
    }
    override _currentSequenceValue(_context: SqlBuildContext, sequenceName: string, typeClass: DataTypeClass): string {
        // SQL Server has no `currval`: the catalog gives the current value as a `sql_variant`, which SQL Server doesn't
        // convert implicitly ("Implicit conversion from data type sql_variant to int is not allowed"): it is cast to the
        // data type the sequence was declared with
        return "cast((select current_value from sys.sequences where name = '" + sequenceName + "') as " + this._sqlServerSequenceValueType(typeClass) + ')'
    }
    private _sqlServerSequenceValueType(typeClass: DataTypeClass): string {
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
    protected override _trueValue(): string {
        return 'convert(bit, 1)'
    }
    protected override _falseValue(): string {
        return 'convert(bit, 0)'
    }
    protected override _trueValueForCondition(): string {
        return '(1=1)'
    }
    protected override _falseValueForCondition(): string {
        return '(0=1)'
    }
    override _appendSql(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (value instanceof ValueSourceNode && !(value instanceof ColumnNode)) {
            const nodeValueSource = value.valueSource
            if (isCondition(nodeValueSource)) {
                if (value.optionalType === 'required') {
                    return 'cast(case when ' + super._appendConditionSql(value, context, forceTypeCast) + ' then 1 else 0 end as bit)'
                } else {
                    return (
                        'cast(case when ' +
                        super._appendConditionSql(value, context, forceTypeCast) +
                        ' then 1 when not ' +
                        super._appendConditionSqlParenthesis(value, context, forceTypeCast) +
                        ' then 0 else null end as bit)'
                    )
                }
            }
        }
        return super._appendSql(value, context, forceTypeCast)
    }
    override _appendSelectColumnReferenceForCondition(column: AnyValueSource, context: SqlBuildContext): string {
        // The select list writes a boolean as a value (1 / 0), and the having must refer to that same expression
        // (the grouped one): it is compared with 1 to make it a condition, like _appendConditionSql does with a
        // boolean value. Only a reference to a column gets here: _appendConditionSql handles the other ones
        return '(' + this._appendSelectColumnReference(column, context) + ' = 1)'
    }
    protected override _appendConditionSql(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (value instanceof ValueSourceNode && !(value instanceof ColumnNode)) {
            const nodeValueSource = value.valueSource
            if (isBooleanValueSource(nodeValueSource) && !isCondition(nodeValueSource)) {
                // A bit used as a condition gets its `= 1` once here, over its value form (`_appendSql`): the condition
                // form of a const or a param is already `(@0 = 1)`, and `((@0 = 1) = 1)` is rejected
                const sql = this._appendSql(value, context, forceTypeCast)
                if (!sql) {
                    return sql
                } else if (sql === this._trueValue()) {
                    return this._trueValueForCondition()
                } else if (sql === this._falseValue()) {
                    return this._falseValueForCondition()
                } else {
                    return '(' + sql + ' = 1)'
                }
            }
        }
        return super._appendConditionSql(value, context, forceTypeCast)
    }
    private _isUuid(value: unknown): boolean {
        if (value instanceof ValueSourceNode) {
            const nodeValue = value.valueSource
            if (isUuidValueSource(nodeValue) || isUuidTextClass(classOf(nodeValue))) {
                return true
            }
        }
        return false
    }
    protected override _uuidTextKeepsTheUuidType(): boolean {
        return true
    }
    override _appendUuidTextAsText(sql: string): string {
        return this._uuidAsText(sql)
    }
    /**
     * The text of a uniqueidentifier that leaves the database as text (projected, concatenated, cut...) or is compared
     * as a text. SQL Server writes it in upper case: it is lowered, as the other databases give it, unless
     * `useUpperCaseUuid`. Where the case can't matter (the length, `lower`, `upper`, a comparison with an insensitive
     * collation) `_appendSqlMaybeUuid` converts it without `lower`.
     */
    private _uuidAsText(sql: string): string {
        if (this.connectionConfiguration.useUpperCaseUuid) {
            return 'convert(nvarchar(36), ' + sql + ')'
        }
        return 'lower(convert(nvarchar(36), ' + sql + '))'
    }
    override _lowerCaseUuidTextReceived(): boolean {
        return !this.connectionConfiguration.useUpperCaseUuid
    }
    private _appendSqlMaybeUuidText(value: SqlPart, context: SqlBuildContext): string {
        if (this._isUuid(value)) {
            return this._uuidAsText(this._appendSql(value, context, false))
        }
        return this._appendSql(value, context, false)
    }
    private _appendSqlMaybeUuidTextParenthesis(value: SqlPart, context: SqlBuildContext): string {
        if (this._isUuid(value)) {
            return this._uuidAsText(this._appendSql(value, context, false))
        }
        return this._appendSqlParenthesis(value, context, false)
    }
    private _appendValueMaybeUuidTextParenthesis(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        if (this._isUuid(value)) {
            return this._uuidAsText(this._appendValue(value, context, typeClass, false))
        }
        return this._appendValueParenthesis(value, context, typeClass, false)
    }
    private _appendSqlMaybeUuid(value: SqlPart, context: SqlBuildContext): string {
        if (this._isUuid(value)) {
            return 'convert(nvarchar(36), ' + this._appendSql(value, context, false) + ')'
        } else {
            return this._appendSql(value, context, false)
        }
    }
    private _appendSqlMaybeUuidParenthesis(value: SqlPart, context: SqlBuildContext): string {
        // SQL Server rejects `collate` on a `uniqueidentifier` ("Expression type uniqueidentifier is invalid for COLLATE
        // clause"): a uuid receiver is converted to nvarchar(36) first; `convert(...)` needs no parenthesis before it
        if (this._isUuid(value)) {
            return 'convert(nvarchar(36), ' + this._appendSql(value, context, false) + ')'
        }
        return this._appendSqlParenthesis(value, context, false)
    }
    private _appendValueMaybeUuidParenthesis(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        // Same as `_appendSqlMaybeUuidParenthesis`, but for a value operand that may be a raw
        // literal (routed through `_appendValue`) rather than a `SqlPart`.
        if (this._isUuid(value)) {
            return 'convert(nvarchar(36), ' + this._appendValue(value, context, typeClass, false) + ')'
        }
        return this._appendValueParenthesis(value, context, typeClass, false)
    }
    protected override _appendConditionParam(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (sqlFamilyOf(typeClass) === 'boolean') {
            if (value instanceof ColumnNode) {
                const typeAdapter = typeAdapterOfValueSource(value.column())
                if (typeAdapter instanceof CustomBooleanTypeAdapter) {
                    return '(' + this._appendRawColumnName(value.column(), context) + ' = ' + this._appendLiteralValue(typeAdapter.trueValue, context) + ')'
                }
            }
            return '(' + this._appendParam(value, context, typeClass, forceTypeCast) + ' = 1)'
        }
        return this._appendParam(value, context, typeClass, forceTypeCast)
    }
    override _appendColumnName(column: DBColumn, context: SqlBuildContext): string {
        const nodeColumn = asDBColumnValueSource(column)
        const typeAdapter = typeAdapterOfValueSource(nodeColumn)
        if (isBooleanValueSource(nodeColumn)) {
            if (typeAdapter instanceof CustomBooleanTypeAdapter) {
                if (nodeColumn[impl].optionalType === 'required') {
                    return (
                        'cast(case when ' +
                        this._appendRawColumnName(column, context) +
                        ' = ' +
                        this._appendLiteralValue(typeAdapter.trueValue, context) +
                        ' then 1 else 0 end as bit)'
                    )
                } else {
                    // A value that is neither its true nor its false value is false, as a where sees it; null stays null
                    return (
                        'cast(case when ' +
                        this._appendRawColumnName(column, context) +
                        ' = ' +
                        this._appendLiteralValue(typeAdapter.trueValue, context) +
                        ' then 1 when ' +
                        this._appendRawColumnName(column, context) +
                        ' <> ' +
                        this._appendLiteralValue(typeAdapter.trueValue, context) +
                        ' then 0 end as bit)'
                    )
                }
            }
        }

        return this._appendRawColumnName(column, context)
    }
    override _appendColumnNameForCondition(column: DBColumn, context: SqlBuildContext): string {
        const nodeColumn = asDBColumnValueSource(column)
        const typeAdapter = typeAdapterOfValueSource(nodeColumn)
        if (isBooleanValueSource(nodeColumn)) {
            if (typeAdapter instanceof CustomBooleanTypeAdapter) {
                return '(' + this._appendRawColumnName(column, context) + ' = ' + this._appendLiteralValue(typeAdapter.trueValue, context) + ')'
            } else {
                return '(' + this._appendRawColumnName(column, context) + ' = 1)'
            }
        }

        return this._appendRawColumnName(column, context)
    }
    // No `_inlineSelectAsValueForCondition` override: `_appendConditionSql` adds the `= 1` of a boolean select once, and
    // another one here gives `((<select>) = 1) = 1`, which SQL Server rejects (error 102)
    protected override _appendWithKeyword(_recursive: boolean): string {
        // SQL Server doesn't take the recursive keyword
        return 'with'
    }
    protected override _buildWithValues(withValues: WithValuesData, context: SqlBuildContext) {
        let result = this._escape(withValues.name, false)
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
                valueSql += this._appendSetValue(columnName, i, column, propertyOf(value, columnName), context)
            }
            valuesSql += '(' + valueSql + ')'
        }
        result += valuesSql
        result += ') as '
        result += this._escape(withValues.name, false)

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
            columns += this._appendColumnAlias(nodeColumn[impl].name, context)
        }
        result += '(' + columns + ')'
        result += ')'

        return result
    }
    protected override _wrapCompoundArm(arm: string, context: SqlBuildContext): string {
        return 'select * from (' + arm + ') _t_' + context.generateUnique() + '_'
    }
    protected override _buildSelectOrderBy(query: SelectData, context: SqlBuildContext): string {
        const result = super._buildSelectOrderBy(query, context)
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
    protected override _supportOrderByNullsFirstLast(): boolean {
        return false
    }
    protected override _appendOrderByNullsTerm(entry: OrderByEntry, nullCheck: string, query: SelectData, context: SqlBuildContext): string {
        return 'iif(' + this._appendOrderByNullCheckOperand(entry, query, context) + nullCheck + ', 1, 0)'
    }
    protected override _supportFetchWithoutOffset(): boolean {
        return false
    }
    protected override _needsOffsetToOrderSubquery(): boolean {
        // An order by in a derived table, a subquery or a CTE is rejected without top, offset or for xml (error 1033)
        return true
    }
    protected override _appendOrderByColumnExpression(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        // T-SQL does not resolve SELECT aliases inside scalar functions in
        // ORDER BY (only as bare references). When the entry is an alias
        // name, emit the underlying column expression instead.
        const expression = entry.expression
        if (typeof expression === 'string') {
            const column = getQueryColumn(query.columns, expression)
            if (!column) {
                return this._appendOrderByColumnAlias(entry, query, context)
            }
            return this._appendSql(nodeOf(column), context, false)
        }
        return this._appendOrderByColumnAlias(entry, query, context)
    }
    protected override _distinctOrdersOnlyBySelectedExpressions(): boolean {
        // Error 145: ORDER BY items must appear in the select list if SELECT DISTINCT is specified
        return true
    }
    protected override _supportOrderByColumnAliasInExpression(): boolean {
        // A name inside an order by expression is a column of the from, never an alias: `lower(<alias>)` is error 207
        return false
    }
    /**
     * The operand of the `iif(<operand> is null, …)` term of the nulls emulation: on a plain select the column of the
     * alias (a function in the order by can't refer to an alias of the select); over a wrapper (a compound, or
     * `_needsSelectOrderByWrap`) the alias, the only name there
     */
    private _appendOrderByNullCheckOperand(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        if (query.type === 'compound' || context.orderByOnWrapper) {
            return this._appendOrderByColumnAlias(entry, query, context)
        }
        const selectColumn = this._getOrderBySelectColumnWithParams(entry, query, context)
        if (selectColumn) {
            return this._appendOrderBySelectColumnWithParams(selectColumn, entry, query, context)
        }
        return this._appendOrderByColumnExpression(entry, query, context)
    }
    protected override _needsCompoundNullsEmulationOrderByWrap(query: SelectData): boolean {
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
    protected override _buildInsertOutput(query: InsertData, context: SqlBuildContext): string {
        const idColumn = query.idColumn
        if (idColumn) {
            this._setContainsInsertReturningClause(context, true)
            return ' output inserted.' + this._appendSql(nodeOf(idColumn), context, false)
        }

        const result = this._buildQueryOutput(query.columns, query.table, 'inserted', context)
        this._setContainsInsertReturningClause(context, !!result)
        return result
    }
    protected override _buildInsertReturning(_query: InsertData, _context: SqlBuildContext): string {
        return ''
    }
    protected override _usesUpdateOldValueInFrom(): boolean {
        return false
    }
    protected override _buildUpdateOutput(query: UpdateData, context: SqlBuildContext): string {
        return this._buildQueryOutput(query.columns, query.table, 'inserted', context)
    }
    protected override _buildUpdateReturning(_query: UpdateData, _context: SqlBuildContext): string {
        return ''
    }
    protected override _buildDeleteUsing(query: DeleteData, context: SqlBuildContext): string {
        const result = this._buildFromJoins(query.using, query.joins, undefined, context)
        if (result) {
            return ' from ' + result
        }
        return ''
    }
    protected override _buildDeleteOutput(query: DeleteData, context: SqlBuildContext): string {
        return this._buildQueryOutput(query.columns, query.table, 'deleted', context)
    }
    private _buildQueryOutput(queryColumns: QueryColumns | undefined, table: TableLike<NSource>, alias: string, context: SqlBuildContext): string {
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
            result += this._appendResultColumnProjection(columns[property]!, this._appendSql(nodeOf(columns[property]!), context, false), context)
            if (property) {
                result += ' as ' + this._appendResultColumnAlias(index, property, context)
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
    protected override _buildDeleteReturning(_query: DeleteData, _context: SqlBuildContext): string {
        return ''
    }
    override _isNull(context: SqlBuildContext, valueSource: SqlPart): string {
        if (valueSource instanceof ColumnNode) {
            // The null state lives in the stored column, not in the 0/1 expression a
            // CustomBooleanTypeAdapter column remaps to (which is never null for a
            // required adapter), so the null check must read the raw column name.
            return this._appendRawColumnName(valueSource.column(), context) + ' is null'
        } else if (valueSource instanceof ValueSourceNode) {
            const nodeValueSource = valueSource.valueSource
            if (isCondition(nodeValueSource)) {
                if (valueSource.optionalType === 'required') {
                    return this._falseValueForCondition()
                } else {
                    // A boolean value (0 or 1 of a column) used as a condition
                    return (
                        '(case when ' +
                        this._appendConditionSql(valueSource, context, false) +
                        ' then 0 when not ' +
                        this._appendConditionSqlParenthesis(valueSource, context, false) +
                        ' then 0 else 1 end = 1)'
                    )
                }
            }
        }
        return super._isNull(context, valueSource)
    }
    private _generalIsNull(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string {
        if (value instanceof SqlPart) {
            return this._isNull(context, value)
        }
        return this._appendValueParenthesis(value, context, typeClass, false) + ' is null'
    }
    override _isNotNull(context: SqlBuildContext, valueSource: SqlPart): string {
        if (valueSource instanceof ColumnNode) {
            return this._appendRawColumnName(valueSource.column(), context) + ' is not null'
        } else if (valueSource instanceof ValueSourceNode) {
            const nodeValueSource = valueSource.valueSource
            if (isCondition(nodeValueSource)) {
                if (valueSource.optionalType === 'required') {
                    return this._trueValueForCondition()
                } else {
                    // A boolean value (0 or 1 of a column) used as a condition
                    return (
                        '(case when ' +
                        this._appendConditionSql(valueSource, context, false) +
                        ' then 1 when not ' +
                        this._appendConditionSqlParenthesis(valueSource, context, false) +
                        ' then 1 else 0 end = 1)'
                    )
                }
            }
        }
        return super._isNotNull(context, valueSource)
    }
    private _generalIsNotNull(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string {
        if (value instanceof SqlPart) {
            return this._isNotNull(context, value)
        }
        return this._appendValueParenthesis(value, context, typeClass, false) + ' is not null'
    }
    override _is(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._is(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        const valueIsNull = this._isNullWhenSent(value, typeClass)
        const valueSourceIsNull = this._isNullWhenSent(valueSource, typeClass)
        const valueIsOptional = this._isOptionalValue(value)
        const valueSourceIsOptional = this._isOptionalValue(valueSource)

        if (valueIsNull) {
            return this._isNull(context, valueSource)
        }
        if (valueSourceIsNull) {
            // The value is null: the value source must be null too
            return this._generalIsNull(context, value, typeClass)
        }

        if (valueSourceIsOptional && valueIsOptional) {
            return (
                'case when (' +
                this._equals(context, valueSource, value, typeClass) +
                ') or (' +
                this._isNull(context, valueSource) +
                ' and ' +
                this._generalIsNull(context, value, typeClass) +
                ') then 1 else 0 end = 1'
            )
        } else if (valueSourceIsOptional || valueIsOptional) {
            return 'case when ' + this._equals(context, valueSource, value, typeClass) + ' then 1 else 0 end = 1'
        } else {
            return this._equals(context, valueSource, value, typeClass)
        }
    }
    override _isNot(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._isNot(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        const valueIsNull = this._isNullWhenSent(value, typeClass)
        const valueSourceIsNull = this._isNullWhenSent(valueSource, typeClass)
        const valueIsOptional = this._isOptionalValue(value)
        const valueSourceIsOptional = this._isOptionalValue(valueSource)

        if (valueIsNull) {
            return this._isNotNull(context, valueSource)
        }
        if (valueSourceIsNull) {
            // The value is null: the value source must be null too
            return this._generalIsNotNull(context, value, typeClass)
        }

        if (valueSourceIsOptional && valueIsOptional) {
            return (
                'not (case when (' +
                this._equals(context, valueSource, value, typeClass) +
                ') or (' +
                this._isNull(context, valueSource) +
                ' and ' +
                this._generalIsNull(context, value, typeClass) +
                ') then 1 else 0 end = 1)'
            )
        } else if (valueSourceIsOptional || valueIsOptional) {
            return 'not (case when ' + this._equals(context, valueSource, value, typeClass) + ' then 1 else 0 end = 1)'
        } else {
            return this._notEquals(context, valueSource, value, typeClass)
        }
    }
    override _valueWhenNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // `coalesce`, not `isnull`: `isnull(a, b)` has the type of its first argument and truncates the fallback to it
        // (`isnull(varchar(3) null, 'abcdef')` is 'abc'); `coalesce` has the type of the widest operand, as on the other
        // databases. It evaluates its first argument twice, the receiver, almost always a column
        let result = 'coalesce('
        if (isUuidText(valueSource)) {
            result += this._uuidAsText(this._appendSql(valueSource, context, false))
        } else {
            result += this._appendSql(valueSource, context, false)
        }
        result += ', '
        if (isUuidText(value)) {
            result += this._uuidAsText(this._appendValueOperand(value, context, typeClass))
        } else {
            result += this._appendValueOperand(value, context, typeClass)
        }
        result += ')'
        return result
    }
    // A uniqueidentifier compared with a text converts the text to a uniqueidentifier, which fails for one that isn't a uuid
    override _nullIfValue(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const receiverIsUuidText = isUuidText(valueSource)
        const valueIsUuidText = isUuidText(value)
        if (!receiverIsUuidText && !valueIsUuidText) {
            return super._nullIfValue(context, valueSource, value, typeClass)
        }
        let result = 'nullif('
        if (receiverIsUuidText) {
            result += this._uuidAsText(this._appendSql(valueSource, context, false))
        } else {
            result += this._appendSql(valueSource, context, false)
        }
        result += ', '
        if (valueIsUuidText) {
            result += this._uuidAsText(this._appendValueOperand(value, context, typeClass))
        } else {
            result += this._appendValueOperand(value, context, typeClass)
        }
        result += ')'
        return result
    }
    protected override _escapeLikeWildcard(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (typeof value === 'string') {
            let text = value
            text = text.replaceAll('[', '[[]')
            text = text.replaceAll('%', '[%]')
            text = text.replaceAll('_', '[_]')
            return this._appendValue(text, context, typeClass, forceTypeCast)
        } else {
            return 'replace(replace(replace(' + this._appendValue(value, context, typeClass, forceTypeCast) + ", '[', '[[]'), '%', '[%]'), '_', '[_]')"
        }
    }
    protected override _replaceText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        // SQL Server's `REPLACE` follows the collation, so on a case-insensitive one `replaceAll` would replace the other
        // case too: `replaceCollation` (binary by default) is forced on the operands of the match, and the result goes
        // back to `DATABASE_DEFAULT` so it doesn't leak. An empty `replaceCollation` writes the native `replace`
        const collation = this.connectionConfiguration.replaceCollation
        if (!collation) {
            return this._replaceTextWithTheCollationOfTheDatabase(context, valueSource, value, value2, typeClass)
        }
        return (
            'replace(' +
            this._appendSqlMaybeUuidTextParenthesis(valueSource, context) +
            ' collate ' +
            this._collationName(collation) +
            ', ' +
            this._appendReplaceFindMaybeUuidText(value, context, typeClass) +
            ' collate ' +
            this._collationName(collation) +
            ', ' +
            this._appendReplaceOperand(value2, context, typeClass) +
            ') collate DATABASE_DEFAULT'
        )
    }
    protected override _replaceTextInsensitive(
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
                this._appendSqlMaybeUuidTextParenthesis(valueSource, context) +
                ' collate ' +
                this._collationName(collation) +
                ', ' +
                this._appendReplaceFindMaybeUuidText(value, context, typeClass) +
                ' collate ' +
                this._collationName(collation) +
                ', ' +
                this._appendReplaceOperand(value2, context, typeClass) +
                ') collate DATABASE_DEFAULT'
            )
        }
        return this._replaceTextWithTheCollationOfTheDatabase(context, valueSource, value, value2, typeClass)
    }
    private _replaceTextWithTheCollationOfTheDatabase(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        value2: unknown,
        typeClass: DataTypeClass,
    ): string {
        return (
            'replace(' +
            this._appendSqlMaybeUuidText(valueSource, context) +
            ', ' +
            this._appendReplaceOperand(value, context, typeClass) +
            ', ' +
            this._appendReplaceOperand(value2, context, typeClass) +
            ')'
        )
    }
    // A uuid in a replace leaves the database as its text, so it is written as its text (lower case unless useUpperCaseUuid)
    protected override _appendReplaceOperand(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        if (this._isUuid(value)) {
            return this._uuidAsText(this._appendValue(value, context, typeClass, false))
        }
        return super._appendReplaceOperand(value, context, typeClass)
    }
    protected override _appendRegexpTextToEscape(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (this._isUuid(value)) {
            return this._uuidAsText(this._appendValue(value, context, typeClass, forceTypeCast))
        }
        return super._appendRegexpTextToEscape(value, context, typeClass, forceTypeCast)
    }
    private _appendReplaceFindMaybeUuidText(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return "''"
        }
        return this._appendValueMaybeUuidTextParenthesis(value, context, typeClass)
    }
    // regexp_replace came with SQL Server 2025; an empty pattern gives the text as it is, `(?:)` matches at every position
    protected override _supportReplaceAllEmptyFind(): boolean {
        return this.connectionConfiguration.compatibilityVersion >= 17_000_000
    }
    protected override _replaceAllEmptyFind(context: SqlBuildContext, valueSource: SqlPart, value2: unknown, typeClass: DataTypeClass): string {
        return (
            'regexp_replace(' +
            this._appendSqlMaybeUuidText(valueSource, context) +
            ", '(?:)', " +
            this._escapeRegexpReplacement(value2, context, typeClass, false) +
            ')'
        )
    }
    // len and a comparison with an empty text ignore the spaces at the end
    protected override _emptyTextCondition(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string | undefined {
        return 'datalength(' + this._appendValue(value, context, typeClass, false) + ') = 0'
    }
    // T-SQL concatenates with `+`, not `||`; the insensitive affix predicates are overridden below for a uuid receiver
    protected override _likePatternStartingWith(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const term = this._escapeLikeWildcard(value, context, typeClass, false)
        return fold ? 'lower(' + term + " + '%')" : '(' + term + " + '%')"
    }
    protected override _likePatternEndingWith(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const term = this._escapeLikeWildcard(value, context, typeClass, false)
        return fold ? "lower('%' + " + term + ')' : "('%' + " + term + ')'
    }
    protected override _likePatternContaining(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const term = this._escapeLikeWildcard(value, context, typeClass, false)
        return fold ? "lower('%' + " + term + " + '%')" : "('%' + " + term + " + '%')"
    }
    // A uuid receiver of the six affix-insensitive predicates below: SQL Server rejects `collate` on a bare
    // `uniqueidentifier`, so with `insensitiveCollation` it is converted to nvarchar(36) first; without it, a
    // `uniqueidentifier like <nvarchar>` converts it implicitly
    protected override _startsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (this._isUuid(valueSource)) {
            if (collation) {
                return (
                    this._appendSqlMaybeUuidParenthesis(valueSource, context) +
                    ' like (' +
                    this._escapeLikeWildcard(value, context, typeClass, false) +
                    " + '%') collate " +
                    this._collationName(collation)
                )
            }
            return this._appendSqlParenthesis(valueSource, context, false) + ' like (' + this._escapeLikeWildcard(value, context, typeClass, false) + " + '%')"
        }
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                ' like (' +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                " + '%') collate " +
                this._collationName(collation)
            )
        } else if (collation === '') {
            return this._appendSqlParenthesis(valueSource, context, false) + ' like (' + this._escapeLikeWildcard(value, context, typeClass, false) + " + '%')"
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ') like lower(' +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                " + '%')"
            )
        }
    }
    protected override _notStartsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (this._isUuid(valueSource)) {
            if (collation) {
                return (
                    this._appendSqlMaybeUuidParenthesis(valueSource, context) +
                    ' not like (' +
                    this._escapeLikeWildcard(value, context, typeClass, false) +
                    " + '%') collate " +
                    this._collationName(collation)
                )
            }
            return (
                this._appendSqlParenthesis(valueSource, context, false) + ' not like (' + this._escapeLikeWildcard(value, context, typeClass, false) + " + '%')"
            )
        }
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                ' not like (' +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                " + '%') collate " +
                this._collationName(collation)
            )
        } else if (collation === '') {
            return (
                this._appendSqlParenthesis(valueSource, context, false) + ' not like (' + this._escapeLikeWildcard(value, context, typeClass, false) + " + '%')"
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ') not like lower(' +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                " + '%')"
            )
        }
    }
    protected override _endsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (this._isUuid(valueSource)) {
            if (collation) {
                return (
                    this._appendSqlMaybeUuidParenthesis(valueSource, context) +
                    " like ('%' + " +
                    this._escapeLikeWildcard(value, context, typeClass, false) +
                    ') collate ' +
                    this._collationName(collation)
                )
            }
            return this._appendSqlParenthesis(valueSource, context, false) + " like ('%' + " + this._escapeLikeWildcard(value, context, typeClass, false) + ')'
        }
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " like ('%' + " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ') collate ' +
                this._collationName(collation)
            )
        } else if (collation === '') {
            return this._appendSqlParenthesis(valueSource, context, false) + " like ('%' + " + this._escapeLikeWildcard(value, context, typeClass, false) + ')'
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ") like lower('%' + " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ')'
            )
        }
    }
    protected override _notEndsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (this._isUuid(valueSource)) {
            if (collation) {
                return (
                    this._appendSqlMaybeUuidParenthesis(valueSource, context) +
                    " not like ('%' + " +
                    this._escapeLikeWildcard(value, context, typeClass, false) +
                    ') collate ' +
                    this._collationName(collation)
                )
            }
            return (
                this._appendSqlParenthesis(valueSource, context, false) + " not like ('%' + " + this._escapeLikeWildcard(value, context, typeClass, false) + ')'
            )
        }
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " not like ('%' + " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ') collate ' +
                this._collationName(collation)
            )
        } else if (collation === '') {
            return (
                this._appendSqlParenthesis(valueSource, context, false) + " not like ('%' + " + this._escapeLikeWildcard(value, context, typeClass, false) + ')'
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ") not like lower('%' + " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ')'
            )
        }
    }
    protected override _containsInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (this._isUuid(valueSource)) {
            if (collation) {
                return (
                    this._appendSqlMaybeUuidParenthesis(valueSource, context) +
                    " like ('%' + " +
                    this._escapeLikeWildcard(value, context, typeClass, false) +
                    " + '%') collate " +
                    this._collationName(collation)
                )
            }
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " like ('%' + " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                " + '%')"
            )
        }
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " like ('%' + " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                " + '%') collate " +
                this._collationName(collation)
            )
        } else if (collation === '') {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " like ('%' + " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                " + '%')"
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ") like lower('%' + " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                " + '%')"
            )
        }
    }
    protected override _notContainsInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (this._isUuid(valueSource)) {
            if (collation) {
                return (
                    this._appendSqlMaybeUuidParenthesis(valueSource, context) +
                    " not like ('%' + " +
                    this._escapeLikeWildcard(value, context, typeClass, false) +
                    " + '%') collate " +
                    this._collationName(collation)
                )
            }
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " not like ('%' + " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                " + '%')"
            )
        }
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " not like ('%' + " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                " + '%') collate " +
                this._collationName(collation)
            )
        } else if (collation === '') {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " not like ('%' + " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                " + '%')"
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ") not like lower('%' + " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                " + '%')"
            )
        }
    }
    // A forced `collate` on a `uniqueidentifier` is rejected, so a possible uuid operand is converted to nvarchar(36)
    // first. The four insensitive comparisons below put the `collate` on their value, so a uuid value
    // (`uuid.asString()`) goes through `_appendValueMaybeUuidParenthesis`; the left operand has none. `lower(...)` and
    // like accept a uniqueidentifier, so the arms without a collation are the base's
    override _equalsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation !== undefined && this._uuidTextComparedAsText(valueSource, value, false)) {
            return (
                this._appendSqlMaybeUuidParenthesis(valueSource, context) +
                ' = ' +
                this._appendValueMaybeUuidParenthesis(value, context, typeClass) +
                (collation ? ' collate ' + this._collationName(collation) : '')
            )
        }
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                ' = ' +
                this._appendValueMaybeUuidParenthesis(value, context, typeClass) +
                ' collate ' +
                this._collationName(collation)
            )
        }
        return super._equalsInsensitive(context, valueSource, value, typeClass)
    }
    override _notEqualsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation !== undefined && this._uuidTextComparedAsText(valueSource, value, false)) {
            return (
                this._appendSqlMaybeUuidParenthesis(valueSource, context) +
                ' <> ' +
                this._appendValueMaybeUuidParenthesis(value, context, typeClass) +
                (collation ? ' collate ' + this._collationName(collation) : '')
            )
        }
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                ' <> ' +
                this._appendValueMaybeUuidParenthesis(value, context, typeClass) +
                ' collate ' +
                this._collationName(collation)
            )
        }
        return super._notEqualsInsensitive(context, valueSource, value, typeClass)
    }
    override _likeInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                ' like ' +
                this._appendValueMaybeUuidParenthesis(value, context, typeClass) +
                ' collate ' +
                this._collationName(collation) +
                this._likeEscape()
            )
        }
        return super._likeInsensitive(context, valueSource, value, typeClass)
    }
    override _notLikeInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                ' not like ' +
                this._appendValueMaybeUuidParenthesis(value, context, typeClass) +
                ' collate ' +
                this._collationName(collation) +
                this._likeEscape()
            )
        }
        return super._notLikeInsensitive(context, valueSource, value, typeClass)
    }
    // A uuid receiver of `collate` is converted first (`_appendSqlMaybeUuidParenthesis`, the base's parenthesis otherwise)
    override _collate(context: SqlBuildContext, valueSource: SqlPart, collation: string): string {
        return this._appendSqlMaybeUuidTextParenthesis(valueSource, context) + ' collate ' + this._collationName(collation)
    }
    // The forced `collate` an insensitive `orderBy` applies to a projected `uuid.asString()`
    // alias hits the same rejection; convert the (already-rendered) receiver when the ordered
    // column is a uuid.
    protected override _appendInsensitiveOrderByCollateReceiver(wrapped: string, entry: OrderByEntry, query: SelectData): string {
        if (this._isUuidOrderByColumn(entry, query)) {
            return 'convert(nvarchar(36), ' + wrapped + ')'
        }
        return wrapped
    }
    private _isUuidOrderByColumn(entry: OrderByEntry, query: SelectData): boolean {
        const expression = entry.expression
        if (typeof expression === 'string') {
            const column = getQueryColumn(query.columns, expression)
            if (!column) {
                return false
            }
            return this._isUuid(nodeOf(column))
        } else if (isValueSource(expression)) {
            return this._isUuid(nodeOf(expression))
        } else {
            return false
        }
    }
    override _trim(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'trim(' + this._appendSqlMaybeUuidText(valueSource, context) + ')'
    }
    override _trimLeft(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'ltrim(' + this._appendSqlMaybeUuidText(valueSource, context) + ')'
    }
    override _trimRight(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'rtrim(' + this._appendSqlMaybeUuidText(valueSource, context) + ')'
    }
    override _toLowerCase(context: SqlBuildContext, valueSource: SqlPart): string {
        // A uuid receiver is a `uniqueidentifier`, which a string function rejects: converted to nvarchar first, as in
        // `trim`, `substring` and `stringConcat`
        return 'lower(' + this._appendSqlMaybeUuid(valueSource, context) + ')'
    }
    override _toUpperCase(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'upper(' + this._appendSqlMaybeUuid(valueSource, context) + ')'
    }
    override _reverse(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'reverse(' + this._appendSqlMaybeUuidText(valueSource, context) + ')'
    }
    override _currentDate(): string {
        if (this.connectionConfiguration.compatibilityVersion >= 17_000_000) {
            return 'current_date'
        }
        return 'cast(getdate() as date)'
    }
    override _currentTime(): string {
        return 'convert(time, current_timestamp)'
    }
    override _currentInstant(): string {
        // The UTC date and time of now, a datetime2(7), whatever the zone of the operating system
        return 'sysutcdatetime()'
    }
    override _random(): string {
        return 'rand()'
    }
    protected override _appendCastAsDouble(sql: string): string {
        return 'cast(' + sql + ' as float)'
    }
    protected override _appendCastAsInteger(sql: string): string {
        return 'cast(' + sql + ' as bigint)'
    }
    override _modulo(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._moduloRequiresFloatHandling(typeClass, value)) {
            // T-SQL's `%` rejects float operands, and there is no `mod(...)`: both operands are cast to numeric.
            // Integer operands keep the plain `%` below
            return (
                'cast(' +
                this._appendSql(valueSource, context, false) +
                ' as numeric(38, 16)) % cast(' +
                this._appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) +
                ' as numeric(38, 16))'
            )
        }
        return super._modulo(context, valueSource, value, typeClass)
    }
    override _concat(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        let result = ''
        if (this._isUuid(valueSource)) {
            result += this._uuidAsText(this._appendSql(valueSource, context, false))
        } else if (this._isEmptyTextKnownWhenTheQueryIsBuilt(valueSource)) {
            result += "''"
        } else {
            result += this._appendSqlParenthesisExcluding(valueSource, context, '_concat', false)
        }
        result += ' + '
        if (this._isUuid(value)) {
            result += this._uuidAsText(this._appendValue(value, context, typeClass, false))
        } else if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            result += "''"
        } else {
            result += this._appendValueParenthesisExcluding(value, context, typeClass, '_concat', false)
        }
        return result
    }
    /**
     * T-SQL's `concat(...)` is this operation: it reads a NULL argument as the empty string, so no
     * operand needs neutralising. It is binary because the build-time NULL check above already
     * removed the operands that contribute nothing, and `concat` here "requires 2 to 254 arguments".
     */
    protected override _appendConcatIgnoringNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        let left: string
        if (this._isUuid(valueSource)) {
            left = this._uuidAsText(this._appendSql(valueSource, context, false))
        } else if (this._isEmptyTextKnownWhenTheQueryIsBuilt(valueSource)) {
            left = "''"
        } else {
            left = this._appendSqlParenthesisExcluding(valueSource, context, '_concatIgnoringNull', false)
        }
        let right: string
        if (this._isUuid(value)) {
            right = this._uuidAsText(this._appendValue(value, context, typeClass, false))
        } else if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            right = "''"
        } else {
            right = this._appendValueParenthesisExcluding(value, context, typeClass, '_concatIgnoringNull', false)
        }
        return 'concat(' + left + ', ' + right + ')'
    }
    override _length(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.connectionConfiguration.excludeTrailingBlanksInLength) {
            // `excludeTrailingBlanksInLength`: the native `len(x)`, which excludes the trailing blanks (see the flag on
            // SqlServerConnection), without the edge of the form below at the maximum length of the column
            return 'len(' + this._appendSqlMaybeUuid(valueSource, context) + ')'
        }
        // `len()` excludes the trailing blanks (`len('Draft  ')` is 5), where `.length()` counts them as JavaScript: a
        // character appended makes them interior, and `- 1` takes it off (`datalength()` counts bytes). A null stays
        // null. For a value at the maximum length of its column, `+` of two non-`max` types drops the character and
        // this gives the length minus 1 (LIMITATIONS.md)
        return 'len(' + this._appendSqlMaybeUuid(valueSource, context) + " + '.') - 1"
    }
    override _ceil(context: SqlBuildContext, valueSource: SqlPart): string {
        // T-SQL spells the ceiling function `CEILING`, not `CEIL`.
        return 'ceiling(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _round(context: SqlBuildContext, valueSource: SqlPart): string {
        // T-SQL's ROUND requires the length (decimals) argument; the
        // single-arg form `round(x)` is rejected.
        return 'round(' + this._appendSql(valueSource, context, false) + ', 0)'
    }
    protected override _cbrtRadicand(context: SqlBuildContext, valueSource: SqlPart): string {
        // T-SQL's POWER returns the data type of the first argument, so
        // `power(int, float)` truncates to int. Cast the radicand to float
        // so the cube-root emulation returns a fractional result.
        return this._appendCastAsDouble('abs(' + this._appendSql(valueSource, context, false) + ')')
    }
    override _power(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // T-SQL's POWER has the type of its first argument: `power(2, 0.5)` is 1 and `power(50000, 2)` overflows. An
        // integer base is cast to float, as in _cbrtRadicand; a floating base needs no cast
        let base = this._appendSql(valueSource, context, false)
        if (sqlFamilyOf(typeClass) !== 'approximate numeric') {
            base = this._appendCastAsDouble(base)
        }
        return (
            'power(' +
            base +
            ', ' +
            this._appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    override _ln(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'log(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _log10(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'log10(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _logn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // SQL Server's LOG is `LOG(value, base)` — value first — unlike every other backend.
        return (
            'log(' +
            this._appendSql(valueSource, context, false) +
            ', ' +
            this._appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    override _atan2(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            'atn2(' +
            this._appendSql(valueSource, context, false) +
            ', ' +
            this._appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    override _minimumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // maxValue(x), the smaller of the two: `least` and the `iif` emulation ignore a null operand, against the type
        // the library declares, so the base wraps them to give null (also fixing the order of the operands of the iif).
        // With libraryFunctions, tsq_least_strict
        return this._minAndMaxValueBetweenTwoValuesPoisoningNull(
            context,
            valueSource,
            value,
            typeClass,
            this._libraryFunctionsInstalled() ? 'dbo.tsq_least_strict' : undefined,
            'least',
        )
    }
    override _maximumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // minValue(x), the larger of the two: as _maxValue. With libraryFunctions, tsq_greatest_strict
        return this._minAndMaxValueBetweenTwoValuesPoisoningNull(
            context,
            valueSource,
            value,
            typeClass,
            this._libraryFunctionsInstalled() ? 'dbo.tsq_greatest_strict' : undefined,
            'greatest',
        )
    }
    protected override _minAndMaxValueSelection(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        argumentClass: DataTypeClass,
        functionName: string,
        argumentNeedsTypeCast: boolean,
    ): string {
        if (this.connectionConfiguration.compatibilityVersion >= 16_000_000) {
            // SQL Server 2022+ has least and greatest
            return super._minAndMaxValueSelection(context, valueSource, value, argumentClass, functionName, argumentNeedsTypeCast)
        }
        // Below SQL Server 2022 `least` / `greatest` do not exist, so emulate them with
        // `iif`. The comparison follows the function: `least` keeps the smaller (`<`),
        // `greatest` the larger (`>`).
        const operator = functionName === 'least' ? '<' : '>'
        return (
            'iif(' +
            this._appendSql(valueSource, context, false) +
            ' ' +
            operator +
            ' ' +
            this._appendValue(value, context, argumentClass, false) +
            ', ' +
            this._appendSql(valueSource, context, false) +
            ', ' +
            this._appendValue(value, context, argumentClass, false) +
            ')'
        )
    }
    override _day(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(day, ' + this._appendDateTimeInUtc(context, valueSource) + ')'
    }
    override _epochMilliseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        return "datediff_big(millisecond, '1970-01-01 00:00:00', " + this._appendSql(valueSource, context, false) + ')'
    }
    override _epochNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        // The microseconds since the epoch and the nanoseconds below them (SQL Server keeps hundreds of them), as a
        // bigint, which tedious gives as its text: a decimal would arrive as a rounded number. Beyond its 64 bits
        // (before 1678, after 2262) SQL Server fails with an arithmetic overflow
        const value = this._appendSql(valueSource, context, false)
        return "datediff_big(microsecond, '1970-01-01 00:00:00', " + value + ') * 1000 + datepart(nanosecond, ' + value + ') % 1000'
    }
    override _instantInUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isDeclaredWithoutZone(valueSource)) {
            // Its arithmetic keeps every digit Temporal has in a datetime2(7): a datetime, a smalldatetime or a datetime2
            // of fewer digits is converted to it first
            const sqlDataType = sqlDataTypeOfPart(valueSource)
            const sql = this._appendSql(valueSource, context, false)
            return sqlDataType?.family === 'datetime' && sqlDataType.precision === 7 ? sql : 'cast(' + sql + ' as datetime2)'
        }
        return this._instantToPlainDateTime(context, valueSource)
    }
    override _instantToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        // A value declared without zone is its own wall clock (a datetime stays one: converted to a datetime2 it would
        // compare unequal to the column it was taken from)
        if (this._isDateTime2InUtc(valueSource) || this._isDeclaredWithoutZone(valueSource)) {
            return this._appendSql(valueSource, context, false)
        }
        // The database is in UTC: the wall clock in UTC, of a datetimeoffset too, whatever offset it was stored with
        return 'cast(' + this._appendDateTimeInUtc(context, valueSource) + ' as datetime2)'
    }
    /**
     * Whether the value is a datetime2 of a wall clock in UTC the query computes: an instant computed by the library
     * (rounded, plus or minus a duration, of an epoch, of a zoned date and time), the wall clock in UTC of an instant, or
     * a date at a time of the day.
     * A column, a parameter or any other value of an instant may be a datetimeoffset, taken to UTC where it is used
     */
    private _isDateTime2InUtc(valueSource: SqlPart): boolean {
        if (!(valueSource instanceof ValueSourceNode)) {
            return false
        }
        switch (valueSource.operationName()) {
            case '_instantToPlainDateTime':
            case '_instantInUtc':
            case '_roundInstant':
            case '_instantAddDuration':
            case '_instantSubtractDuration':
            case '_instantFromEpochMilliseconds':
            case '_instantFromEpochNanoseconds':
            case '_zonedToInstant':
            // A date at a time of the day: a datetime2 of a value without zone
            case '_toPlainDateTime':
            case '_toPlainDateTimeAt':
                return true
            default:
                return false
        }
    }
    override _year(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(year, ' + this._appendDateTimeInUtc(context, valueSource) + ')'
    }
    override _month(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(month, ' + this._appendDateTimeInUtc(context, valueSource) + ')'
    }
    override _daysInMonthOf(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'day(eomonth(' + this._appendDateTimeInUtc(context, valueSource) + '))'
    }
    override _monthCode(context: SqlBuildContext, valueSource: SqlPart): string {
        return "concat('M', right(concat('0', datepart(month, " + this._appendDateTimeInUtc(context, valueSource) + ')), 2))'
    }
    override _dayOfWeek(context: SqlBuildContext, valueSource: SqlPart): string {
        // 1 Monday to 7 Sunday whatever the session says the week starts on (see _dayOfWeekFromSunday)
        return '(datepart(weekday, ' + this._appendDateTimeInUtc(context, valueSource) + ') + @@datefirst + 5) % 7 + 1'
    }
    override _dayOfYear(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(dayofyear, ' + this._appendDateTimeInUtc(context, valueSource) + ')'
    }
    override _microsecond(context: SqlBuildContext, valueSource: SqlPart): string {
        // `datepart(microsecond, …)` gives the microseconds of the second; Temporal's, the ones of the millisecond
        return 'datepart(microsecond, ' + this._appendSql(valueSource, context, false) + ') % 1000'
    }
    override _toPlainDate(context: SqlBuildContext, valueSource: SqlPart): string {
        // The date of a datetimeoffset in UTC, as it is read (see _appendDateTimeInUtc)
        return 'cast(' + this._appendDateTimeInUtc(context, valueSource) + ' as date)'
    }
    override _toPlainTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(' + this._appendDateTimeInUtc(context, valueSource) + ' as time)'
    }
    override _toPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(' + this._appendSql(valueSource, context, false) + ' as datetime2)'
    }
    /** SQL Server has no type for a duration: it is kept as its ISO 8601 text */
    protected override _supportNativeDurations(): boolean {
        return false
    }
    protected override _durationPartFunctionName(): string {
        // A function of the user is called with its schema
        return 'dbo.tsq_duration_part'
    }
    protected override _truncatedDivision(dividend: string, divisor: string): string {
        // The division of integers truncates toward zero
        return dividend + ' / ' + divisor
    }
    /**
     * `dateadd` adds the months keeping the day in the month (Jan 31 plus a month is Feb 29), then the days, the
     * seconds and the nanoseconds, as Temporal does; a time goes round at midnight. dateadd takes an int: the days of
     * the seconds are added as days. dateadd takes no nanoseconds on a datetime or a smalldatetime: a value that isn't
     * known to be a datetime2 (a parameter is one) is taken to a datetime2, which keeps its fraction, to add them
     */
    protected override _plusDurationFunction(fields: 'date' | 'time' | 'timestamp' | 'instant', duration: SqlPart): string | undefined {
        // A duration kept as its text, added to a date and time or an instant: its parts read once by the function
        if (!this._isDurationKeptAsText(duration)) {
            return undefined
        }
        return fields === 'timestamp' ? 'dbo.tsq_datetime_plus_duration' : fields === 'instant' ? 'dbo.tsq_instant_plus_duration' : undefined
    }
    protected override _appendWithDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass, sign: 1 | -1): string {
        const fields = this._temporalFieldsOfDurationOperation(typeClass)
        let result = this._appendSql(valueSource, context, false)
        let months: string | undefined
        let days: string | undefined
        let seconds: string | undefined
        let nanoseconds: string | undefined
        if (!(value instanceof ValueSourceNode)) {
            const constant = this._constantDurationParts(value, typeClass, fields, sign)
            if (isZeroDuration(constant)) {
                return result
            }
            const int = registeredDataType('int')
            const wholeDays = constant.days + Math.trunc(constant.seconds / 86400)
            const restOfSeconds = constant.seconds % 86400
            months = constant.months === 0 ? undefined : this._appendValue(constant.months, context, int, false)
            days = wholeDays === 0 ? undefined : this._appendValue(wholeDays, context, int, false)
            seconds = restOfSeconds === 0 ? undefined : this._appendValue(restOfSeconds, context, int, false)
            nanoseconds = constant.nanoseconds === 0 ? undefined : this._appendValue(constant.nanoseconds, context, int, false)
        } else {
            const duration = value
            if (durationFieldsOf(duration)) {
                const hasSeconds = this._durationHasPart(duration, 'S')
                if (fields !== 'time') {
                    months = this._durationHasPart(duration, 'M') ? this._signedDurationTextPart(context, duration, 'M', sign) : undefined
                    // dateadd takes an int: the whole days of the time are added as days
                    days = this._signedDurationOfFieldsWholeDays(context, duration, sign)
                }
                if (fields !== 'date') {
                    seconds = hasSeconds ? this._signedDurationTextPart(context, duration, 'S', sign) + ' % 86400' : undefined
                    nanoseconds = this._durationHasPart(duration, 'N') ? this._signedDurationTextPart(context, duration, 'N', sign) : undefined
                }
            } else {
                if (fields !== 'time') {
                    months = this._signedDurationTextPart(context, duration, 'M', sign)
                    days =
                        '(' +
                        this._signedDurationTextPart(context, duration, 'D', sign) +
                        ' + ' +
                        this._signedDurationTextPart(context, duration, 'S', sign) +
                        ' / 86400)'
                }
                if (fields !== 'date') {
                    seconds = this._signedDurationTextPart(context, duration, 'S', sign) + ' % 86400'
                    nanoseconds = this._signedDurationTextPart(context, duration, 'N', sign)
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
            if (
                fields === 'timestamp' &&
                !this._isConstOperand(valueSource) &&
                this._nativeSqlDataTypeOfOperand(valueSource)?.startsWith('datetime2') !== true
            ) {
                result = 'cast(' + result + ' as datetime2)'
            }
            result = 'dateadd(nanosecond, ' + nanoseconds + ', ' + result + ')'
        }
        return result
    }
    protected override _integerPart(sql: string): string {
        return sql
    }
    protected override _leastOf(value: string, other: string): string {
        // least came in SQL Server 2022
        return 'case when ' + value + ' < ' + other + ' then ' + value + ' else ' + other + ' end'
    }
    protected override _greatestOf(value: string, other: string): string {
        // greatest came in SQL Server 2022
        return 'case when ' + value + ' > ' + other + ' then ' + value + ' else ' + other + ' end'
    }
    /*
     * A zoned date and time is kept as its RFC 9557 text (see _zonedKeptAsText): the text before its zone is a
     * datetimeoffset (style 127, with an offset or a Z; its fraction kept to 7 digits)
     */
    /** The total of a difference is long here: halfEven writes it once (see AbstractTemporalSqlBuilder) */
    protected override _differenceHalfEvenOverTotalOnce(): boolean {
        return true
    }
    override _zonedKeptAsText(): boolean {
        return true
    }
    /** The date and time with its offset of the text of a zoned date and time, a datetimeoffset */
    private _sqlServerZonedTextDateTimeOffset(context: SqlBuildContext, valueSource: SqlPart): string {
        return (
            'convert(datetimeoffset(7), left(' +
            this._appendSql(valueSource, context, false) +
            ", charindex('[', " +
            this._appendSql(valueSource, context, false) +
            ') - 1), 127)'
        )
    }
    protected override _zonedTextUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(switchoffset(' + this._sqlServerZonedTextDateTimeOffset(context, valueSource) + ', 0) as datetime2(7))'
    }
    protected override _zonedTextWall(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(' + this._sqlServerZonedTextDateTimeOffset(context, valueSource) + ' as datetime2(7))'
    }
    protected override _zonedTextZone(context: SqlBuildContext, valueSource: SqlPart): string {
        return (
            'substring(' +
            this._appendSql(valueSource, context, false) +
            ", charindex('[', " +
            this._appendSql(valueSource, context, false) +
            ') + 1, len(' +
            this._appendSql(valueSource, context, false) +
            ") - charindex('[', " +
            this._appendSql(valueSource, context, false) +
            ') - 1)'
        )
    }
    protected override _zonedTextOffset(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datename(tzoffset, ' + this._sqlServerZonedTextDateTimeOffset(context, valueSource) + ')'
    }
    protected override _zonedTextOffsetNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        return '(datepart(tzoffset, ' + this._sqlServerZonedTextDateTimeOffset(context, valueSource) + ') * cast(60000000000 as bigint))'
    }
    protected override _zonedTextMinOrMax(kind: 'min' | 'max', context: SqlBuildContext, value: SqlPart): string {
        // The instant in UTC with its 7 digits (style 121), 27 characters, orders as the instants do
        return (
            'substring(' +
            kind +
            '(convert(varchar(27), ' +
            this._zonedTextUtc(context, value) +
            ', 121) + ' +
            this._appendSql(value, context, false) +
            '), 28, 200)'
        )
    }
    protected override _daysInMonth(_context: SqlBuildContext, year: string, month: string): string {
        return 'day(eomonth(datefromparts(' + year + ', ' + month + ', 1)))'
    }
    protected override _datePlusMonths(context: SqlBuildContext, valueSource: SqlPart, months: string): string {
        return 'dateadd(month, ' + months + ', ' + this._appendSql(valueSource, context, false) + ')'
    }
    protected override _makeDate(_context: SqlBuildContext, year: string, month: string, day: string): string {
        return 'datefromparts(' + year + ', ' + month + ', ' + day + ')'
    }
    protected override _nanosecondOfSecond(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(nanosecond, ' + this._appendSql(valueSource, context, false) + ')'
    }
    protected override _makeTime(_context: SqlBuildContext, hour: string, minute: string, second: string, nanoseconds: string): string {
        // The fraction in hundreds of nanoseconds, the digits a time(7) keeps
        return 'timefromparts(' + hour + ', ' + minute + ', ' + second + ', ' + nanoseconds + ' / 100, 7)'
    }
    protected override _makeTimestamp(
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
    protected override _bigintLiteral(value: bigint): string {
        // A literal beyond an int is a numeric, whose division keeps a fraction
        return value > 2147483647n ? 'cast(' + value + ' as bigint)' : String(value)
    }
    /** In decimals: the nanoseconds of more than 292 years overflow a bigint, an error */
    protected override _nanosecondsOfDatabaseTicks(ticks: string, tick: bigint): string {
        return '(cast(' + ticks + ' as decimal(38)) * ' + tick + ')'
    }
    protected override _differenceDivision(d: PlainTemporalDifferenceSql, dividend: string, divisor: string): string {
        // In nanoseconds, a division of decimals, which keeps a fraction: truncated
        return d.inNanoseconds ? 'round(' + dividend + ' / ' + divisor + ', 0, 1)' : this._truncatedDivision(dividend, divisor)
    }
    /** Of dates and times, in decimals: the nanoseconds of more than 292 years overflow a bigint, an error */
    protected override _nanosecondsOfDifference(ticks: string, d: PlainTemporalDifferenceSql): string {
        return d.fields === 'timestamp' ? 'cast(' + ticks + ' as decimal(38)) * ' + d.tick : super._nanosecondsOfDifference(ticks, d)
    }
    protected override _withWholeTime(
        context: SqlBuildContext,
        valueSource: SqlPart,
        given: PlainTemporalConstantFields,
        _fields: 'time' | 'timestamp',
    ): string {
        return 'dateadd(second, ' + this._withSeconds(context, valueSource, given) + ', ' + this._appendSql(valueSource, context, false) + ')'
    }
    protected override _durationTextFunctionName(): string {
        // A function of the user is called with its schema
        return 'dbo.tsq_duration_text'
    }
    protected override _textFirstCharacter(text: string): string {
        return 'substring(' + text + ', 1, 1)'
    }
    protected override _textFromSecondCharacter(text: string): string {
        return 'substring(' + text + ', 2, 100)'
    }
    protected override _textWithMinus(text: string): string {
        return "'-' + " + text
    }
    protected override _durationAddFunctionName(): string {
        return 'dbo.tsq_duration_add'
    }
    protected override _durationTotalFunctionName(): string {
        return 'dbo.tsq_duration_total'
    }
    protected override _durationSumFunctionName(): string {
        return 'dbo.tsq_duration_sum'
    }
    protected override _durationTotalOfFunctionName(): string {
        return 'dbo.tsq_duration_total_of'
    }
    protected override _roundToFunction(value: string, step: string, mode: string): string {
        // A function of the user is called with its schema
        return 'dbo.tsq_round_to(' + value + ', ' + step + ", '" + mode + "')"
    }
    protected override _dayInMonthOrErrorSql(context: SqlBuildContext, valueSource: SqlPart, months: string): string {
        return 'dbo.tsq_day_in_month_or_error(' + this._appendSql(valueSource, context, this._isConstOperand(valueSource)) + ', ' + months + ')'
    }
    protected override _utcOfEpochFunctionName(): string | undefined {
        return 'dbo.tsq_utc_of_epoch'
    }
    protected override _dateWithFunction(context: SqlBuildContext, valueSource: SqlPart, fields: string): string {
        return 'dbo.tsq_date_with(' + this._appendSql(valueSource, context, this._isConstOperand(valueSource)) + ', ' + fields + ')'
    }
    protected override _durationNegatedFunctionName(): string {
        return 'dbo.tsq_duration_negated'
    }
    protected override _durationRoundOfFunctionName(): string {
        return 'dbo.tsq_duration_round_of'
    }
    /** A step of hundreds of nanoseconds, the ticks SQL Server keeps; a step of nanoseconds is rounded inline */
    protected override _dateTimeRoundFunctionName(tick: bigint): string | undefined {
        return tick === 100n ? 'dbo.tsq_datetime_round' : undefined
    }
    protected override _durationRoundOfOperand(context: SqlBuildContext, valueSource: SqlPart): string {
        // Its date and time in UTC, as its parts are given (see _appendDateTimeInUtc)
        const operand = super._durationRoundOfOperand(context, valueSource)
        return this._mayHaveAnOffset(valueSource) ? 'switchoffset(' + operand + ", '+00:00')" : operand
    }
    protected override _durationRoundFunctionName(): string {
        return 'dbo.tsq_duration_round'
    }
    protected override _daysBetween(_context: SqlBuildContext, to: string, from: string): string {
        return 'datediff(day, ' + from + ', ' + to + ')'
    }
    protected override _addDaysToDate(_context: SqlBuildContext, date: string, days: string): string {
        return 'dateadd(day, ' + days + ', ' + date + ')'
    }
    // The time of the day and the date of a value, in UTC as its other parts (see _appendDateTimeInUtc)
    protected override _nanosecondsSinceMidnight(context: SqlBuildContext, valueSource: SqlPart): string {
        return "datediff_big(nanosecond, cast('00:00' as time), cast(" + this._appendDateTimeInUtc(context, valueSource) + ' as time))'
    }
    protected override _dateOfValue(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(' + this._appendDateTimeInUtc(context, valueSource) + ' as date)'
    }
    protected override _timeOfNanoseconds(_context: SqlBuildContext, nanoseconds: string): string {
        return 'dateadd(nanosecond, (' + nanoseconds + ') % 1000000000, dateadd(second, (' + nanoseconds + ") / 1000000000 % 86400, cast('00:00' as time(7))))"
    }
    protected override _dateTimeOfNanoseconds(_context: SqlBuildContext, date: string, nanoseconds: string): string {
        return 'dateadd(nanosecond, (' + nanoseconds + ') % 1000000000, dateadd(second, (' + nanoseconds + ') / 1000000000, cast(' + date + ' as datetime2)))'
    }
    /** A time(7) and a datetime2(7) keep 100 nanoseconds */
    protected override _temporalTick(): bigint {
        return 100n
    }
    protected override _differenceTotal(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        if (this._libraryFunctionsInstalled() && d.fields === 'timestamp') {
            // The days of the dates and the time of the times of the day, each value written once
            return 'dbo.tsq_ticks_between(' + this._dateTimeFunctionOperand(context, d.one) + ', ' + this._dateTimeFunctionOperand(context, d.two) + ')'
        }
        return super._differenceTotal(context, d)
    }
    protected override _differenceTime(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        // The nanoseconds from one time of the day to the other, less than a day: a bigint
        return (
            '(datediff_big(nanosecond, cast(' +
            this._appendDateTimeInUtc(context, d.one) +
            ' as time), cast(' +
            this._appendDateTimeInUtc(context, d.two) +
            ' as time)) / 100)'
        )
    }
    /** A date and time as a function of the library takes it whole, a datetime2: in UTC, as its parts (see _appendDateTimeInUtc) */
    protected override _dateTimeFunctionOperand(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendDateTimeInUtc(context, valueSource)
    }
    protected override _ticksSinceMidnight(context: SqlBuildContext, valueSource: SqlPart): string {
        return "(datediff_big(nanosecond, cast('00:00' as time), cast(" + this._appendDateTimeInUtc(context, valueSource) + ' as time)) / 100)'
    }
    protected override _timeOfDatabaseTicks(_context: SqlBuildContext, ticks: string): string {
        if (this._libraryFunctionsInstalled()) {
            return 'dbo.tsq_time_of_ticks(' + ticks + ')'
        }
        return 'dateadd(nanosecond, (' + ticks + ') % 10000000 * 100, dateadd(second, (' + ticks + ") / 10000000 % 86400, cast('00:00' as time(7))))"
    }
    protected override _dateTimeOfDatabaseTicks(_context: SqlBuildContext, date: string, ticks: string): string {
        if (this._libraryFunctionsInstalled()) {
            return 'dbo.tsq_datetime_of_ticks(' + date + ', ' + ticks + ')'
        }
        return 'dateadd(nanosecond, (' + ticks + ') % 10000000 * 100, dateadd(second, (' + ticks + ') / 10000000, cast(' + date + ' as datetime2)))'
    }
    protected override _validDayOrError(_context: SqlBuildContext, year: string, month: string, day: string): string {
        return 'day(datefromparts(' + year + ', ' + month + ', ' + day + '))'
    }
    protected override _shiftDays(_context: SqlBuildContext, value: string, days: string): string {
        return 'dateadd(day, ' + days + ', ' + value + ')'
    }
    protected override _valueOrErrorWhen(context: SqlBuildContext, value: string, condition: string, fields: 'date' | 'time' | 'timestamp'): string {
        if (fields !== 'time') {
            return super._valueOrErrorWhen(context, value, condition, fields)
        }
        // dateadd takes no days on a time: no second
        const day = 'case when ' + condition + ' then 29 else 28 end'
        return 'dateadd(second, ' + this._validDayOrError(context, '2001', '2', day) + ' - 28, ' + value + ')'
    }
    protected override _epochDate(): string {
        return "cast('1970-01-01' as date)"
    }
    /** The type of the database of an operand, by the SQL data type of its column (withSqlDataType), if it says it */
    private _nativeSqlDataTypeOfOperand(operand: SqlPart): string | undefined {
        const sqlDataType = operand instanceof ValueSourceNode ? sqlDataTypeOf(classOf(operand.valueSource)) : undefined
        return sqlDataType === undefined ? undefined : this.connectionConfiguration.nativeSqlDataTypeOf(sqlDataType)
    }
    override _toPlainDateTimeAt(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        // A time as a datetime2 is on 1900-01-01 (the day 0): the days from it to the date are added to it
        return (
            'dateadd(day, datediff(day, 0, ' +
            this._appendSql(valueSource, context, false) +
            '), cast(' +
            this._appendPlainTimeOperand(context, value) +
            ' as datetime2))'
        )
    }
    override _monthFromZero(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(month, ' + this._appendDateTimeInUtc(context, valueSource) + ') - 1'
    }
    override _dayOfWeekFromSunday(context: SqlBuildContext, valueSource: SqlPart): string {
        // `getDay()` gives 0 for Sunday as JavaScript; `datepart(weekday, …)` counts from `SET DATEFIRST`, which `SET
        // LANGUAGE` changes: rebased on `@@DATEFIRST`
        return '(datepart(weekday, ' + this._appendDateTimeInUtc(context, valueSource) + ') + @@datefirst - 1) % 7'
    }
    override _hour(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(hour, ' + this._appendDateTimeInUtc(context, valueSource) + ')'
    }
    override _minute(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(minute, ' + this._appendDateTimeInUtc(context, valueSource) + ')'
    }
    /**
     * The value of a getter of a part that an offset changes. A localDateTime may be held in a datetimeoffset, whose
     * datepart gives the parts of the offset it was stored with: switchoffset to +00:00 gives the parts of its instant,
     * as the getUTC… methods of the Date read. A datetime2, datetime or smalldatetime is converted with +00:00, no zone
     * of a session (SQL Server has none) takes part, and the digits stay. A localDate or a localTime has no offset, and
     * the seconds and milliseconds don't depend on one (offsets are whole minutes): they are written as they are
     */
    private _appendDateTimeInUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._mayHaveAnOffset(valueSource)) {
            return 'switchoffset(' + this._appendSql(valueSource, context, false) + ", '+00:00')"
        }
        return this._appendSql(valueSource, context, false)
    }
    /**
     * Whether a value of a date and time may be a datetimeoffset, taken to UTC where it is used: not an instant the query
     * computes, nor the date and time of an instant, which are already a datetime2 of the wall clock in UTC, nor a value
     * sent, which is sent in UTC, nor a column declared without zone (a datetime2, a datetime, a smalldatetime)
     */
    private _mayHaveAnOffset(valueSource: SqlPart): boolean {
        if (!(valueSource instanceof ValueSourceNode)) {
            return false
        }
        const nodeValueSource = valueSource.valueSource
        return (
            isLocalDateTimeValueSource(nodeValueSource) &&
            !nodeValueSource.isConstValue() &&
            !this._isDateTime2InUtc(valueSource) &&
            !this._isDeclaredWithoutZone(valueSource)
        )
    }
    override _second(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(second, ' + this._appendSql(valueSource, context, false) + ')'
    }
    override _millisecond(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'datepart(millisecond, ' + this._appendSql(valueSource, context, false) + ')'
    }
    override _buildCallProcedure(context: SqlBuildContext, functionName: string, functionParams: readonly AnyValueSource[]): string {
        let result = 'exec ' + this._escape(functionName, false, true)
        for (let i = 0, length = functionParams.length; i < length; i++) {
            result += (i === 0 ? ' ' : ', ') + this._appendSql(nodeOf(functionParams[i]!), context, false)
        }

        return result
    }
    override _stringConcat(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        // STRING_AGG rejects an NVARCHAR(MAX) separator, the type mssql sends a string with: the separator is a literal
        if (separator === undefined || separator === null) {
            return 'string_agg(' + this._appendSqlMaybeUuidText(value, context) + ", ',')"
        } else if (separator === '') {
            return 'string_agg(' + this._appendSqlMaybeUuidText(value, context) + ", '')"
        } else {
            return 'string_agg(' + this._appendSqlMaybeUuidText(value, context) + ', ' + this._appendUnsafeLiteralValue(separator, context) + ')'
        }
    }
    override _stringConcatDistinct(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return 'string_agg(distinct ' + this._appendSqlMaybeUuidText(value, context) + ", ',')"
        } else if (separator === '') {
            return 'string_agg(distinct ' + this._appendSqlMaybeUuidText(value, context) + ", '')"
        } else {
            return 'string_agg(distinct ' + this._appendSqlMaybeUuidText(value, context) + ', ' + this._appendUnsafeLiteralValue(separator, context) + ')'
        }
    }
    override _substrToEnd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        if (typeof value === 'number' && value < 0) {
            // `substring()` has no negative-start semantics at all on this dialect — it just
            // reads a negative start as 1. `right()` is exactly `String.prototype.substr`'s
            // negative start, out-of-range clamp included, and it needs no version gate.
            return (
                'right(' +
                this._appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this._appendValue(-value, context, registeredDataType('int'), false) +
                ')'
            )
        }
        if (this.connectionConfiguration.compatibilityVersion >= 17_000_000) {
            if (typeof value === 'number') {
                return (
                    'substring(' +
                    this._appendSqlMaybeUuidText(valueSource, context) +
                    ', ' +
                    this._appendValue(value + 1, context, registeredDataType('int'), false) +
                    ')'
                )
            } else {
                return (
                    'substring(' +
                    this._appendSqlMaybeUuidText(valueSource, context) +
                    ', ' +
                    this._appendValueParenthesis(value, context, registeredDataType('int'), false) +
                    ' + 1)'
                )
            }
        }
        // Before 2025 `substring()` has no form of 2 arguments: "to the end" is a max-int length. `len(x) - value` would
        // drop the trailing blanks (len ignores them) and go negative past the end, which SQL Server rejects
        if (typeof value === 'number') {
            return (
                'substring(' +
                this._appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this._appendValue(value + 1, context, registeredDataType('int'), false) +
                ', 2147483647)'
            )
        } else {
            return (
                'substring(' +
                this._appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this._appendValueParenthesis(value, context, registeredDataType('int'), false) +
                ' + 1, 2147483647)'
            )
        }
    }
    override _substringToEnd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        // `String.prototype.substring` clamps a negative index to 0 rather than counting from
        // the end, so the clamp lands before the `+ 1` and the SQL is a plain start-of-string.
        if (typeof value === 'number' && value < 0) {
            value = 0
        }
        if (this.connectionConfiguration.compatibilityVersion >= 17_000_000) {
            if (typeof value === 'number') {
                return (
                    'substring(' +
                    this._appendSqlMaybeUuidText(valueSource, context) +
                    ', ' +
                    this._appendValue(value + 1, context, registeredDataType('int'), false) +
                    ')'
                )
            } else {
                return (
                    'substring(' +
                    this._appendSqlMaybeUuidText(valueSource, context) +
                    ', ' +
                    this._appendValueParenthesis(value, context, registeredDataType('int'), false) +
                    ' + 1)'
                )
            }
        }
        // Before 2025 `substring()` has no form of 2 arguments: "to the end" is a max-int length. `len(x) - value` would
        // drop the trailing blanks (len ignores them) and go negative past the end, which SQL Server rejects
        if (typeof value === 'number') {
            return (
                'substring(' +
                this._appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this._appendValue(value + 1, context, registeredDataType('int'), false) +
                ', 2147483647)'
            )
        } else {
            return (
                'substring(' +
                this._appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this._appendValueParenthesis(value, context, registeredDataType('int'), false) +
                ' + 1, 2147483647)'
            )
        }
    }
    override _substr(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, _typeClass: DataTypeClass): string {
        value2 = this._clampSubstrCount(value2)
        if (typeof value === 'number' && value < 0) {
            return (
                'left(right(' +
                this._appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this._appendValue(-value, context, registeredDataType('int'), false) +
                '), ' +
                this._appendValue(value2, context, registeredDataType('int'), false) +
                ')'
            )
        }
        if (typeof value === 'number') {
            return (
                'substring(' +
                this._appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this._appendValue(value + 1, context, registeredDataType('int'), false) +
                ', ' +
                this._appendValue(value2, context, registeredDataType('int'), false) +
                ')'
            )
        } else {
            return (
                'substring(' +
                this._appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this._appendValueParenthesis(value, context, registeredDataType('int'), false) +
                ' + 1, ' +
                this._appendValue(value2, context, registeredDataType('int'), false) +
                ')'
            )
        }
    }
    override _substring(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, _typeClass: DataTypeClass): string {
        if (typeof value === 'number' && typeof value2 === 'number') {
            // `String.prototype.substring` clamps both indexes to 0 and SWAPS them when
            // start > end, so `substring(2, 0)` is a legal call meaning `substring(0, 2)`.
            const [start, end] = this._clampAndOrderSubstringBounds(value, value2)
            return (
                'substring(' +
                this._appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this._appendValue(start + 1, context, registeredDataType('int'), false) +
                ', ' +
                this._appendValue(end - start, context, registeredDataType('int'), false) +
                ')'
            )
        }
        if (typeof value === 'number') {
            const start = value < 0 ? 0 : value
            if (start === 0) {
                return (
                    'substring(' +
                    this._appendSqlMaybeUuidText(valueSource, context) +
                    ', 1, ' +
                    this._appendValue(value2, context, registeredDataType('int'), false) +
                    ')'
                )
            }
            return (
                'substring(' +
                this._appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this._appendValue(start + 1, context, registeredDataType('int'), false) +
                ', ' +
                this._appendValue(value2, context, registeredDataType('int'), false) +
                ' - ' +
                this._appendValue(start, context, registeredDataType('int'), false) +
                ')'
            )
        } else {
            return (
                'substring(' +
                this._appendSqlMaybeUuidText(valueSource, context) +
                ', ' +
                this._appendValueParenthesis(value, context, registeredDataType('int'), false) +
                ' + 1, ' +
                this._appendValue(value2, context, registeredDataType('int'), false) +
                ' - ' +
                this._appendValue(value, context, registeredDataType('int'), false) +
                ')'
            )
        }
    }
    // SQL Server truncates a fractional scale of round, and its round always takes the scale
    protected override _roundnTruncatesTheScale(): boolean {
        return true
    }
    protected override _appendRoundToInteger(sql: string): string {
        return 'round(' + sql + ', 0)'
    }
    /**
     * The inline aggregated array of a select of objects is the select itself with `for json path`, whose columns are
     * the leaves, converted in place (`_isSelectOfAggregatedArrayValues`). A converted leaf can't be one of its columns
     * when the select would compare or order the converted value instead of the value: a leaf whose conversion doesn't
     * compare like the value (`_needsTheValueOfAggregatedArrayValueToCompare`), or one whose conversion doesn't order
     * like the value (`_needsTheValueOfAggregatedArrayValueToOrder`) named by the order by. The leaves are then written
     * by the library, over the select wrapped when it needs it
     */
    private _isForJsonPathAggregatedArray(query: SelectData): boolean {
        return !!query.asInlineAggregatedArrayValue && !query.oneColumn && query.type === 'plain' && !this._hasAggregatedArrayValueNeedingTheValue(query)
    }
    private _hasAggregatedArrayValueNeedingTheValue(query: SelectData): boolean {
        const columns: FlatQueryColumns = {}
        flattenQueryColumns(query.columns, columns, '')
        for (const property in columns) {
            if (this._needsTheValueOfAggregatedArrayValueToCompare(columns[property]!)) {
                return true
            }
        }
        const orderBy = query.orderBy
        if (orderBy) {
            for (let i = 0, length = orderBy.length; i < length; i++) {
                const entry = orderBy[i]!
                const column = typeof entry.expression === 'string' ? columns[entry.expression] : undefined
                if (column && this._needsTheValueOfAggregatedArrayValueToOrder(column)) {
                    return true
                }
            }
        }
        return false
    }
    protected override _isSelectOfAggregatedArrayValues(query: SelectData): boolean {
        return this._isForJsonPathAggregatedArray(query)
    }
    protected override _buildSelectAsAggregatedArray(query: SelectData, _context: SqlBuildContext): string {
        if (this._isForJsonPathAggregatedArray(query)) {
            return ' for json path'
        }
        return ''
    }
    protected override _needsAggregateArrayColumnsTransformation(query: SelectData, _context: SqlBuildContext): boolean {
        if (!query.asInlineAggregatedArrayValue) {
            return false
        }
        return !this._isForJsonPathAggregatedArray(query)
    }
    // Its object is already built with `for json path`, without a wrapping select
    protected override _supportAggregateArrayOfOneRow(): boolean {
        return false
    }
    protected override _needsAggregateArrayWrapper(query: SelectData, context: SqlBuildContext): boolean {
        if (this._isForJsonPathAggregatedArray(query)) {
            return false
        }
        return super._needsAggregateArrayWrapper(query, context)
    }
    protected override _appendAggregateArrayWrapperBegin(query: SelectData, context: SqlBuildContext, aggregateId: number): string {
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
                const leaf = 'a_' + aggregateId + '_.' + this._escape(property, true)
                result += isValueSource(column) ? this._appendAggregatedArrayValueProjection(column, leaf, context) : leaf
                if (property) {
                    result += ' as ' + this._appendColumnAlias(property, context)
                }
                requireComma = true
            }
            return 'select ' + result + ' from ('
        }
        return super._appendAggregateArrayWrapperBegin(query, context, aggregateId)
    }
    protected override _appendAggregateArrayWrapperEnd(query: SelectData, context: SqlBuildContext, aggregateId: number): string {
        if (query.type === 'compound' && !query.oneColumn) {
            let result = ')'
            if (this._supportTableAliasWithAs()) {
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
                this._setSafeTableOrView(context, undefined)
                context.orderByOnWrapper = true
                result += this._buildSelectOrderBy(query, context)
                context.orderByOnWrapper = oldOrderByOnWrapper
                this._setSafeTableOrView(context, oldSafeTableOrView)
            }
            result += ' for json path'
            return result
        }
        return super._appendAggregateArrayWrapperEnd(query, context, aggregateId)
    }
    private _usesJsonAggregatesWhenPossible(): boolean {
        return this.connectionConfiguration.compatibilityVersion >= 17_000_000
    }
    protected override _appendAggregateArrayColumns(
        aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource,
        aggregatedArrayDistinct: boolean,
        context: SqlBuildContext,
        _query: SelectData | undefined,
    ): string {
        if (this._usesJsonAggregatesWhenPossible() && !aggregatedArrayDistinct) {
            if (isValueSource(aggregatedArrayColumns)) {
                return (
                    'json_arrayagg(' +
                    this._appendAggregatedArrayValueProjection(
                        aggregatedArrayColumns,
                        this._appendSql(nodeOf(aggregatedArrayColumns), context, false),
                        context,
                    ) +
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
                    this._appendUnsafeLiteralValue(prop, context) +
                    ':' +
                    this._appendAggregatedArrayValueProjection(columns[prop]!, this._appendSql(nodeOf(columns[prop]!), context, false), context)
            }
            return 'json_arrayagg(json_object(' + jsonObject + '))'
        }
        // STRING_AGG and JSON_ARRAYAGG take no DISTINCT on SQL Server: it is written anyway, and the database gives the
        // error (the library doesn't pre-empt it)
        const distinct = aggregatedArrayDistinct ? 'distinct ' : ''
        if (isValueSource(aggregatedArrayColumns)) {
            return "concat('[', string_agg(" + distinct + this._appendJsonValueForAggregate(aggregatedArrayColumns, context) + ", ','), ']')"
        } else {
            const columns: FlatQueryColumns = {}
            flattenQueryColumns(aggregatedArrayColumns, columns, '')

            let result = ''
            for (const prop in columns) {
                if (result) {
                    result +=
                        ', ' +
                        this._appendUnsafeLiteralValue(', ' + JSON.stringify(prop) + ': ', context) +
                        ', ' +
                        this._appendJsonValueForAggregate(columns[prop]!, context)
                } else {
                    result +=
                        this._appendUnsafeLiteralValue(JSON.stringify(prop) + ': ', context) + ', ' + this._appendJsonValueForAggregate(columns[prop]!, context)
                }
            }

            return `concat('[', string_agg(` + distinct + `concat('{', ` + result + `, '}'), ','), ']')`
        }
    }
    private _appendJsonValueForAggregate(valueSource: AnyValueSource, context: SqlBuildContext): string {
        return this._appendJsonValue(valueSource, this._appendSql(nodeOf(valueSource), context, false), context)
    }
    /** A leaf of the JSON written by the library, as JSON text: `sql` is the value */
    private _appendJsonValue(valueSource: AnyValueSource, sql: string, context: SqlBuildContext): string {
        const nodeValueSource = asNodeValueSource(valueSource)
        // What the value is, by the SQL data type of its data type
        const typeClass = classOf(nodeValueSource)
        const sqlDataType = typeClass.sqlDataType
        const family = sqlDataType?.family
        // The one declared (the column's), which says a money
        const declaredSqlDataType = sqlDataTypeOf(typeClass)

        let result: string

        const converted = this._isConvertedAggregatedArrayValue(valueSource) ? this._appendAggregatedArrayValueProjection(valueSource, sql, context) : undefined
        if (converted !== undefined && converted === this._typeAdapterContextOf(undefined).jsonNumberProjection) {
            // The text of every digit of a float the connection gives (style 3) is a JSON number: written as it is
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

        if (nodeValueSource[impl].optionalType !== 'required') {
            result = `isnull(` + result + `, 'null')`
        }

        return result
    }
    protected override _appendAggregateArrayWrappedColumns(
        aggregatedArrayColumns: AggregatedArrayColumnsObject | AnyValueSource,
        context: SqlBuildContext,
        aggregateId: number,
    ): string {
        if (this._usesJsonAggregatesWhenPossible()) {
            if (isValueSource(aggregatedArrayColumns)) {
                return (
                    'json_arrayagg(' +
                    this._appendAggregatedArrayValueProjection(aggregatedArrayColumns, 'a_' + aggregateId + '_.' + this._escape('result', true), context) +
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
                    this._appendUnsafeLiteralValue(prop, context) +
                    ':' +
                    this._appendAggregatedArrayValueProjection(columns[prop]!, 'a_' + aggregateId + '_.' + this._escape(prop, true), context)
            }
            return 'json_arrayagg(json_object(' + jsonObject + '))'
        }
        if (isValueSource(aggregatedArrayColumns)) {
            return "concat('[', string_agg(" + this._appendJsonValueForWrappedAggregate('result', aggregatedArrayColumns, context, aggregateId) + ", ','), ']')"
        } else {
            const columns: FlatQueryColumns = {}
            flattenQueryColumns(aggregatedArrayColumns, columns, '')

            let result = ''
            for (const prop in columns) {
                if (result) {
                    result +=
                        ', ' +
                        this._appendUnsafeLiteralValue(', ' + JSON.stringify(prop) + ': ', context) +
                        ', ' +
                        this._appendJsonValueForWrappedAggregate(prop, columns[prop]!, context, aggregateId)
                } else {
                    result +=
                        this._appendUnsafeLiteralValue(JSON.stringify(prop) + ': ', context) +
                        ', ' +
                        this._appendJsonValueForWrappedAggregate(prop, columns[prop]!, context, aggregateId)
                }
            }

            return `concat('[', string_agg(concat('{', ` + result + `, '}'), ','), ']')`
        }
    }
    private _appendJsonValueForWrappedAggregate(prop: string, valueSource: AnyValueSource, context: SqlBuildContext, aggregateId: number): string {
        return this._appendJsonValue(valueSource, 'a_' + aggregateId + '_.' + this._escape(prop, true), context)
    }
    protected override _appendFragmentParam(value: SqlPart, context: SqlBuildContext): string {
        if (isUuidText(value)) {
            // The SQL around it is the user's: the text of the uuid is written as it leaves the database
            return this._uuidAsText(this._appendConditionSql(value, context, false))
        }
        return this._appendConditionSql(value, context, false)
    }
    protected override _appendRawFragmentParam(value: SqlPart, context: SqlBuildContext): string {
        if (isUuidText(value)) {
            return this._uuidAsText(this._appendSql(value, context, false))
        }
        return this._appendSql(value, context, false)
    }
}
