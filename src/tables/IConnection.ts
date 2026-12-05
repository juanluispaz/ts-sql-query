import type { NDB } from '../vocabulary/sourceName.js'
import type { connection } from '../vocabulary/symbols.js'

export interface IConnection<DB extends NDB> {
    [connection]: DB
}