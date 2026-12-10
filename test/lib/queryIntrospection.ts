/**
 * Test-only hooks into ts-sql-query's unfinished **query introspection
 * API**.
 *
 * The library carries two parallel webs threaded through every query
 * builder, value source, table/view, CTE, fragment and column —
 * non-destructive walkers that mirror `toSql` and answer a question
 * about the built query without rendering SQL:
 *
 * - `isAllowed` — "is every `allowWhen` / `disallowWhen` gate in this
 *   query open?" (and therefore without triggering the throw that the
 *   `toSql` of the `allowWhen` node would raise). See the comment on
 *   `AllowWhenNode.toSql` in `src/nodes/allowWhen.ts` for the
 *   design intent.
 * - `contains` — "does this query contain an aggregation?".
 *
 * Both are scaffolding for a planned public introspection API — think
 * `query.isAllowed()` alongside a future `query.resultSchema()` that
 * would emit OpenAPI / JSON-Schema for the projection so an HTTP layer
 * can autogenerate `/api/docs`. Neither walker is entered by any
 * `execute*` / `query()` / `build*` path today.
 *
 * The public surface is not exposed yet. These helpers let the test
 * suite exercise the walkers so the scaffolding stays correct (in sync
 * with `toSql` as new shapes are added) until the public surface
 * lands.
 *
 * **Usage shape.** Each helper takes the built (not-yet-executed)
 * query object only — the data of every query carries its own
 * `sqlBuilder` reference, so no connection argument is needed.
 * Store the builder in a variable, ask the question, then
 * (optionally) execute:
 *
 * ```ts
 * const query = ctx.conn.selectFrom(tIssue)
 *     .select({ id: tIssue.id.allowWhen(false, 'gated') })
 * expect(isQueryAllowed(query)).toBe(false)
 * await expect(query.executeSelectMany()).rejects.toThrow('gated')
 * ```
 *
 * **Stability contract.** When the public API ships (e.g.
 * `query.isAllowed()`) these helpers either become thin wrappers
 * around the public methods or are deleted and tests migrate to the
 * public form. Test bodies that call them should not need to change
 * either way.
 *
 * **This file breaks `test/DESIGN.md` §1.3 ("public surface
 * only").** The exception is documented in `test/LIMITATIONS.md`
 * with the narrow justification: introspection features whose
 * scaffolding exists in `src/` cannot be exercised any other way
 * today. **The existence of these helpers does NOT justify reaching
 * into other underscore-prefixed internals from test bodies.** If
 * you need a new introspection capability for a test, extend this
 * file (one stable seam, one documented exception) — do not import
 * from `src/tables/`, `src/queryBuilders/`, `src/sqlBuilders/`
 * etc. from inside `test/db/**`.
 */

import { impl } from '#testing/infra'

// Every concrete query builder keeps its data, with its `sqlBuilder`, under
// `[impl]`; the data answers both walkers, which take that `sqlBuilder` and
// what the walk asks. The public types of a query don't show `[impl]`:
// `dataOf` is the one place that reads it, typed with only what is read here.

/** What these functions read of the data of a query */
interface QueryDataWalks {
    readonly sqlBuilder: unknown
    isAllowed(sqlBuilder: unknown, referencesToTheSelect: 'allowed'): boolean
    contains(sqlBuilder: unknown, search: { readonly selects: 'enter' }): boolean
    /** Of an update: the `oldValues()` pseudo-table its projection discovered */
    readonly oldValues?: unknown
    /** Of an insert: the `valuesForInsert()` pseudo-table its on-conflict discovered */
    readonly valuesForInsert?: unknown
}

/** The search of an aggregate also inside the selects of the query: `aggregatesAlsoInsideSelects` of the library */
const aggregatesAlsoInsideSelects = { selects: 'enter' } as const

function dataOf(query: unknown): QueryDataWalks {
    return (query as { readonly [impl]: QueryDataWalks })[impl]
}

/**
 * Whether every `allowWhen` / `disallowWhen` gate reachable from the
 * built query is open — i.e. whether the query would render instead of
 * throwing. Walks `isAllowed`.
 */
export function isQueryAllowed(query: unknown): boolean {
    const data = dataOf(query)
    return data.isAllowed(data.sqlBuilder, 'allowed')
}

/**
 * Whether the built query contains an aggregation anywhere the walker
 * reaches — projected columns (including nested/compound projections),
 * `where` / `having` / `groupBy` / `orderBy`, join `on` conditions,
 * `limit` / `offset`, `customizeQuery` fragments, CTEs, and the arms of
 * a compound (`union`, `intersect`, …). Walks `contains`, looking for an
 * aggregate also inside the selects of the query.
 *
 * ```ts
 * const query = ctx.conn.selectFrom(tIssue)
 *     .selectOneColumn(ctx.conn.count(tIssue.id))
 * expect(queryHasAggregation(query)).toBe(true)
 * ```
 */
export function queryHasAggregation(query: unknown): boolean {
    const data = dataOf(query)
    return data.contains(data.sqlBuilder, aggregatesAlsoInsideSelects)
}

// --- old-values / values-for-insert discovery: two visibilities ---
//
// The `oldValues()` / `valuesForInsert()` pseudo-tables have TWO distinct
// discovery questions, and this seam is named to keep them apart so an
// EXTERIOR counterpart can be added later without renaming what exists:
//
//   * INTERIOR ("…DiscoveredBy") — what pseudo-table did a mutation find
//     INSIDE ITSELF (its own RETURNING projection / on-conflict predicate)?
//     Read from the `oldValues` / `valuesForInsert` FIELD the builder
//     keeps to shape its own SQL. Implemented below — it is all the campaign
//     needs, because building the mutation already EXECUTES the value-source
//     `get*` recursion and the field pins its accumulated result.
//
//   * EXTERIOR ("…ExposedBy", NOT YET IMPLEMENTED) — when an OUTER walker
//     looks at an operand, does IT expose a pseudo-table outward? That is the
//     `getOldValues` / `getValuesForInsert(discovery)` METHOD. A mutation
//     query builder answers `undefined` on purpose (it does not surface its
//     internal discovery to an enclosing query); a value source recurses; a
//     table clone returns itself. Add `oldValuesTableExposedBy(query,
//     operand)` / `valuesForInsertTableExposedBy(...)` here if a test ever
//     needs to pin the outward-facing method directly.
//
// So: the METHODS are exterior; the FIELDS (read below) are interior; and the
// interior field is POPULATED BY running the exterior walker over the
// mutation's own columns / predicate.

/**
 * INTERIOR: the `oldValues()` pseudo-table an UPDATE discovered inside its own
 * `returning({...})` / `returningOneColumn(...)` projection, or `undefined`.
 * Reads the `oldValues` field of the data of the update (see the visibility note
 * above). The builder also uses this to decide whether to emit the `_old_`
 * subquery, so for UPDATE it is additionally observable in the emitted SQL —
 * the seam just lets a test pin the discovery in isolation.
 *
 * Read after building the fluent chain; no `execute*` is needed.
 *
 * ```ts
 * const query = ctx.conn.update(tIssue).set({ title: '…' })
 *     .where(tIssue.id.equals(1))
 *     .returning({ was: tIssue.oldValues().title })
 * expect(oldValuesTableDiscoveredBy(query)).toBeDefined()
 * ```
 */
export function oldValuesTableDiscoveredBy(mutation: unknown): unknown {
    return dataOf(mutation).oldValues
}

/**
 * INTERIOR: the `valuesForInsert()` pseudo-table an INSERT discovered inside
 * its own on-conflict `doUpdateSet(...).where(...)`, or `undefined`. Reads the
 * `valuesForInsert` field of the data of the insert. On MySQL it decides how the
 * upsert is written (the alias of the new row, by version); elsewhere it writes
 * no SQL of its own, so this seam is what observes the values-for-insert
 * discovery on every database — nesting a
 * `valuesForInsert()` column in different operand positions of the on-conflict
 * predicate (between / `in` / a fragment) and asserting this value is what
 * makes the exterior walker's recursion arms falsifiable.
 *
 * The on-conflict predicate is also what lets a MIXED predicate
 * (`t.col <op> t.valuesForInsert().col`) compile — its source unifies the base
 * table with `NValuesForInsertFrom`, which a standalone expression cannot — so
 * each recursion arm is reachable only through this in-context path.
 * `valuesForInsert()` is typed only inside the on-conflict update set/where,
 * and only on the dialects that expose it (pg / sqlite / mariaDB / mySql).
 * Read after building the fluent chain; no `execute*` is needed.
 *
 * ```ts
 * const query = ctx.conn.insertInto(tIssue).set({ … })
 *     .onConflictOnColumns(tIssue.id)
 *     .doUpdateSet({ title: tIssue.valuesForInsert().title })
 *     .where(tIssue.version.greaterThan(tIssue.valuesForInsert().version))
 * expect(valuesForInsertTableDiscoveredBy(query)).toBeDefined()
 * ```
 */
export function valuesForInsertTableDiscoveredBy(mutation: unknown): unknown {
    return dataOf(mutation).valuesForInsert
}
