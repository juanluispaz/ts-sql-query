// Documentation snippets for the page of the context of a query
// (docs/advanced/running-queries/query-execution-metadata.md): what a custom
// InterceptorQueryRunner subclass reads in the context it receives.
//
// The page demonstrates each field inside a custom runner; here they are read
// in `ctx.lastContext`, the context the captureInterceptor received with the
// query (the same object the runner of the page receives in `onQuery(...)`).

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import {
    type FunctionExecutingQueryInformation,
    type QueryContext,
    InterceptorQueryRunner,
    type QueryRunner,
    type QueryType,
    sync,
    createQueryContext,
} from '#ts-sql-query'
import { tIssue, tProject, DBConnection } from '../../domain/connection.js'
import { ctx } from './setup.js'

interface ObservedMetadata {
    queryType: QueryType
    stack: string | undefined
    info: FunctionExecutingQueryInformation | undefined
    isCount: boolean
    name: string | undefined
    metadata: QueryContext['executionMetadata']
}

// What the page's runner reads in onQuery, kept for the assertion instead of logged.
const observed: ObservedMetadata[] = []

class MetadataReadingQueryRunner extends InterceptorQueryRunner<boolean> {
    onQuery(queryType: QueryType, _query: string, _params: readonly unknown[], context: QueryContext): boolean {
        observed.push({
            queryType,
            stack: context.executionStack,
            info: context.functionExecutingQuery,
            isCount: context.isSelectPageCount,
            name: context.executionName,
            metadata: context.executionMetadata,
        })
        return true
    }
    onQueryResult(): void {}
    onQueryError(): void {}
}

class MetadataReadingConnection extends DBConnection {
    constructor(queryRunner: QueryRunner, compatibilityVersion?: number) {
        super(new MetadataReadingQueryRunner(queryRunner), compatibilityVersion)
    }
}

async function functionRequestingTheQuery(connection: DBConnection) {
    return sync(
        connection
            .selectFrom(tProject)
            .where(tProject.id.equals(1))
            .select({ id: tProject.id, name: tProject.name })
            .customizeQuery({
                queryExecutionName: 'My query name',
                queryExecutionMetadata: { myMetadataProp: 'my metadata value' },
            })
            .executeSelectOne(),
    )
}

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('docs:query-execution-metadata/get-query-execution-stack', async () => {
        ctx.mockNext({ id: 1, name: 'Marketing site' })
        sync(ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ id: tProject.id, name: tProject.name }).executeSelectOne())

        // doc-start
        const stack: string | undefined = ctx.lastContext.executionStack
        // doc-end
        expect(typeof stack).toBe('string')
        // The leading line is the message of the source of the execution.
        expect(stack).toMatch(/Query executed at/)
    })

    test('docs:query-execution-metadata/get-query-execution-source', async () => {
        ctx.mockNext({ id: 1, name: 'Marketing site' })
        sync(ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ id: tProject.id, name: tProject.name }).executeSelectOne())

        // doc-start
        const source: Error | undefined = ctx.lastContext.executionSource
        // doc-end
        expect(source).toBeInstanceOf(Error)
        expect(source?.stack).toBe(ctx.lastContext.executionStack)
    })

    test('docs:query-execution-metadata/get-function-executing-query', async () => {
        ctx.mockNext({ id: 1, name: 'Marketing site' })
        await functionRequestingTheQuery(ctx.conn)

        // doc-start
        const info: FunctionExecutingQueryInformation | undefined = ctx.lastContext.functionExecutingQuery
        // doc-end
        expect(info?.functionName).toBe('functionRequestingTheQuery')
        expect(info?.fileName?.split('/').at(-1)).toBe('docs.advanced.running-queries.query-execution-metadata.test.ts')
        expect(Number(info?.lineNumber)).toBeGreaterThan(0)
        expect(Number(info?.positionNumber)).toBeGreaterThan(0)
    })

    test('docs:query-execution-metadata/is-select-page-count-query', async () => {
        ctx.mockNext({ id: 1, name: 'Marketing site' })
        sync(ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ id: tProject.id, name: tProject.name }).executeSelectOne())

        // doc-start
        const isCount: boolean = ctx.lastContext.isSelectPageCount
        // doc-end
        expect(isCount).toBe(false)
    })

    test('docs:query-execution-metadata/get-query-execution-name', async () => {
        ctx.mockNext({ id: 1, name: 'Marketing site' })

        // doc-start
        sync(
            ctx.conn
                .selectFrom(tProject)
                .where(tProject.id.equals(1))
                .select({
                    id: tProject.id,
                    name: tProject.name,
                })
                .customizeQuery({
                    queryExecutionName: 'My query name',
                })
                .executeSelectOne(),
        )
        // doc-end

        const name: string | undefined = ctx.lastContext.executionName
        expect(name).toBe('My query name')
    })

    test('docs:query-execution-metadata/get-query-execution-metadata', async () => {
        ctx.mockNext({ id: 1, name: 'Marketing site' })

        // doc-start
        sync(
            ctx.conn
                .selectFrom(tProject)
                .where(tProject.id.equals(1))
                .select({
                    id: tProject.id,
                    name: tProject.name,
                })
                .customizeQuery({
                    queryExecutionMetadata: { myMetadataProp: 'my metadata value' },
                })
                .executeSelectOne(),
        )
        // doc-end

        const metadata: unknown = ctx.lastContext.executionMetadata
        expect(metadata).toEqual({ myMetadataProp: 'my metadata value' })
    })

    test('docs:query-execution-metadata/sql-written-by-hand-with-its-context', async () => {
        ctx.mockNext([{ id: 1 }])
        const connection = ctx.conn
        const queryRunner = connection.queryRunner

        // doc-start
        const params: unknown[] = []
        const context = connection.createQueryContext()
        // SQLite: a date is stored in the format of the date strategy of the connection, which converts the values of
        // the queries it builds; SQL written by hand gives that text
        const day = queryRunner.addParam(params, '2024-03-04', 'localDate', context)
        const id = queryRunner.addResultColumn('id', 'int', context)
        const rows = sync(queryRunner.executeQuery('selectManyRows', `select id as ${id} from issue_worklog where work_date = ${day}`, params, context))
        // doc-end

        // The context keeps the type given to addParam
        expect(context.getParam(0)?.requestedType?.type).toBe('localDate')
        expect(params).toEqual(['2024-03-04'])
        expect(rows).toEqual([{ id: 1 }])
        // The SQL and the parameters sent, as the query runner of the connection writes them
        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue_worklog where work_date = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "2024-03-04",
          ]
        `)
        // The column, with the type given to addResultColumn; the configuration of the connection, which an empty context
        // doesn't have
        expect(context.getResultColumn('id')?.requestedType.type).toBe('int')
        expect(context.connectionConfiguration).toBe(connection)
        expect(createQueryContext().connectionConfiguration).toBeUndefined()
        assertType<Exact<typeof context, QueryContext>>()
        assertType<Exact<typeof id, string>>()
    })

    test('docs-extra:query-execution-metadata/is-select-page-count-query-true-on-page-count', async () => {
        // The count query inside executeSelectPage is the one and only
        // place the context of the query says `isSelectPageCount`. The
        // page promises this in prose; lock the contract in.
        ctx.mockNext([{ id: 1, name: 'Marketing site' }])
        ctx.mockNext(1) // count: single int value
        sync(ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ id: tProject.id, name: tProject.name }).executeSelectPage())
        // After executeSelectPage the LAST query is the count query.
        const isCount = ctx.lastContext.isSelectPageCount
        expect(isCount).toBe(true)
    })

    test('docs-extra:query-execution-metadata/no-customize-returns-undefined', async () => {
        // The page declares these helpers return `undefined` when the
        // matching customizeQuery field was not provided.
        ctx.mockNext({ id: 1, name: 'Marketing site' })
        sync(ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ id: tProject.id, name: tProject.name }).executeSelectOne())

        expect(ctx.lastContext.executionName).toBeUndefined()
        expect(ctx.lastContext.executionMetadata).toBeUndefined()
    })

    test('docs-extra:query-execution-metadata/name-and-metadata-coexist', async () => {
        // Both can be provided in the same customizeQuery({…}) call.
        ctx.mockNext({ id: 1, name: 'Marketing site' })

        sync(
            ctx.conn
                .selectFrom(tProject)
                .where(tProject.id.equals(1))
                .select({ id: tProject.id, name: tProject.name })
                .customizeQuery({
                    queryExecutionName: 'find-project',
                    queryExecutionMetadata: { tag: 'hot-path' },
                })
                .executeSelectOne(),
        )

        expect(ctx.lastContext.executionName).toBe('find-project')
        expect(ctx.lastContext.executionMetadata).toEqual({ tag: 'hot-path' })
    })

    test('docs-extra:query-execution-metadata/insert-carries-name-and-metadata', async () => {
        // queryExecutionName / queryExecutionMetadata set via customizeQuery on an
        // INSERT ride through to the runner and are read back in the context of the
        // query it receives. Read inside the rollback (before it reverts) so
        // ctx.lastContext still reflects the insert.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            sync(
                ctx.conn
                    .insertInto(tProject)
                    .values({ organizationId: 1, name: 'Metadata demo', slug: 'meta-demo' })
                    .customizeQuery({
                        queryExecutionName: 'insert-project',
                        queryExecutionMetadata: { tag: 'insert-path' },
                    })
                    .executeInsert(),
            )

            expect(ctx.lastContext.executionName).toBe('insert-project')
            expect(ctx.lastContext.executionMetadata).toEqual({ tag: 'insert-path' })
        })
    })

    test('docs-extra:query-execution-metadata/update-carries-name-and-metadata', async () => {
        // queryExecutionName / queryExecutionMetadata set via customizeQuery on an
        // UPDATE ride through to the runner. Update project 1's name inside a
        // rollback so the seed survives; the metadata is read before the revert.
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            sync(
                ctx.conn
                    .update(tProject)
                    .set({ name: 'Renamed' })
                    .where(tProject.id.equals(1))
                    .customizeQuery({
                        queryExecutionName: 'update-project',
                        queryExecutionMetadata: { tag: 'update-path' },
                    })
                    .executeUpdate(),
            )

            expect(ctx.lastContext.executionName).toBe('update-project')
            expect(ctx.lastContext.executionMetadata).toEqual({ tag: 'update-path' })
        })
    })

    test('docs-extra:query-execution-metadata/delete-carries-name-and-metadata', async () => {
        // queryExecutionName / queryExecutionMetadata set via customizeQuery on a
        // DELETE ride through to the runner. The WHERE matches no row (metadata rides
        // regardless of matches), keeping the delete FK-safe and its result
        // identical (0 rows) in mock and real modes.
        await ctx.withRollback(async () => {
            ctx.mockNext(0)
            sync(
                ctx.conn
                    .deleteFrom(tProject)
                    .where(tProject.id.equals(9999))
                    .customizeQuery({
                        queryExecutionName: 'delete-project',
                        queryExecutionMetadata: { tag: 'delete-path' },
                    })
                    .executeDelete(),
            )

            expect(ctx.lastContext.executionName).toBe('delete-project')
            expect(ctx.lastContext.executionMetadata).toEqual({ tag: 'delete-path' })
        })
    })

    test('docs-extra:query-execution-metadata/select-page-carries-name-and-metadata-on-count', async () => {
        // A queryExecutionName / queryExecutionMetadata set on an executeSelectPage
        // is retrievable by the interceptor on BOTH queries it runs: the data query
        // AND the auto-generated COUNT query (the one place isSelectPageCount is
        // true). The metadata is non-SQL — it rides through to the runner regardless
        // of the count query's shape — so a monitoring interceptor can label and tell
        // apart both halves of the page. This is the user-facing reason the customized
        // plain page's count is routed through the customization path.
        ctx.mockNext([{ id: 1, name: 'Marketing site' }])
        ctx.mockNext(3)
        sync(
            ctx.conn
                .selectFrom(tProject)
                .where(tProject.id.lessOrEqual(3))
                .select({ id: tProject.id, name: tProject.name })
                .orderBy('id')
                .limit(2)
                .customizeQuery({
                    queryExecutionName: 'projects-page',
                    queryExecutionMetadata: { tag: 'page-path' },
                })
                .executeSelectPage(),
        )

        expect(ctx.history.length).toBe(2)
        const data = ctx.contextHistory[0]!
        const count = ctx.contextHistory[1]!
        // data query: not the count, carries the name + metadata
        expect(data.isSelectPageCount).toBe(false)
        expect(data.executionName).toBe('projects-page')
        expect(data.executionMetadata).toEqual({ tag: 'page-path' })
        // count query: flagged as the page count AND carries the same name + metadata
        expect(count.isSelectPageCount).toBe(true)
        expect(count.executionName).toBe('projects-page')
        expect(count.executionMetadata).toEqual({ tag: 'page-path' })
    })

    test('docs-extra:query-execution-metadata/compound-select-carries-name-and-metadata', async () => {
        // queryExecutionName / queryExecutionMetadata set via customizeQuery on a
        // COMPOUND select (the distinct CompoundSelectCustomization surface) ride
        // through to the runner and are read back via the public helpers — the
        // metadata is non-SQL, so the union snapshot is unchanged. The second branch
        // matches nothing, so the mock returns just the first branch's row.
        ctx.mockNext([{ label: 'Marketing site' }])
        sync(
            ctx.conn
                .selectFrom(tProject)
                .where(tProject.id.equals(1))
                .select({ label: tProject.name })
                .union(ctx.conn.selectFrom(tIssue).where(tIssue.id.equals(99999)).select({ label: tIssue.title }))
                .customizeQuery({
                    queryExecutionName: 'compound-select',
                    queryExecutionMetadata: { tag: 'compound-path' },
                })
                .executeSelectMany(),
        )

        expect(ctx.lastContext.executionName).toBe('compound-select')
        expect(ctx.lastContext.executionMetadata).toEqual({ tag: 'compound-path' })
    })

    test('docs-extra:query-execution-metadata/interceptor-subclass-reads-metadata-in-on-query', async () => {
        observed.length = 0
        const connection = ctx.withConnection(MetadataReadingConnection)
        ctx.mockNext({ id: 1, name: 'Marketing site' })

        const row = await functionRequestingTheQuery(connection)

        expect(row).toEqual({ id: 1, name: 'Marketing site' })
        expect(observed.length).toBe(1)
        const seen = observed[0]!
        expect(seen.queryType).toBe('selectOneRow')
        expect(seen.isCount).toBe(false)
        expect(seen.name).toBe('My query name')
        expect(seen.metadata).toEqual({ myMetadataProp: 'my metadata value' })
    })

    test('docs-extra:query-execution-metadata/stack-names-builder-method-and-caller', async () => {
        observed.length = 0
        const connection = ctx.withConnection(MetadataReadingConnection)
        ctx.mockNext({ id: 1, name: 'Marketing site' })

        await functionRequestingTheQuery(connection)

        const stack = observed[0]!.stack
        expect(stack).toMatch(/^QueryExecutionSource: Query executed at\n/)
        expect(stack).toContain('executeSelectOne')
        expect(stack).toContain('functionRequestingTheQuery')
    })

    test('docs-extra:query-execution-metadata/function-executing-query-identifies-caller', async () => {
        observed.length = 0
        const connection = ctx.withConnection(MetadataReadingConnection)
        ctx.mockNext({ id: 1, name: 'Marketing site' })

        await functionRequestingTheQuery(connection)

        const info = observed[0]!.info
        expect(info?.functionName).toBe('functionRequestingTheQuery')
        expect(info?.fileName?.split('/').at(-1)).toBe('docs.advanced.running-queries.query-execution-metadata.test.ts')
        expect(Number(info?.lineNumber)).toBeGreaterThan(0)
        expect(Number(info?.positionNumber)).toBeGreaterThan(0)
    })

    test('docs-extra:query-execution-metadata/function-executing-query-with-the-caller-in-the-last-frame', async () => {
        ctx.mockNext({ id: 1, name: 'Marketing site' })
        sync(ctx.conn.selectFrom(tProject).where(tProject.id.equals(1)).select({ id: tProject.id, name: tProject.name }).executeSelectOne())

        const info = ctx.lastContext.functionExecutingQuery
        expect(info?.fileName?.split('/').at(-1)).toBe('docs.advanced.running-queries.query-execution-metadata.test.ts')
        expect(Number(info?.lineNumber)).toBeGreaterThan(0)
    })

    test('docs-extra:query-execution-metadata/interceptor-subclass-detects-the-select-page-count', async () => {
        observed.length = 0
        const connection = ctx.withConnection(MetadataReadingConnection)
        ctx.mockNext([{ id: 1, name: 'Marketing site' }])
        ctx.mockNext(4)

        const page = sync(connection.selectFrom(tProject).select({ id: tProject.id, name: tProject.name }).orderBy('id').limit(1).executeSelectPage())

        expect(page).toEqual({ data: [{ id: 1, name: 'Marketing site' }], count: 4 })
        expect(observed.map((seen) => seen.isCount)).toEqual([false, true])
    })
})
