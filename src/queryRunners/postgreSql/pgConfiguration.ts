import { TsSqlProcessingError } from '../../errors/TsSqlError.js'
import type { SessionTimeZone } from '../processTimeZone.js'
import { postgreSqlOptionsTimeZone } from './postgreSqlSessionTimeZone.js'
import { isObjectLike } from '../../objects/plainObjects.js'

/**
 * pg must receive the values as text: in its binary mode (`binary: true`, of the client or of the pool) a numeric is
 * read wrong (1.50 as 1.51) and the parsers of the text are not used. Thrown when the query runner is created.
 */
export function requirePgTextMode(clientOrPool: unknown, queryRunner: string): void {
    if (!isObjectLike(clientOrPool)) {
        return
    }
    const options = 'options' in clientOrPool ? clientOrPool.options : undefined
    if (('binary' in clientOrPool && clientOrPool.binary === true) || (isObjectLike(options) && 'binary' in options && options.binary === true)) {
        throw new TsSqlProcessingError(
            { reason: 'INVALID_CONFIGURATION', name: 'binary', value: true },
            queryRunner + ' requires pg without the binary mode (binary: true): in it pg reads a numeric wrong and the values are not received as text',
        )
    }
}

/**
 * The zone pg gives the session (see rejectSessionNotInDatabaseZone): only through `options` (`-c TimeZone=…`), given in
 * the configuration, in the `options` of the connection string or in `PGOPTIONS`, which a client has together in
 * `connectionParameters` (a client of a pool too). Undefined when it sets none.
 */
export function pgSessionTimeZone(client: unknown, queryRunner: string): SessionTimeZone | undefined {
    const parameters = isObjectLike(client) && 'connectionParameters' in client ? client.connectionParameters : undefined
    const options = isObjectLike(parameters) && 'options' in parameters ? parameters.options : undefined
    const timeZone = postgreSqlOptionsTimeZone(options)
    return timeZone === undefined ? undefined : { queryRunner, timeZone, name: 'options', value: options, origin: "pg's options (-c TimeZone)" }
}
