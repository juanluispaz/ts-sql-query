// What a call of a fragment built with arguments infers, pinned through the public API: the source of the result is
// the union of the sources of the value sources given (the source of a constant when every argument is a value), its
// data type is the one of the body, and its optionality is the one of the body, except in a fragment built with
// `buildFragmentWithMaybeOptionalArgs`, where it combines the optionality of the arguments (the aggregate form with the
// one of the body too). Each call gives, in each argument, a value or a value source of each optionality, up to five
// arguments; the aggregate builders add the mark of an aggregate to the source. The second test lists what a call
// rejects.

import { describe, expect, test } from '../../lib/testRunner.js'
import { assertType, type Exact } from '../../lib/assertType.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import {
    IntegersType,
    MockQueryRunner,
    NoopQueryRunner,
    Table,
    type IntType,
    type BooleanType,
    type DoubleType,
    type IfValueSource,
    type LocalDateType,
    type SourceOf,
    type StringType,
    type ValueSource,
} from '#ts-sql-query'

declare const unitsBrand: unique symbol
type Units = number & { readonly [unitsBrand]: true }

abstract class UnitsType extends IntegersType<Units, 'Units'> {
    static override readonly type = 'Units'
}

class DBConnection extends PostgreSqlConnection<'DBConnection'> {
    args0 = this.buildFragmentWithArgs().as(() => this.fragmentWithType('int', 'required').sql`1`)
    args1 = this.buildFragmentWithArgs(this.arg('int', 'optional')).as((a1) => this.fragmentWithType('int', 'required').sql`${a1}`)
    args2 = this.buildFragmentWithArgs(this.arg('int', 'optional'), this.arg('int', 'optional')).as(
        (a1, a2) => this.fragmentWithType('int', 'required').sql`${a1} + ${a2}`,
    )
    args3 = this.buildFragmentWithArgs(this.arg('int', 'optional'), this.arg('int', 'optional'), this.arg('int', 'optional')).as(
        (a1, a2, a3) => this.fragmentWithType('int', 'required').sql`${a1} + ${a2} + ${a3}`,
    )
    args4 = this.buildFragmentWithArgs(this.arg('int', 'optional'), this.arg('int', 'optional'), this.arg('int', 'optional'), this.arg('int', 'optional')).as(
        (a1, a2, a3, a4) => this.fragmentWithType('int', 'required').sql`${a1} + ${a2} + ${a3} + ${a4}`,
    )
    args5 = this.buildFragmentWithArgs(
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
    ).as((a1, a2, a3, a4, a5) => this.fragmentWithType('int', 'required').sql`${a1} + ${a2} + ${a3} + ${a4} + ${a5}`)
    ifValue0 = this.buildFragmentWithArgsIfValue().as(() => this.fragmentWithType('boolean', 'required').sql`1`)
    ifValue1 = this.buildFragmentWithArgsIfValue(this.arg('int', 'optional')).as((a1) => this.fragmentWithType('boolean', 'required').sql`${a1}`)
    ifValue2 = this.buildFragmentWithArgsIfValue(this.arg('int', 'optional'), this.arg('int', 'optional')).as(
        (a1, a2) => this.fragmentWithType('boolean', 'required').sql`${a1} = ${a2}`,
    )
    ifValue3 = this.buildFragmentWithArgsIfValue(this.arg('int', 'optional'), this.arg('int', 'optional'), this.arg('int', 'optional')).as(
        (a1, a2, a3) => this.fragmentWithType('boolean', 'required').sql`${a1} = ${a2} = ${a3}`,
    )
    ifValue4 = this.buildFragmentWithArgsIfValue(
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
    ).as((a1, a2, a3, a4) => this.fragmentWithType('boolean', 'required').sql`${a1} = ${a2} = ${a3} = ${a4}`)
    ifValue5 = this.buildFragmentWithArgsIfValue(
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
    ).as((a1, a2, a3, a4, a5) => this.fragmentWithType('boolean', 'required').sql`${a1} = ${a2} = ${a3} = ${a4} = ${a5}`)
    maybe0 = this.buildFragmentWithMaybeOptionalArgs().as(() => this.fragmentWithType('int', 'optional').sql`1`)
    maybe1 = this.buildFragmentWithMaybeOptionalArgs(this.arg('int', 'optional')).as((a1) => this.fragmentWithType('int', 'optional').sql`${a1}`)
    maybe2 = this.buildFragmentWithMaybeOptionalArgs(this.arg('int', 'optional'), this.arg('int', 'optional')).as(
        (a1, a2) => this.fragmentWithType('int', 'optional').sql`${a1} + ${a2}`,
    )
    maybe3 = this.buildFragmentWithMaybeOptionalArgs(this.arg('int', 'optional'), this.arg('int', 'optional'), this.arg('int', 'optional')).as(
        (a1, a2, a3) => this.fragmentWithType('int', 'optional').sql`${a1} + ${a2} + ${a3}`,
    )
    maybe4 = this.buildFragmentWithMaybeOptionalArgs(
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
    ).as((a1, a2, a3, a4) => this.fragmentWithType('int', 'optional').sql`${a1} + ${a2} + ${a3} + ${a4}`)
    maybe5 = this.buildFragmentWithMaybeOptionalArgs(
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
        this.arg('int', 'optional'),
    ).as((a1, a2, a3, a4, a5) => this.fragmentWithType('int', 'optional').sql`${a1} + ${a2} + ${a3} + ${a4} + ${a5}`)
    argsAggregate0 = this.buildAggregateFragmentWithArgs().as(() => this.aggregateFragmentWithType('int', 'required').sql`1`)
    argsAggregate2 = this.buildAggregateFragmentWithArgs(this.arg('int', 'optional'), this.arg('int', 'optional')).as(
        (a1, a2) => this.aggregateFragmentWithType('int', 'required').sql`${a1} + ${a2}`,
    )
    ifValueAggregate0 = this.buildAggregateFragmentWithArgsIfValue().as(() => this.aggregateFragmentWithType('boolean', 'required').sql`1`)
    ifValueAggregate2 = this.buildAggregateFragmentWithArgsIfValue(this.arg('int', 'optional'), this.arg('int', 'optional')).as(
        (a1, a2) => this.aggregateFragmentWithType('boolean', 'required').sql`${a1} = ${a2}`,
    )
    maybeAggregate0 = this.buildAggregateFragmentWithMaybeOptionalArgs().as(() => this.aggregateFragmentWithType('int', 'optional').sql`1`)
    maybeAggregate2 = this.buildAggregateFragmentWithMaybeOptionalArgs(this.arg('int', 'optional'), this.arg('int', 'optional')).as(
        (a1, a2) => this.aggregateFragmentWithType('int', 'optional').sql`${a1} + ${a2}`,
    )
    argsAggregateRequired = this.buildAggregateFragmentWithArgs(this.arg('int', 'required')).as(
        (a1) => this.aggregateFragmentWithType('int', 'required').sql`count(${a1})`,
    )
    ifValueAggregateRequired = this.buildAggregateFragmentWithArgsIfValue(this.arg('int', 'required')).as(
        (a1) => this.aggregateFragmentWithType('boolean', 'required').sql`count(${a1}) > 0`,
    )
    maybeAggregateOfARequiredArgument = this.buildAggregateFragmentWithMaybeOptionalArgs(this.arg('int', 'required')).as(
        (a1) => this.aggregateFragmentWithType('int', 'optional').sql`max(${a1})`,
    )
    argsMixed = this.buildFragmentWithArgs(
        this.arg('int', 'required'),
        this.arg('int', 'optional'),
        this.valueArg('int', 'required'),
        this.valueArg('int', 'optional'),
        this.arg('int', 'required'),
    ).as((a1, a2, a3, a4, a5) => this.fragmentWithType('int', 'required').sql`${a1} + ${a2} + ${a3} + ${a4} + ${a5}`)
    ifValueMixed = this.buildFragmentWithArgsIfValue(
        this.arg('int', 'required'),
        this.arg('int', 'optional'),
        this.valueArg('int', 'required'),
        this.valueArg('int', 'optional'),
        this.arg('int', 'required'),
    ).as((a1, a2, a3, a4, a5) => this.fragmentWithType('boolean', 'required').sql`${a1} = ${a2} = ${a3} = ${a4} = ${a5}`)
    maybeMixed = this.buildFragmentWithMaybeOptionalArgs(
        this.arg('int', 'required'),
        this.arg('int', 'optional'),
        this.valueArg('int', 'required'),
        this.valueArg('int', 'optional'),
        this.arg('int', 'required'),
    ).as((a1, a2, a3, a4, a5) => this.fragmentWithType('int', 'optional').sql`${a1} + ${a2} + ${a3} + ${a4} + ${a5}`)
    argsRequiredOptional = this.buildFragmentWithArgs(this.arg('int', 'required')).as((a1) => this.fragmentWithType('int', 'optional').sql`${a1}`)
    ifValueRequiredOptional = this.buildFragmentWithArgsIfValue(this.arg('int', 'required')).as((a1) => this.fragmentWithType('boolean', 'optional').sql`${a1}`)
    argsText1 = this.buildFragmentWithArgs(this.arg('string', 'optional')).as((a1) => this.fragmentWithType('string', 'required').sql`${a1}`)
    ifValueText1 = this.buildFragmentWithArgsIfValue(this.arg('string', 'optional')).as((a1) => this.fragmentWithType('boolean', 'required').sql`${a1}`)
    maybeText1 = this.buildFragmentWithMaybeOptionalArgs(this.arg('string', 'optional')).as((a1) => this.fragmentWithType('string', 'optional').sql`${a1}`)
    argsUnits1 = this.buildFragmentWithArgs(this.arg(UnitsType, 'optional')).as((a1) => this.fragmentWithType(UnitsType, 'required').sql`${a1}`)
    ifValueUnits1 = this.buildFragmentWithArgsIfValue(this.arg(UnitsType, 'optional')).as((a1) => this.fragmentWithType('boolean', 'required').sql`${a1}`)
    maybeUnits1 = this.buildFragmentWithMaybeOptionalArgs(this.arg(UnitsType, 'optional')).as((a1) => this.fragmentWithType(UnitsType, 'optional').sql`${a1}`)
    bodyWithAConstant = this.buildFragmentWithArgs(this.arg('int', 'required')).as((a1) => a1.add(this.const(1, 'int')))
    bodyWithTrue = this.buildFragmentWithArgs(this.arg('boolean', 'required')).as((a1) => a1.or(this.true()))
    bodyOfTheCurrentDate = this.buildFragmentWithArgs().as(() => this.currentDate())
    ifValueBodyWithTheCurrentDate = this.buildFragmentWithArgsIfValue(this.arg('localDate', 'required')).as((a1) => a1.lessThan(this.currentDate()))
    aggregateBodyWithAConstant = this.buildAggregateFragmentWithArgs(this.arg('int', 'required')).as((a1) =>
        this.aggregateFragmentWithType('int', 'required').sql`max(${a1})`.add(this.const(1, 'int')),
    )
    bodyWithRandom = this.buildFragmentWithArgs(this.arg('double', 'required')).as((a1) => a1.add(this.random()))
    ifValueBodyWithRandom = this.buildFragmentWithArgsIfValue(this.arg('double', 'required')).as((a1) => a1.lessThan(this.random()))
    ifValueBodyWithRandomAlone = this.buildFragmentWithArgsIfValue().as(() => this.random().lessThan(0.5))
}

class T1 extends Table<DBConnection, 'T1'> {
    req = this.column('req', 'int')
    opt = this.optionalColumn('opt', 'int')
    name = this.column('name', 'string')
    units = this.column('units', UnitsType)
    optUnits = this.optionalColumn('opt_units', UnitsType)
    optName = this.optionalColumn('opt_name', 'string')
    constructor() {
        super('t1')
    }
}
class T2 extends Table<DBConnection, 'T2'> {
    req = this.column('req', 'int')
    opt = this.optionalColumn('opt', 'int')
    name = this.column('name', 'string')
    constructor() {
        super('t2')
    }
}
class T3 extends Table<DBConnection, 'T3'> {
    req = this.column('req', 'int')
    opt = this.optionalColumn('opt', 'int')
    name = this.column('name', 'string')
    constructor() {
        super('t3')
    }
}
class T4 extends Table<DBConnection, 'T4'> {
    req = this.column('req', 'int')
    opt = this.optionalColumn('opt', 'int')
    name = this.column('name', 'string')
    constructor() {
        super('t4')
    }
}
class T5 extends Table<DBConnection, 'T5'> {
    req = this.column('req', 'int')
    opt = this.optionalColumn('opt', 'int')
    name = this.column('name', 'string')
    constructor() {
        super('t5')
    }
}

const conn = new DBConnection(new NoopQueryRunner())
const t1 = new T1()
const lj1 = t1.forUseInLeftJoin()
const t2 = new T2()
const lj2 = t2.forUseInLeftJoin()
const t3 = new T3()
const lj3 = t3.forUseInLeftJoin()
const t4 = new T4()
const lj4 = t4.forUseInLeftJoin()
const t5 = new T5()
const lj5 = t5.forUseInLeftJoin()
const aNumber = 1 as number
const maybeNumber = undefined as number | undefined
const anything: any = 1
const flag = aNumber > 0
const someUnits = 3 as Units
const constant = conn.const(1, 'int')
type S0 = SourceOf<typeof constant>
type S1 = SourceOf<typeof t1.req>
type L1 = SourceOf<typeof lj1.req>
type S2 = SourceOf<typeof t2.req>
type L2 = SourceOf<typeof lj2.req>
type S3 = SourceOf<typeof t3.req>
type L3 = SourceOf<typeof lj3.req>
type S4 = SourceOf<typeof t4.req>
type L4 = SourceOf<typeof lj4.req>
type S5 = SourceOf<typeof t5.req>
type L5 = SourceOf<typeof lj5.req>
const aggregate = conn.argsAggregate0()
// The mark of an aggregate that the aggregate builders add to the source
type SA = Exclude<SourceOf<typeof aggregate>, S0>

describe('The calls of a fragment built with arguments', () => {
    test('a-call-infers-the-source-the-data-type-and-the-optionality-of-its-result', () => {
        // buildFragmentWithArgs
        const r1 = conn.args0()
        assertType<Exact<typeof r1, ValueSource<S0, IntType, 'required'>>>()
        const r2 = conn.args1(5)
        assertType<Exact<typeof r2, ValueSource<S0, IntType, 'required'>>>()
        const r3 = conn.args1(t1.opt)
        assertType<Exact<typeof r3, ValueSource<S1, IntType, 'required'>>>()
        const r4 = conn.args2(5, null)
        assertType<Exact<typeof r4, ValueSource<S0, IntType, 'required'>>>()
        const r5 = conn.args2(t1.opt, undefined)
        assertType<Exact<typeof r5, ValueSource<S1, IntType, 'required'>>>()
        const r6 = conn.args2(undefined, t2.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r6, ValueSource<S2, IntType, 'required'>>>()
        const r7 = conn.args2(t1.req.asRequiredInOptionalObject(), t2.req)
        assertType<Exact<typeof r7, ValueSource<S1 | S2, IntType, 'required'>>>()
        const r8 = conn.args3(5, null, undefined)
        assertType<Exact<typeof r8, ValueSource<S0, IntType, 'required'>>>()
        const r9 = conn.args3(t1.opt, undefined, aNumber)
        assertType<Exact<typeof r9, ValueSource<S1, IntType, 'required'>>>()
        const r10 = conn.args3(undefined, t2.req.asRequiredInOptionalObject(), maybeNumber)
        assertType<Exact<typeof r10, ValueSource<S2, IntType, 'required'>>>()
        const r11 = conn.args3(t1.req.asRequiredInOptionalObject(), t2.req, 5)
        assertType<Exact<typeof r11, ValueSource<S1 | S2, IntType, 'required'>>>()
        const r12 = conn.args3(maybeNumber, 5, lj3.req)
        assertType<Exact<typeof r12, ValueSource<L3, IntType, 'required'>>>()
        const r13 = conn.args3(t1.opt, null, t3.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r13, ValueSource<S1 | S3, IntType, 'required'>>>()
        const r14 = conn.args3(null, t2.req.asRequiredInOptionalObject(), t3.req)
        assertType<Exact<typeof r14, ValueSource<S2 | S3, IntType, 'required'>>>()
        const r15 = conn.args3(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt)
        assertType<Exact<typeof r15, ValueSource<S1 | S2 | S3, IntType, 'required'>>>()
        const r16 = conn.args4(5, null, undefined, aNumber)
        assertType<Exact<typeof r16, ValueSource<S0, IntType, 'required'>>>()
        const r17 = conn.args4(t1.opt, undefined, aNumber, maybeNumber)
        assertType<Exact<typeof r17, ValueSource<S1, IntType, 'required'>>>()
        const r18 = conn.args4(undefined, t2.req.asRequiredInOptionalObject(), maybeNumber, 5)
        assertType<Exact<typeof r18, ValueSource<S2, IntType, 'required'>>>()
        const r19 = conn.args4(t1.req.asRequiredInOptionalObject(), t2.req, 5, null)
        assertType<Exact<typeof r19, ValueSource<S1 | S2, IntType, 'required'>>>()
        const r20 = conn.args4(maybeNumber, 5, lj3.req, undefined)
        assertType<Exact<typeof r20, ValueSource<L3, IntType, 'required'>>>()
        const r21 = conn.args4(t1.opt, null, t3.req.asRequiredInOptionalObject(), aNumber)
        assertType<Exact<typeof r21, ValueSource<S1 | S3, IntType, 'required'>>>()
        const r22 = conn.args4(null, t2.req.asRequiredInOptionalObject(), t3.req, maybeNumber)
        assertType<Exact<typeof r22, ValueSource<S2 | S3, IntType, 'required'>>>()
        const r23 = conn.args4(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, 5)
        assertType<Exact<typeof r23, ValueSource<S1 | S2 | S3, IntType, 'required'>>>()
        const r24 = conn.args4(aNumber, maybeNumber, 5, t4.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r24, ValueSource<S4, IntType, 'required'>>>()
        const r25 = conn.args4(t1.opt, 5, null, t4.req)
        assertType<Exact<typeof r25, ValueSource<S1 | S4, IntType, 'required'>>>()
        const r26 = conn.args4(5, t2.req.asRequiredInOptionalObject(), undefined, t4.opt)
        assertType<Exact<typeof r26, ValueSource<S2 | S4, IntType, 'required'>>>()
        const r27 = conn.args4(t1.req.asRequiredInOptionalObject(), t2.req, aNumber, lj4.req)
        assertType<Exact<typeof r27, ValueSource<S1 | S2 | L4, IntType, 'required'>>>()
        const r28 = conn.args4(undefined, aNumber, lj3.req, t4.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r28, ValueSource<L3 | S4, IntType, 'required'>>>()
        const r29 = conn.args4(t1.opt, maybeNumber, t3.req.asRequiredInOptionalObject(), t4.req)
        assertType<Exact<typeof r29, ValueSource<S1 | S3 | S4, IntType, 'required'>>>()
        const r30 = conn.args4(maybeNumber, t2.req.asRequiredInOptionalObject(), t3.req, t4.opt)
        assertType<Exact<typeof r30, ValueSource<S2 | S3 | S4, IntType, 'required'>>>()
        const r31 = conn.args4(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, lj4.req)
        assertType<Exact<typeof r31, ValueSource<S1 | S2 | S3 | L4, IntType, 'required'>>>()
        const r32 = conn.args5(5, null, undefined, aNumber, maybeNumber)
        assertType<Exact<typeof r32, ValueSource<S0, IntType, 'required'>>>()
        const r33 = conn.args5(t1.opt, undefined, aNumber, maybeNumber, 5)
        assertType<Exact<typeof r33, ValueSource<S1, IntType, 'required'>>>()
        const r34 = conn.args5(undefined, t2.req.asRequiredInOptionalObject(), maybeNumber, 5, null)
        assertType<Exact<typeof r34, ValueSource<S2, IntType, 'required'>>>()
        const r35 = conn.args5(t1.req.asRequiredInOptionalObject(), t2.req, 5, null, undefined)
        assertType<Exact<typeof r35, ValueSource<S1 | S2, IntType, 'required'>>>()
        const r36 = conn.args5(maybeNumber, 5, lj3.req, undefined, aNumber)
        assertType<Exact<typeof r36, ValueSource<L3, IntType, 'required'>>>()
        const r37 = conn.args5(t1.opt, null, t3.req.asRequiredInOptionalObject(), aNumber, maybeNumber)
        assertType<Exact<typeof r37, ValueSource<S1 | S3, IntType, 'required'>>>()
        const r38 = conn.args5(null, t2.req.asRequiredInOptionalObject(), t3.req, maybeNumber, 5)
        assertType<Exact<typeof r38, ValueSource<S2 | S3, IntType, 'required'>>>()
        const r39 = conn.args5(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, 5, null)
        assertType<Exact<typeof r39, ValueSource<S1 | S2 | S3, IntType, 'required'>>>()
        const r40 = conn.args5(aNumber, maybeNumber, 5, t4.req.asRequiredInOptionalObject(), undefined)
        assertType<Exact<typeof r40, ValueSource<S4, IntType, 'required'>>>()
        const r41 = conn.args5(t1.opt, 5, null, t4.req, aNumber)
        assertType<Exact<typeof r41, ValueSource<S1 | S4, IntType, 'required'>>>()
        const r42 = conn.args5(5, t2.req.asRequiredInOptionalObject(), undefined, t4.opt, maybeNumber)
        assertType<Exact<typeof r42, ValueSource<S2 | S4, IntType, 'required'>>>()
        const r43 = conn.args5(t1.req.asRequiredInOptionalObject(), t2.req, aNumber, lj4.req, 5)
        assertType<Exact<typeof r43, ValueSource<S1 | S2 | L4, IntType, 'required'>>>()
        const r44 = conn.args5(undefined, aNumber, lj3.req, t4.req.asRequiredInOptionalObject(), null)
        assertType<Exact<typeof r44, ValueSource<L3 | S4, IntType, 'required'>>>()
        const r45 = conn.args5(t1.opt, maybeNumber, t3.req.asRequiredInOptionalObject(), t4.req, undefined)
        assertType<Exact<typeof r45, ValueSource<S1 | S3 | S4, IntType, 'required'>>>()
        const r46 = conn.args5(maybeNumber, t2.req.asRequiredInOptionalObject(), t3.req, t4.opt, aNumber)
        assertType<Exact<typeof r46, ValueSource<S2 | S3 | S4, IntType, 'required'>>>()
        const r47 = conn.args5(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, lj4.req, maybeNumber)
        assertType<Exact<typeof r47, ValueSource<S1 | S2 | S3 | L4, IntType, 'required'>>>()
        const r48 = conn.args5(null, undefined, aNumber, maybeNumber, t5.req)
        assertType<Exact<typeof r48, ValueSource<S5, IntType, 'required'>>>()
        const r49 = conn.args5(t1.opt, aNumber, maybeNumber, 5, t5.opt)
        assertType<Exact<typeof r49, ValueSource<S1 | S5, IntType, 'required'>>>()
        const r50 = conn.args5(aNumber, t2.req.asRequiredInOptionalObject(), 5, null, lj5.req)
        assertType<Exact<typeof r50, ValueSource<S2 | L5, IntType, 'required'>>>()
        const r51 = conn.args5(t1.req.asRequiredInOptionalObject(), t2.req, null, undefined, t5.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r51, ValueSource<S1 | S2 | S5, IntType, 'required'>>>()
        const r52 = conn.args5(5, null, lj3.req, aNumber, t5.req)
        assertType<Exact<typeof r52, ValueSource<L3 | S5, IntType, 'required'>>>()
        const r53 = conn.args5(t1.opt, undefined, t3.req.asRequiredInOptionalObject(), maybeNumber, t5.opt)
        assertType<Exact<typeof r53, ValueSource<S1 | S3 | S5, IntType, 'required'>>>()
        const r54 = conn.args5(undefined, t2.req.asRequiredInOptionalObject(), t3.req, 5, lj5.req)
        assertType<Exact<typeof r54, ValueSource<S2 | S3 | L5, IntType, 'required'>>>()
        const r55 = conn.args5(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, null, t5.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r55, ValueSource<S1 | S2 | S3 | S5, IntType, 'required'>>>()
        const r56 = conn.args5(maybeNumber, 5, null, t4.req.asRequiredInOptionalObject(), t5.req)
        assertType<Exact<typeof r56, ValueSource<S4 | S5, IntType, 'required'>>>()
        const r57 = conn.args5(t1.opt, null, undefined, t4.req, t5.opt)
        assertType<Exact<typeof r57, ValueSource<S1 | S4 | S5, IntType, 'required'>>>()
        const r58 = conn.args5(null, t2.req.asRequiredInOptionalObject(), aNumber, t4.opt, lj5.req)
        assertType<Exact<typeof r58, ValueSource<S2 | S4 | L5, IntType, 'required'>>>()
        const r59 = conn.args5(t1.req.asRequiredInOptionalObject(), t2.req, maybeNumber, lj4.req, t5.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r59, ValueSource<S1 | S2 | L4 | S5, IntType, 'required'>>>()
        const r60 = conn.args5(aNumber, maybeNumber, lj3.req, t4.req.asRequiredInOptionalObject(), t5.req)
        assertType<Exact<typeof r60, ValueSource<L3 | S4 | S5, IntType, 'required'>>>()
        const r61 = conn.args5(t1.opt, 5, t3.req.asRequiredInOptionalObject(), t4.req, t5.opt)
        assertType<Exact<typeof r61, ValueSource<S1 | S3 | S4 | S5, IntType, 'required'>>>()
        const r62 = conn.args5(5, t2.req.asRequiredInOptionalObject(), t3.req, t4.opt, lj5.req)
        assertType<Exact<typeof r62, ValueSource<S2 | S3 | S4 | L5, IntType, 'required'>>>()
        const r63 = conn.args5(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, lj4.req, t5.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r63, ValueSource<S1 | S2 | S3 | L4 | S5, IntType, 'required'>>>()
        // buildFragmentWithArgsIfValue
        const r64 = conn.ifValue0()
        assertType<Exact<typeof r64, IfValueSource<S0, 'required'>>>()
        const r65 = conn.ifValue1(5)
        assertType<Exact<typeof r65, IfValueSource<S0, 'required'>>>()
        const r66 = conn.ifValue1(t1.opt)
        assertType<Exact<typeof r66, IfValueSource<S1, 'required'>>>()
        const r67 = conn.ifValue2(5, null)
        assertType<Exact<typeof r67, IfValueSource<S0, 'required'>>>()
        const r68 = conn.ifValue2(t1.opt, undefined)
        assertType<Exact<typeof r68, IfValueSource<S1, 'required'>>>()
        const r69 = conn.ifValue2(undefined, t2.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r69, IfValueSource<S2, 'required'>>>()
        const r70 = conn.ifValue2(t1.req.asRequiredInOptionalObject(), t2.req)
        assertType<Exact<typeof r70, IfValueSource<S1 | S2, 'required'>>>()
        const r71 = conn.ifValue3(5, null, undefined)
        assertType<Exact<typeof r71, IfValueSource<S0, 'required'>>>()
        const r72 = conn.ifValue3(t1.opt, undefined, aNumber)
        assertType<Exact<typeof r72, IfValueSource<S1, 'required'>>>()
        const r73 = conn.ifValue3(undefined, t2.req.asRequiredInOptionalObject(), maybeNumber)
        assertType<Exact<typeof r73, IfValueSource<S2, 'required'>>>()
        const r74 = conn.ifValue3(t1.req.asRequiredInOptionalObject(), t2.req, 5)
        assertType<Exact<typeof r74, IfValueSource<S1 | S2, 'required'>>>()
        const r75 = conn.ifValue3(maybeNumber, 5, lj3.req)
        assertType<Exact<typeof r75, IfValueSource<L3, 'required'>>>()
        const r76 = conn.ifValue3(t1.opt, null, t3.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r76, IfValueSource<S1 | S3, 'required'>>>()
        const r77 = conn.ifValue3(null, t2.req.asRequiredInOptionalObject(), t3.req)
        assertType<Exact<typeof r77, IfValueSource<S2 | S3, 'required'>>>()
        const r78 = conn.ifValue3(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt)
        assertType<Exact<typeof r78, IfValueSource<S1 | S2 | S3, 'required'>>>()
        const r79 = conn.ifValue4(5, null, undefined, aNumber)
        assertType<Exact<typeof r79, IfValueSource<S0, 'required'>>>()
        const r80 = conn.ifValue4(t1.opt, undefined, aNumber, maybeNumber)
        assertType<Exact<typeof r80, IfValueSource<S1, 'required'>>>()
        const r81 = conn.ifValue4(undefined, t2.req.asRequiredInOptionalObject(), maybeNumber, 5)
        assertType<Exact<typeof r81, IfValueSource<S2, 'required'>>>()
        const r82 = conn.ifValue4(t1.req.asRequiredInOptionalObject(), t2.req, 5, null)
        assertType<Exact<typeof r82, IfValueSource<S1 | S2, 'required'>>>()
        const r83 = conn.ifValue4(maybeNumber, 5, lj3.req, undefined)
        assertType<Exact<typeof r83, IfValueSource<L3, 'required'>>>()
        const r84 = conn.ifValue4(t1.opt, null, t3.req.asRequiredInOptionalObject(), aNumber)
        assertType<Exact<typeof r84, IfValueSource<S1 | S3, 'required'>>>()
        const r85 = conn.ifValue4(null, t2.req.asRequiredInOptionalObject(), t3.req, maybeNumber)
        assertType<Exact<typeof r85, IfValueSource<S2 | S3, 'required'>>>()
        const r86 = conn.ifValue4(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, 5)
        assertType<Exact<typeof r86, IfValueSource<S1 | S2 | S3, 'required'>>>()
        const r87 = conn.ifValue4(aNumber, maybeNumber, 5, t4.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r87, IfValueSource<S4, 'required'>>>()
        const r88 = conn.ifValue4(t1.opt, 5, null, t4.req)
        assertType<Exact<typeof r88, IfValueSource<S1 | S4, 'required'>>>()
        const r89 = conn.ifValue4(5, t2.req.asRequiredInOptionalObject(), undefined, t4.opt)
        assertType<Exact<typeof r89, IfValueSource<S2 | S4, 'required'>>>()
        const r90 = conn.ifValue4(t1.req.asRequiredInOptionalObject(), t2.req, aNumber, lj4.req)
        assertType<Exact<typeof r90, IfValueSource<S1 | S2 | L4, 'required'>>>()
        const r91 = conn.ifValue4(undefined, aNumber, lj3.req, t4.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r91, IfValueSource<L3 | S4, 'required'>>>()
        const r92 = conn.ifValue4(t1.opt, maybeNumber, t3.req.asRequiredInOptionalObject(), t4.req)
        assertType<Exact<typeof r92, IfValueSource<S1 | S3 | S4, 'required'>>>()
        const r93 = conn.ifValue4(maybeNumber, t2.req.asRequiredInOptionalObject(), t3.req, t4.opt)
        assertType<Exact<typeof r93, IfValueSource<S2 | S3 | S4, 'required'>>>()
        const r94 = conn.ifValue4(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, lj4.req)
        assertType<Exact<typeof r94, IfValueSource<S1 | S2 | S3 | L4, 'required'>>>()
        const r95 = conn.ifValue5(5, null, undefined, aNumber, maybeNumber)
        assertType<Exact<typeof r95, IfValueSource<S0, 'required'>>>()
        const r96 = conn.ifValue5(t1.opt, undefined, aNumber, maybeNumber, 5)
        assertType<Exact<typeof r96, IfValueSource<S1, 'required'>>>()
        const r97 = conn.ifValue5(undefined, t2.req.asRequiredInOptionalObject(), maybeNumber, 5, null)
        assertType<Exact<typeof r97, IfValueSource<S2, 'required'>>>()
        const r98 = conn.ifValue5(t1.req.asRequiredInOptionalObject(), t2.req, 5, null, undefined)
        assertType<Exact<typeof r98, IfValueSource<S1 | S2, 'required'>>>()
        const r99 = conn.ifValue5(maybeNumber, 5, lj3.req, undefined, aNumber)
        assertType<Exact<typeof r99, IfValueSource<L3, 'required'>>>()
        const r100 = conn.ifValue5(t1.opt, null, t3.req.asRequiredInOptionalObject(), aNumber, maybeNumber)
        assertType<Exact<typeof r100, IfValueSource<S1 | S3, 'required'>>>()
        const r101 = conn.ifValue5(null, t2.req.asRequiredInOptionalObject(), t3.req, maybeNumber, 5)
        assertType<Exact<typeof r101, IfValueSource<S2 | S3, 'required'>>>()
        const r102 = conn.ifValue5(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, 5, null)
        assertType<Exact<typeof r102, IfValueSource<S1 | S2 | S3, 'required'>>>()
        const r103 = conn.ifValue5(aNumber, maybeNumber, 5, t4.req.asRequiredInOptionalObject(), undefined)
        assertType<Exact<typeof r103, IfValueSource<S4, 'required'>>>()
        const r104 = conn.ifValue5(t1.opt, 5, null, t4.req, aNumber)
        assertType<Exact<typeof r104, IfValueSource<S1 | S4, 'required'>>>()
        const r105 = conn.ifValue5(5, t2.req.asRequiredInOptionalObject(), undefined, t4.opt, maybeNumber)
        assertType<Exact<typeof r105, IfValueSource<S2 | S4, 'required'>>>()
        const r106 = conn.ifValue5(t1.req.asRequiredInOptionalObject(), t2.req, aNumber, lj4.req, 5)
        assertType<Exact<typeof r106, IfValueSource<S1 | S2 | L4, 'required'>>>()
        const r107 = conn.ifValue5(undefined, aNumber, lj3.req, t4.req.asRequiredInOptionalObject(), null)
        assertType<Exact<typeof r107, IfValueSource<L3 | S4, 'required'>>>()
        const r108 = conn.ifValue5(t1.opt, maybeNumber, t3.req.asRequiredInOptionalObject(), t4.req, undefined)
        assertType<Exact<typeof r108, IfValueSource<S1 | S3 | S4, 'required'>>>()
        const r109 = conn.ifValue5(maybeNumber, t2.req.asRequiredInOptionalObject(), t3.req, t4.opt, aNumber)
        assertType<Exact<typeof r109, IfValueSource<S2 | S3 | S4, 'required'>>>()
        const r110 = conn.ifValue5(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, lj4.req, maybeNumber)
        assertType<Exact<typeof r110, IfValueSource<S1 | S2 | S3 | L4, 'required'>>>()
        const r111 = conn.ifValue5(null, undefined, aNumber, maybeNumber, t5.req)
        assertType<Exact<typeof r111, IfValueSource<S5, 'required'>>>()
        const r112 = conn.ifValue5(t1.opt, aNumber, maybeNumber, 5, t5.opt)
        assertType<Exact<typeof r112, IfValueSource<S1 | S5, 'required'>>>()
        const r113 = conn.ifValue5(aNumber, t2.req.asRequiredInOptionalObject(), 5, null, lj5.req)
        assertType<Exact<typeof r113, IfValueSource<S2 | L5, 'required'>>>()
        const r114 = conn.ifValue5(t1.req.asRequiredInOptionalObject(), t2.req, null, undefined, t5.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r114, IfValueSource<S1 | S2 | S5, 'required'>>>()
        const r115 = conn.ifValue5(5, null, lj3.req, aNumber, t5.req)
        assertType<Exact<typeof r115, IfValueSource<L3 | S5, 'required'>>>()
        const r116 = conn.ifValue5(t1.opt, undefined, t3.req.asRequiredInOptionalObject(), maybeNumber, t5.opt)
        assertType<Exact<typeof r116, IfValueSource<S1 | S3 | S5, 'required'>>>()
        const r117 = conn.ifValue5(undefined, t2.req.asRequiredInOptionalObject(), t3.req, 5, lj5.req)
        assertType<Exact<typeof r117, IfValueSource<S2 | S3 | L5, 'required'>>>()
        const r118 = conn.ifValue5(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, null, t5.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r118, IfValueSource<S1 | S2 | S3 | S5, 'required'>>>()
        const r119 = conn.ifValue5(maybeNumber, 5, null, t4.req.asRequiredInOptionalObject(), t5.req)
        assertType<Exact<typeof r119, IfValueSource<S4 | S5, 'required'>>>()
        const r120 = conn.ifValue5(t1.opt, null, undefined, t4.req, t5.opt)
        assertType<Exact<typeof r120, IfValueSource<S1 | S4 | S5, 'required'>>>()
        const r121 = conn.ifValue5(null, t2.req.asRequiredInOptionalObject(), aNumber, t4.opt, lj5.req)
        assertType<Exact<typeof r121, IfValueSource<S2 | S4 | L5, 'required'>>>()
        const r122 = conn.ifValue5(t1.req.asRequiredInOptionalObject(), t2.req, maybeNumber, lj4.req, t5.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r122, IfValueSource<S1 | S2 | L4 | S5, 'required'>>>()
        const r123 = conn.ifValue5(aNumber, maybeNumber, lj3.req, t4.req.asRequiredInOptionalObject(), t5.req)
        assertType<Exact<typeof r123, IfValueSource<L3 | S4 | S5, 'required'>>>()
        const r124 = conn.ifValue5(t1.opt, 5, t3.req.asRequiredInOptionalObject(), t4.req, t5.opt)
        assertType<Exact<typeof r124, IfValueSource<S1 | S3 | S4 | S5, 'required'>>>()
        const r125 = conn.ifValue5(5, t2.req.asRequiredInOptionalObject(), t3.req, t4.opt, lj5.req)
        assertType<Exact<typeof r125, IfValueSource<S2 | S3 | S4 | L5, 'required'>>>()
        const r126 = conn.ifValue5(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, lj4.req, t5.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r126, IfValueSource<S1 | S2 | S3 | L4 | S5, 'required'>>>()
        // buildFragmentWithMaybeOptionalArgs
        const r127 = conn.maybe0()
        assertType<Exact<typeof r127, ValueSource<S0, IntType, 'optional'>>>()
        const r128 = conn.maybe1(5)
        assertType<Exact<typeof r128, ValueSource<S0, IntType, 'required'>>>()
        const r129 = conn.maybe1(null)
        assertType<Exact<typeof r129, ValueSource<S0, IntType, 'optional'>>>()
        const r130 = conn.maybe1(undefined)
        assertType<Exact<typeof r130, ValueSource<S0, IntType, 'optional'>>>()
        const r131 = conn.maybe1(aNumber)
        assertType<Exact<typeof r131, ValueSource<S0, IntType, 'required'>>>()
        const r132 = conn.maybe1(maybeNumber)
        assertType<Exact<typeof r132, ValueSource<S0, IntType, 'optional'>>>()
        const r133 = conn.maybe1(t1.req)
        assertType<Exact<typeof r133, ValueSource<S1, IntType, 'required'>>>()
        const r134 = conn.maybe1(t1.opt)
        assertType<Exact<typeof r134, ValueSource<S1, IntType, 'optional'>>>()
        const r135 = conn.maybe1(lj1.req)
        assertType<Exact<typeof r135, ValueSource<L1, IntType, 'originallyRequired'>>>()
        const r136 = conn.maybe1(t1.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r136, ValueSource<S1, IntType, 'requiredInOptionalObject'>>>()
        const r137 = conn.maybe2(5, 5)
        assertType<Exact<typeof r137, ValueSource<S0, IntType, 'required'>>>()
        const r138 = conn.maybe2(5, null)
        assertType<Exact<typeof r138, ValueSource<S0, IntType, 'optional'>>>()
        const r139 = conn.maybe2(5, undefined)
        assertType<Exact<typeof r139, ValueSource<S0, IntType, 'optional'>>>()
        const r140 = conn.maybe2(5, aNumber)
        assertType<Exact<typeof r140, ValueSource<S0, IntType, 'required'>>>()
        const r141 = conn.maybe2(5, maybeNumber)
        assertType<Exact<typeof r141, ValueSource<S0, IntType, 'optional'>>>()
        const r142 = conn.maybe2(5, t2.req)
        assertType<Exact<typeof r142, ValueSource<S2, IntType, 'required'>>>()
        const r143 = conn.maybe2(5, t2.opt)
        assertType<Exact<typeof r143, ValueSource<S2, IntType, 'optional'>>>()
        const r144 = conn.maybe2(5, lj2.req)
        assertType<Exact<typeof r144, ValueSource<L2, IntType, 'originallyRequired'>>>()
        const r145 = conn.maybe2(5, t2.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r145, ValueSource<S2, IntType, 'requiredInOptionalObject'>>>()
        const r146 = conn.maybe2(null, 5)
        assertType<Exact<typeof r146, ValueSource<S0, IntType, 'optional'>>>()
        const r147 = conn.maybe2(null, null)
        assertType<Exact<typeof r147, ValueSource<S0, IntType, 'optional'>>>()
        const r148 = conn.maybe2(null, undefined)
        assertType<Exact<typeof r148, ValueSource<S0, IntType, 'optional'>>>()
        const r149 = conn.maybe2(null, aNumber)
        assertType<Exact<typeof r149, ValueSource<S0, IntType, 'optional'>>>()
        const r150 = conn.maybe2(null, maybeNumber)
        assertType<Exact<typeof r150, ValueSource<S0, IntType, 'optional'>>>()
        const r151 = conn.maybe2(null, t2.req)
        assertType<Exact<typeof r151, ValueSource<S2, IntType, 'optional'>>>()
        const r152 = conn.maybe2(null, t2.opt)
        assertType<Exact<typeof r152, ValueSource<S2, IntType, 'optional'>>>()
        const r153 = conn.maybe2(null, lj2.req)
        assertType<Exact<typeof r153, ValueSource<L2, IntType, 'optional'>>>()
        const r154 = conn.maybe2(null, t2.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r154, ValueSource<S2, IntType, 'optional'>>>()
        const r155 = conn.maybe2(undefined, 5)
        assertType<Exact<typeof r155, ValueSource<S0, IntType, 'optional'>>>()
        const r156 = conn.maybe2(undefined, null)
        assertType<Exact<typeof r156, ValueSource<S0, IntType, 'optional'>>>()
        const r157 = conn.maybe2(undefined, undefined)
        assertType<Exact<typeof r157, ValueSource<S0, IntType, 'optional'>>>()
        const r158 = conn.maybe2(undefined, aNumber)
        assertType<Exact<typeof r158, ValueSource<S0, IntType, 'optional'>>>()
        const r159 = conn.maybe2(undefined, maybeNumber)
        assertType<Exact<typeof r159, ValueSource<S0, IntType, 'optional'>>>()
        const r160 = conn.maybe2(undefined, t2.req)
        assertType<Exact<typeof r160, ValueSource<S2, IntType, 'optional'>>>()
        const r161 = conn.maybe2(undefined, t2.opt)
        assertType<Exact<typeof r161, ValueSource<S2, IntType, 'optional'>>>()
        const r162 = conn.maybe2(undefined, lj2.req)
        assertType<Exact<typeof r162, ValueSource<L2, IntType, 'optional'>>>()
        const r163 = conn.maybe2(undefined, t2.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r163, ValueSource<S2, IntType, 'optional'>>>()
        const r164 = conn.maybe2(aNumber, 5)
        assertType<Exact<typeof r164, ValueSource<S0, IntType, 'required'>>>()
        const r165 = conn.maybe2(aNumber, null)
        assertType<Exact<typeof r165, ValueSource<S0, IntType, 'optional'>>>()
        const r166 = conn.maybe2(aNumber, undefined)
        assertType<Exact<typeof r166, ValueSource<S0, IntType, 'optional'>>>()
        const r167 = conn.maybe2(aNumber, aNumber)
        assertType<Exact<typeof r167, ValueSource<S0, IntType, 'required'>>>()
        const r168 = conn.maybe2(aNumber, maybeNumber)
        assertType<Exact<typeof r168, ValueSource<S0, IntType, 'optional'>>>()
        const r169 = conn.maybe2(aNumber, t2.req)
        assertType<Exact<typeof r169, ValueSource<S2, IntType, 'required'>>>()
        const r170 = conn.maybe2(aNumber, t2.opt)
        assertType<Exact<typeof r170, ValueSource<S2, IntType, 'optional'>>>()
        const r171 = conn.maybe2(aNumber, lj2.req)
        assertType<Exact<typeof r171, ValueSource<L2, IntType, 'originallyRequired'>>>()
        const r172 = conn.maybe2(aNumber, t2.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r172, ValueSource<S2, IntType, 'requiredInOptionalObject'>>>()
        const r173 = conn.maybe2(maybeNumber, 5)
        assertType<Exact<typeof r173, ValueSource<S0, IntType, 'optional'>>>()
        const r174 = conn.maybe2(maybeNumber, null)
        assertType<Exact<typeof r174, ValueSource<S0, IntType, 'optional'>>>()
        const r175 = conn.maybe2(maybeNumber, undefined)
        assertType<Exact<typeof r175, ValueSource<S0, IntType, 'optional'>>>()
        const r176 = conn.maybe2(maybeNumber, aNumber)
        assertType<Exact<typeof r176, ValueSource<S0, IntType, 'optional'>>>()
        const r177 = conn.maybe2(maybeNumber, maybeNumber)
        assertType<Exact<typeof r177, ValueSource<S0, IntType, 'optional'>>>()
        const r178 = conn.maybe2(maybeNumber, t2.req)
        assertType<Exact<typeof r178, ValueSource<S2, IntType, 'optional'>>>()
        const r179 = conn.maybe2(maybeNumber, t2.opt)
        assertType<Exact<typeof r179, ValueSource<S2, IntType, 'optional'>>>()
        const r180 = conn.maybe2(maybeNumber, lj2.req)
        assertType<Exact<typeof r180, ValueSource<L2, IntType, 'optional'>>>()
        const r181 = conn.maybe2(maybeNumber, t2.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r181, ValueSource<S2, IntType, 'optional'>>>()
        const r182 = conn.maybe2(t1.req, 5)
        assertType<Exact<typeof r182, ValueSource<S1, IntType, 'required'>>>()
        const r183 = conn.maybe2(t1.req, null)
        assertType<Exact<typeof r183, ValueSource<S1, IntType, 'optional'>>>()
        const r184 = conn.maybe2(t1.req, undefined)
        assertType<Exact<typeof r184, ValueSource<S1, IntType, 'optional'>>>()
        const r185 = conn.maybe2(t1.req, aNumber)
        assertType<Exact<typeof r185, ValueSource<S1, IntType, 'required'>>>()
        const r186 = conn.maybe2(t1.req, maybeNumber)
        assertType<Exact<typeof r186, ValueSource<S1, IntType, 'optional'>>>()
        const r187 = conn.maybe2(t1.req, t2.req)
        assertType<Exact<typeof r187, ValueSource<S1 | S2, IntType, 'required'>>>()
        const r188 = conn.maybe2(t1.req, t2.opt)
        assertType<Exact<typeof r188, ValueSource<S1 | S2, IntType, 'optional'>>>()
        const r189 = conn.maybe2(t1.req, lj2.req)
        assertType<Exact<typeof r189, ValueSource<S1 | L2, IntType, 'originallyRequired'>>>()
        const r190 = conn.maybe2(t1.req, t2.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r190, ValueSource<S1 | S2, IntType, 'requiredInOptionalObject'>>>()
        const r191 = conn.maybe2(t1.opt, 5)
        assertType<Exact<typeof r191, ValueSource<S1, IntType, 'optional'>>>()
        const r192 = conn.maybe2(t1.opt, null)
        assertType<Exact<typeof r192, ValueSource<S1, IntType, 'optional'>>>()
        const r193 = conn.maybe2(t1.opt, undefined)
        assertType<Exact<typeof r193, ValueSource<S1, IntType, 'optional'>>>()
        const r194 = conn.maybe2(t1.opt, aNumber)
        assertType<Exact<typeof r194, ValueSource<S1, IntType, 'optional'>>>()
        const r195 = conn.maybe2(t1.opt, maybeNumber)
        assertType<Exact<typeof r195, ValueSource<S1, IntType, 'optional'>>>()
        const r196 = conn.maybe2(t1.opt, t2.req)
        assertType<Exact<typeof r196, ValueSource<S1 | S2, IntType, 'optional'>>>()
        const r197 = conn.maybe2(t1.opt, t2.opt)
        assertType<Exact<typeof r197, ValueSource<S1 | S2, IntType, 'optional'>>>()
        const r198 = conn.maybe2(t1.opt, lj2.req)
        assertType<Exact<typeof r198, ValueSource<S1 | L2, IntType, 'optional'>>>()
        const r199 = conn.maybe2(t1.opt, t2.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r199, ValueSource<S1 | S2, IntType, 'optional'>>>()
        const r200 = conn.maybe2(lj1.req, 5)
        assertType<Exact<typeof r200, ValueSource<L1, IntType, 'originallyRequired'>>>()
        const r201 = conn.maybe2(lj1.req, null)
        assertType<Exact<typeof r201, ValueSource<L1, IntType, 'optional'>>>()
        const r202 = conn.maybe2(lj1.req, undefined)
        assertType<Exact<typeof r202, ValueSource<L1, IntType, 'optional'>>>()
        const r203 = conn.maybe2(lj1.req, aNumber)
        assertType<Exact<typeof r203, ValueSource<L1, IntType, 'originallyRequired'>>>()
        const r204 = conn.maybe2(lj1.req, maybeNumber)
        assertType<Exact<typeof r204, ValueSource<L1, IntType, 'optional'>>>()
        const r205 = conn.maybe2(lj1.req, t2.req)
        assertType<Exact<typeof r205, ValueSource<L1 | S2, IntType, 'originallyRequired'>>>()
        const r206 = conn.maybe2(lj1.req, t2.opt)
        assertType<Exact<typeof r206, ValueSource<L1 | S2, IntType, 'optional'>>>()
        const r207 = conn.maybe2(lj1.req, lj2.req)
        assertType<Exact<typeof r207, ValueSource<L1 | L2, IntType, 'originallyRequired'>>>()
        const r208 = conn.maybe2(lj1.req, t2.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r208, ValueSource<L1 | S2, IntType, 'originallyRequired'>>>()
        const r209 = conn.maybe2(t1.req.asRequiredInOptionalObject(), 5)
        assertType<Exact<typeof r209, ValueSource<S1, IntType, 'requiredInOptionalObject'>>>()
        const r210 = conn.maybe2(t1.req.asRequiredInOptionalObject(), null)
        assertType<Exact<typeof r210, ValueSource<S1, IntType, 'optional'>>>()
        const r211 = conn.maybe2(t1.req.asRequiredInOptionalObject(), undefined)
        assertType<Exact<typeof r211, ValueSource<S1, IntType, 'optional'>>>()
        const r212 = conn.maybe2(t1.req.asRequiredInOptionalObject(), aNumber)
        assertType<Exact<typeof r212, ValueSource<S1, IntType, 'requiredInOptionalObject'>>>()
        const r213 = conn.maybe2(t1.req.asRequiredInOptionalObject(), maybeNumber)
        assertType<Exact<typeof r213, ValueSource<S1, IntType, 'optional'>>>()
        const r214 = conn.maybe2(t1.req.asRequiredInOptionalObject(), t2.req)
        assertType<Exact<typeof r214, ValueSource<S1 | S2, IntType, 'requiredInOptionalObject'>>>()
        const r215 = conn.maybe2(t1.req.asRequiredInOptionalObject(), t2.opt)
        assertType<Exact<typeof r215, ValueSource<S1 | S2, IntType, 'optional'>>>()
        const r216 = conn.maybe2(t1.req.asRequiredInOptionalObject(), lj2.req)
        assertType<Exact<typeof r216, ValueSource<S1 | L2, IntType, 'originallyRequired'>>>()
        const r217 = conn.maybe2(t1.req.asRequiredInOptionalObject(), t2.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r217, ValueSource<S1 | S2, IntType, 'requiredInOptionalObject'>>>()
        const r218 = conn.maybe3(5, null, undefined)
        assertType<Exact<typeof r218, ValueSource<S0, IntType, 'optional'>>>()
        const r219 = conn.maybe3(t1.opt, undefined, aNumber)
        assertType<Exact<typeof r219, ValueSource<S1, IntType, 'optional'>>>()
        const r220 = conn.maybe3(undefined, t2.req.asRequiredInOptionalObject(), maybeNumber)
        assertType<Exact<typeof r220, ValueSource<S2, IntType, 'optional'>>>()
        const r221 = conn.maybe3(t1.req.asRequiredInOptionalObject(), t2.req, 5)
        assertType<Exact<typeof r221, ValueSource<S1 | S2, IntType, 'requiredInOptionalObject'>>>()
        const r222 = conn.maybe3(maybeNumber, 5, lj3.req)
        assertType<Exact<typeof r222, ValueSource<L3, IntType, 'optional'>>>()
        const r223 = conn.maybe3(t1.opt, null, t3.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r223, ValueSource<S1 | S3, IntType, 'optional'>>>()
        const r224 = conn.maybe3(null, t2.req.asRequiredInOptionalObject(), t3.req)
        assertType<Exact<typeof r224, ValueSource<S2 | S3, IntType, 'optional'>>>()
        const r225 = conn.maybe3(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt)
        assertType<Exact<typeof r225, ValueSource<S1 | S2 | S3, IntType, 'optional'>>>()
        const r226 = conn.maybe4(5, null, undefined, aNumber)
        assertType<Exact<typeof r226, ValueSource<S0, IntType, 'optional'>>>()
        const r227 = conn.maybe4(t1.opt, undefined, aNumber, maybeNumber)
        assertType<Exact<typeof r227, ValueSource<S1, IntType, 'optional'>>>()
        const r228 = conn.maybe4(undefined, t2.req.asRequiredInOptionalObject(), maybeNumber, 5)
        assertType<Exact<typeof r228, ValueSource<S2, IntType, 'optional'>>>()
        const r229 = conn.maybe4(t1.req.asRequiredInOptionalObject(), t2.req, 5, null)
        assertType<Exact<typeof r229, ValueSource<S1 | S2, IntType, 'optional'>>>()
        const r230 = conn.maybe4(maybeNumber, 5, lj3.req, undefined)
        assertType<Exact<typeof r230, ValueSource<L3, IntType, 'optional'>>>()
        const r231 = conn.maybe4(t1.opt, null, t3.req.asRequiredInOptionalObject(), aNumber)
        assertType<Exact<typeof r231, ValueSource<S1 | S3, IntType, 'optional'>>>()
        const r232 = conn.maybe4(null, t2.req.asRequiredInOptionalObject(), t3.req, maybeNumber)
        assertType<Exact<typeof r232, ValueSource<S2 | S3, IntType, 'optional'>>>()
        const r233 = conn.maybe4(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, 5)
        assertType<Exact<typeof r233, ValueSource<S1 | S2 | S3, IntType, 'optional'>>>()
        const r234 = conn.maybe4(aNumber, maybeNumber, 5, t4.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r234, ValueSource<S4, IntType, 'optional'>>>()
        const r235 = conn.maybe4(t1.opt, 5, null, t4.req)
        assertType<Exact<typeof r235, ValueSource<S1 | S4, IntType, 'optional'>>>()
        const r236 = conn.maybe4(5, t2.req.asRequiredInOptionalObject(), undefined, t4.opt)
        assertType<Exact<typeof r236, ValueSource<S2 | S4, IntType, 'optional'>>>()
        const r237 = conn.maybe4(t1.req.asRequiredInOptionalObject(), t2.req, aNumber, lj4.req)
        assertType<Exact<typeof r237, ValueSource<S1 | S2 | L4, IntType, 'originallyRequired'>>>()
        const r238 = conn.maybe4(undefined, aNumber, lj3.req, t4.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r238, ValueSource<L3 | S4, IntType, 'optional'>>>()
        const r239 = conn.maybe4(t1.opt, maybeNumber, t3.req.asRequiredInOptionalObject(), t4.req)
        assertType<Exact<typeof r239, ValueSource<S1 | S3 | S4, IntType, 'optional'>>>()
        const r240 = conn.maybe4(maybeNumber, t2.req.asRequiredInOptionalObject(), t3.req, t4.opt)
        assertType<Exact<typeof r240, ValueSource<S2 | S3 | S4, IntType, 'optional'>>>()
        const r241 = conn.maybe4(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, lj4.req)
        assertType<Exact<typeof r241, ValueSource<S1 | S2 | S3 | L4, IntType, 'optional'>>>()
        const r242 = conn.maybe5(5, null, undefined, aNumber, maybeNumber)
        assertType<Exact<typeof r242, ValueSource<S0, IntType, 'optional'>>>()
        const r243 = conn.maybe5(t1.opt, undefined, aNumber, maybeNumber, 5)
        assertType<Exact<typeof r243, ValueSource<S1, IntType, 'optional'>>>()
        const r244 = conn.maybe5(undefined, t2.req.asRequiredInOptionalObject(), maybeNumber, 5, null)
        assertType<Exact<typeof r244, ValueSource<S2, IntType, 'optional'>>>()
        const r245 = conn.maybe5(t1.req.asRequiredInOptionalObject(), t2.req, 5, null, undefined)
        assertType<Exact<typeof r245, ValueSource<S1 | S2, IntType, 'optional'>>>()
        const r246 = conn.maybe5(maybeNumber, 5, lj3.req, undefined, aNumber)
        assertType<Exact<typeof r246, ValueSource<L3, IntType, 'optional'>>>()
        const r247 = conn.maybe5(t1.opt, null, t3.req.asRequiredInOptionalObject(), aNumber, maybeNumber)
        assertType<Exact<typeof r247, ValueSource<S1 | S3, IntType, 'optional'>>>()
        const r248 = conn.maybe5(null, t2.req.asRequiredInOptionalObject(), t3.req, maybeNumber, 5)
        assertType<Exact<typeof r248, ValueSource<S2 | S3, IntType, 'optional'>>>()
        const r249 = conn.maybe5(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, 5, null)
        assertType<Exact<typeof r249, ValueSource<S1 | S2 | S3, IntType, 'optional'>>>()
        const r250 = conn.maybe5(aNumber, maybeNumber, 5, t4.req.asRequiredInOptionalObject(), undefined)
        assertType<Exact<typeof r250, ValueSource<S4, IntType, 'optional'>>>()
        const r251 = conn.maybe5(t1.opt, 5, null, t4.req, aNumber)
        assertType<Exact<typeof r251, ValueSource<S1 | S4, IntType, 'optional'>>>()
        const r252 = conn.maybe5(5, t2.req.asRequiredInOptionalObject(), undefined, t4.opt, maybeNumber)
        assertType<Exact<typeof r252, ValueSource<S2 | S4, IntType, 'optional'>>>()
        const r253 = conn.maybe5(t1.req.asRequiredInOptionalObject(), t2.req, aNumber, lj4.req, 5)
        assertType<Exact<typeof r253, ValueSource<S1 | S2 | L4, IntType, 'originallyRequired'>>>()
        const r254 = conn.maybe5(undefined, aNumber, lj3.req, t4.req.asRequiredInOptionalObject(), null)
        assertType<Exact<typeof r254, ValueSource<L3 | S4, IntType, 'optional'>>>()
        const r255 = conn.maybe5(t1.opt, maybeNumber, t3.req.asRequiredInOptionalObject(), t4.req, undefined)
        assertType<Exact<typeof r255, ValueSource<S1 | S3 | S4, IntType, 'optional'>>>()
        const r256 = conn.maybe5(maybeNumber, t2.req.asRequiredInOptionalObject(), t3.req, t4.opt, aNumber)
        assertType<Exact<typeof r256, ValueSource<S2 | S3 | S4, IntType, 'optional'>>>()
        const r257 = conn.maybe5(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, lj4.req, maybeNumber)
        assertType<Exact<typeof r257, ValueSource<S1 | S2 | S3 | L4, IntType, 'optional'>>>()
        const r258 = conn.maybe5(null, undefined, aNumber, maybeNumber, t5.req)
        assertType<Exact<typeof r258, ValueSource<S5, IntType, 'optional'>>>()
        const r259 = conn.maybe5(t1.opt, aNumber, maybeNumber, 5, t5.opt)
        assertType<Exact<typeof r259, ValueSource<S1 | S5, IntType, 'optional'>>>()
        const r260 = conn.maybe5(aNumber, t2.req.asRequiredInOptionalObject(), 5, null, lj5.req)
        assertType<Exact<typeof r260, ValueSource<S2 | L5, IntType, 'optional'>>>()
        const r261 = conn.maybe5(t1.req.asRequiredInOptionalObject(), t2.req, null, undefined, t5.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r261, ValueSource<S1 | S2 | S5, IntType, 'optional'>>>()
        const r262 = conn.maybe5(5, null, lj3.req, aNumber, t5.req)
        assertType<Exact<typeof r262, ValueSource<L3 | S5, IntType, 'optional'>>>()
        const r263 = conn.maybe5(t1.opt, undefined, t3.req.asRequiredInOptionalObject(), maybeNumber, t5.opt)
        assertType<Exact<typeof r263, ValueSource<S1 | S3 | S5, IntType, 'optional'>>>()
        const r264 = conn.maybe5(undefined, t2.req.asRequiredInOptionalObject(), t3.req, 5, lj5.req)
        assertType<Exact<typeof r264, ValueSource<S2 | S3 | L5, IntType, 'optional'>>>()
        const r265 = conn.maybe5(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, null, t5.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r265, ValueSource<S1 | S2 | S3 | S5, IntType, 'optional'>>>()
        const r266 = conn.maybe5(maybeNumber, 5, null, t4.req.asRequiredInOptionalObject(), t5.req)
        assertType<Exact<typeof r266, ValueSource<S4 | S5, IntType, 'optional'>>>()
        const r267 = conn.maybe5(t1.opt, null, undefined, t4.req, t5.opt)
        assertType<Exact<typeof r267, ValueSource<S1 | S4 | S5, IntType, 'optional'>>>()
        const r268 = conn.maybe5(null, t2.req.asRequiredInOptionalObject(), aNumber, t4.opt, lj5.req)
        assertType<Exact<typeof r268, ValueSource<S2 | S4 | L5, IntType, 'optional'>>>()
        const r269 = conn.maybe5(t1.req.asRequiredInOptionalObject(), t2.req, maybeNumber, lj4.req, t5.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r269, ValueSource<S1 | S2 | L4 | S5, IntType, 'optional'>>>()
        const r270 = conn.maybe5(aNumber, maybeNumber, lj3.req, t4.req.asRequiredInOptionalObject(), t5.req)
        assertType<Exact<typeof r270, ValueSource<L3 | S4 | S5, IntType, 'optional'>>>()
        const r271 = conn.maybe5(t1.opt, 5, t3.req.asRequiredInOptionalObject(), t4.req, t5.opt)
        assertType<Exact<typeof r271, ValueSource<S1 | S3 | S4 | S5, IntType, 'optional'>>>()
        const r272 = conn.maybe5(5, t2.req.asRequiredInOptionalObject(), t3.req, t4.opt, lj5.req)
        assertType<Exact<typeof r272, ValueSource<S2 | S3 | S4 | L5, IntType, 'optional'>>>()
        const r273 = conn.maybe5(t1.req.asRequiredInOptionalObject(), t2.req, t3.opt, lj4.req, t5.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r273, ValueSource<S1 | S2 | S3 | L4 | S5, IntType, 'optional'>>>()
        // buildAggregateFragmentWithArgs
        const r274 = conn.argsAggregate0()
        assertType<Exact<typeof r274, ValueSource<S0 | SA, IntType, 'required'>>>()
        const r275 = conn.argsAggregate2(5, null)
        assertType<Exact<typeof r275, ValueSource<S0 | SA, IntType, 'required'>>>()
        const r276 = conn.argsAggregate2(t1.opt, undefined)
        assertType<Exact<typeof r276, ValueSource<S1 | SA, IntType, 'required'>>>()
        const r277 = conn.argsAggregate2(undefined, t2.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r277, ValueSource<S2 | SA, IntType, 'required'>>>()
        const r278 = conn.argsAggregate2(t1.req.asRequiredInOptionalObject(), t2.req)
        assertType<Exact<typeof r278, ValueSource<S1 | S2 | SA, IntType, 'required'>>>()
        // buildAggregateFragmentWithArgsIfValue
        const r279 = conn.ifValueAggregate0()
        assertType<Exact<typeof r279, IfValueSource<S0 | SA, 'required'>>>()
        const r280 = conn.ifValueAggregate2(5, null)
        assertType<Exact<typeof r280, IfValueSource<S0 | SA, 'required'>>>()
        const r281 = conn.ifValueAggregate2(t1.opt, undefined)
        assertType<Exact<typeof r281, IfValueSource<S1 | SA, 'required'>>>()
        const r282 = conn.ifValueAggregate2(undefined, t2.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r282, IfValueSource<S2 | SA, 'required'>>>()
        const r283 = conn.ifValueAggregate2(t1.req.asRequiredInOptionalObject(), t2.req)
        assertType<Exact<typeof r283, IfValueSource<S1 | S2 | SA, 'required'>>>()
        // buildAggregateFragmentWithMaybeOptionalArgs
        const r284 = conn.maybeAggregate0()
        assertType<Exact<typeof r284, ValueSource<S0 | SA, IntType, 'optional'>>>()
        const r285 = conn.maybeAggregate2(5, null)
        assertType<Exact<typeof r285, ValueSource<S0 | SA, IntType, 'optional'>>>()
        const r286 = conn.maybeAggregate2(t1.opt, undefined)
        assertType<Exact<typeof r286, ValueSource<S1 | SA, IntType, 'optional'>>>()
        const r287 = conn.maybeAggregate2(undefined, t2.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r287, ValueSource<S2 | SA, IntType, 'optional'>>>()
        const r288 = conn.maybeAggregate2(t1.req.asRequiredInOptionalObject(), t2.req)
        assertType<Exact<typeof r288, ValueSource<S1 | S2 | SA, IntType, 'optional'>>>()
        // buildFragmentWithArgs: a required argument, an optional one, a required one that takes only a value, an optional one that takes only a value, a required one
        const r289 = conn.argsMixed(5, null, 5, undefined, aNumber)
        assertType<Exact<typeof r289, ValueSource<S0, IntType, 'required'>>>()
        const r290 = conn.argsMixed(5, null, 5, undefined, t5.req)
        assertType<Exact<typeof r290, ValueSource<S5, IntType, 'required'>>>()
        const r291 = conn.argsMixed(5, null, 5, 5, aNumber)
        assertType<Exact<typeof r291, ValueSource<S0, IntType, 'required'>>>()
        const r292 = conn.argsMixed(5, null, 5, 5, t5.req)
        assertType<Exact<typeof r292, ValueSource<S5, IntType, 'required'>>>()
        const r293 = conn.argsMixed(5, t2.opt, 5, undefined, aNumber)
        assertType<Exact<typeof r293, ValueSource<S2, IntType, 'required'>>>()
        const r294 = conn.argsMixed(5, t2.opt, 5, undefined, t5.req)
        assertType<Exact<typeof r294, ValueSource<S2 | S5, IntType, 'required'>>>()
        const r295 = conn.argsMixed(5, t2.opt, 5, 5, aNumber)
        assertType<Exact<typeof r295, ValueSource<S2, IntType, 'required'>>>()
        const r296 = conn.argsMixed(5, t2.opt, 5, 5, t5.req)
        assertType<Exact<typeof r296, ValueSource<S2 | S5, IntType, 'required'>>>()
        const r297 = conn.argsMixed(t1.req, null, 5, undefined, aNumber)
        assertType<Exact<typeof r297, ValueSource<S1, IntType, 'required'>>>()
        const r298 = conn.argsMixed(t1.req, null, 5, undefined, t5.req)
        assertType<Exact<typeof r298, ValueSource<S1 | S5, IntType, 'required'>>>()
        const r299 = conn.argsMixed(t1.req, null, 5, 5, aNumber)
        assertType<Exact<typeof r299, ValueSource<S1, IntType, 'required'>>>()
        const r300 = conn.argsMixed(t1.req, null, 5, 5, t5.req)
        assertType<Exact<typeof r300, ValueSource<S1 | S5, IntType, 'required'>>>()
        const r301 = conn.argsMixed(t1.req, t2.opt, 5, undefined, aNumber)
        assertType<Exact<typeof r301, ValueSource<S1 | S2, IntType, 'required'>>>()
        const r302 = conn.argsMixed(t1.req, t2.opt, 5, undefined, t5.req)
        assertType<Exact<typeof r302, ValueSource<S1 | S2 | S5, IntType, 'required'>>>()
        const r303 = conn.argsMixed(t1.req, t2.opt, 5, 5, aNumber)
        assertType<Exact<typeof r303, ValueSource<S1 | S2, IntType, 'required'>>>()
        const r304 = conn.argsMixed(t1.req, t2.opt, 5, 5, t5.req)
        assertType<Exact<typeof r304, ValueSource<S1 | S2 | S5, IntType, 'required'>>>()
        // buildFragmentWithArgsIfValue: a required argument, an optional one, a required one that takes only a value, an optional one that takes only a value, a required one
        const r305 = conn.ifValueMixed(5, null, 5, undefined, aNumber)
        assertType<Exact<typeof r305, IfValueSource<S0, 'required'>>>()
        const r306 = conn.ifValueMixed(5, null, 5, undefined, t5.req)
        assertType<Exact<typeof r306, IfValueSource<S5, 'required'>>>()
        const r307 = conn.ifValueMixed(5, null, 5, 5, aNumber)
        assertType<Exact<typeof r307, IfValueSource<S0, 'required'>>>()
        const r308 = conn.ifValueMixed(5, null, 5, 5, t5.req)
        assertType<Exact<typeof r308, IfValueSource<S5, 'required'>>>()
        const r309 = conn.ifValueMixed(5, t2.opt, 5, undefined, aNumber)
        assertType<Exact<typeof r309, IfValueSource<S2, 'required'>>>()
        const r310 = conn.ifValueMixed(5, t2.opt, 5, undefined, t5.req)
        assertType<Exact<typeof r310, IfValueSource<S2 | S5, 'required'>>>()
        const r311 = conn.ifValueMixed(5, t2.opt, 5, 5, aNumber)
        assertType<Exact<typeof r311, IfValueSource<S2, 'required'>>>()
        const r312 = conn.ifValueMixed(5, t2.opt, 5, 5, t5.req)
        assertType<Exact<typeof r312, IfValueSource<S2 | S5, 'required'>>>()
        const r313 = conn.ifValueMixed(t1.req, null, 5, undefined, aNumber)
        assertType<Exact<typeof r313, IfValueSource<S1, 'required'>>>()
        const r314 = conn.ifValueMixed(t1.req, null, 5, undefined, t5.req)
        assertType<Exact<typeof r314, IfValueSource<S1 | S5, 'required'>>>()
        const r315 = conn.ifValueMixed(t1.req, null, 5, 5, aNumber)
        assertType<Exact<typeof r315, IfValueSource<S1, 'required'>>>()
        const r316 = conn.ifValueMixed(t1.req, null, 5, 5, t5.req)
        assertType<Exact<typeof r316, IfValueSource<S1 | S5, 'required'>>>()
        const r317 = conn.ifValueMixed(t1.req, t2.opt, 5, undefined, aNumber)
        assertType<Exact<typeof r317, IfValueSource<S1 | S2, 'required'>>>()
        const r318 = conn.ifValueMixed(t1.req, t2.opt, 5, undefined, t5.req)
        assertType<Exact<typeof r318, IfValueSource<S1 | S2 | S5, 'required'>>>()
        const r319 = conn.ifValueMixed(t1.req, t2.opt, 5, 5, aNumber)
        assertType<Exact<typeof r319, IfValueSource<S1 | S2, 'required'>>>()
        const r320 = conn.ifValueMixed(t1.req, t2.opt, 5, 5, t5.req)
        assertType<Exact<typeof r320, IfValueSource<S1 | S2 | S5, 'required'>>>()
        // buildFragmentWithMaybeOptionalArgs: a required argument, an optional one, a required one that takes only a value, an optional one that takes only a value, a required one
        const r321 = conn.maybeMixed(5, null, 5, undefined, aNumber)
        assertType<Exact<typeof r321, ValueSource<S0, IntType, 'optional'>>>()
        const r322 = conn.maybeMixed(5, null, 5, undefined, t5.req)
        assertType<Exact<typeof r322, ValueSource<S5, IntType, 'optional'>>>()
        const r323 = conn.maybeMixed(5, null, 5, 5, aNumber)
        assertType<Exact<typeof r323, ValueSource<S0, IntType, 'optional'>>>()
        const r324 = conn.maybeMixed(5, null, 5, 5, t5.req)
        assertType<Exact<typeof r324, ValueSource<S5, IntType, 'optional'>>>()
        const r325 = conn.maybeMixed(5, t2.opt, 5, undefined, aNumber)
        assertType<Exact<typeof r325, ValueSource<S2, IntType, 'optional'>>>()
        const r326 = conn.maybeMixed(5, t2.opt, 5, undefined, t5.req)
        assertType<Exact<typeof r326, ValueSource<S2 | S5, IntType, 'optional'>>>()
        const r327 = conn.maybeMixed(5, t2.opt, 5, 5, aNumber)
        assertType<Exact<typeof r327, ValueSource<S2, IntType, 'optional'>>>()
        const r328 = conn.maybeMixed(5, t2.opt, 5, 5, t5.req)
        assertType<Exact<typeof r328, ValueSource<S2 | S5, IntType, 'optional'>>>()
        const r329 = conn.maybeMixed(t1.req, null, 5, undefined, aNumber)
        assertType<Exact<typeof r329, ValueSource<S1, IntType, 'optional'>>>()
        const r330 = conn.maybeMixed(t1.req, null, 5, undefined, t5.req)
        assertType<Exact<typeof r330, ValueSource<S1 | S5, IntType, 'optional'>>>()
        const r331 = conn.maybeMixed(t1.req, null, 5, 5, aNumber)
        assertType<Exact<typeof r331, ValueSource<S1, IntType, 'optional'>>>()
        const r332 = conn.maybeMixed(t1.req, null, 5, 5, t5.req)
        assertType<Exact<typeof r332, ValueSource<S1 | S5, IntType, 'optional'>>>()
        const r333 = conn.maybeMixed(t1.req, t2.opt, 5, undefined, aNumber)
        assertType<Exact<typeof r333, ValueSource<S1 | S2, IntType, 'optional'>>>()
        const r334 = conn.maybeMixed(t1.req, t2.opt, 5, undefined, t5.req)
        assertType<Exact<typeof r334, ValueSource<S1 | S2 | S5, IntType, 'optional'>>>()
        const r335 = conn.maybeMixed(t1.req, t2.opt, 5, 5, aNumber)
        assertType<Exact<typeof r335, ValueSource<S1 | S2, IntType, 'optional'>>>()
        const r336 = conn.maybeMixed(t1.req, t2.opt, 5, 5, t5.req)
        assertType<Exact<typeof r336, ValueSource<S1 | S2 | S5, IntType, 'optional'>>>()
        // A value typed any is taken as a value
        const r337 = conn.args1(anything)
        assertType<Exact<typeof r337, ValueSource<S0, IntType, 'required'>>>()
        const r338 = conn.args2(anything, t2.req)
        assertType<Exact<typeof r338, ValueSource<S2, IntType, 'required'>>>()
        const r339 = conn.ifValue1(anything)
        assertType<Exact<typeof r339, IfValueSource<S0, 'required'>>>()
        const r340 = conn.ifValue2(anything, t2.req)
        assertType<Exact<typeof r340, IfValueSource<S2, 'required'>>>()
        const r341 = conn.maybe1(anything)
        assertType<Exact<typeof r341, ValueSource<S0, IntType, 'optional'>>>()
        const r342 = conn.maybe2(anything, t2.req)
        assertType<Exact<typeof r342, ValueSource<S2, IntType, 'optional'>>>()
        const r343 = conn.maybe2(t1.req, anything)
        assertType<Exact<typeof r343, ValueSource<S1, IntType, 'optional'>>>()
        // In a required argument, a value typed any keeps the result required: the argument is declared, and any is
        // the user giving up its check
        const r348 = conn.argsMixed(anything, null, 5, undefined, 1)
        assertType<Exact<typeof r348, ValueSource<S0, IntType, 'required'>>>()
        const r349 = conn.argsMixed(t1.req, null, 5, undefined, anything)
        assertType<Exact<typeof r349, ValueSource<S1, IntType, 'required'>>>()
        const r350 = conn.argsMixed(t1.req, null, anything, undefined, 1)
        assertType<Exact<typeof r350, ValueSource<S1, IntType, 'required'>>>()
        const r351 = conn.ifValueMixed(anything, null, 5, undefined, 1)
        assertType<Exact<typeof r351, IfValueSource<S0, 'required'>>>()
        // In the maybe-optional form a value typed any counts as an optional value
        const r352 = conn.maybeMixed(anything, 5, 5, 5, 1)
        assertType<Exact<typeof r352, ValueSource<S0, IntType, 'optional'>>>()
        // An aggregate fragment gives the optionality it declares, also with a value typed any
        const r353 = conn.argsAggregateRequired(anything)
        assertType<Exact<typeof r353, ValueSource<S0 | SA, IntType, 'required'>>>()
        // A value typed never adds nothing to the optionality of a required argument; one typed unknown is rejected.
        // Only for the compiler: never called
        const neverOrUnknown = (nothing: never, unknownValue: unknown) => {
            const r354 = conn.argsMixed(nothing, null, 5, undefined, 1)
            assertType<Exact<typeof r354, ValueSource<S0, IntType, 'required'>>>()
            // @ts-expect-error an argument rejects a value typed unknown
            conn.argsMixed(unknownValue, null, 5, undefined, 1)
            return r354
        }
        // A constant is a value source: its source joins the others
        const r344 = conn.args1(constant)
        assertType<Exact<typeof r344, ValueSource<S0, IntType, 'required'>>>()
        const r345 = conn.args2(constant, t2.req)
        assertType<Exact<typeof r345, ValueSource<S0 | S2, IntType, 'required'>>>()
        const r346 = conn.ifValue2(t1.opt, constant)
        assertType<Exact<typeof r346, IfValueSource<S1 | S0, 'required'>>>()
        const r347 = conn.maybe2(constant, t2.opt)
        assertType<Exact<typeof r347, ValueSource<S0 | S2, IntType, 'optional'>>>()
        expect(
            [
                neverOrUnknown,
                r1,
                r2,
                r3,
                r4,
                r5,
                r6,
                r7,
                r8,
                r9,
                r10,
                r11,
                r12,
                r13,
                r14,
                r15,
                r16,
                r17,
                r18,
                r19,
                r20,
                r21,
                r22,
                r23,
                r24,
                r25,
                r26,
                r27,
                r28,
                r29,
                r30,
                r31,
                r32,
                r33,
                r34,
                r35,
                r36,
                r37,
                r38,
                r39,
                r40,
                r41,
                r42,
                r43,
                r44,
                r45,
                r46,
                r47,
                r48,
                r49,
                r50,
                r51,
                r52,
                r53,
                r54,
                r55,
                r56,
                r57,
                r58,
                r59,
                r60,
                r61,
                r62,
                r63,
                r64,
                r65,
                r66,
                r67,
                r68,
                r69,
                r70,
                r71,
                r72,
                r73,
                r74,
                r75,
                r76,
                r77,
                r78,
                r79,
                r80,
                r81,
                r82,
                r83,
                r84,
                r85,
                r86,
                r87,
                r88,
                r89,
                r90,
                r91,
                r92,
                r93,
                r94,
                r95,
                r96,
                r97,
                r98,
                r99,
                r100,
                r101,
                r102,
                r103,
                r104,
                r105,
                r106,
                r107,
                r108,
                r109,
                r110,
                r111,
                r112,
                r113,
                r114,
                r115,
                r116,
                r117,
                r118,
                r119,
                r120,
                r121,
                r122,
                r123,
                r124,
                r125,
                r126,
                r127,
                r128,
                r129,
                r130,
                r131,
                r132,
                r133,
                r134,
                r135,
                r136,
                r137,
                r138,
                r139,
                r140,
                r141,
                r142,
                r143,
                r144,
                r145,
                r146,
                r147,
                r148,
                r149,
                r150,
                r151,
                r152,
                r153,
                r154,
                r155,
                r156,
                r157,
                r158,
                r159,
                r160,
                r161,
                r162,
                r163,
                r164,
                r165,
                r166,
                r167,
                r168,
                r169,
                r170,
                r171,
                r172,
                r173,
                r174,
                r175,
                r176,
                r177,
                r178,
                r179,
                r180,
                r181,
                r182,
                r183,
                r184,
                r185,
                r186,
                r187,
                r188,
                r189,
                r190,
                r191,
                r192,
                r193,
                r194,
                r195,
                r196,
                r197,
                r198,
                r199,
                r200,
                r201,
                r202,
                r203,
                r204,
                r205,
                r206,
                r207,
                r208,
                r209,
                r210,
                r211,
                r212,
                r213,
                r214,
                r215,
                r216,
                r217,
                r218,
                r219,
                r220,
                r221,
                r222,
                r223,
                r224,
                r225,
                r226,
                r227,
                r228,
                r229,
                r230,
                r231,
                r232,
                r233,
                r234,
                r235,
                r236,
                r237,
                r238,
                r239,
                r240,
                r241,
                r242,
                r243,
                r244,
                r245,
                r246,
                r247,
                r248,
                r249,
                r250,
                r251,
                r252,
                r253,
                r254,
                r255,
                r256,
                r257,
                r258,
                r259,
                r260,
                r261,
                r262,
                r263,
                r264,
                r265,
                r266,
                r267,
                r268,
                r269,
                r270,
                r271,
                r272,
                r273,
                r274,
                r275,
                r276,
                r277,
                r278,
                r279,
                r280,
                r281,
                r282,
                r283,
                r284,
                r285,
                r286,
                r287,
                r288,
                r289,
                r290,
                r291,
                r292,
                r293,
                r294,
                r295,
                r296,
                r297,
                r298,
                r299,
                r300,
                r301,
                r302,
                r303,
                r304,
                r305,
                r306,
                r307,
                r308,
                r309,
                r310,
                r311,
                r312,
                r313,
                r314,
                r315,
                r316,
                r317,
                r318,
                r319,
                r320,
                r321,
                r322,
                r323,
                r324,
                r325,
                r326,
                r327,
                r328,
                r329,
                r330,
                r331,
                r332,
                r333,
                r334,
                r335,
                r336,
                r337,
                r338,
                r339,
                r340,
                r341,
                r342,
                r343,
                r344,
                r345,
                r346,
                r347,
                r348,
                r349,
                r350,
                r351,
                r352,
                r353,
            ].length,
        ).toBe(354)
    })

    test('a-call-with-an-argument-that-is-a-value-source-or-a-value-takes-the-source-of-the-value-source', () => {
        // An argument whose type is a union of a value source and a value (`flag ? t1.req : 5`) gives the result the
        // source of that value source, and, in a fragment built with `buildFragmentWithMaybeOptionalArgs`, the
        // optionality of each member: optional when the value source is optional or the value can be null
        const r1 = conn.args1(flag ? t1.req : 5)
        assertType<Exact<typeof r1, ValueSource<S1, IntType, 'required'>>>()
        const r2 = conn.args1(flag ? t1.opt : null)
        assertType<Exact<typeof r2, ValueSource<S1, IntType, 'required'>>>()
        const r3 = conn.args2(flag ? t1.req : aNumber, flag ? t2.opt : undefined)
        assertType<Exact<typeof r3, ValueSource<S1 | S2, IntType, 'required'>>>()
        const r4 = conn.ifValue1(flag ? t1.req : 5)
        assertType<Exact<typeof r4, IfValueSource<S1, 'required'>>>()
        const r5 = conn.ifValue1(flag ? t1.opt : null)
        assertType<Exact<typeof r5, IfValueSource<S1, 'required'>>>()
        const r6 = conn.ifValue2(flag ? t1.req : aNumber, flag ? t2.opt : undefined)
        assertType<Exact<typeof r6, IfValueSource<S1 | S2, 'required'>>>()
        const r7 = conn.maybe1(flag ? t1.req : 5)
        assertType<Exact<typeof r7, ValueSource<S1, IntType, 'required'>>>()
        const r8 = conn.maybe1(flag ? t1.opt : 5)
        assertType<Exact<typeof r8, ValueSource<S1, IntType, 'optional'>>>()
        const r9 = conn.maybe1(flag ? t1.req : null)
        assertType<Exact<typeof r9, ValueSource<S1, IntType, 'optional'>>>()
        const r10 = conn.maybe1(flag ? t1.opt : null)
        assertType<Exact<typeof r10, ValueSource<S1, IntType, 'optional'>>>()
        const r11 = conn.maybe1(flag ? t1.req : maybeNumber)
        assertType<Exact<typeof r11, ValueSource<S1, IntType, 'optional'>>>()
        const r12 = conn.maybe2(flag ? t1.req : aNumber, flag ? t2.req : 5)
        assertType<Exact<typeof r12, ValueSource<S1 | S2, IntType, 'required'>>>()
        const r13 = conn.maybe2(5, flag ? t2.opt : 5)
        assertType<Exact<typeof r13, ValueSource<S2, IntType, 'optional'>>>()
        // The aggregate builders
        const r14 = conn.argsAggregate2(flag ? t1.req : 5, 1)
        assertType<Exact<typeof r14, ValueSource<S1 | SA, IntType, 'required'>>>()
        const r15 = conn.ifValueAggregate2(1, flag ? t2.opt : null)
        assertType<Exact<typeof r15, IfValueSource<S2 | SA, 'required'>>>()
        const r16 = conn.maybeAggregate2(flag ? t1.req : 5, 1)
        assertType<Exact<typeof r16, ValueSource<S1 | SA, IntType, 'optional'>>>()
        const r17 = conn.maybeAggregate2(1, flag ? t2.opt : 5)
        assertType<Exact<typeof r17, ValueSource<S2 | SA, IntType, 'optional'>>>()
        // A text
        const r18 = conn.argsText1(flag ? t1.name : 'x')
        assertType<Exact<typeof r18, ValueSource<S1, StringType, 'required'>>>()
        const r19 = conn.ifValueText1(flag ? t1.name : 'x')
        assertType<Exact<typeof r19, IfValueSource<S1, 'required'>>>()
        const r20 = conn.maybeText1(flag ? t1.name : 'x')
        assertType<Exact<typeof r20, ValueSource<S1, StringType, 'required'>>>()
        const r21 = conn.maybeText1(flag ? t1.optName : 'x')
        assertType<Exact<typeof r21, ValueSource<S1, StringType, 'optional'>>>()
        // A data type of the user
        const r22 = conn.argsUnits1(flag ? t1.units : someUnits)
        assertType<Exact<typeof r22, ValueSource<S1, UnitsType, 'required'>>>()
        const r23 = conn.ifValueUnits1(flag ? t1.units : someUnits)
        assertType<Exact<typeof r23, IfValueSource<S1, 'required'>>>()
        const r24 = conn.maybeUnits1(flag ? t1.units : someUnits)
        assertType<Exact<typeof r24, ValueSource<S1, UnitsType, 'required'>>>()
        const r25 = conn.maybeUnits1(flag ? t1.optUnits : null)
        assertType<Exact<typeof r25, ValueSource<S1, UnitsType, 'optional'>>>()
        expect([r1, r2, r3, r4, r5, r6, r7, r8, r9, r10, r11, r12, r13, r14, r15, r16, r17, r18, r19, r20, r21, r22, r23, r24, r25].length).toBe(25)
    })

    test('a-required-argument-takes-a-value-source-of-a-left-join-or-required-in-an-optional-object', () => {
        // A required argument takes a value source of any optionality but optional, as an operand of an operation of the
        // library: the result combines it with the optionality of the fragment, as the operation does (t1.req.add(lj1.req)
        // is originallyRequired); an optional argument adds nothing, the fragment says what it gives for a null
        const reference = t1.req.add(lj1.req)
        assertType<Exact<typeof reference, ValueSource<S1 | L1, IntType, 'originallyRequired'>>>()
        const r1 = conn.argsMixed(lj1.req, null, 5, undefined, 1)
        assertType<Exact<typeof r1, ValueSource<L1, IntType, 'originallyRequired'>>>()
        const r2 = conn.argsMixed(t1.req.asRequiredInOptionalObject(), null, 5, undefined, 1)
        assertType<Exact<typeof r2, ValueSource<S1, IntType, 'requiredInOptionalObject'>>>()
        const r3 = conn.argsMixed(t1.req.asRequiredInOptionalObject(), null, 5, undefined, lj5.req)
        assertType<Exact<typeof r3, ValueSource<S1 | L5, IntType, 'originallyRequired'>>>()
        const r4 = conn.argsMixed(t1.req, lj2.req, 5, undefined, t5.req)
        assertType<Exact<typeof r4, ValueSource<S1 | L2 | S5, IntType, 'required'>>>()
        const r5 = conn.argsMixed(5, lj2.opt, 5, undefined, lj5.req)
        assertType<Exact<typeof r5, ValueSource<L2 | L5, IntType, 'originallyRequired'>>>()
        const r6 = conn.argsMixed(flag ? lj1.req : 5, null, 5, undefined, 1)
        assertType<Exact<typeof r6, ValueSource<L1, IntType, 'originallyRequired'>>>()
        const r7 = conn.argsRequiredOptional(lj1.req)
        assertType<Exact<typeof r7, ValueSource<L1, IntType, 'optional'>>>()
        const r8 = conn.argsRequiredOptional(t1.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r8, ValueSource<S1, IntType, 'optional'>>>()
        const r9 = conn.ifValueMixed(lj1.req, null, 5, undefined, 1)
        assertType<Exact<typeof r9, IfValueSource<L1, 'originallyRequired'>>>()
        const r10 = conn.ifValueMixed(t1.req.asRequiredInOptionalObject(), null, 5, undefined, 1)
        assertType<Exact<typeof r10, IfValueSource<S1, 'requiredInOptionalObject'>>>()
        const r11 = conn.ifValueMixed(t1.req.asRequiredInOptionalObject(), null, 5, undefined, lj5.req)
        assertType<Exact<typeof r11, IfValueSource<S1 | L5, 'originallyRequired'>>>()
        const r12 = conn.ifValueMixed(t1.req, lj2.req, 5, undefined, t5.req)
        assertType<Exact<typeof r12, IfValueSource<S1 | L2 | S5, 'required'>>>()
        const r13 = conn.ifValueRequiredOptional(lj1.req)
        assertType<Exact<typeof r13, IfValueSource<L1, 'optional'>>>()
        const r14 = conn.maybeMixed(lj1.req, 5, 5, 5, 1)
        assertType<Exact<typeof r14, ValueSource<L1, IntType, 'originallyRequired'>>>()
        const r15 = conn.maybeMixed(t1.req.asRequiredInOptionalObject(), 5, 5, 5, 1)
        assertType<Exact<typeof r15, ValueSource<S1, IntType, 'requiredInOptionalObject'>>>()
        const r16 = conn.maybeMixed(lj1.req, null, 5, undefined, 1)
        assertType<Exact<typeof r16, ValueSource<L1, IntType, 'optional'>>>()
        // An aggregate fragment gives the optionality it declares: the aggregates of the library don't take the one of
        // their operand (count(lj1.req) is required, a value of the group outside the row of the left join, where the
        // fragment declared 'required' is only required); the maybe-optional form combines it with the one of its
        // arguments, and declared optional (max over no rows is null) it is optional with any argument
        const countOfLeftJoin = conn.count(lj1.req)
        assertType<Exact<typeof countOfLeftJoin, ValueSource<L1 | SA, IntType, 'requiredOutsideRow'>>>()
        const r17 = conn.argsAggregateRequired(lj1.req)
        assertType<Exact<typeof r17, ValueSource<L1 | SA, IntType, 'required'>>>()
        const r18 = conn.argsAggregateRequired(t1.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r18, ValueSource<S1 | SA, IntType, 'required'>>>()
        const r19 = conn.ifValueAggregateRequired(lj1.req)
        assertType<Exact<typeof r19, IfValueSource<L1 | SA, 'required'>>>()
        const r20 = conn.ifValueAggregateRequired(t1.req.asRequiredInOptionalObject())
        assertType<Exact<typeof r20, IfValueSource<S1 | SA, 'required'>>>()
        const r21 = conn.maybeAggregateOfARequiredArgument(lj1.req)
        assertType<Exact<typeof r21, ValueSource<L1 | SA, IntType, 'optional'>>>()
        const r22 = conn.maybeAggregateOfARequiredArgument(t1.req)
        assertType<Exact<typeof r22, ValueSource<S1 | SA, IntType, 'optional'>>>()
        // A value outside the row of the left join ('requiredOutsideRow': a count, the default of a required column of
        // the join) in a required argument of a fragment that isn't an aggregate gives what an operation gives with it,
        // the same literal
        const r23 = conn.argsMixed(countOfLeftJoin, null, 5, undefined, 1)
        assertType<Exact<typeof r23, ValueSource<L1 | SA, IntType, 'requiredOutsideRow'>>>()
        const r24 = conn.argsMixed(lj1.req.valueWhenNull(0), null, 5, undefined, t1.req)
        assertType<Exact<typeof r24, ValueSource<L1 | S1, IntType, 'requiredOutsideRow'>>>()
        const r25 = conn.ifValueMixed(lj1.req.valueWhenNull(0), null, 5, undefined, 1)
        assertType<Exact<typeof r25, IfValueSource<L1, 'requiredOutsideRow'>>>()
        const r26 = conn.maybeMixed(countOfLeftJoin, 5, 5, 5, 1)
        assertType<Exact<typeof r26, ValueSource<L1 | SA, IntType, 'requiredOutsideRow'>>>()
        expect(
            [
                reference,
                r1,
                r2,
                r3,
                r4,
                r5,
                r6,
                r7,
                r8,
                r9,
                r10,
                r11,
                r12,
                r13,
                r14,
                r15,
                r16,
                countOfLeftJoin,
                r17,
                r18,
                r19,
                r20,
                r21,
                r22,
                r23,
                r24,
                r25,
                r26,
            ].length,
        ).toBe(28)
    })

    test('a-call-with-a-required-argument-of-a-left-join-gives-what-an-operation-gives', async () => {
        // In a select, the result of the fragment over a required column of a left join is optional, as t1.req.add(lj2.req)
        const query = conn
            .selectFrom(t1)
            .leftJoin(lj2)
            .on(lj2.req.equals(t1.req))
            .select({
                operation: t1.req.add(lj2.req),
                fragment: conn.argsMixed(lj2.req, null, 5, undefined, 1),
                maybe: conn.maybeMixed(lj2.req, 5, 5, 5, 1),
                inside: conn.argsMixed(t1.req, null, 5, undefined, 1),
            })
            .where(conn.ifValueMixed(lj2.req, null, 5, undefined, 1).or(lj2.req.isNull()))
        assertType<
            Exact<Awaited<ReturnType<typeof query.executeSelectMany>>, Array<{ operation?: number; fragment?: number; maybe?: number; inside: number }>>
        >()
        expect(await query.executeSelectMany()).toEqual([])
    })

    test('an-aggregate-fragment-reads-a-null-with-the-optionality-it-declares', async () => {
        // When the query runs, a null of a fragment is read with the optionality the call gives: an aggregate declared
        // required over a required column of a left join stays required, as count is, so a null is an error; a
        // maybe-optional aggregate declared optional over a required column is optional, as max over no rows is null
        const reason = async (row: Record<string, unknown>, run: (rowConnection: DBConnection) => Promise<unknown>): Promise<unknown> => {
            try {
                return await run(new DBConnection(new MockQueryRunner(() => [row])))
            } catch (error) {
                return (error as { errorReason?: { reason?: unknown } }).errorReason?.reason
            }
        }
        const results = [
            await reason({ id: 1, assigned: null }, (rowConnection) =>
                rowConnection
                    .selectFrom(t1)
                    .leftJoin(lj2)
                    .on(lj2.req.equals(t1.req))
                    .select({ id: t1.req, assigned: rowConnection.argsAggregateRequired(lj2.req) })
                    .groupBy('id')
                    .executeSelectMany(),
            ),
            await reason({ id: 1, assigned: null }, (rowConnection) =>
                rowConnection
                    .selectFrom(t1)
                    .leftJoin(lj2)
                    .on(lj2.req.equals(t1.req))
                    .select({ id: t1.req, assigned: rowConnection.ifValueAggregateRequired(lj2.req).trueWhenNoValue() })
                    .groupBy('id')
                    .executeSelectMany(),
            ),
            await reason({ highest: null }, (rowConnection) =>
                rowConnection
                    .selectFrom(t1)
                    .where(t1.req.equals(-1))
                    .select({ highest: rowConnection.maybeAggregateOfARequiredArgument(t1.req) })
                    .executeSelectMany(),
            ),
        ]
        expect(results).toEqual(['MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE', 'MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE', [{}]])
    })

    test('a-call-rejects-an-argument-of-another-data-type-or-optionality', () => {
        // Only for the compiler: never called
        const rejected = () => {
            // @ts-expect-error a required argument rejects null
            conn.argsMixed(null, null, 5, undefined, 1)
            // @ts-expect-error a required argument rejects an optional value source
            conn.argsMixed(t1.opt, null, 5, undefined, 1)
            // @ts-expect-error a text is not an int
            conn.argsMixed('1', null, 5, undefined, 1)
            // @ts-expect-error a text value source is not an int
            conn.argsMixed(t1.name, null, 5, undefined, 1)
            // @ts-expect-error a text value source is not an int
            conn.argsMixed(1, t2.name, 5, undefined, 1)
            // @ts-expect-error an argument that takes only a value takes no value source
            conn.argsMixed(1, null, t3.req, undefined, 1)
            // @ts-expect-error a required argument that takes only a value rejects null
            conn.argsMixed(1, null, null, undefined, 1)
            // @ts-expect-error an argument that takes only a value takes no value source
            conn.argsMixed(1, null, 5, t4.opt, 1)
            // @ts-expect-error a text is not an int
            conn.argsMixed(1, null, 5, undefined, '1')
            // @ts-expect-error a text value source is not an int
            conn.argsMixed(1, null, 5, undefined, t5.name)
            // @ts-expect-error a required argument rejects undefined
            conn.argsMixed(1, null, 5, undefined, undefined)
            // @ts-expect-error the fragment takes five arguments
            conn.argsMixed(1, null, 5, undefined)
            // @ts-expect-error the fragment takes five arguments
            conn.argsMixed(1, null, 5, undefined, 1, 1)
            // @ts-expect-error a required argument rejects null
            conn.ifValueMixed(null, null, 5, undefined, 1)
            // @ts-expect-error a required argument rejects an optional value source
            conn.ifValueMixed(t1.opt, null, 5, undefined, 1)
            // @ts-expect-error a text is not an int
            conn.ifValueMixed('1', null, 5, undefined, 1)
            // @ts-expect-error a text value source is not an int
            conn.ifValueMixed(t1.name, null, 5, undefined, 1)
            // @ts-expect-error a text value source is not an int
            conn.ifValueMixed(1, t2.name, 5, undefined, 1)
            // @ts-expect-error an argument that takes only a value takes no value source
            conn.ifValueMixed(1, null, t3.req, undefined, 1)
            // @ts-expect-error a required argument that takes only a value rejects null
            conn.ifValueMixed(1, null, null, undefined, 1)
            // @ts-expect-error an argument that takes only a value takes no value source
            conn.ifValueMixed(1, null, 5, t4.opt, 1)
            // @ts-expect-error a text is not an int
            conn.ifValueMixed(1, null, 5, undefined, '1')
            // @ts-expect-error a text value source is not an int
            conn.ifValueMixed(1, null, 5, undefined, t5.name)
            // @ts-expect-error a required argument rejects undefined
            conn.ifValueMixed(1, null, 5, undefined, undefined)
            // @ts-expect-error the fragment takes five arguments
            conn.ifValueMixed(1, null, 5, undefined)
            // @ts-expect-error the fragment takes five arguments
            conn.ifValueMixed(1, null, 5, undefined, 1, 1)
            // @ts-expect-error a required argument rejects null
            conn.maybeMixed(null, null, 5, undefined, 1)
            // @ts-expect-error a required argument rejects an optional value source
            conn.maybeMixed(t1.opt, null, 5, undefined, 1)
            // @ts-expect-error a text is not an int
            conn.maybeMixed('1', null, 5, undefined, 1)
            // @ts-expect-error a text value source is not an int
            conn.maybeMixed(t1.name, null, 5, undefined, 1)
            // @ts-expect-error a text value source is not an int
            conn.maybeMixed(1, t2.name, 5, undefined, 1)
            // @ts-expect-error an argument that takes only a value takes no value source
            conn.maybeMixed(1, null, t3.req, undefined, 1)
            // @ts-expect-error a required argument that takes only a value rejects null
            conn.maybeMixed(1, null, null, undefined, 1)
            // @ts-expect-error an argument that takes only a value takes no value source
            conn.maybeMixed(1, null, 5, t4.opt, 1)
            // @ts-expect-error a text is not an int
            conn.maybeMixed(1, null, 5, undefined, '1')
            // @ts-expect-error a text value source is not an int
            conn.maybeMixed(1, null, 5, undefined, t5.name)
            // @ts-expect-error a required argument rejects undefined
            conn.maybeMixed(1, null, 5, undefined, undefined)
            // @ts-expect-error the fragment takes five arguments
            conn.maybeMixed(1, null, 5, undefined)
            // @ts-expect-error the fragment takes five arguments
            conn.maybeMixed(1, null, 5, undefined, 1, 1)
            // @ts-expect-error t1 is not in the from of a query over t2
            conn.selectFrom(t2).select({ x: conn.args1(flag ? t1.req : 5) })
            conn.selectFrom(t2)
                // @ts-expect-error t1 is not in the from of a query over t2
                .where(conn.ifValue1(flag ? t1.req : 5))
                .select({ x: t2.req })
            // @ts-expect-error t1 is not in the from of a query over t2
            conn.selectFrom(t2).select({ x: conn.maybe1(flag ? t1.req : 5) })
            // @ts-expect-error t1 is not in the from of a query over t2
            conn.selectFrom(t2).select({ x: conn.maybe1(flag ? t1.opt : null) })
            // @ts-expect-error t1 is not in the from of a query over t2
            conn.selectFrom(t2).select({ x: conn.maybeText1(flag ? t1.name : 'x') })
            // @ts-expect-error t1 is not in the from of a query over t2
            conn.selectFrom(t2).select({ x: conn.maybeUnits1(flag ? t1.units : someUnits) })
        }
        expect(typeof rejected).toBe('function')
    })

    test('a-call-in-a-position-that-expects-a-type-infers-the-same', async () => {
        // The type the position expects (a comparison, a condition, a column of a select) doesn't change what the call
        // infers: with values, the call adds no table and no aggregate to the query
        const query = conn
            .selectFrom(t1)
            .where(t1.req.equals(conn.args2(t1.req, 5)).and(conn.ifValue2(t1.req, aNumber)).and(conn.ifValue2(5, maybeNumber)))
            .select({
                plain: conn.args2(t1.req, 5),
                values: conn.args2(1, 5),
                maybe: conn.maybe2(t1.opt, maybeNumber),
                maybeRequired: conn.maybe2(t1.req, aNumber),
                maybeValues: conn.maybe2(1, 2),
                compared: t1.req.equals(conn.args1(5)),
                comparedMaybe: t1.req.equals(conn.maybe1(5)),
            })
        assertType<
            Exact<
                Awaited<ReturnType<typeof query.executeSelectMany>>,
                Array<{ plain: number; values: number; maybe?: number; maybeRequired: number; maybeValues: number; compared: boolean; comparedMaybe: boolean }>
            >
        >()
        const aggregated = conn
            .selectFrom(t1)
            .select({ name: t1.name, total: conn.argsAggregate2(t1.req, 1), highest: conn.maybeAggregate2(t1.opt, 1) })
            .groupBy('name')
            .having(conn.ifValueAggregate2(t1.req, 1))
        assertType<Exact<Awaited<ReturnType<typeof aggregated.executeSelectMany>>, Array<{ name: string; total: number; highest?: number }>>>()
        expect(query.query()).toContain('from t1')
        expect(aggregated.query()).toContain('group by')
        const multiplier = 2
        const movements = 1
        const rows = await conn
            .selectFrom(t1)
            .where(t1.req.multiply(multiplier).equals(conn.argsMixed(t1.req, null, 5, undefined, movements)))
            .select({
                req: t1.req,
                name: t1.name,
                shifted: conn.argsMixed(t1.req, null, 5, undefined, movements),
                maybe: conn.maybeMixed(t1.req, null, 5, undefined, movements),
            })
            .executeSelectMany()
        assertType<Exact<typeof rows, Array<{ req: number; name: string; shifted: number; maybe?: number }>>>()
        expect(rows).toEqual([])
    })
})

// The source of random(), a value of no table that isn't the same in every row
type SR = SourceOf<ReturnType<typeof conn.random>>

describe('The body of a fragment built with arguments', () => {
    test('a-body-takes-the-constants-of-the-connection', () => {
        // The body of a fragment is written with the arguments and the values of the connection, constants included
        const r1 = conn.bodyWithAConstant(5)
        assertType<Exact<typeof r1, ValueSource<S0, IntType, 'required'>>>()
        const r2 = conn.bodyWithAConstant(t1.req)
        assertType<Exact<typeof r2, ValueSource<S1, IntType, 'required'>>>()
        const r3 = conn.bodyWithTrue(t1.req.greaterThan(0))
        assertType<Exact<typeof r3, ValueSource<S1, BooleanType, 'required'>>>()
        const r4 = conn.bodyOfTheCurrentDate()
        assertType<Exact<typeof r4, ValueSource<S0, LocalDateType, 'required'>>>()
        const r5 = conn.ifValueBodyWithTheCurrentDate(new Date())
        assertType<Exact<typeof r5, IfValueSource<S0, 'required'>>>()
        const r6 = conn.aggregateBodyWithAConstant(t1.req)
        assertType<Exact<typeof r6, ValueSource<S1 | SA, IntType, 'required'>>>()
        const query = conn
            .selectFrom(t1)
            .where(conn.ifValueBodyWithTheCurrentDate(new Date(0)))
            .select({ shifted: conn.bodyWithAConstant(t1.req) })
        expect(query.query()).toBe('select req + $1 as shifted from t1 where $2 < current_date')
    })

    test('a-call-adds-what-the-body-adds-besides-its-arguments', () => {
        // A call takes the sources of its arguments and what the body adds besides them: random() keeps it from being a
        // constant, also with arguments that are values, in a fragment built with arguments and in an if-value one
        const r1 = conn.bodyWithRandom(5)
        assertType<Exact<typeof r1, ValueSource<S0 | SR, DoubleType, 'required'>>>()
        const r2 = conn.bodyWithRandom(t1.req.multiply(1.5))
        assertType<Exact<typeof r2, ValueSource<S1 | SR, DoubleType, 'required'>>>()
        const r3 = conn.ifValueBodyWithRandom(5)
        assertType<Exact<typeof r3, IfValueSource<S0 | SR, 'required'>>>()
        const r4 = conn.ifValueBodyWithRandomAlone()
        assertType<Exact<typeof r4, IfValueSource<S0 | SR, 'required'>>>()
        // Not a constant, so a group by takes it
        const grouped = conn.selectFrom(t1).select({ total: conn.countAll() }).groupBy(conn.bodyWithRandom(5))
        expect(grouped.query()).toBe('select count(*) as total from t1 group by $1 + random()')
    })
})
