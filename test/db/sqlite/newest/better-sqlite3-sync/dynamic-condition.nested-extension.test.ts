// Dynamic-condition coverage for nested projections and nested/object-valued
// extension rules:
//
//   - Depth-3 nested projection — `selectFields = { a: { b: { c: col }}}`
//     forces the filter to recurse into a nested definition with a
//     non-empty prefix.
//   - Extension scoped under a nested-projection key — the extension scope
//     is forwarded down the recursion, so a rule defined only inside a
//     nested key resolves there.
//   - Extension callback that returns a non-ValueSource — throws a typed
//     error.
//   - Extension callback that returns a non-boolean ValueSource — throws
//     naming the returned type.

import { afterAll, beforeAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { TsSqlError, type DynamicCondition, sync } from '#ts-sql-query'
import { tAppUser, tIssue, tProject } from '../../domain/connection.js'
import { ctx } from './setup.js'

// A publicly-typed boolean value source — the type an extension rule
// callback is contractually required to return.
type BoolRule<V> = (rule: V) => ReturnType<typeof tIssue.id.equals>

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
    })

    test('depth-3-nested-projection-recurses-with-non-empty-prefix', async () => {
        // Depth-3 shape: `project.assignee.fullName`. The filter recurses
        // from the top into `project`, then into `assignee` — a nested
        // definition reached with a non-empty prefix.
        ctx.mockNext([])

        const project = tProject.forUseInLeftJoin()
        const assignee = tAppUser.forUseInLeftJoin()

        const selectFields = {
            id: tIssue.id,
            project: {
                id: project.id,
                assignee: {
                    id: assignee.id,
                    fullName: assignee.fullName,
                },
            },
        }
        type Filter = DynamicCondition<{
            id: 'int'
            project: {
                id: 'int'
                assignee: {
                    id: 'int'
                    fullName: 'string'
                }
            }
        }>
        const filter: Filter = {
            project: { assignee: { fullName: { containsInsensitive: 'Ada' } } },
        }

        sync(
            ctx.conn
                .selectFrom(tIssue)
                .leftJoin(project)
                .on(project.id.equals(tIssue.projectId))
                .leftJoin(assignee)
                .on(assignee.id.equals(tIssue.assigneeId))
                .where(ctx.conn.dynamicConditionFor(selectFields).withValues(filter))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id from issue left join project on project.id = issue.project_id left join app_user on app_user.id = issue.assignee_id where lower(app_user.full_name) like lower('%' || ?1 || '%') escape '\\' order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "Ada",
          ]
        `)
    })

    test('extension-scoped-under-nested-projection-key-is-invoked-on-recurse', async () => {
        // The extension scope is forwarded down the recursion. Here the
        // `project` key holds a nested extension whose `withName` callback
        // emits an EXISTS subquery; the outer scope has no matching rule,
        // so the callback resolves only inside the nested recursion.
        ctx.mockNext([])
        const connection = ctx.conn

        const project = tProject.forUseInLeftJoin()
        const selectFields = {
            id: tIssue.id,
            project: {
                id: project.id,
                name: project.name,
            },
        }
        type Filter = DynamicCondition<
            {
                id: 'int'
                project: {
                    id: 'int'
                    name: 'string'
                }
            },
            {
                project: {
                    withName: (rules: string) => ReturnType<typeof connection.exists>
                }
            }
        >

        const extension = {
            project: {
                withName: (rules: string) => {
                    const sub = connection
                        .subSelectUsing(tIssue)
                        .from(tProject)
                        .where(tProject.id.equals(tIssue.projectId))
                        .where(tProject.name.containsInsensitive(rules))
                        .selectOneColumn(tProject.id)
                    return connection.exists(sub)
                },
            },
        }
        const filter: Filter = { project: { withName: 'mktg' } }

        sync(
            connection
                .selectFrom(tIssue)
                .leftJoin(project)
                .on(project.id.equals(tIssue.projectId))
                .where(connection.dynamicConditionFor(selectFields, extension).withValues(filter))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select issue.id as id from issue left join project on project.id = issue.project_id where exists(select id as result from project where id = issue.project_id and lower(name) like lower('%' || ?1 || '%') escape '\\') order by id"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "mktg",
          ]
        `)
    })

    test('extension-callback-returning-non-value-source-throws-typed-error', async () => {
        // The callback returns something that is not a ValueSource. The
        // thrown error attaches `processedValue`, `extensionResult`, and
        // `key` so calling code can localise the mistake.
        const connection = ctx.conn

        const selectFields = { id: tIssue.id }
        const extension = {
            broken: ((_v: string) => 'not-a-value-source') as unknown as BoolRule<string>,
        }
        type Filter = DynamicCondition<{ id: 'int' }, { broken: BoolRule<string> }>
        const filter = { broken: 'whatever' } as Filter

        let thrown: unknown
        try {
            sync(
                connection
                    .selectFrom(tIssue)
                    .where(connection.dynamicConditionFor(selectFields, extension).withValues(filter))
                    .select({ id: tIssue.id })
                    .executeSelectMany(),
            )
        } catch (e) {
            thrown = e
        }

        expect(thrown).toBeInstanceOf(Error)
        const err = thrown as Error & { extensionResult?: unknown; processedValue?: unknown; key?: unknown }
        expect(String(err.message)).toContain('Expected a boolean value source')
        expect(err.extensionResult).toBe('not-a-value-source')
        expect(err.processedValue).toBe('whatever')
        expect(err.key).toBe('broken')
        const reason = (thrown as TsSqlError).errorReason
        expect('returnedValue' in reason ? reason.returnedValue : undefined).toBe('not-a-value-source')
    })

    test('extension-callback-returning-non-boolean-value-source-throws-with-type-name', async () => {
        // The callback returns a real ValueSource but its value-type is
        // not boolean. The thrown error message names the type that came
        // back.
        const connection = ctx.conn

        const selectFields = { id: tIssue.id }
        const extension = {
            stringified: ((_v: string) => tIssue.title) as unknown as BoolRule<string>,
        }
        type Filter = DynamicCondition<{ id: 'int' }, { stringified: BoolRule<string> }>
        const filter = { stringified: 'whatever' } as Filter

        let thrown: unknown
        try {
            sync(
                connection
                    .selectFrom(tIssue)
                    .where(connection.dynamicConditionFor(selectFields, extension).withValues(filter))
                    .select({ id: tIssue.id })
                    .executeSelectMany(),
            )
        } catch (e) {
            thrown = e
        }

        expect(thrown).toBeInstanceOf(Error)
        const err = thrown as Error & { processedValue?: unknown; key?: unknown }
        expect(String(err.message)).toContain('found a value source with type')
        expect(String(err.message)).toContain('string')
        expect(err.processedValue).toBe('whatever')
        expect(err.key).toBe('stringified')
        const reason = (thrown as TsSqlError).errorReason
        expect('returnedValue' in reason ? reason.returnedValue : undefined).toBe(tIssue.title)
    })

    test('column-level-object-valued-extension-rule-dispatches-nested', async () => {
        // A column whose extension entry is an OBJECT of rules (not a single
        // function): the inner leaf rule (`above`) dispatches and is
        // and-joined into the column's predicate (`id > <param>`).
        ctx.mockNext([])
        const connection = ctx.conn
        const selectFields = { id: tIssue.id }
        const extension = {
            idRules: {
                above: (v: number) => tIssue.id.greaterThan(v),
            },
        }
        const filter: DynamicCondition<{ id: 'int' }, { idRules: { above: BoolRule<number> } }> = { id: { idRules: { above: 10 } } }
        sync(
            connection
                .selectFrom(tIssue)
                .where(connection.dynamicConditionFor(selectFields, extension).withValues(filter))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where id > ?1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            10,
          ]
        `)
    })

    test('column-level-object-extension-rule-recurses-to-any-depth', async () => {
        // Two object levels of column-scoped extension before the leaf
        // rule — the dispatch recurses until it reaches the leaf function.
        ctx.mockNext([])
        const connection = ctx.conn
        const selectFields = { id: tIssue.id }
        const extension = {
            idRules: {
                grp: {
                    above: (v: number) => tIssue.id.greaterThan(v),
                },
            },
        }
        const filter: DynamicCondition<{ id: 'int' }, { idRules: { grp: { above: BoolRule<number> } } }> = { id: { idRules: { grp: { above: 10 } } } }
        sync(
            connection
                .selectFrom(tIssue)
                .where(connection.dynamicConditionFor(selectFields, extension).withValues(filter))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue where id > ?1 order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            10,
          ]
        `)
    })

    test('column-level-object-extension-non-boolean-return-throws', async () => {
        // The object-of-rules error path: a leaf rule that returns a
        // non-boolean value source throws with the returned type name,
        // mirroring the function-extension guards.
        const connection = ctx.conn
        const selectFields = { id: tIssue.id }
        const extension = {
            idRules: {
                stringify: ((_v: number) => tIssue.title) as unknown as BoolRule<number>,
            },
        }
        const filter = { id: { idRules: { stringify: 5 } } } as DynamicCondition<{ id: 'int' }>

        let thrown: unknown
        try {
            sync(
                connection
                    .selectFrom(tIssue)
                    .where(connection.dynamicConditionFor(selectFields, extension).withValues(filter))
                    .select({ id: tIssue.id })
                    .executeSelectMany(),
            )
        } catch (e) {
            thrown = e
        }

        expect(thrown).toBeInstanceOf(Error)
        const err = thrown as Error
        expect(String(err.message)).toContain('found a value source with type')
        expect(String(err.message)).toContain('string')
        // The object-of-rules guard also populates the structured reason: the
        // dotted `path` down to the rule group (`id.idRules`) and the offending
        // leaf rule name (`stringify`).
        const errorReason = (thrown as TsSqlError).errorReason
        expect(errorReason.reason).toBe('DYNAMIC_CONDITION_INVALID_EXTENSION_RETURN_TYPE')
        expect('path' in errorReason ? errorReason.path : undefined).toBe('id.idRules')
        expect('extensionName' in errorReason ? errorReason.extensionName : undefined).toBe('stringify')
    })

    test('extension-scoped-under-nested-projection-key-returning-non-value-source-throws-path-depth-2', async () => {
        // The top-level extension error carries the offending rule's FULL
        // dotted path one level down a nested projection. `broken` is an extension
        // rule registered under the `project` projection scope (not a column of it),
        // so the recursion invokes it with a non-empty `project` prefix. The callback
        // returns a plain string (not a ValueSource), so the guard fires and the
        // structured `errorReason.path` is `project.broken` — the dotted trail to the
        // rule, not the bare `broken` or the enclosing `project` scope.
        const connection = ctx.conn
        const project = tProject.forUseInLeftJoin()
        const selectFields = {
            id: tIssue.id,
            project: { id: project.id, name: project.name },
        }
        const extension = {
            project: {
                broken: ((_v: string) => 'not-a-value-source') as unknown as BoolRule<string>,
            },
        }
        const filter = { project: { broken: 'whatever' } } as DynamicCondition<{
            id: 'int'
            project: { id: 'int'; name: 'string' }
        }>

        let thrown: unknown
        try {
            sync(
                connection
                    .selectFrom(tIssue)
                    .leftJoin(project)
                    .on(project.id.equals(tIssue.projectId))
                    .where(connection.dynamicConditionFor(selectFields, extension).withValues(filter))
                    .select({ id: tIssue.id })
                    .executeSelectMany(),
            )
        } catch (e) {
            thrown = e
        }

        expect(thrown).toBeInstanceOf(Error)
        const err = thrown as Error & { extensionResult?: unknown; processedValue?: unknown; key?: unknown }
        expect(String(err.message)).toContain('Expected a boolean value source')
        expect(err.extensionResult).toBe('not-a-value-source')
        expect(err.processedValue).toBe('whatever')
        // The decorated `key` and the structured `errorReason.path` both carry the
        // dotted depth-2 trail.
        expect(err.key).toBe('project.broken')
        expect(thrown instanceof TsSqlError ? thrown.errorReason.reason : undefined).toBe('DYNAMIC_CONDITION_INVALID_EXTENSION_RETURN_TYPE')
        expect(thrown instanceof TsSqlError && 'path' in thrown.errorReason ? thrown.errorReason.path : undefined).toBe('project.broken')
    })

    test('column-level-object-extension-non-value-source-return-throws-typed-error', async () => {
        // The object-of-rules error path when a leaf rule returns a
        // NON-value-source (a plain string, not a ValueSource): the guard fires
        // and the structured `errorReason` carries the dotted `path`
        // (`id.idRules` — the column joined to the rule-group key) and the leaf
        // `extensionName` (`broken`). The Error is additionally decorated with
        // `.rule`, `.extensionResult`, and `.processedValue` so calling code
        // can localise the mistake.
        const connection = ctx.conn
        const selectFields = { id: tIssue.id }
        const extension = {
            idRules: {
                broken: ((_v: number) => 'not-a-value-source') as unknown as BoolRule<number>,
            },
        }
        const filter = { id: { idRules: { broken: 5 } } } as DynamicCondition<{ id: 'int' }>

        let thrown: unknown
        try {
            sync(
                connection
                    .selectFrom(tIssue)
                    .where(connection.dynamicConditionFor(selectFields, extension).withValues(filter))
                    .select({ id: tIssue.id })
                    .executeSelectMany(),
            )
        } catch (e) {
            thrown = e
        }

        expect(thrown).toBeInstanceOf(TsSqlError)
        const err = thrown as Error & { rule?: unknown; extensionResult?: unknown; processedValue?: unknown }
        const errorReason = (thrown as TsSqlError).errorReason
        expect(errorReason.reason).toBe('DYNAMIC_CONDITION_INVALID_EXTENSION_RETURN_TYPE')
        expect('path' in errorReason ? errorReason.path : undefined).toBe('id.idRules')
        expect('extensionName' in errorReason ? errorReason.extensionName : undefined).toBe('broken')
        expect(err.rule).toBe('broken')
        expect(err.extensionResult).toBe('not-a-value-source')
        expect(err.processedValue).toBe(5)
    })

    test('column-level-object-extension-function-rule-skipped-on-undefined-value', async () => {
        // The column-scoped analogue of the documented top-level extension no-op:
        // an object-of-rules extension whose leaf is a FUNCTION rule, given an
        // `undefined` value, is skipped inside the recursive additional-filter
        // walk (`processAdditionalColumnFilter`) — the leaf callback is NOT
        // invoked and contributes nothing to the WHERE. Distinct source path from
        // the covered present-value sibling
        // (`column-level-object-valued-extension-rule-dispatches-nested`, value 10):
        // that walks the guard's FALSE arm, this the TRUE (skip) arm. Were the
        // null/undefined guard removed, the callback would run and emit `id > $1`.
        ctx.mockNext([])
        const connection = ctx.conn
        const selectFields = { id: tIssue.id }
        const extension = {
            idRules: {
                above: (v: number | null | undefined) => tIssue.id.greaterThan(v ?? 0),
            },
        }
        const filter: DynamicCondition<{ id: 'int' }, { idRules: { above: BoolRule<number | null | undefined> } }> = { id: { idRules: { above: undefined } } }
        sync(
            connection
                .selectFrom(tIssue)
                .where(connection.dynamicConditionFor(selectFields, extension).withValues(filter))
                .select({ id: tIssue.id })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id from issue order by id"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`[]`)
    })

    test('column-level-object-extension-unknown-rule-in-a-group-throws-unknown-operation', () => {
        // The rules a client asked for arrive as an object built elsewhere (for
        // example decoded from a request), so it can carry a rule name the
        // `titleRules` group does not define. That unknown rule is rejected, as an
        // unknown operation on a column is, naming the group's path and the rule.
        const connection = ctx.conn
        const selectFields = { id: tIssue.id, title: tIssue.title }
        const extension = {
            titleRules: {
                prefix: (v: string) => tIssue.title.startsWith(v),
            },
        }
        type Filter = DynamicCondition<{ id: 'int'; title: 'string' }, { titleRules: { prefix: BoolRule<string> } }>
        const requestedRules = { prefix: 'Migrate', suffix: 'ESM' }
        const filter: Filter = { title: { titleRules: requestedRules } }

        let thrown: unknown
        try {
            connection.dynamicConditionFor(selectFields, extension).withValues(filter)
        } catch (e) {
            thrown = e
        }

        const errorReason = thrown instanceof TsSqlError ? thrown.errorReason : undefined
        expect(errorReason).toEqual({ reason: 'DYNAMIC_CONDITION_UNKNOWN_OPERATION', path: 'title.titleRules', name: 'suffix' })
    })
})
