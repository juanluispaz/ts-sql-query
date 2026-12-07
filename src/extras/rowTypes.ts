import type { IsColumnsGroupCandidate } from '../complexProjections/columnGroups.js'
import type { FromRefBySource, FromRefBySourceLeftJoin, ResolveShape } from '../tables/tableOrViewTypes.js'
import type {
    InsertShapeContent,
    MandatoryInsertSetsContent,
    MandatoryInsertValues,
    OnConflictUpdateSetsContent,
    OnConflictUpdateValues,
} from '../expressions/insert.js'
import type { UpdateValues, UpdateShape, UpdateSetsContent } from '../expressions/update.js'
import type { ForUseInLeftJoin, TableLike, TableOrViewLike } from '../tables/TableOrViewLike.js'
import type { HasSource } from '../vocabulary/sources.js'
import type {
    WritableDBColumn,
    WritableDBPrimaryKeyColumn,
    WritableDBPrimaryKeyColumnWithDefaultValue,
    WritableDBPrimaryKeyColumnWithoutDefaultValue,
} from '../tables/Column.js'
import type { source } from '../vocabulary/marks.js'
import type { NAlias, NAsLeftJoin, NMaybyAliased, NNoTableOrViewRequiredFrom, NSource, NValuesForInsertFrom } from '../vocabulary/sourceName.js'
import type { DataToProjectOfAny } from '../complexProjections/dataToProject.js'
import type { ResultObjectValues } from '../complexProjections/resultWithOptionalsAsUndefined.js'
import type { ResultObjectValuesProjectedAsNullable } from '../complexProjections/resultWithOptionalsAsNull.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'

type Selectable = DataToProjectOfAny

/**
 * The type of a row returned by a select of every column of a table or a view (computed and virtual ones included;
 * nothing else of the object), or of a select of the given object of columns and expressions. An optional value is an
 * optional property. The same type as `SelectedValues`, with the name of the `Row` types; with
 * `projectingOptionalValuesAsNullable()`, use `SelectedRowProjectedAsNullable`
 */
export type SelectedRow<TABLE> =
    TABLE extends TableOrViewLike<any> // It can have anything else: only its columns are selected
        ? ResultObjectValues<ColumnsAtPaths<TABLE, ColumnKeys<TABLE>>>
        : TABLE extends Selectable
          ? ResultObjectValues<TABLE>
          : ResultObjectValues<ColumnsAtPaths<TABLE, ColumnKeys<TABLE>>>
/**
 * The type of a row returned by a select of every column of a table or a view (computed and virtual ones included;
 * nothing else of the object), or of a select of the given object of columns and expressions. An optional value is an
 * optional property. With `projectingOptionalValuesAsNullable()`, use `SelectedValuesProjectedAsNullable`
 */
export type SelectedValues<TABLE> =
    TABLE extends TableOrViewLike<any> // It can have anything else: only its columns are selected
        ? ResultObjectValues<ColumnsAtPaths<TABLE, ColumnKeys<TABLE>>>
        : TABLE extends Selectable
          ? ResultObjectValues<TABLE>
          : ResultObjectValues<ColumnsAtPaths<TABLE, ColumnKeys<TABLE>>>

/**
 * Like `SelectedRow`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is a required property
 * that can be `null`, instead of an optional property
 */
export type SelectedRowProjectedAsNullable<TABLE> =
    TABLE extends TableOrViewLike<any> // It can have anything else: only its columns are selected
        ? ResultObjectValuesProjectedAsNullable<ColumnsAtPaths<TABLE, ColumnKeys<TABLE>>>
        : TABLE extends Selectable
          ? ResultObjectValuesProjectedAsNullable<TABLE>
          : ResultObjectValuesProjectedAsNullable<ColumnsAtPaths<TABLE, ColumnKeys<TABLE>>>
/**
 * Like `SelectedValues`, for a query with `projectingOptionalValuesAsNullable()`: an optional value is a required
 * property that can be `null`, instead of an optional property
 */
export type SelectedValuesProjectedAsNullable<TABLE> =
    TABLE extends TableOrViewLike<any> // It can have anything else: only its columns are selected
        ? ResultObjectValuesProjectedAsNullable<ColumnsAtPaths<TABLE, ColumnKeys<TABLE>>>
        : TABLE extends Selectable
          ? ResultObjectValuesProjectedAsNullable<TABLE>
          : ResultObjectValuesProjectedAsNullable<ColumnsAtPaths<TABLE, ColumnKeys<TABLE>>>

/**
 * What `set` of an insert into the table expects: a required column without a default value is a required property, the
 * rest are optional. Unlike `InsertableValues`, each value can also be an expression that needs no table or view of the
 * query
 */
export type InsertableRow<TABLE> =
    TABLE extends TableLike<any>
        ? MakeTypeVisible<MandatoryInsertSetsContent<TABLE, NNoTableOrViewRequiredFrom<TABLE[typeof source]>, undefined>>
        : MakeTypeVisible<MandatoryInsertSetsContent<TABLE, NNoTableOrViewRequiredFrom<InferSourceFrom<TABLE>>, undefined>>
/**
 * The values of an insert into the table, as your code has them: a required column without a default value is a
 * required property, the rest are optional. Only values, not expressions: `InsertableRow` accepts both
 */
export type InsertableValues<TABLE> = MakeTypeVisible<MandatoryInsertValues<TABLE, undefined>>

/**
 * What `onConflictDoUpdateSet` of an insert into the table expects, every property optional. Unlike
 * `UpdatableOnInsertConflictValues`, each value can also be an expression, which can use the columns of the row that
 * exists and of `valuesForInsert()`, the row that couldn't be inserted
 */
export type UpdatableOnInsertConflictRow<TABLE> =
    TABLE extends TableLike<any>
        ? MakeTypeVisible<
              OnConflictUpdateSetsContent<TABLE, AllowsNoTableOrViewRequired<TABLE[typeof source]> | NValuesForInsertFrom<TABLE[typeof source]>, undefined>
          >
        : MakeTypeVisible<OnConflictUpdateSetsContent<TABLE, AllowsNoTableOrViewRequired<InferSourceFrom<TABLE>>, undefined>>
/**
 * The values of `onConflictDoUpdateSet` of an insert into the table, as your code has them, every property optional.
 * Only values, not expressions: `UpdatableOnInsertConflictRow` accepts both
 */
export type UpdatableOnInsertConflictValues<TABLE> = MakeTypeVisible<OnConflictUpdateValues<TABLE, undefined>>

/**
 * Like `InsertableRow`, after `shapedAs(shape)`: the properties are those of the shape, which maps each one to its
 * column, like `{ newFirstName: 'firstName' }`
 */
export type InsertableRowShapedAs<TABLE extends TableLike<any>, SHAPE extends InsertShapeContent<TABLE>> = MakeTypeVisible<
    MandatoryInsertSetsContent<TABLE, NNoTableOrViewRequiredFrom<TABLE[typeof source]>, ResolveShape<TABLE, SHAPE>>
>
/**
 * Like `InsertableValues`, after `shapedAs(shape)`: the properties are those of the shape, which maps each one to its
 * column, like `{ newFirstName: 'firstName' }`
 */
export type InsertableValuesShapedAs<TABLE extends TableLike<any>, SHAPE extends InsertShapeContent<TABLE>> = MakeTypeVisible<
    MandatoryInsertValues<TABLE, ResolveShape<TABLE, SHAPE>>
>

/**
 * Like `UpdatableOnInsertConflictRow`, with a shape: the properties are those of the shape, which maps each one to its
 * column, like `{ newFirstName: 'firstName' }`
 */
export type UpdatableOnInsertConflictRowShapedAs<TABLE extends TableLike<any>, SHAPE extends InsertShapeContent<TABLE>> = MakeTypeVisible<
    OnConflictUpdateSetsContent<
        TABLE,
        AllowsNoTableOrViewRequired<TABLE[typeof source]> | NValuesForInsertFrom<TABLE[typeof source]>,
        ResolveShape<TABLE, SHAPE>
    >
>
/**
 * Like `UpdatableOnInsertConflictValues`, with a shape: the properties are those of the shape, which maps each one to
 * its column, like `{ newFirstName: 'firstName' }`
 */
export type UpdatableOnInsertConflictValuesShapedAs<TABLE extends TableLike<any>, SHAPE extends InsertShapeContent<TABLE>> = MakeTypeVisible<
    OnConflictUpdateValues<TABLE, ResolveShape<TABLE, SHAPE>>
>

/**
 * What `set` of an update of the table expects, every property optional. Unlike `UpdatableValues`, each value can also
 * be an expression, which can use the columns of the table, like `tCustomer.firstName.toUpperCase()`
 */
export type UpdatableRow<TABLE> =
    TABLE extends TableLike<any>
        ? MakeTypeVisible<UpdateSetsContent<TABLE, AllowsNoTableOrViewRequired<TABLE[typeof source]>, undefined>>
        : MakeTypeVisible<UpdateSetsContent<TABLE, AllowsNoTableOrViewRequired<InferSourceFrom<TABLE>>, undefined>>
/**
 * The values of an update of the table, as your code has them, every property optional. Only values, not expressions:
 * `UpdatableRow` accepts both
 */
export type UpdatableValues<TABLE> = MakeTypeVisible<UpdateValues<TABLE, undefined>>

/**
 * Like `UpdatableRow`, after `shapedAs(shape)`: the properties are those of the shape, which maps each one to its
 * column, like `{ newFirstName: 'firstName' }`
 */
export type UpdatableRowShapedAs<TABLE extends TableLike<any>, SHAPE extends UpdateShape<TABLE, any>> = MakeTypeVisible<
    UpdateSetsContent<TABLE, AllowsNoTableOrViewRequired<TABLE[typeof source]>, ResolveShape<TABLE, SHAPE>>
>
/**
 * Like `UpdatableValues`, after `shapedAs(shape)`: the properties are those of the shape, which maps each one to its
 * column, like `{ newFirstName: 'firstName' }`
 */
export type UpdatableValuesShapedAs<TABLE extends TableLike<any>, SHAPE extends UpdateShape<TABLE, any>> = MakeTypeVisible<
    UpdateValues<TABLE, ResolveShape<TABLE, SHAPE>>
>

/**
 * The type of a shape with the writable columns of the object, where each property has the name of its column as its
 * value, like `{ firstName: 'firstName' }`: what `extractWritableShapeFrom` returns
 */
export type WritableShapeFor<TABLE> = ShapeAtPaths<TABLE, WritableColumnKeys<TABLE>>

type MakeTypeVisible<T> = {
    // This type forces TS to compute the T object as a single interface instead things like A & B
    [P in keyof T]: T[P]
}

/**
 * The names of the properties of an object that are columns or other expressions, like a table or a view; a column in a
 * group by its path, like `'ubication.latitude'`
 */
export type ColumnKeys<O> = ColumnKeys1<O>
type ColumnKeys1<O> = {
    [K in keyof O]-?: K extends string
        ? NonNullable<O[K]> extends AnyValueSource
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${ColumnKeys2<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type ColumnKeys2<O> = {
    [K in keyof O]-?: K extends string
        ? NonNullable<O[K]> extends AnyValueSource
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${ColumnKeys3<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type ColumnKeys3<O> = {
    [K in keyof O]-?: K extends string
        ? NonNullable<O[K]> extends AnyValueSource
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${ColumnKeys4<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type ColumnKeys4<O> = {
    [K in keyof O]-?: K extends string
        ? NonNullable<O[K]> extends AnyValueSource
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${ColumnKeys5<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type ColumnKeys5<O> = { [K in keyof O]-?: K extends string ? (NonNullable<O[K]> extends AnyValueSource ? K : never) : never }[keyof O] // Discard non string keys, if not they are mapped to never

/**
 * The names of the columns of an object that receive a value in an insert or an update: like `ColumnKeys`, without
 * computed and virtual columns, the columns of a view and other expressions
 */
export type WritableColumnKeys<O> = WritableColumnKeys1<O>
type WritableColumnKeys1<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBColumn
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${WritableColumnKeys2<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type WritableColumnKeys2<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBColumn
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${WritableColumnKeys3<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type WritableColumnKeys3<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBColumn
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${WritableColumnKeys4<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type WritableColumnKeys4<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBColumn
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${WritableColumnKeys5<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type WritableColumnKeys5<O> = { [K in keyof O]-?: K extends string ? (O[K] extends WritableDBColumn ? K : never) : never }[keyof O] // Discard non string keys, if not they are mapped to never

/**
 * The names of the columns of the primary key of an object, declared with `primaryKey`, `autogeneratedPrimaryKey` or
 * `autogeneratedPrimaryKeyBySequence`
 */
export type IdColumnKeys<O> = IdColumnKeys1<O>
type IdColumnKeys1<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBPrimaryKeyColumn
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${IdColumnKeys2<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type IdColumnKeys2<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBPrimaryKeyColumn
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${IdColumnKeys3<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type IdColumnKeys3<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBPrimaryKeyColumn
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${IdColumnKeys4<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type IdColumnKeys4<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBPrimaryKeyColumn
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${IdColumnKeys5<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type IdColumnKeys5<O> = { [K in keyof O]-?: K extends string ? (O[K] extends WritableDBPrimaryKeyColumn ? K : never) : never }[keyof O] // Discard non string keys, if not they are mapped to never

/**
 * The names of the columns of the primary key whose value the database generates, declared with
 * `autogeneratedPrimaryKey` or `autogeneratedPrimaryKeyBySequence`
 */
export type AutogeneratedIdColumnKeys<O> = AutogeneratedIdColumnKeys1<O>
type AutogeneratedIdColumnKeys1<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBPrimaryKeyColumnWithDefaultValue
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${AutogeneratedIdColumnKeys2<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type AutogeneratedIdColumnKeys2<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBPrimaryKeyColumnWithDefaultValue
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${AutogeneratedIdColumnKeys3<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type AutogeneratedIdColumnKeys3<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBPrimaryKeyColumnWithDefaultValue
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${AutogeneratedIdColumnKeys4<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type AutogeneratedIdColumnKeys4<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBPrimaryKeyColumnWithDefaultValue
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${AutogeneratedIdColumnKeys5<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type AutogeneratedIdColumnKeys5<O> = {
    [K in keyof O]-?: K extends string ? (O[K] extends WritableDBPrimaryKeyColumnWithDefaultValue ? K : never) : never
}[keyof O] // Discard non string keys, if not they are mapped to never

/** The names of the columns of the primary key whose value your code provides, declared with `primaryKey` */
export type ProvidedIdColumnKeys<O> = ProvidedIdColumnKeys1<O>
type ProvidedIdColumnKeys1<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBPrimaryKeyColumnWithoutDefaultValue
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${ProvidedIdColumnKeys2<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type ProvidedIdColumnKeys2<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBPrimaryKeyColumnWithoutDefaultValue
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${ProvidedIdColumnKeys3<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type ProvidedIdColumnKeys3<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBPrimaryKeyColumnWithoutDefaultValue
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${ProvidedIdColumnKeys4<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type ProvidedIdColumnKeys4<O> = {
    [K in keyof O]-?: K extends string
        ? O[K] extends WritableDBPrimaryKeyColumnWithoutDefaultValue
            ? K
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? `${K}.${ProvidedIdColumnKeys5<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O] // Discard non string keys, if not they are mapped to never
type ProvidedIdColumnKeys5<O> = {
    [K in keyof O]-?: K extends string ? (O[K] extends WritableDBPrimaryKeyColumnWithoutDefaultValue ? K : never) : never
}[keyof O] // Discard non string keys, if not they are mapped to never

/**
 * The names of the groups of columns of an object, like `'ubication'`; a group inside another one by its path. Only an
 * object with columns is a group
 */
export type ColumnGroupKeys<O> = ColumnGroupKeys1<O>
type ColumnGroupKeys1<O> = {
    [K in keyof O]-?: K extends string
        ? NonNullable<O[K]> extends AnyValueSource
            ? never
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? [ColumnKeys2<NonNullable<O[K]>>] extends [never]
                  ? never
                  : K | `${K}.${ColumnGroupKeys2<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O]
type ColumnGroupKeys2<O> = {
    [K in keyof O]-?: K extends string
        ? NonNullable<O[K]> extends AnyValueSource
            ? never
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? [ColumnKeys3<NonNullable<O[K]>>] extends [never]
                  ? never
                  : K | `${K}.${ColumnGroupKeys3<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O]
type ColumnGroupKeys3<O> = {
    [K in keyof O]-?: K extends string
        ? NonNullable<O[K]> extends AnyValueSource
            ? never
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? [ColumnKeys4<NonNullable<O[K]>>] extends [never]
                  ? never
                  : K | `${K}.${ColumnGroupKeys4<NonNullable<O[K]>>}`
              : never
        : never
}[keyof O]
type ColumnGroupKeys4<O> = {
    [K in keyof O]-?: K extends string
        ? NonNullable<O[K]> extends AnyValueSource
            ? never
            : IsColumnsGroupCandidate<NonNullable<O[K]>> extends true
              ? [ColumnKeys5<NonNullable<O[K]>>] extends [never]
                  ? never
                  : K
              : never
        : never
}[keyof O]

/**
 * What the extract functions can leave out of an object: a column, by its name or its path in a group, or a whole group
 */
export type ExcludedColumns<O> = ColumnKeys<O> | ColumnGroupKeys<O>
/** The paths in `PATHS` without those in `EXCLUDE` and without those inside a group in `EXCLUDE` */
export type WithoutExcludedPaths<PATHS, EXCLUDE extends string> = PATHS extends EXCLUDE | `${EXCLUDE}.${string}` ? never : PATHS

type FirstOfPath<PATHS> = PATHS extends `${infer FIRST}.${string}` ? FIRST : PATHS
type RestOfPath<PATHS, FIRST extends string> = PATHS extends `${FIRST}.${infer REST}` ? REST : never

/** The object with only the columns of `O` named by `PATHS`, keeping their groups */
export type ColumnsAtPaths<O, PATHS> = ColumnsAtPaths1<O, PATHS>
type ColumnsAtPaths1<O, PATHS> = {
    [K in FirstOfPath<PATHS> & keyof O]: K extends PATHS ? O[K] : ColumnsAtPaths2<NonNullable<O[K]>, RestOfPath<PATHS, K & string>>
}
type ColumnsAtPaths2<O, PATHS> = {
    [K in FirstOfPath<PATHS> & keyof O]: K extends PATHS ? O[K] : ColumnsAtPaths3<NonNullable<O[K]>, RestOfPath<PATHS, K & string>>
}
type ColumnsAtPaths3<O, PATHS> = {
    [K in FirstOfPath<PATHS> & keyof O]: K extends PATHS ? O[K] : ColumnsAtPaths4<NonNullable<O[K]>, RestOfPath<PATHS, K & string>>
}
type ColumnsAtPaths4<O, PATHS> = {
    [K in FirstOfPath<PATHS> & keyof O]: K extends PATHS ? O[K] : ColumnsAtPaths5<NonNullable<O[K]>, RestOfPath<PATHS, K & string>>
}
type ColumnsAtPaths5<O, PATHS> = { [K in FirstOfPath<PATHS> & keyof O]: K extends PATHS ? O[K] : never }

/**
 * The object with only the columns of `O` named by `PATHS`, keeping their groups, where each column has its path as its
 * value, as a shape expects
 */
export type ShapeAtPaths<O, PATHS> = ShapeAtPaths1<O, PATHS, ''>
type ShapeAtPaths1<O, PATHS, PREFIX extends string> = {
    [K in FirstOfPath<PATHS> & keyof O]: K extends PATHS
        ? `${PREFIX}${K & string}`
        : ShapeAtPaths2<NonNullable<O[K]>, RestOfPath<PATHS, K & string>, `${PREFIX}${K & string}.`>
}
type ShapeAtPaths2<O, PATHS, PREFIX extends string> = {
    [K in FirstOfPath<PATHS> & keyof O]: K extends PATHS
        ? `${PREFIX}${K & string}`
        : ShapeAtPaths3<NonNullable<O[K]>, RestOfPath<PATHS, K & string>, `${PREFIX}${K & string}.`>
}
type ShapeAtPaths3<O, PATHS, PREFIX extends string> = {
    [K in FirstOfPath<PATHS> & keyof O]: K extends PATHS
        ? `${PREFIX}${K & string}`
        : ShapeAtPaths4<NonNullable<O[K]>, RestOfPath<PATHS, K & string>, `${PREFIX}${K & string}.`>
}
type ShapeAtPaths4<O, PATHS, PREFIX extends string> = {
    [K in FirstOfPath<PATHS> & keyof O]: K extends PATHS
        ? `${PREFIX}${K & string}`
        : ShapeAtPaths5<NonNullable<O[K]>, RestOfPath<PATHS, K & string>, `${PREFIX}${K & string}.`>
}
type ShapeAtPaths5<O, PATHS, PREFIX extends string> = { [K in FirstOfPath<PATHS> & keyof O]: K extends PATHS ? `${PREFIX}${K & string}` : never }

/**
 * The type of a parameter that receives the table or view used by a query, as a reference: with the alias given as the
 * second argument, that alias (`tCompany.as('company')`); without it, the table or view or any alias of it. It has no
 * columns: `fromRef` turns it into the table or view with them
 */
export type TableOrViewOf<T extends TableOrViewLike<any>, ALIAS extends string = ''> = ALIAS extends false /*ALIAS is any*/
    ? TableOrViewLike<NMaybyAliased<T[typeof source]>>
    : ALIAS extends ''
      ? TableOrViewLike<NMaybyAliased<T[typeof source]>>
      : TableOrViewLike<NAlias<T[typeof source], ALIAS>>

/**
 * The type of a parameter that receives the table or view prepared for a left join, as a reference: with the alias
 * given as the second argument, that alias (`tCompany.forUseInLeftJoinAs('company')`); without it,
 * `forUseInLeftJoin()` or any alias of it. It has no columns: `fromRef` turns it into the table or view with them, all
 * optional
 */
export type TableOrViewLeftJoinOf<T extends TableOrViewLike<any>, ALIAS extends string = ''> = ALIAS extends false /*ALIAS is any*/
    ? ForUseInLeftJoin<NMaybyAliased<NAsLeftJoin<T[typeof source]>>>
    : ALIAS extends ''
      ? ForUseInLeftJoin<NMaybyAliased<NAsLeftJoin<T[typeof source]>>>
      : ForUseInLeftJoin<NAlias<NAsLeftJoin<T[typeof source]>, ALIAS>>

/**
 * The table or view of a reference received as `TableOrViewOf` or `TableOrViewLeftJoinOf`, with its columns, to use in
 * a query: the first argument is the table or view (or its class) and the second one the reference, which must be of
 * it. At run time it returns the reference as it is
 */
export function fromRef<T extends TableOrViewLike<any>, S extends NMaybyAliased<T[typeof source]>, REF extends TableOrViewLike<S>>(
    _tableOrView: T | (new (...params: any[]) => T),
    ref: REF & TableOrViewLike<S>,
): FromRefBySource<T, SourceOfRef<S, REF>>
/**
 * The table or view of a reference received as `TableOrViewOf` or `TableOrViewLeftJoinOf`, with its columns, to use in
 * a query: the first argument is the table or view (or its class) and the second one the reference, which must be of
 * it. At run time it returns the reference as it is
 */
export function fromRef<T extends TableOrViewLike<any>, S extends NMaybyAliased<NAsLeftJoin<T[typeof source]>>, REF extends ForUseInLeftJoin<S>>(
    _tableOrView: T | (new (...params: any[]) => T),
    ref: REF & ForUseInLeftJoin<S>,
): FromRefBySourceLeftJoin<T, SourceOfRef<S, REF>>
export function fromRef(_tableOrView: unknown, ref: unknown): unknown {
    return ref
}

// The source of the reference. S is the one of its type, and a source ends in /. With TableOrViewOf or
// TableOrViewLeftJoinOf without an alias, S is the pattern of every alias of the table (it doesn't end in /):
// the reference is then a type parameter of the function, and its own source is kept, so what the function
// builds with it has the source of the table or alias it receives, not the pattern
type SourceOfRef<S extends NSource, REF extends HasSource<any>> = S extends `${any}/` ? S : REF[typeof source]

type InferSourceFrom<T> = { [K in keyof T]-?: T[K] extends AnyValueSource & HasSource<infer SOURCE> ? SOURCE : never }[keyof T]
type AllowsNoTableOrViewRequired<SOURCE extends NSource> = SOURCE | NNoTableOrViewRequiredFrom<SOURCE>
