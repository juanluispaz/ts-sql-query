// The context of a query for a query runner used alone, without a connection: the runner tests send it SQL written by
// hand and the statements of a transaction, or set in it what a SQL builder would set. Every context the library makes
// has the configuration of its connection; this one has the configuration of no connection, which answers as a
// connection without any setting: no zone of the database, no native type for a SQL data type, every identifier as it
// is. A query runner reads in it what it read in a context of a connection with the defaults; what a setting of a
// connection changes is tested through that connection.

import type { ConnectionConfiguration, SqlDataType } from '#ts-sql-query'
import { QueryContextImpl } from '#testing/infra'

// A class of its own: the library keeps what it computes once per class of connection on the class of the configuration
class ConfigurationOfNoConnection implements ConnectionConfiguration {
    readonly allowEmptyString: boolean
    readonly compatibilityVersion: number

    constructor() {
        this.allowEmptyString = true
        this.compatibilityVersion = Number.MAX_SAFE_INTEGER
    }

    escape(identifier: string): string {
        return identifier
    }
    sqlDataTypeFrom(nativeName: string): SqlDataType {
        throw new Error('A query runner used without a connection has no SQL data type for ' + nativeName)
    }
    nativeSqlDataTypeOf(_sqlDataType: SqlDataType): string | undefined {
        return undefined
    }
}

const configurationOfNoConnection = new ConfigurationOfNoConnection()

/** A new context of a query, with the configuration of no connection */
export function queryContextWithoutConnection(): QueryContextImpl {
    return new QueryContextImpl(configurationOfNoConnection)
}
