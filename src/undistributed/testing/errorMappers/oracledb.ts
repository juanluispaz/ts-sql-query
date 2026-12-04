// The error mapper of the driver oracledb, for the tests of test/: apart from index.ts because it loads its driver.

export {
    getOracleDBErrorReason,
    isOracleDBError,
} from '../../../queryRunners/connectorErrorMappers/OracleDBErrorMapper.js'
