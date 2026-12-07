// The class of each statement serves every state of the interfaces of that statement: what a state offers, the class
// has, and it accepts at least what the state accepts. The class doesn't `implements` them (a state turns the members it
// doesn't allow into compile errors, and with `any` arguments the class would have to return `any`); this module is
// what checks it, when the compiler checks src/ (`bun run validate`), never run: in two levels, every interface in its
// instantiation with `any`, where every gate gives its member, and the concrete states a query goes through, taken
// from the API a user calls. A member is served when the class has it and, for a method, when each overload of the
// state passes its arguments to the method of the class: the parameters are compared one way only (a method compared
// with a method is bivariant, which would let a narrower parameter pass). A member that is `any` in a state (a gate
// with `any` arguments gives `any`) must be in the class, and its parameters are checked by the concrete states. It doesn't see a parameter the class makes
// required where the state has it optional: TypeScript doesn't compare the optionality of parameters.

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
import type { DeleteQueryBuilder } from '../queryBuilders/DeleteQueryBuilder.js'
import type { InsertQueryBuilder } from '../queryBuilders/InsertQueryBuilder.js'
import type { CompoundSelectQueryBuilder, SelectQueryBuilder } from '../queryBuilders/SelectQueryBuilder.js'
import type { UpdateQueryBuilder } from '../queryBuilders/UpdateQueryBuilder.js'
import { NoopQueryRunner } from '../queryRunners/NoopQueryRunner.js'
import { Table } from '../tables/Table.js'
import type { LogicalValueSourceLike } from '../typeSystem/base.js'

type AnyFunction = (...args: any) => any

/**
 * The parameters of each overload of a member, up to 8, the first one repeated when there are fewer (TypeScript infers
 * the last overloads of the member on the last signatures of the pattern, and the first one on the others), and the
 * overloads rebuilt from them, to see that none was left out
 */
type OverloadParameters<F> = F extends {
    (...args: infer A1): any
    (...args: infer A2): any
    (...args: infer A3): any
    (...args: infer A4): any
    (...args: infer A5): any
    (...args: infer A6): any
    (...args: infer A7): any
    (...args: infer A8): any
}
    ? [
          {
              (...args: A1): any
              (...args: A2): any
              (...args: A3): any
              (...args: A4): any
              (...args: A5): any
              (...args: A6): any
              (...args: A7): any
              (...args: A8): any
          },
          A1 | A2 | A3 | A4 | A5 | A6 | A7 | A8,
      ]
    : never

/** The method of the class takes the arguments of the overload: a function compared with a function, one way */
type Takes<IMPL_PARAMETERS extends readonly unknown[], PUBLIC_PARAMETERS extends readonly unknown[]> = ((...args: IMPL_PARAMETERS) => void) extends (
    ...args: PUBLIC_PARAMETERS
) => void
    ? true
    : false

/** Each overload of the state is taken by some overload of the class, compared overload by overload */
type TakesEach<IMPL_PARAMETERS extends readonly unknown[], PUBLIC_PARAMETERS extends readonly unknown[]> = PUBLIC_PARAMETERS extends unknown
    ? (IMPL_PARAMETERS extends unknown ? Takes<IMPL_PARAMETERS, PUBLIC_PARAMETERS> : never) extends false
        ? false
        : true
    : never

type MethodProblem<K extends string, IMPL_MEMBER, PUBLIC_MEMBER extends AnyFunction> =
    OverloadParameters<PUBLIC_MEMBER> extends [infer REBUILT, infer PUBLIC_PARAMETERS extends readonly unknown[]]
        ? [REBUILT] extends [PUBLIC_MEMBER]
            ? IMPL_MEMBER extends AnyFunction
                ? OverloadParameters<IMPL_MEMBER> extends [unknown, infer IMPL_PARAMETERS extends readonly unknown[]]
                    ? false extends TakesEach<IMPL_PARAMETERS, PUBLIC_PARAMETERS>
                        ? `${K}: accepts less than the interface`
                        : never
                    : `${K}: the overloads of the class can't be read`
                : `${K}: not a method in the class`
            : `${K}: more overloads than this comparison reads`
        : `${K}: the overloads of the interface can't be read`

/** A member the state turns into a compile error is not offered: there is nothing to serve */
type IsCompileError<M> = M extends AnyFunction ? false : M extends object ? (keyof M extends string ? true : false) : false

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
        servesState<ServesState<typeof started, DeleteQueryBuilder>>()
        const withoutWhere = connection.deleteAllowingNoWhereFrom(tCustomer)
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
        type NarrowerWhere = Omit<DeleteQueryBuilder, 'where'> & {
            where(condition: LogicalValueSourceLike<any, any> & { readonly narrower: true }): DeleteQueryBuilder
        }
        // @ts-expect-error a where that takes less than the state: a method is bivariant, so it is compared one way
        servesState<ServesState<DeleteExpression<any, any, any, any>, NarrowerWhere>>()
        // @ts-expect-error a member of the state missing in the class
        servesState<ServesState<DeleteExpression<any, any, any, any>, Omit<DeleteQueryBuilder, 'where'>>>()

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
    }
}
