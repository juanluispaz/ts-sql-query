// The error mapper of the driver bun-sqlite, for the tests of test/: apart from index.ts because it loads its driver.

export {
    getBunSqliteErrorReason,
    isBunSqliteError,
} from '../../../queryRunners/connectorErrorMappers/BunSqliteErrorMapper.js'
