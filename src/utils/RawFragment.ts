import type { IRawFragment } from './ITableOrView.js'
import type { NSource } from './sourceName.js'

export interface RawFragment<SOURCE extends NSource> extends IRawFragment<SOURCE> {
}
