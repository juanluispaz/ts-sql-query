/*
 * The keys of what the library keeps for its own query runners in the context of a parameter
 * (QueryParamContextImpl.setMetadata). These symbols are keys of values that exist at run time.
 */

/**
 * A localDateTime or a localTime of PostgreSQL with a databaseTimeZone other than UTC: sent as a timestamptz, which the
 * database converts with its session (PostgreSqlConnection.transformValueToDB)
 */
export const postgreSqlZonedParam: unique symbol = Symbol('postgreSqlZonedParam')
