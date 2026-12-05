// The error mapper of the driver pg, for the tests of test/: apart from index.ts because it loads its driver.

export {
    getPgErrorReason,
    isPgError,
} from '../../../queryRunners/postgreSql/errorMappers/PgErrorMapper.js'
