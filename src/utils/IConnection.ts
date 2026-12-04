import type { NDB } from './sourceName.js'
import type { connection } from './symbols.js'

export interface IConnection<DB extends NDB> {
    [connection]: DB
}