// The internal names a test of test/ (a *.test.ts) imports because no path of the package exports them and the public
// surface shows them only through a much heavier route. Not a path of the package (src/undistributed is not
// distributed) and nothing of src/ imports it; the shared infrastructure of the tests has its own module, infra.ts.
// tests:audit (rule non-public-api) checks that a test imports from here only by name, only what no path of the package
// exports, and that each export says why it is here and why there is no other way.

// The key of the state of a library object: QueryBuilderCopies.test.ts checks that a copy of a query keeps every field
// of its data in the same order, the shape the hot path relies on, which no result of a query shows
export { impl } from '../../nodes/impl.js'

// The type of the context of a query: QueryRunnerFunctions sets in one what a SQL builder would set (where the query
// was executed); the runner tests make one with test/lib/queryContextWithoutConnection.ts. Only the library makes a
// context, and the user has only the one of a connection
export { type QueryContextImpl } from '../../queryRunners/QueryContextImpl.js'

// The mapping of the SQLite engine every SQLite driver shares: SqliteDatabaseErrorMapper.synthetic.test.ts covers the
// result codes and messages no in-memory database raises; through a runner each case would need the driver that gives
// that shape of error
export { type SqliteEngineError, getSqliteEngineErrorReason } from '../../queryRunners/sqlite/errorMappers/SqliteErrorMapper.js'

// The mapper of each driver: the synthetic tests of test/runners/general/mappers/ give each one the errors no engine
// raises on demand (a socket reset, a pool closed, a corrupted file); the query runner reaches its mapper only from an
// instance, which needs the driver it wraps (a connection, a pool), and no path of the package exports the mappers
export { getPgErrorReason, isPgError } from '../../queryRunners/postgreSql/errorMappers/PgErrorMapper.js'
export { getPgLiteErrorReason, isPgLiteError } from '../../queryRunners/postgreSql/errorMappers/PgLiteErrorMapper.js'
export { getPostgresJsErrorReason, isPostgresJsError } from '../../queryRunners/postgreSql/errorMappers/PostgresJsErrorMapper.js'
export { getBunSqlPostgresErrorReason, isBunSqlPostgresError } from '../../queryRunners/postgreSql/errorMappers/BunSqlPostgresErrorMapper.js'
export { getMySql2ErrorReason, isMySql2Error } from '../../queryRunners/mySqlMariaDB/errorMappers/MySql2ErrorMapper.js'
export { getMariaDBErrorReason, isMariaDBError } from '../../queryRunners/mySqlMariaDB/errorMappers/MariaDBErrorMapper.js'
export { getBunSqlMySqlErrorReason, isBunSqlMySqlAnyError } from '../../queryRunners/mySqlMariaDB/errorMappers/BunSqlMySqlErrorMapper.js'
export { getBetterSqlite3ErrorReason, isBetterSqlite3Error } from '../../queryRunners/sqlite/errorMappers/BetterSqlite3ErrorMapper.js'
export { getBunSqliteErrorReason, isBunSqliteError } from '../../queryRunners/sqlite/errorMappers/BunSqliteErrorMapper.js'
export { getBunSqlSqliteErrorReason, isBunSqlSqliteError } from '../../queryRunners/sqlite/errorMappers/BunSqlSqliteErrorMapper.js'
export { getNodeSqliteErrorReason, isNodeSqliteError } from '../../queryRunners/sqlite/errorMappers/NodeSqliteErrorMapper.js'
export { getSqlite3WasmOO1ErrorReason, isSqlite3WasmOO1Error } from '../../queryRunners/sqlite/errorMappers/Sqlite3WasmOO1ErrorMapper.js'
export { getMssqlErrorReason, isMssqlError } from '../../queryRunners/sqlServer/errorMappers/MssqlErrorMapper.js'
export { getOracleDBErrorReason, isOracleDBError } from '../../queryRunners/oracle/errorMappers/OracleDBErrorMapper.js'

// The options of Temporal as the library normalizes them: the tests compare thousands of combinations with Temporal by
// their normalized value, which the public surface shows only in the SQL of each database or by executing it
export { durationTotalOf } from '../../typeSystem/temporalOptions/durationTotal.js'
export { instantDifferenceOptionsOf, instantRoundingOf } from '../../typeSystem/temporalOptions/instantOptions.js'
export { plainTemporalDifferenceOf } from '../../typeSystem/temporalOptions/plainTemporalDifference.js'
export { plainTemporalFieldsOf } from '../../typeSystem/temporalOptions/plainTemporalFields.js'
export { plainTemporalRoundingOf } from '../../typeSystem/temporalOptions/plainTemporalRounding.js'
export { offsetNanosecondsOf } from '../../typeSystem/temporalOptions/zonedOptions.js'

// What each query runner hands its driver for a temporal value: the round trip on the engines is tested by the runner
// tests, and seeing this without it would need a fake client of each driver (mssql and oracledb are heavy to fake)
export { postgreSqlDriverParams } from '../../queryRunners/postgreSql/postgreSqlParamTypes.js'
export { mySqlMariaDBDriverParams } from '../../queryRunners/mySqlMariaDB/mySqlMariaDBParamTypes.js'
export { sqlServerTemporalDate } from '../../queryRunners/sqlServer/sqlServerParamTypes.js'
export { oraclePlainTemporalForm } from '../../queryRunners/oracle/oracleParamTypes.js'

// The duration of fields of the query as the SQL builders read it: DurationFieldsGuard.test.ts checks that a field
// neither a number nor a value of the query is an internal error, which the public surface never gives (durationArgument
// rejects such a field first) and only a new path that creates the duration without that check would reach
export { newDurationOfFieldsValueSource } from '../../nodes/durationOfFields.js'

// The ISO text of a duration (with and without weeks) and the parts a duration adds to a date, a time or a timestamp:
// DurationValues.test.ts writes the expected rows with them (Temporal's toString is wrong on Node 26.1) and checks the
// rule of the parts every SQL builder shares, which the public surface shows only in the SQL of each database
export { durationIsoText, durationIsoTextWithoutWeeks, durationPartsFor } from '../../values/temporal/durationValues.js'

// Whether the process, a session or a zone name is UTC: ProcessTimeZone.test.ts checks the table of names and offsets,
// which the public surface shows only through a runner with a fake driver per name
export { isProcessInUtc, isUtcSessionTimeZone, isUtcTimeZoneName } from '../../queryRunners/processTimeZone.js'
