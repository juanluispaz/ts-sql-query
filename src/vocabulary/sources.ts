import type { NDB, NDBWithType, NDBType, NSource, NWithSameDB } from './sourceName.js'
import type { source } from './symbols.js'

// What has a source for TypeScript, and the constraints of a source that must be of a database or of the same database
// as another

export interface HasSource<SOURCE extends NSource> {
    [source]: SOURCE
}

export interface OfDB<DB_TYPE extends NDBType> {
    [source]: NDBWithType<DB_TYPE>
}

export interface OfSameDB<SOURCE extends HasSource<any>> {
    [source]: NWithSameDB<SOURCE[typeof source]>
}

export interface SameDB<DB extends NDB> {
    [source]: NWithSameDB<DB>
}
