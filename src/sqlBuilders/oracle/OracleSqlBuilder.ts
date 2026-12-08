import { durationFieldsOf } from '../../nodes/durationOfFields.js'
import { dateOfStoredTimesOf } from '../../values/temporal/temporalReference.js'
import type { PlainTemporalConstantFields } from '../../typeSystem/temporalOptions/plainTemporalFields.js'
import type { SelectColumnSql, SqlBuildContext } from '../SqlBuildContext.js'
import { oracleOperationsThatNeedParenthesis } from './oracleOperationsThatNeedParenthesis.js'
import type { InsertData, SelectData, QueryColumns, FlatQueryColumns, WithSelectData, WithValuesData, OrderByEntry, SqlOperation } from '../SqlBuilder.js'
import { flattenQueryColumns, queryColumnPosition } from '../../tables/queryColumns.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import { CustomBooleanTypeAdapter } from '../../typeAdapters/TypeAdapter.js'
import { OracleDateAsTimestampTypeAdapter } from './OracleDateAsTimestampTypeAdapter.js'
import { AbstractSqlBuilder } from '../AbstractSqlBuilder.js'
import { durationComputedFrom, operationOptionOf, type PlainTemporalDifferenceSql, type ZonedDurationPartsSql } from '../temporalSql.js'
import type { DurationFieldName } from '../../nodes/durationOfFields.js'
import type { ZonedDisambiguation } from '../../typeSystem/temporalOptions/zonedOptions.js'
import { expectPlainTemporalRoundingMode } from '../../typeSystem/temporalOptions/plainTemporalRounding.js'
import { type DBColumn, getColumnOfObject } from '../../tables/Column.js'
import { columnPathsOf } from '../../tables/columnPaths.js'
import { isColumn, isCondition } from '../../nodes/nodeQuestions.js'
import { asDBColumnValueSource, ColumnNode } from '../../nodes/column.js'
import { asNodeValueSource, ValueSourceNode, nodeOf } from '../../nodes/ValueSourceNode.js'
import { isValueSource } from '../../nodes/valueSourceRoot.js'
import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import {
    durationSqlDataTypeOf,
    sqlFamilyOf,
    temporalFieldsOf,
    isBooleanValueSource,
    isLocalDateTimeValueSource,
    isLocalTimeValueSource,
    isUuidValueSource,
} from '../../typeSystem/sqlFamilyQuestions.js'
import { isOracleReservedWord } from './oracleReservedWords.js'
import type { AnyValueSource } from '../../typeSystem/valueSource.js'
import { classOf, classOfPart, sqlDataTypeOf, sqlDataTypeOfPart, typeAdapterOfValueSource } from '../../nodes/adaptedTypeClass.js'
import { isZeroDuration } from '../../values/temporal/durationValues.js'
import { oracleUtcOfInstantOfUtc } from './oracleInstantSql.js'
import { plainTemporalDifferenceOf } from '../../typeSystem/temporalOptions/plainTemporalDifference.js'
import { isPlainTemporalClass } from '../../queryRunners/plainTemporalValues.js'
import { registeredDataType } from '../../typeSystem/dataTypeRegistry.js'
import { isZonedDateTimeClass } from '../../typeSystem/familyQuestions.js'
import { isZonedDateTimeValue } from '../../values/temporal/instantValues.js'
import { zonedDateTimeText } from '../../values/temporal/plainDateTimeText.js'
import { arithmeticOperandClassOf } from '../../typeSystem/dataTypeClasses.js'
import { tableOrViewImplOf } from '../../tables/TableOrViewImpl.js'
import { SqlPart } from '../../nodes/queryPart.js'
import { impl } from '../../nodes/impl.js'
import type { SqlOperation1BaseNode } from '../../nodes/operations.js'
import { ConstNode } from '../../nodes/constants.js'
import type { database } from '../../vocabulary/marks.js'
import type { ConnectionConfiguration } from '../../queryRunners/QueryRunner.js'
import { valueForMessage } from '../../errors/valueForMessage.js'
import { propertyOf } from '../../objects/plainObjects.js'

// A run of the characters of a name without quotes, with the dots between the parts of a name: `$` and `#`
// (`V$SESSION`, `T#1`) and the `@` of a database link (`emp@remote`)
const unquotedNameRun = /[\p{L}\p{M}\p{N}_$#@.]+/uy
const collationName = /^[\p{L}\p{N}_$#]+$/u
// A name without quotes starts with a letter: `_x` is rejected (ORA-00911)
const plainIdentifier = /^[a-zA-Z][a-zA-Z0-9_]*$/

/** What the connection of Oracle gives its SQL builder */
interface OracleConnectionConfiguration extends ConnectionConfiguration {
    readonly uuidStrategy?: 'string' | 'string as sent' | 'custom-functions' | 'built-in'
}

export class OracleSqlBuilder extends AbstractSqlBuilder<OracleConnectionConfiguration> {
    // Oracle truncates a fractional scale of round
    protected override _roundnTruncatesTheScale(): boolean {
        return true
    }
    declare [database]: 'oracle'
    protected override _operationsThatNeedParenthesis() {
        return oracleOperationsThatNeedParenthesis
    }

    override _cot(context: SqlBuildContext, valueSource: SqlPart): string {
        // Oracle has no COT (ORA-00904)
        return '1 / tan(' + this._appendSql(valueSource, context, false) + ')'
    }

    protected override _appendGroupBySelectColumn(
        _entry: AnyValueSource,
        selectColumn: SelectColumnSql,
        _context: SqlBuildContext,
        _isOutermostQuery: boolean,
    ): string {
        // Neither the alias (resolved against the columns of the from first) nor the position (it needs
        // group_by_position_enabled) are safe: the same SQL as the select list, with the same placeholders (bound by
        // name, every occurrence takes the same value), is the same expression for Oracle
        return selectColumn.sql
    }
    protected override _usesInsertSupportWith(): boolean {
        return false
    }
    // In an `update … from` (Oracle 23ai), a column of the set whose name is also a column of another table of the from
    // is `ORA-00918: column ambiguously specified`, where the other databases take the target: with a from or joins
    // (no safe table) it is qualified with the target or its alias
    protected override _appendColumnNameForUpdate(column: DBColumn, context: SqlBuildContext) {
        const nodeColumn = asDBColumnValueSource(column)
        if (context.safeTableOrView === undefined) {
            const tableOrView = nodeColumn[impl].tableOrView
            const tableOrViewImpl = tableOrViewImplOf(tableOrView)
            const qualifier = tableOrViewImpl.as ? this._escape(tableOrViewImpl.as, true) : this._escapedTableOrViewName(tableOrViewImpl, context)
            return qualifier + '.' + this._escapedColumnName(nodeColumn)
        }
        return this._escapedColumnName(nodeColumn)
    }
    /** The function of the library that concatenates giving null for a null operand, with libraryFunctions installed */
    private _oracleConcatFunction(): string | undefined {
        return this._libraryFunctionsInstalled() ? 'tsq_string_util.concat_strict' : undefined
    }
    protected _getUuidStrategy(): 'string' | 'custom-functions' | 'built-in' {
        // 'string as sent' stores a uuid as 'string' does; only the connection reads it otherwise
        const strategy = this.connectionConfiguration.uuidStrategy
        return strategy === 'string as sent' ? 'string' : strategy || 'built-in'
    }
    /**
     * The functions that convert a uuid to its RAW(16) and back: Oracle's own UUID_TO_RAW and RAW_TO_UUID (from 23.9,
     * version 4 uuids only) with 'built-in', the ones of the library with 'custom-functions' (any version, any Oracle)
     */
    private _uuidToRawFunction(): string {
        return this._getUuidStrategy() === 'custom-functions' ? 'tsq_uuid_to_raw' : 'uuid_to_raw'
    }
    private _rawToUuidFunction(): string {
        return this._getUuidStrategy() === 'custom-functions' ? 'tsq_raw_to_uuid' : 'raw_to_uuid'
    }
    private _uuidUsesRawFunctions(): boolean {
        const strategy = this._getUuidStrategy()
        return strategy === 'custom-functions' || strategy === 'built-in'
    }
    // `concat` and null: README.md, "Oracle: `concat` and null"
    protected override _needsParenthesis(value: SqlPart): boolean {
        if (this._oracleConcatFunction() && value.operationName() === '_concat') {
            return false
        }
        return super._needsParenthesis(value)
    }
    protected override _needsParenthesisExcluding(value: SqlPart, excluding: keyof SqlOperation): boolean {
        if (this._oracleConcatFunction() && value.operationName() === '_concat') {
            return false
        }
        return super._needsParenthesisExcluding(value, excluding)
    }
    protected override _concatSql(left: string, right: string): string {
        const concatFunction = this._oracleConcatFunction()
        if (concatFunction) {
            return concatFunction + '(' + left + ', ' + right + ')'
        }
        return super._concatSql(left, right)
    }
    override _concat(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // An empty text is null here: written, it would poison the concatenation of the other modes. It adds nothing.
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._appendSqlParenthesisExcluding(valueSource, context, '_concat', false)
        }
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(valueSource)) {
            return this._appendValueParenthesisExcluding(value, context, typeClass, '_concat', false)
        }
        const configuration = this.connectionConfiguration
        if (this._oracleConcatFunction() || configuration.ignoreNullInConcat) {
            return super._concat(context, valueSource, value, typeClass)
        }
        if (this._concatChainIsNull(valueSource, value, false)) {
            // The chain already holds a null: the concatenation is null
            return this._asNullValue(context, typeClass)
        }
        const nullCheck = this._appendConcatNullCheck(context, valueSource, value, false)
        if (!nullCheck) {
            return super._concat(context, valueSource, value, typeClass)
        }
        return 'case when ' + nullCheck + ' then null else ' + (this._concatChainSql(context, valueSource, value, false, typeClass) || "''") + ' end'
    }
    private _concatChainIsNull(valueSource: SqlPart, value: unknown, dropValue: boolean): boolean {
        if (this._isConcatOfOneOperand(valueSource)) {
            if (this._concatChainIsNull(valueSource.receiver, valueSource.value, this._concatChainDropsValue(valueSource))) {
                return true
            }
        } else if (this._isNullValue(valueSource)) {
            return true
        }
        if (dropValue) {
            return false
        }
        if (this._isConcatOfOneOperand(value)) {
            return this._concatChainIsNull(value.receiver, value.value, this._concatChainDropsValue(value))
        }
        return this._isNullValue(value)
    }
    private _appendConcatNullCheck(context: SqlBuildContext, valueSource: SqlPart, value: unknown, dropValue: boolean): string {
        let left: string
        if (this._isConcatOfOneOperand(valueSource)) {
            left = this._appendConcatNullCheck(context, valueSource.receiver, valueSource.value, this._concatChainDropsValue(valueSource))
        } else if (this._canBeNullWhenTheQueryRuns(valueSource)) {
            left = this._isNull(context, valueSource)
        } else {
            left = ''
        }
        if (dropValue) {
            return left
        }
        let right: string
        if (this._isConcatOfOneOperand(value)) {
            right = this._appendConcatNullCheck(context, value.receiver, value.value, this._concatChainDropsValue(value))
        } else if (value instanceof SqlPart && this._canBeNullWhenTheQueryRuns(value)) {
            right = this._isNull(context, value)
        } else {
            right = ''
        }
        if (!left) {
            return right
        }
        if (!right) {
            return left
        }
        return left + ' or ' + right
    }
    private _concatChainSql(context: SqlBuildContext, valueSource: SqlPart, value: unknown, dropValue: boolean, typeClass: DataTypeClass): string {
        let left: string
        if (this._isConcatOfOneOperand(valueSource)) {
            left = this._concatChainSql(context, valueSource.receiver, valueSource.value, this._concatChainDropsValue(valueSource), typeClass)
        } else if (this._isEmptyTextKnownWhenTheQueryIsBuilt(valueSource)) {
            left = ''
        } else {
            left = this._appendSqlParenthesisExcluding(valueSource, context, '_concat', false)
        }
        if (dropValue) {
            return left
        }
        let right: string
        if (this._isConcatOfOneOperand(value)) {
            right = this._concatChainSql(context, value.receiver, value.value, this._concatChainDropsValue(value), typeClass)
        } else {
            // The receiver of a concatenation is always a node, which has a class: typeClass, the class of the whole
            // concatenation, is there only for the type of classOfPart and is never used
            right = this._appendValueParenthesisExcluding(value, context, classOfPart(valueSource) ?? typeClass, '_concat', false)
        }
        if (!left) {
            return right
        }
        if (!right) {
            return left
        }
        return this._concatSql(left, right)
    }
    private _concatChainDropsValue(node: SqlOperation1BaseNode): boolean {
        return this._concatIgnoresItsOperand(node) || this._isEmptyTextKnownWhenTheQueryIsBuilt(node.value)
    }
    /**
     * Oracle's `||` already ignores a null operand: the base form without its `coalesce` ('' is null here anyway)
     */
    protected override _appendConcatIgnoringNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const left = this._isEmptyTextKnownWhenTheQueryIsBuilt(valueSource)
            ? "''"
            : this._appendSqlParenthesisExcluding(valueSource, context, '_concatIgnoringNull', false)
        const right = this._isEmptyTextKnownWhenTheQueryIsBuilt(value)
            ? "''"
            : this._appendValueParenthesisExcluding(value, context, typeClass, '_concatIgnoringNull', false)
        return left + ' || ' + right
    }
    protected override _likePatternStartingWith(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const concatFunction = this._oracleConcatFunction()
        if (concatFunction) {
            const term = this._escapeLikeWildcard(value, context, typeClass, false)
            const sql = concatFunction + '(' + term + ", '%')"
            return fold ? 'lower(' + sql + ')' : sql
        }
        if (this.connectionConfiguration.ignoreNullInConcat || !this._isOptionalValue(value)) {
            return super._likePatternStartingWith(context, value, typeClass, fold)
        }
        return this._poisonAffixPattern(context, value, typeClass, fold, '', " || '%'")
    }
    protected override _likePatternEndingWith(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const concatFunction = this._oracleConcatFunction()
        if (concatFunction) {
            const term = this._escapeLikeWildcard(value, context, typeClass, false)
            const sql = concatFunction + "('%', " + term + ')'
            return fold ? 'lower(' + sql + ')' : sql
        }
        if (this.connectionConfiguration.ignoreNullInConcat || !this._isOptionalValue(value)) {
            return super._likePatternEndingWith(context, value, typeClass, fold)
        }
        return this._poisonAffixPattern(context, value, typeClass, fold, "'%' || ", '')
    }
    protected override _likePatternContaining(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const concatFunction = this._oracleConcatFunction()
        if (concatFunction) {
            // The function is binary, so gluing both wildcards nests: `f(f('%', term), '%')`.
            const term = this._escapeLikeWildcard(value, context, typeClass, false)
            const sql = concatFunction + '(' + concatFunction + "('%', " + term + "), '%')"
            return fold ? 'lower(' + sql + ')' : sql
        }
        if (this.connectionConfiguration.ignoreNullInConcat || !this._isOptionalValue(value)) {
            return super._likePatternContaining(context, value, typeClass, fold)
        }
        return this._poisonAffixPattern(context, value, typeClass, fold, "'%' || ", " || '%'")
    }
    private _poisonAffixPattern(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean, before: string, after: string): string {
        const check = this._escapeLikeWildcard(value, context, typeClass, false)
        const term = this._escapeLikeWildcard(value, context, typeClass, false)
        const sql = 'case when ' + check + ' is null then null else ' + before + term + after + ' end'
        return fold ? 'lower(' + sql + ')' : '(' + sql + ')'
    }
    protected override _replaceText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        // Oracle's `REPLACE` follows the collation of the session, so on a case-insensitive one (`NLS_COMP=LINGUISTIC`
        // and a CI sort) `replaceAll` would replace the other case too: `replaceCollation` (binary by default) is forced
        // on the operands of the match, and the result goes back to `USING_NLS_COMP`. An empty `replaceCollation` writes
        // the native `replace`
        const collation = this.connectionConfiguration.replaceCollation
        if (!collation) {
            return super._replaceText(context, valueSource, value, value2, typeClass)
        }
        return (
            'replace(' +
            this._appendSqlParenthesis(valueSource, context, false) +
            ' collate ' +
            this._collationName(collation) +
            ', ' +
            this._appendReplaceFind(value, context, typeClass) +
            ' collate ' +
            this._collationName(collation) +
            ', ' +
            this._appendReplaceOperand(value2, context, typeClass) +
            ') collate USING_NLS_COMP'
        )
    }
    protected override _replaceTextInsensitive(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        value2: unknown,
        typeClass: DataTypeClass,
    ): string {
        // A CI collation is forced on the operands of the match: `insensitiveCollation`, or else
        // `replaceInsensitiveCollation` (`BINARY_CI` by default: Oracle's default is case-sensitive). `''` in either
        // writes the bare `replace`, with the collation of the session. The result goes back to `USING_NLS_COMP`
        let collation = this.connectionConfiguration.insensitiveCollation
        if (collation === undefined) {
            collation = this.connectionConfiguration.replaceInsensitiveCollation
        }
        if (!collation) {
            return super._replaceText(context, valueSource, value, value2, typeClass)
        }
        return (
            'replace(' +
            this._appendSqlParenthesis(valueSource, context, false) +
            ' collate ' +
            this._collationName(collation) +
            ', ' +
            this._appendReplaceFind(value, context, typeClass) +
            ' collate ' +
            this._collationName(collation) +
            ', ' +
            this._appendReplaceOperand(value2, context, typeClass) +
            ') collate USING_NLS_COMP'
        )
    }
    private _appendReplaceFind(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return "''"
        }
        return this._appendValueParenthesis(value, context, typeClass, false)
    }
    /**
     * Oracle's replace gives the text for a null text to look for, and deletes each match for a null replacement (a null
     * text is an empty one there). By default (`ignoreNullInConcat` false) a null of the text to look for or of the
     * replacement gives null, as on the other databases: a `case` checks the ones that can be null when the query runs.
     * Not a function of the library: it would lose the collation forced on the operands.
     */
    protected override _replaceAllOrEmptyFind(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        value2: unknown,
        typeClass: DataTypeClass,
        insensitive: boolean,
    ): string {
        if (this.connectionConfiguration.ignoreNullInConcat) {
            return super._replaceAllOrEmptyFind(context, valueSource, value, value2, typeClass, insensitive)
        }
        if (this._isNullValue(value) || this._isNullValue(value2)) {
            return this._asNullValue(context, typeClass)
        }
        let nullCheck = ''
        if (value instanceof SqlPart && this._canBeNullWhenTheQueryRuns(value)) {
            nullCheck = this._isNull(context, value)
        }
        if (value2 instanceof SqlPart && this._canBeNullWhenTheQueryRuns(value2)) {
            const check = this._isNull(context, value2)
            nullCheck = nullCheck ? nullCheck + ' or ' + check : check
        }
        const sql = super._replaceAllOrEmptyFind(context, valueSource, value, value2, typeClass, insensitive)
        if (!nullCheck) {
            return sql
        }
        return 'case when ' + nullCheck + ' then null else ' + sql + ' end'
    }
    protected override _supportReplaceAllEmptyFind(): boolean {
        return true
    }
    // An empty pattern is null, as an empty text; `()` matches at every position, also at the start and at the end
    protected override _replaceAllEmptyFind(context: SqlBuildContext, valueSource: SqlPart, value2: unknown, typeClass: DataTypeClass): string {
        return (
            'regexp_replace(' +
            this._appendSql(valueSource, context, false) +
            ", '()', " +
            this._escapeRegexpReplacement(value2, context, typeClass, false) +
            ')'
        )
    }
    // An empty text is null: a text of the query that is empty can't be told from a null one
    protected override _emptyTextCondition(_context: SqlBuildContext, _value: unknown, _typeClass: DataTypeClass): string | undefined {
        return undefined
    }
    override _isReservedKeyword(word: string): boolean {
        return isOracleReservedWord(word)
    }
    override _isPlainIdentifier(identifier: string): boolean {
        return plainIdentifier.test(identifier)
    }
    protected override _unquotedNameRun(): RegExp {
        return unquotedNameRun
    }
    protected override _unquotedCollationName(): RegExp {
        return collationName
    }
    override _nextSequenceValue(_context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass) {
        return this._escape(sequenceName, false) + '.nextval'
    }
    override _currentSequenceValue(_context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass): string {
        return this._escape(sequenceName, false) + '.currval'
    }
    protected override _fromNoTable() {
        return ' from dual'
    }
    protected override _supportTableAliasWithAs(): boolean {
        return false
    }
    protected override _trueValue(): string {
        return '1'
    }
    protected override _falseValue(): string {
        return '0'
    }
    protected override _trueValueForCondition(): string {
        return '(1=1)'
    }
    protected override _falseValueForCondition(): string {
        return '(0=1)'
    }
    // Oracle's LIKE has no default escape character, so the `\`-escaped wildcards
    // produced by `_escapeLikeWildcard` need an explicit `escape '\'` clause.
    protected override _likeEscape(): string {
        return " escape '\\'"
    }
    /**
     * The booleans are stored as Oracle's BOOLEAN (`booleanStorage: 'boolean'`, Oracle 23ai): they are written as in the
     * SQL standard, like the base builder does; otherwise a boolean is a number 1 / 0
     */
    private _nativeBoolean(): boolean {
        return this.connectionConfiguration.booleanStorage === 'boolean'
    }
    override _true(context: SqlBuildContext): string {
        return this._nativeBoolean() ? 'true' : super._true(context)
    }
    override _false(context: SqlBuildContext): string {
        return this._nativeBoolean() ? 'false' : super._false(context)
    }
    override _appendSql(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (!this._nativeBoolean() && value instanceof ValueSourceNode && !(value instanceof ColumnNode)) {
            const nodeValueSource = value.valueSource
            if (isCondition(nodeValueSource)) {
                if (value.optionalType === 'required') {
                    return 'case when ' + super._appendConditionSql(value, context, forceTypeCast) + ' then 1 else 0 end'
                } else {
                    return (
                        'case when ' +
                        super._appendConditionSql(value, context, forceTypeCast) +
                        ' then 1 when not ' +
                        super._appendConditionSqlParenthesis(value, context, forceTypeCast) +
                        ' then 0 else null end'
                    )
                }
            }
        }
        return super._appendSql(value, context, forceTypeCast)
    }
    override _appendSelectColumnReferenceForCondition(column: AnyValueSource, context: SqlBuildContext): string {
        if (this._nativeBoolean()) {
            if (isColumn(column) && !(typeAdapterOfValueSource(asDBColumnValueSource(column)) instanceof CustomBooleanTypeAdapter)) {
                // A BOOLEAN column of the table is a condition by itself
                return super._appendSelectColumnReferenceForCondition(column, context)
            }
            // A boolean expression of the select (a custom boolean column is one too) is read by Oracle in the having
            // as a condition over the columns it uses, which aren't grouped (ORA-00979): compared with true it is the
            // grouped value
            return '((' + this._appendSelectColumnReference(column, context) + ') = true)'
        }
        // The select list writes a boolean as a value (1 / 0), and the having must refer to that same expression
        // (the grouped one): it is compared with 1 to make it a condition, like _appendConditionSql does with a
        // boolean value. Only a reference to a column gets here: _appendConditionSql handles the other ones
        return '(' + this._appendSelectColumnReference(column, context) + ' = 1)'
    }
    protected override _appendConditionSql(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (!this._nativeBoolean() && value instanceof ValueSourceNode && !(value instanceof ColumnNode)) {
            const nodeValueSource = value.valueSource
            if (isBooleanValueSource(nodeValueSource) && !isCondition(nodeValueSource)) {
                // A boolean used as a condition is a 1 / 0 number: it gets its `= 1` once here, over its value form
                // (`_appendSql`): the condition form of a const or a param is already `(:0 = 1)`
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
    protected override _appendConditionParam(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (this._nativeBoolean()) {
            return super._appendConditionParam(value, context, typeClass, forceTypeCast)
        }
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
    /**
     * A column of a zoned date and time whose SQL data type is a text keeps its RFC 9557 text, the one of Temporal's
     * toString (a TIMESTAMP WITH TIME ZONE keeps it otherwise)
     */
    private _isOracleZonedTextColumn(column: DBColumn): boolean {
        const typeClass = classOf(asDBColumnValueSource(column))
        return isZonedDateTimeClass(typeClass) && sqlDataTypeOf(typeClass)?.family === 'character string'
    }
    /**
     * The value of a column of a zoned date and time kept as its text: of a value, the text of Temporal's toString; of a
     * value computed in the query, its wall clock with its offset and its zone in brackets (the region in capitals)
     */
    protected override _appendValueForColumn(column: DBColumn, value: unknown, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (!this._isOracleZonedTextColumn(column)) {
            return super._appendValueForColumn(column, value, context, forceTypeCast)
        }
        if (isZonedDateTimeValue(value)) {
            return this._appendValue(zonedDateTimeText(value), context, registeredDataType('string'), forceTypeCast)
        }
        if (!(value instanceof ValueSourceNode)) {
            return super._appendValueForColumn(column, value, context, forceTypeCast)
        }
        return 'to_char(' + this._appendSql(value, context, false) + ', \'YYYY-MM-DD"T"HH24:MI:SS.FF9TZH:TZM"["TZR"]"\', \'NLS_DATE_LANGUAGE=AMERICAN\')'
    }
    /** The total of a difference is long here: halfEven writes it once (see AbstractTemporalSqlBuilder) */
    protected override _differenceHalfEvenOverTotalOnce(): boolean {
        return true
    }
    override _appendColumnName(column: DBColumn, context: SqlBuildContext): string {
        if (this._isOracleZonedTextColumn(column)) {
            // In the query, the TIMESTAMP WITH TIME ZONE of its text in its zone (a Z is the offset +00:00)
            const raw = this._appendRawColumnName(column, context)
            if (this._libraryFunctionsInstalled()) {
                return 'tsq_zoned_of_text(' + raw + ')'
            }
            const text = 'replace(' + raw + ", 'Z[', '+00:00[')"
            return (
                '(to_timestamp_tz(substr(' +
                text +
                ', 1, instr(' +
                text +
                ", '[') - 1), 'YYYY-MM-DD\"T\"HH24:MI:SS.FFTZH:TZM') at time zone substr(" +
                text +
                ', instr(' +
                text +
                ", '[') + 1, length(" +
                text +
                ') - instr(' +
                text +
                ", '[') - 1))"
            )
        }
        if (this._nativeBoolean()) {
            return super._appendColumnName(column, context)
        }
        const nodeColumn = asDBColumnValueSource(column)
        const typeAdapter = typeAdapterOfValueSource(nodeColumn)
        if (isBooleanValueSource(nodeColumn)) {
            if (typeAdapter instanceof CustomBooleanTypeAdapter) {
                if (nodeColumn[impl].optionalType === 'required') {
                    return (
                        'case when ' +
                        this._appendRawColumnName(column, context) +
                        ' = ' +
                        this._appendLiteralValue(typeAdapter.trueValue, context) +
                        ' then 1 else 0 end'
                    )
                } else {
                    // A value that is neither its true nor its false value is false, as a where sees it; null stays null
                    return (
                        'case when ' +
                        this._appendRawColumnName(column, context) +
                        ' = ' +
                        this._appendLiteralValue(typeAdapter.trueValue, context) +
                        ' then 1 when ' +
                        this._appendRawColumnName(column, context) +
                        ' <> ' +
                        this._appendLiteralValue(typeAdapter.trueValue, context) +
                        ' then 0 end'
                    )
                }
            }
        }

        return this._appendRawColumnName(column, context)
    }
    override _appendColumnNameForCondition(column: DBColumn, context: SqlBuildContext): string {
        if (this._nativeBoolean()) {
            return super._appendColumnNameForCondition(column, context)
        }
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
    override _inlineSelectAsValueForCondition(query: SelectData, context: SqlBuildContext): string {
        if (this._nativeBoolean()) {
            return super._inlineSelectAsValueForCondition(query, context)
        }
        if (query.oneColumn) {
            const columns = query.columns
            for (const prop in columns) {
                const column = columns[prop]
                if (isValueSource(column) && isBooleanValueSource(asNodeValueSource(column))) {
                    return '((' + this._buildInlineSelect(query, context) + ') = 1)'
                } else {
                    return this._buildInlineSelect(query, context)
                }
            }
        }
        return this._buildInlineSelect(query, context)
    }
    protected override _buildWithValues(withValues: WithValuesData, context: SqlBuildContext): string {
        if (this.connectionConfiguration.compatibilityVersion >= 23_004_000) {
            return super._buildWithValues(withValues, context)
        }
        // Oracle < 23ai has no SQL-standard VALUES table constructor;
        // emulate as `select … from dual union all select … from dual`.
        const tableOrView = withValues.tableOrView
        let columns = ''
        const columnNames = columnPathsOf(withValues.tableOrView)
        for (let i = 0, length = columnNames.length; i < length; i++) {
            const columnName = columnNames[i]!
            const column = getColumnOfObject(tableOrView, columnName)
            if (!column) {
                continue
            }
            if (columns) {
                columns += ', '
            }
            const nodeColumn = asDBColumnValueSource(column)
            columns += this._appendColumnAlias(nodeColumn[impl].name, context)
        }

        const values = withValues.values
        let valuesSql = ''
        for (let i = 0, length = values.length; i < length; i++) {
            if (valuesSql) {
                valuesSql += ' union all '
            }
            const value = values[i]!
            let valueSql = ''
            const columnNames = columnPathsOf(withValues.tableOrView)
            for (let j = 0, length = columnNames.length; j < length; j++) {
                const columnName = columnNames[j]!
                const column = getColumnOfObject(tableOrView, columnName)
                if (!column) {
                    continue
                }
                if (valueSql) {
                    valueSql += ', '
                }
                valueSql += this._appendSetValue(columnName, i, column, propertyOf(value, columnName), context)
            }
            valuesSql += 'select ' + valueSql + ' from dual'
        }

        return this._escape(withValues.name, false) + '(' + columns + ') as (' + valuesSql + ')'
    }
    protected override _appendWithColumns(withData: WithSelectData, context: SqlBuildContext): string {
        if (withData.selectData.type === 'plain') {
            return ''
        }

        const columns: FlatQueryColumns = {}
        flattenQueryColumns(withData.selectData.columns, columns, '')

        let result = ''
        for (const property in columns) {
            if (result) {
                result += ', '
            }
            result += this._appendColumnAlias(property, context)
        }

        return '(' + result + ')'
    }
    protected override _appendWithKeyword(_recursive: boolean): string {
        // Oracle doesn't take the recursive keyword
        return 'with'
    }
    protected override _quoteColumnAliasToKeepItsCase(): boolean {
        return true
    }
    protected override _appendParam(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (sqlFamilyOf(typeClass) === 'uuid' && this._uuidUsesRawFunctions()) {
            return this._uuidToRawFunction() + '(' + super._appendParam(value, context, typeClass, forceTypeCast) + ')'
        }
        return super._appendParam(value, context, typeClass, forceTypeCast)
    }
    protected override _appendColumnValue(value: AnyValueSource, context: SqlBuildContext, isOutermostQuery: boolean): string {
        if (isOutermostQuery && this._uuidUsesRawFunctions()) {
            if (isUuidValueSource(asNodeValueSource(value))) {
                return this._rawToUuidFunction() + '(' + this._appendSql(nodeOf(value), context, false) + ')'
            }
        }
        return this._appendSql(nodeOf(value), context, false)
    }
    override _asString(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._getUuidStrategy() === 'string') {
            return this._appendSql(valueSource, context, false)
        }
        return this._rawToUuidFunction() + '(' + this._appendSql(valueSource, context, false) + ')'
    }
    protected override _exceptKeyword(): string {
        return 'minus'
    }
    protected override _compoundIntersectHasPrecedence(): boolean {
        // Reads a chain of compound operators from left to right
        return false
    }
    protected override _wrapCompoundArm(arm: string, _context: SqlBuildContext): string {
        return 'select * from (' + arm + ')'
    }
    protected override _appendOrderByColumnAlias(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        const expression = entry.expression
        if (query.type === 'compound' && !context.orderByOnWrapper && typeof expression === 'string' && !this._hasCustomizedColumns(query)) {
            // A compound query is ordered by the position of the column; the columns a customization adds come
            // before, and move the position of every column
            const position = queryColumnPosition(query.columns, expression)
            if (position > 0) {
                return position + ''
            }
        }
        return super._appendOrderByColumnAlias(entry, query, context)
    }
    protected override _needsOffsetToOrderSubquery(): boolean {
        // A bare order by in a subquery of an expression (a scalar subquery, the list of an in) is an ORA-00907 (measured
        // on 23.26; a derived table or a with accepts it, and the offset is written there too)
        return true
    }
    override _buildInsertMultiple(query: InsertData, context: SqlBuildContext): string {
        const multiple = query.multiple
        if (!multiple) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'expecting insert of multiple values' }, 'Expected a multiple insert')
        }
        if (multiple.length <= 0) {
            return ''
        }

        this._ensureRootQuery(query, context)
        const oldSafeTableOrView = context.safeTableOrView
        const oldFakeNameOf = context.fakeNamesOf
        context.fakeNamesOf = undefined
        const customization = query.customization
        this._setSafeTableOrView(context, query.table)

        let insertQuery = ''
        if (this._usesInsertSupportWith()) {
            insertQuery += this._buildWith(query, context)
        }
        insertQuery += 'begin '

        const columnsInShape = this._columnsOfInsertShape(query)
        for (let i = 0, length = multiple.length; i < length; i++) {
            if (customization && customization.beforeQuery) {
                insertQuery += this._appendRawFragment(customization.beforeQuery, context) + ' '
            }
            insertQuery += this._buildInsertInto(query, context)
            insertQuery += this._buildInsertColumnsAndValues(query, multiple[i]!, i, columnsInShape, context)
            insertQuery += this._buildInsertEnd(query, context)
            insertQuery += '; '
        }

        this._setSafeTableOrView(context, oldSafeTableOrView)
        context.fakeNamesOf = oldFakeNameOf
        this._resetRootQuery(query, context)

        insertQuery += 'end;'

        // See README.md, "Insert"
        this._setForcedAffectedRowCount(context, multiple.length)

        return insertQuery
    }
    override _buildInsertDefaultValues(query: InsertData, context: SqlBuildContext): string {
        this._ensureRootQuery(query, context)
        const oldSafeTableOrView = context.safeTableOrView
        const oldFakeNameOf = context.fakeNamesOf
        context.fakeNamesOf = undefined

        const table = query.table
        this._setSafeTableOrView(context, table)

        let insertQuery = this._buildInsertStart(query, context)

        let columns = ''
        const columnNames = columnPathsOf(table)
        for (let i = 0, length = columnNames.length; i < length; i++) {
            const columnName = columnNames[i]!
            const column = getColumnOfObject(table, columnName)
            if (!column) {
                continue
            }

            if (columns) {
                columns += ', '
            }

            columns += this._appendRawColumnName(column, context)
        }

        insertQuery += ' (' + columns + ')'
        insertQuery += this._buildInsertOutput(query, context)

        let values = ''
        for (let i = 0, length = columnNames.length; i < length; i++) {
            const columnName = columnNames[i]!
            const column = getColumnOfObject(table, columnName)
            if (!column) {
                continue
            }

            if (values) {
                values += ', '
            }

            const nodeColumn = asDBColumnValueSource(column)
            if (nodeColumn[impl].sequenceName) {
                values += this._nextSequenceValue(context, nodeColumn[impl].sequenceName, classOf(nodeColumn))
            } else {
                values += 'default'
            }
        }

        insertQuery += ' values (' + values + ')'
        insertQuery += this._buildInsertEnd(query, context)

        this._setSafeTableOrView(context, oldSafeTableOrView)
        context.fakeNamesOf = oldFakeNameOf
        this._resetRootQuery(query, context)
        return insertQuery
    }
    protected override _buildInsertReturning(query: InsertData, context: SqlBuildContext): string {
        const idColumn = query.idColumn
        if (idColumn) {
            this._setContainsInsertReturningClause(context, true)
            const idColumnSql = this._appendSql(nodeOf(idColumn), context, false)
            const placeholder = this._addOutParam(context, '', idColumn, undefined) // Empty name for the out params, no special name is requiered
            return ' returning ' + idColumnSql + ' into ' + placeholder
        }

        const result = this._buildQueryReturning(query.columns, context)
        this._setContainsInsertReturningClause(context, !!result)
        return result
    }
    protected override _buildQueryReturning(queryColumns: QueryColumns | undefined, context: SqlBuildContext): string {
        if (!queryColumns) {
            return ''
        }
        const columns: FlatQueryColumns = {}
        flattenQueryColumns(queryColumns, columns, '')

        let requireComma = false
        let result = ''
        for (const property in columns) {
            if (requireComma) {
                result += ', '
            }
            const column = columns[property]!
            const sql = this._appendSql(nodeOf(column), context, false)
            result += this._appendResultColumnProjection(column, sql, context)
            requireComma = true
        }
        if (result) {
            result += ' into '
        }
        requireComma = false
        for (const property in columns) {
            if (requireComma) {
                result += ', '
            }
            const column = columns[property]!
            // The OUT bind receives the value the converted SQL gives: of the type its transformProjection requests, or of
            // the type of the column
            const placeholder = this._addOutParam(context, property, column, 'resultColumn')
            result += placeholder
            requireComma = true
        }
        if (!result) {
            return ''
        }
        return ' returning ' + result
    }
    override _isNull(context: SqlBuildContext, valueSource: SqlPart): string {
        if (valueSource instanceof ColumnNode) {
            // The null state lives in the stored column, not in the 0/1 expression a
            // CustomBooleanTypeAdapter column remaps to (which is never null for a
            // required adapter), so the null check must read the raw column name.
            return this._appendRawColumnName(valueSource.column(), context) + ' is null'
        } else if (valueSource instanceof ValueSourceNode) {
            const nodeValueSource = valueSource.valueSource
            if (isCondition(nodeValueSource) && !this._nativeBoolean()) {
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
    override _isNotNull(context: SqlBuildContext, valueSource: SqlPart): string {
        if (valueSource instanceof ColumnNode) {
            return this._appendRawColumnName(valueSource.column(), context) + ' is not null'
        } else if (valueSource instanceof ValueSourceNode) {
            const nodeValueSource = valueSource.valueSource
            if (isCondition(nodeValueSource) && !this._nativeBoolean()) {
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
    /**
     * A localDateTime or a localTime that Oracle holds in a DATE: a column declared with an
     * OracleDateAsTimestampTypeAdapter, or a value made from it that keeps the adapter (max, min, nullIfValue, an
     * inline select). A DATE holds the time, but `extract` reads it as a date without time (ORA-30076) and `to_char`
     * has no fraction of a second for it (ORA-01821): only the getters of the time need it as a timestamp, and
     * valueWhenNull, which turns it into one. Everywhere else it is written as it is, read the same as a TIMESTAMP.
     */
    private _isDateReadAsTimestamp(value: unknown): boolean {
        if (!(value instanceof ValueSourceNode)) {
            return false
        }
        const nodeValueSource = value.valueSource
        return (
            typeAdapterOfValueSource(nodeValueSource) instanceof OracleDateAsTimestampTypeAdapter &&
            (isLocalDateTimeValueSource(nodeValueSource) || isLocalTimeValueSource(nodeValueSource))
        )
    }
    // An empty text is null in Oracle, also with allowEmptyString
    protected override _isNullSent(sent: unknown): boolean {
        return sent === null || sent === undefined || sent === ''
    }
    override _is(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const sameBooleanColumns = this._sameBooleanColumnsComparison(context, valueSource, value, 'decode(', ', ', ', 1, 0 ) = 1')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return (
            'decode(' +
            this._appendSqlParenthesis(valueSource, context, false) +
            ', ' +
            this._appendValueOperandParenthesis(value, context, typeClass) +
            ', 1, 0 ) = 1'
        )
    }
    override _isNot(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const sameBooleanColumns = this._sameBooleanColumnsComparison(context, valueSource, value, 'decode(', ', ', ', 1, 0 ) = 0')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return (
            'decode(' +
            this._appendSqlParenthesis(valueSource, context, false) +
            ', ' +
            this._appendValueOperandParenthesis(value, context, typeClass) +
            ', 1, 0 ) = 0'
        )
    }
    override _random(_context: SqlBuildContext): string {
        return '(select dbms_random.value from dual)'
    }
    override _pi(_context: SqlBuildContext): string {
        // Oracle has no `PI()` function; `ACOS(-1)` yields the mathematical
        // constant π via the inverse cosine identity.
        return 'acos(-1)'
    }
    override _currentDate(_context: SqlBuildContext): string {
        return 'trunc(current_timestamp)'
    }
    override _currentPlainDateTime(_context: SqlBuildContext): string {
        // A TIMESTAMP, the wall clock of the session (the zone of the database), as a plainDateTime is: compared with a
        // TIMESTAMP column without converting the column to a timestamp with time zone
        return 'localtimestamp'
    }
    override _currentInstant(_context: SqlBuildContext): string {
        // A timestamp with time zone, its instant whatever the zone of the session
        return 'systimestamp'
    }
    /**
     * The date a time of the day is stored on (dateOfStoredTimes of the connection, 1972-01-01 by default), a TIMESTAMP:
     * Oracle has no type of a time alone
     */
    private _oracleDateOfStoredTimes(): string {
        return "timestamp '" + dateOfStoredTimesOf(this.connectionConfiguration.dateOfStoredTimes) + " 00:00:00'"
    }
    override _currentTime(_context: SqlBuildContext): string {
        // Oracle has no type of a time alone: a localTime is kept on dateOfStoredTimes, and the current time is put on
        // that day, so it compares with a localTime only by the time of the day (`localtimestamp` carries today)
        return this._oracleDateOfStoredTimes() + ' + (localtimestamp - trunc(localtimestamp))'
    }
    override _valueWhenNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isDateReadAsTimestamp(valueSource) && !this._isDateReadAsTimestamp(value)) {
            // nvl has the type of its first operand: a DATE read as a timestamp with something else makes it a
            // TIMESTAMP, so the result needs nothing more (it doesn't keep the adapter). A first operand of another
            // type already decides it, and two of them stay a DATE that keeps the adapter
            return 'nvl(cast(' + this._appendSql(valueSource, context, false) + ' as timestamp), ' + this._appendValueOperand(value, context, typeClass) + ')'
        }
        return 'nvl(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValueOperand(value, context, typeClass) + ')'
    }
    override _divide(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // Oracle divides in NUMBER, exact to 38 significant digits, more than a double: a cast to float would lose them
        return (
            this._appendSqlParenthesis(valueSource, context, false) +
            ' / ' +
            this._appendValueParenthesis(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
        )
    }
    override _modulo(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // Oracle does not accept `a % b`; the `%` token is a syntax error.
        // Use the built-in MOD(a, b) function instead.
        return (
            'mod(' +
            this._appendSql(valueSource, context, false) +
            ', ' +
            this._appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    protected override _appendCastAsDouble(sql: string): string {
        return 'cast(' + sql + ' as float)'
    }
    protected override _appendCastAsInteger(sql: string): string {
        // Oracle has no bigint; NUMBER(38) is its 64 bits (and wider) integer type.
        return 'cast(' + sql + ' as number(38))'
    }
    override _log10(context: SqlBuildContext, valueSource: SqlPart): string {
        // Oracle's LOG signature is LOG(base, value), so the base 10 goes first.
        return 'log(10, ' + this._appendSql(valueSource, context, false) + ')'
    }
    override _day(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(day from ' + (this._appendZonedUtcTimestamp(context, valueSource) ?? this._appendSql(valueSource, context, false)) + ')'
    }
    protected override _supportDatabaseOutsideUtc(): boolean {
        return true
    }
    /**
     * With a databaseTimeZone other than UTC, a localDateTime or a localTime for the date functions: a TIMESTAMP with the
     * digits of the UTC of its instant, which the database completes with its session (see oracleZonedValueSql), so they
     * keep giving the parts in UTC. Undefined in UTC, or for a value of another type
     */
    private _appendZonedUtcTimestamp(context: SqlBuildContext, valueSource: SqlPart): string | undefined {
        if (!this._isDatabaseOutsideUtc() || !(valueSource instanceof ValueSourceNode)) {
            return undefined
        }
        const nodeValueSource = valueSource.valueSource
        const zoned = oracleZonedValueSql(
            this._appendSql(valueSource, context, false),
            classOf(nodeValueSource),
            this.connectionConfiguration.dateToConvertTimesBetweenZones,
        )
        return zoned ? 'sys_extract_utc(' + zoned + ')' : undefined
    }
    // Oracle counts a negative start from the end like JS, but answers '' once the start runs
    // past the beginning of the string, where JS clamps it and returns the whole string.
    // `greatest(start, -length(x))` is that clamp, and it costs one extra reference to the
    // receiver — the only way to express it here: Oracle has no `right()`, its 2-argument
    // `substr` does not clamp (so the tail cannot be taken first and sliced), and
    // `regexp_substr(x, '.{1,n}$')` — which would reference the receiver once — anchors `$`
    // BEFORE a trailing newline, silently truncating any value that ends in one.
    //
    // A start of -1 needs no clamp at all: an Oracle string that is not NULL has at least one
    // character (the empty string IS NULL here), so `greatest(-1, -length(x))` is always -1.
    private _substrNegativeStart(context: SqlBuildContext, valueSource: SqlPart, value: number): string {
        if (value === -1) {
            return this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value, context, registeredDataType('int'), false)
        }
        return (
            this._appendSql(valueSource, context, false) +
            ', greatest(' +
            this._appendValue(value, context, registeredDataType('int'), false) +
            ', -length(' +
            this._appendSql(valueSource, context, false) +
            '))'
        )
    }
    override _substrToEnd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (typeof value === 'number' && value < 0) {
            return 'substr(' + this._substrNegativeStart(context, valueSource, value) + ')'
        }
        return super._substrToEnd(context, valueSource, value, typeClass)
    }
    override _substr(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        value2 = this._clampSubstrCount(value2)
        if (typeof value === 'number' && value < 0) {
            return (
                'substr(' +
                this._substrNegativeStart(context, valueSource, value) +
                ', ' +
                this._appendValue(value2, context, registeredDataType('int'), false) +
                ')'
            )
        }
        return super._substr(context, valueSource, value, value2, typeClass)
    }
    override _epochMilliseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        const zoned = this._appendZonedUtcTimestamp(context, valueSource)
        if (zoned) {
            return '(trunc(' + zoned + ") - date '1970-01-01') * 86400000 + to_number(to_char(" + zoned + ", 'SSSSSFF3'))"
        }
        if (this._isDateReadAsTimestamp(valueSource)) {
            // A DATE has no fraction of a second: the day count is the whole time. A value made from the column may
            // not be a DATE (nullif with a timestamp gives a TIMESTAMP, and a TIMESTAMP minus a DATE is an interval)
            // The difference of two DATEs is a decimal number of days, inexact for a second (1/86400): rounded to seconds
            const date =
                valueSource instanceof ColumnNode
                    ? this._appendSql(valueSource, context, false)
                    : 'cast(' + this._appendSql(valueSource, context, false) + ' as date)'
            return 'round((' + date + " - date '1970-01-01') * 86400) * 1000"
        }
        // Whole days from trunc, the seconds since midnight and the milliseconds from 'SSSSSFF3' (FF3 truncates, like a
        // Date): the time of day is always forward, so it is exact before 1970 too
        const utc = this._appendUtcTimestamp(context, valueSource)
        return '(trunc(' + utc + ") - date '1970-01-01') * 86400000 + to_number(to_char(" + utc + ", 'SSSSSFF3'))"
    }
    override _epochNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        // Its wall clock in UTC with all its digits (a value without zone, a DATE too, is completed with the zone of the
        // session): the whole days, the seconds since midnight and the nanoseconds ('SSSSSFF9'), always forward
        const utc = this._oracleDeclaredUtcWallClock(context, valueSource) ?? this._oracleUtcOf(this._appendSql(valueSource, context, false))
        return '(trunc(' + utc + ") - date '1970-01-01') * 86400000000000 + to_number(to_char(" + utc + ", 'SSSSSFF9'))"
    }
    override _instantInUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._oracleDeclaredUtcWallClock(context, valueSource) ?? this._oracleUtcOf(this._appendSql(valueSource, context, false))
    }
    /**
     * A value declared without zone (see _isDeclaredWithoutZone), its wall clock as a timestamp: the value itself, and a
     * DATE (no fraction of a second) as a timestamp, whose parts extract and to_char read
     */
    private _oracleDeclaredWallClock(context: SqlBuildContext, valueSource: SqlPart): string {
        const sql = this._appendSql(valueSource, context, false)
        const sqlDataType = sqlDataTypeOfPart(valueSource)
        return sqlDataType?.family === 'datetime' && sqlDataType.precision === 0 ? 'cast(' + sql + ' as timestamp(9))' : sql
    }
    /** The wall clock in UTC of a value declared without zone of a database in UTC (see _oracleDeclaredWallClock); undefined otherwise */
    private _oracleDeclaredUtcWallClock(context: SqlBuildContext, valueSource: SqlPart): string | undefined {
        return !this._isDatabaseOutsideUtc() && this._isDeclaredWithoutZone(valueSource) ? this._oracleDeclaredWallClock(context, valueSource) : undefined
    }
    /**
     * The date and time in UTC of the SQL of an instant: of one the query computed in UTC, that date and time (see
     * oracleUtcOfInstantOfUtc); otherwise its timestamp with time zone in UTC (a value without zone, a DATE too, is
     * completed with the zone of the session)
     */
    private _oracleUtcOf(sql: string): string {
        return oracleUtcOfInstantOfUtc(sql) ?? 'sys_extract_utc(cast(' + sql + ' as timestamp(9) with time zone))'
    }
    /** Oracle keeps nanoseconds: the step is in them */
    protected override _dateTimeRoundFunctionName(_tick: bigint): string | undefined {
        return 'tsq_datetime_round'
    }
    protected override _instantOfUtc(_context: SqlBuildContext, sql: string): string {
        return 'from_tz(' + sql + ", '+00:00')"
    }
    override _supportZonedDateTimes(): boolean {
        return true
    }
    /** A zoned date and time is a TIMESTAMP WITH TIME ZONE with its region: its instant as it is */
    override _zonedToInstant(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendSqlParenthesis(valueSource, context, false)
    }
    /** Its wall clock, in its zone: a TIMESTAMP WITH TIME ZONE cast to a TIMESTAMP keeps its date and time */
    override _zonedToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(' + this._appendSqlParenthesis(valueSource, context, false) + ' as timestamp(9))'
    }
    /**
     * The name of its zone: Oracle writes a region in capitals (`EUROPE/MADRID`), its name as Temporal writes it is in
     * V$TIMEZONE_NAMES (readable by every user); an offset (`+05:30`) is as Oracle writes it
     */
    override _zonedTimeZoneId(context: SqlBuildContext, valueSource: SqlPart): string {
        const region = 'to_char(' + this._appendSqlParenthesis(valueSource, context, false) + ", 'TZR')"
        return 'coalesce((select min(tzname) from v$timezone_names where upper(tzname) = ' + region + '), ' + region + ')'
    }
    override _zonedOffset(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'to_char(' + this._appendSqlParenthesis(valueSource, context, false) + ", 'TZH:TZM')"
    }
    override _zonedOffsetNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        const value = this._appendSqlParenthesis(valueSource, context, false)
        return '(extract(timezone_hour from ' + value + ') * 3600 + extract(timezone_minute from ' + value + ') * 60) * 1000000000'
    }
    /** The instant (its wall clock in UTC) in the zone given: the zone keeps its rules, its offset is the one of the instant */
    override _instantToZoned(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        return 'from_tz(' + this._instantInUtc(context, valueSource) + ", '+00:00') at time zone " + this._oracleTimeZoneSql(context, value)
    }
    override _zonedInUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'sys_extract_utc(' + this._appendSql(valueSource, context, false) + ')'
    }
    /** The zone of a zoned date and time, as `at time zone` takes it: its region (in capitals) or its offset */
    protected override _zonedZoneOf(_context: SqlBuildContext, _zoned: SqlPart, sql: string): string {
        return 'to_char(' + sql + ", 'TZR')"
    }
    protected override _zonedUtcOf(sql: string): string {
        return 'sys_extract_utc(' + sql + ')'
    }
    /** Oracle merges a view into the query that uses it, unless it reads rownum */
    protected override _zonedComputedOnceFence(): string {
        return ' where rownum = 1'
    }
    protected override _zonedWallOf(sql: string, _zone: string): string {
        return 'cast(' + sql + ' as timestamp(9))'
    }
    protected override _zonedWallClockOfPlain(sql: string): string {
        return 'cast(' + sql + ' as timestamp(9))'
    }
    protected override _zonedWallOfUtc(utc: string, zone: string): string {
        return 'cast((from_tz(' + utc + ", '+00:00') at time zone " + zone + ') as timestamp(9))'
    }
    /** The instant (its wall clock in UTC) in a zone, a TIMESTAMP WITH TIME ZONE whose zone is it */
    protected override _zonedOfUtc(utc: string, zone: string): string {
        return 'from_tz(' + utc + ", '+00:00') at time zone " + zone
    }
    protected override _zonedSecondsInterval(seconds: string): string {
        return 'numtodsinterval(' + seconds + ", 'second')"
    }
    protected override _zonedMidnightOf(wall: string, nextDay: boolean): string {
        return 'cast(trunc(' + wall + ')' + (nextDay ? ' + 1' : '') + ' as timestamp(9))'
    }
    /** A time zone where Oracle takes it, after `at time zone`, which accepts no bind (see _oracleTimeZoneSql) */
    protected override _zonedTimeZoneSql(context: SqlBuildContext, value: unknown): string {
        return this._oracleTimeZoneSql(context, value)
    }
    /**
     * A wall clock plus the months (the day kept in the month, or the query failing when the month hasn't it, with
     * reject) and the days of the date of a duration: add_months of its day (see _appendKeepingTheDay), its time of the day
     * added back
     */
    protected override _zonedWallPlusDate(
        context: SqlBuildContext,
        wall: string,
        months: string | undefined,
        days: string | undefined,
        reject: boolean,
    ): string {
        let added = wall
        if (months !== undefined) {
            added = 'cast(' + this._appendKeepingTheDay('trunc(' + wall + ')', months) + ' as timestamp(9)) + (' + wall + ' - trunc(' + wall + '))'
            if (reject) {
                // The day of the value in the month reached, checked, minus the day of the value: no day
                const monthIndex = '(extract(year from ' + wall + ') * 12 + extract(month from ' + wall + ') - 1 + ' + months + ')'
                const checkedDay = this._validDayOrError(
                    context,
                    this._truncatedDivision(monthIndex, '12'),
                    this._integerRemainder(monthIndex, '12') + ' + 1',
                    'extract(day from ' + wall + ')',
                )
                added = this._shiftDays(context, added, '(' + checkedDay + ' - extract(day from ' + wall + '))')
            }
        }
        if (days !== undefined) {
            added += ' + numtodsinterval(' + days + ", 'day')"
        }
        return '(' + added + ')'
    }
    /**
     * The parts of a duration (multiplied by sign) a zoned date and time adds (see ZonedDurationPartsSql): an interval of
     * days to seconds of Oracle has whole days and its time; one of years to months only months
     */
    protected override _zonedDurationParts(context: SqlBuildContext, value: unknown, sign: 1 | -1): ZonedDurationPartsSql | undefined {
        if (!(value instanceof ValueSourceNode)) {
            const parts = this._constantDurationParts(value, registeredDataType('zonedDateTime'), 'timestamp', sign)
            if (isZeroDuration(parts)) {
                return undefined
            }
            const int = registeredDataType('int')
            let seconds: string | undefined
            if (parts.seconds !== 0 || parts.nanoseconds !== 0) {
                seconds = this._appendValue(BigInt(parts.seconds), context, registeredDataType('bigint'), false)
                if (parts.nanoseconds !== 0) {
                    seconds += ' + ' + this._appendValue(parts.nanoseconds, context, int, false) + ' / 1000000000'
                }
                seconds = 'numtodsinterval(' + seconds + ", 'second')"
            }
            return {
                months: parts.months === 0 ? undefined : this._appendValue(parts.months, context, int, false),
                days: parts.days === 0 ? undefined : this._appendValue(parts.days, context, int, false),
                seconds,
                hasDate: undefined,
            }
        }
        const duration: SqlPart = value
        if (durationFieldsOf(duration)) {
            const parts = this._zonedDurationOfFieldsParts(context, duration, sign)
            const time =
                parts.seconds === undefined
                    ? parts.nanoseconds === undefined
                        ? undefined
                        : parts.nanoseconds + ' / 1000000000'
                    : parts.nanoseconds === undefined
                      ? parts.seconds
                      : parts.seconds + ' + ' + parts.nanoseconds + ' / 1000000000'
            if (parts.months === undefined && parts.days === undefined && time === undefined) {
                return undefined
            }
            return {
                months: parts.months,
                days: parts.days,
                seconds: time === undefined ? undefined : 'numtodsinterval(' + time + ", 'second')",
                hasDate: parts.hasDate,
            }
        }
        const sql = this._isComputedZonedOperand(duration) ? 'tsq_z.d' : this._appendSql(duration, context, false)
        const negative = sign < 0 ? '-' : ''
        if (this._isDurationKeptAsText(duration)) {
            const months = this._durationPartFunctionName() + '(' + sql + ", 'M')"
            const days = this._durationPartFunctionName() + '(' + sql + ", 'D')"
            const seconds =
                'numtodsinterval(' +
                negative +
                this._durationPartFunctionName() +
                '(' +
                sql +
                ", 'S') + " +
                negative +
                this._durationPartFunctionName() +
                '(' +
                sql +
                ", 'N') / 1000000000, 'second')"
            return { months: negative + months, days: negative + days, seconds, hasDate: months + ' <> 0 or ' + days + ' <> 0' }
        }
        const interval = this._isComputedZonedOperand(duration) ? sql : this._appendSqlParenthesis(duration, context, false)
        if (this._isYearToMonthDuration(duration)) {
            // Only months: always a date (no months adds nothing to the wall clock, taken back to the same instant)
            return {
                months: negative + '(extract(year from ' + interval + ') * 12 + extract(month from ' + interval + '))',
                days: undefined,
                seconds: undefined,
                hasDate: undefined,
            }
        }
        const days = negative + 'extract(day from ' + interval + ')'
        const seconds = '(' + interval + ' - numtodsinterval(extract(day from ' + interval + "), 'day'))" + (sign < 0 ? ' * -1' : '')
        return { months: undefined, days, seconds, hasDate: 'extract(day from ' + interval + ') <> 0' }
    }
    /*
     * A wall clock taken to its zone: Oracle's own from_tz, which takes the later instant of a wall clock the zone repeats,
     * as Temporal's 'later' (Temporal's 'compatible' takes the earlier one), and fails for one it skips (ORA-01878); with
     * the functions of the library (libraryFunctions), tsq_zoned_of_wall, as Temporal disambiguates it. The SQL is the
     * TIMESTAMP WITH TIME ZONE in its zone
     */
    /** Whether the functions of the library that compute as Temporal are in the database (`libraryFunctions`) */
    private _oracleTemporalFunctions(): boolean {
        return this._libraryFunctionsInstalled()
    }
    /**
     * The instant of a wall clock (a TIMESTAMP) in a zone (as `at time zone` takes it), with Temporal's disambiguation, or
     * Oracle's without the functions of the library; with a preferred offset (its text, like '+02:00'), the wall clock with
     * it when the zone gives it back with it ('prefer' of Temporal's option offset)
     */
    private _oracleInstantOfWall(wall: string, zone: string, disambiguation: ZonedDisambiguation, preferredOffset: string | undefined): string {
        if (this._oracleTemporalFunctions()) {
            return (
                'tsq_zoned_of_wall(' + wall + ', ' + zone + ", '" + disambiguation + "'" + (preferredOffset === undefined ? '' : ', ' + preferredOffset) + ')'
            )
        }
        if (disambiguation === 'earlier' || disambiguation === 'reject') {
            throw new TsSqlProcessingError(
                { reason: 'UNSUPPORTED_QUERY' },
                "Oracle takes a wall clock its zone repeats as the later instant, and fails for one it skips: the disambiguation '" +
                    disambiguation +
                    "' needs the functions of the library (libraryFunctions: 'installed')",
            )
        }
        if (preferredOffset === undefined) {
            return 'from_tz(' + wall + ', ' + zone + ')'
        }
        // The wall clock is used three times: computed once unless it is a name
        const simple = /^[\w."]+$/.test(wall)
        const w = simple ? wall : 'tsq_w.w'
        const withOffset = '(from_tz(' + w + ', ' + preferredOffset + ') at time zone ' + zone + ')'
        const sql = 'case when cast(' + withOffset + ' as timestamp(9)) = ' + w + ' then ' + withOffset + ' else from_tz(' + w + ', ' + zone + ') end'
        return simple ? sql : '(select ' + sql + ' from (select ' + wall + ' as w from dual' + this._zonedComputedOnceFence() + ') tsq_w)'
    }
    /** The instant of the start of the day of a zoned date and time in its zone, or of the next day: its midnight, as 'compatible' takes it */
    private _oracleStartOfDay(zoned: string, zone: string, nextDay: boolean): string {
        return this._oracleInstantOfWall(this._zonedMidnightOf(this._zonedWallOf(zoned, zone), nextDay), zone, 'compatible', undefined)
    }
    override _plainDateTimeToZoned(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, _typeClass: DataTypeClass): string {
        const wall = this._zonedWallClockOfPlain(this._appendSql(valueSource, context, false))
        const zone = this._isComputedZonedOperand(value) ? 'tsq_z.z' : this._zonedTimeZoneSql(context, value)
        return this._zonedComputedOnce(
            context,
            this._oracleInstantOfWall(wall, zone, operationOptionOf('_plainDateTimeToZoned', value2), undefined),
            undefined,
            'w',
            value,
            'z',
        )
    }
    override _zonedOfWallClockIn(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, typeClass: DataTypeClass): string {
        const interpretation = operationOptionOf('_zonedOfWallClockIn', value2)
        if (interpretation.offset === 'use' || interpretation.offset === 'reject') {
            // The wall clock with the offset, without a disambiguation
            return super._zonedOfWallClockIn(context, valueSource, value, value2, typeClass)
        }
        const zoned = this._zonedOperandSql(context, value, 'x')
        const zone = this._zonedZoneOf(context, value, zoned)
        const wall = this._zonedWallClockOfPlain(this._appendSql(valueSource, context, false))
        let offset: string | undefined
        if (interpretation.offset === 'prefer') {
            offset =
                interpretation.offsetNanoseconds === undefined
                    ? 'to_char(' + zoned + ", 'TZH:TZM')"
                    : "'" + oracleOffsetText(interpretation.offsetNanoseconds) + "'"
        }
        return this._zonedComputedOnce(context, this._oracleInstantOfWall(wall, zone, interpretation.disambiguation, offset), value, 'x')
    }
    /**
     * A zoned date and time plus a duration (multiplied by sign), as Temporal adds it: its years, months, weeks and days
     * to its wall clock (the day kept in the month, or the query failing when the month hasn't it, with reject), taken
     * back to its zone; then its time to that instant
     */
    protected override _appendZonedWithDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, sign: 1 | -1, reject: boolean): string {
        const parts = this._zonedDurationParts(context, value, sign)
        if (!parts) {
            return this._appendSql(valueSource, context, this._typesTemporalConsts())
        }
        if (this._libraryFunctionsInstalled() && (parts.months !== undefined || parts.days !== undefined)) {
            // The function of the library adds the months and the days to the wall clock in its zone and takes it back
            // to the zone, writing the value once; the value itself without them; then the time to that instant
            const added =
                'tsq_zoned_plus_date(' +
                this._appendSql(valueSource, context, false) +
                ', ' +
                (parts.months ?? '0') +
                ', ' +
                (parts.days ?? '0') +
                ', ' +
                (reject ? '1' : '0') +
                ')'
            return this._zonedComputedOnce(context, parts.seconds === undefined ? added : '(' + added + ' + ' + parts.seconds + ')', undefined, 'x', value, 'd')
        }
        const zoned = this._zonedOperandSql(context, valueSource, 'x')
        const zone = this._zonedZoneOf(context, valueSource, zoned)
        let result = zoned
        if (parts.months !== undefined || parts.days !== undefined) {
            const added = this._zonedWallPlusDate(context, this._zonedWallOf(zoned, zone), parts.months, parts.days, reject)
            const rezoned = this._oracleInstantOfWall(added, zone, 'compatible', undefined)
            result = parts.hasDate === undefined ? rezoned : '(case when ' + parts.hasDate + ' then ' + rezoned + ' else ' + zoned + ' end)'
        }
        if (parts.seconds !== undefined) {
            result = '(' + result + ' + ' + parts.seconds + ')'
        }
        return this._zonedComputedOnce(context, result, valueSource, 'x', value, 'd')
    }
    /** The hours from the start of its day to the start of the next one, in its zone: Temporal's `hoursInDay` */
    override _zonedHoursInDay(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._libraryFunctionsInstalled()) {
            return 'tsq_zoned_hours_in_day(' + this._appendSql(valueSource, context, false) + ')'
        }
        const zoned = this._zonedOperandSql(context, valueSource, 'x')
        const zone = this._zonedZoneOf(context, valueSource, zoned)
        // The instants in UTC as DATEs: their difference is in days (a day is whole seconds long)
        const hours =
            '(cast(sys_extract_utc(' +
            this._oracleStartOfDay(zoned, zone, true) +
            ') as date) - cast(sys_extract_utc(' +
            this._oracleStartOfDay(zoned, zone, false) +
            ') as date)) * 24'
        return this._zonedComputedOnce(context, hours, valueSource, 'x')
    }
    /** Rounded to a day, as Temporal's `round('day')`: the start of its day or of the next one in its zone, the nearer one by the length of the day */
    override _zonedRoundToDay(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        const mode = expectPlainTemporalRoundingMode(value)
        if (this._libraryFunctionsInstalled()) {
            return 'tsq_zoned_round_day(' + this._appendSql(valueSource, context, false) + ", '" + mode + "')"
        }
        const zoned = this._zonedOperandSql(context, valueSource, 'x')
        const zone = this._zonedZoneOf(context, valueSource, zoned)
        const start = this._oracleStartOfDay(zoned, zone, false)
        let rounded: string
        switch (mode) {
            case 'trunc':
                rounded = start
                break
            case 'ceil':
                rounded = '(case when ' + zoned + ' = ' + start + ' then ' + start + ' else ' + this._oracleStartOfDay(zoned, zone, true) + ' end)'
                break
            default: {
                // halfTrunc, and halfEven, whose even multiple is the start of the day (no day from it), take the start at the half
                const end = this._oracleStartOfDay(zoned, zone, true)
                const comparison = mode === 'halfExpand' ? ' >= ' : ' > '
                rounded =
                    '(case when (' + zoned + ' - ' + start + ') * 2' + comparison + '(' + end + ' - ' + start + ') then ' + end + ' else ' + start + ' end)'
            }
        }
        return this._zonedComputedOnce(context, rounded, valueSource, 'x')
    }
    /**
     * The duration from one zoned date and time to another in days or larger units, as Temporal's `until` (or `since`),
     * with the function of the library tsq_zoned_until: the days of the calendar in their zone, which must be the same,
     * with the length each day has there (23 or 25 hours where the zone changes its offset), rounded as Temporal rounds
     */
    override _zonedUntil(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, _typeClass: DataTypeClass): string {
        return this._oracleZonedDifference(context, valueSource, value, value2, false)
    }
    override _zonedSince(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, _typeClass: DataTypeClass): string {
        return this._oracleZonedDifference(context, valueSource, value, value2, true)
    }
    private _oracleZonedDifference(context: SqlBuildContext, valueSource: SqlPart, other: SqlPart, options: unknown, since: boolean): string {
        const difference = plainTemporalDifferenceOf(options, 'timestamp', since, 'hour')
        if (!difference) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: options, typeName: 'duration' },
                'Invalid options of ' + (since ? 'since' : 'until') + ': ' + valueForMessage(options),
            )
        }
        const result = 'tsq_zoned_until(' + this._appendSql(valueSource, context, false) + ', ' + this._appendSql(other, context, false) + ', '
        return (
            result +
            "'" +
            difference.largestUnit +
            "', '" +
            difference.smallestUnit +
            "', " +
            difference.increment +
            ", '" +
            difference.mode +
            "', " +
            (difference.negated ? '-1' : '1') +
            ')'
        )
    }
    /**
     * A time zone where Oracle takes it, after `at time zone`, which accepts no bind: a text (a value, which Temporal
     * checked where it was given, or a const of text, which nobody checks and Oracle rejects if it doesn't know it) is
     * written as it is; a value source as it is
     */
    private _oracleTimeZoneSql(context: SqlBuildContext, value: unknown): string {
        const zone: unknown = value instanceof ConstNode ? value.value : value
        if (typeof zone === 'string') {
            return "'" + zone.replaceAll("'", "''") + "'"
        }
        if (value instanceof SqlPart) {
            return this._appendValue(value, context, registeredDataType('string'), false)
        }
        return this._invalidTimeZone(zone)
    }
    override _instantToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isDeclaredWithoutZone(valueSource)) {
            // It is the wall clock of the zone of the database
            return this._oracleDeclaredWallClock(context, valueSource)
        }
        // The wall clock of the session (the zone of the database), with all its digits: a value without zone, a DATE
        // too, is completed with it first (`at local` rejects a DATE, ORA-30084)
        return 'cast(cast(' + this._appendSql(valueSource, context, false) + ' as timestamp(9) with time zone) at local as timestamp(9))'
    }
    override _year(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(year from ' + (this._appendZonedUtcTimestamp(context, valueSource) ?? this._appendSql(valueSource, context, false)) + ')'
    }
    override _monthFromZero(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(month from ' + (this._appendZonedUtcTimestamp(context, valueSource) ?? this._appendSql(valueSource, context, false)) + ') - 1'
    }
    override _dayOfWeekFromSunday(context: SqlBuildContext, valueSource: SqlPart): string {
        // https://riptutorial.com/oracle/example/31649/getting-the-day-of-the-week
        const day = this._appendValueForTheDay(context, valueSource)
        return 'mod(trunc(' + day + ') - trunc(' + day + ", 'IW') + 1, 7)"
    }
    /**
     * The value whose day a date function reads: trunc and to_char of a value with zone give the day of the zone it
     * was stored with, so a localDateTime is taken to the UTC digits of its instant first. A date, a DATE read as a
     * timestamp and a Temporal value without zone have no zone
     */
    private _appendValueForTheDay(context: SqlBuildContext, valueSource: SqlPart): string {
        // A Temporal value without zone has no instant: its day is the one of its digits, as it is read
        if (valueSource instanceof ValueSourceNode && isPlainTemporalClass(classOf(valueSource.valueSource))) {
            return this._appendSql(valueSource, context, false)
        }
        return (
            this._appendZonedUtcTimestamp(context, valueSource) ??
            (valueSource instanceof ValueSourceNode && isLocalDateTimeValueSource(valueSource.valueSource) && !this._isDateReadAsTimestamp(valueSource)
                ? this._appendUtcTimestamp(context, valueSource)
                : this._appendSql(valueSource, context, false))
        )
    }
    override _month(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(month from ' + (this._appendZonedUtcTimestamp(context, valueSource) ?? this._appendSql(valueSource, context, false)) + ')'
    }
    override _daysInMonthOf(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(day from last_day(' + this._appendSql(valueSource, context, false) + '))'
    }
    override _monthCode(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'to_char(' + this._appendSql(valueSource, context, false) + ', \'"M"MM\')'
    }
    override _toPlainMonthDay(context: SqlBuildContext, valueSource: SqlPart): string {
        // Its month and day in the reference year: a text of numbers, read with a format of numbers (no setting of the
        // session takes part)
        return "to_date('" + this._yearOfStoredMonthDays() + "' || to_char(" + this._appendSql(valueSource, context, false) + ", 'MMDD'), 'YYYYMMDD')"
    }
    protected override _durationRoundOfMonthOperand(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'trunc(' + this._appendSql(valueSource, context, this._isConstOperand(valueSource)) + ", 'MM')"
    }
    override _toPlainYearMonth(context: SqlBuildContext, valueSource: SqlPart): string {
        // The first day of its month, and the days to the reference day
        const day = this._dayOfStoredYearMonths()
        return 'trunc(' + this._appendSql(valueSource, context, false) + ", 'MM')" + (day === 1 ? '' : ' + ' + (day - 1))
    }
    override _dayOfWeek(context: SqlBuildContext, valueSource: SqlPart): string {
        // The days since the Monday of its ISO week, 'IW': 1 Monday to 7 Sunday, whatever the territory of the session
        const day = this._appendValueForTheDay(context, valueSource)
        return 'trunc(' + day + ') - trunc(' + day + ", 'IW') + 1"
    }
    override _dayOfYear(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'to_number(to_char(' + this._appendValueForTheDay(context, valueSource) + ", 'DDD'))"
    }
    override _microsecond(context: SqlBuildContext, valueSource: SqlPart): string {
        // The microseconds of the second ('FF6'); Temporal's are the ones of the millisecond
        return 'mod(to_number(to_char(' + this._appendTimestampForTimeGetter(context, valueSource) + ", 'FF6')), 1000)"
    }
    override _toPlainDate(context: SqlBuildContext, valueSource: SqlPart): string {
        // trunc of a DATE or a TIMESTAMP is the DATE of its day
        return 'trunc(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _toPlainTime(context: SqlBuildContext, valueSource: SqlPart): string {
        // Oracle has no TIME type: a time of the day is a TIMESTAMP on dateOfStoredTimes, the time since the start of its day
        // added to it
        const value = this._appendSqlParenthesis(valueSource, context, false)
        return this._oracleDateOfStoredTimes() + ' + (' + value + ' - trunc(' + value + '))'
    }
    override _toPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cast(' + this._appendSql(valueSource, context, false) + ' as timestamp(9))'
    }
    /**
     * A date, a time or a date and time plus a duration (multiplied by sign), as Temporal adds it: the months keeping
     * the day in the month (add_months gives the last day of the month to the last day of another: Feb 29 plus a month
     * is Mar 31 for it, Mar 29 for Temporal, so the days it moves past the day of the value are taken back), then the
     * days and the time; a time goes round at midnight
     */
    protected override _appendWithDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass, sign: 1 | -1): string {
        const fields = this._temporalFieldsOfDurationOperation(typeClass)
        let months: string | undefined
        let days: string | undefined
        // The seconds with their fraction
        let seconds: string | undefined
        const negative = sign < 0 ? '-' : ''
        if (!(value instanceof ValueSourceNode)) {
            const constant = this._constantDurationParts(value, typeClass, fields, sign)
            if (isZeroDuration(constant)) {
                return this._appendSql(valueSource, context, false)
            }
            const int = registeredDataType('int')
            months = constant.months === 0 ? undefined : this._appendValue(constant.months, context, int, false)
            days = constant.days === 0 ? undefined : this._appendValue(constant.days, context, int, false)
            if (constant.seconds !== 0 || constant.nanoseconds !== 0) {
                seconds = this._appendValue(BigInt(constant.seconds), context, registeredDataType('bigint'), false)
                if (constant.nanoseconds !== 0) {
                    seconds += ' + ' + this._appendValue(constant.nanoseconds, context, int, false) + ' / 1000000000'
                }
            }
        } else {
            const duration = value
            if (durationFieldsOf(duration)) {
                const hasSeconds = this._durationHasPart(duration, 'S')
                if (fields !== 'time') {
                    months = this._durationHasPart(duration, 'M') ? this._signedDurationTextPart(context, duration, 'M', sign) : undefined
                }
                if (fields === 'date') {
                    days = this._signedDurationOfFieldsWholeDays(context, duration, sign)
                } else {
                    if (fields === 'timestamp') {
                        days = this._durationHasPart(duration, 'D') ? this._signedDurationTextPart(context, duration, 'D', sign) : undefined
                    }
                    const secondsPart = hasSeconds ? this._signedDurationTextPart(context, duration, 'S', sign) : undefined
                    const fraction = this._durationHasPart(duration, 'N')
                        ? this._signedDurationTextPart(context, duration, 'N', sign) + ' / 1000000000'
                        : undefined
                    seconds = secondsPart === undefined ? fraction : fraction === undefined ? secondsPart : '(' + secondsPart + ' + ' + fraction + ')'
                }
                if (months === undefined && days === undefined && seconds === undefined) {
                    return this._appendSql(valueSource, context, false)
                }
            } else if (this._isDurationKeptAsText(duration)) {
                if (fields !== 'time') {
                    months = this._signedDurationTextPart(context, duration, 'M', sign)
                    days = this._signedDurationTextPart(context, duration, 'D', sign)
                }
                if (fields === 'date') {
                    days = '(' + days + ' + ' + this._truncatedDivision(this._signedDurationTextPart(context, duration, 'S', sign), '86400') + ')'
                } else {
                    seconds =
                        '(' +
                        this._signedDurationTextPart(context, duration, 'S', sign) +
                        ' + ' +
                        this._signedDurationTextPart(context, duration, 'N', sign) +
                        ' / 1000000000)'
                }
            } else if (this._isYearToMonthDuration(duration)) {
                if (fields === 'time') {
                    return this._appendSql(valueSource, context, false)
                }
                const interval = this._appendSqlParenthesis(duration, context, false)
                months = negative + '(extract(year from ' + interval + ') * 12 + extract(month from ' + interval + '))'
            } else {
                const interval = this._appendSqlParenthesis(duration, context, false)
                if (fields === 'timestamp') {
                    // A TIMESTAMP plus an interval of days to seconds adds its days and its time
                    return this._appendSqlParenthesis(valueSource, context, false) + (sign < 0 ? ' - ' : ' + ') + interval
                }
                if (fields === 'date') {
                    // Its hours are less than a day: the time adds no whole day
                    days = negative + 'extract(day from ' + interval + ')'
                } else {
                    seconds =
                        negative +
                        '(extract(day from ' +
                        interval +
                        ') * 86400 + extract(hour from ' +
                        interval +
                        ') * 3600 + extract(minute from ' +
                        interval +
                        ') * 60 + extract(second from ' +
                        interval +
                        '))'
                }
            }
        }
        if (fields === 'time') {
            // The seconds of the day, with their fraction, plus the ones of the duration, modulo a day
            const secondsOfTheDay = this._nanosecondsSinceMidnight(context, valueSource) + ' / 1000000000'
            const ofTheDay = !(value instanceof ValueSourceNode)
                ? // Less than a day, either way
                  'mod(' + secondsOfTheDay + ' + ' + seconds + ' + 86400, 86400)'
                : 'mod(mod(' + secondsOfTheDay + ' + ' + seconds + ', 86400) + 86400, 86400)'
            return this._oracleDateOfStoredTimes() + ' + numtodsinterval(' + ofTheDay + ", 'second')"
        }
        let result: string
        if (fields === 'date') {
            result =
                months === undefined
                    ? this._appendSqlParenthesis(valueSource, context, false)
                    : this._appendKeepingTheDay(this._appendSql(valueSource, context, false), months)
            return days === undefined ? result : result + ' + ' + days
        }
        if (months === undefined) {
            result = this._appendSqlParenthesis(valueSource, context, false)
        } else {
            // The months added to its day, and its time of the day added back
            const value = this._appendSql(valueSource, context, false)
            result =
                'cast(' +
                this._appendKeepingTheDay('trunc(' + value + ')', months) +
                ' as timestamp(9)) + (cast(' +
                value +
                ' as timestamp(9)) - trunc(' +
                value +
                '))'
        }
        if (days !== undefined) {
            result += ' + numtodsinterval(' + days + ", 'day')"
        }
        if (seconds !== undefined) {
            result += ' + numtodsinterval(' + seconds + ", 'second')"
        }
        return result
    }
    protected override _truncatedDivision(dividend: string, divisor: string): string {
        // A division of numbers keeps the fraction
        return 'trunc(' + dividend + ' / ' + divisor + ')'
    }
    protected override _integerPart(sql: string): string {
        return sql
    }
    protected override _integerRemainder(dividend: string, divisor: string): string {
        return 'mod(' + dividend + ', ' + divisor + ')'
    }
    protected override _daysInMonth(context: SqlBuildContext, year: string, month: string): string {
        return 'extract(day from last_day(' + this._makeDate(context, year, month, '1') + '))'
    }
    protected override _datePlusMonths(context: SqlBuildContext, valueSource: SqlPart, months: string): string {
        return 'add_months(' + this._appendSql(valueSource, context, false) + ', ' + months + ')'
    }
    protected override _makeDate(_context: SqlBuildContext, year: string, month: string, day: string): string {
        // The months and days from January 1st of the year 1: no text, so no format of the session takes part
        return "(add_months(date '0001-01-01', (" + year + ' - 1) * 12 + ' + month + ' - 1) + ' + day + ' - 1)'
    }
    protected override _nanosecondOfSecond(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'to_number(to_char(' + this._appendTimestampForTimeGetter(context, valueSource) + ", 'FF9'))"
    }
    protected override _makeTime(_context: SqlBuildContext, hour: string, minute: string, second: string, nanoseconds: string): string {
        // Oracle has no TIME type: a time of the day is a TIMESTAMP on dateOfStoredTimes
        return this._oracleDateOfStoredTimes() + ' + numtodsinterval(' + oracleSecondsOfTheDay(hour, minute, second, nanoseconds) + ", 'second')"
    }
    protected override _makeTimestamp(
        context: SqlBuildContext,
        year: string,
        month: string,
        day: string,
        hour: string,
        minute: string,
        second: string,
        nanoseconds: string,
    ): string {
        return (
            'cast(' +
            this._makeDate(context, year, month, day) +
            ' as timestamp(9)) + numtodsinterval(' +
            oracleSecondsOfTheDay(hour, minute, second, nanoseconds) +
            ", 'second')"
        )
    }
    /**
     * Oracle's intervals keep days to seconds or years to months, not both: a difference is its ISO 8601 text, as where
     * there is no interval
     */
    protected override _isDurationKeptAsText(valueSource: SqlPart): boolean {
        // A duration of fields of the query is its text, as a difference: an interval keeps days to seconds or years to months
        return isDifference(valueSource) || durationFieldsOf(valueSource) !== undefined || super._isDurationKeptAsText(valueSource)
    }
    protected override _durationHasDaysSql(context: SqlBuildContext, duration: SqlPart): string {
        if (this._isDurationKeptAsText(duration)) {
            return super._durationHasDaysSql(context, duration)
        }
        // An interval of days to seconds has days and no months; one of years to months has years and months
        const interval = this._appendSqlParenthesis(duration, context, false)
        if (this._isYearToMonthDuration(duration)) {
            return 'extract(year from ' + interval + ') <> 0 or extract(month from ' + interval + ') <> 0'
        }
        return 'extract(day from ' + interval + ') <> 0'
    }
    protected override _durationHasUnitsBelowMonthsSql(context: SqlBuildContext, duration: SqlPart): string | undefined {
        if (this._isDurationKeptAsText(duration)) {
            return super._durationHasUnitsBelowMonthsSql(context, duration)
        }
        if (this._isYearToMonthDuration(duration)) {
            // An interval of years to months has nothing else
            return undefined
        }
        return this._appendSqlParenthesis(duration, context, false) + " <> interval '0' second"
    }
    protected override _bigintOfInteger(sql: string): string {
        // A number has every digit
        return sql
    }
    /**
     * A field of an interval of Oracle: one of days to seconds keeps days and a time with nanoseconds, one of years to
     * months years and months; the others are zero (null for a null interval)
     */
    protected override _intervalField(context: SqlBuildContext, valueSource: SqlPart, field: DurationFieldName): string {
        const interval = this._appendSqlParenthesis(valueSource, context, false)
        const yearToMonth = this._isYearToMonthDuration(valueSource)
        switch (yearToMonth ? (field === 'years' || field === 'months' ? field : 'zero') : field) {
            case 'years':
            case 'months':
            case 'days':
            case 'hours':
            case 'minutes':
                return 'extract(' + field.slice(0, -1) + ' from ' + interval + ')'
            case 'seconds':
                return 'trunc(extract(second from ' + interval + '))'
            case 'milliseconds':
                return 'mod(trunc(extract(second from ' + interval + ') * 1000), 1000)'
            case 'microseconds':
                return 'mod(trunc(extract(second from ' + interval + ') * 1000000), 1000)'
            case 'nanoseconds':
                return 'mod(trunc(extract(second from ' + interval + ') * 1000000000), 1000)'
            default:
                return 'case when ' + interval + ' is not null then 0 end'
        }
    }
    protected override _isDurationSumKeptAsText(): boolean {
        // As a difference, the text Temporal writes: an interval of days to seconds would write PT25H as 1 day 1 hour
        return true
    }
    protected override _plusDurationFunction(fields: 'date' | 'time' | 'timestamp' | 'instant', duration: SqlPart): string | undefined {
        // An interval of days to seconds added to a time or an instant, which take its parts or check them: read once by
        // the function
        if (this._isDurationKeptAsText(duration) || this._isYearToMonthDuration(duration)) {
            return undefined
        }
        return fields === 'time' ? 'tsq_time_plus_duration' : fields === 'instant' ? 'tsq_instant_plus_duration' : undefined
    }
    protected override _plusDurationExtraArguments(fields: 'date' | 'time' | 'timestamp' | 'instant'): string {
        // A time is kept on the date of the stored times
        return fields === 'time' ? ', ' + this._oracleDateOfStoredTimes() : ''
    }
    protected override _durationOperandForFunction(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isDurationKeptAsText(valueSource)) {
            return super._durationOperandForFunction(context, valueSource)
        }
        // An interval as its ISO 8601 text
        return (
            (this._isYearToMonthDuration(valueSource) ? 'tsq_ym_interval_text(' : 'tsq_ds_interval_text(') + this._appendSql(valueSource, context, false) + ')'
        )
    }
    protected override _durationIntervalAsText(context: SqlBuildContext, valueSource: SqlPart): string {
        // The text of the fields of the interval, each with the sign of the duration, by tsq_duration_text, which every
        // query of durations needs (tsq_ds_interval_text is one of the optional functions)
        const interval = this._appendSqlParenthesis(valueSource, context, false)
        if (this._isYearToMonthDuration(valueSource)) {
            return 'tsq_duration_text(extract(year from ' + interval + '), extract(month from ' + interval + "), 0, 0, 0, 0, 0, 'second')"
        }
        return (
            'tsq_duration_text(0, 0, 0, extract(day from ' +
            interval +
            '), extract(hour from ' +
            interval +
            '), extract(minute from ' +
            interval +
            '), extract(second from ' +
            interval +
            ") * 1000000000, 'second')"
        )
    }
    protected override _durationTextAsInterval(context: SqlBuildContext, valueSource: SqlPart, column: SqlPart): string {
        // The interval of its parts the column keeps; the query fails, as the value would be rejected, when it has others,
        // or, for a duration of fields of the query, when they have different signs, as Temporal throws
        const fields = durationFieldsOf(valueSource)
        let condition: string
        let interval: string
        if (this._isYearToMonthDuration(column)) {
            condition = this._durationPartsCondition(context, valueSource, 'D', 'S', 'N')
            interval = 'numtoyminterval(' + this._durationTextPart(context, valueSource, 'M') + ", 'month')"
        } else {
            condition = this._durationPartsCondition(context, valueSource, 'M', undefined, undefined)
            const days = this._durationHasPart(valueSource, 'D')
                ? 'numtodsinterval(' + this._durationTextPart(context, valueSource, 'D') + ", 'day')"
                : undefined
            const hasSeconds = this._durationHasPart(valueSource, 'S')
            const hasNanoseconds = this._durationHasPart(valueSource, 'N')
            const seconds =
                hasSeconds || hasNanoseconds
                    ? 'numtodsinterval(' +
                      (hasSeconds ? this._durationTextPart(context, valueSource, 'S') : '') +
                      (hasSeconds && hasNanoseconds ? ' + ' : '') +
                      (hasNanoseconds ? this._durationTextPart(context, valueSource, 'N') + ' / 1000000000' : '') +
                      ", 'second')"
                    : undefined
            interval = days === undefined ? (seconds ?? "numtodsinterval(0, 'second')") : seconds === undefined ? days : days + ' + ' + seconds
        }
        const sign = fields ? this._signOfDurationFieldsCondition(context, fields) : undefined
        if (sign !== undefined) {
            condition = condition === '' ? sign : '(' + condition + ') or (' + sign + ')'
        }
        return condition === '' ? interval : this._anyValueOrErrorWhen(context, interval, condition)
    }
    /** The condition that a duration has a part that isn't 0 of the ones given (the ones its fields give, for fields of the query) */
    private _durationPartsCondition(
        context: SqlBuildContext,
        valueSource: SqlPart,
        a: 'M' | 'D' | 'S' | 'N',
        b: 'M' | 'D' | 'S' | 'N' | undefined,
        c: 'M' | 'D' | 'S' | 'N' | undefined,
    ): string {
        let condition = ''
        if (this._durationHasPart(valueSource, a)) {
            condition += this._durationTextPart(context, valueSource, a) + ' <> 0'
        }
        if (b !== undefined && this._durationHasPart(valueSource, b)) {
            condition += (condition === '' ? '' : ' or ') + this._durationTextPart(context, valueSource, b) + ' <> 0'
        }
        if (c !== undefined && this._durationHasPart(valueSource, c)) {
            condition += (condition === '' ? '' : ' or ') + this._durationTextPart(context, valueSource, c) + ' <> 0'
        }
        return condition
    }
    protected override _durationPartsForSum(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isDurationKeptAsText(valueSource)) {
            return super._durationPartsForSum(context, valueSource)
        }
        const interval = this._appendSqlParenthesis(valueSource, context, false)
        if (this._isYearToMonthDuration(valueSource)) {
            return 'case when extract(year from ' + interval + ') <> 0 or extract(month from ' + interval + ') <> 0 then 1 else 10 end, 0, 0, 0'
        }
        const fraction = 'mod(abs(extract(second from ' + interval + ')) * 1000000000, 1000000000)'
        let result =
            'case when extract(day from ' +
            interval +
            ') <> 0 then 3 when extract(hour from ' +
            interval +
            ') <> 0 then 4 when extract(minute from ' +
            interval +
            ') <> 0 then 5'
        result +=
            ' when trunc(extract(second from ' +
            interval +
            ')) <> 0 then 6 when ' +
            fraction +
            ' >= 1000000 then 7 when ' +
            fraction +
            ' >= 1000 then 8 when ' +
            fraction +
            ' <> 0 then 9 else 10 end, '
        result +=
            'extract(day from ' +
            interval +
            '), extract(hour from ' +
            interval +
            ') * 3600 + extract(minute from ' +
            interval +
            ') * 60 + trunc(extract(second from ' +
            interval +
            ')), '
        return result + 'mod(extract(second from ' + interval + ') * 1000000000, 1000000000)'
    }
    protected override _durationPartsForTotal(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isDurationKeptAsText(valueSource)) {
            return super._durationPartsForTotal(context, valueSource)
        }
        const interval = this._appendSqlParenthesis(valueSource, context, false)
        if (this._isYearToMonthDuration(valueSource)) {
            return 'extract(year from ' + interval + ') * 12 + extract(month from ' + interval + '), 0, 0, 0, 0'
        }
        const result =
            '0, 0, extract(day from ' +
            interval +
            '), extract(hour from ' +
            interval +
            ') * 3600 + extract(minute from ' +
            interval +
            ') * 60 + trunc(extract(second from ' +
            interval +
            ')), '
        return result + 'mod(extract(second from ' + interval + ') * 1000000000, 1000000000)'
    }
    override _durationSign(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isDurationKeptAsText(valueSource)) {
            return super._durationSign(context, valueSource)
        }
        if (this._isYearToMonthDuration(valueSource)) {
            return (
                'sign(extract(year from ' +
                this._appendSqlParenthesis(valueSource, context, false) +
                ') * 12 + extract(month from ' +
                this._appendSqlParenthesis(valueSource, context, false) +
                '))'
            )
        }
        return (
            'sign(extract(day from ' +
            this._appendSqlParenthesis(valueSource, context, false) +
            ') * 86400 + extract(hour from ' +
            this._appendSqlParenthesis(valueSource, context, false) +
            ') * 3600 + extract(minute from ' +
            this._appendSqlParenthesis(valueSource, context, false) +
            ') * 60 + extract(second from ' +
            this._appendSqlParenthesis(valueSource, context, false) +
            '))'
        )
    }
    override _durationAbs(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isDurationKeptAsText(valueSource)) {
            return super._durationAbs(context, valueSource)
        }
        const interval = this._appendSqlParenthesis(valueSource, context, false)
        const zero = this._isYearToMonthDuration(valueSource) ? "numtoyminterval(0, 'month')" : "numtodsinterval(0, 'second')"
        return 'case when ' + interval + ' < ' + zero + ' then ' + interval + ' * -1 else ' + interval + ' end'
    }
    override _durationNegated(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isDurationKeptAsText(valueSource)) {
            return super._durationNegated(context, valueSource)
        }
        // Oracle has no minus of an interval: an interval times -1
        return '(' + this._appendSqlParenthesis(valueSource, context, false) + ' * -1)'
    }
    protected override _differenceTotal(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        if (this._libraryFunctionsInstalled() && d.fields === 'timestamp') {
            // The days of the dates and the nanoseconds of the times of the day, each value written once
            return 'tsq_nanoseconds_between(' + this._appendSql(d.one, context, false) + ', ' + this._appendSql(d.two, context, false) + ')'
        }
        return super._differenceTotal(context, d)
    }
    protected override _nanosecondsSinceMidnight(context: SqlBuildContext, valueSource: SqlPart): string {
        // The seconds since midnight followed by the nine digits of the fraction: the nanoseconds, a number of digits
        return 'to_number(to_char(' + this._appendTimestampForTimeGetter(context, valueSource) + ", 'SSSSSFF9'))"
    }
    protected override _withWholeTime(
        context: SqlBuildContext,
        valueSource: SqlPart,
        given: PlainTemporalConstantFields,
        _fields: 'time' | 'timestamp',
    ): string {
        return this._appendSqlParenthesis(valueSource, context, false) + ' + numtodsinterval(' + this._withSeconds(context, valueSource, given) + ", 'second')"
    }
    protected override _dateOfValue(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'trunc(' + this._appendSql(valueSource, context, false) + ')'
    }
    protected override _timeOfNanoseconds(_context: SqlBuildContext, nanoseconds: string): string {
        return this._oracleDateOfStoredTimes() + ' + numtodsinterval(mod(' + nanoseconds + ", 86400000000000) / 1000000000, 'second')"
    }
    protected override _dateTimeOfNanoseconds(_context: SqlBuildContext, date: string, nanoseconds: string): string {
        return 'cast(' + date + ' as timestamp(9)) + numtodsinterval((' + nanoseconds + ") / 1000000000, 'second')"
    }
    protected override _validDayOrError(_context: SqlBuildContext, year: string, month: string, day: string): string {
        // A text of numbers, read with a format of numbers: no setting of the session takes part
        return 'extract(day from to_date((' + year + ") || '-' || (" + month + ") || '-' || (" + day + "), 'YYYY-MM-DD'))"
    }
    protected override _shiftDays(_context: SqlBuildContext, value: string, days: string): string {
        return value + ' + numtodsinterval(' + days + ", 'day')"
    }
    protected override _hasDurationMonths(value: unknown, typeClass: DataTypeClass, fields: 'date' | 'time' | 'timestamp', sign: 1 | -1): boolean {
        // An interval of days to seconds has no months
        if (value instanceof ValueSourceNode && !this._isDurationKeptAsText(value) && !this._isYearToMonthDuration(value)) {
            return false
        }
        return super._hasDurationMonths(value, typeClass, fields, sign)
    }
    /** add_months of a DATE, its day kept in the month as Temporal keeps it: the days it moves past the day of the value taken back */
    private _appendKeepingTheDay(date: string, months: string): string {
        const added = 'add_months(' + date + ', ' + months + ')'
        return '(' + added + ' - greatest(0, extract(day from ' + added + ') - extract(day from ' + date + ')))'
    }
    /** Whether a duration value source is an interval of years to months (its SQL data type says it) */
    private _isYearToMonthDuration(valueSource: SqlPart): boolean {
        const from = durationComputedFrom(valueSource)
        if (from) {
            return this._isYearToMonthDuration(from)
        }
        const typeClass = classOfPart(valueSource)
        const sqlDataType = durationSqlDataTypeOf(typeClass === undefined ? undefined : sqlDataTypeOf(typeClass), typeClass)
        return sqlDataType?.family === 'interval' && sqlDataType.fields === 'year to month'
    }
    override _toPlainDateTimeAt(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        // The time of the day (a TIMESTAMP on dateOfStoredTimes, written once) as the interval since the start of its day
        return (
            'cast(' +
            this._appendSql(valueSource, context, false) +
            " as timestamp(9)) + to_dsinterval('0 ' || to_char(cast(" +
            this._appendPlainTimeOperand(context, value) +
            " as timestamp(9)), 'HH24:MI:SS.FF9'))"
        )
    }
    /**
     * The value as a TIMESTAMP with the UTC digits of its instant: the epoch without zone plus the interval from it. A
     * DATE or a TIMESTAMP has no zone and none takes part; a value with zone (an offset, a region, or a local time zone)
     * is compared with the epoch in the session zone, the zone of the database (see oracleSessionTimeZone), which gives its instant
     */
    private _appendUtcTimestamp(context: SqlBuildContext, valueSource: SqlPart): string {
        const declared = this._oracleDeclaredUtcWallClock(context, valueSource)
        if (declared !== undefined) {
            return declared
        }
        const sql = this._appendSql(valueSource, context, false)
        // An instant the query computed in UTC is that date and time (see oracleUtcOfInstantOfUtc)
        return oracleUtcOfInstantOfUtc(sql) ?? "timestamp '1970-01-01 00:00:00' + (" + sql + " - timestamp '1970-01-01 00:00:00')"
    }
    override _hour(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(hour from ' + this._appendTimestampForTimeGetter(context, valueSource) + ')'
    }
    override _minute(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'extract(minute from ' + this._appendTimestampForTimeGetter(context, valueSource) + ')'
    }
    override _second(context: SqlBuildContext, valueSource: SqlPart): string {
        const zoned = this._appendZonedUtcTimestamp(context, valueSource)
        if (zoned) {
            return 'trunc(extract(second from ' + zoned + '))'
        }
        if (this._isDateReadAsTimestamp(valueSource)) {
            // A DATE has no fraction of a second to truncate
            return 'extract(second from ' + this._appendTimestampForTimeGetter(context, valueSource) + ')'
        }
        return 'trunc(extract(second from ' + this._appendSql(valueSource, context, false) + '))'
    }
    override _millisecond(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'to_number(to_char(' + this._appendTimestampForTimeGetter(context, valueSource) + ", 'FF3'))"
    }
    /** The value for `extract` of the time or `to_char` of the fraction: a DATE column read as a timestamp is cast */
    private _appendTimestampForTimeGetter(context: SqlBuildContext, valueSource: SqlPart): string {
        const zoned = this._appendZonedUtcTimestamp(context, valueSource)
        if (zoned) {
            return zoned
        }
        if (this._isDateReadAsTimestamp(valueSource)) {
            return 'cast(' + this._appendSql(valueSource, context, false) + ' as timestamp)'
        }
        return this._appendSql(valueSource, context, false)
    }
    override _buildCallProcedure(context: SqlBuildContext, procedureName: string, procedureParams: readonly AnyValueSource[]): string {
        let result = 'begin ' + this._escape(procedureName, false, true) + '('
        for (let i = 0, length = procedureParams.length; i < length; i++) {
            result += (i > 0 ? ', ' : '') + this._appendSql(nodeOf(procedureParams[i]!), context, false)
        }

        return result + '); end;'
    }
    override _buildCallFunction(context: SqlBuildContext, functionCall: AnyValueSource): string {
        return super._buildCallFunction(context, functionCall) + ' from dual'
    }
    override _stringConcat(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return 'listagg(' + this._appendSql(value, context, false) + ", ',') within group (order by " + this._appendSql(value, context, false) + ')'
        } else if (separator === '') {
            return 'listagg(' + this._appendSql(value, context, false) + ') within group (order by ' + this._appendSql(value, context, false) + ')'
        } else {
            return (
                'listagg(' +
                this._appendSql(value, context, false) +
                ', ' +
                this._appendValue(separator, context, registeredDataType('string'), false) +
                ') within group (order by ' +
                this._appendSql(value, context, false) +
                ')'
            )
        }
    }
    override _stringConcatDistinct(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return (
                'listagg(distinct ' + this._appendSql(value, context, false) + ", ',') within group (order by " + this._appendSql(value, context, false) + ')'
            )
        } else if (separator === '') {
            return 'listagg(distinct ' + this._appendSql(value, context, false) + ') within group (order by ' + this._appendSql(value, context, false) + ')'
        } else {
            return (
                'listagg(distinct ' +
                this._appendSql(value, context, false) +
                ', ' +
                this._appendValue(separator, context, registeredDataType('string'), false) +
                ') within group (order by ' +
                this._appendSql(value, context, false) +
                ')'
            )
        }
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
    protected override _jsonObjectKeyValueSeparator(): string {
        return ' value '
    }
    protected override _appendAggregateArrayValue(value: AnyValueSource, _distinct: boolean, context: SqlBuildContext): string {
        if (isUuidValueSource(asNodeValueSource(value)) && this._uuidUsesRawFunctions()) {
            return this._rawToUuidFunction() + '(' + this._appendSql(nodeOf(value), context, false) + ')'
        }
        return this._appendSql(nodeOf(value), context, false)
    }
    protected override _aggregateArrayWrappedValue(value: AnyValueSource, sql: string): string {
        if (isUuidValueSource(asNodeValueSource(value)) && this._uuidUsesRawFunctions()) {
            return this._rawToUuidFunction() + '(' + sql + ')'
        }
        return sql
    }
}

/**
 * The instant of a localDateTime, a localTime or an instant of a database outside UTC, as a timestamp with time zone the database
 * completes with the zone of its session (the zone of the database): `cast(<sql> as timestamp with time zone)`; a
 * localTime on the day of the dateToConvertTimesBetweenZones, replacing the day it is stored with (Oracle has no type of a
 * time alone): `cast(timestamp '1972-01-01 00:00:00' + (<sql> - trunc(<sql>)) as timestamp with time zone)`, or the
 * current date of the session for `'today'`. A wall clock the zone skips gives ORA-01878. Undefined for any other type.
 */
export function oracleZonedValueSql(sql: string, typeClass: DataTypeClass, dateToConvertTimesBetweenZones: string | undefined): string | undefined {
    if (isPlainTemporalClass(typeClass)) {
        // A Temporal value without zone is a wall clock: nothing completes it
        return undefined
    }
    const fields = temporalFieldsOf(typeClass)
    if (fields === 'timestamp') {
        return 'cast(' + sql + ' as timestamp with time zone)'
    }
    if (fields === 'time') {
        const day =
            dateToConvertTimesBetweenZones === 'today'
                ? 'cast(trunc(localtimestamp) as timestamp)'
                : "timestamp '" + (dateToConvertTimesBetweenZones ?? '1972-01-01') + " 00:00:00'"
        return 'cast(' + day + ' + (' + sql + ' - trunc(' + sql + ')) as timestamp with time zone)'
    }
    return undefined
}

/** The seconds since midnight of a time of its parts, with their fraction */
function oracleSecondsOfTheDay(hour: string, minute: string, second: string, nanoseconds: string): string {
    return hour + ' * 3600 + ' + minute + ' * 60 + ' + second + (nanoseconds === '0' ? '' : ' + ' + nanoseconds + ' / 1000000000')
}

/** Whether a value source is a difference of two dates or times (until, since), which Oracle writes as text */
function isDifference(valueSource: SqlPart): boolean {
    if (!(valueSource instanceof ValueSourceNode)) {
        return false
    }
    const operation = valueSource.operationName()
    return operation === '_until' || operation === '_since' || operation === '_zonedUntil' || operation === '_zonedSince'
}

/** An offset of nanoseconds as Oracle writes it: its sign, its hours and its minutes (`+05:30`) */
function oracleOffsetText(nanoseconds: bigint): string {
    const minutes = (nanoseconds < 0n ? -nanoseconds : nanoseconds) / 60000000000n
    return (nanoseconds < 0n ? '-' : '+') + String(minutes / 60n).padStart(2, '0') + ':' + String(minutes % 60n).padStart(2, '0')
}
