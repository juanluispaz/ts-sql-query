/*
 * The keys of what the library keeps for its own query runners in the context of a parameter
 * (QueryParamContextImpl.setMetadata). These symbols are keys of values that exist at run time.
 */

/** A localDateTime or a localTime that Oracle holds in a DATE (OracleDateAsTimestampTypeAdapter) */
export const oracleDateParam: unique symbol = Symbol('oracleDateParam')
/**
 * A localDateTime or a localTime of Oracle with a databaseTimeZone other than UTC: sent as a TIMESTAMP WITH LOCAL TIME
 * ZONE, which the database converts with its session (OracleConnection.transformValueToDB)
 */
export const oracleZonedParam: unique symbol = Symbol('oracleZonedParam')
