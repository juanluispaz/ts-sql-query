import type { UsableKeyOf } from '../utils/objectUtils.js'
import type { IsColumnsGroupCandidate } from './columnGroups.js'
import type { NSource } from '../utils/sourceName.js'
import type { WritableColumnBrandsOf } from '../utils/Column.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { RemapValueSourceType } from '../typeSystem/base.js'

export type ColumnsForAlias<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceType<SOURCE, COLUMNS[K]> & WritableColumnBrandsOf<COLUMNS[K]>
        : IsColumnsGroupCandidate<NonNullable<COLUMNS[K]>> extends true ? ColumnsForAlias2<SOURCE, COLUMNS[K]> : COLUMNS[K]
    }

type ColumnsForAlias2<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceType<SOURCE, COLUMNS[K]> & WritableColumnBrandsOf<COLUMNS[K]>
        : IsColumnsGroupCandidate<NonNullable<COLUMNS[K]>> extends true ? ColumnsForAlias3<SOURCE, COLUMNS[K]> : COLUMNS[K]
    }
    
type ColumnsForAlias3<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceType<SOURCE, COLUMNS[K]> & WritableColumnBrandsOf<COLUMNS[K]>
        : IsColumnsGroupCandidate<NonNullable<COLUMNS[K]>> extends true ? ColumnsForAlias4<SOURCE, COLUMNS[K]> : COLUMNS[K]
    }
    
type ColumnsForAlias4<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceType<SOURCE, COLUMNS[K]> & WritableColumnBrandsOf<COLUMNS[K]>
        : IsColumnsGroupCandidate<NonNullable<COLUMNS[K]>> extends true ? ColumnsForAlias5<SOURCE, COLUMNS[K]> : COLUMNS[K]
    }
    
type ColumnsForAlias5<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceType<SOURCE, COLUMNS[K]> & WritableColumnBrandsOf<COLUMNS[K]>
        : COLUMNS[K]
    }
