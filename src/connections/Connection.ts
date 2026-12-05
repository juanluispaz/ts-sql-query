import type { AbstractConnection } from './AbstractConnection.js'
import type { NDB } from '../vocabulary/sourceName.js'
import type { transactionIsolationLevel } from '../vocabulary/symbols.js'

/** Any connection of the database given: the type to receive a connection without naming its class */
export type Connection<DB extends NDB> = AbstractConnection<DB>

/** An isolation level built by a connection: only that connection accepts it */
export interface TransactionIsolationLevel<DB extends NDB = NDB> {
    [transactionIsolationLevel]: DB
}
