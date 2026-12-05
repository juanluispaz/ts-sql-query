import type { SqlBuildContext } from '../internal/SqlBuildContext.js'
import { __isUuidValueSource } from '../typeSystem/valueSource.js'
import { __asNodeValueSource, isValueSource } from '../typeSystem/valueSourceFactory.js'
import { UuidTextType } from '../typeSystem/uuidText.js'
import type { AbstractSqlBuilder } from './AbstractSqlBuilder.js'
import type { SqlBuilder, ToSql } from './SqlBuilder.js'

/** The text of a uuid written as a text, as an operand of a comparison (see _uuidTextComparedAsText) */
export class UuidTextAsTextOperand implements ToSql {
    readonly valueSource: ToSql
    constructor(valueSource: ToSql) {
        this.valueSource = valueSource
    }
    __toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext): string {
        return (sqlBuilder as AbstractSqlBuilder)._appendUuidTextAsText((sqlBuilder as AbstractSqlBuilder)._appendSql(this.valueSource, context, false))
    }
    __toSqlForCondition(sqlBuilder: SqlBuilder, context: SqlBuildContext): string {
        return this.__toSql(sqlBuilder, context)
    }
}

// The text of a uuid as the databases accept it as a uuid and give it: other forms (braces, no hyphens) aren't its text
const uuidText = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The operand of an equality with the text of a uuid is a uuid too, and the database can compare it as a uuid: a null,
 * the text of a uuid written in the query, a uuid, the text of a uuid in the database, or a list of them
 */
export function __isUuidOperand(value: unknown): boolean {
    if (value === null || value === undefined) {
        return true
    }
    if (typeof value === 'string') {
        return uuidText.test(value)
    }
    if (Array.isArray(value)) {
        for (let i = 0, length = value.length; i < length; i++) {
            if (!__isUuidOperand(value[i])) {
                return false
            }
        }
        return true
    }
    if (isValueSource(value)) {
        return value instanceof UuidTextType || __isUuidValueSource(__asNodeValueSource(value))
    }
    return false
}

/** The operand is the text of a uuid in the database, or a list with one */
export function __hasUuidText(value: unknown): boolean {
    if (value instanceof UuidTextType) {
        return true
    }
    if (Array.isArray(value)) {
        for (let i = 0, length = value.length; i < length; i++) {
            if (value[i] instanceof UuidTextType) {
                return true
            }
        }
    }
    return false
}

/** The operand of a comparison with the text of a uuid in the database written as a text; each one of a list */
export function __uuidTextAsTextValue(value: unknown): unknown {
    if (value instanceof UuidTextType) {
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
