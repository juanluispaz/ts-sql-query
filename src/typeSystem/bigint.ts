import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import { IntegersTypeWithoutOf } from './numeric.js'
import { bigintSqlDataType } from './numericSqlDataTypes.js'

/** An integer number of 64 bits, a JavaScript bigint */
export abstract class BigintType extends IntegersTypeWithoutOf<bigint, 'bigint'> {
    static override readonly type = 'bigint'
    static override readonly sqlDataType: SqlDataType | undefined = bigintSqlDataType
}
