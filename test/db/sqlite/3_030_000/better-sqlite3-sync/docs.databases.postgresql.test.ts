// Documentation snippets for the PostgreSQL page (docs/databases/postgresql/index.md).

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { ctx } from './setup.js'
import type { DefaultTypeAdapter, TypeAdapter, TypeAdapterValueToDBContext } from '#ts-sql-query'
import { sync } from '#ts-sql-query'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('docs:databases.postgresql/uuid-in-upper-case-lowered-by-a-type-adapter', async () => {
        ctx.mockNext('a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11')
        const connection = ctx.conn
        // doc-start
        const lowerCaseUuid: TypeAdapter = {
            transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter) {
                return next.transformValueToDB(typeof value === 'string' ? value.toLowerCase() : value, context)
            },
        }

        const result = sync(
            connection
                .selectFromNoTable()
                .selectOneColumn(connection.const('A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11', 'uuid', lowerCaseUuid).asString())
                .executeSelectOne(),
        )
        // doc-end
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select ?1 as result"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11",
          ]
        `)
        assertType<Exact<typeof result, string>>()
        expect(result).toBe('a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11')
    })
})
