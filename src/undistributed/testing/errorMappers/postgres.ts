// The error mapper of the driver postgres, for the tests of test/: apart from index.ts because it loads its driver.

export {
    getPostgresJsErrorReason,
    isPostgresJsError,
} from '../../../queryRunners/postgreSql/errorMappers/PostgresJsErrorMapper.js'
