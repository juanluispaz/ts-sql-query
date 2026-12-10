// The alias of each column of the result of a query of the library is the one addResultColumn of its query runner
// gives, written wherever the SQL names that column (the arms of a compound select, its order by, the returning of an
// insert), and only there: a select inside the query keeps the aliases of the library. A reference to a column of the
// result (the order by of an arm or of a compound inside the compound, the having of MySQL and MariaDB, also from a
// subquery of the having) uses the alias its list writes, the inner alias of the conversion wrapper too. SQL written by hand with the context of the connection, and a runner that adds a column with the context of
// an execution, get the alias the library writes; with the loose context, the name always quoted.

import { describe, expect, test } from '../../lib/testRunner.js'
import { MockQueryRunner, Table, type DataTypeClass, type DataTypeName, type QueryContext } from '#ts-sql-query'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { MySqlConnection } from '#ts-sql-query/mysql'
import { OracleConnection } from '#ts-sql-query/oracle'
import { SqlServerConnection } from '#ts-sql-query/sqlserver'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import { MariaDBConnection } from '#ts-sql-query/mariadb'
import { queryContextWithoutConnection } from '../../lib/queryContextWithoutConnection.js'
import { ofDatabase } from '../../lib/ofDatabase.js'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}
class MySqlDBConnection extends MySqlConnection<'MySqlDBConnection'> {}
class SqlServerDBConnection extends SqlServerConnection<'SqlServerDBConnection'> {}

const tCustomer = new (class TCustomer extends Table<DBConnection, 'TCustomer'> {
    id = this.primaryKey('id', 'int')
    firstName = this.column('first_name', 'string')
    constructor() {
        super('customer')
    }
})()

const tMySqlCustomer = new (class TMySqlCustomer extends Table<MySqlDBConnection, 'TMySqlCustomer'> {
    id = this.primaryKey('id', 'int')
    firstName = this.column('first_name', 'string')
    constructor() {
        super('customer')
    }
})()

const tSqlServerAmount = new (class TSqlServerAmount extends Table<SqlServerDBConnection, 'TSqlServerAmount'> {
    id = this.primaryKey('id', 'int')
    price = this.optionalColumn('price', 'stringDecimal')
    constructor() {
        super('exact_amount')
    }
})()

/** A query runner that writes each alias of a column of the result in upper case */
class UpperCaseAliasRunner extends MockQueryRunner {
    readonly declared: string[] = []
    override addResultColumn(name: string, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
        super.addResultColumn(name, type, context)
        this.declared.push(name)
        return this.quote(name.toUpperCase())
    }
    quote(name: string): string {
        return '"' + name + '"'
    }
}

/** The same, quoted as MySQL and MariaDB quote a name */
class UpperCaseBacktickAliasRunner extends UpperCaseAliasRunner {
    override quote(name: string): string {
        return '`' + name + '`'
    }
}

describe('ResultColumnAliases', () => {
    test('a-query-of-the-library-writes-the-alias-its-query-runner-gives', async () => {
        const queries: string[] = []
        const runner = new UpperCaseAliasRunner((type, query) => {
            queries.push(query)
            return type === 'selectManyRows' ? [] : undefined
        })
        const conn = new DBConnection(runner)
        await conn
            .selectFrom(tCustomer)
            .select({ id: tCustomer.id, name: tCustomer.firstName })
            .union(conn.selectFrom(tCustomer).select({ id: tCustomer.id, name: tCustomer.firstName }))
            .orderBy('name')
            .executeSelectMany()
        await conn.insertInto(tCustomer).set({ id: 1, firstName: 'a' }).returning({ id: tCustomer.id }).executeInsertNoneOrOne()
        expect(queries).toEqual([
            'select id as "ID", first_name as "NAME" from customer union select id as "ID", first_name as "NAME" from customer order by "NAME"',
            'insert into customer (id, first_name) values ($1, $2) returning id as "ID"',
        ])
        // Declared once for each construction, in the order of the columns of the result
        expect(runner.declared).toEqual(['id', 'name', 'id'])
    })

    test('a-reference-to-a-column-of-the-result-uses-the-alias-its-list-writes', async () => {
        const queries: string[] = []
        const conn = new DBConnection(
            new UpperCaseAliasRunner((_type, query) => {
                queries.push(query)
                return []
            }),
        )
        // An arm that orders and limits is written apart, with its own order by
        await conn
            .selectFrom(tCustomer)
            .select({ id: tCustomer.id, name: tCustomer.firstName })
            .orderBy('name')
            .limit(1)
            .union(conn.selectFrom(tCustomer).select({ id: tCustomer.id, name: tCustomer.firstName }))
            .executeSelectMany()
        // A compound inside the compound, with its own order by
        await conn
            .selectFrom(tCustomer)
            .select({ id: tCustomer.id, name: tCustomer.firstName })
            .union(
                conn
                    .selectFrom(tCustomer)
                    .select({ id: tCustomer.id, name: tCustomer.firstName })
                    .intersect(conn.selectFrom(tCustomer).select({ id: tCustomer.id, name: tCustomer.firstName }))
                    .orderBy('id')
                    .limit(2),
            )
            .executeSelectMany()
        const mySqlQueries: string[] = []
        const mySqlConn = new MySqlDBConnection(
            ofDatabase(
                new UpperCaseBacktickAliasRunner((_type, query) => {
                    mySqlQueries.push(query)
                    return []
                }, {}),
                'mySql',
            ),
        )
        // The having of MySQL and MariaDB refers to a column of the select by its alias
        await mySqlConn
            .selectFrom(tMySqlCustomer)
            .select({ name: tMySqlCustomer.firstName, customers: mySqlConn.countAll() })
            .groupBy('name')
            .having((columns) => columns.name.notEquals('a'))
            .executeSelectMany()
        expect(queries).toEqual([
            '(select id as "ID", first_name as "NAME" from customer order by "NAME" limit $1) union select id as "ID", first_name as "NAME" from customer',
            'select id as "ID", first_name as "NAME" from customer union (select id as "ID", first_name as "NAME" from customer intersect select id as "ID", first_name as "NAME" from customer order by "ID" limit $1)',
        ])
        expect(mySqlQueries).toEqual(['select first_name as `NAME`, count(*) as `CUSTOMERS` from customer group by first_name having `NAME` <> ?'])
    })

    test('a-reference-from-a-subquery-of-the-having-uses-the-alias-its-list-writes', async () => {
        const queries: string[] = []
        const conn = new MySqlDBConnection(
            ofDatabase(
                new UpperCaseBacktickAliasRunner((_type, query) => {
                    queries.push(query)
                    return []
                }, {}),
                'mySql',
            ),
        )
        const other = tMySqlCustomer.as('other')
        await conn
            .selectFrom(tMySqlCustomer)
            .select({ name: tMySqlCustomer.firstName, customers: conn.countAll() })
            .groupBy('name')
            .having((columns) =>
                conn.exists(conn.subSelectUsing(tMySqlCustomer).from(other).where(other.firstName.equals(columns.name)).selectOneColumn(other.id)),
            )
            .executeSelectMany()
        expect(queries).toEqual([
            'select _grouped_1_.`NAME` as `NAME`, _grouped_1_.`CUSTOMERS` as `CUSTOMERS` from (select first_name as `NAME`, count(*) as `CUSTOMERS` from customer group by first_name) as _grouped_1_ where exists(select other.id as result from customer as other where other.first_name = _grouped_1_.`NAME`)',
        ])
    })

    test('the-order-by-of-an-arm-names-a-converted-column-by-its-inner-alias', async () => {
        // On SQL Server a stringDecimal is converted to its text; with a column added by a customization the wrapper that
        // converts passes on every column, and the arm names the converted column by its inner alias
        const queriesOf = (runner: MockQueryRunner, queries: string[]) => {
            const conn = new SqlServerDBConnection(runner)
            const costOf = (id: number) =>
                conn
                    .selectFrom(tSqlServerAmount)
                    .where(tSqlServerAmount.id.equals(id))
                    .select({ cost: tSqlServerAmount.price })
                    .customizeQuery({ beforeColumns: conn.rawFragment`${tSqlServerAmount.id} as extra_id, ` })
            return costOf(1)
                .orderBy('cost')
                .limit(1)
                .union(costOf(2))
                .executeSelectMany()
                .then(() => queries)
        }
        const queries: string[] = []
        const record = (_type: unknown, query: string) => {
            queries.push(query)
            return []
        }
        expect(await queriesOf(ofDatabase(new MockQueryRunner(record), 'sqlServer'), queries)).toEqual([
            'select convert(nvarchar(41), _sorted_2_._raw_cost_) as cost, _sorted_2_.* from (select * from (select id as extra_id,  price as _raw_cost_ from exact_amount where id = @0 order by _raw_cost_ offset 0 rows fetch next @1 rows only) _compound_1_ union select id as extra_id,  price as _raw_cost_ from exact_amount where id = @2) as _sorted_2_',
        ])
        queries.length = 0
        expect(await queriesOf(ofDatabase(new UpperCaseAliasRunner(record), 'sqlServer'), queries)).toEqual([
            'select convert(nvarchar(41), _sorted_2_._raw_cost_) as "COST", _sorted_2_.* from (select * from (select id as extra_id,  price as _raw_cost_ from exact_amount where id = @0 order by _raw_cost_ offset 0 rows fetch next @1 rows only) _compound_1_ union select id as extra_id,  price as _raw_cost_ from exact_amount where id = @2) as _sorted_2_',
        ])
    })

    test('a-select-that-isnt-the-outermost-query-keeps-the-aliases-of-the-library', async () => {
        const queries: string[] = []
        const conn = new DBConnection(
            new UpperCaseAliasRunner((type, query) => {
                queries.push(query)
                return type === 'insertReturningManyRows' ? [] : undefined
            }),
        )
        // The returning has a column with the path of a column of the select of the insert: only the returning is the result
        await conn
            .insertInto(tCustomer)
            .from(conn.selectFrom(tCustomer).select({ id: tCustomer.id, firstName: tCustomer.firstName }))
            .returning({ id: tCustomer.id })
            .executeInsertMany()
        expect(queries).toEqual(['insert into customer (id, first_name) select id as id, first_name as "firstName" from customer returning id as "ID"'])
    })

    test('sql-written-by-hand-gets-the-alias-the-library-writes-with-the-context-of-the-connection', () => {
        const names = ['id', 'firstName', 'Mixed Case', 'select']
        const connections = {
            mariaDB: new (class extends MariaDBConnection<'C'> {})(ofDatabase(new MockQueryRunner(() => undefined), 'mariaDB')),
            mySql: new (class extends MySqlConnection<'C'> {})(ofDatabase(new MockQueryRunner(() => undefined), 'mySql')),
            oracle: new (class extends OracleConnection<'C'> {})(ofDatabase(new MockQueryRunner(() => undefined), 'oracle')),
            postgreSql: new (class extends PostgreSqlConnection<'C'> {})(ofDatabase(new MockQueryRunner(() => undefined), 'postgreSql')),
            sqlite: new (class extends SqliteConnection<'C'> {})(ofDatabase(new MockQueryRunner(() => undefined), 'sqlite')),
            sqlServer: new (class extends SqlServerConnection<'C'> {})(ofDatabase(new MockQueryRunner(() => undefined), 'sqlServer')),
        }
        const aliases: { [database: string]: { connection: string[]; loose: string[] } } = {}
        for (const [database, connection] of Object.entries(connections)) {
            const context = connection.createQueryContext()
            const loose = queryContextWithoutConnection()
            aliases[database] = {
                connection: names.map((name) => connection.queryRunner.addResultColumn(name, 'string', context)),
                loose: names.map((name) => connection.queryRunner.addResultColumn(name, 'string', loose)),
            }
            expect(context.resultColumns?.map((column) => column.name)).toEqual(names)
        }
        // The library quotes a name only when it must: a reserved word, a name with a space, and on PostgreSQL and Oracle a
        // name the database would write in another case
        expect(aliases).toEqual({
            mariaDB: { connection: ['id', 'firstName', '`Mixed Case`', '`select`'], loose: ['`id`', '`firstName`', '`Mixed Case`', '`select`'] },
            mySql: { connection: ['id', 'firstName', '`Mixed Case`', '`select`'], loose: ['`id`', '`firstName`', '`Mixed Case`', '`select`'] },
            oracle: { connection: ['"id"', '"firstName"', '"Mixed Case"', '"select"'], loose: ['"id"', '"firstName"', '"Mixed Case"', '"select"'] },
            postgreSql: { connection: ['id', '"firstName"', '"Mixed Case"', '"select"'], loose: ['"id"', '"firstName"', '"Mixed Case"', '"select"'] },
            sqlite: { connection: ['id', 'firstName', '"Mixed Case"', '"select"'], loose: ['"id"', '"firstName"', '"Mixed Case"', '"select"'] },
            sqlServer: { connection: ['id', 'firstName', '[Mixed Case]', '[select]'], loose: ['[id]', '[firstName]', '[Mixed Case]', '[select]'] },
        })
    })

    test('the-context-of-an-execution-gets-the-alias-the-library-writes', async () => {
        // A query runner that adds a column of the result with the context it receives to execute a query of the
        // library gets the alias of the connection, as with createQueryContext() of the connection
        const aliases: string[] = []
        const connection: DBConnection = new DBConnection(
            new MockQueryRunner((_type, _query, _params, _index, context) => {
                aliases.push(
                    connection.queryRunner.addResultColumn('id', 'int', context),
                    connection.queryRunner.addResultColumn('firstName', 'string', context),
                )
                return []
            }),
        )
        await connection.selectFrom(tCustomer).select({ id: tCustomer.id }).executeSelectMany()
        expect(aliases).toEqual(['id', '"firstName"'])
    })
})
