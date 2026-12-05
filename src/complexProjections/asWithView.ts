import type { Expand, UsableKeyOf } from '../utils/objectUtils.js'
import type { HasSource } from '../utils/ITableOrView.js'
import type { ProjectedColumnsOf } from './columnGroups.js'
import type { NSource } from '../utils/sourceName.js'
import type { AnyValueSource, TypedValueSource } from '../typeSystem/valueSource.js'
import type { RemapValueSourceTypeWithOptionalType } from '../typeSystem/base.js'

export type ColumnsForWithView<SOURCE extends NSource, COLUMNS> =
    COLUMNS extends AnyValueSource
    ? Expand<{ result: RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS, OptionalTypeForWith<COLUMNS>> }>
    : COLUMNS extends HasSource<any>
    ? ColumnsForWithViewTable1<SOURCE, ProjectedColumnsOf<COLUMNS>>
    : Expand<
    { [K in UsableKeyOf<COLUMNS>]:
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWith<COLUMNS[K]>>
        : NonNullable<COLUMNS[K]> extends HasSource<any> ? ColumnsForWithViewTable1<SOURCE, ProjectedColumnsOf<NonNullable<COLUMNS[K]>>>
        : ColumnsForWithView2<SOURCE, COLUMNS[K]>
    }
>

type ColumnsForWithView2<SOURCE extends NSource, COLUMNS> = Expand<
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWith<COLUMNS[K]>> 
        : NonNullable<COLUMNS[K]> extends HasSource<any> ? ColumnsForWithViewTable1<SOURCE, ProjectedColumnsOf<NonNullable<COLUMNS[K]>>>
        : ColumnsForWithView3<SOURCE, COLUMNS[K]> 
    }
>
    
type ColumnsForWithView3<SOURCE extends NSource, COLUMNS> = Expand<
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWith<COLUMNS[K]>> 
        : NonNullable<COLUMNS[K]> extends HasSource<any> ? ColumnsForWithViewTable1<SOURCE, ProjectedColumnsOf<NonNullable<COLUMNS[K]>>>
        : ColumnsForWithView4<SOURCE, COLUMNS[K]> 
    }
>
    
type ColumnsForWithView4<SOURCE extends NSource, COLUMNS> = Expand<
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWith<COLUMNS[K]>> 
        : NonNullable<COLUMNS[K]> extends HasSource<any> ? ColumnsForWithViewTable1<SOURCE, ProjectedColumnsOf<NonNullable<COLUMNS[K]>>>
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

// A table placed whole: its columns and groups, with levels of their own (ProjectedColumnsOf)
type ColumnsForWithViewTable1<SOURCE extends NSource, COLUMNS> = Expand<
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWith<COLUMNS[K]>> 
        : ColumnsForWithViewTable2<SOURCE, COLUMNS[K]> 
    }
>

type ColumnsForWithViewTable2<SOURCE extends NSource, COLUMNS> = Expand<
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWith<COLUMNS[K]>> 
        : ColumnsForWithViewTable3<SOURCE, COLUMNS[K]> 
    }
>

type ColumnsForWithViewTable3<SOURCE extends NSource, COLUMNS> = Expand<
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWith<COLUMNS[K]>> 
        : ColumnsForWithViewTable4<SOURCE, COLUMNS[K]> 
    }
>

type ColumnsForWithViewTable4<SOURCE extends NSource, COLUMNS> = Expand<
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWith<COLUMNS[K]>> 
        : ColumnsForWithViewTable5<SOURCE, COLUMNS[K]> 
    }
>

type ColumnsForWithViewTable5<SOURCE extends NSource, COLUMNS> = Expand<
    { [K in UsableKeyOf<COLUMNS>]: 
        COLUMNS[K] extends AnyValueSource | undefined
        ? RemapValueSourceTypeWithOptionalType<SOURCE, COLUMNS[K], OptionalTypeForWith<COLUMNS[K]>> 
        : COLUMNS[K]
    }
>

// See README.md, "The run-time twins"
type OptionalTypeForWith<TYPE> = 
    TYPE extends TypedValueSource<any, any, infer OPTIONAL_TYPE> ? (
        'required' extends OPTIONAL_TYPE
        ? 'required'
        : 'optional'
    ) : never