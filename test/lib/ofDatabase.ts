// A query runner that writes the SQL of that database: what a connection of that database does when it receives the
// query runner (useDatabase), for a test that uses the query runner alone.

import type { DatabaseType, QueryRunner } from '#ts-sql-query'

/** The query runner, after useDatabase with that database */
export function ofDatabase<RUNNER extends QueryRunner>(runner: RUNNER, database: DatabaseType): RUNNER {
    runner.useDatabase(database)
    return runner
}
