/** A localDateTime or a localTime that Oracle holds in a DATE (OracleDateAsTimestampTypeAdapter) */
export const oracleDateParam: unique symbol = Symbol('oracleDateParam')
/**
 * A localDateTime or a localTime of Oracle with a databaseTimeZone other than UTC: sent as a TIMESTAMP WITH LOCAL TIME
 * ZONE, which the database converts with its session (OracleConnection.transformValueToDB)
 */
export const oracleZonedParam: unique symbol = Symbol('oracleZonedParam')
/**
 * An OUT bind of a RETURNING that the library added (oracleOutParam): only these are given to oracledb as bind
 * descriptors; any other object in the params is a value
 */
export const oracleOutBindParam: unique symbol = Symbol('oracleOutBindParam')
