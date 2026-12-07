import type { SqlBuildContext } from '../SqlBuildContext.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import type { AnyTableOrView } from '../../tables/TableOrViewLike.js'
import { AbstractMySqlMariaDBSqlBuilder } from './AbstractMySqlMariaDBSqlBuilder.js'
import type { InsertData, SelectData, WithQueryData } from '../SqlBuilder.js'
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
import type { SqlPart } from '../../nodes/queryPart.js'
import type { database } from '../../vocabulary/marks.js'
import type { ConnectionConfiguration } from '../../queryRunners/QueryRunner.js'

/** What the connection of MySQL gives its SQL builder */
interface MySqlConnectionConfiguration extends ConnectionConfiguration {
    readonly uuidStrategy?: 'string' | 'string as sent' | 'binary'
}

export class MySqlSqlBuilder extends AbstractMySqlMariaDBSqlBuilder<MySqlConnectionConfiguration> {
    declare [database]: 'mySql'
    // MySQL 8.0.17 added DOUBLE (and FLOAT / REAL) as cast targets.
    protected override _supportCastAsDouble(): boolean {
        return this.connectionConfiguration.compatibilityVersion >= 8_000_017
    }
    protected _getUuidStrategy(): 'string' | 'binary' {
        // 'string as sent' stores a uuid as 'string' does; only the connection reads it otherwise
        const strategy = this.connectionConfiguration.uuidStrategy
        return strategy === 'string as sent' ? 'string' : strategy || 'binary'
    }
    override _isReservedKeyword(word: string): boolean {
        return isMySqlReservedWord(word)
    }
    protected override _withValuesRowConstructorKeyword(): string {
        // A table value constructor needs `row(...)`: a bare `values (a, b)` is a parse error
        return 'row'
    }
    protected override _buildInsertReturning(_query: InsertData, context: SqlBuildContext): string {
        this._setContainsInsertReturningClause(context, false)
        return ''
    }
    protected override _appendRawColumnNameForValuesForInsert(column: DBColumn, context: SqlBuildContext): string {
        // MySQL 8.0.19 adds a row alias to insert … on duplicate key update (`as _new_`), and 8.0.20 deprecates values(col)
        if (this.connectionConfiguration.compatibilityVersion >= 8_000_019) {
            const nodeColumn = asDBColumnValueSource(column)
            return this._escape(this._updateNewAlias(), true) + '.' + this._escapedColumnName(nodeColumn)
        }
        return super._appendRawColumnNameForValuesForInsert(column, context)
    }
    protected override _buildInsertOnConflictBeforeReturning(query: InsertData, context: SqlBuildContext): string {
        if (this.connectionConfiguration.compatibilityVersion < 8_000_019) {
            return super._buildInsertOnConflictBeforeReturning(query, context)
        }

        if (query.from && !query.valuesForInsert) {
            // MySQL accepts the row alias only after `values (...)`, never after a select (a parse error): no alias, as on
            // MariaDB. When the set reads the row proposed, _buildInsertSelectSource makes the select a derived table `_new_`
            return super._buildInsertOnConflictBeforeReturning(query, context)
        }

        // With the row alias in scope, the target and `_new_` are both visible in the set, so an unqualified column is
        // ambiguous (ER_NON_UNIQ_ERROR, 1052): the columns of the target are qualified with its name (forceAliasFor)
        const oldForceAliasFor = context.forceAliasFor
        const oldForceAliasAs = context.forceAliasAs
        context.forceAliasFor = query.table
        context.forceAliasAs = tableOrViewImplOf(query.table).name
        const result = super._buildInsertOnConflictBeforeReturning(query, context)
        context.forceAliasFor = oldForceAliasFor
        context.forceAliasAs = oldForceAliasAs

        if (!result) {
            return result
        }
        if (query.from) {
            return result // `_new_` is the derived table of _buildInsertSelectSource
        }
        // The row alias must sit between the VALUES clause and ON DUPLICATE KEY UPDATE
        return ' as ' + this._escape(this._updateNewAlias(), true) + result
    }
    protected override _buildInsertSelectSource(
        query: InsertData,
        from: SelectData,
        columns: string,
        context: SqlBuildContext,
        columnsForInsert: { [name: string]: DBColumn | undefined },
    ): string {
        const select = super._buildInsertSelectSource(query, from, columns, context, columnsForInsert)
        if (this.connectionConfiguration.compatibilityVersion < 8_000_019 || !query.valuesForInsert) {
            return select
        }
        return 'select * from (' + select + ') as ' + this._escape(this._updateNewAlias(), true) + ' (' + columns + ')'
    }
    protected override _appendParam(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (sqlFamilyOf(typeClass) === 'uuid' && this._getUuidStrategy() === 'binary') {
            return 'uuid_to_bin(' + super._appendParam(value, context, typeClass, forceTypeCast) + ')'
        }
        return super._appendParam(value, context, typeClass, forceTypeCast)
    }
    protected override _appendColumnValue(value: AnyValueSource, context: SqlBuildContext, isOutermostQuery: boolean): string {
        if (isOutermostQuery && this._getUuidStrategy() === 'binary') {
            if (isUuidValueSource(asNodeValueSource(value))) {
                return 'bin_to_uuid(' + this._appendSql(nodeOf(value), context, false) + ')'
            }
        }
        return super._appendColumnValue(value, context, isOutermostQuery)
    }
    override _asString(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._getUuidStrategy() === 'string') {
            return this._appendSql(valueSource, context, false)
        }
        return 'bin_to_uuid(' + this._appendSql(valueSource, context, false) + ')'
    }
    // regexp_replace came with MySQL 8.0
    protected override _supportReplaceAllEmptyFind(): boolean {
        return this.connectionConfiguration.compatibilityVersion >= 8_000_000
    }
    protected override _regexpReplacementFirstGroup(): string {
        return '$1'
    }
    /** See README.md, "`replaceAll` with an empty text to look for": a parameter without a value has the character set binary */
    protected override _appendRegexpTextToEscape(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        const sql = this._appendValue(value, context, typeClass, forceTypeCast)
        if (value instanceof ValueSourceNode && value.isConstValue() && !this._isValue(value.getConstValue())) {
            return "concat('', " + sql + ')'
        }
        return sql
    }
    protected override _escapeRegexpReplacementText(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        // MySQL's regexp_replace (ICU) takes both `$` and `\` as metacharacters of the replacement: both are escaped
        if (typeof value === 'string') {
            return this._appendValue(value.replace(/[\\$]/g, '\\$&'), context, typeClass, forceTypeCast)
        }
        // The backslash first, so the backslash added for `$` is not doubled again
        return 'replace(' + super._escapeRegexpReplacementText(value, context, typeClass, forceTypeCast) + ", '$', '" + this._literalBackslash() + "$')"
    }
    protected override _appendAggregateArrayValue(value: AnyValueSource, distinct: boolean, context: SqlBuildContext): string {
        if (isUuidValueSource(asNodeValueSource(value)) && this._getUuidStrategy() === 'binary') {
            return 'bin_to_uuid(' + super._appendAggregateArrayValue(value, distinct, context) + ')'
        }
        return super._appendAggregateArrayValue(value, distinct, context)
    }
    protected override _aggregateArrayWrappedValue(value: AnyValueSource, sql: string): string {
        if (isUuidValueSource(asNodeValueSource(value)) && this._getUuidStrategy() === 'binary') {
            return 'bin_to_uuid(' + sql + ')'
        }
        return sql
    }

    protected override _buildWith(withData: WithQueryData, context: SqlBuildContext): string {
        if (this.connectionConfiguration.compatibilityVersion < 8_000_000) {
            // Before 8.0 MySQL has no with: each one is written inline where it is used
            return ''
        }
        return super._buildWith(withData, context)
    }
    protected override _appendTableOrViewNameForFrom(table: AnyTableOrView, context: SqlBuildContext): string {
        if (this.connectionConfiguration.compatibilityVersion < 8_000_000) {
            const withData = withDataOf(table)
            if (withData) {
                if (!isWithValuesData(withData)) {
                    if (withData.recursive) {
                        throw new TsSqlProcessingError({ reason: 'UNSUPPORTED_QUERY' }, 'Recursive queries are not supported in MySql compatibility mode')
                    }
                    return '(' + this._buildSelect(withData.selectData, context) + ')'
                } else {
                    throw new TsSqlProcessingError({ reason: 'UNSUPPORTED_QUERY' }, 'Values are not supported in MySql compatibility mode')
                }
            }
        }
        return super._appendTableOrViewNameForFrom(table, context)
    }
    protected override _appendTableOrViewNoAliasForFrom(table: AnyTableOrView, context: SqlBuildContext): string {
        if (this.connectionConfiguration.compatibilityVersion < 8_000_000) {
            // The with name must be used as alias
            if (withDataOf(table)) {
                return this._tableOrViewName(tableOrViewImplOf(table), context)
            }
        }

        return super._appendTableOrViewNoAliasForFrom(table, context)
    }
    protected override _needsSelectOrderByWrap(query: SelectData, context: SqlBuildContext): boolean {
        // A column of the select the query is grouped by, whose SQL carries parameters, is in the group by as its
        // position in the select. Written again inside an expression of the order by, it gets new parameters, and
        // MySQL doesn't take it as the grouped column (not in GROUP BY); written as its alias, MySQL takes a column of
        // the from with the same name before it. Over a query that wraps the select, the alias is the only column with
        // that name
        if (super._needsSelectOrderByWrap(query, context)) {
            return true
        }
        if (query.type !== 'plain') {
            return false
        }
        const orderBy = query.orderBy
        if (!orderBy) {
            return false
        }
        const customization = query.customization
        if (customization && (customization.beforeOrderByItems || customization.afterOrderByItems)) {
            // A raw fragment can refer to the columns of the tables, which aren't visible over the wrapping query
            return false
        }
        const groupByColumnNames = query.groupByColumnNames
        if (!groupByColumnNames) {
            return false
        }
        let result = false
        for (let i = 0, length = orderBy.length; i < length; i++) {
            const entry = orderBy[i]!
            const expression = entry.expression
            if (typeof expression !== 'string') {
                // An expression can refer to the columns of the tables, which aren't visible over the wrapping query
                return false
            }
            if (!this._isOrderByColumnInExpression(entry, query)) {
                continue
            }
            const selectColumn = this._getOrderBySelectColumnWithParams(entry, query, context)
            if (selectColumn) {
                const column = getQueryColumn(query.columns, expression)
                if (column && groupByColumnNames.has(column)) {
                    result = true
                }
            }
        }
        return result
    }
    protected override _setSafeTableOrView(context: SqlBuildContext, tableOrView: AnyTableOrView | undefined): void {
        if (this.connectionConfiguration.compatibilityVersion < 8_000_000) {
            // The inline query alias (from the with) always requires explicit name
            if (withDataOf(tableOrView)) {
                super._setSafeTableOrView(context, undefined)
                return
            }
        }
        super._setSafeTableOrView(context, tableOrView)
    }
    /**
     * From MySQL 8.0.19 a text with an offset is converted from it to the zone of the session, the zone of the database
     * (UTC), so the cast of the text gives the wall clock in UTC of its instant; before it, the offset is ignored and the
     * instant is computed (see AbstractMySqlMariaDBSqlBuilder)
     */
    protected override _zonedTextUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.connectionConfiguration.compatibilityVersion >= 8_000_019) {
            return 'cast(' + this._mySqlZonedTextDateTime(context, valueSource) + ' as datetime(6))'
        }
        return super._zonedTextUtc(context, valueSource)
    }
}
