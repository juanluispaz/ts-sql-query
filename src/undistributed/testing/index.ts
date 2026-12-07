// The internal names a test of test/ (a *.test.ts) imports because no path of the package exports them and the public
// surface shows them only through a much heavier route. Not a path of the package (src/undistributed is not
// distributed) and nothing of src/ imports it; the shared infrastructure of the tests has its own module, infra.ts.
// tests:audit (rule non-public-api) checks that a test imports from here only by name, only what no path of the package
// exports, and that each export says why it is here and why there is no other way.

// The key of the state of a library object: QueryBuilderCopies.test.ts checks that a copy of a query keeps every field
// of its data in the same order, the shape the hot path relies on, which no result of a query shows
export { impl } from '../../nodes/impl.js'

// The context of a query and of its parameters: the runner tests that send SQL written by hand (QueryRunnerFunctions,
// the Oracle binds and result types) set what a SQL builder would set, as no query built by a connection gives that SQL
export { queryContextOf, queryParamContextOf } from '../../queryRunners/QueryContextImpl.js'

// The mapping of the SQLite engine every SQLite driver shares: SqliteDatabaseErrorMapper.synthetic.test.ts covers the
// result codes and messages no in-memory database raises; through a runner each case would need the driver that gives
// that shape of error
export { type SqliteEngineError, getSqliteEngineErrorReason } from '../../queryRunners/sqlite/errorMappers/SqliteErrorMapper.js'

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

// The ISO text of a duration (with and without weeks) and the parts a duration adds to a date, a time or a timestamp:
// DurationValues.test.ts writes the expected rows with them (Temporal's toString is wrong on Node 26.1) and checks the
// rule of the parts every SQL builder shares, which the public surface shows only in the SQL of each database
export { durationIsoText, durationIsoTextWithoutWeeks, durationPartsFor } from '../../values/temporal/durationValues.js'

// Whether the process, a session or a zone name is UTC: ProcessTimeZone.test.ts checks the table of names and offsets,
// which the public surface shows only through a runner with a fake driver per name
export { isProcessInUtc, isUtcSessionTimeZone, isUtcTimeZoneName } from '../../queryRunners/processTimeZone.js'

// The classes of the statements and the interfaces of their states: StatementConformance.test.ts checks that each
// class serves every state of its interfaces, what an `implements` would check if a state could be implemented (its
// members not allowed are compile errors). No path of the package exports them: the states are intermediate types,
// and the classes are never seen by the user
export type { DeleteQueryBuilder } from '../../queryBuilders/DeleteQueryBuilder.js'
export type {
    DeleteExpression,
    ExecutableDelete,
    ComposableCustomizableExecutableDelete,
    ExecutableDeleteReturning,
    CustomizableExecutableDeleteProjectableAsNullable,
} from '../../expressions/delete.js'
export type { UpdateQueryBuilder } from '../../queryBuilders/UpdateQueryBuilder.js'
export type {
    UpdateExpression,
    ExecutableUpdate,
    ExecutableUpdateReturning,
    CustomizableExecutableUpdateReturning,
    CustomizableExecutableUpdateProjectableAsNullable,
} from '../../expressions/update.js'
export type { CompoundSelectQueryBuilder, SelectQueryBuilder } from '../../queryBuilders/SelectQueryBuilder.js'
export type { CompoundSelectExpression, ConnectByExpression, SelectExpression, SubSelectExpression } from '../../expressions/select.js'
export type { InsertQueryBuilder } from '../../queryBuilders/InsertQueryBuilder.js'
export type {
    ComposableCustomizableExecutableInsert,
    ComposableCustomizableExecutableInsertOptionalProjectableAsNullable,
    ComposableCustomizableExecutableInsertProjectableAsNullable,
    CustomizableExecutableInsert,
    CustomizableExecutableInsertDefaultValues,
    CustomizableExecutableInsertFromSelect,
    CustomizableExecutableInsertFromSelectOnConflict,
    CustomizableExecutableInsertFromSelectOnConflictOptional,
    CustomizableExecutableInsertReturningLastInsertedId,
    CustomizableExecutableMultipleInsert,
    CustomizableExecutableMultipleInsertOnConflict,
    CustomizableExecutableMultipleInsertOnConflictOptional,
    CustomizableExecutableSimpleInsert,
    CustomizableExecutableSimpleInsertOnConflict,
    CustomizableExecutableSimpleInsertOnConflictOptional,
    ExecutableInsert,
    ExecutableInsertReturning,
    ExecutableInsertReturningLastInsertedId,
    InsertExpression,
    InsertOnConflictSetsExpression,
    InsertRowsExpression,
    InsertValuesExpression,
    OnConflictDoInsertFromSelect,
    OnConflictDoMultipleInsert,
    OnConflictDoSimpleInsert,
    OnConflictDoUpdateWhere,
    OnConflictOnColumnWhere,
    ShapedInsertOnConflictSetsExpression,
} from '../../expressions/insert.js'
