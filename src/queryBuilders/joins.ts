import type { JoinData, SqlBuilderForWalks } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { LogicalOperand } from '../typeSystem/base.js'
import { andConditionNode } from '../typeSystem/logical.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { addWithsOf, type Search, type ReferencesToTheSelect } from '../nodes/queryPart.js'

// See README.md, "The joins (`joins.ts`)"
interface QueryWithJoins {
    joins?: Array<JoinData> | undefined
    derive(): this
}

export function addJoin<T extends QueryWithJoins>(query: T, joinType: JoinData['joinType'], tableOrView: AnyTableOrView, optional?: boolean): T {
    const result = query.derive()
    const join: JoinData = {
        joinType: joinType,
        tableOrView: tableOrView,
    }
    if (optional) {
        join.optional = true
    }
    const joins = query.joins
    result.joins = joins ? joins.concat(join) : [join]
    return result
}

export function addOnToLastJoin<T extends QueryWithJoins>(query: T, condition: LogicalOperand): T {
    const joins = query.joins
    const last = joins ? joins.length - 1 : -1
    const join = joins ? joins[last] : undefined
    if (!joins || !join) {
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
    }
    const result = query.derive()
    const joinWithOn: JoinData = {
        joinType: join.joinType,
        tableOrView: join.tableOrView,
        on: andConditionNode(join.on, condition),
    }
    if (join.optional) {
        joinWithOn.optional = true
    }
    const newJoins = joins.slice()
    newJoins[last] = joinWithOn
    result.joins = newJoins
    return result
}

export function joinsAreAllowed(joins: Array<JoinData> | undefined, sqlBuilder: SqlBuilderForWalks, referencesToTheSelect: ReferencesToTheSelect): boolean {
    if (!joins) {
        return true
    }
    for (let i = 0, length = joins.length; i < length; i++) {
        const join = joins[i]!
        if (!tableOrViewImplOf(join.tableOrView).isAllowed(sqlBuilder, referencesToTheSelect)) {
            return false
        }
        if (join.on && !join.on.isAllowed(sqlBuilder, referencesToTheSelect)) {
            return false
        }
    }
    return true
}

export function joinsContain(joins: Array<JoinData> | undefined, sqlBuilder: SqlBuilderForWalks, search: Search): boolean {
    if (!joins) {
        return false
    }
    for (let i = 0, length = joins.length; i < length; i++) {
        const join = joins[i]!
        if (join.on && join.on.contains(sqlBuilder, search)) {
            return true
        }
    }
    return false
}

export function addWithsOfJoins(joins: Array<JoinData> | undefined, sqlBuilder: SqlBuilderForWalks, withs: Array<AnyTableOrView>): void {
    if (!joins) {
        return
    }
    for (let i = 0, length = joins.length; i < length; i++) {
        const join = joins[i]!
        addWithsOf(join.tableOrView, sqlBuilder, withs)
        addWithsOf(join.on, sqlBuilder, withs)
    }
}
