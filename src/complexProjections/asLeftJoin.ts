import type { UsableKeyOf } from '../utils/objectUtils.js'
import type { NSource } from '../utils/sourceName.js'
import type { WritableColumnBrandsOf } from '../utils/Column.js'
import type { AnyValueSource, TypedValueSource } from '../typeSystem/valueSource.js'
import type { RemapValueSourceTypeWithOptionalType } from '../typeSystem/base.js'

/*
 * Reassign all columns to the source of a left join (they become optional)
 */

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
        : COLUMNS[K] // Stop recursion
    }

type OptionalTypeForLeftJoin<TYPE> = 
    TYPE extends TypedValueSource<any, any, infer OPTIONAL_TYPE> ? (
        'required' extends OPTIONAL_TYPE
        ? 'originallyRequired'
        : OPTIONAL_TYPE
    ) : never