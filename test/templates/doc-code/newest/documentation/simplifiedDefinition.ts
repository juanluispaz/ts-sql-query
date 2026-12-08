import { describe, test } from '../../../../lib/testRunner.js'
import type { DynamicCondition, DynamicConditionForModel, DynamicDefinitionForModel } from '#ts-sql-query'
import type { OrderByForModel, OrderByMode } from '#ts-sql-query'
import type { ConnectionConfiguration, QueryContext } from '#ts-sql-query'
// The data types the API of `of` names
import type { DataTypeOfClass, EnumType, IntegersType, ScaledBigInt, ScaledBigIntsType, ScaledBigIntTypeClass } from '#ts-sql-query'
void function (
    _dtoc: DataTypeOfClass<any>,
    _et: EnumType<any, any>,
    _it: IntegersType<any, any>,
    _sb: ScaledBigInt<2>,
    _sbt: ScaledBigIntsType<any, any>,
    _sbtc: ScaledBigIntTypeClass<2>,
) {}
// The configuration of a connection, which the API of the type adapters names
void function (_configuration: ConnectionConfiguration) {}
// The context of SQL written by hand, which the API of the connection names
void function (_context: QueryContext) {}

/********************
 * Generated code
 */

describe('simplifiedDefinition documentation', () => {
    test('snippets registered', () => {})

    // Generated code here
})

/********************
 * Noops to make the compiler happy
 */

type RESULT = any
type Default = any
type QueryRunner = any
type OuterJoinSource = any
type Argument<_T, _TYPE_NAME extends string = string> = any
// The name of a data type (a built-in one, or one of the user registered), and the class of a data type: a built-in one,
// like `StringType`, or one of the user
type DataTypeName =
    | 'boolean'
    | 'int'
    | 'bigint'
    | 'double'
    | 'string'
    | 'uuid'
    | 'stringDecimal'
    | 'dnumDecimal'
    | 'localDate'
    | 'localTime'
    | 'localDateTime'
    | (string & {})
type DataTypeClass = any
export type Dnum = readonly [value: bigint, decimals: number]
type DynamicFilter = any
type Filterable = any
type DynamicConditionExtension = any
type RawFragment = any
type CustomizedTableOrView = any
type AnyValueSource = ValueSource<any, any>
type TransactionIsolationLevel = any

void function (
    _c: Connection,
    _v: Values,
    _r: RESULT,
    _d: Default,
    _qr: QueryRunner,
    _ojs: OuterJoinSource,
    _a: Argument<any, any>,
    _dtc: DataTypeClass,
    _dtn: DataTypeName,
    _df: DynamicFilter,
    _f: Filterable,
    _dce: DynamicConditionExtension,
    _rf: RawFragment,
    _ctv: CustomizedTableOrView,
    _avs: AnyValueSource,
    _tis: TransactionIsolationLevel,
) {}
interface ValueSource<T, TYPE_NAME extends string = string> {
    makeCompilerHappy_type: T
    makeCompilerHappy_typeName: TYPE_NAME
}
interface Connection {}
interface Values {}
interface SelectExpression {}

/**
 * Here we use the Subquery type to indicate that you can use any select as subquery
 */
type Subquery = SelectExpression

/**
 * Here we use the CompoundablQuery type to indicate that you can use a select with a compound operator (union, intesect)
 */
type CompoundableSubquery = SelectExpression

void function (
    _s: Subquery,
    _cs: CompoundableSubquery,
    _dc: DynamicCondition<any>,
    _dcfm: DynamicConditionForModel<any>,
    _ddfm: DynamicDefinitionForModel<any>,
    _obfm: OrderByForModel<any>,
    _obm: OrderByMode,
) {}

type MyEnumType = any
type MyEqualableType = any
type MyComparableType = any
type MyNumberType = any
type MyUuidType = any
type MyDateType = any
type MyEnum = any
type MyEqualable = any
type MyComparable = any
type MyNumber = any
type MyUuid = any
type MyDate = any

void function (
    _met: MyEnumType,
    _meqt: MyEqualableType,
    _mct: MyComparableType,
    _mnt: MyNumberType,
    _mut: MyUuidType,
    _mdt: MyDateType,
    _me: MyEnum,
    _meq: MyEqualable,
    _mc: MyComparable,
    _mn: MyNumber,
    _mu: MyUuid,
    _md: MyDate,
) {}

type DatabaseType = any
type PromiseProvider = any
type QueryRunnerName = any
void function (_dt: DatabaseType, _pp: PromiseProvider, _qrn: QueryRunnerName) {}
