// The error mapper of the driver pglite, for the tests of test/: apart from index.ts because it loads its driver.

export {
    getPgLiteErrorReason,
    isPgLiteError,
} from '../../../queryRunners/postgreSql/errorMappers/PgLiteErrorMapper.js'
