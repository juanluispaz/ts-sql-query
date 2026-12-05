import type { SqlBuildContext } from '../internal/SqlBuildContext.js'
import { TypeAdapterContextImpl } from '../internal/TypeAdapterContextImpl.js'
import type { QueryParamContextImpl } from '../internal/QueryContextImpl.js'
import { operationsThatNeedParenthesis, type OperationsThatNeedParenthesis } from '../utils/operationsThatNeedParenthesis.js'
import type { ToSql, SqlBuilder, DeleteData, InsertData, UpdateData, SelectData, SqlOperation, FlatQueryColumns, OrderByEntry } from './SqlBuilder.js'
import { hasToSql, operationOf } from './queryData.js'
import { flattenQueryColumns, getQueryColumn } from './queryColumns.js'
import type { AnyTableOrView } from '../utils/ITableOrView.js'
import type { DBColumn } from '../utils/Column.js'
import { type DefaultTypeAdapter, type ProjectionComparison, type ProjectionOutput, type DataTypeClass, CustomBooleanTypeAdapter } from '../TypeAdapter.js'
import type { ConnectionConfiguration, QueryRunner } from '../queryRunners/QueryRunner.js'
import { __isAggregateValueAsArray, __isAllowWhenAggregateValueAsArray, __asDBColumnValueSource, __asNodeValueSource, isValueSource } from '../typeSystem/valueSourceFactory.js'
import type { RawFragment } from '../utils/RawFragment.js'
import { TsSqlError, TsSqlProcessingError } from '../TsSqlError.js'
import { __isJsonDocumentSql } from '../typeSystem/dataTypes.js'
import { type AnyValueSource, type IExecutableDeleteQuery, type IExecutableInsertQuery, type IExecutableSelectQuery, type IExecutableUpdateQuery, type __AggregatedArrayColumns, __isBooleanValueSource } from '../typeSystem/valueSource.js'
import type { ILogicalValueSource } from '../typeSystem/base.js'
import { __classOf, __unadaptedClassOf, __sqlDataTypeOf } from '../nodes/adaptedTypeClass.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'

// Where a column or a table keeps its escaped name, per class of connection: see README.md, "Invariants and traps"
const escapedNameKey: unique symbol = Symbol('escapedName')
const escapedAliasKey: unique symbol = Symbol('escapedAlias')
type EscapedNames = { [escapedNameKey]?: (string | undefined)[], [escapedAliasKey]?: (string | undefined)[] }

function keptEscapedName(owner: object, key: typeof escapedNameKey | typeof escapedAliasKey, connectionClassId: number): string | undefined {
    if (!Object.hasOwn(owner, key)) {
        return undefined
    }
    return (owner as EscapedNames)[key]![connectionClassId]
}

function keepEscapedName(owner: object, key: typeof escapedNameKey | typeof escapedAliasKey, connectionClassId: number, escaped: string): void {
    if (Object.hasOwn(owner, key)) {
        (owner as EscapedNames)[key]![connectionClassId] = escaped
        return
    }
    if (!Object.isExtensible(owner)) {
        return
    }
    const kept: (string | undefined)[] = []
    kept[connectionClassId] = escaped
    Object.defineProperty(owner, key, { value: kept })
}

export abstract class AbstractSqlBuilderCore {
    _defaultTypeAdapter!: DefaultTypeAdapter
    /** The next a type adapter receives: the type adapter of the requested type, if any, and then the connection */
    _nextTypeAdapter!: DefaultTypeAdapter
    _queryRunner!: QueryRunner
    _connectionConfiguration!: ConnectionConfiguration
    _connectionClassId!: number
    _keepsEscapedNames!: boolean
    _operationsThatNeedParenthesis(): OperationsThatNeedParenthesis {
        return operationsThatNeedParenthesis
    }
    /** The name of a table or view as it is written in the query (a generated name gets the one it has there) */
    _tableOrViewName(tableRoot: { __name: string, __generatedName?: boolean | undefined }, context: SqlBuildContext): string {
        return tableRoot.__generatedName ? context.generatedNameOf(tableRoot.__name) : tableRoot.__name
    }
    /** Sets the table or view whose columns are written without its name; a dialect may refuse one */
    _setSafeTableOrView(context: SqlBuildContext, tableOrView: AnyTableOrView | undefined): void {
        context.safeTableOrView = tableOrView
    }
    /** The alias, in the wrapped select, of a column the wrapper converts when it passes on every column */
    _resultConversionInnerAlias(property: string): string {
        return property + '_tsq_raw'
    }
    /** The column is converted in the outermost query (`_appendResultColumnProjection` changes it) */
    _isConvertedResultColumn(value: AnyValueSource, context: SqlBuildContext): boolean {
        return this._appendResultColumnProjection(value, '', context) !== ''
    }
    /**
     * The column is converted in the outermost query, and its converted SQL doesn't compare like the value
     * (its `comparison` is `'none'`): where the query compares it, it must use the value, not the converted SQL
     */
    _needsTheValueOfResultColumnToCompare(value: AnyValueSource, context: SqlBuildContext): boolean {
        return this._isConvertedResultColumn(value, context) && this._projectionComparison(value, 'resultColumn') === 'none'
    }
    /**
     * The column is converted in the outermost query, and its converted SQL doesn't compare like the value of another
     * column or expression (its `comparison` is `'columnEquality'` or `'none'`): where the query compares it with
     * other values, like the arms of a compound query, it must use the value
     */
    _needsTheValueOfResultColumnToCompareAcrossColumns(value: AnyValueSource, context: SqlBuildContext): boolean {
        if (!this._isConvertedResultColumn(value, context)) {
            return false
        }
        const comparison = this._projectionComparison(value, 'resultColumn')
        return comparison === 'none' || comparison === 'columnEquality'
    }
    /**
     * The column is converted in the outermost query, and its converted SQL doesn't order like the value
     * (its `comparison` isn't `'value'`): where the query orders it, it must use the value, not the converted SQL
     */
    _needsTheValueOfResultColumnToOrder(value: AnyValueSource, context: SqlBuildContext): boolean {
        return this._isConvertedResultColumn(value, context) && this._projectionComparison(value, 'resultColumn') !== 'value'
    }
    /** A select of the query, or of one of its compound queries, adds columns of its own (`beforeColumns`) */
    _hasCustomizedColumns(query: SelectData): boolean {
        if (query.__type === 'compound') {
            return this._hasCustomizedColumns(query.__firstQuery) || this._hasCustomizedColumns(query.__secondQuery)
        }
        return !!query.__customization?.beforeColumns
    }
    // Read in the query runner
    _setContainsInsertReturningClause(context: SqlBuildContext, value: boolean | undefined): void {
        context.queryContext.containsInsertReturningClause = value
    }
    // Read in the query runner (AbstractQueryRunner.executeMutationReturning).
    // Set to `false` when the outermost mutation's returning projection collapses
    // to nothing (an empty `returning({})`), so the emitted SQL has no returning
    // clause. The runner then executes it as a plain mutation instead of pushing a
    // no-data statement through the data-returning driver path — which strict
    // drivers reject (better-sqlite3) and others answer with a driver result header
    // instead of rows (mysql2, mariadb). Only set for the outermost query, whose
    // statement is the one actually executed.
    _setContainsMutationReturningClause(context: SqlBuildContext, value: boolean | undefined): void {
        context.queryContext.containsMutationReturningClause = value
    }
    // Read in the query runner (see AbstractQueryRunner.getForcedAffectedRowCount).
    // Set when the affected-row count is known while building the query but the
    // driver can't report it at execution time (Oracle's multi-row INSERT, which
    // is emitted as an anonymous PL/SQL block — Oracle drivers don't populate
    // rowsAffected for PL/SQL blocks). The query runner returns this value as the
    // affected-row count instead of the driver's (absent) one.
    _setForcedAffectedRowCount(context: SqlBuildContext, value: number | undefined): void {
        context.queryContext.forcedAffectedRowCount = value
    }
    _ensureRootQuery(query: SelectData | InsertData | UpdateData | DeleteData, context: SqlBuildContext) {
        if (!context.rootQuery) {
            context.rootQuery = query
        }
    }
    _isCurrentRootQuery(query: SelectData | InsertData | UpdateData | DeleteData, context: SqlBuildContext) {
        return context.rootQuery === query
    }
    _resetRootQuery(query: SelectData | InsertData | UpdateData | DeleteData, context: SqlBuildContext) {
        if (context.rootQuery === query) {
            context.rootQuery = undefined
        }
    }
    _isValue(value: any): boolean {
        if (value === null || value === undefined) {
            return false
        }
        if (!this._connectionConfiguration.allowEmptyString && value === '') {
            return false
        }
        if (Array.isArray(value) && value.length <= 0) {
            return false
        }
        return true
    }
    _isReservedKeyword(_word: string): boolean {
        return false
    }
    _forceAsIdentifier(identifier: string): string {
        return '"' + identifier + '"'
    }
    /** The identifier is already quoted the way the database quotes one (`_forceAsIdentifier`): it is written as it is */
    _isQuotedIdentifier(identifier: string): boolean {
        const quotes = this._forceAsIdentifier('')
        return identifier.length > quotes.length && identifier.startsWith(quotes.slice(0, quotes.length / 2)) && identifier.endsWith(quotes.slice(quotes.length / 2))
    }
    /**
     * The name of an identifier without the quotes of the database, to compose another identifier with it (the alias
     * `<table>__<column>` of the old values of an update): `"plan"` is `plan`, `[s].[t]` is `s.t`
     */
    _identifierWithoutQuotes(identifier: string): string {
        const quotes = this._forceAsIdentifier('')
        let result = identifier
        for (const quote of new Set(quotes)) {
            result = result.split(quote).join('')
        }
        return result
    }
    _escape(identifier: string, strict: boolean, allowReservedKeyword?: boolean): string {
        return this._connectionConfiguration.escape(identifier, strict, allowReservedKeyword)
    }
    /** The name of the column escaped (strict), kept on the column */
    _escapedColumnName(nodeColumn: { __name: string }): string {
        if (!this._keepsEscapedNames) {
            return this._escape(nodeColumn.__name, true)
        }
        const connectionClassId = this._connectionClassId
        let escaped = keptEscapedName(nodeColumn, escapedNameKey, connectionClassId)
        if (escaped === undefined) {
            escaped = this._escape(nodeColumn.__name, true)
            keepEscapedName(nodeColumn, escapedNameKey, connectionClassId, escaped)
        }
        return escaped
    }
    /** The alias of the table or view escaped (strict), kept on it */
    _escapedTableOrViewAlias(tableRoot: { __as?: string | undefined }): string {
        if (!this._keepsEscapedNames) {
            return this._escape(tableRoot.__as!, true)
        }
        const connectionClassId = this._connectionClassId
        let escaped = keptEscapedName(tableRoot, escapedAliasKey, connectionClassId)
        if (escaped === undefined) {
            escaped = this._escape(tableRoot.__as!, true)
            keepEscapedName(tableRoot, escapedAliasKey, connectionClassId, escaped)
        }
        return escaped
    }
    /** The name of the table or view as it is written in the query, escaped; kept on it unless it is a generated name */
    _escapedTableOrViewName(tableRoot: { __name: string, __generatedName?: boolean | undefined }, context: SqlBuildContext): string {
        if (tableRoot.__generatedName) {
            return this._escape(context.generatedNameOf(tableRoot.__name), false)
        }
        if (!this._keepsEscapedNames) {
            return this._escape(tableRoot.__name, false)
        }
        const connectionClassId = this._connectionClassId
        let escaped = keptEscapedName(tableRoot, escapedNameKey, connectionClassId)
        if (escaped === undefined) {
            escaped = this._escape(tableRoot.__name, false)
            keepEscapedName(tableRoot, escapedNameKey, connectionClassId, escaped)
        }
        return escaped
    }
    _needParenthesis(value: any): boolean {
        const operation = operationOf(value)
        if (!operation) {
            return false
        }
        if (this._operationsThatNeedParenthesis()[operation]) {
            return true
        }
        return false
    }
    _needParenthesisExcluding(value: any, excluding: keyof SqlOperation): boolean {
        const operation = operationOf(value)
        if (!operation) {
            return false
        }
        if (operation === excluding) {
            return false
        }
        if (this._operationsThatNeedParenthesis()[operation]) {
            return true
        }
        return false
    }
    _appendColumnName(column: DBColumn, context: SqlBuildContext): string {
        const nodeColumn = __asDBColumnValueSource(column)
        const typeAdapter = nodeColumn.__typeAdapter
        if (__isBooleanValueSource(nodeColumn) && typeAdapter instanceof CustomBooleanTypeAdapter) {
            return '(' + this._appendRawColumnName(column, context) + ' = ' + this._appendLiteralValue(typeAdapter.trueValue, context) + ')'
        }
        return this._appendRawColumnName(column, context)
    }
    _appendColumnNameForCondition(column: DBColumn, context: SqlBuildContext): string {
        const nodeColumn = __asDBColumnValueSource(column)
        const typeAdapter = nodeColumn.__typeAdapter
        if (__isBooleanValueSource(nodeColumn) && typeAdapter instanceof CustomBooleanTypeAdapter) {
            return this._appendRawColumnName(column, context) + ' = ' + this._appendLiteralValue(typeAdapter.trueValue, context)
        }
        return this._appendRawColumnName(column, context)
    }
    _appendRawColumnName(column: DBColumn, context: SqlBuildContext): string {
        const nodeColumn = __asDBColumnValueSource(column)
        const tableOrView = nodeColumn.__tableOrView
        const tableRoot = __asTableOrViewRoot(tableOrView)

        const forceAliasFor = context.forceAliasFor
        const forceAliasAs = context.forceAliasAs
        const fakeNamesOf = context.fakeNamesOf

        if (tableRoot.__valuesForInsert) {
            return this._appendRawColumnNameForValuesForInsert(column, context)
        }

        if (forceAliasFor === tableOrView && forceAliasAs) {
            return this._escape(forceAliasAs, true) + '.' + this._escapedColumnName(nodeColumn)
        }

        if (fakeNamesOf && fakeNamesOf.has(tableOrView)) {
            if (tableRoot.__as) {
                return this._escape('_old_', true) + '.' + this._escape(this._identifierWithoutQuotes(tableRoot.__as + '__' + nodeColumn.__name), true)
            } else {
                return this._escape('_old_', true) + '.' + this._escape(this._identifierWithoutQuotes(this._tableOrViewName(tableRoot, context) + '__' + nodeColumn.__name), true)
            }
        }

        if (tableRoot.__as) {
            return this._escapedTableOrViewAlias(tableRoot) + '.' + this._escapedColumnName(nodeColumn)
        } else if (context.safeTableOrView === tableOrView) {
                return this._escapedColumnName(nodeColumn)
        } else {
            return this._escapedTableOrViewName(tableRoot, context) + '.' + this._escapedColumnName(nodeColumn)
        }
    }
    _appendRawColumnNameForValuesForInsert(column: DBColumn, _context: SqlBuildContext): string {
        const nodeColumn = __asDBColumnValueSource(column)
        return 'excluded.' + this._escapedColumnName(nodeColumn)
    }
    /**
     * Emits a number or string as an inline SQL literal **without escaping**.
     * The caller is responsible for guaranteeing the string is safe to embed
     * verbatim (i.e. it contains no `'` and does not come from user input).
     *
     * This method is intentionally fast: it skips the per-character scan that
     * full SQL-injection-safe escaping requires. It is the right choice when
     * the value is library-internal or comes from a trusted, build-time
     * source — notably `CustomBooleanTypeAdapter.trueValue` /
     * `CustomBooleanTypeAdapter.falseValue`, which are programmer-supplied at
     * table-declaration time and consistently use identifier-like strings
     * (`'T'`, `'Y'`, `'yes'`, etc.).
     *
     * For any value that may contain `'` — in particular, anything that
     * propagates from a runtime API argument such as a `stringConcat`
     * separator — use {@link _appendUnsafeLiteralValue} instead.
     */
    _appendLiteralValue(value: number | string, _context: SqlBuildContext) {
        if (typeof value === 'number') {
            return '' + value
        } else {
            return "'" + value + "'"
        }
    }
    /**
     * Emits a string as an inline SQL literal with SQL-92 single-quote
     * escaping (`'` → `''`). Use this when the value may have been influenced
     * by an API consumer at runtime — for example, the `separator` argument
     * of `stringConcat(value, separator)`. Every supported dialect (Postgres,
     * MySQL, MariaDB, SQLite, Oracle, SQL Server) accepts this form.
     *
     * For known-safe library-internal values, prefer {@link _appendLiteralValue}
     * — it skips the per-character scan and is byte-identical for strings
     * with no embedded `'`.
     */
    _appendUnsafeLiteralValue(value: string, _context: SqlBuildContext) {
        return "'" + value.replaceAll('\\', this._literalBackslash()).replaceAll("'", "''") + "'"
    }
    /** How a backslash is written inside a string literal of the SQL */
    _literalBackslash(): string {
        return '\\'
    }
    _getTableOrViewVisibleName(table: AnyTableOrView): string {
        const t = __asTableOrViewRoot(table)
        let result = this._escape(t.__name, false)
        if (t.__as) {
            result += ' as ' + this._escape(t.__as, true)
        }
        if (t.__customizationName) {
            result += ' (customization name: ' + t.__customizationName + ')'
        }
        return result
    }
    _supportTableAliasWithAs(): boolean {
        return true
    }
    _appendTableOrViewName(table: AnyTableOrView, context: SqlBuildContext): string {
        const t = __asTableOrViewRoot(table)
        if (t.__template) {
            return this._appendRawFragment(t.__template, context)
        }

        const forceAliasFor = context.forceAliasFor
        const forceAliasAs = context.forceAliasAs

        let result = this._appendTableOrViewNameForFrom(table, context)
        if (forceAliasFor === table && forceAliasAs) {
            if (this._supportTableAliasWithAs()) {
                result += ' as '
            } else {
                result += ' '
            }
            result += this._escape(forceAliasAs, true)
        } else if (t.__as) {
            if (this._supportTableAliasWithAs()) {
                result += ' as '
            } else {
                result += ' '
            }
            result += this._escapedTableOrViewAlias(t)
        } else {
            const alias = this._appendTableOrViewNoAliasForFrom(table, context)
            if (alias) {
                if (this._supportTableAliasWithAs()) {
                    result += ' as '
                } else {
                    result += ' '
                }
                result += alias
            }
        }
        return result
    }
    _appendTableOrViewNameForFrom(table: AnyTableOrView, context: SqlBuildContext): string {
        const t = __asTableOrViewRoot(table)
        return this._escapedTableOrViewName(t, context)
    }
    _appendTableOrViewNoAliasForFrom(_table: AnyTableOrView, _context: SqlBuildContext): string {
        return ''
    }
    _appendRawFragment(rawFragment: RawFragment<any>, context: SqlBuildContext): string {
        return this._appendSql(rawFragment as unknown as ToSql, context, false) // RawFragment has a hidden implementation of ToSql
    }
    _appendCondition(condition: ILogicalValueSource<any, any>, context: SqlBuildContext): string {
        if (hasToSql(condition)) {
            return this._appendConditionSql(condition, context, false)
        }
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'invalid value source' }, 'Conditions must have a __toSqlForCondition method')
    }
    _appendSql(value: ToSql | AnyValueSource | IExecutableSelectQuery<any, any, any> | IExecutableInsertQuery<any, any> | IExecutableUpdateQuery<any, any> | IExecutableDeleteQuery<any, any>, context: SqlBuildContext, forceTypeCast: boolean): string {
        return (value as ToSql).__toSql(this as unknown as SqlBuilder, context, forceTypeCast) // All ValueSource or Column have a hidden implementation of ToSql
    }
    _appendSqlParenthesis(value: ToSql | AnyValueSource, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (this._needParenthesis(value)) {
            return '(' + this._appendSql(value, context, forceTypeCast) + ')'
        }
        return this._appendSql(value, context, forceTypeCast)
    }
    _appendSqlParenthesisExcluding(value: ToSql | AnyValueSource, context: SqlBuildContext, excluding: keyof SqlOperation, forceTypeCast: boolean): string {
        if (this._needParenthesisExcluding(value, excluding)) {
            return '(' + this._appendSql(value, context, forceTypeCast) + ')'
        }
        return this._appendSql(value, context, forceTypeCast)
    }
    _appendSpreadValue(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (hasToSql(value)) {
            return '(' + this._appendSql(value, context, forceTypeCast) + ')'
        }
        if (Array.isArray(value)) {
            if (value.length <= 0) {
                return '()'
            }

            let arrayResult = '(' + this._appendValue(value[0], context, typeClass, forceTypeCast)

            for (let i = 1, length = value.length; i < length; i++) {
                arrayResult += ', ' + this._appendValue(value[i], context, typeClass, forceTypeCast)
            }
            return arrayResult + ')'
        }
        const adaptedValue = this._transformParamToDB(value, typeClass, context, forceTypeCast)
        return '(' + this._appendParam(adaptedValue, context, typeClass, forceTypeCast) + ')'
    }
    _appendValue(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (hasToSql(value)) {
            return this._appendSql(value, context, forceTypeCast)
        }
        const adaptedValue = this._transformParamToDB(value, typeClass, context, forceTypeCast)
        return this._appendParam(adaptedValue, context, typeClass, forceTypeCast)
    }
    _appendValueParenthesis(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (this._needParenthesis(value)) {
            return '(' + this._appendValue(value, context, typeClass, forceTypeCast) + ')'
        }
        return this._appendValue(value, context, typeClass, forceTypeCast)
    }
    _appendValueParenthesisExcluding(value: any, context: SqlBuildContext, typeClass: DataTypeClass, excluding: keyof SqlOperation, forceTypeCast: boolean): string {
        if (this._needParenthesisExcluding(value, excluding)) {
            return '(' + this._appendValue(value, context, typeClass, forceTypeCast) + ')'
        }
        return this._appendValue(value, context, typeClass, forceTypeCast)
    }
    _appendConditionSql(value: ToSql | AnyValueSource, context: SqlBuildContext, forceTypeCast: boolean): string {
        return (value as ToSql).__toSqlForCondition(this as unknown as SqlBuilder, context, forceTypeCast) // All ValueSource or Column have a hidden implementation of ToSql
    }
    _appendConditionSqlParenthesis(value: ToSql | AnyValueSource, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (this._needParenthesis(value)) {
            return '(' + this._appendConditionSql(value, context, forceTypeCast) + ')'
        }
        return this._appendConditionSql(value, context, forceTypeCast)
    }
    _appendConditionValue(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (hasToSql(value)) {
            return this._appendConditionSql(value, context, forceTypeCast)
        }
        const adaptedValue = this._transformParamToDB(value, typeClass, context, forceTypeCast)
        return this._appendConditionParam(adaptedValue, context, typeClass, forceTypeCast)
    }
    _appendConditionValueParenthesis(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (this._needParenthesis(value)) {
            return '(' + this._appendConditionValue(value, context, typeClass, forceTypeCast) + ')'
        }
        return this._appendConditionValue(value, context, typeClass, forceTypeCast)
    }
    /**
     * The value as it is sent to the database (the transformValueToDB of its type adapter, or of the connection). With
     * the context of a construction, the value is the next parameter: the context of the type adapter points at it,
     * with forceTypeCast, and what the adapter writes applies to it; without one, the value is only looked at
     */
    _transformParamToDB(value: any, typeClass: DataTypeClass, context?: SqlBuildContext, forceTypeCast: boolean = false): any {
        const adapterContext = this._typeAdapterContextOf(context)
        if (context) {
            const index = context.params.length
            adapterContext.prepareParam(context.queryContext.paramAt(index), index, forceTypeCast, typeClass, __sqlDataTypeOf(typeClass))
        } else {
            adapterContext.prepareParam(undefined, undefined, forceTypeCast, typeClass, __sqlDataTypeOf(typeClass))
        }
        try {
            return this._nextTypeAdapter.transformValueToDB(value, adapterContext)
        } catch (e) {
            // The value would be the next parameter: an invalid one tells which of them it is
            if (context && e instanceof TsSqlError && e.errorReason.reason === 'INVALID_VALUE_TO_SEND_TO_DATABASE' && e.errorReason.paramIndex === undefined) {
                e.errorReason.paramIndex = context.params.length
            }
            throw e
        }
    }
    /**
     * The context the type adapters receive: the one of the construction, or the one of the SQL builder for what is
     * not part of one (a value only looked at, a projection, a value read)
     */
    _typeAdapterContextOf(context?: SqlBuildContext | undefined): TypeAdapterContextImpl {
        if (context) {
            let result = context.typeAdapterContext
            if (!result) {
                result = new TypeAdapterContextImpl(this._connectionConfiguration, context.queryContext)
                context.typeAdapterContext = result
                // The configuration of the connection while the query is built, which the binding of a parameter of
                // the query runner reads (the type of its SQL data type); each execution sets it again
                context.queryContext.connectionConfiguration = this._connectionConfiguration
            }
            return result
        }
        let result = this.__typeAdapterContext
        if (!result) {
            result = new TypeAdapterContextImpl(this._connectionConfiguration)
            this.__typeAdapterContext = result
        }
        return result
    }
    /** The context of the type adapters for what is not part of a construction (see _typeAdapterContextOf) */
    private __typeAdapterContext: TypeAdapterContextImpl | undefined = undefined
    /**
     * The context of the type adapters for a value read from the database: its requested type is resolved with a
     * projection, which uses the other context of the SQL builder
     */
    _typeAdapterReadContextOf(): TypeAdapterContextImpl {
        let result = this.__typeAdapterReadContext
        if (!result) {
            result = new TypeAdapterContextImpl(this._connectionConfiguration)
            this.__typeAdapterReadContext = result
        }
        return result
    }
    private __typeAdapterReadContext: TypeAdapterContextImpl | undefined = undefined
    /**
     * Prepares the read context for the transformValueFromDB of the value, read where it leaves the database in output
     * (its requested type is the one its transformProjection requests), or, without output, read as it is (its
     * requested type is the original one)
     */
    _prepareTypeAdapterReadContext(value: AnyValueSource, output: ProjectionOutput | undefined): TypeAdapterContextImpl {
        const nodeValueSource = __asNodeValueSource(value)
        const result = this._typeAdapterReadContextOf()
        result.prepareRead(__classOf(nodeValueSource), __sqlDataTypeOf(__classOf(nodeValueSource)), output ? this : undefined, value, output ?? 'resultColumn')
        return result
    }
    _appendParam(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        // What the library knows of the parameter, for the query runner. Its value was transformed with the context of
        // the type adapter pointing at it, which then holds the type requested for it and whether the database receives
        // its type (forceTypeCast), which the type adapter can change, and what the adapter kept of it; a value added
        // without that is prepared here with its type and the forceTypeCast of the position
        const index = context.params.length
        const paramContext = context.queryContext.paramAt(index)
        const adapterContext = this._typeAdapterContextOf(context)
        if (adapterContext.index !== index) {
            adapterContext.prepareParam(paramContext, index, forceTypeCast, typeClass, __sqlDataTypeOf(typeClass))
        }
        if (context.assigningValueToColumn) {
            paramContext.isValueForColumn = true
        }
        // The query runner writes the type of the parameter in the placeholder, or sends it with the parameter, when
        // forceTypeCast; it reads the rest from the context of the parameter
        let placeholder = this._queryRunner.addParam(context.params, value, paramContext.requestedType)
        adapterContext.valueSentToDB = value
        adapterContext.startPlaceholder(typeClass)
        placeholder = this._nextTypeAdapter.transformPlaceholder(placeholder, adapterContext)
        adapterContext.clearParam()
        return placeholder
    }
    /**
     * Adds an out parameter of the query that receives the value, with what the library knows of it for the query
     * runner: the original type of the value, and as the type requested, the one the transformProjection of the value
     * requests for output, or without output (the value isn't converted) the original one
     */
    _addOutParam(context: SqlBuildContext, name: string, value: AnyValueSource, output: ProjectionOutput | undefined): string {
        const paramContext = context.queryContext.paramAt(context.params.length)
        const nodeValueSource = __asNodeValueSource(value)
        paramContext.setOriginalType(__unadaptedClassOf(__classOf(nodeValueSource)))
        // The SQL data type of the column; the requested one, the one its transformProjection requests
        paramContext.setOriginalSqlDataType(__sqlDataTypeOf(__classOf(nodeValueSource)))
        if (output) {
            this._resolveRequestedTypeOfProjection(value, output, paramContext)
        }
        paramContext.forceTypeCast = false
        return this._queryRunner.addOutParam(context.params, name, paramContext.requestedType)
    }
    _appendConditionParam(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this._appendParam(value, context, typeClass, forceTypeCast)
    }
    _appendColumnAlias(name: string, context: SqlBuildContext): string {
        if (!this._quoteColumnAliasToKeepItsCase()) {
            return this._escape(name, true)
        }
        if (this._isQuotedIdentifier(name)) {
            // Already quoted by the user, the way the database quotes one
            return name
        }
        if (!context.withGeneratedFinished || context.aggregateArrayWrapped) {
            // Not quoted in the with clause, nor in the query that wraps an aggregated array
            return this._escape(name, true)
        }
        return this._appendColumnAliasKeepingItsCase(name)
    }
    /** The database changes the case of an alias that isn't quoted (PostgreSQL lowers it, Oracle uppers it) */
    _quoteColumnAliasToKeepItsCase(): boolean {
        return false
    }
    /** The alias of a column, written to keep its case (see `_quoteColumnAliasToKeepItsCase`) */
    _appendColumnAliasKeepingItsCase(name: string): string {
        return this._forceAsIdentifier(name)
    }
    // The key of a column in a row returned by the database, for the databases that don't keep the whole alias
    _resultColumnKey(name: string): string {
        return name
    }
    _appendColumnValue(value: AnyValueSource, context: SqlBuildContext, isOutermostQuery: boolean): string {
        const sql = this._appendSql(value, context, false)
        // See README.md, "Aggregated arrays"
        if (isOutermostQuery && isValueSource(value) && __isJsonDocumentSql(__classOf(__asNodeValueSource(value)))) {
            return this._finalizeAggregatedArrayResult(sql)
        }
        return sql
    }
    _finalizeAggregatedArrayResult(sql: string): string {
        return sql
    }
    /**
     * A column of the result of the outermost query (also of the returning of an insert, an update or a delete), as it
     * leaves the database: the `transformProjection` of the type adapter of the value, or the conversion of the library.
     * The column keeps its SQL in the group by, the having and the order by, which compare and order the value, not its
     * converted form.
     */
    _appendResultColumnProjection(value: AnyValueSource, sql: string, context: SqlBuildContext): string {
        return this._appendValueProjection(value, sql, 'resultColumn', sql ? context : undefined)
    }
    /**
     * A value inside the JSON of an aggregated array, as the JSON function of the database receives it: the
     * `transformProjection` of the type adapter of the value, or the conversion of the library. A converted value is
     * the SQL of a value of any type the JSON function takes, whose text transformValueFromDB receives (as a string in
     * the JSON SQL Server's library writes). The leaf of an aggregated array is written
     * outside the select whose distinct, order by and limit compare and order the value: in the aggregate over the
     * wrapped select (`a_N_.<prop>`), or in an aggregate without them (MariaDB orders inside the aggregate by the
     * expression of the column, not by the leaf).
     */
    _appendAggregatedArrayValueProjection(value: AnyValueSource, sql: string, context?: SqlBuildContext): string {
        return this._appendValueProjection(value, sql, 'aggregatedArrayValue', context)
    }
    /** The value inside the JSON of an aggregated array is converted (`_appendAggregatedArrayValueProjection` changes it) */
    _isConvertedAggregatedArrayValue(value: AnyValueSource): boolean {
        return this._appendAggregatedArrayValueProjection(value, '') !== ''
    }
    /**
     * The value inside the JSON of an aggregated array is converted, and its converted SQL doesn't compare like the
     * value (its `comparison` is `'none'`)
     */
    _needsTheValueOfAggregatedArrayValueToCompare(value: AnyValueSource): boolean {
        return this._isConvertedAggregatedArrayValue(value) && this._projectionComparison(value, 'aggregatedArrayValue') === 'none'
    }
    /**
     * The value inside the JSON of an aggregated array is converted, and its converted SQL doesn't order like the
     * value (its `comparison` isn't `'value'`)
     */
    _needsTheValueOfAggregatedArrayValueToOrder(value: AnyValueSource): boolean {
        return this._isConvertedAggregatedArrayValue(value) && this._projectionComparison(value, 'aggregatedArrayValue') !== 'value'
    }
    /**
     * How the SQL of `_appendValueProjection` compares with the value, as the `transformProjection` of the type adapter
     * of the value, or of the connection, says in its context for `output`
     */
    _projectionComparison(value: AnyValueSource, output: ProjectionOutput): ProjectionComparison {
        if (!isValueSource(value)) {
            return 'value'
        }
        this._appendValueProjection(value, '', output)
        return this._typeAdapterContextOf(undefined).comparison
    }
    /**
     * Writes in `into` the type of the value the SQL of `_appendValueProjection` gives for `output`: the one its
     * `transformProjection` requests when it converts the value, otherwise the original one; and the SQL data type it
     * requests, also when it doesn't convert the SQL
     */
    _resolveRequestedTypeOfProjection(value: AnyValueSource, output: ProjectionOutput, into: QueryParamContextImpl): void {
        const adapterContext = this._typeAdapterContextOf(undefined)
        if (this._appendValueProjection(value, '', output) === '') {
            into.requestedType = into.originalType
            into.requestedSqlDataType = adapterContext.requestedSqlDataType
        } else {
            adapterContext.copyRequestedTypeTo(into)
        }
    }
    /**
     * The `transformProjection` of the type adapter of the value, or of the connection, for `output`; its context then
     * holds what it says of the SQL it returns (how it compares, the type of the value it gives). With the context of
     * the construction of a query, what the transformation keeps of the query goes to its context; without it (a call
     * only to learn what the transformation says), it is discarded
     */
    _appendValueProjection(value: AnyValueSource, sql: string, output: ProjectionOutput, context?: SqlBuildContext): string {
        if (!isValueSource(value)) {
            return sql
        }
        const adapterContext = this._typeAdapterContextOf(undefined)
        const nodeValueSource = __asNodeValueSource(value)
        adapterContext.prepareProjection(__classOf(nodeValueSource), __sqlDataTypeOf(__classOf(nodeValueSource)), output, context?.queryContext)
        return this._nextTypeAdapter.transformProjection(sql, adapterContext)
    }
    /**
     * The outermost query must be wrapped in a select that converts its columns (`_appendResultColumnProjection`),
     * because the conversion can't be written in the query itself: in the arms of a compound, a conversion would
     * change how the rows are compared, and the order by of the alias of a column would order the converted value.
     * True when a column of the query is converted and its conversion doesn't compare like the value of the other arm
     * (`_needsTheValueOfResultColumnToCompareAcrossColumns`), or the order by names a column whose conversion doesn't
     * order like the value (`_isOrderByAliasNeedingTheValue`); any other conversion is written in the query itself.
     */
    _needsResultConversionWrap(query: SelectData, context: SqlBuildContext): boolean {
        const queryColumns = query.__columns
        if (!queryColumns) {
            return false
        }
        const columns: FlatQueryColumns = {}
        flattenQueryColumns(queryColumns, columns, '')
        for (const property in columns) {
            if (this._needsTheValueOfResultColumnToCompareAcrossColumns(columns[property]!, context)) {
                return true
            }
        }
        const orderBy = query.__orderBy
        if (orderBy) {
            return this._hasOrderByAliasNeedingTheValue(orderBy, query, context)
        }
        return false
    }
    /** A column of the query, given flattened, is converted in the outermost query (`_isConvertedResultColumn`) */
    _hasConvertedResultColumn(columns: FlatQueryColumns, context: SqlBuildContext): boolean {
        for (const property in columns) {
            if (this._isConvertedResultColumn(columns[property]!, context)) {
                return true
            }
        }
        return false
    }
    /**
     * A distinct select must be wrapped in a select that converts its columns: the distinct of the select itself would
     * compare the converted SQL of a column whose conversion doesn't compare like the value
     * (`_needsTheValueOfResultColumnToCompare`, a distinct compares the values of each column with each other, so
     * `'columnEquality'` doesn't need it), or order by the converted SQL of a column named by the order by whose
     * conversion doesn't order like the value (`_isOrderByAliasNeedingTheValue`). The distinct is applied to the values,
     * and the wrapper converts them.
     */
    _needsDistinctConversionWrap(query: SelectData, columns: FlatQueryColumns, context: SqlBuildContext): boolean {
        if (query.__type !== 'plain' || !query.__distinct || query.__asInlineAggregatedArrayValue || context.resultConversionDeferred || !this._isCurrentRootQuery(query, context)) {
            return false
        }
        for (const property in columns) {
            if (this._needsTheValueOfResultColumnToCompare(columns[property]!, context)) {
                return true
            }
        }
        const orderBy = query.__orderBy
        if (orderBy) {
            return this._hasOrderByAliasNeedingTheValue(orderBy, query, context)
        }
        return false
    }
    /**
     * The distinct of `aggregateAsArrayDistinct` and `aggregateAsArrayOfOneColumnDistinct` is inside the JSON function
     * of the database, which compares what goes in the JSON: a value converted by a conversion that doesn't compare
     * like the value (`_needsTheValueOfAggregatedArrayValueToCompare`) would be compared as its converted SQL. When the
     * aggregate is the only column of a select that isn't grouped (one row, over every row of the from), the select is
     * written as the aggregate, without the distinct, over a select of the distinct values
     * (`select json_agg(<converted a_N_.result>) from (select distinct <value> as result from ...) a_N_`). Undefined
     * when that isn't the case, and the distinct stays inside the aggregate.
     */
    _getDistinctAggregatedArrayToWrap(query: SelectData, columns: FlatQueryColumns): { property: string, __aggregatedArrayColumns: __AggregatedArrayColumns | AnyValueSource } | undefined {
        if (query.__type !== 'plain' || query.__asInlineAggregatedArrayValue || query.__groupBy.length > 0 || query.__having || query.__orderBy) {
            return undefined
        }
        const customization = query.__customization
        if (customization && (customization.afterSelectKeyword || customization.beforeColumns || customization.customWindow || customization.beforeOrderByItems || customization.afterOrderByItems)) {
            return undefined
        }
        let property: string | undefined
        for (const name in columns) {
            if (property !== undefined) {
                return undefined
            }
            property = name
        }
        if (property === undefined) {
            return undefined
        }
        const column = columns[property]
        if (!__isAggregateValueAsArray(column) || !column.__aggregatedArrayDistinct) {
            return undefined
        }
        if (__isAllowWhenAggregateValueAsArray(column) && !column.__allowed) {
            return undefined
        }
        const aggregatedArrayColumns = column.__aggregatedArrayColumns
        const values: FlatQueryColumns = {}
        if (isValueSource(aggregatedArrayColumns)) {
            values['result'] = aggregatedArrayColumns
        } else {
            flattenQueryColumns(aggregatedArrayColumns, values, '')
        }
        for (const name in values) {
            if (this._needsTheValueOfAggregatedArrayValueToCompare(values[name]!)) {
                return { property, __aggregatedArrayColumns: aggregatedArrayColumns }
            }
        }
        return undefined
    }
    /** The columns of the select of the distinct values of an aggregated array (`_getDistinctAggregatedArrayToWrap`) */
    _appendDistinctAggregatedArrayValues(aggregatedArrayColumns: __AggregatedArrayColumns | AnyValueSource, context: SqlBuildContext): string {
        if (isValueSource(aggregatedArrayColumns)) {
            return this._appendColumnValue(aggregatedArrayColumns, context, false) + ' as ' + this._appendColumnAlias('result', context)
        }
        const values: FlatQueryColumns = {}
        flattenQueryColumns(aggregatedArrayColumns, values, '')
        let result = ''
        for (const name in values) {
            if (result) {
                result += ', '
            }
            result += this._appendColumnValue(values[name]!, context, false) + ' as ' + this._appendColumnAlias(name, context)
        }
        return result
    }
    /**
     * The columns of the select that wraps a query to convert them (`_needsResultConversionWrap`), read from the
     * wrapped query, whose alias is `wrapperAlias`.
     */
    _appendResultConversionWrapperColumns(query: SelectData, context: SqlBuildContext, wrapperAlias: string): string {
        const columns: FlatQueryColumns = {}
        flattenQueryColumns(query.__columns, columns, '')
        const withAllColumns = context.resultConversionWithAllColumns
        let result = ''
        for (const property in columns) {
            const alias = this._appendColumnAlias(property, context)
            if (withAllColumns) {
                if (this._isConvertedResultColumn(columns[property]!, context)) {
                    result += (result ? ', ' : '') + this._appendResultColumnProjection(columns[property]!, wrapperAlias + '.' + this._appendColumnAlias(this._resultConversionInnerAlias(property), context), context) + ' as ' + alias
                }
                continue
            }
            if (result) {
                result += ', '
            }
            result += this._appendResultColumnProjection(columns[property]!, wrapperAlias + '.' + alias, context) + ' as ' + alias
        }
        if (withAllColumns) {
            result += (result ? ', ' : '') + wrapperAlias + '.*'
        }
        return result
    }
    _fromNoTable() {
        return ''
    }
    /** An entry of the order by needs the value of the column it names (`_isOrderByAliasNeedingTheValue`) */
    _hasOrderByAliasNeedingTheValue(orderBy: OrderByEntry[], query: SelectData, context: SqlBuildContext): boolean {
        for (let i = 0, length = orderBy.length; i < length; i++) {
            if (this._isOrderByAliasNeedingTheValue(orderBy[i]!, query, context)) {
                return true
            }
        }
        return false
    }
    /**
     * The order by names a column of the select that is converted in the outermost query, and its conversion doesn't
     * order like the value (`_needsTheValueOfResultColumnToOrder`): a bare alias would order by the converted value
     */
    _isOrderByAliasNeedingTheValue(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): boolean {
        const expression = entry.expression
        if (typeof expression !== 'string') {
            return false
        }
        const column = getQueryColumn(query.__columns, expression)
        return !!column && this._needsTheValueOfResultColumnToOrder(column, context)
    }
}
