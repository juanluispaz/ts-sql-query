/**
 * A localDateTime or a localTime of PostgreSQL with a databaseTimeZone other than UTC: sent as a timestamptz, which the
 * database converts with its session (PostgreSqlConnection.transformValueToDB)
 */
export const postgreSqlZonedParam: unique symbol = Symbol('ts-sql-query.postgreSqlZonedParam')
