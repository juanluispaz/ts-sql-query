// The error mapper of the driver mariadb, for the tests of test/: apart from index.ts because it loads its driver.

export {
    getMariaDbErrorReason,
    isMariaDbError,
} from '../../../queryRunners/mySqlMariaDB/errorMappers/MariaDBErrorMapper.js'
