// The error mapper of the driver bun-sql-mysql, for the tests of test/: apart from index.ts because it loads its driver.

export {
    getBunSqlMySqlErrorReason,
    isBunSqlMySqlAnyError,
} from '../../../queryRunners/mySqlMariaDB/errorMappers/BunSqlMySqlErrorMapper.js'
