// The joins of an update (with its from) and of a delete (with its using): an `on` added to a query that was already
// built (with query(), params() or an execute) adds the condition to its last join, as on a query never built, and leaves
// the query it comes from as it was. The checks of the query that don't build it (whether every allowWhen is open,
// whether it has an aggregate) see the last join and its `on` as soon as it is written.

import { describe, expect, test } from '../../lib/testRunner.js'
import { isQueryAllowed, queryHasAggregation } from '../../lib/queryIntrospection.js'
import { MockQueryRunner, Table } from '#ts-sql-query'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

const tIssue = new (class TIssue extends Table<DBConnection, 'TIssue'> {
    id = this.primaryKey('id', 'int')
    projectId = this.column('project_id', 'int')
    title = this.column('title', 'string')
    constructor() {
        super('issue')
    }
})()

const tProject = new (class TProject extends Table<DBConnection, 'TProject'> {
    id = this.primaryKey('id', 'int')
    organizationId = this.column('organization_id', 'int')
    constructor() {
        super('project')
    }
})()

const tOrganization = new (class TOrganization extends Table<DBConnection, 'TOrganization'> {
    id = this.primaryKey('id', 'int')
    name = this.column('name', 'string')
    constructor() {
        super('organization')
    }
})()

const conn = new DBConnection(new MockQueryRunner(() => 0))

type Built = { sql: string; params: unknown[] }

function built(query: { query(): string; params(): unknown[] }): Built {
    return { sql: query.query(), params: query.params().slice() }
}

describe('UpdateDeleteJoins', () => {
    test('an-on-after-building-a-delete-adds-to-its-last-join', async () => {
        const base = conn
            .deleteFrom(tIssue)
            .where(tIssue.title.equals('a'))
            .using(tProject)
            .join(tOrganization)
            .on(tOrganization.id.equals(tProject.organizationId))
        const before = built(base)
        expect(before).toEqual({
            sql: 'delete from issue using project join organization on organization.id = project.organization_id where issue.title = $1',
            params: ['a'],
        })

        const afterQuery = base.on(tOrganization.name.equals('o'))
        expect(built(afterQuery)).toEqual({
            sql: 'delete from issue using project join organization on organization.id = project.organization_id and organization.name = $1 where issue.title = $2',
            params: ['o', 'a'],
        })
        expect(built(base)).toEqual(before)

        await base.executeDelete()
        const afterExecute = base.on(tOrganization.name.equals('p'))
        expect(built(afterExecute)).toEqual({
            sql: 'delete from issue using project join organization on organization.id = project.organization_id and organization.name = $1 where issue.title = $2',
            params: ['p', 'a'],
        })
        expect(built(base)).toEqual(before)
        expect(built(afterQuery).params).toEqual(['o', 'a'])
    })

    test('an-on-after-building-an-update-adds-to-its-last-join', async () => {
        const base = conn
            .update(tIssue)
            .set({ title: 'b' })
            .where(tIssue.title.equals('a'))
            .from(tProject)
            .join(tOrganization)
            .on(tOrganization.id.equals(tProject.organizationId))
        base.params()
        const before = built(base)
        expect(before).toEqual({
            sql: 'update issue set title = $1 from project join organization on organization.id = project.organization_id where issue.title = $2',
            params: ['b', 'a'],
        })

        const afterQuery = base.on(tOrganization.name.equals('o'))
        expect(built(afterQuery)).toEqual({
            sql: 'update issue set title = $1 from project join organization on organization.id = project.organization_id and organization.name = $2 where issue.title = $3',
            params: ['b', 'o', 'a'],
        })
        expect(built(base)).toEqual(before)

        await base.executeUpdate()
        const afterExecute = base.on(tOrganization.name.equals('p'))
        expect(built(afterExecute)).toEqual({
            sql: 'update issue set title = $1 from project join organization on organization.id = project.organization_id and organization.name = $2 where issue.title = $3',
            params: ['b', 'p', 'a'],
        })
        expect(built(base)).toEqual(before)
    })

    test('the-checks-without-building-see-the-last-join-of-a-delete', () => {
        const gated = conn
            .deleteFrom(tIssue)
            .where(tIssue.title.equals('a'))
            .using(tProject)
            .join(tOrganization)
            .on(tOrganization.id.equals(tProject.organizationId).allowWhen(false, 'gated'))
        expect(isQueryAllowed(gated)).toBe(false)

        const open = conn
            .deleteFrom(tIssue)
            .where(tIssue.title.equals('a'))
            .using(tProject)
            .join(tOrganization)
            .on(tOrganization.id.equals(tProject.organizationId))
        expect(isQueryAllowed(open)).toBe(true)
        expect(queryHasAggregation(open)).toBe(false)
    })

    test('the-checks-without-building-see-the-last-join-of-an-update', () => {
        const gated = conn
            .update(tIssue)
            .set({ title: 'b' })
            .where(tIssue.title.equals('a'))
            .from(tProject)
            .join(tOrganization)
            .on(tOrganization.id.equals(tProject.organizationId).allowWhen(false, 'gated'))
        expect(isQueryAllowed(gated)).toBe(false)

        const open = conn
            .update(tIssue)
            .set({ title: 'b' })
            .where(tIssue.title.equals('a'))
            .from(tProject)
            .join(tOrganization)
            .on(tOrganization.id.equals(tProject.organizationId))
        expect(isQueryAllowed(open)).toBe(true)
        expect(queryHasAggregation(open)).toBe(false)
    })
})
