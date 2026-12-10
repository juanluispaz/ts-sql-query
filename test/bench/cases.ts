// The cases of the bench. Each one has a stable name (the key of the baseline): rename one only on purpose, since its
// history in the baseline is lost. setup() prepares what the case needs and returns the operation that is measured.

import type { DynamicCondition } from '#ts-sql-query'
import {
    createConnection,
    createMssqlPoolConnection,
    createMySql2PoolConnection,
    createMySqlConnection,
    createOracleConnection,
    createPgPoolConnection,
    createSqliteConnection,
    TCustomerOf,
    tCompany,
    tCustomer,
    tMySqlCustomer,
    tOracleCompany,
    tOracleCustomer,
    tOrder,
    tSqliteCompany,
    tSqliteCustomer,
    tSqlServerCustomer,
} from './schema.js'

export interface BenchCase {
    /** Stable name, `<group>.<what>` */
    readonly name: string
    readonly description: string
    /** Whether the operation returns a promise, awaited on each iteration */
    readonly async: boolean
    /** Why the case can't run in this runtime, when it can't */
    readonly skipReason?: () => string | undefined
    readonly setup: () => () => unknown
    /**
     * A retain.* case: instead of time and allocation, the bytes of the heap still alive after a full collection, per
     * operation, over `ops` operations; the run fails when they exceed `maxBytesPerOp`
     */
    readonly retain?: { readonly ops: number; readonly maxBytesPerOp: number } | undefined
}

const ROWS = 100

/** The operations of a retain.* case, and the bytes each one may leave alive (the noise of the heap is below 2 B) */
const RETAIN = { ops: 50_000, maxBytesPerOp: 16 } as const

const oneCustomer = { id: 10, firstName: 'John', lastName: 'Smith', email: null }

const temporalMissing = () => (typeof Temporal === 'undefined' ? 'the runtime has no global Temporal' : undefined)

function dateAt(i: number): Date {
    return new Date(Date.UTC(2024, 0, 1 + (i % 365), i % 24, i % 60, i % 60, i % 1000))
}

function pad(n: number, width = 2): string {
    return String(n).padStart(width, '0')
}

function localDateText(i: number): string {
    return '2024-' + pad(1 + (i % 12)) + '-' + pad(1 + (i % 28))
}

function localDateTimeText(i: number): string {
    return localDateText(i) + ' ' + pad(i % 24) + ':' + pad(i % 60) + ':' + pad(i % 60) + '.' + pad(i % 1000, 3) + '456'
}

function decimalText(i: number): string {
    return String(1000 + i * 37) + '.' + pad(i % 100)
}

export const cases: readonly BenchCase[] = [
    {
        name: 'build.select-simple',
        description: 'select of 4 columns with a where of 2 conditions and an order by',
        async: false,
        setup() {
            const conn = createConnection()
            return () => {
                const query = conn
                    .selectFrom(tCustomer)
                    .where(tCustomer.companyId.equals(10))
                    .where(tCustomer.lastName.startsWith('Sm'))
                    .select({
                        id: tCustomer.id,
                        firstName: tCustomer.firstName,
                        lastName: tCustomer.lastName,
                        email: tCustomer.email,
                    })
                    .orderBy('lastName')
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.select-joins',
        description: 'select with an inner join and a left join, 6 columns, where and order by',
        async: false,
        setup() {
            const conn = createConnection()
            const parent = tCompany.forUseInLeftJoinAs('parent')
            return () => {
                const query = conn
                    .selectFrom(tCustomer)
                    .innerJoin(tCompany)
                    .on(tCompany.id.equals(tCustomer.companyId))
                    .leftJoin(parent)
                    .on(parent.id.equals(tCompany.parentId))
                    .where(tCompany.country.equals('ES'))
                    .select({
                        id: tCustomer.id,
                        firstName: tCustomer.firstName,
                        lastName: tCustomer.lastName,
                        companyName: tCompany.name,
                        parentId: parent.id,
                        parentName: parent.name,
                    })
                    .orderBy('companyName')
                    .orderBy('lastName')
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.select-nested-projection',
        description: 'select with joins and a projection of objects nested 3 levels deep',
        async: false,
        setup() {
            const conn = createConnection()
            const parent = tCompany.forUseInLeftJoinAs('parent')
            return () => {
                const query = conn
                    .selectFrom(tCustomer)
                    .innerJoin(tCompany)
                    .on(tCompany.id.equals(tCustomer.companyId))
                    .leftJoin(parent)
                    .on(parent.id.equals(tCompany.parentId))
                    .where(tCustomer.id.greaterThan(3))
                    .select({
                        id: tCustomer.id,
                        name: {
                            first: tCustomer.firstName,
                            last: tCustomer.lastName,
                        },
                        company: {
                            id: tCompany.id,
                            name: tCompany.name,
                            parent: {
                                id: parent.id,
                                name: parent.name,
                            },
                        },
                    })
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.with-left-join-objects',
        description: 'creates a with of a select with a left join and nested objects, and builds a select that reads its objects',
        async: false,
        setup() {
            const conn = createConnection()
            const parent = tCompany.forUseInLeftJoinAs('parent')
            return () => {
                const w = conn
                    .selectFrom(tCustomer)
                    .innerJoin(tCompany)
                    .on(tCompany.id.equals(tCustomer.companyId))
                    .leftJoin(parent)
                    .on(parent.id.equals(tCompany.parentId))
                    .select({
                        id: tCustomer.id,
                        name: { first: tCustomer.firstName, last: tCustomer.lastName },
                        company: { id: tCompany.id, name: tCompany.name, parent: { id: parent.id, name: parent.name } },
                    })
                    .forUseInQueryAs('w')
                const query = conn.selectFrom(w).select({ id: w.id, company: w.company, x: { first: w.name.first, parentName: w.company.parent.name } })
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.compound-union',
        description: 'union of two selects of 3 columns, ordered and limited',
        async: false,
        setup() {
            const conn = createConnection()
            return () => {
                const customers = conn
                    .selectFrom(tCustomer)
                    .where(tCustomer.companyId.equals(1))
                    .select({ id: tCustomer.id, name: tCustomer.firstName, kind: conn.const('customer', 'string') })
                const companies = conn
                    .selectFrom(tCompany)
                    .where(tCompany.country.equals('ES'))
                    .select({ id: tCompany.id, name: tCompany.name, kind: conn.const('company', 'string') })
                const query = customers.union(companies).orderBy('name').limit(50)
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.insert-many',
        description: 'insert of 20 rows of 7 columns',
        async: false,
        setup() {
            const conn = createConnection()
            const rows = Array.from({ length: 20 }, (_, i) => ({
                firstName: 'First' + i,
                lastName: 'Last' + i,
                email: i % 3 === 0 ? null : 'user' + i + '@example.com',
                birthday: dateAt(i),
                registeredAt: dateAt(i + 7),
                balance: decimalText(i),
                companyId: i % 5,
            }))
            return () => {
                const query = conn.insertInto(tCustomer).values(rows)
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.insert-many-shaped',
        description: 'insert of 100 rows of 7 columns with shapedAs, two of them in a group',
        async: false,
        setup() {
            const conn = createConnection()
            const shape = {
                name: { first: 'firstName', last: 'lastName' },
                email: 'email',
                birthday: 'birthday',
                registeredAt: 'registeredAt',
                balance: 'balance',
                companyId: 'companyId',
            } as const
            const rows = Array.from({ length: ROWS }, (_, i) => ({
                name: { first: 'First' + i, last: 'Last' + i },
                email: i % 3 === 0 ? null : 'user' + i + '@example.com',
                birthday: dateAt(i),
                registeredAt: dateAt(i + 7),
                balance: decimalText(i),
                companyId: i % 5,
            }))
            return () => {
                const query = conn.insertInto(tCustomer).shapedAs(shape).values(rows)
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.update-set-variants',
        description: 'update with set, setIfValue, setIfNotSet and ignoreIfSet',
        async: false,
        setup() {
            const conn = createConnection()
            const changes: { email?: string | null; companyId?: number | null } = { email: 'john@example.com', companyId: null }
            const birthday = dateAt(3)
            return () => {
                const query = conn
                    .update(tCustomer)
                    .set({ firstName: 'John', lastName: 'Smith', birthday })
                    .setIfValue(changes)
                    .setIfNotSet({ balance: '0.00' })
                    .ignoreIfSet('birthday')
                    .where(tCustomer.id.equals(10))
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.mysql-update',
        description: 'update of 4 columns with a where on MySQL, whose set is checked for assignments that read each other',
        async: false,
        setup() {
            const conn = createMySqlConnection()
            return () => {
                const query = conn
                    .update(tMySqlCustomer)
                    .set({ firstName: 'John', lastName: 'Smith', email: 'john@example.com', companyId: 3 })
                    .where(tMySqlCustomer.id.equals(10))
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.mysql-update-reading-columns',
        description:
            'update of 4 columns on MySQL, 3 of them computed from the column they write: the set is analysed for assignments that read each other, and none does',
        async: false,
        setup() {
            const conn = createMySqlConnection()
            return () => {
                const query = conn
                    .update(tMySqlCustomer)
                    .set({
                        firstName: tMySqlCustomer.firstName.concat(' Jr'),
                        lastName: tMySqlCustomer.lastName.trim(),
                        email: 'john@example.com',
                        companyId: tMySqlCustomer.companyId.add(1),
                    })
                    .where(tMySqlCustomer.id.equals(10))
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.sqlite-select-joins',
        description: 'select on SQLite with an inner join, comparisons of boolean columns, a concat and a valueWhenNull',
        async: false,
        setup() {
            const conn = createSqliteConnection()
            return () => {
                const query = conn
                    .selectFrom(tSqliteCustomer)
                    .innerJoin(tSqliteCompany)
                    .on(tSqliteCompany.id.equals(tSqliteCustomer.companyId))
                    .where(tSqliteCustomer.isActive.equals(true))
                    .where(tSqliteCustomer.isVip.notEquals(tSqliteCompany.isPartner))
                    .where(tSqliteCustomer.lastName.startsWith('Sm'))
                    .select({
                        id: tSqliteCustomer.id,
                        name: tSqliteCustomer.firstName.concat(' ').concat(tSqliteCustomer.lastName),
                        email: tSqliteCustomer.email.valueWhenNull(''),
                        isVip: tSqliteCustomer.isVip,
                        companyName: tSqliteCompany.name,
                    })
                    .orderBy('name')
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.oracle-select-joins',
        description: 'select on Oracle with an inner join, comparisons of boolean columns, a concat and a valueWhenNull',
        async: false,
        setup() {
            const conn = createOracleConnection()
            return () => {
                const query = conn
                    .selectFrom(tOracleCustomer)
                    .innerJoin(tOracleCompany)
                    .on(tOracleCompany.id.equals(tOracleCustomer.companyId))
                    .where(tOracleCustomer.isActive.equals(true))
                    .where(tOracleCustomer.isVip.notEquals(tOracleCompany.isPartner))
                    .where(tOracleCustomer.lastName.startsWith('Sm'))
                    .select({
                        id: tOracleCustomer.id,
                        name: tOracleCustomer.firstName.concat(' ').concat(tOracleCustomer.lastName),
                        email: tOracleCustomer.email.valueWhenNull(''),
                        isVip: tOracleCustomer.isVip,
                        companyName: tOracleCompany.name,
                    })
                    .orderBy('name')
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.group-by-having',
        description: 'select with an inner join, a group by of two columns, a having and an order by',
        async: false,
        setup() {
            const conn = createConnection()
            return () => {
                const query = conn
                    .selectFrom(tCustomer)
                    .innerJoin(tCompany)
                    .on(tCompany.id.equals(tCustomer.companyId))
                    .where(tCompany.country.equals('ES'))
                    .groupBy(tCustomer.companyId, tCompany.name)
                    .having(conn.countAll().greaterThan(1))
                    .select({
                        companyId: tCustomer.companyId,
                        companyName: tCompany.name,
                        customers: conn.countAll(),
                        lastName: conn.max(tCustomer.lastName),
                    })
                    .orderBy('companyName')
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.mysql-group-by-having',
        description: 'select on MySQL with a group by, a having and an order by',
        async: false,
        setup() {
            const conn = createMySqlConnection()
            return () => {
                const query = conn
                    .selectFrom(tMySqlCustomer)
                    .where(tMySqlCustomer.lastName.startsWith('S'))
                    .groupBy(tMySqlCustomer.lastName)
                    .having(conn.countAll().greaterThan(1))
                    .select({ lastName: tMySqlCustomer.lastName, customers: conn.countAll(), lastId: conn.max(tMySqlCustomer.id) })
                    .orderBy('lastName')
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.sqlserver-group-by-having',
        description: 'select on SQL Server with a group by, a having and an order by',
        async: false,
        setup() {
            const conn = createMssqlPoolConnection([])
            return () => {
                const query = conn
                    .selectFrom(tSqlServerCustomer)
                    .where(tSqlServerCustomer.lastName.startsWith('S'))
                    .groupBy(tSqlServerCustomer.lastName)
                    .having(conn.countAll().greaterThan(1))
                    .select({ lastName: tSqlServerCustomer.lastName, customers: conn.countAll(), lastId: conn.max(tSqlServerCustomer.id) })
                    .orderBy('lastName')
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.oracle-group-by-having',
        description: 'select on Oracle with a group by, a having and an order by',
        async: false,
        setup() {
            const conn = createOracleConnection()
            return () => {
                const query = conn
                    .selectFrom(tOracleCustomer)
                    .where(tOracleCustomer.lastName.startsWith('S'))
                    .groupBy(tOracleCustomer.lastName)
                    .having(conn.countAll().greaterThan(1))
                    .select({ lastName: tOracleCustomer.lastName, customers: conn.countAll(), lastId: conn.max(tOracleCustomer.id) })
                    .orderBy('lastName')
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.having-select',
        description: 'select whose having(columns => …) reads a column of the select inside a select: written over a derived table',
        async: false,
        setup() {
            const conn = createConnection()
            return () => {
                const query = conn
                    .selectFrom(tCustomer)
                    .groupBy(tCustomer.companyId)
                    .select({ companyId: tCustomer.companyId, customers: conn.countAll() })
                    .having((columns) => {
                        const company = conn.subSelectUsing(tCustomer).from(tCompany).where(tCompany.id.equals(columns.companyId)).selectOneColumn(tCompany.id)
                        return conn.exists(company).and(columns.customers.greaterThan(1))
                    })
                    .orderBy('companyId')
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.mysql-group-by-select',
        description: 'select on MySQL grouped by a correlated select, by its position',
        async: false,
        setup() {
            const conn = createMySqlConnection()
            const other = tMySqlCustomer.as('other')
            return () => {
                const value = conn
                    .subSelectUsing(tMySqlCustomer)
                    .from(other)
                    .where(other.id.equals(tMySqlCustomer.companyId))
                    .selectOneColumn(other.lastName)
                    .forUseAsInlineQueryValue()
                const query = conn.selectFrom(tMySqlCustomer).select({ value, customers: conn.countAll() }).groupBy('value').orderBy('value')
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.oracle-group-by-select',
        description: 'select on Oracle grouped by a correlated select, in an outer apply',
        async: false,
        setup() {
            const conn = createOracleConnection()
            return () => {
                const value = conn
                    .subSelectUsing(tOracleCustomer)
                    .from(tOracleCompany)
                    .where(tOracleCompany.id.equals(tOracleCustomer.companyId))
                    .selectOneColumn(tOracleCompany.name)
                    .forUseAsInlineQueryValue()
                const query = conn.selectFrom(tOracleCustomer).select({ value, customers: conn.countAll() }).groupBy('value').orderBy('value')
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.connection-per-query',
        description: 'a new connection for each operation, and a select of 2 columns with a condition and an order by',
        async: false,
        setup() {
            return () => {
                const conn = createConnection()
                const query = conn
                    .selectFrom(tCustomer)
                    .where(tCustomer.companyId.equals(10))
                    .select({ id: tCustomer.id, firstName: tCustomer.firstName })
                    .orderBy('firstName')
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.dynamic-condition',
        description: 'select whose where is a dynamicConditionFor filter with or, in, and 5 operators',
        async: false,
        setup() {
            const conn = createConnection()
            const fields = {
                firstName: tCustomer.firstName,
                lastName: tCustomer.lastName,
                email: tCustomer.email,
                companyId: tCustomer.companyId,
                registeredAt: tCustomer.registeredAt,
            }
            const filter: DynamicCondition<typeof fields> = {
                or: [{ firstName: { startsWithInsensitive: 'jo' } }, { lastName: { containsInsensitive: 'smi' } }],
                email: { isNotNull: true },
                companyId: { in: [1, 2, 3, 5, 8] },
                registeredAt: { lessThan: dateAt(10) },
            }
            return () => {
                const query = conn
                    .selectFrom(tCustomer)
                    .where(conn.dynamicConditionFor(fields).withValues(filter))
                    .select({ id: tCustomer.id, firstName: tCustomer.firstName, lastName: tCustomer.lastName })
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'build.dynamic-condition-extension',
        description: 'select whose where is a dynamicConditionFor filter with an extension: a rule of the filter, a nested rule in a column, or, in',
        async: false,
        setup() {
            const conn = createConnection()
            const fields = {
                firstName: tCustomer.firstName,
                lastName: tCustomer.lastName,
                companyId: tCustomer.companyId,
            }
            const extension = {
                hasEmail: (has: boolean) => (has ? tCustomer.email.isNotNull() : tCustomer.email.isNull()),
                text: { sw: (text: string) => tCustomer.lastName.startsWithInsensitive(text) },
            }
            return () => {
                const query = conn
                    .selectFrom(tCustomer)
                    .where(
                        conn.dynamicConditionFor(fields, extension).withValues({
                            or: [{ firstName: { startsWithInsensitive: 'jo' } }, { lastName: { text: { sw: 'smi' } } }],
                            hasEmail: true,
                            companyId: { in: [1, 2, 3, 5, 8] },
                        }),
                    )
                    .select({ id: tCustomer.id, firstName: tCustomer.firstName, lastName: tCustomer.lastName })
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'convert.params-date',
        description: 'select with 20 Date parameters (localDate in, localDateTime between)',
        async: false,
        setup() {
            const conn = createConnection()
            const days = Array.from({ length: 18 }, (_, i) => dateAt(i))
            const from = dateAt(100)
            const to = dateAt(200)
            return () => {
                const query = conn
                    .selectFrom(tCustomer)
                    .where(tCustomer.birthday.in(days))
                    .where(tCustomer.registeredAt.between(from, to))
                    .select({ id: tCustomer.id })
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'convert.params-decimal',
        description: 'select with 20 decimal parameters (10 stringDecimal, 10 dnumDecimal)',
        async: false,
        setup() {
            const conn = createConnection()
            const totals = Array.from({ length: 10 }, (_, i) => decimalText(i))
            const prices = Array.from({ length: 10 }, (_, i) => [BigInt(1500 + i * 7), 2] as const)
            return () => {
                const query = conn.selectFrom(tOrder).where(tOrder.total.in(totals)).where(tOrder.price.in(prices)).select({ id: tOrder.id })
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'convert.params-temporal',
        description: 'select with 20 Temporal parameters (plainDate, instant, plainDateTime)',
        async: false,
        skipReason: temporalMissing,
        setup() {
            const conn = createConnection()
            const days = Array.from({ length: 10 }, (_, i) => Temporal.PlainDate.from(localDateText(i)))
            const instants = Array.from({ length: 8 }, (_, i) => Temporal.Instant.fromEpochMilliseconds(dateAt(i).getTime()))
            const from = Temporal.PlainDateTime.from('2024-01-01T00:00:00')
            const to = Temporal.PlainDateTime.from('2024-12-31T23:59:59.999999')
            return () => {
                const query = conn
                    .selectFrom(tOrder)
                    .where(tOrder.placedOn.in(days))
                    .where(tOrder.placedAt.in(instants))
                    .where(tOrder.shippedAt.between(from, to))
                    .select({ id: tOrder.id })
                query.params()
                return query.query()
            }
        },
    },
    {
        name: 'convert.read-date',
        description: 'executes a built select whose mock returns 100 rows of localDate and localDateTime as text',
        async: true,
        setup() {
            const rows = Array.from({ length: ROWS }, (_, i) => ({
                id: i,
                birthday: i % 5 === 0 ? null : localDateText(i),
                registeredAt: localDateTimeText(i),
            }))
            const conn = createConnection(() => rows)
            const query = conn.selectFrom(tCustomer).select({ id: tCustomer.id, birthday: tCustomer.birthday, registeredAt: tCustomer.registeredAt })
            return () => query.executeSelectMany()
        },
    },
    {
        name: 'convert.read-decimal',
        description: 'executes a built select whose mock returns 100 rows of stringDecimal and dnumDecimal as text',
        async: true,
        setup() {
            const rows = Array.from({ length: ROWS }, (_, i) => ({
                id: i,
                total: decimalText(i),
                price: decimalText(i * 3),
            }))
            const conn = createConnection(() => rows)
            const query = conn.selectFrom(tOrder).select({ id: tOrder.id, total: tOrder.total, price: tOrder.price })
            return () => query.executeSelectMany()
        },
    },
    {
        name: 'convert.read-temporal',
        description: 'executes a built select whose mock returns 100 rows of plainDate, instant and plainDateTime as text',
        async: true,
        skipReason: temporalMissing,
        setup() {
            const rows = Array.from({ length: ROWS }, (_, i) => ({
                id: i,
                placedOn: localDateText(i),
                placedAt: localDateTimeText(i) + '+00',
                shippedAt: i % 4 === 0 ? null : localDateTimeText(i + 1),
            }))
            const conn = createConnection(() => rows)
            const query = conn.selectFrom(tOrder).select({ id: tOrder.id, placedOn: tOrder.placedOn, placedAt: tOrder.placedAt, shippedAt: tOrder.shippedAt })
            return () => query.executeSelectMany()
        },
    },
    {
        name: 'read.nested-projection-100',
        description: 'executes a built select (3-level nested projection) whose mock returns 100 rows; measures the read',
        async: true,
        setup() {
            const rows = Array.from({ length: ROWS }, (_, i) => ({
                id: i,
                'name.first': 'First' + i,
                'name.last': 'Last' + i,
                'company.id': i % 10,
                'company.name': 'Company ' + (i % 10),
                'company.parent.id': i % 3 === 0 ? null : i % 4,
                'company.parent.name': i % 3 === 0 ? null : 'Parent ' + (i % 4),
            }))
            const conn = createConnection(() => rows)
            const parent = tCompany.forUseInLeftJoinAs('parent')
            const query = conn
                .selectFrom(tCustomer)
                .innerJoin(tCompany)
                .on(tCompany.id.equals(tCustomer.companyId))
                .leftJoin(parent)
                .on(parent.id.equals(tCompany.parentId))
                .select({
                    id: tCustomer.id,
                    name: {
                        first: tCustomer.firstName,
                        last: tCustomer.lastName,
                    },
                    company: {
                        id: tCompany.id,
                        name: tCompany.name,
                        parent: {
                            id: parent.id,
                            name: parent.name,
                        },
                    },
                })
            return () => query.executeSelectMany()
        },
    },
    {
        name: 'read.with-left-join-objects-100',
        description: 'executes a built select over a with with a left join and nested objects, whose mock returns 100 rows; measures the read',
        async: true,
        setup() {
            const rows = Array.from({ length: ROWS }, (_, i) => ({
                id: i,
                'company.id': i % 10,
                'company.name': 'Company ' + (i % 10),
                'company.parent.id': i % 3 === 0 ? null : i % 4,
                'company.parent.name': i % 3 === 0 ? null : 'Parent ' + (i % 4),
                'x.first': 'First' + i,
                'x.parentName': i % 3 === 0 ? null : 'Parent ' + (i % 4),
            }))
            const conn = createConnection(() => rows)
            const parent = tCompany.forUseInLeftJoinAs('parent')
            const w = conn
                .selectFrom(tCustomer)
                .innerJoin(tCompany)
                .on(tCompany.id.equals(tCustomer.companyId))
                .leftJoin(parent)
                .on(parent.id.equals(tCompany.parentId))
                .select({
                    id: tCustomer.id,
                    name: { first: tCustomer.firstName, last: tCustomer.lastName },
                    company: { id: tCompany.id, name: tCompany.name, parent: { id: parent.id, name: parent.name } },
                })
                .forUseInQueryAs('w')
            const query = conn.selectFrom(w).select({ id: w.id, company: w.company, x: { first: w.name.first, parentName: w.company.parent.name } })
            return () => query.executeSelectMany()
        },
    },
    {
        name: 'read.with-left-join-objects-per-query',
        description:
            'creates a with with a left join and nested objects, and executes a select that reads its objects, whose mock returns 10 rows, on each operation',
        async: true,
        setup() {
            const rows = Array.from({ length: 10 }, (_, i) => ({
                id: i,
                'company.id': i % 10,
                'company.name': 'Company ' + (i % 10),
                'company.parent.id': i % 3 === 0 ? null : i % 4,
                'company.parent.name': i % 3 === 0 ? null : 'Parent ' + (i % 4),
                'x.first': 'First' + i,
                'x.parentName': i % 3 === 0 ? null : 'Parent ' + (i % 4),
            }))
            const conn = createConnection(() => rows)
            const parent = tCompany.forUseInLeftJoinAs('parent')
            return () => {
                const w = conn
                    .selectFrom(tCustomer)
                    .innerJoin(tCompany)
                    .on(tCompany.id.equals(tCustomer.companyId))
                    .leftJoin(parent)
                    .on(parent.id.equals(tCompany.parentId))
                    .select({
                        id: tCustomer.id,
                        name: { first: tCustomer.firstName, last: tCustomer.lastName },
                        company: { id: tCompany.id, name: tCompany.name, parent: { id: parent.id, name: parent.name } },
                    })
                    .forUseInQueryAs('w')
                return conn
                    .selectFrom(w)
                    .select({ id: w.id, company: w.company, x: { first: w.name.first, parentName: w.company.parent.name } })
                    .executeSelectMany()
            }
        },
    },
    {
        name: 'read.aggregate-array',
        description: 'executes a built select with aggregateAsArray: 20 rows, each one with an array of 10 objects as JSON',
        async: true,
        setup() {
            const rows = Array.from({ length: 20 }, (_, i) => ({
                id: i,
                name: 'Company ' + i,
                customers: JSON.stringify(
                    Array.from({ length: 10 }, (_, j) => ({
                        id: i * 10 + j,
                        firstName: 'First' + j,
                        lastName: 'Last' + j,
                        birthday: j % 4 === 0 ? null : localDateText(i + j),
                    })),
                ),
            }))
            const conn = createConnection(() => rows)
            const customer = tCustomer.forUseInLeftJoin()
            const query = conn
                .selectFrom(tCompany)
                .leftJoin(customer)
                .on(customer.companyId.equals(tCompany.id))
                .select({
                    id: tCompany.id,
                    name: tCompany.name,
                    customers: conn.aggregateAsArray({
                        id: customer.id,
                        firstName: customer.firstName,
                        lastName: customer.lastName,
                        birthday: customer.birthday,
                    }),
                })
                .groupBy('id', 'name')
            return () => query.executeSelectMany()
        },
    },
    {
        name: 'read.aggregate-array-in-object',
        description: 'executes a built select with aggregateAsArray inside an object: 20 rows, each one with an array of 10 objects as JSON',
        async: true,
        setup() {
            const rows = Array.from({ length: 20 }, (_, i) => ({
                id: i,
                'company.name': 'Company ' + i,
                'company.customers': JSON.stringify(
                    Array.from({ length: 10 }, (_, j) => ({
                        id: i * 10 + j,
                        firstName: 'First' + j,
                        lastName: 'Last' + j,
                        birthday: j % 4 === 0 ? null : localDateText(i + j),
                    })),
                ),
            }))
            const conn = createConnection(() => rows)
            const customer = tCustomer.forUseInLeftJoin()
            const query = conn
                .selectFrom(tCompany)
                .leftJoin(customer)
                .on(customer.companyId.equals(tCompany.id))
                .select({
                    id: tCompany.id,
                    company: {
                        name: tCompany.name,
                        customers: conn.aggregateAsArray({
                            id: customer.id,
                            firstName: customer.firstName,
                            lastName: customer.lastName,
                            birthday: customer.birthday,
                        }),
                    },
                })
                .groupBy('id', 'company.name')
            return () => query.executeSelectMany()
        },
    },
    {
        name: 'run.pg-pool-select',
        description: 'executes a built select by id on a PgPoolQueryRunner over a stand-in pool that resolves 1 row',
        async: true,
        setup() {
            const conn = createPgPoolConnection([{ id: 10, firstName: 'John', lastName: 'Smith', email: null }])
            const query = conn
                .selectFrom(tCustomer)
                .where(tCustomer.id.equals(10))
                .select({ id: tCustomer.id, firstName: tCustomer.firstName, lastName: tCustomer.lastName, email: tCustomer.email })
            return () => query.executeSelectOne()
        },
    },
    {
        name: 'run.mysql2-pool-select',
        description: 'executes a built select by id on a MySql2PoolQueryRunner over a stand-in pool that gives 1 row',
        async: true,
        setup() {
            const conn = createMySql2PoolConnection([oneCustomer])
            const query = conn
                .selectFrom(tMySqlCustomer)
                .where(tMySqlCustomer.id.equals(10))
                .select({ id: tMySqlCustomer.id, firstName: tMySqlCustomer.firstName, lastName: tMySqlCustomer.lastName, email: tMySqlCustomer.email })
            return () => query.executeSelectOne()
        },
    },
    {
        name: 'run.mssql-pool-select',
        description: 'executes a built select by id on a MssqlPoolPromiseQueryRunner over a stand-in pool that resolves 1 row',
        async: true,
        setup() {
            const conn = createMssqlPoolConnection([oneCustomer])
            const query = conn.selectFrom(tSqlServerCustomer).where(tSqlServerCustomer.id.equals(10)).select({
                id: tSqlServerCustomer.id,
                firstName: tSqlServerCustomer.firstName,
                lastName: tSqlServerCustomer.lastName,
                email: tSqlServerCustomer.email,
            })
            return () => query.executeSelectOne()
        },
    },
    {
        name: 'run.pg-pool-one-column-100',
        description: 'executes a built select of one column on a PgPoolQueryRunner over a stand-in pool that resolves 100 rows',
        async: true,
        setup() {
            const conn = createPgPoolConnection(Array.from({ length: ROWS }, (_, i) => ({ result: 'Last' + i })))
            const query = conn.selectFrom(tCustomer).where(tCustomer.companyId.equals(10)).selectOneColumn(tCustomer.lastName)
            return () => query.executeSelectMany()
        },
    },
    {
        name: 'retain.same-query',
        description: 'memory a long-lived connection over a MockQueryRunner keeps per query: builds and executes the same select',
        async: true,
        retain: RETAIN,
        setup() {
            const conn = createConnection(() => oneCustomer)
            return () =>
                conn
                    .selectFrom(tCustomer)
                    .where(tCustomer.id.equals(10))
                    .select({ id: tCustomer.id, firstName: tCustomer.firstName, lastName: tCustomer.lastName, email: tCustomer.email })
                    .executeSelectNoneOrOne()
        },
    },
    {
        name: 'retain.distinct-sql',
        description: 'memory a long-lived connection over a MockQueryRunner keeps per query: each select has another alias, so another SQL',
        async: true,
        retain: RETAIN,
        setup() {
            const conn = createConnection(() => oneCustomer)
            let i = 0
            return () => {
                const customer = tCustomer.as('c' + i++)
                return conn
                    .selectFrom(customer)
                    .where(customer.id.equals(10))
                    .select({ id: customer.id, firstName: customer.firstName, lastName: customer.lastName, email: customer.email })
                    .executeSelectNoneOrOne()
            }
        },
    },
    {
        name: 'retain.distinct-tables',
        description: 'memory a long-lived connection over a MockQueryRunner keeps per query: each select is on another table of a template',
        async: true,
        retain: RETAIN,
        setup() {
            const conn = createConnection(() => oneCustomer)
            let i = 0
            return () => {
                const customer = new TCustomerOf('customer_' + i++)
                return conn
                    .selectFrom(customer)
                    .where(customer.id.equals(10))
                    .select({ id: customer.id, firstName: customer.firstName, lastName: customer.lastName, email: customer.email })
                    .executeSelectNoneOrOne()
            }
        },
    },
    {
        name: 'retain.pg-pool-same-query',
        description: 'memory a long-lived connection over a PgPoolQueryRunner keeps per query: builds and executes the same select',
        async: true,
        retain: RETAIN,
        setup() {
            const conn = createPgPoolConnection([oneCustomer])
            return () =>
                conn
                    .selectFrom(tCustomer)
                    .where(tCustomer.id.equals(10))
                    .select({ id: tCustomer.id, firstName: tCustomer.firstName, lastName: tCustomer.lastName, email: tCustomer.email })
                    .executeSelectNoneOrOne()
        },
    },
]
