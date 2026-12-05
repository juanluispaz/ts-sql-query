import type { JoinData } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView, HasIsValue, IWithView } from '../utils/ITableOrView.js'
import type { ILogicalValueSource } from '../typeSystem/base.js'
import { asAlwaysIfValueSource } from '../typeSystem/logical.js'
import { __asNodeValueSource } from '../typeSystem/valueSourceFactory.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'
import { __addWiths } from '../utils/queryDataDiscovery.js'
import { TsSqlProcessingError } from '../TsSqlError.js'

/** A query with joins: its list of joins is replaced, never changed, because the queries derived from it share it */
interface QueryWithJoins {
    __joins?: Array<JoinData> | undefined
    __derive(): this
}

/** The copy of the query with a new join at the end of its list, its `on` still to be added */
export function __addJoin<T extends QueryWithJoins>(query: T, joinType: JoinData['__joinType'], tableOrView: AnyTableOrView): T {
    const result = query.__derive()
    const join: JoinData = {
        __joinType: joinType,
        __tableOrView: tableOrView
    }
    const joins = query.__joins
    result.__joins = joins ? joins.concat(join) : [join]
    return result
}

/** The copy of the query with the condition added to its last join */
export function __addOnToLastJoin<T extends QueryWithJoins>(query: T, condition: ILogicalValueSource<any, any>): T {
    const joins = query.__joins
    const last = joins ? joins.length - 1 : -1
    const join = joins ? joins[last] : undefined
    if (!joins || !join) {
        throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'illegal state' }, 'Illegal state')
    }
    const on = asAlwaysIfValueSource(condition)
    const result = query.__derive()
    const joinWithOn: JoinData = {
        __joinType: join.__joinType,
        __tableOrView: join.__tableOrView,
        __on: join.__on ? join.__on.and(on) : on
    }
    if (join.__optional) {
        joinWithOn.__optional = true
    }
    const newJoins = joins.slice()
    newJoins[last] = joinWithOn
    result.__joins = newJoins
    return result
}

export function __joinsAreAllowed(joins: Array<JoinData> | undefined, sqlBuilder: HasIsValue): boolean {
    if (!joins) {
        return true
    }
    for (let i = 0, length = joins.length; i < length; i++) {
        const join = joins[i]!
        if (!__asTableOrViewRoot(join.__tableOrView).__isAllowed(sqlBuilder)) {
            return false
        }
        if (join.__on && !__asNodeValueSource(join.__on).__isAllowed(sqlBuilder)) {
            return false
        }
    }
    return true
}

/** Only the conditions: a table or a view never carries an aggregate */
export function __joinsHaveAggregation(joins: Array<JoinData> | undefined, sqlBuilder: HasIsValue): boolean {
    if (!joins) {
        return false
    }
    for (let i = 0, length = joins.length; i < length; i++) {
        const join = joins[i]!
        if (join.__on && __asNodeValueSource(join.__on).__hasAggregation(sqlBuilder)) {
            return true
        }
    }
    return false
}

export function __addWithsOfJoins(joins: Array<JoinData> | undefined, sqlBuilder: HasIsValue, withs: Array<IWithView<any>>): void {
    if (!joins) {
        return
    }
    for (let i = 0, length = joins.length; i < length; i++) {
        const join = joins[i]!
        __addWiths(join.__tableOrView, sqlBuilder, withs)
        __addWiths(join.__on, sqlBuilder, withs)
    }
}
