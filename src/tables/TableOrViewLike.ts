import type { NAnyNoTableOrViewRequired, NDB, NGetDBFrom, NNoTableOrViewRequiredOrConstant, NSource } from '../vocabulary/sourceName.js'
import type { HasSource } from '../vocabulary/sources.js'
import type { CompileError } from '../vocabulary/compileErrors.js'
import type { connection, tableOrView, source, sourceKind, outerSources } from '../vocabulary/marks.js'

export interface AnyTableOrView {
    [tableOrView]: true
}

export interface TableOrViewLike<SOURCE extends NSource> extends AnyTableOrView, HasSource<SOURCE> {}

export interface TableLike<SOURCE extends NSource> extends TableOrViewLike<SOURCE> {
    [sourceKind]: 'table'
}

export interface ViewLike<SOURCE extends NSource> extends TableOrViewLike<SOURCE> {
    [sourceKind]: 'view'
}

export interface ValuesLike<SOURCE extends NSource> extends TableOrViewLike<SOURCE> {
    [sourceKind]: 'values'
}

export interface WithViewLike<SOURCE extends NSource> extends TableOrViewLike<SOURCE> {
    [sourceKind]: 'with'
}

export interface TableOrViewAliasLike<SOURCE extends NSource> extends TableOrViewLike<SOURCE> {
    [sourceKind]: 'tableOrViewAlias'
}

/**
 * A with whose select refers to tables of the outer query (`forUseInQueryAs` of a select of `subSelectUsing`): OUTER
 * has the sources of those tables, which a select that reads the with refers to as well. Its own source stays the
 * with's
 */
export interface RefersToOuterSources<OUTER extends NSource> {
    [outerSources]: OUTER
}

/** The mark of a with that refers to the sources OUTER of the outer query: nothing when OUTER is never */
export type OuterSourcesMark<OUTER extends NSource> = [OUTER] extends [never] ? unknown : RefersToOuterSources<OUTER>

/** The sources of the outer query a with refers to; never for any other table or view */
export type OuterSourceNamesOf<T> = T extends RefersToOuterSources<infer OUTER> ? OUTER : never

/**
 * What a table or view given to a from or a join brings to the scope of the select: the sources of the outer query
 * OUTER, inferred from its mark (see README.md, "A with that refers to the outer query"). An optional property, so a
 * table or view without the mark, or a generic one, infers nothing and OUTER keeps its default, never
 */
export interface MaybeRefersToOuterSources<OUTER extends NSource> {
    [outerSources]?: OUTER
}

/**
 * A table or view of WHERE, the from, the using or a join of an update or a delete, which isn't inside another query: a
 * with that refers to the outer query (OUTER, inferred with MaybeRefersToOuterSources) is a compile error there
 */
export type WithoutOuterSources<OUTER extends NSource, WHERE extends string> = [OUTER] extends [never]
    ? unknown
    : CompileError<`${WHERE} can't have a with that refers to tables of the outer query (forUseInQueryAs of a select of subSelectUsing, or of a select that reads one): there is no outer query around it`>

/** The sources of the outer query in SOURCE, the source of a query: never when it refers to none */
export type OuterSourcesOf<SOURCE extends NSource> = Exclude<SOURCE, NAnyNoTableOrViewRequired>

/** The sources OUTER of the outer query as a member of REQUIRED; never when there are none */
export type OuterSourcesRequired<OUTER extends NSource> = [OUTER] extends [never] ? never : 0 extends 1 & OUTER ? never : HasSource<OUTER>

export interface NoTableOrViewRequired<DB extends NDB> extends ViewLike<NNoTableOrViewRequiredOrConstant<DB>> {}

export type NoTableOrViewRequiredOfSameDB<SOURCE extends HasSource<any>> = NoTableOrViewRequired<NGetDBFrom<SOURCE[typeof source]>>

export interface OldValues<SOURCE extends NSource> extends HasSource<SOURCE> {
    [sourceKind]: 'oldValues'
}

export interface ValuesForInsert<SOURCE extends NSource> extends HasSource<SOURCE> {
    [sourceKind]: 'valuesForInsert'
}

export interface AnyForUseInLeftJoin {
    [sourceKind]: 'forUseInLeftJoin'
}

export interface ForUseInLeftJoin<SOURCE extends NSource> extends AnyForUseInLeftJoin, HasSource<SOURCE> {}

export interface AnyResolvedShape {
    [sourceKind]: 'resolvedShape'
}

export interface ResolvedShape<SOURCE extends NSource> extends AnyResolvedShape, HasSource<SOURCE> {}

/** What a table, a view or values reads of its connection */
export interface ConnectionLike<DB extends NDB> {
    [connection]: DB
}
