import type { ViewLike, ConnectionLike } from './TableOrViewLike.js'
import { TableOrViewRuntime } from './TableOrViewRoot.js'
import { newInstanceOf, aliasedCopy, leftJoinCopy, leftJoinCopyWithoutAlias, declaredColumn, virtualColumnOfFragment } from './tableOrViewMembers.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { AliasedTableOrView, AsAliasedForUseInLeftJoin, AsForUseInLeftJoin } from './tableOrViewTypes.js'
import { asOptionalViewColumn } from '../nodes/column.js'
import type { connection, tableOrView, source, sourceKind } from '../vocabulary/marks.js'
import type { NNoTableOrViewRequiredFrom, NSourceAllowingNoTableOrViewRequired, NView } from '../vocabulary/sourceName.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { DataTypeName, DataTypeValueSourceOfName, DataTypeInputOfName, DataTypeFragmentOfName } from '../typeSystem/dataTypeNames.js'
import type { AnyTypeClass, ValueSourceLike, TypeClass, ValueSource } from '../typeSystem/base.js'
import type { AnyNullableType } from '../typeSystem/nullable.js'
import type { FragmentExpression } from '../typeSystem/fragments.js'
// Registers the data types of the library (the only module with side effects)
import '../typeSystem/registerDataTypes.js'

/** A view: at run time a TableOrViewRoot, which TypeScript doesn't see */
class ViewOf<SOURCE extends NView<any, any>> extends TableOrViewRuntime implements ViewLike<SOURCE> {
    /** For TypeScript only: what the view is, its source and its kind */
    declare readonly [tableOrView]: true
    declare [source]: SOURCE
    declare [sourceKind]: 'view'

    constructor(name: string) {
        super(name)
    }

    /**
     * A copy of the table or view with another name in the query (its alias), to use it twice, as in a join of a table
     * with itself
     */
    as<ALIAS extends string>(as: ALIAS): AliasedTableOrView<this, ALIAS> {
        return aliasedCopy(this, newInstanceOf(this), as)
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
        return leftJoinCopy(this, newInstanceOf(this), as)
    }

    /**
     * Declares a column of the view, required, with its name in the database and the data type given by its name, like
     * `'int'`, or its class, converted by the type adapter given, if any: it doesn't take null
     */
    protected column<TYPE extends DataTypeName>(name: string, type: TYPE, adapter?: TypeAdapter): DataTypeValueSourceOfName<TYPE, SOURCE, 'required'>
    /**
     * Declares a column of the view, required, with its name in the database and the data type given by its name, like
     * `'int'`, or its class, converted by the type adapter given, if any: it doesn't take null
     */
    protected column<TYPE extends AnyNullableType>(name: string, type: TypeClass<TYPE>, adapter?: TypeAdapter): ValueSource<SOURCE, TYPE, 'required'>
    protected column(name: string, type: string | AnyTypeClass, adapter?: TypeAdapter): unknown {
        // Returns unknown: the type of the signature reaches TS2589 (excessively deep instantiation)
        return declaredColumn(this, name, type, adapter)
    }

    /**
     * Declares an optional column of the view, with its name in the database and the data type given by its name, like
     * `'int'`, or its class, converted by the type adapter given, if any: it takes null
     */
    protected optionalColumn<TYPE extends DataTypeName>(name: string, type: TYPE, adapter?: TypeAdapter): DataTypeValueSourceOfName<TYPE, SOURCE, 'optional'>
    /**
     * Declares an optional column of the view, with its name in the database and the data type given by its name, like
     * `'int'`, or its class, converted by the type adapter given, if any: it takes null
     */
    protected optionalColumn<TYPE extends AnyNullableType>(name: string, type: TypeClass<TYPE>, adapter?: TypeAdapter): ValueSource<SOURCE, TYPE, 'optional'>
    protected optionalColumn(name: string, type: string | AnyTypeClass, adapter?: TypeAdapter): unknown {
        // Returns unknown: the type of the signature reaches TS2589 (excessively deep instantiation)
        return asOptionalViewColumn(declaredColumn(this, name, type, adapter))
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
 * A view of the database: extend it, with your connection and a unique name of yours, declare each column as a property
 * with `column` or `optionalColumn`, and call `super` with the name of the view in the database. It can only be read:
 * `insertInto`, `update` and `deleteFrom` take tables
 */
export class View<CONNECTION extends ConnectionLike<any>, NAME extends string> extends ViewOf<NView<CONNECTION[typeof connection], NAME>> {
    constructor(name: string) {
        super(name)
    }
}
