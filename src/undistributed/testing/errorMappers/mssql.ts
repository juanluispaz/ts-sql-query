// The error mapper of the driver mssql, for the tests of test/: apart from index.ts because it loads its driver.

export {
    getMssqlErrorReason,
    isMssqlError,
} from '../../../queryRunners/sqlServer/errorMappers/MssqlErrorMapper.js'
