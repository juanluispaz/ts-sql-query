// The error mapper of the driver mariadb, for the tests of test/: apart from index.ts because it loads its driver.

export {
    getMariaDBErrorReason,
    isMariaDBError,
} from '../../../queryRunners/mySqlMariaDB/errorMappers/MariaDBErrorMapper.js'
