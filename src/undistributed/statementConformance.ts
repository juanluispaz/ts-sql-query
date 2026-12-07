// The class of each statement serves every state of the interfaces of that statement: what a state offers, the class
// has, and it accepts at least what the state accepts and returns what serves what the state returns. The class doesn't
// `implements` them (a state turns the members it doesn't allow into compile errors, and with `any` arguments the class
// would have to return `any`); this module is what checks it, when the compiler checks src/ (`bun run validate`), never
// run: in two levels, every interface in its instantiation with `any`, where every gate gives its member, and the
// concrete states a query goes through, taken from the API a user calls. A member is served when the class has it, of a
// type the state accepts when it isn't a method, and, for a method, when each overload of the state (up to 8; a member
// with more fails, except when the first two overloads it reads are the same signature) is served by an overload of the
// class that takes its arguments, the parameters compared one way (a method compared with a method is bivariant, which
// would let a narrower parameter pass), and whose return serves the return of the state (ReturnServes). A member that
// is `any` in a state (a gate with `any` arguments gives `any`) must be in the class, and is checked by the concrete
// states. What it doesn't see: a parameter the class makes required where the state has it optional (TypeScript doesn't
// compare the optionality of parameters), a generic signature, whose parameters and return are compared with its type
// parameters at their constraints (`unknown` when it has none), and the returns of a member with a generic signature
// whose return holds a conditional type of its type parameters (`ValueSourceValueTypeForResult<COLUMN>` of
// `selectOneColumn`): the pattern that reads the returns can't read that signature, and then no return of the member is
// compared, not only its own. `measure:compiler conformance` measures what this module costs the compiler.


import { PostgreSqlConnection } from '../connections/postgreSql/PostgreSqlConnection.js'
import type {
    ComposableCustomizableExecutableDelete,
    CustomizableExecutableDeleteProjectableAsNullable,
    DeleteExpression,
    ExecutableDelete,
    ExecutableDeleteReturning,
} from '../expressions/delete.js'
import type {
    ComposableCustomizableExecutableInsert,
    ComposableCustomizableExecutableInsertOptionalProjectableAsNullable,
    ComposableCustomizableExecutableInsertProjectableAsNullable,
    CustomizableExecutableInsert,
    CustomizableExecutableInsertDefaultValues,
    CustomizableExecutableInsertFromSelect,
    CustomizableExecutableInsertFromSelectOnConflict,
    CustomizableExecutableInsertFromSelectOnConflictOptional,
    CustomizableExecutableInsertReturningLastInsertedId,
    CustomizableExecutableMultipleInsert,
    CustomizableExecutableMultipleInsertOnConflict,
    CustomizableExecutableMultipleInsertOnConflictOptional,
    CustomizableExecutableSimpleInsert,
    CustomizableExecutableSimpleInsertOnConflict,
    CustomizableExecutableSimpleInsertOnConflictOptional,
    ExecutableInsert,
    ExecutableInsertReturning,
    ExecutableInsertReturningLastInsertedId,
    InsertExpression,
    InsertOnConflictSetsExpression,
    InsertRowsExpression,
    InsertValuesExpression,
    OnConflictDoInsertFromSelect,
    OnConflictDoMultipleInsert,
    OnConflictDoSimpleInsert,
    OnConflictDoUpdateWhere,
    OnConflictOnColumnWhere,
    ShapedInsertOnConflictSetsExpression,
} from '../expressions/insert.js'
import type { CompoundSelectExpression, ConnectByExpression, SelectExpression, SubSelectExpression } from '../expressions/select.js'
import type {
    CustomizableExecutableUpdateProjectableAsNullable,
    CustomizableExecutableUpdateReturning,
    ExecutableUpdate,
    ExecutableUpdateReturning,
    UpdateExpression,
} from '../expressions/update.js'
import type { AbstractQueryBuilder } from '../queryBuilders/AbstractQueryBuilder.js'
import type { DeleteQueryBuilder } from '../queryBuilders/DeleteQueryBuilder.js'
import type { InsertQueryBuilder } from '../queryBuilders/InsertQueryBuilder.js'
import type { CompoundSelectQueryBuilder, SelectQueryBuilder } from '../queryBuilders/SelectQueryBuilder.js'
import type { UpdateQueryBuilder } from '../queryBuilders/UpdateQueryBuilder.js'
import type { HasImpl, impl } from '../nodes/impl.js'
import type { NodeValueSource } from '../nodes/ValueSourceNode.js'
import { NoopQueryRunner } from '../queryRunners/NoopQueryRunner.js'
import { Table } from '../tables/Table.js'
import type { LogicalValueSourceLike } from '../typeSystem/base.js'
import type { CompileError } from '../vocabulary/compileErrors.js'

type AnyFunction = (...args: any) => any

/**
 * The overloads of a member as [parameters, return], each member of a union apart, read through patterns of 9
 * signatures: TypeScript infers the last overloads of the member on the last signatures of a pattern and repeats the
 * first one on the others. So the first two slots hold the same signature when the member has at most 8, which is what
 * this comparison reads, and different ones when it has more; a member of more than 8 whose first two overloads read
 * are the same signature, repeated, passes for one of 8
 */
type Overloads<F> = F extends {
    (...args: infer A0): unknown
    (...args: infer A1): unknown
    (...args: infer A2): unknown
    (...args: infer A3): unknown
    (...args: infer A4): unknown
    (...args: infer A5): unknown
    (...args: infer A6): unknown
    (...args: infer A7): unknown
    (...args: infer A8): unknown
}
    ? Returns<F> extends [infer R0, infer R1, infer R2, infer R3, infer R4, infer R5, infer R6, infer R7, infer R8]
        ? {
              overloads: [A1, R1] | [A2, R2] | [A3, R3] | [A4, R4] | [A5, R5] | [A6, R6] | [A7, R7] | [A8, R8]
              upTo8: Same<[A0, R0], [A1, R1]>
          }
        : never
    : never

/**
 * The returns of the overloads, in the slots of their parameters; a generic signature gives its return with its type
 * parameters at their constraints. A signature whose return holds a conditional type of its type parameters doesn't
 * match this pattern (the return inferred and the return checked are instantiated apart), and then no return of the
 * member is compared: `unknown`, which every return serves. Reading each slot with a pattern of its own would keep the
 * others, at nine patterns a member; the members that meet it today have one signature, so they lose only their own
 */
type Returns<F> = F extends {
    (...args: never): infer R0
    (...args: never): infer R1
    (...args: never): infer R2
    (...args: never): infer R3
    (...args: never): infer R4
    (...args: never): infer R5
    (...args: never): infer R6
    (...args: never): infer R7
    (...args: never): infer R8
}
    ? [R0, R1, R2, R3, R4, R5, R6, R7, R8]
    : [unknown, unknown, unknown, unknown, unknown, unknown, unknown, unknown, unknown]

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false

/** The method of the class takes the arguments of the overload: a function compared with a function, one way */
type Takes<IMPL_PARAMETERS, PUBLIC_PARAMETERS> = IMPL_PARAMETERS extends readonly unknown[]
    ? PUBLIC_PARAMETERS extends readonly unknown[]
        ? ((...args: IMPL_PARAMETERS) => void) extends (...args: PUBLIC_PARAMETERS) => void
            ? true
            : false
        : false
    : false

/**
 * What the class returns serves what the state returns: anything, where the state returns `any` or `unknown`; a class of
 * a statement, where the state returns its next state, which the list of states below checks (a method of a base
 * returns the base), asked first because comparing the class with a state by structure would be the costliest
 * question here; an object of the library as the library sees it, with its `[impl]`, which its public type hides
 * (src/CONVENTIONS.md §2.8): its methods are typed with the class, so only its marks are compared, which the public type
 * has too; otherwise the same type or a narrower one, or a wider one, which is the class erasing what only the state
 * knows (the rows of an execution as `unknown`)
 */
type ReturnServes<IMPL_RETURN, PUBLIC_RETURN> = unknown extends PUBLIC_RETURN
    ? true
    : [IMPL_RETURN] extends [AbstractQueryBuilder<any>]
      ? PUBLIC_RETURN extends PromiseLike<unknown>
          ? false
          : PUBLIC_RETURN extends object
            ? true
            : false
      : [IMPL_RETURN] extends [HasImpl<unknown>]
        ? [PUBLIC_RETURN] extends [Marks<IMPL_RETURN>]
            ? true
            : false
        : [IMPL_RETURN] extends [PUBLIC_RETURN]
          ? true
          : [PUBLIC_RETURN] extends [IMPL_RETURN]
            ? true
            : false

/** The marks of an object of the library (its symbol keys but `[impl]`), which say its role to its public type too */
type Marks<T> = { [K in keyof T as K extends symbol ? (K extends typeof impl ? never : K) : never]: T[K] }

/** Some overload of the class serves the overload of the state; RETURNS also compares what they return */
type SomeServes<IMPL_OVERLOADS, PUBLIC_OVERLOAD, RETURNS extends boolean> = PUBLIC_OVERLOAD extends [infer PUBLIC_PARAMETERS, infer PUBLIC_RETURN]
    ? true extends (
          IMPL_OVERLOADS extends [infer IMPL_PARAMETERS, infer IMPL_RETURN]
              ? Takes<IMPL_PARAMETERS, PUBLIC_PARAMETERS> extends true
                  ? RETURNS extends true
                      ? ReturnServes<IMPL_RETURN, PUBLIC_RETURN>
                      : true
                  : false
              : never
      )
        ? true
        : false
    : never

/** Each overload of the state is served by some overload of the class, compared overload by overload */
type ServesEach<IMPL_OVERLOADS, PUBLIC_OVERLOADS, RETURNS extends boolean> = false extends (
    PUBLIC_OVERLOADS extends unknown ? SomeServes<IMPL_OVERLOADS, PUBLIC_OVERLOADS, RETURNS> : never
)
    ? false
    : true

type MethodProblem<K extends string, IMPL_MEMBER, PUBLIC_MEMBER extends AnyFunction> = [Overloads<PUBLIC_MEMBER>] extends [never]
    ? `${K}: the overloads of the interface can't be read`
    : false extends Overloads<PUBLIC_MEMBER>['upTo8']
      ? `${K}: more overloads than this comparison reads`
      : [IMPL_MEMBER] extends [AnyFunction]
        ? [Overloads<IMPL_MEMBER>] extends [never]
            ? `${K}: the overloads of the class can't be read`
            : ServesEach<Overloads<IMPL_MEMBER>['overloads'], Overloads<PUBLIC_MEMBER>['overloads'], true> extends true
              ? never
              : ServesEach<Overloads<IMPL_MEMBER>['overloads'], Overloads<PUBLIC_MEMBER>['overloads'], false> extends false
                ? `${K}: accepts less than the interface`
                : `${K}: returns another type than the interface`
        : `${K}: not a method in the class`

/**
 * A member the state turns into a compile error is not offered: there is nothing to serve. A compile error is an
 * object whose every property, named by its message, is never
 */
type IsCompileError<M> = M extends AnyFunction
    ? false
    : M extends object
      ? [keyof M] extends [never]
          ? false
          : [M[keyof M]] extends [never]
            ? keyof M extends string
                ? true
                : false
            : false
      : false

type Problems<PUBLIC, IMPL> = {
    [K in keyof PUBLIC]-?: IsCompileError<PUBLIC[K]> extends true
        ? never
        : K extends keyof IMPL
          ? 0 extends 1 & PUBLIC[K]
              ? never
              : [Extract<PUBLIC[K], AnyFunction>] extends [never]
                ? [IMPL[K]] extends [PUBLIC[K]]
                    ? never
                    : `${K & string}: of another type in the class`
                : MethodProblem<K & string, IMPL[K], Extract<PUBLIC[K], AnyFunction>>
          : `${K & string}: missing in the class`
}[keyof PUBLIC]

/** true, or the members of the state the class doesn't serve */
type ServesState<PUBLIC, IMPL> = [Problems<PUBLIC, IMPL>] extends [never] ? true : Problems<PUBLIC, IMPL>

function servesState<_T extends true>(): void {}

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

class TCustomer extends Table<DBConnection, 'TCustomer'> {
    id = this.autogeneratedPrimaryKey('id', 'int')
    name = this.column('name', 'string')
    companyId = this.column('company_id', 'int')
    constructor() {
        super('customer')
    }
}

class TCompany extends Table<DBConnection, 'TCompany'> {
    id = this.autogeneratedPrimaryKey('id', 'int')
    name = this.column('name', 'string')
    constructor() {
        super('company')
    }
}

class TEvent extends Table<DBConnection, 'TEvent'> {
    id = this.autogeneratedPrimaryKey('id', 'int')
    note = this.optionalColumn('note', 'string')
    constructor() {
        super('event')
    }
}

export function statementsServeTheirStates(): void {
    const connection = new DBConnection(new NoopQueryRunner())
    const tCustomer = new TCustomer()
    const tCompany = new TCompany()
    const tCompanyForLeftJoin = tCompany.forUseInLeftJoin()

    // The delete serves every state of its interfaces
    {
        servesState<ServesState<DeleteExpression<any, any, any, any>, DeleteQueryBuilder>>()
        servesState<ServesState<ExecutableDelete<any, any>, DeleteQueryBuilder>>()
        servesState<ServesState<ComposableCustomizableExecutableDelete<any, any, any, any>, DeleteQueryBuilder>>()
        servesState<ServesState<ExecutableDeleteReturning<any, any, any, any>, DeleteQueryBuilder>>()
        servesState<ServesState<CustomizableExecutableDeleteProjectableAsNullable<any, any, any>, DeleteQueryBuilder>>()

        const started = connection.deleteFrom(tCustomer)
        const withoutWhere = connection.deleteAllowingNoWhereFrom(tCustomer)
        servesState<ServesState<typeof started, DeleteQueryBuilder>>()
        servesState<ServesState<typeof withoutWhere, DeleteQueryBuilder>>()
        const withUsing = started.using(tCompany)
        servesState<ServesState<typeof withUsing, DeleteQueryBuilder>>()
        const withJoin = withUsing.leftJoin(tCompanyForLeftJoin)
        servesState<ServesState<typeof withJoin, DeleteQueryBuilder>>()
        const withOn = withJoin.on(tCompanyForLeftJoin.id.equals(tCustomer.companyId))
        servesState<ServesState<typeof withOn, DeleteQueryBuilder>>()
        const withWhere = withOn.where(tCustomer.id.equals(1))
        servesState<ServesState<typeof withWhere, DeleteQueryBuilder>>()
        const returning = withWhere.returning({ id: tCustomer.id, name: tCustomer.name })
        servesState<ServesState<typeof returning, DeleteQueryBuilder>>()
        const returningOne = withWhere.returningOneColumn(tCustomer.id)
        servesState<ServesState<typeof returningOne, DeleteQueryBuilder>>()
        const customized = returning.customizeQuery({ afterQuery: connection.rawFragment`for update` })
        servesState<ServesState<typeof customized, DeleteQueryBuilder>>()
    }

    // The update serves every state of its interfaces
    {
        servesState<ServesState<UpdateExpression<any, any, any, any, any, any>, UpdateQueryBuilder>>()
        servesState<ServesState<ExecutableUpdate<any, any>, UpdateQueryBuilder>>()
        servesState<ServesState<ExecutableUpdateReturning<any, any, any, any>, UpdateQueryBuilder>>()
        servesState<ServesState<CustomizableExecutableUpdateReturning<any, any, any, any>, UpdateQueryBuilder>>()
        servesState<ServesState<CustomizableExecutableUpdateProjectableAsNullable<any, any, any>, UpdateQueryBuilder>>()

        const started = connection.update(tCustomer)
        servesState<ServesState<typeof started, UpdateQueryBuilder>>()
        const withoutWhere = connection.updateAllowingNoWhere(tCustomer)
        servesState<ServesState<typeof withoutWhere, UpdateQueryBuilder>>()
        const shaped = started.shapedAs({ customerName: 'name' })
        servesState<ServesState<typeof shaped, UpdateQueryBuilder>>()
        const withSets = started.set({ name: 'Ann' })
        servesState<ServesState<typeof withSets, UpdateQueryBuilder>>()
        const withFrom = withSets.from(tCompany)
        servesState<ServesState<typeof withFrom, UpdateQueryBuilder>>()
        const withJoin = withFrom.leftJoin(tCompanyForLeftJoin)
        servesState<ServesState<typeof withJoin, UpdateQueryBuilder>>()
        const withOn = withJoin.on(tCompanyForLeftJoin.id.equals(tCustomer.companyId))
        servesState<ServesState<typeof withOn, UpdateQueryBuilder>>()
        const withWhere = withOn.where(tCustomer.id.equals(1))
        servesState<ServesState<typeof withWhere, UpdateQueryBuilder>>()
        const returning = withWhere.returning({ id: tCustomer.id, name: tCustomer.name })
        servesState<ServesState<typeof returning, UpdateQueryBuilder>>()
        const returningOne = withWhere.returningOneColumn(tCustomer.id)
        servesState<ServesState<typeof returningOne, UpdateQueryBuilder>>()
        const customized = returning.customizeQuery({ afterQuery: connection.rawFragment`for update` })
        servesState<ServesState<typeof customized, UpdateQueryBuilder>>()
    }

    // The select serves every state of its interfaces
    {
        servesState<ServesState<SelectExpression<any, any, any, any, any>, SelectQueryBuilder>>()
        servesState<ServesState<SubSelectExpression<any, any>, SelectQueryBuilder>>()
        servesState<ServesState<ConnectByExpression<any, any, any, any, any>, SelectQueryBuilder>>()
        servesState<
            ServesState<Omit<CompoundSelectExpression<any, any, any, any>, 'where' | 'select' | 'join' | 'groupBy' | 'having'>, CompoundSelectQueryBuilder>
        >()

        const started = connection.selectFrom(tCustomer)
        servesState<ServesState<typeof started, SelectQueryBuilder>>()
        const distinct = connection.selectDistinctFrom(tCustomer)
        servesState<ServesState<typeof distinct, SelectQueryBuilder>>()
        const noTable = connection.selectFromNoTable()
        servesState<ServesState<typeof noTable, SelectQueryBuilder>>()
        const subSelect = connection.subSelectUsing(tCompany)
        servesState<ServesState<typeof subSelect, SelectQueryBuilder>>()
        const withJoin = started.leftJoin(tCompanyForLeftJoin)
        servesState<ServesState<typeof withJoin, SelectQueryBuilder>>()
        const withOn = withJoin.on(tCompanyForLeftJoin.id.equals(tCustomer.companyId))
        servesState<ServesState<typeof withOn, SelectQueryBuilder>>()
        const withWhere = withOn.where(tCustomer.id.greaterThan(1))
        servesState<ServesState<typeof withWhere, SelectQueryBuilder>>()
        const withColumns = withWhere.select({ id: tCustomer.id, name: tCustomer.name, companyName: tCompanyForLeftJoin.name })
        servesState<ServesState<typeof withColumns, SelectQueryBuilder>>()
        const grouped = started.select({ companyId: tCustomer.companyId, customers: connection.countAll() }).groupBy('companyId')
        servesState<ServesState<typeof grouped, SelectQueryBuilder>>()
        const withHaving = grouped.having(connection.countAll().greaterThan(1))
        servesState<ServesState<typeof withHaving, SelectQueryBuilder>>()
        const ordered = withColumns.orderBy('name')
        servesState<ServesState<typeof ordered, SelectQueryBuilder>>()
        const paged = ordered.limit(10).offset(20)
        servesState<ServesState<typeof paged, SelectQueryBuilder>>()
        const oneColumn = started.selectOneColumn(tCustomer.name)
        servesState<ServesState<typeof oneColumn, SelectQueryBuilder>>()
        const counted = started.selectCountAll()
        servesState<ServesState<typeof counted, SelectQueryBuilder>>()
        const customized = withColumns.customizeQuery({ afterQuery: connection.rawFragment`for update` })
        servesState<ServesState<typeof customized, SelectQueryBuilder>>()

        const customers = started.select({ id: tCustomer.id, name: tCustomer.name })
        const compound = customers.union(connection.selectFrom(tCompany).select({ id: tCompany.id, name: tCompany.name }))
        servesState<ServesState<typeof compound, CompoundSelectQueryBuilder>>()
        const compoundOrdered = compound.orderBy('name').limit(5)
        servesState<ServesState<typeof compoundOrdered, CompoundSelectQueryBuilder>>()
    }

    // The insert serves every state of its interfaces
    {
        servesState<ServesState<InsertExpression<any, any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<ExecutableInsertReturningLastInsertedId<any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<ExecutableInsert<any, any>, InsertQueryBuilder>>()
        servesState<ServesState<CustomizableExecutableMultipleInsert<any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<CustomizableExecutableInsertFromSelect<any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<CustomizableExecutableInsertReturningLastInsertedId<any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<CustomizableExecutableSimpleInsert<any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<ComposableCustomizableExecutableInsert<any, any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<ExecutableInsertReturning<any, any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<CustomizableExecutableInsert<any, any>, InsertQueryBuilder>>()
        servesState<ServesState<OnConflictDoMultipleInsert<any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<InsertOnConflictSetsExpression<any, any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<ShapedInsertOnConflictSetsExpression<any, any, any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<OnConflictOnColumnWhere<any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<CustomizableExecutableInsertFromSelectOnConflict<any, any>, InsertQueryBuilder>>()
        servesState<ServesState<CustomizableExecutableSimpleInsertOnConflict<any, any>, InsertQueryBuilder>>()
        servesState<ServesState<CustomizableExecutableInsertDefaultValues<any, any>, InsertQueryBuilder>>()
        servesState<ServesState<OnConflictDoSimpleInsert<any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<CustomizableExecutableMultipleInsertOnConflict<any, any>, InsertQueryBuilder>>()
        servesState<ServesState<CustomizableExecutableInsertFromSelectOnConflictOptional<any, any>, InsertQueryBuilder>>()
        servesState<ServesState<CustomizableExecutableSimpleInsertOnConflictOptional<any, any>, InsertQueryBuilder>>()
        servesState<ServesState<CustomizableExecutableMultipleInsertOnConflictOptional<any, any>, InsertQueryBuilder>>()
        servesState<ServesState<ComposableCustomizableExecutableInsertProjectableAsNullable<any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<ComposableCustomizableExecutableInsertOptionalProjectableAsNullable<any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<OnConflictDoInsertFromSelect<any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<InsertValuesExpression<any, any, any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<InsertRowsExpression<any, any, any, any, any>, InsertQueryBuilder>>()
        servesState<ServesState<OnConflictDoUpdateWhere<any, any, any>, InsertQueryBuilder>>()

        const started = connection.insertInto(tCustomer)
        servesState<ServesState<typeof started, InsertQueryBuilder>>()
        const shaped = started.shapedAs({ customerName: 'name', company: 'companyId' })
        servesState<ServesState<typeof shaped, InsertQueryBuilder>>()
        const withSets = started.set({ name: 'Ann', companyId: 1 })
        servesState<ServesState<typeof withSets, InsertQueryBuilder>>()
        const withValues = started.values({ name: 'Ann', companyId: 1 })
        servesState<ServesState<typeof withValues, InsertQueryBuilder>>()
        const withRows = started.values([
            { name: 'Ann', companyId: 1 },
            { name: 'Bob', companyId: 2 },
        ])
        servesState<ServesState<typeof withRows, InsertQueryBuilder>>()
        const forAll = withRows.setForAll({ companyId: 3 })
        servesState<ServesState<typeof forAll, InsertQueryBuilder>>()
        const defaults = connection.insertInto(new TEvent()).defaultValues()
        servesState<ServesState<typeof defaults, InsertQueryBuilder>>()
        const fromSelect = started.from(connection.selectFrom(tCustomer).select({ name: tCustomer.name, companyId: tCustomer.companyId }))
        servesState<ServesState<typeof fromSelect, InsertQueryBuilder>>()
        const lastId = withValues.returningLastInsertedId()
        servesState<ServesState<typeof lastId, InsertQueryBuilder>>()
        const returning = withValues.returning({ id: tCustomer.id, name: tCustomer.name })
        servesState<ServesState<typeof returning, InsertQueryBuilder>>()
        const returningOne = withValues.returningOneColumn(tCustomer.id)
        servesState<ServesState<typeof returningOne, InsertQueryBuilder>>()
        const doNothing = withValues.onConflictDoNothing()
        servesState<ServesState<typeof doNothing, InsertQueryBuilder>>()
        const onColumn = withValues.onConflictOn(tCustomer.name)
        servesState<ServesState<typeof onColumn, InsertQueryBuilder>>()
        const onColumnWhere = onColumn.where(tCustomer.companyId.equals(1))
        servesState<ServesState<typeof onColumnWhere, InsertQueryBuilder>>()
        const doUpdate = onColumn.doUpdateSet({ companyId: 2 })
        servesState<ServesState<typeof doUpdate, InsertQueryBuilder>>()
        const doUpdateWhere = doUpdate.where(tCustomer.companyId.equals(1))
        servesState<ServesState<typeof doUpdateWhere, InsertQueryBuilder>>()
        const customized = returning.customizeQuery({ afterQuery: connection.rawFragment`returning *` })
        servesState<ServesState<typeof customized, InsertQueryBuilder>>()
    }

    // The comparison finds each problem it is for
    {
        type DeleteState = DeleteExpression<any, any, any, any>
        type NarrowerWhere = Omit<DeleteQueryBuilder, 'where'> & {
            where(condition: LogicalValueSourceLike<any, any> & { readonly narrower: true }): DeleteQueryBuilder
        }
        // @ts-expect-error a where that takes less than the state: a method is bivariant, so it is compared one way
        servesState<ServesState<DeleteState, NarrowerWhere>>()
        // @ts-expect-error a member of the state missing in the class
        servesState<ServesState<DeleteState, Omit<DeleteQueryBuilder, 'where'>>>()

        interface Overloaded {
            run(value: string): void
            run(value: number): void
        }
        servesState<ServesState<Overloaded, { run(value: string | number): void }>>()
        // @ts-expect-error an overload of the state the method of the class doesn't take
        servesState<ServesState<Overloaded, { run(value: string): void }>>()

        servesState<ServesState<{ readonly name: string }, { name: 'a' }>>()
        // @ts-expect-error a member that isn't a method, of another type in the class
        servesState<ServesState<{ readonly name: string }, { name: number }>>()

        servesState<ServesState<{ run: any }, { run(value: string): void }>>()
        // @ts-expect-error a member that is any in the state is still required in the class
        servesState<ServesState<{ run: any }, {}>>()

        servesState<ServesState<{ readonly options: { a: string } }, { options: { a: 'x' } }>>()
        // @ts-expect-error a member that is an object, of another type in the class
        servesState<ServesState<{ readonly options: { a: string } }, { options: { a: number } }>>()

        servesState<ServesState<{ run: CompileError<'run is not available here'> }, {}>>()
        // @ts-expect-error a member that is an object of never only in part is not a compile error, and is required
        servesState<ServesState<{ run: { readonly message: never; readonly other: string } }, {}>>()

        type WhereReturning<RETURN> = Omit<DeleteQueryBuilder, 'where'> & { where(condition: LogicalValueSourceLike<any, any>): RETURN }
        servesState<ServesState<DeleteState, WhereReturning<DeleteQueryBuilder>>>()
        // @ts-expect-error a method that returns, for the next state, something that isn't a class of a statement
        servesState<ServesState<DeleteState, WhereReturning<string>>>()
        // Its parameters are the same, so the problem is its return
        servesState<Same<ServesState<DeleteState, WhereReturning<string>>, 'where: returns another type than the interface'>>()

        interface Generic {
            run(value: string): number
            run<T extends number>(value: T): T
        }
        servesState<ServesState<Generic, { run(value: string): number; run(value: number): number }>>()
        // @ts-expect-error a generic overload doesn't hide the return of the others
        servesState<ServesState<Generic, { run(value: string): string; run(value: number): number }>>()
        // @ts-expect-error the return of a generic overload is compared, with its type parameter at its constraint
        servesState<ServesState<Generic, { run(value: string): number; run(value: number): string }>>()

        servesState<ServesState<{ run(): Promise<number> }, { run(): Promise<unknown> }>>()
        // @ts-expect-error a method that returns another type than the state
        servesState<ServesState<{ run(): Promise<number> }, { run(): Promise<string> }>>()

        servesState<ServesState<{ value(): typeof tCustomer.name }, { value(): NodeValueSource }>>()
        // @ts-expect-error an object of the library of another role than the one the state returns
        servesState<ServesState<{ value(): TCompany }, { value(): NodeValueSource }>>()

        interface Eight {
            run(value: 1): void
            run(value: 2): void
            run(value: 3): void
            run(value: 4): void
            run(value: 5): void
            run(value: 6): void
            run(value: 7): void
            run(value: 8): void
        }
        servesState<ServesState<Eight, { run(value: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9): void }>>()
        interface Nine {
            run(value: 1): void
            run(value: 2): void
            run(value: 3): void
            run(value: 4): void
            run(value: 5): void
            run(value: 6): void
            run(value: 7): void
            run(value: 8): void
            run(value: 9): void
        }
        // @ts-expect-error more overloads than the comparison reads
        servesState<ServesState<Nine, { run(value: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9): void }>>()
        interface NineWithTheFirstTwoRelated {
            run(value: 'a'): void
            run(value: string): void
            run(value: 3): void
            run(value: 4): void
            run(value: 5): void
            run(value: 6): void
            run(value: 7): void
            run(value: 8): void
            run(value: 9): void
        }
        // @ts-expect-error more overloads than the comparison reads, the first two related (a bivariant comparison misses it)
        servesState<ServesState<NineWithTheFirstTwoRelated, { run(value: string | 3 | 4 | 5 | 6 | 7 | 8 | 9): void }>>()
        interface NineWithTheFirstTwoOfTheSameParameters {
            run(value: 1): void
            run(value: 1): string
            run(value: 3): void
            run(value: 4): void
            run(value: 5): void
            run(value: 6): void
            run(value: 7): void
            run(value: 8): void
            run(value: 9): void
        }
        // @ts-expect-error more overloads than the comparison reads, the first two of the same parameters
        servesState<ServesState<NineWithTheFirstTwoOfTheSameParameters, { run(value: 1 | 3 | 4 | 5 | 6 | 7 | 8 | 9): string | void }>>()
    }
}
