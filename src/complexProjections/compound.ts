import type { UsableKeyOf } from '../utils/objectUtils.js'
import type { HasSource } from '../utils/ITableOrView.js'
import type { ProjectedColumnsOf } from './columnGroups.js'
import type { NSource } from '../utils/sourceName.js'
import type { AnyValueSource, OptionalTypeRequiredOrAny, TypedValueSource } from '../typeSystem/valueSource.js'
import type { RemapIValueSourceTypeWithOptionalType } from '../typeSystem/base.js'

export type ColumnsForCompound<SOURCE extends NSource, COLUMNS> = COLUMNS extends AnyValueSource 
    ? RemapIValueSourceTypeWithOptionalType<SOURCE, COLUMNS, CompoundColumnOptionalType<COLUMNS>> 
    : COLUMNS extends HasSource<any>
    ? ColumnsForCompound1<SOURCE, ProjectedColumnsOf<COLUMNS>>
    : ColumnsForCompound1<SOURCE, COLUMNS>

type ColumnsForCompound1<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapIValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], CompoundColumnOptionalType<COLUMNS[K]>> 
        : NonNullable<COLUMNS[K]> extends HasSource<any> ? ColumnsForCompoundTable1<SOURCE, ProjectedColumnsOf<NonNullable<COLUMNS[K]>>>
        : { [P in keyof ColumnsForCompound2<SOURCE, COLUMNS[K]>]: ColumnsForCompound2<SOURCE, COLUMNS[K]>[P] }
    }

type ColumnsForCompound2<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapIValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], CompoundColumnOptionalType<COLUMNS[K]>> 
        : NonNullable<COLUMNS[K]> extends HasSource<any> ? ColumnsForCompoundTable1<SOURCE, ProjectedColumnsOf<NonNullable<COLUMNS[K]>>>
        : { [P in keyof ColumnsForCompound3<SOURCE, COLUMNS[K]>]: ColumnsForCompound3<SOURCE, COLUMNS[K]>[P] }
    }
    
type ColumnsForCompound3<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapIValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], CompoundColumnOptionalType<COLUMNS[K]>> 
        : NonNullable<COLUMNS[K]> extends HasSource<any> ? ColumnsForCompoundTable1<SOURCE, ProjectedColumnsOf<NonNullable<COLUMNS[K]>>>
        : { [P in keyof ColumnsForCompound4<SOURCE, COLUMNS[K]>]: ColumnsForCompound4<SOURCE, COLUMNS[K]>[P] }
    }
    
type ColumnsForCompound4<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapIValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], CompoundColumnOptionalType<COLUMNS[K]>> 
        : NonNullable<COLUMNS[K]> extends HasSource<any> ? ColumnsForCompoundTable1<SOURCE, ProjectedColumnsOf<NonNullable<COLUMNS[K]>>>
        : { [P in keyof ColumnsForCompound5<SOURCE, COLUMNS[K]>]: ColumnsForCompound5<SOURCE, COLUMNS[K]>[P] }
    }
    
type ColumnsForCompound5<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapIValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], CompoundColumnOptionalType<COLUMNS[K]>> 
        : COLUMNS[K]
    }

// A table placed whole: its columns and groups, with levels of their own (ProjectedColumnsOf)
type ColumnsForCompoundTable1<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapIValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], CompoundColumnOptionalType<COLUMNS[K]>> 
        : { [P in keyof ColumnsForCompoundTable2<SOURCE, COLUMNS[K]>]: ColumnsForCompoundTable2<SOURCE, COLUMNS[K]>[P] }
    }

type ColumnsForCompoundTable2<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapIValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], CompoundColumnOptionalType<COLUMNS[K]>> 
        : { [P in keyof ColumnsForCompoundTable3<SOURCE, COLUMNS[K]>]: ColumnsForCompoundTable3<SOURCE, COLUMNS[K]>[P] }
    }

type ColumnsForCompoundTable3<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapIValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], CompoundColumnOptionalType<COLUMNS[K]>> 
        : { [P in keyof ColumnsForCompoundTable4<SOURCE, COLUMNS[K]>]: ColumnsForCompoundTable4<SOURCE, COLUMNS[K]>[P] }
    }

type ColumnsForCompoundTable4<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapIValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], CompoundColumnOptionalType<COLUMNS[K]>> 
        : { [P in keyof ColumnsForCompoundTable5<SOURCE, COLUMNS[K]>]: ColumnsForCompoundTable5<SOURCE, COLUMNS[K]>[P] }
    }

type ColumnsForCompoundTable5<SOURCE extends NSource, COLUMNS> =
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapIValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], CompoundColumnOptionalType<COLUMNS[K]>> 
        : COLUMNS[K]
    }

type CompoundColumnOptionalType<COLUMN> = 
    COLUMN extends TypedValueSource<any, any, infer OPTIONAL_TYPE> 
    ? OptionalTypeRequiredOrAny<OPTIONAL_TYPE>
    : never