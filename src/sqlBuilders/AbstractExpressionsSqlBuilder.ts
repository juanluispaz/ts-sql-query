import { isRequiredOptionality } from '../typeSystem/valueSource.js'
import type { SqlBuildContext } from './SqlBuildContext.js'
import type { SqlOperation } from './SqlBuilder.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { CustomBooleanTypeAdapter } from '../typeAdapters/TypeAdapter.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { booleanWrittenAsValue } from '../nodes/booleanAsValue.js'
import { isIntegerSql, sqlFamilyOf, isBooleanValueSource } from '../typeSystem/sqlFamilyQuestions.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import { UuidTextAsTextOperand, hasUuidText, isUuidOperand, isUuidText, uuidTextAsTextValue } from './uuidTextSql.js'
import { classOf, sqlDataTypeOf, typeAdapterOf, typeAdapterOfValueSource } from '../nodes/adaptedTypeClass.js'
import { isZonedDateTimeClass } from '../typeSystem/familyQuestions.js'
import { registeredDataType } from '../typeSystem/dataTypeRegistry.js'
import { arithmeticOperandClassOf, valueOperandClassOf } from '../typeSystem/dataTypeClasses.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { ZonedTextInstantOperand, zonedTextInstantValue } from './temporalSql.js'
import { AbstractSqlBuilderCore } from './AbstractSqlBuilderCore.js'
import { SqlPart } from '../nodes/queryPart.js'
import { ColumnNode } from '../nodes/column.js'
import { ValueSourceNode, nodeOf } from '../nodes/ValueSourceNode.js'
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
     * comparison (uuidTextComparedAsText): SQL Server rejects the other text, MariaDB's native UUID makes it NULL
     */
    protected uuidTextKeepsTheUuidType(): boolean {
        return false
    }
    /** The value is the text of a uuid that keeps the type of the uuid of the database (uuidTextKeepsTheUuidType) */
    protected isUuidTextOfTheUuidType(value: unknown): boolean {
        return this.uuidTextKeepsTheUuidType() && isUuidText(value)
    }
    /** The text of a uuid written as a text where it meets a text that isn't a uuid (uuidTextKeepsTheUuidType) */
    appendUuidTextAsText(sql: string): string {
        return sql
    }
    /**
     * A comparison where the text of a uuid in the database meets a text that may not be a uuid, or that orders: the
     * text of the uuid is compared as a text. An equality with another uuid compares the uuids, as the column can be
     * read by its index.
     */
    protected uuidTextComparedAsText(valueSource: SqlPart, value: unknown, orders: boolean): boolean {
        if (!this.uuidTextKeepsTheUuidType()) {
            return false
        }
        if (isUuidText(valueSource)) {
            return orders || !isUuidOperand(value)
        }
        return hasUuidText(value)
    }
    /** The receiver of a comparison of the text of a uuid as a text (uuidTextComparedAsText) */
    protected uuidTextAsTextReceiver(valueSource: SqlPart): SqlPart {
        if (isUuidText(valueSource)) {
            return new UuidTextAsTextOperand(valueSource)
        }
        return valueSource
    }

    /*
     * Comparators
     */
    // SqlComparator0
    isNull(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.isValueKnownWhenTheQueryIsBuilt(valueSource)) {
            return this.isNullWhenSent(valueSource, undefined) ? this.trueValueForCondition() : this.falseValueForCondition()
        }
        return this.appendSqlParenthesis(valueSource, context, false) + ' is null'
    }
    isNotNull(context: SqlBuildContext, valueSource: SqlPart): string {
        if (this.isValueKnownWhenTheQueryIsBuilt(valueSource)) {
            return this.isNullWhenSent(valueSource, undefined) ? this.falseValueForCondition() : this.trueValueForCondition()
        }
        return this.appendSqlParenthesis(valueSource, context, false) + ' is not null'
    }
    /**
     * Whether the value is known when the query is built (a constant), not one the database resolves; null and undefined
     * are known too (`isNullValue` tells them apart): a null check of such a value is settled while the query is built
     */
    private isValueKnownWhenTheQueryIsBuilt(value: unknown): boolean {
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
    protected isEmptyTextKnownWhenTheQueryIsBuilt(value: unknown): boolean {
        if (value === '') {
            return true
        }
        if (!(value instanceof ValueSourceNode)) {
            return false
        }
        const node = value.valueSource
        return node.isConstValue() && node.getConstValue() === ''
    }
    protected isNullValue(value: unknown): boolean {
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
     * (`isEmptyTextKnownWhenTheQueryIsBuilt`)
     */
    protected isNullWhenSent(value: unknown, typeClass: DataTypeClass | undefined): boolean {
        if (this.isNullValue(value)) {
            return true
        }
        if (!this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return false
        }
        return this.isNullSent(this.emptyTextSent(value, typeClass))
    }
    /** What the conversion of the position of an empty text known when the query is built sends (isNullWhenSent) */
    private emptyTextSent(value: unknown, typeClass: DataTypeClass | undefined): unknown {
        const valueClass = value instanceof ValueSourceNode ? classOf(value.valueSource) : typeClass
        return this.transformParamToDB('', valueClass ?? registeredDataType('string'))
    }
    /** Whether the database takes the value sent as null */
    protected isNullSent(sent: unknown): boolean {
        return sent === null || sent === undefined
    }
    /**
     * Whether the database is the one deciding if this value is NULL. A constant carries its
     * value already, so its null state is settled while the query is built and no runtime check
     * over it can ever change: only a value the database resolves needs one emitted.
     *
     * Narrower than `isOptionalValue`, which answers the DECLARED optionality — the one that
     * governs the result type — and so still reports a constant holding a value as optional.
     */
    protected canBeNullWhenTheQueryRuns(value: unknown): boolean {
        if (this.isValueKnownWhenTheQueryIsBuilt(value)) {
            return this.isNullValue(value)
        }
        return this.isOptionalValue(value)
    }
    protected isOptionalValue(value: unknown): boolean {
        if (this.isNullValue(value)) {
            return true
        }
        if (!(value instanceof ValueSourceNode)) {
            return false
        }
        return !isRequiredOptionality(value.optionalType) || this.isValueWhenNullOfNullText(value)
    }
    /**
     * Whether the value is a `valueWhenNull('')` whose empty text reaches the database as null (the connection without
     * `allowEmptyString`, or Oracle): its type says it is never null, but the database gives null
     */
    isValueWhenNullOfNullText(value: ValueSourceNode): boolean {
        return value.isValueWhenNullOfEmptyText() && this.isNullSent(this.emptyTextSent('', classOf(value.valueSource)))
    }
    /** Whether the database takes an empty text as null, whatever the connection sends (Oracle) */
    isEmptyTextNullInTheDatabase(): boolean {
        return this.isNullSent('')
    }
    /** A concat of one operand: a `concat`, or a `concatIfValue`, which is its receiver when it has no value */
    protected isConcatOfOneOperand(node: unknown): node is SqlOperation1BaseNode {
        if (!(node instanceof SqlOperation1Node) && !(node instanceof SqlOperation1IfValueNode && node.receiverWhenNoValue)) {
            return false
        }
        return node.operation === 'concat'
    }
    /** Whether a concat of one operand leaves its operand out: a `concatIfValue` without a value */
    protected concatIgnoresItsOperand(node: SqlOperation1BaseNode): boolean {
        return node instanceof SqlOperation1IfValueNode && !this.isValue(node.value)
    }
    /**
     * The comparison of two boolean columns with the same custom boolean type adapter, written over the values they
     * store (`before`, the first column, `between`, the second, `after`); undefined when the operands are not that
     */
    protected sameBooleanColumnsComparison(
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
            return before + this.appendRawColumnName(nodeValueSource, context) + between + this.appendRawColumnName(nodeValue, context) + after
        }
        return undefined
    }
    // SqlComparator1
    equals(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isZonedTextComparison(typeClass)) {
            return this.equals(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this.uuidTextComparedAsText(valueSource, value, false)) {
            return this.equals(context, this.uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        const sameBooleanColumns = this.sameBooleanColumnsComparison(context, valueSource, value, '', ' = ', '')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return this.appendSqlParenthesis(valueSource, context, false) + ' = ' + this.appendValueOperandParenthesis(value, context, typeClass)
    }
    notEquals(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isZonedTextComparison(typeClass)) {
            return this.notEquals(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this.uuidTextComparedAsText(valueSource, value, false)) {
            return this.notEquals(context, this.uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        const sameBooleanColumns = this.sameBooleanColumnsComparison(context, valueSource, value, '', ' <> ', '')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return this.appendSqlParenthesis(valueSource, context, false) + ' <> ' + this.appendValueOperandParenthesis(value, context, typeClass)
    }
    is(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isZonedTextComparison(typeClass)) {
            return this.is(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        const sameBooleanColumns = this.sameBooleanColumnsComparison(context, valueSource, value, '', ' is not distinct from ', '')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return this.appendSqlParenthesis(valueSource, context, false) + ' is not distinct from ' + this.appendValueOperandParenthesis(value, context, typeClass)
    }
    isNot(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isZonedTextComparison(typeClass)) {
            return this.isNot(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        const sameBooleanColumns = this.sameBooleanColumnsComparison(context, valueSource, value, '', ' is distinct from ', '')
        if (sameBooleanColumns !== undefined) {
            return sameBooleanColumns
        }
        return this.appendSqlParenthesis(valueSource, context, false) + ' is distinct from ' + this.appendValueOperandParenthesis(value, context, typeClass)
    }
    equalsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            // The collate makes a text of the operand it follows (a native uuid too), not of the receiver
            const receiver = this.uuidTextComparedAsText(valueSource, value, false) ? this.uuidTextAsTextReceiver(valueSource) : valueSource
            return (
                this.appendSqlParenthesis(receiver, context, false) +
                ' = ' +
                this.appendValueParenthesis(value, context, typeClass, false) +
                ' collate ' +
                this.appendCollationName(collation)
            )
        } else if (collation === '') {
            if (this.uuidTextComparedAsText(valueSource, value, false)) {
                return this.equalsInsensitive(context, this.uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
            }
            return this.appendSqlParenthesis(valueSource, context, false) + ' = ' + this.appendValueParenthesis(value, context, typeClass, false)
        } else {
            return 'lower(' + this.appendSql(valueSource, context, false) + ') = lower(' + this.appendValue(value, context, typeClass, false) + ')'
        }
    }
    notEqualsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation) {
            // The collate makes a text of the operand it follows (a native uuid too), not of the receiver
            const receiver = this.uuidTextComparedAsText(valueSource, value, false) ? this.uuidTextAsTextReceiver(valueSource) : valueSource
            return (
                this.appendSqlParenthesis(receiver, context, false) +
                ' <> ' +
                this.appendValueParenthesis(value, context, typeClass, false) +
                ' collate ' +
                this.appendCollationName(collation)
            )
        } else if (collation === '') {
            if (this.uuidTextComparedAsText(valueSource, value, false)) {
                return this.notEqualsInsensitive(context, this.uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
            }
            return this.appendSqlParenthesis(valueSource, context, false) + ' <> ' + this.appendValueParenthesis(value, context, typeClass, false)
        } else {
            return 'lower(' + this.appendSql(valueSource, context, false) + ') <> lower(' + this.appendValue(value, context, typeClass, false) + ')'
        }
    }
    lessThan(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isZonedTextComparison(typeClass)) {
            return this.lessThan(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this.uuidTextComparedAsText(valueSource, value, true)) {
            return this.lessThan(context, this.uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        return this.appendSqlParenthesis(valueSource, context, false) + ' < ' + this.appendValueOperandParenthesis(value, context, typeClass)
    }
    greaterThan(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isZonedTextComparison(typeClass)) {
            return this.greaterThan(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this.uuidTextComparedAsText(valueSource, value, true)) {
            return this.greaterThan(context, this.uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        return this.appendSqlParenthesis(valueSource, context, false) + ' > ' + this.appendValueOperandParenthesis(value, context, typeClass)
    }
    lessOrEqual(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isZonedTextComparison(typeClass)) {
            return this.lessOrEqual(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this.uuidTextComparedAsText(valueSource, value, true)) {
            return this.lessOrEqual(context, this.uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        return this.appendSqlParenthesis(valueSource, context, false) + ' <= ' + this.appendValueOperandParenthesis(value, context, typeClass)
    }
    greaterOrEqual(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isZonedTextComparison(typeClass)) {
            return this.greaterOrEqual(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this.uuidTextComparedAsText(valueSource, value, true)) {
            return this.greaterOrEqual(context, this.uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        return this.appendSqlParenthesis(valueSource, context, false) + ' >= ' + this.appendValueOperandParenthesis(value, context, typeClass)
    }
    inList(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isZonedTextComparison(typeClass)) {
            return this.inList(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this.uuidTextComparedAsText(valueSource, value, false)) {
            return this.inList(context, this.uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        const operand = this.operandOfIn(value, typeClass)
        // `<x> in ()` is invalid SQL on every engine: an empty list never matches
        if (Array.isArray(operand) && operand.length <= 0) {
            return this.falseValueForCondition()
        }
        return this.appendSqlParenthesis(valueSource, context, false) + ' in ' + this.appendSpreadValueOperand(operand, context, typeClass)
    }
    notInList(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isZonedTextComparison(typeClass)) {
            return this.notInList(context, new ZonedTextInstantOperand(valueSource), zonedTextInstantValue(value), registeredDataType('instant'))
        }
        if (this.uuidTextComparedAsText(valueSource, value, false)) {
            return this.notInList(context, this.uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), typeClass)
        }
        const operand = this.operandOfIn(value, typeClass)
        // `<x> not in ()` is invalid SQL on every engine: an empty list excludes nothing
        if (Array.isArray(operand) && operand.length <= 0) {
            return this.trueValueForCondition()
        }
        return this.appendSqlParenthesis(valueSource, context, false) + ' not in ' + this.appendSpreadValueOperand(operand, context, typeClass)
    }
    /**
     * The operand of an `in` or a `not in`: a list without its elements that would be sent as null, when it has any (a
     * null in a `not in` makes it true for no row)
     */
    protected operandOfIn(value: unknown, typeClass: DataTypeClass): unknown {
        if (!Array.isArray(value)) {
            return value
        }
        const adapted = typeAdapterOf(typeClass) !== undefined
        for (let i = 0, length = value.length; i < length; i++) {
            if (!this.isElementWithoutValue(value[i], typeClass, adapted)) {
                continue
            }
            const result: unknown[] = value.slice(0, i)
            for (let j = i + 1; j < length; j++) {
                const element: unknown = value[j]
                if (!this.isElementWithoutValue(element, typeClass, adapted)) {
                    result.push(element)
                }
            }
            return result
        }
        return value
    }
    /** Whether an element of a list (of an `in`, of a `Values`) is sent as null; a type adapter (one that trims a text) can make it so of any value */
    protected isElementWithoutValue(element: unknown, typeClass: DataTypeClass, adapted: boolean): boolean {
        if (this.isNullWhenSent(element, typeClass)) {
            return true
        }
        return adapted && !(element instanceof SqlPart) && this.isNullSent(this.transformParamToDB(element, typeClass))
    }
    isValueForIn(value: unknown): boolean {
        if (!this.isValue(value)) {
            return false
        }
        if (!Array.isArray(value)) {
            return true
        }
        const emptyTextIsAbsent = !this.connectionConfiguration.allowEmptyString || this.isEmptyTextNullInTheDatabase()
        for (let i = 0, length = value.length; i < length; i++) {
            const element: unknown = value[i]
            if (element !== null && element !== undefined && !(element === '' && emptyTextIsAbsent)) {
                return true
            }
        }
        return false
    }
    // The escape clause of the like predicates: `escapeLikeWildcard` escapes with `\`, which is already the escape of
    // like on PostgreSQL, MySQL and MariaDB; SQLite and Oracle must declare it. SQL Server overrides the predicates instead
    protected likeEscape(): string {
        return ''
    }
    /**
     * The name of a collation of the configuration or of `collate`: as it is when it is made of the characters of the
     * names of collations of the database, otherwise quoted as an identifier (the database says if it exists)
     */
    protected appendCollationName(collation: string): string {
        if (this.unquotedCollationName().test(collation)) {
            return collation
        }
        return this.forceAsIdentifier(collation)
    }
    /** An expression that matches a whole name of a collation the database accepts without quotes */
    protected unquotedCollationName(): RegExp {
        return collationName
    }
    /** The `collate` the insensitive like predicates write after the pattern: none without the name of a collation */
    private insensitiveCollate(collation: string | undefined): string {
        return collation ? ' collate ' + this.appendCollationName(collation) : ''
    }
    /**
     * The database compares a like case-insensitively without folding the case of both sides (`ilike`): the insensitive
     * like predicates use it when no collation is configured
     */
    protected supportILike(): boolean {
        return false
    }
    /** The operator of the insensitive like predicates, negated or not, with the spaces around it */
    private likeInsensitiveOperator(negated: boolean): string {
        if (this.supportILike()) {
            return negated ? ' not ilike ' : ' ilike '
        }
        return negated ? ' not like ' : ' like '
    }
    like(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return this.appendSqlParenthesis(valueSource, context, false) + ' like ' + this.appendValue(value, context, typeClass, false) + this.likeEscape()
    }
    notLike(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return this.appendSqlParenthesis(valueSource, context, false) + ' not like ' + this.appendValue(value, context, typeClass, false) + this.likeEscape()
    }
    likeInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this.supportILike()) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                this.likeInsensitiveOperator(false) +
                this.appendValueParenthesis(value, context, typeClass, false) +
                this.insensitiveCollate(collation) +
                this.likeEscape()
            )
        } else {
            return (
                'lower(' +
                this.appendSql(valueSource, context, false) +
                ') like lower(' +
                this.appendValue(value, context, typeClass, false) +
                ')' +
                this.likeEscape()
            )
        }
    }
    notLikeInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this.supportILike()) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                this.likeInsensitiveOperator(true) +
                this.appendValueParenthesis(value, context, typeClass, false) +
                this.insensitiveCollate(collation) +
                this.likeEscape()
            )
        } else {
            return (
                'lower(' +
                this.appendSql(valueSource, context, false) +
                ') not like lower(' +
                this.appendValue(value, context, typeClass, false) +
                ')' +
                this.likeEscape()
            )
        }
    }
    /**
     * A seam: `||` isn't the only way to concatenate. Oracle reads a null as the empty text there, so with
     * `libraryFunctions` every concatenation goes through the function of the library. `concat` and the affix patterns
     * must move together: an affix predicate that propagates null where `concat` doesn't would be inconsistent
     */
    protected concatSql(left: string, right: string): string {
        return left + ' || ' + right
    }
    /**
     * The like pattern of the affix predicates: the escaped term with `%` at the end, the start, or both; `fold` is the
     * arm of the insensitive predicates without a collation, whose pattern is in `lower(...)`. It escapes the term itself
     * so a dialect can write it more than once, each time with its own parameter: Oracle propagates a null term with
     * `case when <term> is null then null else <term> || '%' end`
     */
    protected likePatternStartingWith(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const term = this.escapeLikeWildcard(value, context, typeClass, false)
        return fold ? 'lower(' + term + " || '%')" : '(' + term + " || '%')"
    }
    protected likePatternEndingWith(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const term = this.escapeLikeWildcard(value, context, typeClass, false)
        return fold ? "lower('%' || " + term + ')' : "('%' || " + term + ')'
    }
    protected likePatternContaining(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, fold: boolean): string {
        const term = this.escapeLikeWildcard(value, context, typeClass, false)
        return fold ? "lower('%' || " + term + " || '%')" : "('%' || " + term + " || '%')"
    }
    /** An affix predicate with an empty text: true for every text (`not`: false), null for a null text */
    private likeAnyText(context: SqlBuildContext, valueSource: SqlPart, negated: boolean): string {
        return this.appendSqlParenthesis(valueSource, context, false) + (negated ? " not like '%'" : " like '%'")
    }
    startsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this.likeAnyText(context, valueSource, false)
        }
        return (
            this.appendSqlParenthesis(valueSource, context, false) +
            ' like ' +
            this.likePatternStartingWith(context, value, typeClass, false) +
            this.likeEscape()
        )
    }
    notStartsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this.likeAnyText(context, valueSource, true)
        }
        return (
            this.appendSqlParenthesis(valueSource, context, false) +
            ' not like ' +
            this.likePatternStartingWith(context, value, typeClass, false) +
            this.likeEscape()
        )
    }
    endsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this.likeAnyText(context, valueSource, false)
        }
        return (
            this.appendSqlParenthesis(valueSource, context, false) + ' like ' + this.likePatternEndingWith(context, value, typeClass, false) + this.likeEscape()
        )
    }
    notEndsWith(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this.likeAnyText(context, valueSource, true)
        }
        return (
            this.appendSqlParenthesis(valueSource, context, false) +
            ' not like ' +
            this.likePatternEndingWith(context, value, typeClass, false) +
            this.likeEscape()
        )
    }
    startsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this.likeAnyText(context, valueSource, false)
        }
        return this.startsWithInsensitiveText(context, valueSource, value, typeClass)
    }
    protected startsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this.supportILike()) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                this.likeInsensitiveOperator(false) +
                this.likePatternStartingWith(context, value, typeClass, false) +
                this.insensitiveCollate(collation) +
                this.likeEscape()
            )
        } else {
            return (
                'lower(' +
                this.appendSql(valueSource, context, false) +
                ') like ' +
                this.likePatternStartingWith(context, value, typeClass, true) +
                this.likeEscape()
            )
        }
    }
    notStartsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this.likeAnyText(context, valueSource, true)
        }
        return this.notStartsWithInsensitiveText(context, valueSource, value, typeClass)
    }
    protected notStartsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this.supportILike()) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                this.likeInsensitiveOperator(true) +
                this.likePatternStartingWith(context, value, typeClass, false) +
                this.insensitiveCollate(collation) +
                this.likeEscape()
            )
        } else {
            return (
                'lower(' +
                this.appendSql(valueSource, context, false) +
                ') not like ' +
                this.likePatternStartingWith(context, value, typeClass, true) +
                this.likeEscape()
            )
        }
    }
    endsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this.likeAnyText(context, valueSource, false)
        }
        return this.endsWithInsensitiveText(context, valueSource, value, typeClass)
    }
    protected endsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this.supportILike()) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                this.likeInsensitiveOperator(false) +
                this.likePatternEndingWith(context, value, typeClass, false) +
                this.insensitiveCollate(collation) +
                this.likeEscape()
            )
        } else {
            return (
                'lower(' +
                this.appendSql(valueSource, context, false) +
                ') like ' +
                this.likePatternEndingWith(context, value, typeClass, true) +
                this.likeEscape()
            )
        }
    }
    notEndsWithInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this.likeAnyText(context, valueSource, true)
        }
        return this.notEndsWithInsensitiveText(context, valueSource, value, typeClass)
    }
    protected notEndsWithInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this.supportILike()) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                this.likeInsensitiveOperator(true) +
                this.likePatternEndingWith(context, value, typeClass, false) +
                this.insensitiveCollate(collation) +
                this.likeEscape()
            )
        } else {
            return (
                'lower(' +
                this.appendSql(valueSource, context, false) +
                ') not like ' +
                this.likePatternEndingWith(context, value, typeClass, true) +
                this.likeEscape()
            )
        }
    }
    contains(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this.likeAnyText(context, valueSource, false)
        }
        return (
            this.appendSqlParenthesis(valueSource, context, false) + ' like ' + this.likePatternContaining(context, value, typeClass, false) + this.likeEscape()
        )
    }
    notContains(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this.likeAnyText(context, valueSource, true)
        }
        return (
            this.appendSqlParenthesis(valueSource, context, false) +
            ' not like ' +
            this.likePatternContaining(context, value, typeClass, false) +
            this.likeEscape()
        )
    }
    containsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this.likeAnyText(context, valueSource, false)
        }
        return this.containsInsensitiveText(context, valueSource, value, typeClass)
    }
    protected containsInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this.supportILike()) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                this.likeInsensitiveOperator(false) +
                this.likePatternContaining(context, value, typeClass, false) +
                this.insensitiveCollate(collation) +
                this.likeEscape()
            )
        } else {
            return (
                'lower(' +
                this.appendSql(valueSource, context, false) +
                ') like ' +
                this.likePatternContaining(context, value, typeClass, true) +
                this.likeEscape()
            )
        }
    }
    notContainsInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return this.likeAnyText(context, valueSource, true)
        }
        return this.notContainsInsensitiveText(context, valueSource, value, typeClass)
    }
    protected notContainsInsensitiveText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        const collation = this.connectionConfiguration.insensitiveCollation
        if (collation || collation === '' || this.supportILike()) {
            return (
                this.appendSqlParenthesis(valueSource, context, false) +
                this.likeInsensitiveOperator(true) +
                this.likePatternContaining(context, value, typeClass, false) +
                this.insensitiveCollate(collation) +
                this.likeEscape()
            )
        } else {
            return (
                'lower(' +
                this.appendSql(valueSource, context, false) +
                ') not like ' +
                this.likePatternContaining(context, value, typeClass, true) +
                this.likeEscape()
            )
        }
    }
    // SqlComparator2
    between(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        if (this.isZonedTextComparison(typeClass)) {
            return this.between(
                context,
                new ZonedTextInstantOperand(valueSource),
                zonedTextInstantValue(value),
                zonedTextInstantValue(value2),
                registeredDataType('instant'),
            )
        }
        if (this.uuidTextComparedAsText(valueSource, value, true) || this.uuidTextComparedAsText(valueSource, value2, true)) {
            return this.between(context, this.uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), uuidTextAsTextValue(value2), typeClass)
        }
        // Both bounds are compared against the SAME receiver, so they are widened together: one
        // fractional bound decides the data type of the pair.
        const bounds = [value, value2]
        const boundClass = valueOperandClassOf(typeClass, bounds)
        const boundNeedsTypeCast = this.operandClassNeedsTypeCast(typeClass, boundClass)
        return (
            this.appendSqlParenthesis(valueSource, context, false) +
            ' between ' +
            this.appendValueParenthesis(value, context, boundClass, boundNeedsTypeCast) +
            ' and ' +
            this.appendValueParenthesis(value2, context, boundClass, boundNeedsTypeCast)
        )
    }
    notBetween(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        if (this.isZonedTextComparison(typeClass)) {
            return this.notBetween(
                context,
                new ZonedTextInstantOperand(valueSource),
                zonedTextInstantValue(value),
                zonedTextInstantValue(value2),
                registeredDataType('instant'),
            )
        }
        if (this.uuidTextComparedAsText(valueSource, value, true) || this.uuidTextComparedAsText(valueSource, value2, true)) {
            return this.notBetween(context, this.uuidTextAsTextReceiver(valueSource), uuidTextAsTextValue(value), uuidTextAsTextValue(value2), typeClass)
        }
        // Both bounds are compared against the SAME receiver, so they are widened together: one
        // fractional bound decides the data type of the pair.
        const bounds = [value, value2]
        const boundClass = valueOperandClassOf(typeClass, bounds)
        const boundNeedsTypeCast = this.operandClassNeedsTypeCast(typeClass, boundClass)
        return (
            this.appendSqlParenthesis(valueSource, context, false) +
            ' not between ' +
            this.appendValueParenthesis(value, context, boundClass, boundNeedsTypeCast) +
            ' and ' +
            this.appendValueParenthesis(value2, context, boundClass, boundNeedsTypeCast)
        )
    }
    // SqlOperationStatic0
    pi(_context: SqlBuildContext): string {
        return 'pi()'
    }
    random(_context: SqlBuildContext): string {
        return 'random()'
    }
    currentDate(_context: SqlBuildContext): string {
        return 'current_date'
    }
    currentTime(_context: SqlBuildContext): string {
        return 'current_time'
    }
    currentTimestamp(_context: SqlBuildContext): string {
        return 'current_timestamp'
    }
    /** The time of now in the zone of the database, without zone: the current time */
    currentPlainTime(context: SqlBuildContext): string {
        return this.currentTime(context)
    }
    /** The date and time of now in the zone of the database, without zone: the current date and time */
    currentPlainDateTime(context: SqlBuildContext): string {
        return this.currentTimestamp(context)
    }
    /** The instant of now, with all the digits of the fraction of a second the database gives: the current date and time */
    currentInstant(context: SqlBuildContext): string {
        return this.currentTimestamp(context)
    }
    defaultKeyword(_context: SqlBuildContext): string {
        return 'default'
    }
    protected trueValue(): string {
        return 'true'
    }
    trueLiteral(_context: SqlBuildContext): string {
        return this.trueValue()
    }
    protected trueValueForCondition(): string {
        return 'true'
    }
    trueLiteralForCondition(_context: SqlBuildContext): string {
        return this.trueValueForCondition()
    }
    protected falseValue(): string {
        return 'false'
    }
    falseLiteral(_context: SqlBuildContext): string {
        return this.falseValue()
    }
    protected falseValueForCondition(): string {
        return 'false'
    }
    falseLiteralForCondition(_context: SqlBuildContext): string {
        return this.falseValueForCondition()
    }
    // SqlOperationStatic01
    constant(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this.appendValue(value, context, typeClass, forceTypeCast)
    }
    constantForCondition(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this.appendConditionValue(value, context, typeClass, forceTypeCast)
    }
    exists(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return 'exists(' + this.appendValue(value, context, typeClass, forceTypeCast) + ')'
    }
    notExists(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return 'not exists(' + this.appendValue(value, context, typeClass, forceTypeCast) + ')'
    }
    // INTERNAL to the builders, deliberately NOT on the `SqlBuilder` interface: it is only ever reached as
    // `this.escapeLikeWildcard(...)` from the `like`/`startsWith`/`contains` emitters, and dialects override it. Its
    // argument order (`value` first) differs from every interface-dispatched op, so exposing it would let a value
    // source be built over it and emit its arguments in the wrong order.
    protected escapeLikeWildcard(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (typeof value === 'string') {
            let text = value
            if (likeWildcardOrEscape.test(text)) {
                text = text.replaceAll('\\', '\\\\')
                text = text.replaceAll('%', '\\%')
                text = text.replaceAll('_', '\\_')
            }
            return this.appendValue(text, context, typeClass, forceTypeCast)
        } else {
            const backslash = this.literalBackslash()
            return (
                'replace(replace(replace(' +
                this.appendValue(value, context, typeClass, forceTypeCast) +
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
    negate(context: SqlBuildContext, valueSource: SqlPart): string {
        const sql = this.appendConditionSql(valueSource, context, false)
        if (!sql) {
            return sql
        }
        if (sql === this.trueValueForCondition()) {
            return this.falseValueForCondition()
        } else if (sql === this.falseValueForCondition()) {
            return this.trueValueForCondition()
        }

        if (this.conditionNeedsParenthesis(valueSource)) {
            return 'not (' + sql + ')'
        }
        return 'not ' + sql
    }
    collate(context: SqlBuildContext, valueSource: SqlPart, collation: string): string {
        return this.appendSqlParenthesis(valueSource, context, false) + ' collate ' + this.appendCollationName(collation)
    }
    toLowerCase(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'lower(' + this.appendSql(valueSource, context, false) + ')'
    }
    toUpperCase(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'upper(' + this.appendSql(valueSource, context, false) + ')'
    }
    length(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'length(' + this.appendSql(valueSource, context, false) + ')'
    }
    trim(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'trim(' + this.appendSql(valueSource, context, false) + ')'
    }
    trimLeft(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'ltrim(' + this.appendSql(valueSource, context, false) + ')'
    }
    trimRight(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'rtrim(' + this.appendSql(valueSource, context, false) + ')'
    }
    reverse(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'reverse(' + this.appendSql(valueSource, context, false) + ')'
    }
    /**
     * The numeric family of the SQL an operand emits:
     *
     * - `approximate`: a floating point expression.
     * - `exact`: an integer or fixed point expression. Engines divide two exact operands
     *   exactly — or as an integer division, dropping the fractional part entirely.
     * - `unknown`: the declared type doesn't say. A `RealsType` of the user is declared by the
     *   application and may be backed by either (a DECIMAL money column, say), and anything
     *   that is not a value source is a bound value or a raw fragment.
     *
     * Engines apply different rules to each — division, rounding tie-breaks — so a dialect
     * telling them apart asks here instead of guessing from the emitted string. **When it is
     * `unknown` the caller must take the safe branch**, which is always to cast.
     */
    protected numericFamilyOf(operand: unknown): 'approximate' | 'exact' | 'unknown' {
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
    protected appendCastAsDouble(sql: string): string {
        return 'cast(' + sql + ' as real)'
    }
    protected appendCastAsInteger(sql: string): string {
        return 'cast(' + sql + ' as integer)'
    }
    asDouble(context: SqlBuildContext, valueSource: SqlPart): string {
        return this.appendCastAsDouble(this.appendSqlParenthesis(valueSource, context, false))
    }
    asInt(context: SqlBuildContext, valueSource: SqlPart): string {
        // The value is rounded first (the declared type is an integer one) and then cast,
        // so the emitted SQL type matches the type declared to the user. Without the cast
        // the expression stays a floating point one, and any later integer arithmetic is
        // computed in floating point, silently losing precision beyond 2^53.
        return this.appendCastAsInteger(this.round(context, valueSource))
    }
    asBigint(context: SqlBuildContext, valueSource: SqlPart): string {
        return this.appendCastAsInteger(this.round(context, valueSource))
    }
    abs(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'abs(' + this.appendSql(valueSource, context, false) + ')'
    }
    ceil(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'ceil(' + this.appendSql(valueSource, context, false) + ')'
    }
    floor(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'floor(' + this.appendSql(valueSource, context, false) + ')'
    }
    round(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'round(' + this.appendSql(valueSource, context, false) + ')'
    }
    exp(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'exp(' + this.appendSql(valueSource, context, false) + ')'
    }
    ln(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'ln(' + this.appendSql(valueSource, context, false) + ')'
    }
    log10(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'log(' + this.appendSql(valueSource, context, false) + ')'
    }
    sqrt(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'sqrt(' + this.appendSql(valueSource, context, false) + ')'
    }
    cbrt(context: SqlBuildContext, valueSource: SqlPart): string {
        // No portable native CBRT exists across engines, and `power(x, 1/3)` returns NaN
        // (or an error) for negative x on every engine except PostgreSQL. Emulate the cube
        // root as `sign(x) * power(abs(x), 1/3)` so it works for the full real domain.
        //
        // The exponent is spelled with an exponent marker so every engine reads it as an
        // approximate (floating point) literal. Written as `1.0 / 3.0` it is an exact
        // literal on MySQL / MariaDB (DECIMAL) and SQL Server (numeric), where the division
        // truncates to a handful of decimals and the exponent loses most of its digits.
        return 'sign(' + this.appendSql(valueSource, context, false) + ') * power(' + this.cbrtRadicand(context, valueSource) + ', 1.0e0 / 3.0e0)'
    }
    protected cbrtRadicand(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'abs(' + this.appendSql(valueSource, context, false) + ')'
    }
    sign(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'sign(' + this.appendSql(valueSource, context, false) + ')'
    }
    acos(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'acos(' + this.appendSql(valueSource, context, false) + ')'
    }
    asin(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'asin(' + this.appendSql(valueSource, context, false) + ')'
    }
    atan(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'atan(' + this.appendSql(valueSource, context, false) + ')'
    }
    cos(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cos(' + this.appendSql(valueSource, context, false) + ')'
    }
    cot(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'cot(' + this.appendSql(valueSource, context, false) + ')'
    }
    sin(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'sin(' + this.appendSql(valueSource, context, false) + ')'
    }
    tan(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'tan(' + this.appendSql(valueSource, context, false) + ')'
    }
    zonedDateTimeUnsupported(): never {
        throw new TsSqlProcessingError(
            { reason: 'UNSUPPORTED_QUERY' },
            'A zoned date and time (zonedDateTime) needs a database that computes with the rules of the time zones, Oracle or PostgreSQL: this database has none',
        )
    }
    /** Whether a zonedDateTime is kept as its RFC 9557 text: its SQL is that text */
    zonedKeptAsText(): boolean {
        return false
    }
    /**
     * A comparison of a zoned date and time kept as text (see zonedKeptAsText), which is the comparison of their
     * instants, as on the databases with zones and as Temporal's compare (its text compares its wall clock)
     */
    protected isZonedTextComparison(typeClass: DataTypeClass): boolean {
        return this.zonedKeptAsText() && isZonedDateTimeClass(typeClass)
    }
    /** The text of a uuid */
    asString(context: SqlBuildContext, valueSource: SqlPart): string {
        return this.appendSqlParenthesis(valueSource, context, false)
    }
    asNullValue(context: SqlBuildContext, typeClass: DataTypeClass): string {
        // The literal null is not a parameter
        const adapterContext = this.typeAdapterContextOf(context)
        adapterContext.prepareParam(undefined, undefined, false, typeClass, sqlDataTypeOf(typeClass))
        adapterContext.valueSentToDB = null
        const result = this.nextTypeAdapter.transformPlaceholder('null', adapterContext)
        adapterContext.clearParam()
        return result
    }
    // Oracle recursive
    prior(context: SqlBuildContext, valueSource: SqlPart): string {
        return 'prior ' + this.appendSql(valueSource, context, false)
    }
    // SqlFunction1
    valueWhenNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return 'coalesce(' + this.appendSql(valueSource, context, false) + ', ' + this.appendValueOperand(value, context, typeClass) + ')'
    }
    nullIfValue(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return 'nullif(' + this.appendSql(valueSource, context, false) + ', ' + this.appendValueOperand(value, context, typeClass) + ')'
    }
    and(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        context.resultingOperation = undefined
        const sql = this.appendConditionSql(valueSource, context, false)
        const op = context.resultingOperation
        context.resultingOperation = undefined
        // With nothing on the left the value stands alone, and in a select it needs its type as any other value
        const sql2 = this.appendConditionValue(value, context, typeClass, !sql)
        const op2 = context.resultingOperation
        context.resultingOperation = undefined
        if (!sql || sql === this.trueValueForCondition()) {
            // sql === this.trueValueForCondition() reduce unnecesary ands allowing dynamic queries
            context.resultingOperation = op2
            return sql2
        } else if (!sql2 || sql2 === this.trueValueForCondition()) {
            // sql2 === this.trueValueForCondition() reduce unnecesary ands allowing dynamic queries
            context.resultingOperation = op
            return sql
        } else {
            let result
            if (op === 'or') {
                result = '(' + sql + ')'
            } else {
                result = sql
            }
            result += ' and '
            if (op2 === 'or') {
                result += '(' + sql2 + ')'
            } else {
                result += sql2
            }
            context.resultingOperation = 'and'
            return result
        }
    }
    or(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        context.resultingOperation = undefined
        const sql = this.appendConditionSql(valueSource, context, false)
        const op = context.resultingOperation
        context.resultingOperation = undefined
        // With nothing on the left the value stands alone, and in a select it needs its type as any other value
        const sql2 = this.appendConditionValue(value, context, typeClass, !sql)
        const op2 = context.resultingOperation
        context.resultingOperation = undefined
        if (!sql || sql === this.falseValueForCondition()) {
            // !sql || sql === this.falseValueForCondition() reduce unnecesary ors allowing dynamic queries
            context.resultingOperation = op2
            return sql2
        } else if (!sql2 || sql2 === this.falseValueForCondition()) {
            // !sql2 || sql2 === this.falseValueForCondition() reduce unnecesary ors allowing dynamic queries
            context.resultingOperation = op
            return sql
        } else {
            let result
            if (op === 'and') {
                result = '(' + sql + ')'
            } else {
                result = sql
            }
            result += ' or '
            if (op2 === 'and') {
                result += '(' + sql2 + ')'
            } else {
                result += sql2
            }
            context.resultingOperation = 'or'
            return result
        }
    }
    concat(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return this.concatSql(
            this.isEmptyTextKnownWhenTheQueryIsBuilt(valueSource) ? "''" : this.appendSqlParenthesisExcluding(valueSource, context, 'concat', false),
            this.isEmptyTextKnownWhenTheQueryIsBuilt(value) ? "''" : this.appendValueParenthesisExcluding(value, context, typeClass, 'concat', false),
        )
    }
    /**
     * `concatIgnoringNull`: a null operand counts as the empty text. An operand null when the query is built is dropped;
     * the rest is written by `appendConcatIgnoringNull`. The append excludes this operation from parenthesis, so a
     * chain renders through this method again and stays flat
     */
    concatIgnoringNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        if (this.isNullValue(value)) {
            if (this.isNullValue(valueSource)) {
                // Nothing left to concatenate: the empty string is what the operation answers.
                return "''"
            }
            return this.appendSqlParenthesisExcluding(valueSource, context, 'concatIgnoringNull', false)
        }
        if (this.isNullValue(valueSource)) {
            return this.appendValueParenthesisExcluding(value, context, typeClass, 'concatIgnoringNull', false)
        }
        return this.appendConcatIgnoringNull(context, valueSource, value, typeClass)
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
    protected appendConcatIgnoringNull(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        let left: string
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(valueSource)) {
            left = "''"
        } else {
            left = this.appendSqlParenthesisExcluding(valueSource, context, 'concatIgnoringNull', false)
            if (this.isOptionalValue(valueSource)) {
                left = 'coalesce(' + left + ", '')"
            }
        }
        let right: string
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            right = "''"
        } else {
            right = this.appendValueParenthesisExcluding(value, context, typeClass, 'concatIgnoringNull', false)
            if (this.isOptionalValue(value)) {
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
    // so adding 1 shifts the answer by a character. The negative case of a number (or of a
    // constant, `knownIndexOf`) is resolved HERE, at build time, where its sign is known and
    // the emitted SQL stays as clean as the common path's.
    //
    // This family is written in SQLite's form; a dialect with `right()` and `left()` writes the
    // negative arms with them (`supportRightAndLeft`), and Oracle and SQL Server override the
    // family.
    //
    // The sign of an index the query computes is unknown until it runs: the SQL decides (the `…Computed` methods).
    /** An index of a substr or a substring, the number sent when it is a constant */
    protected knownIndexOf(value: unknown): unknown {
        if (value instanceof ValueSourceNode && value.isConstValue()) {
            const sent = this.transformParamToDB(value.valueSource.getConstValue(), classOf(value.valueSource))
            if (typeof sent === 'number' || typeof sent === 'bigint') {
                return Number(sent)
            }
        }
        return value
    }
    /** Whether the value is one the query computes, not known when it is built */
    protected isValueOfTheQuery(value: unknown): boolean {
        return value instanceof ValueSourceNode && !value.isConstValue()
    }
    protected appendIndex(value: unknown, context: SqlBuildContext): string {
        return this.appendValue(value, context, registeredDataType('int'), false)
    }
    protected appendIndexParenthesis(value: unknown, context: SqlBuildContext): string {
        return this.appendValueParenthesis(value, context, registeredDataType('int'), false)
    }
    /** The text a substr or a substring takes a part of */
    protected appendSubstrText(valueSource: SqlPart, context: SqlBuildContext): string {
        return this.appendSql(valueSource, context, false)
    }
    /** The substr of the dialect with a start that isn't negative, up to the end without a count */
    protected appendSubstrFrom(context: SqlBuildContext, valueSource: SqlPart, start: unknown, count: unknown): string {
        return (
            'substr(' +
            this.appendSubstrText(valueSource, context) +
            ', ' +
            this.appendIndexParenthesis(start, context) +
            ' + 1' +
            (count === undefined ? ')' : ', ' + this.appendSubstrCount(count, context) + ')')
        )
    }
    /** The count of a substr, 0 when it is negative: on MariaDB, MySQL and Oracle a negative one gives an empty text too */
    protected appendSubstrCount(count: unknown, context: SqlBuildContext): string {
        return this.appendIndex(count, context)
    }
    /** `count` where the database rejects a negative one */
    protected appendSubstrCountNotNegative(count: unknown, context: SqlBuildContext): string {
        if (!this.isValueOfTheQuery(count)) {
            return this.appendIndex(count, context)
        }
        // Not `greatest(count, 0)`, which gives 0 for a null one
        return 'case when ' + this.appendIndexParenthesis(count, context) + ' < 0 then 0 else ' + this.appendIndex(count, context) + ' end'
    }
    /** A substr whose start the query computes: negative, it counts from the end */
    protected substrComputed(context: SqlBuildContext, valueSource: SqlPart, start: unknown, count: unknown): string {
        const condition = 'case when ' + this.appendIndexParenthesis(start, context) + ' < 0 then '
        let tail = 'right(' + this.appendSubstrText(valueSource, context) + ', abs(' + this.appendIndex(start, context) + '))'
        if (count !== undefined) {
            tail = 'left(' + tail + ', ' + this.appendSubstrCount(count, context) + ')'
        }
        return condition + tail + ' else ' + this.appendSubstrFrom(context, valueSource, start, count) + ' end'
    }
    /** A substring to the end whose start the query computes: negative, it is 0 */
    protected substringToEndComputed(context: SqlBuildContext, valueSource: SqlPart, start: unknown): string {
        return 'substr(' + this.appendSubstrText(valueSource, context) + ', ' + this.greatestFunction() + '(' + this.appendIndex(start, context) + ', 0) + 1)'
    }
    /** A substring with an index the query computes: a negative one is 0, and they are swapped when start > end */
    protected substringComputed(context: SqlBuildContext, valueSource: SqlPart, start: unknown, end: unknown): string {
        return (
            'substr(' +
            this.appendSubstrText(valueSource, context) +
            ', ' +
            this.lowerIndex(start, end, context) +
            ' + 1, ' +
            this.greatestFunction() +
            '(' +
            this.appendIndex(start, context) +
            ', ' +
            this.appendIndex(end, context) +
            ', 0) - ' +
            this.lowerIndex(start, end, context) +
            ')'
        )
    }
    /** The lower of two indexes, 0 when it is negative; a null one gives null */
    private lowerIndex(start: unknown, end: unknown, context: SqlBuildContext): string {
        return this.greatestFunction() + '(' + this.leastFunction() + '(' + this.appendIndex(start, context) + ', ' + this.appendIndex(end, context) + '), 0)'
    }
    protected greatestFunction(): string {
        return 'greatest'
    }
    protected leastFunction(): string {
        return 'least'
    }
    substrToEnd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        value = this.knownIndexOf(value)
        if (this.isValueOfTheQuery(value)) {
            return this.substrComputed(context, valueSource, value, undefined)
        }
        if (typeof value === 'number') {
            if (value < 0) {
                if (this.supportRightAndLeft()) {
                    return this.rightOf(this.appendSql(valueSource, context, false), value, context)
                }
                // SQLite counts a negative start from the end and clamps an out-of-range one
                // to the whole string, which is exactly `String.prototype.substr`.
                return 'substr(' + this.appendSql(valueSource, context, false) + ', ' + this.appendValue(value, context, registeredDataType('int'), false) + ')'
            }
            return 'substr(' + this.appendSql(valueSource, context, false) + ', ' + this.appendValue(value + 1, context, registeredDataType('int'), false) + ')'
        } else {
            return (
                'substr(' +
                this.appendSql(valueSource, context, false) +
                ', ' +
                this.appendValueParenthesis(value, context, registeredDataType('int'), false) +
                ' + 1)'
            )
        }
    }
    /**
     * Whether the dialect has `right()` and `left()`, which are exactly `String.prototype.substr`'s negative start, out-of-range
     * clamp included; where `substr()` has a negative start, it doesn't count from the end or diverges from JS out of range
     */
    protected supportRightAndLeft(): boolean {
        return false
    }
    /** The tail of the text written as `receiverSql` that a negative start of `substr` takes */
    protected rightOf(receiverSql: string, start: number, context: SqlBuildContext): string {
        return 'right(' + receiverSql + ', ' + this.appendValue(-start, context, registeredDataType('int'), false) + ')'
    }
    substringToEnd(context: SqlBuildContext, valueSource: SqlPart, value: unknown, _typeClass: DataTypeClass): string {
        value = this.knownIndexOf(value)
        if (this.isValueOfTheQuery(value)) {
            return this.substringToEndComputed(context, valueSource, value)
        }
        if (typeof value === 'number') {
            // `String.prototype.substring` clamps a negative index to 0 — unlike `substr`,
            // it never counts from the end — so the clamp is applied before the `+ 1` and
            // the emitted SQL is the same one a 0 would have produced.
            const start = value < 0 ? 0 : value
            return 'substr(' + this.appendSql(valueSource, context, false) + ', ' + this.appendValue(start + 1, context, registeredDataType('int'), false) + ')'
        } else {
            return (
                'substr(' +
                this.appendSql(valueSource, context, false) +
                ', ' +
                this.appendValueParenthesis(value, context, registeredDataType('int'), false) +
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
    protected operandNeedsTypeCast(typeClass: DataTypeClass, value: unknown): boolean {
        return this.operandClassNeedsTypeCast(typeClass, valueOperandClassOf(typeClass, value))
    }
    /** Whether a value of the class given, in an operation of the data type of typeClass, needs its type written: see operandNeedsTypeCast */
    private operandClassNeedsTypeCast(typeClass: DataTypeClass, operandClass: DataTypeClass): boolean {
        return operandClass !== typeClass && isIntegerSql(typeClass) && sqlFamilyOf(operandClass) === 'approximate numeric'
    }
    /** A value given to an operation of the data type of typeClass (`equals`, `in`, `valueWhenNull`, ...), sent with its operand class */
    protected appendValueOperand(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        const operandClass = valueOperandClassOf(typeClass, value)
        return this.appendValue(value, context, operandClass, this.operandClassNeedsTypeCast(typeClass, operandClass))
    }
    protected appendValueOperandParenthesis(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        const operandClass = valueOperandClassOf(typeClass, value)
        return this.appendValueParenthesis(value, context, operandClass, this.operandClassNeedsTypeCast(typeClass, operandClass))
    }
    private appendSpreadValueOperand(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        const operandClass = valueOperandClassOf(typeClass, value)
        return this.appendSpreadValue(value, context, operandClass, this.operandClassNeedsTypeCast(typeClass, operandClass))
    }
    protected moduloRequiresFloatHandling(typeClass: DataTypeClass, value: unknown): boolean {
        // `modulo` only receives the receiver's column type, but the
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
    power(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            'power(' +
            this.appendSql(valueSource, context, false) +
            ', ' +
            this.appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    logn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // The public API `value.logn(n)` means log base n of value, i.e. `log_n(value)`.
        // PostgreSQL, MariaDB, MySQL, SQLite and Oracle all spell this as `LOG(base, value)`
        // — base first. SQL Server's LOG is `LOG(value, base)` and overrides this method.
        return (
            'log(' +
            this.appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value)) +
            ', ' +
            this.appendSql(valueSource, context, false) +
            ')'
        )
    }
    roundn(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return 'round(' + this.appendSql(valueSource, context, false) + ', ' + this.appendRoundnScale(value, context, typeClass) + ')'
    }
    /**
     * The scale of roundn is a whole number of decimals, which TypeScript can't express: a number whose value sent to
     * the database (after the type adapter, which can scale it) is fractional is sent rounded, ties away from zero (the
     * rule of round), as an int, so every database receives the same scale. Anything else is kept, and everything with
     * usePlatformDependentRound
     */
    protected roundnScale(value: unknown, typeClass: DataTypeClass): { value: unknown; typeClass: DataTypeClass } {
        const argumentClass = arithmeticOperandClassOf(typeClass, value)
        if (typeof value === 'number' && !this.connectionConfiguration.usePlatformDependentRound) {
            const sent = this.transformParamToDB(value, argumentClass)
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
    protected roundnTruncatesTheScale(): boolean {
        return false
    }
    /** The SQL that rounds an expression to an integer, for the scale of roundn */
    protected appendRoundToInteger(sql: string): string {
        return 'round(' + sql + ')'
    }
    /** The operand is an integer as sent to the database: a number, a constant or a value source of an integer type */
    protected isIntegerOperand(value: unknown, typeClass: DataTypeClass): boolean {
        // As sent to the database: a type adapter can turn a fractional number into an integer one
        if (typeof value === 'number') {
            return Number.isInteger(this.transformParamToDB(value, typeClass))
        }
        if (value instanceof ValueSourceNode) {
            const nodeValue = value.valueSource
            if (nodeValue.isConstValue()) {
                return Number.isInteger(this.transformParamToDB(nodeValue.getConstValue(), classOf(nodeValue)))
            }
            return isIntegerSql(classOf(nodeValue))
        }
        return false
    }
    /** The scale of roundn: a fractional number is rounded, and a value source that isn't an integer where the database truncates it */
    protected appendRoundnScale(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        const scale = this.roundnScale(value, typeClass)
        const sql = this.appendValue(scale.value, context, scale.typeClass, false)
        if (
            this.roundnTruncatesTheScale() &&
            !this.connectionConfiguration.usePlatformDependentRound &&
            scale.value instanceof ValueSourceNode &&
            !this.isIntegerOperand(scale.value, scale.typeClass)
        ) {
            return this.appendRoundToInteger(sql)
        }
        return sql
    }
    minimumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            'least(' +
            this.appendSql(valueSource, context, false) +
            ', ' +
            this.appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    maximumBetweenTwoValues(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            'greatest(' +
            this.appendSql(valueSource, context, false) +
            ', ' +
            this.appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value)) +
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
     * `<inner>` is `minAndMaxValueSelection` — the bare `least`/`greatest` here (the coherent
     * base form); `functionName` is `'least'` for the smaller value, `'greatest'` for the
     * larger. SQL Server overrides `minAndMaxValueSelection` to emulate the pair with `iif`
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
    protected minAndMaxValueBetweenTwoValuesPoisoningNull(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        typeClass: DataTypeClass,
        userFunction: string | undefined,
        functionName: string,
    ): string {
        const argumentClass = arithmeticOperandClassOf(typeClass, value)
        const argumentNeedsTypeCast = this.operandClassNeedsTypeCast(typeClass, argumentClass)
        if (this.connectionConfiguration.ignoreNullInMinAndMaxValue) {
            // Opt-out: keep the engine's native least/greatest, which ignores a NULL operand.
            return this.minAndMaxValueSelection(context, valueSource, value, argumentClass, functionName, argumentNeedsTypeCast)
        }
        if (userFunction) {
            // Opt-in: a user-provided null-propagating function; it poisons NULL itself, no CASE.
            return (
                userFunction +
                '(' +
                this.appendSql(valueSource, context, false) +
                ', ' +
                this.appendValue(value, context, argumentClass, argumentNeedsTypeCast) +
                ')'
            )
        }
        if (this.isNullValue(valueSource) || this.isNullValue(value)) {
            // A NULL operand poisons the result, and this operand is already known to be NULL
            // here, so the result is NULL: asking the database to compute a value it cannot
            // reach is pure noise.
            return this.asNullValue(context, argumentClass)
        }
        const receiverOptional = this.canBeNullWhenTheQueryRuns(valueSource)
        const operandOptional = value instanceof SqlPart && this.canBeNullWhenTheQueryRuns(value)
        if (!receiverOptional && !operandOptional) {
            // Nothing can be null, emit the bare native form.
            return this.minAndMaxValueSelection(context, valueSource, value, argumentClass, functionName, argumentNeedsTypeCast)
        }
        // Build the null check first so its parameters are appended before the inner's.
        let nullCheck = receiverOptional ? this.isNull(context, valueSource) : ''
        if (operandOptional) {
            nullCheck += (nullCheck === '' ? '' : ' or ') + this.isNull(context, value)
        }
        return (
            'case when ' +
            nullCheck +
            ' then null else ' +
            this.minAndMaxValueSelection(context, valueSource, value, argumentClass, functionName, argumentNeedsTypeCast) +
            ' end'
        )
    }
    /**
     * The bare two-value min/max selection with NO null handling: `<functionName>(a, b)`,
     * i.e. `least` / `greatest` — the coherent base form, used by PostgreSQL (and reachable
     * by any dialect that keeps `least`/`greatest`). SQL Server overrides this to emulate
     * the pair with `iif` on the versions where `least`/`greatest` do not exist.
     */
    protected minAndMaxValueSelection(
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
            this.appendSql(valueSource, context, false) +
            ', ' +
            this.appendValue(value, context, argumentClass, argumentNeedsTypeCast) +
            ')'
        )
    }
    add(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            this.appendSqlParenthesisExcluding(valueSource, context, 'add', false) +
            ' + ' +
            this.appendValueParenthesisExcluding(value, context, arithmeticOperandClassOf(typeClass, value), 'add', this.operandNeedsTypeCast(typeClass, value))
        )
    }
    subtract(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            this.appendSqlParenthesisExcluding(valueSource, context, 'subtract', false) +
            ' - ' +
            this.appendValueParenthesis(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value))
        )
    }
    multiply(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            this.appendSqlParenthesisExcluding(valueSource, context, 'multiply', false) +
            ' * ' +
            this.appendValueParenthesisExcluding(
                value,
                context,
                arithmeticOperandClassOf(typeClass, value),
                'multiply',
                this.operandNeedsTypeCast(typeClass, value),
            )
        )
    }
    divide(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        // `divide` always yields a double — it mirrors JavaScript's `/`, which has no
        // integer division. Engines are not so kind: dividing two exact operands either
        // truncates the quotient (MySQL / MariaDB cut it at div_precision_increment
        // decimals) or drops the fraction outright (`1 / 3` is `0` on PostgreSQL and
        // SQL Server). A single floating point operand makes the whole division floating
        // point on every dialect, so the cast is emitted only when neither operand is
        // already known to be one.
        const dividend = this.appendSqlParenthesis(valueSource, context, false)
        const divisor = this.appendValueParenthesis(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value))
        if (this.numericFamilyOf(valueSource) === 'approximate' || this.numericFamilyOf(value) === 'approximate') {
            return dividend + ' / ' + divisor
        }
        return this.appendCastAsDouble(dividend) + ' / ' + divisor
    }
    modulo(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            this.appendSqlParenthesis(valueSource, context, false) +
            ' % ' +
            this.appendValueParenthesis(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value))
        )
    }
    atan2(context: SqlBuildContext, valueSource: SqlPart, value: unknown, typeClass: DataTypeClass): string {
        return (
            'atan2(' +
            this.appendSql(valueSource, context, false) +
            ', ' +
            this.appendValue(value, context, arithmeticOperandClassOf(typeClass, value), this.operandNeedsTypeCast(typeClass, value)) +
            ')'
        )
    }
    // SqlFunction2
    /**
     * `String.prototype.substr` clamps a negative count to 0 (`'abcdef'.substr(2, -1)` is
     * `''`), while SQL either rejects a negative length outright (PostgreSQL: "negative
     * substring length not allowed") or reads it as something else entirely (`left(x, -1)`
     * means "all but the last character"). A literal count is clamped here, at build time.
     * A count the query computes is clamped in the SQL (appendSubstrCount).
     */
    protected clampSubstrCount(count: unknown): unknown {
        count = this.knownIndexOf(count)
        if (typeof count === 'number' && count < 0) {
            return 0
        }
        return count
    }
    substr(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, _typeClass: DataTypeClass): string {
        value = this.knownIndexOf(value)
        value2 = this.clampSubstrCount(value2)
        if (this.isValueOfTheQuery(value)) {
            return this.substrComputed(context, valueSource, value, value2)
        }
        if (typeof value === 'number') {
            if (value < 0) {
                if (this.supportRightAndLeft()) {
                    return (
                        'left(' +
                        this.rightOf(this.appendSql(valueSource, context, false), value, context) +
                        ', ' +
                        this.appendSubstrCount(value2, context) +
                        ')'
                    )
                }
                // The 3-argument form does NOT clamp an out-of-range negative start the way
                // the 2-argument one does: `substr('abcdef', -10, 2)` is '' here, where JS
                // clamps the start to 0 and answers 'ab'. So the tail is taken with the
                // 2-argument form — which clamps — and the count applied to that tail. This
                // nests rather than guarding with `max(start, -length(x))` so the receiver is
                // still referenced ONCE: a guard would emit it (and bind it) twice.
                return (
                    'substr(substr(' +
                    this.appendSql(valueSource, context, false) +
                    ', ' +
                    this.appendValue(value, context, registeredDataType('int'), false) +
                    '), 1, ' +
                    this.appendSubstrCount(value2, context) +
                    ')'
                )
            }
            return (
                'substr(' +
                this.appendSql(valueSource, context, false) +
                ', ' +
                this.appendValue(value + 1, context, registeredDataType('int'), false) +
                ', ' +
                this.appendSubstrCount(value2, context) +
                ')'
            )
        } else {
            return (
                'substr(' +
                this.appendSql(valueSource, context, false) +
                ', ' +
                this.appendValueParenthesis(value, context, registeredDataType('int'), false) +
                ' + 1, ' +
                this.appendValue(value2, context, registeredDataType('int'), false) +
                ')'
            )
        }
    }
    substring(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, _typeClass: DataTypeClass): string {
        value = this.knownIndexOf(value)
        value2 = this.knownIndexOf(value2)
        if (typeof value === 'number' && typeof value2 === 'number') {
            // `String.prototype.substring` clamps both indexes to 0 and swaps them when start > end (`'abcdef'.substring(2, 0)`
            // is 'ab'); a negative length is rejected by PostgreSQL ("negative substring length not allowed")
            const [start, end] = this.clampAndOrderSubstringBounds(value, value2)
            return (
                'substr(' +
                this.appendSql(valueSource, context, false) +
                ', ' +
                this.appendValue(start + 1, context, registeredDataType('int'), false) +
                ', ' +
                this.appendValue(end - start, context, registeredDataType('int'), false) +
                ')'
            )
        }
        if (this.isValueOfTheQuery(value) || this.isValueOfTheQuery(value2)) {
            value = typeof value === 'number' && value < 0 ? 0 : value
            value2 = typeof value2 === 'number' && value2 < 0 ? 0 : value2
            if (value === 0 || value2 === 0) {
                // From the start to the other one, whichever it is
                return 'substr(' + this.appendSubstrText(valueSource, context) + ', 1, ' + this.appendSubstrCount(value === 0 ? value2 : value, context) + ')'
            }
            return this.substringComputed(context, valueSource, value, value2)
        }
        // A constant null
        return (
            'substr(' +
            this.appendSql(valueSource, context, false) +
            ', ' +
            this.appendValueParenthesis(value, context, registeredDataType('int'), false) +
            ' + 1, ' +
            this.appendValue(value2, context, registeredDataType('int'), false) +
            ' - ' +
            this.appendValue(value, context, registeredDataType('int'), false) +
            ')'
        )
    }
    /**
     * `String.prototype.substring`'s index handling: each index is clamped to 0, and the two
     * are swapped when start > end. Both indexes must be known at build time.
     */
    protected clampAndOrderSubstringBounds(start: number, end: number): [number, number] {
        const s = start < 0 ? 0 : start
        const e = end < 0 ? 0 : end
        return s > e ? [e, s] : [s, e]
    }
    replaceAll(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        return this.replaceAllOrEmptyFind(context, valueSource, value, value2, typeClass, false)
    }
    replaceAllInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        return this.replaceAllOrEmptyFind(context, valueSource, value, value2, typeClass, true)
    }
    /** See OPERATIONS.md, "`replaceAll` with an empty text to look for" */
    protected replaceAllOrEmptyFind(
        context: SqlBuildContext,
        valueSource: SqlPart,
        value: unknown,
        value2: unknown,
        typeClass: DataTypeClass,
        insensitive: boolean,
    ): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            if (this.supportReplaceAllEmptyFind()) {
                return this.replaceAllEmptyFind(context, valueSource, value2, typeClass)
            }
            throw new TsSqlProcessingError(
                { reason: 'UNSUPPORTED_QUERY' },
                'replaceAll and replaceAllInsensitive with an empty text to look for, which put the replacement at every position, need a database with regexp_replace (MySQL 8.0, SQL Server 2025): its replace gives the text as it is',
            )
        }
        if (
            this.connectionConfiguration.allowEmptyString &&
            this.isValueOfTheQuery(value) &&
            !(insensitive && this.replaceTextInsensitivePutsEmptyFind()) &&
            this.supportReplaceAllEmptyFind()
        ) {
            const condition = this.emptyTextCondition(context, value, typeClass)
            if (condition !== undefined) {
                const emptyFind = this.replaceAllEmptyFind(context, valueSource, value2, typeClass)
                const replace = insensitive
                    ? this.replaceTextInsensitive(context, valueSource, value, value2, typeClass)
                    : this.replaceText(context, valueSource, value, value2, typeClass)
                return 'case when ' + condition + ' then ' + emptyFind + ' else ' + replace + ' end'
            }
        }
        return insensitive
            ? this.replaceTextInsensitive(context, valueSource, value, value2, typeClass)
            : this.replaceText(context, valueSource, value, value2, typeClass)
    }
    /** Whether the database can put the replacement at every position of a text (`replaceAllEmptyFind`) */
    protected supportReplaceAllEmptyFind(): boolean {
        return false
    }
    /** The text with the replacement at every position, also at the start and at the end: `'aBcb'` and `'X'` give `'XaXBXcXbX'` */
    protected replaceAllEmptyFind(context: SqlBuildContext, valueSource: SqlPart, value2: unknown, typeClass: DataTypeClass): string {
        return this.replaceText(context, valueSource, '', value2, typeClass)
    }
    /** The condition true when a text of the query is empty, or undefined when the database doesn't tell it from null */
    protected emptyTextCondition(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string | undefined {
        return 'length(' + this.appendValue(value, context, typeClass, false) + ') = 0'
    }
    /** Whether the case-insensitive replace already puts the replacement at every position for an empty text to look for */
    protected replaceTextInsensitivePutsEmptyFind(): boolean {
        return false
    }
    protected replaceText(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        return (
            'replace(' +
            this.appendSql(valueSource, context, false) +
            ', ' +
            this.appendReplaceOperand(value, context, typeClass) +
            ', ' +
            this.appendReplaceOperand(value2, context, typeClass) +
            ')'
        )
    }
    /** The text to look for or the replacement of a replace: an empty text known when the query is built is the literal `''` */
    protected appendReplaceOperand(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return "''"
        }
        return this.appendValue(value, context, typeClass, false)
    }
    /**
     * Case-insensitive `replaceAll`, the text without a way to ignore the case: every database overrides it, SQL Server
     * and Oracle (with a collation), MySQL, MariaDB and PostgreSQL (with a regular expression) and SQLite (with a
     * function of the library, or a recursive query)
     */
    protected replaceTextInsensitive(context: SqlBuildContext, valueSource: SqlPart, value: unknown, value2: unknown, typeClass: DataTypeClass): string {
        return this.replaceText(context, valueSource, value, value2, typeClass)
    }
    /**
     * Escape a search term for use as a regular-expression pattern in the regex-driven
     * `replaceAllInsensitive` engines (MySQL / MariaDB / PostgreSQL). Mirrors
     * `escapeLikeWildcard`: a known string literal is escaped in JS at build time (the
     * regex metacharacter set) and bound as a parameter; a value source is escaped at the
     * SQL level with nested `replace(...)`. The backslash is escaped first so the
     * backslashes added for the other metacharacters are not doubled again.
     */
    protected escapeRegexpForReplace(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (typeof value === 'string') {
            return this.appendValue(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), context, typeClass, forceTypeCast)
        }
        const backslash = this.literalBackslash()
        let sql = this.appendRegexpTextToEscape(value, context, typeClass, forceTypeCast)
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
     * (PostgreSQL / MySQL / MariaDB) — the twin of {@link escapeRegexpForReplace} for the
     * search term. In `regexp_replace(src, pattern, replacement, …)` the replacement is NOT
     * literal the way `replaceAll`'s is: on PostgreSQL and MariaDB a backslash starts a
     * substitution (`\1` is a backreference, `\&` the whole match); MySQL's ICU engine adds
     * `$` (`$0` / `$1`). Left unescaped, a `\` (or `$`) in the user's replacement is
     * interpreted, so `replaceAllInsensitive` would diverge from `replaceAll` (always literal)
     * and from its case-sensitive twin. Escaping keeps the replacement literal on both.
     * Base = PostgreSQL / MariaDB: only the backslash is a metacharacter. MySQL adds `$`.
     * Mirrors {@link escapeRegexpForReplace}: a string literal is escaped in JS at build time
     * (bound as a param); a value source is escaped at the SQL level with nested `replace`. An empty text known when the
     * query is built is the literal `''`.
     */
    protected escapeRegexpReplacement(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (this.isEmptyTextKnownWhenTheQueryIsBuilt(value)) {
            return "''"
        }
        return this.escapeRegexpReplacementText(value, context, typeClass, forceTypeCast)
    }
    protected escapeRegexpReplacementText(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        if (typeof value === 'string') {
            return this.appendValue(value.replaceAll('\\', '\\\\'), context, typeClass, forceTypeCast)
        }
        const backslash = this.literalBackslash()
        return 'replace(' + this.appendRegexpTextToEscape(value, context, typeClass, forceTypeCast) + ", '" + backslash + "', '" + backslash + backslash + "')"
    }
    /** A text of the query escaped in the SQL for regexp_replace, as it is written inside the replace that escapes it */
    protected appendRegexpTextToEscape(value: unknown, context: SqlBuildContext, typeClass: DataTypeClass, forceTypeCast: boolean): string {
        return this.appendValue(value, context, typeClass, forceTypeCast)
    }
    typedConstant(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string {
        // A const that must carry its type (see typedOperand)
        return this.constant(context, value, typeClass, true)
    }
    typedConstantForCondition(context: SqlBuildContext, value: unknown, typeClass: DataTypeClass): string {
        return this.constantForCondition(context, value, typeClass, true)
    }
    typedOperand(operand: SqlPart, _operation: keyof SqlOperation | undefined, _otherOperand?: unknown, _otherOperand2?: unknown): SqlPart {
        // The operand of an operation, written with its type when the database can't learn it from the other
        // operands (see PostgreSqlSqlBuilder); no other database needs it
        return operand
    }
    protected forceTypeCastInCallArguments(): boolean {
        // The argument types decide which overload of a function or procedure the database calls
        return false
    }
    buildCallProcedure(context: SqlBuildContext, procedureName: string, procedureParams: readonly AnyValueSource[]): string {
        const forceTypeCast = this.forceTypeCastInCallArguments()
        let result = 'call ' + this.escape(procedureName, false, true) + '('
        for (let i = 0, length = procedureParams.length; i < length; i++) {
            result += (i > 0 ? ', ' : '') + this.appendSql(nodeOf(procedureParams[i]!), context, forceTypeCast)
        }

        return result + ')'
    }
    /*
     * The function is selected as any other value of a select, so its result is converted by its type as a column is
     * (`appendColumnValue`): the uuid of a database that doesn't store it as text is read as text, as its parameters
     * are sent in the form it's stored
     */
    buildCallFunction(context: SqlBuildContext, functionCall: AnyValueSource): string {
        return 'select ' + this.appendResultColumnProjection(functionCall, this.appendColumnValue(functionCall, context, true), context)
    }
    appendFunctionCall(context: SqlBuildContext, functionName: string, functionParams: readonly SqlPart[]): string {
        const forceTypeCast = this.forceTypeCastInCallArguments()
        let result = this.escape(functionName, false, true) + '('
        for (let i = 0, length = functionParams.length; i < length; i++) {
            result += (i > 0 ? ', ' : '') + this.appendSql(functionParams[i]!, context, forceTypeCast)
        }

        return result + ')'
    }
    booleanAsValue(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string {
        return this.appendSql(value, context, forceTypeCast)
    }
    fragment(context: SqlBuildContext, sql: TemplateStringsArray, sqlParams: readonly SqlPart[]): string {
        return this.appendFragmentSql(context, sql, sqlParams, false)
    }
    aggregateFragment(context: SqlBuildContext, sql: TemplateStringsArray, sqlParams: readonly SqlPart[]): string {
        return this.fragment(context, sql, sqlParams)
    }
    rawFragment(context: SqlBuildContext, sql: TemplateStringsArray, sqlParams: readonly SqlPart[]): string {
        return this.appendFragmentSql(context, sql, sqlParams, true)
    }
    /** The text of a fragment with its values: as conditions in a fragment (but a `booleanAsValue`), as values in a raw fragment */
    private appendFragmentSql(context: SqlBuildContext, sql: TemplateStringsArray, sqlParams: readonly SqlPart[], raw: boolean): string {
        if (sqlParams.length <= 0) {
            return sql[0]!
        }
        // A fragment that is only one value (`${x}`) is that value, which its operation wraps as an operand
        const onlyValue = sqlParams.length === 1 && sql.length === 2 && sql[0] === '' && sql[1] === ''
        let result = ''
        for (let i = 0, length = sqlParams.length; i < length; i++) {
            const unwrapped = booleanWrittenAsValue(sqlParams[i]!)
            const value = unwrapped ?? sqlParams[i]!
            const asValue = raw || unwrapped !== undefined
            result += sql[i]
            const parenthesis = !onlyValue && this.fragmentValueNeedsParenthesis(value, asValue)
            const valueSql = asValue ? this.appendRawFragmentParam(value, context) : this.appendFragmentParam(value, context)
            result += parenthesis ? '(' + valueSql + ')' : valueSql
        }
        result += sql[sql.length - 1]
        return result
    }
    /** OPERATIONS.md, "The parentheses of a value of a fragment" */
    private fragmentValueNeedsParenthesis(value: SqlPart, asValue: boolean): boolean {
        if (asValue) {
            return this.valueNeedsParenthesis(value) && !this.writesAConditionAsACase(value)
        }
        return this.conditionNeedsParenthesis(value)
    }
    /** A value of a fragment (`fragment.sql`), written where the user's SQL puts it */
    protected appendFragmentParam(value: SqlPart, context: SqlBuildContext): string {
        return this.appendConditionSql(value, context, false)
    }
    /** A value or a query of a raw fragment (`rawFragment`), or a `booleanAsValue` of any fragment, written where the user's SQL puts it */
    protected appendRawFragmentParam(value: SqlPart, context: SqlBuildContext): string {
        return this.appendSql(value, context, false)
    }
    rawFragmentTableName(context: SqlBuildContext, tableOrView: AnyTableOrView): string {
        return this.appendTableOrViewNameForFrom(tableOrView, context)
    }
    rawFragmentTableAlias(context: SqlBuildContext, tableOrView: AnyTableOrView): string {
        const forceAliasFor = context.forceAliasFor
        const forceAliasAs = context.forceAliasAs
        const as = tableOrViewImplOf(tableOrView).as
        const prefix = this.supportTableAliasWithAs() ? 'as ' : ''

        if (forceAliasFor === tableOrView && forceAliasAs) {
            return prefix + this.escape(forceAliasAs, true)
        } else if (as) {
            return prefix + this.escape(as, true)
        }
        const alias = this.appendTableOrViewNoAliasForFrom(tableOrView, context)
        if (alias) {
            return prefix + alias
        }
        return ''
    }
    countAll(_context: SqlBuildContext): string {
        return 'count(*)'
    }
    count(context: SqlBuildContext, value: SqlPart): string {
        return 'count(' + this.appendSql(value, context, false) + ')'
    }
    countDistinct(context: SqlBuildContext, value: SqlPart): string {
        return 'count(distinct ' + this.appendSql(value, context, false) + ')'
    }
    max(context: SqlBuildContext, value: SqlPart): string {
        if (this.zonedKeptAsText() && value instanceof ValueSourceNode && isZonedDateTimeClass(classOf(value.valueSource))) {
            return this.zonedTextMinOrMax('max', context, value)
        }
        // A uuid doesn't order as its text: its text is compared as a text, as on the other databases
        if (this.isUuidTextOfTheUuidType(value)) {
            return 'max(' + this.appendUuidTextAsText(this.appendSql(value, context, false)) + ')'
        }
        return 'max(' + this.appendSql(value, context, false) + ')'
    }
    min(context: SqlBuildContext, value: SqlPart): string {
        if (this.zonedKeptAsText() && value instanceof ValueSourceNode && isZonedDateTimeClass(classOf(value.valueSource))) {
            return this.zonedTextMinOrMax('min', context, value)
        }
        // A uuid doesn't order as its text: its text is compared as a text, as on the other databases
        if (this.isUuidTextOfTheUuidType(value)) {
            return 'min(' + this.appendUuidTextAsText(this.appendSql(value, context, false)) + ')'
        }
        return 'min(' + this.appendSql(value, context, false) + ')'
    }
    /**
     * min or max of a zoned date and time kept as text, by its instant as Temporal's compare: of a text of fixed width of
     * its instant followed by its text, the text after it (of the same instant in two zones, either one)
     */
    protected zonedTextMinOrMax(_kind: 'min' | 'max', _context: SqlBuildContext, _value: SqlPart): string {
        return this.zonedDateTimeUnsupported()
    }
    sum(context: SqlBuildContext, value: SqlPart): string {
        return 'sum(' + this.appendSql(value, context, false) + ')'
    }
    sumDistinct(context: SqlBuildContext, value: SqlPart): string {
        return 'sum(distinct ' + this.appendSql(value, context, false) + ')'
    }
    average(context: SqlBuildContext, value: SqlPart): string {
        return 'avg(' + this.averageOperandSql(context, value) + ')'
    }
    averageDistinct(context: SqlBuildContext, value: SqlPart): string {
        return 'avg(distinct ' + this.averageOperandSql(context, value) + ')'
    }
    anyValue(context: SqlBuildContext, value: SqlPart): string {
        return 'any_value(' + this.appendSql(value, context, false) + ')'
    }
    private averageOperandSql(context: SqlBuildContext, value: SqlPart): string {
        // `average` gives a double, but an engine averaging an exact operand answers in an exact type and loses part of the
        // fraction: SQL Server truncates to the integer (`avg({1, 2, 4})` is `2`), MySQL and MariaDB cut the decimal at
        // div_precision_increment decimals (`1.6667`)
        if (this.numericFamilyOf(value) === 'exact') {
            return this.appendCastAsDouble(this.appendSql(value, context, false))
        }
        return this.appendSql(value, context, false)
    }
    stringConcat(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return 'group_concat(' + this.appendSql(value, context, false) + ')'
        } else if (separator === '') {
            return 'group_concat(' + this.appendSql(value, context, false) + ", '')"
        } else {
            return (
                'group_concat(' + this.appendSql(value, context, false) + ', ' + this.appendValue(separator, context, registeredDataType('string'), false) + ')'
            )
        }
    }
    stringConcatDistinct(context: SqlBuildContext, separator: string | undefined, value: SqlPart): string {
        if (separator === undefined || separator === null) {
            return 'group_concat(distinct ' + this.appendSql(value, context, false) + ')'
        } else if (separator === '') {
            return 'group_concat(distinct ' + this.appendSql(value, context, false) + ", '')"
        } else {
            return (
                'group_concat(distinct ' +
                this.appendSql(value, context, false) +
                ', ' +
                this.appendValue(separator, context, registeredDataType('string'), false) +
                ')'
            )
        }
    }
}
