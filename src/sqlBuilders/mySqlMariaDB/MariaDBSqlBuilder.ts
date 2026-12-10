import type { SqlBuildContext } from '../SqlBuildContext.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import { AbstractMySqlMariaDBSqlBuilder } from './AbstractMySqlMariaDBSqlBuilder.js'
import type { FlatQueryColumns, InsertData, SelectData } from '../SqlBuilder.js'
import type { DBColumn } from '../../tables/Column.js'
import { isMariaDBReservedWord } from './mariaDBReservedWords.js'
import { isUuidText } from '../uuidTextSql.js'
import { SqlOperation0Node } from '../../nodes/operations.js'
import { asDBColumnValueSource } from '../../nodes/column.js'
import { tableOrViewImplOf } from '../../tables/TableOrViewImpl.js'
import type { SqlPart } from '../../nodes/queryPart.js'
import { impl } from '../../nodes/impl.js'
import type { database } from '../../vocabulary/marks.js'
import type { ConnectionConfiguration } from '../../queryRunners/QueryRunner.js'

/** What the connection of MariaDB gives its SQL builder */
interface MariaDBSqlBuilderConfiguration extends ConnectionConfiguration {
    readonly uuidStrategy?: 'string' | 'string as sent' | 'uuid'
}

export class MariaDBSqlBuilder extends AbstractMySqlMariaDBSqlBuilder<MariaDBSqlBuilderConfiguration> {
    // MariaDB 10.5+ reads a column of the row in its on duplicate key update with a subquery over a derived table of
    // the table (measured on 10.5.29 and 13.0.2; 10.4 and 10.3 reject the outer reference, 1054)
    protected override supportOldRowReadInOnDuplicateKeyUpdate(): boolean {
        return this.connectionConfiguration.compatibilityVersion >= 10_005_000
    }
    declare [database]: 'mariaDB'
    // MariaDB 10.4.0 added DOUBLE as a cast target.
    protected override supportCastAsDouble(): boolean {
        return this.connectionConfiguration.compatibilityVersion >= 10_004_000
    }
    // `true` alone in a group by or an order by is the first column (measured on 10.3.39 and 13.0.2)
    protected override booleanLiteralIsAPosition(): boolean {
        return true
    }
    override isReservedKeyword(word: string): boolean {
        return isMariaDBReservedWord(word)
    }
    // MariaDB 10.3 rejects a where without a from
    protected override fromNoTableBeforeWhere(): string {
        return this.connectionConfiguration.compatibilityVersion < 10_004_000 ? ' from dual' : ''
    }
    protected getUuidStrategy(): 'string' | 'uuid' {
        // 'string as sent' stores a uuid as 'string' does; only the connection reads it otherwise
        const strategy = this.connectionConfiguration.uuidStrategy
        return strategy === 'string as sent' ? 'string' : strategy || 'uuid'
    }
    /**
     * A uuid is in a native UUID column (MariaDB 10.7+): an expression whose operands are a UUID and a text that isn't a
     * uuid has the type UUID and gives NULL for that text (measured on 13.0.2), and a UUID doesn't order as its text.
     * Where the text of a uuid is written as a char: README.md, "The text of a uuid in a comparison".
     */
    private hasNativeUuid(): boolean {
        return this.getUuidStrategy() === 'uuid' && this.connectionConfiguration.compatibilityVersion >= 10_007_000
    }
    // The text of a constant uuid is its parameter, sent as a text: it has no UUID type to convert
    private isNonConstantUuidText(value: unknown): boolean {
        return isUuidText(value) && !(value instanceof SqlOperation0Node && value.receiver.isConstValue())
    }
    private appendUuidTextAsChar(sql: string): string {
        return 'cast(' + sql + ' as char(36))'
    }
    override valueWhenNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.hasNativeUuid() && (this.isNonConstantUuidText(valueSource) || this.isNonConstantUuidText(value))) {
            return this.appendUuidTextFunction2AsChar('ifnull(', context, valueSource, value, typeClass)
        }
        return super.valueWhenNull(context, valueSource, value, typeClass)
    }
    override nullIfValue(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.hasNativeUuid() && (this.isNonConstantUuidText(valueSource) || this.isNonConstantUuidText(value))) {
            return this.appendUuidTextFunction2AsChar('nullif(', context, valueSource, value, typeClass)
        }
        return super.nullIfValue(context, valueSource, value, typeClass)
    }
    /** A function of two operands, each text of a uuid written as a char (see hasNativeUuid) */
    private appendUuidTextFunction2AsChar(
        functionStart: string,
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        typeClass: DataTypeClass,
    ): string {
        const receiver = this.appendSql(valueSource, context, false)
        const operand = this.appendValueOperand(value, context, typeClass)
        return (
            functionStart +
            (this.isNonConstantUuidText(valueSource) ? this.appendUuidTextAsChar(receiver) : receiver) +
            ', ' +
            (this.isNonConstantUuidText(value) ? this.appendUuidTextAsChar(operand) : operand) +
            ')'
        )
    }
    protected override isUuidTextOfTheUuidType(value: unknown): boolean {
        return this.hasNativeUuid() && this.isNonConstantUuidText(value)
    }
    protected override uuidTextKeepsTheUuidType(): boolean {
        return this.hasNativeUuid()
    }
    override appendUuidTextAsText(sql: string): string {
        return this.appendUuidTextAsChar(sql)
    }
    protected override appendFragmentParam(value: SqlPart, context: SqlBuildContext): string {
        // The SQL around a value of a fragment is the user's: a uuid text is written as a char
        if (this.hasNativeUuid() && this.isNonConstantUuidText(value)) {
            return this.appendUuidTextAsChar(this.appendConditionSql(value, context, false))
        }
        return super.appendFragmentParam(value, context)
    }
    protected override appendRawFragmentParam(value: SqlPart, context: SqlBuildContext): string {
        if (this.hasNativeUuid() && this.isNonConstantUuidText(value)) {
            return this.appendUuidTextAsChar(this.appendSql(value, context, false))
        }
        return super.appendRawFragmentParam(value, context)
    }
    protected override supportAggregateOfTheOuterSelectInASelect(): boolean {
        // MariaDB reads it as an aggregate of that select when it is the column of a select of an in
        return false
    }
    protected override supportOrderByWhenAggregateArray(): boolean {
        return true
    }
    protected override supportLimitWhenAggregateArray(): boolean {
        return true
    }
    protected override appendRawColumnNameForValuesForInsert(column: DBColumn, _context: SqlBuildContext): string {
        // MariaDB 10.3 renamed VALUES() to VALUE() (MDEV-12172); VALUES() still works in on duplicate key update
        if (this.connectionConfiguration.compatibilityVersion >= 10_003_003) {
            const nodeColumn = asDBColumnValueSource(column)
            return 'value(' + this.escapedColumnName(nodeColumn) + ')'
        }
        return super.appendRawColumnNameForValuesForInsert(column, _context)
    }
    protected override appendRawColumnName(column: DBColumn, context: SqlBuildContext): string {
        // MariaDB 13.0.1 reads the value before the update with OLD_VALUE(col) in the returning (MDEV-5092)
        if (this.connectionConfiguration.compatibilityVersion >= 13_000_001) {
            const nodeColumn = asDBColumnValueSource(column)
            const tableOrView = nodeColumn[impl].tableOrView
            if (tableOrViewImplOf(tableOrView).oldValues) {
                return 'old_value(' + this.escapedColumnName(nodeColumn) + ')'
            }
        }
        return super.appendRawColumnName(column, context)
    }
    override nextSequenceValue(_context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass): string {
        // The function form, not NEXT VALUE FOR: it takes an escaped identifier
        return 'nextval(' + this.escape(sequenceName, false) + ')'
    }
    override currentSequenceValue(_context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass): string {
        // lastval(seq): the last nextval(seq) of the connection, as currval() of PostgreSQL
        return 'lastval(' + this.escape(sequenceName, false) + ')'
    }
    protected override buildInsertReturning(query: InsertData, context: SqlBuildContext): string {
        if (this.connectionConfiguration.compatibilityVersion >= 10_005_000 || query.from || query.multiple || query.columns || query.onConflictUpdateSets) {
            return super.buildInsertReturning(query, context)
        }
        this.setContainsInsertReturningClause(context, false)
        return ''
    }
    /**
     * The distinct of an aggregated array stays inside `json_arrayagg`, which compares what goes in the JSON, also a
     * converted value: MariaDB doesn't see a column of the outer query inside a derived table (error 1054, `Unknown
     * column`), so a correlated select can't be written over a select of the distinct values
     */
    protected override getDistinctAggregatedArrayToWrap(_query: SelectData, _columns: FlatQueryColumns): undefined {
        return undefined
    }
    protected override appendAggregateArrayClauses(query: SelectData | undefined, context: SqlBuildContext): string {
        let result = ''
        if (query && query.asInlineAggregatedArrayValue && !context.aggregateArrayWrapped) {
            if (this.supportOrderByWhenAggregateArray()) {
                result += this.buildAggregateArrayOrderBy(query, context, true)
            }
            if (this.supportLimitWhenAggregateArray()) {
                result += this.buildSelectLimitOffset(query, context)
            }
        }
        return result
    }
}
