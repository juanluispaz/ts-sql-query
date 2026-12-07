import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import type {
    DefaultTypeAdapter,
    TypeAdapterPlaceholderContext,
    TypeAdapterProjectionContext,
    TypeAdapterValueFromDBContext,
    TypeAdapterValueToDBContext,
} from '../typeAdapters/TypeAdapter.js'

/** What a type adapter reads of the class of a data type (`StringType`, `MoneyType`): its type name and its SQL data type */
export interface DataTypeClass {
    /**
     * The type name of the data type (`'int'`, `'Money'`): the static `type` of its class, which a class of the user
     * says by convention; when it doesn't, the name of the class (`MoneyType`)
     */
    readonly type: string
    /**
     * The type in the database of the values of the data type, when the column doesn't say a more precise one (see
     * `SqlDataType`); undefined for a data type whose values only the user knows (an enum, a type of the user that extends `EqualableType`)
     */
    readonly sqlDataType?: SqlDataType | undefined
}

/** The conversions of the values of a class of a data type: its statics, as BaseType declares them */
export interface DataTypeConversions {
    transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown
    transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown
    transformPlaceholder(placeholder: string, context: TypeAdapterPlaceholderContext, next: DefaultTypeAdapter): string
    transformProjection(sql: string, context: TypeAdapterProjectionContext, next: DefaultTypeAdapter): string
}

/** The conversions of a class of a data type: statics every class of a data type has (it extends BaseType), which DataTypeClass doesn't declare */
export function conversionsOf(typeClass: DataTypeClass): DataTypeConversions {
    return typeClass as unknown as DataTypeConversions
}
