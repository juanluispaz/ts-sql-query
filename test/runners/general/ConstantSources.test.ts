// The source of a value that reads no table, pinned through the public API: a value that is the same in every row of
// the query (a constant) has the source of no table with the modifier `constant/`, and what isn't known to be the same
// in every row (random(), a select used as a value) has it without. An operation and a fragment take the union of the
// sources of what they receive, so a constant joined with what isn't one stops being a constant. The positions that
// take a value of no table, like the conditions built in a variable with your own `if`s, take both.

import { describe, expect, test } from '../../lib/testRunner.js'
import { assertType, type Exact } from '../../lib/assertType.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { NoopQueryRunner, Table, type DoubleType, type IfValueSource, type IntType, type SourceOf, type StringType, type ValueSource } from '#ts-sql-query'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

class TIssue extends Table<DBConnection, 'TIssue'> {
    id = this.column('id', 'int')
    projectId = this.column('project_id', 'int')
    title = this.column('title', 'string')
    priority = this.column('priority', 'int')
    dueDate = this.optionalColumn('due_date', 'localDate')
    constructor() {
        super('issue')
    }
}

const conn = new DBConnection(new NoopQueryRunner())
const tIssue = new TIssue()

type Constant = 'postgreSql:DBConnection/noTableOrViewRequired/constant/'
type NoTable = 'postgreSql:DBConnection/noTableOrViewRequired/'
type OfIssue = 'postgreSql:DBConnection/table:TIssue/'

describe('The source of a value of no table', () => {
    test('a-constant-has-the-modifier-and-what-isnt-known-to-be-one-hasnt', () => {
        const constant = conn.const(1, 'int').add(conn.const(2, 'int'))
        assertType<Exact<typeof constant, ValueSource<Constant, IntType, 'required'>>>()
        const withAColumn = conn.const(1, 'int').add(tIssue.id)
        assertType<Exact<typeof withAColumn, ValueSource<Constant | OfIssue, IntType, 'required'>>>()
        const random = conn.random()
        assertType<Exact<typeof random, ValueSource<NoTable, DoubleType, 'required'>>>()
        const withRandom = conn.const(1, 'int').add(conn.random())
        assertType<Exact<typeof withRandom, ValueSource<Constant | NoTable, DoubleType, 'required'>>>()
        const select = conn.selectFromNoTable().selectOneColumn(conn.const(1, 'int')).forUseAsInlineQueryValue()
        assertType<Exact<typeof select, ValueSource<NoTable, IntType, 'optional'>>>()
        expect(conn.selectFrom(tIssue).select({ withRandom }).query()).toBe('select $1 + random() as "withRandom" from issue')
    })

    test('a-fragment-has-the-union-of-the-sources-of-its-values', () => {
        // Its text doesn't count: without values, or with only constants, it is a constant
        const withoutValues = conn.fragmentWithType('string', 'required').sql`lower('A')`
        assertType<Exact<typeof withoutValues, ValueSource<Constant, StringType, 'required'>>>()
        const ofConstants = conn.fragmentWithType('int', 'required').sql`${conn.const(1, 'int')} + ${conn.const(2, 'int')}`
        assertType<Exact<typeof ofConstants, ValueSource<Constant, IntType, 'required'>>>()
        const withAColumn = conn.fragmentWithType('int', 'required').sql`${conn.const(1, 'int')} + ${tIssue.id}`
        assertType<Exact<typeof withAColumn, ValueSource<Constant | OfIssue, IntType, 'required'>>>()
        const ofRandom = conn.fragmentWithType('double', 'required').sql`${conn.random()} * 2`
        assertType<Exact<typeof ofRandom, ValueSource<NoTable, DoubleType, 'required'>>>()
        // What isn't a constant goes to the group by
        const grouped = conn.selectFrom(tIssue).select({ issues: conn.countAll() }).groupBy(withAColumn, ofRandom)
        expect(grouped.query()).toBe('select count(*) as issues from issue group by $1 + id, random() * 2')
    })

    test('a-condition-built-in-a-variable-takes-a-constant', () => {
        // The conditions built with your own ifs take the constants of the connection, in the where and in the having
        let condition = conn.dynamicBooleanExpressionUsing(tIssue)
        assertType<Exact<SourceOf<typeof condition>, OfIssue | NoTable | Constant>>()
        condition = condition.and(tIssue.dueDate.lessThan(conn.currentDate()))
        condition = condition.or(conn.true())
        let having = conn.dynamicHavingExpressionUsing(tIssue)
        having = having.and(conn.countAll().greaterThan(conn.const(1, 'int')))
        let neutral = conn.noValueBoolean()
        assertType<Exact<typeof neutral, IfValueSource<NoTable | Constant, 'required'>>>()
        neutral = neutral.and(conn.const(2, 'int').equalsIfValue(2))
        const query = conn
            .selectFrom(tIssue)
            .where(condition.and(neutral))
            .select({ projectId: tIssue.projectId, issues: conn.countAll() })
            .groupBy('projectId')
            .having(having)
        expect(query.query()).toBe(
            'select project_id as "projectId", count(*) as issues from issue where (due_date < current_date or true) and $1 = $2 group by project_id having count(*) > $3',
        )
    })
})
