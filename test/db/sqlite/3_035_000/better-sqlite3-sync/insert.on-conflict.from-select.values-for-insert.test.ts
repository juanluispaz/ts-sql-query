// An insert from a select whose update of the conflict reads the row to insert.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { tCountry } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '../../../../../src/exports/v2/index.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => { ctx.reset() })

    test('from-select-do-update-reads-the-row-to-insert', async () => {
        ctx.mockNext(1)
        ctx.mockNext('Europe')
        await ctx.withRollback(async () => {
            const forInsert = tCountry.valuesForInsert()
            const source = ctx.conn.selectFrom(tCountry)
                .where(tCountry.code.equals('GB'))
                .select({ code: tCountry.code, name: tCountry.region, region: tCountry.region })
            sync(ctx.conn.insertInto(tCountry)
                .from(source)
                .onConflictOn(tCountry.code)
                .doUpdateSet({ name: forInsert.name })
                .executeInsert())
            expect(ctx.lastSql).toMatchInlineSnapshot(`"insert into country (code, name, region) select code as code, region as name, region as region from country where code = ?1 on conflict (code) do update set name = excluded.name"`)
            expect(sync(ctx.conn.selectFrom(tCountry).where(tCountry.code.equals('GB')).selectOneColumn(tCountry.name).executeSelectOne())).toBe('Europe')
        })
    })
})
