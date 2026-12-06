import type { HasSource } from '../vocabulary/sources.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { sourceKind } from '../vocabulary/marks.js'

export interface RawFragment<SOURCE extends NSource> extends HasSource<SOURCE> {
    [sourceKind]: 'rawFragment'
}
