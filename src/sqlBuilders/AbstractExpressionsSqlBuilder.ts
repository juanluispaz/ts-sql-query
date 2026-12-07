import type { SqlBuildContext } from './SqlBuildContext.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { CustomBooleanTypeAdapter } from '../typeAdapters/TypeAdapter.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { isIntegerSql, sqlFamilyOf, isBooleanValueSource } from '../typeSystem/sqlFamilyQuestions.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import { UuidTextAsTextOperand, hasUuidText, isUuidOperand, isUuidText, uuidTextAsTextValue } from './uuidTextSql.js'
import { classOf, sqlDataTypeOf, typeAdapterOfValueSource } from '../nodes/adaptedTypeClass.js'
import { isZonedDateTimeClass } from '../typeSystem/familyQuestions.js'
import { registeredDataType } from '../typeSystem/dataTypeRegistry.js'
import { arithmeticOperandClassOf, valueOperandClassOf } from '../typeSystem/dataTypeClasses.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { ZonedTextInstantOperand, zonedTextInstantValue } from './temporalSql.js'
import { AbstractSqlBuilderCore } from './AbstractSqlBuilderCore.js'
import type { SqlPart } from '../nodes/queryPart.js'
import { ColumnNode } from '../nodes/column.js'
import { ValueSourceNode, expectSqlPart, nodeOf } from '../nodes/ValueSourceNode.js'
import { SqlOperation1Node, type SqlOperation1BaseNode } from '../nodes/operations.js'
import { SqlOperation1IfValueNode } from '../nodes/ifValue.js'
import type { ConnectionConfiguration } from '../queryRunners/QueryRunner.js'

// The characters of the names of collations written without quotes on MariaDB and MySQL (`utf8mb4_bin`): `#` would
// start a comment there
const collationName = /^[\p{L}\p{N}_$]+$/u

/** A character that a pattern of like reads as a wildcard (`%`, `_`) or as its escape (the backslash) */
const likeWildcardOrEscape = /[\\%_]/

export abstract class AbstractExpressionsSqlBuilder<CONFIG extends ConnectionConfiguration = ConnectionConfiguration> extends AbstractSqlBuilderCore<CONFIG> {
    /**
     * The text of a uuid (`asString()`) keeps the type of the uuid of the database (SQL Server's uniqueidentifier,
     * MariaDB's native UUID): where it meets a text that isn't a uuid it must be converted to a text, in a column of a
     * compound query whose other arm has another text (the database gives the column the type of the uuid) and in a
     * comparison (_uuidTextComparedAsText): SQL Server rejects the other text, MariaDB's native UUID makes it NULL
     */
    protected _uuidTextKeepsTheUuidType(): boolean {
        return false
    }
    /** The value is the text of a uuid that keeps the type of the uuid of the database (_uuidTextKeepsTheUuidType) */
    protected _isUuidTextOfTheUuidType(value: unknown): boolean {
        return this._uuidTextKeepsTheUuidType() && isUuidText(value)
    }
    /** The text of a uuid written as a text where it meets a text that isn't a uuid (_uuidTextKeepsTheUuidType) */
    _appendUuidTextAsText(sql: string): string {
        return sql
    }
    /**
     * A comparison where the text of a uuid in the database meets a text that may not be a uuid, or that orders: the
     * text of the uuid is compared as a text. An equality with another uuid compares the uuids, as the column can be
     * read by its index.
     */
    protected _uuidTextComparedAsText(valueSource: SqlPart, value: unknown, orders: boolean): boolean {
        if (!this._uuidTextKeepsTheUuidType()) {
            return false
        }
        if (isUuidText(valueSource)) {
            return orders || !isUuidOperand(value)
        }
        return hasUuidText(value)
    }
    /** The receiver of a comparison of the text of a uuid as a text (_uuidTextComparedAsText) */
    protected _uuidTextAsTextReceiver(valueSource: SqlPart): SqlPart {
        if (isUuidText(valueSource)) {
            return new UuidTextAsTextOperand(valueSource)
        }
        return valueSource
    }

    /*
     * Comparators
     */
    // SqlComparator0
    _isNull(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isValueKnownWhenTheQueryIsBuilt(valueSource)) {
            return this._isNullWhenSent(valueSource, undefined) ? this._trueValueForCondition() : this._falseValueForCondition()
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' is null'
    }
    _isNotNull(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this._isValueKnownWhenTheQueryIsBuilt(valueSource)) {
            return this._isNullWhenSent(valueSource, undefined) ? this._falseValueForCondition() : this._trueValueForCondition()
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' is not null'
    }
    /**
     * Whether the value is known when the query is built (a constant), not one the database resolves; null and undefined
     * are known too (`_isNullValue` tells them apart): a null check of such a value is settled while the query is built
     */
    private _isValueKnownWhenTheQueryIsBuilt(value: unknown): boolean {
        if (value === null || value === undefined) {
            return true
        }
        return value instanceof ValueSourceNode && value.isConstValue()
    }
    /**
     * Whether the value is an empty text known when the query is built (`''` or a constant `''`): the text operations
     * write it as what it means (the literal `''`, a like that matches every text), whatever the connection does with an
     * empty text it sends (`allowEmptyString`). See the README of this folder.
     */
    protected _isEmptyTextKnownWhenTheQueryIsBuilt(value: unknown): boolean {
        if (value === '') {
            return true
        }
        if (!(value instanceof ValueSourceNode)) {
            return false
        }
        const node = value.valueSource
        return node.isConstValue() && node.getConstValue() === ''
    }
    protected _isNullValue(value: unknown): boolean {
        if (value === null || value === undefined) {
            return true
        }
        if (!(value instanceof ValueSourceNode) || !value.isConstValue()) {
            return false
        }
        const valueSourceValue = value.getConstValue()
        return valueSourceValue === null || valueSourceValue === undefined
    }
    /**
     * Whether the value reaches the database as null: a null known when the query is built, or an empty text known then
     * that its conversion sends as null (the connection without `allowEmptyString`, unless a type adapter sends another
     * value). typeClass is the class a value that is not a value source is sent with. For a comparison with null
     * (`isNull`, the `is` of SQL Server); the text operations write an empty text as what it means instead
     * (`_isEmptyTextKnownWhenTheQueryIsBuilt`)
     */
    protected _isNullWhenSent(value: unknown, typeClass: DataTypeClass | undefined): boolean {
        if (this._isNullValue(value)) {
            return true
        }
        if (!this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return false
        }
        return this._isNullSent(this._emptyTextSent(value, typeClass))
    }
    /** What the conversion of the position of an empty text known when the query is built sends (_isNullWhenSent) */
    protected _emptyTextSent(value: unknown, typeClass: DataTypeClass | undefined): unknown {
        const valueClass = value instanceof ValueSourceNode ? classOf(value.valueSource) : typeClass
        return this._transformParamToDB('', valueClass ?? registeredDataType('string'))
    }
    /** Whether the database takes the value sent as null */
    protected _isNullSent(sent: unknown): boolean {
        return sent === null || sent === undefined
    }
    /**
     * Whether the database is the one deciding if this value is NULL. A constant carries its
     * value already, so its null state is settled while the query is built and no runtime check
     * over it can ever change: only a value the database resolves needs one emitted.
     *
     * Narrower than `_isOptionalValue`, which answers the DECLARED optionality — the one that
     * governs the result type — and so still reports a constant holding a value as optional.
     */
    protected _canBeNullWhenTheQueryRuns(value: unknown): boolean {
        if (this._isValueKnownWhenTheQueryIsBuilt(value)) {
            return this._isNullValue(value)
        }
        return this._isOptionalValue(value)
    }
    protected _isOptionalValue(value: unknown): boolean {
        if (this._isNullValue(value)) {
            return true
        }
        if (!(value instanceof ValueSourceNode)) {
            return false
        }
        return value.optionalType !== 'required'
    }
    /** A concat of one operand: a `concat`, or a `concatIfValue`, which is its receiver when it has no value */
    protected _isConcatOfOneOperand(node: unknown): node is SqlOperation1BaseNode {
        if (!(node instanceof SqlOperation1Node) && !(node instanceof SqlOperation1IfValueNode && node.receiverWhenNoValue)) {
            return false
        }
        return node.operation === '_concat'
    }
    /** Whether a concat of one operand leaves its operand out: a `concatIfValue` without a value */
    protected _concatIgnoresItsOperand(node: SqlOperation1BaseNode): boolean {
        return node instanceof SqlOperation1IfValueNode && !this._isValue(node.value)
    }
    /**
     * The comparison of two boolean columns with the same custom boolean type adapter, written over the values they
     * store (`before`, the first column, `between`, the second, `after`); undefined when the operands are not that
     */
    protected _sameBooleanColumnsComparison(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        before: string,
        between: string,
        after: string,
    ): string | undefined {
        if (!(valueSource instanceof ColumnNode) || !(value instanceof ColumnNode)) {
            return undefined
        }
        const nodeValueSource = valueSource.column()
        const nodeValue = value.column()
        if (!isBooleanValueSource(nodeValueSource) || !isBooleanValueSource(nodeValue)) {
            return undefined
        }
        const valueSourceTypeAdapter = typeAdapterOfValueSource(nodeValueSource)
        const valueTypeAdapter = typeAdapterOfValueSource(nodeValue)
        if (
            valueSourceTypeAdapter instanceof CustomBooleanTypeAdapter &&
            valueTypeAdapter instanceof CustomBooleanTypeAdapter &&
            valueSourceTypeAdapter.trueValue === valueTypeAdapter.trueValue &&
            valueSourceTypeAdapter.falseValue === valueTypeAdapter.falseValue
        ) {
            return before + this._appendRawColumnName(nodeValueSource, context) + between + this._appendRawColumnName(nodeValue, context) + after
        }
        return undefined
    }
    // SqlComparator1
    _equals(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._equals(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, false)) {
            return this._equals(context, this._uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        const sameBooleanColumns = this._sameBooleanColumnsComparison(context, valueSource, value, '', ' = ', '')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' = ' + this._appendValueOperandParenthesis(value, context, typeClass)
    }
    _notEquals(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._notEquals(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, false)) {
            return this._notEquals(context, this._uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        const sameBooleanColumns = this._sameBooleanColumnsComparison(context, valueSource, value, '', ' <> ', '')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' <> ' + this._appendValueOperandParenthesis(value, context, typeClass)
    }
    _is(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._is(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        const sameBooleanColumns = this._sameBooleanColumnsComparison(context, valueSource, value, '', ' is not distinct from ', '')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return (
            this._appendSqlParenthesis(valueSource, context, false) + ' is not distinct from ' + this._appendValueOperandParenthesis(value, context, typeClass)
        )
    }
    _isNot(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._isNot(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        const sameBooleanColumns = this._sameBooleanColumnsComparison(context, valueSource, value, '', ' is distinct from ', '')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' is distinct from ' + this._appendValueOperandParenthesis(value, context, typeClass)
    }
    _equalsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            // The collate makes a text of the operand it follows (a native uuid too), not of the receiver
            const receiver = this._uuidTextComparedAsText(valueSource, value, false) ? this._uuidTextAsTextReceiver(valueSource) : valueSource
            return (
                this._appendSqlParenthesis(receiver, context, false) +
                ' = ' +
                this._appendValueParenthesis(value, context, typeClass, false) +
                ' collate ' +
                this._collationName(collation)
            )
        } else if (collation === '') {
            if (this._uuidTextComparedAsText(valueSource, value, false)) {
                return this._equalsInsensitive(context, this._uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
            }
            return this._appendSqlParenthesis(valueSource, context, false) + ' = ' + this._appendValueParenthesis(value, context, typeClass, false)
        } else {
            return 'lower(' + this._appendSql(valueSource, context, false) + ') = lower(' + this._appendValue(value, context, typeClass, false) + ')'
        }
    }
    _notEqualsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            // The collate makes a text of the operand it follows (a native uuid too), not of the receiver
            const receiver = this._uuidTextComparedAsText(valueSource, value, false) ? this._uuidTextAsTextReceiver(valueSource) : valueSource
            return (
                this._appendSqlParenthesis(receiver, context, false) +
                ' <> ' +
                this._appendValueParenthesis(value, context, typeClass, false) +
                ' collate ' +
                this._collationName(collation)
            )
        } else if (collation === '') {
            if (this._uuidTextComparedAsText(valueSource, value, false)) {
                return this._notEqualsInsensitive(context, this._uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
            }
            return this._appendSqlParenthesis(valueSource, context, false) + ' <> ' + this._appendValueParenthesis(value, context, typeClass, false)
        } else {
            return 'lower(' + this._appendSql(valueSource, context, false) + ') <> lower(' + this._appendValue(value, context, typeClass, false) + ')'
        }
    }
    _lessThan(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._lessThan(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, true)) {
            return this._lessThan(context, this._uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' < ' + this._appendValueOperandParenthesis(value, context, typeClass)
    }
    _greaterThan(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._greaterThan(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, true)) {
            return this._greaterThan(context, this._uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' > ' + this._appendValueOperandParenthesis(value, context, typeClass)
    }
    _lessOrEqual(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._lessOrEqual(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, true)) {
            return this._lessOrEqual(context, this._uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' <= ' + this._appendValueOperandParenthesis(value, context, typeClass)
    }
    _greaterOrEqual(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._greaterOrEqual(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, true)) {
            return this._greaterOrEqual(context, this._uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' >= ' + this._appendValueOperandParenthesis(value, context, typeClass)
    }
    _in(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._in(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, false)) {
            return this._in(context, this._uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        // `<x> in ()` is invalid SQL on every engine: an empty list never matches
        if (Array.isArray(value) && value.length <= 0) {
            return this._falseValueForCondition()
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' in ' + this._appendSpreadValueOperand(value, context, typeClass)
    }
    _notIn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._notIn(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this._uuidTextComparedAsText(valueSource, value, false)) {
            return this._notIn(context, this._uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        // `<x> not in ()` is invalid SQL on every engine: an empty list excludes nothing
        if (Array.isArray(value) && value.length <= 0) {
            return this._trueValueForCondition()
        }
        return this._appendSqlParenthesis(valueSource, context, false) + ' not in ' + this._appendSpreadValueOperand(value, context, typeClass)
    }
    // The escape clause of the like predicates: `_escapeLikeWildcard` escapes with `\`, which is already the escape of
    // like on PostgreSQL, MySQL and MariaDB; SQLite and Oracle must declare it. SQL Server overrides the predicates instead
    protected _likeEscape(): string {
        return ''
    }
    /**
     * The name of a collation of the configuration or of `collate`: as it is when it is made of the characters of the
     * names of collations of the database, otherwise quoted as an identifier (the database says if it exists)
     */
    protected _collationName(collation: string): string {
        if (this._unquotedCollationName().test(collation)) {
            return collation
        }
        return this._forceAsIdentifier(collation)
    }
    /** An expression that matches a whole name of a collation the database accepts without quotes */
    protected _unquotedCollationName(): RegExp {
        return collationName
    }
    /** The `collate` the insensitive like predicates write after the pattern: none without the name of a collation */
    private _insensitiveCollate(collation: string | undefined): string {
        return collation ? ' collate ' + this._collationName(collation) : ''
    }
    /**
     * The database compares a like case-insensitively without folding the case of both sides (`ilike`): the insensitive
     * like predicates use it when no collation is configured
     */
    protected _supportILike(): boolean {
        return false
    }
    /** The operator of the insensitive like predicates, negated or not, with the spaces around it */
    private _likeInsensitiveOperator(negated: boolean): string {
        if (this._supportILike()) {
            return negated ? ' not ilike ' : ' ilike '
        }
        return negated ? ' not like ' : ' like '
    }
    _like(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return this._appendSqlParenthesis(valueSource, context, false) + ' like ' + this._appendValue(value, context, typeClass, false) + this._likeEscape()
    }
    _notLike(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return this._appendSqlParenthesis(valueSource, context, false) + ' not like ' + this._appendValue(value, context, typeClass, false) + this._likeEscape()
    }
    _likeInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                this._likeInsensitiveOperator(false) +
                this._appendValueParenthesis(value, context, typeClass, false) +
                this._insensitiveCollate(collation) +
                this._likeEscape()
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ') like lower(' +
                this._appendValue(value, context, typeClass, false) +
                ')' +
                this._likeEscape()
            )
        }
    }
    _notLikeInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                this._likeInsensitiveOperator(true) +
                this._appendValueParenthesis(value, context, typeClass, false) +
                this._insensitiveCollate(collation) +
                this._likeEscape()
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ') not like lower(' +
                this._appendValue(value, context, typeClass, false) +
                ')' +
                this._likeEscape()
            )
        }
    }
    /**
     * A seam: `||` isn't the only way to concatenate. Oracle reads a null as the empty text there, so with
     * `libraryFunctions` every concatenation goes through the function of the library. `_concat` and the affix patterns
     * must move together: an affix predicate that propagates null where `concat` doesn't would be inconsistent
     */
    protected _concatSql(left: string, right: string): string {
        return left + ' || ' + right
    }
    /**
     * The like pattern of the affix predicates: the escaped term with `%` at the end, the start, or both; `fold` is the
     * arm of the insensitive predicates without a collation, whose pattern is in `lower(...)`. It escapes the term itself
     * so a dialect can write it more than once, each time with its own parameter: Oracle propagates a null term with
     * `case when <term> is null then null else <term> || '%' end`
     */
    protected _likePatternStartingWith(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const term = this._escapeLikeWildcard(value, context, typeClass, false)
        return fold ? 'lower(' + term + " || '%')" : '(' + term + " || '%')"
    }
    protected _likePatternEndingWith(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const term = this._escapeLikeWildcard(value, context, typeClass, false)
        return fold ? "lower('%' || " + term + ')' : "('%' || " + term + ')'
    }
    protected _likePatternContaining(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const term = this._escapeLikeWildcard(value, context, typeClass, false)
        return fold ? "lower('%' || " + term + " || '%')" : "('%' || " + term + " || '%')"
    }
    /** An affix predicate with an empty text: true for every text (`not`: false), null for a null text */
    private _likeAnyText(context: SqlBuildContext, valueSource: SqlPart, negated: boolean): string {
        return this._appendSqlParenthesis(valueSource, context, false) + (negated ? " not like '%'" : " like '%'")
    }
    _startsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, false)
        }
        return (
            this._appendSqlParenthesis(valueSource, context, false) +
            ' like ' +
            this._likePatternStartingWith(context, value, typeClass, false) +
            this._likeEscape()
        )
    }
    _notStartsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, true)
        }
        return (
            this._appendSqlParenthesis(valueSource, context, false) +
            ' not like ' +
            this._likePatternStartingWith(context, value, typeClass, false) +
            this._likeEscape()
        )
    }
    _endsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, false)
        }
        return (
            this._appendSqlParenthesis(valueSource, context, false) +
            ' like ' +
            this._likePatternEndingWith(context, value, typeClass, false) +
            this._likeEscape()
        )
    }
    _notEndsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, true)
        }
        return (
            this._appendSqlParenthesis(valueSource, context, false) +
            ' not like ' +
            this._likePatternEndingWith(context, value, typeClass, false) +
            this._likeEscape()
        )
    }
    _startsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, false)
        }
        return this._startsWithInsensitiveText(context, valueSource, value, typeClass)
    }
    protected _startsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                this._likeInsensitiveOperator(false) +
                this._likePatternStartingWith(context, value, typeClass, false) +
                this._insensitiveCollate(collation) +
                this._likeEscape()
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ') like ' +
                this._likePatternStartingWith(context, value, typeClass, true) +
                this._likeEscape()
            )
        }
    }
    _notStartsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, true)
        }
        return this._notStartsWithInsensitiveText(context, valueSource, value, typeClass)
    }
    protected _notStartsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                this._likeInsensitiveOperator(true) +
                this._likePatternStartingWith(context, value, typeClass, false) +
                this._insensitiveCollate(collation) +
                this._likeEscape()
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ') not like ' +
                this._likePatternStartingWith(context, value, typeClass, true) +
                this._likeEscape()
            )
        }
    }
    _endsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, false)
        }
        return this._endsWithInsensitiveText(context, valueSource, value, typeClass)
    }
    protected _endsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                this._likeInsensitiveOperator(false) +
                this._likePatternEndingWith(context, value, typeClass, false) +
                this._insensitiveCollate(collation) +
                this._likeEscape()
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ') like ' +
                this._likePatternEndingWith(context, value, typeClass, true) +
                this._likeEscape()
            )
        }
    }
    _notEndsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, true)
        }
        return this._notEndsWithInsensitiveText(context, valueSource, value, typeClass)
    }
    protected _notEndsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                this._likeInsensitiveOperator(true) +
                this._likePatternEndingWith(context, value, typeClass, false) +
                this._insensitiveCollate(collation) +
                this._likeEscape()
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ') not like ' +
                this._likePatternEndingWith(context, value, typeClass, true) +
                this._likeEscape()
            )
        }
    }
    _contains(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, false)
        }
        return (
            this._appendSqlParenthesis(valueSource, context, false) +
            ' like ' +
            this._likePatternContaining(context, value, typeClass, false) +
            this._likeEscape()
        )
    }
    _notContains(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, true)
        }
        return (
            this._appendSqlParenthesis(valueSource, context, false) +
            ' not like ' +
            this._likePatternContaining(context, value, typeClass, false) +
            this._likeEscape()
        )
    }
    _containsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, false)
        }
        return this._containsInsensitiveText(context, valueSource, value, typeClass)
    }
    protected _containsInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                this._likeInsensitiveOperator(false) +
                this._likePatternContaining(context, value, typeClass, false) +
                this._insensitiveCollate(collation) +
                this._likeEscape()
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ') like ' +
                this._likePatternContaining(context, value, typeClass, true) +
                this._likeEscape()
            )
        }
    }
    _notContainsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this._likeAnyText(context, valueSource, true)
        }
        return this._notContainsInsensitiveText(context, valueSource, value, typeClass)
    }
    protected _notContainsInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this._supportILike()) {
            return (
                this._appendSqlParenthesis(valueSource, context, false) +
                this._likeInsensitiveOperator(true) +
                this._likePatternContaining(context, value, typeClass, false) +
                this._insensitiveCollate(collation) +
                this._likeEscape()
            )
        } else {
            return (
                'lower(' +
                this._appendSql(valueSource, context, false) +
                ') not like ' +
                this._likePatternContaining(context, value, typeClass, true) +
                this._likeEscape()
            )
        }
    }
    // SqlComparator2
    _between(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._between(
                context,
                new ZonedTextInstantOperand(valueSource),
                zonedTextInstantValue(value),
                zonedTextInstantValue(value2),
                registeredDataType('instant'),
            )
        }
        if (this._uuidTextComparedAsText(valueSource, value, true) || this._uuidTextComparedAsText(valueSource, value2, true)) {
            return this._between(context, this._uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), uuidTextAsTextValue(value2), typeClass)
        }
        // Both bounds are compared against the SAME receiver, so they are widened together: one
        // fractional bound decides the data type of the pair.
        const bounds = [value, value2]
        const boundClass = valueOperandClassOf(typeClass, bounds)
        const boundNeedsTypeCast = this._operandClassNeedsTypeCast(typeClass, boundClass)
        return (
            this._appendSqlParenthesis(valueSource, context, false) +
            ' between ' +
            this._appendValueParenthesis(value, context, boundClass, boundNeedsTypeCast) +
            ' and ' +
            this._appendValueParenthesis(value2, context, boundClass, boundNeedsTypeCast)
        )
    }
    _notBetween(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        if (this._isZonedTextComparison(typeClass)) {
            return this._notBetween(
                context,
                new ZonedTextInstantOperand(valueSource),
                zonedTextInstantValue(value),
                zonedTextInstantValue(value2),
                registeredDataType('instant'),
            )
        }
        if (this._uuidTextComparedAsText(valueSource, value, true) || this._uuidTextComparedAsText(valueSource, value2, true)) {
            return this._notBetween(context, this._uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), uuidTextAsTextValue(value2), typeClass)
        }
        // Both bounds are compared against the SAME receiver, so they are widened together: one
        // fractional bound decides the data type of the pair.
        const bounds = [value, value2]
        const boundClass = valueOperandClassOf(typeClass, bounds)
        const boundNeedsTypeCast = this._operandClassNeedsTypeCast(typeClass, boundClass)
        return (
            this._appendSqlParenthesis(valueSource, context, false) +
            ' not between ' +
            this._appendValueParenthesis(value, context, boundClass, boundNeedsTypeCast) +
            ' and ' +
            this._appendValueParenthesis(value2, context, boundClass, boundNeedsTypeCast)
        )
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
    protected _trueValue(): string {
        return 'true'
    }
    _true(_context: SqlBuildContext): string {
        return this._trueValue()
    }
    protected _trueValueForCondition(): string {
        return 'true'
    }
    _trueForCondition(_context: SqlBuildContext): string {
        return this._trueValueForCondition()
    }
    protected _falseValue(): string {
        return 'false'
    }
    _false(_context: SqlBuildContext): string {
        return this._falseValue()
    }
    protected _falseValueForCondition(): string {
        return 'false'
    }
    _falseForCondition(_context: SqlBuildContext): string {
        return this._falseValueForCondition()
    }
    // SqlOperationStatic01
    _const(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this._appendValue(value, context, typeClass, forceTypeCast)
    }
    _constForCondition(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this._appendConditionValue(value, context, typeClass, forceTypeCast)
    }
    _exists(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return 'exists(' + this._appendValue(value, context, typeClass, forceTypeCast) + ')'
    }
    _notExists(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return 'not exists(' + this._appendValue(value, context, typeClass, forceTypeCast) + ')'
    }
    // INTERNAL to the builders, deliberately NOT on the `SqlBuilder` interface: it is only ever reached as
    // `this._escapeLikeWildcard(...)` from the `like`/`startsWith`/`contains` emitters, and dialects override it. Its
    // argument order (`value` first) differs from every interface-dispatched op, so exposing it would let a value
    // source be built over it and emit its arguments in the wrong order.
    protected _escapeLikeWildcard(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (typeof value === 'string') {
            let text = value
            if (likeWildcardOrEscape.test(text)) {
                text = text.replaceAll('\\', '\\\\')
                text = text.replaceAll('%', '\\%')
                text = text.replaceAll('_', '\\_')
            }
            return this._appendValue(text, context, typeClass, forceTypeCast)
        } else {
            const backslash = this._literalBackslash()
            return (
                'replace(replace(replace(' +
                this._appendValue(value, context, typeClass, forceTypeCast) +
                ", '" +
                backslash +
                "', '" +
                backslash +
                backslash +
                "'), '%', '" +
                backslash +
                "%'), '_', '" +
                backslash +
                "_')"
            )
        }
    }
    // SqlFunction0
    _negate(context: SqlBuildContext, valueSource: SqlPart): string {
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
    _collate(context: SqlBuildContext, valueSource: SqlPart, collation: string): string {
        return this._appendSqlParenthesis(valueSource, context, false) + ' collate ' + this._collationName(collation)
    }
    _toLowerCase(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'lower(' + this._appendSql(valueSource, context, false) + ')'
    }
    _toUpperCase(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'upper(' + this._appendSql(valueSource, context, false) + ')'
    }
    _length(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'length(' + this._appendSql(valueSource, context, false) + ')'
    }
    _trim(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'trim(' + this._appendSql(valueSource, context, false) + ')'
    }
    _trimLeft(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'ltrim(' + this._appendSql(valueSource, context, false) + ')'
    }
    _trimRight(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'rtrim(' + this._appendSql(valueSource, context, false) + ')'
    }
    _reverse(context: SqlBuildContext, valueSource: SqlPart): string {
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
    protected _numericKindOf(operand: any): 'approximate' | 'exact' | 'unknown' {
        if (!(operand instanceof ValueSourceNode)) {
            return 'unknown'
        }
        switch (sqlFamilyOf(classOf(operand.valueSource))) {
            case 'approximate numeric':
                return 'approximate'
            case 'exact numeric':
                return 'exact'
            default:
                return 'unknown'
        }
    }
    protected _appendCastAsDouble(sql: string): string {
        return 'cast(' + sql + ' as real)'
    }
    protected _appendCastAsInteger(sql: string): string {
        return 'cast(' + sql + ' as integer)'
    }
    _asDouble(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendCastAsDouble(this._appendSqlParenthesis(valueSource, context, false))
    }
    _asInt(context: SqlBuildContext, valueSource: SqlPart): string {
        // The value is rounded first (the declared type is an integer one) and then cast,
        // so the emitted SQL type matches the type declared to the user. Without the cast
        // the expression stays a floating point one, and any later integer arithmetic is
        // computed in floating point, silently losing precision beyond 2^53.
        return this._appendCastAsInteger(this._round(context, valueSource))
    }
    _asBigint(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendCastAsInteger(this._round(context, valueSource))
    }
    _abs(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'abs(' + this._appendSql(valueSource, context, false) + ')'
    }
    _ceil(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'ceil(' + this._appendSql(valueSource, context, false) + ')'
    }
    _floor(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'floor(' + this._appendSql(valueSource, context, false) + ')'
    }
    _round(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'round(' + this._appendSql(valueSource, context, false) + ')'
    }
    _exp(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'exp(' + this._appendSql(valueSource, context, false) + ')'
    }
    _ln(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'ln(' + this._appendSql(valueSource, context, false) + ')'
    }
    _log10(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'log(' + this._appendSql(valueSource, context, false) + ')'
    }
    _sqrt(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'sqrt(' + this._appendSql(valueSource, context, false) + ')'
    }
    _cbrt(context: SqlBuildContext, valueSource: SqlPart): string {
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
    protected _cbrtRadicand(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'abs(' + this._appendSql(valueSource, context, false) + ')'
    }
    _sign(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'sign(' + this._appendSql(valueSource, context, false) + ')'
    }
    _acos(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'acos(' + this._appendSql(valueSource, context, false) + ')'
    }
    _asin(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'asin(' + this._appendSql(valueSource, context, false) + ')'
    }
    _atan(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'atan(' + this._appendSql(valueSource, context, false) + ')'
    }
    _cos(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cos(' + this._appendSql(valueSource, context, false) + ')'
    }
    _cot(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cot(' + this._appendSql(valueSource, context, false) + ')'
    }
    _sin(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'sin(' + this._appendSql(valueSource, context, false) + ')'
    }
    _tan(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'tan(' + this._appendSql(valueSource, context, false) + ')'
    }
    _zonedDateTimeUnsupported(): never {
        throw new TsSqlProcessingError(
            { reason: 'UNSUPPORTED_QUERY' },
            'A zoned date and time (zonedDateTime) needs a database that computes with the rules of the time zones, Oracle or PostgreSQL: this database has none',
        )
    }
    /** The function of the library that replaces ignoring the case of the text, when the database has one (SQLite) */
    protected _replaceAllInsensitiveFunction(): string | undefined {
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
    protected _isZonedTextComparison(typeClass: DataTypeClass): boolean {
        return this._zonedKeptAsText() && isZonedDateTimeClass(typeClass)
    }
    /** The text of a uuid */
    _asString(context: SqlBuildContext, valueSource: SqlPart): string {
        return this._appendSqlParenthesis(valueSource, context, false)
    }
    _asNullValue(context: SqlBuildContext, typeClass: DataTypeClass): string {
        // The literal null is not a parameter
        const adapterContext = this._typeAdapterContextOf(context)
        adapterContext.prepareParam(undefined, undefined, false, typeClass, sqlDataTypeOf(typeClass))
        adapterContext.valueSentToDB = null
        const result = this.nextTypeAdapter.transformPlaceholder('null', adapterContext)
        adapterContext.clearParam()
        return result
    }
    // Oracle recursive
    _prior(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'prior ' + this._appendSql(valueSource, context, false)
    }
    // SqlFunction1
    _valueWhenNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return 'coalesce(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValueOperand(value, context, typeClass) + ')'
    }
    _nullIfValue(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return 'nullif(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValueOperand(value, context, typeClass) + ')'
    }
    _and(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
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
    _or(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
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
    _concat(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return this._concatSql(
            this._isEmptyTextKnownWhenTheQueryIsBuilt(valueSource) ? "''" : this._appendSqlParenthesisExcluding(valueSource, context, '_concat', false),
            this._isEmptyTextKnownWhenTheQueryIsBuilt(value) ? "''" : this._appendValueParenthesisExcluding(value, context, typeClass, '_concat', false),
        )
    }
    /**
     * `concatIgnoringNull`: a null operand counts as the empty text. An operand null when the query is built is dropped;
     * the rest is written by `_appendConcatIgnoringNull`. The append excludes this operation from parenthesis, so a
     * chain renders through this method again and stays flat
     */
    _concatIgnoringNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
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
    protected _appendConcatIgnoringNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        let left: string
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(valueSource)) {
            left = "''"
        } else {
            left = this._appendSqlParenthesisExcluding(valueSource, context, '_concatIgnoringNull', false)
            if (this._isOptionalValue(valueSource)) {
                left = 'coalesce(' + left + ", '')"
            }
        }
        let right: string
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            right = "''"
        } else {
            right = this._appendValueParenthesisExcluding(value, context, typeClass, '_concatIgnoringNull', false)
            if (this._isOptionalValue(value)) {
                right = 'coalesce(' + right + ", '')"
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
    _substrToEnd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        if (typeof value === 'number') {
            if (value < 0) {
                // SQLite counts a negative start from the end and clamps an out-of-range one
                // to the whole string, which is exactly `String.prototype.substr`.
                return (
                    'substr(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value, context, registeredDataType('int'), false) + ')'
                )
            }
            return (
                'substr(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(value + 1, context, registeredDataType('int'), false) + ')'
            )
        } else {
            return (
                'substr(' +
                this._appendSql(valueSource, context, false) +
                ', ' +
                this._appendValueParenthesis(value, context, registeredDataType('int'), false) +
                ' + 1)'
            )
        }
    }
    _substringToEnd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        if (typeof value === 'number') {
            // `String.prototype.substring` clamps a negative index to 0 — unlike `substr`,
            // it never counts from the end — so the clamp is applied before the `+ 1` and
            // the emitted SQL is the same one a 0 would have produced.
            const start = value < 0 ? 0 : value
            return (
                'substr(' + this._appendSql(valueSource, context, false) + ', ' + this._appendValue(start + 1, context, registeredDataType('int'), false) + ')'
            )
        } else {
            return (
                'substr(' +
                this._appendSql(valueSource, context, false) +
                ', ' +
                this._appendValueParenthesis(value, context, registeredDataType('int'), false) +
                ' + 1)'
            )
        }
    }
    /**
     * Whether a value given to an operation needs its type written in the SQL: the class of the data type of the
     * operation says it is an integer and the value is sent as a floating point number (a fraction compared with an
     * int, see the operand classes of the data types). PostgreSQL resolves a bare `$n` from the operator around it
     * (`int4 = $n` pins `$n` to int4) and refuses the fraction before it sees the value; only PostgreSQL acts on
     * `forceTypeCast`, so every other dialect writes the same SQL
     */
    protected _operandNeedsTypeCast(typeClass: DataTypeClass, value: unknown): boolean {
        return this._operandClassNeedsTypeCast(typeClass, valueOperandClassOf(typeClass, value))
    }
    /** Whether a value of the class given, in an operation of the data type of typeClass, needs its type written: see _operandNeedsTypeCast */
    private _operandClassNeedsTypeCast(typeClass: DataTypeClass, operandClass: DataTypeClass): boolean {
        return operandClass !== typeClass && isIntegerSql(typeClass) && sqlFamilyOf(operandClass) === 'approximate numeric'
    }
    /** A value given to an operation of the data type of typeClass (`equals`, `in`, `valueWhenNull`, ...), sent with its operand class */
    protected _appendValueOperand(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        const operandClass = valueOperandClassOf(typeClass, value)
        return this._appendValue(value, context, operandClass, this._operandClassNeedsTypeCast(typeClass, operandClass))
    }
    protected _appendValueOperandParenthesis(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        const operandClass = valueOperandClassOf(typeClass, value)
        return this._appendValueParenthesis(value, context, operandClass, this._operandClassNeedsTypeCast(typeClass, operandClass))
    }
    protected _appendSpreadValueOperand(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        const operandClass = valueOperandClassOf(typeClass, value)
        return this._appendSpreadValue(value, context, operandClass, this._operandClassNeedsTypeCast(typeClass, operandClass))
    }
    protected _moduloRequiresFloatHandling(typeClass: DataTypeClass, value: unknown): boolean {
        // `_modulo` only receives the receiver's column type, but the
        // overloaded-number dispatcher promotes the result to `double` whenever
        // either operand is a floating-point value (a `double` or `RealsType`
        // receiver, or an `int` receiver modulo'd by a `double` or `RealsType`
        // operand or a fractional literal). Detect that here so the dialects whose
        // `%` operator rejects floating-point operands (PostgreSQL, SQL Server) can
        // switch to their numeric form regardless of which side is the double.
        // Pure integer / bigint operands keep the plain `%` form (those engines
        // accept it).
        if (sqlFamilyOf(typeClass) === 'approximate numeric') {
            return true
        }
        if (value instanceof ValueSourceNode) {
            return sqlFamilyOf(classOf(value.valueSource)) === 'approximate numeric'
        }
        return typeof value === 'number' && !Number.isInteger(value)
    }
    _power(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            'power(' +
            this._appendSql(valueSource, context, false) +
            ', ' +
            this._appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    _logn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // The public API `value.logn(n)` means log base n of value, i.e. `log_n(value)`.
        // PostgreSQL, MariaDB, MySQL, SQLite and Oracle all spell this as `LOG(base, value)`
        // — base first. SQL Server's LOG is `LOG(value, base)` and overrides this method.
        return (
            'log(' +
            this._appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) +
            ', ' +
            this._appendSql(valueSource, context, false) +
            ')'
        )
    }
    _roundn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return 'round(' + this._appendSql(valueSource, context, false) + ', ' + this._appendRoundnScale(value, context, typeClass) + ')'
    }
    /**
     * The scale of roundn is a whole number of decimals, which TypeScript can't express: a number whose value sent to
     * the database (after the type adapter, which can scale it) is fractional is sent rounded, ties away from zero (the
     * rule of round), as an int, so every database receives the same scale. Anything else is kept, and everything with
     * usePlatformDependentRound
     */
    protected _roundnScale(value: unknown, typeClass: DataTypeClass): { value: unknown; typeClass: DataTypeClass } {
        const argumentClass = arithmeticOperandClassOf(typeClass, value)
        if (typeof value === 'number' && !this.connectionConfiguration.usePlatformDependentRound) {
            const sent = this._transformParamToDB(value, argumentClass)
            if (typeof sent === 'number' && Number.isFinite(sent) && !Number.isInteger(sent)) {
                return { value: Math.sign(sent) * Math.round(Math.abs(sent)), typeClass: registeredDataType('int') }
            }
        }
        return { value, typeClass: argumentClass }
    }
    /**
     * The database truncates a fractional scale of round (SQLite, SQL Server, Oracle) instead of rounding it as the
     * other databases do: a scale that is a value source and isn't an integer is written rounded
     */
    protected _roundnTruncatesTheScale(): boolean {
        return false
    }
    /** The SQL that rounds an expression to an integer, for the scale of roundn */
    protected _appendRoundToInteger(sql: string): string {
        return 'round(' + sql + ')'
    }
    /** The operand is an integer as sent to the database: a number, a constant or a value source of an integer type */
    protected _isIntegerOperand(value: unknown, typeClass: DataTypeClass): boolean {
        // As sent to the database: a type adapter can turn a fractional number into an integer one
        if (typeof value === 'number') {
            return Number.isInteger(this._transformParamToDB(value, typeClass))
        }
        if (value instanceof ValueSourceNode) {
            const nodeValue = value.valueSource
            if (nodeValue.isConstValue()) {
                return Number.isInteger(this._transformParamToDB(nodeValue.getConstValue(), classOf(nodeValue)))
            }
            return isIntegerSql(classOf(nodeValue))
        }
        return false
    }
    /** The scale of roundn: a fractional number is rounded, and a value source that isn't an integer where the database truncates it */
    protected _appendRoundnScale(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        const scale = this._roundnScale(value, typeClass)
        const sql = this._appendValue(scale.value, context, scale.typeClass, false)
        if (
            this._roundnTruncatesTheScale() &&
            !this.connectionConfiguration.usePlatformDependentRound &&
            scale.value instanceof ValueSourceNode &&
            !this._isIntegerOperand(scale.value, scale.typeClass)
        ) {
            return this._appendRoundToInteger(sql)
        }
        return sql
    }
    _minimumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            'least(' +
            this._appendSql(valueSource, context, false) +
            ', ' +
            this._appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    _maximumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            'greatest(' +
            this._appendSql(valueSource, context, false) +
            ', ' +
            this._appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    /**
     * Shared min/max builder for the dialects whose native `least`/`greatest` (or
     * `iif`) IGNORES a NULL operand — PostgreSQL and SQL Server. `minValue`/`maxValue`
     * compute their result optionality with `mergeOptional` (optional if EITHER operand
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
     * Two opt-outs:
     *   - `ignoreNullInMinAndMaxValue` — keep the native ignore-NULL behaviour (no CASE).
     *   - `userFunction` (the function of the library, with `libraryFunctions` installed) — a
     *     null-propagating function emitted as `func(a, b)`, so the operand is not repeated.
     *
     * The operand appears twice in the optional cases (null check + `<inner>`); accepted,
     * because only a value the DATABASE resolves is checked at all — a constant's null state
     * is settled while the query is built — and the user-function opt-in exists for the rare
     * expensive value-source receiver.
     */
    protected _minAndMaxValueBetweenTwoValuesPoisoningNull(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        typeClass: DataTypeClass,
        userFunction: string | undefined,
        functionName: string,
    ): string {
        const argumentClass = arithmeticOperandClassOf(typeClass, value)
        const argumentNeedsTypeCast = this._operandClassNeedsTypeCast(typeClass, argumentClass)
        if (this.connectionConfiguration.ignoreNullInMinAndMaxValue) {
            // Opt-out: keep the engine's native least/greatest, which ignores a NULL operand.
            return this._minAndMaxValueSelection(context, valueSource, value, argumentClass, functionName, argumentNeedsTypeCast)
        }
        if (userFunction) {
            // Opt-in: a user-provided null-propagating function; it poisons NULL itself, no CASE.
            return (
                userFunction +
                '(' +
                this._appendSql(valueSource, context, false) +
                ', ' +
                this._appendValue(value, context, argumentClass, argumentNeedsTypeCast) +
                ')'
            )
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
            nullCheck = this._isNull(context, valueSource) + ' or ' + this._isNull(context, expectSqlPart(value))
        } else if (receiverOptional) {
            nullCheck = this._isNull(context, valueSource)
        } else {
            nullCheck = this._isNull(context, expectSqlPart(value))
        }
        return (
            'case when ' +
            nullCheck +
            ' then null else ' +
            this._minAndMaxValueSelection(context, valueSource, value, argumentClass, functionName, argumentNeedsTypeCast) +
            ' end'
        )
    }
    /**
     * The bare two-value min/max selection with NO null handling: `<functionName>(a, b)`,
     * i.e. `least` / `greatest` — the coherent base form, used by PostgreSQL (and reachable
     * by any dialect that keeps `least`/`greatest`). SQL Server overrides this to emulate
     * the pair with `iif` on the versions where `least`/`greatest` do not exist.
     */
    protected _minAndMaxValueSelection(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        argumentClass: DataTypeClass,
        functionName: string,
        argumentNeedsTypeCast: boolean,
    ): string {
        return (
            functionName +
            '(' +
            this._appendSql(valueSource, context, false) +
            ', ' +
            this._appendValue(value, context, argumentClass, argumentNeedsTypeCast) +
            ')'
        )
    }
    _add(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            this._appendSqlParenthesisExcluding(valueSource, context, '_add', false) +
            ' + ' +
            this._appendValueParenthesisExcluding(
                value,
                context,
                arithmeticOperandClassOf(typeClass, value),
                '_add',
                this._operandNeedsTypeCast(typeClass, value),
            )
        )
    }
    _subtract(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            this._appendSqlParenthesisExcluding(valueSource, context, '_subtract', false) +
            ' - ' +
            this._appendValueParenthesis(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
        )
    }
    _multiply(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            this._appendSqlParenthesisExcluding(valueSource, context, '_multiply', false) +
            ' * ' +
            this._appendValueParenthesisExcluding(
                value,
                context,
                arithmeticOperandClassOf(typeClass, value),
                '_multiply',
                this._operandNeedsTypeCast(typeClass, value),
            )
        )
    }
    _divide(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // `divide` always yields a double — it mirrors JavaScript's `/`, which has no
        // integer division. Engines are not so kind: dividing two exact operands either
        // truncates the quotient (MySQL / MariaDB cut it at div_precision_increment
        // decimals) or drops the fraction outright (`1 / 3` is `0` on PostgreSQL and
        // SQL Server). A single floating point operand makes the whole division floating
        // point on every dialect, so the cast is emitted only when neither operand is
        // already known to be one.
        const dividend = this._appendSqlParenthesis(valueSource, context, false)
        const divisor = this._appendValueParenthesis(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
        if (this._numericKindOf(valueSource) === 'approximate' || this._numericKindOf(value) === 'approximate') {
            return dividend + ' / ' + divisor
        }
        return this._appendCastAsDouble(dividend) + ' / ' + divisor
    }
    _modulo(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            this._appendSqlParenthesis(valueSource, context, false) +
            ' % ' +
            this._appendValueParenthesis(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value))
        )
    }
    _atan2(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            'atan2(' +
            this._appendSql(valueSource, context, false) +
            ', ' +
            this._appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this._operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    // SqlFunction2
    /**
     * `String.prototype.substr` clamps a negative count to 0 (`'abcdef'.substr(2, -1)` is
     * `''`), while SQL either rejects a negative length outright (PostgreSQL: "negative
     * substring length not allowed") or reads it as something else entirely (`left(x, -1)`
     * means "all but the last character"). A literal count is clamped here, at build time.
     * A value-source count keeps its own value: see LIMITATIONS.md.
     */
    protected _clampSubstrCount(count: any): any {
        if (typeof count === 'number' && count < 0) {
            return 0
        }
        return count
    }
    _substr(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, _typeClass: DataTypeClass): string {
        value2 = this._clampSubstrCount(value2)
        if (typeof value === 'number') {
            if (value < 0) {
                // The 3-argument form does NOT clamp an out-of-range negative start the way
                // the 2-argument one does: `substr('abcdef', -10, 2)` is '' here, where JS
                // clamps the start to 0 and answers 'ab'. So the tail is taken with the
                // 2-argument form — which clamps — and the count applied to that tail. This
                // nests rather than guarding with `max(start, -length(x))` so the receiver is
                // still referenced ONCE: a guard would emit it (and bind it) twice.
                return (
                    'substr(substr(' +
                    this._appendSql(valueSource, context, false) +
                    ', ' +
                    this._appendValue(value, context, registeredDataType('int'), false) +
                    '), 1, ' +
                    this._appendValue(value2, context, registeredDataType('int'), false) +
                    ')'
                )
            }
            return (
                'substr(' +
                this._appendSql(valueSource, context, false) +
                ', ' +
                this._appendValue(value + 1, context, registeredDataType('int'), false) +
                ', ' +
                this._appendValue(value2, context, registeredDataType('int'), false) +
                ')'
            )
        } else {
            return (
                'substr(' +
                this._appendSql(valueSource, context, false) +
                ', ' +
                this._appendValueParenthesis(value, context, registeredDataType('int'), false) +
                ' + 1, ' +
                this._appendValue(value2, context, registeredDataType('int'), false) +
                ')'
            )
        }
    }
    _substring(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, _typeClass: DataTypeClass): string {
        if (typeof value === 'number' && typeof value2 === 'number') {
            // `String.prototype.substring` clamps both indexes to 0 and swaps them when start > end (`'abcdef'.substring(2, 0)`
            // is 'ab'); a negative length is rejected by PostgreSQL ("negative substring length not allowed")
            const [start, end] = this._clampAndOrderSubstringBounds(value, value2)
            return (
                'substr(' +
                this._appendSql(valueSource, context, false) +
                ', ' +
                this._appendValue(start + 1, context, registeredDataType('int'), false) +
                ', ' +
                this._appendValue(end - start, context, registeredDataType('int'), false) +
                ')'
            )
        }
        if (typeof value === 'number') {
            const start = value < 0 ? 0 : value
            if (start === 0) {
                return (
                    'substr(' +
                    this._appendSql(valueSource, context, false) +
                    ', 1, ' +
                    this._appendValue(value2, context, registeredDataType('int'), false) +
                    ')'
                )
            }
            return (
                'substr(' +
                this._appendSql(valueSource, context, false) +
                ', ' +
                this._appendValue(start + 1, context, registeredDataType('int'), false) +
                ', ' +
                this._appendValue(value2, context, registeredDataType('int'), false) +
                ' - ' +
                this._appendValue(start, context, registeredDataType('int'), false) +
                ')'
            )
        } else {
            return (
                'substr(' +
                this._appendSql(valueSource, context, false) +
                ', ' +
                this._appendValueParenthesis(value, context, registeredDataType('int'), false) +
                ' + 1, ' +
                this._appendValue(value2, context, registeredDataType('int'), false) +
                ' - ' +
                this._appendValue(value, context, registeredDataType('int'), false) +
                ')'
            )
        }
    }
    /**
     * `String.prototype.substring`'s index handling: each index is clamped to 0, and the two
     * are swapped when start > end. Both indexes must be known at build time.
     */
    protected _clampAndOrderSubstringBounds(start: number, end: number): [number, number] {
        const s = start < 0 ? 0 : start
        const e = end < 0 ? 0 : end
        return s > e ? [e, s] : [s, e]
    }
    _replaceAll(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        return this._replaceAllOrEmptyFind(context, valueSource, value, value2, typeClass, false)
    }
    _replaceAllInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        return this._replaceAllOrEmptyFind(context, valueSource, value, value2, typeClass, true)
    }
    /** See README.md, "`replaceAll` with an empty text to look for" */
    protected _replaceAllOrEmptyFind(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        value2: unknown,
        typeClass: DataTypeClass,
        insensitive: boolean,
    ): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            if (this._supportReplaceAllEmptyFind()) {
                return this._replaceAllEmptyFind(context, valueSource, value2, typeClass)
            }
            return this._replaceText(context, valueSource, value, value2, typeClass)
        }
        if (
            this.connectionConfiguration.allowEmptyString &&
            value instanceof ValueSourceNode &&
            !this._isValueKnownWhenTheQueryIsBuilt(value) &&
            !(insensitive && this._replaceTextInsensitivePutsEmptyFind()) &&
            this._supportReplaceAllEmptyFind()
        ) {
            const condition = this._emptyTextCondition(context, value, typeClass)
            if (condition !== undefined) {
                const emptyFind = this._replaceAllEmptyFind(context, valueSource, value2, typeClass)
                const replace = insensitive
                    ? this._replaceTextInsensitive(context, valueSource, value, value2, typeClass)
                    : this._replaceText(context, valueSource, value, value2, typeClass)
                return 'case when ' + condition + ' then ' + emptyFind + ' else ' + replace + ' end'
            }
        }
        return insensitive
            ? this._replaceTextInsensitive(context, valueSource, value, value2, typeClass)
            : this._replaceText(context, valueSource, value, value2, typeClass)
    }
    /** Whether the database can put the replacement at every position of a text (`_replaceAllEmptyFind`) */
    protected _supportReplaceAllEmptyFind(): boolean {
        return false
    }
    /** The text with the replacement at every position, also at the start and at the end: `'aBcb'` and `'X'` give `'XaXBXcXbX'` */
    protected _replaceAllEmptyFind(context: SqlBuildContext, valueSource: SqlPart, value2: unknown, typeClass: DataTypeClass): string {
        return this._replaceText(context, valueSource, '', value2, typeClass)
    }
    /** The condition true when a text of the query is empty, or undefined when the database doesn't tell it from null */
    protected _emptyTextCondition(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string | undefined {
        return 'length(' + this._appendValue(value, context, typeClass, false) + ') = 0'
    }
    /** Whether the case-insensitive replace already puts the replacement at every position for an empty text to look for */
    protected _replaceTextInsensitivePutsEmptyFind(): boolean {
        return false
    }
    protected _replaceText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        return (
            'replace(' +
            this._appendSql(valueSource, context, false) +
            ', ' +
            this._appendReplaceOperand(value, context, typeClass) +
            ', ' +
            this._appendReplaceOperand(value2, context, typeClass) +
            ')'
        )
    }
    /** The text to look for or the replacement of a replace: an empty text known when the query is built is the literal `''` */
    protected _appendReplaceOperand(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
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
    protected _replaceTextInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        const fn = this._replaceAllInsensitiveFunction()
        if (fn) {
            return (
                fn +
                '(' +
                this._appendSql(valueSource, context, false) +
                ', ' +
                this._appendReplaceOperand(value, context, typeClass) +
                ', ' +
                this._appendReplaceOperand(value2, context, typeClass) +
                ')'
            )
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
    protected _escapeRegexpForReplace(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (typeof value === 'string') {
            return this._appendValue(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), context, typeClass, forceTypeCast)
        }
        const backslash = this._literalBackslash()
        let sql = this._appendRegexpTextToEscape(value, context, typeClass, forceTypeCast)
        sql = 'replace(' + sql + ", '" + backslash + "', '" + backslash + backslash + "')"
        const metachars = '.*+?^${}()|[]'
        for (let i = 0, length = metachars.length; i < length; i++) {
            const ch = metachars[i]!
            sql = 'replace(' + sql + ", '" + ch + "', '" + backslash + ch + "')"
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
    protected _escapeRegexpReplacement(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (this._isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return "''"
        }
        return this._escapeRegexpReplacementText(value, context, typeClass, forceTypeCast)
    }
    protected _escapeRegexpReplacementText(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (typeof value === 'string') {
            return this._appendValue(value.replaceAll('\\', '\\\\'), context, typeClass, forceTypeCast)
        }
        const backslash = this._literalBackslash()
        return 'replace(' + this._appendRegexpTextToEscape(value, context, typeClass, forceTypeCast) + ", '" + backslash + "', '" + backslash + backslash + "')"
    }
    /** A text of the query escaped in the SQL for regexp_replace, as it is written inside the replace that escapes it */
    protected _appendRegexpTextToEscape(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this._appendValue(value, context, typeClass, forceTypeCast)
    }
    _typedConst(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string {
        // A const that must carry its type (see _typedOperand)
        return this._const(context, value, typeClass, true)
    }
    _typedConstForCondition(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string {
        return this._constForCondition(context, value, typeClass, true)
    }
    _typedOperand<T>(operand: T, _operation: string | undefined, _otherOperand?: unknown, _otherOperand2?: unknown): T {
        // The operand of an operation, written with its type when the database can't learn it from the other
        // operands (see PostgreSqlSqlBuilder); no other database needs it
        return operand
    }
    protected _forceTypeCastInCallArguments(): boolean {
        // The argument types decide which overload of a function or procedure the database calls
        return false
    }
    _buildCallProcedure(context: SqlBuildContext, procedureName: string, procedureParams: readonly AnyValueSource[]): string {
        const forceTypeCast = this._forceTypeCastInCallArguments()
        let result = 'call ' + this._escape(procedureName, false, true) + '('
        if (procedureParams.length > 0) {
            result += this._appendSql(nodeOf(procedureParams[0]!), context, forceTypeCast)

            for (let i = 1, length = procedureParams.length; i < length; i++) {
                result += ', ' + this._appendSql(nodeOf(procedureParams[i]!), context, forceTypeCast)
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
    _appendFunctionCall(context: SqlBuildContext, functionName: string, functionParams: readonly SqlPart[]): string {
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
    _fragment(context: SqlBuildContext, sql: TemplateStringsArray, sqlParams: readonly SqlPart[]): string {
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
    protected _appendFragmentParam(value: SqlPart, context: SqlBuildContext): string {
        return this._appendConditionSql(value, context, false)
    }
    _rawFragment(context: SqlBuildContext, sql: TemplateStringsArray, sqlParams: readonly SqlPart[]): string {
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
    protected _appendRawFragmentParam(value: SqlPart, context: SqlBuildContext): string {
        return this._appendSql(value, context, false)
    }
    _rawFragmentTableName(context: SqlBuildContext, tableOrView: AnyTableOrView): string {
        return this._appendTableOrViewNameForFrom(tableOrView, context)
    }
    _rawFragmentTableAlias(context: SqlBuildContext, tableOrView: AnyTableOrView): string {
        const forceAliasFor = context.forceAliasFor
        const forceAliasAs = context.forceAliasAs
        const as = tableOrViewImplOf(tableOrView).as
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
    _count(context: SqlBuildContext, value: SqlPart): string {
        return 'count(' + this._appendSql(value, context, false) + ')'
    }
    _countDistinct(context: SqlBuildContext, value: SqlPart): string {
        return 'count(distinct ' + this._appendSql(value, context, false) + ')'
    }
    _max(context: SqlBuildContext, value: SqlPart): string {
        if (this._zonedKeptAsText() && value instanceof ValueSourceNode && isZonedDateTimeClass(classOf(value.valueSource))) {
            return this._zonedTextMinOrMax('max', context, value)
        }
        // A uuid doesn't order as its text: its text is compared as a text, as on the other databases
        if (this._isUuidTextOfTheUuidType(value)) {
            return 'max(' + this._appendUuidTextAsText(this._appendSql(value, context, false)) + ')'
        }
        return 'max(' + this._appendSql(value, context, false) + ')'
    }
    _min(context: SqlBuildContext, value: SqlPart): string {
        if (this._zonedKeptAsText() && value instanceof ValueSourceNode && isZonedDateTimeClass(classOf(value.valueSource))) {
            return this._zonedTextMinOrMax('min', context, value)
        }
        // A uuid doesn't order as its text: its text is compared as a text, as on the other databases
        if (this._isUuidTextOfTheUuidType(value)) {
            return 'min(' + this._appendUuidTextAsText(this._appendSql(value, context, false)) + ')'
        }
        return 'min(' + this._appendSql(value, context, false) + ')'
    }
    /**
     * min or max of a zoned date and time kept as text, by its instant as Temporal's compare: of a text of fixed width of
     * its instant followed by its text, the text after it (of the same instant in two zones, either one)
     */
    protected _zonedTextMinOrMax(_kind: 'min' | 'max', _context: SqlBuildContext, _value: SqlPart): string {
        return this._zonedDateTimeUnsupported()
    }
    _sum(context: SqlBuildContext, value: SqlPart): string {
        return 'sum(' + this._appendSql(value, context, false) + ')'
    }
    _sumDistinct(context: SqlBuildContext, value: SqlPart): string {
        return 'sum(distinct ' + this._appendSql(value, context, false) + ')'
    }
    _average(context: SqlBuildContext, value: SqlPart): string {
        return 'avg(' + this._averageOperandSql(context, value) + ')'
    }
    _averageDistinct(context: SqlBuildContext, value: SqlPart): string {
        return 'avg(distinct ' + this._averageOperandSql(context, value) + ')'
    }
    _anyValue(context: SqlBuildContext, value: SqlPart): string {
        return 'any_value(' + this._appendSql(value, context, false) + ')'
    }
    private _averageOperandSql(context: SqlBuildContext, value: SqlPart): string {
        // `average` gives a double, but an engine averaging an exact operand answers in an exact type and loses part of the
        // fraction: SQL Server truncates to the integer (`avg({1, 2, 4})` is `2`), MySQL and MariaDB cut the decimal at
        // div_precision_increment decimals (`1.6667`)
        if (this._numericKindOf(value) === 'exact') {
            return this._appendCastAsDouble(this._appendSql(value, context, false))
        }
        return this._appendSql(value, context, false)
    }
    _stringConcat(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return 'group_concat(' + this._appendSql(value, context, false) + ')'
        } else if (separator === '') {
            return 'group_concat(' + this._appendSql(value, context, false) + ", '')"
        } else {
            return (
                'group_concat(' +
                this._appendSql(value, context, false) +
                ', ' +
                this._appendValue(separator, context, registeredDataType('string'), false) +
                ')'
            )
        }
    }
    _stringConcatDistinct(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return 'group_concat(distinct ' + this._appendSql(value, context, false) + ')'
        } else if (separator === '') {
            return 'group_concat(distinct ' + this._appendSql(value, context, false) + ", '')"
        } else {
            return (
                'group_concat(distinct ' +
                this._appendSql(value, context, false) +
                ', ' +
                this._appendValue(separator, context, registeredDataType('string'), false) +
                ')'
            )
        }
    }
}
