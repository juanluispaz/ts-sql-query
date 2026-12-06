import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'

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
