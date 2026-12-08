import type { Sequence } from '../expressions/sequence.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { newSequenceValueSource } from '../nodes/constants.js'
import { adaptedTypeClassOf } from '../nodes/adaptedTypeClass.js'
import type { NodeValueSource } from '../nodes/ValueSourceNode.js'

export class SequenceQueryBuilder implements Sequence<NodeValueSource> {
    private readonly sequenceName: string
    /** The class of its values, with its type adapter */
    private readonly typeClass: DataTypeClass

    constructor(sequenceName: string, typeClass: DataTypeClass, typeAdapter: TypeAdapter | undefined) {
        this.sequenceName = sequenceName
        this.typeClass = adaptedTypeClassOf(typeClass, typeAdapter)
    }
    nextValue(): NodeValueSource {
        return newSequenceValueSource('nextSequenceValue', this.sequenceName, this.typeClass, 'required')
    }
    currentValue(): NodeValueSource {
        return newSequenceValueSource('currentSequenceValue', this.sequenceName, this.typeClass, 'required')
    }
}
