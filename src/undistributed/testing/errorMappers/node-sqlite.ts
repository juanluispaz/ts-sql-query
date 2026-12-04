// The error mapper of the driver node-sqlite, for the tests of test/: apart from index.ts because it loads its driver.

export {
    getNodeSqliteErrorReason,
    isNodeSqliteError,
} from '../../../queryRunners/connectorErrorMappers/NodeSqliteErrorMapper.js'
