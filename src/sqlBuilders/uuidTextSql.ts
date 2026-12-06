import type { SqlBuildContext } from './SqlBuildContext.js'
import { __isUuidValueSource } from '../typeSystem/sqlFamilyQuestions.js'
import { __asNodeValueSource, nodeOf } from '../nodes/NodeStrategy.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import { __classOf } from '../nodes/adaptedTypeClass.js'
import { __isUuidTextClass } from '../typeSystem/familyQuestions.js'
import type { AbstractSqlBuilder } from './AbstractSqlBuilder.js'
import type { SelectData, SqlBuilder } from './SqlBuilder.js'
import { selectDataOf } from '../nodes/inlineSelect.js'
import { type ToSql, SqlPart } from '../nodes/queryPart.js'
import { ValueSourceNode } from '../nodes/NodeStrategy.js'

/** The text of a uuid written as a text, as an operand of a comparison (see _uuidTextComparedAsText) */
export class UuidTextAsTextOperand extends SqlPart {
    readonly valueSource: ToSql
    constructor(valueSource: ToSql) {
        super()
        this.valueSource = valueSource
    }
    toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext): string {
        return (sqlBuilder as AbstractSqlBuilder)._appendUuidTextAsText((sqlBuilder as AbstractSqlBuilder)._appendSql(this.valueSource, context, false))
    }
}

/** The value is the text of a uuid in the database (`asString()`, UuidTextType) */
export function __isUuidText(value: unknown): boolean {
    return value instanceof ValueSourceNode && __isUuidTextClass(__classOf(value.valueSource))
}

// The text of a uuid as the databases accept it as a uuid and give it: other forms (braces, no hyphens) aren't its text
const uuidText = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The operand of an equality with the text of a uuid is a uuid too, and the database can compare it as a uuid: a null,
 * the text of a uuid written in the query, a uuid, the text of a uuid in the database, a list of them, or a select of
 * one of them
 */
export function __isUuidOperand(value: unknown): boolean {
    if (value === null || value === undefined) {
        return true
    }
    if (typeof value === 'string') {
        return uuidText.test(value)
    }
    const selectData = selectDataOf(value)
    if (selectData) {
        return isSelectOfUuid(selectData)
    }
    if (Array.isArray(value)) {
        for (let i = 0, length = value.length; i < length; i++) {
            if (!__isUuidOperand(value[i])) {
                return false
            }
        }
        return true
    }
    if (value instanceof ValueSourceNode) {
        return __isUuidTextClass(__classOf(value.valueSource)) || __isUuidValueSource(value.valueSource)
    }
    return false
}

/** The column of a select of one column is a uuid in every arm of a compound select */
function isSelectOfUuid(select: SelectData): boolean {
    if (select.type === 'compound') {
        return isSelectOfUuid(select.firstQuery) && isSelectOfUuid(select.secondQuery)
    }
    const column = select.columns['result']
    return select.oneColumn && isValueSource(column) && __isUuidOperand(nodeOf(column))
}

/** The operand is the text of a uuid in the database, or a list with one */
export function __hasUuidText(value: unknown): boolean {
    if (__isUuidText(value)) {
        return true
    }
    if (Array.isArray(value)) {
        for (let i = 0, length = value.length; i < length; i++) {
            if (__isUuidText(value[i])) {
                return true
            }
        }
    }
    return false
}

/** The operand of a comparison with the text of a uuid in the database written as a text; each one of a list */
export function __uuidTextAsTextValue(value: unknown): unknown {
    if (__isUuidText(value)) {
        return new UuidTextAsTextOperand(value as unknown as ToSql)
    }
    if (Array.isArray(value) && __hasUuidText(value)) {
        const result: unknown[] = []
        for (let i = 0, length = value.length; i < length; i++) {
            result.push(__uuidTextAsTextValue(value[i]))
        }
        return result
    }
    return value
}

/** `__isUuidText` of a column of a projection or of an order by (a value source the user holds) */
export function __isUuidTextValueSource(value: unknown): boolean {
    return isValueSource(value) && __isUuidTextClass(__classOf(__asNodeValueSource(value)))
}
