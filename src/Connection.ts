import type { AbstractConnection } from './connections/AbstractConnection.js'
import type { NDB } from './utils/sourceName.js'
import type { transactionIsolationLevel } from './utils/symbols.js'

/** Any connection of the database given: the type to receive a connection without naming its class */
export type Connection<DB extends NDB> = AbstractConnection<DB>

/** An isolation level built by a connection: only that connection accepts it */
export interface TransactionIsolationLevel<DB extends NDB = NDB> {
    [transactionIsolationLevel]: DB
}
