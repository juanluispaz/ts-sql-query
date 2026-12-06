import type { SqlBuildContext } from '../SqlBuildContext.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import { AbstractMySqlMariaDBSqlBuilder } from './AbstractMySqlMariaDBSqlBuilder.js'
import type { FlatQueryColumns, InsertData, SelectData } from '../SqlBuilder.js'
import type { DBColumn } from '../../tables/Column.js'
import { isMariaDBReservedWord } from './mariaDBReservedWords.js'
import { isUuidText } from '../uuidTextSql.js'
import { SqlOperation0Node } from '../../nodes/operations.js'
import { valueOperandClassOf } from '../../typeSystem/dataTypeClasses.js'
import { asDBColumnValueSource } from '../../nodes/column.js'
import { tableOrViewImplOf } from '../../tables/TableOrViewImpl.js'
import type { SqlPart } from '../../nodes/queryPart.js'
import { impl } from '../../nodes/impl.js'
import type { database } from '../../vocabulary/marks.js'

export class MariaDBSqlBuilder extends AbstractMySqlMariaDBSqlBuilder {
    // MariaDB 10.5+ reads a column of the row in its on duplicate key update with a subquery over a derived table of
    // the table (measured on 10.5.29 and 13.0.2; 10.4 and 10.3 reject the outer reference, 1054)
    protected override _supportOldRowReadInOnDuplicateKeyUpdate(): boolean {
        return this.connectionConfiguration.compatibilityVersion >= 10_005_000
    }
    declare [database]: 'mariaDB'
    // MariaDB 10.4.0 added DOUBLE as a cast target.
    protected override _supportCastAsDouble(): boolean {
        return this.connectionConfiguration.compatibilityVersion >= 10_004_000
    }
    override _isReservedKeyword(word: string): boolean {
        return isMariaDBReservedWord(word)
    }
    protected _getUuidStrategy(): 'string' | 'uuid' {
        // 'string as sent' stores a uuid as 'string' does; only the connection reads it otherwise
        const strategy = this.connectionConfiguration.uuidStrategy
        return strategy === 'string as sent' ? 'string' : strategy as any || 'uuid'
    }
    /**
     * A uuid is in a native UUID column (MariaDB 10.7+): an expression whose operands are a UUID and a text that isn't a
     * uuid has the type UUID and gives NULL for that text (measured on 13.0.2), and a UUID doesn't order as its text.
     * Where the text of a uuid is written as a char: README.md, "The text of a uuid in a comparison".
     */
    private _hasNativeUuid(): boolean {
        return this._getUuidStrategy() === 'uuid' && this.connectionConfiguration.compatibilityVersion >= 10_007_000
    }
    // The text of a constant uuid is its parameter, sent as a text: it has no UUID type to convert
    private _isUuidText(value: unknown): boolean {
        return isUuidText(value) && !(value instanceof SqlOperation0Node && value.receiver.isConstValue())
    }
    private _appendUuidTextAsChar(sql: string): string {
        return 'cast(' + sql + ' as char(36))'
    }
    override _valueWhenNull(context: SqlBuildContext, valueSource: SqlPart, value: any, typeClass: DataTypeClass): string {
        if (this._hasNativeUuid() && (this._isUuidText(valueSource) || this._isUuidText(value))) {
            return this._appendUuidTextFunction2AsChar('ifnull(', context, valueSource, value, typeClass)
        }
        return super._valueWhenNull(context, valueSource, value, typeClass)
    }
    override _nullIfValue(context: SqlBuildContext, valueSource: SqlPart, value: any, typeClass: DataTypeClass): string {
        if (this._hasNativeUuid() && (this._isUuidText(valueSource) || this._isUuidText(value))) {
            return this._appendUuidTextFunction2AsChar('nullif(', context, valueSource, value, typeClass)
        }
        return super._nullIfValue(context, valueSource, value, typeClass)
    }
    /** A function of two operands, each text of a uuid written as a char (see _hasNativeUuid) */
    private _appendUuidTextFunction2AsChar(functionStart: string, context: SqlBuildContext, valueSource: SqlPart, value: any, typeClass: DataTypeClass): string {
        const receiver = this._appendSql(valueSource, context, false)
        const operand = this._appendValue(value, context, valueOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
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
    protected override _uuidTextKeepsTheUuidType(): boolean {
        return this._hasNativeUuid()
    }
    override _appendUuidTextAsText(sql: string): string {
        return this._appendUuidTextAsChar(sql)
    }
    protected override _appendFragmentParam(value: SqlPart, context: SqlBuildContext): string {
        // The SQL around a value of a fragment is the user's: a uuid text is written as a char
        if (this._hasNativeUuid() && this._isUuidText(value)) {
            return this._appendUuidTextAsChar(this._appendConditionSql(value, context, false))
        }
        return super._appendFragmentParam(value, context)
    }
    protected override _appendRawFragmentParam(value: SqlPart, context: SqlBuildContext): string {
        if (this._hasNativeUuid() && this._isUuidText(value)) {
            return this._appendUuidTextAsChar(this._appendSql(value, context, false))
        }
        return super._appendRawFragmentParam(value, context)
    }
    protected override _supportOrderByWhenAggregateArray(): boolean {
        return true
    }
    protected override _supportLimitWhenAggregateArray(): boolean {
        return true
    }
    protected override _appendRawColumnNameForValuesForInsert(column: DBColumn, _context: SqlBuildContext): string {
        // MariaDB 10.3 renamed VALUES() to VALUE() (MDEV-12172); VALUES() still works in on duplicate key update
        if (this.connectionConfiguration.compatibilityVersion >= 10_003_003) {
            const nodeColumn = asDBColumnValueSource(column)
            return 'value(' + this._escapedColumnName(nodeColumn) + ')'
        }
        return super._appendRawColumnNameForValuesForInsert(column, _context)
    }
    protected override _appendRawColumnName(column: DBColumn, context: SqlBuildContext): string {
        // MariaDB 13.0.1 reads the value before the update with OLD_VALUE(col) in the returning (MDEV-5092)
        if (this.connectionConfiguration.compatibilityVersion >= 13_000_001) {
            const nodeColumn = asDBColumnValueSource(column)
            const tableOrView = nodeColumn[impl].tableOrView
            if (tableOrViewImplOf(tableOrView).oldValues) {
                return 'old_value(' + this._escapedColumnName(nodeColumn) + ')'
            }
        }
        return super._appendRawColumnName(column, context)
    }
    override _nextSequenceValue(_context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass): string {
        // The function form, not NEXT VALUE FOR: it takes an escaped identifier
        return 'nextval(' + this._escape(sequenceName, false) + ')'
    }
    override _currentSequenceValue(_context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass): string {
        // lastval(seq): the last nextval(seq) of the connection, as currval() of PostgreSQL
        return 'lastval(' + this._escape(sequenceName, false) + ')'
    }
    protected override _buildInsertReturning(query: InsertData, context: SqlBuildContext): string {
        if (this.connectionConfiguration.compatibilityVersion >= 10_005_000 || query.from || query.multiple || query.columns || query.onConflictUpdateSets) {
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
    protected override _getDistinctAggregatedArrayToWrap(_query: SelectData, _columns: FlatQueryColumns): undefined {
        return undefined
    }
    protected override _appendAggregateArrayClauses(query: SelectData | undefined, context: SqlBuildContext): string {
        let result = ''
        if (query && query.asInlineAggregatedArrayValue && !context.aggregateArrayWrapped) {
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
