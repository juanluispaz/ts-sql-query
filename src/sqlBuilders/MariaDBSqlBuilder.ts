import type { SqlBuildContext } from '../internal/SqlBuildContext.js'
import type { DataTypeClass } from '../TypeAdapter.js'
import { AbstractMySqlMariaDBSqlBuilder } from './AbstractMySqlMariaDBSqlBuilder.js'
import type { FlatQueryColumns, InsertData, SelectData, ToSql } from './SqlBuilder.js'
import type { DBColumn } from '../utils/Column.js'
import { isMariaDBReservedWord } from '../utils/mySqlMariaDB/mariaDBReservedWords.js'
import type { AnyValueSource, IExecutableDeleteQuery, IExecutableInsertQuery, IExecutableSelectQuery, IExecutableUpdateQuery } from '../typeSystem/valueSource.js'
import { UuidTextType } from '../typeSystem/uuidText.js'
import { __valueOperandClassOf } from '../typeSystem/dataTypeClasses.js'
import { __asDBColumnValueSource } from '../typeSystem/valueSourceFactory.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'

export class MariaDBSqlBuilder extends AbstractMySqlMariaDBSqlBuilder {
    // MariaDB 10.5+ reads a column of the row in its on duplicate key update with a subquery over a derived table of
    // the table (measured on 10.5.29 and 13.0.2; 10.4 and 10.3 reject the outer reference, 1054)
    override _supportOldRowReadInOnDuplicateKeyUpdate(): boolean {
        return this._connectionConfiguration.compatibilityVersion >= 10_005_000
    }
    declare mariaDB: true
    // MariaDB 10.4.0 added DOUBLE as a cast target.
    override _supportCastAsDouble(): boolean {
        return this._connectionConfiguration.compatibilityVersion >= 10_004_000
    }
    override _isReservedKeyword(word: string): boolean {
        return isMariaDBReservedWord(word)
    }
    _getUuidStrategy(): 'string' | 'uuid' {
        // 'string as sent' stores a uuid as 'string' does; only the connection reads it otherwise
        const strategy = this._connectionConfiguration.uuidStrategy
        return strategy === 'string as sent' ? 'string' : strategy as any || 'uuid'
    }
    /**
     * A uuid is in a native UUID column (MariaDB 10.7+): an expression whose operands are a UUID and a text that isn't
     * a uuid has the type UUID, and gives NULL for that text (ifnull, coalesce, case, greatest, the columns of a union;
     * measured on 13.0.2), and a UUID doesn't order as its text. The text of a uuid (`asString()`) is then written as a
     * char where it meets another text and where a text is computed from it with its SQL (`valueWhenNull`,
     * `nullIfValue`, `min`, `max`: the result is a text, compared or ordered later as a text), and as it is everywhere
     * else.
     */
    _hasNativeUuid(): boolean {
        return this._getUuidStrategy() === 'uuid' && this._connectionConfiguration.compatibilityVersion >= 10_007_000
    }
    _isUuidText(value: unknown): boolean {
        return value instanceof UuidTextType
    }
    _appendUuidTextAsChar(sql: string): string {
        return 'cast(' + sql + ' as char(36))'
    }
    override _valueWhenNull(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._hasNativeUuid() && (this._isUuidText(valueSource) || this._isUuidText(value))) {
            return this._appendUuidTextFunction2AsChar('ifnull(', context, valueSource, value, typeClass)
        }
        return super._valueWhenNull(context, valueSource, value, typeClass)
    }
    override _nullIfValue(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._hasNativeUuid() && (this._isUuidText(valueSource) || this._isUuidText(value))) {
            return this._appendUuidTextFunction2AsChar('nullif(', context, valueSource, value, typeClass)
        }
        return super._nullIfValue(context, valueSource, value, typeClass)
    }
    /** A function of two operands, each text of a uuid written as a char (see _hasNativeUuid) */
    _appendUuidTextFunction2AsChar(functionStart: string, context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        const receiver = this._appendSql(valueSource, context, false)
        const operand = this._appendValue(value, context, __valueOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
        return functionStart + (this._isUuidText(valueSource) ? this._appendUuidTextAsChar(receiver) : receiver) + ', ' + (this._isUuidText(value) ? this._appendUuidTextAsChar(operand) : operand) + ')'
    }
    override _max(context: SqlBuildContext, value: any): string {
        if (this._hasNativeUuid() && this._isUuidText(value)) {
            return 'max(' + this._appendUuidTextAsChar(this._appendSql(value, context, false)) + ')'
        }
        return super._max(context, value)
    }
    override _min(context: SqlBuildContext, value: any): string {
        if (this._hasNativeUuid() && this._isUuidText(value)) {
            return 'min(' + this._appendUuidTextAsChar(this._appendSql(value, context, false)) + ')'
        }
        return super._min(context, value)
    }
    override _uuidTextKeepsTheUuidType(): boolean {
        return this._hasNativeUuid()
    }
    override _appendUuidTextAsText(sql: string): string {
        return this._appendUuidTextAsChar(sql)
    }
    override _appendFragmentParam(value: AnyValueSource, context: SqlBuildContext): string {
        // The SQL around a value of a fragment is the user's: a uuid text is written as a char
        if (this._hasNativeUuid() && this._isUuidText(value)) {
            return this._appendUuidTextAsChar(this._appendConditionSql(value, context, false))
        }
        return super._appendFragmentParam(value, context)
    }
    override _appendRawFragmentParam(value: AnyValueSource | IExecutableSelectQuery<any, any, any> | IExecutableInsertQuery<any, any> | IExecutableUpdateQuery<any, any> | IExecutableDeleteQuery<any, any>, context: SqlBuildContext): string {
        if (this._hasNativeUuid() && this._isUuidText(value)) {
            return this._appendUuidTextAsChar(this._appendSql(value, context, false))
        }
        return super._appendRawFragmentParam(value, context)
    }
    override _supportOrderByWhenAggregateArray(): boolean {
        return true
    }
    override _supportLimitWhenAggregateArray(): boolean {
        return true
    }
    override _appendRawColumnNameForValuesForInsert(column: DBColumn, _context: SqlBuildContext): string {
        // MariaDB 10.3 renamed the VALUES() function to VALUE() to avoid clashing
        // with the standard Table Value Constructors syntax introduced in the same
        // release (MDEV-12172). The legacy VALUES() name still works inside
        // ON DUPLICATE KEY UPDATE but VALUE() is the preferred form on every
        // version that recognises it.
        if (this._connectionConfiguration.compatibilityVersion >= 10_003_003) {
            const nodeColumn = __asDBColumnValueSource(column)
            return 'value(' + this._escape(nodeColumn.__name, true) + ')'
        }
        return super._appendRawColumnNameForValuesForInsert(column, _context)
    }
    override _appendRawColumnName(column: DBColumn, context: SqlBuildContext): string {
        // MariaDB 13.0.1 added UPDATE ... RETURNING with the OLD_VALUE(col) function
        // (MDEV-5092) to reference a column's value from before the update; bare
        // column references inside RETURNING already return the post-update value,
        // so no special handling is needed for the new-value side.
        if (this._connectionConfiguration.compatibilityVersion >= 13_000_001) {
            const nodeColumn = __asDBColumnValueSource(column)
            const tableOrView = nodeColumn.__tableOrView
            if (__asTableOrViewRoot(tableOrView).__oldValues) {
                return 'old_value(' + this._escape(nodeColumn.__name, true) + ')'
            }
        }
        return super._appendRawColumnName(column, context)
    }
    override _nextSequenceValue(_context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass): string {
        // MariaDB sequences (MDEV-10139, MariaDB 10.3.0) expose NEXTVAL(seq) for the
        // function form and the SQL-standard NEXT VALUE FOR seq alias; we emit the
        // function form because it accepts a regular (back-tick-escaped) identifier.
        return 'nextval(' + this._escape(sequenceName, false) + ')'
    }
    override _currentSequenceValue(_context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass): string {
        // LASTVAL(seq) returns the most recent NEXTVAL(seq) issued in the current
        // connection (NULL if none); equivalent to PostgreSQL's currval() and to
        // the SQL-standard PREVIOUS VALUE FOR seq.
        return 'lastval(' + this._escape(sequenceName, false) + ')'
    }
    override _buildInsertReturning(query: InsertData, context: SqlBuildContext): string {
        if (this._connectionConfiguration.compatibilityVersion >= 10_005_000 || query.__from || query.__multiple || query.__columns || query.__onConflictUpdateSets) {
            return super._buildInsertReturning(query, context)
        }
        this._setContainsInsertReturningClause(context, false)
        return ''
    }
    /**
     * The distinct of an aggregated array stays inside `json_arrayagg`, which compares what goes in the JSON, also a
     * converted value: MariaDB doesn't see a column of the outer query inside a derived table (error 1054, `Unknown
     * column`), so a correlated select can't be written over a select of the distinct values
     */
    override _getDistinctAggregatedArrayToWrap(_query: SelectData, _columns: FlatQueryColumns): undefined {
        return undefined
    }
    override _appendAggregateArrayClauses(query: SelectData | undefined, context: SqlBuildContext): string {
        let result = ''
        if (query && query.__asInlineAggregatedArrayValue && !context.aggregateArrayWrapped) {
            if (this._supportOrderByWhenAggregateArray()) {
                result += this._buildAggregateArrayOrderBy(query, context, true)
            }
            if (this._supportLimitWhenAggregateArray()) {
                result += this._buildSelectLimitOffset(query, context)
            }
        }
        return result
    }
}
