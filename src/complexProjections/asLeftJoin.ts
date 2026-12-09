import type { UsableKeyOf } from '../vocabulary/objectTypes.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { WritableColumnBrandsOf } from '../tables/Column.js'
import type { AnyValueSource, ValueSourceOfOptionality } from '../typeSystem/valueSource.js'
import type { RemapValueSourceTypeWithOptionalType } from '../typeSystem/base.js'

export type ColumnsForLeftJoin<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForLeftJoin<COLUMNS[K]>> & WritableColumnBrandsOf<COLUMNS[K]>
        : ColumnsForLeftJoin2<SOURCE, COLUMNS[K]> 
    }

type ColumnsForLeftJoin2<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForLeftJoin<COLUMNS[K]>> & WritableColumnBrandsOf<COLUMNS[K]>
        : ColumnsForLeftJoin3<SOURCE, COLUMNS[K]> 
    }
    
type ColumnsForLeftJoin3<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForLeftJoin<COLUMNS[K]>> & WritableColumnBrandsOf<COLUMNS[K]>
        : ColumnsForLeftJoin4<SOURCE, COLUMNS[K]> 
    }
    
type ColumnsForLeftJoin4<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForLeftJoin<COLUMNS[K]>> & WritableColumnBrandsOf<COLUMNS[K]>
        : ColumnsForLeftJoin5<SOURCE, COLUMNS[K]> 
    }
    
type ColumnsForLeftJoin5<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForLeftJoin<COLUMNS[K]>> & WritableColumnBrandsOf<COLUMNS[K]>
        : COLUMNS[K]
    }

type OptionalTypeForLeftJoin<TYPE> = 
    TYPE extends ValueSourceOfOptionality<infer OPTIONAL_TYPE> ? (
        'required' extends OPTIONAL_TYPE
        ? 'originallyRequired'
        : 'requiredOutsideRow' extends OPTIONAL_TYPE
        ? 'originallyRequired'
        : OPTIONAL_TYPE
    ) : never