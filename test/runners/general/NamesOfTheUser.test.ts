// A table of the user with a name the database or the library gives a meaning to in the query: the SQL tells them apart.
// The SQL is checked on the engines: PostgreSQL 18 reads `old.` as a table named old, and SQLite reads both
// `excluded.` as the target named excluded.

import { describe, expect, test } from '../../lib/testRunner.js'
import { MockQueryRunner, Table } from '#ts-sql-query'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { SqliteConnection } from '#ts-sql-query/sqlite'

class PgConnection extends PostgreSqlConnection<'PgConnection'> {}
class Pg17Connection extends PostgreSqlConnection<'PgConnection'> {
    protected override compatibilityVersion = 17_000_000
}
class LiteConnection extends SqliteConnection<'LiteConnection'> {}

const tOld = new (class TOld extends Table<PgConnection, 'TOld'> {
    id = this.primaryKey('id', 'int')
    v = this.column('v', 'int')
    constructor() {
        super('old')
    }
})()
const tQualifiedOld = new (class TQualifiedOld extends Table<PgConnection, 'TQualifiedOld'> {
    id = this.primaryKey('id', 'int')
    v = this.column('v', 'int')
    constructor() {
        super('public.old')
    }
})()
const tTarget = new (class TTarget extends Table<PgConnection, 'TTarget'> {
    id = this.primaryKey('id', 'int')
    v = this.column('v', 'int')
    constructor() {
        super('target')
    }
})()
const tA = new (class TA extends Table<PgConnection, 'TA'> {
    id = this.primaryKey('id', 'int')
    bc = this.column('b__c', 'int')
    constructor() {
        super('a')
    }
})()
const tAB = new (class TAB extends Table<PgConnection, 'TAB'> {
    id = this.primaryKey('id', 'int')
    c = this.column('c', 'int')
    constructor() {
        super('a__b')
    }
})()
const tExcluded = new (class TExcluded extends Table<PgConnection, 'TExcluded'> {
    id = this.primaryKey('id', 'int')
    v = this.column('v', 'int')
    constructor() {
        super('excluded')
    }
})()
const tLiteExcluded = new (class TLiteExcluded extends Table<LiteConnection, 'TLiteExcluded'> {
    id = this.primaryKey('id', 'int')
    v = this.column('v', 'int')
    constructor() {
        super('excluded')
    }
})()

let lastQuery = ''
const runner = () =>
    new MockQueryRunner((type, query) => {
        lastQuery = query
        return type === 'insert' ? 1 : []
    })
const pg = new PgConnection(runner())
const pg17 = new Pg17Connection(runner())
const lite = new LiteConnection(runner())

describe('NamesOfTheUser', () => {
    test('the-old-values-of-an-update-of-a-table-named-old', async () => {
        const old = tOld.oldValues()
        await pg
            .update(tOld)
            .set({ v: tOld.v.add(1) })
            .where(tOld.id.equals(1))
            .returning({ before: old.v, after: tOld.v })
            .executeUpdateMany()
        expect(lastQuery).toMatchInlineSnapshot(`"update old set v = v + $1 where id = $2 returning with (old as _old_) _old_.v as before, v as after"`)
    })
    test('the-old-values-of-an-update-with-a-table-named-old-in-its-from', async () => {
        const old = tTarget.oldValues()
        await pg
            .update(tTarget)
            .from(tQualifiedOld)
            .set({ v: tQualifiedOld.v })
            .where(tTarget.id.equals(tQualifiedOld.id))
            .returning({ before: old.v, after: tTarget.v })
            .executeUpdateMany()
        expect(lastQuery).toMatchInlineSnapshot(
            `"update target set v = public.old.v from public.old where target.id = public.old.id returning with (old as _old_) _old_.v as before, target.v as after"`,
        )
    })
    test('the-old-values-of-an-update-without-a-table-named-old', async () => {
        const old = tTarget.oldValues()
        await pg.update(tTarget).set({ v: 1 }).where(tTarget.id.equals(1)).returning({ before: old.v, after: tTarget.v }).executeUpdateMany()
        expect(lastQuery).toMatchInlineSnapshot(`"update target set v = $1 where id = $2 returning old.v as before, v as after"`)
    })
    test('the-columns-of-two-tables-that-would-have-the-same-name-next-to-the-old-values', async () => {
        const old = tTarget.oldValues()
        await pg17
            .update(tTarget)
            .from(tA)
            .innerJoin(tAB)
            .on(tAB.id.equals(tA.id))
            .set({ v: tA.bc })
            .where(tTarget.id.equals(tA.id))
            .returning({ before: old.v, x: tA.bc, y: tAB.c })
            .executeUpdateMany()
        expect(lastQuery).toMatchInlineSnapshot(
            `"update target as _new_ set v = _old_._a__b__c__1_ from (select _old_.*, a.b__c as _a__b__c__1_, a__b.c as _a__b__c__4_ from target as _old_, a inner join a__b on a__b.id = a.id where _old_.id = a.id for no key update of _old_) as _old_ where _new_.id = _old_.id returning _old_.v as before, _old_._a__b__c__1_ as x, _old_._a__b__c__4_ as y"`,
        )
    })
    test('the-values-for-insert-of-a-table-named-excluded', async () => {
        const pgValues = tExcluded.valuesForInsert()
        await pg
            .insertInto(tExcluded)
            .set({ id: 1, v: 5 })
            .onConflictOn(tExcluded.id)
            .doUpdateSet({ v: tExcluded.v.add(pgValues.v) })
            .where(tExcluded.v.greaterThan(1))
            .returning({ v: tExcluded.v })
            .executeInsertMany()
        expect(lastQuery).toMatchInlineSnapshot(
            `"insert into excluded as _target_ (id, v) values ($1, $2) on conflict (id) do update set v = _target_.v + excluded.v where _target_.v > $3 returning v as v"`,
        )

        const liteValues = tLiteExcluded.valuesForInsert()
        await lite
            .insertInto(tLiteExcluded)
            .set({ id: 1, v: 5 })
            .onConflictOn(tLiteExcluded.id)
            .doUpdateSet({ v: tLiteExcluded.v.add(liteValues.v) })
            .executeInsert()
        expect(lastQuery).toMatchInlineSnapshot(
            `"insert into excluded as _target_ (id, v) values (?1, ?2) on conflict (id) do update set v = _target_.v + excluded.v"`,
        )
    })
})
