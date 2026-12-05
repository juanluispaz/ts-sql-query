import type { SqlBuildContext } from '../internal/SqlBuildContext.js'
import type { ToSql } from './SqlBuilder.js'
import type { AnyTableOrView } from '../utils/ITableOrView.js'
import type { DBColumn } from '../utils/Column.js'
import { type DataTypeClass, CustomBooleanTypeAdapter } from '../TypeAdapter.js'
import { __isColumn, __asDBColumnValueSource, __asNodeValueSource, isValueSource } from '../typeSystem/valueSourceFactory.js'
import { TsSqlProcessingError } from '../TsSqlError.js'
import { __isIntegerSql, __sqlFamilyOf } from '../typeSystem/dataTypes.js'
import { type AnyValueSource, type IExecutableDeleteQuery, type IExecutableInsertQuery, type IExecutableSelectQuery, type IExecutableUpdateQuery, __isBooleanValueSource } from '../typeSystem/valueSource.js'
import { UuidTextType } from '../typeSystem/uuidText.js'
import { UuidTextAsTextOperand, __hasUuidText, __isUuidOperand, __uuidTextAsTextValue } from './uuidTextSql.js'
import { __classOf, __sqlDataTypeOf } from '../nodes/adaptedTypeClass.js'
import { __isZonedDateTimeClass } from '../typeSystem/dataTypeQuestions.js'
import { __registeredDataType } from '../typeSystem/dataTypeRegistry.js'
import { __arithmeticOperandClassOf, __valueOperandClassOf } from '../typeSystem/dataTypeClasses.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'
import { ZonedTextInstantOperand, __zonedTextInstantValue } from './temporalSql.js'
import { AbstractSqlBuilderCore } from './AbstractSqlBuilderCore.js'

/** A character that a pattern of like reads as a wildcard (`%`, `_`) or as its escape (the backslash) */
const likeWildcardOrEscape = /[\\%_]/

export abstract class AbstractExpressionsSqlBuilder extends AbstractSqlBuilderCore {
    /**
     * The text of a uuid (`asString()`) keeps the type of the uuid of the database (SQL Server's uniqueidentifier,
     * MariaDB's native UUID): where it meets a text that isn't a uuid it must be converted to a text, in a column of a
     * compound query whose other arm has another text (the database gives the column the type of the uuid) and in a
     * comparison (_uuidTextComparedAsText): SQL Server rejects the other text, MariaDB's native UUID makes it NULL
     */
    _uuidTextKeepsTheUuidType(): boolean {
        return false
    }
    /**
     * A comparison where the text of a uuid in the database meets a text that may not be a uuid, or that orders: the
     * text of the uuid is compared as a text. An equality with another uuid compares the uuids, as the column can be
     * read by its index.
     */
    _uuidTextComparedAsText(valueSource: ToSql, value: unknown, orders: boolean): boolean {
        if (!this._uuidTextKeepsTheUuidType()) {
            return false
        }
        if (valueSource instanceof UuidTextType) {
            return orders || !__isUuidOperand(value)
        }
        return __hasUuidText(value)
    }
    /** The receiver of a comparison of the text of a uuid as a text (_uuidTextComparedAsText) */
    _uuidTextAsTextReceiver(valueSource: ToSql): ToSql {
        if (valueSource instanceof UuidTextType) {
            return new UuidTextAsTextOperand(valueSource)
        }
        return valueSource
    }

    /*
     * Comparators
     */
    // SqlComparator0
    _isNull(context: SqlBuildContext, valueSource: ToSql): string {
        if (this._isValueKnownWhenTheQueryIsBuilt(valueSource)) {
            return this._isNullValue(valueSource) ? this._trueValueForCondition() : this._falseValueForCondition()
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' is null'
    }
    _isNotNull(context: SqlBuildContext, valueSource: ToSql): string {
        if (this._isValueKnownWhenTheQueryIsBuilt(valueSource)) {
            return this._isNullValue(valueSource) ? this._falseValueForCondition() : this._trueValueForCondition()
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' is not null'
    }
    /**
     * Whether the value carries its own value already — a constant — instead of one the database
     * resolves. A missing value is still a value we hold, so `null`/`undefined` answer true;
     * `_isNullValue` is what tells the two apart afterwards.
     *
     * Together they settle a null test while the query is built: asking the database whether a
     * value we are already holding is NULL cannot answer anything else.
     */
    _isValueKnownWhenTheQueryIsBuilt(value: any): boolean {
        if (value === null || value === undefined) {
            return true
        }
        return isValueSource(value) && __asNodeValueSource(value).isConstValue()
    }
    /**
     * Whether the value is an empty text known when the query is built (`''` or a constant `''`): the text operations
     * write it as what it means (the literal `''`, a like that matches every text), whatever the connection does with an
     * empty text it sends (`allowEmptyString`). See the README of this folder.
     */
    _isEmptyTextKnownWhenTheQueryIsBuilt(value: any): boolean {
        if (value === '') {
            return true
        }
        if (!isValueSource(value)) {
            return false
        }
        const node = __asNodeValueSource(value)
        return node.isConstValue() && node.getConstValue() === ''
    }
    _isNullValue(value: any): boolean {
        if (!this._isValueKnownWhenTheQueryIsBuilt(value)) {
            return false
        }
        if (value === null || value === undefined) {
            return true
        }
        const valueSourceValue = __asNodeValueSource(value).getConstValue()
        return valueSourceValue === null || valueSourceValue === undefined
    }
    /**
     * Whether the database is the one deciding if this value is NULL. A constant carries its
     * value already, so its null state is settled while the query is built and no runtime check
     * over it can ever change: only a value the database resolves needs one emitted.
     *
     * Narrower than `_isOptionalValue`, which answers the DECLARED optionality — the one that
     * governs the result type — and so still reports a constant holding a value as optional.
     */
    _canBeNullWhenTheQueryRuns(value: any): boolean {
        if (this._isValueKnownWhenTheQueryIsBuilt(value)) {
            return this._isNullValue(value)
        }
        return this._isOptionalValue(value)
    }
    _isOptionalValue(value: any): boolean {
        if (this._isNullValue(value)) {
            return true
        }
        if (!isValueSource(value)) {
            return false
        }
        return __asNodeValueSource(value).__optionalType !== 'required'
    }
    _hasSameBooleanTypeAdapter(valueSource: DBColumn, value: DBColumn): valueSource is DBColumn  {
        if (__isColumn(valueSource) && __isColumn(value)) {
            const nodeValueSource = __asDBColumnValueSource(valueSource)
            const nodeValue = __asDBColumnValueSource(value)
            if (__isBooleanValueSource(nodeValueSource) && __isBooleanValueSource(nodeValue)) {
                const valueSourceTypeAdapter = nodeValueSource.__typeAdapter
                const valueTypeAdapter = nodeValue.__typeAdapter
                if (valueSourceTypeAdapter instanceof CustomBooleanTypeAdapter && valueTypeAdapter instanceof CustomBooleanTypeAdapter) {
                    return valueSourceTypeAdapter.trueValue === valueTypeAdapter.trueValue && valueSourceTypeAdapter.falseValue === valueTypeAdapter.falseValue
                }
            }
        }
        return false
    }
    // SqlComparator1
    _equals(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._equals(context, new ZonedTextInstantOperand(valueSource), __zonedTextInstantValue(value), __registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, false)) {
            return this._equals(context, this._uuidTextAsTextReceiver(valueSource), __uuidTextAsTextValue(value), typeClass)
        }
        if (__isColumn(valueSource) && __isColumn(value) && this._hasSameBooleanTypeAdapter(valueSource, value)) {
            return this._appendRawColumnName(valueSource, context) + ' = ' + this._appendRawColumnName(value, context)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' = ' + this._appendValueParenthesis(value, context, __valueOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
    }
    _notEquals(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._notEquals(context, new ZonedTextInstantOperand(valueSource), __zonedTextInstantValue(value), __registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, false)) {
            return this._notEquals(context, this._uuidTextAsTextReceiver(valueSource), __uuidTextAsTextValue(value), typeClass)
        }
        if (__isColumn(valueSource) && __isColumn(value) && this._hasSameBooleanTypeAdapter(valueSource, value)) {
            return this._appendRawColumnName(valueSource, context) + ' <> ' + this._appendRawColumnName(value, context)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' <> ' + this._appendValueParenthesis(value, context, __valueOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
    }
    _is(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._is(context, new ZonedTextInstantOperand(valueSource), __zonedTextInstantValue(value), __registeredDataType('instant'))
        }
        if (__isColumn(valueSource) && __isColumn(value) && this._hasSameBooleanTypeAdapter(valueSource, value)) {
            return this._appendRawColumnName(valueSource, context) + ' is not distinct from ' + this._appendRawColumnName(value, context)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' is not distinct from ' + this._appendValueParenthesis(value, context, __valueOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
    }
    _isNot(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._isNot(context, new ZonedTextInstantOperand(valueSource), __zonedTextInstantValue(value), __registeredDataType('instant'))
        }
        if (__isColumn(valueSource) && __isColumn(value) && this._hasSameBooleanTypeAdapter(valueSource, value)) {
            return this._appendRawColumnName(valueSource, context) + ' is distinct from ' + this._appendRawColumnName(value, context)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' is distinct from ' + this._appendValueParenthesis(value, context, __valueOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
    }
    _equalsInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        const collation = this._connectionConfiguration.insensitiveCollation
        if (collation) {
            // The collate makes a text of the operand it follows (a native uuid too), not of the receiver
            const receiver = this._uuidTextComparedAsText(valueSource, value, false) ? this._uuidTextAsTextReceiver(valueSource) : valueSource
            return this._appendSqlParenthesis(receiver, context, false) + ' = ' + this._appendValueParenthesis(value, context, typeClass, false) + ' collate ' + this._collationName(collation)
        } else if (collation === '') {
            if (this._uuidTextComparedAsText(valueSource, value, false)) {
                return this._equalsInsensitive(context, this._uuidTextAsTextReceiver(valueSource), __uuidTextAsTextValue(value), typeClass)
            }
            return this._appendSqlParenthesis(valueSource, context, false) + ' = ' + this._appendValueParenthesis(value, context, typeClass, false)
        } else {
            return 'lower(' + this._appendSql(valueSource, context, false) + ') = lower(' + this._appendValue(value, context, typeClass, false) + ')'
        }
    }
    _notEqualsInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        const collation = this._connectionConfiguration.insensitiveCollation
        if (collation) {
            // The collate makes a text of the operand it follows (a native uuid too), not of the receiver
            const receiver = this._uuidTextComparedAsText(valueSource, value, false) ? this._uuidTextAsTextReceiver(valueSource) : valueSource
            return this._appendSqlParenthesis(receiver, context, false) + ' <> ' + this._appendValueParenthesis(value, context, typeClass, false) + ' collate ' + this._collationName(collation)
        } else if (collation === '') {
            if (this._uuidTextComparedAsText(valueSource, value, false)) {
                return this._notEqualsInsensitive(context, this._uuidTextAsTextReceiver(valueSource), __uuidTextAsTextValue(value), typeClass)
            }
            return this._appendSqlParenthesis(valueSource, context, false) + ' <> ' + this._appendValueParenthesis(value, context, typeClass, false)
        } else {
            return 'lower(' + this._appendSql(valueSource, context, false) + ') <> lower(' + this._appendValue(value, context, typeClass, false) + ')'
        }
    }
    _lessThan(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._lessThan(context, new ZonedTextInstantOperand(valueSource), __zonedTextInstantValue(value), __registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, true)) {
            return this._lessThan(context, this._uuidTextAsTextReceiver(valueSource), __uuidTextAsTextValue(value), typeClass)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' < ' + this._appendValueParenthesis(value, context, __valueOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
    }
    _greaterThan(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._greaterThan(context, new ZonedTextInstantOperand(valueSource), __zonedTextInstantValue(value), __registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, true)) {
            return this._greaterThan(context, this._uuidTextAsTextReceiver(valueSource), __uuidTextAsTextValue(value), typeClass)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' > ' + this._appendValueParenthesis(value, context, __valueOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
    }
    _lessOrEqual(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._lessOrEqual(context, new ZonedTextInstantOperand(valueSource), __zonedTextInstantValue(value), __registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, true)) {
            return this._lessOrEqual(context, this._uuidTextAsTextReceiver(valueSource), __uuidTextAsTextValue(value), typeClass)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' <= ' + this._appendValueParenthesis(value, context, __valueOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
    }
    _greaterOrEqual(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._greaterOrEqual(context, new ZonedTextInstantOperand(valueSource), __zonedTextInstantValue(value), __registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, true)) {
            return this._greaterOrEqual(context, this._uuidTextAsTextReceiver(valueSource), __uuidTextAsTextValue(value), typeClass)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' >= ' + this._appendValueParenthesis(value, context, __valueOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
    }
    _in(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._in(context, new ZonedTextInstantOperand(valueSource), __zonedTextInstantValue(value), __registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, false)) {
            return this._in(context, this._uuidTextAsTextReceiver(valueSource), __uuidTextAsTextValue(value), typeClass)
        }
        // An empty array can never match, so short-circuit to the false constant.
        // `<x> in ()` is invalid SQL on every engine, so the guard lives here in the
        // base (not duplicated per dialect) — a dialect that does not override this
        // method still emits valid SQL for the empty-array case.
        if (Array.isArray(value) && value.length <= 0) {
            return this._falseValueForCondition()
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' in ' + this._appendSpreadValue(value, context, __valueOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
    }
    _notIn(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._notIn(context, new ZonedTextInstantOperand(valueSource), __zonedTextInstantValue(value), __registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, false)) {
            return this._notIn(context, this._uuidTextAsTextReceiver(valueSource), __uuidTextAsTextValue(value), typeClass)
        }
        // An empty array excludes nothing, so short-circuit to the true constant
        // (`<x> not in ()` is likewise invalid SQL everywhere). See `_in` above.
        if (Array.isArray(value) && value.length <= 0) {
            return this._trueValueForCondition()
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' not in ' + this._appendSpreadValue(value, context, __valueOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
    }
    // Escape clause appended to the LIKE expressions built by the comparison predicates
    // below (`_like` … `_notContainsInsensitive`). `_escapeLikeWildcard` escapes the
    // `%` / `_` / `\` wildcards of the affix predicates using `\` as the escape
    // character, so the engine must be told `\` is the escape: a dialect whose LIKE
    // already treats `\` as its default escape (PostgreSQL, MySQL, MariaDB) leaves this
    // empty, while a dialect that must declare it explicitly (SQLite, Oracle) sets it to
    // " escape '\\'". Dialects that build a different LIKE shape (SQL Server) override
    // the individual predicates instead of relying on this hook.
    _likeEscape(): string {
        return ''
    }
    // How the name of a collation is written after `collate`. A dialect that must quote it overrides this.
    _collationName(collation: string): string {
        return collation
    }
    /** The `collate` the insensitive like predicates write after the pattern: none without the name of a collation */
    _insensitiveCollate(collation: string | undefined): string {
        return collation ? ' collate ' + this._collationName(collation) : ''
    }
    /**
     * The database compares a like case-insensitively without folding the case of both sides (`ilike`): the insensitive
     * like predicates use it when no collation is configured
     */
    _supportILike(): boolean {
        return false
    }
    /** The operator of the insensitive like predicates, negated or not, with the spaces around it */
    _likeInsensitiveOperator(negated: boolean): string {
        if (this._supportILike()) {
            return negated ? ' not ilike ' : ' ilike '
        }
        return negated ? ' not like ' : ' like '
    }
    _like(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        return this._appendSqlParenthesis(valueSource, context, false) + ' like ' + this._appendValue(value, context, typeClass, false) + this._likeEscape()
    }
    _notLike(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        return this._appendSqlParenthesis(valueSource, context, false) + ' not like ' + this._appendValue(value, context, typeClass, false) + this._likeEscape()
    }
    _likeInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        const collation = this._connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return this._appendSqlParenthesis(valueSource, context, false) + this._likeInsensitiveOperator(false) + this._appendValueParenthesis(value, context, typeClass, false) + this._insensitiveCollate(collation) + this._likeEscape()
        } else {
            return 'lower(' + this._appendSql(valueSource, context, false) + ') like lower(' + this._appendValue(value, context, typeClass, false) + ')' + this._likeEscape()
        }
    }
    _notLikeInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        const collation = this._connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return this._appendSqlParenthesis(valueSource, context, false) + this._likeInsensitiveOperator(true) + this._appendValueParenthesis(value, context, typeClass, false) + this._insensitiveCollate(collation) + this._likeEscape()
        } else {
            return 'lower(' + this._appendSql(valueSource, context, false) + ') not like lower(' + this._appendValue(value, context, typeClass, false) + ')' + this._likeEscape()
        }
    }
    /**
     * Glue two already-built SQL fragments into a single string value. Only `_concat`
     * reaches this — the affix patterns have their own methods below, which build each
     * shape in one expression rather than composing calls, because they sit on the
     * emission path of every predicate.
     *
     * Kept as a seam because `||` is not the only way a dialect can be asked to
     * concatenate: Oracle reads NULL as the empty string there, so a connection that
     * cannot live with that installs the functions of the library (`libraryFunctions`) and
     * every concatenation the builder emits goes through it instead. `_concat` and the
     * affix patterns must move together: an affix predicate that propagates NULL while
     * `concat` does not would be its own inconsistency.
     */
    _concatSql(left: string, right: string): string {
        return left + ' || ' + right
    }
    /**
     * The LIKE pattern of the affix predicates: the escaped term with `%` glued to the
     * end, the start, or both. `fold` is the no-collation arm of the insensitive
     * predicates, where the pattern is case-folded and `lower(...)`'s own parenthesis is
     * the only one needed.
     *
     * The method escapes the term itself (rather than receiving it pre-escaped) so a
     * dialect can escape it MORE than once: Oracle's `||` reads NULL as the empty string,
     * so to propagate a NULL term it emits `case when <term> is null then null else <term>
     * || '%' end`, which needs the escaped term twice — and each appearance must be its own
     * emission (a fresh `_escapeLikeWildcard`, hence its own bound parameter), because the
     * library never reuses a placeholder. One method per shape, each a single concatenation:
     * a dialect overrides the three it needs (its concatenation operator, or Oracle's
     * null-handling forms) and pays nothing per call for the generality.
     */
    _likePatternStartingWith(context: SqlBuildContext, value: any, typeClass: DataTypeClass, fold: boolean): string {
        const term = this._escapeLikeWildcard(value, context, typeClass, false)
        return fold ? 'lower(' + term + " || '%')" : '(' + term + " || '%')"
    }
    _likePatternEndingWith(context: SqlBuildContext, value: any, typeClass: DataTypeClass, fold: boolean): string {
        const term = this._escapeLikeWildcard(value, context, typeClass, false)
        return fold ? "lower('%' || " + term + ')' : "('%' || " + term + ')'
    }
    _likePatternContaining(context: SqlBuildContext, value: any, typeClass: DataTypeClass, fold: boolean): string {
        const term = this._escapeLikeWildcard(value, context, typeClass, false)
        return fold ? "lower('%' || " + term + " || '%')" : "('%' || " + term + " || '%')"
    }
    /** An affix predicate with an empty text: true for every text (`not`: false), null for a null text */
    _likeAnyText(context: SqlBuildContext, valueSource: ToSql, negated: boolean): string {
        return this._appendSqlParenthesis(valueSource, context, false) + (negated ? " not like '%'" : " like '%'")
    }
    _startsWith(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, false)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' like ' + this._likePatternStartingWith(context, value, typeClass, false) + this._likeEscape()
    }
    _notStartsWith(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, true)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' not like ' + this._likePatternStartingWith(context, value, typeClass, false) + this._likeEscape()
    }
    _endsWith(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, false)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' like ' + this._likePatternEndingWith(context, value, typeClass, false) + this._likeEscape()
    }
    _notEndsWith(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, true)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' not like ' + this._likePatternEndingWith(context, value, typeClass, false) + this._likeEscape()
    }
    _startsWithInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, false)
        }
        return this._startsWithInsensitiveText(context, valueSource, value, typeClass)
    }
    _startsWithInsensitiveText(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        const collation = this._connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return this._appendSqlParenthesis(valueSource, context, false) + this._likeInsensitiveOperator(false) + this._likePatternStartingWith(context, value, typeClass, false) + this._insensitiveCollate(collation) + this._likeEscape()
        } else {
            return 'lower(' + this._appendSql(valueSource, context, false) + ') like ' + this._likePatternStartingWith(context, value, typeClass, true) + this._likeEscape()
        }
    }
    _notStartsWithInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, true)
        }
        return this._notStartsWithInsensitiveText(context, valueSource, value, typeClass)
    }
    _notStartsWithInsensitiveText(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        const collation = this._connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return this._appendSqlParenthesis(valueSource, context, false) + this._likeInsensitiveOperator(true) + this._likePatternStartingWith(context, value, typeClass, false) + this._insensitiveCollate(collation) + this._likeEscape()
        } else {
            return 'lower(' + this._appendSql(valueSource, context, false) + ') not like ' + this._likePatternStartingWith(context, value, typeClass, true) + this._likeEscape()
        }
    }
    _endsWithInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, false)
        }
        return this._endsWithInsensitiveText(context, valueSource, value, typeClass)
    }
    _endsWithInsensitiveText(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        const collation = this._connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return this._appendSqlParenthesis(valueSource, context, false) + this._likeInsensitiveOperator(false) + this._likePatternEndingWith(context, value, typeClass, false) + this._insensitiveCollate(collation) + this._likeEscape()
        } else {
            return 'lower(' + this._appendSql(valueSource, context, false) + ') like ' + this._likePatternEndingWith(context, value, typeClass, true) + this._likeEscape()
        }
    }
    _notEndsWithInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, true)
        }
        return this._notEndsWithInsensitiveText(context, valueSource, value, typeClass)
    }
    _notEndsWithInsensitiveText(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        const collation = this._connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return this._appendSqlParenthesis(valueSource, context, false) + this._likeInsensitiveOperator(true) + this._likePatternEndingWith(context, value, typeClass, false) + this._insensitiveCollate(collation) + this._likeEscape()
        } else {
            return 'lower(' + this._appendSql(valueSource, context, false) + ') not like ' + this._likePatternEndingWith(context, value, typeClass, true) + this._likeEscape()
        }
    }
    _contains(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, false)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' like ' + this._likePatternContaining(context, value, typeClass, false) + this._likeEscape()
    }
    _notContains(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, true)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' not like ' + this._likePatternContaining(context, value, typeClass, false) + this._likeEscape()
    }
    _containsInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, false)
        }
        return this._containsInsensitiveText(context, valueSource, value, typeClass)
    }
    _containsInsensitiveText(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        const collation = this._connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return this._appendSqlParenthesis(valueSource, context, false) + this._likeInsensitiveOperator(false) + this._likePatternContaining(context, value, typeClass, false) + this._insensitiveCollate(collation) + this._likeEscape()
        } else {
            return 'lower(' + this._appendSql(valueSource, context, false) + ') like ' + this._likePatternContaining(context, value, typeClass, true) + this._likeEscape()
        }
    }
    _notContainsInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, true)
        }
        return this._notContainsInsensitiveText(context, valueSource, value, typeClass)
    }
    _notContainsInsensitiveText(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        const collation = this._connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return this._appendSqlParenthesis(valueSource, context, false) + this._likeInsensitiveOperator(true) + this._likePatternContaining(context, value, typeClass, false) + this._insensitiveCollate(collation) + this._likeEscape()
        } else {
            return 'lower(' + this._appendSql(valueSource, context, false) + ') not like ' + this._likePatternContaining(context, value, typeClass, true) + this._likeEscape()
        }
    }
    // SqlComparator2
    _between(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._between(context, new ZonedTextInstantOperand(valueSource), __zonedTextInstantValue(value), __zonedTextInstantValue(value2), __registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, true) || this._uuidTextComparedAsText(valueSource, value2, true)) {
            return this._between(context, this._uuidTextAsTextReceiver(valueSource), __uuidTextAsTextValue(value), __uuidTextAsTextValue(value2), typeClass)
        }
        // Both bounds are compared against the SAME receiver, so they are widened together: one
        // fractional bound decides the data type of the pair.
        const bounds = [value, value2]
        const boundClass = __valueOperandClassOf(typeClass, bounds)
        const boundNeedsTypeCast = this._operandClassNeedsTypeCast(typeClass, boundClass)
        return this._appendSqlParenthesis(valueSource, context, false) + ' between ' + this._appendValueParenthesis(value, context, boundClass, boundNeedsTypeCast) + ' and ' + this._appendValueParenthesis(value2, context, boundClass, boundNeedsTypeCast)
    }
    _notBetween(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._notBetween(context, new ZonedTextInstantOperand(valueSource), __zonedTextInstantValue(value), __zonedTextInstantValue(value2), __registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, true) || this._uuidTextComparedAsText(valueSource, value2, true)) {
            return this._notBetween(context, this._uuidTextAsTextReceiver(valueSource), __uuidTextAsTextValue(value), __uuidTextAsTextValue(value2), typeClass)
        }
        // Both bounds are compared against the SAME receiver, so they are widened together: one
        // fractional bound decides the data type of the pair.
        const bounds = [value, value2]
        const boundClass = __valueOperandClassOf(typeClass, bounds)
        const boundNeedsTypeCast = this._operandClassNeedsTypeCast(typeClass, boundClass)
        return this._appendSqlParenthesis(valueSource, context, false) + ' not between ' + this._appendValueParenthesis(value, context, boundClass, boundNeedsTypeCast) + ' and ' + this._appendValueParenthesis(value2, context, boundClass, boundNeedsTypeCast)
    }
    // SqlOperationStatic0
    _pi(_context: SqlBuildContext): string {
        return 'pi()'
    }
    _random(_context: SqlBuildContext): string {
        return 'random()'
    }
    _currentDate(_context: SqlBuildContext): string {
        return 'current_date'
    }
    _currentTime(_context: SqlBuildContext): string {
        return 'current_time'
    }
    _currentTimestamp(_context: SqlBuildContext): string {
        return 'current_timestamp'
    }
    /** The date and time of now in the zone of the database, without zone: the current date and time */
    _currentPlainDateTime(context: SqlBuildContext): string {
        return this._currentTimestamp(context)
    }
    /** The instant of now, with all the digits of the fraction of a second the database gives: the current date and time */
    _currentInstant(context: SqlBuildContext): string {
        return this._currentTimestamp(context)
    }
    _default(_context: SqlBuildContext): string {
        return 'default'
    }
    _trueValue(): string {
        return 'true'
    }
    _true(_context: SqlBuildContext): string {
        return this._trueValue()
    }
    _trueValueForCondition(): string {
        return 'true'
    }
    _trueForCondition(_context: SqlBuildContext): string {
        return this._trueValueForCondition()
    }
    _falseValue(): string {
        return 'false'
    }
    _false(_context: SqlBuildContext): string {
        return this._falseValue()
    }
    _falseValueForCondition(): string {
        return 'false'
    }
    _falseForCondition(_context: SqlBuildContext): string {
        return this._falseValueForCondition()
    }
    // SqlOperationStatic01
    _const(context: SqlBuildContext, value: any, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this._appendValue(value, context, typeClass, forceTypeCast)
    }
    _constForCondition(context: SqlBuildContext, value: any, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this._appendConditionValue(value, context, typeClass, forceTypeCast)
    }
    _exists(context: SqlBuildContext, value: any, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return 'exists(' + this._appendValue(value, context, typeClass, forceTypeCast) + ')'
    }
    _notExists(context: SqlBuildContext, value: any, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return 'not exists(' + this._appendValue(value, context, typeClass, forceTypeCast) + ')'
    }
    // INTERNAL to the builders, deliberately NOT on the `SqlBuilder` interface: it is only ever reached as
    // `this._escapeLikeWildcard(...)` from the `like`/`startsWith`/`contains` emitters, and dialects override it. Its
    // argument order (`value` first) differs from every interface-dispatched op, so exposing it would let a value
    // source be built over it and emit its arguments in the wrong order.
    _escapeLikeWildcard(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (typeof value === 'string') {
            if (likeWildcardOrEscape.test(value)) {
                value = value.replaceAll('\\', '\\\\')
                value = value.replaceAll('%', '\\%')
                value = value.replaceAll('_', '\\_')
            }
            return this._appendValue(value, context, typeClass, forceTypeCast)
        } else {
            const backslash = this._literalBackslash()
            return "replace(replace(replace(" + this._appendValue(value, context, typeClass, forceTypeCast) + ", '" + backslash + "', '" + backslash + backslash + "'), '%', '" + backslash + "%'), '_', '" + backslash + "_')"
        }
    }
    // SqlFunction0
    _negate(context: SqlBuildContext, valueSource: ToSql): string {
        const sql = this._appendConditionSql(valueSource, context, false)
        if (!sql) {
            return sql
        }
        if (sql === this._trueValueForCondition()) {
            return this._falseValueForCondition()
        } else if (sql === this._falseValueForCondition()) {
            return this._trueValueForCondition()
        }

        if (this._needParenthesis(valueSource)) {
            return 'not (' + sql + ')'
        }
        return 'not ' + sql
    }
    _collate(context: SqlBuildContext, valueSource: ToSql, collation: string): string {
        // `<expr> collate <name>`. The receiver is parenthesised only when it needs it
        // (`_appendSqlParenthesis`), and the whole `collate` expression is wrapped when it is
        // embedded as an operand via `_operationsThatNeedParenthesis()._collate` — no hard-coded
        // parenthesis. The name of the collation is written by `_collationName`.
        return this._appendSqlParenthesis(valueSource, context, false) + ' collate ' + this._collationName(collation)
    }
    _toLowerCase(context: SqlBuildContext, valueSource: ToSql): string {
        return 'lower(' + this._appendSql(valueSource, context, false) + ')'
    }
    _toUpperCase(context: SqlBuildContext, valueSource: ToSql): string {
        return 'upper(' + this._appendSql(valueSource, context, false) + ')'
    }
    _length(context: SqlBuildContext, valueSource: ToSql): string {
        return 'length(' + this._appendSql(valueSource, context, false) + ')'
    }
    _trim(context: SqlBuildContext, valueSource: ToSql): string {
        return 'trim(' + this._appendSql(valueSource, context, false) + ')'
    }
    _trimLeft(context: SqlBuildContext, valueSource: ToSql): string {
        return 'ltrim(' + this._appendSql(valueSource, context, false) + ')'
    }
    _trimRight(context: SqlBuildContext, valueSource: ToSql): string {
        return 'rtrim(' + this._appendSql(valueSource, context, false) + ')'
    }
    _reverse(context: SqlBuildContext, valueSource: ToSql): string {
        return 'reverse(' + this._appendSql(valueSource, context, false) + ')'
    }
    /**
     * The numeric kind of the SQL an operand emits:
     *
     * - `approximate`: a floating point expression.
     * - `exact`: an integer or fixed point expression. Engines divide two exact operands
     *   exactly — or as an integer division, dropping the fractional part entirely.
     * - `unknown`: the declared type doesn't say. A `RealsType` of the user is declared by the
     *   application and may be backed by either (a DECIMAL money column, say), and anything
     *   that is not a value source is a bound value or a raw fragment.
     *
     * Engines apply different rules to each — division, rounding tie-breaks — so a dialect
     * telling them apart asks here instead of guessing from the emitted string. **When the
     * kind is `unknown` the caller must take the safe branch**, which is always to cast.
     */
    _numericKindOf(operand: any): 'approximate' | 'exact' | 'unknown' {
        if (!isValueSource(operand)) {
            return 'unknown'
        }
        switch (__sqlFamilyOf(__classOf(__asNodeValueSource(operand)))) {
            case 'approximate numeric':
                return 'approximate'
            case 'exact numeric':
                return 'exact'
            default:
                return 'unknown'
        }
    }
    _appendCastAsDouble(sql: string): string {
        return 'cast(' + sql + ' as real)'
    }
    _appendCastAsInteger(sql: string): string {
        return 'cast(' + sql + ' as integer)'
    }
    _asDouble(context: SqlBuildContext, valueSource: ToSql): string {
        return this._appendCastAsDouble(this._appendSqlParenthesis(valueSource, context, false))
    }
    _asInt(context: SqlBuildContext, valueSource: ToSql): string {
        // The value is rounded first (the declared type is an integer one) and then cast,
        // so the emitted SQL type matches the type declared to the user. Without the cast
        // the expression stays a floating point one, and any later integer arithmetic is
        // computed in floating point, silently losing precision beyond 2^53.
        return this._appendCastAsInteger(this._round(context, valueSource))
    }
    _asBigint(context: SqlBuildContext, valueSource: ToSql): string {
        return this._appendCastAsInteger(this._round(context, valueSource))
    }
    _abs(context: SqlBuildContext, valueSource: ToSql): string {
        return 'abs(' + this._appendSql(valueSource, context, false) + ')'
    }
    _ceil(context: SqlBuildContext, valueSource: ToSql): string {
        return 'ceil(' + this._appendSql(valueSource, context, false) + ')'
    }
    _floor(context: SqlBuildContext, valueSource: ToSql): string {
        return 'floor(' + this._appendSql(valueSource, context, false) + ')'
    }
    _round(context: SqlBuildContext, valueSource: ToSql): string {
        return 'round(' + this._appendSql(valueSource, context, false) + ')'
    }
    _exp(context: SqlBuildContext, valueSource: ToSql): string {
        return 'exp(' + this._appendSql(valueSource, context, false) + ')'
    }
    _ln(context: SqlBuildContext, valueSource: ToSql): string {
        return 'ln(' + this._appendSql(valueSource, context, false) + ')'
    }
    _log10(context: SqlBuildContext, valueSource: ToSql): string {
        return 'log(' + this._appendSql(valueSource, context, false) + ')'
    }
    _sqrt(context: SqlBuildContext, valueSource: ToSql): string {
        return 'sqrt(' + this._appendSql(valueSource, context, false) + ')'
    }
    _cbrt(context: SqlBuildContext, valueSource: ToSql): string {
        // No portable native CBRT exists across engines, and `power(x, 1/3)` returns NaN
        // (or an error) for negative x on every engine except PostgreSQL. Emulate the cube
        // root as `sign(x) * power(abs(x), 1/3)` so it works for the full real domain.
        //
        // The exponent is spelled with an exponent marker so every engine reads it as an
        // approximate (floating point) literal. Written as `1.0 / 3.0` it is an exact
        // literal on MySQL / MariaDB (DECIMAL) and SQL Server (numeric), where the division
        // truncates to a handful of decimals and the exponent loses most of its digits.
        return 'sign(' + this._appendSql(valueSource, context, false) + ') * power(' + this._cbrtRadicand(context, valueSource) + ', 1.0e0 / 3.0e0)'
    }
    _cbrtRadicand(context: SqlBuildContext, valueSource: ToSql): string {
        return 'abs(' + this._appendSql(valueSource, context, false) + ')'
    }
    _sign(context: SqlBuildContext, valueSource: ToSql): string {
        return 'sign(' + this._appendSql(valueSource, context, false) + ')'
    }
    _acos(context: SqlBuildContext, valueSource: ToSql): string {
        return 'acos(' + this._appendSql(valueSource, context, false) + ')'
    }
    _asin(context: SqlBuildContext, valueSource: ToSql): string {
        return 'asin(' + this._appendSql(valueSource, context, false) + ')'
    }
    _atan(context: SqlBuildContext, valueSource: ToSql): string {
        return 'atan(' + this._appendSql(valueSource, context, false) + ')'
    }
    _cos(context: SqlBuildContext, valueSource: ToSql): string {
        return 'cos(' + this._appendSql(valueSource, context, false) + ')'
    }
    _cot(context: SqlBuildContext, valueSource: ToSql): string {
        return 'cot(' + this._appendSql(valueSource, context, false) + ')'
    }
    _sin(context: SqlBuildContext, valueSource: ToSql): string {
        return 'sin(' + this._appendSql(valueSource, context, false) + ')'
    }
    _tan(context: SqlBuildContext, valueSource: ToSql): string {
        return 'tan(' + this._appendSql(valueSource, context, false) + ')'
    }
    _zonedDateTimeUnsupported(): never {
        throw new TsSqlProcessingError({ reason: 'UNSUPPORTED_QUERY' }, 'A zoned date and time (zonedDateTime) needs a database that computes with the rules of the time zones, Oracle or PostgreSQL: this database has none')
    }
    /** The function of the library that replaces ignoring the case of the text, when the database has one (SQLite) */
    _replaceAllInsensitiveFunction(): string | undefined {
        return undefined
    }
    /** Whether a zonedDateTime is kept as its RFC 9557 text: its SQL is that text */
    _zonedKeptAsText(): boolean {
        return false
    }
    /**
     * A comparison of a zoned date and time kept as text (see _zonedKeptAsText), which is the comparison of their
     * instants, as on the databases with zones and as Temporal's compare (its text compares its wall clock)
     */
    _isZonedTextComparison(typeClass: DataTypeClass): boolean {
        return this._zonedKeptAsText() && __isZonedDateTimeClass(typeClass)
    }
    /** The text of a uuid */
    _asString(context: SqlBuildContext, valueSource: ToSql): string {
        return this._appendSqlParenthesis(valueSource, context, false)
    }
    _asNullValue(context: SqlBuildContext, typeClass: DataTypeClass): string {
        // The literal null is not a parameter
        const adapterContext = this._typeAdapterContextOf(context)
        adapterContext.prepareParam(undefined, undefined, false, typeClass, __sqlDataTypeOf(typeClass))
        adapterContext.valueSentToDB = null
        let result
        result = this._nextTypeAdapter.transformPlaceholder('null', adapterContext)
        adapterContext.clearParam()
        return result
    }
    // Oracle recursive
    _prior(context: SqlBuildContext, valueSource: ToSql): string {
        return 'prior ' + this._appendSql(valueSource, context, false)
    }
    // SqlFunction1
    _valueWhenNull(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        return 'coalesce(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value, context, __valueOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) + ')'
    }
    _nullIfValue(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        return 'nullif(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value, context, __valueOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) + ')'
    }
    _and(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        context.resultingOperation = undefined
        const sql = this._appendConditionSql(valueSource, context, false)
        const op = context.resultingOperation
        context.resultingOperation = undefined
        // With nothing on the left the value stands alone, and in a select it needs its type as any other value
        const sql2 = this._appendConditionValue(value, context, typeClass, !sql)
        const op2 = context.resultingOperation
        context.resultingOperation = undefined
        if (!sql || sql === this._trueValueForCondition()) {
            // sql === this._trueValueForCondition() reduce unnecesary ands allowing dynamic queries
            context.resultingOperation = op2
            return sql2
        } else if (!sql2 || sql2 === this._trueValueForCondition()) {
            // sql2 === this._trueValueForCondition() reduce unnecesary ands allowing dynamic queries
            context.resultingOperation = op
            return sql
        } else {
            let result
            if (op === '_or') {
                result = '(' + sql + ')'
            } else {
                result = sql
            }
            result += ' and '
            if (op2 === '_or') {
                result += '(' + sql2 + ')'
            } else {
                result += sql2
            }
            context.resultingOperation = '_and'
            return result
        }
    }
    _or(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        context.resultingOperation = undefined
        const sql = this._appendConditionSql(valueSource, context, false)
        const op = context.resultingOperation
        context.resultingOperation = undefined
        // With nothing on the left the value stands alone, and in a select it needs its type as any other value
        const sql2 = this._appendConditionValue(value, context, typeClass, !sql)
        const op2 = context.resultingOperation
        context.resultingOperation = undefined
        if (!sql || sql === this._falseValueForCondition()) {
            // !sql || sql === this._falseValueForCondition() reduce unnecesary ors allowing dynamic queries
            context.resultingOperation = op2
            return sql2
        } else if (!sql2 || sql2 === this._falseValueForCondition()) {
            // !sql2 || sql2 === this._falseValueForCondition() reduce unnecesary ors allowing dynamic queries
            context.resultingOperation = op
            return sql
        } else {
            let result
            if (op === '_and') {
                result = '(' + sql + ')'
            } else {
                result = sql
            }
            result += ' or '
            if (op2 === '_and') {
                result += '(' + sql2 + ')'
            } else {
                result += sql2
            }
            context.resultingOperation = '_or'
            return result
        }
    }
    _concat(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        return this._concatSql(
            this._isEmptyTextKnownWhenTheQueryIsBuilt(valueSource) ? "''" : this._appendSqlParenthesisExcluding(valueSource, context, '_concat', false),
            this._isEmptyTextKnownWhenTheQueryIsBuilt(value) ? "''" : this._appendValueParenthesisExcluding(value, context, typeClass, '_concat', false)
        )
    }
    /**
     * `concatIgnoringNull`: a NULL operand counts as the empty string. A separate operation from
     * `_concat`, with its own semantics and its own spelling per dialect. An operand already NULL
     * at build time is dropped; one that may be NULL is neutralised; one that cannot costs nothing.
     * A chain needs no walking here — the append excludes this operation from parenthesis, so the
     * inner node renders through this method again and stays flat.
     *
     * What is emitted here — `coalesce(x, '') || …` — needs no compatibility gate: `||` and
     * `coalesce` are available on every version of both engines. It is preferred over the native
     * NULL-ignoring `concat(x, …)`, which PostgreSQL has and SQLite only from 3.44, because
     * `coalesce` is no function call on either engine (a `CoalesceExpr` node / a `NotNull` jump,
     * both short-circuiting) while `concat` is one, and because PostgreSQL declares `concat`
     * STABLE, which bars it from an expression index or a generated column.
     */
    _concatIgnoringNull(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        if (this._isNullValue(value)) {
            if (this._isNullValue(valueSource)) {
                // Nothing left to concatenate: the empty string is what the operation answers.
                return "''"
            }
            return this._appendSqlParenthesisExcluding(valueSource, context, '_concatIgnoringNull', false)
        }
        if (this._isNullValue(valueSource)) {
            return this._appendValueParenthesisExcluding(value, context, typeClass, '_concatIgnoringNull', false)
        }
        return this._appendConcatIgnoringNull(context, valueSource, value, typeClass)
    }
    /**
     * Glues two operands that both survived the build-time NULL check above — the only part of
     * `concatIgnoringNull` a dialect changes. This base form is PostgreSQL's and SQLite's: `||`
     * propagates NULL, so each operand that may carry one is neutralised first.
     *
     * What is emitted needs no compatibility gate: `||` and `coalesce` are available on every
     * version of both engines. It is preferred over the native NULL-ignoring `concat(x, …)`, which
     * PostgreSQL has and SQLite only from 3.44, because `coalesce` is no function call on either
     * engine (a `CoalesceExpr` node / a `NotNull` jump, both short-circuiting) while `concat` is
     * one, and because PostgreSQL declares `concat` STABLE, which bars it from an expression index
     * or a generated column.
     */
    _appendConcatIgnoringNull(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        let left: string
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(valueSource)) {
            left = "''"
        } else {
            left = this._appendSqlParenthesisExcluding(valueSource, context, '_concatIgnoringNull', false)
            if (this._isOptionalValue(valueSource)) {
                left = "coalesce(" + left + ", '')"
            }
        }
        let right: string
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            right = "''"
        } else {
            right = this._appendValueParenthesisExcluding(value, context, typeClass, '_concatIgnoringNull', false)
            if (this._isOptionalValue(value)) {
                right = "coalesce(" + right + ", '')"
            }
        }
        return left + ' || ' + right
    }
    // The substr/substring family. These mirror the two JavaScript methods of the same
    // names, which differ ONLY in how they treat a negative index:
    //   'abcdef'.substr(-2)    === 'ef'       (counts from the end)
    //   'abcdef'.substring(-2) === 'abcdef'   (clamps the index to 0)
    // The `+ 1` below converts JS's 0-based index to SQL's 1-based one. It is correct for a
    // NON-NEGATIVE index only: for a negative one JS and SQL already agree on the meaning,
    // so adding 1 shifts the answer by a character. Each negative case is therefore resolved
    // HERE, at build time, where the sign of a literal is known and the emitted SQL stays as
    // clean as the common path's.
    //
    // This family is written in SQLite's form, and SQLite is the dialect that reaches it —
    // every other dialect overrides the negative arms with its own idiom.
    //
    // A value-source index cannot be resolved at build time (the sign is unknown until the
    // query runs) and keeps the `+ 1`: see LIMITATIONS.md.
    _substrToEnd(context: SqlBuildContext, valueSource: ToSql, value: any, _typeClass: DataTypeClass): string {
        if (typeof value === 'number') {
            if (value < 0) {
                // SQLite counts a negative start from the end and clamps an out-of-range one
                // to the whole string, which is exactly `String.prototype.substr`.
                return 'substr(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value, context, __registeredDataType('int'), false) + ')'
            }
            return 'substr(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value + 1, context, __registeredDataType('int'), false) + ')'
        } else {
            return 'substr(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValueParenthesis(value, context, __registeredDataType('int'), false) + ' + 1)'
        }
    }
    _substringToEnd(context: SqlBuildContext, valueSource: ToSql, value: any, _typeClass: DataTypeClass): string {
        if (typeof value === 'number') {
            // `String.prototype.substring` clamps a negative index to 0 — unlike `substr`,
            // it never counts from the end — so the clamp is applied before the `+ 1` and
            // the emitted SQL is the same one a 0 would have produced.
            const start = value < 0 ? 0 : value
            return 'substr(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(start + 1, context, __registeredDataType('int'), false) + ')'
        } else {
            return 'substr(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValueParenthesis(value, context, __registeredDataType('int'), false) + ' + 1)'
        }
    }
    /**
     * Whether a value given to an operation needs its type written in the SQL: the class of the data type of the
     * operation says it is an integer and the value is sent as a floating point number (a fraction compared with an
     * int, see the operand classes of the data types). PostgreSQL resolves a bare `$n` from the operator around it
     * (`int4 = $n` pins `$n` to int4) and refuses the fraction before it sees the value; only PostgreSQL acts on
     * `forceTypeCast`, so every other dialect writes the same SQL
     */
    _operandNeedsTypeCast(typeClass: DataTypeClass, value: any): boolean {
        return this._operandClassNeedsTypeCast(typeClass, __valueOperandClassOf(typeClass, value))
    }
    /** Whether a value of the class given, in an operation of the data type of typeClass, needs its type written: see _operandNeedsTypeCast */
    _operandClassNeedsTypeCast(typeClass: DataTypeClass, operandClass: DataTypeClass): boolean {
        return operandClass !== typeClass && __isIntegerSql(typeClass) && __sqlFamilyOf(operandClass) === 'approximate numeric'
    }
    _moduloRequiresFloatHandling(typeClass: DataTypeClass, value: any): boolean {
        // `_modulo` only receives the receiver's column type, but the
        // overloaded-number dispatcher promotes the result to `double` whenever
        // either operand is a floating-point value (a `double` or `RealsType`
        // receiver, or an `int` receiver modulo'd by a `double` or `RealsType`
        // operand or a fractional literal). Detect that here so the dialects whose
        // `%` operator rejects floating-point operands (PostgreSQL, SQL Server) can
        // switch to their numeric form regardless of which side is the double.
        // Pure integer / bigint operands keep the plain `%` form (those engines
        // accept it).
        if (__sqlFamilyOf(typeClass) === 'approximate numeric') {
            return true
        }
        if (isValueSource(value)) {
            return __sqlFamilyOf(__classOf(__asNodeValueSource(value))) === 'approximate numeric'
        }
        return typeof value === 'number' && !Number.isInteger(value)
    }
    _power(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        return 'power(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value, context, __arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) + ')'
    }
    _logn(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        // The public API `value.logn(n)` means log base n of value, i.e. `log_n(value)`.
        // PostgreSQL, MariaDB, MySQL, SQLite and Oracle all spell this as `LOG(base, value)`
        // — base first. SQL Server's LOG is `LOG(value, base)` and overrides this method.
        return 'log(' + this._appendValue(value, context, __arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) + ', ' + this._appendSql(valueSource, context, false) + ')'
    }
    _roundn(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        return 'round(' + this._appendSql(valueSource, context, false) + ', ' + this._appendRoundnScale(value, context, typeClass) + ')'
    }
    /**
     * The scale of roundn is a whole number of decimals, which TypeScript can't express: a number whose value sent to
     * the database (after the type adapter, which can scale it) is fractional is sent rounded, ties away from zero (the
     * rule of round), as an int, so every database receives the same scale. Anything else is kept, and everything with
     * usePlatformDependentRound
     */
    _roundnScale(value: any, typeClass: DataTypeClass): { value: any, typeClass: DataTypeClass } {
        const argumentClass = __arithmeticOperandClassOf(typeClass, value)
        if (typeof value === 'number' && !this._connectionConfiguration.usePlatformDependentRound) {
            const sent = this._transformParamToDB(value, argumentClass)
            if (typeof sent === 'number' && Number.isFinite(sent) && !Number.isInteger(sent)) {
                return { value: Math.sign(sent) * Math.round(Math.abs(sent)), typeClass: __registeredDataType('int') }
            }
        }
        return { value, typeClass: argumentClass }
    }
    /**
     * The database truncates a fractional scale of round (SQLite, SQL Server, Oracle) instead of rounding it as the
     * other databases do: a scale that is a value source and isn't an integer is written rounded
     */
    _roundnTruncatesTheScale(): boolean {
        return false
    }
    /** The SQL that rounds an expression to an integer, for the scale of roundn */
    _appendRoundToInteger(sql: string): string {
        return 'round(' + sql + ')'
    }
    /** The operand is an integer as sent to the database: a number, a constant or a value source of an integer type */
    _isIntegerOperand(value: any, typeClass: DataTypeClass): boolean {
        // As sent to the database: a type adapter can turn a fractional number into an integer one
        if (typeof value === 'number') {
            return Number.isInteger(this._transformParamToDB(value, typeClass))
        }
        if (isValueSource(value)) {
            const nodeValue = __asNodeValueSource(value)
            if (nodeValue.isConstValue()) {
                return Number.isInteger(this._transformParamToDB(nodeValue.getConstValue(), __classOf(nodeValue)))
            }
            return __isIntegerSql(__classOf(nodeValue))
        }
        return false
    }
    /** The scale of roundn: a fractional number is rounded, and a value source that isn't an integer where the database truncates it */
    _appendRoundnScale(value: any, context: SqlBuildContext, typeClass: DataTypeClass): string {
        const scale = this._roundnScale(value, typeClass)
        const sql = this._appendValue(scale.value, context, scale.typeClass, false)
        if (this._roundnTruncatesTheScale() && !this._connectionConfiguration.usePlatformDependentRound && isValueSource(scale.value) && !this._isIntegerOperand(scale.value, scale.typeClass)) {
            return this._appendRoundToInteger(sql)
        }
        return sql
    }
    _minimumBetweenTwoValues(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        return 'least(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value, context, __arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) + ')'
    }
    _maximumBetweenTwoValues(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        return 'greatest(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value, context, __arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) + ')'
    }
    /**
     * Shared min/max builder for the dialects whose native `least`/`greatest` (or
     * `iif`) IGNORES a NULL operand — PostgreSQL and SQL Server. `minValue`/`maxValue`
     * compute their result optionality with `__mergeOptional` (optional if EITHER operand
     * is optional, the same rule `add`/`subtract`/`concat` use); that OR rule **is** the
     * NULL-propagates (poison) contract — a required receiver with an optional argument is
     * typed optional precisely because the library anticipates the argument's NULL reaching
     * the result. Oracle / MySQL / MariaDB (`least`/`greatest`) and SQLite (`min`/`max`)
     * already deliver poison natively and keep the plain base emission; PostgreSQL and SQL
     * Server route here to match the type they declare.
     *
     * Emits the leanest form the build-time optionality allows — only null-check operands
     * that CAN be null:
     *   - both required → `<inner>` (no CASE — nothing can be null).
     *   - one optional  → `case when <that one> is null then null else <inner> end`.
     *   - both optional → `case when a is null or b is null then null else <inner> end`.
     * `<inner>` is `_minAndMaxValueSelection` — the bare `least`/`greatest` here (the coherent
     * base form); `functionName` is `'least'` for the smaller value, `'greatest'` for the
     * larger. SQL Server overrides `_minAndMaxValueSelection` to emulate the pair with `iif`
     * on versions where `least`/`greatest` do not exist, so the poison CASE built here stays
     * dialect-agnostic while each server still emits SQL it accepts.
     *
     * Two opt-outs (the maintainer's principle: what the database provides natively wins,
     * an opt-in is the last resort):
     *   - `ignoreNullInMinAndMaxValue` — keep the native ignore-NULL behaviour (no CASE).
     *   - `userFunction` (the function of the library, with `libraryFunctions` installed) — a
     *     null-propagating function emitted as `func(a, b)`, so the operand is not repeated.
     *
     * The operand appears twice in the optional cases (null check + `<inner>`); accepted,
     * because only a value the DATABASE resolves is checked at all — a constant's null state
     * is settled while the query is built — and the user-function opt-in exists for the rare
     * expensive value-source receiver.
     */
    _minAndMaxValueBetweenTwoValuesPoisoningNull(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass, userFunction: string | undefined, functionName: string): string {
        const argumentClass = __arithmeticOperandClassOf(typeClass, value)
        const argumentNeedsTypeCast = this._operandClassNeedsTypeCast(typeClass, argumentClass)
        if (this._connectionConfiguration.ignoreNullInMinAndMaxValue) {
            // Opt-out: keep the engine's native least/greatest, which ignores a NULL operand.
            return this._minAndMaxValueSelection(context, valueSource, value, argumentClass, functionName, argumentNeedsTypeCast)
        }
        if (userFunction) {
            // Opt-in: a user-provided null-propagating function; it poisons NULL itself, no CASE.
            return userFunction + '(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value, context, argumentClass, argumentNeedsTypeCast) + ')'
        }
        if (this._isNullValue(valueSource) || this._isNullValue(value)) {
            // A NULL operand poisons the result, and this operand is already known to be NULL
            // here, so the result is NULL: asking the database to compute a value it cannot
            // reach is pure noise.
            return this._asNullValue(context, argumentClass)
        }
        const receiverOptional = this._canBeNullWhenTheQueryRuns(valueSource)
        const operandOptional = this._canBeNullWhenTheQueryRuns(value)
        if (!receiverOptional && !operandOptional) {
            // Nothing can be null, emit the bare native form.
            return this._minAndMaxValueSelection(context, valueSource, value, argumentClass, functionName, argumentNeedsTypeCast)
        }
        // Build the null check first so its parameters are appended before the inner's.
        let nullCheck: string
        if (receiverOptional && operandOptional) {
            nullCheck = this._isNull(context, valueSource) + ' or ' + this._isNull(context, value)
        } else if (receiverOptional) {
            nullCheck = this._isNull(context, valueSource)
        } else {
            nullCheck = this._isNull(context, value)
        }
        return 'case when ' + nullCheck + ' then null else ' + this._minAndMaxValueSelection(context, valueSource, value, argumentClass, functionName, argumentNeedsTypeCast) + ' end'
    }
    /**
     * The bare two-value min/max selection with NO null handling: `<functionName>(a, b)`,
     * i.e. `least` / `greatest` — the coherent base form, used by PostgreSQL (and reachable
     * by any dialect that keeps `least`/`greatest`). SQL Server overrides this to emulate
     * the pair with `iif` on the versions where `least`/`greatest` do not exist.
     */
    _minAndMaxValueSelection(context: SqlBuildContext, valueSource: ToSql, value: any, argumentClass: DataTypeClass, functionName: string, argumentNeedsTypeCast: boolean): string {
        return functionName + '(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value, context, argumentClass, argumentNeedsTypeCast) + ')'
    }
    _add(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        return this._appendSqlParenthesisExcluding(valueSource, context, '_add', false) + ' + ' + this._appendValueParenthesisExcluding(value, context, __arithmeticOperandClassOf(typeClass, value), '_add', this._operandNeedsTypeCast(typeClass, value))
    }
    _subtract(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        return this._appendSqlParenthesisExcluding(valueSource, context, '_subtract', false) + ' - ' + this._appendValueParenthesis(value, context, __arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
    }
    _multiply(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        return this._appendSqlParenthesisExcluding(valueSource, context, '_multiply', false) + ' * ' + this._appendValueParenthesisExcluding(value, context, __arithmeticOperandClassOf(typeClass, value), '_multiply', this._operandNeedsTypeCast(typeClass, value))
    }
    _divide(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        // `divide` always yields a double — it mirrors JavaScript's `/`, which has no
        // integer division. Engines are not so kind: dividing two exact operands either
        // truncates the quotient (MySQL / MariaDB cut it at div_precision_increment
        // decimals) or drops the fraction outright (`1 / 3` is `0` on PostgreSQL and
        // SQL Server). A single floating point operand makes the whole division floating
        // point on every dialect, so the cast is emitted only when neither operand is
        // already known to be one.
        const dividend = this._appendSqlParenthesis(valueSource, context, false)
        const divisor = this._appendValueParenthesis(value, context, __arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
        if (this._numericKindOf(valueSource) === 'approximate' || this._numericKindOf(value) === 'approximate') {
            return dividend + ' / ' + divisor
        }
        return this._appendCastAsDouble(dividend) + ' / ' + divisor
    }
    _modulo(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        return this._appendSqlParenthesis(valueSource, context, false) + ' % ' + this._appendValueParenthesis(value, context, __arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
    }
    _atan2(context: SqlBuildContext, valueSource: ToSql, value: any, typeClass: DataTypeClass): string {
        return 'atan2(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value, context, __arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) + ')'
    }
    // SqlFunction2
    /**
     * `String.prototype.substr` clamps a negative count to 0 (`'abcdef'.substr(2, -1)` is
     * `''`), while SQL either rejects a negative length outright (PostgreSQL: "negative
     * substring length not allowed") or reads it as something else entirely (`left(x, -1)`
     * means "all but the last character"). A literal count is clamped here, at build time.
     * A value-source count keeps its own value: see LIMITATIONS.md.
     */
    _clampSubstrCount(count: any): any {
        if (typeof count === 'number' && count < 0) {
            return 0
        }
        return count
    }
    _substr(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, _typeClass: DataTypeClass): string {
        value2 = this._clampSubstrCount(value2)
        if (typeof value === 'number') {
            if (value < 0) {
                // The 3-argument form does NOT clamp an out-of-range negative start the way
                // the 2-argument one does: `substr('abcdef', -10, 2)` is '' here, where JS
                // clamps the start to 0 and answers 'ab'. So the tail is taken with the
                // 2-argument form — which clamps — and the count applied to that tail. This
                // nests rather than guarding with `max(start, -length(x))` so the receiver is
                // still referenced ONCE: a guard would emit it (and bind it) twice.
                return 'substr(substr(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value, context, __registeredDataType('int'), false) + '), 1, ' + this._appendValue(value2, context, __registeredDataType('int'), false) + ')'
            }
            return 'substr(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value + 1, context, __registeredDataType('int'), false) + ', ' + this._appendValue(value2, context, __registeredDataType('int'), false) + ')'
        } else {
            return 'substr(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValueParenthesis(value, context, __registeredDataType('int'), false) + ' + 1, ' + this._appendValue(value2, context, __registeredDataType('int'), false) + ')'
        }
    }
    _substring(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, _typeClass: DataTypeClass): string {
        if (typeof value === 'number' && typeof value2 === 'number') {
            // `String.prototype.substring` clamps both indexes to 0 and SWAPS them when
            // start > end: `'abcdef'.substring(2, 0)` is 'ab', not an error. Emitting the
            // arguments as given produced a negative length, which PostgreSQL rejects
            // outright ("negative substring length not allowed") — a crash on a legal call.
            const [start, end] = this._clampAndOrderSubstringBounds(value, value2)
            return 'substr(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(start + 1, context, __registeredDataType('int'), false) + ', ' + this._appendValue(end - start, context, __registeredDataType('int'), false) + ')'
        }
        if (typeof value === 'number') {
            const start = value < 0 ? 0 : value
            if (start === 0) {
                return 'substr(' + this._appendSql(valueSource, context, false) + ', 1, ' + this._appendValue(value2, context, __registeredDataType('int'), false) + ')'
            }
            return 'substr(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(start + 1, context, __registeredDataType('int'), false) + ', ' + this._appendValue(value2, context, __registeredDataType('int'), false) + ' - ' + this._appendValue(start, context, __registeredDataType('int'), false) + ')'
        } else {
            return 'substr(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValueParenthesis(value, context, __registeredDataType('int'), false) + ' + 1, ' + this._appendValue(value2, context, __registeredDataType('int'), false) + ' - ' + this._appendValue(value, context, __registeredDataType('int'), false) + ')'
        }
    }
    /**
     * `String.prototype.substring`'s index handling: each index is clamped to 0, and the two
     * are swapped when start > end. Both indexes must be known at build time.
     */
    _clampAndOrderSubstringBounds(start: number, end: number): [number, number] {
        const s = start < 0 ? 0 : start
        const e = end < 0 ? 0 : end
        return s > e ? [e, s] : [s, e]
    }
    _replaceAll(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string {
        return this._replaceAllOrEmptyFind(context, valueSource, value, value2, typeClass, false)
    }
    _replaceAllInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string {
        return this._replaceAllOrEmptyFind(context, valueSource, value, value2, typeClass, true)
    }
    /**
     * replaceAll and replaceAllInsensitive with an empty text to look for put the replacement at every position, as
     * `String.prototype.replaceAll` does, where the database has a way (`_replaceAllEmptyFind`); the replace of every
     * database gives the text as it is. An empty text known when the query is built writes that way alone, whatever
     * `allowEmptyString` says; a text to look for computed by the query (a column, an expression) writes it in a case
     * when the connection allows the empty string and the database tells an empty text (`_emptyTextCondition`). See the
     * README of this folder.
     */
    _replaceAllOrEmptyFind(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass, insensitive: boolean): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            if (this._supportReplaceAllEmptyFind()) {
                return this._replaceAllEmptyFind(context, valueSource, value2, typeClass)
            }
            return this._replaceText(context, valueSource, value, value2, typeClass)
        }
        if (this._connectionConfiguration.allowEmptyString && isValueSource(value) && !this._isValueKnownWhenTheQueryIsBuilt(value) && !(insensitive && this._replaceTextInsensitivePutsEmptyFind()) && this._supportReplaceAllEmptyFind()) {
            const condition = this._emptyTextCondition(context, value, typeClass)
            if (condition !== undefined) {
                const emptyFind = this._replaceAllEmptyFind(context, valueSource, value2, typeClass)
                const replace = insensitive ? this._replaceTextInsensitive(context, valueSource, value, value2, typeClass) : this._replaceText(context, valueSource, value, value2, typeClass)
                return 'case when ' + condition + ' then ' + emptyFind + ' else ' + replace + ' end'
            }
        }
        return insensitive ? this._replaceTextInsensitive(context, valueSource, value, value2, typeClass) : this._replaceText(context, valueSource, value, value2, typeClass)
    }
    /** Whether the database can put the replacement at every position of a text (`_replaceAllEmptyFind`) */
    _supportReplaceAllEmptyFind(): boolean {
        return false
    }
    /** The text with the replacement at every position, also at the start and at the end: `'aBcb'` and `'X'` give `'XaXBXcXbX'` */
    _replaceAllEmptyFind(context: SqlBuildContext, valueSource: ToSql, value2: any, typeClass: DataTypeClass): string {
        return this._replaceText(context, valueSource, '', value2, typeClass)
    }
    /** The condition true when a text of the query is empty, or undefined when the database doesn't tell it from null */
    _emptyTextCondition(context: SqlBuildContext, value: any, typeClass: DataTypeClass): string | undefined {
        return 'length(' + this._appendValue(value, context, typeClass, false) + ') = 0'
    }
    /** Whether the case-insensitive replace already puts the replacement at every position for an empty text to look for */
    _replaceTextInsensitivePutsEmptyFind(): boolean {
        return false
    }
    _replaceText(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string {
        return 'replace(' + this._appendSql(valueSource, context, false) + ', ' + this._appendReplaceOperand(value, context, typeClass) + ', ' + this._appendReplaceOperand(value2, context, typeClass) + ')'
    }
    /** The text to look for or the replacement of a replace: an empty text known when the query is built is the literal `''` */
    _appendReplaceOperand(value: any, context: SqlBuildContext, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return "''"
        }
        return this._appendValue(value, context, typeClass, false)
    }
    /**
     * Case-insensitive `replaceAll`. The base form is the SQLite behaviour: emit the
     * function of the library (`_replaceAllInsensitiveFunction`) when the connection has it, and
     * otherwise fall back to plain case-sensitive `replace(...)` — documented, never an
     * error. The engines whose `REPLACE`/`REGEXP_REPLACE` can fold case override this:
     * SQL Server / Oracle (collation-driven), MySQL / MariaDB / PostgreSQL (regex-driven).
     */
    _replaceTextInsensitive(context: SqlBuildContext, valueSource: ToSql, value: any, value2: any, typeClass: DataTypeClass): string {
        const fn = this._replaceAllInsensitiveFunction()
        if (fn) {
            return fn + '(' + this._appendSql(valueSource, context, false) + ', ' + this._appendReplaceOperand(value, context, typeClass) + ', ' + this._appendReplaceOperand(value2, context, typeClass) + ')'
        }
        return this._replaceText(context, valueSource, value, value2, typeClass)
    }
    /**
     * Escape a search term for use as a regular-expression pattern in the regex-driven
     * `replaceAllInsensitive` engines (MySQL / MariaDB / PostgreSQL). Mirrors
     * `_escapeLikeWildcard`: a known string literal is escaped in JS at build time (the
     * regex metacharacter set) and bound as a parameter; a value source is escaped at the
     * SQL level with nested `replace(...)`. The backslash is escaped first so the
     * backslashes added for the other metacharacters are not doubled again.
     */
    _escapeRegexpForReplace(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (typeof value === 'string') {
            return this._appendValue(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), context, typeClass, forceTypeCast)
        }
        const backslash = this._literalBackslash()
        let sql = this._appendRegexpTextToEscape(value, context, typeClass, forceTypeCast)
        sql = "replace(" + sql + ", '" + backslash + "', '" + backslash + backslash + "')"
        const metachars = '.*+?^${}()|[]'
        for (let i = 0, length = metachars.length; i < length; i++) {
            const ch = metachars[i]!
            sql = "replace(" + sql + ", '" + ch + "', '" + backslash + ch + "')"
        }
        return sql
    }
    /**
     * Escape the REPLACEMENT string of the regex-driven `replaceAllInsensitive`
     * (PostgreSQL / MySQL / MariaDB) — the twin of {@link _escapeRegexpForReplace} for the
     * search term. In `regexp_replace(src, pattern, replacement, …)` the replacement is NOT
     * literal the way `replaceAll`'s is: on PostgreSQL and MariaDB a backslash starts a
     * substitution (`\1` is a backreference, `\&` the whole match); MySQL's ICU engine adds
     * `$` (`$0` / `$1`). Left unescaped, a `\` (or `$`) in the user's replacement is
     * interpreted, so `replaceAllInsensitive` would diverge from `replaceAll` (always literal)
     * and from its case-sensitive twin. Escaping keeps the replacement literal on both.
     * Base = PostgreSQL / MariaDB: only the backslash is a metacharacter. MySQL adds `$`.
     * Mirrors {@link _escapeRegexpForReplace}: a string literal is escaped in JS at build time
     * (bound as a param); a value source is escaped at the SQL level with nested `replace`. An empty text known when the
     * query is built is the literal `''`.
     */
    _escapeRegexpReplacement(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return "''"
        }
        return this._escapeRegexpReplacementText(value, context, typeClass, forceTypeCast)
    }
    _escapeRegexpReplacementText(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (typeof value === 'string') {
            return this._appendValue(value.replaceAll('\\', '\\\\'), context, typeClass, forceTypeCast)
        }
        const backslash = this._literalBackslash()
        return "replace(" + this._appendRegexpTextToEscape(value, context, typeClass, forceTypeCast) + ", '" + backslash + "', '" + backslash + backslash + "')"
    }
    /** A text of the query escaped in the SQL for regexp_replace, as it is written inside the replace that escapes it */
    _appendRegexpTextToEscape(value: any, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this._appendValue(value, context, typeClass, forceTypeCast)
    }
    _typedConst(context: SqlBuildContext, value: any, typeClass: DataTypeClass): string {
        // A const that must carry its type (see _typedOperand)
        return this._const(context, value, typeClass, true)
    }
    _typedConstForCondition(context: SqlBuildContext, value: any, typeClass: DataTypeClass): string {
        return this._constForCondition(context, value, typeClass, true)
    }
    _typedOperand<T>(operand: T, _operation: string | undefined, _otherOperand?: unknown, _otherOperand2?: unknown): T {
        // The operand of an operation, written with its type when the database can't learn it from the other
        // operands (see PostgreSqlSqlBuilder); no other database needs it
        return operand
    }
    _forceTypeCastInCallArguments(): boolean {
        // The argument types decide which overload of a function or procedure the database calls
        return false
    }
    _buildCallProcedure(context: SqlBuildContext, procedureName: string, procedureParams: readonly AnyValueSource[]): string {
        const forceTypeCast = this._forceTypeCastInCallArguments()
        let result = 'call ' + this._escape(procedureName, false, true) + '('
        if (procedureParams.length > 0) {
            result += this._appendSql(procedureParams[0]!, context, forceTypeCast)

            for (let i = 1, length = procedureParams.length; i < length; i++) {
                result += ', ' + this._appendSql(procedureParams[i]!, context, forceTypeCast)
            }
        }

        return result + ')'
    }
    /*
     * The function is selected as any other value of a select, so its result is converted by its type as a column is
     * (`_appendColumnValue`): the uuid of a database that doesn't store it as text is read as text, as its parameters
     * are sent in the form it's stored
     */
    _buildCallFunction(context: SqlBuildContext, functionCall: AnyValueSource): string {
        return 'select ' + this._appendResultColumnProjection(functionCall, this._appendColumnValue(functionCall, context, true), context)
    }
    _appendFunctionCall(context: SqlBuildContext, functionName: string, functionParams: readonly AnyValueSource[]): string {
        const forceTypeCast = this._forceTypeCastInCallArguments()
        let result = this._escape(functionName, false, true) + '('
        if (functionParams.length > 0) {
            result += this._appendSql(functionParams[0]!, context, forceTypeCast)

            for (let i = 1, length = functionParams.length; i < length; i++) {
                result += ', ' + this._appendSql(functionParams[i]!, context, forceTypeCast)
            }
        }

        return result + ')'
    }
    _fragment(context: SqlBuildContext, sql: TemplateStringsArray, sqlParams: AnyValueSource[]): string {
        if (sqlParams.length <= 0) {
            return sql[0]!
        }
        let result = ''
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            result += sql[i]
            result += this._appendFragmentParam(sqlParams[i]!, context)
        }
        result += sql[sql.length - 1]
        return result
    }
    /** A value of a fragment (`fragment.sql`), written where the user's SQL puts it */
    _appendFragmentParam(value: AnyValueSource, context: SqlBuildContext): string {
        return this._appendConditionSql(value, context, false)
    }
    _rawFragment(context: SqlBuildContext, sql: TemplateStringsArray, sqlParams: Array<AnyValueSource | IExecutableSelectQuery<any, any, any> | IExecutableInsertQuery<any, any> | IExecutableUpdateQuery<any, any> | IExecutableDeleteQuery<any, any>>): string {
        if (sqlParams.length <= 0) {
            return sql[0]!
        }
        let result = ''
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            result += sql[i]
            result += this._appendRawFragmentParam(sqlParams[i]!, context)
        }
        result += sql[sql.length - 1]
        return result
    }
    /** A value or a query of a raw fragment (`rawFragment`), written where the user's SQL puts it */
    _appendRawFragmentParam(value: AnyValueSource | IExecutableSelectQuery<any, any, any> | IExecutableInsertQuery<any, any> | IExecutableUpdateQuery<any, any> | IExecutableDeleteQuery<any, any>, context: SqlBuildContext): string {
        return this._appendSql(value, context, false)
    }
    _rawFragmentTableName(context: SqlBuildContext, tableOrView: AnyTableOrView): string {
        return this._appendTableOrViewNameForFrom(tableOrView, context)
    }
    _rawFragmentTableAlias(context: SqlBuildContext, tableOrView: AnyTableOrView): string {
        const forceAliasFor = context.forceAliasFor
        const forceAliasAs = context.forceAliasAs
        const as = __asTableOrViewRoot(tableOrView).__as
        const prefix = this._supportTableAliasWithAs() ? 'as ' : ''

        if (forceAliasFor === tableOrView && forceAliasAs) {
            return prefix + this._escape(forceAliasAs, true)
        } else if (as) {
            return prefix + this._escape(as, true)
        }
        return ''
    }
    _countAll(_context: SqlBuildContext): string {
        return 'count(*)'
    }
    _count(context: SqlBuildContext, value: any): string {
        return 'count(' + this._appendSql(value, context, false) + ')'
    }
    _countDistinct(context: SqlBuildContext, value: any): string {
        return 'count(distinct ' + this._appendSql(value, context, false) + ')'
    }
    _max(context: SqlBuildContext, value: any): string {
        if (this._zonedKeptAsText() && isValueSource(value) && __isZonedDateTimeClass(__classOf(__asNodeValueSource(value)))) {
            return this._zonedTextMinOrMax('max', context, __asNodeValueSource(value))
        }
        return 'max(' + this._appendSql(value, context, false) + ')'
    }
    _min(context: SqlBuildContext, value: any): string {
        if (this._zonedKeptAsText() && isValueSource(value) && __isZonedDateTimeClass(__classOf(__asNodeValueSource(value)))) {
            return this._zonedTextMinOrMax('min', context, __asNodeValueSource(value))
        }
        return 'min(' + this._appendSql(value, context, false) + ')'
    }
    /**
     * min or max of a zoned date and time kept as text, by its instant as Temporal's compare: of a text of fixed width of
     * its instant followed by its text, the text after it (of the same instant in two zones, either one)
     */
    _zonedTextMinOrMax(_kind: 'min' | 'max', _context: SqlBuildContext, _value: ToSql): string {
        return this._zonedDateTimeUnsupported()
    }
    _sum(context: SqlBuildContext, value: any): string {
        return 'sum(' + this._appendSql(value, context, false) + ')'
    }
    _sumDistinct(context: SqlBuildContext, value: any): string {
        return 'sum(distinct ' + this._appendSql(value, context, false) + ')'
    }
    _average(context: SqlBuildContext, value: any): string {
        return 'avg(' + this._averageOperandSql(context, value) + ')'
    }
    _averageDistinct(context: SqlBuildContext, value: any): string {
        return 'avg(distinct ' + this._averageOperandSql(context, value) + ')'
    }
    _anyValue(context: SqlBuildContext, value: any): string {
        return 'any_value(' + this._appendSql(value, context, false) + ')'
    }
    _averageOperandSql(context: SqlBuildContext, value: any): string {
        // `average` exposes a fractional NumberValueSource on the typed surface of every
        // dialect, but an engine averaging an exact operand answers in an exact type, and
        // each one loses a different amount of the fraction: SQL Server truncates to the
        // integer itself (`avg({1, 2, 4})` is `2`, not `2.333`), MySQL / MariaDB answer in
        // DECIMAL cut at div_precision_increment decimals (`1.6667`, not
        // `1.6666666666666667`). Casting an exact operand homogenises the result without
        // making the caller wrap the column themselves.
        if (this._numericKindOf(value) === 'exact') {
            return this._appendCastAsDouble(this._appendSql(value, context, false))
        }
        return this._appendSql(value, context, false)
    }
    _stringConcat(context: SqlBuildContext, separator: string | undefined, value: any): string {
        if (separator === undefined || separator === null) {
            return 'group_concat(' + this._appendSql(value, context, false) + ')'
        } else if (separator === '') {
            return 'group_concat(' + this._appendSql(value, context, false) + ", '')"
        } else {
            return 'group_concat(' + this._appendSql(value, context, false) + ', ' + this._appendValue(separator, context, __registeredDataType('string'), false) + ')'
        }
    }
    _stringConcatDistinct(context: SqlBuildContext, separator: string | undefined, value: any): string {
        if (separator === undefined || separator === null) {
            return 'group_concat(distinct ' + this._appendSql(value, context, false) + ')'
        } else if (separator === '') {
            return 'group_concat(distinct ' + this._appendSql(value, context, false) + ", '')"
        } else {
            return 'group_concat(distinct ' + this._appendSql(value, context, false) + ', ' + this._appendValue(separator, context, __registeredDataType('string'), false) + ')'
        }
    }
}
