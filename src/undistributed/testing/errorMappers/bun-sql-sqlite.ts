// The error mapper of the driver bun-sql-sqlite, for the tests of test/: apart from index.ts because it loads its driver.

export {
    getBunSqlSqliteErrorReason,
    isBunSqlSqliteError,
} from '../../../queryRunners/sqlite/errorMappers/BunSqlSqliteErrorMapper.js'
