import type { UsableKeyOf } from '../vocabulary/objectTypes.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { AnyValueSource, OptionalTypeRequiredOrAny, ValueSourceOfOptionality } from '../typeSystem/valueSource.js'
import type { RemapValueSourceLikeTypeWithOptionalType } from '../typeSystem/base.js'

export type ColumnsForCompound<SOURCE extends NSource, COLUMNS> = COLUMNS extends AnyValueSource 
    ? RemapValueSourceLikeTypeWithOptionalType<SOURCE, COLUMNS, CompoundColumnOptionalType<COLUMNS>> 
    : ColumnsForCompound1<SOURCE, COLUMNS>

type ColumnsForCompound1<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceLikeTypeWithOptionalType<SOURCE, COLUMNS[K], CompoundColumnOptionalType<COLUMNS[K]>> 
        : { [P in keyof ColumnsForCompound2<SOURCE, COLUMNS[K]>]: ColumnsForCompound2<SOURCE, COLUMNS[K]>[P] }
    }

type ColumnsForCompound2<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceLikeTypeWithOptionalType<SOURCE, COLUMNS[K], CompoundColumnOptionalType<COLUMNS[K]>> 
        : { [P in keyof ColumnsForCompound3<SOURCE, COLUMNS[K]>]: ColumnsForCompound3<SOURCE, COLUMNS[K]>[P] }
    }
    
type ColumnsForCompound3<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceLikeTypeWithOptionalType<SOURCE, COLUMNS[K], CompoundColumnOptionalType<COLUMNS[K]>> 
        : { [P in keyof ColumnsForCompound4<SOURCE, COLUMNS[K]>]: ColumnsForCompound4<SOURCE, COLUMNS[K]>[P] }
    }
    
type ColumnsForCompound4<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceLikeTypeWithOptionalType<SOURCE, COLUMNS[K], CompoundColumnOptionalType<COLUMNS[K]>> 
        : { [P in keyof ColumnsForCompound5<SOURCE, COLUMNS[K]>]: ColumnsForCompound5<SOURCE, COLUMNS[K]>[P] }
    }
    
type ColumnsForCompound5<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceLikeTypeWithOptionalType<SOURCE, COLUMNS[K], CompoundColumnOptionalType<COLUMNS[K]>> 
        : COLUMNS[K]
    }

type CompoundColumnOptionalType<COLUMN> = 
    COLUMN extends ValueSourceOfOptionality<infer OPTIONAL_TYPE> 
    ? OptionalTypeRequiredOrAny<OPTIONAL_TYPE>
    : never