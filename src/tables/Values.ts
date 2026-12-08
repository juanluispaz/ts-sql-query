import type { ValuesLike, NoTableOrViewRequiredOfSameDB, ConnectionLike } from './TableOrViewLike.js'
import { TableOrViewRoot } from './TableOrViewRoot.js'
import { aliasedCopy, leftJoinCopy, leftJoinCopyWithoutAlias, declaredColumn, virtualColumnOfFragment } from './tableOrViewMembers.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { AliasedTableOrView, AsAliasedForUseInLeftJoin, AsForUseInLeftJoin } from './tableOrViewTypes.js'
import type { Column } from './Column.js'
import { flattenSets } from './columnPaths.js'
import { asColumn, asOptionalColumn, asDBColumnValueSource } from '../nodes/column.js'
import { isColumn } from '../nodes/nodeQuestions.js'
import { isValueSource } from '../nodes/valueSourceRoot.js'
import type { connection, dontCallConstructor, tableOrView, source, sourceKind } from '../vocabulary/marks.js'
import type { MandatoryInsertSets } from '../expressions/insert.js'
import type { NDBWithType, NGetNameFrom, NNoTableOrViewRequiredFrom, NSourceAllowingNoTableOrViewRequired, NValues } from '../vocabulary/sourceName.js'
import { isUsableValue, type ColumnsObject } from './queryColumns.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { isObjectLike } from '../objects/plainObjects.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { DataTypeName, DataTypeValueSourceOfName, DataTypeInputOfName, DataTypeFragmentOfName } from '../typeSystem/dataTypeNames.js'
import type { AnyTypeClass, ValueSourceLike, TypeClass, ValueSource } from '../typeSystem/base.js'
import type { AnyNullableType } from '../typeSystem/nullable.js'
import type { FragmentExpression } from '../typeSystem/fragments.js'
// Registers the data types of the library (the only module with side effects)
import '../typeSystem/registerDataTypes.js'
import { impl, rootHiddenFromTypeScript } from '../nodes/impl.js'
import { ValuesImpl } from './TableOrViewImpl.js'

/**
 * Values at run time: a TableOrViewRoot with its rows, written as a `with`. ValuesOf extends it through a cast TypeScript
 * doesn't see, so the public type has only what ValuesOf declares
 */
class ValuesRoot extends TableOrViewRoot {
    declare readonly [impl]: ValuesImpl

    constructor(name: string, values: object[]) {
        super(new ValuesImpl(name, values))
    }
}

/** Values the user holds, as the ValuesRoot they are at run time, which their public type hides (CONVENTIONS §2.8) */
function valuesRootOf(values: object): ValuesRoot {
    return values as unknown as ValuesRoot
}

/** A copy with the same rows, written with the `with` of the values it was made from */
function copyOfValues(values: ValuesRoot): ValuesRoot {
    const original = values[impl]
    const result = new (values.constructor as new (name: string, values: object[]) => ValuesRoot)(original.name, original.values)
    result[impl].source = original.source || original
    setColumnsName(result, '')
    return result
}

/** Each column is named by its path in the values, which is how the rows give its value */
function setColumnsName(columns: ColumnsObject, prefix: string): void {
    for (const prop in columns) {
        const column = columns[prop]
        if (!isUsableValue(column, columns)) {
            continue
        }
        if (isColumn(column)) {
            const nodeColumn = asDBColumnValueSource(column)
            // The columns of the values being created
            nodeColumn[impl].name = prefix + prop
        } else if (isValueSource(column)) {
            continue // Computed value
        } else {
            setColumnsName(column, prefix + prop + '.')
        }
    }
}

const ValuesRuntime = rootHiddenFromTypeScript<abstract new (name: string, values: object[]) => object>(ValuesRoot)

/** Values: at run time a ValuesRoot, which TypeScript doesn't see */
class ValuesOf<SOURCE extends NValues<any, any>> extends ValuesRuntime implements ValuesLike<SOURCE> {
    /** For TypeScript only: what the values are, their source and their kind */
    declare readonly [tableOrView]: true
    declare [source]: SOURCE
    declare [sourceKind]: 'values'

    constructor(name: string, values: object[]) {
        super(name, values)
    }

    /**
     * A copy of the table or view with another name in the query (its alias), to use it twice, as in a join of a table
     * with itself
     */
    as<ALIAS extends string>(as: ALIAS): AliasedTableOrView<this, ALIAS> {
        return aliasedCopy(this, copyOfValues(valuesRootOf(this)), as)
    }
    /**
     * A copy of the table or view for a left join, where every column is optional: a row without a matching row gets
     * null in them. A left join takes only this copy
     */
    forUseInLeftJoin(): AsForUseInLeftJoin<this> {
        return leftJoinCopyWithoutAlias(this.forUseInLeftJoinAs(''))
    }
    /**
     * As `forUseInLeftJoin`, with another name in the query (its alias), to use it twice, as in a left join of a table
     * with itself
     */
    forUseInLeftJoinAs<ALIAS extends string>(as: ALIAS): AsAliasedForUseInLeftJoin<this, ALIAS> {
        return leftJoinCopy(this, copyOfValues(valuesRootOf(this)), as)
    }

    /**
     * Declares a required column of the values, with the data type given by its name, like `'int'`, or its class,
     * converted by the type adapter given, if any: each row gives its value, by the name of the property
     */
    protected column<TYPE extends DataTypeName>(type: TYPE, adapter?: TypeAdapter): DataTypeValueSourceOfName<TYPE, SOURCE, 'required'> & Column
    /**
     * Declares a required column of the values, with the data type given by its name, like `'int'`, or its class,
     * converted by the type adapter given, if any: each row gives its value, by the name of the property
     */
    protected column<TYPE extends AnyNullableType>(type: TypeClass<TYPE>, adapter?: TypeAdapter): ValueSource<SOURCE, TYPE, 'required'> & Column
    protected column(type: string | AnyTypeClass, adapter?: TypeAdapter): unknown {
        // Returns unknown: the type of the signature reaches TS2589 (excessively deep instantiation)
        // A `Values` view is writable: each real column receives a value in the
        // provided rows, so it must carry the writable-column marker (like a
        // table column, not a read-only view column). `asColumn()` sets it,
        // matching `optionalColumn` below. See `Column.ts` for the model.
        return asColumn(declaredColumn(this, '', type, adapter))
    }

    /**
     * Declares an optional column of the values, with the data type given by its name, like `'int'`, or its class,
     * converted by the type adapter given, if any: a row can leave it out, or give null
     */
    protected optionalColumn<TYPE extends DataTypeName>(type: TYPE, adapter?: TypeAdapter): DataTypeValueSourceOfName<TYPE, SOURCE, 'optional'> & Column
    /**
     * Declares an optional column of the values, with the data type given by its name, like `'int'`, or its class,
     * converted by the type adapter given, if any: a row can leave it out, or give null
     */
    protected optionalColumn<TYPE extends AnyNullableType>(type: TypeClass<TYPE>, adapter?: TypeAdapter): ValueSource<SOURCE, TYPE, 'optional'> & Column
    protected optionalColumn(type: string | AnyTypeClass, adapter?: TypeAdapter): unknown {
        // Returns unknown: the type of the signature reaches TS2589 (excessively deep instantiation)
        return asOptionalColumn(declaredColumn(this, '', type, adapter))
    }

    /**
     * Declares a required column that isn't in the database: the function receives a SQL fragment of the data type
     * given by its name, like `'int'`, or its class and returns the computation, written in the query each time the
     * column is used. It can be read, but not set
     */
    protected virtualColumnFromFragment<TYPE extends DataTypeName>(
        type: TYPE,
        fn: (
            fragment: DataTypeFragmentOfName<TYPE, NNoTableOrViewRequiredFrom<SOURCE>, 'required'>,
        ) => DataTypeInputOfName<TYPE, NSourceAllowingNoTableOrViewRequired<SOURCE>, 'required'>,
        adapter?: TypeAdapter,
    ): DataTypeValueSourceOfName<TYPE, SOURCE, 'required'>
    /**
     * Declares a required column that isn't in the database: the function receives a SQL fragment of the data type
     * given by its name, like `'int'`, or its class and returns the computation, written in the query each time the
     * column is used. It can be read, but not set
     */
    protected virtualColumnFromFragment<TYPE extends AnyNullableType>(
        type: TypeClass<TYPE>,
        fn: (
            fragment: FragmentExpression<NNoTableOrViewRequiredFrom<SOURCE>, TYPE, 'required'>,
        ) => ValueSourceLike<NSourceAllowingNoTableOrViewRequired<SOURCE>, TYPE, 'required'>,
        adapter?: TypeAdapter,
    ): ValueSource<SOURCE, TYPE, 'required'>
    protected virtualColumnFromFragment(type: string | AnyTypeClass, fn: (fragment: never) => AnyValueSource, adapter?: TypeAdapter): unknown {
        // Returns unknown: the type of the signature reaches TS2589 (excessively deep instantiation)
        return virtualColumnOfFragment(type, fn, 'required', adapter)
    }

    /**
     * Declares an optional column that isn't in the database: the function receives a SQL fragment of the data type
     * given by its name, like `'int'`, or its class and returns the computation, written in the query each time the
     * column is used. It can be read, but not set
     */
    protected optionalVirtualColumnFromFragment<TYPE extends DataTypeName>(
        type: TYPE,
        fn: (
            fragment: DataTypeFragmentOfName<TYPE, NNoTableOrViewRequiredFrom<SOURCE>, 'optional'>,
        ) => DataTypeInputOfName<TYPE, NSourceAllowingNoTableOrViewRequired<SOURCE>, 'optional'>,
        adapter?: TypeAdapter,
    ): DataTypeValueSourceOfName<TYPE, SOURCE, 'optional'>
    /**
     * Declares an optional column that isn't in the database: the function receives a SQL fragment of the data type
     * given by its name, like `'int'`, or its class and returns the computation, written in the query each time the
     * column is used. It can be read, but not set
     */
    protected optionalVirtualColumnFromFragment<TYPE extends AnyNullableType>(
        type: TypeClass<TYPE>,
        fn: (
            fragment: FragmentExpression<NNoTableOrViewRequiredFrom<SOURCE>, TYPE, 'optional'>,
        ) => ValueSourceLike<NSourceAllowingNoTableOrViewRequired<SOURCE>, TYPE, 'optional'>,
        adapter?: TypeAdapter,
    ): ValueSource<SOURCE, TYPE, 'optional'>
    protected optionalVirtualColumnFromFragment(type: string | AnyTypeClass, fn: (fragment: never) => AnyValueSource, adapter?: TypeAdapter): unknown {
        // Returns unknown: the type of the signature reaches TS2589 (excessively deep instantiation)
        return virtualColumnOfFragment(type, fn, 'optional', adapter)
    }
}

/**
 * Rows given from your code that a query uses as a table, written in a `with`: to change several rows in one query,
 * each with its own values. Extend it, with your connection and a unique name of yours, declare each column with
 * `column` or `optionalColumn`, and create it with `Values.create`
 */
export class Values<
    CONNECTION extends ConnectionLike<NDBWithType<'postgreSql' | 'sqlite' | 'sqlServer' | 'oracle' | 'mariaDB' | 'mySql'>>,
    NAME extends string,
> extends ValuesOf<NValues<CONNECTION[typeof connection], NAME>> {
    constructor(name: NAME, values: OpaqueValues) {
        super(name, rowsOfOpaqueValues(values))
    }

    /**
     * Creates the values: an instance of the class given, with its name in the query and the rows, at least one (with
     * none it throws `CONSTANT_VALUES_VIEW_CANNOT_BE_EMPTY`). The rows go in the query as parameters, and the query
     * uses them as a table
     */
    static create<T extends ValuesLike<any>>(
        type: new (name: NGetNameFrom<T[typeof source]>, values: OpaqueValues) => T,
        name: NGetNameFrom<T[typeof source]>,
        values: ReadonlyArray<MandatoryInsertSets<T, NoTableOrViewRequiredOfSameDB<T> | T, undefined>>,
    ): T {
        if (values.length <= 0) {
            throw new TsSqlProcessingError({ reason: 'CONSTANT_VALUES_VIEW_CANNOT_BE_EMPTY' }, 'Values requires at least one element in the list')
        }
        const result = new type(name, opaqueValuesOf(values))
        const root = valuesRootOf(result)
        setColumnsName(root, '')
        // The rows, with the columns named by their path
        const rows: object[] = []
        for (let i = 0, length = values.length; i < length; i++) {
            const row: unknown = values[i]
            if (!isObjectLike(row) || typeof row === 'function' || Array.isArray(row)) {
                // A row of code without types or read from JSON: a column can't read its value from it
                throw new TsSqlProcessingError(
                    { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: row, typeName: 'row', rowIndex: i, tableName: name },
                    'Invalid row ' + i + ' of the values ' + name + ', which must be an object with the value of each column: ' + valueForMessage(row),
                )
            }
            rows.push(flattenSets(result, undefined, row))
        }
        root[impl].values = rows
        return result
    }
}

/** The rows given to `Values.create`, as the class of the user receives them: its constructor doesn't show their type */
function opaqueValuesOf(rows: readonly unknown[]): OpaqueValues {
    return rows as unknown as OpaqueValues
}

/** The rows the class of the user received from `Values.create`: the array of objects given to it */
function rowsOfOpaqueValues(values: OpaqueValues): object[] {
    return values as unknown as object[]
}

/** The rows of `Values`, which only `Values.create` gives: the constructor isn't called directly */
export interface OpaqueValues {
    [dontCallConstructor]: 'use Values.create(type, name, values) instead'
}
