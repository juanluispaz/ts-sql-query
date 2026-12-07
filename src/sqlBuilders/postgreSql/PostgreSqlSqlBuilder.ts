import { durationFieldsOf } from '../../nodes/durationOfFields.js'
import { isPlainTemporalClass } from '../../queryRunners/plainTemporalValues.js'
import type { SelectColumnSql, SqlBuildContext } from '../SqlBuildContext.js'
import type { SelectData, WithValuesData } from '../SqlBuilder.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import { AbstractSqlBuilder } from '../AbstractSqlBuilder.js'
import { endOfQuotedNamePart } from '../AbstractSqlBuilderCore.js'
import { operationOptionOf, secondsOfNanosecondsText, type PlainTemporalDifferenceSql, type ZonedDurationPartsSql } from '../temporalSql.js'
import type { ZonedDisambiguation } from '../../typeSystem/temporalOptions/zonedOptions.js'
import { expectPlainTemporalRoundingMode, plainTemporalRoundingOf, type PlainTemporalRounding } from '../../typeSystem/temporalOptions/plainTemporalRounding.js'
import { instantRoundingOf } from '../../typeSystem/temporalOptions/instantOptions.js'
import { type DBColumn, getColumnOfObject } from '../../tables/Column.js'
import { columnPathsOf } from '../../tables/columnPaths.js'
import { sqlFamilyOf, temporalFieldsOf } from '../../typeSystem/sqlFamilyQuestions.js'
import { postgreSqlParamType } from '../../queryRunners/postgreSql/postgreSqlParamTypes.js'
import { isPostgreSqlReservedWord } from './postgreSqlReservedWords.js'
import type { AnyValueSource } from '../../typeSystem/valueSource.js'
import { asDBColumnValueSource, ColumnNode } from '../../nodes/column.js'
import { asNodeValueSource, ReceiverNode, ValueSourceNode, nodeOf } from '../../nodes/ValueSourceNode.js'
import { isZonedDateTimeClass } from '../../typeSystem/familyQuestions.js'
import { NoopNode, SqlOperation1BaseNode, SqlOperation2BaseNode, SqlOperationOfPart2Node } from '../../nodes/operations.js'
import { typedConstOf, ConstNode } from '../../nodes/constants.js'
import { isZonedDateTimeValue } from '../../values/temporal/instantValues.js'
import { zonedDateTimeText } from '../../values/temporal/plainDateTimeText.js'
import { temporalFor } from '../../values/temporal/temporal.js'
import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import { durationOfParts, isZeroDuration } from '../../values/temporal/durationValues.js'
import { plainTemporalDifferenceOf } from '../../typeSystem/temporalOptions/plainTemporalDifference.js'
import { classOf } from '../../nodes/adaptedTypeClass.js'
import { registeredDataType } from '../../typeSystem/dataTypeRegistry.js'
import { arithmeticOperandClassOf } from '../../typeSystem/dataTypeClasses.js'
import { tableOrViewImplOf } from '../../tables/TableOrViewImpl.js'
import { SqlPart } from '../../nodes/queryPart.js'
import { impl } from '../../nodes/impl.js'
import { isValueSource } from '../../nodes/valueSourceRoot.js'
import type { database } from '../../vocabulary/marks.js'
import { valueForMessage } from '../../errors/valueForMessage.js'
import { propertyOf } from '../../objects/plainObjects.js'

/** Whether the text takes at most that many bytes in UTF-8 (a lone surrogate takes 3, the U+FFFD that replaces it) */
function utf8LengthAtMost(text: string, maxBytes: number): boolean {
    const length = text.length
    if (length > maxBytes) {
        return false
    }
    if (length * 3 <= maxBytes) {
        return true
    }
    let bytes = 0
    for (let i = 0; i < length; i++) {
        const code = text.charCodeAt(i)
        if (code < 0x80) {
            bytes += 1
        } else if (code < 0x800) {
            bytes += 2
        } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
            bytes += 4
            i++
        } else {
            bytes += 3
        }
        if (bytes > maxBytes) {
            return false
        }
    }
    return true
}

// A run of the characters of a name without quotes, with the dots between the parts of a name: `#` and `@` are
// operators, a part that starts with `$` is a parameter or opens a text quoted with dollars (`$$`), and one that starts
// with `U&` is quoted with unicode escapes
const unquotedNameRun = /(?:(?![Uu]&)[\p{L}\p{M}\p{N}_][\p{L}\p{M}\p{N}_$]*|\.)+/uy
// The `UESCAPE '<character>'` after a `U&"..."`: not a backslash, which escapes the quote of the text when
// standard_conforming_strings is off
const unicodeEscapeClause = /[ \t\n\r\f]+uescape[ \t\n\r\f]+'[^0-9a-f+'"\\ \t\n\r\f]'/iuy

export class PostgreSqlSqlBuilder extends AbstractSqlBuilder {
    declare [database]: 'postgreSql'
    protected override _appendGroupBySelectColumn(
        _entry: AnyValueSource,
        selectColumn: SelectColumnSql,
        _context: SqlBuildContext,
        _isOutermostQuery: boolean,
    ): string {
        // The same SQL as the select list: a numbered placeholder ($1) can be repeated, and it is the same expression
        return selectColumn.sql
    }
    override _isReservedKeyword(word: string): boolean {
        return isPostgreSqlReservedWord(word)
    }
    protected override _unquotedNameRun(): RegExp {
        return unquotedNameRun
    }
    // `U&"..."` quotes a name with unicode escapes (`U&"d\0061t"`), with its `UESCAPE`
    protected override _endOfQuotedNamePart(identifier: string, i: number, alternativeQuotes: boolean): number {
        const end = super._endOfQuotedNamePart(identifier, i, alternativeQuotes)
        if (end >= 0 || !alternativeQuotes || (identifier[i] !== 'U' && identifier[i] !== 'u') || identifier[i + 1] !== '&') {
            return end
        }
        const quotedEnd = endOfQuotedNamePart(identifier, i + 2, '"', '"')
        if (quotedEnd < 0) {
            return -1
        }
        unicodeEscapeClause.lastIndex = quotedEnd
        return unicodeEscapeClause.test(identifier) ? unicodeEscapeClause.lastIndex : quotedEnd
    }
    override _cbrt(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cbrt(' + this._appendSql(valueSource, context, false) + ')'
    }
    protected override _useUpdateOldValueInFrom(): boolean {
        // From PostgreSQL 18 the returning reads the values before the update with `old.`
        return this.connectionConfiguration.compatibilityVersion < 18_000_000
    }
    protected override _appendRawColumnName(column: DBColumn, context: SqlBuildContext): string {
        // From 18 a column of `oldValues()` is `old.col` in the returning; a bare column there is the new value
        if (this.connectionConfiguration.compatibilityVersion >= 18_000_000) {
            const nodeColumn = asDBColumnValueSource(column)
            const tableOrView = nodeColumn[impl].tableOrView
            if (tableOrViewImplOf(tableOrView).oldValues) {
                return 'old.' + this._escapedColumnName(nodeColumn)
            }
        }
        return super._appendRawColumnName(column, context)
    }
    protected override _quoteColumnAliasToKeepItsCase(): boolean {
        return true
    }
    protected override _appendColumnAliasKeepingItsCase(name: string): string {
        name = this._resultColumnKey(name)
        if (changesInLowerCase(name)) {
            return this._forceAsIdentifier(name)
        }
        return this._escape(name, true)
    }
    /*
     * PostgreSQL keeps the first 63 bytes of an identifier and silently drops the rest, so the column of a long path
     * wouldn't be found in the row. A long alias is written as its beginning and a hash of the whole name.
     */
    override _resultColumnKey(name: string): string {
        if (utf8LengthAtMost(name, 63)) {
            return name
        }
        const encoder = new TextEncoder()
        let hash = 0x811c9dc5 // FNV-1a
        const bytes = encoder.encode(name)
        for (let i = 0, length = bytes.length; i < length; i++) {
            const byte = bytes[i]!
            hash = Math.imul(hash ^ byte, 0x01000193)
        }
        let result = ''
        for (const char of name) {
            if (encoder.encode(result + char).length > 50) {
                break
            }
            result += char
        }
        return result + '_' + (hash >>> 0).toString(16)
    }
    protected override _appendColumnValue(value: AnyValueSource, context: SqlBuildContext, isOutermostQuery: boolean): string {
        const nodeValueSource = asNodeValueSource(value)
        if (nodeValueSource.isConstValue()) {
            return this._appendSql(nodeOf(value), context, true)
        }
        return super._appendColumnValue(value, context, isOutermostQuery)
    }
    override _typedOperand(operand: SqlPart, operation: string | undefined, otherOperand?: unknown, otherOperand2?: unknown): SqlPart {
        // A const is a parameter, `unknown` to PostgreSQL until something next to it gives it a type: a column, an
        // expression. When every other operand is a parameter too, some operations fail or compute on text
        // (`$1 + $2`, `$1 < $2`, `coalesce($1, $2)`, `greatest($1, $2)`, `sum($1)`, a uuid or a date compared with
        // `=`); only there the const is written with its type. Next to a typed operand, in an operation that
        // resolves `unknown` well (a single overload, a string read as text) or in one that casts the operand
        // itself, it stays a bare parameter.
        if (!(operand instanceof ValueSourceNode)) {
            return operand
        }
        const nodeOperand = operand.valueSource
        if (!nodeOperand.isConstValue()) {
            return operand
        }
        if (operation !== undefined) {
            // An aggregated array (`json_agg($1)`, `json_build_object('a', $1)`) has no operation and always needs it
            if (
                sqlFamilyOf(classOf(nodeOperand)) === 'character string' ||
                !this._operationNeedsTypedConst(operation, operand, classOf(nodeOperand), otherOperand)
            ) {
                return operand
            }
        }
        if (this._isTypedOperand(otherOperand) || this._isTypedOperand(otherOperand2)) {
            return operand
        }
        return nodeOf(typedConstOf(nodeOperand))
    }
    protected override _typesTemporalConsts(): boolean {
        // The parts of a const are taken with extract, and two dates subtracted: they need its type
        return true
    }
    protected override _integerOfBigint(sql: string): string {
        return 'cast(' + sql + ' as integer)'
    }
    private _operationNeedsTypedConst(operation: string, operand: unknown, typeClass: DataTypeClass, otherOperand: unknown): boolean {
        switch (operation) {
            case '_add':
            case '_subtract':
            case '_multiply':
            case '_lessThan':
            case '_greaterThan':
            case '_lessOrEqual':
            case '_greaterOrEqual':
            case '_between':
            case '_notBetween':
            case '_minimumBetweenTwoValues':
            case '_maximumBetweenTwoValues':
            case '_valueWhenNull':
            case '_nullIfValue':
            case '_count':
            case '_countDistinct':
            case '_max':
            case '_min':
            case '_sum':
            case '_sumDistinct':
            case '_average':
            case '_averageDistinct':
            case '_anyValue':
            // The parts of a const are taken with extract, which needs its type
            case '_withFields':
            case '_withFieldsRejecting':
            case '_addDurationRejecting':
            case '_subtractDurationRejecting':
            case '_roundTemporal':
            case '_durationField':
            case '_durationSign':
            case '_durationNegated':
            case '_durationAbs':
            case '_durationTotal':
            case '_durationAdd':
            case '_durationSubtract':
                return true
            case '_divide':
                // An exact division casts the dividend to double itself
                return this._numericKindOf(operand) === 'approximate' || this._numericKindOf(otherOperand) === 'approximate'
            case '_modulo':
                // The fractional form casts its operands to numeric itself
                return !this._moduloRequiresFloatHandling(typeClass, otherOperand)
            case '_equals':
            case '_notEquals':
            case '_is':
            case '_isNot':
            case '_in':
            case '_notIn':
                // Compared as text, a uuid ignores the case and a date the time of day it was sent with
                return sqlFamilyOf(typeClass) === 'uuid' || temporalFieldsOf(typeClass) !== undefined
        }
        return false
    }
    private _isTypedOperand(operand: unknown): boolean {
        if (Array.isArray(operand)) {
            for (let i = 0, length = operand.length; i < length; i++) {
                if (this._isTypedOperand(operand[i])) {
                    return true
                }
            }
            return false
        }
        return operand instanceof ValueSourceNode && !operand.isConstValue()
    }
    protected override _forceTypeCastInCallArguments(): boolean {
        // The drivers send the parameters untyped, and PostgreSQL can't choose an overload by an unknown type
        // (`function mod(unknown, unknown) is not unique`)
        return true
    }
    protected override _buildWithValues(withValues: WithValuesData, context: SqlBuildContext) {
        let result = this._escape(withValues.name, false)
        let columns = ''
        const columnNames = columnPathsOf(withValues.tableOrView)
        for (let i = 0, length = columnNames.length; i < length; i++) {
            const columnName = columnNames[i]!
            const column = getColumnOfObject(withValues.tableOrView, columnName)
            if (!column) {
                continue
            }
            if (columns) {
                columns += ', '
            }
            const nodeColumn = asDBColumnValueSource(column)
            columns += this._appendColumnAlias(nodeColumn[impl].name, context)
        }
        result += '(' + columns + ')'
        result += ' as (values '

        const values = withValues.values
        let valuesSql = ''
        for (let i = 0, length = values.length; i < length; i++) {
            if (valuesSql) {
                valuesSql += ', '
            }
            const value = values[i]!
            let valueSql = ''
            const columnNames = columnPathsOf(withValues.tableOrView)
            for (let j = 0, length = columnNames.length; j < length; j++) {
                const columnName = columnNames[j]!
                const column = getColumnOfObject(withValues.tableOrView, columnName)
                if (!column) {
                    continue
                }
                if (valueSql) {
                    valueSql += ', '
                }
                valueSql += this._appendSetValue(columnName, i, column, propertyOf(value, columnName), context, true)
            }
            valuesSql += '(' + valueSql + ')'
        }
        result += valuesSql
        result += ')'
        return result
    }
    protected override _buildSelectLimitOffset(query: SelectData, context: SqlBuildContext): string {
        let result = ''

        const limit = query.limit
        if (limit !== null && limit !== undefined) {
            result += ' limit ' + this._appendValue(limit, context, registeredDataType('int'), false)
        }

        const offset = query.offset
        if (offset !== null && offset !== undefined) {
            result += ' offset ' + this._appendValue(offset, context, registeredDataType('int'), false)
        }
        return result
    }
    protected override _distinctOrdersOnlyBySelectedExpressions(): boolean {
        // for SELECT DISTINCT, ORDER BY expressions must appear in select list
        return true
    }
    protected override _supportOrderByColumnAliasInExpression(): boolean {
        // A name inside an order by expression is a column of the from, never an alias: `lower(<alias>)` fails with
        // "column does not exist"
        return false
    }
    protected override _replaceTextInsensitive(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        value2: unknown,
        typeClass: DataTypeClass,
    ): string {
        // PostgreSQL's `REPLACE` ignores collation; fold case with `regexp_replace(..., 'gi')`.
        // The `'gi'` flag is **case-only** — it cannot honour `insensitiveCollation`, a language
        // collation, or accents (a documented per-engine limitation). `g` replaces every match.
        return (
            'regexp_replace(' +
            this._appendSql(valueSource, context, false) +
            ', ' +
            this._escapeRegexpForReplace(value, context, typeClass, false) +
            ', ' +
            this._escapeRegexpReplacement(value2, context, typeClass, false) +
            ", 'gi')"
        )
    }
    // An empty pattern of regexp_replace matches at every position, also at the start and at the end
    protected override _replaceTextInsensitivePutsEmptyFind(): boolean {
        return true
    }
    protected override _supportReplaceAllEmptyFind(): boolean {
        return true
    }
    protected override _replaceAllEmptyFind(context: SqlBuildContext, valueSource: SqlPart, value2: unknown, typeClass: DataTypeClass): string {
        return (
            'regexp_replace(' +
            this._appendSql(valueSource, context, false) +
            ", '', " +
            this._escapeRegexpReplacement(value2, context, typeClass, false) +
            ", 'g')"
        )
    }
    protected override _emptyTextCondition(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string | undefined {
        return this._appendValue(value, context, typeClass, false) + " = ''"
    }
    protected override _finalizeAggregatedArrayResult(sql: string): string {
        // node-postgres, postgres and pglite parse a `json` column with JSON.parse, rounding every integer past 2^53: as
        // text (a json is kept as text, nothing is converted) the driver gives the text
        return '(' + sql + ')::text'
    }
    protected override _jsonObjectFunction(distinct: boolean): string {
        if (distinct) {
            // `json` has no equality operator, so `json_agg(distinct json_build_object(...))` fails: the object is built
            // with jsonb_build_object, and json_agg still gives a json array. An array of values needs nothing: a value
            // has its own equality
            return 'jsonb_build_object'
        }
        return 'json_build_object'
    }
    protected override _appendCustomBooleanCaseOperand(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this._appendConditionValue(value, context, typeClass, forceTypeCast)
    }
    protected override _forceTypeCastOfCustomBooleanLiteral(): boolean {
        return true
    }
    protected override _appendCastAsDouble(sql: string): string {
        return sql + '::float'
    }
    protected override _appendCastAsInteger(sql: string): string {
        return sql + '::bigint'
    }
    override _asString(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendSqlParenthesis(valueSource, context, false) + '::text'
    }
    override _minimumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // maxValue(x) — the SMALLER of the two. PostgreSQL's `least` ignores a NULL
        // operand, contradicting the optional type the library declares; wrap it so a
        // NULL operand poisons the result. With libraryFunctions installed it calls tsq_least_strict.
        return this._minAndMaxValueBetweenTwoValuesPoisoningNull(
            context,
            valueSource,
            value,
            typeClass,
            this._libraryFunctionsInstalled() ? 'tsq_least_strict' : undefined,
            'least',
        )
    }
    override _maximumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // minValue(x) — the LARGER of the two. PostgreSQL's `greatest` ignores a NULL
        // operand; wrap it so a NULL operand poisons the result. With libraryFunctions installed it
        // calls tsq_greatest_strict.
        return this._minAndMaxValueBetweenTwoValuesPoisoningNull(
            context,
            valueSource,
            value,
            typeClass,
            this._libraryFunctionsInstalled() ? 'tsq_greatest_strict' : undefined,
            'greatest',
        )
    }
    override _asNullValue(context: SqlBuildContext, typeClass: DataTypeClass): string {
        // A null of a type PostgreSQL knows is a parameter that carries its type, written as a cast or sent with it by
        // the query runner: a bare null has none where the position gives it none (a row of a union, a Values row, a
        // case). A null of any other type stays a literal null, that PostgreSQL resolves as text where it can't infer it.
        if (postgreSqlParamType(typeClass, null)) {
            const sent = this._transformParamToDB(null, typeClass, context, true)
            return this._appendParam(sent, context, typeClass, true)
        }
        return super._asNullValue(context, typeClass)
    }
    override _modulo(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._moduloRequiresFloatHandling(typeClass, value)) {
            // PostgreSQL has neither `%` nor mod() for double precision (`operator does not exist`): both operands are
            // cast to numeric. Integer operands keep the plain `%` below
            return (
                'mod((' +
                this._appendSql(valueSource, context, false) +
                ')::numeric, (' +
                this._appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) +
                ')::numeric)'
            )
        }
        return super._modulo(context, valueSource, value, typeClass)
    }
    override _logn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // PostgreSQL has log(b, x) only for numeric, and a parameter (unknown) doesn't reach it through an implicit cast
        // (`function log(unknown, double precision) does not exist`): both operands are cast to numeric
        return (
            'log((' +
            this._appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) +
            ')::numeric, (' +
            this._appendSql(valueSource, context, false) +
            ')::numeric)'
        )
    }
    override _roundn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // PostgreSQL has round(numeric, integer) only (`function round(double precision, integer) does not exist`, the
        // result of a division): cast to numeric. usePlatformDependentRound doesn't change it: the other way is invalid
        // SQL, not another rule of ties. round(numeric, s) breaks ties away from zero, the rule of the library
        const receiver = this._appendSql(valueSource, context, false)
        const roundnScale = this._roundnScale(value, typeClass)
        const integerScale = this._isIntegerOperand(roundnScale.value, roundnScale.typeClass)
        const scale = this._appendValue(roundnScale.value, context, roundnScale.typeClass, !integerScale)
        if (integerScale) {
            return 'round((' + receiver + ')::numeric, ' + scale + ')'
        }
        // The scale must be an integer (`round(numeric, integer)`): a double operand or a fractional number is
        // rounded to one
        return 'round((' + receiver + ')::numeric, (' + scale + ')::int4)'
    }
    override _round(context: SqlBuildContext, valueSource: SqlPart): string {
        // round(double precision) breaks ties as the platform does (to even on most: round(0.5) is 0), round(numeric)
        // away from zero, the rule of the library on every database: cast to numeric, unless usePlatformDependentRound
        if (this.connectionConfiguration.usePlatformDependentRound) {
            return 'round(' + this._appendSql(valueSource, context, false) + ')'
        }
        // The cast also goes on an exact operand: it gives the expression a type, without which an operator next to a
        // parameter doesn't resolve (`round($1) % $2` is `double precision % unknown`)
        return 'round((' + this._appendSql(valueSource, context, false) + ')::numeric)'
    }
    protected override _collationName(collation: string): string {
        // PostgreSQL folds an unquoted name to lowercase: the built-in `"C"` / `"POSIX"` / `"ucs_basic"` and any
        // mixed-case ICU name resolve only with the quotes, and `und-x-icu` isn't valid without them.
        return this._forceAsIdentifier(collation)
    }
    protected override _supportILike(): boolean {
        return !this.connectionConfiguration.useLikeInsteadOfIlike
    }
    override _stringConcat(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return 'string_agg(' + this._appendSql(value, context, false) + ", ',')"
        } else if (separator === '') {
            return 'string_agg(' + this._appendSql(value, context, false) + ", '')"
        } else {
            return (
                'string_agg(' + this._appendSql(value, context, false) + ', ' + this._appendValue(separator, context, registeredDataType('string'), false) + ')'
            )
        }
    }
    override _stringConcatDistinct(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return 'string_agg(distinct ' + this._appendSql(value, context, false) + ", ',')"
        } else if (separator === '') {
            return 'string_agg(distinct ' + this._appendSql(value, context, false) + ", '')"
        } else {
            return (
                'string_agg(distinct ' +
                this._appendSql(value, context, false) +
                ', ' +
                this._appendValue(separator, context, registeredDataType('string'), false) +
                ')'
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
    /*
     * A zoned date and time: PostgreSQL keeps no zone with a value, so a zoned date and time is computed in the query,
     * never a column: its SQL is its instant, a timestamptz, which compares, orders and groups it as Temporal's compare;
     * its zone is known when the query is built, from the operation that computed it (_pgZoneOf)
     */
    override _supportZonedDateTimes(): boolean {
        return true
    }
    /**
     * A column of a zoned date and time keeps its RFC 9557 text, the one of Temporal's toString: in the query its SQL is
     * the instant of the text, a timestamptz, and its zone the one in brackets (see _pgZoneOf)
     */
    override _appendColumnName(column: DBColumn, context: SqlBuildContext): string {
        if (isZonedDateTimeClass(classOf(asDBColumnValueSource(column)))) {
            return 'split_part(' + super._appendColumnName(column, context) + ", '[', 1)::timestamptz"
        }
        return super._appendColumnName(column, context)
    }
    /**
     * The value of a column of a zoned date and time, its RFC 9557 text: of a value, the text of Temporal's toString; of a
     * value computed in the query, its instant in UTC with a Z, followed by its zone in brackets
     */
    protected override _appendValueForColumn(column: DBColumn, value: unknown, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (!isZonedDateTimeClass(classOf(asDBColumnValueSource(column)))) {
            return super._appendValueForColumn(column, value, context, forceTypeCast)
        }
        if (isZonedDateTimeValue(value)) {
            return this._appendValue(zonedDateTimeText(value), context, registeredDataType('string'), forceTypeCast)
        }
        if (!(value instanceof ValueSourceNode)) {
            return super._appendValueForColumn(column, value, context, forceTypeCast)
        }
        const zone = this._pgZoneText(this._pgZoneOf(context, value))
        const bracketed = zone.startsWith("'") ? "'[" + zone.slice(1, -1) + "]'" : "'[' || " + zone + " || ']'"
        return (
            '(to_char(' + this._appendSqlParenthesis(value, context, false) + ' at time zone \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.US"Z"\') || ' + bracketed + ')'
        )
    }
    /**
     * The zone of a zoned date and time, as `at time zone` takes it (see _zonedTimeZoneSql): the one of the operation
     * that computed it (toZonedDateTimeISO, toZonedDateTime, withTimeZone), of a value, or of the zoned date and time
     * its arithmetic starts from. Any other one (a column, valueWhenNull, a case, an aggregate, a column of a subquery)
     * has no zone the query knows
     */
    private _pgZoneOf(context: SqlBuildContext, zoned: SqlPart): string {
        let node: ValueSourceNode | undefined = zoned instanceof ValueSourceNode ? zoned : undefined
        while (node) {
            if (node instanceof ColumnNode) {
                // A column keeps its zone in brackets after its date and time (see _appendColumnName)
                return 'rtrim(split_part(' + super._appendColumnName(node.column(), context) + ", '[', 2), ']')"
            }
            if (node instanceof ConstNode) {
                const value: unknown = node.getConstValue()
                if (isZonedDateTimeValue(value)) {
                    return this._zonedTimeZoneSql(context, value.timeZoneId)
                }
                break
            }
            if (node instanceof SqlOperationOfPart2Node && node.operation === '_zonedOfWallClockIn') {
                node = node.value
                continue
            }
            switch (node.operationName()) {
                case '_instantToZoned':
                case '_plainDateTimeToZoned':
                    if (node instanceof SqlOperation1BaseNode || node instanceof SqlOperation2BaseNode) {
                        return this._zonedTimeZoneSql(context, node.value)
                    }
                    break
                case '_zonedAddDuration':
                case '_zonedSubtractDuration':
                case '_zonedAddDurationRejecting':
                case '_zonedSubtractDurationRejecting':
                case '_zonedRoundToDay':
                case '_zonedOperandReference':
                    if (node instanceof ReceiverNode) {
                        node = node.receiver
                        continue
                    }
                    break
                default:
                    break
            }
            if (node instanceof NoopNode) {
                node = node.receiver
                continue
            }
            break
        }
        throw new TsSqlProcessingError(
            { reason: 'UNSUPPORTED_QUERY' },
            'PostgreSQL keeps no time zone with a value: the zone of a zoned date and time is known only where the query computes it, with toZonedDateTimeISO, toZonedDateTime, withTimeZone, a value or its arithmetic',
        )
    }
    /**
     * A time zone where `at time zone` takes it: the name Temporal checked as Temporal writes it, as a text; an offset
     * as an interval (PostgreSQL reads a text like '+05:30' as a POSIX zone, west of UTC); a string of the query as it
     * is (see _pgWallAt)
     */
    protected override _zonedTimeZoneSql(context: SqlBuildContext, value: unknown): string {
        const zone: unknown = value instanceof ConstNode ? value.value : value
        if (typeof zone === 'string') {
            const ZonedDateTime = temporalFor('zonedDateTime').ZonedDateTime
            let id: string
            try {
                id = new ZonedDateTime(0n, zone).timeZoneId
            } catch (error) {
                return this._invalidTimeZone(zone, error)
            }
            return (id.startsWith('+') || id.startsWith('-') ? "interval '" : "'") + id.replaceAll("'", "''") + "'"
        }
        if (value instanceof SqlPart) {
            return this._appendSqlParenthesis(value, context, false)
        }
        return this._invalidTimeZone(zone)
    }
    /** The text of a zone (see _zonedTimeZoneSql): its name, its offset, or the string of the query */
    private _pgZoneText(zone: string): string {
        return zone.startsWith("interval '") ? zone.slice('interval '.length) : zone
    }
    /**
     * The wall clock of a timestamptz in a zone (see _zonedTimeZoneSql). A string of the query is an offset when it
     * starts with its sign, which PostgreSQL reads as a POSIX zone, west of UTC: its sign is inverted
     */
    private _pgWallAt(timestamptz: string, zone: string): string {
        if (zone.startsWith("'") || zone.startsWith("interval '")) {
            return '(' + timestamptz + ' at time zone ' + zone + ')'
        }
        if (this._libraryFunctionsInstalled()) {
            return '(' + timestamptz + ' at time zone tsq_zone(' + zone + '))'
        }
        return '(' + timestamptz + ' at time zone (case when ' + zone + " ~ '^[+-]' then translate(" + zone + ", '+-', '-+') else " + zone + ' end))'
    }
    /**
     * PostgreSQL pulls a subquery up into the query that uses it, writing its value again in each place it is used,
     * unless it has an offset: without it a chain of operations would be planned with an exponential expression
     */
    protected override _zonedComputedOnceFence(): string {
        return ' offset 0'
    }
    protected override _zonedZoneOf(context: SqlBuildContext, zoned: SqlPart, _sql: string): string {
        return this._pgZoneOf(context, zoned)
    }
    protected override _zonedUtcOf(sql: string): string {
        return '(' + sql + " at time zone 'UTC')"
    }
    protected override _zonedWallOf(sql: string, zone: string): string {
        return this._pgWallAt(sql, zone)
    }
    protected override _zonedWallOfUtc(utc: string, zone: string): string {
        return this._pgWallAt('(' + utc + " at time zone 'UTC')", zone)
    }
    protected override _zonedOfUtc(utc: string, _zone: string): string {
        return '(' + utc + ") at time zone 'UTC'"
    }
    /**
     * The duration of a difference, an interval: rounded to the calendar, tsq_duration_round's; of dates, its days.
     * Without rounding, PostgreSQL's own difference of the values: of times, their time apart; of dates and times, their
     * days and time apart (the weeks of an interval are days), as Temporal balances them up to a day or a week, and up to
     * the hours, their seconds apart in an interval of time. Rounded, the microseconds of the whole difference in an
     * interval of time, balanced into days up to a day or a week. An interval of a number that isn't a literal is made of
     * its text: the arithmetic of an interval is of doubles, which keep its microseconds only up to 2^53
     */
    protected override _durationOfDifference(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        if (this._differenceIsRoundedToTheCalendar(d)) {
            return this._durationRoundedToTheCalendar(context, d)
        }
        if (d.fields === 'date') {
            return 'make_interval(days => ' + this._differenceWhole(context, d) + ')'
        }
        if (d.fields === 'yearMonth') {
            // An interval keeps months: its years are 12 of them
            return 'make_interval(months => ' + this._differenceWhole(context, d) + ')'
        }
        const toDays = d.fields === 'timestamp' && (d.difference.largestUnit === 'day' || d.difference.largestUnit === 'week')
        if (!this._differenceIsRounded(d)) {
            const [from, to] = d.difference.negated ? [d.two, d.one] : [d.one, d.two]
            const difference = this._appendSqlParenthesis(to, context, false) + ' - ' + this._appendSqlParenthesis(from, context, false)
            return d.fields === 'time' || toDays ? '(' + difference + ')' : '(extract(epoch from ' + difference + ") || ' seconds')::interval"
        }
        // A step of Temporal's always divides a microsecond or is a multiple of it: the whole is in microseconds
        const interval = '(' + this._differenceWhole(context, d) + " || ' microseconds')::interval"
        return toDays ? 'justify_hours(' + interval + ')' : interval
    }
    /** sign() of an integer is a double precision: an integer, as the other operand */
    protected override _signOf(value: string): string {
        return 'sign(' + value + ')::integer'
    }
    /**
     * The whole difference of two times or dates and times: the microseconds of their difference, an interval, a bigint
     * (PostgreSQL's interval keeps no more), which / divides as integers
     */
    protected override _differenceTotal(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        if (d.fields === 'date' || d.fields === 'yearMonth') {
            return super._differenceTotal(context, d)
        }
        return (
            '(extract(epoch from ' +
            this._appendSqlParenthesis(d.two, context, false) +
            ' - ' +
            this._appendSqlParenthesis(d.one, context, false) +
            ') * 1000000)::bigint'
        )
    }
    protected override _durationRoundOfMonthOperand(context: SqlBuildContext, valueSource: SqlPart): string {
        return "date_trunc('month', " + this._appendSqlForDatePartArgument(valueSource, context) + ')::date'
    }
    override _toPlainYearMonth(context: SqlBuildContext, valueSource: SqlPart): string {
        // The first day of its month, and the days to the reference day
        const day = this._dayOfStoredYearMonths()
        return "date_trunc('month', " + this._appendSqlForDatePartArgument(valueSource, context) + ')::date' + (day === 1 ? '' : ' + ' + (day - 1))
    }
    /** A time and a timestamp keep microseconds */
    protected override _temporalTick(): bigint {
        return 1000n
    }
    /**
     * A time or a date and time rounded, as Temporal's `round`: PostgreSQL's own date_bin, the bins of the step from the
     * midnight of its day (a step divides a day), the value moved by the mode first; a time on a day, and back to a time
     */
    override _roundTemporal(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const fields = this._temporalFieldsOfDurationOperation(typeClass)
        const rounding = plainTemporalRoundingOf(value, fields)
        if (!rounding) {
            return super._roundTemporal(context, valueSource, value, typeClass)
        }
        const sql = this._appendSqlParenthesis(valueSource, context, this._isConstOperand(valueSource))
        if (fields === 'time') {
            const rounded = this._pgRounded("(date '2000-01-01' + " + sql + ')', rounding)
            return rounded === undefined ? sql : 'cast(' + rounded + ' as time)'
        }
        return this._pgRounded(sql, rounding) ?? sql
    }
    /** The instant rounded as Temporal rounds it: its wall clock in UTC (the receiver) rounded from its midnight */
    override _roundInstant(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const rounding = instantRoundingOf(value)
        if (!rounding) {
            return super._roundInstant(context, valueSource, value, typeClass)
        }
        const sql = this._appendSqlParenthesis(valueSource, context, false)
        const rounded = this._pgRounded(sql, rounding)
        return rounded === undefined ? this._instantOfUtc(context, sql) : this._instantOfUtc(context, rounded)
    }
    /**
     * A timestamp rounded to the step in the mode, with date_bin from the midnight of its day: trunc takes its bin; ceil,
     * halfExpand and halfTrunc the bin of the value moved forward by a step less a microsecond, by half a step, or by half
     * a step less a microsecond; halfEven, at half a step, the even bin (the bin of twice the step). Undefined when the step divides a microsecond, the
     * digits a timestamp keeps: nothing to round
     */
    private _pgRounded(timestamp: string, rounding: PlainTemporalRounding): string | undefined {
        if (1000n % rounding.step === 0n) {
            return undefined
        }
        const microseconds = rounding.step / 1000n
        const stride = pgIntervalOfMicroseconds(microseconds)
        const origin = "date_trunc('day', " + timestamp + ')'
        const half = microseconds / 2n
        switch (rounding.mode) {
            case 'trunc':
                return pgBin(stride, timestamp, '', origin)
            case 'ceil':
                return pgBin(stride, timestamp, stride + " - interval '1 microsecond'", origin)
            case 'halfTrunc':
                return pgBin(
                    stride,
                    timestamp,
                    microseconds - half === 1n ? '' : pgIntervalOfMicroseconds(microseconds - half) + " - interval '1 microsecond'",
                    origin,
                )
            case 'halfEven':
                if (microseconds % 2n === 0n && this._libraryFunctionsInstalled()) {
                    // The microseconds since midnight rounded by the function of the library, the value written twice
                    return (
                        '(' +
                        origin +
                        ' + tsq_round_to((extract(epoch from ' +
                        timestamp +
                        ' - ' +
                        origin +
                        ') * 1000000)::bigint, ' +
                        microseconds +
                        ", 'halfEven') * interval '1 microsecond')"
                    )
                }
                if (microseconds % 2n === 0n) {
                    // Exactly half way, the even bin: the bin of twice the step of the value moved half a step
                    return (
                        '(case when ' +
                        timestamp +
                        ' - ' +
                        pgBin(stride, timestamp, '', origin) +
                        ' = ' +
                        pgIntervalOfMicroseconds(half) +
                        ' then ' +
                        pgBin(pgIntervalOfMicroseconds(microseconds * 2n), timestamp, pgIntervalOfMicroseconds(half), origin) +
                        ' else ' +
                        pgBin(stride, timestamp, pgIntervalOfMicroseconds(half), origin) +
                        ' end)'
                    )
                }
                return pgBin(stride, timestamp, pgIntervalOfMicroseconds(half), origin)
            default:
                return pgBin(stride, timestamp, pgIntervalOfMicroseconds(half), origin)
        }
    }
    /*
     * A wall clock taken to its zone: PostgreSQL's own `timestamp at time zone`, which takes the later instant of a wall
     * clock the zone repeats and moves one it skips forward, as Temporal's 'later' (Temporal's 'compatible' takes the
     * earlier one); with the functions of the library (libraryFunctions), tsq_zoned_of_wall, as Temporal disambiguates
     * it. The SQL is the instant, a timestamptz, so the computations of zones of PostgreSQL are written here with it
     */
    /** Whether the functions of the library that compute as Temporal are in the database (`libraryFunctions`) */
    private _pgTemporalFunctions(): boolean {
        return this._libraryFunctionsInstalled()
    }
    /**
     * The instant of a wall clock in a zone (see _zonedTimeZoneSql), with Temporal's disambiguation, or PostgreSQL's
     * without the functions of the library; with a preferred offset, the wall clock with it when the zone gives it back
     * with it ('prefer' of Temporal's option offset)
     */
    private _pgInstantOfWall(wall: string, zone: string, disambiguation: ZonedDisambiguation, preferredOffset: string | undefined): string {
        if (this._pgTemporalFunctions()) {
            return (
                'tsq_zoned_of_wall(' +
                wall +
                ', ' +
                this._pgZoneText(zone) +
                ", '" +
                disambiguation +
                "'" +
                (preferredOffset === undefined ? '' : ', ' + preferredOffset) +
                ')'
            )
        }
        if (disambiguation === 'earlier' || disambiguation === 'reject') {
            throw new TsSqlProcessingError(
                { reason: 'UNSUPPORTED_QUERY' },
                "PostgreSQL takes a wall clock its zone repeats as the later instant, and one it skips moved forward: the disambiguation '" +
                    disambiguation +
                    "' needs the functions of the library (libraryFunctions: 'installed')",
            )
        }
        if (preferredOffset === undefined) {
            return this._pgWallAt(wall, zone)
        }
        // The wall clock is used three times: computed once unless it is a name
        const simple = /^[\w."]+$/.test(wall)
        const w = simple ? wall : 'tsq_w.w'
        const withOffset = '((' + w + ' - ' + preferredOffset + ") at time zone 'UTC')"
        const sql = 'case when ' + this._pgWallAt(withOffset, zone) + ' = ' + w + ' then ' + withOffset + ' else ' + this._pgWallAt(w, zone) + ' end'
        return simple ? sql : '(select ' + sql + ' from (select ' + wall + ' as w offset 0) tsq_w)'
    }
    /** The instant of the start of the day of a zoned date and time in its zone, or of the next day: its midnight, as 'compatible' takes it */
    private _pgStartOfDay(zoned: string, zone: string, nextDay: boolean): string {
        return this._pgInstantOfWall('(' + this._zonedMidnightOf(this._pgWallAt(zoned, zone), nextDay) + ')', zone, 'compatible', undefined)
    }
    override _plainDateTimeToZoned(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, _typeClass: DataTypeClass): string {
        const wall = this._appendSqlParenthesis(valueSource, context, this._isConstOperand(valueSource))
        const zone = this._isComputedZonedOperand(value) ? 'tsq_z.z' : this._zonedTimeZoneSql(context, value)
        return this._zonedComputedOnce(
            context,
            this._pgInstantOfWall(wall, zone, operationOptionOf('_plainDateTimeToZoned', value2), undefined),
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
        const zone = this._pgZoneOf(context, value)
        const wall = this._appendSqlParenthesis(valueSource, context, false)
        let offset: string | undefined
        if (interpretation.offset === 'prefer') {
            offset =
                interpretation.offsetNanoseconds === undefined
                    ? '(' + this._pgWallAt(zoned, zone) + ' - ' + this._zonedUtcOf(zoned) + ')'
                    : this._zonedSecondsInterval(secondsOfNanosecondsText(interpretation.offsetNanoseconds))
        }
        return this._zonedComputedOnce(context, this._pgInstantOfWall(wall, zone, interpretation.disambiguation, offset), value, 'x')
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
                this._pgZonedArgument(context, valueSource) +
                ', ' +
                this._pgZoneText(this._pgZoneOf(context, valueSource)) +
                ', ' +
                (parts.months ?? '0') +
                ', ' +
                (parts.days ?? '0') +
                ', ' +
                (reject ? '1' : '0') +
                ')'
            return this._zonedComputedOnce(context, parts.seconds === undefined ? added : '(' + added + ' + ' + parts.seconds + ')', undefined, 'x', value, 'd')
        }
        // The value is used once, unless a duration of the query may have no date (then it is computed once)
        const named = parts.hasDate !== undefined
        const zoned = named ? this._zonedOperandSql(context, valueSource, 'x') : this._pgZonedSql(context, valueSource)
        const zone = this._pgZoneOf(context, valueSource)
        let result = zoned
        if (parts.months !== undefined || parts.days !== undefined) {
            const added = this._zonedWallPlusDate(context, this._pgWallAt(zoned, zone), parts.months, parts.days, reject)
            const rezoned = this._pgInstantOfWall(added, zone, 'compatible', undefined)
            result = parts.hasDate === undefined ? rezoned : '(case when ' + parts.hasDate + ' then ' + rezoned + ' else ' + zoned + ' end)'
        }
        if (parts.seconds !== undefined) {
            result = '(' + result + ' + ' + parts.seconds + ')'
        }
        return named ? this._zonedComputedOnce(context, result, valueSource, 'x', value, 'd') : result
    }
    /** The hours from the start of its day to the start of the next one, in its zone: Temporal's `hoursInDay` */
    override _zonedHoursInDay(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._libraryFunctionsInstalled()) {
            return 'tsq_zoned_hours_in_day(' + this._pgZonedArgument(context, valueSource) + ', ' + this._pgZoneText(this._pgZoneOf(context, valueSource)) + ')'
        }
        const zoned = this._zonedOperandSql(context, valueSource, 'x')
        const zone = this._pgZoneOf(context, valueSource)
        const hours = this._zonedHoursOf(this._pgStartOfDay(zoned, zone, true) + ' - ' + this._pgStartOfDay(zoned, zone, false))
        return this._zonedComputedOnce(context, hours, valueSource, 'x')
    }
    /** Rounded to a day, as Temporal's `round('day')`: the start of its day or of the next one in its zone, the nearer one by the length of the day */
    override _zonedRoundToDay(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        const mode = expectPlainTemporalRoundingMode(value)
        if (this._libraryFunctionsInstalled()) {
            return (
                'tsq_zoned_round_day(' +
                this._pgZonedArgument(context, valueSource) +
                ', ' +
                this._pgZoneText(this._pgZoneOf(context, valueSource)) +
                ", '" +
                mode +
                "')"
            )
        }
        const zoned = this._zonedOperandSql(context, valueSource, 'x')
        const zone = this._pgZoneOf(context, valueSource)
        const start = this._pgStartOfDay(zoned, zone, false)
        let rounded: string
        switch (mode) {
            case 'trunc':
                rounded = start
                break
            case 'ceil':
                rounded = '(case when ' + zoned + ' = ' + start + ' then ' + start + ' else ' + this._pgStartOfDay(zoned, zone, true) + ' end)'
                break
            default: {
                // halfTrunc, and halfEven, whose even multiple is the start of the day (no day from it), take the start at the half
                const end = this._pgStartOfDay(zoned, zone, true)
                const comparison = mode === 'halfExpand' ? ' >= ' : ' > '
                rounded = '(case when (' + zoned + ' - ' + start + ') * 2' + comparison + end + ' - ' + start + ' then ' + end + ' else ' + start + ' end)'
            }
        }
        return this._zonedComputedOnce(context, rounded, valueSource, 'x')
    }
    protected override _zonedSecondsInterval(seconds: string): string {
        return 'make_interval(secs => ' + seconds + ')'
    }
    protected override _zonedMidnightOf(wall: string, nextDay: boolean): string {
        return "date_trunc('day', " + wall + ')' + (nextDay ? " + interval '1 day'" : '')
    }
    protected override _zonedHoursOf(interval: string): string {
        return '(extract(epoch from ' + interval + ') / 3600)::float8'
    }
    /** A wall clock plus the months (the day kept in the month, as PostgreSQL adds them, or rejected) and the days of a duration */
    protected override _zonedWallPlusDate(
        context: SqlBuildContext,
        wall: string,
        months: string | undefined,
        days: string | undefined,
        reject: boolean,
    ): string {
        let added =
            wall +
            ' + make_interval(' +
            (months === undefined ? '' : 'months => ' + months + (days === undefined ? '' : ', ')) +
            (days === undefined ? '' : 'days => ' + days) +
            ')'
        if (reject && months !== undefined) {
            // The day of the value in the month reached, checked, minus the day of the value: no day
            const monthIndex = '(extract(year from ' + wall + ')::integer * 12 + extract(month from ' + wall + ')::integer - 1 + ' + months + ')'
            const checkedDay = this._validDayOrError(
                context,
                this._truncatedDivision(monthIndex, '12'),
                this._integerRemainder(monthIndex, '12') + ' + 1',
                'extract(day from ' + wall + ')::integer',
            )
            added = this._shiftDays(context, added, '(' + checkedDay + ' - extract(day from ' + wall + ')::integer)', 'timestamp')
        }
        return '(' + added + ')'
    }
    /**
     * The parts of a duration (multiplied by sign) a zoned date and time adds (see ZonedDurationPartsSql): an interval
     * keeps its months, its days and its time apart, so 28 hours are a time, as in Temporal
     */
    protected override _zonedDurationParts(context: SqlBuildContext, value: unknown, sign: 1 | -1): ZonedDurationPartsSql | undefined {
        const int = registeredDataType('int')
        if (!(value instanceof ValueSourceNode)) {
            const parts = this._constantDurationParts(value, registeredDataType('zonedDateTime'), 'timestamp', sign)
            if (isZeroDuration(parts)) {
                return undefined
            }
            return {
                months: parts.months === 0 ? undefined : this._appendValue(parts.months, context, int, false),
                days: parts.days === 0 ? undefined : this._appendValue(parts.days, context, int, false),
                seconds:
                    parts.seconds === 0 && parts.nanoseconds === 0
                        ? undefined
                        : this._appendValue(
                              durationOfParts({ months: 0, days: 0, seconds: parts.seconds, nanoseconds: parts.nanoseconds }, 'duration'),
                              context,
                              registeredDataType('duration'),
                              true,
                          ),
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
                        : parts.nanoseconds + ' / 1000000000.0'
                    : parts.nanoseconds === undefined
                      ? parts.seconds
                      : parts.seconds + ' + ' + parts.nanoseconds + ' / 1000000000.0'
            if (parts.months === undefined && parts.days === undefined && time === undefined) {
                return undefined
            }
            return {
                months: parts.months,
                days: parts.days,
                seconds: time === undefined ? undefined : 'make_interval(secs => ' + time + ')',
                hasDate: parts.hasDate,
            }
        }
        const sql = this._isComputedZonedOperand(duration) ? 'tsq_z.d' : this._appendSqlParenthesis(duration, context, false)
        const negative = sign < 0 ? '-' : ''
        if (this._isDurationKeptAsText(duration)) {
            const months = this._durationPartFunctionName() + '(' + sql + ", 'M')::integer"
            const days = this._durationPartFunctionName() + '(' + sql + ", 'D')::integer"
            const seconds =
                'make_interval(secs => ' +
                negative +
                this._durationPartFunctionName() +
                '(' +
                sql +
                ", 'S') + " +
                negative +
                this._durationPartFunctionName() +
                '(' +
                sql +
                ", 'N') / 1000000000.0)"
            return { months: negative + months, days: negative + days, seconds, hasDate: months + ' <> 0 or ' + days + ' <> 0' }
        }
        const months = '(extract(year from ' + sql + ') * 12 + extract(month from ' + sql + '))::integer'
        const days = 'extract(day from ' + sql + ')::integer'
        return {
            months: negative + months,
            days: negative + days,
            seconds: negative + '(' + sql + " - date_trunc('day', " + sql + '))',
            hasDate: months + ' <> 0 or ' + days + ' <> 0',
        }
    }
    protected override _datePlusDurationMonths(context: SqlBuildContext, valueSource: SqlPart, duration: SqlPart, sign: 1 | -1): string {
        if (this._isDurationKeptAsText(duration) || durationFieldsOf(duration)) {
            return super._datePlusDurationMonths(context, valueSource, duration, sign)
        }
        // An interval that is its months (else the query fails): added as it is, the day kept in the month
        return (
            'cast(' +
            this._appendSqlParenthesis(valueSource, context, false) +
            (sign < 0 ? ' - ' : ' + ') +
            this._appendSqlParenthesis(duration, context, false) +
            ' as date)'
        )
    }
    protected override _durationIntervalAsText(context: SqlBuildContext, valueSource: SqlPart): string {
        if (durationFieldsOf(valueSource)) {
            // The text of its fields, as given, as the library writes a duration it sends (an interval would balance its time)
            return super._durationOfFields(context, valueSource)
        }
        // The text the library writes for a duration it sends, of the function of the library
        return 'tsq_interval_text(' + this._appendSql(valueSource, context, false) + ')'
    }
    /** A duration of fields of the query, an interval of them; an error of the query when they have different signs */
    override _durationOfFields(context: SqlBuildContext, valueSource: SqlPart): string {
        const fields = durationFieldsOf(valueSource)!
        let interval = ''
        interval = this._makeIntervalArgument(context, interval, 'years', fields.years)
        interval = this._makeIntervalArgument(context, interval, 'months', fields.months)
        interval = this._makeIntervalArgument(context, interval, 'weeks', fields.weeks)
        interval = this._makeIntervalArgument(context, interval, 'days', fields.days)
        interval = this._makeIntervalArgument(context, interval, 'hours', fields.hours)
        interval = this._makeIntervalArgument(context, interval, 'mins', fields.minutes)
        const seconds = this._durationSecondsOfFields(context, fields)
        if (seconds !== undefined) {
            interval += (interval === '' ? '' : ', ') + 'secs => ' + seconds
        }
        const value = 'make_interval(' + interval + ')'
        const condition = this._signOfDurationFieldsCondition(context, fields)
        return condition === undefined ? value : this._valueOrErrorWhen(context, value, condition, 'timestamp')
    }
    /** The arguments of make_interval given plus the one of a field, when it is given */
    private _makeIntervalArgument(context: SqlBuildContext, interval: string, name: string, field: unknown): string {
        if (field === undefined) {
            return interval
        }
        return (interval === '' ? '' : interval + ', ') + name + ' => ' + this._durationFieldArgument(context, field)
    }
    /** The seconds with their fraction of the fields of a duration, a double; undefined when none is given */
    private _durationSecondsOfFields(
        context: SqlBuildContext,
        fields: { readonly seconds?: unknown; readonly milliseconds?: unknown; readonly microseconds?: unknown; readonly nanoseconds?: unknown },
    ): string | undefined {
        let seconds = fields.seconds === undefined ? '' : this._durationFieldArgument(context, fields.seconds)
        if (fields.milliseconds !== undefined) {
            seconds += (seconds === '' ? '' : ' + ') + this._durationFieldArgument(context, fields.milliseconds) + ' / 1000.0'
        }
        if (fields.microseconds !== undefined) {
            seconds += (seconds === '' ? '' : ' + ') + this._durationFieldArgument(context, fields.microseconds) + ' / 1000000.0'
        }
        if (fields.nanoseconds !== undefined) {
            seconds += (seconds === '' ? '' : ' + ') + this._durationFieldArgument(context, fields.nanoseconds) + ' / 1000000000.0'
        }
        return seconds === '' ? undefined : seconds
    }
    protected override _durationTextAsInterval(context: SqlBuildContext, valueSource: SqlPart, _column: SqlPart): string {
        // The interval of its parts, each with its sign (PostgreSQL reads no sign before the P of an ISO 8601 text)
        return (
            'make_interval(months => ' +
            this._durationTextPart(context, valueSource, 'M') +
            '::integer, days => ' +
            this._durationTextPart(context, valueSource, 'D') +
            '::integer, secs => ' +
            this._durationTextPart(context, valueSource, 'S') +
            ' + ' +
            this._durationTextPart(context, valueSource, 'N') +
            ' / 1000000000.0)'
        )
    }
    /** The SQL of a zoned date and time, its instant: a value with its type (a timestamptz) */
    private _pgZonedSql(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendSqlParenthesis(valueSource, context, this._isConstOperand(valueSource))
    }
    /** The instant of a zoned date and time as an argument of a function: without a parenthesis */
    private _pgZonedArgument(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendSql(valueSource, context, this._isConstOperand(valueSource))
    }
    /** A zoned date and time is its instant, a timestamptz */
    override _zonedToInstant(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._pgZonedSql(context, valueSource)
    }
    override _zonedToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._pgWallAt(this._pgZonedSql(context, valueSource), this._pgZoneOf(context, valueSource))
    }
    /** The name of its zone: a name given, as Temporal writes it; a string of the query, as it is */
    override _zonedTimeZoneId(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._pgZoneText(this._pgZoneOf(context, valueSource))
    }
    /** Its offset at its instant, as Temporal writes it: `+01:00`, with its seconds when it has them (`-00:14:44`) */
    override _zonedOffset(context: SqlBuildContext, valueSource: SqlPart): string {
        const zone = this._pgZoneOf(context, valueSource)
        if (this._libraryFunctionsInstalled()) {
            return 'tsq_zoned_offset(' + this._pgZonedArgument(context, valueSource) + ', ' + this._pgZoneText(zone) + ')'
        }
        const zoned = this._pgZonedSql(context, valueSource)
        let result =
            "(select case when o.s < 0 then '-' else '+' end || lpad((abs(o.s) / 3600)::text, 2, '0') || ':' || lpad((abs(o.s) / 60 % 60)::text, 2, '0')"
        result += " || case when abs(o.s) % 60 <> 0 then ':' || lpad((abs(o.s) % 60)::text, 2, '0') else '' end"
        return result + ' from (select extract(epoch from ' + this._pgWallAt(zoned, zone) + ' - ' + this._zonedUtcOf(zoned) + ')::integer as s) o)'
    }
    override _zonedOffsetNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        const zoned = this._pgZonedSql(context, valueSource)
        return (
            '(extract(epoch from ' + this._pgWallAt(zoned, this._pgZoneOf(context, valueSource)) + ' - ' + this._zonedUtcOf(zoned) + ') * 1000000000)::bigint'
        )
    }
    /** The instant in a zone: the instant itself, a timestamptz; the zone is the one of the query (see _pgZoneOf) */
    override _instantToZoned(context: SqlBuildContext, valueSource: SqlPart, _value: unknown, _typeClass: DataTypeClass): string {
        const sql = this._appendSql(valueSource, context, this._isConstOperand(valueSource))
        // A parameter with its type, and the instant of a zoned date and time, are already a timestamptz
        if (/^\$\d+::timestamptz$/.test(sql) || (valueSource instanceof ValueSourceNode && valueSource.operationName() === '_zonedToInstant')) {
            return sql
        }
        return (/^(?:[\w."]+|\$\d+)$/.test(sql) ? sql : '(' + sql + ')') + '::timestamptz'
    }
    override _zonedInUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._zonedUtcOf(this._pgZonedSql(context, valueSource))
    }
    /**
     * The duration from one zoned date and time to another in days or larger units, as Temporal's `until` (or `since`),
     * with the function of the library tsq_zoned_until, which receives the instant and the zone of each one
     */
    override _zonedUntil(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, _typeClass: DataTypeClass): string {
        return this._pgZonedDifference(context, valueSource, value, value2, false)
    }
    override _zonedSince(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, _typeClass: DataTypeClass): string {
        return this._pgZonedDifference(context, valueSource, value, value2, true)
    }
    private _pgZonedDifference(context: SqlBuildContext, valueSource: SqlPart, other: SqlPart, options: unknown, since: boolean): string {
        const difference = plainTemporalDifferenceOf(options, 'timestamp', since, 'hour')
        if (!difference) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: options, typeName: 'duration' },
                'Invalid options of ' + (since ? 'since' : 'until') + ': ' + valueForMessage(options),
            )
        }
        let result = 'tsq_zoned_until(' + this._pgZonedArgument(context, valueSource) + ', ' + this._pgZoneText(this._pgZoneOf(context, valueSource)) + ', '
        result += this._pgZonedArgument(context, other) + ', ' + this._pgZoneText(this._pgZoneOf(context, other)) + ', '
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
     * A zoned date and time leaves the database as the text Temporal reads: its instant in UTC with all its digits and
     * its era, and its zone in brackets (null for a null instant: PostgreSQL concatenates a null as a null)
     */
    protected override _appendResultColumnProjectionOfValueSource(value: AnyValueSource, sql: string, context: SqlBuildContext): string {
        if (isZonedDateTimeClass(classOf(asNodeValueSource(value)))) {
            if (sql === '') {
                // Only whether the column is converted is asked
                return 'zonedDateTime'
            }
            return this._pgZonedText(value, sql, this._pgZoneText(this._pgZoneOf(context, nodeOf(value))))
        }
        return super._appendResultColumnProjectionOfValueSource(value, sql, context)
    }
    /**
     * The parts of an interval for tsq_duration_add: the function of PostgreSQL returns an interval, so of the largest
     * field it only tells the years and months (rejected), the days and the time apart
     */
    protected override _plusDurationFunction(fields: 'date' | 'time' | 'timestamp' | 'instant', duration: SqlPart): string | undefined {
        // An interval added to a date or an instant, which take its parts or check them: read once by the function
        if (this._isDurationKeptAsText(duration)) {
            return undefined
        }
        return fields === 'date' ? 'tsq_date_plus_duration' : fields === 'instant' ? 'tsq_instant_plus_duration' : undefined
    }
    protected override _durationTextLiteral(text: string): string {
        // A text, not an interval: tsq_duration_sum and tsq_duration_total_of take either
        return "'" + text + "'::text"
    }
    protected override _durationPartsForSum(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isDurationKeptAsText(valueSource)) {
            return super._durationPartsForSum(context, valueSource)
        }
        const interval = this._appendSqlParenthesis(valueSource, context, false)
        let result =
            'case when extract(year from ' +
            interval +
            ') <> 0 or extract(month from ' +
            interval +
            ') <> 0 then 1 when extract(day from ' +
            interval +
            ') <> 0 then 3 else 4 end, '
        result +=
            'cast(extract(day from ' +
            interval +
            ') as bigint), cast(extract(hour from ' +
            interval +
            ') * 3600 + extract(minute from ' +
            interval +
            ') * 60 + trunc(extract(second from ' +
            interval +
            ')) as bigint), '
        return result + 'cast(extract(microseconds from ' + interval + ') as bigint) % 1000000 * 1000'
    }
    private _pgZonedText(_value: AnyValueSource, sql: string, zone: string): string {
        const instant = /^(?:[\w."]+|\$\d+(?:::timestamptz)?)$/.test(sql) || isWholeBetweenParentheses(sql) ? sql : '(' + sql + ')'
        const bracketed = zone.startsWith("'") ? "'[" + zone.slice(1, -1) + "]'" : "'[' || " + zone + " || ']'"
        return 'to_char(' + instant + ' at time zone \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.US"Z" BC\') || ' + bracketed
    }
    /**
     * A zoned date and time inside the JSON of an aggregated array is the text of the result column (see
     * _appendResultColumnProjection), with its zone: one known when the query is built, or the one of the text of a column
     * where the aggregate reads the column itself (not over the select that orders, limits or makes distinct its values,
     * a_N_, where the text of the column isn't)
     */
    protected override _appendAggregatedArrayValueProjection(value: AnyValueSource, sql: string, context?: SqlBuildContext): string {
        if (!isValueSource(value) || !isZonedDateTimeClass(classOf(asNodeValueSource(value)))) {
            return super._appendAggregatedArrayValueProjection(value, sql, context)
        }
        if (sql === '' || !context) {
            // Only whether the value is converted is asked
            return 'zonedDateTime'
        }
        const zone = this._pgZoneText(this._pgZoneOf(context, nodeOf(value)))
        if (!zone.startsWith("'") && !zone.startsWith("interval '") && /^a_\d+_\./.test(sql)) {
            throw new TsSqlProcessingError(
                { reason: 'UNSUPPORTED_QUERY' },
                "PostgreSQL keeps no time zone with a value: a zoned date and time whose zone is the one of the text of a column can't be in an aggregated array with distinct, an order by, a limit or an offset",
            )
        }
        return this._pgZonedText(value, sql, zone)
    }
    protected override _supportDatabaseOutsideUtc(): boolean {
        return true
    }
    /**
     * The wall clock in UTC of an instant: with a databaseTimeZone other than UTC, its timestamptz (a value without zone
     * completed with the session) at time zone 'UTC'
     */
    override _instantInUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendSqlForDatePartArgument(valueSource, context)
    }
    protected override _instantOfUtc(_context: SqlBuildContext, sql: string): string {
        return this._isDatabaseOutsideUtc() ? '(' + sql + ") at time zone 'UTC'" : sql
    }
    /**
     * With a databaseTimeZone other than UTC, the date functions of a localDateTime or a localTime give the parts in
     * UTC of its instant, which the database completes with its session (see postgreSqlZonedValueSql)
     */
    protected override _appendSqlForDatePartArgument(valueSource: SqlPart, context: SqlBuildContext): string {
        const sql = super._appendSqlForDatePartArgument(valueSource, context)
        if (!this._isDatabaseOutsideUtc() || !(valueSource instanceof ValueSourceNode)) {
            return sql
        }
        const nodeValueSource = valueSource.valueSource
        const zoned = postgreSqlZonedValueSql(sql, classOf(nodeValueSource), this.connectionConfiguration.dateToConvertTimesBetweenZones)
        return zoned ? '(' + zoned + " at time zone 'UTC')" : sql
    }
}

/**
 * The instant of a localDateTime, a localTime or an instant of a database outside UTC, as a timestamptz the database completes with
 * the zone of its session (the zone of the database): `<sql>::timestamptz`, a no-op on a timestamptz; a localTime on
 * the day of the dateToConvertTimesBetweenZones, `(date '1972-01-01' + <sql>)::timestamptz` or `(current_date + <sql>)…`.
 * Undefined for any other type.
 */
export function postgreSqlZonedValueSql(sql: string, typeClass: DataTypeClass, dateToConvertTimesBetweenZones: string | undefined): string | undefined {
    if (isPlainTemporalClass(typeClass) || isZonedDateTimeClass(typeClass)) {
        // A Temporal value without zone is a wall clock: nothing completes it; a zoned date and time is a timestamptz
        return undefined
    }
    const fields = temporalFieldsOf(typeClass)
    if (fields === 'timestamp') {
        // A parameter of a database outside UTC is already a timestamptz
        if (/^\$\d+::timestamptz$/.test(sql)) {
            return sql
        }
        // A column, a qualified one, or a parameter, needs no parenthesis
        return (/^(?:[\w."]+|\$\d+)$/.test(sql) ? sql : '(' + sql + ')') + '::timestamptz'
    }
    if (fields === 'time') {
        const day = dateToConvertTimesBetweenZones === 'today' ? 'current_date' : "date '" + (dateToConvertTimesBetweenZones ?? '1972-01-01') + "'"
        return '(' + day + ' + ' + sql + ')::timestamptz'
    }
    return undefined
}

const intervalUnits = [
    ['day', 86400000000n],
    ['hours', 3600000000n],
    ['minutes', 60000000n],
    ['seconds', 1000000n],
    ['milliseconds', 1000n],
] as const

/** An interval of a number of microseconds, in the largest unit that holds them whole */
function pgIntervalOfMicroseconds(microseconds: bigint): string {
    for (let i = 0, length = intervalUnits.length; i < length; i++) {
        const unit = intervalUnits[i]![0]
        const size = intervalUnits[i]![1]
        if (microseconds % size === 0n) {
            return "interval '" + microseconds / size + ' ' + (unit === 'day' ? (microseconds === size ? 'day' : 'days') : unit) + "'"
        }
    }
    return "interval '" + microseconds + " microseconds'"
}

/** The bin of the stride from the origin of a timestamp moved forward by a number of microseconds */
function pgBin(stride: string, timestamp: string, moved: string, origin: string): string {
    return 'date_bin(' + stride + ', ' + timestamp + (moved === '' ? '' : ' + ' + moved) + ', ' + origin + ')'
}

/** Whether the SQL is all between one pair of parentheses, the first and the last characters (outside quotes) */
function isWholeBetweenParentheses(sql: string): boolean {
    if (sql[0] !== '(' || sql[sql.length - 1] !== ')') {
        return false
    }
    let depth = 0
    let quote = ''
    for (let i = 0; i < sql.length; i++) {
        const character = sql[i]!
        if (quote !== '') {
            if (character === quote) {
                quote = ''
            }
        } else if (character === "'" || character === '"') {
            quote = character
        } else if (character === '(') {
            depth++
        } else if (character === ')') {
            depth--
            if (depth === 0) {
                return i === sql.length - 1
            }
        }
    }
    return false
}

/**
 * Whether the name in lower case is another text: it has an ASCII letter in upper case, or another character that
 * changes. toLowerCase, not toLocaleLowerCase: PostgreSQL's folding doesn't depend on the locale of the process
 */
function changesInLowerCase(name: string): boolean {
    for (let i = 0, length = name.length; i < length; i++) {
        const code = name.charCodeAt(i)
        if (code >= 65 && code <= 90) {
            return true
        }
        if (code >= 128) {
            return name.toLowerCase() !== name
        }
    }
    return false
}
