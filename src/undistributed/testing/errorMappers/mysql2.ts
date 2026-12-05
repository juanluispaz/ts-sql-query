// The error mapper of the driver mysql2, for the tests of test/: apart from index.ts because it loads its driver.

export {
    getMySql2ErrorReason,
    isMySql2Error,
} from '../../../queryRunners/mySqlMariaDB/errorMappers/MySql2ErrorMapper.js'
