import type { Sequence } from '../expressions/sequence.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { newSequenceValueSource } from '../nodes/constants.js'
import { adaptedTypeClassOf } from '../nodes/adaptedTypeClass.js'
import type { NodeValueSource } from '../nodes/ValueSourceNode.js'

export class SequenceQueryBuilder implements Sequence<NodeValueSource> {
    private readonly sequenceName: string
    private readonly typeClass: DataTypeClass
    private readonly typeAdapter: TypeAdapter | undefined

    constructor(sequenceName: string, typeClass: DataTypeClass, typeAdapter: TypeAdapter | undefined) {
        this.sequenceName = sequenceName
        this.typeClass = typeClass
        this.typeAdapter = typeAdapter
    }
    nextValue(): NodeValueSource {
        return newSequenceValueSource('_nextSequenceValue', this.sequenceName, adaptedTypeClassOf(this.typeClass, this.typeAdapter), 'required')
    }
    currentValue(): NodeValueSource {
        return newSequenceValueSource('_currentSequenceValue', this.sequenceName, adaptedTypeClassOf(this.typeClass, this.typeAdapter), 'required')
    }
}
