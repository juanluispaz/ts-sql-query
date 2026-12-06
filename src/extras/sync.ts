import { TsSqlProcessingError } from '../errors/TsSqlError.js'

const unset: unique symbol = Symbol('ts-sql-query.unset')

/**
 * Unwraps the result of a synchronous promise in a blocking manner, similar to
 * how `await` unwraps regular promises.
 *
 * When used with a promise implementation that resolves synchronously (and does
 * not defer `.then` execution) — typically [`synchronous-promise`](https://www.npmjs.com/package/synchronous-promise)
 * combined with a synchronous database query runner such as `BetterSqlite3QueryRunner`,
 * `NodeSqliteQueryRunner`, `BunSqliteQueryRunner` or `Sqlite3WasmOO1QueryRunner`
 * (PGlite is asynchronous, so `PgLiteQueryRunner` can't be used with it) — this
 * allows interacting with `ts-sql-query` in a fully synchronous style.
 *
 * The promise passed to `sync()` must be truly synchronous; if it has not
 * resolved (or rejected) by the time `.then(...)` returns, this function throws
 * a `TsSqlProcessingError` with the `SYNCHRONOUS_PROMISE_EXPECTED` reason,
 * preventing accidental misuse from any real async operation slipping in.
 */
export function sync<T>(promise: Promise<T>): T {
    let result: T | typeof unset = unset
    let error: unknown | typeof unset = unset

    promise.then(
        (r) => (result = r),
        (e) => (error = e),
    )

    if (error !== unset) {
        throw error
    }

    if (result !== unset) {
        return result
    }

    throw new TsSqlProcessingError(
        { reason: 'SYNCHRONOUS_PROMISE_EXPECTED' },
        'You performed a real async operation (not a synchronous database call) ' +
            'inside a function meant to execute synchronous database queries.',
    )
}
