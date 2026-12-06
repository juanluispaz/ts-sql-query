import type { Sequence } from '../expressions/sequence.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { __newSequenceValueSource } from '../nodes/constants.js'
import { __adaptedTypeClassOf } from '../nodes/adaptedTypeClass.js'

export class SequenceQueryBuilder implements Sequence<any> {
    __sequenceName: string
    private __typeClass: DataTypeClass
    __typeAdapter: TypeAdapter | undefined

    constructor(sequenceName: string, typeClass: DataTypeClass, typeAdapter: TypeAdapter | undefined) {
        this.__sequenceName = sequenceName
        this.__typeClass = typeClass
        this.__typeAdapter = typeAdapter
    }
    nextValue(): any {
        return __newSequenceValueSource('_nextSequenceValue', this.__sequenceName, __adaptedTypeClassOf(this.__typeClass, this.__typeAdapter), 'required')
    }
    currentValue(): any {
        return __newSequenceValueSource('_currentSequenceValue', this.__sequenceName, __adaptedTypeClassOf(this.__typeClass, this.__typeAdapter), 'required')
    }
}