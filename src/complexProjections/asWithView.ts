import type { Expand, UsableKeyOf } from '../vocabulary/objectTypes.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { AnyValueSource, ValueSourceOfOptionality } from '../typeSystem/valueSource.js'
import type { RemapValueSourceTypeWithOptionalType } from '../typeSystem/base.js'

export type ColumnsForWithView<SOURCE extends NSource, COLUMNS> =
    COLUMNS extends AnyValueSource
    ? Expand<{ result: RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS, OptionalTypeForWith<COLUMNS>> }>
    : Expand<
    { [K in UsableKeyOf<COLUMNS>]:
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWith<COLUMNS[K]>>
        : ColumnsForWithView2<SOURCE, COLUMNS[K]>
    }
>

type ColumnsForWithView2<SOURCE extends NSource, COLUMNS> = Expand<
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWith<COLUMNS[K]>> 
        : ColumnsForWithView3<SOURCE, COLUMNS[K]> 
    }
>
    
type ColumnsForWithView3<SOURCE extends NSource, COLUMNS> = Expand<
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWith<COLUMNS[K]>> 
        : ColumnsForWithView4<SOURCE, COLUMNS[K]> 
    }
>
    
type ColumnsForWithView4<SOURCE extends NSource, COLUMNS> = Expand<
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWith<COLUMNS[K]>> 
        : ColumnsForWithView5<SOURCE, COLUMNS[K]> 
    }
>
    
type ColumnsForWithView5<SOURCE extends NSource, COLUMNS> = Expand<
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWith<COLUMNS[K]>> 
        : COLUMNS[K]
    }
>

// See README.md, "The run-time twins"
type OptionalTypeForWith<TYPE> = 
    TYPE extends ValueSourceOfOptionality<infer OPTIONAL_TYPE> ? (
        'required' extends OPTIONAL_TYPE
        ? 'required'
        : 'optional'
    ) : never