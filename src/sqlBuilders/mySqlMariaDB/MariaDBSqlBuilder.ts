import type { SqlBuildContext } from '../SqlBuildContext.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import { AbstractMySqlMariaDBSqlBuilder, columnWrittenBy } from './AbstractMySqlMariaDBSqlBuilder.js'
import type { DeleteData, FlatQueryColumns, InsertData, SelectData, UpdateData, WithValuesData } from '../SqlBuilder.js'
import type { DBColumn } from '../../tables/Column.js'
import { isMariaDBReservedWord } from './mariaDBReservedWords.js'
import { isUuidText } from '../uuidTextSql.js'
import { SqlOperation0Node } from '../../nodes/operations.js'
import { type ColumnNode, asDBColumnValueSource } from '../../nodes/column.js'
import type { AnyValueSource } from '../../typeSystem/valueSource.js'
import { tableOrViewImplOf } from '../../tables/TableOrViewImpl.js'
import type { SqlPart } from '../../nodes/queryPart.js'
import { impl } from '../../nodes/impl.js'
import type { database } from '../../vocabulary/marks.js'
import type { ConnectionConfiguration } from '../../queryRunners/QueryRunner.js'
import { flattenQueryColumns } from '../../tables/queryColumns.js'
import { nodeOf } from '../../nodes/ValueSourceNode.js'
import { classOf, typeAdapterOf } from '../../nodes/adaptedTypeClass.js'
import { FragmentNode } from '../../nodes/fragments.js'
import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import { valueForMessage } from '../../errors/valueForMessage.js'

/** What the connection of MariaDB gives its SQL builder */
interface MariaDBSqlBuilderConfiguration extends ConnectionConfiguration {
    readonly uuidStrategy?: 'string' | 'string as sent' | 'uuid'
}

export class MariaDBSqlBuilder extends AbstractMySqlMariaDBSqlBuilder<MariaDBSqlBuilderConfiguration> {
    /** An update or a delete is being written, on a version that has no with there (writesWithsInline) */
    private writingAnUpdateOrDelete: boolean
    /** The rows of a Values are being written as selects (writesValuesAsSelects) */
    private writingValuesAsSelects: boolean

    constructor() {
        super()
        this.writingAnUpdateOrDelete = false
        this.writingValuesAsSelects = false
    }
    protected override writesValuesAsSelects(): boolean {
        return !!this.queryRunner.losesTheParamsOfValues
    }
    protected override buildWithValues(withValues: WithValuesData, context: SqlBuildContext): string {
        this.writingValuesAsSelects = this.writesValuesAsSelects()
        try {
            return super.buildWithValues(withValues, context)
        } finally {
            this.writingValuesAsSelects = false
        }
    }
    protected override appendValuesAsSelects(withValues: WithValuesData, context: SqlBuildContext): string {
        this.writingValuesAsSelects = this.writesValuesAsSelects()
        try {
            return super.appendValuesAsSelects(withValues, context)
        } finally {
            this.writingValuesAsSelects = false
        }
    }
    // A null parameter of a prepared statement is binary before MariaDB 10.6, and it makes binary the texts of its column
    // in the other rows, padded with zeros (measured through Bun SQL on 10.3, 10.4 and 10.5); a literal null doesn't
    protected override appendValueForColumn(column: DBColumn, value: unknown, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (this.writingValuesAsSelects && this.isSentAsNull(column, value)) {
            return 'null'
        }
        return super.appendValueForColumn(column, value, context, forceTypeCast)
    }
    private isSentAsNull(column: DBColumn, value: unknown): boolean {
        const typeClass = classOf(asDBColumnValueSource(column))
        const adapted = typeAdapterOf(typeClass) !== undefined
        if (adapted && (value === null || value === undefined)) {
            return this.isNullSent(this.transformParamToDB(value, typeClass))
        }
        return this.isElementWithoutValue(value, typeClass, adapted)
    }
    // MariaDB before 12.3 rejects a with before an update or a delete: each one is written inline
    protected override writesWithsInline(): boolean {
        return this.writingAnUpdateOrDelete
    }
    override buildUpdate(query: UpdateData, context: SqlBuildContext): string {
        this.writingAnUpdateOrDelete = this.connectionConfiguration.compatibilityVersion < 12_003_000
        try {
            return super.buildUpdate(query, context)
        } finally {
            this.writingAnUpdateOrDelete = false
        }
    }
    override buildDelete(query: DeleteData, context: SqlBuildContext): string {
        this.writingAnUpdateOrDelete = this.connectionConfiguration.compatibilityVersion < 12_003_000
        try {
            return super.buildDelete(query, context)
        } finally {
            this.writingAnUpdateOrDelete = false
        }
    }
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
     * Where the text of a uuid is written as a char: OPERATIONS.md, "The text of a uuid in a comparison".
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
    /**
     * Inside an expression of the returning, old_value() gives the value after the update (MDEV-40126), without an error:
     * there the old value of a column the set assigns is rejected. A fragment is the user's
     */
    protected override buildUpdateReturning(query: UpdateData, context: SqlBuildContext): string {
        const oldValues = query.oldValues
        if (query.columns && oldValues) {
            const columns: FlatQueryColumns = {}
            flattenQueryColumns(query.columns, columns, '')
            const oldTable = new Set([oldValues])
            for (const property in columns) {
                const node = nodeOf(columns[property]!)
                const column = columnWrittenBy(node.valueSource)
                if (node instanceof FragmentNode || (column && this.isReturnedAsItIs(columns[property]!, column, context))) {
                    continue
                }
                const oldColumns = new Set<DBColumn>()
                node.registerRequiredColumn(this, oldColumns, oldTable, 'all')
                if (oldColumns.size > 0 && this.assignsSomeOf(query, oldColumns)) {
                    throw new TsSqlProcessingError(
                        { reason: 'UNSUPPORTED_QUERY' },
                        'The column ' +
                            valueForMessage(property) +
                            ' of the returning computes a value with an old value of a column the set changes, and there MariaDB gives the new one: return the old value as a column of its own and compute it in your code',
                    )
                }
            }
        }
        return super.buildUpdateReturning(query, context)
    }
    /** Whether a column of the returning is written alone: neither converted by its type adapter nor compared, as a custom boolean is */
    private isReturnedAsItIs(value: AnyValueSource, column: ColumnNode, context: SqlBuildContext): boolean {
        return !this.columnWritesAComparisonAsCondition(column.column()) && this.appendResultColumnProjection(value, '', context) === ''
    }
    /** Whether the set of the update assigns some of the columns of its old values, or one is computed by the database */
    private assignsSomeOf(query: UpdateData, oldColumns: Set<DBColumn>): boolean {
        const assignments = this.updateAssignmentsOf(query)
        for (const column of oldColumns) {
            const { name, isComputed } = asDBColumnValueSource(column)[impl]
            if (isComputed) {
                return true
            }
            for (let i = 0, length = assignments.length; i < length; i++) {
                if (asDBColumnValueSource(assignments[i]!.column)[impl].name === name) {
                    return true
                }
            }
        }
        return false
    }
    // Before 10.5 there is no insert returning, and the last inserted id is the one of an auto_increment, not the value of
    // a sequence: last_insert_id(<value>) makes it that value. A row an on conflict may leave out would give one too
    protected override idColumnReadFromTheDriver(query: InsertData): DBColumn | undefined {
        if (this.connectionConfiguration.compatibilityVersion >= 10_005_000 || query.onConflictDoNothing || query.onConflictUpdateSets) {
            return undefined
        }
        return query.idColumn
    }
    protected override sequenceValueOfInsertedId(nextValue: string): string {
        return 'last_insert_id(' + nextValue + ')'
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
