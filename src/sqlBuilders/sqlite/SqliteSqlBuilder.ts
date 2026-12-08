import { durationFieldsOf } from '../../nodes/durationOfFields.js'
import type { PlainTemporalConstantFields } from '../../typeSystem/temporalOptions/plainTemporalFields.js'
import type { SelectColumnSql, SqlBuildContext } from '../SqlBuildContext.js'
import type { SelectData, InsertData, UpdateData, FlatQueryColumns, QueryColumns, OrderByEntry, PlainSelectData, CompoundSelectData } from '../SqlBuilder.js'
import { flattenQueryColumns, getQueryColumn, isUsableValue } from '../../tables/queryColumns.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import { AbstractSqlBuilder } from '../AbstractSqlBuilder.js'
import { endOfQuotedNamePart } from '../AbstractSqlBuilderCore.js'
import { ZonedTextInstantOperand, zonedTextInstantValue, type PlainTemporalDifferenceSql } from '../temporalSql.js'
import type { DBColumn } from '../../tables/Column.js'
import type { SqliteDateTimeFormat, SqliteDateTimeFormatType, SqliteDecimalStrategy } from '../../connections/sqlite/SqliteConfiguration.js'
import type { AnyTableOrView } from '../../tables/TableOrViewLike.js'
import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import { asNodeValueSource, ValueSourceNode, nodeOf } from '../../nodes/ValueSourceNode.js'
import { isValueSource } from '../../nodes/valueSourceRoot.js'
import {
    isExactDecimalSql,
    sqlFamilyOf,
    valueSourceTypeNameOf,
    isLocalDateTimeValueSource,
    isLocalDateValueSource,
    isLocalTimeValueSource,
    isUuidValueSource,
} from '../../typeSystem/sqlFamilyQuestions.js'
import { isSqliteReservedWord } from './sqliteReservedWords.js'
import type { AnyValueSource } from '../../typeSystem/valueSource.js'
import { classOf } from '../../nodes/adaptedTypeClass.js'
import { isPlainTemporalClass } from '../../queryRunners/plainTemporalValues.js'
import { sqliteOperationsThatNeedParenthesis } from './sqliteOperationsThatNeedParenthesis.js'
import { registeredDataType } from '../../typeSystem/dataTypeRegistry.js'
import { isZeroDuration } from '../../values/temporal/durationValues.js'
import { arithmeticOperandClassOf } from '../../typeSystem/dataTypeClasses.js'
import { TableOrViewRawFragmentNode } from '../../nodes/tableOrViewRawFragment.js'
import { FragmentNode } from '../../nodes/fragments.js'
import { InlineSelectNode } from '../../nodes/inlineSelect.js'
import { ConstNode } from '../../nodes/constants.js'
import { ColumnNode } from '../../nodes/column.js'
import { SqlPart } from '../../nodes/queryPart.js'
import type { database } from '../../vocabulary/marks.js'
import type { ConnectionConfiguration } from '../../queryRunners/QueryRunner.js'
import { valueForMessage } from '../../errors/valueForMessage.js'

/**
 * The canonical text of a decimal: no zeros before the integer part ('0' when it is zero), none at the end of the
 * fraction, and no minus sign for a zero (`007.50` is `7.5`, `-0.00` is `0`, `.5` is `0.5`). A text that isn't a plain
 * decimal is left as it is.
 */
function canonicalDecimalText(text: string): string {
    const match = /^(-?)0*(\d*)(?:\.(\d*?)0*)?$/.exec(text)
    if (!match) {
        return text
    }
    const integer = match[2] || '0'
    const fraction = match[3] || ''
    if (integer === '0' && fraction === '') {
        return '0'
    }
    return match[1] + integer + (fraction ? '.' + fraction : '')
}

// A run of the characters of a name without quotes, with the dots between the parts of a name: a part that starts with
// `$` (as `@`, `#` or `:`) is a parameter
const unquotedNameRun = /(?:[\p{L}\p{M}\p{N}_][\p{L}\p{M}\p{N}_$]*|\.)+/uy
const collationName = /^[\p{L}\p{N}_][\p{L}\p{N}_$]*$/u

/** What the connection of SQLite gives its SQL builder */
interface SqliteConnectionConfiguration extends ConnectionConfiguration {
    getDateTimeFormat(type: SqliteDateTimeFormatType): SqliteDateTimeFormat
    readonly uuidStrategy?: 'string' | 'string as sent' | 'uuid-extension'
    readonly decimalStrategy?: SqliteDecimalStrategy
}

export class SqliteSqlBuilder extends AbstractSqlBuilder<SqliteConnectionConfiguration> {
    declare [database]: 'sqlite'
    protected override _operationsThatNeedParenthesis() {
        return sqliteOperationsThatNeedParenthesis
    }
    private _getDateTimeFormat(type: SqliteDateTimeFormatType): SqliteDateTimeFormat {
        return this.connectionConfiguration.getDateTimeFormat(type)
    }
    protected _getUuidStrategy(): 'string' | 'uuid-extension' {
        // 'string as sent' stores a uuid as 'string' does; only the connection reads it otherwise
        const strategy = this.connectionConfiguration.uuidStrategy
        return strategy === 'string as sent' ? 'string' : strategy || 'uuid-extension'
    }
    private _getDecimalStrategy(): SqliteDecimalStrategy {
        return this.connectionConfiguration.decimalStrategy || 'decimal-extension and tsq-functions with canonical text'
    }
    private _getDecimalBaseStrategy(): 'text' | 'decimal-functions' | 'decimal-extension and tsq-functions' {
        switch (this._getDecimalStrategy()) {
            case 'text':
            case 'canonical text':
                return 'text'
            case 'decimal-functions':
            case 'decimal-functions with canonical text':
                return 'decimal-functions'
            case 'decimal-extension and tsq-functions':
            case 'decimal-extension and tsq-functions with canonical text':
                return 'decimal-extension and tsq-functions'
        }
    }
    /**
     * A canonical text variant: the library writes every exact decimal in its canonical text (see canonicalDecimalText)
     * and takes the values stored as written so, which compare and group as their text
     */
    private _isCanonicalDecimalText(): boolean {
        const strategy = this._getDecimalStrategy()
        return strategy === 'canonical text' || strategy.endsWith(' with canonical text')
    }
    /** The decimal extension's functions compute and compare (every strategy but 'text' and 'canonical text') */
    private _usesDecimalExtensionFunctions(): boolean {
        return this._getDecimalBaseStrategy() !== 'text'
    }
    /** The functions of the library order, group, and give min and max ('decimal-functions' and its canonical variant) */
    private _usesDecimalKeyFunctions(): boolean {
        return this._getDecimalBaseStrategy() === 'decimal-functions'
    }
    /**
     * With 'decimal-functions' and its canonical variant, an exact decimal is compared by its key (tsq_decimal_key),
     * whose text order is the order of the numbers and which is the same for 1.5 and 1.50, so an index on
     * tsq_decimal_key(column) serves every comparison
     */
    private _decimalKeySql(sql: string): string {
        return 'tsq_decimal_key(' + sql + ')'
    }
    private _decimalOrderComparison(
        operator: '<' | '>' | '<=' | '>=',
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        typeClass: DataTypeClass,
    ): string {
        if (this._usesDecimalKeyFunctions()) {
            return (
                this._decimalKeySql(this._appendSql(valueSource, context, false)) +
                ' ' +
                operator +
                ' ' +
                this._decimalKeySql(this._appendValue(value, context, typeClass, false))
            )
        }
        return this._decimalCompare(context, valueSource, value, typeClass) + ' ' + operator + ' 0'
    }
    /**
     * With the decimal strategies 'text' and 'canonical text', SQLite computes with a text in floating point, so no
     * arithmetic of an exact decimal is exact: the query is rejected instead of writing a result that has lost digits
     */
    private _rejectDecimalArithmeticAsText(operation: string): never {
        throw new TsSqlProcessingError(
            { reason: 'UNSUPPORTED_QUERY' },
            'The ' +
                operation +
                " of a decimal is not exact with the decimal strategy '" +
                this._getDecimalStrategy() +
                "' of SQLite: use a decimal strategy with functions, like 'decimal-extension and tsq-functions with canonical text'",
        )
    }
    /**
     * An exact decimal whose text is canonical in a canonical text variant: a column (stored so), a constant or a value
     * (sent so), or the value of a query (whose select list gives it so). Any other expression (a computation, a
     * fragment) may give another text of the same number
     */
    private _isCanonicalDecimalSource(value: unknown): boolean {
        return !(value instanceof ValueSourceNode) || value instanceof ColumnNode || value instanceof ConstNode || value instanceof InlineSelectNode
    }
    /**
     * In a canonical text variant, the SQL of an exact decimal turned into its canonical text when it may not be, the
     * expression computed once, in a subquery; otherwise the SQL as it is. The result of a function of the decimal
     * extension or of the library has no zeros before its integer part, so only the zeros at the end of its fraction and
     * the sign of a zero go; a fragment can be any text, which gets its normal form. Only a text is turned: anything
     * else (a floating point number) reaches the reading of the value as it is, which rejects it
     */
    private _canonicalDecimalSql(value: unknown, sql: string): string {
        if (!this._isCanonicalDecimalText() || this._isCanonicalDecimalSource(value)) {
            return sql
        }
        if (value instanceof FragmentNode || value instanceof TableOrViewRawFragmentNode) {
            return (
                "(select case when typeof(tsq_v) = 'text' and tsq_v not glob '*[^0-9.-]*' then " +
                this._decimalNormalForm('tsq_v') +
                ' else tsq_v end from (select ' +
                sql +
                ' as tsq_v))'
            )
        }
        return (
            "(select case when typeof(tsq_v) <> 'text' then tsq_v when instr(tsq_v, '.') = 0 then (case when tsq_v = '-0' then '0' else tsq_v end) when rtrim(rtrim(tsq_v, '0'), '.') in ('-0', '-', '') then '0' else rtrim(rtrim(tsq_v, '0'), '.') end from (select " +
            sql +
            ' as tsq_v))'
        )
    }
    /**
     * A text of an exact decimal that is the same for the values equal as numbers: in a canonical text variant, the
     * canonical text (the SQL as it is for a column, a constant or a value); otherwise, the normal form
     */
    private _decimalComparableText(value: unknown, sql: string): string {
        if (this._isCanonicalDecimalText()) {
            return this._canonicalDecimalSql(value, sql)
        }
        return this._decimalNormalForm(sql)
    }
    /** An operand of the SQL builder (a part) of an exact decimal */
    private _isCustomDecimal(value: unknown): boolean {
        return value instanceof ValueSourceNode && isExactDecimalSql(classOf(value.valueSource))
    }
    /** A column of a projection, a table or an order by (a value source the user holds) of an exact decimal */
    private _isCustomDecimalValueSource(value: unknown): boolean {
        return isValueSource(value) && isExactDecimalSql(classOf(asNodeValueSource(value)))
    }
    private _canBeNull(value: unknown): boolean {
        if (value instanceof ValueSourceNode) {
            return value.optionalType !== 'required'
        }
        return value === null || value === undefined
    }
    /**
     * The parts of the text of an exact decimal, written in SQL over the SQL of the value (repeated, so a value
     * written once per use): the integer part without its leading zeros, the fraction without its trailing zeros,
     * the significant digits (empty for a zero), where the point goes from the first significant digit, and whether
     * it has a minus sign. They compare and group the values as the numbers they are without a function of the
     * application: `1.5` and `001.50` have the same parts.
     */
    private _decimalParts(sql: string): { integer: string; fraction: string; digits: string; exponent: string; negative: string } {
        const absolute = 'ltrim(' + sql + ", '-')"
        const point = 'instr(' + absolute + " || '.', '.')"
        const integer = 'ltrim(substr(' + absolute + ', 1, ' + point + " - 1), '0')"
        const fraction = 'rtrim(substr(' + absolute + ', ' + point + " + 1), '0')"
        const digits = 'rtrim(ltrim(' + integer + ' || ' + fraction + ", '0'), '0')"
        const exponent =
            '(case when ' + integer + " <> '' then length(" + integer + ') else length(ltrim(' + fraction + ", '0')) - length(" + fraction + ') end)'
        const negative = 'substr(' + sql + ", 1, 1) = '-'"
        return { integer, fraction, digits, exponent, negative }
    }
    /**
     * The parts of a canonical text of an exact decimal (see canonicalDecimalText), shorter to compute: its significant
     * digits (with the zeros at the end of the integer part, which compare the same), where the point goes, and whether
     * it has a minus sign; a zero is '0'
     */
    private _decimalCanonicalParts(sql: string): { digits: string; exponent: string; negative: string; zero: string } {
        const absolute = 'ltrim(' + sql + ", '-')"
        const digits = 'ltrim(replace(' + absolute + ", '.', ''), '0')"
        const exponent =
            '(case when substr(' +
            absolute +
            ", 1, 2) = '0.' then length(ltrim(substr(" +
            absolute +
            ", 3), '0')) - length(substr(" +
            absolute +
            ', 3)) else instr(' +
            absolute +
            " || '.', '.') - 1 end)"
        const negative = 'substr(' + sql + ", 1, 1) = '-'"
        const zero = sql + " = '0'"
        return { digits, exponent, negative, zero }
    }
    /** The text of the number of an exact decimal, the same for the values equal as numbers: `001.50` is `1.5`, `-0.00` is `0` */
    private _decimalNormalForm(sql: string): string {
        const parts = this._decimalParts(sql)
        return (
            '(case when ' +
            sql +
            ' is null then null when ' +
            parts.digits +
            " = '' then '0' else (case when " +
            parts.negative +
            " then '-' else '' end) || (case when " +
            parts.integer +
            " = '' then '0' else " +
            parts.integer +
            ' end) || (case when ' +
            parts.fraction +
            " <> '' then '.' || " +
            parts.fraction +
            " else '' end) end)"
        )
    }
    private _decimalSign(sql: string): string {
        const parts = this._decimalParts(sql)
        return '(case when ' + sql + ' is null then null when ' + parts.digits + " = '' then 0 when " + parts.negative + ' then -1 else 1 end)'
    }
    /**
     * -1, 0 or 1 as the number of the first exact decimal is less, equal or greater than the second one; null when one
     * is null. With the decimal extension's functions, decimal_cmp; with the decimal strategy 'text', in SQL, by the
     * sign, the place of the point and the significant digits, in reverse for the negative numbers
     */
    private _decimalCmpSql(first: string, second: string): string {
        if (this._usesDecimalExtensionFunctions()) {
            return 'decimal_cmp(' + first + ', ' + second + ')'
        }
        const a = this._decimalParts(first)
        const b = this._decimalParts(second)
        const signA = this._decimalSign(first)
        const signB = this._decimalSign(second)
        return (
            '(case when ' +
            signA +
            ' <> ' +
            signB +
            ' then (case when ' +
            signA +
            ' < ' +
            signB +
            ' then -1 else 1 end) when ' +
            signA +
            ' = 0 then 0 else ' +
            signA +
            ' * (case when ' +
            a.exponent +
            ' <> ' +
            b.exponent +
            ' then (case when ' +
            a.exponent +
            ' < ' +
            b.exponent +
            ' then -1 else 1 end) when ' +
            a.digits +
            ' < ' +
            b.digits +
            ' then -1 when ' +
            a.digits +
            ' > ' +
            b.digits +
            ' then 1 else 0 end) end)'
        )
    }
    /**
     * The terms that order an exact decimal as the numbers, in SQL: by the sign, then the place of the point and the
     * significant digits, ascending for the positive numbers and descending for the negative ones; a descending order
     * turns every term around. The nulls go where the ordering says, by the first term.
     */
    private _decimalOrderByTerms(sql: string, descending: boolean, nulls: '' | ' nulls first' | ' nulls last', canonical: boolean): string {
        const canonicalParts = canonical ? this._decimalCanonicalParts(sql) : undefined
        const parts = canonicalParts ?? this._decimalParts(sql)
        const direction = descending ? ' desc' : ' asc'
        const opposite = descending ? ' asc' : ' desc'
        let nullsTerm = ''
        if (nulls && this.connectionConfiguration.compatibilityVersion < 3_030_000) {
            // Without nulls first / nulls last, a term puts them where they go
            nullsTerm = sql + (nulls === ' nulls last' ? ' is null, ' : ' is not null, ')
            nulls = ''
        }
        // A zero has no digits nor place of the point, whatever its sign: the equal numbers are equal in every term
        const sign = canonicalParts
            ? '(case when ' + sql + ' is null then null when ' + canonicalParts.zero + ' then 0 when ' + canonicalParts.negative + ' then -1 else 1 end)'
            : this._decimalSign(sql)
        return (
            nullsTerm +
            sign +
            direction +
            nulls +
            ', (case when ' +
            sign +
            ' = 1 then ' +
            parts.exponent +
            ' end)' +
            direction +
            ', (case when ' +
            sign +
            ' = -1 then ' +
            parts.exponent +
            ' end)' +
            opposite +
            ', (case when ' +
            sign +
            ' = 1 then ' +
            parts.digits +
            ' end)' +
            direction +
            ', (case when ' +
            sign +
            ' = -1 then ' +
            parts.digits +
            ' end)' +
            opposite
        )
    }
    /**
     * The smallest or the largest exact decimal of the group, with its text, in SQL: each value gets a key made of the
     * place of its point and its significant digits followed by the value itself; the smallest number is the negative
     * one of the largest magnitude, or else the non negative one of the smallest key (a zero before any positive
     * number), and the other way round for the largest. The value is what follows the digits and the space of the key.
     */
    private _decimalMinOrMax(kind: 'min' | 'max', sql: string, canonical: boolean): string {
        const parts = canonical ? this._decimalCanonicalParts(sql) : this._decimalParts(sql)
        const negativeNotZero = parts.negative + ' and ' + parts.digits + " <> ''"
        const magnitude = "printf('%010d', " + parts.exponent + ' + 500000000) || ' + parts.digits + " || ' ' || " + sql
        const notNegative = '(case when ' + parts.digits + " = '' then '1 ' || " + sql + " else '2' || " + magnitude + ' end)'
        const value = (key: string) => 'ltrim(ltrim(' + key + ", '0123456789'), ' ')"
        const ofNegatives = (kind === 'min' ? 'max' : 'min') + '(case when ' + negativeNotZero + ' then ' + magnitude + ' end)'
        const ofNotNegatives = kind + '(case when not (' + negativeNotZero + ') then ' + notNegative + ' end)'
        if (kind === 'min') {
            return 'coalesce(' + value(ofNegatives) + ', ' + value(ofNotNegatives) + ')'
        }
        return 'coalesce(' + value(ofNotNegatives) + ', ' + value(ofNegatives) + ')'
    }
    /**
     * A function of the decimal extension over two operands. `decimal_add` and `decimal_sub` of the extension fail with
     * "out of memory" when an operand is null, instead of returning null: an operand that can be null is checked first
     */
    private _decimalFunction(functionName: string, context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        let nullCheck = ''
        if (this._canBeNull(valueSource)) {
            nullCheck = this._appendSql(valueSource, context, false) + ' is null'
        }
        if (this._canBeNull(value) && value instanceof SqlPart) {
            const valueCheck = this._appendValue(value, context, typeClass, false) + ' is null'
            if (valueCheck !== nullCheck) {
                nullCheck += (nullCheck ? ' or ' : '') + valueCheck
            }
        }
        const call = functionName + '(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value, context, typeClass, false) + ')'
        if (nullCheck) {
            return 'case when ' + nullCheck + ' then null else ' + call + ' end'
        }
        return call
    }
    /**
     * The smaller or the larger of two exact decimal values, compared as numbers; null when one is null, as min and
     * max of two values in SQLite
     */
    private _decimalChoice(comparison: '<=' | '>=', context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const first = this._appendSql(valueSource, context, false)
        const second = this._appendValue(value, context, typeClass, false)
        let nullCheck = ''
        if (this._canBeNull(valueSource)) {
            nullCheck = first + ' is null'
        }
        if (this._canBeNull(value) && value instanceof SqlPart && second !== first) {
            nullCheck += (nullCheck ? ' or ' : '') + second + ' is null'
        }
        return (
            'case ' +
            (nullCheck ? 'when ' + nullCheck + ' then null ' : '') +
            'when ' +
            this._decimalCmpSql(first, second) +
            ' ' +
            comparison +
            ' 0 then ' +
            first +
            ' else ' +
            second +
            ' end'
        )
    }
    private _decimalCompare(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return this._decimalCmpSql(this._appendSql(valueSource, context, false), this._appendValue(value, context, typeClass, false))
    }
    /**
     * Whether two exact decimal values are the same number: with the decimal extension's functions, by decimal_cmp;
     * with the decimal strategy 'text', by their normal forms (`1.5` and `1.50` are the same)
     */
    private _decimalEquality(operator: '=' | '<>', context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._usesDecimalKeyFunctions() && !this._isCanonicalDecimalText()) {
            return (
                this._decimalKeySql(this._appendSql(valueSource, context, false)) +
                ' ' +
                operator +
                ' ' +
                this._decimalKeySql(this._appendValue(value, context, typeClass, false))
            )
        }
        if (this._usesDecimalExtensionFunctions() && !this._isCanonicalDecimalText()) {
            return this._decimalCompare(context, valueSource, value, typeClass) + ' ' + operator + ' 0'
        }
        return (
            this._decimalComparableText(valueSource, this._appendSql(valueSource, context, false)) +
            ' ' +
            operator +
            ' ' +
            this._decimalComparableText(value, this._appendValue(value, context, typeClass, false))
        )
    }
    override _equals(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass)) {
            return this._decimalEquality('=', context, valueSource, value, typeClass)
        }
        return super._equals(context, valueSource, value, typeClass)
    }
    override _notEquals(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass)) {
            return this._decimalEquality('<>', context, valueSource, value, typeClass)
        }
        return super._notEquals(context, valueSource, value, typeClass)
    }
    override _lessThan(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass)) {
            return this._decimalOrderComparison('<', context, valueSource, value, typeClass)
        }
        return super._lessThan(context, valueSource, value, typeClass)
    }
    override _greaterThan(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass)) {
            return this._decimalOrderComparison('>', context, valueSource, value, typeClass)
        }
        return super._greaterThan(context, valueSource, value, typeClass)
    }
    override _lessOrEqual(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass)) {
            return this._decimalOrderComparison('<=', context, valueSource, value, typeClass)
        }
        return super._lessOrEqual(context, valueSource, value, typeClass)
    }
    override _greaterOrEqual(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass)) {
            return this._decimalOrderComparison('>=', context, valueSource, value, typeClass)
        }
        return super._greaterOrEqual(context, valueSource, value, typeClass)
    }
    /**
     * An exact decimal in a list or in the values of a query, compared as numbers. A list: with the decimal extension's
     * functions, one decimal_cmp per value; otherwise, by the normal forms. A query: its values in their normal form,
     * through a with that names its only column whatever its name is
     */
    private _decimalIn(not: boolean, context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string | undefined {
        if (Array.isArray(value)) {
            if (value.length <= 0) {
                return undefined
            }
            const first = this._appendSql(valueSource, context, false)
            if (this._usesDecimalKeyFunctions() && !this._isCanonicalDecimalText()) {
                let result = this._decimalKeySql(first) + (not ? ' not in (' : ' in (')
                for (let i = 0, length = value.length; i < length; i++) {
                    if (i > 0) {
                        result += ', '
                    }
                    result += this._decimalKeySql(this._appendValue(value[i], context, typeClass, false))
                }
                return result + ')'
            }
            if (this._usesDecimalExtensionFunctions() && !this._isCanonicalDecimalText()) {
                let result = '('
                for (let i = 0, length = value.length; i < length; i++) {
                    if (i > 0) {
                        result += not ? ' and ' : ' or '
                    }
                    result += this._decimalCmpSql(first, this._appendValue(value[i], context, typeClass, false)) + (not ? ' <> 0' : ' = 0')
                }
                return result + ')'
            }
            let result = this._decimalComparableText(valueSource, first) + (not ? ' not in (' : ' in (')
            for (let i = 0, length = value.length; i < length; i++) {
                if (i > 0) {
                    result += ', '
                }
                const item: unknown = value[i]
                result += this._decimalComparableText(item, this._appendValue(item, context, typeClass, false))
            }
            return result + ')'
        }
        if (value instanceof SqlPart) {
            if (this._isCanonicalDecimalText()) {
                // The select list of the query gives the canonical texts
                return (
                    this._decimalComparableText(valueSource, this._appendSql(valueSource, context, false)) +
                    (not ? ' not in ' : ' in ') +
                    '(' +
                    this._appendSql(value, context, false) +
                    ')'
                )
            }
            const alias = 'q_' + context.generateUnique() + '_'
            if (this._usesDecimalKeyFunctions()) {
                return (
                    this._decimalKeySql(this._appendSql(valueSource, context, false)) +
                    (not ? ' not in ' : ' in ') +
                    '(with ' +
                    alias +
                    '(v) as (' +
                    this._appendSql(value, context, false) +
                    ') select ' +
                    this._decimalKeySql(alias + '.v') +
                    ' from ' +
                    alias +
                    ')'
                )
            }
            return (
                this._decimalNormalForm(this._appendSql(valueSource, context, false)) +
                (not ? ' not in ' : ' in ') +
                '(with ' +
                alias +
                '(v) as (' +
                this._appendSql(value, context, false) +
                ') select ' +
                this._decimalNormalForm(alias + '.v') +
                ' from ' +
                alias +
                ')'
            )
        }
        return undefined
    }
    override _in(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass)) {
            const result = this._decimalIn(false, context, valueSource, value, typeClass)
            if (result !== undefined) {
                return result
            }
        }
        return super._in(context, valueSource, value, typeClass)
    }
    override _notIn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass)) {
            const result = this._decimalIn(true, context, valueSource, value, typeClass)
            if (result !== undefined) {
                return result
            }
        }
        return super._notIn(context, valueSource, value, typeClass)
    }
    override _between(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass) && this._usesDecimalKeyFunctions()) {
            return (
                this._decimalKeySql(this._appendSql(valueSource, context, false)) +
                ' between ' +
                this._decimalKeySql(this._appendValue(value, context, typeClass, false)) +
                ' and ' +
                this._decimalKeySql(this._appendValue(value2, context, typeClass, false))
            )
        }
        if (isExactDecimalSql(typeClass)) {
            const first = this._appendSql(valueSource, context, false)
            return (
                '(' +
                this._decimalCmpSql(first, this._appendValue(value, context, typeClass, false)) +
                ' >= 0 and ' +
                this._decimalCmpSql(first, this._appendValue(value2, context, typeClass, false)) +
                ' <= 0)'
            )
        }
        return super._between(context, valueSource, value, value2, typeClass)
    }
    override _notBetween(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass) && this._usesDecimalKeyFunctions()) {
            return (
                this._decimalKeySql(this._appendSql(valueSource, context, false)) +
                ' not between ' +
                this._decimalKeySql(this._appendValue(value, context, typeClass, false)) +
                ' and ' +
                this._decimalKeySql(this._appendValue(value2, context, typeClass, false))
            )
        }
        if (isExactDecimalSql(typeClass)) {
            const first = this._appendSql(valueSource, context, false)
            return (
                'not (' +
                this._decimalCmpSql(first, this._appendValue(value, context, typeClass, false)) +
                ' >= 0 and ' +
                this._decimalCmpSql(first, this._appendValue(value2, context, typeClass, false)) +
                ' <= 0)'
            )
        }
        return super._notBetween(context, valueSource, value, value2, typeClass)
    }
    override _add(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass) && !this._usesDecimalExtensionFunctions()) {
            this._rejectDecimalArithmeticAsText('addition')
        }
        if (isExactDecimalSql(typeClass) && this._usesDecimalExtensionFunctions()) {
            return this._decimalFunction('decimal_add', context, valueSource, value, typeClass)
        }
        return super._add(context, valueSource, value, typeClass)
    }
    override _subtract(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass) && !this._usesDecimalExtensionFunctions()) {
            this._rejectDecimalArithmeticAsText('subtraction')
        }
        if (isExactDecimalSql(typeClass) && this._usesDecimalExtensionFunctions()) {
            return this._decimalFunction('decimal_sub', context, valueSource, value, typeClass)
        }
        return super._subtract(context, valueSource, value, typeClass)
    }
    override _multiply(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass) && !this._usesDecimalExtensionFunctions()) {
            this._rejectDecimalArithmeticAsText('multiplication')
        }
        if (isExactDecimalSql(typeClass) && this._usesDecimalExtensionFunctions()) {
            // decimal_mul returns null for a null operand
            return 'decimal_mul(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value, context, typeClass, false) + ')'
        }
        return super._multiply(context, valueSource, value, typeClass)
    }
    /**
     * decimal_sum of the extension gives 0 when every value is null, where sum gives null as on the other databases:
     * without a value counted, the sum is null
     */
    override _sum(context: SqlBuildContext, value: SqlPart): string {
        if (this._isCustomDecimal(value) && !this._usesDecimalExtensionFunctions()) {
            this._rejectDecimalArithmeticAsText('sum')
        }
        if (this._isCustomDecimal(value) && this._usesDecimalExtensionFunctions()) {
            return (
                'case when count(' +
                this._appendSql(value, context, false) +
                ') = 0 then null else decimal_sum(' +
                this._appendSql(value, context, false) +
                ') end'
            )
        }
        return super._sum(context, value)
    }
    /** The distinct values of an exact decimal are the distinct numbers: their normal forms (`1.5` and `1.50` are one) */
    override _sumDistinct(context: SqlBuildContext, value: SqlPart): string {
        if (this._isCustomDecimal(value) && !this._usesDecimalExtensionFunctions()) {
            this._rejectDecimalArithmeticAsText('sum')
        }
        if (this._isCustomDecimal(value) && this._usesDecimalExtensionFunctions()) {
            const sql = this._appendSql(value, context, false)
            return 'case when count(' + sql + ') = 0 then null else decimal_sum(distinct ' + this._decimalComparableText(value, sql) + ') end'
        }
        return super._sumDistinct(context, value)
    }
    override _countDistinct(context: SqlBuildContext, value: SqlPart): string {
        if (this._isCustomDecimal(value)) {
            return 'count(distinct ' + this._decimalGroupingKeySql(value, this._appendSql(value, context, false)) + ')'
        }
        return super._countDistinct(context, value)
    }
    override _averageDistinct(context: SqlBuildContext, value: SqlPart): string {
        if (this._isCustomDecimal(value)) {
            // avg reads the text of each distinct number as a number
            return 'avg(distinct ' + this._decimalComparableText(value, this._appendSql(value, context, false)) + ')'
        }
        return super._averageDistinct(context, value)
    }
    private _isDecimalOrderByEntry(entry: OrderByEntry, query: SelectData): boolean {
        const expression = entry.expression
        const column = typeof expression === 'string' ? getQueryColumn(query.columns, expression) : expression
        return this._isCustomDecimalValueSource(column)
    }
    /** With the decimal strategy 'decimal-functions', an exact decimal is ordered by its key, whose text orders as the number does */
    protected override _appendOrderByColumnAlias(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string {
        if (context.orderByDecimalAsReal || !this._usesDecimalKeyFunctions() || !this._isDecimalOrderByEntry(entry, query)) {
            return super._appendOrderByColumnAlias(entry, query, context)
        }
        context.orderByDecimalAsReal = true
        try {
            return 'tsq_decimal_key(' + this._appendOrderByColumnForExpression(entry, query, context) + ')'
        } finally {
            context.orderByDecimalAsReal = false
        }
    }
    /**
     * Without the functions of the library for the order, an exact decimal is ordered as the number by terms
     * written in SQL (see _decimalOrderByTerms), the ordering of the entry applied to them
     */
    protected override _appendOrderByEntryTerms(entry: OrderByEntry, query: SelectData, context: SqlBuildContext): string | undefined {
        if (context.orderByDecimalAsReal || this._usesDecimalKeyFunctions() || !this._isDecimalOrderByEntry(entry, query)) {
            return undefined
        }
        const order = entry.order || ''
        if (order && !/^(asc|desc)?( nulls (first|last))?( insensitive)?$|^insensitive$/.test(order)) {
            return undefined
        }
        const nulls = order.includes('nulls first') ? ' nulls first' : order.includes('nulls last') ? ' nulls last' : ''
        context.orderByDecimalAsReal = true
        try {
            // In a canonical text variant the text ordered is canonical: a column of the select list, a column, a
            // constant or a value
            const expression = entry.expression
            const canonical = this._isCanonicalDecimalText() && (typeof expression === 'string' || this._isCanonicalDecimalSource(expression))
            return this._decimalOrderByTerms(this._appendOrderByColumnForExpression(entry, query, context), order.startsWith('desc'), nulls, canonical)
        } finally {
            context.orderByDecimalAsReal = false
        }
    }
    /** A compound query can only order by its columns: an expression of an exact decimal goes over a query that wraps it */
    protected override _needsCompoundOrderByWrap(query: SelectData): boolean {
        if (super._needsCompoundOrderByWrap(query)) {
            return true
        }
        const orderBy = query.orderBy
        if (query.type !== 'compound' || !orderBy) {
            return false
        }
        for (let i = 0, length = orderBy.length; i < length; i++) {
            if (this._isDecimalOrderByEntry(orderBy[i]!, query)) {
                return true
            }
        }
        return false
    }
    /**
     * min and max of an exact decimal compare the numbers: with the decimal strategy 'decimal-functions', the aggregates
     * of the library; otherwise in SQL (see _decimalMinOrMax)
     */
    override _min(context: SqlBuildContext, value: SqlPart): string {
        if (this._isCustomDecimal(value)) {
            if (this._usesDecimalKeyFunctions()) {
                return 'tsq_decimal_min(' + this._appendSql(value, context, false) + ')'
            }
            return this._decimalMinOrMax('min', this._appendSql(value, context, false), this._isCanonicalDecimalText() && this._isCanonicalDecimalSource(value))
        }
        return super._min(context, value)
    }
    override _max(context: SqlBuildContext, value: SqlPart): string {
        if (this._isCustomDecimal(value)) {
            if (this._usesDecimalKeyFunctions()) {
                return 'tsq_decimal_max(' + this._appendSql(value, context, false) + ')'
            }
            return this._decimalMinOrMax('max', this._appendSql(value, context, false), this._isCanonicalDecimalText() && this._isCanonicalDecimalSource(value))
        }
        return super._max(context, value)
    }
    /**
     * With the decimal extension's functions, `is` and `is not` of an exact decimal compare the numbers: equal when both
     * are null or decimal_cmp gives 0 (decimal_cmp is null when one is null)
     */
    private _decimalIs(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const first = this._appendSql(valueSource, context, false)
        const second = this._appendValue(value, context, typeClass, false)
        if (this._usesDecimalKeyFunctions() && !this._isCanonicalDecimalText()) {
            // The keys are null for a null, and is compares the nulls too
            return this._decimalKeySql(first) + ' is ' + this._decimalKeySql(second)
        }
        if (!this._usesDecimalExtensionFunctions() || this._isCanonicalDecimalText()) {
            // The comparable texts are null for a null, and is compares the nulls too
            return this._decimalComparableText(valueSource, first) + ' is ' + this._decimalComparableText(value, second)
        }
        const firstCanBeNull = this._canBeNull(valueSource)
        const secondCanBeNull = this._canBeNull(value)
        const compare = 'decimal_cmp(' + first + ', ' + second + ') = 0'
        if (!firstCanBeNull && !secondCanBeNull) {
            return compare
        }
        if (!firstCanBeNull || !secondCanBeNull) {
            return 'coalesce(' + compare + ', 0)'
        }
        return 'coalesce(' + compare + ', ' + first + ' is null and ' + second + ' is null)'
    }
    /**
     * A union, an intersect or an except of queries with an exact decimal column takes the values equal as numbers
     * (`1.5` and `1.50`) as the same: the rows are compared by the grouping key of each exact decimal (see
     * _decimalGroupingKey), and each group of equal rows gives one of them
     */
    protected override _buildCompoundCore(
        query: CompoundSelectData,
        context: SqlBuildContext,
        columnsForInsert: { [name: string]: DBColumn | undefined },
        isOutermostQuery: boolean,
    ): string {
        const operator = query.compoundOperator
        const removesDuplicates = operator === 'union' || operator === 'intersect' || operator === 'except' || operator === 'minus'
        if (!removesDuplicates || this._isCanonicalDecimalText()) {
            // In a canonical text variant each select list gives the canonical texts, which the operator compares
            return super._buildCompoundCore(query, context, columnsForInsert, isOutermostQuery)
        }
        if (!this._hasCustomDecimalColumn(query.columns)) {
            return super._buildCompoundCore(query, context, columnsForInsert, isOutermostQuery)
        }
        const columns: FlatQueryColumns = {}
        flattenQueryColumns(query.columns, columns, '')
        const firstAlias = 'c_' + context.generateUnique() + '_'
        let selectColumns = ''
        let groupBy = ''
        let index = 0
        for (const property in columns) {
            const alias = isOutermostQuery ? this._appendResultColumnAlias(index++, property, context) : this._appendColumnAlias(property, context)
            selectColumns += (selectColumns ? ', ' : '') + firstAlias + '.' + alias + ' as ' + alias
            groupBy += (groupBy ? ', ' : '') + this._compoundRowKey(columns, property, firstAlias + '.' + alias)
        }
        if (this._hasCustomizedColumns(query)) {
            // A customization adds columns of its own: every column is passed on; the rows are compared by the columns of
            // the select
            selectColumns = firstAlias + '.*'
        }
        if (operator === 'union') {
            const first = this._buildSelectWithColumnsInfoForCompound(
                query.firstQuery,
                context,
                columnsForInsert,
                isOutermostQuery,
                this._compoundOperandNeedsGrouping(query.firstQuery, 'first', 'unionAll'),
            )
            const second = this._buildSelectWithColumnsInfoForCompound(
                query.secondQuery,
                context,
                columnsForInsert,
                isOutermostQuery,
                this._compoundOperandNeedsGrouping(query.secondQuery, 'second', 'unionAll'),
            )
            return 'select ' + selectColumns + ' from (' + first + ' union all ' + second + ') as ' + firstAlias + ' group by ' + groupBy
        }
        const secondAlias = 'c_' + context.generateUnique() + '_'
        const first = this._buildSelectWithColumnsInfo(query.firstQuery, context, columnsForInsert, isOutermostQuery)
        const second = this._buildSelectWithColumnsInfo(query.secondQuery, context, columnsForInsert, isOutermostQuery)
        let sameRow = ''
        index = 0
        for (const property in columns) {
            const alias = isOutermostQuery ? this._appendResultColumnAlias(index++, property, context) : this._appendColumnAlias(property, context)
            sameRow +=
                (sameRow ? ' and ' : '') +
                this._compoundRowKey(columns, property, firstAlias + '.' + alias) +
                ' is ' +
                this._compoundRowKey(columns, property, secondAlias + '.' + alias)
        }
        return (
            'select ' +
            selectColumns +
            ' from (' +
            first +
            ') as ' +
            firstAlias +
            ' where ' +
            (operator === 'intersect' ? '' : 'not ') +
            'exists (select 1 from (' +
            second +
            ') as ' +
            secondAlias +
            ' where ' +
            sameRow +
            ') group by ' +
            groupBy
        )
    }
    private _hasCustomDecimalColumn(columns: QueryColumns): boolean {
        for (const property in columns) {
            const column = columns[property]
            if (!isUsableValue(column, columns)) {
                continue
            }
            if (isValueSource(column) ? this._isCustomDecimalValueSource(column) : this._hasCustomDecimalColumn(column)) {
                return true
            }
        }
        return false
    }
    /** The value of a column of the compound (column, qualified by the alias of its query), by which two rows are the same */
    private _compoundRowKey(columns: FlatQueryColumns, property: string, column: string): string {
        return this._isCustomDecimalValueSource(columns[property]) ? this._decimalGroupingKeySql(undefined, column) : column
    }
    /**
     * abs, ceil, floor, round, roundn and modulo of an exact decimal: with the strategies with functions, the functions
     * of the library (tsq_), which the decimal extension doesn't have; abs, without functions of the library, without
     * the minus sign of the text; with 'text' and 'canonical text' no other emission is exact
     */
    private _decimalOperationNotExact(operation: string): never {
        throw new TsSqlProcessingError(
            { reason: 'UNSUPPORTED_QUERY' },
            'The ' +
                operation +
                " of a decimal is not exact with the decimal strategy '" +
                this._getDecimalStrategy() +
                "' of SQLite: use a decimal strategy with functions, like 'decimal-extension and tsq-functions with canonical text'",
        )
    }
    override _abs(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isCustomDecimal(valueSource)) {
            if (this._usesDecimalKeyFunctions()) {
                return 'tsq_decimal_abs(' + this._appendSql(valueSource, context, false) + ')'
            }
            // The text without its minus sign, which keeps its digits and its scale; a null stays null
            const value = this._appendSql(valueSource, context, false)
            return '(case when substr(' + value + ", 1, 1) = '-' then substr(" + value + ', 2) else ' + value + ' end)'
        }
        return super._abs(context, valueSource)
    }
    override _ceil(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isCustomDecimal(valueSource)) {
            if (!this._usesDecimalExtensionFunctions()) {
                this._decimalOperationNotExact('ceiling')
            }
            return 'tsq_decimal_ceil(' + this._appendSql(valueSource, context, false) + ')'
        }
        return super._ceil(context, valueSource)
    }
    override _floor(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isCustomDecimal(valueSource)) {
            if (!this._usesDecimalExtensionFunctions()) {
                this._decimalOperationNotExact('floor')
            }
            return 'tsq_decimal_floor(' + this._appendSql(valueSource, context, false) + ')'
        }
        return super._floor(context, valueSource)
    }
    override _round(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isCustomDecimal(valueSource)) {
            if (!this._usesDecimalExtensionFunctions()) {
                this._decimalOperationNotExact('rounding')
            }
            return 'tsq_decimal_round(' + this._appendSql(valueSource, context, false) + ', 0)'
        }
        return super._round(context, valueSource)
    }
    // SQLite truncates a fractional scale of round
    protected override _roundnTruncatesTheScale(): boolean {
        return true
    }
    override _roundn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass)) {
            if (!this._usesDecimalExtensionFunctions()) {
                this._decimalOperationNotExact('rounding')
            }
            return 'tsq_decimal_round(' + this._appendSql(valueSource, context, false) + ', ' + this._appendRoundnScale(value, context, typeClass) + ')'
        }
        return super._roundn(context, valueSource, value, typeClass)
    }
    override _modulo(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass)) {
            if (!this._usesDecimalExtensionFunctions()) {
                this._decimalOperationNotExact('modulo')
            }
            return 'tsq_decimal_mod(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value, context, typeClass, false) + ')'
        }
        return super._modulo(context, valueSource, value, typeClass)
    }
    private _unixEpochSeconds(timeValue: string): string {
        // unixepoch() exists from SQLite 3.38
        if (this.connectionConfiguration.compatibilityVersion >= 3_038_000) {
            return 'unixepoch(' + timeValue + ')'
        }
        return "cast(strftime('%s', " + timeValue + ') as integer)'
    }
    private _unixEpochMilliseconds(timeValue: string): string {
        // The 'subsec' modifier of unixepoch() exists from SQLite 3.42; before it, julianday() keeps the fraction
        if (this.connectionConfiguration.compatibilityVersion >= 3_042_000) {
            return 'cast(unixepoch(' + timeValue + ", 'subsec') * 1000 as integer)"
        }
        // The julianday arithmetic lands a hair below the whole millisecond about half the time, and a cast truncates:
        // round to the millisecond first
        return 'cast(round((julianday(' + timeValue + ') - 2440587.5) * 86400000.0) as integer)'
    }
    /**
     * An instant stored as unix-time MILLISECONDS, spelled as the value + modifiers a date
     * function takes: `strftime('%S', <this>)`.
     *
     * SQLite 3.42's 'subsec' modifier lets `unixepoch` take fractional seconds, which is
     * exactly what the stored value is once divided — so the engine does the conversion
     * itself, sub-second part included. Older versions only accept whole seconds, and the
     * value has to be floored first: `x / 1000` won't do, because both operands are
     * integers and SQLite's integer division truncates **toward zero** rather than
     * flooring. That is the same thing for an instant at or after 1970 and one second off
     * before it (`-1500 / 1000` is `-1`, putting `1969-12-31 23:59:58.500` on the wrong
     * second), so the fallback divides by a REAL literal and floors; its milliseconds follow as a modifier of seconds
     * where they count (keepFraction), not for a part of the date or of the time.
     */
    private _unixMillisecondsAsDateTimeArgument(sql: string, keepFraction: boolean): string {
        if (this.connectionConfiguration.compatibilityVersion >= 3_042_000) {
            return sql + " / 1000.0, 'unixepoch', 'subsec'"
        }
        if (!keepFraction) {
            return 'cast(floor(' + sql + " / 1000.0) as integer), 'unixepoch'"
        }
        return 'cast(floor(' + sql + " / 1000.0) as integer), 'unixepoch', (" + this._unixMillisecondsAsMilliseconds(sql) + " / 1000.0) || ' seconds'"
    }
    /**
     * The millisecond component of an instant stored as unix-time MILLISECONDS.
     *
     * `x % 1000` keeps the sign of the dividend in SQLite, so a pre-1970 instant yields a
     * NEGATIVE millisecond — which the declared type (and the JavaScript accessor this
     * mirrors) cannot hold. The double modulo brings it back into 0-999. This stays plain
     * integer arithmetic on the stored value: routing it through a date function would ask
     * the engine to parse and rebuild an instant only to take it apart again.
     */
    private _unixMillisecondsAsMilliseconds(sql: string): string {
        return '((' + sql + ' % 1000) + 1000) % 1000'
    }
    private _getValueSourceDateTimeFormat(valueSource: SqlPart): SqliteDateTimeFormat {
        if (valueSource instanceof ValueSourceNode) {
            const nodeValueSource = valueSource.valueSource
            if (isLocalDateValueSource(nodeValueSource)) {
                return this._getDateTimeFormat('date')
            } else if (isLocalTimeValueSource(nodeValueSource)) {
                return this._getDateTimeFormat('time')
            } else if (isLocalDateTimeValueSource(nodeValueSource)) {
                return this._getDateTimeFormat('dateTime')
            } else {
                throw new TsSqlProcessingError(
                    { reason: 'UNKNOWN_DATA_TYPE', typeName: valueSourceTypeNameOf(nodeValueSource) },
                    'Unknown date type: ' + valueSourceTypeNameOf(nodeValueSource),
                )
            }
        }
        throw new TsSqlProcessingError({ reason: 'UNKNOWN_DATA_TYPE' }, 'Unable to determine the value source type')
    }
    /**
     * The value and modifiers that a date function takes to read a value in the getters.
     *
     * A date is a calendar day, and it stays as it is. A local text is already the wall clock of the application. The
     * rest are read in UTC, unless `sqliteRunsInApplicationTimeZone` says that SQLite runs in the zone of the
     * application: then they are read as JavaScript reads them.
     *
     * A time needs a date to be moved to another zone, and on its own SQLite gives it another one than JavaScript,
     * which uses 1970-01-01. In a Julian day, a time is the part of the day since midnight, while a Julian day starts
     * at noon, so it needs that date anyway.
     *
     * A Unix time in milliseconds of an older SQLite gives its milliseconds only where they count (keepFraction): not
     * to take a part of the date or of the time.
     */
    private _dateFunctionArgument(context: SqlBuildContext, valueSource: SqlPart, keepFraction: boolean = true): string {
        const format = this._getValueSourceDateTimeFormat(valueSource)
        const isTime = valueSource instanceof ValueSourceNode && isLocalTimeValueSource(valueSource.valueSource)
        const isDate = valueSource instanceof ValueSourceNode && isLocalDateValueSource(valueSource.valueSource)
        // A Temporal value without zone has no zone to take it to: its digits are the ones it has
        const inApplicationZone =
            !!this.connectionConfiguration.sqliteRunsInApplicationTimeZone &&
            !isDate &&
            !isLocalTextFormat(format) &&
            !(valueSource instanceof ValueSourceNode && isPlainTemporalClass(classOf(valueSource.valueSource)))
        const modifier = inApplicationZone ? ", 'localtime'" : ''
        switch (format) {
            case 'Unix time seconds as integer':
                return this._appendSql(valueSource, context, false) + ", 'unixepoch'" + modifier
            case 'Unix time milliseconds as integer':
                return this._unixMillisecondsAsDateTimeArgument(this._appendSql(valueSource, context, false), keepFraction) + modifier
            case 'Julian day as real number':
                if (isTime) {
                    return this._appendSqlParenthesis(valueSource, context, false) + ' + 2440587.5' + modifier
                }
                return this._appendSql(valueSource, context, false) + modifier
            default:
                if (isTime && inApplicationZone) {
                    return "'1970-01-01 ' || " + this._appendSqlParenthesis(valueSource, context, false) + modifier
                }
                return this._appendSql(valueSource, context, false) + modifier
        }
    }
    protected override _appendGroupBySelectColumn(
        entry: AnyValueSource,
        selectColumn: SelectColumnSql,
        _context: SqlBuildContext,
        _isOutermostQuery: boolean,
    ): string {
        // The same SQL as the select list: a numbered placeholder (?1) can be repeated, and it is the same expression; in
        // a canonical text variant the select list already gives the canonical text
        if (this._isCanonicalDecimalText()) {
            return selectColumn.sql
        }
        return this._decimalGroupingKey(entry, selectColumn.sql)
    }
    /**
     * The values of an exact decimal are grouped by the number they are (`1.5` with `1.50`): in a canonical text variant,
     * by their canonical text; with 'decimal-functions', by the key of the value; otherwise by its normal form
     */
    private _decimalGroupingKey(value: AnyValueSource, sql: string): string {
        if (this._isCustomDecimalValueSource(value)) {
            return this._decimalGroupingKeySql(nodeOf(value), sql)
        }
        return sql
    }
    private _decimalGroupingKeySql(value: unknown, sql: string): string {
        if (this._isCanonicalDecimalText()) {
            return this._canonicalDecimalSql(value, sql)
        }
        if (this._usesDecimalKeyFunctions()) {
            return 'tsq_decimal_key(' + sql + ')'
        }
        return this._decimalNormalForm(sql)
    }
    /**
     * A distinct select of groups (a group by or an aggregate) with an exact decimal column would compare the texts of
     * the rows it gives, where `1.5` and `1.50` are different: no emission of SQLite removes them as numbers there,
     * unless the texts are canonical
     */
    private _rejectDistinctDecimalOfGroups(): never {
        throw new TsSqlProcessingError(
            { reason: 'UNSUPPORTED_QUERY' },
            "A distinct select with an exact decimal column and a group by or an aggregate is not exact in SQLite with the decimal strategy '" +
                this._getDecimalStrategy() +
                "': use its canonical text variant, like 'decimal-extension and tsq-functions with canonical text', remove the distinct, or group by the columns instead",
        )
    }
    protected override _buildSelectGroupBy(
        query: PlainSelectData,
        context: SqlBuildContext,
        isOutermostQuery: boolean,
        selectColumnsSql?: Map<AnyValueSource, SelectColumnSql>,
    ): string {
        if (query.groupBy.length > 0) {
            const groupBy = query.groupBy
            let result = ' group by '
            for (let i = 0, length = groupBy.length; i < length; i++) {
                if (i > 0) {
                    result += ', '
                }
                const entry = groupBy[i]!
                const selectColumn = query.groupByColumnNames?.has(entry) ? selectColumnsSql?.get(entry) : undefined
                if (selectColumn) {
                    result += this._appendGroupBySelectColumn(entry, selectColumn, context, isOutermostQuery)
                } else {
                    result += this._decimalGroupingKey(entry, this._appendSelectColumn(entry, context, undefined, isOutermostQuery))
                }
            }
            if (query.distinct && selectColumnsSql && !this._isCanonicalDecimalText()) {
                for (const column of selectColumnsSql.keys()) {
                    if (this._isCustomDecimalValueSource(column)) {
                        this._rejectDistinctDecimalOfGroups()
                    }
                }
            }
            return result
        }
        if (!query.distinct || !selectColumnsSql || this._isCanonicalDecimalText()) {
            // In a canonical text variant the select list gives the canonical texts, which a distinct compares
            return ''
        }
        // A distinct select with an exact decimal, without aggregates, is grouped by its columns, the exact decimal by
        // its grouping key, so the values equal as numbers are one row
        let hasDecimal = false
        let hasAggregation = false
        for (const column of selectColumnsSql.keys()) {
            hasAggregation = hasAggregation || nodeOf(column).hasAggregation(this.discovery)
            hasDecimal = hasDecimal || this._isCustomDecimalValueSource(column)
        }
        if (!hasDecimal) {
            return ''
        }
        if (hasAggregation) {
            this._rejectDistinctDecimalOfGroups()
        }
        let result = ''
        for (const [column, selectColumn] of selectColumnsSql) {
            result += (result ? ', ' : ' group by ') + this._decimalGroupingKey(column, selectColumn.sql)
        }
        return result
    }
    override _anyValue(context: SqlBuildContext, value: SqlPart): string {
        // SQLite has no any_value: a column outside an aggregate in a grouped query (a bare column) takes the value
        // of one of the rows of the group, which is what any_value means
        return this._appendSqlParenthesis(value, context, false)
    }
    override _isReservedKeyword(word: string): boolean {
        return isSqliteReservedWord(word)
    }
    protected override _unquotedNameRun(): RegExp {
        return unquotedNameRun
    }
    protected override _unquotedCollationName(): RegExp {
        return collationName
    }
    // SQLite also reads `name` and [name] as the quotes of a name; a [name] ends at its first ], never doubled
    protected override _endOfQuotedNamePart(identifier: string, i: number, alternativeQuotes: boolean): number {
        const end = super._endOfQuotedNamePart(identifier, i, alternativeQuotes)
        if (end >= 0 || !alternativeQuotes) {
            return end
        }
        if (identifier[i] === '[') {
            const close = identifier.indexOf(']', i + 1)
            return close > i + 1 ? close + 1 : -1
        }
        return endOfQuotedNamePart(identifier, i, '`', '`')
    }
    protected override _compoundIntersectHasPrecedence(): boolean {
        // Reads a chain of compound operators from left to right
        return false
    }
    protected override _wrapCompoundArm(arm: string, _context: SqlBuildContext): string {
        return 'select * from (' + arm + ')'
    }
    // SQLite accepts `col collate <name>` as a compound ORDER BY term (COLLATE
    // is a modifier on the result column) but rejects `lower(col)` (a function
    // call doesn't match a result column). So the collation form orders inline;
    // the `lower()` default still needs the `select * from (...)` wrapper.
    protected override _supportCollateInCompoundOrderBy(): boolean {
        return true
    }
    protected override _needsCompoundNullsEmulationOrderByWrap(query: SelectData): boolean {
        // Below 3.30 the nulls are ordered by a `<col> is null` term, which the order by of a compound rejects ("ORDER
        // BY term does not match any column in the result set"): the compound goes over a wrapper
        if (this.connectionConfiguration.compatibilityVersion >= 3_030_000) {
            return false
        }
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
    protected override _supportOrderByColumnAliasInExpression(): boolean {
        // Inside an expression of the order by, SQLite takes a column of the from with the same name before the alias
        return false
    }
    protected override _supportOrderByNullsFirstLast(): boolean {
        // Native from SQLite 3.30
        return this.connectionConfiguration.compatibilityVersion >= 3_030_000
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
                // SQLite needs a limit before an offset
                result += ' limit 2147483647'
            }
            result += ' offset ' + this._appendValue(offset, context, registeredDataType('int'), false)
        }
        return result
    }
    protected override _trueValue(): string {
        return '1'
    }
    protected override _falseValue(): string {
        return '0'
    }
    protected override _trueValueForCondition(): string {
        return '1'
    }
    protected override _falseValueForCondition(): string {
        return '0'
    }
    // SQLite's LIKE has no default escape character, so the `\`-escaped wildcards
    // produced by `_escapeLikeWildcard` need an explicit `escape '\'` clause.
    protected override _likeEscape(): string {
        return " escape '\\'"
    }
    protected override _appendUpdateOldValueForUpdate(
        _query: UpdateData,
        _updatePrimaryKey: boolean,
        _requiredTables: Set<AnyTableOrView> | undefined,
        _context: SqlBuildContext,
    ) {
        return ''
    }
    protected override _buildInsertReturning(query: InsertData, context: SqlBuildContext): string {
        if (this.connectionConfiguration.compatibilityVersion >= 3_035_000 || query.from || query.multiple || query.columns || query.onConflictUpdateSets) {
            return super._buildInsertReturning(query, context)
        }
        this._setContainsInsertReturningClause(context, false)
        return ''
    }
    override _is(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._is(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (isExactDecimalSql(typeClass)) {
            return this._decimalIs(context, valueSource, value, typeClass)
        }
        const sameBooleanColumns = this._sameBooleanColumnsComparison(context, valueSource, value, '', ' is ', '')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' is ' + this._appendValueOperandParenthesis(value, context, typeClass)
    }
    override _isNot(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._isNot(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (isExactDecimalSql(typeClass)) {
            return 'not ' + this._decimalIs(context, valueSource, value, typeClass)
        }
        const sameBooleanColumns = this._sameBooleanColumnsComparison(context, valueSource, value, '', ' is not ', '')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' is not ' + this._appendValueOperandParenthesis(value, context, typeClass)
    }
    override _currentDate(_context: SqlBuildContext): string {
        const dateTimeFormat = this._getDateTimeFormat('date')
        // A date is written with the calendar of the application, whatever the format is
        const today = this.connectionConfiguration.sqliteRunsInApplicationTimeZone ? "date('now', 'localtime')" : "date('now')"
        switch (dateTimeFormat) {
            case 'localdate seconds as text':
            case 'localdate milliseconds as text':
            case 'localdate seconds as text using T separator':
            case 'localdate milliseconds as text using T separator':
                return "date('now', 'localtime')"
            case 'UTC seconds as text':
            case 'UTC milliseconds as text':
            case 'UTC seconds as text using T separator':
            case 'UTC milliseconds as text using T separator':
            case 'UTC seconds as text using Z timezone':
            case 'UTC milliseconds as text using Z timezone':
            case 'UTC seconds as text using T separator and Z timezone':
            case 'UTC milliseconds as text using T separator and Z timezone':
                return today
            case 'Julian day as real number':
                return 'julianday(' + today + ')'
            case 'Unix time seconds as integer':
                return this._unixEpochSeconds(today)
            case 'Unix time milliseconds as integer':
                // The date has no sub-second component, so seconds * 1000 is exact
                return '(' + this._unixEpochSeconds(today) + ' * 1000)'
            default:
                throw new TsSqlProcessingError(
                    { reason: 'INVALID_CONFIGURATION', name: 'dateTimeFormat', value: dateTimeFormat },
                    'Invalid sqlite date time format: ' + valueForMessage(dateTimeFormat),
                )
        }
    }
    override _currentTime(_context: SqlBuildContext): string {
        const dateTimeFormat = this._getDateTimeFormat('time')
        switch (dateTimeFormat) {
            case 'localdate seconds as text':
            case 'localdate seconds as text using T separator':
                return "time('now', 'localtime')"
            case 'localdate milliseconds as text':
            case 'localdate milliseconds as text using T separator':
                return "strftime('%H:%M:%f', 'now', 'localtime')"
            case 'UTC seconds as text':
            case 'UTC seconds as text using T separator':
                return "time('now')"
            case 'UTC milliseconds as text':
            case 'UTC milliseconds as text using T separator':
                return "strftime('%H:%M:%f', 'now')"
            case 'UTC seconds as text using Z timezone':
            case 'UTC seconds as text using T separator and Z timezone':
                return "strftime('%H:%M:%SZ', 'now')"
            case 'UTC milliseconds as text using Z timezone':
            case 'UTC milliseconds as text using T separator and Z timezone':
                return "strftime('%H:%M:%fZ', 'now')"
            case 'Julian day as real number':
                return "(julianday(strftime('1970-01-01 %H:%M:%f', 'now')) - julianday('1970-01-01'))"
            case 'Unix time seconds as integer':
                return this._unixEpochSeconds("strftime('1970-01-01 %H:%M:%S', 'now')")
            case 'Unix time milliseconds as integer':
                return this._unixEpochMilliseconds("strftime('1970-01-01 %H:%M:%f', 'now')")
            default:
                throw new TsSqlProcessingError(
                    { reason: 'INVALID_CONFIGURATION', name: 'dateTimeFormat', value: dateTimeFormat },
                    'Invalid sqlite date time format: ' + valueForMessage(dateTimeFormat),
                )
        }
    }
    override _currentTimestamp(_context: SqlBuildContext): string {
        const dateTimeFormat = this._getDateTimeFormat('dateTime')
        switch (dateTimeFormat) {
            case 'localdate seconds as text':
                return "datetime('now', 'localtime')"
            case 'localdate milliseconds as text':
                return "strftime('%Y-%m-%d %H:%M:%f', 'now', 'localtime')"
            case 'localdate seconds as text using T separator':
                return "strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')"
            case 'localdate milliseconds as text using T separator':
                return "strftime('%Y-%m-%dT%H:%M:%f', 'now', 'localtime')"
            case 'UTC seconds as text':
                return "datetime('now')"
            case 'UTC milliseconds as text':
                return "strftime('%Y-%m-%d %H:%M:%f', 'now')"
            case 'UTC seconds as text using T separator':
                return "strftime('%Y-%m-%dT%H:%M:%S', 'now')"
            case 'UTC milliseconds as text using T separator':
                return "strftime('%Y-%m-%dT%H:%M:%f', 'now')"
            case 'UTC seconds as text using Z timezone':
                return "strftime('%Y-%m-%d %H:%M:%SZ', 'now')"
            case 'UTC milliseconds as text using Z timezone':
                return "strftime('%Y-%m-%d %H:%M:%fZ', 'now')"
            case 'UTC seconds as text using T separator and Z timezone':
                return "strftime('%Y-%m-%dT%H:%M:%SZ', 'now')"
            case 'UTC milliseconds as text using T separator and Z timezone':
                return "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
            case 'Julian day as real number':
                return "julianday('now')"
            case 'Unix time seconds as integer':
                return this._unixEpochSeconds("'now'")
            case 'Unix time milliseconds as integer':
                return this._unixEpochMilliseconds("'now'")
            default:
                throw new TsSqlProcessingError(
                    { reason: 'INVALID_CONFIGURATION', name: 'dateTimeFormat', value: dateTimeFormat },
                    'Invalid sqlite date time format: ' + valueForMessage(dateTimeFormat),
                )
        }
    }
    override _valueWhenNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return 'ifnull(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValueOperand(value, context, typeClass) + ')'
    }
    override _random(_context: SqlBuildContext): string {
        // SQLite's `random()` returns a uniform 64-bit signed integer
        // (-2^63..2^63-1), not a [0, 1) float like every other dialect.
        // Normalise to a double in [0, 1) so the public `connection.random()`
        // contract is uniform across engines and survives strict i64 → JS
        // number drivers (notably `node:sqlite`).
        return '(random() / 18446744073709551616.0 + 0.5)'
    }
    override _log10(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'log10(' + this._appendSql(valueSource, context, false) + ')'
    }
    override _minimumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass)) {
            return this._decimalChoice('<=', context, valueSource, value, typeClass)
        }
        return (
            'min(' +
            this._appendSql(valueSource, context, false) +
            ', ' +
            this._appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    override _maximumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (isExactDecimalSql(typeClass)) {
            return this._decimalChoice('>=', context, valueSource, value, typeClass)
        }
        return (
            'max(' +
            this._appendSql(valueSource, context, false) +
            ', ' +
            this._appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    override _day(context: SqlBuildContext, valueSource: SqlPart): string {
        return "cast(strftime('%d', " + this._dateFunctionArgument(context, valueSource, false) + ') as integer)'
    }
    override _epochMilliseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._getValueSourceDateTimeFormat(valueSource) === 'Unix time seconds as integer') {
            return '(' + this._appendSql(valueSource, context, false) + ' * 1000)'
        } else if (this._getValueSourceDateTimeFormat(valueSource) === 'Unix time milliseconds as integer') {
            return this._appendSql(valueSource, context, false)
        }
        const format = this._getValueSourceDateTimeFormat(valueSource)
        // A local text has no zone, and SQLite reads it as UTC unless it's told it's in the local one
        const modifier = this.connectionConfiguration.sqliteRunsInApplicationTimeZone && isLocalTextFormat(format) ? ", 'utc'" : ''
        const v = this._appendSql(valueSource, context, false)
        // The 'subsec' modifier of unixepoch() exists from SQLite 3.42; before it, julianday() keeps the fraction
        if (this.connectionConfiguration.compatibilityVersion >= 3_042_000) {
            return 'round(unixepoch(' + v + modifier + ", 'subsec') * 1000)"
        }
        return 'round((julianday(' + v + modifier + ') - 2440587.5) * 86400000.0)'
    }
    override _epochNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        // Its milliseconds, an integer (round gives a real, which a product would keep inexact): SQLite keeps no digit
        // below them. A Unix time kept as an integer already is one
        const format = this._getValueSourceDateTimeFormat(valueSource)
        const milliseconds = this._epochMilliseconds(context, valueSource)
        const integer =
            format === 'Unix time seconds as integer' || format === 'Unix time milliseconds as integer' ? milliseconds : 'cast(' + milliseconds + ' as integer)'
        return '(' + integer + ' * 1000000)'
    }
    /**
     * The wall clock in UTC of an instant: kept in a local text when SQLite runs in the zone of the application
     * (sqliteRunsInApplicationTimeZone), it is the wall clock of that zone, which the modifier 'utc' takes to UTC;
     * otherwise the zone of the database is UTC, and it is the value
     */
    override _instantInUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.connectionConfiguration.sqliteRunsInApplicationTimeZone && isLocalTextFormat(this._getValueSourceDateTimeFormat(valueSource))) {
            return this._sqliteTemporalIn('dateTime', this._appendSql(valueSource, context, false) + ", 'utc'")
        }
        return this._appendSql(valueSource, context, false)
    }
    /** The instant of a wall clock in UTC: in a local text when SQLite runs in the zone of the application, of that zone */
    protected override _instantOfUtc(_context: SqlBuildContext, sql: string): string {
        if (this.connectionConfiguration.sqliteRunsInApplicationTimeZone && isLocalTextFormat(this._getDateTimeFormat('dateTime'))) {
            return this._sqliteTemporalIn('dateTime', sql + ", 'localtime'")
        }
        return sql
    }
    override _instantToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        // An instant is kept in the format of a localDateTime, as a plainDateTime is: the same text or number
        return this._appendSql(valueSource, context, false)
    }
    override _year(context: SqlBuildContext, valueSource: SqlPart): string {
        return "cast(strftime('%Y', " + this._dateFunctionArgument(context, valueSource, false) + ') as integer)'
    }
    override _monthFromZero(context: SqlBuildContext, valueSource: SqlPart): string {
        return "cast(strftime('%m', " + this._dateFunctionArgument(context, valueSource, false) + ') as integer) - 1'
    }
    override _dayOfWeekFromSunday(context: SqlBuildContext, valueSource: SqlPart): string {
        return "cast(strftime('%w'," + this._dateFunctionArgument(context, valueSource, false) + ') as integer)'
    }
    override _hour(context: SqlBuildContext, valueSource: SqlPart): string {
        return "cast(strftime('%H', " + this._dateFunctionArgument(context, valueSource, false) + ') as integer)'
    }
    override _minute(context: SqlBuildContext, valueSource: SqlPart): string {
        return "cast(strftime('%M', " + this._dateFunctionArgument(context, valueSource, false) + ') as integer)'
    }
    override _second(context: SqlBuildContext, valueSource: SqlPart): string {
        return "cast(strftime('%S', " + this._dateFunctionArgument(context, valueSource, false) + ') as integer)'
    }
    override _millisecond(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._getValueSourceDateTimeFormat(valueSource) === 'Unix time seconds as integer') {
            return '0'
        } else if (this._getValueSourceDateTimeFormat(valueSource) === 'Unix time milliseconds as integer') {
            return this._unixMillisecondsAsMilliseconds(this._appendSql(valueSource, context, false))
        }
        // `strftime('%f', …)` gives a text ('01.001') read as a real: times 1000 it can be 1000.9999999999999, and `%`
        // truncates its operands to integer, so the real is rounded first
        return "cast(round(strftime('%f', " + this._appendSql(valueSource, context, false) + ') * 1000) as integer) % 1000'
    }
    override _month(context: SqlBuildContext, valueSource: SqlPart): string {
        return "cast(strftime('%m', " + this._dateFunctionArgument(context, valueSource, false) + ') as integer)'
    }
    override _daysInMonthOf(context: SqlBuildContext, valueSource: SqlPart): string {
        return "cast(strftime('%d', " + this._dateFunctionArgument(context, valueSource, false) + ", 'start of month', '+1 months', '-1 days') as integer)"
    }
    override _monthCode(context: SqlBuildContext, valueSource: SqlPart): string {
        return "'M' || strftime('%m', " + this._dateFunctionArgument(context, valueSource, false) + ')'
    }
    override _toPlainMonthDay(context: SqlBuildContext, valueSource: SqlPart): string {
        // Its month and day in the reference year
        return this._sqliteTemporalIn(
            'date',
            "strftime('" + this._yearOfStoredMonthDays() + "-%m-%d', " + this._dateFunctionArgument(context, valueSource) + ')',
        )
    }
    override _toPlainYearMonth(context: SqlBuildContext, valueSource: SqlPart): string {
        // The first day of its month, and the days to the reference day
        const day = this._dayOfStoredYearMonths()
        return this._sqliteTemporalIn(
            'date',
            this._dateFunctionArgument(context, valueSource) + ", 'start of month'" + (day === 1 ? '' : ", '+" + (day - 1) + " days'"),
        )
    }
    override _dayOfWeek(context: SqlBuildContext, valueSource: SqlPart): string {
        // `%w` is 0 Sunday to 6 Saturday; Temporal's dayOfWeek, 1 Monday to 7 Sunday (`%u`, only since SQLite 3.46)
        return "(cast(strftime('%w', " + this._dateFunctionArgument(context, valueSource, false) + ') as integer) + 6) % 7 + 1'
    }
    override _dayOfYear(context: SqlBuildContext, valueSource: SqlPart): string {
        return "cast(strftime('%j', " + this._dateFunctionArgument(context, valueSource, false) + ') as integer)'
    }
    override _microsecond(context: SqlBuildContext, valueSource: SqlPart): string {
        // The date functions of SQLite stop at the millisecond: the microseconds of the millisecond are the 4th to the
        // 6th digit of the fraction of a value kept as text, 0 when it has none. A number (a Julian day, a Unix time)
        // has none
        const format = this._getValueSourceDateTimeFormat(valueSource)
        if (format === 'Julian day as real number' || format === 'Unix time seconds as integer' || format === 'Unix time milliseconds as integer') {
            return '0'
        }
        const value = this._appendSqlParenthesis(valueSource, context, false)
        return 'case when instr(' + value + ", '.') = 0 then 0 else cast(substr(" + value + " || '000000', instr(" + value + ", '.') + 4, 3) as integer) end"
    }
    override _toPlainDate(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._sqliteTemporalIn('date', this._dateFunctionArgument(context, valueSource))
    }
    override _toPlainTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._sqliteTemporalIn('time', this._dateFunctionArgument(context, valueSource))
    }
    override _toPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._sqliteTemporalIn('dateTime', this._dateFunctionArgument(context, valueSource))
    }
    override _toPlainDateTimeAt(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        // The text of the date and the time joined, read by the date functions as one date and time
        const time = value instanceof ValueSourceNode ? this._dateFunctionArgument(context, value) : this._appendPlainTimeOperand(context, value)
        return this._sqliteTemporalIn('dateTime', 'date(' + this._dateFunctionArgument(context, valueSource) + ") || ' ' || strftime('%H:%M:%f', " + time + ')')
    }
    /** SQLite has no type for a duration: it is kept as its ISO 8601 text */
    protected override _supportNativeDurations(): boolean {
        return false
    }
    protected override _durationRoundOfMonthOperand(context: SqlBuildContext, valueSource: SqlPart): string {
        return "strftime('%Y-%m-01', " + this._dateFunctionArgument(context, valueSource) + ')'
    }
    protected override _durationRoundOfOperand(context: SqlBuildContext, valueSource: SqlPart): string {
        // Its text, as the date functions read it, with its milliseconds
        return "strftime('%Y-%m-%d %H:%M:%f', " + this._dateFunctionArgument(context, valueSource) + ')'
    }
    protected override _roundToFunction(value: string, step: string, mode: string): string {
        // The integer goes to the function and comes back as its text: a function written in JavaScript would read an
        // integer of more than 53 bits as a number, rounded
        return 'cast(tsq_round_to(cast(' + value + ' as text), ' + step + ", '" + mode + "') as integer)"
    }
    protected override _truncatedDivision(dividend: string, divisor: string): string {
        // A cast to integer truncates toward zero, also a real
        return 'cast(' + dividend + ' / ' + divisor + ' as integer)'
    }
    /**
     * A date, a time or a date and time plus a duration (multiplied by sign), as Temporal adds it, with the modifiers of
     * the date functions: the months from the start of the month, and the day of the value, or the last day of the
     * month when it has fewer (SQLite's `+N months` moves Jan 31 to Mar 2, Temporal keeps it in February); then the
     * days and the seconds. A time goes round at midnight. The digits below the millisecond are the ones the date
     * functions keep
     */
    protected override _utcOfEpochSql(name: string, value: string, unitNanoseconds: string): string {
        // The number as its text (a function would read an integer of more than 53 bits as a rounded number); the text of
        // the result in the format of the dates of the connection
        return this._sqliteTemporalIn('dateTime', name + '(cast(' + value + ' as text), ' + unitNanoseconds + ')')
    }
    protected override _dateWithFunction(context: SqlBuildContext, valueSource: SqlPart, fields: string): string {
        // Its text, as the date functions read it; the text of the result in the format of the dates of the connection
        return this._sqliteTemporalIn('date', "tsq_date_with(strftime('%Y-%m-%d', " + this._dateFunctionArgument(context, valueSource) + '), ' + fields + ')')
    }
    protected override _plusDurationFunction(fields: 'date' | 'time' | 'timestamp' | 'instant', duration: SqlPart): string | undefined {
        // A duration kept as its text, added to a date, a date and time or an instant: its parts read once by the function
        if (!this._isDurationKeptAsText(duration) || fields === 'time') {
            return undefined
        }
        return fields === 'date' ? 'tsq_date_plus_duration' : fields === 'timestamp' ? 'tsq_datetime_plus_duration' : 'tsq_instant_plus_duration'
    }
    protected override _plusDurationOperand(context: SqlBuildContext, valueSource: SqlPart, _fields: 'date' | 'time' | 'timestamp' | 'instant'): string {
        // Its text, as the date functions read it, with its milliseconds
        return "strftime('%Y-%m-%d %H:%M:%f', " + this._dateFunctionArgument(context, valueSource) + ')'
    }
    protected override _appendPlusDuration(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        fields: 'date' | 'time' | 'timestamp' | 'instant',
        sign: 1 | -1,
    ): string | undefined {
        const sum = super._appendPlusDuration(context, valueSource, value, fields, sign)
        // The text the function gives, in the format of the dates of the connection
        return sum === undefined ? undefined : this._sqliteTemporalIn(fields === 'date' ? 'date' : 'dateTime', sum)
    }
    protected override _appendWithDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass, sign: 1 | -1): string {
        const fields = this._temporalFieldsOfDurationOperation(typeClass)
        let months: string | undefined
        let days: string | undefined
        let seconds: string | undefined
        if (!(value instanceof ValueSourceNode)) {
            const constant = this._constantDurationParts(value, typeClass, fields, sign)
            if (isZeroDuration(constant)) {
                return this._appendSql(valueSource, context, false)
            }
            const text = registeredDataType('string')
            months = constant.months === 0 ? undefined : this._appendValue(constant.months + ' months', context, text, false)
            days = constant.days === 0 ? undefined : this._appendValue(constant.days + ' days', context, text, false)
            seconds =
                constant.seconds === 0 && constant.nanoseconds === 0
                    ? undefined
                    : this._appendValue(secondsModifier(constant.seconds, constant.nanoseconds), context, text, false)
        } else {
            const duration = value
            if (durationFieldsOf(duration)) {
                if (fields !== 'time' && this._durationHasPart(duration, 'M')) {
                    months = '(' + this._signedDurationTextPart(context, duration, 'M', sign) + ") || ' months'"
                }
                const hasSeconds = this._durationHasPart(duration, 'S')
                if (fields !== 'time') {
                    const allDays =
                        fields === 'date'
                            ? this._signedDurationOfFieldsWholeDays(context, duration, sign)
                            : this._durationHasPart(duration, 'D')
                              ? this._signedDurationTextPart(context, duration, 'D', sign)
                              : undefined
                    days = allDays === undefined ? undefined : '(' + allDays + ") || ' days'"
                }
                if (fields !== 'date') {
                    const hasNanoseconds = this._durationHasPart(duration, 'N')
                    const secondsPart = hasSeconds ? this._signedDurationTextPart(context, duration, 'S', sign) : undefined
                    const fraction = hasNanoseconds ? this._signedDurationTextPart(context, duration, 'N', sign) + ' / 1000000000.0' : undefined
                    const allSeconds = secondsPart === undefined ? fraction : fraction === undefined ? secondsPart : secondsPart + ' + ' + fraction
                    seconds = allSeconds === undefined ? undefined : '(' + allSeconds + ") || ' seconds'"
                }
                if (months === undefined && days === undefined && seconds === undefined) {
                    return this._appendSql(valueSource, context, false)
                }
            } else {
                if (fields !== 'time') {
                    months = '(' + this._signedDurationTextPart(context, duration, 'M', sign) + ") || ' months'"
                    const wholeDays =
                        fields === 'date' ? ' + ' + this._truncatedDivision(this._signedDurationTextPart(context, duration, 'S', sign), '86400') : ''
                    days = '(' + this._signedDurationTextPart(context, duration, 'D', sign) + wholeDays + ") || ' days'"
                }
                if (fields !== 'date') {
                    seconds =
                        '(' +
                        this._signedDurationTextPart(context, duration, 'S', sign) +
                        ' + ' +
                        this._signedDurationTextPart(context, duration, 'N', sign) +
                        " / 1000000000.0) || ' seconds'"
                }
            }
        }
        const argument = this._dateFunctionArgument(context, valueSource)
        if (fields === 'time') {
            return this._sqliteTemporalIn('time', argument + ', ' + seconds)
        }
        let date = argument
        if (months !== undefined) {
            // The first of the month, the months added, and the day of the value or the last one of that month
            const month = 'date(' + argument + ", 'start of month', " + months + ')'
            const lastDay = "cast(strftime('%d', " + month + ", '+1 months', '-1 days') as integer)"
            date = month + ", (min(cast(strftime('%d', " + argument + ') as integer), ' + lastDay + ") - 1) || ' days'"
            if (fields === 'timestamp') {
                date = 'date(' + date + ") || ' ' || strftime('%H:%M:%f', " + argument + ')'
            }
        }
        const modifiers = (days === undefined ? '' : ', ' + days) + (seconds === undefined ? '' : ', ' + seconds)
        return this._sqliteTemporalIn(fields === 'date' ? 'date' : 'dateTime', date + modifiers)
    }
    protected override _integerPart(sql: string): string {
        return sql
    }
    protected override _leastOf(value: string, other: string): string {
        return 'min(' + value + ', ' + other + ')'
    }
    protected override _greatestOf(value: string, other: string): string {
        return 'max(' + value + ', ' + other + ')'
    }
    /*
     * A zoned date and time is kept as its RFC 9557 text (see _zonedKeptAsText): the date functions of SQLite take the
     * text before its zone, with its offset or its Z, as its instant (to the millisecond)
     */
    override _zonedKeptAsText(): boolean {
        return true
    }
    /** tsq_ci_replace, registered in the connection of the driver with the functions of the library (libraryFunctions) */
    protected override _replaceAllInsensitiveFunction(): string | undefined {
        return this._libraryFunctionsInstalled() ? 'tsq_ci_replace' : undefined
    }
    // Without the functions of the library, SQLite has no way: its replace gives the text as it is
    protected override _supportReplaceAllEmptyFind(): boolean {
        return this._libraryFunctionsInstalled()
    }
    // tsq_ci_replace puts the replacement at every position for an empty text to look for
    protected override _replaceTextInsensitivePutsEmptyFind(): boolean {
        return this._libraryFunctionsInstalled()
    }
    protected override _replaceAllEmptyFind(context: SqlBuildContext, valueSource: SqlPart, value2: unknown, typeClass: DataTypeClass): string {
        return 'tsq_ci_replace(' + this._appendSql(valueSource, context, false) + ", '', " + this._appendReplaceOperand(value2, context, typeClass) + ')'
    }
    /** The date and time with its offset of the text of a zoned date and time, as the date functions take it */
    private _sqliteZonedTextDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'substr(' + this._appendSql(valueSource, context, false) + ', 1, instr(' + this._appendSql(valueSource, context, false) + ", '[') - 1)"
    }
    protected override _zonedTextUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._sqliteTemporalIn('dateTime', this._sqliteZonedTextDateTime(context, valueSource))
    }
    protected override _zonedTextWall(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._libraryFunctionsInstalled()) {
            return this._sqliteTemporalIn('dateTime', 'tsq_zoned_wall(' + this._appendSql(valueSource, context, false) + ')')
        }
        // The date and time without its offset
        return this._sqliteTemporalIn(
            'dateTime',
            'substr(' +
                this._sqliteZonedTextDateTime(context, valueSource) +
                ', 1, length(' +
                this._sqliteZonedTextDateTime(context, valueSource) +
                ') - case when ' +
                this._sqliteZonedTextDateTime(context, valueSource) +
                " like '%Z' then 1 else 6 end)",
        )
    }
    protected override _zonedTextZone(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'rtrim(substr(' + this._appendSql(valueSource, context, false) + ', instr(' + this._appendSql(valueSource, context, false) + ", '[') + 1), ']')"
    }
    protected override _zonedTextOffset(context: SqlBuildContext, valueSource: SqlPart): string {
        return (
            'case when ' +
            this._sqliteZonedTextDateTime(context, valueSource) +
            " like '%Z' then '+00:00' else substr(" +
            this._sqliteZonedTextDateTime(context, valueSource) +
            ', -6) end'
        )
    }
    protected override _zonedTextOffsetNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        return (
            '(case when ' +
            this._sqliteZonedTextDateTime(context, valueSource) +
            " like '%Z' then 0 else (case when substr(" +
            this._sqliteZonedTextDateTime(context, valueSource) +
            ", -6, 1) = '-' then -1 else 1 end) * (cast(substr(" +
            this._sqliteZonedTextDateTime(context, valueSource) +
            ', -5, 2) as integer) * 3600 + cast(substr(' +
            this._sqliteZonedTextDateTime(context, valueSource) +
            ', -2, 2) as integer) * 60) end * 1000000000)'
        )
    }
    protected override _zonedTextMinOrMax(kind: 'min' | 'max', context: SqlBuildContext, value: SqlPart): string {
        // The instant in UTC with its milliseconds, 23 characters, orders as the instants do
        return (
            'substr(' +
            kind +
            "(strftime('%Y-%m-%d %H:%M:%f', " +
            this._sqliteZonedTextDateTime(context, value) +
            ') || ' +
            this._appendSql(value, context, false) +
            '), 24)'
        )
    }
    protected override _daysInMonth(_context: SqlBuildContext, year: string, month: string): string {
        return "cast(strftime('%d', printf('%04d-%02d-01', " + year + ', ' + month + "), '+1 months', '-1 days') as integer)"
    }
    protected override _datePlusMonths(context: SqlBuildContext, valueSource: SqlPart, months: string): string {
        // From the first of the month: SQLite's `+N months` moves a day the month reached hasn't to the next one
        return this._sqliteTemporalIn('date', this._dateFunctionArgument(context, valueSource) + ", 'start of month', (" + months + ") || ' months'")
    }
    protected override _makeDate(_context: SqlBuildContext, year: string, month: string, day: string): string {
        return this._sqliteTemporalIn('date', "printf('%04d-%02d-%02d', " + year + ', ' + month + ', ' + day + ')')
    }
    protected override _nanosecondOfSecond(context: SqlBuildContext, valueSource: SqlPart): string {
        // The date functions of SQLite keep milliseconds
        return '(' + this._millisecond(context, valueSource) + ') * 1000000'
    }
    protected override _makeTime(_context: SqlBuildContext, hour: string, minute: string, second: string, nanoseconds: string): string {
        return this._sqliteTemporalIn(
            'time',
            "printf('%02d:%02d:%02d.%03d', " + hour + ', ' + minute + ', ' + second + ', ' + this._truncatedDivision(nanoseconds, '1000000') + ')',
        )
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
        return this._sqliteTemporalIn(
            'dateTime',
            "printf('%04d-%02d-%02d %02d:%02d:%02d.%03d', " +
                year +
                ', ' +
                month +
                ', ' +
                day +
                ', ' +
                hour +
                ', ' +
                minute +
                ', ' +
                second +
                ', ' +
                this._truncatedDivision(nanoseconds, '1000000') +
                ')',
        )
    }
    /**
     * The nanoseconds of the time of a difference as the function of JavaScript takes them: as their text, since a
     * driver gives an integer beyond 2^53 (a difference of more than 104 days) to a function as a rounded number
     */
    protected override _bigintOfDurationField(sql: string): string {
        // An integer: a driver may bind an int given as a value as a real
        return 'cast(' + sql + ' as integer)'
    }
    protected override _durationTextTimeArgument(nanoseconds: string): string {
        return 'cast(' + nanoseconds + ' as text)'
    }
    protected override _differenceTimeForTotal(context: SqlBuildContext, d: PlainTemporalDifferenceSql, afterWeeks: boolean): string {
        // Its nanoseconds as text, as tsq_duration_text takes them: a real when they overflowed the 64-bit integers
        return '0, ' + this._durationTextTimeArgument(this._nanosecondsOfDifference(this._differenceTimeOfTotal(context, d, afterWeeks), d))
    }
    protected override _differenceDateOf(context: SqlBuildContext, _d: PlainTemporalDifferenceSql, valueSource: SqlPart): string {
        // The text of the date, whatever the format the value is kept in
        return this._dateOfValue(context, valueSource)
    }
    protected override _daysBetween(_context: SqlBuildContext, to: string, from: string): string {
        return 'cast(julianday(' + to + ') - julianday(' + from + ') as integer)'
    }
    protected override _addDaysToDate(_context: SqlBuildContext, date: string, days: string): string {
        return 'date(' + date + ', (' + days + ") || ' days')"
    }
    protected override _nanosecondsSinceMidnight(context: SqlBuildContext, valueSource: SqlPart): string {
        // The date functions keep milliseconds
        const argument = this._dateFunctionArgument(context, valueSource)
        return 'cast(round((julianday(' + argument + ') - julianday(date(' + argument + '))) * 86400000) as integer) * 1000000'
    }
    protected override _withWholeTime(
        context: SqlBuildContext,
        valueSource: SqlPart,
        given: PlainTemporalConstantFields,
        fields: 'time' | 'timestamp',
    ): string {
        const value = this._dateFunctionArgument(context, valueSource)
        return this._sqliteTemporalIn(
            fields === 'time' ? 'time' : 'dateTime',
            value + ', (' + this._withSeconds(context, valueSource, given) + ") || ' seconds'",
        )
    }
    protected override _dateOfValue(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'date(' + this._dateFunctionArgument(context, valueSource) + ')'
    }
    protected override _timeOfNanoseconds(_context: SqlBuildContext, nanoseconds: string): string {
        return this._sqliteTemporalIn('time', "'00:00:00', ((" + nanoseconds + ") / 1000000000.0) || ' seconds'")
    }
    protected override _dateTimeOfNanoseconds(_context: SqlBuildContext, date: string, nanoseconds: string): string {
        return this._sqliteTemporalIn('dateTime', date + ', ((' + nanoseconds + ") / 1000000000.0) || ' seconds'")
    }
    /** The sign of a number from its comparisons, which are 0 or 1 (sign() is not in every version) */
    protected override _signOf(value: string): string {
        return '((' + value + ' > 0) - (' + value + ' < 0))'
    }
    /** The whole difference of two times or dates and times: the milliseconds of their Julian days apart */
    protected override _differenceTotal(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        if (d.fields === 'date' || d.fields === 'yearMonth') {
            return super._differenceTotal(context, d)
        }
        return (
            'cast(round((julianday(' +
            this._dateFunctionArgument(context, d.two) +
            ') - julianday(' +
            this._dateFunctionArgument(context, d.one) +
            ')) * 86400000) as integer)'
        )
    }
    /** The date and time functions keep milliseconds */
    protected override _temporalTick(): bigint {
        return 1000000n
    }
    protected override _ticksSinceMidnight(context: SqlBuildContext, valueSource: SqlPart): string {
        const argument = this._dateFunctionArgument(context, valueSource)
        return 'cast(round((julianday(' + argument + ') - julianday(date(' + argument + '))) * 86400000) as integer)'
    }
    protected override _timeOfDatabaseTicks(_context: SqlBuildContext, ticks: string): string {
        return this._sqliteTemporalIn('time', "'00:00:00', ((" + ticks + ") / 1000.0) || ' seconds'")
    }
    protected override _dateTimeOfDatabaseTicks(_context: SqlBuildContext, date: string, ticks: string): string {
        return this._sqliteTemporalIn('dateTime', date + ', ((' + ticks + ") / 1000.0) || ' seconds'")
    }
    protected override _validDayOrError(context: SqlBuildContext, year: string, month: string, day: string): string {
        // SQLite has no date that fails: an integer overflow is the error
        return 'case when ' + day + ' > ' + this._daysInMonth(context, year, month) + ' then abs(-9223372036854775807 - 1) else ' + day + ' end'
    }
    protected override _textOrErrorWhen(context: SqlBuildContext, text: string, condition: string): string {
        return this._valueOrErrorWhen(context, text, condition, 'date')
    }
    protected override _valueOrErrorWhen(_context: SqlBuildContext, value: string, condition: string, _fields: 'date' | 'time' | 'timestamp'): string {
        // SQLite has no date that fails: an integer overflow is the error
        return 'case when ' + condition + ' then abs(-9223372036854775807 - 1) else ' + value + ' end'
    }
    protected override _bigintOfInteger(sql: string): string {
        // An integer is of 64 bits
        return sql
    }
    protected override _epochDate(): string {
        return "'1970-01-01'"
    }
    /** The result, or an error of the query when the day of the value isn't in the month the duration reaches */
    protected override _appendWithDurationRejecting(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        typeClass: DataTypeClass,
        sign: 1 | -1,
    ): string {
        const fields = this._temporalFieldsOfDurationOperation(typeClass)
        const result =
            this._appendPlusDuration(context, valueSource, value, fields, sign) ?? this._appendWithDuration(context, valueSource, value, typeClass, sign)
        if (fields === 'time' || !this._hasDurationMonths(value, typeClass, fields, sign)) {
            return result
        }
        if (this._libraryFunctionsInstalled()) {
            // The function fails for a day the month reached hasn't, and gives 0 otherwise
            const text = "strftime('%Y-%m-%d %H:%M:%f', " + this._dateFunctionArgument(context, valueSource) + ')'
            return (
                'case when tsq_day_in_month_or_error(' +
                text +
                ', ' +
                this._durationMonthsSql(context, value, typeClass, fields, sign) +
                ') = 0 then ' +
                result +
                ' end'
            )
        }
        const monthIndex =
            '(' +
            this._year(context, valueSource) +
            ' * 12 + ' +
            this._month(context, valueSource) +
            ' - 1 + ' +
            this._durationMonthsSql(context, value, typeClass, fields, sign) +
            ')'
        const days = this._daysInMonth(context, this._truncatedDivision(monthIndex, '12'), '(' + this._integerRemainder(monthIndex, '12') + ' + 1)')
        return 'case when ' + this._day(context, valueSource) + ' > ' + days + ' then abs(-9223372036854775807 - 1) else ' + result + ' end'
    }
    /**
     * A date, a time or a date and time in the format its type is kept in (getDateTimeFormat), from the arguments of a
     * date function of SQLite (a value and its modifiers): its text, with the seconds or the milliseconds the format
     * says, or its number (a Julian day, of a time the fraction of a day since midnight; a Unix time)
     */
    private _sqliteTemporalIn(kind: SqliteDateTimeFormatType, args: string): string {
        const format = this._getDateTimeFormat(kind)
        // A time kept as a number is the one of 1970-01-01
        const value = kind === 'date' ? 'date(' + args + ')' : kind === 'time' ? "strftime('1970-01-01 %H:%M:%f', " + args + ')' : args
        switch (format) {
            case 'Julian day as real number':
                return kind === 'time' ? '(julianday(' + value + ') - 2440587.5)' : 'julianday(' + value + ')'
            case 'Unix time seconds as integer':
                return this._unixEpochSeconds(value)
            case 'Unix time milliseconds as integer':
                return this._unixEpochMilliseconds(value)
            default:
        }
        if (kind === 'date') {
            return 'date(' + args + ')'
        }
        const time = format.includes('milliseconds') ? '%H:%M:%f' : '%H:%M:%S'
        const zone = format.includes('Z timezone') ? 'Z' : ''
        if (kind === 'time') {
            return "strftime('" + time + zone + "', " + args + ')'
        }
        return "strftime('%Y-%m-%d" + (format.includes('T separator') ? 'T' : ' ') + time + zone + "', " + args + ')'
    }
    /** In a canonical text variant a computed exact decimal is stored in its canonical text */
    protected override _appendValueForColumn(column: DBColumn, value: unknown, context: SqlBuildContext, forceTypeCast: boolean): string {
        const sql = super._appendValueForColumn(column, value, context, forceTypeCast)
        if (value instanceof SqlPart && this._isCanonicalDecimalText() && this._isCustomDecimalValueSource(column)) {
            return this._canonicalDecimalSql(value, sql)
        }
        return sql
    }
    protected override _appendParam(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (isExactDecimalSql(typeClass) && typeof value === 'string' && this._isCanonicalDecimalText()) {
            // In a canonical text variant an exact decimal is sent in its canonical text
            value = canonicalDecimalText(value)
        }
        if (sqlFamilyOf(typeClass) === 'uuid' && this._getUuidStrategy() === 'uuid-extension') {
            return 'uuid_blob(' + super._appendParam(value, context, typeClass, forceTypeCast) + ')'
        }
        return super._appendParam(value, context, typeClass, forceTypeCast)
    }
    protected override _appendColumnValue(value: AnyValueSource, context: SqlBuildContext, isOutermostQuery: boolean): string {
        if (this._isCustomDecimalValueSource(value) && this._isCanonicalDecimalText()) {
            // In a canonical text variant a column of a select gives the canonical text of a computed exact decimal
            return this._canonicalDecimalSql(nodeOf(value), this._appendSql(nodeOf(value), context, false))
        }
        if (isOutermostQuery && this._getUuidStrategy() === 'uuid-extension') {
            if (isUuidValueSource(asNodeValueSource(value))) {
                return 'uuid_str(' + this._appendSql(nodeOf(value), context, false) + ')'
            }
        }
        return this._appendSql(nodeOf(value), context, false)
    }
    override _asString(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._getUuidStrategy() === 'string') {
            return this._appendSql(valueSource, context, false)
        }
        return 'uuid_str(' + this._appendSql(valueSource, context, false) + ')'
    }
    protected override _jsonArrayAggregateFunction(): string {
        return 'json_group_array'
    }
    protected override _jsonArrayFunction(): string {
        return 'json_array'
    }
    protected override _jsonObjectFunction(_distinct: boolean): string {
        return 'json_object'
    }
    protected override _appendAggregateArrayValue(value: AnyValueSource, distinct: boolean, context: SqlBuildContext): string {
        if (isUuidValueSource(asNodeValueSource(value)) && this._getUuidStrategy() === 'uuid-extension') {
            return 'uuid_str(' + this._appendSql(nodeOf(value), context, false) + ')'
        }
        if (this._isCustomDecimalValueSource(value) && (distinct || this._isCanonicalDecimalText())) {
            // The distinct values of an exact decimal are the distinct numbers, each in its normal form; in a
            // canonical text variant every value goes in its canonical text
            return this._decimalComparableText(nodeOf(value), this._appendSql(nodeOf(value), context, false))
        }
        return this._appendSql(nodeOf(value), context, false)
    }
    protected override _aggregateArrayWrappedValue(value: AnyValueSource, sql: string): string {
        if (isUuidValueSource(asNodeValueSource(value)) && this._getUuidStrategy() === 'uuid-extension') {
            return 'uuid_str(' + sql + ')'
        }
        return sql
    }
}

function isLocalTextFormat(format: SqliteDateTimeFormat): boolean {
    return (
        format === 'localdate seconds as text' ||
        format === 'localdate milliseconds as text' ||
        format === 'localdate seconds as text using T separator' ||
        format === 'localdate milliseconds as text using T separator'
    )
}

/** The modifier of the date functions of SQLite that adds the seconds given, with the nanoseconds as their fraction */
function secondsModifier(seconds: number, nanoseconds: number): string {
    const negative = seconds < 0 || nanoseconds < 0
    const fraction = String(Math.abs(nanoseconds)).padStart(9, '0').replace(/0+$/, '')
    return (negative ? '-' : '') + Math.abs(seconds) + (fraction === '' ? '' : '.' + fraction) + ' seconds'
}
