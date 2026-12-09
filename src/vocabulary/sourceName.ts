import type { HasSource } from './sources.js'
import type { DataToProject } from '../complexProjections/dataToProject.js'

/*
 * Note:
 * - DB argument is not enforced to make easier to TS process it
 * - Sources are enforced at the end of the process
 * - Source names always end in / to ease inferring matches
 *
 * Possible strings (using $ for interpolated values)
 *
 * Connection
 * - NConnection:             $DB_TYPE:$DB_NAME/
 * - NDB (NConnection alias): $DB_TYPE:DB_$NAME/
 *
 * Source of data:
 * - NTable:                  $DB_TYPE:DB_$NAME/table:$NAME/
 * - NTable (with alias):     $DB_TYPE:DB_$NAME/table:$NAME/alias:$ALIAS/
 * - NView:                   $DB_TYPE:DB_$NAME/view:$NAME/
 * - NView (with alias):      $DB_TYPE:DB_$NAME/view:$NAME/alias:$ALIAS/
 * - NValues:                 $DB_TYPE:DB_$NAME/values:$NAME/
 * - NValues (with alias):    $DB_TYPE:DB_$NAME/values:$NAME/alias:$ALIAS/
 * - NWith:                   $DB_TYPE:DB_$NAME/with:$NAME/
 * - NWith (with alias):      $DB_TYPE:DB_$NAME/with:$NAME/alias:$ALIAS/
 * - A column of a with:      the with followed by the source it comes from, without its database, e.g.
 *                            $DB_TYPE:DB_$NAME/with:$NAME/leftJoin-table:$TABLE_NAME/ (NWithColumnSource)
 *
 * Source of data (for left join):
 * - NTable:                  $DB_TYPE:DB_$NAME/leftJoin-table:$NAME/
 * - NTable (with alias):     $DB_TYPE:DB_$NAME/leftJoin-table:$NAME/alias:$ALIAS/
 * - NView:                   $DB_TYPE:DB_$NAME/leftJoin-view:$NAME/
 * - NView (with alias):      $DB_TYPE:DB_$NAME/leftJoin-view:$NAME/alias:$ALIAS/
 * - NValues:                 $DB_TYPE:DB_$NAME/leftJoin-values:$NAME/
 * - NValues (with alias):    $DB_TYPE:DB_$NAME/leftJoin-values:$NAME/alias:$ALIAS/
 * - NWith:                   $DB_TYPE:DB_$NAME/leftJoin-with:$NAME/
 * - NWith (with alias):      $DB_TYPE:DB_$NAME/leftJoin-with:$NAME/alias:$ALIAS/
 *
 * Special source of data:
 * - NNoTableOrViewRequired:  $DB_TYPE:DB_$NAME/noTableOrViewRequired/
 * - NOldValues:              $DB_TYPE:DB_$NAME/oldValues:$NAME/
 * - NValuesForInsert:        $DB_TYPE:DB_$NAME/valuesForInsert:$NAME/
 * - NRecursive:              $DB_TYPE:DB_$NAME/recursive/
 * - NCompoundable (select):  $DB_TYPE:DB_$NAME/compoundable/
 * - NAggregate:              $DB_TYPE:DB_$NAME/aggregate/
 *
 * Customized tables or views:
 * The original $NAME will be extended with +customizedAs~$CUSTOMIZATION_NAME
 */
export type NDBType = 'mariaDB' | 'mySql' | 'oracle' | 'postgreSql' | 'sqlite' | 'sqlServer'
export type NGetDBTypeFrom<SOURCE extends NSource> = SOURCE extends `${infer DB_TYPE extends NDBType}:${any}` ? DB_TYPE : never
export type NConnection<DB_TYPE extends NDBType, DB_NAME extends string> = `${DB_TYPE}:${DB_NAME}/`
export type NDBWithType<DB_TYPE extends NDBType> = `${DB_TYPE}:${any}`
export type NDB = string // NConnection<NDBType, string>, not enforced (see the note above)
export type NGetDBFrom<SOURCE extends NSource> = SOURCE extends `${infer DB_TYPE extends NDBType}:${infer NAME}/${any}` ? NConnection<DB_TYPE, NAME> : never
export type NWithDB<DB extends NDB> = `${DB}${any}`
export type NWithSameDB<SOURCE extends NSource> = `${NGetDBFrom<SOURCE>}${any}`
export type NTable<DB extends string /* IDB */, NAME extends string> = `${DB}table:${NAME}/`
export type NView<DB extends string /* IDB */, NAME extends string> = `${DB}view:${NAME}/`
export type NValues<DB extends string /* IDB */, NAME extends string> = `${DB}values:${NAME}/`
type NWith<DB extends string /* IDB */, NAME extends string> = `${DB}with:${NAME}/`
export type NWithFrom<SOURCE extends NSource, NAME extends string> = NWith<NGetDBFrom<SOURCE>, NAME>
export type NAlias<SOURCE extends string /* NSource without alias*/, ALIAS extends string> = `${SOURCE}alias:${ALIAS}/`
export type NMaybyAliased<SOURCE extends string /* NSource without alias*/> = `${SOURCE}${any}`
export type NNoTableOrViewRequired<DB extends NDB> = `${DB}noTableOrViewRequired/`
export type NAnyNoTableOrViewRequired = `${any}/noTableOrViewRequired/`
export type NNoTableOrViewRequiredFrom<SOURCE extends NSource> = NNoTableOrViewRequired<NGetDBFrom<SOURCE>>
export type NSourceAllowingNoTableOrViewRequired<SOURCE extends NSource> = SOURCE | NNoTableOrViewRequiredFrom<SOURCE>
export type NOldValues<DB extends string /* IDB */, NAME extends string> = `${DB}oldValues:${NAME}/`
export type NOldValuesFrom<SOURCE extends NSource> = NOldValues<NGetDBFrom<SOURCE>, NGetNameFrom<SOURCE>>
export type NValuesForInsert<DB extends string /* IDB */, NAME extends string> = `${DB}valuesForInsert:${NAME}/`
export type NValuesForInsertFrom<SOURCE extends NSource> = NValuesForInsert<NGetDBFrom<SOURCE>, NGetNameFrom<SOURCE>>
type NRecursive<DB extends string /* IDB */> = `${DB}recursive/`
export type NRecursiveFrom<SOURCE extends NSource> = NRecursive<NGetDBFrom<SOURCE>>
type NCompoundable<DB extends string /* IDB */> = `${DB}compoundable/`
export type NAggregate<DB extends string /* IDB */> = `${DB}aggregate/`
export type NAggregateFrom<SOURCE extends NSource> = NAggregate<NGetDBFrom<SOURCE>>
/**
 * The argument of an aggregate function, when it is an aggregate itself (a nested aggregate): only Oracle accepts it;
 * everywhere else it doesn't compile.
 * A nested aggregate is rejected by asking it to have only sources that aren't an aggregate, instead of never: with a
 * source still generic (a column of a reference received as TableOrViewOf without an alias) this type stays
 * unresolved and TS requires both of its results, which that argument meets through the constraint of its source,
 * and a nested aggregate of it doesn't
 */
export type NNotNestedAggregate<SOURCE extends NSource, DB extends NDB> = string extends SOURCE
    ? unknown
    : NGetDBTypeFrom<DB> extends 'oracle'
      ? unknown
      : NAggregate<DB> extends SOURCE
        ? HasSource<NNotAggregate<DB>> | DataToProject<NNotAggregate<DB>>
        : unknown
/** Any source of the database that isn't an aggregate */
type NNotAggregate<DB extends NDB> = `${DB}${NType | `${NJoinType}-${NType}`}:${any}` | NNoTableOrViewRequired<DB> | NRecursive<DB> | NCompoundable<DB>
export type NSourceAllowingAggregate<SOURCE extends NSource> = SOURCE | NAggregateFrom<SOURCE>
export type NSource = string // Combines all source type in table, view, values, etc.
export type NType = 'table' | 'view' | 'values' | 'with' /* Special types with name: */ | 'oldValues' | 'valuesForInsert'
type NJoinType = 'leftJoin'
export type NGetNameFrom<SOURCE extends NSource> = SOURCE extends `${NDBType}:${any}/${NType}:${infer NAME}/${any}`
    ? NAME
    : SOURCE extends `${NDBType}:${any}/${NJoinType}-${NType}:${infer NAME}/${any}`
      ? NAME
      : never
export type NAsLeftJoin<SOURCE extends NSource> = SOURCE extends `${infer DB_TYPE extends NDBType}:${infer DB_NAME}/${infer REST}`
    ? `${DB_TYPE}:${DB_NAME}/leftJoin-${REST}`
    : never
export type NAnyLeftJoin = `${any}/leftJoin-${any}`
/**
 * The source of a column of a with: the with followed by each source the column comes from, without its database
 * (`${DB}with:w/leftJoin-table:TAppUser/`). A column of no table (a constant, `countAll`, a subquery that refers to no
 * table of the query) has the with alone; an aggregate is a column of the with, not an aggregate, outside it
 */
export type NWithColumnSource<WITH extends NSource, SOURCE extends NSource> = string extends SOURCE
    ? WITH
    : [NWithColumnSources<WITH, SOURCE>] extends [never]
      ? WITH
      : NWithColumnSources<WITH, SOURCE>
type NWithColumnSources<WITH extends NSource, SOURCE extends NSource> = SOURCE extends `${NDBType}:${string}/${infer REST}`
    ? REST extends 'noTableOrViewRequired/' | 'aggregate/'
        ? never
        : `${WITH}${REST}`
    : never
/** The source of an alias of a with, or of a column of it: the alias goes right after the with, before where the column comes from */
export type NWithAlias<
    SOURCE extends NSource,
    ALIAS extends string,
> = SOURCE extends `${infer DB_TYPE extends NDBType}:${infer DB_NAME}/with:${infer NAME}/${infer REST}`
    ? `${DB_TYPE}:${DB_NAME}/with:${NAME}/alias:${ALIAS}/${REST}`
    : NAlias<SOURCE, ALIAS>
/** A source of a with or of one of its columns, or of an alias or a customization of the with */
export type NAnyWith = `${NDBType}:${string}/with:${string}`
/** The source of a with for a left join: the with alone, whatever its columns come from */
export type NWithAsLeftJoin<SOURCE extends NSource> = SOURCE extends `${infer DB_TYPE extends NDBType}:${infer DB_NAME}/with:${infer NAME}/${string}`
    ? `${DB_TYPE}:${DB_NAME}/leftJoin-with:${NAME}/`
    : NAsLeftJoin<SOURCE>
export type NCustomizeAs<
    SOURCE extends NSource,
    CUSTOMIZATION_NAME extends string,
> = SOURCE extends `${infer DB_TYPE extends NDBType}:${infer DB_NAME}/${infer TYPE extends NType}:${infer NAME}/${infer REST}`
    ? `${DB_TYPE}:${DB_NAME}/${TYPE}:${NAME}+customizedAs~${CUSTOMIZATION_NAME}/${REST}`
    : SOURCE extends `${infer DB_TYPE extends NDBType}:${infer DB_NAME}/${infer JOIN_TYPE extends NJoinType}-${infer TYPE extends NType}:${infer NAME}/${infer REST}`
      ? `${DB_TYPE}:${DB_NAME}/${JOIN_TYPE}-${TYPE}:${NAME}+customizedAs~${CUSTOMIZATION_NAME}/${REST}`
      : never
