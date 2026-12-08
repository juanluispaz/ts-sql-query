// SQL of several statements executed as an update on a driver of MySQL or MariaDB configured to accept it
// (multipleStatements): the count is the one of the last statement, and a last statement without a count rejects.

import { createQueryContext, type QueryRunner } from '#ts-sql-query'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../lib/testRunner.js'
import { reasonOf, rejectionOf } from './runnerContract.js'

export function describeSeveralStatements(label: string, realEnabled: boolean, create: () => Promise<{ runner: QueryRunner; close(): Promise<void> }>): void {
    describe.skipIf(!realEnabled)(label + ': SQL of several statements with multipleStatements', () => {
        let under: { runner: QueryRunner; close(): Promise<void> } | undefined
        const r = (): QueryRunner => {
            if (!under) throw new Error(label + ': runner read before beforeAll')
            return under.runner
        }
        beforeAll(async () => {
            under = await create()
            await r().executeQuery(
                'executeDatabaseSchemaModification',
                'create temporary table rt_several (id int, name varchar(20))',
                [],
                createQueryContext(),
            )
        }, 180_000)
        afterAll(async () => {
            await under?.close()
        }, 180_000)
        beforeEach(async () => {
            await r().executeQuery('delete', 'delete from rt_several', [], createQueryContext())
            await r().executeQuery('insert', "insert into rt_several values (1, 'one'), (2, 'two'), (3, 'three')", [], createQueryContext())
        })

        test('several-statements-give-the-count-of-the-last', async () => {
            // The first statement changes one row and the last two: the sum would be 3
            const changed = await r().executeQuery(
                'update',
                "update rt_several set name = 'first' where id = 1; update rt_several set name = 'several' where id >= 2",
                [],
                createQueryContext(),
            )
            expect(changed).toBe(2)
        })

        test('several-statements-as-a-select-are-rejected-after-they-ran', async () => {
            const error = await rejectionOf(
                r().executeQuery('selectManyRows', "update rt_several set name = 'first' where id = 1; select * from rt_several", [], createQueryContext()),
            )
            expect(reasonOf(error)).toBe('UNSUPPORTED_QUERY')
            expect(await r().executeQuery('selectOneColumnOneRow', 'select name from rt_several where id = 1', [], createQueryContext())).toBe('first')
        })

        test('several-statements-whose-last-is-a-select-are-rejected-after-they-ran', async () => {
            const error = await rejectionOf(
                r().executeQuery('update', "update rt_several set name = 'first' where id = 1; select * from rt_several", [], createQueryContext()),
            )
            expect(reasonOf(error)).toBe('UNSUPPORTED_QUERY')
            expect(await r().executeQuery('selectOneColumnOneRow', 'select name from rt_several where id = 1', [], createQueryContext())).toBe('first')
        })
    })
}
