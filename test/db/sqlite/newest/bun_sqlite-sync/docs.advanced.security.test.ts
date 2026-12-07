// The examples of docs/advanced/security.md: a value of a request goes as a parameter, the object given to set writes
// every column it names unless it's limited, and the caller gets the reason of an error, not its message.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { sync, TsSqlError } from '#ts-sql-query'
import { tAppUser, tIssue } from '../../domain/connection.js'
import { ctx } from './setup.js'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('docs:security/values-go-as-parameters', async () => {
        ctx.mockNext([])
        const connection = ctx.conn

        // doc-start
        const nameFromTheRequest = "x' or '1'='1"

        const users = sync(
            connection
                .selectFrom(tAppUser)
                .where(tAppUser.fullName.equals(nameFromTheRequest))
                .select({
                    id: tAppUser.id,
                    fullName: tAppUser.fullName,
                })
                .executeSelectMany(),
        )
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, full_name as fullName from app_user where full_name = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "x' or '1'='1",
          ]
        `)
        assertType<Exact<typeof users, Array<{ id: number; fullName: string }>>>()
        expect(users).toEqual([])
    })

    test('docs-extra:security/a-value-of-another-data-type-is-rejected', async () => {
        const connection = ctx.conn
        const reasonOf = async (run: () => unknown) => {
            try {
                await run()
                return undefined
            } catch (e) {
                return e instanceof TsSqlError ? [e.errorReason.reason, e.message] : undefined
            }
        }
        const idFromTheRequest: number = JSON.parse('"1 or 1=1"')
        const limitFromTheRequest: number = JSON.parse('"10; drop table app_user"')
        const nameFromTheRequest: string = JSON.parse('{"a":1}')
        expect(
            await reasonOf(() =>
                sync(connection.selectFrom(tAppUser).where(tAppUser.id.equals(idFromTheRequest)).select({ id: tAppUser.id }).executeSelectMany()),
            ),
        ).toMatchInlineSnapshot(`
              [
                "INVALID_VALUE_TO_SEND_TO_DATABASE",
                "INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid int value to send to the db: 1 or 1=1",
              ]
            `)
        expect(await reasonOf(() => sync(connection.selectFrom(tAppUser).select({ id: tAppUser.id }).limit(limitFromTheRequest).executeSelectMany())))
            .toMatchInlineSnapshot(`
              [
                "INVALID_VALUE_TO_SEND_TO_DATABASE",
                "INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid int value to send to the db: 10; drop table app_user",
              ]
            `)
        expect(
            await reasonOf(() =>
                sync(connection.selectFrom(tAppUser).where(tAppUser.fullName.equals(nameFromTheRequest)).select({ id: tAppUser.id }).executeSelectMany()),
            ),
        ).toMatchInlineSnapshot(`
              [
                "INVALID_VALUE_TO_SEND_TO_DATABASE",
                "INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid string value to send to the db: [object Object]",
              ]
            `)
    })

    test('docs-extra:security/wildcards-of-a-value-are-escaped', async () => {
        ctx.mockNext([])
        const connection = ctx.conn
        const users = sync(connection.selectFrom(tAppUser).where(tAppUser.fullName.containsIfValue('%')).select({ id: tAppUser.id }).executeSelectMany())
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from app_user where full_name like ('%' || ?1 || '%') escape '\\'"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "\\%",
          ]
        `)
        expect(users).toEqual([])
    })

    test('docs-extra:security/set-writes-every-column-it-names', async () => {
        ctx.mockNext(1)

        await ctx.withRollback(async () => {
            const connection = ctx.conn
            const received = {
                title: 'Update hero copy (v2)',
                body: 'New copy',
                projectId: 2,
                isAdmin: true,
            }
            const updatedCount = sync(connection.update(tIssue).set(received).where(tIssue.id.equals(2)).executeUpdate())

            expect(ctx.lastSql).toMatchInlineSnapshot(`"update issue set title = ?1, body = ?2, project_id = ?3 where id = ?4"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "Update hero copy (v2)",
                "New copy",
                2,
                2,
              ]
            `)
            expect(updatedCount).toBe(1)
        })
    })

    test('docs:security/keep-only-the-columns-the-caller-may-decide', async () => {
        ctx.mockNext(1)
        ctx.mockNext({ title: 'Update hero copy (v2)', body: 'New copy', projectId: 1 })

        await ctx.withRollback(async () => {
            const connection = ctx.conn

            // doc-start
            const received = {
                title: 'Update hero copy (v2)',
                body: 'New copy',
                projectId: 2,
                isAdmin: true,
            }

            const updatedCount = sync(connection.update(tIssue).set(received).keepOnly('title', 'body').where(tIssue.id.equals(1)).executeUpdate())
            // doc-end

            expect(ctx.lastSql).toMatchInlineSnapshot(`"update issue set title = ?1, body = ?2 where id = ?3"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                "Update hero copy (v2)",
                "New copy",
                1,
              ]
            `)
            assertType<Exact<typeof updatedCount, number>>()
            expect(updatedCount).toBe(1)

            const issue = sync(
                connection
                    .selectFrom(tIssue)
                    .where(tIssue.id.equals(1))
                    .select({ title: tIssue.title, body: tIssue.body, projectId: tIssue.projectId })
                    .executeSelectOne(),
            )
            expect(issue).toEqual({ title: 'Update hero copy (v2)', body: 'New copy', projectId: 1 })
        })
    })

    test('docs:security/answer-with-the-reason', async () => {
        const connection = ctx.conn

        // doc-start
        function answerForTheCaller(error: unknown): { status: number; reason: string } {
            if (error instanceof TsSqlError && error.errorReason.reason === 'INVALID_VALUE_TO_SEND_TO_DATABASE') {
                return { status: 400, reason: error.errorReason.reason }
            }
            return { status: 500, reason: 'INTERNAL_ERROR' }
        }
        // doc-end

        const idFromTheRequest: number = JSON.parse('"1 or 1=1"')
        let answer: { status: number; reason: string } | undefined
        try {
            sync(connection.selectFrom(tAppUser).where(tAppUser.id.equals(idFromTheRequest)).select({ id: tAppUser.id }).executeSelectMany())
        } catch (e) {
            answer = answerForTheCaller(e)
        }
        expect(answer).toEqual({ status: 400, reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE' })
        expect(answerForTheCaller(new Error('x'))).toEqual({ status: 500, reason: 'INTERNAL_ERROR' })
    })
})
