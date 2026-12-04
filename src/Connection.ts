import type { AbstractConnection } from './connections/AbstractConnection.js'
import type { NDB } from './utils/sourceName.js'

/** Any connection of the database given: the type to receive a connection without naming its class */
export type Connection<DB extends NDB> = AbstractConnection<DB>
export type { TransactionIsolationLevel } from './connections/AbstractConnection.js'
