/**
 * What the `sql` a postgres.js or Bun SQL query runner was created with is: the client of a pool, a connection the
 * caller reserved (it can be released), or a transaction the caller began (it can create savepoints)
 */
export type GivenSqlConnection = 'pool' | 'reserved' | 'transaction'

export function getGivenSqlConnection(sql: object): GivenSqlConnection {
    if ('savepoint' in sql && typeof sql.savepoint === 'function') {
        return 'transaction'
    }
    if ('release' in sql && typeof sql.release === 'function') {
        return 'reserved'
    }
    return 'pool'
}

/** Whether the `Sql` is the client of a pool, of the type POOL: neither a reserved connection nor a transaction */
export function isPoolSql<SQL extends object, POOL extends SQL>(sql: SQL): sql is POOL {
    return getGivenSqlConnection(sql) === 'pool'
}

/** Whether the `Sql` is a connection the caller reserved, of the type RESERVED */
export function isReservedSql<SQL extends object, RESERVED extends SQL>(sql: SQL): sql is RESERVED {
    return getGivenSqlConnection(sql) === 'reserved'
}
