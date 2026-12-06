// The connections and the tables the cases of the bench use. Nothing here reaches a database: the queries run on a
// MockQueryRunner that imitates the pool runner of the database, so the parameters are added as that runner adds them,
// or on the query runner of a pool (pg, mysql2, mssql) over a stand-in of the pool of the driver.

import { MockQueryRunner, Table, type MockQueryExecutor } from '#ts-sql-query'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { PgPoolQueryRunner } from '#ts-sql-query/postgresql/pg'
import { MySqlConnection } from '#ts-sql-query/mysql'
import { MySql2PoolQueryRunner } from '#ts-sql-query/mysql/mysql2'
import { SqlServerConnection } from '#ts-sql-query/sqlserver'
import { MssqlPoolPromiseQueryRunner } from '#ts-sql-query/sqlserver/mssql'
import { SqliteConnection } from '#ts-sql-query/sqlite'
import { OracleConnection } from '#ts-sql-query/oracle'
import type { Pool } from 'pg'
import type { Pool as MySql2Pool } from 'mysql2'
import type { ConnectionPool } from 'mssql'

export class BenchConnection extends PostgreSqlConnection<'BenchConnection'> {}

export function createConnection(executor?: MockQueryExecutor): BenchConnection {
    const config = { queryRunner: 'PgPoolQueryRunner' } as const
    return new BenchConnection(executor ? new MockQueryRunner(executor, config) : new MockQueryRunner(config))
}

export class BenchMySqlConnection extends MySqlConnection<'BenchMySqlConnection'> {}

/** A MySQL connection over a MockQueryRunner that imitates the mysql2 pool runner */
export function createMySqlConnection(): BenchMySqlConnection {
    return new BenchMySqlConnection(new MockQueryRunner({ queryRunner: 'MySql2PoolQueryRunner' }))
}

export class BenchSqliteConnection extends SqliteConnection<'BenchSqliteConnection'> {}

/** A SQLite connection over a MockQueryRunner that imitates the better-sqlite3 runner */
export function createSqliteConnection(): BenchSqliteConnection {
    return new BenchSqliteConnection(new MockQueryRunner({ queryRunner: 'BetterSqlite3QueryRunner' }))
}

export class BenchOracleConnection extends OracleConnection<'BenchOracleConnection'> {}

/** An Oracle connection over a MockQueryRunner that imitates the oracledb pool runner */
export function createOracleConnection(): BenchOracleConnection {
    return new BenchOracleConnection(new MockQueryRunner({ queryRunner: 'OracleDBPoolQueryRunner' }))
}

/**
 * A connection over a PgPoolQueryRunner whose pool is a stand-in of pg's `Pool`: connect() gives the same client
 * each time, and its query() resolves the given rows without a database. It measures what the query runner of a pool
 * costs on each query (take a client, run, give it back) over what the library does anyway.
 */
export function createPgPoolConnection(rows: readonly object[]): BenchConnection {
    const result = { rows, rowCount: rows.length, command: 'SELECT' }
    const client = {
        connectionParameters: {},
        query() {
            return Promise.resolve(result)
        },
        release() {
        },
        getTypeParser() {
            return keepValue
        },
    }
    const pool = {
        options: {},
        connect() {
            return Promise.resolve(client)
        },
    }
    return new BenchConnection(new PgPoolQueryRunner(pool as unknown as Pool))
}

function keepValue(value: unknown): unknown {
    return value
}

/**
 * A MySQL connection over a MySql2PoolQueryRunner whose pool is a stand-in of mysql2's `Pool`: getConnection() gives
 * the same connection each time, and its query() gives the given rows without a database
 */
export function createMySql2PoolConnection(rows: readonly object[]): BenchMySqlConnection {
    const connection = {
        config: {},
        query(_query: unknown, _params: unknown, callback: (error: null, rows: readonly object[]) => void) {
            callback(null, rows)
        },
        release() {
        },
    }
    const pool = {
        getConnection(callback: (error: null, connection: unknown) => void) {
            callback(null, connection)
        },
    }
    return new BenchMySqlConnection(new MySql2PoolQueryRunner(pool as unknown as MySql2Pool))
}

export class BenchSqlServerConnection extends SqlServerConnection<'BenchSqlServerConnection'> {}

/**
 * A SQL Server connection over a MssqlPoolPromiseQueryRunner whose pool is a stand-in of mssql's `ConnectionPool`:
 * each request() gives a request whose query() resolves the given rows without a database
 */
export function createMssqlPoolConnection(rows: readonly object[]): BenchSqlServerConnection {
    const result = { recordset: rows, rowsAffected: [rows.length] }
    const pool = {
        config: { options: {} },
        request() {
            return {
                arrayRowMode: false,
                input() {
                },
                query() {
                    return Promise.resolve(result)
                },
            }
        },
    }
    return new BenchSqlServerConnection(new MssqlPoolPromiseQueryRunner(Promise.resolve(pool as unknown as ConnectionPool)))
}

export const tCompany = new class TCompany extends Table<BenchConnection, 'TCompany'> {
    id = this.autogeneratedPrimaryKey('id', 'int')
    name = this.column('name', 'string')
    parentId = this.optionalColumn('parent_id', 'int')
    country = this.optionalColumn('country', 'string')
    constructor() {
        super('company')
    }
}()

export const tCustomer = new class TCustomer extends Table<BenchConnection, 'TCustomer'> {
    id = this.autogeneratedPrimaryKey('id', 'int')
    firstName = this.column('first_name', 'string')
    lastName = this.column('last_name', 'string')
    email = this.optionalColumn('email', 'string')
    birthday = this.optionalColumn('birthday', 'localDate')
    registeredAt = this.column('registered_at', 'localDateTime')
    balance = this.column('balance', 'stringDecimal')
    companyId = this.column('company_id', 'int')
    constructor() {
        super('customer')
    }
}()

export const tOrder = new class TOrder extends Table<BenchConnection, 'TOrder'> {
    id = this.autogeneratedPrimaryKey('id', 'int')
    customerId = this.column('customer_id', 'int')
    total = this.column('total', 'stringDecimal')
    price = this.column('price', 'dnumDecimal')
    placedOn = this.column('placed_on', 'plainDate')
    placedAt = this.column('placed_at', 'instant')
    shippedAt = this.optionalColumn('shipped_at', 'plainDateTime')
    constructor() {
        super('orders')
    }
}()

export const tMySqlCustomer = new class TMySqlCustomer extends Table<BenchMySqlConnection, 'TMySqlCustomer'> {
    id = this.autogeneratedPrimaryKey('id', 'int')
    firstName = this.column('first_name', 'string')
    lastName = this.column('last_name', 'string')
    email = this.optionalColumn('email', 'string')
    companyId = this.column('company_id', 'int')
    constructor() {
        super('customer')
    }
}()

/** A table whose name is given: each instance is another table, with the same columns */
export class TCustomerOf extends Table<BenchConnection, 'TCustomerOf'> {
    id = this.autogeneratedPrimaryKey('id', 'int')
    firstName = this.column('first_name', 'string')
    lastName = this.column('last_name', 'string')
    email = this.optionalColumn('email', 'string')
    constructor(name: string) {
        super(name)
    }
}

export const tSqlServerCustomer = new class TSqlServerCustomer extends Table<BenchSqlServerConnection, 'TSqlServerCustomer'> {
    id = this.autogeneratedPrimaryKey('id', 'int')
    firstName = this.column('first_name', 'string')
    lastName = this.column('last_name', 'string')
    email = this.optionalColumn('email', 'string')
    constructor() {
        super('customer')
    }
}()

export const tSqliteCompany = new class TSqliteCompany extends Table<BenchSqliteConnection, 'TSqliteCompany'> {
    id = this.autogeneratedPrimaryKey('id', 'int')
    name = this.column('name', 'string')
    isPartner = this.column('is_partner', 'boolean')
    constructor() {
        super('company')
    }
}()

export const tSqliteCustomer = new class TSqliteCustomer extends Table<BenchSqliteConnection, 'TSqliteCustomer'> {
    id = this.autogeneratedPrimaryKey('id', 'int')
    firstName = this.column('first_name', 'string')
    lastName = this.column('last_name', 'string')
    email = this.optionalColumn('email', 'string')
    isActive = this.column('is_active', 'boolean')
    isVip = this.column('is_vip', 'boolean')
    companyId = this.column('company_id', 'int')
    constructor() {
        super('customer')
    }
}()

export const tOracleCompany = new class TOracleCompany extends Table<BenchOracleConnection, 'TOracleCompany'> {
    id = this.autogeneratedPrimaryKey('id', 'int')
    name = this.column('name', 'string')
    isPartner = this.column('is_partner', 'boolean')
    constructor() {
        super('company')
    }
}()

export const tOracleCustomer = new class TOracleCustomer extends Table<BenchOracleConnection, 'TOracleCustomer'> {
    id = this.autogeneratedPrimaryKey('id', 'int')
    firstName = this.column('first_name', 'string')
    lastName = this.column('last_name', 'string')
    email = this.optionalColumn('email', 'string')
    isActive = this.column('is_active', 'boolean')
    isVip = this.column('is_vip', 'boolean')
    companyId = this.column('company_id', 'int')
    constructor() {
        super('customer')
    }
}()
