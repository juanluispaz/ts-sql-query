import type { HasSource } from '../vocabulary/sources.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { type } from '../vocabulary/symbols.js'

export interface RawFragment<SOURCE extends NSource> extends HasSource<SOURCE> {
    [type]: 'rawFragment'
}
