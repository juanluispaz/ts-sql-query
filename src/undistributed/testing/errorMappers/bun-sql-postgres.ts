// The error mapper of the driver bun-sql-postgres, for the tests of test/: apart from index.ts because it loads its driver.

export {
    getBunSqlPostgresErrorReason,
    isBunSqlPostgresError,
} from '../../../queryRunners/postgreSql/errorMappers/BunSqlPostgresErrorMapper.js'
