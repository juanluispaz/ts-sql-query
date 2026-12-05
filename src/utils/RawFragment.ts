import type { HasSource } from './ITableOrView.js'
import type { NSource } from './sourceName.js'
import type { type } from './symbols.js'

export interface RawFragment<SOURCE extends NSource> extends HasSource<SOURCE> {
    [type]: 'rawFragment'
}
