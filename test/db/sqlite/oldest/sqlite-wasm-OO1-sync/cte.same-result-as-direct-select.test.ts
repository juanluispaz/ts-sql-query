// A `with` (`forUseInQueryAs`) read back in another select gives the same result, in its type and in its rows, as the
// select written without the `with`, with the original columns in the same places: whole objects of the `with`,
// objects rebuilt from its columns, and its columns mixed into new objects.
//
// Every test runs the select written directly over the source query and the select over the `with`, and asserts that
// both have the same type and the same rows. The source query reads the issues with two left joins: the assignee
// (missing for issue 3) and the project (always there). Rows of the seed:
//
//   issue 1: body NULL,             assignee Ada Lovelace (1),  project Marketing site (1)
//   issue 2: body 'Use new tokens', assignee Grace Hopper (2),  project Marketing site (1)
//   issue 3: body NULL,             no assignee,                project Internal tools (2)
//   issue 4: body 'See ADR-014',    assignee Alan Turing (3),   project Public API (3)
//
// The mocks give the raw rows the database returns for both selects, with the NULLs of the left join that found
// nothing.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { tAppUser, tIssue, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { sync } from '#ts-sql-query'

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    // The source query, and two `with`s over it: `w` with nested objects (one of each rule of the nested objects) and
    // `wf` with columns of the first level only
    function source() {
        const connection = ctx.conn
        const user = tAppUser.forUseInLeftJoin()
        const proj = tProject.forUseInLeftJoin()
        const q = connection.selectFrom(tIssue).leftJoin(user).on(user.id.equals(tIssue.assigneeId)).leftJoin(proj).on(proj.id.equals(tIssue.projectId))
        const w = q
            .select({
                iid: tIssue.id,
                assignee: { id: user.id, name: user.fullName },
                info: { body: tIssue.body.asRequiredInOptionalObject(), assigneeId: tIssue.assigneeId },
                card: { title: tIssue.title, assignee: user.fullName },
                opt: { body: tIssue.body, parentId: tIssue.parentId },
                two: { aName: user.fullName, pName: proj.name },
                nested: { title: tIssue.title, a: { id: user.id, name: user.fullName } },
                project: { id: proj.id, name: proj.name },
                assignee2: { email: user.email },
            })
            .forUseInQueryAs('w')
        const wf = q
            .select({
                iid: tIssue.id,
                name: user.fullName,
                email: user.email,
                body: tIssue.body.asRequiredInOptionalObject(),
                aid: tIssue.assigneeId,
                c: connection.const(1, 'int'),
            })
            .forUseInQueryAs('wf')
        return { connection, user, proj, q, w, wf }
    }

    test('C1-a-rule-2-object-of-the-with-whole', async () => {
        // `assignee` has only columns of the assignee's left join, one required in its table: it is missing when the
        // join found nothing (issue 3), and its columns are required inside it
        const { connection, user, q, w } = source()
        const raw = [
            { iid: 1, 'a.id': 1, 'a.name': 'Ada Lovelace' },
            { iid: 2, 'a.id': 2, 'a.name': 'Grace Hopper' },
            { iid: 3, 'a.id': null, 'a.name': null },
            { iid: 4, 'a.id': 3, 'a.name': 'Alan Turing' },
        ]
        const expected = [
            { iid: 1, a: { id: 1, name: 'Ada Lovelace' } },
            { iid: 2, a: { id: 2, name: 'Grace Hopper' } },
            { iid: 3 },
            { iid: 4, a: { id: 3, name: 'Alan Turing' } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, a: { id: user.id, name: user.fullName } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(connection.selectFrom(w).select({ iid: w.iid, a: w.assignee }).orderBy('iid').executeSelectMany())

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, "assignee.id" as "a.id", "assignee.name" as "a.name" from w order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; a?: { id: number; name: string } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C2-a-rule-1-object-of-the-with-whole', async () => {
        // `info` has a column marked with asRequiredInOptionalObject: it is missing when the body is NULL (issues 1
        // and 3), although the assignee is there
        const { connection, q, w } = source()
        const raw = [
            { iid: 1, 'i.body': null, 'i.assigneeId': 1 },
            { iid: 2, 'i.body': 'Use new tokens', 'i.assigneeId': 2 },
            { iid: 3, 'i.body': null, 'i.assigneeId': null },
            { iid: 4, 'i.body': 'See ADR-014', 'i.assigneeId': 3 },
        ]
        const expected = [
            { iid: 1 },
            { iid: 2, i: { body: 'Use new tokens', assigneeId: 2 } },
            { iid: 3 },
            { iid: 4, i: { body: 'See ADR-014', assigneeId: 3 } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, i: { body: tIssue.body.asRequiredInOptionalObject(), assigneeId: tIssue.assigneeId } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(connection.selectFrom(w).select({ iid: w.iid, i: w.info }).orderBy('iid').executeSelectMany())

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, "info.body" as "i.body", "info.assigneeId" as "i.assigneeId" from w order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; i?: { body: string; assigneeId?: number } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C3-a-rule-2-object-with-an-optional-column-whole', async () => {
        // `p` has the id of the project, required in its table, and its archivedAt, optional in its table: the object
        // is there when the join found the project, with archivedAt optional inside it (NULL in every row)
        const { connection, proj, q } = source()
        const w3 = q.select({ iid: tIssue.id, p: { id: proj.id, archivedAt: proj.archivedAt } }).forUseInQueryAs('w3')
        const raw = [
            { 'all.iid': 1, 'all.p.id': 1, 'all.p.archivedAt': null },
            { 'all.iid': 2, 'all.p.id': 1, 'all.p.archivedAt': null },
            { 'all.iid': 3, 'all.p.id': 2, 'all.p.archivedAt': null },
            { 'all.iid': 4, 'all.p.id': 3, 'all.p.archivedAt': null },
        ]
        const expected = [
            { all: { iid: 1, p: { id: 1 } } },
            { all: { iid: 2, p: { id: 1 } } },
            { all: { iid: 3, p: { id: 2 } } },
            { all: { iid: 4, p: { id: 3 } } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ all: { iid: tIssue.id, p: { id: proj.id, archivedAt: proj.archivedAt } } })
                .orderBy('all.iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w3)
                .select({ all: { iid: w3.iid, p: w3.p } })
                .orderBy('all.iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w3 as (select issue.id as iid, project.id as "p.id", project.archived_at as "p.archivedAt" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as "all.iid", "p.id" as "all.p.id", "p.archivedAt" as "all.p.archivedAt" from w3 order by "all.iid""`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C4-every-object-of-the-with-whole', async () => {
        // Every object of `w` in one object: each keeps its own rule, as in the select written without the `with`
        const { connection, user, proj, q, w } = source()
        const raw = [
            {
                'all.iid': 1,
                'all.assignee.id': 1,
                'all.assignee.name': 'Ada Lovelace',
                'all.info.body': null,
                'all.info.assigneeId': 1,
                'all.card.title': 'Update hero copy',
                'all.card.assignee': 'Ada Lovelace',
                'all.opt.body': null,
                'all.opt.parentId': null,
                'all.two.aName': 'Ada Lovelace',
                'all.two.pName': 'Marketing site',
                'all.nested.title': 'Update hero copy',
                'all.nested.a.id': 1,
                'all.nested.a.name': 'Ada Lovelace',
                'all.project.id': 1,
                'all.project.name': 'Marketing site',
                'all.assignee2.email': 'ada@acme.test',
            },
            {
                'all.iid': 2,
                'all.assignee.id': 2,
                'all.assignee.name': 'Grace Hopper',
                'all.info.body': 'Use new tokens',
                'all.info.assigneeId': 2,
                'all.card.title': 'Redesign navbar',
                'all.card.assignee': 'Grace Hopper',
                'all.opt.body': 'Use new tokens',
                'all.opt.parentId': null,
                'all.two.aName': 'Grace Hopper',
                'all.two.pName': 'Marketing site',
                'all.nested.title': 'Redesign navbar',
                'all.nested.a.id': 2,
                'all.nested.a.name': 'Grace Hopper',
                'all.project.id': 1,
                'all.project.name': 'Marketing site',
                'all.assignee2.email': 'grace@acme.test',
            },
            {
                'all.iid': 3,
                'all.assignee.id': null,
                'all.assignee.name': null,
                'all.info.body': null,
                'all.info.assigneeId': null,
                'all.card.title': 'Migrate to ESM',
                'all.card.assignee': null,
                'all.opt.body': null,
                'all.opt.parentId': null,
                'all.two.aName': null,
                'all.two.pName': 'Internal tools',
                'all.nested.title': 'Migrate to ESM',
                'all.nested.a.id': null,
                'all.nested.a.name': null,
                'all.project.id': 2,
                'all.project.name': 'Internal tools',
                'all.assignee2.email': null,
            },
            {
                'all.iid': 4,
                'all.assignee.id': 3,
                'all.assignee.name': 'Alan Turing',
                'all.info.body': 'See ADR-014',
                'all.info.assigneeId': 3,
                'all.card.title': 'Document /v2/users',
                'all.card.assignee': 'Alan Turing',
                'all.opt.body': 'See ADR-014',
                'all.opt.parentId': null,
                'all.two.aName': 'Alan Turing',
                'all.two.pName': 'Public API',
                'all.nested.title': 'Document /v2/users',
                'all.nested.a.id': 3,
                'all.nested.a.name': 'Alan Turing',
                'all.project.id': 3,
                'all.project.name': 'Public API',
                'all.assignee2.email': 'alan@globex.test',
            },
        ]
        const expected = [
            {
                all: {
                    iid: 1,
                    assignee: { id: 1, name: 'Ada Lovelace' },
                    card: { title: 'Update hero copy', assignee: 'Ada Lovelace' },
                    two: { aName: 'Ada Lovelace', pName: 'Marketing site' },
                    nested: { title: 'Update hero copy', a: { id: 1, name: 'Ada Lovelace' } },
                    project: { id: 1, name: 'Marketing site' },
                    assignee2: { email: 'ada@acme.test' },
                },
            },
            {
                all: {
                    iid: 2,
                    assignee: { id: 2, name: 'Grace Hopper' },
                    info: { body: 'Use new tokens', assigneeId: 2 },
                    card: { title: 'Redesign navbar', assignee: 'Grace Hopper' },
                    opt: { body: 'Use new tokens' },
                    two: { aName: 'Grace Hopper', pName: 'Marketing site' },
                    nested: { title: 'Redesign navbar', a: { id: 2, name: 'Grace Hopper' } },
                    project: { id: 1, name: 'Marketing site' },
                    assignee2: { email: 'grace@acme.test' },
                },
            },
            {
                all: {
                    iid: 3,
                    card: { title: 'Migrate to ESM' },
                    two: { pName: 'Internal tools' },
                    nested: { title: 'Migrate to ESM' },
                    project: { id: 2, name: 'Internal tools' },
                },
            },
            {
                all: {
                    iid: 4,
                    assignee: { id: 3, name: 'Alan Turing' },
                    info: { body: 'See ADR-014', assigneeId: 3 },
                    card: { title: 'Document /v2/users', assignee: 'Alan Turing' },
                    opt: { body: 'See ADR-014' },
                    two: { aName: 'Alan Turing', pName: 'Public API' },
                    nested: { title: 'Document /v2/users', a: { id: 3, name: 'Alan Turing' } },
                    project: { id: 3, name: 'Public API' },
                    assignee2: { email: 'alan@globex.test' },
                },
            },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({
                    all: {
                        iid: tIssue.id,
                        assignee: { id: user.id, name: user.fullName },
                        info: { body: tIssue.body.asRequiredInOptionalObject(), assigneeId: tIssue.assigneeId },
                        card: { title: tIssue.title, assignee: user.fullName },
                        opt: { body: tIssue.body, parentId: tIssue.parentId },
                        two: { aName: user.fullName, pName: proj.name },
                        nested: { title: tIssue.title, a: { id: user.id, name: user.fullName } },
                        project: { id: proj.id, name: proj.name },
                        assignee2: { email: user.email },
                    },
                })
                .orderBy('all.iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w)
                .select({
                    all: {
                        iid: w.iid,
                        assignee: w.assignee,
                        info: w.info,
                        card: w.card,
                        opt: w.opt,
                        two: w.two,
                        nested: w.nested,
                        project: w.project,
                        assignee2: w.assignee2,
                    },
                })
                .orderBy('all.iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as "all.iid", "assignee.id" as "all.assignee.id", "assignee.name" as "all.assignee.name", "info.body" as "all.info.body", "info.assigneeId" as "all.info.assigneeId", "card.title" as "all.card.title", "card.assignee" as "all.card.assignee", "opt.body" as "all.opt.body", "opt.parentId" as "all.opt.parentId", "two.aName" as "all.two.aName", "two.pName" as "all.two.pName", "nested.title" as "all.nested.title", "nested.a.id" as "all.nested.a.id", "nested.a.name" as "all.nested.a.name", "project.id" as "all.project.id", "project.name" as "all.project.name", "assignee2.email" as "all.assignee2.email" from w order by "all.iid""`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C5-first-level-columns-of-one-left-join-in-an-object', async () => {
        // Two columns of the first level of `wf`, both of the assignee's left join and required in its table: the
        // object is missing when the join found nothing (issue 3)
        const { connection, user, q, wf } = source()
        const raw = [
            { iid: 1, 'x.n': 'Ada Lovelace', 'x.e': 'ada@acme.test' },
            { iid: 2, 'x.n': 'Grace Hopper', 'x.e': 'grace@acme.test' },
            { iid: 3, 'x.n': null, 'x.e': null },
            { iid: 4, 'x.n': 'Alan Turing', 'x.e': 'alan@globex.test' },
        ]
        const expected = [
            { iid: 1, x: { n: 'Ada Lovelace', e: 'ada@acme.test' } },
            { iid: 2, x: { n: 'Grace Hopper', e: 'grace@acme.test' } },
            { iid: 3 },
            { iid: 4, x: { n: 'Alan Turing', e: 'alan@globex.test' } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { n: user.fullName, e: user.email } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(wf)
                .select({ iid: wf.iid, x: { n: wf.name, e: wf.email } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with wf as (select issue.id as iid, app_user.full_name as name, app_user.email as email, issue.body as body, issue.assignee_id as aid, ?1 as c from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, name as "x.n", email as "x.e" from wf order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; x?: { n: string; e: string } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C6-first-level-required-in-optional-object-in-an-object', async () => {
        // The body marked with asRequiredInOptionalObject in the first level of `wf`, with the assignee id: the object
        // is missing when the body is NULL (issues 1 and 3)
        const { connection, q, wf } = source()
        const raw = [
            { iid: 1, 'x.b': null, 'x.aid': 1 },
            { iid: 2, 'x.b': 'Use new tokens', 'x.aid': 2 },
            { iid: 3, 'x.b': null, 'x.aid': null },
            { iid: 4, 'x.b': 'See ADR-014', 'x.aid': 3 },
        ]
        const expected = [{ iid: 1 }, { iid: 2, x: { b: 'Use new tokens', aid: 2 } }, { iid: 3 }, { iid: 4, x: { b: 'See ADR-014', aid: 3 } }]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { b: tIssue.body.asRequiredInOptionalObject(), aid: tIssue.assigneeId } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(wf)
                .select({ iid: wf.iid, x: { b: wf.body, aid: wf.aid } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with wf as (select issue.id as iid, app_user.full_name as name, app_user.email as email, issue.body as body, issue.assignee_id as aid, ?1 as c from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, body as "x.b", aid as "x.aid" from wf order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; x?: { b: string; aid?: number } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C6-first-level-required-in-optional-object-with-a-required-one', async () => {
        // The body marked with asRequiredInOptionalObject in the first level of `wf`, with the issue id, which is
        // required: the object is missing when the body is NULL (issues 1 and 3), so it is optional
        const { connection, q, wf } = source()
        const raw = [
            { iid: 1, 'x.b': null, 'x.i': 1 },
            { iid: 2, 'x.b': 'Use new tokens', 'x.i': 2 },
            { iid: 3, 'x.b': null, 'x.i': 3 },
            { iid: 4, 'x.b': 'See ADR-014', 'x.i': 4 },
        ]
        const expected = [{ iid: 1 }, { iid: 2, x: { b: 'Use new tokens', i: 2 } }, { iid: 3 }, { iid: 4, x: { b: 'See ADR-014', i: 4 } }]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { b: tIssue.body.asRequiredInOptionalObject(), i: tIssue.id } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(wf)
                .select({ iid: wf.iid, x: { b: wf.body, i: wf.iid } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with wf as (select issue.id as iid, app_user.full_name as name, app_user.email as email, issue.body as body, issue.assignee_id as aid, ?1 as c from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, body as "x.b", iid as "x.i" from wf order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; x?: { b: string; i: number } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C7-first-level-constant-with-a-left-join-column', async () => {
        // The constant of the first level of `wf` with the name of the assignee: a constant reads no row, in the
        // `with` as in the select written without it, so it doesn't break the rule of the columns of one left join,
        // and the object is missing when the assignee's left join found nothing (issue 3)
        const { connection, user, q, wf } = source()
        const raw = [
            { iid: 1, 'x.n': 'Ada Lovelace', 'x.c': 1 },
            { iid: 2, 'x.n': 'Grace Hopper', 'x.c': 1 },
            { iid: 3, 'x.n': null, 'x.c': 1 },
            { iid: 4, 'x.n': 'Alan Turing', 'x.c': 1 },
        ]
        const expected = [
            { iid: 1, x: { n: 'Ada Lovelace', c: 1 } },
            { iid: 2, x: { n: 'Grace Hopper', c: 1 } },
            { iid: 3 },
            { iid: 4, x: { n: 'Alan Turing', c: 1 } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { n: user.fullName, c: connection.const(1, 'int') } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(wf)
                .select({ iid: wf.iid, x: { n: wf.name, c: wf.c } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with wf as (select issue.id as iid, app_user.full_name as name, app_user.email as email, issue.body as body, issue.assignee_id as aid, ?1 as c from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, name as "x.n", c as "x.c" from wf order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; x?: { n: string; c: number } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C7-a-count-of-the-with-with-a-left-join-column', async () => {
        // The issues of each assignee name, counted in a `with` and read back next to the name in one object: a count
        // reads no column but is a value about the missing row too (zero or more rows of the group), in the `with` as
        // in the select written without it, so the object is always there, and the name is missing in the group of
        // the issues without assignee (issue 3)
        const { connection, user } = source()
        const raw = [
            { 'x.n': 'Ada Lovelace', 'x.c': 1 },
            { 'x.n': 'Alan Turing', 'x.c': 1 },
            { 'x.n': 'Grace Hopper', 'x.c': 1 },
            { 'x.n': null, 'x.c': 1 },
        ]
        const expected = [{ x: { n: 'Ada Lovelace', c: 1 } }, { x: { n: 'Alan Turing', c: 1 } }, { x: { n: 'Grace Hopper', c: 1 } }, { x: { c: 1 } }]
        const byName = (a: { x: { n?: string } }, b: { x: { n?: string } }) =>
            a.x.n === b.x.n ? 0 : a.x.n === undefined ? 1 : b.x.n === undefined ? -1 : a.x.n < b.x.n ? -1 : 1
        const grouped = connection.selectFrom(tIssue).leftJoin(user).on(user.id.equals(tIssue.assigneeId))
        ctx.mockNext(raw)
        const direct = sync(
            grouped
                .select({ x: { n: user.fullName, c: connection.countAll() } })
                .groupBy(user.fullName)
                .executeSelectMany(),
        )
        const wc = grouped.select({ name: user.fullName, c: connection.countAll() }).groupBy('name').forUseInQueryAs('wc')
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(wc)
                .select({ x: { n: wc.name, c: wc.c } })
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with wc as (select app_user.full_name as name, count(*) as c from issue left join app_user on app_user.id = issue.assignee_id group by app_user.full_name) select name as "x.n", c as "x.c" from wc"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ x: { n?: string; c: number } }>>>()
        expect(direct.slice().sort(byName)).toEqual(expected)
        expect(result.slice().sort(byName)).toEqual(expected)
    })

    test('C8-a-left-join-column-with-a-required-one', async () => {
        // The id of the assignee with the id of the issue, required: the object is always there and the assignee id
        // is optional in it (issue 3 has x: { i: 3 })
        const { connection, user, q, w } = source()
        const raw = [
            { iid: 1, 'x.a': 1, 'x.i': 1 },
            { iid: 2, 'x.a': 2, 'x.i': 2 },
            { iid: 3, 'x.a': null, 'x.i': 3 },
            { iid: 4, 'x.a': 3, 'x.i': 4 },
        ]
        const expected = [
            { iid: 1, x: { a: 1, i: 1 } },
            { iid: 2, x: { a: 2, i: 2 } },
            { iid: 3, x: { i: 3 } },
            { iid: 4, x: { a: 3, i: 4 } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { a: user.id, i: tIssue.id } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w)
                .select({ iid: w.iid, x: { a: w.assignee.id, i: w.iid } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, "assignee.id" as "x.a", iid as "x.i" from w order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; x: { a?: number; i: number } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C9-same-left-join-from-two-objects', async () => {
        // The id of the assignee from `assignee` and its name from `card`: both of the assignee's left join, so the
        // object is missing when the join found nothing (issue 3)
        const { connection, user, q, w } = source()
        const raw = [
            { iid: 1, 'x.a': 1, 'x.n': 'Ada Lovelace' },
            { iid: 2, 'x.a': 2, 'x.n': 'Grace Hopper' },
            { iid: 3, 'x.a': null, 'x.n': null },
            { iid: 4, 'x.a': 3, 'x.n': 'Alan Turing' },
        ]
        const expected = [
            { iid: 1, x: { a: 1, n: 'Ada Lovelace' } },
            { iid: 2, x: { a: 2, n: 'Grace Hopper' } },
            { iid: 3 },
            { iid: 4, x: { a: 3, n: 'Alan Turing' } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { a: user.id, n: user.fullName } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w)
                .select({ iid: w.iid, x: { a: w.assignee.id, n: w.card.assignee } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, "assignee.id" as "x.a", "card.assignee" as "x.n" from w order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; x?: { a: number; n: string } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C10-two-left-joins-from-two-objects', async () => {
        // The name of the assignee and the name of the project, of two left joins: the object is missing only when
        // both are NULL, so issue 3 has x: { p: 'Internal tools' }
        const { connection, user, proj, q, w } = source()
        const raw = [
            { iid: 1, 'x.n': 'Ada Lovelace', 'x.p': 'Marketing site' },
            { iid: 2, 'x.n': 'Grace Hopper', 'x.p': 'Marketing site' },
            { iid: 3, 'x.n': null, 'x.p': 'Internal tools' },
            { iid: 4, 'x.n': 'Alan Turing', 'x.p': 'Public API' },
        ]
        const expected = [
            { iid: 1, x: { n: 'Ada Lovelace', p: 'Marketing site' } },
            { iid: 2, x: { n: 'Grace Hopper', p: 'Marketing site' } },
            { iid: 3, x: { p: 'Internal tools' } },
            { iid: 4, x: { n: 'Alan Turing', p: 'Public API' } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { n: user.fullName, p: proj.name } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w)
                .select({ iid: w.iid, x: { n: w.assignee.name, p: w.two.pName } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, "assignee.name" as "x.n", "two.pName" as "x.p" from w order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; x?: { n?: string; p?: string } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C11-two-rule-2-objects-of-different-left-joins', async () => {
        // The name of the assignee from `assignee` and the name of the project from `project`, two objects of
        // different left joins: issue 3 has x: { p: 'Internal tools' }
        const { connection, user, proj, q, w } = source()
        const raw = [
            { iid: 1, 'x.a': 'Ada Lovelace', 'x.p': 'Marketing site' },
            { iid: 2, 'x.a': 'Grace Hopper', 'x.p': 'Marketing site' },
            { iid: 3, 'x.a': null, 'x.p': 'Internal tools' },
            { iid: 4, 'x.a': 'Alan Turing', 'x.p': 'Public API' },
        ]
        const expected = [
            { iid: 1, x: { a: 'Ada Lovelace', p: 'Marketing site' } },
            { iid: 2, x: { a: 'Grace Hopper', p: 'Marketing site' } },
            { iid: 3, x: { p: 'Internal tools' } },
            { iid: 4, x: { a: 'Alan Turing', p: 'Public API' } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { a: user.fullName, p: proj.name } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w)
                .select({ iid: w.iid, x: { a: w.assignee.name, p: w.project.name } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, "assignee.name" as "x.a", "project.name" as "x.p" from w order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; x?: { a?: string; p?: string } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C12-same-left-join-from-two-rule-2-objects', async () => {
        // The name of the assignee from `assignee` and its email from `assignee2`, both of the assignee's left join:
        // the object is missing when the join found nothing (issue 3)
        const { connection, user, q, w } = source()
        const raw = [
            { iid: 1, 'x.n': 'Ada Lovelace', 'x.e': 'ada@acme.test' },
            { iid: 2, 'x.n': 'Grace Hopper', 'x.e': 'grace@acme.test' },
            { iid: 3, 'x.n': null, 'x.e': null },
            { iid: 4, 'x.n': 'Alan Turing', 'x.e': 'alan@globex.test' },
        ]
        const expected = [
            { iid: 1, x: { n: 'Ada Lovelace', e: 'ada@acme.test' } },
            { iid: 2, x: { n: 'Grace Hopper', e: 'grace@acme.test' } },
            { iid: 3 },
            { iid: 4, x: { n: 'Alan Turing', e: 'alan@globex.test' } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { n: user.fullName, e: user.email } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w)
                .select({ iid: w.iid, x: { n: w.assignee.name, e: w.assignee2.email } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, "assignee.name" as "x.n", "assignee2.email" as "x.e" from w order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; x?: { n: string; e: string } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C13-a-left-join-column-with-a-constant', async () => {
        // The name of the assignee with a constant of the outer select: the constant doesn't break the rule of the
        // columns of one left join, so the object is missing when the join found nothing (issue 3)
        const { connection, user, q, w } = source()
        const raw = [
            { iid: 1, 'x.n': 'Ada Lovelace', 'x.c': 1 },
            { iid: 2, 'x.n': 'Grace Hopper', 'x.c': 1 },
            { iid: 3, 'x.n': null, 'x.c': 1 },
            { iid: 4, 'x.n': 'Alan Turing', 'x.c': 1 },
        ]
        const expected = [
            { iid: 1, x: { n: 'Ada Lovelace', c: 1 } },
            { iid: 2, x: { n: 'Grace Hopper', c: 1 } },
            { iid: 3 },
            { iid: 4, x: { n: 'Alan Turing', c: 1 } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { n: user.fullName, c: connection.const(1, 'int') } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w)
                .select({ iid: w.iid, x: { n: w.assignee.name, c: connection.const(1, 'int') } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, "assignee.name" as "x.n", ?1 as "x.c" from w order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; x?: { n: string; c: number } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C14-a-left-join-column-in-an-operation', async () => {
        // The name of the assignee in upper case with its id: an operation keeps the left join of its operand, so the
        // object is missing when the join found nothing (issue 3)
        const { connection, user, q, w } = source()
        const raw = [
            { iid: 1, 'x.n': 'ADA LOVELACE', 'x.a': 1 },
            { iid: 2, 'x.n': 'GRACE HOPPER', 'x.a': 2 },
            { iid: 3, 'x.n': null, 'x.a': null },
            { iid: 4, 'x.n': 'ALAN TURING', 'x.a': 3 },
        ]
        const expected = [
            { iid: 1, x: { n: 'ADA LOVELACE', a: 1 } },
            { iid: 2, x: { n: 'GRACE HOPPER', a: 2 } },
            { iid: 3 },
            { iid: 4, x: { n: 'ALAN TURING', a: 3 } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { n: user.fullName.toUpperCase(), a: user.id } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w)
                .select({ iid: w.iid, x: { n: w.assignee.name.toUpperCase(), a: w.assignee.id } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, upper("assignee.name") as "x.n", "assignee.id" as "x.a" from w order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; x?: { n: string; a: number } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C15-the-with-and-a-left-join-of-the-outer-query', async () => {
        // The name of the assignee from the `with` and the name of the same user through a left join of the outer
        // select: two left joins, so the object is missing only when both are NULL (issue 3)
        const { connection, user, q, w } = source()
        const u2 = tAppUser.forUseInLeftJoinAs('u2')
        const raw = [
            { iid: 1, 'x.n': 'Ada Lovelace', 'x.m': 'Ada Lovelace' },
            { iid: 2, 'x.n': 'Grace Hopper', 'x.m': 'Grace Hopper' },
            { iid: 3, 'x.n': null, 'x.m': null },
            { iid: 4, 'x.n': 'Alan Turing', 'x.m': 'Alan Turing' },
        ]
        const expected = [
            { iid: 1, x: { n: 'Ada Lovelace', m: 'Ada Lovelace' } },
            { iid: 2, x: { n: 'Grace Hopper', m: 'Grace Hopper' } },
            { iid: 3 },
            { iid: 4, x: { n: 'Alan Turing', m: 'Alan Turing' } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .leftJoin(u2)
                .on(u2.id.equals(user.id))
                .select({ iid: tIssue.id, x: { n: user.fullName, m: u2.fullName } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w)
                .leftJoin(u2)
                .on(u2.id.equals(w.assignee.id))
                .select({ iid: w.iid, x: { n: w.assignee.name, m: u2.fullName } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select w.iid as iid, w."assignee.name" as "x.n", u2.full_name as "x.m" from w left join app_user as u2 on u2.id = w."assignee.id" order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; x?: { n?: string; m?: string } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C16-a-required-in-optional-object-column-with-a-required-one', async () => {
        // The body of `info`, marked with asRequiredInOptionalObject, with the id of the issue: the object is missing
        // when the body is NULL (issues 1 and 3)
        const { connection, q, w } = source()
        const raw = [
            { iid: 1, 'x.b': null, 'x.i': 1 },
            { iid: 2, 'x.b': 'Use new tokens', 'x.i': 2 },
            { iid: 3, 'x.b': null, 'x.i': 3 },
            { iid: 4, 'x.b': 'See ADR-014', 'x.i': 4 },
        ]
        const expected = [{ iid: 1 }, { iid: 2, x: { b: 'Use new tokens', i: 2 } }, { iid: 3 }, { iid: 4, x: { b: 'See ADR-014', i: 4 } }]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { b: tIssue.body.asRequiredInOptionalObject(), i: tIssue.id } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w)
                .select({ iid: w.iid, x: { b: w.info.body, i: w.iid } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, "info.body" as "x.b", iid as "x.i" from w order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; x?: { b: string; i: number } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('C17-aggregate-as-array-of-columns-of-one-left-join', async () => {
        // An array of the name and the email of the assignee, one group per issue: the element of issue 3, whose
        // assignee's left join found nothing, is left out, so its array is empty
        const { connection, user, q, wf } = source()
        const raw = [
            { iid: 1, arr: [{ n: 'Ada Lovelace', e: 'ada@acme.test' }] },
            { iid: 2, arr: [{ n: 'Grace Hopper', e: 'grace@acme.test' }] },
            { iid: 3, arr: [{ n: null, e: null }] },
            { iid: 4, arr: [{ n: 'Alan Turing', e: 'alan@globex.test' }] },
        ]
        const expected = [
            { iid: 1, arr: [{ n: 'Ada Lovelace', e: 'ada@acme.test' }] },
            { iid: 2, arr: [{ n: 'Grace Hopper', e: 'grace@acme.test' }] },
            { iid: 3, arr: [] },
            { iid: 4, arr: [{ n: 'Alan Turing', e: 'alan@globex.test' }] },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, arr: connection.aggregateAsArray({ n: user.fullName, e: user.email }) })
                .groupBy('iid')
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(wf)
                .select({ iid: wf.iid, arr: connection.aggregateAsArray({ n: wf.name, e: wf.email }) })
                .groupBy('iid')
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with wf as (select issue.id as iid, app_user.full_name as name, app_user.email as email, issue.body as body, issue.assignee_id as aid, ?1 as c from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, json_group_array(json_object('n', name, 'e', email)) as arr from wf group by iid order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; arr: Array<{ n: string; e: string }> }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('W3-a-with-over-a-with-against-the-original-select', async () => {
        // `w2` reads the whole `assignee` of `w`; reading it back from `w2` gives the object of the original select,
        // missing when the assignee's left join found nothing (issue 3)
        const { connection, user, q, w } = source()
        const w2 = connection.selectFrom(w).select({ id: w.iid, a: w.assignee, o: w.info }).forUseInQueryAs('w2')
        const raw = [
            { iid: 1, 'all.a.id': 1, 'all.a.name': 'Ada Lovelace' },
            { iid: 2, 'all.a.id': 2, 'all.a.name': 'Grace Hopper' },
            { iid: 3, 'all.a.id': null, 'all.a.name': null },
            { iid: 4, 'all.a.id': 3, 'all.a.name': 'Alan Turing' },
        ]
        const expected = [
            { iid: 1, all: { a: { id: 1, name: 'Ada Lovelace' } } },
            { iid: 2, all: { a: { id: 2, name: 'Grace Hopper' } } },
            { iid: 3 },
            { iid: 4, all: { a: { id: 3, name: 'Alan Turing' } } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, all: { a: { id: user.id, name: user.fullName } } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w2)
                .select({ iid: w2.id, all: { a: w2.a } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id), w2 as (select iid as id, "assignee.id" as "a.id", "assignee.name" as "a.name", "info.body" as "o.body", "info.assigneeId" as "o.assigneeId" from w) select id as iid, "a.id" as "all.a.id", "a.name" as "all.a.name" from w2 order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; all?: { a?: { id: number; name: string } } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('W1-a-with-over-a-with-whole', async () => {
        // `w2` reads `assignee` and `info` of `w` whole; reading them back from `w2` gives what reading them from `w`
        // gives
        const { connection, w } = source()
        const w2 = connection.selectFrom(w).select({ id: w.iid, a: w.assignee, o: w.info }).forUseInQueryAs('w2')
        const raw = [
            { 'all.id': 1, 'all.a.id': 1, 'all.a.name': 'Ada Lovelace', 'all.o.body': null, 'all.o.assigneeId': 1 },
            { 'all.id': 2, 'all.a.id': 2, 'all.a.name': 'Grace Hopper', 'all.o.body': 'Use new tokens', 'all.o.assigneeId': 2 },
            { 'all.id': 3, 'all.a.id': null, 'all.a.name': null, 'all.o.body': null, 'all.o.assigneeId': null },
            { 'all.id': 4, 'all.a.id': 3, 'all.a.name': 'Alan Turing', 'all.o.body': 'See ADR-014', 'all.o.assigneeId': 3 },
        ]
        const expected = [
            { all: { id: 1, a: { id: 1, name: 'Ada Lovelace' } } },
            { all: { id: 2, a: { id: 2, name: 'Grace Hopper' }, o: { body: 'Use new tokens', assigneeId: 2 } } },
            { all: { id: 3 } },
            { all: { id: 4, a: { id: 3, name: 'Alan Turing' }, o: { body: 'See ADR-014', assigneeId: 3 } } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            connection
                .selectFrom(w)
                .select({ all: { id: w.iid, a: w.assignee, o: w.info } })
                .orderBy('all.id')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w2)
                .select({ all: { id: w2.id, a: w2.a, o: w2.o } })
                .orderBy('all.id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id), w2 as (select iid as id, "assignee.id" as "a.id", "assignee.name" as "a.name", "info.body" as "o.body", "info.assigneeId" as "o.assigneeId" from w) select id as "all.id", "a.id" as "all.a.id", "a.name" as "all.a.name", "o.body" as "all.o.body", "o.assigneeId" as "all.o.assigneeId" from w2 order by "all.id""`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ all: { id: number; a?: { id: number; name: string }; o?: { body: string; assigneeId?: number } } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('W2-a-with-over-a-with-mixing-with-a-required-column', async () => {
        // The id of the assignee from `w2` with the id of the issue, required: the object is always there and the
        // assignee id is optional in it (issue 3 has x: { t: 3 })
        const { connection, w } = source()
        const w2 = connection.selectFrom(w).select({ id: w.iid, a: w.assignee, o: w.info }).forUseInQueryAs('w2')
        const raw = [
            { 'x.a': 1, 'x.t': 1 },
            { 'x.a': 2, 'x.t': 2 },
            { 'x.a': null, 'x.t': 3 },
            { 'x.a': 3, 'x.t': 4 },
        ]
        const expected = [{ x: { a: 1, t: 1 } }, { x: { a: 2, t: 2 } }, { x: { t: 3 } }, { x: { a: 3, t: 4 } }]
        ctx.mockNext(raw)
        const direct = sync(
            connection
                .selectFrom(w)
                .select({ x: { a: w.assignee.id, t: w.iid } })
                .orderBy('x.t')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w2)
                .select({ x: { a: w2.a.id, t: w2.id } })
                .orderBy('x.t')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id), w2 as (select iid as id, "assignee.id" as "a.id", "assignee.name" as "a.name", "info.body" as "o.body", "info.assigneeId" as "o.assigneeId" from w) select "a.id" as "x.a", id as "x.t" from w2 order by "x.t""`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ x: { a?: number; t: number } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('alias-of-the-with-is-another-left-join', async () => {
        // The name of the assignee from `w` and from an alias of `w` joined by the issue: two copies of the
        // assignee's left join, so the object is missing only when both are NULL (issue 3); the select written
        // without the `with` uses a second left join of the users
        const { connection, user, q, w } = source()
        const u2 = tAppUser.forUseInLeftJoinAs('u2')
        const wa = w.as('wa')
        const raw = [
            { iid: 1, 'x.n': 'Ada Lovelace', 'x.m': 'Ada Lovelace' },
            { iid: 2, 'x.n': 'Grace Hopper', 'x.m': 'Grace Hopper' },
            { iid: 3, 'x.n': null, 'x.m': null },
            { iid: 4, 'x.n': 'Alan Turing', 'x.m': 'Alan Turing' },
        ]
        const expected = [
            { iid: 1, x: { n: 'Ada Lovelace', m: 'Ada Lovelace' } },
            { iid: 2, x: { n: 'Grace Hopper', m: 'Grace Hopper' } },
            { iid: 3 },
            { iid: 4, x: { n: 'Alan Turing', m: 'Alan Turing' } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .leftJoin(u2)
                .on(u2.id.equals(tIssue.assigneeId))
                .select({ iid: tIssue.id, x: { n: user.fullName, m: u2.fullName } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w)
                .innerJoin(wa)
                .on(wa.iid.equals(w.iid))
                .select({ iid: w.iid, x: { n: w.assignee.name, m: wa.assignee.name } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select w.iid as iid, w."assignee.name" as "x.n", wa."assignee.name" as "x.m" from w inner join w as wa on wa.iid = w.iid order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; x?: { n?: string; m?: string } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('alias-of-the-with-keeps-its-objects', async () => {
        // `assignee` read from an alias of `w`: the same object as from `w`, missing when the assignee's left join
        // found nothing (issue 3)
        const { connection, user, q, w } = source()
        const wa = w.as('wa')
        const raw = [
            { iid: 1, 'a.id': 1, 'a.name': 'Ada Lovelace' },
            { iid: 2, 'a.id': 2, 'a.name': 'Grace Hopper' },
            { iid: 3, 'a.id': null, 'a.name': null },
            { iid: 4, 'a.id': 3, 'a.name': 'Alan Turing' },
        ]
        const expected = [
            { iid: 1, a: { id: 1, name: 'Ada Lovelace' } },
            { iid: 2, a: { id: 2, name: 'Grace Hopper' } },
            { iid: 3 },
            { iid: 4, a: { id: 3, name: 'Alan Turing' } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, a: { id: user.id, name: user.fullName } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(wa)
                .select({ iid: wa.iid, a: { id: wa.assignee.id, name: wa.card.assignee } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select wa.iid as iid, wa."assignee.id" as "a.id", wa."card.assignee" as "a.name" from w as wa order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; a?: { id: number; name: string } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('customization-of-the-with-keeps-its-objects', async () => {
        // `assignee` read from a customization of `w` (a comment before its name in the from): the same object as
        // from `w`, missing when the assignee's left join found nothing (issue 3)
        const { connection, user, q, w } = source()
        const wh = connection.withSqlHint(w, 'hinted')
        const raw = [
            { iid: 1, 'a.id': 1, 'a.name': 'Ada Lovelace' },
            { iid: 2, 'a.id': 2, 'a.name': 'Grace Hopper' },
            { iid: 3, 'a.id': null, 'a.name': null },
            { iid: 4, 'a.id': 3, 'a.name': 'Alan Turing' },
        ]
        const expected = [
            { iid: 1, a: { id: 1, name: 'Ada Lovelace' } },
            { iid: 2, a: { id: 2, name: 'Grace Hopper' } },
            { iid: 3 },
            { iid: 4, a: { id: 3, name: 'Alan Turing' } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, a: { id: user.id, name: user.fullName } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(wh)
                .select({ iid: wh.iid, a: { id: wh.assignee.id, name: wh.card.assignee } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, "assignee.id" as "a.id", "card.assignee" as "a.name" from /*+ hint */ w  order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; a?: { id: number; name: string } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('value-when-null-of-a-left-join-column-with-another-of-it', async () => {
        // The name of the assignee with a default, and its id, both of the assignee's left join: the default tells
        // that the join found nothing, so the object is there for issue 3, with the default and without the id
        const { connection, user, q, w } = source()
        const raw = [
            { iid: 1, 'x.n': 'Ada Lovelace', 'x.a': 1 },
            { iid: 2, 'x.n': 'Grace Hopper', 'x.a': 2 },
            { iid: 3, 'x.n': '-', 'x.a': null },
            { iid: 4, 'x.n': 'Alan Turing', 'x.a': 3 },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { n: user.fullName.valueWhenNull('-'), a: user.id } })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(w)
                .select({ iid: w.iid, x: { n: w.assignee.name.valueWhenNull('-'), a: w.assignee.id } })
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with w as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId", issue.title as "card.title", app_user.full_name as "card.assignee", issue.body as "opt.body", issue.parent_id as "opt.parentId", app_user.full_name as "two.aName", project.name as "two.pName", issue.title as "nested.title", app_user.id as "nested.a.id", app_user.full_name as "nested.a.name", project.id as "project.id", project.name as "project.name", app_user.email as "assignee2.email" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, ifnull("assignee.name", ?1) as "x.n", "assignee.id" as "x.a" from w order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "-",
          ]
        `)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof direct, Array<{ iid: number; x: { n: string; a?: number } }>>>()
        expect(result).toEqual(direct)
        expect(direct).toEqual([
            { iid: 1, x: { n: 'Ada Lovelace', a: 1 } },
            { iid: 2, x: { n: 'Grace Hopper', a: 2 } },
            { iid: 3, x: { n: '-' } },
            { iid: 4, x: { n: 'Alan Turing', a: 3 } },
        ])
    })

    test('count-of-a-left-join-column-with-another-of-it', async () => {
        // The count of the assignee's id and the id, per issue: the count is a value of the group, so the object is
        // there when the join found nothing (issue 3), with a count of 0 and without the id
        const { connection, user, q } = source()
        const raw = [
            { iid: 1, 'x.c': 1, 'x.id': 1 },
            { iid: 2, 'x.c': 1, 'x.id': 2 },
            { iid: 3, 'x.c': 0, 'x.id': null },
            { iid: 4, 'x.c': 1, 'x.id': 3 },
        ]
        const expected = [
            { iid: 1, x: { c: 1, id: 1 } },
            { iid: 2, x: { c: 1, id: 2 } },
            { iid: 3, x: { c: 0 } },
            { iid: 4, x: { c: 1, id: 3 } },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { c: connection.count(user.id), id: user.id } })
                .groupByNonAggregatedColumns()
                .orderBy('iid')
                .executeSelectMany(),
        )
        const wc = q
            .select({ iid: tIssue.id, x: { c: connection.count(user.id), id: user.id } })
            .groupByNonAggregatedColumns()
            .forUseInQueryAs('wc')
        ctx.mockNext(raw)
        const result = sync(connection.selectFrom(wc).select({ iid: wc.iid, x: wc.x }).orderBy('iid').executeSelectMany())

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with wc as (select issue.id as iid, count(app_user.id) as "x.c", app_user.id as "x.id" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id group by issue.id, app_user.id) select iid as iid, "x.c" as "x.c", "x.id" as "x.id" from wc order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; x: { c: number; id?: number } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('count-all-with-a-left-join-column', async () => {
        // The rows of each issue counted with countAll and the id of the assignee: the count is a value of the group,
        // so the object is there when the assignee's left join found nothing (issue 3), with a count of 1
        const { connection, user, q } = source()
        const raw = [
            { iid: 1, 'x.c': 1, 'x.id': 1 },
            { iid: 2, 'x.c': 1, 'x.id': 2 },
            { iid: 3, 'x.c': 1, 'x.id': null },
            { iid: 4, 'x.c': 1, 'x.id': 3 },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { c: connection.countAll(), id: user.id } })
                .groupByNonAggregatedColumns()
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, count(*) as "x.c", app_user.id as "x.id" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id group by issue.id, app_user.id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof direct, Array<{ iid: number; x: { c: number; id?: number } }>>>()
        expect(direct).toEqual([
            { iid: 1, x: { c: 1, id: 1 } },
            { iid: 2, x: { c: 1, id: 2 } },
            { iid: 3, x: { c: 1 } },
            { iid: 4, x: { c: 1, id: 3 } },
        ])
    })

    test('count-of-another-table-with-a-left-join-column', async () => {
        // The count of the issue's id and the id of the assignee, per issue: the count reads another table than the
        // assignee's left join, so the object isn't the row of that join and is there for issue 3, without the id
        const { connection, user, q } = source()
        ctx.mockNext([
            { iid: 1, 'x.c': 1, 'x.id': 1 },
            { iid: 2, 'x.c': 1, 'x.id': 2 },
            { iid: 3, 'x.c': 1, 'x.id': null },
            { iid: 4, 'x.c': 1, 'x.id': 3 },
        ])
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { c: connection.count(tIssue.id), id: user.id } })
                .groupByNonAggregatedColumns()
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, count(issue.id) as "x.c", app_user.id as "x.id" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id group by issue.id, app_user.id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof direct, Array<{ iid: number; x: { c: number; id?: number } }>>>()
        expect(direct).toEqual([
            { iid: 1, x: { c: 1, id: 1 } },
            { iid: 2, x: { c: 1, id: 2 } },
            { iid: 3, x: { c: 1 } },
            { iid: 4, x: { c: 1, id: 3 } },
        ])
    })

    test('aggregate-as-array-of-a-left-join-column-with-another-of-it', async () => {
        // The names of the assignee as an array and the id, per issue: the array is a value of the group, so the
        // object is there when the join found nothing (issue 3), with an empty array and without the id
        const { connection, user, q } = source()
        const raw = [
            { iid: 1, 'x.names': ['Ada Lovelace'], 'x.id': 1 },
            { iid: 2, 'x.names': ['Grace Hopper'], 'x.id': 2 },
            { iid: 3, 'x.names': [null], 'x.id': null },
            { iid: 4, 'x.names': ['Alan Turing'], 'x.id': 3 },
        ]
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({ iid: tIssue.id, x: { names: connection.aggregateAsArrayOfOneColumn(user.fullName), id: user.id } })
                .groupByNonAggregatedColumns()
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as iid, json_group_array(app_user.full_name) as "x.names", app_user.id as "x.id" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id group by issue.id, app_user.id order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof direct, Array<{ iid: number; x: { names: Array<string>; id?: number } }>>>()
        expect(direct).toEqual([
            { iid: 1, x: { names: ['Ada Lovelace'], id: 1 } },
            { iid: 2, x: { names: ['Grace Hopper'], id: 2 } },
            { iid: 3, x: { names: [] } },
            { iid: 4, x: { names: ['Alan Turing'], id: 3 } },
        ])
    })

    test('C18-flat-columns-of-the-with', async () => {
        // The columns of the first level of `wf` read as they are: the name of a left join and the body marked with
        // asRequiredInOptionalObject are optional properties
        const { connection, wf } = source()
        const expected = [
            { iid: 1, name: 'Ada Lovelace' },
            { iid: 2, name: 'Grace Hopper', body: 'Use new tokens' },
            { iid: 3 },
            { iid: 4, name: 'Alan Turing', body: 'See ADR-014' },
        ]
        ctx.mockNext(expected)
        const result = sync(connection.selectFrom(wf).select({ iid: wf.iid, name: wf.name, body: wf.body }).orderBy('iid').executeSelectMany())

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with wf as (select issue.id as iid, app_user.full_name as name, app_user.email as email, issue.body as body, issue.assignee_id as aid, ?1 as c from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select iid as iid, name as name, body as body from wf order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; name?: string; body?: string }>>>()
        expect(result).toEqual(expected)
    })

    test('C18-the-with-in-a-join-with-operations', async () => {
        // `wf` joined to the issues, its name in a where, in an operation and with a default
        const { connection, wf } = source()
        const expected = [
            { id: 1, u: 'ADA LOVELACE', n: 'Ada Lovelace' },
            { id: 2, u: 'GRACE HOPPER', n: 'Grace Hopper' },
            { id: 4, u: 'ALAN TURING', n: 'Alan Turing' },
        ]
        ctx.mockNext(expected)
        const result = sync(
            connection
                .selectFrom(tIssue)
                .innerJoin(wf)
                .on(wf.iid.equals(tIssue.id))
                .where(wf.name.isNotNull())
                .select({ id: tIssue.id, u: wf.name.toUpperCase(), n: wf.name.valueWhenNull('-') })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with wf as (select issue.id as iid, app_user.full_name as name, app_user.email as email, issue.body as body, issue.assignee_id as aid, ?1 as c from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select issue.id as id, upper(wf.name) as u, ifnull(wf.name, ?2) as n from issue inner join wf on wf.iid = issue.id where wf.name is not null order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
            "-",
          ]
        `)
        assertType<Exact<typeof result, Array<{ id: number; u?: string; n: string }>>>()
        expect(result).toEqual(expected)
    })

    test('C18-group-by-a-column-of-the-with', async () => {
        // The issues of `wf` counted by the name of the assignee, with the greatest id of each: issue 3 has no
        // assignee, its group has no name
        const { connection, wf } = source()
        const expected = [
            { name: 'Ada Lovelace', n: 1, last: 1 },
            { name: 'Alan Turing', n: 1, last: 4 },
            { name: 'Grace Hopper', n: 1, last: 2 },
            { n: 1, last: 3 },
        ]
        ctx.mockNext(expected)
        const result = sync(
            connection
                .selectFrom(wf)
                .select({ name: wf.name, n: connection.countAll(), last: connection.max(wf.iid) })
                .groupBy('name')
                .orderBy('name', 'asc nulls last')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with wf as (select issue.id as iid, app_user.full_name as name, app_user.email as email, issue.body as body, issue.assignee_id as aid, ?1 as c from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select name as name, count(*) as n, max(iid) as last from wf group by name order by name is null, name asc"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<{ name?: string; n: number; last?: number }>>>()
        expect(result).toEqual(expected)
    })

    test('C18-one-column-of-the-with', async () => {
        // The name of the assignee of `wf` as the only column: optional, NULL for issue 3
        const { connection, wf } = source()
        ctx.mockNext(['Ada Lovelace', 'Alan Turing', 'Grace Hopper', null])
        const result = sync(connection.selectFrom(wf).selectOneColumn(wf.name).orderBy('result', 'asc nulls last').executeSelectMany())

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with wf as (select issue.id as iid, app_user.full_name as name, app_user.email as email, issue.body as body, issue.assignee_id as aid, ?1 as c from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select name as result from wf order by name is null, result asc"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1,
          ]
        `)
        assertType<Exact<typeof result, Array<string | null>>>()
        expect(result).toEqual(['Ada Lovelace', 'Alan Turing', 'Grace Hopper', null])
    })

    test('C19-left-join-of-the-with', async () => {
        // A `with` used through a left join: every column of it is optional, the required ones only while the join
        // finds the row, and the objects follow the rule of the columns of one left join. Every issue finds its row
        // of the `with`; issue 3 has no assignee
        const { connection, user, q } = source()
        const wv = q.select({ iid: tIssue.id, name: user.fullName, a: { id: user.id, name: user.fullName } }).forUseInQueryAs('wv')
        const wl = wv.forUseInLeftJoin()
        const raw = [
            { id: 1, 'c1.n': 'Ada Lovelace', 'c1.i': 1, 'c2.id': 1, 'c2.name': 'Ada Lovelace' },
            { id: 2, 'c1.n': 'Grace Hopper', 'c1.i': 2, 'c2.id': 2, 'c2.name': 'Grace Hopper' },
            { id: 3, 'c1.n': null, 'c1.i': 3, 'c2.id': null, 'c2.name': null },
            { id: 4, 'c1.n': 'Alan Turing', 'c1.i': 4, 'c2.id': 3, 'c2.name': 'Alan Turing' },
        ]
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(tIssue)
                .leftJoin(wl)
                .on(wl.iid.equals(tIssue.id))
                .select({ id: tIssue.id, c1: { n: wl.name, i: wl.iid }, c2: wl.a })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with wv as (select issue.id as iid, app_user.full_name as name, app_user.id as "a.id", app_user.full_name as "a.name" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id) select issue.id as id, wv.name as "c1.n", wv.iid as "c1.i", wv."a.id" as "c2.id", wv."a.name" as "c2.name" from issue left join wv on wv.iid = issue.id order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ id: number; c1?: { i: number; n?: string }; c2?: { id?: number; name?: string } }>>>()
        expect(result).toEqual([
            { id: 1, c1: { n: 'Ada Lovelace', i: 1 }, c2: { id: 1, name: 'Ada Lovelace' } },
            { id: 2, c1: { n: 'Grace Hopper', i: 2 }, c2: { id: 2, name: 'Grace Hopper' } },
            { id: 3, c1: { i: 3 } },
            { id: 4, c1: { n: 'Alan Turing', i: 4 }, c2: { id: 3, name: 'Alan Turing' } },
        ])
    })

    test('K1-aggregates-of-the-with-read-without-group-by', async () => {
        // A `with` of the issues counted per project: outside the `with` its count and its greatest title are columns,
        // not aggregates, so they are read without a group by
        const connection = ctx.conn
        const wk = connection
            .selectFrom(tProject)
            .innerJoin(tIssue)
            .on(tIssue.projectId.equals(tProject.id))
            .select({ pid: tProject.id, n: connection.count(tIssue.id), last: connection.max(tIssue.title) })
            .groupBy('pid')
            .forUseInQueryAs('wk')
        const raw = [
            { 'x.pid': 1, 'x.n': 2, 'x.last': 'Update hero copy' },
            { 'x.pid': 2, 'x.n': 1, 'x.last': 'Migrate to ESM' },
            { 'x.pid': 3, 'x.n': 1, 'x.last': 'Document /v2/users' },
        ]
        ctx.mockNext(raw)
        const result = sync(
            connection
                .selectFrom(wk)
                .select({ x: { pid: wk.pid, n: wk.n, last: wk.last } })
                .orderBy('x.pid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with wk as (select project.id as pid, count(issue.id) as n, max(issue.title) as last from project inner join issue on issue.project_id = project.id group by project.id) select pid as "x.pid", n as "x.n", last as "x.last" from wk order by "x.pid""`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, Array<{ x: { pid: number; n: number; last?: string } }>>>()
        expect(result).toEqual([
            { x: { pid: 1, n: 2, last: 'Update hero copy' } },
            { x: { pid: 2, n: 1, last: 'Migrate to ESM' } },
            { x: { pid: 3, n: 1, last: 'Document /v2/users' } },
        ])
    })

    test('H1-a-with-of-a-compound-select', async () => {
        // A `with` of a union of two selects of the same columns: reading its objects back gives what the compound
        // select gives
        const { connection, user, q } = source()
        const first = q.where(tIssue.id.lessThan(3)).select({
            iid: tIssue.id,
            assignee: { id: user.id, name: user.fullName },
            info: { body: tIssue.body.asRequiredInOptionalObject(), assigneeId: tIssue.assigneeId },
        })
        const second = q.where(tIssue.id.greaterOrEqual(3)).select({
            iid: tIssue.id,
            assignee: { id: user.id, name: user.fullName },
            info: { body: tIssue.body.asRequiredInOptionalObject(), assigneeId: tIssue.assigneeId },
        })
        const wc = first.unionAll(second).forUseInQueryAs('wc')
        const raw = [
            { iid: 1, 'assignee.id': 1, 'assignee.name': 'Ada Lovelace', 'info.body': null, 'info.assigneeId': 1 },
            { iid: 2, 'assignee.id': 2, 'assignee.name': 'Grace Hopper', 'info.body': 'Use new tokens', 'info.assigneeId': 2 },
            { iid: 3, 'assignee.id': null, 'assignee.name': null, 'info.body': null, 'info.assigneeId': null },
            { iid: 4, 'assignee.id': 3, 'assignee.name': 'Alan Turing', 'info.body': 'See ADR-014', 'info.assigneeId': 3 },
        ]
        const expected = [
            { iid: 1, assignee: { id: 1, name: 'Ada Lovelace' } },
            { iid: 2, assignee: { id: 2, name: 'Grace Hopper' }, info: { body: 'Use new tokens', assigneeId: 2 } },
            { iid: 3 },
            { iid: 4, assignee: { id: 3, name: 'Alan Turing' }, info: { body: 'See ADR-014', assigneeId: 3 } },
        ]
        ctx.mockNext(raw)
        const direct = sync(first.unionAll(second).orderBy('iid').executeSelectMany())
        ctx.mockNext(raw)
        const result = sync(connection.selectFrom(wc).select({ iid: wc.iid, assignee: wc.assignee, info: wc.info }).orderBy('iid').executeSelectMany())

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with wc as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id where issue.id < ?1 union all select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id where issue.id >= ?2) select iid as iid, "assignee.id" as "assignee.id", "assignee.name" as "assignee.name", "info.body" as "info.body", "info.assigneeId" as "info.assigneeId" from wc order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
            3,
          ]
        `)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; assignee?: { id: number; name: string }; info?: { body: string; assigneeId?: number } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('R2-a-recursive-select-reads-the-objects-of-its-first-select', async () => {
        // A recursive select over the issues and their sub-issues (no issue has a parent, so the recursive part adds
        // no row): its result is read with the rules of its first select, so `info`, with the body marked with
        // asRequiredInOptionalObject, is missing when the body is NULL (issues 1 and 3), as in the select written
        // without the recursion
        const { connection, q } = source()
        const raw = [
            { iid: 1, 'info.body': null, 'info.assigneeId': 1 },
            { iid: 2, 'info.body': 'Use new tokens', 'info.assigneeId': 2 },
            { iid: 3, 'info.body': null, 'info.assigneeId': null },
            { iid: 4, 'info.body': 'See ADR-014', 'info.assigneeId': 3 },
        ]
        const expected = [
            { iid: 1 },
            { iid: 2, info: { body: 'Use new tokens', assigneeId: 2 } },
            { iid: 3 },
            { iid: 4, info: { body: 'See ADR-014', assigneeId: 3 } },
        ]
        const first = q.select({ iid: tIssue.id, info: { body: tIssue.body.asRequiredInOptionalObject(), assigneeId: tIssue.assigneeId } })
        ctx.mockNext(raw)
        const direct = sync(first.orderBy('iid').executeSelectMany())
        ctx.mockNext(raw)
        const result = sync(
            first
                .recursiveUnionAll((view) =>
                    connection
                        .selectFrom(tIssue)
                        .join(view)
                        .on(tIssue.parentId.equals(view.iid))
                        .select({ iid: tIssue.id, info: { body: tIssue.body.asRequiredInOptionalObject(), assigneeId: tIssue.assigneeId } }),
                )
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with recursive recursive_select_1 as (select issue.id as iid, issue.body as "info.body", issue.assignee_id as "info.assigneeId" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id union all select issue.id as iid, issue.body as "info.body", issue.assignee_id as "info.assigneeId" from issue join recursive_select_1 on issue.parent_id = recursive_select_1.iid) select iid as iid, "info.body" as "info.body", "info.assigneeId" as "info.assigneeId" from recursive_select_1 order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; info?: { body: string; assigneeId?: number } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('R3-a-recursive-select-as-a-with-keeps-its-objects', async () => {
        // A recursive select over the issues and their sub-issues (no issue has a parent, so the recursive part adds
        // no row), used as a `with`: reading back `assignee`, with only columns of the assignee's left join, and
        // `info`, with the body marked with asRequiredInOptionalObject, gives what the select without the recursion
        // gives: `assignee` is missing for issue 3 and `info` for issues 1 and 3. The recursive part takes the assignee
        // of the row of the view it joins, not from a left join, which not every engine accepts in a recursive part
        const { connection, user, q } = source()
        const raw = [
            { iid: 1, 'a.id': 1, 'a.name': 'Ada Lovelace', 'i.body': null, 'i.assigneeId': 1 },
            { iid: 2, 'a.id': 2, 'a.name': 'Grace Hopper', 'i.body': 'Use new tokens', 'i.assigneeId': 2 },
            { iid: 3, 'a.id': null, 'a.name': null, 'i.body': null, 'i.assigneeId': null },
            { iid: 4, 'a.id': 3, 'a.name': 'Alan Turing', 'i.body': 'See ADR-014', 'i.assigneeId': 3 },
        ]
        const expected = [
            { iid: 1, a: { id: 1, name: 'Ada Lovelace' } },
            { iid: 2, a: { id: 2, name: 'Grace Hopper' }, i: { body: 'Use new tokens', assigneeId: 2 } },
            { iid: 3 },
            { iid: 4, a: { id: 3, name: 'Alan Turing' }, i: { body: 'See ADR-014', assigneeId: 3 } },
        ]
        const r = q
            .select({
                iid: tIssue.id,
                assignee: { id: user.id, name: user.fullName },
                info: { body: tIssue.body.asRequiredInOptionalObject(), assigneeId: tIssue.assigneeId },
            })
            .recursiveUnionAll((view) =>
                connection
                    .selectFrom(tIssue)
                    .join(view)
                    .on(tIssue.parentId.equals(view.iid))
                    .select({
                        iid: tIssue.id,
                        assignee: { id: view.assignee.id.asRequiredInOptionalObject(), name: view.assignee.name.asRequiredInOptionalObject() },
                        info: { body: tIssue.body.asRequiredInOptionalObject(), assigneeId: tIssue.assigneeId },
                    }),
            )
            .forUseInQueryAs('r')
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({
                    iid: tIssue.id,
                    a: { id: user.id, name: user.fullName },
                    i: { body: tIssue.body.asRequiredInOptionalObject(), assigneeId: tIssue.assigneeId },
                })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(connection.selectFrom(r).select({ iid: r.iid, a: r.assignee, i: r.info }).orderBy('iid').executeSelectMany())

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with recursive r as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id union all select issue.id as iid, r."assignee.id" as "assignee.id", r."assignee.name" as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId" from issue join r on issue.parent_id = r.iid) select iid as iid, "assignee.id" as "a.id", "assignee.name" as "a.name", "info.body" as "i.body", "info.assigneeId" as "i.assigneeId" from r order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; a?: { id: number; name: string }; i?: { body: string; assigneeId?: number } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('R4-a-recursive-select-with-order-by-as-a-with-keeps-its-objects', async () => {
        // The same recursive select ordered before it is used as a `with`: the ordering goes to a `with` of its own
        // that reads the recursive one, and its objects are read back as in the select without the recursion
        const { connection, user, q } = source()
        const raw = [
            { iid: 1, 'a.id': 1, 'a.name': 'Ada Lovelace', 'i.body': null, 'i.assigneeId': 1 },
            { iid: 2, 'a.id': 2, 'a.name': 'Grace Hopper', 'i.body': 'Use new tokens', 'i.assigneeId': 2 },
            { iid: 3, 'a.id': null, 'a.name': null, 'i.body': null, 'i.assigneeId': null },
            { iid: 4, 'a.id': 3, 'a.name': 'Alan Turing', 'i.body': 'See ADR-014', 'i.assigneeId': 3 },
        ]
        const expected = [
            { iid: 1, a: { id: 1, name: 'Ada Lovelace' } },
            { iid: 2, a: { id: 2, name: 'Grace Hopper' }, i: { body: 'Use new tokens', assigneeId: 2 } },
            { iid: 3 },
            { iid: 4, a: { id: 3, name: 'Alan Turing' }, i: { body: 'See ADR-014', assigneeId: 3 } },
        ]
        const r = q
            .select({
                iid: tIssue.id,
                assignee: { id: user.id, name: user.fullName },
                info: { body: tIssue.body.asRequiredInOptionalObject(), assigneeId: tIssue.assigneeId },
            })
            .recursiveUnionAll((view) =>
                connection
                    .selectFrom(tIssue)
                    .join(view)
                    .on(tIssue.parentId.equals(view.iid))
                    .select({
                        iid: tIssue.id,
                        assignee: { id: view.assignee.id.asRequiredInOptionalObject(), name: view.assignee.name.asRequiredInOptionalObject() },
                        info: { body: tIssue.body.asRequiredInOptionalObject(), assigneeId: tIssue.assigneeId },
                    }),
            )
            .orderBy('iid')
            .forUseInQueryAs('r')
        ctx.mockNext(raw)
        const direct = sync(
            q
                .select({
                    iid: tIssue.id,
                    a: { id: user.id, name: user.fullName },
                    i: { body: tIssue.body.asRequiredInOptionalObject(), assigneeId: tIssue.assigneeId },
                })
                .orderBy('iid')
                .executeSelectMany(),
        )
        ctx.mockNext(raw)
        const result = sync(connection.selectFrom(r).select({ iid: r.iid, a: r.assignee, i: r.info }).orderBy('iid').executeSelectMany())

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with recursive recursive_select_1 as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id union all select issue.id as iid, recursive_select_1."assignee.id" as "assignee.id", recursive_select_1."assignee.name" as "assignee.name", issue.body as "info.body", issue.assignee_id as "info.assigneeId" from issue join recursive_select_1 on issue.parent_id = recursive_select_1.iid), r as (select iid as iid, "assignee.id" as "assignee.id", "assignee.name" as "assignee.name", "info.body" as "info.body", "info.assigneeId" as "info.assigneeId" from recursive_select_1 order by iid) select iid as iid, "assignee.id" as "a.id", "assignee.name" as "a.name", "info.body" as "i.body", "info.assigneeId" as "i.assigneeId" from r order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
        assertType<Exact<typeof result, typeof direct>>()
        assertType<Exact<typeof result, Array<{ iid: number; a?: { id: number; name: string }; i?: { body: string; assigneeId?: number } }>>>()
        expect(direct).toEqual(expected)
        expect(result).toEqual(expected)
    })

    test('R1-the-recursive-part-rebuilds-an-object-of-a-left-join-of-the-first-select', async () => {
        // The view the recursive part receives has its columns flat: `view.assignee` read whole is an object of
        // optional columns, which doesn't match the `assignee` of the first select (types.negative). Rebuilt with its
        // columns marked with asRequiredInOptionalObject it matches, and it is missing where the row of the view had
        // no assignee. The first select reads issues 3 (no assignee) and 4 (Alan Turing); the recursive part reads
        // the issue two before each one, with the assignee of the view: issue 1 without one, issue 2 with Alan Turing
        const { connection, user, q } = source()
        const raw = [
            { iid: 1, 'assignee.id': null, 'assignee.name': null },
            { iid: 2, 'assignee.id': 3, 'assignee.name': 'Alan Turing' },
            { iid: 3, 'assignee.id': null, 'assignee.name': null },
            { iid: 4, 'assignee.id': 3, 'assignee.name': 'Alan Turing' },
        ]
        const expected = [{ iid: 1 }, { iid: 2, assignee: { id: 3, name: 'Alan Turing' } }, { iid: 3 }, { iid: 4, assignee: { id: 3, name: 'Alan Turing' } }]
        ctx.mockNext(raw)
        const result = sync(
            q
                .where(tIssue.id.greaterOrEqual(3))
                .select({ iid: tIssue.id, assignee: { id: user.id, name: user.fullName } })
                .recursiveUnionAll((view) =>
                    connection
                        .selectFrom(tIssue)
                        .join(view)
                        .on(tIssue.id.add(2).equals(view.iid))
                        .select({
                            iid: tIssue.id,
                            assignee: { id: view.assignee.id.asRequiredInOptionalObject(), name: view.assignee.name.asRequiredInOptionalObject() },
                        }),
                )
                .orderBy('iid')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"with recursive recursive_select_1 as (select issue.id as iid, app_user.id as "assignee.id", app_user.full_name as "assignee.name" from issue left join app_user on app_user.id = issue.assignee_id left join project on project.id = issue.project_id where issue.id >= ?1 union all select issue.id as iid, recursive_select_1."assignee.id" as "assignee.id", recursive_select_1."assignee.name" as "assignee.name" from issue join recursive_select_1 on (issue.id + ?2) = recursive_select_1.iid) select iid as iid, "assignee.id" as "assignee.id", "assignee.name" as "assignee.name" from recursive_select_1 order by iid"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            3,
            2,
          ]
        `)
        assertType<Exact<typeof result, Array<{ iid: number; assignee?: { id: number; name: string } }>>>()
        expect(result).toEqual(expected)
    })
})
