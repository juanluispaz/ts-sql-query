import type { SqlDataType } from '../typeAdapters/TypeAdapter.js'

/** The type in the database of a date without a time and without a zone */
export const localDateSqlDataType: SqlDataType = { family: 'datetime', fields: 'date' }
/** The type in the database of a time of the day without a date and without a zone */
export const localTimeSqlDataType: SqlDataType = { family: 'datetime', fields: 'time' }
/** The type in the database of a date and a time of the day without a zone */
export const localDateTimeSqlDataType: SqlDataType = { family: 'datetime', fields: 'timestamp' }
