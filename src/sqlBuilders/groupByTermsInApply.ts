import { NoopNode } from '../nodes/operations.js'
import { type SqlPart, aggregatesOfThisQuery, aggregatesOrSelects } from '../nodes/queryPart.js'
import { ValueSourceNode, nodeOf } from '../nodes/ValueSourceNode.js'
import { isColumn } from '../nodes/nodeQuestions.js'
import { isBooleanValueSource } from '../typeSystem/sqlFamilyQuestions.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { SqlBuildContext } from './SqlBuildContext.js'
import type { PlainSelectData, SqlBuilder } from './SqlBuilder.js'

/** A term of the group by written in an outer apply, and the name of that outer apply (`g_N_`) */
class GroupByTermInApply {
    readonly term: SqlPart
    readonly alias: string

    constructor(term: SqlPart, alias: string) {
        this.term = term
        this.alias = alias
    }
}

/**
 * The terms of the group by of a select that Oracle and SQL Server write in an outer apply: see README.md, "A select in
 * the group by". Made only for a select with such a term, and kept by the SQL builder while that select is written;
 * `outer` is the one of a select around it
 */
export interface GroupByTermsInApply {
    readonly query: PlainSelectData
    readonly terms: GroupByTermInApply[]
    readonly outer: GroupByTermsInApply | undefined
}

/** The part whose SQL the value is, also under an asOptional() or another wrapper that writes it as it is */
function partWrittenBy(value: SqlPart): SqlPart {
    let result = value
    while (result instanceof NoopNode) {
        result = result.receiver
    }
    return result
}

/** The column of the outer apply the value is written as, when it is a term of this select or of a select around */
export function columnOfTheTermInApply(termsInApply: GroupByTermsInApply, value: SqlPart): string | undefined {
    const written = partWrittenBy(value)
    for (let current: GroupByTermsInApply | undefined = termsInApply; current !== undefined; current = current.outer) {
        const terms = current.terms
        for (let i = 0, length = terms.length; i < length; i++) {
            const term = terms[i]!
            if (term.term === written) {
                return term.column
            }
        }
    }
    return undefined
}

/**
 * The terms of the selects around a select that it refers to: not one that refers to a table the select reads itself,
 * which there is a value of the rows of that select, written as it is
 */
export function termsInApplySeenFrom(
    termsInApply: GroupByTermsInApply,
    query: PlainSelectData,
    sqlBuilder: SqlBuilderForWalks,
): GroupByTermsInApply | undefined {
    const terms: GroupByTermInApply[] = []
    let hidden = false
    for (let current: GroupByTermsInApply | undefined = termsInApply; current !== undefined; current = current.outer) {
        const currentTerms = current.terms
        for (let i = 0, length = currentTerms.length; i < length; i++) {
            const term = currentTerms[i]!
            if (refersToATableOf(term.term, query, sqlBuilder)) {
                hidden = true
            } else {
                terms.push(term)
            }
        }
    }
    if (!hidden) {
        return termsInApply
    }
    return terms.length <= 0 ? undefined : { query: termsInApply.query, terms, outer: undefined }
}

function refersToATableOf(term: SqlPart, query: PlainSelectData, sqlBuilder: SqlBuilderForWalks): boolean {
    const tablesOfTheTerm = new Set<AnyTableOrView>()
    term.registerTableOrView(sqlBuilder, tablesOfTheTerm, 'asWritten')
    const tables = query.tablesOrViews
    for (let i = 0, length = tables.length; i < length; i++) {
        if (tablesOfTheTerm.has(tables[i]!)) {
            return true
        }
    }
    const joins = query.joins
    for (let i = 0, length = joins.length; i < length; i++) {
        if (tablesOfTheTerm.has(joins[i]!.tableOrView)) {
            return true
        }
    }
    return false
}

export function isBooleanPart(value: SqlPart): boolean {
    return value instanceof ValueSourceNode && isBooleanValueSource(value.valueSource)
}

/** The outer applies, written after the joins of the from, each with the term as it is */
export function appendOuterApplies(
    termsInApply: GroupByTermsInApply,
    sqlBuilder: SqlBuilder,
    context: SqlBuildContext,
    fromNoTable: string,
    aliasKeyword: string,
): string {
    let result = ''
    const terms = termsInApply.terms
    for (let i = 0, length = terms.length; i < length; i++) {
        const term = terms[i]!
        result += ' outer apply (select ' + sqlBuilder.appendSql(term.term, context, false) + ' as v' + fromNoTable + ')' + aliasKeyword + term.alias
    }
    return result
}

/**
 * The terms of the group by of the select that have a select and no aggregate of the query, when the select has a
 * from: a column, the usual term, isn't walked
 */
export function groupByTermsInApplyOf(
    query: PlainSelectData,
    sqlBuilder: SqlBuilderForWalks,
    outer: GroupByTermsInApply | undefined,
    context: SqlBuildContext,
): GroupByTermsInApply | undefined {
    if (query.tablesOrViews.length <= 0) {
        return undefined
    }
    const groupBy = query.groupBy
    let result: GroupByTermsInApply | undefined
    for (let i = 0, length = groupBy.length; i < length; i++) {
        const entry = groupBy[i]!
        if (isColumn(entry)) {
            continue
        }
        const node = partWrittenBy(nodeOf(entry))
        if (!node.contains(sqlBuilder, aggregatesOrSelects) || node.contains(sqlBuilder, aggregatesOfThisQuery)) {
            continue
        }
        if (result === undefined) {
            result = { query, terms: [], outer }
        } else if (isATermOf(result, node)) {
            continue
        }
        return false
    }

    /**
     * The terms of the group by of the select that have a select and no aggregate of the query, when the select has a
     * from: a column, the usual term, isn't walked
     */
    static of(
        query: PlainSelectData,
        discoveryOfSelects: Discovery,
        discoveryOfThisQueryOnly: Discovery,
        outer: GroupByTermsInApply | undefined,
        context: SqlBuildContext,
    ): GroupByTermsInApply | undefined {
        if (query.tablesOrViews.length <= 0) {
            return undefined
        }
        const groupBy = query.groupBy
        let result: GroupByTermsInApply | undefined
        for (let i = 0, length = groupBy.length; i < length; i++) {
            const entry = groupBy[i]!
            if (isColumn(entry)) {
                continue
            }
            const node = nodeOf(entry)
            if (!node.hasAggregation(discoveryOfSelects) || node.hasAggregation(discoveryOfThisQueryOnly)) {
                continue
            }
            if (result === undefined) {
                result = new GroupByTermsInApply(query, outer)
            } else if (result.has(node)) {
                continue
            }
            result.terms.push(new GroupByTermInApply(node, 'g_' + context.generateUnique() + '_'))
        }
        return result
    }
}
