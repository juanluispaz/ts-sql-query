import { withFieldsOf } from '../../nodes/durationOfFields.js'
import type { SelectColumnSql, SqlBuildContext } from '../SqlBuildContext.js'
import { mySqlMariaDBOperationsThatNeedParenthesis } from './mySqlMariaDBOperationsThatNeedParenthesis.js'
import type { SqlOperation, SelectData, InsertData, UpdateData, DeleteData, OrderByEntry, PlainSelectData } from '../SqlBuilder.js'
import { getQueryColumn } from '../../tables/queryColumns.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import { AbstractSqlBuilder } from '../AbstractSqlBuilder.js'
import { endOfQuotedNamePart } from '../AbstractSqlBuilderCore.js'
import { uuidTextAsTextValue } from '../uuidTextSql.js'
import { ZonedTextInstantOperand, withChangesOnlyWholeTime, zonedTextInstantValue, type PlainTemporalDifferenceSql } from '../temporalSql.js'
import { type DBColumn, getColumnOfObject } from '../../tables/Column.js'
import { columnPathsOf } from '../../tables/columnPaths.js'
import type { AnyTableOrView } from '../../tables/TableOrViewLike.js'
import { isColumn } from '../../nodes/nodeQuestions.js'
import { asDBColumnValueSource } from '../../nodes/column.js'
import { isValueSource } from '../../nodes/valueSourceRoot.js'
import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import type { AnyValueSource } from '../../typeSystem/valueSource.js'
import { classOf } from '../../nodes/adaptedTypeClass.js'
import { registeredDataType } from '../../typeSystem/dataTypeRegistry.js'
import { isZeroDuration } from '../../values/temporal/durationValues.js'
import {
    hasOnlyConstantFields,
    plainTemporalFieldsOf,
    type PlainTemporalConstantFields,
    type PlainTemporalFields,
} from '../../typeSystem/temporalOptions/plainTemporalFields.js'
import { tableOrViewImplOf } from '../../tables/TableOrViewImpl.js'
import { type SqlPart, LibraryObject, registerRequiredColumnOf } from '../../nodes/queryPart.js'
import { impl } from '../../nodes/impl.js'
import { SelectColumnReferenceNode } from '../../nodes/selectColumnReference.js'
import { ValueSourceNode, nodeOf } from '../../nodes/ValueSourceNode.js'
import type { ConnectionConfiguration } from '../../queryRunners/QueryRunner.js'
import { valueForMessage } from '../../errors/valueForMessage.js'

interface UpdateAssignment {
    readonly property: string
    readonly column: DBColumn
    readonly value: unknown
}

export class AbstractMySqlMariaDBSqlBuilder<CONFIG extends ConnectionConfiguration = ConnectionConfiguration> extends AbstractSqlBuilder<CONFIG> {
    override _currentInstant(_context: SqlBuildContext): string {
        // The UTC date and time of now with its microseconds, whatever the zone of the session
        return 'utc_timestamp(6)'
    }
    protected override _buildSelectWithColumnsInfoForCompound(
        query: SelectData,
        context: SqlBuildContext,
        columnsForInsert: { [name: string]: DBColumn | undefined },
        isOutermostQuery: boolean,
        needsGrouping: boolean,
    ): string {
        if (needsGrouping) {
            // MySQL 5.7 and MariaDB 10.3 don't accept a compound in parentheses as an operand of another one
            return (
                'select * from (' +
                this._buildSelectWithColumnsInfo(query, context, columnsForInsert, isOutermostQuery) +
                ') as _t_' +
                context.generateUnique() +
                '_'
            )
        }
        return super._buildSelectWithColumnsInfoForCompound(query, context, columnsForInsert, isOutermostQuery, needsGrouping)
    }
    protected override _operationsThatNeedParenthesis() {
        return mySqlMariaDBOperationsThatNeedParenthesis
    }
    protected override _usesInsertSupportWith(): boolean {
        // A leading `with ... insert into` is a parse error (ER_PARSE_ERROR); the with goes inside the select of the insert
        return false
    }
    /**
     * Whether the engine accepts DOUBLE as a cast target (MySQL 8.0.17, MariaDB 10.4.0). Without it,
     * `_appendCastAsDouble` falls back to a multiplication by an approximate literal.
     */
    protected _supportCastAsDouble(): boolean {
        return false
    }
    protected override _buildSelectGroupBy(
        query: PlainSelectData,
        context: SqlBuildContext,
        isOutermostQuery: boolean,
        selectColumnsSql?: Map<AnyValueSource, SelectColumnSql>,
    ): string {
        if (selectColumnsSql) {
            // In a having, MySQL and MariaDB resolve a name to a column of the group by written as a bare column
            // before the alias of the select: when they are different values, the alias would silently filter by
            // that column. The column of the select is marked to be written as its expression instead
            const groupBy = query.groupBy
            for (let i = 0, length = groupBy.length; i < length; i++) {
                const entry = groupBy[i]!
                if (!isColumn(entry)) {
                    continue
                }
                const nodeEntry = asDBColumnValueSource(entry)
                const entryName = nodeEntry[impl].name.toLowerCase()
                for (const [column, selectColumn] of selectColumnsSql) {
                    if (selectColumn.name.toLowerCase() !== entryName) {
                        continue
                    }
                    if (isColumn(column)) {
                        const nodeColumn = asDBColumnValueSource(column)
                        if (nodeColumn[impl].name === nodeEntry[impl].name && nodeColumn[impl].tableOrView === nodeEntry[impl].tableOrView) {
                            // The column of the select is that same column
                            continue
                        }
                    }
                    selectColumn.shadowedByGroupByColumn = true
                }
            }
        }
        return super._buildSelectGroupBy(query, context, isOutermostQuery, selectColumnsSql)
    }
    protected override _appendHavingCondition(having: ValueSourceNode, context: SqlBuildContext): string {
        // In a having, MySQL and MariaDB resolve a bare name to an alias of the select before a column of the table
        // that isn't grouped: the columns of the tables are written with the table name, so they never take an alias
        const oldSafeTableOrView = context.safeTableOrView
        this._setSafeTableOrView(context, undefined)
        const result = super._appendHavingCondition(having, context)
        this._setSafeTableOrView(context, oldSafeTableOrView)
        return result
    }
    override _appendSelectColumnReference(column: AnyValueSource, context: SqlBuildContext): string {
        const selectColumn = context.selectColumnsSql?.get(column)
        if (!selectColumn) {
            // Written as the expression: the parenthesis _needsParenthesis leaves out for the alias
            return this._appendSqlParenthesis(nodeOf(column), context, false)
        }
        if (selectColumn.shadowedByGroupByColumn) {
            // Its alias names a different column of the group by: written as the expression, which these databases
            // resolve against the columns of the group by
            return this._appendSqlParenthesis(nodeOf(column), context, false)
        }
        return this._appendSelectColumnReferenceSql(selectColumn, context)
    }
    protected override _needsParenthesis(value: SqlPart): boolean {
        if (value instanceof SelectColumnReferenceNode) {
            // A column of the select referred to in a having is written as its alias
            return false
        }
        return super._needsParenthesis(value)
    }
    protected override _needsParenthesisExcluding(value: SqlPart, excluding: keyof SqlOperation): boolean {
        if (value instanceof SelectColumnReferenceNode) {
            // A column of the select referred to in a having is written as its alias
            return false
        }
        return super._needsParenthesisExcluding(value, excluding)
    }
    protected override _appendSelectColumnReferenceSql(selectColumn: SelectColumnSql, context: SqlBuildContext): string {
        // In a having, a column outside an aggregate can only be referred to by its alias (written again, the
        // expression refers to columns that aren't grouped as they are: unknown column)
        return context.namesResultColumns
            ? this._appendResultColumnAlias(selectColumn.position - 1, selectColumn.name, context)
            : this._appendColumnAlias(selectColumn.name, context)
    }
    protected override _identifierOpenQuote(): string {
        return '`'
    }
    protected override _identifierCloseQuote(): string {
        return '`'
    }
    // With ANSI_QUOTES `"` quotes a name; without it, a text, where a backslash escapes: a part with one isn't taken
    protected override _endOfQuotedNamePart(identifier: string, i: number, alternativeQuotes: boolean): number {
        const end = super._endOfQuotedNamePart(identifier, i, alternativeQuotes)
        if (end >= 0 || !alternativeQuotes) {
            return end
        }
        const ansiEnd = endOfQuotedNamePart(identifier, i, '"', '"')
        if (ansiEnd < 0) {
            return -1
        }
        const backslash = identifier.indexOf('\\', i)
        return backslash >= 0 && backslash < ansiEnd ? -1 : ansiEnd
    }
    // MySQL and MariaDB accept both `lower(col)` and `col collate <name>` in the order by of a compound
    protected override _supportFunctionInCompoundOrderBy(): boolean {
        return true
    }
    protected override _supportCollateInCompoundOrderBy(): boolean {
        return true
    }
    protected override _supportOrderByColumnAliasInExpression(): boolean {
        // Inside an expression of the order by, MySQL and MariaDB take a column of the from with the same name before
        // the alias
        return false
    }
    protected override _appendOrderBySelectColumnWithParams(
        _selectColumn: SelectColumnSql,
        entry: OrderByEntry,
        query: SelectData,
        context: SqlBuildContext,
    ): string {
        // A parameter can't be repeated (each `?` is a new one): the expression is written again, with new parameters
        return this._appendOrderByColumnSourceAsInSelect(entry, query, context)
    }
    /**
     * Whether the ordering of the entry wraps the column in an expression: the null check that emulates `nulls first`
     * / `nulls last`, or the insensitive `lower(...)` / `collate`
     */
    protected _isOrderByColumnInExpression(entry: OrderByEntry, query: SelectData): boolean {
        switch (entry.order) {
            case 'asc nulls last':
            case 'desc nulls first':
            case 'asc nulls last insensitive':
            case 'desc nulls first insensitive':
                return true
            case 'insensitive':
            case 'asc insensitive':
            case 'desc insensitive':
            case 'asc nulls first insensitive':
            case 'desc nulls last insensitive':
                return this.connectionConfiguration.insensitiveCollation !== '' && this._isStringOrderByColumn(entry, query)
            default:
                return false
        }
    }
    protected override _supportOrderByNullsFirstLast(): boolean {
        return false
    }
    protected _buildAggregateArrayOrderBy(query: SelectData, context: SqlBuildContext, addSpace: boolean): string {
        const orderBy = query.orderBy
        if (!orderBy) {
            let orderByColumns = ''

            const customization = query.customization
            if (customization && customization.beforeOrderByItems) {
                orderByColumns += this._appendRawFragment(customization.beforeOrderByItems, context)
            }

            if (customization && customization.afterOrderByItems) {
                if (orderByColumns) {
                    orderByColumns += ', '
                }
                orderByColumns += this._appendRawFragment(customization.afterOrderByItems, context)
            }

            if (!orderByColumns) {
                return ''
            }
            return ' order by ' + orderByColumns
        }

        let orderByColumns = ''

        const customization = query.customization
        if (customization && customization.beforeOrderByItems) {
            orderByColumns += this._appendRawFragment(customization.beforeOrderByItems, context)
        }

        for (let i = 0, length = orderBy.length; i < length; i++) {
            const entry = orderBy[i]!
            if (orderByColumns) {
                orderByColumns += ', '
            }
            const order = entry.order
            if (!order) {
                orderByColumns += this._appendOrderByColumnExpression(entry, query, context)
            } else {
                orderByColumns += this._appendOrderByEntryEmulatingNulls(entry, order, true, query, context)
            }
        }

        if (customization && customization.afterOrderByItems) {
            if (orderByColumns) {
                orderByColumns += ', '
            }
            orderByColumns += this._appendRawFragment(customization.afterOrderByItems, context)
        }

        if (!orderByColumns) {
            return ''
        }
        if (addSpace) {
            return ' order by ' + orderByColumns
        } else {
            return 'order by ' + orderByColumns
        }
    }
    protected override _appendOrderByEmulatedColumnInsensitive(
        entry: OrderByEntry,
        asExpression: boolean,
        query: SelectData,
        context: SqlBuildContext,
    ): string {
        if (!asExpression) {
            return super._appendOrderByEmulatedColumnInsensitive(entry, asExpression, query, context)
        }
        const collation = this.connectionConfiguration.insensitiveCollation
        const expression = entry.expression
        const stringColumn = this._isStringOrderByColumn(entry, query)
        if (stringColumn && collation) {
            if (typeof expression === 'string') {
                const column = getQueryColumn(query.columns, expression)
                if (!column) {
                    throw new TsSqlProcessingError(
                        { reason: 'ORDER_BY_COLUMN_NOT_IN_SELECT', column: expression },
                        'Column ' + valueForMessage(expression) + ' included in the order by not found in the select clause',
                    )
                }
                return this._appendSqlParenthesis(nodeOf(column), context, false) + ' collate ' + this._collationName(collation)
            } else if (isValueSource(expression)) {
                return this._appendSqlParenthesis(nodeOf(expression), context, false) + ' collate ' + this._collationName(collation)
            }
        }
        return this._appendOrderByColumnExpression(entry, query, context)
    }
    protected override _buildSelectLimitOffset(query: SelectData, context: SqlBuildContext): string {
        let result = ''

        const limit = query.limit
        if (limit !== null && limit !== undefined) {
            result += ' limit ' + this._appendValue(limit, context, registeredDataType('int'), false)
        }

        const offset = query.offset
        if (offset !== null && offset !== undefined) {
            if (!result) {
                // MySQL and MariaDB need a limit before an offset
                result += ' limit 2147483647'
            }
            result += ' offset ' + this._appendValue(offset, context, registeredDataType('int'), false)
        }

        if (!result && context.aggregateArrayWrapped && this._hasOrderBy(query)) {
            // Without a limit MySQL/MariaDB ignore the order by of a derived table, so the aggregated
            // array comes out unordered (still the case on MySQL 26.10 and MariaDB 13.0); the number is
            // the max value of an int.
            result += ' limit 2147483647'
        }
        return result
    }
    override _buildInsertDefaultValues(query: InsertData, context: SqlBuildContext): string {
        this._ensureRootQuery(query, context)
        const oldSafeTableOrView = context.safeTableOrView
        const oldFakeNameOf = context.fakeNamesOf
        context.fakeNamesOf = undefined
        this._setSafeTableOrView(context, query.table)

        const customization = query.customization
        let insertQuery = ''
        if (customization && customization.beforeQuery) {
            insertQuery += this._appendRawFragment(customization.beforeQuery, context) + ' '
        }
        insertQuery += this._buildInsertInto(query, context) + ' () values ()'
        insertQuery += this._buildInsertEnd(query, context)

        this._setSafeTableOrView(context, oldSafeTableOrView)
        context.fakeNamesOf = oldFakeNameOf
        this._resetRootQuery(query, context)
        return insertQuery
    }
    protected override _buildInsertOnConflictBeforeInto(query: InsertData, _context: SqlBuildContext): string {
        // An on duplicate key update can't be empty: a do update whose set resolved to nothing is `insert ignore` too
        // (README.md, "Insert")
        if (query.onConflictDoNothing || this._isInsertOnConflictUpdateSetEmpty(query)) {
            return 'ignore '
        }

        return ''
    }
    protected override _buildInsertOnConflictBeforeReturning(query: InsertData, context: SqlBuildContext): string {
        const columns = this._buildInsertOnConflictUpdateSetColumns(query, context)
        if (columns) {
            return ' on duplicate key update ' + columns
        } else {
            return ''
        }
    }
    protected override _appendRawColumnNameForValuesForInsert(column: DBColumn, _context: SqlBuildContext): string {
        const nodeColumn = asDBColumnValueSource(column)
        return 'values(' + this._escapedColumnName(nodeColumn) + ')'
    }
    protected override _buildAfterUpdateTable(query: UpdateData, context: SqlBuildContext): string {
        const result = this._buildFromJoins(query.froms, query.joins, undefined, context)
        if (!result) {
            return ''
        }
        if (query.froms && query.froms.length > 0) {
            return ', ' + result
        }
        return result
    }
    /** See README.md, "Update": the order of the assignments on MariaDB and MySQL */
    protected override _updateSetPropertiesInOrder(query: UpdateData, context: SqlBuildContext): string[] | undefined {
        if (this.connectionConfiguration.useSimultaneousAssignment) {
            return undefined
        }
        if (!someValueReadsColumns(query.sets)) {
            return undefined
        }
        const multipleTables = (!!query.froms && query.froms.length > 0) || (!!query.joins && query.joins.length > 0)
        const analysis = this._analyzeAssignments(query.table, this._updateAssignmentsOf(query), multipleTables)
        if (!analysis) {
            return undefined
        }
        const ordered = analysis.ordered
        if (ordered) {
            const properties: string[] = []
            for (let i = 0, length = ordered.length; i < length; i++) {
                properties.push(ordered[i]!.property)
            }
            return properties
        }
        if (query.columns) {
            // MariaDB answers an update with returning whose set reads the table through a derived table without the
            // rows of the returning (measured on 13.0.2)
            throw new TsSqlProcessingError(
                { reason: 'UNSUPPORTED_QUERY' },
                'MariaDB gives to a value of the set of an update the value an earlier assignment wrote, and the value before the update can only be read without returning: set useSimultaneousAssignment on the connection when the sql_mode of the session has SIMULTANEOUS_ASSIGNMENT',
            )
        }
        context.updateOldRowColumns = analysis.oldRowColumns
        return undefined
    }
    /**
     * The on duplicate key update has the same order of the assignments as an update (see _analyzeAssignments): they
     * are reordered, or the columns involved are read with their value before the insert where the database can do it
     * (_supportOldRowReadInOnDuplicateKeyUpdate)
     */
    protected override _buildInsertOnConflictUpdateSetColumns(query: InsertData, context: SqlBuildContext): string {
        if (this.connectionConfiguration.useSimultaneousAssignment) {
            return super._buildInsertOnConflictUpdateSetColumns(query, context)
        }
        let assignments = this._resolveInsertOnConflictUpdateSetColumns(query)
        const analysis = this._analyzeAssignments(query.table, assignments, false)
        const oldRowColumns = context.updateOldRowColumns
        if (analysis && analysis.ordered) {
            assignments = analysis.ordered
        } else if (analysis) {
            if (!this._supportOldRowReadInOnDuplicateKeyUpdate()) {
                throw new TsSqlProcessingError(
                    { reason: 'UNSUPPORTED_QUERY' },
                    "MySQL and MariaDB before 10.5 give to a value of the on duplicate key update the value an earlier assignment wrote, and they can't read there the value the row had: assignments that read each other can't be written so that they give the rows of the other databases",
                )
            }
            context.updateOldRowColumns = analysis.oldRowColumns
        }
        let columns = ''
        for (let i = 0, length = assignments.length; i < length; i++) {
            const { property, column, value } = assignments[i]!
            if (columns) {
                columns += ', '
            }
            columns += this._appendColumnNameForUpdate(column, context)
            columns += ' = '
            columns += this._appendSetValue(property, undefined, column, value, context)
        }
        context.updateOldRowColumns = oldRowColumns
        return columns
    }
    /** The on duplicate key update can read a column of the row with a subquery over a derived table of its table */
    protected _supportOldRowReadInOnDuplicateKeyUpdate(): boolean {
        return false
    }
    /**
     * What the order of the assignments of a set needs on MySQL and MariaDB, where each one reads the value an earlier
     * one already wrote: undefined when no value reads a column that another assignment writes before it; the
     * assignments reordered when that is enough (one table, no cycle); otherwise the columns to read with the value
     * they had before (it needs the primary key of the table)
     */
    private _analyzeAssignments(
        table: AnyTableOrView,
        assignments: UpdateAssignment[],
        multipleTables: boolean,
    ): { ordered?: UpdateAssignment[]; oldRowColumns: Set<DBColumn> } | undefined {
        const count = assignments.length
        if (count < 2) {
            return undefined
        }
        // Most sets have no assignment that reads a column an earlier one writes: that is found with one Set, reused
        let onlyTable: Set<AnyTableOrView> | undefined
        let read: Set<DBColumn> | undefined
        let conflict = false
        for (let reader = 0; reader < count && !conflict; reader++) {
            const value = assignments[reader]!.value
            if (!readsColumns(value)) {
                continue
            }
            if (onlyTable === undefined || read === undefined) {
                onlyTable = new Set<AnyTableOrView>()
                onlyTable.add(table)
                read = new Set<DBColumn>()
            } else {
                read.clear()
            }
            registerRequiredColumnOf(value, this.discovery, read, onlyTable)
            for (let writer = 0; writer < reader; writer++) {
                if (read.has(assignments[writer]!.column)) {
                    conflict = true
                    break
                }
            }
        }
        if (!conflict || onlyTable === undefined) {
            return undefined
        }
        const reads = new Array<Set<DBColumn> | undefined>(count)
        for (let i = 0; i < count; i++) {
            const value = assignments[i]!.value
            if (readsColumns(value)) {
                const columns = new Set<DBColumn>()
                registerRequiredColumnOf(value, this.discovery, columns, onlyTable)
                reads[i] = columns
            }
        }
        // The columns read by another assignment than the one that writes them
        const oldRowColumns = new Set<DBColumn>()
        for (let writer = 0; writer < count; writer++) {
            const column = assignments[writer]!.column
            for (let reader = 0; reader < count; reader++) {
                if (reader !== writer && reads[reader]?.has(column)) {
                    oldRowColumns.add(column)
                    break
                }
            }
        }
        if (!multipleTables) {
            const ordered = this._orderUpdateAssignmentsReadingFirst(assignments, reads)
            if (ordered) {
                return { ordered, oldRowColumns }
            }
        }
        if (!this._hasPrimaryKey(table)) {
            throw new TsSqlProcessingError(
                { reason: 'UNSUPPORTED_QUERY' },
                'MySQL and MariaDB give to a value of the set the value an earlier assignment wrote: reading the value before the change needs the primary key of the table, and this table has none',
            )
        }
        return { oldRowColumns }
    }
    /**
     * The assignments of the set of an update that are columns of the table, in the order given: the properties of
     * the shape that the set has, or the properties of the set
     */
    private _updateAssignmentsOf(query: UpdateData): UpdateAssignment[] {
        const table = query.table
        const sets = query.sets
        const shape = query.shape
        const result: UpdateAssignment[] = []
        const properties = Object.getOwnPropertyNames(shape || sets)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            if (shape && !(property in sets)) {
                continue
            }
            const target = shape ? shape[property] : property
            const column = typeof target === 'string' ? getColumnOfObject(table, target) : target
            if (!isColumn(column)) {
                continue
            }
            result.push({ property, column, value: sets[property] })
        }
        return result
    }
    /**
     * The assignments in an order where each one that reads a column goes before the one that writes it, keeping the
     * given order where it can; undefined when there is no such order (a cycle)
     */
    private _orderUpdateAssignmentsReadingFirst(assignments: UpdateAssignment[], reads: Array<Set<DBColumn> | undefined>): UpdateAssignment[] | undefined {
        const count = assignments.length
        // before[i]: the assignments that must be written before assignment i (they read the column i writes)
        const before: number[][] = []
        for (let writer = 0; writer < count; writer++) {
            const column = assignments[writer]!.column
            const readers: number[] = []
            for (let reader = 0; reader < count; reader++) {
                if (reader !== writer && reads[reader]?.has(column)) {
                    readers.push(reader)
                }
            }
            before.push(readers)
        }
        const written = new Array<boolean>(count).fill(false)
        const result: UpdateAssignment[] = []
        while (result.length < count) {
            let next = -1
            for (let i = 0; i < count; i++) {
                if (written[i]) {
                    continue
                }
                const readers = before[i]!
                let readersWritten = true
                for (let j = 0, length = readers.length; j < length; j++) {
                    if (!written[readers[j]!]) {
                        readersWritten = false
                        break
                    }
                }
                if (readersWritten) {
                    next = i
                    break
                }
            }
            if (next < 0) {
                return undefined
            }
            written[next] = true
            result.push(assignments[next]!)
        }
        return result
    }
    /**
     * A column of the table being updated read with the value it had before the update, in the set
     * (context.updateOldRowColumns, _updateSetPropertiesInOrder): a subquery over a derived table of that table, which the database fills before it
     * changes any row, correlated with the row by its primary key
     */
    private _appendUpdateOldRowColumn(column: DBColumn, context: SqlBuildContext): string {
        const nodeColumn = asDBColumnValueSource(column)
        const tableOrView = nodeColumn[impl].tableOrView
        const tableOrViewImpl = tableOrViewImplOf(tableOrView)
        const tableName = this._escapedTableOrViewName(tableOrViewImpl, context)
        const outer = tableOrViewImpl.as ? this._escape(tableOrViewImpl.as, true) : tableName
        const oldAlias = this._escape('_old_', true)
        const name = this._escapedColumnName(nodeColumn)
        let keys = ''
        let where = ''
        const properties = columnPathsOf(tableOrView)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            const key = getColumnOfObject(tableOrView, property)
            if (!key || !asDBColumnValueSource(key)[impl].isPrimaryKey) {
                continue
            }
            const keyName = this._escape(asDBColumnValueSource(key)[impl].name, true)
            if (keyName === name) {
                continue
            }
            keys += keyName + ', '
            where += (where ? ' and ' : '') + oldAlias + '.' + keyName + ' = ' + outer + '.' + keyName
        }
        if (asDBColumnValueSource(column)[impl].isPrimaryKey) {
            where += (where ? ' and ' : '') + oldAlias + '.' + name + ' = ' + outer + '.' + name
        }
        return (
            '(select ' +
            oldAlias +
            '.' +
            name +
            ' from (select ' +
            keys +
            name +
            ' from ' +
            tableName +
            ') ' +
            (this._supportTableAliasWithAs() ? 'as ' : '') +
            oldAlias +
            ' where ' +
            where +
            ')'
        )
    }
    protected override _appendColumnNameForUpdate(column: DBColumn, context: SqlBuildContext): string {
        // The column assigned is the one of the table, not its value before the update
        const oldRowColumns = context.updateOldRowColumns
        if (!oldRowColumns) {
            return this._appendRawColumnName(column, context)
        }
        context.updateOldRowColumns = undefined
        const result = this._appendRawColumnName(column, context)
        context.updateOldRowColumns = oldRowColumns
        return result
    }
    protected override _appendRawColumnName(column: DBColumn, context: SqlBuildContext): string {
        if (context.updateOldRowColumns && context.updateOldRowColumns.has(column)) {
            return this._appendUpdateOldRowColumn(column, context)
        }
        return super._appendRawColumnName(column, context)
    }
    private _hasPrimaryKey(table: AnyTableOrView): boolean {
        const properties = columnPathsOf(table)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            const column = getColumnOfObject(table, property)
            if (column && asDBColumnValueSource(column)[impl].isPrimaryKey) {
                return true
            }
        }
        return false
    }
    // No subquery of the old values in a from: the other tables go after the target, and the old values are
    // `old_value(<col>)` of MariaDB (see README.md, "Update")
    protected override _usesUpdateOldValueInFrom(): boolean {
        return false
    }
    protected override _buildUpdateFrom(
        _query: UpdateData,
        _updatePrimaryKey: boolean,
        _requiredTables: Set<AnyTableOrView> | undefined,
        _requiredColumns: Set<DBColumn> | undefined,
        _context: SqlBuildContext,
    ): string {
        return ''
    }
    protected override _buildDeleteUsing(query: DeleteData, context: SqlBuildContext): string {
        const result = this._buildFromJoins(query.using, query.joins, undefined, context)
        if (result) {
            if (query.using && query.using.length > 0) {
                return ' using ' + this._appendTableOrViewName(query.table, context) + ', ' + result
            }
            return ' using ' + this._appendTableOrViewName(query.table, context) + result
        }
        return ''
    }
    override _is(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._is(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, false)) {
            return this._is(context, this._uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        const sameBooleanColumns = this._sameBooleanColumnsComparison(context, valueSource, value, '', ' <=> ', '')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' <=> ' + this._appendValueOperandParenthesis(value, context, typeClass)
    }
    override _isNot(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._isNot(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, false)) {
            return this._isNot(context, this._uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        const sameBooleanColumns = this._sameBooleanColumnsComparison(context, valueSource, value, 'not (', ' <=> ', ')')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return (
            'not (' + this._appendSqlParenthesis(valueSource, context, false) + ' <=> ' + this._appendValueOperandParenthesis(value, context, typeClass) + ')'
        )
    }
    protected override _appendCastAsDouble(sql: string): string {
        if (this._supportCastAsDouble()) {
            return 'cast(' + sql + ' as double)'
        }
        // Older engines have no DOUBLE cast target. Multiplying by an approximate literal
        // promotes the value to DOUBLE: the exponent marker is what makes the literal
        // approximate — written `* 1.0` it is an exact literal (DECIMAL) and the value
        // stays DECIMAL, truncated to div_precision_increment decimals on any later division.
        return '(' + sql + ' * 1.0e0)'
    }
    protected override _appendCastAsInteger(sql: string): string {
        // MySQL / MariaDB reject `cast(x as bigint)`; SIGNED is how they spell a
        // 64 bits signed integer in a cast.
        return 'cast(' + sql + ' as signed)'
    }
    /**
     * MySQL / MariaDB round exact-value numbers (DECIMAL) breaking ties away from zero —
     * the rule every dialect the library supports follows — but round approximate-value
     * numbers (DOUBLE) by deferring to the C library, which rounds half to even on the
     * usual platforms: `round(0.5e0)` is `0` and `round(2.5e0)` is `2`. Any operand
     * reaching here through `_divide` or `_asDouble` is a DOUBLE, so the operand is cast
     * back to an exact type to keep the tie-breaking rule portable and independent of what
     * came before it in the chain.
     */
    private _appendRoundOperandAsExact(context: SqlBuildContext, valueSource: SqlPart): string {
        const sql = this._appendSql(valueSource, context, false)
        if (this.connectionConfiguration.usePlatformDependentRound) {
            return sql
        }
        if (this._numericKindOf(valueSource) === 'exact') {
            // An exact operand already rounds away from zero, and an integer one has no tie
            // to break at all: casting it would only add noise to the query.
            return sql
        }
        return 'cast(' + sql + ' as decimal(65, 30))'
    }
    override _round(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'round(' + this._appendRoundOperandAsExact(context, valueSource) + ')'
    }
    override _roundn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return 'round(' + this._appendRoundOperandAsExact(context, valueSource) + ', ' + this._appendRoundnScale(value, context, typeClass) + ')'
    }
    override _valueWhenNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return 'ifnull(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValueOperand(value, context, typeClass) + ')'
    }
    protected override _replaceTextInsensitive(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        value2: unknown,
        typeClass: DataTypeClass,
    ): string {
        // MySQL/MariaDB `REPLACE` ignores collation, so fold case with `REGEXP_REPLACE`, whose
        // operands' collation governs the match (case + accent). The default collation is already
        // case-insensitive; when `insensitiveCollation` names one, force it on the source and the
        // (regex-escaped) search term. `REGEXP_REPLACE` needs MySQL 8.0+ / MariaDB 10.0.5+.
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            return (
                'regexp_replace(' +
                this._appendSqlParenthesis(valueSource, context, false) +
                ' collate ' +
                this._collationName(collation) +
                ', ' +
                this._escapeRegexpForReplace(value, context, typeClass, false) +
                ' collate ' +
                this._collationName(collation) +
                ', ' +
                this._escapeRegexpReplacement(value2, context, typeClass, false) +
                ')'
            )
        }
        return (
            'regexp_replace(' +
            this._appendSql(valueSource, context, false) +
            ', ' +
            this._escapeRegexpForReplace(value, context, typeClass, false) +
            ', ' +
            this._escapeRegexpReplacement(value2, context, typeClass, false) +
            ')'
        )
    }
    protected override _supportReplaceAllEmptyFind(): boolean {
        return true
    }
    /**
     * The replacement after each character, and once more at the start: MySQL rejects an empty pattern, and MariaDB
     * skips the empty matches of a pattern
     */
    protected override _replaceAllEmptyFind(context: SqlBuildContext, valueSource: SqlPart, value2: unknown, typeClass: DataTypeClass): string {
        return (
            'concat(' +
            this._appendReplaceOperand(value2, context, typeClass) +
            ', regexp_replace(' +
            this._appendSql(valueSource, context, false) +
            ", '(?s)(.)', concat('" +
            this._regexpReplacementFirstGroup() +
            "', " +
            this._escapeRegexpReplacement(value2, context, typeClass, false) +
            ')))'
        )
    }
    /** The first group in the replacement of regexp_replace, as it is written in a text of the SQL */
    protected _regexpReplacementFirstGroup(): string {
        return '\\\\1'
    }
    // A comparison with an empty text ignores the spaces at the end on a PAD SPACE collation
    protected override _emptyTextCondition(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string | undefined {
        return 'char_length(' + this._appendValue(value, context, typeClass, false) + ') = 0'
    }
    // This dialect family has no `||` operator by default (`PIPES_AS_CONCAT` is not
    // assumed): concatenation is the n-ary `concat(...)` function. It stands alone, so the
    // pattern needs no wrapping parenthesis, and the insensitive arm folds the term inside
    // the call rather than folding the whole pattern.
    protected override _likePatternStartingWith(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const term = this._escapeLikeWildcard(value, context, typeClass, false)
        return fold ? 'concat(lower(' + term + "), '%')" : 'concat(' + term + ", '%')"
    }
    protected override _likePatternEndingWith(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const term = this._escapeLikeWildcard(value, context, typeClass, false)
        return fold ? "concat('%', lower(" + term + '))' : "concat('%', " + term + ')'
    }
    protected override _likePatternContaining(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const term = this._escapeLikeWildcard(value, context, typeClass, false)
        return fold ? "concat('%', lower(" + term + "), '%')" : "concat('%', " + term + ", '%')"
    }
    protected override _startsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                ' like concat(' +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ", '%') collate " +
                this._collationName(collation)
            )
        } else if (collation === '') {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                ' like concat(' +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ", '%')"
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ') like concat(lower(' +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                "), '%')"
            )
        }
    }
    protected override _notStartsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                ' not like concat(' +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ", '%') collate " +
                this._collationName(collation)
            )
        } else if (collation === '') {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                ' not like concat(' +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ", '%')"
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ') not like concat(lower(' +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                "), '%')"
            )
        }
    }
    protected override _endsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " like concat('%', " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ') collate ' +
                this._collationName(collation)
            )
        } else if (collation === '') {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " like concat('%', " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ')'
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ") like concat('%', lower(" +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                '))'
            )
        }
    }
    protected override _notEndsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " not like concat('%', " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ') collate ' +
                this._collationName(collation)
            )
        } else if (collation === '') {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " not like concat('%', " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ')'
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ") not like concat('%', lower(" +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                '))'
            )
        }
    }
    protected override _containsInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " like concat('%', " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ", '%') collate " +
                this._collationName(collation)
            )
        } else if (collation === '') {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " like concat('%', " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ", '%')"
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ") like concat('%', lower(" +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                "), '%')"
            )
        }
    }
    protected override _notContainsInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " not like concat('%', " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ", '%') collate " +
                this._collationName(collation)
            )
        } else if (collation === '') {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                " not like concat('%', " +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                ", '%')"
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ") not like concat('%', lower(" +
                this._escapeLikeWildcard(value, context, typeClass, false) +
                "), '%')"
            )
        }
    }
    // `substr()` with a negative start does not count from the end on this dialect, and where
    // it does the out-of-range case still diverges from JS. `right()` / `left()` are exactly
    // `String.prototype.substr`'s negative-start semantics, clamp included. Only the negative
    // arms are overridden; the rest of the family is the base's.
    override _substrToEnd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (typeof value === 'number' && value < 0) {
            return 'right(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(-value, context, registeredDataType('int'), false) + ')'
        }
        return super._substrToEnd(context, valueSource, value, typeClass)
    }
    override _substr(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        value2 = this._clampSubstrCount(value2)
        if (typeof value === 'number' && value < 0) {
            return (
                'left(right(' +
                this._appendSql(valueSource, context, false) +
                ', ' +
                this._appendValue(-value, context, registeredDataType('int'), false) +
                '), ' +
                this._appendValue(value2, context, registeredDataType('int'), false) +
                ')'
            )
        }
        return super._substr(context, valueSource, value, value2, typeClass)
    }
    override _length(context: SqlBuildContext, valueSource: SqlPart): string {
        // On this dialect family `length()` counts BYTES, not characters: it answers 5 for
        // 'café' and 6 for '日本' under utf8mb4. `char_length()` is the character-counting
        // one, and `.length()` mirrors JS's `String.length`, so characters is the contract.
        // Do not "simplify" this override away — the base's `length()` is the byte one here.
        return 'char_length(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _concat(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        let result = 'concat('
        if (valueSource instanceof ValueSourceNode) {
            result += this._appendMaybeInnerConcat(valueSource, context)
        } else {
            result += this._appendSql(valueSource, context, false)
        }
        result += ', '
        if (value instanceof ValueSourceNode) {
            result += this._appendMaybeInnerConcat(value, context)
        } else if (value === '') {
            result += "''"
        } else {
            result += this._appendValue(value, context, typeClass, false)
        }
        result += ')'
        return result
    }
    private _appendMaybeInnerConcat(valueSource: ValueSourceNode, context: SqlBuildContext): string {
        if (this._isConcatOfOneOperand(valueSource)) {
            let result = this._appendMaybeInnerConcat(valueSource.receiver, context)
            const value = valueSource.value
            if (!this._concatIgnoresItsOperand(valueSource)) {
                result += ', '
                if (value instanceof ValueSourceNode) {
                    result += this._appendMaybeInnerConcat(value, context)
                } else if (value === '') {
                    result += "''"
                } else {
                    result += this._appendValue(value, context, classOf(valueSource.valueSource), false)
                }
            }
            return result
        }
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(valueSource)) {
            return "''"
        }
        return this._appendSql(valueSource, context, false)
    }
    /**
     * `concat(...)` PROPAGATES NULL on this dialect family (`concat('a', null)` is NULL — the
     * opposite of PostgreSQL's), so it is what `_concat` emits and cannot serve here.
     * `concat_ws(<separator>, ...)` is the one that SKIPS a NULL argument, and with an empty
     * separator it needs nothing else: no operand is neutralised, and nesting one call inside
     * another is indistinguishable from one flat call precisely because the separator is empty.
     */
    protected override _appendConcatIgnoringNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const left = this._isEmptyTextKnownWhenTheQueryIsBuilt(valueSource)
            ? "''"
            : this._appendSqlParenthesisExcluding(valueSource, context, '_concatIgnoringNull', false)
        const right = this._isEmptyTextKnownWhenTheQueryIsBuilt(value)
            ? "''"
            : this._appendValueParenthesisExcluding(value, context, typeClass, '_concatIgnoringNull', false)
        return "concat_ws('', " + left + ', ' + right + ')'
    }
    override _log10(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'log10(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _day(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'dayofmonth(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _epochMilliseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        // `unix_timestamp()` covers only 1970-01-01 onwards (outside it 0 on MySQL, NULL on MariaDB, without an error)
        // and reads its argument in the zone of the session; `timestampdiff` has no such range and counts the digits as
        // UTC, as the library reads a value without zone.
        // The digits below a millisecond are dropped, as the Date read drops them (floor, also before 1970)
        return "floor(timestampdiff(microsecond, '1970-01-01 00:00:00', " + this._appendSql(valueSource, context, false) + ') / 1000)'
    }
    override _epochNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        // The microseconds the database keeps, as a decimal: exact beyond the 64 bits of an integer too (after 2262)
        return "cast(timestampdiff(microsecond, '1970-01-01 00:00:00', " + this._appendSql(valueSource, context, false) + ') as decimal(30)) * 1000'
    }
    override _instantToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        // An instant is kept as its wall clock in the zone of the database (a TIMESTAMP is converted with the session)
        return this._appendSql(valueSource, context, false)
    }
    override _year(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'year(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _month(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'month(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _daysInMonthOf(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'day(last_day(' + this._appendSql(valueSource, context, false) + '))'
    }
    override _monthCode(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'date_format(' + this._appendSql(valueSource, context, false) + ", 'M%m')"
    }
    protected override _durationRoundOfMonthOperand(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'date_format(' + this._appendSql(valueSource, context, this._isConstOperand(valueSource)) + ", '%Y-%m-01')"
    }
    override _toPlainYearMonth(context: SqlBuildContext, valueSource: SqlPart): string {
        // The text of its year and month on the reference day, a date (MariaDB and MySQL dates have 4 digits)
        return (
            'cast(date_format(' +
            this._appendSql(valueSource, context, false) +
            ", '%Y-%m-" +
            String(this._dayOfStoredYearMonths()).padStart(2, '0') +
            "') as date)"
        )
    }
    override _toPlainMonthDay(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(date_format(' + this._appendSql(valueSource, context, false) + ", '" + this._yearOfStoredMonthDays() + "-%m-%d') as date)"
    }
    protected override _daysInMonth(context: SqlBuildContext, year: string, month: string): string {
        return 'day(last_day(' + this._makeDate(context, year, month, '1') + '))'
    }
    /*
     * A zoned date and time is kept as its RFC 9557 text (see _zonedKeptAsText). MySQL before 8.0.19 and MariaDB take a
     * text with an offset as its wall clock, ignoring the offset, so the instant is computed here: the wall clock minus
     * the seconds of the offset
     */
    override _zonedKeptAsText(): boolean {
        return true
    }
    /** The date and time of the text before its zone, `2024-03-02T12:05:00+01:00` (with a `Z` instead of the offset too) */
    protected _mySqlZonedTextDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'substring_index(' + this._appendSql(valueSource, context, false) + ", '[', 1)"
    }
    protected override _zonedTextWall(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._libraryFunctionsInstalled()) {
            return 'tsq_zoned_wall(' + this._appendSql(valueSource, context, false) + ')'
        }
        return (
            'cast(replace(left(' +
            this._mySqlZonedTextDateTime(context, valueSource) +
            ', char_length(' +
            this._mySqlZonedTextDateTime(context, valueSource) +
            ') - if(' +
            this._mySqlZonedTextDateTime(context, valueSource) +
            " like '%Z', 1, 6)), 'T', ' ') as datetime(6))"
        )
    }
    /** The seconds of the offset of the text of a zoned date and time, 0 for a `Z` */
    private _mySqlZonedTextOffsetSeconds(context: SqlBuildContext, valueSource: SqlPart): string {
        return (
            'if(' +
            this._mySqlZonedTextDateTime(context, valueSource) +
            " like '%Z', 0, if(substr(" +
            this._mySqlZonedTextDateTime(context, valueSource) +
            ", -6, 1) = '-', -1, 1) * (substr(" +
            this._mySqlZonedTextDateTime(context, valueSource) +
            ', -5, 2) * 3600 + substr(' +
            this._mySqlZonedTextDateTime(context, valueSource) +
            ', -2, 2) * 60))'
        )
    }
    protected override _zonedTextUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._libraryFunctionsInstalled()) {
            return 'tsq_zoned_utc(' + this._appendSql(valueSource, context, false) + ')'
        }
        return '(' + this._zonedTextWall(context, valueSource) + ' - interval ' + this._mySqlZonedTextOffsetSeconds(context, valueSource) + ' second)'
    }
    protected override _zonedTextMinOrMax(kind: 'min' | 'max', context: SqlBuildContext, value: SqlPart): string {
        // The instant in UTC with its 6 digits, 26 characters, orders as the instants do
        return (
            'substr(' +
            kind +
            '(concat(date_format(' +
            this._zonedTextUtc(context, value) +
            ", '%Y-%m-%d %H:%i:%s.%f'), " +
            this._appendSql(value, context, false) +
            ')), 27)'
        )
    }
    protected override _zonedTextZone(context: SqlBuildContext, valueSource: SqlPart): string {
        return "trim(trailing ']' from substring_index(" + this._appendSql(valueSource, context, false) + ", '[', -1))"
    }
    protected override _zonedTextOffset(context: SqlBuildContext, valueSource: SqlPart): string {
        return (
            'if(' +
            this._mySqlZonedTextDateTime(context, valueSource) +
            " like '%Z', '+00:00', right(" +
            this._mySqlZonedTextDateTime(context, valueSource) +
            ', 6))'
        )
    }
    protected override _zonedTextOffsetNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        return '(' + this._mySqlZonedTextOffsetSeconds(context, valueSource) + ' * 1000000000)'
    }
    protected override _datePlusMonths(context: SqlBuildContext, valueSource: SqlPart, months: string): string {
        return 'date_add(' + this._appendSql(valueSource, context, false) + ', interval ' + months + ' month)'
    }
    protected override _makeDate(_context: SqlBuildContext, year: string, month: string, day: string): string {
        // The first day of the year, plus the months, plus the days: in the order of the text, as the parameters
        return 'date_add(date_add(makedate(' + year + ', 1), interval ' + month + ' - 1 month), interval ' + day + ' - 1 day)'
    }
    override _dayOfWeek(context: SqlBuildContext, valueSource: SqlPart): string {
        // `weekday`: 0 Monday to 6 Sunday
        return 'weekday(' + this._appendSql(valueSource, context, false) + ') + 1'
    }
    override _dayOfYear(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'dayofyear(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _microsecond(context: SqlBuildContext, valueSource: SqlPart): string {
        // `microsecond` gives the microseconds of the second; Temporal's, the ones of the millisecond
        return 'microsecond(' + this._appendSql(valueSource, context, false) + ') % 1000'
    }
    override _toPlainDate(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'date(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _toPlainTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'time(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _toPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'timestamp(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _toPlainDateTimeAt(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        // `timestamp(date, time)`: the date at that time of the day
        return 'timestamp(' + this._appendSql(valueSource, context, false) + ', ' + this._appendPlainTimeOperand(context, value) + ')'
    }
    /** MariaDB and MySQL have no type for a duration: it is kept as its ISO 8601 text */
    protected override _supportNativeDurations(): boolean {
        return false
    }
    protected override _truncatedDivision(dividend: string, divisor: string): string {
        // `div` truncates toward zero
        return dividend + ' div ' + divisor
    }
    /**
     * `date_add` adds the months keeping the day in the month (Jan 31 plus a month is Feb 29), then the days and the
     * microseconds of the time, as Temporal does. A TIME doesn't go round at midnight: a time is the microseconds of the
     * day plus the ones of the duration, modulo a day
     */
    protected override _plusDurationFunction(fields: 'date' | 'time' | 'timestamp' | 'instant', duration: SqlPart): string | undefined {
        // A duration kept as its text: its parts read once by the function
        return this._isDurationKeptAsText(duration)
            ? { date: 'tsq_date_plus_duration', time: 'tsq_time_plus_duration', timestamp: 'tsq_datetime_plus_duration', instant: 'tsq_instant_plus_duration' }[
                  fields
              ]
            : undefined
    }
    protected override _appendWithDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass, sign: 1 | -1): string {
        const fields = this._temporalFieldsOfDurationOperation(typeClass)
        const constant = value instanceof ValueSourceNode ? undefined : this._constantDurationParts(value, typeClass, fields, sign)
        if (constant && isZeroDuration(constant)) {
            return this._appendSql(valueSource, context, false)
        }
        if (fields === 'time') {
            // floor: MariaDB's time_to_sec keeps the fraction of the second, MySQL's drops it
            const time =
                'floor(time_to_sec(' +
                this._appendSql(valueSource, context, false) +
                ')) * 1000000 + microsecond(' +
                this._appendSql(valueSource, context, false) +
                ')'
            const microseconds = this._durationPartsSql(context, value, typeClass, fields, sign, true)?.seconds ?? '0'
            const ofTheDay = constant
                ? // Less than a day, either way
                  'mod(' + time + ' + ' + microseconds + ' + 86400000000, 86400000000)'
                : 'mod(mod(' + time + ' + ' + microseconds + ', 86400000000) + 86400000000, 86400000000)'
            return 'sec_to_time(' + ofTheDay + ' * 0.000001)'
        }
        let result = this._appendSql(valueSource, context, false)
        const parts = this._durationPartsSql(context, value, typeClass, fields, sign, true)
        if (parts?.months !== undefined) {
            result = 'date_add(' + result + ', interval ' + parts.months + ' month)'
        }
        if (parts?.days !== undefined) {
            result = 'date_add(' + result + ', interval ' + parts.days + ' day)'
        }
        if (parts?.seconds !== undefined) {
            result = 'date_add(' + result + ', interval ' + parts.seconds + ' microsecond)'
        }
        return result
    }
    /**
     * The value with the fields given (see AbstractTemporalSqlBuilder._withFields). The parameters are positional: each part of
     * the value is written again, with its parameters, each time it appears, in the order of the text
     */
    protected override _appendWithFields(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        typeClass: DataTypeClass,
        reject: boolean,
        inYear?: number,
    ): string {
        const fields = this._temporalFieldsOfDurationOperation(typeClass)
        const given = plainTemporalFieldsOf(withFieldsOf(value) ?? value, fields, reject, inYear)
        if (!given) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value, typeName: typeClass.type },
                'Invalid fields to put in a ' + typeClass.type + ': ' + valueForMessage(value),
            )
        }
        if (!hasOnlyConstantFields(given)) {
            // A field of the query is written where it is used, taken to its range or checked; without the function of
            // the library, which takes a null field as one not given
            return this._withFieldsOfTheQueryChecked(context, this._mySqlWithFields(context, valueSource, given, fields, reject), given, reject, fields)
        }
        if (fields !== 'date' && withChangesOnlyWholeTime(given)) {
            return this._withWholeTime(context, valueSource, given, fields)
        }
        if (fields === 'date' && this._libraryFunctionsInstalled()) {
            // The function of the library, the value written once: a field not given (null) is the one of the value
            return this._dateWithFunction(
                context,
                valueSource,
                this._integerOrNull(given.year) + ', ' + this._integerOrNull(given.month) + ', ' + this._integerOrNull(given.day) + ', ' + (reject ? '1' : '0'),
            )
        }
        return this._mySqlWithFields(context, valueSource, given, fields, reject)
    }
    /** with built from the parts of the value and the fields given, each written where it is used (see _appendWithFields) */
    private _mySqlWithFields(
        context: SqlBuildContext,
        valueSource: SqlPart,
        given: PlainTemporalFields,
        fields: 'date' | 'time' | 'timestamp',
        reject: boolean,
    ): string {
        if (fields === 'time') {
            return this._mySqlTimeWith(context, valueSource, given, reject)
        }
        const mayNotFit = given.day === undefined ? given.year !== undefined || given.month !== undefined : typeof given.day !== 'number' || given.day > 28
        // The first day of the month, then the days after it, up to the last day of the month; rejecting a day the month
        // hasn't with an error of the query (MariaDB and MySQL have no date that fails): a subquery of two rows
        let date = 'date_add(' + this._mySqlFirstOfMonthWith(context, valueSource, given, reject) + ', interval '
        if (!mayNotFit) {
            date += this._mySqlDayWith(context, valueSource, given, reject) + ' - 1 day)'
        } else if (reject) {
            date +=
                'case when ' +
                this._mySqlDayWith(context, valueSource, given, reject) +
                ' > day(last_day(' +
                this._mySqlFirstOfMonthWith(context, valueSource, given, reject) +
                ')) then (select 1 union all select 1) else ' +
                this._mySqlDayWith(context, valueSource, given, reject) +
                ' end - 1 day)'
        } else {
            date +=
                'least(' +
                this._mySqlDayWith(context, valueSource, given, reject) +
                ', day(last_day(' +
                this._mySqlFirstOfMonthWith(context, valueSource, given, reject) +
                '))) - 1 day)'
        }
        if (fields === 'date') {
            return date
        }
        return 'timestamp(' + date + ', ' + this._mySqlTimeWith(context, valueSource, given, reject) + ')'
    }
    /** The whole difference of two dates and times: their microseconds apart, as timestampdiff counts them */
    protected override _differenceTotal(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        if (d.fields !== 'timestamp') {
            return super._differenceTotal(context, d)
        }
        return 'timestampdiff(microsecond, ' + this._appendSql(d.one, context, false) + ', ' + this._appendSql(d.two, context, false) + ')'
    }
    /** Of dates and times, in decimals: the nanoseconds of more than 292 years overflow a bigint, an error */
    protected override _nanosecondsOfDifference(ticks: string, d: PlainTemporalDifferenceSql): string {
        return d.fields === 'timestamp' ? 'cast(' + ticks + ' as decimal(65)) * ' + d.tick : super._nanosecondsOfDifference(ticks, d)
    }
    protected override _withWholeTime(
        context: SqlBuildContext,
        valueSource: SqlPart,
        given: PlainTemporalConstantFields,
        fields: 'time' | 'timestamp',
    ): string {
        // The value goes first, as its parameters in the text. addtime reads a text as a time, where date_add reads it
        // as a date and time (null for a time given as a value)
        const value = this._appendSql(valueSource, context, false)
        if (fields === 'time') {
            return 'addtime(' + value + ', sec_to_time(' + this._withSeconds(context, valueSource, given) + '))'
        }
        return 'date_add(' + value + ', interval ' + this._withSeconds(context, valueSource, given) + ' second)'
    }
    protected override _temporalOperand(operand: SqlPart): SqlPart {
        // The parameters are positional: a const is a parameter each time it is written
        return operand
    }
    protected override _textWithMinus(text: string): string {
        return "concat('-', " + text + ')'
    }
    protected override _integerPart(sql: string): string {
        // year(), month(), day() ... give an unsigned integer, which a subtraction can't take below zero
        return 'cast(' + sql + ' as signed)'
    }
    protected override _daysBetween(_context: SqlBuildContext, to: string, from: string): string {
        return 'datediff(' + to + ', ' + from + ')'
    }
    protected override _addDaysToDate(_context: SqlBuildContext, date: string, days: string): string {
        return 'date_add(' + date + ', interval ' + days + ' day)'
    }
    protected override _nanosecondsSinceMidnight(context: SqlBuildContext, valueSource: SqlPart): string {
        // floor: MariaDB's time_to_sec keeps the fraction of the second, MySQL's drops it. time_to_sec takes the time
        // of a date and time; time() of a text parameter is 00:00:00 through Bun SQL on MySQL 8 (measured)
        return (
            '(floor(time_to_sec(' +
            this._appendSql(valueSource, context, false) +
            ')) * 1000000 + microsecond(' +
            this._appendSql(valueSource, context, false) +
            ')) * 1000'
        )
    }
    protected override _dateOfValue(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'date(' + this._appendSql(valueSource, context, false) + ')'
    }
    protected override _timeOfNanoseconds(_context: SqlBuildContext, nanoseconds: string): string {
        return 'sec_to_time(mod(' + nanoseconds + ', 86400000000000) div 1000 * 0.000001)'
    }
    protected override _dateTimeOfNanoseconds(_context: SqlBuildContext, date: string, nanoseconds: string): string {
        return 'date_add(' + date + ', interval (' + nanoseconds + ') div 1000 microsecond)'
    }
    /** A time and a date and time keep microseconds */
    protected override _temporalTick(): bigint {
        return 1000n
    }
    protected override _ticksSinceMidnight(context: SqlBuildContext, valueSource: SqlPart): string {
        return (
            '(floor(time_to_sec(' +
            this._appendSql(valueSource, context, false) +
            ')) * 1000000 + microsecond(' +
            this._appendSql(valueSource, context, false) +
            '))'
        )
    }
    protected override _timeOfDatabaseTicks(_context: SqlBuildContext, ticks: string): string {
        return 'sec_to_time(mod(' + ticks + ', 86400000000) * 0.000001)'
    }
    protected override _dateTimeOfDatabaseTicks(_context: SqlBuildContext, date: string, ticks: string): string {
        return 'date_add(' + date + ', interval ' + ticks + ' microsecond)'
    }
    private _mySqlDayWith(context: SqlBuildContext, valueSource: SqlPart, given: PlainTemporalFields, reject: boolean): string {
        return given.day === undefined ? 'day(' + this._appendSql(valueSource, context, false) + ')' : this._withFieldSql(context, given.day, 'day', reject)
    }
    /**
     * The value plus the duration, or an error of the query when the day of the value isn't in the month the months of
     * the duration reach (a subquery of two rows): each part written again where it appears, in the order of the text
     */
    protected override _textOrErrorWhen(_context: SqlBuildContext, text: string, condition: string): string {
        // A subquery of two rows is the error, after the text, as the parameters appear
        return 'concat(' + text + ', case when ' + condition + " then (select 1 union all select 1) else '' end)"
    }
    protected override _valueOrErrorWhen(_context: SqlBuildContext, value: string, condition: string, _fields: 'date' | 'time' | 'timestamp'): string {
        // No date fails: a subquery of two rows is the error; the condition after the value, as the parameters appear
        return 'date_add(' + value + ', interval case when ' + condition + ' then (select 1 union all select 1) else 0 end day)'
    }
    protected override _bigintOfInteger(sql: string): string {
        // The arithmetic of integers is of 64 bits
        return sql
    }
    protected override _appendWithDurationRejecting(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        typeClass: DataTypeClass,
        sign: 1 | -1,
    ): string {
        const fields = this._temporalFieldsOfDurationOperation(typeClass)
        if (fields === 'time' || !this._hasDurationMonths(value, typeClass, fields, sign)) {
            return this._appendPlusDuration(context, valueSource, value, fields, sign) ?? this._appendWithDuration(context, valueSource, value, typeClass, sign)
        }
        let result =
            'case when day(' + this._appendSql(valueSource, context, false) + ') > day(last_day(date_add(' + this._appendSql(valueSource, context, false)
        result += ', interval ' + this._durationMonthsSql(context, value, typeClass, fields, sign) + ' month))) then (select 1 union all select 1) else '
        return (
            result +
            (this._appendPlusDuration(context, valueSource, value, fields, sign) ?? this._appendWithDuration(context, valueSource, value, typeClass, sign)) +
            ' end'
        )
    }
    /** The first day of the month of the value with the year and the month given */
    private _mySqlFirstOfMonthWith(context: SqlBuildContext, valueSource: SqlPart, given: PlainTemporalFields, reject: boolean): string {
        const year =
            given.year === undefined ? 'year(' + this._appendSql(valueSource, context, false) + ')' : this._withFieldSql(context, given.year, 'year', reject)
        const month =
            given.month === undefined
                ? 'month(' + this._appendSql(valueSource, context, false) + ')'
                : this._withFieldSql(context, given.month, 'month', reject)
        return 'date_add(makedate(' + year + ', 1), interval ' + month + ' - 1 month)'
    }
    /** The time of the day of the value with the fields of a time given */
    private _mySqlTimeWith(context: SqlBuildContext, valueSource: SqlPart, given: PlainTemporalFields, reject: boolean): string {
        const hour =
            given.hour === undefined ? 'hour(' + this._appendSql(valueSource, context, false) + ')' : this._withFieldSql(context, given.hour, 'hour', reject)
        const minute =
            given.minute === undefined
                ? 'minute(' + this._appendSql(valueSource, context, false) + ')'
                : this._withFieldSql(context, given.minute, 'minute', reject)
        const second =
            given.second === undefined
                ? 'second(' + this._appendSql(valueSource, context, false) + ')'
                : this._withFieldSql(context, given.second, 'second', reject)
        let microseconds: string
        if (given.millisecond === undefined && given.microsecond === undefined) {
            microseconds = 'microsecond(' + this._appendSql(valueSource, context, false) + ')'
        } else {
            const milliseconds =
                given.millisecond === undefined
                    ? 'microsecond(' + this._appendSql(valueSource, context, false) + ') div 1000'
                    : this._withFieldSql(context, given.millisecond, 'millisecond', reject)
            const ofTheMillisecond =
                given.microsecond === undefined
                    ? 'microsecond(' + this._appendSql(valueSource, context, false) + ') % 1000'
                    : this._withFieldSql(context, given.microsecond, 'microsecond', reject)
            microseconds = milliseconds + ' * 1000 + ' + ofTheMillisecond
        }
        // MariaDB and MySQL keep microseconds: the nanoseconds given are dropped
        return microseconds === '0 * 1000 + 0'
            ? 'maketime(' + hour + ', ' + minute + ', ' + second + ')'
            : 'maketime(' + hour + ', ' + minute + ', ' + second + ' + (' + microseconds + ') * 0.000001)'
    }
    override _monthFromZero(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'month(' + this._appendSql(valueSource, context, false) + ') - 1'
    }
    override _dayOfWeekFromSunday(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'dayofweek(' + this._appendSql(valueSource, context, false) + ') - 1'
    }
    override _hour(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'hour(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _minute(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'minute(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _second(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'second(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _millisecond(context: SqlBuildContext, valueSource: SqlPart): string {
        // `microsecond()` is an int: `/ 1000` is exact, and `round` would break a tie away from zero (999600 µs would be
        // 1000 ms); the part below the millisecond is truncated, as everywhere else
        return 'floor(microsecond(' + this._appendSql(valueSource, context, false) + ') / 1000)'
    }
    // MySQL and MariaDB read a backslash inside a string literal as an escape character (unless `NO_BACKSLASH_ESCAPES`
    // is set, where a doubled backslash comes out doubled, never unescaped)
    protected override _literalBackslash(): string {
        return '\\\\'
    }
    // GROUP_CONCAT takes only a literal as SEPARATOR: a server-side prepared statement rejects a placeholder there
    override _stringConcat(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return 'group_concat(' + this._appendSql(value, context, false) + ')'
        } else if (separator === '') {
            return 'group_concat(' + this._appendSql(value, context, false) + " separator '')"
        } else {
            return 'group_concat(' + this._appendSql(value, context, false) + ' separator ' + this._appendUnsafeLiteralValue(separator, context) + ')'
        }
    }
    override _stringConcatDistinct(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return 'group_concat(distinct ' + this._appendSql(value, context, false) + ')'
        } else if (separator === '') {
            return 'group_concat(distinct ' + this._appendSql(value, context, false) + " separator '')"
        } else {
            return 'group_concat(distinct ' + this._appendSql(value, context, false) + ' separator ' + this._appendUnsafeLiteralValue(separator, context) + ')'
        }
    }
    override _random(_context: SqlBuildContext): string {
        return 'rand()'
    }
    protected override _finalizeAggregatedArrayResult(sql: string): string {
        // mysql2 and mariadb parse a JSON column and round every integer past 2^53: as char the driver gives the text
        return 'cast(' + sql + ' as char)'
    }
    protected override _jsonArrayAggregateFunction(): string {
        return 'json_arrayagg'
    }
    protected override _jsonArrayFunction(): string {
        return 'json_array'
    }
    protected override _jsonObjectFunction(_distinct: boolean): string {
        return 'json_object'
    }
    protected override _appendAggregateArrayValue(value: AnyValueSource, _distinct: boolean, context: SqlBuildContext): string {
        return this._appendSql(nodeOf(value), context, false)
    }
}

/** Whether the value can read a column: an object of the library (a value source, a query, a fragment); a value reads none */
function readsColumns(value: unknown): boolean {
    return value instanceof LibraryObject
}

function someValueReadsColumns(sets: { readonly [property: string]: unknown }): boolean {
    for (const property in sets) {
        if (readsColumns(sets[property])) {
            return true
        }
    }
    return false
}
