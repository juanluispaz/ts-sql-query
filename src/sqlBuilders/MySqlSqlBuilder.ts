import type { SqlBuildContext } from '../internal/SqlBuildContext.js'
import type { DataTypeClass } from '../TypeAdapter.js'
import type { AnyTableOrView } from '../utils/ITableOrView.js'
import { AbstractMySqlMariaDBSqlBuilder } from './AbstractMySqlMariaDBSqlBuilder.js'
import type { InsertData, SelectData, ToSql, WithQueryData } from './SqlBuilder.js'
import { hasWithData, isWithValuesData } from './SqlBuilder.js'
import { getQueryColumn } from './queryColumns.js'
import { TsSqlProcessingError } from '../TsSqlError.js'
import type { DBColumn } from '../utils/Column.js'
import { isMySqlReservedWord } from '../utils/mySqlMariaDB/mySqlReservedWords.js'
import { __sqlFamilyOf } from '../typeSystem/dataTypes.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import { __isUuidValueSource } from '../typeSystem/valueSource.js'
import { __asDBColumnValueSource, __asNodeValueSource, isValueSource } from '../typeSystem/valueSourceFactory.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'

export class MySqlSqlBuilder extends AbstractMySqlMariaDBSqlBuilder {
    declare mySql: true
    // MySQL 8.0.17 added DOUBLE (and FLOAT / REAL) as cast targets.
    override _supportCastAsDouble(): boolean {
        return this._connectionConfiguration.compatibilityVersion >= 8_000_017
    }
    _getUuidStrategy(): 'string' | 'binary' {
        // 'string as sent' stores a uuid as 'string' does; only the connection reads it otherwise
        const strategy = this._connectionConfiguration.uuidStrategy
        return strategy === 'string as sent' ? 'string' : strategy as any || 'binary'
    }
    override _isReservedKeyword(word: string): boolean {
        return isMySqlReservedWord(word)
    }
    override _withValuesRowConstructorKeyword(): string {
        // A table value constructor needs `row(...)`: a bare `values (a, b)` is a parse error
        return 'row'
    }
    override _buildInsertReturning(_query: InsertData, context: SqlBuildContext): string {
        this._setContainsInsertReturningClause(context, false)
        return ''
    }
    override _appendRawColumnNameForValuesForInsert(column: DBColumn, context: SqlBuildContext): string {
        // MySQL 8.0.19 introduced a row alias for INSERT ... ON DUPLICATE KEY UPDATE
        // (`INSERT ... AS new ON DUPLICATE KEY UPDATE col = new.col`), and 8.0.20
        // deprecated the previous VALUES(col) function reference in favour of it.
        // ts-sql-query uses its canonical alias name '_new_' (see _updateNewAlias),
        // matching the convention used elsewhere in the library.
        if (this._connectionConfiguration.compatibilityVersion >= 8_000_019) {
            const nodeColumn = __asDBColumnValueSource(column)
            return this._escape(this._updateNewAlias(), true) + '.' + this._escape(nodeColumn.__name, true)
        }
        return super._appendRawColumnNameForValuesForInsert(column, context)
    }
    override _buildInsertOnConflictBeforeReturning(query: InsertData, context: SqlBuildContext): string {
        if (this._connectionConfiguration.compatibilityVersion < 8_000_019) {
            return super._buildInsertOnConflictBeforeReturning(query, context)
        }

        if (query.__from && !query.__valuesForInsert) {
            // INSERT ... SELECT form: MySQL accepts the `AS _new_` row alias only
            // after a `VALUES (...)` tuple, never after a SELECT source — placing
            // it there is a parse error near `as _new_ on duplicate key update`.
            // Without the alias the target table is the only relation visible in
            // the SET clause, so unqualified column references are unambiguous;
            // emit the same shape MariaDB does (no alias, no forced table
            // qualifier). When the SET clause reads the would-be-inserted row,
            // _buildInsertSelectSource makes the select a derived table named `_new_`.
            return super._buildInsertOnConflictBeforeReturning(query, context)
        }

        // With the row alias `_new_` in scope on MySQL 8.0.19+, both the target
        // table and `_new_` are visible inside the SET clause. Unqualified
        // column references to the target table therefore become ambiguous and
        // MySQL rejects them with `ER_NON_UNIQ_ERROR (1052): Column '<col>' in
        // field list is ambiguous`. We use the existing force-alias mechanism
        // (the same one `_buildUpdate` uses to emulate `oldValues`) to qualify
        // column references to the target table with the table's own name. The
        // `_appendRawColumnNameForValuesForInsert` override handles references
        // through `tTable.valuesForInsert()` separately, emitting `_new_.col`.
        const oldForceAliasFor = context.forceAliasFor
        const oldForceAliasAs = context.forceAliasAs
        context.forceAliasFor = query.__table
        context.forceAliasAs = __asTableOrViewRoot(query.__table).__name
        const result = super._buildInsertOnConflictBeforeReturning(query, context)
        context.forceAliasFor = oldForceAliasFor
        context.forceAliasAs = oldForceAliasAs

        if (!result) {
            return result
        }
        if (query.__from) {
            return result // `_new_` is the derived table of _buildInsertSelectSource
        }
        // The row alias must sit between the VALUES clause and ON DUPLICATE KEY UPDATE
        return ' as ' + this._escape(this._updateNewAlias(), true) + result
    }
    override _buildInsertSelectSource(query: InsertData, from: SelectData, columns: string, context: SqlBuildContext, columnsForInsert: { [name: string]: DBColumn | undefined }): string {
        const select = super._buildInsertSelectSource(query, from, columns, context, columnsForInsert)
        if (this._connectionConfiguration.compatibilityVersion < 8_000_019 || !query.__valuesForInsert) {
            return select
        }
        return 'select * from (' + select + ') as ' + this._escape(this._updateNewAlias(), true) + ' (' + columns + ')'
    }
    override _appendParam(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (__sqlFamilyOf(typeClass) === 'uuid' && this._getUuidStrategy() === 'binary') {
            return 'uuid_to_bin(' + super._appendParam(value, context, typeClass, forceTypeCast) + ')'
        }
        return super._appendParam(value, context, typeClass, forceTypeCast)
    }
    override _appendColumnValue(value: AnyValueSource, context: SqlBuildContext, isOutermostQuery: boolean): string {
        if (isOutermostQuery && this._getUuidStrategy() === 'binary') {
            if (__isUuidValueSource(__asNodeValueSource(value))) {
                return 'bin_to_uuid(' + this._appendSql(value, context, false) + ')'
            }
        }
        return super._appendColumnValue(value, context, isOutermostQuery)
    }
    override _asString(context: SqlBuildContext, valueSource: ToSql): string {
        if (this._getUuidStrategy() === 'string') {
            return this._appendSql(valueSource, context, false)
        }
        return 'bin_to_uuid(' + this._appendSql(valueSource, context, false) + ')'
    }
    // regexp_replace came with MySQL 8.0
    override _supportReplaceAllEmptyFind(): boolean {
        return this._connectionConfiguration.compatibilityVersion >= 8_000_000
    }
    override _regexpReplacementFirstGroup(): string {
        return '$1'
    }
    /**
     * A parameter without a value has the character set binary: the replace that escapes it gives a binary text, and
     * regexp_replace rejects it with a text of another character set. In a concat with a text it takes the character
     * set of that text, keeping the collation of the other operands (a cast to char takes the one of the connection,
     * which another collation of the text rejects).
     */
    override _appendRegexpTextToEscape(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        const sql = this._appendValue(value, context, typeClass, forceTypeCast)
        if (isValueSource(value) && __asNodeValueSource(value).isConstValue() && !this._isValue(__asNodeValueSource(value).getConstValue())) {
            return "concat('', " + sql + ')'
        }
        return sql
    }
    override _escapeRegexpReplacementText(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        // MySQL's `REGEXP_REPLACE` uses the ICU engine, whose replacement treats BOTH `$`
        // (group references `$0` / `$1`) and `\` as metacharacters — unlike MariaDB/PostgreSQL,
        // where only `\` is special. Escape both with a leading backslash (`$` → `\$`,
        // `\` → `\\`) so the replacement stays literal, matching `replaceAll`.
        if (typeof value === 'string') {
            return this._appendValue(value.replace(/[\\$]/g, '\\$&'), context, typeClass, forceTypeCast)
        }
        // The backslash first, so the backslash added for `$` is not doubled again
        return "replace(" + super._escapeRegexpReplacementText(value, context, typeClass, forceTypeCast) + ", '$', '" + this._literalBackslash() + "$')"
    }
    override _appendAggregateArrayValue(value: AnyValueSource, distinct: boolean, context: SqlBuildContext): string {
        if (__isUuidValueSource(__asNodeValueSource(value)) && this._getUuidStrategy() === 'binary') {
            return 'bin_to_uuid(' + super._appendAggregateArrayValue(value, distinct, context) + ')'
        }
        return super._appendAggregateArrayValue(value, distinct, context)
    }
    override _aggregateArrayWrappedValue(value: AnyValueSource, sql: string): string {
        if (__isUuidValueSource(__asNodeValueSource(value)) && this._getUuidStrategy() === 'binary') {
            return 'bin_to_uuid(' + sql + ')'
        }
        return sql
    }

    override _buildWith(withData: WithQueryData, context: SqlBuildContext): string {
        if (this._connectionConfiguration.compatibilityVersion < 8_000_000) {
            // No with should be generated
            return ''
        }
        return super._buildWith(withData, context)
    }
    override _appendTableOrViewNameForFrom(table: AnyTableOrView, context: SqlBuildContext): string {
        if (this._connectionConfiguration.compatibilityVersion < 8_000_000) {
            // The with clause must be expanded inline when it is required
            if (hasWithData(table)) {
                if (!isWithValuesData(table)) {
                    if (table.__recursive) {
                        throw new TsSqlProcessingError({ reason: 'UNSUPPORTED_QUERY' }, 'Recursive queries are not supported in MySql compatibility mode')
                    }
                    return '(' + this._buildSelect(table.__selectData, context) + ')'
                } else {
                    throw new TsSqlProcessingError({ reason: 'UNSUPPORTED_QUERY' }, 'Values are not supported in MySql compatibility mode')
                }
            }
        }
        return super._appendTableOrViewNameForFrom(table, context)
    }
    override _appendTableOrViewNoAliasForFrom(table: AnyTableOrView, context: SqlBuildContext): string {
        if (this._connectionConfiguration.compatibilityVersion < 8_000_000) {
            // The with name must be used as alias
            if (hasWithData(table)) {
                return this._tableOrViewName(__asTableOrViewRoot(table), context)
            }
        }

        return super._appendTableOrViewNoAliasForFrom(table, context)
    }
    override _needsSelectOrderByWrap(query: SelectData, context: SqlBuildContext): boolean {
        // A column of the select the query is grouped by, whose SQL carries parameters, is in the group by as its
        // position in the select. Written again inside an expression of the order by, it gets new parameters, and
        // MySQL doesn't take it as the grouped column (not in GROUP BY); written as its alias, MySQL takes a column of
        // the from with the same name before it. Over a query that wraps the select, the alias is the only column with
        // that name
        if (super._needsSelectOrderByWrap(query, context)) {
            return true
        }
        if (query.__type !== 'plain') {
            return false
        }
        const orderBy = query.__orderBy
        if (!orderBy) {
            return false
        }
        const customization = query.__customization
        if (customization && (customization.beforeOrderByItems || customization.afterOrderByItems)) {
            // A raw fragment can refer to the columns of the tables, which aren't visible over the wrapping query
            return false
        }
        const groupByColumnNames = query.__groupByColumnNames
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
            if (selectColumn && groupByColumnNames.has(getQueryColumn(query.__columns, expression)!)) {
                result = true
            }
        }
        return result
    }
    override _setSafeTableOrView(context: SqlBuildContext, tableOrView: AnyTableOrView | undefined): void {
        if (this._connectionConfiguration.compatibilityVersion < 8_000_000) {
            // The inline query alias (from the with) always requires explicit name
            if (hasWithData(tableOrView)) {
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
    override _zonedTextUtc(context: SqlBuildContext, valueSource: ToSql): string {
        if (this._connectionConfiguration.compatibilityVersion >= 8_000_019) {
            return 'cast(' + this._mySqlZonedTextDateTime(context, valueSource) + ' as datetime(6))'
        }
        return super._zonedTextUtc(context, valueSource)
    }
}
