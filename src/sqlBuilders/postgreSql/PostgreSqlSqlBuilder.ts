import { generatedName } from '../../tables/generatedNames.js'
import { durationFieldsOf } from '../../nodes/durationOfFields.js'
import { isPlainTemporalClass } from '../../queryRunners/plainTemporalValues.js'
import type { SelectColumnSql, SqlBuildContext } from '../SqlBuildContext.js'
import type { ProjectedSqlForm } from '../TypeAdapterContextImpl.js'
import type { InsertData, SelectData, SqlOperation, UpdateData, WithValuesData } from '../SqlBuilder.js'
import type { DataTypeClass } from '../../typeSystem/dataTypeClass.js'
import { AbstractSqlBuilder } from '../AbstractSqlBuilder.js'
import { isNamedInTheQuery } from '../namedInTheQuery.js'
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
import { typedConstOf, ConstNode, isConstNode, isConstOfAValue } from '../../nodes/constants.js'
import { isZonedDateTimeValue } from '../../values/temporal/instantValues.js'
import { zonedDateTimeText } from '../../values/temporal/plainDateTimeText.js'
import { temporalFor } from '../../values/temporal/temporal.js'
import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import { durationOfParts, isZeroDuration } from '../../values/temporal/durationValues.js'
import { plainTemporalDifferenceOf } from '../../typeSystem/temporalOptions/plainTemporalDifference.js'
import { classOf, typeAdapterOf } from '../../nodes/adaptedTypeClass.js'
import { registeredDataType } from '../../typeSystem/dataTypeRegistry.js'
import { arithmeticOperandClassOf } from '../../typeSystem/dataTypeClasses.js'
import { tableOrViewImplOf } from '../../tables/TableOrViewImpl.js'
import { SqlPart } from '../../nodes/queryPart.js'
import { impl } from '../../nodes/impl.js'
import { isValueSource } from '../../nodes/valueSourceRoot.js'
import type { database } from '../../vocabulary/marks.js'
import { valueForMessage } from '../../errors/valueForMessage.js'
import { propertyOf } from '../../objects/plainObjects.js'
import { fitsInPostgreSqlIdentifier } from '../../queryRunners/postgreSql/postgreSqlIdentifiers.js'

// A run of the characters of a name without quotes, with the dots between the parts of a name: `#` and `@` are
// operators, a part that starts with `$` is a parameter or opens a text quoted with dollars (`$$`), and one that starts
// with `U&` is quoted with unicode escapes
const unquotedNameRun = /(?:(?![Uu]&)[\p{L}\p{M}\p{N}_][\p{L}\p{M}\p{N}_$]*|\.)+/uy
// The `UESCAPE '<character>'` after a `U&"..."`: not a backslash, which escapes the quote of the text when
// standard_conforming_strings is off
const unicodeEscapeClause = /[ \t\n\r\f]+uescape[ \t\n\r\f]+'[^0-9a-f+'"\\ \t\n\r\f]'/iuy

function readsATableNamedOld(query: UpdateData): boolean {
    if (isNamedInTheQuery(query.table, 'old')) {
        return true
    }
    const froms = query.froms
    if (froms) {
        for (let i = 0, length = froms.length; i < length; i++) {
            if (isNamedInTheQuery(froms[i]!, 'old')) {
                return true
            }
        }
    }
    const joins = query.joins
    if (joins) {
        for (let i = 0, length = joins.length; i < length; i++) {
            if (isNamedInTheQuery(joins[i]!.tableOrView, 'old')) {
                return true
            }
        }
    }
    return false
}

export class PostgreSqlSqlBuilder extends AbstractSqlBuilder {
    declare [database]: 'postgreSql'
    protected override appendGroupBySelectColumn(
        _entry: AnyValueSource,
        selectColumn: SelectColumnSql,
        _context: SqlBuildContext,
        _isOutermostQuery: boolean,
    ): string {
        // The same SQL as the select list: a numbered placeholder ($1) can be repeated, and it is the same expression
        return selectColumn.sql
    }
    override isReservedKeyword(word: string): boolean {
        return isPostgreSqlReservedWord(word)
    }
    protected override unquotedNameRunPattern(): RegExp {
        return unquotedNameRun
    }
    // `U&"..."` quotes a name with unicode escapes (`U&"d\0061t"`), with its `UESCAPE`
    protected override endOfQuotedNamePartOfDialect(identifier: string, i: number, alternativeQuotes: boolean): number {
        const end = super.endOfQuotedNamePartOfDialect(identifier, i, alternativeQuotes)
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
    override cbrt(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cbrt(' + this.appendSql(valueSource, context, false) + ')'
    }
    protected override usesUpdateOldValueInFrom(): boolean {
        // From PostgreSQL 18 the returning reads the values before the update with `old.`
        return this.connectionConfiguration.compatibilityVersion < 18_000_000
    }
    protected override appendRawColumnName(column: DBColumn, context: SqlBuildContext): string {
        // From 18 a column of `oldValues()` is `old.col` in the returning; a bare column there is the new value
        if (this.connectionConfiguration.compatibilityVersion >= 18_000_000) {
            const nodeColumn = asDBColumnValueSource(column)
            const tableOrView = nodeColumn[impl].tableOrView
            if (tableOrViewImplOf(tableOrView).oldValues) {
                const alias = context.forceAliasFor === tableOrView && context.forceAliasAs ? context.forceAliasAs : 'old'
                return alias + '.' + this.escapedColumnName(nodeColumn)
            }
        }
        return super.appendRawColumnName(column, context)
    }
    protected override buildUpdateReturning(query: UpdateData, context: SqlBuildContext): string {
        const oldValues = query.oldValues
        if (!oldValues || this.usesUpdateOldValueInFrom() || !readsATableNamedOld(query)) {
            return super.buildUpdateReturning(query, context)
        }
        // `old.` would be that table: the row before the update is named with an alias
        const oldForceAliasFor = context.forceAliasFor
        const oldForceAliasAs = context.forceAliasAs
        context.forceAliasFor = oldValues
        context.forceAliasAs = generatedName('old')
        const result = super.buildUpdateReturning(query, context)
        context.forceAliasFor = oldForceAliasFor
        context.forceAliasAs = oldForceAliasAs
        return result
    }
    protected override returningKeyword(context: SqlBuildContext): string {
        const oldValues = context.forceAliasFor
        if (oldValues && tableOrViewImplOf(oldValues).oldValues && !this.usesUpdateOldValueInFrom()) {
            return ' returning with (old as ' + context.forceAliasAs + ') '
        }
        return super.returningKeyword(context)
    }
    protected override aliasOfTheTargetOfAnUpsert(query: InsertData): string | undefined {
        return isNamedInTheQuery(query.table, 'excluded') ? generatedName('target') : undefined
    }
    protected override quoteColumnAliasToKeepItsCase(): boolean {
        return true
    }
    protected override appendColumnAliasKeepingItsCase(name: string): string {
        name = this.resultColumnKey(name)
        if (changesInLowerCase(name)) {
            return this.forceAsIdentifier(name)
        }
        return this.escape(name, true)
    }
    /*
     * PostgreSQL keeps the first 63 bytes of an identifier and silently drops the rest, so the column of a long path
     * wouldn't be found in the row. A long alias is written as its beginning and a hash of the whole name.
     */
    override resultColumnKey(name: string): string {
        if (fitsInPostgreSqlIdentifier(name)) {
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
    protected override appendColumnValue(value: AnyValueSource, context: SqlBuildContext, isOutermostQuery: boolean): string {
        const nodeValueSource = asNodeValueSource(value)
        if (nodeValueSource.isConstValue()) {
            return this.appendSql(nodeOf(value), context, true)
        }
        return super.appendColumnValue(value, context, isOutermostQuery)
    }
    override typedOperand(operand: SqlPart, operation: keyof SqlOperation | undefined, otherOperand?: unknown, otherOperand2?: unknown): SqlPart {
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
        if (!isConstNode(operand)) {
            return operand
        }
        if (operation !== undefined) {
            // An aggregated array (`json_agg($1)`, `json_build_object('a', $1)`) has no operation and always needs it
            if (
                sqlFamilyOf(classOf(nodeOperand)) === 'character string' ||
                !this.operationNeedsTypedConstant(operation, operand, classOf(nodeOperand), otherOperand)
            ) {
                return operand
            }
        }
        if (this.isTypedOperand(otherOperand) || this.isTypedOperand(otherOperand2)) {
            return operand
        }
        return nodeOf(typedConstOf(nodeOperand))
    }
    /** `current_time` and `current_timestamp` have a zone, and a Temporal value without zone isn't compared with them */
    override currentPlainTime(_context: SqlBuildContext): string {
        return 'localtime'
    }
    override currentPlainDateTime(_context: SqlBuildContext): string {
        return 'localtimestamp'
    }
    protected override typesTemporalConsts(): boolean {
        // The parts of a const are taken with extract, and two dates subtracted: they need its type
        return true
    }
    protected override integerOfBigint(sql: string): string {
        return 'cast(' + sql + ' as integer)'
    }
    private operationNeedsTypedConstant(operation: keyof SqlOperation, operand: unknown, typeClass: DataTypeClass, otherOperand: unknown): boolean {
        switch (operation) {
            case 'add':
            case 'subtract':
            case 'multiply':
            case 'lessThan':
            case 'greaterThan':
            case 'lessOrEqual':
            case 'greaterOrEqual':
            case 'between':
            case 'notBetween':
            case 'minimumBetweenTwoValues':
            case 'maximumBetweenTwoValues':
            case 'valueWhenNull':
            case 'nullIfValue':
            case 'count':
            case 'countDistinct':
            case 'max':
            case 'min':
            case 'sum':
            case 'sumDistinct':
            case 'average':
            case 'averageDistinct':
            case 'anyValue':
            // The parts of a const are taken with extract, which needs its type
            case 'withFields':
            case 'withFieldsRejecting':
            case 'addDurationRejecting':
            case 'subtractDurationRejecting':
            case 'roundTemporal':
            case 'durationField':
            case 'durationSign':
            case 'durationNegated':
            case 'durationAbs':
            case 'durationTotal':
            case 'durationAdd':
            case 'durationSubtract':
                return true
            case 'divide':
                // An exact division casts the dividend to double itself
                return this.numericFamilyOf(operand) === 'approximate' || this.numericFamilyOf(otherOperand) === 'approximate'
            case 'modulo':
                // The fractional form casts its operands to numeric itself
                return !this.moduloRequiresFloatHandling(typeClass, otherOperand)
            case 'equals':
            case 'notEquals':
            case 'is':
            case 'isNot':
            case 'inList':
            case 'notInList':
                // Compared as text, a uuid ignores the case and a date the time of day it was sent with
                return sqlFamilyOf(typeClass) === 'uuid' || temporalFieldsOf(typeClass) !== undefined
            default:
                return false
        }
    }
    private isTypedOperand(operand: unknown): boolean {
        if (Array.isArray(operand)) {
            for (let i = 0, length = operand.length; i < length; i++) {
                if (this.isTypedOperand(operand[i])) {
                    return true
                }
            }
            return false
        }
        return operand instanceof ValueSourceNode && !operand.isConstValue()
    }
    protected override forceTypeCastInCallArguments(): boolean {
        // The drivers send the parameters untyped, and PostgreSQL can't choose an overload by an unknown type
        // (`function mod(unknown, unknown) is not unique`)
        return true
    }
    protected override buildWithValues(withValues: WithValuesData, context: SqlBuildContext) {
        let result = this.escape(withValues.name, false)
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
            columns += this.appendColumnAlias(nodeColumn[impl].name, context)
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
                valueSql += this.appendSetValue(columnName, i, column, propertyOf(value, columnName), context, true)
            }
            valuesSql += '(' + valueSql + ')'
        }
        result += valuesSql
        result += ')'
        return result
    }
    protected override buildSelectLimitOffset(query: SelectData, context: SqlBuildContext): string {
        let result = ''

        const limit = query.limit
        if (limit !== null && limit !== undefined) {
            result += ' limit ' + this.appendValue(limit, context, registeredDataType('int'), false)
        }

        const offset = query.offset
        if (offset !== null && offset !== undefined) {
            result += ' offset ' + this.appendValue(offset, context, registeredDataType('int'), false)
        }
        return result
    }
    protected override distinctOrdersOnlyBySelectedExpressions(): boolean {
        // for SELECT DISTINCT, ORDER BY expressions must appear in select list
        return true
    }
    protected override supportOrderByColumnAliasInExpression(): boolean {
        // A name inside an order by expression is a column of the from, never an alias: `lower(<alias>)` fails with
        // "column does not exist"
        return false
    }
    protected override replaceTextInsensitive(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        value2: unknown,
        typeClass: DataTypeClass,
    ): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation && this.replacesWithTheInsensitiveCollation()) {
            // In a select, so the collation doesn't reach what is done with the result
            return (
                '(select replace(' +
                this.appendSqlParenthesis(valueSource, context, false) +
                ' collate ' +
                this.appendCollationName(collation) +
                ', ' +
                this.appendReplaceOperand(value, context, typeClass) +
                ', ' +
                this.appendReplaceOperand(value2, context, typeClass) +
                ') collate "default")'
            )
        }
        // The flag `g` replaces every match; `i` ignores the case, not the accents
        return (
            'regexp_replace(' +
            this.appendSql(valueSource, context, false) +
            ', ' +
            this.escapeRegexpForReplace(value, context, typeClass, false) +
            ', ' +
            this.escapeRegexpReplacement(value2, context, typeClass, false) +
            ", 'gi')"
        )
    }
    // An empty pattern of regexp_replace matches at every position, also at the start and at the end
    protected override replaceTextInsensitivePutsEmptyFind(): boolean {
        return !this.replacesWithTheInsensitiveCollation()
    }
    /**
     * replaceAllInsensitive follows insensitiveCollation only where a nondeterministic one is accepted, the `replace` of
     * PostgreSQL 18 (a regular expression rejects it, and so does the `replace` of 17); useLikeInsteadOfIlike says that the
     * collation is the one that ignores the case
     */
    private replacesWithTheInsensitiveCollation(): boolean {
        const { insensitiveCollation, useLikeInsteadOfIlike, compatibilityVersion } = this.connectionConfiguration
        return !!insensitiveCollation && !!useLikeInsteadOfIlike && compatibilityVersion >= 18_000_000
    }
    protected override supportReplaceAllEmptyFind(): boolean {
        return true
    }
    protected override replaceAllEmptyFind(context: SqlBuildContext, valueSource: SqlPart, value2: unknown, typeClass: DataTypeClass): string {
        return (
            'regexp_replace(' +
            this.appendSql(valueSource, context, false) +
            ", '', " +
            this.escapeRegexpReplacement(value2, context, typeClass, false) +
            ", 'g')"
        )
    }
    protected override emptyTextCondition(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string | undefined {
        return this.appendValue(value, context, typeClass, false) + " = ''"
    }
    protected override finalizeAggregatedArrayResult(sql: string): string {
        // node-postgres, postgres and pglite parse a `json` column with JSON.parse, rounding every integer past 2^53: as
        // text (a json is kept as text, nothing is converted) the driver gives the text
        return '(' + sql + ')::text'
    }
    protected override jsonObjectFunction(distinct: boolean): string {
        if (distinct) {
            // `json` has no equality operator, so `json_agg(distinct json_build_object(...))` fails: the object is built
            // with jsonb_build_object, and json_agg still gives a json array. An array of values needs nothing: a value
            // has its own equality
            return 'jsonb_build_object'
        }
        return 'json_build_object'
    }
    protected override appendCustomBooleanCaseOperand(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this.appendConditionValue(value, context, typeClass, forceTypeCast)
    }
    protected override forceTypeCastOfCustomBooleanLiteral(): boolean {
        return true
    }
    protected override appendCastAsDouble(sql: string): string {
        return sql + '::float'
    }
    protected override appendCastAsInteger(sql: string): string {
        return sql + '::bigint'
    }
    override asString(context: SqlBuildContext, valueSource: SqlPart): string {
        return this.appendSqlParenthesis(valueSource, context, false) + '::text'
    }
    override minimumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // maxValue(x) — the SMALLER of the two. PostgreSQL's `least` ignores a NULL
        // operand, contradicting the optional type the library declares; wrap it so a
        // NULL operand poisons the result. With libraryFunctions installed it calls tsq_least_strict.
        return this.minAndMaxValueBetweenTwoValuesPoisoningNull(
            context,
            valueSource,
            value,
            typeClass,
            this.libraryFunctionsInstalled() ? 'tsq_least_strict' : undefined,
            'least',
        )
    }
    override maximumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // minValue(x) — the LARGER of the two. PostgreSQL's `greatest` ignores a NULL
        // operand; wrap it so a NULL operand poisons the result. With libraryFunctions installed it
        // calls tsq_greatest_strict.
        return this.minAndMaxValueBetweenTwoValuesPoisoningNull(
            context,
            valueSource,
            value,
            typeClass,
            this.libraryFunctionsInstalled() ? 'tsq_greatest_strict' : undefined,
            'greatest',
        )
    }
    override asNullValue(context: SqlBuildContext, typeClass: DataTypeClass): string {
        // A null of a type PostgreSQL knows is a parameter that carries its type, written as a cast or sent with it by
        // the query runner: a bare null has none where the position gives it none (a row of a union, a Values row, a
        // case). A null of any other type stays a literal null, that PostgreSQL resolves as text where it can't infer it.
        if (postgreSqlParamType(typeClass, null)) {
            const sent = this.transformParamToDB(null, typeClass, context, true)
            return this.appendParam(sent, context, typeClass, true)
        }
        return super.asNullValue(context, typeClass)
    }
    override modulo(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.moduloRequiresFloatHandling(typeClass, value)) {
            // PostgreSQL has neither `%` nor mod() for double precision (`operator does not exist`): both operands are
            // cast to numeric. Integer operands keep the plain `%` below
            return (
                'mod((' +
                this.appendSql(valueSource, context, false) +
                ')::numeric, (' +
                this.appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value)) +
                ')::numeric)'
            )
        }
        return super.modulo(context, valueSource, value, typeClass)
    }
    override logn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // PostgreSQL has log(b, x) only for numeric, and a parameter (unknown) doesn't reach it through an implicit cast
        // (`function log(unknown, double precision) does not exist`): both operands are cast to numeric
        return (
            'log((' +
            this.appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value)) +
            ')::numeric, (' +
            this.appendSql(valueSource, context, false) +
            ')::numeric)'
        )
    }
    override roundn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // PostgreSQL has round(numeric, integer) only (`function round(double precision, integer) does not exist`, the
        // result of a division): cast to numeric. usePlatformDependentRound doesn't change it: the other way is invalid
        // SQL, not another rule of ties. round(numeric, s) breaks ties away from zero, the rule of the library
        const receiver = this.appendSql(valueSource, context, false)
        const roundnScale = this.roundnScale(value, typeClass)
        const integerScale = this.isIntegerOperand(roundnScale.value, roundnScale.typeClass)
        const scale = this.appendValue(roundnScale.value, context, roundnScale.typeClass, !integerScale)
        if (integerScale) {
            return 'round((' + receiver + ')::numeric, ' + scale + ')'
        }
        // The scale must be an integer (`round(numeric, integer)`): a double operand or a fractional number is
        // rounded to one
        return 'round((' + receiver + ')::numeric, (' + scale + ')::int4)'
    }
    override round(context: SqlBuildContext, valueSource: SqlPart): string {
        // round(double precision) breaks ties as the platform does (to even on most: round(0.5) is 0), round(numeric)
        // away from zero, the rule of the library on every database: cast to numeric, unless usePlatformDependentRound
        if (this.connectionConfiguration.usePlatformDependentRound) {
            return 'round(' + this.appendSql(valueSource, context, false) + ')'
        }
        // The cast also goes on an exact operand: it gives the expression a type, without which an operator next to a
        // parameter doesn't resolve (`round($1) % $2` is `double precision % unknown`)
        return 'round((' + this.appendSql(valueSource, context, false) + ')::numeric)'
    }
    protected override appendCollationName(collation: string): string {
        // PostgreSQL folds an unquoted name to lowercase: the built-in `"C"` / `"POSIX"` / `"ucs_basic"` and any
        // mixed-case ICU name resolve only with the quotes, and `und-x-icu` isn't valid without them.
        return this.forceAsIdentifier(collation)
    }
    protected override supportILike(): boolean {
        return !this.connectionConfiguration.useLikeInsteadOfIlike
    }
    override stringConcat(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return 'string_agg(' + this.appendSql(value, context, false) + ", ',')"
        } else if (separator === '') {
            return 'string_agg(' + this.appendSql(value, context, false) + ", '')"
        } else {
            return (
                'string_agg(' + this.appendSql(value, context, false) + ', ' + this.appendValue(separator, context, registeredDataType('string'), false) + ')'
            )
        }
    }
    override stringConcatDistinct(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return 'string_agg(distinct ' + this.appendSql(value, context, false) + ", ',')"
        } else if (separator === '') {
            return 'string_agg(distinct ' + this.appendSql(value, context, false) + ", '')"
        } else {
            return (
                'string_agg(distinct ' +
                this.appendSql(value, context, false) +
                ', ' +
                this.appendValue(separator, context, registeredDataType('string'), false) +
                ')'
            )
        }
    }
    protected override supportRightAndLeft(): boolean {
        return true
    }
    // A negative count of a substr is an error, and the one of a left counts from the end
    protected override appendSubstrCount(count: unknown, context: SqlBuildContext): string {
        return this.appendSubstrCountNotNegative(count, context)
    }
    // A start before the text takes the part of the count that is in it
    protected override substringToEndComputed(context: SqlBuildContext, valueSource: SqlPart, start: unknown): string {
        return this.appendSubstrFrom(context, valueSource, start, undefined)
    }
    protected override substringComputed(context: SqlBuildContext, valueSource: SqlPart, start: unknown, end: unknown): string {
        return (
            'substr(' +
            this.appendSubstrText(valueSource, context) +
            ', least(' +
            this.appendIndex(start, context) +
            ', ' +
            this.appendIndex(end, context) +
            ') + 1, abs(' +
            this.appendIndexParenthesis(start, context) +
            ' - ' +
            this.appendIndexParenthesis(end, context) +
            '))'
        )
    }
    /*
     * A zoned date and time: PostgreSQL keeps no zone with a value, so a zoned date and time is computed in the query,
     * never a column: its SQL is its instant, a timestamptz, which compares, orders and groups it as Temporal's compare;
     * its zone is known when the query is built, from the operation that computed it (pgZoneOf)
     */
    override supportZonedDateTimes(): boolean {
        return true
    }
    /**
     * A column of a zoned date and time keeps its RFC 9557 text, the one of Temporal's toString: in the query its SQL is
     * the instant of the text, a timestamptz, and its zone the one in brackets (see pgZoneOf)
     */
    override appendColumnName(column: DBColumn, context: SqlBuildContext): string {
        if (isZonedDateTimeClass(classOf(asDBColumnValueSource(column)))) {
            return 'split_part(' + super.appendColumnName(column, context) + ", '[', 1)::timestamptz"
        }
        return super.appendColumnName(column, context)
    }
    /**
     * The value of a column of a zoned date and time, its RFC 9557 text: of a value, the text of Temporal's toString; of a
     * value computed in the query, its instant in UTC with a Z, followed by its zone in brackets
     */
    protected override appendValueForColumn(column: DBColumn, value: unknown, context: SqlBuildContext, forceTypeCast: boolean): string {
        if (!isZonedDateTimeClass(classOf(asDBColumnValueSource(column)))) {
            return super.appendValueForColumn(column, value, context, forceTypeCast)
        }
        if (isZonedDateTimeValue(value)) {
            return this.appendValue(zonedDateTimeText(value), context, registeredDataType('string'), forceTypeCast)
        }
        if (!(value instanceof ValueSourceNode)) {
            return super.appendValueForColumn(column, value, context, forceTypeCast)
        }
        const bracketed = pgBracketedZone(this.pgZoneOf(context, value))
        return (
            '(to_char(' + this.appendSqlParenthesis(value, context, false) + ' at time zone \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.US"Z"\') || ' + bracketed + ')'
        )
    }
    /**
     * The zone of a zoned date and time, the one of the operation
     * that computed it (toZonedDateTimeISO, toZonedDateTime, withTimeZone), of a value, or of the zoned date and time
     * its arithmetic starts from. Any other one (a column, valueWhenNull, a case, an aggregate, a column of a subquery)
     * has no zone the query knows
     */
    private pgZoneOf(context: SqlBuildContext, zoned: SqlPart): PgZone {
        let node: ValueSourceNode | undefined = zoned instanceof ValueSourceNode ? zoned : undefined
        while (node) {
            if (node instanceof ColumnNode) {
                // A column keeps its zone in brackets after its date and time (see appendColumnName)
                return 'rtrim(split_part(' + super.appendColumnName(node.column(), context) + ", '[', 2), ']')"
            }
            if (node instanceof ConstNode) {
                const value: unknown = node.getConstValue()
                if (isZonedDateTimeValue(value)) {
                    return this.pgZone(context, value.timeZoneId)
                }
                break
            }
            if (node instanceof SqlOperationOfPart2Node && node.operation === 'zonedOfWallClockIn') {
                node = node.value
                continue
            }
            switch (node.operationName()) {
                case 'instantToZoned':
                case 'plainDateTimeToZoned':
                    if (node instanceof SqlOperation1BaseNode || node instanceof SqlOperation2BaseNode) {
                        return this.pgZone(context, node.value)
                    }
                    break
                case 'zonedAddDuration':
                case 'zonedSubtractDuration':
                case 'zonedAddDurationRejecting':
                case 'zonedSubtractDurationRejecting':
                case 'zonedRoundToDay':
                case 'zonedOperandReference':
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
    /** A time zone: one Temporal checked, as Temporal writes it, or a string of the query */
    private pgZone(context: SqlBuildContext, value: unknown): PgZone {
        const zone: unknown = value instanceof ConstNode ? value.value : value
        if (typeof zone === 'string') {
            const ZonedDateTime = temporalFor('zonedDateTime').ZonedDateTime
            try {
                return { id: new ZonedDateTime(0n, zone).timeZoneId }
            } catch (error) {
                return this.invalidTimeZone(zone, error)
            }
        }
        if (value instanceof SqlPart) {
            return this.appendSqlParenthesis(value, context, false)
        }
        return this.invalidTimeZone(zone)
    }
    /**
     * A time zone where `at time zone` takes it: the name of one Temporal checked as a text, and an offset as an
     * interval (PostgreSQL reads a text like '+05:30' as a POSIX zone, west of UTC). A string of the query is an offset
     * when it starts with its sign: it is inverted
     */
    private pgAtTimeZone(zone: PgZone): string {
        if (typeof zone !== 'string') {
            return (isPgOffset(zone) ? 'interval ' : '') + pgZoneText(zone)
        }
        if (this.libraryFunctionsInstalled()) {
            return 'tsq_zone(' + zone + ')'
        }
        return '(case when ' + zone + " ~ '^[+-]' then translate(" + zone + ", '+-', '-+') else " + zone + ' end)'
    }
    /** The wall clock of a timestamptz in a zone */
    private pgWallAt(timestamptz: string, zone: PgZone): string {
        return this.zonedWallOf(timestamptz, this.pgAtTimeZone(zone))
    }
    /**
     * PostgreSQL pulls a subquery up into the query that uses it, writing its value again in each place it is used,
     * unless it has an offset: without it a chain of operations would be planned with an exponential expression
     */
    protected override zonedComputedOnceFence(): string {
        return ' offset 0'
    }
    protected override zonedZoneOf(context: SqlBuildContext, zoned: SqlPart, _sql: string): string {
        return this.pgAtTimeZone(this.pgZoneOf(context, zoned))
    }
    protected override zonedUtcOf(sql: string): string {
        return '(' + sql + " at time zone 'UTC')"
    }
    protected override zonedWallOf(sql: string, zone: string): string {
        return '(' + sql + ' at time zone ' + zone + ')'
    }
    protected override zonedWallOfUtc(utc: string, zone: string): string {
        return this.zonedWallOf('(' + utc + " at time zone 'UTC')", zone)
    }
    protected override zonedOfUtc(utc: string, _zone: string): string {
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
    protected override durationOfDifference(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        if (this.differenceIsRoundedToTheCalendar(d)) {
            return this.durationRoundedToTheCalendar(context, d)
        }
        if (d.fields === 'date') {
            return 'make_interval(days => ' + this.differenceWhole(context, d) + ')'
        }
        if (d.fields === 'yearMonth') {
            // An interval keeps months: its years are 12 of them
            return 'make_interval(months => ' + this.differenceWhole(context, d) + ')'
        }
        const toDays = d.fields === 'timestamp' && (d.difference.largestUnit === 'day' || d.difference.largestUnit === 'week')
        if (!this.differenceIsRounded(d)) {
            const [from, to] = d.difference.negated ? [d.two, d.one] : [d.one, d.two]
            const difference = this.appendSqlParenthesis(to, context, false) + ' - ' + this.appendSqlParenthesis(from, context, false)
            return d.fields === 'time' || toDays ? '(' + difference + ')' : '(extract(epoch from ' + difference + ") || ' seconds')::interval"
        }
        // A step of Temporal's always divides a microsecond or is a multiple of it: the whole is in microseconds
        const interval = '(' + this.differenceWhole(context, d) + " || ' microseconds')::interval"
        return toDays ? 'justify_hours(' + interval + ')' : interval
    }
    /** sign() of an integer is a double precision: an integer, as the other operand */
    protected override signOf(value: string): string {
        return 'sign(' + value + ')::integer'
    }
    /**
     * The whole difference of two times or dates and times: the microseconds of their difference, an interval, a bigint
     * (PostgreSQL's interval keeps no more), which / divides as integers
     */
    protected override differenceTotal(context: SqlBuildContext, d: PlainTemporalDifferenceSql): string {
        if (d.fields === 'date' || d.fields === 'yearMonth') {
            return super.differenceTotal(context, d)
        }
        return (
            '(extract(epoch from ' +
            this.appendSqlParenthesis(d.two, context, false) +
            ' - ' +
            this.appendSqlParenthesis(d.one, context, false) +
            ') * 1000000)::bigint'
        )
    }
    protected override durationRoundOfMonthOperand(context: SqlBuildContext, valueSource: SqlPart): string {
        return "date_trunc('month', " + this.appendSqlForDatePartArgument(valueSource, context) + ')::date'
    }
    override toPlainYearMonth(context: SqlBuildContext, valueSource: SqlPart): string {
        // The first day of its month, and the days to the reference day
        const day = this.dayOfStoredYearMonths()
        return "date_trunc('month', " + this.appendSqlForDatePartArgument(valueSource, context) + ')::date' + (day === 1 ? '' : ' + ' + (day - 1))
    }
    /** A time and a timestamp keep microseconds */
    protected override temporalTick(): bigint {
        return 1000n
    }
    /**
     * A time or a date and time rounded, as Temporal's `round`: PostgreSQL's own date_bin, the bins of the step from the
     * midnight of its day (a step divides a day), the value moved by the mode first; a time on a day, and back to a time
     */
    override roundTemporal(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const fields = this.temporalFieldsOfDurationOperation(typeClass)
        const rounding = plainTemporalRoundingOf(value, fields)
        if (!rounding) {
            return super.roundTemporal(context, valueSource, value, typeClass)
        }
        const sql = this.appendSqlParenthesis(valueSource, context, this.isConstOperand(valueSource))
        if (fields === 'time') {
            const rounded = this.pgRounded("(date '2000-01-01' + " + sql + ')', rounding)
            return rounded === undefined ? sql : 'cast(' + rounded + ' as time)'
        }
        return this.pgRounded(sql, rounding) ?? sql
    }
    /** The instant rounded as Temporal rounds it: its wall clock in UTC (the receiver) rounded from its midnight */
    override roundInstant(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const rounding = instantRoundingOf(value)
        if (!rounding) {
            return super.roundInstant(context, valueSource, value, typeClass)
        }
        const sql = this.appendSqlParenthesis(valueSource, context, false)
        const rounded = this.pgRounded(sql, rounding)
        return rounded === undefined ? this.instantOfUtc(context, sql) : this.instantOfUtc(context, rounded)
    }
    /**
     * A timestamp rounded to the step in the mode, with date_bin from the midnight of its day: trunc takes its bin; ceil,
     * halfExpand and halfTrunc the bin of the value moved forward by a step less a microsecond, by half a step, or by half
     * a step less a microsecond; halfEven, at half a step, the even bin (the bin of twice the step). Undefined when the step divides a microsecond, the
     * digits a timestamp keeps: nothing to round
     */
    private pgRounded(timestamp: string, rounding: PlainTemporalRounding): string | undefined {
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
                if (microseconds % 2n === 0n && this.libraryFunctionsInstalled()) {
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
    private pgTemporalFunctions(): boolean {
        return this.libraryFunctionsInstalled()
    }
    /**
     * The instant of a wall clock in a zone, with Temporal's disambiguation, or PostgreSQL's
     * without the functions of the library; with a preferred offset, the wall clock with it when the zone gives it back
     * with it ('prefer' of Temporal's option offset); wallOperand is the operand whose SQL is the wall clock, when it is
     * one
     */
    private pgInstantOfWall(
        wall: string,
        zone: PgZone,
        disambiguation: ZonedDisambiguation,
        preferredOffset: string | undefined,
        wallOperand?: SqlPart,
    ): string {
        if (this.pgTemporalFunctions()) {
            return (
                'tsq_zoned_of_wall(' +
                wall +
                ', ' +
                pgZoneText(zone) +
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
            return this.pgWallAt(wall, zone)
        }
        // The wall clock is used three times: computed once unless it is a column (see isComputedZonedOperand)
        const simple = wallOperand !== undefined && !this.isComputedZonedOperand(wallOperand)
        const w = simple ? wall : this.generatedName('wall') + '.' + this.generatedName('value')
        const withOffset = '((' + w + ' - ' + preferredOffset + ") at time zone 'UTC')"
        const sql = 'case when ' + this.pgWallAt(withOffset, zone) + ' = ' + w + ' then ' + withOffset + ' else ' + this.pgWallAt(w, zone) + ' end'
        return simple
            ? sql
            : '(select ' + sql + ' from (select ' + wall + ' as ' + this.generatedName('value') + ' offset 0) ' + this.generatedName('wall') + ')'
    }
    /** The instant of the start of the day of a zoned date and time in its zone, or of the next day: its midnight, as 'compatible' takes it */
    private pgStartOfDay(zoned: string, zone: PgZone, nextDay: boolean): string {
        return this.pgInstantOfWall('(' + this.zonedMidnightOf(this.pgWallAt(zoned, zone), nextDay) + ')', zone, 'compatible', undefined)
    }
    override plainDateTimeToZoned(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, _typeClass: DataTypeClass): string {
        const wall = this.appendSqlParenthesis(valueSource, context, this.isConstOperand(valueSource))
        const zone = this.isComputedZonedOperand(value) ? this.zonedOperandColumn('id') : this.pgZone(context, value)
        return this.zonedComputedOnce(
            context,
            this.pgInstantOfWall(wall, zone, operationOptionOf('plainDateTimeToZoned', value2), undefined),
            undefined,
            'wall',
            value,
            'id',
        )
    }
    override zonedOfWallClockIn(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, typeClass: DataTypeClass): string {
        const interpretation = operationOptionOf('zonedOfWallClockIn', value2)
        if (interpretation.offset === 'use' || interpretation.offset === 'reject') {
            // The wall clock with the offset, without a disambiguation
            return super.zonedOfWallClockIn(context, valueSource, value, value2, typeClass)
        }
        const zoned = this.zonedOperandSql(context, value, 'zoned')
        const zone = this.pgZoneOf(context, value)
        const wall = this.appendSqlParenthesis(valueSource, context, false)
        let offset: string | undefined
        if (interpretation.offset === 'prefer') {
            offset =
                interpretation.offsetNanoseconds === undefined
                    ? '(' + this.pgWallAt(zoned, zone) + ' - ' + this.zonedUtcOf(zoned) + ')'
                    : this.zonedSecondsInterval(secondsOfNanosecondsText(interpretation.offsetNanoseconds))
        }
        return this.zonedComputedOnce(context, this.pgInstantOfWall(wall, zone, interpretation.disambiguation, offset, valueSource), value, 'zoned')
    }
    /**
     * A zoned date and time plus a duration (multiplied by sign), as Temporal adds it: its years, months, weeks and days
     * to its wall clock (the day kept in the month, or the query failing when the month hasn't it, with reject), taken
     * back to its zone; then its time to that instant
     */
    protected override appendZonedWithDuration(context: SqlBuildContext, valueSource: SqlPart, value: unknown, sign: 1 | -1, reject: boolean): string {
        const parts = this.zonedDurationParts(context, value, sign)
        if (!parts) {
            return this.appendSql(valueSource, context, this.typesTemporalConsts())
        }
        if (this.libraryFunctionsInstalled() && (parts.months !== undefined || parts.days !== undefined)) {
            // The function of the library adds the months and the days to the wall clock in its zone and takes it back
            // to the zone, writing the value once; the value itself without them; then the time to that instant
            const added =
                'tsq_zoned_plus_date(' +
                this.pgZonedArgument(context, valueSource) +
                ', ' +
                pgZoneText(this.pgZoneOf(context, valueSource)) +
                ', ' +
                (parts.months ?? '0') +
                ', ' +
                (parts.days ?? '0') +
                ', ' +
                (reject ? '1' : '0') +
                ')'
            return this.zonedComputedOnce(
                context,
                parts.seconds === undefined ? added : '(' + added + ' + ' + parts.seconds + ')',
                undefined,
                'zoned',
                value,
                'duration',
            )
        }
        // The value is used once, unless a duration of the query may have no date (then it is computed once)
        const named = parts.hasDate !== undefined
        const zoned = named ? this.zonedOperandSql(context, valueSource, 'zoned') : this.pgZonedSql(context, valueSource)
        const zone = this.pgZoneOf(context, valueSource)
        let result = zoned
        if (parts.months !== undefined || parts.days !== undefined) {
            const added = this.zonedWallPlusDate(context, this.pgWallAt(zoned, zone), parts.months, parts.days, reject)
            const rezoned = this.pgInstantOfWall(added, zone, 'compatible', undefined)
            result = parts.hasDate === undefined ? rezoned : '(case when ' + parts.hasDate + ' then ' + rezoned + ' else ' + zoned + ' end)'
        }
        if (parts.seconds !== undefined) {
            result = '(' + result + ' + ' + parts.seconds + ')'
        }
        return named ? this.zonedComputedOnce(context, result, valueSource, 'zoned', value, 'duration') : result
    }
    /** The hours from the start of its day to the start of the next one, in its zone: Temporal's `hoursInDay` */
    override zonedHoursInDay(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.libraryFunctionsInstalled()) {
            return 'tsq_zoned_hours_in_day(' + this.pgZonedArgument(context, valueSource) + ', ' + pgZoneText(this.pgZoneOf(context, valueSource)) + ')'
        }
        const zoned = this.zonedOperandSql(context, valueSource, 'zoned')
        const zone = this.pgZoneOf(context, valueSource)
        const hours = this.zonedHoursOf(this.pgStartOfDay(zoned, zone, true) + ' - ' + this.pgStartOfDay(zoned, zone, false))
        return this.zonedComputedOnce(context, hours, valueSource, 'zoned')
    }
    /** Rounded to a day, as Temporal's `round('day')`: the start of its day or of the next one in its zone, the nearer one by the length of the day */
    override zonedRoundToDay(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        const mode = expectPlainTemporalRoundingMode(value)
        if (this.libraryFunctionsInstalled()) {
            return (
                'tsq_zoned_round_day(' +
                this.pgZonedArgument(context, valueSource) +
                ', ' +
                pgZoneText(this.pgZoneOf(context, valueSource)) +
                ", '" +
                mode +
                "')"
            )
        }
        const zoned = this.zonedOperandSql(context, valueSource, 'zoned')
        const zone = this.pgZoneOf(context, valueSource)
        const start = this.pgStartOfDay(zoned, zone, false)
        let rounded: string
        switch (mode) {
            case 'trunc':
                rounded = start
                break
            case 'ceil':
                rounded = '(case when ' + zoned + ' = ' + start + ' then ' + start + ' else ' + this.pgStartOfDay(zoned, zone, true) + ' end)'
                break
            default: {
                // halfTrunc, and halfEven, whose even multiple is the start of the day (no day from it), take the start at the half
                const end = this.pgStartOfDay(zoned, zone, true)
                const comparison = mode === 'halfExpand' ? ' >= ' : ' > '
                rounded = '(case when (' + zoned + ' - ' + start + ') * 2' + comparison + end + ' - ' + start + ' then ' + end + ' else ' + start + ' end)'
            }
        }
        return this.zonedComputedOnce(context, rounded, valueSource, 'zoned')
    }
    protected override zonedSecondsInterval(seconds: string): string {
        return 'make_interval(secs => ' + seconds + ')'
    }
    protected override zonedMidnightOf(wall: string, nextDay: boolean): string {
        return "date_trunc('day', " + wall + ')' + (nextDay ? " + interval '1 day'" : '')
    }
    protected override zonedHoursOf(interval: string): string {
        return '(extract(epoch from ' + interval + ') / 3600)::float8'
    }
    /** A wall clock plus the months (the day kept in the month, as PostgreSQL adds them, or rejected) and the days of a duration */
    protected override zonedWallPlusDate(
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
            const checkedDay = this.validDayOrError(
                context,
                this.truncatedDivision(monthIndex, '12'),
                this.integerRemainder(monthIndex, '12') + ' + 1',
                'extract(day from ' + wall + ')::integer',
            )
            added = this.shiftDays(context, added, '(' + checkedDay + ' - extract(day from ' + wall + ')::integer)', 'timestamp')
        }
        return '(' + added + ')'
    }
    /**
     * The parts of a duration (multiplied by sign) a zoned date and time adds (see ZonedDurationPartsSql): an interval
     * keeps its months, its days and its time apart, so 28 hours are a time, as in Temporal
     */
    protected override zonedDurationParts(context: SqlBuildContext, value: unknown, sign: 1 | -1): ZonedDurationPartsSql | undefined {
        const int = registeredDataType('int')
        if (!(value instanceof ValueSourceNode)) {
            const parts = this.constantDurationParts(value, registeredDataType('zonedDateTime'), 'timestamp', sign)
            if (isZeroDuration(parts)) {
                return undefined
            }
            return {
                months: parts.months === 0 ? undefined : this.appendValue(parts.months, context, int, false),
                days: parts.days === 0 ? undefined : this.appendValue(parts.days, context, int, false),
                seconds:
                    parts.seconds === 0 && parts.nanoseconds === 0
                        ? undefined
                        : this.appendValue(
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
            const parts = this.zonedDurationOfFieldsParts(context, duration, sign)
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
        const sql = this.isComputedZonedOperand(duration) ? this.zonedOperandColumn('duration') : this.appendDurationOperand(context, duration)
        const negative = sign < 0 ? '-' : ''
        if (this.isDurationKeptAsText(duration)) {
            const months = this.durationPartFunctionName() + '(' + sql + ", 'M')::integer"
            const days = this.durationPartFunctionName() + '(' + sql + ", 'D')::integer"
            const seconds =
                'make_interval(secs => ' +
                negative +
                this.durationPartFunctionName() +
                '(' +
                sql +
                ", 'S') + " +
                negative +
                this.durationPartFunctionName() +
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
    protected override datePlusDurationMonths(context: SqlBuildContext, valueSource: SqlPart, duration: SqlPart, sign: 1 | -1): string {
        if (this.isDurationKeptAsText(duration) || durationFieldsOf(duration)) {
            return super.datePlusDurationMonths(context, valueSource, duration, sign)
        }
        // An interval that is its months (else the query fails): added as it is, the day kept in the month
        return (
            'cast(' +
            this.appendSqlParenthesis(valueSource, context, this.isConstOperand(valueSource)) +
            (sign < 0 ? ' - ' : ' + ') +
            this.appendDurationOperand(context, duration) +
            ' as date)'
        )
    }
    protected override durationIntervalAsText(context: SqlBuildContext, valueSource: SqlPart): string {
        if (durationFieldsOf(valueSource)) {
            // The text of its fields, as given, as the library writes a duration it sends (an interval would balance its time)
            return super.durationOfFields(context, valueSource)
        }
        // The text the library writes for a duration it sends, of the function of the library
        return 'tsq_interval_text(' + this.appendSql(valueSource, context, false) + ')'
    }
    /** A duration of fields of the query, an interval of them; an error of the query when they have different signs */
    override durationOfFields(context: SqlBuildContext, valueSource: SqlPart): string {
        const fields = durationFieldsOf(valueSource)!
        let interval = ''
        interval = this.makeIntervalArgument(context, interval, 'years', fields.years)
        interval = this.makeIntervalArgument(context, interval, 'months', fields.months)
        interval = this.makeIntervalArgument(context, interval, 'weeks', fields.weeks)
        interval = this.makeIntervalArgument(context, interval, 'days', fields.days)
        interval = this.makeIntervalArgument(context, interval, 'hours', fields.hours)
        interval = this.makeIntervalArgument(context, interval, 'mins', fields.minutes)
        const seconds = this.durationSecondsOfFields(context, fields)
        if (seconds !== undefined) {
            interval += (interval === '' ? '' : ', ') + 'secs => ' + seconds
        }
        const value = 'make_interval(' + interval + ')'
        const condition = this.signOfDurationFieldsCondition(context, fields)
        return condition === undefined ? value : this.valueOrErrorWhen(context, value, condition, 'timestamp')
    }
    /** The arguments of make_interval given plus the one of a field, when it is given */
    private makeIntervalArgument(context: SqlBuildContext, interval: string, name: string, field: unknown): string {
        if (field === undefined) {
            return interval
        }
        return (interval === '' ? '' : interval + ', ') + name + ' => ' + this.durationFieldArgument(context, field)
    }
    /** The seconds with their fraction of the fields of a duration, a double; undefined when none is given */
    private durationSecondsOfFields(
        context: SqlBuildContext,
        fields: { readonly seconds?: unknown; readonly milliseconds?: unknown; readonly microseconds?: unknown; readonly nanoseconds?: unknown },
    ): string | undefined {
        let seconds = fields.seconds === undefined ? '' : this.durationFieldArgument(context, fields.seconds)
        if (fields.milliseconds !== undefined) {
            seconds += (seconds === '' ? '' : ' + ') + this.durationFieldArgument(context, fields.milliseconds) + ' / 1000.0'
        }
        if (fields.microseconds !== undefined) {
            seconds += (seconds === '' ? '' : ' + ') + this.durationFieldArgument(context, fields.microseconds) + ' / 1000000.0'
        }
        if (fields.nanoseconds !== undefined) {
            seconds += (seconds === '' ? '' : ' + ') + this.durationFieldArgument(context, fields.nanoseconds) + ' / 1000000000.0'
        }
        return seconds === '' ? undefined : seconds
    }
    protected override durationTextAsInterval(context: SqlBuildContext, valueSource: SqlPart, _column: SqlPart): string {
        // The interval of its parts, each with its sign (PostgreSQL reads no sign before the P of an ISO 8601 text)
        return (
            'make_interval(months => ' +
            this.durationTextPart(context, valueSource, 'M') +
            '::integer, days => ' +
            this.durationTextPart(context, valueSource, 'D') +
            '::integer, secs => ' +
            this.durationTextPart(context, valueSource, 'S') +
            ' + ' +
            this.durationTextPart(context, valueSource, 'N') +
            ' / 1000000000.0)'
        )
    }
    /** The SQL of a zoned date and time, its instant: a value with its type (a timestamptz) */
    private pgZonedSql(context: SqlBuildContext, valueSource: SqlPart): string {
        return this.appendSqlParenthesis(valueSource, context, this.isConstOperand(valueSource))
    }
    /** The instant of a zoned date and time as an argument of a function: without a parenthesis */
    private pgZonedArgument(context: SqlBuildContext, valueSource: SqlPart): string {
        return this.appendSql(valueSource, context, this.isConstOperand(valueSource))
    }
    /** A zoned date and time is its instant, a timestamptz */
    override zonedToInstant(context: SqlBuildContext, valueSource: SqlPart): string {
        return this.pgZonedSql(context, valueSource)
    }
    override zonedToPlainDateTime(context: SqlBuildContext, valueSource: SqlPart): string {
        return this.pgWallAt(this.pgZonedSql(context, valueSource), this.pgZoneOf(context, valueSource))
    }
    /** The name of its zone: a name given, as Temporal writes it; a string of the query, as it is */
    override zonedTimeZoneId(context: SqlBuildContext, valueSource: SqlPart): string {
        return pgZoneText(this.pgZoneOf(context, valueSource))
    }
    /** Its offset at its instant, as Temporal writes it: `+01:00`, with its seconds when it has them (`-00:14:44`) */
    override zonedOffset(context: SqlBuildContext, valueSource: SqlPart): string {
        const zone = this.pgZoneOf(context, valueSource)
        if (this.libraryFunctionsInstalled()) {
            return 'tsq_zoned_offset(' + this.pgZonedArgument(context, valueSource) + ', ' + pgZoneText(zone) + ')'
        }
        const zoned = this.pgZonedSql(context, valueSource)
        const seconds = this.generatedName('seconds')
        let result =
            '(select case when ' +
            seconds +
            " < 0 then '-' else '+' end || lpad((abs(" +
            seconds +
            ") / 3600)::text, 2, '0') || ':' || lpad((abs(" +
            seconds +
            ") / 60 % 60)::text, 2, '0')"
        result += ' || case when abs(' + seconds + ") % 60 <> 0 then ':' || lpad((abs(" + seconds + ") % 60)::text, 2, '0') else '' end"
        result += ' from (select extract(epoch from ' + this.pgWallAt(zoned, zone) + ' - ' + this.zonedUtcOf(zoned) + ')::integer as ' + seconds
        return result + ') ' + this.generatedName('offset') + ')'
    }
    override zonedOffsetNanoseconds(context: SqlBuildContext, valueSource: SqlPart): string {
        const zoned = this.pgZonedSql(context, valueSource)
        return '(extract(epoch from ' + this.pgWallAt(zoned, this.pgZoneOf(context, valueSource)) + ' - ' + this.zonedUtcOf(zoned) + ') * 1000000000)::bigint'
    }
    /** The instant in a zone: the instant itself, a timestamptz; the zone is the one of the query (see pgZoneOf) */
    override instantToZoned(context: SqlBuildContext, valueSource: SqlPart, _value: unknown, _typeClass: DataTypeClass): string {
        if (valueSource instanceof ValueSourceNode && valueSource.operationName() === 'zonedToInstant') {
            // The instant of a zoned date and time is already a timestamptz
            return this.appendSql(valueSource, context, false)
        }
        // A parameter goes without the type its position would force (it gets it here): $1::timestamptz
        const sql = this.appendSql(valueSource, context, false)
        return (this.operandNeedsParenthesis(valueSource) ? '(' + sql + ')' : sql) + '::timestamptz'
    }
    override zonedInUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        return this.zonedUtcOf(this.pgZonedSql(context, valueSource))
    }
    /**
     * The duration from one zoned date and time to another in days or larger units, as Temporal's `until` (or `since`),
     * with the function of the library tsq_zoned_until, which receives the instant and the zone of each one
     */
    override zonedUntil(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, _typeClass: DataTypeClass): string {
        return this.pgZonedDifference(context, valueSource, value, value2, false)
    }
    override zonedSince(context: SqlBuildContext, valueSource: SqlPart, value: SqlPart, value2: unknown, _typeClass: DataTypeClass): string {
        return this.pgZonedDifference(context, valueSource, value, value2, true)
    }
    private pgZonedDifference(context: SqlBuildContext, valueSource: SqlPart, other: SqlPart, options: unknown, since: boolean): string {
        const difference = plainTemporalDifferenceOf(options, 'timestamp', since, 'hour')
        if (!difference) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: options, typeName: 'duration' },
                'Invalid options of ' + (since ? 'since' : 'until') + ': ' + valueForMessage(options),
            )
        }
        let result = 'tsq_zoned_until(' + this.pgZonedArgument(context, valueSource) + ', ' + pgZoneText(this.pgZoneOf(context, valueSource)) + ', '
        result += this.pgZonedArgument(context, other) + ', ' + pgZoneText(this.pgZoneOf(context, other)) + ', '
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
    protected override appendResultColumnProjectionOfValueSource(value: AnyValueSource, sql: string, context: SqlBuildContext): string {
        if (isZonedDateTimeClass(classOf(asNodeValueSource(value)))) {
            if (sql === '') {
                // Only whether the column is converted is asked
                return 'zonedDateTime'
            }
            return this.pgZonedText(value, sql, this.pgZoneOf(context, nodeOf(value)))
        }
        if (sql === '' || !this.isDatabaseOutsideUtc()) {
            return super.appendResultColumnProjectionOfValueSource(value, sql, context)
        }
        const adapterContext = this.typeAdapterContextOf(undefined)
        adapterContext.setProjectedSqlForm(this.pgProjectedSqlForm(value))
        const result = super.appendResultColumnProjectionOfValueSource(value, sql, context)
        adapterContext.setProjectedSqlForm(undefined)
        return result
    }
    /**
     * What the projection of the connection needs of the SQL of a value, with a database outside UTC, to complete it with
     * the zone of the session (see PostgreSqlConnection.transformProjection): a parameter of a date and time is already a
     * timestamptz ($1::timestamptz); otherwise whether it needs parentheses as an operand, by its node (the SQL is its
     * own, or its name in a select that wraps it, where an extra pair never changes the meaning)
     */
    private pgProjectedSqlForm(value: AnyValueSource): ProjectedSqlForm {
        const node = nodeOf(value)
        if (isConstOfAValue(node)) {
            const typeClass = classOf(asNodeValueSource(value))
            if (typeAdapterOf(typeClass) === undefined && temporalFieldsOf(typeClass) === 'timestamp') {
                return 'timestamptz'
            }
        }
        return this.operandNeedsParenthesis(node) ? 'needsParenthesis' : 'operand'
    }
    /**
     * The parts of an interval for tsq_duration_add: the function of PostgreSQL returns an interval, so of the largest
     * field it only tells the years and months (rejected), the days and the time apart
     */
    protected override plusDurationFunction(fields: 'date' | 'time' | 'timestamp' | 'instant', duration: SqlPart): string | undefined {
        // An interval added to a date or an instant, which take its parts or check them: read once by the function
        if (this.isDurationKeptAsText(duration)) {
            return undefined
        }
        return fields === 'date' ? 'tsq_date_plus_duration' : fields === 'instant' ? 'tsq_instant_plus_duration' : undefined
    }
    protected override durationTextLiteral(text: string): string {
        // A text, not an interval: tsq_duration_sum and tsq_duration_total_of take either
        return "'" + text + "'::text"
    }
    protected override durationPartsForSum(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.isDurationKeptAsText(valueSource)) {
            return super.durationPartsForSum(context, valueSource)
        }
        const interval = this.appendSqlParenthesis(valueSource, context, false)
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
    /**
     * The text of a zoned date and time of its instant and its zone: the instant between parentheses where its node needs
     * them as an operand (at time zone binds tighter than any operator), also when its SQL is a name read from another
     * select (an extra pair of parentheses never changes the meaning)
     */
    private pgZonedText(value: AnyValueSource, sql: string, zone: PgZone): string {
        const instant = this.operandNeedsParenthesis(nodeOf(value)) ? '(' + sql + ')' : sql
        return 'to_char(' + instant + ' at time zone \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.US"Z" BC\') || ' + pgBracketedZone(zone)
    }
    /**
     * A zoned date and time inside the JSON of an aggregated array is the text of the result column (see
     * appendResultColumnProjection), with its zone: one known when the query is built, or the one of the text of a column
     * where the aggregate reads the column itself (not over the select that orders, limits or makes distinct its values,
     * _array_N_, where the text of the column isn't)
     */
    protected override appendAggregatedArrayValueProjection(value: AnyValueSource, sql: string, context?: SqlBuildContext, ofWrapper?: boolean): string {
        if (!isValueSource(value) || !isZonedDateTimeClass(classOf(asNodeValueSource(value)))) {
            if (sql === '' || !this.isDatabaseOutsideUtc() || !isValueSource(value)) {
                return super.appendAggregatedArrayValueProjection(value, sql, context, ofWrapper)
            }
            const adapterContext = this.typeAdapterContextOf(undefined)
            adapterContext.setProjectedSqlForm(this.pgProjectedSqlForm(value))
            const result = super.appendAggregatedArrayValueProjection(value, sql, context, ofWrapper)
            adapterContext.setProjectedSqlForm(undefined)
            return result
        }
        if (sql === '' || !context) {
            // Only whether the value is converted is asked
            return 'zonedDateTime'
        }
        const zone = this.pgZoneOf(context, nodeOf(value))
        if (typeof zone === 'string' && ofWrapper) {
            throw new TsSqlProcessingError(
                { reason: 'UNSUPPORTED_QUERY' },
                "PostgreSQL keeps no time zone with a value: a zoned date and time whose zone is the one of the text of a column can't be in an aggregated array with distinct, an order by, a limit or an offset",
            )
        }
        return this.pgZonedText(value, sql, zone)
    }
    protected override supportDatabaseOutsideUtc(): boolean {
        return true
    }
    /**
     * The wall clock in UTC of an instant: with a databaseTimeZone other than UTC, its timestamptz (a value without zone
     * completed with the session) at time zone 'UTC'
     */
    override instantInUtc(context: SqlBuildContext, valueSource: SqlPart): string {
        return this.appendSqlForDatePartArgument(valueSource, context)
    }
    protected override instantOfUtc(_context: SqlBuildContext, sql: string): string {
        return this.isDatabaseOutsideUtc() ? '(' + sql + ") at time zone 'UTC'" : sql
    }
    /**
     * With a databaseTimeZone other than UTC, the date functions of a localDateTime or a localTime give the parts in
     * UTC of its instant, which the database completes with its session (see postgreSqlZonedValueSql)
     */
    protected override appendSqlForDatePartArgument(valueSource: SqlPart, context: SqlBuildContext): string {
        const sql = super.appendSqlForDatePartArgument(valueSource, context)
        if (!this.isDatabaseOutsideUtc() || !(valueSource instanceof ValueSourceNode)) {
            return sql
        }
        const nodeValueSource = valueSource.valueSource
        const zoned = postgreSqlZonedValueSql(
            sql,
            this.operandNeedsParenthesis(valueSource),
            classOf(nodeValueSource),
            this.connectionConfiguration.dateToConvertTimesBetweenZones,
        )
        return zoned ? '(' + zoned + " at time zone 'UTC')" : sql
    }
}

/**
 * The instant of a localDateTime, a localTime or an instant of a database outside UTC, as a timestamptz the database completes with
 * the zone of its session (the zone of the database): `<sql>::timestamptz`, a no-op on a timestamptz, with `<sql>`
 * between parentheses when it needs them as an operand (whoever writes it knows, by its node; true when nobody does); a
 * localTime on the day of the dateToConvertTimesBetweenZones, `(date '1972-01-01' + <sql>)::timestamptz` or
 * `(current_date + <sql>)…`. Undefined for any other type.
 */
export function postgreSqlZonedValueSql(
    sql: string,
    needsParenthesis: boolean,
    typeClass: DataTypeClass,
    dateToConvertTimesBetweenZones: string | undefined,
): string | undefined {
    if (isPlainTemporalClass(typeClass) || isZonedDateTimeClass(typeClass)) {
        // A Temporal value without zone is a wall clock: nothing completes it; a zoned date and time is a timestamptz
        return undefined
    }
    const fields = temporalFieldsOf(typeClass)
    if (fields === 'timestamp') {
        return (needsParenthesis ? '(' + sql + ')' : sql) + '::timestamptz'
    }
    if (fields === 'time') {
        const day = dateToConvertTimesBetweenZones === 'today' ? 'current_date' : "date '" + (dateToConvertTimesBetweenZones ?? '1972-01-01') + "'"
        return '(' + day + ' + ' + sql + ')::timestamptz'
    }
    return undefined
}

/** A time zone of a zoned date and time: one Temporal checked, or the SQL of a string of the query */
type PgZone = string | { readonly id: string }

/** Whether a zone Temporal checked is an offset, `+05:30`, and not a name */
function isPgOffset(zone: { readonly id: string }): boolean {
    return zone.id.startsWith('+') || zone.id.startsWith('-')
}

/** The text of a zone: its name, its offset, or the string of the query */
function pgZoneText(zone: PgZone): string {
    return typeof zone === 'string' ? zone : "'" + zone.id.replaceAll("'", "''") + "'"
}

/** The text of a zone in brackets, as it follows a date and time in its RFC 9557 text */
function pgBracketedZone(zone: PgZone): string {
    return typeof zone === 'string' ? "'[' || " + zone + " || ']'" : "'[" + zone.id.replaceAll("'", "''") + "]'"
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
