// sqlite `newest` / `bun_sqlite-sync` — the bun_sqlite runner driven in
// SYNCHRONOUS mode: runner + mock resolve through SynchronousPromise, so every
// query is unwrapped with sync() instead of await. Same SQL/params/values as the
// async bun_sqlite cell; only the execution style differs. See
// docs/advanced/running-queries/synchronous-query-runners.md.

import { createBunSqliteSyncTestContext } from '../../runners.js'

export const ctx = createBunSqliteSyncTestContext({
    label: 'newest / bun_sqlite-sync',
    canonicalForDocs: true,
    compatibilityVersion: Number.POSITIVE_INFINITY,
})
