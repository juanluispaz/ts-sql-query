import { conversionsOf, type DataTypeClass, type DataTypeConversions } from '../typeSystem/dataTypeClass.js'
import type {
    DefaultTypeAdapter,
    TypeAdapter,
    ProjectionComparison,
    ProjectionOutput,
    TypeAdapterPlaceholderContext,
    TypeAdapterProjectionContext,
    TypeAdapterValueFromDBContext,
    TypeAdapterValueToDBContext,
} from '../typeAdapters/TypeAdapter.js'
import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import type { ConnectionConfiguration } from '../queryRunners/QueryRunner.js'
import {
    contextNotOfTheLibrary,
    QueryParamImpl,
    type QueryContextImpl,
    type QueryResultColumnImpl,
    type QueryValueImpl,
} from '../queryRunners/QueryContextImpl.js'
import type { madeByTheLibrary } from '../vocabulary/marks.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import type { DataTypeName } from '../typeSystem/dataTypeNames.js'
import { dataTypeClassFrom } from '../typeSystem/dataTypeClasses.js'
import { typeAdapterOf, unadaptedClassOf } from '../nodes/adaptedTypeClass.js'

/**
 * What the SQL a projection receives is, as an operand: `'timestamptz'`, the value of a timestamptz that needs no
 * parentheses (a parameter of a date and time of PostgreSQL with a database outside UTC, `$1::timestamptz`);
 * `'operand'`, SQL that needs no parentheses (a column); `'needsParenthesis'`, SQL that needs them (an operation);
 * `'timestamp'`, a TIMESTAMP of Oracle, which has a fraction of a second (a DATE hasn't)
 */
export type ProjectedSqlForm = 'timestamptz' | 'operand' | 'needsParenthesis' | 'timestamp'

/** Who gives the type a `transformProjection` requests for a value (the SQL builder) */
interface RequestedTypeOfProjection {
    /** Writes in `into` the requested type of the value that leaves the database in `output` */
    resolveRequestedTypeOfProjection(value: AnyValueSource, output: ProjectionOutput, into: QueryValueImpl): void
}

/** The context the type adapters receive, pointed at what is processed: see README.md, "The context of the type adapters" */
export class TypeAdapterContextImpl
    implements TypeAdapterValueToDBContext, TypeAdapterPlaceholderContext, TypeAdapterProjectionContext, TypeAdapterValueFromDBContext
{
    declare readonly [madeByTheLibrary]: true
    readonly connectionConfiguration: ConnectionConfiguration

    /** The types and forceTypeCast of what is processed when it isn't a parameter nor a column of the result */
    private readonly own: QueryParamImpl = new QueryParamImpl()
    /** Where the types and forceTypeCast of what is processed are: the parameter, or the own state */
    private state: QueryParamImpl = this.own
    /**
     * Where the metadata of the type adapters goes: the parameter being prepared, the column of the result being
     * resolved; none to discard it
     */
    private metadataTarget: QueryValueImpl | QueryResultColumnImpl | undefined = undefined
    /** Where the metadata of the type adapters is read: the metadataTarget, or the column of the result of a value read */
    private metadataSource: QueryValueImpl | QueryResultColumnImpl | undefined = undefined
    private paramIndex: number | undefined = undefined
    /** The value read whose requested type is the one its projection requests, not resolved yet */
    private pendingProjection: AnyValueSource | undefined = undefined
    private pendingOutput: ProjectionOutput = 'resultColumn'
    private projector: RequestedTypeOfProjection | undefined = undefined
    /** The context of the query this object serves the construction of, if it serves one */
    private readonly builtQueryContext: QueryContextImpl | undefined
    /** The context of the query of what is processed, where the metadata of the query goes; none to discard it */
    private queryContext: QueryContextImpl | undefined

    /**
     * The chain of the conversion of a value (see NextTypeAdapter): the class it is converted with, its type adapter,
     * the type adapter of the type requested with one (setRequestedType), and the step of the chain being applied
     */
    conversionClass: DataTypeConversions | undefined = undefined
    conversionTypeAdapter: TypeAdapter | undefined = undefined
    requestedTypeAdapter: TypeAdapter | undefined = undefined
    conversionStep: ConversionStep = conversionStepTypeAdapter

    valueSentToDB: unknown = undefined
    output: ProjectionOutput = 'resultColumn'
    comparison: ProjectionComparison = 'value'
    /**
     * The connection's transformProjection wrote the value as the text of a JSON number, which the JSON written by the
     * library takes as it is (a float inside an aggregated array on SQL Server): set by the connection when it writes it
     */
    projectsAJsonNumber: boolean = false
    /**
     * What the SQL builder knows of the SQL a projection receives, given only where a connection needs it (see
     * README.md, "The context of the type adapters"); undefined when nothing is known
     */
    private projectedSql: ProjectedSqlForm | undefined = undefined

    constructor(connectionConfiguration: ConnectionConfiguration, builtQueryContext?: QueryContextImpl) {
        this.connectionConfiguration = connectionConfiguration
        this.builtQueryContext = builtQueryContext
        this.queryContext = builtQueryContext
    }

    /**
     * Points the context at the parameter at that index, of that original type (also the requested one), with what the
     * library decided of forceTypeCast; without a parameter (a value transformed only to look at it, the literal null),
     * at the own state of the context
     */
    prepareParam(
        param: QueryParamImpl | undefined,
        index: number | undefined,
        forceTypeCast: boolean,
        originalType: DataTypeClass,
        sqlDataType: SqlDataType | undefined,
    ): void {
        const state = param ?? this.own
        this.state = state
        this.metadataTarget = param
        this.metadataSource = param
        this.paramIndex = index
        this.pendingProjection = undefined
        this.valueSentToDB = undefined
        this.queryContext = this.builtQueryContext
        state.setOriginalType(unadaptedClassOf(originalType))
        state.setOriginalSqlDataType(sqlDataType)
        state.forceTypeCast = forceTypeCast
        this.startConversion(originalType)
    }
    /** The parameter the context points at is no longer being prepared */
    clearParam(): void {
        this.state = this.own
        this.metadataTarget = undefined
        this.metadataSource = undefined
        this.paramIndex = undefined
        this.valueSentToDB = undefined
    }
    /**
     * Prepares the context for the transformProjection of a value of that original type, for output, in the query with
     * that context (none when the projection is only looked at); the metadata it keeps goes to the column of the result
     * it resolves, if any, and is discarded otherwise
     */
    prepareProjection(
        originalType: DataTypeClass,
        sqlDataType: SqlDataType | undefined,
        output: ProjectionOutput,
        queryContext: QueryContextImpl | undefined,
        column?: QueryResultColumnImpl,
    ): void {
        this.clearParam()
        this.pendingProjection = undefined
        this.queryContext = queryContext
        this.metadataTarget = column
        this.metadataSource = column
        this.own.setOriginalType(unadaptedClassOf(originalType))
        this.own.setOriginalSqlDataType(sqlDataType)
        this.startConversion(originalType)
        this.output = output
        this.comparison = 'value'
        this.projectsAJsonNumber = false
    }
    /**
     * Prepares the context for the transformValueFromDB of a value of that original type; its requested type is the one
     * of its column of the result, resolved when the query was built, or the one the projection of the value requests
     * for output (resolved when it is read), or the original one without it. The metadata is the one of its column,
     * read only
     */
    prepareRead(
        originalType: DataTypeClass,
        sqlDataType: SqlDataType | undefined,
        projector: RequestedTypeOfProjection | undefined,
        value: AnyValueSource | undefined,
        output: ProjectionOutput,
        column?: QueryResultColumnImpl,
    ): void {
        this.clearParam()
        this.queryContext = undefined
        const own = this.own
        own.setOriginalType(unadaptedClassOf(originalType))
        own.setOriginalSqlDataType(sqlDataType)
        this.startConversion(originalType)
        if (column) {
            own.requestedType = column.requestedType
            own.requestedSqlDataType = column.requestedSqlDataType
            this.metadataSource = column
            this.projector = undefined
            this.pendingProjection = undefined
        } else {
            this.projector = projector
            this.pendingProjection = projector ? value : undefined
        }
        this.pendingOutput = output
        this.output = output
    }

    private startConversion(originalType: DataTypeClass): void {
        this.conversionClass = conversionsOf(originalType)
        this.conversionTypeAdapter = typeAdapterOf(originalType)
        this.requestedTypeAdapter = undefined
        this.conversionStep = conversionStepTypeAdapter
    }
    /**
     * The placeholder of the parameter, of a value of that type, goes through the whole chain again, with the type
     * adapter of the type requested for its value
     */
    startPlaceholder(typeClass: DataTypeClass): void {
        this.conversionClass = conversionsOf(typeClass)
        this.conversionTypeAdapter = typeAdapterOf(typeClass)
        this.conversionStep = conversionStepTypeAdapter
    }

    private resolvePendingProjection(): void {
        const value = this.pendingProjection
        const projector = this.projector
        if (value && projector) {
            this.pendingProjection = undefined
            projector.resolveRequestedTypeOfProjection(value, this.pendingOutput, this.state)
        }
    }

    get originalType(): DataTypeClass {
        return this.state.originalType!
    }
    get requestedType(): DataTypeClass {
        this.resolvePendingProjection()
        return this.state.requestedType!
    }
    setRequestedType(type: DataTypeName | DataTypeClass, typeAdapter?: TypeAdapter): void {
        this.pendingProjection = undefined
        this.state.requestedType = unadaptedClassOf(dataTypeClassFrom(type))
        this.requestedTypeAdapter = typeAdapter
    }
    resetRequestedType(): void {
        this.pendingProjection = undefined
        const state = this.state
        state.requestedType = state.originalType
        this.requestedTypeAdapter = undefined
    }
    get originalSqlDataType(): SqlDataType | undefined {
        return this.state.originalSqlDataType
    }
    get requestedSqlDataType(): SqlDataType | undefined {
        this.resolvePendingProjection()
        return this.state.requestedSqlDataType
    }
    setRequestedSqlDataType(sqlDataType: SqlDataType | undefined): void {
        this.resolvePendingProjection()
        this.state.requestedSqlDataType = sqlDataType
    }
    resetRequestedSqlDataType(): void {
        this.resolvePendingProjection()
        this.state.requestedSqlDataType = this.state.originalSqlDataType
    }
    /** Copies the requested type and the SQL data type of what the context processes into `into` */
    copyRequestedTypeTo(into: QueryValueImpl): void {
        this.resolvePendingProjection()
        into.requestedType = this.state.requestedType
        into.requestedSqlDataType = this.state.requestedSqlDataType
    }

    /** Gives what the SQL builder knows of the SQL the next projections receive, until it is given again */
    setProjectedSqlForm(form: ProjectedSqlForm | undefined): void {
        this.projectedSql = form
    }
    /** What the SQL builder knows of the SQL the projection receives (setProjectedSqlForm), or undefined */
    projectedSqlForm(): ProjectedSqlForm | undefined {
        return this.projectedSql
    }

    get index(): number | undefined {
        return this.paramIndex
    }
    get forceTypeCast(): boolean {
        return !!this.state.forceTypeCast
    }
    set forceTypeCast(value: boolean) {
        this.state.forceTypeCast = value
    }
    setMetadata(key: symbol, value: unknown): void {
        this.metadataTarget?.setMetadata(key, value)
    }
    getMetadata(key: symbol): unknown {
        return this.metadataSource?.getMetadata(key)
    }
    setQueryMetadata(key: symbol, value: unknown): void {
        this.queryContext?.setMetadata(key, value)
    }
    getQueryMetadata(key: symbol): unknown {
        return this.queryContext?.getMetadata(key)
    }
}

/** The steps of the chain of a conversion, in the order a value goes to the database */
type ConversionStep = 0 | 1 | 2 | 3
/** The type adapter of the value */
const conversionStepTypeAdapter = 0
/** The conversion of its data type, the statics of its class */
const conversionStepDataType = 1
/** The type adapter of the type requested with one (setRequestedType), unless it is the one of the value */
const conversionStepRequestedTypeAdapter = 2
/** The conversion of the connection */
const conversionStepConnection = 3

/** The `next` of the conversion of a value, one for each connection: see README.md, "The chain of a conversion: `NextTypeAdapter`" */
export class NextTypeAdapter implements DefaultTypeAdapter {
    private readonly connection: DefaultTypeAdapter

    constructor(connection: DefaultTypeAdapter) {
        this.connection = connection
    }

    transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext): unknown {
        if (!(context instanceof TypeAdapterContextImpl)) {
            throw contextNotOfTheLibrary(context, 'typeAdapterContext')
        }
        const step = context.conversionStep
        let result
        if (step < conversionStepDataType && context.conversionTypeAdapter?.transformValueFromDB) {
            context.conversionStep = conversionStepDataType
            result = context.conversionTypeAdapter.transformValueFromDB(value, context, this)
        } else if (step < conversionStepRequestedTypeAdapter) {
            context.conversionStep = conversionStepRequestedTypeAdapter
            result = context.conversionClass!.transformValueFromDB(value, context, this)
        } else {
            const requested = step < conversionStepConnection ? requestedTypeAdapterOf(context) : undefined
            if (!requested?.transformValueFromDB) {
                return this.connection.transformValueFromDB(value, context)
            }
            context.conversionStep = conversionStepConnection
            result = requested.transformValueFromDB(value, context, this)
        }
        context.conversionStep = step
        return result
    }
    transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext): unknown {
        if (!(context instanceof TypeAdapterContextImpl)) {
            throw contextNotOfTheLibrary(context, 'typeAdapterContext')
        }
        const step = context.conversionStep
        let result
        if (step < conversionStepDataType && context.conversionTypeAdapter?.transformValueToDB) {
            context.conversionStep = conversionStepDataType
            result = context.conversionTypeAdapter.transformValueToDB(value, context, this)
        } else if (step < conversionStepRequestedTypeAdapter) {
            context.conversionStep = conversionStepRequestedTypeAdapter
            result = context.conversionClass!.transformValueToDB(value, context, this)
        } else {
            const requested = step < conversionStepConnection ? requestedTypeAdapterOf(context) : undefined
            if (!requested?.transformValueToDB) {
                return this.connection.transformValueToDB(value, context)
            }
            context.conversionStep = conversionStepConnection
            result = requested.transformValueToDB(value, context, this)
        }
        context.conversionStep = step
        return result
    }
    transformPlaceholder(placeholder: string, context: TypeAdapterPlaceholderContext): string {
        if (!(context instanceof TypeAdapterContextImpl)) {
            throw contextNotOfTheLibrary(context, 'typeAdapterContext')
        }
        const step = context.conversionStep
        let result
        if (step < conversionStepDataType && context.conversionTypeAdapter?.transformPlaceholder) {
            context.conversionStep = conversionStepDataType
            result = context.conversionTypeAdapter.transformPlaceholder(placeholder, context, this)
        } else if (step < conversionStepRequestedTypeAdapter) {
            context.conversionStep = conversionStepRequestedTypeAdapter
            result = context.conversionClass!.transformPlaceholder(placeholder, context, this)
        } else {
            const requested = step < conversionStepConnection ? requestedTypeAdapterOf(context) : undefined
            if (!requested?.transformPlaceholder) {
                return this.connection.transformPlaceholder(placeholder, context)
            }
            context.conversionStep = conversionStepConnection
            result = requested.transformPlaceholder(placeholder, context, this)
        }
        context.conversionStep = step
        return result
    }
    transformProjection(sql: string, context: TypeAdapterProjectionContext): string {
        if (!(context instanceof TypeAdapterContextImpl)) {
            throw contextNotOfTheLibrary(context, 'typeAdapterContext')
        }
        const step = context.conversionStep
        let result
        if (step < conversionStepDataType && context.conversionTypeAdapter?.transformProjection) {
            context.conversionStep = conversionStepDataType
            result = context.conversionTypeAdapter.transformProjection(sql, context, this)
        } else if (step < conversionStepRequestedTypeAdapter) {
            context.conversionStep = conversionStepRequestedTypeAdapter
            result = context.conversionClass!.transformProjection(sql, context, this)
        } else {
            const requested = step < conversionStepConnection ? requestedTypeAdapterOf(context) : undefined
            if (!requested?.transformProjection) {
                return this.connection.transformProjection(sql, context)
            }
            context.conversionStep = conversionStepConnection
            result = requested.transformProjection(sql, context, this)
        }
        context.conversionStep = step
        return result
    }
}

/** The type adapter of the type requested with one, unless it is the one of the value, which is already in the chain */
function requestedTypeAdapterOf(context: TypeAdapterContextImpl): TypeAdapter | undefined {
    const typeAdapter = context.requestedTypeAdapter
    return typeAdapter === context.conversionTypeAdapter ? undefined : typeAdapter
}
