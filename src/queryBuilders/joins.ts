import type { JoinData } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, IWithView } from '../tables/ITableOrView.js'
import type { ILogicalValueSource } from '../typeSystem/base.js'
import { asAlwaysIfValueSource } from '../typeSystem/logical.js'
import { __asNodeValueSource } from '../nodes/ValueSourceNode.js'
import { impl } from '../nodes/impl.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { type Discovery, addWithsOf } from '../nodes/queryPart.js'

// See README.md, "The joins (`joins.ts`)"
interface QueryWithJoins {
    joins?: Array<JoinData> | undefined
    derive(): this
}

export function __addJoin<T extends QueryWithJoins>(query: T, joinType: JoinData['joinType'], tableOrView: AnyTableOrView, optional?: boolean): T {
    const result = query.derive()
    const join: JoinData = {
        joinType: joinType,
        tableOrView: tableOrView
    }
    if (optional) {
        join.optional = true
    }
    const joins = query.joins
    result.joins = joins ? joins.concat(join) : [join]
    return result
}

export function __addOnToLastJoin<T extends QueryWithJoins>(query: T, condition: ILogicalValueSource<any, any>): T {
    const joins = query.joins
    const last = joins ? joins.length - 1 : -1
    const join = joins ? joins[last] : undefined
    if (!joins || !join) {
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
    }
    const on = asAlwaysIfValueSource(condition)
    const result = query.derive()
    const joinWithOn: JoinData = {
        joinType: join.joinType,
        tableOrView: join.tableOrView,
        on: join.on ? join.on.and(on) : on
    }
    if (join.optional) {
        joinWithOn.optional = true
    }
    const newJoins = joins.slice()
    newJoins[last] = joinWithOn
    result.joins = newJoins
    return result
}

export function __joinsAreAllowed(joins: Array<JoinData> | undefined, discovery: Discovery): boolean {
    if (!joins) {
        return true
    }
    for (let i = 0, length = joins.length; i < length; i++) {
        const join = joins[i]!
        if (!tableOrViewImplOf(join.tableOrView).isAllowed(discovery)) {
            return false
        }
        if (join.on && !__asNodeValueSource(join.on)[impl].isAllowed(discovery)) {
            return false
        }
    }
    return true
}

export function __joinsHaveAggregation(joins: Array<JoinData> | undefined, discovery: Discovery): boolean {
    if (!joins) {
        return false
    }
    for (let i = 0, length = joins.length; i < length; i++) {
        const join = joins[i]!
        if (join.on && __asNodeValueSource(join.on)[impl].hasAggregation(discovery)) {
            return true
        }
    }
    return false
}

export function __addWithsOfJoins(joins: Array<JoinData> | undefined, discovery: Discovery, withs: Array<IWithView<any>>): void {
    if (!joins) {
        return
    }
    for (let i = 0, length = joins.length; i < length; i++) {
        const join = joins[i]!
        addWithsOf(join.tableOrView, discovery, withs)
        addWithsOf(join.on, discovery, withs)
    }
}
