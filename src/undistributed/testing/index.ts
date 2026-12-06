// The internal names the tests of test/ use and the paths of version 2 don't export, so a test imports from here and
// not from the module where a name is defined: the modules of src/ can move without changing the tests. Not a path
// of the package (src/undistributed is not distributed) and nothing of src/ imports it. The error mappers of each
// driver are in errorMappers/, one file per driver, because they load their driver.

// The key of the state of a library object: test/lib/queryIntrospection.ts reads the walks of a query (whether it is
// allowed, whether it has an aggregation, what pseudo-tables it discovers), and QueryBuilderCopies.test.ts checks that
// a copy of a query keeps every field of its data, in the same order (the shape the hot path relies on)
export {
    impl,
} from '../../nodes/impl.js'

// The context of a query and of its parameters, as the query runners read it
export {
    queryContextOf,
    queryParamContextOf,
} from '../../queryRunners/QueryContextImpl.js'

// The base of the query runners that wrap another one
export {
    ChainedQueryRunner,
} from '../../queryRunners/ChainedQueryRunner.js'

// The error mappers of each database, shared by its drivers
export {
    getMySqlMariaDBEngineErrorReason,
    isMySqlMariaDBEngineError,
} from '../../queryRunners/mySqlMariaDB/errorMappers/MySqlMariaDBErrorMapper.js'

export {
    type OracleEngineError,
    getOracleEngineErrorReason,
} from '../../queryRunners/oracle/errorMappers/OracleErrorMapper.js'

export {
    type PostgresEngineError,
    getPostgresEngineErrorReason,
} from '../../queryRunners/postgreSql/errorMappers/PostgresErrorMapper.js'

export {
    type SqlServerEngineError,
    getSqlServerEngineErrorReason,
} from '../../queryRunners/sqlServer/errorMappers/SqlServerErrorMapper.js'

export {
    type SqliteEngineError,
    getSqliteEngineErrorReason,
} from '../../queryRunners/sqlite/errorMappers/SqliteErrorMapper.js'

// The internal types and classes of the type system
export {
    AggregatedArrayProjectableAsNullableType,
    AggregatedArrayType,
    AggregatedArraysType,
} from '../../typeSystem/aggregatedArrays.js'

export {
    type ArgForFn,
    Argument,
    type MapArgumentToValueSource,
    type TypeOfArgument,
} from '../../typeSystem/arguments.js'

export {
    type AnyType,
    BaseType,
    type ILogicalValueSource,
    type IValueSource,
    type RemapIValueSourceType,
    type RemapValueSourceType,
    type RemapValueSourceTypeWithOptionalType,
} from '../../typeSystem/base.js'

export {
    type DataTypeOfName,
} from '../../typeSystem/dataTypeNames.js'

export {
    __registeredDataType,
} from '../../typeSystem/dataTypeRegistry.js'

export {
    AlwaysIfType,
    type AlwaysIfValueSource,
    BooleanConditionType,
    ConditionType,
    IfType,
} from '../../typeSystem/logical.js'

export {
    NullableType,
} from '../../typeSystem/nullable.js'

export {
    NumberType,
} from '../../typeSystem/number.js'

export {
    StringsType,
} from '../../typeSystem/strings.js'

export {
    type AnyValueSource,
    type MergeRequired,
    type OptionalType,
    type OptionalTypeRequiredOrAny,
    type TypedValueSource,
} from '../../typeSystem/valueSource.js'

// The internal types of the dynamic conditions
export {
    type FilterTypeOf,
    type MapValueSourceToFilter,
} from '../../expressions/dynamicConditionUsingFilters.js'

// The internal helpers: the parameters each driver receives, the temporal conversions, the functions registered in SQLite, the symbols of a value source and the columns
export {
    type Column,
} from '../../tables/Column.js'

export {
    durationTotalOf,
} from '../../typeSystem/temporalOptions/durationTotal.js'

export {
    durationIsoText,
    durationIsoTextWithoutWeeks,
    durationPartsFor,
} from '../../values/temporal/durationValues.js'

export {
    instantDifferenceOptionsOf,
    instantRoundingOf,
} from '../../typeSystem/temporalOptions/instantOptions.js'

export {
    mySqlMariaDBDriverParams,
} from '../../queryRunners/mySqlMariaDB/mySqlMariaDBParamTypes.js'

export {
    oraclePlainTemporalForm,
} from '../../queryRunners/oracle/oracleParamTypes.js'

export {
    parseZonedDateTimeText,
} from '../../values/temporal/plainDateTimeText.js'

export {
    plainTemporalDifferenceOf,
} from '../../typeSystem/temporalOptions/plainTemporalDifference.js'

export {
    plainTemporalFieldsOf,
} from '../../typeSystem/temporalOptions/plainTemporalFields.js'

export {
    plainTemporalRoundingOf,
} from '../../typeSystem/temporalOptions/plainTemporalRounding.js'

export {
    postgreSqlDriverParams,
} from '../../queryRunners/postgreSql/postgreSqlParamTypes.js'

export {
    isProcessInUtc,
    isUtcSessionTimeZone,
    isUtcTimeZoneName,
} from '../../queryRunners/processTimeZone.js'

export {
    sqlServerTemporalDate,
} from '../../queryRunners/sqlServer/sqlServerParamTypes.js'

export {
    sqliteScalarFunctions,
} from '../../queryRunners/sqlite/functions/sqliteFunctions.js'

export {
    typeName,
    valueSourceType,
} from '../../vocabulary/symbols.js'

export {
    offsetNanosecondsOf,
} from '../../typeSystem/temporalOptions/zonedOptions.js'
