import type { Sequence } from '../expressions/sequence.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { __newSequenceValueSource } from '../nodes/constants.js'
import { __adaptedTypeClassOf } from '../nodes/adaptedTypeClass.js'

export class SequenceQueryBuilder implements Sequence<any> {
    private readonly sequenceName: string
    private readonly typeClass: DataTypeClass
    private readonly typeAdapter: TypeAdapter | undefined

    constructor(sequenceName: string, typeClass: DataTypeClass, typeAdapter: TypeAdapter | undefined) {
        this.sequenceName = sequenceName
        this.typeClass = typeClass
        this.typeAdapter = typeAdapter
    }
    nextValue(): any {
        return __newSequenceValueSource('_nextSequenceValue', this.sequenceName, __adaptedTypeClassOf(this.typeClass, this.typeAdapter), 'required')
    }
    currentValue(): any {
        return __newSequenceValueSource('_currentSequenceValue', this.sequenceName, __adaptedTypeClassOf(this.typeClass, this.typeAdapter), 'required')
    }
}