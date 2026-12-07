import type { Sequence } from '../expressions/sequence.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { newSequenceValueSource } from '../nodes/constants.js'
import { adaptedTypeClassOf } from '../nodes/adaptedTypeClass.js'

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
        return newSequenceValueSource('_nextSequenceValue', this.sequenceName, adaptedTypeClassOf(this.typeClass, this.typeAdapter), 'required')
    }
    currentValue(): any {
        return newSequenceValueSource('_currentSequenceValue', this.sequenceName, adaptedTypeClassOf(this.typeClass, this.typeAdapter), 'required')
    }
}
